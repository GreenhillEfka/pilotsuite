const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/stock-brain.js'),'utf8');
const inventory=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/stock-habitus-inventory.js'),'utf8');
const uri=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const lib=import(uri(src.replace(/^import (?!.*stock-habitus-inventory).*;$/gm,'').replace('./stock-habitus-inventory.js',uri(inventory))));
test('stock activity uses the inventory scale even below one percent, never implies intensity on a lost reading',async()=>{
 const {stockActivitySnapshot:snapshot}=await lib,id='light.low';
 const cases=[['on',1,'Ein · <1 %'],['on',2,'Ein · <1 %'],['on',3,'Ein · 1 %'],['on',255,'Ein · 100 %'],
   ['off',1,'Aus'],['unknown',1,'Unbekannt'],['unavailable',2,'Unbekannt'],['on',1,'Unbekannt',{restored:true}],
   ['on',2,'Unbekannt',{assumed_state:true}],['on',0,'Ein'],['on',256,'Ein'],['on','1','Ein'],['on',undefined,'Ein']];
 const actual=cases.map(([state,brightness,,flags])=>{
  const row={entity_id:id,state,attributes:{brightness,...flags}};
  const shown=snapshot({[id]:row},id);assert.equal(snapshot([row],id),shown);return shown;
 });
 assert.deepEqual(actual,cases.map(row=>row[2]));
 assert.equal(snapshot({},id),null);
});
test('stock overview markers and full list reserve natural names before qualifying duplicate labels',async()=>{
 const {stockBrainNodes}=await lib,model=require('../pilotsuite/web/workspace-model.js');
 const rows=['Büro','Bu\u0308ro','Büro (binary_sensor.a)'].map((name,i)=>({name,id:'binary_sensor.'+'abc'[i],presence:'off'}));
 const data=stockBrainNodes(rows,null,model);
 for(const list of [data.markers,data.all]){
  assert.deepEqual(list.map(row=>row.name),['Büro (binary_sensor.a) #2','Bu\u0308ro (binary_sensor.b)','Büro (binary_sensor.a)']);
  assert.deepEqual(list.map(row=>row.id),rows.map(row=>row.id));
 }
});
test('stock map caps visible markers, preserves full scope list and projects no causal edges',async()=>{
 const {stockBrainNodes}=await lib;
 const zones=Array.from({length:35},(_,i)=>({id:'binary_sensor.zone_'+i,name:i===0?'Zone 0\u00a0ZONENPRÄSENZ\u00a0':'Zone '+i,presence:'on',
  members:Array.from({length:36},(_,j)=>({id:'light.member_'+i+'_'+j,name:'Licht '+j,state:'off',private:'excluded'}))}));
 const root=stockBrainNodes(zones);
 assert.equal(root.markers.length,30);
 assert.equal(root.all.length,35);
 assert.equal(root.all[0].name,'Zone 0');
 assert.equal(root.all[0].id,'binary_sensor.zone_0');
 assert.equal(zones[0].name,'Zone 0\u00a0ZONENPRÄSENZ\u00a0');
 const zone=stockBrainNodes(zones,'binary_sensor.zone_34');
 assert.equal(zone.markers.length,30);
 assert.equal(zone.all.length,36);
 assert.ok(zone.all.every(row=>row.id.startsWith('light.member_34_')));
 assert.doesNotMatch(JSON.stringify(zone),/private|edge|cause/);
 assert.equal(stockBrainNodes(zones,'binary_sensor.invalid').scope,'missing');
});

// Direct App stock atlas is a presentation-only consumer of a bounded,
// immutable roster lease. Exercise the exact same shipped slot/token modules;
// intercept only packaged asset loading to avoid any browser or network.
const panel=path.join(__dirname,'../pilotsuite/web/app-panel');
const moduleSource=file=>fs.readFileSync(path.join(panel,file),'utf8');
const slotsModule=import(uri(moduleSource('brain-anatomy-slots-v1.js')));
const rendererModule=import(uri(moduleSource('brain-anatomy-renderer-v1.js')));
const segments=JSON.parse(moduleSource('brain-anatomy-segments-v1.json'));
test('stock renderer and search preserve distinct qualified zone suffixes past 160 characters',()=>{
 const source=moduleSource('brain-v7.js');
 const clean=source.slice(source.indexOf('  const clean=[];const seen=new Set();',source.indexOf('export function mountNativeBrain(')),source.indexOf('  const overviewSearch='));
 const search=source.slice(source.indexOf('export function brainSearchCandidates('),source.indexOf('export function brainOverviewSearchCandidates('));
 const rows=['a','b'].map(s=>({anchor:'binary_sensor.'+'k'.repeat(30)+s}));
 for(const row of rows)row.name='M'.repeat(128)+' ('+row.anchor+')';
 assert.equal(rows[0].name.length,176);
 assert.equal(rows[0].name.slice(0,160),rows[1].name.slice(0,160));
 const names=rows.map(row=>row.name);
 assert.deepEqual(new Function('rows',clean+'return clean.map(row=>row.label);')(rows),names);
 const hits=new Function('rows',search.replace('export function','function')+'return brainSearchCandidates(rows);')(rows);
 assert.deepEqual(hits.map(hit=>[hit.label,hit.zoneName]),names.map(name=>[name,name]));
});
test('stock zone label delivery repaints exact marker, names and crumb, without remounting or changing another title',()=>{
 const source=moduleSource('brain-v7.js');
 const part=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);assert(i>=0&&j>i,a);return source.slice(i,j);};
 const render=part('  function updateZoneLabels(','  function refreshOverviewPresence(');
 const bind=part('      const renameZone=', '    }\n    refreshSearch();');
 const key='binary_sensor.a',row={key,label:'Flur'},pin={dataset:{zonePresence:'on'},firstChild:{},setAttribute(k,v){this[k]=v;}};
 const label={},control=()=>({setAttribute(k,v){this[k]=v;}}),zoom=control(),operate=control(),reveal=control();
 const view={isConnected:true},title={textContent:'Zonenkarte: Flur'},crumb={isConnected:true},focus={textContent:'Flur'};
 const peers={row,pin,li:{},zoneText:label,zoom,operate,reveal,occupancy:{textContent:'Anwesend'},currentPath:{},
  view,title,zoneCrumb:crumb,focusName:focus,clean:[row],overviewRows:new Map(),searchKey:s=>s,brainSearchRomanized:s=>s};
 const api=new Function(...Object.keys(peers),'let qualifiedName=row.label,focusedZone=row,zone=null,searches=0;const refreshSearch=()=>searches++;'+bind+render+
   'return {updateZoneLabels,select(){zone=row;overviewRows.clear();},searches:()=>searches};')(...Object.values(peers));
 const update=name=>api.updateZoneLabels(new Map([[key,name]]));
 update('Büro');
 assert.equal(pin.firstChild.nodeValue,'Büro');assert.equal(pin.dataset.brainZoneName,'Büro');assert.equal(pin.title,'Büro · Anwesend');
 assert.equal(label.nodeValue,'Büro');assert.equal(focus.textContent,'Büro');assert.equal(zoom['aria-label'],'In Büro zoomen');
 assert.equal(operate['aria-label'],'Büro bedienen');assert.equal(reveal['aria-label'],'Büro auf Karte zeigen');
 update('Büro');assert.equal(api.searches(),1);assert.equal(peers.overviewRows.get(key).pin,pin);
 api.select();title.textContent='Zonenkarte: Büro';update('Bad');assert.equal(crumb.nodeValue,'Bad');assert.equal(title.textContent,'Zonenkarte: Bad');
 title.textContent='Gerätekarte: Tür';update('Küche');assert.equal(crumb.nodeValue,'Küche');assert.equal(title.textContent,'Gerätekarte: Tür');
 view.isConnected=false;update('Alt');assert.equal(row.label,'Küche');assert.equal(crumb.nodeValue,'Küche');
});
const exactSelectedMatches=()=>{
 const raw=moduleSource('brain-v7.js');
 const start=raw.indexOf('export function brainSelectedAnatomyMatches('),end=raw.indexOf('function brainCurrentPathPairs(',start);
 assert(start>=0&&end>start,'missing exact selected presentation matcher');
 return new Function(raw.slice(start,end).replace('export function ','function ')+'return brainSelectedAnatomyMatches;')();
};
async function atlasFixture({metadata=null,rendererOverride=null}={}){
 const start=src.indexOf('export function createDirectStockBrainAnatomy('),end=src.indexOf('const watchMs=',start);
 assert(start>=0&&end>start,'missing direct stock anatomy presentation');
 const slots=await slotsModule,renderer=rendererOverride??await rendererModule;
 const replacements=['preferences','slots','renderer'];
 let body=src.slice(start,end).replace('export function ','function ');
 for(const [i,name] of ['brain-anatomy-preferences-v1.js','brain-anatomy-slots-v1.js','brain-anatomy-renderer-v1.js'].entries()){
  const entry="import('./app-panel/"+name+"')";
  assert.equal(body.split(entry).length,2,'exact packaged loader '+name);
  body=body.replace(entry,"load('"+replacements[i]+"')");
 }
 const loads=[];
 const api=new Function('load',body+'return createDirectStockBrainAnatomy;')(name=>{
  loads.push(name);
  if(name==='preferences')return Promise.resolve({loadBrainAnatomySegments:metadata??(()=>Promise.resolve(segments))});
  return Promise.resolve(name==='slots'?slots:renderer);
 });
 let owner=true,physical=true;
 const lease=()=>owner;
 const zones=Object.freeze(Array.from({length:13},(_,i)=>Object.freeze({id:'binary_sensor.zone_'+i,name:'Zone '+i,
  visual_id:'registry:'+i.toString(16).padStart(32,'0'),presence:i===1?'unknown':'off'})));
 const publication=(z=zones,completeRoster=true,current=lease)=>Object.freeze({status:'current',zones:z,completeRoster,current});
 return {api,renderer,zones,lease,publication,loads,local:()=>physical,setOwner:v=>owner=v,setPhysical:v=>physical=v};
}
const prepare=controller=>controller.prepareAnatomy({isCurrent:()=>true});
const denied=value=>{assert.equal(value.volumeAtlasRequired,true);assert.equal(Object.hasOwn(value,'volumeAtlasToken'),false);};
test('direct complete stock roster uses real R48 overview and exact selected same source slot, not a native envelope',async()=>{
 const f=await atlasFixture(),c=f.api(f.publication(),f.local),full=await prepare(c);
 assert.equal(full.source,'browser-session');assert.equal(full.revision,null);
 assert.equal(full.volumeRosterComplete,true);assert.equal(full.presenceSlots.length,13);
 assert.equal(new Set(full.presenceSlots.map(row=>row[1])).size,13);
 assert.equal(f.renderer.volumeAtlasAdmission(full).view,'overview');
 assert.equal(f.renderer.volumeAtlasAdmission(full).activeMask,0x1fff);
 assert.deepEqual(f.loads,['preferences','slots','renderer']);
 assert.equal(Object.hasOwn(full,'visual_instance_id'),false);
 assert.equal(Object.hasOwn(full,'visual_slot_mapping'),false);
 assert.equal(Object.hasOwn(full,'activePaths'),false);
 // Presence is not injected by geometry. The fresh State projection has
 // changed values but the exact same current roster lease and identities.
 const changed=Object.freeze(f.zones.map(row=>Object.freeze({...row,presence:'on'})));
 const fresh=f.publication(changed),selected=c.selectedAnatomy(fresh,'binary_sensor.zone_4',()=>true);
 assert(selected);assert(exactSelectedMatches()(full,selected,'binary_sensor.zone_4'));
 assert.equal(f.renderer.volumeAtlasAdmission(selected).view,'slot-4');
 assert.equal(f.loads.length,3,'selected binds the same token; no asset or HA read by the producer');
 c.clearSelection();assert.throws(()=>f.renderer.volumeAtlasAdmission(selected),/atlas admission/);
 assert.equal(f.renderer.volumeAtlasAdmission(full).view,'overview');
});
test('a valid count alone, partial, missing, empty, overflow, ambiguous, malformed or inherited publication cannot issue any token',async()=>{
 const f=await atlasFixture(),z=f.zones;
 const sparse=[...z];delete sparse[4];Object.freeze(sparse);const inherited=Object.freeze(Object.assign(Object.create({completeRoster:true}),{status:'current',zones:z,current:f.lease}));
 const bad=[f.publication(z,false),f.publication(z,'true'),f.publication(Object.freeze([])),
  f.publication(Object.freeze([...z,Object.freeze({...z[0],id:'binary_sensor.extra'})])),
  f.publication(Object.freeze([z[0],z[0],...z.slice(2)])),
  f.publication(Object.freeze([z[0],Object.freeze({...z[1],visual_id:z[0].visual_id}),...z.slice(2)])),
  f.publication(Object.freeze([Object.freeze({...z[0],visual_id:'area:a'}),...z.slice(1)])),
  f.publication(Object.freeze([{...z[0]},...z.slice(1)])),f.publication([...z]),f.publication(sparse),
  Object.freeze({status:'unavailable',zones:z,completeRoster:true,current:f.lease}),
  inherited,Object.freeze({status:'current',zones:z,current:f.lease}),
  Object.freeze({status:'current',zones:z,completeRoster:true,get current(){throw Error('getter');}})];
 for(const p of bad){const c=f.api(p,f.local);denied(await prepare(c));assert.equal(c.selectedAnatomy(p,z[0].id,()=>true),null);}
 assert.equal(f.loads.length,0,'no geometry modules on incomplete or unverified roster');
 assert.equal(sparse.length,13);
});
test('different stock owner with identical IDs, foreign selected identity and changed roster cannot bind old overview',async()=>{
 const f=await atlasFixture(),p=f.publication(),c=f.api(p,f.local),full=await prepare(c);
 assert.equal(f.renderer.volumeAtlasAdmission(full).view,'overview');
 const sameButForeign=f.publication(f.zones,true,()=>true);
 const wrong=Object.freeze([Object.freeze({...f.zones[0],visual_id:'registry:'+'f'.repeat(32)}),...f.zones.slice(1)]);
 for(const request of [[sameButForeign,f.zones[0].id,()=>true],[f.publication(wrong),f.zones[0].id,()=>true],
  [p,'binary_sensor.foreign',()=>true],[p,f.zones[0].id,()=>false],[f.publication(f.zones,false),f.zones[0].id,()=>true]]){
  assert.equal(c.selectedAnatomy(...request),null);
 }
 const bound=c.selectedAnatomy(p,f.zones[0].id,()=>true);assert(bound);
 assert.equal(f.renderer.volumeAtlasAdmission(bound).view,'slot-0');
 c.retire();assert.throws(()=>f.renderer.volumeAtlasAdmission(full),/atlas admission/);
 assert.throws(()=>f.renderer.volumeAtlasAdmission(bound),/atlas admission/);
});
test('owner and view withdrawals and late preparation cannot revive the old stock geometry lease',async()=>{
 const f=await atlasFixture(),p=f.publication(),c=f.api(p,f.local),full=await prepare(c);
 const child=c.selectedAnatomy(p,f.zones[0].id,()=>true);assert(child);
 const admission=f.renderer.volumeAtlasAdmission(full);
 f.setOwner(false);assert.equal(admission.current(),false);f.setOwner(true);
 assert.equal(admission.current(),false);denied(await prepare(c));assert.equal(c.selectedAnatomy(p,f.zones[1].id,()=>true),null);
 const newPublication=f.publication(f.zones,true,()=>true),fresh=f.api(newPublication,f.local),validFull=await prepare(fresh);assert.equal(f.renderer.volumeAtlasAdmission(validFull).view,'overview');
 let selectedCurrent=true;const selected=fresh.selectedAnatomy(newPublication,f.zones[2].id,()=>selectedCurrent);
 const selectedLease=f.renderer.volumeAtlasAdmission(selected);selectedCurrent=false;assert.equal(selectedLease.current(),false);selectedCurrent=true;
 assert.equal(selectedLease.current(),false);
 f.setPhysical(false);assert.equal(fresh.current(),false);f.setPhysical(true);denied(await prepare(fresh));
 let release,started;
 const reached=new Promise(ok=>started=ok),held=new Promise(ok=>release=ok);
 const g=await atlasFixture({metadata:()=>{started();return held;}}),once=g.api(g.publication(),g.local);
 const late=prepare(once);await reached;g.setOwner(false);release(segments);
 denied(await late);g.setOwner(true);denied(await prepare(once));
});
test('overlapping or aborted current UI preparation cannot overwrite new geometry and cannot create an orphan selection',async()=>{
 let release,started,reads=0;
 const reached=new Promise(ok=>started=ok),held=new Promise(ok=>release=ok);
 const f=await atlasFixture({metadata:()=>++reads===1?(started(),held):Promise.resolve(segments)});
 const p=f.publication(),c=f.api(p,f.local),first=prepare(c);await reached;
 const second=await prepare(c);assert.equal(f.renderer.volumeAtlasAdmission(second).view,'overview');
 release(segments);denied(await first);
 const selected=c.selectedAnatomy(p,f.zones[1].id,()=>true);assert(selected);
 assert.equal(f.renderer.volumeAtlasAdmission(selected).view,'slot-1');
 const abort=new AbortController();abort.abort();
 denied(await c.prepareAnatomy({signal:abort.signal,isCurrent:()=>true}));
 assert.equal(c.selectedAnatomy(p,f.zones[1].id,()=>true),null);
 assert.throws(()=>f.renderer.volumeAtlasAdmission(second),/atlas admission/);
 assert.throws(()=>f.renderer.volumeAtlasAdmission(selected),/atlas admission/);
});


// Direct mount source controls. These run the actual adapter with a controlled
// renderer import boundary; WebGL pixels, pointer gestures and stock dialogs
// remain the isolated real-browser acceptance, not mocked successes.
const directMountAssert=require('node:assert/strict');
const directMountTest=require('node:test');
const directMountSource=require('node:fs').readFileSync(require('node:path').join(__dirname,'../pilotsuite/web/stock-brain.js'),'utf8');
let readings;
test.before(async()=>{readings=await import(uri(inventory));});
const directDeviceLayout=(()=>{
  const start=inventory.indexOf('const directPlanOwn='),end=inventory.indexOf('const directDeviceLayoutKey=',start);
  const identity=inventory.match(/^ const entityId=[^\n]+;$/m)?.[0];
  directMountAssert.ok(identity&&start>=0&&end>start,'exact stock inventory device layout source');
  return new Function(identity+'\n'+inventory.slice(start,end).replace('export function directStockDeviceLayout','function directStockDeviceLayout')+'\nreturn directStockDeviceLayout;')();
})();
const directCameraBinder=(()=>{
  const a=inventory.indexOf('function directStockCameraCardVisible('),b=inventory.indexOf('// Optional owner-projected device grouping:',a);
  const identity=inventory.match(/^ const entityId=[^\n]+;$/m)?.[0];
  directMountAssert.ok(identity&&a>=0&&b>a,'exact shared stock camera/member binder');
  return new Function(identity+'\n'+inventory.slice(a,b).replace('export function bindDirectStockMemberActions','function bindDirectStockMemberActions')+
    '\nreturn bindDirectStockMemberActions;')();
})();
function directMountFixture({sensorHistory=false,readStockText=null,cameraMode=null,cameraObserver=true,count=13,complete=true,hold=false,initial=null,ambiguous=false,deferGeometry=false,ruleMode=false,factsEnabled=false,traceEnabled=false,
  running=false,holdFacts=false,holdTrace=false,foreignFacts=false,foreignTrace=false,enforceCustody=false,eligibility='allow',configureRoster=null,focusLights=0,currentEffect=false,motionRead=null,overviewRules=false,overviewMode='cross',miniMode=false,miniFocus=true,acceptOpen=true,holdMiniMetadata=false,takeInitialCameraPose=null,takeReturnPose=null,terminalViewRemoval=false,onRendererDispose=null,memberLabelLayout=null,textStatusNodes=false}={}){
  const A=ruleMode?'binary_sensor.room_a':'binary_sensor.direct_zone_0',B=ruleMode?'binary_sensor.room_b':'binary_sensor.direct_zone_1',
    light=ruleMode?'light.room_a':'light.direct_light',sensor='sensor.direct_sensor',rule='automation.room_rule';
  const data=Array.from({length:count},(_,i)=>({id:'binary_sensor.direct_zone_'+i,tag:'tag'+i,name:'Zone '+i,
    visual_id:'registry:'+String(i).padStart(32,'0'),presence:i===0?'on':'off',
    members:i===0?[{id:light,name:'Lampe',state:'on',unit:'',numeric:null,brightnessPct:57},
      {id:sensor,name:'Temperatur',state:'20.5',unit:'°C',numeric:'20.5',brightnessPct:null}]:
      i===1?[{id:light,name:'Lampe',state:'on',unit:'',numeric:null,brightnessPct:57}]:[]}));
  if(focusLights)data[0].members=Array.from({length:focusLights},(_,i)=>({...data[0].members[0],id:'light.lamp_'+i,name:'Lampe '+(i+1)}));
  if(ambiguous)data[1].visual_id=data[0].visual_id;
  configureRoster?.(data,{A,B,light,sensor});
  let snapshots=0,publicationReads=0,eligibilityProbe=null;
  let live=true,lease=()=>{snapshots++;return live;},leaseForeign=false,delivery,loadReady,active=true,factsAlive=true,resolveFacts,resolveTrace,rawFacts=null,rawReceipt=null;
  let factCustody=null,traceCustody=null,effectFixture=null;
  const clock={wall:Date.now(),mono:1000};let timerId=0;const localTimers=new Map();
  if(ruleMode){
    // Use the exact independently tested trace fixture definitions; only move
    // their clock origin to the local at-read test time. No real HA claim.
    const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'stock_brain_trace_projection.test.cjs'),'utf8');
    const start=source.indexOf("const anchor='binary_sensor.room_a'"),end=source.indexOf("test('actual reached finished",start);
    directMountAssert(start>=0&&end>start,'missing exact trace fixtures');
    const body=source.slice(start,end).replace("const now=Date.parse('2026-12-27T00:00:10Z')",'const now=Date.now()');
    let f;
    if(currentEffect){
      const a=source.indexOf('function liveFixture(',end),b=source.indexOf('const exactLivePairs=',a);
      directMountAssert(a>=0&&b>a);
      effectFixture=new Function('crossZone',body.replace('const now=Date.now()','const now=Math.floor(Date.now()/1000)*1000')+source.slice(a,b)+'\nreturn liveFixture({wait:!crossZone,crossZone});')(overviewRules);
      f=effectFixture;
    }else f=new Function('running',body+"\nreturn running?fixture(waitConfig(),{...initial(),'action/0':waiting()},{running:true}):fixture();")(running);
    data[0].id=A;data[0].tag='label_a';data[1].id=B;data[1].tag='label_b';
    const snapshot=id=>({id,name:id,state:'on',unit:'',numeric:null,brightnessPct:null});
    data[0].members=currentEffect?effectFixture.args()[0].zones[0].members.map(row=>({...snapshot(row.id),state:row.state})):f.publication.zones[0].members.map(row=>snapshot(row.id));data[1].members=currentEffect?(overviewRules?effectFixture.args()[0].zones[1].members.map(row=>({...snapshot(row.id),state:row.state})):[]):[snapshot(light)];
    if(overviewRules&&overviewMode!=='same'){
      data[0].members=data[0].members.filter(row=>row.id!==light||overviewMode==='shared-output');
      if(overviewMode==='shared-rule')data[1].members.push(snapshot(rule));
    }
    rawFacts={...f.facts,publicationCurrent:lease,current:()=>factsAlive&&(!enforceCustody||factCustody?.receiptCurrent()===true)};delete rawFacts.traceRead;
    if(foreignFacts)rawFacts.anchor='binary_sensor.foreign';
    rawReceipt={...f.read,publicationCurrent:lease,factsCurrent:rawFacts.current,current:()=>factsAlive&&(!enforceCustody||traceCustody?.receiptCurrent()===true)};
    if(foreignTrace)rawReceipt.runId='f'.repeat(32);
    if(effectFixture)rawReceipt.readCurrentEffect=effectFixture.readEffect;
  }
  const calls={mini:[],openFull:[],focusDevices:[],labels:[],poseArrival:[],mount:0,watch:0,stop:0,dispose:0,prepare:0,clear:0,retire:0,updates:[],drill:[],anatomy:[],selectedOffers:[],location:[],select:[],original:[],control:[],facts:[],trace:[],factsCustody:[],traceCustody:[],eligibility:[],configure:[],runs:[],clearRun:0,effects:[],observedActivity:[],activityClears:0,overviewPairs:[],waiting:[]};
  const freeze=rows=>Object.freeze({status:'current',completeRoster:complete,current:leaseForeign?()=>true:lease,
    zones:Object.freeze(rows.map(zone=>Object.freeze({...zone,members:Object.freeze(zone.members.map(row=>Object.freeze({...row})))})))});
  let mutation=null,records=[];
  // Only the explicit status-custody tests need actual-style Text child
  // identity and characterData records. Keep all existing inert fixtures.
  class T{
    constructor(doc,text){this.ownerDocument=doc;this.nodeType=3;this.parentNode=null;this.value=text;}
    get textContent(){return this.value;}
    set textContent(value){if(this.value!==value){this.value=value;if(mutation&&this.parentNode)records.push({type:'characterData',target:this,removedNodes:[]});}}
    getRootNode(){return this.parentNode?this.parentNode.getRootNode():this;}
    get isConnected(){return this.getRootNode()===this.ownerDocument;}
    contains(node){return node===this;}
    remove(){if(!this.parentNode)return;const p=this.parentNode;p.textChildren.splice(p.textChildren.indexOf(this),1);this.parentNode=null;if(mutation)records.push({type:'childList',target:p,removedNodes:[this]});}
  }
  class E extends EventTarget{
    constructor(doc,tag='div'){super();this.ownerDocument=doc;this.tagName=tag;this.localName=tag;this.nodeType=1;this.parentNode=null;this.children=[];this.textChildren=textStatusNodes&&tag==='p'?[]:null;this.hidden=false;this.textContent='';this.listeners=new Map();this.attributes=new Map();this.dataset={};}
    get childNodes(){return this.textChildren?[...this.textChildren,...this.children]:undefined;}
    get textContent(){return this.textChildren?this.childNodes.map(child=>child.textContent).join(''):this.textValue;}
    set textContent(value){if(!this.textChildren){this.textValue=value;return;}for(const child of this.childNodes)child.remove();if(value)this.append(new T(this.ownerDocument,value));}
    addEventListener(type,fn,options){super.addEventListener(type,fn,options);this.listeners.set(type,fn);}
    removeEventListener(type,fn,options){super.removeEventListener(type,fn,options);if(this.listeners.get(type)===fn)this.listeners.delete(type);}
    get isConnected(){return this.getRootNode()===this.ownerDocument;}
    get firstElementChild(){return this.children[0]??null;}
    getClientRects(){return this.isConnected&&!this.hidden?[{width:20,height:20}]:[];}
    getBoundingClientRect(){return this.rect??{width:20,height:20,top:0,bottom:20,left:0,right:20};}
    closest(selector){for(let n=this;n&&n!==this.ownerDocument;n=n.parentNode)if(n.hidden||n.getAttribute('aria-hidden')==='true')return n;return null;}
    getRootNode(){return this.parentNode?this.parentNode.getRootNode():this;}
    remove(){if(!this.parentNode)return;const p=this.parentNode;p.children.splice(p.children.indexOf(this),1);this.parentNode=null;if(mutation)records.push({type:'childList',target:p,removedNodes:[this]});}
    append(...items){for(const node of items){node.remove();if(node.nodeType===3){(this.textChildren??=[]).push(node);}else this.children.push(node);node.parentNode=this;}}
    replaceChildren(...items){for(const node of this.childNodes??[...this.children])node.remove();this.append(...items);}
    insertBefore(node,ref){node.remove();this.children.splice(this.children.indexOf(ref),0,node);node.parentNode=this;}
    contains(node){return node===this||(this.childNodes??this.children).some(child=>child.contains(node));}
    querySelectorAll(selector){const result=[];for(const child of this.children){if(child.tagName===selector)result.push(child);result.push(...child.querySelectorAll(selector));}return result;}
    setAttribute(key,value){this.attributes.set(key,String(value));}
    getAttribute(key){return this.attributes.get(key)??null;}
    focus(){this.ownerDocument.activeElement=this;}
  }
  const doc=new E(null,'#document');doc.ownerDocument=doc;doc.hidden=false;doc.visibilityState='visible';doc.createElement=tag=>new E(doc,tag);doc.createTextNode=value=>new T(doc,value);
  doc.defaultView=new EventTarget();doc.defaultView.HTMLElement=E;
  if(motionRead)doc.defaultView.PilotSuiteWorkspaceModel=require('../pilotsuite/web/workspace-model.js');
  if(memberLabelLayout)doc.defaultView.PilotSuiteNativeHabitusLayout=memberLabelLayout;
  doc.defaultView.innerWidth=320;doc.defaultView.innerHeight=640;doc.defaultView.getComputedStyle=node=>({visibility:node.hidden?'hidden':'visible',display:node.hidden?'none':'block'});
  const cameraObservers=[],cameraCalls=[],cameraOrder=[];
  if(cameraMode&&cameraObserver)doc.defaultView.IntersectionObserver=class{
    constructor(callback,options){this.callback=callback;this.options=options;this.nodes=[];this.stopped=false;cameraObservers.push(this);}
    observe(node){this.nodes.push(node);}
    disconnect(){this.stopped=true;cameraOrder.push('disconnect');}
  };
  doc.defaultView.MutationObserver=class{constructor(fn){mutation=fn;}observe(){}takeRecords(){const found=records;records=[];return found;}disconnect(){mutation=null;records=[];}};
  const page=doc.createElement('main'),host=doc.createElement('section'),foreign=doc.createElement('section');doc.append(page,foreign);page.append(host);
  const known={atlasReady:!deferGeometry,metadataReady:!deferGeometry,pose:Object.freeze({yaw:30,pitch:5,distance:5,panX:.1,panY:-.1})};let resolveMiniMetadata;
  const api={
    showZone(...args){calls.drill.push(args);known.view.replaceChildren();known.view.dataset.brainLevel='zone';known.options.onLevelChange('zone');},
    showZoneAnatomy(token,current){calls.anatomy.push([token,current]);return true;},
    showMiniAnatomy(token,current){calls.mini.push([token,current]);},
    zoneCameraReturn(anchor,visual,take){
      assert.equal(anchor,A);assert.equal(visual,data[0].visual_id);
      if(take){known.restore=take;return;}
      return ()=>known.pose;
    },
    captureMiniZoneCameraPose(anchor){return known.view.dataset.brainLevel==='zone'&&anchor===A?known.pose:null;},
    prepareMiniZoneCameraArrival(anchor,pose){calls.poseArrival.push(['prepare',anchor,pose]);return ()=>{calls.poseArrival.push(['before',anchor]);return ()=>{calls.poseArrival.push(['after',anchor,known.view.dataset.brainLevel]);return true;};};},
    updateZoneLabels(labels){calls.labels.push([...labels]);},
    captureFailedDrillOverview(){return known.atlasReady&&known.view?.dataset.brainLevel==='overview'?{exactFixtureWitness:true}:null;},
    showConfiguredRule(anchor,entity){calls.configure.push([anchor,entity]);known.view.dataset.brainLevel='rule';known.options.onLevelChange('rule');return true;},
    showRun(anchor,live,row){calls.runs.push([anchor,live,row]);known.historical=row;known.options.onLevelChange('rule');},
    historicalSelectionCurrent(anchor,row){return known.view.dataset.brainLevel==='rule'&&known.historical===row;},
    refreshCurrentStockEffect(){known.effect=known.options.readCurrentStockEffect(A,rule);calls.effects.push(known.effect);},
    refreshCurrentStockWaiting(){known.waiting=known.options.readCurrentStockWaiting(A,rule);calls.waiting.push(known.waiting);},
    clearRun(){calls.clearRun++;const had=known.historical;known.historical=null;if(had&&known.view.dataset.brainLevel==='rule')known.options.onLevelChange('rule');},
    updateSensors(states){calls.updates.push(states);},refreshOverviewRuleLink(){calls.overviewPairs.push(known.options.readOverviewRulePair?.());},showObservedOverviewActivity(anchors,current){calls.observedActivity.push({anchors,current});},clearObservedOverviewActivity(){calls.activityClears++;},dispose(){calls.dispose++;if(miniMode||terminalViewRemoval)known.view.remove();onRendererDispose?.({doc,host,foreign,view:known.view,surface:known.surface});}
  };
  const loader=()=>new Promise(resolve=>{loadReady=()=>resolve({mountNativeBrain(surface,rows,options){
    calls.mount++;known.surface=surface;known.rows=rows;known.options=options;known.view=doc.createElement('section');known.view.dataset.brainLevel='overview';surface.append(known.view);if(miniMode)options.onLevelChange('overview');return api;
  }});if(!hold)loadReady();});
  const anatomyFactory=(publication,current)=>({
    current:()=>publication.completeRoster&&publication.zones.length>=1&&publication.zones.length<=13&&new Set(publication.zones.map(row=>row.visual_id)).size===publication.zones.length&&current(),
    prepareAnatomy(options){calls.prepare++;if(!miniMode)return null;known.prepareOptions=options;
      if(holdMiniMetadata)return new Promise(resolve=>{resolveMiniMetadata=()=>resolve({volumeAtlasToken:true});});
      return Promise.resolve({volumeAtlasToken:true});},
    selectedAnatomy(p,anchor,selectedCurrent){
      calls.selectedOffers.push(anchor);
      if(known.metadataReady&&publication.completeRoster&&publication.zones.length>=1&&publication.zones.length<=13&&new Set(publication.zones.map(row=>row.visual_id)).size===publication.zones.length&&p.current===publication.current&&selectedCurrent())return {testOnlyToken:anchor,selectedVisualId:p.zones.find(row=>row.id===anchor).visual_id};
      return null;
    },
    clearSelection(){calls.clear++;},retire(){calls.retire++;}
  });
  const facade={panelContract:{mode:'stock',appDirect:true},connection:{get connected(){return live;}},user:Object.freeze({id:'fixture-actor',is_admin:true}),
    ...(sensorHistory?{directStockSensorHistory:true}:{}),
    readDirectStockPublication(){snapshots++;publicationReads++;return freeze(data);},
    watchDirectStockPublication(onChange,onRetire){calls.watch++;delivery={onChange,onRetire};return {stop(){calls.stop++;}};},
    callWS(){throw Error('direct mount must never send a WS command');},
    mountDirectStockControl(args){calls.control.push(args);args.preAdoption=args.isCurrent();return doc.createElement('div');},
    openDirectStockOriginal(args){calls.original.push(args);return Promise.resolve('opened');}
  };
  if(cameraMode&&cameraMode!=='missing')facade.mountDirectStockCamera=args=>{
    const node=doc.createElement('section'),preview=doc.createElement('div'),image=doc.createElement('img');node.append(preview);preview.append(image);
    const call={args,node,preview,image,activated:0,disposed:0,synced:0,live:false};cameraCalls.push(call);cameraOrder.push('mount:'+args.entity);
    return Object.freeze({node,activate(){directMountAssert.equal(args.isCurrent(),true);directMountAssert(node.isConnected);call.activated++;cameraOrder.push('activate:'+args.entity);return cameraMode!=='activation-false';},
      dispose(){directMountAssert.equal(args.isCurrent(),false);call.disposed++;call.connectedAtDispose=node.isConnected;cameraOrder.push('dispose:'+args.entity);return cameraMode!=='dispose-false';},
      sync(){call.synced++;return args.isCurrent();}});
  };
  const recordCustody=value=>({value,atCall:value?.event?.currentTarget===value?.opener&&value?.event?.eventPhase===2&&
    value?.event?.composedPath().includes(value?.opener),pending:value?.isCurrent?.(),receipt:value?.receiptCurrent?.()});
  const canSelectedFacts=factsEnabled&&eligibility!=='missing'?(request,isCurrent)=>{
    calls.eligibility.push({request,current:isCurrent()});
    if(eligibilityProbe)return eligibilityProbe(request,isCurrent);
    if(eligibility==='throw')throw Error('owner eligibility unavailable');
    return eligibility==='allow'?true:eligibility==='truthy'?1:false;
  }:null;
  const selectedFacts=factsEnabled?(request,custody)=>{
    factCustody=custody;calls.facts.push(request);calls.factsCustody.push(recordCustody(custody));
    if(holdFacts)return new Promise(resolve=>{resolveFacts=()=>resolve(rawFacts);});
    return Promise.resolve(rawFacts);
  }:null;
  const selectedTrace=traceEnabled?(request,custody)=>{
    traceCustody=custody;calls.trace.push(request);calls.traceCustody.push(recordCustody(custody));clock.wall=Date.now();rawReceipt.receivedWall=clock.wall;rawReceipt.receivedMono=clock.mono;if(effectFixture)Object.freeze(rawReceipt);
    if(holdTrace)return new Promise(resolve=>{resolveTrace=()=>resolve(rawReceipt);});
    return Promise.resolve(rawReceipt);
  }:null;
  const webPath=name=>require('node:path').join(__dirname,'../pilotsuite/web',name);
  const asUri=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
  const ruleUri=()=>asUri(require('node:fs').readFileSync(webPath('stock-brain-rule-projection.js'),'utf8'));
  const ruleImport=()=>import(ruleUri());
  const traceImport=async()=>{
    const source=require('node:fs').readFileSync(webPath('stock-brain-trace-projection.js'),'utf8');
    const module=await import(asUri(source.replace("'./stock-brain-rule-projection.js'",JSON.stringify(ruleUri()))));
    return {projectDirectStockBrainTrace:(...args)=>module.projectDirectStockBrainTrace(...args,()=>({...clock})),
      projectDirectStockBrainLiveEffect:(...args)=>module.projectDirectStockBrainLiveEffect(...args,()=>({...clock})),
      projectDirectStockBrainOverviewEffect:(...args)=>module.projectDirectStockBrainOverviewEffect(...args,()=>({...clock}))};
  };
  const setLocal=(callback,delay)=>{const id=++timerId;localTimers.set(id,{callback,fn:callback,delay});return id;};
  const clearLocal=id=>localTimers.delete(id);
  const at=directMountSource.indexOf('export function mountDirectStockBrain(');directMountAssert.notEqual(at,-1);
  const exact=directMountSource.slice(at).replace('export function mountDirectStockBrain','function mountDirectStockBrain');
  directMountAssert.equal(exact.split("import('./app-panel/brain-v7.js')").length,2);
  const body=exact.replace("import('./app-panel/brain-v7.js')",'rendererImport()')
    .replace("import('./stock-brain-rule-projection.js')",'ruleImport()').replace("import('./stock-brain-trace-projection.js')",'traceImport()');
  const mount=new Function('createDirectStockBrainAnatomy','zoneNavigationName','stockSnapshotText','invalidStockReading','directStockDeviceLayout','bindDirectStockMemberActions','directStockSharedMediaSwitchIds','rendererImport','ruleImport','traceImport','setTimeout','clearTimeout','performance',
    body+'\nreturn {mountDirectStockBrain,mountDirectStockMini:typeof mountDirectStockMini===\"function\"?mountDirectStockMini:null};')(anatomyFactory,n=>n,readStockText??(row=>row.state+(row.unit?' '+row.unit:'')),readings.invalidStockReading,directDeviceLayout,directCameraBinder,readings.directStockSharedMediaSwitchIds,loader,ruleImport,traceImport,setLocal,clearLocal,{now:()=>clock.mono});
  let mini=null,dispose;
  if(miniMode){
    directMountAssert.equal(typeof mount.mountDirectStockMini,'function','new direct selected Mini presentation');
    mini=mount.mountDirectStockMini(host,{facade,takeReturnPose,active:()=>active,selectedAnchor:initial??A,
      onOpenFull:value=>{calls.openFull.push(value);return acceptOpen;},onFocusDevices:miniFocus?(anchor,entity)=>{calls.focusDevices.push(entity===undefined?anchor:[anchor,entity]);return true;}:undefined});
    dispose=()=>mini.dispose();
    delivery={onChange:()=>mini.update(freeze(data)),onRetire:()=>mini.update(freeze(data))};
    mini.update(freeze(data));
  }else dispose=mount.mountDirectStockBrain(host,{facade,active:()=>active,selectedAnchor:initial,takeInitialCameraPose,onSelect:anchor=>calls.select.push(anchor),onLocation:(anchor,back)=>{known.back=back;calls.location.push(anchor);},
    canReadSelectedFacts:canSelectedFacts,readSelectedFacts:selectedFacts,readSelectedTrace:selectedTrace,readMotionOverview:motionRead,
    ...(overviewRules?{canReadOverviewFacts:canSelectedFacts,readOverviewFacts:selectedFacts,readOverviewTrace:selectedTrace}: {})});
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  return {A,B,light,sensor,rule,data,doc,host,page,foreign,calls,facade,known,dispose,flush,cameraCalls,cameraObservers,cameraOrder,rawFacts,rawReceipt,localTimers,effectFixture,
    settleGeometry(ready,metadata=ready){known.atlasReady=ready;known.metadataReady=metadata;known.options?.onOverviewAnatomySettled?.();},
    expireInitial(){for(const [id,timer] of [...localTimers]){localTimers.delete(id);timer.fn();}},
    loseFacts:()=>{factsAlive=false;},setEligibility:value=>{eligibility=value;},resolveFacts:()=>resolveFacts?.(),resolveTrace:()=>resolveTrace?.(),
    advanceOverviewClockOnly(ms){clock.wall+=ms;clock.mono+=ms;},
    get snapshotChecks(){return snapshots;},get publicationReads(){return publicationReads;},setEligibilityProbe:probe=>{eligibilityProbe=probe;},setLeaseForeign:value=>{leaseForeign=value;},
    expire(){for(const [id,timer] of [...localTimers]){localTimers.delete(id);clock.mono+=timer.delay;clock.wall+=timer.delay;timer.callback();}},
    get delivery(){return delivery;},resolve:()=>loadReady(),resolveMini:()=>resolveMiniMetadata?.(),retireOwner:()=>{live=false;delivery?.onRetire();},
    changeOwner:()=>{leaseForeign=true;},inactive:()=>{active=false;},mutate:records=>mutation?.(records),
    opener(entity){const node=doc.createElement('button');node.dataset.brainKey=entity;known.view.append(node);return node;}};
}
async function inspectFocus(size,scenario='current'){
  const f=directMountFixture({count:2,focusLights:size});await f.flush();
  const {doc,host,known,facade}=f,pane=host.children[0],focused=[];
  known.options.onDrill(f.A);
  const buttons=f.calls.drill[0][5].map(row=>f.opener(row.entity)),opener=buttons[0];
  directMountAssert.equal(buttons.length,size);opener.focus();
  const create=doc.createElement,mount=facade.mountDirectStockControl;
  doc.defaultView.matchMedia=query=>({matches:size===128&&query==='(prefers-reduced-motion: reduce)'});
  doc.createElement=tag=>{
    const el=create(tag);
    if(tag==='h3')el.focus=options=>{focused.push(options);doc.activeElement=el;};
    return el;
  };
  facade.mountDirectStockControl=args=>{
    const node=mount(args);
    if(scenario==='foreign')f.foreign.focus();
    if(scenario==='hidden')doc.hidden=true;
    if(scenario==='revoked')f.retireOwner();
    if(scenario==='replaced'){f.changeOwner();return null;}
    if(scenario==='detached')opener.remove();
    return node;
  };
  if(scenario==='unfocused')f.foreign.focus();
  const target=scenario==='other'?buttons[1]:opener,child=['capture','child'].includes(scenario)?create('span'):null;
  if(child)target.append(child);
  const event={isTrusted:scenario!=='untrusted',detail:0,eventPhase:1,currentTarget:pane,target:child??target,
    composedPath:()=>[child,target,known.view,known.surface,pane].filter(Boolean)};
  if(scenario!=='passive')pane.listeners.get('click')(event);
  if(scenario==='unfocused')opener.focus();
  if(size===128)await Promise.resolve(); // Native dispatch can run microtasks between capture and target.
  event.eventPhase=scenario==='ended'?0:scenario==='capture'?1:scenario==='ancestor'||child?3:2;
  event.currentTarget=scenario==='ancestor'?pane:opener;
  event.currentTarget.onclick=()=>known.options.onEntityDetails(opener.dataset.brainKey,opener);
  event.currentTarget.onclick(event);event.eventPhase=0;event.currentTarget=null;
  await f.flush();directMountAssert.equal(f.calls.original.length,0);
  return {f,focused,opener,detail:pane.children.at(-1)};
}
for(const size of [2,128])directMountTest('direct Brain keyboard arrival and exact return across '+size+' lights',async()=>{
  const {f,focused,opener,detail}=await inspectFocus(size),body=detail.children[0],title=body.children[0];
  directMountAssert.equal(f.doc.activeElement===title,true);directMountAssert.equal(title.tabIndex,-1);directMountAssert.equal(title.textContent,'Lampe 1');
  const [close,original]=body.querySelectorAll('button');
  directMountAssert.equal(close.textContent,'Details schließen');directMountAssert.equal(original.textContent,'Original in Home Assistant öffnen');
  close.focus();f.delivery.onChange();directMountAssert.equal(f.doc.activeElement===close,true);
  directMountAssert.deepEqual(focused,[{preventScroll:size===128}]);
  close.onclick({isTrusted:true,eventPhase:2,composedPath:()=>[close,body,detail]});
  directMountAssert.equal(detail.hidden,true);directMountAssert.equal(f.doc.activeElement===opener,true);f.dispose();
});
directMountTest('direct Brain never hands off stale, unrelated or passive focus',async()=>{
  for(const scenario of ['passive','unfocused','other','untrusted','ended','foreign','hidden','revoked','replaced','detached']){
    const {f,focused}=await inspectFocus(2,scenario);directMountAssert.equal(focused.length,0,scenario);
    if(scenario==='foreign')directMountAssert.equal(f.doc.activeElement===f.foreign,true);
    f.dispose();
  }
});
for(const scenario of ['ancestor','capture','child'])directMountTest('direct Brain focus dispatch: '+scenario,async()=>{
  const {f,focused,opener,detail}=await inspectFocus(2,scenario),title=detail.children[0].children[0];
  directMountAssert.equal(focused.length,scenario==='child'?1:0);
  directMountAssert.equal(f.doc.activeElement===(scenario==='child'?title:opener),true);f.dispose();
});
directMountTest('direct main Brain mounts one existing renderer with complete roster and real normalized state, never active proof',async()=>{
  const f=directMountFixture();await f.flush();
  directMountAssert.equal(f.calls.mount,1);directMountAssert.equal(f.calls.watch,1);
  directMountAssert.equal(f.known.rows.length,13);directMountAssert.equal(f.known.options.defaultAnatomy,true);
  directMountAssert.equal(f.known.options.observePaths,false);
  directMountAssert.deepEqual(f.calls.updates[0][f.A],{entity_id:f.A,state:'on',attributes:{}});
  directMountAssert.deepEqual(f.calls.updates[0][f.light],{entity_id:f.light,state:'on',attributes:{}});
  directMountAssert.deepEqual(f.calls.updates[0][f.sensor],{entity_id:f.sensor,state:'20.5',attributes:{unit_of_measurement:'°C'}});
  f.known.options.onDrill(f.A);
  const [anchor,rules,sensors,focus,preserve,members,scope]=f.calls.drill[0];
  directMountAssert.equal(anchor,f.A);directMountAssert.deepEqual(rules,[]);directMountAssert.equal(focus,true);directMountAssert.equal(preserve,false);
  directMountAssert.deepEqual(sensors,[{entity:f.sensor,name:'Temperatur',unit:'°C'}]);
  directMountAssert.deepEqual(members,[{entity:f.light,name:'Lampe'},{entity:f.sensor,name:'Temperatur'}]);
  directMountAssert.equal(Object.hasOwn(scope,'devices'),false);directMountAssert.equal(scope.inventoryCoverage.topologyUnavailable,true);
  directMountAssert.equal(f.calls.anatomy[0][0].testOnlyToken,f.A);directMountAssert.equal(f.calls.anatomy[0][1](),true);
  directMountAssert.equal(f.known.options.selectionScopeCurrent(f.A),true);directMountAssert.equal(f.known.options.selectionScopeCurrent(f.B),false);
  f.data[0].presence='off';f.data[0].members[0].state='off';f.data[1].members[0].state='off';
  directMountAssert.equal(f.delivery.onChange(),true);
  directMountAssert.equal(f.calls.updates.at(-1)[f.A].state,'off');directMountAssert.equal(f.calls.updates.at(-1)[f.light].state,'off');
  directMountAssert.equal(f.calls.mount,1);directMountAssert.equal(f.calls.drill.length,1);
  f.known.options.onOverview();directMountAssert.equal(f.calls.anatomy[0][1](),false);
  directMountAssert.deepEqual(f.calls.location,[f.A,null]);f.dispose();f.dispose();
  directMountAssert.deepEqual([f.calls.stop,f.calls.dispose,f.calls.retire],[1,1,1]);
});
directMountTest('partial, overflow and ambiguous direct Brain never request default anatomy or selected geometry',async()=>{
  for(const [count,complete,ambiguous] of [[13,false,false],[12,false,false],[14,true,false],[19,true,false],[13,true,true]]){
    const f=directMountFixture({count,complete,ambiguous});await f.flush();
    directMountAssert.equal(f.calls.mount,1);directMountAssert.equal(f.known.rows.length,count);
    directMountAssert.equal(f.known.options.defaultAnatomy,false);f.known.options.onDrill(f.A);
    directMountAssert.equal(f.calls.anatomy.length,0);directMountAssert.match(f.host.children[0].children[0].textContent,/Symbolische Karte/);f.dispose();
  }
});
directMountTest('direct physical sensor detail and renderer receive the same admissible measurement on delivery',async()=>{
  const stock=await import(uri(inventory)),f=directMountFixture({count:2,readStockText:stock.stockSnapshotText});
  const row=f.data[0].members[1];row.deviceClass='temperature';await f.flush();
  const opt=f.known.options;opt.onDrill(f.A);const slot=f.doc.createElement('section');f.known.view.append(slot);
  opt.onSensorDetail(f.A,{entity:f.sensor},slot);
  for(const state of ['-300','0','-0.001','1e-400','-1e-400','unknown']){
    row.state=state;row.numeric=state==='unknown'?null:state;assert(f.delivery.onChange());
    const valid=state==='0'||state==='-0.001';
    assert.equal(slot.children[0].textContent,valid?state+' °C':'Unbekannt');
    assert.equal(f.calls.updates.at(-1)[f.sensor].state,valid?state:'unknown');
  }
  assert.equal(f.calls.watch,1);assert.equal(f.calls.original.length,0);f.dispose();
});
test('stock activity neutralizes invalid typed readings only',async()=>{
 const {stockActivitySnapshot:read}=await lib,id='sensor.level';
 for(const [kind,state,unit,expected] of [['illuminance','-1','lx','Unbekannt'],['temperature','-1','K','Unbekannt'],
  ['illuminance','0','lx','0 lx'],['temperature','-1','°C','-1 °C'],['power','-1','W','-1 W']]){
  assert.equal(read({[id]:{entity_id:id,state,attributes:{device_class:kind,unit_of_measurement:unit}}},id),expected);
 }
});
directMountTest('exact selected member and trusted current stock Original/owner control, no fabricated device or extra request',async()=>{
  const f=directMountFixture();await f.flush();const opt=f.known.options;
  opt.onDrill(f.A);const slot=f.doc.createElement('section');f.known.view.append(slot);
  opt.onSensorDetail(f.A,{entity:f.sensor},slot);directMountAssert.equal(slot.children[0].textContent,'20.5 °C');
  f.data[0].members[1].state='21';f.delivery.onChange();directMountAssert.equal(slot.children[0].textContent,'21 °C');
  directMountAssert.match(slot.children[1].textContent,/noch nicht verfügbar/);
  opt.onEntityDetails('light.foreign',f.opener('light.foreign'));directMountAssert.equal(f.calls.control.length,0);
  opt.onEntityDetails(f.light,f.opener(f.light));
  directMountAssert.equal(f.calls.control.length,1);directMountAssert.equal(f.calls.control[0].isCurrent(),true);
  directMountAssert.equal(f.calls.control[0].anchor,f.A);directMountAssert.equal(f.calls.control[0].entity,f.light);
  const detail=f.host.children[0].children.at(-1),body=detail.children[0],original=body.children.find(node=>node.textContent==='Original in Home Assistant öffnen');
  original.onclick({isTrusted:false,eventPhase:2,composedPath:()=>[original,body,detail]});
  directMountAssert.equal(f.calls.original.length,0);
  original.onclick({isTrusted:true,eventPhase:2,composedPath:()=>[original,body,detail]});
  directMountAssert.equal(f.calls.original.length,1);directMountAssert.equal(f.calls.original[0].isCurrent(),true);
  original.onclick({isTrusted:true,eventPhase:2,composedPath:()=>[original,body,detail]});
  directMountAssert.equal(f.calls.original.length,1);f.calls.original[0].onSettled();
  original.onclick({isTrusted:true,eventPhase:2,composedPath:()=>[original,body,detail]});
  directMountAssert.equal(f.calls.original.length,2);directMountAssert.equal(f.calls.original[1].isCurrent(),true);
  opt.onDrill(f.B);
  directMountAssert.equal(f.calls.control[0].isCurrent(),false);directMountAssert.equal(f.calls.original[0].isCurrent(),false);
  original.onclick({isTrusted:true,eventPhase:2,composedPath:()=>[original,body,detail]});
  directMountAssert.equal(f.calls.original.length,2);directMountAssert.equal(detail.hidden,true);
  opt.onDrill('binary_sensor.foreign');directMountAssert.equal(f.calls.drill.length,2);
  opt.onSelect(f.B);directMountAssert.equal(f.calls.select.length,0);
  const pane=f.host.children[0],source=f.known.surface;
  pane.listeners.get('click')({isTrusted:true,eventPhase:2,composedPath:()=>[source,pane]});
  opt.onSelect(f.B);directMountAssert.deepEqual(f.calls.select,[f.B]);await f.flush();
  opt.onSelect(f.B);directMountAssert.equal(f.calls.select.length,1);f.dispose();
});
directMountTest('direct Brain mount denies late renderer import, hidden owner, stale roster or foreign lease without resurrecting old detail',async()=>{
  const late=directMountFixture({hold:true});late.retireOwner();late.resolve();await late.flush();
  directMountAssert.equal(late.calls.mount,0);directMountAssert.equal(late.calls.stop,1);directMountAssert.equal(late.calls.retire,1);
  for(const invalidate of [
    f=>{f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));f.doc.hidden=false;},
    f=>{f.data[0].members.pop();f.delivery.onChange();},
    f=>{f.changeOwner();f.delivery.onChange();},
    f=>{f.data[1].members[0].state='off';f.delivery.onChange();},
    f=>{f.known.surface.hidden=true;f.delivery.onChange();f.known.surface.hidden=false;},
    f=>{f.inactive();f.delivery.onChange();},
    f=>{f.foreign.append(f.host);f.page.append(f.host);f.mutate([{removedNodes:[f.host]}]);},
    f=>{f.foreign.append(f.page);f.doc.append(f.page);f.mutate([{removedNodes:[f.page]}]);}
  ]){
    const f=directMountFixture();await f.flush();const opt=f.known.options;
    opt.onDrill(f.A);opt.onEntityDetails(f.light,f.opener(f.light));const prior=f.calls.control[0];invalidate(f);
    directMountAssert.equal(prior.isCurrent(),false);opt.onDrill(f.B);await f.flush();
    directMountAssert.equal(f.calls.drill.length,1);directMountAssert.deepEqual([f.calls.stop,f.calls.dispose,f.calls.retire],[1,1,1]);
    directMountAssert.equal(f.host.children[0].children.at(-1).hidden,true);f.dispose();
  }
});
for(const complete of [true,false])directMountTest('quick sensor peek leaves current inspection and focus intact, complete='+complete,async()=>{
  const f=directMountFixture({complete});await f.flush();const opt=f.known.options;
  opt.onDrill(f.A);
  const origin=f.opener(f.light),slot=f.doc.createElement('section');f.known.view.append(slot);
  opt.onEntityDetails(f.light,origin);
  const detail=directDetail(f),body=detail.children[0],close=body.children.find(node=>node.textContent==='Details schließen');
  const original=body.children.find(node=>node.textContent==='Original in Home Assistant öffnen');
  directMountAssert.equal(!!original,complete);
  const focused=original??close;focused.focus();
  let reads=0;
  const read=f.facade.readDirectStockPublication;
  f.facade.readDirectStockPublication=()=>{reads++;return read();};
  opt.onSensorDetail(f.A,{entity:f.sensor},slot,{quick:true});
  directMountAssert.deepEqual([detail.hidden,body.isConnected,reads,slot.children.length],[false,true,0,0]);
  directMountAssert.equal(detail.children[0],body);directMountAssert.equal(f.doc.activeElement,focused);
  directMountAssert.equal(focused.isConnected,true);directMountAssert.equal(f.calls.original.length,0);
  directMountAssert.equal(f.calls.control.length,complete?1:0);
  if(complete)directMountAssert.equal(f.calls.control[0].isCurrent(),true);
  directTrusted(close,close.onclick);directMountAssert.equal(f.doc.activeElement,origin);
  opt.onSensorDetail(f.A,{entity:f.sensor},slot,{quick:true});
  directMountAssert.equal(slot.children[0].textContent,'20.5 °C');
  f.dispose();
});
directMountTest('explicit sensor entry still replaces the inspection and follows its own current zone',async()=>{
  const f=directMountFixture();await f.flush();const opt=f.known.options;opt.onDrill(f.A);
  const slot=f.doc.createElement('section');f.known.view.append(slot);
  opt.onEntityDetails(f.light,f.opener(f.light));
  opt.onSensorDetail(f.A,{entity:f.sensor},slot);
  directMountAssert.equal(directDetail(f).hidden,true);directMountAssert.equal(f.calls.control[0].isCurrent(),false);
  directMountAssert.equal(slot.children[0].textContent,'20.5 °C');
  f.data[0].members[1].state='21';f.delivery.onChange();directMountAssert.equal(slot.children[0].textContent,'21 °C');
  opt.onDrill(f.B);const next=f.doc.createElement('section');f.known.view.append(next);
  opt.onSensorDetail(f.A,{entity:f.sensor},next,{quick:true});
  directMountAssert.equal(next.children.length,0);directMountAssert.equal(f.calls.original.length,0);f.dispose();
});
for(const loss of ['inactive','disconnected','hidden'])directMountTest('quick peek alone retires an inspection on '+loss+' owner',async()=>{
  const f=directMountFixture();await f.flush();const opt=f.known.options;opt.onDrill(f.A);
  const slot=f.doc.createElement('section');f.known.view.append(slot);
  opt.onEntityDetails(f.light,f.opener(f.light));
  const detail=directDetail(f),body=detail.children[0];
  directMountAssert.equal(detail.hidden,false);directMountAssert.equal(body.isConnected,true);
  const read=f.facade.readDirectStockPublication;let reads=0;
  f.facade.readDirectStockPublication=()=>{reads++;return read();};
  if(loss==='inactive')f.inactive();
  if(loss==='disconnected')Object.defineProperty(f.facade.connection,'connected',{value:false});
  if(loss==='hidden')f.host.hidden=true;
  opt.onSensorDetail(f.A,{entity:f.sensor},slot,{quick:true});await f.flush();
  directMountAssert.deepEqual([detail.hidden,f.calls.stop,f.calls.dispose,reads,slot.children.length],[true,1,1,0,0]);
  directMountAssert.equal(body.isConnected,false);directMountAssert.equal(f.calls.retire,1);
  directMountAssert.equal(f.calls.original.length,0);f.dispose();
});
directMountTest('requested exact initial direct anchor only, missing anchor remains existing overview',async()=>{
  const valid=directMountFixture({initial:'binary_sensor.direct_zone_1'});await valid.flush();
  directMountAssert.deepEqual(valid.calls.location,[valid.B]);directMountAssert.equal(valid.calls.drill[0][0],valid.B);valid.dispose();
  const invalid=directMountFixture({initial:'binary_sensor.absent'});await invalid.flush();
  directMountAssert.equal(invalid.calls.drill.length,0);invalid.dispose();
});

directMountTest('returned control physically moved or removed and immediately restored cannot keep or renew its exact slot capability',async()=>{
  for(const observed of [true,false]){
    const f=directMountFixture();await f.flush();const opt=f.known.options;opt.onDrill(f.A);
    opt.onEntityDetails(f.light,f.opener(f.light));const capability=f.calls.control[0];
    directMountAssert.equal(capability.preAdoption,true);directMountAssert.equal(capability.isCurrent(),true);
    const detail=f.host.children[0].children.at(-1),body=detail.children[0],slot=body.children.at(-1),control=slot.children[0];
    f.foreign.append(control);directMountAssert.equal(control.isConnected,true);
    if(observed)directMountAssert.equal(capability.isCurrent(),false);
    slot.append(control);directMountAssert.equal(capability.isCurrent(),false);
    await f.flush();directMountAssert.equal(detail.hidden,true);directMountAssert.equal(capability.isCurrent(),false);
    opt.onEntityDetails(f.light,f.opener(f.light));directMountAssert.equal(f.calls.control.at(-1).isCurrent(),true);
    f.dispose();
  }
});
directMountTest('detached former A opener cannot mount a B detail for shared entity, even reattached to current renderer',async()=>{
  const f=directMountFixture();await f.flush();const opt=f.known.options;opt.onDrill(f.A);
  const old=f.opener(f.light),unused=f.opener(f.light);opt.onEntityDetails(f.light,old);
  directMountAssert.equal(f.calls.control[0].isCurrent(),true);old.remove();
  opt.onDrill(f.B);const count=f.calls.control.length;
  directMountAssert.equal(old.isConnected,false);opt.onEntityDetails(f.light,old);
  directMountAssert.equal(f.calls.control.length,count);
  f.foreign.append(old);opt.onEntityDetails(f.light,old);directMountAssert.equal(f.calls.control.length,count);
  f.known.view.append(old,unused);opt.onEntityDetails(f.light,old);opt.onEntityDetails(f.light,unused);
  directMountAssert.equal(f.calls.control.length,count);
  const wrong=f.opener(f.sensor);opt.onEntityDetails(f.light,wrong);directMountAssert.equal(f.calls.control.length,count);
  const fresh=f.opener(f.light);opt.onEntityDetails(f.light,fresh);
  directMountAssert.equal(f.calls.control.length,count+1);directMountAssert.equal(f.calls.control.at(-1).anchor,f.B);
  directMountAssert.equal(f.calls.control.at(-1).isCurrent(),true);
  f.dispose();directMountAssert.equal(f.calls.control.at(-1).isCurrent(),false);
});
directMountTest('same-zone opener removal ABA and renderer view transplant retire physical authority before any callback',async()=>{
  const f=directMountFixture();await f.flush();const opt=f.known.options;opt.onDrill(f.A);
  const old=f.opener(f.light);old.remove();f.known.view.append(old);
  opt.onEntityDetails(f.light,old);directMountAssert.equal(f.calls.control.length,0);
  const good=f.opener(f.light);opt.onEntityDetails(f.light,good);
  directMountAssert.equal(f.calls.control[0].isCurrent(),true);
  f.foreign.append(f.known.view);f.known.surface.append(f.known.view);
  opt.onDrill(f.B);directMountAssert.equal(f.calls.drill.length,1);
  directMountAssert.equal(f.calls.control[0].isCurrent(),false);await f.flush();
  directMountAssert.deepEqual([f.calls.stop,f.calls.dispose,f.calls.retire],[1,1,1]);
  f.dispose();
});

directMountTest('partial direct roster retains exact readable entity detail without inviting unconfirmed Original or owner controls',async()=>{
  const f=directMountFixture({count:12,complete:false});await f.flush();const opt=f.known.options;opt.onDrill(f.A);
  directMountAssert.equal(opt.canEntityDetails(f.light),true);
  opt.onEntityDetails(f.light,f.opener(f.light));
  const detail=f.host.children[0].children.at(-1),body=detail.children[0];
  directMountAssert.equal(detail.hidden,false);
  directMountAssert.equal(body.children[1].textContent,f.light);
  directMountAssert.equal(body.children[2].textContent,'on');
  directMountAssert.equal(f.calls.control.length,0);directMountAssert.equal(f.calls.original.length,0);
  directMountAssert.equal(body.children.some(node=>node.textContent==='Original in Home Assistant öffnen'),false);
  directMountAssert.equal(body.children.some(node=>node.textContent.includes('unvollständige Zuordnung nicht bestätigt')),true);
  f.dispose();
});

// Model the synchronous event dispatch turn, including expiration before
// any promise/import continuation. Existing inert controls keep their calls.
const directTrusted=(node,fn,trusted=true)=>{
  const event={isTrusted:trusted,currentTarget:node,eventPhase:2,composedPath:()=>[node,node.parentNode]};
  try{fn(event);}finally{event.currentTarget=null;event.eventPhase=0;event.composedPath=()=>[];}
  return event;
};
const directDetail=f=>f.host.children[0].children.at(-1);
async function directOriginalNotice(){
  const f=directMountFixture({count:2});await f.flush();
  const opt=f.known.options,attempts=[];opt.onDrill(f.A);
  f.facade.openDirectStockOriginal=args=>new Promise((resolve,reject)=>attempts.push({...args,resolve,reject}));
  const inspect=()=>opt.onEntityDetails(f.light,f.opener(f.light));inspect();
  const body=directDetail(f).children[0],[close,button]=body.querySelectorAll('button');
  const status=node=>node.children.find(el=>el.getAttribute('role')==='status');
  const click=()=>button.onclick({isTrusted:true,currentTarget:button,eventPhase:2,composedPath:()=>[button,body]});
  button.focus();click();directMountAssert.equal(attempts.length,1);
  return {f,opt,attempts,inspect,close,button,click,notice:status(body),status};
}
for(const result of ['unavailable','uncertain','rejected'])directMountTest('direct Brain Original notice after early settlement: '+result,async()=>{
  const {f,attempts,button,click,notice}=await directOriginalNotice(),first=attempts[0];
  first.onSettled();directMountAssert.equal(first.isCurrent(),false);
  if(result==='rejected')first.reject(Error('internal'));else first.resolve(result);
  await f.flush();
  const expected=result==='unavailable'?'Home-Assistant-Originaldialog nicht verfügbar.':
    'Home-Assistant-Originaldialog nicht bestätigt.'+(result==='uncertain'?' Kein weiterer Dialog geöffnet.':'');
  directMountAssert.equal(notice?.textContent,expected);directMountAssert.equal(notice.hidden,false);
  directMountAssert.equal(f.doc.activeElement===button,true);
  click();directMountAssert.equal(notice.hidden,true);directMountAssert.equal(notice.textContent,'');
  attempts[1].resolve('opened');await f.flush();click();directMountAssert.equal(attempts.length,2);
  directMountAssert.equal(attempts[1].isCurrent(),true);directMountAssert.equal(notice.hidden,true);
  attempts[1].onSettled();f.dispose();
});
directMountTest('direct Brain Original late reply belongs only to its latest still mounted detail',async()=>{
  for(const reason of ['retry','pending','close','reopen','zone','revoke','owner','moved']){
    const {f,opt,attempts,inspect,close,button,click,notice,status}=await directOriginalNotice();
    const first=attempts[0];first.onSettled();
    if(reason==='retry'||reason==='pending')click();
    if(reason==='retry'){attempts[1].resolve('unavailable');await f.flush();}
    if(reason==='close'||reason==='reopen'){directTrusted(close,close.onclick);if(reason==='reopen')inspect();}
    if(reason==='zone'){opt.onDrill(f.B);inspect();}
    if(reason==='revoke')f.retireOwner();
    if(reason==='owner')f.changeOwner();
    if(reason==='moved'){const body=button.parentNode;button.remove();body.append(button);}
    first.resolve('uncertain');await f.flush();
    directMountAssert.equal(notice?.textContent,reason==='retry'?'Home-Assistant-Originaldialog nicht verfügbar.':'',reason);
    directMountAssert.equal(notice.hidden,reason!=='retry',reason);
    if(reason==='reopen'||reason==='zone')directMountAssert.equal(status(directDetail(f).children[0]).hidden,true);
    if(reason==='pending'){
      directMountAssert.equal(attempts[1].isCurrent(),true);attempts[1].resolve('opened');await f.flush();
      directMountAssert.equal(notice.hidden,true);attempts[1].onSettled();
    }
    directMountAssert.equal(attempts.length,reason==='retry'||reason==='pending'?2:1);f.dispose();
  }
});
const directRuleReadout=f=>f.host.children[0].children.find(node=>node.getAttribute('aria-label')==='Direkt gelesene Regelspur');
async function directWaitFor(f,predicate){
  for(let n=0;n<40&&!predicate();n++)await f.flush();
  directMountAssert.equal(predicate(),true,'bounded inert promise delivery'); 
}
async function directOpenRule(f){
  await f.flush();const opt=f.known.options;opt.onDrill(f.A);opt.onEntityDetails(f.rule,f.opener(f.rule));
  const body=directDetail(f).children[0],button=body.children.find(node=>node.textContent==='Konfigurierten Regelpfad öffnen');
  directMountAssert.ok(button,'explicit configured-rule action');directMountAssert.equal(f.calls.facts.length,0);
  directTrusted(button,button.onclick,false);directMountAssert.equal(f.calls.facts.length,0);
  directTrusted(button,button.onclick);await directWaitFor(f,()=>f.calls.facts.length===1);return button;
}
function directTraceButton(f){
  const readout=directRuleReadout(f);return readout.children[0].children.at(-1).children[0];
}
directMountTest('one deliberate selected stock rule read uses exact Graph V2 and existing renderer without active paths',async()=>{
  const absent=directMountFixture({ruleMode:true});await absent.flush();absent.known.options.onDrill(absent.A);
  absent.known.options.onEntityDetails(absent.rule,absent.opener(absent.rule));
  directMountAssert.equal(directDetail(absent).children[0].children.some(node=>node.textContent==='Konfigurierten Regelpfad öffnen'),false);
  directMountAssert.equal(absent.calls.facts.length,0);absent.dispose();
  const f=directMountFixture({ruleMode:true,factsEnabled:true});
  await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
  directMountAssert.deepEqual(f.calls.facts,[{anchor:f.A,entity:f.rule,kind:'automation'}]);
  const [anchor,rules,sensors,focus,preserve,members,scope]=f.calls.drill.at(-1);
  directMountAssert.equal(anchor,f.A);directMountAssert.equal(rules.length,1);const rule=rules[0];
  directMountAssert.equal(rule.entity,f.rule);directMountAssert.deepEqual(rule.sources.map(row=>row.entity),['binary_sensor.motion_a']);
  directMountAssert.deepEqual(rule.steps[0].targets,[f.light]);directMountAssert.equal(rule.conditions[0].scope,'global');
  directMountAssert.deepEqual([focus,preserve,members,scope],[false,true,null,null]);directMountAssert.deepEqual(f.calls.configure,[[f.A,f.rule]]);
  directMountAssert.equal(f.calls.mount,1);directMountAssert.equal(f.known.options.observePaths,false);
  directMountAssert.equal(f.calls.runs.length,0);directMountAssert.equal(f.calls.trace.length,0);
  directMountAssert.equal(directRuleReadout(f).hidden,false);directMountAssert.equal(f.localTimers.size,0);
  f.loseFacts();f.delivery.onChange();await f.flush();
  directMountAssert.deepEqual(f.calls.drill.at(-1)[1],[]);directMountAssert.equal(directRuleReadout(f).hidden,true);f.dispose();
});
directMountTest('selected existing device state trigger is configured only with one explicit facts read and sticky roster retirement',async()=>{
 const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true});
 f.rawFacts.automationConfig.config.triggers[0].entity_id=f.light;
 await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
 const model=f.calls.drill.at(-1)[1][0];
 directMountAssert.deepEqual(model.sources,[{kind:'state',entity:f.light}]);directMountAssert.deepEqual(model.targets,[f.light]);
 directMountAssert.equal(f.calls.facts.length,1);directMountAssert.equal(f.calls.trace.length,0);
 // Existing selected automation detail mounted once, not a new device control.
 directMountAssert.deepEqual(f.calls.control.map(row=>[row.anchor,row.entity]),[[f.A,f.rule]]);directMountAssert.equal(f.calls.original.length,0);
 directMountAssert.equal(f.calls.runs.length,0);directMountAssert.equal(f.calls.effects.length,0);directMountAssert.equal(f.localTimers.size,0);
 const original=f.data[0].members;f.data[0].members=original.filter(row=>row.id!==f.light);f.delivery.onChange();await f.flush();
 directMountAssert.equal(directRuleReadout(f).hidden,true);f.data[0].members=original;f.delivery.onChange();await f.flush();
 directMountAssert.equal(directRuleReadout(f).hidden,true);directMountAssert.equal(f.calls.facts.length,1);f.dispose();
});
directMountTest('foreign selected facts and late A callback after B cannot install a configured graph',async()=>{
  const foreign=directMountFixture({ruleMode:true,factsEnabled:true,foreignFacts:true});
  const button=await directOpenRule(foreign);await foreign.flush();await foreign.flush();
  directMountAssert.equal(foreign.calls.configure.length,0);directMountAssert.equal(foreign.calls.drill.length,1);
  directMountAssert.match(button.parentNode.children.find(node=>node.textContent.includes('Regelstruktur')).textContent,/nicht bestätigt/);
  foreign.dispose();
  const stale=directMountFixture({ruleMode:true,factsEnabled:true,holdFacts:true});
  await directOpenRule(stale);stale.known.options.onDrill(stale.B);stale.resolveFacts();await stale.flush();
  directMountAssert.equal(stale.calls.configure.length,0);directMountAssert.equal(stale.calls.drill.length,2);
  directMountAssert.deepEqual(stale.calls.drill.at(-1)[1],[]);stale.dispose();
});
directMountTest('exact listed stock trace uses actual qualified at-read projection; historical only and waiting has finite expiry',async()=>{
  for(const running of [false,true]){
    const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,running});
    await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
    const button=directTraceButton(f);directMountAssert.equal(f.calls.trace.length,0);
    directTrusted(button,button.onclick);await directWaitFor(f,()=>f.localTimers.size===1);
    directMountAssert.equal(f.calls.trace.length,1);directMountAssert.equal(f.calls.trace[0].anchor,f.A);
    directMountAssert.equal(f.calls.trace[0].runId,'a'.repeat(32));
    directMountAssert.equal(f.calls.trace[0].factsCurrent,f.rawFacts.current);
    const panel=directRuleReadout(f).children[0],status=panel.children[2];
    if(running){directMountAssert.equal(f.calls.runs.length,0);directMountAssert.match(status.textContent,/Wartepfad erreicht, nicht abgeschlossen/);
      directMountAssert.deepEqual(f.known.waiting,{edges:[['binary_sensor.motion_a',f.rule],[f.rule,'branch:action/0']],conditions:[['condition:global',f.rule,true]]});}
    else{
      directMountAssert.equal(f.calls.runs.length,1);const [a,live,row]=f.calls.runs[0];
      directMountAssert.equal(a,f.A);directMountAssert.equal(live,false);directMountAssert.equal(row.rule,f.rule);
      directMountAssert.deepEqual(row.resolved_targets,[f.light]);directMountAssert.match(status.textContent,/Historische Regelspur/);
    }
    const timer=[...f.localTimers.values()][0];directMountAssert.equal(timer.delay,running?4000:15000);
    f.expire();directMountAssert.match(status.textContent,/nicht mehr aktuell/);directMountAssert.equal(f.localTimers.size,0);
    if(!running)directMountAssert.equal(f.known.historical,null);
    f.dispose();
  }
});

// The existing exact trace projector proves group outcomes. They should be
// visible in the selected rule, without claiming their State is still true.
directMountTest('direct stock historical trace names verified condition group outcomes and clears the exact receipt',async()=>{
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'stock_brain_trace_projection.test.cjs'),'utf8'),
  a=source.indexOf("const anchor='binary_sensor.room_a'"),b=source.indexOf("test('actual reached finished",a),
  c=source.indexOf('function choiceFixture(){',b),d=source.indexOf("test('only the chosen condition links",c);
 assert(a>=0&&b>a&&c>b&&d>c);
 const fixtureSource=source.slice(a,b).replace("const now=Date.parse('2026-12-27T00:00:10Z')","const now=Date.now()")+source.slice(c,d);
 const cases=[
  ['finished',"return fixture();",'Gesamtregel: erfüllt',true],
  ['blocked',"return fixture(configBase(),initial(false),{terminal:'failed_conditions'});",'Gesamtregel: nicht erfüllt',false],
  ['timeout',"return fixture(waitConfig(),{...initial(),'action/0':traceStep('action/0',-1500,{wait:{remaining:0,completed:false},timeout:true},{error:'TimeoutError'})},{terminal:'aborted'});",'Gesamtregel: erfüllt',false],
  ['choose',"const c=choiceFixture();c.config.actions[0].choose.push({conditions:configBase().conditions,sequence:configBase().actions});return fixture(c.config,c.entries);",'Gesamtregel: erfüllt; action/0/choose/0: nicht erfüllt; action/0/choose/1: erfüllt',true],
  ['none',"const c=configBase();c.conditions=[];return fixture(c,{'trigger/0':triggerEntry(),'action/0':service('action/0',-1500)});",'',true],
 ];
 for(const [name,body,expected,historical] of cases){
  const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true});try{
   const actual=new Function(fixtureSource+'\n'+body)();
   f.rawFacts.automationConfig=actual.facts.automationConfig;f.rawFacts.traceList=actual.facts.traceList;f.rawFacts.state=actual.facts.state;
   f.rawReceipt.trace=actual.trace;f.rawReceipt.ruleState=actual.read.ruleState;
   await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
   const panel=directRuleReadout(f).children[0],status=panel.children[2],button=directTraceButton(f);
   assert.doesNotMatch(status.textContent,/Bedingungsgruppen im gelesenen Lauf/,name);
   directTrusted(button,button.onclick);await directWaitFor(f,()=>f.localTimers.size===1);
   const prefix='Bedingungsgruppen im gelesenen Lauf: ';
   if(expected)assert(status.textContent.endsWith(prefix+expected+'. Nicht aufgeführte Gruppen sind nicht belegt.'),name+': '+status.textContent);
   else assert.doesNotMatch(status.textContent,/Bedingungsgruppen im gelesenen Lauf/,name);
   assert.doesNotMatch(status.textContent,/action\/0\/choose\/2|Never disclose|01AXYZ|ha_rule_42/,name);
   assert.deepEqual([f.calls.facts.length,f.calls.trace.length,f.calls.watch,f.calls.runs.length,f.calls.effects.length,f.calls.waiting.length],[1,1,1,Number(historical),0,0],name);
   if(historical)assert.equal(f.calls.runs[0][1],false,name);
   assert.equal([...f.localTimers.values()][0].delay,15000,name);
   if(name==='choose'){f.setEligibility('deny');f.delivery.onChange();await f.flush();}
   else f.expire();
   assert.equal(status.textContent,'Regelspur nicht mehr aktuell.',name);assert.equal(f.localTimers.size,0,name);
  }finally{f.dispose();}
 }
});
directMountTest('direct stock waiting actual pure receipt, one explicit read and one existing expiry, no run or effect',async()=>{
 const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,running:true});
 await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
 assert.equal(f.calls.waiting.length,0);
 const button=directTraceButton(f);directTrusted(button,button.onclick);await directWaitFor(f,()=>f.localTimers.size===1);
 const read=f.known.options.readCurrentStockWaiting;
 const expected={edges:[['binary_sensor.motion_a',f.rule],[f.rule,'branch:action/0']],conditions:[['condition:global',f.rule,true]]};
 const before=f.publicationReads;
 assert.deepEqual(read(f.A,f.rule),expected);const reads=f.publicationReads-before;
 assert.equal(reads,7,'exact bounded local projection count, no wire');console.log('WAITING_LOCAL_PUBLICATION_READS='+reads);
 assert.equal(read(f.B,f.rule),null);assert.equal(read(f.A,'automation.other'),null);
 assert.deepEqual(f.calls.waiting,[expected]);assert.match(directRuleReadout(f).children[0].children[2].textContent,/Momentaufnahme.*Zielschritt noch nicht bestätigt/);
 assert.equal([...f.localTimers.values()][0].delay,4000);
 assert.deepEqual([f.calls.facts.length,f.calls.trace.length,f.calls.watch,f.calls.runs.length,f.calls.effects.length],[1,1,1,0,0]);
 f.expire();assert.equal(read(f.A,f.rule),null);assert.equal(f.localTimers.size,0);
 assert.equal(f.calls.waiting.at(-1),null);assert.equal(f.calls.waiting.length,2);
 assert.match(directRuleReadout(f).children[0].children[2].textContent,/nicht mehr aktuell/);f.dispose();
});
directMountTest('direct stock waiting actual pure receipt preserves false else outcome and exact branch only',async()=>{
 const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,running:true});
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'stock_brain_trace_projection.test.cjs'),'utf8'),
 a=source.indexOf("const anchor='binary_sensor.room_a'"),b=source.indexOf("test('actual reached finished",a);
 const actual=new Function(source.slice(a,b).replace("const now=Date.parse('2026-12-27T00:00:10Z')","const now=Date.now()")+
  "\nconst scope='action/0/if',path='action/0/else/0',cfg={...configBase(),conditions:[],actions:[{if:configBase().conditions,else:[{delay:5}],then:configBase().actions}]};return fixture(cfg,{'trigger/0':triggerEntry(),'action/0':traceStep('action/0',-1500,{choice:'else'}),[scope]:traceStep(scope,-1499,{result:false}),...condition(scope+'/condition/0',-1498,false),[path]:traceStep(path,-1496,{delay:5,done:false})},{running:true});")();
 f.rawFacts.automationConfig=actual.facts.automationConfig;f.rawFacts.traceList=actual.facts.traceList;f.rawFacts.state=actual.facts.state;
 f.rawReceipt.trace=actual.trace;f.rawReceipt.ruleState=actual.read.ruleState;
 await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
 const button=directTraceButton(f);directTrusted(button,button.onclick);await directWaitFor(f,()=>f.localTimers.size===1);
 assert.deepEqual(f.known.waiting,{edges:[['binary_sensor.motion_a',f.rule],[f.rule,'branch:action/0/else/0']],conditions:[['condition:action/0/if','branch:action/0/else/0',false]]});
 assert.match(directRuleReadout(f).children[0].children[2].textContent,/Bedingung nicht erfüllt · Sonst-Zweig erreicht/);
 assert.equal(f.calls.runs.length,0);assert.equal(f.calls.effects.length,0);f.dispose();
});
directMountTest('direct stock waiting withdraws exact old proof on scope, config, raw identity or selected receipt loss, no extra query',async()=>{
 for(const mode of ['role','zone','hidden','owner','raw','config','panel','hidden-observed']){
  const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,running:true});
  await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
  const button=directTraceButton(f);directTrusted(button,button.onclick);await directWaitFor(f,()=>f.localTimers.size===1);
  const read=f.known.options.readCurrentStockWaiting;assert(read(f.A,f.rule));
  if(mode==='role'){f.setEligibility('deny');f.delivery.onChange();}
  if(mode==='zone')f.known.options.onDrill(f.B);
  if(mode==='hidden'){f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));f.doc.hidden=false;}
  if(mode==='owner')f.retireOwner();
  if(mode==='hidden-observed'){f.doc.hidden=true;assert.equal(read(f.A,f.rule),null);f.doc.hidden=false;}
  if(mode==='raw'){const old=f.rawReceipt.runId;f.rawReceipt.runId='b'.repeat(32);assert.equal(read(f.A,f.rule),null);f.rawReceipt.runId=old;}
  if(mode==='config'){f.rawFacts.automationConfig.config.actions[1].target.entity_id='light.room_b';f.delivery.onChange();}
  if(mode==='panel'){const panel=button.parentNode.parentNode,readout=panel.parentNode;f.foreign.append(panel);readout.append(panel);}
  await f.flush();assert.equal(read(f.A,f.rule),null,mode);
  f.setEligibility('allow');await f.flush();assert.equal(read(f.A,f.rule),null,mode+' sticky');
  assert.equal(f.localTimers.size,0);assert.deepEqual([f.calls.facts.length,f.calls.trace.length,f.calls.watch,f.calls.runs.length,f.calls.effects.length],[1,1,1,0,0]);
  f.dispose();
 }
});

directMountTest('foreign or late exact trace receipt never becomes a path or a timer',async()=>{
  for(const late of [false,true]){
    const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,holdTrace:late,foreignTrace:!late});
    await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
    const button=directTraceButton(f);directTrusted(button,button.onclick);await directWaitFor(f,()=>f.calls.trace.length===1);
    if(late){f.known.options.onDrill(f.B);f.resolveTrace();}
    await f.flush();await f.flush();directMountAssert.equal(f.calls.runs.length,0);directMountAssert.equal(f.localTimers.size,0);f.dispose();
  }
});

directMountTest('changed configured model or exact trace-list binding cannot lend a historical path to the rendered old rule',async()=>{
  for(const change of ['config','list']){
    const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true});
    await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
    const button=directTraceButton(f);
    if(change==='config')f.rawFacts.automationConfig.config.actions[0].target.entity_id='light.room_b';
    else f.rawFacts.traceList[0].run_id='b'.repeat(32);
    directTrusted(button,button.onclick);await f.flush();await f.flush();
    directMountAssert.equal(f.calls.trace.length,0);directMountAssert.equal(f.calls.runs.length,0);
    if(change==='config'){directMountAssert.equal(directRuleReadout(f).hidden,true);directMountAssert.deepEqual(f.calls.drill.at(-1)[1],[]);}
    else directMountAssert.match(directRuleReadout(f).children[0].children[2].textContent,/nicht mehr aktuell/);
    f.dispose();
  }
});

directMountTest('delivered local State refresh retires changed exact configured receipt and historical path/timer, never silently reopens it',async()=>{
  for(const kind of ['target','same-model-data','replacement','accessor']){
    const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true});
    await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
    const button=directTraceButton(f);directTrusted(button,button.onclick);await directWaitFor(f,()=>f.localTimers.size===1);
    directMountAssert.equal(f.calls.runs.length,1);directMountAssert.equal(f.known.historical!==null,true);
    // Ordinary same-roster State changes are not a configuration change.
    f.data[0].members.find(row=>row.id===f.light).state='off';f.data[1].members.find(row=>row.id===f.light).state='off';
    f.delivery.onChange();await f.flush();
    directMountAssert.equal(directRuleReadout(f).hidden,false);directMountAssert.equal(f.localTimers.size,1);
    directMountAssert.equal(f.calls.facts.length,1);directMountAssert.equal(f.calls.trace.length,1);
    const original=f.rawFacts.automationConfig.config;let invoked=0;
    if(kind==='target')original.actions[0].target.entity_id='light.room_b';
    else if(kind==='same-model-data')original.description='Edited raw configuration';
    else if(kind==='replacement')f.rawFacts.automationConfig.config=JSON.parse(JSON.stringify(original));
    else Object.defineProperty(original,'actions',{enumerable:true,configurable:true,get(){invoked++;return [];}});
    f.delivery.onChange();await f.flush();
    directMountAssert.equal(directRuleReadout(f).hidden,true,kind);directMountAssert.equal(f.known.historical,null);
    directMountAssert.equal(f.localTimers.size,0);directMountAssert.deepEqual(f.calls.drill.at(-1)[1],[]);
    directMountAssert.equal(invoked,0);
    if(kind==='target')original.actions[0].target.entity_id=f.light;
    if(kind==='same-model-data')delete original.description;
    if(kind==='replacement')f.rawFacts.automationConfig.config=original;
    f.delivery.onChange();await f.flush();directMountAssert.equal(directRuleReadout(f).hidden,true);
    directMountAssert.deepEqual(f.calls.drill.at(-1)[1],[]);directMountAssert.equal(f.calls.configure.length,1);
    directMountAssert.equal(f.calls.facts.length,1);directMountAssert.equal(f.calls.trace.length,1);f.dispose();
  }
});

directMountTest('complete thirteen initial exact anchor waits for physical overview readiness and then consumes selected slot once',async()=>{
  const f=directMountFixture({initial:'binary_sensor.direct_zone_1',deferGeometry:true});await f.flush();
  directMountAssert.equal(f.calls.mount,1);directMountAssert.equal(f.known.options.defaultAnatomy,true);
  directMountAssert.equal(f.calls.drill.length,0);directMountAssert.equal(f.calls.selectedOffers.length,0);
  directMountAssert.equal(f.localTimers.size,1);directMountAssert.equal([...f.localTimers.values()][0].delay,2500);
  f.known.metadataReady=true;await f.flush();directMountAssert.equal(f.calls.drill.length,0,'metadata alone is not physical geometry');
  f.settleGeometry(true);await f.flush();
  directMountAssert.equal(f.calls.drill.length,1);directMountAssert.equal(f.calls.drill[0][0],f.B);
  directMountAssert.equal(f.calls.anatomy.length,1);directMountAssert.equal(f.calls.anatomy[0][0].testOnlyToken,f.B);
  directMountAssert.equal(f.calls.anatomy[0][1](),true);directMountAssert.deepEqual(f.calls.location,[f.B]);directMountAssert.equal(f.localTimers.size,0);
  f.settleGeometry(true);f.expireInitial();await f.flush();
  directMountAssert.equal(f.calls.drill.length,1);directMountAssert.equal(f.calls.mount,1);f.dispose();
});
directMountTest('initial partial is immediately symbolic and full fallback or existing deadline never admits metadata-only geometry',async()=>{
  const partial=directMountFixture({initial:'binary_sensor.direct_zone_1',complete:false,deferGeometry:true});await partial.flush();
  directMountAssert.deepEqual(partial.calls.location,[partial.B]);directMountAssert.equal(partial.calls.anatomy.length,0);
  directMountAssert.equal(partial.calls.selectedOffers.length,0);directMountAssert.equal(partial.localTimers.size,0);partial.dispose();
  for(const reason of ['settled-fallback','deadline']){
    const f=directMountFixture({initial:'binary_sensor.direct_zone_0',deferGeometry:true});await f.flush();
    directMountAssert.equal(f.calls.drill.length,0);f.known.metadataReady=true;
    if(reason==='settled-fallback')f.settleGeometry(false,true);else f.expireInitial();
    await f.flush();directMountAssert.deepEqual(f.calls.location,[f.A]);directMountAssert.equal(f.calls.anatomy.length,0);
    directMountAssert.equal(f.calls.selectedOffers.length,0);directMountAssert.equal(f.localTimers.size,0);
    f.settleGeometry(true);await f.flush();directMountAssert.equal(f.calls.drill.length,1);f.dispose();
  }
});
directMountTest('observed trusted camera action, other exact selection, view rebuild or owner withdrawal spends the initial anchor',async()=>{
  for(const reason of ['wheel','other','rebuild','owner','hidden','physical']){
    const f=directMountFixture({initial:'binary_sensor.direct_zone_0',deferGeometry:true});await f.flush();
    directMountAssert.equal(f.calls.drill.length,0);directMountAssert.equal(f.localTimers.size,1);
    if(reason==='wheel'){
      const input=f.known.surface.listeners.get('wheel');directMountAssert.ok(input);
      input({isTrusted:false});directMountAssert.equal(f.localTimers.size,1);
      input({isTrusted:true});
    }else if(reason==='other')f.known.options.onDrill(f.B);
    else if(reason==='rebuild')f.known.options.onLevelChange('overview');
    else if(reason==='owner')f.retireOwner();
    else if(reason==='hidden'){f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));f.doc.hidden=false;}
    else{f.foreign.append(f.known.view);f.known.surface.append(f.known.view);}
    f.settleGeometry(true);await f.flush();f.expireInitial();await f.flush();
    directMountAssert.equal(f.localTimers.size,0);directMountAssert.equal(f.calls.drill.length,reason==='other'?1:0);
    directMountAssert.deepEqual(f.calls.location,reason==='other'?[f.B]:[]);
    if(reason==='wheel'){f.known.options.onDrill(f.B);directMountAssert.deepEqual(f.calls.location,[f.B]);}
    f.dispose();directMountAssert.equal(f.calls.mount,1);
  }
});

directMountTest('combined initial atlas handoff and explicit configured historical rule keep one renderer and separate finite receipts',async()=>{
  const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,initial:'binary_sensor.room_a',deferGeometry:true});
  await f.flush();directMountAssert.equal(f.calls.drill.length,0);directMountAssert.equal(f.localTimers.size,1);
  const oldInitial=[...f.localTimers.values()][0];directMountAssert.equal(oldInitial.delay,2500);
  f.settleGeometry(true);await f.flush();
  directMountAssert.deepEqual(f.calls.location,[f.A]);directMountAssert.equal(f.calls.anatomy.length,1);
  directMountAssert.equal(f.calls.anatomy[0][0].testOnlyToken,f.A);directMountAssert.equal(f.localTimers.size,0);
  f.known.options.onEntityDetails(f.rule,f.opener(f.rule));
  const graph=directDetail(f).children[0].children.find(node=>node.textContent==='Konfigurierten Regelpfad öffnen');
  directMountAssert.ok(graph);directTrusted(graph,graph.onclick);await directWaitFor(f,()=>f.calls.configure.length===1);
  directMountAssert.equal(f.calls.drill.length,2);directMountAssert.deepEqual(f.calls.drill.at(-1).slice(3),[false,true,null,null]);
  directMountAssert.equal(f.calls.mount,1);directMountAssert.equal(f.calls.anatomy.length,1);
  const trace=directTraceButton(f);directTrusted(trace,trace.onclick);await directWaitFor(f,()=>f.localTimers.size===1);
  directMountAssert.equal(f.calls.runs.length,1);directMountAssert.equal(f.calls.runs[0][1],false);
  oldInitial.fn();f.settleGeometry(true);await f.flush();
  directMountAssert.equal(f.calls.drill.length,2);directMountAssert.equal(f.calls.mount,1);
  directMountAssert.deepEqual(f.calls.location,[f.A]);directMountAssert.equal(f.localTimers.size,1);
  directMountAssert.equal(f.known.historical!==null,true);
  f.known.options.onDrill(f.B);await f.flush();oldInitial.fn();f.settleGeometry(true);await f.flush();
  directMountAssert.deepEqual(f.calls.location,[f.A,f.B]);directMountAssert.equal(f.localTimers.size,0);
  directMountAssert.equal(f.known.historical,null);directMountAssert.equal(f.calls.drill.length,3);f.dispose();
});

directMountTest('selected metadata owner receives the actual trusted dispatch synchronously and exact transferred receipt lifetime',async()=>{
  const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,holdFacts:true,holdTrace:true,enforceCustody:true});
  await f.flush();f.known.options.onDrill(f.A);f.known.options.onEntityDetails(f.rule,f.opener(f.rule));
  const graph=directDetail(f).children[0].children.find(node=>node.textContent==='Konfigurierten Regelpfad öffnen');
  const event=directTrusted(graph,graph.onclick);
  directMountAssert.equal(f.calls.facts.length,1,'owner invocation must not wait for import');
  const fact=f.calls.factsCustody[0];directMountAssert.deepEqual([fact.atCall,fact.pending,fact.receipt],[true,true,true]);
  directMountAssert.equal(fact.value.event,event);directMountAssert.equal(fact.value.opener,graph);
  directMountAssert.equal(event.currentTarget,null);directMountAssert.equal(event.eventPhase,0);
  directMountAssert(Object.isFrozen(fact.value));directMountAssert.deepEqual(Object.keys(fact.value),['opener','event','isCurrent','receiptCurrent']);
  directMountAssert.equal(fact.value.isCurrent(),true);directMountAssert.equal(fact.value.receiptCurrent(),true);
  directTrusted(graph,graph.onclick);directMountAssert.equal(f.calls.facts.length,1);
  f.resolveFacts();await directWaitFor(f,()=>f.calls.configure.length===1);
  directMountAssert.equal(graph.isConnected,false);directMountAssert.equal(fact.value.isCurrent(),false);
  directMountAssert.equal(fact.value.receiptCurrent(),true);directMountAssert.equal(f.rawFacts.current(),true);
  const trace=directTraceButton(f),traceEvent=directTrusted(trace,trace.onclick);
  directMountAssert.equal(f.calls.trace.length,1,'trace owner invocation must not wait for import');
  const receipt=f.calls.traceCustody[0];directMountAssert.deepEqual([receipt.atCall,receipt.pending,receipt.receipt],[true,true,true]);
  directMountAssert.equal(receipt.value.event,traceEvent);directMountAssert.equal(receipt.value.opener,trace);
  directMountAssert.equal(traceEvent.currentTarget,null);directMountAssert.equal(traceEvent.eventPhase,0);
  directMountAssert.equal(receipt.value.isCurrent(),true);directMountAssert.equal(receipt.value.receiptCurrent(),true);
  directTrusted(trace,trace.onclick);directMountAssert.equal(f.calls.trace.length,1);
  f.resolveTrace();await directWaitFor(f,()=>f.localTimers.size===1);
  directMountAssert.equal(receipt.value.isCurrent(),false);directMountAssert.equal(receipt.value.receiptCurrent(),true);
  directMountAssert.equal(f.rawReceipt.current(),true);directMountAssert.equal(f.calls.runs.length,1);
  directMountAssert.equal(f.calls.runs[0][1],false);
  f.expire();directMountAssert.equal(receipt.value.receiptCurrent(),false);directMountAssert.equal(fact.value.receiptCurrent(),true);
  f.known.options.onDrill(f.B);directMountAssert.equal(fact.value.receiptCurrent(),false);
  f.known.options.onDrill(f.A);directMountAssert.equal(fact.value.receiptCurrent(),false);directMountAssert.equal(receipt.value.receiptCurrent(),false);
  directMountAssert.equal(f.calls.facts.length,1);directMountAssert.equal(f.calls.trace.length,1);f.dispose();
});
directMountTest('metadata owner sees no request for wrong currentTarget, ended event or hidden physical button',async()=>{
  for(const kind of ['wrong-target','ended','hidden','collapsed']){
    const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true});
    await f.flush();f.known.options.onDrill(f.A);f.known.options.onEntityDetails(f.rule,f.opener(f.rule));
    const graph=directDetail(f).children[0].children.find(node=>node.textContent==='Konfigurierten Regelpfad öffnen');
    const event={isTrusted:true,currentTarget:kind==='wrong-target'?f.foreign:graph,eventPhase:kind==='ended'?0:2,composedPath:()=>[graph,graph.parentNode]};
    if(kind==='hidden')graph.hidden=true;
    if(kind==='collapsed')graph.getClientRects=()=>[{width:0,height:20}];
    graph.onclick(event);await f.flush();await f.flush();
    directMountAssert.equal(f.calls.facts.length,0,kind);f.dispose();
  }
  for(const kind of ['wrong-target','ended','hidden','collapsed']){
    const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true});
    await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
    const trace=directTraceButton(f),event={isTrusted:true,currentTarget:kind==='wrong-target'?f.foreign:trace,eventPhase:kind==='ended'?0:2,composedPath:()=>[trace,trace.parentNode]};
    if(kind==='hidden')trace.hidden=true;
    if(kind==='collapsed')trace.getClientRects=()=>[{width:20,height:0}];
    trace.onclick(event);await f.flush();await f.flush();
    directMountAssert.equal(f.calls.trace.length,0,kind);directMountAssert.equal(f.localTimers.size,0);f.dispose();
  }
});
directMountTest('observed physical metadata opener loss before receipt is sticky, including exact ABA',async()=>{
  for(const kind of ['foreign-parent','hidden','changed-zone']){
    const f=directMountFixture({ruleMode:true,factsEnabled:true,holdFacts:true,enforceCustody:true});
    const graph=await directOpenRule(f),custody=f.calls.factsCustody[0]?.value;
    directMountAssert.ok(custody);directMountAssert.equal(custody.isCurrent(),true);
    const body=graph.parentNode;
    if(kind==='foreign-parent'){f.foreign.append(graph);body.append(graph);}
    else if(kind==='hidden')graph.hidden=true;
    else f.known.options.onDrill(f.B);
    directMountAssert.equal(custody.isCurrent(),false,kind);directMountAssert.equal(custody.receiptCurrent(),false);
    graph.hidden=false;directMountAssert.equal(custody.receiptCurrent(),false);
    f.resolveFacts();await f.flush();await f.flush();
    directMountAssert.equal(f.calls.configure.length,0);directMountAssert.equal(f.calls.facts.length,1);f.dispose();
  }
  for(const kind of ['foreign-parent','hidden','changed-zone']){
    const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,holdTrace:true,enforceCustody:true});
    await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
    const trace=directTraceButton(f);directTrusted(trace,trace.onclick);
    const custody=f.calls.traceCustody[0]?.value;directMountAssert.ok(custody);directMountAssert.equal(custody.isCurrent(),true);
    const body=trace.parentNode;
    if(kind==='foreign-parent'){f.foreign.append(trace);body.append(trace);}
    else if(kind==='hidden')trace.hidden=true;
    else f.known.options.onDrill(f.B);
    directMountAssert.equal(custody.isCurrent(),false,kind);directMountAssert.equal(custody.receiptCurrent(),false);
    trace.hidden=false;directMountAssert.equal(custody.receiptCurrent(),false);
    f.resolveTrace();await f.flush();await f.flush();
    directMountAssert.equal(f.calls.runs.length,0);directMountAssert.equal(f.localTimers.size,0);directMountAssert.equal(f.calls.trace.length,1);f.dispose();
  }
});


const offeredGraph=f=>directDetail(f).children[0]?.children.find(node=>node.textContent==='Konfigurierten Regelpfad öffnen');
directMountTest('selected rule graph invitation requires exact synchronous positive owner eligibility, not a read callback alone',async()=>{
  for(const eligibility of ['missing','deny','throw','truthy']){
    const f=directMountFixture({ruleMode:true,factsEnabled:true,eligibility});await f.flush();
    f.known.options.onDrill(f.A);f.known.options.onEntityDetails(f.rule,f.opener(f.rule));
    directMountAssert.equal(Boolean(offeredGraph(f)),false,eligibility);
    directMountAssert.equal(f.calls.facts.length,0);directMountAssert.equal(f.calls.trace.length,0);
    directMountAssert.equal(f.calls.configure.length,0);
    if(eligibility==='missing')directMountAssert.equal(f.calls.eligibility.length,0);
    else{
      directMountAssert.ok(f.calls.eligibility.length>0);
      for(const row of f.calls.eligibility){
        directMountAssert.equal(Object.isFrozen(row.request),true);
        directMountAssert.deepEqual(row.request,{anchor:f.A,entity:f.rule,kind:'automation'});
        directMountAssert.equal(row.current,true);
      }
    }
    f.dispose();
  }
});
directMountTest('locally observed eligibility withdrawal on refresh spends that exact invitation and retained callback, fresh detail only may offer',async()=>{
  const f=directMountFixture({ruleMode:true,factsEnabled:true});await f.flush();const opt=f.known.options;
  opt.onDrill(f.A);opt.onEntityDetails(f.rule,f.opener(f.rule));const graph=offeredGraph(f),handler=graph.onclick;
  directMountAssert.ok(graph);directMountAssert.equal(f.calls.facts.length,0);
  f.setEligibility('deny');directMountAssert.equal(f.delivery.onChange(),true);
  directMountAssert.equal(Boolean(offeredGraph(f)),false);directMountAssert.equal(graph.isConnected,false);
  f.setEligibility('allow');f.delivery.onChange();directMountAssert.equal(Boolean(offeredGraph(f)),false);
  directTrusted(graph,handler);await f.flush();directMountAssert.equal(f.calls.facts.length,0);
  opt.onEntityDetails(f.rule,f.opener(f.rule));const fresh=offeredGraph(f);
  directMountAssert.ok(fresh&&fresh!==graph);directTrusted(fresh,fresh.onclick);
  await directWaitFor(f,()=>f.calls.configure.length===1);
  directMountAssert.equal(f.calls.facts.length,1);directMountAssert.equal(f.calls.mount,1);directMountAssert.equal(f.calls.watch,1);
  f.dispose();
});
directMountTest('trusted graph click rechecks exact eligibility before issuing any owner read, without awaiting a refresh',async()=>{
  const f=directMountFixture({ruleMode:true,factsEnabled:true});await f.flush();const opt=f.known.options;
  opt.onDrill(f.A);opt.onEntityDetails(f.rule,f.opener(f.rule));const graph=offeredGraph(f),handler=graph.onclick;
  f.setEligibility('deny');directTrusted(graph,handler);await f.flush();
  directMountAssert.equal(f.calls.facts.length,0);directMountAssert.equal(Boolean(offeredGraph(f)),false);
  f.setEligibility('allow');directTrusted(graph,handler);await f.flush();directMountAssert.equal(f.calls.facts.length,0);f.dispose();
});
directMountTest('eligibility loss during already dispatched selected fact read withdraws invitation and exact outstanding custody, no graph or trace',async()=>{
  const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,holdFacts:true,enforceCustody:true});
  await f.flush();const opt=f.known.options;opt.onDrill(f.A);opt.onEntityDetails(f.rule,f.opener(f.rule));
  const graph=offeredGraph(f);directTrusted(graph,graph.onclick);
  directMountAssert.equal(f.calls.facts.length,1);const custody=f.calls.factsCustody[0].value;
  directMountAssert.equal(custody.isCurrent(),true);
  f.setEligibility('deny');f.delivery.onChange();
  directMountAssert.equal(Boolean(offeredGraph(f)),false);directMountAssert.equal(custody.isCurrent(),false);
  f.setEligibility('allow');f.resolveFacts();await f.flush();await f.flush();
  directMountAssert.equal(custody.receiptCurrent(),false);directMountAssert.equal(f.calls.configure.length,0);
  directMountAssert.equal(f.calls.trace.length,0);directMountAssert.equal(f.localTimers.size,0);f.dispose();
});

directMountTest('observed owner metadata eligibility loss after accepted configured graph retires exact receipt before old trace can be read',async()=>{
 const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,enforceCustody:true});
 await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
 const facts=f.calls.factsCustody[0].value,trace=directTraceButton(f);directMountAssert(facts.receiptCurrent());
 f.setEligibility('deny');f.delivery.onChange();await f.flush();
 const afterLoss={facts:facts.receiptCurrent(),trace:trace.isConnected};
 directTrusted(trace,trace.onclick);await f.flush();
 f.setEligibility('allow');f.delivery.onChange();await f.flush();
 directTrusted(trace,trace.onclick);await f.flush();
 const got={...afterLoss,restored:facts.receiptCurrent(),traceReads:f.calls.trace.length};
 console.log('ACCEPTED_GRAPH_ELIGIBILITY '+JSON.stringify(got));
 directMountAssert.deepEqual(got,{facts:false,trace:false,restored:false,traceReads:0});f.dispose();
});
directMountTest('observed owner metadata eligibility loss during held trace retires accepted graph and outstanding trace through local ABA',async()=>{
 const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,holdTrace:true,enforceCustody:true});
 await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
 const facts=f.calls.factsCustody[0].value,trace=directTraceButton(f);directTrusted(trace,trace.onclick);const receipt=f.calls.traceCustody[0].value;
 directMountAssert(facts.receiptCurrent()&&receipt.isCurrent());
 f.setEligibility('deny');f.delivery.onChange();await f.flush();const denied={facts:facts.receiptCurrent(),pending:receipt.isCurrent()};
 f.setEligibility('allow');f.delivery.onChange();f.resolveTrace();await f.flush();await f.flush();
 const got={...denied,receipt:receipt.receiptCurrent(),runs:f.calls.runs.length,timers:f.localTimers.size};
 console.log('HELD_TRACE_ELIGIBILITY '+JSON.stringify(got));
 directMountAssert.deepEqual(got,{facts:false,pending:false,receipt:false,runs:0,timers:0});f.dispose();
});
directMountTest('observed owner metadata eligibility loss clears accepted historical trace and retires graph receipt without revival',async()=>{
 const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,enforceCustody:true});
 await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
 const facts=f.calls.factsCustody[0].value,trace=directTraceButton(f);directTrusted(trace,trace.onclick);await directWaitFor(f,()=>f.localTimers.size===1);
 const receipt=f.calls.traceCustody[0].value;directMountAssert(facts.receiptCurrent()&&receipt.receiptCurrent());
 f.setEligibility('deny');f.delivery.onChange();await f.flush();f.setEligibility('allow');f.delivery.onChange();await f.flush();
 const got={facts:facts.receiptCurrent(),receipt:receipt.receiptCurrent(),historical:f.known.historical!==null,timers:f.localTimers.size};
 console.log('ACCEPTED_TRACE_ELIGIBILITY '+JSON.stringify(got));
 directMountAssert.deepEqual(got,{facts:false,receipt:false,historical:false,timers:0});f.dispose();
});


directMountTest('accepted configured graph rechecks current owner eligibility on trace click before any local refresh',async()=>{
 const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,enforceCustody:true});
 await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
 const facts=f.calls.factsCustody[0].value,trace=directTraceButton(f);directMountAssert(facts.receiptCurrent());
 f.setEligibility('deny');directTrusted(trace,trace.onclick);await f.flush();
 directMountAssert.equal(f.calls.trace.length,0);directMountAssert.equal(facts.receiptCurrent(),false);
 f.setEligibility('allow');directTrusted(trace,trace.onclick);await f.flush();
 directMountAssert.equal(f.calls.trace.length,0);directMountAssert.equal(facts.receiptCurrent(),false);
 directMountAssert.equal(f.localTimers.size,0);f.dispose();
});


// The same physical registry device can have intentionally shared members
// and different directly admitted members in two zones. It must not be
// broadened to the device's global entity roster, even on a later drill.
const groupDevice='a'.repeat(32),roomBSensor='sensor.direct_zone_b';
function groupPlan(zone,entities,name='Bestätigtes Gerät',id=groupDevice){
  const used=new Set(entities);
  return Object.freeze({devices:Object.freeze([Object.freeze({id,name,entities:Object.freeze([...entities])})]),
    ungrouped:Object.freeze(zone.members.map(row=>row.id).filter(value=>!used.has(value)))});
}
function groupRoster(data,{light,sensor},mode='valid'){
  const add=(zone,id,name)=>zone.members.push({id,name,state:'20',unit:'',numeric:null,brightnessPct:null});
  add(data[1],roomBSensor,'B Sensor');
  data[0].devicePlan=groupPlan(data[0],[light,sensor]);
  data[1].devicePlan=groupPlan(data[1],[light,roomBSensor]);
  if(mode==='valid-media-camera'){
    add(data[0],'media_player.direct_player','Player');add(data[0],'camera.direct_camera','Kamera');
    data[0].devicePlan=groupPlan(data[0],[light,sensor,'media_player.direct_player','camera.direct_camera']);
  }
  if(mode==='foreign')data[0].devicePlan=groupPlan(data[0],[light,roomBSensor]);
  if(mode==='overlap')data[0].devicePlan=groupPlan(data[0],[light,light]);
  if(mode==='bad-name')data[0].devicePlan=groupPlan(data[0],[light,sensor],'Gerät\u202e');
  if(mode==='bad-id')data[0].devicePlan=groupPlan(data[0],[light,sensor],'Gerät','device:fake');
  if(mode==='absent')delete data[0].devicePlan;
  if(mode==='foreign-cover'){
    add(data[0],'cover.direct_shutter','Rollladen');
    data[0].devicePlan=groupPlan(data[0],[light,sensor,'cover.foreign']);
  }
  if(mode==='media-limit'){
    for(let i=0;i<16;i++)add(data[0],'media_player.direct_'+i,'Player '+i);
    data[0].devicePlan=groupPlan(data[0],[light,sensor]);
  }
  if(mode==='camera-limit'){
    for(let i=0;i<16;i++)add(data[0],'camera.direct_'+i,'Kamera '+i);
    data[0].devicePlan=groupPlan(data[0],[light,sensor]);
  }
}
directMountTest('direct Brain projects the exact inventory physical grouping per selected zone, same renderer and lease',async()=>{
  const f=directMountFixture({configureRoster:groupRoster});await f.flush();const opt=f.known.options;
  opt.onDrill(f.A);
  const a=f.calls.drill[0][6];
  directMountAssert.deepEqual(a.devices,[{id:groupDevice,name:'Bestätigtes Gerät',entities:[f.light,f.sensor]}]);
  directMountAssert.deepEqual(a.players,[]);directMountAssert.deepEqual(a.cameras,[]);
  directMountAssert.equal(a.inventoryCoverage.topologyUnavailable,true);
  directMountAssert.equal(a.inventoryCoverage.denseScopeCurrent(),true);
  directMountAssert.equal(opt.observePaths,false);
  directMountAssert.equal(opt.canOpenOriginalEntity(f.light),false);
  for(const key of ['createDeviceControl','cameraAdapter','onMediaAction'])directMountAssert.equal(Object.hasOwn(opt,key),false);
  f.data[0].members[0].state='off';f.data[1].members[0].state='off';f.data[0].members[1].state='21';
  directMountAssert.equal(f.delivery.onChange(),true);directMountAssert.equal(a.inventoryCoverage.denseScopeCurrent(),true);
  directMountAssert.equal(f.calls.drill.length,1);directMountAssert.equal(f.calls.mount,1);
  opt.onEntityDetails(f.light,f.opener(f.light));const old=f.calls.control[0];directMountAssert.equal(old.isCurrent(),true);
  opt.onDrill(f.B);
  const b=f.calls.drill[1][6];
  directMountAssert.deepEqual(b.devices,[{id:groupDevice,name:'Bestätigtes Gerät',entities:[f.light,roomBSensor]}]);
  directMountAssert.equal(a.inventoryCoverage.denseScopeCurrent(),false);directMountAssert.equal(old.isCurrent(),false);
  directMountAssert.equal(b.inventoryCoverage.denseScopeCurrent(),true);directMountAssert.equal(f.calls.mount,1);directMountAssert.equal(f.calls.watch,1);
  directMountAssert.equal(f.calls.original.length,0);directMountAssert.equal(f.calls.facts.length,0);directMountAssert.equal(f.calls.trace.length,0);
  opt.onOverview();directMountAssert.equal(b.inventoryCoverage.denseScopeCurrent(),false);f.dispose();
});
for(const mode of ['delivery','control','Original'])directMountTest('direct grouped Brain retires the old named action and Original on a reported rename via '+mode,async()=>{
  const f=directMountFixture({count:2,configureRoster:groupRoster});await f.flush();
  const opt=f.known.options;opt.onDrill(f.A);
  f.known.view.dataset.brainLevel='device';opt.onLevelChange('device');
  const opener=f.opener(f.light),detail=directDetail(f);
  opt.onEntityDetails(f.light,opener);
  const body=detail.children[0],[close,original]=body.querySelectorAll('button'),control=f.calls.control[0];
  directMountAssert.equal(control.name,'Lampe');directMountAssert.equal(control.isCurrent(),true);
  directMountAssert.equal(body.children[0].textContent,control.name);
  // A peer rename and a new reported value do not retire this light.
  original.focus();f.data[0].members[1].name='Messpunkt';
  const report=name=>{for(const zone of f.data)Object.assign(zone.members[0],{state:'off',name});};
  report('Lampe');f.delivery.onChange();
  directMountAssert.equal(control.isCurrent(),true);directMountAssert.equal(f.doc.activeElement===original,true);
  if(mode==='control')f.foreign.focus();
  report('Flur neu');
  if(mode==='delivery')f.delivery.onChange();
  if(mode==='Original')directTrusted(original,original.onclick);
  if(mode==='control')directMountAssert.equal(control.isCurrent(),false);
  await f.flush();
  directMountAssert.equal(f.calls.original.length,0);directMountAssert.equal(detail.hidden,true);
  directMountAssert.equal(f.doc.activeElement===(mode==='control'?f.foreign:opener),true);
  report('Lampe');f.delivery.onChange();directTrusted(original,original.onclick);
  directMountAssert.equal(control.isCurrent(),false);directMountAssert.equal(f.calls.original.length,0);
  directMountAssert.equal(f.calls.control.length,1);directMountAssert.equal(close.isConnected,false);
  // A new deliberate selection is still allowed in this same device.
  report('Flur neu');f.delivery.onChange();opt.onEntityDetails(f.light,opener);
  const fresh=detail.children[0],next=f.calls.control[1],[back,open]=fresh.querySelectorAll('button');
  directMountAssert.equal(fresh.children[0].textContent,'Flur neu');directMountAssert.equal(next.name,'Flur neu');
  directMountAssert.equal(next.isCurrent(),true);directTrusted(open,open.onclick);
  directMountAssert.equal(f.calls.original.length,1);
  const request=f.calls.original[0];directMountAssert.equal(request.anchor,f.A);directMountAssert.equal(request.entity,f.light);
  request.onSettled();directTrusted(back,back.onclick);
  directMountAssert.equal(f.doc.activeElement===opener,true);directMountAssert.equal(f.known.view.dataset.brainLevel,'device');
  directMountAssert.deepEqual([f.calls.drill.length,f.calls.watch,f.calls.facts.length,f.calls.trace.length],[1,1,0,0]);f.dispose();
});
directMountTest('direct Brain admits observed media and camera member identities only for presentation, no camera or service adapter',async()=>{
  const f=directMountFixture({configureRoster:(data,ids)=>groupRoster(data,ids,'valid-media-camera')});await f.flush();
  f.known.options.onDrill(f.A);const scope=f.calls.drill[0][6];
  directMountAssert.deepEqual(scope.players,['media_player.direct_player']);directMountAssert.deepEqual(scope.cameras,['camera.direct_camera']);
  directMountAssert.deepEqual(scope.devices[0].entities,[f.light,f.sensor,'media_player.direct_player','camera.direct_camera']);
  for(const key of ['cameraAdapter','onMediaAction','createDeviceControl'])directMountAssert.equal(Object.hasOwn(f.known.options,key),false);
  directMountAssert.equal(f.calls.control.length,0);directMountAssert.equal(f.calls.original.length,0);f.dispose();
});
directMountTest('missing partial malformed or unrepresentable group plans remain the old neutral entity-only projection',async()=>{
  for(const mode of ['absent','foreign','overlap','bad-name','bad-id','getter','foreign-cover','media-limit','camera-limit','partial']){
    const f=directMountFixture({complete:mode!=='partial',configureRoster:(data,ids)=>{
      if(mode==='getter'){
        groupRoster(data,ids);const group={id:groupDevice,name:'Test',entities:[ids.light,ids.sensor]};
        Object.defineProperty(group,'name',{enumerable:true,get(){directMountAssert.fail('never invoke accessor');}});
        data[0].devicePlan={devices:[group],ungrouped:[]};
      }else groupRoster(data,ids,mode);
    }});await f.flush();
    f.known.options.onDrill(f.A);const scope=f.calls.drill[0][6];
    for(const key of ['devices','players','cameras'])directMountAssert.equal(Object.hasOwn(scope,key),false,mode);
    directMountAssert.deepEqual(f.calls.drill[0][5].map(row=>row.entity),f.data[0].members.map(row=>row.id),mode);
    directMountAssert.equal(scope.inventoryCoverage.topologyUnavailable,true);
    if(mode==='partial'){f.known.options.onEntityDetails(f.light,f.opener(f.light));directMountAssert.equal(f.calls.control.length,0);}
    f.dispose();
  }
});
directMountTest('an observed changed or missing exact device plan retires the scope before callback or State redraw, never rebinds an old camera',async()=>{
  for(const mode of ['name','physical-id','membership','missing','foreign']){
    const f=directMountFixture({configureRoster:groupRoster});await f.flush();
    const options=f.known.options;options.onDrill(f.A);const scope=f.calls.drill[0][6],old=f.data[0].devicePlan;
    if(mode==='name')f.data[0].devicePlan=groupPlan(f.data[0],[f.light,f.sensor],'Neuer Name');
    if(mode==='physical-id')f.data[0].devicePlan=groupPlan(f.data[0],[f.light,f.sensor],'Bestätigtes Gerät','b'.repeat(32));
    if(mode==='membership')f.data[0].devicePlan=groupPlan(f.data[0],[f.sensor,f.light]);
    if(mode==='missing')delete f.data[0].devicePlan;
    if(mode==='foreign')f.data[0].devicePlan=groupPlan(f.data[0],[f.light,roomBSensor]);
    directMountAssert.equal(options.selectionScopeCurrent(f.A),false,mode);
    directMountAssert.equal(scope.inventoryCoverage.denseScopeCurrent(),false,mode);
    f.data[0].devicePlan=old;directMountAssert.equal(scope.inventoryCoverage.denseScopeCurrent(),false,mode);
    directMountAssert.equal(f.delivery.onChange(),false,mode);await f.flush();
    directMountAssert.equal(f.calls.mount,1);directMountAssert.equal(f.calls.dispose,1);directMountAssert.equal(f.calls.drill.length,1);
    options.onDrill(f.B);directMountAssert.equal(f.calls.drill.length,1);
    f.dispose();
  }
});

directMountTest('accepted selected rule owner scope takes only one new publication and its lease check per synchronous callback',async()=>{
 const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,enforceCustody:true});
 await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
 const facts=f.calls.factsCustody[0].value,counts=[];
 f.setEligibilityProbe((request,scope)=>{
   directMountAssert(Object.isFrozen(request));directMountAssert.deepEqual(request,{anchor:f.A,entity:f.rule,kind:'automation'});
   const before=f.snapshotChecks;directMountAssert.equal(scope(),true);counts.push(f.snapshotChecks-before);return true;
 });
 directMountAssert.equal(facts.receiptCurrent(),true);
 console.log('RULE_SCOPE_SNAPSHOTS '+JSON.stringify(counts));
 directMountAssert(counts.length>0&&counts.every(n=>n===2));
 f.setEligibilityProbe(null);directMountAssert.equal(facts.receiptCurrent(),true);f.dispose();
});
directMountTest('accepted rule eligibility scope expires at synchronous callback return without retiring valid graph',async()=>{
 const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,enforceCustody:true});
 await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
 const facts=f.calls.factsCustody[0].value,saved=[];
 f.setEligibilityProbe((request,scope)=>{directMountAssert.equal(scope(),true);saved.push(scope);return true;});
 directMountAssert.equal(facts.receiptCurrent(),true);
 f.setEligibilityProbe(null);
 const before=f.snapshotChecks,after=saved.map(scope=>scope());
 console.log('RULE_SCOPE_EXPIRED '+JSON.stringify({after,checks:f.snapshotChecks-before}));
 directMountAssert(saved.length>0&&after.every(value=>value===false));
 directMountAssert.equal(f.snapshotChecks,before);
 directMountAssert.equal(facts.receiptCurrent(),true);directMountAssert.equal(f.calls.facts.length,1);f.dispose();
});
directMountTest('observed transient exact raw roster or lease loss within accepted rule eligibility remains sticky after restore',async()=>{
 for(const kind of ['member','lease','owner','panel']){
  const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,enforceCustody:true});
  await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
  const facts=f.calls.factsCustody[0].value,trace=directTraceButton(f),handler=trace.onclick;
  const panel=trace.parentNode.parentNode,readout=panel.parentNode,member=f.data[0].members;
  let observed=null;
  f.setEligibilityProbe((request,scope)=>{
   f.setEligibilityProbe(null);
   if(kind==='member')f.data[0].members=member.filter(row=>row.id!==f.rule);
   else if(kind==='lease')f.setLeaseForeign(true);
   else if(kind==='owner')f.host.hidden=true;
   else f.foreign.append(panel);
   const during=scope();
   if(kind==='member')f.data[0].members=member;
   else if(kind==='lease')f.setLeaseForeign(false);
   else if(kind==='owner')f.host.hidden=false;
   else readout.append(panel);
   observed=[during,scope()];return true;
  });
  const result=facts.receiptCurrent();await f.flush();
  directTrusted(trace,handler);await f.flush();
  const got={kind,observed,result,restored:facts.receiptCurrent(),traceReads:f.calls.trace.length,timers:f.localTimers.size};
  console.log('RULE_SCOPE_TRANSIENT '+JSON.stringify(got));
  directMountAssert.deepEqual(got,{kind,observed:[false,false],result:false,restored:false,traceReads:0,timers:0});
  f.dispose();
 }
});
directMountTest('observed synchronous rule scope loss retires accepted historical and outstanding exact trace without revival',async()=>{
 for(const held of [false,true]){
  const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,enforceCustody:true,holdTrace:held});
  await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
  const facts=f.calls.factsCustody[0].value,trace=directTraceButton(f);directTrusted(trace,trace.onclick);
  const receipt=f.calls.traceCustody[0].value;
  if(!held)await directWaitFor(f,()=>f.localTimers.size===1);
  const rows=f.data[0].members;let observed=[];
  f.setEligibilityProbe((request,scope)=>{
    f.setEligibilityProbe(null);
    f.data[0].members=rows.filter(row=>row.id!==f.rule);observed.push(scope());f.data[0].members=rows;observed.push(scope());return true;
  });
  const denied=held?receipt.isCurrent():receipt.receiptCurrent();if(held)f.resolveTrace();
  await f.flush();await f.flush();
  const got={held,observed,denied,facts:facts.receiptCurrent(),trace:receipt.receiptCurrent(),renderedHistorical:f.known.view.isConnected&&f.known.historical!==null,disposes:f.calls.dispose,timers:f.localTimers.size,reads:f.calls.trace.length};
  console.log('RULE_SCOPE_TRACE '+JSON.stringify(got));
  directMountAssert.deepEqual(got,{held,observed:[false,false],denied:false,facts:false,trace:false,renderedHistorical:false,disposes:1,timers:0,reads:1});
  if(held)directMountAssert.equal(f.calls.runs.length,0);
  f.dispose();
 }
});

directMountTest('one accepted rule receipt uses a single complete ruleBasis and only three fresh local publications',async()=>{
 const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,enforceCustody:true});
 await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
 const facts=f.calls.factsCustody[0].value,member=f.data[0].members.find(row=>row.id===f.rule);
 directMountAssert(member);
 const measures=[];
 for(let i=0;i<2;i++){
  const before={publication:f.publicationReads,total:f.snapshotChecks,eligibility:f.calls.eligibility.length};
  directMountAssert.equal(facts.receiptCurrent(),true);
  measures.push({publication:f.publicationReads-before.publication,total:f.snapshotChecks-before.total,eligibility:f.calls.eligibility.length-before.eligibility});
  member.state='off'; // Legitimate current State-only refresh, not a new identity.
 }
 console.log('RULE_RECEIPT_LOCAL_PROJECTIONS '+JSON.stringify(measures));
 directMountAssert.equal(measures.length,2);
 for(const m of measures){directMountAssert.equal(m.publication,3);directMountAssert.equal(m.eligibility,1);}
 directMountAssert.equal(f.calls.facts.length,1);directMountAssert.equal(f.calls.trace.length,0);directMountAssert.equal(f.localTimers.size,0);
 f.dispose();
});

directMountTest('accepted rule receipt post-eligibility exact member lease owner scope or physical loss retires even after restore',async()=>{
 for(const kind of ['member','lease','owner','panel','selection','eligibility']){
  const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,enforceCustody:true});
  await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
  const facts=f.calls.factsCustody[0].value,trace=directTraceButton(f),handler=trace.onclick,panel=trace.parentNode.parentNode,readout=panel.parentNode,member=f.data[0].members;
  let observed=null,calls=0;
  f.setEligibilityProbe((request,scope)=>{
   calls++;f.setEligibilityProbe(null);observed=scope();directMountAssert.equal(observed,true);
   if(kind==='member')f.data[0].members=member.filter(row=>row.id!==f.rule);
   else if(kind==='lease')f.setLeaseForeign(true);
   else if(kind==='owner')f.host.hidden=true;
   else if(kind==='panel')f.foreign.append(panel);
   else if(kind==='selection')f.known.options.onDrill(f.B);
   return kind!=='eligibility';
  });
  const result=facts.receiptCurrent();
  if(kind==='member')f.data[0].members=member;
  else if(kind==='lease')f.setLeaseForeign(false);
  else if(kind==='owner')f.host.hidden=false;
  else if(kind==='panel')readout.append(panel);
  const restored=facts.receiptCurrent();await f.flush();
  directTrusted(trace,handler);await f.flush();
  const got={kind,observed,calls,result,restored,traceReads:f.calls.trace.length,timers:f.localTimers.size};
  console.log('RULE_RECEIPT_POST_LOSS '+JSON.stringify(got));
  directMountAssert.deepEqual(got,{kind,observed:true,calls:1,result:false,restored:false,traceReads:0,timers:0});
  f.dispose();
 }
});

directMountTest('one accepted facts receipt still retires held and historical trace on post-eligibility owner loss',async()=>{
 for(const held of [false,true]){
  const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,enforceCustody:true,holdTrace:held});
  await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
  const facts=f.calls.factsCustody[0].value,trace=directTraceButton(f);directTrusted(trace,trace.onclick);
  const receipt=f.calls.traceCustody[0].value;
  if(!held)await directWaitFor(f,()=>f.localTimers.size===1);
  const rows=f.data[0].members;let observed=null;
  f.setEligibilityProbe((request,scope)=>{
   f.setEligibilityProbe(null);observed=scope();f.data[0].members=rows.filter(row=>row.id!==f.rule);return true;
  });
  const denied=facts.receiptCurrent();f.data[0].members=rows;const restored=facts.receiptCurrent();
  if(held)f.resolveTrace();await f.flush();await f.flush();
  const got={held,observed,denied,restored,trace:receipt.receiptCurrent(),renderedHistorical:f.known.view.isConnected&&f.known.historical!==null,disposes:f.calls.dispose,timers:f.localTimers.size,reads:f.calls.trace.length};
  console.log('RULE_RECEIPT_TRACE_POST_LOSS '+JSON.stringify(got));
  directMountAssert.deepEqual(got,{held,observed:true,denied:false,restored:false,trace:false,renderedHistorical:false,disposes:1,timers:0,reads:1});
  if(held)directMountAssert.equal(f.calls.runs.length,0);
  f.dispose();
 }
});


directMountTest('direct Main Brain offers one exact sparse interior roster only with complete admitted device grouping and actual selected visual identity',async()=>{
 const device='d'.repeat(32);
 const prepare=(data,{light,sensor},over=false)=>{
  if(over)for(let i=0;i<16;i++)data[0].members.push({id:'sensor.extra_'+i,name:'Additional',state:'20',unit:'',numeric:'20',brightnessPct:null});
  const entities=[light,sensor];
  data[0].devicePlan=Object.freeze({devices:Object.freeze([Object.freeze({id:device,name:'Group',entities:Object.freeze(entities)})]),
    ungrouped:Object.freeze(data[0].members.map(row=>row.id).filter(id=>!entities.includes(id)))});
 };
 const f=directMountFixture({configureRoster:prepare});await f.flush();f.known.options.onDrill(f.A);
 const [offer,current]=f.calls.anatomy[0],plan=offer.selectedInteriorPlan;directMountAssert(plan&&Object.isFrozen(plan)&&Object.isFrozen(plan.groups)&&Object.isFrozen(plan.groups[0].entities));
 directMountAssert.equal(plan.anchor,f.A);directMountAssert.equal(plan.visualId,f.data[0].visual_id);
 directMountAssert.deepEqual(plan.members,[f.light,f.sensor].sort());
 directMountAssert.deepEqual(plan.groups,[{id:device,entities:[f.light,f.sensor].sort()}]);directMountAssert.deepEqual(plan.ungrouped,[]);
 directMountAssert(current());f.data[0].members[0].state='off';f.data[1].members[0].state='off';f.delivery.onChange();directMountAssert(current());
 directMountAssert.equal(f.calls.anatomy.length,1);directMountAssert.equal(f.calls.watch,1);
 f.known.options.onOverview();directMountAssert.equal(current(),false);f.dispose();
 const over=directMountFixture({configureRoster:(data,ids)=>prepare(data,ids,true)});await over.flush();over.known.options.onDrill(over.A);
 directMountAssert(over.calls.anatomy[0][0]);directMountAssert(Object.hasOwn(over.calls.anatomy[0][0],'selectedInteriorPlan'));
 directMountAssert.equal(over.calls.anatomy[0][0].selectedInteriorPlan,null);
 directMountAssert.equal(over.calls.drill[0][6].devices.length,1);over.dispose();
 const none=directMountFixture();await none.flush();none.known.options.onDrill(none.A);
 directMountAssert.equal(none.calls.anatomy[0][0].selectedInteriorPlan,null);
 directMountAssert.equal(Object.hasOwn(none.calls.anatomy[0][0],'selectedInteriorPlan'),true);none.dispose();
 const partial=directMountFixture({complete:false,configureRoster:prepare});await partial.flush();partial.known.options.onDrill(partial.A);
 directMountAssert.equal(partial.calls.anatomy.length,0);partial.dispose();
});

directMountTest('normal direct Brain overview never promises ongoing anatomy check; only exact initial selected pending is distinct',async()=>{
 const status=f=>f.host.children[0].children[0].textContent;
 const normal=directMountFixture({deferGeometry:true});
 await normal.flush();directMountAssert.equal(status(normal),'Aktuelle Habitus-Zonen aus Home Assistant.');
 normal.settleGeometry(true);await normal.flush();directMountAssert.equal(status(normal),'Aktuelle Habitus-Zonen aus Home Assistant.');
 directMountAssert.equal(normal.calls.drill.length,0);directMountAssert.equal(normal.localTimers.size,0);normal.dispose();
 const partial=directMountFixture({count:12,complete:false});await partial.flush();
 directMountAssert.equal(status(partial),'Symbolische Karte · vollständige anatomische Zuordnung nicht bestätigt.');partial.dispose();
 const pending=directMountFixture({initial:'binary_sensor.direct_zone_1',deferGeometry:true});await pending.flush();
 directMountAssert.equal(status(pending),'Aktuelle Habitus-Zonen · ausgewähltes Modellsegment wird geprüft.');
 directMountAssert.equal(pending.localTimers.size,1);pending.settleGeometry(true);await pending.flush();
 directMountAssert.equal(status(pending),'Aktuelle Habitus-Zonen aus Home Assistant.');directMountAssert.equal(pending.calls.drill.length,1);pending.dispose();
});
directMountTest('scope copy distinguishes explicitly selected configured and historical graph from unavailable sensor history in both grouping states',async()=>{
 const note=f=>f.host.children[0].children.find(node=>node.textContent.startsWith('Anwesenheit und aktuelle Messwerte aus Home Assistant.')).textContent;
 const suffix='Konfigurierte Regelpfade und historische Regelspuren erscheinen nur bei belegter Auswahl. Sensorverläufe sind hier noch nicht verfügbar.';
 const grouped=directMountFixture({configureRoster:groupRoster});await grouped.flush();
 directMountAssert.equal(note(grouped),'Anwesenheit und aktuelle Messwerte aus Home Assistant. Physische Gerätegruppen nur aus exakt bestätigten, darstellbaren Zuordnungen; Positionen der Geräte sind schematisch. '+suffix);grouped.dispose();
 const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true});await f.flush();
 directMountAssert.equal(note(f),'Anwesenheit und aktuelle Messwerte aus Home Assistant. Physische Gerätegruppierung hier noch nicht bestätigt. '+suffix);
 await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
 directMountAssert.equal(note(f),'Anwesenheit und aktuelle Messwerte aus Home Assistant. Physische Gerätegruppierung hier noch nicht bestätigt. '+suffix);
 const button=directTraceButton(f);directTrusted(button,button.onclick);await directWaitFor(f,()=>f.localTimers.size===1);
 directMountAssert.equal(f.calls.runs.length,1);directMountAssert.equal(f.calls.runs[0][1],false);
 directMountAssert.match(directRuleReadout(f).children[0].children[2].textContent,/Historische Regelspur/);
 directMountAssert.match(note(f),/Konfigurierte Regelpfade und historische Regelspuren erscheinen nur bei belegter Auswahl/);
 directMountAssert.equal(f.calls.trace.length,1);directMountAssert.equal(f.known.options.observePaths,false);f.dispose();
});

directMountTest('direct rule view presents only a finished owner-bound current effect, independent expiry and historical remains',async()=>{
 const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,currentEffect:true});await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
 const button=directTraceButton(f);directTrusted(button,button.onclick);await directWaitFor(f,()=>f.localTimers.size===1);
 const effectNote=()=>directRuleReadout(f).children[0]?.children.find(n=>n.getAttribute('data-brain-current-stock-effect')!==null);
 directMountAssert.equal(f.calls.runs.length,1);directMountAssert.equal(f.calls.runs[0][1],false);
 directMountAssert.deepEqual(f.known.effect,[['binary_sensor.motion_a',f.rule],[f.rule,'branch:action/1'],['branch:action/1','timer.room_a'],[f.rule,'branch:action/2'],['branch:action/2',f.light]]);
 directMountAssert.match(effectNote().textContent,/Regel beendet.*Keine bestätigte physische Gerätewirkung/);
 const status=directRuleReadout(f).children[0].children[2];
 directMountAssert.match(status.textContent,/Historische Regelspur.*Bedingungsgruppen im gelesenen Lauf: Gesamtregel: erfüllt/);
 // A later reported guard state is not a new trace result and does not
 // create an active condition pair. Keep the historical result at read.
 const guard=f.data[0].members.find(row=>row.id==='binary_sensor.guard_a');assert(guard);guard.state='off';f.delivery.onChange();
 directMountAssert.equal(f.known.options.readCurrentStockEffect(f.A,f.rule)?.length,5);
 directMountAssert.match(status.textContent,/Gesamtregel: erfüllt/);
 const first=[...f.localTimers.values()][0].delay;directMountAssert(first>0&&first<15000);
 f.expire();directMountAssert.equal(f.known.effect,null);directMountAssert.equal(effectNote(),undefined);
 directMountAssert.ok(f.known.historical);directMountAssert.equal(f.localTimers.size,1);
 directMountAssert.match(status.textContent,/Bedingungsgruppen im gelesenen Lauf: Gesamtregel: erfüllt/);
 directMountAssert.equal([...f.localTimers.values()][0].delay,15000-first);
 f.expire();directMountAssert.equal(f.known.historical,null);directMountAssert.equal(f.localTimers.size,0);
 directMountAssert.equal(status.textContent,'Regelspur nicht mehr aktuell.');
 directMountAssert.equal(f.calls.trace.length,1);directMountAssert.equal(f.calls.facts.length,1);directMountAssert.equal(f.calls.watch,1);f.dispose();
});
directMountTest('direct rule current effect same-state context loss or actual selected withdrawal clears, no new read or restored receipt',async()=>{
 for(const mode of ['context','zone','hidden','owner']){
  const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,currentEffect:true});
  await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
  const button=directTraceButton(f);directTrusted(button,button.onclick);await directWaitFor(f,()=>f.localTimers.size===1);
  directMountAssert.equal(f.known.options.readCurrentStockEffect(f.A,f.rule)?.length,5);
  if(mode==='context'){
   f.effectFixture.change(r=>r.outputState.context.id='foreign');f.delivery.onChange();
   directMountAssert.equal(f.known.effect,null);directMountAssert.ok(f.known.historical);directMountAssert.equal(f.localTimers.size,1);
   f.effectFixture.change(r=>r.outputState.context.id='01AXYZ_RUN');f.delivery.onChange();await f.flush();
   directMountAssert.equal(f.known.options.readCurrentStockEffect(f.A,f.rule),null);directMountAssert.ok(f.known.historical);
  }else if(mode==='zone'){f.known.options.onDrill(f.B);await f.flush();}
  else if(mode==='hidden'){f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));f.doc.hidden=false;await f.flush();}
  else{f.retireOwner();await f.flush();}
  directMountAssert.equal(f.known.options.readCurrentStockEffect(f.A,f.rule),null,mode);
  directMountAssert.equal(f.calls.trace.length,1);directMountAssert.equal(f.calls.facts.length,1);f.dispose();
 }
});

const directCameraA='camera.direct_one',directCameraB='camera.direct_two',directCameraForeign='camera.direct_foreign';
const directCameraRoster=(data,ids)=>{
  const row=id=>({id,name:id,state:'idle',unit:'',numeric:null,brightnessPct:null});
  data[0].members.push(row(directCameraA),row(directCameraB));
  data[1].members.push(row(directCameraForeign));
};
async function selectedCameraFixture(options={}){
  const f=directMountFixture({count:2,cameraMode:'normal',configureRoster:directCameraRoster,...options});await f.flush();
  const opt=f.known.options;opt.onDrill(f.A);
  const open=id=>{const opener=f.opener(id);opt.onEntityDetails(id,opener);const detail=f.host.children[0].children.at(-1),body=detail.children[0],
    card=body?.children.find(node=>node.tagName==='details');return {opener,detail,body,card};};
  const visible=(card,ratio=1)=>{
    const observer=f.cameraObservers.find(x=>!x.stopped&&x.nodes.includes(card));
    if(observer)observer.callback([{target:card,isIntersecting:true,intersectionRatio:ratio}]);
    return observer;
  };
  return {...f,opt,open,visible};
}
directMountTest('direct Brain selected camera uses the exact shared member card, one local preview lifecycle and one Original, no automatic live grant',async()=>{
  const f=await selectedCameraFixture(),v=f.open(directCameraA);
  directMountAssert(v.card?.open);directMountAssert.equal(f.calls.control.length,0);directMountAssert.equal(f.cameraCalls.length,0);
  const originals=v.body.querySelectorAll('button').filter(node=>node.textContent==='Original in Home Assistant öffnen');
  directMountAssert.equal(originals.length,1);directMountAssert.equal(originals[0].parentNode,v.card);
  const observer=f.visible(v.card,.005);directMountAssert(observer);directMountAssert.deepEqual(observer.options,{threshold:[0,.01]});
  directMountAssert.equal(f.cameraCalls.length,0);f.visible(v.card,.01);
  const c=f.cameraCalls[0];directMountAssert.equal(f.cameraCalls.length,1);directMountAssert.equal(c.activated,1);directMountAssert(c.args.isCurrent());
  directMountAssert.deepEqual([c.args.anchor,c.args.entity],[f.A,directCameraA]);directMountAssert.deepEqual(Object.keys(c.args).sort(),['anchor','entity','isCurrent','name']);directMountAssert.equal(c.live,false);
  await originals[0].onclick({isTrusted:true,currentTarget:originals[0]});directMountAssert.equal(f.calls.original.length,1);directMountAssert.equal(f.calls.original[0].entity,directCameraA);f.calls.original[0].onSettled();
  const video=f.doc.createElement('video');c.preview.replaceChildren(video);f.delivery.onChange();
  directMountAssert(c.args.isCurrent(),'internal actual media replacement is not outer custody loss');directMountAssert.equal(c.disposed,0);directMountAssert.equal(f.cameraCalls.length,1);
  const close=v.body.querySelectorAll('button').find(node=>node.textContent==='Details schließen');
  close.onclick({isTrusted:true,eventPhase:2,composedPath:()=>[close,v.body,v.detail]});
  directMountAssert.equal(c.disposed,1);directMountAssert.equal(c.connectedAtDispose,true);directMountAssert.equal(c.args.isCurrent(),false);
  directMountAssert.equal(observer.stopped,true);directMountAssert.deepEqual(f.cameraOrder,['mount:'+directCameraA,'activate:'+directCameraA,'disconnect','dispose:'+directCameraA]);
  directMountAssert.equal(v.detail.hidden,true);directMountAssert.equal(f.doc.activeElement,v.opener);f.visible(v.card);f.delivery.onChange();
  directMountAssert.equal(f.cameraCalls.length,1);directMountAssert.equal(f.calls.watch,1);f.dispose();
});
// Exercise the actual toolbar/keyboard decision, before any level change.
function directCameraZoom(f,view=f.known.view,key=f.A){
  const read=file=>fs.readFileSync(path.join(__dirname,'../pilotsuite/web/app-panel',file),'utf8');
  const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+1);assert(i>=0&&j>i,a);return s.slice(i,j);};
  const scene=read('brain-scene-v5.js'),ui=read('brain-v7.js');
  const build=new Function('options','view','zone','up',
    part(scene,'const BRAIN_CAMERA_HOME =','const svgObject =')+'class Scene {'+
    part(scene,'  zoom(factor) {','  // Only a trusted pointer')+
    part(scene,'  installControls() {','    const stageFocused=')+'}}\n'+
    'const '+part(ui,'export function mountNativeBrain(host, rows, ','}) {').split('rows, ')[1]+'}=options;\n'+
    'const renderer=new Scene(),deepCameras=new Map(),quickOwner=null,bar={addEventListener(k,fn){this[k]=fn;}};'+
    'Object.assign(renderer,{scope:{spatialOverview:false,goUp:up},camera:{...BRAIN_SCOPE_HOME},draw(){},cancelFlight(){},'+
    'stage:{addEventListener(k,fn){this[k]=fn;}},view:{querySelector:()=>bar}});'+
    part(ui,'        renderer.closeInlineDetail=','\n      }')+
    'renderer.installControls();return {renderer,bar};');
  let ups=0;
  const {renderer,bar}=build(f.opt,view,{key},()=>{ups++;f.opt.onLevelChange('overview');});
  renderer.stage.closest=()=>null;
  return {click:camera=>bar.click({target:{closest:()=>({dataset:{camera}})}}),
    minus:()=>renderer.stage.keydown({key:'-',target:renderer.stage,preventDefault(){}}),
    state:()=>[renderer.camera.distance,ups],close:renderer.closeInlineDetail};
}
directMountTest('first direct camera minus releases once in place, next minus keeps ordinary zoom and level return',async()=>{
  for(const input of ['button','keyboard']){
    const f=await selectedCameraFixture(),z=directCameraZoom(f);z.click('+');
    const before=z.state(),v=f.open(directCameraA);f.visible(v.card);
    const c=f.cameraCalls[0],location=f.calls.location.slice();c.preview.replaceChildren(f.doc.createElement('video'));
    assert(c.args.isCurrent());if(input==='button')z.click('-');else z.minus();
    assert.deepEqual([c.disposed,c.args.isCurrent()],[1,false],input);
    assert(c.connectedAtDispose&&v.detail.hidden);assert.deepEqual(z.state(),before);
    assert.equal(f.known.view.dataset.brainLevel,'zone');assert.deepEqual(f.calls.location,location);
    f.visible(v.card);f.delivery.onChange();assert.equal(f.cameraCalls.length,1);assert.equal(f.calls.original.length,0);
    z.click('-');assert.deepEqual(z.state(),[5,0]);z.click('-');assert.deepEqual(z.state(),[5,1]);assert.equal(c.disposed,1);f.dispose();
  }
});
directMountTest('direct camera exit at home cannot consume an ordinary detail, foreign, collapsed or retired camera',async()=>{
  const f=await selectedCameraFixture(),z=directCameraZoom(f),v=f.open(directCameraA);f.visible(v.card);
  assert.equal(directCameraZoom(f,f.foreign).close(),false);assert.equal(directCameraZoom(f,f.known.view,f.B).close(),false);
  assert.equal(f.cameraCalls[0].disposed,0);z.click('-');assert.deepEqual(z.state(),[5,0]);assert.equal(f.cameraCalls[0].disposed,1);
  const other=f.open(f.light);z.click('+');z.click('-');assert.deepEqual(z.state(),[5,0]);assert(!other.detail.hidden);
  const w=f.open(directCameraB);f.visible(w.card);w.card.open=false;w.card.dispatchEvent(new Event('toggle'));
  assert.equal(z.close(),false);assert.equal(f.cameraCalls[1].disposed,1);f.dispose();
  for(const loss of ['inactive','changeOwner','retireOwner']){
    const g=await selectedCameraFixture(),zoom=directCameraZoom(g),a=g.open(directCameraA);g.visible(a.card);
    g[loss]();assert.equal(zoom.close(),false);await g.flush();assert.equal(g.cameraCalls[0].disposed,1);
    assert.equal(zoom.close(),false);assert.equal(g.cameraCalls.length,1);assert.equal(g.calls.original.length,0);g.dispose();
  }
});
directMountTest('direct Brain camera retires on visibility, semantic level return, A→B, outer ABA or owner loss; never auto replays',async()=>{
  for(const kind of ['visibility','zoom','switch','media-ABA','slot-ABA','card-ABA','card-hidden','owner','hidden']){
    const f=await selectedCameraFixture(),v=f.open(directCameraA);f.visible(v.card);const c=f.cameraCalls[0];directMountAssert(c?.args.isCurrent(),kind);
    if(kind==='visibility')f.visible(v.card,.005);
    else if(kind==='zoom'){f.known.view.dataset.brainLevel='zone';f.opt.onLevelChange('zone');}
    else if(kind==='switch')f.opt.onDrill(f.B);
    else if(kind.endsWith('ABA')){const node=kind==='media-ABA'?c.node:kind==='slot-ABA'?c.node.parentNode:v.card,parent=node.parentNode;f.foreign.append(node);parent.append(node);f.delivery.onChange();}
    else if(kind==='card-hidden'){v.card.hidden=true;f.visible(v.card);v.card.hidden=false;}
    else if(kind==='owner')f.retireOwner();
    else{f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));f.doc.hidden=false;}
    await f.flush();directMountAssert.equal(c.disposed,1,kind);directMountAssert.equal(c.args.isCurrent(),false,kind);
    directMountAssert.equal(c.connectedAtDispose,true,kind);f.visible(v.card);f.delivery.onChange();
    directMountAssert.equal(f.cameraCalls.length,1,kind);
    if(kind==='switch')directMountAssert.equal(f.known.view.dataset.brainLevel,'zone');
    f.dispose();
  }
});
directMountTest('direct Brain camera no partial, foreign, hidden or offscreen read; unsupported observer follows shared viewport fallback; unconfirmed cleanup denies next camera only',async()=>{
  for(const kind of ['partial','foreign','missing','viewport','fallback','card-rect','activation-false','dispose-false','next']){
    const f=await selectedCameraFixture({complete:kind!=='partial',cameraMode:['missing','activation-false','dispose-false'].includes(kind)?kind:'normal',
      cameraObserver:!['fallback','viewport'].includes(kind)});
    const v=f.open(kind==='foreign'?directCameraForeign:directCameraA);
    if(kind==='partial'||kind==='foreign'){directMountAssert.equal(f.cameraCalls.length,0,kind);directMountAssert.equal(f.calls.control.length,0);f.dispose();continue;}
    if(kind==='viewport'){
      // Exact viewport fallback is evaluated when the visible card is
      // created. Force offscreen before the next explicit card adoption.
      const close=v.body.querySelectorAll('button').find(node=>node.textContent==='Details schließen');
      close.onclick({isTrusted:true,eventPhase:2,composedPath:()=>[close,v.body,v.detail]});
      const before=f.cameraCalls.length,create=f.doc.createElement;
      f.doc.createElement=tag=>{const node=create(tag);if(tag==='details')node.rect={width:20,height:20,top:800,bottom:820,left:0,right:20};return node;};
      f.open(directCameraB);directMountAssert.equal(f.cameraCalls.length,before);f.dispose();continue;
    }
    if(kind==='card-rect'){v.card.rect={width:20,height:20,top:800,bottom:820,left:0,right:20};f.visible(v.card);directMountAssert.equal(f.cameraCalls.length,0);f.dispose();continue;}
    if(kind==='missing'){directMountAssert.equal(f.cameraCalls.length,0);directMountAssert(v.body.querySelectorAll('button').some(node=>node.textContent==='Original in Home Assistant öffnen'));f.dispose();continue;}
    f.visible(v.card);const c=f.cameraCalls[0];directMountAssert(c,kind);directMountAssert.equal(c.activated,1);
    if(kind==='activation-false'){directMountAssert.equal(c.disposed,1);directMountAssert.equal(c.args.isCurrent(),false);f.dispose();continue;}
    if(kind==='dispose-false'||kind==='next'){
      const second=f.open(directCameraB);f.visible(second.card);
      directMountAssert.equal(c.disposed,1);directMountAssert(c.connectedAtDispose);
      directMountAssert.equal(f.cameraCalls.length,kind==='next'?2:1,kind);
      if(kind==='next')directMountAssert(f.cameraCalls[1].args.isCurrent());
      directMountAssert(second.body.querySelectorAll('button').some(node=>node.textContent==='Original in Home Assistant öffnen'));
    }
    f.dispose();
  }
});

const passiveFireTV='media_player.fire_tv',passiveMove='media_player.sonos_move',passiveClimate='climate.direct_thermostat',passiveVacuum='vacuum.direct_cleaner';
async function directPassiveStatusFixture(options={}){
  const module=await import(uri(inventory)),a='binary_sensor.direct_zone_0',b='binary_sensor.direct_zone_1';
  const labels=[{label_id:'habitus_zone'},{label_id:'tag0'},{label_id:'tag1'}],
    areas=[{area_id:'a',labels:['tag0']},{area_id:'b',labels:['tag1']}];
  const entities=[{entity_id:a,id:'0'.repeat(32),area_id:'a',labels:['habitus_zone','tag0'],name:'Zone A'},
    {entity_id:b,id:'1'.repeat(32),area_id:'b',labels:['habitus_zone','tag1'],name:'Zone B'},
    {entity_id:passiveFireTV,name:'Fire TV',platform:'androidtv',labels:['tag0']},
    {entity_id:passiveMove,name:'Sonos Move',platform:'sonos',labels:['tag0','tag1']},
    {entity_id:passiveClimate,name:'Thermostat',platform:'z_wave_js',labels:['tag0']}];
  if(options.includeVacuum===true)entities.push({entity_id:passiveVacuum,name:'Saugroboter',platform:'fixture',labels:['tag0']});
  const states={};
  const set=(entity,state,attributes)=>{states[entity]={entity_id:entity,state,attributes};};
  set(a,'on',{device_class:'occupancy'});set(b,'off',{device_class:'occupancy'});
  set(passiveFireTV,'playing',{media_title:'Simpsons',source:'TV',volume_level:.4});
  set(passiveMove,'playing',{media_title:'FM4',source:'Radio',volume_level:.2,group_members:[passiveMove]});
  set(passiveClimate,'heat',{hvac_action:'idle',current_temperature:21.5,temperature:22});
  if(options.includeVacuum===true)set(passiveVacuum,'docked',{battery_level:73});
  const wire=[],collections={'config/label_registry/list':labels,'config/area_registry/list':areas,'config/entity_registry/list':entities};
  const source=await module.readDirectStockRegistrySnapshot({callWS:async request=>{wire.push(request.type);return collections[request.type];}});
  directMountAssert(source);const project=()=>module.projectDirectStockHabitus(source,states,'°C');
  const members=id=>project().zones.find(zone=>zone.id===id).members;
  const f=directMountFixture({count:2,readStockText:module.stockSnapshotText,configureRoster:data=>{
    data[0].members.push(...members(a));data[1].members.push(...members(b));
  },...options});
  await f.flush();const opt=f.known.options;opt.onDrill(f.A);
  const update=()=>{
    for(const zone of f.data)zone.members=[...zone.members.filter(row=>![passiveFireTV,passiveMove,passiveClimate,passiveVacuum].includes(row.id)),...members(zone.id)];
    return f.delivery.onChange();
  };
  const open=id=>{const opener=f.opener(id);opt.onEntityDetails(id,opener);const detail=f.host.children[0].children.at(-1),body=detail.children[0],
    list=body?.children.find(node=>node.tagName==='dl'),value=body?.children[2];
    return {opener,detail,body,list,value,original:body?.querySelectorAll('button').find(node=>node.textContent==='Original in Home Assistant öffnen')};};
  const rows=list=>Array.from(list?.children??[],node=>node.textContent);
  return {...f,module,opt,set,states,open,rows,update,wire,project};
}
directMountTest('direct Brain media passive status uses exactly current stock title source and volume without changing Original or control',async()=>{
  const f=await directPassiveStatusFixture(),v=f.open(passiveFireTV);
  directMountAssert(v.list&&!v.list.hidden);directMountAssert.equal(v.value.textContent,'Wiedergabe');
  directMountAssert.deepEqual(f.rows(v.list),['Titel','Simpsons','Quelle','TV','Lautstärke','40 %']);
  directMountAssert.equal(f.calls.control.length,1);const control=f.calls.control[0];v.original.focus();
  f.set(passiveFireTV,'paused',{media_title:'Nachrichten',source:'HDMI',volume_level:.5});directMountAssert(f.update());
  directMountAssert.equal(v.value.textContent,'Pausiert');
  directMountAssert.deepEqual(f.rows(v.list),['Titel','Nachrichten','Quelle','HDMI','Lautstärke','50 %']);
  directMountAssert.equal(f.doc.activeElement,v.original);directMountAssert.equal(f.calls.control[0],control);directMountAssert.equal(f.calls.control.length,1);directMountAssert(control.isCurrent());
  for(const flags of [{restored:true},{assumed_state:true}]){
    f.set(passiveFireTV,'playing',{media_title:'STALE',source:'STALE',volume_level:.9,...flags});directMountAssert(f.update());
    directMountAssert.equal(v.value.textContent,'Unbekannt');directMountAssert(v.list.hidden);directMountAssert.deepEqual(f.rows(v.list),[]);
  }
  f.set(passiveFireTV,'unavailable',{media_title:'STALE',source:'STALE'});f.update();directMountAssert(v.list.hidden);
  directMountAssert.equal(f.wire.length,3);directMountAssert.equal(f.calls.watch,1);directMountAssert.equal(f.calls.original.length,0);f.dispose();
});
directMountTest('direct Brain vacuum detail displays exactly the same live battery and state as the selected Zone, without recreating Original or controls',async()=>{
  const f=await directPassiveStatusFixture({includeVacuum:true}),v=f.open(passiveVacuum);
  const exactZone=()=>f.project().zones.find(zone=>zone.id===f.A).members.find(row=>row.id===passiveVacuum);
  const parity=(text,expected)=>{
    const member=exactZone();directMountAssert.equal(f.module.stockSnapshotText(member),text);
    directMountAssert.deepEqual(member.passiveDevice.details.flatMap(row=>[row.label,row.value]),expected);
    directMountAssert(v.list,'the existing Full Brain needs a passive vacuum detail list');
    directMountAssert.equal(v.value.textContent,text);directMountAssert.deepEqual(f.rows(v.list),expected);
    directMountAssert.equal(v.list.hidden,expected.length===0);
  };
  parity('An der Station',['Akku','73 %']);
  directMountAssert.equal(f.calls.control.length,1);const control=f.calls.control[0],original=v.original;directMountAssert(original);original.focus();
  for(const [state,attrs,text,expected] of [
    ['cleaning',{battery_level:42},'Reinigt',['Akku','42 %']],
    ['paused',{battery_level:0},'Pausiert',['Akku','0 %']],
    ['returning',{battery_level:100},'Kehrt zurück',['Akku','100 %']],
    ['idle',{battery_level:37.5},'Bereit',['Akku','37.5 %']],
    ['error',{battery_level:101},'Fehler',[]],
    ['idle',{battery_level:-1},'Bereit',[]],
    ['docked',{battery_level:'73'},'An der Station',[]],
    ['docked',{battery_level:73,restored:true},'Unbekannt',[]],
    ['cleaning',{battery_level:73,assumed_state:true},'Unbekannt',[]],
    ['unavailable',{battery_level:73},'Unbekannt',[]],
  ]){
    f.set(passiveVacuum,state,attrs);directMountAssert(f.update());parity(text,expected);
    directMountAssert.equal(f.doc.activeElement,original);directMountAssert.equal(f.calls.control.length,1);directMountAssert.equal(f.calls.control[0],control);directMountAssert(control.isCurrent());
    directMountAssert.equal(v.body.querySelectorAll('button').find(n=>n.textContent==='Original in Home Assistant öffnen'),original);
  }
  f.set(passiveVacuum,'docked',{battery_level:73});f.update();parity('An der Station',['Akku','73 %']);
  f.retireOwner();await f.flush();directMountAssert(v.list.hidden);directMountAssert.deepEqual(f.rows(v.list),[]);directMountAssert.equal(control.isCurrent(),false);
  directMountAssert.equal(f.wire.length,3);directMountAssert.equal(f.calls.watch,1);directMountAssert.equal(f.calls.original.length,0);f.dispose();
});
directMountTest('direct Brain vacuum passive battery is readable in partial roster but never enables actions, and clears on observed departure',async()=>{
  const f=await directPassiveStatusFixture({includeVacuum:true,complete:false}),v=f.open(passiveVacuum);
  directMountAssert.deepEqual(f.rows(v.list),['Akku','73 %']);directMountAssert.equal(v.original,undefined);directMountAssert.equal(f.calls.control.length,0);
  f.set(passiveVacuum,'cleaning',{battery_level:12});directMountAssert(f.update());directMountAssert.deepEqual(f.rows(v.list),['Akku','12 %']);
  f.opt.onDrill(f.B);directMountAssert(v.list.hidden);directMountAssert.deepEqual(f.rows(v.list),[]);
  directMountAssert.equal(f.calls.original.length,0);directMountAssert.equal(f.calls.control.length,0);directMountAssert.equal(f.wire.length,3);f.dispose();
});
directMountTest('direct Brain climate passive mode activity actual setpoint and range follow identical typed stock projection, unknown clears',async()=>{
  const f=await directPassiveStatusFixture(),v=f.open(passiveClimate);
  directMountAssert.equal(v.value.textContent,'Modus: Heizen');directMountAssert.deepEqual(f.rows(v.list),['Gemeldete Aktivität','Wartet','Isttemperatur','21.5 °C','Solltemperatur','22 °C']);
  const c=f.calls.control[0];v.original.focus();
  for(const [state,attrs,text,expected] of [
    ['heat_cool',{hvac_action:'heating',current_temperature:20,target_temp_low:21,target_temp_high:24},'Modus: Heizen/Kühlen',['Gemeldete Aktivität','Heizt','Isttemperatur','20 °C','Sollbereich','21 bis 24 °C']],
    ['off',{hvac_action:'off',current_temperature:19,temperature:25},'Modus: Aus',['Gemeldete Aktivität','Aus','Isttemperatur','19 °C']],
    ['heat',{hvac_action:'heating',current_temperature:20,temperature:22,assumed_state:true},'Unbekannt',[]],
    ['heat',{hvac_action:'heating',current_temperature:20,temperature:22,restored:true},'Unbekannt',[]],
  ]){
    f.set(passiveClimate,state,attrs);directMountAssert(f.update());directMountAssert.equal(v.value.textContent,text);directMountAssert.deepEqual(f.rows(v.list),expected);
    directMountAssert.equal(v.list.hidden,expected.length===0);directMountAssert.equal(f.doc.activeElement,v.original);directMountAssert.equal(f.calls.control[0],c);directMountAssert.equal(f.calls.control.length,1);
  }
  f.set(passiveClimate,'heat',{current_temperature:21,hvac_action:'idle',temperature:22});f.update();
  f.retireOwner();await f.flush();directMountAssert(v.list.hidden);directMountAssert.deepEqual(f.rows(v.list),[]);directMountAssert.equal(c.isCurrent(),false);
  directMountAssert.equal(f.wire.length,3);f.dispose();
});
directMountTest('direct Brain climate passive contradictory stock unit clears numeric rows without changing named Original or activity',async()=>{
  const f=await directPassiveStatusFixture(),v=f.open(passiveClimate);
  const c=f.calls.control[0],opener=v.original;opener.focus();
  const measured={hvac_action:'idle',current_temperature:21.5,temperature:22};
  const known=['Gemeldete Aktivität','Wartet','Isttemperatur','21.5 °C','Solltemperatur','22 °C'];
  directMountAssert.deepEqual(f.rows(v.list),known);
  for(const unit of ['°F',null,undefined,{},'']){
    f.set(passiveClimate,'heat',{...measured,unit_of_measurement:unit});directMountAssert(f.update());
    directMountAssert.equal(v.value.textContent,'Modus: Heizen');
    directMountAssert.deepEqual(f.rows(v.list),['Gemeldete Aktivität','Wartet']);
    directMountAssert.equal(v.list.hidden,false);directMountAssert.equal(f.doc.activeElement,opener);
    directMountAssert.equal(v.body.querySelectorAll('button').find(n=>n.textContent==='Original in Home Assistant öffnen'),opener);
    directMountAssert.equal(f.calls.control[0],c);directMountAssert.equal(f.calls.control.length,1);
  }
  f.set(passiveClimate,'heat',measured);directMountAssert(f.update());directMountAssert.deepEqual(f.rows(v.list),known);
  directMountAssert.equal(f.wire.length,3);directMountAssert.equal(f.calls.watch,1);directMountAssert.equal(f.calls.original.length,0);
  f.dispose();
});
directMountTest('direct Brain passive shared Sonos status remains local, partial read-only, own malformed rows and observed outer ABA retire stale details',async()=>{
  const f=await directPassiveStatusFixture({complete:false}),a=f.open(passiveMove);
  directMountAssert.deepEqual(f.rows(a.list),['Titel','FM4','Quelle','Radio','Lautstärke','20 %']);
  directMountAssert.equal(f.calls.control.length,0);directMountAssert.equal(a.original,undefined);
  f.set(passiveMove,'paused',{media_title:'Cover Weekly',source:'Spotify',volume_level:.3});f.update();
  directMountAssert.deepEqual(f.rows(a.list),['Titel','Cover Weekly','Quelle','Spotify','Lautstärke','30 %']);
  f.opt.onDrill(f.B);directMountAssert(a.list.hidden);directMountAssert.deepEqual(f.rows(a.list),[]);
  const b=f.open(passiveMove);directMountAssert.deepEqual(f.rows(b.list),['Titel','Cover Weekly','Quelle','Spotify','Lautstärke','30 %']);
  directMountAssert.equal(f.calls.control.length,0);directMountAssert.equal(f.calls.original.length,0);
  const actual=f.data[1].members.find(row=>row.id===passiveMove);let getter=0;
  for(const passive of [
    Object.freeze({stateLabel:'Pausiert',get details(){getter++;return []}}),
    Object.freeze({stateLabel:'Pausiert',details:Object.freeze([Object.freeze({label:'Titel',value:'Unbelegt',other:'foreign'})])}),
    {stateLabel:'Pausiert',details:[{label:'Titel',value:'Unbelegt'}]}
  ]){
    f.data[1].members=f.data[1].members.map(row=>row.id===passiveMove?{...actual,passiveDevice:passive}:row);
    directMountAssert(f.delivery.onChange());directMountAssert(b.list.hidden);directMountAssert.deepEqual(f.rows(b.list),[]);
  }
  directMountAssert.equal(getter,0);f.update();directMountAssert(!b.list.hidden);
  const parent=b.list.parentNode;f.foreign.append(b.list);parent.append(b.list);f.delivery.onChange();await f.flush();
  directMountAssert(b.list.hidden);directMountAssert.deepEqual(f.rows(b.list),[]);directMountAssert(b.detail.hidden);
  directMountAssert.equal(f.wire.length,3);f.dispose();
});

const overviewUnique='switch.overview_only',overviewMedia='media_player.overview_only',overviewShared='binary_sensor.overview_shared',overviewSensor='sensor.overview_temp',overviewRule='automation.overview_rule';
function overviewActivityRoster(data){
 const add=(zone,id,state)=>zone.members.push({id,name:id,state,unit:'',numeric:null,brightnessPct:null});
 add(data[0],overviewUnique,'off');add(data[1],overviewMedia,'paused');add(data[0],overviewShared,'off');add(data[1],overviewShared,'off');
 add(data[0],overviewSensor,'20');add(data[0],overviewRule,'on');
}
async function overviewActivityFixture(opts={}){
 const f=directMountFixture({count:2,configureRoster:overviewActivityRoster,...opts});await f.flush();
 const change=(id,state)=>{for(const zone of f.data)for(const row of zone.members)if(row.id===id)row.state=state;return f.delivery.onChange();};
 const results=()=>f.calls.observedActivity.map(row=>[...row.anchors]);return {...f,change,results};
}
directMountTest('direct overview activity only a newly observed known uniquely admitted member change, no causal or presence inference',async()=>{
 const f=await overviewActivityFixture();
 directMountAssert.deepEqual(f.results(),[],'initial known values are a baseline');
 f.change(overviewUnique,'on');directMountAssert.deepEqual(f.results(),[[f.A]]);
 const proof=f.calls.observedActivity[0];directMountAssert(Object.isFrozen(proof.anchors));directMountAssert(proof.current());
 f.change(overviewUnique,'on');f.change(overviewShared,'on');f.change(overviewSensor,'21');f.change(overviewRule,'off');
 f.data[0].name='Same identity, new display';f.delivery.onChange();f.data[0].presence='off';f.delivery.onChange();
 directMountAssert.deepEqual(f.results(),[[f.A]],'no repeated/unknown association/shared/name/numeric/enabled/root pulse');
 f.change(overviewMedia,'playing');directMountAssert.deepEqual(f.results(),[[f.A],[f.B]]);
 f.change(overviewUnique,'unknown');f.change(overviewUnique,'off');directMountAssert.deepEqual(f.results(),[[f.A],[f.B]],'unknown recovery only seeds baseline');
 f.change(overviewUnique,'on');directMountAssert.deepEqual(f.results(),[[f.A],[f.B],[f.A]]);
 directMountAssert.equal(f.calls.watch,1);directMountAssert.equal(f.calls.control.length,0);directMountAssert.equal(f.calls.facts.length,0);directMountAssert.equal(f.calls.trace.length,0);
 directMountAssert.equal(f.known.options.observePaths,false);f.dispose();directMountAssert.equal(proof.current(),false);
});
directMountTest('direct overview activity baseline retires on zoom navigation hidden owner partial or observed marker return, never replays',async()=>{
 for(const mode of ['zoom','marker-ABA','hidden','owner','partial']){
  const f=await overviewActivityFixture({complete:mode!=='partial'});
  f.change(overviewUnique,'on');if(mode==='partial'){directMountAssert.deepEqual(f.results(),[]);f.dispose();continue;}
  directMountAssert.deepEqual(f.results(),[[f.A]]);const proof=f.calls.observedActivity[0];
  if(mode==='zoom'){
   f.known.options.onDrill(f.A);f.change(overviewUnique,'off');f.known.view.dataset.brainLevel='overview';f.known.options.onOverview();f.known.options.onLevelChange('overview');f.delivery.onChange();
   directMountAssert.equal(proof.current(),false);directMountAssert.deepEqual(f.results(),[[f.A]],'reentry only baseline');
   f.change(overviewUnique,'on');directMountAssert.deepEqual(f.results(),[[f.A],[f.A]]);
  }else if(mode==='marker-ABA'){
   const marker=f.opener(f.A),parent=marker.parentNode;f.foreign.append(marker);parent.append(marker);f.delivery.onChange();
   directMountAssert.equal(proof.current(),false);directMountAssert.deepEqual(f.results(),[[f.A]]);
   f.change(overviewUnique,'off');directMountAssert.deepEqual(f.results(),[[f.A],[f.A]],'only new observed current change');
  }else{
   if(mode==='hidden'){f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));f.doc.hidden=false;}
   else f.retireOwner();
   await f.flush();directMountAssert.equal(proof.current(),false);f.change(overviewUnique,'off');directMountAssert.deepEqual(f.results(),[[f.A]]);
  }
  f.dispose();directMountAssert.equal(proof.current(),false);directMountAssert.equal(f.calls.watch,1);
 }
});

for(const mode of ['ordinary','marker-detach','marker-ABA','host-ABA'])directMountTest('direct overview activity first read spends an observed physical marker loss before any watch callback: '+mode,async()=>{
  const f=await overviewActivityFixture();f.change(overviewUnique,'on');
  directMountAssert.deepEqual(f.results(),[[f.A]]);const proof=f.calls.observedActivity[0];
  directMountAssert(proof.current());const start=f.calls.activityClears,marker=f.opener(f.A);
  if(mode==='marker-detach')marker.remove();
  if(mode==='marker-ABA'){const parent=marker.parentNode;f.foreign.append(marker);parent.append(marker);}
  if(mode==='host-ABA'){f.foreign.append(f.host);f.page.append(f.host);}
  const first=proof.current(),clears=f.calls.activityClears-start,second=proof.current();
  directMountAssert.equal(first,mode==='ordinary',mode+' first receipt after physical change');
  directMountAssert.equal(second,mode==='ordinary',mode+' no rearm');
  directMountAssert.equal(clears>0,mode!=='ordinary',mode+' synchronous retirement');
  directMountAssert.equal(f.calls.watch,1);directMountAssert.equal(f.calls.control.length,0);
  f.dispose();directMountAssert.equal(proof.current(),false);
});

function directMotionRoster(rows,{A,B}){
 rows[0].members.push({id:'binary_sensor.motion_a',name:'Bewegung A',state:'on',unit:'',numeric:null,brightnessPct:null,motionEligible:true});
 rows[1].members.push({id:'binary_sensor.motion_b',name:'Bewegung B',state:'off',unit:'',numeric:null,brightnessPct:null,motionEligible:true});
}
function motionSummary(request,custody,{foreign=false,zero=false}={}){
 const [a,b]=request.anchors,end=Date.now()/1000,freeze=row=>Object.freeze(row);
 const summary=freeze({schema:'pilotsuite-motion-routes/1',window_start:end-21600,window_end:end,window_hours:6,max_gap_seconds:45,
  assigned_inputs:2,recorded_inputs:zero?0:2,zone_coverage:freeze([freeze({anchor:a,assigned:1,recorded:zero?0:1,usable:zero?0:1}),
   freeze({anchor:foreign?'binary_sensor.foreign':b,assigned:1,recorded:zero?0:1,usable:zero?0:1})]),
  zones:freeze(zero?[]:[freeze({a,b,confirmed:false,a_to_b:2,b_to_a:1})]),places:freeze([]),gaps:zero,fullCoverage:false});
 return freeze({summary,current:()=>custody.receiptCurrent()});
}
function motionControls(f){
 const boxes=f.host.querySelectorAll('details');directMountAssert.equal(boxes.length,1);
 const box=boxes[0],button=box.children.find(row=>row.tagName==='button'),status=box.children.find(row=>row.getAttribute('role')==='status'),
  coverage=box.children[4],pairs=box.children.find(row=>row.tagName==='ul');
 const show=()=>{box.open=true;box.ontoggle();};
 const click=(trusted=true)=>button.onclick({isTrusted:trusted,type:'click',eventPhase:2,currentTarget:button,composedPath:()=>[button,box,box.parentNode]});
 return {box,button,status,coverage,pairs,show,click};
}
directMountTest('direct motion overview optional truthful at-read aggregate and one explicit trusted owner callback',async()=>{
 const absent=directMountFixture({count:2,configureRoster:directMotionRoster});await absent.flush();directMountAssert.equal(absent.host.querySelectorAll('details').length,0);absent.dispose();
 const calls=[];
 const f=directMountFixture({count:2,configureRoster:directMotionRoster,motionRead:(request,custody)=>{
  directMountAssert(Object.isFrozen(request)&&Object.isFrozen(request.anchors)&&Object.isFrozen(custody));
  directMountAssert.equal(custody.opener.disabled,false);directMountAssert.equal(custody.event.isTrusted,true);
  directMountAssert.equal(custody.event.currentTarget,custody.opener);directMountAssert.equal(custody.isCurrent(),true);
  directMountAssert.equal(custody.receiptCurrent(),true);calls.push({request,custody});return Promise.resolve(motionSummary(request,custody));
 }});
 await f.flush();const ui=motionControls(f);directMountAssert.equal(ui.box.hidden,false);directMountAssert.equal(calls.length,0);
 ui.show();directMountAssert.equal(calls.length,0);ui.click(false);directMountAssert.equal(calls.length,0);ui.click();await f.flush();
 directMountAssert.equal(calls.length,1);directMountAssert.deepEqual(calls[0].request,{anchors:[f.A,f.B]});
 directMountAssert.equal(ui.button.disabled,false);directMountAssert.equal(ui.pairs.hidden,false);directMountAssert.equal(ui.pairs.children.length,1);
 directMountAssert.match(ui.pairs.children[0].children[0].textContent,/Zone 0 ↔ Zone 1/);
 directMountAssert.match(ui.pairs.children[0].children[1].textContent,/2 → \/ 1 ←/);
 directMountAssert.match(ui.coverage.textContent,/2 von 2 angefragten Zonen/);
 directMountAssert.match(ui.status.textContent,/Historischer Vergleich beim Lesen/);
 directMountAssert.match(ui.box.children[1].textContent,/Keine Wege von Personen.*keine Live- oder Regelverbindungen.*kein automatisches Lernen/);
 const reads=f.publicationReads;for(let i=0;i<8;i++)directMountAssert(calls[0].custody.receiptCurrent());directMountAssert.equal(f.publicationReads,reads);
 directMountAssert.equal(f.calls.watch,1);directMountAssert.equal(f.localTimers.size,0);
 f.dispose();directMountAssert(!calls[0].custody.receiptCurrent());directMountAssert.equal(ui.pairs.hidden,true);
});
directMountTest('direct motion overview partial or overflow neutral and foreign aggregate fails closed',async()=>{
 for(const mode of ['partial','overflow']){
  let calls=0;const f=directMountFixture({count:2,complete:mode!=='partial',configureRoster(rows,ids){
   directMotionRoster(rows,ids);if(mode==='overflow')for(let i=0;i<47;i++)rows[0].members.push({id:'binary_sensor.extra_'+i,name:'Bewegung '+i,state:'on',unit:'',motionEligible:true});
  },motionRead:()=>{calls++;return null;}});await f.flush();const ui=motionControls(f);ui.show();directMountAssert.equal(ui.button.disabled,true);ui.click();directMountAssert.equal(calls,0);f.dispose();
 }
 const f=directMountFixture({count:2,configureRoster:directMotionRoster,motionRead:(request,custody)=>Promise.resolve(motionSummary(request,custody,{foreign:true}))});
 await f.flush();const ui=motionControls(f);ui.show();ui.click();await f.flush();directMountAssert.equal(ui.pairs.hidden,true);directMountAssert.equal(ui.coverage.hidden,true);directMountAssert.match(ui.status.textContent,/Kein auswertbarer/);f.dispose();
});
directMountTest('direct motion overview held read leaves on level change and fresh explicit overview zero stays historical',async()=>{
 let resolve,first=true;const calls=[];
 const f=directMountFixture({count:2,configureRoster:directMotionRoster,motionRead:(request,custody)=>{
  calls.push({request,custody});if(first){first=false;return new Promise(r=>{resolve=()=>r(motionSummary(request,custody));});}
  return Promise.resolve(motionSummary(request,custody,{zero:true}));
 }});
 await f.flush();const ui=motionControls(f);ui.show();ui.click();directMountAssert.equal(calls.length,1);directMountAssert.equal(ui.button.disabled,true);ui.click();directMountAssert.equal(calls.length,1);
 f.known.options.onDrill(f.A);directMountAssert.equal(ui.box.hidden,true);directMountAssert(!calls[0].custody.isCurrent());resolve();await f.flush();
 directMountAssert.equal(ui.pairs.hidden,true);directMountAssert.equal(ui.coverage.hidden,true);
 f.known.view.dataset.brainLevel='overview';f.known.options.onLevelChange('overview');f.known.options.onOverview();directMountAssert.equal(ui.box.hidden,false);
 directMountAssert.equal(calls.length,1);ui.show();ui.click();await f.flush();directMountAssert.equal(calls.length,2);
 directMountAssert.equal(ui.pairs.hidden,true);directMountAssert.match(ui.status.textContent,/Keine passende Folge.*Datenlücken vorhanden.*Historischer Vergleich/);
 f.dispose();
});
directMountTest('direct motion overview exact observed owner retirement clears unchanged display and physical control ABA stays retired',async()=>{
 const calls=[];let resolve;
 const f=directMountFixture({count:2,configureRoster:directMotionRoster,motionRead:(request,custody)=>{
  calls.push({request,custody});if(calls.length===3)return new Promise(r=>{resolve=()=>r(motionSummary(request,custody));});return Promise.resolve(motionSummary(request,custody));
 }});
 await f.flush();const ui=motionControls(f);ui.show();ui.click();await f.flush();directMountAssert.equal(ui.pairs.hidden,false);
 const first=calls[0].custody,reads=f.publicationReads;first.onRetired();directMountAssert.equal(f.publicationReads,reads);
 directMountAssert.equal(ui.pairs.hidden,true);directMountAssert.equal(ui.coverage.hidden,true);directMountAssert(!first.receiptCurrent());
 ui.click();await f.flush();directMountAssert.equal(ui.pairs.hidden,false);first.onRetired();directMountAssert.equal(ui.pairs.hidden,false);
 ui.click();directMountAssert.equal(calls.length,3);ui.button.remove();ui.box.append(ui.button);
 directMountAssert(!calls[2].custody.isCurrent());resolve();await f.flush();directMountAssert.equal(ui.pairs.hidden,true);directMountAssert.equal(ui.box.hidden,true);
 ui.click();directMountAssert.equal(calls.length,3);f.dispose();
});

directMountTest('direct motion overview names reuse exact normalized shared zone qualification and reserve natural suffix',async()=>{
 const f=directMountFixture({count:3,configureRoster(rows,ids){
  directMotionRoster(rows,ids);rows[0].name='Büro';rows[1].name='Bu\u0308ro';rows[2].name='Büro (binary_sensor.direct_zone_0)';
 },motionRead:(request,custody)=>Promise.resolve(motionSummary(request,custody))});
 await f.flush();const ui=motionControls(f);ui.show();ui.click();await f.flush();
 directMountAssert.equal(ui.pairs.children[0].children[0].textContent,'Büro (binary_sensor.direct_zone_0) #2 ↔ Bu\u0308ro (binary_sensor.direct_zone_1)');
 f.data[0].name='Büro aktuell';f.delivery.onChange();
 directMountAssert.equal(ui.pairs.children[0].children[0].textContent,'Büro aktuell ↔ Bu\u0308ro');directMountAssert.equal(ui.pairs.children[0].children[1].textContent,'2 → / 1 ←');
 f.dispose();
});

function overviewCrossRuleUI(f){
 const box=f.host.querySelectorAll('details').find(node=>node.children[0]?.textContent==='Regelverbindungen · ausgewählte Regel');
 directMountAssert(box);const choice=box.children.find(row=>row.tagName==='select'),button=box.children.find(row=>row.tagName==='button'),
  status=box.children.find(row=>row.getAttribute('role')==='status'),result=box.children.at(-1);
 const pick=()=>{box.open=true;box.ontoggle();choice.value=f.rule;choice.onchange();};
 const submit=(opener=button,trusted=true)=>{
  const event={type:'click',isTrusted:trusted,eventPhase:2,currentTarget:opener,composedPath:()=>[opener,box,box.parentNode]};
  opener.onclick(event);event.eventPhase=0;event.currentTarget=null;
 };
 const trace=()=>result.querySelectorAll('button').find(row=>row.textContent.startsWith('Regelspur vom '));
 return {box,choice,button,status,result,pick,submit,trace};
}
const crossRuleFixture=opts=>directMountFixture({count:2,ruleMode:true,factsEnabled:true,traceEnabled:true,overviewRules:true,enforceCustody:true,...opts});
directMountTest('explicit overview named rule reads only after deliberate trusted click and exact finished trace upgrades one A to B relation',async()=>{
 const f=crossRuleFixture();await f.flush();const ui=overviewCrossRuleUI(f);
 directMountAssert(!ui.box.hidden);directMountAssert.equal(f.calls.facts.length,0);directMountAssert.equal(f.calls.trace.length,0);
 ui.pick();directMountAssert(!ui.button.disabled);ui.submit(ui.button,false);await f.flush();directMountAssert.equal(f.calls.facts.length,0);
 ui.submit();await f.flush();await f.flush();
 directMountAssert.equal(f.calls.facts.length,1);directMountAssert(f.calls.factsCustody[0].atCall&&f.calls.factsCustody[0].pending&&f.calls.factsCustody[0].receipt);
 directMountAssert.equal(f.calls.trace.length,0);directMountAssert.equal(f.calls.drill.length,0);
 const configured=f.known.options.readOverviewRulePair();
 directMountAssert.deepEqual(configured,{from:f.A,to:f.B,rule:f.rule,step:'action/0',kind:'configured'});
 directMountAssert(Object.isFrozen(configured));directMountAssert.equal(f.known.options.readOverviewRulePair(),configured);
 directMountAssert.match(ui.status.textContent,/1 ausgewählte Regel geprüft/);
 directMountAssert(ui.trace());ui.submit(ui.trace(),false);await f.flush();directMountAssert.equal(f.calls.trace.length,0);
 ui.submit(ui.trace());await f.flush();await f.flush();
 const historical=f.known.options.readOverviewRulePair();
 directMountAssert.deepEqual(historical,{...configured,kind:'historical'});directMountAssert(Object.isFrozen(historical));
 directMountAssert.equal(f.calls.trace.length,1);directMountAssert(f.calls.traceCustody[0].atCall&&f.calls.traceCustody[0].pending&&f.calls.traceCustody[0].receipt);
 directMountAssert.equal(f.calls.runs.length,0);directMountAssert.equal(f.calls.effects.length,0);directMountAssert.equal(f.calls.watch,1);
 directMountAssert.equal(f.localTimers.size,1);f.expire();await f.flush();
 directMountAssert.equal(f.known.options.readOverviewRulePair(),configured,'expired history returns only to the same configured relation');
 directMountAssert.equal(f.localTimers.size,0);
 f.setEligibility('deny');f.delivery.onChange();await f.flush();
 directMountAssert.equal(f.known.options.readOverviewRulePair(),null);f.setEligibility('allow');f.delivery.onChange();await f.flush();
 directMountAssert.equal(f.known.options.readOverviewRulePair(),null);directMountAssert.equal(f.calls.facts.length,1);directMountAssert.equal(f.calls.trace.length,1);
 directMountAssert.equal(f.calls.control.length,0);f.dispose();
});
directMountTest('new device configured source does not extend prior overview pair or trace-read eligibility',async()=>{
 const f=crossRuleFixture(),device='light.room_b';
 directMountAssert(f.data[0].members.some(row=>row.id===device));
 f.rawFacts.automationConfig.config.triggers[0].entity_id=device;
 await f.flush();const ui=overviewCrossRuleUI(f);ui.pick();ui.submit();await f.flush();await f.flush();
 directMountAssert.equal(f.calls.facts.length,1);directMountAssert.equal(f.known.options.readOverviewRulePair(),null);
 directMountAssert.equal(ui.trace(),undefined);directMountAssert.equal(f.calls.trace.length,0);directMountAssert.equal(f.calls.runs.length,0);
 directMountAssert.equal(f.calls.effects.length,0);directMountAssert.equal(f.calls.control.length,0);f.dispose();
});
directMountTest('explicit overview named rule denies shared foreign same-zone and partial target rather than inventing an edge',async()=>{
 for(const mode of ['shared-output','shared-rule','same','partial','foreign-facts']){
  const f=crossRuleFixture({overviewMode:mode==='partial'||mode==='foreign-facts'?'cross':mode,complete:mode!=='partial',foreignFacts:mode==='foreign-facts'});
  await f.flush();const ui=overviewCrossRuleUI(f);ui.pick();
  if(!ui.button.disabled)ui.submit();await f.flush();await f.flush();
  directMountAssert.equal(f.known.options.readOverviewRulePair(),null,mode);
  directMountAssert.equal(f.calls.trace.length,0);directMountAssert.equal(f.calls.facts.length,Number(!['partial','shared-rule'].includes(mode)),mode);
  f.dispose();
 }
});
directMountTest('explicit overview named rule accepted graph and held old receipts retire on actual choice mount or route loss',async()=>{
 for(const mode of ['choice','marker-ABA','endpoint-ABA','foreign-option','drill','config','held-facts','held-trace','foreign-trace']){
  const f=crossRuleFixture({holdFacts:mode==='held-facts',holdTrace:mode==='held-trace',foreignTrace:mode==='foreign-trace'});
  await f.flush();const ui=overviewCrossRuleUI(f);ui.pick();ui.submit();await f.flush();await f.flush();
  if(mode==='held-facts'){
    directMountAssert.equal(f.calls.facts.length,1);
    const parent=ui.button.parentNode;f.foreign.append(ui.button);parent.append(ui.button);
    directMountAssert.equal(f.calls.factsCustody[0].value.isCurrent(),false);
    f.resolveFacts();await f.flush();await f.flush();
  }else{
    directMountAssert.equal(f.known.options.readOverviewRulePair()?.kind,'configured',mode);
    if(mode==='held-trace'||mode==='foreign-trace'){
      ui.submit(ui.trace());await f.flush();await f.flush();
      if(mode==='held-trace'){ui.choice.value='';ui.choice.onchange();f.resolveTrace();await f.flush();await f.flush();}
      else{directMountAssert.equal(f.known.options.readOverviewRulePair()?.kind,'configured');f.dispose();continue;}
    }else if(mode==='choice'){ui.choice.value='';ui.choice.onchange();}
    else if(mode==='marker-ABA'){const parent=ui.choice.parentNode;f.foreign.append(ui.choice);parent.append(ui.choice);}
    else if(mode==='endpoint-ABA'){const marker=f.opener(f.A),parent=marker.parentNode;f.foreign.append(marker);parent.append(marker);}
    else if(mode==='foreign-option'){const forged=f.doc.createElement('option');forged.value=f.rule;ui.choice.append(forged);}
    else if(mode==='drill')f.known.options.onDrill(f.A);
    else f.rawFacts.automationConfig.config.actions[0].target.entity_id='light.room_b';
  }
  directMountAssert.equal(f.known.options.readOverviewRulePair(),null,mode);
  ui.choice.value=f.rule;ui.choice.onchange();f.delivery.onChange();await f.flush();await f.flush();
  directMountAssert.equal(f.known.options.readOverviewRulePair(),null,mode+' no rearm');
  directMountAssert.equal(f.calls.facts.length,1);directMountAssert.equal(f.calls.control.length,0);f.dispose();
 }
});

directMountTest('overview rule ephemeral projection count retains exact Lane3 configured historical and endpoint ABA controls',async()=>{
 const f=crossRuleFixture();await f.flush();const ui=overviewCrossRuleUI(f);ui.pick();ui.submit();await f.flush();await f.flush();
 const r=f.known.options.readOverviewRulePair();directMountAssert(r&&r.kind==='configured');
 const a=f.publicationReads;directMountAssert.equal(f.known.options.readOverviewRulePair(),r);const b=f.publicationReads;
 ui.submit(ui.trace());await f.flush();await f.flush();
 const historical=f.known.options.readOverviewRulePair();directMountAssert(historical&&historical.kind==='historical');
 const c=f.publicationReads;directMountAssert.equal(f.known.options.readOverviewRulePair(),historical);const d=f.publicationReads;
 console.log('STAGE-A-LOCAL-PUBLICATIONS='+JSON.stringify({configured:b-a,historical:d-c,facts:f.calls.facts.length,trace:f.calls.trace.length,watch:f.calls.watch}));
 const marker=f.opener(f.B),parent=marker.parentNode;f.foreign.append(marker);parent.append(marker);
 directMountAssert.equal(f.known.options.readOverviewRulePair(),null,'first read must retire endpoint ABA before another watch');
 directMountAssert.equal(f.known.options.readOverviewRulePair(),null);directMountAssert.equal(f.calls.facts.length,1);directMountAssert.equal(f.calls.trace.length,1);directMountAssert.equal(f.localTimers.size,0);f.dispose();
 directMountAssert.equal(b-a,2,'fresh admission before and after each configured read');directMountAssert.equal(d-c,2,'fresh admission before and after each historical read');
});
directMountTest('overview rule ephemeral projection observes post-read same owner State loss and physical ABA, never carries probe into another read',async()=>{
 for(const mode of ['post-state','post-roster','post-state-second','post-roster-second','during-ABA','post-deny','expiry-between-reads']){
  const f=crossRuleFixture();await f.flush();const ui=overviewCrossRuleUI(f);ui.pick();ui.submit();await f.flush();await f.flush();
  const configured=f.known.options.readOverviewRulePair();directMountAssert(configured);
  if(mode==='expiry-between-reads'){
   ui.submit(ui.trace());await f.flush();await f.flush();
   directMountAssert.equal(f.known.options.readOverviewRulePair().kind,'historical');
   f.advanceOverviewClockOnly(15000);
   directMountAssert.equal(f.known.options.readOverviewRulePair(),configured,'historical deadline enforced without a timer callback');
   directMountAssert.equal(f.localTimers.size,0);f.dispose();continue;
  }
  let checks=0;const marker=f.opener(f.B),parent=marker.parentNode;
  f.setEligibilityProbe((request,scope)=>{
   checks++;if(mode==='during-ABA'&&checks===1){f.foreign.append(marker);parent.append(marker);}
   if(mode==='post-state'&&checks===1||mode==='post-state-second'&&checks===2)f.data[0].members.find(row=>row.id===f.rule).state='unknown';
   if(mode==='post-roster'&&checks===1||mode==='post-roster-second'&&checks===2)f.data[1].members=[];
   if(mode==='post-deny'&&checks===2)return false;
   return true;
  });
  directMountAssert.equal(f.known.options.readOverviewRulePair(),null,mode);
  f.setEligibilityProbe(null);
  if(mode.startsWith('post-state'))f.data[0].members.find(row=>row.id===f.rule).state='on';
  directMountAssert.equal(f.known.options.readOverviewRulePair(),null,mode+' no rearm on a new reader');
  directMountAssert.equal(f.calls.facts.length,1);directMountAssert.equal(f.calls.trace.length,0);directMountAssert.equal(f.calls.watch,1);f.dispose();
 }
});

directMountTest('explicit overview current effect requires exact finished historical B target and same-run reported States, withdraws to historical',async()=>{
 for(const mode of ['context','expiry','no-current','owner','note-ABA']){
  const f=crossRuleFixture({currentEffect:true});await f.flush();const ui=overviewCrossRuleUI(f);ui.pick();ui.submit();await f.flush();await f.flush();
  const configured=f.known.options.readOverviewRulePair();directMountAssert.deepEqual(configured,{from:f.A,to:f.B,rule:f.rule,step:'action/1',kind:'configured'});
  if(mode==='no-current')f.effectFixture.change(row=>{row.outputState.context.id='foreign';});
  ui.submit(ui.trace());await f.flush();await f.flush();
  const pair=f.known.options.readOverviewRulePair();
  directMountAssert.equal(pair?.kind,mode==='no-current'?'historical':'current',mode);
  const before=f.publicationReads;directMountAssert.equal(f.known.options.readOverviewRulePair(),pair);directMountAssert.equal(f.publicationReads-before,2,'current effect shares same ephemeral pre/post direct publication bound');
  directMountAssert.equal(f.calls.trace.length,1);directMountAssert.equal(f.calls.facts.length,1);directMountAssert.equal(f.calls.effects.length,0);directMountAssert.equal(f.calls.runs.length,0);
  const note=ui.result.children[0].children.find(node=>node.getAttribute('data-brain-current-stock-overview-effect')!==null);
  if(mode==='no-current'){directMountAssert.equal(note,undefined);f.dispose();continue;}
  directMountAssert(note&&note.isConnected);directMountAssert.match(note.textContent,/Regel beendet.*Keine bestätigte physische Gerätewirkung/);
  directMountAssert.equal(f.localTimers.size,1);
  if(mode==='context')f.effectFixture.change(row=>{row.outputState.context.id='foreign';});
  if(mode==='expiry')f.expire();
  if(mode==='owner')f.setEligibility('deny');
  if(mode==='note-ABA'){const parent=note.parentNode;f.foreign.append(note);parent.append(note);}
  const after=f.known.options.readOverviewRulePair();directMountAssert.equal(after?.kind,mode==='owner'?undefined:'historical',mode);
  await f.flush();await f.flush();
  if(mode!=='owner'){
   directMountAssert(!note.isConnected);directMountAssert.equal(f.known.options.readOverviewRulePair()?.kind,'historical');
   if(mode==='context'){f.effectFixture.change(row=>{row.outputState.context.id='01AXYZ_RUN';});f.delivery.onChange();await f.flush();directMountAssert.equal(f.known.options.readOverviewRulePair()?.kind,'historical');}
  }
  directMountAssert.equal(f.calls.trace.length,1);directMountAssert.equal(f.calls.facts.length,1);directMountAssert.equal(f.calls.watch,1);directMountAssert.equal(f.calls.control.length,0);f.dispose();
 }
});


// Direct stock marker focus reuses the actual existing renderer presentation
// receipt and the real selected-detail adapter. Only scene drawing itself is
// controlled here; actual camera motion/pixels remain browser acceptance.
async function directMarkerPresentationFixture(options={}){
 const f=directMountFixture({count:2,...options});await f.flush();
 const opt=f.known.options;opt.onDrill(f.A);
 const source=moduleSource('brain-v7.js');
 const slice=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);directMountAssert(i>=0&&j>i);return source.slice(i,j);};
 const code=slice('  function originalClickPresentation(','  // An ordinary visible device marker')+
  slice('  const marker=(node,index)=>{','  // A local chooser for actual overlapping HTML click targets');
 const pose={yaw:15,pitch:-8,distance:5.7,panX:.03,panY:-.04},flights=[],draws=[],bookmarks=new Map();
 let hook=null;
 const scene={scope:{spatialOverview:false},camera:{...pose},manualCameraRevision:0,flight:null,
  flyTo(key,options){const flight={key,options,...(options.flightOwner?{presentationOwner:options.flightOwner}:{})};flights.push(flight);this.flight=flight;hook?.();return true;},
  cancelFlight(){this.flight=null;},draw(){draws.push({...this.camera});}};
 const vm=require('node:vm'),ctx={scene,zone:{key:f.A},cameraScope:'zone:'+f.A,cameraBookmarks:bookmarks,view:f.known.view,
  regions:f.known.view,embedded:false,inlineEntityDetailsMode:opt.inlineEntityDetailsMode??null,
  scopedConcrete:new Set([f.light,f.sensor]),scopedCameras:[],fans:[],quickPinned:false,selected:null,selectedDevice:null,
  chosenHitMarker:null,canEntityDetails:opt.canEntityDetails,canOpenOriginalEntity:opt.canOpenOriginalEntity,
  hitAuthorized:()=>opt.selectionScopeCurrent(f.A),hitVisible:node=>node.isConnected&&!node.hidden,
  onEntityDetails:opt.onEntityDetails,onOriginalEntity:opt.onOriginalEntity,
  button(container,label,fn){const n=f.doc.createElement('button');n.textContent=label;n.style={};n.onclick=fn;
   n.classList={contains:cls=>(n.className??'').split(' ').includes(cls)};container.append(n);return n;}};
 vm.createContext(ctx);vm.runInContext(code+';this.marker=marker;this.presentation=originalClickPresentation;',ctx);
 const marker=()=>ctx.marker({key:f.light,label:'Lampe',kind:'output',original:true},0);
 const pin=marker(),click=(p=pin,trusted=true)=>directTrusted(p,p.onclick,trusted);
 const close=()=>directDetail(f).children[0]?.children.find(n=>n.textContent==='Details schließen');
 const move=()=>{scene.camera={yaw:15,pitch:-8,distance:4.15,panX:.1,panY:.1};};
 return {f,opt,ctx,scene,pose,flights,draws,bookmarks,pin,marker,click,close,move,setHook:fn=>{hook=fn;}};
}
directMountTest('direct stock ordinary marker uses the actual existing local camera presentation only after its accepted detail',async()=>{
 const x=await directMarkerPresentationFixture();const {f,opt,pin,scene,pose,flights,draws,bookmarks}=x;
 directMountAssert.equal(opt.inlineEntityDetailsMode,'stock-direct');
 x.click();directMountAssert.equal(flights.length,1);directMountAssert.equal(flights[0].key,f.light);
 directMountAssert.equal(scene.flight,flights[0]);directMountAssert.deepEqual({...bookmarks.get('zone:'+f.A)},pose);
 directMountAssert.equal(f.calls.control.length,1);directMountAssert.equal(f.calls.original.length,0);directMountAssert.equal(f.calls.watch,1);
 const reads=f.publicationReads;for(let i=0;i<5;i++)directMountAssert.equal(flights[0].options.current(),true);
 directMountAssert.equal(f.publicationReads,reads,'no extra full roster projection in the direct detail proof');
 x.move();const close=x.close();
 directTrusted(close,close.onclick);directMountAssert.deepEqual({...scene.camera},pose);directMountAssert.deepEqual(draws,[pose]);
 directMountAssert.equal(bookmarks.size,0);directMountAssert.equal(scene.flight,null);directMountAssert.equal(f.calls.control[0].isCurrent(),false);
 directMountAssert.equal(f.doc.activeElement,pin);directMountAssert.equal(flights[0].options.current(),false);f.dispose();
});
directMountTest('direct stock marker camera does not restore over later manual input or replace the new detail pose',async()=>{
 for(const next of ['manual','replace']){
  const x=await directMarkerPresentationFixture();const {f,pin,scene,flights,draws}=x;
  x.click();directMountAssert.equal(flights.length,1);x.move();const prior={...scene.camera};
  if(next==='manual')scene.manualCameraRevision++;
  else {const second=x.marker();x.click(second);directMountAssert.equal(flights.length,2);}
  if(next==='manual'){const close=x.close();directTrusted(close,close.onclick);directMountAssert.deepEqual({...scene.camera},prior);directMountAssert.equal(draws.length,0);}
  else {directMountAssert.equal(flights[0].options.current(),false);directMountAssert.equal(draws.length,0);directMountAssert.equal(flights[1].options.current(),true);
   scene.camera={...scene.camera,distance:3.8};const close=x.close();directTrusted(close,close.onclick);directMountAssert.deepEqual({...scene.camera},prior);}
  f.dispose();
 }
});
directMountTest('direct stock presentation before or during current owner/marker/slot retirement is deny only and cannot resurrect',async()=>{
 for(const cause of ['partial','untrusted','foreign-receipt','detached-before','moved-ABA','owner','hidden','control','route','reentrant']){
  const x=await directMarkerPresentationFixture({complete:cause!=='partial'});const {f,opt,pin,scene,flights,draws,bookmarks}=x;
  if(cause==='partial'||cause==='untrusted'){x.click(pin,cause!=='untrusted');directMountAssert.equal(flights.length,0);directMountAssert.equal(draws.length,0);f.dispose();continue;}
  if(cause==='foreign-receipt'){const offered=x.ctx.presentation(pin,f.light),other=x.marker();directMountAssert(offered);opt.onEntityDetails(f.light,other,offered);
   directMountAssert.equal(flights.length,0);directMountAssert.equal(offered.current(),false);f.dispose();continue;}
  if(cause==='detached-before'){const offered=x.ctx.presentation(pin,f.light);directMountAssert(offered);pin.remove();opt.onEntityDetails(f.light,pin,offered);
   directMountAssert.equal(flights.length,0);directMountAssert.equal(f.calls.control.length,0);f.dispose();continue;}
  if(cause==='reentrant')x.setHook(()=>{pin.remove();f.known.view.append(pin);});
  x.click();directMountAssert.equal(flights.length,1);x.move();
  if(cause==='moved-ABA'){pin.remove();f.known.view.append(pin);}
  if(cause==='owner')f.retireOwner();
  if(cause==='hidden')f.doc.hidden=true;
  if(cause==='control'){const body=directDetail(f).children[0],slot=body.children.at(-1),control=slot.children[0];f.foreign.append(control);slot.append(control);}
  if(cause==='route')opt.onDrill(f.B);
  directMountAssert.equal(flights[0].options.current(),false,cause);
  await f.flush();directMountAssert.equal(bookmarks.size,0,cause);directMountAssert.equal(draws.length,0,cause);
  directMountAssert.equal(flights[0].options.current(),false,cause);f.dispose();
 }
});
directMountTest('direct stock selected Original pauses the existing marker flight and only explicit detail close restores its pose',async()=>{
 const x=await directMarkerPresentationFixture();const {f,scene,pose,flights,draws}=x;
 x.click();directMountAssert.equal(flights.length,1);x.move();
 const body=directDetail(f).children[0],original=body.children.find(n=>n.textContent==='Original in Home Assistant öffnen');
 directTrusted(original,original.onclick);await f.flush();directMountAssert.equal(f.calls.original.length,1);
 directMountAssert.equal(scene.flight,null);directMountAssert.equal(draws.length,0);
 f.calls.original[0].onSettled();const close=x.close();directTrusted(close,close.onclick);
 directMountAssert.deepEqual({...scene.camera},pose);directMountAssert.deepEqual(draws,[pose]);f.dispose();
});

directMountTest('lane3 finite stock marker presentation cannot cancel a reentrant newer owned flight',async()=>{
 const x=await directMarkerPresentationFixture(),{f,scene,flights,bookmarks}=x;
 const second=x.marker();
 x.setHook(()=>{x.setHook(null);x.click(second);});
 x.click();directMountAssert.equal(flights.length,2);
 const current=flights[1].options.current(),same=scene.flight===flights[1];
 console.log('REENTRANT_NEWER_MARKER_FLIGHT='+JSON.stringify({current,same,bookmark:bookmarks.size}));
 directMountAssert.equal(flights[0].options.current(),false);
 directMountAssert.equal(current,true);directMountAssert.equal(same,true,'old presentation must not cancel newer exact scene flight');
 f.dispose();
});


// Actual existing scene method, inert requestAnimationFrame delivery. This
// is a source custody control, not a measured browser reentrant click.
for(const [surface,file] of [
 ['Native','../../custom_components/pilotsuite_single_action/shared_brain_scene.js'],
 ['App','../pilotsuite/web/app-panel/brain-scene-v5.js'],
 ['Classic','../pilotsuite/web/brain-scene.js']
]){
 const source=fs.readFileSync(path.resolve(__dirname,file),'utf8');
 const cut=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);assert(i>=0&&j>i);return source.slice(i,j);};
 const Scene=new Function(cut('const brainClamp =','const svgObject =')+cut('function brainPerspective(','// The named overview renderer')+
  'return class {'+cut('  cancelFlight(manual=false) {','  rotate(yaw, pitch) {')+'};')();
 const setup=()=>{
  let next=0;const frames=new Map(),cancelled=[],draws=[],win={performance:{now:()=>0},matchMedia:()=>({matches:false}),
   requestAnimationFrame(fn){const id=++next;frames.set(id,fn);return id;},
   cancelAnimationFrame(id){cancelled.push(id);frames.delete(id);}};
  const doc={hidden:false,defaultView:win},scope={spatialOverview:false},button={dataset:{brainKey:'light.fixture'}};
  const stage={ownerDocument:doc,isConnected:true,hidden:false,dataset:{},hasAttribute:key=>key==='data-brain-primary-viewport'};
  const scene=Object.assign(new Scene(),{stage,view:{hidden:false},scope,regions:{contains:n=>n===button},
   lastProjection:{scope,width:320,height:480,focal:320,nodes:[{world:[0,0,0],button}]},
   camera:{yaw:15,pitch:-8,distance:5.7,panX:0,panY:0},
   clearOverviewSurfaceHover(){},draw(){draws.push({...this.camera});}});
  return {scene,frames,cancelled,draws,win,step(f,stamp){const cb=frames.get(f.frame);assert(cb);frames.delete(f.frame);cb(stamp);}};
 };
 test(surface+' exact direct flight start cannot overwrite a newly accepted scene flight during current callback',()=>{
  const x=setup(),old={},next={};let newer;
  const accepted=x.scene.flyTo('light.fixture',{flightOwner:old,current:()=>{
   assert(x.scene.flyTo('light.fixture',{flightOwner:next,current:()=>true}));newer=x.scene.flight;return true;
  }});
  assert.equal(accepted,false);assert.equal(x.scene.flight,newer);assert.equal(newer.presentationOwner,next);
  assert(x.frames.has(newer.frame));assert.equal(x.draws.length,0);
 });
 test(surface+' exact in-flight current callback cannot cancel or draw over newly accepted scene flight (false or true return)',()=>{
  for(const result of [false,true]){
   const x=setup(),old={},next={};let newer,armed=false;
   const current=()=>{if(!armed)return true;armed=false;
    assert(x.scene.flyTo('light.fixture',{flightOwner:next,current:()=>true}));newer=x.scene.flight;return result;};
   assert(x.scene.flyTo('light.fixture',{flightOwner:old,current}));
   const older=x.scene.flight;assert.equal(older.presentationOwner,old);armed=true;
   const before={...x.scene.camera};x.step(older,100);
   assert.equal(x.scene.flight,newer);assert.equal(newer.presentationOwner,next);assert(x.frames.has(newer.frame));
   assert.deepEqual(x.scene.camera,before);assert.equal(x.draws.length,0);
   x.step(newer,420);assert.equal(x.scene.flight,null);assert.equal(x.draws.length,1);
  }
 });
 test(surface+' exact ordinary legacy and current direct flights finish normally; only direct animated flight carries owner',()=>{
  const x=setup(),owner={},opts={current:()=>true};let done=0;
  assert(x.scene.flyTo('light.fixture',{...opts,onComplete:()=>done++}));const legacy=x.scene.flight;
  assert.equal(Object.hasOwn(legacy,'presentationOwner'),false);x.step(legacy,420);assert.equal(done,1);
  assert(x.scene.flyTo('light.fixture',{...opts,flightOwner:owner,onComplete:()=>done++}));const direct=x.scene.flight;
  assert.equal(direct.presentationOwner,owner);x.step(direct,420);assert.equal(done,2);assert.equal(x.scene.flight,null);
  assert.equal(x.draws.length,2);
  x.win.matchMedia=()=>({matches:true});assert(x.scene.flyTo('light.fixture',{...opts,flightOwner:owner,onComplete:()=>done++}));
  assert.equal(x.scene.flight,null);assert.equal(done,3);assert.equal(x.draws.length,3);
 });
}


directMountTest('direct Main Brain certified empty-group selected-volume partition is entity-only, stable and current; every declined direct offer stays explicit neutral',async()=>{
 const actualPlan=require('../pilotsuite/web/native-habitus-layout.js').devicePlan;
 const prepare=(rows,_,kind)=>{
  if(kind==='over')for(let i=0;i<17;i++)rows[0].members.push({id:'sensor.singleton_'+i,name:'Additional',state:'20',unit:'',numeric:'20',brightnessPct:null});
  const ids=rows[0].members.map(row=>row.id);
  if(kind==='foreign-cover'){
   rows[0].members.push({id:'cover.fixture',name:'Cover',state:'closed',unit:'',numeric:null,brightnessPct:null});
   const all=[...ids,'cover.fixture'],device='a'.repeat(32);
   const admitted=actualPlan(all,all.map(entity=>[ids[0],'cover.fixture'].includes(entity)?{entity,device,id:device,name:'Cover group'}:null));
   rows[0].devicePlan=Object.freeze({...admitted,devices:Object.freeze([Object.freeze({...admitted.devices[0],entities:Object.freeze([ids[0],'cover.foreign'])})])});return;
  }
  const admitted=actualPlan(ids,ids.map(()=>null));directMountAssert(admitted);
  rows[0].devicePlan=kind==='invalid'?Object.freeze({...admitted,ungrouped:Object.freeze([...ids,'sensor.foreign'])}):admitted;
 };
 const f=directMountFixture({configureRoster:(rows,ids)=>prepare(rows,ids,'valid')});await f.flush();
 f.known.options.onDrill(f.A);
 const [offer,current]=f.calls.anatomy[0],plan=offer.selectedInteriorPlan;
 directMountAssert(plan&&Object.isFrozen(plan)&&Object.isFrozen(plan.groups)&&Object.isFrozen(plan.members)&&Object.isFrozen(plan.ungrouped));
 directMountAssert.equal(plan.anchor,f.A);directMountAssert.equal(plan.visualId,f.data[0].visual_id);
 directMountAssert.deepEqual(plan.members,[f.light,f.sensor].sort());directMountAssert.deepEqual(plan.ungrouped,plan.members);
 directMountAssert.deepEqual(plan.groups,[]);
 directMountAssert.equal(f.calls.drill[0][6].devices,undefined,'do not invent physical devices or claim group scope');
 directMountAssert.equal(f.calls.control.length,0);directMountAssert.equal(f.calls.original.length,0);directMountAssert.equal(f.calls.watch,1);
 directMountAssert(current());
 f.data[0].members.find(row=>row.id===f.light).state='off';f.data[1].members.find(row=>row.id===f.light).state='off';f.delivery.onChange();
 directMountAssert(current());directMountAssert.equal(f.calls.anatomy.length,1);
 f.known.options.onOverview();directMountAssert.equal(current(),false);f.dispose();
 for(const kind of ['over','invalid','foreign-cover','missing']){
  const x=directMountFixture({configureRoster:kind==='missing'?null:(rows,ids)=>prepare(rows,ids,kind)});await x.flush();x.known.options.onDrill(x.A);
  const own=x.calls.anatomy[0][0];directMountAssert.equal(Object.hasOwn(own,'selectedInteriorPlan'),true,kind);
  directMountAssert.equal(own.selectedInteriorPlan,null,kind);
  directMountAssert.equal(x.calls.control.length,0,kind);x.dispose();
 }
 const partial=directMountFixture({complete:false,configureRoster:(rows,ids)=>prepare(rows,ids,'valid')});await partial.flush();partial.known.options.onDrill(partial.A);
 directMountAssert.equal(partial.calls.anatomy.length,0);partial.dispose();
});

directMountTest('selected numeric sensor level mounts same detached Stock owner below Original, no quick/history read or stale selected control',async()=>{
 const f=directMountFixture({sensorHistory:true});await f.flush();const opt=f.known.options;
 const note=f.host.children[0].children.find(node=>node.textContent.startsWith('Anwesenheit und aktuelle Messwerte aus Home Assistant.'));
 directMountAssert.match(note.textContent,/Sensorverläufe in bestätigten Sensordetails auf Wunsch/);
 opt.onDrill(f.A);f.known.view.dataset.brainLevel='sensor';opt.onLevelChange('sensor');
 const slot=f.doc.createElement('section');f.known.view.append(slot);
 opt.onSensorDetail(f.A,{entity:f.sensor},slot);
 directMountAssert.equal(f.calls.control.length,0,'wait for same physical sensor detail/Original synchronous append');
 const original=f.doc.createElement('button');original.textContent='In Home Assistant öffnen';slot.append(original);
 await f.flush();directMountAssert.equal(f.calls.control.length,1);
 const call=f.calls.control[0],chart=slot.children.at(-1);
 directMountAssert.equal(call.entity,f.sensor);directMountAssert.equal(call.anchor,f.A);directMountAssert.equal(call.preAdoption,true);directMountAssert.equal(call.isCurrent(),true);
 directMountAssert.equal(slot.children[0].textContent,'20.5 °C');directMountAssert.equal(slot.children.at(-2),original);directMountAssert.equal(chart.tagName,'div');
 f.data[0].members[1].state='21';f.delivery.onChange();directMountAssert.equal(slot.children[0].textContent,'21 °C');
 directMountAssert.equal(slot.children.at(-1),chart);directMountAssert.equal(call.isCurrent(),true);
 const quick=f.doc.createElement('section');f.known.view.append(quick);
 opt.onSensorDetail(f.A,{entity:f.sensor},quick,{quick:true});await f.flush();
 directMountAssert.equal(quick.children.length,0);directMountAssert.equal(f.calls.control.length,1);directMountAssert.equal(call.isCurrent(),true);
 opt.onDrill(f.B);directMountAssert.equal(call.isCurrent(),false);directMountAssert.equal(chart.isConnected,false);
 directMountAssert.equal(f.calls.original.length,0);f.dispose();
});
directMountTest('numeric sensor stock history marker does not offer graph on quick, partial, wrong level or foreign anchor',async()=>{
 for(const mode of ['quick','partial','wrong-level','foreign-anchor','foreign-entity']){
  const f=directMountFixture({sensorHistory:true,complete:mode!=='partial'});await f.flush();const opt=f.known.options;
  opt.onDrill(f.A);
  if(mode!=='wrong-level'){f.known.view.dataset.brainLevel='sensor';opt.onLevelChange('sensor');}
  const slot=f.doc.createElement('section');f.known.view.append(slot);
  opt.onSensorDetail(mode==='foreign-anchor'?f.B:f.A,{entity:mode==='foreign-entity'?'sensor.other':f.sensor},slot,{quick:mode==='quick'});
  await f.flush();directMountAssert.equal(f.calls.control.length,0,mode);directMountAssert.equal(f.calls.original.length,0);f.dispose();
 }
});
directMountTest('selected numeric sensor chart observed physical transplant and same-scope return stays retired; fresh deliberate eligible detail can recover',async()=>{
 for(const mode of ['chart','slot','current-value','owner']){
  const f=directMountFixture({sensorHistory:true});await f.flush();const opt=f.known.options;opt.onDrill(f.A);
  f.known.view.dataset.brainLevel='sensor';opt.onLevelChange('sensor');
  const slot=f.doc.createElement('section');f.known.view.append(slot);opt.onSensorDetail(f.A,{entity:f.sensor},slot);await f.flush();
  directMountAssert.equal(f.calls.control.length,1);const call=f.calls.control[0],chart=slot.children.at(-1),value=slot.children[0];
  const moved=mode==='chart'?chart:mode==='slot'?slot:value;
  if(mode==='owner')f.changeOwner();
  else{const parent=moved.parentNode;f.foreign.append(moved);parent.append(moved);}
  directMountAssert.equal(call.isCurrent(),false,mode);await f.flush();
  directMountAssert.equal(chart.isConnected,false,mode);directMountAssert.equal(call.isCurrent(),false,mode);
  if(mode!=='owner'){
   const next=f.doc.createElement('section');f.known.view.append(next);opt.onSensorDetail(f.A,{entity:f.sensor},next);await f.flush();
   directMountAssert.equal(f.calls.control.length,2,mode);directMountAssert.equal(f.calls.control[1].isCurrent(),true,mode);
  }
  f.dispose();
 }
});
directMountTest('selected numeric graph is retired before generic direct inspection can mount its own exact selected control',async()=>{
 const f=directMountFixture({sensorHistory:true});await f.flush();const opt=f.known.options;opt.onDrill(f.A);
 f.known.view.dataset.brainLevel='sensor';opt.onLevelChange('sensor');
 const slot=f.doc.createElement('section');f.known.view.append(slot);opt.onSensorDetail(f.A,{entity:f.sensor},slot);await f.flush();
 directMountAssert.equal(f.calls.control.length,1);const old=f.calls.control[0],chart=slot.children.at(-1);
 opt.onEntityDetails(f.light,f.opener(f.light));directMountAssert.equal(old.isCurrent(),false);
 directMountAssert.equal(chart.isConnected,false);directMountAssert.equal(f.calls.control.length,2);
 directMountAssert.equal(f.calls.control[1].entity,f.light);directMountAssert.equal(f.calls.original.length,0);
 f.data[0].members[1].state='22';f.delivery.onChange();directMountAssert.equal(slot.children[0].textContent,'22 °C');f.dispose();
});

directMountTest('same sensor Original inspection leaves one graph host and live local label, never a duplicate sensor controller',async()=>{
 const f=directMountFixture({sensorHistory:true});await f.flush();const opt=f.known.options;opt.onDrill(f.A);
 f.known.view.dataset.brainLevel='sensor';opt.onLevelChange('sensor');
 const slot=f.doc.createElement('section');f.known.view.append(slot);opt.onSensorDetail(f.A,{entity:f.sensor},slot);await f.flush();
 directMountAssert.equal(f.calls.control.length,1);const call=f.calls.control[0],chart=slot.children.at(-1);
 opt.onEntityDetails(f.sensor,f.opener(f.sensor));directMountAssert.equal(f.calls.control.length,1);directMountAssert.equal(call.isCurrent(),true);
 directMountAssert.equal(chart.isConnected,true);directMountAssert(directDetail(f).children[0].children.some(node=>node.textContent==='Original in Home Assistant öffnen'));
 const close=directDetail(f).children[0].children.find(node=>node.textContent==='Details schließen');directTrusted(close,close.onclick);
 directMountAssert.equal(call.isCurrent(),true);f.data[0].members[1].state='22';f.delivery.onChange();
 directMountAssert.equal(slot.children[0].textContent,'22 °C');directMountAssert.equal(f.calls.original.length,0);f.dispose();
});

// A fresh local static atlas mint belongs only to the same current direct
// selected physical group; the existing renderer's trusted parent owns the
// local gesture. This inert mount stub records the exact existing mint seam.
directMountTest('direct Main Brain device sensor return renews only exact current selected group and fresh visual membership',async()=>{
 const device='d'.repeat(32),configureRoster=(data,{light,sensor})=>{
  data[0].devicePlan=Object.freeze({devices:Object.freeze([Object.freeze({id:device,name:'Group',entities:Object.freeze([light,sensor])})]),ungrouped:Object.freeze([])});
 };
 const f=directMountFixture({configureRoster});await f.flush();f.known.options.onDrill(f.A);
 const old=f.calls.anatomy[0][0],members=Object.freeze([f.light,f.sensor].sort());
 const request=Object.freeze({anchor:f.A,device,entity:f.sensor,unit:'°C',visualId:f.data[0].visual_id,members});
 f.known.view.dataset.brainLevel='device';f.known.options.onLevelChange('device');
 const renew=f.known.options.renewSelectedDeviceAnatomy;
 directMountAssert.equal(typeof renew,'function');let local=true;
 const offered=renew(request,()=>local);
 directMountAssert(offered&&Object.isFrozen(offered)&&offered.current());
 directMountAssert.notEqual(offered.presentation,old);directMountAssert.deepEqual(offered.presentation.selectedInteriorPlan,old.selectedInteriorPlan);
 directMountAssert.deepEqual(f.calls.selectedOffers,[f.A,f.A]);directMountAssert.equal(f.calls.drill.length,1);directMountAssert.equal(f.calls.watch,1);
 directMountAssert.equal(f.calls.control.length,0);directMountAssert.equal(f.calls.original.length,0);directMountAssert.equal(f.localTimers.size,0);
 for(const altered of [
  {...request,anchor:f.B},{...request,device:'a'.repeat(32)},{...request,entity:f.light},
  {...request,unit:'°F'},{...request,visualId:f.data[1].visual_id},{...request,members:Object.freeze([f.sensor])},
  {...request,members:Object.freeze([f.sensor,f.sensor])},{...request,members:[...members]},{...request,extra:true}
 ])directMountAssert.equal(renew(Object.freeze(altered),()=>true),null);
 directMountAssert.equal(renew(request,()=>false),null);
 f.known.view.dataset.brainLevel='sensor';directMountAssert.equal(renew(request,()=>true),null);
 f.known.view.dataset.brainLevel='device';directMountAssert.equal(f.calls.selectedOffers.length,2);
 local=false;directMountAssert.equal(offered.current(),false);local=true;directMountAssert.equal(offered.current(),false);
 const second=renew(request,()=>true);directMountAssert(second&&second.current());
 f.data[0].members[0].state='off';f.data[1].members[0].state='off';f.delivery.onChange();directMountAssert(second.current());
 const sensorRow=f.data[0].members.find(row=>row.id===f.sensor);sensorRow.unit='°F';f.delivery.onChange();
 directMountAssert.equal(second.current(),false);sensorRow.unit='°C';f.delivery.onChange();directMountAssert.equal(second.current(),false);
 const third=renew(request,()=>true);directMountAssert(third&&third.current());
 f.known.options.onDrill(f.B);directMountAssert.equal(third.current(),false);f.dispose();
 const partial=directMountFixture({complete:false,configureRoster});await partial.flush();partial.known.options.onDrill(partial.A);
 const partialOffers=partial.calls.selectedOffers.length;partial.known.view.dataset.brainLevel='device';directMountAssert.equal(partial.known.options.renewSelectedDeviceAnatomy(Object.freeze({...request,anchor:partial.A}),()=>true),null);
 directMountAssert.equal(partial.calls.selectedOffers.length,partialOffers);partial.dispose();
});

// Independent pending renewal delivery ABA: no current() is manually sampled while the official delivery carries the changed unit.
directMountTest('independent pending device atlas delivery retires observed unit ABA without geometry callback',async()=>{
 const device='d'.repeat(32),configureRoster=(data,{light,sensor})=>{
  data[0].devicePlan=Object.freeze({devices:Object.freeze([Object.freeze({id:device,name:'Group',entities:Object.freeze([light,sensor])})]),ungrouped:Object.freeze([])});
 };
 const f=directMountFixture({configureRoster});await f.flush();f.known.options.onDrill(f.A);
 const members=Object.freeze([f.light,f.sensor].sort()),request=Object.freeze({anchor:f.A,device,entity:f.sensor,unit:'°C',visualId:f.data[0].visual_id,members});
 f.known.view.dataset.brainLevel='device';f.known.options.onLevelChange('device');
 const offered=f.known.options.renewSelectedDeviceAnatomy(request,()=>true);
 directMountAssert(offered&&offered.current());
 const sensorRow=f.data[0].members.find(row=>row.id===f.sensor);
 sensorRow.unit='°F';f.delivery.onChange();
 sensorRow.unit='°C';f.delivery.onChange();
 const accepted=offered.current();console.log('PENDING_UNIT_DELIVERY_ABA='+JSON.stringify({accepted,offers:f.calls.selectedOffers.length,watch:f.calls.watch,control:f.calls.control.length,original:f.calls.original.length}));
 f.dispose();directMountAssert.equal(accepted,false,'observed changed unit delivery during pending atlas must retire old offer even before geometry asks current');
});

directMountTest('direct device atlas renewal delivered loss stays sticky, ordinary state and ready-like zone/device keep current, new exact local renewal alone recovers',async()=>{
 const device='d'.repeat(32),configureRoster=(data,{light,sensor})=>{
  data[0].devicePlan=Object.freeze({devices:Object.freeze([Object.freeze({id:device,name:'Group',entities:Object.freeze([light,sensor])})]),ungrouped:Object.freeze([])});
 };
 const f=directMountFixture({configureRoster});await f.flush();const opt=f.known.options;opt.onDrill(f.A);
 const request=Object.freeze({anchor:f.A,device,entity:f.sensor,unit:'°C',visualId:f.data[0].visual_id,members:Object.freeze([f.light,f.sensor].sort())});
 f.known.view.dataset.brainLevel='device';opt.onLevelChange('device');
 const renew=opt.renewSelectedDeviceAnatomy,first=renew(request,()=>true);assert(first&&first.current());
 f.data[0].members[0].state='off';f.data[1].members[0].state='off';const beforeReads=f.publicationReads;
 f.delivery.onChange();const ordinaryReads=f.publicationReads-beforeReads;assert(first.current());
 const row=f.data[0].members.find(member=>member.id===f.sensor),beforeLoss=f.publicationReads;row.unit='°F';f.delivery.onChange();row.unit='°C';f.delivery.onChange();
 console.log('DEVICE_RENEWAL_DELIVERY_LOCAL_READS='+JSON.stringify({ordinary:ordinaryReads,lossRestore:f.publicationReads-beforeLoss}));
 assert.equal(first.current(),false);const second=renew(request,()=>true);assert(second&&second.current());assert.equal(first.current(),false);
 for(const level of ['zone','device']){f.known.view.dataset.brainLevel=level;opt.onLevelChange(level);assert(second.current());}
 f.known.view.dataset.brainLevel='sensor';opt.onLevelChange('sensor');assert.equal(second.current(),false);
 f.known.view.dataset.brainLevel='device';opt.onLevelChange('device');assert.equal(second.current(),false);
 let armed=false,newer=null;
 const older=renew(request,()=>{if(armed){armed=false;newer=renew(request,()=>true);}return true;});
 assert(older&&older.current());armed=true;assert.equal(older.current(),false);assert(newer&&newer.current());
 assert.equal(f.calls.watch,1);assert.equal(f.calls.control.length,0);assert.equal(f.calls.original.length,0);assert.equal(f.localTimers.size,0);
 opt.onOverview();assert.equal(newer.current(),false);f.dispose();
});

directMountTest('direct stock cover keeps both exact physical groups and actual selected Original-only detail, no native revision or control',async()=>{
 const cover='cover.direct_shutter',outlet='switch.direct_outlet',a='a'.repeat(32),b='b'.repeat(32);
 const prepare=(data,{light,sensor})=>{
  data[0].members.push({id:cover,name:'Rollladen',state:'closed',unit:'',numeric:null,brightnessPct:null},
    {id:outlet,name:'Steckdose',state:'off',unit:'',numeric:null,brightnessPct:null});
  const devices=[{id:a,name:'Rollladen-Gerät',entities:[cover,sensor]},{id:b,name:'Licht-Gerät',entities:[light,outlet]}];
  data[0].devicePlan=Object.freeze({devices:Object.freeze(devices.map(row=>Object.freeze({...row,entities:Object.freeze(row.entities)}))),ungrouped:Object.freeze([])});
 };
 const f=directMountFixture({configureRoster:prepare});await f.flush();const opt=f.known.options;opt.onDrill(f.A);
 const scope=f.calls.drill[0][6],plan=f.calls.anatomy[0][0].selectedInteriorPlan;
 directMountAssert.deepEqual(scope.devices,[{id:a,name:'Rollladen-Gerät',entities:[cover,f.sensor]},{id:b,name:'Licht-Gerät',entities:[f.light,outlet]}]);
 directMountAssert.deepEqual(plan.groups,[{id:a,entities:[cover,f.sensor].sort()},{id:b,entities:[f.light,outlet].sort()}]);
 directMountAssert.deepEqual(plan.ungrouped,[]);directMountAssert.equal(Object.hasOwn(scope,'covers'),false,'never invent typed native cover proof');
 directMountAssert.equal(opt.canEntityDetails(cover),true);directMountAssert.equal(opt.canOpenOriginalEntity(cover),false);
 directMountAssert.equal(f.calls.control.length,0);directMountAssert.equal(f.calls.original.length,0);
 opt.onEntityDetails('cover.foreign',f.opener('cover.foreign'));directMountAssert.equal(f.calls.original.length,0);
 const opener=f.opener(cover);opt.onEntityDetails(cover,opener);
 const detail=f.host.children[0].children.at(-1),body=detail.children[0],original=body.children.find(node=>node.textContent==='Original in Home Assistant öffnen');
 directMountAssert(original);directMountAssert.equal(f.calls.control.length,0,'cover has no direct shortcut mount');
 original.onclick({isTrusted:false,eventPhase:2,composedPath:()=>[original,body,detail]});
 directMountAssert.equal(f.calls.original.length,0);
 original.onclick({isTrusted:true,eventPhase:2,composedPath:()=>[original,body,detail]});
 directMountAssert.equal(f.calls.original.length,1);const owned=f.calls.original[0];directMountAssert.equal(owned.anchor,f.A);directMountAssert.equal(owned.entity,cover);directMountAssert(owned.isCurrent());
 opt.onDrill(f.B);directMountAssert.equal(owned.isCurrent(),false);
 original.onclick({isTrusted:true,eventPhase:2,composedPath:()=>[original,body,detail]});
 directMountAssert.equal(f.calls.original.length,1);directMountAssert.equal(f.calls.control.length,0);directMountAssert.equal(f.calls.watch,1);f.dispose();
 const partial=directMountFixture({complete:false,configureRoster:prepare});await partial.flush();partial.known.options.onDrill(partial.A);
 partial.known.options.onEntityDetails(cover,partial.opener(cover));
 const pc=partial.host.children[0].children.at(-1).children[0];
 directMountAssert(!pc.children.some(node=>node.textContent==='Original in Home Assistant öffnen'));directMountAssert.equal(partial.calls.control.length,0);partial.dispose();
});

// Execute the exact selected device projection, actual current-node Original
// predicate and originalButton factory in both packaged mirrors. No native
// revision, HA service or real Original dialog is supplied by this fixture.
for(const [surface,file] of [
 ['Native','../../custom_components/pilotsuite_single_action/native_brain.js'],
 ['App','../pilotsuite/web/app-panel/brain-v7.js']
]){
 const source=fs.readFileSync(path.resolve(__dirname,file),'utf8');
 const cut=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);assert(i>=0&&j>i,a);return source.slice(i,j);};
 test(surface+' direct stock cover normalization and map/list Original preserve exact membership and legacy typed coverage',()=>{
  const helper=cut('function psStockCoverMembers(','// Same German normalization as the workspace and the existing zone index.');
  const normal=cut('      const stockCovers=psStockCoverMembers(','      if(deviceScope?.legacyMemberCards');
  const render=new Function('members','deviceScope','scopedCovers','embedded','inlineEntityDetailsMode',helper+'let scopedDevices=[];'+normal+'return scopedDevices;');
  const cover='cover.fixture',foreign='cover.foreign',sensor='sensor.fixture',light='light.fixture',outlet='switch.fixture',
    a='a'.repeat(32),b='b'.repeat(32),scope={devices:[{id:a,name:'Cover device',entities:[cover,sensor]},{id:b,name:'Other',entities:[light,outlet]}]};
  const members=[{entity:cover},{entity:sensor},{entity:light},{entity:outlet}];
  const direct=render(members,scope,[],false,'stock-direct');assert.deepEqual(direct.map(row=>row.entities),[[cover,sensor],[light,outlet]]);
  assert.deepEqual(render(members,scope,[],false,null).map(row=>row.entities),[[sensor],[light,outlet]]);
  assert.deepEqual(render(members,scope,[],true,'stock-direct').map(row=>row.entities),[[sensor],[light,outlet]]);
  assert.deepEqual(render(members,scope,[],true,'stock-direct-mini').map(row=>row.entities),[[cover,sensor],[light,outlet]]);
  assert.deepEqual(render(members,scope,[{entity:cover}],false,null).map(row=>row.entities),[[cover,sensor],[light,outlet]]);
  for(const rows of [members.filter(row=>row.entity!==cover),[...members,{entity:cover}], [...members.filter(row=>row.entity!==cover),Object.create({entity:cover})],
   [...members.filter(row=>row.entity!==cover),{get entity(){assert.fail('never invoke cover accessor');}}]])
   assert.deepEqual(render(rows,scope,[],false,'stock-direct').map(row=>row.entities),[[sensor],[light,outlet]]);
  const predicate=cut('      const original=!!onOriginalEntity&&scopedConcrete.has(node.key)&&','      return {...node,original,');
  const eligible=new Function('node','onOriginalEntity','scopedConcrete','helper','embedded','selected','selectedDevice','ownedIds','canEntityDetails','canOpenOriginalEntity','cameraAdapter','scopedCameras','inlineEntityDetailsMode',helper+predicate+'return original;');
  const offer=({id=cover,mode='stock-direct',embedded=false,local=true,native=false,owned=true,concrete=true}={})=>
   eligible({key:id,kind:'output'},()=>{},new Set(concrete?[id]:[]),false,embedded,null,{},new Set(owned?[id]:[]),()=>local,()=>native,null,[],mode);
  assert.equal(offer(),true);assert.equal(offer({mode:null}),false);assert.equal(offer({embedded:true}),false);assert.equal(offer({embedded:true,mode:'stock-direct-mini'}),false);
  assert.equal(offer({local:false}),false);assert.equal(offer({owned:false}),false);assert.equal(offer({concrete:false}),false);
  assert.equal(offer({mode:null,native:true}),true);
  const list=cut("          if(entity.startsWith('cover.')){","          }else if(onOriginalEntity)")+ "          }";
  const originalButtonSource=cut('  function originalButton(','  // Only an existing local history launch');
  const events=[];
  const button=(container,label,action)=>{const btn={label,disabled:false,setAttribute(){},click:action};container.children.push(btn);return btn;};
  const item=()=>({children:[],textContent:'',append(...nodes){this.children.push(...nodes);}});
  const model=new Function('entity','label','item','scopedCovers','embedded','inlineEntityDetailsMode','scopedConcrete','canEntityDetails','canOpenOriginalEntity','onEntityDetails','onOriginalEntity','cameraAdapter','scopedCameras','cameraOriginalNotice','stockOriginalOnly','memberName','button','elem','deviceStateRows',helper+originalButtonSource+list+'return item;');
  const show=({mode='stock-direct',local=true,native=false,typed=false,embedded=false}={})=>model(cover,'Rollladen',item(),typed?[{entity:cover}]:[],embedded,mode,new Set([cover]),()=>local,()=>native,(id,opener)=>events.push({id,opener}),(id)=>events.push({native:id}),null,[],false,false,()=> 'Rollladen',button,()=>({}),new Map());
  const local=show();assert.equal(local.children.length,1);assert.equal(local.children[0].label,'Details in PilotSuite: Rollladen');
  assert.equal(events.length,0);local.children[0].click();assert.equal(events[0].id,cover);assert.equal(events[0].opener,local.children[0]);
  const mini=show({mode:'stock-direct-mini',embedded:true,local:true,native:true});assert.equal(mini.textContent,'Rollladen');assert.equal(mini.children.length,0);
  assert.equal(show({local:false}).children.length,0);assert.equal(show({mode:null}).children.length,1);
  assert.equal(show({mode:null,typed:true,native:true}).children.length,3,'legacy typed state plus its existing two Original actions');
 });
}

function variableAtlasSource(){
 const raw=moduleSource('brain-anatomy-renderer-v1.js'),start=raw.indexOf('const VOLUME_ASSET_REVISION='),end=raw.indexOf('// Pure bounded allocation',start);
 assert(start>=0&&end>start,'exact packaged R48 load and paint source');
 let body=raw.slice(start,end).replaceAll('export function','function').replaceAll('export async function','async function');
 assert.equal(body.split('import.meta.url').length,2);body=body.replace('import.meta.url',"'https://fixture.invalid/app-panel/renderer.js'");
 const requests=[];let corrupt=null,afterRead=null;
 const asset=name=>fs.readFileSync(path.join(panel,name));
 const fetch=async(url,options)=>{
  assert.equal(url.origin,'https://fixture.invalid');assert.equal(options.credentials,'same-origin');assert.equal(options.redirect,'error');
  const name=url.pathname.split('/').pop();assert.match(name,/^brain-volume-r48-v1-(?:overview|slot-(?:[0-9]|1[0-2]))\.(?:vertices\.bin|indices\.bin|ranges\.json)$/);
  requests.push(name);const raw=asset(name),data=Buffer.from(raw);
  if(name===corrupt)data[0]^=1;afterRead?.(name);
  return new Response(data);
 };
 const allocated=raw.slice(raw.indexOf('export function allocateSelectedGroupPoints('),raw.indexOf('// Renderer-local read lease')).replace('export function','function');
 const selection=raw.slice(raw.indexOf('  const offeredInterior='),raw.indexOf('  let interiorRead=null;'));
 const api=new Function('fetch',body+allocated+'\nconst selectedPlacement=(presentation,atlas,selected)=>{'+selection+
  'return {interiorRequested,interiorAllocation};};\nreturn {selectedPlacement,issueVerifiedVolumeAtlasRoster,bindVolumeAtlasSelection,volumeAtlasAdmission,loadVolumeAtlasGeometry,atlasPaintRanges'+
  (body.includes('function issueVerifiedVolumeAtlasPartition(')?',issueVerifiedVolumeAtlasPartition,atlasOverviewSlot':'')+'};')(fetch);
 return {api,asset,requests,corrupt:name=>{corrupt=name;},afterRead:fn=>{afterRead=fn;}};
}
// Exact integer determinant over the original Float32 coordinates, with
// a common denominator 2^149 per coordinate. No approximate epsilon.
function exactAtlasMesh(vertices,indices,closed=true){
 const words=new Uint32Array(vertices.buffer,vertices.byteOffset,vertices.length),points=[],xyz=[];
 for(let i=0;i<vertices.length;i+=6){
  const toInt=word=>{const exp=(word>>>23)&255,mant=word&0x7fffff;
    return BigInt((word>>>31?-1:1)*(exp?0x800000|mant:mant))<<BigInt(exp?exp-1:0);};
  points.push([0,1,2].map(k=>toInt(words[i+k])));xyz.push([0,1,2].map(k=>vertices[i+k]).join(':'));
 }
 let sum=0n;const edges=new Map();
 for(let i=0;i<indices.length;i+=3){
  const [a,b,c]=indices.subarray(i,i+3),[x,y,z]=points[a],[u,v,w]=points[b],[p,q,r]=points[c];
  sum+=x*(v*r-w*q)+y*(w*p-u*r)+z*(u*q-v*p);
  if(closed)for(const [a0,b0] of [[a,b],[b,c],[c,a]]){
   const l=xyz[a0],r=xyz[b0],key=l<r?l+'|'+r:r+'|'+l;
   assert.notEqual(l,r);const state=edges.get(key)??[0,0];state[0]++;state[1]+=l<r?1:-1;edges.set(key,state);
  }
 }
 if(closed)assert([...edges.values()].every(([count,balance])=>count===2&&balance===0),'closed and opposite edge orientation');
 assert(sum>0n);return sum;
}
const variableMeshProofs=[
 [1,[[8191,34151,204930]]],
 [2,[[4733,30121,168408],[3458,25867,142872]]],
 [3,[]], [4,[[4625,20224,111066]]], [5,[[108,21013,114156]]], [6,[[3200,15903,86832]]],
 [7,[[12,13996,74802]]], [8,[[96,13723,72414]]], [9,[[4608,11675,63330]]],
 [10,[[258,12170,67326]]], [11,[[3072,11360,61704]]], [12,[[17,11953,64974]]]
];
for(const [count,targets] of variableMeshProofs)test('direct R48 certified variable '+count+' zone roster, exact current geometry/paint/closed additive volume',async()=>{
 const v=variableAtlasSource(),f=await atlasFixture({rendererOverride:v.api}),zones=Object.freeze(f.zones.slice(0,count)),
  pub=f.publication(zones),c=f.api(pub,f.local),full=await prepare(c);
 assert.equal(full.presenceSlots?.length,count);assert.equal(new Set(full.presenceSlots.map(row=>row[1])).size,count);
 const admit=v.api.volumeAtlasAdmission(full);assert.equal(admit.view,'overview');assert.equal(admit.activeMask,8191);
 assert.equal(admit.partition.length,count);let mask=0;for(const group of admit.partition){assert((group&mask)===0);mask|=group;}assert.equal(mask,8191);
 const reordered=Object.freeze([...zones].reverse().map(row=>Object.freeze({...row,name:'Umbenannt '+row.id})));
 const again=f.api(f.publication(reordered),f.local),full2=await prepare(again);
 assert.deepEqual(new Map(full2.presenceSlots),new Map(full.presenceSlots));assert.deepEqual(v.api.volumeAtlasAdmission(full2).partition,admit.partition);
 assert.equal(c.selectedAnatomy(f.publication(Object.freeze(zones.slice(0,-1))),zones[0].id,()=>true),null);
 const overview=await v.api.loadVolumeAtlasGeometry(full);assert.deepEqual(overview.limits,{vertices:34151,indices:204930});
 assert.deepEqual(v.requests.map(name=>name.split('.').at(0)),Array(3).fill('brain-volume-r48-v1-overview'));
 const paint=v.api.atlasPaintRanges(overview,segments.map(row=>({slot:row.id,color:row.color,rgb:[]})));
 assert.equal(paint.length,13);assert.equal(paint.reduce((n,row)=>n+row.count,0),204930);
 assert.equal(new Set(paint.map(row=>row.slot)).size,count);
 for(const [atom,row] of paint.entries()){
  assert(admit.partition[row.slot]&(1<<atom));assert.equal(row.color,segments[row.slot].color);
  assert.equal(v.api.atlasOverviewSlot(overview,atom),row.slot);
 }
 const atomVolume=atom=>{
  const b='brain-volume-r48-v1-slot-'+atom,bytes=(suffix,Ctor)=>new Ctor(Uint8Array.from(v.asset(b+suffix)).buffer);
  return exactAtlasMesh(bytes('.vertices.bin',Float32Array),bytes('.indices.bin',Uint16Array),false);
 };
 for(const [mask,n,m] of targets){
  const slot=admit.partition.indexOf(mask),anchor=full.presenceSlots.find(row=>row[1]===slot)[0],child=c.selectedAnatomy(f.publication(reordered),anchor,()=>true);
  assert(child&&exactSelectedMatches()(full,child,anchor));assert.equal(v.api.volumeAtlasAdmission(child).mask,mask);
  const before=v.requests.length,mesh=await v.api.loadVolumeAtlasGeometry(child);
  assert.deepEqual(mesh.limits,{vertices:n,indices:m});assert.equal(mesh.vertices.length,n*6);assert.equal(mesh.indices.length,m);
  const atoms=Array.from({length:13},(_,i)=>i).filter(i=>mask&(1<<i));
  assert.equal(exactAtlasMesh(mesh.vertices,mesh.indices),atoms.reduce((sum,i)=>sum+atomVolume(i),0n));
  const names=v.requests.slice(before);
  assert.deepEqual(names,mask===8191?['vertices.bin','indices.bin','ranges.json'].map(s=>'brain-volume-r48-v1-overview.'+s):
   atoms.flatMap(i=>['vertices.bin','indices.bin','ranges.json'].map(s=>'brain-volume-r48-v1-slot-'+i+'.'+s)));
  const selected=v.api.atlasPaintRanges(mesh,segments.map(row=>({slot:row.id,color:row.color,rgb:[]})));
  assert.equal(selected.length,1);assert.equal(selected[0].slot,slot);assert.equal(selected[0].count,m);
  assert(selected[0].extent.every(n=>n>0&&n<=4));assert.equal(mesh.atom,null);
  // One normalization of the whole closed union; reset lens fits the
  // same mesh at narrow portrait widths and desktop. No old atom frame.
  const scale=Math.min(1.6,1.8/Math.max(...selected[0].extent)),center=selected[0].center;
  for(let i=0;i<mesh.vertices.length;i+=6)for(let k=0;k<3;k++)assert(Math.abs((mesh.vertices[i+k]-center[k])*scale)<=.90000001);
  const positionPlan=Object.freeze({anchor,visualId:child.selectedVisualId,members:Object.freeze(['light.fixture']),
   groups:Object.freeze([]),ungrouped:Object.freeze(['light.fixture'])});
  assert.deepEqual(v.api.selectedPlacement({...child,selectedInteriorPlan:positionPlan},mesh,selected[0]),{interiorRequested:true,interiorAllocation:null});
  assert.deepEqual(v.api.selectedPlacement(child,mesh,selected[0]),{interiorRequested:true,interiorAllocation:null});
  c.clearSelection();assert.equal(mesh.current(),false);
 }
 if(count===12){
  const slot=admit.partition.findIndex(mask=>mask===1<<12),anchor=full.presenceSlots.find(row=>row[1]===slot)[0],child=c.selectedAnatomy(pub,anchor,()=>true);
  assert.equal(v.api.volumeAtlasAdmission(child).view,'slot-12');const before=v.requests.length,mesh=await v.api.loadVolumeAtlasGeometry(child);
  assert.equal(mesh.atom,12);assert.equal(mesh.slot,slot);assert.deepEqual(mesh.limits,{vertices:8292,indices:45006});
  assert.equal(v.requests.length-before,3,'singleton alias still uses exactly its existing atom');
  const paint=v.api.atlasPaintRanges(mesh,segments.map(row=>({slot:row.id,color:row.color,rgb:[]})))[0],
   plan=Object.freeze({anchor,visualId:child.selectedVisualId,members:Object.freeze(['light.fixture']),groups:Object.freeze([]),ungrouped:Object.freeze(['light.fixture'])});
  const placement=v.api.selectedPlacement({...child,selectedInteriorPlan:plan},mesh,paint);
  assert(placement.interiorRequested&&placement.interiorAllocation,'exact alias uses the actual atom certificate, not display slot');
  assert.deepEqual(placement.interiorAllocation.positions,[['light.fixture',[-.6,.6,-.3]]]);
 }
 f.setOwner(false);assert.equal(overview.current(),false);assert.equal(again.current(),false);f.setOwner(true);assert.equal(overview.current(),false);assert.equal(again.current(),false);
});
test('direct variable partition is complete browser-session only; exact13 issuer remains strict and corrupt/late atom cannot paint',async()=>{
 const v=variableAtlasSource(),f=await atlasFixture({rendererOverride:v.api}),zones=Object.freeze(f.zones.slice(0,2)),
  pub=f.publication(zones),c=f.api(pub,f.local),full=await prepare(c);
 assert(full.volumeAtlasToken,'complete two zones');const opts={...full,completeRoster:true,isCurrent:()=>true};
 assert.equal(v.api.issueVerifiedVolumeAtlasRoster(opts),null,'legacy/native issuer must not broaden');
 for(const bad of [{...opts,source:'browser',revision:null},{...opts,source:'shared',revision:'a'.repeat(64)},{...opts,completeRoster:false},
  {...opts,record:{...opts.record,assignments:[[opts.visualIds[0],1],[opts.visualIds[1],0]]},presenceSlots:opts.presenceSlots.map(([anchor,slot])=>[anchor,1-slot])}])
  assert.equal(v.api.issueVerifiedVolumeAtlasPartition(bad),null);
 const chosen=c.selectedAnatomy(pub,zones[0].id,()=>true);assert(chosen);
 v.corrupt('brain-volume-r48-v1-slot-0.vertices.bin');await assert.rejects(v.api.loadVolumeAtlasGeometry(chosen),/atlas integrity/);
 v.corrupt(null);const before=v.requests.length;v.afterRead(name=>{if(name==='brain-volume-r48-v1-slot-0.vertices.bin')f.setOwner(false);});
 await assert.rejects(v.api.loadVolumeAtlasGeometry(chosen),/atlas admission/);
 assert.equal(v.requests.length-before,3,'no later atom requested on owner loss');
 f.setOwner(true);assert.throws(()=>v.api.volumeAtlasAdmission(chosen),/atlas admission/);
});
test('direct variable source keeps 13 exact current one-view geometry fast path',async()=>{
 const v=variableAtlasSource(),f=await atlasFixture({rendererOverride:v.api}),c=f.api(f.publication(),f.local),full=await prepare(c),admit=v.api.volumeAtlasAdmission(full);
 assert.equal(Object.hasOwn(admit,'partition'),false);assert.equal(admit.view,'overview');
 const mesh=await v.api.loadVolumeAtlasGeometry(full);assert.deepEqual(mesh.limits,{vertices:34151,indices:204930});
 const child=c.selectedAnatomy(f.publication(),f.zones[4].id,()=>true),selected=await v.api.loadVolumeAtlasGeometry(child);
 assert.equal(selected.view,'slot-4');assert.deepEqual(selected.limits,{vertices:7962,indices:42480});
 assert.equal(v.requests.length,6);assert(v.requests.slice(3).every(n=>n.startsWith('brain-volume-r48-v1-slot-4.')));
});

for(const count of [1,2,12])directMountTest('complete '+count+' direct Brain roster uses the existing renderer and selected geometry seam',async()=>{
 const f=directMountFixture({count});await f.flush();
 directMountAssert.equal(f.calls.mount,1);directMountAssert.equal(f.calls.watch,1);
 directMountAssert.equal(f.known.rows.length,count);directMountAssert.equal(f.known.options.defaultAnatomy,true);
 f.known.options.onDrill(f.A);
 directMountAssert.equal(f.calls.anatomy.length,1);directMountAssert.equal(f.calls.anatomy[0][0].testOnlyToken,f.A);
 directMountAssert.equal(f.calls.anatomy[0][1](),true);f.known.options.onOverview();
 directMountAssert.equal(f.calls.anatomy[0][1](),false);f.dispose();
});

function miniButton(f,text){
  return f.host.querySelectorAll('button').find(button=>button.textContent===text);
}
function miniClick(button,trusted=true){
  return button.onclick({type:'click',isTrusted:trusted,currentTarget:button,eventPhase:2,composedPath:()=>[button,button.parentNode]});
}
for(const count of [1,2,13]) directMountTest('direct Mini selected-only same projection '+count+' zones, no own wire or State watch',async()=>{
  const f=directMountFixture({miniMode:true,count});await f.flush();
  assert.equal(f.calls.mount,1);assert.equal(f.calls.watch,0);assert.equal(f.publicationReads,0);
  assert.deepEqual(f.known.rows,[{anchor:f.A,name:f.data[0].name}]);
  assert.equal(f.known.options.embedded,true);assert.equal(f.known.options.defaultAnatomy,false);assert.equal(f.known.options.observePaths,false);
  const a=f.calls.drill[0];assert.deepEqual(a.slice(0,5),[f.A,[],[{entity:f.sensor,name:'Temperatur',unit:'°C'}],false,false]);
  assert.deepEqual(a[5],[{entity:f.light,name:'Lampe'},{entity:f.sensor,name:'Temperatur'}]);
  assert.equal(f.calls.prepare,1);assert.equal(f.calls.mini.length,1);assert.equal(f.calls.mini[0][0].testOnlyToken,f.A);
  assert.equal(f.calls.mini[0][1](),true);assert.equal(f.known.options.selectionScopeCurrent(f.B),false);
  assert.equal(f.known.options.canEntityDetails(f.light),false);assert.equal(f.known.options.canOpenOriginalEntity(f.light),false);
  assert.equal(f.known.options.onEntityDetails,undefined);
  f.data[0].presence='off';f.data[0].name='Neue Zone';f.data[0].members[0].state='off';if(count>1)f.data[1].members[0].state='off';
  assert(f.delivery.onChange());assert.deepEqual(Object.keys(f.calls.updates.at(-1)),[f.A,f.light,f.sensor]);
  assert.equal(f.calls.updates.at(-1)[f.A].state,'off');assert.equal(f.calls.updates.at(-1)[f.light].state,'off');
  assert.equal(f.known.options.memberName(f.A),'Neue Zone');assert.deepEqual([f.calls.mount,f.calls.drill.length,f.calls.prepare,f.calls.mini.length],[1,1,1,1]);
  assert.deepEqual([f.calls.original.length,f.calls.control.length,f.calls.watch,f.publicationReads],[0,0,0,0]);f.dispose();f.dispose();
  assert.equal(f.calls.dispose,1);assert.equal(f.calls.mini[0][1](),false);
});
function miniCardRenderer(){
 const raw=moduleSource('brain-v7.js'),part=(a,b)=>{const i=raw.indexOf(a),j=raw.indexOf(b,i);assert(i>=0&&j>i,a);return raw.slice(i,j);};
 return new Function('view','sensors','zone','opts','member',[
  'const {embedded,inlineEntityDetailsMode,onSensorDetail,onOriginalEntity,onSelect,selectionScopeCurrent,canFocusMiniCamera,prepareSensorHistory}=opts;',
  'const nativeQuickPeek=false,manual=null,selected=null,selectedDevice=null,d=view.ownerDocument,stage=d.createElement("div"),regions=d.createElement("div"),index=d.createElement("details"),list=d.createElement("ul");let chosenHitMarker=null;',
  'const elem=(tag,css,label)=>{const el=view.ownerDocument.createElement(tag);el.style={};el.classList={add(){}};el.textContent=label;return el;};',
  'const showSensor=()=>{throw Error("Mini has no history handler");};stage.append(regions);index.append(list);view.append(stage,index);',
  'let currentNodes,links,configurationLinks,traceTargets,timerKeys;',
  part('  const button=(container,label,action)=>','  const zoneColors='),
  part('  const marker=(node,index)=>','  // A local chooser'),
  'const row=member??sensors[0],built={nodes:[{key:row.entity,label:row.name,kind:member?"output":"input"}]};',
  'const scopedConcrete=new Set([row.entity]),whole=false,denseBuilt=null,scopedCameras=[],scopedPlayers=[],fans=[],rawEntityLabels=null,lightRows=new Map();',
  part('    links=built.links;configurationLinks=built.configurationLinks;','    const deviceOriginal='),
  // Preserve the actual list loop scope, in particular the details parent.
  part('    if(currentNodes.length){','    if(selectedDevice)mountLargeDeviceInventory'),
  part('function brainLightReport(','// Associations are configured only;'),
  'const update=state=>{const states={[row.entity]:{state}},setHidden=(n,v)=>n.hidden=v,setData=()=>{},outletGlyph=()=>"switch";',
  part('    for(const [key,{pin,badge,value,label,dimmable}] of lightRows){','    for(const [key,value] of deviceStateRows){'),
  '};const pin=regions.firstElementChild,li=list.firstElementChild;',
  'return {pin,li,regions,list,entry:li.querySelectorAll("button")[0]??null,update,redraw(){currentNodes=[];},choosePin(){chosenHitMarker=pin;try{pin.onclick({type:"click",isTrusted:false,currentTarget:pin});}finally{chosenHitMarker=null;}}};'
 ].join('\n'));
}
directMountTest('direct Mini sensor list and pin select the current zone card only, no history launch or passive reads',async()=>{
 const render=miniCardRenderer();
 for(const miniFocus of [true,false]){
  const f=directMountFixture({miniMode:true,miniFocus});await f.flush();
  const {entry,pin,li,redraw}=render(f.known.view,f.calls.drill[0][2],{key:f.A},f.known.options);
  if(miniFocus){
   f.known.options.onSelect(f.B,f.sensor);f.known.options.onSelect(f.A,f.light);
   miniClick(entry);miniClick(pin);assert.deepEqual(f.calls.focusDevices,[[f.A,f.sensor],[f.A,f.sensor]]);
   assert.equal(entry.dataset.brainSensorHistoryLaunch,undefined);assert.match(entry.textContent,/Sensorkarte öffnen/);
   assert.match(pin.getAttribute('aria-label'),/Sensorkarte öffnen/);
   miniClick(entry,false);pin.remove();miniClick(pin);redraw();miniClick(entry);
   const displaced=render(f.known.view,f.calls.drill[0][2],{key:f.A},f.known.options);
   const elsewhere=f.doc.createElement('section');f.known.view.append(elsewhere);
   elsewhere.append(displaced.entry);elsewhere.append(displaced.pin);
   assert(displaced.entry.isConnected&&displaced.pin.isConnected&&f.known.view.contains(displaced.entry)&&f.known.view.contains(displaced.pin));
   miniClick(displaced.entry);miniClick(displaced.pin);assert.equal(f.calls.focusDevices.length,2,'foreign physical sensor controls');
   displaced.li.append(displaced.entry);displaced.regions.append(displaced.pin);
   miniClick(displaced.entry);miniClick(displaced.pin);assert.equal(f.calls.focusDevices.length,2,'observed displaced openers stay retired');
   // The original trusted hit's selected marker replay remains the same
   // exact local navigation. Re-rendered ordinary pin/list remain available.
   const fresh=render(f.known.view,f.calls.drill[0][2],{key:f.A},f.known.options);
   miniClick(fresh.entry);fresh.choosePin();assert.equal(f.calls.focusDevices.length,4);
   f.inactive();miniClick(fresh.entry);fresh.choosePin();assert.equal(f.calls.focusDevices.length,4);
  }else{
   assert.equal(entry,null);assert.match(li.textContent,/Temperatur/);assert.equal(pin.getAttribute('aria-hidden'),'true');
  }
  assert.deepEqual([f.calls.openFull.length,f.calls.original.length,f.calls.control.length,f.calls.watch,f.publicationReads],[0,0,0,0,0]);f.dispose();
 }
});
for(const id of ['light.b','switch.b'])directMountTest('direct Mini control pin and list select only '+id+' without sending',async()=>{
 const render=miniCardRenderer(),configureRoster=data=>data[0].members.push({id,name:'Lampe',state:'off',unit:''});
 for(const miniFocus of [true,false]){
  const f=directMountFixture({miniMode:true,miniFocus,configureRoster});await f.flush();
  const o=f.known.options,member=f.calls.drill[0][5].find(m=>m.entity===id);
  const draw=()=>render(f.known.view,[],{key:f.A},o,member),x=draw();
  if(miniFocus){
   assert(x.entry,'missing device card action');assert.match(x.entry.textContent,/Gerätekarte öffnen/);
   for(const state of ['on','off']){
    x.update(state);assert.match(x.pin.getAttribute('aria-label'),/Gerätekarte öffnen/);
    assert.match(x.pin.getAttribute('aria-label'),state==='on'?/Ein/:/Aus/);
   }
   o.onSelect(f.B,id,()=>true);o.onSelect(f.A,'switch.foreign',()=>true);o.onSelect(f.A,id,()=>false);
   miniClick(x.entry,false);miniClick(x.pin,false);assert.deepEqual(f.calls.focusDevices,[]);
   miniClick(x.entry);miniClick(x.pin);x.choosePin();
   assert.deepEqual(f.calls.focusDevices,Array(3).fill([f.A,id]));
   const y=draw(),other=f.doc.createElement('section');f.known.view.append(other);other.append(y.pin,y.entry);miniClick(y.pin);miniClick(y.entry);
   y.regions.append(y.pin);y.li.append(y.entry);miniClick(y.pin);miniClick(y.entry);
   x.redraw();miniClick(x.pin);miniClick(x.entry);
   const z=draw();f.facade.user=Object.freeze({id:'foreign',is_admin:true});miniClick(z.pin);miniClick(z.entry);
   assert.equal(f.calls.focusDevices.length,3);
  }else{assert.equal(x.entry,null);assert.equal(x.pin.getAttribute('aria-hidden'),'true');}
  assert.deepEqual([f.calls.openFull.length,f.calls.original.length,f.calls.control.length,f.calls.watch,f.publicationReads],[0,0,0,0,0]);f.dispose();
 }
});
directMountTest('direct Mini camera pin and list focus only one uniquely assigned current Zone card',async()=>{
 const id='camera.local',shared='camera.shared',foreign='camera.foreign';
 const row=id=>({id,name:'Kamera',state:'idle',unit:''});
 const configureRoster=data=>{data[0].members.push(row(id),row(shared));data[1].members.push(row(shared),row(foreign));};
 const f=directMountFixture({miniMode:true,configureRoster});await f.flush();
 const o=f.known.options,member=f.calls.drill[0][5].find(m=>m.entity===id),peer=f.calls.drill[0][5].find(m=>m.entity===shared);
 assert(member&&peer);
 const render=m=>miniCardRenderer()(f.known.view,[],{key:f.A},o,m),x=render(member),y=render(peer);
 assert(x.entry,'current Mini camera lacks its existing Zone card action');assert.match(x.entry.textContent,/Kamerakarte öffnen/);assert.match(x.pin.getAttribute('aria-label'),/Kamerakarte öffnen/);
 assert.equal(o.canFocusMiniCamera(id),true);assert.equal(o.canFocusMiniCamera(shared),false);assert.equal(o.canFocusMiniCamera(foreign),false);assert.equal(o.canFocusMiniCamera({toString(){assert.fail('never coerce a foreign camera key');}}),false);
 assert.equal(y.entry,null);assert.equal(y.pin.getAttribute('aria-hidden'),'true');
 o.onSelect(f.B,id,()=>true);o.onSelect(f.A,shared,()=>true);o.onSelect(f.A,foreign,()=>true);
 o.onSelect(f.A,id,()=>false);o.onSelect(f.A,id);
 miniClick(x.entry,false);miniClick(x.pin,false);assert.deepEqual(f.calls.focusDevices,[]);
 miniClick(x.entry);miniClick(x.pin);x.choosePin();assert.deepEqual(f.calls.focusDevices,Array(3).fill([f.A,id]));
 const z=render(member),outside=f.doc.createElement('section');f.known.view.append(outside);outside.append(z.pin,z.entry);
 miniClick(z.pin);miniClick(z.entry);z.regions.append(z.pin);z.li.append(z.entry);miniClick(z.pin);miniClick(z.entry);
 x.redraw();miniClick(x.pin);miniClick(x.entry);f.inactive();o.onSelect(f.A,id,()=>true);
 assert.equal(f.calls.focusDevices.length,3);assert.deepEqual([f.calls.openFull.length,f.calls.control.length,f.calls.original.length,f.calls.watch,f.publicationReads],[0,0,0,0,0]);f.dispose();
 const partial=directMountFixture({miniMode:true,complete:false,configureRoster});await partial.flush();
 assert.equal(partial.known.options.canFocusMiniCamera(id),false);partial.known.options.onSelect(partial.A,id,()=>true);
 assert.deepEqual(partial.calls.focusDevices,[]);partial.dispose();
});
directMountTest('direct Mini control loses its selection on duplicate ID or lease replacement',async()=>{
 for(const kind of ['duplicate','lease']){
  const f=directMountFixture({miniMode:true});await f.flush();
  const member=f.calls.drill[0][5][0],x=miniCardRenderer()(f.known.view,[],{key:f.A},f.known.options,member);
  assert(x.entry);if(kind==='duplicate')f.data[0].members.push({...f.data[0].members[0]});else f.changeOwner();
  assert.equal(f.delivery.onChange(),false);miniClick(x.pin);miniClick(x.entry);
  assert.deepEqual(f.calls.focusDevices,[]);assert.equal(f.publicationReads,0);f.dispose();
 }
});
directMountTest('direct Mini partial or overflow symbolic, never fabricates anatomy',async()=>{
  for(const [count,complete,ambiguous] of [[2,false,false],[14,true,false],[13,true,true]]){
    const f=directMountFixture({miniMode:true,count,complete,ambiguous});await f.flush();
    assert.equal(f.calls.mount,1);assert.equal(f.calls.prepare,0);assert.equal(f.calls.mini.length,0);
    assert.match(f.host.children[0].children[0].textContent,/symbolische Karte/);assert.equal(f.publicationReads,0);f.dispose();
  }
});
directMountTest('direct Mini explicit Full and control focus are one current local navigation, no grant',async()=>{
  const f=directMountFixture({miniMode:true});await f.flush();
  const full=miniButton(f,'Brain öffnen'),focus=miniButton(f,'Zur Zonensteuerung');
  miniClick(full,false);miniClick(focus,false);assert.deepEqual([f.calls.openFull.length,f.calls.focusDevices.length],[0,0]);
  miniClick(focus);miniClick(full);miniClick(full);
  assert.deepEqual(f.calls.focusDevices,[f.A]);assert.deepEqual(f.calls.openFull,[{anchor:f.A,pose:f.known.pose}]);
  assert.equal(f.calls.original.length,0);assert.equal(f.calls.control.length,0);assert.equal(f.calls.watch,0);
  f.dispose();miniClick(focus);assert.deepEqual(f.calls.focusDevices,[f.A]);
  const declined=directMountFixture({miniMode:true,acceptOpen:false});await declined.flush();
  const button=miniButton(declined,'Brain öffnen');declined.known.pose={yaw:30};miniClick(button);miniClick(button);
  assert.deepEqual(declined.calls.openFull,[{anchor:declined.A,pose:null},{anchor:declined.A,pose:null}]);declined.dispose();
});
directMountTest('direct Mini retires held import, geometry and explicit callbacks on observed physical or owner loss',async()=>{
  for(const mode of ['held-host-aba','held-owner','ready-view-aba','ready-lease','ready-members','ready-hidden','ready-actor','ready-details-close','ready-details-aba']){
    const held=mode.startsWith('held'),f=directMountFixture({miniMode:true,hold:held});if(!held)await f.flush();
    const button=miniButton(f,'Brain öffnen');
    if(mode==='held-host-aba'){f.foreign.append(f.host);f.page.append(f.host);}
    if(mode==='held-owner')f.retireOwner();
    if(mode==='ready-view-aba'){f.foreign.append(f.known.view);f.known.surface.append(f.known.view);}
    if(mode==='ready-lease')f.setLeaseForeign(true);
    if(mode==='ready-members')f.data[0].members.push({id:'light.new',name:'Neu',state:'off',unit:'',numeric:null,brightnessPct:null});
    if(mode==='ready-hidden')f.doc.hidden=true;
    if(mode==='ready-actor')f.facade.user=Object.freeze({id:'foreign',is_admin:true});
    if(mode==='ready-details-close'){f.page.localName='details';f.page.open=false;}
    if(mode==='ready-details-aba'){f.page.localName='details';f.page.open=true;f.mutate([{type:'attributes',target:f.page,attributeName:'open',oldValue:''}]);}
    assert.equal(f.delivery.onChange(),false,mode);miniClick(button);
    if(held)f.resolve();
    await f.flush();assert.equal(f.calls.openFull.length,0,mode);
    assert.equal(f.calls.mount,held?0:1,mode);assert.equal(f.calls.dispose,held?0:1,mode);
    assert.equal(f.delivery.onChange(),false,mode);assert.equal(f.publicationReads,0);f.dispose();
  }
});
directMountTest('direct Mini manual input or withdrawal spends pending anatomy, no deferred reset',async()=>{
  for(const mode of ['manual','lease','physical']){
    const f=directMountFixture({miniMode:true,holdMiniMetadata:true});await f.flush();
    assert.equal(f.calls.prepare,1);assert.equal(f.calls.mini.length,0);
    if(mode==='manual')f.known.surface.listeners.get('pointerdown')({isTrusted:true});
    if(mode==='lease'){f.changeOwner();assert.equal(f.delivery.onChange(),false);}
    if(mode==='physical'){f.foreign.append(f.known.view);f.known.surface.append(f.known.view);}
    f.resolveMini();await f.flush();
    assert.equal(f.calls.mini.length,0);assert.equal(f.known.prepareOptions.signal.aborted,true);
    assert.equal(f.publicationReads,0);assert.equal(f.calls.watch,0);f.dispose();
  }
});
directMountTest('Full return binds only the same selected zone and never asks for another publication',async()=>{
 for(const mode of ['current','device','physical','withdrawn','fallback']){
  const f=directMountFixture({initial:'binary_sensor.direct_zone_0',deferGeometry:true,takeInitialCameraPose:()=>f.known.pose});
  await f.flush();f.settleGeometry(mode!=='fallback');await f.flush();
  const take=f.known.back,reads=f.publicationReads;
  if(mode==='device'){f.known.options.onLevelChange('device');f.known.options.onLevelChange('zone');}
  if(mode==='physical')f.foreign.append(f.known.view);
  if(mode==='withdrawn')f.inactive();
  assert.deepEqual(take?.()??null,mode==='current'?f.known.pose:null,mode);
  assert.equal(take?.()??null,null);assert.equal(f.publicationReads,reads);assert.equal(f.calls.watch,1);f.dispose();
 }
});
directMountTest('Full return into new Mini spends once and yields to manual input and withdrawal',async()=>{
 for(const mode of ['current','manual','withdrawn','device','lease']){
  let calls=0;
  const f=directMountFixture({miniMode:true,holdMiniMetadata:true,takeReturnPose:()=>{calls++;return f.known.pose;}});
  await f.flush();
  if(mode==='manual')f.known.surface.listeners.get('pointerdown')({isTrusted:true});
  f.resolveMini();await f.flush();
  if(mode==='withdrawn')f.inactive();
  if(mode==='lease'){f.changeOwner();assert.equal(f.delivery.onChange(),false);}
  if(mode==='device'){f.known.options.onLevelChange('device');f.known.options.onLevelChange('zone');}
  assert.deepEqual(f.known.restore?.()??null,mode==='current'?f.known.pose:null,mode);
  assert.equal(f.known.restore?.()??null,null);assert.equal(calls,mode==='current'?1:0);
  assert.equal(f.publicationReads,0);assert.equal(f.calls.watch,0);assert.equal(f.calls.control.length,0);f.dispose();
 }
});
directMountTest('direct Full optional same-zone camera receipt is one-use and applies only after selected admission',async()=>{
  for(const mode of ['current','manual','invalid']){
    let calls=0,request=null;
    const f=directMountFixture({initial:'binary_sensor.direct_zone_0',deferGeometry:true,takeInitialCameraPose:(value,current)=>{
      calls++;request=value;assert.equal(current(),true);return mode==='invalid'?Object.freeze({yaw:999,pitch:0,distance:5,panX:0,panY:0}):Object.freeze({yaw:30,pitch:5,distance:5,panX:.1,panY:-.1});
    }});await f.flush();
    assert.equal(calls,1);assert.equal(request.anchor,f.A);assert.equal(request.visualId,f.data[0].visual_id);
    if(mode==='manual')f.known.surface.listeners.get('pointerdown')({isTrusted:true});
    f.settleGeometry(true);await f.flush();
    assert.deepEqual(f.calls.poseArrival.map(row=>row[0]),mode==='invalid'?[]:mode==='manual'?['prepare']:['prepare','before','after']);
    if(mode==='current')assert.equal(f.calls.poseArrival.at(-1)[2],'zone');
    f.dispose();
  }
});

directMountTest('direct Full retirement copy after exact actual renderer terminal view removal, no authority or activity survives',async()=>{
 const f=await overviewActivityFixture({terminalViewRemoval:true}),status=f.host.children[0].children[0];
 f.change(overviewUnique,'on');const proof=f.calls.observedActivity.at(-1),clears=f.calls.activityClears;
 assert(proof.current());assert(f.known.view.isConnected);assert.equal(status.textContent,'Aktuelle Habitus-Zonen aus Home Assistant.');
 const reads=f.publicationReads;f.retireOwner();await f.flush();
 assert.equal(f.known.view.isConnected,false);assert.equal(f.known.surface.children.length,0);
 assert.equal(proof.current(),false);assert(f.calls.activityClears>clears);
 assert.deepEqual([f.calls.watch,f.calls.stop,f.calls.dispose],[1,1,1]);assert.equal(f.publicationReads,reads);
 assert.deepEqual([f.calls.control.length,f.calls.original.length,f.calls.facts.length,f.calls.trace.length],[0,0,0,0]);
 assert.equal(status.textContent,'Aktuelle Brain-Zuordnung nicht mehr verfügbar. Kein früherer Bestand angezeigt.');f.dispose();
});
directMountTest('direct Full retirement copy also clears a pending owned initial selected view without reviving it',async()=>{
 const f=directMountFixture({terminalViewRemoval:true,initial:'binary_sensor.direct_zone_0',deferGeometry:true});
 await f.flush();const status=f.host.children[0].children[0];
 assert.match(status.textContent,/Modellsegment wird geprüft/);f.retireOwner();await f.flush();
 assert.equal(f.known.view.isConnected,false);assert.equal(f.localTimers.size,0);
 f.settleGeometry(true);await f.flush();assert.equal(f.calls.drill.length,0);
 assert.equal(status.textContent,'Aktuelle Brain-Zuordnung nicht mehr verfügbar. Kein früherer Bestand angezeigt.');f.dispose();
});
directMountTest('direct Full retirement copy pending import never remounts or writes stale current copy',async()=>{
 const f=directMountFixture({hold:true,terminalViewRemoval:true}),status=f.host.children[0].children[0];
 f.retireOwner();f.resolve();await f.flush();assert.equal(f.calls.mount,0);assert.equal(f.calls.stop,1);
 assert.equal(status.textContent,'Aktuelle Brain-Zuordnung nicht mehr verfügbar. Kein früherer Bestand angezeigt.');f.dispose();
});
for(const mode of ['moved-pane','moved-status','foreign-pane-during-dispose','foreign-surface-during-dispose','moved-status-during-dispose','pending-moved-pane'])
 directMountTest('direct Full retirement copy does not overwrite '+mode,async()=>{
  let originalPane,originalStatus,replacement;
  const f=directMountFixture({terminalViewRemoval:true,...(mode==='pending-moved-pane'?{initial:'binary_sensor.direct_zone_0',deferGeometry:true}:{}),
   onRendererDispose:({doc,host,foreign,surface})=>{
    if(mode==='foreign-pane-during-dispose'){
     foreign.append(originalPane);replacement=doc.createElement('section');replacement.textContent='Neue fremde Ansicht';host.append(replacement);
    }
    if(mode==='foreign-surface-during-dispose'){
     replacement=doc.createElement('section');replacement.textContent='Neue fremde Karte';surface.append(replacement);
    }
    if(mode==='moved-status-during-dispose')foreign.append(originalStatus);
   }});
  await f.flush();originalPane=f.host.children[0];originalStatus=originalPane.children[0];const before=originalStatus.textContent;
  if(mode==='moved-pane'||mode==='pending-moved-pane')f.foreign.append(originalPane);
  if(mode==='moved-status')f.foreign.append(originalStatus);
  f.retireOwner();await f.flush();
  assert.equal(f.calls.dispose,1);assert.equal(f.calls.stop,1);
  assert.equal(originalStatus.textContent,before,mode);
  if(replacement)assert.equal(replacement.textContent,mode==='foreign-pane-during-dispose'?'Neue fremde Ansicht':'Neue fremde Karte');
  if(mode==='pending-moved-pane')assert.equal(f.localTimers.size,0);
  assert.equal(f.calls.original.length,0);assert.equal(f.calls.control.length,0);f.dispose();
 });

directMountTest('direct reported automation run count from actual owning stock projection, same enabled state updates one existing feed',async()=>{
 const module=await import(uri(inventory)),a='binary_sensor.direct_zone_0',b='binary_sensor.direct_zone_1',rule='automation.reported',shared='automation.shared_reported';
 const labels=[{label_id:'habitus_zone'},{label_id:'tag0'},{label_id:'tag1'}],
  areas=[{area_id:'a',labels:['tag0']},{area_id:'b',labels:['tag1']}];
 const entities=[{entity_id:a,id:'0'.repeat(32),area_id:'a',labels:['habitus_zone','tag0'],name:'Zone A'},
 {entity_id:b,id:'1'.repeat(32),area_id:'b',labels:['habitus_zone','tag1'],name:'Zone B'},
 {entity_id:rule,id:'2'.repeat(32),name:'Rule A',platform:'automation',unique_id:'rule_a',hidden_by:null,disabled_by:null,labels:['tag0']},
 {entity_id:shared,id:'3'.repeat(32),name:'Shared',platform:'automation',unique_id:'rule_shared',hidden_by:null,disabled_by:null,labels:['tag0','tag1']}];
 const states={},set=(entity,state,attributes)=>{states[entity]={entity_id:entity,state,attributes};};
 set(a,'on',{device_class:'occupancy'});set(b,'off',{device_class:'occupancy'});
 set(rule,'on',{id:'rule_a',current:0});set(shared,'on',{id:'rule_shared',current:2});
 const wire=[],collections={'config/label_registry/list':labels,'config/area_registry/list':areas,'config/entity_registry/list':entities};
 const source=await module.readDirectStockRegistrySnapshot({callWS:async request=>{wire.push(request.type);return collections[request.type];}});
 const project=()=>module.projectDirectStockHabitus(source,states,'°C');
 const publication=()=>Object.freeze({...project(),current:()=>true});
 // The actual W local sample already compares every admitted member value.
 // No replacement delivery, registry query or authority introduced here.
 const workspace=require('node:fs').readFileSync(require('node:path').join(__dirname,'../pilotsuite/web/workspace.js'),'utf8'),
  start=workspace.indexOf('   const sample=()=>{\n    const now=publication();'),finish=workspace.indexOf('   delivery=createBorrowedStateDelivery(current,sample);',start);
 assert(start>=0&&finish>start);
 const sample=new Function('publication','metadataRowIdentity','selectedSceneCapture','selectedMetadata','effectSampleKey',workspace.slice(start,finish)+'\nreturn sample;')(
  publication,()=>true,null,null,Symbol('effect'));
 const first=sample().get(a+':'+rule),member=()=>project().zones[0].members.find(row=>row.id===rule);
 assert.equal(project().completeRoster,true);assert.equal(member().automationCurrent,0);
 const f=directMountFixture({count:2,configureRoster:data=>{for(const zone of data)zone.members.push(...project().zones.find(row=>row.id===zone.id).members);}});
 await f.flush();const update=()=>{
  const now=project();for(const zone of f.data)zone.members=[...zone.members.filter(row=>row.id!==rule&&row.id!==shared),...now.zones.find(row=>row.id===zone.id).members];
  assert(f.delivery.onChange());return f.calls.updates.at(-1);
 };
 let values=f.calls.updates.at(-1);
 assert.equal(values[rule].state,'on');assert.equal(values[rule].attributes.reported_automation_current,0);
 assert.equal(Object.hasOwn(values[a].attributes,'reported_running_rules'),false);
 assert.equal(Object.hasOwn(values[shared].attributes,'reported_automation_current'),false,'shared is not attributed to either zone');
 set(rule,'on',{id:'rule_a',current:1});assert.notEqual(sample().get(a+':'+rule),first);values=update();
 assert.equal(values[rule].attributes.reported_automation_current,1);assert.equal(values[a].attributes.reported_running_rules,1);
 assert.equal(Object.hasOwn(values[b].attributes,'reported_running_rules'),false);assert.equal(values[a].state,'on');
 set(rule,'on',{id:'rule_a',current:2});values=update();assert.equal(values[rule].attributes.reported_automation_current,2);
 assert.equal(values[a].attributes.reported_running_rules,1,'one rule, not two running processes or occupants');
 set(rule,'off',{id:'rule_a',current:1});values=update();assert.equal(values[rule].state,'off');assert.equal(values[rule].attributes.reported_automation_current,1);
 const accessor={id:'rule_a',get current(){assert.fail('never invoke current accessor');}};
 const inherited=Object.assign(Object.create({current:1}),{id:'rule_a'});
 for(const [state,attrs] of [
  ['on',{id:'rule_a'}],['on',{id:'rule_a',current:'1'}],['on',{id:'rule_a',current:-1}],['on',{id:'rule_a',current:1.5}],
  ['on',{id:'rule_a',current:1025}],['on',{id:'else',current:1}],['on',accessor],['on',inherited],
  ['on',{id:'rule_a',current:1,restored:true}],['on',{id:'rule_a',current:1,assumed_state:true}],['unavailable',{id:'rule_a',current:1}]
 ]){
  set(rule,state,attrs);assert(member(),'optional malformed count never removes admitted member');
  assert.equal(Object.hasOwn(member(),'automationCurrent'),false);values=update();
  assert.equal(Object.hasOwn(values[rule].attributes,'reported_automation_current'),false);
  assert.equal(Object.hasOwn(values[a].attributes,'reported_running_rules'),false);
 }
 set(rule,'on',{id:'rule_a',current:1});update();assert(f.known.options.reportedAutomationScopeCurrent());f.retireOwner();await f.flush();
 assert.equal(f.known.options.reportedAutomationScopeCurrent(),false);
 assert.deepEqual(wire,['config/label_registry/list','config/area_registry/list','config/entity_registry/list']);
 assert.deepEqual([f.calls.watch,f.calls.stop,f.calls.original.length,f.calls.control.length,f.calls.trace.length,f.calls.facts.length],[1,1,0,0,0,0]);f.dispose();
 // A hidden competitor in the already read full Registry denies the
 // optional run count; count projection never uses a name or label guess.
 entities.push({entity_id:'automation.hidden',id:'4'.repeat(32),platform:'automation',unique_id:'rule_a',hidden_by:'user',disabled_by:null,labels:['tag1']});
 const duplicate=await module.readDirectStockRegistrySnapshot({callWS:async request=>collections[request.type]});
 const duplicateMember=module.projectDirectStockHabitus(duplicate,states,'°C').zones[0].members.find(row=>row.id===rule);
 assert(duplicateMember);assert.equal(Object.hasOwn(duplicateMember,'automationCurrent'),false);
});

directMountTest('Full direct member labels reuse exact Zone helper, preserve entity actions and unique scope',async()=>{
 const layout=require('../pilotsuite/web/native-habitus-layout.js'),other='light.second_lamp',foreignOnly='light.foreign_room',sentinel='light.natural_name';
 const f=directMountFixture({count:2,memberLabelLayout:layout,configureRoster(data,{light}){
  data[0].members[0].name='Stehlampe';data[1].members[0].name='Stehlampe';
  data[0].members.push({...data[0].members[0],id:other},
    {...data[0].members[0],id:sentinel,name:'Stehlampe ('+light+')'});
  data[1].members.push({...data[1].members[0],id:foreignOnly,name:'Nur Zone B'});
 }});await f.flush();
 const opt=f.known.options;opt.onDrill(f.A);
 const expected=layout.memberLabels(f.data[0].members),nameA=expected.get(f.light),nameB=expected.get(other);
 directMountAssert.notEqual(nameA,nameB);directMountAssert(nameA.includes(f.light));directMountAssert(nameB.includes(other));
 directMountAssert.equal(expected.get(sentinel),'Stehlampe ('+f.light+')');
 const [,,sensorRows,,,members]=f.calls.drill.at(-1),byName=new Map(members.map(row=>[row.entity,row.name]));
 for(const [id,label] of expected)directMountAssert.equal(byName.get(id),label,id);
 directMountAssert.equal(sensorRows.find(row=>row.entity===f.sensor).name,'Temperatur');
 const before=f.publicationReads;
 for(let i=0;i<5;i++){
  directMountAssert.equal(opt.memberName(f.light),nameA);
  directMountAssert.equal(opt.memberName(other),nameB);
  directMountAssert.equal(opt.memberName(f.sensor),'Temperatur');
  directMountAssert.equal(opt.memberName(foreignOnly),foreignOnly);
 }
 directMountAssert.equal(f.publicationReads,before);
 // Exact existing renderer list button construction. No synthetic browser or
 // owner action is dispatched through a label; actual ID and physical node
 // are passed to the already-existing owner callback.
 const panel=require('node:fs').readFileSync(require('node:path').join(__dirname,'../pilotsuite/web/app-panel/brain-v7.js'),'utf8');
 const start=panel.indexOf('  function originalButton('),end=panel.indexOf('  // Only an existing local history launch',start);
 directMountAssert(start>=0&&end>start);
 const button=(slot,caption,fn)=>{const b=f.doc.createElement('button');b.textContent=caption;b.onclick=fn;slot.append(b);return b;};
 const originalButton=new Function('cameraAdapter','scopedCameras','cameraOriginalNotice','stockOriginalOnly','memberName','button','canEntityDetails','canOpenOriginalEntity','onEntityDetails','onOriginalEntity',
  panel.slice(start,end)+'\nreturn originalButton;')(null,[],false,false,opt.memberName,button,opt.canEntityDetails,opt.canOpenOriginalEntity,opt.onEntityDetails,opt.onOriginalEntity);
 const list=f.doc.createElement('section');f.known.view.append(list);
 const slotA=f.doc.createElement('li'),slotB=f.doc.createElement('li');list.append(slotA,slotB);
 const a=originalButton(slotA,f.light,'A'),b=originalButton(slotB,other,'B');
 directMountAssert.equal(a.getAttribute('aria-label'),'Details in PilotSuite: '+nameA);
 directMountAssert.equal(b.getAttribute('aria-label'),'Details in PilotSuite: '+nameB);
 a.onclick();
 let detail=directDetail(f).children[0];directMountAssert.equal(detail.children[0].textContent,nameA);
 directMountAssert.equal(detail.children[1].textContent,f.light);
 const open=detail.children.find(node=>node.textContent==='Original in Home Assistant öffnen');
 directTrusted(open,open.onclick);directMountAssert.equal(f.calls.original.length,1);directMountAssert.equal(f.calls.original[0].entity,f.light);
 f.calls.original[0].onSettled();
 b.onclick();detail=directDetail(f).children[0];
 directMountAssert.equal(detail.children[0].textContent,nameB);directMountAssert.equal(detail.children[1].textContent,other);
 directMountAssert.equal(f.calls.control.at(-1).entity,other);directMountAssert.equal(f.calls.control.at(-1).name,'Stehlampe');
 // Existing delivered name changes update the current callback and detail;
 // previously-emitted renderer rows stay until an explicit existing redraw.
 f.data[0].members[0].name='Neue Lampe';f.data[1].members[0].name='Neue Lampe';f.delivery.onChange();
 directMountAssert.equal(opt.memberName(f.light),'Neue Lampe');
 directMountAssert.equal(opt.memberName(other),'Stehlampe');
 directMountAssert.equal(detail.children[0].textContent,'Stehlampe');
 opt.onDrill(f.A);directMountAssert.equal(f.calls.drill.at(-1)[5].find(row=>row.entity===other).name,'Stehlampe');
 opt.onDrill(f.B);directMountAssert.equal(opt.memberName(f.light),'Neue Lampe');
 directMountAssert.equal(opt.memberName(other),other);
 directMountAssert.equal(opt.memberName(foreignOnly),'Nur Zone B');
 const prior=f.calls.control.length;a.onclick();directMountAssert.equal(f.calls.control.length,prior);
 opt.onEntityDetails(other,f.opener(other));directMountAssert.equal(f.calls.control.length,prior);
 f.retireOwner();directMountAssert.equal(opt.memberName(f.light),f.light);await f.flush();
 directMountAssert.equal(f.calls.watch,1);directMountAssert.equal(f.calls.stop,1);directMountAssert.equal(f.calls.mount,1);
 f.dispose();
});
directMountTest('Full direct member labels reuse qualified exact helper only, unique names and Mini unaffected',async()=>{
 const layout=require('../pilotsuite/web/native-habitus-layout.js');
 const f=directMountFixture({count:2,memberLabelLayout:layout});await f.flush();const opt=f.known.options;opt.onDrill(f.A);
 directMountAssert.equal(opt.memberName(f.light),'Lampe');directMountAssert.equal(opt.memberName(f.sensor),'Temperatur');
 f.doc.defaultView.PilotSuiteNativeHabitusLayout={memberLabels:()=>new Map([[f.light,'Fremder Tabellenwert']])};
 directMountAssert.equal(opt.memberName(f.light),'Lampe');
 directMountAssert.equal(opt.memberName('light.foreign'),'light.foreign');
 directMountAssert.equal(f.calls.watch,1);f.dispose();
 const mini=directMountFixture({count:2,miniMode:true,memberLabelLayout:layout});await mini.flush();
 directMountAssert.equal(mini.known.options.memberName(mini.light),'Lampe');directMountAssert.equal(mini.calls.watch,0);mini.dispose();
});


// Exercise the exact selected device presentation loop in the two matching
// renderer sources and the actual direct owning Brain's existing inspection.
// The fixture's camera lifecycle stays inert; no real media/transport is used.
function directSelectedCameraChoices(f,file,{mode='stock-direct',embedded=false,overrideCameras=null,overrideDevices=null,admission=null}={}){
 const ui=fs.readFileSync(path.resolve(__dirname,file),'utf8'),cut=(a,b)=>{const i=ui.indexOf(a),j=ui.indexOf(b,i+1);assert(i>=0&&j>i,a);return ui.slice(i,j);};
 const deep=cut('  function showDeepCamera(','  let deepMediaSiblings=null;');
 const loop=cut('      for(const key of mediaKeys)showDeepMedia(controls,key);','      const switchable=brainDeviceControlRows').split('\n').slice(1).join('\n');
 const [,,,,,members,scope]=f.calls.drill.at(-1),selectedDevice=scope.devices[0],zone={key:f.A};
 assert(selectedDevice&&scope.cameras);
 const view=f.known.view,controls=f.doc.createElement('div');view.append(controls);view.dataset.brainLevel='device';f.opt.onLevelChange('device');
 const elem=(tag,cls='',label='')=>{const el=f.doc.createElement(tag);el.className=cls;el.textContent=label;return el;};
 const button=(slot,caption,fn)=>{const el=elem('button','',caption);el.onclick=fn;slot.append(el);return el;};
 const options={...f.opt,inlineEntityDetailsMode:mode,embedded};
 const make=new Function('options','view','controls','doc','zone','selectedDevice','scopedDevices','scopedCameras','scopedConcrete','elem','button',
  'const {cameraAdapter,inlineEntityDetailsMode,embedded,onEntityDetails,selectionScopeCurrent,canEntityDetails,memberName,cameraOriginalNotice,onOriginalEntity}=options;const deferCameraPreview=false;'+deep+loop);
 make(admission?{...options,canEntityDetails:admission}:options,view,controls,f.doc,zone,selectedDevice,overrideDevices??scope.devices,
  overrideCameras??scope.cameras,new Set(members.map(r=>r.entity)),elem,button);
 return {controls,buttons:controls.querySelectorAll('button'),cameraIds:scope.cameras};
}
const directCameraChoiceFiles=['../pilotsuite/web/app-panel/brain-v7.js','../../custom_components/pilotsuite_single_action/native_brain.js'];
function directCameraGroupRoster(count){
 return (data,ids)=>{
  directCameraRoster(data,ids);
  for(let n=2;n<count;n++)data[0].members.push({id:'camera.extra_'+n,name:'Extra '+n,state:'idle',unit:'',numeric:null,brightnessPct:null});
  const cameras=data[0].members.filter(r=>r.id.startsWith('camera.')).map(r=>r.id).slice(0,count);
  const entities=[...cameras,ids.sensor];
  data[0].devicePlan=Object.freeze({devices:Object.freeze([Object.freeze({id:'c'.repeat(32),name:'Kameragerät',entities:Object.freeze(entities)})]),
   ungrouped:Object.freeze(data[0].members.map(r=>r.id).filter(id=>!entities.includes(id)))});
 };
}
const deliberateCameraChoice=(button,{trusted=true,target=button,phase=2,type='click',path=[button,button.parentNode]}={})=>
 button.onclick({isTrusted:trusted,type,eventPhase:phase,currentTarget:target,composedPath:()=>path});
for(const file of directCameraChoiceFiles){
 directMountTest('direct selected camera device deliberate explicit still chooser, exact owner '+file,async()=>{
  for(const count of [1,2,5]){
   const f=await selectedCameraFixture({configureRoster:directCameraGroupRoster(count)}),
     before=f.publicationReads,r=directSelectedCameraChoices(f,file);
   assert.equal(r.buttons.length,count,'one actual current explicit button per admitted selected camera');
   assert.equal(f.publicationReads,before,'navigation creates no additional owner publication read');
   assert.equal(f.cameraCalls.length,0);assert.equal(f.cameraObservers.length,0);
   assert.equal(f.calls.control.length,0);assert.equal(f.calls.original.length,0);
   const target=r.buttons.at(-1),entity=count===1?directCameraA:count===2?directCameraB:'camera.extra_4';
   assert.equal(target.dataset.brainKey,entity);
   assert.match(target.textContent,/Kamera ansehen · Standbild:/);assert.equal(target.getAttribute('aria-label'),target.textContent);
   for(const args of [{trusted:false},{phase:0},{target:r.controls},{path:[]},{type:'wheel'}])deliberateCameraChoice(target,args);
   assert.equal(f.cameraObservers.length,0);assert.equal(f.cameraCalls.length,0);
   deliberateCameraChoice(target);
   const detail=directDetail(f),body=detail.children[0],card=body.children.find(n=>n.tagName==='details');assert(card?.open);
   assert.equal(body.children[1].textContent,entity);assert.equal(f.cameraCalls.length,0);
   f.visible(card,.01);const camera=f.cameraCalls[0];assert(camera?.args.isCurrent());assert.equal(camera.args.entity,entity);
   assert.equal(camera.activated,1);assert.equal(camera.live,false);assert.equal(f.calls.original.length,0);assert.equal(f.calls.control.length,0);
   assert.equal(body.querySelectorAll('button').filter(n=>n.textContent==='Original in Home Assistant öffnen').length,1);
   f.opt.onLevelChange('zone');assert.equal(camera.disposed,1);assert.equal(camera.args.isCurrent(),false);
   deliberateCameraChoice(target);assert.equal(f.cameraCalls.length,1);assert.equal(f.calls.watch,1);f.dispose();
  }
 });
 directMountTest('direct selected camera device deliberate owner or target loss remains neutral '+file,async()=>{
  for(const kind of ['foreign','duplicate','legacy','mini','denied','detach','ABA','owner','zone']){
   const f=await selectedCameraFixture({configureRoster:directCameraGroupRoster(1)});
   const r=directSelectedCameraChoices(f,file,kind==='foreign'?{overrideCameras:[directCameraForeign]}:
    kind==='duplicate'?{overrideDevices:[...f.calls.drill.at(-1)[6].devices,f.calls.drill.at(-1)[6].devices[0]]}:
    kind==='legacy'?{mode:null}:kind==='mini'?{embedded:true}:kind==='denied'?{admission:()=>false}:{});
   if(['foreign','duplicate','legacy','mini','denied'].includes(kind))assert.equal(r.buttons.length,0,kind);
   else{
    assert.equal(r.buttons.length,1,kind);const target=r.buttons[0],slot=target.parentNode;
    if(kind==='detach')f.foreign.append(target);
    if(kind==='ABA'){f.foreign.append(target);slot.append(target);}
    if(kind==='owner')f.changeOwner();
    if(kind==='zone')f.opt.onDrill(f.B);
    deliberateCameraChoice(target);
   }
   assert.equal(f.cameraObservers.length,0,kind);assert.equal(f.cameraCalls.length,0,kind);
   assert.equal(f.calls.original.length,0,kind);assert.equal(f.calls.control.length,0,kind);assert.equal(f.calls.watch,1);f.dispose();
  }
 });
}
for(const file of directCameraChoiceFiles)directMountTest('independent selected camera choice zero physical button cannot open a still card '+file,async()=>{
  const f=await selectedCameraFixture({configureRoster:directCameraGroupRoster(1)});
  const r=directSelectedCameraChoices(f,file),target=r.buttons[0];
  assert(target,'exact current deliberate choice');
  const normal=target.getClientRects;
  target.getClientRects=()=>[{width:0,height:0}];
  deliberateCameraChoice(target);
  const detail=f.host.children[0].children.at(-1),card=detail.children[0]?.children.find(node=>node.tagName==='details');
  if(card)f.visible(card,.01);
  console.log('ZERO_CHOICE='+JSON.stringify({file,detail:!detail.hidden,card:!!card,observed:f.cameraObservers.length,still:f.cameraCalls.length}));
  assert.equal(f.cameraObservers.length,0,'zero physical invitation must not create even a still-card observer');
  assert.equal(f.cameraCalls.length,0);
  target.getClientRects=normal;
  assert.equal(f.calls.control.length,0);
  f.dispose();
});

for(const file of directCameraChoiceFiles)directMountTest('direct selected camera device deliberate geometry denied then fresh visible choice '+file,async()=>{
 const f=await selectedCameraFixture({configureRoster:directCameraGroupRoster(1)});
 const r=directSelectedCameraChoices(f,file),target=r.buttons[0],slot=target.parentNode,normal=target.getClientRects;
 assert(target);target.focus();
 target.hidden=true;deliberateCameraChoice(target);target.hidden=false;
 slot.setAttribute('aria-hidden','true');deliberateCameraChoice(target);slot.setAttribute('aria-hidden','false');
 for(const rects of [[],[{width:20,height:0},{width:0,height:20}],[{width:Infinity,height:20}],[{width:20,height:NaN}],[{width:-1,height:20}]]){
  target.getClientRects=()=>rects;deliberateCameraChoice(target);
  assert.equal(f.cameraObservers.length,0);assert.equal(f.cameraCalls.length,0);
 }
 target.getClientRects=()=>[{width:0,height:0},...normal.call(target)];
 assert.equal(f.cameraObservers.length,0,'restoration never opens automatically');
 deliberateCameraChoice(target);
 const detail=directDetail(f),body=detail.children[0],card=body.children.find(node=>node.tagName==='details');assert(card?.open);
 f.visible(card,.01);assert.equal(f.cameraCalls.length,1);assert.equal(f.cameraCalls[0].args.entity,directCameraA);
 assert.equal(f.cameraCalls[0].live,false);assert.equal(f.calls.control.length,0);assert.equal(f.calls.watch,1);f.dispose();
});


directMountTest('Full direct shared media and switch badge is passive current selected detail and clears on withdrawal',async()=>{
 const move='media_player.sonos_move',sound='switch.soundcloud',single='media_player.fire_tv',text='In mehreren Zonen genutzt';
 const make=()=>({count:2,configureRoster:data=>{
  const member=(id,name,state)=>({id,name,state,unit:'',numeric:null,brightnessPct:null});
  const two=[member(move,'Sonos Move','playing'),member(sound,'SoundCloud','on')];
  data[0].members.push(...two,member(single,'Fire TV','playing'));data[1].members.push(...two.map(row=>({...row})));
 }});
 const f=directMountFixture(make());await f.flush();const opt=f.known.options;opt.onDrill(f.A);
 const open=(fixture,id)=>{
  const opener=fixture.opener(id);fixture.known.options.onEntityDetails(id,opener);
  const body=directDetail(fixture).children[0];
  return {body,opener,note:body.children.find(node=>node.getAttribute('data-ps-stock-shared-membership')==='true'),
   original:body.children.find(node=>node.textContent==='Original in Home Assistant öffnen')};
 };
 const m=open(f,move);directMountAssert(m.note&&m.original&&!m.note.hidden);directMountAssert.equal(m.note.textContent,text);
 const control=f.calls.control.at(-1),orig=m.original;orig.focus();
 for(const zone of f.data)zone.members.find(row=>row.id===move).state='paused';
 directMountAssert(f.delivery.onChange());directMountAssert.equal(f.doc.activeElement,orig);
 directMountAssert.equal(m.note.textContent,text);directMountAssert.equal(f.calls.control.at(-1),control);directMountAssert.equal(control.isCurrent(),true);
 const s=open(f,sound);directMountAssert(!m.note.isConnected);directMountAssert.equal(m.note.textContent,'');
 directMountAssert(s.note&&!s.note.hidden);directMountAssert.equal(s.note.textContent,text);
 const plain=open(f,single);directMountAssert(!plain.note);directMountAssert(!s.note.isConnected);directMountAssert.equal(s.note.textContent,'');
 opt.onDrill(f.B);const shared=open(f,move);directMountAssert(shared.note&&!shared.note.hidden);directMountAssert.equal(shared.note.textContent,text);
 f.retireOwner();await f.flush();directMountAssert.equal(shared.note.textContent,'');directMountAssert(!shared.note.isConnected);
 directMountAssert.equal(f.calls.watch,1);directMountAssert.equal(f.calls.original.length,0);f.dispose();
 const partial=directMountFixture({...make(),complete:false});await partial.flush();partial.known.options.onDrill(partial.A);
 const p=open(partial,move);directMountAssert(!p.note);directMountAssert(!p.original);directMountAssert.equal(partial.calls.control.length,0);partial.dispose();
});

directMountTest('independent Full direct shared membership moved badge clears exact owned text on observation',async()=>{
 const move='media_player.sonos_move',results=[];
 for(const kind of ['draw','retire']){
  const f=directMountFixture({count:2,configureRoster:data=>{
   for(const zone of data)zone.members.push({id:move,name:'Sonos Move',state:'playing',unit:'',numeric:null,brightnessPct:null});
  }});await f.flush();f.known.options.onDrill(f.A);
  const opener=f.opener(move);f.known.options.onEntityDetails(move,opener);
  const body=directDetail(f).children[0],note=body.children.find(node=>node.getAttribute('data-ps-stock-shared-membership')==='true');
  assert(note&&note.isConnected);f.foreign.append(note);
  if(kind==='draw')f.delivery.onChange();else{f.retireOwner();await f.flush();}
  results.push({kind,text:note.textContent,connected:note.isConnected});f.dispose();
 }
 console.log('B_MOVED_SHARED_NOTE='+JSON.stringify(results));
 directMountAssert.deepEqual(results,[{kind:'draw',text:'',connected:false},{kind:'retire',text:'',connected:false}]);
});


directMountTest('Full direct shared badge move retires only that exact passive note, no replacement or control change',async()=>{
 const move='media_player.sonos_move',f=directMountFixture({count:2,configureRoster:data=>{
  for(const zone of data)zone.members.push({id:move,name:'Sonos Move',state:'playing',unit:'',numeric:null,brightnessPct:null});
 }});
 await f.flush();const opt=f.known.options;opt.onDrill(f.A);opt.onEntityDetails(move,f.opener(move));
 const body=directDetail(f).children[0],note=body.children.find(n=>n.getAttribute('data-ps-stock-shared-membership')==='true'),
  original=body.children.find(node=>node.textContent==='Original in Home Assistant öffnen'),control=f.calls.control[0],sentinel=f.doc.createElement('p');
 sentinel.textContent='foreign';f.foreign.append(sentinel,note);original.focus();f.delivery.onChange();f.delivery.onChange();
 directMountAssert.equal(note.textContent,'');directMountAssert(!note.isConnected);directMountAssert.deepEqual(f.foreign.children,[sentinel]);directMountAssert.equal(sentinel.textContent,'foreign');
 directMountAssert(!body.children.some(n=>n.getAttribute('data-ps-stock-shared-membership')==='true'));
 directMountAssert(body.children.includes(original));directMountAssert.equal(f.doc.activeElement,original);directMountAssert(control.isCurrent());
 directMountAssert.equal(f.calls.control.length,1);directMountAssert.equal(f.calls.original.length,0);f.dispose();
});

directMountTest('independent selected historical condition status physical displacement or ABA must retire before expiry',async()=>{
 for(const mode of ['foreign','aba']){
  const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,enforceCustody:true});
  try{
   await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
   const panel=directRuleReadout(f).children[0],status=panel.children[2],button=directTraceButton(f);
   directTrusted(button,button.onclick);await directWaitFor(f,()=>f.localTimers.size===1);
   assert.match(status.textContent,/Bedingungsgruppen im gelesenen Lauf: Gesamtregel: erfüllt/);
   f.foreign.append(status);if(mode==='aba')panel.append(status);
   f.delivery.onChange();await f.flush();
   assert.doesNotMatch(status.textContent,/Bedingungsgruppen im gelesenen Lauf/,mode+' escaped exact selected status must be neutral immediately');
   assert.equal(f.localTimers.size,0,mode);assert.equal(f.known.historical,null,mode);assert.equal(f.calls.trace.length,1);
  }finally{f.dispose();}
 }
});

// The observer in a real DOM sees Text identities, not just status element
// movement. Retire on the exact owned Text, including move/restore and
// characterData ABA, without erasing any external siblings/replacements.
directMountTest('selected historical condition status exact Text custody and foreign sibling protection',async()=>{
 for(const mode of ['status-foreign','status-aba','text-foreign','text-aba','character-aba','replacement']){
  const f=directMountFixture({ruleMode:true,factsEnabled:true,traceEnabled:true,enforceCustody:true,textStatusNodes:true});
  try{
   await directOpenRule(f);await directWaitFor(f,()=>f.calls.configure.length===1);
   const panel=directRuleReadout(f).children[0],status=panel.children[2],button=directTraceButton(f);
   const initial=status.childNodes[0];assert.equal(initial.nodeType,3);
   directTrusted(button,button.onclick);await directWaitFor(f,()=>f.localTimers.size===1);
   assert.equal(initial.textContent,'','deliberate internal replacement scrubs previous owned Text');
   assert.match(status.textContent,/Bedingungsgruppen im gelesenen Lauf: Gesamtregel: erfüllt/);
   const text=status.childNodes[0],sentinel=f.doc.createElement('span');sentinel.textContent='Unrelated foreign content';f.foreign.append(sentinel);
   assert.equal(text.nodeType,3);let replacement=null;
   if(mode.startsWith('status-')){f.foreign.append(status);if(mode==='status-aba')panel.append(status);}
   if(mode==='text-foreign'||mode==='text-aba'||mode==='replacement'){f.foreign.append(text);if(mode==='text-aba')status.append(text);}
   if(mode==='character-aba'){const before=text.textContent;text.textContent='changed';text.textContent=before;}
   if(mode==='replacement'){replacement=f.doc.createTextNode('Unrelated replacement');status.append(replacement);}
   f.delivery.onChange();await f.flush();
   assert.equal(text.textContent,'',mode+' captured Text must be scrubbed');assert.equal(text.parentNode,null,mode);
   assert.doesNotMatch(status.textContent,/Bedingungsgruppen im gelesenen Lauf/,mode);
   assert.equal(sentinel.parentNode,f.foreign,mode);assert.equal(sentinel.textContent,'Unrelated foreign content',mode);
   if(replacement)assert.equal(replacement.textContent,'Unrelated replacement',mode+' unowned replacement is never cleared');
   assert.equal(f.localTimers.size,0,mode);assert.equal(f.known.historical,null,mode);assert.equal(f.calls.trace.length,1,mode);
  }finally{f.dispose();}
 }
});
