"""Synthetic receipt canaries. No product modules, browser, Core or network."""
from copy import deepcopy
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import verify_receipts as v

H="a"*64;J="b"*64;K="c"*64;L="d"*64
A="pilotsuite/tests/test_fixture_a.py"; PA="pilotsuite/tests/test_fixture_alias.py"
B="pilotsuite/tests/test_fixture_native.py";N="scripts/test_fixture_node.cjs";E="scripts/test_fixture_extension.test.cjs"
def ident(c,t):return {"commit":c*40,"tree":t*40,"appGeneration":H}
TOOL={"pythonVersion":"3.14.2","nodeVersion":"v24.14.0","environmentSha256":J}

def entry(p,hint,legacy=True,archive=True,archive_same=True):
    return {"path":p,"kind":"python-unittest" if p.endswith(".py") else "node-test",
      "loaderHint":hint,"legacySha256":H if legacy else None,"currentSha256":H,
      "archiveSha256":(H if archive_same else K) if archive else None}

def make_manifest(rows):
    ordered=sorted(rows,key=lambda x:x["path"])
    roster=lambda items:v.sha(("\n".join(items)+"\n").encode())
    return {"schema":"pilotsuite-normal-unit-entrypoints/3","status":"SOURCE_ROSTER_ONLY_METHOD_ASSIGNMENT_AND_RUNTIME_UNQUALIFIED",
      "legacy":ident("a","b"),"candidate":ident("c","d"),"archive":ident("e","f"),
      "legacyRosterSHA256":roster([r["path"] for r in ordered if r["legacySha256"] is not None]),
      "candidateRosterSHA256":roster([r["path"] for r in ordered]),"classificationInventorySHA256":H,"rows":ordered,"transitionPolicySHA256":v.TRANSITION_POLICY_SHA}

def inventory(m,side,cases,manifest_sha):
    return {"schema":"pilotsuite-normal-unit-method-inventory/3","role":side+"-paired","source":m[side],
      "manifestSha256":manifest_sha,"toolchain":TOOL,"contextInventorySha256":J,"cases":cases,"changedSourceEvidence":[]}

def case(entry_path,ordinal=1,declared=None,kind=None,label=None,sha=H):
    declared=declared or entry_path
    identity={"caseId":label or "fixture.Case.test_method","ordinal":ordinal} if (
        kind=="python" or entry_path.endswith(".py")) else {"names":[label or "parent","same child"],"line":1,"column":1,"ordinal":ordinal}
    return {"entry":entry_path,"entrySha256":sha,"declared":declared,"declaredSha256":sha,"identity":identity}

def outcome(c,origin="current",status="pass"):
    return {"key":v.case_key(c),"entrySha256":c["entrySha256"],"declaredSha256":c["declaredSha256"],"sourceOrigin":origin,
            "started":1,"finished":1,"outcome":status,"subtestFailures":0}

def plan_and_results(m,old,now,assigned_kinds,excluded=None,holds=(),manifest_sha=H,command_holds=(),transitions=(),additions=()):
    seal={"schema":v.SEAL_SCHEMA,"manifestSha256":manifest_sha,"legacySha256":v.digest(old),"candidateSha256":v.digest(now),"transitionPolicySha256":v.TRANSITION_POLICY_SHA,
      "changedBaselineLogs":{side:{e["id"]:e["rawLogSha256"] for e in obj["changedSourceEvidence"]} for side,obj in (("legacy",old),("candidate",now))}}
    by_kind={}
    index={v.case_key(c):c for c in now["cases"]};old_index={v.case_key(c):c for c in old["cases"]}
    hist={x["currentKey"]:x["oldKey"] for x in transitions if x["disposition"]=="archive-original"}
    archive_keys=[k for k,c in old_index.items() if c["entry"]==v.STYX_CHANGED or k in hist.values()]
    # Explicit plans, not a classifier or a substitute for reviewed coverage.
    for c,kind in zip(now["cases"],assigned_kinds,strict=True):
        if kind is not None:by_kind.setdefault(kind,[]).append(v.case_key(c))
    commands=v.command_catalog(v.validate_manifest(m));command_ids=[x for x in commands if x not in command_holds]
    if command_ids:by_kind.setdefault("mixed-comparator",[])
    if archive_keys:by_kind.setdefault("archived-paired-comparator",[])
    contexts=[]
    for kind,assigned in by_kind.items():
        ident_=kind+"-01";owners={index[k]["entry"] for k in assigned}
        siblings=[k for k,x in index.items() if x["entry"] in owners and x["entry"].endswith(".cjs") and k not in assigned]
        siblings_assigned=[k for k in siblings if k not in holds and k not in hist];siblings_held=[k for k in siblings if k in holds];history_siblings=[k for k in siblings if k in hist]
        aw=archive_keys if kind=="archived-paired-comparator" else [];aowners={old_index[k]["entry"] for k in aw}
        ax=[k for k,c in old_index.items() if c["entry"] in aowners and k not in aw]
        contexts.append({"id":ident_,"kind":kind,"inventorySha256":J,"assigned":assigned,
           "excluded":siblings_assigned if excluded is None else excluded.get(kind,[]),"heldExcluded":siblings_held,"historicalExcluded":history_siblings,
           "archiveAssigned":aw,"archiveExcluded":ax,"commands":command_ids if kind=="mixed-comparator" else []})
    plan={"schema":"pilotsuite-normal-unit-method-plan/3",**{k:seal[k] for k in ("manifestSha256","legacySha256","candidateSha256","transitionPolicySha256")},
          "contexts":contexts,"holds":list(holds),"commandHolds":list(command_holds),"transitions":list(transitions),"transitionAdditions":list(additions)}
    seal["planSha256"]=v.digest(plan);seal["contexts"]={};seal["commandLogs"]={x:K for x in command_ids}
    receipts={}
    for c in contexts:
        ident_=c["id"];kind=c["kind"];outcomes=[]
        for key in c["assigned"]:
            x=index[key]
            outcomes.append({"key":key,"entrySha256":x["entrySha256"],"declaredSha256":x["declaredSha256"],
                  "sourceOrigin":v.context_origin(kind),"started":1,"finished":1,"outcome":"pass","subtestFailures":0})
        command_outcomes=[]
        for ident in c["commands"]:
            path,pin=commands[ident];command_outcomes.append({"commandId":ident,"entry":path,"entrySha256":pin,"sourceOrigin":"current",
              "argv":v.command_argv(ident),"dependencySha256":v.command_dependencies(ident,m["candidate"]),"started":1,"finished":1,"exitCode":0,"signal":None,
              "timedOut":False,"cleanupConfirmed":True,"rawLogSha256":K})
        archive_outcomes=[outcome(old_index[k],"archive") for k in c["archiveAssigned"]]
        r={"schema":"pilotsuite-normal-unit-context-receipt/3","contextId":ident_,"kind":kind,
            **{k:seal[k] for k in ("manifestSha256","legacySha256","candidateSha256","transitionPolicySha256","planSha256")},
            "candidateSource":m["candidate"],"archiveSource":m["archive"],"toolchain":TOOL,
            "beforeInventorySha256":J,"afterInventorySha256":J,"layout":dict(zip(("app","native","git"),v.LAYOUT[kind])),
            "rawLogSha256":K,"excluded":c["excluded"],"heldExcluded":c["heldExcluded"],"historicalExcluded":c["historicalExcluded"],"archiveExcluded":c["archiveExcluded"],
            "unattributedEvents":0,"outcomes":outcomes,"archiveOutcomes":archive_outcomes,"commandOutcomes":command_outcomes}
        receipts[ident_]=r;seal["contexts"][ident_]={"receiptSha256":v.digest(r),"rawLogSha256":K}
    return plan,receipts,seal

def fixture():
    m=make_manifest([entry(A,"current-app"),entry(PA,"current-app"),entry(B,"archived-native"),
                     entry(N,"mixed-comparator"),entry(E,"current-support-tooling",False,False)])
    # Duplicate method names from the same declared test/entry preserve
    # multiplicity. Alias loaded via a second owner has a separate case key.
    a=case(A);a2=case(A,2);alias=case(PA,declared=A);b=case(B)
    n=case(N);n2=case(N,2);e=case(E)
    old=inventory(m,"legacy",[a,a2,alias,b,n,n2],H);now=inventory(m,"candidate",[a,a2,alias,b,n,n2,e],H)
    plan,receipts,seal=plan_and_results(m,old,now,["current-app"]*3+["archived-native","current-app","mixed-comparator","current-support-tooling"],
        excluded={"current-app":[v.case_key(n2)],"mixed-comparator":[v.case_key(n)]})
    return m,old,now,plan,receipts,seal

def baseline_log(side,ident,cases,outcomes):
    # Deliberately fabricated coherent normalized Node terminal evidence,
    # not an actual runtime log or static method-count claim.
    statuses=[x["outcome"] for x in outcomes];counts={"tests":len(outcomes),"failed":statuses.count("fail"),"passed":statuses.count("pass"),
        "cancelled":statuses.count("cancelled"),"skipped":statuses.count("skip"),"todo":statuses.count("expected-failure")+statuses.count("unexpected-success"),
        "topLevel":sum(len(c["identity"]["names"])==1 for c in cases),"suites":0}
    rows=[{"event":"test:summary","scope":scope,"success":counts["failed"]==counts["cancelled"]==0,"counts":counts} for scope in ("entry","wrapper")]
    rows.extend({"event":"actual-case-terminal","id":j+1,"key":o["key"],"outcome":o["outcome"]} for j,o in enumerate(outcomes))
    return b"\n".join(v.canonical(x) for x in rows)+b"\n"

def baseline_log_for_inventory(side,inv,ident):
    e=next(x for x in inv["changedSourceEvidence"] if x["id"]==ident)
    return baseline_log(side,ident,[c for c in inv["cases"] if c["entry"]==e["entry"]],e["outcomes"])

def swapped_baseline_red_key(raw):
    rows=[v.decode(x) for x in raw.splitlines()];failed=next(x for x in rows if x["event"]=="actual-case-terminal" and x["outcome"]=="fail");other=next(x for x in rows if x["event"]=="actual-case-terminal" and x["outcome"]=="pass")
    failed["outcome"]="pass";other["outcome"]="fail"
    return b"\n".join(v.canonical(x) for x in rows)+b"\n"

def fabricated_changed_fixture(m,manifest_sha):
    """Synthetic values ONLY, never a real method inventory or terminal."""
    by=v.validate_manifest(m);full_policy=v.load_transition_policy();policy={r["path"]:r for r in full_policy["paths"]};support={r["path"]:r for r in full_policy["currentSupportAdditions"]};oc=[];nc=[];pairs=[];adds=[]
    def make(p,pin,site,names):
        return {"entry":p,"entrySha256":pin,"declared":p,"declaredSha256":pin,"identity":{"names":names,"line":site["line"],"column":site["columnHint"],"ordinal":1}}
    for p,row in by.items():
        if row["kind"]=="node-command":continue
        if p in support:
            # Fabricate only the reviewed static literal sites for this
            # synthetic verifier canary; actual Node registration still HOLD.
            for site in support[p]["staticLiteralSourceSites"]:
                c={"entry":p,"entrySha256":row["currentSha256"],"declared":p,"declaredSha256":row["currentSha256"],
                   "identity":{"names":[site["literalName"]],"line":site["sourceRegistrationLineHint"],"column":site["columnHint"],"ordinal":1}}
                nc.append(c)
            continue
        if p not in policy:
            c=case(p,sha=row["currentSha256"]);nc.append(c)
            if row["legacySha256"] is not None:oc.append(c)
            continue
        pol=policy[p];new_cases=[]
        for z in pol["mapped"]:
            a,b=z["old"],z["current"]
            if a["callee"]=="t.test":
                # Explicit fabricated one child per static site, not an actual
                # claim about how many children qualified execution discovers.
                names=[[a["parentTopNames"][0],a["literalName"] or "inert-dynamic-"+str(a["line"])]]
            else:names=[[x] for x in a["topNames"]]
            for names_path in names:
                x=make(p,pol["oldSHA256"],a,names_path);y=make(p,pol["newSHA256"],b,names_path);oc.append(x);new_cases.append(y)
                pairs.append({"oldKey":v.case_key(x),"currentKey":v.case_key(y),"disposition":"archive-original" if len(names_path)==1 and names_path[0] in pol["historicalNames"] else "current"})
            if a["callee"]=="test":
                for name in b["topNames"]:
                    if name not in a["topNames"]:
                        y=make(p,pol["newSHA256"],b,[name]);new_cases.append(y);adds.append(v.case_key(y))
        for b in pol["addedSites"]:
            for name in b["topNames"]:
                y=make(p,pol["newSHA256"],b,[name]);new_cases.append(y);adds.append(v.case_key(y))
        nc.extend(sorted(new_cases,key=lambda x:x["identity"]["line"]))
    old=inventory(m,"legacy",oc,manifest_sha);now=inventory(m,"candidate",nc,manifest_sha);addset=set(adds);adds=[v.case_key(x) for x in nc if v.case_key(x) in addset]
    for side,obj in (("legacy",old),("candidate",now)):
        for r in policy.values():
            p=r["path"];results=[];row_cases=[c for c in obj["cases"] if c["entry"]==p]
            for c in row_cases:
                status="fail" if side=="candidate" and p==v.STYX_CHANGED and c["identity"]["names"]==[v.STYX_OLD_FOUR_WAY] else "pass"
                results.append(outcome(c,"current",status))
            obj["changedSourceEvidence"].append({"id":r["id"],"entry":p,"entrySha256":r["oldSHA256" if side=="legacy" else "newSHA256"],
                "rawLogSha256":v.sha(baseline_log(side,r["id"],row_cases,results)),"outcomes":results})
    hist={x["currentKey"] for x in pairs if x["disposition"]=="archive-original"};kinds=[]
    for c in nc:
        if v.case_key(c) in hist:kinds.append(None);continue
        options=v.required_contexts(c,by[c["entry"]]["loaderHint"])
        kinds.append(next(x for x in ("current-app","current-support-tooling","current-git-history","archived-native","archived-paired-git","archived-paired-comparator","mixed-comparator") if x in options))
    plan,receipts,seal=plan_and_results(m,old,now,kinds,manifest_sha=manifest_sha,transitions=pairs,additions=adds)
    return m,old,now,plan,receipts,seal

def changed_fixture():
    exact=v.decode(Path(__file__).with_name("entrypoints.json").read_bytes());rows=[r for r in exact["rows"] if r["path"] in v.CHANGED_ENTRIES];m=make_manifest([entry(A,"current-app"),*rows]);m.update(legacy=v.TRANSITION_LEGACY,candidate=v.TRANSITION_CURRENT,archive=v.TRANSITION_ARCHIVE)
    return fabricated_changed_fixture(m,H)

def split_styx_group_inert(f,archive):
    """Coherent synthetic split: no missing key or receipt, only wrong group."""
    m,old,now,p,r,s=deepcopy(f);oi={v.case_key(c):c for c in old["cases"]};ni={v.case_key(c):c for c in now["cases"]};hist={x["currentKey"] for x in p["transitions"] if x["disposition"]=="archive-original"};holds=set(p["holds"])
    if archive:
        c=next(x for x in p["contexts"] if x["archiveAssigned"]);field="archiveAssigned";out_field="archiveOutcomes";idx=oi
    else:
        c=next(x for x in p["contexts"] if x["kind"]=="mixed-comparator");field="assigned";out_field="outcomes";idx=ni
    selected=next(k for k in c[field] if idx[k]["entry"]==v.STYX_CHANGED);first=r[c["id"]];second_id=c["kind"]+"-02";assert second_id not in r
    second={"id":second_id,"kind":c["kind"],"inventorySha256":c["inventorySha256"],"assigned":[],"excluded":[],"heldExcluded":[],"historicalExcluded":[],"archiveAssigned":[],"archiveExcluded":[],"commands":[]}
    second[field]=[selected];c[field].remove(selected);p["contexts"].append(second)
    second_receipt=deepcopy(first);second_receipt.update(contextId=second_id,outcomes=[],archiveOutcomes=[],commandOutcomes=[])
    moved=next(x for x in first[out_field] if x["key"]==selected);first[out_field].remove(moved);second_receipt[out_field]=[moved];r[second_id]=second_receipt
    for ctx,rec in ((c,first),(second,second_receipt)):
        owners={ni[k]["entry"] for k in ctx["assigned"]};siblings=[k for k,x in ni.items() if x["entry"] in owners and x["entry"].endswith(".cjs") and k not in ctx["assigned"]]
        aowners={oi[k]["entry"] for k in ctx["archiveAssigned"]}
        ctx.update(excluded=[k for k in siblings if k not in holds and k not in hist],heldExcluded=[k for k in siblings if k in holds],historicalExcluded=[k for k in siblings if k in hist],archiveExcluded=[k for k,x in oi.items() if x["entry"] in aowners and k not in ctx["archiveAssigned"]])
        for k in ("excluded","heldExcluded","historicalExcluded","archiveExcluded"):rec[k]=ctx[k]
    s["planSha256"]=v.digest(p)
    for key,rec in r.items():rec["planSha256"]=s["planSha256"];s["contexts"][key]={"receiptSha256":v.digest(rec),"rawLogSha256":rec["rawLogSha256"]}
    return m,old,now,p,r,s

class TestReceiptVerifier(unittest.TestCase):
    def invalid(self, mutator):
        f=tuple(deepcopy(x) for x in fixture());mutator(*f)
        with self.assertRaises((v.InvalidReceipt,ValueError,TypeError,KeyError)):v.verify_structure(*f)

    def test_exact_disjoint_occurrences_and_exclusions_never_count_as_normal_gate(self):
        result=v.verify_structure(*fixture())
        self.assertEqual(result,{"status":"STRUCTURE_COMPLETE_NOT_NORMAL_GATE","legacyCases":6,"candidateCases":7,
            "contexts":4,"passed":7,"failed":0,"held":0,"legacyCommands":0,"candidateCommands":0,"commandsPassed":0,"commandsFailed":0,
            "commandsHeld":0,"currentHistoricalMapped":0,"archiveRequired":0,"archivePassed":0,"archiveFailed":0,"baselineFailed":0,"knownHistoricalDiagnosticRed":0,
            "normalGateAuthorized":False,"releaseAuthorized":False})
        m,old,now,plan,receipts,seal=fixture()
        self.assertEqual(len(set(v.case_key(x) for x in now["cases"])),7)

    def test_legacy_or_candidate_module_or_occurrence_cannot_disappear_or_change(self):
        for fn in (
          lambda m,o,n,p,r,s:o["cases"].pop(1), # baseline still has same file, one actual occurrence missing
          lambda m,o,n,p,r,s:n["cases"].pop(1),
          lambda m,o,n,p,r,s:n["cases"].pop(), # appended entry point gone
          lambda m,o,n,p,r,s:n["cases"].append(deepcopy(n["cases"][0])),
          lambda m,o,n,p,r,s:n["cases"][1]["identity"].update(ordinal=3),
          lambda m,o,n,p,r,s:n["cases"][3].update(entrySha256=K),
          lambda m,o,n,p,r,s:n["cases"][2].update(declared="scripts/foreign.py"),
          lambda m,o,n,p,r,s:n["cases"][4]["identity"].update(line=2),
          lambda m,o,n,p,r,s:n["cases"][5]["identity"].update(names=["foreign"]),
          lambda m,o,n,p,r,s:m["rows"].append(deepcopy(m["rows"][0])),
          lambda m,o,n,p,r,s:m["rows"].pop(),
          lambda m,o,n,p,r,s:n["toolchain"].update(pythonVersion="3.12.1"),
          lambda m,o,n,p,r,s:n["source"].update(appGeneration=K)):
            self.invalid(fn)

    def test_duplicate_unknown_unassigned_and_wrong_context_evidence_denied(self):
        for fn in (
          lambda m,o,n,p,r,s:p["contexts"][0]["assigned"].append(p["contexts"][0]["assigned"][0]),
          lambda m,o,n,p,r,s:p["contexts"][1]["assigned"].append(p["contexts"][0]["assigned"][0]),
          lambda m,o,n,p,r,s:p["contexts"][0]["assigned"].pop(),
          lambda m,o,n,p,r,s:p["contexts"][0]["assigned"].reverse(),
          lambda m,o,n,p,r,s:p["contexts"][0]["assigned"].append("f"*64),
          lambda m,o,n,p,r,s:p["holds"].append(p["contexts"][0]["assigned"][0]),
          lambda m,o,n,p,r,s:p["contexts"][0]["excluded"].append(p["contexts"][0]["assigned"][0]),
          lambda m,o,n,p,r,s:p["contexts"][0]["excluded"].append(p["contexts"][1]["assigned"][0]),
          lambda m,o,n,p,r,s:p["contexts"][0]["excluded"].clear(),
          lambda m,o,n,p,r,s:p["contexts"][0]["heldExcluded"].append(p["contexts"][2]["assigned"][0]),
          lambda m,o,n,p,r,s:r["archived-native-01"].update(layout={"app":"none","native":"archive","git":"none"}),
          lambda m,o,n,p,r,s:m["rows"][0].update(loaderHint="archived-native"),
          lambda m,o,n,p,r,s:next(x for x in m["rows"] if x["path"]==B).update(archiveSha256=K),
          lambda m,o,n,p,r,s:r.pop("archived-native-01"),
          lambda m,o,n,p,r,s:r["current-app-01"]["outcomes"].pop(),
          lambda m,o,n,p,r,s:r["current-app-01"]["outcomes"].reverse(),
          lambda m,o,n,p,r,s:r["current-app-01"]["outcomes"].append(deepcopy(r["current-app-01"]["outcomes"][0])),
          lambda m,o,n,p,r,s:r["current-app-01"]["outcomes"][0].update(key="f"*64),
          lambda m,o,n,p,r,s:r["current-app-01"]["outcomes"][0].update(started=0),
          lambda m,o,n,p,r,s:r["current-app-01"]["outcomes"][0].update(finished=2),
          lambda m,o,n,p,r,s:r["archived-native-01"]["outcomes"][0].update(sourceOrigin="current"),
          lambda m,o,n,p,r,s:r["current-app-01"]["outcomes"][0].update(declaredSha256=K),
          lambda m,o,n,p,r,s:r["current-app-01"].update(afterInventorySha256=K),
          lambda m,o,n,p,r,s:r["current-app-01"]["candidateSource"].update(tree="f"*40),
          lambda m,o,n,p,r,s:r["current-app-01"].update(layout={"app":"current","native":"archive","git":"none"}),
          lambda m,o,n,p,r,s:r["current-app-01"].update(unattributedEvents=1),
          lambda m,o,n,p,r,s:r["current-app-01"].update(excluded=[]),
          lambda m,o,n,p,r,s:r["current-app-01"].update(rawLogSha256=J),
          lambda m,o,n,p,r,s:r.update({"extra":r["current-app-01"]})):
            self.invalid(fn)

    def test_skip_expected_failure_subtest_fail_are_never_pass(self):
        for terminal in ("fail","error","skip","expected-failure","unexpected-success","cancelled"):
            f=deepcopy(fixture());f[4]["current-app-01"]["outcomes"][0]["outcome"]=terminal
            result=v.verify_structure(*f);self.assertEqual((result["status"],result["failed"],result["passed"]),("RED_EXECUTION",1,6))
            self.assertFalse(result["normalGateAuthorized"])
        f=deepcopy(fixture());f[4]["current-app-01"]["outcomes"][0]["subtestFailures"]=1
        self.assertEqual(v.verify_structure(*f)["failed"],1)

    def test_explicit_hold_never_appears_as_completed_or_authorized(self):
        m,o,n,p,r,s=fixture();last=n["cases"][-1]
        p,r,s=plan_and_results(m,o,n,["current-app"]*3+["archived-native","current-app","mixed-comparator",None],
             excluded={"current-app":[v.case_key(n["cases"][-2])],"mixed-comparator":[v.case_key(n["cases"][-3])]},holds=[v.case_key(last)])
        result=v.verify_structure(m,o,n,p,r,s)
        self.assertEqual((result["status"],result["held"],result["passed"]),("HOLD_UNCLASSIFIED_CASES",1,6))
        self.assertFalse(result["releaseAuthorized"])

    def test_held_node_sibling_is_explicit_not_a_pass_or_assigned_exclusion(self):
        m,o,n,p,r,s=fixture();held=v.case_key(n["cases"][-2])
        p,r,s=plan_and_results(m,o,n,["current-app"]*3+["archived-native","current-app",None,"current-support-tooling"],holds=[held])
        current=next(c for c in p["contexts"] if c["kind"]=="current-app")
        self.assertEqual(current["heldExcluded"],[held]);self.assertEqual(current["excluded"],[])
        result=v.verify_structure(m,o,n,p,r,s)
        self.assertEqual((result["status"],result["held"],result["passed"]),("HOLD_UNCLASSIFIED_CASES",1,6))
        for mode in ("omit","mislabel"):
            q=deepcopy(p);c=next(c for c in q["contexts"] if c["kind"]=="current-app");c["heldExcluded"]=[]
            if mode=="mislabel":c["excluded"]=[held]
            with self.assertRaises(v.InvalidReceipt):v.verify_structure(m,o,n,q,r,s)
        bad=deepcopy(r);bad["current-app-01"]["heldExcluded"]=[]
        with self.assertRaises(v.InvalidReceipt):v.verify_structure(m,o,n,p,bad,s)

    def test_known_source_split_must_not_earn_wrong_context_credit(self):
        for path,method,hint,expected in (
          ("pilotsuite/tests/test_maintenance.py","fixture.UpdateViewTests.test_store_observation_code_is_byte_identical_for_native_and_app","mixed-comparator","archived-paired-comparator"),
          ("pilotsuite/tests/test_maintenance.py","fixture.UpdateViewTests.test_history_is_three_bundled_versions_not_installed_history","mixed-comparator","current-app"),
          ("pilotsuite/tests/test_brain_anatomical_assets.py","fixture.AnatomicalAssetTests.test_app_owned_panel_asset_identity","mixed-comparator","current-app"),
          ("pilotsuite/tests/test_native_hermes_direct.py","fixture.AppMigrationGate.test_old_key_absence_is_distinct_from_valid_catalogue","mixed-comparator","current-app"),
          ("pilotsuite/tests/test_release_preflight.py","fixture.Test.test_ci_push_same_version_cannot_use_stale_receipt","hold-workflow-context-split","archived-paired-comparator"),
          ("pilotsuite/tests/test_native_app_openapi_bundle.py","fixture.Test.test_exact_canonical_router_bundle_is_inert","mixed-comparator","archived-paired-comparator")):
            self.assertEqual(v.required_contexts(case(path,label=method),hint),{expected})
        c=case("scripts/test_brain_active_marker_layout_runtime.test.cjs")
        c["identity"]["names"]=["portable authored mode uses only pinned installed CI WebKit and never a private executable or module override"]
        self.assertEqual(v.required_contexts(c,"current-support-tooling"),{"archived-paired-comparator"})

    def test_json_duplicate_keys_and_invalid_values(self):
        for b in (b'{"x":1,"x":2}',b'{"x":NaN}',b'{"x":Infinity}'):
            with self.assertRaises(v.InvalidReceipt):v.decode(b)

    def test_exact_entrypoint_manifest_is_536_plus_append_only_542(self):
        raw=Path(__file__).with_name("entrypoints.json").read_bytes()
        self.assertEqual(v.sha(raw),v.MANIFEST_SHA);m=v.decode(raw);paths=v.validate_manifest(m)
        self.assertEqual((len(paths),sum(x["legacySha256"] is not None for x in paths.values())),(542,536))
        self.assertEqual({kind:sum(x["kind"]==kind for x in paths.values()) for kind in ("python-unittest","node-test","node-command")},
                         {"python-unittest":337,"node-test":201,"node-command":4})
        self.assertEqual(set(v.command_catalog(paths)),set(v.COMMANDS))
        self.assertEqual((m["legacyRosterSHA256"],m["candidateRosterSHA256"]),(v.LEGACY_PATH_SHA,v.CURRENT_PATH_SHA))
        self.assertEqual({x["path"] for x in m["rows"] if x["legacySha256"] is None},set(v.APPENDED_SUPPORT)|{"scripts/test_app_direct_afterrun_fixture_helpers.test.cjs"})
        self.assertEqual({x["path"] for x in m["rows"] if x["archiveSha256"]!=x["currentSha256"]},
                         set(v.CHANGED_ENTRIES)|set(v.APPENDED_SUPPORT)|{"scripts/test_app_direct_afterrun_fixture_helpers.test.cjs","scripts/test_current_temperature_module.test.cjs"})
        self.assertEqual({x["path"] for x in m["rows"] if x["legacySha256"] is not None and x["legacySha256"]!=x["currentSha256"]},set(v.CHANGED_ENTRIES))

    def test_exact_reviewed_house_support_only_rebind_preserves_all_registered_rows(self):
        m=v.decode(Path(__file__).with_name("entrypoints.json").read_bytes());p=v.load_transition_policy()
        self.assertEqual(v.digest(m["rows"]),v.CURRENT_ROWS_SHA)
        prior_public=deepcopy(m["rows"]);next(row for row in prior_public if row["path"]=="scripts/test_app_direct_afterrun_fixture_helpers.test.cjs")["currentSha256"]="5cdcd75eb89c9a58a57b3f836c5ed09b4b73b8dc3261341e0e25042054c81436"
        self.assertEqual(v.digest(prior_public),v.PRIOR_CURRENT_ROWS_SHA)
        pre_label=deepcopy(prior_public);next(row for row in pre_label if row["path"]==v.TEMPERATURE_CHANGED)["currentSha256"]="2e456170bcb6ec7798ad6d54ace933475d91c2e4d0873b45f4a84f7b32852c71"
        self.assertEqual(v.digest(pre_label),"76640f266ff5b84eb01cf30ecb171061f6f13404245f2f3ad25534b72ef8b501")
        pre_mobile=deepcopy(pre_label);next(row for row in pre_mobile if row["path"]=="scripts/test_app_direct_house_order_fixture_source.test.cjs")["currentSha256"]="735b3ef967417acc0923c88df5156a381db9cf619bb9b4db313ec20d9d853b72"
        self.assertEqual(v.digest(pre_mobile),"5206b3ecb302271f78797d64d91d013e6317a4ea1a747e089fe5c1e94bac9a1c")
        prior=deepcopy([row for row in pre_mobile if row["path"] not in v.HUE_APPENDED_SUPPORT]);tr=next(x for x in prior if x["path"]==v.TEMPERATURE_CHANGED);tr["currentSha256"]="5a71bec198c1f74e56064ab33231dd04adee0eae671a9a8138149f61ee2fb4a5"
        self.assertEqual(v.digest(prior),"c935e260ec3d4c9ae509c2bf41c7af0edbe5659adfbadc5c3464e4826d728488");tr["currentSha256"]=tr["legacySha256"]
        self.assertEqual(v.digest(prior),"d033fe47715410674dc98ea9443920b149081776077123db567eb1735cdd6845")
        self.assertEqual(m["candidate"],v.TRANSITION_CURRENT);self.assertEqual(p["priorAppendOnlyCandidate"],v.PRIOR_APPEND_CANDIDATE)
        self.assertEqual(p["currentPublicEquivalentSameTree"],v.CURRENT_PUBLIC_EQUIVALENT);self.assertEqual(p["priorAppendOnlyPublicEquivalentSameTree"],v.PRIOR_APPEND_PUBLIC_EQUIVALENT)
        self.assertEqual(p["currentSupportRebindSourceMapSHA256"],v.SUPPORT_REBIND_SOURCE_MAP_SHA)
        previous=deepcopy(m);previous["candidate"]=v.PRIOR_APPEND_CANDIDATE
        with self.assertRaises(v.InvalidReceipt):v.validate_manifest(previous)
        h="scripts/test_app_direct_house_order_fixture_source.py";s="scripts/test_app_direct_styx_fixture_source.py";c="scripts/app_direct_core_fixture.py"
        hnode=v.current_support_details("scripts/test_app_direct_house_order_fixture_source.test.cjs")["currentSupportSourcePins"]
        snode=v.current_support_details("scripts/test_app_direct_styx_fixture_source.test.cjs")["currentSupportSourcePins"]
        pin="f634f941a5f556ddbeb047527939d138a1fcc39659bc404fcc0cab1f575f9e56"
        self.assertEqual((hnode[c],snode[c]),(pin,pin));self.assertEqual(hnode[h],"ed395b3b0907f4e8ebb3b0e9e4a303c566afba00bd6a877a4ff6ff7dd6f630f0")
        self.assertEqual(hnode[s],snode[s]);self.assertNotIn(h,snode)
        standalone={x["path"]:x for x in p["standalonePythonSupport"]}
        self.assertEqual(standalone[h]["sha256"],hnode[h]);self.assertEqual(standalone[s]["sha256"],snode[s]);self.assertEqual(len(standalone[s]["staticMethodHints"]),3)
        self.assertEqual([x["lineHint"] for x in standalone[h]["staticMethodHints"]],[54,64,69,73]);self.assertEqual(standalone[h]["staticMethodHints"][1]["name"],"test_wrong_device_owner_subentry_or_composite_is_not_admitted")
        self.assertTrue(all(not standalone[k]["countedInRegisteredNodeOrPythonRoster"] and standalone[k]["emitReceiptDoesNotRunStandaloneMethods"] for k in (h,s)))

    def test_exact_fifth_temperature_transition_current_only_and_coherent_added_column_denied(self):
        m,o,n,p,r,s=changed_fixture();temp=v.TEMPERATURE_CHANGED
        old=[c for c in o["cases"] if c["entry"]==temp];now=[c for c in n["cases"] if c["entry"]==temp]
        self.assertEqual(len(v.CHANGED_ENTRIES),5);self.assertEqual([x["identity"]["line"] for x in old],[10,22,26,34]);self.assertEqual([x["identity"]["line"] for x in now],[10,22,26,34,54,89,125])
        self.assertTrue(all(v.required_contexts(c,"current-app")=={"current-app"} for c in now));self.assertEqual([x["disposition"] for x in p["transitions"] if x["oldKey"] in {v.case_key(c) for c in old}],["current"]*4)
        self.assertEqual(len([k for k in p["transitionAdditions"] if k in {v.case_key(c) for c in now}]),3)
        self.assertEqual(v.verify_structure(m,o,n,p,r,s)["status"],"STRUCTURE_COMPLETE_NOT_NORMAL_GATE")
        previous=deepcopy(m);previous["candidate"]=v.PRIOR_HOUSE_SUPPORT_CANDIDATE
        with self.assertRaises(v.InvalidReceipt):v.validate_manifest(previous)
        with self.assertRaises(v.InvalidReceipt):v.temperature_support_details("archive")
        a=deepcopy(n);selected=next(c for c in a["cases"] if c["entry"]==temp and c["identity"]["line"]==89);oldkey=v.case_key(selected);selected["identity"]["column"]=2;newkey=v.case_key(selected)
        ev=next(x for x in a["changedSourceEvidence"] if x["id"]=="temperature");next(x for x in ev["outcomes"] if x["key"]==oldkey)["key"]=newkey;ev["rawLogSha256"]=v.sha(baseline_log_for_inventory("candidate",a,"temperature"))
        previous_context={k:x["kind"] for x in p["contexts"] for k in x["assigned"]};previous_context[newkey]=previous_context[oldkey]
        rebuilt=plan_and_results(m,o,a,[previous_context.get(v.case_key(c)) for c in a["cases"]],transitions=p["transitions"],additions=[newkey if k==oldkey else k for k in p["transitionAdditions"]])
        with self.assertRaises(v.InvalidReceipt):v.verify_structure(m,o,a,*rebuilt)
        missing=deepcopy(s);missing["changedBaselineLogs"]["candidate"].pop("temperature")
        with self.assertRaises(v.InvalidReceipt):v.verify_structure(m,o,n,p,r,missing)

    def test_exact_hue_append_two_current_support_owners_and_separate_standalone_guard(self):
        m=v.decode(Path(__file__).with_name("entrypoints.json").read_bytes());p=v.load_transition_policy();rows=v.validate_manifest(m)
        self.assertEqual(p["priorTemperatureCandidate"],v.PRIOR_TEMPERATURE_CANDIDATE);self.assertEqual(p["currentHueAppendOnlySourceMapSHA256"],v.HUE_APPEND_SOURCE_MAP_SHA)
        previous=deepcopy(m);previous["candidate"]=v.PRIOR_TEMPERATURE_CANDIDATE
        with self.assertRaises(v.InvalidReceipt):v.validate_manifest(previous)
        self.assertEqual(len(v.HUE_APPENDED_SUPPORT),2)
        for path,pin in v.HUE_APPENDED_SUPPORT.items():
            self.assertEqual((rows[path]["currentSha256"],rows[path]["legacySha256"],rows[path]["archiveSha256"]),(pin,None,None))
            support=next(row for row in p["currentSupportAdditions"] if row["path"]==path);self.assertEqual(len(support["staticLiteralSourceSites"]),5)
            self.assertEqual(v.current_support_details(path)["requiredToolchains"],["node"])
            for change in ({"archiveSha256":pin},{"legacySha256":pin},{"loaderHint":"current-app"}):
                bad=deepcopy(m);next(row for row in bad["rows"] if row["path"]==path).update(change)
                with self.assertRaises(v.InvalidReceipt):v.validate_manifest(bad)
        guard="scripts/test_app_direct_hue_device_entry_source.py";self.assertNotIn(guard,rows)
        stand=next(row for row in p["standalonePythonSupport"] if row["path"]==guard)
        self.assertFalse(stand["countedInRegisteredNodeOrPythonRoster"]);self.assertFalse(stand["invokedByRegisteredNodeOwner"]);self.assertIsNone(stand["emitReceiptMode"])
        self.assertEqual([x["lineHint"] for x in stand["staticMethodHints"]],[34,37,54,60,111]);self.assertEqual(stand["sha256"],"0cf4e8d4795bb1e1d623ef55d61fce53a71b234787d7ebf655cc6180c012adc7");self.assertEqual(stand["supportSourcePins"],{"scripts/app_direct_core_fixture.py":"f634f941a5f556ddbeb047527939d138a1fcc39659bc404fcc0cab1f575f9e56","scripts/app_direct_hue_scene_fixture.py":"fe8a51f787b8fa5a961c91dac85abcc7cbe0c8423f9e7b6f5a17ebf97b2ef87e"})
        with self.assertRaises(v.InvalidReceipt):v.current_support_details(guard)

    def test_exact_mobile_rebind_current_only_house_owner_and_same_protected_five_sources(self):
        m=v.decode(Path(__file__).with_name("entrypoints.json").read_bytes());p=v.load_transition_policy();rows=v.validate_manifest(m);house="scripts/test_app_direct_house_order_fixture_source.test.cjs";driver="scripts/test_app_direct_stock_cockpit_browser.cjs"
        self.assertEqual(p["priorHueCandidate"],v.PRIOR_HUE_CANDIDATE);self.assertEqual(p["currentMobileRebindSourceMapSHA256"],v.MOBILE_REBIND_SOURCE_MAP_SHA)
        self.assertEqual((rows[house]["legacySha256"],rows[house]["archiveSha256"],rows[house]["currentSha256"]),(None,None,"d6d29263a8a6ecc7600a0c53d21292b21890ce9a65ee78b12bd1e8fe4436684f"))
        self.assertNotIn(house,v.CHANGED_ENTRIES);self.assertEqual(len(v.CHANGED_ENTRIES),5);self.assertEqual(len(rows),542)
        selected=next(row for row in p["currentSupportAdditions"] if row["path"]==house);self.assertEqual([x["sourceRegistrationLineHint"] for x in selected["staticLiteralSourceSites"]],[12,20,67,73,81]);self.assertTrue(all(x["columnHint"]==1 for x in selected["staticLiteralSourceSites"]))
        new_driver="1f98c86a769aeca690eebbc559945e0988721f7527d633cfce88b01dc43f88fb"
        self.assertEqual({row["path"] for row in p["currentSupportAdditions"] if driver in row["supportSourcePins"]},{house,"scripts/test_app_direct_styx_fixture_source.test.cjs","scripts/test_current_product_fixture_pins.test.cjs","scripts/test_app_direct_hue_composed_source.test.cjs","scripts/test_app_direct_afterrun_fixture_helpers.test.cjs"})
        self.assertTrue(all(row["supportSourcePins"][driver]==new_driver for row in p["currentSupportAdditions"] if driver in row["supportSourcePins"]));self.assertEqual(v.temperature_support_details("candidate")["currentSupportSourcePins"][driver],new_driver)
        self.assertEqual(v.temperature_support_details("legacy")["currentSupportSourcePins"][driver],"33fa9aaee3cb0509b91f64b02ed277853d12cc7b18146db3f39cc3d11b85dceb")
        previous=deepcopy(m);previous["candidate"]=v.PRIOR_HUE_CANDIDATE
        with self.assertRaises(v.InvalidReceipt):v.validate_manifest(previous)
        stale=deepcopy(m);next(row for row in stale["rows"] if row["path"]==house)["currentSha256"]="735b3ef967417acc0923c88df5156a381db9cf619bb9b4db313ec20d9d853b72"
        with self.assertRaises(v.InvalidReceipt):v.validate_manifest(stale)

    def test_exact_hue_telemetry_dependencies_only_and_separate_standalone_source_quality(self):
        m=v.decode(Path(__file__).with_name("entrypoints.json").read_bytes());p=v.load_transition_policy();rows=v.validate_manifest(m);driver="scripts/test_app_direct_stock_cockpit_browser.cjs"
        self.assertEqual(p["priorMobileCandidate"],v.PRIOR_MOBILE_CANDIDATE);self.assertEqual(m["candidate"],v.TRANSITION_CURRENT);self.assertEqual(p["currentPublicEquivalentSameTree"],v.CURRENT_PUBLIC_EQUIVALENT)
        self.assertEqual(v.digest(m["rows"]),v.CURRENT_ROWS_SHA);self.assertEqual(len(rows),542);self.assertEqual(sum(r["legacySha256"] is not None for r in rows.values()),536);self.assertEqual(len(v.CHANGED_ENTRIES),5)
        expected="1f98c86a769aeca690eebbc559945e0988721f7527d633cfce88b01dc43f88fb"
        self.assertEqual({row["path"]:row["supportSourcePins"][driver] for row in p["currentSupportAdditions"] if driver in row["supportSourcePins"]},{owner:expected for owner in ("scripts/test_app_direct_house_order_fixture_source.test.cjs","scripts/test_app_direct_styx_fixture_source.test.cjs","scripts/test_current_product_fixture_pins.test.cjs","scripts/test_app_direct_hue_composed_source.test.cjs","scripts/test_app_direct_afterrun_fixture_helpers.test.cjs")})
        self.assertEqual(p["temperatureSourceDependencies"]["candidate"][driver],expected);self.assertEqual(p["temperatureSourceDependencies"]["legacy"][driver],"33fa9aaee3cb0509b91f64b02ed277853d12cc7b18146db3f39cc3d11b85dceb");self.assertEqual(p["temperatureSourceDependencies"]["archive"][driver],"76376a7af410837ce251178b3d0f08e9a1bb9b87de213528f7262778cab96296")
        s=p["standaloneNodeSupportSourceProposal"];self.assertEqual(v.digest(s),v.CURRENT_STANDALONE_HUE_TELEMETRY_SOURCE_SHA);self.assertEqual((s["expectedMethodsBefore"],s["expectedMethods"],len(s["staticLiteralSourceSites"])),(21,26,26));self.assertFalse(s["registeredEntry"]);self.assertFalse(s["artifactDelivery"]);self.assertTrue(s["sourceOnly"]);self.assertTrue(s["syntheticOnly"])
        prior_label=p["priorLabelStandaloneNodeSupportSourceProposal"];self.assertEqual(v.digest(prior_label),v.PRIOR_LABEL_STANDALONE_HUE_TELEMETRY_SOURCE_SHA);self.assertEqual((prior_label["expectedMethodsBefore"],prior_label["expectedMethods"],len(prior_label["staticLiteralSourceSites"])),(18,21,21))
        names=[x["literalName"] for x in prior_label["staticLiteralSourceSites"]];self.assertEqual([x["literalName"] for x in s["staticLiteralSourceSites"] if x["literalName"] in names],names)
        prior_stand=deepcopy(prior_label);prior_stand["supportSourcePins"][driver]="1f8342946d63682f42fd243698bba1a8d4288f9b5a60a07159b3d9d431e17b57"
        self.assertEqual(v.digest(prior_stand),v.STANDALONE_HUE_TELEMETRY_SOURCE_SHA);self.assertEqual(p["priorStandaloneHueTelemetrySourceProposalSHA256"],v.STANDALONE_HUE_TELEMETRY_SOURCE_SHA)
        self.assertEqual(p["priorHueTelemetryCandidate"],v.PRIOR_HUE_TELEMETRY_CANDIDATE);self.assertEqual(p["currentLabelBranchRebindSourceMapSHA256"],v.LABEL_BRANCH_REBIND_SOURCE_MAP_SHA);self.assertEqual(s["supportSourcePins"][driver],expected)
        self.assertNotIn("scripts/test_direct_fixture_failure_receipt.cjs",rows)
        with self.assertRaises(v.InvalidReceipt):v.current_support_details("scripts/test_direct_fixture_failure_receipt.cjs")
        previous=deepcopy(m);previous["candidate"]=v.PRIOR_MOBILE_CANDIDATE
        with self.assertRaises(v.InvalidReceipt):v.validate_manifest(previous)
        fake=deepcopy(m);fake["rows"].append(entry("scripts/test_direct_fixture_failure_receipt.cjs","current-app"))
        with self.assertRaises(v.InvalidReceipt):v.validate_manifest(fake)

    def test_exact_public_same_tree_keeps_private_provenance_and_rejects_resealed_identity_mismatches(self):
        from unittest.mock import patch
        m=v.decode(Path(__file__).with_name("entrypoints.json").read_bytes());p=v.load_transition_policy();rows=v.validate_manifest(m)
        self.assertEqual(m["candidate"],v.TRANSITION_CURRENT);self.assertEqual(p["current"],v.TRANSITION_CURRENT)
        self.assertEqual(p["current"]["commit"],"f37fa064569d70f5aecbf8b350542f663140503d")
        self.assertEqual(p["currentPrivateSource"],v.CURRENT_PRIVATE_SOURCE);self.assertEqual(v.CURRENT_PRIVATE_SOURCE["commit"],"c025bb4ca3d4a4b9ca90ebf077c1360739a0dcd1")
        self.assertEqual(v.TRANSITION_CURRENT["tree"],v.CURRENT_PRIVATE_SOURCE["tree"]);self.assertEqual(v.TRANSITION_CURRENT["appGeneration"],v.CURRENT_PRIVATE_SOURCE["appGeneration"])
        self.assertEqual(p["priorLabelPrivateSource"],v.PRIVATE_LABEL_SOURCE);self.assertEqual(p["priorLabelPublicSource"],v.PRIOR_LABEL_PUBLIC_SOURCE);self.assertEqual(p["priorLabelPublicSource"]["commit"],"39283b1c91ac43efecc995bc742719db787be5aa");self.assertEqual(v.PRIVATE_LABEL_SOURCE["tree"],v.PRIOR_LABEL_PUBLIC_SOURCE["tree"]);self.assertEqual(p["priorLabelPublicEquivalenceSourceMapSHA256"],v.PRIOR_LABEL_PUBLIC_EQUIVALENCE_SOURCE_MAP_SHA)
        self.assertEqual(p["currentPublicEquivalentSameTree"],v.CURRENT_PUBLIC_EQUIVALENT);self.assertEqual(p["currentPublicEquivalenceSourceMapSHA256"],v.PUBLIC_EQUIVALENCE_SOURCE_MAP_SHA)
        self.assertEqual((len(rows),sum(x["legacySha256"] is not None for x in rows.values()),len(v.CHANGED_ENTRIES)),(542,536,5));self.assertEqual(v.digest(m["rows"]),v.CURRENT_ROWS_SHA)
        # Private source was the prior proof, not a second executable current
        # candidate. A different public commit with the same tree is not an alias.
        for candidate in (v.PRIVATE_LABEL_SOURCE,v.CURRENT_PRIVATE_SOURCE,v.PRIOR_LABEL_PUBLIC_SOURCE,{**v.TRANSITION_CURRENT,"commit":"9"*40},{**v.TRANSITION_CURRENT,"tree":"8"*40},{**v.TRANSITION_CURRENT,"appGeneration":"7"*64}):
            bad=deepcopy(m);bad["candidate"]=candidate
            with self.assertRaises(v.InvalidReceipt):v.validate_manifest(bad)
        with self.assertRaises(v.InvalidReceipt):v.command_dependencies("house-window-badge",v.CURRENT_PRIVATE_SOURCE)
        with self.assertRaises(v.InvalidReceipt):v.command_dependencies("house-window-badge",v.PRIOR_LABEL_PUBLIC_SOURCE)
        # Coherently reseal raw transition policy bytes in each negative; no
        # stale-digest shortcut. The fixed public/private identity proof itself
        # must reject each false same-tree/provenance declaration.
        for field,value in (("currentPublicEquivalentSameTree",None),("currentPublicEquivalentSameTree","9"*40),("currentPrivateSource",v.TRANSITION_CURRENT),("currentPrivateSource",{**v.CURRENT_PRIVATE_SOURCE,"tree":"8"*40}),("currentPrivateSource",{**v.CURRENT_PRIVATE_SOURCE,"appGeneration":"7"*64}),("priorLabelPublicSource",v.TRANSITION_CURRENT),("priorLabelPrivateSource",v.CURRENT_PRIVATE_SOURCE),("priorLabelPublicEquivalenceSourceMapSHA256","6"*64),("currentCumulativeFixtureProjectionMapSHA256","6"*64),("currentRowsCanonicalSHA256","6"*64),("currentPublicEquivalenceSourceMapSHA256","6"*64),("current",v.PRIVATE_LABEL_SOURCE),("current",{**v.TRANSITION_CURRENT,"commit":"9"*40})):
            bad=deepcopy(p);bad[field]=value;raw=v.canonical(bad)+b"\n"
            with patch.object(v,"TRANSITION_POLICY_SHA",v.sha(raw)),patch.object(v,"safe_read",return_value=raw):
                with self.assertRaises(v.InvalidReceipt):v.load_transition_policy()
        for field in ("currentPrivateSource","currentPublicEquivalentSameTree","currentPublicEquivalenceSourceMapSHA256","priorLabelPublicSource","priorLabelPrivateSource","currentCumulativeFixtureProjectionMapSHA256"):
            bad=deepcopy(p);bad.pop(field);raw=v.canonical(bad)+b"\n"
            with patch.object(v,"TRANSITION_POLICY_SHA",v.sha(raw)),patch.object(v,"safe_read",return_value=raw):
                with self.assertRaises(v.InvalidReceipt):v.load_transition_policy()
        # The source rebind never gives actual method or terminal credit.
        m0,o,n,plan,receipts,seal=changed_fixture();self.assertEqual(m0["candidate"],v.TRANSITION_CURRENT)
        self.assertEqual(set(seal["changedBaselineLogs"]),{"legacy","candidate"});self.assertEqual(sum(len(x) for x in seal["changedBaselineLogs"].values()),10)
        result=v.verify_structure(m0,o,n,plan,receipts,seal)
        self.assertFalse(result["normalGateAuthorized"]);self.assertFalse(result["releaseAuthorized"])

    def test_exact_seventh_label_extension_denies_coherently_resealed_missing_or_wrong_site(self):
        m,o,n,p,r,s=changed_fixture();temp=v.TEMPERATURE_CHANGED
        expected=next(c for c in n["cases"] if c["entry"]==temp and c["identity"]["line"]==125)
        self.assertEqual(expected["identity"],{"names":["current label Original and Save navigate the one genuine closed Zonen-Editor branch before the unchanged stock Original"],"line":125,"column":1,"ordinal":1})
        original_key=v.case_key(expected);self.assertIn(original_key,p["transitionAdditions"])
        self.assertEqual(v.required_contexts(expected,"current-app"),{"current-app"})
        previous=deepcopy(m);previous["candidate"]=v.PRIOR_HUE_TELEMETRY_CANDIDATE
        with self.assertRaises(v.InvalidReceipt):v.validate_manifest(previous)
        prior=deepcopy(m);next(row for row in prior["rows"] if row["path"]==temp)["currentSha256"]="2e456170bcb6ec7798ad6d54ace933475d91c2e4d0873b45f4a84f7b32852c71"
        with self.assertRaises(v.InvalidReceipt):v.validate_manifest(prior)
        # Rebuild each synthetic candidate, baseline evidence, plan, receipt
        # and seal with internally consistent identities. No stale hash trick.
        for change in (None,{"column":2},{"line":124},{"names":["foreign label"]}):
            a=deepcopy(n);selected=next(c for c in a["cases"] if v.case_key(c)==original_key);ev=next(x for x in a["changedSourceEvidence"] if x["id"]=="temperature")
            previous_context={k:x["kind"] for x in p["contexts"] for k in x["assigned"]}
            if change is None:
                a["cases"].remove(selected);ev["outcomes"]=[x for x in ev["outcomes"] if x["key"]!=original_key];additions=[k for k in p["transitionAdditions"] if k!=original_key]
            else:
                selected["identity"].update(change);newkey=v.case_key(selected);next(x for x in ev["outcomes"] if x["key"]==original_key)["key"]=newkey;previous_context[newkey]=previous_context[original_key];additions=[newkey if k==original_key else k for k in p["transitionAdditions"]]
            ev["rawLogSha256"]=v.sha(baseline_log_for_inventory("candidate",a,"temperature"))
            rebuilt=plan_and_results(m,o,a,[previous_context.get(v.case_key(c)) for c in a["cases"]],transitions=p["transitions"],additions=additions)
            with self.assertRaises(v.InvalidReceipt):v.verify_structure(m,o,a,*rebuilt)

    def test_exact_six_current_support_owners_no_historical_or_helper_method_credit(self):
        exact=v.decode(Path(__file__).with_name("entrypoints.json").read_bytes());rows=[r for r in exact["rows"] if r["path"] in v.APPENDED_SUPPORT];m=make_manifest([entry(A,"current-app"),*rows]);m.update(legacy=v.TRANSITION_LEGACY,candidate=v.TRANSITION_CURRENT,archive=v.TRANSITION_ARCHIVE)
        # Fabricated structural inventory for support owners only; no actual
        # runtime count. Existing changed-policy fixture is not involved.
        a=case(A);old=inventory(m,"legacy",[a],H);cases=[a];support=v.load_transition_policy()["currentSupportAdditions"]
        for row in support:
            p=row["path"];pin=row["currentSha256"]
            for site in row["staticLiteralSourceSites"]:
                cases.append({"entry":p,"entrySha256":pin,"declared":p,"declaredSha256":pin,
                    "identity":{"names":[site["literalName"]],"line":site["sourceRegistrationLineHint"],"column":site["columnHint"],"ordinal":1}})
        now=inventory(m,"candidate",cases,H);kinds=["current-app"]+["current-support-tooling"]*(len(cases)-1);p,r,s=plan_and_results(m,old,now,kinds)
        self.assertEqual(v.verify_structure(m,old,now,p,r,s)["status"],"STRUCTURE_COMPLETE_NOT_NORMAL_GATE")
        self.assertEqual(sum(len(x["staticLiteralSourceSites"]) for x in support),31)
        self.assertEqual(len([x for x in cases if x["entry"] in v.APPENDED_SUPPORT]),31) # fabricated fixture only
        for row in support:
            self.assertTrue(row["supportSourcePins"]);self.assertEqual(v.current_support_details(row["path"])["currentSupportSourcePins"],row["supportSourcePins"])
        for change in (lambda q:q[0]["rows"].pop(),lambda q:next(x for x in q[0]["rows"] if x["path"] in v.APPENDED_SUPPORT).update(archiveSha256=H),
                       lambda q:next(x for x in q[0]["rows"] if x["path"] in v.APPENDED_SUPPORT).update(legacySha256=H),
                       lambda q:next(x for x in q[0]["rows"] if x["path"] in v.APPENDED_SUPPORT).update(loaderHint="mixed-comparator"),
                       lambda q:next(x for x in q[0]["rows"] if x["path"] in v.APPENDED_SUPPORT).update(currentSha256=J),
                       lambda q:q[2]["cases"].pop(),lambda q:q[2]["cases"][-1]["identity"].update(names=["fabricated foreign support method"]),
                       lambda q:q[2]["cases"][-1]["identity"].update(line=99999)):
            bad=deepcopy((m,old,now,p,r,s));change(bad)
            with self.assertRaises(v.InvalidReceipt):v.verify_structure(*bad)
        with self.assertRaises(v.InvalidReceipt):v.current_support_details("scripts/test_app_direct_styx_fixture_source.py")

    def test_afterrun_existing_current_only_owner_exact_nine_sites_and_dependency_scope(self):
        m=v.decode(Path(__file__).with_name("entrypoints.json").read_bytes());policy=v.load_transition_policy();rows=v.validate_manifest(m);owner="scripts/test_app_direct_afterrun_fixture_helpers.test.cjs";row=rows[owner]
        self.assertEqual((row["legacySha256"],row["archiveSha256"],row["currentSha256"],row["loaderHint"]),(None,None,"594940d05e480fad50804a3e97ec7e8a3f0a4956a1d478d4d5e657097a8ab134","current-support-tooling"));self.assertNotIn(owner,v.CHANGED_ENTRIES);self.assertEqual(len(v.APPENDED_SUPPORT),6)
        detail=next(x for x in policy["currentSupportAdditions"] if x["path"]==owner);self.assertEqual([x["sourceRegistrationLineHint"] for x in detail["staticLiteralSourceSites"]],[29,30,37,43,48,60,71,82,109]);self.assertTrue(all(x["columnHint"]==1 for x in detail["staticLiteralSourceSites"]));self.assertEqual(detail["requiredToolchains"],["node"])
        deps=v.current_support_details(owner)["currentSupportSourcePins"];self.assertEqual(len(deps),7);self.assertEqual(deps["pilotsuite/pilotsuite/web/stock-brain-rule-projection.js"],"6315a958047db3676a41e9907f0a51f457a1cde58cd6e586265da54473a2dbb1");self.assertEqual(deps["pilotsuite/pilotsuite/web/app-panel/afterrun-review-v1.js"],"87aff6fb454f46b59f26c2c0d646add29b95b70cfea506964741cb8ce46ebc26")
        stale=deepcopy(m);next(x for x in stale["rows"] if x["path"]==owner)["currentSha256"]="5cdcd75eb89c9a58a57b3f836c5ed09b4b73b8dc3261341e0e25042054c81436"
        with self.assertRaises(v.InvalidReceipt):v.validate_manifest(stale)
        m,old,now,plan,receipts,seal=fabricated_changed_fixture(m,v.MANIFEST_SHA);owned=[x for x in now["cases"] if x["entry"]==owner];self.assertEqual(len(owned),9);self.assertTrue(all(v.required_contexts(x,"current-support-tooling")=={"current-support-tooling"} for x in owned))
        self.assertEqual(len(seal["changedBaselineLogs"]["legacy"])+len(seal["changedBaselineLogs"]["candidate"]),10)
        self.assertFalse(v.verify_structure(m,old,now,plan,receipts,seal)["normalGateAuthorized"])
        for variant,altered in enumerate(([x for x in now["cases"] if x!=owned[-1]],deepcopy(now["cases"]),deepcopy(now["cases"]))):
            if variant:
                chosen=next(x for x in altered if v.case_key(x)==v.case_key(owned[-1]));chosen["identity"].update({"column":2} if variant==1 else {"names":["foreign inert Afterrun method"]})
            b=deepcopy(now);b["cases"]=altered
            with self.assertRaises(v.InvalidReceipt):v.validate_inventory(b,m,rows,v.MANIFEST_SHA,"candidate")
    def test_appended_support_exact_column_rejects_coherent_resealed_wrong_identity(self):
        exact=v.decode(Path(__file__).with_name("entrypoints.json").read_bytes());rows=[r for r in exact["rows"] if r["path"] in v.APPENDED_SUPPORT];m=make_manifest([entry(A,"current-app"),*rows]);m.update(legacy=v.TRANSITION_LEGACY,candidate=v.TRANSITION_CURRENT,archive=v.TRANSITION_ARCHIVE)
        # Fabricated structural inventory for support owners only; no actual
        # runtime count. Existing changed-policy fixture is not involved.
        a=case(A);old=inventory(m,"legacy",[a],H);cases=[a];support=v.load_transition_policy()["currentSupportAdditions"]
        for row in support:
            p=row["path"];pin=row["currentSha256"]
            for site in row["staticLiteralSourceSites"]:
                cases.append({"entry":p,"entrySha256":pin,"declared":p,"declaredSha256":pin,
                    "identity":{"names":[site["literalName"]],"line":site["sourceRegistrationLineHint"],"column":site["columnHint"],"ordinal":1}})
        now=inventory(m,"candidate",cases,H);kinds=["current-app"]+["current-support-tooling"]*(len(cases)-1);p,r,s=plan_and_results(m,old,now,kinds)
        self.assertEqual(v.verify_structure(m,old,now,p,r,s)["status"],"STRUCTURE_COMPLETE_NOT_NORMAL_GATE")
        # Rebuild all dependent case keys, plan, receipts and seal, not a
        # post-hash mutation. This tests static source identity binding only.
        original_column=now["cases"][-1]["identity"]["column"]
        for wrong in (original_column+1,8192):
            with self.subTest(wrong=wrong):
                changed=deepcopy(now);changed["cases"][-1]["identity"]["column"]=wrong
                cp,cr,cs=plan_and_results(m,old,changed,kinds)
                with self.assertRaises(v.InvalidReceipt):v.verify_structure(m,old,changed,cp,cr,cs)

    def test_four_command_receipts_have_exact_closed_mixed_context_and_no_method_credit(self):
        exact=v.decode(Path(__file__).with_name("entrypoints.json").read_bytes())
        four=[r for r in exact["rows"] if r["kind"]=="node-command"]
        m=make_manifest([entry(A,"current-app"),*four]);m["candidate"]=v.TRANSITION_CURRENT;a=case(A);old=inventory(m,"legacy",[a],H);now=inventory(m,"candidate",[a],H)
        plan,receipts,seal=plan_and_results(m,old,now,["current-app"]);f=(m,old,now,plan,receipts,seal)
        result=v.verify_structure(*f);self.assertEqual((result["legacyCases"],result["candidateCases"],result["commandsPassed"]),(1,1,4))
        self.assertEqual(result["status"],"STRUCTURE_COMPLETE_NOT_NORMAL_GATE");self.assertFalse(result["normalGateAuthorized"])
        own=lambda p:next(c for c in p["contexts"] if c["kind"]=="mixed-comparator")
        cmd=own(plan)["commands"][0];row=receipts["mixed-comparator-01"]["commandOutcomes"][0];self.assertEqual(row["commandId"],cmd)
        for field,value in (("commandId","foreign"),("entry","scripts/foreign.cjs"),("entrySha256",J),("sourceOrigin","archive"),
                            ("argv",["node","-e","foreign"]),("dependencySha256",{}),("started",0),("finished",2),("rawLogSha256",J),
                            ("exitCode",True),("signal","SIGTERM"),("timedOut",1),("cleanupConfirmed",1)):
            bad=deepcopy(f);bad[4]["mixed-comparator-01"]["commandOutcomes"][0][field]=value
            with self.assertRaises(v.InvalidReceipt):v.verify_structure(*bad)
        for change in (lambda q:own(q[3])["commands"].append(cmd),lambda q:own(q[3])["commands"].reverse(),
                       lambda q:own(q[3])["commands"].pop(),lambda q:own(q[3])["commands"].append("foreign"),
                       lambda q:q[3]["contexts"][0]["commands"].append(cmd),lambda q:own(q[3]).update(kind="archived-paired-comparator",id="archived-paired-comparator-01"),
                       lambda q:q[4]["mixed-comparator-01"]["commandOutcomes"].pop(),lambda q:q[4]["mixed-comparator-01"]["commandOutcomes"].append(deepcopy(row)),
                       lambda q:q[5]["commandLogs"].pop(cmd),lambda q:q[5]["commandLogs"].update(foreign=K),
                       lambda q:q[3]["commandHolds"].append(cmd),lambda q:q[2]["cases"].append(case(row["entry"],sha=row["entrySha256"])),
                       lambda q:next(x for x in q[0]["rows"] if x["path"]==row["entry"]).update(kind="node-test"),
                       lambda q:next(x for x in q[0]["rows"] if x["path"]==row["entry"]).update(currentSha256=H)):
            bad=deepcopy(f);change(bad)
            with self.assertRaises(v.InvalidReceipt):v.verify_structure(*bad)
        with self.assertRaises(v.InvalidReceipt):v.command_argv("foreign")
        self.assertNotEqual(v.command_dependencies("house-window-badge",v.OLD_FROZEN_CANDIDATE),v.command_dependencies("house-window-badge",v.TRANSITION_CURRENT))
        self.assertEqual(v.command_dependencies("afterrun-helper-grid",v.OLD_FROZEN_CANDIDATE),v.command_dependencies("afterrun-helper-grid",v.TRANSITION_CURRENT))
        bad=deepcopy(f);rec=next(x for x in bad[4]["mixed-comparator-01"]["commandOutcomes"] if x["commandId"]=="house-window-badge");rec["dependencySha256"]=v.command_dependencies("house-window-badge",v.OLD_FROZEN_CANDIDATE)
        with self.assertRaises(v.InvalidReceipt):v.verify_structure(*bad)
        with self.assertRaises(v.InvalidReceipt):v.command_dependencies("house-window-badge",ident("9","8"))
        for change in ({"exitCode":2},{"exitCode":None,"signal":"SIGTERM"},{"timedOut":True},{"cleanupConfirmed":False}):
            bad=deepcopy(f);bad[4]["mixed-comparator-01"]["commandOutcomes"][0].update(change)
            result=v.verify_structure(*bad);self.assertEqual((result["status"],result["commandsPassed"],result["commandsFailed"],result["passed"]),("RED_EXECUTION",3,1,1))
        p,r,s=plan_and_results(m,old,now,["current-app"],command_holds=[cmd]);result=v.verify_structure(m,old,now,p,r,s)
        self.assertEqual((result["status"],result["commandsHeld"],result["commandsPassed"]),("HOLD_UNCLASSIFIED_CASES",1,3))

    def test_changed_sources_need_bijective_actual_keys_separate_archive_and_raw_baseline(self):
        f=changed_fixture();m,o,n,p,r,s=f;result=v.verify_structure(*f)
        self.assertEqual((result["currentHistoricalMapped"],result["archiveRequired"],result["archivePassed"],result["knownHistoricalDiagnosticRed"]),(13,32,32,1))
        self.assertEqual(len(p["transitionAdditions"]),23);self.assertEqual(result["status"],"STRUCTURE_COMPLETE_NOT_NORMAL_GATE");self.assertFalse(result["normalGateAuthorized"])
        h=next(x for x in p["transitions"] if x["disposition"]=="archive-original")
        archive_context=lambda plan:next(x for x in plan["contexts"] if x["archiveAssigned"])
        mixed=lambda plan:next(x for x in plan["contexts"] if x["kind"]=="mixed-comparator")
        styx_baseline=lambda inv:next(x for x in inv["changedSourceEvidence"] if x["id"]=="styx")
        styx_four=lambda inv:next(x for x in inv["cases"] if x["entry"]==v.STYX_CHANGED and x["identity"]["names"]==[v.STYX_OLD_FOUR_WAY])
        negatives=(
            lambda q:q[3]["transitions"].pop(),lambda q:q[3]["transitions"].append(deepcopy(q[3]["transitions"][0])),
            lambda q:q[3]["transitions"][0].update(currentKey=q[3]["transitions"][1]["currentKey"]),
            lambda q:next(x for x in q[3]["transitions"] if x["oldKey"]==h["oldKey"]).update(disposition="current"),
            lambda q:q[3]["transitionAdditions"].pop(),lambda q:q[3]["transitionAdditions"].append(q[3]["transitions"][0]["currentKey"]),
            lambda q:mixed(q[3])["assigned"].append(h["currentKey"]),lambda q:mixed(q[3])["historicalExcluded"].clear(),
            lambda q:archive_context(q[3])["archiveAssigned"].pop(),lambda q:archive_context(q[3])["archiveExcluded"].clear(),
            lambda q:q[4][archive_context(q[3])["id"]]["archiveOutcomes"].pop(),
            lambda q:q[4][archive_context(q[3])["id"]]["archiveOutcomes"][0].update(sourceOrigin="current"),
            lambda q:q[4][archive_context(q[3])["id"]]["archiveOutcomes"][0].update(key=h["currentKey"]),
            lambda q:styx_baseline(q[2])["outcomes"].pop(),lambda q:styx_baseline(q[2]).update(rawLogSha256=J),
            lambda q:q[5]["changedBaselineLogs"]["legacy"].pop("layout"),lambda q:q[5]["changedBaselineLogs"]["candidate"].update(foreign=K),
            lambda q:next(x for x in styx_baseline(q[2])["outcomes"] if x["key"]==v.case_key(styx_four(q[2]))).update(outcome="pass"),
            lambda q:next(x for x in q[0]["rows"] if x["path"]==A).update(currentSha256=J),
            lambda q:next(x for x in q[0]["rows"] if x["path"]==v.STYX_CHANGED).update(currentSha256=J),
            lambda q:q[0]["candidate"].update(tree="1"*40))
        for mutate in negatives:
            bad=deepcopy(f);mutate(bad)
            with self.assertRaises(v.InvalidReceipt):v.verify_structure(*bad)
        # Independent site resolver denies an actual purported case at the
        # wrong location or wrong finite name, even without reusing its key.
        pol=next(x for x in v.load_transition_policy()["paths"] if x["id"]=="layout");idx={v.case_key(c):c for c in n["cases"] if c["entry"]==pol["path"]};sites=[x["current"] for x in pol["mapped"]]+pol["addedSites"]
        for field,value in (("names",["synthetic wrong name"]),("line",99999)):
            bad=deepcopy(idx);c=next(iter(bad.values()));c["identity"][field]=value
            with self.assertRaises(v.InvalidReceipt):v.check_changed_sites(bad,pol["path"],sites)
        # A fabricated extra dynamic child is not an allowed addition even
        # if its apparent actual inventory key and raw-baseline row agree.
        stock=next(x for x in v.load_transition_policy()["paths"] if x["id"]=="stock");site=next(x["current"] for x in stock["mapped"] if x["current"]["callee"]=="t.test" and x["current"]["literalName"] is None)
        q=deepcopy(f);extra={"entry":stock["path"],"entrySha256":stock["newSHA256"],"declared":stock["path"],"declaredSha256":stock["newSHA256"],
            "identity":{"names":[site["parentTopNames"][0],"inert extra dynamic child"],"line":site["line"],"column":site["columnHint"],"ordinal":1}}
        q[2]["cases"].append(extra);next(x for x in q[2]["changedSourceEvidence"] if x["id"]=="stock")["outcomes"].append(outcome(extra));q[3]["transitionAdditions"].append(v.case_key(extra))
        with self.assertRaises(v.InvalidReceipt):v.verify_structure(*q)
        idx={v.case_key(c):c for c in n["cases"] if c["entry"]==stock["path"] and c["identity"]["line"]!=site["line"]}
        with self.assertRaises(v.InvalidReceipt):v.check_changed_sites(idx,stock["path"],[x["current"] for x in stock["mapped"]]+stock["addedSites"])
        for variant in ("archive","baseline"):
            bad=deepcopy(f)
            if variant=="archive":bad[4][archive_context(bad[3])["id"]]["archiveOutcomes"][0]["outcome"]="skip"
            else:bad[1]["changedSourceEvidence"][0]["outcomes"][0]["outcome"]="fail"
            result=v.verify_structure(*bad);self.assertEqual(result["status"],"RED_EXECUTION")
            self.assertEqual(result["archiveFailed" if variant=="archive" else "baselineFailed"],1)

    def test_styx_entire_archive_and_current_selected_group_never_split(self):
        f=changed_fixture()
        for archive in (True,False):
            with self.assertRaises(v.InvalidReceipt):v.verify_structure(*split_styx_group_inert(f,archive))

    def test_actual_manifest_fabricated_inert_ledger_storage_and_seal_only_not_runtime(self):
        # Fabricated synthetic identities for every exact entrypoint ONLY to
        # exercise receipt storage integrity. These are never real method
        # inventory, qualified runtime, or a release authorization.
        raw=Path(__file__).with_name("entrypoints.json").read_bytes();m=v.decode(raw)
        m,old,now,plan,receipts,seal=fabricated_changed_fixture(m,v.MANIFEST_SHA)
        with TemporaryDirectory(prefix="ps-unit-receipt-inert-") as tmp:
            root=Path(tmp);(root/"contexts").mkdir();(root/"logs").mkdir();(root/"command-logs").mkdir();(root/"baseline-logs").mkdir()
            (root/"entrypoints.json").write_bytes(raw)
            for side,items in seal["changedBaselineLogs"].items():
                for ident,h in items.items():
                    raw_baseline=baseline_log_for_inventory(side,old if side=="legacy" else now,ident);self.assertEqual(v.sha(raw_baseline),h);(root/"baseline-logs"/(side+"-"+ident+".log")).write_bytes(raw_baseline)
            for name,obj in (("legacy",old),("candidate",now),("plan",plan)):
                payload=v.canonical(obj);(root/(name+".json")).write_bytes(payload);self.assertEqual(v.sha(payload),seal[name+"Sha256"])
            for name,r in receipts.items():
                for o in r["commandOutcomes"]:
                    ident=o["commandId"];raw_command=("inert command canary only "+ident+"\n").encode();o["rawLogSha256"]=v.sha(raw_command)
                    (root/"command-logs"/(ident+".log")).write_bytes(raw_command);seal["commandLogs"][ident]=v.sha(raw_command)
                log=b"inert canary only\n";r["rawLogSha256"]=v.sha(log);b=v.canonical(r)
                (root/"logs"/(name+".log")).write_bytes(log);(root/"contexts"/(name+".json")).write_bytes(b)
                seal["contexts"][name]={"receiptSha256":v.sha(b),"rawLogSha256":v.sha(log)}
            sealed=v.canonical(seal);(root/"seal.json").write_bytes(sealed);pin=v.sha(sealed)
            result=v.verify_bundle(root,pin)
            # Even a complete structural ledger cannot yield a green CLI.
            from contextlib import redirect_stdout
            from io import StringIO
            from unittest.mock import patch
            output=StringIO()
            with patch.object(v.sys,"argv",["verify_receipts.py",str(root),pin]),redirect_stdout(output):
                self.assertEqual(v.main(),1)
            self.assertFalse(json.loads(output.getvalue())["normalGateAuthorized"])
            self.assertEqual((result["status"],result["legacyCases"],result["candidateCases"]),("STRUCTURE_COMPLETE_NOT_NORMAL_GATE",len(old["cases"]),len(now["cases"])))
            self.assertEqual((result["legacyCommands"],result["candidateCommands"],result["commandsPassed"]),(4,4,4))
            self.assertEqual((result["currentHistoricalMapped"],result["archiveRequired"],result["archivePassed"],result["knownHistoricalDiagnosticRed"]),(13,32,32,1))
            baseline_path=root/"baseline-logs"/"candidate-styx.log";saved_baseline=baseline_path.read_bytes();baseline_path.write_bytes(b"tampered baseline")
            with self.assertRaises(v.InvalidReceipt):v.verify_bundle(root,pin)
            baseline_path.write_bytes(saved_baseline);(root/"baseline-logs"/"foreign.log").write_bytes(b"foreign")
            with self.assertRaises(v.InvalidReceipt):v.verify_bundle(root,pin)
            (root/"baseline-logs"/"foreign.log").unlink()
            # Exact coherent wrong-final-bundle canary: raw historical RED
            # moved to another actual key, summary unchanged, all external
            # hashes re-sealed. Prior structure alone accepts; raw linkage denies.
            from shutil import copytree
            with TemporaryDirectory(prefix="ps-unit-resealed-baseline-") as wrong_dir:
                wrong=Path(wrong_dir)/"bundle";copytree(root,wrong)
                wn,wp,wr,ws=deepcopy((now,plan,receipts,seal));raw=swapped_baseline_red_key(saved_baseline);pin_bad=v.sha(raw)
                next(e for e in wn["changedSourceEvidence"] if e["id"]=="styx")["rawLogSha256"]=pin_bad;ws["changedBaselineLogs"]["candidate"]["styx"]=pin_bad
                cb=v.canonical(wn);ws["candidateSha256"]=v.sha(cb);wp["candidateSha256"]=ws["candidateSha256"];pb=v.canonical(wp);ws["planSha256"]=v.sha(pb)
                (wrong/"candidate.json").write_bytes(cb);(wrong/"plan.json").write_bytes(pb);(wrong/"baseline-logs"/"candidate-styx.log").write_bytes(raw)
                for name,rr in wr.items():
                    rr["candidateSha256"]=ws["candidateSha256"];rr["planSha256"]=ws["planSha256"];rrb=v.canonical(rr)
                    ws["contexts"][name]["receiptSha256"]=v.sha(rrb);(wrong/"contexts"/(name+".json")).write_bytes(rrb)
                sb=v.canonical(ws);(wrong/"seal.json").write_bytes(sb)
                self.assertEqual(v.verify_structure(m,old,wn,wp,wr,ws)["knownHistoricalDiagnosticRed"],1)
                with self.assertRaises(v.InvalidReceipt):v.verify_bundle(wrong,v.sha(sb))
            self.assertFalse(result["normalGateAuthorized"]);self.assertFalse(result["releaseAuthorized"])
            cmd=next(iter(seal["commandLogs"]));cmd_log=root/"command-logs"/(cmd+".log");saved=cmd_log.read_bytes();cmd_log.write_bytes(b"tampered command")
            with self.assertRaises(v.InvalidReceipt):v.verify_bundle(root,pin)
            cmd_log.write_bytes(saved);(root/"command-logs"/"unknown.log").write_bytes(b"foreign")
            with self.assertRaises(v.InvalidReceipt):v.verify_bundle(root,pin)
            (root/"command-logs"/"unknown.log").unlink()
            with self.assertRaises(v.InvalidReceipt):v.verify_bundle(root,"0"*64)
            name=next(iter(receipts));logpath=root/"logs"/(name+".log");logpath.write_bytes(b"tampered\n")
            with self.assertRaises(v.InvalidReceipt):v.verify_bundle(root,pin)
            logpath.write_bytes(b"inert canary only\n")
            (root/"logs"/"extra.log").write_bytes(b"foreign")
            with self.assertRaises(v.InvalidReceipt):v.verify_bundle(root,pin)
            (root/"logs"/"extra.log").unlink()
            # Symlink or hardware path must not be used as evidence.
            logpath.unlink();logpath.symlink_to(root/"seal.json")
            with self.assertRaises(OSError):v.verify_bundle(root,pin)
            # A symlink ancestor cannot redirect the receipt root.
            with TemporaryDirectory(prefix="ps-unit-link-inert-") as other:
                alias=Path(other)/"link";alias.symlink_to(root,target_is_directory=True)
                with self.assertRaises(v.InvalidReceipt):v.verify_bundle(alias,pin)
            # Even a maliciously deep or overflowing JSON error is sanitized
            # by the nonzero preview CLI, never a green or raw traceback.
            from unittest.mock import patch
            from io import StringIO
            from contextlib import redirect_stdout
            for error in (RecursionError("private"),OverflowError("private")):
                out=StringIO()
                with patch.object(v.sys,"argv",["verify",str(root),pin]),patch.object(v,"verify_bundle",side_effect=error),redirect_stdout(out):
                    self.assertEqual(v.main(),1)
                self.assertEqual(json.loads(out.getvalue())["status"],"HOLD_RECEIPT_INTEGRITY")
                self.assertNotIn("private",out.getvalue())


if __name__=="__main__":
    unittest.main()
