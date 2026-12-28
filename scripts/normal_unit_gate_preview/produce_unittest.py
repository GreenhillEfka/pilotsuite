"""Bounded Python receipt producer prototype. No CLI/normal gate activation.

Use only a fresh, externally isolated interpreter with a separately verified
source context. The inert canary uses synthetic modules; this code does not
qualify a Home Assistant or production unit test environment.
"""
from __future__ import annotations

from collections import Counter
from contextlib import contextmanager
from copy import deepcopy
from dataclasses import dataclass
import ast
import importlib
import inspect
from pathlib import Path
from types import MappingProxyType
from weakref import WeakKeyDictionary
import sys
import unittest

import verify_receipts as rules

require=rules.require
SKIP_WRAPPER_CODE=unittest.skip('synthetic stdlib wrapper')(lambda:None).__code__

class SourceScope:
    def __init__(self,root,pins,origin):
        self.root=Path(root);require(self.root.is_absolute() and self.root.resolve(strict=True)==self.root)
        require(type(pins) is dict and pins and origin in ("current","archive"))
        self.pins=MappingProxyType(dict(pins));self.origin=origin;self.observed=set()
        for p,h in self.pins.items():rules.path_string(p);rules.hex64(h)
    def verify(self,p):
        p=rules.path_string(p);require(p in self.pins)
        full=self.root/p;require(full.resolve(strict=True)==full and full.is_file() and not full.is_symlink())
        raw=rules.safe_read(self.root,p,rules.LIMIT_JSON)
        require(rules.sha(raw)==self.pins[p]);self.observed.add(p)
        return raw
    def relative(self,file):
        require(type(file) is str and Path(file).is_absolute())
        full=Path(file);require(full.resolve(strict=True)==full)
        try:p=full.relative_to(self.root).as_posix()
        except ValueError:raise rules.InvalidReceipt("HOLD_RECEIPT_INTEGRITY") from None
        self.verify(p);return p
    def recheck(self):
        for p in sorted(self.observed):self.verify(p)
    @contextmanager
    def imports(self):
        # The qualified caller must separately bind PYTHONPATH/dependencies.
        # This prototype keeps root-relative test/app paths explicit and
        # rejects already-loaded foreign copies of the test modules.
        old=list(sys.path);sys.path[:0]=[str(self.root/"pilotsuite/tests"),str(self.root/"pilotsuite")]
        try:yield
        finally:sys.path[:]=old

def pins_for(manifest, source):
    rows=rules.validate_manifest(manifest)
    field={"legacy":"legacySha256","current":"currentSha256","archive":"archiveSha256"}.get(source)
    require(field is not None)
    return {p:r[field] for p,r in rows.items() if r[field] is not None}

def flatten(suite):
    if isinstance(suite,unittest.TestSuite):
        for item in suite:yield from flatten(item)
    else:yield suite

@dataclass(frozen=True)
class MethodBinding:
    cls: type
    raw: object
    declared: object
    raw_code: object
    declared_code: object
    method_name: str
    case_id: str
    class_path: str
    declared_path: str

def method_binding(scope,test):
    require(isinstance(test,unittest.TestCase) and type(test).__name__!="_FailedTest")
    cls=type(test);method_name=getattr(test,"_testMethodName",None);require(type(method_name) is str)
    method=getattr(test,method_name,None);require(callable(method))
    raw=getattr(method,"__func__",method);fn=raw
    # Recognise only the actual stdlib unittest.skip wrapper, as before.
    if getattr(fn,"__code__",None) is SKIP_WRAPPER_CODE:
        require(getattr(fn,"__unittest_skip__",False) is True and inspect.isfunction(getattr(fn,"__wrapped__",None)))
        fn=fn.__wrapped__
    class_file=inspect.getsourcefile(cls);declared_file=inspect.getsourcefile(fn)
    require(isinstance(class_file,str) and isinstance(declared_file,str))
    return MethodBinding(cls,raw,fn,getattr(raw,"__code__",None),getattr(fn,"__code__",None),method_name,
        rules.bounded_text(test.id()),scope.relative(class_file),scope.relative(declared_file))

@dataclass(frozen=True)
class Occurrence:
    test: unittest.TestCase
    case: dict
    owner: object
    owner_name: str
    method: MethodBinding

@dataclass(frozen=True)
class CaseDescriptor:
    case: dict

class PreparedRoster:
    # The handle exposes independent case descriptors, never loaded mutable
    # test instances. Only prepare() registers a handle with its exact scope.
    __slots__=("__weakref__",)
    def __iter__(self):
        binding=_prepared.get(self);require(binding is not None)
        return (CaseDescriptor(deepcopy(x.case)) for x in binding.rows)
    def __len__(self):
        binding=_prepared.get(self);require(binding is not None);return len(binding.rows)

@dataclass(frozen=True)
class PreparedBinding:
    scope: SourceScope
    root: Path
    pins: object
    origin: str
    rows: tuple

_prepared=WeakKeyDictionary()

def check_occurrences(binding,scope):
    require(binding.scope is scope and binding.root==scope.root and binding.pins is scope.pins and binding.origin==scope.origin)
    for row in binding.rows:
        try:
            entry=row.case["entry"]
            require(getattr(row.owner,"__name__",None)==row.owner_name and sys.modules.get(row.owner_name) is row.owner)
            require(scope.relative(getattr(row.owner,"__file__",None))==entry)
            actual=method_binding(scope,row.test);old=row.method
            require(all(getattr(actual,k) is getattr(old,k) for k in ("cls","raw","declared","raw_code","declared_code")))
            require(all(getattr(actual,k)==getattr(old,k) for k in ("method_name","case_id","class_path","declared_path")))
            require(row.case["entrySha256"]==scope.pins[entry] and row.case["declared"]==actual.declared_path and
                    row.case["declaredSha256"]==scope.pins[actual.declared_path] and row.case["identity"]["caseId"]==actual.case_id)
        except (OSError,TypeError,ValueError,AttributeError):
            raise rules.InvalidReceipt("HOLD_RECEIPT_INTEGRITY") from None
    scope.recheck()

class OwnerLoader(unittest.TestLoader):
    def __init__(self,scope,entries):
        super().__init__();self.scope=scope;self.entries=set(entries);self.seen=set()
        self.rows=[];self.counts=Counter();self.loading=False
    def loadTestsFromModule(self,module,*,pattern=None):
        require(not self.loading)
        self.loading=True
        try:suite=super().loadTestsFromModule(module,pattern=pattern)
        finally:self.loading=False
        leaves=list(flatten(suite))
        # Standard discovery may visit a package with no methods. A foreign
        # module with tests, a failed import or a selected empty file is HOLD.
        file=getattr(module,"__file__",None)
        if not isinstance(file,str):require(not leaves);return suite
        full=Path(file)
        try:entry=full.relative_to(self.scope.root).as_posix()
        except ValueError:require(not leaves);return suite
        if entry not in self.entries:require(not leaves);return suite
        require(entry==self.scope.relative(file) and entry not in self.seen and leaves);self.seen.add(entry)
        for test in leaves:
            method=method_binding(self.scope,test);case_id=method.case_id;declared=method.declared_path
            ident={"caseId":case_id};base={"entry":entry,"entrySha256":self.scope.pins[entry],"declared":declared,
              "declaredSha256":self.scope.pins[declared],"identity":ident}
            key=rules.digest(base);self.counts[key]+=1
            self.rows.append(Occurrence(test,{**base,"identity":{**ident,"ordinal":self.counts[key]}},module,module.__name__,method))
        return suite

def prepare(scope, entries, *, discover_all=False):
    """Actual standard discovery or targeted exact owner-module loading.

    Never run a file merely because it appears in the source inventory.
    The isolated caller explicitly supplies the allowed entrypoint set.
    """
    require(type(entries) is list and entries==sorted(set(entries)) and entries)
    for p in entries:
        require(p.startswith("pilotsuite/tests/test_") and p.endswith(".py"))
        raw=scope.verify(p);tree=ast.parse(raw,filename=p)
        # Match existing no-uncollected-module-functions guard.
        require(not any(isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)) and n.name.startswith("test_") for n in tree.body))
        stem=Path(p).stem
        if stem in sys.modules:require(scope.relative(getattr(sys.modules[stem],"__file__",None))==p)
    loader=OwnerLoader(scope,entries)
    with scope.imports():
        if discover_all:
            # Standard discovery supplies actual module grouping and order.
            tests=scope.root/"pilotsuite/tests"
            actual=sorted(p.relative_to(scope.root).as_posix() for p in tests.glob("test_*.py"))
            require(actual==entries)
            suite=loader.discover(str(tests),pattern="test_*.py",top_level_dir=str(tests))
        else:
            suite=unittest.TestSuite()
            for p in entries:
                module=importlib.import_module(Path(p).stem)
                require(scope.relative(getattr(module,"__file__",None))==p)
                suite.addTests(loader.loadTestsFromModule(module))
    require(not loader.errors and loader.seen==set(entries))
    # Cross-check actual suite occurrence order, including repeated object
    # identities. No set/dedup of imported aliases or repeated methods.
    leaves=list(flatten(suite));require(len(leaves)==len(loader.rows) and all(t is x.test for t,x in zip(leaves,loader.rows)))
    keys=[rules.case_key(x.case) for x in loader.rows];require(len(keys)==len(set(keys)))
    binding=PreparedBinding(scope,scope.root,scope.pins,scope.origin,tuple(loader.rows))
    check_occurrences(binding,scope)
    roster=PreparedRoster();_prepared[roster]=binding;return roster

class ReceiptResult(unittest.TestResult):
    def __init__(self,rows,origin):
        super().__init__();self.rows=rows;self.origin=origin;self.cursor=0;self.active=None
        self.outcomes=[];self.unattributed=0;self.events=[]
    def record(self,event,**fields):
        # No exception, skip reason, raw method name, filesystem path or
        # test stdout is emitted by this normalised event ledger.
        self.events.append({"event":event,**fields})
    def startTest(self,test):
        super().startTest(test)
        if self.active is not None or self.cursor>=len(self.rows) or self.rows[self.cursor].test is not test:
            self.unattributed+=1;self.record("unattributed-start");return
        c=self.rows[self.cursor].case;self.cursor+=1;k=rules.case_key(c)
        self.active={"test":test,"case":c,"key":k,"terminal":None,"subtestFailures":0,"subtestError":False,"subtestSkip":0}
        self.record("start",key=k)
    def _mark(self,test,status):
        if self.active is None or self.active["test"] is not test or self.active["terminal"] is not None:
            self.unattributed+=1;self.record("unattributed-terminal");return
        self.active["terminal"]=status
        self.record("terminal",key=self.active["key"],outcome=status)
    def addSuccess(self,test):super().addSuccess(test);self._mark(test,"pass")
    def addFailure(self,test,err):super().addFailure(test,err);self._mark(test,"fail")
    def addError(self,test,err):super().addError(test,err);self._mark(test,"error")
    def addExpectedFailure(self,test,err):super().addExpectedFailure(test,err);self._mark(test,"expected-failure")
    def addUnexpectedSuccess(self,test):super().addUnexpectedSuccess(test);self._mark(test,"unexpected-success")
    def addSkip(self,test,reason):
        super().addSkip(test,reason)
        if self.active is not None and getattr(test,"test_case",None) is self.active["test"]:
            self.active["subtestSkip"]+=1;self.record("subtest-skip",key=self.active["key"])
        else:self._mark(test,"skip")
    def addSubTest(self,test,subtest,err):
        super().addSubTest(test,subtest,err)
        if self.active is None or self.active["test"] is not test:
            self.unattributed+=1;self.record("unattributed-subtest");return
        if err is not None:
            self.active["subtestFailures"]+=1
            if not issubclass(err[0],test.failureException):self.active["subtestError"]=True
            self.record("subtest-fail",key=self.active["key"])
        else:self.record("subtest-pass",key=self.active["key"])
    def stopTest(self,test):
        super().stopTest(test)
        if self.active is None or self.active["test"] is not test:
            self.unattributed+=1;self.record("unattributed-stop");return
        x=self.active;c=x["case"];terminal=x["terminal"]
        if x["subtestFailures"]:
            terminal="error" if x["subtestError"] or terminal=="error" else "fail"
        elif x["subtestSkip"] and terminal in (None,"pass"):terminal="skip"
        if terminal is None:
            self.unattributed+=1;self.record("missing-terminal",key=x["key"]);self.active=None;return
        self.outcomes.append({"key":x["key"],"entrySha256":c["entrySha256"],"declaredSha256":c["declaredSha256"],
            "sourceOrigin":self.origin,"started":1,"finished":1,"outcome":terminal,"subtestFailures":x["subtestFailures"]})
        self.record("stop",key=x["key"],outcome=terminal,subtestFailures=x["subtestFailures"])
        self.active=None

def execute(scope, rows, expected_cases, assigned, origin):
    """Run only exact selected methods from already loaded actual owner files.

    Caller provides actual baseline method cases for all of those owner
    entrypoints. Incomplete/mismatched discovery never results in a pass.
    """
    require(origin in ("current","archive") and origin==scope.origin and type(rows) is PreparedRoster)
    binding=_prepared.get(rows);require(binding is not None and binding.scope is scope and binding.origin==origin)
    check_occurrences(binding,scope);rows=binding.rows
    require(type(expected_cases) is list and [x.case for x in rows]==expected_cases)
    all_keys=[rules.case_key(x.case) for x in rows]
    require(type(assigned) is list and assigned)
    wanted=set(assigned)
    require(assigned==[k for k in all_keys if k in wanted] and len(assigned)==len(wanted))
    selected=[x for x in rows if rules.case_key(x.case) in wanted]
    require(len(selected)==len(assigned))
    result=ReceiptResult(selected,origin)
    with scope.imports():
        suite=unittest.TestSuite([x.test for x in selected])
        suite.run(result)
    check_occurrences(binding,scope)
    if result.active is not None:result.unattributed+=1
    # No fabricated terminal for a missing method or class setup failure.
    observed=[o["key"] for o in result.outcomes]
    complete=(observed==assigned and result.unattributed==0 and result.testsRun==len(assigned))
    raw=b"\n".join(rules.canonical(x) for x in result.events)+b"\n"
    return {"cases":expected_cases,"outcomes":result.outcomes,"unattributedEvents":result.unattributed,
            "complete":complete,"eventLog":raw,"rawLogSha256":rules.sha(raw),"normalGateAuthorized":False,
            "qualification":"PROTOTYPE_ONLY_UNQUALIFIED_RUNTIME"}
