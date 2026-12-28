#!/usr/bin/env python3
"""Fixed six-owner process/custody pilot. Never a normal gate or release seal.
No shell passthrough; existing receipt producers, full raw source custody and
normalized terminal validators. The local unqualified runtime must stop.
Private process logs remain outside all source roots, never uploaded.
"""
from __future__ import annotations
import argparse,hashlib,importlib.metadata,json,os,platform,selectors,shutil,signal,stat,subprocess,sys,tempfile,time
from pathlib import Path
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
# In isolated Python (-I), load only these exact committed implementation paths.
sys.path[:0]=[str(HERE),str(ROOT/'scripts/normal_unit_gate_preview')]
import contract,custody,archive_git_context as archive_git
import verify_receipts as v
import unit_context_bridge as bridge
import produce_unittest as producer

VERSION='pilotsuite/tests/test_version_contract.py';PANEL='scripts/test_app_panel_contract.cjs';WIKI='pilotsuite/tests/native_wiki_bundle.test.cjs';GEOMETRY='pilotsuite/tests/owning_domain_cluster_geometry.test.cjs'
PINS={VERSION:'6e43dfe9634d473ac96c8ddff7275d3279d79c31609bee47ee83baea024e3d1e',PANEL:'dfd0cf798bc5027fb35ccb0fe8b7375307cb1dbc6ee477a0ef665e8032378946',WIKI:'15af884c7eff2be6d0b8a510cd79bb51a596b2b1fc51316af385c9b0c99ecda4',GEOMETRY:'04cc9053c5d3541075a0ede7b125287294f4df0a1cbdd9fdc9d5c00cd9a7d32b'}
LEGACY='be262b13f9fc81842eca0d134346d0268fea4979';LEGACY_TREE='f947e1ea6c1f03a8d85d0e6d52eb4dc187ffd1ce'
ARCHIVE='6afcf3a2e47b0e628ff87d8761f41c8edcd399b3';ARCHIVE_TREE='f72bd8ad9b3d85697ab723425037af64d375ba1a'
ARCHIVE_NATIVE_TREE='e1bbd2dd339f15c5360abead2e58590e87a30429'
# Fixed current-App and archive-native renderer dependencies. The mixed owner
# itself is current source and its tests are never credited as archive tests.
MIXED_PINS={
 'pilotsuite/pilotsuite/web/app-panel/zone-v27.js':('current','92d6af224abff0886b33446fabe72aaed6c88c59e9c4abc2f8973d8c2434884f'),
 'custom_components/pilotsuite_single_action/zone.js':('archive','885f905d286a3ab3ee3090513e40b303d65fe9a5896a91018a05d393a6698383'),
}
MIXED_NAMES=tuple(surface+' responsive device clusters capped only through the actual owning presentation marker' for surface in ('Native','App mirror'))
CASES={
 'legacy-version':('protected-legacy-full-paired',VERSION,'python-unittest','current','legacySha256'),
 'legacy-panel':('protected-legacy-full-paired',PANEL,'node-test','current','legacySha256'),
 'current-version':('current-app',VERSION,'python-unittest','current','currentSha256'),
 'current-panel':('current-app',PANEL,'node-test','current','currentSha256'),
 'archive-wiki':('archived-native',WIKI,'node-test','archive','archiveSha256'),
 'mixed-geometry':('mixed-comparator',GEOMETRY,'node-test','current','currentSha256'),
}
LIMIT_RAW=1024*1024;DEADLINE=30;CLEANUP_LIMIT=2
class Hold(ValueError):pass

def need(ok,reason='HOLD_PILOT_INTEGRITY'):
    if not ok:raise Hold(reason)

def sha(raw):return hashlib.sha256(raw).hexdigest()

def private_dir(path):
    p=Path(path);s=p.lstat();need(p.is_absolute() and p.resolve()==p and stat.S_ISDIR(s.st_mode) and s.st_uid==os.geteuid() and stat.S_IMODE(s.st_mode)==0o700)
    return p

def save(path,raw):
    # Refuse overwrite, no symlink-following existing target, private bytes.
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,'wb') as f:f.write(raw)

def file_identity(path):
    p=Path(path).resolve(strict=True);s=p.stat();need(stat.S_ISREG(s.st_mode) and os.access(p,os.X_OK) and s.st_size>0 and s.st_size<=256*1024*1024,'HOLD_EXECUTABLE_IDENTITY')
    h=hashlib.sha256()
    with p.open('rb') as f:
        for block in iter(lambda:f.read(1024*1024),b''):h.update(block)
    after=p.stat();need((s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns)==(after.st_dev,after.st_ino,after.st_size,after.st_mtime_ns),'HOLD_EXECUTABLE_IDENTITY')
    return {'path':str(p),'sha256':h.hexdigest(),'bytes':s.st_size}

def clean_env(scratch):
    scratch=private_dir(scratch);tmp=scratch/'tmp';home=scratch/'home';tmp.mkdir(mode=0o700);home.mkdir(mode=0o700)
    # Explicit minimal environment; no inherited HA/GitHub credentials,
    # NODE_OPTIONS/NODE_PATH, PYTHONPATH, selector override, auth or proxy.
    return {'PATH':'/usr/bin:/bin','HOME':str(home),'TMPDIR':str(tmp),'LANG':'C.UTF-8','LC_ALL':'C.UTF-8','TZ':'UTC','PYTHONDONTWRITEBYTECODE':'1','PYTHONNOUSERSITE':'1'}

def group_exists(pid):
    try:os.killpg(pid,0);return True
    except ProcessLookupError:return False

def kill_group(pid):
    try:os.killpg(pid,signal.SIGKILL)
    except ProcessLookupError:pass

def process_capture(executable,arguments,cwd,out,*,deadline=DEADLINE,limit=LIMIT_RAW):
    # Existing fixed five-owner pilot contract, deadline and environment.
    need(type(deadline) in (int,float) and 0<deadline<=DEADLINE)
    return _process_capture(executable,arguments,cwd,out,deadline=deadline,limit=limit,grace=0,additions=None)


def retained_process_capture(executable,arguments,cwd,out,*,python,playwright,webkit,inline):
    # Internal fixed retained-WebKit profile only, called by the closed
    # semantic owner adapter. The original 90s TERM / 5s KILL bound stays.
    need(type(inline) is dict and len(inline)<=1 and all(k in ('PILOTSUITE_TEST_PACKAGED_HISTORY','PILOTSUITE_TEST_SEMANTIC_HISTORY','PILOTSUITE_TEST_SUBROOM_HISTORY','PILOTSUITE_BROWSER_ENGINE') and val==('webkit' if k=='PILOTSUITE_BROWSER_ENGINE' else '1') for k,val in inline.items()))
    need(all(type(x) is str and Path(x).is_absolute() and Path(x).resolve()==Path(x) for x in (executable,python,playwright,webkit)))
    search=os.pathsep.join(dict.fromkeys((str(Path(executable).parent),str(Path(python).parent),'/usr/bin','/bin')))
    default=shutil.which('python',path=search);need(default and file_identity(default)==file_identity(python),'HOLD_RETAINED_PYTHON_PATH')
    additions={'PATH':search,'PYTHON':python,'PILOTSUITE_PLAYWRIGHT':playwright,'PILOTSUITE_WEBKIT_PATH':webkit,'PILOTSUITE_BROWSER_ENGINE':'webkit',**inline}
    return _process_capture(executable,arguments,cwd,out,deadline=90,limit=LIMIT_RAW,grace=5,additions=additions)


def _process_capture(executable,arguments,cwd,out,*,deadline,limit,grace,additions):
    """One existing private process capture implementation for fixed invocations.
    Bound the fresh process group, bytes and monotonic timeout. Retain raw
    actual prefix on overflow as failed, never a complete receipt. Cleanup
    means the owned process group has exited; not a general security sandbox.
    """
    need(type(deadline) in (int,float) and 0<deadline<=90 and type(grace) in (int,float) and 0<=grace<=5 and type(limit) is int and 0<limit<=LIMIT_RAW)
    out=private_dir(out);cwd=Path(cwd);need(cwd.is_absolute() and cwd.resolve()==cwd and cwd.is_dir() and out not in (cwd,*cwd.parents) and cwd not in out.parents)
    before=file_identity(executable);env=clean_env(out)
    if additions is not None:env.update(additions)
    env_hash=sha(v.canonical(env));raw_path=out/'process.log'
    fd=os.open(raw_path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    start=time.monotonic();end=start+deadline;timed_out=False;truncated=False;residual=False;cleanup=False;count=0;stream_hash=hashlib.sha256()
    def term_group(pid):
        try:os.killpg(pid,signal.SIGTERM)
        except ProcessLookupError:pass
    with os.fdopen(fd,'wb') as raw:
        proc=subprocess.Popen([before['path'],*arguments],cwd=cwd,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,start_new_session=True,close_fds=True)
        try:
            with selectors.DefaultSelector() as select:
                select.register(proc.stdout,selectors.EVENT_READ)
                while True:
                    remaining=end-time.monotonic()
                    if remaining<=0:
                        if not timed_out and grace:
                            timed_out=True;term_group(proc.pid);end=time.monotonic()+grace;continue
                        timed_out=True;kill_group(proc.pid);break
                    events=select.select(min(remaining,0.2))
                    if not events:continue
                    data=os.read(proc.stdout.fileno(),65536)
                    if not data:break
                    room=limit-count
                    kept=data[:room];raw.write(kept);stream_hash.update(kept);count+=len(kept)
                    if len(data)>room:truncated=True;kill_group(proc.pid);break
            try:rc=proc.wait(timeout=max(0.01,end-time.monotonic()))
            except subprocess.TimeoutExpired:
                if not timed_out and grace:
                    timed_out=True;term_group(proc.pid)
                    try:rc=proc.wait(timeout=grace)
                    except subprocess.TimeoutExpired:kill_group(proc.pid);rc=proc.wait(timeout=CLEANUP_LIMIT)
                else:timed_out=True;kill_group(proc.pid);rc=proc.wait(timeout=CLEANUP_LIMIT)
        finally:
            proc.stdout.close()
            if proc.poll() is None:kill_group(proc.pid);proc.wait(timeout=CLEANUP_LIMIT)
            if group_exists(proc.pid):
                residual=True;kill_group(proc.pid)
                until=time.monotonic()+CLEANUP_LIMIT
                while group_exists(proc.pid) and time.monotonic()<until:time.sleep(0.02)
            cleanup=not group_exists(proc.pid)
    after=file_identity(executable);need(after==before,'HOLD_EXECUTABLE_CHANGED')
    captured=v.safe_read(out,'process.log',limit);need(len(captured)==count and sha(captured)==stream_hash.hexdigest(),'HOLD_RAW_PROCESS_LOG_CHANGED')
    return {'executable':before,'environmentSha256':env_hash,'rawProcessLogSha256':stream_hash.hexdigest(),'rawProcessLogBytes':count,
            'exitCode':rc if rc>=0 else None,'signal':signal.Signals(-rc).name if rc<0 else None,'timedOut':timed_out,'outputTruncated':truncated,'residualGroupDetected':residual,'cleanupConfirmed':cleanup,
            'durationMs':int((time.monotonic()-start)*1000),'normalGateAuthorized':False}

def process_ok(c):return c['exitCode']==0 and c['signal'] is None and not c['timedOut'] and not c['outputTruncated'] and not c['residualGroupDetected'] and c['cleanupConfirmed']

def qualified_python():
    # Existing direct-lab App pin, no substitution or install. Local 3.12
    # fails before any materialization or fixture child is launched.
    need(sys.implementation.name=='cpython' and sys.version_info[:3]==(3,14,11) and sys.platform=='linux' and platform.machine()=='x86_64' and sys.maxsize>2**32,'HOLD_PYTHON_3_14_11_LINUX_AMD64')
    try:deps={k:importlib.metadata.version(k) for k in ('aiohttp','PyYAML')}
    except importlib.metadata.PackageNotFoundError:raise Hold('HOLD_EXACT_APP_TEST_DEPENDENCIES') from None
    need(deps=={'aiohttp':'3.13.5','PyYAML':'6.0.3'},'HOLD_EXACT_APP_TEST_DEPENDENCIES');return {'python':file_identity(sys.executable),'pythonVersion':'3.14.11','dependencies':deps}

def qualify_tools(root):
    q=qualified_python();d=root/'python-toolchain';d.mkdir(mode=0o700)
    code="import sys,platform,json,importlib.metadata as m; print(json.dumps({'version':'.'.join(map(str,sys.version_info[:3])),'implementation':sys.implementation.name,'platform':sys.platform,'arch':platform.machine(),'dependencies':{k:m.version(k) for k in ('aiohttp','PyYAML')}}))"
    py=process_capture(q['python']['path'],['-I','-B','-c',code],ROOT,d)
    need(py['executable']==q['python'] and process_ok(py),'HOLD_ISOLATED_PYTHON_TOOLCHAIN_PROCESS')
    need(v.decode((d/'process.log').read_bytes())=={'version':'3.14.11','implementation':'cpython','platform':'linux','arch':'x86_64','dependencies':q['dependencies']},'HOLD_ISOLATED_PYTHON_TOOLCHAIN_PROCESS')
    node=shutil.which('node');need(node,'HOLD_NODE_24_24_0_LINUX_AMD64');d=root/'node-toolchain';d.mkdir(mode=0o700)
    c=process_capture(node,['-p','JSON.stringify({version:process.versions.node,platform:process.platform,arch:process.arch})'],ROOT,d)
    need(process_ok(c),'HOLD_NODE_TOOLCHAIN_PROCESS');r=v.decode((d/'process.log').read_bytes());need(r=={'version':'24.24.0','platform':'linux','arch':'x64'},'HOLD_NODE_24_24_0_LINUX_AMD64')
    return {**q,'pythonProbe':py,'node':c['executable'],'nodeVersion':'24.24.0','nodeProbe':c,'runtimeScope':'PILOT_ONLY_NO_GATE'}

def repository_preflight():
    # Reuse the reviewed archival metadata-only guard BEFORE any inherited
    # custody or object lookup; never qualify a redirect, partial/promisor,
    # shallow or alternate repository. This gate has no object-read fallback.
    need(ROOT==archive_git.ROOT==custody.ROOT==contract.ROOT,'HOLD_PILOT_REPOSITORY_ROOT')
    try:archive_git._safe_repository_preflight()
    except (ValueError,OSError,subprocess.SubprocessError):raise Hold('HOLD_COMPLETE_SOURCE_METADATA_PREFLIGHT') from None


def closed_commit_tree(commit):
    need(type(commit) is str and custody.OID.fullmatch(commit),'HOLD_EXACT_COMMIT_OBJECT')
    need(archive_git._git(ROOT,'cat-file','-t',commit).stdout==b'commit\n','HOLD_EXACT_COMMIT_OBJECT')
    tree=archive_git._line(ROOT,'rev-parse',commit+'^{tree}');need(custody.OID.fullmatch(tree),'HOLD_EXACT_COMMIT_OBJECT');return tree


def verify_mixed_source_dependencies(candidate):
    # Qualify the exact dependency origin before any fixture execution. Never
    # substitute the archived App, a current native root, or an ambient file.
    repository_preflight()
    for rel,(origin,pin) in MIXED_PINS.items():
        commit=ARCHIVE if origin=='archive' else candidate
        need(sha(archive_git._git(ROOT,'show',commit+':'+rel).stdout)==pin,'HOLD_EXACT_MIXED_GEOMETRY_DEPENDENCY')


def verify_mixed_workspace_dependencies(work):
    # The existing custody verifier independently checks ALL combined paths,
    # object IDs, sizes and permissions before/after. Also bind the two actual
    # renderer inputs to these explicit SHA-256 pins, not just the owner.
    for rel,(_,pin) in MIXED_PINS.items():
        need(sha(v.safe_read(work,rel,custody.MAX_FILE))==pin,'HOLD_EXACT_MIXED_GEOMETRY_DEPENDENCY')


def source_preflight(p):
    repository_preflight();custody.bound_repo()
    candidate=archive_git._line(ROOT,'rev-parse','HEAD');tree=closed_commit_tree(candidate)
    need(not archive_git._git(ROOT,'ls-tree',tree,'--','custom_components','hacs.json').stdout,'HOLD_FINAL_APP_ONLY_SOURCE')
    need(not archive_git._git(ROOT,'--no-optional-locks','-c','core.fsmonitor=false','status','--porcelain','--untracked-files=all').stdout,'HOLD_FINAL_CLEAN_SOURCE')
    contract.verify_source(p,tree)
    manifest_raw=(ROOT/'scripts/normal_unit_gate_preview/entrypoints.json').read_bytes();need(sha(manifest_raw)==v.MANIFEST_SHA,'HOLD_EXACT_UNIT_MANIFEST');m=v.decode(manifest_raw);rows=v.validate_manifest(m);v.load_transition_policy()
    need(m['legacy']['commit']==LEGACY and m['legacy']['tree']==LEGACY_TREE and m['archive']['commit']==ARCHIVE and m['archive']['tree']==ARCHIVE_TREE,'HOLD_PROTECTED_SOURCE_IDENTITIES')
    b=p['currentFixtureBaseSource'];need(m['candidate']['commit']==b['publicEquivalentCommit'] and m['candidate']['tree']==b['tree'],'HOLD_FINAL_PUBLIC_MANIFEST_REBIND')
    for key in (LEGACY,ARCHIVE,b['publicEquivalentCommit']):
        need(archive_git._git(ROOT,'merge-base','--is-ancestor',key,candidate,allow_failure=True).returncode==0,'HOLD_COMPLETE_PROTECTED_ANCESTRY')
    for context,entry,kind,origin,column in CASES.values():need(rows[entry]['kind']==kind and rows[entry][column]==PINS[entry],'HOLD_EXACT_PILOT_OWNER_PIN')
    need(rows[GEOMETRY]['loaderHint']=='mixed-comparator','HOLD_EXACT_MIXED_GEOMETRY_DEPENDENCY');verify_mixed_source_dependencies(candidate)
    # Every active producer and pilot implementation must be the exact
    # current committed instance, not a local/stale source substitute.
    for rel in ('scripts/normal_app_gate/context_pilot.py','scripts/normal_app_gate/context_pilot_node.cjs','scripts/normal_app_gate/archive_git_context.py','scripts/normal_app_gate/workflow_context.py','scripts/normal_app_gate/custody.py','scripts/normal_app_gate/contract.py','scripts/normal_unit_gate_preview/produce_unittest.py','scripts/normal_unit_gate_preview/produce_node.cjs','scripts/normal_unit_gate_preview/unit_context_bridge.py','scripts/normal_unit_gate_preview/verify_receipts.py','scripts/normal_unit_gate_preview/entrypoints.json','scripts/normal_unit_gate_preview/test_produce_unittest.py','scripts/normal_unit_gate_preview/test_produce_node.cjs'):
        need((ROOT/rel).read_bytes()==archive_git._git(ROOT,'show',candidate+':'+rel).stdout,'HOLD_COMMITTED_PILOT_TOOLING')
    return candidate,m

def legacy_expected(candidate,m):
    repository_preflight();custody.bound_repo();need(archive_git._line(ROOT,'rev-parse','HEAD')==candidate)
    need(m['legacy']['commit']==LEGACY and closed_commit_tree(LEGACY)==LEGACY_TREE,'HOLD_EXACT_PROTECTED_LEGACY')
    need(archive_git._git(ROOT,'merge-base','--is-ancestor',LEGACY,candidate,allow_failure=True).returncode==0,'HOLD_COMPLETE_PROTECTED_ANCESTRY')
    need(archive_git._git(ROOT,'ls-tree',LEGACY_TREE,'--','custom_components','hacs.json').stdout,'HOLD_LEGACY_FULL_PAIRED_ROOT')
    rows=custody.tree_inventory(LEGACY_TREE);meta={'schema':'pilotsuite-normal-pilot-legacy-custody/1','context':'protected-legacy-full-paired','legacyCommit':LEGACY,'legacyTree':LEGACY_TREE,'candidateCommit':candidate,'inventorySHA256':custody.inventory_sha(rows),'files':len(rows),'runtimeAcceptance':False,'artifactDelivery':False}
    for entry in (VERSION,PANEL):
        mode,oid,size=rows[entry];raw=archive_git._git(ROOT,'cat-file','blob',oid).stdout;need(len(raw)==size and custody.object_sha(raw)==oid and sha(raw)==PINS[entry],'HOLD_EXACT_LEGACY_OWNER_PIN')
    return meta,rows

def prepare_context(p,candidate,m,role):
    if role!='protected-legacy-full-paired':
        repository_preflight();return custody.prepare(p,candidate,role)[0]
    meta,rows=legacy_expected(candidate,m);parent=Path(tempfile.mkdtemp(prefix='pilotsuite-normal-source-')).resolve();workspace=parent/'workspace';workspace.mkdir(mode=0o700);receipt=parent/'source-custody.json'
    try:
        custody.materialize(workspace,rows);meta['workspace']=str(workspace);save(receipt,custody.encoded(meta));receipt.chmod(0o400);return receipt
    except BaseException:custody.remove_owned(parent);raise

def verify_context(p,candidate,m,role,receipt):
    if role!='protected-legacy-full-paired':
        repository_preflight();return custody.verify(p,receipt,role,receipt.parent/'workspace')
    need(receipt.is_absolute() and receipt.resolve()==receipt and receipt.name=='source-custody.json' and receipt.parent.name.startswith('pilotsuite-normal-source-'))
    custody.owner_mode(receipt.parent,0o700,'directory');custody.owner_mode(receipt,0o400,'file');need(set(x.name for x in receipt.parent.iterdir())=={'workspace','source-custody.json'})
    meta,rows=legacy_expected(candidate,m);work=receipt.parent/'workspace';meta['workspace']=str(work)
    need(receipt.read_bytes()==custody.encoded(meta));custody.verify_files(work,rows);return meta

def output_result(out,result):
    raw=result['eventLog'];data={k:x for k,x in result.items() if k!='eventLog'};result_raw=v.canonical(data)+b'\n';save(out/'result.json',result_raw);save(out/'events.log',raw)
    print('PILOT_CHILD_TERMINAL_PROTOTYPE_ONLY result='+sha(result_raw)+' events='+sha(raw));return 0 if result['complete'] and all(o['outcome']=='pass' and o['subtestFailures']==0 for o in result['outcomes']) and result['outcomes'] else 1

def python_child(case,workspace,out):
    need(case in ('legacy-version','current-version'));role,entry,kind,origin,column=CASES[case];out=private_dir(out)
    scope=producer.SourceScope(workspace,{entry:PINS[entry]},origin);prepared=producer.prepare(scope,[entry]);cases=[x.case for x in prepared];assigned=[v.case_key(x) for x in cases];need(bool(assigned))
    return output_result(out,producer.execute(scope,prepared,cases,assigned,origin))

def validate_result(out,entry,kind,origin,pin):
    raw=v.safe_read(out,'events.log',v.LIMIT_LOG);result_raw=v.safe_read(out,'result.json',v.LIMIT_JSON);result=v.decode(result_raw);need(result['normalGateAuthorized'] is False)
    process_raw=v.safe_read(out,'process.log',LIMIT_RAW);marker=('PILOT_CHILD_TERMINAL_PROTOTYPE_ONLY result='+sha(result_raw)+' events='+sha(raw)).encode('ascii')
    lines=process_raw.splitlines();need(lines and lines[-1]==marker and sum(x.startswith(b'PILOT_CHILD_TERMINAL_PROTOTYPE_ONLY') for x in lines)==1,'HOLD_ACTUAL_CHILD_RESULT_BINDING')
    cases=result['cases'];outcomes=result['outcomes'];need(type(cases) is list and cases and len(cases)==len(outcomes))
    keys=[v.case_key(c) for c in cases];need(len(keys)==len(set(keys)))
    for c in cases:need(c['entry']==c['declared']==entry and c['entrySha256']==c['declaredSha256']==pin,'HOLD_EXACT_ACTUAL_PILOT_OWNER')
    if kind=='node-test':need(result['excluded']==result['heldExcluded']==[])
    if entry==GEOMETRY:
        # Dynamic loop names are observed from node:test, not manufactured
        # from static source call-sites. Require exactly both real terminals.
        need(kind=='node-test' and origin=='current' and len(cases)==len(MIXED_NAMES) and all(c['identity']['names']==[name] and c['identity']['ordinal']==1 for c,name in zip(cases,MIXED_NAMES,strict=True)),'HOLD_EXACT_MIXED_GEOMETRY_TERMINALS')
    bridge.validate_normalized_terminals(kind,result,raw)
    # Keep every actual non-pass (incl skip/xfail/incomplete) RED, no counts
    # inferred from static source declarations or from a process exit alone.
    passed=sum(v.method_terminal(o,c,k,origin) for c,o,k in zip(cases,outcomes,keys,strict=True))
    return {'cases':len(keys),'passed':passed,'nonpasses':len(keys)-passed,'eventLogSha256':sha(raw),'normalizedResultSha256':bridge.normalized_result_digest(kind,result),'caseKeys':keys,'caseRosterSha256':v.digest(keys),'normalGateAuthorized':False}

def execute_case(p,candidate,m,tools,case,root):
    role,entry,kind,origin,column=CASES[case];out=root/case;out.mkdir(mode=0o700);receipt=None;before=None;after=None;capture=None;normalized=None;failure=None;source_cleanup=False
    try:
        receipt=prepare_context(p,candidate,m,role);work=receipt.parent/'workspace'
        before=verify_context(p,candidate,m,role,receipt);receipt_sha=sha(receipt.read_bytes())
        if case=='mixed-geometry':verify_mixed_workspace_dependencies(work)
        if kind=='python-unittest':exe=tools['python'];args=['-I','-B',str(HERE/'context_pilot.py'),'--internal-python-owner',case,str(work),str(out)]
        else:exe=tools['node'];args=[str(HERE/'context_pilot_node.cjs'),case,str(work),str(out)]
        need(file_identity(exe['path'])==exe,'HOLD_QUALIFIED_TOOL_CHANGED')
        capture=process_capture(exe['path'],args,work,out);need(capture['executable']==exe,'HOLD_QUALIFIED_TOOL_CHANGED')
        try:normalized=validate_result(out,entry,kind,origin,PINS[entry])
        except (ValueError,TypeError,KeyError,OSError):failure='HOLD_ACTUAL_NORMALIZED_TERMINAL_LINKAGE'
        process_raw=v.safe_read(out,'process.log',LIMIT_RAW);need(len(process_raw)==capture['rawProcessLogBytes'] and sha(process_raw)==capture['rawProcessLogSha256'],'HOLD_RAW_PROCESS_LOG_CHANGED')
        after=verify_context(p,candidate,m,role,receipt)
        if case=='mixed-geometry':verify_mixed_workspace_dependencies(work)
        need(before==after and receipt_sha==sha(receipt.read_bytes()),'HOLD_SOURCE_CHANGED_DURING_PILOT')
    except (ValueError,TypeError,KeyError,OSError,subprocess.SubprocessError):failure=failure or 'HOLD_ACTUAL_PROCESS_OR_SOURCE_CUSTODY'
    finally:
        if receipt is not None:
            try:custody.remove_owned(receipt.parent);source_cleanup=not receipt.parent.exists()
            except (ValueError,OSError):source_cleanup=False
    ok=not failure and capture is not None and process_ok(capture) and normalized is not None and normalized['nonpasses']==0 and before==after and source_cleanup
    record={'case':case,'kind':kind,'physicalContext':role,'sourceOrigin':origin,'before':before,'after':after,'capture':capture,'normalized':normalized,'sourceCleanupConfirmed':source_cleanup,'status':'PILOT_ACTUAL_PROTOTYPE_ONLY' if ok else 'PILOT_HOLD_OR_RED','failure':failure,'normalGateAuthorized':False,'releaseAuthorized':False}
    save(out/'prototype-capture.json',v.canonical(record)+b'\n');return record

# Public stdout is a finite qualification witness only. The already verified
# raw/result files stay private until this aggregation and never become a
# normal component, method inventory, release seal, or uploaded artifact.
PILOT_FAILURES=(None,'HOLD_ACTUAL_NORMALIZED_TERMINAL_LINKAGE','HOLD_ACTUAL_PROCESS_OR_SOURCE_CUSTODY')


def count_value(value,limit):
    need(type(value) is int and 0<=value<=limit,'HOLD_PILOT_SUMMARY_SHAPE');return value


def public_process(c):
    if c is None:return None
    need(type(c) is dict and set(c)=={'executable','environmentSha256','rawProcessLogSha256','rawProcessLogBytes','exitCode','signal','timedOut','outputTruncated','residualGroupDetected','cleanupConfirmed','durationMs','normalGateAuthorized'})
    exe=c['executable'];need(type(exe) is dict and set(exe)=={'path','sha256','bytes'} and c['normalGateAuthorized'] is False)
    code=c['exitCode'];sig=c['signal'];need((type(code) is int and 0<=code<=255 and sig is None) or (code is None and type(sig) is str and sig in signal.Signals.__members__))
    flags=('timedOut','outputTruncated','residualGroupDetected','cleanupConfirmed');need(all(type(c[k]) is bool for k in flags))
    out={k:c[k] for k in ('exitCode','signal',*flags)}
    out.update(executableSha256=v.hex64(exe['sha256']),executableBytes=count_value(exe['bytes'],256*1024*1024),environmentSha256=v.hex64(c['environmentSha256']),rawProcessLogSha256=v.hex64(c['rawProcessLogSha256']),rawProcessLogBytes=count_value(c['rawProcessLogBytes'],LIMIT_RAW),durationMs=count_value(c['durationMs'],24*60*60*1000))
    need(out['executableBytes']>0);need(not process_ok(c) or out['rawProcessLogBytes']>0,'HOLD_PILOT_EMPTY_SUCCESS_PROCESS_LOG');return out


def public_normalized(n):
    if n is None:return None
    need(type(n) is dict and set(n)=={'cases','passed','nonpasses','eventLogSha256','normalizedResultSha256','caseKeys','caseRosterSha256','normalGateAuthorized'} and n['normalGateAuthorized'] is False)
    count=count_value(n['cases'],1024);passed=count_value(n['passed'],1024);nonpasses=count_value(n['nonpasses'],1024)
    keys=n['caseKeys'];need(type(keys) is list and count>0 and passed+nonpasses==count==len(keys)==len(set(keys)))
    for key in keys:v.hex64(key)
    need(v.digest(keys)==v.hex64(n['caseRosterSha256']))
    return {'cases':count,'passed':passed,'nonpasses':nonpasses,'eventLogSha256':v.hex64(n['eventLogSha256']),'normalizedResultSha256':v.hex64(n['normalizedResultSha256']),'caseRosterSha256':n['caseRosterSha256']}


def public_source(meta,role,candidate,tree):
    if meta is None:return None
    need(type(meta) is dict and meta['context']==role and meta['candidateCommit']==candidate and meta['runtimeAcceptance'] is False and meta['artifactDelivery'] is False)
    if role=='protected-legacy-full-paired':
        need(meta['legacyCommit']==LEGACY and meta['legacyTree']==LEGACY_TREE);source_commit,source_tree=LEGACY,LEGACY_TREE
    else:
        need(meta['candidateTree']==tree and meta['archiveCommit']==ARCHIVE and meta['archiveTree']==ARCHIVE_TREE)
        source_commit,source_tree=(ARCHIVE,ARCHIVE_TREE) if role=='archived-native' else (candidate,tree)
    files=count_value(meta['files'],100000);need(files>0,'HOLD_PILOT_EMPTY_SOURCE_INVENTORY')
    source={'sourceCommit':source_commit,'sourceTree':source_tree,'inventorySha256':v.hex64(meta['inventorySHA256']),'files':files}
    if role=='mixed-comparator':
        # Combined inventory hash plus the two exact origin trees distinguish
        # the full current source and the *only* admitted archive-native slice.
        native=count_value(meta['nativeFiles'],100000);need(0<native<files and meta['archiveNativeTree']==ARCHIVE_NATIVE_TREE,'HOLD_EXACT_MIXED_GEOMETRY_INVENTORY')
        source.update(currentFiles=files-native,nativeFiles=native,archiveCommit=ARCHIVE,archiveTree=ARCHIVE_TREE,archiveNativeTree=ARCHIVE_NATIVE_TREE)
    return source


def pilot_summary(records,candidate,tree,manifest,tools):
    need(type(records) is list and len(records)==len(CASES) and [r.get('case') for r in records]==list(CASES),'HOLD_EXACT_SIX_PILOT_RECORDS')
    candidate=v.hex40(candidate);tree=v.hex40(tree);fixture=manifest['candidate'];v.identity(fixture)
    need(manifest['legacy']['commit']==LEGACY and manifest['legacy']['tree']==LEGACY_TREE and manifest['archive']['commit']==ARCHIVE and manifest['archive']['tree']==ARCHIVE_TREE)
    need(tools['pythonVersion']=='3.14.11' and tools['nodeVersion']=='24.24.0' and tools['dependencies']=={'aiohttp':'3.13.5','PyYAML':'6.0.3'})
    py=public_process(tools['pythonProbe']);node=public_process(tools['nodeProbe']);need(process_ok(tools['pythonProbe']) and process_ok(tools['nodeProbe']) and py['executableSha256']==v.hex64(tools['python']['sha256']) and node['executableSha256']==v.hex64(tools['node']['sha256']))
    by={};public=[];all_good=True
    for record in records:
        case=record['case'];role,entry,kind,origin,column=CASES[case]
        need(type(record) is dict and set(record)=={'case','kind','physicalContext','sourceOrigin','before','after','capture','normalized','sourceCleanupConfirmed','status','failure','normalGateAuthorized','releaseAuthorized'} and record['kind']==kind and record['physicalContext']==role and record['sourceOrigin']==origin and record['normalGateAuthorized'] is False and record['releaseAuthorized'] is False)
        before=public_source(record['before'],role,candidate,tree);after=public_source(record['after'],role,candidate,tree);capture=public_process(record['capture']);normalized=public_normalized(record['normalized']);need(type(record['sourceCleanupConfirmed']) is bool and record['failure'] in PILOT_FAILURES)
        if case=='mixed-geometry' and normalized is not None:need(normalized['cases']==len(MIXED_NAMES),'HOLD_EXACT_MIXED_GEOMETRY_TERMINALS')
        good=not record['failure'] and capture is not None and process_ok(record['capture']) and normalized is not None and normalized['nonpasses']==0 and before is not None and record['before']==record['after'] and record['sourceCleanupConfirmed']
        if capture is not None:need(capture['executableSha256']==(py if kind=='python-unittest' else node)['executableSha256'])
        actual_status='PILOT_ACTUAL_PROTOTYPE_ONLY' if good else 'PILOT_HOLD_OR_RED';need(record['status']==actual_status)
        all_good=all_good and good;by[case]=record
        public.append({'case':case,'kind':kind,'physicalContext':role,'sourceOrigin':origin,'ownerPinSha256':PINS[entry],'before':before,'after':after,'capture':capture,'normalized':normalized,'sourceCleanupConfirmed':record['sourceCleanupConfirmed'],'status':actual_status,'failure':record['failure']})
    # Same fixed input digests as the before/after mixed dependency checks;
    # no private path or case identity is published.
    public[-1]['fixedRendererDependencySha256']={origin:pin for origin,pin in MIXED_PINS.values()}
    pairs=[]
    for left,right in (('legacy-version','current-version'),('legacy-panel','current-panel')):
        a,b=by[left]['normalized'],by[right]['normalized']
        equal=a is not None and b is not None and a['cases']==b['cases'] and a['caseKeys']==b['caseKeys']
        pairs.append({'legacy':left,'current':right,'equalActualCaseRoster':equal,'legacyCases':a['cases'] if a else None,'currentCases':b['cases'] if b else None,'legacyRosterSha256':a['caseRosterSha256'] if a else None,'currentRosterSha256':b['caseRosterSha256'] if b else None})
        all_good=all_good and equal
    return {'schema':'pilotsuite-fixed-source-owner-pilot-summary/3','candidateCommit':candidate,'candidateTree':tree,'publicFixtureCommit':fixture['commit'],'publicFixtureTree':fixture['tree'],'appGeneration':fixture['appGeneration'],
            'legacyCommit':LEGACY,'legacyTree':LEGACY_TREE,'archiveCommit':ARCHIVE,'archiveTree':ARCHIVE_TREE,
            'toolchain':{'pythonVersion':'3.14.11','nodeVersion':'24.24.0','dependencies':dict(tools['dependencies']),'pythonProbe':py,'nodeProbe':node},
            'cases':public,'pairedActualRosters':pairs,'archiveComparatorSeparate':True,'status':'PILOT_ACTUAL_PROTOTYPE_ONLY' if all_good else 'PILOT_HOLD_OR_RED','normalGateAuthorized':False,'releaseAuthorized':False}


def cleanup_pilot_root(root,identity):
    # Only the freshly created private /tmp root, same inode and owner. No
    # arbitrary path, no checkout deletion, and no symlink-following remove.
    root=private_dir(root);need(root.parent==Path('/tmp').resolve() and root.name.startswith('pilotsuite-context-pilot-'))
    parent=os.open(root.parent,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        st=os.stat(root.name,dir_fd=parent,follow_symlinks=False);need((st.st_dev,st.st_ino)==identity and stat.S_ISDIR(st.st_mode) and st.st_uid==os.geteuid() and stat.S_IMODE(st.st_mode)==0o700)
        need(shutil.rmtree.avoids_symlink_attacks,'HOLD_OWNED_PILOT_TEMP_CLEANUP')
        shutil.rmtree(root.name,dir_fd=parent)
        return not root.exists() and not root.is_symlink()
    finally:os.close(parent)

def run_pilot():
    qualified_python();p=contract.load();candidate,m=source_preflight(p)
    root=Path(tempfile.mkdtemp(prefix='pilotsuite-context-pilot-',dir='/tmp')).resolve();private_dir(root);need(ROOT not in root.parents)
    st=root.stat();root_identity=(st.st_dev,st.st_ino);old=tempfile.tempdir;tempfile.tempdir=str(root);cleaned=False
    try:
        tools=qualify_tools(root);save(root/'toolchain-prototype.json',v.canonical(tools)+b'\n')
        # Same runtime must pass existing tiny producer lifecycle canaries
        # before any of the six fixed product-source owners are admitted.
        for name,exe,argv in (
            ('python-producer',tools['python'],['-B',str(ROOT/'scripts/normal_unit_gate_preview/test_produce_unittest.py')]),
            ('node-producer',tools['node'],[str(ROOT/'scripts/normal_unit_gate_preview/test_produce_node.cjs')])):
            d=root/name;d.mkdir(mode=0o700);art=d/'artifacts';art.mkdir(mode=0o700)
            cap=process_capture(exe['path'],[*argv,str(art)],ROOT,d);save(d/'prototype-capture.json',v.canonical(cap)+b'\n');need(cap['executable']==exe and process_ok(cap),'HOLD_EXISTING_PRODUCER_LIFECYCLE_CANARY')
        need(source_preflight(p)==(candidate,m),'HOLD_COMMITTED_SOURCE_CHANGED_AFTER_PRODUCER_CANARIES')
        records=[execute_case(p,candidate,m,tools,c,root) for c in CASES]
        need(source_preflight(p)==(candidate,m),'HOLD_COMMITTED_SOURCE_CHANGED_AFTER_PILOT')
        summary=pilot_summary(records,candidate,closed_commit_tree(candidate),m,tools)
    finally:
        tempfile.tempdir=old
        try:cleaned=cleanup_pilot_root(root,root_identity)
        except (ValueError,OSError):cleaned=False
    summary['ownedTemporaryCleanupConfirmed']=cleaned
    if not cleaned:summary['status']='PILOT_HOLD_OR_RED'
    print('PILOT_PROTOTYPE_SOURCE_SUMMARY '+v.canonical(summary).decode('ascii'))
    good=sum(r['status']=='PILOT_ACTUAL_PROTOTYPE_ONLY' for r in summary['cases'])
    print(f"PILOT PROTOTYPE ONLY: {good}/{len(CASES)} actual fixed owners; {summary['status']}; no normal gate or release seal.")
    return 0 if summary['status']=='PILOT_ACTUAL_PROTOTYPE_ONLY' else 1

def main():
    p=argparse.ArgumentParser(description=__doc__);g=p.add_mutually_exclusive_group(required=True);g.add_argument('--check-qualification',action='store_true');g.add_argument('--run-pilot',action='store_true');g.add_argument('--internal-python-owner',nargs=3,help=argparse.SUPPRESS);args=p.parse_args()
    try:
        if args.internal_python_owner:qualified_python();return python_child(*args.internal_python_owner)
        if args.run_pilot:return run_pilot()
        qualified_python();source_preflight(contract.load());print('HOLD: exact Node qualification and isolated prototype pilot still required.');return 1
    except Hold as exc:print(str(exc),file=sys.stderr);return 1
    except (ValueError,KeyError,TypeError,OSError,subprocess.SubprocessError):print('HOLD_PILOT_SOURCE_OR_PROCESS_QUALIFICATION',file=sys.stderr);return 1

if __name__=='__main__':raise SystemExit(main())
