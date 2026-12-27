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


test('only exact configured and comparison Afterrun fixture stages are classified',()=>{
 for(const stage of ['afterrun-configured','afterrun-compare'])assert.equal(receipt(stage,{name:'TimeoutError',message:'raw-secret'},'body').stage,stage);
 for(const stage of ['afterrun-private','afterrun-compare?id=raw-secret','afterrun-effect','afterrun-'])assert.equal(receipt(stage,{name:'Error'},'body').stage,'unknown');
});

test('M5 trace timeout uses only finite observed stage/body classifications and never accepts a missing live effect',()=>{
 const {m5TraceSubstep,receipt,M5_TRACE_SUBSTEPS}=require('./direct_fixture_failure_receipt.cjs');
 const dom={current:true,noteSeen:false,notePresent:false,noteVisible:false,historical:false,unconfirmed:false,pending:false};
 const baseline={denied:false,ownerProof:true,wires:3,replies:3,moduleRequested:true,moduleTerminal:true,dom};
 const cases=[['denied',{denied:true}],['owner-proof',{ownerProof:false}],['wire-missing',{wires:2,replies:2}],['reply-missing',{replies:2}],
  ['module-missing',{moduleRequested:false,moduleTerminal:false}],['module-pending',{moduleTerminal:false}],['probe-unavailable',{dom:null}],
  ['surface-retired',{dom:{...dom,current:false}}],['effect-retired',{dom:{...dom,noteSeen:true}}],['effect-present',{dom:{...dom,noteSeen:true,notePresent:true,noteVisible:true}}],
  ['historical-only',{dom:{...dom,historical:true}}],['unconfirmed',{dom:{...dom,unconfirmed:true}}],['pending',{dom:{...dom,pending:true}}],['other',{}]];
 const newCases=[['probe-input',{wires:4,probe:'sampled'}],['probe-setup',{dom:null,probe:'setup'}],['probe-evaluation',{dom:null,probe:'evaluation'}],
  ['probe-timeout',{dom:null,probe:'timeout'}],['probe-shape',{dom:null,probe:'sampled'}],['probe-capture',{dom:null,probe:'capture'}],['probe-classifier',{dom:null,probe:'classifier'}]];
 cases.push(...newCases);assert.equal(M5_TRACE_SUBSTEPS.size,cases.length);
 for(const [name,change] of cases){const substep=m5TraceSubstep({...baseline,...change});assert.equal(substep,'m5-trace-'+name);
  const failed=receipt('m5-trace',{name:'TimeoutError'},'body',{substep});assert.equal(failed.substep,substep);assert.equal(failed.category,'TIMEOUT');
  assert.equal(receipt('stock-main-selection',{name:'TimeoutError'},'body',{substep}).substep,null);
  assert.equal(receipt('m5-trace',{name:'Error'},'cleanup',{substep}).substep,null);
 }
 assert.equal(m5TraceSubstep({...baseline,dom:{...dom,noteSeen:true,notePresent:true}}),'m5-trace-effect-present','hidden note is not proof of retirement');
 for(const change of [{wires:4},{replies:4},{wires:2},{denied:'secret'},{ownerProof:1},{moduleRequested:false},{dom:{...dom,private:'raw payload'}},{dom:{...dom,historical:'actual row'}}])
  assert.equal(m5TraceSubstep({...baseline,...change}),'m5-trace-probe-unavailable');
 for(const [name,change] of cases.slice(0,6))for(const probe of ['setup','evaluation','timeout','capture','shape','classifier'])
  assert.equal(m5TraceSubstep({...baseline,...change,dom:null,probe}),'m5-trace-'+name);
 assert.equal(m5TraceSubstep({...baseline,probe:'private/secret'}),'m5-trace-probe-shape');
 assert.equal(m5TraceSubstep({...baseline,probe:'sampled',dom:{...dom,noteVisible:true,notePresent:false}}),'m5-trace-probe-shape');
});


test('exact M5 gesture observer remembers same-turn note insertion/removal without exporting text or changing trusted click',async()=>{
 const fs=require('node:fs');const source=fs.readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8');
 const first='gesture=await target.evaluateHandle(',a=source.indexOf(first,source.indexOf('async function deliberate(target,phase)'))+first.length,
  b=source.indexOf(',{anchor:data.anchor,rule:ids.rule,trace:',a);assert(a>=first.length&&b>a);
 const doc={},location={hash:'#ps-native-brain'},history={state:{psNativeSensor:{anchor:'fixture'}}};let observed=null,disconnected=false,records=[],notes=[],text='Regelspur wird gelesen …',listener;
 const marker='[data-brain-current-stock-effect][role="status"]';
 const region={hidden:false,getAttribute:()=> 'Direkt gelesene Regelspur',querySelector(q){return q==='h3'?{textContent:'Direct Effect'}:{textContent:text};},querySelectorAll(q){assert.equal(q,marker);return notes;}};
 const slot={closest:()=>region},el={ownerDocument:doc,isConnected:true,parentElement:slot,disabled:false,closest:()=>region,getClientRects:()=>[{}],addEventListener(k,fn){assert.equal(k,'click');listener=fn;},removeEventListener(k,fn){assert.equal(fn,listener);listener=null;}};
 class Observer{constructor(fn){this.fn=fn;}observe(root,options){assert.equal(root,region);assert.deepEqual(options,{childList:true,subtree:true});observed=this;}takeRecords(){const result=records;records=[];return result;}disconnect(){disconnected=true;}}
 let timer=null;
 const arm=(fn,ms)=>{assert.equal(ms,4000);assert.equal(timer,null);timer=fn;return fn;};
 const clear=fn=>{assert.equal(fn,timer);timer=null;};
 const gesture=new Function('document','location','history','MutationObserver','setTimeout','clearTimeout','return '+source.slice(a,b))(doc,location,history,Observer,arm,clear);
 const g=gesture(el,{anchor:'fixture',rule:'fixture-rule',trace:true,telemetry:true});assert(observed);assert(g.current());
 listener({isTrusted:true,currentTarget:el,composedPath:()=>[el]});assert.equal(g.hits,1);assert.equal(g.valid,true);
 assert.equal(g.traceSnapshot().pending,true);
 const note={nodeType:1,isConnected:false,querySelector:()=>null,matches:q=>q===marker,getClientRects:()=>[]};
 records.push({addedNodes:[note],removedNodes:[note]});text='Historische Regelspur: erreichte Schritte, keine bestätigte Gerätewirkung.';
 assert.deepEqual(g.traceSnapshot(),{current:true,noteSeen:true,notePresent:false,noteVisible:false,historical:true,unconfirmed:false,pending:false});
 const sample=g.captureTraceSample();assert.equal(typeof timer,'function');timer();
 assert.deepEqual(await sample,{probe:'sampled',dom:{current:true,noteSeen:true,notePresent:false,noteVisible:false,historical:true,unconfirmed:false,pending:false}});assert.equal(timer,null);
 const cancel=g.captureTraceSample();assert.equal(typeof timer,'function');
 note.isConnected=true;notes=[note];text='arbitrary private text';
 assert.deepEqual(g.traceSnapshot(),{current:true,noteSeen:true,notePresent:true,noteVisible:false,historical:false,unconfirmed:false,pending:false});
 location.hash='#other';assert.equal(g.traceSnapshot().current,false);assert.equal(g.valid,true);g.stop();assert(disconnected);assert.equal(listener,null);assert.equal(timer,null);assert.deepEqual(await cancel,{probe:'shape',dom:null});
 observed=null;location.hash='#ps-native-brain';const neutral=gesture(el,{anchor:'fixture',rule:'fixture-rule',trace:true,telemetry:false});
 assert.equal(observed,null);assert.equal(neutral.traceSnapshot(),null);assert.deepEqual(await neutral.captureTraceSample(),{probe:'setup',dom:null});neutral.stop();
 const fault=gesture(el,{anchor:'fixture',rule:'fixture-rule',trace:true,telemetry:true});
 observed.takeRecords=()=>{throw Error('arbitrary private error');};
 const failed=fault.captureTraceSample();timer();
 assert.deepEqual(await failed,{probe:'capture',dom:null});assert.equal(timer,null);fault.stop();
 // The only actual positive note gate remains the original locator wait;
 // the pre-armed diagnostic sample cannot replace or extend it.
 assert(source.includes("try{await note.waitFor({timeout:5000});}"));
 assert(!source.includes('bounded(gesture.evaluate(g=>g.traceSnapshot()),500)'));
 assert(source.indexOf('gesture.evaluate(g=>g.captureTraceSample())')<source.indexOf('try{await note.waitFor({timeout:5000});}'));
});

test('actual current rule/scene stages remain finite and the selection-only Mini substep is retired before later actions',()=>{
 const source=require('node:fs').readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8');
 assert(source.includes("stage='stock-main-'+key;await operate(link)"));
 for(const stage of ['stock-main-rules','stock-main-scenes']){
  const row=receipt(stage,{name:'TimeoutError',message:'raw-secret'},'body');
  assert.equal(row.stage,stage);assert.equal(row.miniSubstep,null);assert(!JSON.stringify(row).includes('raw-secret'));
 }
 assert.equal(receipt('stock-main-rules?private=secret',{name:'Error'},'body').stage,'unknown');
 const custody="await check();await checkSummary();\n   recordMiniSubstep(null); // temperature-selection evidence belongs to the previous stage\n   if(roleRevocation){";
 assert(source.includes(custody)&&source.split(custody).length===2);
 const start=source.indexOf(custody),role=source.indexOf('   if(roleRevocation){',start),m5=source.indexOf('   if(m5){',role),afterrun=source.indexOf('   if(afterrunMode){',m5),media=source.indexOf('   if(dailyMedia){',afterrun);
 assert(start>=0&&role>start&&m5>role&&afterrun>m5&&media>afterrun);
 assert.equal(source.indexOf('recordMiniSubstep(null)',start),source.lastIndexOf('recordMiniSubstep(null)'));
});

test('finite first actual stock rule/scene Original denial does not reflect foreign values or retire other proof stages',()=>{
 const {editorOriginalFrameKind,editorOriginalDenialSubstep,EDITOR_ORIGINAL_SUBSTEPS,receipt}=require('./direct_fixture_failure_receipt.cjs');
 const examples=[['config/entity_registry/get',true,true,true,'registry-repeat-id'],['config/entity_registry/get',true,true,false,'registry-repeat'],['config/entity_registry/get',true,false,false,'registry-selected'],['config/entity_registry/get',false,true,true,'registry-other'],['auth/current_user',false,false,false,'actor'],['history/stream',false,false,false,'history'],['recorder/info',false,false,false,'recorder'],['automation/config',false,false,false,'trace'],['search/related',false,false,false,'related'],['unsubscribe_events',false,false,false,'subscription'],['call_service',false,false,false,'service'],['ping',false,false,false,'ping'],['private/raw?secret=123',true,true,true,'other']];
 const got=new Set();for(const [command,exactRegistry,priorOriginal,duplicate,kind] of examples){
  assert.equal(editorOriginalFrameKind({command,exactRegistry,priorOriginal,duplicate}),kind);
  got.add(editorOriginalDenialSubstep('frame',kind,null));
 }
 for(const [first,frame,http,kind] of [['result',null,null,'result'],['owner',null,null,'owner'],['socket',null,null,'socket'],['actor response',null,null,'actor-response'],['actor failed',null,null,'actor-failed'],['upstream',null,'asset','asset'],['origin',null,'other','http'],['private/raw?secret=123',null,null,'other']])got.add(editorOriginalDenialSubstep(first,frame,http));
 assert.deepEqual(got,EDITOR_ORIGINAL_SUBSTEPS);
 for(const substep of got){
  const raw={name:'AssertionError',message:'raw-secret'};
  const r=receipt('stock-main-editor-original',raw,'body',{substep});assert.equal(r.substep,substep);assert(!JSON.stringify(r).includes('raw-secret'));
  for(const [stage,phase] of [['stock-main-editor-original','cleanup'],['stock-main-editor-original','outer'],['stock-main-editor-open','body'],['m5-trace','body']])assert.equal(receipt(stage,raw,phase,{substep}).substep,null);
 }
 assert.equal(editorOriginalDenialSubstep('frame','private/raw?secret=123',null),'editor-original-frame-other');
 assert.equal(editorOriginalFrameKind({command:'config/entity_registry/get',exactRegistry:1,priorOriginal:1,duplicate:1}),'registry-other');
});
test('Original finite witness captures only first rejected frame and rethrows exact existing check; no grant expansion',async()=>{
 const fs=require('node:fs');const source=fs.readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8');
 const helper=require('./direct_fixture_failure_receipt.cjs');
 const start=source.indexOf("     if(failureTelemetry&&editorCase&&stage==='stock-main-editor-original'&&!denied.length&&editorOriginalFirstFrameKind===null){");
 const end=source.indexOf('     noteFrame(r,result!==undefined,duplicate);',start);assert(start>=0&&end>start);
 const cap=new Function('failureTelemetry','editorCase','stage','denied','editorOriginalFirstFrameKind','r','raw','editorSelectedRead','editorWire','duplicate','require',source.slice(start,end)+';return editorOriginalFirstFrameKind;');
 const selected={entity:'fixture'},row={type:'config/entity_registry/get'},wire=new Map([[1,{phase:'original'}]]),read=()=>true;
 const args=[true,selected,'stock-main-editor-original',[],null,row,'private',read,wire,false,()=>helper];
 assert.equal(cap(...args),'registry-repeat');assert.equal(cap(...args.map((v,i)=>i===3?['owner']:v)),null);
 assert.equal(cap(...args.map((v,i)=>i===2?'stock-main-editor-open':v)),null);
 assert.equal(cap(...args.map((v,i)=>i===0?false:v)),null);
 assert.equal(cap(...args.map((v,i)=>i===4?'other':v)),'other');
 assert(source.includes("denied.push('frame');return;"));assert(source.includes('assert.deepEqual(denied,[])'));
 const a=source.indexOf('    try{await check();}catch(error){',source.indexOf('const exerciseEditorOriginal='));
 const b=source.indexOf('    const menuLabel=',a);assert(a>=0&&b>a);
 const f=new Function('check','failureTelemetry','stage','denied','editorOriginalFirstFrameKind','firstHTTP','require','report',`let brainSubstep=null;return (async()=>{try{${source.slice(a,b)}}finally{report(brainSubstep);}})();`);
 const err=Error('raw-secret');let val;
 await assert.rejects(f(async()=>{throw err;},true,'stock-main-editor-original',['frame'],'registry-repeat',null,()=>helper,v=>val=v),v=>v===err);assert.equal(val,'editor-original-frame-registry-repeat');
 await assert.rejects(f(async()=>{throw err;},true,'stock-main-editor-original',[],null,null,()=>helper,v=>val=v),v=>v===err);assert.equal(val,null);
 await f(async()=>{},true,'stock-main-editor-original',[],null,null,()=>helper,v=>val=v);assert.equal(val,null);
});


test('closed actual stock media and role phases remain finite without changing previous denial or actor boundaries',()=>{
 const source=require('node:fs').readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8');
 const stages=['stock-main-role-revoke','stock-media-zone','stock-main-media-action','stock-main-media-original','stock-main-media-return'];
 assert(source.includes("rolePhase='stock-main-role-revoke'"));
 assert(source.includes('stage=rolePhase;proofNumber++'));
 for(const stage of stages){
  if(stage!==stages[0])assert(source.includes("stage='"+stage+"'"));
  const row=receipt(stage,{name:'TimeoutError',message:'raw-secret'},'body');assert.equal(row.stage,stage);assert(!JSON.stringify(row).includes('raw-secret'));
 }
 for(const stage of ['stock-main-role-private','stock-main-media-action?id=raw-secret','stock-main-media-write','stock-media-zone-other'])assert.equal(receipt(stage,{name:'Error'},'body').stage,'unknown');
});
