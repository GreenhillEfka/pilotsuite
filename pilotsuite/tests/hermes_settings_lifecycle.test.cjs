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
  addEventListener(event,cb){(events[event]??=[]).push(cb);},
  fetch(url,options){assert.equal(url,'api/v1/chat/hermes-models');const r={options};requests.push(r);return new Promise(resolve=>r.resolve=resolve);}
 });
 const button=byId('styx-hermes-test'),status=byId('styx-hermes-status'),neutral='Initial neutral catalogue status',issues=[];
 const fire=(event,data={})=>{for(const cb of events[event]??[])cb(data);};
 const route=hash=>{const old=location.hash;location.hash=hash;fire('hashchange',{oldURL:'https://fixture.invalid/'+old,newURL:'https://fixture.invalid/'+hash});};
 const send=()=>button.listeners.click();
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
