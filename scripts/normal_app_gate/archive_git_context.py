#!/usr/bin/env python3
"""Closed source-custody bridge for the seven original archival local ZIP checks.
No worktree creation, builder, test process, installation, upload or receipt
credit. The existing qualified runner must create one detached local raw-source
worktree, execute the original seven in order, and seal actual raw outcomes.
This bridge verifies local exact source and immutable local output continuity;
only the original probe/preflight verify candidate ZIP contents.
"""
import argparse,ast,hashlib,json,os,re,shutil,stat,subprocess,sys
from pathlib import Path
import contract,custody,ordinary_context as ordinary,workflow_context as workflow

ARCHIVE=ordinary.ARCHIVE
TREE='f72bd8ad9b3d85697ab723425037af64d375ba1a'
NATIVE='e1bbd2dd339f15c5360abead2e58590e87a30429'
OLD17='afd13e578dc63600dfbb924596389b6280af3c49';OLD17_TREE='296fa55a9994dfa8122f5310460854b88cd29cb8';OLD17_NATIVE='0448ae021095a24c0dce08d0435b882ac5291dd5'
OLD19_TREE='af694b0741176de8ff9b4563b5fd2bb0f2b36639';OLD19_ANCESTOR='c27264ad927f3b590809785564a87d256389e657';OLD19_NATIVE='9089438f7e95e0c779928826c74fd64321e404d3'
PREFIX='custom_components/pilotsuite_single_action'
IDS=('mobile-webkit:ordinary-25:archive-checkout','mobile-webkit:ordinary-25:archive-native-zip-local-build',*(f'mobile-webkit:ordinary-25:{i:03d}' for i in range(65,70)))
ZIP='pilotsuite-native.zip';RECEIPT='pilotsuite-native-receipt.json';OUTPUT='native-package';MAX_ZIP=64*1024*1024
ROOT=ordinary.ROOT

def need(ok):
    if not ok:raise ValueError('HOLD_EXACT_ARCHIVED_GIT_LOCAL_PACKAGE_CUSTODY')

def sha(raw):return hashlib.sha256(raw).hexdigest()

def source_plan(p):
    step=workflow.describe_step(p,'mobile-webkit:step-25');rows=ordinary.describe_all(p);members=step['members'];need(tuple(m['id'] for m in members)==IDS)
    selected=tuple(rows[i] for i in IDS);need(all(r['context']=='archived-native' and r['sourceOrigin']=='archive' and r['requiresArchivedGitCheckout'] and r['envSet']=={'CANDIDATE_SHA':ARCHIVE} and r['coreVersion']=='2026.12.3' and not r['artifactDelivery'] for r in selected))
    need(tuple(r['collector'] for r in selected)==('single','single',*('ci_check',)*5) and step['controls']==(workflow.COLLECT,workflow.FINISH))
    need(selected[0]['argv']==('bash','scripts/check_ci_candidate.sh',ARCHIVE) and selected[1]['argv']==('python','scripts/build_native_marketplace_zip.py','--ref',ARCHIVE,'--output-dir',OUTPUT))
    need(selected[3]['envUnset']==('PYTHONPATH',) and selected[4]['argv'][-2:]==('--previous','0.1.7') and selected[5]['argv'][-2:]==('--previous','0.1.9') and '--candidate-only' in selected[6]['argv'])
    for r in selected:
        for path,digest in r['sourcePins'].items():need(sha(_git(ROOT,'show',ARCHIVE+':'+path).stdout)==digest)
    script=ast.parse(_git(ROOT,'show',ARCHIVE+':scripts/test_native_marketplace_upgrade_core.py').stdout)
    refs=[ast.literal_eval(x.value) for x in script.body if isinstance(x,ast.Assign) and [t.id for t in x.targets if isinstance(t,ast.Name)]==['OLD']]
    need(refs==[{'0.1.7':OLD17,'0.1.9':OLD19_TREE}])
    # These are exact object identities, not a shallow ancestry claim.
    for oid,kind,tree,native in ((ARCHIVE,'commit',TREE,NATIVE),(OLD17,'commit',OLD17_TREE,OLD17_NATIVE),(OLD19_TREE,'tree',OLD19_TREE,OLD19_NATIVE),(OLD19_ANCESTOR,'commit',OLD19_TREE,OLD19_NATIVE)):
        need(_git(ROOT,'cat-file','-t',oid).stdout==(kind+'\n').encode())
        need(_line(ROOT,'rev-parse',oid+'^{tree}')==tree and _line(ROOT,'rev-parse',oid+':'+PREFIX)==native)
    a=p['archiveCustody'];need((a['archiveCommit'],a['archiveTree'],a['nativeComparatorTree'])==(ARCHIVE,TREE,NATIVE))
    app_tree=_line(ROOT,'rev-parse',ARCHIVE+':pilotsuite');app_version=_git(ROOT,'show',ARCHIVE+':VERSION').stdout.decode().strip();native_version=json.loads(_git(ROOT,'show',ARCHIVE+':'+PREFIX+'/manifest.json').stdout,object_pairs_hook=contract.strict)['version']
    return {'stepKey':'mobile-webkit:step-25','originalRunSHA256':step['originalRunSHA256'],'operations':selected,'archiveCommit':ARCHIVE,'archiveTree':TREE,'nativeTree':NATIVE,'appTree':app_tree,'appVersion':app_version,'nativeVersion':native_version,'previous':{'0.1.7':{'object':OLD17,'kind':'commit','tree':OLD17_TREE,'nativeTree':OLD17_NATIVE},'0.1.9':{'object':OLD19_TREE,'kind':'tree','ancestorCommit':OLD19_ANCESTOR,'nativeTree':OLD19_NATIVE}},
            'preparationRequirements':('full exact nonshallow local official source without alternate/promisor/replacement/credential config','fresh owned external parent, detached local worktree --no-checkout at exact archive commit','local isolated index read-tree exact archive; raw blobs/modes from existing custody materializer, no checkout filters','read-only exact tracked archive and Git pointer; private empty native-package directory, original open(xb) with collector umask077, external qualified temp and .ha-webkit-env/bin/python slot (no added source-root directory)','execute existing checkout check, build, then five ci_check children and ci_finish; keep actual per-process raw/exit and original failures','after all, exact source/output continuity; cleanup only owned worktree and private output, never upload'),
            'localPackageOnly':True,'artifactDelivery':False,'normalGateAuthorized':False}

def local_git_environment():
    # The same closed local reader environment is shared by actual source
    # custody and the normal outer check, not an ambient Git configuration.
    return {'PATH':'/usr/bin:/bin','HOME':'/nonexistent','LC_ALL':'C','GIT_CONFIG_NOSYSTEM':'1','GIT_CONFIG_GLOBAL':'/dev/null','GIT_TERMINAL_PROMPT':'0','GIT_NO_LAZY_FETCH':'1'}


def _git(root,*args,allow_failure=False):
    # Fixed local read-only Git commands selected by the verifier, not a
    # caller command interface. No ambient credentials, config or lazy fetch.
    env=local_git_environment();exe=shutil.which('git',path=env['PATH']);need(exe is not None)
    r=subprocess.run([exe,'--no-replace-objects','--no-lazy-fetch','-C',str(root),*args],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=10)
    if not allow_failure:need(r.returncode==0)
    return r

def _line(root,*args):return _git(root,*args).stdout.decode('utf-8','strict').rstrip('\n')

def _local_config_snapshot(config):
    # Read only the exact owned local metadata file, never another include,
    # symlink or hardlink. The bounded snapshot detects observed replacement.
    st=config.lstat();need(stat.S_ISREG(st.st_mode) and st.st_uid==os.geteuid() and st.st_nlink==1 and 0<st.st_size<=65536)
    with os.fdopen(os.open(config,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC),'rb') as f:
        opened=os.fstat(f.fileno());raw=f.read(65537)
    fields=lambda x:(x.st_dev,x.st_ino,x.st_mode,x.st_uid,x.st_nlink,x.st_size,x.st_mtime_ns,x.st_ctime_ns)
    need(fields(st)==fields(opened)==fields(config.lstat()) and len(raw)==st.st_size)
    return fields(st),sha(raw)


def _safe_repository_preflight():
    # Before ANY object lookup or inherited custody Git call. Only metadata
    # queries through the closed, no-lazy-fetch/no-credential reader here.
    need(not any(k.startswith('GIT_') and k not in ('GIT_NO_LAZY_FETCH','GIT_TERMINAL_PROMPT','GIT_CONFIG_NOSYSTEM') for k in os.environ))
    # Inspect the canonical owned .git/config before Git can discover or
    # follow any repository-local include. --local alone hides include keys'
    # effective values; an inactive includeIf is also a future redirection.
    common=ROOT/'.git';need(ROOT.is_absolute() and ROOT.resolve()==ROOT and common.is_dir() and common.resolve()==common)
    config=common/'config';before=_local_config_snapshot(config)
    pattern=r'^(include\.path$|includeif\..*\.path$|credential\.|http\..*\.extraheader|http\.extraheader|remote\..*\.(promisor|partialclonefilter)|extensions\.(partialclone|worktreeconfig)|filter\.)'
    # Explicit file and --no-includes, from outside the candidate repository;
    # no local repo discovery, include contents, object lookup or network.
    checked=_git(Path('/'),'config','--file',str(config),'--no-includes','--name-only','--get-regexp',pattern,allow_failure=True)
    need(checked.returncode==1 and not checked.stdout and before==_local_config_snapshot(config))
    need(Path(_line(ROOT,'rev-parse','--show-toplevel'))==ROOT)
    need(_line(ROOT,'rev-parse','--is-shallow-repository')=='false')
    common=Path(_line(ROOT,'rev-parse','--path-format=absolute','--git-common-dir'))
    need(common.is_absolute() and common.resolve()==common and common.is_dir() and common==ROOT/'.git')
    objects=common/'objects';need(objects.is_dir() and objects.resolve()==objects)
    for path in (objects/'info/alternates',objects/'info/http-alternates',common/'info/grafts'):
        need(not path.exists() and not path.is_symlink())
    pack=objects/'pack'
    if pack.exists():need(pack.is_dir() and pack.resolve()==pack and not any(pack.glob('*.promisor')))
    need(not _git(ROOT,'for-each-ref','--count=1','--format=%(objectname)','refs/replace/').stdout)
    need(before==_local_config_snapshot(config))
    return common


def qualify_repository(p,candidate):
    need(type(candidate) is str and custody.OID.fullmatch(candidate))
    common=_safe_repository_preflight()
    # Existing custody's full-source guard remains; only now may any object
    # traversal occur. Commit/tree/list below still use the closed reader.
    custody.bound_repo()
    need(_line(ROOT,'rev-parse','HEAD')==candidate and _git(ROOT,'cat-file','-t',candidate).stdout==b'commit\n')
    current_tree=_line(ROOT,'rev-parse',candidate+'^{tree}');need(custody.OID.fullmatch(current_tree))
    need(not _git(ROOT,'ls-tree',current_tree,'--','custom_components','hacs.json').stdout)
    base=p['currentFixtureBaseSource'];need(type(base['publicEquivalentCommit']) is str and custody.OID.fullmatch(base['publicEquivalentCommit']) and base['status']=='EXACT_SOURCE_PREVIEW_RUNTIME_HOLD')
    contract.verify_source(p,current_tree)
    need(_git(ROOT,'diff','--quiet','--no-ext-diff','--no-textconv','HEAD','--',allow_failure=True).returncode==0)
    need(_git(ROOT,'ls-files','--others','-z','--',':(top,literal)pilotsuite').stdout==b'')
    for old,new in ((ARCHIVE,candidate),(base['publicEquivalentCommit'],candidate),(OLD17,ARCHIVE),(OLD19_ANCESTOR,ARCHIVE)):
        need(_git(ROOT,'merge-base','--is-ancestor',old,new,allow_failure=True).returncode==0)
    return common,current_tree


def _archive_inventory():
    # Existing V3 inventory schema and bounds, but obtain bytes only from the
    # closed no-lazy-fetch reader; no inherited Git traversal in this bridge.
    raw=_git(ROOT,'ls-tree','-r','-z','--full-tree','-l',TREE).stdout;out={};total=0
    for item in raw.split(b'\0'):
        if not item:continue
        head,path=item.split(b'\t',1);mode,kind,oid,size=head.decode('ascii').split();path=path.decode('utf-8','strict');custody.safe_path(path)
        need(mode in ('100644','100755') and kind=='blob' and custody.OID.fullmatch(oid) and size.isascii() and size.isdecimal() and path not in out)
        size=int(size);need(0<=size<=custody.MAX_FILE);out[path]=(mode,oid,size);total+=size
    need(out and total<=custody.MAX_TOTAL);return out


def _metadata_text(path):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    with os.fdopen(fd,'rb') as f:
        info=os.fstat(f.fileno());need(stat.S_ISREG(info.st_mode) and info.st_uid==os.geteuid() and info.st_nlink==1 and 0<info.st_size<=4096)
        raw=f.read(4097);need(len(raw)==info.st_size);return raw.decode('utf-8','strict')


def _linked_metadata(work,common,commit,tree,rows):
    need(work.is_absolute() and work.resolve()==work and work.is_dir() and not work.is_symlink())
    pointer=work/'.git';st=pointer.lstat();need(stat.S_ISREG(st.st_mode) and st.st_uid==os.geteuid() and st.st_nlink==1 and stat.S_IMODE(st.st_mode)==0o444 and 0<st.st_size<=4096)
    content=_metadata_text(pointer);need(content.startswith('gitdir: ') and content.endswith('\n') and content.count('\n')==1)
    gd=Path(content[8:-1]);need(gd.is_absolute() and gd.resolve()==gd and gd.parent==common/'worktrees')
    need(Path(_line(work,'rev-parse','--absolute-git-dir'))==gd and Path(_line(work,'rev-parse','--path-format=absolute','--git-common-dir'))==common and Path(_line(work,'rev-parse','--show-toplevel'))==work)
    need(_metadata_text(gd/'gitdir').strip()==str(pointer) and (gd/_metadata_text(gd/'commondir').strip()).resolve()==common)
    need(_line(work,'rev-parse','HEAD')==commit and _line(work,'rev-parse','HEAD^{tree}')==tree and _git(work,'symbolic-ref','-q','HEAD',allow_failure=True).returncode==1)
    need(_line(work,'rev-parse','--is-shallow-repository')=='false')
    observed={}
    for line in _git(work,'ls-files','--stage','-z').stdout.split(b'\0'):
        if not line:continue
        head,name=line.split(b'\t',1);mode,oid,stage=head.decode('ascii').split();name=name.decode('utf-8','strict');custody.safe_path(name);need(stage=='0' and name not in observed);observed[name]=(mode,oid)
    need(observed=={name:(mode,oid) for name,(mode,oid,size) in rows.items()})
    return {'worktree':str(work),'gitDirectory':str(gd),'commonDirectory':str(common),'head':commit,'tree':tree,'gitPointerSha256':sha(pointer.read_bytes())}

def _raw_source(work,rows):
    # Same raw inventory/blob/mode checks as V3 custody, allowing only the
    # verified linked .git pointer and a separately verified local package.
    need(work.resolve()==work);custody.owner_mode(work,0o555,'directory');dirs=custody.expected_dirs(rows);need(OUTPUT not in dirs);observed=set();observed_dirs={''}
    for root,subdirs,files in os.walk(work,topdown=True,followlinks=False):
        root=Path(root)
        if root==work:
            need(OUTPUT in subdirs and '.git' in files);subdirs.remove(OUTPUT);files.remove('.git')
        for name in subdirs:
            path=root/name;rel=path.relative_to(work).as_posix();need(rel in dirs and rel not in observed_dirs);custody.owner_mode(path,0o555,'directory');observed_dirs.add(rel)
        for name in files:
            path=root/name;rel=path.relative_to(work).as_posix();need(rel in rows and rel not in observed);mode,oid,size=rows[rel];custody.owner_mode(path,custody.mode_for(mode),'file');need(path.stat().st_size==size and custody.object_sha(path.read_bytes())==oid);observed.add(rel)
    need(observed==rows.keys() and observed_dirs==dirs);return custody.inventory_sha(rows)

def _private_read(path,maximum):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    with os.fdopen(fd,'rb') as f:
        s=os.fstat(f.fileno());need(stat.S_ISREG(s.st_mode) and s.st_uid==os.geteuid() and s.st_nlink==1 and stat.S_IMODE(s.st_mode) in (0o600,0o400) and 0<s.st_size<=maximum);raw=f.read(maximum+1);need(len(raw)==s.st_size);return raw

def package_state(work,plan,phase):
    out=work/OUTPUT;custody.owner_mode(out,0o700,'directory');names={p.name for p in out.iterdir()}
    if phase=='empty':need(not names);return {'phase':'empty','localOnly':True}
    need(phase=='pair' and names=={ZIP,RECEIPT});data=_private_read(out/ZIP,MAX_ZIP);raw=_private_read(out/RECEIPT,65536);receipt=json.loads(raw,object_pairs_hook=contract.strict)
    # Continuity/identity only. Original verify_candidate and probes still
    # reproduce and exercise the real ZIP; a self-consistent file is not proof.
    need(receipt['schema']=='pilotsuite/native-candidate-receipt/1' and receipt['commit']==plan['archiveCommit'] and receipt['repository_tree']==plan['archiveTree'] and receipt['app_tree']==plan['appTree'] and receipt['native_tree']==plan['nativeTree'] and receipt['app_version']==plan['appVersion'] and receipt['integration_version']==plan['nativeVersion'] and receipt['asset']==ZIP and receipt['sha256']==sha(data) and type(receipt['bytes']) is int and receipt['bytes']==len(data) and receipt['deployment_authorized'] is False)
    return {'phase':'pair','zipSHA256':sha(data),'zipBytes':len(data),'receiptSHA256':sha(raw),'receiptBytes':len(raw),'localOnly':True,'contentVerificationStillRequired':True}

def verify_context(p,candidate,work,phase):
    common,current_tree=qualify_repository(p,candidate);plan=source_plan(p);work=Path(work)
    need(work.name=='workspace' and work.parent.name.startswith('pilotsuite-normal-archive-git-') and ROOT not in work.parents and work not in ROOT.parents)
    custody.owner_mode(work.parent,0o700,'directory');need(work.parent.resolve()==work.parent and {x.name for x in work.parent.iterdir()}=={'workspace'})
    rows=_archive_inventory();link=_linked_metadata(work,common,ARCHIVE,TREE,rows);inventory=_raw_source(work,rows);package=package_state(work,plan,phase)
    return {'candidateCommit':candidate,'candidateTree':current_tree,'archiveCommit':ARCHIVE,'archiveTree':TREE,'sourceInventorySHA256':inventory,'link':link,'package':package,'normalGateAuthorized':False,'artifactDelivery':False}

def bind_group(p,candidate,workspace):
    """Existing seven-operation group, empty initial local package only."""
    before=verify_context(p,candidate,workspace,'empty');return {'plan':source_plan(p),'before':before,'normalGateAuthorized':False}

def recheck_group(p,bound,phase,expected_package=None):
    need(bound['normalGateAuthorized'] is False and bound['plan']==source_plan(p));before=bound['before'];need(before['package']=={'phase':'empty','localOnly':True})
    after=verify_context(p,before['candidateCommit'],before['link']['worktree'],phase)
    need(all(after[k]==before[k] for k in before if k!='package'))
    if expected_package is not None:need(phase=='pair' and after['package']==expected_package)
    return after

def main():
    parser=argparse.ArgumentParser(description=__doc__);mode=parser.add_mutually_exclusive_group(required=True);mode.add_argument('--verify-source',action='store_true');mode.add_argument('--require-runtime',action='store_true');a=parser.parse_args()
    try:
        source_plan(contract.load())
        if a.verify_source:print('ARCHIVE GIT SOURCE ONLY: seven original local ZIP operations; exact old commit/tree identities; no native delivery or runtime credit.');return 0
        print('HOLD: full qualified detached archive Git worktree, actual seven local process receipts and cleanup still required.',file=sys.stderr);return 1
    except (ValueError,TypeError,KeyError,OSError,subprocess.SubprocessError):print('HOLD: exact archival Git/local package source custody not verified.',file=sys.stderr);return 1

if __name__=='__main__':raise SystemExit(main())
