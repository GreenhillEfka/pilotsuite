'use strict';
// Inert selection/receipt-shape canary only. No actual product source test
// is loaded or invoked. The exact existing producer's pure planner is used.
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path');
const b=require('./panel_styx_context.cjs');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const producerPath=process.argv[2];assert.equal(process.argv.length,3);assert.equal(fs.realpathSync(producerPath),producerPath);
assert.equal(sha(fs.readFileSync(producerPath)),'25c0c55dae41359c95f52a0bb045d8211ce031e0deb2cfdd7c99765d5f492413');
const producer=require(producerPath),p=b.plan(),ENTRY=p.currentMethodClassification.fixture;
const four='one canonical Styx local mount is byte-identical across the two classic entrypoints and both module assets';
let tests=0;
function test(name,fn){fn();tests++;console.log('PASS inert '+name);}
// Deliberate synthetic event-shaped inputs, NOT actual method inventories or
// log evidence. Actual declaration columns/ordinals come from the producer.
function inert(origin){
 const exp=b.expected(p,origin),rows=new Map(exp.rows.map(x=>[x.name,x.sourceRegistrationLineHint]));
 const cases=exp.names.map((name,i)=>({entry:ENTRY,declared:ENTRY,entrySha256:exp.pin,declaredSha256:exp.pin,identity:{names:[name],line:rows.get(name)??i+1,column:2,ordinal:1}}));
 const outcomes=cases.map(c=>({key:producer.keyFor(c),entrySha256:exp.pin,declaredSha256:exp.pin,sourceOrigin:origin,started:1,finished:1,subtestFailures:0,outcome:origin==='current'&&c.identity.names[0]===four?'fail':'pass'}));
 const failed=outcomes.filter(o=>o.outcome==='fail').length,eventLog=Buffer.from('INERT_CANARY_NOT_ACTUAL_EVENTS_'+origin);
 return {cases,outcomes,complete:true,unattributedEvents:0,normalGateAuthorized:false,qualification:'PROTOTYPE_ONLY_UNQUALIFIED_RUNTIME',counts:{tests:cases.length,failed,passed:cases.length-failed,skipped:0,cancelled:0,todo:0},eventLog,rawLogSha256:sha(eventLog)};
}
const archive=inert('archive'),baseline=inert('current');
const select=()=>b.selectionFromActual(p,producer,archive,baseline);
const selection=select();
function selected(){
 const wanted=new Set(selection.assigned);
 const result={...baseline,cases:baseline.cases.filter(c=>wanted.has(producer.keyFor(c))),outcomes:baseline.outcomes.filter(o=>wanted.has(o.key)),counts:{tests:22,passed:22,failed:0,skipped:0,cancelled:0,todo:0},excluded:selection.excluded,heldExcluded:[]};
 return result;
}
test('closed exact 31/34/12/22 and existing producer selection',()=>{
 assert.equal(selection.assigned.length,22);assert.equal(selection.excluded.length,12);assert.equal(selection.archiveMappings.length,12);
 assert.equal(new Set([...selection.assigned,...selection.excluded]).size,34);
 assert(selection.archiveMappings.every(r=>r.currentKey!==r.archiveKey&&archive.outcomes.some(o=>o.key===r.archiveKey&&o.outcome==='pass')));
});
test('selected receipt remains HOLD',()=>{const out=b.verifySelected(producer,selection,selected());assert.equal(out.normalGateAuthorized,false);assert.equal(out.selectedCurrentKeys.length,22);});
test('archive missing or duplicate actual methods',()=>{
 assert.throws(()=>b.selectionFromActual(p,producer,{...archive,cases:archive.cases.slice(1)},baseline));
 assert.throws(()=>b.selectionFromActual(p,producer,{...archive,cases:[archive.cases[1],...archive.cases.slice(1)]},baseline));
});
test('wrong actual declaration line, ordinal or source digest',()=>{
 for(const field of ['line','ordinal']){const cases=baseline.cases.map((c,i)=>i===0?{...c,identity:{...c.identity,[field]:999}}:c);assert.throws(()=>b.selectionFromActual(p,producer,archive,{...baseline,cases}));}
 assert.throws(()=>b.selectionFromActual(p,producer,archive,{...baseline,cases:baseline.cases.map((c,i)=>i===0?{...c,entrySha256:archive.cases[0].entrySha256}:c)}));
});
test('archive RED or additional current RED cannot disappear',()=>{
 for(const [a,origin,index] of [[archive,'archive',0],[baseline,'current',0]]){
  const outcomes=a.outcomes.map((o,i)=>i===index?{...o,outcome:'fail'}:o),changed={...a,outcomes,counts:{...a.counts,failed:a.counts.failed+1,passed:a.counts.passed-1}};
  assert.throws(()=>b.selectionFromActual(p,producer,origin==='archive'?changed:archive,origin==='current'?changed:baseline));
 }
});
test('old four-way RED remains actual historical mismatch',()=>{
 const outcomes=baseline.outcomes.map(o=>({...o,outcome:'pass'}));
 assert.throws(()=>b.selectionFromActual(p,producer,archive,{...baseline,outcomes,counts:{...baseline.counts,failed:0,passed:34}}));
});
test('no skip, relabel or raw ledger mismatch',()=>{
 const outcomes=baseline.outcomes.map((o,i)=>i===0?{...o,outcome:'skip'}:o);
 assert.throws(()=>b.selectionFromActual(p,producer,archive,{...baseline,outcomes}));
 assert.throws(()=>b.selectionFromActual(p,producer,archive,{...baseline,rawLogSha256:'0'.repeat(64)}));
 assert.throws(()=>b.selectionFromActual(p,producer,{...archive,outcomes:archive.outcomes.map(o=>({...o,sourceOrigin:'current'}))},baseline));
});
test('selected extra/omitted, wrong order or falsely passed method',()=>{
 const r=selected();
 assert.throws(()=>b.verifySelected(producer,selection,{...r,cases:r.cases.slice(1)}));
 assert.throws(()=>b.verifySelected(producer,selection,{...r,cases:[...r.cases].reverse()}));
 assert.throws(()=>b.verifySelected(producer,selection,{...r,excluded:[]}));
 assert.throws(()=>b.verifySelected(producer,selection,{...r,outcomes:r.outcomes.map((o,i)=>i===0?{...o,outcome:'fail'}:o)}));
});
test('closed post-custody committed tool read has exact flags, environment, paths and terminal handling',()=>{
 const vm=require('node:vm'),source=fs.readFileSync(path.join(__dirname,'panel_styx_context.cjs'),'utf8'),mod={exports:{}},calls=[];
 let response={status:0,signal:null,error:undefined,stdout:Buffer.from('inert exact bytes')};
 // Private in-memory source export for this canary only; production exposes
 // no Git command interface and the stub never launches a child.
 const probe={require:n=>n==='node:child_process'?{spawnSync:(...args)=>{calls.push(args);return response;}}:require(n),__dirname,module:mod,Buffer};
 vm.runInNewContext(source+'\nmodule.exports.inertCommittedToolBytes=committedToolBytes;',probe);
 const read=mod.exports.inertCommittedToolBytes,candidate='a'.repeat(40),rel='scripts/normal_app_gate/panel-context-bridge-source.json',root=path.resolve(__dirname,'../..');
 assert(read(candidate,rel).equals(response.stdout));assert.equal(calls.length,1);
 assert.equal(calls[0][0],'git');
 assert.deepEqual(Array.from(calls[0][1]),['--no-replace-objects','--no-lazy-fetch','-C',root,'show',candidate+':'+rel]);
 assert.deepEqual(JSON.parse(JSON.stringify(calls[0][2])),{env:{PATH:'/usr/bin:/bin',HOME:'/nonexistent',LC_ALL:'C',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',GIT_NO_LAZY_FETCH:'1'},timeout:10000,maxBuffer:2*1024*1024});
 for(const [oid,leaf] of [[candidate,'other'],['HEAD',rel],['f'.repeat(39),rel]])assert.throws(()=>read(oid,leaf));
 assert.equal(calls.length,1);
 for(const wrong of [{status:1},{signal:'SIGTERM'},{error:Error('inert')},{stdout:'inert'}]){
  response={status:0,signal:null,error:undefined,stdout:Buffer.from('inert'),...wrong};
  assert.throws(()=>read(candidate,rel));
 }
});
// No committed qualified producer in this exact foundation, and no genuine
// immutable final source custody. A real phase cannot start.
(async()=>{await assert.rejects(b.executePhase('archive-original31','/nonqualified/source-custody.json'));tests++;console.log('PASS inert actual-phase fail closed');console.log(`INERT SOURCE ONLY ${tests}/${tests}; no runtime or release credit`);})().catch(err=>{console.error(err.message);process.exitCode=1;});
