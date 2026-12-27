'use strict';
// Actual Native selected light/switch renderer and shared ordinary adapter;
// synthetic DOM/transport only. No HA or browser runtime claims.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const files=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'];
const anchor='binary_sensor.local',primary='light.primary',secondary='switch.second',single='switch.single',device='1'.repeat(32);
const rows=[primary,secondary,single].map(entity=>({entity,name:entity})),data={zone:'Fixture',members:rows,presence:'on'},scope={zone:'Fixture',members:rows,device_scope:{devices:[{id:device,entities:[primary,secondary]}],standalone:[single]}};
const call={action:'turn_on',revision:'at-read',reported:'at-read',name:'Fixture'};
function slice(raw,start,end){const a=raw.indexOf(start),b=raw.indexOf(end,a+start.length);assert(a>=0&&b>a,start);return raw.slice(a,b);}
class Node{
 constructor(tag){this.tag=tag;this.children=[];this.isConnected=true;this.dataset={};this.events={};this.open=false;this.hidden=false;}
 append(...nodes){for(const node of nodes){assert(!node.parent,'no reparent');node.parent=this;this.children.push(node);}}
 insertBefore(node,next){assert(!node.parent);const at=this.children.indexOf(next);assert(at>=0);node.parent=this;this.children.splice(at,0,node);}
 remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(row=>row!==this);this.parent=null;for(const child of [...this.children])child.remove();}
 setAttribute(){}addEventListener(key,fn){this.events[key]=fn;}focus(){}scrollIntoView(){}contains(node){return this===node||this.children.some(child=>child.contains(node));}
}
async function fixture(raw,{fallback=false}={}){
 const shell=slice(raw,'function psCompactDeviceLayout(','function psZoneGlyph()');
 const display=slice(raw,'function workspaceMemberPresentation(row,states){','// Read-only at-render caption');
 const create=slice(raw,'  createWorkspaceDeviceControl(anchor,row,current,','  // Identical local binding for Zone, Full and Mini;');
 const ordinary=slice(raw,'  async ordinary(d,returnFocus=false){','  async previewLightUndo(');
 const authority=slice(raw,'  workspaceHistoryAuthority(seq){','  brainOriginalAuthority(');
 const before=slice(raw,'      const nativeGroupRows=','      const overview=');
 const after=slice(raw,'      const groupedScope=nativeGroupProjection?','      const vacuums=');
 const registry=Object.fromEntries(rows.map(({entity})=>[entity,{entity_id:entity,device_id:entity===single?'2'.repeat(32):device,hidden:false,disabled:false}]));
 let hold=null;
 const calls=[],cards=new Map(),sections=new Map(),finders=[],connection={connected:true};
 const factory=new Function('Node','document','calls','getHold',`${display}\nclass Card extends Node{${ordinary}\n constructor(){super('ps-zone-action');this.seq=0;this.offline=false;}
 set hass(value){this.ha=value;this.scope={anchor:this.embedded.anchor,entity:this.embedded.entity};}
 ordinaryDevice(){return true;}deviceObservation(){return {current:true};}draw(){}
 async read(){calls.push('readback');}async call(op){calls.push(op);const wait=getHold();if(wait&&wait.op===op)return wait.promise;return {proof:'fixture',status:'submitted'};}}
 return {Card,panelMethods:{${create},${authority}}};`);
 const document={hidden:false,visibilityState:'visible',createElement(tag){if(tag==='ps-zone-action'){const card=new Card();return card;}return new Node(tag);}};
 const {Card,panelMethods}=factory(Node,document,calls,()=>hold);
 const panel={...panelMethods,seq:1,anchor,room:null,isConnected:true,nativeView:null,offline:false,dataset:{},historyScopeGeneration:0,ha:{user:{id:'actor',is_admin:true},entities:registry,connection,panelContract:{legacy:false},states:Object.fromEntries(rows.map(({entity})=>[entity,{entity_id:entity,state:'off',attributes:{}}]))},
   workspaceSection(){throw Error('unexpected section');},mountWorkspaceDeviceFinder(_section,caption,admitted,open,_shortcuts,options){
    // All primary rows are mounted, but the live compact secondary is closed.
    // The existing search may now be offered only for that admitted group.
    assert.equal(fallback,false);assert.equal(caption,'Licht');assert.deepEqual(admitted.map(row=>row.entity),[primary,secondary]);
    assert.equal(typeof open,'function');assert.equal(typeof options?.rowCurrent,'function');assert(admitted.every(row=>options.rowCurrent(row)));finders.push(options);
   }};
 const actualCreate=panel.createWorkspaceDeviceControl;panel.createWorkspaceDeviceControl=function(...args){const node=actualCreate.apply(this,args);if(node)cards.set(node.embedded.entity,node);return node;};
 const reportAuthority=panel.workspaceHistoryAuthority(1);let registryCurrent=true,invalidated=null,reads=0;
 const reportCurrent=()=>registryCurrent&&reportAuthority.current();
 const shared={onInvalidate(fn){assert.equal(invalidated,null);invalidated=fn;return()=>{invalidated=null;};},readDeviceScope(consumer,options){reads++;assert.equal(consumer,'zone-layout');options.onLayoutReceipt(()=>registryCurrent);return Promise.resolve(fallback?null:scope);}};
 const primarySection=(caption,kind)=>{const section=new Node('section'),body=new Node('body');section.append(body);sections.set(kind,body);return{section,body};};
 const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
 const render=new AsyncFunction('document','data','seq','anchor','scopeActor','scopeConnection','reportEntities','reportCurrent','reportAuthority','room','inRoom','primarySection','device','shared','shortcuts','controlRow','nativeGroupAdmin','nativeGroupLegacy','nativeGroupBorrowed','doc',
   shell+';let miniReadHidden=false,nativeGroupContinuationStop=null,nativeGroupContinuationKept=false;'+before+';let openedDevice=false;const shown=new Set();'+after+';return openedDevice;');
 await render.call(panel,document,data,1,anchor,'actor',connection,registry,reportCurrent,reportAuthority,null,()=>true,primarySection,null,shared,null,()=>{throw Error('unexpected row');},true,false,undefined,document);
 assert.equal(reads,1);assert.equal(finders.length,fallback?0:1);assert.equal(cards.has(secondary),!fallback?false:true);const card=cards.get(primary);assert(card);assert.equal(sections.get('light').children[0].dataset.psGroupedDevice,fallback?undefined:device);
 const loss=mode=>{
  if(mode==='actor')panel.ha.user.id='other';
  if(mode==='role')panel.ha.user.is_admin=false;
  if(mode==='socket')panel.ha.connection={connected:true};
  if(mode==='disconnect')connection.connected=false;
  if(mode==='hidden')document.hidden=true;
  if(mode==='legacy')panel.ha.panelContract.legacy=true;
  if(mode==='borrowed')panel.ha.panelContract.borrowedOriginalOnly=true;
  if(mode==='generation')panel.historyScopeGeneration++;
  if(mode==='lifecycle-aba'){invalidated('lifecycle');}
  if(mode==='registry'){registryCurrent=false;invalidated('registry');sections.get('light').children[0].syncDeviceGroup?.();}
 };
 return {panel,cards,card,calls,reads:()=>reads,sections,loss,restore(){panel.ha.user.id='actor';panel.ha.user.is_admin=true;panel.ha.connection=connection;connection.connected=true;document.hidden=false;panel.ha.panelContract.legacy=false;delete panel.ha.panelContract.borrowedOriginalOnly;panel.historyScopeGeneration=0;},
  hold(op){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});hold={op,promise};return {resolve:()=>{hold=null;resolve({proof:'fixture',status:'submitted'});},reject:()=>{hold=null;reject(Error('refused'));}};}};
}
const losses=['actor','role','socket','disconnect','hidden','legacy','borrowed','generation','lifecycle-aba'];
for(const file of files){
 const raw=fs.readFileSync(path.resolve(file),'utf8');
 test(file+' actual grouped primary and ordinary fallback refuse preview on retired exact owner, sticky after observed restoration',async()=>{
  for(const fallback of [false,true])for(const mode of losses){const f=await fixture(raw,{fallback});f.loss(mode);await f.card.ordinary(call);await f.cards.get(single).ordinary(call);assert.deepEqual(f.calls,[],`${mode} no stale preview from primary or independent ordinary card`);f.restore();await f.card.ordinary(call);await f.cards.get(single).ordinary(call);assert.deepEqual(f.calls,[],`${mode} no stale revival`);assert.equal(f.reads(),1);}
 });
 test(file+' held real ordinary adapter preview cannot submit confirm or reread after owner retirement',async()=>{
  for(const mode of losses){const f=await fixture(raw),held=f.hold('preview'),pending=f.card.ordinary(call);assert.deepEqual(f.calls,['preview']);f.loss(mode);held.resolve();await pending;assert.deepEqual(f.calls,['preview'],`${mode} no stale confirm`);assert.equal(f.reads(),1);}
 });
 test(file+' rejected or already-submitted held ordinary response does not read stale owner again',async()=>{
  const rejected=await fixture(raw),held=rejected.hold('preview'),pending=rejected.card.ordinary(call);assert.deepEqual(rejected.calls,['preview']);rejected.loss('role');held.reject();await pending;assert.deepEqual(rejected.calls,['preview']);
  const sent=await fixture(raw),confirm=sent.hold('confirm'),work=sent.card.ordinary(call);await Promise.resolve();assert.deepEqual(sent.calls,['preview','confirm']);sent.loss('hidden');confirm.resolve();await work;assert.deepEqual(sent.calls,['preview','confirm']);
 });
 test(file+' registry-only grouping retirement retains actual primary ordinary adapter and legitimate action while secondary retires',async()=>{
  const f=await fixture(raw);const group=f.sections.get('light').children[0],primaryNode=group.children[0],details=group.children[1];details.open=true;details.events.toggle();const secondaryCard=f.cards.get(secondary);assert(secondaryCard);
  f.loss('registry');assert.equal(group.children[0],primaryNode);assert.equal(secondaryCard.isConnected,false);assert.equal(group.children[2].hidden,false);assert.equal(group.children[3].hidden,false);
  await f.card.ordinary(call);assert.deepEqual(f.calls,['preview','confirm','readback']);assert.equal(f.reads(),1);
 });
}

function readFixture(raw,entity=primary){
 const inspect=slice(raw,'  async inspectOrdinary(scope,seq,receipt,prior){','  focusOrdinaryStatus('),read=slice(raw,'  async read(receipt,prior,preservedFeedback,returnFocus=false){','  failure(text)'),queue=slice(raw,'  queueDeviceRefresh(){','  // A collision caption is local rendering only.');
 const calls=[],draws=[],timers=[];let live=true,held=null;
 const fakeTimeout=(fn,delay)=>{timers.push({fn,delay});return timers.length;};
 const methods=new Function('setTimeout','clearTimeout','return ({'+inspect+','+read+','+queue+'})')(fakeTimeout,()=>{});
 const sample={name:'Local',zone:'Fixture',entity,value:'off',revision:'at-read',context:'older',actions:[]};
 const panel={...methods,scope:{anchor,entity},seq:0,isConnected:true,offline:false,ha:{panelContract:{legacy:false}},embedded:{inline:true,scopeCurrent:()=>live,name:'Local'},shadowRoot:{activeElement:null},
   ordinaryDevice:()=>entity.startsWith('light.'),deviceObservation:()=>({current:true}),mountDeviceTile(){},focusOrdinaryStatus(){},draw(name,text){draws.push([name,text]);return ()=>({dataset:{}});},failure(text){draws.push(['failure',text]);},
   async call(op){calls.push(op);if(held){const wait=held;held=null;return wait;}return sample;}};
 const receipt={status:'submitted',context:'new'},prior={name:'Local',action:'turn_on',revision:'at-read'};
 return {panel,calls,draws,timers,sample,receipt,prior,lose:()=>{live=false;},restore:()=>{live=true;},hold(){let resolve,reject;held=new Promise((yes,no)=>{resolve=yes;reject=no;});return {resolve,reject};}};
}
for(const file of files){
 const raw=fs.readFileSync(path.resolve(file),'utf8');
 test(file+' actual read never starts or publishes on retired parent; held first inspect cannot retry or render stale result',async()=>{
  const entry=readFixture(raw);entry.lose();await entry.panel.read();assert.deepEqual(entry.calls,[]);assert.deepEqual(entry.draws,[]);
  for(const entity of [primary,'fan.fixture'])for(const failure of [false,true]){
   const f=readFixture(raw,entity),held=f.hold(),pending=f.panel.read(f.receipt,f.prior);assert.deepEqual(f.calls,['inspect']);assert.equal(f.draws.length,1);
   f.lose();if(failure)held.reject(Error('refused'));else held.resolve(f.sample);for(let i=0,seen=0;i<8;i++){await new Promise(setImmediate);while(seen<f.timers.length)f.timers[seen++].fn();}await pending;
   assert.deepEqual(f.calls,['inspect']);assert.equal(f.draws.length,1,'no stale result or failure redraw');assert.equal(f.timers.length,0,'no stale retry timer');
  }
 });
 test(file+' held first actual inspect response cannot launch either stale retry after parent loss',async()=>{
  const f=readFixture(raw),held=f.hold(),work=f.panel.inspectOrdinary(f.panel.scope,0,f.receipt,f.prior);assert.deepEqual(f.calls,['inspect']);f.lose();held.resolve(f.sample);
  for(let i=0,seen=0;i<8;i++){await new Promise(setImmediate);while(seen<f.timers.length)f.timers[seen++].fn();}await work;
  assert.deepEqual(f.calls,['inspect']);assert.equal(f.timers.length,0);
 });
 test(file+' actual ordinary inspect existing bounded retry is live-only before/after sleep and after held second reply',async()=>{
  const f=readFixture(raw),pending=f.panel.inspectOrdinary(f.panel.scope,0,f.receipt,f.prior);await new Promise(setImmediate);assert.equal(f.timers[0]?.delay,220);
  f.lose();f.timers[0].fn();for(let i=0,seen=1;i<8;i++){await new Promise(setImmediate);while(seen<f.timers.length)f.timers[seen++].fn();}await pending;assert.deepEqual(f.calls,['inspect']);
  const g=readFixture(raw),work=g.panel.inspectOrdinary(g.panel.scope,0,g.receipt,g.prior);await new Promise(setImmediate);const second=g.hold();g.timers[0].fn();await new Promise(setImmediate);assert.deepEqual(g.calls,['inspect','inspect']);g.lose();second.resolve(g.sample);for(let i=0,seen=1;i<8;i++){await new Promise(setImmediate);while(seen<g.timers.length)g.timers[seen++].fn();}await work;assert.deepEqual(g.calls,['inspect','inspect']);assert.equal(g.timers.length,1,'no stale second delay');
  const valid=readFixture(raw),ok=valid.panel.inspectOrdinary(valid.panel.scope,0,valid.receipt,valid.prior);await new Promise(setImmediate);const matching=valid.hold();valid.timers[0].fn();await new Promise(setImmediate);matching.resolve({...valid.sample,context:'new',value:'on'});assert.equal((await ok).value,'on');assert.deepEqual(valid.calls,['inspect','inspect']);
 });
 test(file+' queued ordinary refresh starts only while existing parent guard remains current',()=>{
  const f=readFixture(raw);let reads=0;f.panel.read=()=>reads++;f.panel.deviceTile={dirty:true,current:true,feedback:''};f.lose();f.panel.queueDeviceRefresh();assert.equal(f.timers.length,0);
  const g=readFixture(raw);g.panel.read=()=>reads++;g.panel.deviceTile={dirty:true,current:true,feedback:''};g.panel.queueDeviceRefresh();assert.equal(g.timers.length,1);g.lose();g.timers[0].fn();assert.equal(reads,0);
  const valid=readFixture(raw);valid.panel.read=()=>reads++;valid.panel.deviceTile={dirty:true,current:true,feedback:''};valid.panel.queueDeviceRefresh();valid.timers[0].fn();assert.equal(reads,1);
 });
}
