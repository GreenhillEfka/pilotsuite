'use strict';
// Closed adapter for the existing Node producer, never an independent runner
// or release gate. The qualified parent collector verifies V3 custody before
// EACH phase and afterward and preserves the actual producer ledger/raw status.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const sha=raw=>crypto.createHash('sha256').update(raw).digest('hex');
const need=ok=>{if(!ok)throw Error('HOLD_PANEL_STYX_CONTEXT');};
const ROOT=path.resolve(__dirname,'../..');
const PLAN_SHA='c29668ed3e1bb59a10ee00c46e679f1231dd6ac9f30e0156e4e040cf51632284';
const PRODUCER_SHA='25c0c55dae41359c95f52a0bb045d8211ce031e0deb2cfdd7c99765d5f492413';
const ENTRY='pilotsuite/tests/native_styx_contextual_temperature_draft.test.cjs';
const COMMITTED_TOOL_PATHS=Object.freeze(['scripts/normal_app_gate/panel-context-bridge-source.json','scripts/normal_app_gate/panel_context_bridge.py','scripts/normal_app_gate/panel_styx_context.cjs','scripts/normal_unit_gate_preview/produce_node.cjs']);
// Exact same local reader environment as Python archive_git_context; no
// ambient Git config/provider credentials, lazy fetch or replace-ref.
const CLOSED_GIT_ENV=Object.freeze({PATH:'/usr/bin:/bin',HOME:'/nonexistent',LC_ALL:'C',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',GIT_NO_LAZY_FETCH:'1'});
const phaseResults=new WeakMap();
const LEGACY_FOUR_WAY='one canonical Styx local mount is byte-identical across the two classic entrypoints and both module assets';
const positive=(n,max)=>Number.isInteger(n)&&n>=1&&n<=max;
function plan(){
 const raw=fs.readFileSync(path.join(__dirname,'panel-context-bridge-source.json'));need(sha(raw)===PLAN_SHA);
 const p=JSON.parse(raw);need(p.schema==='pilotsuite-panel-context-bridge-source-plan/1'&&p.runtimeAcceptance===false&&p.artifactDelivery===false);return p;
}
function reviewedProducer(){
 const file=path.join(ROOT,'scripts/normal_unit_gate_preview/produce_node.cjs');
 need(fs.realpathSync(file)===file&&sha(fs.readFileSync(file))===PRODUCER_SHA);
 return require(file);
}
function expected(p,origin){
 const m=p.currentMethodClassification, a=p.archiveFullOriginalFixture;
 need(a.wholeOriginalFixture===ENTRY&&m.fixture===ENTRY&&a.mustRunAllActualMethods===true&&a.noSkips===true);
 need(a.sourceExpectedRegistrationNames.length===31&&new Set(a.sourceExpectedRegistrationNames).size===31);
 need(m.historicalMethodMappings.length===12&&m.selectedCurrentAppMethods.length===22&&m.allCurrentSourceCount===34);
 const archive=a.sourceExpectedRegistrationNames;
 const old=m.historicalMethodMappings, selected=m.selectedCurrentAppMethods;
 need(old.every(x=>x.originScope==='archive'&&archive.includes(x.name)&&/^[a-f0-9]{64}$/.test(x.bodySHA256)));
 need(selected.every(x=>x.originScope==='mixed-current-app'));
 need(new Set([...old,...selected].map(x=>x.name)).size===34&&old.some(x=>x.name===LEGACY_FOUR_WAY));
 need(selected.filter(x=>!archive.includes(x.name)).map(x=>x.name).every(n=>m.newCurrentNames.includes(n))&&m.newCurrentNames.length===3&&archive.every(n=>[...old,...selected].some(x=>x.name===n)));
 if(origin==='archive')return {pin:p.archivedComparatorSource.fixtureSHA256,names:archive,rows:old.map(x=>({name:x.name,sourceRegistrationLineHint:x.archiveSourceRegistrationLineHint}))};
 need(origin==='current');return {pin:p.currentProductSource.fixtureSHA256,names:[...old,...selected].map(x=>x.name),rows:[...old,...selected]};
}
// Names/line hints only describe known source. The actual producer must supply
// full case entries/declarations/lines/columns/ordinals and event outcomes.
function verifyActualInventory(p,producer,result,origin){
 const e=expected(p,origin),cases=result.cases;
 need(result.complete===true&&result.unattributedEvents===0&&result.normalGateAuthorized===false&&result.qualification==='PROTOTYPE_ONLY_UNQUALIFIED_RUNTIME');
 need(Array.isArray(cases)&&cases.length===e.names.length&&new Set(cases.map(c=>producer.keyFor(c))).size===cases.length);
 const rows=new Map(e.rows.map(r=>[r.name,r]));
 const seen=new Set();
 for(const c of cases){
  need(c.entry===ENTRY&&c.declared===ENTRY&&c.entrySha256===e.pin&&c.declaredSha256===e.pin);
  const i=c.identity;need(Array.isArray(i.names)&&i.names.length===1&&i.ordinal===1&&positive(i.line,1000000)&&positive(i.column,8192));
  const n=i.names[0];need(e.names.includes(n)&&!seen.has(n));seen.add(n);
  if(rows.has(n))need(i.line===rows.get(n).sourceRegistrationLineHint);
 }
 if(origin==='archive')need(cases.every((c,i)=>c.identity.names[0]===e.names[i]));
 need(Array.isArray(result.outcomes)&&result.outcomes.length===cases.length&&Buffer.isBuffer(result.eventLog)&&sha(result.eventLog)===result.rawLogSha256);
 for(let i=0;i<cases.length;i++){
  const c=cases[i],o=result.outcomes[i];need(o.key===producer.keyFor(c)&&o.entrySha256===e.pin&&o.declaredSha256===e.pin&&o.sourceOrigin===origin&&o.started===1&&o.finished===1&&o.subtestFailures===0);
  need(['pass','fail'].includes(o.outcome));
 }
 need(result.counts.tests===cases.length&&result.counts.passed===result.outcomes.filter(o=>o.outcome==='pass').length&&result.counts.failed===result.outcomes.filter(o=>o.outcome==='fail').length&&result.counts.skipped===0&&result.counts.cancelled===0&&result.counts.todo===0);
 return new Map(cases.map((c,i)=>[c.identity.names[0],{case:c,outcome:result.outcomes[i]}]));
}
function selectionFromActual(p,producer,archive,baseline){
 const a=verifyActualInventory(p,producer,archive,'archive'), b=verifyActualInventory(p,producer,baseline,'current');
 need([...a.values()].every(row=>row.outcome.outcome==='pass'));
 // A deliberately different current App pair cannot satisfy the historical
 // four-way comparison. Preserve that actual RED in the baseline ledger;
 // never mark it as skip, PASS, or current product acceptance.
 need([...b].every(([name,row])=>row.outcome.outcome===(name===LEGACY_FOUR_WAY?'fail':'pass')));
 const m=p.currentMethodClassification, old=new Map(m.historicalMethodMappings.map(x=>[x.name,x]));
 const assigned=[],excluded=[],archiveMappings=[];
 for(const c of baseline.cases){
  const n=c.identity.names[0],key=producer.keyFor(c);
  if(old.has(n)){
   const mapped=a.get(n);need(mapped?.outcome.outcome==='pass');excluded.push(key);
   archiveMappings.push({currentKey:key,archiveKey:mapped.outcome.key,bodySha256:old.get(n).bodySHA256});
  }else assigned.push(key);
 }
 need(assigned.length===22&&excluded.length===12&&archiveMappings.length===12);
 // Reuse the actual previously qualified producer's exact top-level selection
 // validation. No source name is converted into a fabricated method ID.
 producer.planSelection(ENTRY,baseline.cases,assigned,excluded,[]);
 return {expected:baseline.cases,assigned,excluded,heldExcluded:[],archiveMappings};
}
function verifySelected(producer,selection,result){
 const pin=selection.expected[0].entrySha256, keys=selection.assigned;
 const wanted=selection.expected.filter(c=>keys.includes(producer.keyFor(c)));
 need(result.complete===true&&result.unattributedEvents===0&&result.normalGateAuthorized===false&&result.qualification==='PROTOTYPE_ONLY_UNQUALIFIED_RUNTIME');
 need(producer.canonical(result.cases)===producer.canonical(wanted)&&producer.canonical(result.excluded)===producer.canonical(selection.excluded)&&producer.canonical(result.heldExcluded)===producer.canonical([]));
 need(result.outcomes.length===22&&result.outcomes.every((o,i)=>o.key===keys[i]&&o.entrySha256===pin&&o.declaredSha256===pin&&o.sourceOrigin==='current'&&o.started===1&&o.finished===1&&o.subtestFailures===0&&o.outcome==='pass'));
 need(result.counts.tests===22&&result.counts.passed===22&&result.counts.failed===0&&result.counts.skipped===0&&result.counts.cancelled===0&&result.counts.todo===0);
 need(Buffer.isBuffer(result.eventLog)&&sha(result.eventLog)===result.rawLogSha256);
 return {archivedMappings:selection.archiveMappings,selectedCurrentKeys:keys,normalGateAuthorized:false,status:'HOLD_QUALIFIED_CONTEXT_AND_COMMON_RECEIPT_AGGREGATE'};
}
// The common runner retains actual result ledgers immediately. The actual
// execution function uses only the existing custody verifier and exact phase
// roots, never an arbitrary root/command. There is deliberately no invocation
// CLI and no qualification/acceptance transition in this source preview.
function committedToolBytes(candidate,rel){
 need(typeof candidate==='string'&&/^[a-f0-9]{40}$/.test(candidate)&&COMMITTED_TOOL_PATHS.includes(rel));
 const blob=spawnSync('git',['--no-replace-objects','--no-lazy-fetch','-C',ROOT,'show',candidate+':'+rel],{env:CLOSED_GIT_ENV,timeout:10000,maxBuffer:2*1024*1024});
 need(blob.status===0&&!blob.signal&&!blob.error&&Buffer.isBuffer(blob.stdout));
 return blob.stdout;
}
function checkedCustody(p,receipt,phase){
 need(typeof receipt==='string'&&path.isAbsolute(receipt)&&fs.realpathSync(receipt)===receipt&&path.basename(receipt)==='source-custody.json');
 const root=path.join(path.dirname(receipt),'workspace');
 const context=phase==='archive-original31'?'archived-native':'mixed-comparator';
 const check=spawnSync('python',['-B',path.join(ROOT,'scripts/normal_app_gate/custody.py'),'--check-context',receipt,'--context',context],{cwd:root,timeout:120000,maxBuffer:16384});
 need(check.status===0&&!check.signal&&!check.error);
 const meta=JSON.parse(fs.readFileSync(receipt,'utf8')),a=p.archivedComparatorSource,c=p.currentProductSource;
 need(meta.context===context&&meta.workspace===root&&meta.archiveCommit===a.commit&&meta.archiveTree===a.tree&&meta.archiveNativeTree===a.nativeTree&&meta.appTree===c.appTree&&meta.appGeneration===c.appGeneration&&meta.runtimeAcceptance===false&&meta.artifactDelivery===false);
 const pins=context==='archived-native'?a.sourcePins:{...c.sourcePins,...Object.fromEntries(Object.entries(a.sourcePins).filter(([f])=>f.startsWith('custom_components/')))};
 for(const [rel,digest] of Object.entries(pins))need(sha(fs.readFileSync(path.join(root,rel)))===digest);
 // The new orchestration leaves and producer must be exact committed bytes,
 // not a separately edited script beside a qualified original custody root.
 for(const rel of COMMITTED_TOOL_PATHS){
  need(committedToolBytes(meta.candidateCommit,rel).equals(fs.readFileSync(path.join(ROOT,rel))));
 }
 return {root,meta};
}
async function executePhase(phase,receipt,previous=null){
 const p=plan(),producer=reviewedProducer();
 need(['archive-original31','mixed-baseline34','mixed-current22'].includes(phase));
 const before=checkedCustody(p,receipt,phase),origin=phase==='archive-original31'?'archive':'current';
 const pin=expected(p,origin).pin,scope=new producer.SourceScope(before.root,{[ENTRY]:pin},origin);
 let result;
 if(phase==='mixed-current22'){
  need(previous&&phaseResults.get(previous.archive)?.phase==='archive-original31'&&phaseResults.get(previous.baseline)?.phase==='mixed-baseline34');
  for(const old of [previous.archive,previous.baseline]){
   const record=phaseResults.get(old);need(record.integrity===true&&record.candidate===before.meta.candidateCommit&&record.sha===producer.keyFor({cases:old.cases,outcomes:old.outcomes,rawLogSha256:old.rawLogSha256})&&sha(old.eventLog)===old.rawLogSha256);
  }
  const selection=selectionFromActual(p,producer,previous.archive,previous.baseline);
  result=await producer.executeEntry(scope,ENTRY,{origin,expected:selection.expected,assigned:selection.assigned,excluded:selection.excluded,heldExcluded:[]});
 }else{
  need(previous===null);result=await producer.executeEntry(scope,ENTRY,{origin});
 }
 // Preserve actual result even if post-custody fails. It can never become
 // evidence for a later phase when context integrity failed. Parent owns
 // process receipts (actual exit/timeout/cleanup) and durable raw-log custody.
 let integrity=false;
 try {const after=checkedCustody(p,receipt,phase);integrity=after.root===before.root&&producer.canonical(after.meta)===producer.canonical(before.meta);}catch{}
 phaseResults.set(result,{phase,candidate:before.meta.candidateCommit,integrity,sha:producer.keyFor({cases:result.cases,outcomes:result.outcomes,rawLogSha256:result.rawLogSha256})});
 return {result,contextIntegrity:integrity,normalGateAuthorized:false,status:'HOLD_QUALIFIED_CONTEXT_AND_COMMON_RECEIPT_AGGREGATE'};
}
module.exports={plan,expected,selectionFromActual,verifyActualInventory,verifySelected,executePhase};
