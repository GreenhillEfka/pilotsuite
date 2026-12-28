'use strict';
// Exact packaged zone operation and shared modal helper; stock-shaped deterministic close ordering.
// This is a source test, not real HA/browser evidence.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const files=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'];
const entity='light.fixture',anchor='binary_sensor.fixture',url='https://fixture.invalid/fixture_app';
const flush=()=>new Promise(ok=>setImmediate(ok));
for(const file of files){
 const src=fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8');
 const h=src.indexOf('async function openAppOwnedOriginalHost('),he=src.indexOf('// Reuse only the exact',h),s=src.indexOf('  appOwnedEntityHost('),e=src.indexOf('  nativeCardEntityDetails(',s);
 assert(h>=0&&he>h&&s>=0&&e>s);
 function fixture(entity='light.fixture'){
  let now=1000,serial=0;const timers=new Map(),events=[],verified=[],focus=[];
  const setTimeout=(fn,ms)=>{const id=++serial;timers.set(id,{fn,at:now+ms});return id;},clearTimeout=id=>timers.delete(id);
  const advance=ms=>{const end=now+ms;while(true){const next=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;const [id,t]=next;timers.delete(id);now=t.at;t.fn();}now=end;};
  class CE extends Event{constructor(type,options){super(type,options);this.detail=options.detail;}}
  const status={isConnected:true,hidden:true,textContent:''},origin={isConnected:true,focus(){focus.push('opener');}};
  const doc=Object.assign(new EventTarget(),{hidden:false});
  const parent=new EventTarget(),view=new EventTarget(),source=new EventTarget(),parentDoc={};
  const conn={connected:true,socket:{}},user={id:'fixture-actor',is_admin:true};
  const ha={connection:conn,user,states:{[entity]:{entity_id:entity}},panelContract:{legacy:false,borrowedOriginalOnly:true}};
  let open=false,modal=null;
  const bound={_entityId:undefined,shadowRoot:{querySelector:q=>{assert.equal(q,'ha-adaptive-dialog[open]');return open?{}:null;}}};
  const root={isConnected:true,hass:{connection:conn,user,config:{version:'2026.12.3'},states:ha.states},shadowRoot:{querySelector:()=>modal}};
  parentDoc.querySelector=q=>{assert.equal(q,'home-assistant');return root;};
  const panel={localName:'ha-panel-app',isConnected:true,panel:{url_path:'fixture_app',component_name:'app',config:{addon:'fixture'}},shadowRoot:{querySelector:()=>source}};
  Object.assign(parent,{document:parentDoc,location:new URL(url),history:{state:null},CustomEvent:CE});
  Object.assign(view,{parent,top:parent,location:new URL(url),frameElement:source,focus:()=>focus.push('view')});
  Object.assign(source,{localName:'iframe',contentWindow:view,ownerDocument:parentDoc,getRootNode:()=>({host:panel}),focus:()=>focus.push('frame')});
  source.addEventListener('hass-more-info',event=>{assert.equal(event.detail.entityId,entity);events.push(entity);modal=bound;open=true;bound._entityId=entity;parent.location=new URL(url+'?more-info-entity-id='+entity);parent.history.state={dialog:true};});
  const C=vm.runInNewContext(src.slice(h,he)+'\nclass X{'+src.slice(s,e)+'}; X',{URL,Date:{now:()=>now},setTimeout,clearTimeout,document:doc});
  const zone=Object.assign(new C(),{ha,seq:1,isConnected:true,offline:false,dataset:{pilotAppShell:'true'},ownerDocument:{defaultView:view}});
  const click=async()=>{zone.openAppEntityDetails({anchor,entity,origin,status,current:()=>true,originalOnly:true,verify:async request=>{assert(request.isCurrent());verified.push(request.entity);return true;}});await flush();};
  const closedEvent=({cleared=true,foreign=false,tag='ha-more-info-dialog'}={})=>{if(cleared)bound._entityId=undefined;const evt=new CE('dialog-closed',{detail:{dialog:tag}});evt.composedPath=()=>[foreign?{}:bound];parent.dispatchEvent(evt);};
  const finishClose=()=>{open=false;bound._entityId=undefined;parent.location=new URL(url);parent.history.state=null;parent.dispatchEvent(new Event('popstate'));};
  return {doc,setTimeout,clearTimeout,zone,root,conn,parent,view,bound,origin,events,verified,focus,timers,advance,click,closedEvent,finishClose,replaceModal:()=>{modal={};},opened:()=>open};
 }
 test(file+' exact bound close notification precedes adaptive close; one fresh deliberate Original after settlement',async()=>{
  const f=fixture();await f.click();const old=f.zone.appEntityDialog;assert(old.originalOnlyOpened);assert.deepEqual(f.events,[entity]);
  f.closedEvent();assert(f.opened());await f.click();assert.equal(f.zone.appEntityDialog,old);assert.deepEqual(f.verified,[entity]);
  f.closedEvent();f.advance(180);assert.equal(f.zone.appEntityDialog,old);assert.deepEqual(f.focus,[]);f.finishClose();f.advance(80);
  assert.equal(f.zone.appEntityDialog,null);assert.deepEqual(f.focus,['view','frame','opener']);assert.equal(f.timers.size,0);
  await f.click();assert.notEqual(f.zone.appEntityDialog,old);assert(f.zone.appEntityDialog.originalOnlyOpened);assert.deepEqual(f.events,[entity,entity]);assert.deepEqual(f.verified,[entity,entity]);
  old.hostCleanup();assert(f.zone.appEntityDialog.originalOnlyOpened);f.zone.closeAppEntityDetails();assert.equal(f.timers.size,0);
 });
 test(file+' exact close transition rejects foreign event, new entity and stale route/actor/socket; no duplicate or focus',async()=>{
  for(const scenario of ['foreign-event','not-cleared','foreign-entity','same-entity-reopened','new-modal','route','actor','socket','other-request','gesture','timeout']){
   const f=fixture();await f.click();const old=f.zone.appEntityDialog;assert(old.originalOnlyOpened);
   if(scenario==='foreign-event'||scenario==='not-cleared'){
    f.closedEvent({foreign:scenario==='foreign-event',cleared:scenario!=='not-cleared'});f.advance(160);assert.equal(f.zone.appEntityDialog,old);
   }else{
    f.closedEvent();
    if(scenario==='foreign-entity')f.bound._entityId='light.other';
    else if(scenario==='same-entity-reopened')f.bound._entityId=entity;
    else if(scenario==='new-modal')f.replaceModal();
    else if(scenario==='route')f.parent.location=new URL(url+'?foreign=1');
    else if(scenario==='actor')f.root.hass.user={...f.root.hass.user,id:'different'};
    else if(scenario==='socket')f.conn.socket={};
    else if(scenario==='other-request')f.parent.dispatchEvent(new Event('hass-more-info'));
    else if(scenario==='gesture')f.view.dispatchEvent(new Event('pointerdown'));
    f.advance(scenario==='timeout'?5100:160);assert.equal(f.zone.appEntityDialog,null,scenario);assert.equal(f.timers.size,0);
   }
   assert.deepEqual(f.events,[entity],scenario);assert.deepEqual(f.focus,[],scenario);
   f.zone.closeAppEntityDetails();assert.equal(f.timers.size,0);
  }
 });
 // HA closes while the state change from its own direct control is still
 // being inspected. Exercise the shipped close, refresh and redraw logic.
 async function returnedCard(scenario,kind='light',native=false){
  const entity=kind+'.fixture',other=kind+'.neighbor',name='Tisch',calls=[],focused=[];
  const f=fixture(entity),{doc}=f,{ha}=f.zone;
  f.conn.socket.readyState=1;
  const win=native?f.view:f.parent,hostDoc=native?doc:f.parent.document,route=native?'https://fixture.invalid/pilotsuite-zone':url;
  if(native){
   Object.assign(win,{document:doc,location:new URL(route),history:{state:null}});
   doc.querySelector=q=>q==='home-assistant'?f.root:null;
  }else{
   // Owning App and the physical HA parent can have distinct connections.
   Object.assign(f.view.frameElement,{isConnected:true,contentDocument:doc});
   f.root.hass.connection={connected:true,socket:{readyState:1}};
   f.root.hass.user={...ha.user};
  }
  const hostConnection=f.root.hass.connection,hostSocket=hostConnection.socket;
  let current=true,active=null,reply,redrawFocus,obscured=false;
  class Node extends EventTarget{
   constructor(tag){super();Object.assign(this,{tag,ownerDocument:doc,isConnected:!!tag,children:[],dataset:{},attrs:{},style:{}});}
   attachShadow(){this.shadowRoot=new Node('root');this.shadowRoot.host=this;}
   append(...nodes){for(const n of nodes){n.parentNode=this;this.children.push(n);}}
   prepend(n){this.children.unshift(n);}
   before(n){const a=this.parentNode.children;a.splice(a.indexOf(this),0,n);}
   after(){}
   closest(q){for(let n=this;n;n=n.parentNode)if(q==='.'+n.className)return n;return null;}
   replaceChildren(){for(const n of this.children){n.isConnected=false;if(active===n){active=null;redrawFocus?.focus();}}this.children=[];}
   setAttribute(k,v){this.attrs[k]=String(v);}
   getAttribute(k){return this.attrs[k]??null;}
   querySelectorAll(q){return this.children.filter(n=>q.split(',').some(s=>s==='.'+n.className||s===n.tag||s==='[data-device-command]'&&n.dataset.deviceCommand));}
   querySelector(q){return this.querySelectorAll(q)[0]??null;}
   get activeElement(){return active?.parentNode===this?active:null;}
   focus(){if(this.isConnected&&!this.disabled){active=this;focused.push(this);}}
   checkVisibility(){if(scenario==='visibility-error'&&obscured)throw Error('visibility');return !this.hidden&&!obscured;}
  }
  const Panel=vm.runInNewContext(src+'\n;PilotSuiteAction',{document:doc,window:f.view,URL,CustomEvent,HTMLElement:Node,customElements:{get:()=>true},setTimeout:f.setTimeout,clearTimeout:f.clearTimeout});
  Object.assign(doc,{defaultView:f.view,visibilityState:'visible',hasFocus:()=>true,createElement:tag=>tag==='ps-zone-action'?new Panel():new Node(tag)});
  doc.body={};Object.defineProperty(doc,'activeElement',{get:()=>active?.parentNode?.host??doc.body});
  const zone=native?Object.assign(new Panel(),{ha,isConnected:true,offline:false,
   parentNode:{localName:'ha-panel-custom',ownerDocument:doc,isConnected:true,parentNode:f.root}}):f.zone;
  Object.assign(ha.panelContract,{mode:'native',borrowedOriginalOnly:false});
  if(!native&&scenario==='facade')delete ha.connection.socket;
  ha.verifyZoneDetails=async req=>{f.verified.push(req.entity);return req.isCurrent()&&req.anchor===anchor&&req.entity===entity;};
  const details=card=>card.shadowRoot.querySelector('.ps-device-original-detail');
  Object.assign(zone,{workspace:true,anchor,ownerDocument:doc,shadowRoot:new Node('root')});zone.shadowRoot.host=zone;
  const {body}=Panel.prototype.workspaceSection.call(zone,kind==='light'?'Licht':'Schalter und Steckdosen',scenario==='outside'?'brain':kind,{grid:true});
  const [neighbor,card]=[other,entity].map(id=>{
   ha.states[id]={entity_id:id,state:'off',last_updated:'first',attributes:{}};
   const c=Panel.prototype.createWorkspaceDeviceControl.call(zone,anchor,{entity:id,name},()=>current,{guardParent:scenario==='retired',openDetails:true});
   body.append(c);c.isConnected=true;c.scope={anchor,entity:id};
   c.call=async(op,scope)=>{calls.push([op,scope.entity]);if(reply)await reply.promise;return {entity:reply&&scenario==='mismatch'?other:id,name,value:ha.states[id].state,actions:[]};};
   return c;
  });
  await neighbor.read();await card.read();calls.length=0;
  const first=details(neighbor),old=details(card);
  assert(first!==old&&neighbor.embedded.name===card.embedded.name);
  if(native)old.addEventListener('hass-more-info',event=>{
   f.events.push(event.detail.entityId);win.location=new URL(route+'?more-info-entity-id='+entity);win.history.state={dialog:true};
  });
  old.focus();old.onclick();await flush();if(!native)assert(f.opened());active=null;
  reply=Promise.withResolvers();ha.states[entity]={...ha.states[entity],state:'on',last_updated:'after'};
  if(scenario==='no-witness')Object.defineProperty(ha,'entities',{get(){throw Error('missing registry');}});
  if(scenario==='host-bad-start')hostSocket.readyState=3;
  card.syncDeviceTile();f.advance(180);
  if(scenario==='host-bad-start')hostSocket.readyState=1;
  const pending=details(card);assert(!old.isConnected&&pending.isConnected);
  if(native){
   // Supply only the already returned focus. No synthetic stock acceptance.
   win.location=new URL(route);win.history.state=null;pending.focus();
  }else{
   f.closedEvent();f.finishClose();f.advance(120);assert.equal(zone.appEntityDialog,null);
  }
  assert(active===pending,'stock close restores the exact temporary opener');
  if(scenario==='host-actor')f.root.hass.user={...ha.user,id:'other'};
  if(scenario==='host-user')f.root.hass.user={...ha.user};
  if(scenario==='host-role')f.root.hass.user={...ha.user,is_admin:false};
  if(scenario==='host-connection')f.root.hass.connection={...hostConnection};
  if(scenario==='host-socket')hostConnection.socket={readyState:1};
  if(scenario==='host-closed')hostSocket.readyState=3;
  if(scenario==='host-url')win.location=new URL(route+'?other=1');
  if(scenario==='host-root'){const otherRoot={...f.root};hostDoc.querySelector=()=>otherRoot;}
  if(scenario==='host-document')win.document={...hostDoc};
  if(scenario==='host-hidden')hostDoc.hidden=true;
  if(scenario==='host-dialog')win.history.state={dialog:true};
  if(scenario==='host-missing-state')f.root.hass.states={};
  if(scenario==='host-throws'){
   const denied=()=>{throw Error('host retired');};
   if(native)Object.defineProperty(f.root.hass,'connection',{get:denied});else hostDoc.querySelector=denied;
  }
  if(scenario==='host-redraw')redrawFocus={focus(){hostSocket.readyState=3;}};
  if(scenario==='host-frame')f.view.frameElement.contentDocument={};
  if(scenario==='host-unmounted')zone.parentNode={};
  if(scenario==='host-reparent')zone.parentNode={...zone.parentNode};
  if(scenario==='host-retired')zone.nativeWorkspaceRetired=true;
  if(scenario==='host-local-closed')f.conn.socket.readyState=3;
  if(scenario==='neighbor')first.focus();
  if(scenario==='during-redraw')redrawFocus=first;
  if(scenario==='obscured'||scenario==='visibility-error')obscured=true;
  if(scenario==='borrowed')ha.panelContract.borrowedOriginalOnly=true;
  if(scenario==='legacy')ha.panelContract.legacy=true;
  if(scenario==='connection')ha.connection={...ha.connection};
  if(scenario==='closed')ha.connection.connected=false;
  if(scenario==='hidden')doc.hidden=true;
  if(scenario==='unfocused')doc.hasFocus=()=>false;
  if(scenario==='disabled')pending.disabled=true;
  if(scenario==='detached')card.isConnected=false;
  if(scenario==='zone')zone.anchor='binary_sensor.other';
  if(scenario==='panel')zone.ha={...ha,user:{id:'other'}};
  if(scenario==='mode')ha.panelContract.mode='pending';
  if(scenario==='card')card.embedded.anchor='binary_sensor.other';
  if(scenario==='view')zone.nativeView='brain';
  if(scenario==='generation')zone.seq++;
  if(scenario==='room')zone.room='other';
  if(scenario==='registry')ha.entities={};
  if(scenario==='state-id')ha.states[entity].entity_id=other;
  if(scenario==='actor')ha.user.id='other';
  if(scenario==='role')ha.user.is_admin=false;
  if(scenario==='retired')current=false;
  if(scenario==='socket')ha.connection.socket={};
  if(scenario==='unavailable')ha.states[entity].state='unavailable';
  focused.length=0;reply.resolve();await flush();
  assert.deepEqual(f.events,[entity]);assert.deepEqual(f.verified,native?[]:[entity]);assert.deepEqual(calls,[['inspect',entity]]);
  if(scenario==='return'||scenario==='facade'){
   assert.equal(card.shadowRoot.querySelector('.device-state').textContent,'Ein');
   assert(active===details(card)&&active?.isConnected,'the same card must retain Original focus after readback');
   assert.equal(focused.length,1);
  }else if(scenario==='during-redraw'){
   assert(active===first&&focused.length===1,scenario);
  }else{
   assert.equal(focused.length,0,scenario);
   if(scenario==='no-witness'||scenario==='visibility-error'||scenario.startsWith('host-'))assert.equal(card.shadowRoot.querySelector('.device-state').textContent,'Ein');
   if(scenario==='neighbor')assert(active===first);
  }
 }
 for(const kind of ['light','switch'])test(file+' same-name '+kind+' Original return survives a late ordinary inspection',()=>returnedCard('return',kind));
 test(file+' App facade without exposed socket retains the verified physical stock return',()=>returnedCard('facade'));
 for(const native of [false,true]){
  const surface=native?'Native':'App';
  if(native){
   test(file+' Native same-name Original keeps a current returned opener',()=>returnedCard('return','switch',true));
   test(file+' Native rejects a different connected custom panel under the same HA root',()=>returnedCard('host-reparent','light',true));
   test(file+' Native preserves moved focus and changed zone',async()=>{
    for(const mode of ['neighbor','during-redraw','zone','room','view','generation','actor','retired'])await returnedCard(mode,'light',true);
   });
  }
  for(const change of ['actor','connection','closed','url','root','socket','user','role','bad-start',
    'document','hidden','dialog','missing-state','throws','redraw',...(native?['unmounted','retired']:['frame','local-closed'])])
   test(file+' '+surface+' rejects late Original focus on host-'+change,()=>returnedCard('host-'+change,'light',native));
 }
 test(file+' late inspection cannot take focus from a namesake or revive a stale return',async()=>{
  for(const mode of ['neighbor','during-redraw','no-witness','visibility-error','borrowed','legacy','connection','closed',
   'hidden','unfocused','disabled','detached','zone','registry','actor','role','retired','socket','unavailable',
   'mismatch','state-id','obscured','outside','card','view','generation','room','panel','mode'])await returnedCard(mode);
 });
}
