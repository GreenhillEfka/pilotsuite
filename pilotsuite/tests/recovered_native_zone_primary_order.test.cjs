'use strict';
// Actual extracted native rich workspace initial attachment and device group loop.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'../..');
function fake(tag){
 return {tag,children:[],dataset:{},isConnected:true,parentNode:null,append(...nodes){for(const node of nodes){assert(!node.parentNode,'no reparent on initial attachment');node.parentNode=this;this.children.push(node)}},insertBefore(node,before){assert(!node.parentNode,'no reparent on initial attachment');const index=this.children.indexOf(before);assert(index>=0);node.parentNode=this;this.children.splice(index,0,node)},setAttribute(){}};
}
for(const [surface,file] of [['Native','custom_components/pilotsuite_single_action/zone.js'],['App mirror','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']]){
 const s=fs.readFileSync(path.join(repo,file),'utf8'),methodsStart=s.indexOf('  workspaceSection('),methodsEnd=s.indexOf('  mountWorkspaceJumps(',methodsStart),show=s.indexOf('  async showWorkspace('),end=s.indexOf('  sceneFavorites(',show);
 assert(methodsStart>0&&methodsEnd>methodsStart&&show>methodsEnd&&end>show);
 const Methods=new Function('document','return class {'+s.slice(methodsStart,methodsEnd)+'}')({createElement:fake});
 test(surface+' actual sections attach once in primary visual/keyboard order before passive content',()=>{
  const root=fake('shadow'),presence=fake('presence'),mini=fake('mini'),nav=fake('nav'),boundary=fake('comment'),context=fake('context'),sensors=fake('sensors'),rules=fake('rules');
  const calls=[],sync=()=>{};presence.classList={add:name=>assert.equal(name,'ps-zone-presence-first')};
  const ctx=Object.assign(new Methods(),{shadowRoot:root,workspaceZoneContext(a,d,r,o){calls.push('context');assert.deepEqual(o,{defer:true});return {context,presence};},
    mountWorkspaceLocationNav(){calls.push('nav');root.append(nav);},syncWorkspacePresence(){calls.push('presence');},
    mountNativeMiniBrain(){calls.push('mini');root.append(mini);return sync;}});
  const first=s.indexOf('      const overview=this.workspaceZoneContext(',show),last=s.indexOf('      const primarySection=',first);assert(first>show&&last>first);
  const attach=new Function('anchor','data','room','doc','seq','shared','miniOriginalAuthority','publishShortcuts','miniAtlasSelection',s.slice(first,last)+';return syncMiniControl;');
  assert.equal(attach.call(ctx,'binary_sensor.fixture',{},null,{createComment:()=>boundary},1,null,()=>true,null,null),sync);
  assert.deepEqual(calls,['context','nav','presence','mini']);assert.deepEqual(root.children,[nav,presence,context,boundary,mini]);
  root.append(sensors,rules);
  assert.equal(typeof ctx.workspacePrimaryControlSections,'function');const section=ctx.workspacePrimaryControlSections(boundary);
  const climate=section('Raumklima','climate',{grid:true}),quick=section('Schnellaktionen','quick',{hidden:true}),light=section('Licht','light',{grid:true}),switches=section('Schalter','switch',{grid:true}),fan=section('Lüftung','fan',{grid:true}),media=section('Mediengeräte','media-devices',{grid:true}),play=section('Wiedergabe','media',{hidden:true});
  const other=ctx.workspaceSection('Weitere Bedienung','other');
  assert.deepEqual(root.children,[nav,presence,context,quick.section,light.section,play.section,media.section,climate.section,switches.section,fan.section,boundary,mini,sensors,rules,other.section]);
  assert.equal(light.body.className,'device-grid');assert.equal(quick.section.hidden,true);

 });
 test(surface+' actual native default metrics are Lux, temperature, humidity, coverage by original identity',()=>{
  const first=s.indexOf('      const readouts=',show),last=s.indexOf('      if(readings.length)',first);assert(first>show&&last>first);
  const order=new Function('room','data',s.slice(first,last)+';return readings;');
  const humidity={kind:'humidity',value:55,entity:'sensor.h'},temperature={kind:'temperature',value:20,entity:'sensor.t'},
    zero={kind:'illuminance',value:0,entity:'sensor.lux'},secondLux={kind:'illuminance',value:4,entity:'sensor.lux2'},
    coverage={kind:'coverage',value:0,entity:'sensor.c'},unknown={kind:'illuminance',value:NaN,entity:'sensor.bad'},other={kind:'energy',value:8,entity:'sensor.other'};
  const readings=[coverage,humidity,zero,temperature,unknown,other,secondLux];Object.freeze(readings);
  assert.deepEqual(order(null,{readings}),[zero,secondLux,temperature,humidity,coverage]);
  const result=order(null,{readings});assert.equal(result[0],zero);assert.equal(result[1],secondLux);assert.equal(result[4],coverage);
  assert.deepEqual(order({}, {readings}),[]);assert.deepEqual(order(null,{readings:[]}),[]);
  assert.deepEqual(readings,[coverage,humidity,zero,temperature,unknown,other,secondLux]);
 });
 test(surface+' actual group loop keeps light/switch budget and separates same media roster once without new requests',()=>{
  const start=s.indexOf('      const groups=',show),stop=s.indexOf('      const vacuums=',start);assert(start>show&&stop>start);
  const all=[...Array.from({length:7},(_,i)=>'light.l'+i),...Array.from({length:3},(_,i)=>'switch.s'+i),'media_player.a','media_player.b','fan.f','input_boolean.h'].map(entity=>({entity,name:entity}));
  // The actual extracted loop closes over nativeGroupProjection declared above
  // it in showWorkspace. No projection keeps the legacy ordinary mounts; an
  // attempted projection with no current registry group keeps the independent
  // ordinary controls bound to their existing parent session instead.
  assert.match(s.slice(show,start),/const nativeGroupProjection=nativeGroupEligible\?/);
  // This group-only fixture deliberately has no admitted native registry.
  // Compile the actual preceding config-only factory as well, so passing
  // its new callback does not invent an authority or mask a stale slice.
  const captureStart=s.indexOf('    const mountedOriginalRegistryCurrent=',show),captureEnd=s.indexOf('    const habitusPreviewScope=',captureStart);
  const originalStart=s.indexOf('      const unavailableOriginal=row=>{',captureEnd),originalEnd=s.indexOf('      const thermostats=',originalStart);
  assert(show<captureStart&&captureStart<captureEnd&&captureEnd<originalStart&&originalStart<originalEnd&&originalEnd<start);
  assert(s.slice(captureEnd,originalStart).includes('reportEntities=this.ha?.entities,'));
  const configSource=s.slice(captureStart,captureEnd)+'const reportEntities=this.ha?.entities;\n'+s.slice(originalStart,originalEnd);
  for(const nativeGroupProjection of [null,Promise.resolve(null)]){
  let ordinaryParentCurrent=true;const mounted=[],sections=[],mediaCalls=[],fallbacks=[],finders=[],cardGuards=[];
  const section=(title,kind,options)=>{const container=fake('section'),body=fake('body');container.append(body);sections.push({title,kind,options,container,body});return {section:container,body};};
  const ctx={seq:1,offline:false,ha:{panelContract:{legacy:false}},workspaceSection:section,createWorkspaceDeviceControl(anchor,row,current,options){assert(current());mounted.push(row.entity);cardGuards.push({entity:row.entity,current,options});return {...fake('card'),embedded:{entity:row.entity}};},mountWorkspaceDeviceFinder(section,title,rows){finders.push([title,rows.length]);},mountWorkspaceMediaCards(anchor,rows,_parent,_seq,_room,_initial,_shared,_authority,configOnly){assert.equal(typeof configOnly,'function');assert.deepEqual(rows.map(row=>configOnly(row)),[null,null]);mediaCalls.push(rows.map(x=>x.entity));return new Set(['media_player.a']);}};
  const env={data:{members:all},inRoom:()=>true,shown:new Set(),document:{createElement:fake},primarySection:section,room:null,anchor:'binary_sensor.fixture',seq:1,device:null,shared:null,miniOriginalAuthority:()=>true,shortcuts:null,compact:{primary:new Map(),secondary:new Set()},nativeAdmitted:new Map(),groupedOwner:new Map(),nativeGroupProjection,nativeGroupOrdinaryCurrent:()=>!nativeGroupProjection||ordinaryParentCurrent,ctx,controlRow:(_,row)=>fallbacks.push(row.entity)};
  new Function(...Object.keys(env),s.slice(s.indexOf('function psWorkspaceDeviceCollisionRows('),s.indexOf('function psZoneGlyph()'))+'return (function(){let openedDevice=false;'+configSource+s.slice(start,stop)+'}).call(ctx)')(...Object.values(env));
  assert.deepEqual(sections.map(x=>x.kind),['light','switch','media-devices','fan','other']);
  assert.equal(sections.find(x=>x.kind==='fan').options.grid,true);assert.equal(sections.find(x=>x.kind==='fan').title,'Lüftung');assert.deepEqual(mediaCalls,[['media_player.a','media_player.b']]);assert.deepEqual(fallbacks,['media_player.b','input_boolean.h']);assert.deepEqual(finders,[['Licht',7],['Schalter und Steckdosen',3]]);
  assert.deepEqual(mounted,[...Array.from({length:6},(_,i)=>'light.l'+i),'switch.s0','switch.s1','fan.f']);
  assert.equal(env.shown.size,all.length);
  const ordinaryCards=cardGuards.filter(row=>/^(light|switch)\./.test(row.entity));assert.equal(ordinaryCards.length,8);
  for(const row of ordinaryCards)assert.deepEqual(row.options,{requireState:false,openDetails:true,...(nativeGroupProjection?{guardParent:true}:{})});
  // In the registry-only fallback above, the captured ordinary parent is
  // still valid; retiring that parent separately must now revoke all old
  // light/switch guards for the attempted-projection case without changing
  // the existing mount budget or inventing a guard in the no-projection case.
  assert(ordinaryCards.every(row=>row.current()));ordinaryParentCurrent=false;
  assert(ordinaryCards.every(row=>row.current()===!nativeGroupProjection));
  assert.deepEqual(cardGuards.filter(row=>row.entity==='fan.f').map(row=>row.options),[{guardParent:true,requireState:false,openDetails:true}]);
  }
 });
 test(surface+' actual ventilation grouping keeps the real budget, duplicate/legacy fallbacks and no authority change',()=>{
  const start=s.indexOf('      const groups=',show),stop=s.indexOf('      const vacuums=',start);assert(start>show&&stop>start);
  const members=['fan.a','fan.b','fan.c','fan.d','fan.e','fan.duplicate','fan.duplicate','input_boolean.h'].map(entity=>({entity,name:entity}));
  for(const legacy of [false,true]){
   const sections=[],mounted=[],fallbacks=[],focus=[];
   const section=(title,kind,options)=>{const container=fake('section'),body=fake('body');container.append(body);sections.push({title,kind,options,container,body});return {section:container,body};};
   const ctx={seq:1,offline:false,ha:{panelContract:{legacy}},workspaceSection:section,createWorkspaceDeviceControl(anchor,row,current,options){assert.equal(anchor,'binary_sensor.fixture');assert.equal(current(),true);assert.deepEqual(options,{guardParent:true,requireState:false,openDetails:true});mounted.push(row.entity);return {...fake('card'),embedded:{entity:row.entity},focus(opts){focus.push([row.entity,opts]);}};}};
   const env={data:{members},inRoom:()=>true,shown:new Set(),document:{createElement:fake},primarySection:section,room:null,anchor:'binary_sensor.fixture',seq:1,device:'fan.a',shared:null,miniOriginalAuthority:()=>true,shortcuts:null,compact:{primary:new Map(),secondary:new Set()},nativeAdmitted:new Map(),groupedOwner:new Map(),nativeGroupOrdinaryCurrent:()=>true,ctx,controlRow:(_,row)=>fallbacks.push(row.entity)};
   new Function(...Object.keys(env),s.slice(s.indexOf('function psWorkspaceDeviceCollisionRows('),s.indexOf('function psZoneGlyph()'))+'return (function(){let openedDevice=false;'+s.slice(start,stop)+'}).call(ctx)')(...Object.values(env));
   if(legacy){assert.deepEqual(sections.map(x=>x.kind),['other']);assert.deepEqual(mounted,[]);assert.deepEqual(fallbacks,members.map(x=>x.entity));assert.deepEqual(focus,[]);}
   else{assert.deepEqual(sections.map(x=>x.kind),['fan','other']);assert.equal(sections[0].title,'Lüftung');assert.equal(sections[0].options.grid,true);assert.deepEqual(mounted,['fan.a','fan.b','fan.c','fan.d']);assert.deepEqual(fallbacks,['fan.e','fan.duplicate','fan.duplicate','input_boolean.h']);assert.deepEqual(focus,[['fan.a',{preventScroll:true}]]);}
   assert.equal(env.shown.size,7);
  }
 });

}
for(const [surface,file] of [['Native','custom_components/pilotsuite_single_action/zone.js'],['App mirror','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']])test(surface+' actual Mini control jump reaches media-only new primary section and retains old gates',()=>{
 const s=fs.readFileSync(path.join(repo,file),'utf8'),start=s.indexOf('          embeddedZoneControlTarget:(id,kind=null)=>{'),end=s.indexOf('          onManualMode:',start);assert(start>=0&&end>start);
 let active=true;const data={presence:'on'},anchor='binary_sensor.fixture',heading={},section={dataset:{psSection:'media-devices'},hidden:false,children:[{}, {childElementCount:1}],getClientRects:()=>[{}],querySelector:x=>x==='h2'?heading:null};
 const owner={shadowRoot:{querySelectorAll:()=>[section]}};
 const target=new Function('anchor','current','data','return ({'+s.slice(start,end)+'}).embeddedZoneControlTarget;').call(owner,anchor,()=>active,data);
 // The arrow closes over the actual method owner's this.
 assert.equal(target(anchor),heading);
 section.dataset.psSection='media';assert.equal(target(anchor),heading);section.dataset.psSection='fan';assert.equal(target(anchor),heading);section.dataset.psSection='media-devices';
 section.hidden=true;assert.equal(target(anchor),null);section.hidden=false;
 section.children[1].childElementCount=0;assert.equal(target(anchor),null);section.children[1].childElementCount=1;
 section.getClientRects=()=>[];assert.equal(target(anchor),null);section.getClientRects=()=>[{}];
 assert.equal(target('binary_sensor.foreign'),null);data.presence='unknown';assert.equal(target(anchor),null);data.presence='on';active=false;assert.equal(target(anchor),null);
});

for(const [surface,file] of [['Native','custom_components/pilotsuite_single_action/zone.js'],['App mirror','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']])test(surface+' actual Mini return only targets an existing visible shared parent section, with no App fallback',()=>{
 const s=fs.readFileSync(path.join(repo,file),'utf8'),start=s.indexOf('          embeddedZoneControlTarget:(id,kind=null)=>{'),end=s.indexOf('          onManualMode:',start);assert(start>=0&&end>start);
 let active=true;const data={presence:'on'},anchor='binary_sensor.fixture',heading={},card={hidden:false,getClientRects:()=>[{}]},section={hidden:false,getClientRects:()=>[{}],querySelector:x=>x==='h2'?heading:null,querySelectorAll:x=>x==='[data-ps-shared-service]'?[card]:[]};
 const owner={shadowRoot:{querySelectorAll:()=>[],querySelector:x=>x==='[data-ps-section="shared-service"]'?section:null}};
 const fn=new Function('anchor','current','data','appBrain','return ({'+s.slice(start,end)+'}).embeddedZoneControlTarget;');
 const target=fn.call(owner,anchor,()=>active,data,false);assert.equal(target(anchor),null);assert.equal(target(anchor,'shared-originals'),heading);
 assert.equal(fn.call(owner,anchor,()=>active,data,true)(anchor,'shared-originals'),null);
 card.hidden=true;assert.equal(target(anchor,'shared-originals'),null);card.hidden=false;section.hidden=true;assert.equal(target(anchor,'shared-originals'),null);section.hidden=false;
 assert.equal(target('binary_sensor.other','shared-originals'),null);data.presence='unknown';assert.equal(target(anchor,'shared-originals'),null);data.presence='on';active=false;assert.equal(target(anchor,'shared-originals'),null);
});
