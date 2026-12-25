'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['App','../pilotsuite/web/app-panel/zone-v27.js']])test(surface+' actual ordinary saved scene dry witness lifecycle',async()=>{
 let Panel;
 const doc={hidden:false,visibilityState:'visible',createElement:t=>new N(t),addEventListener(){},removeEventListener(){}};
 class N{
  constructor(tag){this.localName=tag;this.children=[];this.isConnected=true;this.dataset={};this.attrs={};this.listeners={};this.textContent='';this.ownerDocument=doc;this.open=false;}
  attachShadow(){this.shadowRoot=new N('shadow');this.shadowRoot.querySelectorAll=()=>[];}
  append(...x){for(const item of x)if(typeof item==='object')item.parentNode=this;this.children.push(...x);}
  prepend(...x){this.children.unshift(...x);}
  replaceChildren(...x){this.children=x;this.textContent='';}
  setAttribute(k,v){this.attrs[k]=String(v);}
  getAttribute(k){return this.attrs[k]??null;}
  addEventListener(k,v){this.listeners[k]=v;}
  removeEventListener(){}
  remove(){}
  focus(){}
  scrollIntoView(){}
 }
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,file),'utf8'),{HTMLElement:N,document:doc,window:{},customElements:{get(){},define(_,element){Panel=element;}},MutationObserver:class{observe(){}disconnect(){}}});
 const p=new Panel(),anchor='binary_sensor.demo',row={entity:'scene.demo',name:'Fixture',revision:'a'.repeat(64),targets:1};
 if(surface==='App')p.dataset.pilotAppShell='true';
 p.anchor=anchor;p.seq=1;p.ha={user:{id:'fixture',is_admin:true},connection:{connected:true,addEventListener(){},removeEventListener(){}},states:{},...(surface==='App'?{panelContract:{legacy:false,mode:'native'}}:{})};
 let allowed=true,hold=false,pending,reads=[];
 const result={entity:row.entity,revision:row.revision,rows:[{entity:'light.demo',name:'Fixture light',status:'changed',current:{state:'off'},target:{state:'on'}}]};
 p.call=async(op,scope)=>{assert.equal(op,'scene_difference');assert.equal(scope.anchor,anchor);assert.equal(scope.entity,row.entity);assert.equal(scope.revision,row.revision);reads.push(scope);return hold?new Promise(r=>pending=r):result;};
 p.mountSceneOverlapReview=()=>null;
 const mount=(witness=()=>allowed)=>p.mountScene(anchor,row,p.seq,p.shadowRoot,{ordinaryDryCurrent:surface==='App'?witness:undefined});
 const details=card=>card.children.find(n=>n.localName==='details');
 const open=diff=>{diff.open=true;return diff.listeners.toggle();};
 const close=diff=>{diff.open=false;return diff.listeners.toggle();};
 const first=details(mount());hold=true;const inFlight=open(first);assert(pending);allowed=false;first.syncDryComparison();pending(result);await inFlight;
 const issues=[];
 if(surface==='App'){
   if(first.open||first.children[1].children.length)issues.push('held old response survives registry invalidation');
   hold=false;const before=reads.length;await open(first);if(reads.length!==before)issues.push('retired card read again');
   allowed=true;hold=false;await close(first);await open(first);if(reads.length!==before)issues.push('restore alone revives old card');
   const fresh=details(mount());await open(fresh);if(reads.length!==before+1)issues.push('stale extra reads or fresh read unavailable');
   assert(fresh.children[1].children.length>0);
   allowed=false;fresh.syncDryComparison();if(fresh.open||fresh.children[1].children.length||fresh.children[2].children.length)issues.push('displayed comparison remains after registry event');
   // Production binder retains only the existing ACKed handle, independently
   // of the separate departure pool/candidate feature.
   let takes=0,taken=false,live=true,retire=null;
   const handle={active:()=>live,taken:()=>taken,take(callback){takes++;taken=true;retire=callback;return true;}};
   const binding=p.ordinarySavedSceneDryScope({scenes:[row]},()=>true,handle),guard=binding(row);
   assert.equal(takes,1);assert.equal(p.mountedDepartureScope,handle);assert.equal(guard(),true);
   assert.equal(binding({...row})(),false,'exact server roster object only');
   const again=p.ordinarySavedSceneDryScope({scenes:[row]},()=>true,handle);assert.equal(takes,1);assert.equal(again(row)(),true);
   assert.equal(p.ordinarySavedSceneDryScope({scenes:[row,row]},()=>true,handle)(row)(),false);
   assert.equal(p.ordinarySavedSceneDryScope({scenes:[{...row,targets:0}]},()=>true,handle)({...row,targets:0})(),false);
   assert.equal(p.ordinarySavedSceneDryScope({scenes:[row]},()=>true,null)(row)(),false);
   assert.equal(binding({...row,from_dashboard:true}),undefined);
   live=false;retire();assert.equal(guard(),false);assert.equal(p.mountedDepartureScope,null);
   const denied=details(mount(()=>false)),beforeDenied=reads.length;await open(denied);assert.equal(reads.length,beforeDenied);
   const typedCard=mount(()=>false),typed=details(typedCard);
   assert.equal(typedCard.psOpenDrySceneComparison(()=>true),'opened');
   await typed.listeners.toggle();assert.equal(reads.length,beforeDenied+1);assert(typed.open,'typed existing dry gate unaffected');
   await close(typed);
   p.ha.user.is_admin=false;assert.equal(p.ordinarySavedSceneDryScope({scenes:[row]},()=>true,null),undefined);
   const reader=details(p.mountScene(anchor,row,p.seq,p.shadowRoot));await open(reader);assert.equal(reads.length,beforeDenied+2);

 }else{
   assert(first.open&&first.children[1].children.length>0,'Native at-read path unchanged');
 }
 assert.deepEqual(issues,[]);
});

// Actual shared module capture/binding, synthetic lifecycle only (not real BFCache).
for(const [surface,file] of [['Native source module','../../custom_components/pilotsuite_single_action/zone.js'],['packaged App mirror','../pilotsuite/web/app-panel/zone-v27.js']])test(surface+' App selected-zone receipt retires on visible persisted pagehide',async()=>{
 let Panel;
 const win=new EventTarget(),doc=Object.assign(new EventTarget(),{hidden:false,visibilityState:'visible',defaultView:win});
 class Host{
  constructor(){this.dataset={};this.ownerDocument=doc;this.isConnected=true;}
  attachShadow(){this.shadowRoot=Object.assign(new EventTarget(),{querySelectorAll:()=>this.mounted??[]});}
 }
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,file),'utf8'),{HTMLElement:Host,document:doc,window:win,customElements:{get(){},define(_,element){Panel=element;}},setTimeout,clearTimeout});
 const errors=[];
 for(const phase of ['pending ACK','mounted']){
  const p=new Panel(),anchor='binary_sensor.demo',row={entity:'scene.demo',name:'Fixture',revision:'a'.repeat(64),targets:1};
  p.dataset.pilotAppShell='true';p.anchor=anchor;p.room=null;p.nativeView=null;p.seq=1;p.offline=false;
  let resolveReady,joins=0,stops=0,syncs=0,active=true;
  const connected=Object.assign(new EventTarget(),{connected:true});
  const ready=new Promise(resolve=>resolveReady=resolve);
  p.ha={user:{id:'fixture',is_admin:true},connection:connected,panelContract:{mode:'native',legacy:false},states:{
   [anchor]:{entity_id:anchor,state:'off',attributes:{device_class:'presence'}},
   [row.entity]:{entity_id:row.entity,state:'unknown',attributes:{}}},watchDepartureScope(){joins++;return {ready,current:()=>active,stop(){if(active){active=false;stops++;}}};}};
  const scope=p.captureAppWorkspaceStateScope(anchor,p.seq,{current:()=>true},'departure');assert(scope);assert.equal(joins,1);
  let guard;
  if(phase==='mounted'){
   resolveReady(true);assert.equal(await scope.ready,true);
   p.mounted=[{syncDryComparison(){syncs++;}}];guard=p.ordinarySavedSceneDryScope({scenes:[row]},()=>true,scope)(row);assert.equal(guard(),true);
  }
  const event=type=>Object.assign(new Event(type),{persisted:true});
  try{
   assert.equal(doc.hidden,false);assert.equal(doc.visibilityState,'visible');
   win.dispatchEvent(event('pagehide'));
   if(phase==='pending ACK')resolveReady(true);
   const ack=await scope.ready;
   win.dispatchEvent(event('pageshow'));
   const actual={ack:phase==='pending ACK'?ack:null,active:scope.active(),stops,joins,mounted:phase==='mounted'?p.mountedDepartureScope===scope:false,syncs:phase==='mounted'?syncs:null,guard:phase==='mounted'?guard():null};
   const expected={ack:phase==='pending ACK'?false:null,active:false,stops:1,joins:1,mounted:false,syncs:phase==='mounted'?1:null,guard:phase==='mounted'?false:null};
   if(JSON.stringify(actual)!==JSON.stringify(expected))errors.push({phase,actual,expected});
  }finally{scope.dispose();}
 }
 assert.deepEqual(errors,[]);
});
