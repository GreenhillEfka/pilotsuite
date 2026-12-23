"""Dormant private maintenance candidate. Not wired to App startup or Ingress.

The public immutable descriptor factory remains unchanged. Only the explicit
candidate listener additionally requests a client certificate; a no-certificate
client may still read the public descriptors, never the private resource.
"""
from dataclasses import dataclass
from hashlib import sha256
import json
from pathlib import Path
import re
import ssl
from aiohttp import web
from . import stable_presentation_publisher as publisher
from .core.savepoint_summary import summarize_savepoints
from .core.selections import InvalidSelection

PATH='/private/v1/maintenance/savepoint-summary'
SCHEMA='pilotsuite/private-maintenance/1'
DIGEST=re.compile(r'[a-f0-9]{64}\Z')
HEX32=re.compile(r'[a-f0-9]{32}\Z')

@dataclass(frozen=True,slots=True)
class Enrollment:
    installation:str
    app_instance:str
    server_sha256:str
    client_ca:str
    client_ca_sha256:str
    client_sha256:str
    revision:str


def revision(installation,instance,server,ca,client):
    return sha256(json.dumps([SCHEMA,installation,instance,server,ca,client],separators=(',',':')).encode()).hexdigest()


def checked_enrollment(value):
    return (type(value) is Enrollment and all(type(x) is str and HEX32.fullmatch(x) for x in (value.installation,value.app_instance))
        and all(type(x) is str and DIGEST.fullmatch(x) for x in (value.server_sha256,value.client_ca_sha256,value.client_sha256,value.revision))
        and type(value.client_ca) is str and 0<len(value.client_ca)<=16384
        and re.fullmatch(r'-----BEGIN CERTIFICATE-----\n(?:[A-Za-z0-9+/=]+\n)+-----END CERTIFICATE-----\n',value.client_ca)
        and sha256(ssl.PEM_cert_to_DER_cert(value.client_ca)).hexdigest()==value.client_ca_sha256
        and value.revision==revision(value.installation,value.app_instance,value.server_sha256,value.client_ca_sha256,value.client_sha256))


def create_private_maintenance_application(settings,*,version,enrollment,current_enrollment,read_rows):
    """Explicit candidate only. Client CA/fingerprint are separately enrolled.

    No enrollment route, rotating key generation, credentials or actor payload.
    Caller must supply current local enrollment; removal/change denies old listener.
    """
    try:
        if not checked_enrollment(enrollment) or current_enrollment()!=enrollment:return None
        identity=publisher.load_identity(settings.data_dir)
        if identity is None or identity.instance!=enrollment.app_instance:return None
        leaf=(identity.directory/'server.pem').read_text('ascii')
        if sha256(ssl.PEM_cert_to_DER_cert(leaf)).hexdigest()!=enrollment.server_sha256:return None
        public=publisher.create_presentation_application(settings,version=version)
        if public is None:return None
        app,context=public
        # Optional certificate is negotiated only on this candidate listener.
        # Certificate absence is permitted for the unchanged public GETs.
        context.load_verify_locations(cadata=enrollment.client_ca)
        if context.get_ca_certs(binary_form=True)!=[ssl.PEM_cert_to_DER_cert(enrollment.client_ca)] or context.cert_store_stats()['x509_ca']!=1:return None
        context.verify_mode=ssl.CERT_OPTIONAL
    except (OSError,ValueError,TypeError,UnicodeError,ssl.SSLError):return None

    def authorized(request):
        if (not request.secure or request.method!='GET' or request.path!=PATH or request.query or request.can_read_body
                or request.headers.getall('Authorization',[]) or request.headers.getall('Cookie',[])
                or request.headers.getall('X-PilotSuite-Expected-Actor',[]) or current_enrollment()!=enrollment):return False
        transport=request.transport
        connection=transport.get_extra_info('ssl_object') if transport is not None and not transport.is_closing() else None
        cert=connection.getpeercert(binary_form=True) if connection is not None else None
        return bool(cert and sha256(cert).hexdigest()==enrollment.client_sha256)

    async def read(request):
        if not authorized(request):raise web.HTTPForbidden()
        try:summary=summarize_savepoints(await read_rows())
        except (OSError,InvalidSelection):raise web.HTTPServiceUnavailable() from None
        if not authorized(request):raise web.HTTPForbidden()
        if summary['status']!='available':raise web.HTTPServiceUnavailable()
        return web.json_response({'schema':SCHEMA,'instance':enrollment.app_instance,'revision':enrollment.revision,**summary},
                                 headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
    app.router.add_get(PATH,read,allow_head=False)
    return app,context
