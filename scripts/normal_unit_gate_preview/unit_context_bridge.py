"""Private fixed invocation descriptors for the existing unit producers.

No subprocess, shell, materializer, installer, scheduler, or gate activation.
The ordinary CI collector owns the actual qualified process and raw/exit seal.
"""
from __future__ import annotations

from pathlib import PurePosixPath
from copy import deepcopy
import verify_receipts as v

require=v.require
PHYSICAL={"current-app":"current-app","current-support-tooling":"current-app",
          "archived-native":"archived-native","archived-paired-comparator":"archived-native",
          "mixed-comparator":"mixed-comparator","current-git-history":None,"archived-paired-git":None}
COMMON_HOLDS=("FINAL_EXACT_APP_ONLY_CANDIDATE_AND_MANIFEST_REBIND","QUALIFIED_EXISTING_CI_PYTHON_3_14_AND_EXACT_NODE_EVENT_TOOLCHAIN",
              "OUTER_ACTUAL_PREPOST_SOURCE_CUSTODY_AND_PROCESS_RAW_EXIT_CLEANUP","NO_NORMAL_GATE_ACTIVATION_FROM_SOURCE_PREVIEW")
ACTUAL_REQUIREMENTS=("exact executable identity and qualified environment digest","exact immutable context receipt before and after",
                     "bounded existing job deadline and actual process exit or signal","owned child cleanup and no credential/HA target",
                     "actual normalized producer event-log bytes and SHA256","separate actual bounded process output bytes and SHA256",
                     "actual selected method start/terminal, source pins, exact sibling exclusions, no skipped method credit",
                     "externally trusted final verifier bundle seal; never a source-plan pass")

def pinned(raw,expected):
    require(type(raw) is bytes and 0<len(raw)<=v.LIMIT_JSON and v.sha(raw)==v.hex64(expected))
    return v.decode(raw)

def group_owners(index,keys):
    result={}
    for key in keys:result.setdefault(index[key]["entry"],[]).append(key)
    return result

def expected_owner(index,owner):return [c for c in index.values() if c["entry"]==owner]

def source_value(m,origin):return m["archive" if origin=="archive" else "candidate"]

def context_pin_holds(paths,cases,field):
    # The existing producer checks expected owner/declaration pins even for
    # excluded siblings. Do not erase a conflicting expected case to run.
    return ["EXPECTED_OWNER_OR_DECLARATION_SOURCE_PIN_DIFFERS_CONTEXT"] if any(
        paths[c["entry"]][field]!=c["entrySha256"] or paths[c["declared"]][field]!=c["declaredSha256"] for c in cases) else []

def describe_context(m,legacy,candidate,state,cid):
    """Internal descriptor from the existing verifier's validated plan state.

    Call public bind_exact_plan for exact frozen manifest/preseal inputs.
    This helper is also exercised by deliberately fabricated structure tests.
    """
    require(type(cid) is str and cid in state["contexts"])
    c=state["contexts"][cid];kind=c["kind"];paths=state["paths"];now=state["now"];old=state["old"]
    origin=v.context_origin(kind);field="archiveSha256" if origin=="archive" else "currentSha256"
    result=[]
    python_keys=[k for k in c["assigned"] if paths[now[k]["entry"]]["kind"]=="python-unittest"]
    if python_keys:
        owners=sorted({now[k]["entry"] for k in python_keys});expected=[x for x in now.values() if x["entry"] in owners]
        result.append({"id":"python-group","kind":"python-unittest","sourceOrigin":origin,"source":source_value(m,origin),"pinField":field,
           "producer":"produce_unittest.prepare+execute","entries":owners,"discoverAll":False,"expectedCases":expected,"assigned":python_keys,
           "keepOneInterpreterAndSuiteOrder":True,"runtimeHolds":context_pin_holds(paths,expected,field)})
    # The old-source archive originals and current mapped cases use separate
    # actual key universes; never silently replace a current key with an old one.
    for label,index,selected,excluded,held,historical,src_origin in (
        ("current",now,c["assigned"],c["excluded"],c["heldExcluded"],c["historicalExcluded"],origin),
        ("archive-original",old,c["archiveAssigned"],c["archiveExcluded"],[],[],"archive")):
        pin_field="archiveSha256" if src_origin=="archive" else "currentSha256"
        node_keys=[k for k in selected if paths[index[k]["entry"]]["kind"]=="node-test"]
        require(label!="archive-original" or len(node_keys)==len(selected))
        for owner,assigned in group_owners(index,node_keys).items():
            expected=expected_owner(index,owner);own_keys={v.case_key(x) for x in expected}
            current_excluded=[k for k in excluded if k in own_keys];historic_excluded=[k for k in historical if k in own_keys];held_excluded=[k for k in held if k in own_keys]
            # Give the existing Node producer the physical exclusion union;
            # the final semantic receipt keeps all three dispositions separate.
            physical=[v.case_key(x) for x in expected if v.case_key(x) in set(current_excluded)|set(historic_excluded)]
            require(set(assigned)|set(physical)|set(held_excluded)==own_keys)
            invocation={"id":"node-"+label+":"+owner,"kind":"node-test","sourceOrigin":src_origin,"source":source_value(m,src_origin),"pinField":pin_field,
                "producer":"produce_node.executeEntry","entry":owner,"expectedCases":expected,"assigned":assigned,"excluded":physical,"heldExcluded":held_excluded,
                "receiptExcluded":current_excluded,"historicalExcluded":historic_excluded,"wholeTopLevelSelectionRequired":True,
                "runtimeHolds":context_pin_holds(paths,expected,pin_field)}
            if owner in v.APPENDED_SUPPORT:
                require(kind=="current-support-tooling" and src_origin=="current");invocation.update(v.current_support_details(owner))
                # Verify exact helper/fixture source bytes in outer custody;
                # the two wrappers must use the qualified existing Python,
                # not an inherited arbitrary executable.
                invocation["runtimeHolds"].append("ACTUAL_EXACT_CURRENT_SUPPORT_SOURCE_PINS_AND_TOOLCHAIN_BINDING")
                if "qualified-existing-Python-3.14" in invocation["requiredToolchains"]:invocation["runtimeHolds"].append("QUALIFIED_EXACT_PYTHON_EXECFILE_FOR_REGISTERED_SUPPORT_HELPER")
            if owner==v.TEMPERATURE_CHANGED:
                require(kind=="current-app" and src_origin=="current");invocation.update(v.temperature_support_details("candidate"))
                invocation["runtimeHolds"].append("ACTUAL_EXACT_TEMPERATURE_FIXTURE_DEPENDENCY_PINS")
            result.append(invocation)
    for ident in c["commands"]:
        result.append({"id":"command:"+ident,"kind":"node-command","sourceOrigin":"current","source":m["candidate"],"commandId":ident,
           "producer":"ordinary-fixed-process","argv":v.command_argv(ident),"dependencySha256":v.command_dependencies(ident,m["candidate"]),
           "entrySha256":v.COMMANDS[ident][1],"noMethodCredit":True,"runtimeHolds":[]})
    require(result and len({x["id"] for x in result})==len(result))
    node_owners=[x["entry"] for x in result if x["kind"]=="node-test"];require(len(node_owners)==len(set(node_owners)))
    holds=list(COMMON_HOLDS)
    if PHYSICAL[kind] is None:holds.append("EXACT_GIT_HISTORY_CONTEXT_NOT_MATERIALIZED_BY_EXISTING_CUSTODY")
    if kind=="current-support-tooling":holds.append("QUALIFIED_OUTSIDE_ROOT_SUPPORT_TOOL_DEPENDENCIES")
    return {"contextId":cid,"contextKind":kind,"physicalCustodyKind":PHYSICAL[kind],"layout":dict(zip(("app","native","git"),v.LAYOUT[kind])),
            "inventorySha256":c["inventorySha256"],"candidateSource":m["candidate"],"archiveSource":m["archive"],"toolchain":candidate["toolchain"],
            "invocations":result,"runtimeHolds":holds,"actualReceiptRequirements":list(ACTUAL_REQUIREMENTS),"normalGateAuthorized":False}

def bind_exact_plan(manifest_raw,legacy_raw,candidate_raw,plan_raw,preseal_raw,expected_preseal_sha,baseline_event_logs):
    """Bind only exact sealed structural pre-execution documents and log bytes.

    The outer trusted custody supplies expected_preseal_sha. No direct file
    reads/exec here. The final seal still needs actual context/command logs.
    """
    s=pinned(preseal_raw,expected_preseal_sha)
    v.keys(s,("schema","manifestSha256","legacySha256","candidateSha256","transitionPolicySha256","planSha256","contexts","commandLogs","changedBaselineLogs"))
    require(s["schema"]==v.SEAL_SCHEMA and s["manifestSha256"]==v.MANIFEST_SHA and s["transitionPolicySha256"]==v.TRANSITION_POLICY_SHA and s["contexts"]=={} and s["commandLogs"]=={})
    m=pinned(manifest_raw,s["manifestSha256"]);legacy=pinned(legacy_raw,s["legacySha256"]);candidate=pinned(candidate_raw,s["candidateSha256"]);plan=pinned(plan_raw,s["planSha256"])
    state=v.verify_plan(m,legacy,candidate,plan,s)
    baseline_counts=v.verify_changed_baseline_event_logs(legacy,candidate,s,baseline_event_logs)
    return {"schema":"pilotsuite-unit-context-descriptors/1","manifestSha256":s["manifestSha256"],"planSha256":s["planSha256"],"presealSha256":expected_preseal_sha,
      "transitionPolicySha256":v.TRANSITION_POLICY_SHA,"contexts":[describe_context(m,legacy,candidate,state,k) for k in state["contexts"]],
      "baselineUnexpectedRed":state["baselineRed"],"knownHistoricalDiagnosticRed":state["knownHistoricalRed"],"actualRawBaselineSummaryCounts":baseline_counts,
      "runtimeHolds":list(COMMON_HOLDS),"normalGateAuthorized":False}

def describe_exact_baselines(manifest_raw):
    m=pinned(manifest_raw,v.MANIFEST_SHA);paths=v.validate_manifest(m);out=[]
    for role,field in (("legacy","legacySha256"),("candidate","currentSha256")):
        py=[p for p,x in paths.items() if x["kind"]=="python-unittest" and x[field] is not None]
        js=[p for p,x in paths.items() if x["kind"]=="node-test" and x[field] is not None]
        out.append({"role":role+"-paired","source":m[role],"sourceOrigin":"current","pinField":field,
          "physicalCustodyKind":"protected-legacy-full-paired" if role=="legacy" else "mixed-comparator",
          "python":{"producer":"produce_unittest.prepare","entries":py,"discoverAll":True,"methodExecution":False},
          "node":{"producer":"produce_node.executeEntry","entries":js,"mode":"whole-owner-actual-registration-and-terminal","expected":None,
                  "currentSupportEntries":{p:v.current_support_details(p) for p in js if p in v.APPENDED_SUPPORT},
                  "changedOwnerDependencyPins":{p:v.temperature_support_details(role) for p in js if p==v.TEMPERATURE_CHANGED}},
          "opaqueCommandsAreNotMethodDiscovery":True,"runtimeHolds":[*COMMON_HOLDS, "EXACT_V8_PROTECTED_PAIRED_ROOT_NOT_EXISTING_ARCHIVED_V7_MATERIALIZER" if role=="legacy" else "QUALIFIED_CURRENT_PAIRED_MIXED_ROOT"],"normalGateAuthorized":False})
    return out

def normalized_result_digest(kind,result):
    """Exact direct producer result identity, without the separately sealed bytes.

    Capture this digest at the trusted producer terminal, not from a later
    caller's claimed outcome. No anonymous/extra outcome fields admitted.
    """
    require(kind in ("python-unittest","node-test") and type(result) is dict)
    fields={"cases","outcomes","unattributedEvents","complete","rawLogSha256","normalGateAuthorized","qualification"}
    if kind=="node-test":fields|={"counts","excluded","heldExcluded"}
    require(set(result)==fields or set(result)==fields|{"eventLog"})
    require(result["qualification"]=="PROTOTYPE_ONLY_UNQUALIFIED_RUNTIME" and result["normalGateAuthorized"] is False and v.hex64(result["rawLogSha256"])==result["rawLogSha256"])
    if "eventLog" in result:
        raw=result["eventLog"];require(type(raw) is bytes and 0<len(raw)<=v.LIMIT_LOG and v.sha(raw)==result["rawLogSha256"])
    return v.digest({k:result[k] for k in fields})

PYTHON_LEDGER_EVENTS=frozenset(("start","terminal","subtest-pass","subtest-fail","subtest-skip","stop"))

def validate_normalized_terminals(kind,result,raw):
    """Use the shared canonical actual Node terminal linkage, or Python stops."""
    normalized_result_digest(kind,result)
    require(v.sha(raw)==result["rawLogSha256"] and ("eventLog" not in result or result["eventLog"]==raw))
    require(result["complete"] is True and type(result["unattributedEvents"]) is int and result["unattributedEvents"]==0)
    outcomes=result["outcomes"]
    if kind=="node-test":
        v.validate_node_terminal_evidence(raw,outcomes,result["counts"]);return
    expected=v.terminal_triples(outcomes)
    active=None;cursor=0;terminal=None;subfails=0;subskips=0
    for row in v.ledger_rows(raw):
        event=row["event"];require(event in PYTHON_LEDGER_EVENTS)
        fields=("event","key","outcome","subtestFailures") if event=="stop" else ("event","key","outcome") if event=="terminal" else ("event","key")
        v.keys(row,fields);key=v.hex64(row["key"])
        if event=="start":
            require(active is None and cursor<len(expected) and key==expected[cursor][0]);active=key;terminal=None;subfails=0;subskips=0;continue
        require(active==key)
        if event=="terminal":
            require(terminal is None and type(row["outcome"]) is str and row["outcome"] in v.TERMINALS);terminal=row["outcome"]
        elif event=="subtest-fail":subfails+=1
        elif event=="subtest-skip":subskips+=1
        elif event=="stop":
            status=row["outcome"];failures=v.nonnegative(row["subtestFailures"]);require((key,status,failures)==expected[cursor] and failures==subfails)
            # Exact normalized Python stop semantics: subtest fail/error can
            # override a normal terminal, subtest skip may replace pass.
            if subfails:require(status in ("fail","error") and (terminal!="error" or status=="error"))
            elif subskips and terminal in (None,"pass"):require(status=="skip")
            else:require(terminal is not None and status==terminal)
            cursor+=1;active=None
    require(active is None and cursor==len(expected))

def same_scope_terminal_reuse(context,invocation,custody,capture,result,event_raw,process_raw):
    """Structural reuse check only. No actual process trust or retry authority.

    A captured baseline whole-owner result may satisfy the identical
    invocation in its already verified exact context. A different root,
    actual assignment, historical source or subset cannot. Explicit RED is
    carried through; no duplicate replay merely to count tests.
    """
    require(invocation in context["invocations"] and invocation["kind"] in ("python-unittest","node-test") and not invocation["runtimeHolds"])
    v.keys(custody,("receiptSha256","workspace","beforeInventorySha256","afterInventorySha256"))
    root=custody["workspace"];require(type(root) is str and PurePosixPath(root).is_absolute() and PurePosixPath(root).as_posix()==root and ".." not in PurePosixPath(root).parts)
    v.hex64(custody["receiptSha256"]);require(custody["beforeInventorySha256"]==custody["afterInventorySha256"]==context["inventorySha256"])
    v.keys(capture,("contextId","contextKind","layout","source","toolchain","custody","invocationId","producerMode","exitCode","signal","timedOut","cleanupConfirmed","rawProcessLogSha256","normalizedResultSha256"))
    require(all(capture[k]==context[k] for k in ("contextId","contextKind","layout","toolchain")) and capture["source"]==invocation["source"] and capture["custody"]==custody and
            capture["invocationId"]==invocation["id"] and capture["producerMode"] in ("selected","baseline-whole-owner"))
    expected=invocation["expectedCases"];index={v.case_key(x):x for x in expected};assigned=invocation["assigned"]
    require(len(index)==len(expected) and type(result) is dict and result.get("complete") is True and type(result.get("unattributedEvents")) is int and result["unattributedEvents"]==0 and result.get("normalGateAuthorized") is False)
    if capture["producerMode"]=="baseline-whole-owner":
        require(invocation["kind"]=="node-test" and assigned==list(index) and invocation["excluded"]==invocation["heldExcluded"]==[])
    if invocation["kind"]=="node-test":
        require(result.get("cases")==[index[k] for k in assigned] and result.get("excluded")==invocation["excluded"] and result.get("heldExcluded")==invocation["heldExcluded"])
    else:require(result.get("cases")==expected)
    require(type(event_raw) is bytes and 0<len(event_raw)<=v.LIMIT_LOG and result.get("rawLogSha256")==v.sha(event_raw) and
            type(process_raw) is bytes and 0<len(process_raw)<=v.LIMIT_LOG and capture["rawProcessLogSha256"]==v.sha(process_raw))
    outcomes=result.get("outcomes");require(type(outcomes) is list and len(outcomes)==len(assigned))
    require(normalized_result_digest(invocation["kind"],result)==v.hex64(capture["normalizedResultSha256"]))
    validate_normalized_terminals(invocation["kind"],result,event_raw)
    red=sum(not v.method_terminal(o,index[k],k,invocation["sourceOrigin"]) for k,o in zip(assigned,outcomes,strict=True))
    exit_code,signal=capture["exitCode"],capture["signal"]
    require((type(exit_code) is int and 0<=exit_code<=255 and signal is None) or (exit_code is None and type(signal) is str and signal in v.COMMAND_SIGNALS))
    require(type(capture["timedOut"]) is bool and type(capture["cleanupConfirmed"]) is bool)
    failed=bool(red or exit_code!=0 or signal is not None or capture["timedOut"] or not capture["cleanupConfirmed"])
    return {"status":"SAME_SCOPE_TERMINAL_RED_KEEP_NO_REPLAY" if failed else "SAME_SCOPE_TERMINAL_REUSE_CANDIDATE",
            "methodNonpasses":red,"qualifyingReuseStillRequiresExternalActualCustody":True,"normalGateAuthorized":False}
