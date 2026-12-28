#!/usr/bin/env python3
"""Pure local source materialization and scheduler canaries. No browser, Core or network."""
import hashlib,json,os,pathlib,re,subprocess,sys,tempfile
import contract,custody,archive_git_context as archive_git
from unittest.mock import patch
R=pathlib.Path(__file__).resolve().parents[2]
p=contract.load();a=p['archiveCustody'];archive=a['archiveCommit']

def git(root,*args,**kw):
    kw.setdefault('env',archive_git.local_git_environment())
    return subprocess.check_output(['git','--no-replace-objects','--no-lazy-fetch','-C',str(root),*args],stderr=subprocess.PIPE,**kw)
def denies(fn):
    try:fn()
    except (ValueError,TypeError,KeyError,OSError,subprocess.CalledProcessError):return
    raise AssertionError('unsafe source context accepted')

def unfold(root,path):
    seen=set();out=[]
    def walk(obj):
        obj=obj.resolve()
        if obj in seen or not obj.is_dir():return
        seen.add(obj);out.append(str(obj));f=obj/'info/alternates'
        if f.is_file():
            for x in f.read_text().splitlines():
                if x:walk(pathlib.Path(x) if pathlib.Path(x).is_absolute() else obj/x)
    walk(root/'.git/objects');path.write_text('\n'.join(out)+'\n')


def owned_object_store(source,target,roots,pack):
    # Source-only transport may read exact local alternate objects. The
    # actual temporary test target gets a fresh owned Git object store, not
    # an alternate, shallow, or promised copy. Only required commit ancestry
    # and four exact source trees/blobs enter this pack; unrelated historical
    # tree bytes do not. This is NOT a normal run or a public checkout.
    commits=set(git(source,'rev-list','--topo-order',*roots).decode('ascii').splitlines())
    assert 0<len(commits)<=20000 and set(roots)<=commits and all(custody.OID.fullmatch(x) for x in commits)
    objects=set(commits);trees=set()
    for commit in roots:
        tree=git(source,'rev-parse',commit+'^{tree}').decode('ascii').strip()
        assert custody.OID.fullmatch(tree);trees.add(tree)
        for record in git(source,'ls-tree','-r','-t','-z','--full-tree',tree).split(b'\0'):
            if not record:continue
            meta,path=record.split(b'\t',1);mode,kind,oid=meta.decode('ascii').split()
            assert kind in ('blob','tree') and custody.OID.fullmatch(oid)
            objects.add(oid)
    objects|=trees
    assert 0<len(objects)<=30000
    payload=('\n'.join(sorted(objects))+'\n').encode('ascii')
    fmt='--batch-check=%(objectname) %(objecttype) %(objectsize)'
    original=git(source,'cat-file',fmt,input=payload).decode('ascii').splitlines()
    assert len(original)==len(objects)
    total=0
    for oid,line in zip(sorted(objects),original):
        fields=line.split()
        assert len(fields)==3 and fields[0]==oid and fields[1] in ('tree','commit','blob') and fields[2].isdecimal()
        size=int(fields[2]);assert size<=custody.MAX_FILE;total+=size
    assert 0<total<=custody.MAX_TOTAL
    with pack.open('xb') as out:
        subprocess.run(['git','--no-replace-objects','--no-lazy-fetch','-C',str(source),'pack-objects','--stdout','--threads=1'],input=payload,stdout=out,stderr=subprocess.PIPE,env=archive_git.local_git_environment(),check=True,timeout=120)
    assert 0<pack.stat().st_size<=256*1024*1024
    with pack.open('rb') as raw:
        subprocess.run(['git','--no-replace-objects','--no-lazy-fetch','-C',str(target),'index-pack','--stdin'],stdin=raw,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=archive_git.local_git_environment(),check=True,timeout=120)
    pack.unlink()
    assert not (target/'.git/objects/info/alternates').exists()
    assert not (target/'.git/shallow').exists()
    assert set(git(target,'rev-list','--topo-order',*roots).decode('ascii').splitlines())==commits
    checks=git(target,'cat-file',fmt,input=payload).decode('ascii').splitlines()
    assert checks==original
    print(f'Synthetic owned Git store: {len(commits)} exact ancestry commits, {len(objects)} required unique objects, {total} raw bytes; no alternates.')


preview=git(R,'rev-parse','HEAD').decode().strip()
assert git(R,'rev-parse',archive+'^{tree}').decode().strip()==a['archiveTree']
assert subprocess.run(['git','-C',str(R),'merge-base','--is-ancestor',archive,preview]).returncode==0
# The temporary source-only fixture has its own explicit environment;
# executor-provided GIT_PAGER/config is not part of its test input. The
# production metadata preflight still rejects every unapproved ambient key,
# including the dedicated injected negative below and the pilot canaries.
with patch.dict(os.environ,{k:v for k,v in os.environ.items() if not k.startswith('GIT_')},clear=True),tempfile.TemporaryDirectory(prefix='pilotsuite-normal-test-repo-') as outer:
    base=pathlib.Path(outer).resolve();source=base/'source-transport';source.mkdir();git(source,'init','-q')
    unfold(R,source/'.git/objects/info/alternates')
    repo=base/'repo';repo.mkdir();git(repo,'init','-q')
    fixture=p['currentFixtureBaseSource'];public=fixture['publicEquivalentCommit']
    owned_object_store(source,repo,(preview,archive,public,p['fixturePreviewBaseCommit']),base/'exact-source.pack')
    # The reviewed source is already App-only. Temporary synthetic commits
    # use the identical current tree; no actual parent, source or release is
    # changed. Test both a missing-public-ancestor and an explicit synthetic
    # ancestry witness, never treat the latter as an actual public candidate.
    assert git(repo,'rev-parse',public+'^{tree}').decode().strip()==fixture['tree']
    git(repo,'read-tree',preview)
    assert not git(repo,'ls-tree',preview,'--','custom_components','hacs.json')
    assert git(repo,'ls-tree',public,'--','custom_components','hacs.json')
    synthetic_tree=git(repo,'write-tree').decode().strip()
    assert synthetic_tree==git(repo,'rev-parse',preview+'^{tree}').decode().strip()
    env={**archive_git.local_git_environment(),'GIT_AUTHOR_NAME':'Source custody test','GIT_AUTHOR_EMAIL':'test@invalid','GIT_COMMITTER_NAME':'Source custody test','GIT_COMMITTER_EMAIL':'test@invalid'}
    missing_public=git(repo,'commit-tree',synthetic_tree,'-p',archive,input=b'Synthetic missing public fixture ancestor test only\n',env=env).decode().strip()
    candidate=git(repo,'commit-tree',synthetic_tree,'-p',preview,'-p',public,input=b'Synthetic positive public fixture ancestry test only\n',env=env).decode().strip()
    assert subprocess.run(['git','-C',str(repo),'merge-base','--is-ancestor',public,missing_public]).returncode==1
    assert subprocess.run(['git','-C',str(repo),'merge-base','--is-ancestor',public,candidate]).returncode==0
    git(repo,'update-ref','HEAD',candidate)
    assert not git(repo,'ls-tree',candidate,'--','custom_components','hacs.json')
    assert git(repo,'rev-parse',candidate+':pilotsuite').decode().strip()==p['appTree']
    harness=('scripts/check_candidate_webkit_acceptance.sh','scripts/normal_app_gate/contract.py','scripts/normal_app_gate/custody.py','scripts/normal_app_gate/semantic-contract.json','scripts/normal_app_gate/ordinary-occurrences.json',
             'scripts/normal_app_gate/archive_git_context.py','scripts/normal_app_gate/ordinary_context.py','scripts/normal_app_gate/workflow_context.py')
    for path in harness:
        f=repo/path;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(git(repo,'show',candidate+':'+path))
    runner=repo/harness[0]
    contract.ROOT=custody.ROOT=archive_git.ROOT=repo
    custody.qualified_repo()
    # Coherent malicious metadata must reject before any inherited object
    # access. Restore only this freshly owned synthetic source test repo.
    objects=repo/'.git/objects';alternate=objects/'info/alternates'
    alternate.write_text(str(source/'.git/objects')+'\n')
    try:
        with patch.object(custody,'git') as raw,patch.object(custody,'commit_tree') as traverse,patch.object(contract,'verify_source') as verify:
            for context in custody.CONTEXTS:denies(lambda:custody.current_context(p,candidate,context))
            for call in (raw,traverse,verify):call.assert_not_called()
    finally:alternate.unlink()
    if subprocess.run(['git','-C',str(repo),'merge-base','--is-ancestor',public,preview]).returncode==1:
        denies(lambda:custody.current_context(p,preview,'current-app'))
    for context in custody.CONTEXTS:
        denies(lambda:custody.current_context(p,missing_public,context))
        denies(lambda:custody.current_context(p,public,context))
        unbound=json.loads(json.dumps(p));unbound['currentFixtureBaseSource']['publicEquivalentCommit']=None
        denies(lambda:custody.current_context(unbound,candidate,context))
    denies(lambda:custody.current_context(p,archive,'archived-native'))
    denies(lambda:custody.current_context(p,'a'*40,'mixed-comparator'))
    # Git-level alternate ancestry and repository selectors are not custody.
    git(repo,'update-ref','refs/replace/'+archive,preview)
    try:denies(lambda:custody.current_context(p,candidate,'mixed-comparator'))
    finally:git(repo,'update-ref','-d','refs/replace/'+archive)
    graft=repo/'.git/info/grafts';graft.write_text(archive+'\n')
    try:denies(lambda:custody.current_context(p,candidate,'mixed-comparator'))
    finally:graft.unlink()
    saved=os.environ.get('GIT_DIR');os.environ['GIT_DIR']=str(repo/'.git')
    try:denies(lambda:custody.current_context(p,candidate,'mixed-comparator'))
    finally:
        if saved is None:del os.environ['GIT_DIR']
        else:os.environ['GIT_DIR']=saved

    assert contract.verify_source(p,synthetic_tree)==sum(p['sourcePinCounts'].values())
    assert len(contract.load_ordinary(p)['occurrences'])==205
    # Source map hash and source-origin pin disagreement each fail closed.
    original_map=contract.load_ordinary(p)
    wrong=dict(p);wrong['ordinaryOccurrencesSHA256']='0'*64
    denies(lambda:contract.load_ordinary(wrong))
    existing=dict(p['sharedDirectFixturePins']);row=p['currentExecutions'][0]
    path=next(iter(row['sourcePins']));existing[path]='0'*64
    wrong=dict(p);wrong['sharedDirectFixturePins']=existing
    denies(lambda:contract.pin_sets(wrong))
    assert len(original_map['webkitSetup']['requiredMethods'])==2
    # Portable historical negatives are the real published raw fixture
    # source, not a local-only intermediate private commit.
    historical=contract.blockers(p,fixture['tree']);current=contract.blockers(p,synthetic_tree)
    delivery_holds={'APP_ONLY_ROOT_RETIREMENT','SCHEMA2_EXACT_PUBLIC_APP_INTENT','NO_NATIVE_INSTALLABLE_UPLOAD'}
    assert delivery_holds<=set(historical) and not delivery_holds&set(current)
    assert 'CURRENT_FIXTURE_PUBLIC_EQUIVALENCE_BOUND_FINAL_PUBLIC_HEAD_ANCESTRY_QUALIFIED_RUNTIME_HOLD' in current
    prefix=a['nativePrefix'];expected_counts={'current-app':6,'archived-native':24,'mixed-comparator':55}
    receipts={};works={}
    try:
        for context in expected_counts:
            receipt,meta=custody.prepare(p,candidate,context);receipts[context]=receipt;work=pathlib.Path(meta['workspace']);works[context]=work
            assert custody.verify(p,receipt,context,work)==meta
            assert meta['archiveCommit']==archive and meta['artifactDelivery'] is False and meta['runtimeAcceptance'] is False
            assert meta['candidateCommit']==candidate and meta['candidateTree']==synthetic_tree
            assert (work/'docs/RELEASE_STATE.json').is_file(), 'export-ignore file must not vanish'
            if context=='current-app':assert not (work/'custom_components').exists() and not (work/'hacs.json').exists() and meta['nativeFiles']==0
            elif context=='archived-native':
                assert (work/'hacs.json').is_file() and (work/'CHANGELOG.md').read_bytes()==git(repo,'show',archive+':CHANGELOG.md')
            else:
                assert not (work/'hacs.json').exists() and meta['nativeFiles']>0 and (work/prefix/'zone.js').read_bytes()==git(repo,'show',archive+':'+prefix+'zone.js')
                assert (work/'pilotsuite/pilotsuite/web/workspace.js').read_bytes()==git(repo,'show',candidate+':pilotsuite/pilotsuite/web/workspace.js')
            denies(lambda:custody.verify(p,receipt,'current-app' if context!='current-app' else 'mixed-comparator',work))
            denies(lambda:custody.verify(p,receipt,context,repo))
        # Actual source tree checks defeat stale content, extra files and a
        # supported path containing a symlink, including in current App source.
        work=works['current-app'];receipt=receipts['current-app'];path=work/'pilotsuite/pilotsuite/web/workspace.js';before=path.read_bytes()
        path.chmod(0o644);path.write_bytes(before+b'\n/* synthetic tamper */');path.chmod(0o444)
        denies(lambda:custody.verify(p,receipt,'current-app',work))
        path.chmod(0o644);path.write_bytes(before);path.chmod(0o444)
        work.chmod(0o755);extra=work/'extra-fixture';extra.write_text('synthetic');work.chmod(0o555)
        denies(lambda:custody.verify(p,receipt,'current-app',work))
        work.chmod(0o755);extra.unlink();work.chmod(0o555)
        work.chmod(0o755);extra.symlink_to(work/'CHANGELOG.md');work.chmod(0o555)
        denies(lambda:custody.verify(p,receipt,'current-app',work))
        work.chmod(0o755);extra.unlink();work.chmod(0o555)
        assert custody.verify(p,receipt,'current-app',work)['files']>0
        # No real test executable is invoked in scheduler canaries. The node
        # stand-in produces one private raw log and an intentional RED.
        bin=repo/'bin';bin.mkdir();node=bin/'node';node.write_text('#!/bin/sh\n[ -f "$1" ] && [ -z "${PILOTSUITE_NORMAL_CONTEXT_RECEIPT+x}" ] && [ -z "${PILOTSUITE_NORMAL_PARENT+x}" ] || exit 18\nprintf "RAW_PRIVATE_CANARY\\n"\n[ "$1" != "${CUSTODY_FAIL_TEST:-}" ] || exit 17\n');node.chmod(0o755)
        def run(*argv,context='current-app',receipt=True,extra=None):
            # Synthetic source canary uses a deliberately clean env. Do not
            # normalize fixture selectors in the production guard; test each
            # explicit forbidden injection below. The local executor itself
            # may publish NODE_PATH or other unrelated tooling selectors.
            forbidden={'PROBE_WIDTH','PLAYWRIGHT','NODE_OPTIONS','NODE_PATH','PYTHONPATH','PYTHONHOME','PYTHONSTARTUP','PYTHONUSERBASE','PYTHONOPTIMIZE','PYTHONINSPECT','LD_PRELOAD','DYLD_INSERT_LIBRARIES'}
            env={k:v for k,v in os.environ.items() if not k.startswith(('PILOTSUITE_','PS_','GIT_')) and k not in forbidden}
            env.update({'PATH':str(bin)+os.pathsep+os.environ['PATH'],'PYTHON':sys.executable,'PYTHONDONTWRITEBYTECODE':'1'})
            if receipt:env['PILOTSUITE_NORMAL_CONTEXT_RECEIPT']=str(receipts[context])
            if extra:env.update(extra)
            return subprocess.run(['bash',str(runner),*argv],cwd=works[context],env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
        all_labels=run('--list');assert all_labels.returncode==0 and hashlib.sha256(all_labels.stdout).hexdigest()==p['runnerRosterSHA256']
        # The protected ordinary V12 B does not expose a diagnostic selector.
        # Earlier first9 receipts remain historical, not an available or passing
        # normal mode. Reject both obsolete phases before any fixture starts.
        for obsolete in ('tdz','premises'):
            for argv in (('--list','--retained-first9',obsolete),('--parallel','2','--retained-first9',obsolete)):
                rejected=run(*argv)
                assert rejected.returncode==2 and b'Usage:' in rejected.stdout and b'RAW_PRIVATE_CANARY' not in rejected.stdout
        assert run('--parallel','2','--normal-retained','current-app',receipt=False).returncode!=0
        for unpaired in ({'PILOTSUITE_NORMAL_RETAINED_COLLECTION':str(repo/'not-qualified')},{'PILOTSUITE_NORMAL_RETAINED_HEADER_SHA':'a'*64}):
            blocked=run('--parallel','2','--normal-retained','current-app',extra=unpaired)
            assert blocked.returncode!=0 and b'RAW_PRIVATE_CANARY' not in blocked.stdout
        denied_selectors=('PS_FINITE_ROUTE_CASE','PILOTSUITE_CAMERA_STILL_WIDTH','PS_TEST_WIDTH','PILOTSUITE_SCENE_PATH',
                          'PILOTSUITE_VIEWPORT','PILOTSUITE_COLOR_SCHEME','PILOTSUITE_VERIFY_LOCAL_PROOF_GEOMETRY','PS_SCREENSHOT_DIR',
                          'PILOTSUITE_TEST_PACKAGED_HISTORY','PILOTSUITE_TEST_PROGRESSIVE_SENSOR_HISTORY','PILOTSUITE_PYTHON','PILOTSUITE_WIKI_BROWSER_PATH',
                          'PILOTSUITE_FUTURE_UNREVIEWED_SELECTOR','PS_FUTURE_UNREVIEWED_SELECTOR','PILOTSUITE_CHROMIUM','PLAYWRIGHT','NODE_OPTIONS','NODE_PATH','PYTHONPATH')
        for selector in denied_selectors:
            blocked=run('--parallel','2','--normal-retained','current-app',extra={selector:'synthetic-unapproved'})
            assert blocked.returncode!=0 and b'inherited component fixture selector must be absent' in blocked.stdout and b'RAW_PRIVATE_CANARY' not in blocked.stdout,selector
        # A caller cannot bypass the same selector check by invoking a
        # shard directly with fabricated scheduler fields and a real source receipt.
        fake_parent=repo/'fake-shard-parent';fake_parent.mkdir();(fake_parent/'fixture-1').mkdir()
        blocked=run('--shard','1','2','--normal-retained','current-app',extra={
            'PS_FINITE_ROUTE_CASE':'select-zero','PILOTSUITE_NORMAL_PARENT':str(fake_parent),
            'PILOTSUITE_WEBKIT_SHARD_RECEIPT':str(fake_parent/'cases-1'),'PILOTSUITE_WEBKIT_SHARD_PROGRESS':'1','TMPDIR':str(fake_parent/'fixture-1')})
        assert blocked.returncode!=0 and b'inherited component fixture selector must be absent' in blocked.stdout and b'RAW_PRIVATE_CANARY' not in blocked.stdout
        blocked=run('--parallel','2','--normal-retained','current-app',extra={'PILOTSUITE_BROWSER_ENGINE':'chromium'})
        assert blocked.returncode!=0 and b'foreign component browser engine' in blocked.stdout

        union=[]
        for context,count in expected_counts.items():
            listed=run('--list','--normal-retained',context,context=context);assert listed.returncode==0 and len(listed.stdout.splitlines())==count
            union+=listed.stdout.splitlines()
            result=run('--parallel','2','--normal-retained',context,context=context)
            if result.returncode:print(result.stdout.decode('utf-8','replace')[-2000:]);raise AssertionError(context)
            lines=result.stdout.decode('utf-8','strict').splitlines();assert 'RAW_PRIVATE_CANARY' not in result.stdout.decode()
            rows=[re.fullmatch(r'\[normal-retained-receipt\] context='+context+r' case=([a-z0-9-]+) exit=0 sha256=([a-f0-9]{64})',l) for l in lines if l.startswith('[normal-retained-receipt] ')]
            assert len(rows)==count and all(x and x.group(2)==hashlib.sha256(b'RAW_PRIVATE_CANARY\n').hexdigest() for x in rows)
            assert sorted(x.group(1).encode() for x in rows)==sorted(listed.stdout.splitlines())
            assert f'[normal-retained-subgate] context={context} roster={count} component_exit=0 product_release_authorized=false' in lines
        assert len(union)==len(set(union))==85
        red=run('--parallel','2','--normal-retained','mixed-comparator',context='mixed-comparator',extra={'CUSTODY_FAIL_TEST':'scripts/test_brain_registry_search_browser.cjs'})
        assert red.returncode!=0 and b'case=registry-search exit=17 sha256=' in red.stdout and b'product_release_authorized=false' in red.stdout and b'RAW_PRIVATE_CANARY' not in red.stdout
        print('PASS exact archived and public fixture ancestry (synthetic negative and positive); current/mixed/archive raw blobs, modes and full path custody; synthetic App-only candidate only; all85 retained scheduler canaries and deliberate RED; no browser, no release.')
    finally:
        for context,receipt in receipts.items():
            # Our own disposable immutable contexts only. All were restored.
            custody.verify(p,receipt,context);custody.remove_owned(receipt.parent)
