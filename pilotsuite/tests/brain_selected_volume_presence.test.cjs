'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{test}=require('node:test');
const base=path.resolve(__dirname,'../..');
const cut=(s,a,b,start=0)=>{const i=s.indexOf(a,start),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j);};
const anchor='binary_sensor.fixture_zone_4',other='binary_sensor.foreign';
const sample=(state,attributes={device_class:'occupancy'},entity_id=anchor)=>({entity_id,state,attributes});
const states=(row=sample('on'))=>({[anchor]:row});
for(const [surface,dir,brainName,sceneName,rendererName] of [
 ['Native','custom_components/pilotsuite_single_action/','native_brain.js','shared_brain_scene.js','brain_anatomy_renderer.js'],
 ['App','pilotsuite/pilotsuite/web/app-panel/','brain-v7.js','brain-scene-v5.js','brain-anatomy-renderer-v1.js']
]){
 const read=name=>fs.readFileSync(path.join(base,dir,name),'utf8'),brain=read(brainName),sceneSource=read(sceneName),rendererSource=read(rendererName);
 const ranges=JSON.parse(read('brain-anatomy-segments-v1.json')).filter(r=>r.id<13).map(r=>({slot:r.id,start:r.start,count:r.count,rgb:Array.from(Buffer.from(r.color.slice(1),'hex'),x=>x/255)})),row=ranges[4];
 // Actual renderer functions, pinned palette and inert named-uniform recorder.
 // No real geometry/GL pixels, timestamps, camera, Home Assistant or queries.
 const declarations=cut(rendererSource,'  let activeSlots=new Set()','  doc.addEventListener(\'visibilitychange\',refreshPulse);');
 const renderStart=rendererSource.indexOf('render=(camera,width,height,focal)=>{');
 const render=cut(rendererSource,'render=(camera,width,height,focal)=>{','    return {',renderStart);
 const methods=cut(rendererSource,'      draw(camera,width,height,focal){','    };\n  }catch(error)');
 const makeRenderer=new Function('stage','doc','ranges','selected','env',
  'const win=doc.defaultView,canvas=env.canvas,gl=env.gl,admitted=()=>env.admitted,rotation="rotation",lens="lens",pan="pan",modelCenter="modelCenter",modelScaleUniform="modelScale",presenceUniform="present",baseColor="baseColor",center=[0,0,0],modelScale=1,indices=[],atlas=null,overviewProofUniform="overviewCurrentProof";let closed=false,interiorRead=null;const presentation={presenceSlots:ranges.map(r=>["fixture"+r.slot,r.slot])};const destroy=()=>{closed=true;cancelPulse();canvas.hidden=true;},lost=()=>{destroy();};'+
  declarations+render+'return {'+methods+'refreshPulse,active:()=>[...activeSlots]};');
 const sceneMethods=new Function('return ({'+cut(sceneSource,'  refreshAnatomicalPresence() {','  setAnatomicalPalette(').trim().replace(/}\n\n  /g,'},\n\n  ')+'})')();
 function rendererFixture(selected){
  const timers=new Map(),frames=[],current={};let nextTimer=0,sets=0,reduced=false;
  const win={devicePixelRatio:1,performance:{now:()=>600},matchMedia:()=>({matches:reduced}),setTimeout(fn,delay){assert.equal(delay,125);sets++;const id=++nextTimer;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id)};
  const doc={hidden:false,visibilityState:'visible',defaultView:win},stage={ownerDocument:doc,isConnected:true,hidden:false,dataset:{anatomyMini:'true',anatomyUnderlay:'true'}};
  const canvas={hidden:true,width:0,height:0,isConnected:true,ownerDocument:doc,parentElement:stage},gl={NO_ERROR:0,COLOR_BUFFER_BIT:1,DEPTH_BUFFER_BIT:2,TRIANGLES:4,UNSIGNED_SHORT:2,isContextLost:()=>false,getError:()=>0,viewport(){},clear(){frames.push([]);},uniform4f(){},uniform2f(){},uniform1f(k,v){if(k==='overviewCurrentProof')assert.equal(v,0);},
   uniform1i(k,v){if(k==='present')current.present=v;},uniform3f(k,...v){if(k==='baseColor')current.rgb=v;},drawElements(mode,count,type,offset){frames.at(-1).push({...current,count,offset});}};
  const env={canvas,gl,admitted:true},renderer=makeRenderer(stage,doc,selected?[row]:ranges,selected?row:null,env);
  const draw=()=>renderer.draw({yaw:0,pitch:0,distance:5},320,300,280);
  assert(draw());
  return {renderer,stage,doc,env,frames,timers,draw,read:()=>frames.at(-1)[selected?0:4],timerSets:()=>sets,
   reduce:value=>{reduced=value;renderer.refreshPulse();},tick(){const [id,fn]=timers.entries().next().value??[];assert(fn);timers.delete(id);fn();}};
 }
 const actualPresence=cut(brain,'  function refreshOverviewPresence(){','  function timerActive(');
 const selectedPresence=brain.includes('  function refreshSelectedSegmentPresence(){')?cut(brain,'  function refreshSelectedSegmentPresence(){','  function resetActivePaths('):'';
 const paint=cut(brain,'  function paintSelectedSegmentProof(active){','  function '+(selectedPresence?'refreshSelectedSegmentPresence':'resetActivePaths')+'(');
 const feedPrefix=cut(brain,'    latestStates=states;','checkHitChoice();',brain.indexOf('  const updateSensors=states=>{'));
  const restore=cut(brain,'  function restoreMiniAnatomy(deviceReturn=null){','  const denseScopeCurrentForInventory=');
 const selectedFlag=cut(restore,"    if(!embedded){if(!verified)return;stage.dataset.anatomyMini='true';}",'    const note=');
 const actualReady=cut(restore,'    const status=result=>{','    if(keepAtlas){status(');
 const activateSelected=new Function('embedded','verified','stage',selectedFlag);
 const build=new Function('env','let {scene,stage,view,host,doc,miniAnatomy,zone,overviewRows,status,presenceArrival,embedded}=env;let latestStates=null,denseWithdrawn=false,mapFailed=false,denseProjection=null;const scopedStandaloneInventory=new Map(),directDeviceSelectionRetired=()=>false,denseScopeCurrent=()=>true,withdrawDenseCoverage=()=>false,refreshActivePaths=()=>{},applyAnatomicalPalette=()=>{},observePaths=true;'+
  actualPresence+paint+selectedPresence+
  'return {feed(states){'+feedPrefix+'refreshOverviewPresence();},ready(binding=miniAnatomy){const current=()=>binding.current()===true&&binding.anchor===zone.key,presentation=binding.presentation,verified=!!presentation.selectedVisualId,atlasRequired=presentation.volumeAtlasRequired===true,withdraw=()=>{throw Error("unexpected invalid ready")};'+actualReady+'status("ready");},proof(active){paintSelectedSegmentProof(active);},newScope(scope){scene.scope=scope;},newBinding(binding){miniAnatomy=binding;},newAnchor(key){zone={key};}};');
 function selectedFixture(embedded,ready=true){
  const r=rendererFixture(true),host={isConnected:true,hidden:false,ownerDocument:r.doc},view={isConnected:true,hidden:false,ownerDocument:r.doc,parentElement:host,dataset:{brainLevel:'zone'}};
  r.stage.parentElement=view;if(!embedded)delete r.stage.dataset.anatomyMini;activateSelected(embedded,true,r.stage);assert.equal(r.stage.dataset.anatomyMini,'true');const scene={...sceneMethods,stage:r.stage,view,scope:{spatialOverview:false,nodes:[]},anatomyMini:true,anatomyPresenceSlots:null,anatomyRenderer:r.renderer};
  const authorization={current:true,throwing:false},makeBinding=()=>({anchor,presentation:{selectedVisualId:'registry:'+'a'.repeat(32)},current(){if(authorization.throwing)throw Error('retired');authorization.onCheck?.();return authorization.current;},result:ready?'ready':null,renderer:ready?r.renderer:null,note:{isConnected:true}});
  const binding=makeBinding(),env={scene,stage:r.stage,view,host,doc:r.doc,miniAnatomy:binding,zone:{key:anchor},overviewRows:new Map(),status:{},presenceArrival:{update(){}},embedded};
  const ui=build(env);return {...r,ui,view,host,binding,makeBinding,authorization};
 }
 test(surface+' overview own state identity/occupied palette unchanged',()=>{
  const r=rendererFixture(false),keys=ranges.map(({slot})=>'binary_sensor.fixture_zone_'+slot),pins=keys.map(key=>({dataset:{brainKey:key},setAttribute(){}}));
  const overviewRows=new Map(keys.map((key,i)=>[key,{pin:pins[i],label:key,occupancy:{dataset:{}}}]));
  const scene={...sceneMethods,scope:{spatialOverview:true,nodes:pins.map(button=>({button}))},anatomyMini:false,anatomyPresenceSlots:new Map(keys.map((key,i)=>[key,i])),anatomyRenderer:r.renderer};
  const ui=build({scene,stage:r.stage,view:{},doc:r.doc,miniAnatomy:null,zone:null,overviewRows,status:{},presenceArrival:{update(){}}});
  ui.feed(states(sample('off')));const off=r.read();assert.equal(off.present,0);assert.deepEqual(off.rgb,row.rgb);
  ui.feed(states());const on=r.read();assert.equal(on.present,1);
  assert.deepEqual(on.rgb,row.rgb.map(v=>v-.18*(Math.max(...row.rgb)-v)));
  ui.feed(states(sample('on',{restored:true})));assert.deepEqual(r.read(),off);assert.equal(r.timerSets(),0);
 });
 for(const embedded of [false,true])test(surface+' '+(embedded?'Mini':'Full')+' selected occupancy and existing proof are independent, with exact current withdrawal',()=>{
  const r=selectedFixture(embedded,false);
  r.ui.feed(states());assert.equal(r.read().present,0,'held renderer cannot paint before exact binding ready');
  r.ui.ready();assert.equal(r.binding.result,'ready');assert.equal(r.binding.renderer,r.renderer);
  const on=r.read();assert.equal(on.present,1,'same occupied slot after drill');
  assert.deepEqual(on.rgb,row.rgb.map(v=>v-.18*(Math.max(...row.rgb)-v)));
  assert.equal(r.timerSets(),0,'occupancy alone never starts a proof timer');
  const unchanged=r.frames.length;r.ui.feed(states());assert.equal(r.frames.length,unchanged,'same presence does not redraw');
  r.ui.feed(states(sample('off')));const off=r.read();assert.equal(off.present,0);assert.deepEqual(off.rgb,row.rgb);
  for(const bad of [{},states(sample('unknown')),states(sample('on',{restored:true})),states(sample('on',{assumed_state:true})),states(sample('on',{},other)),states({state:'on',attributes:{}}),Object.create({[anchor]:sample('on')})]){
   r.ui.feed(states());assert.equal(r.read().present,1);r.ui.feed(bad);assert.deepEqual(r.read(),off);
  }
  r.ui.feed(states());r.ui.proof(true);assert.equal(r.read().present,1);const active=r.read();assert.notDeepEqual(active.rgb,on.rgb);assert.equal(r.timers.size,1);const timer=r.timerSets();
  r.ui.feed(states(sample('off')));assert.equal(r.read().present,0);assert.notDeepEqual(r.read().rgb,off.rgb);assert.equal(r.timers.size,1);assert.equal(r.timerSets(),timer,'presence change does not restart active proof schedule');
  r.ui.feed(states());assert.deepEqual(r.read(),active);assert.equal(r.timerSets(),timer);
  r.reduce(true);assert.equal(r.timers.size,0);assert.equal(r.read().present,1);assert.notDeepEqual(r.read().rgb,on.rgb);
  r.ui.proof(false);assert.deepEqual(r.read(),on);assert.equal(r.timers.size,0);
  // Current draw must retire the old callback even without a new State publication.
  r.view.hidden=true;r.draw();assert.deepEqual(r.read(),off);r.view.hidden=false;r.draw();assert.deepEqual(r.read(),off);
  r.ui.feed(states());assert.deepEqual(r.read(),on);r.doc.hidden=true;r.doc.visibilityState='hidden';r.renderer.refreshPulse();r.doc.hidden=false;r.doc.visibilityState='visible';r.renderer.refreshPulse();assert.deepEqual(r.read(),off);
  r.ui.feed(states());assert.deepEqual(r.read(),on);r.authorization.current=false;r.draw();assert.deepEqual(r.read(),off);
  r.authorization.current=true;r.ui.feed(states());assert.deepEqual(r.read(),off,'observed owner loss cannot reuse old binding');
  const fresh=r.makeBinding();r.ui.newBinding(fresh);r.ui.ready(r.binding);assert.deepEqual(r.read(),off,'late ready callback of previous exact binding cannot publish');r.ui.ready();assert.deepEqual(r.read(),on);
  r.ui.newScope({spatialOverview:false});r.draw();assert.deepEqual(r.read(),off,'old scene callback cannot paint replacement scope');
  r.ui.ready();assert.deepEqual(r.read(),on);r.view.dataset.brainLevel='device';r.ui.newScope({spatialOverview:false});r.draw();assert.deepEqual(r.read(),off);
  r.ui.ready();assert.deepEqual(r.read(),on,'current retained same-zone device model');
  r.ui.newAnchor(other);r.draw();assert.deepEqual(r.read(),off);r.ui.newAnchor(anchor);r.draw();assert.deepEqual(r.read(),off);
  r.ui.ready();assert.deepEqual(r.read(),on);r.renderer.hide();r.draw();assert.deepEqual(r.read(),off);r.ui.ready();assert.deepEqual(r.read(),on);
  r.authorization.throwing=true;r.ui.feed(states());assert.deepEqual(r.read(),off);
 });
 for(const embedded of [false,true]){
  const mode=surface+' '+(embedded?'Mini':'Full');
  test(mode+' selected presence requires exact original physical host/view/stage, no old binding revival',()=>{
   for(const kind of ['reparent-view','detached-host','foreign-host-document','reparent-stage','foreign-stage-document']){
    const r=selectedFixture(embedded);r.ui.feed(states());assert.equal(r.read().present,1);
    const foreign={isConnected:true,hidden:false,ownerDocument:r.doc};
    let restore;
    if(kind==='reparent-view'){r.view.parentElement=foreign;restore=()=>{r.view.parentElement=r.host;};}
    if(kind==='detached-host'){r.host.isConnected=false;restore=()=>{r.host.isConnected=true;};}
    if(kind==='foreign-host-document'){r.host.ownerDocument={};restore=()=>{r.host.ownerDocument=r.doc;};}
    if(kind==='reparent-stage'){r.stage.parentElement=foreign;restore=()=>{r.stage.parentElement=r.view;};}
    if(kind==='foreign-stage-document'){r.stage.ownerDocument={defaultView:r.doc.defaultView};restore=()=>{r.stage.ownerDocument=r.doc;};}
    assert(r.draw());assert.equal(r.read().present,0,kind);restore();r.draw();assert.equal(r.read().present,0,kind+' no redraw revival');
    r.ui.feed(states());assert.equal(r.read().present,0,kind+' no old binding revival');
    const fresh=r.makeBinding();r.ui.newBinding(fresh);r.ui.ready();assert.equal(r.read().present,kind==='foreign-stage-document'?0:1,kind+' fresh current binding only');
   }
   const visible=selectedFixture(embedded);visible.ui.feed(states());assert.equal(visible.read().present,1);
   visible.host.hidden=true;visible.draw();assert.equal(visible.read().present,0);visible.host.hidden=false;visible.draw();assert.equal(visible.read().present,0);
   visible.ui.feed(states());assert.equal(visible.read().present,1,'fresh same mounted owner State after hide');
  });
  test(mode+' selected presence cannot paint a detached/reparented/foreign canvas or revive its old mount',()=>{
   for(const kind of ['reparent-canvas','detach-canvas','foreign-canvas-document']){
    const r=selectedFixture(embedded);r.ui.feed(states());assert.equal(r.read().present,1);
    const canvas=r.env.canvas;let restore;
    if(kind==='reparent-canvas'){canvas.parentElement={isConnected:true,hidden:false,ownerDocument:r.doc};restore=()=>{canvas.parentElement=r.stage;};}
    if(kind==='detach-canvas'){canvas.isConnected=false;restore=()=>{canvas.isConnected=true;};}
    if(kind==='foreign-canvas-document'){canvas.ownerDocument={};restore=()=>{canvas.ownerDocument=r.doc;};}
    assert(r.draw());assert.equal(r.read().present,0,kind);restore();r.draw();assert.equal(r.read().present,0,kind+' no redraw revival');
    r.ui.feed(states());assert.equal(r.read().present,0,kind+' no old renderer revival');
   }
   const r=selectedFixture(embedded);const canvas=r.env.canvas;canvas.parentElement={};r.draw();canvas.parentElement=r.stage;r.ui.feed(states());
   assert.equal(r.read().present,0,'observed canvas loss before first occupied publication is terminal for that mount');
   const fresh=selectedFixture(embedded);fresh.ui.feed(states());assert.equal(fresh.read().present,1);assert.equal(fresh.timerSets(),0);
   const reentrant=selectedFixture(embedded);reentrant.ui.feed(states());assert.equal(reentrant.read().present,1);
   reentrant.authorization.onCheck=()=>{reentrant.env.canvas.parentElement={};};reentrant.draw();assert.equal(reentrant.read().present,0,'physical Canvas rechecked after owner callback');
   reentrant.authorization.onCheck=null;reentrant.env.canvas.parentElement=reentrant.stage;reentrant.ui.feed(states());assert.equal(reentrant.read().present,0);
  });
 }

}
