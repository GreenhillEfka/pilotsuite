"""Explicit hosted disposable TEST controller. Never launch from local or household runtime.
No external host/config argument, no generic command API; normal Supervisor operations only.
Current image lock is unresolved and intentionally prevents launch.
"""
import ast,hashlib,json,os,platform,re,select,shutil,stat,subprocess,sys,tempfile,time
from pathlib import Path
from datetime import datetime,timezone
from uuid import uuid4
from build_supervisor_private_test_artifact import generate as generate_fixture,FILES as PUBLIC_FIXTURE_FILES

ROOT=Path(__file__).resolve().parents[1];SOURCE='bf82d659de7623ef54629288f684cc0f54d20a85';TREE='42d98a790d6c3b98d8a76dd94945a586f1b071fc'
SUP='hassio_supervisor';CORE='homeassistant';APP='app_local_ps_pair_fixture';HOST='local-ps-pair-fixture';SLUG='local_ps_pair_fixture';DATA=Path('/tmp/supervisor/data');CORE_VERSION='2026.12.3';SUP_VERSION='2026.12.4'
LOCK=ROOT/'scripts/supervisor_hosted_image_lock.json';DIGEST=re.compile('sha256:[0-9a-f]{64}\\Z')
# Independently resolved official Linux/amd64 manifest and config digests,
# public read-only GHCR proof run 51581606960 (job 159424753053).
# An otherwise syntactically valid lock is NOT authority to select stock.
APPROVED_STOCK_IMAGES=(
    ('supervisor','sha256:500a8ab77152a959dc6288ee651e0993a99a15a58030308ea77e96bba9ba0e28','sha256:7aee141ec6403889facb305e8a500d094d773dba051835c45cc7cf2edaf121d0'),
    ('core','sha256:5c8c10f319f16418232cb09f2dc2b0c72050a4a2a1dd2c162121598dfbd1fa44','sha256:6ef425ef53246e66bbc631247684467693e1fdc7acc7cb637b316c6852cb7ff6'),
)
SUP_CREATED_ID=None
ADDED=frozenset({'scripts/supervisor_hosted_app_probe.py','scripts/supervisor_hosted_core_probe.py','scripts/supervisor_hosted_core_client.py','scripts/supervisor_hosted_controller.py','scripts/supervisor_hosted_image_lock.json','scripts/test_supervisor_hosted_controller.py','scripts/supervisor_hosted_controller.md','.github/workflows/supervisor-hosted-fixture.yml'})

def unique(items):
    out={}
    for key,value in items:
        if key in out:raise ValueError('duplicate field')
        out[key]=value
    return out

def image_lock(raw):
    val=json.loads(raw,object_pairs_hook=unique)
    if set(val)!={'supervisor','core','review'}:raise ValueError('image lock roster')
    for key,repo,ver in (('supervisor','ghcr.io/home-assistant/amd64-hassio-supervisor',SUP_VERSION),('core','ghcr.io/home-assistant/qemux86-64-homeassistant',CORE_VERSION)):
        item=val[key]
        if type(item) is not dict or set(item)!={'repository','version','manifest_digest','config_digest'} or item['repository']!=repo or item['version']!=ver or any(type(item[k]) is not str or not DIGEST.fullmatch(item[k]) for k in ('manifest_digest','config_digest')):raise ValueError('official image digest unresolved')
    review=val['review'];fixed=ADDED-{'scripts/supervisor_hosted_image_lock.json'}
    if (type(review) is not dict or set(review)!={'source_commit','source_tree','file_sha256'}
        or any(type(review.get(key)) is not str or not re.fullmatch('[0-9a-f]{40}',review[key]) for key in ('source_commit','source_tree'))
        or type(review['file_sha256']) is not dict or set(review['file_sha256'])!=fixed
        or any(type(v) is not str or not re.fullmatch('[0-9a-f]{64}',v) for v in review['file_sha256'].values())):raise ValueError('independent source review unresolved')
    return val

def verify_review(review):
    # The independent reviewer must supply reviewed SHA/tree/file hashes in the
    # digest-lock-only child. Self-reported metadata alone is not reviewer authority;
    # root must externally verify/authorize exact transfer and role before triggering.
    source=review['source_commit'];head=run(['git','-C',str(ROOT),'rev-parse','HEAD'])
    parents=run(['git','-C',str(ROOT),'rev-list','--parents','-n1',head]).split()
    if parents!=[head,source] or run(['git','-C',str(ROOT),'rev-parse',source+'^{tree}'])!=review['source_tree']:raise ValueError('not exact lock-only successor')
    if run(['git','-C',str(ROOT),'diff','--name-only',source,head])!='scripts/supervisor_hosted_image_lock.json':raise ValueError('non-lock successor change')
    run(['git','-C',str(ROOT),'merge-base','--is-ancestor',SOURCE,source])
    if set(run(['git','-C',str(ROOT),'diff','--name-only',SOURCE,source]).splitlines())!=ADDED:raise ValueError('nonfixture reviewed source')
    for name,digest in review['file_sha256'].items():
        raw=subprocess.check_output(['git','-C',str(ROOT),'show',source+':'+name],stderr=subprocess.DEVNULL)
        if hashlib.sha256(raw).hexdigest()!=digest or hashlib.sha256((ROOT/name).read_bytes()).hexdigest()!=digest:raise ValueError('reviewed content changed')

def run(args,*,timeout=60,stdin=None):
    # Never print raw subprocess output/exception or credentials. All commands are
    # internal fixed operations, no caller-supplied shell command or external host.
    result=subprocess.run(args,input=stdin,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=timeout,check=False)
    if result.returncode or len(result.stdout)>2_000_000:raise ValueError('fixed operation rejected')
    return result.stdout.decode('utf-8','strict').strip()
def docker(*args,timeout=60,stdin=None):return run(['docker',*args],timeout=timeout,stdin=stdin)
def stage(name):print(json.dumps({'stage':name,'passed':True}),flush=True)
def wait_until(check,seconds=300):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        try:
            value=check()
            if value:return value
        except (ValueError,subprocess.SubprocessError, OSError):pass
        time.sleep(3)
    raise ValueError('readiness timed out')
def require_approved_stock_images(pins):
    for name,manifest,config in APPROVED_STOCK_IMAGES:
        if pins[name]['manifest_digest']!=manifest or pins[name]['config_digest']!=config:
            raise ValueError('not the approved exact stock image lock')
    return True

def preflight():
    pins=image_lock(LOCK.read_bytes())  # intentionally first; no privileged action without reviewed digests
    require_approved_stock_images(pins)
    if (os.environ.get('GITHUB_ACTIONS')!='true' or os.environ.get('RUNNER_ENVIRONMENT')!='github-hosted'
            or os.environ.get('GITHUB_REPOSITORY')!='GreenhillEfka/pilotsuite' or os.environ.get('GITHUB_EVENT_NAME')!='push'
            or os.environ.get('GITHUB_REF')!='refs/heads/diagnostic/supervisor-141-hosted' or os.environ.get('DOCKER_HOST') or os.environ.get('DOCKER_CONTEXT')
            or platform.machine()!='x86_64' or os.geteuid()!=0 or not shutil.which('docker') or not stat.S_ISSOCK(os.stat('/run/docker.sock',follow_symlinks=False).st_mode)):
        raise ValueError('not fresh authorized hosted runner')
    if run(['git','-C',str(ROOT),'rev-parse',SOURCE+'^{tree}'])!=TREE or run(['git','-C',str(ROOT),'status','--porcelain']):raise ValueError('dirty or wrong public base')
    verify_review(pins['review'])
    if docker('context','show')!='default' or docker('context','inspect','default','--format','{{.Endpoints.docker.Host}}')!='unix:///var/run/docker.sock':raise ValueError('not local daemon')
    if docker('ps','-aq') or DATA.parent.exists() or Path('/run/supervisor').exists():raise ValueError('runner not fresh')
    if shutil.disk_usage('/tmp').free<15_000_000_000:raise ValueError('insufficient isolated disk')
    if (os.cpu_count() or 0)<4 or os.sysconf('SC_PAGE_SIZE')*os.sysconf('SC_PHYS_PAGES')<7_000_000_000:raise ValueError('insufficient isolated host resources')
    # Nothing outside this completed fresh-runner preflight acquires the
    # selected stock observer. There is no command-line/environment/lock
    # policy selector. Normal app_snapshot and wait_app remain strict.
    # This is the explicitly authorized isolated stock test, NOT seccomp
    # confinement: every actual App birth must match the narrow stock option.
    def stock_snapshot(expected_roster):
        return _app_snapshot(expected_roster,policy='exact-stock-disposable')
    return pins,stock_snapshot

def image_store():
    # Docker Engine documented store marker, not a heuristic inferred from Id.
    raw=docker('info','--format','{{.Driver}}|{{json .DriverStatus}}').split('|')
    if len(raw)!=2:raise ValueError('unknown image store')
    rows=json.loads(raw[1],object_pairs_hook=unique)
    if type(rows) is not list or any(type(r) is not list or len(r)!=2 or any(type(v) is not str for v in r) for r in rows):raise ValueError('unknown image store')
    markers=[v for k,v in rows if k=='driver-type']
    if raw[0]=='overlay2' and not markers:return 'classic'
    if raw[0]=='overlayfs' and markers==['io.containerd.snapshotter.v1']:return 'containerd'
    raise ValueError('unknown image store')

MANIFEST_MEDIA=frozenset({'application/vnd.oci.image.manifest.v1+json','application/vnd.docker.distribution.manifest.v2+json'})
def exact_manifest_descriptor(value,digest):
    if (type(value) is not dict or value.get('digest')!=digest or type(value.get('mediaType')) is not str
            or value['mediaType'] not in MANIFEST_MEDIA or type(value.get('size')) is not int or value['size']<=0):return False
    platform=value.get('platform')
    return platform is None or (type(platform) is dict and platform.get('os')=='linux' and platform.get('architecture')=='amd64' and platform.get('variant') in (None,''))

def pin(role,p):
    # Fixed receipt enums only. Prior independent raw GHCR verification binds
    # the exact single-platform manifest digest to the exact config digest.
    # Containerd's image Id is its target manifest; classic uses config Id.
    if role not in ('supervisor','core'):raise ValueError('unknown image role')
    def receipt(phase,outcome):
        print(json.dumps({'stage':'immutable_image_step','image':role,'phase':phase,'outcome':outcome}),flush=True)
    def checked(phase,operation):
        try:result=operation()
        except Exception:
            receipt(phase,'operation_failed');raise
        return result
    ref=p['repository']+'@'+p['manifest_digest']
    mode=checked('store',image_store);receipt('store',mode)
    checked('pull',lambda:docker('pull',ref,timeout=600));receipt('pull','passed')
    expected_id=p['config_digest'] if mode=='classic' else p['manifest_digest']
    if checked('inspect_engine_id',lambda:docker('image','inspect','--format','{{.Id}}',ref))!=expected_id:
        receipt('inspect_engine_id','mismatch');raise ValueError('verified engine image mismatch')
    receipt('inspect_engine_id','passed')
    if checked('inspect_platform',lambda:docker('image','inspect','--format','{{.Os}}|{{.Architecture}}',ref))!='linux|amd64':
        receipt('inspect_platform','mismatch');raise ValueError('verified image platform mismatch')
    receipt('inspect_platform','passed')
    if mode=='containerd':
        descriptor=checked('inspect_manifest_descriptor',lambda:json.loads(docker('image','inspect','--format','{{json .Descriptor}}',ref),object_pairs_hook=unique))
        if not exact_manifest_descriptor(descriptor,p['manifest_digest']):
            receipt('inspect_manifest_descriptor','mismatch');raise ValueError('verified image manifest mismatch')
        receipt('inspect_manifest_descriptor','passed')
    def exact_repo():
        values=json.loads(docker('image','inspect','--format','{{json .RepoDigests}}',ref),object_pairs_hook=unique)
        return type(values) is list and all(type(v) is str for v in values) and ref in values
    if not checked('inspect_repo_digest',exact_repo):
        receipt('inspect_repo_digest','mismatch');raise ValueError('unverified immutable reference')
    receipt('inspect_repo_digest','passed')
    checked('tag',lambda:docker('tag',ref,p['repository']+':'+p['version']));receipt('tag','passed')
    return ref,expected_id,mode

def require_pinned_birth(name,p,attested):
    ref,expected_id,mode=attested
    if (mode not in ('classic','containerd') or ref!=p['repository']+'@'+p['manifest_digest']
            or expected_id!=(p['config_digest'] if mode=='classic' else p['manifest_digest']) or image_store()!=mode):
        raise ValueError('pinned image store changed')
    actual=birth(name)
    if actual[1]!=expected_id:raise ValueError('pinned runtime image mismatch')
    if mode=='containerd':
        desc=json.loads(docker('inspect','--format','{{json .ImageManifestDescriptor}}',actual[0]),object_pairs_hook=unique)
        if not exact_manifest_descriptor(desc,p['manifest_digest']):raise ValueError('pinned runtime manifest mismatch')
        if birth(name)!=actual:raise ValueError('pinned runtime changed during manifest check')
    return actual

def private_write(path,data):
    with path.open('xb') as f:f.write(data)
    path.chmod(0o600)

def exported_source(path):
    # Exact public source object, not private next-only data. Source bytes are
    # distinct from deliberately added fixture-only hooks.
    return subprocess.check_output(['git','-C',str(ROOT),'show',SOURCE+':'+path],stderr=subprocess.DEVNULL)

def stage_fixture_openssl(raw,production):
    # The fixture requires an OpenSSL CLI but the base does not declare it.
    # Reuse the exact already published dependency instruction from SOURCE,
    # never alter the source generator or substitute a package/version.
    base=b'FROM ghcr.io/home-assistant/base-python:3.14-alpine3.24-2026.06.1@sha256:f5a3334bf992c36fbf2d1a0fbd7138cc5689967c1f98e3982111195be273eb76'
    install=b'RUN apk add --no-cache openssl=3.5.10-r0 && openssl version'
    guard=b'RUN test "${BUILD_ARCH}" = amd64 && command -v openssl && pip --isolated install --no-index --no-cache-dir --only-binary=:all: --require-hashes --requirement requirements-amd64.lock'
    if (type(raw) is not bytes or type(production) is not bytes
            or hashlib.sha256(production).hexdigest()!='1aba84fae0ffca905e13a76dd624c9b3f44100430cb71141dd68b2f5cb6df61a'
            or production.splitlines().count(base+b' AS base')!=1
            or production.splitlines().count(install)!=1
            or raw.splitlines().count(base)!=1 or not raw.startswith(base+b'\n')
            or raw.splitlines().count(guard)!=1 or raw.count(guard+b'\n')!=1
            or install in raw or b'apk add' in raw):
        raise ValueError('unexpected public OpenSSL fixture dependency source')
    return raw.replace(guard+b'\n',install+b'\n'+guard+b'\n',1)

def stage_fixture(work,run_id):
    original=generate_fixture(SOURCE,run_id,work/'ps_pair_fixture')
    staged=work/'hosted';staged.mkdir(mode=0o700)
    for p in sorted(original.rglob('*')):
        if p.is_file():
            name=p.relative_to(original);target=staged/name;target.parent.mkdir(parents=True,exist_ok=True)
            raw=p.read_bytes()
            if name.as_posix()=='fixture_start.py':
                needle=b'    async def started(_app):\n';assert raw.count(needle)==1
                raw=raw.replace(needle,needle+b'        from hosted_app_probe import record_startup\n        record_startup(descriptor,delivered,admitted,generation)\n')
            elif name.as_posix()=='Dockerfile':
                raw=stage_fixture_openssl(raw,exported_source('pilotsuite/Dockerfile'))
                needle=b'COPY fixture_start.py fixture.json ./\n';assert raw.count(needle)==1
                raw=raw.replace(needle,b'COPY fixture_start.py fixture.json hosted_app_probe.py ./\nCOPY config.yaml Dockerfile fixture-receipt.json hosted-source-receipt.json ./source-meta/\n')
            private_write(target,raw)
    private_write(staged/'hosted_app_probe.py',(ROOT/'scripts/supervisor_hosted_app_probe.py').read_bytes())
    # Original receipt intentionally differs from staged hooks; separately bind each
    # adapted test-only member; no false claim of production App byte identity.
    members={str(x.relative_to(staged)):hashlib.sha256(x.read_bytes()).hexdigest() for x in staged.rglob('*') if x.is_file()}
    private_write(staged/'hosted-source-receipt.json',json.dumps({'source':SOURCE,'run_id':run_id,'members':members},sort_keys=True).encode())
    return staged

def stock_config_state(cfg):
    # lstat: absence can be transient during stock bootstrap; any other
    # type (including a dangling symlink) is never treated as readiness.
    existing=cfg/'configuration.yaml';backup=cfg/'configuration.yaml.original-fixture'
    if not stat.S_ISDIR(cfg.lstat().st_mode):raise ValueError('unowned config directory')
    try:backup.lstat()
    except FileNotFoundError:pass
    else:raise ValueError('unowned config path')
    try:info=existing.lstat()
    except FileNotFoundError:return 'missing',None
    if stat.S_ISLNK(info.st_mode):return 'symlink',None
    if not stat.S_ISREG(info.st_mode):return 'wrong_type',None
    return 'ready',(info.st_dev,info.st_ino,info.st_mode,info.st_size,info.st_mtime_ns,info.st_ctime_ns)

def wait_stock_config(cfg,assert_birth,seconds=300):
    end=time.monotonic()+seconds;previous=None
    while time.monotonic()<end:
        assert_birth()
        status,witness=stock_config_state(cfg)
        if status!=previous:
            print(json.dumps({'stage':'stock_config_readiness','outcome':status}),flush=True);previous=status
        if status=='ready':
            assert_birth()
            if time.monotonic()>=end:break
            return witness
        if status!='missing':raise ValueError('unowned config path')
        time.sleep(3)
    raise ValueError('stock config readiness timed out')

def require_direct_core_port(read_info,assert_birth):
    assert_birth();value=read_info();assert_birth()
    data=value.get('data') if type(value) is dict and value.get('result')=='ok' else None
    if type(data) is not dict or data.get('version')!=CORE_VERSION or type(data.get('port')) is not int or data['port']!=80 or data.get('ssl') is not False:
        print(json.dumps({'stage':'stock_core_direct_port','outcome':'mismatch'}),flush=True);raise ValueError('stock supervised direct port unavailable')
    print(json.dumps({'stage':'stock_core_direct_port','outcome':'ready'}),flush=True)

def wait_stock_onboarding(container_id,assert_birth,seconds=300):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        assert_birth()
        # Direct supervised stock port. HTTPConnection never follows a redirect.
        try:status=docker('exec',container_id,'python3','-c','import http.client;c=http.client.HTTPConnection("127.0.0.1",80,timeout=3);c.request("GET","/api/onboarding");print(c.getresponse().status);c.close()',timeout=10)
        except (ValueError,subprocess.SubprocessError,OSError):status=None
        if type(status) is str and re.fullmatch('3[0-9]{2}',status):
            print(json.dumps({'stage':'stock_core_direct_http','outcome':'redirect_rejected'}),flush=True);raise ValueError('unexpected stock redirect')
        if status=='200':
            assert_birth()
            if time.monotonic()>=end:break
            return
        time.sleep(3)
    raise ValueError('stock onboarding readiness timed out')

SUPERVISOR_STATES=frozenset({'initialize','setup','startup','running','freeze','shutdown','stopping','close'})
def supervisor_state(value):
    if type(value) is not dict or value.get('result')!='ok' or type(value.get('data')) is not dict:raise ValueError('Supervisor state unavailable')
    data=value['data'];state=data.get('state')
    if data.get('supervisor')!=SUP_VERSION or data.get('homeassistant')!=CORE_VERSION or type(state) is not str or state not in SUPERVISOR_STATES:raise ValueError('Supervisor state unavailable')
    return state

def wait_supervisor_running(read_info,assert_birth,seconds=300):
    # The stock /core/restart endpoint requires Supervisor CoreState.RUNNING,
    # not merely a responsive Home Assistant onboarding HTTP endpoint.
    end=time.monotonic()+seconds;previous=None
    while time.monotonic()<end:
        assert_birth()
        try:state=supervisor_state(read_info())
        except (ValueError,TypeError,subprocess.SubprocessError,OSError):
            print(json.dumps({'stage':'stock_supervisor_readiness','outcome':'unavailable'}),flush=True);raise ValueError('Supervisor state unavailable') from None
        assert_birth()
        if state!=previous:
            print(json.dumps({'stage':'stock_supervisor_readiness','outcome':state}),flush=True);previous=state
        if state=='running':
            if time.monotonic()>=end:break
            return
        if state not in ('initialize','setup','startup'):raise ValueError('Supervisor not in ordinary startup')
        time.sleep(3)
    raise ValueError('Supervisor running readiness timed out')

def require_supervisor_running(read_info,assert_birth):
    assert_birth()
    try:state=supervisor_state(read_info())
    except (ValueError,TypeError,subprocess.SubprocessError,OSError):
        print(json.dumps({'stage':'stock_supervisor_pre_restart','outcome':'unavailable'}),flush=True);raise ValueError('Supervisor state unavailable') from None
    assert_birth()
    print(json.dumps({'stage':'stock_supervisor_pre_restart','outcome':state}),flush=True)
    if state!='running':raise ValueError('Supervisor not running before restart')

def fixture_cli_once(operation):
    # Exact isolated stock check/restart only, no switches or arbitrary paths.
    if operation not in ('check','restart'):raise ValueError('unexpected fixture CLI operation')
    def receipt(outcome):
        print(json.dumps({'stage':'fixture_core_cli','operation':operation,'outcome':outcome}),flush=True)
    try:
        result=subprocess.run(['docker','exec','hassio_cli','ha','core',operation,'--no-progress','--raw-json'],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=150,check=False)
    except (OSError,subprocess.SubprocessError):
        receipt('operation_failed');raise ValueError('fixture CLI failed') from None
    if result.returncode!=0:
        receipt('cli_exit_nonzero');raise ValueError('fixture CLI failed')
    try:
        if type(result.stdout) is not bytes or len(result.stdout)>2_000_000:raise ValueError('invalid fixture CLI response')
        value=json.loads(result.stdout,object_pairs_hook=unique)
        if type(value) is not dict or type(value.get('result')) is not str:raise ValueError('invalid fixture CLI response')
    except (ValueError,UnicodeError):
        receipt('malformed_response');raise ValueError('fixture CLI response unavailable') from None
    if value['result']!='ok':receipt('api_non_ok');raise ValueError('fixture CLI API rejected')
    receipt('ok')

def perform_initial_restart(read_info,assert_birth):
    assert_birth();stage('fixture_core_before_restart_birth_attested')
    fixture_cli_once('check');stage('fixture_core_config_check_passed')
    require_supervisor_running(read_info,assert_birth)
    fixture_cli_once('restart');stage('fixture_core_restart_accepted')

def stage_core(run_id,*,confirm_current_config):
    confirm_current_config();stage('core_staging_prewrite_guard')
    cfg=DATA/'homeassistant';mods=cfg/'custom_components';mods.mkdir(mode=0o700,exist_ok=False)
    stage('core_staging_mods_directory_created')
    native=mods/'pilotsuite_single_action';native.mkdir(mode=0o700);stage('core_staging_native_directory_created')
    names=run(['git','-C',str(ROOT),'ls-tree','-r','--name-only',SOURCE,'custom_components/pilotsuite_single_action']).splitlines()
    prefix='custom_components/pilotsuite_single_action/'
    for path in names:
        assert path.startswith(prefix);rel=Path(path[len(prefix):]);assert '..' not in rel.parts
        target=native/rel;target.parent.mkdir(parents=True,exist_ok=True);private_write(target,exported_source(path))
    stage('core_staging_native_roster_copied')
    test=mods/'ps_hosted_pair_probe';test.mkdir(mode=0o700)
    private_write(test/'__init__.py',(ROOT/'scripts/supervisor_hosted_core_probe.py').read_bytes())
    private_write(test/'manifest.json',b'{"domain":"ps_hosted_pair_probe","name":"Disposable test only","version":"1.0.0","dependencies":["pilotsuite_single_action","hassio"],"codeowners":[],"iot_class":"local_push"}')
    private_write(test/'fixture.json',json.dumps({'fixture_only':True,'source_commit':SOURCE,'run_id':run_id}).encode())
    stage('core_staging_probe_files_written')
    src=exported_source('scripts/check_core_private_maintenance_mtls.py').decode();func=[n for n in ast.parse(src).body if isinstance(n,ast.FunctionDef) and n.name=='cert'];assert len(func)==1
    stage('core_staging_cert_extraction_ready')
    header='from datetime import datetime,timedelta,timezone\nimport os\nfrom types import SimpleNamespace as N\nfrom cryptography import x509\nfrom cryptography.hazmat.primitives import hashes,serialization\nfrom cryptography.hazmat.primitives.asymmetric import rsa\nfrom cryptography.x509.oid import NameOID,ExtendedKeyUsageOID\n'
    private_write(test/'cert_fixture.py',(header+ast.get_source_segment(src,func[0])+'\n').encode());stage('core_staging_cert_written')
    private_write(cfg/'ps_hosted_core_client.py',(ROOT/'scripts/supervisor_hosted_core_client.py').read_bytes());stage('core_staging_client_written')
    stage_core_config(cfg,confirm_current_config())

def stage_core_config(cfg,expected_config):
    existing=cfg/'configuration.yaml';backup=cfg/'configuration.yaml.original-fixture'
    if backup.exists() or backup.is_symlink():raise ValueError('unowned config path')
    stage('core_staging_config_backup_absent')
    status,witness=stock_config_state(cfg)
    if status!='ready' or witness!=expected_config:raise ValueError('unowned config path or changed stock config')
    stage('core_staging_config_current_regular')
    existing.rename(backup);stage('core_staging_config_backup_preserved')
    private_write(existing,b'homeassistant:\n  name: Disposable Pair Probe\n  latitude: 0\n  longitude: 0\n  elevation: 0\n  unit_system: metric\n  time_zone: UTC\n\ndefault_config:\n\npilotsuite_single_action:\n  native_zones: true\n  native_sidebar: false\nps_hosted_pair_probe:\n');stage('core_staging_config_written')

def birth(name):
    # Exact targeted scalars only, not full inspect/environment/mount dump.
    x=docker('inspect','--format','{{.Id}}|{{.Image}}|{{.State.Pid}}|{{.State.StartedAt}}|{{.State.Running}}',name).split('|')
    if len(x)!=5 or not re.fullmatch('[0-9a-f]{64}',x[0]) or not DIGEST.fullmatch(x[1]) or not x[2].isdigit() or int(x[2])<=0 or x[4]!='true':raise ValueError('container birth unavailable')
    return tuple(x)
def required_mounts(rows):
    # Narrow projection only: stock DockerApp uses mandatory read-only /dev,
    # exact fixture private /data, own read-only API socket and CID, optional tmpfs.
    required={('bind','/dev','/dev',False),('bind',str(DATA/'apps/data'/SLUG),'/data',True),('bind','/run/supervisor/supervisor/apps/'+SLUG,'/run/supervisor/api',False),('bind',str(DATA/'cid_files'/(APP+'.cid')),'/run/cid',False)}
    optional={('tmpfs','','/dev/shm',True)}
    if type(rows) is not list or any(type(r) is not list or len(r)!=4 or any(type(v) is not str for v in r[:3]) or type(r[3]) is not bool for r in rows):raise ValueError('unclear mounts')
    actual={tuple(r) for r in rows}
    if len(actual)!=len(rows) or not required<=actual or not actual<=required|optional:raise ValueError('unapproved App mount')
    return True

def staged_roster(staged):
    expected={}
    for p in staged.rglob('*'):
        if p.is_file():
            name=p.relative_to(staged).as_posix()
            routed='source-meta/'+name if name in ('config.yaml','Dockerfile','fixture-receipt.json','hosted-source-receipt.json') else name
            expected[routed]=hashlib.sha256(p.read_bytes()).hexdigest()
    fixed=set(PUBLIC_FIXTURE_FILES)|{'fixture.json','fixture_start.py','hosted_app_probe.py','source-meta/config.yaml','source-meta/Dockerfile','source-meta/fixture-receipt.json','source-meta/hosted-source-receipt.json'}
    if set(expected)!=fixed:raise ValueError('unexpected immutable staged roster')
    return expected

def verify_running_roster(container,expected):
    # No options, key or data path is readable by this fixed digest operation.
    names=sorted(expected)
    script='import hashlib,json,pathlib;root=pathlib.Path("/opt/ps-test-fixture");names='+repr(names)+';paths=list(root.rglob("*"));assert not any(p.is_symlink() for p in paths);assert {str(p.relative_to(root)) for p in paths if p.is_file()}==set(names);print(json.dumps({n:hashlib.sha256((root/n).read_bytes()).hexdigest() for n in names},sort_keys=True))'
    observed=json.loads(docker('exec',container,'python3','-c',script),object_pairs_hook=unique)
    if observed!=expected:raise ValueError('running fixture source does not match staged exact receipt')

def require_isolated_app(network_mode,profile,namespaces,network_names,*,policy="strict"):
    # Pinned Supervisor creates a default network first, attaches hassio, then
    # detaches the bridge. Only the exact final hassio membership is admissible.
    if network_mode not in ('default','hassio') or network_names!=['hassio'] or profile not in ('docker-default',SLUG):raise ValueError('unapproved App network or AppArmor profile')
    if type(namespaces) is not list or len(namespaces)!=8:raise ValueError('unclear App isolation')
    pid,ipc,uts,*rest=namespaces
    if pid not in ('','private') or ipc not in ('','private','shareable') or uts not in ('','private'):raise ValueError('unapproved App namespace')
    cap_add,devices,device_requests,device_rules,security=map(json.loads,rest)
    if any(v not in (None,[]) for v in (cap_add,devices,device_requests,device_rules)):raise ValueError('unapproved App capability or device')
    # Strict remains fail-closed. The isolated stock experiment separately
    # permits only the upstream exact security options, not arbitrary
    # relaxation or an unconfined AppArmor profile.
    if policy=='exact-stock-disposable':
        expected=['seccomp=unconfined']+(['apparmor='+SLUG] if profile==SLUG else [])
        if type(security) is not list or any(type(v) is not str for v in security) or sorted(security)!=sorted(expected):raise ValueError('not exact stock security options')
        return True
    if policy!='strict':raise ValueError('unapproved App isolation policy')
    allowed={'apparmor='+profile,'apparmor:'+profile,'no-new-privileges','no-new-privileges=true','no-new-privileges:true'}
    if security is not None and (type(security) is not list or any(type(v) is not str or v not in allowed for v in security) or len(set(security))!=len(security)):raise ValueError('unapproved App security option')
    return True

def isolation_observation(network_mode,profile,namespaces,network_names,*,policy):
    # Fixed predicate receipts only; deliberately no observed field values.
    if (type(namespaces) is not list or len(namespaces)!=8
            or any(type(v) is not str for v in namespaces)
            or type(network_names) is not list or not network_names
            or network_names[-1] is not None
            or any(type(v) is not str for v in network_names[:-1])):
        raise ValueError('unclear App isolation receipt shape')
    pid,ipc,uts,*rest=namespaces
    cap_add,devices,device_requests,device_rules,security=map(lambda v:json.loads(v,object_pairs_hook=unique),rest)
    # This diagnostic is deliberately only for the already approved isolated
    # stock policy; the ordinary strict observer remains unchanged.
    if policy!='exact-stock-disposable':raise ValueError('unexpected diagnostic policy')
    expected=['seccomp=unconfined']+(['apparmor='+SLUG] if profile==SLUG else [])
    return {
        'network_mode_allowed':network_mode in ('default','hassio'),
        'network_membership_exact':network_names[:-1]==['hassio'],
        'profile_allowed':profile in ('docker-default',SLUG),
        'pid_private':pid in ('','private'),
        'ipc_private':ipc in ('','private','shareable'),
        'uts_private':uts in ('','private'),
        'cap_add_empty':cap_add in (None,[]),
        'devices_empty':devices in (None,[]),
        'device_requests_empty':device_requests in (None,[]),
        'cgroup_rules_empty':device_rules in (None,[]),
        'security_options_exact':type(security) is list and all(type(v) is str for v in security) and sorted(security)==sorted(expected),
    }

def read_app_isolation(actual,network_mode,profile,*,policy):
    # Reuse the two existing exact-ID inspections. For the diagnostic only,
    # attest the same running birth immediately before/after any observation.
    diagnostic=policy=='exact-stock-disposable'
    if diagnostic and birth(APP)!=actual:raise ValueError('App birth changed before isolation')
    def receipt(outcome,**fields):
        if birth(APP)!=actual:raise ValueError('App birth changed during isolation')
        print(json.dumps({'stage':'fixture_app_isolation_predicates','outcome':outcome,**fields}),flush=True)
    try:
        namespaces=docker('inspect','--format','{{.HostConfig.PidMode}}|{{.HostConfig.IpcMode}}|{{.HostConfig.UTSMode}}|{{json .HostConfig.CapAdd}}|{{json .HostConfig.Devices}}|{{json .HostConfig.DeviceRequests}}|{{json .HostConfig.DeviceCgroupRules}}|{{json .HostConfig.SecurityOpt}}',actual[0]).split('|')
        network_raw=docker('inspect','--format','[{{range $name, $network := .NetworkSettings.Networks}}{{json $name}},{{end}}null]',actual[0])
    except (ValueError,OSError,subprocess.SubprocessError):
        if diagnostic:receipt('read_failed')
        raise
    try:
        network_names=json.loads(network_raw)
        if type(network_names) is not list or not network_names or network_names[-1] is not None:raise ValueError('unclear App network')
        observed=isolation_observation(network_mode,profile,namespaces,network_names,policy=policy) if diagnostic else None
    except (ValueError,TypeError):
        if diagnostic:receipt('shape_failed')
        raise
    if diagnostic:receipt('observed',**observed)
    return namespaces,network_names[:-1]

def app_snapshot(expected_roster):
    return _app_snapshot(expected_roster,policy='strict')

def _app_snapshot(expected_roster,*,policy):
    actual=birth(APP);stage('fixture_app_running_birth')
    fields=docker('inspect','--format','{{.Config.Hostname}}|{{.HostConfig.Privileged}}|{{.HostConfig.NetworkMode}}|{{.AppArmorProfile}}|{{json .HostConfig.PortBindings}}',APP).split('|')
    if len(fields)!=5 or fields[0]!=HOST or fields[1]!='false' or json.loads(fields[4]) not in (None,{}):raise ValueError('fixture protection/host mismatch')
    stage('fixture_app_host_protection_attested')
    # Only each allowed mount's four scalars, never full inspect or environment.
    fmt='[{{range $i, $m := .Mounts}}{{if $i}},{{end}}[{{json $m.Type}},{{json $m.Source}},{{json $m.Destination}},{{json $m.RW}}]{{end}}]'
    required_mounts(json.loads(docker('inspect','--format',fmt,actual[0])))
    stage('fixture_app_mounts_attested')
    namespaces,network_names=read_app_isolation(actual,fields[2],fields[3],policy=policy)
    require_isolated_app(fields[2],fields[3],namespaces,network_names,policy=policy)
    stage('fixture_app_isolation_attested');verify_running_roster(actual[0],expected_roster);stage('fixture_app_roster_attested')
    ip=docker('inspect','--format','{{.NetworkSettings.Networks.hassio.IPAddress}}',actual[0])
    if not ip.startswith('172.30.'):raise ValueError('wrong fixture network')
    stage('fixture_app_network_address_attested')
    # Real resolver from actual Core container, no substitution or forced DNS.
    resolved=json.loads(docker('exec',CORE,'python3','-c','import json,socket;print(json.dumps(sorted({x[4][0] for x in socket.getaddrinfo("local-ps-pair-fixture",8444,socket.AF_INET)})))'))
    if resolved!=[ip]:raise ValueError('actual DNS mismatch')
    stage('fixture_app_dns_attested')
    snapshot=json.loads(docker('exec',APP,'python3','/opt/ps-test-fixture/hosted_app_probe.py','snapshot'),object_pairs_hook=unique)
    stage('fixture_app_startup_snapshot_read')
    if birth(APP)!=actual:raise ValueError('App changed during snapshot')
    stage('fixture_app_snapshot_birth_unchanged');return actual,snapshot

def wait_app(expected_roster,prior=None,*,snapshot=app_snapshot):
    # Only readiness is retried, not a wrong identity or actual proof check.
    def ready():
        value=birth(APP)
        if prior is not None and value==prior:return False
        docker('exec',value[0],'test','-r','/run/ps-pair-fixture-hosted/startup.json')
        return value
    observed=wait_until(ready,180);stage('fixture_app_startup_file_ready')
    result=snapshot(expected_roster)
    if result[0]!=observed:raise ValueError('App birth changed during readiness')
    return result

def assert_restarted(prior,current,known_generations):
    old,previous=prior;new,now=current
    if old==new or old[1]!=new[1] or now['generation'] in known_generations or now['generation']==previous['generation'] or any(now[k]!=previous[k] for k in ('instance','ca','leaf_sha256')):raise ValueError('App birth or retained TLS identity unproven')
    known_generations.add(now['generation'])

def assert_delivery(snapshot,digest,revision,admitted):
    if snapshot['startup_options_sha256']!=digest or snapshot['effective_revision']!=revision or snapshot['private_candidate_prepared'] is not admitted:raise ValueError('saved/startup/effective pairing mismatch')

class InstallPhaseRejected(ValueError):
    def __init__(self,step):
        self.step=step
        super().__init__('stock App install phase rejected')

def exact_presence(value,expected):
    if value=='':return False
    if value==expected:return True
    raise ValueError('unexpected exact fixture presence result')

def install_failure_presence(assert_system,*,baseline=False):
    # Fixed identities from pinned .4 AppModel._image and App.path_data.
    # Mere presence is diagnostic only; not a successful build or admission.
    assert_system()
    tag='local/amd64-addon-ps_pair_fixture:0.1.0-alpha.141'
    container=exact_presence(docker('container','ls','--all','--filter','name=^/'+APP+'$','--format','{{.Names}}'),APP)
    image=exact_presence(docker('image','ls','--filter','reference='+tag,'--format','{{.Repository}}:{{.Tag}}'),tag)
    for path in (DATA,DATA/'apps',DATA/'apps/data'):
        if not stat.S_ISDIR(path.lstat().st_mode):raise ValueError('unexpected fixture data ancestor')
    try:info=(DATA/'apps/data'/SLUG).lstat()
    except FileNotFoundError:data=False
    else:
        if not stat.S_ISDIR(info.st_mode):raise ValueError('unexpected fixture data type')
        data=True
    assert_system()
    print(json.dumps({'stage':'fixture_app_pre_install_presence' if baseline else 'fixture_app_after_install_failure','container_present':container,'image_present':image,'data_directory_present':data}),flush=True)
    if baseline and (container or image or data):raise ValueError('fixture resources unexpectedly present')

def builder_events(assert_system,since_ns,until_ns):
    # Only exact own stock builder; no logs or event payloads exported.
    # Historical Docker event cache is bounded: absence means unobserved,
    # never proof the builder did not run.
    if type(since_ns) is not int or type(until_ns) is not int or since_ns<=0 or not 0<until_ns-since_ns<=600_000_000_000:raise ValueError('invalid fixture event window')
    def stamp(ns):return f'{ns//1_000_000_000}.{ns%1_000_000_000:09d}'
    name='app_builder_'+SLUG
    assert_system()
    raw=docker('events','--since',stamp(since_ns),'--until',stamp(until_ns),
               '--filter','type=container','--filter','container='+name,
               '--filter','event=create','--filter','event=start','--filter','event=die','--filter','event=destroy',
               '--format','{{.Type}}|{{.Action}}|{{.Actor.ID}}|{{index .Actor.Attributes "name"}}|{{index .Actor.Attributes "exitCode"}}',timeout=15)
    rows=raw.splitlines()
    if len(rows)>16:raise ValueError('unexpected fixture event count')
    seen=set();identity=None;exit_status='unobserved';order=('create','start','die','destroy');last=-1
    for row in rows:
        fields=row.split('|')
        if len(fields)!=5:raise ValueError('unexpected fixture event shape')
        kind,action,uid,observed_name,code=fields
        if kind!='container' or action not in ('create','start','die','destroy') or not re.fullmatch('[a-f0-9]{64}',uid) or observed_name!=name or (identity is not None and identity!=uid) or action in seen:raise ValueError('unexpected fixture event identity')
        if order.index(action)<=last:raise ValueError('unexpected fixture event order')
        last=order.index(action)
        if action=='die':
            if not re.fullmatch(r'(?:0|[1-9][0-9]{0,2})',code) or int(code)>255:raise ValueError('unexpected builder exit')
            exit_status='zero' if code=='0' else 'nonzero'
        elif code!='':raise ValueError('unexpected builder exit attribute')
        identity=uid;seen.add(action)
    assert_system()
    print(json.dumps({'stage':'fixture_builder_historical_events','create_observed':'create' in seen,'start_observed':'start' in seen,'die_observed':'die' in seen,'destroy_observed':'destroy' in seen,'exit_observed':exit_status,'coverage':'bounded_cache_observation_only'}),flush=True)

def bounded_attempt_log(args,*,limit=131072,seconds=10):
    # Read only this local Docker CLI's bounded pipe. Never stream raw
    # bytes to stdout/stderr, disk, artifacts or exception text.
    proc=subprocess.Popen(args,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    end=time.monotonic()+seconds;data=bytearray()
    try:
        while True:
            remaining=end-time.monotonic()
            if remaining<=0 or not select.select([proc.stdout],[],[],remaining)[0]:raise ValueError('attempt log unavailable')
            chunk=os.read(proc.stdout.fileno(),min(4096,limit+1-len(data)))
            if not chunk:break
            data.extend(chunk)
            if len(data)>limit:raise ValueError('attempt log too large')
        if proc.wait(timeout=max(0.001,end-time.monotonic()))!=0:raise ValueError('attempt log rejected')
        return bytes(data)
    finally:
        if proc.poll() is None:proc.kill();proc.wait(timeout=2)
        proc.stdout.close()

def docker_log_ns(value):
    match=re.fullmatch(r'(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z',value)
    if not match:raise ValueError('unexpected attempt log timestamp')
    second=datetime.fromisoformat(match[1]).replace(tzinfo=timezone.utc)
    epoch=datetime(1970,1,1,tzinfo=timezone.utc);delta=second-epoch
    return (delta.days*86400+delta.seconds)*1_000_000_000+int((match[2] or '').ljust(9,'0'))

def classify_supervisor_attempt(raw,since_ns,until_ns):
    if type(raw) is not bytes or len(raw)>131072:raise ValueError('attempt log unavailable')
    lines=raw.decode('utf-8','strict').splitlines()
    if len(lines)>128:raise ValueError('attempt log rows exceeded')
    receipt={name:False for name in ('data_folder_logged','build_entered','build_error','image_pull_error','metadata_error')}
    tag='local/amd64-addon-ps_pair_fixture:0.1.0-alpha.141'
    # Stock bootstrap.py SupervisorLogFormatter, optional known SGR at edges.
    sgr=r'\x1b\[(?:0|3[1-7]|9[0-7])m'
    header=re.compile(r'(?:'+sgr+r')*(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}) (INFO|WARNING|ERROR|CRITICAL|DEBUG) \([A-Za-z0-9_ -]{1,64}\) \[([a-zA-Z0-9_.]+)\] (.*)')
    def metadata(msg):
        return msg.startswith("Can't get image metadata for "+tag+" after build: ") or msg=="Timeout getting image metadata for "+tag+" after build"
    # Pinned Supervisor docker/app.py:_build and docker/manager.py:run_command.
    # Only the exact fixture-linked first line can classify a nested failure.
    # The variable exception suffix remains private and is never searched.
    categories=set()
    number=r'(?:0|[1-9][0-9]{0,5})'
    image=r'docker:'+number+r'\.'+number+r'\.'+number+r'-cli'
    builder=re.escape('app_builder_'+SLUG)
    def build_category(msg,parent=False):
        if msg=="Timeout getting image metadata for "+tag+" after build" or re.fullmatch(r"Can't get image metadata for "+re.escape(tag)+r" after build: .+",msg):return 'build_metadata'
        if re.fullmatch(r'Docker build failed for '+re.escape(tag)+r' \(exit code (?:[1-9][0-9]{0,2})\)\. Build output:',msg):return 'build_exit_nonzero'
        if parent and (msg=='Timeout cleaning up existing builder container' or re.fullmatch(r"Can't clean up existing builder container: .+",msg)):return 'builder_cleanup'
        prefix="Can't build "+tag+": "
        if not msg.startswith(prefix) or len(msg)==len(prefix):return 'wrapped_unknown' if parent else None
        cause=msg[len(prefix):]
        if re.fullmatch(r"Timeout inspecting image "+image,cause) or re.fullmatch(r"Can't inspect image "+image+r": .+",cause):return 'builder_image_inspect'
        if re.fullmatch(r"Can't pull image "+image+r": .+",cause):return 'builder_image_pull'
        command="Can't execute command: "
        if cause.startswith(command) and len(cause)>len(command):
            detail=cause[len(command):]
            if any(re.fullmatch(pattern,detail) for pattern in (r"Timeout creating container from "+image,r"Image "+image+r" does not exist",r"Can't create container from "+image+r": .+")):return 'builder_container_create'
            if re.fullmatch(r"Timeout starting "+builder,detail) or re.fullmatch(r"Can't start "+builder+r": .+",detail):return 'builder_container_start'
            return 'builder_command_transport_or_unknown'
        return 'wrapped_unknown'
    for line in lines:
        stamp,space,body=line.partition(' ')
        if not space:raise ValueError('unexpected attempt log row')
        when=docker_log_ns(stamp)
        if not since_ns<=when<=until_ns:raise ValueError('attempt log outside interval')
        # Tracebacks and multiline docker output lack a complete pinned
        # header and are ignored, never used to assign a category.
        body=re.sub(r'(?:'+sgr+r')+$','',body)
        match=header.fullmatch(body)
        if not match:
            # Header-shaped malformed or unsupported colour is ambiguous
            # (ordinary continuation without a header is merely ignored).
            if re.match(r'^(?:\x1b|\d{4}-\d{2}-\d{2} )',body):raise ValueError('unexpected stock logger header')
            continue
        try:
            logger_time=datetime.fromisoformat(match[1]).astimezone(timezone.utc)
            delta=logger_time-datetime(1970,1,1,tzinfo=timezone.utc)
            logger_ns=(delta.days*86400+delta.seconds)*1_000_000_000+delta.microseconds*1000
        except ValueError:raise ValueError('unexpected stock logger time') from None
        # The stock formatter rounds to milliseconds; Docker's outer UTC
        # timestamp is primary. A tight tolerance accommodates queue delay
        # but never associates a distant/stale internal logger timestamp.
        if abs(when-logger_ns)>1_000_000_000 or not since_ns-1_000_000_000<=logger_ns<=until_ns+1_000_000_000:raise ValueError('stock logger timestamp mismatch')
        level,logger,msg=match[2],match[3],match[4]
        if '\x1b' in msg or any(ord(c)<32 and c!='\t' for c in msg):raise ValueError('unexpected stock logger control')
        if logger=='supervisor.apps.app':
            if level=='INFO' and msg=='Creating Home Assistant app data folder /data/apps/data/'+SLUG:receipt['data_folder_logged']=True
            if level=='ERROR':
                for prefix,kind in (('Could not build image for app '+SLUG+': ','build_error'),('Could not pull image to update app '+SLUG+': ','image_pull_error')):
                    if msg.startswith(prefix) and len(msg)>len(prefix):
                        receipt[kind]=True
                        if metadata(msg[len(prefix):]):receipt['metadata_error']=True
                        if kind=='build_error':
                            category=build_category(msg[len(prefix):],parent=True)
                            if category:categories.add(category)
        if logger=='supervisor.docker.app':
            if level=='INFO' and msg=='Starting build for '+tag:receipt['build_entered']=True
            if level=='ERROR':
                if msg.startswith("Can't build "+tag+": ") or re.fullmatch(r'Docker build failed for '+re.escape(tag)+r' \(exit code [0-9]{1,3}\)\. Build output:',msg):receipt['build_error']=True
                if metadata(msg):receipt['metadata_error']=True
                category=build_category(msg)
                if category:categories.add(category)
    # Duplicate direct/wrapped records are usual. Conflicting concrete
    # categories do not authorize a more precise single diagnosis.
    known=categories-{'wrapped_unknown'}
    receipt['build_subcategory']=next(iter(known)) if len(known)==1 else 'wrapped_unknown' if categories else 'unobserved'
    return receipt

def supervisor_attempt_receipt(assert_system,since_ns,until_ns):
    if type(since_ns) is not int or type(until_ns) is not int or since_ns<=0 or not 0<until_ns-since_ns<=600_000_000_000 or type(SUP_CREATED_ID) is not str or not re.fullmatch('[a-f0-9]{64}',SUP_CREATED_ID):raise ValueError('invalid fixture attempt window or identity')
    def stamp(ns):return f'{ns//1_000_000_000}.{ns%1_000_000_000:09d}'
    created=SUP_CREATED_ID
    if assert_system()!=created or SUP_CREATED_ID!=created:raise ValueError('Supervisor created identity mismatch')
    raw=bounded_attempt_log(['docker','logs','--timestamps','--since',stamp(since_ns),'--until',stamp(until_ns),'--tail','128',created])
    receipt=classify_supervisor_attempt(raw,since_ns,until_ns)
    if assert_system()!=created or SUP_CREATED_ID!=created:raise ValueError('Supervisor created identity changed')
    print(json.dumps({'stage':'fixture_supervisor_attempt_categories',**receipt,'coverage':'bounded_exact_logger_observation_only'}),flush=True)

def phase(client,op,**fields):
    client.stdin.write(json.dumps({'op':op,**fields},separators=(',',':'))+'\n');client.stdin.flush()
    value=recv(client)
    if op=='install' and type(value) is dict:
        if set(value) in ({'phase','step','reason'},{'phase','step','reason','supervisor_supported'}) and value['phase']=='install_failure' and type(value['step']) is str and value['step'] in ('reload','store','supervisor','install','start','witness') and type(value['reason']) is str and value['reason'] in ('transport_or_malformed','store_absent','store_mismatch','already_installed','store_unavailable','supervisor_mismatch','supervisor_unhealthy','job_supervisor_update_required','job_unhealthy','job_internet','job_free_space','job_plugins','architecture','build','app_unknown','filesystem','repository_confinement','stock_generic','registry_auth','registry_rate_limit','installed_metadata_mismatch','unknown') and ('supervisor_supported' not in value or type(value['supervisor_supported']) is bool):
            diagnostic={'stage':'fixture_app_actor_install','step':value['step'],'reason':value['reason'],'passed':False}
            if 'supervisor_supported' in value:diagnostic['supervisor_supported']=value['supervisor_supported']
            print(json.dumps(diagnostic),flush=True);raise InstallPhaseRejected(value['step'])
        if set(value)=={'phase','native_zone_build','supervisor_supported'} and value['phase']=='install' and value['native_zone_build'] is True and type(value['supervisor_supported']) is bool:
            print(json.dumps({'stage':'fixture_app_install_prechecks','passed':True,'supervisor_supported':value['supervisor_supported']}),flush=True)
            return value
        raise ValueError('Core install phase mismatch')
    if value.get('phase')!=op or value.get('native_zone_build') is not True:raise ValueError('Core phase mismatch')
    return value

def recv(client):
    if not select.select([client.stdout],[],[],600)[0]:raise ValueError('Core phase timeout')
    line=client.stdout.readline(8192)
    if not line or len(line)>=8192:raise ValueError('Core phase response missing')
    return json.loads(line,object_pairs_hook=unique)

BOOTSTRAP_STEPS=frozenset(('client_session', 'owner_onboarding_status', 'owner_onboarding', 'owner_exchange', 'owner_ws', 'admin_user', 'admin_credentials', 'admin_login', 'admin_ws', 'reader_user', 'reader_credentials', 'reader_login', 'reader_ws', 'owner_close', 'initial_overview', 'initial_zone', 'initial_diagnostics', 'initial_scope_check', 'initial_build_check'))
OWNER_HTTP_STEPS=frozenset({'owner_onboarding_status','owner_onboarding'})
OWNER_HTTP_OUTCOMES=frozenset({'operation_failed','http_rejected','oversize','malformed_response','invalid_status','already_done','invalid_auth_code'})
def valid_owner_http_failure(value):
    if type(value) is not dict or set(value)!={'phase','step','outcome','http_status'} or value['phase']!='initial_failure' or type(value['step']) is not str or value['step'] not in OWNER_HTTP_STEPS or type(value['outcome']) is not str or value['outcome'] not in OWNER_HTTP_OUTCOMES:return False
    status=value['http_status'];step=value['step'];outcome=value['outcome']
    if status is not None and (type(status) is not int or not 100<=status<=599):return False
    allowed=(200,) if step=='owner_onboarding_status' else (200,201)
    if outcome=='invalid_status':return status is None
    if outcome=='operation_failed':return True
    if outcome=='http_rejected':return status is not None and status not in allowed
    if status not in allowed:return False
    if outcome=='already_done':return step=='owner_onboarding_status'
    if outcome=='invalid_auth_code':return step=='owner_onboarding'
    return outcome in ('oversize','malformed_response')
def require_initial(value):
    if valid_owner_http_failure(value):
        print(json.dumps({'stage':'native_actor_bootstrap','step':value['step'],'passed':False,'outcome':value['outcome'],'http_status':value['http_status']}),flush=True)
        raise ValueError('stock actor bootstrap rejected')
    if type(value) is dict and set(value)=={'phase','step'} and value['phase']=='initial_failure' and type(value['step']) is str and value['step'] in BOOTSTRAP_STEPS:
        print(json.dumps({'stage':'native_actor_bootstrap','step':value['step'],'passed':False}),flush=True)
        raise ValueError('stock actor bootstrap rejected')
    if not (type(value) is dict and set(value)=={'phase','native_zone_build'} and value['phase']=='initial' and value['native_zone_build'] is True):
        raise ValueError('stock actor unavailable')

def cas(observation,run_id,operation,generation,expected,revision):
    # Before each explicit test-only CAS the outer caller must prove identical
    # Core birth and current actor phase, exact App identity and public revision.
    expected_birth,snapshot=observation
    if birth(APP)!=expected_birth or snapshot['effective_revision']!=revision:raise ValueError('unexpected effective revision or process')
    body=json.dumps({'operation':operation,'expected_generation':generation,'expected_revision':expected,'confirmed_revision':revision,'run_id':run_id}).encode()
    result=json.loads(docker('exec','-i',expected_birth[0],'python3','/opt/ps-test-fixture/hosted_app_probe.py','cas',stdin=body))
    if birth(APP)!=expected_birth:raise ValueError('App changed at CAS')
    return result

def hosted():
    global SUP_CREATED_ID
    pins,stock_snapshot=preflight();stage('isolated_preflight');sup_image=pin('supervisor',pins['supervisor']);core_image=pin('core',pins['core']);stage('immutable_images')
    DATA.mkdir(mode=0o700,parents=True,exist_ok=False);Path('/run/supervisor').mkdir(mode=0o700,exist_ok=False)
    # Upstream disposable hosted runner setup, never fixture App privilege.
    created=docker('create','--name',SUP,'--privileged','--security-opt','seccomp=unconfined','--security-opt','apparmor=unconfined','-v','/run/docker.sock:/run/docker.sock:rw','-v','/run/dbus:/run/dbus:ro','-v','/run/supervisor:/run/os:rw','-v',str(DATA)+':/data:rw,slave','-v','/etc/machine-id:/etc/machine-id:ro','-e','SUPERVISOR_SHARE='+str(DATA),'-e','SUPERVISOR_NAME='+SUP,'-e','SUPERVISOR_DEV=1','-e','SUPERVISOR_MACHINE=qemux86-64',sup_image[0])
    if not re.fullmatch('[0-9a-f]{64}',created):raise ValueError('Supervisor container identity unavailable')
    SUP_CREATED_ID=created;docker('start',created)
    def cli(*args):return json.loads(docker('exec','hassio_cli','ha',*args,'--no-progress','--raw-json',timeout=150),object_pairs_hook=unique)
    def ready_core():
        a=cli('core','info');b=cli('supervisor','info')
        if a.get('result')=='ok' and b.get('result')=='ok' and a['data'].get('version') not in (None,'landingpage') and b['data'].get('version')==SUP_VERSION:
            require_pinned_birth(SUP,pins['supervisor'],sup_image)
            return a['data']['version']
        return None
    boot_version=wait_until(ready_core,600)
    if boot_version!=CORE_VERSION:
        if cli('core','update','--version',CORE_VERSION).get('result')!='ok':raise ValueError('Core pin update unavailable')
        wait_until(lambda:ready_core()==CORE_VERSION,600)
    initial_core_birth=require_pinned_birth(CORE,pins['core'],core_image)
    initial_supervisor_birth=require_pinned_birth(SUP,pins['supervisor'],sup_image)
    stage('actual_pinned_supervisor_core')
    def initial_core_unchanged():
        if require_pinned_birth(CORE,pins['core'],core_image)!=initial_core_birth:raise ValueError('initial pinned Core process changed')
    def initial_system_unchanged():
        initial_core_unchanged()
        if require_pinned_birth(SUP,pins['supervisor'],sup_image)!=initial_supervisor_birth:raise ValueError('initial pinned Supervisor process changed')
    run_id=uuid4().hex;work=Path(tempfile.mkdtemp(prefix='ps-hosted-artifact-'))
    # Core mount is independently verified before writing only disposable data.
    def confirm_core_mount():
        config_mount=docker('inspect','--format','{{range .Mounts}}{{if eq .Destination "/config"}}{{.Source}}{{end}}{{end}}',initial_core_birth[0])
        if config_mount!=str(DATA/'homeassistant'):raise ValueError('unexpected Core mount')
    confirm_core_mount();stage('fixture_core_mount_attested')
    wait_supervisor_running(lambda:cli('info'),initial_system_unchanged);stage('fixture_initial_stock_supervisor_running')
    require_direct_core_port(lambda:cli('core','info'),initial_core_unchanged)
    wait_stock_onboarding(initial_core_birth[0],initial_core_unchanged);stage('fixture_initial_stock_onboarding_ready')
    cfg=DATA/'homeassistant';initial_config=wait_stock_config(cfg,initial_core_unchanged)
    def confirm_current_config():
        initial_core_unchanged();confirm_core_mount()
        status,witness=stock_config_state(cfg)
        if status!='ready' or witness!=initial_config:raise ValueError('stock config changed during fixture staging')
        initial_core_unchanged();return initial_config
    confirm_current_config();stage('fixture_initial_stock_config_ready')
    staged=stage_fixture(work,run_id);expected_roster=staged_roster(staged);stage('fixture_app_source_staged');dest=DATA/'apps/local/ps_pair_fixture'
    if dest.exists() or not dest.parent.is_dir():raise ValueError('fixture store path unknown')
    stage('fixture_local_app_store_ready');shutil.copytree(staged,dest);stage('fixture_app_source_copied')
    stage_core(run_id,confirm_current_config=confirm_current_config);stage('fixture_core_source_config_staged')
    before_setup_restart=initial_core_birth;perform_initial_restart(lambda:cli('info'),initial_system_unchanged)
    wait_until(lambda:ready_core()==CORE_VERSION and birth(CORE)!=before_setup_restart,600);core_birth=birth(CORE)
    if require_pinned_birth(CORE,pins['core'],core_image)!=core_birth:raise ValueError('Core image changed during fixture setup')
    stage('fixture_core_restarted_pinned_birth')
    # Wait read-only until actual stock onboarding HTTP is reachable (no account create retry).
    def restarted_core_unchanged():
        if require_pinned_birth(CORE,pins['core'],core_image)!=core_birth:raise ValueError('restarted pinned Core process changed')
    require_direct_core_port(lambda:cli('core','info'),restarted_core_unchanged)
    wait_stock_onboarding(core_birth[0],restarted_core_unchanged);stage('fixture_core_onboarding_ready')
    client=subprocess.Popen(['docker','exec','-i',CORE,'python3','/config/ps_hosted_core_client.py'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,bufsize=1)
    try:
        stage('fixture_core_actor_client_started');require_initial(recv(client))
        def core_unchanged():
            if birth(CORE)!=core_birth:raise ValueError('Core process changed')
        core_unchanged();stage('native_authenticated_zone_build')
        def assert_diagnostic_system():
            restarted_core_unchanged()
            if require_pinned_birth(SUP,pins['supervisor'],sup_image)!=initial_supervisor_birth:raise ValueError('pinned Supervisor changed')
            return initial_supervisor_birth[0]
        install_failure_presence(assert_diagnostic_system,baseline=True)
        attempt_start=time.time_ns()
        try:phase(client,'install')
        except InstallPhaseRejected as exc:
            attempt_end=time.time_ns()
            if exc.step=='install':
                try:install_failure_presence(assert_diagnostic_system)
                except (ValueError,OSError,subprocess.SubprocessError):pass
                try:builder_events(assert_diagnostic_system,attempt_start,attempt_end)
                except (ValueError,OSError,subprocess.SubprocessError):pass
                try:supervisor_attempt_receipt(assert_diagnostic_system,attempt_start,attempt_end)
                except (ValueError,OSError,subprocess.SubprocessError):pass
            raise
        assert_diagnostic_system()
        stage('fixture_app_actor_install_accepted');blank=wait_app(expected_roster,snapshot=stock_snapshot);core_unchanged()
        stage('fixture_app_initial_core_unchanged')
        if blank[1]['effective_revision'] is not None or blank[1]['private_candidate_prepared'] is not False or blank[1]['retirement'] is not None:raise ValueError('blank fixture unexpectedly admitted')
        known={blank[1]['generation']};stage('actual_blank_app_process_dns');print(json.dumps({'stage':'verified_fixture_image','image_engine_id':blank[0][1]}),flush=True)
        discovery=json.loads(docker('exec',APP,'python3','/opt/ps-test-fixture/hosted_app_probe.py','discovery'));uuid=discovery['uuid']
        prepared=phase(client,'prepare',uuid=uuid,leaf_sha256=blank[1]['leaf_sha256']);rev=prepared['revision'];core_unchanged();stage('real_discovery_human_prepare')
        saved=phase(client,'save');digest=saved['saved_options_sha256'];stage('supervisor_public_options_readback')
        phase(client,'restart_candidate');candidate=wait_app(expected_roster,blank[0],snapshot=stock_snapshot);assert_restarted(blank,candidate,known);assert_delivery(candidate[1],digest,rev,False);core_unchanged();stage('candidate_startup_effective_no_admission')
        # The stock discovery record must persist genuinely; no UUID invention or rebind. Current Core callback verifies it again.
        phase(client,'enroll');core_unchanged()
        if cas(candidate,run_id,'initialize',0,None,rev)!={'generation':1,'revision':rev}:raise ValueError('explicit App CAS unavailable')
        stage('explicit_native_and_app_cas')
        phase(client,'restart_admitted');admitted=wait_app(expected_roster,candidate[0],snapshot=stock_snapshot);assert_restarted(candidate,admitted,known);assert_delivery(admitted[1],digest,rev,True);core_unchanged();stage('admitted_startup_effective')
        phase(client,'read');core_unchanged();stage('actual_mtls_summary_reader_denied')
        if cas(admitted,run_id,'revoke',1,rev,rev)!={'generation':2,'revision':None}:raise ValueError('explicit App revoke failed')
        phase(client,'deny_app_revoked');core_unchanged();stage('actual_retired_listener_denied')
        # Old public options remain delivered; retired exact candidate cannot be re-admitted.
        if cas(admitted,run_id,'admit',2,None,rev) is not None:raise ValueError('retired options replay admitted')
        retired=stock_snapshot(expected_roster)
        if retired[0]!=admitted[0] or retired[1]['retirement']!={'generation':2,'revision':None} or retired[1]['startup_options_sha256']!=digest:raise ValueError('retired ledger changed')
        phase(client,'deny_replay');stage('old_delivered_options_readmission_denied')
        phase(client,'revoke_native');phase(client,'finish');core_unchanged();stage('same_core_connection_after_revoke')
        client.stdin.close()
        if client.wait(timeout=15)!=0:raise ValueError('Core controller did not finish')
        print(json.dumps({'status':'hosted_fixture_summary_proof','supervisor_proof':True,'human_authority_proof':True,'same_core_process':True,'same_actor_socket':True,'fixture_only':True,'archive_proof':False,'household_proof':False,'production_gate':False}),flush=True)
    finally:
        if client.poll() is None:client.terminate();client.wait(timeout=15)
        # Hosted VM is disposable and no pre-existing containers were allowed.
        # Do not archive temp Core/App data or raw logs. Workflow teardown destroys VM.

if __name__=='__main__':
    if sys.argv[1:]!=['--execute-hosted-fixture']:
        raise SystemExit('Explicit reviewed hosted fixture execution only')
    try:hosted()
    except Exception:raise SystemExit('Hosted fixture blocked or failed closed; no proof') from None
    finally:
        if SUP_CREATED_ID is not None:
            # Stop only the exact independently created Supervisor container;
            # no broad prune, user host, or pre-existing daemon resource.
            # Remaining disposable VM resources are destroyed by hosted job teardown.
            try:docker('stop',SUP_CREATED_ID,timeout=60)
            except Exception:pass
