#!/usr/bin/env python3
"""Exact local Git source custody for retained component tests; never installs or publishes.

A native-only context is a disposable copy of the exact archived public source.
A mixed context contains the exact current App-only source plus only the pinned
historical native comparator subtree. Current-App context has no native tree.
The existing scheduler may consume these workspaces only after verification.
"""
import argparse,hashlib,json,os,re,stat,subprocess,sys,tempfile
from pathlib import Path,PurePosixPath
import contract

ROOT=Path(__file__).resolve().parents[2]
OID=re.compile(r'[a-f0-9]{40}')
HEX=re.compile(r'[a-f0-9]{64}')
MAX_FILE=32*1024*1024
MAX_TOTAL=256*1024*1024
CONTEXTS={'current-app','archived-native','mixed-comparator'}


def require(ok):
    if not ok:raise ValueError('normal source custody mismatch')


def local_git_environment():
    # Import lazily because the existing archive metadata verifier reuses
    # this module's raw object helpers. No new repository authority.
    import archive_git_context as archive_git
    return archive_git.local_git_environment()


def git(*args):
    return subprocess.check_output(['git','--no-replace-objects','--no-lazy-fetch','-C',str(ROOT),*args],env=local_git_environment(),stderr=subprocess.PIPE)


def bound_repo():
    # As in the existing App release evidence guard, an alternate object
    # mapping or rewritten ancestry is never accepted as archive custody.
    require(not any(k in os.environ for k in ('GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR','GIT_INDEX_FILE',
        'GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES','GIT_REPLACE_REF_BASE','GIT_GRAFT_FILE')))
    require(git('rev-parse','--show-toplevel').decode('utf-8','strict').strip()==str(ROOT))
    require(git('rev-parse','--is-shallow-repository')==b'false\n')
    require(not git('for-each-ref','--count=1','--format=%(objectname)','refs/replace/'))
    graft=Path(git('rev-parse','--git-path','info/grafts').decode('utf-8','strict').strip())
    if not graft.is_absolute():graft=ROOT/graft
    require(not graft.exists() and not graft.is_symlink())


def qualified_repo():
    # All actual context entry points must reject partial/promisor/alternate
    # or redirected Git metadata before ANY object traversal. Raw helper
    # functions remain available for explicit source-only local canaries.
    import archive_git_context as archive_git
    require(ROOT==contract.ROOT==archive_git.ROOT)
    archive_git._safe_repository_preflight()
    bound_repo()


def commit_tree(commit):
    require(type(commit) is str and OID.fullmatch(commit))
    # Full object ID, commit object only; do not resolve a branch, tag or URL.
    require(git('cat-file','-t',commit)==b'commit\n')
    tree=git('rev-parse',commit+'^{tree}').decode('ascii').strip();require(OID.fullmatch(tree));return tree


def safe_path(path):
    require(type(path) is str and path and '\\' not in path and not any(ord(c)<32 or ord(c)==127 for c in path))
    pure=PurePosixPath(path);require(not pure.is_absolute() and pure.as_posix()==path and all(x not in ('','.','..','.git') for x in pure.parts))
    return pure


def tree_inventory(tree):
    require(type(tree) is str and OID.fullmatch(tree))
    raw=git('ls-tree','-r','-z','--full-tree','-l',tree);out={};total=0
    for item in raw.split(b'\0'):
        if not item:continue
        head,path=item.split(b'\t',1);mode,kind,oid,size=head.decode('ascii').split();path=path.decode('utf-8','strict');safe_path(path)
        require(mode in ('100644','100755') and kind=='blob' and OID.fullmatch(oid) and size.isascii() and size.isdecimal() and path not in out)
        size=int(size);require(0<=size<=MAX_FILE);out[path]=(mode,oid,size);total+=size
    require(out and total<=MAX_TOTAL)
    return out


def object_sha(data):return hashlib.sha1(f'blob {len(data)}\0'.encode('ascii')+data).hexdigest()


def encoded(data):return (json.dumps(data,sort_keys=True,separators=(',',':'),ensure_ascii=True)+'\n').encode('ascii')


def inventory_sha(rows):return hashlib.sha256(encoded([[k,*v] for k,v in sorted(rows.items())])).hexdigest()


def current_context(p,candidate,context):
    require(context in CONTEXTS);qualified_repo()
    current_tree=commit_tree(candidate);a=p['archiveCustody'];archive=a['archiveCommit'];archive_tree=commit_tree(archive)
    require(candidate!=archive and archive_tree==a['archiveTree'])
    require(subprocess.run(['git','--no-replace-objects','--no-lazy-fetch','-C',str(ROOT),'merge-base','--is-ancestor',archive,candidate],env=local_git_environment(),stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0)
    # A same-tree public fixture reference is source provenance only. Every
    # actual current, archive or mixed materialization also requires that
    # exact public object to be an ancestor of the candidate being tested.
    fixture=p['currentFixtureBaseSource'];public=fixture['publicEquivalentCommit']
    require(type(public) is str and OID.fullmatch(public) and fixture['status']=='EXACT_SOURCE_PREVIEW_RUNTIME_HOLD')
    require(commit_tree(public)==fixture['tree'])
    require(subprocess.run(['git','--no-replace-objects','--no-lazy-fetch','-C',str(ROOT),'merge-base','--is-ancestor',public,candidate],env=local_git_environment(),stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0)
    require(git('rev-parse',archive+':custom_components').decode('ascii').strip()==a['customComponentsTree'])
    require(git('rev-parse',archive+':custom_components/pilotsuite_single_action').decode('ascii').strip()==a['nativeComparatorTree'])
    require(git('rev-parse',candidate+':pilotsuite').decode('ascii').strip()==p['appTree'])
    identity=json.loads(git('show',candidate+':pilotsuite/pilotsuite/app_asset_identity.json'),object_pairs_hook=contract.strict)
    version=git('show',candidate+':VERSION').decode('ascii').strip()
    require(identity['app_panel_generation']=={'generation':p['appGeneration'],'version':version})
    # An App-only candidate must not contain a native installable root, even
    # if a caller requests archived-native or mixed component evidence.
    require(not git('ls-tree',current_tree,'--','custom_components','hacs.json'))
    contract.verify_source(p,current_tree)
    current=tree_inventory(current_tree);archived=tree_inventory(archive_tree)
    prefix=a['nativePrefix'];native={k:v for k,v in archived.items() if k.startswith(prefix)}
    require(native and set(native).isdisjoint(current) and not any(k.startswith('custom_components/') or k=='hacs.json' for k in current))
    if context=='current-app':expected=current
    elif context=='archived-native':expected=archived
    else:expected={**current,**native};require('hacs.json' not in expected and all(k.startswith(prefix) for k in expected.keys()-current.keys()))
    # Exact fixture origin and identity: native-only cases stay on the old
    # archive, mixed/current use current test source (not archived App bytes).
    for row in p['retainedComponents']:
        if row['executionContext']!=context:continue
        selected=[(row['script'],row['scriptSHA256'])]
        if 'childFixture' in row:selected.append((row['childFixture']['path'],row['childFixture']['sha256']))
        for path,digest in selected:
            require(path in expected and HEX.fullmatch(digest))
            mode,oid,size=expected[path];raw=git('cat-file','blob',oid)
            require(len(raw)==size and object_sha(raw)==oid and hashlib.sha256(raw).hexdigest()==digest)
    meta={'schema':'pilotsuite-normal-source-custody/1','context':context,'candidateCommit':candidate,'candidateTree':current_tree,
          'appTree':p['appTree'],'appGeneration':p['appGeneration'],'archiveCommit':archive,'archiveTree':archive_tree,
          'archiveNativeTree':a['nativeComparatorTree'],'semanticContractSHA256':contract.SHA,'inventorySHA256':inventory_sha(expected),
          'files':len(expected),'nativeFiles':sum(k.startswith(prefix) for k in expected),'artifactDelivery':False,'runtimeAcceptance':False}
    return meta,expected


def owner_mode(path,mode,kind):
    s=path.lstat();require(s.st_uid==os.geteuid() and stat.S_IMODE(s.st_mode)==mode)
    require((stat.S_ISDIR(s.st_mode) if kind=='directory' else stat.S_ISREG(s.st_mode)))


def mode_for(mode):return 0o555 if mode=='100755' else 0o444


def expected_dirs(rows):
    dirs={''}
    for path in rows:
        dirs.update(p.as_posix() for p in PurePosixPath(path).parents if p.as_posix()!='.')
    return dirs


def verify_files(workspace,rows):
    require(workspace.resolve()==workspace and workspace.is_dir() and not workspace.is_symlink())
    dirs=expected_dirs(rows);observed=set();observed_dirs={''};owner_mode(workspace,0o555,'directory')
    for root,subdirs,files in os.walk(workspace,followlinks=False):
        root=Path(root)
        for name in subdirs:
            path=root/name;rel=path.relative_to(workspace).as_posix();require(rel in dirs and rel not in observed_dirs);owner_mode(path,0o555,'directory');observed_dirs.add(rel)
        for name in files:
            path=root/name;rel=path.relative_to(workspace).as_posix();require(rel in rows and rel not in observed)
            mode,oid,size=rows[rel];owner_mode(path,mode_for(mode),'file');require(path.stat().st_size==size)
            raw=path.read_bytes();require(len(raw)==size and object_sha(raw)==oid);observed.add(rel)
    require(observed==rows.keys() and observed_dirs==dirs)


def materialize(workspace,rows):
    require(workspace.is_dir() and not any(workspace.iterdir()))
    # Exact raw Git blobs, not git-archive's export-ignore or checkout filters.
    # This never invokes an install command, git checkout, HA or fixture code.
    with subprocess.Popen(['git','--no-replace-objects','--no-lazy-fetch','-C',str(ROOT),'cat-file','--batch'],env=local_git_environment(),stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL) as reader:
        try:
            for name,(mode,oid,size) in sorted(rows.items()):
                reader.stdin.write((oid+'\n').encode('ascii'));reader.stdin.flush()
                require(reader.stdout.readline()==f'{oid} blob {size}\n'.encode('ascii'))
                raw=reader.stdout.read(size);require(len(raw)==size and reader.stdout.read(1)==b'\n' and object_sha(raw)==oid)
                path=workspace/safe_path(name);path.parent.mkdir(parents=True,exist_ok=True)
                with path.open('xb') as f:f.write(raw)
                path.chmod(mode_for(mode))
            reader.stdin.close();require(reader.wait()==0)
        except BaseException:
            reader.kill();reader.wait();raise
    for path in sorted(expected_dirs(rows),key=lambda x:len(PurePosixPath(x).parts),reverse=True):(workspace/path).chmod(0o555)
    verify_files(workspace,rows)


def prepare(p,candidate,context):
    meta,rows=current_context(p,candidate,context)
    parent=Path(tempfile.mkdtemp(prefix='pilotsuite-normal-source-')).resolve();owner_mode(parent,0o700,'directory')
    work=parent/'workspace';work.mkdir(mode=0o700);receipt=parent/'source-custody.json'
    try:
        materialize(work,rows);meta['workspace']=str(work)
        with receipt.open('xb') as f:f.write(encoded(meta))
        receipt.chmod(0o400)
        return receipt,meta
    except BaseException:
        remove_owned(parent);raise


def verify(p,receipt,context,cwd=None,require_head=True):
    require(receipt.is_absolute() and receipt.resolve()==receipt and receipt.name=='source-custody.json')
    parent=receipt.parent;require(parent.name.startswith('pilotsuite-normal-source-'));owner_mode(parent,0o700,'directory');owner_mode(receipt,0o400,'file')
    require(set(x.name for x in parent.iterdir())=={'workspace','source-custody.json'} and receipt.stat().st_size<=8192)
    raw=receipt.read_bytes();old=json.loads(raw,object_pairs_hook=contract.strict);require(type(old) is dict and old.get('context')==context)
    meta,rows=current_context(p,old['candidateCommit'],context)
    work=parent/'workspace';meta['workspace']=str(work);require(raw==encoded(meta))
    if cwd is not None:require(cwd.resolve()==work and cwd.absolute()==work)
    # Actual runner scripts execute from the verified current checkout, not
    # from a caller-selected archive harness or a replacement App checkout.
    if require_head:
        require(git('rev-parse','HEAD').decode('ascii').strip()==meta['candidateCommit'])
        for rel in ('scripts/check_candidate_webkit_acceptance.sh','scripts/normal_app_gate/custody.py','scripts/normal_app_gate/contract.py','scripts/normal_app_gate/semantic-contract.json','scripts/normal_app_gate/ordinary-occurrences.json'):
            require((ROOT/rel).read_bytes()==git('show',meta['candidateCommit']+':'+rel))
    verify_files(work,rows);return meta


def remove_owned(parent):
    # Only an owned freshly generated context; never remove a repository or
    # arbitrary caller path. No symlink traversal, no deletion of other work.
    import shutil
    require(parent.is_absolute() and parent.resolve()==parent and parent.name.startswith('pilotsuite-normal-source-'))
    owner_mode(parent,0o700,'directory')
    require(set(x.name for x in parent.iterdir())<={'workspace','source-custody.json'})
    work=parent/'workspace'
    if work.exists():
        require(work.is_dir() and not work.is_symlink());work.chmod(0o700)
        for root,dirs,files in os.walk(work,followlinks=False):
            for name in dirs:
                path=Path(root)/name;require(not path.is_symlink());path.chmod(0o700)
    shutil.rmtree(parent)


def main():
    parser=argparse.ArgumentParser(description=__doc__);op=parser.add_mutually_exclusive_group(required=True)
    op.add_argument('--prepare',metavar='COMMIT');op.add_argument('--check-context',metavar='RECEIPT');op.add_argument('--cleanup-tested-context',metavar='RECEIPT')
    parser.add_argument('--context',required=True,choices=sorted(CONTEXTS));args=parser.parse_args()
    try:
        p=contract.load()
        if args.prepare:
            qualified_repo()
            require(git('rev-parse','HEAD').decode('ascii').strip()==args.prepare)
            path,meta=prepare(p,args.prepare,args.context);print(encoded({'receipt':str(path),**meta}).decode('ascii').strip());return 0
        receipt=Path(args.check_context or args.cleanup_tested_context)
        meta=verify(p,receipt,args.context,Path.cwd() if args.check_context else None)
        if args.cleanup_tested_context:remove_owned(receipt.parent);return 0
        print('[normal-custody] context='+args.context+' candidate='+meta['candidateCommit']+' archive='+meta['archiveCommit']+' inventory='+meta['inventorySHA256']+' SOURCE_ONLY_NO_RELEASE')
        return 0
    except (ValueError,TypeError,KeyError,UnicodeError,OSError,subprocess.CalledProcessError):
        print('HOLD: exact local current/archived source custody not verified.',file=sys.stderr);return 1

if __name__=='__main__':raise SystemExit(main())
