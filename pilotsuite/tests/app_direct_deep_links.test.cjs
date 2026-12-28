'use strict';
// Exact route functions, with an inert owner-publication/module boundary only.
// Canonical Ingress never invokes legacy native, popup or diagnostic paths.
const {test}=require('node:test'),fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),path=require('node:path');
const M=require('../pilotsuite/web/workspace-model.js');
const src=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/workspace.js'),'utf8');
const range=(start,end)=>{const a=src.indexOf(start),b=src.indexOf(end,a);assert(a>=0&&b>a);return src.slice(a,b);};
const routes=['native-brain','native-rules','native-scenes','native-settings','native-editor','native-styx'];
// Use the actual immutable compatibility declarations, not fixture-selected versions.
const directCompatibility=range(' const directStockCoreVersion=', ' const borrowedReadRoutes=');
const compatibilityCopy='Derzeit zugelassene direkte Kombination: Home Assistant Core 2026.12.3 · Supervisor 2026.12.4. Vollständige HAOS-/Ingress-Abnahme noch offen. Andere Versionen erst nach Kompatibilitätsprüfung; die Versionsangabe allein bestätigt keine Sitzung.';
const directState=range(' let appStockAttempt=', ' async function nativeAvailability(');
const directView=range(' function appStockUnavailable(', ' async function showStockView(');
const oldRoute=range(' async function openNativeView(', ' const topbar=');
const nativeRoutes={'native-zones':'zones','native-rules':'rules','native-scenes':'rules','native-brain':'brain','native-settings':'settings','native-editor':'editor','native-styx':'styx'};
const zone=Object.freeze({id:'binary_sensor.fixture',name:'Fixture',tag:'fixture',members:Object.freeze([])});
const assignmentOffer=Object.freeze({id:'switch.fixture_unassigned',name:'Fixture switch',membership:'unassigned'});
async function run(next,{ingress=true,owner=false,phone=false,borrowed=false,pending=false,compatible=false,direct=false,guardExpected=false,denied=false,anchor=null,completeRoster=true,relevance=false,relevanceDecision='unreviewed',relevanceStatus='ready',relevanceReply='current',mini=false,poseRoute=false,holdFull=false}={}){
 const events=[],doc={hidden:false,defaultView:{getComputedStyle:n=>({display:n.hidden?'none':'block',visibility:'visible'})}},walk=x=>[x,...(x.children??[]).flatMap(walk)],node=(tag,text='')=>({tag,tagName:tag.toUpperCase(),text,ownerDocument:doc,children:[],dataset:{},isConnected:true,hidden:false,parentNode:null,
  append(...args){for(const child of args){child.parentNode=this;this.children.push(child);}},insertBefore(child,relative){const at=this.children.indexOf(relative);assert(at>=0);child.parentNode=this;this.children.splice(at,0,child);},replaceChildren(...args){for(const child of this.children)child.parentNode=null;this.children=[];this.append(...args);},
  contains(n){return walk(this).includes(n)},getRootNode(){let at=this;while(at.parentNode)at=at.parentNode;return at;},attrs:{},setAttribute(key,value){this.attrs[key]=value;},
  addEventListener(){},getClientRects(){return this.isConnected&&!this.hidden?[{}]:[];}});
 const poseObservers=[];
 if(poseRoute)doc.defaultView.MutationObserver=class{
  constructor(fn){this.fn=fn;this.records=[];this.targets=new Set();poseObservers.push(this);}
  observe(target,options){assert.deepEqual(JSON.parse(JSON.stringify(options)),{childList:true});this.targets.add(target);}
  takeRecords(){return this.records.splice(0);}
  disconnect(){this.targets.clear();this.records=[];}
 };
 const host=node('host'),subtitle=node('p'),win={};host.parentNode=doc;win.parent=win;
 // The actual owner/stock publication tests are in test_app_borrowed_host_actual;
 // this route oracle receives only their exact facade shape, with no wire sender.
 let live=true,retireListener=null,optionsSeen=null,rootSeen=null,styxOptions=null,engineAnchor=null,editorAnchor=null;
 const motionRow=Object.freeze({id:'binary_sensor.motion',name:'Bewegung',state:'on',motionEligible:true});
 const motionAssignment=Object.freeze({id:motionRow.id,name:motionRow.name,membership:'selected'});
 const selectedZone=mini?Object.freeze({...zone,visual_id:'registry:'+'b'.repeat(32)}):relevance?Object.freeze({...zone,members:Object.freeze([motionRow])}):zone;
 const publication=Object.freeze({status:'current',completeRoster,zones:Object.freeze([selectedZone]),current:()=>live});
 let localOffer=null,localReceipt=null,localLease=null;
 const makeReceipt=(decision,status,custody)=>{
  localOffer=Object.freeze({entity:motionRow.id,decision,status});
  const result=Object.freeze({rows:Object.freeze([localOffer]),current:()=>live&&localReceipt===result&&custody.receiptCurrent()});
  localReceipt=result;return result;
 };
 const stock=Object.freeze({panelContract:Object.freeze({mode:'stock',appDirect:true}),user:Object.freeze({id:'a'.repeat(32),is_admin:true}),
  connection:{get connected(){return live},addEventListener(kind,fn){assert.equal(kind,'disconnected');assert.equal(retireListener,null);retireListener=fn;}},
  readDirectStockPublication(){events.push('stock publication');return publication;},
  readDirectStockHabitusSettings(anchor,active){assert(active());assert.equal(anchor,zone.id);engineAnchor=anchor;events.push(['stock engine',anchor]);return Object.freeze({publication,zone,helpers:Object.freeze([]),roles:Object.freeze({dynamic:null,mood:null})});},
  // Route-only seam: the real selected owner/Original descriptor and modal
  // are exercised in test_app_borrowed_host_actual. Do not invent a wire reply.
  readDirectStockZoneAssignments(anchor,active){
   assert(completeRoster&&active());assert.equal(anchor,zone.id);editorAnchor=anchor;
   events.push(['stock editor',anchor]);return Object.freeze({anchor,tag:zone.tag,rows:Object.freeze(relevance?[assignmentOffer,motionAssignment]:[assignmentOffer])});
  },
  async openDirectStockAssignmentOriginal(request){
   assert.equal(request.anchor,editorAnchor);assert.equal(request.entity,assignmentOffer.id);assert.equal(request.offer,assignmentOffer);
   assert.equal(request.event.isTrusted,true);assert.equal(request.event.currentTarget,request.opener);assert(host.contains(request.opener));
   assert(request.isCurrent());assert.equal(typeof request.onSettled,'function');
   events.push(['stock editor Original',request.anchor,request.entity]);return 'unavailable';
  },
  ...(relevance?{
   async inspectDirectStockRelevance(request,custody){
    assert.equal(request.anchor,editorAnchor);assert(custody.isCurrent()&&custody.receiptCurrent());assert.equal(custody.event.isTrusted,true);assert.equal(custody.event.currentTarget,custody.opener);
    events.push(['relevance inspect',request.anchor]);localLease=custody;
    return Object.freeze({status:'current',receipt:makeReceipt(relevanceDecision,relevanceStatus,custody)});
   },
   async chooseDirectStockRelevance(request,custody){
    assert.equal(request.anchor,editorAnchor);assert.equal(request.offer,localOffer);assert(custody.isCurrent()&&custody.receiptCurrent()&&localReceipt.current());assert.equal(custody.event.isTrusted,true);
    events.push(['relevance choose',request.offer.entity,request.decision,request.confirm]);
    if(relevanceReply!=='current'){localReceipt=null;localLease.onRetired();return Object.freeze({status:relevanceReply});}
    return Object.freeze({status:'current',receipt:makeReceipt(request.decision,'bound',localLease)});
   }
  }:{}),
  watchDirectStockPublication(_draw,_stop){if(editorAnchor)events.push('stock editor watch');return {stop(){}};},
  retireDirectStock(){if(live){live=false;retireListener?.();}}});
 // Actual route functions must deliver the exact existing module boundary;
 // the independently tested renderers/owner are not replaced in production.
 const mount=(kind,root,options)=>{
  optionsSeen=options;rootSeen=root;events.push([kind,options.selectedAnchor]);
  return ()=>events.push('unmount');
 };
 const module={mountDirectStockHabitusInventory:(root,options)=>mount('stock inventory',root,options),
  mountDirectStockSceneRules:(root,options)=>mount('stock '+options.kind,root,options),
  mountDirectStockBrain:(root,options)=>mount('stock Brain',root,options),
  createStyxConversationWorkspace:{mountLocal(root,options){styxOptions=options;rootSeen=root;events.push(['stock Styx',options.typed.anchor]);return {dispose:()=>events.push('unmount')};}},
  readDirectStockStyxMeasurement:()=>assert.fail('no automatic typed read'),
  stockSnapshotText:()=>assert.fail('no helper in this route-only fixture'),bindDirectStockMemberActions:()=>assert.fail('no helper in this route-only fixture')};
 const parent={location:{href:'https://ha.example/fixture-app'},history:{state:null}},miniBasis={parent,actor:'a'.repeat(32),conn:{},socket:{}};
 let actualBasis=mini?miniBasis:null;
 const loc={hash:'#ps-'+next},history={state:null,pushState(state,_title,url){this.state=JSON.parse(JSON.stringify(state));events.push(['history',this.state,url]);loc.hash=url;}};
 let nextOpen=null,releaseFull=null,holdUsed=false;
 if(poseRoute)win.navigation={currentEntry:{key:'zone-a',id:'old-a'}};
 if(poseRoute){
  const parentDoc={defaultView:{getComputedStyle:n=>n.style}};
  const outer=()=>({isConnected:true,ownerDocument:parentDoc,style:{display:'block',visibility:'visible',opacity:'1'},
   getAttribute(k){return this[k]??null;},getClientRects:()=>[{width:320,height:640}]});
  Object.assign(miniBasis,{parentDoc,source:outer(),panel:outer()});
 }
 const s={view:next,nativeHost:host,nativeFacade:borrowed||compatible?{connection:{connected:true},panelContract:{mode:'native',borrowedOriginalOnly:borrowed}}:null,nativePanel:borrowed||compatible?{}:null,
  nativeConnecting:pending?Promise.resolve(null):null,stockView:null,nativeOpenSerial:0,ingressNative:ingress,localUtilities:ingress,directAppOverview:direct,
  borrowedNativeConfirmed:false,borrowedNativeGuardExpected:guardExpected,borrowedAttempted:pending,borrowedAppFrame:()=>owner,
  nativeLocation:route=>poseRoute&&route==='native-brain'&&loc.hash==='#ps-native-brain'?history.state?.psNativeSensor??null:anchor?{anchor}:null,exactZone:id=>typeof id==='string'&&/^binary_sensor[.][a-z0-9_]{1,128}$/.test(id)?id:null,
  openDirectAppOverview:()=>events.push('cockpit'),beginBorrowedHost:()=>{events.push('borrow');s.borrowedAttempted=true;s.nativeConnecting=Promise.resolve(null);},
  ownDirectStockHost:async(active,registerRetire,load)=>{events.push('stock owner');assert(active());assert.equal(typeof load,'function');if(!owner)return null;registerRetire(()=>stock.retireDirectStock());return stock;},
  retireBorrowedFacade:()=>{},updateConnectionSettings(){},clearNativeZoneSidebar(){},updateNativeZoneSidebar(facade,rows){assert.equal(facade,stock);assert.deepEqual(JSON.parse(JSON.stringify(rows)),[{anchor:zone.id,name:zone.name}]);events.push('stock sidebar');},
  clearStockView(){s.stockView?.dispose?.();s.stockView=null;},companionEmbeddedPopupUnavailable:()=>phone,companionPopupNotice:'fixture mobile',nativeAuthError:null,nativeCloseDetail:null,
  window:win,document:doc,M,appUtility:null,appRulesChooser:null,subtitle,nativeRoutes,isSecureContext:true,crypto:{subtle:{}},E:node,
  location:loc,history,directOriginalOperation:null,directStockHost:()=>actualBasis,
  navigate(destination,options){events.push(['navigate',destination,JSON.parse(JSON.stringify(options))]);s.view=destination;
   if(poseRoute)nextOpen=s.openAppDirectStockView(destination,options.nativeZone);return true;},
  loadTestBrain(){if(poseRoute&&holdFull&&s.view==='native-brain'&&!holdUsed){holdUsed=true;return new Promise(ok=>{releaseFull=()=>ok(module);});}return Promise.resolve(module);},
  A:(text,target)=>({tag:'a',text,target}),link:(text,href)=>({tag:'a',text,target:href,dataset:{}}),B:(text,fn)=>Object.assign(node('button',text),{fn}),
  mountNativeSessionHandoff:()=>events.push('legacy diagnostic helper'),startNativeAuth:()=>events.push('login'),openAppPanelView:()=>events.push('native view'),
  syncNativeRender(){},markNativeZoneSidebar(){},next,denied,module};
 const routeStart=src.indexOf(' const borrowedReadRoutes='),routeEnd=src.indexOf('\n',routeStart);assert(routeStart>0&&routeEnd>routeStart);
 const binding=directCompatibility+src.slice(routeStart,routeEnd)+'\n'+directState+'\n'+directView+'\n'+oldRoute+'\nloadDirectStockInventory=()=>Promise.resolve(module);loadDirectStockSceneRules=()=>Promise.resolve(module);loadDirectStockBrain=loadTestBrain;loadDirectStockStyx=()=>Promise.resolve(module);appStockDenied=denied;openNativeView(next)';
 await vm.runInNewContext(binding,s);await new Promise(ok=>setImmediate(ok));
 const back=async(mode='current')=>{
  const listeners={};win.addEventListener=(name,fn)=>{listeners[name]=fn;};
  s.route=hash=>hash.slice(4);s.keepRuleHistoryDraft=()=>{};
  vm.runInContext(range(" window.addEventListener('popstate',event=>"," for(const id of ['zone-new','zone-edit'])"),s);
  if(mode==='entry')win.navigation.currentEntry.key='earlier-a';
  loc.hash='#ps-native-zones';
  history.state={psNativeZone:{anchor:mode==='foreign'?'binary_sensor.other':zone.id,room:null}};
  const open=s.navigate;
  s.navigate=(dest,options)=>open(dest,{...options,nativeZone:history.state.psNativeZone});
  listeners.popstate({isTrusted:mode!=='synthetic',state:JSON.parse(JSON.stringify(history.state))});
  listeners.hashchange();await nextOpen;await new Promise(ok=>setImmediate(ok));
 };
 const all=host.children.flatMap(walk);
 if(optionsSeen){
  assert.equal(optionsSeen.facade,stock);assert(optionsSeen.active());assert(host.contains(rootSeen));assert.equal(rootSeen.ownerDocument,doc);
  const houseReviewExpected=next==='native-zones'&&optionsSeen.selectedAnchor===null&&mini;
  assert.deepEqual(Object.keys(optionsSeen).sort(),(next==='native-brain'?['active','facade','selectedAnchor','onSelect','onLocation','readMotionOverview']:['native-rules','native-scenes'].includes(next)?['active','facade','selectedAnchor','kind']:['active','facade','selectedAnchor',...(next==='native-zones'&&optionsSeen.selectedAnchor===null?['onSelect']:[]),...(houseReviewExpected?['onHouseReview']:[]),...(mini&&next==='native-zones'&&anchor===zone.id&&completeRoster?['mini']:[])]).sort());
  if(houseReviewExpected){
   // The genuine outer owner/House B navigation is exercised in
   // test_app_borrowed_host_actual. Here the route-only basis has no
   // physical stock frame/panel; neither a synthetic nor an otherwise
   // well-shaped click can turn the new callback into a zone navigation.
   const review=optionsSeen.onHouseReview;assert.equal(typeof review,'function');assert.notEqual(review,optionsSeen.onSelect);
   const before=events.slice(),children=rootSeen.children.slice();
   const opener=node('button');opener.getAttribute=key=>key==='data-ps-stock-house-review-zone'?zone.id:null;
   rootSeen.append(opener);let localChecks=0;
   const click=isTrusted=>Object.freeze({opener,event:{isTrusted,type:'click',currentTarget:opener,eventPhase:2,composedPath:()=>[opener,rootSeen]},
    isCurrent:()=>{localChecks++;return true;}});
   try{
    assert.equal(review(zone.id,click(false)),undefined);
    assert.equal(review(zone.id,click(true)),false);
    assert.equal(localChecks,0);assert.deepEqual(events,before);
   }finally{rootSeen.replaceChildren(...children);}
  }
  if(next==='native-brain'){assert.equal(typeof optionsSeen.onSelect,'function');assert.equal(typeof optionsSeen.onLocation,'function');
    assert.equal(typeof optionsSeen.readMotionOverview,'function');assert.equal(await optionsSeen.readMotionOverview(),null);}
  if(next==='native-rules'||next==='native-scenes')assert.equal(optionsSeen.kind,next==='native-rules'?'automation':'scene');
 }
 if(styxOptions){assert.equal(styxOptions.document,doc);assert(styxOptions.isCurrent());assert(host.contains(rootSeen));
  assert.deepEqual(Object.keys(styxOptions.typed).sort(),['anchor','name','read']);assert.equal(typeof styxOptions.typed.read,'function');}
 const restore=async(destination)=>{
  const pick={anchor:zone.id};s.view=destination;loc.hash='#ps-'+destination;
  history.state=destination==='native-brain'?{psNativeSensor:{anchor:zone.id}}:{psNativeZone:{anchor:zone.id}};
  await s.openAppDirectStockView(destination,pick);await new Promise(ok=>setImmediate(ok));
 };
 return {events,optionsSeen,publication,back,miniBasis,win,currentOptions:()=>optionsSeen,settleRoute:async()=>{await nextOpen;await new Promise(ok=>setImmediate(ok));},
  releaseFull:()=>releaseFull?.(),restore,removeAndReturnPendingFull(){
   const section=s.stockView.section,child=section.children.find(n=>n.tag==='div');assert(child&&child.parentNode===section);
   const other=node('section');for(const observer of poseObservers)if(observer.targets.has(section))observer.records.push({type:'childList',target:section,removedNodes:[child]});
   section.children=section.children.filter(n=>n!==child);other.append(child);other.children=[];section.append(child);
  },miniScope:{parent,replaceBasis:field=>{actualBasis={...miniBasis,[field]:{}};},restoreBasis:()=>{actualBasis=miniBasis;},retire:()=>{live=false;},setOriginal:flag=>{s.directOriginalOperation=flag?{}:null;},otherRoute:()=>{s.view='native-brain';}},mounted:optionsSeen?optionsSeen.selectedAnchor:styxOptions?.typed.anchor??engineAnchor??editorAnchor,hasMount:!!optionsSeen||!!styxOptions||!!engineAnchor||!!editorAnchor,
  editorOriginal:all.find(x=>x.tag==='button'&&x.text==='HA-Original · Labels verwalten'),currentButtons:()=>host.children.flatMap(walk).filter(x=>x.tag==='button'),currentText:()=>host.children.flatMap(walk).map(x=>x.textContent??x.text).filter(Boolean).join('\n'),editorText:all.map(x=>x.textContent??x.text).filter(Boolean).join('\n'),buttons:all.filter(x=>x.tag==='button').map(x=>x.text),links:all.filter(x=>x.tag==='a').map(x=>x.target),
  compatibilityNotes:all.filter(x=>x.text?.startsWith('Derzeit zugelassene direkte Kombination:')).map(x=>x.text),
  denied:all.some(x=>x.text?.includes('Es wird keine zweite Anmeldung geöffnet.')),
  unavailable:all.some(x=>x.text?.includes('Diese PilotSuite-Ansicht ist im direkten Home-Assistant-Betrieb noch nicht bestätigt.')),
  legacyNotice:all.some(x=>x.text?.startsWith('Die native PilotSuite-Anbindung für diese Ansicht ist derzeit nicht bestätigt.')||x.text?.startsWith('Beim Aufruf war die Home-Assistant-Sitzung bestätigt.'))};
}
for(const route of routes)for(const mode of [{},{phone:true},{owner:true},{borrowed:true},{owner:true,pending:true},{direct:true}]){
 test(`canonical ${route} uses only the existing direct App owner, supported route or neutral fallback ${JSON.stringify(mode)}`,async()=>{
   const r=await run(route,mode);
   if(mode.owner){
    assert.equal(r.denied,false);assert.deepEqual(r.compatibilityNotes,[]);
    const kind={'native-brain':'stock Brain','native-rules':'stock automation','native-scenes':'stock scene'}[route];
    if(kind){
     assert.equal(r.unavailable,false);assert.equal(r.hasMount,true);assert.equal(r.mounted,null);
     assert.deepEqual(r.events,['stock owner','stock publication','stock sidebar',[kind,null]]);assert.deepEqual(r.links,[]);
     assert.deepEqual(r.buttons,route==='native-brain'?[]:['Fixture']);
    }else if(route==='native-styx'||route==='native-settings'||route==='native-editor'){
     assert.equal(r.unavailable,false);assert.equal(r.hasMount,false);assert.deepEqual(r.events,['stock owner','stock publication','stock sidebar']);assert.deepEqual(r.links,[]);assert.deepEqual(r.buttons,['Fixture']);
    }else{
     assert.equal(r.unavailable,true);assert.equal(r.hasMount,false);assert.deepEqual(r.events,['stock owner','stock publication','stock sidebar']);assert.deepEqual(r.links,['native-zones']);assert.deepEqual(r.buttons,[]);
    }
   }else{
    assert.equal(r.denied,true);assert.deepEqual(r.compatibilityNotes,[compatibilityCopy]);assert.equal(r.unavailable,false);assert.equal(r.hasMount,false);assert.deepEqual(r.events,['stock owner']);assert.deepEqual(r.links,['config']);assert.deepEqual(r.buttons,['Bestehende HA-Sitzung erneut prüfen']);
   }
   assert.equal(r.legacyNotice,false);
 });
}
test('noncanonical standalone retains existing explicit login presentation; legacy compatible facade opens only outside canonical Ingress',async()=>{
 const stand=await run('native-brain',{ingress:false});assert(stand.buttons.includes('Mit Home Assistant verbinden'));assert.deepEqual(stand.events,['legacy diagnostic helper']);
 const compatible=await run('native-brain',{ingress:false,compatible:true});assert.deepEqual(compatible.events,['native view']);assert.equal(compatible.denied,false);assert.equal(compatible.legacyNotice,false);
});
test('settings guidance names App as shared entry, not native duplicate',()=>{
 assert(src.includes('Die PilotSuite-App mit dem Brain-Symbol ist der gemeinsame Bedienweg.'));
 assert(!src.includes('Der PilotSuite-Eintrag mit Haus-Symbol ist der vorgesehene gemeinsame Einstieg'));
});
test('observed direct owner retirement stays neutral despite old host or presentation preference, never standalone login or cockpit',async()=>{
 for(const owner of [true,false]){
  const r=await run('native-zones',{owner,pending:true,direct:true,guardExpected:true,denied:true});
  assert.deepEqual(r.events,[]);assert.deepEqual(r.buttons,['Bestehende HA-Sitzung erneut prüfen']);assert.deepEqual(r.links,['config']);assert(r.denied);assert.deepEqual(r.compatibilityNotes,[compatibilityCopy]);
 }
 const linked=await run('native-editor',{direct:true,guardExpected:true,denied:true});assert(linked.denied);assert.deepEqual(linked.links,['config']);assert.deepEqual(linked.events,[]);assert.deepEqual(linked.compatibilityNotes,[compatibilityCopy]);
});
// Canonical explicit zone selection uses the existing direct stock renderer,
// not a legacy navigation, route migration or second owner.
test('selected Zone Mini receives one local existing module loader and one anchor-only current navigation; passive and partial unchanged',async()=>{
 const good=await run('native-zones',{owner:true,anchor:zone.id,mini:true});
 const mini=good.optionsSeen.mini;assert(Object.isFrozen(mini));assert.equal(typeof mini.load,'function');assert.equal(typeof mini.openFull,'function');
 assert.deepEqual(good.events,['stock owner','stock publication','stock sidebar',['stock inventory',zone.id]]);
 assert.equal((await mini.load()).mountDirectStockBrain instanceof Function,true);
 assert.equal(mini.openFull(Object.freeze({anchor:'binary_sensor.foreign',pose:null}),good.publication,()=>true),false);
 assert.equal(mini.openFull(Object.freeze({anchor:zone.id,pose:null}),good.publication,()=>false),false);
 good.miniScope.setOriginal(true);
 assert.equal(mini.openFull(Object.freeze({anchor:zone.id,pose:null}),good.publication,()=>true),false);
 good.miniScope.setOriginal(false);good.miniScope.parent.history.state={dialog:true};
 assert.equal(mini.openFull(Object.freeze({anchor:zone.id,pose:null}),good.publication,()=>true),false);
 good.miniScope.parent.history.state=null;
 assert.equal(mini.openFull(Object.freeze({anchor:zone.id,pose:null}),good.publication,()=>true),true);
 assert.equal(mini.openFull(Object.freeze({anchor:zone.id,pose:null}),good.publication,()=>true),false);
 assert.deepEqual(good.events.slice(-2),[['navigate','native-brain',{focus:true,hash:false,nativeZone:{anchor:zone.id}}],['history',{psNativeSensor:{anchor:zone.id}},'#ps-native-brain']]);
 for(const config of [{anchor:null},{anchor:'binary_sensor.foreign'},{anchor:zone.id,completeRoster:false}]){
  const r=await run('native-zones',{owner:true,mini:true,...config});assert(!Object.hasOwn(r.optionsSeen,'mini'));
 }
});
const arrivalPose=Object.freeze({yaw:30,pitch:5,distance:5,panX:.1,panY:-.1});
const arrivalRequest=(r,patch={})=>Object.freeze({anchor:zone.id,visualId:'registry:'+'b'.repeat(32),publicationCurrent:r.publication.current,...patch});
const miniGo=(r,pose=arrivalPose)=>r.currentOptions().mini.openFull(Object.freeze({anchor:zone.id,pose}),Object.freeze({...r.publication}),()=>true);
test('Mini pose transfers once only to the actual next selected Full route and never to History',async()=>{
 const r=await run('native-zones',{owner:true,anchor:zone.id,mini:true,poseRoute:true});
 assert.equal(miniGo(r),true);await r.settleRoute();
 const full=r.currentOptions(),take=full.takeInitialCameraPose;assert.equal(typeof take,'function');assert.equal(full.selectedAnchor,zone.id);
 const result=take(arrivalRequest(r),()=>true);assert(Object.isFrozen(result));assert.deepEqual(JSON.parse(JSON.stringify(result)),arrivalPose);
 assert.equal(take(arrivalRequest(r),()=>true),null);
 assert.deepEqual(r.events.filter(e=>Array.isArray(e)&&e[0]==='history'),[['history',{psNativeSensor:{anchor:zone.id}},'#ps-native-brain']]);
 assert.equal(r.events.filter(x=>x==='stock owner').length,1);assert.equal(r.events.filter(x=>x==='stock publication').length,2);
});
test('Full return only spends an accepted Mini pose on the immediate same-zone same-owner Back',async()=>{
 for(const mode of ['current','actor','socket','entry','foreign','dialog','synthetic','unconfirmed','stale','late','wrong lease']){
  const r=await run('native-zones',{owner:true,anchor:zone.id,mini:true,poseRoute:true});
  assert(miniGo(r));await r.settleRoute();
  const full=r.currentOptions();let captured=0;
  if(mode!=='unconfirmed')assert(full.takeInitialCameraPose(arrivalRequest(r),()=>true));
  full.onLocation(zone.id,()=>{captured++;return mode==='stale'?null:arrivalPose;});
  if(mode==='actor'||mode==='socket')r.miniScope.replaceBasis(mode);
  if(mode==='dialog')r.miniScope.setOriginal(true);
  const reads=r.events.filter(x=>x==='stock publication').length;
  await r.back(mode);
  const take=r.currentOptions().mini?.takeReturnPose;
  if(mode==='late')r.miniScope.replaceBasis('socket');
  const pub=mode==='wrong lease'?Object.freeze({...r.publication,current:()=>true}):r.publication;
  const pose=take?.(pub,()=>true)??null;
  assert.deepEqual(pose&&{...pose},mode==='current'?arrivalPose:null,mode);
  r.miniScope.restoreBasis();
  assert.equal(take?.(r.publication,()=>true)??null,null,mode);
  assert.equal(captured,['current','stale','late','wrong lease'].includes(mode)?1:0,mode);
  assert.equal(r.events.filter(x=>x==='stock publication').length,reads+1);
  assert.deepEqual(r.events.filter(e=>Array.isArray(e)&&e[0]==='history'),[['history',{psNativeSensor:{anchor:zone.id}},'#ps-native-brain']]);
 }
});
for(const mode of ['current','missing key','source zero','panel inert','source hidden','panel aria','late zero',
 'missing id','blank id','replacement','late replacement','late missing id'])
 test('Full Back physical custody and exact entry · '+mode,async()=>{
  const r=await run('native-zones',{owner:true,anchor:zone.id,mini:true,poseRoute:true});
  const {source,panel}=r.miniBasis,rects=source.getClientRects,zero=()=>[{width:0,height:0}];
  if(mode==='missing key')delete r.win.navigation;
  if(mode==='missing id')delete r.win.navigation.currentEntry.id;
  if(mode==='blank id')r.win.navigation.currentEntry.id=' ';
  assert(miniGo(r));await r.settleRoute();
  const full=r.currentOptions();let captures=0;
  assert.deepEqual({...full.takeInitialCameraPose(arrivalRequest(r),()=>true)},arrivalPose);
  full.onLocation(zone.id,()=>{captures++;return arrivalPose;});
  if(mode==='missing key')r.win.navigation={currentEntry:{key:'older-a',id:'old-a'}};
  if(mode==='replacement')r.win.navigation.currentEntry={key:'zone-a',id:'replacement-a'};
  if(mode==='source zero')source.getClientRects=zero;
  if(mode==='panel inert')panel.inert=true;
  if(mode==='source hidden')source.style.visibility='hidden';
  if(mode==='panel aria')panel['aria-hidden']='true';
  const reads=r.events.filter(x=>x==='stock publication').length;
  await r.back();
  const {mini,selectedAnchor}=r.currentOptions();assert.equal(selectedAnchor,zone.id);
  if(mode==='late zero')source.getClientRects=zero;
  if(mode==='late replacement')r.win.navigation.currentEntry.id='replacement-a';
  if(mode==='late missing id')delete r.win.navigation.currentEntry.id;
  const take=()=>mini.takeReturnPose?.(r.publication,()=>true)??null;
  const result=take();assert.deepEqual(result&&{...result},mode==='current'?arrivalPose:null);
  assert.equal(captures,['current','late zero','late replacement','late missing id'].includes(mode)?1:0);
  r.win.navigation.currentEntry.id='old-a';
  source.getClientRects=rects;source.style.visibility='visible';panel.inert=false;delete panel['aria-hidden'];
  assert.equal(take(),null);assert.equal(r.events.filter(x=>x==='stock publication').length,reads+1);
  assert.equal(r.events.filter(x=>Array.isArray(x)&&x[0]==='history').length,1);
 });
test('Mini null or untrusted shape/invalid finite pose keeps the exact anchor-only route, no pose callback',async()=>{
 const invalid=[null,Object.freeze({zoom:1}),Object.freeze({...arrivalPose,yaw:361}),{...arrivalPose}];
 for(const pose of invalid){
  const r=await run('native-zones',{owner:true,anchor:zone.id,mini:true,poseRoute:true});
  assert.equal(miniGo(r,pose),true);await r.settleRoute();const full=r.currentOptions();
  assert.equal(full.selectedAnchor,zone.id);assert(!Object.hasOwn(full,'takeInitialCameraPose'));
  assert.deepEqual(r.events.filter(e=>Array.isArray(e)&&e[0]==='history'),[['history',{psNativeSensor:{anchor:zone.id}},'#ps-native-brain']]);
 }
});
test('Mini arrival same actor/socket/visual/current local proof is mandatory and a denied receipt cannot revive',async()=>{
 for(const mode of ['actor','conn','socket','parent','lease','visual','local','retire']){
  const r=await run('native-zones',{owner:true,anchor:zone.id,mini:true,poseRoute:true});
  assert.equal(miniGo(r),true);await r.settleRoute();const take=r.currentOptions().takeInitialCameraPose;let req=arrivalRequest(r);
  if(['actor','conn','socket'].includes(mode))r.miniScope.replaceBasis(mode);
  if(mode==='parent')r.miniScope.parent.location.href+='?foreign';
  if(mode==='lease')req=arrivalRequest(r,{publicationCurrent:()=>true});
  if(mode==='visual')req=arrivalRequest(r,{visualId:'registry:'+'c'.repeat(32)});
  if(mode==='retire')r.miniScope.retire();
  assert.equal(take(req,()=>mode!=='local'),null,mode);
  r.miniScope.restoreBasis();r.miniScope.parent.location.href='https://ha.example/fixture-app';
  assert.equal(take(arrivalRequest(r),()=>true),null,mode+' restored');
  assert.equal(r.events.filter(x=>x==='stock owner').length,1);
 }
});
test('Pending Full pose is discarded when its physical host is removed and reinserted before module settlement',async()=>{
 const r=await run('native-zones',{owner:true,anchor:zone.id,mini:true,poseRoute:true,holdFull:true});
 assert.equal(miniGo(r),true);await new Promise(ok=>setImmediate(ok));
 r.removeAndReturnPendingFull();r.releaseFull();await r.settleRoute();
 const full=r.currentOptions();assert.equal(full.selectedAnchor,zone.id);assert(!Object.hasOwn(full,'takeInitialCameraPose'));
 assert.equal(r.events.filter(e=>Array.isArray(e)&&e[0]==='history').length,1);
});
test('Mini pose receipt is only the exact next destination; Back/Forward and stale callback cannot reuse or spend a newer one',async()=>{
 const r=await run('native-zones',{owner:true,anchor:zone.id,mini:true,poseRoute:true});
 assert.equal(miniGo(r),true);await r.settleRoute();const old=r.currentOptions().takeInitialCameraPose;
 await r.restore('native-zones');assert.equal(typeof r.currentOptions().mini.openFull,'function');
 assert.equal(miniGo(r,Object.freeze({...arrivalPose,yaw:45})),true);await r.settleRoute();const fresh=r.currentOptions().takeInitialCameraPose;
 assert.equal(old(arrivalRequest(r),()=>true),null);
 assert.equal(fresh(arrivalRequest(r),()=>true)?.yaw,45);
 await r.restore('native-zones');await r.restore('native-brain');assert(!Object.hasOwn(r.currentOptions(),'takeInitialCameraPose'));
 const pending=await run('native-zones',{owner:true,anchor:zone.id,mini:true,poseRoute:true,holdFull:true});
 assert.equal(miniGo(pending),true);await new Promise(ok=>setImmediate(ok));await pending.restore('native-zones');
 pending.releaseFull();await pending.settleRoute();assert.equal(pending.currentOptions().selectedAnchor,zone.id);
 await pending.restore('native-brain');assert(!Object.hasOwn(pending.currentOptions(),'takeInitialCameraPose'));
});
test('selected Zone Mini owner/socket/actor/route/lease changes fail closed without a second navigation or wire',async()=>{
 for(const kind of ['actor','conn','socket','route','retire','publication','visual','parent']){
  const r=await run('native-zones',{owner:true,anchor:zone.id,mini:true}),mini=r.optionsSeen.mini;let supplied=r.publication;
  if(['actor','conn','socket'].includes(kind))r.miniScope.replaceBasis(kind);
  if(kind==='route')r.miniScope.otherRoute();if(kind==='retire')r.miniScope.retire();
  if(kind==='publication')supplied=Object.freeze({...supplied,current:()=>true});
  if(kind==='visual')supplied=Object.freeze({...supplied,zones:Object.freeze([Object.freeze({...supplied.zones[0],visual_id:'registry:'+'c'.repeat(32)})])});
  if(kind==='parent')r.miniScope.parent.location.href+='?foreign';
  assert.equal(mini.openFull(Object.freeze({anchor:zone.id,pose:null}),supplied,()=>true),false,kind);
  if(['actor','conn','socket'].includes(kind))r.miniScope.restoreBasis();
  if(kind==='parent')r.miniScope.parent.location.href='https://ha.example/fixture-app';
  assert.equal(mini.openFull(Object.freeze({anchor:zone.id,pose:null}),r.publication,()=>true),false,kind+' restored');
  assert(!r.events.some(event=>Array.isArray(event)&&['navigate','history'].includes(event[0])),kind);
 }
});
test('canonical admitted selected zone passes exact publication and anchor to the direct inventory',async()=>{
 const r=await run('native-zones',{owner:true,anchor:zone.id});assert.deepEqual(r.events,['stock owner','stock publication','stock sidebar',['stock inventory',zone.id]]);
 assert(!r.denied&&!r.legacyNotice&&!r.unavailable);assert.deepEqual(r.buttons,[]);assert.deepEqual(r.links,[]);
});

for(const [route,kind] of [['native-brain','stock Brain'],['native-rules','stock automation'],['native-scenes','stock scene']])test('canonical '+route+' admits only the exact current selected anchor',async()=>{
 for(const anchor of [zone.id,'binary_sensor.foreign']){
  const r=await run(route,{owner:true,anchor}),selected=anchor===zone.id?anchor:null;
  assert.deepEqual(r.events,['stock owner','stock publication','stock sidebar',[kind,selected]]);
  assert.equal(r.mounted,selected);assert(r.hasMount&&!r.denied&&!r.legacyNotice&&!r.unavailable);assert.deepEqual(r.links,[]);
  assert.deepEqual(r.buttons,route==='native-brain'?[]:selected?['Andere Habitus-Zone wählen']:['Fixture']);
 }
});

test('canonical direct Styx local route requires exact selection, no provider/read or auto-first for a foreign anchor',async()=>{
 const good=await run('native-styx',{owner:true,anchor:zone.id});
 assert.deepEqual(good.events,['stock owner','stock publication','stock sidebar',['stock Styx',zone.id]]);assert(good.hasMount);
 assert.equal(good.mounted,zone.id);assert.deepEqual(good.buttons,['Andere Habitus-Zone wählen']);assert(!good.denied&&!good.unavailable);
 const bad=await run('native-styx',{owner:true,anchor:'binary_sensor.foreign'});
 assert.deepEqual(bad.events,['stock owner','stock publication','stock sidebar']);assert(!bad.hasMount);assert.deepEqual(bad.buttons,['Fixture']);
});

test('canonical direct Habitus Engine selects only exact current zone, no native or automatic first selection',async()=>{
 const good=await run('native-settings',{owner:true,anchor:zone.id});
 assert.deepEqual(good.events,['stock owner','stock publication','stock sidebar',['stock engine',zone.id]]);
 assert(good.hasMount);assert.equal(good.mounted,zone.id);assert(!good.denied&&!good.unavailable);
 const bad=await run('native-settings',{owner:true,anchor:'binary_sensor.foreign'});
 assert.deepEqual(bad.events,['stock owner','stock publication','stock sidebar']);assert(!bad.hasMount);assert.deepEqual(bad.buttons,['Fixture']);
});

test('canonical direct Zonen-Editor selects the exact existing owner roster or offers the chooser, never native fallback',async()=>{
 const good=await run('native-editor',{owner:true,anchor:zone.id});
 const expected=['stock owner','stock publication','stock sidebar',['stock editor',zone.id],'stock editor watch'];
 assert.deepEqual(good.events,expected);assert(good.hasMount);assert.equal(good.mounted,zone.id);
 assert(!good.denied&&!good.unavailable&&!good.legacyNotice);assert.deepEqual(good.links,[]);
 assert.deepEqual(good.buttons,['Andere Habitus-Zone wählen','HA-Original · Labels verwalten']);
 assert(good.editorText.includes('Fixture · HA-Labelzuordnung'));assert(good.editorText.includes('Zonenlabel in Home Assistant: fixture'));
 assert(good.editorText.includes('Keiner aktuell bestätigten Habitus-Zone direkt zugeordnet'));
 const opener=good.editorOriginal;assert(opener);assert.equal(opener.attrs['aria-label'],'HA-Original · Labels verwalten: Fixture switch (switch.fixture_unassigned)');
 opener.fn({isTrusted:false,currentTarget:opener});await new Promise(ok=>setImmediate(ok));assert.deepEqual(good.events,expected);
 opener.fn({isTrusted:true,currentTarget:opener});await new Promise(ok=>setImmediate(ok));
 assert.deepEqual(good.events,[...expected,['stock editor Original',zone.id,assignmentOffer.id]]);assert.equal(opener.disabled,false);
 for(const anchor of [null,'binary_sensor.foreign']){
  const r=await run('native-editor',{owner:true,anchor});assert.deepEqual(r.events,expected.slice(0,3));
  assert(!r.hasMount&&!r.denied&&!r.unavailable&&!r.legacyNotice);assert.deepEqual(r.links,[]);assert.deepEqual(r.buttons,['Fixture']);
  assert(r.editorText.includes('Wähle die Habitus-Zone, deren HA-Labels du verwalten möchtest.'));assert.equal(r.editorOriginal,undefined);
 }
 const partial=await run('native-editor',{owner:true,anchor:zone.id,completeRoster:false});
 assert.deepEqual(partial.events,expected.slice(0,3));assert(!partial.hasMount&&!partial.denied&&!partial.unavailable&&!partial.legacyNotice);
 assert.deepEqual(partial.links,[]);assert.deepEqual(partial.buttons,['Andere Habitus-Zone wählen']);assert.equal(partial.editorOriginal,undefined);
 assert(partial.editorText.includes('Diese Zuordnung ist nicht vollständig bestätigt. Keine Labelverwaltung verfügbar.'));
});

test('canonical global App settings use the existing Habitus Engine route, not old service-actor report controls',()=>{
 const first=src.indexOf("  const engine=E('li');"),last=src.indexOf("  links.append(engine);",first);
 assert(first>=0&&last>first);
 const body=src.slice(first,last+"  links.append(engine);".length);
 for(const ingressNative of [true,false]){
  const made=[],node=(tag,text='')=>({tag,text,children:[],append(...rows){this.children.push(...rows);},setAttribute(){}}),links=node('ul');
  const controls=[],calls=[];
  vm.runInNewContext(body,{ingressNative,links,E:node,A:(label,route)=>{made.push([label,route]);return node('a',label);},
   B:(label,fn)=>{controls.push(label);return node('button',label);},json:()=>{calls.push('unexpected');assert.fail('settings mount never reads service data');}});
  assert.equal(links.children.length,1);assert.deepEqual(calls,[]);
  if(ingressNative){assert.deepEqual(made,[['Habitus-Engine','native-settings']]);assert.deepEqual(controls,[]);}
  else{assert.deepEqual(made,[]);assert.deepEqual(controls,['Lernstatus prüfen','Lokale Lichtbefunde lesen']);}
 }
});


test('direct selected relevance renderer existing editor list one explicit inspect and changed choice, no automatic approval prompt',async()=>{
 const good=await run('native-editor',{owner:true,anchor:zone.id,relevance:true});
 const baseline=['stock owner','stock publication','stock sidebar',['stock editor',zone.id],'stock editor watch'];
 assert.deepEqual(good.events,baseline);assert(!good.buttons.includes('Für Auswertung verwenden'));
 const button=text=>good.currentButtons().find(x=>(x.textContent??x.text)===text);
 const read=button('Relevanz anzeigen');assert(read);
 const click=async (opener,trusted=true)=>{opener.fn({isTrusted:trusted,currentTarget:opener});await new Promise(ok=>setImmediate(ok));};
 await click(read,false);assert.deepEqual(good.events,baseline);
 await click(read);assert.deepEqual(good.events,[...baseline,['relevance inspect',zone.id]]);
 assert(good.currentText().includes('Noch nicht bewertet'));assert(!button('Aktuelle Zuordnung bestätigen'));
 const choose=button('Für Auswertung verwenden');assert(choose&&button('Nicht auswerten'));
 await click(choose);
 assert.deepEqual(good.events,[...baseline,['relevance inspect',zone.id],['relevance choose','binary_sensor.motion','relevant',false]]);
 assert(good.currentText().includes('Für Auswertung gespeichert.'));assert(good.currentText().includes('Für Auswertung markiert'));
 assert(!button('Für Auswertung verwenden'));assert(!button('Aktuelle Zuordnung bestätigen'));assert(button('Nicht auswerten'));
 await click(choose);assert.equal(good.events.length,7);
 assert.equal(good.currentButtons().filter(x=>(x.textContent??x.text)==='HA-Original · Labels verwalten').length,2);
});
test('direct selected relevance renderer old plain explicit same choice, unknown neutral and uncertain no retry',async()=>{
 const click=async opener=>{opener.fn({isTrusted:true,currentTarget:opener});await new Promise(ok=>setImmediate(ok));};
 for(const [status,desired] of [['confirmation_required','current'],['unconfirmed','current'],['confirmation_required','uncertain']]){
  const good=await run('native-editor',{owner:true,anchor:zone.id,relevance:true,relevanceDecision:'relevant',relevanceStatus:status,relevanceReply:desired});
  const button=text=>good.currentButtons().find(x=>(x.textContent??x.text)===text);
  await click(button('Relevanz anzeigen'));assert(!button('Für Auswertung verwenden'));
  if(status==='unconfirmed'){assert(!button('Aktuelle Zuordnung bestätigen'));assert(button('Nicht auswerten'));continue;}
  const confirm=button('Aktuelle Zuordnung bestätigen');assert(confirm);await click(confirm);
  assert.deepEqual(good.events.at(-1),['relevance choose','binary_sensor.motion','relevant',true]);
  assert(!button('Aktuelle Zuordnung bestätigen'));
  if(desired==='uncertain'){assert(good.currentText().includes('Speichern nicht bestätigt.'));assert(!button('Nicht auswerten'));}
  else assert(good.currentText().includes('Für Auswertung markiert'));
 }
 const partial=await run('native-editor',{owner:true,anchor:zone.id,relevance:true,completeRoster:false});
 assert(!partial.buttons.includes('Relevanz anzeigen'));assert(!partial.events.some(e=>Array.isArray(e)&&e[0].startsWith('relevance')));
});
