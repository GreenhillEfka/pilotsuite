"""Staged canonical App discovery/pinned TLS for non-executable presentation.

No product transport, no native route, no HA token, no arbitrary host/path.
The existing Core configuration flow administers a single machine binding;
only live independently authorized native human sessions may read from it.
"""
from dataclasses import dataclass
from datetime import datetime,timezone
from hashlib import sha256
import asyncio
import json
import re
import ssl
from uuid import UUID
from aiohttp import ClientSession,ClientTimeout,DummyCookieJar,ClientError
from cryptography import x509
from cryptography.hazmat.primitives import hashes,serialization
from .stable_presentation import VERSION,DIGEST,MAX_BYTES,validate_snapshot

DISCOVERY_READY=False
DOMAIN='pilotsuite_single_action'
KIND='stable_presentation'
UNIQUE_ID='pilotsuite_stable_presentation'
SLUG='0d79c5e8_pilotsuite'
HOST='0d79c5e8-pilotsuite'
PORT=8444
PROTOCOL='pilotsuite/native-presentation/1'
MAX_CA=16384
HEX32=re.compile(r'[a-f0-9]{32}\Z')
FIELDS={'protocol','host','port','instance','ca','ca_sha256'}

@dataclass(frozen=True,slots=True)
class Binding:
    discovery_uuid:str
    instance:str
    ca:str
    fingerprint:str
    revision:str
    def data(self):
        return {'kind':KIND,'slug':SLUG,'protocol':PROTOCOL,'host':HOST,'port':PORT,'discovery_uuid':self.discovery_uuid,
                'instance':self.instance,'ca':self.ca,'ca_sha256':self.fingerprint,'revision':self.revision}


def _ca(value,fingerprint):
    if (type(value) is not str or len(value)>MAX_CA or type(fingerprint) is not str or not DIGEST.fullmatch(fingerprint)
            or not re.fullmatch(r'-----BEGIN CERTIFICATE-----\n(?:[A-Za-z0-9+/=]+\n)+-----END CERTIFICATE-----\n',value)):return None
    try:
        cert=x509.load_pem_x509_certificate(value.encode('ascii'))
        if cert.public_bytes(serialization.Encoding.PEM).decode('ascii')!=value:return None
        now=datetime.now(timezone.utc)
        if (not cert.not_valid_before_utc<=now<cert.not_valid_after_utc or not cert.extensions.get_extension_for_class(x509.BasicConstraints).value.ca
                or not cert.extensions.get_extension_for_class(x509.KeyUsage).value.key_cert_sign
                or cert.fingerprint(hashes.SHA256()).hex()!=fingerprint):return None
        cert.verify_directly_issued_by(cert)
        context=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT);context.minimum_version=ssl.TLSVersion.TLSv1_2
        context.load_verify_locations(cadata=value)
        if not context.check_hostname or context.verify_mode!=ssl.CERT_REQUIRED:return None
        return context
    except Exception:return None


def binding_from_discovery(*,slug,uuid,config):
    if (slug!=SLUG or type(uuid) is not str or not HEX32.fullmatch(uuid) or type(config) is not dict or set(config)!=FIELDS
            or config['protocol']!=PROTOCOL or config['host']!=HOST or type(config['port']) is not int or config['port']!=PORT
            or type(config['instance']) is not str or not HEX32.fullmatch(config['instance'])
            or _ca(config['ca'],config['ca_sha256']) is None):return None
    revision=sha256(json.dumps([SLUG,uuid,PROTOCOL,HOST,PORT,config['instance'],config['ca_sha256']],separators=(',',':')).encode()).hexdigest()
    return Binding(uuid,config['instance'],config['ca'],config['ca_sha256'],revision)


def entry_binding(entry):
    if (entry is None or entry.domain!=DOMAIN or entry.unique_id!=UNIQUE_ID or entry.version!=1 or entry.options or entry.disabled_by is not None):return None
    data=dict(entry.data)
    if set(data)!={'kind','slug','protocol','host','port','discovery_uuid','instance','ca','ca_sha256','revision'} or data['kind']!=KIND:return None
    binding=binding_from_discovery(slug=data['slug'],uuid=data['discovery_uuid'],config={key:data[key] for key in FIELDS})
    return binding if binding and binding.revision==data['revision'] else None


async def current_discovery(hass,uuid):
    """Use official Supervisor discovery and installed-App info, no generic API."""
    if DISCOVERY_READY is not True or type(uuid) is not str or not HEX32.fullmatch(uuid):return None
    try:
        from homeassistant.components.hassio.handler import get_supervisor_client
        from homeassistant.const import __version__
        from aiohasupervisor.models import Discovery
        if __version__ not in ('2026.12.2','2026.12.3'):return None
        client=get_supervisor_client(hass)
        async with asyncio.timeout(4):
            record=await client.discovery.get(UUID(hex=uuid));app=await client.addons.addon_info(SLUG)
        if (type(record) is not Discovery or record.service!=DOMAIN or record.uuid.hex!=uuid or record.addon!=SLUG
                or app.slug!=SLUG or app.hostname!=HOST or str(app.state)!='started' or app.detached is not False
                or type(app.version) is not str or not VERSION.fullmatch(app.version)):return None
        binding=binding_from_discovery(slug=record.addon,uuid=uuid,config=record.config)
        return (binding,app.version) if binding else None
    except Exception:return None


def _unique_pairs(items):
    result={}
    for key,value in items:
        if key in result:raise ValueError('duplicate field')
        result[key]=value
    return result


def _open_session():
    return ClientSession(timeout=ClientTimeout(total=6,connect=3),trust_env=False,cookie_jar=DummyCookieJar(),auto_decompress=False)


async def _read(session,url,context,limit):
    async with session.get(url,ssl=context,allow_redirects=False,headers={'Accept':'application/json','Accept-Encoding':'identity','Cache-Control':'no-cache'}) as response:
        if (response.status!=200 or response.content_type!='application/json' or response.headers.get('Content-Encoding','identity').lower()!='identity'
                or response.content_length is not None and response.content_length>limit):return None
        raw=bytearray()
        async for part in response.content.iter_chunked(4096):
            raw.extend(part)
            if len(raw)>limit:return None
        return bytes(raw)


async def read_bound_snapshot(binding,version,*,current):
    """Fixed versioned public data over pinned, hostname-verified private CA.

    Manifest hash is authenticated by the enrolled TLS channel, not an
    independent project release signature. This is safe only for typed data.
    """
    if DISCOVERY_READY is not True or type(binding) is not Binding or type(version) is not str or not VERSION.fullmatch(version):return None
    context=_ca(binding.ca,binding.fingerprint)
    if context is None:return None
    base=f'https://{HOST}:{PORT}/presentation/v1/{version}'
    try:
        async with asyncio.timeout(10),_open_session() as session:
            if await current() is not True:return None
            info=await _read(session,base+'/manifest.json',context,2048)
            if info is None:return None
            manifest=json.loads(info.decode('utf-8','strict'),object_pairs_hook=_unique_pairs)
            if (type(manifest) is not dict or set(manifest)!={'protocol','version','sha256','instance'} or manifest['protocol']!=PROTOCOL
                    or manifest['version']!=version or manifest['instance']!=binding.instance or type(manifest['sha256']) is not str or not DIGEST.fullmatch(manifest['sha256'])):return None
            if await current() is not True:return None
            raw=await _read(session,base+'/cards.json',context,MAX_BYTES)
            if await current() is not True:return None
        return validate_snapshot(raw,installed_version=version,expected_digest=manifest['sha256'],channel_confirmed=True)
    except (ClientError,TimeoutError,ValueError,TypeError,UnicodeError,ssl.SSLError,OSError,RecursionError):return None


def loaded_binding(hass,entry_id):
    from homeassistant.config_entries import ConfigEntryState
    entry=hass.config_entries.async_get_entry(entry_id)
    return entry_binding(entry) if entry and entry.state is ConfigEntryState.LOADED else None


async def read_for_actor(hass,source,connection,entry_id):
    """Per-read current native human auth, exact installed entry and version."""
    if DISCOVERY_READY is not True or not source._active() or not source.native_workspace_active:return None
    try:
        actor=await source._principal(connection);session=connection.refresh_token_id
        binding=loaded_binding(hass,entry_id)
        if not actor or not actor.is_admin or not session or not binding:return None
        current=await current_discovery(hass,binding.discovery_uuid)
        if not current or current[0]!=binding:return None
        # All actual data authority derives from native source, never the App.
        latest=await source._principal(connection)
        if not latest or latest.id!=actor.id or not latest.is_admin or connection.refresh_token_id!=session or not source._active() or loaded_binding(hass,entry_id)!=binding:return None
        async def still_current():
            now=await current_discovery(hass,binding.discovery_uuid)
            latest=await source._principal(connection)
            return bool(now==current and latest and latest.id==actor.id and latest.is_admin and connection.refresh_token_id==session
                and source._active() and source.native_workspace_active and loaded_binding(hass,entry_id)==binding)
        snapshot=await read_bound_snapshot(binding,current[1],current=still_current)
        now=await current_discovery(hass,binding.discovery_uuid)
        latest=await source._principal(connection)
        if (not snapshot or now!=current or not latest or latest.id!=actor.id or not latest.is_admin or connection.refresh_token_id!=session or not source._active()
                or not source.native_workspace_active or loaded_binding(hass,entry_id)!=binding):return None
        return snapshot
    except Exception:return None
