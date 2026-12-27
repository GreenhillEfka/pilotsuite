'use strict';
// Synthetic owning frame, actual extracted App handlers. Never touches an HA service.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=name=>fs.readFileSync(path.join(__dirname,'../pilotsuite/web',name),'utf8');
const html=source('maintenance.html'),js=source('workspace.js'),childJs=source('maintenance.js');
const M=require('../pilotsuite/web/workspace-model.js');
const installed='0.1.0-alpha.9',latest='0.1.0-alpha.10',id='update.renamed',reported='2026-12-25T10:11:12.123456+00:00';
function slice(s,first,last){
 const a=s.indexOf(first),b=s.indexOf(last,a);assert(a>=0&&b>a,first);return s.slice(a,b);
}
test('update button is initially hidden by the versions, same-tab management fallback stays',()=>{
 assert.match(html,/<button[^>]+id="maintenance-app-update"[^>]* hidden/);
 assert(html.indexOf('id="maintenance-store-latest"')<html.indexOf('id="maintenance-app-update"'));
 assert(html.indexOf('id="maintenance-app-update"')<html.indexOf('id="maintenance-native-version"'));
 assert.match(html,/<a id="native-install"[^>]+target="_top"/);
 assert.match(js,/maintenanceOwnerBasis=settingsReturnOwner\('config'\)/);
 assert.match(js,/bindMaintenanceUpdate\(appUtility,child,target\)/);
 assert.match(js,/current\.maintenanceCleanup\?\.\(\)/);
});
function setup({owner=true,actor=true,build='expected',section='#maintenance-updates',change,helper='opened',pause=false,integrated=false}={}){
 const target=new URL('https://fixture.invalid/api/hassio_ingress/fixture/maintenance#maintenance-updates');
 const node=()=>Object.assign(new EventTarget(),{dataset:{},attrs:{},isConnected:true,getClientRects:()=>[{}],
  setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]}});
 const elements=new Map(),byId=key=>{if(!elements.has(key))elements.set(key,node());return elements.get(key);};
 const button=byId('maintenance-app-update'),status=byId('maintenance-app-update-status');button.hidden=true;
 const child=Object.assign(node(),{getElementById:byId,visibilityState:'visible',location:target}),document=node();
 const frame=Object.assign(node(),{contentDocument:child,dataset:{psMaintenancePanel:'true'}});
 const parent=Object.assign(node(),{location:{href:'https://fixture.invalid/0d79c5e8_pilotsuite',pathname:'/0d79c5e8_pilotsuite'}});
 const appUtility={dialog:node(),frame,route:'maintenance',section},calls=[],opens=[],versions=[],checks=[];
 const proof={schema:'pilotsuite/native-store-original/1',entity:id,registry_id:'a'.repeat(32),installed_version:installed,latest_version:latest,features:29,reported,context:'context1'};
 const store={source:'ha_update_entity',entity_id:id,installed_version:installed,latest_version:latest,state:'available'};
 const reply={core_version:'2026.12.3',runtime_attested:true,native_entry:true,native_protocol:M.nativeBuild.protocol,integration_version:M.nativeBuild.version,native_backend_build:M.nativeBuild.backend,app_store_entry:store,app_store_original:proof};
 const sample={entity_id:id,state:'on',context:{id:'context1'},last_updated:reported,attributes:{installed_version:installed,latest_version:latest,in_progress:false,supported_features:29}};
 const registry={entity_id:id,platform:'hassio'},root={hass:{states:{[id]:sample},entities:{[id]:registry}}};
 let resume,monitor,stopped=false,activeActor=actor;
 const basis={parent,source:node(),panel:node(),root,version:reply.core_version,parentDoc:node(),conn:node(),actor:'a'.repeat(32),socket:{},send:async request=>{
  calls.push(request);assert.deepEqual(request,{type:'pilotsuite_single_action/workspace_diagnostics'});
  if(pause==='initial'&&calls.length===1||pause===true&&calls.length===2)await new Promise(resolve=>{resume=resolve});return structuredClone(reply);
 }};
 let live={...basis};appUtility.maintenanceOwnerBasis=owner?basis:null;
 const data={version:installed,update:{source:'home_assistant_apps',store_entry:{...store}}};
 const setVersions=()=>{byId('maintenance-version').textContent=data.version;byId('maintenance-store-installed').textContent=data.update.store_entry.installed_version;byId('maintenance-store-latest').textContent=data.update.store_entry.latest_version;};
 const context={data,reply,sample,registry,live,store,proof,basis};change?.(context);setVersions();
 const env={document,window:node(),appUtility,borrowedSlug:'0d79c5e8_pilotsuite',borrowedHost:()=>live,M:build==='expected'?M:{nativeBuildDiagnosis:()=>build},
  updateMaintenanceAttestation(){versions.push(appUtility.maintenanceStatus)},
  attestOwningActor:async(b,current)=>b===basis&&current()&&activeActor,
  createBorrowedStateDelivery(current){return {join(valid,_,retire){monitor=()=>{if(!current()||!valid())retire()};return {stop(){stopped=true}}},stop(){stopped=true}}},
  loadAppNativePanel:async()=>{},customElements:{get:()=>helper?{openAppOwnedOriginalHost:async args=>{opens.push(args);assert(args.current());return helper}}:{}}};
 if(integrated){
  // Use the shipped owning host, actor, attestation and dialog closures with an inert HA tree.
  const view=env.window,location=new URL('./',target),slug=env.borrowedSlug;
  const panel={component_name:'app',url_path:slug,config:{addon:slug},require_admin:true};
  const prev=basis.send;
  basis.send=async request=>{
   if(request.type!=='auth/current_user')return prev(request);
   assert.deepEqual(request,{type:'auth/current_user'});checks.push('actor');return {id:basis.actor,is_admin:true};
  };
  const attest=async(url,options)=>{
   assert.equal(url.href,location.href+'api/v1/app-host-session');
   assert.equal(options.method,'POST');assert.equal(options.headers['X-PilotSuite-Expected-Actor'],basis.actor);
   checks.push('ingress');return {status:200,ok:true,headers:{get:()=> 'application/json'},json:async()=>({status:'available'})};
  };
  let modal=null;Object.assign(view,{parent,top:parent,frameElement:basis.source});
  Object.assign(parent,{location:new URL(parent.location.href),document:basis.parentDoc,history:{state:null},CustomEvent});
  Object.assign(basis.conn,{connected:true,socket:basis.socket,sendMessagePromise:basis.send});basis.socket.readyState=1;
  Object.assign(root.hass,{connection:basis.conn,user:{id:basis.actor,is_admin:true},panels:{[slug]:panel},config:{version:basis.version}});
  Object.assign(root,{isConnected:true,shadowRoot:{querySelector:()=>modal}});basis.parentDoc.querySelector=()=>root;
  Object.assign(basis.panel,{localName:'ha-panel-app',panel,shadowRoot:{querySelector:()=>basis.source}});
  Object.assign(basis.source,{localName:'iframe',ownerDocument:basis.parentDoc,contentDocument:document,contentWindow:view,getRootNode:()=>({host:basis.panel})});
  basis.source.addEventListener('hass-more-info',event=>{
   opens.push(event.detail);modal={_entityId:event.detail.entityId,shadowRoot:{querySelector:()=>({})}};
  });
  const real=new Function('window','document','location','ingressNative','borrowedSlug','fetch','nativeBase',
   slice(js,' const directStockCoreVersion=',' const borrowedReadRoutes=')+
   slice(js,' function borrowedHost(',' function retireDirectOriginal(')+';return {borrowedHost,attestOwningActor}')(view,document,location,true,slug,attest,location);
  Object.assign(env,real);appUtility.maintenanceOwnerBasis=real.borrowedHost();assert(appUtility.maintenanceOwnerBasis);
  // Drive the actual delivery tick without timers or a real subscription.
  env.createBorrowedStateDelivery=new Function('setInterval','clearInterval',
   slice(js,' function createBorrowedStateDelivery(',' function directStockRegistry(')+';return createBorrowedStateDelivery;')(
    fn=>{monitor=fn;return fn},fn=>{if(monitor===fn)monitor=null});
  env.updateMaintenanceAttestation=new Function('appUtility','nativeFacade','M',
   slice(js,' function updateMaintenanceAttestation(',' function updateConnectionSettings(')+';return updateMaintenanceAttestation;')(appUtility,null,M);
  const zone=source('app-panel/zone-v27.js');
  env.customElements.get=()=>({openAppOwnedOriginalHost:new Function(slice(zone,'async function openAppOwnedOriginalHost(','// Reuse only the exact')+';return openAppOwnedOriginalHost;')()});
 }
 const refresh=new Function('document','window','byId','data','busy','explicit',slice(childJs,'  function publishMaintenanceRead(','  function lock(')+';publishMaintenanceRead(explicit);');
 const publish=(busy=false,explicit=false)=>refresh(child,{frameElement:frame},byId,data,busy,explicit);
 publish();
 const bind=new Function(...Object.keys(env),slice(js,' function bindMaintenanceUpdate(',' function openAppUtility(')+';return bindMaintenanceUpdate;')(...Object.values(env));
 bind(appUtility,child,target);
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 return {...context,host:env.borrowedHost,child,frame,button,status,opens,calls,checks,versions,appUtility,flush,publish,deny:()=>{activeActor=false},
  release:()=>resume?.(),tick:()=>monitor?.(),stop:()=>appUtility.maintenanceCleanup?.(),click:()=>button.onclick?.({isTrusted:true})};
}
test('the one verified update opens exactly the owning original after explicit recheck',async()=>{
 const x=setup();try{
  await x.flush();assert.equal(x.button.hidden,false);assert(x.button.textContent.includes(latest));
  assert.equal(x.versions.at(-1).version,M.nativeBuild.version);assert.equal(x.calls.length,1);assert.equal(x.opens.length,0);
  await x.button.onclick({isTrusted:false});assert.equal(x.calls.length,1);
  await Promise.all([x.click(),x.click()]);assert.equal(x.opens.length,1);assert.equal(x.opens[0].entity,id);
  assert.equal(x.calls.length,2);assert.equal(x.opens[0].operation.origin,x.button);
  assert(!/installiert|gestartet/.test(x.status.textContent));
 }finally{x.stop()}
});
test('unverified owners, denied actor, unsupported host and different build keep fallback',async()=>{
 for(const options of [{owner:false},{actor:false},{helper:null},{build:'different'},{section:'#maintenance-backups'}]){
  const x=setup(options);try{await x.flush();assert(x.button.hidden);await x.click();assert.equal(x.opens.length,0)}finally{x.stop()}
 }
});
test('current, installing, skipped, ambiguous, stale, mismatched, malformed and downgrade denied',async()=>{
 const changeVersion=value=>({data,store,sample,proof})=>{for(const row of [data.update.store_entry,store,sample.attributes,proof])row.latest_version=value};
 for(const change of [changeVersion(installed),changeVersion('0.1.0-alpha.8'),changeVersion('invalid'),
  x=>x.data.update.source='local_test_package',x=>x.data.version='0.0.9',x=>x.data.update.store_entry.state='installing',
  x=>x.data.update.store_entry.state='unknown',x=>x.data.update.store_entry.state='skipped',x=>x.data.rescue_mode=true,
  x=>delete x.reply.app_store_original,x=>x.reply.runtime_attested=false,x=>x.reply.core_version='unsupported',
  x=>x.store.entity_id='update.other',x=>x.store.state='current',x=>x.proof.registry_id='invalid',x=>x.proof.features=0,
  x=>x.registry.platform='other',x=>x.registry.hidden=true,x=>x.sample.state='off',x=>x.sample.attributes.in_progress=true,
  x=>x.sample.attributes.assumed_state=true,x=>x.sample.attributes.restored=true,x=>x.sample.context.id='different',
  x=>x.sample.last_updated='2026-12-25T10:11:13Z',x=>x.sample.attributes.skipped_version=latest]){
  const x=setup({change});try{await x.flush();assert(x.button.hidden,String(change));await x.click();assert.equal(x.opens.length,0)}finally{x.stop()}
 }
});
test('new actor/socket, withdrawn proof or changed reference cannot open the original',async()=>{
 for(const mutate of [x=>x.live.actor='b'.repeat(32),x=>x.live.socket={},x=>x.deny(),x=>x.frame.contentDocument=null,
  x=>x.proof.registry_id='b'.repeat(32),x=>x.proof.latest_version='0.1.0-alpha.11',x=>delete x.reply.app_store_original,
  x=>x.registry.disabled=true,x=>x.sample.attributes.in_progress=5,x=>x.sample.state='off',x=>x.child.visibilityState='hidden']){
  const x=setup();try{await x.flush();assert(!x.button.hidden);mutate(x);x.tick();await x.click();assert.equal(x.opens.length,0);assert(x.button.hidden,String(mutate))}finally{x.stop()}
 }
});
test('late click verification is retired on replacement, visibility loss, disconnect and utility close',async()=>{
 for(const invalidate of [x=>x.publish(true),x=>x.stop(),x=>x.basis.conn.dispatchEvent(new Event('disconnected')),x=>{x.child.visibilityState='hidden';x.child.dispatchEvent(new Event('visibilitychange'))}]){
  const x=setup({pause:true});try{await x.flush();const pending=x.click();await x.flush();assert.equal(x.calls.length,2);
   invalidate(x);x.release();await pending;assert(x.button.hidden);assert.equal(x.opens.length,0)}finally{x.stop()}
 }
});

test('conflicting optional registry identity, changed package build and unknown dialog outcome deny',async()=>{
 for(const change of [x=>x.registry.registry_id='f'.repeat(32),x=>x.registry.unique_id='other_version_latest',
  x=>x.reply.native_entry=false,x=>x.reply.native_backend_build='f'.repeat(64),x=>x.proof.context=['context1']]){
  const x=setup({change});try{await x.flush();assert(x.button.hidden,String(change));assert.equal(x.opens.length,0)}finally{x.stop()}
 }
 const x=setup({helper:'uncertain'});try{await x.flush();await x.click();assert(x.button.hidden);
  assert.equal(x.opens.length,1);assert(!/Originaldialog geöffnet/.test(x.status.textContent));}finally{x.stop()}
});

test('actual owning host, actor and packaged HA dialog adapter dispatch only one exact original',async()=>{
 const x=setup({integrated:true});try{
  await x.flush();assert(!x.button.hidden);assert.equal(x.frame.dataset.psNativeVersion,M.nativeBuild.version);
  assert.equal(x.frame.dataset.psNativeBuildState,'expected');assert.deepEqual(x.opens,[]);
  await x.click();assert.deepEqual(x.opens,[{entityId:id}]);assert.equal(x.calls.length,2);
  assert.deepEqual(x.checks,['ingress','actor','ingress','actor']);
  assert.match(x.status.textContent,/Originaldialog geöffnet/);
  assert(!JSON.stringify(x.frame.dataset).includes(id));
 }finally{x.stop()}
});

const renderNative=new Function('window','byId',slice(childJs,'  const versionString=',"  document.addEventListener('ps-native-attestation'")+
 ';renderNativeAttestation();');
const sameIdMismatch='Backend-ID stimmt überein · Native Version oder Protokoll weicht ab · Frontend nicht geprüft';
for(const [name,fields,label,eligible] of [
 ['version only',{integration_version:M.nativeBuild.version==='0.1.10'?'0.1.9':'0.1.10'},sameIdMismatch,false],
 ['protocol only',{native_protocol:M.nativeBuild.protocol===2?3:2},sameIdMismatch,false],
 ['different ID',{native_backend_build:'f'.repeat(64)},'Nativer Backend-Build weicht ab · Alter nicht belegt',false],
 ['no ID',{native_backend_build:null},'Nativer Backend-Build nicht bestätigt · Frontend nicht geprüft',false],
 ['full match',{},'Nativer Backend-Build entspricht der App-Erwartung · Frontend nicht geprüft',true]
])test('maintenance build wording and original eligibility: '+name,async()=>{
 const x=setup({integrated:true,change:({reply})=>Object.assign(reply,fields)});
 try{
  await x.flush();
  const get=x.child.getElementById,actual=x.reply.native_backend_build;
  renderNative({frameElement:x.frame},get);
  assert.equal(get('maintenance-native-version').textContent,name==='version only'?
   'Geladen '+fields.integration_version+' · Diese App erwartet '+M.nativeBuild.version:
   M.nativeBuild.version+' · native Laufzeit bestätigt');
  const build=get('maintenance-native-build');
  assert.equal(build.textContent,label+(actual?' · '+actual.slice(0,12):''));
  assert.equal(build.title,actual?'Backend: '+actual+' · Erwartet: '+M.nativeBuild.backend+' · Frontend nicht geprüft':'');
  assert.equal(x.button.hidden,!eligible);
  if(!eligible)await x.click();
  assert.equal(x.calls.length,1);assert.deepEqual(x.opens,[]);
 }finally{x.stop()}
});

test('the control opens the HA dialog for a changeable offer, only the HA click starts installation',async()=>{
 const x=setup();try{
  await x.flush();
  assert.equal(x.button.textContent,'App-Update in Home Assistant öffnen · Angebot '+latest);
  assert.match(x.status.textContent,/Originaldialog/);
  assert.match(x.status.textContent,/Angebot kann sich ändern/);
  assert.match(x.status.textContent,/Erst dein Klick auf „Update“.*startet die App-Installation/);
  assert.match(x.status.textContent,/Sicherung nur für die PilotSuite-App/);
  assert.equal(x.opens.length,0);
  await x.click();
  assert.match(x.status.textContent,/Originaldialog geöffnet/);
  assert.match(x.status.textContent,/Erst dein Klick auf „Update“.*startet die App-Installation/);
  assert(!x.status.textContent.includes(latest));
 }finally{x.stop()}
});

const replaceRow=x=>{x.basis.root.hass.entities[id]={...x.registry}};
const replaceRegistry=x=>{x.basis.root.hass.entities={...x.basis.root.hass.entities}};
for(const [kind,replace] of [['compact row',replaceRow],['registry container',replaceRegistry],
 ['registry marker',x=>{x.registry.device_id='rebound'}],['same-value update State',x=>{x.basis.root.hass.states[id]={...x.sample}}]]){
 test(kind+' replacement before click cannot reuse a compact Store offer',async()=>{
  const x=setup({integrated:true});try{
   await x.flush();assert(!x.button.hidden);
   const read=JSON.stringify(x.reply);replace(x);assert.equal(JSON.stringify(x.reply),read);
   await x.click();assert.equal(x.opens.length,0);assert(x.button.hidden);
  }finally{x.stop()}
 });
 test(kind+' replacement during same-proof recheck must not dispatch hass-more-info',async()=>{
  const x=setup({integrated:true,pause:true});try{
   await x.flush();const pending=x.click();await x.flush();assert.equal(x.calls.length,2);
   replace(x);x.tick();x.release();await pending;
   assert.equal(x.opens.length,0);assert(x.button.hidden);
  }finally{x.stop()}
 });
}
test('an awaited reply cannot reuse a different compact row, State or owner even before the next delivery tick',async()=>{
 for(const replace of [replaceRow,replaceRegistry,x=>{x.basis.root.hass.states[id]={...x.sample}},
  x=>{x.basis.root.hass.user.id='b'.repeat(32)},x=>{x.basis.conn.socket={readyState:1}}]){
  const x=setup({integrated:true,pause:true});try{
   await x.flush();const pending=x.click();await x.flush();assert.equal(x.calls.length,2);
   replace(x);x.release();await pending;
   assert.equal(x.opens.length,0);assert(x.button.hidden);
  }finally{x.stop()}
 }
});
test('the initial diagnosis cannot adopt a replacement registry while awaiting its first proof',async()=>{
 const x=setup({integrated:true,pause:'initial'});try{
  await x.flush();assert.equal(x.calls.length,1);assert(x.button.hidden);
  replaceRegistry(x);x.release();await x.flush();assert(x.button.hidden);assert.equal(x.opens.length,0);
 }finally{x.stop()}
});
test('in-place loss of optional IDs, foreign ID, and observed replacement followed by return fail closed',async()=>{
 const x=setup({change:y=>{y.registry.registry_id=y.proof.registry_id}});try{
  await x.flush();assert(!x.button.hidden);delete x.registry.registry_id;await x.click();assert.equal(x.opens.length,0);
 }finally{x.stop()}
 const y=setup({change:z=>{z.registry.id='f'.repeat(32)}});try{await y.flush();assert(y.button.hidden)}finally{y.stop()}
 const z=setup();try{
  await z.flush();const original=z.button.onclick;replaceRow(z);z.tick();z.basis.root.hass.entities[id]=z.registry;
  await original({isTrusted:true});assert.equal(z.opens.length,0);assert(z.button.hidden);
 }finally{z.stop()}
});
test('a change to unrelated HA States keeps the exact update row available',async()=>{
 const x=setup({integrated:true});try{
  await x.flush();const h=x.basis.root.hass;h.states={...h.states,'light.other':{state:'on'}};x.tick();
  await x.click();assert.deepEqual(x.opens,[{entityId:id}]);
 }finally{x.stop()}
});

test('held recheck, observed compact row replacement and return require a deliberate new status read',async()=>{
 const x=setup({integrated:true,pause:true});try{
  await x.flush();const staleButton=x.button.onclick;
  const pending=x.click();await x.flush();assert.equal(x.calls.length,2);
  replaceRow(x);x.tick();x.basis.root.hass.entities[id]=x.registry;
  x.release();await pending;assert.equal(x.opens.length,0);assert(x.button.hidden);
  await staleButton({isTrusted:true});x.publish(false);await x.flush();
  assert.equal(x.calls.length,2);assert(x.button.hidden);assert.equal(x.opens.length,0);
  replaceRow(x);x.publish(false,true);await x.flush();assert(!x.button.hidden);assert.equal(x.calls.length,3);
  await x.click();assert.equal(x.calls.length,4);assert.deepEqual(x.opens,[{entityId:id}]);
 }finally{x.stop()}
});

// Exercise the shipped readback text together with the owning dialog lifecycle.
const renderOffer=new Function('byId','value','window',
 slice(childJs,'  const updateLabels =','  async function api(')+
 slice(childJs,'  const versionString=','  function renderNativeAttestation(')+
 slice(childJs,'  function renderStoreObservation(','  function render(value)')+
 slice(childJs,"    byId('maintenance-version').textContent = value.version;","    const history = byId('release-history');"));
function readOffer(x){
 const get=k=>x.child.getElementById(k);
 renderOffer(get,x.data,{PilotSuiteWorkspaceModel:M});
 return {card:get('maintenance-update-card'),message:get('update-message'),latest:get('maintenance-store-latest'),
  installed:get('maintenance-store-installed'),fallback:get('native-install')};
}
test('runtime mismatch is explained once between the Store offer and the actions',async()=>{
 const x=setup({change:({data})=>{data.version='0.1.0-alpha.8'}});
 try{
  const ui=readOffer(x);await x.flush();
  assert.equal(html.match(/id="update-message"/g)?.length,1);
  assert.match(html,/id="maintenance-store-latest">[^<]*<\/dd><\/dl>\s*<p id="update-message">[^<]*<\/p>\s*<div class="selection-tools"><button [^>]*id="maintenance-app-update"/);
  assert.equal(ui.message.textContent,'Store-Eintrag: Neue Version verfügbar. App-Laufzeit und Store-Meldung weichen ab. Prüfe die installierte Version mit „Status neu lesen“.');
  assert(x.button.hidden);assert.equal(x.opens.length,0);assert.equal(x.calls.length,1);
 }finally{x.stop()}
});
test('current App and differing loaded native version do not imply a Marketplace offer',async()=>{
 const loaded=M.nativeBuild.version==='0.1.10'?'0.1.9':'0.1.10';
 const x=setup({integrated:true,change:({data,reply,store})=>{
  Object.assign(store,{state:'current',latest_version:installed});data.update.store_entry={...store};
  delete reply.app_store_original;reply.integration_version=loaded;reply.native_backend_build='f'.repeat(64);
 }});
 try{
  const ui=readOffer(x),get=x.child.getElementById;await x.flush();
  const text=()=>{renderNative({frameElement:x.frame},get);return get('maintenance-native-version').textContent;};
  assert.equal(ui.card.textContent,'Aktuell');
  assert.equal(text(),'Geladen '+loaded+' · Diese App erwartet '+M.nativeBuild.version);
  assert.match(html,/id="maintenance-native-marketplace">Nicht geprüft:/);
  assert(x.button.hidden);assert.equal(x.button.onclick,null);
  x.basis.conn.dispatchEvent(new Event('disconnected'));
  assert.equal(text(),'Native Anbindung nicht bestätigt');
  assert.equal(x.calls.length,1);assert.deepEqual(x.opens,[]);
 }finally{x.stop()}
});
function assertWithdrawn(x,ui){
 assert(x.button.hidden);assert.equal(x.opens.length,0);
 assert.equal(ui.card.textContent,'Nicht bestätigt');assert.equal(ui.latest.textContent,'Nicht bestätigt');
 assert.equal(ui.installed.textContent,installed);assert.match(ui.message.textContent,/nicht bestätigt/i);
 assert.match(x.status.textContent,/Angebot.*nicht mehr bestätigt/);assert.match(x.status.textContent,/Status neu lesen/);
 assert.match(ui.fallback.textContent,/Installierte Apps/);
}
test('non-actionable readbacks keep their own Store status and app management link',async()=>{
 for(const [state,label] of [['unknown','Ungeprüft'],['skipped','Übersprungen'],['installing','Installation läuft'],['current','Aktuell'],['available','Beim letzten Abruf verfügbar']]){
  const x=setup({change:({data,reply,store})=>{
   delete reply.app_store_original;store.state=data.update.store_entry.state=state;
   if(state==='unknown')data.update.store_entry.latest_version=null;
   if(state==='current')data.update.store_entry.latest_version=installed;
  }});
  try{
   const ui=readOffer(x);await x.flush();x.tick();assert.equal(ui.card.textContent,label);
   assert(x.button.hidden);assert.equal(x.opens.length,0);assert.equal(x.calls.length,1);
   if(state==='available')assert.match(x.status.textContent,/Originaldialog nicht bestätigt/);
   assert.match(ui.fallback.textContent,/Installierte Apps/);
  }finally{x.stop()}
 }
});
for(const [kind,mutate] of [
 ['unavailable',s=>s.state='unavailable'],['unknown',s=>s.state='unknown'],['off',s=>s.state='off'],
 ['new version',s=>s.attributes.latest_version='0.1.0-alpha.11'],['missing version',s=>delete s.attributes.latest_version],
 ['skipped',s=>s.attributes.skipped_version=latest],['in progress',s=>s.attributes.in_progress=40]
]){
 test('withdrawn offer clears both positive Store texts without a read: '+kind,async()=>{
  const x=setup({integrated:true});try{
   const ui=readOffer(x);await x.flush();assert(!x.button.hidden);assert.equal(ui.card.textContent,'Update verfügbar');
   assert.match(ui.message.textContent,/Neue Version verfügbar/);
   const next=structuredClone(x.sample);mutate(next);x.basis.root.hass.states[id]=next;x.tick();
   assertWithdrawn(x,ui);assert.equal(x.calls.length,1);
   x.basis.root.hass.states[id]=x.sample;x.tick();assertWithdrawn(x,ui);
   readOffer(x);x.publish(false,true);await x.flush();
   assert.equal(x.calls.length,2);assert(!x.button.hidden);assert.equal(ui.card.textContent,'Update verfügbar');
   assert.equal(ui.latest.textContent,latest);assert.equal(x.opens.length,0);
  }finally{x.stop()}
 });
}
test('permission or INSTALL loss alone withdraws the dialog, not the reported Store version',async()=>{
 for(const revoke of [x=>x.deny(),x=>delete x.reply.app_store_original,x=>x.sample.attributes.supported_features=0]){
  const x=setup();try{
   const ui=readOffer(x);await x.flush();assert(!x.button.hidden);
   revoke(x);x.tick();await x.click();assert(x.button.hidden);assert.equal(x.opens.length,0);
   assertHistorical(x,ui);
  }finally{x.stop()}
 }
});
test('loss on existing click diagnosis cannot leave the previous offer visible',async()=>{
 const x=setup();try{
  const ui=readOffer(x);await x.flush();x.store.state='unknown';delete x.reply.app_store_original;
  await x.click();assertWithdrawn(x,ui);assert.equal(x.calls.length,2);
 }finally{x.stop()}
});
test('a delayed reply after a live withdrawal cannot change a new readback',async()=>{
 const x=setup({pause:true});try{
  const ui=readOffer(x);await x.flush();const pending=x.click();await x.flush();
  x.sample.state='unavailable';x.tick();assertWithdrawn(x,ui);
  x.data.update.store_entry.state='installing';readOffer(x);x.publish(false,true);await x.flush();
  x.release();await pending;assert.equal(ui.card.textContent,'Installation läuft');
  assert.match(ui.message.textContent,/laufende Installation/);assert.equal(x.opens.length,0);
 }finally{x.stop()}
});
test('a reported Store offer can disappear even if INSTALL was never granted',async()=>{
 const x=setup({change:y=>{delete y.reply.app_store_original;y.sample.attributes.supported_features=0}});
 try{
  const ui=readOffer(x);await x.flush();assert(x.button.hidden);assertHistorical(x,ui);
  x.sample.state='unavailable';x.tick();assertWithdrawn(x,ui);assert.equal(x.calls.length,1);
 }finally{x.stop()}
});
test('a foreign observation cannot revoke a matching App report',async()=>{
 const x=setup();try{
  const ui=readOffer(x);await x.flush();x.store.entity_id='update.other';x.store.state='unknown';
  await x.click();assert(x.button.hidden);assert.equal(x.opens.length,0);assert.equal(ui.latest.textContent,latest);
  assertHistorical(x,ui);
 }finally{x.stop()}
});
function assertHistorical(x,ui){
 assert.equal(ui.card.textContent,'Beim letzten Abruf verfügbar');assert.equal(ui.latest.textContent,latest);
 assert.match(ui.message.textContent,/letzten Abruf/);assert.match(x.status.textContent,/Originaldialog nicht bestätigt/);
 assert.match(x.status.textContent,/letzten Abruf/);assert.equal(x.opens.length,0);
}
for(const phase of ['before','pending','tick','click']){
 test('missing exact State clears stale offer on '+phase,async()=>{
  const drop=x=>delete x.basis.root.hass.states[id];
  const x=setup({change:phase==='before'?drop:null,pause:phase==='pending'?'initial':false});
  try{
   const ui=readOffer(x);await x.flush();
   if(phase!=='before')drop(x);
   if(phase==='pending'){x.release();await x.flush()}
   if(phase==='tick')x.tick();
   if(phase==='click')await x.click();
   assertWithdrawn(x,ui);assert.equal(x.calls.length,1);
  }finally{x.stop()}
 });
}
for(const [name,set] of [['unknown',s=>s.state='unknown'],['unidentified unknown',s=>{s.state='unknown';delete s.entity_id}],
 ['skipped',s=>s.state='skipped'],['installing',s=>s.state='installing'],['current',s=>s.state='current'],
 ['new version',s=>s.latest_version='0.1.0-alpha.11'],['changed install',s=>s.installed_version='0.1.0-alpha.8']]){
 test('first diagnostic disagrees with initial App offer: '+name,async()=>{
  const x=setup({change:y=>{set(y.store);delete y.reply.app_store_original}});
  try{
   const ui=readOffer(x);await x.flush();assertWithdrawn(x,ui);
   x.tick();assertWithdrawn(x,ui);assert.equal(x.calls.length,1);
  }finally{x.stop()}
 });
}

const noRegistry=y=>{delete y.basis.root.hass.entities[id]};
for(const [name,lose] of [
 ['missing State',x=>delete x.basis.root.hass.states[id]],
 ['unknown State',x=>x.sample.state='unknown'],
 ['changed version',x=>x.sample.attributes.latest_version='0.1.0-alpha.11'],
 ['installation started',x=>x.sample.attributes.in_progress=true],
 ['skipped offer',x=>x.sample.attributes.skipped_version=latest]
]){
 test('no registry on first report: '+name+' retires the historical offer until deliberate refresh',async()=>{
  const x=setup({integrated:true,change:noRegistry});try{
   const ui=readOffer(x);await x.flush();assertHistorical(x,ui);assert(x.button.hidden);
   const original=structuredClone(x.sample);
   x.tick();assertHistorical(x,ui);
   lose(x);x.tick();assertWithdrawn(x,ui);
   x.basis.root.hass.states[id]=original;x.tick();assertWithdrawn(x,ui);
   x.basis.root.hass.entities[id]=x.registry;x.tick();assertWithdrawn(x,ui);
   assert.equal(x.calls.length,1);assert.deepEqual(x.checks,['ingress','actor']);
   readOffer(x);x.publish(false,true);await x.flush();assert(!x.button.hidden);
   assert.equal(ui.card.textContent,'Update verfügbar');assert.equal(x.calls.length,2);assert.equal(x.opens.length,0);
  }finally{x.stop()}
 });
}
test('missing registry and State while first verification is pending stays withdrawn after State returns',async()=>{
 const x=setup({integrated:true,change:noRegistry,pause:'initial'});try{
  const ui=readOffer(x);await x.flush();assert.equal(x.calls.length,1);
  delete x.basis.root.hass.states[id];x.tick();assertWithdrawn(x,ui);
  x.basis.root.hass.states[id]=x.sample;x.release();await x.flush();x.tick();
  assertWithdrawn(x,ui);assert.equal(x.calls.length,1);
 }finally{x.stop()}
});
for(const [name,change] of [
 ['actor',x=>x.basis.root.hass.user.id='b'.repeat(32)],
 ['page',x=>x.child.location=new URL('https://fixture.invalid/other')],
 ['document',x=>x.frame.contentDocument=null],
 ['entity',x=>x.button.dataset.psStoreEntity='update.other'],
 ['version',x=>x.child.getElementById('maintenance-store-latest').textContent='0.1.0-alpha.11']
]){
 test('absent registry: stale delivery cannot overwrite a different '+name,async()=>{
  const x=setup({integrated:true,change:noRegistry});try{
   const ui=readOffer(x);await x.flush();assertHistorical(x,ui);
   change(x);ui.card.textContent='Andere Anzeige';ui.message.textContent='Andere Meldung';
   const version=ui.latest.textContent;x.status.textContent='Anderer Status';
   delete x.basis.root.hass.states[id];x.tick();x.tick();
   assert.equal(ui.card.textContent,'Andere Anzeige');assert.equal(ui.message.textContent,'Andere Meldung');
   assert.equal(x.status.textContent,'Anderer Status');assert.equal(ui.latest.textContent,version);assert(x.button.hidden);assert.equal(x.opens.length,0);assert.equal(x.calls.length,1);
  }finally{x.stop()}
 });
}
for(const [name,lose] of [
 ['INSTALL',x=>x.sample.attributes.supported_features=0],
 ['registry',noRegistry],
 ['dialog permission',x=>delete x.reply.app_store_original]
]){
 test('historical Store offer after loss of '+name+' still follows its own State',async()=>{
  const x=setup({integrated:true});try{
   const ui=readOffer(x);await x.flush();const stale=x.button.onclick;assert(!x.button.hidden);
   lose(x);x.tick();await x.click();assertHistorical(x,ui);assert(x.button.hidden);
   const count=x.calls.length;
   delete x.basis.root.hass.states[id];x.tick();assertWithdrawn(x,ui);
   x.basis.root.hass.states[id]=x.sample;x.tick();await stale({isTrusted:true});
   assertWithdrawn(x,ui);assert.equal(x.calls.length,count);
  }finally{x.stop()}
 });
}

// The real owning-frame closures must also retire a report across page and socket interruptions.
function visibility(x,where,hidden){
 const doc=where==='child'?x.child:where==='parent'?x.basis.parentDoc:x.basis.source.contentDocument;
 doc.hidden=hidden;doc.visibilityState=hidden?'hidden':'visible';doc.dispatchEvent(new Event('visibilitychange'));
}
function disconnect(x){
 x.basis.conn.connected=false;x.basis.socket.readyState=3;
 x.basis.conn.dispatchEvent(new Event('disconnected'));
}
for(const where of ['child','app','parent']){
 test(where+' hidden: a lost State clears the exact offer on return, without automatic reactivation',async()=>{
  const x=setup({integrated:true});try{
   const ui=readOffer(x);await x.flush();const old=x.button.onclick;assert(!x.button.hidden);
   visibility(x,where,true);assert(x.button.hidden);
   delete x.basis.root.hass.states[id];x.tick();visibility(x,where,false);await x.flush();
   assertWithdrawn(x,ui);x.basis.root.hass.states[id]=x.sample;x.tick();await old({isTrusted:true});
   assertWithdrawn(x,ui);assert.equal(x.calls.length,1);assert.deepEqual(x.checks,['ingress','actor']);
   readOffer(x);x.publish(false,true);await x.flush();assert(!x.button.hidden);assert.equal(x.calls.length,2);
  }finally{x.stop()}
 });
 test(where+' hidden: a matching Store report is historical, stays passive and follows later State loss',async()=>{
  const x=setup({integrated:true});try{
   const ui=readOffer(x);await x.flush();visibility(x,where,true);assertHistorical(x,ui);
   x.tick();visibility(x,where,false);x.tick();assertHistorical(x,ui);assert(x.button.hidden);
   x.sample.state='unavailable';x.tick();assertWithdrawn(x,ui);assert.equal(x.calls.length,1);
  }finally{x.stop()}
 });
}
for(const hidden of [false,true])test('disconnected socket retires visible or suspended offer, hidden='+hidden,async()=>{
 const x=setup({integrated:true});try{
  const ui=readOffer(x);await x.flush();const stale=x.button.onclick;
  if(hidden)visibility(x,'child',true);
  disconnect(x);delete x.basis.root.hass.states[id];x.tick();
  x.basis.conn.connected=true;x.basis.socket.readyState=1;x.basis.conn.dispatchEvent(new Event('ready'));
  visibility(x,'child',false);await stale({isTrusted:true});x.tick();assertWithdrawn(x,ui);
  x.basis.root.hass.states[id]=x.sample;x.tick();assertWithdrawn(x,ui);assert.equal(x.calls.length,1);
 }finally{x.stop()}
});
test('no initial registry: hidden stale report and delayed diagnostic cannot revive the offer',async()=>{
 const x=setup({integrated:true,change:noRegistry,pause:'initial'});try{
  const ui=readOffer(x);await x.flush();visibility(x,'app',true);x.sample.attributes.in_progress=15;
  visibility(x,'app',false);x.release();await x.flush();assertWithdrawn(x,ui);assert.equal(x.calls.length,1);
 }finally{x.stop()}
});
test('return with changed actor, page, entity or version never edits a different readback',async()=>{
 for(const change of [x=>x.basis.root.hass.user.id='b'.repeat(32),x=>x.child.location=new URL('https://fixture.invalid/other'),
  x=>x.frame.contentDocument=null,x=>x.button.dataset.psStoreEntity='update.other',x=>x.child.getElementById('maintenance-store-latest').textContent='0.1.0-alpha.11']){
  const x=setup({integrated:true});try{
   const ui=readOffer(x);await x.flush();visibility(x,'app',true);change(x);delete x.basis.root.hass.states[id];
   ui.card.textContent='Andere Anzeige';ui.message.textContent='Andere Meldung';x.status.textContent='Andere Seite';
   const version=ui.latest.textContent;visibility(x,'app',false);x.tick();await x.flush();
   assert.equal(ui.card.textContent,'Andere Anzeige');assert.equal(ui.message.textContent,'Andere Meldung');
   assert.equal(ui.latest.textContent,version);assert.equal(x.status.textContent,'Andere Seite');
   assert(x.button.hidden);assert.equal(x.opens.length,0);assert.equal(x.calls.length,1);
  }finally{x.stop()}
 }
});
test('visibility change after already withdrawn offer preserves the withdrawal notice',async()=>{
 const x=setup({integrated:true});try{
  const ui=readOffer(x);await x.flush();delete x.basis.root.hass.states[id];x.tick();assertWithdrawn(x,ui);
  visibility(x,'child',true);visibility(x,'child',false);x.tick();assertWithdrawn(x,ui);assert.equal(x.calls.length,1);
 }finally{x.stop()}
});

test('terminal event has no permission to rewrite a different page, actor or target',async()=>{
 for(const change of [x=>x.basis.root.hass.user.id='b'.repeat(32),x=>x.basis.parent.location.pathname='/elsewhere',
  x=>x.basis.source.isConnected=false,x=>x.frame.contentDocument=null,x=>x.button.dataset.psStoreEntity='update.other',
  x=>x.child.getElementById('maintenance-store-installed').textContent='0.1.0-alpha.8']){
  const x=setup({integrated:true});try{
   const ui=readOffer(x);await x.flush();change(x);ui.card.textContent='Neue Anzeige';x.status.textContent='Neuer Hinweis';
   disconnect(x);assert.equal(ui.card.textContent,'Neue Anzeige');assert.equal(ui.latest.textContent,latest);
   assert.equal(x.status.textContent,'Neuer Hinweis');assert(x.button.hidden);assert.equal(x.calls.length,1);assert.equal(x.opens.length,0);
  }finally{x.stop()}
 }
});
test('an interrupted offer cannot survive an observed loss when the State returns before the page',async()=>{
 const x=setup({integrated:true});try{
  const ui=readOffer(x);await x.flush();delete x.basis.root.hass.states[id];
  visibility(x,'app',true);x.basis.root.hass.states[id]=x.sample;visibility(x,'app',false);
  x.tick();assertWithdrawn(x,ui);assert.equal(x.calls.length,1);
 }finally{x.stop()}
});

// A connected pointer can change before HA emits either socket event.
// The previous owner may only clear its exact offer, never sample the new user's State.
const loseOwner=[
 ['admin demotion',x=>x.basis.root.hass.user.is_admin=false],
 ['socket replacement',x=>x.basis.conn.socket={readyState:1}],
 ['connection replacement',x=>x.basis.root.hass.connection={...x.basis.conn,socket:{readyState:1}}]
];
function countStateReads(x){
 const h=x.basis.root.hass,states=h.states;let reads=0;
 Object.defineProperty(h,'states',{configurable:true,get(){reads++;return states}});
 return ()=>reads;
}
for(const [name,lose] of loseOwner){
 test(name+' before an HA event withdraws the exact offer without sampling State',async()=>{
  const x=setup({integrated:true});try{
   const ui=readOffer(x);await x.flush();const stale=x.button.onclick;assert(!x.button.hidden);
   assert.equal(ui.card.textContent,'Update verfügbar');
   const reads=countStateReads(x);lose(x);x.tick();
   assertWithdrawn(x,ui);assert.equal(reads(),0);
   x.basis.root.hass.user.is_admin=true;x.basis.root.hass.connection=x.basis.conn;x.basis.conn.socket=x.basis.socket;
   x.tick();await stale({isTrusted:true});await x.flush();
   assertWithdrawn(x,ui);assert.equal(reads(),0);assert.equal(x.calls.length,1);assert.deepEqual(x.checks,['ingress','actor']);
  }finally{x.stop()}
 });
}
test('lost owner during suspension, pending verification or terminal event can only downgrade',async()=>{
 for(const [,lose] of loseOwner)for(const phase of ['hidden','return','pending','ready','disconnected']){
  const x=setup({integrated:true,pause:phase==='pending'});try{
   const ui=readOffer(x);await x.flush();let pending;
   if(phase==='pending'){pending=x.click();await x.flush()}
   if(phase==='return')visibility(x,'parent',true);
   const reads=countStateReads(x);lose(x);
   if(phase==='hidden')visibility(x,'app',true);
   else if(phase==='return')visibility(x,'parent',false);
   else if(phase==='pending'){x.release();await pending}
   else x.basis.conn.dispatchEvent(new Event(phase));
   assert.equal(reads(),0);assertWithdrawn(x,ui);
   assert.equal(x.calls.length,phase==='pending'?2:1);
  }finally{x.stop()}
 }
});
test('display-only withdrawal cannot cross frame, owner, route, button or displayed target',async()=>{
 for(const change of [x=>x.appUtility.frame={},x=>x.appUtility.route='other',x=>x.appUtility.section='#maintenance-backups',
  x=>x.basis.parent.location.pathname='/elsewhere',x=>x.basis.parentDoc.querySelector=()=>({...x.basis.root}),
  x=>x.basis.source.contentDocument={},x=>x.basis.panel.shadowRoot.querySelector=()=>({}),
  x=>x.child.location=new URL('https://fixture.invalid/other'),x=>x.basis.root.hass.user.id='b'.repeat(32),
  x=>x.button.dataset.psStoreEntity='update.other',x=>x.child.getElementById('maintenance-store-latest').textContent='other',
  x=>{const get=x.child.getElementById;x.child.getElementById=k=>k==='maintenance-app-update'?{}:get(k)}]){
  const x=setup({integrated:true});try{
   const ui=readOffer(x);await x.flush();x.basis.conn.socket={readyState:1};change(x);
   const reads=countStateReads(x),version=ui.latest.textContent;
   ui.card.textContent='Andere Anzeige';ui.message.textContent='Andere Meldung';x.status.textContent='Anderer Hinweis';
   x.tick();assert(x.button.hidden);assert.equal(reads(),0);
   assert.equal(ui.card.textContent,'Andere Anzeige');assert.equal(ui.message.textContent,'Andere Meldung');
   assert.equal(ui.latest.textContent,version);assert.equal(x.status.textContent,'Anderer Hinweis');
   assert.equal(x.calls.length,1);assert.equal(x.opens.length,0);
  }finally{x.stop()}
 }
});
test('a retired offer cannot dispatch native status into a different page or actor',async()=>{
 for(const replace of [x=>x.basis.root.hass.user.id='b'.repeat(32),x=>x.basis.source.contentDocument.location=new URL('https://fixture.invalid/elsewhere'),
  x=>x.appUtility.section='#maintenance-backups',x=>x.child.location=new URL('https://fixture.invalid/other'),
  x=>x.frame.contentDocument=new EventTarget()]){
  const x=setup({integrated:true});try{
   const ui=readOffer(x);await x.flush();replace(x);
   let events=0;x.frame.contentDocument.addEventListener('ps-native-attestation',()=>events++);
   ui.card.textContent='Anderes Angebot';x.basis.conn.socket={readyState:1};x.tick();
   assert.equal(events,0);assert.equal(ui.card.textContent,'Anderes Angebot');
   assert(x.button.hidden);assert.equal(x.calls.length,1);assert.equal(x.opens.length,0);
  }finally{x.stop()}
 }
});

// Historical copy can survive visibility loss only for the exact stock owner.
const retiredPanel={component_name:'custom',url_path:'pilotsuite-zone',config:{pilotsuite_workspace_retired:true,
 _panel_custom:{name:'ps-native-workspace-retired',module_url:'/pilotsuite-single-action/workspace-retired-v1.js'}}};
const invalidateHiddenOwner=[
 ['retired workspace',(b,h)=>h.panels['pilotsuite-zone']=retiredPanel],
 ['App no longer requires admin',(b,h,slug)=>h.panels[slug]={...h.panels[slug],require_admin:false}],
 ['different add-on',(b,h,slug)=>h.panels[slug]={...h.panels[slug],config:{addon:'other'}}],
 ['inherited panel',(b,h)=>h.panels=Object.create(h.panels)],
 ['rendered descriptor',(b)=>b.panel.panel={...b.panel.panel,url_path:'other'}],
 ['rendered component',(b)=>b.panel.panel={...b.panel.panel,component_name:'custom'}],
 ['non-App host',b=>b.panel.localName='ha-panel-custom'],
 ['non-iframe source',b=>b.source.localName='object'],
 ['missing HA shadow root',b=>b.root.shadowRoot=null]
];
for(const [name,invalidate] of invalidateHiddenOwner){
 test(name+' before hiding the App cannot retain or sample the reported offer',async()=>{
  const x=setup({integrated:true});try{
   const ui=readOffer(x);await x.flush();const old=x.button.onclick;assert(!x.button.hidden);
   const b=x.basis,h=b.root.hass,reads=countStateReads(x);
   invalidate(b,h,b.panel.panel.url_path);visibility(x,'app',true);
   assert.deepEqual([reads(),ui.card.textContent],[0,'Nicht bestätigt']);assertWithdrawn(x,ui);
   visibility(x,'app',false);x.tick();await old({isTrusted:true});assertWithdrawn(x,ui);
   assert.equal(reads(),0);assert.equal(x.calls.length,1);assert.deepEqual(x.checks,['ingress','actor']);
  }finally{x.stop()}
 });
}
test('retirement before suspension is sticky across a restored host, historical or pending readback',async()=>{
 for(const where of ['app','parent','child'])for(const phase of ['historical','pending']){
  const x=setup({integrated:true,change:phase==='historical'?noRegistry:null,pause:phase==='pending'?'initial':false});
  try{
   const ui=readOffer(x);await x.flush();if(phase==='historical')assertHistorical(x,ui);
   const panels=x.basis.root.hass.panels,reads=countStateReads(x);
   panels['pilotsuite-zone']=retiredPanel;visibility(x,where,true);
   assert.equal(reads(),0);assertWithdrawn(x,ui);delete panels['pilotsuite-zone'];
   visibility(x,where,false);x.release();await x.flush();x.tick();
   assertWithdrawn(x,ui);assert.equal(reads(),0);assert.equal(x.calls.length,1);assert.deepEqual(x.checks,['ingress','actor']);
  }finally{x.stop()}
 }
});
test('hidden comparison is boolean only and cannot supply a host or authorize a read',async()=>{
 for(const where of ['app','parent']){
  const x=setup({integrated:true});try{
   const ui=readOffer(x);await x.flush();const basis=x.appUtility.maintenanceOwnerBasis;
   visibility(x,where,true);assertHistorical(x,ui);const reads=countStateReads(x);
   assert.equal(x.host(),null);assert.equal(x.host(true,basis),null);
   assert.equal(x.host(false,null,{suspendedReport:basis}),true);
   assert.notEqual(x.host(false,null,{suspendedReport:{...basis,socket:{}}}),true);
   x.basis.root.hass.panels['pilotsuite-zone']=retiredPanel;
   assert.notEqual(x.host(false,null,{suspendedReport:basis}),true);
   assert.equal(reads(),0);assert.equal(x.calls.length,1);assert.equal(x.opens.length,0);assert(x.button.hidden);
  }finally{x.stop()}
 }
});

for(const file of ['../../custom_components/pilotsuite_single_action/zone.js','../pilotsuite/web/app-panel/zone-v27.js']){
 test(file+' shows the last HA App update report separately from runtime and dialog authority',async()=>{
  const panel=fs.readFileSync(path.join(__dirname,file),'utf8');
  const bind=new Function('document','open','result','feedback','PS_NATIVE_BUILD',
   'let pending=false,generation=0;const current=()=>true;'+
   slice(panel,'const versionString=value=>',";body.append(note,list([['Native Integration · Marketplace'")+';return open.onclick;');
  const node=tag=>({tag,children:[],append(...items){this.children.push(...items)},replaceChildren(){this.children=[]},setAttribute(){},removeAttribute(){}});
  const result=node(),feedback=node(),calls=[];
  const store={source:'ha_update_entity',entity_id:id,installed_version:installed,latest_version:latest};
  const proof={schema:'pilotsuite/native-store-original/1',registry_id:'a'.repeat(32),entity:id,installed_version:installed,latest_version:latest,features:1,context:'sample',reported};
  const sample={entity_id:id,state:'on',attributes:{installed_version:installed,latest_version:latest,in_progress:false,supported_features:1},context:{id:'sample'},last_updated:reported};
  const status={};
  const read=bind.call({ha:{states:{[id]:sample}},call:async op=>{calls.push(op);return status}},{createElement:node},node(),result,feedback,M.nativeBuild);
  for(const [entry,label,button=false,original=proof] of [
   [{...store,state:'installing'},'Installation läuft'],[{...store,state:'skipped'},'Übersprungen'],
   [{...store,state:'current',latest_version:installed},'Aktuell'],[{...store,state:'unknown'},'Unbekannt'],
   [{...store,state:'current'},'Nicht bestätigt'],[{...store,state:'available',source:'other'},'Nicht bestätigt'],
   [{...store,state:'installing',latest_version:null},'Nicht bestätigt'],[undefined,'Nicht bestätigt'],
   [{...store,state:'unknown',installed_version:null,latest_version:null},'Nicht bestätigt'],
   [{...store,state:'unavailable'},'Nicht bestätigt'],
   [{...store,state:'available'},'Update verfügbar',true],
   [{...store,state:'available'},'Update verfügbar',false,null]
  ]){
   status.app_store_entry=entry;status.app_store_original=original;await read();
   assert.deepEqual(calls.splice(0),['workspace_diagnostics']);
   assert.equal(feedback.textContent,'Status gelesen.');
   const rows=result.children[0].children,values=key=>rows.filter((n,i)=>n.tag==='dd'&&rows[i-1].textContent===key).map(n=>n.textContent);
   assert.deepEqual(values('App-Update laut Home Assistant · letzter Abruf'),[label]);
   assert.deepEqual(values('App-Laufzeit'),['Nicht bestätigt · in der laufenden App-Diagnose prüfen']);
   assert.deepEqual(result.children.filter(n=>n.tag==='button').map(n=>n.textContent),button?['Original-App-Updatekarte öffnen']:[]);
  }
  // The backend identity is a separate observation from version/protocol and
  // from the existing stock update-card permission. Read the actual rendered
  // rows; these comparisons must not alter the original-card decision.
  const native={runtime_attested:true,integration_version:M.nativeBuild.version,native_protocol:M.nativeBuild.protocol,native_backend_build:M.nativeBuild.backend};
  const version=M.nativeBuild.version==='0.1.10'?'0.1.9':'0.1.10',protocol=M.nativeBuild.protocol===2?3:2;
  const sameMismatch='Backend-ID stimmt überein · Native Version oder Protokoll weicht ab · Frontend nicht geprüft';
  for(const [fields,label] of [
   [{},'Entspricht dem Paketstand dieses Panelmoduls'],
   [{integration_version:version},sameMismatch],
   [{native_protocol:protocol},sameMismatch],
   [{integration_version:version,native_protocol:protocol},sameMismatch],
   [{native_backend_build:'f'.repeat(64)},'Abweichender Build · Alter nicht belegt'],
   [{native_backend_build:null},'Build nicht bestätigt · ältere Anbindung möglich'],
   [{native_backend_build:'not-a-build'},'Build nicht bestätigt · ältere Anbindung möglich'],
   [{runtime_attested:false},'Build nicht bestätigt · ältere Anbindung möglich']
  ]){
   Object.assign(status,native,fields,{app_store_entry:{...store,state:'available'},app_store_original:proof});await read();
   assert.deepEqual(calls.splice(0),['workspace_diagnostics']);
   assert.equal(feedback.textContent,'Status gelesen.');
   const rows=result.children[0].children,values=key=>rows.filter((n,i)=>n.tag==='dd'&&rows[i-1].textContent===key).map(n=>n.textContent);
   assert.deepEqual(values('Backend-Build'),[label]);
   assert.deepEqual(values('App-Update laut Home Assistant · letzter Abruf'),['Update verfügbar']);
   assert.deepEqual(result.children.filter(n=>n.tag==='button').map(n=>n.textContent),['Original-App-Updatekarte öffnen']);
  }
 });
}

for(const [from,to,allowed] of [['0.1.0-alpha.144','0.1.0-alpha.143',false],['0.1.0-alpha.144','unrecognized-build',false],['0.1.0-alpha.143','0.1.0-alpha.144',true]])test('reported Store offer '+from+' → '+to+' follows exact newer presentation and owning CTA',async()=>{
  const x=setup({change:({data,store,sample,proof})=>{
   data.version=from;
   for(const value of [data.update.store_entry,store,sample.attributes,proof]){value.installed_version=from;value.latest_version=to;}
  }});
  try{
   const ui=readOffer(x),first={card:ui.card.textContent,message:ui.message.textContent};
   await x.flush();
   assert.equal(ui.installed.textContent,from);assert.equal(ui.latest.textContent,to);
   assert.equal(ui.fallback.textContent,'Installierte Apps in Home Assistant öffnen');
   assert.equal(x.button.hidden,!allowed);assert.equal(x.calls.length,1);assert.equal(x.opens.length,0);
   if(allowed){assert.equal(first.card,'Update verfügbar');assert.match(first.message,/Neue Version verfügbar/);await x.click();assert.equal(x.opens.length,1);assert.equal(x.opens[0].entity,id);}
   else{
    assert.deepEqual({initial:first.card,initialMessage:/Neuere Version nicht bestätigt/.test(first.message),retained:ui.card.textContent,retainedMessage:/Neuere Version nicht bestätigt/.test(ui.message.textContent),note:/Keine neuere Version bestätigt/.test(x.status.textContent)},
      {initial:'Abweichendes Angebot',initialMessage:true,retained:'Abweichendes Angebot',retainedMessage:true,note:true});
    await x.click();assert.equal(x.opens.length,0);assert.equal(x.calls.length,1);
   }
  }finally{x.stop()}
});

for(const [surface,zone] of [['App mirror',source('app-panel/zone-v27.js')],['Native',fs.readFileSync(path.resolve(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8')]])for(const [from,to,allowed] of [['0.1.0-alpha.144','0.1.0-alpha.143',false],['0.1.0-alpha.144','unrecognized-build',false],['0.1.0-alpha.143','0.1.0-alpha.144',true]])test(surface+' exact Original CTA and status '+from+' → '+to,()=>{
  const original=slice(zone,'          const versionString=','          const list=rows=>');
  const label=slice(zone,'              const store=status.app_store_entry,storeKnown=','              result.append(list([');
  const evaluate=new Function('status',original+label+';return {proof:originalProof(status),updateState};');
   const store={source:'ha_update_entity',state:'available',entity_id:id,installed_version:from,latest_version:to};
   const proof={schema:'pilotsuite/native-store-original/1',entity:id,registry_id:'a'.repeat(32),installed_version:from,latest_version:to,features:29,reported,context:'context1'};
   const sample={entity_id:id,state:'on',attributes:{installed_version:from,latest_version:to,supported_features:29,in_progress:false},context:{id:'context1'},last_updated:reported};
   const context={dataset:{},ha:{states:{[id]:sample}}},status={app_store_entry:store,app_store_original:proof};
   const result=evaluate.call(context,status);
   assert.deepEqual({proof:!!result.proof,state:result.updateState},{proof:allowed,state:allowed?'Update verfügbar':'HA meldet abweichendes Angebot · neuere Version nicht bestätigt'});
   if(allowed)assert.equal(result.proof[0],id);
   context.dataset.pilotAppShell='true';assert.equal(evaluate.call(context,status).proof,null,'packaged diagnostics does not open native CTA');
});

test('recognized release comparator is the unchanged owning numeric grammar',()=>{
 const exact=slice(js,'  const newer=(installed,latest)=>{','  // The compact HA display registry');
 const previous=new Function(exact+'\nreturn newer;')();
 for(const [a,b] of [['0.1.0-alpha.9','0.1.0-alpha.10'],['0.1.0-alpha.143','0.1.0-alpha.144'],['0.1.0-alpha.144','0.1.0-alpha.143'],
  ['0.1.0-alpha.144','unrecognized-build'],['0.1.0-alpha.144','0.1.0-alpha.144'],['0.1.0-alpha.99','0.1.0-beta.1'],['0.1.0-rc.2','0.1.0'],
  ['0.1.0','0.1.0-rc.99'],['1.9.9','2.0.0'],['01.1.0','1.1.0'],['0.1.0-alpha.1234567890','0.2.0']]){
  assert.equal(M.releaseVersionNewer(a,b),previous(a,b),a+' → '+b);
 }
});

// Exact child direct Updates branch, no old API mount. Inert DOM only;
// actual parent marker and update identity are exercised in the H suite.
function directUpdateChild(value,{marker=true}={}){
 const owner={URL:'https://fixture.invalid/api/hassio_ingress/fixture/#ps-config'};
 const document={URL:'https://fixture.invalid/api/hassio_ingress/fixture/maintenance#maintenance-updates',hidden:false},nodes=new Map();
 class N{
  constructor(tag,id){this.tagName=tag.toUpperCase();this.id=id;this.ownerDocument=document;this.children=[];this.parentNode=null;this.attrs={};this.textContent='';this.hidden=false;this.target='';this.listeners={};if(id)nodes.set(id,this);}
  get isConnected(){return this===document.body||!!this.parentNode?.isConnected}
  get parentElement(){return this.parentNode}
  get previousElementSibling(){const at=this.parentNode?.children.indexOf(this);return at>0?this.parentNode.children[at-1]:null}
  append(...rows){for(const row of rows){row.remove();row.parentNode=this;this.children.push(row);}}
  replaceChildren(...rows){for(const row of [...this.children])row.remove();this.append(...rows)}
  remove(){if(this.parentNode){this.parentNode.children=this.parentNode.children.filter(row=>row!==this);this.parentNode=null;}}
  setAttribute(k,v){this.attrs[k]=String(v)}
  getAttribute(k){return this.attrs[k]??null}
  addEventListener(type,fn){this.listeners[type]=fn;}
  querySelector(tag){return this.children.find(x=>x.tagName===tag.toUpperCase())??null}
  getClientRects(){return this.isConnected&&!this.hidden?[{width:24,height:16}]:[]}
 }
 document.body=new N('body');document.body.classList={add(){}};
 document.defaultView={getComputedStyle:n=>({display:n.hidden?'none':'block',visibility:'visible'})};
 document.getElementById=id=>nodes.get(id);
 const main=new N('main'),panel=new N('section','maintenance-updates'),heading=new N('h2'),list=new N('dl'),label=new N('dt'),version=new N('dd','maintenance-version');
 const installed=new N('dd','maintenance-store-installed'),latest=new N('dd','maintenance-store-latest'),status=new N('p','update-message'),actions=new N('div'),link=new N('a','native-install'),note=new N('p','maintenance-version-note');
 const old=new N('button','maintenance-refresh');link.target='_top';link.setAttribute('href','/config/apps/installed');
 list.append(label,version,new N('dt'),installed,new N('dt'),latest);actions.append(old,link);panel.append(heading,list,status,actions,note);main.append(panel,new N('section','maintenance-backups'));document.body.append(main);
 let now=value,reads=0,keys=Object.keys(value??{});const frame={ownerDocument:owner,isConnected:true,hidden:false,contentDocument:document,src:document.URL,dataset:{psMaintenancePanel:'true'}};
 if(marker)Object.defineProperties(frame,{psDirectUpdatesCurrent:{value:doc=>doc===document&&now?.path==='/config/app/0d79c5e8_pilotsuite/info'},psDirectUpdatesInfo:{value:doc=>{reads++;return doc===document?now:null;}}});
 const window={frameElement:frame};
 const start=childJs.indexOf('  function mountDirectUpdates('),end=childJs.indexOf('  // The host\'s modal',start);assert(start>=0&&end>start,'actual direct child implementation');
 const run=new Function('document','URL','byId','frame',childJs.slice(start,end)+';mountDirectUpdates(frame);');
 run(document,URL,document.getElementById,frame);
 const click=(extra={})=>{let prevented=false;const event={isTrusted:true,currentTarget:link,button:0,defaultPrevented:false,preventDefault(){prevented=true;this.defaultPrevented=true;},...extra};link.listeners.click(event);return !prevented;};
 return {document,frame,link,version,installed,latest,status,note,actions,old,click,reads:()=>reads,set:value=>now=value};
}
const directInfo=(over={})=>Object.freeze({running:'0.1.0-alpha.145',installed:null,latest:null,status:'unknown',path:'/config/app/0d79c5e8_pilotsuite/info',...over});
test('direct App-Info child shows exact App link with unknown Store separately, no legacy controls or update action',()=>{
 const x=directUpdateChild(directInfo());assert.equal(x.version.textContent,'0.1.0-alpha.145');assert.equal(x.installed.textContent,'Nicht bestätigt');assert.equal(x.latest.textContent,'Nicht bestätigt');
 assert.equal(x.link.textContent,'PilotSuite in Home Assistant öffnen');assert.equal(x.link.getAttribute('href'),'/config/app/0d79c5e8_pilotsuite/info');assert(!x.old.isConnected);
 assert.match(x.status.textContent,/Stand nicht bekannt/);assert.match(x.note.textContent,/Erst deine Bestätigung dort/);assert(x.click());
 assert(!x.click({isTrusted:false}));assert(!x.click({currentTarget:{}}));assert(!x.click({metaKey:true}));assert(!x.click({button:1}));
 x.actions.setAttribute('aria-hidden','true');assert(!x.click());x.actions.setAttribute('aria-hidden','false');assert(x.click());
 const y=directUpdateChild(directInfo({path:'/config/apps/installed'}));assert.equal(y.link.textContent,'Installierte Apps in Home Assistant öffnen');assert(y.click());
});
test('direct App-Info child labels actual newer report and rejects stale offer, altered path or owner withdrawal',()=>{
 const offer=directInfo({installed:'0.1.0-alpha.145',latest:'0.1.0-alpha.146',status:'available'});
 const x=directUpdateChild(offer);assert.match(x.status.textContent,/Update verfügbar/);assert.equal(x.latest.textContent,'0.1.0-alpha.146');
 x.set(directInfo());assert(!x.click());assert.match(x.status.textContent,/Stand nicht bekannt/);assert(x.click());
 x.link.setAttribute('href','/config/app/other/info');assert(!x.click());
 x.set(null);assert(!x.click());assert(!x.link.isConnected);assert.equal(x.installed.textContent,'Nicht bestätigt');
 assert(!x.click());assert(!x.link.isConnected);
});
test('direct changed App offer explains the blocked click and requires a new deliberate click',()=>{
 const offer=latest=>directInfo({installed:'0.1.0-alpha.145',latest,status:'available'});
 const a=offer('0.1.0-alpha.146'),b=offer('0.1.0-alpha.147'),x=directUpdateChild(a);
 const initial=x.status.textContent;assert.match(initial,/Update verfügbar/);assert.doesNotMatch(initial,/erneut/);
 x.set(b);assert(!x.click());assert.equal(x.reads(),2);
 assert.equal(x.installed.textContent,a.installed);assert.equal(x.latest.textContent,b.latest);
 assert.equal(x.status.textContent,initial+' Das Angebot hat sich geändert. Prüfe die neue Version und wähle „PilotSuite in Home Assistant öffnen“ erneut.');
 assert.equal(x.link.getAttribute('href'),'/config/app/0d79c5e8_pilotsuite/info');
 assert(x.click());assert.equal(x.reads(),3);
 const stable=directUpdateChild(a);assert(stable.click());assert.equal(stable.status.textContent,initial);
 const lost=directUpdateChild(a);lost.set(b);assert(!lost.click());lost.set(null);assert(!lost.click());
 assert(!lost.link.isConnected);assert.doesNotMatch(lost.status.textContent,/erneut/);
 const synthetic=directUpdateChild(a);synthetic.set(b);assert(!synthetic.click({isTrusted:false}));
 assert.equal(synthetic.status.textContent,initial);
});
test('direct installation is an at-read snapshot even after a change and guarded first click',()=>{
 const x=directUpdateChild(directInfo({installed:'0.1.0-alpha.145',latest:'0.1.0-alpha.146',status:'installing'}));
 const snapshot=x.status.textContent;assert.match(snapshot,/Beim letzten Abgleich.*Installation/);
 x.set(directInfo({installed:'0.1.0-alpha.146',latest:'0.1.0-alpha.146',status:'current'}));
 assert.equal(x.status.textContent,snapshot);assert.equal(x.reads(),1);
 assert(!x.click());assert.match(x.status.textContent,/Beim letzten Abgleich.*aktuell/);
 assert.equal(x.installed.textContent,'0.1.0-alpha.146');assert.equal(x.reads(),2);assert(x.click());
 const current='Beim letzten Abgleich laut Home Assistant aktuell.';
 assert.equal(x.version.textContent,'0.1.0-alpha.145');
 assert.equal(x.status.textContent,current+' Diese Ansicht zeigt eine andere PilotSuite-Version als die in Home Assistant installierte App.');
 const same='0.1.0-alpha.146';
 const reopened=directUpdateChild(directInfo({running:same,installed:same,latest:same,status:'current'}));
 assert.equal(reopened.status.textContent,current);assert.equal(reopened.reads(),1);
});
test('direct App-Info child fail-closed without owner info and no api requests from direct branch',()=>{
 const x=directUpdateChild(null);assert(!x.link.isConnected);assert.match(x.status.textContent,/Stand nicht bekannt/);
 const early=childJs.slice(childJs.indexOf("    if(Object.hasOwn(frame,'psDirectUpdatesCurrent'))"),childJs.indexOf("    const contents="));
 assert.match(early,/mountDirectUpdates\(frame\);return;/);assert.equal(early.includes('api('),false);
});


test('direct App-Info independent zero-size exact Original link cannot navigate',()=>{
 const outcomes=[];
 for(const path of ['/config/app/0d79c5e8_pilotsuite/info','/config/apps/installed']){
  const x=directUpdateChild(directInfo({path}));const old=x.link.getClientRects;
  x.link.getClientRects=()=>[{width:0,height:0}];const accepted=x.click();
  x.link.getClientRects=old;outcomes.push({path,accepted});
 }
 console.log('ZERO_LINK '+JSON.stringify(outcomes));
 assert(outcomes.every(row=>!row.accepted));
});

test('direct App-Info exact child link permits fresh deliberate restored visibility only with current parent report',()=>{
 for(const path of ['/config/app/0d79c5e8_pilotsuite/info','/config/apps/installed']){
  const x=directUpdateChild(directInfo({path})),original=x.link.getClientRects;
  for(const rect of [{width:0,height:18},{width:18,height:0},{width:Infinity,height:18},{width:18,height:NaN}]){
   x.link.getClientRects=()=>[rect];assert(!x.click());
   x.link.getClientRects=original;assert(x.click());
  }
  x.link.getClientRects=()=>[{width:0,height:0},{width:18,height:10}];assert(x.click());
  x.link.getClientRects=()=>[{width:0,height:0}];x.set(null);assert(!x.click());
  x.link.getClientRects=original;assert(!x.click());assert(!x.link.isConnected);
 }
});

test('direct migration notice reads only an exact already owned legacy panel descriptor, never installation or removal',()=>{
 const notice=new Function(slice(js,' function readDirectLegacyPanelNotice(',' function mainStockConnectionSummary(')+';return readDirectLegacyPanelNotice;')();
 const native=(retired=false)=>({component_name:'custom',url_path:'pilotsuite-zone',config:{...(retired?{pilotsuite_workspace_retired:true}:{}),
  _panel_custom:{name:retired?'ps-native-workspace-retired':'ps-zone-action',module_url:retired?'/pilotsuite-single-action/workspace-retired-v1.js':'/pilotsuite-single-action/zone-v27.js',embed_iframe:false,trust_external:false}}});
 const root={hass:{panels:{}}},basis=Object.freeze({root,actor:'a'.repeat(32),conn:{},socket:{},source:{},parent:{}}),current=()=>({...basis});
 const neutral=/nicht bestätigt\. Keine Aussage über die Installation oder eine Entfernung\./;
 assert.match(notice(null,current),neutral);assert.match(notice(basis,()=>null),neutral);
 root.hass.panels['pilotsuite-zone']=native();assert.match(notice(basis,current),/alten PilotSuite-Panel-Deskriptor beobachtet\. Das bestätigt weder die Installation noch eine Entfernung\./);
 root.hass.panels['pilotsuite-zone']=native(true);assert.match(notice(basis,current),/alten Stilllegungs-Deskriptor beobachtet\. Eine Deinstallation ist damit nicht bestätigt\./);
 delete root.hass.panels['pilotsuite-zone'];assert.match(notice(basis,current),/kein alter PilotSuite-Panel-Deskriptor.*beobachtet\. Keine Aussage über eine Deinstallation\./);
 root.hass.panels['pilotsuite-zone']=native();assert.match(notice(basis,()=>({...basis,actor:'b'.repeat(32)})),neutral);
 let calls=0;assert.match(notice(basis,()=>++calls===1?current():null),neutral);
 root.hass.panels['pilotsuite-zone'].config._panel_custom.module_url='/foreign.js';assert.match(notice(basis,current),neutral);
 const foreign={...native(),url_path:'foreign'};root.hass.panels['pilotsuite-zone']=foreign;assert.match(notice(basis,current),neutral);
 let invoked=0;Object.defineProperty(root.hass.panels,'pilotsuite-zone',{enumerable:true,configurable:true,get(){invoked++;return native();}});
 assert.match(notice(basis,current),neutral);assert.equal(invoked,0);
 delete root.hass.panels['pilotsuite-zone'];root.hass.panels=Object.create({'pilotsuite-zone':native()});assert.match(notice(basis,current),neutral);
 assert.match(js,/sidebarGuide\.addEventListener\('toggle'/);assert.match(js,/readDirectLegacyPanelNotice\(appStockSettingsReturn,directStockHost\)/);
});
test('direct migration guide leads to one Brain App and only staged manual HA preparation; historical diagnostics remain distinct',()=>{
 const wiki=source('project-wiki.html');
 assert.match(js,/PilotSuite-App mit dem Brain-Symbol/);
 assert.match(js,/nach geprüftem Datenübergang, Sicherung und Wiederherstellung/);
 assert.match(js,/Config-Entry oder YAML, native Szenen und abhängige Automationen/);
 assert.match(js,/Einstellungen → Geräte & Dienste/);
 assert.match(html,/Historische native Anbindung \(nur für den Umstieg\)/);
 assert.match(html,/Status lesen und App-Update allein erfordern keinen Core-Neustart/);
 assert.doesNotMatch(html,/Prüfe das native Paket im bestehenden PilotSuite-Marketplace-Eintrag/);
 assert.match(wiki,/Empfohlen: die PilotSuite-App mit dem Brain-Symbol/);
 assert.doesNotMatch(wiki,/Empfohlen: die vorhandene native HA-Sitzung/);
 assert.match(wiki,/Historischer nativer Zuordnungsweg \(nicht für den direkten App-Einstieg\)/);
 assert.match(wiki,/Keine Aussage über eine Deinstallation/);
 assert.match(wiki,/Einstellungen → Geräte & Dienste/);
 assert.match(wiki,/App installiert keine zusätzliche Integration und blendet vorhandene Einträge nicht automatisch aus/);
 assert.match(childJs,/Historische|Native Anbindung nicht bestätigt/);
});
