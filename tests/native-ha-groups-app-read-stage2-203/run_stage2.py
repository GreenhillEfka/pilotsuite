"""Resumable isolated Stage 2 backend test driver, no installs/network provisioning.

Requires genuine Native24 and Stage1-7 proof from the same disposable Core
lab. The product checkout is already provisioned with the exact 19 approved
source files and a separate app venv. Native source and proof guards are
re-used from the previous verified stages. No absent proof is called passed.
"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess as sp
import sys
import xml.etree.ElementTree as ET

ROOT=Path(__file__).resolve().parent
M=json.loads((ROOT/"stage2-manifest.json").read_text())
CASES={r["pytest_id"]:r for r in M["cases"]}
CASE_FILE="tests/components/group/test_native_group_gateway_subset.py"


def need(ok,message):
    if not ok:raise ValueError(message)


def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()


def validate_collection(text):
    rows=[line.strip() for line in text.splitlines() if line.startswith(CASE_FILE+"::")]
    need(len(rows)==4 and set(rows)==set(CASES) and re.search(r"\b4 tests collected\b",text),
         "different four approved Stage 2 cases")
    return sorted(rows)


def validate_junit(raw):
    root=ET.fromstring(raw)
    got=[]
    for node in root.findall(".//testcase"):
        need(node.get("classname")=="tests.components.group.test_native_group_gateway_subset",
             "foreign JUnit module")
        got.append(CASE_FILE+"::"+node.get("name",""))
        need(all(node.find(key) is None for key in ("failure","error","skipped")),"nonpassing testcase")
    suites=[root] if root.tag=="testsuite" else root.findall(".//testsuite")
    need(len(got)==4 and set(got)==set(CASES),"wrong JUnit case identities")
    need(suites and sum(int(s.get("tests","-1")) for s in suites)==4 and
         all(all(int(s.get(key,"0"))==0 for key in ("errors","failures","skipped")) for s in suites),
         "wrong JUnit counts")
    return sorted(got)


def verify_stage1(package,proof):
    need(sha(package/"run_stage1.py")==M["stage1_driver_sha256"],"wrong Stage1 driver")
    need(sha(package/"stage1-manifest.json")==M["stage1_manifest_sha256"],"wrong Stage1 manifest")
    spec=importlib.util.spec_from_file_location("verified_stage1",package/"run_stage1.py")
    stage=importlib.util.module_from_spec(spec);spec.loader.exec_module(stage)
    result=json.loads((proof/"result.json").read_text())
    need(result["status"]=="STAGE1_7_PROJECTION_PASSED" and
         result["product_commit"]==M["public_product_commit"] and result["product_tree"]==M["public_product_tree"],
         "Stage1 prerequisite absent")
    need(result["native_core_tree"]==M["core_tree"] and result["app_adapter_qualified"] is False
         and result["app_variants_not_executed"]==66,"Stage1 mislabeled")
    need(result["stage_manifest_sha256"]==M["stage1_manifest_sha256"],"Stage1 manifest differs")
    need(set(result["passed_ids"])==set(result["collected_ids"])==stage.EXPECTED and
         len(result["passed_ids"])==7,"wrong Stage1 identities")
    for f in ("collection.log","stage.log","stage.junit.xml"):
        need(sha(proof/f)==result["evidence_sha256"][f],"Stage1 evidence differs: "+f)
    stage.validate_stage_collection((proof/"collection.log").read_text())
    stage.validate_stage_junit((proof/"stage.junit.xml").read_bytes())
    summary=[line for line in (proof/"stage.log").read_text().splitlines()
             if re.search(r"\b\d+ passed\b",line) and " in " in line]
    need(len(summary)==1 and re.search(r"\b7 passed\b",summary[0]) and
         not re.search(r"\b(?:xpassed|xfailed|deselected|skipped|failed|errors?|reruns?)\b",summary[0],re.I),
         "Stage1 terminal summary differs")
    need(result["bootstrap_observed_in_collection"] and result["bootstrap_observed_in_execution"],
         "Stage1 bootstrap absent")
    need(all(hashlib.sha256(data).hexdigest()==stage.M["files"][name] for name,data in stage.STAGE.items()),
         "Stage1 fixture bytes differ")
    return stage


def verify_product(product,app_python,env):
    m=json.loads((ROOT/"product-source-gateway.json").read_text())
    def git(*args):
        return sp.check_output(["git","-C",str(product),*args],text=True,timeout=20,env=env).strip()
    need(git("rev-parse","HEAD")==m["product_commit"]==M["public_product_commit"],"wrong product commit")
    need(git("remote","get-url","origin")==m["product_repository"] and
         git("rev-parse","HEAD^{tree}")==m["product_tree"]==M["public_product_tree"],"wrong product tree")
    need(not git("status","--porcelain","--untracked-files=all") and
         not git("ls-files","--others","--ignored","--exclude-standard"),"product worktree differs")
    paths={str(p.relative_to(product)) for p in (product/"pilotsuite").rglob("*")
           if p.is_file() or p.is_symlink()}
    need(paths==set(m["files"]),"must use exact reviewed sparse source set")
    need(set(git("ls-files","-v","--",*sorted(paths)).splitlines())=={"H "+p for p in paths},
         "product index flags differ")
    for name,digest in m["files"].items():
        item=product/name
        need(item.is_file() and not item.is_symlink() and sha(item)==digest,"product source mismatch "+name)
    code=("import sys,json,importlib.metadata as m;"
        "print(json.dumps({'python':list(sys.version_info[:3]),'venv':sys.prefix!=sys.base_prefix,"
        "'aiohttp':m.version('aiohttp'),'websockets':m.version('websockets')}))")
    identity=json.loads(sp.check_output([str(app_python),"-B","-c",code],text=True,env=env,timeout=20))
    need(identity=={"python":[3,14,11],"venv":True,"aiohttp":"3.13.5","websockets":"16.0"},
         "Stage2 separate product interpreter mismatch")
    return identity


def isolated():
    need(hasattr(os,"geteuid") and os.geteuid()!=0,"unprivileged isolated lab required")
    links=sp.check_output(["/usr/sbin/ip","-o","link","show"],text=True,timeout=10).splitlines()
    need(len(links)==1 and re.match(r"^\d+: lo:",links[0]),"loopback-only isolated lab required")
    for family in ("-4","-6"):
        need(not sp.check_output(["/usr/sbin/ip",family,"route","show","default"],text=True,timeout=10).strip(),
             "unexpected network default route")


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for name in ("native-package","native-proof","stage1-package","stage1-proof",
                 "core","product","core-python","app-python","proof"):
        parser.add_argument("--"+name,type=Path,required=True)
    parser.add_argument("--run",action="store_true")
    a=parser.parse_args()
    core,product,proof=map(Path.resolve,(a.core,a.product,a.proof))
    need(not proof.exists() and all(not proof.is_relative_to(x) and not x.is_relative_to(proof)
                                    for x in (core,product)), "new separate proof required")
    need(a.core_python.absolute()!=a.app_python.absolute(),"Core and product venvs must be separate")
    proof.mkdir()
    record={"status":"BLOCKED_NOT_QUALIFIED","expected_backend_cases":4,
            "full_app_variants_qualified":[],"full_app_variants_still_open":66,
            "app_adapter_qualified":False}
    rc=2
    try:
        stage=verify_stage1(a.stage1_package.resolve(),a.stage1_proof.resolve())
        lab=stage.native_driver(a.native_package.resolve())
        native,translations=stage.verify_native(lab,a.native_proof.resolve())
        package=lab.read_package(a.native_package/"test_pilotsuite_native_group_contract.py",a.native_package)
        additions={name:(ROOT/name).read_bytes() for name in M["files"]}
        need(all(hashlib.sha256(data).hexdigest()==M["files"][name] for name,data in additions.items()),
             "Stage2 fixture hash mismatch")
        lab.FILES=lab.FILES+[{"file":name} for name in (*stage.STAGE,*additions)]
        all_files={**package,**stage.STAGE,**additions}
        target=lab.source_guard(core,M["core_commit"],all_files)
        env=lab.clean_env(proof)
        record["core_interpreter"]=lab.interpreter_guard(a.core_python.absolute(),core,env)
        core_aiohttp=sp.check_output([str(a.core_python.absolute()),"-B","-c",
                 "import importlib.metadata as m;print(m.version('aiohttp'))"],text=True,env=env,timeout=20).strip()
        need(core_aiohttp=="3.14.5","Core aiohttp must not be changed for product")
        record["app_interpreter"]=verify_product(product,a.app_python.absolute(),env)
        record.update(core_tree=M["core_tree"],product_commit=M["public_product_commit"],
                      product_tree=M["public_product_tree"],manifest_sha256=sha(ROOT/"stage2-manifest.json"))
        if not a.run:
            record["status"]="READY_NOT_EXECUTED"
        else:
            isolated()
            for name,data in additions.items():
                with (target/name).open("xb") as out:out.write(data)
            lab.source_guard(core,M["core_commit"],all_files)
            for rel,src in translations.items():
                dst=core/rel;dst.parent.mkdir(parents=True,exist_ok=True)
                with dst.open("xb") as out:out.write(src.read_bytes())
            env["PS_STAGE2_PRODUCT_PYTHON"]=str(a.app_python.absolute())
            env["PS_STAGE2_PRODUCT_REPO"]=str(product)
            cmd=[str(a.core_python.absolute()),"-B","-m","pytest","-c",str(core/"pyproject.toml"),
                 "--rootdir",str(core),"--confcutdir",str(core),"--trace-config",
                 "-o",f"cache_dir={proof/'pytest-cache'}","-o","xfail_strict=true",
                 "--basetemp",str(proof/"pytest-temp")]
            collected=lab.run_command(cmd+["--collect-only","-q",CASE_FILE],core,env,proof/"collection.log",300)
            record["collected_ids"]=validate_collection(collected)
            record["bootstrap_observed_in_collection"]=lab.validate_bootstrap_trace(collected,core)
            executed=lab.run_command(cmd+["-q","-ra","--junitxml",str(proof/"stage2.junit.xml"),CASE_FILE],
                                     core,env,proof/"stage2.log",900)
            record["bootstrap_observed_in_execution"]=lab.validate_bootstrap_trace(executed,core)
            summary=[l for l in executed.splitlines() if re.search(r"\b\d+ passed\b",l) and " in " in l]
            need(len(summary)==1 and re.search(r"\b4 passed\b",summary[0]) and
                 not re.search(r"\b(?:xpassed|xfailed|deselected|skipped|failed|errors?|reruns?)\b",summary[0],re.I),
                 "four clean passes not shown")
            record["terminal_summary"]=summary[0]
            record["passed_ids"]=validate_junit((proof/"stage2.junit.xml").read_bytes())
            record["backend_evidence_sha256"]={}
            for case in CASES.values():
                name=case["evidence_file"]
                matches=list((proof/"pytest-temp").rglob(name))
                need(len(matches)==1 and not matches[0].is_symlink(),"missing/ambiguous independent case evidence")
                value=json.loads(matches[0].read_text())
                need(value["native_before"]==value["native_after"] and value["read_window_events"]==[],
                     "native state evidence changed during read")
                if case["variant"]=="fixture_consumer":
                    need(value["fixture_positive_control"]["sentinel_on_after_actual_change"] is True,
                         "missing native consumer positive control")
                with (proof/name).open("xb") as out:out.write(matches[0].read_bytes())
                record["backend_evidence_sha256"][name]=sha(proof/name)
            for rel,src in translations.items():
                dst=core/rel;need(sha(dst)==sha(src),"translation changed")
                dst.rename(proof/(dst.parents[1].name+"-en.json"))
            lab.source_guard(core,M["core_commit"],all_files)
            verify_product(product,a.app_python.absolute(),env)
            record["status"]="STAGE2_GATEWAY_4_BACKEND_CASES_PASSED"
            rc=0
    except Exception as exc:
        record["reason"]=str(exc)
    with (proof/"result.json").open("x") as out:json.dump(record,out,indent=2);out.write("\n")
    print(json.dumps(record))
    return rc


if __name__=="__main__":sys.exit(main())
