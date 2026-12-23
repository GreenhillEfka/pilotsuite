"""Dormant one-time public pairing from an existing native local identity.

No key generation, transfer, browser route or production enrollment. The actual
native principal, current machine binding and explicit revision are required.
"""
import asyncio
from datetime import datetime,timezone
from hashlib import sha256
import json
from pathlib import Path
import ssl
from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.x509.oid import ExtendedKeyUsageOID
from homeassistant.helpers.storage import Store
from . import stable_presentation_binding as bind,stable_private_maintenance as private

STORE='pilotsuite_private_maintenance_enrollment'


def prepare_offer(binding,*,installation,server_sha,ca_pem,certfile,keyfile):
    """Derive public offer from validated existing private client cert/key.

    Call only with internally supplied private file paths and already reviewed
    server fingerprint, never a discovery/browser-supplied path. Nothing is
    created, copied or returned from the private key.
    """
    try:
        ca_sha=sha256(ssl.PEM_cert_to_DER_cert(ca_pem)).hexdigest()
        if bind._ca(ca_pem,ca_sha) is None:return None
        cert=Path(certfile)
        with cert.open('rb') as file:raw=file.read(16385)
        if len(raw)>16384:return None
        leaf=x509.load_pem_x509_certificate(raw);ca=x509.load_pem_x509_certificate(ca_pem.encode('ascii'))
        leaf.verify_directly_issued_by(ca)
        now=datetime.now(timezone.utc)
        if (not leaf.not_valid_before_utc<=now<leaf.not_valid_after_utc or leaf.extensions.get_extension_for_class(x509.BasicConstraints).value.ca
                or ExtendedKeyUsageOID.CLIENT_AUTH not in leaf.extensions.get_extension_for_class(x509.ExtendedKeyUsage).value):return None
        leaf_sha=leaf.fingerprint(hashes.SHA256()).hex()
        rev=sha256(json.dumps([private.SCHEMA,installation,binding.instance,server_sha,ca_sha,leaf_sha],separators=(',',':')).encode()).hexdigest()
        candidate=private.Enrollment(installation,binding.instance,server_sha,ca_sha,leaf_sha,rev)
        if private.client_context(binding,candidate,certfile=certfile,keyfile=keyfile) is None:return None
        public={'schema':private.SCHEMA,'installation':installation,'app_instance':binding.instance,'server_sha256':server_sha,
                'client_ca':ca_pem,'client_ca_sha256':ca_sha,'client_sha256':leaf_sha,'revision':rev}
        return candidate,json.dumps(public,ensure_ascii=True,separators=(',',':'))
    except (OSError,ValueError,TypeError,AttributeError,UnicodeError,x509.ExtensionNotFound,ssl.SSLError):return None


class EnrollmentStore:
    """One native machine enrollment in existing HA Store; CAS + tombstone.

    Only public metadata is durable. The candidate must originate from local
    prepare_offer; a browser cannot submit a cert/key path or Enrollment here.
    """
    def __init__(self,hass):
        self.store=Store(hass,1,STORE,private=True,atomic_writes=True)
        self.lock=asyncio.Lock()

    async def _record(self):
        data=await self.store.async_load()
        if data is None:return (None,None,None,())
        if type(data) is not dict or set(data)!={'binding','revision','enrollment','retired'} or type(data['binding']) is not str or not private.DIGEST.fullmatch(data['binding']) or type(data['revision']) is not str or not private.DIGEST.fullmatch(data['revision']):raise ValueError('invalid enrollment')
        retired=data['retired']
        if type(retired) is not list or len(retired)>32 or len(set(retired))!=len(retired) or not all(type(item) is str and private.DIGEST.fullmatch(item) for item in retired):raise ValueError('invalid retirement ledger')
        candidate=data['enrollment']
        if candidate is not None:
            if type(candidate) is not dict or set(candidate)!=set(private.Enrollment.__dataclass_fields__):raise ValueError('invalid enrollment')
            candidate=private.Enrollment(**candidate)
            if candidate.revision!=data['revision'] or candidate.revision in retired:raise ValueError('invalid enrollment')
        return data['binding'],data['revision'],candidate,tuple(retired)

    async def current(self,binding):
        try:
            found,_,candidate,_=await self._record()
            return candidate if found==binding.revision and private.valid(binding,candidate) else None
        except Exception:return None

    async def apply(self,source,connection,*,binding,operation,expected,confirmed_revision,candidate,current_binding):
        """Explicit current human admin; exact binding before and after each write."""
        if operation not in ('enroll','revoke') or type(binding) is not bind.Binding:return None
        try:
            actor=await source._principal(connection);session=connection.refresh_token_id
            if not actor or actor.is_admin is not True or not session:return None
            async def current():
                now=await current_binding();latest=await source._principal(connection)
                return bool(latest and latest.id==actor.id and latest.is_admin is True and connection.refresh_token_id==session
                    and source._active() and source.native_workspace_active and now==binding)
            async with self.lock:
                if not await current():return None
                found,prior,old,retired=await self._record()
                if found not in (None,binding.revision) or prior!=expected:return None
                if operation=='enroll':
                    if not private.valid(binding,candidate) or confirmed_revision!=candidate.revision or candidate.revision==prior or candidate.revision in retired:return None
                    next_revision=candidate.revision
                    value={key:getattr(candidate,key) for key in private.Enrollment.__dataclass_fields__}
                else:
                    if old is None or confirmed_revision!=prior:return None
                    next_revision=sha256(('revoked:'+prior).encode()).hexdigest();value=None
                if old is not None:
                    if len(retired)>=32:return None
                    retired=(*retired,old.revision)
                if not await current():return None
                await self.store.async_save({'binding':binding.revision,'revision':next_revision,'enrollment':value,'retired':list(retired)})
                # A revocation racing storage must never return a claimed success.
                return {'status':'enrolled' if value else 'revoked','revision':next_revision} if await current() else None
        except Exception:return None
