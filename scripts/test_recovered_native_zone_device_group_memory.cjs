'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const files=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'];
const anchor='binary_sensor.fixture',a='light.primary',b='switch.second',c='switch.single',foreign='light.foreign',id='1'.repeat(32),other='2'.repeat(32);
const rows=[a,b,c].map(entity=>({entity,name:'Same name'}));
const data={zone:'Fixture',members:rows,presence:'on'},scope={zone:'Fixture',members:[...rows,{entity:foreign,name:'Foreign'}],device_scope:{devices:[{id,name:'Physical',entities:[a,b,foreign]}],standalone:[c]}};
const makeRegistry=()=>Object.fromEntries([a,b,foreign,c].map(entity=>[entity,{entity_id:entity,device_id:entity===c?other:id,hidden:false,disabled:false}]));
for(const file of files){
 test(file+' native grouping exact same device/admitted membership, no invented fallback and sticky registry loss',()=>{
  const raw=fs.readFileSync(path.resolve(file),'utf8'),start=raw.indexOf('function psNativeCompactDeviceClaims('),end=raw.indexOf('function psZoneGlyph()',start);assert(start>=0&&end>start);
  const claims=new Function(raw.slice(start,end)+';return psNativeCompactDeviceClaims')(),registry=makeRegistry();let live=true;
  const group=claims(data,scope,rows,registry,()=>live);assert.equal(group.length,1);assert.deepEqual(group[0].entities,[a,b]);assert(group[0].current());assert.equal(group[0].physicalName,'Physical');
  for(const name of ['', ' ', 'x'.repeat(129), 'a\u0000b', {}, 42]){
   const named={...scope,device_scope:{...scope.device_scope,devices:[{...scope.device_scope.devices[0],name}]}};
   const result=claims(data,named,rows,registry,()=>true);assert.equal(result.length,1);assert.equal(result[0].physicalName,undefined);
  }
  const accessor={...scope.device_scope.devices[0]};Object.defineProperty(accessor,'name',{enumerable:true,get(){throw Error('must not invoke name accessor');}});
  assert.equal(claims(data,{...scope,device_scope:{...scope.device_scope,devices:[accessor]}},rows,registry,()=>true)[0].physicalName,undefined);
  for(const bad of [{...scope,zone:'Other'},{...scope,members:rows.filter(r=>r.entity!==b)},{...scope,device_scope:{...scope.device_scope,standalone:[b,c]}},{...scope,device_scope:{...scope.device_scope,devices:[...scope.device_scope.devices,{id:other,entities:[a]}]}}])assert.equal(claims(data,bad,rows,registry,()=>true).length,0);
  assert.equal(claims(data,scope,[...rows,rows[0]],registry,()=>true).length,0);
  assert.equal(claims(data,scope,rows,registry,()=>{throw Error('scope')}).length,0);
  registry[b].device_id=other;assert.equal(group[0].current(),false);registry[b].device_id=id;assert.equal(group[0].current(),false);
  const second=claims(data,scope,rows,registry,()=>live);assert(second[0].current());live=false;assert.equal(second[0].current(),false);live=true;assert.equal(second[0].current(),false);
 });
 test(file+' exact projected fallback names (including non-primary and truncated IDs) remain ordinary in both claim paths',()=>{
  const raw=fs.readFileSync(path.resolve(file),'utf8'),start=raw.indexOf('function psCompactDeviceLayout('),end=raw.indexOf('function psZoneGlyph()',start);assert(start>=0&&end>start);
  const fn=new Function(raw.slice(start,end)+';return {native:psNativeCompactDeviceClaims,app:psAppCompactDeviceClaims,layout:psCompactDeviceLayout}')();
  const long='light.'+'a'.repeat(128),sensor='binary_sensor.status';
  // These are the existing project_devices(...).devices shapes, including
  // its 128-character entity-ID fallback, not a second registry lookup.
  for(const [entities,name,expected] of [
   [[a,b],a,undefined],[[a,b],b,undefined],[[long,b],long.slice(0,128),undefined],
   [[sensor,a,b],sensor,undefined],[[sensor,a,b],'  '+sensor+'  ',undefined],
   [[a,b],'Physical module','Physical module'],[[sensor,a,b],'Wall module','Wall module']
  ]){
   const members=entities.filter(entity=>/^(light|switch)[.]/.test(entity)).map((entity,i)=>({entity,name:'Ordinary '+i})),base={zone:'Fixture',members},deep={...base,device_scope:{devices:[{id,name,entities}],standalone:[]}};
   const registry=Object.fromEntries(entities.map((entity,i)=>[entity,{entity_id:entity,device_id:id,id:String(i+2).padStart(32,'0'),hidden:false,disabled:false}]));
   for(const mode of ['native','app']){
    let live=true;const admitted=mode==='native'?fn.native(base,deep,members,registry,()=>live):fn.app(base,deep,members,()=>live,row=>({device_id:id,registry_id:registry[row.entity].id,owner_registry_id:'f'.repeat(32),label_id:'zone'}));
    assert.equal(admitted.length,1,mode);assert.equal(admitted[0].physicalName,expected,mode+' '+name);
    const layout=fn.layout(new Map(members.map(row=>[row.entity,row])),admitted),group=[...layout.primary.values()][0];
    assert.equal(group.physicalName,expected);assert.equal(layout.secondary.size,1);live=false;assert.equal(group.current(),false);live=true;assert.equal(group.current(),false);
   }
  }
 });
 test(file+' actual native shared zone-layout consumer joins one existing projection, no App expansion',async()=>{
  const raw=fs.readFileSync(path.resolve(file),'utf8'),start=raw.indexOf('  zoneBrainReadScope(anchor,seq){'),end=raw.indexOf('  mountWorkspaceRuns(',start);assert(start>=0&&end>start);
  const document=new EventTarget();document.hidden=false;
  const klass=new Function('document','return ({'+raw.slice(start,end)+'})')(document),connection=new EventTarget();connection.connected=true;
  let calls=0,layoutCurrent=null;
  const panel={seq:1,anchor,room:null,isConnected:true,dataset:{},ha:{user:{id:'actor',is_admin:true},connection,panelContract:{legacy:false}},brainOriginalAuthority:()=>()=>true,call(op,args){calls++;assert.equal(op,'workspace');assert.deepEqual(args,{anchor,include_device_scope:true,include_rule_parameters:true});return Promise.resolve(scope);}};
  const shared=klass.zoneBrainReadScope.call(panel,anchor,1);
  const result=await Promise.all([shared.readDeviceScope('zone-layout',{onLayoutReceipt:current=>layoutCurrent=current}),shared.readDeviceScope('media'),shared.readDeviceScope('camera'),shared.readDeviceScope('mini')]);
  assert.equal(calls,1);assert(result.every(value=>value===scope));assert(layoutCurrent());await shared.readDeviceScope('mini');assert.equal(calls,2);assert(layoutCurrent());
  document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));document.hidden=false;assert.equal(layoutCurrent(),false);shared.dispose();
  panel.dataset.pilotAppShell='true';const app=klass.zoneBrainReadScope.call(panel,anchor,1);await assert.rejects(app.readDeviceScope('zone-layout'));assert.equal(calls,2);app.dispose();
 });
 test(file+' optional native layout projection timeout and rejection keep ordinary path available',async()=>{
  const raw=fs.readFileSync(path.resolve(file),'utf8'),start=raw.indexOf('async function psNativeCompactProjection('),end=raw.indexOf('function psZoneGlyph()',start);assert(start>=0&&end>start);
  const wait=new Function(raw.slice(start,end)+';return psNativeCompactProjection')();let resolve;const pending=new Promise(ok=>resolve=ok);
  assert.equal(await wait(pending,5),null);resolve(scope);assert.equal(await wait(Promise.resolve(scope),5),scope);assert.equal(await wait(Promise.reject(Error('denied')),5),null);
 });
 test(file+' actual Native group placement retains old control adapters, exact secondary focus, no duplicate mounts',async()=>{
  const raw=fs.readFileSync(path.resolve(file),'utf8'),start=raw.indexOf('function psCompactDeviceLayout('),end=raw.indexOf('function psZoneGlyph()',start),blockStart=raw.indexOf('      const groupedScope=nativeGroupProjection?',raw.indexOf('  async showWorkspace({focus')),blockEnd=raw.indexOf('      const vacuums=',blockStart);
  assert(start>=0&&end>start&&blockStart>0&&blockEnd>blockStart);
  class N {constructor(tag){this.tag=tag;this.children=[];this.isConnected=true;this.dataset={};this.events={};this.open=false;this.hidden=false;}append(...rows){for(const row of rows){assert(!row.parent,'no reparent');row.parent=this;this.children.push(row);}}insertBefore(row,next){assert(!row.parent,'no reparent');const i=this.children.indexOf(next);assert(i>=0);row.parent=this;this.children.splice(i,0,row);}remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(row=>row!==this);this.parent=null;for(const c of [...this.children])c.remove();}setAttribute(){}addEventListener(k,fn){this.events[k]=fn;}focus(){this.focused=true;}scrollIntoView(){this.scrolled=true;}contains(node){return this===node||this.children.some(child=>child.contains(node));}}
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  const run=new AsyncFunction('document','data','nativeGroupRows','nativeGroupProjection','nativeGroupCurrent','seq','anchor','scopeActor','scopeConnection','reportEntities','reportCurrent','room','inRoom','primarySection','device','shared','shortcuts','controlRow','reportAuthority','nativeGroupAdmin','nativeGroupLegacy','nativeGroupBorrowed','miniReadHidden','doc','nativeGroupSessionLost','nativeGroupContinuationStop',raw.slice(start,end)+';let openedDevice=false;const shown=new Set();'+raw.slice(blockStart,blockEnd)+';return openedDevice');
  async function render(grouped){
   const registry=makeRegistry(),document={hidden:false,createElement:tag=>new N(tag)},connection={connected:true},mounted=[],sections=new Map();let live=true,retries=0,finders=0;
   const panel={seq:1,anchor,offline:false,ha:{user:{id:'actor',is_admin:true},connection,panelContract:{legacy:false}},createWorkspaceDeviceControl(anchor,row,guard,options){assert(guard());assert.equal(options.openDetails,true);const node=new N('control');node.embedded={anchor,entity:row.entity};mounted.push({node,guard,options,entity:row.entity});return node;},showWorkspace(opts){assert.deepEqual(opts,{focus:true});retries++;},workspaceSection(){throw Error('unexpected section');},mountWorkspaceDeviceFinder(_section,caption,admitted,open,_shortcuts,options){assert(grouped);assert.equal(caption,'Licht');assert.deepEqual(admitted.map(row=>row.entity),[a,b]);assert.equal(typeof open,'function');assert.equal(typeof options?.rowCurrent,'function');assert(admitted.every(row=>options.rowCurrent(row)));finders++;}};
   const primarySection=(caption,kind)=>{const section=new N('section'),body=new N('body');section.append(body);sections.set(kind,body);return{section,body};};
   const focused=await run.call(panel,document,data,grouped?rows:[],grouped?Promise.resolve(scope):null,()=>live,1,anchor,'actor',connection,registry,()=>live,null,()=>true,primarySection,b,{},null,()=>{throw Error('unexpected secondary row');},{current:()=>true},true,false,undefined,false,document,false,null);
   assert(focused);assert.equal(finders,grouped?1:0);assert.deepEqual(mounted.map(x=>x.entity),grouped?[a,b,c]:[a,b,c]);assert.equal(mounted.filter(x=>x.node.focused).length,1);assert(mounted.find(x=>x.entity===b).node.focused);
   const item=sections.get('light').children[0];
   if(grouped){assert.equal(item.dataset.psGroupedDevice,id);const primary=item.children[0],details=item.children[1],secondary=mounted.find(x=>x.entity===b);assert(details.open);assert(secondary.options.guardParent);assert.equal(sections.get('switch').children.length,1);live=false;item.syncDeviceGroup();assert.equal(item.children[0],primary);assert.equal(secondary.node.isConnected,false);assert.equal(secondary.guard(),false);assert.equal(item.children[2].hidden,false);assert.equal(item.children[3].hidden,false);item.children[3].onclick();assert.equal(retries,1);}
   else{assert.equal(item.tag,'control');assert.equal(sections.get('switch').children.length,2);}
  }
  await render(true);await render(false);
 });
}

for(const file of files)test(file+' held optional native projection cannot resume retired ordinary session, same-session denial/registry still fallback',async()=>{
 const raw=fs.readFileSync(path.resolve(file),'utf8'),start=raw.indexOf('function psCompactDeviceLayout('),end=raw.indexOf('function psZoneGlyph()',start),
   before=raw.indexOf('      const nativeGroupRows=',raw.indexOf('  async showWorkspace({focus')),beforeEnd=raw.indexOf('      const overview=',before),
   after=raw.indexOf('      const groupedScope=nativeGroupProjection?',beforeEnd),afterEnd=raw.indexOf('      const vacuums=',after),
   auth=raw.indexOf('  workspaceHistoryAuthority(seq){'),authEnd=raw.indexOf('  brainOriginalAuthority(',auth);
 assert(start>=0&&end>start&&before>=0&&beforeEnd>before&&after>beforeEnd&&afterEnd>after&&auth>=0&&authEnd>auth);
 const captureAuthority=new Function('return ({'+raw.slice(auth,authEnd)+'}).workspaceHistoryAuthority')();
 const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
 const keeps=raw.includes('nativeGroupContinuationKept=!!nativeGroupProjection;');
 const run=new AsyncFunction('document','data','seq','anchor','scopeActor','scopeConnection','reportEntities','reportCurrent','reportAuthority','room','inRoom','primarySection','device','shared','shortcuts','controlRow','nativeGroupAdmin','nativeGroupLegacy','nativeGroupBorrowed','doc',
   raw.slice(start,end)+';let miniReadHidden=false,nativeGroupContinuationStop=null,nativeGroupContinuationKept=false;try{'+raw.slice(before,beforeEnd)+';let openedDevice=false;const shown=new Set();'+raw.slice(after,afterEnd)+';nativeGroupContinuationKept=!!nativeGroupProjection;return openedDevice;}finally{'+(keeps?'if(!nativeGroupContinuationKept){nativeGroupContinuationStop?.();nativeGroupContinuationStop=null;}':'')+'}');
 class N{constructor(tag){this.tag=tag;this.children=[];this.isConnected=true;this.dataset={};this.events={};this.open=false;this.hidden=false;}append(...rows){for(const row of rows){assert(!row.parent,'no reparent');row.parent=this;this.children.push(row);}}insertBefore(row,next){assert(!row.parent);const i=this.children.indexOf(next);assert(i>=0);row.parent=this;this.children.splice(i,0,row);}remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(row=>row!==this);this.parent=null;for(const c of [...this.children])c.remove();}setAttribute(){}addEventListener(k,fn){this.events[k]=fn;}focus(){}scrollIntoView(){}contains(node){return this===node||this.children.some(child=>child.contains(node));}}
 for(const mode of ['role','legacy','generation','disconnect','disconnect-aba','foreign-contract','registry','denied']){
   const registry=makeRegistry(),document={hidden:false,visibilityState:'visible',createElement:tag=>new N(tag)},connection={connected:true},mounted=[],sections=[];
   let release,reads=0,invalidated=null,unsubscribed=0;const held=new Promise(resolve=>release=resolve);
   const panel={seq:1,anchor,room:null,isConnected:true,nativeView:null,offline:false,dataset:{},historyScopeGeneration:0,ha:{user:{id:'actor',is_admin:true},entities:registry,connection,panelContract:{legacy:false}},
    createWorkspaceDeviceControl(_anchor,row,guard){assert(guard());const node=new N('control');node.embedded={anchor,entity:row.entity};mounted.push(row.entity);return node;},workspaceSection(){throw Error('unexpected section');},mountWorkspaceDeviceFinder(){throw Error('unexpected queue');}};
   const reportAuthority=captureAuthority.call(panel,1),reportCurrent=()=>reportAuthority.current()&&panel.ha.entities===registry;
   const shared={onInvalidate(fn){assert.equal(invalidated,null);invalidated=fn;return()=>{unsubscribed++;invalidated=null;};},readDeviceScope(consumer,options){reads++;assert.equal(consumer,'zone-layout');options.onLayoutReceipt(()=>true);return held;}};
   const primarySection=(caption,kind)=>{const section=new N('section'),body=new N('body');section.append(body);sections.push({kind,section,body});return{section,body};};
   const work=run.call(panel,document,data,1,anchor,'actor',connection,registry,reportCurrent,reportAuthority,null,()=>true,primarySection,b,shared,null,()=>{throw Error('unexpected row');},true,false,undefined,document);
   assert.equal(reads,1);assert.equal(sections.length,0);
   if(mode==='role')panel.ha.user.is_admin=false;
   if(mode==='legacy')panel.ha.panelContract.legacy=true;
   if(mode==='generation')panel.historyScopeGeneration++;
   if(mode==='disconnect')connection.connected=false;
   if(mode==='disconnect-aba'){connection.connected=false;invalidated?.('lifecycle');connection.connected=true;}
   if(mode==='foreign-contract')panel.ha.panelContract.borrowedOriginalOnly=true;
   if(mode==='registry'){panel.ha.entities={...registry};invalidated?.('registry');}
   release(mode==='denied'?null:scope);
   await work;
   if(mode==='registry'||mode==='denied'){assert.deepEqual(mounted,[a,b,c],mode+' ordinary fallback');assert.equal(sections.length,2,mode);assert(sections.every(({body})=>body.children.every(el=>!el.dataset.psGroupedDevice)),mode+' no grouped stale receipt');}
   else{assert.equal(mounted.length,0,mode+' no stale controls');assert.equal(sections.length,0,mode+' no stale DOM');}
   assert.equal(reads,1,'no extra read');
   if(keeps&&(mode==='registry'||mode==='denied')){assert.equal(unsubscribed,0,'local witness retained for live deferred controls');assert.equal(typeof invalidated,'function');invalidated('lifecycle');invalidated=null;}
   else assert.equal(unsubscribed,1,'local continuation listener released on aborted view');
 }
});

for(const file of files)test(file+' deferred grouped more/finder/retry retain ordinary authority and registry-only fallback',async()=>{
 const raw=fs.readFileSync(path.resolve(file),'utf8'),start=raw.indexOf('function psCompactDeviceLayout('),end=raw.indexOf('function psZoneGlyph()',start),
   before=raw.indexOf('      const nativeGroupRows=',raw.indexOf('  async showWorkspace({focus')),beforeEnd=raw.indexOf('      const overview=',before),
   after=raw.indexOf('      const groupedScope=nativeGroupProjection?',beforeEnd),afterEnd=raw.indexOf('      const vacuums=',after),
   auth=raw.indexOf('  workspaceHistoryAuthority(seq){'),authEnd=raw.indexOf('  brainOriginalAuthority(',auth);
 assert(start>=0&&end>start&&before>=0&&beforeEnd>before&&after>beforeEnd&&afterEnd>after&&auth>=0&&authEnd>auth);
 const captureAuthority=new Function('return ({'+raw.slice(auth,authEnd)+'}).workspaceHistoryAuthority')(),AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
 const run=new AsyncFunction('document','data','seq','anchor','scopeActor','scopeConnection','reportEntities','reportCurrent','reportAuthority','room','inRoom','primarySection','device','shared','shortcuts','controlRow','nativeGroupAdmin','nativeGroupLegacy','nativeGroupBorrowed','doc',
   raw.slice(start,end)+';let miniReadHidden=false,nativeGroupContinuationStop=null,nativeGroupContinuationKept=false;'+raw.slice(before,beforeEnd)+';let openedDevice=false;const shown=new Set();'+raw.slice(after,afterEnd)+';return openedDevice;');
 class N{constructor(tag){this.tag=tag;this.children=[];this.isConnected=true;this.dataset={};this.events={};this.open=false;this.hidden=false;}append(...rows){for(const row of rows){assert(!row.parent,'no reparent');row.parent=this;this.children.push(row);}}insertBefore(row,next){assert(!row.parent);const i=this.children.indexOf(next);assert(i>=0);row.parent=this;this.children.splice(i,0,row);}remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(row=>row!==this);this.parent=null;for(const c of [...this.children])c.remove();}setAttribute(){}addEventListener(k,fn){this.events[k]=fn;}focus(){}scrollIntoView(){}contains(node){return this===node||this.children.some(child=>child.contains(node));}}
 const singles=Array.from({length:6},(_,i)=>'light.single_'+i),primary='light.zz_grouped',secondary='switch.grouped',groupRows=[...singles,primary,secondary].map(entity=>({entity,name:entity})),groupData={zone:'Fixture',members:groupRows,presence:'on'},groupScope={zone:'Fixture',members:groupRows,device_scope:{devices:[{id,entities:[primary,secondary]}],standalone:singles}};
 async function fixture(){
  const registry=Object.fromEntries(groupRows.map(({entity},i)=>[entity,{entity_id:entity,device_id:singles.includes(entity)?String(i+2).repeat(32):id,hidden:false,disabled:false}])),document={hidden:false,visibilityState:'visible',createElement:tag=>new N(tag)},connection={connected:true},mounted=[],sections=new Map();
  let live=true,reads=0,invalidated=null,unsubscribed=0,retries=0,finder=null;
  const panel={seq:1,anchor,room:null,isConnected:true,nativeView:null,offline:false,dataset:{},historyScopeGeneration:0,ha:{user:{id:'actor',is_admin:true},entities:registry,connection,panelContract:{legacy:false}},
    createWorkspaceDeviceControl(_anchor,row,guard){assert(guard());const node=new N('control');node.embedded={anchor,entity:row.entity};mounted.push(row.entity);return node;},workspaceSection(){throw Error('unexpected section');},mountWorkspaceDeviceFinder(_section,_caption,rows,open){assert(rows.some(row=>row.entity===secondary));finder=()=>open(rows.find(row=>row.entity===secondary));},showWorkspace(opts){assert.deepEqual(opts,{focus:true});retries++;}};
  const reportAuthority=captureAuthority.call(panel,1),reportCurrent=()=>live&&reportAuthority.current();
  const shared={onInvalidate(fn){assert.equal(invalidated,null);invalidated=fn;return()=>{unsubscribed++;invalidated=null;};},readDeviceScope(consumer,options){reads++;assert.equal(consumer,'zone-layout');options.onLayoutReceipt(()=>reportCurrent());return Promise.resolve(groupScope);}};
  const primarySection=(caption,kind)=>{const section=new N('section'),body=new N('body');section.append(body);sections.set(kind,section);return{section,body};};
  await run.call(panel,document,groupData,1,anchor,'actor',connection,registry,reportCurrent,reportAuthority,null,()=>true,primarySection,null,shared,null,()=>{throw Error('unexpected row');},true,false,undefined,document);
  assert.deepEqual(mounted,singles);const more=sections.get('light').children.find(n=>typeof n.onclick==='function');assert(more&&!more.hidden&&finder);
  return{panel,connection,document,mounted,sections,more,finder,reads:()=>reads,retries:()=>retries,unsubscribed:()=>unsubscribed,invalidate(mode){
   if(mode==='role')panel.ha.user.is_admin=false;
   if(mode==='legacy')panel.ha.panelContract.legacy=true;
   if(mode==='generation')panel.historyScopeGeneration++;
   if(mode==='disconnect')connection.connected=false;
   if(mode==='disconnect-aba'){connection.connected=false;invalidated?.('lifecycle');connection.connected=true;}
   if(mode==='hidden-aba'){document.hidden=true;invalidated?.('lifecycle');document.hidden=false;}
   if(mode==='registry')invalidated?.('registry');
   live=false;
  },restoreObserved(){panel.ha.user.is_admin=true;panel.ha.panelContract.legacy=false;panel.historyScopeGeneration=0;connection.connected=true;document.hidden=false;live=true;},dispose(){if(invalidated){invalidated('lifecycle');invalidated=null;}}};
 }
 for(const action of ['more','finder'])for(const mode of ['role','legacy','generation','disconnect','disconnect-aba','hidden-aba','registry']){
  const f=await fixture();f.invalidate(mode);if(action==='more')f.more.onclick();else f.finder();
  assert.deepEqual(f.mounted.slice(6),mode==='registry'?[primary,secondary]:[],action+' '+mode+' no stale mount');
  if(mode!=='registry'){f.restoreObserved();if(action==='more')f.more.onclick();else f.finder();assert.deepEqual(f.mounted.slice(6),[],action+' '+mode+' no revival');}
  assert.equal(f.reads(),1);assert.equal(f.retries(),0);f.dispose();
 }
 for(const mode of ['role','generation','registry']){
  const f=await fixture();f.more.onclick();assert.deepEqual(f.mounted.slice(6),[primary]);
  const group=f.sections.get('light').children[0].children.find(node=>node.dataset.psGroupedDevice===id);assert(group);f.invalidate('registry');group.syncDeviceGroup();
  const retry=group.children[3];assert.equal(retry.hidden,false);
  if(mode!=='registry')f.invalidate(mode);
  retry.onclick();retry.onclick();assert.equal(f.retries(),mode==='registry'?1:0,mode+' no stale retry');assert.equal(f.reads(),1);f.dispose();
 }
});

for(const file of files)for(const app of [false,true])for(const check of ['baseline','deep members loss','deep duplicate','second base stock/proof collision','noncandidate deep identity collision','full positive and retirement','second base receipt change','second base stock/proof change'])test(file+' '+(app?'App':'Native')+' one plain ordinary switch joins only its existing exact deep physical group, without new control authority'+(check==='baseline'?'':' · '+check),()=>{
 const raw=fs.readFileSync(path.resolve(file),'utf8'),cut=(from,to,start=0)=>{const a=raw.indexOf(from,start),b=raw.indexOf(to,a);assert(a>=start&&b>a,[from,to]);return raw.slice(a,b);};
 const begin=raw.indexOf('  async showWorkspace({focus'),helper=cut('function psCompactDeviceLayout(','function psZoneGlyph()'),selection=cut('      const nativeAdmitted=new Map(nativeGroupRows','      const groups=',begin);
 const {workspaceHistoryAuthority,workspaceShortcutInstance,workspaceShortcutIdentity,brainDeviceOriginalIdentity}=new Function('return ({'+
  cut('  workspaceHistoryAuthority(seq){','  brainOriginalAuthority(')+','+
  cut('  workspaceShortcutInstance(','  captureWorkspaceShortcutPrimary(')+','+
  cut('  workspaceShortcutIdentity(','  mountWorkspaceDeviceFinder(')+','+
  cut('  brainDeviceOriginalIdentity(','  brainDeviceOriginalStateCurrent(')+'});')();
 const observeEpoch=new Function('hass',cut('    // A native registry may disappear and return before an outstanding read.','    if(this.nativeUtility&&'));
 const capture=new Function('seq','anchor','let miniReadHidden=false;'+cut('    const mountedOriginalRegistryCurrent=','    const habitusPreviewScope=',begin)+
  cut('    const reportAuthority=this.workspaceHistoryAuthority(seq),','    const hideMiniRead=',begin)+'return {reportEntities,reportCurrent,reportScope,reportTimesScope,mountedOriginalRegistryCurrent};');
 const owner='a'.repeat(32),ridA='b'.repeat(32),ridB='c'.repeat(32),ridC='d'.repeat(32),third='light.third',tag='fixture';
 class Node{
  constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.events={};this.isConnected=true;this.hidden=false;this.open=false;}
  append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
  remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(row=>row!==this);}
  setAttribute(){}addEventListener(key,fn){this.events[key]=fn;}
  contains(node){return this===node||this.children.some(child=>child.contains?.(node));}
 }
 const fixture=(app,mutate=()=>{})=>{
  const plain=[{entity:a,name:'Lamp',device_id:id},{entity:b,name:'Ordinary switch',device_id:id}],labels=plain.map(row=>({entity:row.entity,label_ids:[tag],relation:'assignment'}));
  const data={zone:'Fixture',visual_id:'registry:'+owner,presence:'on',members:plain,label_membership:{truncated:false,items:labels},
   original_inventory:{schema:'pilotsuite/workspace-originals/1',anchor,truncated:false,items:plain.map((row,i)=>({entity:row.entity,registry_id:i?ridB:ridA,name:row.name,relation:'assignment'}))}};
  const scope={zone:data.zone,visual_id:data.visual_id,members:[{entity:a,name:'Lamp'}],sensors:{items:[],truncated:false},label_membership:{truncated:false,items:[structuredClone(labels[0])]},
   device_scope:{devices:[{id,name:'Module',entities:[a]}],standalone:[],device_original_identities:{schema:'pilotsuite/device-original-identities/1',anchor,owner_registry_id:owner,items:[{entity:a,registry_id:ridA,device_id:id,label_id:tag}]}}};
  const registry={[anchor]:{entity_id:anchor,id:owner,labels:['habitus_zone',tag]},[a]:{entity_id:a,id:ridA,device_id:id,labels:[tag]},[b]:{entity_id:b,id:ridB,device_id:id,labels:[tag]}};
  const devices={[id]:{id,labels:[],disabled_by:null,entry_type:null}},areas={room:{id:'room',labels:[tag]}},connection={connected:true};
  const ha={user:{id:'actor',is_admin:true},connection,panelContract:{mode:'native',legacy:false},states:{[a]:{entity_id:a,state:'on',attributes:{}},[b]:{entity_id:b,state:'off',attributes:{device_class:'switch'}}},
   callWS:assert.fail,callService:assert.fail,...(!app?{entities:registry,devices,areas}:{})};
  const panel={seq:1,anchor,room:null,isConnected:true,nativeView:null,offline:false,dataset:app?{pilotAppShell:'true'}:{},ha,
   workspaceHistoryAuthority,workspaceShortcutInstance,workspaceShortcutIdentity,brainDeviceOriginalIdentity,
   captureWorkspaceScheduleScope:()=>null,captureNativeWorkspaceHealthScope:()=>null,captureAppWorkspaceStateScope:()=>null};
  if(!app)observeEpoch.call(panel,ha);
  let live=true,primary=true;
  const captured=capture.call(panel,1,anchor),document={createElement:tag=>new Node(tag)};
  const state={data,scope,plain,registry,devices,ha,panel,document,captured,lose(){live=false;},restore(){live=true;},losePrimary(){primary=false;},restorePrimary(){primary=true;},
   replaceAreaABA(){ha.areas={...areas};observeEpoch.call(panel,ha);ha.areas=areas;observeEpoch.call(panel,ha);}};
  mutate(state);
  const select=new Function('document','data','groupedScope','nativeGroupRows','nativeGroupCurrent','reportCurrent','reportEntities','anchor','shortcutPrimary','groupPrimaryCurrent','mountedOriginalRegistryCurrent','reportTimesScope','reportScope',
   helper+';let appGroupCurrent=false;const shown=new Set();'+selection+';return {compact,groupedClaims,groupedOwner,shown,mount:psMountCompactDevice};');
  const result=select.call(panel,document,data,scope,plain,()=>live,captured.reportCurrent,captured.reportEntities,anchor,()=>primary,()=>primary,
   captured.mountedOriginalRegistryCurrent,captured.reportTimesScope,captured.reportScope);
  return {...state,...result};
 };
 // Real second admitted deep light. The ordinary switch is never in the
 // deep roster or deep identities; a conflicting second identity must not
 // make the ordinary receipt look like the same physical group.
 const three=(x,collision=false)=>{
  const row={entity:third,name:'Third',device_id:id};
  x.plain.push(row);x.scope.members.push({entity:third,name:row.name});
  const label={entity:third,label_ids:[tag],relation:'assignment'};
  x.data.label_membership.items.push(label);x.scope.label_membership.items.push(structuredClone(label));
  x.data.original_inventory.items.push({entity:third,registry_id:ridC,name:row.name,relation:'assignment'});
  x.scope.device_scope.devices[0].entities.push(third);
  x.scope.device_scope.device_original_identities.items.push({entity:third,registry_id:app&&collision?ridB:ridC,device_id:id,label_id:tag});
  x.registry[third]={entity_id:third,id:!app&&collision?ridB:ridC,device_id:id,labels:[tag]};
  x.ha.states[third]={entity_id:third,state:'on',attributes:{}};
 };
 if(check==='deep members loss'||check==='deep duplicate'){
  const f=fixture(app),g=f.compact.primary.get(a);assert(g?.current());
  if(check==='deep members loss')f.scope.members.length=0;else f.scope.device_scope.devices[0].entities.push(a);
  assert(!g.current());if(check==='deep members loss')f.scope.members.push({entity:a,name:'Lamp'});else f.scope.device_scope.devices[0].entities.pop();
  assert(!g.current(),'observed deep roster loss stays retired');return;
 }
 if(check==='second base stock/proof collision'){
  const f=fixture(app,x=>three(x,true));assert(!f.compact.secondary.has(b),'passive identity must not collide with ANY admitted deep member');
  // Existing deep-only layout remains independent of optional hint failure.
  assert(f.compact.secondary.has(third));return;
 }
 if(check==='noncandidate deep identity collision'){
  const f=fixture(app,x=>{
   three(x);
   const otherKey='sensor.reported';x.scope.sensors.items.push({entity:otherKey,name:'Sensor'});
   x.scope.label_membership.items.push({entity:otherKey,label_ids:[tag],relation:'assignment'});
   x.scope.device_scope.devices[0].entities.push(otherKey);
   x.scope.device_scope.device_original_identities.items.push({entity:otherKey,registry_id:ridB,device_id:id,label_id:tag});
  });
  assert(!f.compact.secondary.has(b),'passive receipt must not contradict any current deep identity');
  assert(f.compact.secondary.has(third));return;
 }
 if(check!=='baseline'){
  const f=fixture(app,x=>three(x)),g=f.compact.primary.get(a);
  assert(g?.current());assert.deepEqual(g.entities,[a,third,b]);
  assert.deepEqual(f.scope.device_scope.devices[0].entities,[a,third]);assert.equal(f.groupedOwner.get(b),a);
  if(check==='full positive and retirement'){f.scope.members.splice(1,1);assert(!g.current());f.scope.members.push({entity:third,name:'Third'});}
  if(check==='second base receipt change'){f.data.original_inventory.items[2].registry_id='e'.repeat(32);assert(!g.current());f.data.original_inventory.items[2].registry_id=ridC;}
  if(check==='second base stock/proof change'){
   const row=app?f.scope.device_scope.device_original_identities.items[1]:f.registry[third],key=app?'registry_id':'id';
   row[key]=ridB;assert(!g.current());row[key]=ridC;
  }
  assert(!g.current(),'every previously admitted deep identity remains pinned');return;
 }
 {
  const mode=app?'App':'Native',f=fixture(app),g=f.compact.primary.get(a);
  assert(g,mode+' same device ordinary switch grouped');assert.deepEqual(g.entities,[a,b]);assert.deepEqual([...f.compact.secondary],[b]);assert.equal(f.groupedOwner.get(b),a);assert(f.shown.has(b));assert(g.current());
  assert.deepEqual(f.scope.members.map(row=>row.entity),[a]);assert.deepEqual(f.scope.device_scope.devices[0].entities,[a]);
  const mounted=[],removed=[],parent=new Node('root');
  const shell=f.mount(parent,{name:'Lamp',group:g,outerCurrent:()=>true,mountPrimary(host){const card=new Node('control');card.entity=a;host.append(card);mounted.push(a);return card;},
   mountSecondary(host,entity,current){assert(current());assert.equal(entity,b);assert(f.plain.some(row=>row.entity===entity));const card=new Node('control');card.entity=entity;host.append(card);mounted.push(entity);return card;},
   removeSecondary(card){removed.push(card.entity);card.remove();},retry:assert.fail});
  assert(shell);assert.deepEqual(mounted,[a]);assert(shell.reveal(()=>true));assert.deepEqual(mounted,[a,b]);
  f.lose();assert(!g.current());f.restore();assert(!g.current());shell.container.syncDeviceGroup();assert.deepEqual(removed,[b]);
  for(const [why,mutate] of [
   ['missing',x=>delete x.plain[1].device_id],['wrong id',x=>x.plain[1].device_id=other],['missing base',x=>delete x.plain[0].device_id],
   ['accessor',x=>Object.defineProperty(x.plain[1],'device_id',{enumerable:true,get(){throw Error('do not read accessor');}})],
   ['shared original',x=>x.data.original_inventory.items[1].relation='shared_assignment'],['shared label',x=>x.data.label_membership.items[1].relation='shared_assignment'],
   ['duplicate Original identity',x=>x.data.original_inventory.items[1].registry_id=ridA],['duplicate label',x=>x.data.label_membership.items.push({...x.data.label_membership.items[1]})],
   ['wrong tag',x=>x.data.label_membership.items[1].label_ids=['foreign']],['foreign visual',x=>x.scope.visual_id='registry:'+ridB],
   ['foreign anchor',x=>x.data.original_inventory.anchor='binary_sensor.other'],['instance mismatch',x=>x.scope.visual_instance_id='f'.repeat(64)],
   ['unavailable',x=>x.ha.states[b].state='unavailable'],['foreign state',x=>x.ha.states[b].entity_id=a],['wrong ordinary class',x=>x.ha.states[b].attributes.device_class='outlet'],
   ['restored',x=>x.ha.states[b].attributes.restored=true],['deep standalone',x=>x.scope.device_scope.standalone.push(b)],['deep member',x=>x.scope.members.push({entity:b,name:'Already deep'})],
   ['no deep cohort',x=>{x.scope.members=[];x.scope.device_scope.devices[0].entities=[];}],['watch loss',x=>x.lose()],
   ...(app?[['wrong deep proof',x=>x.scope.device_scope.device_original_identities.items[0].registry_id=ridB],['no primary',x=>x.losePrimary()]]:[
    ['foreign registry ID',x=>x.registry[b].id=ridA],['hidden stock',x=>x.registry[b].hidden=true],['wrong stock device',x=>x.registry[b].device_id=other],
    ['disabled device',x=>x.devices[id].disabled_by='user'],['no exact epoch',x=>x.panel.gatewayEpoch=null]])
  ]){
   const bad=fixture(app,mutate);assert.equal(bad.compact.secondary.has(b),false,mode+' '+why);
  }
  const changed=fixture(app),group=changed.compact.primary.get(a);changed.plain[1].device_id=other;assert(!group.current());changed.plain[1].device_id=id;assert(!group.current());
  const roster=fixture(app),gr=roster.compact.primary.get(a);roster.data.members.push({entity:'switch.extra',name:'Unexpected',device_id:id});assert(!gr.current());roster.data.members.pop();assert(!gr.current());
  const aba=fixture(app),ga=aba.compact.primary.get(a);
  if(app){aba.losePrimary();assert(!ga.current());aba.restorePrimary();}else aba.replaceAreaABA();
  assert(!ga.current(),mode+' observed withdrawal cannot revive');
 }
});
