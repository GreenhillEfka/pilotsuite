'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const repo=path.resolve(__dirname,'../..');
const files=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'];
const anchor='binary_sensor.fixture',a='light.primary',b='switch.secondary',c='switch.single',foreign='light.foreign';
const dev='1'.repeat(32),owner='2'.repeat(32),ridA='3'.repeat(32),ridB='4'.repeat(32);
const rows=[a,b,c].map(entity=>({entity,name:'Fixture'}));
const labels=rows.map(({entity})=>({entity,label_ids:['zone_fixture'],relation:'assignment'}));
const data={zone:'Fixture',visual_id:'registry:'+owner,members:rows,presence:'on',label_membership:{truncated:false,items:labels}};
const scope={...data,members:rows.slice(),sensors:{truncated:false,items:[]},device_scope:{devices:[{id:dev,entities:[a,b]}],standalone:[c],
 device_original_identities:{schema:'pilotsuite/device-original-identities/1',anchor,owner_registry_id:owner,items:[
  {entity:a,device_id:dev,registry_id:ridA,label_id:'zone_fixture'},{entity:b,device_id:dev,registry_id:ridB,label_id:'zone_fixture'}]}}};
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i,[a,b].join(' / '));return s.slice(i,j);};
const tick=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
for(const file of files){
 const raw=fs.readFileSync(path.resolve(repo,file),'utf8');
 function setup({app=true,deny=false}={}){
  const doc=new EventTarget();doc.hidden=false;doc.visibilityState='visible';
  const connection=new EventTarget();connection.connected=true;
  const timers=new Map();let now=0,timerId=0;
  const setTimeout=(fn,ms)=>{timers.set(++timerId,{fn,at:now+ms});return timerId;};
  const clearTimeout=id=>timers.delete(id);
  const elapse=ms=>{const end=now+ms;while(1){const next=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];if(!next||next[1].at>end)break;
    now=next[1].at;timers.delete(next[0]);next[1].fn();}now=end;};
  const make=new Function('document','setTimeout','clearTimeout','performance','return ({'+cut(raw,'  zoneBrainReadScope(anchor,seq){','  mountWorkspaceRuns(')+'}).zoneBrainReadScope')(doc,setTimeout,clearTimeout,{now:()=>now});
  let callback,watches=0,stops=0,live=true,primary=true,authority=true;
  const calls=[],watch=deferred(),ha={user:{id:'actor',is_admin:true},connection,panelContract:{mode:'native',legacy:false},
   watchNativeBrainScope(fn){watches++;callback=fn;return {ready:watch.promise,current:()=>live,stop(){stops++;live=false;}};}};
  const panel={seq:1,anchor,room:null,nativeView:null,isConnected:true,offline:false,dataset:app?{pilotAppShell:'true'}:{},ha,
   ownerDocument:doc,brainOriginalAuthority:()=>()=>authority,call(op,args){assert.equal(op,'workspace');
    assert.deepEqual(args,{anchor,include_device_scope:true,include_rule_parameters:true});const read=deferred();calls.push(read);return read.promise;}};
  const primaryCurrent=()=>primary;
  const shared=make.call(panel,anchor,1);watch.resolve(!deny);
  return {panel,doc,connection,ha,shared,calls,elapse,primaryCurrent,watches:()=>watches,stops:()=>stops,
   skipTimerDelivery:ms=>{now+=ms;},setPrimary:v=>primary=v,setLive:v=>live=v,setAuthority:v=>authority=v,registry:()=>callback?.()};
 }
 test(file+' direct compact observer joins exactly one already started consumer, no query or watch of its own',async()=>{
  const f=setup(),receipt=f.shared.observeAppLayout(f.primaryCurrent);assert(receipt);assert.equal(f.shared.observeAppLayout(f.primaryCurrent),null);
  await tick();assert.equal(f.calls.length,0);assert.equal(f.watches(),1);
  const consumers=['mini','camera','media'].map(c=>f.shared.readDeviceScope(c));await tick();assert.equal(f.calls.length,1);
  f.calls[0].resolve(scope);assert((await Promise.all(consumers)).every(x=>x===scope));
  const result=await receipt;assert.equal(result.scope,scope);assert.equal(result.current(),true);
  // A Mini-only reopen is a new existing read, not another group observer.
  const second=f.shared.readDeviceScope('mini',{retryRegistry:true});await tick();assert.equal(f.calls.length,2);
  f.calls[1].resolve(scope);await second;assert.equal(result.current(),true);
  f.registry();assert.equal(result.current(),false);assert.equal(f.shared.observeAppLayout(f.primaryCurrent),null);
  assert.equal(f.watches(),1);f.shared.dispose();
 });
 test(file+' timeout, no consumer, denied watch and expired response stay ordinary; no late promotion',async()=>{
  for(const kind of ['empty','late','denied','missing-primary','missing-watch','native','already-started']){
   const f=setup({deny:kind==='denied',app:kind!=='native'});let read;
   if(kind==='missing-primary')f.setPrimary(false);
   if(kind==='missing-watch'){await tick();f.registry();}
   if(kind==='already-started'){read=f.shared.readDeviceScope('mini');await tick();}
   const accepted=f.shared.observeAppLayout(f.primaryCurrent);
   if(['missing-primary','missing-watch','native','already-started'].includes(kind))assert.equal(accepted,null,kind);
   else assert(accepted,kind);
   if(kind==='late'||kind==='denied'){read=f.shared.readDeviceScope('mini');await tick();}
   f.elapse(1200);if(accepted)assert.equal(await accepted,null,kind);
   if(!read&&['empty','missing-primary'].includes(kind)){assert.equal(f.calls.length,0);read=f.shared.readDeviceScope('mini');await tick();}
   if(read){assert.equal(f.calls.length,1);f.calls[0].resolve(scope);await read;}
   assert.equal(f.shared.observeAppLayout(f.primaryCurrent),null,kind);
   assert.equal(f.watches(),kind==='native'?0:1);f.shared.dispose();
  }
 });
 test(file+' held result and observed retirement are sticky; existing consumers retain original outcomes',async()=>{
  for(const kind of ['primary','handle','authority','registry','visibility','connection','role','facade','route','legacy','borrowed','document']){
   const f=setup(),receipt=f.shared.observeAppLayout(f.primaryCurrent),read=f.shared.readDeviceScope('mini');
   // Catch consumer abort immediately (obsolete consumer remains existing behavior).
   const existing=read.catch(()=>null);await tick();assert.equal(f.calls.length,1);
   if(kind==='primary')f.setPrimary(false);
   if(kind==='handle')f.setLive(false);
   if(kind==='authority')f.setAuthority(false);
   if(kind==='registry')f.registry();
   if(kind==='visibility'){f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));f.doc.hidden=false;}
   if(kind==='connection'){f.connection.connected=false;f.connection.dispatchEvent(new Event('disconnected'));f.connection.connected=true;}
   if(kind==='role')f.ha.user.is_admin=false;
   if(kind==='facade')f.panel.ha={...f.ha};
   if(kind==='route')f.panel.nativeView='rules';
   if(kind==='legacy')f.ha.panelContract.legacy=true;
   if(kind==='borrowed')f.ha.panelContract.borrowedOriginalOnly=true;
   if(kind==='document')f.panel.ownerDocument={hidden:false};
   f.calls[0].resolve(scope);await existing;f.elapse(1200);assert.equal(await receipt,null,kind);
   assert.equal(f.shared.observeAppLayout(f.primaryCurrent),null,kind);f.shared.dispose();
  }
  // A completion arriving after the exact deadline but before the timer callback cannot win.
  const late=setup(),lateReceipt=late.shared.observeAppLayout(late.primaryCurrent),lateRead=late.shared.readDeviceScope('mini');await tick();
  late.skipTimerDelivery(1200);late.calls[0].resolve(scope);await lateRead;assert.equal(await lateReceipt,null);late.shared.dispose();
  const f=setup(),receipt=f.shared.observeAppLayout(f.primaryCurrent),read=f.shared.readDeviceScope('mini');await tick();f.calls[0].resolve(scope);await read;
  const result=await receipt;assert(result.current());f.setPrimary(false);assert(!result.current());f.setPrimary(true);assert(!result.current());f.shared.dispose();
 });
 test(file+' direct claims reuse exact real backend Original identity and strict ordinary membership; no registry fabrication',()=>{
  const fn=new Function(cut(raw,'function psCompactDeviceLayout(','function psZoneGlyph()')+'return {claims:psAppCompactDeviceClaims,layout:psCompactDeviceLayout}')();
  const panel={dataset:{pilotAppShell:'true'},ha:{user:{is_admin:true},panelContract:{mode:'native',legacy:false}}};
  Object.assign(panel,new Function('return ({'+cut(raw,'  workspaceShortcutInstance(','  captureWorkspaceShortcutPrimary(')+','+cut(raw,'  workspaceShortcutIdentity(','  mountWorkspaceDeviceFinder(')+','+cut(raw,'  brainDeviceOriginalIdentity(','  brainDeviceOriginalStateCurrent(')+'})')());
  let current=true,primary=true;
  const claims=(base=data,deep=scope,r=rows)=>fn.claims(base,deep,r,()=>current,row=>panel.workspaceShortcutIdentity(base,anchor,row,{scope:deep,current:()=>current,primaryCurrent:()=>primary}));
  const groups=claims();assert.equal(groups.length,1);assert.equal(groups[0].physicalName,undefined);
  const named=structuredClone(scope);named.device_scope.devices[0].name='  Shelly Modul  ';
  const namedClaims=claims(data,named);assert.equal(namedClaims.length,1);assert.equal(namedClaims[0].physicalName,'Shelly Modul');
  assert.equal(fn.layout(new Map(rows.map(row=>[row.entity,row])),namedClaims).primary.get(a).physicalName,'Shelly Modul');
  for(const invalid of ['', ' ', 'x'.repeat(129), 'a\u0000b', {}, 42]){
   named.device_scope.devices[0].name=invalid;const group=claims(data,named);assert.equal(group.length,1);assert.equal(group[0].physicalName,undefined);
  }
  Object.defineProperty(named.device_scope.devices[0],'name',{enumerable:true,get(){throw Error('must not invoke name accessor');}});
  assert.equal(claims(data,named)[0].physicalName,undefined);
  const compact=fn.layout(new Map(rows.map(row=>[row.entity,row])),groups);
  assert.deepEqual(compact.primary.get(a).entities,[a,b]);assert.deepEqual([...compact.secondary],[b]);assert(groups[0].current());
  current=false;assert(!groups[0].current());current=true;assert(!groups[0].current());primary=false;assert.deepEqual(claims(),[]);primary=true;
  const mutate=(field,transform)=>{const x=structuredClone(scope);transform(x);assert.deepEqual(claims(data,x),[],field);};
  mutate('zone mismatch',x=>x.zone='Elsewhere');
  mutate('visual mismatch',x=>x.visual_id='registry:'+ridA);
  mutate('instance asymmetry',x=>x.visual_instance_id='a'.repeat(64));
  mutate('shared',x=>x.label_membership.items[0].relation='shared');
  mutate('truncated membership',x=>x.label_membership.truncated=true);
  mutate('duplicate entity',x=>x.members.push(x.members[0]));
  mutate('duplicate device',x=>x.device_scope.devices.push(structuredClone(x.device_scope.devices[0])));
  mutate('foreign controlled group member',x=>x.device_scope.devices[0].entities.push(foreign));
  mutate('standalone conflict',x=>x.device_scope.standalone.push(a));
  mutate('wrong proof anchor',x=>x.device_scope.device_original_identities.anchor='binary_sensor.other');
  mutate('wrong proof device',x=>x.device_scope.device_original_identities.items[0].device_id=owner);
  mutate('wrong proof label',x=>x.device_scope.device_original_identities.items[0].label_id='different');
  mutate('duplicate proof entity',x=>x.device_scope.device_original_identities.items.push(x.device_scope.device_original_identities.items[0]));
  mutate('duplicate proof registry',x=>x.device_scope.device_original_identities.items[1].registry_id=ridA);
  mutate('missing proof',x=>delete x.device_scope.device_original_identities);
  assert.deepEqual(claims(data,scope,[rows[0],rows[0],rows[2]]),[]);
  assert.deepEqual(claims(data,scope,[rows[0],rows[2]]),[]);
  assert.deepEqual(claims({...data,label_membership:{truncated:true,items:labels}}),[]);
  const id='a'.repeat(64);assert.equal(claims({...data,visual_instance_id:id},{...scope,visual_instance_id:id}).length,1);
  assert.deepEqual(claims({...data,visual_instance_id:id},{...scope,visual_instance_id:'b'.repeat(64)}),[]);
 });
 test(file+' actual selected ordinary App placement reuses compact shell, deferred controls and flat fallback',async()=>{
  const helper=cut(raw,'function psCompactDeviceLayout(','function psZoneGlyph()'),start=raw.indexOf('  async showWorkspace({focus'),
   before=cut(raw.slice(start),'      const nativeGroupRows=','      const overview='),loop=cut(raw.slice(start),'      const groupedScope=nativeGroupProjection?','      const vacuums=');
  class N{
   constructor(tag){this.tag=tag;this.children=[];this.isConnected=true;this.dataset={};this.events={};this.open=false;this.hidden=false;}
   append(...rows){for(const row of rows){assert(!row.parent,'no reparent');row.parent=this;this.children.push(row);}}
   insertBefore(row,next){assert(!row.parent);const i=this.children.indexOf(next);assert(i>=0);row.parent=this;this.children.splice(i,0,row);}
   remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(row=>row!==this);this.parent=null;for(const c of [...this.children])c.remove();}
   setAttribute(){}addEventListener(k,fn){this.events[k]=fn;}focus(){this.focused=true;}scrollIntoView(){this.scrolled=true;}contains(node){return this===node||this.children.some(child=>child.contains(node));}
  }
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  const render=new AsyncFunction('document','data','seq','anchor','scopeActor','scopeConnection','reportEntities','reportCurrent','reportAuthority','room','inRoom','primarySection','device','shared','shortcuts','controlRow',
   'nativeGroupAdmin','nativeGroupLegacy','nativeGroupBorrowed','doc','shortcutPrimary','groupAppHa','groupAppMode',
   helper+';let miniReadHidden=false,nativeGroupContinuationStop=null,nativeGroupContinuationKept=false,syncAppCompactGroups=null;'+before+
   ';let openedDevice=false;const shown=new Set();'+loop+';return {openedDevice,compact}');
  for(const mode of ['current','timeout','bad-proof','missing-primary','held-role','held-legacy','held-hidden','held-registry','held-deadline','held-owner','held-mode','held-document','held-history','held-route','held-borrowed','held-surface','held-hidden-aba']){
   const doc={hidden:false,visibilityState:'visible',createElement:tag=>new N(tag)},conn={connected:true},mounted=[],sections=new Map();
   let live=true,primary=true,ordinary=true,observerCount=0,reads=0,invalidated=null,resolveLayout=null;
   const ha={user:{id:'actor',is_admin:true},connection:conn,panelContract:{mode:'native',legacy:false}};
   const panel={seq:1,anchor,room:null,nativeView:null,offline:false,isConnected:true,dataset:{pilotAppShell:'true'},ha,ownerDocument:doc,
    shadowRoot:{querySelectorAll(){return [...sections.values()].flatMap(s=>s.body.children.filter(n=>n.dataset.psGroupedDevice));}},
    createWorkspaceDeviceControl(_anchor,row,guard,options){assert(guard());const node=new N('control');node.embedded={anchor,entity:row.entity};mounted.push({node,guard,options,entity:row.entity});return node;},
    workspaceSection(){throw Error('unexpected section');},mountWorkspaceDeviceFinder(_section,caption,admitted,open,_shortcuts,opts){assert.equal(mode,'current');assert.equal(caption,'Licht');assert.deepEqual(admitted.map(row=>row.entity),[a,b]);assert(admitted.every(row=>opts.rowCurrent(row)));assert.equal(opts.rowAlias(admitted[0]),'Shelly Modul');assert.equal(opts.rowAlias(admitted[1]),null);panel.currentAlias=()=>opts.rowAlias(admitted[0]);}};
   Object.assign(panel,new Function('return ({'+cut(raw,'  workspaceShortcutInstance(','  captureWorkspaceShortcutPrimary(')+','+cut(raw,'  workspaceShortcutIdentity(','  mountWorkspaceDeviceFinder(')+','+cut(raw,'  brainDeviceOriginalIdentity(','  brainDeviceOriginalStateCurrent(')+'})')());
   const namedScope={...scope,device_scope:{...scope.device_scope,devices:[{...scope.device_scope.devices[0],name:'Shelly Modul'}]}};
   const claimScope=mode==='bad-proof'?{...namedScope,visual_id:'registry:'+ridA}:namedScope;
   const shared={observeAppLayout(isCurrent){observerCount++;assert(isCurrent());return mode.startsWith('held-')?new Promise(resolve=>{resolveLayout=resolve;}):Promise.resolve(mode==='timeout'?null:{scope:claimScope,current:()=>live&&isCurrent()});},
    readDeviceScope(){reads++;throw Error('App grouping must not fetch');},onInvalidate(fn){invalidated=fn;return()=>{invalidated=null;};}};
   const primarySection=(_caption,kind)=>{const section=new N('section'),body=new N('body');section.append(body);sections.set(kind,{section,body});return {section,body};};
   if(mode==='missing-primary')primary=false;
   const pending=render.call(panel,doc,data,1,anchor,'actor',conn,undefined,()=>ordinary,{current:()=>ordinary},null,()=>true,primarySection,null,shared,null,
    ()=>{throw Error('unexpected row');},true,false,undefined,doc,()=>primary,ha,'native');
   if(mode.startsWith('held-')){
    assert(resolveLayout&&invalidated);assert.equal(mounted.length,0);
    if(mode==='held-role'){panel.ha={...ha,user:{...ha.user,is_admin:false}};primary=false;ordinary=false;invalidated('lifecycle');}
    if(mode==='held-legacy'){panel.ha={...ha,panelContract:{...ha.panelContract,legacy:true}};primary=false;ordinary=false;invalidated('lifecycle');}
    if(mode==='held-hidden'){doc.hidden=true;doc.visibilityState='hidden';primary=false;invalidated('lifecycle');}
    if(mode==='held-hidden-aba'){doc.hidden=true;invalidated('lifecycle');doc.hidden=false;}
    if(mode==='held-registry'){invalidated('registry');primary=false;}
    if(mode==='held-owner')panel.ha={...ha};
    if(mode==='held-mode')ha.panelContract.mode='legacy';
    if(mode==='held-document')panel.ownerDocument={hidden:false};
    if(mode==='held-history')ordinary=false;
    if(mode==='held-route')panel.nativeView='rules';
    if(mode==='held-borrowed')ha.panelContract.borrowedOriginalOnly=true;
    if(mode==='held-surface')delete panel.dataset.pilotAppShell;
    resolveLayout(null);
   }
   const result=await pending;
   assert.equal(reads,0);assert.equal(observerCount,mode==='missing-primary'?0:1);
   if(mode.startsWith('held-')&&!['held-registry','held-deadline'].includes(mode)){
    assert.equal(result,undefined,mode);assert.equal(mounted.length,0,mode);assert.equal(sections.size,0,mode);continue;
   }
   if(mode==='current'){
    assert.deepEqual(mounted.map(x=>x.entity),[a,c]);const group=sections.get('light').body.children[0];assert.equal(group.dataset.psGroupedDevice,dev);assert.equal(group.children[1].children[0].textContent,'Shelly Modul · Weitere Entitäten (1)');
    assert(mounted[0].options.guardParent);assert.equal(mounted[1].options.guardParent,undefined);
    group.children[1].open=true;group.children[1].events.toggle();assert.deepEqual(mounted.map(x=>x.entity),[a,c,b]);assert(mounted[2].guard());assert(mounted[2].options.guardParent);
    const oldSecondary=mounted[2];live=false;invalidated('registry');assert(!oldSecondary.node.isConnected);assert(!oldSecondary.guard());assert(mounted[0].guard());assert.equal(panel.currentAlias(),null);assert.equal(group.children[1].children[0].textContent,'Weitere Entitäten (1)');
    live=true;group.children[1].open=true;group.children[1].events.toggle();assert.equal(mounted.length,3,'no revival');assert.equal(result.compact.primary.size,1);
   }else{
    assert.deepEqual(mounted.map(x=>x.entity),[a,b,c]);assert(mounted.every(x=>x.options.guardParent===undefined));assert.equal(result.compact.primary.size,0);
    assert([...sections.values()].every(s=>s.body.children.every(n=>!n.dataset.psGroupedDevice)));
   }
  }
 });
}
