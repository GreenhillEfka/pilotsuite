#!/usr/bin/env python3
"""Exact V21 static source/receipt qualification; no fixture, network or browser."""
import argparse,hashlib,json,re,shlex,subprocess,tempfile
from pathlib import Path
import receipts as r
D=Path(__file__).resolve().parent;ROOT=D.parents[1]
def sha(raw):return hashlib.sha256(raw).hexdigest()
def git(*a):return subprocess.check_output(['git','--no-lazy-fetch',*a],cwd=ROOT)
def obj(raw):return json.loads(raw,object_pairs_hook=r.strict_object)
p=obj((D/'plan.json').read_bytes());parser=argparse.ArgumentParser();parser.add_argument('--candidate',required=True);candidate=parser.parse_args().candidate
assert re.fullmatch(r'[0-9a-f]{40}',candidate) and git('rev-parse','HEAD').decode().strip()==candidate
base=p['baseTree'];latest=p['latestCumulativeSourceV21'];S=git('rev-parse',candidate+'^1').decode().strip();B=git('rev-parse',S+'^1').decode().strip();R=git('rev-parse',B+'^1').decode().strip()
V20='fbde70a59a70b4b46eb2af4d16e381f6db33e0a9';V19='406c22831fa18dfac02bd0d1dffa9ed58ea763b9';RAW_OLD='39283b1c91ac43efecc995bc742719db787be5aa'
def leaves(parent,child):return set(git('diff','--name-status','--no-renames',parent,child).decode().splitlines())
assert git('rev-parse',candidate+'^1^{tree}').decode().strip()==base==r.V21_SELECTOR_TREE
assert [git('rev-parse',v+'^1').decode().strip() for v in (candidate,S,B,R)]==[S,B,R,V20]
assert git('rev-parse',R+'^{tree}').decode().strip()==r.V21_RAW_TREE==latest['rawFixtureTree']
assert latest['selectorTree']==base and latest['priorPublicDiagnosticCommit']==V20
assert git('rev-parse',B+'^{tree}').decode().strip()==latest['selectorBaseTree']
assert leaves(RAW_OLD,R)=={'M\t'+n for n in ('scripts/app_direct_afterrun_fixture_helpers.cjs','scripts/app_direct_core_fixture.py','scripts/app_direct_hue_scene_fixture.py','scripts/direct_fixture_failure_receipt.cjs','scripts/test_app_direct_afterrun_fixture_helpers.test.cjs','scripts/test_app_direct_hue_device_entry_source.py','scripts/test_app_direct_stock_cockpit_browser.cjs','scripts/test_direct_fixture_failure_receipt.cjs')}
assert leaves(R,B)=={'A\tscripts/current_hue_preview/'+n for n in ('current-family-inert-specimens.json','current-family-proof-contract.json','current-hue-supplemental-inert-specimens.json','current-hue-supplemental-proof-contract.json','current_family_receipts.py','current_hue_supplemental_receipts.py','qualify_lab.py','test_current_hue_supplemental_receipts.py','test_qualify_lab.py','verify_source.py')}
assert leaves(B,S)=={'M\tscripts/check_candidate_webkit_acceptance.sh','A\tscripts/check_retained_first9.py','A\tscripts/retained_first9.json','A\tscripts/test_retained_first9_selection.sh'}
assert leaves(S,candidate)=={'M\t.github/workflows/ci.yml',*('A\tscripts/current_direct_preview/'+n for n in ('cases.sh','plan.json','receipts.py','run-opt-in.sh','test_static.py'))}
oldraw=git('show',V20+':scripts/current_direct_preview/plan.json');assert sha(oldraw)=='b8c42f694e9b097fc524d58881e0041b8051c3dd4ae27f7f0bd2be46d1fe6bd0'
old=obj(oldraw);assert sha(git('show',V20+':scripts/current_direct_preview/receipts.py'))=='a7446ea4c022ebe50f71330021fd2cb0c380ddf91b0e62688c0ed4d6f92c574a'
assert set(p)-set(old)=={'actualV20','priorV20SourceOnly','pendingV20ActualReceiptDecision','labelOriginalWitnessCoverage','latestCumulativeSourceV21','diagnosticRepresentativeCasesV21'}
mutable={'baseTree','selected','selectedDirectModes','selectedSupplementalHueModes','selectedComponentIdentities','selectedMaximumSecondsIncludingKillGrace','totalSelectedMaximumSecondsIncludingKillGrace','sourceImpactRequalification','tranches','pinnedFilesSHA256','supplementalHue'}
# Original historical source assertions remain in exact public V20; not a new run.
assert all(p[k]==old[k] for k in old if k not in mutable)
assert len(p['execution'])==151 and len(p['legacyIdentities'])==215 and len(p['supplementalHue']['executionIds'])==12
assert p['requiredJobIds']==['test','container','browser','mobile-webkit','source','protocol']
assert p['assetGeneration']==old['assetGeneration'] and latest['appTree']=='45e17324435bc697cc81e6d904a75adf76970b8e'
assert all(git('rev-parse',v+':pilotsuite').decode().strip()==latest['appTree'] for v in (R,B,S,candidate,V20))
assert len(p['pinnedFilesSHA256'])==len(old['pinnedFilesSHA256'])==69 and set(p['pinnedFilesSHA256'])==set(old['pinnedFilesSHA256'])
for path,digest in p['pinnedFilesSHA256'].items():
    assert sha(git('show',S+':'+path))==digest,path
    if path!='.github/workflows/ci.yml':assert sha(git('show',candidate+':'+path))==digest,path
adir=ROOT/'pilotsuite/pilotsuite';meta=obj((adir/'app_asset_identity.json').read_bytes());assert len(meta['files'])==137 and len({x['path'] for x in meta['files']})==137 and meta['app_panel_generation']['generation']==p['assetGeneration']
for row in meta['files']:
    raw=(adir/'web'/row['path']).read_bytes()
    assert len(raw)==row['bytes'] and sha(raw)==row['sha256']
v20=p['actualV20'];assert r.canonical_sha(v20)==r.V21_ACTUAL20_SHA and v20['candidate']==V20 and v20['officialJobLogSHA256']=='3f73f88fbfb3883a5ecf681915e24740814db452f73dbf00b10a80b342d8fe0d'
assert v20['rawChildLogsAvailable'] is False and v20['receiptIntegrity']=={'a':True,'b':True} and set(v20['receipts'])==set(old['selected']) and all(x['rawExit']==x['exit']==0 and x['status']=='HISTORICAL_ONLY' for x in v20['receipts'].values())
assert v20['receiptSegmentsByTranche']=={'a':{'endLine':2949,'scope':'EXACT_SEGMENT_IN_FULL_OFFICIAL_JOB_LOG_NOT_SEPARATE_STEP_LOG','sha256':'b1751d8640945b077bda61788986d67e1fc55e89270724b5947fea061807d17d','startLine':2519},'b':{'endLine':3409,'scope':'EXACT_SEGMENT_IN_FULL_OFFICIAL_JOB_LOG_NOT_SEPARATE_STEP_LOG','sha256':'5baa0735f24a52659553262098052cdca7066d3e9f47598a3fd3b48b5eaa3948','startLine':2979}}
a,ha,ca,ac=r.v21_view(p,'a');b,lb,cb,bc=r.v21_view(p,'b');assert ca==r.V21_HUE and cb==r.LABEL_ORIGINAL_1280 and ha[ca]['width']==320 and cb not in ha and ca not in lb
cases=(D/'cases.sh').read_text();commands=[shlex.split(x) for x in cases.splitlines() if x.lstrip().startswith('ci_check record_case ')]
assert commands==[['ci_check','record_case',ca,'120',*ha[ca]['argv']],['ci_check','record_case',cb,'120',*lb[cb]['argv']]]
assert cases.count('ci_check record_case ')==2 and r.LABEL_SAVE_1280 not in cases
launcher=(D/'run-opt-in.sh').read_text();assert 'if [[ $tranche == a ]]; then "$HA_PROTOCOL_PYTHON" -IBS scripts/current_hue_preview/qualify_lab.py --verify; fi' in launcher
assert launcher.index('>> "$report/raw.tsv"')<launcher.index('receipts.py" check')<launcher.index('>> "$report/receipts.tsv"') and 'exit 1' in launcher and 'cat "$log"' not in launcher
source=(ROOT/'scripts/test_app_direct_stock_cockpit_browser.cjs').read_text()
hit=[(i,line.index('waitFor')+1) for i,line in enumerate(source.splitlines(),1) if 'try{await chip.waitFor();}' in line]
assert hit==[(r.LABEL_SETTINGS_LOCATION['line'],r.LABEL_SETTINGS_LOCATION['column'])]
schema=p['supplementalHue']['telemetrySchema']
sets=obj(subprocess.check_output(['node','-e',"const h=require('./scripts/direct_fixture_failure_receipt.cjs');const out={};for(const k of Object.keys(h))if(h[k] instanceof Set)out[k]=[...h[k]].sort();out.HUE_STAGES_BY_MODE=h.HUE_STAGES_BY_MODE;console.log(JSON.stringify(out));"],cwd=ROOT))
assert all(schema[k]==v for k,v in sets.items() if k in schema) and len(sets['LABEL_SETTINGS_SUBSTEPS'])==31 and len(sets['M5_PENDING_PHASE_SUBSTEPS'])==7 and len(sets['AFTERRUN_SUBSTEPS'])==17
for tag,path in {'COCKPIT':'scripts/test_app_direct_stock_cockpit_browser.cjs','CORE':'scripts/app_direct_core_fixture.py','BRAIN':'scripts/app_direct_brain_fixture_helpers.cjs','APP':'scripts/app_direct_stock_app_fixture.py'}.items():assert schema['FILE_LINES'][tag]==len((ROOT/path).read_text().splitlines())
he=re.findall(r"console\.log\(('PASS stock Main App '\+width\+', selected persisted scene[^\n]+?')\);",source)
le=re.findall(r"console\.log\(('PASS stock Main App '\+width\+', '\+zoneLabelMode\+', genuine stock label Settings,[^\n]+?)\);",source)
objexpr=re.findall(r'hueTerminal=Object\.freeze\((\{width,oneExistingOwner:true,configurationRead:1,explicitSceneCommand:1,[\s\S]*?\})\);',source)
assert len(he)==len(le)==len(objexpr)==1
node="const vm=require('node:vm');const q=JSON.parse(require('node:fs').readFileSync(0,'utf8'));console.log(JSON.stringify([vm.runInNewContext(q.h,{width:320}),vm.runInNewContext(q.l,{width:1280,zoneLabelMode:'--zone-label-original',zoneLabelSave:false}),vm.runInNewContext('('+q.o+')',{width:320})]));"
markers=obj(subprocess.check_output(['node','-e',node],input=json.dumps({'h':he[0],'l':le[0],'o':objexpr[0]}).encode(),cwd=ROOT))
assert markers==[ha[ca]['primary'],lb[cb]['terminalMarkerSubstrings'][0],ha[ca]['secondary']['value']]
hue_spec=obj((ROOT/'scripts/current_hue_preview/current-hue-supplemental-inert-specimens.json').read_bytes());family_spec=obj((ROOT/'scripts/current_hue_preview/current-family-inert-specimens.json').read_bytes())
hraw=('\n'.join(next(e['lines'] for e in hue_spec['entries'] if e['id']==ca))+'\n').encode()
lraw=('\n'.join(family_spec['lines'][i] for i in family_spec['refs'][cb])+'\n').encode()
assert ac(a,ha[ca],hraw,0)==(0,'EXACT_HUE_SUPPLEMENTAL_PROOF_NOT_NORMAL') and bc(b,lb[cb],lraw,0)==(0,'EXACT_TERMINAL_PROOF')
for phase,contract,by,cid,other,raw,foreign,classifier in (('a',a,ha,ca,cb,hraw,lraw,ac),('b',b,lb,cb,ca,lraw,hraw,bc)):
    for bad in (raw+raw,foreign,raw+foreign,raw+b'DIRECT_FIXTURE_FAILURE {}\n',raw+b'Direct stock fixture failed at setup: Error\n',raw+b'SKIP bad\n',raw.replace(b'PASS ',b'UNKNOWN ',1)):
        assert classifier(contract,by[cid],bad,0)[0]==1
    assert classifier(contract,by[cid],raw,1)==(1,'PROGRAM_EXIT') and classifier(contract,by[cid],raw,124)==(124,'TIMEOUT')
    with tempfile.TemporaryDirectory(prefix='ps-v21-inert-') as name:
        report=Path(name);(report/(cid+'.log')).write_bytes(raw);dig=sha(raw);initial=[[cid,'0',dig]];rows=[[cid,'0','0',dig]]
        legacy,labels,hue,ok=r.v21_summary(p,phase,report,initial,rows);assert ok and len(legacy)==215 and len(hue)==12 and not any(x[1] in ('PASS','COMPONENT_EXACT_PASS_NOT_PRODUCT') for x in legacy)
        if phase=='a':assert hue[ca]=='EXACT_SUPPLEMENTAL_EXECUTION_PASS_NOT_NORMAL' and all(v=='HOLD_PENDING_EXECUTION' for _,v,_,_ in legacy) and labels[cb]=='HOLD_HISTORICAL_RED_PENDING_CAUSAL_CORRECTION'
        else:assert labels[cb]=='EXACT_CURRENT_EXECUTION_PASS_NOT_PRODUCT' and all(x!='EXACT_SUPPLEMENTAL_EXECUTION_PASS_NOT_NORMAL' for x in hue.values())
        for ir,rr in (([],[]),(initial+initial,rows),(initial,rows+rows),(initial,[[cid,'0','1',dig]]),(initial,[[cid,'0','0','9'*64]]),([[other,'0',dig]],rows)):
            assert not r.v21_summary(p,phase,report,ir,rr)[-1]
        assert r.v21_summary(p,phase,report,[[cid,'1',dig]],[[cid,'1','1',dig]])[-1]
        (report/(other+'.log')).write_bytes(foreign);assert not r.v21_summary(p,phase,report,initial,rows)[-1]
for value in r.LABEL_SETTINGS_SUBSTEPS:
    row={'version':1,'stage':'stock-main-zone-label-settings','phase':'body','error':'TimeoutError','category':'TIMEOUT','location':dict(r.LABEL_SETTINGS_LOCATION),'substep':value,'frameReason':None,'poseReason':None,'httpReason':None,'miniSubstep':None,'miniDenial':None}
    assert 'substep='+value in r.structured_failure(json.dumps(row,separators=(',',':')),schema,cb)
    for wrongcase in (ca,r.LABEL_SAVE_1280,'current-320-zone-label-original-current-mini-stock'):
        try:r.structured_failure(json.dumps(row,separators=(',',':')),schema,wrongcase);raise AssertionError('foreign')
        except ValueError:pass
    for changes in ({'phase':'cleanup'},{'phase':'outer'},{'error':'Error'},{'category':'PROGRAM_ERROR'},{'location':None},{'location':{**r.LABEL_SETTINGS_LOCATION,'line':r.LABEL_SETTINGS_LOCATION['line']-1}}):
        try:r.structured_failure(json.dumps({**row,**changes},separators=(',',':')),schema,cb);raise AssertionError('foreign')
        except ValueError:pass
before=git('show',S+':.github/workflows/ci.yml').decode();after=git('show',candidate+':.github/workflows/ci.yml').decode();expected=git('show',V20+':.github/workflows/ci.yml').decode();vh=git('show',V19+':.github/workflows/ci.yml').decode()
i=vh.index('      - name: Qualify exact supplemental isolated Hue lab metadata');j=vh.index('      # Explicit PR-only diagnostic:',i);qualifier=vh[i:j]
expected=expected.replace('      # Explicit PR-only diagnostic:',qualifier+'      # Explicit PR-only diagnostic:',1).replace('current climate 320 and vacuum 1280','current Hue activation 320').replace('current Brain media pause 320 and light 1280','current Label Original 1280')
i=expected.index('      - name: "Bounded current direct diagnostic tranche A:');j=expected.index('      - name: "Bounded current direct diagnostic tranche B:',i);part=expected[i:j];oldcondition="steps.webkit_diagnostic_recorder.outcome == 'success' && ";assert part.count(oldcondition)==1;expected=expected[:i]+part.replace(oldcondition,oldcondition+"steps.webkit_diagnostic_hue.outcome == 'success' && ")+expected[j:]
assert after==expected
mode="github.event_name == 'pull_request' && contains(github.event.pull_request.labels.*.name, 'pilotsuite-current-direct-diagnostic')"
neg=f' && !({mode})';i=after.index('      - name: Qualify exact supplemental isolated Hue lab metadata');j=after.index('      - name: Verify the framed PilotSuite app can authenticate',i);block=after[i:j]
assert block.count('timeout-minutes: 15')==2 and block.count('run-opt-in.sh --execute "$CANDIDATE_SHA" a')==1 and block.count('run-opt-in.sh --execute "$CANDIDATE_SHA" b')==1
pa=block.index('      - name: "Bounded current direct diagnostic tranche A:');pb=block.index('      - name: "Bounded current direct diagnostic tranche B:')
assert "steps.webkit_diagnostic_hue.outcome == 'success'" in block[pa:pb] and "steps.webkit_diagnostic_hue.outcome" not in block[pb:] and block.count('timeout-minutes: 3')==1
normal=after[:i]+after[j:];i=normal.index('      - name: Provision exact diagnostic Python 3.14.11');j=normal.index('      - run: python -m pip install --disable-pip-version-check --requirement pilotsuite/requirements.txt',i);normal=normal[:i]+normal[j:]
normal_only='      - uses: actions/setup-python@v6\n        if: $'+'{{ success() && !('+mode+') }}\n';assert normal.count(normal_only)==1;normal=normal.replace(normal_only,'      - uses: actions/setup-python@v6\n')
i=normal.index('      - name: Install exact diagnostic Core Recorder requirements');j=normal.index('      - name: Verify the framed PilotSuite app can authenticate',i);normal=normal[:i]+normal[j:]
i=normal.index('      - name: Current direct diagnostic is never a release gate success');j=normal.index('      - uses: actions/upload-artifact@v4',i);normal=normal[:i]+normal[j:];u='        if: $'+'{{ success()'+neg+' }}\n';assert normal.count(u)==1;normal=normal.replace(u,'')
assert normal.count(neg)==16 and normal.replace(neg,'')==before
assert after.count('\njobs:\n')==1 and re.findall(r'^  ([a-z][a-z-]+):$',after.split('\njobs:\n',1)[1],re.M)==p['requiredJobIds'] and '    timeout-minutes: 45' in after[after.index('  mobile-webkit:\n'):after.index('\n  source:\n')]
roster=''.join(x['identity'].split(':',1)[1]+'\n' for x in p['legacyIdentities'] if x['step']==15).encode();assert sha(roster)==p['runnerRosterSHA256']
print('PASS: exact V21 R/B/S/D source, 69 pins, 137 App files, 151/215 historical corpus +12 separate Hue obligations and immutable V2-V20 raw history; two selected diagnostic cases, independent tranches, typed proof/negative/raw custody, exact ordinary workflow restoration and six original jobs. Source only, normal/release HOLD.')
