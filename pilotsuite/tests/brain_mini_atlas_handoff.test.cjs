'use strict';
// Exact complete source roster -> one explicit Mini handoff, never a new HA
// read. Module import and physical host lifecycle are inert test boundaries;
// the admission/selected producer and registry hub are their actual source.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {readFileSync}=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const ids=Array.from({length:13},(_,i)=>'registry:'+i.toString(16).padStart(32,'0'));
const anchors=ids.map((_,i)=>'binary_sensor.zone_'+i),instance='a'.repeat(64),revision='b'.repeat(64);
const fixture=(shared=false)=>{
 const record={schema:1,meshRevision:'hra-exterior-v1.3-z13-quadric-v1',assignments:ids.map((id,i)=>[id,i])};
 const data={visual_instance_id:instance,zones:ids.map((visual_id,i)=>({anchor:anchors[i],visual_id,name:'Fixture'}))};
 const scope={visual_id:ids[4],visual_instance_id:instance};
 const presentation={record,visualIds:[...ids],presenceSlots:ids.map((_,i)=>[anchors[i],i]),
  palette:ids.map((_,i)=>[anchors[i],'#123456']),source:shared?'shared':'browser',revision:shared?revision:null,volumeRosterComplete:true};
 const single={record,selectedVisualId:ids[4],selectedColor:'#123456',source:presentation.source,revision:presentation.revision};
 if(shared){const mapping=r=>({record:r,revision,schema:'pilotsuite/anatomy-shared/1',scope:instance,status:'ready'});
  data.visual_slot_mapping=mapping(record);single.record={...record,assignments:[[ids[4],4]]};scope.visual_slot_mapping=mapping(single.record);}
 return {record,data,scope,presentation,single};
};
const getApi=(src,loader)=>{
 const start=src.indexOf('async function psAttachVolumeAtlasRoster('),end=src.indexOf('class PilotSuiteAction extends HTMLElement',start);
 assert(start>=0&&end>start);const body=src.slice(start,end),entry="import('./brain-anatomy-renderer-v1.js')";
 assert.equal(body.split(entry).length,2);
 return new Function('loadRenderer',body.replace(entry,'loadRenderer()')+';return {psMiniAtlasHandoff,psMiniAtlasReadBasis,psMiniAtlasOfferedLineage:typeof psMiniAtlasOfferedLineage==="function"?psMiniAtlasOfferedLineage:null,PS_MINI_ATLAS_DENIED:typeof PS_MINI_ATLAS_DENIED==="object"?PS_MINI_ATLAS_DENIED:null};')(loader);
};
function fake({app=false,view='zones',watch=null,house=null}={}){
 const doc=new EventTarget(),win=new EventTarget(),connection=new EventTarget();let mutation,stopped=0,installed=0;
 win.parent=win;win.getComputedStyle=node=>node.style;win.MutationObserver=class{constructor(fn){mutation=fn;}
  observe(){installed++;}disconnect(){stopped++;}};doc.defaultView=win;doc.visibilityState='visible';doc.hidden=false;connection.connected=true;
 const panel={seq:10,nativeView:view==='zones'?null:view,anchor:null,ownerDocument:doc,isConnected:true,
  dataset:app?{pilotAppShell:'true'}:{},offline:false,nativeZoneMenuRegistry:1,historyScopeGeneration:1,
  style:{display:'block',visibility:'visible',opacity:'1'},getClientRects:()=>[{}],getAttribute:()=>null,getRootNode:()=>doc,
  nativeZoneHistoryWindow:()=>win,nativeRetirementScopeCurrent:()=>true,brainOriginalAuthority(seq){const actor=this.ha.user.id,entities=this.ha.entities;return ()=>this.seq===seq&&this.ha.user.id===actor&&this.ha.entities===entities&&!doc.hidden;},
  ha:{user:{id:'fixture',is_admin:true},connection,panelContract:{mode:'native',legacy:false},
    ...(app?{watchNativeBrainScope:watch}:{entities:{},areas:{},labels:{},devices:{}})}};
 return {panel,doc,win,connection,house,mutate:()=>mutation([{type:'attributes'}]),installed:()=>installed,stopped:()=>stopped};
}
function enter(ticket,host,anchor=anchors[4],jump=1){const offer=ticket.claim(anchor);assert.equal(offer,ticket);
 host.panel.anchor=anchor;host.panel.nativeView=null;host.panel.seq+=jump;
 return offer.enter(anchor,host.panel.seq);
}
for(const [surface,dir,zone,renderer] of [
 ['Native','../../custom_components/pilotsuite_single_action','zone.js','brain_anatomy_renderer.js'],
 ['App','../pilotsuite/web/app-panel','zone-v27.js','brain-anatomy-renderer-v1.js']
]){
 const src=readFileSync(path.resolve(__dirname,dir,zone),'utf8'),url=pathToFileURL(path.resolve(__dirname,dir,renderer)).href;
 test(surface+' explicit complete House and Native direct Full handoffs keep exact closed selected slot',async()=>{
  const r=await import(url),api=getApi(src,()=>Promise.resolve(r));
  for(const shared of [false,true])for(const view of ['zones','brain']){
   const f=fixture(shared),h=fake({view});let oldView=true;
   const ticket=api.psMiniAtlasHandoff(h.panel,f.data,f.presentation,()=>oldView,null,view==='brain'?()=>oldView:null);
   assert.equal(await ticket.prime(),true);assert.equal(enter(ticket,h),true);
   oldView=false;const selected=ticket.bind(f.scope,f.scope,f.single,()=>true);
   assert.equal(r.volumeAtlasAdmission(selected).view,'slot-4');assert.equal(r.volumeAtlasAdmission(selected).activeMask,0x1fff);
   // One source claim only; a normal second Mini binding is the same entered
   // view, not a second handoff. Old selected renderer does not revive.
   assert.equal(ticket.claim(anchors[5]),null);
   h.panel.seq++;ticket.sync();assert.throws(()=>r.volumeAtlasAdmission(selected),/atlas admission/);
   h.panel.seq--;assert.equal(ticket.bind(f.scope,f.scope,f.single,()=>true),null);
  }
 });
 test(surface+' wrong source/target, stale lifecycle, full-record drift and failed current proof cannot mint or revive',async()=>{
  const r=await import(url),api=getApi(src,()=>Promise.resolve(r));
  for(const variant of ['partial','duplicate','other-pair','source-record','wrong-anchor','seq-skip','room','other-view','role','legacy','borrowed','registry','registry-aba','disconnect','hidden','delayed-visibility','pagehide','ancestor-aba','retirement','instance','shared-revision','browser-record','selected-current']){
   const f=fixture(variant==='shared-revision'),h=fake();let sourceLease=true;
   if(variant==='partial')f.presentation.volumeRosterComplete=false;
   if(variant==='duplicate')f.data.zones[1].visual_id=f.data.zones[0].visual_id;
   const t=api.psMiniAtlasHandoff(h.panel,f.data,f.presentation,()=>sourceLease);
   const primed=await t.prime();
   if(['partial','duplicate'].includes(variant)){assert.equal(primed,false);continue;}assert.equal(primed,true,variant);
   if(variant==='other-pair')f.data.zones[0].anchor='binary_sensor.other';
   if(variant==='source-record')f.presentation.record.assignments[0][1]=1;
   if(variant==='role'){h.panel.ha.user.is_admin=false;t.sync();h.panel.ha.user.is_admin=true;}
   if(variant==='legacy'){h.panel.ha.panelContract.legacy=true;t.sync();h.panel.ha.panelContract.legacy=false;}
   if(variant==='borrowed'){h.panel.ha.panelContract.borrowedOriginalOnly=true;t.sync();delete h.panel.ha.panelContract.borrowedOriginalOnly;}
   if(variant==='registry')h.panel.ha.areas={};
   if(variant==='registry-aba'){const prior=h.panel.ha.entities;h.panel.ha.entities=null;t.sync();h.panel.ha.entities=prior;}
   if(variant==='disconnect'){h.connection.connected=false;h.connection.dispatchEvent(new Event('disconnected'));h.connection.connected=true;}
   if(variant==='hidden'){h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));h.doc.hidden=false;}
   if(variant==='delayed-visibility')h.doc.dispatchEvent(new Event('visibilitychange'));
   if(variant==='pagehide')h.win.dispatchEvent(new Event('pagehide'));
   if(variant==='ancestor-aba')h.mutate();
   if(variant==='retirement')h.panel.nativeRetirementScopeCurrent=()=>false;
   const claim=t.claim(variant==='wrong-anchor'?'binary_sensor.foreign':anchors[4]);assert.equal(claim,t);
   h.panel.anchor=variant==='wrong-anchor'?'binary_sensor.foreign':anchors[4];h.panel.seq+=variant==='seq-skip'?2:1;
   if(variant==='room')h.panel.room='sub';if(variant==='other-view')h.panel.nativeView='rules';
   const entered=t.enter(h.panel.anchor,h.panel.seq);
   if(variant==='instance')f.scope.visual_instance_id='c'.repeat(64);
   if(variant==='shared-revision')f.scope.visual_slot_mapping.revision='c'.repeat(64);
   if(variant==='browser-record'){f.single.record={...f.record,assignments:f.record.assignments.map(([id,slot])=>[id,slot===0?1:slot===1?0:slot])};}
   const bound=t.bind(f.scope,f.scope,f.single,()=>variant!=='selected-current');
   assert.equal(bound,null,variant);
   if(!entered)assert.equal(t.sync(),false,variant);
  }
 });
 test(surface+' complete failed admission suppresses symbolic across repeated generic same-destination rereads',async()=>{
  const r=await import(url),api=getApi(src,()=>Promise.resolve(r)),h=fake({view:'brain'}),f=fixture();
  // Exercise the real Full prepare callback with a valid complete result but
  // a definitively tokenless original admission. A second grant is forbidden.
  const a=src.indexOf('  async showNativeBrain('),p=src.indexOf('        prepareAnatomy:async({signal,isCurrent})=>{',a),
    e=src.indexOf('        mountSceneCard:',p);assert(a>=0&&p>a&&e>p);
  const fn=new Function('psAttachVolumeAtlasRoster','data','pathAuthority','nativeConnection','miniAtlasRead',
    'let anatomyEpoch=0,anatomyOverview=null;return ({'+src.slice(p,e)+'}).prepareAnatomy;');
  let marked=0,captured=0;
  Object.assign(h.panel,{prepareNativeAnatomy:async()=>f.presentation,
   startMiniAtlasOffer(){marked++;return this.miniAtlasOffered=api.psMiniAtlasOfferedLineage?api.psMiniAtlasOfferedLineage(this):{current:()=>true,select:()=>true};},
   captureMiniAtlasHandoff(){captured++;throw Error('failed original cannot reissue');}});
  const prepare=fn.call(h.panel,async(p)=>({...p,volumeAtlasRequired:true}),f.data,()=>true,h.connection,{current:()=>true});
  const failed=await prepare.call(h.panel,{signal:new AbortController().signal,isCurrent:()=>true});
  assert.equal(failed.volumeAtlasToken,undefined);assert.equal(captured,0);
  assert.equal(marked,1,'known complete offer must be recorded before failed original admission');
  // Exercise actual selected showWorkspace entry, not a local imitation.
  const i=src.indexOf('  async showWorkspace({'),j=src.indexOf('    clearTimeout(this.workspaceLabelTimer);',i);
  assert(i>=0&&j>i);
  const enterView=new Function('PS_MINI_ATLAS_DENIED','return ({'+src.slice(i,j)+' return miniAtlasSelection;}}).showWorkspace;')(api.PS_MINI_ATLAS_DENIED??{bind:()=>null});
  h.panel.nativeZoneJumpBasis=()=>null;h.panel.setNativeWorkspaceView=view=>{h.panel.nativeView=view==='zones'?null:view;};
  h.panel.anchor=anchors[4];
  for(let n=0;n<3;n++){
   const denied=await enterView.call(h.panel);assert(denied,'generic retry must keep failed-complete offer denial '+n);
   assert.equal(denied.bind(f.scope,f.scope,{...f.single,symbolicAssignmentOnly:true},()=>true),null);
  }
  h.panel.anchor=anchors[5];assert.equal(await enterView.call(h.panel),null,'different destination may read its own fresh singleton');
  assert.equal(h.panel.miniAtlasOffered,null);
 });
 test(surface+' retired formerly complete offer remains deny-only on the second generic retry',async()=>{
  const r=await import(url),api=getApi(src,()=>Promise.resolve(r)),h=fake(),f=fixture();
  const i=src.indexOf('  async showWorkspace({'),j=src.indexOf('    clearTimeout(this.workspaceLabelTimer);',i);
  const enterView=new Function('PS_MINI_ATLAS_DENIED','return ({'+src.slice(i,j)+' return miniAtlasSelection;}}).showWorkspace;')(api.PS_MINI_ATLAS_DENIED??{bind:()=>null});
  h.panel.nativeZoneJumpBasis=()=>null;h.panel.setNativeWorkspaceView=view=>{h.panel.nativeView=view==='zones'?null:view;};
  h.panel.miniAtlasOffered=api.psMiniAtlasOfferedLineage?api.psMiniAtlasOfferedLineage(h.panel):{current:()=>true,select:()=>true};
  h.panel.anchor=anchors[4];
  h.panel.miniAtlasHandoff={adjacent:()=>true,retire(){},bind:()=>null};
  assert((await enterView.call(h.panel))?.bind()===null);
  assert((await enterView.call(h.panel))?.bind()===null,'second retry must not downgrade symbolic');
  h.panel.ha.user.id='new-owner';assert.equal(await enterView.call(h.panel),null,'actual owner exit clears denial');
  assert.equal(h.panel.miniAtlasOffered,null);
 });
 test(surface+' full read basis rejects pre-presentation registry and visibility ABA',async()=>{
  const r=await import(url),api=getApi(src,()=>Promise.resolve(r));
  for(const kind of ['registry','hidden','delayed-visibility','ancestor','role','contract']){
   const h=fake(),f=fixture(),basis=api.psMiniAtlasReadBasis(h.panel,h.panel.seq);assert(basis.current());
   if(kind==='registry'){const old=h.panel.ha.entities;h.panel.ha.entities=null;basis.current();h.panel.ha.entities=old;}
   if(kind==='hidden'){h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));h.doc.hidden=false;}
   if(kind==='delayed-visibility')h.doc.dispatchEvent(new Event('visibilitychange'));
   if(kind==='ancestor')h.mutate();
   if(kind==='role'){h.panel.ha.user.is_admin=false;basis.current();h.panel.ha.user.is_admin=true;}
   if(kind==='contract'){h.panel.ha.panelContract.legacy=true;basis.current();h.panel.ha.panelContract.legacy=false;}
   assert.equal(basis.current(),false);
   const offered=api.psMiniAtlasHandoff(h.panel,f.data,f.presentation,()=>true,null,basis.current);
   assert.equal(await offered.prime(),false);
  }
 });
 test(surface+' paused import and unused claim expire; owning App only exact current same-route shared hub',async()=>{
  const r=await import(url);let release;
  const held=new Promise(resolve=>{release=resolve;}),api=getApi(src,()=>held),f=fixture(),h=fake();
  const t=api.psMiniAtlasHandoff(h.panel,f.data,f.presentation,()=>true),pending=t.prime();
  h.panel.ha.user.is_admin=false;t.sync();h.panel.ha.user.is_admin=true;release(r);assert.equal(await pending,false);
  const a=getApi(src,()=>Promise.resolve(r)),unused=a.psMiniAtlasHandoff(h.panel,f.data,f.presentation,()=>true);
  assert(await unused.prime());unused.claim(anchors[4]);await Promise.resolve();assert.equal(unused.sync(),false);
  let joins=0,stops=0,live=true,retire;
  const watch=fn=>{joins++;retire=fn;return {current:()=>live,stop:()=>{stops++;}};};
  const house={current:()=>true};
  const app=fake({app:true,watch,house}),ft=fixture(true);
  const own=a.psMiniAtlasHandoff(app.panel,ft.data,ft.presentation,()=>true,house);
  assert(await own.prime());assert.equal(joins,1);assert(enter(own,app));
  const selected=own.bind(ft.scope,ft.scope,ft.single,()=>true);assert.equal(r.volumeAtlasAdmission(selected).view,'slot-4');
  live=false;retire();live=true;assert.throws(()=>r.volumeAtlasAdmission(selected),/atlas admission/);assert.equal(stops,1);
  const noWatch=fake({app:true,watch}),bad=a.psMiniAtlasHandoff(noWatch.panel,f.data,f.presentation,()=>true,{current:()=>false});
  assert.equal(await bad.prime(),false);assert.equal(joins,1);
  const direct=fake({app:true,view:'brain',watch}),blocked=a.psMiniAtlasHandoff(direct.panel,f.data,f.presentation,()=>true,house);
  assert.equal(await blocked.prime(),false);assert.equal(joins,1);
 });
}

test('owning App logical Mini continuation consumes existing confirmed physical registry hub only',async()=>{
 const ws=readFileSync(path.resolve(__dirname,'../pilotsuite/web/workspace.js'),'utf8'),start=ws.indexOf(' function createSharedRegistryWatch('),end=ws.indexOf(' async function nativeSocket(',start);
 assert(start>=0&&end>start);const create=new Function(ws.slice(start,end)+';return createSharedRegistryWatch;')();
 let starts=0,stops=0,invalidate;
 const hub=create(fn=>{starts++;invalidate=fn;return {ready:Promise.resolve(true),stop:()=>stops++};},()=>true);
 const house=hub.join(()=>{});assert(await house.ready);assert.equal(starts,1);
 const dir='../pilotsuite/web/app-panel',src=readFileSync(path.resolve(__dirname,dir,'zone-v27.js'),'utf8'),
  r=await import(pathToFileURL(path.resolve(__dirname,dir,'brain-anatomy-renderer-v1.js')).href);
 const h=fake({app:true,watch:fn=>hub.join(fn)}),f=fixture(),t=getApi(src,()=>Promise.resolve(r)).psMiniAtlasHandoff(h.panel,f.data,f.presentation,()=>true,house);
 assert(await t.prime());assert.equal(starts,1);house.stop();assert.equal(stops,0);
 assert(enter(t,h));const bound=t.bind(f.scope,f.scope,f.single,()=>true);assert.equal(r.volumeAtlasAdmission(bound).view,'slot-4');
 invalidate('entity_registry_updated',{});assert.equal(stops,1);assert.throws(()=>r.volumeAtlasAdmission(bound),/atlas admission/);
});
