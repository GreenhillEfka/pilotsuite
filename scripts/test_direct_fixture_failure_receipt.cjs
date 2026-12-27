'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {receipt,knownLocation}=require('./direct_fixture_failure_receipt.cjs');
const file=path.join(__dirname,'app_direct_brain_fixture_helpers.cjs');
test('plain Error and exact known source location retained without messages, IDs or raw stack',()=>{
 const err={name:'Error',message:'fixture exited',stack:`Error: fake-secret\n    at fn (${file}:1:1)\n    at /private/token:4:2`};
 const r=receipt('setup',err,'body',{substep:'member-visible',httpReason:'asset'});assert.deepEqual(r,{version:1,stage:'setup',phase:'body',error:'Error',category:'CHILD_EXIT',location:{file:'BRAIN',line:1,column:1},substep:'member-visible',frameReason:null,poseReason:null,httpReason:'asset',miniSubstep:null,miniDenial:null});assert(!JSON.stringify(r).includes('secret'));assert(!JSON.stringify(r).includes('/private'));
});
test('untrusted messages/stack/stage/context values cannot be copied',()=>{
 const err={name:'TOKEN-secret',message:'https://private',stack:`Error: at ${file}:1:1\n    at fn (/private/token:1:1)\n    at fn (${file}:99999:1)`};
 assert.deepEqual(receipt('private-secret',err,'weird',{substep:'token',frameReason:'private',poseReason:'X',httpReason:'url'}),{version:1,stage:'unknown',phase:'outer',error:'OtherError',category:'PROGRAM_ERROR',location:null,substep:null,frameReason:null,poseReason:null,httpReason:null,miniSubstep:null,miniDenial:null});
 assert.equal(knownLocation('Error: fake\n    at fn (/tmp/other/app_direct_brain_fixture_helpers.cjs:1:1)'),null);
});
test('finite actual known stage/class/substep and cleanup categories',()=>{
 for(const [stage,name,category] of [['journey-brain','AssertionError','ASSERTION'],['stock-main-current-mini','TimeoutError','TIMEOUT'],['stock-main-brain-zone-a','Error','PROGRAM_ERROR'],['stock-main-vacuum-core-receive','Error','PROGRAM_ERROR']]){const r=receipt(stage,{name,message:'unknown'},'body',{frameReason:'frame-retired',poseReason:'pose-basis'});assert.equal(r.stage,stage);assert.equal(r.category,category);assert.equal(r.frameReason,'frame-retired');}
 assert.equal(receipt('stock-main-cleanup',{name:'Error',message:'Close deadline'},'cleanup').category,'CLEANUP_TIMEOUT');
});

test('current Mini finite denial telemetry includes exact slot count bound, no paths or arbitrary values',()=>{const good={kind:'slots-module',reason:'count',phase:'mini',count:1,limit:1};const value=receipt('stock-main-current-mini',{name:'TimeoutError'},'body',{miniSubstep:'mini-canvas-visible',miniDenial:good});assert.equal(value.miniSubstep,'mini-canvas-visible');assert.deepEqual(value.miniDenial,good);for(const wrong of [{...good,kind:'/raw/path'}, {...good,reason:'unknown'}, {...good,limit:0}, {...good,count:1001}, {...good,phase:'private'}, {...good,path:'/secret'}])assert.equal(receipt('stock-main-current-mini',{name:'Error'},'body',{miniSubstep:'private',miniDenial:wrong}).miniDenial,null);});

test('selected temperature history module denial is finite and never a Mini count widening',()=>{
 const good={kind:'sensor-history-module',reason:'count',phase:'selection',count:1,limit:1};
 for(const miniSubstep of ['selection-light-open','selection-temperature-open','selection-temperature-invite','selection-temperature-audit']){
  const r=receipt('stock-main-selection',{name:'AssertionError'},'body',{miniSubstep,miniDenial:good});
  assert.equal(r.miniSubstep,miniSubstep);assert.deepEqual(r.miniDenial,good);
 }
 for(const wrong of [{...good,kind:'slots-module'},{...good,phase:'mini'},{...good,limit:2},{...good,count:2},{...good,reason:'raw'}]){
  assert.equal(receipt('stock-main-selection',{name:'Error'},'body',{miniDenial:wrong}).miniDenial,null);
 }
 assert.equal(receipt('stock-main-selection',{name:'Error'},'body',{miniSubstep:'private-path'}).miniSubstep,null);
});

// Only the five real explicit configured B-rule fixture stages, no arbitrary route.
test('finite configured Zone B condition fixture receipt stages',()=>{
 const stages=['journey-condition-list','journey-condition-read','journey-condition-original','journey-condition-close','journey-condition-back-zone'];
 for(const stage of stages)assert.equal(receipt(stage,{name:'TimeoutError',message:'raw-secret'},'body').stage,stage);
 for(const stage of ['journey-condition-private','journey-condition-read?id=secret','journey-condition-effect','journey-condition-'])assert.equal(receipt(stage,{name:'Error'},'body').stage,'unknown');
});


test('M5 trace timeout uses only finite observed stage/body classifications and never accepts a missing live effect',()=>{
 const {m5TraceSubstep,receipt,M5_TRACE_SUBSTEPS}=require('./direct_fixture_failure_receipt.cjs');
 const dom={current:true,noteSeen:false,notePresent:false,noteVisible:false,historical:false,unconfirmed:false,pending:false};
 const baseline={denied:false,ownerProof:true,wires:3,replies:3,moduleRequested:true,moduleTerminal:true,dom};
 const cases=[['denied',{denied:true}],['owner-proof',{ownerProof:false}],['wire-missing',{wires:2,replies:2}],['reply-missing',{replies:2}],
  ['module-missing',{moduleRequested:false,moduleTerminal:false}],['module-pending',{moduleTerminal:false}],['probe-unavailable',{dom:null}],
  ['surface-retired',{dom:{...dom,current:false}}],['effect-retired',{dom:{...dom,noteSeen:true}}],['effect-present',{dom:{...dom,noteSeen:true,notePresent:true,noteVisible:true}}],
  ['historical-only',{dom:{...dom,historical:true}}],['unconfirmed',{dom:{...dom,unconfirmed:true}}],['pending',{dom:{...dom,pending:true}}],['other',{}]];
 assert.equal(M5_TRACE_SUBSTEPS.size,cases.length);
 for(const [name,change] of cases){const substep=m5TraceSubstep({...baseline,...change});assert.equal(substep,'m5-trace-'+name);
  const failed=receipt('m5-trace',{name:'TimeoutError'},'body',{substep});assert.equal(failed.substep,substep);assert.equal(failed.category,'TIMEOUT');
  assert.equal(receipt('stock-main-selection',{name:'TimeoutError'},'body',{substep}).substep,null);
  assert.equal(receipt('m5-trace',{name:'Error'},'cleanup',{substep}).substep,null);
 }
 assert.equal(m5TraceSubstep({...baseline,dom:{...dom,noteSeen:true,notePresent:true}}),'m5-trace-effect-present','hidden note is not proof of retirement');
 for(const change of [{wires:4},{replies:4},{wires:2},{denied:'secret'},{ownerProof:1},{moduleRequested:false},{dom:{...dom,private:'raw payload'}},{dom:{...dom,historical:'actual row'}}])
  assert.equal(m5TraceSubstep({...baseline,...change}),'m5-trace-probe-unavailable');
});


test('exact M5 gesture observer remembers same-turn note insertion/removal without exporting text or changing trusted click',()=>{
 const fs=require('node:fs');const source=fs.readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8');
 const first='gesture=await target.evaluateHandle(',a=source.indexOf(first,source.indexOf('async function deliberate(target,phase)'))+first.length,
  b=source.indexOf(',{anchor:data.anchor,rule:ids.rule,trace:',a);assert(a>=first.length&&b>a);
 const doc={},location={hash:'#ps-native-brain'},history={state:{psNativeSensor:{anchor:'fixture'}}};let observed=null,disconnected=false,records=[],notes=[],text='Regelspur wird gelesen …',listener;
 const marker='[data-brain-current-stock-effect][role="status"]';
 const region={hidden:false,getAttribute:()=> 'Direkt gelesene Regelspur',querySelector(q){return q==='h3'?{textContent:'Direct Effect'}:{textContent:text};},querySelectorAll(q){assert.equal(q,marker);return notes;}};
 const slot={closest:()=>region},el={ownerDocument:doc,isConnected:true,parentElement:slot,disabled:false,closest:()=>region,getClientRects:()=>[{}],addEventListener(k,fn){assert.equal(k,'click');listener=fn;},removeEventListener(k,fn){assert.equal(fn,listener);listener=null;}};
 class Observer{constructor(fn){this.fn=fn;}observe(root,options){assert.equal(root,region);assert.deepEqual(options,{childList:true,subtree:true});observed=this;}takeRecords(){const result=records;records=[];return result;}disconnect(){disconnected=true;}}
 const gesture=new Function('document','location','history','MutationObserver','return '+source.slice(a,b))(doc,location,history,Observer);
 const g=gesture(el,{anchor:'fixture',rule:'fixture-rule',trace:true,telemetry:true});assert(observed);assert(g.current());
 listener({isTrusted:true,currentTarget:el,composedPath:()=>[el]});assert.equal(g.hits,1);assert.equal(g.valid,true);
 assert.equal(g.traceSnapshot().pending,true);
 const note={nodeType:1,isConnected:false,querySelector:()=>null,matches:q=>q===marker,getClientRects:()=>[]};
 records.push({addedNodes:[note],removedNodes:[note]});text='Historische Regelspur: erreichte Schritte, keine bestätigte Gerätewirkung.';
 assert.deepEqual(g.traceSnapshot(),{current:true,noteSeen:true,notePresent:false,noteVisible:false,historical:true,unconfirmed:false,pending:false});
 note.isConnected=true;notes=[note];text='arbitrary private text';
 assert.deepEqual(g.traceSnapshot(),{current:true,noteSeen:true,notePresent:true,noteVisible:false,historical:false,unconfirmed:false,pending:false});
 location.hash='#other';assert.equal(g.traceSnapshot().current,false);assert.equal(g.valid,true);g.stop();assert(disconnected);assert.equal(listener,null);
 observed=null;location.hash='#ps-native-brain';const neutral=gesture(el,{anchor:'fixture',rule:'fixture-rule',trace:true,telemetry:false});
 assert.equal(observed,null);assert.equal(neutral.traceSnapshot(),null);neutral.stop();
});

test('actual current rule/scene stages remain finite and the selection-only Mini substep is retired before later actions',()=>{
 const source=require('node:fs').readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8');
 assert(source.includes("stage='stock-main-'+key;await operate(link)"));
 for(const stage of ['stock-main-rules','stock-main-scenes']){
  const row=receipt(stage,{name:'TimeoutError',message:'raw-secret'},'body');
  assert.equal(row.stage,stage);assert.equal(row.miniSubstep,null);assert(!JSON.stringify(row).includes('raw-secret'));
 }
 assert.equal(receipt('stock-main-rules?private=secret',{name:'Error'},'body').stage,'unknown');
 assert(source.includes("await check();await checkSummary();\n   recordMiniSubstep(null); // temperature-selection evidence belongs to the previous stage\n   if(m5){"));
});
