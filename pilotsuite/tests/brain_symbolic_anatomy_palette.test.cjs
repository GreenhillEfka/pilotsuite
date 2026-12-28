'use strict';
// Exact source contracts for symbolic assignment only, never a renderer or HA
// grant/runtime proof. All imports below are existing static metadata helpers.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'../..');
const cut=(s,a,b)=>{const first=s.indexOf(a),last=s.indexOf(b,first);assert(first>=0&&last>first,'missing exact '+a);return s.slice(first,last);};
const id='registry:'+'a'.repeat(32),other='registry:'+'b'.repeat(32),unknown='registry:'+'c'.repeat(32),
 anchor='binary_sensor.fixture',otherAnchor='binary_sensor.other',unknownAnchor='binary_sensor.unknown',revision='c'.repeat(64),instance='e'.repeat(64);
const record={schema:1,meshRevision:'hra-exterior-v1.3-z13-quadric-v1',assignments:[[id,0],[other,1]]};
const rows=[{anchor,visual_id:id,name:'Fixture'},{anchor:otherAnchor,visual_id:other,name:'Andere'},{anchor:unknownAnchor,visual_id:unknown,name:'Unbelegt'}];
const palette=[[anchor,'#66b0f3'],[otherAnchor,'#24b6a6'],[unknownAnchor,'#8291a8']],presenceSlots=[[anchor,0],[otherAnchor,1]];
const envelope={schema:'pilotsuite/anatomy-shared/1',scope:instance,status:'ready',revision,record};
const data={zones:rows,visual_instance_id:instance,visual_slot_mapping:envelope};
const selectedData={visual_id:id,visual_instance_id:instance,visual_slot_mapping:{...envelope,record:{...record,assignments:[[id,0]]}}};
const prior={record,visualIds:[id,other,unknown],palette,presenceSlots,source:'shared',revision,volumeRosterComplete:false,overviewCurrent:()=>true};
for(const [surface,dir,brainName,zoneName,slotName,prefName] of [
 ['Native','custom_components/pilotsuite_single_action','native_brain.js','zone.js','brain_anatomy_slots.js','brain_anatomy_preferences.js'],
 ['App','pilotsuite/pilotsuite/web/app-panel','brain-v7.js','zone-v27.js','brain-anatomy-slots-v1.js','brain-anatomy-preferences-v1.js']
]){
 const read=name=>fs.readFileSync(path.join(repo,dir,name),'utf8'),brain=read(brainName),zoneSrc=read(zoneName);
 const source=cut(zoneSrc,'async function psAttachVolumeAtlasRoster(','class PilotSuiteAction');
 const makeProducer=loader=>new Function('loadRenderer',source.replace("import('./brain-anatomy-renderer-v1.js')",'loadRenderer()')+';return {psAttachVolumeAtlasRoster,psSelectedBrainAnatomy,PS_SYMBOLIC_SLOT_HUES};')(loader);
 const helper=cut(brain,'function brainSymbolicAssignmentEntries(','// Local presentation continuity only:');
 const entries=new Function(helper+';return brainSymbolicAssignmentEntries;')();
 const marked={...prior,volumeAtlasRequired:true,symbolicAssignmentOnly:true};
 const unavailable={source:'shared-unavailable',record:null,visualIds:[],palette:rows.map(row=>[row.anchor,'#8291a8']),overviewCurrent:()=>true};
 const selected={record,selectedVisualId:id,selectedColor:palette[0][1],source:'shared',revision,volumeAtlasRequired:true,symbolicAssignmentOnly:true};
 test(surface+' explicit partial producer vs failed/offered complete volume, exact selected scope',async()=>{
  let imports=0;const api=makeProducer(async()=>{imports++;throw Error('complete renderer unavailable');});
  const canonical=JSON.parse(read('brain-anatomy-segments-v1.json')).map(row=>row.color);assert.deepEqual(api.PS_SYMBOLIC_SLOT_HUES,canonical);assert(Object.isFrozen(api.PS_SYMBOLIC_SLOT_HUES));
  const partial=await api.psAttachVolumeAtlasRoster(prior,()=>true,()=>true);assert.equal(partial.symbolicAssignmentOnly,true);assert.equal(partial.volumeAtlasRequired,true);assert.equal(imports,0);assert(!Object.hasOwn(partial,'volumeAtlasToken'));
  const failed=await api.psAttachVolumeAtlasRoster({...prior,volumeRosterComplete:true,symbolicAssignmentOnly:true},()=>true,()=>true);
  assert.equal(imports,1);assert.equal(failed.volumeAtlasRequired,true);assert(!Object.hasOwn(failed,'symbolicAssignmentOnly'));assert(!Object.hasOwn(failed,'volumeAtlasToken'));
  for(const input of [{...prior,volumeAtlasToken:{}},{...prior,volumeAtlasBind:()=>null},{...prior,record:null},{...prior,volumeRosterComplete:undefined},{...prior,presenceSlots:[]},{...prior,source:'shared-unavailable'},{...prior,palette:[[anchor,palette[1][1]],[otherAnchor,palette[0][1]],palette[2]]}]){
   const next=await api.psAttachVolumeAtlasRoster({...input,symbolicAssignmentOnly:true},()=>true,()=>true);assert.equal(next.volumeAtlasRequired,true);assert(!Object.hasOwn(next,'symbolicAssignmentOnly'));assert(!Object.hasOwn(next,'volumeAtlasToken'));
  }
  const neutral=await api.psAttachVolumeAtlasRoster(unavailable,()=>true,()=>true);assert.equal(neutral.symbolicUnavailableOnly,true);assert(!Object.hasOwn(neutral,'symbolicAssignmentOnly'));
  const retiredNeutral=await api.psAttachVolumeAtlasRoster({...unavailable,volumeAtlasToken:{}},()=>true,()=>true);assert(!Object.hasOwn(retiredNeutral,'symbolicUnavailableOnly'));
  assert.equal(await api.psAttachVolumeAtlasRoster(prior,()=>false,()=>true),null);assert.equal(imports,1);
  assert.deepEqual(api.psSelectedBrainAnatomy(data,selectedData,anchor,partial,()=>true),selected);
  assert.equal(api.psSelectedBrainAnatomy(data,selectedData,anchor,{...partial,palette:[[anchor,palette[1][1]],[otherAnchor,palette[0][1]],palette[2]]},()=>true),null);
  const none=api.psSelectedBrainAnatomy(data,selectedData,anchor,failed,()=>true);assert(none);assert(!Object.hasOwn(none,'symbolicAssignmentOnly'));
  assert.equal(api.psSelectedBrainAnatomy(data,selectedData,anchor,partial,()=>false),null);
  assert.equal(api.psSelectedBrainAnatomy(data,{...selectedData,visual_slot_mapping:{...selectedData.visual_slot_mapping,revision:'d'.repeat(64)}},anchor,partial,()=>true),null);
 });
 test(surface+' exact symbolic known assignments, unassigned neutral, no token or invalid scope',()=>{
  assert.deepEqual(entries(marked,rows),palette);assert.deepEqual(entries(selected,null,anchor),[[anchor,palette[0][1]]]);
  const neutral={...unavailable,volumeAtlasRequired:true,symbolicUnavailableOnly:true};
  assert.deepEqual(entries(neutral,rows),unavailable.palette);assert.equal(entries(neutral,null,anchor),null);
  for(const invalid of [{...neutral,volumeAtlasToken:{}},{...neutral,record},{...neutral,symbolicAssignmentOnly:true},{...neutral,palette}])assert.equal(entries(invalid,rows),null);
  // One old opaque reserved tombstone is allowed in an existing record but
  // cannot make another currently unassigned zone a known colour.
  assert.deepEqual(entries({...marked,record:{...record,assignments:[...record.assignments,['area:old-zone',8]]}},rows),palette);
  for(const invalid of [{...marked,symbolicAssignmentOnly:false},{...marked,volumeAtlasToken:{}},{...marked,volumeAtlasBind:()=>null},{...marked,volumeRosterComplete:true},{...marked,revision:null},
   {...marked,source:'shared-unavailable'},{...marked,visualIds:[id,other]},{...marked,visualIds:[id,id,unknown]},{...marked,presenceSlots:[[anchor,undefined],[otherAnchor,1]]},
   {...marked,presenceSlots:[[anchor,1],[otherAnchor,0]]},{...marked,presenceSlots:[[anchor,0],[unknownAnchor,1]]},
   {...marked,palette:[[anchor,palette[0][1]],[otherAnchor,palette[1][1]],[unknownAnchor,palette[0][1]]]},{...marked,palette:[[anchor,'#8291a8'],palette[1],palette[2]]},
   {...marked,palette:[[anchor,palette[1][1]],[otherAnchor,palette[0][1]],palette[2]]},{...marked,record:{...record,assignments:[[id,0],[other,0]]}}])assert.equal(entries(invalid,rows),null);
  assert.equal(entries(marked,[rows[0],{...rows[1],visual_id:id},rows[2]]),null);
  assert.equal(entries(selected,null,'light.fixture'),null);
  assert.equal(entries({...selected,selectedVisualId:unknown},null,anchor),null);
  assert.equal(entries({...selected,volumeAtlasToken:{}},null,anchor),null);
  assert.equal(entries({...selected,volumeRosterComplete:true},null,anchor),null);
  assert.equal(entries({...selected,selectedColor:palette[1][1]},null,anchor),null);
  assert.equal(entries({...selected,selectedColor:'#123456'},null,anchor),null);
  const canonical=JSON.parse(read('brain-anatomy-segments-v1.json')).map(row=>row.color);
  for(let i=0;i<13;i++){
   const actual={...selected,record:{...record,assignments:[[id,i]]},selectedColor:canonical[i]};
   assert.deepEqual(entries(actual,null,anchor),[[anchor,canonical[i]]]);
   for(let j=0;j<14;j++)if(i!==j)assert.equal(entries({...actual,selectedColor:canonical[j]},null,anchor),null);
  }
 });
 test(surface+' exact selected-only producer proves current singleton, shared no storage/call',async()=>{
  const slotSource=read(slotName).replaceAll('export ','');
  const slots=new Function(slotSource+';return {reconcileZoneSlots,readZoneSlot};')();
  const prefParts=read(prefName).split('export async function loadBrainAnatomySegments(');assert.equal(prefParts.length,2);
  const prefSource=prefParts[0].replace(/^import .*?;\n/m,'').replaceAll('export ','');
  const pref=new Function('reconcileZoneSlots','readZoneSlot',prefSource+';return {readSharedAnatomyMapping,createBrowserAnatomyPreferences};')(slots.reconcileZoneSlots,slots.readZoneSlot);
  const segments=JSON.parse(read('brain-anatomy-segments-v1.json'));let assets=0,live=true;
  const method=cut(zoneSrc,'  async prepareNativeAnatomy(','  createWorkspaceDeviceControl(')
   .replace("import('./brain-anatomy-preferences-v1.js')",'Promise.resolve(pref)').replace("import('./brain-anatomy-slots-v1.js')",'Promise.resolve(slotModule)').replace("import('./brain-anatomy-slots-v1.js')",'Promise.resolve(slotModule)');
  const pin=cut(zoneSrc,'const PS_SYMBOLIC_SLOT_HUES=','// Reuse only the exact already-confirmed overview assignment');
  const actualMethod=new Function('pref','slotModule',pin+';return ({'+method+'}).prepareNativeAnatomy;');
  const prepared={...pref,loadBrainAnatomySegments:async()=>{assets++;return segments;}};
  const run=actualMethod(prepared,slots);
  const host={ha:{user:{id:'fixture',is_admin:true},connection:{connected:true},panelContract:{legacy:false}},ownerDocument:{defaultView:{get localStorage(){throw Error('shared must not read local storage');}}}};
  const actual=await run.call(host,selectedData,()=>live);assert(actual);assert.equal(actual.symbolicAssignmentOnly,true);assert.equal(actual.volumeAtlasRequired,true);assert(!Object.hasOwn(actual,'volumeAtlasToken'));
  assert.deepEqual(entries(actual,null,anchor),[[anchor,palette[0][1]]]);assert.equal(assets,1);
  live=false;assert.equal(await run.call(host,selectedData,()=>live),null);assert.equal(assets,1);
  live=true;assert.equal(await run.call(host,{...selectedData,visual_id:unknown},()=>live),null);
  const swapped=actualMethod(prepared,{...slots,readZoneSlot(...args){const result=slots.readZoneSlot(...args);return {...result,color:segments[1].color};}});
  assert.equal(await swapped.call(host,selectedData,()=>live),null,'selected producer must match its immutable canonical slot hue');
 });
 const state=cut(brain,'  let anatomyPreparation=null,','  const tagDisplays=[];');
 const mini=cut(brain,'  function restoreMiniAnatomy(deviceReturn=null){','  const denseScopeCurrentForInventory=');
 const methods=cut(brain,'    showMiniAnatomy(presentation,current){','    dispose(){');
 const match=cut(brain,'export function brainSelectedAnatomyMatches(','function brainCurrentPathPairs(').replace('export function','function');
 const build=(presentation,{embedded=false}={})=>{
  const log=[],paletteLog=[],notes=[],stage={dataset:{}},view={dataset:{brainLevel:'overview'},isConnected:true,hidden:false},doc={hidden:false,visibilityState:'visible'};
  if(embedded)stage.dataset.anatomyMini='true';
  let active=true,release=null,change;
  const owner=()=>active,withOwner=p=>({...p,overviewCurrent:owner});
  const node=()=>({hidden:false,isConnected:true,textContent:'',setAttribute(){},remove(){this.isConnected=false;}});
  const status=node(),box={checked:true,addEventListener(_type,callback){change=callback;}};
  const scene={anatomyRenderer:null,setAnatomicalSurface(flag,callback){log.push(flag);if(flag)callback('fallback');else{this.anatomyRenderer=null;delete stage.dataset.anatomyUnderlay;delete stage.dataset.anatomyAnchored;}}};
  const scope={zone:{key:anchor},selectedDevice:null,scopedDevices:[],scopedConcrete:new Set()};
  const prepareAnatomy=()=>presentation==='held'?new Promise(resolve=>{release=p=>resolve(withOwner(p));}):Promise.resolve(withOwner(presentation));
  const mapActions={append(note){notes.push(note);},querySelector(){return notes.find(note=>note.isConnected)??null;}};
  const code=helper+match+state+mini+';return {methods:{'+methods+'},syncSymbolicAssignment,clearSymbolicPaint,retireSymbolicAssignment,restoreMiniAnatomy,prior:()=>overviewSymbolic,binding:()=>miniAnatomy,paint:()=>symbolicPaint};';
  const api=new Function('rows','anatomyCheckbox','anatomyStatus','view','doc','stage','scene','embedded','zone','mapActions','elem','prepareAnatomy','applyAnatomicalPalette','onOverviewAnatomySettled','brainRetainSelectedAtlas','cameraScope','selectedDevice','scopedDevices','scopedConcrete','refreshActivePaths','presenceArrival','withdrawDenseCoverage','finishDeviceListFocus','deepCameras',code)
   (rows,box,status,view,doc,stage,scene,embedded,scope.zone,mapActions,node,prepareAnatomy,p=>paletteLog.push(p),()=>{},()=>false,null,null,[],new Set(),()=>{},{clear(){}},()=>{},()=>{},new Map());
  return {api,log,paletteLog,notes,stage,view,doc,box,status,change:()=>change(),setActive:v=>{active=v;},release:p=>release(p)};
 };
 test(surface+' actual overview symbolic branch paints current palette only, no atlas claims; stale or failed offered stays neutral',async()=>{
  const f=build(marked);await f.change();assert.deepEqual(f.log,[false]);assert.deepEqual(f.paletteLog,[palette]);assert.deepEqual(f.stage.dataset,{});assert(!f.box.checked);
  assert.match(f.status.textContent,/Symbolische Karte; keine räumliche Atlaszuordnung/);assert(f.api.prior());assert.equal(f.api.paint().level,'overview');
  f.setActive(false);f.api.syncSymbolicAssignment();assert.equal(f.api.prior(),null);assert.equal(f.api.paint(),null);assert.equal(f.paletteLog.at(-1),null);assert(f.status.hidden);
  f.setActive(true);f.api.syncSymbolicAssignment();assert.equal(f.paletteLog.at(-1),null,'observed owner loss cannot recover by ABA');
  for(const invalid of [{...marked,volumeAtlasToken:{}},{...marked,volumeRosterComplete:true},{...marked,record:null}]){
   const f=build(invalid);await f.change();assert.deepEqual(f.log,[false]);assert.deepEqual(f.paletteLog,[null]);assert.equal(f.api.prior(),null);
  }
  const unavailableView=build({...unavailable,volumeAtlasRequired:true,symbolicUnavailableOnly:true});await unavailableView.change();
  assert.deepEqual(unavailableView.log,[false]);assert.deepEqual(unavailableView.paletteLog,[unavailable.palette]);assert.deepEqual(unavailableView.stage.dataset,{});
  assert.match(unavailableView.status.textContent,/Gemeinsame Zuordnung nicht bestätigt · neutrale symbolische Karte/);unavailableView.setActive(false);unavailableView.api.syncSymbolicAssignment();assert.equal(unavailableView.paletteLog.at(-1),null);
  const offered=build({...marked,symbolicAssignmentOnly:false,volumeRosterComplete:true});await offered.change();
  assert.deepEqual(offered.log,[true]);assert.deepEqual(offered.paletteLog,[null]);assert.equal(offered.api.prior(),null,'failed offered atlas cannot get symbolic colour');
  const late=build('held'),work=late.change();late.view.dataset.brainLevel='zone';late.release(marked);await work;
  assert.deepEqual(late.log,[]);assert.deepEqual(late.paletteLog,[]);assert.equal(late.api.prior(),null);
  const stale=build('held'),pending=stale.change();stale.setActive(false);stale.release(marked);await pending;
  assert.deepEqual(stale.log,[false]);assert.deepEqual(stale.paletteLog,[null]);
  // Explicit utility retirement while the owner DOM still exists is not an
  // invitation to reapply an earlier pending colour/geometry result.
  const retired=build('held'),lateUtility=retired.change();retired.api.methods.pauseCameras();retired.release(marked);await lateUtility;
  assert.deepEqual(retired.log,[]);assert.deepEqual(retired.paletteLog,[]);assert.equal(retired.api.prior(),null);assert.equal(retired.api.paint(),null);
 });
 test(surface+' actual selected symbolic Mini/Full retain no geometry, clear on level or owner retirement',async()=>{
  const full=build(marked);await full.change();full.api.clearSymbolicPaint();full.view.dataset.brainLevel='zone';
  assert.equal(full.api.methods.showZoneAnatomy(selected,()=>true),true);
  assert.deepEqual(full.log,[false,false]);assert.deepEqual(full.paletteLog.at(-1),[[anchor,palette[0][1]]]);assert.deepEqual(full.stage.dataset,{});assert.equal(full.api.binding().result,'symbolic');assert.equal(full.api.binding().renderer,null);
  assert.match(full.notes.at(-1).textContent,/Symbolische Karte; keine räumliche Atlaszuordnung/);
  full.view.dataset.brainLevel='device';full.api.syncSymbolicAssignment();full.api.restoreMiniAnatomy();assert.equal(full.paletteLog.at(-1),null);assert.equal(full.notes.at(-1).isConnected,false);
  full.view.dataset.brainLevel='zone';full.api.restoreMiniAnatomy();assert.deepEqual(full.paletteLog.at(-1),[[anchor,palette[0][1]]]);
  full.doc.hidden=true;full.api.syncSymbolicAssignment();assert.equal(full.api.binding(),null);assert.equal(full.api.prior(),null);assert.equal(full.paletteLog.at(-1),null);
  full.doc.hidden=false;full.api.restoreMiniAnatomy();assert.equal(full.paletteLog.at(-1),null);
  const mini=build(marked,{embedded:true});mini.view.dataset.brainLevel='zone';let current=true;
  mini.api.methods.showMiniAnatomy(selected,()=>current);assert.deepEqual(mini.log,[false]);assert.deepEqual(mini.paletteLog,[[[anchor,palette[0][1]]]]);assert.deepEqual(mini.stage.dataset,{anatomyMini:'true'},'existing Mini capability is not an admitted atlas flag');
  current=false;mini.api.syncSymbolicAssignment();assert.equal(mini.api.binding(),null);assert.equal(mini.paletteLog.at(-1),null);
  current=true;mini.api.restoreMiniAnatomy();assert.equal(mini.paletteLog.at(-1),null);
  mini.api.methods.showMiniAnatomy({...selected,volumeAtlasToken:{}},()=>true);assert.equal(mini.api.binding(),null);assert.equal(mini.paletteLog.at(-1),null);assert(mini.log.every(value=>value===false));
  const pulse=cut(brain,'  function paintSelectedSegmentProof(','  function resetActivePaths(){'),values=[];
  new Function('scene','view','zone','miniAnatomy',pulse+'paintSelectedSegmentProof(true);')({setSelectedCurrentPath:v=>values.push(v)},{isConnected:true,hidden:false,dataset:{brainLevel:'zone'}},{key:anchor},{anchor,presentation:selected,current:()=>true});assert.deepEqual(values,[false]);
 });

 test(surface+' symbolic selected projection admits its exact known hue despite other unknown/duplicate/overflow rows; full offered and drift remain denied',async()=>{
  let imports=0;const api=makeProducer(async()=>{imports++;throw Error('no complete renderer in symbolic route');});
  const permutations=[
   {items:[rows[0],rows[1],{...rows[2],visual_id:null}],ids:[id,other],assign:record.assignments},
   {items:[rows[0],rows[1],{...rows[2],visual_id:other}],ids:[id],assign:[[id,0]]},
   {items:[...rows,...Array.from({length:16},(_,i)=>({anchor:'binary_sensor.extra_'+i,name:'Fixture',visual_id:'registry:'+(100+i).toString(16).padStart(32,'0')}))],ids:[id,other,unknown,...Array.from({length:16},(_,i)=>'registry:'+(100+i).toString(16).padStart(32,'0'))],assign:record.assignments}
  ];
  for(const {items,ids,assign} of permutations){
   const rec={...record,assignments:assign};
   const byId=new Map(assign),colors=['#66b0f3','#24b6a6'];
   const priorInput={...prior,record:rec,visualIds:ids,palette:items.map(row=>[row.anchor,ids.includes(row.visual_id)&&byId.has(row.visual_id)?colors[byId.get(row.visual_id)]:'#8291a8']),
     presenceSlots:items.flatMap(row=>ids.includes(row.visual_id)&&byId.has(row.visual_id)?[[row.anchor,byId.get(row.visual_id)]]:[])};
   const sourceData={...data,zones:items,visual_slot_mapping:{...envelope,record:rec}};
   const partial=await api.psAttachVolumeAtlasRoster(priorInput,()=>true,()=>true);
   assert.equal(partial.symbolicAssignmentOnly,true);assert.deepEqual(entries(partial,items),priorInput.palette);
   const actual=api.psSelectedBrainAnatomy(sourceData,selectedData,anchor,partial,()=>true);assert(actual,'known selected identity must keep its own current admitted symbolic hue');
   assert.equal(actual.symbolicAssignmentOnly,true);assert.deepEqual(entries(actual,null,anchor),[[anchor,palette[0][1]]]);assert(!Object.hasOwn(actual,'volumeAtlasToken'));
   const select=(zones,proof=partial,scope=selectedData,current=()=>true)=>api.psSelectedBrainAnatomy({...sourceData,zones},scope,anchor,proof,current);
   assert.equal(select([...items,{anchor:'binary_sensor.dup_a',name:'Duplicate',visual_id:id}]),null,'selected duplicate is never admitted');
   assert.equal(select([{...items[0],visual_id:null},...items.slice(1)]),null,'selected missing ID');
   assert.equal(select([...items,{...items[0],visual_id:unknown}]),null,'duplicate current anchor');
   assert.equal(select([...items,{anchor:'light.foreign',visual_id:null}]),null,'invalid current anchor');
   assert.equal(select(items,{...partial,visualIds:[...ids,'registry:'+'f'.repeat(32)]}),null,'foreign projected ID');
   assert.equal(select(items,{...partial,visualIds:[...ids,id]}),null,'duplicate projected ID');
   if(ids.length>1)assert.equal(select(items,{...partial,visualIds:ids.filter(x=>x!==id)}),null,'missing selected ID');
   assert.equal(select(items,partial,{...selectedData,visual_instance_id:'f'.repeat(64)}),null,'instance drift');
   assert.equal(select(items,partial,{...selectedData,visual_slot_mapping:{...selectedData.visual_slot_mapping,revision:'f'.repeat(64)}}),null,'shared revision drift');
   assert.equal(select(items,partial,selectedData,()=>false),null,'current owner loss');
   assert.equal(select(items,{...partial,overviewCurrent:()=>false}),null,'prior owner loss');
   const offered={...partial,volumeRosterComplete:true,volumeAtlasToken:{}};
   // Existing complete branch may return a tokenless ordinary result for a
   // structurally complete small roster; it must never be symbolic.
   const denied=select(items,offered);assert(!denied||denied.symbolicAssignmentOnly!==true);
  }
  assert.equal(imports,0,'no geometry load or new read in partial selection');
 });
}
