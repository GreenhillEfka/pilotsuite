#!/usr/bin/env python3
"""Pure source/receipt tests. No browser, HA, network, subprocess fixture or provider."""
import argparse,collections,copy,hashlib,json,re,shlex,subprocess,tempfile
from pathlib import Path
from receipts import summary,terminal,stage_for_failure,classify,component_phase,tranche_plan
D=Path(__file__).parent
p=json.loads((D/'plan.json').read_text());base=p['baseTree'];by={x['id']:x for x in p['execution']};selected=p['selected']
sha=lambda b:hashlib.sha256(b).hexdigest()
assert p['requiredJobIds']==['test','container','browser','mobile-webkit','source','protocol']
assert len(by)==149 and len(selected)==len(set(selected))==4 and set(selected)<=set(by)
assert set(p['tranches'])=={'a','b'} and p['tranches']['a']['selected']+p['tranches']['b']['selected']==selected
for phase in ('a','b'):
    tranche=tranche_plan(p,phase);assert len(tranche['selected'])==2 and not tranche['componentPhases']
    assert sum(by[x]['timeoutSeconds']+5 for x in tranche['selected'])==p['tranches'][phase]['boundSeconds']==250 < 890
assert p['selectedMaximumSecondsIncludingKillGrace']==250 and p['totalSelectedMaximumSecondsIncludingKillGrace']==500
expected_v10=[f'current-{w}-daily-media-zone-{action}-current-mini-stock' for w in (320,1280) for action in ('pause','play')]+['current-320-direct-role-revocation-current-mini-stock']+[f'current-{w}-daily-media-brain-{action}-current-mini-stock' for w in (320,1280) for action in ('pause','play')]+['current-1280-direct-role-revocation-current-mini-stock']
prior9_selected=['current-320-direct-afterrun-compare-current-mini-stock','current-1280-direct-afterrun-compare-current-mini-stock','current-1280-brain-effect-light-current-mini-stock','current-1280-rule-original','current-1280-scene-original']
assert selected==prior9_selected[:4] and not set(selected)&set(expected_v10)

allcases=[c for e in by.values() for c in e['currentCaseIds']];assert len(allcases)==len(set(allcases))==60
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
assert not set(selected)&(new_independent|oldgreen)
prior7=p['actualV7'];assert prior7['status']=='HISTORICAL_ONLY_NOT_CURRENT_RECEIPTS' and prior7['receiptLogSHA256']=='27426c2dde73b31515a9769c9b6627132d146a9562b228147243c005572992c4'
assert set(prior7['receipts'])==new_independent|{effect} and all(r['exit']==1 for r in prior7['receipts'].values())
assert len(prior7['componentReceipts'])==9 and all(r['exit']==0 and r['status']=='HISTORICAL_ONLY_COMPONENT_NOT_PRODUCT' for r in prior7['componentReceipts'].values())
assert all(x['status']=='HOLD_HISTORICAL_RED_PENDING_CAUSAL_CORRECTION' for x in p['deferredCorrectionHolds'] if x['id'] in prior7['receipts'])
prior8=p['actualV8'];assert prior8['status']=='HISTORICAL_ONLY_NOT_CURRENT_RECEIPTS' and prior8['candidate']=='be262b13f9fc81842eca0d134346d0268fea4979' and prior8['tree']=='f947e1ea6c1f03a8d85d0e6d52eb4dc187ffd1ce' and prior8['runId']==52187430113
assert prior8['receiptLogSHA256ByTranche']=={'a':'218cf845ce9495f8e2da06ad889dfd7f9e55f965d5fc24ad1c2e94ebe282446e','b':'1f0abc057af7aa09631fddeccb5d4e2005ccd00c34516e54ea114cca53bb0999'}
assert len(prior8['receipts'])==12 and all(re.fullmatch(r'[a-f0-9]{64}',r['sha256']) and r['status']=='HISTORICAL_ONLY' for r in prior8['receipts'].values())
green8={i for i,r in prior8['receipts'].items() if r['exit']==0};red8=set(prior8['receipts'])-green8
assert len(green8)==8 and not set(selected)&green8 and red8=={'current-1280-rule-original','current-1280-scene-original','current-1280-rule-original-editor','current-1280-scene-original-editor'}
assert all(prior8['receipts'][i]['exit']==1 and prior8['receipts'][i]['finiteFailure']=='stock-main-editor-original:body:AssertionError:COCKPIT:2291:12' for i in red8)
assert prior8['receipts']['current-1280-rule-original']['sha256']==prior8['receipts']['current-1280-rule-original-editor']['sha256']=='ed2029102080645b6cdeea552e4fff06c20491719f89958575a488473ec43b08'
assert prior8['receipts']['current-1280-scene-original']['sha256']==prior8['receipts']['current-1280-scene-original-editor']['sha256']=='ee02d2f645c2116503213361d7906e70190d0a16477ebbf168f2d4d85e927389'
assert prior8['priorInvalidWorkflow']['status']=='INVALID_YAML_NO_JOBS_NOT_TEST_EVIDENCE'
assert [r['id'] for r in p['newAfterrunCoverage']]==prior9_selected[:2] and all(r['mappedIdentityIds']==['step14:check-16'] and r['remainingHolds']==['AFTERRUN-NEARBY','AFTERRUN-OBSERVE'] and r['status']=='SOURCE_READY_SHORT_INTERVAL_ONLY_NOT_THRESHOLD_OR_LOADED_RULE_EFFECT' for r in p['newAfterrunCoverage'])
prior9=p['actualV9'];assert prior9['status']=='HISTORICAL_ONLY_NOT_CURRENT_RECEIPTS' and prior9['candidate']=='877a8278103e0dbc06a013c2fb01f3c251b3f2aa' and prior9['tree']=='665cd51f337fce7981ce6111329fcd16b168d80d' and prior9['runId']==52189437521
assert prior9['receiptLogSHA256ByTranche']=={'a':'802c938fbdcd46c2e28e9a1191f847472222af6f7e09602619b3cf8a39c17352','b':'76925ec8685be65e41a1467f4d1bb5cde172739b522dcbdb7343c3a3f61a5300'}
assert prior9['selected']==prior9_selected and set(prior9['receipts'])==set(prior9_selected) and selected==prior9_selected[:4]
expected9=['6d5988ee79ab5cc7958a0182f557b929641e015a7a6384c14839121bce69b9a6','6d5988ee79ab5cc7958a0182f557b929641e015a7a6384c14839121bce69b9a6','17e8e5f6cbbc9cc6c87632a68bda40441e277f7b597dc9385d695c2e7b6fcd15','16891cd8e3236627f3d0508c8a10d1c9fec49200892604d6a059d2226ac892bb','186692602472a2c285854cecc0587598d2d404a5f080161d5efc25e49bfe4eba']
assert [prior9['receipts'][i]['sha256'] for i in prior9_selected]==expected9 and all(r['exit']==1 and r['status']=='HISTORICAL_ONLY' for r in prior9['receipts'].values())
assert all('CHILD_EXIT' in prior9['receipts'][i]['finiteFailure'] for i in prior9_selected[:2]) and 'm5-trace-probe-timeout' in prior9['receipts'][prior9_selected[2]]['finiteFailure'] and all('editor-original-frame-other' in prior9['receipts'][i]['finiteFailure'] for i in prior9_selected[3:])
assert [r['id'] for r in p['newMediaRoleCoverage']]==expected_v10
for r in p['newMediaRoleCoverage']:
    isrole='role-revocation' in r['id'];assert r['remainingHolds']==['AUTH-RELOAD' if isrole else 'MEDIA-PARITY'] and len(r['mappedIdentityIds'])==(1 if isrole else 4) and r['status']==('SOURCE_READY_ISOLATED_ROLE_REFUSAL_NOT_RELOAD_EQUIVALENCE' if isrole else 'SOURCE_READY_INERT_MEDIA_ACTION_NOT_PHYSICAL_PLAYBACK_OR_FULL_PARITY')
    assert all(r['id'] in next(x for x in p['legacyIdentities'] if x['identity']==i)['executionIds'] for i in r['mappedIdentityIds'])
prior10=p['actualV10'];assert prior10['status']=='HISTORICAL_ONLY_NOT_CURRENT_RECEIPTS' and prior10['candidate']=='cbf9fbfe13305318370c007adb1ab2f0bf7bc7b3' and prior10['tree']=='de0d8f524671a94933a0a35bd9ad270f141f85e7' and prior10['runId']==52190603818
assert prior10['receiptLogSHA256ByTranche']=={'a':'dbd43c6db13cee995bc4c50e9e61baf266682c3937304b51cd6c9ae009b4d777','b':'9b407ef14726a9510a076b72fb2728debf77f580af0f8fbb823c1b4fd0e9ddca'} and prior10['receiptIntegrity']=={'a':True,'b':True}
assert prior10['selected']==expected_v10 and set(prior10['receipts'])==set(expected_v10) and not set(selected)&set(expected_v10)
expected10=['f6fae45a750cce605a7d81e6a694cc6cce679378141a396412130500721b29e3','21f74e886a9421659f0a152aad2cb71dbdbb99bea0a2bfad3f897c547739b35d','c18bbebde2c4a2317ab31beb11bc88dffa59903b841ca0c3508abcca9ab95745','dc011a71e330072a0e6d3605e929d8c4ba65737ec5ed9e5c5e72b1e19e0a0ef0','2d938a0b5f7b2dbc084ed03830f9b233b9c98e2fe480bf98f08e3b22d8341212','944c6502cf12c57853c2c68193eea7a96688b142cda49e55a2f2e51cf0eea2a4','86bc724a10e8df8824ce23fca96272380950eec122031e2827a64bcab8f3d24f','9eb2b2650ebcbf04bc825dc42c990c1af3efe07043ee6d5323fce76ea5224c29','8aa6fc5278a297a866bbe5e6c4dacd7127c31a62e4595ddb1f5dd084bc15110b','95e3d513b722055f88aa41f2bd1ea05c4640784e728fc047d82dfb7b8e6ab442']
assert [prior10['receipts'][i]['sha256'] for i in expected_v10]==expected10 and all(r['exit']==r['rawExit']==0 and r['terminal']=='EXACT_TERMINAL_PROOF' and r['status']=='HISTORICAL_ONLY' for r in prior10['receipts'].values())
assert p['diagnosticRepresentativeCasesV11']['rule']==prior9_selected[3] and p['diagnosticRepresentativeCasesV11']['deferredVariants']==['current-1280-scene-original','current-1280-rule-original-editor','current-1280-scene-original-editor']
assert p['conditional']=={} and not p['sourceImpactRequalification']
assert p['selectedComponentIdentities']==0 and p['selectedDirectModes']==4
components={c['id'] for v in p['componentPhases'].values() for c in v['cases']}
assert len(components)==9 and components==set(prior7['componentReceipts']) and not set(selected)&components and all(by[c]['group']=='component' and by[c]['oldComponentIds']==['step15:'+c.removeprefix('component-15-')] for c in components)
assert {k:v['boundSeconds'] for k,v in p['componentPhases'].items()}=={'tdz':190,'premises':285}
assert all(re.fullmatch(r'[0-9a-f]{64}',r['patchSHA256']) and set(r['paths'])<=p['pinnedFilesSHA256'].keys() for r in p['reviewedCorrections'])
assert all('PILOTSUITE_QA_FAILURE_RECEIPT=1' in by[i]['argv'] for i in selected)
cases=(D/'cases.sh').read_text();assert 'record_component_phase' not in cases and 'case "$tranche" in' in cases and cases.count('ci_check record_case ')==4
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
terminal_vm="""const vm=require('node:vm');let input='';process.stdin.on('data',x=>input+=x);process.stdin.on('end',()=>{const p=JSON.parse(input),out={};for(const [id,[width,mode]] of Object.entries(p.cases)){const lines=[],box={width,editorMode:mode,rulesCurrent:mode==='--rules-scenes-current',zoneLabelMode:false,dailyVacuum:mode==='--daily-vacuum',dailyMedia:false,mediaMode:null,dailyFan:mode==='--daily-fan',dailyClimate:mode==='--daily-climate',oneLight:mode==='--light-on',console:{log:s=>lines.push(s)}};vm.createContext(box);vm.runInContext(p.editor+';globalThis.editorCase=editorCases[editorMode]??null;'+p.terminal,box,{timeout:1000});out[id]=lines;}process.stdout.write(JSON.stringify(out));});"""
actual_mode_markers=json.loads(subprocess.check_output(['node','-e',terminal_vm],input=json.dumps({'cases':mode_cases,'editor':cockpit[editor_start:editor_end],'terminal':terminal_source}).encode()))
assert set(actual_mode_markers)==set(mode_cases)==set(p['actualV8']['receipts']) and len(mode_cases)==12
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

# New source-produced Afterrun and M5 proofs. Only inert producer VM, with
# exact current per-phase asset admission/audit; no Core/browser fixture runs.
arexpr=re.search(r'afterrunTerminal=Object\.freeze\((\{.*?\})\);',cockpit,re.S).group(1)
arbranch=re.search(r"else if\(afterrunMode\)\{assert\(afterrunTerminal\);(console\.log\('STOCK_DIRECT_AFTERRUN_PROOF .*?\);console\.log\('PASS stock Main App .*?\);)\}",cockpit,re.S).group(1)
m5branch=re.search(r"if\(m5\)(console\.log\('PASS M5 '.*?\);)",cockpit,re.S).group(1)
new_vm="""const vm=require('node:vm');let input='';process.stdin.on('data',v=>input+=v);process.stdin.on('end',()=>{const p=JSON.parse(input),out={};for(const width of [320,1280]){let box={width,m5:{domain:'light'},data:{anchor:'binary_sensor.direct_fixture_presence'},currentMiniRootReceipt:{id:'a'.repeat(32)},singletonMiniCanvasId:1,observationMode:null,observationReturnMiniCanvasId:null};let lines=[];box.console={log:x=>lines.push(x)};vm.createContext(box);vm.runInContext('const afterrunTerminal='+p.expr+';'+p.branch+';'+p.m5+';',box,{timeout:1000});vm.runInContext(p.constants+p.audit+`;globalThis.makeMini=(full,double)=>{const currentMiniCounts=new Map();for(const phase of full?['mini','full-overview','full-zone']:['mini']){const roster=new Set([...currentMiniGeometry.keys(),currentMiniMeta,...(phase==='mini'?currentMiniModules.keys():[])]);for(const path of roster){let offer=currentMiniOffer(path,phase,currentMiniCounts);if(!offer)throw Error('missing exact offered module');currentMiniCounts.set(offer.key,1);if(double&&currentMiniAssetLimit(path,phase)===2){offer=currentMiniOffer(path,phase,currentMiniCounts);if(!offer)throw Error('missing exact optional second asset');currentMiniCounts.set(offer.key,2);}}if(!currentMiniAudit(currentMiniCounts,phase))throw Error('source audit failed');}return `+p.mini+`;};`,box,{timeout:1000});out[width]={lines,mini:box.makeMini(false,false),miniDouble:box.makeMini(false,true),m5Mini:box.makeMini(true,false),m5Double:box.makeMini(true,true)};}process.stdout.write(JSON.stringify(out));});"""
new_source=json.loads(subprocess.check_output(['node','-e',new_vm],input=json.dumps({'expr':arexpr,'branch':arbranch,'m5':m5branch,'constants':mini_constants,'audit':mini_audit,'mini':mini_expr}).encode()))
for width in (320,1280):
    r=new_source[str(width)];a,term,mterm=r['lines'];observed=json.loads(a.split(' ',1)[1]);assert len(observed)==15 and observed['width']==width
    assert len(r['mini']['phases'])==13 and len(r['m5Mini']['phases'])==21
    e=by[f'current-{width}-direct-afterrun-compare-current-mini-stock'];assert e['terminalMarkerSubstrings']==[term] and e['strictSingleDirectTerminal'] is True
    assert e['argv']==['env','PILOTSUITE_QA_FAILURE_RECEIPT=1',f'PROBE_WIDTH={width}',f"PILOTSUITE_QA_WEB_GENERATION={p['assetGeneration']}",'node','scripts/test_app_direct_stock_cockpit_browser.cjs','--main-app','--direct-afterrun-compare','--current-mini-stock']
    prefix='STOCK_DIRECT_AFTERRUN_PROOF ';arline=lambda o:(prefix+json.dumps(o)+'\n').encode();primary=(term+'\n').encode();raw=primary+arline(observed)+mini_line(r['mini'])
    assert terminal(e,raw) and terminal(e,primary+arline(observed)+mini_line(r['miniDouble'])) and classify(e,raw,0)==(0,'EXACT_TERMINAL_PROOF')
    for key,value in observed.items():
        for bad in [{**observed,key:not value if type(value) is bool else value+1},{**observed,key:int(value) if type(value) is bool else float(value)},{k:v for k,v in observed.items() if k!=key}]:assert classify(e,primary+arline(bad)+mini_line(r['mini']),0)==(1,'SECONDARY_PROOF_MISMATCH')
    for bad in [primary,primary+arline(observed),primary+mini_line(r['mini']),raw+arline(observed),raw+mini_line(r['mini']),raw+b'B_CONDITION_ORIGINAL_PROOF {}\n',raw+b'M3_BRAIN_PROOF {}\n',primary+arline(observed)+mini_line(r['m5Mini']),primary+arline({**observed,'width':1280 if width==320 else 320})+mini_line(r['mini']),raw.replace(b'"configurationRead": 1',b'"configurationRead": 1, "configurationRead": 1')]:
        assert classify(e,bad,0)==(1,'SECONDARY_PROOF_MISMATCH')
    for bad in [raw+raw,raw+b'DIRECT_FIXTURE_FAILURE {}\n',raw+(mterm+'\n').encode(),raw.replace(primary,(new_source[str(1280 if width==320 else 320)]['lines'][1]+'\n').encode())]:assert classify(e,bad,0)==(1,'TERMINAL_MARKER_MISSING_OR_DUPLICATE')
    assert classify(e,raw,1)==(1,'PROGRAM_EXIT') and classify(e,raw,124)==(124,'TIMEOUT')
    if width==1280:
        m=by[effect];assert m['terminalMarkerSubstrings']==[mterm] and m['strictSingleDirectTerminal'] is True
        mp=(mterm+'\n').encode();mr=mp+mini_line(r['m5Mini']);assert terminal(m,mr) and terminal(m,mp+mini_line(r['m5Double']))
        for bad in [mp,mp+mini_line(r['mini']),mr+mini_line(r['m5Mini']),mr+arline(observed),mr+b'STOCK_ZONE_OBSERVATION {}\n']:assert classify(m,bad,0)==(1,'SECONDARY_PROOF_MISMATCH')
        for bad in [mr+mr,mr+primary,mr+b'DIRECT_FIXTURE_FAILURE {}\n',mr.replace(mp,(new_source['320']['lines'][2]+'\n').encode())]:assert classify(m,bad,0)==(1,'TERMINAL_MARKER_MISSING_OR_DUPLICATE')
        phases=r['m5Mini']['phases'];ix=next(i for i,v in enumerate(phases) if v[0]=='full-zone|assets/app-panel/brain-anatomy-segments-v1.json')
        for value in (2,True,0,1.0):
            bad=copy.deepcopy(r['m5Mini']);bad['phases'][ix][1]=value;assert classify(m,mp+mini_line(bad),0)==(1,'SECONDARY_PROOF_MISMATCH')
        for wrong in [phases[:-1],phases[:-1]+[phases[0]],[['full-zone|assets/stock-brain.js',1]]+phases[1:],[['observation-return-mini|assets/stock-brain.js',1]]+phases[1:]]:assert classify(m,mp+mini_line({**r['m5Mini'],'phases':wrong}),0)==(1,'SECONDARY_PROOF_MISMATCH')
        assert classify(m,mr,1)==(1,'PROGRAM_EXIT') and classify(m,mr,124)==(124,'TIMEOUT')

roleexpr=re.search(r'roleTerminal=Object\.freeze\((\{.*?\})\);',cockpit,re.S).group(1)
rolebranch=re.search(r"else if\(roleRevocation\)\{assert\(roleTerminal\);(console\.log\('STOCK_DIRECT_ROLE_REVOCATION_PROOF .*?\);\s*console\.log\('PASS isolated direct stock Main App .*?\);)\}",cockpit,re.S).group(1)
mediabranch=re.search(r"else if\(dailyMedia\)(console\.log\('PASS stock Main App '.*?\);)",cockpit,re.S).group(1)
const=cockpit[cockpit.index('const currentMiniPinSource='):cockpit.index('const currentMiniScenePath=')]
audit=cockpit[cockpit.index("const currentMiniSlots='assets/app-panel/brain-anatomy-slots-v1.js'"):cockpit.index('// M6 read-only House overview:')]
mini=re.search(r"console\.log\('STOCK_CURRENT_SINGLETON_MINI '\+JSON\.stringify\((\{anchor:data\.anchor,root:currentMiniRootReceipt\.id,.*?phases:\[\.\.\.currentMiniCounts\]\})\)\);",cockpit,re.S).group(1)
js="""const vm=require('node:vm');let input='';process.stdin.on('data',v=>input+=v);process.stdin.on('end',()=>{const p=JSON.parse(input),out={};for(const width of [320,1280]){let box={width,data:{anchor:'binary_sensor.direct_fixture_presence'},currentMiniRootReceipt:{id:'a'.repeat(32)},singletonMiniCanvasId:1,observationMode:null,observationReturnMiniCanvasId:null};let lines=[];box.console={log:x=>lines.push(x)};vm.createContext(box);vm.runInContext('const roleTerminal='+p.expr+';'+p.role+'; globalThis.media=(mode)=>{globalThis.mediaMode=[mode];'+p.media+';};',box,{timeout:1000});for(const place of ['zone','brain'])for(const action of ['pause','play'])box.media('--daily-media-'+place+'-'+action);vm.runInContext(p.constants+p.audit+`;globalThis.makeMini=(full,double)=>{const currentMiniCounts=new Map();for(const phase of full?['mini','full-overview','full-zone']:['mini']){const roster=new Set([...currentMiniGeometry.keys(),currentMiniMeta,...(phase==='mini'?currentMiniModules.keys():[])]);for(const path of roster){let offer=currentMiniOffer(path,phase,currentMiniCounts);if(!offer)throw Error('missing exact offered module');currentMiniCounts.set(offer.key,1);if(double&&currentMiniAssetLimit(path,phase)===2){offer=currentMiniOffer(path,phase,currentMiniCounts);if(!offer)throw Error('missing exact optional second asset');currentMiniCounts.set(offer.key,2);}}if(!currentMiniAudit(currentMiniCounts,phase))throw Error('v10_source audit failed');}return `+p.mini+`;};`,box,{timeout:1000});out[width]={lines,mini:box.makeMini(false,false),miniDouble:box.makeMini(false,true),brainMini:box.makeMini(true,false),brainDouble:box.makeMini(true,true)};}process.stdout.write(JSON.stringify(out));});"""
v10_source=json.loads(subprocess.check_output(['node','-e',js],input=json.dumps({'expr':roleexpr,'role':rolebranch,'media':mediabranch,'constants':const,'audit':audit,'mini':mini}).encode()))
v10_records=[];v10_samples={};v10_checks=collections.Counter();mline=lambda o:('STOCK_CURRENT_SINGLETON_MINI '+json.dumps(o)+'\n').encode();rline=lambda o:('STOCK_DIRECT_ROLE_REVOCATION_PROOF '+json.dumps(o)+'\n').encode()
for place in ('zone','brain'):
 for w in (320,1280):
  row=v10_source[str(w)];assert len(row['mini']['phases'])==13 and len(row['brainMini']['phases'])==21
  for action in ('pause','play'):
   mode=f'--daily-media-{place}-{action}';cid=f'current-{w}-{mode[2:]}-current-mini-stock';t=next(v for v in row['lines'] if v.startswith(f'PASS stock Main App {w} {mode}, '));proof='m5-stock-mini' if place=='brain' else 'singleton-mini';mini_key='brainMini' if place=='brain' else 'mini';double_key='brainDouble' if place=='brain' else 'miniDouble';
   rec={'id':cid,'argv':['env','PILOTSUITE_QA_FAILURE_RECEIPT=1',f'PROBE_WIDTH={w}',f"PILOTSUITE_QA_WEB_GENERATION={p['assetGeneration']}",'node','scripts/test_app_direct_stock_cockpit_browser.cjs','--main-app',mode,'--current-mini-stock'],'currentCaseIds':[f'{w}:{mode} --current-mini-stock'],'group':'direct','oldComponentIds':[],'secondaryProof':[{'kind':proof,'prefix':'STOCK_CURRENT_SINGLETON_MINI ','anchor':row[mini_key]['anchor']}],'strictSingleDirectTerminal':True,'terminalMarkerSubstrings':[t],'timeoutSeconds':120};v10_records.append(rec);v10_samples[cid]={'raw':(t+'\n').encode()+mline(row[mini_key]),'double':(t+'\n').encode()+mline(row[double_key]),'mini':row[mini_key],'othermini':row['mini'] if place=='brain' else row['brainMini']}
 w=320 if place=='zone' else 1280;row=v10_source[str(w)];r,t=row['lines'][:2];observed=json.loads(r.split(' ',1)[1]);assert len(observed)==13 and observed['width']==w
 mode='--direct-role-revocation';cid=f'current-{w}-direct-role-revocation-current-mini-stock';rec={'id':cid,'argv':['env','PILOTSUITE_QA_FAILURE_RECEIPT=1',f'PROBE_WIDTH={w}',f"PILOTSUITE_QA_WEB_GENERATION={p['assetGeneration']}",'node','scripts/test_app_direct_stock_cockpit_browser.cjs','--main-app',mode,'--current-mini-stock'],'currentCaseIds':[f'{w}:{mode} --current-mini-stock'],'group':'direct','oldComponentIds':[],'secondaryProof':[{'kind':'role-revocation','prefix':'STOCK_DIRECT_ROLE_REVOCATION_PROOF ','width':w},{'kind':'singleton-mini','prefix':'STOCK_CURRENT_SINGLETON_MINI ','anchor':row['mini']['anchor']}],'strictSingleDirectTerminal':True,'terminalMarkerSubstrings':[t],'timeoutSeconds':120};v10_records.append(rec);v10_samples[cid]={'raw':(t+'\n').encode()+rline(observed)+mline(row['mini']),'double':(t+'\n').encode()+rline(observed)+mline(row['miniDouble']),'role':observed,'mini':row['mini'],'othermini':row['brainMini']}
v10_by={e['id']:e for e in v10_records};assert len(v10_by)==10
for cid,e in v10_by.items():
 s=v10_samples[cid];raw=s['raw'];primary=(e['terminalMarkerSubstrings'][0]+'\n').encode();role=s.get('role');proofbase=primary+(rline(role) if role else b'')
 for value in (raw,s['double']):assert terminal(e,value) and classify(e,value,0)==(0,'EXACT_TERMINAL_PROOF');v10_checks['positive']+=1
 for code in (1,124):assert classify(e,raw,code)[0]==code;v10_checks['nonzero-exit']+=1
 for foreign,other in v10_by.items():
  if foreign!=cid:
   otherp=(other['terminalMarkerSubstrings'][0]+'\n').encode();assert not terminal(e,raw.replace(primary,otherp)) and not terminal(e,raw+otherp);v10_checks['foreign-terminal']+=2
 for invalid in [raw+raw,raw+b'DIRECT_FIXTURE_FAILURE {}\n',raw+b'PASS M5 1280 light, foreign\n',raw+b'PASS stock Main App 1280, foreign\n',raw+b'PASS isolated direct stock Main App 1280, foreign\n']:
  assert classify(e,invalid,0)==(1,'TERMINAL_MARKER_MISSING_OR_DUPLICATE');v10_checks['terminal-negative']+=1
 for invalid in [proofbase,raw+mline(s['mini']),proofbase+mline(s['othermini']),raw+b'STOCK_DIRECT_AFTERRUN_PROOF {}\n',raw+b'M3_BRAIN_PROOF {}\n',raw.replace(b'"mask": 8191',b'"mask": true'),raw.replace(b'"mask": 8191',b'"mask": 8191, "mask": 8191')]:
  assert classify(e,invalid,0)==(1,'SECONDARY_PROOF_MISMATCH');v10_checks['secondary-negative']+=1
 if role:
  for key,val in role.items():
   for bad in [{**role,key:not val if type(val) is bool else val+1},{**role,key:int(val) if type(val) is bool else float(val)},{k:v for k,v in role.items() if k!=key}]:assert classify(e,primary+rline(bad)+mline(s['mini']),0)==(1,'SECONDARY_PROOF_MISMATCH');v10_checks['role-negative']+=1
  for invalid in [primary+mline(s['mini']),raw+rline(role),raw.replace(b'"roleDemotions": 1',b'"roleDemotions": true'),raw.replace(b'"roleDemotions": 1',b'"roleDemotions": 1, "roleDemotions": 1'),primary+rline({**role,'width':1280 if role['width']==320 else 320})+mline(s['mini'])]:assert classify(e,invalid,0)==(1,'SECONDARY_PROOF_MISMATCH');v10_checks['role-negative']+=1
 else:
  assert classify(e,raw+b'STOCK_DIRECT_ROLE_REVOCATION_PROOF {}\n',0)==(1,'SECONDARY_PROOF_MISMATCH');v10_checks['secondary-negative']+=1
assert v10_records==[by[i] for i in expected_v10]

producer=re.search(r"return (\{variant:'partial',declaredRoots:m3\.roots\.length,admittedRoots:overviewKeys\.length,geometry:0,original:0,graph:false\});",helper)
assert producer
start=helper.index(' const verifyAssets=()=>{');end=helper.index(' return {mode,roots,included,member,atlas,colors,files,permit,complete,validateRegistry,verifyAssets,',start)
verifier=helper[start:end]
node='''const vm=require('node:vm'),assert=require('node:assert/strict');let input='';process.stdin.on('data',x=>input+=x);process.stdin.on('end',()=>{const p=JSON.parse(input);const names=Array.from({length:5},(_,i)=>'module'+i);const s={assert,mode:'partial',m3:{roots:Array(14)},overviewKeys:Array(13),pending:new Set(),files:new Map(names.map(n=>[n,{kind:'module'}])),requests:new Map(names.map(n=>['module|'+n,1]))};vm.createContext(s);vm.runInContext(p.verifier+';globalThis.receipt='+p.producer+';receipt.assets=verifyAssets();',s,{timeout:1000});process.stdout.write(JSON.stringify(s.receipt));});'''
partial=json.loads(subprocess.check_output(['node','-e',node],input=json.dumps({'verifier':verifier,'producer':producer.group(1)}).encode()))
assert partial=={'variant':'partial','declaredRoots':14,'admittedRoots':13,'geometry':0,'original':0,'graph':False,'assets':{'staticModules':5,'assetRequests':5,'pending':0,'slotModuleRequests':0,'initialBMetadataRequests':0}}
# Expected synthetic receipt bodies only; do not infer actual browser passes.
def sample(e):
    if e['id'] in v10_samples:return v10_samples[e['id']]['raw']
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
        elif kind=='afterrun-short-recorder':lines.append(new_source[str(spec['width'])]['lines'][0])
        elif kind=='m5-stock-mini':lines.append(prefix+json.dumps(new_source['1280']['m5Mini']))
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
assert set(m5_values)=={'m5-trace-denied','m5-trace-owner-proof','m5-trace-wire-missing','m5-trace-reply-missing','m5-trace-module-missing','m5-trace-module-pending','m5-trace-probe-unavailable','m5-trace-surface-retired','m5-trace-effect-retired','m5-trace-effect-present','m5-trace-historical-only','m5-trace-unconfirmed','m5-trace-pending','m5-trace-other'}|{'m5-trace-probe-'+x for x in ('input','setup','evaluation','timeout','shape','capture','classifier')}|{'m5-trace-observer-'+x for x in ('capture-only','pending','historical-only','unconfirmed','effect-present','effect-retired','surface-retired','other','setup-failed','capture-failed','overflow','none','invalid')}
for sub in m5_values:
    trace={**r,'stage':'m5-trace','phase':'body','substep':sub,'miniSubstep':None,'miniDenial':None}
    assert f',substep={sub}' in stage_for_failure(emit(trace),p,effect)
    assert stage_for_failure(emit({**trace,'phase':'cleanup'}),p,effect)==' telemetry=invalid'
    assert stage_for_failure(emit({**trace,'stage':'stock-main-selection'}),p,effect)==' telemetry=invalid'
assert len(p['telemetrySchema']['EDITOR_ORIGINAL_SUBSTEPS'])==76 and len(p['telemetrySchema']['M5_TRACE_SUBSTEPS'])==34 and len(p['telemetrySchema']['M5_OBSERVER_SUBSTEPS'])==13
assert {v for v in m5_values if v.startswith('m5-trace-observer-')}==set(p['telemetrySchema']['M5_OBSERVER_SUBSTEPS'])
# The finite map is exactly the source helper's current closed enum exports.
# No fixture process, network or browser; the helper exposes pure classifications.
telemetry_source=json.loads(subprocess.check_output(['node','-e',"const h=require('./scripts/direct_fixture_failure_receipt.cjs');let out={};for(const k of Object.keys(h))if(h[k] instanceof Set)out[k]=[...h[k]].sort();console.log(JSON.stringify(out));"]))
for key in ('STAGES','SUBSTEPS','M5_TRACE_SUBSTEPS','M5_OBSERVER_SUBSTEPS','EDITOR_ORIGINAL_SUBSTEPS','PHASES','CLASSES','FRAME_REASONS','POSE_REASONS','HTTP_REASONS','MINI_SUBSTEPS','MINI_KINDS','MINI_REASONS','MINI_PHASES'):
    assert p['telemetrySchema'][key]==telemetry_source[key],key
assert p['telemetrySchema']['FILE_LINES']['COCKPIT']==len(cockpit.splitlines())
for sub in p['telemetrySchema']['EDITOR_ORIGINAL_SUBSTEPS']:
    original={**r,'stage':'stock-main-editor-original','phase':'body','substep':sub,'miniSubstep':None,'miniDenial':None}
    assert f',substep={sub}' in stage_for_failure(emit(original),p,prior9_selected[3])
    for wrong in [{**original,'phase':'cleanup'},{**original,'phase':'outer'},{**original,'stage':'m5-trace'},{**original,'stage':'stock-main-editor-open'}]:assert stage_for_failure(emit(wrong),p,prior9_selected[3])==' telemetry=invalid'
for stage in ('afterrun-configured','afterrun-compare'):
    sample_after={**r,'stage':stage,'substep':None,'miniSubstep':None,'miniDenial':None};assert f'stage={stage},phase=body' in stage_for_failure(emit(sample_after),p,prior9_selected[0])
# Precise case-stage binding for the five new finite labels (structured and legacy).
new_media_stages={'stock-main-role-revoke','stock-media-zone','stock-main-media-action','stock-main-media-original','stock-main-media-return'}
assert new_media_stages<=set(p['telemetrySchema']['STAGES'])
for stage in new_media_stages:
    for cid in expected_v10+[effect,prior9_selected[0],prior9_selected[3],'foreign-secret']:
        valid=('direct-role-revocation' in cid if stage=='stock-main-role-revoke' else 'daily-media-brain-' in cid if stage=='stock-media-zone' else 'daily-media-' in cid)
        row={**r,'stage':stage,'substep':None,'miniSubstep':None,'miniDenial':None}
        parsed=stage_for_failure(emit(row)+b'secret raw\n',p,cid);assert ('stage='+stage in parsed) if valid else parsed==' telemetry=invalid';assert 'secret' not in parsed
        legacy=stage_for_failure(f'Direct stock fixture failed at {stage}: Error\nsecret raw\n'.encode(),p,cid);assert ('stage='+stage in legacy) if valid else legacy==' telemetry=invalid';assert 'secret' not in legacy
# Every new M5/Original label must remain in the exact source family and
# exact current case, body phase only. Foreign media/role/Afterrun case cannot
# borrow its finite observation and no private console ticket is reflected.
for stage,labels,owners in [('m5-trace',p['telemetrySchema']['M5_TRACE_SUBSTEPS'],[f'current-{w}-brain-effect-{d}-current-mini-stock' for w in (320,1280) for d in ('light','switch')]),('stock-main-editor-original',p['telemetrySchema']['EDITOR_ORIGINAL_SUBSTEPS'],['current-1280-rule-original','current-1280-scene-original','current-1280-rule-original-editor','current-1280-scene-original-editor'])]:
    for sub in labels:
        row={**r,'stage':stage,'phase':'body','substep':sub,'miniSubstep':None,'miniDenial':None}
        for owner in owners:
            rendered=stage_for_failure(emit(row)+b'PRIVATE-RAW-NOT-EMITTED\n',p,owner);assert f',substep={sub}' in rendered and 'PRIVATE' not in rendered
        for other in [expected_v10[0],expected_v10[-1],prior9_selected[0],'foreign-secret']:assert stage_for_failure(emit(row),p,other)==' telemetry=invalid'
        for wrong in [{**row,'phase':'cleanup'},{**row,'phase':'outer'},{**row,'stage':'stock-main-selection'},{**row,'stage':'stock-main-media-original'}]:assert stage_for_failure(emit(wrong),p,owners[0])==' telemetry=invalid'
for value in p['telemetrySchema']['M5_OBSERVER_SUBSTEPS']:
    malformed={**p,'telemetrySchema':{**p['telemetrySchema'],'M5_OBSERVER_SUBSTEPS':[x for x in p['telemetrySchema']['M5_OBSERVER_SUBSTEPS'] if x!=value]}}
    assert stage_for_failure(emit({**r,'stage':'m5-trace','substep':value,'miniSubstep':None,'miniDenial':None}),malformed,effect)==' telemetry=invalid'
for stage,value,cid in [('m5-trace','m5-trace-observer-private-ticket',effect),('stock-main-editor-original','editor-original-frame-raw-secret',prior9_selected[3])]:
    assert stage_for_failure(emit({**r,'stage':stage,'substep':value,'miniSubstep':None,'miniDenial':None}),p,cid)==' telemetry=invalid'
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
print('PASS: exact ordinary workflow restoration, six IDs, 45m job / two independent 15m opt-in steps, 2×2 exact current afterrun/M5/representative Original argv/terminals, retained strict media/role canaries, historical V2–V10 receipts only and all 215 stable identities/HOLD; cross-tranche/foreign/raw/duplicate/secondary negatives, finite telemetry. Source only.')
