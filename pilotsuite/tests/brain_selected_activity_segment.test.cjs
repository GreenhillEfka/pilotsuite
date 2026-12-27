'use strict';
// Source-level executable regression against both packaged render paths. The
// genuine stock activity/GL journey remains a separate runtime acceptance.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'../..');
const excerpt=(src,a,b)=>{const start=src.indexOf(a),end=src.indexOf(b,start);assert(start>=0&&end>start,'missing exact selected segment source');return src.slice(start,end);};
const anchor='binary_sensor.fixture';
for(const [surface,brainFile,sceneFile,rendererFile] of [
 ['Native','custom_components/pilotsuite_single_action/native_brain.js','custom_components/pilotsuite_single_action/shared_brain_scene.js','custom_components/pilotsuite_single_action/brain_anatomy_renderer.js'],
 ['App','pilotsuite/pilotsuite/web/app-panel/brain-v7.js','pilotsuite/pilotsuite/web/app-panel/brain-scene-v5.js','pilotsuite/pilotsuite/web/app-panel/brain-anatomy-renderer-v1.js']
]){
 const brain=fs.readFileSync(path.join(repo,brainFile),'utf8'),scene=fs.readFileSync(path.join(repo,sceneFile),'utf8'),renderer=fs.readFileSync(path.join(repo,rendererFile),'utf8');
 test(surface+' exact selected renderer activates only its validated single segment, never another or a neutral mesh',()=>{
  const methods=excerpt(renderer,'      setActiveSlots(slots){','      hide(){');
  const guard=excerpt(renderer,'  const ensureCurrent=','  const canPaint=');
  const lease='const closed=false,admitted=()=>true,lost=()=>{throw Error("unexpected valid-lease retirement")};';
  const build=(selected,assignedSlots=[])=>{let draws=0;const api=new Function('selected','assignedSlots','refreshPulse',lease+guard+'let activeSlots=new Set();return {methods:{'+methods+'},active:()=>[...activeSlots]};')(selected,new Set(assignedSlots),()=>draws++);return {...api,draws:()=>draws};};
  const owned=build({slot:7});assert.equal(typeof owned.methods.setSelectedActive,'function');owned.methods.setSelectedActive(true);assert.deepEqual(owned.active(),[7]);assert.equal(owned.draws(),1);
  owned.methods.setSelectedActive(true);assert.equal(owned.draws(),1);
  owned.methods.setSelectedActive(false);assert.deepEqual(owned.active(),[]);assert.equal(owned.draws(),2);
  owned.methods.setSelectedActive('true');assert.deepEqual(owned.active(),[]);assert.equal(owned.draws(),2);
  const overview=build(null,[3,4]);overview.methods.setActiveSlots([3,16]);assert.deepEqual(overview.active(),[3]);overview.methods.setSelectedActive(true);assert.deepEqual(overview.active(),[3]);assert.equal(overview.draws(),1);
  const neutral=build(null);neutral.methods.setSelectedActive(true);assert.deepEqual(neutral.active(),[]);assert.equal(neutral.draws(),0);
 });
 test(surface+' exact scene routes selected current proof to selected underlay only',()=>{
  const methods=excerpt(scene,'  setSelectedCurrentPath(active) {','  setZonePresence(key, state) {');
  const call=new Function('return ({'+methods+'}).setSelectedCurrentPath;')(),values=[];
  const selected={scope:{spatialOverview:false},anatomyMini:true,anatomyRenderer:{setSelectedActive:v=>values.push(v)}};
  call.call(selected,true);call.call(selected,false);call.call(selected,1);assert.deepEqual(values,[true,false,false]);
  for(const scope of [{spatialOverview:true},null])call.call({...selected,scope},true);
  call.call({...selected,anatomyMini:false},true);call.call({...selected,anatomyRenderer:null},true);assert.deepEqual(values,[true,false,false]);
 });
 test(surface+' selected segment proof requires exact current mapped binding and is fed only by pruned current path or time-bounded exact scoped observed receipt',()=>{
  const body=excerpt(brain,'  function paintSelectedSegmentProof(','  function resetActivePaths(){');
  const run=(opts={})=>{const values=[],scene={setSelectedCurrentPath:v=>values.push(v)},view={dataset:{brainLevel:opts.level??'zone'},isConnected:opts.connected!==false,hidden:opts.hidden===true},zone={key:anchor},miniAnatomy=opts.binding===null?null:{anchor:opts.owner??anchor,presentation:{selectedVisualId:opts.visual===false?null:'registry:'+'a'.repeat(32),segmentOnly:opts.segmentOnly===true},current:()=>opts.current!==false};new Function('scene','view','zone','miniAnatomy','active',body+'paintSelectedSegmentProof(active);')(scene,view,zone,miniAnatomy,opts.active!==false);return values;};
  assert.deepEqual(run(),[true]);for(const opts of [{active:false},{level:'sensor'},{connected:false},{hidden:true},{segmentOnly:true},{owner:'binary_sensor.foreign'},{visual:false},{current:false},{binding:null}])assert.deepEqual(run(opts),[false]);
  const refresh=excerpt(brain,'  function refreshActivePaths(){','    const message={loading:');
  assert(refresh.indexOf('activePaths=activePaths.filter')<refresh.indexOf('paintSelectedSegmentProof(showCue||scopedCue)'));assert.match(refresh,/const showCue=!activeLane\.hidden&&!!activePaths\.length/);
  const scope=excerpt(refresh,'    const scopedCue=','    paintSelectedSegmentProof(');
  const pulse=(r,opts={})=>new Function('activeLane','receipt','zone','performance',scope+'return scopedCue;')({hidden:opts.hidden===true},r,{key:anchor},{now:()=>opts.time??100});
  const proof={anchor,scopedObserved:true,live:true,run:{},until:500};assert.equal(pulse(proof),true);
  for(const [r,opts] of [[proof,{hidden:true}],[proof,{time:500}],[{...proof,anchor:'binary_sensor.foreign'},{}],[{...proof,live:false},{}],[{...proof,scopedObserved:false},{}],[{...proof,run:null},{}],[null,{}]])assert.equal(pulse(r,opts),false);
  const reset=excerpt(brain,'  function resetActivePaths(){','  // These local markers');assert.match(reset,/setSelectedCurrentPath(?:\?\.)?\(false\)/);
  const ready=excerpt(brain,'  function restoreMiniAnatomy(deviceReturn=null){','  const denseScopeCurrentForInventory=');
  assert.match(ready,/if\(result==='ready'\)\{[^\n]*refreshActivePaths\(\)/);
  assert.match(renderer,/const canPulse=\(\)=>canPaint\(\)&&!prefersReduced\(\)/);
 });
}
