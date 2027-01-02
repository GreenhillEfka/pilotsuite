"""Offline materialization of exactly 19 reviewed product files after Stage1.

This changes only an isolated Git sparse-checkout, never product contents.
No fetching, installation, product import, native HA operation or release.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess as sp
import sys

COMMIT="ee4728bb5260d1be2e6fbc58bc007f4dda0ab049"
TREE="7897bc42bf1ba805d665f4ea9238aa1d332de97e"
ORIGIN="https://github.com/GreenhillEfka/pilotsuite.git"


def require(ok,message):
    if not ok:raise ValueError(message)


def verify_manifests(first,second):
    require(first["product_commit"]==second["product_commit"]==COMMIT and
            first["product_tree"]==second["product_tree"]==TREE and
            first["product_repository"]==second["product_repository"]==ORIGIN,
            "wrong exact source pin")
    a,b=first["files"],second["files"]
    require(len(a)==8 and len(b)==19 and all(b.get(k)==v for k,v in a.items()),
            "unexpected sparse source set")
    require(all(re.fullmatch(r"pilotsuite/(?:[A-Za-z0-9_]+/)*[A-Za-z0-9_.-]+",name)
                and ".." not in name and re.fullmatch(r"[a-f0-9]{64}",digest)
                for name,digest in b.items()),"unexpected product path or digest")
    return a,b


def isolated():
    require(hasattr(os,"geteuid") and os.geteuid()!=0,"unprivileged isolated lab required")
    links=sp.check_output(["/usr/sbin/ip","-o","link","show"],text=True,timeout=10).splitlines()
    require(len(links)==1 and re.match(r"^\d+: lo:",links[0]),"loopback-only isolated lab required")
    for family in ("-4","-6"):
        require(not sp.check_output(["/usr/sbin/ip",family,"route","show","default"],
                                   text=True,timeout=10).strip(),"unexpected default route")


def git(repo,*args,raw=False,input_data=None):
    env={k:os.environ[k] for k in ("PATH","HOME","LANG") if k in os.environ}
    env.update(GIT_NO_LAZY_FETCH="1",GIT_TERMINAL_PROMPT="0",GIT_CONFIG_NOSYSTEM="1")
    out=sp.check_output(["git","-c","credential.helper=","-c","protocol.allow=never","-C",str(repo),
                         *args],input=input_data,env=env,timeout=40)
    return out if raw else out.decode().strip()


def check_worktree(repo,files):
    require(not git(repo,"status","--porcelain","--untracked-files=all") and
            not git(repo,"ls-files","--others","--ignored","--exclude-standard"),
            "unexpected checkout changes or ignored local sources")
    observed={str(p.relative_to(repo)) for p in (repo/"pilotsuite").rglob("*")
              if p.is_file() or p.is_symlink()}
    require(observed==set(files),"incorrect materialized file set")
    require(set(git(repo,"ls-files","-v","--",*sorted(files)).splitlines())==
            {"H "+name for name in files},"incorrect tracked index flags")
    for name,digest in files.items():
        p=repo/name
        require(p.is_file() and not p.is_symlink() and p.resolve()==p and
                hashlib.sha256(p.read_bytes()).hexdigest()==digest,
                "materialized byte mismatch: "+name)


def expand(repo,prior,new):
    first,second=verify_manifests(prior,new)
    require(git(repo,"rev-parse","HEAD")==COMMIT and git(repo,"rev-parse","HEAD^{tree}")==TREE and
            git(repo,"remote","get-url","origin")==ORIGIN,"wrong source object identity")
    check_worktree(repo,first)
    # Exact cached objects must be readable WITHOUT any Git protocol.
    # This fails before expansion if the public provisioning omitted a blob.
    for name,digest in second.items():
        raw=git(repo,"cat-file","blob",COMMIT+":"+name,raw=True)
        require(hashlib.sha256(raw).hexdigest()==digest,"cached blob differs: "+name)
    patterns="".join("/"+name+"\n" for name in sorted(second)).encode()
    git(repo,"sparse-checkout","set","--no-cone","--stdin",input_data=patterns)
    check_worktree(repo,second)
    require(git(repo,"rev-parse","HEAD")==COMMIT and git(repo,"rev-parse","HEAD^{tree}")==TREE,
            "product source tree changed")
    print("Exact cached 19-file checkout materialized offline; product commit/tree and working bytes intact.")


def main():
    isolated()
    repo=Path(sys.argv[1]).resolve()
    first=json.loads(Path(sys.argv[2]).read_text()); second=json.loads(Path(sys.argv[3]).read_text())
    expand(repo,first,second)


if __name__=="__main__":main()
