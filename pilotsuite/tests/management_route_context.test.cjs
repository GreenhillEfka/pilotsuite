'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8');
const A='binary_sensor.first',B='binary_sensor.other',app=read('pilotsuite/pilotsuite/web/workspace.js');
const block=(source,start,end)=>{
 const i=source.indexOf(start),j=source.indexOf(end,i);assert(i>=0&&j>i,start);return source.slice(i,j);
};
const menu=block(app,'event.preventDefault();event.stopImmediatePropagation();const next=route(a.hash);','const sidebarUtility=a&&sidebar.contains(a),maintenanceSection=');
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
 let click,restore,menuZone;
 if(outer){
  const ctx={window:panel,appUtility:null,stockView:null,nativePanel:panel,nativeFacade:ha,facade:ha,view:'native-'+view,history,location,nativeHost:{hidden:false,contains:x=>x===panel},
   route:hash=>hash.slice(4),sidebar:{contains:()=>true},nav:{contains:()=>true},smallScreen:{matches:width===320},toggle:{isConnected:true},
   zoneNavOverview:{},connectionZonesLink:{},zoneLabelsMenuLink:{},dirty:()=>false,operatorPreview:false,setMenu(){},updateSceneEditorHandoff(){},
   markNativeRoute(next){ctx.view=next;},navigate(next,options){ctx.view=next;ctx.openAppPanelView(next,options.restoreNative?ctx.recover(next):options.nativeZone);return true;}};
  vm.createContext(ctx);
  vm.runInContext([block(app,'const nativeRoutes=','const nativeAuthKey='),block(app,'const exactZone=','const nativeLabelAdminAvailable='),
   block(app,'function markNativeZoneSidebar(','let connectionStatusNode,'),
   block(app,'const zoneHistory=','function authReturnLocation('),block(app,'function openAppPanelView(','async function openNativeView('),
   block(app,"nativePanel.addEventListener('ps-native-workspace-view'","nativePanel.addEventListener('ps-native-brain-styx-chat'"),
   block(app,'function keepRuleHistoryDraft()', "window.addEventListener('popstate'"),
   block(app,"window.addEventListener('hashchange',()=>{","for(const id of ['zone-new'"),
   'this.snapshot=zoneHistory;this.recover=nativeLocation;'].join('\n'),ctx);
  // Non-borrowed settings can select another zone without changing the App hash.
  history.pushState(ctx.snapshot(ctx.view,view==='settings'?{anchor:A,section:'habitus'}:{anchor:selected}),'',location.hash);
  const dispatch=vm.runInContext(branch,ctx);
  click=section=>dispatch({hash:'#ps-native-'+section,isConnected:true},{preventDefault(){},stopImmediatePropagation(){}});
  menuZone=anchor=>{
   let item,focus,closed=0;
   const control=()=>({isConnected:true,dataset:{},focus(){focus=this;},removeAttribute(){},setAttribute(){}});
   Object.assign(ctx,{zoneNavOverview:{...control(),hash:'#ps-native-zones'},toggle:control(),zoneNavStatus:{},
    zoneNavFacade:null,zoneNavRows:new Map(),zoneNavList:{replaceChildren(){},append(){},querySelectorAll:()=>[item]},
    M:{zoneNavigationName:x=>x},E:()=>({append(){}}),B:(_,onclick)=>item={...control(),onclick},
    setMenu(open){ctx.sidebar.hidden=!open;if(!open)closed++;}});
   ctx.updateNativeZoneSidebar(ha,[{anchor:B,name:'Zone B'}]);
   const target=anchor?item:ctx.zoneNavOverview;
   return {ctx,target,focus:()=>focus,closed:()=>closed,open(){
    ctx.sidebar.hidden=false;
    if(anchor)item.onclick();else dispatch(target,{preventDefault(){},stopImmediatePropagation(){}});
   }};
  };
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
 return {panel,ha,stack,click,restore,menuZone,controls,back(){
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

for(const width of [320,1280])for(const anchor of [B,null])test('App YAML → sidebar '+(anchor?'zone':'overview')+' '+width,()=>{
 const {panel,ha,stack,click,menuZone,controls}=fixture(true,'editor',A,width);
 click('rules');
 const menu=menuZone(anchor),draft={value:'alias: lokal'},before=plain(stack);
 let saving=false,dirty=true;
 panel.shadowRoot.querySelector=s=>saving&&s.includes('data-rule-saving')?{}:dirty&&s.includes('data-rule-draft')?draft:null;
 panel.nativeZoneJumpLeave=panel.mountZoneViewNavigation(A,'A','Andere Zone wählen',assert.fail,{protectYaml:true});
 const alert=controls.find(c=>c.className==='ps-editor-leave'),discard=controls.find(c=>c.textContent==='Entwürfe verwerfen und weiter');
 const stayed=()=>{assert.equal(panel.nativeView,'rules');assert.equal(panel.rulesAnchor,A);assert.deepEqual(stack,before);
  assert.equal(panel.shadowRoot.querySelector('[data-rule-draft]').value,'alias: lokal');};
 const escape=()=>{alert.onkeydown({key:'Escape',preventDefault(){}});assert(alert.hidden);
  assert.equal(menu.focus(),width===320?menu.ctx.toggle:menu.target);discard.onclick();stayed();};
 menu.open();stayed();assert(!alert.hidden&&!discard.hidden);assert.equal(menu.ctx.sidebar.hidden,width===320);escape();
 saving=true;dirty=false;menu.open();assert(!alert.hidden&&discard.hidden);discard.onclick();dirty=true;stayed();escape();
 saving=false;menu.open();saving=true;discard.onclick();assert(discard.hidden);stayed();escape();
 saving=false;menu.open();ha.user.id='other';discard.onclick();stayed();ha.user.id='owner';
 menu.open();panel.seq++;discard.onclick();stayed();
 menu.open();menu.target.isConnected=false;discard.onclick();stayed();menu.target.isConnected=true;
 const guard=panel.nativeZoneJumpLeave;panel.nativeZoneJumpLeave=null;menu.open();stayed();panel.nativeZoneJumpLeave=guard;
 menu.open();assert(!discard.hidden);discard.onclick();discard.onclick();
 const target={anchor,room:null};
 assert.deepEqual(stack,[...before,{psNativeZone:target}]);assert.deepEqual(plain(panel.workspaceLocation()),target);
 const clean=fixture(true,'editor',A,width);clean.click('rules');
 clean.panel.nativeZoneJumpLeave=clean.panel.mountZoneViewNavigation(A,'A','Andere Zone wählen',assert.fail,{protectYaml:true});
 const fresh=clean.menuZone(anchor);fresh.open();assert.deepEqual(clean.stack,[...before,{psNativeZone:target}]);
 assert.equal(fresh.closed(),width===320?1:0);
});

function directHistoryFixture({from='native-zones',detail='settings',pick={anchor:B,section:'habitus'},mode='stable',borrowed=true}={}){
 const connection={connected:true},events=[],activeHistory=[],location={hash:'#ps-'+from,href:'fixture#ps-'+from};
 let handler,currentPick=pick,reads=0,retired=0;
 const facade={user:{id:'owner',is_admin:true},connection,panelContract:{mode:'native',borrowedOriginalOnly:borrowed},withdrawBorrowedReadScope(){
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

/* Exact selected Devices editor, with its ordinary picker and explicit
 * return. Inert local DOM only; no real Home Assistant or browser. */
function editorReturnFixture(source,outer,{initial=A,staged=false,labels=false,fail=null,borrowed=false,legacy=false}={}){
 const doc={hidden:false,visibilityState:'visible'},conn={connected:true},reads=[],returns=[],views=[],events=[];
 let root,member=null;
 class N{
  constructor(tag){this.tag=tag;this.children=[];this.parent=null;this.ownerDocument=doc;this.disabled=false;this.textContent='';this.attrs={};this.removed=false;}
  get isConnected(){return !this.removed&&(this===root||!!this.parent?.isConnected);}
  append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
  replaceChildren(...nodes){for(const child of [...this.children])child.remove();this.append(...nodes);}
  remove(){this.removed=true;if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null;for(const child of [...this.children])child.remove();}
  setAttribute(k,v){this.attrs[k]=v;}
  querySelector(q){return all(this).find(n=>n!==this&&(q==='h1'||q==='h2'?n.tag===q:q==='[data-ps-section="zone-membership"]'?n.kind==='zone-membership':false))??null;}
  focus(){doc.activeElement=this;}
  getRootNode(){let node=this;while(node.parent)node=node.parent;return node;}
  click(){this.onclick?.();}
 }
 const all=n=>[n,...n.children.flatMap(all)],document={createElement:t=>new N(t)},Event=class {constructor(type,opts){this.type=type;this.detail=opts.detail;}};
 root=new N('shadow');
 const editor=block(source,'  showNativeZoneEditor(anchor=null,','  mountSettingsGlobalZoneStatus('),
  history=block(source,'  workspaceHistoryAuthority(seq){','  brainOriginalAuthority('),
  loc=block(source,'  workspaceLocation(){','  setBrainWorkspaceSelection('),
  nav=block(source,'  navigationLocation(view){','  consumeUtilityReturn('),
  select=block(source,'  selectWorkspaceLocation(','  mountWorkspaceLocationNav('),
  membership=block(source,'  mountNativeZoneMembership(','  mountNativeLabelAdministration('),
  pending=block(membership,'    let ticket=null,saving=false;','    const controls=()=>{inspect.disabled=');
 const methods=new Function('document','CustomEvent','return ({'+[editor,history,loc,nav,select].join(',')+'})')(document,Event);
 const pendingWitness=new Function('section','staged','management','mountedView',pending+'return value=>{saving=value;ticket=value?{phase:"save"}:null;};');
 let markPending=()=>{},mode=fail,watchCount=0;
 const facade={user:{id:'owner',is_admin:true},connection:conn,panelContract:{mode:'native',legacy,nativeEntry:true,borrowedOriginalOnly:borrowed}};
 const panel={...methods,ha:facade,dataset:outer?{pilotAppShell:'true'}:{},ownerDocument:doc,shadowRoot:root,anchor:A,room:null,seq:1,historyScopeGeneration:1,isConnected:true,offline:false,nativeView:null,nativeSection:null,
  nativeZoneEditorAvailable:()=>true,nativeManagementStaged:()=>staged,appNativeZoneEditorAvailable:()=>outer,
  setNativeWorkspaceView(view,anchor,detail){this.nativeView=view==='zones'?null:view;this.nativeSection=detail?.section??null;views.push([view,anchor,this.nativeSection]);},
  draw(){root.replaceChildren();root.append(new N('h1'));},
  workspaceZoneMenuName:x=>x,zoneMenuRows:[{anchor:A,name:'First'},{anchor:B,name:'Second'}],
  workspaceSection(_caption,kind){const section=new N('section'),body=new N('body');section.kind=kind;section.append(body);root.append(section);return {section,body};},
  mountNativeLabelAdministration(){const {body}=this.workspaceSection('Labels','labels');body.append(new N('h2'));},focusNativeLabelAdministration:()=>true,
  beginNativeManagementWatch(){watchCount++;},retireNativeManagementHistory(){},
  async call(op,request){assert.equal(op,'workspace');reads.push(plain(request));if(request.anchor===mode)throw Error('fixture deny');return request.anchor?{zone:request.anchor===B?'Second':'First',members:[],zone_membership_review:{schema:'pilotsuite/zone-membership-review/1',anchor:request.anchor}}:{zones:[{anchor:A,name:'First'},{anchor:B,name:'Second'}]};},
  mountNativeZoneMembership(anchor){assert.equal(anchor,this.zoneEditorAnchor);member=this.workspaceSection('Members','zone-membership').section;member.append(new N('h2'));markPending=pendingWitness(member,false,null,'editor');return member;},
  mountLegacyZoneMembership(anchor){return this.mountNativeZoneMembership(anchor);},
  dispatchEvent:event=>events.push([event.type,plain(event.detail)]),rememberNativeZoneHistory(){throw Error('already owned editor route must use ordinary view transition');},
  showWorkspace(options){returns.push([this.anchor,this.room,plain(options)]);this.setNativeWorkspaceView('zones',this.anchor);this.seq++;root.replaceChildren();}};
 // Execute real selection method; its ordinary renderer is the only stubbed
 // destination. No fake browser focus or history credit.
 panel.showNativeZoneEditor(initial,{focusLabels:labels,managementExplicit:labels&&staged});
 const buttons=()=>all(root).filter(n=>n.tag==='button'&&n.isConnected), captions=()=>buttons().map(n=>n.textContent),
  pick=(text)=>{const found=buttons().filter(n=>n.textContent===text);assert.equal(found.length,1,text);return found[0];},
  tick=async()=>{for(let i=0;i<8;i++)await Promise.resolve();},
  open=async(text)=>{pick(text).click();await tick();};
 return {panel,facade,conn,doc,root,reads,returns,views,events,buttons,captions,pick,open,tick,watchCount:()=>watchCount,
  pending(value){markPending(value);},stagedPending(value){panel.nativeManagementLease={kind:'devices',pendingWrite:()=>value,current:()=>true,stop(){}};},
  member:()=>member,fail(value){mode=value;}};
}
for(const outer of [false,true]){
 const source=read(outer?'pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'custom_components/pilotsuite_single_action/zone.js'),label=outer?'App':'Native';
 test(label+' Devices actual picker A -> B has one direct same-zone return, not retained workspace A',async()=>{
  const f=editorReturnFixture(source,outer);assert.equal(f.reads.length,0);assert.equal(f.captions().filter(x=>x==='Zur Zone').length,1);
  const old=f.pick('Zur Zone');await f.open('Andere Zone auswählen');assert.deepEqual(f.captions(),['First','Second','Zur gewählten Zone']);assert(!old.isConnected);
  old.click();assert.deepEqual(f.returns,[]);await f.open('Second');
  assert.equal(f.panel.zoneEditorAnchor,B);assert.equal(f.panel.anchor,A);assert.deepEqual(f.reads,[{},{anchor:B,include_zone_membership_review:true}]);
  assert.equal(f.captions().filter(x=>x==='Zur Zone').length,1);const back=f.pick('Zur Zone');
  back.click();back.click();assert.deepEqual(f.returns,[[B,null,{focus:true,device:null}]]);assert.equal(f.panel.anchor,B);assert.equal(f.panel.nativeView,null);assert.equal(f.reads.length,2);
 });
 test(label+' preselected return is explicit, global/Labels and unconfirmed other zone do not expose one',async()=>{
  const f=editorReturnFixture(source,outer,{initial:B});assert.equal(f.reads.length,0);f.pick('Zur Zone').click();assert.equal(f.returns[0][0],B);assert.equal(f.reads.length,0);
  for(const options of [{initial:null},{labels:true},{labels:true,staged:true},{borrowed:true}]){const n=editorReturnFixture(source,outer,options);assert(!n.captions().includes('Zur Zone'));assert.deepEqual(n.returns,[]);}
  const legacyView=editorReturnFixture(source,outer,{initial:B,legacy:true});legacyView.pick('Zur Zone').click();assert.equal(legacyView.returns[0][0],B);assert.equal(legacyView.reads.length,0);
  const failed=editorReturnFixture(source,outer,{initial:B,fail:B});await failed.open('Geräte und Entitäten öffnen');assert.equal(failed.captions().filter(x=>x==='Zur Zone').length,1);failed.pick('Zur Zone').click();assert.equal(failed.returns[0][0],B);assert.equal(failed.reads.length,1);
  const other=editorReturnFixture(source,outer,{fail:B});await other.open('Andere Zone auswählen');await other.open('Second');assert.equal(other.panel.zoneEditorAnchor,A);assert(!other.captions().includes('Zur Zone'));assert.deepEqual(other.returns,[]);
 });
 test(label+' held current membership save cannot be bypassed via the editor picker; selector resumes after settlement',async()=>{
  const f=editorReturnFixture(source,outer,{initial:A});await f.open('Geräte und Entitäten öffnen');const oldMember=f.member(),other=f.pick('Andere Zone auswählen'),back=f.pick('Zur Zone');
  assert.equal(f.reads.length,1);f.pending(true);assert.equal(oldMember.psZoneMembershipWritePending?.(),true);
  // Before V2 the ordinary chooser detaches this still-saving section,
  // then B's new local pending witness is false. No reselect or return may
  // hide a write that is still in flight.
  other.click();await f.tick();
  assert.equal(oldMember.isConnected,true,'current held save must retain its exact section');assert.equal(other.isConnected,true);assert.equal(other.disabled,false);
  assert.equal(f.reads.length,1,'no picker read during the held save');assert.equal(f.panel.zoneEditorAnchor,A);
  back.click();assert.deepEqual(f.returns,[]);assert.equal(back.disabled,false);
  const lost=editorReturnFixture(source,outer,{initial:B});await lost.open('Geräte und Entitäten öffnen');const lostBack=lost.pick('Zur Zone');lost.pending(true);lost.facade.user.id='other';lostBack.click();lost.facade.user.id='owner';lost.pending(false);lostBack.click();assert.deepEqual(lost.returns,[],'pending must not suppress observed owner retirement');
  f.pending(false);assert.equal(oldMember.psZoneMembershipWritePending?.(),false);other.click();await f.tick();
  assert.equal(oldMember.isConnected,false);assert.deepEqual(f.captions(),['First','Second','Zur gewählten Zone']);assert.equal(f.reads.length,2);
  await f.open('Second');assert.equal(f.panel.zoneEditorAnchor,B);assert.equal(f.reads.length,3);assert.equal(f.member().psZoneMembershipWritePending?.(),false);
  back.click();assert.deepEqual(f.returns,[],'old A return is detached');f.pick('Zur Zone').click();assert.equal(f.returns.length,1);assert.equal(f.returns[0][0],B);assert.equal(f.reads.length,3);
 });
 test(label+' current Devices return denies stale or nonvisible owner and current pending write, not ordinary selection',async()=>{
  for(const loss of ['actor','role','socket','disconnect','generation','hidden','nonvisible','document','detached-body','detached-panel','anchor','section','view','seq','offline','availability',...(outer?['facade','mode']:[])]){
   const f=editorReturnFixture(source,outer,{initial:B}),back=f.pick('Zur Zone');
   if(loss==='actor')f.facade.user.id='other';if(loss==='role')f.facade.user.is_admin=false;
   if(loss==='socket')f.facade.connection={connected:true};if(loss==='disconnect')f.conn.connected=false;
   if(loss==='generation')f.panel.historyScopeGeneration++;if(loss==='hidden')f.doc.hidden=true;
   if(loss==='nonvisible')f.doc.visibilityState='hidden';if(loss==='document')f.panel.ownerDocument={hidden:false,visibilityState:'visible'};
   if(loss==='detached-body')back.parent.parent.remove();if(loss==='detached-panel')f.panel.isConnected=false;
   if(loss==='anchor')f.panel.zoneEditorAnchor=A;if(loss==='section')f.panel.nativeSection='labels';
   if(loss==='view')f.panel.nativeView='rules';if(loss==='seq')f.panel.seq++;if(loss==='offline')f.panel.offline=true;
   if(loss==='availability')f.panel.nativeZoneEditorAvailable=()=>false;
   if(loss==='facade')f.panel.ha={...f.facade};if(loss==='mode')f.facade.panelContract.mode='pending';
   back.click();assert.deepEqual(f.returns,[],loss);assert.equal(f.reads.length,0,loss);
  }
  const aba=editorReturnFixture(source,outer,{initial:B});const stale=aba.pick('Zur Zone');aba.facade.user.id='other';stale.click();aba.facade.user.id='owner';stale.click();assert.deepEqual(aba.returns,[],'observed owner loss remains retired');
  if(!outer){const fresh=editorReturnFixture(source,outer,{initial:B});fresh.panel.ha={...fresh.facade};fresh.pick('Zur Zone').click();assert.equal(fresh.returns[0][0],B,'same Native actor/socket normal hass replacement is not a new owner');}
  const f=editorReturnFixture(source,outer,{initial:B});await f.open('Geräte und Entitäten öffnen');const back=f.pick('Zur Zone');
  f.pending(true);assert.equal(f.member().psZoneMembershipWritePending?.(),true);back.click();assert.deepEqual(f.returns,[]);assert.equal(back.disabled,false);
  f.pending(false);assert.equal(f.member().psZoneMembershipWritePending?.(),false);back.click();assert.equal(f.returns[0][0],B);assert.equal(f.reads.length,1);
  const staged=editorReturnFixture(source,outer,{initial:B,staged:true});const stagedBack=staged.pick('Zur Zone');staged.stagedPending(true);stagedBack.click();assert.deepEqual(staged.returns,[]);assert.equal(stagedBack.disabled,false);staged.stagedPending(false);stagedBack.click();assert.equal(staged.returns[0][0],B);
 });
}

test('direct authenticated App editor return writes one existing exact selected Zone history entry',()=>{
 const f=directHistoryFixture({from:'native-editor',detail:'zones',pick:{anchor:B,room:null},borrowed:false});
 assert.deepEqual(f.history,[[{psNativeZone:{anchor:B,room:null}},'#ps-native-zones']]);assert.equal(f.reads,1);assert.equal(f.retired,0);assert.equal(f.view,'native-zones');
});


 // Ordinary authenticated App rules/scenes chooser. Extract the actual two
 // mounted callbacks, draft guard, successful-read event and outer history
 // listener. Only the existing asynchronous HA reply and the DOM are inert.
function appRulesChooserFixture(source,section,{initial=A}={}){
 const hash='#ps-native-'+section,requests=[],writes=[],listeners={},domListeners={},conn={connected:true},doc={hidden:false,visibilityState:'visible'},location={hash,href:'fixture'+hash};
 const prior={psNativeZone:{anchor:A,room:null}},entry={psNativeRules:{anchor:initial,section}},stack=[prior,entry];let index=1;
 const history={state:entry,replaceState(row,_title,url){assert.equal(url,location.href);this.state=plain(row);stack[index]=this.state;writes.push('replace');},
  pushState(row,_title,url){assert.equal(url,location.href);this.state=plain(row);stack.splice(index+1);stack.push(this.state);index++;writes.push('push');}};
 let nodes=[],draft=false,saving=false,held=null,pending=Promise.resolve(),fail=false,badRoster=false;
 const facade={user:{id:'actor',is_admin:true},connection:conn,panelContract:{mode:'native',borrowedOriginalOnly:false}};
 class El{
  constructor(tag){this.tagName=tag.toUpperCase();this.isConnected=true;this.children=[];this.hidden=false;this.disabled=false;nodes.push(this);}
  append(...items){this.children.push(...items);} setAttribute(){} focus(){doc.activeElement=this;}
 }
 doc.createElement=tag=>new El(tag);doc.addEventListener=(name,fn)=>domListeners[name]=fn;
 const root={append(){},querySelector(sel){return sel==='[data-rule-saving]'&&saving||sel==='[data-rule-draft]'&&draft?{}:null;}},
  panel={dataset:{pilotAppShell:'true'},ha:facade,ownerDocument:doc,seq:7,historyScopeGeneration:3,offline:false,isConnected:true,nativeView:'rules',nativeSection:section,rulesAnchor:initial,
   shadowRoot:root,workspaceZoneMenuName:x=>x,addEventListener(name,fn){listeners[name]=fn;},dispatchEvent(e){listeners[e.type]?.({currentTarget:this,detail:e.detail});},
   selectWorkspaceLocation(){assert.fail('wrong route');}};
 const CustomEvent=class{constructor(type,{detail}){Object.assign(this,{type,detail});}};
 const ctx={nativePanel:panel,nativeFacade:facade,facade,view:'native-'+section,location,history,document:doc,nativeHost:{hidden:false,contains:x=>x===panel},
  nativeOpenSerial:2,appRulesChooser:null,appUtility:null,ingressNative:true,dirty:()=>false,route:h=>h.slice(4),markNativeRoute(next){ctx.view=next;},updateSceneEditorHandoff(){},
  window:{addEventListener(name,fn){domListeners[name]=fn;}},nativeRecovery:null,borrowedSettingsReturn:null,appStockSettingsReturn:null,keepRuleHistoryDraft(){},syncNativeRender(){},continueNativeRecovery(){},
  nativeRoutes:{'native-rules':'rules','native-scenes':'rules'},exactZone:x=>typeof x==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(x)?x:null,
  openNativeView(_view,pick){ctx.nativeOpenSerial++;return load(pick.anchor,{section:pick.section});}};
 vm.createContext(ctx);
 vm.runInContext(block(app,'const zoneHistory=','function authReturnLocation('),ctx);
 if(app.includes(' function beginAppRulesChooser(')){
  vm.runInContext(block(app,' function beginAppRulesChooser(',' async function openNativeView(')+'\nthis.begin=beginAppRulesChooser;',ctx);
  panel.beginAppRulesChooser=request=>ctx.begin(panel,facade,request);
 }
 vm.runInContext(block(app,"nativePanel.addEventListener('ps-native-rules-location'","nativePanel.addEventListener('ps-native-editor-location'"),ctx);
 vm.runInContext(block(app,"window.addEventListener('popstate',event=>{","window.addEventListener('hashchange'"),ctx);
 vm.runInContext(block(app,"document.addEventListener('visibilitychange',()=>{\n  if(document.hidden){","window.addEventListener('pagehide'"),ctx);
 const mount=new Function('document','return class {'+block(source,'  mountZoneViewNavigation(','  showZoneReadFailure(')+'}')(doc).prototype.mountZoneViewNavigation;
 panel.mountZoneViewNavigation=mount;
 const rulesSource=source.slice(source.indexOf('  async showNativeRules('));
 const publish=new Function('CustomEvent','anchor','section','seq','chooser','data','appRuleScope','ruleScopeCurrent','withdrawRuleRegistry',
  block(rulesSource,'      if(seq!==this.seq||this.offline)return;\n      if(appRuleScope&&!ruleScopeCurrent())withdrawRuleRegistry();','      const button=this.draw(title,anchor?'));
 function draw(anchor){
  for(const node of nodes)node.isConnected=false;nodes=[];
  const seq=panel.seq,actor=facade.user.id,connection=facade.connection;
  let choose;
  if(source.includes('    const chooserOwner=this.ha,')){
   choose=new Function('anchor','section','seq','actor','connection',block(rulesSource,'    const chooserOwner=this.ha,','    const rulesReturnOwner=')+'return chooseRulesLocation;').call(panel,anchor,section,seq,actor,connection);
  }
  if(anchor===null){
   let onSelect;
   panel.workspaceZoneCards=(_rows,options)=>onSelect=options.onSelect;
   new Function('data','section','chooseRulesLocation',block(rulesSource,'        this.workspaceZoneCards(data.zones,{onSelect:', '\n        return;')).call(panel,{zones:[{anchor:A},{anchor:B}]},section,choose);
   const card=new El('button'),row={anchor:B};card.textContent='Other zone';
   new Function('card','row','onSelect','miniAtlasSource',block(source,'      card.onclick=()=>{if(!card.isConnected||this.offline)return;(onSelect','\n      const name=this.workspaceSearchKey')).call(panel,card,row,onSelect,null);
  }else new Function('anchor','data','section','chooseRulesLocation',block(rulesSource,'      const leaveEditor=this.mountZoneViewNavigation(anchor,data.zone,','      this.nativeZoneJumpLeave=leaveEditor;')).call(panel,anchor,{zone:'Zone'},section,choose);
 }
 async function load(anchor,options){
  requests.push(anchor);const seq=++panel.seq;panel.rulesAnchor=anchor;panel.nativeSection=options.section;
  for(const node of nodes)node.isConnected=false;
  if(held)await held.promise;
  if(fail)return;
  const data=anchor===null?(badRoster?{}:{zones:[{anchor:A},{anchor:B}]}):{zone:'Zone',members:[]};
  // This is the actual post-read branch. No simulated history controller.
  publish.call(panel,CustomEvent,anchor,section,seq,options.chooser,data,false,()=>true,()=>{assert.fail('unexpected watch');});
  if(panel.seq===seq&&!panel.offline&&(!badRoster||anchor!==null))draw(anchor);
 }
 panel.showNativeRules=(anchor,_helper,_rule,options)=>{pending=load(anchor,options);return pending;};
 draw(initial);
 const pick=text=>{const node=nodes.find(x=>x.textContent===text&&x.isConnected);assert(node,text);return node;};
 const click=text=>pick(text).onclick();const tick=async()=>{await pending;await Promise.resolve();};
 return {panel,facade,ctx,conn,doc,history,requests,writes,stack,pick,click,tick,
  hold(){let resolve;const promise=new Promise(ok=>resolve=ok);held={promise,resolve};},
  release(){const old=held;held=null;old.resolve();},fail(){fail=true;},badRoster(){badRoster=true;},
  dirty(value){draft=value;},saving(value){saving=value;},visible(value){doc.hidden=!value;doc.visibilityState=value?'visible':'hidden';domListeners.visibilitychange();},
  restore(i){index=i;history.state=stack[index];domListeners.popstate({state:history.state});return tick();},
  generic(anchor){return panel.showNativeRules(anchor,null,null,{section});},
  marker(){return ctx.appRulesChooser?.ticket;},event(anchor,ticket,sectionName=section){listeners['ps-native-rules-location']({currentTarget:panel,detail:{anchor,section:sectionName,chooser:ticket}});}};
}
for(const surface of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'])for(const section of ['rules','scenes']){
 const source=read(surface),label=(surface.includes('app-panel')?'packaged App':'native mirror')+' '+section;
 test(label+' deliberate A -> chooser -> B same hash, exact Back/Forward, no duplicate reads or entries',async()=>{
  const f=appRulesChooserFixture(source,section);
  f.hold();f.click('Andere Zone wählen');const first=f.marker();assert.deepEqual(f.writes,[]);f.release();await f.tick();
  if(first)f.event(null,first);f.click('Other zone');await f.tick();
  assert.deepEqual(f.requests,[null,B]);assert.deepEqual(f.writes,['replace','push','replace','push']);
  assert.deepEqual(f.stack,[{psNativeZone:{anchor:A,room:null}},...[A,null,B].map(anchor=>({psNativeRules:{anchor,section}}))]);
  await f.restore(2);assert.equal(f.panel.rulesAnchor,null);
  await f.restore(1);assert.equal(f.panel.rulesAnchor,A);
  await f.restore(2);await f.restore(3);assert.equal(f.panel.rulesAnchor,B);
  assert.equal(f.stack.length,4);assert.deepEqual(f.requests,[null,B,null,A,null,B]);assert.deepEqual(f.writes.slice(4),['replace','replace','replace','replace']);
 });
 test(label+' draft stay and saving guard precede marker; explicit leave uses that one read',async()=>{
  const f=appRulesChooserFixture(source,section);f.dirty(true);f.click('Andere Zone wählen');
  assert.equal(f.marker(),undefined);assert.deepEqual(f.requests,[]);f.click('Im Editor bleiben');
  assert.equal(f.doc.activeElement,f.pick('Andere Zone wählen'));assert.deepEqual(f.writes,[]);
  f.saving(true);f.click('Andere Zone wählen');assert.equal(f.pick('Entwürfe verwerfen und weiter').hidden,true);
  f.click('Entwürfe verwerfen und weiter');assert.deepEqual(f.requests,[]);assert.equal(f.marker(),undefined);
  f.saving(false);f.click('Entwürfe verwerfen und weiter');await f.tick();assert.deepEqual(f.requests,[null]);assert.deepEqual(f.writes,['replace','push']);
 });
 test(label+' held stale chooser event, malformed roster and failed read create no history; normal mount stays replace',async()=>{
  for(const loss of ['actor','role','facade','socket','disconnect','seq','scope','view','section','anchor','panel','hidden','hide-show','utility','serial','state','failed','malformed']){
   const f=appRulesChooserFixture(source,section);f.hold();f.click('Andere Zone wählen');const ticket=f.marker();
   if(loss==='actor')f.facade.user.id='other';if(loss==='role')f.facade.user.is_admin=false;
   if(loss==='facade')f.ctx.nativeFacade={...f.facade};if(loss==='socket')f.facade.connection={connected:true};if(loss==='disconnect')f.conn.connected=false;
   if(loss==='seq')f.panel.seq++;if(loss==='scope')f.panel.historyScopeGeneration++;if(loss==='view')f.ctx.view='native-brain';
   if(loss==='section')f.panel.nativeSection=section==='rules'?'scenes':'rules';if(loss==='anchor')f.panel.rulesAnchor=B;
   if(loss==='panel')f.ctx.nativePanel={...f.panel};if(loss==='hidden')f.doc.hidden=true;
   if(loss==='hide-show'){f.visible(false);f.visible(true);}if(loss==='utility')f.ctx.appUtility={};
   if(loss==='serial')f.ctx.nativeOpenSerial++;if(loss==='state')f.history.state={...f.history.state};
   if(loss==='failed')f.fail();if(loss==='malformed')f.badRoster();
   f.release();await f.tick();assert.deepEqual(f.writes,[],loss);assert.equal(f.marker(),undefined,loss);
   f.event(null,ticket);assert.deepEqual(f.writes,[],'no old ticket replay '+loss);
  }
  const f=appRulesChooserFixture(source,section);
  if(f.panel.beginAppRulesChooser){assert.equal(f.panel.beginAppRulesChooser({anchor:A,section,seq:f.panel.seq,next:A}),null);assert.equal(f.panel.beginAppRulesChooser({anchor:A,section,seq:f.panel.seq,next:'foreign'}),null);assert.deepEqual(f.requests,[]);}
  await f.generic(A);assert.deepEqual(f.writes,['replace']);assert.equal(f.stack.length,2);
  const held=appRulesChooserFixture(source,section);held.hold();held.click('Andere Zone wählen');const ticket=held.marker();held.event(B,ticket);held.release();await held.tick();assert.deepEqual(held.writes,[],'nonmatching read cannot consume as success');
 });
}

for(const surface of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'])for(const section of ['rules','scenes']){
 const source=read(surface),label=(surface.includes('app-panel')?'packaged App':'native mirror')+' '+section;
 test(label+' uncommitted hidden/reopened picker cannot erase the actual committed origin',async()=>{
  const retired=async(initial=A)=>{
   const f=appRulesChooserFixture(source,section,{initial});
   f.hold();f.click('Andere Zone wählen');f.visible(false);f.visible(true);f.release();await f.tick();
   assert.equal(f.panel.rulesAnchor,null,'real read can still paint its chooser');
   assert.deepEqual(f.history.state,{psNativeRules:{anchor:initial,section}});assert.deepEqual(f.writes,[]);
   return f;
  };
  const f=await retired();
  f.click('Other zone');await f.tick();
  assert.deepEqual(f.stack,[{psNativeZone:{anchor:A,room:null}},...[A,B].map(anchor=>({psNativeRules:{anchor,section}}))]);
  assert.deepEqual(f.requests,[null,B]);assert.deepEqual(f.writes,['replace','push']);
  await f.restore(1);assert.equal(f.panel.rulesAnchor,A);await f.restore(2);assert.equal(f.panel.rulesAnchor,B);
  assert.equal(f.stack.length,3);assert.deepEqual(f.writes,['replace','push','replace','replace']);
  const same=await retired(B);same.click('Other zone');await same.tick();
  assert.deepEqual(same.requests,[null,B]);assert.equal(same.stack.length,2);
  assert.deepEqual(same.history.state,{psNativeRules:{anchor:B,section}});assert.deepEqual(same.writes,[],'already committed B has no new entry');
  const stale=appRulesChooserFixture(source,section);stale.hold();stale.click('Andere Zone wählen');
  stale.history.state.psNativeRules.anchor=B;stale.release();await stale.tick();
  assert.deepEqual(stale.writes,[],'same history object with changed committed origin is stale');
  for(const row of [{anchor:A,section:'foreign'},{anchor:'foreign',section},{anchor:A,section,extra:true},null]){
   const bad=appRulesChooserFixture(source,section);bad.history.state.psNativeRules=row;bad.click('Andere Zone wählen');await bad.tick();
   assert.deepEqual(bad.requests,[]);assert.deepEqual(bad.writes,[],'no unvalidated committed origin');
  }
 });
}

for(const width of [320,1280]){
 test('detached retained direct sidebar zone callback cannot navigate '+width,()=>{
  const {panel,stack,click,menuZone}=fixture(true,'editor',A,width);
  click('rules');panel.nativeZoneJumpLeave=panel.mountZoneViewNavigation(A,'A','Andere Zone wählen',assert.fail,{protectYaml:true});
  const old=menuZone(B),before=plain(stack);
  old.target.isConnected=false;old.open();
  assert.equal(panel.nativeView,'rules');assert.deepEqual(stack,before);
 });
 test('replaced independently connected direct sidebar control cannot consume pending YAML leave '+width,()=>{
  const {panel,stack,click,menuZone,controls}=fixture(true,'editor',A,width);
  click('rules');panel.shadowRoot.querySelector=s=>s.includes('data-rule-draft')?{value:'alias: lokal'}:null;
  panel.nativeZoneJumpLeave=panel.mountZoneViewNavigation(A,'A','Andere Zone wählen',assert.fail,{protectYaml:true});
  const old=menuZone(B),before=plain(stack);
  old.open();const alert=controls.find(c=>c.className==='ps-editor-leave'),discard=controls.find(c=>c.textContent==='Entwürfe verwerfen und weiter');
  assert.equal(alert.hidden,false);
  // Real list replacement: formerly bound node is now attached elsewhere,
  // while a new exact current button has the same anchor.
  const current=menuZone(B);assert.notEqual(current.target,old.target);assert.equal(old.target.isConnected,true);
  discard.onclick();assert.equal(panel.nativeView,'rules');assert.deepEqual(stack,before);
 });
 test('replaced editor leave guard prevents stale discard '+width,()=>{
  const {panel,stack,click,menuZone,controls}=fixture(true,'editor',A,width);
  click('rules');panel.shadowRoot.querySelector=s=>s.includes('data-rule-draft')?{value:'alias: lokal'}:null;
  panel.nativeZoneJumpLeave=panel.mountZoneViewNavigation(A,'A','Andere Zone wählen',assert.fail,{protectYaml:true});
  const old=menuZone(B),before=plain(stack);old.open();
  const discard=controls.find(c=>c.textContent==='Entwürfe verwerfen und weiter');
  panel.nativeZoneJumpLeave=panel.mountZoneViewNavigation(A,'A','Andere Zone wählen',assert.fail,{protectYaml:true});
  discard.onclick();assert.equal(panel.nativeView,'rules');assert.deepEqual(stack,before);
 });
}
