#!/usr/bin/env python3
"""Finite review-only projection of actual private Unit baseline observations.

No raw test logs, names, absolute paths, environment or private evidence are
printed. The projected case keys are for independent source/assignment review,
not execution permits, a plan, a preseal, or any Unit/release acceptance.
"""
from __future__ import annotations
import argparse
from collections import Counter,defaultdict
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parent))
import unit_baseline_capture as baseline

v=baseline.v
pilot=baseline.pilot
need=pilot.need
ROOT=baseline.ROOT
HERE=baseline.HERE
SCHEMA='pilotsuite-unit-method-roster-qualification/1'
MARK='UNIT_ROSTER_QUALIFICATION '
END='UNIT_ROSTER_QUALIFICATION_END '
DISCOVERY='DISCOVERED_NOT_EXECUTED'
CHUNK_CASES=64
MAX_LINE=64*1024
MAX_PUBLIC_BYTES=8*1024*1024
# Closed, source-defined failure boundaries only. No exception-derived label.
HOLD_PHASES=('RUN_IDENTITY','SOURCE_GUARD','BASELINE_CAPTURE','ROSTER_PROJECTION',
             'ROW_PRINT','HEADER_PRINT','STDOUT_FLUSH','CLEANUP_HANDOFF')


def guard(p):
    candidate,m=baseline.exact_source(p)
    for path in (HERE/'unit_baseline_qualification.py',HERE/'test_unit_baseline_qualification.py'):
        rel=path.relative_to(ROOT).as_posix()
        need(path.resolve()==path and path.read_bytes()==pilot.archive_git._git(ROOT,'show',candidate+':'+rel).stdout,'HOLD_QUALIFICATION_COMMITTED_SOURCE')
    return candidate,m


def case_projection(c,paths,side,index,outcome=None):
    # The actual inventory and terminal ledger are already independently
    # checked by their existing validators before reaching this projector.
    # Check every public relative path/pin again against the finite manifest.
    need(side in baseline.SIDES and type(index) is int and 0<=index<200000)
    v.keys(c,('entry','entrySha256','declared','declaredSha256','identity'))
    field='legacySha256' if side=='legacy' else 'currentSha256'
    for name,pin in (('entry','entrySha256'),('declared','declaredSha256')):
        path=v.path_string(c[name]);need(path in paths and paths[path][field]==v.hex64(c[pin]))
    kind=paths[c['entry']]['kind'];need(kind==paths[c['declared']]['kind'] and kind in ('python-unittest','node-test'))
    ident=c['identity'];key=v.case_key(c)
    item={'key':key,'declared':c['declared'],'declaredSha256':c['declaredSha256'],'identitySha256':v.digest(ident),
          'inventoryIndex':index,'ordinal':v.positive(ident['ordinal'])}
    if kind=='python-unittest':
        v.keys(ident,('caseId','ordinal'));v.bounded_text(ident['caseId']);need(outcome is None)
        item.update(identityNameSha256=v.digest(ident['caseId']),terminal=DISCOVERY)
    else:
        v.keys(ident,('names','line','column','ordinal'));need(type(ident['names']) is list and 0<len(ident['names'])<=64)
        for name in ident['names']:v.bounded_text(name,2048)
        # The names may be dynamically constructed. Never publish them even
        # where they came from an apparently public synthetic test source.
        v.method_terminal(outcome,c,key,'current')
        item.update(identityNameSha256=v.digest(ident['names']),line=v.positive(ident['line'],1000000),column=v.positive(ident['column'],8192),terminal=outcome['outcome'])
    return item


def owner_chunks(side,entry,pin,kind,cases,normalized):
    need(side in baseline.SIDES and v.path_string(entry)==entry and v.hex64(pin)==pin and kind in ('python-unittest','node-test'))
    need(type(cases) is list and cases and len(cases)<=200000)
    common={'schema':SCHEMA,'side':side,'entry':entry,'entrySha256':pin,'kind':kind,
            'ownerCaseCount':len(cases),'ownerCaseRosterSHA256':v.digest([c['key'] for c in cases]),'normalizedResultSha256':normalized}
    if kind=='python-unittest':need(normalized is None and all(c['terminal']==DISCOVERY for c in cases))
    else:need(v.hex64(normalized)==normalized and all(c['terminal'] in v.TERMINALS for c in cases))
    # Nothing from raw data except the allowlisted enum, source hashes and
    # numeric coordinates reaches the public finite schema.
    common['terminalCounts']=dict(sorted(Counter(c['terminal'] for c in cases).items()))
    chunks=(len(cases)+CHUNK_CASES-1)//CHUNK_CASES
    return [{**common,'chunkIndex':i,'chunkCount':chunks,'cases':cases[i*CHUNK_CASES:(i+1)*CHUNK_CASES]} for i in range(chunks)]


def get_exact_doc(root,name,expected):
    raw,obj=baseline.read_canonical(root,name);need(v.sha(raw)==v.hex64(expected),'HOLD_QUALIFICATION_PRIVATE_CUSTODY');return obj


def process_fact(child,expected_capture_sha):
    return get_exact_doc(child,'capture.json',expected_capture_sha)


def role_projection(out,summary,m,side,inventory):
    descriptor=baseline.descriptor(m,side);root=out/side
    info=get_exact_doc(root,'role-capture.json',summary['roleCaptureSha256'][side]);field=descriptor['pinField']
    need(info['side']==side and info['physicalCustodyKind']==descriptor['physicalCustodyKind'] and info['sourceCleanupConfirmed'] is True and info['before']==info['after'])
    need(info['before']['inventorySHA256']==inventory['contextInventorySha256']==summary['physicalRoleInventorySha256'][side] and info['pythonMethodExecution'] is False)
    need(info['pythonOwnerCount']==len(descriptor['python']['entries']) and info['nodeOwnerCount']==len(descriptor['node']['entries']))
    paths=v.validate_manifest(m);observed=v.validate_inventory(inventory,m,paths,v.MANIFEST_SHA,side)
    positions={k:i for i,k in enumerate(observed)};by=defaultdict(list);records=[];all_cases=[]
    pyroot=root/'python';cap=process_fact(pyroot,info['pythonDiscoveryCaptureSha256'])
    pycases=baseline.python_result(pyroot,cap,side,descriptor['python']['entries']);all_cases.extend(pycases)
    for c in pycases:by[c['entry']].append(case_projection(c,paths,side,positions[v.case_key(c)]))
    need(set(by)==set(descriptor['python']['entries']))
    for entry in descriptor['python']['entries']:
        records.extend(owner_chunks(side,entry,paths[entry][field],'python-unittest',by[entry],None))
    changed={r['path']:r['id'] for r in v.load_transition_policy()['paths']};changed_raw={}
    need(type(info['nodeOwners']) is list and len(info['nodeOwners'])==len(descriptor['node']['entries']))
    for i,(entry,record) in enumerate(zip(descriptor['node']['entries'],info['nodeOwners'],strict=True)):
        v.keys(record,('entry','ordinal','cases','nonpasses','eventLogSha256','normalizedResultSha256','captureSha256'))
        need(record['entry']==entry and record['ordinal']==i)
        child=root/f'node-{i:03d}';cap=process_fact(child,record['captureSha256'])
        cases,outcomes,events,red,normalized=baseline.node_result(child,cap,entry,paths[entry][field])
        need(len(cases)==record['cases'] and red==record['nonpasses'] and normalized==record['normalizedResultSha256'] and v.sha(events)==record['eventLogSha256'])
        all_cases.extend(cases);projection=[case_projection(c,paths,side,positions[v.case_key(c)],o) for c,o in zip(cases,outcomes,strict=True)]
        records.extend(owner_chunks(side,entry,paths[entry][field],'node-test',projection,normalized))
        if entry in changed:changed_raw[changed[entry]]=v.sha(events)
    need(all_cases==inventory['cases'] and len(all_cases)==info['methodInventoryCount'],'HOLD_QUALIFICATION_EXACT_ACTUAL_INVENTORY_ORDER')
    need(changed_raw=={x['id']:x['rawLogSha256'] for x in inventory['changedSourceEvidence']})
    return records,{'side':side,'sourceCommit':m[side]['commit'],'sourceTree':m[side]['tree'],'caseCount':len(all_cases),
                    'inventoryCaseRosterSHA256':v.digest(list(observed)),'pythonOwnerCount':info['pythonOwnerCount'],'nodeOwnerCount':info['nodeOwnerCount'],
                    'actualNodeNonpasses':sum(x['nonpasses'] for x in info['nodeOwners']),'pythonExecutionClaimed':False}


def validate_public_projection(records,header,m):
    """Independent closed emission schema; no arbitrary nested raw fields."""
    v.keys(header,('schema','status','candidateCommit','candidateTree','manifestSHA256','appGeneration','roleSummaries','chunkRows','rosterProjectionSHA256',
                   'knownHistoricalDiagnosticRed','unexpectedChangedBaselineNonpasses','normalGateAuthorized','releaseAuthorized','methodPlanQualified','actualFullUnitParity','rawEvidencePrinted'))
    need(header['schema']==SCHEMA and header['status']=='ACTUAL_ROSTER_REVIEW_REQUIRED_NOT_PLAN_OR_GATE' and header['manifestSHA256']==v.MANIFEST_SHA and header['appGeneration']==m['candidate']['appGeneration'])
    need(all(header[k] is False for k in ('normalGateAuthorized','releaseAuthorized','methodPlanQualified','actualFullUnitParity','rawEvidencePrinted')))
    v.hex40(header['candidateCommit']);v.hex40(header['candidateTree']);need(type(header['knownHistoricalDiagnosticRed']) is int and header['knownHistoricalDiagnosticRed']==1);v.nonnegative(header['unexpectedChangedBaselineNonpasses'])
    need(type(records) is list and records and type(header['chunkRows']) is int and header['chunkRows']==len(records) and len(records)<=400000 and header['rosterProjectionSHA256']==v.digest(records))
    need(type(header['roleSummaries']) is list and len(header['roleSummaries'])==2)
    paths=v.validate_manifest(m);cursor=0;known_red=0;unexpected_changed=0
    known_name=v.digest([v.STYX_OLD_FOUR_WAY])
    for side,role in zip(baseline.SIDES,header['roleSummaries'],strict=True):
        v.keys(role,('side','sourceCommit','sourceTree','caseCount','inventoryCaseRosterSHA256','pythonOwnerCount','nodeOwnerCount','actualNodeNonpasses','pythonExecutionClaimed'))
        need(role['side']==side and role['sourceCommit']==m[side]['commit'] and role['sourceTree']==m[side]['tree'] and role['pythonExecutionClaimed'] is False)
        n=v.positive(role['caseCount'],200000);all_items={};keys=set();node_red=0
        d=baseline.descriptor(m,side);field=d['pinField'];need(type(role['pythonOwnerCount']) is int and type(role['nodeOwnerCount']) is int and (role['pythonOwnerCount'],role['nodeOwnerCount'])==baseline.COUNTS[side])
        for kind,entries in (('python-unittest',d['python']['entries']),('node-test',d['node']['entries'])):
            for entry in entries:
                need(cursor<len(records));first=records[cursor];count=v.positive(first['ownerCaseCount'],200000);chunks=(count+CHUNK_CASES-1)//CHUNK_CASES;items=[];ordinals=Counter();prior_index=-1
                common={k:first[k] for k in ('schema','side','entry','entrySha256','kind','ownerCaseCount','ownerCaseRosterSHA256','normalizedResultSha256','terminalCounts','chunkCount')}
                need(common['schema']==SCHEMA and common['side']==side and common['entry']==entry and common['entrySha256']==paths[entry][field] and common['kind']==kind and type(common['chunkCount']) is int and common['chunkCount']==chunks)
                if kind=='python-unittest':need(common['normalizedResultSha256'] is None)
                else:v.hex64(common['normalizedResultSha256'])
                for i in range(chunks):
                    need(cursor<len(records));row=records[cursor];cursor+=1
                    v.keys(row,(*common,'chunkIndex','cases'));need(all(row[k]==value and type(row[k]) is type(value) for k,value in common.items()) and type(row['chunkIndex']) is int and row['chunkIndex']==i)
                    cases=row['cases'];need(type(cases) is list and len(cases)==min(CHUNK_CASES,count-i*CHUNK_CASES))
                    for c in cases:
                        fields=('key','declared','declaredSha256','identitySha256','identityNameSha256','inventoryIndex','ordinal','terminal')+(() if kind=='python-unittest' else ('line','column'))
                        v.keys(c,fields);key=v.hex64(c['key']);v.hex64(c['identitySha256']);v.hex64(c['identityNameSha256']);v.positive(c['ordinal'])
                        declared=v.path_string(c['declared']);need(declared in paths and paths[declared]['kind']==kind and paths[declared][field]==v.hex64(c['declaredSha256']))
                        index=v.nonnegative(c['inventoryIndex'],n-1);need(index>prior_index and index not in all_items and key not in keys);prior_index=index;all_items[index]=key;keys.add(key)
                        base=(declared,c['declaredSha256'],c['identityNameSha256']) if kind=='python-unittest' else (declared,c['declaredSha256'],c['identityNameSha256'],c['line'],c['column'])
                        ordinals[base]+=1;need(c['ordinal']==ordinals[base],'HOLD_QUALIFICATION_OCCURRENCE_ORDINAL')
                        term=c['terminal'];need(type(term) is str and (term==DISCOVERY if kind=='python-unittest' else term in v.TERMINALS))
                        if kind=='node-test':
                            v.positive(c['line'],1000000);v.positive(c['column'],8192);node_red+=term!='pass'
                            if entry in v.CHANGED_ENTRIES:
                                if side=='candidate' and entry==v.STYX_CHANGED and c['identityNameSha256']==known_name:
                                    need(term=='fail','HOLD_QUALIFICATION_KNOWN_STYX_DIAGNOSTIC');known_red+=1
                                elif term!='pass':unexpected_changed+=1
                        items.append(c)
                need(len(items)==count and common['ownerCaseRosterSHA256']==v.digest([c['key'] for c in items]))
                expected=dict(sorted(Counter(c['terminal'] for c in items).items()));need(type(common['terminalCounts']) is dict and common['terminalCounts']==expected and all(type(x) is int for x in common['terminalCounts'].values()))
        need(len(all_items)==n and set(all_items)==set(range(n)) and role['inventoryCaseRosterSHA256']==v.digest([all_items[i] for i in range(n)]) and type(role['actualNodeNonpasses']) is int and role['actualNodeNonpasses']==node_red)
    need(cursor==len(records),'HOLD_QUALIFICATION_FOREIGN_OUTPUT')
    need(known_red==header['knownHistoricalDiagnosticRed']==1 and unexpected_changed==header['unexpectedChangedBaselineNonpasses'],'HOLD_QUALIFICATION_CHANGED_BASELINE_TERMINALS')
    return True


def checked_lines(records,header):
    # Validate all rows and lengths before emitting any qualification text;
    # a truncated/partial roster cannot masquerade as an independent plan.
    raw=[v.canonical(x) for x in records];head=v.canonical(header)
    need(raw and all(len(x)+len(MARK)<=MAX_LINE for x in raw) and len(head)+len(END)<=MAX_LINE,'HOLD_QUALIFICATION_LINE_LIMIT')
    need(sum(len(x)+len(MARK)+1 for x in raw)+len(head)+len(END)+1<=MAX_PUBLIC_BYTES,'HOLD_QUALIFICATION_OUTPUT_LIMIT')
    return raw,head


def project(out,summary):
    # This digest comparison is same-process collection custody only, NOT an
    # independently trusted preseal or external execution authorization.
    out=pilot.private_dir(Path(out));actual=get_exact_doc(out,'baseline-capture.json',v.sha(v.canonical(summary)+b'\n'));need(actual==summary)
    p=baseline.contract.load();candidate,m=guard(p);tree=pilot.closed_commit_tree(candidate)
    need(summary['candidateCommit']==candidate and summary['candidateTree']==tree and summary['manifestSha256']==v.MANIFEST_SHA)
    need(summary['status'] in ('BASELINE_INVENTORIES_PRIVATE_PLAN_REQUIRED','BASELINE_INVENTORIES_RETAINED_WITH_RED_PLAN_HOLD') and all(summary[k] is False for k in ('normalGateAuthorized','releaseAuthorized','methodPlanQualified','actualFullUnitParity')))
    bundle=pilot.private_dir(out/'bundle');need(v.safe_read(bundle,'entrypoints.json',v.LIMIT_JSON)==baseline.MANIFEST.read_bytes())
    inventories={side:get_exact_doc(bundle,side+'.json',summary['inventorySha256'][side]) for side in baseline.SIDES}
    proof=baseline.verify_baseline_logs(bundle,m,inventories['legacy'],inventories['candidate']);need(proof==summary['tenBaselineEventLogs'])
    rows=[];roles=[]
    for side in baseline.SIDES:
        records,role=role_projection(out,summary,m,side,inventories[side]);rows.extend(records);roles.append(role)
    need({x['side']:x['actualNodeNonpasses'] for x in roles}==summary['actualNodeBaselineNonpasses'])
    need(guard(p)==(candidate,m),'HOLD_QUALIFICATION_SOURCE_CHANGED')
    header={'schema':SCHEMA,'status':'ACTUAL_ROSTER_REVIEW_REQUIRED_NOT_PLAN_OR_GATE','candidateCommit':candidate,'candidateTree':tree,'manifestSHA256':v.MANIFEST_SHA,
            'appGeneration':m['candidate']['appGeneration'],'roleSummaries':roles,'chunkRows':len(rows),'rosterProjectionSHA256':v.digest(rows),
            'knownHistoricalDiagnosticRed':proof['knownHistoricalDiagnosticRed'],'unexpectedChangedBaselineNonpasses':proof['unexpectedChangedBaselineNonpasses'],
            'normalGateAuthorized':False,'releaseAuthorized':False,'methodPlanQualified':False,'actualFullUnitParity':False,'rawEvidencePrinted':False}
    validate_public_projection(rows,header,m)
    return checked_lines(rows,header)


def cleanup_run_identity(run_id,run_attempt):
    import re
    need(type(run_id) is str and type(run_attempt) is str and re.fullmatch(r'[1-9][0-9]{0,18}',run_id) and re.fullmatch(r'[1-9][0-9]{0,18}',run_attempt))


def write_cleanup_handoff(out,summary,run_id,run_attempt):
    # Actual qualifier parent writes this only after the complete checked
    # finite projection and stdout flush. It is not a trusted method-plan
    # seal or a normal gate. It permits ONLY the fresh outer owned scratch
    # cleanup, bound to actual source/child cleanup and original receipt.
    out=pilot.private_dir(Path(out));launch=pilot.private_dir(out.parent)
    need(out.name=='evidence' and launch.name.startswith('pilotsuite-unit-roster-launch.'))
    cleanup_run_identity(run_id,run_attempt)
    raw,actual=baseline.read_canonical(out,'baseline-capture.json');need(v.canonical(actual)==v.canonical(summary))
    need(all(actual[k] is True for k in ('processCleanupConfirmed','sourceCleanupConfirmed','sourceScratchRemoved')) and all(actual[k] is False for k in ('normalGateAuthorized','releaseAuthorized','methodPlanQualified','actualFullUnitParity')))
    sources=out/'source-scratch';need(not sources.exists() and not sources.is_symlink())
    for side in baseline.SIDES:
        role=get_exact_doc(out/side,'role-capture.json',actual['roleCaptureSha256'][side]);need(role['sourceCleanupConfirmed'] is True and v.canonical(role['before'])==v.canonical(role['after']))
    tools_raw,tools=baseline.read_canonical(out,'toolchain.json');need(v.sha(tools_raw)==actual['toolchainSha256'])
    for key in ('pythonProbe','nodeProbe'):pilot.public_process(tools[key]);need(pilot.process_ok(tools[key]))
    launch_stat=launch.lstat();evidence_stat=out.lstat()
    handoff={'schema':'pilotsuite-unit-roster-private-cleanup-handoff/1','candidateCommit':actual['candidateCommit'],'runId':run_id,'runAttempt':run_attempt,'toolchainSha256':actual['toolchainSha256'],'roleCaptureSha256':actual['roleCaptureSha256'],'baselineEventProofSha256':v.digest(actual['tenBaselineEventLogs']),'launchIdentity':[launch_stat.st_dev,launch_stat.st_ino],'evidenceIdentity':[evidence_stat.st_dev,evidence_stat.st_ino],'baselineCaptureSha256':v.sha(raw),'processCleanupConfirmed':True,'sourceCleanupConfirmed':True,'sourceScratchRemoved':True,'projectionChecked':True,'normalGateAuthorized':False,'releaseAuthorized':False}
    baseline.canonical_save(out/'unit-roster-cleanup-handoff.json',handoff)


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--qualify-roster',required=True,metavar='PRIVATE_EMPTY_DIRECTORY');parser.add_argument('--cleanup-run-id',required=True);parser.add_argument('--cleanup-run-attempt',required=True);a=parser.parse_args()
    phase=HOLD_PHASES[0];row_print_calls=header_print_calls=0;flush_returned=False
    try:
        cleanup_run_identity(a.cleanup_run_id,a.cleanup_run_attempt)
        phase=HOLD_PHASES[1];guard(baseline.contract.load())
        phase=HOLD_PHASES[2];summary=baseline.capture_baselines(a.qualify_roster)
        phase=HOLD_PHASES[3];rows,header=project(a.qualify_roster,summary)
        phase=HOLD_PHASES[4]
        for line in rows:
            print(MARK+line.decode('ascii'));row_print_calls+=1
        phase=HOLD_PHASES[5];print(END+header.decode('ascii'));header_print_calls=1
        phase=HOLD_PHASES[6];sys.stdout.flush();flush_returned=True
        phase=HOLD_PHASES[7];write_cleanup_handoff(a.qualify_roster,summary,a.cleanup_run_id,a.cleanup_run_attempt)
        return 1  # Review-only qualification; no normal gate credit.
    except Exception:
        print('HOLD_UNIT_ROSTER_QUALIFICATION',file=sys.stderr)
        # These counters describe returned print calls, not delivery, custody
        # or successful projection. checked_lines bounds the actual row list.
        # This marker grants no cleanup, normal or release credit; the
        # existing outer parent proof and owned scratch checks stay required.
        print(f'UNIT_ROSTER_QUALIFICATION_HOLD_STAGE {phase} rowPrintCalls={row_print_calls} headerPrintCalls={header_print_calls} stdoutFlushReturned={int(flush_returned)}',file=sys.stderr)
        return 1

if __name__=='__main__':raise SystemExit(main())
