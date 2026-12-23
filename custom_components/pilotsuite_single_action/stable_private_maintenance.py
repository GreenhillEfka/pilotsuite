"""Dormant native-to-App maintenance mTLS read; no product route or pairing."""
from dataclasses import dataclass
from datetime import datetime
from hashlib import sha256
import asyncio
import http.client
import json
import os
import stat
import re
import ssl
from . import stable_presentation_binding as bind

PATH='/private/v1/maintenance/savepoint-summary'
SCHEMA='pilotsuite/private-maintenance/1'
DIGEST=re.compile(r'[a-f0-9]{64}\Z')
HEX32=re.compile(r'[a-f0-9]{32}\Z')
LIMIT=2048

@dataclass(frozen=True,slots=True)
class Enrollment:
    installation:str
    app_instance:str
    server_sha256:str
    client_ca_sha256:str
    client_sha256:str
    revision:str


def valid(binding,enrollment):
    if type(binding) is not bind.Binding or type(enrollment) is not Enrollment:return False
    if not all(type(x) is str and HEX32.fullmatch(x) for x in (enrollment.installation,enrollment.app_instance)):return False
    if not all(type(x) is str and DIGEST.fullmatch(x) for x in (enrollment.server_sha256,enrollment.client_ca_sha256,enrollment.client_sha256,enrollment.revision)):return False
    expected=sha256(json.dumps([SCHEMA,enrollment.installation,enrollment.app_instance,enrollment.server_sha256,enrollment.client_ca_sha256,enrollment.client_sha256],separators=(',',':')).encode()).hexdigest()
    return binding.instance==enrollment.app_instance and enrollment.revision==expected


def client_context(binding,enrollment,*,certfile,keyfile):
    """Only a pre-enrolled local client cert/key; no provisioning or transfer.

    This candidate receives paths from its private fixture/host authority,
    never from a browser, discovery or App payload. No fallback trust store.
    """
    if not valid(binding,enrollment):return None
    try:
        from pathlib import Path
        certfile,keyfile=Path(certfile),Path(keyfile)
        if certfile==keyfile or certfile.parent!=keyfile.parent:return None
        parent=certfile.parent.stat(follow_symlinks=False)
        if not stat.S_ISDIR(parent.st_mode) or stat.S_IMODE(parent.st_mode)!=0o700 or parent.st_uid!=os.geteuid():return None
        def private_file(path):
            info=path.stat(follow_symlinks=False)
            if (not stat.S_ISREG(info.st_mode) or stat.S_IMODE(info.st_mode)!=0o600 or info.st_uid!=os.geteuid()
                    or info.st_nlink!=1 or not 1<=info.st_size<=16384):raise ValueError('unsafe private identity')
            return info
        before=[private_file(path) for path in (certfile,keyfile)]
        with os.fdopen(os.open(certfile,os.O_RDONLY|os.O_NOFOLLOW),'rb') as file:
            if not os.path.samestat(before[0],os.fstat(file.fileno())):return None
            cert=file.read(16385).decode('ascii')
        if len(cert)>16384 or not re.fullmatch(r'-----BEGIN CERTIFICATE-----\n(?:[A-Za-z0-9+/=]+\n)+-----END CERTIFICATE-----\n',cert):return None
        if sha256(ssl.PEM_cert_to_DER_cert(cert)).hexdigest()!=enrollment.client_sha256:return None
        context=bind._ca(binding.ca,binding.fingerprint)
        if context is None:return None
        context.load_cert_chain(certfile,keyfile)
        after=[private_file(path) for path in (certfile,keyfile)]
        if (not os.path.samestat(parent,certfile.parent.stat(follow_symlinks=False)) or
                any(not os.path.samestat(a,b) or a.st_size!=b.st_size or a.st_mtime_ns!=b.st_mtime_ns for a,b in zip(before,after,strict=True))):return None
        return context
    except (OSError,ValueError,TypeError,ssl.SSLError,UnicodeError):return None


def _get(context,enrollment):
    # Standard HTTPSConnection lets us check the independently enrolled leaf
    # fingerprint AFTER TLS CA/hostname validation and BEFORE any HTTP GET.
    if not isinstance(context,ssl.SSLContext) or context.verify_mode!=ssl.CERT_REQUIRED or not context.check_hostname:return None
    connection=http.client.HTTPSConnection(bind.HOST,bind.PORT,context=context,timeout=4)
    try:
        connection.connect()
        if connection.sock is None or sha256(connection.sock.getpeercert(binary_form=True)).hexdigest()!=enrollment.server_sha256:return None
        connection.request('GET',PATH,headers={'Accept':'application/json','Accept-Encoding':'identity','Cache-Control':'no-cache'})
        response=connection.getresponse()
        if (response.status!=200 or response.headers.get_content_type()!='application/json'
                or response.headers.get('Content-Encoding','identity').lower()!='identity'):return None
        raw=response.read(LIMIT+1)
        if not 1<=len(raw)<=LIMIT:return None
        value=json.loads(raw.decode('utf-8','strict'),object_pairs_hook=bind._unique_pairs)
        if (type(value) is not dict or set(value)!={'schema','instance','revision','status','count','unreadable_count','latest_at'}
                or value['schema']!=SCHEMA or value['instance']!=enrollment.app_instance or value['revision']!=enrollment.revision or value['status']!='available'
                or any(type(value[k]) is not int or value[k]<0 for k in ('count','unreadable_count'))
                or value['count']+value['unreadable_count']>64):return None
        stamp=value['latest_at']
        if value['count']==0:
            if stamp is not None:return None
        elif type(stamp) is not str or len(stamp)>64 or datetime.fromisoformat(stamp).utcoffset() is None:return None
        return {key:value[key] for key in ('status','count','unreadable_count','latest_at')}
    except (OSError,ValueError,TypeError,UnicodeError,ssl.SSLError,http.client.HTTPException,RecursionError):return None
    finally:connection.close()


async def read_for_actor(source,connection,*,binding,enrollment,context,current_binding,current_enrollment):
    """Native session and machine enrollment remain independent authorities.

    Fixture supplies the exact current loaded machine binding and private
    enrollment. No actor, token, cookie or arbitrary URL goes over TLS.
    """
    if not valid(binding,enrollment) or not isinstance(context,ssl.SSLContext):return None
    try:
        if (context.get_ca_certs(binary_form=True)!=[ssl.PEM_cert_to_DER_cert(binding.ca)]
                or context.verify_mode!=ssl.CERT_REQUIRED or not context.check_hostname):return None
        actor=await source._principal(connection);session=connection.refresh_token_id
        if not actor or actor.is_admin is not True or not session:return None
        async def current():
            now=await current_binding()
            latest=await source._principal(connection)
            return bool(latest and latest.id==actor.id and latest.is_admin is True and connection.refresh_token_id==session
                and source._active() and source.native_workspace_active and now==binding and current_enrollment()==enrollment)
        if not await current():return None
        async with asyncio.timeout(6):result=await asyncio.to_thread(_get,context,enrollment)
        return result if result is not None and await current() else None
    except Exception:return None
