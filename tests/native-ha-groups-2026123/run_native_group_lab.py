"""Orchestrate the 24 existing native group tests in a provided isolated lab.

No downloads, URL/HA client, CI changes, product adapter, or invented App
evidence. Default mode is preflight only. --run requires a disposable Core
checkout with the exact independently verified upstream commit, and creates
the three approved absent test files and pinned local translations. Never overwrite or clean a
checkout. All output evidence lives in a separate new proof directory.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess as sp
import sys
import xml.etree.ElementTree as ET

MANIFEST=Path(__file__).with_name("manifest.json")
M=json.loads(MANIFEST.read_text())
CASE_DIR=M["test_dir"]
FILES=M["files"]
EXPECTED={f"{CASE_DIR}/{r['file']}::{name}" for r in FILES for name in r["cases"]}
assert len(EXPECTED)==M["expected_native_cases"]==24
SHA=re.compile(r"[0-9a-f]{40}\Z")

class Blocked(RuntimeError): pass

def sha(b):return hashlib.sha256(b).hexdigest()

def need(value,msg):
    if not value:raise Blocked(msg)

def git(c,*args):
    try:return sp.check_output(["git","-C",str(c),*args],stderr=sp.PIPE,timeout=10)
    except (sp.CalledProcessError,sp.TimeoutExpired) as exc:raise Blocked("Core Git identity unavailable") from exc

def git_text(c,*args):return git(c,*args).decode().strip()

def read_package(seven,readpack):
    paths={FILES[0]["file"]:Path(seven)}
    paths.update({r["file"]:Path(readpack)/r["file"] for r in FILES[1:]})
    data={}
    for r in FILES:
        p=paths[r["file"]]
        need(p.is_file() and not p.is_symlink(),"Native fixture missing or unexpected symlink: "+r["file"])
        b=p.read_bytes()
        need(sha(b)==r["sha256"],"Native fixture hash mismatch: "+r["file"])
        data[r["file"]]=b
    return data

def critical_sources(core):
    # Check actual working bytes, not just status/stat cache, for the
    # upstream plugin, native group, original group tests and Core paths
    # that implement the options transitions. Critical paths must be
    # tracked in the exact pinned Core.
    roots=("packages/pytest-homeassistant","homeassistant/components/group","tests/components/group",
           "pyproject.toml","tests/conftest.py","homeassistant/config_entries.py","homeassistant/helpers/data_entry_flow.py")
    raw=git(core,"ls-tree","-r","--name-only","-z","HEAD","--",*roots)
    files=[f.decode() for f in raw.split(b"\0") if f]
    need(M["bootstrap_entrypoint"]["file"] in files and "pyproject.toml" in files
         and "homeassistant/components/group/config_flow.py" in files,"Critical pinned Core sources missing")
    for f in files:
        p=core/f
        need(p.is_file() and not p.is_symlink() and p.read_bytes()==git(core,"show","HEAD:"+f),
             "Critical Core source differs: "+f)
    return len(files)

def source_guard(core,commit,package):
    need(SHA.fullmatch(commit or ""),"Supply exact independently verified Core commit SHA")
    need(commit==M["verified_upstream_commit"],"Commit differs from independently verified manifest")
    need(core.is_dir() and core.resolve()==Path(git_text(core,"rev-parse","--show-toplevel")).resolve(),"Core path is not a Git checkout root")
    need(git_text(core,"rev-parse","HEAD")==commit,"Core checkout does not match verified commit")
    need(git_text(core,"rev-parse",f"refs/tags/{M['core_version']}^{{commit}}")==commit,"Core version tag does not match verified commit")
    origin=git_text(core,"remote","get-url","origin").rstrip("/")
    need(origin in ("https://github.com/home-assistant/core","https://github.com/home-assistant/core.git","git@github.com:home-assistant/core.git"),"Core remote is not the expected upstream")
    # A disposable source checkout has no skipped/assume-unchanged
    # tracked files, ignored test/config shadows or extra local sources.
    # A venv and every generated cache belong outside it.
    flags=git(core,"ls-files","-v","-z").split(b"\0")
    need(all(not row or row.startswith(b"H ") for row in flags),"Core index has nonstandard tracked-file flags")
    ignored=git(core,"ls-files","--others","--ignored","--exclude-standard","-z")
    need(not ignored,"Core checkout contains ignored local files; dispose of or supply a fresh dedicated checkout")
    critical_sources(core)
    target=core/CASE_DIR
    need(target.is_dir() and target.resolve()==target,"Core test directory missing or symlinked")
    allowed={f"{CASE_DIR}/{r['file']}" for r in FILES}
    status=git(core,"status","--porcelain=v1","-z","--untracked-files=all").split(b"\0")
    for raw in status:
        if not raw:continue
        row=raw.decode()
        need(row.startswith("?? ") and row[3:] in allowed,"Core worktree has pre-existing unrelated changes")
    for name,b in package.items():
        p=target/name
        # An absent destination is allowed. Existing exact untracked fixture
        # bytes may be reused, never replaced or removed.
        if p.exists() or p.is_symlink():
            need(p.is_file() and not p.is_symlink() and p.read_bytes()==b,"Existing fixture differs: "+name)
            need(not git(core,"ls-files","--",f"{CASE_DIR}/{name}"),"Refusing a tracked Core fixture")
    return target

def clean_env(proof):
    names=("PATH","LANG","LC_ALL","LC_CTYPE","TZ","SYSTEMROOT","VIRTUAL_ENV")
    env={k:os.environ[k] for k in names if k in os.environ}
    tmp=proof/"tmp";tmp.mkdir(mode=0o700)
    for var,dirname in (("HOME","home"),("XDG_CONFIG_HOME","xdg-config"),("XDG_CACHE_HOME","xdg-cache"),("XDG_DATA_HOME","xdg-data"),("XDG_STATE_HOME","xdg-state"),("XDG_RUNTIME_DIR","xdg-runtime")):
        d=proof/dirname;d.mkdir(mode=0o700);env[var]=str(d)
    env.update(PYTHONDONTWRITEBYTECODE="1",PYTHONNOUSERSITE="1",TMPDIR=str(tmp),TEMP=str(tmp),TMP=str(tmp),COVERAGE_FILE=str(proof/"coverage-data"))
    return env

def normalized(name):return re.sub(r"[-_.]+","-",name).lower()

def validate_interpreter_data(d,core):
    need(tuple(d["python"])>=tuple(M["minimum_python"]),"Lab requires Python >= 3.14.2")
    need(d["venv"] is True,"Use a separate lab virtual environment")
    need(d["versions"]==M["pinned_distributions"],"Pinned upstream dependency versions missing or different")
    need(Path(d["modules"]["homeassistant"]).resolve().is_relative_to(core/"homeassistant"),"HA package does not resolve to the pinned source checkout")
    expected_bootstrap=core/M["bootstrap_entrypoint"]["file"]
    need(Path(d.get("bootstrap") or "/unavailable").resolve()==expected_bootstrap,"Pytest bootstrap does not resolve to the pinned repo-local plugin")
    allowed=set(M["pinned_distributions"])
    eps=d["pytest11"]
    need(all(normalized(e["distribution"]) in allowed for e in eps),"Unqualified auto-loaded pytest11 plugin installed")
    need(all(e["name"]=="anyio" and e["value"]=="anyio.pytest_plugin" for e in eps if normalized(e["distribution"])=="anyio"),"Unexpected AnyIO pytest entrypoint")
    wanted=M["bootstrap_entrypoint"]
    bootstrap=[e for e in eps if normalized(e["distribution"])=="pytest-homeassistant" and e["name"]==wanted["name"] and e["value"]==wanted["value"]]
    need(len(bootstrap)==1,"Exact upstream pytest-homeassistant bootstrap entrypoint missing")
    need(len({e["name"] for e in eps})==len(eps),"Duplicate pytest11 plugin entrypoint names")
    return d

def interpreter_guard(python,core,env):
    code="""import json,sys,importlib.util as u,importlib.metadata as m
from pathlib import Path
expected=json.loads(sys.argv[1]);versions={}
for name in expected:
 try: versions[name]=m.version(name)
 except m.PackageNotFoundError: versions[name]=None
mods={k:u.find_spec(k) for k in ('pytest','homeassistant','pytest_homeassistant')}
boot=None
repo=Path.cwd()/'packages/pytest-homeassistant/pytest_homeassistant'
parent=mods['pytest_homeassistant']
if parent and any(Path(p).resolve()==repo.resolve() for p in parent.submodule_search_locations or []):
 b=u.find_spec('pytest_homeassistant.bootstrap');boot=b.origin if b else None
eps=sorted((dict(name=e.name,value=e.value,distribution=e.dist.metadata['Name']) for e in m.entry_points(group='pytest11')),key=lambda e:(e['distribution'],e['name'],e['value']))
print(json.dumps(dict(python=list(sys.version_info[:3]),venv=sys.prefix!=sys.base_prefix,
 modules={k:v.origin if v else None for k,v in mods.items()},bootstrap=boot,versions=versions,pytest11=eps)))"""
    try:r=sp.run([str(python),"-B","-c",code,json.dumps(M["pinned_distributions"])],cwd=core,env=env,capture_output=True,text=True,timeout=20)
    except (OSError,sp.TimeoutExpired) as e:raise Blocked("Lab Python unavailable") from e
    need(r.returncode==0,"Lab dependency identity unavailable")
    try:d=json.loads(r.stdout)
    except ValueError as e:raise Blocked("Lab interpreter probe unavailable") from e
    return validate_interpreter_data(d,core)

def validate_bootstrap_trace(text,core):
    # pytest --trace-config lists actual loaded plugins with module paths.
    # Require the repo-local bootstrap to have been loaded, not merely installed.
    expected=str(core/M["bootstrap_entrypoint"]["file"])
    need(any("PLUGIN registered:" in line and "pytest_homeassistant.bootstrap" in line and expected in line
             for line in text.splitlines()),"Exact upstream bootstrap not observed in pytest plugin trace")
    return True

def validate_collection(text):
    rows=[line.strip() for line in text.splitlines() if line.startswith(CASE_DIR+"/") and "::" in line]
    need(len(rows)==len(EXPECTED) and set(rows)==EXPECTED,"Collection differs from the 24 approved native case IDs")
    need(re.search(r"\b24 tests collected\b",text),"Collection did not certify exactly 24 cases")
    return sorted(rows)

def validate_junit(raw):
    try:root=ET.fromstring(raw)
    except ET.ParseError as e:raise Blocked("Invalid JUnit result") from e
    cases=root.findall(".//testcase")
    got=[]
    for node in cases:
        full=node.get("classname","")
        prefix=CASE_DIR.replace("/",".")+"."
        need(full.startswith(prefix),"Unexpected JUnit test module")
        name=full[len(prefix):]+".py"
        got.append(f"{CASE_DIR}/{name}::{node.get('name','')}")
        need(not any(node.find(tag) is not None for tag in ("failure","error","skipped")),"Native case did not pass")
    need(len(got)==len(EXPECTED) and set(got)==EXPECTED,"JUnit differs from the 24 approved native case IDs")
    suites=[root] if root.tag=="testsuite" else root.findall(".//testsuite")
    need(bool(suites),"JUnit suites missing")
    need(sum(int(a.get("tests","-1")) for a in suites)==24,"JUnit test count differs")
    for a in suites:
        need(all(int(a.get(k,"0"))==0 for k in ("failures","errors","skipped")),"Nonpassing native suite")
    return sorted(got)

def validate_run_summary(text):
    # A non-strict XPASS can appear as a normal testcase in some JUnit
    # representations. Require the actual pytest terminal summary too.
    summaries=[line for line in text.splitlines() if re.search(r'\b\d+ passed\b',line) and ' in ' in line]
    need(len(summaries)==1 and re.search(r'\b24 passed\b',summaries[0])
         and not re.search(r'\b(?:xpassed|xfailed|deselected|skipped|failed|errors?|reruns?)\b',summaries[0],re.I),"Pytest terminal summary is not 24 clean native passes")
    return summaries[0]

def run_command(args,core,env,log,timeout):
    with log.open("xb") as out:
        try:r=sp.run(args,cwd=core,env=env,stdout=out,stderr=sp.STDOUT,timeout=timeout)
        except (OSError,sp.TimeoutExpired) as e:raise Blocked("Native lab command unavailable or timed out") from e
    need(r.returncode==0,"Native lab command failed: "+log.name)
    return log.read_text()

def main():
    a=argparse.ArgumentParser(description=__doc__)
    a.add_argument("--native-seven",required=True,type=Path)
    a.add_argument("--readpack",required=True,type=Path)
    a.add_argument("--proof-dir",required=True,type=Path,help="new separate local directory, not inside Core")
    a.add_argument("--core-checkout",type=Path)
    a.add_argument("--core-commit",help="exact upstream commit independently obtained for 2026.12.3")
    a.add_argument("--python",type=Path,help="existing lab venv interpreter (no dependency installation)")
    a.add_argument("--run",action="store_true",help="explicitly run only in disposable isolated in-process lab")
    args=a.parse_args()
    proof=args.proof_dir.resolve()
    core=args.core_checkout.resolve() if args.core_checkout else None
    if proof.exists() or core and (proof.is_relative_to(core) or core.is_relative_to(proof)):
        a.error("proof directory must be new and separate from Core")
    proof.mkdir(parents=True)
    record={"status":"NOT_EXECUTED","scope":M["scope"],"native_expected":24,
            "app_variants_not_executed":66,"app_adapter_qualified":False,
            "test_manifest_sha256":sha(MANIFEST.read_bytes()),"fixture_files":[]}
    rc=2
    try:
        package=read_package(args.native_seven,args.readpack)
        record["fixture_files"]=[{"file":n,"sha256":sha(b)} for n,b in sorted(package.items())]
        need(core is not None and args.python is not None,"No disposable pinned Core checkout and lab interpreter supplied")
        target=source_guard(core,args.core_commit,package)
        python=args.python.absolute()
        env=clean_env(proof)
        record["core_commit"]=args.core_commit;record["core_tree"]=git_text(core,"rev-parse","HEAD^{tree}")
        record["interpreter"]=interpreter_guard(python,core,env)
        if not args.run:
            record["status"]="READY_NOT_EXECUTED"
        else:
            # This branch needs a disposable lab, never production HA.
            # Preflight already checked every destination; no overwrites.
            record["created_test_files"]=[]
            for name,b in package.items():
                p=target/name
                if not p.exists():
                    with p.open("xb") as f:f.write(b)
                    record["created_test_files"].append(name)
            source_guard(core,args.core_commit,package)
            # Build the official English service translations from the pinned
            # checkout, exactly as Core's local translation tooling does.
            # Only create absent, isolated files and retain them as evidence.
            translations = {}
            generate = """from pathlib import Path
from script.hassfest.translation_data import generate_upload_data
from script.translations.util import flatten_translations, substitute_references
import json
data=generate_upload_data(Path.cwd())
flat=flatten_translations(data)
for name in ('group','sensor','binary_sensor','homeassistant','automation','input_boolean','script','template'):
    if name not in data['component']: continue
    strings=substitute_references(data['component'][name],flat,fail_on_missing=True)
    target=Path('homeassistant/components')/name/'translations/en.json'
    target.parent.mkdir(parents=True,exist_ok=True)
    with target.open('x') as out: json.dump(strings,out,sort_keys=True,indent=4)
    print(target)
"""
            generated=run_command([str(python),"-B","-c",generate],core,env,proof/"translations.log",180)
            for rel in generated.splitlines():
                need(re.fullmatch(r"homeassistant/components/[a-z_]+/translations/en[.]json",rel),"Unexpected generated translation path")
                translations[rel]=sha((core/rel).read_bytes())
            need("homeassistant/components/group/translations/en.json" in translations,"Missing group translations")
            record["generated_translations"]=translations
            cmd=[str(python),"-B","-m","pytest","-c",str(core/"pyproject.toml"),"--rootdir",str(core),
                 "--confcutdir",str(core),"-o",f"cache_dir={proof/'pytest-cache'}","-o","xfail_strict=true",
                 "--basetemp",str(proof/"pytest-temp"),"--trace-config"]
            paths=[f"{CASE_DIR}/{r['file']}" for r in FILES]
            collected=run_command(cmd+["--collect-only","-q",*paths],core,env,proof/"collection.log",300)
            record["bootstrap_observed_in_collection"]=validate_bootstrap_trace(collected,core)
            record["collected_ids"]=validate_collection(collected)
            native_output=run_command(cmd+["-q","-ra","--junitxml",str(proof/"native.junit.xml"),*paths],core,env,proof/"native.log",900)
            record["bootstrap_observed_in_execution"]=validate_bootstrap_trace(native_output,core)
            record["terminal_summary"]=validate_run_summary(native_output)
            record["passed_ids"]=validate_junit((proof/"native.junit.xml").read_bytes())
            for rel,digest in translations.items():
                target=core/rel
                need(not target.is_symlink() and sha(target.read_bytes())==digest,"Generated translation changed")
                target.rename(proof/(target.parents[1].name+"-en.json"))
            source_guard(core,args.core_commit,package)
            record["status"]="NATIVE_24_PASSED";rc=0
    except (Blocked,OSError,ValueError,TypeError) as e:
        record["reason"]=str(e);record["status"]="BLOCKED_NOT_QUALIFIED"
    record["evidence_sha256"]={p.name:sha(p.read_bytes()) for p in proof.iterdir() if p.is_file()}
    with (proof/"result.json").open("x") as f:json.dump(record,f,indent=2,ensure_ascii=False)
    print(json.dumps(record,ensure_ascii=False))
    return rc

if __name__=="__main__":sys.exit(main())
