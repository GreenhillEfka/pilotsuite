#!/usr/bin/env python3
"""Pure source/receipt tests. No browser, HA, network, subprocess fixture or provider."""
import argparse,collections,copy,hashlib,json,re,shlex,subprocess,tempfile,sys
from pathlib import Path
from receipts import summary,terminal,stage_for_failure,classify,component_phase,tranche_plan,hue_view,hue_classify,hue_summary,HUE_CONTRACT,HUE_MATCH,HUE_A,HUE_B,device_view,device_classify,device_summary,DEVICE_A,DEVICE_B
D=Path(__file__).parent
active=json.loads((D/'plan.json').read_text());prior19=active['actualV19'];base=active['baseTree']
# Preserve all V19 supplemental source canaries as a historical selected view.
# Runtime uses only the distinct four current stock mode rows in active.
live=copy.deepcopy(active);live.update(selected=prior19['selected'],tranches=prior19['tranches'],selectedDirectModes=0,selectedSupplementalHueModes=3,selectedMaximumSecondsIncludingKillGrace=250,totalSelectedMaximumSecondsIncludingKillGrace=375,sourceImpactRequalification=[])
# V19's prior 68-pin source view predates the explicit stock-entry source dependency.
assert len(active['pinnedFilesSHA256'])==69 and active['pinnedFilesSHA256']['scripts/stock_entry_browser_fixture.py']==active['currentDeviceCoverage']['sourcePins']['scripts/stock_entry_browser_fixture.py']
live['pinnedFilesSHA256']={k:v for k,v in active['pinnedFilesSHA256'].items() if k!='scripts/stock_entry_browser_fixture.py'}
p=copy.deepcopy(live)
# V18 parser canaries are deliberately historical. Preserve their exact
# selected/tranche view instead of treating old receipts as live or dropping
# any old identity/assertion. Only supplemental selections exist at runtime.
prior18=live['actualV18'];p.update(selected=prior18['selected'],tranches=prior18['tranches'],sourceImpactRequalification=prior18['sourceImpactRequalification'],selectedDirectModes=2,selectedMaximumSecondsIncludingKillGrace=125,totalSelectedMaximumSecondsIncludingKillGrace=250)
by={x['id']:x for x in p['execution']};selected=p['selected']
sha=lambda b:hashlib.sha256(b).hexdigest()
assert p['requiredJobIds']==['test','container','browser','mobile-webkit','source','protocol']
assert len(by)==151 and len(selected)==len(set(selected))==2 and set(selected)<=set(by)
assert set(p['tranches'])=={'a','b'} and p['tranches']['a']['selected']+p['tranches']['b']['selected']==selected
for phase in ('a','b'):
    tranche=tranche_plan(p,phase);assert len(tranche['selected'])==1 and not tranche['componentPhases']
    assert sum(by[x]['timeoutSeconds']+5 for x in tranche['selected'])==p['tranches'][phase]['boundSeconds']==125 < 890
assert p['selectedMaximumSecondsIncludingKillGrace']==125 and p['totalSelectedMaximumSecondsIncludingKillGrace']==250
expected_v10=[f'current-{w}-daily-media-zone-{action}-current-mini-stock' for w in (320,1280) for action in ('pause','play')]+['current-320-direct-role-revocation-current-mini-stock']+[f'current-{w}-daily-media-brain-{action}-current-mini-stock' for w in (320,1280) for action in ('pause','play')]+['current-1280-direct-role-revocation-current-mini-stock']
prior9_selected=['current-320-direct-afterrun-compare-current-mini-stock','current-1280-direct-afterrun-compare-current-mini-stock','current-1280-brain-effect-light-current-mini-stock','current-1280-rule-original','current-1280-scene-original']
expected_v12_a=['current-320-house-shared-switches','current-320-brain-partial-house-overview','current-320-zone-b-condition-original']
expected_v12_b=['current-320-zone-observation-current-mini-stock','current-320-zone-observation-no-profile-current-mini-stock','current-320-zone-observation-stale-current-mini-stock']
expected_v12=expected_v12_a+expected_v12_b
prior12=p['actualV12'];historical_gen=prior12['assetGeneration'];v12_by={e['id']:e for e in prior12['executionRows']}
assert prior12['selected']==expected_v12 and prior12['tranches']['a']['selected']==expected_v12_a and prior12['tranches']['b']['selected']==expected_v12_b
assert list(v12_by)==expected_v12 and sha(json.dumps(prior12['executionRows'],sort_keys=True,separators=(',',':')).encode())=='ae0e908fc97d3ce8df713421f67c14710d4c53239c4cfd078ba86fa960192f34' and historical_gen=='28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41'
expected_v13={phase:[f'current-{w}-{m}' for m in ('direct-styx-menu','brain-complete-house-overview','brain-partial-house-overview','zone-observation-current-mini-stock','zone-observation-no-profile-current-mini-stock','zone-observation-stale-current-mini-stock')] for phase,w in (('a',320),('b',1280))}
prior13=p['actualV13'];v13_by={e['id']:e for e in prior13['executionRows']}
assert prior13['selected']==expected_v13['a']+expected_v13['b'] and all(prior13['tranches'][k]['selected']==v for k,v in expected_v13.items())
assert list(v13_by)==prior13['selected'] and all(by[k]==v for k,v in v13_by.items())
assert prior13['status']=='HISTORICAL_ONLY_NOT_CURRENT_RECEIPTS' and prior13['candidate']=='b9860163780163f696d698b7ca3937daf9be8402' and prior13['tree']=='fc488c7020aa1b5f34e7da7820a0bc5bbea4bed0' and prior13['baseTree']=='4aca32acef225a9fd6d1bdbe046fa597fb5a9a34' and prior13['runId']==52200942433
assert prior13['planSHA256']=='ec193e662e3c3a538ff77eda9c36c6d2960948102594f0155789081b2268106d' and prior13['assetGeneration']==p['assetGeneration']
assert prior13['receiptIntegrity']=={'a':True,'b':True} and prior13['receiptLogSHA256ByTranche']=={'a': '719213e9853a10dcd0ba51a87eb2e8aa995d80e763f125a821cd50c067ea8f47', 'b': 'a36798f41e53b27c5cbbdcb09e269529986cc3c4b5a9d1c63d44263f43b45e7c'}
assert set(prior13['receipts'])==set(prior13['selected']) and all(r['rawExit']==r['exit'] and r['status']=='HISTORICAL_ONLY' for r in prior13['receipts'].values())
assert [(prior13['receipts'][i]['exit'],prior13['receipts'][i]['sha256']) for i in prior13['selected']]==[(0, 'f06738e9284197d6f2feac01b92eb3ce4d13dfd8dfec8f3ff5bae347abee3cf7'), (1, 'd17da620af3b99ed44808274fdcf4fc1adc16b2b474504cbc90d63ded8e297c6'), (1, 'd17da620af3b99ed44808274fdcf4fc1adc16b2b474504cbc90d63ded8e297c6'), (0, '8906215899293112b8a5975a067424b34056b43de1817bd94b3ea56a10952871'), (0, '19927d5df4313aaebc05ae5c5f2cf036ec6718f435d171ac9c4fcf90a489621d'), (0, 'd1d5cac3e1968ba4e835aaa3d013b5fb024209de70b8cb77604947b6e0ff2cd2'), (0, '39e1df27f5c816c600c0cde7efdab280562ceb6ba74ebb5b1cc470351443f0b5'), (1, 'd17da620af3b99ed44808274fdcf4fc1adc16b2b474504cbc90d63ded8e297c6'), (1, 'd17da620af3b99ed44808274fdcf4fc1adc16b2b474504cbc90d63ded8e297c6'), (0, 'b0f63d1d3e760103c8e535a1c3fc8570589d87f5102d987ff56967956b98d90e'), (0, '1a165b0daa55c71d69254023a5e2572e22730a7f8f0b61ff1fe092accf22a8e4'), (0, 'c4cb7044a486cfd32ecaacb1c188f09795211bd8f91de9cd4216a5351078663c')]
assert sha(json.dumps(prior13,sort_keys=True,separators=(',',':')).encode())=='e7827b24db775ceb3f78102946789887339ad707f77a8bd1804cdc99771acf29'
green13={k for k,r in prior13['receipts'].items() if r['exit']==0};red13=set(prior13['receipts'])-green13
assert len(green13)==8 and all('direct-styx-menu' in k or 'zone-observation' in k for k in green13)
assert len(red13)==4 and all('house-overview' in k and prior13['receipts'][k]['terminal']=='PROGRAM_EXIT' and prior13['receipts'][k]['finiteFailure']=='stage=setup,phase=body,type=Error,category=CHILD_EXIT,loc=COCKPIT:1031:69;stage=setup,phase=cleanup,type=AssertionError,category=ASSERTION,loc=COCKPIT:1001:10' for k in red13)
expected_v14={phase:[f'current-{w}-brain-{mode}-house-overview' for mode in ('complete','partial')] for phase,w in (('a',320),('b',1280))}
prior14=p['actualV14'];v14_by={e['id']:e for e in prior14['executionRows']}
assert prior14['status']=='HISTORICAL_ONLY_NOT_CURRENT_RECEIPTS' and prior14['candidate']=='83ae0755f1c5ae876626305e89eb5ba8c0171866' and prior14['tree']=='3ce1c5422f70636de2e9fdb23ebde74d92883396' and prior14['baseTree']=='2601814dec09eeaa7ce01becfb2a57a5186d44d8' and prior14['runId']==52203985105
assert prior14['planSHA256']=='f7bc5d62c6d17b8f514a1865e12421ea25ebf5b83463ea18b78ba05337b81fe3' and prior14['assetGeneration']==p['assetGeneration']
assert prior14['receiptIntegrity']=={'a':True,'b':True} and prior14['receiptLogSHA256ByTranche']=={'a': 'f517befad7d06e556d9827063fd6540bc1c3584bbe43eddfb12ae495b05a9ff8', 'b': '1452d1c8aba4bdf5532cc50e3d41d733381e8238ce0cd0503c46ff6d64c42e1d'}
assert list(v14_by)==prior14['selected'] and all(by[k]==v for k,v in v14_by.items())
assert set(prior14['receipts'])==set(prior14['selected']) and all(r['rawExit']==r['exit'] and r['status']=='HISTORICAL_ONLY' for r in prior14['receipts'].values())
assert [(prior14['receipts'][i]['exit'],prior14['receipts'][i]['sha256']) for i in prior14['selected']]==[(1, '8ce0c527c0c1ca3565aec5132710449e038c73717a2a487bebab19c2af0c5cb6'), (1, '8ce0c527c0c1ca3565aec5132710449e038c73717a2a487bebab19c2af0c5cb6'), (0, '2b7223df49c26961cfdc1111b09464fee0c67f445cbbd57b0f7fb457f6192fe2'), (0, 'adfcace0d7999ccc69b7b486e0852f8ddf88607993458ca7190fe9f3c6a7f783')]
assert sha(json.dumps(prior14,sort_keys=True,separators=(',',':')).encode())=='25a1c6f2aad338f7b4decb5e1827658988c94524fd317892ecf0ab20a38ad278'
green14={k for k,r in prior14['receipts'].items() if r['exit']==0};red14=set(prior14['receipts'])-green14
assert green14==set(expected_v14['b']) and red14==set(expected_v14['a']) and all(prior14['receipts'][k]['terminal']=='EXACT_TERMINAL_PROOF' for k in green14)
assert all(prior14['receipts'][k]['terminal']=='PROGRAM_EXIT' and prior14['receipts'][k]['finiteFailure']=='stage=stock-main-zones,phase=body,type=TimeoutError,category=TIMEOUT,loc=COCKPIT:2583:36' for k in red14)
# V15 independently authenticated raw two mobile receipts, historical only.
prior15=p['actualV15'];v15_by={e['id']:e for e in prior15['executionRows']}
assert sha(json.dumps(prior15,sort_keys=True,separators=(',',':')).encode())=='7702f4b4f151373184bbac6fb609c4b747eedee41420b33a0ad452002654351e'
assert prior15['selected']==expected_v14['a'] and set(prior15['selected'])==red14 and prior15['tranches']=={'a':{'boundSeconds':125,'purpose':'retry exact House mobile drawer fixture correction only; not full product gate','selected':[prior15['selected'][0]]},'b':{'boundSeconds':125,'purpose':'retry exact House mobile drawer fixture correction only; not full product gate','selected':[prior15['selected'][1]]}}
assert list(v15_by)==prior15['selected'] and all(by[k]==v for k,v in v15_by.items()) and all(x['exit']==x['rawExit']==0 and x['status']=='HISTORICAL_ONLY' and x['terminal']=='EXACT_TERMINAL_PROOF' for x in prior15['receipts'].values())
assert prior15['receiptIntegrity']=={'a':True,'b':True} and set(prior15['receipts'])==red14 and prior15['assetGeneration']==p['assetGeneration']
assert prior15['candidate']=='691633d5d957a1a976aaf151d231b98e1c9f1e4d' and prior15['tree']=='7ea03be022469881a3347a0321d208fafd9c5615' and prior15['runId']==52206649518
assert prior15['receiptLogSHA256ByTranche']=={'a': '8e1b418e7aa166540c51006f94ae5ac8f1a63378105c402c3c80cb5dd842aed6', 'b': '40529660aa7777f8284ea53ee945e3ab6170f9a9b21e9eec6e5f6db3213d8d7d'}
assert [prior15['receipts'][k]['sha256'] for k in prior15['selected']]==['897ac76c3c649ef6e2cb3327baef135fa70b5d70b1fe28290711150039d7c5f4', '5f3c88e6cccb2c4c498e0b12c9a3a07457917968514a81f331ceffcd51498365']
green15=set(prior15['receipts'])
expected_v16=['current-320-current-mini-stock', 'current-320-brain-effect-switch-current-mini-stock', 'current-1280-zone-label-original-current-mini-stock', 'current-1280-current-mini-stock', 'current-1280-brain-effect-switch-current-mini-stock', 'current-1280-zone-label-save-current-mini-stock']
prior16=p['actualV16'];v16_by={e['id']:e for e in prior16['executionRows']}
assert sha(json.dumps(prior16,sort_keys=True,separators=(',',':')).encode())=='f5242595809a6a8e16546434baca9eb5fc1c5f17daa38e094baa2b7f922800a2'
assert prior16['selected']==expected_v16 and prior16['tranches']['a']['selected']==expected_v16[:3] and prior16['tranches']['b']['selected']==expected_v16[3:]
assert list(v16_by)==expected_v16 and all(by[k]==v for k,v in v16_by.items())
assert prior16['candidate']=='1405ef801fa1593d456f49ba48e254b4de0922d9' and prior16['tree']=='133bebd98e829d79abc29f6c5d2b28072c2e5b94' and prior16['runId']==52208558952
assert prior16['planSHA256']=='1c92c989c24ddc60f8f80b5ff341cf597df46821957ac767fd269db028396de8' and prior16['receiptLogSHA256ByTranche']=={'a': '7c9fdd7558b1d58047d4040d746ed88c8896de43c2dd5e0910fea3902bef710e', 'b': '66b808e4d3ff09ebcc9e2fe756d045e4deb01bb5843c0381f25cad84b2f3da9f'} and prior16['receiptIntegrity']=={'a':True,'b':True}
assert prior16['assetGeneration']==p['assetGeneration'] and prior16['status']=='HISTORICAL_ONLY_NOT_CURRENT_RECEIPTS'
assert set(prior16['receipts'])==set(expected_v16) and all(v['exit']==v['rawExit'] and v['status']=='HISTORICAL_ONLY' for v in prior16['receipts'].values())
assert [(prior16['receipts'][k]['exit'],prior16['receipts'][k]['sha256']) for k in expected_v16]==[(0, '656b4549fe055faf7150c9ce1b475cdcff8070c9124d7f9b8d90475a39cc73a5'), (1, '95f6e105f368bc3bc1170f40b26a437047b60a5b8c1e0bb574186f6ca2aaf7bb'), (1, '447b04fbcb2af55921695373352091a75918a8c37fd2166aee9a1b971499cc50'), (0, '7a06bc1165d241a14f149af551e5226db15f45ec531fcdd939b61cb46ec75208'), (1, '6578cf26ef96c5581e2bc10e0481f6090ce9c1a1f5c104c50a66988eb5280a6d'), (1, '55bf9692fea415658410a76c4f1c60ec7a89d21d946831e1c514cd03e51e4dc0')]
green16={k for k,v in prior16['receipts'].items() if v['exit']==0};red16=set(expected_v16)-green16
assert green16=={expected_v16[0],expected_v16[3]} and len(red16)==4 and all(prior16['receipts'][k]['terminal']=='EXACT_TERMINAL_PROOF' for k in green16)
assert all(prior16['receipts'][k]['terminal']=='PROGRAM_EXIT' for k in red16)
assert all('m5-trace-observer-pending' in prior16['receipts'][k]['finiteFailure'] for k in (expected_v16[1],expected_v16[4]))
assert all(prior16['receipts'][k]['finiteFailure']=='stage=stock-main-selection,phase=body,type=TimeoutError,category=TIMEOUT,loc=COCKPIT:3994:23' for k in (expected_v16[2],expected_v16[5]))
expected_v17=['current-handoff-320-1280', 'current-320-zone-b-crosslinks', 'current-1280-zone-b-original-repeat']
prior17=p['actualV17'];v17_by={e['id']:e for e in prior17['executionRows']}
assert sha(json.dumps(prior17,sort_keys=True,separators=(',',':')).encode())=='0f5bee7b399fa9ec8054526558f25c69073cd8fd0f6a81a1efe15bbbe235e832'
assert prior17['selected']==expected_v17 and prior17['tranches']['a']['selected']==expected_v17[:1] and prior17['tranches']['b']['selected']==expected_v17[1:]
assert list(v17_by)==expected_v17 and all(by[k]==v for k,v in v17_by.items())
assert prior17['candidate']=='d84d0e17d67dcf2432f948372058beeccd1139ec' and prior17['tree']=='213f79f16763f5757c6a746998f52a2689e1ad89' and prior17['runId']==52210031321
assert prior17['planSHA256']=='da083da82070fed199630248f2c78ecaff053c38891fb37c0ba08b9c5298b5ca' and prior17['receiptLogSHA256ByTranche']=={'a': 'ee1aca8a037187504578731daba660a9dfd548c351502c8361461e71bf904fa1', 'b': '54ca49f2002f41f2199da7318414935d55db3c20bb6381321383b168c3f0dec8'} and prior17['receiptIntegrity']=={'a':True,'b':True}
assert prior17['receiptSummaryStatusesByTranche']=={'a': {'HOLD_PENDING_EXECUTION': 207, 'HOLD_SUBSTANTIVE_EQUIVALENCE': 8}, 'b': {'HOLD_PENDING_EXECUTION': 215}} and prior17['assetGeneration']==p['assetGeneration']
assert set(prior17['receipts'])==set(expected_v17) and all(v['exit']==v['rawExit']==0 and v['status']=='HISTORICAL_ONLY' and v['terminal']=='EXACT_TERMINAL_PROOF' for v in prior17['receipts'].values())
assert [prior17['receipts'][k]['sha256'] for k in expected_v17]==['1b5b504f02609bda7ac49190ce4ab34bedbb5021a87ed1f3f1a2586c4e3d9750', '10cb191b9d49bb667cff31f6bb7bac2b1af85a3c543579979dca59c73214729a', 'c574086ed703199126e0bdd7666d2fd18851c7b2e3c5f7a2f5982332729e18e8']
green17=set(prior17['receipts']);assert sum(len(v['currentCaseIds']) for v in v17_by.values())==4
expected_v18=['current-1280-zone-label-original-current-mini-stock', 'current-1280-zone-label-save-current-mini-stock']
assert selected==expected_v18 and p['tranches']['a']['selected']==selected[:1] and p['tranches']['b']['selected']==selected[1:]
assert set(p['diagnosticRepresentativeCasesV18']['deferredHistoricalGreen'])==green13|green14|green15|green16|green17 and len(p['diagnosticRepresentativeCasesV18']['deferredHistoricalGreen'])==17
assert p['diagnosticRepresentativeCasesV18']['selected']==selected and set(p['diagnosticRepresentativeCasesV18']['deferredActualV16Red'])==red16-set(selected)
assert set(selected)=={expected_v16[2],expected_v16[5]} and set(selected)<=red16 and not set(selected)&(green13|green14|green15|green16|green17)
assert all((set(selected)&set(v.get('receipts',{})))==(set(selected) if k in ('actualV16','actualV18') else set()) for k,v in p.items() if isinstance(v,dict))
assert all({x['id'] for x in p[field] if x['status']=='HOLD_HISTORICAL_PASS_NOT_CURRENT'}>=(green13|green14|green15|green16|green17) for field in ('priorGreenNotCurrent','deferredCorrectionHolds'))
assert p['latestCumulativeSourceV18']=={'appGeneration': 'da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613', 'appRuntimeTree': '1c43a55750c4b8ae34200689525459ec29afc4f4', 'appTree': '45e17324435bc697cc81e6d904a75adf76970b8e', 'baseCommit': 'a308b98279360ac02f4dc182bc8fac03ce569b4b', 'first9ManifestSHA256': 'a57780abfbcf3779a255a1819da5b5e611a2ba1e56b919ce8c8ac81e5073aa3d', 'houseMobileDrawerFixturePatchSHA256': 'f5bd2943dea9bdc7f3c531a7b023384994282079475d3a5d161fe17a4165dcea', 'manifestSHA256': 'f44a72aecd5078430a5b91dcc8013c993bbd966d8b255cc84aff70c5dd76908d', 'reviewedTemperatureOriginalPatchSHA256': 'f3e72919b87521600a8137c3687ca3c36cd7816de818468be4bc3d93c6b5099e', 'selectorBaseTree': '296c59f9c79585edd14c6797dbc9e88cce61d4dc', 'selectorCommit': '09458feaa9dcf63d7fd14b03b853613aff664bf0', 'selectorPatchSHA256': '8e19f1e3ef2c4067edb3cc349a43a64c21eeb94849ec59e1c373e88e1d3972c6', 'selectorTree': '3646601dbc0b0e5ba43bbfc2806b3571c8b1e44f', 'sourceUnchanged': False, 'status': 'SOURCE_REVIEW_PENDING_RUNTIME_HOLD', 'temperatureWitnessFixturePatchSHA256': '739153723c60d58189cedcee168d710bc34274dc3cb95768315b704f8c2e9836', 'priorPublicOrdinaryEquivalentCommit': 'aab8c291252bccacea0fb4b975717e4e80dd48cf', 'labelEditorFixturePatchSHA256': '8b18885d52933ca7a0aa2d1cd43e1256523686869bb8a3b8886cd5f1e87b67d3'} and p['latestCumulativeSourceV18']['selectorTree']==prior18['baseTree']
assert p['diagnosticRepresentativeCasesV17']['selected']==prior17['selected'] and p['diagnosticRepresentativeCasesV17']['physicalIds']==4 and set(p['diagnosticRepresentativeCasesV17']['deferredHistoricalGreen'])==green13|green14|green15|green16 and set(p['diagnosticRepresentativeCasesV17']['deferredActualV16Red'])==red16
assert not set(prior17['selected'])&set(prior16['selected'])
assert all({x['id'] for x in p[field] if x['status']=='HOLD_HISTORICAL_PASS_NOT_CURRENT'}>=(green13|green14|green15|green16) for field in ('priorGreenNotCurrent','deferredCorrectionHolds'))
assert {x['id'] for x in p['deferredCorrectionHolds'] if x['status']=='HOLD_HISTORICAL_RED_PENDING_CAUSAL_CORRECTION'}>=red16
assert p['latestCumulativeSourceV17']=={'appGeneration': 'da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613', 'appRuntimeTree': '1c43a55750c4b8ae34200689525459ec29afc4f4', 'appTree': '45e17324435bc697cc81e6d904a75adf76970b8e', 'baseCommit': 'c350deb1182ee1b58bc6512afea25b221663acdb', 'first9ManifestSHA256': '37798adc54d5a348b97b8dad3bb16c752adad241f8f99f4c882f8424989d821f', 'houseMobileDrawerFixturePatchSHA256': 'f5bd2943dea9bdc7f3c531a7b023384994282079475d3a5d161fe17a4165dcea', 'manifestSHA256': 'f44a72aecd5078430a5b91dcc8013c993bbd966d8b255cc84aff70c5dd76908d', 'reviewedTemperatureOriginalPatchSHA256': 'f3e72919b87521600a8137c3687ca3c36cd7816de818468be4bc3d93c6b5099e', 'selectorBaseTree': 'bc5becc9088c949bb9ce48456cd8aaeebfbdfc87', 'selectorCommit': '76baf4a88ef176a22857ee5b2a86c1acf945c665', 'selectorPatchSHA256': 'd8e0da0a8b12157c0dde70759dee802bf1c3dcf510cb3b1f3a1d75e4e2a46cab', 'selectorTree': 'd7e96df65070f036f53fc9f053f530b801962b89', 'status': 'SOURCE_REVIEW_PENDING_RUNTIME_HOLD', 'temperatureWitnessFixturePatchSHA256': '739153723c60d58189cedcee168d710bc34274dc3cb95768315b704f8c2e9836', 'publicOrdinaryEquivalentCommit': '59a3b37653ce2c5f0b42f46efc1012e211c78031', 'sourceUnchanged': True} and p['latestCumulativeSourceV17']['selectorTree']=='d7e96df65070f036f53fc9f053f530b801962b89'
assert set(p['diagnosticRepresentativeCasesV16']['deferredHistoricalGreen'])==green13|green14|green15 and p['diagnosticRepresentativeCasesV16']['selected']==prior16['selected']
assert not set(selected)&(green13|green14|green15)
assert all(not set(prior16['selected'])&set(v.get('receipts',{})) for k,v in p.items() if isinstance(v,dict) and k not in ('actualV16','actualV18'))
# The exact current auth pair and B crosslinks requalify only their known
# older generation PASS, never a current receipt or a newly failed mode.
old_overlap={'priorAttempt':{prior17['selected'][0]},'actualV5':{prior17['selected'][1]},'actualV6':{prior17['selected'][1]}}
for k,v in p.items():
    if not isinstance(v,dict) or 'receipts' not in v or k=='actualV17':continue
    overlap=set(prior17['selected'])&set(v['receipts'])
    assert overlap==old_overlap.get(k,set())
    assert all(v['receipts'][i]['exit']==0 for i in overlap)
    if overlap:assert v.get('assetGeneration')!=p['assetGeneration']
assert all({x['id'] for x in p[field] if x['status']=='HOLD_HISTORICAL_PASS_NOT_CURRENT'}>=(green13|green14|green15) for field in ('priorGreenNotCurrent','deferredCorrectionHolds'))
assert p['latestCumulativeSourceV16']=={'appGeneration': 'da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613', 'appRuntimeTree': '1c43a55750c4b8ae34200689525459ec29afc4f4', 'appTree': '45e17324435bc697cc81e6d904a75adf76970b8e', 'baseCommit': '409b4866fb0739539ae021ba3ab2dbc5fdcf5b8b', 'first9ManifestSHA256': '37798adc54d5a348b97b8dad3bb16c752adad241f8f99f4c882f8424989d821f', 'houseMobileDrawerFixturePatchSHA256': 'f5bd2943dea9bdc7f3c531a7b023384994282079475d3a5d161fe17a4165dcea', 'manifestSHA256': 'f44a72aecd5078430a5b91dcc8013c993bbd966d8b255cc84aff70c5dd76908d', 'selectorBaseTree': 'bc5becc9088c949bb9ce48456cd8aaeebfbdfc87', 'selectorCommit': '1473c9e83a5ec9d97b336c7deeeb05ef8e85e19b', 'selectorPatchSHA256': 'd8e0da0a8b12157c0dde70759dee802bf1c3dcf510cb3b1f3a1d75e4e2a46cab', 'selectorTree': 'd7e96df65070f036f53fc9f053f530b801962b89', 'status': 'SOURCE_REVIEW_PENDING_RUNTIME_HOLD', 'temperatureWitnessFixturePatchSHA256': '739153723c60d58189cedcee168d710bc34274dc3cb95768315b704f8c2e9836', 'reviewedTemperatureOriginalPatchSHA256': 'f3e72919b87521600a8137c3687ca3c36cd7816de818468be4bc3d93c6b5099e'} and p['latestCumulativeSourceV16']['selectorTree']=='d7e96df65070f036f53fc9f053f530b801962b89'
assert not set(selected)&(green13|green14) and set(p['diagnosticRepresentativeCasesV15']['deferredHistoricalGreen'])==green13|green14
assert all({x['id'] for x in p[field] if x['status']=='HOLD_HISTORICAL_PASS_NOT_CURRENT'}>=(green13|green14) for field in ('priorGreenNotCurrent','deferredCorrectionHolds'))
assert p['latestCumulativeSourceV15']['selectorTree']=='d59ce643c27629b6c24a4977c5818cbdbb953c9b' and p['latestCumulativeSourceV15']['selectorBaseTree']=='7a5bceab2c9b3edc87bda19662a1a9d0aeed6a4f'
assert p['latestCumulativeSourceV15']['selectorCommit']=='98874c05d110c862fa317cffe072a524cac82439' and p['latestCumulativeSourceV15']['baseCommit']=='2e78093b7d4d7b1985e213147c5d9174077b4160'
assert p['latestCumulativeSourceV15']['selectorPatchSHA256']=='c371a71a66a6c99293903dd1d6dc048b5c763e2f59aacd5db383664abfaa82d4' and p['latestCumulativeSourceV15']['first9ManifestSHA256']=='ac95407d2e01fe79f3fefa47d00572bc6d2fe93b8b33a24b30f0edc7adee91ab'
assert p['latestCumulativeSourceV15']['houseMobileDrawerFixturePatchSHA256']=='f5bd2943dea9bdc7f3c531a7b023384994282079475d3a5d161fe17a4165dcea' and p['latestCumulativeSourceV15']['appGeneration']==p['assetGeneration']
assert p['latestCumulativeSourceV15']['manifestSHA256']==p['latestCumulativeSourceV14']['manifestSHA256']
assert prior14['selected']==expected_v14['a']+expected_v14['b'] and set(prior14['selected'])==red13 and all(prior14['tranches'][k]['selected']==v for k,v in expected_v14.items())
assert all({x['id'] for x in p[field] if x['status']=='HOLD_HISTORICAL_PASS_NOT_CURRENT'}>=green13 for field in ('priorGreenNotCurrent','deferredCorrectionHolds'))
assert not set(selected)&green13 and set(p['diagnosticRepresentativeCasesV14']['deferredHistoricalGreen'])==green13
assert p['assetGeneration']=='da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613'
assert p['latestCumulativeSourceV13']['selectorTree']=='4aca32acef225a9fd6d1bdbe046fa597fb5a9a34' and p['latestCumulativeSourceV13']['selectorBaseTree']=='6bfe49ae4bcd57a23edfc5669c99e4696b36e774'
assert p['latestCumulativeSourceV14']['selectorTree']=='2601814dec09eeaa7ce01becfb2a57a5186d44d8' and p['latestCumulativeSourceV14']['selectorBaseTree']=='58847bcd171249b8af066155169fa623d5328855'
assert p['latestCumulativeSourceV14']['selectorCommit']=='ba0a161f623d9b6da2817510980127d9f3cf88b7' and p['latestCumulativeSourceV14']['baseCommit']=='015ce8306176bef96b540dd70b4bd081499408fd'
assert p['latestCumulativeSourceV14']['selectorPatchSHA256']=='93d48d3193936ec318ec3452c159c25b132ad051a2da979686b56139bc89c02c' and p['latestCumulativeSourceV14']['first9ManifestSHA256']=='b8c748211147aeb5467dbf29ee2a4df84ab9d5e2764190b7906f777e49d0bf03'
assert p['latestCumulativeSourceV14']['appGeneration']==p['assetGeneration'] and p['latestCumulativeSourceV14']['manifestSHA256']==p['latestCumulativeSourceV13']['manifestSHA256'] and p['telemetrySchema']['FILE_LINES']['CORE']==1528
assert p['latestCumulativeSourceV13']['appGeneration']==p['assetGeneration'] and p['latestCumulativeSourceV13']['manifestSHA256']=='f44a72aecd5078430a5b91dcc8013c993bbd966d8b255cc84aff70c5dd76908d'
assert prior12['status']=='HISTORICAL_ONLY_NOT_CURRENT_RECEIPTS' and prior12['candidate']=='dd3111346ad9d1fac174773c2310f3199411c232' and prior12['tree']=='fae9f41ad01a34cda87f59405be2ba0026ea35ad' and prior12['runId']==52195096121
assert prior12['receiptIntegrity']=={'a':True,'b':True} and prior12['receiptLogSHA256ByTranche']=={'a':'5cecfaa9ee07cb8f986b9563a363b4cb85096d807475f2ed11d4a80be8b763b7','b':'437024ce15cb8e376e66770f799741b11ccd7ddddb4ef4a0b2031aa91c477016'}
assert set(prior12['receipts'])==set(expected_v12)
assert "plan['actualV10'],plan['actualV11'],plan['actualV12'],plan['actualV13'],plan['actualV14'],plan['actualV15'],plan['actualV16'],plan['actualV17'],plan['actualV18'],plan['actualV19']):" in (D/'receipts.py').read_text()
assert [(prior12['receipts'][i]['exit'],prior12['receipts'][i]['sha256']) for i in expected_v12]==[(0,'e8232239d04354fd5a645e42c7dd92ecc1300cb00fefa779b63877a035c1b482'),(0,'6174208e1f6f1c79216cbb3ec39e4d99482dc76c9df58133004918bf0df3669d'),(1,'ea5d66c6f7795680b254fb9aa9ee1d880de6c1cb3c719b0b5a4312e91d101ddb'),(1,'9f6fa8118fc78c498672d4ed9de5e58b5b849f7ad4de329d32114f6dc871d6e2'),(1,'fdba599e3e5527552c7b69e9b45c229750d3d3ff617058b90426d6ec7208543a'),(1,'a4b95de5a92656f5490217f1a7c8668a001fa10f815ec6da454e16e862c48577')]
assert all(x['status']=='HISTORICAL_ONLY' and x['rawExit']==x['exit'] for x in prior12['receipts'].values())
assert 'loc=COCKPIT:3098:16' in prior12['receipts'][expected_v12_a[2]]['finiteFailure']
assert 'loc=COCKPIT:2742:14' in prior12['receipts'][expected_v12_b[0]]['finiteFailure']
assert all('loc=COCKPIT:867:69;stage=stock-main-audit,phase=cleanup' in prior12['receipts'][i]['finiteFailure'] for i in expected_v12_b[1:])
assert not set(selected)&set(expected_v10) and not set(selected)&set(prior9_selected)

allcases=[c for e in by.values() for c in e['currentCaseIds']];assert len(allcases)==len(set(allcases))==p['fullCurrentDirectModes']==62
selcases=[c for i in selected for c in by[i]['currentCaseIds']];assert len(selcases)==len(set(selcases))==2
rows=p['legacyIdentities'];assert len(rows)==len({r['identity'] for r in rows})==215 and collections.Counter(r['step'] for r in rows)=={11:1,14:35,15:177,19:2}
assert collections.Counter(bool(r['retiredPremise']) for r in rows)=={True:125,False:90}
assert all(r['executionIds'] and set(r['executionIds'])<=set(by) and r['remainingHoldIds'] and set(r['remainingHoldIds'])<=set(p['remainingHolds']) for r in rows)
assert sha(json.dumps(rows,sort_keys=True,separators=(',',':')).encode())=='ceab1a1b99c6313085920db435718aa595ef79322c743400ac88b093b825b9eb'
legacy_cases={c for r in rows for c in r['currentCaseIds']}
supplements=p['supplementalCurrentCoverage'];assert len(supplements)==1 and supplements[0]['id']=='current-1280-brain-partial-house-overview' and supplements[0]['currentCaseIds']==['1280:--brain-partial --house-overview']
assert supplements[0]['status']=='SOURCE_READY_RUNTIME_HOLD_NOT_EQUIVALENCE' and set(supplements[0]['remainingHoldIds'])<=set(p['remainingHolds'])
supp_cases=set(supplements[0]['currentCaseIds']);assert not legacy_cases&supp_cases and legacy_cases|supp_cases==set(allcases)
assert all('scripts/test_legacy_habitus_app_ingress.cjs' not in by[i]['argv'] for i in selected)
commands=[shlex.split(x) for x in (D/'cases.sh').read_text().splitlines() if x.lstrip().startswith('ci_check record_case ')]
contract,by_hue,current_a=hue_view(live,'a');_,_,current_b=hue_view(live,'b');assert current_a==HUE_A and current_b==HUE_B
device_contract,devices,device_a=device_view(active,'a');_,_,device_b=device_view(active,'b')
assert device_a==DEVICE_A and device_b==DEVICE_B
assert commands==[['ci_check','record_case',i,'120',*devices[i]['argv']] for i in DEVICE_A+DEVICE_B]
# Historical V18 argv retained exactly in independently authenticated rows.
assert prior18['executionRows']==[by[i] for i in selected]
new_independent={r['id'] for r in p['newIndependentCoverage']}
oldgreen={i for i,r in p['actualV6']['receipts'].items() if r['exit']==0}
effect='current-1280-brain-effect-light-current-mini-stock';climate='current-1280-daily-climate-current-mini-stock'
assert len(oldgreen)==6 and set(p['actualV6']['receipts'])-oldgreen=={effect}
assert p['actualV6']['status']=='HISTORICAL_ONLY_NOT_CURRENT_RECEIPTS' and p['actualV6']['receiptLogSHA256']=='45c6b4391d8d82e44bd78b53874ba65076bad7d087b80b27f1f67ebe1b57c624'
assert new_independent=={'current-320-zone-b-condition-original','current-1280-zone-b-condition-original'}
assert not set(selected)&new_independent and expected_v12_a[2] in new_independent and not set(selected)&oldgreen and set(prior17['selected'])&oldgreen=={prior17['selected'][1]}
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
assert prior9['selected']==prior9_selected and set(prior9['receipts'])==set(prior9_selected) and not set(selected)&set(prior9_selected)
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
prior11=p['actualV11'];assert prior11['status']=='HISTORICAL_ONLY_NOT_CURRENT_RECEIPTS' and prior11['candidate']=='d90c3c37f4f52fabf46ba4873859f9238081d3ea' and prior11['tree']=='3565b2ac80d3b96d02e5b22bb72ab280216a6785' and prior11['runId']==52191985271
assert prior11['receiptLogSHA256ByTranche']=={'a':'5b9409a6ab9b664b812e7a3ac5b63bced79dd58b60121b79d0fe1d904474dc04','b':'b2a8cad9cde34b9a34b7be9a7f657b909d5f7b014384a2cbc00ff77ffa2abb2b'} and prior11['receiptIntegrity']=={'a':True,'b':True}
assert prior11['selected']==prior9_selected[:4] and set(prior11['receipts'])==set(prior11['selected']) and not set(selected)&set(prior11['selected'])
assert [(prior11['receipts'][k]['exit'],prior11['receipts'][k]['sha256']) for k in prior11['selected']]==[(124,'8f2985f4bd1a030a48c7af7c05801f33e539e3594cef4155e59117ff0d9b706d'),(1,'f857dd5dc6d49151a5a835c66410914d36ca76aae3020f40fb1b74a3cd833b78'),(1,'f85db972a8b01d3668dc151ce7ef7f199c5d54150d2161e56caf437eb77fb564'),(1,'7782bb1d5319208af4a0c78bbfce6fa343d39f16c537ad3d93a5042e565046e5')]
assert all(v['exit']==v['rawExit'] and v['status']=='HISTORICAL_ONLY' for v in prior11['receipts'].values())
assert 'loc=COCKPIT:3614:55;stage=afterrun-compare,phase=cleanup' in prior11['receipts'][prior11['selected'][0]]['finiteFailure']
assert 'loc=COCKPIT:2391:116' in prior11['receipts'][prior11['selected'][1]]['finiteFailure']
assert 'substep=m5-trace-observer-pending' in prior11['receipts'][prior11['selected'][2]]['finiteFailure']
assert 'substep=editor-original-frame-other-no-entity' in prior11['receipts'][prior11['selected'][3]]['finiteFailure']
assert p['diagnosticRepresentativeCasesV12']['bCondition']==expected_v12_a[2] and p['diagnosticRepresentativeCasesV12']['deferredVariants']==['current-1280-zone-b-condition-original',*prior11['selected']]
assert p['diagnosticRepresentativeCasesV12']['houseObservation']==expected_v12_a[:2]+expected_v12_b
assert len([e for e in by.values() if e['group']=='direct'])==61
for historical in ('priorAttempt','previousRetry','actualV4','actualV5','actualV6','actualV7','actualV8','actualV9','actualV10','actualV11'):
    assert set(prior13['selected'])&{k for k,v in p[historical].get('receipts',{}).items() if v['exit']==0}==({'current-320-direct-styx-menu'} if historical=='priorAttempt' else set())
    assert set(prior17['selected'])&{k for k,v in p[historical].get('receipts',{}).items() if v['exit']==0}==old_overlap.get(historical,set())
assert by[expected_v12_a[2]]['strictSingleDirectTerminal'] is True
assert prior13['sourceImpactRequalification']==['current-320-direct-styx-menu',expected_v12_a[1],*expected_v12_b]
assert p['conditional']=={} and p['sourceImpactRequalification']==selected
assert p['selectedComponentIdentities']==0 and p['selectedDirectModes']==2
components={c['id'] for v in p['componentPhases'].values() for c in v['cases']}
assert len(components)==9 and components==set(prior7['componentReceipts']) and not set(selected)&components and all(by[c]['group']=='component' and by[c]['oldComponentIds']==['step15:'+c.removeprefix('component-15-')] for c in components)
assert {k:v['boundSeconds'] for k,v in p['componentPhases'].items()}=={'tdz':190,'premises':285}
assert all(re.fullmatch(r'[0-9a-f]{64}',r['patchSHA256']) and set(r['paths'])<=p['pinnedFilesSHA256'].keys() for r in p['reviewedCorrections'])
assert 'PILOTSUITE_QA_FAILURE_RECEIPT=1' not in by[prior17['selected'][0]]['argv'] and all('PILOTSUITE_QA_FAILURE_RECEIPT=1' in by[i]['argv'] for i in prior17['selected'][1:]) and all('PILOTSUITE_QA_FAILURE_RECEIPT=1' in by[i]['argv'] for i in selected)
cases=(D/'cases.sh').read_text();assert 'record_component_phase' not in cases and 'case "$tranche" in' in cases and cases.count('ci_check record_case ')==4
for phase in ('a','b'):
    block=cases.split(' '+phase+')\n',1)[1].split('  ;;',1)[0];assert [shlex.split(line)[2] for line in block.splitlines() if line.strip()]==active['tranches'][phase]['selected']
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
    assert e['argv']==['env','PILOTSUITE_QA_FAILURE_RECEIPT=1',f'PROBE_WIDTH={width}',f'PILOTSUITE_QA_WEB_GENERATION={historical_gen}','node','scripts/test_app_direct_stock_cockpit_browser.cjs','--main-app',mode,'--current-mini-stock'],case_id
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
    assert e['argv']==['env','PILOTSUITE_QA_FAILURE_RECEIPT=1',f'PROBE_WIDTH={width}',f'PILOTSUITE_QA_WEB_GENERATION={historical_gen}','node','scripts/test_app_direct_stock_cockpit_browser.cjs','--main-app','--direct-afterrun-compare','--current-mini-stock']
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
   rec={'id':cid,'argv':['env','PILOTSUITE_QA_FAILURE_RECEIPT=1',f'PROBE_WIDTH={w}',f'PILOTSUITE_QA_WEB_GENERATION={historical_gen}','node','scripts/test_app_direct_stock_cockpit_browser.cjs','--main-app',mode,'--current-mini-stock'],'currentCaseIds':[f'{w}:{mode} --current-mini-stock'],'group':'direct','oldComponentIds':[],'secondaryProof':[{'kind':proof,'prefix':'STOCK_CURRENT_SINGLETON_MINI ','anchor':row[mini_key]['anchor']}],'strictSingleDirectTerminal':True,'terminalMarkerSubstrings':[t],'timeoutSeconds':120};v10_records.append(rec);v10_samples[cid]={'raw':(t+'\n').encode()+mline(row[mini_key]),'double':(t+'\n').encode()+mline(row[double_key]),'mini':row[mini_key],'othermini':row['mini'] if place=='brain' else row['brainMini']}
 w=320 if place=='zone' else 1280;row=v10_source[str(w)];r,t=row['lines'][:2];observed=json.loads(r.split(' ',1)[1]);assert len(observed)==13 and observed['width']==w
 mode='--direct-role-revocation';cid=f'current-{w}-direct-role-revocation-current-mini-stock';rec={'id':cid,'argv':['env','PILOTSUITE_QA_FAILURE_RECEIPT=1',f'PROBE_WIDTH={w}',f'PILOTSUITE_QA_WEB_GENERATION={historical_gen}','node','scripts/test_app_direct_stock_cockpit_browser.cjs','--main-app',mode,'--current-mini-stock'],'currentCaseIds':[f'{w}:{mode} --current-mini-stock'],'group':'direct','oldComponentIds':[],'secondaryProof':[{'kind':'role-revocation','prefix':'STOCK_DIRECT_ROLE_REVOCATION_PROOF ','width':w},{'kind':'singleton-mini','prefix':'STOCK_CURRENT_SINGLETON_MINI ','anchor':row['mini']['anchor']}],'strictSingleDirectTerminal':True,'terminalMarkerSubstrings':[t],'timeoutSeconds':120};v10_records.append(rec);v10_samples[cid]={'raw':(t+'\n').encode()+rline(observed)+mline(row['mini']),'double':(t+'\n').encode()+rline(observed)+mline(row['miniDouble']),'role':observed,'mini':row['mini'],'othermini':row['brainMini']}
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

# Five source-selected modes. Evaluate actual current
# receipt producers and the existing exact Mini offer/audit in an inert VM.
# These are NOT browser receipts, household evidence or a selected schedule.
house_exprs=re.findall(r'houseTerminal=Object\.freeze\((\{.*?\})\);',cockpit,re.S)
assert len(house_exprs)==2
house_shared_marker=re.search(r"else if\(houseShared\)(console\.log\('PASS stock Main App '.*?\);)",cockpit,re.S).group(1)
house_partial_marker=re.search(r"(console\.log\('PASS stock Main App Brain '.*?\);)",cockpit,re.S).group(1)
obs_producer=re.search(r"(console\.log\('STOCK_ZONE_OBSERVATION '\+JSON\.stringify\(\{.*?\}\)\);)",cockpit,re.S).group(1)
obs_marker=re.search(r"else if\(observationMode\)(console\.log\('PASS stock Main App '.*?\);)",cockpit,re.S).group(1)
house_obs_vm="""const vm=require('node:vm');let input='';process.stdin.on('data',v=>input+=v);process.stdin.on('end',()=>{const p=JSON.parse(input),out={},width=320;for(const mode of ['shared-switches','partial','--zone-observation','--zone-observation-no-profile','--zone-observation-stale']){let lines=[];const returned=mode.startsWith('--zone-observation')&&mode!=='--zone-observation-no-profile';let box={width,brainMode:'partial',brainOriginal:false,expected:{review:{rows:[{caption:'A'},{caption:'B'}]}},houseSeed:{mode:'partial',declaredRoots:14,rows:Array(13),rootComplete:false,review:{rows:Array.from({length:13},()=>({caption:''}))}},data:{anchor:'binary_sensor.direct_fixture_presence'},currentMiniRootReceipt:{id:'a'.repeat(32)},singletonMiniCanvasId:1,observationMode:mode,observationReturnMiniCanvasId:returned?2:null,count:mode==='--zone-observation'?2:1,observationHistoryReceipt:returned,console:{log:v=>lines.push(v)}};vm.createContext(box);if(mode==='shared-switches'||mode==='partial'){vm.runInContext('globalThis.house='+p.houseExprs[mode==='shared-switches'?0:1]+';'+(mode==='shared-switches'?p.shared:p.partial),box,{timeout:1000});out[mode]={lines,house:box.house};continue;}vm.runInContext(p.obs+p.obsMarker,box,{timeout:1000});vm.runInContext(p.constants+p.audit+';globalThis.makeMini=double=>{const currentMiniCounts=new Map();for(const phase of '+JSON.stringify(returned?['mini','observation-return-mini']:['mini'])+'){for(const k of [...currentMiniGeometry.keys(),currentMiniMeta,...(phase==="mini"?currentMiniModules.keys():[])]){let offer=currentMiniOffer(k,phase,currentMiniCounts);if(!offer)throw Error("offer");currentMiniCounts.set(offer.key,1);if(double&&currentMiniAssetLimit(k,phase)===2){offer=currentMiniOffer(k,phase,currentMiniCounts);if(!offer)throw Error("second offer");currentMiniCounts.set(offer.key,2);}}if(!currentMiniAudit(currentMiniCounts,phase))throw Error("audit");}return '+p.mini+';};',box,{timeout:1000});out[mode]={lines,mini:box.makeMini(false),miniDouble:box.makeMini(true)};}process.stdout.write(JSON.stringify(out));});"""
house_obs_rows=json.loads(subprocess.check_output(['node','-e',house_obs_vm],input=json.dumps({'houseExprs':house_exprs,'shared':house_shared_marker,'partial':house_partial_marker,'obs':obs_producer,'obsMarker':obs_marker,'constants':mini_constants,'audit':mini_audit,'mini':mini_expr}).encode()))
house_obs_ids={'shared-switches':'current-320-house-shared-switches','partial':'current-320-brain-partial-house-overview',**{mode:'current-320-'+mode[2:]+'-current-mini-stock' for mode in ('--zone-observation','--zone-observation-no-profile','--zone-observation-stale')}}
house_obs_samples={}
assert set(house_obs_ids.values())==set(expected_v12)-{expected_v12_a[2]}
assert p['fullCurrentDirectModes']==62
legacy_broad=next(row for row in rows if row['identity']=='step11:stock-ingress-auth')
assert house_obs_ids['partial'] in legacy_broad['executionIds'] and '320:--brain-partial --house-overview' in legacy_broad['currentCaseIds'] and 'HOUSE-PARITY' in legacy_broad['remainingHoldIds']
encode_line=lambda prefix,value:(prefix+json.dumps(value)+'\n').encode()
def leaf_mutations(value):
    # Change every value and type, including every nested count, without
    # ever confusing an actual boolean with its Python integer equivalent.
    if type(value) is dict:
        yield {**value,'unexpected':'private-secret'}
        for key,item in value.items():
            yield {k:v for k,v in value.items() if k!=key}
            for bad in leaf_mutations(item):yield {**value,key:bad}
    elif type(value) is bool:yield not value;yield int(value)
    elif type(value) is int:yield value+1;yield float(value)
    elif value is None:yield 0
    elif type(value) is str:yield 'foreign-secret'
for mode,cid in house_obs_ids.items():
    e=v12_by[cid];sample_row=house_obs_rows[mode];marker=sample_row['lines'][-1];primary=(marker+'\n').encode()
    args=['--house-shared-switches'] if mode=='shared-switches' else ['--brain-partial','--house-overview'] if mode=='partial' else [mode,'--current-mini-stock']
    assert e['argv']==['env','PILOTSUITE_QA_FAILURE_RECEIPT=1','PROBE_WIDTH=320',f'PILOTSUITE_QA_WEB_GENERATION={historical_gen}','node','scripts/test_app_direct_stock_cockpit_browser.cjs','--main-app',*args]
    assert e['terminalMarkerSubstrings']==[marker] and e['strictSingleDirectTerminal'] is True
    assert e['currentCaseIds']==['320:'+' '.join(args)]
    if not mode.startswith('--'):
        hp='M6_HOUSE_SHARED_PROOF ' if mode=='shared-switches' else 'M6_HOUSE_OVERVIEW_PROOF '
        body=sample_row['house'];side=b'' if mode=='shared-switches' else encode_line('M3_BRAIN_PROOF ',partial)
        raw=primary+side+encode_line(hp,body)
        assert terminal(e,raw)
        for bad in leaf_mutations(body):assert not terminal(e,primary+side+encode_line(hp,bad)),(cid,bad)
        if mode=='partial':
            for bad in [{**partial,'geometry':False},{**partial,'original':0.0},{**partial,'declaredRoots':14.0},{**partial,'assets':{**partial['assets'],'pending':False}}]:
                assert not terminal(e,primary+encode_line('M3_BRAIN_PROOF ',bad)+encode_line(hp,body))
        assert not terminal(e,primary+side) and not terminal(e,raw+encode_line(hp,body))
        if mode=='partial':assert not terminal(e,primary+encode_line(hp,body))
        assert not terminal(e,raw.replace(b'"width": 320',b'"width": 320, "width": 320',1))
    else:
        op='STOCK_ZONE_OBSERVATION ';mp='STOCK_CURRENT_SINGLETON_MINI '
        body=json.loads(sample_row['lines'][0][len(op):]);initial=sample_row['mini'];double=sample_row['miniDouble']
        raw=primary+encode_line(op,body)+encode_line(mp,initial)
        assert terminal(e,raw) and terminal(e,primary+encode_line(op,body)+encode_line(mp,double))
        assert len(initial['phases'])==(13 if mode=='--zone-observation-no-profile' else 17)
        for bad in leaf_mutations(body):assert not terminal(e,primary+encode_line(op,bad)+encode_line(mp,initial)),(cid,bad)
        for bad in [{**initial,'anchor':'foreign'}, {**initial,'root':'SECRET'}, {**initial,'mask':1}, {**initial,'miniCanvas':True},
                    {**initial,'miniCanvas':9007199254740992},{**initial,'observationMode':'foreign'},{**initial,'observationReturnMiniCanvasId':1},
                    {**initial,'observationReturnMiniCanvasId':True},{**initial,'observationReturnMiniCanvasId':9007199254740992},
                    {**initial,'extra':True},{k:v for k,v in initial.items() if k!='observationReturnMiniCanvasId'},
                    {**initial,'phases':initial['phases'][:-1]},{**initial,'phases':initial['phases'][:-1]+[initial['phases'][0]]},
                    {**initial,'phases':[['observation-return-mini|assets/stock-brain.js',1]]+initial['phases'][1:]},
                    {**initial,'phases':[[initial['phases'][0][0],True]]+initial['phases'][1:]},
                    {**initial,'phases':[[initial['phases'][0][0],1.0]]+initial['phases'][1:]},
                    {**initial,'phases':[[initial['phases'][0][0],2]]+initial['phases'][1:]}]:
            assert not terminal(e,primary+encode_line(op,body)+encode_line(mp,bad)),(cid,bad)
        other_obs='--zone-observation' if mode=='--zone-observation-no-profile' else '--zone-observation-no-profile'
        assert not terminal(e,primary+encode_line(op,body)+encode_line(mp,house_obs_rows[other_obs]['mini']))
        assert not terminal(e,primary+encode_line(op,body)) and not terminal(e,primary+encode_line(mp,initial))
        assert not terminal(e,raw+encode_line(op,body)) and not terminal(e,raw+encode_line(mp,initial))
        assert not terminal(e,raw.replace(b'"history": '+str(body['history']).encode(),b'"history": 1, "history": '+str(body['history']).encode(),1))
        assert not terminal(e,raw.replace(b'"mask": 8191',b'"mask": 8191, "mask": 8191',1))
        bad_return=None if mode!='--zone-observation-no-profile' else 2
        assert not terminal(e,primary+encode_line(op,body)+encode_line(mp,{**initial,'observationReturnMiniCanvasId':bad_return}))
    house_obs_samples[cid]=raw
    assert classify(e,raw,0)==(0,'EXACT_TERMINAL_PROOF')
    assert classify(e,raw,1)==(1,'PROGRAM_EXIT') and classify(e,raw,124)==(124,'TIMEOUT')
    for bad in [raw+raw,raw+b'DIRECT_FIXTURE_FAILURE {}\n',raw.replace(primary,b'PASS stock Main App 320,\n',1),raw+b'PASS stock Main App 1280, foreign\n',raw+b'B_CONDITION_ORIGINAL_PROOF {}\n']:
        assert not terminal(e,bad)
for cid,raw in house_obs_samples.items():
    e=v12_by[cid]
    for other,foreign in house_obs_samples.items():
        if other!=cid:assert not terminal(e,foreign) and not terminal(e,raw+foreign)


# V13 actual source selected producer-object expressions only; all samples below
# are inert deterministic parser canaries, never browser/Core receipts.
def one_source(pattern):
    found=re.findall(pattern,cockpit,re.S);assert len(found)==1,pattern
    return found[0]
v13_exprs={
 'styx':one_source(r'styxReceipt=Object\.freeze\((\{width,oneExistingOwner:true,menuEntries:2,localAnswers:3,.*?\})\);'),
 'house':one_source(r'houseTerminal=Object\.freeze\((\{width,mode:houseSeed\.mode,.*?\})\);'),
 'order':one_source(r'houseOrderTerminal=Object\.freeze\((\{width,mode:houseOrder\.mode,.*?\})\);'),
 'obs':one_source(r"console\.log\('STOCK_ZONE_OBSERVATION '\+JSON\.stringify\((.*?)\)\);"),
 'background':one_source(r"console\.log\('STOCK_ZONE_OBSERVATION_BACKGROUND '\+JSON\.stringify\((.*?)\)\);"),
 'styxMarker':one_source(r"(console\.log\('PASS stock Main App '\+width\+', one existing direct owner and two distinct Styx menu entries,.*?\);)"),
 'houseMarker':one_source(r"(console\.log\('PASS stock Main App Brain '\+width\+' '\+brainMode.*?\);)"),
 'obsMarker':one_source(r"(console\.log\('PASS stock Main App '\+width\+', '\+observationMode.*?\);)")}
v13_vm="""const o=JSON.parse(require('fs').readFileSync(0,'utf8'));let out={};const calc=(expr,ctx)=>new Function(...Object.keys(ctx),'return ('+expr+')')(...Object.values(ctx));const marker=(expr,ctx)=>{let lines=[];new Function('console',...Object.keys(ctx),expr)({log:s=>lines.push(s)},...Object.values(ctx));if(lines.length!==1)throw Error('marker');return lines[0];};for(const width of [320,1280]){let w=out[width]={};w.styx={proof:calc(o.styx,{width}),marker:marker(o.styxMarker,{width})};for(const mode of ['complete','partial']){const c=mode==='complete',houseSeed={mode,declaredRoots:c?13:14,rows:Array(13).fill({}),rootComplete:c,review:{rows:Array(13).fill({caption:''})}};w[mode]={house:calc(o.house,{width,houseSeed}),order:calc(o.order,{width,houseOrder:{mode}}),marker:marker(o.houseMarker,{width,brainMode:mode,brainOriginal:c})};}for(const observationMode of ['--zone-observation','--zone-observation-no-profile','--zone-observation-stale'])w[observationMode]={proof:calc(o.obs,{observationMode,observationHistoryReceipt:observationMode!=='--zone-observation-no-profile',count:observationMode==='--zone-observation'?2:1}),background:calc(o.background,{background:1}),marker:marker(o.obsMarker,{width,observationMode})};}console.log(JSON.stringify(out));"""
v13_producer=json.loads(subprocess.check_output(['node','-e',v13_vm],input=json.dumps(v13_exprs).encode()))
# Complete M3 canary derives the full actual emitted receipt from runM3,
# revealM3Light and verifyAssets return expressions (synthetic context ONLY).
complete_expr=re.findall(r"return (\{variant:'complete',declaredRoots:13,admittedRoots:13,overviewRanges:first\.draws\.length,.*?\});",helper,re.S)
reveal_expr=re.findall(r"const receipt=Object\.freeze\((\{slot,initialVisible,steps,visible\})\)",helper)
asset_expr=re.findall(r"return (\{staticModules:\[\.\.\.files\.values\(\)\].*?\});",helper,re.S)
assert len(complete_expr)==len(reveal_expr)==len(asset_expr)==1
assert 'let wheel=false;' in helper and 'if(width===1280){' in helper and 'wheel=true;' in helper
assert 'while(!visible&&steps<6)' in helper and "assert(visible,'exact selected light marker not visible after bounded camera reveal')" in helper
assert "assert(Number.isInteger(slot)&&slot>=0&&slot<13)" in helper
# Geometry expected draw count comes from the exact pinned atlas (13 exterior
# ranges and one accepted draw for each selected slot), not guessed values.
geometry_path='pilotsuite/pilotsuite/web/app-panel/brain-volume-r48-v1-overview.ranges.json'
overview_count=len(json.loads(subprocess.check_output(['git','show',base+':'+geometry_path])))
assert overview_count==13 and "const expected=name==='overview'?ranges.map(r=>[4,5123,r.count,r.start*2]):[[4,5123,indices.length,0]];" in helper
complete_vm="""const o=JSON.parse(require('fs').readFileSync(0,'utf8'));const calc=(expr,ctx)=>new Function(...Object.keys(ctx),'return ('+expr+')')(...Object.values(ctx));let out={};for(const width of [320,1280]){const markerReveal=calc(o.reveal,{slot:0,initialVisible:true,steps:0,visible:true});const first={draws:Array(o.overviewCount)},selected={frame:{draws:[{}]}},arrived={frame:{draws:[{}]}};const row=calc(o.complete,{first,selected,arrived,wheel:width===1280,markerReveal});row.assets=calc(o.assets,{files:new Map(Array.from({length:9},(_,i)=>[i,{kind:'module'}])),requests:new Map([['synthetic',40]]),pending:new Set(),slotModuleRequests:2,initialBMetadataRequests:3});out[width]=row;}console.log(JSON.stringify(out));"""
complete_brain_samples={int(k):v for k,v in json.loads(subprocess.check_output(['node','-e',complete_vm],input=json.dumps({'complete':complete_expr[0],'reveal':reveal_expr[0],'assets':asset_expr[0],'overviewCount':overview_count}).encode())).items()}
assert all(set(v)=={'variant','declaredRoots','admittedRoots','overviewRanges','selectedRanges','initialOverview','poseControls','wheel','original','graph','markerReveal','focusEpoch','assets'} and v['wheel']==(w==1280) for w,v in complete_brain_samples.items())
v13_samples={}
for width in (320,1280):
    produced=v13_producer[str(width)]
    for mode in ('styx','complete','partial','--zone-observation','--zone-observation-no-profile','--zone-observation-stale'):
        args=['--direct-styx-menu'] if mode=='styx' else ['--brain-'+mode,'--house-overview'] if mode in ('complete','partial') else [mode,'--current-mini-stock']
        cid=f"current-{width}-"+'-'.join(v[2:] for v in args)
        e=by[cid];v=produced[mode];marker=v['marker'];primary=(marker+'\n').encode()
        assert e['argv']==['env','PILOTSUITE_QA_FAILURE_RECEIPT=1',f'PROBE_WIDTH={width}',f"PILOTSUITE_QA_WEB_GENERATION={p['assetGeneration']}",'node','scripts/test_app_direct_stock_cockpit_browser.cjs','--main-app',*args]
        assert e['currentCaseIds']==[str(width)+':'+' '.join(args)] and e['terminalMarkerSubstrings']==[marker] and e['strictSingleDirectTerminal'] is True
        if mode=='styx':
            proof=[('DIRECT_STYX_MENU ',v['proof'])]
            specs=[{'kind':'styx-humidity','prefix':'DIRECT_STYX_MENU ','width':width}]
            exact=[0]
        elif mode in ('complete','partial'):
            proof=[('M3_BRAIN_PROOF ',complete_brain_samples[width] if mode=='complete' else partial),('M6_HOUSE_OVERVIEW_PROOF ',v['house']),('STOCK_DIRECT_ZONE_ORDER_PROOF ',v['order'])]
            specs=[{'kind':'brain','prefix':'M3_BRAIN_PROOF ','variant':mode,**({'width':width} if mode=='complete' else {})},{'kind':'house','prefix':'M6_HOUSE_OVERVIEW_PROOF ','mode':mode,'width':width},{'kind':'house-mixed-order','prefix':'STOCK_DIRECT_ZONE_ORDER_PROOF ','mode':mode,'width':width}]
            exact=[1,2]
        else:
            proof=[('STOCK_ZONE_OBSERVATION ',v['proof']),('STOCK_CURRENT_SINGLETON_MINI ',house_obs_rows[mode]['mini']),('STOCK_ZONE_OBSERVATION_BACKGROUND ',v['background'])]
            specs=[{'kind':'observation','prefix':'STOCK_ZONE_OBSERVATION ','mode':mode},{'kind':'observation-mini','prefix':'STOCK_CURRENT_SINGLETON_MINI ','mode':mode,'anchor':'binary_sensor.direct_fixture_presence'},{'kind':'observation-background','prefix':'STOCK_ZONE_OBSERVATION_BACKGROUND '}]
            exact=[0]
        assert e['secondaryProof']==specs
        def pack(vv):return primary+b''.join(encode_line(prefix,body) for prefix,body in vv)
        raw=pack(proof);assert classify(e,raw,0)==(0,'EXACT_TERMINAL_PROOF')
        assert classify(e,raw,1)==(1,'PROGRAM_EXIT') and classify(e,raw,124)==(124,'TIMEOUT')
        for idx,(prefix,body) in enumerate(proof):
            assert not terminal(e,pack(proof[:idx]+proof[idx+1:]))
            assert not terminal(e,raw+encode_line(prefix,body))
            if idx in exact:
                for bad in leaf_mutations(body):
                    altered=proof.copy();altered[idx]=(prefix,bad)
                    assert not terminal(e,pack(altered)),(cid,prefix,bad)
        if mode=='styx':
            old={k:x for k,x in v['proof'].items() if not k.startswith('humidity')};old['localAnswers']=2
            assert not terminal(e,pack([('DIRECT_STYX_MENU ',old)]))
        if mode.startswith('--'):
            for valid in (0,9007199254740991):
                assert terminal(e,pack(proof[:2]+[('STOCK_ZONE_OBSERVATION_BACKGROUND ',{'reads':valid})]))
            for invalid in ({},{'reads':-1},{'reads':True},{'reads':0.0},{'reads':9007199254740992},{'reads':0,'extra':0},{'reads':'0'}):
                assert not terminal(e,pack(proof[:2]+[('STOCK_ZONE_OBSERVATION_BACKGROUND ',invalid)]))
            assert not terminal(e,primary+b''.join(encode_line(a,b) for a,b in proof[:2])+b'STOCK_ZONE_OBSERVATION_BACKGROUND {"reads":1,"reads":1}\n')
            assert terminal(e,pack([proof[0],('STOCK_CURRENT_SINGLETON_MINI ',house_obs_rows[mode]['miniDouble']),proof[2]]))
        assert not terminal(e,raw+primary) and not terminal(e,raw+b'DIRECT_FIXTURE_FAILURE {}\n')
        foreign=next(x for x in ('STOCK_ZONE_OBSERVATION_BACKGROUND ','STOCK_DIRECT_ZONE_ORDER_PROOF ','DIRECT_STYX_MENU ') if x not in {a for a,_ in proof})
        assert not terminal(e,raw+encode_line(foreign,{}))
        v13_samples[cid]=raw
assert set(v13_samples)==set(prior13['selected']) and set(prior15['selected'])<=set(v13_samples) and not set(selected)&set(v13_samples)
for cid,raw in v13_samples.items():
    for other,foreign in v13_samples.items():
        if other!=cid:assert not terminal(by[cid],foreign) and not terminal(by[cid],raw+foreign)

# Exact selected Temperature modes and their existing local-only asset audit.
assert "function additionalCurrentTemperatureHistoryMode(args,width)" in cockpit
assert "currentTemperatureHistoryBody(receipt.pin,await response.body(),response.status())&&await temperatureHistoryCurrent(appFrame)" in cockpit
assert "assert(!writes.length&&!custom.length); // The Recorder invitation was never clicked." in cockpit
assert "assert(receipt&&receipt.frame===appFrame&&receipt.delivery&&await bounded(receipt.finished))" in cockpit
assert "const singletonTemperatureHistoryAdditional=additionalCurrentTemperatureHistoryMode(process.argv.slice(2),width);" in cockpit
label_marker="console.log('STOCK_LABEL_PROOF '+JSON.stringify("
label_line=next(line.strip() for line in cockpit.splitlines() if label_marker in line)
assert label_line.startswith(label_marker) and label_line.endswith('));')
label_expr=label_line[len(label_marker):-3]
label_vm="""const expr=JSON.parse(require('node:fs').readFileSync(0,'utf8'));const out={};for(const saved of [false,true])for(const context of [0,1]){const n=Number(saved),mode=saved?'--zone-label-save':'--zone-label-original';const env={zoneLabelMode:mode,labelOps:new Map(context?[[1,'context-off']]:[]),labelWrite:saved?{}:null,labelWriteAck:saved,labelHostEvent:saved,labelAppEvent:saved,labelRefresh:saved,labelOffAck:new Set(saved?[1,2,3,4]:[]),zoneLabelSave:saved,proofNumber:saved?3:2};out[mode+':'+context]=new Function(...Object.keys(env),'return ('+expr+')')(...Object.values(env));}console.log(JSON.stringify(out));"""
label_samples=json.loads(subprocess.check_output(['node','-e',label_vm],input=json.dumps(label_expr).encode()))
assert len(label_samples)==4
def v17_source_samples():
    rows=[by[i] for i in prior17['selected']];auth,cross,repeat=rows
    get=lambda path:subprocess.check_output(['git','show',base+':'+path])
    driver='scripts/test_app_direct_stock_cockpit_browser.cjs';wrapper='scripts/test_native_session_handoff_browser.cjs'
    src=get(driver).decode();wrap=get(wrapper).decode().split("}else{\n'use strict';",1)[0]
    assert sha(src.encode())=='52d2b355a502483bb9df22294d71b150630df75fc4f9e9d53d1a880bc78e7e9d'
    assert sha(get(wrapper))=='3174cf4dd9c5e60f94d7c7d49f72306f6c7f2303606cd8f0a5781a849cb601dc'
    def one(pattern,source=src):
     out=re.findall(pattern,source,re.S);assert len(out)==1,(pattern,len(out));return out[0]
    expr={'auth':one(r"else if\(directAuthContract\)(console\.log\('PASS stock Main App '\+width.*?\);)"),
     'negative':one(r"(console\.log\(\x60\$\{protocol\} \$\{width\}.*?\x60\);)",wrap),
     'wrapper':one(r"(console\.log\('Current Ingress no second login:.*?\);)",wrap),
     'legacy':one(r"(console\.log\('PASS direct stock App '\+width.*?\);)"),
     'ownerless':one(r"receipts\.push\((\{kind,document:roots,fixtureParent:parents,deliberateRetry:1,.*?\})\);"),
     'authProof':one(r"authContractReceipt=Object\.freeze\((\{width,ownerless:ownerlessReceipts,.*?\})\);"),
     'cross':one(r"else if\(zoneBCrosslinks\)\{assert\(crosslinkTerminal\);console\.log\('CROSSLINK_PROOF .*?\);(console\.log\('PASS stock Main App '\+width.*?\);)"),
     'crossProof':one(r"crosslinkTerminal=Object\.freeze\((\{width,trustedClicks:4,historyPushes:4,backSteps:4,.*?\})\);"),
     'repeat':one(r"else if\(zoneBOriginalRepeat\)(console\.log\('PASS stock Main App '\+width.*?\);)")}
    node="""const p=JSON.parse(require('node:fs').readFileSync(0,'utf8'));const calc=(e,x)=>new Function(...Object.keys(x),'return ('+e+')')(...Object.values(x));const mark=(e,x)=>{const a=[];new Function('console',...Object.keys(x),e)({log:s=>a.push(s)},...Object.values(x));if(a.length!==1)throw Error('marker');return a[0];};const out={denied:[],auth:[]};for(const protocol of ['http','https'])for(const width of [320,1280])for(const trusted of [false,true])out.denied.push(mark(p.negative,{protocol,width,trusted}));const ownerlessReceipts=['bare-frame','top-level-invalid-callback'].map(kind=>calc(p.ownerless,{kind,roots:1,parents:kind==='bare-frame'?1:0,pages:1,sockets:0,inventoryModuleRequests:0,rejected:[]}));for(const width of [320,1280])out.auth.push({marker:mark(p.auth,{width}),proof:calc(p.authProof,{width,ownerlessReceipts})});out.wrapper=mark(p.wrapper,{});out.cross={marker:mark(p.cross,{width:320}),proof:calc(p.crossProof,{width:320})};out.repeat=mark(p.repeat,{width:1280});out.legacy=mark(p.legacy,{width:1280,custom:[]});console.log(JSON.stringify(out));"""
    o=json.loads(subprocess.check_output(['node','-e',node],input=json.dumps(expr).encode()))
    assert o['denied']==auth['negativeMarkerSubstrings'];assert [x['marker'] for x in o['auth']]+[o['wrapper']]==auth['terminalMarkerSubstrings']
    assert [o['cross']['marker']]==cross['terminalMarkerSubstrings'] and [o['repeat']]==repeat['terminalMarkerSubstrings']
    assert "for(const width of ['320','1280'])" in wrap and "stdio:'inherit'" in wrap and "for(const protocol of ['http','https'])for(const width of [320,1280])for(const trusted of [false,true])" in wrap
    assert "assert.deepEqual(denied,[]);assert.deepEqual(writes,[]);" in src
    import receipts as m
    line=lambda prefix,body:prefix+json.dumps(body,ensure_ascii=False)
    a=list(o['denied'])
    for x in o['auth']:a.extend((line('DIRECT_AUTH_CONTRACT ',x['proof']),x['marker']))
    a.append(o['wrapper'])
    c=[line('CROSSLINK_PROOF ',o['cross']['proof']),o['cross']['marker']];r=[o['repeat']]
    wire=lambda lines:('\n'.join(lines)+'\n').encode()
    for row,lines in zip(rows,[a,c,r]):
     assert m.classify(row,wire(lines),0)==(0,'EXACT_TERMINAL_PROOF')
    n=0
    def bad(row,lines):
     nonlocal n
     assert m.classify(row,wire(lines),0)[0]!=0
     n+=1
    # Exact actual ordered denial mocks, width-wise owner proof and final wrapper.
    for i in range(len(a)):bad(auth,a[:i]+a[i+1:]);bad(auth,a[:i]+[a[i]]+a[i:])
    for i in range(7):
     t=a.copy();t[i],t[i+1]=t[i+1],t[i];bad(auth,t)
    for i in (8,10):
     k=a.copy();body=copy.deepcopy(json.loads(k[i].split(' ',1)[1]));body['width']=str(body['width']);k[i]=line('DIRECT_AUTH_CONTRACT ',body);bad(auth,k)
     for field,value in [('positiveOverview',True),('module503',1.0),('returnSameDocument',1),('extra',True),('ownerless',[])]:
      k=a.copy();mut=copy.deepcopy(json.loads(k[i].split(' ',1)[1]));mut[field]=value;k[i]=line('DIRECT_AUTH_CONTRACT ',mut);bad(auth,k)
     k=a.copy();mut=copy.deepcopy(json.loads(k[i].split(' ',1)[1]));mut['ownerless'][0]['document']=True;k[i]=line('DIRECT_AUTH_CONTRACT ',mut);bad(auth,k)
     k=a.copy();k[i]=k[i].replace('"width":','"width": 320, "width":',1);bad(auth,k)
    for wrong in (o['legacy'],o['cross']['marker'],o['repeat'],'DIRECT_FIXTURE_FAILURE {}',c[0],o['denied'][0],o['wrapper']):
     bad(auth,a+[wrong])
    for badrow,raw in ((cross,c),(repeat,r)):
     for wrong in (o['legacy'],a[9],a[11],o['repeat'] if badrow is cross else o['cross']['marker'],'DIRECT_FIXTURE_FAILURE {}',a[8],c[0]):
      bad(badrow,raw+[wrong])
    bad(cross,c[1:])
    orig=o['cross']['proof']
    for k,v in [('trustedClicks',True),('historyPushes',3),('sameOwner',1),('capture',True),('configuredBranchWaitProven',True),('scenes',{'trustedClicks':2,'historyPushes':2,'backSteps':1}),('extra',True)]:
     bad(cross,[line('CROSSLINK_PROOF ',{**orig,k:v}),c[1]])
    assert n==78
    return {row['id']:wire(lines) for row,lines in zip(rows,[a,c,r])}
v17_samples=v17_source_samples()
# Exact source correction before the already existing explicit stock editor
# navigation and Original/Save authority. The isolated registered 7th method
# remains separately required, not a substitutable browser pass.
assert "async function openCurrentZoneLabelEditorBranch({branch,summary,link,operate,current})" in cockpit
assert "assert(await witness.evaluate(g=>g.hits===1&&g.valid===true&&g.current()&&g.details.open===true));" in cockpit
assert "await openCurrentZoneLabelEditorBranch({branch:editorBranch,summary:editorSummary,link:editorLink,operate,current:async()=>{" in cockpit
assert "assert.deepEqual(await route(),beforeRoute);assert.deepEqual(readLedger(),beforeLedger);" in cockpit
assert "assert(labelPhase==='app'&&!labelOps.size&&!labelResults.size&&labelWrite===null&&!serviceID&&!contextID&&!readID);" in cockpit
assert "stage='stock-main-zone-label-editor';await operate(editorLink);" in cockpit
assert cockpit.count("await openCurrentZoneLabelEditorBranch(")==1
# Expected synthetic receipt bodies only; do not infer actual browser passes.
def sample(e):
    if e['id'] in v17_samples:return v17_samples[e['id']]
    if e['id'] in v13_samples:return v13_samples[e['id']]
    if e['id'] in house_obs_samples:return house_obs_samples[e['id']]
    if e['id'] in v10_samples:return v10_samples[e['id']]['raw']
    lines=list(e['terminalMarkerSubstrings'])
    for spec in e.get('secondaryProof',[]):
        kind=spec['kind'];prefix=spec['prefix']
        if kind=='auth':
            ownerless=[{'kind':k,'document':1,'fixtureParent':int(k=='bare-frame'),'deliberateRetry':1,'pages':1,'sockets':0,'inventoryModuleRequests':0,'deniedUI':True,'forbiddenRequests':0} for k in ('bare-frame','top-level-invalid-callback')]
            for w in spec['widths']:lines.append(prefix+json.dumps({'width':w,'ownerless':ownerless,'oneExistingOwner':True,'positiveOverview':2,'module503':1,'returnSameDocument':True,'additionalRead':False,'popup':False,'mutation':False}))
        elif kind=='brain' and spec['variant']=='partial':lines.append(prefix+json.dumps(partial))
        elif kind=='brain':lines.append(prefix+json.dumps(complete_brain_samples[spec['width']]))
        elif kind=='styx':lines.append(prefix+json.dumps({'width':spec['width'],'oneExistingOwner':True,'menuEntries':2,'localAnswers':2,'freePromptDenied':True,'retiredValueCleared':True,'additionalRead':False,'popup':False,'mutation':False,'provider':False,'chatOpened':False}))
        elif kind=='crosslink':lines.append(prefix+json.dumps(breceipts[str(spec['width'])]['cross']))
        elif kind=='b-condition':lines.append(prefix+json.dumps(breceipts[str(spec['width'])]['b']))
        elif kind=='singleton-mini':lines.append(prefix+json.dumps(mini_sample))
        elif kind=='afterrun-short-recorder':lines.append(new_source[str(spec['width'])]['lines'][0])
        elif kind=='m5-stock-mini':lines.append(prefix+json.dumps(new_source['1280']['m5Mini']))
        elif kind=='stock-zone-label':lines.append(prefix+json.dumps(label_samples[spec['mode']+':0']))
        else:raise AssertionError(kind)
    return ('\n'.join(lines)+'\n').encode()

# Every complete M3 invocation requires the exact full actual receipt. Reject
# former false positives without asking the actual fixture to run twice.
for width in (320,1280):
    for suffix in ('brain-complete','brain-complete-house-overview'):
        cid=f'current-{width}-{suffix}';e=by[cid];sample_raw=sample(e)
        source_body=complete_brain_samples[width];prefix='M3_BRAIN_PROOF '
        original=encode_line(prefix,source_body);assert sample_raw.count(original)==1 and terminal(e,sample_raw)
        def replace_brain(body):return sample_raw.replace(original,encode_line(prefix,body),1)
        for key in source_body:
            assert not terminal(e,replace_brain({k:v for k,v in source_body.items() if k!=key}))
        wrongs=[{**source_body,'extra':0},{**source_body,'wheel':width!=1280},{**source_body,'wheel':int(width==1280)},
                {**source_body,'declaredRoots':13.0},{**source_body,'admittedRoots':True},{**source_body,'original':True},
                {**source_body,'overviewRanges':True},{**source_body,'overviewRanges':12},{**source_body,'selectedRanges':[1,2]},
                {**source_body,'selectedRanges':[True,1]},{**source_body,'poseControls':1},{**source_body,'initialOverview':1},
                {**source_body,'graph':0},{**source_body,'focusEpoch':'other'},
                *[{**source_body,'markerReveal':v} for v in (
                    {'slot':0,'visible':True,'steps':0},{'slot':0,'visible':True,'steps':0,'initialVisible':True,'extra':False},
                    {'slot':True,'visible':True,'steps':0,'initialVisible':True},{'slot':13,'visible':True,'steps':0,'initialVisible':True},
                    {'slot':-1,'visible':True,'steps':0,'initialVisible':True},{'slot':0,'visible':False,'steps':0,'initialVisible':True},
                    {'slot':0,'visible':1,'steps':0,'initialVisible':True},{'slot':0,'visible':True,'steps':True,'initialVisible':False},
                    {'slot':0,'visible':True,'steps':7,'initialVisible':False},{'slot':0,'visible':True,'steps':-1,'initialVisible':False},
                    {'slot':0,'visible':True,'steps':0,'initialVisible':False},{'slot':0,'visible':True,'steps':1,'initialVisible':True},
                    {'slot':0,'visible':True,'steps':0,'initialVisible':1})],
                *[{**source_body,'assets':{**source_body['assets'],k:v}} for k,v in (
                    ('staticModules',9.0),('assetRequests',True),('assetRequests',9007199254740992),('pending',False),
                    ('slotModuleRequests',0),('initialBMetadataRequests',4),('extra',0))]]
        for wrong in wrongs:assert not terminal(e,replace_brain(wrong)),(cid,wrong)
        for valid in ({'slot':12,'visible':True,'steps':0,'initialVisible':True},{'slot':0,'visible':True,'steps':1,'initialVisible':False},{'slot':12,'visible':True,'steps':6,'initialVisible':False}):
            assert terminal(e,replace_brain({**source_body,'markerReveal':valid}))
        # Removing the width contract, replaying the other width proof or the
        # old minimal hardcoded specimen cannot qualify today's complete case.
        broken=copy.deepcopy(e);brain_spec=next(s for s in broken['secondaryProof'] if s['kind']=='brain');brain_spec.pop('width')
        assert not terminal(broken,sample_raw)
        old_minimal={k:v for k,v in source_body.items() if k not in ('wheel','markerReveal')}
        assert not terminal(e,replace_brain(old_minimal))
        assert not terminal(e,replace_brain(complete_brain_samples[1280 if width==320 else 320]))

# All six exact current terminal rows; previously reviewed source schema
# plus independently evaluated current producer evidence. Foreign successful
# secondary/terminal, malformed label counter and missing precise proof deny.
for cid in prior16['selected']:
    e=by[cid];raw=sample(e)
    assert e['strictSingleDirectTerminal'] is True and terminal(e,raw)
    assert not terminal(e,raw+b'DIRECT_FIXTURE_FAILURE {}\n')
    assert all(not terminal(e,raw+sample(by[other])) for other in prior16['selected'] if other!=cid)
    if 'zone-label-' not in cid:continue
    spec=next(x for x in e['secondaryProof'] if x['kind']=='stock-zone-label')
    body=label_samples[spec['mode']+':0'];prefix=spec['prefix'];original=encode_line(prefix,body)
    assert original in raw and terminal(e,raw.replace(original,encode_line(prefix,label_samples[spec['mode']+':1'])))
    for key in body:assert not terminal(e,raw.replace(original,encode_line(prefix,{k:v for k,v in body.items() if k!=key})))
    for wrong in ({**body,'contextOff':False},{**body,'contextOff':2},{**body,'save':1-body['save']},
                  {**body,'selectedReturn':not body['selectedReturn']},{**body,'proofs':4},{**body,'extra':True},
                  label_samples[('--zone-label-original' if spec['mode']=='--zone-label-save' else '--zone-label-save')+':0']):
        assert not terminal(e,raw.replace(original,encode_line(prefix,wrong)))
    duplicate=original.replace(b'"entry": 1',b'"entry": 1, "entry": 1')
    assert duplicate!=original and not terminal(e,raw.replace(original,duplicate))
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
        for foreign_id in expected_v14['b']+prior15['selected']+prior16['selected']+prior17['selected']:
            desktop=(prior17 if foreign_id in prior17['receipts'] else prior16 if foreign_id in prior16['receipts'] else prior15 if foreign_id in prior15['receipts'] else prior14)['receipts'][foreign_id];result,ok=summary(view,sub,selected_rows+[[foreign_id,str(desktop['exit']),desktop['sha256']]])
            assert not ok and all(r[1]=='HOLD_RECEIPT_INTEGRITY' for r in result)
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
b_case=v12_by[expected_v12_a[2]];braw=sample(b_case)
assert terminal(b_case,braw) and classify(b_case,braw,0)==(0,'EXACT_TERMINAL_PROOF')
for bad in [braw+braw,braw+b'DIRECT_FIXTURE_FAILURE {}\n',braw+b'M6_HOUSE_SHARED_PROOF {}\n',braw.replace(b'CROSSLINK_PROOF ',b'MISSING ',1),braw.replace(b'B_CONDITION_ORIGINAL_PROOF ',b'MISSING ',1)]:
    assert not terminal(b_case,bad)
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
for key in ('STAGES','SUBSTEPS','M5_TRACE_SUBSTEPS','M5_OBSERVER_SUBSTEPS','EDITOR_ORIGINAL_SUBSTEPS','CONDITION_ORIGINAL_SUBSTEPS','PHASES','CLASSES','FRAME_REASONS','POSE_REASONS','HTTP_REASONS','MINI_SUBSTEPS','MINI_KINDS','MINI_REASONS','MINI_PHASES'):
    assert live['supplementalHue']['telemetrySchema'][key]==telemetry_source[key],key
    assert set(p['telemetrySchema'][key])<=set(telemetry_source[key]),key
    assert set(telemetry_source[key])-set(p['telemetrySchema'][key])==(set(telemetry_source['HUE_STAGES']) if key=='STAGES' else {'device-return-mini'} if key=='MINI_PHASES' else set()),key
assert live['supplementalHue']['telemetrySchema']['FILE_LINES']['COCKPIT']==len(cockpit.splitlines())==5428
for sub in p['telemetrySchema']['EDITOR_ORIGINAL_SUBSTEPS']:
    original={**r,'stage':'stock-main-editor-original','phase':'body','substep':sub,'miniSubstep':None,'miniDenial':None}
    assert f',substep={sub}' in stage_for_failure(emit(original),p,prior9_selected[3])
    for wrong in [{**original,'phase':'cleanup'},{**original,'phase':'outer'},{**original,'stage':'m5-trace'},{**original,'stage':'stock-main-editor-open'}]:assert stage_for_failure(emit(wrong),p,prior9_selected[3])==' telemetry=invalid'
# B320 diagnostically observed only; its historical companion B1280 remains
# unselected and may not borrow the new current representative receipt.
for sub in p['telemetrySchema']['CONDITION_ORIGINAL_SUBSTEPS']:
    original={**r,'stage':'journey-condition-original','phase':'body','substep':sub,'miniSubstep':None,'miniDenial':None}
    assert f',substep={sub}' in stage_for_failure(emit(original)+b'PRIVATE-RAW-NOT-EMITTED\n',p,expected_v12_a[2])
    for foreign in ['current-1280-zone-b-condition-original',expected_v12_a[0],expected_v12_b[0],prior9_selected[3],'foreign-secret']:
        assert stage_for_failure(emit(original),p,foreign)==' telemetry=invalid'
    for wrong in [{**original,'phase':'cleanup'},{**original,'phase':'outer'},{**original,'stage':'journey-condition-read'},{**original,'stage':'stock-main-editor-original'}]:
        assert stage_for_failure(emit(wrong),p,expected_v12_a[2])==' telemetry=invalid'
assert stage_for_failure(emit({**r,'stage':'journey-condition-original','substep':'condition-original-private-raw','miniSubstep':None,'miniDenial':None}),p,expected_v12_a[2])==' telemetry=invalid'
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
for stage in ('observation-app-audit','observation-core-audit'):
    witness={**r,'stage':stage,'phase':'body','error':'Error','category':'CHILD_EXIT','substep':None,'miniSubstep':None,'miniDenial':None}
    allowed={f'current-{w}-zone-observation{m}-current-mini-stock' for w in (320,1280) for m in ('','-no-profile','-stale')}
    for owner in allowed:
        assert 'stage='+stage+',phase=body' in stage_for_failure(emit(witness),p,owner)
        assert stage_for_failure(emit({**witness,'phase':'cleanup'}),p,owner)==' telemetry=invalid'
    for foreign in (set(selected)|set(prior13['selected']))-allowed|{'foreign','current-320-zone-b-condition-original'}:
        assert stage_for_failure(emit(witness),p,foreign)==' telemetry=invalid'
# New source-bound label stage tokens cannot be attributed to a different
# selected mode. Existing shared selection stage remains generic.
for s in ('stock-main-zone-label-editor','stock-main-zone-label-original','stock-main-zone-label-settings','stock-main-zone-label-close','stock-main-zone-label-save','stock-main-zone-label-return'):
    witness={**r,'stage':s,'phase':'body','error':'Error','category':'CHILD_EXIT','substep':None,'miniSubstep':None,'miniDenial':None}
    allowed={c for c in prior16['selected'] if 'zone-label-' in c and (s!='stock-main-zone-label-close' or 'label-original' in c) and (s not in ('stock-main-zone-label-save','stock-main-zone-label-return') or 'label-save' in c)}
    for c in prior16['selected']:
        observed=stage_for_failure(emit(witness),p,c)
        if c in allowed:assert 'stage='+s+',phase=body' in observed
        else:assert observed==' telemetry=invalid'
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
# Current V19 supplemental source identity and strict raw-process custody.
assert sha(json.dumps(prior18,sort_keys=True,separators=(',',':')).encode())=='037bb0b0205817f45e83fdfa24a3f10340488569bd9a61cb19b2d1f0ede90763'
assert prior18['candidate']=='906757fd81785d06da41b8ab702fe20839af77ed' and prior18['tree']=='185b593e708b3ec0c1f1a4679303adb6315e2277' and prior18['runId']==52211447115
assert prior18['receiptIntegrity']=={'a':True,'b':True} and prior18['receiptSummaryStatusesByTranche']=={k:{'HOLD_PENDING_EXECUTION':205,'RED_EXECUTION':10} for k in ('a','b')}
assert prior18['receiptLogSHA256ByTranche']=={'a':'cf42d731ad9735bb72549d8b4638bdd61ff77d809784e37b44e53260950bcb4b','b':'3c7cd635d9084f91d3285ec29a9dc3db64161f6d4f02e52ed6bc2996f3c4a0fd'}
assert all(x['exit']==x['rawExit']==1 and x['sha256']=='08db411f6b865465b14e553109639544c5e214f21c85df7fba536fb2798c4e93' and x['status']=='HISTORICAL_ONLY' and x['finiteFailure']=='stage=stock-main-zone-label-settings,phase=body,type=TimeoutError,category=TIMEOUT,loc=COCKPIT:4085:17' for x in prior18['receipts'].values())
assert live['selected']==HUE_A+HUE_B and live['selectedSupplementalHueModes']==3 and live['selectedDirectModes']==0 and live['selectedComponentIdentities']==0 and not live['sourceImpactRequalification']
assert len(by)==151 and len(by_hue)==12 and len(live['legacyIdentities'])==215 and not set(by_hue)&set(by)
assert not any(set(live['selected'])&set(v.get('receipts',{})) for key,v in live.items() if isinstance(v,dict) and key!='actualV19')
assert live['selectedMaximumSecondsIncludingKillGrace']==250 and live['totalSelectedMaximumSecondsIncludingKillGrace']==375
assert len(live['pinnedFilesSHA256'])==68 and live['latestCumulativeSourceV19']['selectorTree']==base and live['latestCumulativeSourceV19']['selectorBaseTree']=='5cee35a1f55e2996d497eb94e27ff5934aa93859'
assert live['latestCumulativeSourceV19']['sourceBasisTree']=='673a34d0a9351b8f90a52f56e8ae9fa3920e76f1'
assert "if(stage==='stock-main-cleanup'){" in cockpit and cockpit.index('const results=await Promise.allSettled([stopMain(core),stopMain(app)])')<cockpit.index("console.log('STOCK_HUE_SCENE_AFTERCHECK_PROOF '")
# Source-derived inert shape specimens; never recorded as actual CI receipts.
huedev=D.parents[1]/'scripts/current_hue_preview'; specimens=json.loads((huedev/'current-hue-supplemental-inert-specimens.json').read_bytes()); hue_raw={e['id']:('\n'.join(e['lines'])+'\n').encode() for e in specimens['entries']}
for cid in live['selected']:
    raw=hue_raw[cid];e=by_hue[cid];assert hue_classify(contract,e,raw,0)==(0,'EXACT_HUE_SUPPLEMENTAL_PROOF_NOT_NORMAL')
    assert hue_classify(contract,e,raw,1)==(1,'PROGRAM_EXIT') and hue_classify(contract,e,raw,124)==(124,'TIMEOUT')
    for wrong in [b'wrong\n',raw+e['primary'].encode()+b'\n',raw+b'SKIP: private\n',raw+b'Direct stock fixture failed at setup: Error\n',raw+raw.splitlines()[1]+b'\n']:
        assert hue_classify(contract,e,wrong,0)[0]!=0
    for foreign in set(by_hue)-{cid}:assert hue_classify(contract,e,hue_raw[foreign],0)[0]!=0
with tempfile.TemporaryDirectory() as h:
    report=Path(h)
    for phase in ('a','b'):
        sub=report/phase;sub.mkdir();chosen=live['tranches'][phase]['selected'];rawrows=[];hue_rows=[]
        for cid in chosen:
            raw=hue_raw[cid];(sub/(cid+'.log')).write_bytes(raw);rawrows.append([cid,'0',sha(raw)]);hue_rows.append([cid,'0','0',sha(raw)])
        legacy,supp,ok=hue_summary(live,phase,sub,rawrows,hue_rows);assert ok and len(legacy)==215 and all(row[1]=='HOLD_PENDING_EXECUTION' for row in legacy) and len(supp)==12 and sum(v=='EXACT_SUPPLEMENTAL_EXECUTION_PASS_NOT_NORMAL' for v in supp.values())==len(chosen)
        cid=chosen[0];digest=sha(hue_raw[cid]);foreign=next(i for i in live['selected'] if i not in chosen)
        for rawbad,bad in [(rawrows+[[foreign,'0',sha(hue_raw[foreign])]],hue_rows),(rawrows+[rawrows[0]],hue_rows),(rawrows,hue_rows+[hue_rows[0]]),(rawrows,hue_rows[1:]),(rawrows,[[cid,'124','0',digest],*hue_rows[1:]]),([[cid,'1',digest],*rawrows[1:]],[[cid,'1','0',digest],*hue_rows[1:]]),(rawrows,[[cid,'0','0','a'*64],*hue_rows[1:]]),(rawrows,hue_rows+[['unknown','0','0','b'*64]])]:
            legacy,supp,ok=hue_summary(live,phase,sub,rawbad,bad);assert not ok and all(row[1]=='HOLD_RECEIPT_INTEGRITY' for row in legacy) and set(supp.values())=={'HOLD_RECEIPT_INTEGRITY'}
        (sub/(cid+'.log')).write_bytes(b'wrong\n');legacy,supp,ok=hue_summary(live,phase,sub,rawrows,hue_rows);assert not ok
        (sub/(cid+'.log')).write_bytes(hue_raw[cid]);legacy,supp,ok=hue_summary(live,phase,sub,[[cid,'124',digest],*rawrows[1:]],[[cid,'124','124',digest],*hue_rows[1:]]);assert ok and supp[cid]=='RED_EXECUTION' and all(x[1]=='HOLD_PENDING_EXECUTION' for x in legacy)
        _,_,ok=hue_summary(live,phase,sub,rawrows,hue_rows,[['tdz','0','a'*64]]);assert not ok
        (sub/(foreign+'.log')).write_bytes(b'wrong\n');_,_,ok=hue_summary(live,phase,sub,rawrows,hue_rows);assert not ok
# Actual Hue failure enums must be stage/mode/phase-bound and cannot emit raw strings.
current_telemetry={'telemetrySchema':live['supplementalHue']['telemetrySchema']}
for cid,e in by_hue.items():
    for stage in live['supplementalHue']['telemetrySchema']['HUE_STAGES']:
        witness={**r,'stage':stage,'phase':'body','miniSubstep':None,'miniDenial':None}
        verdict=stage_for_failure(emit(witness)+b'PRIVATE-RAW-NOT-EMITTED\n',current_telemetry,cid)
        assert ('stage='+stage+',phase=body' in verdict)==(stage in e['hueSpecificBodyStages']) and 'PRIVATE' not in verdict
        assert stage_for_failure(emit({**witness,'phase':'cleanup'}),current_telemetry,cid)==' telemetry=invalid'
        assert stage_for_failure(emit(witness),current_telemetry,selected[0])==' telemetry=invalid'
return_row={**r,'stage':'stock-main-hue-device-return','phase':'body','miniSubstep':None,'miniDenial':{'kind':'slots-module','reason':'count','phase':'device-return-mini','count':2,'limit':2}}
assert 'miniDenial=slots-module:count:device-return-mini:2:2' in stage_for_failure(emit(return_row),current_telemetry,HUE_A[1])
for cid in (HUE_A[0],HUE_B[0],selected[0]):assert stage_for_failure(emit(return_row),current_telemetry,cid)==' telemetry=invalid'
for bad in ({**return_row['miniDenial'],'count':1},{**return_row['miniDenial'],'limit':1},{**return_row['miniDenial'],'kind':'sensor-history-module'},{**return_row['miniDenial'],'reason':'request'}):assert stage_for_failure(emit({**return_row,'miniDenial':bad}),current_telemetry,HUE_A[1])==' telemetry=invalid'
assert runner.index('>> "$report/raw.tsv"')<runner.index('"$D/receipts.py" check')<runner.index('>> "$report/receipts.tsv"')
assert 'original=$status; digest=$(hash "$log")' in runner and 'qualify_lab.py' not in runner and 'verify_source.py' not in runner
# Run only independently reviewed inert source tests and exact current source binding.
for script in ('test_qualify_lab.py','test_current_hue_supplemental_receipts.py','verify_source.py'):
    subprocess.check_call([sys.executable,'-B',str(huedev/script)])

# Current V20 exact source/current-family boundary and independently authenticated V19 RED custody.
assert sha(json.dumps(prior19,sort_keys=True,separators=(',',':')).encode())=='48dce8bc98012691996f7932ed5d0de67a6377e0e263d9865b581c1588c9e19a'
assert prior19['candidate']=='406c22831fa18dfac02bd0d1dffa9ed58ea763b9' and prior19['tree']=='f6bd814c11bebd3b9d6e14fc620bf43606d9e705' and prior19['runId']==52213784736
assert prior19['receiptLogSHA256ByTranche']=={'a':'71276871b1328c7170a945aaf48a32b960b2c93345db372de724f5a27f56d760','b':'90658073e8d4bb04c378b3cb65e7a75a515d2a754b34aa2dfbbabfb842ca4bab'} and prior19['receiptIntegrity']=={'a':True,'b':True}
assert prior19['metadataQualification']=={'step':14,'sha256':'7f680c89c6df72dec5ea0bc5c376f51d7a5ca442d85a777175a978a256c9b51e','exactMetadata':True,'missingOnlyWheelsInstalled':True,'actualHueSetupQualified':False}
assert prior19['receiptSummaryStatusesByTranche']=={k:{'HOLD_PENDING_EXECUTION':215} for k in ('a','b')} and prior19['supplementalSummaryStatusesByTranche']=={'a':{'HOLD_PENDING_EXECUTION':10,'RED_EXECUTION':2},'b':{'HOLD_PENDING_EXECUTION':11,'RED_EXECUTION':1}}
assert set(prior19['receipts'])==set(HUE_A+HUE_B) and [prior19['receipts'][i]['sha256'] for i in HUE_A+HUE_B]==['35c2842975a6bf01e11d618323ad03fddf2bf60b8f289085eb4260ee7d1185e8','2a621edb5987fbd1ebf3be516072035cd768a814d3065cfc933ca77ed7d4a57f','35c2842975a6bf01e11d618323ad03fddf2bf60b8f289085eb4260ee7d1185e8']
assert all(x['exit']==x['rawExit']==1 and x['status']=='HISTORICAL_ONLY' and x['finiteFailure']=='stage=setup,phase=body,type=Error,category=CHILD_EXIT,loc=COCKPIT:1125:69;stage=setup,phase=cleanup,type=AssertionError,category=ASSERTION,loc=COCKPIT:1095:10' for x in prior19['receipts'].values())
assert active['selected']==DEVICE_A+DEVICE_B and active['selectedDirectModes']==4 and active['selectedSupplementalHueModes']==0 and active['selectedComponentIdentities']==0 and active['sourceImpactRequalification']==active['selected']
assert active['selectedMaximumSecondsIncludingKillGrace']==250 and active['totalSelectedMaximumSecondsIncludingKillGrace']==500 and active['latestCumulativeSourceV20']['selectorTree']==base and active['latestCumulativeSourceV20']['sourceUnchanged'] is True
assert sha(json.dumps(active['execution'],sort_keys=True,separators=(',',':')).encode())=='d6029e254bbcdd35c1c56c1bd47e519fb7a749dc42a17939234593af9984ebd9' and sha(json.dumps(active['legacyIdentities'],sort_keys=True,separators=(',',':')).encode())=='ceab1a1b99c6313085920db435718aa595ef79322c743400ac88b093b825b9eb'
assert len(active['execution'])==151 and len(active['legacyIdentities'])==215 and len(active['supplementalHue']['executionIds'])==12 and not set(active['selected'])&set(active['supplementalHue']['executionIds'])
assert active['currentDeviceCoverage']['sourcePlanSHA256']=='f554b62d4d6195e40f1dfd3bc6afe14cdfb855e1500c1d156d5c5e19045076bd' and active['currentDeviceCoverage']['sourcePlanCurrentProofPositive']==16 and active['currentDeviceCoverage']['sourcePlanCurrentProofNegative']==120
for path,digest in active['currentDeviceCoverage']['sourcePins'].items():assert sha((D.parents[1]/path).read_bytes())==digest==active['pinnedFilesSHA256'][path]
for cid in active['selected']:
    old=active['currentDeviceCoverage']['historicalOnlyOlderGeneration'][cid];assert old['assetGeneration']=='28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41' and old['priorReceipt']['exit']==0 and old['status']=='HISTORICAL_ONLY_OLDER_GENERATION'
    assert [(k,v['receipts'][cid]) for k,v in active.items() if isinstance(v,dict) and cid in v.get('receipts',{})]==[(old['attempt'],old['priorReceipt'])]
# Inert exact current source forms from earlier actual source-expression evaluations, in strict producer chronology.
raw_device={};source_cases={}
for cid in DEVICE_A+DEVICE_B:
    e=devices[cid];width=e['argv'][2].split('=')[1];brain='--daily-media-brain-pause' in e['argv'];row=v10_source[width]
    primary_marker=v10_by[cid]['terminalMarkerSubstrings'][0] if brain else actual_mode_markers[cid][0]
    assert primary_marker==e['terminalMarkerSubstrings'][0]
    for key in (('brainMini','brainDouble') if brain else ('mini','miniDouble')):
        mini=row[key];assert len(mini['phases'])==(21 if brain else 13);line='STOCK_CURRENT_SINGLETON_MINI '+json.dumps(mini);raw=(line+'\n'+primary_marker+'\n').encode()
        assert device_classify(device_contract,e,raw,0)==(0,'EXACT_TERMINAL_PROOF') and device_classify(device_contract,e,raw.replace(b'\n',b'\r\n'),0)==(0,'EXACT_TERMINAL_PROOF')
    mini=row['brainMini' if brain else 'mini'];raw=(('STOCK_CURRENT_SINGLETON_MINI '+json.dumps(mini))+'\n'+primary_marker+'\n').encode();raw_device[cid]=raw
    assert device_classify(device_contract,e,raw,1)==(1,'PROGRAM_EXIT') and device_classify(device_contract,e,raw,124)==(124,'TIMEOUT')
    for bad in (raw+raw,raw.splitlines()[0]+b'\n',raw.splitlines()[1]+b'\n',raw.splitlines()[1]+b'\n'+raw.splitlines()[0]+b'\n',raw+b'DIRECT_FIXTURE_FAILURE {}\n',raw+b'Direct stock fixture failed at setup: Error\n',raw+b'SKIP: private\n',raw+b'STOCK_HUE_SCENE_ACTIVATION_PROOF {}\n',raw+b'PASS isolated stock HA entity Original foreign\n',raw+b'PASS stock Main App 1280, foreign\n'):
        assert device_classify(device_contract,e,bad,0)[0]!=0
    for k,v in [('miniCanvas',0),('mask',True),('phases',mini['phases'][:-1]),('selectedDraw',[4,5123,True,0])]:
        bad=('STOCK_CURRENT_SINGLETON_MINI '+json.dumps({**mini,k:v})+'\n'+primary_marker+'\n').encode();assert device_classify(device_contract,e,bad,0)[0]!=0
for cid in active['selected']:
    for foreign in set(active['selected'])-{cid}:assert device_classify(device_contract,devices[cid],raw_device[foreign],0)[0]!=0
with tempfile.TemporaryDirectory() as h:
    report=Path(h)
    for phase in ('a','b'):
        sub=report/phase;sub.mkdir();chosen=active['tranches'][phase]['selected'];rawrows=[];device_rows=[]
        for cid in chosen:
            raw=raw_device[cid];(sub/(cid+'.log')).write_bytes(raw);rawrows.append([cid,'0',sha(raw)]);device_rows.append([cid,'0','0',sha(raw)])
        legacy,dev,hue_status,ok=device_summary(active,phase,sub,rawrows,device_rows);assert ok and len(legacy)==215 and all(row[1] in ('HOLD_PENDING_EXECUTION','HOLD_SUBSTANTIVE_EQUIVALENCE') for row in legacy) and len(dev)==4 and sum(v=='EXACT_CURRENT_EXECUTION_PASS_NOT_PRODUCT' for v in dev.values())==2 and len(hue_status)==12 and sum(v=='HOLD_HISTORICAL_RED_PENDING_CAUSAL_CORRECTION' for v in hue_status.values())==3
        cid=chosen[0];digest=sha(raw_device[cid]);foreign=next(i for i in active['selected'] if i not in chosen)
        for rawbad,bad in [(rawrows+[[foreign,'0',sha(raw_device[foreign])]],device_rows),(rawrows+[rawrows[0]],device_rows),(rawrows,device_rows+[device_rows[0]]),(rawrows,device_rows[1:]),(rawrows,[[cid,'124','0',digest],*device_rows[1:]]),([[cid,'1',digest],*rawrows[1:]],[[cid,'1','0',digest],*device_rows[1:]]),(rawrows,[[cid,'0','0','a'*64],*device_rows[1:]]),(rawrows,device_rows+[[HUE_A[0],'0','0','b'*64]])]:
            legacy,dev,hue_status,ok=device_summary(active,phase,sub,rawbad,bad);assert not ok and all(row[1]=='HOLD_RECEIPT_INTEGRITY' for row in legacy) and set(dev.values())=={'HOLD_RECEIPT_INTEGRITY'}
        (sub/(cid+'.log')).write_bytes(b'wrong\n');legacy,dev,_,ok=device_summary(active,phase,sub,rawrows,device_rows);assert not ok
        (sub/(cid+'.log')).write_bytes(raw_device[cid]);legacy,dev,hue_status,ok=device_summary(active,phase,sub,[[cid,'124',digest],*rawrows[1:]],[[cid,'124','124',digest],*device_rows[1:]]);assert ok and dev[cid]=='RED_EXECUTION' and not any(x[1]=='PASS' for x in legacy)
        _,_,_,ok=device_summary(active,phase,sub,rawrows,device_rows,[['tdz','0','a'*64]]);assert not ok
        (sub/(foreign+'.log')).write_bytes(b'wrong\n');_,_,_,ok=device_summary(active,phase,sub,rawrows,device_rows);assert not ok

parser=argparse.ArgumentParser();parser.add_argument('--candidate',required=True);args=parser.parse_args();candidate=args.candidate
assert re.fullmatch(r'[0-9a-f]{40}',candidate)
git=lambda *a:subprocess.check_output(['git',*a])
assert git('rev-parse',candidate+'^1^{tree}').decode().strip()==base
# Exact source pinning; workflow alone may differ. All other source leaves unchanged.
for name,digest in active['pinnedFilesSHA256'].items():
    assert sha(git('show',base+':'+name))==digest,name
    if name!='.github/workflows/ci.yml':assert sha(git('show',candidate+':'+name))==digest,name
before=git('show',base+':.github/workflows/ci.yml').decode();after=git('show',candidate+':.github/workflows/ci.yml').decode()
mode="github.event_name == 'pull_request' && contains(github.event.pull_request.labels.*.name, 'pilotsuite-current-direct-diagnostic')"
neg=f' && !({mode})';i=after.index('      # Explicit PR-only diagnostic:');j=after.index('      - name: Verify the framed PilotSuite app can authenticate',i);block=after[i:j]
assert block.count('timeout-minutes: 15')==2 and block.count(f"!cancelled() && steps.webkit_core.outcome == 'success' && steps.webkit_diagnostic_recorder.outcome == 'success' && {mode}")==2
assert block.count('run-opt-in.sh --execute "$CANDIDATE_SHA" a')==1 and block.count('run-opt-in.sh --execute "$CANDIDATE_SHA" b')==1
normal=after[:i]+after[j:]
assert 'webkit_diagnostic_hue' not in after and 'qualify_lab.py' not in after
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
print('PASS: exact ordinary workflow restoration, six IDs, 45m job, two independent 15m opt-in steps; four current stock device source modes only, same historical 151/215 and distinct Hue12 actual V19 RED history, original/raw/effective custody, all earlier source canaries and V2–V19 actual histories; no normal or release qualification. Source only.')
