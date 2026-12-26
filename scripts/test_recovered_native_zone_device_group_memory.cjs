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
  const group=claims(data,scope,rows,registry,()=>live);assert.equal(group.length,1);assert.deepEqual(group[0].entities,[a,b]);assert(group[0].current());
  for(const bad of [{...scope,zone:'Other'},{...scope,members:rows.filter(r=>r.entity!==b)},{...scope,device_scope:{...scope.device_scope,standalone:[b,c]}},{...scope,device_scope:{...scope.device_scope,devices:[...scope.device_scope.devices,{id:other,entities:[a]}]}}])assert.equal(claims(data,bad,rows,registry,()=>true).length,0);
  assert.equal(claims(data,scope,[...rows,rows[0]],registry,()=>true).length,0);
  assert.equal(claims(data,scope,rows,registry,()=>{throw Error('scope')}).length,0);
  registry[b].device_id=other;assert.equal(group[0].current(),false);registry[b].device_id=id;assert.equal(group[0].current(),false);
  const second=claims(data,scope,rows,registry,()=>live);assert(second[0].current());live=false;assert.equal(second[0].current(),false);live=true;assert.equal(second[0].current(),false);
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
