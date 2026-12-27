#!/usr/bin/env python3
"""Pure source/receipt tests. No browser, HA, network, subprocess fixture or provider."""
import argparse,collections,hashlib,json,re,shlex,subprocess,tempfile
from pathlib import Path
from receipts import summary,terminal,stage_for_failure
D=Path(__file__).parent
p=json.loads((D/'plan.json').read_text());base=p['baseTree'];by={x['id']:x for x in p['execution']};selected=p['selected']
sha=lambda b:hashlib.sha256(b).hexdigest()
assert p['requiredJobIds']==['test','container','browser','mobile-webkit','source','protocol']
assert len(by)==135 and len(selected)==len(set(selected))==11 and set(selected)<=set(by)
assert sum(by[x]['timeoutSeconds']+5 for x in selected)==p['selectedMaximumSecondsIncludingKillGrace']==1435 < 1800
allcases=[c for e in by.values() for c in e['currentCaseIds']];assert len(allcases)==len(set(allcases))==46
selcases=[c for i in selected for c in by[i]['currentCaseIds']];assert len(selcases)==len(set(selcases))==10
rows=p['legacyIdentities'];assert len(rows)==len({r['identity'] for r in rows})==215 and collections.Counter(r['step'] for r in rows)=={11:1,14:35,15:177,19:2}
assert collections.Counter(bool(r['retiredPremise']) for r in rows)=={True:125,False:90}
assert all(r['executionIds'] and set(r['executionIds'])<=set(by) and r['remainingHoldIds'] and set(r['remainingHoldIds'])<=set(p['remainingHolds']) for r in rows)
assert set(c for r in rows for c in r['currentCaseIds'])==set(allcases)
assert all('scripts/test_legacy_habitus_app_ingress.cjs' not in by[i]['argv'] for i in selected)
commands=[shlex.split(x) for x in (D/'cases.sh').read_text().splitlines() if x.startswith('ci_check ')]
assert commands==[['ci_check','record_case',i,str(by[i]['timeoutSeconds']),*by[i]['argv']] for i in selected]
# Exact partial receipt schema from actual producer and verifier, in an inert
# local VM with the source fixture's known 14 roots / 13 admitted / five
# static modules. No browser, Core, process fixture or file/network calls.
helper=subprocess.check_output(['git','show',base+':scripts/app_direct_brain_fixture_helpers.cjs']).decode()
cockpit=subprocess.check_output(['git','show',base+':scripts/test_app_direct_stock_cockpit_browser.cjs']).decode()
assert 'm3Receipt.assets=m3.verifyAssets();' in cockpit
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
        elif kind=='brain':lines.append(prefix+json.dumps({'variant':'complete','declaredRoots':13,'admittedRoots':13,'overviewRanges':13,'selectedRanges':[1,1],'initialOverview':True,'poseControls':True,'original':1,'graph':False,'assets':{'staticModules':9,'assetRequests':40,'pending':0,'slotModuleRequests':2,'initialBMetadataRequests':3}}))
        elif kind=='styx':lines.append(prefix+json.dumps({'width':spec['width'],'oneExistingOwner':True,'menuEntries':2,'localAnswers':2,'freePromptDenied':True,'retiredValueCleared':True,'additionalRead':False,'popup':False,'mutation':False,'provider':False,'chatOpened':False}))
        else:raise AssertionError(kind)
    return ('\n'.join(lines)+'\n').encode()
with tempfile.TemporaryDirectory() as t:
    report=Path(t);receipts=[]
    for i in selected:
        raw=sample(by[i]);assert terminal(by[i],raw)
        if by[i]['terminalMarkerSubstrings']:assert not terminal(by[i],raw.replace(by[i]['terminalMarkerSubstrings'][0].encode(),b'wrong',1));assert not terminal(by[i],raw+by[i]['terminalMarkerSubstrings'][0].encode()+b'\n')
        for spec in by[i].get('secondaryProof',[]):assert not terminal(by[i],raw.replace(spec['prefix'].encode(),b'MISSING ',1))
        (report/(i+'.log')).write_bytes(raw);receipts.append([i,'0',sha(raw)])
    full,ok=summary(p,report,receipts);assert ok and len(full)==215 and sum(r[1]=='COMPONENT_EXACT_PASS_NOT_PRODUCT' for r in full)==2 and all(r[1]!='PASS' for r in full)
    empty,ok=summary(p,report,[]);assert ok and all(r[1]=='HOLD_PENDING_EXECUTION' for r in empty)
    bad=[receipts[0].copy(),*receipts[1:]];bad[0][2]='a'*64
    for corrupted in [bad,receipts+[receipts[0]],receipts+[['unknown','0','a'*64]]]:
        result,ok=summary(p,report,corrupted);assert not ok and all(r[1]=='HOLD_RECEIPT_INTEGRITY' for r in result)
    # Missing log/digest does not produce any component green.
    first=report/(receipts[0][0]+'.log');original=first.read_bytes();first.unlink();r,ok=summary(p,report,receipts);assert not ok
    first.write_bytes(original);bad=[receipts[0].copy(),*receipts[1:]];bad[0][1]='124';result,ok=summary(p,report,bad);assert ok and any(r[1]=='RED_EXECUTION' for r in result)
    # Matching digest but missing primary/secondary markers is still invalid.
    first.write_bytes(b'wrong mode\n');bad=[receipts[0].copy(),*receipts[1:]];bad[0][2]=sha(first.read_bytes());result,ok=summary(p,report,bad);assert not ok
e=by['current-320-brain-partial'];prefix='M3_BRAIN_PROOF ';marker=e['terminalMarkerSubstrings'][0];assert terminal(e,(marker+'\n'+prefix+json.dumps(partial)+'\n').encode())
for bad in [{**partial,'declaredRoots':13},{**partial,'admittedRoots':12},{k:v for k,v in partial.items() if k!='assets'},{**partial,'assets':{**partial['assets'],'pending':1}},{**partial,'assets':{**partial['assets'],'slotModuleRequests':1}},{**partial,'assets':{**partial['assets'],'initialBMetadataRequests':1}},{**partial,'assets':{**partial['assets'],'assetRequests':0}}]:
    assert not terminal(e,(marker+'\n'+prefix+json.dumps(bad)+'\n').encode())
assert stage_for_failure(b'Direct stock fixture failed at stock-main-zone: TimeoutError\nsecret raw\n')==' stage=stock-main-zone type=TimeoutError'
assert stage_for_failure(b'URL and private details\n')==''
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
assert 'timeout-minutes: 30' in block and f"steps.webkit_core.outcome == 'success' && steps.webkit_diagnostic_recorder.outcome == 'success' && {mode}" in block and 'run-opt-in.sh --execute "$CANDIDATE_SHA"' in block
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
print('PASS: exact ordinary workflow byte restoration, six IDs, 45m job / 30m opt-in, 11 calls/1435s, 215 stable IDs, 46 current modes/10 selected, 90 component IDs/2 selected; exact diagnostic-only provision and actual partial source schema; strict log digest/primary/secondary/missing/unknown/duplicate/RED proofs. Source only.')
