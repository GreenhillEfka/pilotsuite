"""Test-only Stage 1 read projection, no household installation or HA target.

Only run after a real 24-native-pass on the same isolated disposable Core lab.
Reuses the verified native driver's guards and copies its exact generated
translation evidence. Only adds three approved test/fixture files.
No production gateway or membership-write adapter.
"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import subprocess
import xml.etree.ElementTree as ET

ROOT=Path(__file__).resolve().parent
M=json.loads((ROOT/"stage1-manifest.json").read_text())
EXPECTED=set(M["expected_pytest_ids"])
STAGE={name:(ROOT/name).read_bytes() for name in M["files"]}


def need(value,message):
    if not value:raise ValueError(message)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def native_driver(path):
    need(sha(path/"run_native_group_lab.py")==M["native_driver_sha256"],"wrong native driver")
    need(sha(path/"manifest.json")==M["native_manifest_sha256"],"wrong native manifest")
    spec=importlib.util.spec_from_file_location("verified_native_lab",path/"run_native_group_lab.py")
    lab=importlib.util.module_from_spec(spec);spec.loader.exec_module(lab)
    return lab


def verify_native(lab,proof):
    result=json.loads((proof/"result.json").read_bytes())
    need(result["status"]=="NATIVE_24_PASSED" and result["core_commit"]==M["core_commit"],"native prerequisite absent")
    need(result["core_tree"]==M["core_tree"],"wrong native Core tree")
    need(result["bootstrap_observed_in_collection"] is True and result["bootstrap_observed_in_execution"] is True,
         "native bootstrap missing")
    need(result["test_manifest_sha256"]==M["native_manifest_sha256"],"wrong native fixture manifest")
    need(set(result["passed_ids"])==set(result["collected_ids"])==lab.EXPECTED and len(result["passed_ids"])==24,"wrong native test identities")
    need(result["app_adapter_qualified"] is False,"native result mislabeled")
    for f in ("collection.log","native.log","native.junit.xml"):
        need(sha(proof/f)==result["evidence_sha256"][f],"native result evidence differs: "+f)
    lab.validate_collection((proof/"collection.log").read_text());lab.validate_junit((proof/"native.junit.xml").read_bytes())
    lab.validate_run_summary((proof/"native.log").read_text())
    translations={}
    for rel,digest in result["generated_translations"].items():
        need(re.fullmatch(r"homeassistant/components/[a-z_]+/translations/en[.]json",rel),"invalid native translation path")
        item=proof/(Path(rel).parents[1].name+"-en.json")
        need(item.is_file() and not item.is_symlink() and sha(item)==digest,"missing or changed generated translation")
        translations[rel]=item
    need(set(translations)==set(M["native_translation_paths"]),"incomplete or unexpected native translations")
    return result,translations


def validate_stage_collection(text):
    rows=[line.strip() for line in text.splitlines()
          if line.startswith("tests/components/group/test_native_group_readonly_projection.py::")]
    need(len(rows)==7 and set(rows)==EXPECTED and re.search(r"\b7 tests collected\b",text),"Stage 1 collection differs")
    return sorted(rows)


def validate_stage_junit(data):
    root=ET.fromstring(data);got=[]
    for node in root.findall(".//testcase"):
        need(node.get("classname")=="tests.components.group.test_native_group_readonly_projection","wrong test module")
        got.append("tests/components/group/test_native_group_readonly_projection.py::"+node.get("name",""))
        need(all(node.find(tag) is None for tag in ("failure","error","skipped")),"Stage case not passed")
    need(len(got)==7 and set(got)==EXPECTED,"Stage 1 JUnit differs")
    suites=[root] if root.tag=="testsuite" else root.findall(".//testsuite")
    need(suites and sum(int(s.get("tests","-1")) for s in suites)==7,"wrong suite total")
    need(all(all(int(s.get(k,"0"))==0 for k in ("failures","errors","skipped")) for s in suites),"nonpassing suite")
    return sorted(got)


def verify_product_bytes(product):
    source=json.loads((ROOT/"product-source.json").read_text())
    def git(*args):
        return subprocess.check_output(["git","-C",str(product),*args],text=True,timeout=20).strip()
    need(Path(git("rev-parse","--show-toplevel")).resolve()==product,"not product checkout root")
    need(git("rev-parse","HEAD")==source["product_commit"] and git("rev-parse","HEAD^{tree}")==source["product_tree"],"wrong product checkout")
    need(git("remote","get-url","origin")==source["product_repository"],"wrong public product origin")
    need(not git("status","--porcelain","--untracked-files=all"),"product worktree changes")
    need(not git("ls-files","--others","--ignored","--exclude-standard"),"product ignored files")
    checked = {str(path.relative_to(product)) for path in (product/"pilotsuite").rglob("*")
               if path.is_file() or path.is_symlink()}
    need(checked == set(source["files"]), "unexpected product source files")
    need(set(git("ls-files","-v","--",*sorted(source["files"])).splitlines()) ==
         {"H "+path for path in source["files"]}, "product index flags differ")
    for name,digest in source["files"].items():
        item=product/name
        need(item.is_file() and not item.is_symlink() and sha(item)==digest,
             "wrong read projection source "+name)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--native-package",type=Path,required=True)
    parser.add_argument("--native-proof",type=Path,required=True)
    parser.add_argument("--core",type=Path,required=True)
    parser.add_argument("--product",type=Path,required=True)
    parser.add_argument("--python",type=Path,required=True)
    parser.add_argument("--proof",type=Path,required=True)
    parser.add_argument("--run",action="store_true")
    args=parser.parse_args()
    core,product,proof=map(Path.resolve,(args.core,args.product,args.proof))
    need(not proof.exists() and all(not proof.is_relative_to(x) and not x.is_relative_to(proof)
                                    for x in (core,product)),"new separate proof required")
    proof.mkdir()
    record={"status":"BLOCKED_NOT_QUALIFIED","app_variants_not_executed":66,
            "app_adapter_qualified":False,"scope":"Stage 1 read projection only",
            "expected_stage_cases":7}
    rc=2
    try:
        # Even preflight requires exact evidence. No false READY from a
        # detached summary alone; generated native artifacts also required.
        lab=native_driver(args.native_package.resolve())
        native,translations=verify_native(lab,args.native_proof.resolve())
        package=lab.read_package(args.native_package/"test_pilotsuite_native_group_contract.py",
                                 args.native_package)
        target=lab.source_guard(core,M["core_commit"],package)
        verify_product_bytes(product)
        need(all(hashlib.sha256(b).hexdigest()==M["files"][name] for name,b in STAGE.items()),"Stage source hash mismatch")
        env=lab.clean_env(proof)
        record["native_core_tree"]=native["core_tree"]
        record["product_commit"]=json.loads((ROOT/"product-source.json").read_text())["product_commit"]
        record["product_tree"]=json.loads((ROOT/"product-source.json").read_text())["product_tree"]
        record["native_test_manifest_sha256"]=M["native_manifest_sha256"]
        record["stage_manifest_sha256"]=sha(ROOT/"stage1-manifest.json")
        record["interpreter"]=lab.interpreter_guard(args.python.absolute(),core,env)
        env["PS_APP_CORE_REPO"]=str(product)
        if not args.run:
            record["status"]="READY_NOT_EXECUTED"
        else:
            need(hasattr(os,"geteuid") and os.geteuid()!=0,"Stage lab must be unprivileged")
            # ip queries the process network namespace; /sys may still be a
            # mount inherited from the host namespace. Fail closed on non-loopback.
            links=subprocess.check_output(["/usr/sbin/ip","-o","link","show"],text=True,timeout=10).splitlines()
            need(len(links)==1 and re.match(r"^\d+: lo:",links[0]),"Loopback-only isolated lab required")
            for family in ("-4","-6"):
                routes=subprocess.check_output(["/usr/sbin/ip",family,"route","show","default"],
                                               text=True,timeout=10).strip()
                need(not routes,"unexpected network default route")
            # These are NEW stage-only files, not modifications to the 24.
            original_files=lab.FILES
            lab.FILES=original_files+[{"file":name} for name in STAGE]
            additions={**package,**STAGE}
            lab.source_guard(core,M["core_commit"],additions)
            for name,b in STAGE.items():
                dest=target/name
                need(not dest.exists() and not dest.is_symlink(),"Stage must not overwrite previous files")
                with dest.open("xb") as out:out.write(b)
            lab.source_guard(core,M["core_commit"],additions)
            for rel,src in translations.items():
                dest=core/rel
                need(not dest.exists() and not dest.is_symlink(),"Translation exists, refuse overwrite")
                dest.parent.mkdir(parents=True,exist_ok=True)
                with dest.open("xb") as out:out.write(src.read_bytes())
            cmd=[str(args.python.absolute()),"-B","-m","pytest","-c",str(core/"pyproject.toml"),
                 "--rootdir",str(core),"--confcutdir",str(core),"--trace-config",
                 "-o",f"cache_dir={proof/'pytest-cache'}","-o","xfail_strict=true",
                 "--basetemp",str(proof/"pytest-temp")]
            path="tests/components/group/test_native_group_readonly_projection.py"
            collected=lab.run_command(cmd+["--collect-only","-q",path],core,env,proof/"collection.log",300)
            lab.validate_bootstrap_trace(collected,core);record["collected_ids"]=validate_stage_collection(collected)
            output=lab.run_command(cmd+["-q","-ra","--junitxml",str(proof/"stage.junit.xml"),path],
                                   core,env,proof/"stage.log",900)
            lab.validate_bootstrap_trace(output,core)
            lines=[l for l in output.splitlines() if re.search(r"\b\d+ passed\b",l) and " in " in l]
            need(len(lines)==1 and re.search(r"\b7 passed\b",lines[0]) and
                 not re.search(r"\b(?:xpassed|xfailed|deselected|skipped|failed|errors?|reruns?)\b",lines[0],re.I),"not seven clean passes")
            record["passed_ids"]=validate_stage_junit((proof/"stage.junit.xml").read_bytes())
            record["terminal_summary"]=lines[0]
            for rel,src in translations.items():
                dest=core/rel;need(sha(dest)==sha(src),"translation changed")
                dest.rename(proof/(dest.parents[1].name+"-en.json"))
            lab.source_guard(core,M["core_commit"],additions)
            lab.FILES=original_files
            verify_product_bytes(product)
            record["bootstrap_observed_in_collection"]=True
            record["bootstrap_observed_in_execution"]=True
            record["evidence_sha256"]={name:sha(proof/name) for name in
                ("collection.log","stage.log","stage.junit.xml")}
            record["status"]="STAGE1_7_PROJECTION_PASSED"
            rc=0
    except Exception as exc:
        # Never turn an incomplete source/lab into a success. No retry.
        record["reason"]=str(exc)
    with (proof/"result.json").open("x") as out:json.dump(record,out,indent=2);out.write("\n")
    print(json.dumps(record))
    return rc

if __name__=="__main__":sys.exit(main())
