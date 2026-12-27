#!/usr/bin/env python3
"""Read exact private fixture receipts; print ONLY static identity/status/hash. No raw log data."""
import collections,hashlib,json,re,sys
from pathlib import Path

def require(value):
    if not value: raise ValueError('receipt integrity')

def secondary(lines,spec):
    prefix=spec['prefix']; rows=[json.loads(line[len(prefix):]) for line in lines if line.startswith(prefix)]
    kind=spec['kind']; require(all(type(row) is dict for row in rows))
    if kind=='auth':
        require(len(rows)==2 and [r.get('width') for r in rows]==spec['widths'])
        for row in rows:
            require(set(row)=={'width','ownerless','oneExistingOwner','positiveOverview','module503','returnSameDocument','additionalRead','popup','mutation'})
            require(row['oneExistingOwner'] is True and row['positiveOverview']==2 and row['module503']==1 and row['returnSameDocument'] is True and all(row[x] is False for x in ('additionalRead','popup','mutation')))
            expected=[{'kind':k,'document':1,'fixtureParent':int(k=='bare-frame'),'deliberateRetry':1,'pages':1,'sockets':0,'inventoryModuleRequests':0,'deniedUI':True,'forbiddenRequests':0} for k in ('bare-frame','top-level-invalid-callback')]
            require(row['ownerless']==expected)
    elif kind=='brain':
        require(len(rows)==1);r=rows[0];variant=spec['variant']
        require(r.get('variant')==variant and r.get('declaredRoots')==(14 if variant=='partial' else 13) and r.get('graph') is False)
        assets=r.get('assets'); require(type(assets) is dict and set(assets)=={'staticModules','assetRequests','pending','slotModuleRequests','initialBMetadataRequests'} and all(type(n) is int and n>=0 for n in assets.values()))
        require(assets['pending']==0 and assets['staticModules']>0 and assets['assetRequests']>=assets['staticModules'])
        if variant=='partial':
            require(r=={'variant':'partial','declaredRoots':14,'admittedRoots':13,'geometry':0,'original':0,'graph':False,'assets':{'staticModules':5,'assetRequests':5,'pending':0,'slotModuleRequests':0,'initialBMetadataRequests':0}})
        else:
            require(assets['staticModules']==9 and assets['slotModuleRequests'] in (1,2) and 0<=assets['initialBMetadataRequests']<=3)
            require(r.get('admittedRoots')==13 and r.get('original')==1 and r.get('initialOverview') is True and r.get('poseControls') is True and r.get('overviewRanges',0)>0 and type(r.get('selectedRanges')) is list and len(r['selectedRanges'])==2 and all(type(n) is int and n>0 for n in r['selectedRanges']))
    elif kind=='styx':
        require(rows==[{'width':spec['width'],'oneExistingOwner':True,'menuEntries':2,'localAnswers':2,'freePromptDenied':True,'retiredValueCleared':True,'additionalRead':False,'popup':False,'mutation':False,'provider':False,'chatOpened':False}])
    else: raise ValueError('unsupported secondary proof in this tranche')

def terminal(e, raw):
    try:
        lines=raw.decode('utf-8',errors='strict').splitlines()
        require(all(lines.count(marker)==1 for marker in e['terminalMarkerSubstrings']))
        for spec in e.get('secondaryProof',[]):secondary(lines,spec)
        return True
    except (ValueError,TypeError,KeyError,UnicodeError):return False

def summary(plan,report,rows):
    selected=set(plan['selected']); expected={x['id']:x for x in plan['execution']}; observed={};integrity=True
    for receipt in rows:
        try:
            require(len(receipt)==3);case,code,digest=receipt
            require(case in selected and case not in observed and re.fullmatch(r'[0-9]{1,3}',code) and int(code)<=255 and re.fullmatch(r'[0-9a-f]{64}',digest))
            log=report/(case+'.log');require(log.is_file() and not log.is_symlink());raw=log.read_bytes();require(hashlib.sha256(raw).hexdigest()==digest)
            status=int(code);require(status!=0 or terminal(expected[case],raw));observed[case]=status
        except (ValueError,OSError):integrity=False
    # Unlisted *.log cannot be an exact receipt. A timed-out/missing receipt can only be pending.
    if any(f.stem not in selected for f in report.glob('*.log')):integrity=False
    results=[]
    for x in plan['legacyIdentities']:
        ids=x['executionIds'];failed=[i for i in ids if observed.get(i,0)!=0];pending=[i for i in ids if i not in observed]
        if not integrity:status='HOLD_RECEIPT_INTEGRITY'
        elif failed:status='RED_EXECUTION'
        elif pending:status='HOLD_PENDING_EXECUTION'
        elif x['retiredPremise'] is not None:status='HOLD_SUBSTANTIVE_EQUIVALENCE'
        else:status='COMPONENT_EXACT_PASS_NOT_PRODUCT'
        results.append((x['identity'],status,','.join(failed+pending),','.join(x['remainingHoldIds'])))
    return results,integrity

def stage_for_failure(raw):
    # Only strictly bounded existing public stage/exception tokens; never arbitrary messages, lines, or fixture data.
    matches=re.findall(rb'^Direct stock fixture failed at ([a-z0-9-]{1,80}): ([A-Za-z]{1,32}Error)$',raw,re.M)
    return (' stage='+matches[0][0].decode()+' type='+matches[0][1].decode()) if len(matches)==1 else ''

if __name__=='__main__':
    mode,planfile=sys.argv[1:3];plan=json.loads(Path(planfile).read_text());expected={x['id']:x for x in plan['execution']}
    if mode=='check':
        case,log,code=sys.argv[3:];require(case in plan['selected']);raw=Path(log).read_bytes();status=int(code)
        if status==0 and not terminal(expected[case],raw):status=1
        print(f'[current-diagnostic] {case} exit={status} sha256={hashlib.sha256(raw).hexdigest()}'+(stage_for_failure(raw) if status else ''))
        sys.exit(status)
    if mode=='summary':
        report=Path(sys.argv[3]);rows=[line.split('\t') for line in (report/'receipts.tsv').read_text().splitlines()]
        results,integrity=summary(plan,report,rows)
        for row in results: print('[legacy-hold] '+'\t'.join(row))
        for row in plan['deferredHistoricalMobileSteps']:print('[other-step-hold] '+row['name']+' '+row['status'])
        print('[diagnostic-summary] identities='+str(len(results))+' statuses='+json.dumps(collections.Counter(r[1] for r in results),sort_keys=True)+' receipt_integrity='+str(integrity).lower())
        print('TRANSITION_HOLD: bounded direct evidence is not complete product equivalence or an official gate pass.')
        sys.exit(1)
    raise SystemExit(2)
