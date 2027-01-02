"""Expand the existing verified 19-file checkout only to the 81 N10 source blobs.
Called ONLINE with --prefetch before the preceding tests (no product import),
and later OFFLINE with --expand. No writes to product source or HA.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess as sp
import sys
import os
from expand_sparse_stage2 import check_worktree, isolated, git, require, COMMIT, TREE, ORIGIN


def manifests(prior, target):
    p=json.loads(prior.read_bytes());n=json.loads(target.read_bytes())
    require(p['product_commit']==n['product_commit']==COMMIT and p['product_tree']==n['product_tree']==TREE and p['product_repository']==n['product_repository']==ORIGIN,'wrong source identity')
    require(n['core_commit']=='88cf139e2cae5a6b00e7c4ee747b0cf28178b572' and n['core_version']=='2026.12.3' and n['frontend_pin']=='20261125.7' and n['stage2_verified_commit']=='edb745a274abd4a30317eed5d5488af2de783e43','wrong predecessor/pin')
    files=n['files'];mapping=n['asset_mapping']
    require(len(p['files'])==19 and len(files)==81 and len(mapping)==60 and len(set(mapping.values()))==60 and set(mapping.values())<=set(files),'wrong exact source set')
    require(all(files.get(k)==v for k,v in p['files'].items()),'Stage2 blobs disagree')
    require(all(re.fullmatch(r'pilotsuite/(?:[A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]+',path) and '..' not in path and re.fullmatch(r'[a-f0-9]{64}',digest) for path,digest in files.items()),'unexpected filename/digest')
    require(all(re.fullmatch(r'[A-Za-z0-9_.-]+',name) and path.startswith('pilotsuite/pilotsuite/web/') for name,path in mapping.items()),'unknown asset path')
    return p,n


def prefetch(repo,p,n):
    # The public, exact already configured Git origin; this code never runs
    # product modules, and does not expand or follow any other ref.
    env={k:os.environ[k] for k in ('PATH','HOME','LANG') if k in os.environ}
    env.update(GIT_TERMINAL_PROMPT='0',GIT_CONFIG_NOSYSTEM='1')
    def read(*args):return sp.check_output(['git','-c','credential.helper=','-C',str(repo),*args],env=env,timeout=60)
    require(read('rev-parse','HEAD').decode().strip()==COMMIT and read('rev-parse','HEAD^{tree}').decode().strip()==TREE and read('remote','get-url','origin').decode().strip()==ORIGIN,'unexpected public source')
    for path,digest in sorted(n['files'].items()):
        require(hashlib.sha256(read('cat-file','blob',COMMIT+':'+path)).hexdigest()==digest,'precache blob differs')


def expand(repo,p,n):
    isolated()
    require(git(repo,'rev-parse','HEAD')==COMMIT and git(repo,'rev-parse','HEAD^{tree}')==TREE and git(repo,'remote','get-url','origin')==ORIGIN,'unexpected source identity')
    check_worktree(repo,p['files'])
    for path,digest in n['files'].items():
        require(hashlib.sha256(git(repo,'cat-file','blob',COMMIT+':'+path,raw=True)).hexdigest()==digest,'uncached/mismatching product blob')
    patterns=''.join('/'+path+'\n' for path in sorted(n['files'])).encode()
    git(repo,'sparse-checkout','set','--no-cone','--stdin',input_data=patterns)
    check_worktree(repo,n['files'])
    require(git(repo,'rev-parse','HEAD')==COMMIT and git(repo,'rev-parse','HEAD^{tree}')==TREE,'source identity changed')


if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('mode',choices=['prefetch','expand']);ap.add_argument('product',type=Path);ap.add_argument('prior',type=Path);ap.add_argument('target',type=Path);args=ap.parse_args()
    p,n=manifests(args.prior,args.target)
    (prefetch if args.mode=='prefetch' else expand)(args.product.resolve(),p,n)
    print('Exact N10 source set verified: 81 public product blobs, 60 ordinary web assets; no source content modified.')
