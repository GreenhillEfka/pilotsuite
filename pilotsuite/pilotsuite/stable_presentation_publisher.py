"""Staged App-owned, read-only presentation publisher.

No startup hook, Supervisor client, network announcement, HA credential or
main Ingress route. Private per-instance TLS identity is explicitly created
once, never silently regenerated or overwritten by App version changes.
"""
from dataclasses import dataclass,field
from hashlib import sha256
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
from secrets import token_hex
import shutil
import ssl
import stat
import subprocess
import time
from aiohttp import web
from . import VERSION

PUBLISHER_READY=False
DOMAIN='pilotsuite_single_action'
SLUG='0d79c5e8_pilotsuite'
HOST='0d79c5e8-pilotsuite'
PORT=8444
PROTOCOL='pilotsuite/native-presentation/1'
IDENTITY_DIR='stable-presentation-identity'
VERSION_RE=re.compile(r'0\.1\.0-alpha\.[1-9][0-9]{0,3}\Z')
HEX32=re.compile(r'[a-f0-9]{32}\Z')
FILES={'instance','ca.pem','server.pem','server.key'}
MAX_FILE=16384
MAX_BYTES=65536


def _command(*args):
    binary=shutil.which('openssl')
    if binary is None or not Path(binary).is_absolute():raise ValueError('local TLS provisioner unavailable')
    result=subprocess.run([binary,*args],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
                          check=False,timeout=12,env={'PATH':os.defpath,'LANG':'C'})
    if result.returncode!=0:raise ValueError('local TLS identity invalid')


def _private_file(directory,name):
    fd=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=directory)
    with os.fdopen(fd,'rb') as file:
        info=os.fstat(file.fileno())
        if (not stat.S_ISREG(info.st_mode) or stat.S_IMODE(info.st_mode)!=0o600 or info.st_uid!=os.geteuid()
                or info.st_nlink!=1 or not 1<=info.st_size<=MAX_FILE):raise ValueError('unsafe identity file')
        raw=file.read(MAX_FILE+1)
        if len(raw)!=info.st_size:raise ValueError('identity file changed')
        return raw


@dataclass(frozen=True,slots=True)
class Identity:
    instance:str
    ca:str=field(repr=False)
    fingerprint:str
    directory:Path=field(repr=False)
    # SSL context owns private key; it is never serialized or returned.
    ssl_context:ssl.SSLContext=field(repr=False,compare=False)


def load_identity(data_dir):
    """Existing identity only; malformed/missing/lost keys are never repaired."""
    path=Path(data_dir)/IDENTITY_DIR
    try:
        parent=os.open(path.parent,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
        try:directory=os.open(IDENTITY_DIR,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=parent)
        finally:os.close(parent)
        try:
            info=os.fstat(directory)
            if stat.S_IMODE(info.st_mode)!=0o700 or info.st_uid!=os.geteuid() or set(os.listdir(directory))!=FILES:return None
            files={name:_private_file(directory,name) for name in FILES}
            instance=files['instance'].decode('ascii');ca=files['ca.pem'].decode('ascii')
            if not HEX32.fullmatch(instance) or not re.fullmatch(r'-----BEGIN CERTIFICATE-----\n(?:[A-Za-z0-9+/=]+\n)+-----END CERTIFICATE-----\n',ca):return None
            der=ssl.PEM_cert_to_DER_cert(ca)
            trust=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT);trust.load_verify_locations(cadata=ca)
            if trust.get_ca_certs(binary_form=True)!=[der] or trust.cert_store_stats()['x509_ca']!=1:return None
            cert=trust.get_ca_certs()[0];now=time.time()
            if not ssl.cert_time_to_seconds(cert['notBefore'])<=now<ssl.cert_time_to_seconds(cert['notAfter']):return None
            # Directory is owned/private and files have been verified with
            # no-follow. Re-read all files around context loading; no unknown
            # path, external trust store, or guessed key is accepted.
            _command('verify','-CAfile',str(path/'ca.pem'),'-no-CApath','-no-CAstore','-verify_hostname',HOST,'-purpose','sslserver',str(path/'server.pem'))
            context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);context.minimum_version=ssl.TLSVersion.TLSv1_2
            context.load_cert_chain(path/'server.pem',path/'server.key')
            if (any(_private_file(directory,name)!=raw for name,raw in files.items())
                    or not os.path.samestat(info,os.stat(path,follow_symlinks=False))):return None
            return Identity(instance,ca,sha256(der).hexdigest(),path,context)
        finally:os.close(directory)
    except (OSError,ValueError,TypeError,UnicodeError,ssl.SSLError,subprocess.SubprocessError,KeyError,OverflowError):return None


def provision_identity(data_dir,*,confirmed):
    """Explicit first creation only, never on App startup or automatic update.

    Directory creation is exclusive. On partial failure retain the private
    incomplete directory for explicit review; do not generate a replacement.
    """
    if PUBLISHER_READY is not True or confirmed is not True:return None
    path=Path(data_dir)/IDENTITY_DIR
    try:
        parent=os.open(path.parent,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
        try:os.mkdir(IDENTITY_DIR,mode=0o700,dir_fd=parent)
        finally:os.close(parent)
    except FileExistsError:
        return load_identity(data_dir)
    except OSError:return None
    try:
        # A newly reserved 0700 directory contains no earlier user files.
        ca_key=path/'temporary-ca.key';csr=path/'temporary-server.csr';ext=path/'temporary-ext';serial=path/'temporary-ca.srl'
        ca=path/'ca.pem';cert=path/'server.pem';key=path/'server.key'
        _command('req','-x509','-newkey','rsa:2048','-nodes','-days','365','-subj','/CN=PilotSuite presentation instance CA',
                 '-addext','basicConstraints=critical,CA:TRUE,pathlen:0','-addext','keyUsage=critical,keyCertSign,cRLSign','-keyout',str(ca_key),'-out',str(ca))
        _command('req','-new','-newkey','rsa:2048','-nodes','-subj','/CN='+HOST,'-keyout',str(key),'-out',str(csr))
        with ext.open('x',encoding='ascii') as file:file.write('basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:'+HOST+'\n')
        _command('x509','-req','-in',str(csr),'-CA',str(ca),'-CAkey',str(ca_key),'-CAserial',str(serial),'-CAcreateserial','-days','364','-extfile',str(ext),'-out',str(cert))
        with os.fdopen(os.open(path/'instance',os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600),'w',encoding='ascii') as file:file.write(token_hex(16));file.flush();os.fsync(file.fileno())
        # Do not keep the issuer's signing key or CSR/serial in persistent
        # storage. Expiry is a deliberate re-enrollment, not key replacement.
        for temp in (ca_key,csr,ext,serial):temp.unlink()
        for file in (ca,cert,key):
            file.chmod(0o600)
            with file.open('rb') as fd:os.fsync(fd.fileno())
        for folder in (path,path.parent):
            fd=os.open(folder,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
            try:os.fsync(fd)
            finally:os.close(fd)
        return load_identity(data_dir)
    except (OSError,ValueError,subprocess.SubprocessError):
        # Failure after exclusive creation never replaces an established
        # identity. Remove only this attempt's known issuer work files.
        for name in ('temporary-ca.key','temporary-server.csr','temporary-ext','temporary-ca.srl'):
            try:(path/name).unlink(missing_ok=True)
            except OSError:pass
        return None


def discovery_announcement(identity,*,self_info,version):
    """Build only the exact documented Supervisor POST /discovery payload.

    self_info must be the current read-only /addons/self/info observation
    from the actual Supervisor. That read and announcement are NOT mounted.
    No user/HA credential, runtime data, version-specific digest or private
    key participates; ordinary App version changes preserve the binding.
    """
    if (PUBLISHER_READY is not True or type(identity) is not Identity or type(self_info) is not dict
            or self_info.get('slug')!=SLUG or self_info.get('hostname')!=HOST or self_info.get('version')!=version
            or type(version) is not str or not VERSION_RE.fullmatch(version) or self_info.get('state')!='started'
            or type(self_info.get('discovery')) is not list or self_info['discovery'].count(DOMAIN)!=1):return None
    fresh=load_identity(identity.directory.parent)
    if not fresh or fresh!=identity:return None
    return {'service':DOMAIN,'config':{'protocol':PROTOCOL,'host':HOST,'port':PORT,'instance':identity.instance,
            'ca':identity.ca,'ca_sha256':identity.fingerprint}}


class _Handbook(HTMLParser):
    """Read exact static packaged owner-help sections, not arbitrary house data."""
    sections=('start','zugang','brain','bedienung','hilfe')
    def __init__(self):super().__init__(convert_charrefs=True);self.open=None;self.heading=False;self.cards={}
    def handle_starttag(self,tag,attrs):
        if tag=='section':
            key=dict(attrs).get('id')
            self.open=key if key in self.sections and key not in self.cards else None
            if self.open:self.cards[self.open]=[[],[]]
        if self.open and tag=='h2':self.heading=True
        if tag in ('script','iframe','object','img','style'):raise ValueError('unexpected executable/media markup')
    def handle_endtag(self,tag):
        if tag=='h2':self.heading=False
        if tag=='section':self.open=None
    def handle_data(self,data):
        if self.open and data.strip():self.cards[self.open][0 if self.heading else 1].append(' '.join(data.split()))


LAYOUT_PATH=Path(__file__).with_name('web')/'native-presentation-layout.json'
LAYOUT_SCHEMA='pilotsuite/zone-summary-layout/1'


def packaged_layout():
    """Fixed release-owned file. No runtime input, hidden metric or command."""
    def pairs(items):
        result={}
        for key,value in items:
            if key in result:raise ValueError('duplicate layout key')
            result[key]=value
        return result
    try:
        raw=LAYOUT_PATH.read_bytes()
        if not 1<=len(raw)<=2048:return None
        value=json.loads(raw,object_pairs_hook=pairs)
        if (type(value) is not dict or set(value)!={'schema','order','density'} or value['schema']!=LAYOUT_SCHEMA
                or type(value['order']) is not list or len(value['order'])!=4 or any(type(key) is not str for key in value['order'])
                or set(value['order'])!={'temperature','humidity','illuminance','coverage'} or value['density'] not in ('standard','compact')):return None
        return value
    except (OSError,ValueError,TypeError,UnicodeError,RecursionError):return None

def presentation_bundle(version,identity):
    if type(version) is not str or not VERSION_RE.fullmatch(version) or type(identity) is not Identity:return None
    path=Path(__file__).with_name('web')/'project-wiki.html'
    try:
        source=path.read_bytes()
        if len(source)>MAX_BYTES:return None
        parser=_Handbook();parser.feed(source.decode('utf-8','strict'));parser.close()
        if set(parser.cards)!=set(parser.sections):return None
        cards=[]
        for key in parser.sections:
            title,parts=parser.cards[key];title=' '.join(title);body=' '.join(parts)
            if (not 1<=len(title)<=120 or not 1<=len(body)<=4000 or any(c in title+body for c in '<>') or any(ord(c)<32 or ord(c)==127 for c in title+body)):return None
            cards.append({'key':key,'title':title,'body':body})
        layout=packaged_layout()
        if layout is None:return None
        raw=json.dumps({'schema':PROTOCOL,'version':version,'cards':cards,'layout':layout},ensure_ascii=False,separators=(',',':')).encode()
        if len(raw)>MAX_BYTES:return None
        manifest=json.dumps({'protocol':PROTOCOL,'version':version,'sha256':sha256(raw).hexdigest(),'instance':identity.instance},separators=(',',':')).encode()
        return manifest,raw
    except (OSError,ValueError,UnicodeError):return None


def create_presentation_application(settings,*,version=VERSION):
    """Dedicated TLS-only JSON app; never wired to App startup or Ingress."""
    if PUBLISHER_READY is not True or settings.canonical_build is not True:return None
    identity=load_identity(settings.data_dir)
    data=presentation_bundle(version,identity)
    if data is None:return None
    app=web.Application(client_max_size=1024)
    def handler(body):
        async def read(request):
            if not request.secure or request.query or request.can_read_body or request.headers.get('Authorization') or request.headers.get('Cookie'):
                raise web.HTTPForbidden()
            return web.Response(body=body,content_type='application/json',headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
        return read
    for file,value in zip(('manifest.json','cards.json'),data,strict=True):
        app.router.add_get(f'/presentation/v1/{version}/{file}',handler(value),allow_head=False)
    return app,identity.ssl_context
