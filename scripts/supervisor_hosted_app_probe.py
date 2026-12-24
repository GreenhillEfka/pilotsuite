"""TEST image only: public startup witness, official own-App discovery, fixed retirement CAS.
No network credentials, broad API, native user token, or real App data.
"""
import asyncio, hashlib, json, os, re, socket, ssl, stat, sys
from pathlib import Path
from types import SimpleNamespace
from fixture_start import ROOT,DATA,RUN,FIXTURE_HOST,FIXTURE_SLUG,OPTION,CONFIRM,read_object,descriptor_valid,public_fields_only,create_private_json
from pilotsuite import VERSION,stable_presentation_publisher as publisher,stable_private_enrollment as options,stable_private_retirement as retirement

SOCKET='/run/supervisor/api/supervisor.sock'
PROBE=Path('/run/ps-pair-fixture-hosted')
HEX32=re.compile('[a-f0-9]{32}\\Z');DIGEST=re.compile('[a-f0-9]{64}\\Z')

def identity_context():
    if socket.gethostname()!=FIXTURE_HOST or Path(__file__).resolve()!=ROOT/'hosted_app_probe.py':raise ValueError('not fixture image')
    descriptor=read_object(ROOT/'fixture.json',2048)
    if not descriptor_valid(descriptor) or descriptor['app_version']!=VERSION or read_object(DATA/'ps-test-run.json',2048)!=descriptor:raise ValueError('unbound fixture')
    publisher.HOST=FIXTURE_HOST;publisher.SLUG=FIXTURE_SLUG;publisher.PUBLISHER_READY=True
    settings=SimpleNamespace(canonical_build=True,data_dir=DATA,options_path=DATA/'options.json')
    identity=publisher.load_identity(DATA)
    if identity is None:raise ValueError('identity missing')
    return descriptor,settings,identity

def digest_options(delivered):
    if public_fields_only(delivered)=='invalid':raise ValueError('invalid options')
    return hashlib.sha256(json.dumps(delivered,sort_keys=True,separators=(',',':'),ensure_ascii=True).encode()).hexdigest()

def record_startup(descriptor,delivered,admitted,generation):
    # Called by the actual fixture startup, not by a later exec. A receipt
    # predates bind and is not process/socket provenance on its own.
    checked,settings,identity=identity_context()
    if descriptor!=checked or not HEX32.fullmatch(generation):raise ValueError('startup mismatch')
    fresh=read_object(settings.options_path,131072)
    if fresh!=delivered:raise ValueError('changed options')
    candidate=options.enrollment_from_options(settings)
    if (public_fields_only(delivered)=='candidate')!=(candidate is not None):raise ValueError('invalid effective value')
    if retirement.current(settings)!=admitted:raise ValueError('changed admission')
    PROBE.mkdir(mode=0o700,parents=False,exist_ok=False)
    create_private_json(PROBE/'startup.json',{'source_commit':descriptor['source_commit'],'run_id':descriptor['run_id'],'generation':generation,'startup_options_sha256':digest_options(delivered),'effective_revision':candidate.revision if candidate else None,'private_candidate_prepared':admitted is not None})

async def discovery(descriptor,settings,identity):
    from aiohttp import ClientSession,ClientTimeout,UnixConnector
    if os.environ.get('SUPERVISOR_SOCKET')!=SOCKET or not stat.S_ISSOCK(os.stat(SOCKET,follow_symlinks=False).st_mode):raise ValueError('official App socket absent')
    async with ClientSession(connector=UnixConnector(path=SOCKET),timeout=ClientTimeout(total=10),trust_env=False) as session:
        async def call(method,path,body=None):
            if (method,path) not in {('GET','/addons/self/info'),('POST','/discovery')}:raise ValueError('invalid endpoint')
            async with session.request(method,'http://supervisor'+path,json=body,allow_redirects=False) as response:
                if response.status!=200:raise ValueError('Supervisor rejected')
                raw=await response.content.read(262145)
                if len(raw)>262144:raise ValueError('oversize')
                from fixture_start import pairs
                result=json.loads(raw,object_pairs_hook=pairs)
                if result.get('result')!='ok' or type(result.get('data')) is not dict:raise ValueError('invalid reply')
                return result['data']
        info=await call('GET','/addons/self/info')
        if info.get('protected') is not True or any(info.get(k) is not False for k in ('hassio_api','homeassistant_api','auth_api','host_network','ingress','docker_api')):raise ValueError('fixture authority mismatch')
        # Never output the full info or options, even though only this fixture's
        # two public fields exist. The supported declared discovery endpoint is
        # allowed using the App's own socket without hassio_api.
        offer=publisher.discovery_announcement(identity,self_info=info,version=VERSION)
        if offer is None:raise ValueError('not current fixture App')
        result=await call('POST','/discovery',offer)
        uuid=result.get('uuid')
        if type(uuid) is not str or not re.fullmatch('[a-f0-9-]{32,36}',uuid):raise ValueError('no official uuid')
        return {'uuid':uuid}

def snapshot(descriptor,settings,identity):
    startup=read_object(PROBE/'startup.json',2048)
    if startup.get('source_commit')!=descriptor['source_commit'] or startup.get('run_id')!=descriptor['run_id']:raise ValueError('stale witness')
    generation=startup.get('generation')
    if type(generation) is not str or not HEX32.fullmatch(generation):raise ValueError('generation')
    existing=read_object(RUN/(generation+'.json'),2048)
    if existing.get('boot_generation')!=generation or existing.get('private_candidate_prepared') is not startup.get('private_candidate_prepared'):raise ValueError('inconsistent witness')
    if digest_options(read_object(settings.options_path,131072))!=startup.get('startup_options_sha256'):raise ValueError('startup values no longer current')
    leaf=hashlib.sha256(ssl.PEM_cert_to_DER_cert((identity.directory/'server.pem').read_text('ascii'))).hexdigest()
    return {'generation':generation,'startup_options_sha256':startup['startup_options_sha256'],'effective_revision':startup['effective_revision'],'private_candidate_prepared':startup['private_candidate_prepared'],'instance':identity.instance,'ca':identity.ca,'leaf_sha256':leaf,'retirement':retirement.status(settings)}

def cas(descriptor,settings,command):
    # Trusted ephemeral host controller only, fixed JSON supplied on stdin.
    # No generic endpoint, shell command, or arbitrary path. Test-only App
    # image includes no remote action/enrollment interface.
    if type(command) is not dict or set(command)!={'operation','expected_generation','expected_revision','confirmed_revision','run_id'} or command['run_id']!=descriptor['run_id']:raise ValueError('invalid CAS')
    rev=command['confirmed_revision'];expected=command['expected_revision'];gen=command['expected_generation']
    if type(rev) is not str or not DIGEST.fullmatch(rev) or type(gen) is not int or gen<0 or (expected is not None and (type(expected) is not str or not DIGEST.fullmatch(expected))):raise ValueError('invalid revision')
    if command['operation']=='initialize' and gen==0 and expected is None and retirement.status(settings) is None:
        return retirement.initialize(settings,confirmed_revision=rev)
    if command['operation'] in ('admit','revoke'):
        return retirement.apply(settings,operation=command['operation'],expected_generation=gen,expected_revision=expected,confirmed_revision=rev)
    return None

def main():
    if len(sys.argv)!=2 or sys.argv[1] not in ('snapshot','discovery','cas'):raise ValueError('unknown action')
    descriptor,settings,identity=identity_context()
    if sys.argv[1]=='snapshot':value=snapshot(descriptor,settings,identity)
    elif sys.argv[1]=='discovery':value=asyncio.run(discovery(descriptor,settings,identity))
    else:
        from fixture_start import pairs
        raw=sys.stdin.buffer.read(4097)
        if not 1<=len(raw)<=4096:raise ValueError('oversize CAS')
        value=cas(descriptor,settings,json.loads(raw,object_pairs_hook=pairs))
    print(json.dumps(value,sort_keys=True,separators=(',',':')))
if __name__=='__main__':
    try:main()
    except Exception:raise SystemExit('Fixture probe rejected') from None
