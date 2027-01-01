"""Fixed-origin HTTPS catalogue transport with dedicated optional CA.

Only trusted server-owned callers may invoke this; no browser URL is accepted
by the production factory. A configured trusted CA must be provisioned by the
operator separately (the default trust store is used otherwise).
"""
import base64
import json
import re
import ssl
import time
from aiohttp import ClientConnectorCertificateError, ClientError, ClientSession, ClientTimeout, DummyCookieJar
from .hermes_models_contract import DEFAULT_HERMES_BASE, ModelsRequest, canonical_base

MAX_BYTES = 64 * 1024
MAX_CA_BYTES = 16 * 1024
_PEM = re.compile(r"-----BEGIN CERTIFICATE-----[ \t\r\n]+([A-Za-z0-9+/= \t\r\n]+)-----END CERTIFICATE-----",re.ASCII)


def parse_json(raw):
    def pairs(items):
        result={}
        for key,value in items:
            if key in result:raise ValueError('duplicate field')
            result[key]=value
        return result
    return json.loads(raw,object_pairs_hook=pairs,parse_constant=lambda _:(_ for _ in ()).throw(ValueError('invalid number')))


class _BoundCatalogueTransport:
    def __init__(self, *, approved_origin, tls_context):
        self._origin = canonical_base(approved_origin)
        if (not isinstance(tls_context, ssl.SSLContext) or not tls_context.check_hostname
                or tls_context.verify_mode != ssl.CERT_REQUIRED):
            raise ValueError('verified TLS required')
        self._tls = tls_context

    async def read(self, request):
        if (not isinstance(request, ModelsRequest) or request.origin != self._origin
                or request.method != 'GET' or request.path != '/v1/models'
                or not request.authorization.startswith('Bearer ')):
            return 400, None
        try:
            async with ClientSession(timeout=ClientTimeout(total=4), trust_env=False,
                                     cookie_jar=DummyCookieJar(), auto_decompress=False) as session:
                async with session.get(self._origin + '/v1/models', ssl=self._tls,
                                       headers={'Authorization': request.authorization, 'Accept':'application/json',
                                                'Accept-Encoding':'identity'}, allow_redirects=False) as reply:
                    if reply.status != 200:
                        return reply.status, None
                    if (reply.content_type != 'application/json' or
                            reply.headers.get('Content-Encoding', 'identity').lower() != 'identity' or
                            (reply.content_length is not None and reply.content_length > MAX_BYTES)):
                        return 502, None
                    body = bytearray()
                    async for chunk in reply.content.iter_chunked(4096):
                        body.extend(chunk)
                        if len(body) > MAX_BYTES:
                            return 502, None
                    try:
                        return 200, parse_json(body)
                    except (ValueError, RecursionError):
                        # A reply arrived, but cannot establish model availability.
                        return 200, None
        except ClientConnectorCertificateError:
            return 495, None
        except (ClientError, ValueError, OSError, TimeoutError, RecursionError):
            return 502, None


def catalogue_tls_context(operator_ca=""):
    """Add exactly one explicitly supplied public CA, no files or fallback.

    Flattened single-line PEM and normal multiline PEM are both accepted;
    a leaf certificate, private key, multiple certificates or malformed
    input is rejected. TLS hostname and certificate validation stay enabled.
    """
    if operator_ca == "":
        return ssl.create_default_context()
    if type(operator_ca) is not str or len(operator_ca)>MAX_CA_BYTES or not operator_ca.isascii():
        raise ValueError("invalid Hermes CA")
    try:
        matched=_PEM.fullmatch(operator_ca.strip())
        if matched is None:raise ValueError
        body=re.sub(r"[ \t\r\n]","",matched.group(1))
        der=base64.b64decode(body,validate=True)
        if not der or base64.b64encode(der).decode("ascii")!=body:raise ValueError
        context=ssl.create_default_context()
        # Add only this CA to a dedicated context; preserve legitimate
        # runtime/system roots, without mutating global trust or a shared context.
        before=set(context.get_ca_certs(binary_form=True))
        before_count=context.cert_store_stats()
        context.load_verify_locations(cadata=der)
        after=context.get_ca_certs(binary_form=True)
        after_count=context.cert_store_stats()
        added=int(der not in before)
        if (set(after)!=before|{der} or after_count["x509"]!=before_count["x509"]+added
                or after_count["x509_ca"]!=before_count["x509_ca"]+added
                or after_count["crl"]!=before_count["crl"]):raise ValueError
        cert=context.get_ca_certs()[after.index(der)]
        now=time.time()
        if not ssl.cert_time_to_seconds(cert["notBefore"])<=now<ssl.cert_time_to_seconds(cert["notAfter"]):raise ValueError
        if not context.check_hostname or context.verify_mode!=ssl.CERT_REQUIRED:raise ValueError
        return context
    except (ValueError,TypeError,KeyError,OverflowError,ssl.SSLError):
        raise ValueError("invalid Hermes CA") from None


def fixed_local_catalogue_transport(operator_ca=""):
    """Fixed documented origin; no browser URL, no global trust changes."""
    return _BoundCatalogueTransport(approved_origin=DEFAULT_HERMES_BASE,
                                    tls_context=catalogue_tls_context(operator_ca))
