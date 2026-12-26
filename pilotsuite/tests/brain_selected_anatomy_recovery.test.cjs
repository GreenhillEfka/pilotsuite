'use strict';const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{test}=require('node:test');
const normalize=value=>JSON.parse(JSON.stringify(value));
const anchor='binary_sensor.fixture',other='binary_sensor.other',id='registry:'+'a'.repeat(32),otherId='registry:'+'b'.repeat(32),instance='e'.repeat(64),color='#123456',revision='c'.repeat(64);
const base=path.resolve(__dirname,'../..');
for(const [surface,file,brainFile,sceneFile] of [['Native','custom_components/pilotsuite_single_action/zone.js','custom_components/pilotsuite_single_action/native_brain.js','custom_components/pilotsuite_single_action/shared_brain_scene.js'],['App','pilotsuite/pilotsuite/web/app-panel/zone-v27.js','pilotsuite/pilotsuite/web/app-panel/brain-v7.js','pilotsuite/pilotsuite/web/app-panel/brain-scene-v5.js']]){
 const raw=fs.readFileSync(path.join(base,file),'utf8'),brain=fs.readFileSync(path.join(base,brainFile),'utf8'),scene=fs.readFileSync(path.join(base,sceneFile),'utf8');
 const excerpt=(src,a,b)=>{const start=src.indexOf(a),end=src.indexOf(b,start);assert(start>=0&&end>start);return src.slice(start,end);};
 const selected=new Function(excerpt(raw,'function psSelectedBrainAnatomy(','class PilotSuiteAction')+'return psSelectedBrainAnatomy;')();
 const record={meshRevision:'fixture',assignments:[[id,3],[otherId,4]]},zones=[{anchor,name:'Fixture',visual_id:id},{anchor:other,name:'Andere',visual_id:otherId}];
 const prior={visualIds:[id,otherId],record,palette:[[anchor,color],[other,'#654321']],presenceSlots:[[anchor,3],[other,4]],source:'browser',revision:null,overviewCurrent:()=>true};
 const data={zones,visual_instance_id:instance},scope={visual_id:id,visual_instance_id:instance};
 test(surface+' recovered exact same overview and selected identity handoff, cold session is explicit',()=>{
  const expected={record,selectedVisualId:id,selectedColor:color,source:'browser',revision:null};
  assert.deepEqual(normalize(selected(data,scope,anchor,prior,()=>true)),expected);
  assert.deepEqual(normalize(selected({zones},{visual_id:id},anchor,{...prior,source:'browser-session'},()=>true)),{...expected,source:'browser-session'});
  for(const [d,s,key,p,current] of [[data,{...scope,visual_id:otherId},anchor,prior,()=>true],[data,{...scope,visual_instance_id:'f'.repeat(64)},anchor,prior,()=>true],[{zones},scope,anchor,prior,()=>true],[{zones},{visual_id:id},anchor,prior,()=>true],[data,scope,other,prior,()=>true],[data,scope,anchor,{...prior,overviewCurrent:()=>false},()=>true],[data,scope,anchor,prior,()=>false],[{...data,zones:[...zones,zones[0]]},scope,anchor,prior,()=>true],[data,scope,anchor,{...prior,presenceSlots:[[anchor,13],[other,4]]},()=>true],[data,{...scope,visual_slot_mapping:{}},anchor,prior,()=>true]])assert.equal(selected(d,s,key,p,current),null);
  const envelope={schema:'pilotsuite/anatomy-shared/1',scope:instance,status:'ready',revision,record:{meshRevision:'fixture',assignments:[[id,3]]}};
  const shared={...prior,source:'shared',revision};assert.deepEqual(normalize(selected({...data,visual_slot_mapping:{}},{...scope,visual_slot_mapping:envelope},anchor,shared,()=>true)),{...expected,source:'shared',revision});
  assert.equal(selected({...data,visual_slot_mapping:{}},{...scope,visual_slot_mapping:{...envelope,revision:'d'.repeat(64)}},anchor,shared,()=>true),null);
 });
 test(surface+' actual overview callback retains an actor/registry completion witness across legitimate drill only',async()=>{
  const ordinary=excerpt(raw,'  async showNativeBrain(','  async showBrainSensorDetail(');
  const body=excerpt(ordinary,'        prepareAnatomy:async({signal,isCurrent})=>{','        mountSceneCard:');
  assert.match(body,/overviewCurrent=\(\)=>pathAuthority\(\).*nativeZoneMenuRegistry/);
  let authority=true,epoch=0,registry=0,visible=true,cold=false,calls=0;const controller=new AbortController();
  const producer=excerpt(raw,'async function psAttachVolumeAtlasRoster(','function psSelectedBrainAnatomy(');
  const run=new Function('env',`${producer}\nlet anatomyEpoch=0,anatomyOverview=null;const data=env.data,pathAuthority=()=>env.authority(),nativeConnection={connected:true},get=this;
   const make={${body}};return {call:make.prepareAnatomy.bind(this),get:()=>anatomyOverview,retire:()=>{anatomyEpoch++;}};`);
  const host={get nativeZoneMenuRegistry(){return registry;},async prepareNativeAnatomy(_data,current){calls++;assert.equal(current(),true);return cold?null:prior;},async prepareBorrowedTransientAnatomy(_data,current){calls++;assert.equal(current(),true);return {presentation:{...prior,source:'browser-session'}};}};
  const env={data,authority:()=>authority};const scope=run.call(host,env);const actual=await scope.call({signal:controller.signal,isCurrent:()=>visible});assert(actual&&actual.overviewCurrent());assert.equal(actual.volumeAtlasRequired,true);assert.equal(actual.volumeAtlasToken,undefined);assert.equal(scope.get(),actual);assert.equal(calls,1);
  visible=false;controller.abort();assert.equal(actual.overviewCurrent(),true,'completed owner witness survives normal overview view retirement');registry++;assert.equal(actual.overviewCurrent(),false);
  registry=0;authority=false;assert.equal(actual.overviewCurrent(),false);authority=true;scope.retire();assert.equal(actual.overviewCurrent(),false);
  cold=true;visible=true;const c=new AbortController(),transient=run.call(host,{...env,data:{zones}});const result=await transient.call({signal:c.signal,isCurrent:()=>visible});assert.equal(result.source,'browser-session');assert.equal(calls,3);
  assert.match(ordinary,/const selectedAnatomy=psSelectedBrainAnatomy\(data,zone,anchor,anatomyOverview,selectedCurrent\);\s*if\(selectedAnatomy\)brain\.showZoneAnatomy\?\.\(selectedAnatomy,selectedCurrent\)/);
  assert.match(ordinary,/const selectedCurrent=\(\)=>originalCurrent\(\)&&pathAuthority\(\)&&registryGeneration===/);
 });
 test(surface+' recovered renderer exact scoped selection and same-key retention guards',()=>{
  const match=new Function(excerpt(brain,'export function brainSelectedAnatomyMatches(','function brainCurrentPathPairs(').replace('export function','function')+'return brainSelectedAnatomyMatches;')();
  const exact=selected(data,scope,anchor,prior,()=>true);assert(match(prior,exact,anchor));assert.equal(match(prior,{...exact,selectedVisualId:otherId},anchor),false);
  const methods=excerpt(scene,'  setScope(letter,','  scopeLayout(width)');
  const setScope=new Function('BRAIN_SCOPE_HOME','BRAIN_CAMERA_HOME','svgObject','return ({'+methods+'}).setScope;')({}, {},()=>({setAttribute(){}}));
  const pose={yaw:23,pitch:9,distance:4},renderer={},load={};
  const build=({mini=true,spatial=false,stage=true}={})=>({scope:{spatialOverview:spatial},stage:{dataset:stage?{anatomyMini:'true'}:{}},anatomyMini:mini,anatomyRenderer:renderer,anatomyLoad:load,camera:{...pose},layer:{replaceChildren(){}},regions:{children:[]},cancelFlight(){},cancelGesture(){},draw(){},setAnatomicalSurface(flag){assert.equal(flag,false);this.anatomyRenderer=null;this.anatomyLoad=null;}});
  const same=build();setScope.call(same,null,false,false,false,null,null,true);assert.equal(same.anatomyRenderer,renderer);assert.equal(same.anatomyLoad,load);assert.deepEqual(same.camera,pose);
  for(const [opts,reset,keep] of [[{},false,false],[{mini:false},false,true],[{spatial:true},false,true],[{stage:false},false,true],[{},true,true]]){const changed=build(opts);setScope.call(changed,null,reset,false,false,null,null,keep);assert.equal(changed.anatomyRenderer,null);assert.equal(changed.anatomyLoad,null);}
 });
}
test('classic standalone scene is exact canonical source without module export',()=>{const source=fs.readFileSync(path.join(base,'custom_components/pilotsuite_single_action/shared_brain_scene.js'),'utf8'),classic=fs.readFileSync(path.join(base,'pilotsuite/pilotsuite/web/brain-scene.js'),'utf8');assert(source.endsWith('\nexport {BrainScene,brainZoneColors};\n'));assert.equal(classic,source.slice(0,-'\nexport {BrainScene,brainZoneColors};\n'.length));});
