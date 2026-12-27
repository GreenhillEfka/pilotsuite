'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..','pilotsuite','web');
const M=require(path.join(root,'workspace-model.js')),workspace=fs.readFileSync(path.join(root,'workspace.js'),'utf8'),chat=fs.readFileSync(path.join(root,'chat.js'),'utf8');
const read=source=>{const start=source.indexOf(' async function readOwningStyxMeasurement('),end=source.indexOf(' function bindOwningStyxMeasurement(',start);assert(start>=0&&end>start,'missing exact owning measurement route');return source.slice(start,end);};
const replySource=source=>{const start=source.indexOf(' function projectNativeDialogReply('),end=source.indexOf(' async function readOwningStyxMeasurement(',start);assert(start>=0&&end>start,'missing shared existing dialog receipt projection');return source.slice(start,end);};
const answer={code:'measurement',answer:'Arbeitsbereich: Temperatur 21,5 °C. Aktueller eindeutig zugeordneter Messwert. Kein Geräteauftrag.',choices:[]};
const question='Wie hoch ist die Temperatur im Arbeitsbereich?';
function harness({authority=true,reply=answer,live=true,hook,attestHook}={}){
 const socket={},calls=[],flights=new WeakMap(),basis={socket,conn:{},send(packet){calls.push(packet);hook?.(state,packet);return Promise.resolve(reply);}},state={live,authority};
 const attest=async(_basis,current,send,signal)=>{calls.push('attest');attestHook?.(state);return state.authority&&current()&&!signal.aborted;};
 const fn=new Function('M','borrowedDialogFlights','attestOwningActor',replySource(workspace)+read(workspace)+';return readOwningStyxMeasurement;')(M,flights,attest);
 return {calls,state,basis,flights,run:(value=question,signal=new AbortController().signal)=>fn(basis,value,()=>state.live,signal)};
}
test('routing recognises explicit measurement candidates, never infers a room or value',()=>{
 for(const value of [question,'Arbeitsbereich Temperatur','Wie warm ist es im Arbeitszimmer?','Wie warm ist es hier?','Wie ist die Helligkeit im Arbeitsbereich?','Wie hell ist es im Arbeitsbereich?','Temperatur im Arbeitsbereich','Wie hoch ist die Luftfeuchtigkeit in der Küche?', 'Lux im Laborbüro','Raumausleuchtung im Arbeitsbereich','Wie hoch ist die Temperatur?', 'Temperatur gestern im Arbeitsbereich','Temperatur im Arbeitsbereich und Küche','Stelle die Temperatur im Arbeitsbereich ein'])assert.equal(M.localStyxMeasurementIntent(value),true,value);
 for(const value of ['Guten Tag','Was bedeutet Temperatur?','Was bedeutet Helligkeit?','Erkläre den Begriff Temperatur','Was ist eine Automation?','Schalte das Licht im Arbeitsbereich ein','x'.repeat(2501),null,{}])assert.equal(M.localStyxMeasurementIntent(value),false,String(value));
});
for(const text of ['Ist die Präsenz in „Labor“ aktiv?','Präsenzsignal Labor'])test('explicit local chooser without model or cloud consent: '+text,()=>{
 const route=chat.indexOf('const styxCloud ='),stop=chat.indexOf('const map =',route);
 const start=chat.indexOf('const primary =',chat.indexOf('function controls()')),end=chat.indexOf('for (const el of',start);
 assert(route>=0&&stop>route&&start>stop&&end>start);
 const enabled=new Function('window','input','styxSettings','consent',
  'const send={},busy=false,styxSettingsBusy=false,styxConnectionWriting=false;\n'+chat.slice(route,stop)+chat.slice(start,end)+'return !send.disabled;');
 for(const settings of [null,{primary:null,default_local_model:null},{primary:{provider:'ollama_cloud',model:'test'}}]){
  const allow=value=>enabled({PilotSuiteWorkspaceModel:M},{value},settings,{checked:false});
  assert.equal(allow(text),true);assert.equal(allow('Wie funktioniert eine Automation?'),false);
 }
 const a=workspace.indexOf("if(form&&input&&submit)on(form,'submit',event=>{"),b=workspace.indexOf('},true);',a);
 assert(a>=0&&b>a);
 const form={contains:()=>true},input={value:text},submit={},nodes={'chat-form':form,'chat-prompt':input,'chat-send':submit};
 let send;const calls=[];
 new Function('M','form','input','submit','child','on','visible','sync','toLocal',workspace.slice(a,b+8))(
  M,form,input,submit,{getElementById:id=>nodes[id]},(_el,_type,fn)=>{send=fn;},()=>true,()=>true,(...args)=>{calls.push(args);return true;});
 const fire=trusted=>send({isTrusted:trusted,currentTarget:form,target:form,submitter:submit,
  preventDefault(){calls.push('prevent');},stopImmediatePropagation(){calls.push('stop');}});
 fire(false);assert.deepEqual(calls,[]);fire(true);assert.deepEqual(calls,[[],'prevent','stop']);
});
test('presence dispatch is a signal request, not general chat',()=>{
 for(const value of ['Ist das Präsenzsignal aktiv?','Pra\u0308senzsignal Labor','Ist das Präsenzsignal im Labor Nord aktiv?',
  'Präsenzsignal „Labor Nord“','Präsenzsignal im Labor','Temperatur im Labor','Lux im Labor'])
  assert.equal(M.localStyxMeasurementIntent(value),true,value);
 for(const value of ['Was ist ein Präsenzsignal?','Wie funktioniert eine Automation?','Erkläre mir das Präsenzsignal',
  'Präsenzsignal und Automation vergleichen','Was bedeutet Präsenz?','Präsenz auf einer Messe'])
  assert.equal(M.localStyxMeasurementIntent(value),false,value);
});
for(const text of ['Präsenzsignal erklären','Präsenzsignal Definition','Präsenzsignal Bedeutung',
 'Präsenzsignal interpretieren?','Präsenzsignal verstehen'])test('short explanation stays in free chat: '+text,()=>{
 assert.equal(M.localStyxMeasurementIntent(text),false);
});
test('explicit location or quoted label keeps the local signal route',()=>{
 for(const text of ['Präsenzsignal in „Bedeutung“','Präsenzsignal im Labor','Präsenzsignal „Definition“',
  'Präsenzsignal in Labor','Präsenzsignal Labor?'])assert.equal(M.localStyxMeasurementIntent(text),true,text);
});
test('same explicit measurement uses one existing read, independent of provider',async()=>{
 const x=harness();assert.deepEqual(await x.run(),answer);assert.deepEqual(x.calls,['attest',{type:'pilotsuite_single_action/dialog',question,measurement_only:true}]);assert(!x.flights.has(x.basis.socket));
});
test('unavailable, ambiguous, unknown and read denied preserved with no model fallback',async()=>{
 for(const code of ['measurement_unavailable','ambiguous','unknown','read_denied','type']){
  const receipt={code,answer:'Kein bestätigter Messwert. Kein Geräteauftrag.',choices:[]},x=harness({reply:receipt});
  assert.deepEqual(await x.run(),receipt);assert.equal(x.calls.length,2);
 }
 for(const receipt of [{...answer,code:'capability'},{...answer,choices:[{name:'Raum',selection:'a'.repeat(64)}]},{...answer,answer:'unsafe text'},{...answer,extra:'forbidden'},null]){
  const x=harness({reply:receipt});assert.equal(await x.run(),null);assert.equal(x.calls.length,2);
 }
});
test('owner denial, changed authority, changed route, concurrent physical read and cancellation',async()=>{
 for(const opts of [{live:false},{authority:false},{attestHook:state=>{state.live=false;}},{hook:state=>{state.live=false;}}]){
  const x=harness(opts);assert.equal(await x.run(),null);assert.equal(x.calls.filter(v=>typeof v==='object').length,opts.hook?1:0);
 }
 const x=harness();x.flights.set(x.basis.socket,{});assert.equal(await x.run(),null);assert.deepEqual(x.calls,[]);
 const y=harness();const controller=new AbortController();controller.abort();assert.equal(await y.run(question,controller.signal),null);assert.deepEqual(y.calls,[]);
 const z=harness();assert.equal(await z.run('Guten Tag'),null);assert.deepEqual(z.calls,[]);
 const reverse=harness();assert.deepEqual(await reverse.run('Arbeitsbereich Temperatur'),answer);assert.deepEqual(reverse.calls,['attest',{type:'pilotsuite_single_action/dialog',question:'Arbeitsbereich Temperatur',measurement_only:true}]);
});
test('exact owning submit and ordinary fallback remain separate source capabilities',()=>{
 assert.match(workspace,/event\.isTrusted[^\n]*event\.submitter/);
 assert.match(workspace,/Object\.defineProperty\(event,'psLocalStyxResult'/);
 assert.match(workspace,/utility\.chatOwnerBasis/);
 assert.match(workspace,/borrowedDialogFlights\.has\(basis\.socket\)/);
 const form=chat.slice(chat.indexOf("form.addEventListener('submit'"),chat.indexOf("  const scoped = evidenceView;"));
 assert.match(form,/localStyxMeasurementIntent/);assert.match(form,/submitLocalStyxTurn/);assert(form.indexOf('submitLocalStyxTurn')<form.indexOf('submitStyxTurn'));
 const local=chat.slice(chat.indexOf('async function submitLocalStyxTurn'),chat.indexOf('function showEvidence'));
 assert(!/fetch\(|api\/v1\/chat|submitStyxTurn\(/.test(local));assert.match(local,/Styx · Lokale Zonenauskunft/);
});
test('shared old receipt projector still preserves exact ambiguous selections',()=>{
 const project=new Function(replySource(workspace)+';return projectNativeDialogReply;')();
 const receipt={code:'ambiguous',answer:'Welcher Raum? Kein Geräteauftrag.',choices:[{name:'Büro',selection:'1'.repeat(64)},{name:'Küche',selection:'2'.repeat(64)}]};
 assert.deepEqual(project(receipt),receipt);
 assert.equal(project({...receipt,choices:[receipt.choices[0],receipt.choices[0]]}),null);
 assert.equal(project({...receipt,choices:[{name:'a',selection:'not-a-receipt'}]}),null);
});
function mountHarness(){
 const node=props=>Object.assign(new EventTarget(),props);
 const parentDoc=node({hidden:false}),child=node({visibilityState:'visible',location:{origin:'https://fixture.invalid',pathname:'/ingress/chat',search:'',hash:'#chat-dialog'},body:{dataset:{chatProduct:'true'}},defaultView:node({})});
 const form=node({}),input=node({value:question}),button=node({disabled:false}),display=node({hidden:false});
 const nodes={'chat-form':form,'chat-prompt':input,'chat-send':button,'chat-dialog':display};child.getElementById=id=>nodes[id];
 const socket={},basis={socket,actor:'same',conn:{},send(){}},utility={route:'chat',localStyx:null,chatOwnerBasis:basis,dialog:{isConnected:true},frame:{isConnected:true,hidden:false,contentDocument:child}};
 const owner={value:basis},flights=new WeakMap(),calls=[];let release;
 const nativeRead=async(_basis,value,current,signal)=>{calls.push(value);await new Promise(resolve=>{release=resolve;});return current()&&!signal.aborted?answer:null;};
 const start=workspace.indexOf(' function bindOwningStyxMeasurement('),end=workspace.indexOf(' function closeChatLocalStyx(',start);
 const source=workspace.slice(start,end);
 const wrapped=new Function('M','borrowedHost','appUtility','document','borrowedDialogFlights','readOwningStyxMeasurement',source+';return bindOwningStyxMeasurement;')(M,()=>owner.value,utility,parentDoc,flights,nativeRead);
 wrapped(utility,child,{origin:child.location.origin,pathname:child.location.pathname});
 // EventTarget can't synthesize isTrusted. Use exact captured callback with
 // in-memory trusted-event-shaped input; actual browser trust is a separate test.
 let handler=null;const fakeForm={...form,addEventListener(type,fn){if(type==='submit')handler=fn;}};
 // Rebind once to capture handler without creating a native event or authority.
 utility.measurementCleanup();nodes['chat-form']=fakeForm;wrapped(utility,child,{origin:child.location.origin,pathname:child.location.pathname});
 const submit=(changes={})=>{const e={isTrusted:true,submitter:button,target:fakeForm,defaultPrevented:false,...changes};handler(e);return e;};
 return {submit,owner,basis,utility,child,parentDoc,button,input,calls,flights,release:()=>release?.()};
}
test('owning capture never dispatches on untrusted, foreign, modified, detached or already-used event',async()=>{
 for(const change of [x=>({isTrusted:false}),x=>({submitter:{}}),x=>({target:{}}),x=>({defaultPrevented:true}),x=>{x.button.disabled=true;return {};},x=>{x.owner.value={...x.basis,actor:'foreign'};return {};},x=>{x.child.location.hash='#styx-settings';return {};},x=>{x.utility.frame.hidden=true;return {};},x=>({psLocalStyxResult:Promise.resolve(null)})]){
  const x=mountHarness(),event=x.submit(change(x));await Promise.resolve();assert.deepEqual(x.calls,[]);if(!Object.hasOwn(event,'psLocalStyxResult'))assert.equal(event.psLocalStyxResult,undefined);x.utility.measurementCleanup();
 }
 const y=mountHarness();y.input.value='Guten Tag';assert.equal(y.submit().psLocalStyxResult,undefined);await Promise.resolve();assert.deepEqual(y.calls,[]);y.utility.measurementCleanup();
});
test('same explicit capture one local result, no retained old authority after hide/owner change',async()=>{
 const x=mountHarness(),event=x.submit();await Promise.resolve();assert.deepEqual(x.calls,[question]);assert.equal(x.submit().psLocalStyxResult,undefined);x.release();assert.deepEqual(await event.psLocalStyxResult,answer);x.utility.measurementCleanup();
 for(const change of [y=>{y.owner.value={...y.basis,actor:'foreign'};},y=>{y.child.location.hash='#styx-settings';y.child.defaultView.dispatchEvent(new Event('hashchange'));},y=>{y.parentDoc.hidden=true;y.parentDoc.dispatchEvent(new Event('visibilitychange'));},y=>{y.utility.measurementCleanup();}]){
  const y=mountHarness(),event=y.submit();await Promise.resolve();assert.deepEqual(y.calls,[question]);change(y);y.release();assert.equal(await event.psLocalStyxResult,null);y.utility.measurementCleanup();
 }
});
