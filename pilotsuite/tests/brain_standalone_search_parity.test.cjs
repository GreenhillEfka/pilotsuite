'use strict';
// Exercise actual current-scope candidate and search selection closures,
// including already admitted typed passive inventory; never simulate a grant.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const norm=x=>JSON.parse(JSON.stringify(x));
for(const file of ['../../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/web/app-panel/brain-v7.js']){
 const raw=fs.readFileSync(path.resolve(__dirname,file),'utf8'),clean=raw.replace(/^import .*\n/gm,'').replaceAll('export function','function');
 const slice=(a,b)=>{const first=raw.indexOf(a),last=raw.indexOf(b,first);assert(first>=0&&last>first);return raw.slice(first,last);};
 const source=slice('  function currentSearchCandidates(){','  let searchGeneration=')+slice('  function locateSearchResult(target){','  function refreshSearch(');
 const anchor='binary_sensor.office',other='binary_sensor.other',climate='climate.passive',vacuum='vacuum.passive',passiveScene='scene.passive',activeScene='scene.active',light='light.original',foreign='climate.foreign';
 function fixture({mapped=false,retireOnDraw=false,denseRetirement=false,denseRebind=false,denseCurrent=false}={}){
  const calls={read:0,action:0,card:0,mark:[],inventory:[],draw:0,fallback:0},view={isConnected:true},stage={hidden:false,focus(){},scrollIntoView(){}},pin={dataset:{brainKey:climate},hidden:false},slot={hidden:true,children:[],append(x){this.children.push(x);},replaceChildren(){this.children=[];}},searchSelection={hidden:true,textContent:''};
  let allowed=true;
  const ctx={zone:{key:anchor,label:'Office'},clean:[{key:anchor,label:'Office'},{key:other,label:'Other'}],rules:[],sensors:[],lights:[{entity:light,name:'Original lamp'}],
   scopedConcrete:new Set([light]),scopedStandaloneInventory:new Map([[climate,'Passive thermostat'],[vacuum,'Passive vacuum'],[passiveScene,'Passive scene'],[activeScene,'conflicting passive label'],[light,'conflicting passive lamp']]),
   scopedScenes:[{entity:activeScene,name:'Existing scene card'}],scopedSearchRuleBindings:[],scopedDevices:[],scopedPlayers:[],scopedCameras:[],
   denseScopeCurrentForInventory:key=>allowed&&key===ctx.zone?.key&&view.isConnected,
   memberName:id=>id,currentOverview:()=>[{zone:anchor,zoneName:'Office',kind:'entity',id:foreign,label:'Old foreign hint'},{zone:anchor,zoneName:'Office',kind:'entity',id:climate,label:'Old thermostat hint'},{zone:other,zoneName:'Other',kind:'entity',id:'light.other',label:'Other zone lamp'}],
   embedded:false,view,stage,selected:null,selectedDevice:null,selectedSensor:null,denseMode:denseRetirement||denseRebind||denseCurrent?{group:'climate',page:0}:null,searchGeneration:0,searchInput:{value:'fixture'},searchSelection,
   scene:mapped?{manualCameraRevision:0,flyTo:(key,options)=>{calls.mark.push(key);ctx.flightCurrent=options?.current;return true;}}:null,
   cancelSearchFlight:()=>{ctx.searchGeneration++;},clearSearchSelection:()=>{},refreshSearch:()=>{},drawLevel:()=>{calls.draw++;if(retireOnDraw)allowed=false;if(denseRetirement){ctx.zone=null;ctx.scopedStandaloneInventory.clear();ctx.searchGeneration++;}if(denseRebind)ctx.scopedStandaloneInventory=new Map(ctx.scopedStandaloneInventory);},
   showZone:()=>calls.read++,onDrill:()=>{calls.read++;return Promise.resolve();},
   scopedNames:new Map(),regions:{querySelectorAll:()=>mapped?[pin]:[]},controls:{querySelectorAll:()=>[]},
   focusInventorySearch:id=>{if(!allowed||!ctx.scopedStandaloneInventory.has(id))return false;calls.inventory.push(id);return true;},focusMapOrList:()=>calls.fallback++,
   sceneSearchSlot:slot,elem:()=>({isConnected:true,focus(){},scrollIntoView(){}}),button(){},
   mountSceneCard:(zone,entry,_slot,current)=>{assert.equal(zone,anchor);assert.equal(entry.entity,activeScene);assert(current());calls.card++;return true;},
   clearSceneSearchCard:()=>{slot.hidden=true;},onOriginalEntity:()=>calls.action++,onEntityDetails:()=>calls.action++};
  vm.createContext(ctx);vm.runInContext(clean+'\n'+source+';this.candidates=currentSearchCandidates;this.locate=locateSearchResult;',ctx);
  const target=id=>({zone:anchor,kind:'entity',id});
  return {ctx,calls,pin,slot,searchSelection,target,setAllowed:value=>{allowed=value;}};
 }
 test(file+' actual selected search indexes exact passive typed standalone inventory, not stale overview or conflicting active names',()=>{
  const f=fixture(),rows=norm(f.ctx.candidates()),local=rows.filter(x=>x.zone===anchor&&x.kind==='entity');
  assert.deepEqual(local.map(x=>[x.id,x.label]).sort(),[[light,'Original lamp'],[climate,'Passive thermostat'],[vacuum,'Passive vacuum'],[passiveScene,'Passive scene'],[activeScene,'Existing scene card']].sort());
  assert.equal(rows.filter(x=>x.id===foreign).length,0);assert(rows.some(x=>x.id==='light.other'&&x.zone===other));
  f.setAllowed(false);const after=norm(f.ctx.candidates());assert(!after.some(x=>[climate,vacuum,passiveScene].includes(x.id)));assert(after.some(x=>x.id===light));assert(after.some(x=>x.id===activeScene));
 });
 test(file+' selecting already admitted passive climate/vacuum/scene marks or focuses only existing map/index; active scene card preserved',()=>{
  const map=fixture({mapped:true});map.ctx.locate(map.target(climate));assert.deepEqual(map.calls.mark,[climate]);assert.equal(map.pin.dataset.brainSearchHit,'');assert.equal(map.searchSelection.textContent,'Passive thermostat · auf der Karte markiert.');assert.equal(map.calls.read+map.calls.action+map.calls.card,0);assert.equal(typeof map.ctx.flightCurrent,'function');assert.equal(map.ctx.flightCurrent(),true);map.setAllowed(false);assert.equal(map.ctx.flightCurrent(),false);
  const list=fixture();list.ctx.locate(list.target(vacuum));list.ctx.locate(list.target(passiveScene));assert.deepEqual(list.calls.inventory,[vacuum,passiveScene]);assert.equal(list.searchSelection.textContent,'Passive scene · in der Entitätenliste gefunden.');assert.equal(list.calls.read+list.calls.action+list.calls.card,0);assert.equal(list.slot.hidden,true);
  list.ctx.locate(list.target(activeScene));assert.equal(list.calls.card,1);assert.equal(list.calls.read+list.calls.action,0);
 });
 test(file+' revoked passive scope or unconfirmed old overview hint never opens another route/card or focuses stale entry',()=>{
  const f=fixture();f.setAllowed(false);f.ctx.locate(f.target(climate));f.ctx.locate(f.target(passiveScene));f.ctx.locate(f.target(foreign));assert.deepEqual(f.calls,{read:0,action:0,card:0,mark:[],inventory:[],draw:0,fallback:0});
  const current=fixture({denseCurrent:true});current.ctx.locate(current.target(vacuum));
  assert.deepEqual(current.calls,{read:0,action:0,card:0,mark:[],inventory:[vacuum],draw:2,fallback:0});assert.equal(current.searchSelection.hidden,false);
  for(const options of [{denseRetirement:true},{denseRebind:true}]){
   const dense=fixture(options);dense.ctx.locate(dense.target(climate));
   assert.deepEqual(dense.calls,{read:0,action:0,card:0,mark:[],inventory:[],draw:1,fallback:0});assert.equal(dense.searchSelection.hidden,true);
  }
  const rebound=fixture({mapped:true});rebound.ctx.locate(rebound.target(climate));assert.equal(rebound.ctx.flightCurrent(),true);
  rebound.ctx.scopedStandaloneInventory=new Map(rebound.ctx.scopedStandaloneInventory);assert.equal(rebound.ctx.flightCurrent(),false);
  const during=fixture({retireOnDraw:true});during.ctx.locate(during.target(vacuum));assert.deepEqual(during.calls,{read:0,action:0,card:0,mark:[],inventory:[],draw:1,fallback:0});assert.equal(during.searchSelection.hidden,true);
 });
 // Only the existing cross-zone hint may survive, after exact selected membership.
 function serviceFixture(relation='shared_service',id='media_player.move'){
  const f=fixture(),{ctx,calls}=f,tag='office',name='Sonos Move',registry_id='c'.repeat(32);
  const item={entity:id,registry_id,name,relation},member={entity:id,label_ids:[tag],relation};
  const scope={original_inventory:{schema:'pilotsuite/workspace-originals/1',anchor,truncated:false,items:[item]},
   label_membership:{truncated:false,items:[member]},members:[]};
  const entities={[anchor]:{entity_id:anchor,labels:['habitus_zone',tag]},[id]:{entity_id:id,id:registry_id,labels:[tag,'other']}};
  const hint={zone:anchor,kind:'entity',id,zoneName:'Office',label:'Obsolete name'};
  ctx.currentOverview=()=>[hint];ctx.mediaSiblingScope=key=>key===anchor?{scope,entities}:null;
  ctx.overviewKey=row=>JSON.stringify([row.zone,row.kind,row.id]);ctx.rejectedOverview=new Set();
  ctx.onDrill=async key=>{calls.read++;ctx.zone={key,label:'Office'};};
  return {...f,hint,item,member,scope,entities,id};
 }
 for(const relation of ['shared_service','service_zone']){
  test(file+' search explains '+relation+' on the existing scoped read without any map, player or Original grant',async()=>{
   const f=serviceFixture(relation),{ctx,hint,calls,searchSelection}=f;
   ctx.zone=null;ctx.locate(hint);await new Promise(resolve=>setImmediate(resolve));
   assert.equal(searchSelection.hidden,false);
   assert.equal(searchSelection.textContent,'Sonos Move · '+(relation==='shared_service'?'In mehreren Zonen genutzt':'Dieser Zone zugeordnet')+' · Kein eigener Kartenpunkt.');
   const local=ctx.candidates().filter(row=>row.id===hint.id);assert.equal(local.length,1);
   assert.equal(local[0].label,'Sonos Move');assert.equal(local[0].zone,anchor);
   ctx.locate(local[0]);assert.equal(ctx.rejectedOverview.size,0);
   assert.deepEqual(calls,{read:1,action:0,card:0,mark:[],inventory:[],draw:0,fallback:0});
   assert.deepEqual(ctx.scopedPlayers,[]);assert(!ctx.scopedConcrete.has(f.id));assert(!ctx.scopedStandaloneInventory.has(f.id));
   f.item.relation=f.member.relation='service_zone';ctx.locate(local[0]);
   assert.equal(searchSelection.textContent,'Sonos Move · Dieser Zone zugeordnet · Kein eigener Kartenpunkt.');
  });
 }
 test(file+' passive search refuses retired, conflicting, missing and foreign proofs and never borrows a name',async()=>{
  for(const invalidate of [
   f=>f.setAllowed(false),f=>f.ctx.mediaSiblingScope=()=>null,f=>f.scope.original_inventory.anchor=other,
   f=>f.scope.label_membership.items=[],f=>f.member.relation='service_zone',f=>f.member.label_ids=['wrong'],
   f=>f.scope.original_inventory.truncated=true,f=>f.scope.label_membership.truncated=true,
   f=>f.scope.original_inventory.items.push(f.item),f=>f.scope.label_membership.items.push(f.member),
   f=>f.item.entity='media_player.foreign',f=>f.entities[f.id].labels=[],f=>f.entities[f.id].id='d'.repeat(32)
  ]){
   const f=serviceFixture(),{ctx,hint,searchSelection}=f;
   assert.equal(ctx.candidates().filter(row=>row.id===f.id).length,1);
   invalidate(f);assert(!ctx.candidates().some(row=>row.id===f.id));
   ctx.locate(hint);assert.equal(searchSelection.hidden,true);
   ctx.zone=null;ctx.locate(hint);await new Promise(resolve=>setImmediate(resolve));
   assert.equal(searchSelection.textContent,'Zuordnung nicht mehr bestätigt. Kein Punkt ausgewählt.');
   assert.equal(f.calls.read,1);assert.equal(f.calls.action,0);
  }
 });
 test(file+' stale same-key owner cannot explain a passive service after registry replacement',()=>{
  for(const field of ['id','registry_id']){
   const f=serviceFixture(),{ctx,entities,scope,id}=f;
   scope.visual_id='registry:'+'a'.repeat(32);entities[anchor][field]='a'.repeat(32);
   const hit=ctx.candidates().find(row=>row.id===id);assert(hit);
   entities[anchor][field]='e'.repeat(32);
   assert(!ctx.candidates().some(row=>row.id===id));
   ctx.locate(hit);assert(ctx.searchSelection.hidden);
   assert.deepEqual(f.calls,{read:0,action:0,card:0,mark:[],inventory:[],draw:0,fallback:0});
  }
 });
 test(file+' no new player catalogue or second entry for existing cards and no service inferred from names',()=>{
  const f=serviceFixture();f.ctx.currentOverview=()=>[];assert(!f.ctx.candidates().some(row=>row.id===f.id));
  const typed=serviceFixture();typed.ctx.scopedConcrete.add(typed.id);typed.ctx.scopedPlayers.push(typed.id);
  const results=typed.ctx.candidates().filter(row=>row.id===typed.id);assert.equal(results.length,1);assert.equal(results[0].label,typed.id);
  const vacuumCase=serviceFixture('shared_service',vacuum);
  const matched=vacuumCase.ctx.candidates().filter(row=>row.id===vacuum);assert.equal(matched.length,1);assert.equal(matched[0].label,'Passive vacuum');
 });
 function appWatch({ctx,scope}){
  const panelFile=file.replace(/native_brain\.js$/,'zone.js').replace(/brain-v7\.js$/,'zone-v27.js');
  const panel=fs.readFileSync(path.resolve(__dirname,panelFile),'utf8');
  const start=panel.indexOf('mediaSiblingScope:',panel.indexOf('async showNativeBrain(')),end=panel.indexOf('onMediaAction:',start);
  assert(start>=0&&end>start);let watching=true;
  const basis={ha:{panelContract:{legacy:false}}},mediaScope={scope,anchor,current:()=>true};
  const ticket={anchor,registryReady:true,registryCurrent:()=>watching};
  ctx.mediaSiblingScope=new Function('inAppShell','mediaScope','mediaCurrent','originalDrill',
   'return ({'+panel.slice(start,end)+'}).mediaSiblingScope;').call(basis,true,mediaScope,()=>true,ticket);
  return {stop:()=>{watching=false;},legacy:()=>{basis.ha.panelContract.legacy=true;},resume:()=>{watching=true;basis.ha.panelContract.legacy=false;}};
 }
 test(file+' selected App search needs a still-current registry watch when display rows are not supplied',()=>{
  const f=serviceFixture(),{ctx,scope,id}=f;
  const watch=appWatch(f);
  const found=()=>ctx.candidates().filter(row=>row.id===id);
  assert.equal(found().length,1);const hit=found()[0];watch.stop();
  assert.equal(found().length,0);ctx.locate(hit);assert(ctx.searchSelection.hidden);
  assert.equal(ctx.mediaSiblingScope(anchor).scope,scope,'existing sibling path retains its own checks');
  assert.equal(f.calls.read+f.calls.action,0);
 });
 function observePassiveStatus(f){
  const {ctx}=f;
  Object.assign(ctx,{denseWithdrawn:false,denseProjection:null,denseScopeCurrent:()=>true,miniAnatomy:null,latestStates:null,
   searchResultKeys:new WeakMap(),zoneSearch:{},searchRegistry:{},registryLoading:false,refreshAssistantDraft(){},
   searchCaption:{},overviewSearch:[],loadRegistrySearch:null,searchHelp:{},registryStatus:'ready',overviewRows:new Map(),
   searchClear:{},searchResults:{replaceChildren(){}},searchStatus:{}});
  const update=slice('  function directDeviceSelectionRetired(){','  function withdrawDenseCoverage(')+
   slice('  function refreshSelectedSegmentPresence(){','  function resetActivePaths(){')+
   slice('  const updateSensors=states=>{','checkHitChoice();')+'};';
  const refresh=slice('  function refreshSearch(','  const resetRegistry=');
  vm.runInContext('const searchKey=brainSearchKey;'+update+refresh+';this.tick=()=>updateSensors({});this.refresh=()=>refreshSearch(false);',ctx);
  const hit=ctx.candidates().find(row=>row.id===f.id);assert(hit);ctx.locate(hit);
  assert(!f.searchSelection.hidden);assert.match(f.searchSelection.textContent,/In mehreren Zonen genutzt/);
  return hit;
 }
 test(file+' previously displayed passive status retires on retained click after receipt loss, without a new drill',()=>{
  for(const drop of [f=>f.setAllowed(false),f=>f.ctx.zone=null,f=>f.ctx.zone={key:other,label:'Other'},
    f=>f.entities[f.id].labels=[],f=>f.ctx.scopedConcrete.add(f.id),
    f=>{const rebound={...f.scope};f.ctx.mediaSiblingScope=()=>({scope:rebound,entities:f.entities});}]){
   const f=serviceFixture(),hit=observePassiveStatus(f);drop(f);f.ctx.locate(hit);
   assert.equal(f.searchSelection.textContent,'');assert(f.searchSelection.hidden);
   assert.deepEqual(f.calls,{read:0,action:0,card:0,mark:[],inventory:[],draw:0,fallback:0});
  }
 });
 test(file+' refresh rechecks only the displayed passive receipt, including an identical replacement read',()=>{
  for(const invalidate of [f=>f.ctx.currentOverview=()=>[],f=>f.ctx.mediaSiblingScope=()=>({scope:{...f.scope},entities:f.entities}),
    f=>f.item.relation=f.member.relation='service_zone',f=>f.scope.label_membership.items=[],
    f=>f.item.registry_id=f.entities[f.id].id='e'.repeat(32)]){
   const f=serviceFixture();observePassiveStatus(f);f.ctx.refresh();assert(!f.searchSelection.hidden);
   invalidate(f);f.ctx.refresh();assert(f.searchSelection.hidden);assert.equal(f.searchSelection.textContent,'');
   assert.equal(f.calls.action+f.calls.card+f.calls.read,0);
  }
 });
 test(file+' ranked service result keeps its read identity and an old button cannot bind to a replacement',()=>{
  const f=serviceFixture(),{ctx,searchSelection}=f;observePassiveStatus(f);
  const clicks=[];ctx.searchResults.append=()=>{};ctx.searchInput.value='Sonos Move';
  ctx.button=(_,caption,click)=>{clicks.push(click);return {append(){},setAttribute(){}};};
  ctx.refresh();assert.equal(clicks.length,1);clicks[0]();
  assert.equal(searchSelection.textContent,'Sonos Move · In mehreren Zonen genutzt · Kein eigener Kartenpunkt.');
  const rebound={...f.scope};ctx.mediaSiblingScope=()=>({scope:rebound,entities:f.entities});
  clicks[0]();assert(searchSelection.hidden);assert.equal(searchSelection.textContent,'');
  assert.equal(f.calls.read+f.calls.action+f.calls.card,0);
 });
 test(file+' state delivery retires passive status after silent watch loss or in-place legacy change',()=>{
  for(const legacy of [false,true]){
   const f=serviceFixture(),{ctx}=f;
   const watch=appWatch(f);
   observePassiveStatus(f);ctx.tick();assert(!f.searchSelection.hidden);
   if(legacy)watch.legacy();else watch.stop();
   ctx.tick();assert.equal(f.searchSelection.textContent,'');assert(f.searchSelection.hidden);
   watch.resume();ctx.tick();assert(f.searchSelection.hidden);
   assert.equal(f.calls.action+f.calls.card+f.calls.read,0);
  }
 });
 test(file+' lost passive receipt cannot clear a newer scene status or close the existing card',()=>{
  const f=serviceFixture(),hit=observePassiveStatus(f);f.ctx.locate(f.target(activeScene));
  const message=f.searchSelection.textContent;assert.match(message,/bestätigte Szene/);assert(!f.slot.hidden);
  f.setAllowed(false);f.ctx.tick();f.ctx.refresh();f.ctx.locate(hit);
  assert(!f.searchSelection.hidden);assert.equal(f.searchSelection.textContent,message);assert(!f.slot.hidden);
  assert.equal(f.calls.card,1);assert.equal(f.calls.read+f.calls.action,0);
 });

 // Extract the actual Native host method and its existing concrete Original
 // exclusion; no fake capability or generic callback is granted by the test.
 const panelFile=file.replace(/native_brain\.js$/,'zone.js').replace(/brain-v7\.js$/,'zone-v27.js');
 const panel=fs.readFileSync(path.resolve(__dirname,panelFile),'utf8');
 function nativeAccess(f,{app=false,legacy=false,held=false}={}){
  const a=panel.indexOf('function nativeOriginalEntities('),b=panel.indexOf('// A sent Recorder request',a),
    start=panel.indexOf('  prepareBrainPassiveMediaOriginal('),end=panel.indexOf("  // The App's native facade",start);
  assert(a>=0&&b>a&&start>=0&&end>start,'Native dedicated shared-media Original path missing');
  const C=new Function(panel.slice(a,b)+';return class {\n'+panel.slice(start,end)+'};')();
  const {scope,id,entities}=f;
  scope.visual_id='registry:'+'a'.repeat(32);entities[anchor].id='a'.repeat(32);
  const calls=[],opened=[];let current=true,revoked=false,lease=true,response=structuredClone(scope),release;
  const deferred=new Promise(ok=>release=ok);
  const host=Object.assign(new C(),{dataset:app?{pilotAppShell:'true'}:{},ha:{entities,states:{[id]:{entity_id:id,state:'playing',attributes:{}}},panelContract:{legacy}},
    workspaceRetirementObserved:()=>revoked,nativeRetirementScopeCurrent:()=>lease,
    async call(type,req){calls.push([type,req]);if(held)await deferred;return response;},
    openNativeEntity(entity,origin){opened.push([entity,origin]);return true;}});
  const connection={connected:true},user={id:'fixture-owner',is_admin:true},win={location:{pathname:'/pilotsuite-zone',search:''}},root={isConnected:true};
  Object.assign(host.ha,{user,connection});root.hass={...host.ha};
  const doc={hidden:false,visibilityState:'visible',defaultView:win,querySelector:selector=>selector==='home-assistant'?root:null};
  Object.assign(host,{ownerDocument:doc,parentNode:root,isConnected:true,offline:false,nativeView:'brain'});
  const origin=()=>({isConnected:true,ownerDocument:host.ownerDocument,parentNode:host});
  const prep=(proof={scope,owner:scope.visual_id,registry_id:f.item.registry_id,tag:f.member.label_ids[0]})=>host.prepareBrainPassiveMediaOriginal(anchor,id,proof,()=>current);
  return {host,doc,win,root,origin,prep,calls,opened,release,retire:()=>{current=false;},revoke:()=>{revoked=true;},dropLease:()=>{lease=false;},setResponse:value=>{response=value;},response:()=>response};
 }
 function visibleOriginal(f,access){
  const {ctx,searchSelection}=f;const buttons=[];const container={};
  ctx.zoneSearch=container;ctx.preparePassiveOriginal=(anchorArg,id,proof)=>{assert.equal(anchorArg,anchor);assert.equal(id,f.id);return access.prep(proof);};
  searchSelection.after=node=>{assert.equal(node,buttons.at(-1));};
  ctx.button=(parent,label,action)=>{assert.equal(parent,container);const node={label,disabled:false,isConnected:true,ownerDocument:access.host.ownerDocument,parentNode:access.host,dataset:{},click:action,
    closest:()=>null,getClientRects:()=>node.isConnected?[{}]:[],remove(){node.isConnected=false;}};buttons.push(node);return node;};
  // Use the real selection clear function, not the older fixture stub.
  vm.runInContext(slice('  function clearSearchSelection(){','  function locateSearchResult(target){'),ctx);
  const select=()=>{const hit=ctx.candidates().find(row=>row.id===f.id);assert(hit);ctx.locate(hit);return buttons.at(-1);};
  return {buttons,select};
 }
 async function deviceSearch({held=false,partial=false,many=false,app=false,mutate}={}){
  const f=serviceFixture(),{ctx,id,entities}=f,device='speaker_ab',results=[];
  entities[id].device_id=device;
  const group={id:device,name:'Tragbares Radio',entities:[id]};
  if(many){
   const extra='media_player.extra',registry_id='d'.repeat(32);
   group.entities.push(extra);entities[extra]={...entities[id],entity_id:extra,id:registry_id};
   f.scope.original_inventory.items.push({...f.item,entity:extra,registry_id});
   f.scope.label_membership.items.push({...f.member,entity:extra});
  }
  observePassiveStatus(f);
  const access=nativeAccess(f,{held,app}),ui=visibleOriginal(f,access),original=ctx.button;
  let focused=null,indexReads=0;
  Object.assign(ctx,{zone:null,registryGeneration:0,registryExpiry:null,registrySearch:[],searchRegistryStatus:{},
   currentOverview:()=>ctx.registrySearch.filter(row=>!ctx.rejectedOverview.has(ctx.overviewKey(row))),
   loadRegistrySearch:async()=>{indexReads++;return {partial,scopes:[{anchor,rules:[],devices:[group],members:group.entities.map(entity=>({entity,name:'Move'}))}]};},
   button(parent,label,click){if(parent===ctx.zoneSearch)return original(parent,label,click);
    const entry={click,append(){},setAttribute(){},focus(){focused=entry;}};results.push(entry);return entry;},
   setTimeout(){},clearTimeout(){}});
  Object.assign(ctx.searchResults,{getRootNode:()=>({activeElement:focused}),append(){},replaceChildren(){results.length=0;focused=null;}});
  vm.runInContext(slice('  searchRegistry.onclick=async()=>{',"  searchInput.addEventListener('input'"),ctx);
  ctx.searchInput.value=group.name;await ctx.searchRegistry.onclick();assert.equal(results.length,1);
  results[0].focus();ctx.refreshSearch();assert.equal(focused,results[0]);
  mutate?.(f);results[0].click();await new Promise(ok=>setImmediate(ok));
  assert.equal(indexReads,1);assert.equal(f.calls.read,1);assert.equal(f.calls.card+f.calls.action+access.calls.length+access.opened.length,0);
  assert.deepEqual(f.calls.mark,[]);assert.deepEqual(ctx.scopedPlayers,[]);
  return {...f,access,ui,device};
 }
 test(file+' device name reaches only a verified shared Original after deliberate click',async()=>{
  const f=await deviceSearch(),[button]=f.ui.buttons;
  assert.equal(f.searchSelection.textContent,'Sonos Move · In mehreren Zonen genutzt · Kein eigener Kartenpunkt.');
  assert.equal(f.ctx.rejectedOverview.size,0);assert.equal(f.ui.buttons.length,1);
  await button.click();assert.deepEqual(f.access.calls,[['workspace',{anchor}]]);assert.deepEqual(f.access.opened,[[f.id,button]]);
 });
 test(file+' partial, ambiguous, foreign or unsupported device never substitutes an Original',async()=>{
  for(const opts of [{many:true},{partial:true},{app:true},{mutate:f=>{f.entities[f.id].device_id='different';}},
   {mutate:f=>{delete f.entities[f.id].device_id;}},{mutate:f=>Object.defineProperty(f.entities[f.id],'device_id',{get:()=> 'speaker_ab'})},
   {mutate:f=>{f.item.relation=f.member.relation='service_zone';}},{mutate:f=>f.setAllowed(false)}]){
   const f=await deviceSearch(opts);assert.equal(f.ui.buttons.length,0);
   if(opts.many)assert.equal(f.searchSelection.textContent,'Kein eindeutiger Gerätetreffer. Bitte nach der Entität suchen.');
  }
 });
 test(file+' observed device change retires the button even after restoration',async()=>{
  const f=await deviceSearch(),[button]=f.ui.buttons,row=f.entities[f.id];assert(button);
  row.device_id='other';f.ctx.tick();row.device_id=f.device;f.ctx.tick();
  assert(!button.isConnected);await button.click();assert.deepEqual(f.access.calls,[]);
 });
 test(file+' held Original denies device replacement, revoke, expiry and observed A-B-A',async()=>{
  for(const drop of [f=>{f.entities[f.id].device_id='other';},f=>f.access.revoke(),f=>{f.ctx.registrySearch=[];},
   f=>{f.entities[f.id]={...f.entities[f.id]};},f=>{f.ctx.zone={key:other};},
   f=>{f.entities[f.id].device_id='other';f.ctx.tick();f.entities[f.id].device_id=f.device;}]){
   const f=await deviceSearch({held:true}),[button]=f.ui.buttons;
   assert(button);const wait=button.click();assert.equal(f.access.calls.length,1);drop(f);f.access.release();await wait;
   assert.deepEqual(f.access.opened,[]);assert.equal(f.access.calls.length,1);
  }
 });
 test(file+' Full shared media sibling opens one exact Native stock Original; no exclusive point or action grant',async()=>{
  const f=serviceFixture(),access=nativeAccess(f),ui=visibleOriginal(f,access),button=ui.select();
  assert.equal(f.searchSelection.textContent,'Sonos Move · In mehreren Zonen genutzt · Kein eigener Kartenpunkt.');
  assert.equal(button.label,'Home-Assistant-Original öffnen');assert.equal(button.dataset.brainPassiveOriginal,'');
  assert.deepEqual(access.calls,[]);assert.deepEqual(access.opened,[]);
  assert(!f.ctx.scopedConcrete.has(f.id));assert(!f.ctx.scopedStandaloneInventory.has(f.id));assert.deepEqual(f.ctx.scopedPlayers,[]);
  await button.click();assert.deepEqual(access.calls,[['workspace',{anchor}]]);assert.deepEqual(access.opened,[[f.id,button]]);
  assert.equal(f.calls.read+f.calls.action+f.calls.card,0);assert.equal(button.disabled,false);
  f.ctx.clearSearchSelection();assert(!button.isConnected);await button.click();assert.equal(access.calls.length,1);
 });
 test(file+' Full passive direct Original is absent for ordinary service, vacuum, App/legacy or mismatched selected owner',()=>{
  for(const [relation,id,opts] of [['service_zone','media_player.move',{}],['shared_service','vacuum.mobile',{}],['shared_service','media_player.move',{app:true}],['shared_service','media_player.move',{legacy:true}]]){
   const f=serviceFixture(relation,id),access=nativeAccess(f,opts),ui=visibleOriginal(f,access);ui.select();
   assert.equal(ui.buttons.length,0);assert.deepEqual(access.calls,[]);assert.deepEqual(access.opened,[]);
  }
  const f=serviceFixture(),access=nativeAccess(f);assert.equal(access.prep({scope:f.scope,owner:'registry:'+'e'.repeat(32),registry_id:f.item.registry_id,tag:f.member.label_ids[0]}),null);
 });
 test(file+' Full passive direct Original denies stale selected proof and fresh identity/membership/visibility changes',async()=>{
  for(const drop of [
   (f,a)=>a.retire(),(f,a)=>a.revoke(),(f,a)=>a.dropLease(),(f,a)=>{a.host.ha.panelContract.legacy=true;},
   (f,a)=>{a.host.ha.states[f.id].state='unavailable';},(f,a)=>{f.entities[f.id].id='e'.repeat(32);},
   (f,a)=>{f.entities[anchor].labels=[];},(f,a)=>{f.ctx.scopedConcrete.add(f.id);},(f,a)=>{f.ctx.currentOverview=()=>[];}
  ]){
   const f=serviceFixture(),access=nativeAccess(f),ui=visibleOriginal(f,access),button=ui.select();drop(f,access);await button.click();
   assert.deepEqual(access.calls,[]);assert.deepEqual(access.opened,[]);
  }
  for(const mutate of [
   x=>{x.visual_id='registry:'+'e'.repeat(32);},x=>{x.original_inventory.items[0].registry_id='e'.repeat(32);},
   x=>{x.original_inventory.truncated=true;},x=>{x.label_membership.items[0].relation='service_zone';},
   x=>{x.label_membership.items[0].label_ids=['wrong'];},x=>{x.original_inventory.items.push({...x.original_inventory.items[0]});},
   x=>{x.members.push({entity:x.original_inventory.items[0].entity});},x=>{x.device_scope={standalone:[x.original_inventory.items[0].entity]};},
   x=>{x.device_scope={devices:[{entities:[x.original_inventory.items[0].entity]}]};},
   x=>{x.device_scope={media_capabilities:{[x.original_inventory.items[0].entity]:{play:true}}};}
  ]){
   const f=serviceFixture(),access=nativeAccess(f),ui=visibleOriginal(f,access),button=ui.select();mutate(access.response());
   await button.click();assert.equal(access.calls.length,1);assert.deepEqual(access.opened,[]);assert(!button.isConnected);
  }
 });
 test(file+' Full passive Original held response cannot dispatch after stale selection, registry, route, or retirement; duplicate click single read',async()=>{
  for(const drop of [(f,a)=>f.ctx.clearSearchSelection(),(f,a)=>f.ctx.zone={key:other},(f,a)=>a.retire(),(f,a)=>a.revoke(),(f,a)=>a.dropLease(),(f,a)=>{f.entities[f.id]={...f.entities[f.id]};}]){
   const f=serviceFixture(),access=nativeAccess(f,{held:true}),ui=visibleOriginal(f,access),button=ui.select();
   const opening=button.click();await button.click();assert.equal(access.calls.length,1);drop(f,access);access.release();await opening;
   assert.deepEqual(access.opened,[]);assert.equal(access.calls.length,1);
  }
 });
 test(file+' shared Original denies a sole selected label or invalid current label signature before publishing a button',()=>{
  for(const labels of [['office'],['office','office'],['office',null],['office',''],['office','not a tag'],['office','habitus_zone'],['office',{}],['office',, 'other'],'office',[]]){
   const f=serviceFixture(),access=nativeAccess(f),row=f.entities[f.id];row.labels=labels;
   assert.equal(access.prep(),null);assert.deepEqual(access.calls,[]);assert.deepEqual(access.opened,[]);
   row.labels=['office','other'];assert.equal(access.prep(),null,'restored labels cannot revive this same selected read');
  }
  const f=serviceFixture(),access=nativeAccess(f);f.entities[anchor].labels=['habitus_zone','office','office'];assert.equal(access.prep(),null);
 });
 test(file+' shared Original held reply denies in-place label loss or replacement, and observed restoration cannot revive this receipt',async()=>{
  for(const mutate of [(row)=>row.labels.splice(1,1),(row)=>row.labels.splice(1,1,'unrelated'),(row)=>row.labels.splice(0,1),(row)=>row.labels.push('other'),(row)=>row.labels.push('habitus_zone')]){
   const f=serviceFixture(),access=nativeAccess(f,{held:true}),ui=visibleOriginal(f,access),button=ui.select(),map=f.entities,row=map[f.id];
   const opening=button.click();assert.equal(access.calls.length,1);mutate(row);assert.equal(f.entities,map);assert.equal(f.entities[f.id],row);
   f.ctx.checkPassiveStatus(f.ctx.passiveServiceHits(f.ctx.currentOverview()));assert(!button.isConnected);
   row.labels.splice(0,row.labels.length,'office','other');access.release();await opening;
   assert.deepEqual(access.opened,[]);assert.equal(access.calls.length,1);assert.equal(access.prep(),null);
   ui.select();assert.equal(ui.buttons.length,1,'same read cannot publish a replacement Original');
  }
 });
 test(file+' shared Original final held response independently sees in-place label change without a state delivery',async()=>{
  const f=serviceFixture(),access=nativeAccess(f,{held:true}),ui=visibleOriginal(f,access),button=ui.select(),row=f.entities[f.id];
  const opening=button.click();row.labels.splice(1,1,'unrelated');access.release();await opening;
  assert.deepEqual(access.opened,[]);assert.equal(access.calls.length,1);row.labels=['office','other'];assert.equal(access.prep(),null);
 });
 test(file+' shared Original preserves label order equivalence but server shared relation remains mandatory and new explicit read is distinct',async()=>{
  const f=serviceFixture(),access=nativeAccess(f),lease=access.prep();assert(lease?.current());
  f.entities[f.id].labels.reverse();f.entities[anchor].labels.reverse();assert(lease.current());
  assert(await lease.open(access.origin(),()=>true));assert.equal(access.calls.length,1);assert.equal(access.opened.length,1);
  f.entities[f.id].labels=['office','unrelated'];assert(!lease.current());f.entities[f.id].labels=['office','other'];assert.equal(access.prep(),null);
  const distinct={...f.scope};assert(access.prep({scope:distinct,owner:f.scope.visual_id,registry_id:f.item.registry_id,tag:f.member.label_ids[0]})?.current());
  const g=serviceFixture(),other=nativeAccess(g);g.entities[g.id].labels=['office','arbitrary_nonzone'];
  const admitted=other.prep();assert(admitted?.current());other.response().original_inventory.items[0].relation='service_zone';other.response().label_membership.items[0].relation='service_zone';
  assert(!await admitted.open(other.origin(),()=>true));assert.equal(other.calls.length,1);assert.deepEqual(other.opened,[]);
 });
 test(file+' Native shared Original requires current stock path/root/document/actor and same physical origin before any read',async()=>{
  for(const drop of [a=>{a.win.location.pathname='/config';},a=>{a.root.isConnected=false;},a=>{a.doc.querySelector=()=>null;},
   a=>{a.root.hass.user={...a.host.ha.user,id:'different'};},a=>{a.root.hass.connection={connected:true};},a=>{a.root.hass.entities={...a.host.ha.entities};},a=>{const id=Object.keys(a.root.hass.states)[0];a.root.hass.states={[id]:{entity_id:id,state:'unavailable'}};},a=>{a.host.parentNode={};},a=>{a.doc.hidden=true;}]){
   const f=serviceFixture(),access=nativeAccess(f);drop(access);assert.equal(access.prep(),null);assert.deepEqual(access.calls,[]);
  }
  const f=serviceFixture(),access=nativeAccess(f),lease=access.prep();assert(lease?.current());
  assert(!await lease.open({isConnected:true,ownerDocument:access.doc,parentNode:{}},()=>true));
  assert(!await lease.open({isConnected:true,ownerDocument:{},parentNode:access.host},()=>true));assert.deepEqual(access.calls,[]);
  assert(await lease.open(access.origin(),()=>true));access.win.location.search='?more-info-entity-id=media_player.move';assert(lease.current());assert.equal(access.opened.length,1);
 });
 test(file+' held real-path departure with old connected DOM, owner document or stock root change denies and observed restoration stays retired',async()=>{
  for(const drop of [a=>{a.win.location.pathname='/config';},a=>{a.host.ownerDocument={...a.doc};},a=>{a.doc.querySelector=()=>({isConnected:true,hass:a.root.hass});},a=>{a.root.hass.connection={connected:true};},a=>{a.root.hass.entities={...a.host.ha.entities};},a=>{a.host.parentNode={};}]){
   const f=serviceFixture(),access=nativeAccess(f,{held:true}),ui=visibleOriginal(f,access),button=ui.select(),opening=button.click();assert.equal(access.calls.length,1);drop(access);
   assert(access.host.isConnected);assert.equal(access.host.nativeView,'brain');
   f.ctx.checkPassiveStatus(f.ctx.passiveServiceHits(f.ctx.currentOverview()));assert(!button.isConnected);
   access.win.location.pathname='/pilotsuite-zone';access.host.ownerDocument=access.doc;access.doc.querySelector=()=>access.root;access.root.hass.connection=access.host.ha.connection;access.root.hass.entities=access.host.ha.entities;access.host.parentNode=access.root;
   access.release();await opening;assert.deepEqual(access.opened,[]);assert.equal(access.calls.length,1);assert.equal(access.prep(),null);
  }
  const f=serviceFixture(),access=nativeAccess(f,{held:true}),ui=visibleOriginal(f,access),button=ui.select(),opening=button.click();access.win.location.pathname='/config';
  access.release();await opening;assert.deepEqual(access.opened,[]);assert.equal(access.calls.length,1);
 });
 test(file+' actual host option admits only matching Native Full receipt/ticket and rejects App or retired authority',async()=>{
  const start=panel.indexOf('        preparePassiveOriginal:inAppShell||nativeLegacy?null:'),stop=panel.indexOf('        inlineEntityDetailsMode:',start);assert(start>=0&&stop>start);
  for(const mode of ['native','app','legacy','wrongReceipt','changedTicket','changedScope','route','actor']){
   const f=serviceFixture(),access=nativeAccess(f),basis={projection:f.scope},binding={anchor,scope:f.scope},ticket={selectionCurrent:()=>true};
   let route=true,actor=true;
   const make=new Function('inAppShell','nativeLegacy','binding','basis','ticket','requestedDrillCurrent','mediaCurrent',
    'let mediaScope=binding,nativeOriginalScope=basis,originalDrill=ticket;const validOriginal=s=>s===basis;return {prepare:({'+panel.slice(start,stop)+'}).preparePassiveOriginal,changeTicket:()=>{originalDrill={};},changeScope:()=>{mediaScope={...binding};}};');
   const api=make.call(access.host,mode==='app',mode==='legacy',binding,basis,ticket,()=>route,()=>actor);
   if(['app','legacy'].includes(mode)){assert.equal(api.prepare,null);continue;}
   const proof={scope:mode==='wrongReceipt'?{...f.scope}:f.scope,owner:f.scope.visual_id,registry_id:f.item.registry_id,tag:f.member.label_ids[0]};
   const admitted=api.prepare(anchor,f.id,proof);
   if(mode==='wrongReceipt'){assert.equal(admitted,null);continue;}
   assert(admitted?.current());
   if(mode==='changedTicket')api.changeTicket();if(mode==='changedScope')api.changeScope();if(mode==='route')route=false;if(mode==='actor')actor=false;
   if(mode==='native'){assert(await admitted.open(access.origin(),()=>true));assert.equal(access.opened.length,1);}
   else{assert.equal(admitted.current(),false);assert.equal(await admitted.open(access.origin(),()=>true),false);assert.deepEqual(access.calls,[]);}
  }
 });
 test(file+' Mini existing named return switches only to existing shared heading when ordinary section absent',()=>{
  const ordinary={},shared={},jump={dataset:{}};let normal=ordinary,passive=shared;
  const sync=new Function('embeddedZoneControlTarget',slice('  function syncEmbeddedZoneReturn(jump,anchor){','  function drawLevel(focus,deferCameraPreview=false){')+'return syncEmbeddedZoneReturn;')((id,kind)=>id===anchor?(kind==='shared-originals'?passive:normal):null);
  sync(jump,anchor);assert.equal(jump.textContent,'Zur Zonensteuerung');assert.equal(jump.dataset.psEmbeddedZoneReturn,'ordinary');assert.equal(jump.hidden,false);
  normal=null;sync(jump,anchor);assert.equal(jump.textContent,'Zu gemeinsam genutzten Originalen');assert.equal(jump.dataset.psEmbeddedZoneReturn,'shared');assert.equal(jump.hidden,false);
  passive=null;sync(jump,anchor);assert.equal(jump.hidden,true);
 });
}
