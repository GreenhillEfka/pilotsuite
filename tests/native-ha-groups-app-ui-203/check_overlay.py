"""Preflight: this exact narrow test-only follow-up on observed N10 commit.
Run before public provisioning. No extra files or changes to installed product.
"""
import hashlib,json
from pathlib import Path
import re
import subprocess as sp
import sys

BASE='edb745a274abd4a30317eed5d5488af2de783e43'
PREVIOUS='8a2b60a5d7898d270db60930bf008cb2556f76d8'
DIR='tests/native-ha-groups-app-ui-203'
WORKFLOW='.github/workflows/native-ha-groups-app-ui-203.yml'
PREV={
 'tests/native-ha-groups-2026123/manifest.json':'fd6f1ced0e9b2a7afcc1d99d19b172719186672cc9dcf85cad1bf254d79f9000',
 'tests/native-ha-groups-app-read-203/stage1-manifest.json':'93fb969ce99eac311f1099d4ea5d4a6fc4ee68bcd18dbb1c1fea42beb90e8c64',
 'tests/native-ha-groups-app-read-stage2-203/stage2-manifest.json':'ab6b259c927cde2aa0d56f388fe2f0ea1a54ed2dd587e1092ea00847ccc93099',
}

def sha(file):return hashlib.sha256(file.read_bytes()).hexdigest()

def package(repo):
    suite=repo/DIR;obj=json.loads((suite/'overlay-manifest.json').read_bytes())
    assert obj['base']==BASE and obj['previous']==PREVIOUS and obj['product_commit']=='ee4728bb5260d1be2e6fbc58bc007f4dda0ab049' and obj['expected_open_variants']==66
    assert obj['branch']=='test/ha-groups-app-ui-203' and obj['case']=='N10/393'
    rows=obj['files'];assert type(rows) is dict and rows
    assert all(path==WORKFLOW or path.startswith(DIR+'/') and re.fullmatch(r'[A-Za-z0-9_.-]+',path[len(DIR)+1:]) for path in rows)
    expected=set(rows)|{DIR+'/overlay-manifest.json'}
    actual={str(f.relative_to(repo)) for f in suite.iterdir() if f.is_file() or f.is_symlink()}|{WORKFLOW}
    assert actual==expected and all(not f.is_dir() for f in suite.iterdir())
    for path,digest in rows.items():
        f=repo/path;assert f.is_file() and not f.is_symlink() and f.resolve()==f and re.fullmatch(r'[a-f0-9]{64}',digest) and sha(f)==digest
    delta=obj['delta'];assert type(delta) is dict and delta
    assert set(delta)<=expected and DIR+'/overlay-manifest.json' in delta
    assert all(path.startswith(DIR+'/') and status in {'A','M'} for path,status in delta.items())
    return expected,delta,obj


def verify(repo):
    expected,delta,obj=package(repo)
    def git(*args):return sp.check_output(['git','-C',str(repo),*args],text=True,timeout=30).strip()
    assert git('rev-parse','HEAD^')==PREVIOUS and git('rev-list','--parents','-n','1','HEAD').split()[1:]==[PREVIOUS]
    actual=git('diff','--name-status','--no-renames',PREVIOUS,'HEAD').splitlines()
    assert set(actual)=={status+'\t'+path for path,status in delta.items()} and len(actual)==len(delta), 'only exact test-only correction permitted'
    oldmanifest_path=DIR+'/overlay-manifest.json'
    oldmanifest=sp.check_output(['git','-C',str(repo),'show',PREVIOUS+':'+oldmanifest_path],timeout=30)
    assert hashlib.sha256(oldmanifest).hexdigest()==obj['previous_manifest_sha256']
    old=json.loads(oldmanifest);assert old['base']==BASE
    oldfiles=old['files'];assert set(oldfiles)|{oldmanifest_path}|{name for name,status in delta.items() if status=='A'}==expected
    assert all(path in oldfiles or path==oldmanifest_path or delta.get(path)=='A' for path in expected)
    for path,digest in oldfiles.items():
        previous_bytes=sp.check_output(['git','-C',str(repo),'show',PREVIOUS+':'+path],timeout=30)
        assert hashlib.sha256(previous_bytes).hexdigest()==digest
        if path not in delta:assert obj['files'][path]==digest
        else:assert delta[path]=='M' and obj['files'][path]!=digest
    assert delta[oldmanifest_path]=='M'
    assert not git('status','--porcelain','--untracked-files=all')
    for path,digest in PREV.items():assert sha(repo/path)==digest

if __name__=='__main__':
    suite=Path(sys.argv[1]).resolve();verify(suite.parent.parent)
    print('Exact narrow N10/393 test-only correction; preceding native/projection/Gateway packages intact.')
