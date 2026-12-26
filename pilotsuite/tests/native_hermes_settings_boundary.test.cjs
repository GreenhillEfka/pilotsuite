'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const root=path.resolve(__dirname,'..','..'),source=fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const start=source.indexOf(' function bindNativeHermesSettings('),end=source.indexOf(' function openAppUtility(',start);
assert(start>=0&&end>start);const sectionSource=source.slice(start,end);
const prefix='pilotsuite_single_action/hermes_native_';
const event=()=>({isTrusted:true,preventDefault(){}});
function node(){return {hidden:false,value:'',checked:false,disabled:false,textContent:'',events:new Map(),elements:[],children:[],
 addEventListener(type,fn){this.events.set(type,fn);},fire(type,e=event()){this.events.get(type)?.(e);},reportValidity(){return true;},replaceChildren(...nodes){this.children=nodes;}};}
function make(mode='app-config',{protocol='https:',deferredPrepare=false,deferredCatalogue=false,deferredStatus=false,status='configured',adopted=true,legacyReply=false}={}){
 const ids=['status','check','catalogue','models','message','prompt','consent','answer'];
 const nodes=Object.fromEntries(ids.map(id=>[id,node()]));nodes.check.hidden=nodes.catalogue.hidden=nodes.models.hidden=nodes.message.hidden=true;
 nodes.message.elements=['prompt','consent'].map(id=>nodes[id]);
 const section=node(),target={origin:protocol+'//ha.test',pathname:'/api/hassio_ingress/fixture/chat'};
 const child=Object.assign(node(),{body:{dataset:mode?{styxNativeHermes:mode}:{}},location:{...target,hash:'#styx-settings'},visibilityState:'visible',defaultView:node(),createElement:()=>node(),getElementById(id){return id==='styx-hermes-native'?section:nodes[id.replace('styx-hermes-native-','')];}});
 const utility={route:'chat',localStyx:null,frame:{isConnected:true,hidden:false,contentDocument:child}};
 const parentDoc=Object.assign(node(),{hidden:false});
 const messages=[];let releasePrepare,releaseCatalogue,releaseStatus,holdAttest=false,releaseAuth;
 const receipt='b'.repeat(64),actor='fixture-actor',conn={};let statusModel='fixture-model',catalogueModels=['fixture-model','other-model'],catalogueStatus='connected';
 const response=data=>legacyReply?data:{...data,configuration:'app-options/1'};
 const statusReply=()=>response(status==='configured'?{status,model:statusModel}:{status});
 const catalogueReply=()=>response(catalogueStatus==='connected'?{status:catalogueStatus,models:[...catalogueModels]}:{status:catalogueStatus});
 const send=async message=>{
  messages.push({...message});
  switch(message.type){
   case prefix+'status':return deferredStatus?new Promise(r=>releaseStatus=()=>r(statusReply())):statusReply();
   case prefix+'catalogue':return deferredCatalogue?new Promise(r=>releaseCatalogue=()=>r(catalogueReply())):catalogueReply();
   case prefix+'prepare':return deferredPrepare?new Promise(r=>releasePrepare=()=>r(response({status:'prepared',receipt}))):response({status:'prepared',receipt});
   case prefix+'send':return response({status:'answered',provider:'hermes_agent',model:message.model,text:'<literal synthetic answer>',agent_side_effects_unknown:true});
   case prefix+'withdraw':return response({status:'withdrawn'});
   default:throw Error('unexpected native route');
  }
 };
 const basis={root:{hass:{callApi(){throw Error('no stock config flow or other HTTP action');}}},conn,send,actor};let owner=basis;utility.chatOwnerBasis=adopted?basis:null;
 const ctx={appUtility:utility,borrowedHost:()=>parentDoc.hidden?null:owner,attestOwningActor:async(_basis,current)=>{if(holdAttest){holdAttest=false;return new Promise(r=>releaseAuth=()=>r(current()));}return current();},document:parentDoc,location:{protocol},AbortController,TextEncoder,crypto:webcrypto,queueMicrotask,setTimeout,clearTimeout};
 vm.runInNewContext(sectionSource+'\nbindNativeHermesSettings',ctx)(utility,child,target);
 const done=async()=>{for(let i=0;i<100&&nodes.check.disabled;i++)await new Promise(r=>setImmediate(r));assert.equal(nodes.check.disabled,false);};
 const check=async()=>{nodes.check.fire('click');await done();};
 const prompt=()=>{nodes.prompt.value='Synthetic prompt';nodes.consent.checked=true;nodes.message.fire('submit');};
 return {nodes,utility,child,messages,done,check,prompt,basis,parentDoc,setOwner:v=>owner=v,setStatus:v=>status=v,setStatusModel:v=>statusModel=v,setCatalogueModels:v=>catalogueModels=v,setCatalogueStatus:v=>catalogueStatus=v,holdAttest:()=>holdAttest=true,releaseAuth:()=>releaseAuth?.(),releasePrepare:()=>releasePrepare?.(),releaseCatalogue:()=>releaseCatalogue?.(),releaseStatus:()=>releaseStatus?.()};
}
test('gate absent, foreign old mode, HTTP or untrusted events never dispatch',async()=>{
 for(const args of [[null],['ready'],['blocked'],['app-config',{protocol:'http:'}],['app-config',{adopted:false}]]){
  const m=make(...args);m.nodes.check.fire('click');await m.done();assert.deepEqual(m.messages,[]);assert(m.nodes.check.hidden);
 }
 const m=make();m.nodes.check.fire('click',{isTrusted:false,preventDefault(){}});await m.done();assert.deepEqual(m.messages,[]);
});
test('sole App configuration has no secret form or stock config mutation and no auto catalogue',async()=>{
 const html=fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/web/chat.html'),'utf8');
 const block=html.slice(html.indexOf('id="styx-hermes-native"'),html.indexOf('<h4>OpenAI</h4>'));
 assert.match(block,/Einstellungen → Apps → PilotSuite → Konfiguration/);assert.doesNotMatch(block,/type="password"|styx-hermes-native-config"|styx-hermes-native-ca"/);
 assert.doesNotMatch(sectionSource,/callApi|config\/config_entries\/flow|password|ca\.value/);
 const m=make();assert.deepEqual(m.messages,[]);await m.check();assert.deepEqual(m.messages,[{type:prefix+'status',configuration:'app-options/1'}]);assert.equal(m.nodes.message.hidden,false);assert.equal(m.nodes.catalogue.hidden,false);
 m.prompt();await m.done();
 assert.deepEqual(m.messages.map(x=>x.type),[prefix+'status',prefix+'prepare',prefix+'send',prefix+'withdraw']);
 const prep=m.messages[1],sent=m.messages[2];assert.deepEqual(Object.keys(prep).sort(),['configuration','confirmed_agent','model','request_id','text','type']);assert.equal(prep.model,'fixture-model');assert.equal(prep.text,'Synthetic prompt');assert.equal(prep.confirmed_agent,true);assert.match(prep.request_id,/^[a-f0-9]{32}$/);
 assert.deepEqual(sent,{...prep,type:prefix+'send',receipt:'b'.repeat(64)});assert.equal(m.nodes.answer.textContent,'<literal synthetic answer>');assert.equal(m.nodes.answer.hidden,false);
});
test('missing selection or manual disabled: explicit model list only, no automatic model selection or send',async()=>{
 for(const status of ['manual_disabled','model_unselected']){
  const m=make('app-config',{status});await m.check();assert.equal(m.nodes.message.hidden,true);assert.equal(m.nodes.catalogue.hidden,false);assert.equal(m.nodes.models.hidden,true);
  m.nodes.catalogue.fire('click');await m.done();assert.deepEqual(m.messages,[{type:prefix+'status',configuration:'app-options/1'},{type:prefix+'catalogue',configuration:'app-options/1'}]);
  assert.deepEqual(m.nodes.models.children.map(x=>x.textContent),['fixture-model','other-model']);assert.equal(m.nodes.message.hidden,true);
  m.prompt();await m.done();assert.equal(m.messages.length,2);
 }
 for(const status of ['not_configured','legacy_conflict','authority_unavailable','busy']){
  const m=make('app-config',{status});await m.check();assert(m.nodes.message.hidden&&m.nodes.catalogue.hidden);
  m.nodes.catalogue.fire('click');m.prompt();await m.done();assert.equal(m.messages.length,1);
 }
});
test('reported catalogue missing the configured alias retires manual send, keeps aliases and requires explicit fresh status',async()=>{
 const m=make();await m.check();assert(!m.nodes.message.hidden);
 m.setCatalogueModels(['other-model']);m.nodes.catalogue.fire('click');await m.done();
 assert.deepEqual(m.nodes.models.children.map(x=>x.textContent),['other-model']);assert(!m.nodes.models.hidden);
 assert(m.nodes.message.hidden,'a known absent configured alias cannot remain actionable');
 assert.match(m.nodes.status.textContent,/konfigurierte Modell-ID wird von Hermes nicht gemeldet/);
 assert.match(m.nodes.status.textContent,/Anschluss erneut anzeigen/);
 m.prompt();await m.done();assert.deepEqual(m.messages.map(x=>x.type),[prefix+'status',prefix+'catalogue']);
 // A later matching list alone must not resurrect the retired selection.
 m.setCatalogueModels(['fixture-model','other-model']);m.nodes.catalogue.fire('click');await m.done();assert(m.nodes.message.hidden);
 m.prompt();await m.done();assert.deepEqual(m.messages.map(x=>x.type),[prefix+'status',prefix+'catalogue',prefix+'catalogue']);
 // A current explicit status after correcting the App's alias is the only
 // authority for a fresh selected model. No automatic choice or send.
 m.setStatusModel('other-model');await m.check();assert(!m.nodes.message.hidden);
 m.setCatalogueModels(['other-model']);m.nodes.catalogue.fire('click');await m.done();assert(!m.nodes.message.hidden);
 assert.deepEqual(m.messages.map(x=>x.type),[prefix+'status',prefix+'catalogue',prefix+'catalogue',prefix+'status',prefix+'catalogue']);
 m.prompt();await m.done();assert.deepEqual(m.messages.map(x=>x.type),[prefix+'status',prefix+'catalogue',prefix+'catalogue',prefix+'status',prefix+'catalogue',prefix+'prepare',prefix+'send',prefix+'withdraw']);
 assert.equal(m.messages.find(x=>x.type===prefix+'prepare').model,'other-model');
 assert.equal(m.messages.find(x=>x.type===prefix+'send').model,'other-model');
});
test('unchanged known absent alias stays retired across bare status and latest catalogue must explicitly re-report it',async()=>{
 const m=make();await m.check();m.setCatalogueModels(['other-model']);m.nodes.catalogue.fire('click');await m.done();assert(m.nodes.message.hidden);
 await m.check();assert(m.nodes.message.hidden,'same configured alias still known absent after status');
 m.prompt();await m.done();assert(!m.messages.some(x=>x.type===prefix+'prepare'||x.type===prefix+'send'));
 m.child.location.hash='#chat-dialog';m.child.defaultView.fire('hashchange');m.child.location.hash='#styx-settings';m.child.defaultView.fire('hashchange');
 await m.check();assert(m.nodes.message.hidden,'same route retirement must not revive denied alias');
 m.setCatalogueModels(['fixture-model']);m.nodes.catalogue.fire('click');await m.done();assert(m.nodes.message.hidden);
 m.setCatalogueModels(['other-model']);m.nodes.catalogue.fire('click');await m.done();await m.check();assert(m.nodes.message.hidden,'a newer missing catalogue withdraws earlier positive evidence');
 m.setCatalogueModels(['fixture-model']);m.nodes.catalogue.fire('click');await m.done();assert(m.nodes.message.hidden);
 await m.check();assert(!m.nodes.message.hidden,'later reported alias followed by fresh status can admit');
 m.prompt();await m.done();assert.equal(m.messages.filter(x=>x.type===prefix+'send').length,1);
});
test('valid empty catalogue is definitive absence; a bare status cannot revive the configured alias, auth failure is not absence',async()=>{
 const m=make();await m.check();m.setCatalogueStatus('no_models');m.nodes.catalogue.fire('click');await m.done();assert(m.nodes.message.hidden);assert.match(m.nodes.status.textContent,/Keine Modell-ID gemeldet/);
 await m.check();assert(m.nodes.message.hidden,'typed valid empty catalogue must remember denied configured alias');
 m.prompt();await m.done();assert(!m.messages.some(x=>x.type===prefix+'prepare'||x.type===prefix+'send'));
 m.setCatalogueStatus('connected');m.setCatalogueModels(['fixture-model']);m.nodes.catalogue.fire('click');await m.done();assert(m.nodes.message.hidden);
 await m.check();assert(!m.nodes.message.hidden);
 for(const status of ['auth_failed','tls_untrusted','unavailable']){
  const n=make();await n.check();n.setCatalogueStatus(status);n.nodes.catalogue.fire('click');await n.done();assert(n.nodes.message.hidden);
  await n.check();assert(!n.nodes.message.hidden,'unverified catalogue must not manufacture definitive absence');
 }
});
test('positive catalogue evidence for rejected alias is consumed by the next deliberate status, never reused for a different alias or failed status',async()=>{
 const m=make();await m.check();m.setCatalogueModels(['other-model']);m.nodes.catalogue.fire('click');await m.done();
 m.setCatalogueModels(['fixture-model']);m.nodes.catalogue.fire('click');await m.done();
 m.setStatusModel('other-model');await m.check();assert(!m.nodes.message.hidden);
 m.setStatusModel('fixture-model');await m.check();assert(m.nodes.message.hidden,'unrelated status must consume positive evidence, not leave it reusable');
 m.nodes.catalogue.fire('click');await m.done();m.setStatus('authority_unavailable');await m.check();assert(m.nodes.message.hidden);
 m.setStatus('configured');await m.check();assert(m.nodes.message.hidden,'failed status must also consume exact earlier catalogue evidence');
 m.nodes.catalogue.fire('click');await m.done();assert(m.nodes.message.hidden);await m.check();assert(!m.nodes.message.hidden);
});
test('switching explicitly configured aliases cannot forget another known absent alias in this route',async()=>{
 const m=make();await m.check();m.setCatalogueModels(['other-model']);m.nodes.catalogue.fire('click');await m.done();assert(m.nodes.message.hidden);
 m.setStatusModel('other-model');await m.check();assert(!m.nodes.message.hidden,'different explicit configured alias may use the existing status proof');
 m.setCatalogueModels(['third-model']);m.nodes.catalogue.fire('click');await m.done();assert(m.nodes.message.hidden);
 m.setStatusModel('fixture-model');await m.check();assert(m.nodes.message.hidden);
 m.prompt();await m.done();assert(!m.messages.some(x=>x.type===prefix+'send'));
 m.setCatalogueModels(['fixture-model']);m.nodes.catalogue.fire('click');await m.done();assert(m.nodes.message.hidden);await m.check();assert(!m.nodes.message.hidden);
});
test('route-local rejected alias bound fails closed rather than forgetting known absent choices',async()=>{
 const m=make();m.setCatalogueModels(['available-model']);
 for(let i=0;i<65;i++){
  m.setStatusModel('synthetic-model-'+i);await m.check();assert(!m.nodes.message.hidden);
  m.nodes.catalogue.fire('click');await m.done();assert(m.nodes.message.hidden);
 }
 m.setStatusModel('new-model');await m.check();assert(m.nodes.message.hidden,'overflow requires a matching explicit catalogue');
 m.prompt();await m.done();assert(!m.messages.some(x=>x.type===prefix+'prepare'||x.type===prefix+'send'));
 m.setCatalogueModels(['new-model']);m.nodes.catalogue.fire('click');await m.done();assert(m.nodes.message.hidden);
 await m.check();assert(!m.nodes.message.hidden); // explicit positive list + status, never automatic send
});
test('leaving held prepare revokes exact receipt; no send; same child fresh status allows fresh prompt',async()=>{
 const m=make('app-config',{deferredPrepare:true});await m.check();m.prompt();
 for(let i=0;i<100&&!m.messages.some(x=>x.type===prefix+'prepare');i++)await new Promise(r=>setImmediate(r));
 m.child.location.hash='#chat-dialog';m.child.defaultView.fire('hashchange');m.releasePrepare();
 for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));
 assert(!m.messages.some(x=>x.type===prefix+'send'));assert(m.messages.some(x=>x.type===prefix+'withdraw'));assert(m.nodes.answer.hidden);
 m.child.location.hash='#styx-settings';m.child.defaultView.fire('hashchange');await m.check();assert(!m.nodes.message.hidden);assert(m.nodes.message.elements.every(el=>!el.disabled));
 m.prompt();for(let i=0;i<100&&m.messages.filter(x=>x.type===prefix+'prepare').length!==2;i++)await new Promise(r=>setImmediate(r));
 m.releasePrepare();await m.done();assert.equal(m.messages.filter(x=>x.type===prefix+'send').length,1);
});
test('held explicit catalogue or status leaves no late result, requires deliberate new same-owner check',async()=>{
 for(const field of ['deferredCatalogue','deferredStatus']){
  const m=make('app-config',{[field]:true});
  if(field==='deferredCatalogue'){await m.check();m.nodes.catalogue.fire('click');}else m.nodes.check.fire('click');
  for(let i=0;i<100&&m.messages.length<(field==='deferredCatalogue'?2:1);i++)await new Promise(r=>setImmediate(r));
  m.child.location.hash='#chat-dialog';m.child.defaultView.fire('hashchange');if(field==='deferredCatalogue')m.releaseCatalogue();else m.releaseStatus();
  for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));assert(m.nodes.models.hidden&&m.nodes.message.hidden);assert(!m.messages.some(x=>x.type===prefix+'send'));
  m.child.location.hash='#styx-settings';m.child.defaultView.fire('hashchange');const before=m.messages.length;assert.equal(m.messages.length,before);
  m.nodes.check.fire('click');if(field==='deferredStatus'){for(let i=0;i<100&&m.messages.length===before;i++)await new Promise(r=>setImmediate(r));m.releaseStatus();}
  await m.done();assert.equal(m.messages.length,before+1);
 }
});
test('former actor model/status cannot send or catalogue through replacement owner',async()=>{
 const m=make();await m.check();const oldCount=m.messages.length;
 m.setOwner({...m.basis,actor:'foreign',conn:{}});m.prompt();await m.done();assert.equal(m.messages.length,oldCount);assert(m.nodes.message.hidden);
 m.nodes.catalogue.fire('click');await m.done();assert.equal(m.messages.length,oldCount);
 await m.check();assert.equal(m.messages.length,oldCount);assert(m.nodes.message.hidden); // new actor requires a newly adopted native host/chat document
 const fresh=make();await fresh.check();fresh.prompt();await fresh.done();assert.equal(fresh.messages.filter(x=>x.type===prefix+'send').length,1);
});
test('held attestation before explicit prompt/cat only same owner, no late dispatch',async()=>{
 const m=make();await m.check();m.holdAttest();m.prompt();
 m.parentDoc.hidden=true;m.parentDoc.fire('visibilitychange');m.releaseAuth();for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));
 assert.deepEqual(m.messages,[{type:prefix+'status',configuration:'app-options/1'}]);assert(m.nodes.message.hidden);
 m.parentDoc.hidden=false;await m.check();assert(!m.nodes.message.hidden);
});

test('old native status reply cannot grant a manual message or catalogue in new App configuration view',async()=>{const m=make('app-config',{legacyReply:true});await m.check();assert(m.nodes.message.hidden&&m.nodes.catalogue.hidden);m.prompt();await m.done();assert.deepEqual(m.messages,[{type:prefix+'status',configuration:'app-options/1'}]);});
