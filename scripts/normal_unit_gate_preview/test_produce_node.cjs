'use strict';
// Standalone inert actual Node runner canary only; NOT a node --test child.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const p=require('./produce_node.cjs');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'ps-node-producer-inert-'));
const archiveRoot=fs.mkdtempSync(path.join(os.tmpdir(),'ps-node-producer-archive-inert-'));
const entry='scripts/probe.test.cjs',second='scripts/probe_two.test.cjs';
async function main(){
 const directory=process.argv[2];assert(typeof directory==='string'&&path.isAbsolute(directory)&&fs.realpathSync(directory)===directory&&fs.statSync(directory).isDirectory());
 const save=(name,r)=>{const {eventLog,...data}=r;fs.writeFileSync(path.join(directory,name+'.json'),p.canonical({...data,interpreter:process.version})+'\n',{flag:'wx'});fs.writeFileSync(path.join(directory,name+'.events.log'),eventLog,{flag:'wx'});};
 fs.mkdirSync(path.join(root,'scripts'));
 const source="const {test,describe,it}=require('node:test');const assert=require('node:assert/strict');\n"+
  "test('parent [α]',async t=>{for(let i=0;i<2;i++)await t.test('same child',()=>{});await t.test('nested',async t=>{await t.test('nested leaf',()=>{})})});\n"+
  "test('skip',{skip:true},()=>{});test('todo-fail',{todo:true},()=>{throw Error('synthetic')});test('todo-pass',{todo:true},()=>{});test('fail',()=>assert.equal(1,2));\n"+
  "describe('suite',()=>it('leaf',()=>{}));for(let i=0;i<2;i++)test('same root',()=>{});\n";
 const two="const {test}=require('node:test');test('same root',()=>{});\n";
 fs.writeFileSync(path.join(root,entry),source);fs.writeFileSync(path.join(root,second),two);
 const pins={[entry]:sha(source),[second]:sha(two)},scope=new p.SourceScope(root,pins,'current');
 assert.equal(p.canonical("x\u007fä😀"),'"x\\u007f\\u00e4\\ud83d\\ude00"');
 const baseline=await p.executeEntry(scope,entry,{origin:'current'});
 assert(baseline.complete&&!baseline.normalGateAuthorized);assert.equal(baseline.unattributedEvents,0);
 const statuses=Object.fromEntries(['pass','fail','skip','expected-failure','unexpected-success'].map(k=>[k,baseline.outcomes.filter(o=>o.outcome===k).length]));
 assert.deepEqual(statuses,{pass:8,fail:1,skip:1,'expected-failure':1,'unexpected-success':1});
 assert.equal(baseline.cases.length,12);assert.equal(new Set(baseline.cases.map(p.keyFor)).size,12);
 const repeated=baseline.cases.filter(c=>c.identity.names.at(-1)==='same child');
 assert.equal(repeated.length,2);assert.deepEqual(repeated.map(c=>c.identity.ordinal),[1,2]);
 assert.deepEqual(repeated[0].identity.names,['parent [α]','same child']);assert.equal(repeated[0].identity.line,repeated[1].identity.line);assert.equal(repeated[0].identity.column,repeated[1].identity.column);
 const rootRepeated=baseline.cases.filter(c=>c.identity.names[0]==='same root');
 assert.deepEqual(rootRepeated.map(c=>c.identity.ordinal),[1,2]);
 assert.deepEqual(baseline.cases.find(c=>c.identity.names.at(-1)==='nested leaf').identity.names,['parent [α]','nested','nested leaf']);
 assert.deepEqual(baseline.cases.find(c=>c.identity.names.at(-1)==='leaf').identity.names,['suite','leaf']);
 assert.equal(baseline.rawLogSha256,sha(baseline.eventLog));
 const parent=baseline.cases.filter(c=>c.identity.names[0]==='parent [α]').map(p.keyFor),all=baseline.cases.map(p.keyFor);
 const other=all.filter(k=>!parent.includes(k)),held=[other[0]],excluded=other.slice(1);
 const selected=await p.executeEntry(scope,entry,{origin:'current',expected:baseline.cases,assigned:parent,excluded,heldExcluded:held});
 assert.deepEqual(selected.outcomes.map(o=>o.key),parent);assert(selected.outcomes.every(o=>o.outcome==='pass'));
 assert.deepEqual(selected.excluded,excluded);assert.deepEqual(selected.heldExcluded,held);assert.equal(selected.cases.length,5);
 assert.equal(selected.rawLogSha256,sha(selected.eventLog));
 const rkeys=rootRepeated.map(p.keyFor),otherRoot=all.filter(k=>!rkeys.includes(k));
 await assert.rejects(p.executeEntry(scope,entry,{origin:'archive',expected:baseline.cases,assigned:rkeys,excluded:otherRoot}),/HOLD_RECEIPT_INTEGRITY/);
 fs.mkdirSync(path.join(archiveRoot,'scripts'));fs.writeFileSync(path.join(archiveRoot,entry),source);fs.writeFileSync(path.join(archiveRoot,second),two);
 const archiveScope=new p.SourceScope(archiveRoot,pins,'archive');
 const duplicateBoth=await p.executeEntry(archiveScope,entry,{origin:'archive',expected:baseline.cases,assigned:rkeys,excluded:otherRoot});
 assert.deepEqual(duplicateBoth.outcomes.map(o=>o.key),rkeys);assert(duplicateBoth.outcomes.every(o=>o.sourceOrigin==='archive'&&o.outcome==='pass'));
 // An arbitrary nested selector or a single same-name root occurrence must
 // HOLD before executing; no reliance on regex to identify such a method.
 for(const just of [[parent[1]],[rkeys[0]]]){
  const omitted=all.filter(k=>!just.includes(k));
  assert.throws(()=>p.planSelection(entry,baseline.cases,just,omitted,[]),/HOLD_RECEIPT_INTEGRITY/);
 }
 assert.throws(()=>p.planSelection(entry,baseline.cases,parent,excluded,[]),/HOLD_RECEIPT_INTEGRITY/);
 const foreign=await p.executeEntry(scope,second,{origin:'current'});
 assert.equal(foreign.cases.length,1);assert(!all.includes(p.keyFor(foreign.cases[0])));
 // Directly reject deceptive wrapper-only events and colliding in-run IDs.
 const bad=new p.EntryEvents(scope,entry);const file=scope.verify(entry);
 const wrapper={name:file,file,nesting:0,parentId:0,testId:1,type:'test',line:1,column:1};
 bad.accept({type:'test:enqueue',data:wrapper});
 assert.throws(()=>bad.accept({type:'test:pass',data:wrapper}),/HOLD_RECEIPT_INTEGRITY/);
 const collision=new p.EntryEvents(scope,entry),child={...wrapper,entryFile:file,name:'child'};
 collision.accept({type:'test:enqueue',data:child});
 assert.throws(()=>collision.accept({type:'test:enqueue',data:child}),/HOLD_RECEIPT_INTEGRITY/);
 assert.throws(()=>new p.EntryEvents(scope,entry).accept({type:'test:enqueue',data:{...child,entryFile:scope.verify(second)}}),/HOLD_RECEIPT_INTEGRITY/);
 assert.throws(()=>new p.EntryEvents(scope,entry).finish('current'),/HOLD_RECEIPT_INTEGRITY/);
 // Actual same-entry event stream, not fabricated lifecycle events. The
 // exported low-level finish method must not re-label current as archive.
 const actualLedger=new p.EntryEvents(scope,second),oldCwd=process.cwd();
 try{
  process.chdir(root);
  for await(const e of require('node:test').run({files:[scope.verify(second)],concurrency:1,isolation:'process',execArgv:[]}))actualLedger.accept(e);
 }finally{process.chdir(oldCwd);}
 assert.throws(()=>actualLedger.finish('archive'),/HOLD_RECEIPT_INTEGRITY/);
 const sourceBound=actualLedger.finish('current');assert(sourceBound.complete&&sourceBound.outcomes.length===1&&sourceBound.outcomes[0].sourceOrigin==='current');

 save('node-baseline',baseline);save('node-selected',selected);save('node-duplicate',duplicateBoth);save('node-second-entry',foreign);
 console.log(JSON.stringify({status:'INERT_NODE_PROTOTYPE_PASS_NOT_NORMAL_GATE',node:process.version,baselineCases:baseline.cases.length,
   selectedCases:selected.cases.length,duplicateCases:duplicateBoth.cases.length,foreignCases:foreign.cases.length,statuses,
   baselineRawSHA:baseline.rawLogSha256,selectedRawSHA:selected.rawLogSha256,duplicateRawSHA:duplicateBoth.rawLogSha256,
   lowerLevelOriginMismatchDenied:true,normalGateAuthorized:false}));
}
main().catch(e=>{console.error(e.name,e.message=== 'HOLD_RECEIPT_INTEGRITY'?'HOLD_RECEIPT_INTEGRITY':'INERT_CANARY_FAIL',String(e.stack??'').split('\n').filter(l=>l.includes('produce_node.cjs:')).map(l=>l.match(/(?:test_)?produce_node[.]cjs:\d+:\d+/)?.[0]).filter(Boolean).join(','));process.exitCode=1;})
 .finally(()=>{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(archiveRoot,{recursive:true,force:true});});
