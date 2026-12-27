'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
test('actual Hermes probe and Styx view lifecycle reject stale or non-success results',async()=>{
 const source=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/chat.js'),'utf8');
 const block=source.slice(source.indexOf("  const hermesTest=byId('styx-hermes-test')"),source.indexOf("  styxOllamaForm.addEventListener('submit'"));
 const lifecycle=source.slice(source.indexOf('  const clearStyxOllamaKey ='),source.indexOf('\n}\n\nasync function submitStyxTurn'));
 assert(block.length>100&&lifecycle.length>100);
 const nodes=new Map();
 function byId(id){if(!nodes.has(id))nodes.set(id,{textContent:id==='styx-hermes-status'?'Initial neutral catalogue status':'',hidden:false,disabled:false,isConnected:true,listeners:{},addEventListener(event,callback){this.listeners[event]=callback;},focus(){}});return nodes.get(id);}
 const events={},docEvents={},requests=[],location={hash:'#styx-settings'},document={hidden:false,visibilityState:'visible',addEventListener(event,callback){docEvents[event]=callback;},removeEventListener(){}};
 const styxSettingsView=byId('styx-settings'),styxDialog=byId('chat-dialog'),styxOllamaKey={value:''};
 // This fixture supplies standalone hashchange events, not an owning utility iframe.
 vm.runInNewContext(block+'\n'+lifecycle,{byId,styxSettingsView,styxDialog,styxOllamaKey,location,document,URL,AbortController,brainDraftEntry:false,chatUtilityEntry:false,catalogueRequested:true,abandonStyxTurn(){},requestStyxSettings(){},requestStyxConnections(){},
  performance,setTimeout,clearTimeout,
  addEventListener(event,cb){(events[event]??=[]).push(cb);},
  fetch(url,options){assert.equal(url,'api/v1/chat/hermes-models');const r={options};requests.push(r);return new Promise(resolve=>r.resolve=resolve);}
 });
 const button=byId('styx-hermes-test'),status=byId('styx-hermes-status'),neutral='Initial neutral catalogue status',issues=[];
 const fire=(event,data={})=>{for(const cb of events[event]??[])cb(data);};
 const route=hash=>{const old=location.hash;location.hash=hash;fire('hashchange',{oldURL:'https://fixture.invalid/'+old,newURL:'https://fixture.invalid/'+hash});};
 const send=()=>button.listeners.click({isTrusted:true});
 const result=(r,{code=200,body={status:'connected',model_count:2},redirected=false}={})=>r.resolve({ok:code>=200&&code<300,status:code,redirected,json:async()=>body});
 assert.equal(requests.length,0);
 const old=send();route('#chat-dialog');route('#styx-settings');result(requests[0]);await old;
 if(status.textContent!==neutral)issues.push('late settings result painted after leave/return');
 if(requests[0].options.signal?.aborted!==true)issues.push('retired request not aborted');
 const hidden=send();document.hidden=true;document.visibilityState='hidden';docEvents.visibilitychange?.();document.hidden=false;document.visibilityState='visible';docEvents.visibilitychange?.();result(requests[1]);await hidden;
 if(status.textContent!==neutral)issues.push('late hidden result painted');
 const pagehide=send();fire('pagehide');fire('pageshow',{persisted:true});result(requests[2]);await pagehide;
 if(status.textContent!==neutral)issues.push('late cached-page result painted');
 const denied=send();result(requests[3],{code:403});await denied;
 if(status.textContent.includes('Modellliste bestätigt'))issues.push('HTTP403 treated as positive');
 const redirect=send();result(requests[4],{redirected:true});await redirect;
 if(status.textContent.includes('Modellliste bestätigt'))issues.push('redirected response treated as positive');
 if(requests[4].options.redirect!=='error')issues.push('request allows redirect');
 const good=send();result(requests[5]);await good;assert.equal(status.textContent,'Modellliste bestätigt: 2 Modelle. Kein Chat getestet.');
 const malformed=send();result(requests[6],{body:{status:'connected',model_count:2,unexpected:'ignored'}});await malformed;
 if(status.textContent.includes('Modellliste bestätigt'))issues.push('malformed success schema treated as positive');
 assert.equal(requests.length,7);
 const retired=send();route('#chat-dialog');await send();assert.equal(requests.length,8);
 route('#styx-settings');const fresh=send();assert.equal(requests.length,9);assert(button.disabled);
 result(requests[7]);await retired;assert(button.disabled,'old finally cannot enable fresh pending request');
 assert.match(status.textContent,/werden geprüft/);result(requests[8],{body:{status:'connected',model_count:0}});await fresh;
 assert.equal(status.textContent,'Modellliste erreichbar, aber kein Modell verfügbar. Kein Chat getestet.');
 document.hidden=true;docEvents.visibilitychange?.();await send();assert.equal(requests.length,9);assert.equal(status.textContent,neutral);
 document.hidden=false;docEvents.visibilitychange?.();
 const actualDenied=send();result(requests[9],{code:403,body:{status:'denied'}});await actualDenied;
 assert.equal(status.textContent,'Verbindungstest nur für bestätigte Administratoren im Ingress.');
 const busy=send();result(requests[10],{code:429,body:{status:'busy'}});await busy;
 assert.equal(status.textContent,'Ein Verbindungstest läuft bereits.');
 assert.equal(requests.length,11);assert(requests.every(x=>x.options.method==='POST'&&!Object.hasOwn(x.options,'body')));
 assert.deepEqual(issues,[]);
});


// Pure clock/transport boundary around the actual legacy probe callback;
// no server or Hermes request. Both headers and JSON can ignore abort.
function boundedHermesProbe(){
 const source=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/chat.js'),'utf8');
 const block=source.slice(source.indexOf("  const hermesTest=byId('styx-hermes-test')"),source.indexOf("  styxOllamaForm.addEventListener('submit'"));
 assert(block.length>100);
 const nodes=new Map(),timers=new Map(),requests=[],events={},docEvents={};let serial=0,now=0;
 const byId=id=>{if(!nodes.has(id))nodes.set(id,{textContent:id==='styx-hermes-status'?'neutral':'',hidden:false,disabled:false,isConnected:true,listeners:{},addEventListener(key,fn){this.listeners[key]=fn;}});return nodes.get(id);};
 const location={hash:'#styx-settings'},document={hidden:false,visibilityState:'visible',body:{dataset:{}},addEventListener(key,fn){docEvents[key]=fn;}};
 vm.runInNewContext(block,{
  byId,styxSettingsView:byId('styx-settings'),location,document,AbortController,performance:{now:()=>now},
  setTimeout(fn,delay){const id=++serial;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id),
  addEventListener(key,fn){events[key]=fn;},
  fetch(url,options){assert.equal(url,'api/v1/chat/hermes-models');const r={options};requests.push(r);return new Promise(resolve=>r.resolve=resolve);}
 });
 const button=byId('styx-hermes-test'),status=byId('styx-hermes-status');
 const send=(isTrusted=true)=>button.listeners.click({isTrusted});
 const response=(count=2)=>({ok:true,status:200,redirected:false,json:async()=>({status:'connected',model_count:count})});
 const deadline=()=>{assert.equal(timers.size,1);const [id,timer]=timers.entries().next().value;assert.equal(timer.delay,20000);timers.delete(id);timer.fn();};
 return {button,status,send,response,requests,timers,deadline,document,docEvents,events,advance:ms=>{now+=ms;}};
}
test('legacy catalogue remains a deliberate trusted visible click',async()=>{
 const x=boundedHermesProbe(),untrusted=x.send(false);
 // Resolve a wrongly dispatched old request too, so failure cannot be a hung test.
 if(x.requests.length)x.requests[0].resolve(x.response());
 await untrusted;assert.equal(x.requests.length,0);assert.equal(x.timers.size,0);
 x.button.hidden=true;const hidden=x.send();if(x.requests.length)x.requests.at(-1).resolve(x.response());
 await hidden;assert.equal(x.requests.length,0);assert.equal(x.status.textContent,'neutral');
});
test('legacy catalogue visible wait has one deadline for headers and JSON; never retries or paints late',async()=>{
 const x=boundedHermesProbe();
 const old=x.send();assert.equal(x.requests.length,1);assert(x.button.disabled);
 x.deadline();assert(x.requests[0].options.signal.aborted);assert(!x.button.disabled);assert.match(x.status.textContent,/Zeitlimit.*nicht bestätigt.*Keine automatische Wiederholung/);
 assert.equal(x.requests.length,1);
 const fresh=x.send();assert.equal(x.requests.length,2);assert(x.button.disabled);
 x.requests[0].resolve(x.response());await old;
 assert(x.button.disabled);assert.match(x.status.textContent,/werden geprüft/);assert.equal(x.timers.size,1);
 x.requests[1].resolve(x.response(3));await fresh;assert(!x.button.disabled);assert.equal(x.timers.size,0);
 assert.equal(x.status.textContent,'Modellliste bestätigt: 3 Modelle. Kein Chat getestet.');
 const pending=x.send();assert.equal(x.requests.length,3);let finishJson,decodeStarted=false;
 x.requests[2].resolve({ok:true,status:200,redirected:false,json(){decodeStarted=true;return new Promise(resolve=>finishJson=resolve);}});
 await new Promise(resolve=>setImmediate(resolve));assert(decodeStarted);x.deadline();assert(!x.button.disabled);assert(x.requests[2].options.signal.aborted);
 const timeout=x.status.textContent;finishJson({status:'connected',model_count:7});await pending;
 assert.equal(x.status.textContent,timeout);assert.equal(x.requests.length,3);assert.equal(x.timers.size,0);
 const leave=x.send();assert(x.button.disabled);x.document.hidden=true;x.docEvents.visibilitychange();
 assert.equal(x.timers.size,0);assert(!x.button.disabled);assert(x.requests[3].options.signal.aborted);
 x.document.hidden=false;x.requests[3].resolve(x.response());await leave;
 assert.equal(x.status.textContent,'neutral');assert.equal(x.requests.length,4);assert.equal(x.timers.size,0);
});

test('legacy probe retires elapsed deadline before decode when the timer task is delayed',async()=>{
 const x=boundedHermesProbe(),held=x.send();let decoded=false;
 // A fetch continuation may run before a due timer task. Never accept or
 // start JSON decoding on an already elapsed request even in that order.
 x.advance(20001);x.requests[0].resolve({ok:true,status:200,redirected:false,json:async()=>{decoded=true;return {status:'connected',model_count:2};}});await held;
 assert.match(x.status.textContent,/Zeitlimit.*nicht bestätigt.*Keine automatische Wiederholung/);
 assert(!decoded);assert(x.requests[0].options.signal.aborted);assert(!x.button.disabled);assert.equal(x.requests.length,1);assert.equal(x.timers.size,0);
});
test('legacy probe retires held JSON at exact elapsed deadline before a delayed timer task',async()=>{
 const x=boundedHermesProbe(),held=x.send();let decode;
 x.requests[0].resolve({ok:true,status:200,redirected:false,json(){return new Promise(resolve=>decode=resolve);}});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(typeof decode,'function');
 x.advance(20000);decode({status:'connected',model_count:2});await held;
 assert.match(x.status.textContent,/Zeitlimit.*nicht bestätigt.*Keine automatische Wiederholung/);
 assert(x.requests[0].options.signal.aborted);assert(!x.button.disabled);assert.equal(x.requests.length,1);assert.equal(x.timers.size,0);
});
test('legacy probe accepts before deadline and distinguishes late JSON failure',async()=>{
 const x=boundedHermesProbe(),fresh=x.send();let decode;
 x.requests[0].resolve({ok:true,status:200,redirected:false,json(){return new Promise(resolve=>decode=resolve);}});
 await new Promise(resolve=>setImmediate(resolve));x.advance(19999);decode({status:'connected',model_count:2});await fresh;
 assert.equal(x.status.textContent,'Modellliste bestätigt: 2 Modelle. Kein Chat getestet.');assert.equal(x.timers.size,0);assert(!x.requests[0].options.signal.aborted);
 const pending=x.send();let reject;
 x.requests[1].resolve({ok:true,status:200,redirected:false,json(){return new Promise((resolve,fail)=>reject=fail);}});
 await new Promise(resolve=>setImmediate(resolve));x.advance(20000);reject(Error('decode failed'));await pending;
 assert.match(x.status.textContent,/Zeitlimit.*nicht bestätigt.*Keine automatische Wiederholung/);assert(x.requests[1].options.signal.aborted);
 assert(!x.button.disabled);assert.equal(x.requests.length,2);assert.equal(x.timers.size,0);
});
test('legacy probe JSON rejection, page return and already queued stale timer preserve fresh request',async()=>{
 const x=boundedHermesProbe(),old=x.send(),stale=x.timers.values().next().value.fn;
 x.events.pagehide();x.events.pageshow({persisted:true});
 assert(x.requests[0].options.signal.aborted);assert.equal(x.status.textContent,'neutral');
 const fresh=x.send();stale();assert(x.button.disabled);assert.equal(x.timers.size,1);
 x.requests[0].resolve({ok:true,status:200,redirected:false,json:async()=>{throw Error('old decode');}});await old;
 assert(x.button.disabled);assert.match(x.status.textContent,/werden geprüft/);
 x.requests[1].resolve({ok:true,status:200,redirected:false,json:async()=>{throw Error('fresh decode');}});await fresh;
 assert(!x.button.disabled);assert.equal(x.timers.size,0);assert.equal(x.status.textContent,'Verbindung nicht bestätigt.');assert.equal(x.requests.length,2);
});
