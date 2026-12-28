'use strict';
// Strict disposable actual Core/Recorder evidence only, not a product decoder.
const assert=require('node:assert/strict'),{isDeepStrictEqual:same}=require('node:util');
const identity=Object.freeze({
 anchor:'binary_sensor.direct_fixture_presence',helper:'input_number.direct_afterrun_minutes',
 timer:'timer.direct_afterrun',motion:'binary_sensor.direct_fixture_afterrun_motion',
 entity:'automation.direct_fixture_afterrun_rule',id:'fixture_direct_afterrun',name:'Direct fixture afterrun rule',
 foreign:'binary_sensor.direct_afterrun_foreign'
});
const {anchor,helper,timer,motion,entity,id,name,foreign}=identity;
const base=10,choice=20;
const exact=(v,ks)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const hash=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
const assets=new Map(Object.entries({
 'assets/stock-brain-rule-projection.js':{bytes:27329,sha256:'6315a958047db3676a41e9907f0a51f457a1cde58cd6e586265da54473a2dbb1'},
 'assets/legacy-zone-history.js':{bytes:38793,sha256:'a8cbb924e765d53f21e6bc9efdfabe152f138db387c4b1f83212140f80aacb8e'},
 'assets/app-panel/afterrun-review-v1.js':{bytes:34184,sha256:'87aff6fb454f46b59f26c2c0d646add29b95b70cfea506964741cb8ce46ebc26'}
}));
const begin='{{ seconds }}';
const start=()=>({action:'timer.start',target:{entity_id:timer},data:{duration:{seconds:begin}}});
const expectedRule=()=>({id,alias:name,mode:'restart',
 variables:{base:"{{ states('"+helper+"') | int }}",seconds:"{{ base * 60 + (30 if is_state('"+motion+"', 'on') else 0) }}"},
 triggers:[{trigger:'state',entity_id:anchor,to:'off',id:'away'},{trigger:'state',entity_id:motion,to:'on',id:'pulse'},
  {trigger:'event',event_type:'timer.finished',event_data:{entity_id:timer},id:'done'}],
 actions:[{choose:[{conditions:[{condition:'trigger',id:'away'}],sequence:[start()]},
  {conditions:[{condition:'trigger',id:'done'}],sequence:[{stop:'done'}]}]},
  {if:[{condition:'trigger',id:'pulse'}],then:[start()]}]});
const seedSpec=[
 [anchor,'protocol_test','direct_fixture_presence',['direct_fixture_zone','habitus_zone']],
 [helper,'input_number','direct_afterrun_minutes',['direct_fixture_zone']],
 [timer,'timer','direct_afterrun',['direct_fixture_zone']],
 [motion,'protocol_test','direct_fixture_afterrun_motion',['direct_fixture_zone']],
 [entity,'automation',id,['direct_fixture_zone']],
 [foreign,'protocol_test','direct_afterrun_foreign',[]]
];
function seedEvents(rows){
 return Array.isArray(rows)&&rows.length===3&&rows.every((e,i)=>
  exact(e,['state','at_us','recorder_seconds'])&&e.state===['on','off','on'][i]&&Number.isSafeInteger(e.at_us)&&e.at_us>0&&
  typeof e.recorder_seconds==='number'&&Number.isFinite(e.recorder_seconds)&&e.recorder_seconds>0&&
  Math.round(e.recorder_seconds*1e6)===e.at_us&&
  (!i||e.at_us>rows[i-1].at_us&&e.recorder_seconds>rows[i-1].recorder_seconds))&&
  rows[2].at_us-rows[1].at_us<300*1000000;
}
function validateSeed(seed,area,root){
 assert.equal(root,anchor);
 assert(exact(seed,['rows','events','foreign_events'])&&Array.isArray(seed.rows)&&seed.rows.length===seedSpec.length);
 for(const [i,[entity,platform,uid,labels]] of seedSpec.entries()){
  const row=seed.rows[i];assert(exact(row,['entity','registry','platform','uid','area','labels']));
  assert.deepEqual([row.entity,row.platform,row.uid,row.area,row.labels],[entity,platform,uid,entity===foreign?null:area,labels]);
  assert(/^[a-f0-9]{32}$/.test(row.registry));
 }
 assert.equal(new Set(seed.rows.map(row=>row.registry)).size,seedSpec.length);
 assert(seedEvents(seed.events)&&seedEvents(seed.foreign_events));
 return true;
}
function registry(rows,seed){
 return Array.isArray(rows)&&seed.rows.every(saved=>{
  const matches=rows.filter(r=>r?.entity_id===saved.entity||r?.id===saved.registry),r=matches[0];
  return matches.length===1&&r.entity_id===saved.entity&&r.id===saved.registry&&r.platform===saved.platform&&
   r.unique_id===saved.uid&&r.area_id===saved.area&&r.hidden_by===null&&r.disabled_by===null&&r.device_id===null&&
   r.entity_category===null&&Array.isArray(r.labels)&&same([...r.labels].sort(),saved.labels);
 });
}
const configuredPhase='afterrun-configured',comparePhase='afterrun-compare';
const types=Object.freeze(['automation/config','trace/list','history/history_during_period']);
function historyPacket(r,seed,now){
 const ks=['id','type','entity_ids','start_time','end_time','include_start_time_state','minimal_response','no_attributes','significant_changes_only'];
 if(!exact(r,ks)||!same(r.entity_ids,[anchor])||typeof r.start_time!=='string'||typeof r.end_time!=='string')return false;
 const start=Date.parse(r.start_time),end=Date.parse(r.end_time);
 if(!Number.isFinite(start)||!Number.isFinite(end)||new Date(start).toISOString()!==r.start_time||
    new Date(end).toISOString()!==r.end_time||end-start!==7200000||Math.abs(now-end)>=12000)return false;
 return r.include_start_time_state===true&&r.minimal_response===false&&r.no_attributes===false&&r.significant_changes_only===false&&
  [...seed.events,...seed.foreign_events].every(e=>e.at_us>start*1000&&e.at_us<end*1000&&e.recorder_seconds>start/1000&&e.recorder_seconds<end/1000);
}
function recordedResult(value,seed){
 if(!exact(value,[anchor]))return false;
 const rows=value[anchor];
 // Assert actual compressed native Recorder result against independently captured
 // producer clocks. No product parser, no invented rows or long intervals.
 return Array.isArray(rows)&&rows.length===seed.events.length&&rows.every((r,i)=>{
  const e=seed.events[i];return !!r&&r.s===e.state&&Object.keys(r).every(k=>['s','lu','a','lc','ei','c','lr'].includes(k))&&
   r.lu===e.recorder_seconds&&(!Object.hasOwn(r,'lc')||r.lc===e.recorder_seconds)&&
   (!Object.hasOwn(r,'ei')||r.ei===anchor)&&r.a?.device_class==='occupancy';
 });
}
function reader(seed){
 const wires=new Map();let done=0;
 return {types,wires,get done(){return done;},
  permit(r,raw,phase,proof,seen,now=Date.now()){
   const i=wires.size;
   if(!proof||i>=3||done!==i||r?.type!==types[i]||phase!==(i===2?comparePhase:configuredPhase)||
      !Number.isSafeInteger(r.id)||r.id<=0||seen.has(r.id)||JSON.stringify(r)!==raw)return false;
   if(!(i===0?same(r,{id:r.id,type:types[i],entity_id:entity}):
       i===1?same(r,{id:r.id,type:types[i],domain:'automation',item_id:id}):historyPacket(r,seed,now)))return false;
   wires.set(r.id,i);seen.add(r.id);return true;
  },
  reply(row,phase){
   const i=wires.get(row?.id);
   if(i===undefined||i!==done||phase!==(i===2?comparePhase:configuredPhase)||
      !exact(row,['id','type','success','result'])||row.type!=='result'||row.success!==true)return false;
   if(!(i===0?same(row.result,{config:expectedRule()}):i===1?same(row.result,[]):recordedResult(row.result,seed)))return false;
   done++;return true;
  }
 };
}
function validatePins(dir){
 const fs=require('node:fs'),path=require('node:path');
 const meta=JSON.parse(fs.readFileSync(path.join(dir,'app_asset_identity.json'),'utf8'));
 for(const [asset,pin] of assets){
  const name=asset.slice('assets/'.length),raw=fs.readFileSync(path.join(dir,'web',name));
  assert.deepEqual({bytes:raw.length,sha256:hash(raw)},pin);
  assert.deepEqual(meta.files.filter(row=>row.path===name),[{path:name,...pin}]);
 }
}
function gesture(el,{identity,step}){
 const row=el.closest('li'),section=row?.closest('section.panel.ps-stock-inventory'),doc=el.ownerDocument,parent=el.parentNode,
  box=step===2?el.closest('[data-ps-stock-afterrun-comparison]'):null;
 const rule=row?.querySelector(':scope > strong')?.textContent===identity.name;
 const current=()=>rule&&el.isConnected&&el.ownerDocument===doc&&el.parentNode===parent&&el.closest('li')===row&&
  row.querySelector(':scope > strong')?.textContent===identity.name&&row.closest('section.panel.ps-stock-inventory')===section&&
  section?.isConnected&&el.getClientRects().length>0&&location.hash==='#ps-native-rules'&&
  JSON.stringify(history.state)===JSON.stringify({psNativeRules:{anchor:identity.anchor,section:'rules'}})&&
  (step===1?el.getAttribute('aria-label')==='Konfiguration prüfen · '+identity.name+' ('+identity.entity+')':
   box&&el.closest('[data-ps-stock-afterrun-comparison]')===box&&
    box.querySelector('select[aria-label="Nachlauf-Vergleichswert in Minuten"]')?.value==='20'&&
    el.textContent==='Präsenz-Rückkehrabstände vergleichen (2 Std.)');
 // Read-only pre-click observation in the exact held synthetic target. It
 // does not scroll, click, wait for a different control, or grant anything.
 // A hit in this frame is not proof of actionability at actual dispatch.
 const beforeCompare=()=>{
  const prefix='afterrun-preclick-';
  try{
   if(step!==2||!el.isConnected||el.ownerDocument!==doc||el.parentNode!==parent)return prefix+'not-current';
   const win=doc.defaultView,style=win.getComputedStyle(el),rect=el.getBoundingClientRect();
   if(el.hidden||el.closest('[hidden],[inert],[aria-hidden="true"]')||style.visibility!=='visible'||style.display==='none'||
      ![rect.left,rect.top,rect.right,rect.bottom].every(Number.isFinite)||rect.right<=rect.left||rect.bottom<=rect.top)return prefix+'not-visible';
   if(!current())return prefix+'not-current';
   if(el.disabled||el.matches(':disabled')||el.closest('[aria-disabled="true"]'))return prefix+'disabled';
   const left=Math.max(0,rect.left),top=Math.max(0,rect.top),right=Math.min(win.innerWidth,rect.right),bottom=Math.min(win.innerHeight,rect.bottom);
   if(![left,top,right,bottom].every(Number.isFinite))return prefix+'unavailable';
   if(right<=left||bottom<=top)return prefix+'offscreen';
   const hit=doc.elementFromPoint((left+right)/2,(top+bottom)/2);
   return hit&&(hit===el||el.contains(hit))?prefix+'hit-target':prefix+'other-hit';
  }catch{return prefix+'unavailable';}
 };
 const g={el,current,beforeCompare,hits:0,valid:false,stop:()=>el.removeEventListener('click',observe,true)};
 function observe(e){g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&!el.disabled&&current();}
 el.addEventListener('click',observe,true);return g;
}
// Preserve both failures before the existing asynchronous cleanup can mask
// the primary error. A cleanup-only failure is still a failure.
async function withPreservedFailure(body,cleanup,onBody,onCleanup){
 let failed=false;
 try{return await body();}
 catch(error){failed=true;try{onBody(error);}catch{}throw error;}
 finally{try{await cleanup();}catch(error){try{onCleanup(error);}catch{}if(!failed)throw error;}}
}
module.exports={identity,assets,hash,base,choice,exact,expectedRule,validateSeed,registry,reader,validatePins,gesture,configuredPhase,comparePhase,withPreservedFailure};
