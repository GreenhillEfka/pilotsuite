'use strict';
// Executable exact source contracts for the selected ongoing path, not a
// browser or a generic automation-running/physical-effect claim.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const excerpt=(s,a,b)=>{const first=s.indexOf(a),last=s.indexOf(b,first);assert(first>=0&&last>first);return s.slice(first,last);};
const anchor='binary_sensor.anchor',rule='automation.fixture',timer='timer.fixture',output='light.fixture';
const now=Date.parse('2026-12-26T00:00:05.000Z'),reported='2026-12-26T00:00:02.123456+00:00',due='2026-12-26T00:02:00+00:00';
const current={
 [rule]:{entity_id:rule,state:'on',last_changed:'2026-12-26T00:00:01.100Z',last_updated:'2026-12-26T00:00:02.123Z',context:{id:'rule-start'},attributes:{id:'fixture',current:1}},
 [timer]:{entity_id:timer,state:'active',last_updated:'2026-12-26T00:00:02.123Z',context:{id:'run'},attributes:{finishes_at:due}},
 [output]:{entity_id:output,state:'on',last_updated:'2026-12-26T00:00:02.123Z',context:{id:'run'},attributes:{}}
};
const receipt={input:anchor,rule,timer,light:output,finishes_at:due,timer_updated:reported,light_updated:reported,timer_context:'run',light_context:'run',waiting:true};
class Clock extends Date{static now(){return now;}}
const clock=Clock;
for(const [surface,file] of [['Native','custom_components/pilotsuite_single_action/native_brain.js'],['App','pilotsuite/pilotsuite/web/app-panel/brain-v7.js']]){
 const s=fs.readFileSync(path.join(root,file),'utf8');
 const helpers=excerpt(s,'function brainStrictPathState(','export function brainTimerRemaining('),markers=excerpt(s,'  const snapshotMarker=state=>[','  const clearOnHidden='),timerActive=excerpt(s,'  function timerActive(key){','  const timerTime='),
  admission=excerpt(s,'      const knownRules=new Set(rules.map(rule=>rule.entity)),seen=new Set();','      activePathsStartup=startup;'),
  pruneBody=excerpt(s.slice(s.indexOf('  function refreshActivePaths(){')),'    const now=Date.now()','    if(activePathStatus==='),
  pairs=excerpt(s,'function brainCurrentPathPairs(paths,selected){','// One presentation channel');
 const admit=(states=current,row=receipt)=>new Function('latestStates','rows','rules','anchor','Date','performance','exactPassiveTimerIdentity','passiveTimerIdentities',helpers+markers+'let activePaths=[];'+admission+'return activePaths;')(states,[row],[{entity:rule}],anchor,clock,{now:()=>1000},()=>null,null);
 const prune=(states,accepted)=>new Function('latestStates','activePaths','activePathsLease','activePathsDeadline','activePathsStartup','Date','performance','selected',helpers+markers+timerActive+pruneBody+pairs+'return {activePaths,pairs:[...brainCurrentPathPairs(activePaths,selected)].map(JSON.parse)};')(states,accepted,now+15000,16000,true,clock,{now:()=>1000},null);
 test(surface+' whole ongoing path withdraws irreversibly on uncertain or changed rule interval, even if timer/output stay active',()=>{
  const accepted=admit();assert.equal(accepted.length,1);
  assert.equal(prune(current,accepted).pairs.length,3);
  const original=current[rule];
  for(const sample of [undefined,{...original,state:'off'},{...original,state:'unknown'},{...original,state:'unavailable'},
    {...original,entity_id:'automation.other'},{...original,last_changed:null},{...original,last_changed:'2026-12-26T00:00:03.200Z'},
    {...original,attributes:{...original.attributes,id:'replacement'}},{...original,attributes:{...original.attributes,restored:null}},
    {...original,attributes:{...original.attributes,assumed_state:'false'}}]){
    const cleared=prune({...current,[rule]:sample},accepted);assert.deepEqual(cleared.activePaths,[],JSON.stringify(sample));assert.deepEqual(cleared.pairs,[]);
    assert.deepEqual(prune(current,cleared.activePaths).pairs,[],'stream alone must not revive discarded proof');
  }
 });
 test(surface+' fresh rule must predate actual timer report; a late receipt from previous enabled interval is not accepted',()=>{
  assert.equal(admit().length,1);
  const original=current[rule];
  for(const sample of [undefined,{...original,state:'off'},{...original,state:'unavailable'},{...original,last_changed:undefined},
    {...original,last_changed:'2026-12-26T00:00:02.123Z'},{...original,last_changed:'2026-12-26T00:00:03.000Z'}])
    assert.deepEqual(admit({...current,[rule]:sample}),[],JSON.stringify(sample));
  assert.deepEqual(admit(current,{...receipt,timer_updated:undefined}),[]);
  // Existing local ticket-private minimal rule state can omit native id;
  // the admitted actor/scope/registry checks are separate from this renderer.
  assert.equal(admit({...current,[rule]:{...original,attributes:{}}}).length,1);
 });
 test(surface+' stock running-count completion/attribute churn does not end a still-proven timer/output path',()=>{
  const accepted=admit();assert.equal(accepted.length,1);
  const completed={...current[rule],attributes:{...current[rule].attributes,current:0},last_updated:'2026-12-26T00:00:04.500Z',context:{id:'rule-report'}};
  const continuing=prune({...current,[rule]:completed},accepted);
  assert.deepEqual(continuing.pairs,[[anchor,rule],[rule,timer],[rule,output]]);
  assert.equal(continuing.activePaths[0].waiting,false,'zero native runs only retires the waiting hint');
  const mapper=excerpt(s,'  function syncLiveTimerMap(){','      if(!canMap||baseKeys.has(path.timer)');
  assert.doesNotMatch(mapper,/sameMarker\(path\.ruleMarker,ruleState\)/,'the timer node must share the same stable enabled-interval witness, not volatile last_updated');
  assert.deepEqual(prune({...current,[output]:{...current[output],context:{id:'manual'}}},accepted).pairs,[]);
 });

 const dir=path.dirname(file),zoneName=surface==='Native'?'zone.js':'zone-v27.js',sceneName=surface==='Native'?'shared_brain_scene.js':'brain-scene-v5.js',
  rendererName=surface==='Native'?'brain_anatomy_renderer.js':'brain-anatomy-renderer-v1.js';
 // Exact selected-surface path paint chain, with inert slot recorder. This
 // does not claim a browser or a WebGL pixel.
 const ownerAdapter=fs.readFileSync(path.join(root,dir,zoneName),'utf8'),sceneSource=fs.readFileSync(path.join(root,dir,sceneName),'utf8'),
  rendererSource=fs.readFileSync(path.join(root,dir,rendererName),'utf8');
 const adapt=new Function('return ({'+excerpt(ownerAdapter,'  currentBrainActivePaths(paths,states){','  brainTimerEventMarkers(')+'}).currentBrainActivePaths;')();
 const setPath=new Function('return ({'+excerpt(sceneSource,'  setSelectedCurrentPath(active) {','  setZonePresence(key, state) {')+'}).setSelectedCurrentPath;')();
 const selectedSlots=(paths,authorized=true)=>{
  const gl=new Function('selected','refreshPulse','const ensureCurrent=()=>true;let activeSlots=new Set();return {methods:{'+
   excerpt(rendererSource,'      setSelectedActive(active){','      setSelectedPresence(current){')+'},slots:()=>[...activeSlots]};')({slot:4},()=>{});
  const scene={scope:{spatialOverview:false},anatomyMini:true,anatomyRenderer:gl.methods,setSelectedCurrentPath:setPath};
  const paint=excerpt(s,'  function paintSelectedSegmentProof(active){','  // The selected mesh belongs'),
   cue=excerpt(s,'    const showCue=','    stage.toggleAttribute(');
  new Function('scene','view','zone','miniAnatomy','activePaths','activeLane',paint+cue+'paintSelectedSegmentProof(showCue);')(
   scene,{isConnected:true,hidden:false,dataset:{brainLevel:'zone'}},{key:anchor},
   {anchor,presentation:{selectedVisualId:'registry:'+'a'.repeat(32)},current:()=>authorized},paths,{hidden:false});
  return gl.slots();
 };
 test(surface+' timer and output State identity/quality must remain exact for the whole current path and selected slot',()=>{
  const snapshot=adapt([receipt],current),accepted=admit(current,snapshot[0]);
  assert.equal(snapshot.length,1);assert.equal(accepted.length,1);
  const proven=prune(current,structuredClone(accepted));assert.equal(proven.pairs.length,3);
  assert.deepEqual(selectedSlots(proven.activePaths),[4]);assert.deepEqual(selectedSlots(proven.activePaths,false),[]);
  // Existing flags explicitly false preserve a real current path.
  const explicit=structuredClone(current);
  for(const key of [timer,output])Object.assign(explicit[key].attributes,{restored:false,assumed_state:false});
  assert.equal(prune(explicit,structuredClone(accepted)).pairs.length,3);
  for(const [name,key,alter] of [
   ['foreign timer',timer,x=>x.entity_id='timer.foreign'],
   ['missing timer identity',timer,x=>delete x.entity_id],
   ['foreign output',output,x=>x.entity_id='light.foreign'],
   ['missing output identity',output,x=>delete x.entity_id],
   ['missing output attributes',output,x=>delete x.attributes],
   ['untyped restored timer',timer,x=>x.attributes.restored=null],
   ['untyped assumed output',output,x=>x.attributes.assumed_state=''],
   ['restored timer',timer,x=>x.attributes.restored=true],
   ['assumed output',output,x=>x.attributes.assumed_state=true]
  ]){
   const next=structuredClone(current);alter(next[key]);
   // Neither an already accepted receipt nor a fresh server receipt with
   // matching context/timestamp can keep active paint on an invalid State.
   const fresh=adapt([receipt],next).flatMap(row=>admit(next,row));
   for(const candidate of [structuredClone(accepted),fresh]){
    const cleared=prune(next,candidate);
    assert.deepEqual(cleared.activePaths,[],name);assert.deepEqual(cleared.pairs,[],name);
    assert.deepEqual(selectedSlots(cleared.activePaths),[],name);
    const stillClear=prune(current,cleared.activePaths);
    assert.deepEqual(stillClear.pairs,[],name+' must not revive from State alone');
    assert.deepEqual(selectedSlots(stillClear.activePaths),[]);
   }
  }
  assert.deepEqual(selectedSlots(prune(current,admit()).activePaths),[4],'genuine fresh matching proof remains eligible');
 });
 // Exact existing startup/current lease, callback and selected slot chain.
 // The clocks are inert source controls; no real rule, browser, GL or device.
 const clockFixture=(duration=115000,empty=false)=>{
  let wall=now,mono=1000,serial=0;const pending=new Map(),delays=[];
  class TrialClock extends Date{static now(){return wall;}}
  const performance={now:()=>mono},finish=new Date(now+duration).toISOString();
  const states=structuredClone(current);states[timer].attributes.finishes_at=finish;
  const row={...receipt,finishes_at:finish};
  const paint=excerpt(s,'  function paintSelectedSegmentProof(','  // The selected mesh belongs');
  const refresh=excerpt(s,'  function refreshActivePaths(){','    if(showCue){');
  const scheduling=excerpt(s,"    const expires=activePathStatus==='snapshot'||activePathStatus==='empty'?","  let focusedStep=null;");
  const show=excerpt(s,'    showActivePaths(anchor,rows,','    clearActivePaths(){').trim().replace(/,$/,'');
  const slot=new Function('selected','const ensureCurrent=()=>true,refreshPulse=()=>{};let activeSlots=new Set();return {methods:{'+
   excerpt(rendererSource,'      setSelectedActive(active){','      setSelectedPresence(current){')+'},slots:()=>[...activeSlots]};')({slot:4});
  const scene={scope:{spatialOverview:false},anatomyMini:true,anatomyRenderer:slot.methods,setSelectedCurrentPath:setPath};
  const make=new Function('latestStates','rules','zone','doc','view','miniAnatomy','scene','Date','performance','setTimeout','clearTimeout',
   helpers+markers+timerActive+pairs+paint+
   'let activePaths=[],activePathsLease=0,activePathsDeadline=0,activePathStatus="unavailable",activePathsStartup=false,activePathsScheduledFor=null,activePathsTimeout=null;const receipt=null,observePaths=true,selectedSensor=null,activeLane={hidden:false},stage={toggleAttribute(){}},setHidden=(x,v)=>x.hidden=v;const exactPassiveTimerIdentity=()=>null,passiveTimerIdentities=null,resetActivePaths=()=>{throw Error("unexpected invalid receipt")};'+
   refresh+scheduling+'function highlight(){refreshActivePaths();} const show=({'+show+'}).showActivePaths;return {show,refresh:highlight,status:()=>activePathStatus,paths:()=>activePaths,pairs:()=>[...brainCurrentPathPairs(activePaths,null)].map(JSON.parse)};');
  const f=make(states,[{entity:rule}],{key:anchor},{hidden:false},{isConnected:true,hidden:false,dataset:{brainLevel:'zone'}},{anchor,presentation:{selectedVisualId:'registry:'+'a'.repeat(32)},current:()=>true},scene,TrialClock,performance,
   (fn,ms)=>{delays.push(ms);pending.set(++serial,fn);return serial;},id=>pending.delete(id));
  const publish=()=>f.show(anchor,empty?[]:[row],{startup:true,snapshotHadPaths:!empty});
  assert.equal(publish(),true);assert.equal(pending.size,1);
  return {...f,publish,slot:slot.slots,delays,pending,advance(monoMs,wallMs){mono+=monoMs;wall+=wallMs;},fire(){
   assert.equal(pending.size,1);const [id,fn]=pending.entries().next().value;pending.delete(id);fn();
  }};
 };
 const clearClock=f=>{assert.deepEqual(f.paths(),[]);assert.deepEqual(f.pairs(),[]);assert.deepEqual(f.slot(),[]);assert.equal(f.status(),'expired');assert.equal(f.pending.size,0);};
 const validClock=f=>{assert.equal(f.paths().length,1);assert.deepEqual(f.pairs(),[[anchor,rule],[rule,timer],[rule,output]]);assert.deepEqual(f.slot(),[4]);assert.equal(f.pending.size,1);};
 test(surface+' selected running proof expires by one monotonic whole-snapshot cutoff, despite wall rollback',()=>{
  const f=clockFixture();validClock(f);assert.deepEqual(f.delays,[15000]);
  f.advance(14999,500);f.refresh();validClock(f);assert.deepEqual(f.delays,[15000],'same receipt does not reset its timer');
  f.advance(1,500);f.fire();clearClock(f);assert.deepEqual(f.delays,[15000],'no stale retry');
  f.advance(1000,-1000);f.refresh();clearClock(f);
  assert.equal(f.publish(),true);validClock(f);
 });
 test(surface+' selected running proof expires at its shorter admitted HA timer horizon despite wall rollback',()=>{
  const f=clockFixture(4000);validClock(f);assert.deepEqual(f.delays,[4000]);
  f.advance(4000,1000);f.fire();clearClock(f);assert.deepEqual(f.delays,[4000]);
  f.advance(100,-100);f.refresh();clearClock(f);
 });
 test(surface+' selected empty snapshot expires monotonically without inventing a running path',()=>{
  const f=clockFixture(115000,true);assert.equal(f.status(),'empty');assert.deepEqual(f.paths(),[]);assert.deepEqual(f.slot(),[]);assert.deepEqual(f.delays,[15000]);
  f.advance(15000,1000);f.fire();clearClock(f);assert.deepEqual(f.delays,[15000]);
 });
 test(surface+' selected ordinary expiry and forward wall jump still respect the existing absolute HA bound',()=>{
  const ordinary=clockFixture();validClock(ordinary);ordinary.advance(15000,15000);ordinary.fire();clearClock(ordinary);
  const forward=clockFixture(4000);validClock(forward);forward.advance(1000,5000);forward.refresh();clearClock(forward);
  const short=clockFixture(4000);validClock(short);short.advance(4000,4000);short.fire();clearClock(short);
 });
}
