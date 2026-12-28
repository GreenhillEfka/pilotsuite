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

test('observation audit distinguishes actual App and Core child exit without raw data',()=>{
 for(const stage of ['observation-app-audit','observation-core-audit']){const r=receipt(stage,{name:'Error',message:'fixture exited'},'body');assert.equal(r.stage,stage);assert.equal(r.category,'CHILD_EXIT');}
 for(const stage of ['observation-app-audit/private','observation-core-audit?id=private','observation-archive-audit'])assert.equal(receipt(stage,{name:'Error',message:'fixture exited'},'body').stage,'unknown');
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
 cases.push(...newCases);assert.equal(M5_TRACE_SUBSTEPS.size,cases.length+require('./direct_fixture_failure_receipt.cjs').M5_OBSERVER_SUBSTEPS.size);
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


test('exact M5 observer emits bounded finite at-read changes without delayed RPC, raw text, or altered trusted click',()=>{
 const fs=require('node:fs');const source=fs.readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8');
 const first='gesture=await target.evaluateHandle(',a=source.indexOf(first,source.indexOf('async function deliberate(target,phase,ticket=null)'))+first.length,
  b=source.indexOf(',{anchor:data.anchor,rule:ids.rule,trace:',a);assert(a>=first.length&&b>a);
 const ticket='a'.repeat(32),prefix='PSQA_M5_OBSERVER_V3:'+ticket+':',marker='[data-brain-current-stock-effect][role="status"]';
 function fixture({telemetry=true,setupFail=false,recordFail=false,witness=ticket}={}){
  const doc={},location={hash:'#ps-native-brain'},history={state:{psNativeSensor:{anchor:'fixture'}}};let observed=null,disconnected=false,records=[],notes=[],text='Regelspur wird gelesen …',listener,events=[];
  const region={hidden:false,getAttribute:()=> 'Direkt gelesene Regelspur',querySelector(q){return q==='h3'?{textContent:'Direct Effect'}:{textContent:text};},querySelectorAll(q){assert.equal(q,marker);return notes;}};
  const slot={closest:()=>region},el={ownerDocument:doc,isConnected:true,parentElement:slot,disabled:false,closest:()=>region,getClientRects:()=>[{}],addEventListener(k,fn){assert.equal(k,'click');listener=fn;},removeEventListener(k,fn){assert.equal(fn,listener);listener=null;}};
  class Observer{constructor(fn){if(setupFail)throw Error('private setup fault');this.fn=fn;}observe(root,options){assert.equal(root,region);assert.deepEqual(options,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','role','aria-label','data-brain-current-stock-effect']});observed=this;}takeRecords(){if(recordFail)throw Error('private capture fault');const result=records;records=[];return result;}disconnect(){disconnected=true;}}
  const gesture=new Function('document','location','history','MutationObserver','console','return '+source.slice(a,b))(doc,location,history,Observer,{log(v){events.push(v);}});
  const g=gesture(el,{anchor:'fixture',rule:'fixture-rule',trace:true,telemetry,ticket:witness});
  const note={nodeType:1,isConnected:false,querySelector:()=>null,matches:q=>q===marker,getClientRects:()=>[]};
  const click=(trusted=true)=>listener({isTrusted:trusted,currentTarget:el,composedPath:()=>[el]});
  const change=({status=text,present=notes,mutations=[{addedNodes:[],removedNodes:[]}]}={})=>{text=status;notes=present;observed?.fn(mutations);};
  return {g,el,note,location,click,change,events,get observed(){return observed;},get disconnected(){return disconnected;},get listener(){return listener;},pre:()=>records.push({addedNodes:[note],removedNodes:[note]})};
 }
 const label=(n,kind)=>prefix+n+':m5-trace-observer-'+kind;
 const h=fixture();assert(h.observed&&h.g.current());h.pre();assert.deepEqual(h.events,[]);
 h.click();assert.equal(h.g.hits,1);assert.equal(h.g.valid,true);assert.deepEqual(h.events,[label(1,'capture-only')]); // pre-click note discarded; no post-click status inferred
 h.change({status:'Historische Regelspur: erreichte Schritte, keine bestätigte Gerätewirkung.',mutations:[{addedNodes:[h.note],removedNodes:[h.note]}]});
 assert.deepEqual(h.events,[label(1,'capture-only'),label(2,'effect-retired')]);
 h.note.isConnected=true;h.change({status:'arbitrary private text',present:[h.note]});assert.equal(h.events.at(-1),label(3,'effect-present'));
 h.change({status:'more private data'});assert.equal(h.events.length,3); // no duplicate label or raw text
 h.location.hash='#other';h.change({present:[]});assert.equal(h.events.at(-1),label(4,'effect-retired'));assert.equal(h.g.valid,true);
 h.g.stop();assert(h.disconnected);assert.equal(h.listener,null);h.change({present:[h.note]});assert.equal(h.events.length,4);

 const q=fixture();q.click();for(const [i,status,kind] of [[2,'Regelspur wird gelesen …','pending'],[3,'Historische Regelspur: erreichte Schritte, keine bestätigte Gerätewirkung.','historical-only'],[4,'Regelspur nicht bestätigt.','unconfirmed'],[5,'arbitrary private text','other']]){
  q.change({status});assert.equal(q.events.at(-1),label(i,kind));
 }
 q.location.hash='#other';q.change();assert.equal(q.events.at(-1),label(6,'surface-retired'));q.g.stop();
 const silent=fixture({telemetry:false});assert.equal(silent.observed,null);silent.click();assert.deepEqual(silent.events,[]);silent.g.stop();
 const foreign=fixture({witness:'raw household id'});assert.equal(foreign.observed,null);foreign.click();assert.deepEqual(foreign.events,[]);foreign.g.stop();
 const denied=fixture();denied.click(false);denied.change({status:'Regelspur nicht bestätigt.'});assert.deepEqual(denied.events,[]);denied.click();assert.equal(denied.g.hits,2);assert.deepEqual(denied.events,[]);denied.g.stop();
 const setup=fixture({setupFail:true});setup.click();assert.deepEqual(setup.events,[label(1,'setup-failed')]);setup.g.stop();
 const capture=fixture({recordFail:true});capture.click();assert.deepEqual(capture.events,[label(1,'capture-failed')]);capture.change();assert.equal(capture.events.length,1);capture.g.stop();
 const bound=fixture();bound.click();for(let i=0;i<30;i++)bound.change({status:i%2?'Regelspur wird gelesen …':'Regelspur nicht bestätigt.'});
 assert.equal(bound.events.length,9);assert.equal(bound.events.at(-1),label(9,'overflow'));bound.g.stop();
 assert(![...h.events,...q.events,...bound.events].some(v=>v.includes('private text')||v.includes('household')||v.includes('data')));
 // No extra delayed evaluate/Promise or timeout after the same required 5 s
 // note predicate; listener must be installed before the exact trace gesture
 // and removed in finally on both success and failure.
 assert(source.includes("try{await note.waitFor({timeout:5000});}"));
 assert(!source.includes('captureTraceSample')&&!source.includes('bounded(gesture.evaluate(g=>g.traceSnapshot()),500)'));
 const add=source.indexOf("p.on('console',traceConsole)"),click=source.indexOf("await deliberate(pick,'m5-trace',traceTicket)"),wait=source.indexOf("try{await note.waitFor({timeout:5000});}",click),off=source.indexOf("}finally{if(traceLedger)p.off('console',traceConsole);}",wait);
 assert(add>=0&&click>add&&wait>click&&off>wait);
 assert(source.includes("assert.equal(m5.done,3);await release();")&&source.includes("await view('current')"));
});

test('M5 event receipt is finite, correlated, ordered, capped and never overrides real owner/wire/module failure',()=>{
 const {m5ObserverLedger,m5TraceObserverSubstep,M5_OBSERVER_SUBSTEPS,receipt}=require('./direct_fixture_failure_receipt.cjs');
 const ticket='a'.repeat(32),foreign='b'.repeat(32),tag=(k,n,label)=>'PSQA_M5_OBSERVER_V3:'+k+':'+n+':m5-trace-observer-'+label;
 const base={denied:false,ownerProof:true,wires:3,replies:3,moduleRequested:true,moduleTerminal:true};
 assert.throws(()=>m5ObserverLedger('private/key'));
 const h=m5ObserverLedger(ticket);assert.equal(h.outcome(),'m5-trace-observer-none');
 assert.equal(h.accept(tag(foreign,1,'effect-present')),false);assert.equal(h.outcome(),'m5-trace-observer-none');
 assert.equal(h.accept(tag(ticket,1,'capture-only')),true);assert.equal(h.accept(tag(ticket,2,'historical-only')),true);assert.equal(h.outcome(),'m5-trace-observer-historical-only');
 assert.equal(h.accept(tag(ticket,2,'effect-present')),false);assert.equal(h.outcome(),'m5-trace-observer-invalid');
 assert.equal(h.accept(tag(ticket,3,'effect-present')),false);
 for(const wrong of [tag(ticket,2,'capture-only'),tag(ticket,1,'effect-present'),tag(ticket,1,'raw-secret'),tag(ticket,1,'overflow'),tag(ticket,1,'capture-only')+':secret',tag(ticket,1,'private'.repeat(80))]){
  const x=m5ObserverLedger(ticket);assert.equal(x.accept(wrong),false);assert.equal(x.outcome(),'m5-trace-observer-invalid');
 }
 const max=m5ObserverLedger(ticket);assert(max.accept(tag(ticket,1,'capture-only')));for(let n=2;n<=8;n++)assert(max.accept(tag(ticket,n,n%2?'pending':'unconfirmed')));
 assert(max.accept(tag(ticket,9,'overflow')));assert.equal(max.outcome(),'m5-trace-observer-overflow');assert.equal(max.accept(tag(ticket,9,'effect-present')),false);
 for(const state of ['setup-failed','capture-failed']){
  const x=m5ObserverLedger(ticket);assert(x.accept(tag(ticket,1,state)));assert.equal(x.outcome(),'m5-trace-observer-'+state);
  assert.equal(x.accept(tag(ticket,2,'pending')),false);
 }
 for(const observation of M5_OBSERVER_SUBSTEPS){
  assert.equal(m5TraceObserverSubstep({...base,observation}),observation);
  const scope={substep:observation};
  const r=receipt('m5-trace',{name:'TimeoutError',message:'raw-secret'},'body',scope);
  assert.equal(r.substep,observation);assert(!JSON.stringify(r).includes('raw-secret'));
  assert.equal(receipt('m5-trace',{name:'Error'},'cleanup',scope).substep,null);
  assert.equal(receipt('stock-main-selection',{name:'Error'},'body',scope).substep,null);
  for(const [changes,kind] of [[{denied:true},'denied'],[{ownerProof:false},'owner-proof'],[{wires:2,replies:2},'wire-missing'],[{replies:2},'reply-missing'],[{moduleRequested:false,moduleTerminal:false},'module-missing'],[{moduleTerminal:false},'module-pending']])
   assert.equal(m5TraceObserverSubstep({...base,...changes,observation}),'m5-trace-'+kind);
 }
 assert.equal(m5TraceObserverSubstep({...base,observation:'raw-secret'}),'m5-trace-observer-invalid');
});

test('M5 console listener only consumes the exact current page/frame phase, no foreign message or extra read',()=>{
 const fs=require('node:fs'),source=fs.readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8');
 const a=source.indexOf('     const traceConsole=message=>{'),b=source.indexOf("     if(traceLedger)p.on('console',traceConsole);",a);assert(a>=0&&b>a);
 const fn=new Function('traceLedger','closing','stage','appFrame','traceFrame','p',source.slice(a,b)+'return traceConsole;');
 const page={},frame={},foreign={},receipts=[],ledger={accept(v){receipts.push(v);}};
 const message=(p=page,type='log')=>({page:()=>p,type:()=>type,text:()=>{assert.equal(p,page);assert.equal(type,'log');return 'finite synthetic';}});
 fn(ledger,false,'m5-trace',frame,frame,page)(message());assert.deepEqual(receipts,['finite synthetic']);
 for(const args of [[ledger,true,'m5-trace',frame,frame,page],[ledger,false,'m5-current',frame,frame,page],[ledger,false,'m5-trace',foreign,frame,page],[null,false,'m5-trace',frame,frame,page]])fn(...args)(message());
 fn(ledger,false,'m5-trace',frame,frame,page)(message(foreign));
 fn(ledger,false,'m5-trace',frame,frame,page)(message(page,'error'));
 assert.deepEqual(receipts,['finite synthetic']);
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
 assert.equal(got.size,21);for(const label of got)assert(EDITOR_ORIGINAL_SUBSTEPS.has(label));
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


test('actual frame-other can be separated into closed stock bootstrap/translation and packet-relation labels, never raw command or entity',()=>{
 const {editorOriginalFrameKind:classify,editorOriginalDenialSubstep,EDITOR_ORIGINAL_BOOTSTRAP_KINDS,EDITOR_ORIGINAL_TRANSLATION_KINDS,EDITOR_ORIGINAL_FRAME_KINDS,receipt}=require('./direct_fixture_failure_receipt.cjs');
 const kinds=new Set();const call=(command,packet,other={})=>classify({command,packet,selectedEntity:'automation.selected_fixture',...other});
 for(const [command,label] of Object.entries(EDITOR_ORIGINAL_BOOTSTRAP_KINDS)){
  assert.equal(call(command,{id:5,type:command,foreign:'private-secret'}),label);kinds.add(label);
 }
 for(const [category,label] of Object.entries(EDITOR_ORIGINAL_TRANSLATION_KINDS)){
  const kind='translations-'+label;assert.equal(call('frontend/get_translations',{id:5,category,language:'private-secret'}),kind);kinds.add(kind);
 }
 assert.equal(call('frontend/get_translations',{id:1,category:'private-secret'}),'translations-other');kinds.add('translations-other');
 const unknown='private/raw?secret=123',selected='automation.selected_fixture';
 const cases=[[undefined,[],{},'batch'],[undefined,null,{},'packet-invalid'],[undefined,{}, {},'type-invalid'],[unknown,{id:0},{},'other-id-invalid'],[unknown,{id:5},{duplicate:true},'other-id-duplicate'],[unknown,{id:5,entity_id:selected},{},'other-selected-entity'],[unknown,{id:5,entity_id:'scene.foreign_secret'},{},'other-foreign-entity'],[unknown,{id:5,entity_id:[selected]},{},'other-entity-shape'],[unknown,{id:5,entity_ids:[selected]},{},'other-selected-entities'],[unknown,{id:5,entity_ids:['scene.foreign_secret']},{},'other-foreign-entities'],[unknown,{id:5,entity_ids:[selected,'scene.foreign_secret']},{},'other-entities-shape'],[unknown,{id:5,extra:'private-secret'},{},'other-no-entity']];
 for(const [command,packet,options,kind] of cases){assert.equal(call(command,packet,options),kind);kinds.add(kind);}
 assert.equal(kinds.size,55);assert.equal(EDITOR_ORIGINAL_FRAME_KINDS.size,68);
 for(const kind of kinds){
  const substep=editorOriginalDenialSubstep('frame',kind,null),err={name:'AssertionError',message:'private-secret'};
  const proof=receipt('stock-main-editor-original',err,'body',{substep});assert.equal(proof.substep,'editor-original-frame-'+kind);assert(!JSON.stringify(proof).includes('secret')&&!JSON.stringify(proof).includes(selected));
  for(const [stage,phase] of [['stock-main-editor-original','cleanup'],['m5-trace','body'],['stock-main-media-original','body']])assert.equal(receipt(stage,err,phase,{substep}).substep,null);
 }
 // Reading the unknown packet cannot accidentally stringify, evaluate or grant it.
 const access=Object.create(null,{id:{value:5},entity_id:{get(){throw Error('must not evaluate')}}});assert.equal(call(unknown,access),'other-entity-shape');
 assert.equal(call('config/entity_registry/get',{id:5,entity_id:selected},{exactRegistry:true,priorOriginal:true}),'registry-repeat');
});


test('B configured rule Original timeout retains every exact old predicate, finite diagnostic only and no grant',async()=>{
 const fs=require('node:fs'),source=fs.readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8'),
  helper=require('./direct_fixture_failure_receipt.cjs'),{conditionOriginalSubstep:classify,CONDITION_ORIGINAL_TERMS:terms,CONDITION_ORIGINAL_SUBSTEPS:labels,EDITOR_ORIGINAL_FRAME_KINDS:kinds}=helper;
 assert.equal(terms.length,11);
 const all=Object.fromEntries(terms.map(k=>[k,true])),clear={first:null,proof:true,wires:3,replies:3,snapshot:all};
 assert.equal(classify(clear),'condition-original-settled-after-timeout');
 for(const k of terms)assert.equal(classify({...clear,snapshot:{...all,[k]:false}}),'condition-original-'+k);
 for(const [fields,want] of [[{proof:false},'proof'],[{wires:2,replies:2},'wire-missing'],[{replies:2},'reply-missing'],
  [{first:'owner'},'owner'],[{first:'result'},'result'],[{first:'private-raw-secret'},'other'],
  [{first:'actor response'},'actor-response'],[{first:'actor failed'},'actor-failed'],[{first:'socket'},'socket'],
  [{first:'origin',httpReason:'stock-api'},'http'],[{first:'upstream'},'asset'],
  [{snapshot:null},'probe-unavailable'],[{snapshot:{...all,extra:'private-secret'}},'probe-shape'],
  [{snapshot:{...all,actor:'foreign-secret'}},'probe-shape'],[{proof:'true'},'probe-shape'],[{wires:2,replies:3},'probe-shape']])
  assert.equal(classify({...clear,...fields}),'condition-original-'+want);
 const bad=Object.create(null,Object.fromEntries(terms.map(k=>[k,k==='actor'?{enumerable:true,get(){throw Error('must not evaluate raw getter')}}:{enumerable:true,value:true}])));
 assert.equal(classify({...clear,snapshot:bad}),'condition-original-probe-shape');
 for(const kind of kinds)assert.equal(classify({...clear,first:'frame',frameKind:kind}),'condition-original-frame-'+kind);
 assert.equal(classify({...clear,first:'frame',frameKind:'foreign-secret'}),'condition-original-frame-other');
 for(const substep of labels){
  const err={name:'TimeoutError',message:'raw-secret'},result=receipt('journey-condition-original',err,'body',{substep});
  assert.equal(result.substep,substep);assert(!JSON.stringify(result).includes('secret'));
  assert.equal(receipt('journey-condition-original',err,'cleanup',{substep}).substep,null);
  assert.equal(receipt('stock-main-editor-original',err,'body',{substep}).substep,null);
  assert.equal(receipt('journey-condition-read',err,'body',{substep}).substep,null);
 }
 // Execute the actual added timeout envelope, not a copied substitute.
 const marker=source.indexOf("await deliberateCondition(original,'journey-condition-original');");
 const a=source.indexOf('       try{\n       await p.waitForFunction',marker),b=source.indexOf('       assert(conditionReader.done===3',a);
 assert(marker>=0&&a>marker&&b>a);
 const block=source.slice(a,b);
 const exactWait="return (m?._entityId??m?.entityId)===entity&&m._entry?.entity_id===entity&&m._entry?.id===registry&&m._entry?.unique_id===id&&\n         s?.attributes.id===id&&s.attributes.current===0&&s.attributes.last_triggered===null&&h.hass.user.id===actor&&h.hass.user.is_admin===true;";
 assert(block.includes(exactWait));assert(block.includes('throw error;'));
 const cmdMarker=source.indexOf("if(failureTelemetry&&conditionReader&&stage==='journey-condition-original'");
 assert(cmdMarker>=0&&source.indexOf("denied.push('frame');return;",cmdMarker)>cmdMarker);
 const captureEnd=source.indexOf("     if(failureTelemetry&&editorCase&&stage==='stock-main-editor-original'",cmdMarker);
 assert(captureEnd>cmdMarker);
 const frameCapture=new Function('failureTelemetry','conditionReader','stage','denied','require','r','raw','conditionSeed','duplicate','editorExact','let conditionOriginalFirstFrameKind=null;'+source.slice(cmdMarker,captureEnd)+'return conditionOriginalFirstFrameKind;');
 const frame=(id,entity='automation.synthetic_selected',rawOverride=null)=>{const r={id,type:'config/entity_registry/get',entity_id:entity};
  return frameCapture(true,{wires:{size:2}},'journey-condition-original',[],()=>helper,r,rawOverride??JSON.stringify(r),{entity:'automation.synthetic_selected'},false,
   (v,keys)=>!!v&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)));};
 assert.equal(frame(7),'registry-selected');
 for(const id of [0,-1,1.5,NaN,Number.MAX_SAFE_INTEGER+1,'7',null])assert.equal(frame(id),'registry-other');
 assert.equal(frame(7,'automation.synthetic_foreign'),'registry-other');
 assert.equal(frame(7,'automation.synthetic_selected','{}'),'registry-other');
 const run=new Function('p','conditionSeed','data','failureTelemetry','stage','denied','proofReady','conditionReader','conditionOriginalFirstFrameKind','firstHTTP','bounded','require','report','let brainSubstep=null;return (async()=>{try{'+block+'}finally{report(brainSubstep);}})();');
 const seed={entity:'automation.synthetic_selected',id:'fixture_rule',registry:'registry-test'},data={owner:'fixture-owner'},err=Error('raw-secret');
 let observed=null,local=0;const actual={hass:{states:{[seed.entity]:{attributes:{id:seed.id,current:0,last_triggered:null}}},user:{id:data.owner,is_admin:true}}};
 const modal={_entityId:seed.entity,_entry:{entity_id:seed.entity,id:seed.registry,unique_id:seed.id}};actual.shadowRoot={querySelector:()=>modal};
 const prev=globalThis.document;globalThis.document={querySelector:()=>actual};
 try{
  const args=(denied=[],proof=true,wires=3,replies=3,telemetry=true,f='registry-selected')=>[
   {waitForFunction:async(fn,input)=>{assert(fn(input)===true||fn(input)===false);throw err;},evaluate:async(fn,input)=>{local++;return fn(input);}},
   seed,data,telemetry,'journey-condition-original',denied,()=>proof,{wires:{size:wires},done:replies},f,null,
   async(work,ms)=>{assert.equal(ms,1000);return await work;},()=>helper,v=>observed=v];
  for(const [input,label] of [[args(['frame']),'condition-original-frame-registry-selected'],[args([],false),'condition-original-proof'],[args([],true,2,2),'condition-original-wire-missing'],[args([],true,3,2),'condition-original-reply-missing'],[args([],true,3,3,false),null]]){
   const before=local;await assert.rejects(run(...input),v=>v===err);assert.equal(observed,label);assert.equal(local,before);
  }
  modal._entry.unique_id='fixture-other';await assert.rejects(run(...args()),v=>v===err);assert.equal(observed,'condition-original-entry-unique');assert.equal(local,1);
  modal._entry.unique_id=seed.id;await assert.rejects(run(...args()),v=>v===err);assert.equal(observed,'condition-original-settled-after-timeout');assert.equal(local,2);
  const good=args();good[0].waitForFunction=async(fn,input)=>assert(fn(input));await run(...good);assert.equal(observed,null);assert.equal(local,2);
 }finally{if(prev===undefined)delete globalThis.document;else globalThis.document=prev;}
});


test('only eight actual Hue stage labels are emitted for exact isolated mode, width and body',()=>{
 const expected={
  '--scene-hue-activate':['scene-hue-config','scene-hue-start','scene-hue-return-rules'],
  '--scene-hue-aftercheck':['scene-hue-config','scene-hue-start','scene-hue-aftercheck','scene-hue-return-rules'],
  '--scene-hue-aftercheck-stale':['scene-hue-config','scene-hue-start','scene-hue-aftercheck','scene-hue-aftercheck-stale-return'],
  '--scene-hue-aftercheck-malformed':['scene-hue-config','scene-hue-start','scene-hue-aftercheck','scene-hue-return-rules'],
  '--scene-hue-aftercheck-revoked':['scene-hue-config','scene-hue-start','scene-hue-aftercheck'],
  '--hue-original-device':['stock-main-hue-device-original','stock-main-hue-device-page','stock-main-hue-device-return']};
 const alternatives=Object.keys(expected),stages=[...new Set(Object.values(expected).flat())];
 assert.equal(stages.length,8);
 const err={name:'TimeoutError',message:'raw-secret',stack:'private stack'};
 for(const mode of alternatives)for(const width of [320,1280])for(const stage of stages){
  const r=receipt(stage,err,'body',{hueMode:mode,hueWidth:width});
  assert.equal(r.stage,expected[mode].includes(stage)?stage:'unknown');
  assert.equal(r.category,'TIMEOUT');
  assert(!Object.hasOwn(r,'hueMode')&&!Object.hasOwn(r,'hueWidth')&&!JSON.stringify(r).includes('secret')&&!JSON.stringify(r).includes('private'));
  for(const phase of ['cleanup','outer','foreign'])assert.equal(receipt(stage,err,phase,{hueMode:mode,hueWidth:width}).stage,'unknown');
 }
 for(const stage of stages){
  for(const hueMode of [null,'','--scene-hue-activate-extra','--daily-climate','__proto__', ['--hue-original-device']])
   assert.equal(receipt(stage,err,'body',{hueMode,hueWidth:320}).stage,'unknown');
  for(const hueWidth of [null,0,319,1281,'320',true,NaN])assert.equal(receipt(stage,err,'body',{hueMode:'--scene-hue-activate',hueWidth}).stage,'unknown');
 }
 for(const mode of alternatives)for(const stage of ['scene-hue-private','scene-hue-config?private','stock-main-hue-device-return/secret','stock-main-hue-device-'])
  assert.equal(receipt(stage,err,'body',{hueMode:mode,hueWidth:320}).stage,'unknown');
 const helper=require('./direct_fixture_failure_receipt.cjs');
 assert.deepEqual(helper.HUE_STAGES_BY_MODE,expected);assert.deepEqual([...helper.HUE_STAGES].sort(),stages.sort());
 assert(stages.every(stage=>helper.STAGES.has(stage)));
 assert.equal(receipt('stock-main-selection',err,'body',{hueMode:'--hue-original-device',hueWidth:320}).stage,'stock-main-selection');
});

test('Device-return Mini failure only uses exact asset kind limit and returned-phase count, never Scene/cleanup',()=>{
 const selected='--hue-original-device',stage='stock-main-hue-device-return',phase='device-return-mini';
 const err={name:'Error',message:'secret raw'};
 const make=(miniDenial,over={})=>receipt(over.stage??stage,err,over.phase??'body',{hueMode:over.mode===undefined?selected:over.mode,hueWidth:over.width===undefined?320:over.width,miniDenial});
 const good=[];
 for(const [kind,limit] of [['slots-module',2],['metadata',2],['module',1],['overview-vertices',1],['overview-indices',1],['overview-ranges',1]]){
  for(let count=0;count<=limit;count++){
   good.push({kind,reason:'retired',phase,count,limit});
   if(count<limit)good.push({kind,reason:'scope',phase,count,limit});
   if(count===limit)good.push({kind,reason:'count',phase,count,limit});
   if(count>0)for(const reason of ['body-pin','body-custody'])good.push({kind,reason,phase,count,limit});
  }
 }
 for(const row of good){for(const width of [320,1280])assert.deepEqual(make(row,{width}).miniDenial,row);
  for(const mode of ['--scene-hue-activate','--scene-hue-aftercheck','--scene-hue-aftercheck-stale','--scene-hue-aftercheck-malformed','--scene-hue-aftercheck-revoked','--daily-climate',null])assert.equal(make(row,{mode}).miniDenial,null);
  for(const bad of [{stage:'stock-main-hue-device-page'},{stage:'stock-main-hue-device-original'},{stage:'stock-main-audit'},{stage:'stock-main-current-mini'},{phase:'cleanup'},{phase:'outer'},{width:'320'},{width:321}])assert.equal(make(row,bad).miniDenial,null);
 }
 const row={kind:'slots-module',reason:'count',phase,count:2,limit:2};
 for(const wrong of [{...row,kind:'other'},{...row,kind:'sensor-history-module',limit:1,count:1},{...row,kind:'private-path'}, {...row,limit:1},{...row,limit:3},
  {...row,count:3},{...row,count:1},{...row,count:0},{...row,count:null},{...row,count:true},{...row,count:1.5},{...row,count:-1},{...row,count:1001},
  {...row,reason:'scope'},{...row,reason:'request'},{...row,reason:'frame'},{...row,reason:'raw-secret'},{...row,reason:'body-pin',count:0},
  {...row,kind:'module',limit:2},{...row,kind:'metadata',limit:1,count:1},{...row,url:'private'}, {...row,phase:'device-return-mini-secret'}])
  assert.equal(make(wrong).miniDenial,null);
 const old={kind:'slots-module',reason:'count',phase:'mini',count:1,limit:1};
 assert.deepEqual(receipt('stock-main-current-mini',err,'body',{miniDenial:old}).miniDenial,old);
 const temp={kind:'sensor-history-module',reason:'count',phase:'selection',count:1,limit:1};
 assert.deepEqual(receipt('stock-main-selection',err,'body',{miniDenial:temp}).miniDenial,temp);
});

test('actual driver telemetry is read-only and counts the new returned Mini phase independently',()=>{
 const fs=require('node:fs'),source=fs.readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8');
 const start=source.indexOf('const noteMiniDenial='),end=source.indexOf('const noteTemperatureHistoryDenial=',start);
 const limitsStart=source.indexOf('function currentMiniAssetLimit('),limitsEnd=source.indexOf('function currentMiniOffer(',limitsStart);
 assert(start>=0&&end>start&&limitsStart>=0&&limitsEnd>limitsStart);
 const slots='assets/app-panel/brain-anatomy-slots-v1.js',modulePath='assets/stock-brain.js',meta='assets/app-panel/brain-anatomy-segments-v1.json',
  geom='assets/app-panel/brain-volume-r48-v1-overview.vertices.bin',phase='device-return-mini',mode='--hue-original-device',stage='stock-main-hue-device-return';
 const mods=new Map([[slots,{}],[modulePath,{}]]),geometry=new Map([[geom,{}]]);
 const classify=new Function('failureTelemetry','hueFailureMode','stage','width','currentMiniModules','currentMiniMeta','currentMiniGeometry','currentMiniSlots','currentMiniCounts','reason','path','phase','prior',
  source.slice(limitsStart,limitsEnd)+'\nlet miniDenial=prior;'+source.slice(start,end)+';noteMiniDenial(reason,path,phase);return miniDenial;');
 const actual=(p,n,over={})=>classify(over.enabled??true,over.mode===undefined?mode:over.mode,over.stage??stage,over.width===undefined?320:over.width,mods,meta,geometry,slots,
  new Map([['mini|'+p,over.old??0],[phase+'|'+p,n]]),over.reason??'scope',p,over.phase??phase,over.prior??null);
 assert.deepEqual(actual(slots,2,{old:0}),{kind:'slots-module',reason:'count',phase,count:2,limit:2});
 assert.deepEqual(actual(slots,1,{old:2}),{kind:'slots-module',reason:'scope',phase,count:1,limit:2});
 assert.deepEqual(actual(meta,2),{kind:'metadata',reason:'count',phase,count:2,limit:2});
 assert.deepEqual(actual(modulePath,1),{kind:'module',reason:'count',phase,count:1,limit:1});
 assert.deepEqual(actual(geom,0),{kind:'overview-vertices',reason:'scope',phase,count:0,limit:1});
 const prior={kind:'slots-module',reason:'retired',phase:'mini',count:1,limit:2};
 assert.deepEqual(actual(slots,2,{prior}),prior);
 for(const over of [{enabled:false},{mode:'--scene-hue-activate'},{mode:null},{stage:'stock-main-hue-device-page'},{stage:'stock-main-audit'},{width:'320'},{width:321}])assert.equal(actual(slots,2,over),null);
 for(const count of [3,-1,1.5,NaN,'2',true])assert.equal(actual(slots,count),null);
 assert.equal(actual(modulePath,2),null);assert.equal(actual('assets/private',0),null);
 assert.deepEqual(actual(slots,2,{phase:'mini',old:1,mode:null,stage:'ordinary'}),{kind:'slots-module',reason:'scope',phase:'mini',count:1,limit:2});
 // The real existing gate still determines route authority; telemetry receives
 // only a branch-derived constant and bounded mode/width, never packet/URL data.
 const modeLine=source.match(/^const hueFailureMode=.*;$/m);assert(modeLine);
 const get=new Function('hueDevice','hueScene','hueCheckMode',modeLine[0]+';return hueFailureMode');
 assert.equal(get(true,false,null),mode);assert.equal(get(false,true,null),'--scene-hue-activate');
 assert.equal(get(false,true,'--scene-hue-aftercheck-stale'),'--scene-hue-aftercheck-stale');assert.equal(get(false,false,null),null);
 assert(source.includes('receipt(stage,error,phase,{...failureContext(),hueMode:hueFailureMode,hueWidth:width})'));
 assert(source.includes("const offer=phase===deviceReturnMini?deviceMiniOffer(path,currentMiniCounts):currentMiniOffer(path,phase,currentMiniCounts)"));
});
