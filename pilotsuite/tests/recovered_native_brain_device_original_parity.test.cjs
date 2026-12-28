'use strict';
// Actual extracted shared card factory, two actual Brain adapter call sites
// and actual explicit Original-button render. Synthetic DOM only; no HA,
// browser, network or service. Keep existing list/media/camera paths distinct.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const repo=path.resolve(__dirname,'../..'),anchor='binary_sensor.fixture',light='light.fixture',outlet='switch.fixture',foreign='light.foreign';
const files=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'];
const rows=[{entity:light,name:'Fixture Lamp'},{entity:outlet,name:'Fixture Outlet'}];
function cut(s,a,b,start=0){const i=s.indexOf(a,start),j=s.indexOf(b,i+a.length);assert(i>=start&&j>i,a);return s.slice(i,j);}
function actual(s,{app=false,manual=null}={}){
 const display=cut(s,'function workspaceMemberPresentation(','// Read-only at-render caption');
 const nativeIds=cut(s,'function nativeOriginalEntities(','// A sent Recorder request');
 const factory=cut(s,'  createWorkspaceDeviceControl(anchor,row,current,','  // Identical local binding for Zone, Full and Mini;');
 const original=cut(s,'  openNativeEntity(entity,origin=this,','  observeNativeOriginalPresentation(');
 const contract=cut(s,'  brainFullSelectionContractCurrent(){','  workspaceHistoryHydrator(');
 const miniStart=s.indexOf('  mountNativeMiniBrain('),miniGuard=cut(s,'        const miniControlCurrent=','        const mediaAdmin=',miniStart);
 const miniCall=cut(s,'          createDeviceControl:(id,row)=>','          memberName:',miniStart);
 const fullStart=s.indexOf('  async showNativeBrain('),fullCall=cut(s,'        createDeviceControl:(anchor,row)=>{','        canEntityDetails,onEntityDetails:openEntityDetails,',fullStart);
 const draw=cut(s,"      if(this.embedded.openDetails){const details=add('button','Entitätsdetails');","      const note=add('p',text);",s.indexOf('  draw('));
 const workspace=cut(s,'  async showWorkspace(','  sceneFavorites('),zoneCall=cut(workspace,'        const controlFor=','        const single=');
 assert.match(zoneCall,/createWorkspaceDeviceControl\(anchor,row,guard,\{requireState:false,openDetails:true,/);
 let scopeLive=true,selectionLive=true,roleLive=true;const events=[],appOriginal=[];
 const states={[light]:{entity_id:light,state:'off',attributes:{}},[outlet]:{entity_id:outlet,state:'on',attributes:{device_class:'outlet'}},[foreign]:{entity_id:foreign,state:'on',attributes:{}}};
 const scope={zone:'Fixture',members:rows,device_scope:{devices:[{id:'a'.repeat(32),entities:[light,outlet]}],manual_lighting:{helper:manual}}};
 const doc={createElement(tag){return {tag,dataset:{},isConnected:true,attrs:{},setAttribute(name,value){this.attrs[name]=value;},syncBorrowedOriginalAvailability(){},shadowRoot:{querySelector(){return null;}}};}};
 class Event{constructor(type,options){this.type=type;Object.assign(this,options);}}
 const Factory=new Function('document','CustomEvent',`${display}\n${nativeIds}\nclass CardOwner{${factory}\n${original}\n${contract}\n};return {CardOwner,nativeOriginalEntities};`)(doc,Event);
 const ctx=Object.assign(new Factory.CardOwner(),{dataset:app?{pilotAppShell:'true'}:{},ha:{states,panelContract:{mode:'native',legacy:false,borrowedOriginalOnly:false}},offline:false,
  workspaceRetirementObserved:()=>false,nativeRetirementScopeCurrent:()=>roleLive,verifyZoneDetails(){},openAppEntityDetails(args){appOriginal.push(args);}});
 ctx.ha.verifyZoneDetails=()=>{throw Error('no new App verification should run');};
 const current=()=>scopeLive&&roleLive;
 const mini=new Function('scope','current','anchor','appBrain','nativeOriginalEntities',`${miniGuard}\nreturn ({${miniCall}}).createDeviceControl;`).call(ctx,scope,current,anchor,app,Factory.nativeOriginalEntities);
 const selectedScope={anchor,entities:Factory.nativeOriginalEntities(scope),manual,projection:scope,current};
 const ticket={selectionCurrent:()=>selectionLive};const validOriginal=value=>value===selectedScope&&current();
 const full=new Function('inAppShell','originalScope','nativeOriginalScope','originalDrill','validOriginal',`return ({${fullCall}}).createDeviceControl;`).call(ctx,app,app?selectedScope:null,app?null:selectedScope,ticket,validOriginal);
 function render(card,title){if(!card)return [];const buttons=[];const add=(tag,label)=>{const item={tag,label,isConnected:true,disabled:false,attrs:{},setAttribute(name,value){this.attrs[name]=value;},dispatchEvent(event){events.push({origin:this,event});}};buttons.push(item);return item;};
  new Function('title','add',draw).call(card,title,add);return buttons;}
 const zone=row=>ctx.createWorkspaceDeviceControl(anchor,row,current,{requireState:false,openDetails:true,guardParent:true});
 return {ctx,zone,mini,full,events,appOriginal,render,retireScope(){scopeLive=false;},retireSelection(){selectionLive=false;},retireRole(){roleLive=false;}};
}
for(const file of files){const s=fs.readFileSync(path.join(repo,file),'utf8');
 test(file+' Mini/Full Native exact same light + outlet row each show existing direct Original, passive mount, one explicit event',()=>{
  const f=actual(s);for(const row of rows){
   const passiveStart=f.events.length,cards=[f.zone(row),f.mini(anchor,row),f.full(anchor,row)];assert.equal(f.events.length,passiveStart,'mount is passive');
   for(const card of cards){assert.equal(card.tag,'ps-zone-action');assert.equal(card.embedded.anchor,anchor);assert.equal(card.embedded.entity,row.entity);assert.equal(card.hass,f.ctx.ha);assert.equal(card.embedded.scopeCurrent(),true);}
   for(const card of cards){const before=f.events.length,buttons=f.render(card,row.name);assert.equal(buttons.length,1,'same direct Original button');const [button]=buttons;assert.equal(button.label,'Entitätsdetails');assert.equal(button.attrs['aria-label'],'Entitätsdetails: '+row.name);
    assert.equal(f.events.length,before,'render is passive');button.onclick();assert.equal(f.events.length,before+1,'exactly one stock modal dispatch');assert.equal(f.events.at(-1).origin,button);assert.equal(f.events.at(-1).event.type,'hass-more-info');assert.deepEqual(f.events.at(-1).event.detail,{entityId:row.entity});assert.equal(f.events.at(-1).event.bubbles,true);assert.equal(f.events.at(-1).event.composed,true);
    button.disabled=true;button.onclick();assert.equal(f.events.length,before+1);button.disabled=false;button.isConnected=false;button.onclick();assert.equal(f.events.length,before+1);}
  }assert.deepEqual(f.appOriginal,[]);
 });
 test(file+' no new Original admission for App/foreign/manual or retired exact parent/Full selection',()=>{
  const app=actual(s,{app:true});for(const row of rows){assert(app.mini(anchor,row));assert(app.full(anchor,row));assert.equal(app.render(app.mini(anchor,row),row.name).length,0);assert.equal(app.render(app.full(anchor,row),row.name).length,0);}assert.deepEqual(app.events,[]);assert.deepEqual(app.appOriginal,[]);
  const manual=actual(s,{manual:light});assert.equal(manual.render(manual.mini(anchor,rows[0]),rows[0].name).length,0);assert.equal(manual.render(manual.full(anchor,rows[0]),rows[0].name).length,0);assert.deepEqual(manual.events,[]);
  const f=actual(s);assert.equal(f.mini(anchor,{entity:foreign,name:'Foreign'}),null);assert.equal(f.full(anchor,{entity:foreign,name:'Foreign'}),null);assert.equal(f.mini('binary_sensor.foreign',rows[0]),null);assert.equal(f.full('binary_sensor.foreign',rows[0]),null);
  const mini=f.render(f.mini(anchor,rows[0]),rows[0].name)[0],full=f.render(f.full(anchor,rows[0]),rows[0].name)[0];assert(mini&&full,'direct Original must exist before testing retired scope');f.retireSelection();full.onclick();assert.equal(f.events.length,0);f.retireScope();mini.onclick();assert.equal(f.events.length,0);assert.equal(f.mini(anchor,rows[0]),null);assert.equal(f.full(anchor,rows[0]),null);
 });
 test(file+' Borrowed Mini remains passive, Borrowed Full Original-only; existing mixed list/geometry handlers unchanged by adapter option',()=>{
  const start=s.indexOf('  mountBorrowedMini('),end=s.indexOf('\n  }',start);assert(end>start);const mini=s.slice(start,end);
  assert.match(mini,/passiveConfiguredAssociations:true/);assert.match(mini,/canOpenOriginalEntity:\(\)=>false,canEntityDetails:\(\)=>false/);assert.match(mini,/embeddedZoneControlTarget:/);assert.doesNotMatch(mini,/createDeviceControl:|onMediaAction:|cameraAdapter:/);
  const full=cut(s,'  async showBorrowedBrain(','  async showNativeBrain(');assert.match(full,/stockOriginalOnly:true/);assert.match(full,/originalOnly:true,verify:req=>ha\.verifyBorrowedBrainOriginal\(req\)/);assert.doesNotMatch(full,/createDeviceControl:/);
  const brain=fs.readFileSync(path.join(repo,'custom_components/pilotsuite_single_action/native_brain.js'),'utf8');const nav=cut(brain,'  function focusDeepArrival(','  function showRule(');assert.match(nav,/if\(current\(\)\)scene.flyTo/);assert.doesNotMatch(nav,/\.click\(|brainZoom|callWS|confirm\(/);
  const camera=cut(brain,'  function showDeepCamera(','  let deepMediaSiblings=');assert.match(camera,/void show\(false\);/);assert.match(camera,/if\(!valid\(\)\|\|!available\(\)\|\|live.hidden\|\|entry.liveIntent\|\|!picture.querySelector\('img'\)\)return false/);
  const list=cut(brain,'    const deviceOriginal=!embedded&&selectedDevice','    if(!embedded&&!mapFailed');assert.match(list,/Originalentitäten anzeigen/);assert.match(list,/index.open=true/);
 });
}

// The normal Full App fan card already offers a distinct Original-tab
// action. Exercise its real selection producer, current guard, button,
// and existing gateway + stock navigation helper; only I/O/DOM are inert.
function fullFanOriginalFixture(zoneSource,brainSource,{entity='fan.fixture',members=[{entity:'fan.fixture',name:'Lüfter'},{entity:'light.fixture',name:'Licht'}],legacy=false,borrowed=false,fresh=members,hold=false}={}){
 const workspace=fs.readFileSync(path.join(repo,'pilotsuite/pilotsuite/web/workspace.js'),'utf8');
 const start=zoneSource.indexOf('  async showNativeBrain(');assert(start>0);
 const scopeSource=cut(zoneSource,'            if(inAppShell){\n              const rows=(Array.isArray(zone.members)?','            selectedAttempted=true;',start);
 const currentSource=cut(zoneSource,'          const originalCurrent=','          originalTicket.selectionCurrent=',start);
 const currentAuthority=cut(zoneSource,'  workspaceHistoryAuthority(seq){','  prepareBrainPassiveMediaOriginal(');
 const contractAuthority=cut(zoneSource,'  brainFullSelectionContractCurrent(){','  workspaceHistoryHydrator(');
 const validSource=cut(zoneSource,'      const validOriginal=scope=>','      const helperAvailable=',start);
 const canDetails=cut(zoneSource,'      const canEntityDetails=','      const openEntityDetails=',start);
 const canOpen=cut(zoneSource,'        canOpenOriginalEntity:entity=>helperEntity(entity)?','        onOriginalEntity:',start);
 const open=cut(zoneSource,'        onOriginalEntity:(entity,origin,presentation=null)=>{','        canMediaAction:',start);
 const existingScope=cut(workspace,'   const brainEntityScope=','   // The app already owns this short-lived OAuth grant');
 const existingOpen=cut(workspace,'    openBrainOriginal:request=>{','    verifyBrainDetails:async');
 const existingTab=cut(workspace,' async function openVerifiedOriginal(',' function clearStockView(');
 const renderer=cut(brainSource,'  function originalButton(','  // Only an existing local history launch');
 const reads=[],tabs=[],links=[],locals=[],status={hidden:true,textContent:''},host={isConnected:true};
 const conn={connected:true},panelContract={mode:'native',legacy,borrowedOriginalOnly:borrowed},
  doc={hidden:false,visibilityState:'visible'},facade={connection:conn,panelContract,user:{id:'fixture-actor',is_admin:true},
   states:{[entity]:{entity_id:entity,state:'on',attributes:{}}}};
 const Owner=new Function('return class Owner{'+currentAuthority+contractAuthority+'};')();
 const owner=Object.assign(new Owner(),{ha:facade,seq:7,offline:false,isConnected:true,ownerDocument:doc});
 const authority=owner.brainOriginalAuthority(7),contract=owner.brainFullSelectionContractCurrent(),originalTicket={current:()=>contract()&&authority()};
 const originalCurrent=new Function('request','drillRequest','originalDrill','originalTicket','seq','host',currentSource+'return originalCurrent;').call(owner,1,1,originalTicket,originalTicket,7,host);
 const originalScope=new Function('zone','legacyMemberCards','helpers','originalCurrent','anchor','inAppShell','let originalScope=null;'+scopeSource+'return originalScope;')(
  {members,sensors:{truncated:false,items:[]},device_scope:{players:[],cameras:[]}},legacy,new Map(),originalCurrent,anchor,true);
 let finishRead;
 const window={open(url,target){const tab={url,target,closed:false,opener:{},close(){this.closed=true;},document:{
  createElement(tag){return {tag,click(){assert.equal(this.tag,'a');links.push(this.href);}};},head:{append(){}},body:{append(){},textContent:''}}};tabs.push(tab);return tab;}};
 const wire={facade,nativeFacade:facade,conn,panelContract,historyStreamComplete:true,view:'native-brain',appUtility:null,document:doc,nativePanel:owner,
  exactZone:value=>value===anchor,window,location:{origin:'https://fixture.invalid'},
  callWS:async req=>{reads.push(req);return hold?await new Promise(yes=>{finishRead=()=>yes({zone:'Fixture',members:fresh});}):{zone:'Fixture',members:fresh};},
  call:()=>{throw Error('unexpected alternate request');}};
 facade.openBrainOriginal=new Function(...Object.keys(wire),existingScope+existingTab+'return ({'+existingOpen+'}).openBrainOriginal;')(...Object.values(wire));
 facade.verifyBrainDetails=()=>{throw Error('local action not invoked in this proof');};
 const env={inAppShell:true,originalScope,nativeOriginalScope:null,helperAvailable:()=>false,seq:7,host,originalStatus:status,openEntityDetails:id=>locals.push(id)};
 const model=new Function(...Object.keys(env),validSource+canDetails+'let originalPending=false; return {canEntityDetails,...{'+canOpen+open+'}};').call(owner,...Object.values(env));
 const button=(slot,label,action)=>{const node={label,disabled:false,isConnected:true,attrs:{},setAttribute(key,value){this.attrs[key]=value;},click:action};slot.push(node);return node;};
 const uiEnv={cameraAdapter:null,scopedCameras:[],cameraOriginalNotice:false,stockOriginalOnly:false,canEntityDetails:model.canEntityDetails,
  canOpenOriginalEntity:model.canOpenOriginalEntity,onEntityDetails:id=>locals.push(id),onOriginalEntity:model.onOriginalEntity,
  memberName:id=>id==='fan.fixture'?'Lüfter':'Licht',button};
 const render=new Function(...Object.keys(uiEnv),renderer+'return originalButton;')(...Object.values(uiEnv));
 const buttons=[];render(buttons,entity,'Original in Home Assistant öffnen');
 return {buttons,model,status,reads,tabs,links,owner,host,doc,originalScope,locals,finishRead:()=>{assert.equal(typeof finishRead,'function');finishRead();}};
}
const fanTurn=()=>new Promise(resolve=>setImmediate(resolve));
for(const [zonePath,brainPath] of [[files[0],'custom_components/pilotsuite_single_action/native_brain.js'],[files[1],'pilotsuite/pilotsuite/web/app-panel/brain-v7.js']]){
 const z=fs.readFileSync(path.join(repo,zonePath),'utf8'),b=fs.readFileSync(path.join(repo,brainPath),'utf8');
 test(zonePath+' modern Full App fan Original opens only the existing current-member tab after one deliberate click',async()=>{
  const f=fullFanOriginalFixture(z,b);assert(f.originalScope.entities.has('fan.fixture'));
  assert(f.model.canEntityDetails('fan.fixture')&&f.model.canOpenOriginalEntity('fan.fixture'));
  assert.equal(f.buttons.length,2);assert.equal(f.buttons[0].label,'Details in PilotSuite: Lüfter');
  assert.equal(f.buttons[1].label,'Original in Home Assistant öffnen (neuer Tab)');assert.equal(f.buttons[1].disabled,false);
  assert.deepEqual([f.reads,f.tabs,f.links],[[],[],[]]);
  f.buttons[1].click();f.buttons[1].click();await fanTurn();
  assert.deepEqual(f.reads,[{type:'pilotsuite_single_action/workspace',anchor}]);
  assert.equal(f.tabs.length,1);assert.equal(f.tabs[0].url,'about:blank');assert.equal(f.tabs[0].opener,null);
  assert.deepEqual(f.links,['https://fixture.invalid/?more-info-entity-id=fan.fixture&more-info-view=info']);
  assert.equal(f.status.textContent,'Original in einem neuen Tab geöffnet.');
  const light=fullFanOriginalFixture(z,b,{entity:'light.fixture'});light.buttons[1].click();await fanTurn();
  assert.deepEqual(light.links,['https://fixture.invalid/?more-info-entity-id=light.fixture&more-info-view=info']);
 });
 test(zonePath+' Full App fan Original remains denied for missing, duplicate, foreign, legacy, borrowed and retired scopes',async()=>{
  for(const fresh of [[],[{entity:'fan.fixture'},{entity:'fan.fixture'}],[{entity:'fan.foreign'}]]){
   const f=fullFanOriginalFixture(z,b,{fresh});f.buttons[1].click();await fanTurn();
   assert.deepEqual(f.reads,[{type:'pilotsuite_single_action/workspace',anchor}]);assert.equal(f.tabs.length,1);assert(f.tabs[0].closed);assert.deepEqual(f.links,[]);
   assert.equal(f.status.textContent,'Dieses Original ist in der aktuellen Zone nicht bestätigt.');
  }
  for(const [options,id] of [[{legacy:true},'fan.fixture'],[{borrowed:true},'fan.fixture'],[{entity:'fan.foreign'},'fan.foreign'],
       [{members:[{entity:'fan.fixture'},{entity:'fan.fixture'}]},'fan.fixture']]){
   const f=fullFanOriginalFixture(z,b,options);assert.equal(f.model.canEntityDetails(id),false);assert.equal(f.model.canOpenOriginalEntity(id),false);
   assert.equal(f.buttons.length,1);assert(f.buttons[0].disabled);f.model.onOriginalEntity(id,f.buttons[0]);await fanTurn();assert.deepEqual([f.reads,f.tabs,f.links],[[],[],[]]);
  }
  for(const invalidate of [f=>{f.owner.ha.user={id:'foreign',is_admin:true};},f=>{f.owner.ha.connection={connected:true};},
   f=>{f.owner.ha.user.is_admin=false;},f=>{f.owner.ha.panelContract.legacy=true;},f=>{f.owner.nativeZoneMenuRegistry=1;},f=>{f.owner.seq++;},f=>{f.doc.hidden=true;},f=>{f.host.isConnected=false;},f=>{f.buttons[1].isConnected=false;},f=>{f.owner.ha.connection.connected=false;}]){
   const f=fullFanOriginalFixture(z,b);invalidate(f);f.buttons[1].click();await fanTurn();
   assert.deepEqual([f.reads,f.tabs,f.links],[[],[],[]]);
  }
  const pending=fullFanOriginalFixture(z,b,{hold:true});pending.buttons[1].click();
  assert.equal(pending.tabs.length,1);assert.equal(pending.reads.length,1);pending.owner.seq++;pending.finishRead();await fanTurn();
  assert(pending.tabs[0].closed);assert.deepEqual(pending.links,[]);
 });
}


// Exercise the real map shortcut and the individual Original button factory.
// Local PilotSuite details and camera previews are not HA Originals; the
// stock-only local dialog is. This test never opens a real entity or transport.
function deviceOriginalShortcut(brain,{nodes,entities=nodes.map(n=>n.key),originals=[],local=[],stock=false,cameras=[],preview=false,embedded=false,selected=true,legacyAdapter=false}){
 const render=cut(brain,'  function originalButton(','  // Only an existing local history launch');
 const shortcut=cut(brain,'    const deviceOriginal=!embedded&&selectedDevice','    if(!embedded&&!mapFailed');
 const calls=[],mapActions=[],focus=[],index={hidden:false,open:false},indexTitle={
  isConnected:true,focus(options){focus.push(['focus',options]);},scrollIntoView(options){focus.push(['scroll',options]);}};
 const button=(slot,label,action)=>{const item={label,disabled:false,attrs:{},classes:[],click:action,
  classList:{add(name){item.classes.push(name);}},setAttribute(key,value){item.attrs[key]=value;}};slot.push(item);return item;};
 const env={embedded,selectedDevice:selected?{entities}:null,currentNodes:nodes,mapActions,index,indexTitle,button,memberName:id=>id,
  cameraAdapter:preview?{}:null,scopedCameras:cameras,cameraOriginalNotice:true,stockOriginalOnly:stock,
  scopedDevices:[{entities}],canOpenOriginalEntity:legacyAdapter?undefined:id=>originals.includes(id),canEntityDetails:id=>local.includes(id),
  onOriginalEntity:id=>calls.push(['original',id]),onEntityDetails:id=>calls.push(['details',id]),openCameraDevice:id=>calls.push(['preview',id]),
  elem:(tag,cls,label)=>({tag,cls,label})};
 const actual=new Function(...Object.keys(env),render+'\n'+shortcut+'\nreturn {deviceOriginal,originalButton};')(...Object.values(env));
 const rows=nodes.map(node=>{const slot=[];slot.append=(...items)=>slot.push(...items);
  if(node.original&&node!==actual.deviceOriginal)actual.originalButton(slot,node.key,node.label,node.label);
  return slot.map(item=>({label:item.label,disabled:item.disabled,description:item.attrs?.['aria-description']}));});
 return {mapActions,calls,focus,index,indexTitle,rows,deviceOriginal:actual.deviceOriginal};
}
const originalNode=(key,original=true)=>({key,label:key,original});
for(const brainPath of ['custom_components/pilotsuite_single_action/native_brain.js','pilotsuite/pilotsuite/web/app-panel/brain-v7.js']){
 const brain=fs.readFileSync(path.join(repo,brainPath),'utf8');
 test(brainPath+' multi-device list shortcut counts only available HA Originals including stock-only dialogs',()=>{
  const keys=['light.a','switch.b','climate.c','camera.d'],nodes=keys.map(key=>originalNode(key));
  const options={nodes,originals:[keys[0],keys[3]],local:[keys[2]],cameras:[keys[3]],preview:true};
  const mixed=deviceOriginalShortcut(brain,options);
  assert.deepEqual(mixed.mapActions.map(b=>b.label),['1 Originalentität anzeigen']);
  assert.equal(mixed.rows[0][0].disabled,false);
  assert.equal(mixed.rows[1][0].disabled,true);
  assert.equal(mixed.rows[2][0].label,'Details in PilotSuite: climate.c');
  assert.equal(mixed.rows[3][0].label,'Kamera in PilotSuite ansehen: camera.d');
  assert.deepEqual(mixed.calls,[]);
  mixed.mapActions[0].click();assert(mixed.index.open);assert.deepEqual(mixed.focus,[['focus',{preventScroll:true}],['scroll',{block:'nearest'}]]);
  assert.deepEqual(mixed.calls,[],'one remaining Original still opens the list, never the entity');
  mixed.focus.length=0;mixed.index.open=false;mixed.index.hidden=true;mixed.mapActions[0].click();
  assert(!mixed.index.open);assert.deepEqual(mixed.focus,[]);mixed.index.hidden=false;mixed.indexTitle.isConnected=false;mixed.mapActions[0].click();
  assert(!mixed.index.open);assert.deepEqual(mixed.focus,[]);assert.deepEqual(mixed.calls,[]);
  const none=deviceOriginalShortcut(brain,{...options,originals:[keys[3]]});assert.deepEqual(none.mapActions,[]);assert.deepEqual(none.calls,[]);
  const two=deviceOriginalShortcut(brain,{...options,nodes:[...nodes,originalNode(keys[0]),originalNode('light.foreign',false)],originals:[keys[0],keys[1],keys[3],'light.foreign']});
  assert.deepEqual(two.mapActions.map(b=>b.label),['2 Originalentitäten anzeigen']);assert.deepEqual(two.calls,[]);
  // Borrowed stock-only details are genuine HA Originals even when the
  // separate Original adapter is disabled. Preserve the existing modal route.
  const stock=deviceOriginalShortcut(brain,{nodes,local:[keys[0],keys[2]],stock:true});
  assert.deepEqual(stock.mapActions.map(b=>b.label),['2 Originalentitäten anzeigen']);
  assert.equal(stock.rows[0][0].label,'Original in Home Assistant öffnen: light.a');
  const oneStock=deviceOriginalShortcut(brain,{nodes,local:[keys[3]],stock:true});
  assert.deepEqual(oneStock.mapActions.map(b=>b.label),['1 Originalentität anzeigen']);
  assert.equal(oneStock.rows[3][0].label,'Kamera in Home Assistant öffnen: camera.d');assert.deepEqual(oneStock.calls,[]);
  const cameraOriginal=deviceOriginalShortcut(brain,{nodes,originals:[keys[3]],cameras:[keys[3]]});
  assert.deepEqual(cameraOriginal.mapActions.map(b=>b.label),['1 Originalentität anzeigen']);
  assert.equal(cameraOriginal.rows[3][0].label,'Kamera in Home Assistant öffnen');assert.deepEqual(cameraOriginal.calls,[]);
  // Existing adapter-less button availability is unchanged.
  const legacy=deviceOriginalShortcut(brain,{nodes:nodes.slice(0,2),legacyAdapter:true});
  assert.deepEqual(legacy.mapActions.map(b=>b.label),['2 Originalentitäten anzeigen']);assert.deepEqual(legacy.calls,[]);
 });
 test(brainPath+' singleton shortcut, individual rows and embedded or unselected views remain unchanged',()=>{
  const singleton=deviceOriginalShortcut(brain,{nodes:[originalNode('light.a')],originals:['light.a']});
  assert.equal(singleton.deviceOriginal.key,'light.a');assert.deepEqual(singleton.mapActions.map(b=>b.label),['Original in Home Assistant öffnen']);
  assert.deepEqual(singleton.mapActions[0].classes,['brain-device-original']);assert.deepEqual(singleton.rows,[[]]);assert.deepEqual(singleton.calls,[]);
  const singletonCamera=deviceOriginalShortcut(brain,{nodes:[originalNode('camera.d')],originals:['camera.d'],cameras:['camera.d']});
  assert.equal(singletonCamera.deviceOriginal,undefined);assert.deepEqual(singletonCamera.mapActions,[]);
  assert.equal(singletonCamera.rows[0][0].label,'Kamera in Home Assistant öffnen');assert.deepEqual(singletonCamera.calls,[]);
  const unavailable=deviceOriginalShortcut(brain,{nodes:[originalNode('light.a')],originals:[]});assert(unavailable.mapActions[0].disabled);assert.deepEqual(unavailable.calls,[]);
  const nodes=[originalNode('light.a'),originalNode('switch.b')],originals=nodes.map(n=>n.key);
  for(const scope of [{embedded:true},{selected:false}]){
   const f=deviceOriginalShortcut(brain,{nodes,originals,...scope});assert.deepEqual(f.mapActions,[]);
   assert.equal(f.rows[0][0].disabled,false);assert.equal(f.rows[1][0].disabled,false);assert.deepEqual(f.calls,[]);
  }
 });
}
