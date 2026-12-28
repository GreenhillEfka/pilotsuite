"""Actually execute only small synthetic unittest fixture modules."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import sys
import subprocess
import tempfile
import unittest

import produce_unittest as p
import verify_receipts as v

SRC="""import unittest
class Fixture(unittest.TestCase):
    def test_green(self): pass
    def test_failure(self): self.assertEqual(1,2)
    @unittest.skip("synthetic")
    def test_skipped(self): pass
    @unittest.expectedFailure
    def test_expected_failure(self): self.fail("synthetic")
    @unittest.expectedFailure
    def test_unexpected_success(self): pass
    def test_subtest_failure(self):
        with self.subTest(n=1): self.assertEqual(1,2)
    def test_subtest_skip(self):
        with self.subTest(n=1): self.skipTest("synthetic")
    def test_error(self): raise ValueError("synthetic")
Alias=Fixture
"""
ALIAS="from test_ps_unit_fixture_a import Fixture\n"
SETUP="""import unittest
class SetupFailure(unittest.TestCase):
    @classmethod
    def setUpClass(cls): raise RuntimeError("synthetic setup")
    def test_not_executed(self): pass
"""
A="pilotsuite/tests/test_ps_unit_fixture_a.py";B="pilotsuite/tests/test_ps_unit_fixture_b.py";C="pilotsuite/tests/test_ps_unit_fixture_setup.py"
sha=lambda b:hashlib.sha256(b).hexdigest()

def write_sources(root,sources):
    d=root/"pilotsuite/tests";d.mkdir(parents=True)
    for pth,body in sources.items():(root/pth).write_text(body)
    return {p:sha((root/p).read_bytes()) for p in sources}

def save(directory,name,result,version):
    data={k:x for k,x in result.items() if k!="eventLog"}
    data["interpreter"]=version
    with (directory/(name+".json")).open("xb") as f:f.write(v.canonical(data)+b"\n")
    with (directory/(name+".events.log")).open("xb") as f:f.write(result["eventLog"])

def main(artifact_dir):
    need=lambda x:None if x else (_ for _ in ()).throw(AssertionError("synthetic canary"))
    version=".".join(str(x) for x in sys.version_info[:3])
    with tempfile.TemporaryDirectory(prefix="ps-python-producer-inert-") as tmp:
        root=Path(tmp).resolve();scope=p.SourceScope(root,write_sources(root,{A:SRC,B:ALIAS}),"current")
        rows=p.prepare(scope,[A,B],discover_all=True);cases=[x.case for x in rows]
        # Actual discovery sees two aliases in A and one imported class in B:
        # identical ids in same owner have occurrence ordinals 1 and 2.
        assert len(cases)==24 and len({v.case_key(x) for x in cases})==24
        duplicate=[x for x in cases if x["entry"]==A and x["identity"]["caseId"].endswith(".test_green")]
        imported=[x for x in cases if x["entry"]==B and x["identity"]["caseId"].endswith(".test_green")]
        assert [x["identity"]["ordinal"] for x in duplicate]==[1,2] and len(imported)==1 and imported[0]["declared"]==A
        all_keys=[v.case_key(x) for x in cases]
        actual=p.execute(scope,rows,cases,all_keys,"current")
        assert actual["complete"] and actual["unattributedEvents"]==0 and sha(actual["eventLog"])==actual["rawLogSha256"]
        counts={k:sum(o["outcome"]==k for o in actual["outcomes"]) for k in ("pass","fail","error","skip","expected-failure","unexpected-success")}
        assert counts=={"pass":3,"fail":6,"error":3,"skip":6,"expected-failure":3,"unexpected-success":3},counts
        assert sum(o["subtestFailures"] for o in actual["outcomes"])==3
        fresh=p.prepare(scope,[A,B]);assert [x.case for x in fresh]==cases
        chosen=[v.case_key(c) for c in cases if c["identity"]["caseId"].endswith(".test_green")]
        try:p.execute(scope,fresh,cases,chosen,"archive")
        except v.InvalidReceipt:pass
        else:raise AssertionError("current root accepted as archive")
        save(artifact_dir,"python-baseline",actual,version)
        # Exact byte-identical synthetic archive files in a distinct root
        # and a fresh Python process: no sys.modules reuse across contexts.
        subprocess.run([sys.executable,"-B",str(Path(__file__).resolve()),str(artifact_dir),"archive"],check=True,timeout=15)
        result=json.loads((artifact_dir/"python-selected.json").read_text())
        assert result["complete"] and len(result["outcomes"])==3 and all(o["outcome"]=="pass" and o["sourceOrigin"]=="archive" for o in result["outcomes"])
        # Prototype is deliberately unqualified: installed Python is not
        # the externally qualified 3.14 context. Do not forge that field.
        if not version.startswith("3.14."):
            try:v.toolchain({"pythonVersion":version,"nodeVersion":"v24.24.0","environmentSha256":"a"*64})
            except v.InvalidReceipt:pass
            else:raise AssertionError("unqualified Python accepted")
        # A foreign claimed source digest or changed test identity must HOLD
        # before running any selected method.
        bad=dict(cases[0]);bad["entrySha256"]="0"*64
        try:p.execute(scope,p.prepare(scope,[A,B]),[bad,*cases[1:]],chosen,"current")
        except v.InvalidReceipt:pass
        else:raise AssertionError("foreign identity accepted")


    with tempfile.TemporaryDirectory(prefix="ps-python-setup-inert-") as tmp:
        root=Path(tmp).resolve();scope=p.SourceScope(root,write_sources(root,{C:SETUP}),"current");rows=p.prepare(scope,[C],discover_all=True)
        cases_setup=[x.case for x in rows];setup=p.execute(scope,rows,cases_setup,[v.case_key(x) for x in cases_setup],"current")
        assert not setup["complete"] and setup["unattributedEvents"]==1 and setup["outcomes"]==[]
        save(artifact_dir,"python-setup-hold",setup,version)

    # Uncollected top-level test and source mismatch cannot become discovery.
    with tempfile.TemporaryDirectory(prefix="ps-python-invalid-inert-") as tmp:
        root=Path(tmp).resolve();entry="pilotsuite/tests/test_ps_unit_invalid.py"
        pins=write_sources(root,{entry:"def test_undiscovered(): pass\n"})
        for scope in (p.SourceScope(root,pins,"current"),p.SourceScope(root,{entry:"0"*64},"current")):
            try:p.prepare(scope,[entry],discover_all=True)
            except v.InvalidReceipt:pass
            else:raise AssertionError("invalid input accepted")
    print(json.dumps({"status":"INERT_PYTHON_PROTOTYPE_PASS_NOT_NORMAL_GATE","python":version,"baselineCases":24,
      "selectedCases":3,"statuses":counts,"setupUnattributed":setup["unattributedEvents"],"setupCompleted":False,
      "baselineRawSHA":actual["rawLogSha256"],"selectedRawSHA":result["rawLogSha256"],"setupRawSHA":setup["rawLogSha256"],
      "normalGateAuthorized":False},sort_keys=True,separators=(",",":")))

def scope_case():
    entry="pilotsuite/tests/test_ps_unit_bound_scope.py"
    source="""import unittest
RUNS=0
class BoundScope(unittest.TestCase):
    def test_one(self):
        global RUNS
        RUNS+=1
"""
    with tempfile.TemporaryDirectory(prefix="ps-python-bound-current-") as left, tempfile.TemporaryDirectory(prefix="ps-python-bound-archive-") as right:
        l=Path(left).resolve();r=Path(right).resolve()
        pins=write_sources(l,{entry:source});archive_pins=write_sources(r,{entry:source});assert archive_pins==pins
        current=p.SourceScope(l,pins,"current");archive=p.SourceScope(r,archive_pins,"archive")
        roster=p.prepare(current,[entry]);cases=[x.case for x in roster];chosen=[v.case_key(x) for x in cases]
        module=sys.modules[Path(entry).stem]
        # Distinct physical source-identical archive root must never run the
        # loaded current object and emit an archive success. Same root but
        # independently constructed scope or reconstructed list also HOLD.
        for scope,rows,origin in ((archive,roster,"archive"),(p.SourceScope(l,pins,"current"),roster,"current"),(current,list(roster),"current")):
            try:p.execute(scope,rows,cases,chosen,origin)
            except v.InvalidReceipt:pass
            else:raise AssertionError("foreign prepared scope accepted")
            assert module.RUNS==0 and archive.observed==set()
        # A changed owner path or method identity must HOLD *before* execution.
        old_file=module.__file__;module.__file__=str(r/entry)
        try:
            try:p.execute(current,roster,cases,chosen,"current")
            except v.InvalidReceipt:pass
            else:raise AssertionError("foreign loaded owner accepted")
        finally:module.__file__=old_file
        original=module.BoundScope.test_one
        module.BoundScope.test_one=lambda self:None
        try:
            try:p.execute(current,roster,cases,chosen,"current")
            except v.InvalidReceipt:pass
            else:raise AssertionError("replaced declared method accepted")
        finally:module.BoundScope.test_one=original
        # No method ran for invalid requests. Exact prepared handle still
        # yields one real pass under its own immutable file/method custody.
        assert module.RUNS==0
        result=p.execute(current,roster,cases,chosen,"current")
        assert result["complete"] and len(result["outcomes"])==1 and result["outcomes"][0]["sourceOrigin"]=="current" and module.RUNS==1
        del sys.modules[Path(entry).stem]
    mutate="pilotsuite/tests/test_ps_unit_bound_after.py"
    source2="""import unittest
RUNS=0
class BoundAfter(unittest.TestCase):
    def test_moves_owner(self):
        global RUNS,__file__
        RUNS+=1
        __file__=__file__+'.foreign'
"""
    with tempfile.TemporaryDirectory(prefix="ps-python-bound-after-") as tmp:
        root=Path(tmp).resolve();scope=p.SourceScope(root,write_sources(root,{mutate:source2}),"current")
        roster=p.prepare(scope,[mutate]);cases=[x.case for x in roster];chosen=[v.case_key(x) for x in cases]
        module=sys.modules[Path(mutate).stem]
        try:p.execute(scope,roster,cases,chosen,"current")
        except (v.InvalidReceipt,FileNotFoundError):pass
        else:raise AssertionError("relocated owner credited after actual execution")
        assert module.RUNS==1
        del sys.modules[Path(mutate).stem]
    print(json.dumps({"status":"INERT_PYTHON_PREPARED_SCOPE_CUSTODY_PASS_NOT_NORMAL_GATE","crossRootDenied":True,
      "newScopeDenied":True,"reconstructedRosterDenied":True,"ownerMoveDeniedBefore":True,"replacedMethodDeniedBefore":True,
      "ownActualPass":True,"ownerMoveDeniedAfter":True,"normalGateAuthorized":False},sort_keys=True,separators=(",",":")))

def archive_case(directory):
    expected=json.loads((directory/"python-baseline.json").read_text())["cases"]
    chosen=[v.case_key(c) for c in expected if c["identity"]["caseId"].endswith(".test_green")]
    with tempfile.TemporaryDirectory(prefix="ps-python-archive-inert-") as tmp:
        root=Path(tmp).resolve();scope=p.SourceScope(root,write_sources(root,{A:SRC,B:ALIAS}),"archive")
        rows=p.prepare(scope,[A,B]);assert [x.case for x in rows]==expected
        result=p.execute(scope,rows,expected,chosen,"archive")
        assert result["complete"] and len(result["outcomes"])==3 and all(o["outcome"]=="pass" for o in result["outcomes"])
        save(directory,"python-selected",result,".".join(str(x) for x in sys.version_info[:3]))

if __name__=="__main__":
    if len(sys.argv)==2 and sys.argv[1]=="scope-canary":scope_case();raise SystemExit(0)
    assert len(sys.argv) in (2,3) and (len(sys.argv)==2 or sys.argv[2]=="archive")
    directory=Path(sys.argv[1]);assert directory.is_absolute() and directory.resolve(strict=True)==directory and directory.is_dir()
    if len(sys.argv)==3:archive_case(directory)
    else:main(directory)
