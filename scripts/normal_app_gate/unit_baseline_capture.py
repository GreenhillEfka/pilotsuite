#!/usr/bin/env python3
"""Private fixed Unit baseline caller. No gate activation or invented plan.

One existing process-capture implementation and existing method collectors;
legacy V8, current mixed, and the archive stay distinct. Actual Node results
are retained only in caller-owned private scratch. No full Python execution
for discovery, no methods inferred from the four opaque command entries.
"""
from __future__ import annotations
import argparse
import os
from pathlib import Path
import stat
import sys
import tempfile
import time

sys.path.insert(0,str(Path(__file__).resolve().parent))
import context_pilot as pilot

v=pilot.v
contract=pilot.contract
custody=pilot.custody
bridge=pilot.bridge
producer=pilot.producer
need=pilot.need
ROOT=pilot.ROOT
HERE=pilot.HERE
SIDES=('legacy','candidate')
COUNTS={'legacy':(337,195),'candidate':(337,201)}
OWNER_DEADLINE=pilot.DEADLINE
WALL_LIMIT=30*60  # fail closed before an unstarted owner; no partial inventory credit
TOTAL_LIMIT=v.LIMIT_TOTAL_LOG
MANIFEST=ROOT/'scripts/normal_unit_gate_preview/entrypoints.json'
NODE=HERE/'unit_baseline_node.cjs'
PYTHON_MARK=b'UNIT_BASELINE_PYTHON_DISCOVERY '
NODE_MARK=b'UNIT_BASELINE_NODE_TERMINAL '
# Failure diagnostics only; never inputs to custody, execution or cleanup.
HOLD_PHASES=frozenset(('PYTHON_QUALIFICATION','SOURCE_RECHECK','FRESH_SCRATCH','PRIVATE_BUNDLE','TOOLCHAIN',
    'INERT_PYTHON','INERT_NODE','TOOLCHAIN_BIND','ROLE_OPEN','ROLE_MATERIALIZE','ROLE_VERIFY','PY_DISCOVERY_CAPTURE',
    'PY_DISCOVERY_VALIDATE','NODE_DEPENDENCY_PRE','NODE_CAPTURE','NODE_VALIDATE','NODE_DEPENDENCY_POST','NODE_LEDGER',
    'ROLE_INVENTORY','ROLE_SOURCE_CLEANUP','ROLE_RECEIPTS','TEN_BASELINE_LOGS','FINAL_SOURCE','SOURCE_SCRATCH','SUMMARY'))
HOLD_CAPTURES=frozenset(('NONE','NO_VALIDATED_RETURN','ZERO','NONZERO','SIGNAL','TIMEOUT','TRUNCATED','RESIDUAL','UNCLEAN'))


def new_progress():
    return {'phase':'PYTHON_QUALIFICATION','role':'NONE','discovered':{side:False for side in SIDES},
            'completed':{side:0 for side in SIDES},'capture':'NONE','safety':None}


def hold_phase(progress,phase,side=None):
    if progress is not None:
        progress['phase']=phase
        if side is not None:progress['role']={'legacy':'LEGACY','candidate':'CANDIDATE'}.get(side,'NONE')


def hold_line(progress):
    # All public values come from closed enums or bounded typed counters,
    # never from exceptions, paths, child text, hashes or raw receipt data.
    enum=lambda x,allowed: x if type(x) is str and x in allowed else 'UNKNOWN'
    bit=lambda x: int(x) if type(x) is bool else 0
    count=lambda x,maximum: x if type(x) is int and 0<=x<=maximum else 0
    fact=lambda x: 'CONFIRMED' if x is True else 'UNCONFIRMED' if x is False else 'UNKNOWN'
    phase=enum(progress['phase'],HOLD_PHASES);role=enum(progress['role'],('NONE','LEGACY','CANDIDATE'));capture=enum(progress['capture'],HOLD_CAPTURES)
    d=progress['discovered'];c=progress['completed'];s=progress['safety'] or {}
    return (f'UNIT_ROSTER_BASELINE_HOLD_STAGE {phase} role={role} legacyPython={bit(d["legacy"])} candidatePython={bit(d["candidate"])} '
            f'legacyNodes={count(c["legacy"],195)} candidateNodes={count(c["candidate"],201)} lastCapture={capture} '
            f'processCleanup={fact(s.get("processCleanupConfirmed"))} sourceCleanup={fact(s.get("sourceCleanupConfirmed"))}')


def observed_capture(progress,result):
    if progress is None:return
    # Called only after existing public_process validates the returned shape.
    progress['capture']=('TIMEOUT' if result['timedOut'] else 'TRUNCATED' if result['outputTruncated']
        else 'RESIDUAL' if result['residualGroupDetected'] else 'UNCLEAN' if not result['cleanupConfirmed']
        else 'SIGNAL' if result['signal'] is not None else 'ZERO' if result['exitCode']==0 else 'NONZERO')


def descriptor(manifest,side):
    need(side in SIDES,'HOLD_BASELINE_SIDE')
    # The existing bridge derives the roster from the SHA-bound exact manifest.
    # Manifest uses a stable, preexisting pretty-printed byte representation;
    # use exact file raw instead of serializing it into a new manifest.
    raw=MANIFEST.read_bytes();need(v.decode(raw)==manifest and v.sha(raw)==v.MANIFEST_SHA)
    d=next(x for x in bridge.describe_exact_baselines(raw) if x['role']==side+'-paired')
    need((len(d['python']['entries']),len(d['node']['entries']))==COUNTS[side] and d['python']['discoverAll'] is True and d['python']['methodExecution'] is False)
    return d


def exact_source(p):
    candidate,m=pilot.source_preflight(p)
    for path in (HERE/'unit_baseline_capture.py',NODE):
        rel=path.relative_to(ROOT).as_posix()
        need(path.resolve()==path and path.read_bytes()==pilot.archive_git._git(ROOT,'show',candidate+':'+rel).stdout,'HOLD_BASELINE_COMMITTED_CALLER')
    return candidate,m


def canonical_save(path,value):
    raw=v.canonical(value)+b'\n';need(len(raw)<=v.LIMIT_JSON,'HOLD_BASELINE_JSON_LIMIT');pilot.save(path,raw);return v.sha(raw)


def read_canonical(out,name):
    raw=v.safe_read(out,name,v.LIMIT_JSON);value=v.decode(raw);need(v.canonical(value)+b'\n'==raw,'HOLD_BASELINE_RESULT_ENCODING');return raw,value


def terminal(raw,marker):
    need(raw.endswith(b'\n') and b'\r' not in raw and b'\x00' not in raw,'HOLD_BASELINE_PROCESS_PHYSICAL_LINES')
    lines=raw.split(b'\n')[:-1];prefix=marker.split(b' ',1)[0]+b' '
    need(lines and lines[-1]==marker and sum(x.startswith(prefix) for x in lines)==1,'HOLD_BASELINE_ACTUAL_CHILD_LINKAGE')


def process_raw(out,capture):
    raw=v.safe_read(out,'process.log',pilot.LIMIT_RAW)
    need(len(raw)==capture['rawProcessLogBytes'] and v.sha(raw)==capture['rawProcessLogSha256'],'HOLD_BASELINE_PROCESS_RAW')
    need(capture['signal'] is None and not capture['timedOut'] and not capture['outputTruncated'] and not capture['residualGroupDetected'] and capture['cleanupConfirmed'],'HOLD_BASELINE_PROCESS_CLEANUP')
    return raw


def python_discovery_child(side,workspace,out):
    pilot.qualified_python();manifest=v.decode(MANIFEST.read_bytes());d=descriptor(manifest,side);out=pilot.private_dir(Path(out))
    workspace=Path(workspace);need(workspace.is_absolute() and workspace.resolve()==workspace and out not in (workspace,*workspace.parents) and workspace not in out.parents,'HOLD_BASELINE_PRIVATE_OUTSIDE_SCOPE')
    scope=producer.SourceScope(workspace,producer.pins_for(manifest,'legacy' if side=='legacy' else 'current'),'current')
    rows=producer.prepare(scope,d['python']['entries'],discover_all=True)
    cases=[x.case for x in rows];scope.recheck();need(cases,'HOLD_BASELINE_PYTHON_DISCOVERY')
    digest=canonical_save(out/'discovery.json',{'cases':cases,'methodExecution':False,'side':side})
    print(PYTHON_MARK.decode('ascii')+'result='+digest+' methodExecution=false')
    return 0


def python_result(out,capture,side,entries):
    raw,result=read_canonical(out,'discovery.json');process=process_raw(out,capture)
    terminal(process,PYTHON_MARK+b'result='+v.sha(raw).encode('ascii')+b' methodExecution=false')
    need(capture['exitCode']==0 and set(result)=={'cases','methodExecution','side'} and result['methodExecution'] is False and result['side']==side)
    cases=result['cases'];need(type(cases) is list and cases and {x['entry'] for x in cases}==set(entries),'HOLD_BASELINE_PYTHON_OWNER_ROSTER')
    return cases


def node_result(out,capture,entry,pin):
    result_raw,result=read_canonical(out,'result.json');event_raw=v.safe_read(out,'events.log',v.LIMIT_LOG);process=process_raw(out,capture)
    terminal(process,NODE_MARK+b'result='+v.sha(result_raw).encode('ascii')+b' events='+v.sha(event_raw).encode('ascii'))
    bridge.validate_normalized_terminals('node-test',result,event_raw)
    cases=result['cases'];outcomes=result['outcomes'];need(type(cases) is list and cases and len(cases)==len(outcomes))
    need(result['excluded']==result['heldExcluded']==[] and all(x['entry']==entry and x['entrySha256']==pin for x in cases),'HOLD_BASELINE_NODE_OWNER_ROSTER')
    nonpass=sum(not v.method_terminal(o,c,v.case_key(c),'current') for c,o in zip(cases,outcomes,strict=True))
    need(type(capture['exitCode']) is int and capture['exitCode']==(1 if nonpass else 0),'HOLD_BASELINE_NODE_ACTUAL_STATUS')
    return cases,outcomes,event_raw,nonpass,bridge.normalized_result_digest('node-test',result)


def capture_env(tools,*,verify=True):
    # The two current House/Styx registered owners execute the existing Python
    # helper using process.env.PYTHON. Never fall back to the system Python.
    py=tools['python'];node=tools['node']
    if verify:need(pilot.file_identity(py['path'])==py and pilot.file_identity(node['path'])==node,'HOLD_BASELINE_TOOL_IDENTITY')
    search=os.pathsep.join(dict.fromkeys((str(Path(py['path']).parent),str(Path(node['path']).parent),'/usr/bin','/bin')))
    return {'PATH':search,'PYTHON':py['path']}


def capture(tools,kind,args,workspace,out,deadline):
    need(time.monotonic()+OWNER_DEADLINE<=deadline,'HOLD_BASELINE_WALL_LIMIT')
    exe=tools[kind];additions=capture_env(tools,verify=False)
    # The common process capture already hashes the actual primary binary
    # before/after. Recheck only the separately supplied Python helper here,
    # avoiding two redundant reads of the 127 MB Node binary per owner.
    py=tools['python'];need(pilot.file_identity(py['path'])==py,'HOLD_BASELINE_PYTHON_HELPER_CHANGED')
    result=pilot._process_capture(exe['path'],args,workspace,out,deadline=OWNER_DEADLINE,limit=pilot.LIMIT_RAW,grace=0,additions=additions)
    need(result['executable']==exe and pilot.file_identity(py['path'])==py,'HOLD_BASELINE_EXECUTABLE_CHANGED')
    canonical_save(out/'capture.json',result)
    return result


def capture_with_cleanup(tools,kind,args,workspace,out,deadline,safety,*,progress=None):
    # Sticky from the attempted launch until the existing common capture
    # returns a validated actual owned-process cleanup fact. A missing or
    # malformed returned capture is NOT proof that nothing was launched.
    need(safety['processCleanupConfirmed'] is True,'HOLD_BASELINE_UNCONFIRMED_PROCESS_CLEANUP')
    safety['processCleanupConfirmed']=False
    if progress is not None:progress['capture']='NO_VALIDATED_RETURN'
    result=capture(tools,kind,args,workspace,out,deadline)
    pilot.public_process(result)
    safety['processCleanupConfirmed']=result['cleanupConfirmed'] is True
    observed_capture(progress,result)
    need(safety['processCleanupConfirmed'],'HOLD_BASELINE_UNCONFIRMED_PROCESS_CLEANUP')
    return result


def pin_dependencies(work,side,entry,d):
    pins={};support=d['node']['currentSupportEntries'].get(entry);changed=d['node']['changedOwnerDependencyPins'].get(entry)
    for source in (support,changed):
        if source is not None:pins.update(source['currentSupportSourcePins'])
    for rel,digest in pins.items():
        path=custody.safe_path(rel)
        need(v.sha(v.safe_read(work,path,custody.MAX_FILE))==digest,'HOLD_BASELINE_EXACT_SUPPORT_PIN')
    return pins


def role_baseline(p,candidate,m,tools,side,root,bundle,deadline,toolchain,budget,safety,*,progress=None):
    hold_phase(progress,'ROLE_OPEN',side)
    need(safety['processCleanupConfirmed'] is True and safety['sourceCleanupConfirmed'] is True,'HOLD_BASELINE_UNCONFIRMED_PRIOR_CLEANUP')
    d=descriptor(m,side);role=d['physicalCustodyKind'];out=root/side;out.mkdir(mode=0o700)
    receipt=None;before=None;receipt_sha=None;cleaned=False;safety['sourceCleanupConfirmed']=False
    body_complete=False
    try:
        hold_phase(progress,'ROLE_MATERIALIZE')
        receipt=pilot.prepare_context(p,candidate,m,role);work=receipt.parent/'workspace'
        hold_phase(progress,'ROLE_VERIFY')
        before=pilot.verify_context(p,candidate,m,role,receipt);receipt_sha=v.sha(receipt.read_bytes())
        field=d['pinField'];pins={r['path']:r[field] for r in m['rows'] if r[field] is not None};manifest_rows=v.validate_manifest(m)
        hold_phase(progress,'PY_DISCOVERY_CAPTURE');pyout=out/'python';pyout.mkdir(mode=0o700)
        cap=capture_with_cleanup(tools,'python',['-I','-B',str(HERE/'unit_baseline_capture.py'),'--internal-python-discovery',side,str(work),str(pyout)],work,pyout,deadline,safety,progress=progress)
        hold_phase(progress,'PY_DISCOVERY_VALIDATE')
        cases=python_result(pyout,cap,side,d['python']['entries']);budget[0]+=cap['rawProcessLogBytes']+(pyout/'discovery.json').stat().st_size+(pyout/'capture.json').stat().st_size
        need(budget[0]<=TOTAL_LIMIT,'HOLD_BASELINE_PRIVATE_RAW_LIMIT')
        if progress is not None:progress['discovered'][side]=True
        changed={r['path']:r['id'] for r in v.load_transition_policy()['paths']};evidence={};owner_rows=[]
        for ordinal,entry in enumerate(d['node']['entries']):
            hold_phase(progress,'NODE_DEPENDENCY_PRE');child=out/f'node-{ordinal:03d}';child.mkdir(mode=0o700)
            deps=pin_dependencies(work,side,entry,d)
            hold_phase(progress,'NODE_CAPTURE')
            cap=capture_with_cleanup(tools,'node',[str(NODE),side,str(ordinal),str(work),str(child)],work,child,deadline,safety,progress=progress)
            hold_phase(progress,'NODE_VALIDATE');observed,results,event,nonpass,normalized=node_result(child,cap,entry,pins[entry])
            hold_phase(progress,'NODE_DEPENDENCY_POST');need(pin_dependencies(work,side,entry,d)==deps)
            hold_phase(progress,'NODE_LEDGER');cases.extend(observed);budget[0]+=len(event)+cap['rawProcessLogBytes']+(child/'result.json').stat().st_size+(child/'capture.json').stat().st_size
            need(budget[0]<=TOTAL_LIMIT,'HOLD_BASELINE_PRIVATE_RAW_LIMIT')
            owner_rows.append({'entry':entry,'ordinal':ordinal,'cases':len(observed),'nonpasses':nonpass,'eventLogSha256':v.sha(event),'normalizedResultSha256':normalized,'captureSha256':v.sha((child/'capture.json').read_bytes())})
            if entry in changed:
                ident=changed[entry];need(ident not in evidence)
                budget[0]+=len(event);need(budget[0]<=TOTAL_LIMIT,'HOLD_BASELINE_PRIVATE_RAW_LIMIT')
                pilot.save(bundle/'baseline-logs'/f'{side}-{ident}.log',event)
                evidence[ident]={'id':ident,'entry':entry,'entrySha256':pins[entry],'rawLogSha256':v.sha(event),'outcomes':results}
            if progress is not None:progress['completed'][side]=ordinal+1
        hold_phase(progress,'ROLE_INVENTORY');policy=v.load_transition_policy()['paths'];need(set(evidence)=={r['id'] for r in policy})
        after=pilot.verify_context(p,candidate,m,role,receipt)
        need(v.canonical(before)==v.canonical(after) and v.sha(receipt.read_bytes())==receipt_sha,'HOLD_BASELINE_SOURCE_CUSTODY')
        inventory={'schema':'pilotsuite-normal-unit-method-inventory/3','role':side+'-paired','source':m[side],'manifestSha256':v.MANIFEST_SHA,
                   'toolchain':toolchain,'contextInventorySha256':before['inventorySHA256'],'cases':cases,'changedSourceEvidence':[evidence[r['id']] for r in policy]}
        v.validate_inventory(inventory,m,manifest_rows,v.MANIFEST_SHA,side)
        info={'side':side,'physicalCustodyKind':role,'before':before,'after':after,'receiptSha256':receipt_sha,'pythonOwnerCount':len(d['python']['entries']),
              'pythonMethodExecution':False,'nodeOwnerCount':len(owner_rows),'nodeOwners':owner_rows,'methodInventoryCount':len(cases),'pythonDiscoveryCaptureSha256':v.sha((pyout/'capture.json').read_bytes())}
        body_complete=True
    finally:
        # Keep the first failed acquisition stage across the existing finally.
        # Only a wholly returned role body can fail first at source cleanup.
        if body_complete:hold_phase(progress,'ROLE_SOURCE_CLEANUP')
        # Never change/remove a source workspace beneath a possibly live
        # process. Even a confirmed-clean process must have exact source
        # custody reverified before owned deletion. Preserve any uncertainty
        # and the first actual raw failure; do not launch the next role.
        if receipt is not None and before is not None and safety['processCleanupConfirmed'] is True:
            try:
                observed_after=pilot.verify_context(p,candidate,m,role,receipt)
                need(v.canonical(observed_after)==v.canonical(before) and v.sha(receipt.read_bytes())==receipt_sha,'HOLD_BASELINE_SOURCE_BEFORE_CLEANUP')
                custody.remove_owned(receipt.parent);cleaned=not receipt.parent.exists() and not receipt.parent.is_symlink()
            except (ValueError,TypeError,KeyError,OSError,RuntimeError,pilot.subprocess.SubprocessError):cleaned=False
        safety['sourceCleanupConfirmed']=cleaned
    need(cleaned,'HOLD_BASELINE_SOURCE_CLEANUP');info['sourceCleanupConfirmed']=True
    hold_phase(progress,'ROLE_RECEIPTS');canonical_save(bundle/f'{side}.json',inventory);canonical_save(out/'role-capture.json',info)
    return inventory,info


def logs_for(bundle):
    policy=v.load_transition_policy()['paths'];names=[side+'-'+r['id'] for side in SIDES for r in policy]
    need(len(names)==10 and {x.name for x in (bundle/'baseline-logs').iterdir()}=={n+'.log' for n in names})
    return {n:v.safe_read(bundle,'baseline-logs/'+n+'.log',v.LIMIT_LOG) for n in names}


def verify_baseline_logs(bundle,m,legacy,current):
    logs=logs_for(bundle);seal={'changedBaselineLogs':{side:{r['id']:v.sha(logs[side+'-'+r['id']]) for r in v.load_transition_policy()['paths']} for side in SIDES}}
    indexes={side:v.validate_inventory(inv,m,v.validate_manifest(m),v.MANIFEST_SHA,side) for side,inv in zip(SIDES,(legacy,current),strict=True)}
    counts=v.verify_changed_baseline_event_logs(legacy,current,seal,logs)
    red,known=v.transition_baselines({'legacy':legacy,'candidate':current},indexes,v.load_transition_policy()['paths'],seal)
    return {'changedBaselineLogs':seal['changedBaselineLogs'],'actualRawCounts':counts,'unexpectedChangedBaselineNonpasses':red,'knownHistoricalDiagnosticRed':known}


def bind_captured_plan(bundle,plan_raw,preseal_raw,expected_preseal_sha):
    """Existing bridge only; trusted preseal is supplied by independent custody.

    This is no autonomous assignment or seal generator. Raw files remain
    private and the bridge itself never authorizes gate/release acceptance.
    """
    bundle=pilot.private_dir(Path(bundle));raws=[v.safe_read(bundle,k,v.LIMIT_JSON) for k in ('entrypoints.json','legacy.json','candidate.json')]
    return bridge.bind_exact_plan(*raws,plan_raw,preseal_raw,expected_preseal_sha,logs_for(bundle))


def source_scratch_stat(sources):
    # Path.exists/is_symlink may hide metadata errors (including on the
    # qualified Python). Only FileNotFoundError proves absence here.
    try:return sources.lstat()
    except FileNotFoundError:return None


def capture_baselines(out):
    progress=new_progress()
    try:
        return _capture_baselines(out,progress)
    except Exception:
        # A diagnostic write failure cannot replace the original exception.
        try:print(hold_line(progress),file=sys.stderr)
        except Exception:pass
        raise


def _capture_baselines(out,progress):
    pilot.qualified_python();hold_phase(progress,'SOURCE_RECHECK');p=contract.load();candidate,m=exact_source(p)
    hold_phase(progress,'FRESH_SCRATCH');out=pilot.private_dir(Path(out))
    need(not any(out.iterdir()) and out not in (ROOT,*ROOT.parents) and ROOT not in out.parents,'HOLD_BASELINE_FRESH_OUTSIDE_SCRATCH')
    hold_phase(progress,'PRIVATE_BUNDLE');deadline=time.monotonic()+WALL_LIMIT;bundle=out/'bundle';bundle.mkdir(mode=0o700);(bundle/'baseline-logs').mkdir(mode=0o700);sources=out/'source-scratch';sources.mkdir(mode=0o700)
    pilot.save(bundle/'entrypoints.json',MANIFEST.read_bytes());before=tempfile.tempdir;tempfile.tempdir=str(sources)
    safety={'processCleanupConfirmed':True,'sourceCleanupConfirmed':True};progress['safety']=safety
    scratch_removed=False
    try:
        # qualify_tools itself stops between its exact probes on any RED.
        # A raised/unknown return cannot authorize later launches or cleanup.
        hold_phase(progress,'TOOLCHAIN');safety['processCleanupConfirmed']=False;progress['capture']='NO_VALIDATED_RETURN'
        tools=pilot.qualify_tools(out);tools_sha=canonical_save(out/'toolchain.json',tools)
        for probe in ('pythonProbe','nodeProbe'):pilot.public_process(tools[probe]);need(pilot.process_ok(tools[probe]),'HOLD_BASELINE_TOOLCHAIN_CLEANUP')
        safety['processCleanupConfirmed']=True;progress['capture']='ZERO'
        # Same actual toolchain, independently exercise existing inert producer
        # lifecycle canaries; never repeat the six fixed product-source pilot.
        for name,kind,argv in (('python-producer','python',['-B',str(ROOT/'scripts/normal_unit_gate_preview/test_produce_unittest.py')]),('node-producer','node',[str(ROOT/'scripts/normal_unit_gate_preview/test_produce_node.cjs')])):
            hold_phase(progress,'INERT_PYTHON' if kind=='python' else 'INERT_NODE')
            child=out/name;child.mkdir(mode=0o700);art=child/'artifacts';art.mkdir(mode=0o700)
            c=capture_with_cleanup(tools,kind,[*argv,str(art)],ROOT,child,deadline,safety,progress=progress);need(pilot.process_ok(c),'HOLD_BASELINE_PRODUCER_CANARY')
        hold_phase(progress,'TOOLCHAIN_BIND');env=capture_env(tools);toolchain={'pythonVersion':tools['pythonVersion'],'nodeVersion':'v'+tools['nodeVersion'],'environmentSha256':v.digest({'executables':{k:tools[k] for k in ('python','node')},'dependencies':tools['dependencies'],'fixedEnv':env,'profile':'existing-private-baseline-capture-v1'})}
        budget=[0];pairs=[role_baseline(p,candidate,m,tools,side,out,bundle,deadline,toolchain,budget,safety,progress=progress) for side in SIDES]
        hold_phase(progress,'TEN_BASELINE_LOGS','none');legacy,current=(x[0] for x in pairs);proof=verify_baseline_logs(bundle,m,legacy,current)
        hold_phase(progress,'FINAL_SOURCE');need(exact_source(p)==(candidate,m),'HOLD_BASELINE_COMMITTED_SOURCE_CHANGED')
        hold_phase(progress,'SOURCE_SCRATCH');need(safety['processCleanupConfirmed'] is True and safety['sourceCleanupConfirmed'] is True,'HOLD_BASELINE_SOURCE_CLEANUP')
        # An attempted outer removal is unconfirmed until exact absence.
        # A failed check/removal must not authorize a retry in the finally.
        safety['sourceCleanupConfirmed']=False
        observed=source_scratch_stat(sources)
        need(observed is not None and stat.S_ISDIR(observed.st_mode) and not any(sources.iterdir()),'HOLD_BASELINE_SOURCE_CLEANUP')
        sources.rmdir();need(source_scratch_stat(sources) is None,'HOLD_BASELINE_SOURCE_CLEANUP')
        scratch_removed=True;safety['sourceCleanupConfirmed']=True
        # Retain exact inventory/raw bytes for the same caller and separate
        # reviewed plan; not an actual normal receipt or any skipped credit.
        hold_phase(progress,'SUMMARY');all_nonpasses={x[1]['side']:sum(o['nonpasses'] for o in x[1]['nodeOwners']) for x in pairs}
        status='BASELINE_INVENTORIES_RETAINED_WITH_RED_PLAN_HOLD' if sum(all_nonpasses.values())>proof['knownHistoricalDiagnosticRed'] or proof['unexpectedChangedBaselineNonpasses'] else 'BASELINE_INVENTORIES_PRIVATE_PLAN_REQUIRED'
        summary={'status':status,'actualNodeBaselineNonpasses':all_nonpasses,'candidateCommit':candidate,'candidateTree':pilot.closed_commit_tree(candidate),'manifestSha256':v.MANIFEST_SHA,
                 'physicalRoleInventorySha256':{x[1]['side']:x[1]['before']['inventorySHA256'] for x in pairs},'roleCaptureSha256':{side:v.sha((out/side/'role-capture.json').read_bytes()) for side in SIDES},
                 'inventorySha256':{side:v.sha((bundle/f'{side}.json').read_bytes()) for side in SIDES},'toolchainSha256':tools_sha,'privateRawBytes':budget[0],'tenBaselineEventLogs':proof,
                 'processCleanupConfirmed':True,'sourceCleanupConfirmed':True,'sourceScratchRemoved':True,'normalGateAuthorized':False,'releaseAuthorized':False,'methodPlanQualified':False,'actualFullUnitParity':False}
        canonical_save(out/'baseline-capture.json',summary)
        return summary
    finally:
        tempfile.tempdir=before
        # No raw deletion here. A missing cleanup proof or residual source is
        # preserved for the actual caller; only a proven-clean EMPTY owned
        # source directory may be removed (success already removed it).
        if not scratch_removed:
            # This path can only follow a failed body. Preserve that first
            # exception even if the existing empty-directory cleanup fails.
            # Uncertain or retained outer scratch is not confirmed cleanup.
            safe=safety['processCleanupConfirmed'] is True and safety['sourceCleanupConfirmed'] is True
            safety['sourceCleanupConfirmed']=False
            if safe:
                try:
                    observed=source_scratch_stat(sources)
                    if observed is not None and stat.S_ISDIR(observed.st_mode) and not any(sources.iterdir()):
                        sources.rmdir();observed=source_scratch_stat(sources)
                    safety['sourceCleanupConfirmed']=observed is None
                except Exception:pass


def main():
    parser=argparse.ArgumentParser(description=__doc__);mode=parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--capture-baselines',metavar='PRIVATE_EMPTY_DIRECTORY');mode.add_argument('--internal-python-discovery',nargs=3,help=argparse.SUPPRESS);a=parser.parse_args()
    try:
        if a.internal_python_discovery:return python_discovery_child(*a.internal_python_discovery)
        s=capture_baselines(a.capture_baselines)
        print('UNIT_BASELINE_PRIVATE_INVENTORIES: '+s['status']+'; ten actual raw logs retained; reviewed method-plan and runtime acceptance HOLD.')
        return 1  # explicit HOLD, even completed baseline is not Unit gate acceptance
    except Exception:
        # Do not echo raw test exceptions, private paths or environment.
        # Captured process bytes stay with the caller for exact diagnosis.
        print('HOLD_UNIT_BASELINE_SOURCE_OR_PROCESS_QUALIFICATION',file=sys.stderr);return 1

if __name__=='__main__':raise SystemExit(main())
