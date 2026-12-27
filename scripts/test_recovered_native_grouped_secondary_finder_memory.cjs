'use strict';
// Actual group loop, compact shared shell and existing finder in a small
// memory DOM. No browser, HA call, grant or physical device.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const files=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'];
const anchor='binary_sensor.fixture',a='light.primary',b='switch.outlet',foreign='switch.foreign',hidden='switch.hidden',id='1'.repeat(32);
const rows=[{entity:a,name:'Leuchte A'},{entity:b,name:'Steckdose B'}],data={zone:'Fixture',members:rows,presence:'on'},scope={zone:'Fixture',members:[...rows,{entity:foreign,name:'Foreign Outlet'},{entity:hidden,name:'Hidden Outlet'}],device_scope:{devices:[{id,entities:[a,b,foreign,hidden]}],standalone:[]}};
function cut(raw,start,end,offset=0){const i=raw.indexOf(start,offset),j=raw.indexOf(end,i+start.length);assert(i>=offset&&j>i,start);return raw.slice(i,j);}
function memoryDOM(){
 let root;const make=tag=>new N(tag);
 class N{
  constructor(tag){this.tag=tag;this.children=[];this.isConnected=true;this.parent=null;this.dataset={};this.events={};this.attrs={};this.open=false;this.hidden=false;this.value='';this.textContent='';}
  append(...nodes){for(const node of nodes){assert(!node.parent,'no reparent');node.parent=this;node.isConnected=this.isConnected;this.children.push(node);}}
  insertBefore(node,next){assert(!node.parent,'no reparent');const i=this.children.indexOf(next);assert(i>=0);node.parent=this;node.isConnected=this.isConnected;this.children.splice(i,0,node);}
  remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(row=>row!==this);this.parent=null;for(const c of [...this.children])c.remove();}
  replaceChildren(...nodes){for(const c of [...this.children])c.remove();this.append(...nodes);}
  setAttribute(k,v){this.attrs[k]=String(v);}
  addEventListener(k,fn){this.events[k]=fn;}
  contains(n){return this===n||this.children.some(c=>c.contains(n));}
  get firstElementChild(){return this.children[0]??null;}
  querySelector(q){return all(this).find(n=>n!==this&&n.tag===q)??null;}
  getRootNode(){return root;}
  focus(){root.activeElement=this;this.focused=true;}
  scrollIntoView(){this.scrolled=true;}
  click(){this.onclick?.();}
 }
 const all=n=>[n,...n.children.flatMap(all)];
 root=make('shadow');root.activeElement=null;
 return {root,make,all,document:{hidden:false,visibilityState:'visible',createElement:make}};
}
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
for(const file of files){
 const raw=fs.readFileSync(path.resolve(file),'utf8'),helper=cut(raw,'function psCompactDeviceLayout(','function psZoneGlyph()'),start=raw.indexOf('  async showWorkspace({focus'),loop=cut(raw,'      const groupedScope=nativeGroupProjection?','      const vacuums=',start),
  finder=cut(raw,'  mountWorkspaceDeviceFinder(','  historyDescriptor(');
 const run=new AsyncFunction('document','data','nativeGroupRows','nativeGroupProjection','nativeGroupCurrent','seq','anchor','scopeActor','scopeConnection','reportEntities','reportCurrent','room','inRoom','primarySection','device','shared','shortcuts','controlRow','reportAuthority','nativeGroupAdmin','nativeGroupLegacy','nativeGroupBorrowed','miniReadHidden','doc','nativeGroupSessionLost','nativeGroupContinuationStop',helper+';let openedDevice=false;const shown=new Set();'+loop+';return openedDevice');
 async function fixture({target=null,grouped=true,failSecondary=false,pinned=false,deferred=false,deviceName=undefined,twin=false,pinnedPrimary=false}={}){
  const extras=deferred?Array.from({length:6},(_,i)=>({entity:'light.early'+i,name:'Andere '+i})):[],twins=twin?[{entity:'light.twin',name:'Leuchte C'},{entity:'switch.twin',name:'Steckdose D'}]:[],fixtureRows=[...extras,...rows,...twins],fixtureData={...data,members:fixtureRows},fixtureScope={...scope,members:[...extras,...scope.members,...twins],device_scope:{devices:[{...scope.device_scope.devices[0],name:deviceName},...(twin?[{id:'2'.repeat(32),name:deviceName,entities:twins.map(r=>r.entity)}]:[])],standalone:extras.map(row=>row.entity)}};
  const mem=memoryDOM(),connection={connected:true},mounted=[],sections=new Map(),registry=Object.fromEntries([a,b,foreign,hidden,...extras.map(row=>row.entity),...twins.map(row=>row.entity)].map(entity=>[entity,{entity_id:entity,device_id:entity.startsWith('light.early')?null:entity.endsWith('.twin')?'2'.repeat(32):id,hidden:entity===hidden,disabled:false}]));let live=true,reads=0,actions=0,retries=0,secondaryAttempts=0;
  const panel={seq:1,anchor,room:null,isConnected:true,nativeView:null,offline:false,ha:{user:{id:'actor',is_admin:true},entities:registry,connection,panelContract:{legacy:false}},shadowRoot:mem.root,
   workspaceSearchKey:new Function('return ({'+cut(raw,'  workspaceSearchKey(','  workspaceFavorites(')+'}).workspaceSearchKey')(),deviceObservation(){return{current:true,text:''};},workspaceShortcutIdentity(_data,_anchor,row){return pinned&&row.entity===b?{registry_id:'registry-secondary'}:pinnedPrimary&&row.entity===a?{registry_id:'registry-primary'}:null;},
   createWorkspaceDeviceControl(_anchor,row,guard,opts){assert(guard());assert.equal(opts.openDetails,true);if(row.entity===b){secondaryAttempts++;if(failSecondary)return null;}const node=mem.make('control');node.embedded={anchor,entity:row.entity};mounted.push({row,node,guard});return node;},
   workspaceSection(){throw Error('unexpected section');},showWorkspace(){retries++;},call(){reads++;throw Error('no new HA read');},ordinary(){actions++;throw Error('no direct action');}};
  panel.mountWorkspaceDeviceFinder=new Function('document',helper+'return ({'+finder+'}).mountWorkspaceDeviceFinder')(mem.document);
  const primarySection=(caption,kind)=>{const section=mem.make('section'),heading=mem.make('h2'),body=mem.make('body');heading.textContent=caption;section.append(heading,body);mem.root.append(section);sections.set(kind,{section,body});return {section,body};};
  const receipt={current:()=>true};const shortcuts={get:()=>pinned||pinnedPrimary?receipt:null,listen:()=>{}};
  const opened=await run.call(panel,mem.document,fixtureData,grouped?fixtureRows:[],grouped?Promise.resolve(fixtureScope):null,()=>live,1,anchor,'actor',connection,registry,()=>live,null,()=>true,primarySection,target,{},shortcuts,()=>{throw Error('unexpected other row');},{current:()=>true},true,false,undefined,false,mem.document,false,null);
  return {...mem,panel,mounted,registry,sections,opened,reads:()=>reads,actions:()=>actions,retries:()=>retries,secondaryAttempts:()=>secondaryAttempts,invalidate(){live=false;},restore(){live=true;}};
 }
 test(file+' physical device name is the current compact disclosure and one primary Finder alias',async()=>{
  for(const deferred of [false,true]){
   const f=await fixture({deviceName:'  Wändmodul <A>  ',deferred}),section=f.sections.get('light').section,body=f.sections.get('light').body,finder=f.all(section).find(n=>n.className==='zone-rule-search ps-device-finder'),input=f.all(finder).find(n=>n.tag==='input'),results=finder.children.at(-1);
   finder.open=true;input.value='Wandmodul';input.events.input();assert.equal(results.children.length,1,'alias maps to one primary, not its secondary');
   const choice=results.children[0].children[0];assert.equal(choice.children[0].textContent,'Wändmodul <A> · Leuchte A');
   if(deferred)assert(!f.mounted.some(item=>item.row.entity===a));
   let prevented=false;input.events.keydown({key:'Enter',preventDefault(){prevented=true;}});assert(prevented);
   const group=body.children.find(n=>n.dataset.psGroupedDevice===id),primary=group.children[0],details=group.children[1],summary=details.children[0];assert.equal(group.attrs['aria-label'],'Gerät: Wändmodul <A>');assert.equal(summary.textContent,'Wändmodul <A> · Weitere Entitäten (1)');
   assert.equal(f.root.activeElement,primary);assert.equal(details.open,false);assert.equal(f.secondaryAttempts(),0);assert.equal(results.children[0].children[0],choice,'current alias did not recreate result');
   choice.focus();f.registry[b].hidden=true;choice.click();assert.equal(results.children.length,0,'stale alias must not jump to the independently still valid primary');assert.equal(f.root.activeElement,input);assert.equal(group.attrs['aria-label'],'Gerät: Leuchte A');assert.equal(summary.textContent,'Weitere Entitäten (1)');
   f.registry[b].hidden=false;f.restore();input.events.input();assert.equal(results.children.length,0,'observed group loss cannot revive alias');
   input.value='Leuchte A';input.events.input();assert.equal(results.children.length,1,'ordinary independent primary remains findable');results.children[0].children[0].click();assert.equal(f.root.activeElement,primary);
   assert.equal(f.reads()+f.actions()+f.retries()+f.secondaryAttempts(),0);
  }
  for(const deviceName of [undefined,'','  ','x'.repeat(129),'Fake\u0000Name',{},42]){
   const f=await fixture({deviceName}),section=f.sections.get('light').section,group=f.sections.get('light').body.children[0],finder=f.all(section).find(n=>n.className==='zone-rule-search ps-device-finder'),input=f.all(finder).find(n=>n.tag==='input');
   assert.equal(group.attrs['aria-label'],'Gerät: Leuchte A');assert.equal(group.children[1].children[0].textContent,'Weitere Entitäten (1)');
   input.value='Fake';input.events.input();assert.equal(finder.children.at(-1).children.length,0);assert.equal(f.reads()+f.actions()+f.retries(),0);
  }
 });
 test(file+' projected entity-ID fallbacks never acquire a physical title or Finder alias',async()=>{
  for(const deviceName of [a,b,foreign,hidden]){
   const f=await fixture({deviceName}),section=f.sections.get('light').section,group=f.sections.get('light').body.children[0],finder=f.all(section).find(n=>n.className==='zone-rule-search ps-device-finder'),input=f.all(finder).find(n=>n.tag==='input'),results=finder.children.at(-1);
   assert.equal(group.attrs['aria-label'],'Gerät: Leuchte A');assert.equal(group.children[1].children[0].textContent,'Weitere Entitäten (1)');
   finder.open=true;input.value=deviceName;input.events.input();assert.equal(results.children.length,0,'fallback is not an alias');
   input.value='Leuchte A';input.events.input();assert.equal(results.children.length,1);results.children[0].children[0].click();assert.equal(f.root.activeElement,group.children[0]);
   assert.equal(f.reads()+f.actions()+f.retries()+f.secondaryAttempts(),0);
  }
 });
 test(file+' equal physical names keep two explicit primary choices and never auto-jump',async()=>{
  const f=await fixture({deviceName:'Twin Modul',twin:true}),section=f.sections.get('light').section,finder=f.all(section).find(n=>n.className==='zone-rule-search ps-device-finder'),input=f.all(finder).find(n=>n.tag==='input'),results=finder.children.at(-1);
  finder.open=true;input.value='Twin Modul';input.events.input();assert.deepEqual(results.children.map(n=>n.children[0].children[0].textContent),['Twin Modul · Leuchte A','Twin Modul · Leuchte C']);
  input.focus();let prevented=false;input.events.keydown({key:'Enter',preventDefault(){prevented=true;}});assert.equal(prevented,false);assert.equal(f.root.activeElement,input);
  results.children[1].children[0].click();assert.equal(f.root.activeElement,f.mounted.find(item=>item.row.entity==='light.twin').node);
  assert.equal(f.secondaryAttempts()+f.reads()+f.actions()+f.retries(),0);
 });
 test(file+' stale alias-only click or pin cannot mount or save an ordinary fallback under the old device name',async()=>{
  for(const pin of [false,true]){
   const f=await fixture({deviceName:'Device Alias',deferred:true,pinnedPrimary:pin}),section=f.sections.get('light').section,finder=f.all(section).find(n=>n.className==='zone-rule-search ps-device-finder'),input=f.all(finder).find(n=>n.tag==='input'),results=finder.children.at(-1);
   finder.open=true;input.value='Device Alias';input.events.input();assert.equal(results.children.length,1);const old=results.children[0].children[pin?1:0];assert(old);
   old.focus();f.registry[b].hidden=true;old.click();assert.equal(results.children.length,0);assert.equal(f.root.activeElement,input);assert.equal(f.mounted.length,6);
   assert.equal(finder.children[1].children[1].children.length,0);assert.equal(f.reads()+f.actions()+f.retries()+f.secondaryAttempts(),0);
   f.registry[b].hidden=false;f.restore();input.events.input();assert.equal(results.children.length,0);
   input.value='Leuchte A';input.events.input();assert.equal(results.children.length,1);results.children[0].children[0].click();assert(f.mounted.some(item=>item.row.entity===a),'ordinary fallback remains available');
  }
 });
 test(file+' failed shell and deferred registry-only fallback withdraw the physical alias without hiding ordinary cards',async()=>{
  for(const deferred of [false,true]){
   const f=await fixture({deviceName:'Device Alias',deferred,failSecondary:!deferred}),section=f.sections.get('light').section,finder=f.all(section).find(n=>n.className==='zone-rule-search ps-device-finder'),input=f.all(finder).find(n=>n.tag==='input'),results=finder.children.at(-1);
   finder.open=true;input.value='Device Alias';input.events.input();assert.equal(results.children.length,1);
   if(deferred){f.invalidate();section.children.find(n=>n.tag==='button').click();}
   else{const details=f.sections.get('light').body.children[0].children[1];details.open=true;details.events.toggle();}
   assert.equal(results.children.length,0);input.value='Leuchte A';input.events.input();assert.equal(results.children.length,1);assert.equal(f.reads()+f.actions()+f.retries(),0);
  }
 });
 test(file+' drained primary queue exposes one existing collapsed finder for exact admitted compact secondary; search/Enter reveals only same card',async()=>{
  const f=await fixture(),section=f.sections.get('light').section,body=f.sections.get('light').body,group=body.children[0],primary=group.children[0],more=section.children.find(n=>n.tag==='button');
  assert.equal(more.hidden,true,'all primary device rows mounted');assert.deepEqual(f.mounted.map(r=>r.row.entity),[a]);assert.equal(group.children[1].open,false);
  const finders=f.all(section).filter(n=>n.className==='zone-rule-search ps-device-finder');assert.equal(finders.length,1,'hidden admitted secondary needs the same existing finder even without deferred primaries');const finder=finders[0];
  assert.equal(finder.open,false);assert.equal(finder.children[0].textContent,'Gerät finden');assert.equal(section.children[1],finder);
  const input=f.all(finder).find(n=>n.tag==='input'),status=f.all(finder).find(n=>n.attrs.role==='status'),results=finder.children.at(-1),hint=f.all(finder).find(n=>n.className==='ps-device-finder-enter-hint');assert(input&&status&&results&&hint);
  finder.open=true;input.value='Outlet';input.events.input();assert.equal(status.textContent,'Kein passendes Gerät in dieser Gruppe.','foreign/hidden names are not admitted candidates');
  input.value='Steckdose';input.events.input();assert.equal(status.textContent,'1 Gerät gefunden.');assert.equal(results.children.length,1);assert.equal(hint.hidden,false);
  const choose=results.children[0].children[0];assert.equal(choose.children[0].textContent,'Steckdose B');assert.equal(choose.children[1].attrs['aria-hidden'],'true');
  input.focus();finder.syncShortcutScope();assert.equal(results.children[0].children[0],choose,'unchanged current eligibility does not recreate search results');assert.equal(f.root.activeElement,input);
  let prevented=false;input.events.keydown({key:'Enter',preventDefault(){prevented=true;}});assert(prevented);
  assert.deepEqual(f.mounted.map(r=>r.row.entity),[a,b]);assert.equal(group.children[0],primary);assert(group.children[1].open);assert(f.mounted[1].node.focused&&f.mounted[1].guard());assert(f.mounted[1].node.scrolled);
  choose.click();assert.deepEqual(f.mounted.map(r=>r.row.entity),[a,b],'same revealed card, no duplicate control');assert.equal(f.reads(),0);assert.equal(f.actions(),0);
  assert.match(raw,/\.ps-device-finder ul\{[^}]*minmax\(min\(100%,12rem\),1fr\)/,'same responsive finder layout, no second widget');
 });
 test(file+' current compact secondary retirement removes stale finder results; direct-opened then collapsed secondary stays discoverable',async()=>{
  const f=await fixture(),section=f.sections.get('light').section,group=f.sections.get('light').body.children[0],finder=f.all(section).find(n=>n.className==='zone-rule-search ps-device-finder');assert(finder);
  const input=f.all(finder).find(n=>n.tag==='input'),status=f.all(finder).find(n=>n.attrs.role==='status'),results=finder.children.at(-1);finder.open=true;input.value='Steckdose';input.events.input();const oldChoice=results.children[0].children[0];oldChoice.focus();
  f.registry[b].hidden=true;oldChoice.click();assert.deepEqual(f.mounted.map(r=>r.row.entity),[a],'old click cannot reveal retired secondary');
  assert.equal(results.children.length,0,'stale click immediately removes result without a synthetic sync');assert.equal(status.textContent,'Kein passendes Gerät in dieser Gruppe.');assert.equal(f.root.activeElement,input);group.syncDeviceGroup();assert.equal(group.children[2].attrs.role,'status');assert.equal(group.children[2].hidden,false);assert.equal(group.children[3].hidden,false);
  f.registry[b].hidden=false;f.restore();input.events.input();assert.equal(results.children.length,0,'observed group loss cannot revive on same registry ABA');assert.equal(f.reads(),0);assert.equal(f.actions(),0);
  const visible=await fixture({target:b});assert(visible.opened);
  const targetGroup=visible.sections.get('light').body.children[0],targetDetails=targetGroup.children[1],targetPrimary=targetGroup.children[0],priorSecondary=visible.mounted.find(r=>r.row.entity===b).node;
  assert(targetDetails.open);targetDetails.open=false;targetDetails.events.toggle();assert.equal(priorSecondary.isConnected,false);
  const targetFinders=visible.all(visible.root).filter(n=>n.className==='zone-rule-search ps-device-finder');assert.equal(targetFinders.length,1,'direct-opened then collapsed secondary remains discoverable in the one finder');
  const targetFinder=targetFinders[0];assert.equal(targetFinder.open,false);targetFinder.open=true;
  const targetInput=visible.all(targetFinder).find(n=>n.tag==='input');targetInput.value='Steckdose';targetInput.events.input();
  assert.equal(targetFinder.children.at(-1).children.length,1);targetFinder.children.at(-1).children[0].children[0].click();
  assert.equal(targetGroup.children[0],targetPrimary);assert(targetDetails.open);assert.equal(visible.secondaryAttempts(),2,'reveal reconstructs exactly one secondary after deliberate collapse');assert.equal(visible.reads(),0);assert.equal(visible.actions(),0);
  const flat=await fixture({grouped:false});assert.equal(flat.all(flat.root).filter(n=>n.className==='zone-rule-search ps-device-finder').length,0,'ordinary short group unchanged');
 });
 test(file+' failed secondary mount retires only that compact shell; the still-current outer claim cannot leave an inert finder result or retry on old search',async()=>{
  const f=await fixture({failSecondary:true}),section=f.sections.get('light').section,group=f.sections.get('light').body.children[0],finder=f.all(section).find(n=>n.className==='zone-rule-search ps-device-finder');assert(finder);
  const input=f.all(finder).find(n=>n.tag==='input'),status=f.all(finder).find(n=>n.attrs.role==='status'),results=finder.children.at(-1);
  finder.open=true;input.value='Steckdose';input.events.input();const oldChoice=results.children[0].children[0];oldChoice.focus();
  oldChoice.click();assert.equal(f.secondaryAttempts(),1);assert.deepEqual(f.mounted.map(r=>r.row.entity),[a]);assert.equal(group.children[2].hidden,false);assert.equal(group.children[3].hidden,false);
  // Registry identity remains current; only the exact existing shell has
  // retired from failed secondary creation. Its finder must respect that.
  assert.equal(f.registry[b].device_id,id);assert.equal(f.registry[b].hidden,false);
  assert.equal(results.children.length,0);assert.equal(status.textContent,'Kein passendes Gerät in dieser Gruppe.');assert.equal(f.root.activeElement,input);
  oldChoice.click();input.events.input();assert.equal(results.children.length,0);assert.equal(f.secondaryAttempts(),1,'no repeat failed secondary mount via old finder');
  assert.equal(f.retries(),0);assert.equal(f.actions(),0);assert.equal(f.reads(),0);
 });
 test(file+' manual disclosure failure immediately withdraws the open finder row without external update',async()=>{
  const f=await fixture({failSecondary:true}),section=f.sections.get('light').section,group=f.sections.get('light').body.children[0],finder=f.all(section).find(n=>n.className==='zone-rule-search ps-device-finder');
  const input=f.all(finder).find(n=>n.tag==='input'),status=f.all(finder).find(n=>n.attrs.role==='status'),results=finder.children.at(-1),details=group.children[1],summary=details.children[0];
  finder.open=true;input.value='Steckdose';input.events.input();const oldChoice=results.children[0].children[0];assert(oldChoice.isConnected);
  summary.focus();details.open=true;details.events.toggle();
  assert.equal(f.secondaryAttempts(),1);assert.deepEqual(f.mounted.map(r=>r.row.entity),[a]);assert.equal(results.children.length,0);assert.equal(status.textContent,'Kein passendes Gerät in dieser Gruppe.');assert.equal(f.root.activeElement,group.children[3],'neutral shell retry focus is not stolen by finder');
  oldChoice.click();assert.equal(f.secondaryAttempts(),1);assert.equal(f.reads(),0);assert.equal(f.actions(),0);
 });
 test(file+' stale or failed pinned jump removes the retired result once, preserving success card focus',async()=>{
  for(const [label,fail,stale] of [['success',false,false],['failed',true,false],['stale',false,true]]){
   const f=await fixture({pinned:true,failSecondary:fail}),section=f.sections.get('light').section,finder=f.all(section).find(n=>n.className==='zone-rule-search ps-device-finder');
   const input=f.all(finder).find(n=>n.tag==='input'),status=f.all(finder).find(n=>n.attrs.role==='status'),results=finder.children.at(-1),pinsBox=finder.children[1];
   finder.open=true;input.value='Steckdose';input.events.input();const pin=results.children[0].children[1];assert(pin,'same admitted receipt enables existing pin');pin.click();
   const jump=pinsBox.children[1].children[0].children[0];assert(jump);jump.focus();const choice=results.children[0].children[0];
   if(stale)f.registry[b].hidden=true;
   jump.click();
   if(fail||stale){assert.equal(results.children.length,0,label);assert.equal(status.textContent,'Kein passendes Gerät in dieser Gruppe.');assert.equal(f.root.activeElement,input,label);assert.equal(pinsBox.hidden,true);assert.equal(f.secondaryAttempts(),fail?1:0);}
   else{assert.equal(results.children[0].children[0],choice,'success unchanged, no redraw');assert.equal(f.root.activeElement,f.mounted[1].node);assert.equal(f.secondaryAttempts(),1);}
   assert.equal(f.reads(),0);assert.equal(f.actions(),0);
  }
 });
 test(file+' deferred grouped owner is discoverable before mount; exact secondary success or failure immediately updates same finder',async()=>{
  for(const failSecondary of [false,true]){
   const f=await fixture({deferred:true,failSecondary}),section=f.sections.get('light').section,body=f.sections.get('light').body,finder=f.all(section).find(n=>n.className==='zone-rule-search ps-device-finder'),more=section.children.find(n=>n.tag==='button');
   assert.equal(f.mounted.length,6);assert(!f.mounted.some(r=>r.row.entity===a||r.row.entity===b));assert.equal(more.hidden,false);
   const input=f.all(finder).find(n=>n.tag==='input'),status=f.all(finder).find(n=>n.attrs.role==='status'),results=finder.children.at(-1);
   finder.open=true;input.value='Steckdose';input.events.input();assert.equal(results.children.length,1,'queued owner admitted for existing dequeue');
   const oldChoice=results.children[0].children[0];oldChoice.focus();oldChoice.click();assert.equal(more.hidden,true);assert.equal(f.secondaryAttempts(),1);
   assert.equal(body.children.length,7);const group=body.children.at(-1);assert.equal(group.dataset.psGroupedDevice,id);
   if(failSecondary){assert.equal(group.children[2].hidden,false);assert.equal(results.children.length,0);assert.equal(f.root.activeElement,input);oldChoice.click();input.events.input();assert.equal(results.children.length,0,'fresh input cannot resurrect a retired grouped secondary');assert.equal(status.textContent,'Kein passendes Gerät in dieser Gruppe.');}
   else{assert.equal(results.children[0].children[0],oldChoice,'successful focus does not recreate current result');assert.equal(f.root.activeElement,f.mounted.at(-1).node);assert.equal(f.mounted.at(-1).row.entity,b);oldChoice.click();}
   assert.equal(f.secondaryAttempts(),1);assert.equal(f.all(section).filter(n=>n===finder).length,1);assert.equal(f.reads()+f.actions()+f.retries(),0);
  }
 });
 test(file+' More mounts grouped owner on the original finder; manual retirement removes its old secondary row without unrelated update',async()=>{
  const f=await fixture({deferred:true}),section=f.sections.get('light').section,body=f.sections.get('light').body,finder=f.all(section).find(n=>n.className==='zone-rule-search ps-device-finder'),more=section.children.find(n=>n.tag==='button');
  const input=f.all(finder).find(n=>n.tag==='input'),status=f.all(finder).find(n=>n.attrs.role==='status'),results=finder.children.at(-1);finder.open=true;input.value='Steckdose';input.events.input();const oldChoice=results.children[0].children[0];
  more.click();assert.equal(more.hidden,true);const group=body.children.at(-1);assert.equal(group.dataset.psGroupedDevice,id);assert.equal(results.children[0].children[0],oldChoice,'unchanged current result survives More');
  oldChoice.focus();f.registry[b].hidden=true;group.syncDeviceGroup();assert.equal(group.children[2].hidden,false);assert.equal(results.children.length,0);assert.equal(f.root.activeElement,input);assert.equal(status.textContent,'Kein passendes Gerät in dieser Gruppe.');oldChoice.click();input.events.input();assert.equal(results.children.length,0);assert.equal(f.secondaryAttempts(),0);assert.equal(f.reads()+f.actions()+f.retries(),0);
 });
 test(file+' registry-only retirement before deferred group mount keeps real independent fallback; missing fallback secondary is not a finder result',async()=>{
  for(const failSecondary of [false,true]){
   const f=await fixture({deferred:true,failSecondary}),section=f.sections.get('light').section,body=f.sections.get('light').body,finder=f.all(section).find(n=>n.className==='zone-rule-search ps-device-finder'),more=section.children.find(n=>n.tag==='button');
   const input=f.all(finder).find(n=>n.tag==='input'),status=f.all(finder).find(n=>n.attrs.role==='status'),results=finder.children.at(-1);finder.open=true;input.value='Steckdose';input.events.input();const oldChoice=results.children[0].children[0];
   f.invalidate();more.click();assert.equal(more.hidden,true);assert.equal(f.secondaryAttempts(),1);assert.equal(body.children.at(-1).dataset.psGroupedDevice,undefined,'ordinary independent fallback, not stale grouping');
   if(failSecondary){assert.equal(results.children.length,0);assert.equal(status.textContent,'Kein passendes Gerät in dieser Gruppe.');oldChoice.click();}
   else{assert.equal(results.children[0].children[0],oldChoice);oldChoice.click();assert.equal(f.mounted.at(-1).row.entity,b);assert(f.mounted.at(-1).guard());assert.equal(f.root.activeElement,f.mounted.at(-1).node);}
   assert.equal(f.secondaryAttempts(),1);assert.equal(f.reads()+f.actions()+f.retries(),0);
  }
  const ordinary=await fixture({deferred:true,grouped:false}),section=ordinary.sections.get('light').section,finder=ordinary.all(section).find(n=>n.className==='zone-rule-search ps-device-finder'),input=ordinary.all(finder).find(n=>n.tag==='input'),results=finder.children.at(-1);
  finder.open=true;input.value='Leuchte';input.events.input();assert.equal(results.children.length,1);results.children[0].children[0].click();assert.equal(ordinary.mounted.at(-1).row.entity,a);assert.equal(ordinary.reads()+ordinary.actions()+ordinary.retries(),0);
 });
}
