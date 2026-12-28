'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const root=path.resolve(__dirname,'..','..'),source=fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const start=source.indexOf(' function bindNativeHermesSettings('),end=source.indexOf(' function openAppUtility(',start);
assert(start>=0&&end>start);const sectionSource=source.slice(start,end);
// Keep the shipped physical-host version boundary inside both extracted closures.
const ownerVersionStart=source.indexOf(' const directStockCoreVersion='),ownerVersionEnd=source.indexOf(' const borrowedReadRoutes=',ownerVersionStart);
assert(ownerVersionStart>=0&&ownerVersionEnd>ownerVersionStart);const ownerVersionSource=source.slice(ownerVersionStart,ownerVersionEnd);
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
 const messages=[];let releasePrepare,releaseCatalogue,releaseStatus,holdAttest=false,releaseAuth,denyAttest=false;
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
 const ctx={appUtility:utility,borrowedHost:()=>parentDoc.hidden?null:owner,attestOwningActor:async(_basis,current)=>{if(denyAttest){denyAttest=false;return false;}if(holdAttest){holdAttest=false;return new Promise(r=>releaseAuth=()=>r(current()));}return current();},document:parentDoc,location:{protocol},AbortController,TextEncoder,crypto:webcrypto,queueMicrotask,setTimeout,clearTimeout};
 vm.runInNewContext(sectionSource+'\nbindNativeHermesSettings',ctx)(utility,child,target);
 const done=async()=>{for(let i=0;i<100&&nodes.check.disabled;i++)await new Promise(r=>setImmediate(r));assert.equal(nodes.check.disabled,false);};
 const check=async()=>{nodes.check.fire('click');await done();};
 const prompt=()=>{nodes.prompt.value='Synthetic prompt';nodes.consent.checked=true;nodes.message.fire('submit');};
 return {nodes,utility,child,messages,done,check,prompt,basis,parentDoc,setOwner:v=>owner=v,setStatus:v=>status=v,setStatusModel:v=>statusModel=v,setCatalogueModels:v=>catalogueModels=v,setCatalogueStatus:v=>catalogueStatus=v,holdAttest:()=>holdAttest=true,denyNextAttest:()=>denyAttest=true,releaseAuth:()=>releaseAuth?.(),releasePrepare:()=>releasePrepare?.(),releaseCatalogue:()=>releaseCatalogue?.(),releaseStatus:()=>releaseStatus?.()};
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

test('failed fresh native status attestation retires former same-owner settings and requires an explicit new check',async()=>{
 const m=make();await m.check();m.nodes.catalogue.fire('click');await m.done();m.prompt();await m.done();
 assert(!m.nodes.message.hidden&&!m.nodes.catalogue.hidden&&!m.nodes.models.hidden&&!m.nodes.answer.hidden);
 m.nodes.prompt.value='Unsent synthetic draft';m.nodes.consent.checked=true;
 const before=m.messages.length;m.denyNextAttest();await m.check();
 assert.equal(m.messages.length,before,'failed current attestation must not dispatch a native operation');
 assert.match(m.nodes.status.textContent,/Hermes-Anschluss nicht bestätigt.*Keine automatische Wiederholung/);
 assert(m.nodes.message.hidden&&m.nodes.catalogue.hidden&&m.nodes.models.hidden&&m.nodes.answer.hidden,'failed current status must withdraw every previous offer and answer');
 assert.deepEqual(m.nodes.models.children,[]);assert.equal(m.nodes.answer.textContent,'');assert.equal(m.nodes.prompt.value,'');assert.equal(m.nodes.consent.checked,false);assert.equal(m.nodes.check.disabled,false);
 m.nodes.catalogue.fire('click');m.prompt();await m.done();assert.equal(m.messages.length,before,'hidden retired controls cannot dispatch');
 await m.check();assert.equal(m.messages.length,before+1);assert.equal(m.messages.at(-1).type,prefix+'status');assert(!m.nodes.message.hidden&&!m.nodes.catalogue.hidden&&m.nodes.models.hidden&&m.nodes.answer.hidden);
 m.nodes.catalogue.fire('click');await m.done();assert.equal(m.messages.length,before+2);assert.equal(m.messages.at(-1).type,prefix+'catalogue');assert(!m.nodes.models.hidden&&!m.nodes.message.hidden);
});
test('failed native status attestation consumes earlier catalogue evidence for a rejected alias',async()=>{
 const m=make();await m.check();m.setCatalogueModels(['other-model']);m.nodes.catalogue.fire('click');await m.done();assert(m.nodes.message.hidden);
 m.setCatalogueModels(['fixture-model']);m.nodes.catalogue.fire('click');await m.done();assert(m.nodes.message.hidden&&!m.nodes.models.hidden);
 const before=m.messages.length;m.denyNextAttest();await m.check();assert.equal(m.messages.length,before);assert(m.nodes.message.hidden);
 await m.check();assert.equal(m.messages.length,before+1);assert(m.nodes.message.hidden,'failed explicit status cannot leave previous catalogue evidence reusable');assert(!m.nodes.catalogue.hidden);
 m.nodes.catalogue.fire('click');await m.done();assert.equal(m.messages.length,before+2);assert(m.nodes.message.hidden);
 await m.check();assert.equal(m.messages.length,before+3);assert(!m.nodes.message.hidden);
 assert.deepEqual(m.messages.slice(before).map(x=>x.type),[prefix+'status',prefix+'catalogue',prefix+'status']);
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

test('Hermes setup only navigates from the current stock App and visible legacy settings',()=>{
 const html=fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/web/chat.html'),'utf8');
 assert.match(html.slice(html.indexOf('id="styx-hermes-legacy"'),html.indexOf('id="styx-hermes-native"')),/<button type="button" id="styx-hermes-apps" hidden disabled>PilotSuite-Konfiguration in Home Assistant öffnen<\/button>/);
 const part=(a,b)=>source.slice(source.indexOf(' function '+a+'('),source.indexOf(b,source.indexOf(' function '+a+'(')));
 const code=ownerVersionSource+part('borrowedAppFrame',' function retireBorrowedFacade(')+part('borrowedHost',' async function attestOwningActor(')+
  part('createBorrowedStateDelivery',' function directStockRegistry(')+part('bindHermesSetup',' function bindNativeHermesSettings(');
 function fixture(){
  const el=(props={})=>Object.assign(node(),{isConnected:true,removeEventListener(k){this.events.delete(k);}},props);
  const nav=[],slug='0d79c5e8_pilotsuite',location=new URL('https://ha.test/api/hassio_ingress/demo/'),target=new URL('chat#styx-settings',location);
  const panel={component_name:'app',url_path:slug,config:{addon:slug},require_admin:true};
  const conn=el({connected:true,socket:{readyState:1},sendMessagePromise(){assert.fail('unexpected request');}});
  const hass={panels:{[slug]:panel},connection:conn,user:{id:'a'.repeat(32),is_admin:true},config:{version:'2026.12.3'}};
  const root=el({shadowRoot:{},hass}),document=el(),top=el({document:el({querySelector:()=>root}),location:{origin:location.origin,pathname:'/'+slug,assign:path=>nav.push(path)}});
  const window=el({parent:top,top}),host=el({localName:'ha-panel-app',panel,shadowRoot:{querySelector:()=>window.frameElement}});
  window.frameElement=el({localName:'iframe',ownerDocument:top.document,contentWindow:window,contentDocument:document,getRootNode:()=>({host})});
  for(const node of [host,window.frameElement])Object.assign(node,{closest:()=>null,getClientRects:()=>[{}]});
  const button=el({hidden:true,disabled:true}),legacy=el({contains:v=>v===button}),settings=el({contains:v=>v===legacy});
  const child=el({body:{dataset:{chatProduct:'true'}},visibilityState:'visible',location:new URL(target),defaultView:el(),
   getElementById:id=>({'styx-hermes-apps':button,'styx-hermes-legacy':legacy,'styx-settings':settings})[id]});
  const frame=el({src:target.href,dataset:{psChatPanel:'true'},contentDocument:child,contentWindow:child.defaultView});
  child.defaultView.frameElement=frame;
  const appUtility={route:'chat',section:target.hash,dialog:el({open:true,contains:v=>v===frame}),frame};
  let tick;
  const ctx={window,document,location,appUtility,borrowedSlug:slug,ingressNative:true,setInterval:fn=>(tick=fn),clearInterval:()=>{tick=null}};
  const api=vm.runInNewContext(code+'\n;({borrowedAppFrame,borrowedHost,directStockHost,bindHermesSetup})',ctx),basis=api.borrowedHost();assert(basis);
  return {nav,button,child,frame,top,hass,conn,appUtility,host,ctx,tick:()=>tick?.(),path:api.borrowedAppFrame,borrowed:api.borrowedHost,direct:api.directStockHost,
   mount:()=>api.bindHermesSetup(appUtility,child,target,basis),click:(props={})=>button.fire('click',{...event(),button:0,...props})};
 }
 // Exercise the shipped version boundary, not a hardcoded VM permission override.
 const versions=fixture();for(const [version,legacy,stock] of [['2026.12.2',true,false],['2026.12.3',true,true],['2026.12.1',false,false],['2026.12.4',false,false],[undefined,false,false]]){
  versions.hass.config.version=version;assert.equal(!!versions.borrowed(),legacy);assert.equal(!!versions.direct(),stock);
 }
 const ok=fixture();ok.mount();assert(!ok.button.hidden&&!ok.button.disabled);ok.click({isTrusted:false});ok.click({ctrlKey:true});assert.deepEqual(ok.nav,[]);
 ok.click();assert.deepEqual(ok.nav,['/config/app/0d79c5e8_pilotsuite/config']);ok.appUtility.hermesCleanup();
 const losses=[m=>m.conn.connected=false,m=>m.hass.user.is_admin=false,m=>m.host.shadowRoot.querySelector=()=>null,
  m=>m.hass.panels['pilotsuite-zone']={component_name:'custom',url_path:'pilotsuite-zone',config:{pilotsuite_workspace_retired:true,
   _panel_custom:{name:'ps-native-workspace-retired',module_url:'/pilotsuite-single-action/workspace-retired-v1.js'}}},
  m=>m.top.document.hidden=true,m=>m.hass.connection={...m.conn},m=>m.conn.socket={readyState:1},m=>m.hass.user.id='b'.repeat(32),
  m=>m.host.closest=()=>({}),m=>m.ctx.window.frameElement.closest=()=>({}),
  m=>m.host.getClientRects=()=>[],m=>m.ctx.window.frameElement.getClientRects=()=>[],
  m=>m.frame.contentDocument={},m=>m.child.defaultView.frameElement={},m=>m.child.body.dataset.chatProduct='false',
  m=>m.appUtility.localStyx={},m=>m.appUtility.section='',m=>m.appUtility.dialog.open=false,m=>m.child.hidden=true,
  m=>m.child.body.dataset.styxNativeHermes='app-config',m=>m.child.location.hash='#chat-dialog',
  m=>m.child.location.search='?other',m=>m.appUtility.route='maintenance',m=>m.ctx.appUtility=null,m=>m.frame.hidden=true];
 for(const change of losses)for(const phase of ['before','click','tick']){
  const m=fixture();if(phase!=='before'){m.mount();assert(!m.button.hidden);}
  change(m);assert(m.path());if(phase==='before')m.mount();if(phase==='tick'){m.tick();assert(m.button.hidden);}
  m.click();assert(m.button.hidden&&m.button.disabled,phase+' '+change);assert.deepEqual(m.nav,[]);m.appUtility.hermesCleanup?.();
 }
 for(const target of ['source','panel'])for(const phase of ['before','click','tick']){
  const m=fixture(),outer=target==='source'?m.ctx.window.frameElement:m.host;
  if(phase!=='before'){m.mount();assert(!m.button.hidden&&!m.button.disabled);}
  const old=m.button.events.get('click');
  outer.hidden=true;
  if(phase==='before')m.mount();else if(phase==='click')m.click();else m.tick();
  assert(m.button.hidden&&m.button.disabled,target+' '+phase);
  outer.hidden=false;m.tick();m.click();old?.({...event(),button:0});
  assert(m.button.hidden&&m.button.disabled);assert.deepEqual(m.nav,[]);
  m.appUtility.hermesCleanup?.();
 }
 const lost=fixture();lost.mount();lost.top.document.hidden=true;lost.top.document.fire('visibilitychange');lost.top.document.hidden=false;lost.click();assert(lost.button.hidden);assert.deepEqual(lost.nav,[]);
 const gone=fixture();gone.mount();gone.conn.fire('disconnected');gone.tick();gone.click();assert(gone.button.hidden);assert.deepEqual(gone.nav,[]);
});


// The owning Settings shortcut must derive its witness through the existing
// physical stock host and actual navigation callbacks; a marker below exercises
// the dormant consumer only, never the release gate or an actual provider.
{
 const part=(start,end)=>{let a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert(a>=0&&b>a);return source.slice(a,b);};
const model=fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/web/workspace-model.js'),'utf8');
 const msource=model.slice(model.indexOf('  const PS_NATIVE_BUILD='),model.indexOf('  const roles = '));
const M=new Function(msource+';return {primaryView,nativeBuildDiagnosis,views,PS_NATIVE_BUILD}')();
const code=[
 ownerVersionSource,
 part(' function retireBorrowedFacade(', ' function beginBorrowedHost('),
 part(' function borrowedHost(', ' async function attestOwningActor('),
 part(' function settingsReturnOwner(', ' function enableDirectAppOverview('),
 part(' let appStockAttempt=', ' async function nativeAvailability('),
 part(' function createBorrowedStateDelivery(', ' function directStockRegistry('),
 part(' const appUtilityRoutes=', ' // Exact existing dialog receipt validation'),
 part(' function bindHermesSetup(', ' // The nested maintenance page reports'),
 part(' function closeAppUtility(', ' function bindHermesSetup('),
 part(' function openAppUtility(', ' const toggle='),
 part(' function navigate(', ' function route('),
 part(" document.addEventListener('click',event=>{\n  const a=event.target.closest('a'),href=", ' function keepRuleHistoryDraft('),
 part(" document.addEventListener('visibilitychange',()=>{\n  if(document.hidden){appRulesChooser=null;borrowedSettingsReturn=null;", " window.addEventListener('pagehide'")
].join('\n');
function walk({initial=true,mutate=null,afterOpen=null,marker=false,entry='settings',loadABA=false,foreignSaved=false,statusABA=false,visibilityABA=false,savedABA=false,childVisibility=false}={}){
 const nav=[],wire=[],trace=[],nodes={};let attestations=0;
 const stub=()=>{};
 function E(tag,text='',cls=''){return {tag,textContent:text,className:cls,dataset:{},hidden:false,disabled:false,children:[],attrs:new Map(),events:new Map(),isConnected:true,append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},elements:[],remove(){this.isConnected=false},setAttribute(k,v){this.attrs.set(k,v)},getAttribute(k){return this.attrs.get(k)??null},removeAttribute(k){this.attrs.delete(k)},addEventListener(k,fn){this.events.set(k,fn)},removeEventListener(k){this.events.delete(k)},focus(){},showModal(){this.open=true},close(){this.open=false},contains(x){return this.children.includes(x)},closest(){return null},getClientRects(){return [{}]}}}
 const B=(text,handler)=>Object.assign(E('button',text),{handler});const obj=props=>Object.assign(E('inert'),props);
 const location=new URL('https://fixture.invalid/api/hassio_ingress/demo/#ps-native-zones');
 const slug='0d79c5e8_pilotsuite',document=obj({body:E('body')});
 const descriptor={component_name:'app',url_path:slug,config:{addon:slug},require_admin:true};
 const conn=obj({connected:true,socket:{readyState:1},sendMessagePromise(packet){wire.push(packet);throw Error('no wire allowed');}});
 const hass={panels:{[slug]:descriptor},connection:conn,user:{id:'a'.repeat(32),is_admin:true},config:{version:'2026.12.3'}};
 const root=obj({shadowRoot:{},hass});
 const top=obj({document:obj({querySelector:()=>root}),location:{origin:location.origin,pathname:'/'+slug,assign:path=>nav.push(path)}});
 const window=obj({parent:top,top});
 const host=obj({localName:'ha-panel-app',panel:descriptor,shadowRoot:{querySelector:()=>window.frameElement}});
 window.frameElement=obj({localName:'iframe',ownerDocument:top.document,contentWindow:window,contentDocument:document,getRootNode:()=>({host})});
 const nativeFacade=initial?{panelContract:{borrowedOriginalOnly:true,mode:'native',legacy:false,nativeStatus:{version:M.PS_NATIVE_BUILD.version,protocol:M.PS_NATIVE_BUILD.protocol,backendBuild:M.PS_NATIVE_BUILD.backend}},user:{id:hass.user.id,is_admin:true},connection:{connected:true},retireBorrowed(){trace.push('retired');this.connection.connected=false}}:null;
 if(nativeFacade)assert.equal(M.nativeBuildDiagnosis(nativeFacade.panelContract.nativeStatus),'expected');
 const sidebar=obj({querySelectorAll:()=>[],contains:()=>false});
 const main=obj({classList:{add(){},remove(){}}}),nativeHost=obj({hidden:false});
 const ui=()=>obj({});
 const names={config:'Einstellungen'},prefs={},history={state:{},pushState(v){this.state=v},replaceState(v,_t,hash){this.state=v;if(hash)location.hash=hash}};
 const env={E,B,M,location,history,main,sidebar,document,window,localUtilities:true,nativeBase:location.origin+location.pathname,
 nativePanel:initial?obj({}):null,nativeFacade,view:initial?'native-zones':'config',borrowedSlug:slug,nativeRecovery:null,continueNativeRecovery:stub,
 nativeRoutes:{'native-zones':'zones'},borrowedReadRoutes:new Set(['native-zones','native-brain','native-styx','native-settings','native-rules','native-scenes']),
 borrowedAttempted:initial,borrowedGeneration:1,borrowedPending:null,borrowedSettingsReturn:null,appUtility:null,appRulesChooser:null,pendingDirectOverview:null,
 authReturnLocation:(_route,p)=>p,nativeLocation:()=>null,nativeConnecting:null,cancelNativeRecovery:stub,clearStockView:stub,retireDirectOriginal:stub,
 clearNativeZoneSidebar:stub,updateSwaggerHandoff:stub,updateMaintenanceAttestation:stub,closeChatLocalStyx:stub,returnFromChatLocalStyx:()=>false,syncNativeRender:stub,
 openNativeView:(_route)=>trace.push('return:'+env.borrowedAttempted),openNativeSwagger:stub,dirty:()=>false,URL,ingressNative:true,
 operatorPreview:false,productEvidence:false,canonical:true,context:ui(),cockpit:ui(),setup:ui(),docs:ui(),connectionSection:ui(),nativeHost,subtitle:ui(),title:ui(),
 names,prefs,$:ui,savePrefs:stub,clearGraphReturn:stub,render:stub,say:stub,updateConnectionSettings:stub,updateSceneEditorHandoff:stub,
 markNativeRoute:next=>env.view=next,zoneHistory:()=>null,markNativeZoneSidebar:stub,
 enableDirectAppOverview:stub,closeAppUtility:undefined,retireBorrowedFacade:undefined,
 setInterval:()=>1,clearInterval:()=>{},AbortController,queueMicrotask,setTimeout,clearTimeout,attestOwningActor:async()=>{attestations++;return false;},
 bindOwningStyxMeasurement:(_u)=>trace.push(['measurement',!!_u.chatOwnerBasis]),bindMaintenanceUpdate:stub,
 smallScreen:{matches:false},nav:obj({contains:()=>false})};
 // The existing source functions close over globals in this inert VM. No owner basis injected.
 const api=vm.runInNewContext(code+'\n;({navigate,openAppUtility,closeAppUtility,borrowedHost,settingsReturnOwner,current:()=>appUtility,saved:()=>borrowedSettingsReturn})',env);
 const globalVisibility=document.events.get('visibilitychange');assert(typeof globalVisibility==='function');
 const basis=api.borrowedHost();assert(basis&&basis.actor===hass.user.id&&basis.source===window.frameElement&&basis.panel===host);
 if(initial){assert(api.navigate('config'));assert.equal(env.view,'config');assert(!env.nativeFacade);assert(api.saved());assert.equal(api.saved().socket,conn.socket);}
 else location.hash='#ps-config';
 if(mutate)mutate({hass,conn,top,document,window,host});
 // Exact ordinary visible Settings link, through the actual delegated document click.
 const a=E('a','Styx');a.setAttribute('href',entry==='settings'?'chat#styx-settings':'chat');a.closest=selector=>entry==='settings'&&selector==='.ps-settings-intro'?{}:null;if(entry!=='settings')sidebar.contains=node=>node===a;
 const event={target:{closest:selector=>selector==='a'?a:null},preventDefault(){},stopImmediatePropagation(){}};
 document.events.get('click')(event);
 const utility=api.current();assert(utility&&utility.route==='chat'&&utility.section===(entry==='settings'?'#styx-settings':''));assert.equal(utility.frame.src,location.origin+location.pathname+'chat'+(entry==='settings'?'#styx-settings':''));if(afterOpen)afterOpen({hass,conn,top,document,window,host});
 const get=id=>nodes[id]??=obj({});
 const settings=get('styx-settings'),legacy=get('styx-hermes-legacy'),apps=get('styx-hermes-apps');legacy.hidden=marker;apps.hidden=apps.disabled=true;settings.contains=x=>x===legacy;legacy.contains=x=>x===apps;
 const nativeCheck=get('styx-hermes-native-check');nativeCheck.hidden=true;
 const child=obj({URL:utility.frame.src,body:{dataset:{chatProduct:'true',...(marker?{styxNativeHermes:'app-config'}:{})}},location:new URL(utility.frame.src),visibilityState:'visible',defaultView:obj({}),getElementById:get});
 utility.frame.contentDocument=child;utility.frame.contentWindow=child.defaultView;child.defaultView.frameElement=utility.frame;
 if(loadABA){
  const originalSocket=conn.socket;
  conn.socket={readyState:1};utility.frame.events.get('load')();
  assert(nativeCheck.hidden,'revoked owner denied at first actual child load');
  conn.socket=originalSocket;nativeCheck.hidden=true;utility.frame.events.get('load')();
 }else if(foreignSaved){
  const original=api.saved(),replacement=Object.freeze({...original});
  env.borrowedSettingsReturn=replacement;utility.frame.events.get('load')();
  assert.equal(api.saved(),replacement,'observed mismatch must not erase a different saved witness');
  nativeCheck.hidden=true;env.borrowedSettingsReturn=original;utility.frame.events.get('load')();
 }else if(visibilityABA||savedABA||childVisibility){
  utility.frame.events.get('load')();assert(!nativeCheck.hidden);
  const oldClick=nativeCheck.events.get('click'),localVisibility=document.events.get('visibilitychange');
  assert.notEqual(localVisibility,globalVisibility);
  if(visibilityABA){
   // Exact existing global handler retires the saved lineage before the bound handler runs.
   document.hidden=true;globalVisibility();assert.equal(api.saved(),null);localVisibility();
   document.hidden=false;globalVisibility();localVisibility();
  }else if(savedABA){
   const original=api.saved(),replacement=Object.freeze({...original});
   env.borrowedSettingsReturn=replacement;oldClick({isTrusted:true,preventDefault(){}});
   assert.equal(api.saved(),replacement,'retired utility cannot clear a different current witness');
   env.borrowedSettingsReturn=original;
  }else{
   const original=api.saved();child.visibilityState='hidden';child.events.get('visibilitychange')();
   child.visibilityState='visible';child.events.get('visibilitychange')();
   assert.equal(api.saved(),original);
  }
  oldClick({isTrusted:true,preventDefault(){}});
 }else if(statusABA){
  utility.frame.events.get('load')();assert(!nativeCheck.hidden);
  const oldClick=nativeCheck.events.get('click'),originalSocket=conn.socket;
  conn.socket={readyState:1};oldClick({isTrusted:true,preventDefault(){}});
  assert.match(get('styx-hermes-native-status').textContent,/Administrator-Sitzung nicht bestätigt/);
  conn.socket=originalSocket;
  oldClick({isTrusted:true,preventDefault(){}});
  nativeCheck.hidden=true;utility.frame.events.get('load')();
 }else utility.frame.events.get('load')();
 const result={initial,marker,hadOwner:!!api.borrowedHost(),nativeCheck:!nativeCheck.hidden,legacyLink:!apps.hidden,chatBasis:!!utility.chatOwnerBasis,savedAfterOpen:!!api.saved(),status:get('styx-hermes-native-status').textContent,wire:wire.length,attestations,trace};
 // Return from Styx without navigating out to the installed-Apps page.
 assert.deepEqual(nav,[]);
 api.closeAppUtility();assert(!api.current());assert.equal(wire.length,0);assert(api.navigate('native-zones'));result.returnAttempted=env.borrowedAttempted;assert.equal(wire.length,0);
 return result;
}
 test('Settings to legacy Styx retains exact navigation-only owner on normal Zones return',()=>{
  const r=walk();assert(r.legacyLink);assert(r.savedAfterOpen);assert.equal(r.returnAttempted,false);
  assert(!r.chatBasis&&!r.nativeCheck);assert.equal(r.wire,0);
  assert.deepEqual(r.trace,['retired',['measurement',false],'return:false']);
 });
 test('dormant native Hermes Settings entry uses only the prior exact owner, not the measurement owner',()=>{
  const r=walk({marker:true});assert(r.nativeCheck);assert(!r.legacyLink&&!r.chatBasis);assert(r.savedAfterOpen);assert.equal(r.returnAttempted,false);
  assert.equal(r.wire,0);assert.deepEqual(r.trace,['retired',['measurement',false],'return:false']);
 });
 test('observed physical loss retires exact Settings lineage through subsequent same-socket iframe load',()=>{
  const r=walk({marker:true,loadABA:true});assert(!r.nativeCheck&&!r.chatBasis);assert(!r.savedAfterOpen);assert.equal(r.returnAttempted,true);
  assert.equal(r.wire,0);assert.deepEqual(r.trace,['retired',['measurement',false],['measurement',false],'return:true']);
 });
 test('observed Settings-only trusted Hermes status owner loss stays retired through restore and reload',()=>{
  const r=walk({marker:true,statusABA:true});
  assert(!r.nativeCheck&&!r.chatBasis&&!r.savedAfterOpen);assert.equal(r.returnAttempted,true);
  assert.equal(r.wire,0);assert.equal(r.attestations,0,'restored old child cannot re-attest');
 });
 test('actual global visibility retirement must not reattest old Settings child after restore',()=>{
  const r=walk({marker:true,visibilityABA:true});assert.equal(r.attestations,0,'retired exact Settings owner cannot re-attest');
  assert(!r.savedAfterOpen&&!r.chatBasis);assert.equal(r.returnAttempted,true);assert.equal(r.wire,0);
 });
 test('same mounted Settings child cannot reattest after observed different saved witness',()=>{
  const r=walk({marker:true,savedABA:true});assert.equal(r.attestations,0);assert(!r.chatBasis);assert.equal(r.wire,0);
 });
 test('ordinary child-only visibility change preserves same current saved owner for deliberate check',()=>{
  const r=walk({marker:true,childVisibility:true});assert.equal(r.attestations,1,'same current saved owner may deliberately re-attest');
  assert(r.savedAfterOpen&&!r.chatBasis);assert.equal(r.wire,0);assert.equal(r.returnAttempted,false);
 });
 test('replacement saved witness is never erased by the retired Settings utility',()=>{
  const r=walk({marker:true,foreignSaved:true});assert(!r.nativeCheck&&!r.chatBasis);assert.equal(r.wire,0);
 });
 test('unowned direct Config, changed physical owner and unrelated chat retain denial',()=>{
  for(const opts of [{initial:false,marker:true},{marker:true,mutate:({conn})=>conn.socket={readyState:1}},
   {marker:true,mutate:({hass})=>hass.user.is_admin=false},{marker:true,afterOpen:({conn})=>conn.socket={readyState:1}},
   {marker:true,entry:'sidebar'}]){
   const r=walk(opts);assert(!r.nativeCheck&&!r.chatBasis&&!r.legacyLink);assert.equal(r.wire,0);
   if(opts.initial!==false)assert.equal(r.returnAttempted,true);
  }
  const r=walk({mutate:({conn})=>conn.socket={readyState:1}});
  assert(!r.legacyLink&&!r.savedAfterOpen);assert.equal(r.returnAttempted,true);
 });
}
