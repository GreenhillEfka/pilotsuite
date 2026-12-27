#!/usr/bin/env python3
"""Pure source/receipt tests. No browser, HA, network, subprocess fixture or provider."""
import argparse,collections,copy,hashlib,json,re,shlex,subprocess,tempfile
from pathlib import Path
from receipts import summary,terminal,stage_for_failure,classify,component_phase,tranche_plan
D=Path(__file__).parent
p=json.loads((D/'plan.json').read_text());base=p['baseTree'];by={x['id']:x for x in p['execution']};selected=p['selected']
sha=lambda b:hashlib.sha256(b).hexdigest()
assert p['requiredJobIds']==['test','container','browser','mobile-webkit','source','protocol']
assert len(by)==137 and len(selected)==len(set(selected))==12 and set(selected)<=set(by)
assert set(p['tranches'])=={'a','b'} and p['tranches']['a']['selected']+p['tranches']['b']['selected']==selected
for phase in ('a','b'):
    tranche=tranche_plan(p,phase);assert len(tranche['selected'])==6 and not tranche['componentPhases']
    assert sum(by[x]['timeoutSeconds']+5 for x in tranche['selected'])==p['tranches'][phase]['boundSeconds']==p['selectedMaximumSecondsIncludingKillGrace']==750 < 890
assert p['totalSelectedMaximumSecondsIncludingKillGrace']==1500
assert selected[:6]==['current-320-daily-climate-current-mini-stock','current-1280-daily-vacuum-current-mini-stock','current-320-light-on-current-mini-stock','current-1280-light-on-current-mini-stock','current-320-daily-fan-current-mini-stock','current-1280-daily-fan-current-mini-stock']
assert selected[6:]==['current-320-rules-scenes-current-current-mini-stock','current-1280-rules-scenes-current-current-mini-stock','current-1280-rule-original','current-1280-scene-original','current-1280-rule-original-editor','current-1280-scene-original-editor']

allcases=[c for e in by.values() for c in e['currentCaseIds']];assert len(allcases)==len(set(allcases))==48
selcases=[c for i in selected for c in by[i]['currentCaseIds']];assert len(selcases)==len(set(selcases))==len(selected)
rows=p['legacyIdentities'];assert len(rows)==len({r['identity'] for r in rows})==215 and collections.Counter(r['step'] for r in rows)=={11:1,14:35,15:177,19:2}
assert collections.Counter(bool(r['retiredPremise']) for r in rows)=={True:125,False:90}
assert all(r['executionIds'] and set(r['executionIds'])<=set(by) and r['remainingHoldIds'] and set(r['remainingHoldIds'])<=set(p['remainingHolds']) for r in rows)
assert set(c for r in rows for c in r['currentCaseIds'])==set(allcases)
assert all('scripts/test_legacy_habitus_app_ingress.cjs' not in by[i]['argv'] for i in selected)
commands=[shlex.split(x) for x in (D/'cases.sh').read_text().splitlines() if x.lstrip().startswith('ci_check record_case ')]
assert commands==[['ci_check','record_case',i,str(by[i]['timeoutSeconds']),*by[i]['argv']] for i in selected]
new_independent={r['id'] for r in p['newIndependentCoverage']}
oldgreen={i for i,r in p['actualV6']['receipts'].items() if r['exit']==0}
effect='current-1280-brain-effect-light-current-mini-stock';climate='current-1280-daily-climate-current-mini-stock'
assert len(oldgreen)==6 and set(p['actualV6']['receipts'])-oldgreen=={effect}
assert p['actualV6']['status']=='HISTORICAL_ONLY_NOT_CURRENT_RECEIPTS' and p['actualV6']['receiptLogSHA256']=='45c6b4391d8d82e44bd78b53874ba65076bad7d087b80b27f1f67ebe1b57c624'
assert new_independent=={'current-320-zone-b-condition-original','current-1280-zone-b-condition-original'}
assert not set(selected)&(new_independent|{effect}|oldgreen)
prior7=p['actualV7'];assert prior7['status']=='HISTORICAL_ONLY_NOT_CURRENT_RECEIPTS' and prior7['receiptLogSHA256']=='27426c2dde73b31515a9769c9b6627132d146a9562b228147243c005572992c4'
assert set(prior7['receipts'])==new_independent|{effect} and all(r['exit']==1 for r in prior7['receipts'].values())
assert len(prior7['componentReceipts'])==9 and all(r['exit']==0 and r['status']=='HISTORICAL_ONLY_COMPONENT_NOT_PRODUCT' for r in prior7['componentReceipts'].values())
assert all(x['status']=='HOLD_HISTORICAL_RED_PENDING_CAUSAL_CORRECTION' for x in p['deferredCorrectionHolds'] if x['id'] in prior7['receipts'])
assert p['conditional']=={} and not p['sourceImpactRequalification']
assert p['selectedComponentIdentities']==0 and p['selectedDirectModes']==12
components={c['id'] for v in p['componentPhases'].values() for c in v['cases']}
assert len(components)==9 and components==set(prior7['componentReceipts']) and not set(selected)&components and all(by[c]['group']=='component' and by[c]['oldComponentIds']==['step15:'+c.removeprefix('component-15-')] for c in components)
assert {k:v['boundSeconds'] for k,v in p['componentPhases'].items()}=={'tdz':190,'premises':285}
assert all(re.fullmatch(r'[0-9a-f]{64}',r['patchSHA256']) and set(r['paths'])<=p['pinnedFilesSHA256'].keys() for r in p['reviewedCorrections'])
assert all('PILOTSUITE_QA_FAILURE_RECEIPT=1' in by[i]['argv'] for i in selected)
cases=(D/'cases.sh').read_text();assert 'record_component_phase' not in cases and 'case "$tranche" in' in cases and cases.count('ci_check record_case ')==12
for phase in ('a','b'):
    block=cases.split(' '+phase+')\n',1)[1].split('  ;;',1)[0];assert [shlex.split(line)[2] for line in block.splitlines() if line.strip()]==p['tranches'][phase]['selected']
runner=(D/'run-opt-in.sh').read_text();assert 'completed_status[$id]=$status' in runner and 'HOLD_BUDGET' in runner
assert 'exit 1' in runner and 'component-check' not in runner and '$3 =~ ^(a|b)$' in runner and 'componentPhases' in p

# Exact partial receipt schema from actual producer and verifier, in an inert
# local VM with the source fixture's known 14 roots / 13 admitted / five
# static modules. No browser, Core, process fixture or file/network calls.
helper=subprocess.check_output(['git','show',base+':scripts/app_direct_brain_fixture_helpers.cjs']).decode()
cockpit=subprocess.check_output(['git','show',base+':scripts/test_app_direct_stock_cockpit_browser.cjs']).decode()
assert 'm3Receipt.assets=m3.verifyAssets();' in cockpit
assert "crosslinkTerminal=Object.freeze({width,trustedClicks:4,historyPushes:4,backSteps:4," in cockpit
assert 'direct Zone B journey and trusted Zone ↔ Scenes and Zone ↔ Automationen crosslinks with exact History and Back, no capture or rule detail read or writes, one stock owner, native absent, simulated Supervisor' in cockpit
assert all('--zone-b-condition-original' in by[i]['argv'] for i in new_independent)
assert "console.log('B_CONDITION_ORIGINAL_PROOF '+JSON.stringify(conditionTerminal))" in cockpit
bexpr=re.search(r'conditionTerminal=Object\.freeze\((\{.*?\})\);',cockpit,re.S).group(1)
cross_expr=re.search(r'crosslinkTerminal=Object\.freeze\((\{.*?\})\);',cockpit,re.S).group(1)
# Actual producer expressions evaluated in a local inert JS VM, not a crafted positive.
source_receipt_js="""const vm=require('node:vm');let input='';process.stdin.on('data',x=>input+=x);process.stdin.on('end',()=>{let p=JSON.parse(input),out={};for(const width of [320,1280]){let box={width};vm.createContext(box);vm.runInContext('globalThis.b='+p.b+';globalThis.cross='+p.cross+';',box,{timeout:1000});out[width]={b:box.b,cross:box.cross};}process.stdout.write(JSON.stringify(out));});"""
breceipts=json.loads(subprocess.check_output(['node','-e',source_receipt_js],input=json.dumps({'b':bexpr,'cross':cross_expr}).encode()))

# Deferred direct daily controls and real stock Original/editor modes must use
# the exact complete terminal emitted by their existing source branch. A generic
# width prefix or another mode's successful terminal is not proof of this case.
mode_cases={f'current-{w}-{mode}-current-mini-stock':(w,'--'+mode)
            for w in (320,1280) for mode in ('light-on','daily-fan','rules-scenes-current')}
mode_cases.update({f'current-1280-{mode}':(1280,'--'+mode) for mode in ('rule-original','scene-original','rule-original-editor','scene-original-editor')})
mode_cases.update({'current-320-daily-climate-current-mini-stock':(320,'--daily-climate'),
                   'current-1280-daily-vacuum-current-mini-stock':(1280,'--daily-vacuum')})
start=cockpit.index("    else if(rulesCurrent)console.log('PASS stock Main App '")
end=cockpit.index('\n   }\n  }else{',start)
terminal_source=cockpit[start:end].lstrip().removeprefix('else ')
editor_start=cockpit.index('const editorCases=Object.freeze(');editor_end=cockpit.index('const editorRoute=',editor_start)
# Run only the existing terminal expression and actual immutable editor table in
# an inert VM; no browser, process fixture, provider, or Home Assistant call.
terminal_vm="""const vm=require('node:vm');let input='';process.stdin.on('data',x=>input+=x);process.stdin.on('end',()=>{const p=JSON.parse(input),out={};for(const [id,[width,mode]] of Object.entries(p.cases)){const lines=[],box={width,editorMode:mode,rulesCurrent:mode==='--rules-scenes-current',zoneLabelMode:false,dailyVacuum:mode==='--daily-vacuum',dailyFan:mode==='--daily-fan',dailyClimate:mode==='--daily-climate',oneLight:mode==='--light-on',console:{log:s=>lines.push(s)}};vm.createContext(box);vm.runInContext(p.editor+';globalThis.editorCase=editorCases[editorMode]??null;'+p.terminal,box,{timeout:1000});out[id]=lines;}process.stdout.write(JSON.stringify(out));});"""
actual_mode_markers=json.loads(subprocess.check_output(['node','-e',terminal_vm],input=json.dumps({'cases':mode_cases,'editor':cockpit[editor_start:editor_end],'terminal':terminal_source}).encode()))
assert set(actual_mode_markers)==set(mode_cases)==set(selected) and len(mode_cases)==12
# Actual existing Mini receipt shape and exact current asset roster from source.
# The VM creates only synthetic inert values, never a browser/HA receipt.
mini_constants=cockpit[cockpit.index('const currentMiniPinSource='):cockpit.index('const currentMiniScenePath=')]
mini_audit=cockpit[cockpit.index("const currentMiniSlots='assets/app-panel/brain-anatomy-slots-v1.js'"):cockpit.index('// M6 read-only House overview:')]
mini_expr=re.search(r"console\.log\('STOCK_CURRENT_SINGLETON_MINI '\+JSON\.stringify\((\{anchor:data\.anchor,root:currentMiniRootReceipt\.id,.*?phases:\[\.\.\.currentMiniCounts\]\})\)\);",cockpit,re.S).group(1)
mini_vm="""const vm=require('node:vm');let input='';process.stdin.on('data',x=>input+=x);process.stdin.on('end',()=>{const p=JSON.parse(input),box={data:{anchor:'binary_sensor.direct_fixture_presence'},currentMiniRootReceipt:{id:'a'.repeat(32)},singletonMiniCanvasId:1,observationMode:null,observationReturnMiniCanvasId:null};vm.createContext(box);vm.runInContext(p.constants+p.audit+`;globalThis.currentMiniCounts=new Map([...currentMiniModules.keys(),...currentMiniGeometry.keys(),currentMiniMeta].map(k=>['mini|'+k,1]));currentMiniCounts.set('mini|'+currentMiniSlots,2);currentMiniCounts.set('mini|'+currentMiniMeta,2);if(!currentMiniAudit(currentMiniCounts,'mini'))throw Error('actual audit');globalThis.receipt=`+p.expr,box,{timeout:1000});process.stdout.write(JSON.stringify(box.receipt));});"""
mini_sample=json.loads(subprocess.check_output(['node','-e',mini_vm],input=json.dumps({'constants':mini_constants,'audit':mini_audit,'expr':mini_expr}).encode()))
assert set(mini_sample)=={'anchor','root','mask','selectedDraw','miniCanvas','phases'} and len(mini_sample['phases'])==13
mini_line=lambda x:('STOCK_CURRENT_SINGLETON_MINI '+json.dumps(x)+'\n').encode()
for case_id,(width,mode) in mode_cases.items():
    e=by[case_id];markers=actual_mode_markers[case_id]
    assert len(markers)==1 and markers==e['terminalMarkerSubstrings'],case_id
    assert e['argv']==['env','PILOTSUITE_QA_FAILURE_RECEIPT=1',f'PROBE_WIDTH={width}',f"PILOTSUITE_QA_WEB_GENERATION={p['assetGeneration']}",'node','scripts/test_app_direct_stock_cockpit_browser.cjs','--main-app',mode,'--current-mini-stock'],case_id
    assert e['currentCaseIds']==[f'{width}:{mode} --current-mini-stock'],case_id
    primary=(markers[0]+'\n').encode();raw=primary+mini_line(mini_sample);assert terminal(e,raw) and classify(e,raw,0)==(0,'EXACT_TERMINAL_PROOF')
    prefix=f'PASS stock Main App {width},\n'.encode()
    assert not terminal(e,prefix+mini_line(mini_sample)) and not terminal(e,raw+raw) and not terminal(e,b'prefix '+raw) and not terminal(e,primary.rstrip()+b' suffix\n'+mini_line(mini_sample))
    assert not terminal(e,primary) and classify(e,primary,0)==(1,'SECONDARY_PROOF_MISMATCH')
    for other,different in actual_mode_markers.items():
        if other!=case_id:
            foreign=(different[0]+'\n').encode();assert not terminal(e,foreign+mini_line(mini_sample)) and not terminal(e,raw+foreign),(case_id,other)
    assert not terminal(e,raw+b'DIRECT_FIXTURE_FAILURE {}\n')
    assert classify(e,raw,1)==(1,'PROGRAM_EXIT') and classify(e,raw,124)==(124,'TIMEOUT')
    for bad in [{**mini_sample,'anchor':'foreign'}, {**mini_sample,'root':'SECRET'}, {**mini_sample,'mask':1}, {**mini_sample,'miniCanvas':True}, {**mini_sample,'miniCanvas':9007199254740992}, {**mini_sample,'selectedDraw':[4,5123,204930,False]}, {**mini_sample,'extra':'secret'}, {**mini_sample,'phases':mini_sample['phases'][:-1]}, {**mini_sample,'phases':mini_sample['phases'][:-1]+[mini_sample['phases'][0]]}, {**mini_sample,'phases':[['full-zone|assets/stock-brain.js',1]]+mini_sample['phases'][1:]}, {**mini_sample,'phases':[[mini_sample['phases'][0][0],True]]+mini_sample['phases'][1:]}, {**mini_sample,'phases':[[mini_sample['phases'][0][0],2]]+mini_sample['phases'][1:]}]:
        assert classify(e,primary+mini_line(bad),0)==(1,'SECONDARY_PROOF_MISMATCH')
    assert classify(e,raw+mini_line(mini_sample),0)==(1,'SECONDARY_PROOF_MISMATCH')
    assert classify(e,raw.replace(b'"mask": 8191',b'"mask": 8191, "mask": 8191'),0)==(1,'SECONDARY_PROOF_MISMATCH')
assert all(x in p['telemetrySchema']['STAGES'] for x in ('stock-main-rules','stock-main-scenes'))

producer=re.search(r"return (\{variant:'partial',declaredRoots:m3\.roots\.length,admittedRoots:overviewKeys\.length,geometry:0,original:0,graph:false\});",helper)
assert producer
start=helper.index(' const verifyAssets=()=>{');end=helper.index(' return {mode,roots,included,member,atlas,colors,files,permit,complete,validateRegistry,verifyAssets,',start)
verifier=helper[start:end]
node='''const vm=require('node:vm'),assert=require('node:assert/strict');let input='';process.stdin.on('data',x=>input+=x);process.stdin.on('end',()=>{const p=JSON.parse(input);const names=Array.from({length:5},(_,i)=>'module'+i);const s={assert,mode:'partial',m3:{roots:Array(14)},overviewKeys:Array(13),pending:new Set(),files:new Map(names.map(n=>[n,{kind:'module'}])),requests:new Map(names.map(n=>['module|'+n,1]))};vm.createContext(s);vm.runInContext(p.verifier+';globalThis.receipt='+p.producer+';receipt.assets=verifyAssets();',s,{timeout:1000});process.stdout.write(JSON.stringify(s.receipt));});'''
partial=json.loads(subprocess.check_output(['node','-e',node],input=json.dumps({'verifier':verifier,'producer':producer.group(1)}).encode()))
assert partial=={'variant':'partial','declaredRoots':14,'admittedRoots':13,'geometry':0,'original':0,'graph':False,'assets':{'staticModules':5,'assetRequests':5,'pending':0,'slotModuleRequests':0,'initialBMetadataRequests':0}}
# Expected synthetic receipt bodies only; do not infer actual browser passes.
def sample(e):
    lines=list(e['terminalMarkerSubstrings'])
    for spec in e.get('secondaryProof',[]):
        kind=spec['kind'];prefix=spec['prefix']
        if kind=='auth':
            ownerless=[{'kind':k,'document':1,'fixtureParent':int(k=='bare-frame'),'deliberateRetry':1,'pages':1,'sockets':0,'inventoryModuleRequests':0,'deniedUI':True,'forbiddenRequests':0} for k in ('bare-frame','top-level-invalid-callback')]
            for w in spec['widths']:lines.append(prefix+json.dumps({'width':w,'ownerless':ownerless,'oneExistingOwner':True,'positiveOverview':2,'module503':1,'returnSameDocument':True,'additionalRead':False,'popup':False,'mutation':False}))
        elif kind=='brain' and spec['variant']=='partial':lines.append(prefix+json.dumps(partial))
        elif kind=='brain':lines.append(prefix+json.dumps({'variant':'complete','declaredRoots':13,'admittedRoots':13,'overviewRanges':13,'selectedRanges':[1,1],'initialOverview':True,'poseControls':True,'focusEpoch':'semantic-final-draw-current','original':1,'graph':False,'assets':{'staticModules':9,'assetRequests':40,'pending':0,'slotModuleRequests':2,'initialBMetadataRequests':3}}))
        elif kind=='styx':lines.append(prefix+json.dumps({'width':spec['width'],'oneExistingOwner':True,'menuEntries':2,'localAnswers':2,'freePromptDenied':True,'retiredValueCleared':True,'additionalRead':False,'popup':False,'mutation':False,'provider':False,'chatOpened':False}))
        elif kind=='crosslink':lines.append(prefix+json.dumps(breceipts[str(spec['width'])]['cross']))
        elif kind=='b-condition':lines.append(prefix+json.dumps(breceipts[str(spec['width'])]['b']))
        elif kind=='singleton-mini':lines.append(prefix+json.dumps(mini_sample))
        else:raise AssertionError(kind)
    return ('\n'.join(lines)+'\n').encode()
with tempfile.TemporaryDirectory() as t:
    report=Path(t);receipts=[]
    for i in selected:
        raw=sample(by[i]);assert terminal(by[i],raw)
        if by[i]['terminalMarkerSubstrings']:assert not terminal(by[i],raw.replace(by[i]['terminalMarkerSubstrings'][0].encode(),b'wrong',1));assert not terminal(by[i],raw+by[i]['terminalMarkerSubstrings'][0].encode()+b'\n')
        for spec in by[i].get('secondaryProof',[]):assert not terminal(by[i],raw.replace(spec['prefix'].encode(),b'MISSING ',1))
        (report/(i+'.log')).write_bytes(raw);receipts.append([i,'0',sha(raw)])
    full,ok=summary(p,report,receipts);assert ok and len(full)==215 and sum(r[1]=='COMPONENT_EXACT_PASS_NOT_PRODUCT' for r in full)==0 and all(r[1]!='PASS' for r in full)
    empty,ok=summary(p,report,[]);assert ok and all(r[1]=='HOLD_PENDING_EXECUTION' for r in empty)
    # Actual V8 runtime parser projects exactly one closed tranche. The
    # other tranche and prior V7 component receipts cannot be credited.
    for phase in ('a','b'):
        view=tranche_plan(p,phase);sub=report/phase;sub.mkdir()
        selected_rows=[row for row in receipts if row[0] in view['selected']]
        for row in selected_rows:(sub/(row[0]+'.log')).write_bytes((report/(row[0]+'.log')).read_bytes())
        result,ok=summary(view,sub,selected_rows);assert ok and len(result)==215 and not any(r[1] in ('PASS','COMPONENT_EXACT_PASS_NOT_PRODUCT') for r in result)
        foreign=next(row for row in receipts if row[0] not in view['selected']);result,ok=summary(view,sub,selected_rows+[foreign]);assert not ok and all(r[1]=='HOLD_RECEIPT_INTEGRITY' for r in result)
        result,ok=summary(view,sub,selected_rows,[['tdz','1','a'*64]],'b'*40);assert not ok
    bad=[receipts[0].copy(),*receipts[1:]];bad[0][2]='a'*64
    for corrupted in [bad,receipts+[receipts[0]],receipts+[['unknown','0','a'*64]]]:
        result,ok=summary(p,report,corrupted);assert not ok and all(r[1]=='HOLD_RECEIPT_INTEGRITY' for r in result)
    # Missing log/digest does not produce any component green.
    first=report/(receipts[0][0]+'.log');original=first.read_bytes();first.unlink();r,ok=summary(p,report,receipts);assert not ok
    first.write_bytes(original);bad=[receipts[0].copy(),*receipts[1:]];bad[0][1]='124';result,ok=summary(p,report,bad);assert ok and any(r[1]=='RED_EXECUTION' for r in result)
    # Matching digest but missing primary/secondary markers is still invalid.
    first.write_bytes(b'wrong mode\n');bad=[receipts[0].copy(),*receipts[1:]];bad[0][2]=sha(first.read_bytes());result,ok=summary(p,report,bad);assert not ok
# Component layer uses finite per-case receipts from the existing scheduler,
# phase hash custody and the intentional aggregate HOLD. No raw child output.
COMPONENT_CANDIDATE='b'*40
def sample_phase(phase,failed=None):
    spec=p['componentPhases'][phase];cs=spec['cases'];prov=p['latestCumulativeSourceV7']
    lines=[f"[retained-first9-source] candidate={COMPONENT_CANDIDATE} base={prov['selectorBaseTree']} manifest={prov['first9ManifestSHA256']} phase={phase} maximum_seconds={spec['boundSeconds']} loader=paired-synthetic-comparison HOLD_NO_RUNTIME_RECEIPT"]
    for r in cs:
        label=r['label'];status=1 if label==failed else 0
        lines+= [f'[acceptance-duration] case={label} elapsed_seconds=2 exit={status}',
                 f'[retained-first9-receipt] phase={phase} case={label} exit={status} sha256='+sha(label.encode())]
    aggregate=int(failed is not None)
    lines += [f'[acceptance-shards] processes=2 completed={len(cs)} expected={len(cs)} elapsed_seconds=6 exit={aggregate}',
              f'[retained-first9] phase={phase} component_exit={aggregate} HOLD_PARTIAL_NORMAL_GATE; no full acceptance claim']
    return ('\n'.join(lines)+'\n').encode()
with tempfile.TemporaryDirectory() as t:
    report=Path(t);(report/'component').mkdir();phase_rows=[]
    for phase in p['componentPhases']:
        raw=sample_phase(phase);(report/'component'/f'{phase}.log').write_bytes(raw);phase_rows.append([phase,'1',sha(raw)])
        observed=component_phase(p,phase,raw,1,COMPONENT_CANDIDATE);assert len(observed)==len(p['componentPhases'][phase]['cases']) and not any(v[0] for v in observed.values())
    result,ok=summary(p,report,[],phase_rows,COMPONENT_CANDIDATE);assert ok and sum(x[1]=='COMPONENT_EXACT_PASS_NOT_PRODUCT' for x in result)==9 and all(x[1]!='PASS' for x in result)
    for malformed in [phase_rows+[phase_rows[0]], [[phase_rows[0][0],'0',phase_rows[0][2]],phase_rows[1]], [[phase_rows[0][0],'1','a'*64],phase_rows[1]]]:
        result,ok=summary(p,report,[],malformed,COMPONENT_CANDIDATE);assert not ok and all(x[1]=='HOLD_RECEIPT_INTEGRITY' for x in result)
    phase='tdz';raw=sample_phase(phase);label=p['componentPhases'][phase]['cases'][0]['label'];premises_row=next(r for r in phase_rows if r[0]=='premises')
    for malformed in [raw.replace(label.encode(),b'unknown',1),raw+raw.splitlines()[2]+b'\n',raw.replace(b'HOLD_PARTIAL_NORMAL_GATE',b'PASS'),raw.replace(b'completed=4',b'completed=3'),raw.replace(COMPONENT_CANDIDATE.encode(),b'c'*40,1),raw.replace(b'elapsed_seconds=2 exit=0',b'elapsed_seconds=2 exit=1',1)]:
        (report/'component/tdz.log').write_bytes(malformed);result,ok=summary(p,report,[],[[phase,'1',sha(malformed)],premises_row],COMPONENT_CANDIDATE);assert not ok
    red=sample_phase(phase,label);(report/'component/tdz.log').write_bytes(red);result,ok=summary(p,report,[],[[phase,'1',sha(red)],premises_row],COMPONENT_CANDIDATE)
    assert ok and any(x[0]=='step15:'+label and x[1]=='RED_EXECUTION' for x in result)
for i in new_independent:
    raw=sample(by[i]);assert terminal(by[i],raw)
    for wrong in (raw.replace(b'"traceCount": 0',b'"traceCount": 1'),raw.replace(b'"currentActivityInferred": false',b'"currentActivityInferred": true'),raw.replace(b'"noReplay": true',b'"noReplay": 1'),raw.replace(b'"metadataReads": 2',b'"metadataReads": 2, "metadataReads": 2')):
        assert wrong!=raw and classify(by[i],wrong,0)==(1,'SECONDARY_PROOF_MISMATCH')
e=by['current-320-brain-partial'];prefix='M3_BRAIN_PROOF ';marker=e['terminalMarkerSubstrings'][0];assert terminal(e,(marker+'\n'+prefix+json.dumps(partial)+'\n').encode())
for bad in [{**partial,'declaredRoots':13},{**partial,'admittedRoots':12},{k:v for k,v in partial.items() if k!='assets'},{**partial,'assets':{**partial['assets'],'pending':1}},{**partial,'assets':{**partial['assets'],'slotModuleRequests':1}},{**partial,'assets':{**partial['assets'],'initialBMetadataRequests':1}},{**partial,'assets':{**partial['assets'],'assetRequests':0}}]:
    assert not terminal(e,(marker+'\n'+prefix+json.dumps(bad)+'\n').encode())
# Current telemetry accepts only closed source values and bounded source locations.
case='current-320-brain-complete';vacuum='current-320-daily-vacuum-current-mini-stock'
assert stage_for_failure(b'Direct stock fixture failed at stock-main-zones: Error\nsecret raw\n',p,case)==' telemetry=legacy stage=stock-main-zones type=Error'
assert stage_for_failure(b'Direct stock fixture failed at privacy-private: Error\n',p,case)==' telemetry=invalid'
assert stage_for_failure(b'URL and private details\n',p,case)==' telemetry=missing'
r={'version':1,'stage':'stock-main-current-mini','phase':'body','error':'TimeoutError','category':'TIMEOUT','location':{'file':'COCKPIT','line':1,'column':2},'substep':None,'frameReason':None,'poseReason':None,'httpReason':None,'miniSubstep':'mini-canvas-visible','miniDenial':{'kind':'slots-module','reason':'count','phase':'mini','count':1,'limit':1}}
emit=lambda r:(b'DIRECT_FIXTURE_FAILURE '+json.dumps(r).encode()+b'\n')
assert stage_for_failure(emit(r)+b'secret raw',p,climate)==' telemetry=stage=stock-main-current-mini,phase=body,type=TimeoutError,category=TIMEOUT,loc=COCKPIT:1:2,miniSubstep=mini-canvas-visible,miniDenial=slots-module:count:mini:1:1'
selection={**r,'stage':'stock-main-selection','miniSubstep':'selection-temperature-open','miniDenial':{'kind':'sensor-history-module','reason':'count','phase':'selection','count':1,'limit':1}}
assert stage_for_failure(emit(selection),p,climate)==' telemetry=stage=stock-main-selection,phase=body,type=TimeoutError,category=TIMEOUT,loc=COCKPIT:1:2,miniSubstep=selection-temperature-open,miniDenial=sensor-history-module:count:selection:1:1'
for corrupt in ({**selection['miniDenial'],'kind':'slots-module'},{**selection['miniDenial'],'phase':'mini'},{**selection['miniDenial'],'count':2},{**selection['miniDenial'],'limit':2}):
    assert stage_for_failure(emit({**selection,'miniDenial':corrupt}),p,climate)==' telemetry=invalid'
for corrupt in [{**r,'stage':'private-secret'}, {**r,'rawMessage':'private-secret'}, {**r,'location':{'file':'/secret/COCKPIT','line':1,'column':2}}, {**r,'location':{'file':'COCKPIT','line':99999,'column':2}}, {**r,'miniDenial':{**r['miniDenial'],'reason':'private-secret'}}, {**r,'miniDenial':{**r['miniDenial'],'count':True}}]:
    assert stage_for_failure(emit(corrupt),p,climate)==' telemetry=invalid'
m5_values=[v for v in p['telemetrySchema']['SUBSTEPS'] if v.startswith('m5-trace-')]
assert set(m5_values)=={'m5-trace-denied','m5-trace-owner-proof','m5-trace-wire-missing','m5-trace-reply-missing','m5-trace-module-missing','m5-trace-module-pending','m5-trace-probe-unavailable','m5-trace-surface-retired','m5-trace-effect-retired','m5-trace-effect-present','m5-trace-historical-only','m5-trace-unconfirmed','m5-trace-pending','m5-trace-other'}
for sub in m5_values:
    trace={**r,'stage':'m5-trace','phase':'body','substep':sub,'miniSubstep':None,'miniDenial':None}
    assert f',substep={sub}' in stage_for_failure(emit(trace),p,effect)
    assert stage_for_failure(emit({**trace,'phase':'cleanup'}),p,effect)==' telemetry=invalid'
    assert stage_for_failure(emit({**trace,'stage':'stock-main-selection'}),p,effect)==' telemetry=invalid'
assert stage_for_failure(emit(r)*2,p,climate)==' telemetry=invalid'
assert stage_for_failure(emit(r)+emit({**r,'phase':'cleanup'}),p,climate).count('phase=')==2
assert stage_for_failure(b'Direct vacuum Core fixture failed at enum-mask\n',p,vacuum)==' telemetry=missing core_phase=enum-mask'
assert stage_for_failure(b'Direct vacuum Core fixture failed at private-secret\n',p,vacuum)==' telemetry=missing core_phase=invalid'
assert stage_for_failure(b'Direct vacuum Core fixture failed at enum-mask\n'*2,p,vacuum)==' telemetry=missing core_phase=invalid'
assert stage_for_failure(b'Direct vacuum Core fixture failed at enum-mask\n',p,case)==' telemetry=missing'
assert classify(by[case],sample(by[case]),0)==(0,'EXACT_TERMINAL_PROOF')
for i in ('current-320-zone-b-crosslinks','current-1280-zone-b-crosslinks'):
    raw=sample(by[i]);assert terminal(by[i],raw)
    for wrong in (raw.replace(b'"trustedClicks": 4',b'"trustedClicks": 3'), raw.replace(b'"sameZone": true',b'"sameZone": 1'), raw.replace(b'"configuredBranchWaitProven": false',b'"configuredBranchWaitProven": true')):
        assert wrong!=raw and classify(by[i],wrong,0)==(1,'SECONDARY_PROOF_MISMATCH')


# The corrected complete receipt must prove the new semantic-focus final draw.
if 'current-320-brain-complete' in by:
    assert "focusEpoch:'semantic-final-draw-current'" in helper
    for stale in (b'one-manual-no-draw',b'draw-current'):
        wrong=sample(by[case]).replace(b'semantic-final-draw-current',stale)
        assert classify(by[case],wrong,0)==(1,'SECONDARY_PROOF_MISMATCH')
    missing=sample(by[case]).replace(b'"focusEpoch": "semantic-final-draw-current", ',b'')
    assert missing!=sample(by[case]) and classify(by[case],missing,0)==(1,'SECONDARY_PROOF_MISMATCH')
assert classify(by[case],b'raw failure',1)==(1,'PROGRAM_EXIT')
assert classify(by[case],b'raw failure',124)==(124,'TIMEOUT')
assert classify(by[case],b'raw failure',0)==(1,'TERMINAL_MARKER_MISSING_OR_DUPLICATE')
assert classify(by[case],(by[case]['terminalMarkerSubstrings'][0]+'\n').encode(),0)==(1,'SECONDARY_PROOF_MISMATCH')
parser=argparse.ArgumentParser();parser.add_argument('--candidate',required=True);args=parser.parse_args();candidate=args.candidate
assert re.fullmatch(r'[0-9a-f]{40}',candidate)
git=lambda *a:subprocess.check_output(['git',*a])
assert git('rev-parse',candidate+'^1^{tree}').decode().strip()==base
# Exact source pinning; workflow alone may differ. All other source leaves unchanged.
for name,digest in p['pinnedFilesSHA256'].items():
    assert sha(git('show',base+':'+name))==digest,name
    if name!='.github/workflows/ci.yml':assert sha(git('show',candidate+':'+name))==digest,name
before=git('show',base+':.github/workflows/ci.yml').decode();after=git('show',candidate+':.github/workflows/ci.yml').decode()
mode="github.event_name == 'pull_request' && contains(github.event.pull_request.labels.*.name, 'pilotsuite-current-direct-diagnostic')"
neg=f' && !({mode})';i=after.index('      # Explicit PR-only diagnostic:');j=after.index('      - name: Verify the framed PilotSuite app can authenticate',i);block=after[i:j]
assert block.count('timeout-minutes: 15')==2 and block.count(f"!cancelled() && steps.webkit_core.outcome == 'success' && steps.webkit_diagnostic_recorder.outcome == 'success' && {mode}")==2
assert block.count('run-opt-in.sh --execute "$CANDIDATE_SHA" a')==1 and block.count('run-opt-in.sh --execute "$CANDIDATE_SHA" b')==1
normal=after[:i]+after[j:]
# Exact diagnostic provision gates, pins and conditional closure verification.
a=normal.index('      - name: Provision exact diagnostic Python 3.14.11');b=normal.index('      - run: python -m pip install --disable-pip-version-check --requirement pilotsuite/requirements.txt',a);provision=normal[a:b]
assert provision.count(f'success() && {mode}')==2 and 'uses: actions/setup-python@v6' in provision and 'python-version: "3.14.11"' in provision and 'uses: actions/setup-node@v6' in provision and 'node-version: "24.24.0"' in provision and 'package-manager-cache: false' in provision
normal=normal[:a]+normal[b:]
normal_only=f'      - uses: actions/setup-python@v6\n        if: ${{{{ success() && !({mode}) }}}}\n';assert normal.count(normal_only)==1;normal=normal.replace(normal_only,'      - uses: actions/setup-python@v6\n')
a=normal.index('      - name: Install exact diagnostic Core Recorder requirements');b=normal.index('      - name: Verify the framed PilotSuite app can authenticate',a);recorder=normal[a:b]
assert f"steps.webkit_core.outcome == 'success' && {mode}" in recorder and 'timeout-minutes: 3' in recorder and 'SQLAlchemy==2.1.9' in recorder and 'fnv-hash-fast==2.0.3' in recorder and 'psutil-home-assistant==0.0.1' in recorder and 'aiohttp==3.14.5' in recorder and 'if .ha-webkit-env/bin/python -IBS' in recorder and 'already present; no redundant download' in recorder
normal=normal[:a]+normal[b:]
i=normal.index('      - name: Current direct diagnostic is never a release gate success');j=normal.index('      - uses: actions/upload-artifact@v4',i);guard=normal[i:j]
assert f'!cancelled() && {mode}' in guard and 'exit 1' in guard
normal=normal[:i]+normal[j:];u=f'        if: ${{{{ success(){neg} }}}}\n';assert normal.count(u)==1;normal=normal.replace(u,'')
assert normal.count(neg)==16;normal=normal.replace(neg,'');assert normal==before,'default behavior drift'
assert re.findall(r'^  ([a-z][a-z-]+):\n    name:',after,re.M)==re.findall(r'^  ([a-z][a-z-]+):\n    name:',before,re.M)
assert '    timeout-minutes: 45' in after[after.index('  mobile-webkit:\n'):after.index('\n  source:\n')]
# All 177 old runner labels still exist exactly once in the fixed identity roster;
# actual runtime separately enumerates runner --list before any fixture.
roster=''.join(r['identity'].split(':',1)[1]+'\n' for r in rows if r['step']==15).encode();assert sha(roster)==p['runnerRosterSHA256']
print('PASS: exact ordinary workflow restoration, six IDs, 45m job / two independent 15m opt-in steps, 2×6 exact current direct argv/terminals and source-produced singleton Mini secondary, historical V2–V7 receipts only and all 215 stable identities/HOLD; cross-tranche/foreign/raw/duplicate/secondary negatives, finite telemetry. Source only.')
