'use strict';
// Exercise the shipped presence projection, WebGL inputs and timer gate without a GL context.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=file=>fs.readFileSync(path.resolve(__dirname,file),'utf8');
function part(source,from,to){
 const start=source.indexOf(from),end=source.indexOf(to,start);assert(start>=0&&end>start,from);return source.slice(start,end);
}
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
const lum=c=>c.reduce((sum,v,i)=>sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4),0);
const saturation=c=>1-Math.min(...c)/Math.max(...c);
const hue=c=>c.map(v=>(v-Math.min(...c))/(Math.max(...c)-Math.min(...c)));
for(const [surface,base,brainName,sceneName,rendererName] of [
 ['Native','../../custom_components/pilotsuite_single_action/','native_brain.js','shared_brain_scene.js','brain_anatomy_renderer.js'],
 ['App','../pilotsuite/web/app-panel/','brain-v7.js','brain-scene-v5.js','brain-anatomy-renderer-v1.js']
]){
 const brain=read(base+brainName),scene=read(base+sceneName),renderer=read(base+rendererName);
 const timers=part(renderer,'  let activeSlots=new Set()','  doc.addEventListener(');
 const setters=part(renderer,'      setActiveSlots(slots){','      hide(){');
 const preflight=part(renderer,'        const selectedPresent=','        const ratio=');
 const paint=part(renderer,'          for(const row of ranges){','            gl.drawElements(');
 const palette=JSON.parse(read(base+'brain-anatomy-segments-v1.json')).map(row=>rgb(row.color));
 const bg=rgb(brain.match(/\.brain-figure\{[^}]*?background:(#[a-f0-9]{6})/)[1]);
 // Evaluate the scalar light model from the fragment shader at fixed incidences.
 const light=new Function('present','d','return '+part(renderer,'vec3 color=baseColor*(',');').slice('vec3 color=baseColor*('.length));
 const shaded=({tint,present},d)=>tint.map(v=>Math.min(1,v*light(present,d)));
 const Scene=new Function('return class {'+part(scene,'  refreshAnatomicalPresence() {','  setAnatomicalPalette(')+'}')();
 function fixture(selected=null,reduced=false){
  const pending=new Set();let time=0;
  const win={matchMedia:()=>({matches:reduced}),performance:{now:()=>time},
   setTimeout(fn,ms){assert.equal(ms,125);pending.add(fn);return fn},clearTimeout:fn=>pending.delete(fn)};
  const slots=Array.from({length:13},(_,i)=>['binary_sensor.zone_'+i,i]);
  const renderer=new Function('win','selected','assignedSlots',
   'const closed=false,atlas=null,doc={hidden:false},stage={isConnected:true,ownerDocument:doc},canvas={hidden:false,isConnected:true,ownerDocument:doc,parentElement:stage},admitted=()=>true,lost=()=>{throw Error("unexpected valid-lease retirement")};'+timers+
   'lastDraw=[];render=()=>{schedule();return true};return {'+setters+
   'sample(row){const ranges=[row],baseColor={},presenceUniform={},overviewProofUniform={},out={present:false};'+preflight+
   'const gl={uniform1i(k,v){out.present=!!v},uniform3f(k,...v){out.tint=v},uniform1f(k,v){if(v!==0)throw Error("legacy/selected overview proof must be zero")}};'+paint+'}return out}}')(
    win,selected,new Set(selected?[]:slots.map(([,i])=>i)));
  const rows=new Map(slots.map(([key])=>[key,{pin:{dataset:{brainKey:key},toggleAttribute(){},setAttribute(k,v){this[k]=v}},occupancy:{dataset:{}}}]));
  const model=Object.assign(new Scene(),{anatomyRenderer:renderer,anatomyPresenceSlots:new Map(slots),anatomyMini:!!selected,
   scope:{spatialOverview:!selected,nodes:[...rows.values()].map(row=>({button:row.pin}))}});
  // This shader fixture accepts no real off→on transition. Keep the existing
  // steady-color assertions isolated from the independently tested local cue.
  const presenceArrival={update(pin,was,state){assert.notEqual(was==='off'&&state==='on',true,'separate arrival lifecycle test');}};
  const refresh=new Function('overviewRows','scene','status','latestStates','presenceArrival',
   part(brain,'  function refreshOverviewPresence(){','  function timerActive(')+'refreshOverviewPresence();');
  const status={},key=slots[7][0],row=rows.get(key);
  return {model,pending,row,status,key,update:state=>refresh(rows,model,status,{[key]:state},presenceArrival),
   all:()=>refresh(rows,model,status,Object.fromEntries(slots.map(([entity_id])=>[entity_id,{entity_id,state:'on',attributes:{}}])),presenceArrival),
   paint:(slot,ms)=>{time=ms;return renderer.sample({slot,rgb:palette[slot]})},
   samples:(slot=7)=>[600,1800,3000].map(ms=>{time=ms;return +(renderer.sample({slot,rgb:palette[slot]}).tint[0]/palette[slot][0]).toFixed(4)})};
 }
 for(const reduced of [false,true]){
  test(surface+' 13 zones: confirmed presence is steady and local, reduced='+reduced,()=>{
   const x=fixture(null,reduced);
   x.update({entity_id:x.key,state:'on',attributes:{}});
   assert.equal(x.row.pin['aria-description'],'Anwesend');assert.equal(x.status.textContent,'1 anwesend · 0 nicht anwesend · 12 unbekannt');
   const on=x.paint(7,600);assert.deepEqual(x.paint(7,1800),on);assert.deepEqual(x.paint(7,3000),on);
   assert(saturation(on.tint)-saturation(palette[7])>=.05);assert.equal(x.pending.size,0);
   for(let slot=0;slot<13;slot++)if(slot!==7)assert.deepEqual(x.samples(slot),[1,1,1]);
   x.model.setSelectedCurrentPath(true);assert.equal(x.pending.size,0);
  });
  test(surface+' selected path retains bounded motion and stops on withdrawal, reduced='+reduced,()=>{
   const x=fixture({slot:7},reduced);x.update({entity_id:x.key,state:'on',attributes:{}});
   assert.deepEqual(x.samples(),[1,1,1]);x.model.setSelectedCurrentPath(true);
   assert.deepEqual(x.samples(),reduced?[1.12,1.12,1.12]:[1.22,1.04,1.22]);
   assert.equal(x.pending.size,reduced?0:1);x.model.setSelectedCurrentPath(false);
   assert.equal(x.pending.size,0);assert.deepEqual(x.samples(),[1,1,1]);
  });
 }
 test(surface+' all 13 real colors keep hue and contrast, distinct from reduced-motion active paths',()=>{
  const x=fixture(),reduced=fixture(null,true);x.all();reduced.all();
  const unique=new Set();
  for(let slot=0;slot<13;slot++){
   const base=palette[slot],on=x.paint(slot,600),selected=fixture({slot},true);
   selected.model.setSelectedCurrentPath(true);const activity=selected.paint(slot,600);
   assert.deepEqual(x.paint(slot,1800),on);assert.deepEqual(reduced.paint(slot,600),on);
   assert.notDeepEqual(on.tint,activity.tint,'presence must differ from a stationary path');
   assert(on.tint.every(v=>v>=0&&v<=1));assert(saturation(on.tint)-saturation(base)>=.05,'saturation '+slot);
   assert(hue(base).every((v,i)=>Math.abs(v-hue(on.tint)[i])<1e-6),'assigned hue '+slot);
   assert(Math.max(...on.tint)<=Math.max(...base));unique.add(on.tint.join(','));
   assert.deepEqual(activity.tint,base.map(v=>v*1.12));assert.equal(selected.pending.size,0);
   for(const d of [0,.25,.5,.75,1]){
    const rendered=shaded(on,d),running=shaded(activity,d),off=shaded({tint:base,present:false},d);
    assert((lum(rendered)+.05)/(lum(bg)+.05)>=3,'background contrast '+slot);
    assert(saturation(rendered)>saturation(off)&&saturation(rendered)>saturation(running),'distinct '+slot);
   }
  }
  assert.equal(unique.size,13);assert.equal(x.pending.size,0);assert.equal(reduced.pending.size,0);
  assert.deepEqual(x.paint(13,600),{tint:palette[13],present:false});
 });
 test(surface+' lost, foreign, restored, assumed or off observations have neutral segments and explicit labels',()=>{
  const x=fixture(),on={entity_id:x.key,state:'on',attributes:{}};
  for(const next of [undefined,{...on,entity_id:'binary_sensor.other'},{...on,state:'unknown'},{...on,state:'unavailable'},
   {...on,attributes:{restored:true}},{...on,attributes:{assumed_state:true}},{...on,state:'off'}]){
   x.update(on);x.update(next);const label=next?.state==='off'?'Nicht anwesend':'Anwesenheit unbekannt';
   assert.equal(x.row.pin['aria-description'],label);assert.equal(x.row.occupancy.textContent,label);
   assert.deepEqual(x.samples(),[1,1,1]);assert.equal(x.pending.size,0);
  }
 });
 test(surface+' legend distinguishes steady segments from current path markers',()=>{
  assert(brain.includes('Kräftigere Farbe = Anwesenheit gemeldet.'));
  assert(brain.includes('Eine kräftigere Segmentfarbe zeigt gemeldete Anwesenheit. Ein umrandeter Zonenpunkt zeigt einen belegten laufenden Pfad.'));
  assert(!brain.includes('Pulsieren zeigt gemeldete Zonenanwesenheit'));
 });
}
