'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8');
const A='binary_sensor.first',B='binary_sensor.other',app=read('pilotsuite/pilotsuite/web/workspace.js');
const block=(source,start,end)=>{
 const i=source.indexOf(start),j=source.indexOf(end,i);assert(i>=0&&j>i,start);return source.slice(i,j);
};
const menu=block(app,'event.preventDefault();event.stopImmediatePropagation();const next=route(a.hash);','const href=a?.getAttribute');
const branch='(function(a,event){'+menu.slice(0,menu.lastIndexOf('return;'))+'return;})';
const plain=x=>JSON.parse(JSON.stringify(x));
function fixture(outer,view,selected,width=1280){
 const source=read(outer?'pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'custom_components/pilotsuite_single_action/zone.js');
 const controls=[],stack=[],listeners={},location={hash:'#ps-native-'+view,pathname:'/pilotsuite-zone',href:'fixture'};
 const history={state:null,replaceState(state){this.state=plain(state);stack[stack.length-1]=this.state;},
  pushState(state,_,hash){this.state=plain(state);stack.push(this.state);if(outer)location.hash=hash;}};
 const doc={defaultView:{location,history},createElement(){const el={isConnected:true,append(){},setAttribute(){},focus(){}};controls.push(el);return el;}};
 const context={document:doc,HTMLElement:class{},customElements:{get:()=>true},CustomEvent:class{constructor(type,{detail}){Object.assign(this,{type,detail});}}};
 const Panel=vm.runInNewContext(source+'\n;PilotSuiteAction',context);
 const forbidden=()=>assert.fail('navigation must not request authority or trigger an action');
 const ha={user:{id:'owner',is_admin:true},connection:{connected:true},panelContract:{mode:'native',nativeEntry:true},callService:forbidden,callWS:forbidden};
 // Keep A in the old workspace. Only the management view knows the selection.
 // Replace the data loaders, leaving routing, history and the return button real.
 const panel=Object.assign(Object.create(Panel.prototype),{ha,seq:5,isConnected:true,ownerDocument:doc,dataset:outer?{pilotAppShell:'true'}:{},
  anchor:A,room:'previous',nativeView:view,nativeSection:view==='settings'?'habitus':null,zoneEditorAnchor:selected,settingsAnchor:selected,
  shadowRoot:{append(){},querySelector:()=>null,querySelectorAll:()=>[]},call:forbidden,nativeZoneEditorAvailable:()=>true,
  addEventListener(name,fn){listeners[name]=fn;},dispatchEvent(e){listeners[e.type]?.({currentTarget:this,detail:e.detail});},
  showNativeRules(anchor,_helper,_rule,{section}){this.rulesAnchor=anchor;this.setNativeWorkspaceView('rules',anchor,{section});},
  showWorkspace(){this.setNativeWorkspaceView('zones');},showNativeSettings(anchor,{section}={}){this.settingsAnchor=anchor;this.setNativeWorkspaceView('settings',anchor,{section});},
  showNativeZoneEditor(anchor){this.zoneEditorAnchor=anchor;this.setNativeWorkspaceView('editor',anchor);}});
 let click,restore;
 if(outer){
  const ctx={window:panel,appUtility:null,nativePanel:panel,nativeFacade:ha,facade:ha,view:'native-'+view,history,location,nativeHost:{hidden:false,contains:x=>x===panel},
   route:hash=>hash.slice(4),sidebar:{contains:()=>true},nav:{contains:()=>true},smallScreen:{matches:width===320},toggle:{isConnected:true},
   zoneNavOverview:{},connectionZonesLink:{},zoneLabelsMenuLink:{},dirty:()=>false,operatorPreview:false,setMenu(){},updateSceneEditorHandoff(){},
   markNativeRoute(next){ctx.view=next;},navigate(next,options){ctx.view=next;ctx.openAppPanelView(next,options.restoreNative?ctx.recover(next):options.nativeZone);return true;}};
  vm.createContext(ctx);
  vm.runInContext([block(app,'const nativeRoutes=','const nativeAuthKey='),block(app,'const exactZone=','const nativeLabelAdminAvailable='),
   block(app,'const zoneHistory=','function authReturnLocation('),block(app,'function openAppPanelView(','async function openNativeView('),
   block(app,"nativePanel.addEventListener('ps-native-workspace-view'","nativePanel.addEventListener('ps-native-brain-styx-chat'"),
   block(app,'function keepRuleHistoryDraft()', "window.addEventListener('popstate'"),
   block(app,"window.addEventListener('hashchange',()=>{","for(const id of ['zone-new'"),
   'this.snapshot=zoneHistory;this.recover=nativeLocation;'].join('\n'),ctx);
  // Non-borrowed settings can select another zone without changing the App hash.
  history.pushState(ctx.snapshot(ctx.view,view==='settings'?{anchor:A,section:'habitus'}:{anchor:selected}),'',location.hash);
  const dispatch=vm.runInContext(branch,ctx);
  click=section=>dispatch({hash:'#ps-native-'+section,isConnected:true},{preventDefault(){},stopImmediatePropagation(){}});
  restore=(index,target)=>{
   history.state=stack[index];location.hash='#ps-native-'+target;listeners.hashchange();
   assert.equal(ctx.view,'native-'+target);return panel.navigationLocation(panel.nativeView);
  };
 }else{
  history.pushState({psNativeHostZone:{view,anchor:selected,actor:'owner',room:null}},'',location.href);
  const install=vm.runInNewContext('(function(nav,navButton,selectedView){'+block(source,'const openRuleSection=(control,section)=>',"navButton(nav,'Styx")+'})');
  click=section=>{
   const links={};install.call(panel,{},(_,caption,_active,open)=>links[caption]={isConnected:true,open},panel.nativeView);
   links[section==='rules'?'Automationen':'Szenen'].open();
  };
  restore=index=>{const item=panel.nativeZoneHistoryState(stack[index]);if(item)panel.restoreNativeZoneHistory(item);return item;};
 }
 return {panel,ha,stack,click,restore,back(){
  panel.mountZoneViewNavigation(panel.rulesAnchor,'Zone','Andere Zone wählen',forbidden,{protectYaml:true});
  controls.find(el=>el.textContent==='Zur Zone').onclick();
 }};
}
for(const outer of [true,false])for(const view of ['editor','settings']){
 const label=(outer?'App':'Native')+' '+view;
 for(const first of ['rules','scenes'])test(label+' A → B → '+first+' → sibling → Zur Zone, Back/Forward',()=>{
  const {panel,ha,stack,click,restore,back}=fixture(outer,view,B,first==='rules'?320:1280);
  const second=first==='rules'?'scenes':'rules';
  click(first);assert.equal(panel.rulesAnchor,B);assert.equal(panel.nativeSection,first);
  click(second);assert.equal(panel.rulesAnchor,B);assert.equal(panel.nativeSection,second);
  back();assert.deepEqual(plain(panel.workspaceLocation()),{anchor:B,room:null});assert.equal(stack.length,4);
  for(const index of [2,1,0,1,2,3]){
   const target=[view,first,second,'zones'][index],pick=restore(index,target);
   assert.equal(pick.anchor,B);if(index===1||index===2)assert.equal(pick.section,target);
   if(!outer)assert.deepEqual(Object.keys(stack[index].psNativeHostZone).sort(),(index===1||index===2)?
     ['actor','anchor','room','section','view']:['actor','anchor','room','view']);
   if(outer&&index>0)assert.deepEqual(stack[index],index===3?{psNativeZone:{anchor:B,room:null}}:{psNativeRules:{anchor:B,section:target}});
  }
  assert.equal(stack.length,4,'history restores do not push a second entry');
  if(!outer){ha.user.id='foreign';assert.equal(restore(1),null);}
 });
 test(label+' explicit global selection never revives A',()=>{
  const f=fixture(outer,view,null);f.click('scenes');assert.equal(f.panel.rulesAnchor,null);
  assert.equal(f.restore(0,view).anchor,null);
 });
}
for(const outer of [true,false])test((outer?'App':'Native')+' pending YAML leave stays bound to actor, role, connection and render',()=>{
 for(const change of ['actor','connection','role','sequence','none']){
  const f=fixture(outer,'editor',B);f.click('rules');let leave;
  f.panel.nativeZoneJumpLeave=(_,resume)=>{leave=resume;};f.click('scenes');
  assert.equal(typeof leave,'function');assert.equal(f.stack.length,2);
  if(change==='actor')f.ha.user.id='other';
  if(change==='connection')f.ha.connection={connected:true};
  if(change==='role')f.ha.user.is_admin=false;
  if(change==='sequence')f.panel.seq++;
  leave();assert.equal(f.stack.length,change==='none'?3:2);
 }
});

function directHistoryFixture({from='native-zones',detail='settings',pick={anchor:B,section:'habitus'},mode='stable'}={}){
 const connection={connected:true},events=[],activeHistory=[],location={hash:'#ps-'+from,href:'fixture#ps-'+from};
 let handler,currentPick=pick,reads=0,retired=0;
 const facade={user:{id:'owner',is_admin:true},connection,panelContract:{mode:'native',borrowedOriginalOnly:true},withdrawBorrowedReadScope(){
  retired++;
  if(mode==='retire-hint')currentPick={...pick,anchor:A};
  if(mode==='retire-brain-hint')panel.brainResume={anchor:A};
  if(mode==='post-role')facade.user.is_admin=false;
  if(mode==='post-connection')connection.connected=false;
  if(mode==='post-generation')panel.historyScopeGeneration++;
 }};
 const panel={ha:facade,isConnected:true,nativeView:detail==='zones'?null:detail,offline:false,historyScopeGeneration:1,brainResume:detail==='brain'&&pick?.anchor?{anchor:pick.anchor}:null,
  navigationLocation(){reads++;return currentPick?{...currentPick}:null;},workspaceLocation(){return {anchor:A,room:null};},
  addEventListener(name,fn){assert.equal(name,'ps-native-workspace-view');handler=fn;}};
 const history={pushState(state,_,hash){activeHistory.push([plain(state),hash]);}};
 const ctx={nativePanel:panel,facade,nativeFacade:facade,nativeHost:{hidden:false,contains:x=>x===panel},appUtility:null,view:from,location,history,
  borrowedReadRoutes:new Set(['native-zones','native-brain','native-styx','native-settings','native-rules','native-scenes']),borrowedPending:null,nativeRulesSection:null,
  title:{focus(){events.push('focus');}},subtitle:{},sidebar:{querySelectorAll:()=>[]},zoneEditorMenuLink:null,zoneLabelsMenuLink:null,styxNav:null,
  borrowedAppFrame:()=>true,retireDirectOriginal(){},retireBorrowedFacade(){events.push('retire-facade');},markNativeZoneSidebar(){},updateSceneEditorHandoff(){}};
 if(mode==='pre-role')facade.user.is_admin=false;
 if(mode==='pre-connection')connection.connected=false;
 if(mode==='pre-actor')facade.user.id='';
 if(mode==='foreign-facade')ctx.nativeFacade={...facade};
 if(mode==='detached')panel.isConnected=false;
 if(mode==='utility')ctx.appUtility={};
 if(mode==='wrong-view')panel.nativeView='brain';
 vm.runInNewContext([block(app,'const nativeRoutes=','const nativeAuthKey='),block(app,'const exactZone=','const nativeLabelAdminAvailable='),
  block(app,'const zoneHistory=','// The native availability probe'),
  block(app,' function markNativeRoute(',' function navigate('),block(app,"nativePanel.addEventListener('ps-native-workspace-view'","nativePanel.addEventListener('ps-native-brain-styx-chat'")].join('\n'),ctx);
 assert(handler);
 handler({currentTarget:mode==='old-panel'?{}:panel,detail});
 return {history:activeHistory,reads,retired,events,view:ctx.view};
}
for(const [detail,section,target] of [['rules','rules','native-rules'],['rules','scenes','native-scenes'],['settings','habitus','native-settings'],['zones',null,'native-zones']])
 for(const anchor of [B,null])test('owning direct route captures exact '+target+' destination '+String(anchor)+' before old scope retires',()=>{
  const pick=detail==='zones'?{anchor,room:null}:{anchor,section};
  const f=directHistoryFixture({from:detail==='zones'?'native-settings':'native-zones',detail,pick,mode:'retire-hint'});
  const expected=target==='native-zones'?{psNativeZone:pick}:target==='native-settings'?{psNativeSettings:pick}:{psNativeRules:pick};
  assert.deepEqual(f.history,[[expected,'#ps-'+target]]);assert.equal(f.reads,1);assert.equal(f.retired,1);assert.equal(f.view,target);
 });
test('owning Brain retains explicit preselection hint before old scope retires',()=>{
 const f=directHistoryFixture({detail:'brain',pick:{anchor:B,room:null},mode:'retire-brain-hint'});
 assert.deepEqual(f.history,[[{psNativeSensor:{anchor:B}},'#ps-native-brain']]);assert.equal(f.reads,1);assert.equal(f.retired,1);assert.deepEqual(f.events,['focus']);
});
for(const mode of ['pre-role','pre-connection','pre-actor','foreign-facade','detached','utility','wrong-view','old-panel','post-role','post-connection','post-generation'])
 test('direct owning view event cannot persist a stale/mismatched owner: '+mode,()=>{
  const f=directHistoryFixture({mode});assert.deepEqual(f.history,[]);if(mode.startsWith('post'))assert.equal(f.retired,1);else assert.equal(f.retired,0);assert(!f.events.includes('retire-facade'));
 });
test('borrowed global editor event still cannot enter unavailable label management',()=>{
 const f=directHistoryFixture({detail:'editor',pick:{anchor:B,section:'labels'}});assert.deepEqual(f.history,[]);assert.equal(f.view,'native-zones');assert.equal(f.retired,0);assert.deepEqual(f.events,[]);
});
