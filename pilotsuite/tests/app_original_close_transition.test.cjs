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
 function fixture(){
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
  return {zone,root,conn,parent,view,bound,origin,events,verified,focus,timers,advance,click,closedEvent,finishClose,replaceModal:()=>{modal={};},opened:()=>open};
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
}
