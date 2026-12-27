'use strict';
// Exact extracted mounted renderer recovery + controller catch + selected
// binder. Inert source witnesses only, not a browser or new HA authority.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const root=path.join(__dirname,'../..');
const files=[['custom_components/pilotsuite_single_action/zone.js','custom_components/pilotsuite_single_action/native_brain.js'],['pilotsuite/pilotsuite/web/app-panel/zone-v27.js','pilotsuite/pilotsuite/web/app-panel/brain-v7.js']];
const get=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j);};
const anchor='binary_sensor.local_0',id='registry:'+'0'.repeat(32);
function fixture(zoneSrc,brainSrc){
 const recover=brainSrc.includes('  function failedDrillOverviewCurrent(witness)')?get(brainSrc,'  function failedDrillOverviewCurrent(witness)','  function showOverview(focus=false){'):'';
 const capture=zoneSrc.includes('const failedOverview=brain.captureFailedDrillOverview();')?get(zoneSrc,'          const failedOverview=brain.captureFailedDrillOverview();','          if(!observing)setHistoricalStatus(wanted?'):'let selectedAttempted=false;';
 const mark=zoneSrc.includes('selectedAttempted=true;originalTicket.received=true;')?'selectedAttempted=true;originalTicket.received=true;':'originalTicket.received=true;';
 const catcher=get(zoneSrc,'          }catch{operationRead?.clear();originalTicket.received=false;if(current()){','      };\n      const searchAdmin=');
 // Real original overview entry state retirement; the rest of the physical
 // DOM layout is not simulated. Real new recovery calls this on failure.
 const preamble=get(brainSrc,'    retireSymbolicAssignment();anatomicalArrival=null;overviewAnatomy=null;','    const returnKey=focus&&!embedded?');
 const ready=get(brainSrc,'        overviewAnatomy=fullyBound&&stage.hasAttribute','        onOverviewAnatomySettled?.();');
 const matcher=get(brainSrc,'export function brainSelectedAnatomyMatches(','function brainCurrentPathPairs(').replace(/^export /,'');
 const selected=get(zoneSrc,'function psSelectedBrainAnatomy(','// Failed or retired complete offers');
 const binder=get(brainSrc,'    showZoneAnatomy(presentation,current){','    clearZoneAnatomy(){');
 return new Function('anchor','id',`
 const log=[],calls=[],ctx={};let good=true,ticketCurrent=true,epoch=3,originalEpoch=3,actor='owner',socket=true,registry=2,originalRegistry=2;
 let zone=null,selected=null,selectedDevice=null,selectedSensor=null,embedded=false,mapFailed=false,anatomyDisabledByUser=false,cameraScope='overview',anatomicalArrival=null;
 let overviewAnatomy=null,overviewReadySurface=null,miniAnatomy=null,overviewSymbolic=null,anatomyPreparation={signal:{aborted:false}};
 const rect=()=>({left:0,top:0,right:320,bottom:400,width:320,height:400}),style=()=>({display:'block',visibility:'visible'}),doc={hidden:false,visibilityState:'visible',defaultView:{getComputedStyle:node=>node.css}},view={isConnected:true,hidden:false,dataset:{brainLevel:'overview'}},anatomyCheckbox={checked:true},anatomyStatus={hidden:false};
 const flags=new Set(['data-anatomy-anchored','data-anatomy-fully-bound']),stage={isConnected:true,hidden:false,dataset:{anatomyUnderlay:'true',anatomyFullyBound:''},hasAttribute:k=>flags.has(k)&&!(k==='data-anatomy-fully-bound'&&!Object.hasOwn(stage.dataset,'anatomyFullyBound'))};
 const host={isConnected:true,hidden:false,ownerDocument:doc};view.parentElement=host;view.ownerDocument=stage.ownerDocument=doc;stage.parentElement=view;stage.box=rect();stage.css=style();stage.getBoundingClientRect=function(){return this.box;};let canvas={isConnected:true,hidden:false,ownerDocument:doc,parentElement:stage,box:rect(),css:style(),getBoundingClientRect(){return this.box;}},canvases=[canvas];
 stage.querySelectorAll=()=>canvases;stage.querySelector=()=>canvases[0]??null;
 const scene={view,stage,lifetime:{signal:{aborted:false}},anatomyLoad:{signal:{aborted:false}},scope:{spatialOverview:true},anatomyMini:false,anatomyRenderer:{geometryMode:'brain-volume-r48-v1'},zoomTransfer:{key:anchor},camera:{yaw:42,pitch:9,distance:5/1.15},
  setAnatomicalSurface(v){assertNeutral(v);this.anatomyRenderer=null;stage.dataset.anatomyUnderlay=undefined;flags.clear();canvas.isConnected=false;log.push('neutral');}};
 function assertNeutral(v){if(v!==false)throw Error('no automatic new surface');}
 const rows=Array.from({length:13},(_,i)=>({anchor:'binary_sensor.local_'+i,visual_id:'registry:'+String(i).padStart(32,'0')}));
 const data={zones:rows},priorToken={},boundToken={};
 const currentOwner=()=>{if(actor==='throw')throw Error('retired');return good&&actor==='owner'&&socket&&epoch===originalEpoch&&registry===originalRegistry;};
 const prior={volumeAtlasRequired:true,volumeRosterComplete:true,volumeAtlasToken:priorToken,volumeAtlasBind(token,selection){if(token!==priorToken||!selection.isCurrent())return null;calls.push('bind');return boundToken;},
  overviewCurrent:currentOwner,source:'browser-session',revision:null,visualIds:rows.map(r=>r.visual_id),palette:rows.map(r=>[r.anchor,'#123456']),presenceSlots:rows.map((r,i)=>[r.anchor,i]),record:{meshRevision:'mesh',assignments:rows.map((r,i)=>[r.visual_id,i])}};
 const loadReady=(presentation=prior)=>{const fullyBound=true,controller=anatomyPreparation;${ready}};
 loadReady();
 const cancelAnatomyPreparation=()=>{anatomyPreparation=null;log.push('cancel');},retireSymbolicAssignment=()=>{cancelAnatomyPreparation();overviewSymbolic=null;},
  applyAnatomicalPalette=v=>log.push(v===null?'neutral-palette':'palette'),clearSymbolicPaint=()=>log.push('clear-symbolic'),
  cancelSearchFlight=()=>log.push('clear-flight'),clearSearchSelection=()=>log.push('clear-search'),closeHitChoice=()=>log.push('clear-hit'),clearPassiveTimers=()=>log.push('clear-timers'),
  resetActivePaths=()=>log.push('clear-paths'),clearCompletedRunCue=()=>log.push('clear-run'),refreshOverviewPresence=()=>log.push('refresh-presence'),refreshLegend=()=>log.push('legend'),
  restoreMiniAnatomy=()=>log.push('selected-rebind');
 function showOverview(focus=false){${preamble}log.push(arguments[1]===false?'overview-neutral':'overview');}
 ${matcher}${selected}${recover}
 const brain={showOverview,${recover?'captureFailedDrillOverview,recoverFailedDrillOverview,':''}${binder}};
 let originalTicket={received:false},observing=null,wanted=null,detail=null,operationRead={clear:()=>log.push('clear-operation')},retry=null;
 const current=()=>ticketCurrent,stopDrillRegistry=t=>log.push('stop-watch'),pauseObservation=()=>log.push('pause'),setHistoricalStatus=text=>log.push(text),
 allowRead=(a,w,d)=>{retry={a,w,d};log.push('offer-retry');};
 const panel={setBrainWorkspaceSelection:()=>log.push('clear-selection')},start=function(withPose=false){${capture}
 const cameraOffer=withPose?{stop(){log.push('pose-stop');}}:null;let activeMiniCamera=cameraOffer;
 return {fail:(publication=false)=>{if(publication){${mark}}try{try{throw Error('workspace');${catcher}},
  witness:typeof failedOverview==='undefined'?null:failedOverview};};
 const change=(kind)=>{
  if(kind==='selected'){zone={key:anchor};view.dataset.brainLevel='zone';}
  if(kind==='partial')prior.volumeRosterComplete=false;
  if(kind==='missing-token')delete prior.volumeAtlasToken;
  if(kind==='owner')good=false;if(kind==='owner-throw')actor='throw';if(kind==='role')actor='reader';if(kind==='socket')socket=false;if(kind==='epoch')epoch++;if(kind==='registry')registry++;
  if(kind==='doc-hidden')doc.hidden=true;if(kind==='visibility')doc.visibilityState='hidden';if(kind==='view-hidden')view.hidden=true;if(kind==='stage-hidden')stage.hidden=true;
  if(kind==='host-reparent')view.parentElement={isConnected:true,hidden:false,ownerDocument:doc};if(kind==='host-hidden')host.hidden=true;if(kind==='host-detached')host.isConnected=false;if(kind==='host-doc')host.ownerDocument={hidden:false,visibilityState:'visible'};
  if(kind==='doc-replaced')stage.ownerDocument={hidden:false};if(kind==='stage-parent')stage.parentElement={};if(kind==='view-detached')view.isConnected=false;if(kind==='stage-detached')stage.isConnected=false;if(kind==='map-failed')mapFailed=true;if(kind==='embedded')embedded=true;
  if(kind==='unchecked')anatomyCheckbox.checked=false;if(kind==='disabled')anatomyDisabledByUser=true;if(kind==='underlay')stage.dataset.anatomyUnderlay='';if(kind==='anchored')flags.delete('data-anatomy-anchored');if(kind==='bound')flags.delete('data-anatomy-fully-bound');
  if(kind==='canvas-detached')canvas.isConnected=false;if(kind==='canvas-hidden')canvas.hidden=true;if(kind==='canvas-parent')canvas.parentElement={};if(kind==='canvas-duplicate')canvases.push({...canvas});if(kind==='canvas-replaced')canvases=[{...canvas}];
  if(kind==='renderer-replaced')scene.anatomyRenderer={geometryMode:'brain-volume-r48-v1'};if(kind==='renderer-mode')scene.anatomyRenderer.geometryMode='legacy-surface';if(kind==='scope-replaced')scene.scope={spatialOverview:true};if(kind==='scope-selected')scene.scope.spatialOverview=false;
  if(kind==='lifetime')scene.lifetime.signal.aborted=true;if(kind==='load')scene.anatomyLoad={signal:{aborted:false}};if(kind==='controller')anatomyPreparation={signal:{aborted:false}};if(kind==='abort')anatomyPreparation.signal.aborted=true;
  if(kind==='stage-width')stage.box={...stage.box,right:stage.box.left,width:0};if(kind==='stage-height')stage.box={...stage.box,bottom:stage.box.top,height:0};
  if(kind==='canvas-width')canvas.box={...canvas.box,right:canvas.box.left,width:0};if(kind==='canvas-height')canvas.box={...canvas.box,bottom:canvas.box.top,height:0};
  if(kind==='stage-nonfinite')stage.box={...stage.box,left:Infinity};if(kind==='canvas-nonfinite')canvas.box={...canvas.box,width:NaN};
  if(kind==='stage-display')stage.css={...stage.css,display:'none'};if(kind==='canvas-display')canvas.css={...canvas.css,display:'none'};
  if(kind==='stage-visibility')stage.css={...stage.css,visibility:'hidden'};if(kind==='canvas-visibility')canvas.css={...canvas.css,visibility:'collapse'};
  if(kind==='new-ready'){scene.anatomyRenderer={geometryMode:'brain-volume-r48-v1'};scene.scope={spatialOverview:true};canvas={...canvas};canvases=[canvas];anatomyPreparation={signal:{aborted:false}};loadReady({...prior});}
  if(kind==='superseded')ticketCurrent=false;
 };
 return {start:(...args)=>start.call(panel,...args),change,log,calls,scene,stage,prior,ready:()=>overviewReadySurface,currentPrior:()=>overviewAnatomy,retry:()=>retry,overview:()=>showOverview(true),
 retryFresh(freshId=id){zone={key:anchor};view.dataset.brainLevel='zone';const fresh={visual_id:freshId},active=()=>currentOwner();
   const presentation=psSelectedBrainAnatomy(data,fresh,anchor,prior,active);
   return presentation?brain.showZoneAnatomy(presentation,active):false;},selected:()=>miniAnatomy,originalTicket};
 `)(anchor,id);
}
for(const [i,[z,b]] of files.entries()){
 const zoneSrc=fs.readFileSync(path.join(root,z),'utf8'),brainSrc=fs.readFileSync(path.join(root,b),'utf8'),surface=i?'App mirror':'Native';
 test(surface+' failed preselection retains only actually mounted current Full proof and unchanged camera for successful explicit retry',()=>{
  const f=fixture(zoneSrc,brainSrc),old=f.ready(),camera={...f.scene.camera},renderer=f.scene.anatomyRenderer,scope=f.scene.scope,step=f.start();
  step.fail();assert.equal(f.currentPrior(),f.prior);assert.equal(f.ready(),old);assert.equal(f.scene.anatomyRenderer,renderer);assert.equal(f.scene.scope,scope);assert.deepEqual(f.scene.camera,camera);
  assert(!f.log.includes('cancel')&&!f.log.includes('neutral')&&!f.log.includes('overview'));assert.deepEqual(f.calls,[],'no fresh bind or command on failure');
  assert.deepEqual(f.retry(),{a:anchor,w:null,d:null});assert.equal(f.originalTicket.received,false);
  assert.equal(f.retryFresh(),true,'fresh selected proof uses same already admitted Full visual identity');assert.deepEqual(f.calls,['bind']);assert(f.selected()?.current());
 });
 test(surface+' selected partial or a throwing selected publication is not preselection',()=>{
  for(const kind of ['selected','publication']){
   const f=fixture(zoneSrc,brainSrc),step=f.start();if(kind==='selected')f.change(kind);step.fail(kind==='publication');
   assert.equal(f.currentPrior(),null);assert(f.log.includes('neutral')&&f.log.includes('overview-neutral'));assert.equal(f.retryFresh(),false);
  }
 });
 test(surface+' exact old renderer/owner/physical/current failure proof cannot revive',()=>{
  for(const kind of ['partial','missing-token','owner','owner-throw','role','socket','epoch','registry','doc-hidden','visibility','view-hidden','stage-hidden','doc-replaced','stage-parent','view-detached','stage-detached','map-failed','embedded','unchecked','disabled','underlay','anchored','bound','canvas-detached','canvas-hidden','canvas-parent','canvas-duplicate','canvas-replaced','renderer-replaced','renderer-mode','scope-replaced','scope-selected','lifetime','load','controller','abort','new-ready']){
   const f=fixture(zoneSrc,brainSrc),step=f.start();f.change(kind);step.fail();
   assert.equal(f.currentPrior(),null,kind);assert(f.log.includes('neutral')&&f.log.includes('overview-neutral'),kind+' neutral not new preparation');assert.deepEqual(f.calls,[]);
  }
 });
 test(surface+' already invalid capture does not retain a newly current surface arriving before failure',()=>{
  const f=fixture(zoneSrc,brainSrc);f.change('canvas-hidden');const step=f.start();f.change('new-ready');step.fail();
  assert.equal(f.currentPrior(),null);assert(f.log.includes('overview-neutral'));
 });
 test(surface+' actual collapsed or CSS-hidden stage/canvas cannot supply or retain Full failure witness',()=>{
  const faults=[];for(const phase of ['capture','failure'])for(const kind of ['stage-width','stage-height','canvas-width','canvas-height','stage-nonfinite','canvas-nonfinite','stage-display','canvas-display','stage-visibility','canvas-visibility']){
   const f=fixture(zoneSrc,brainSrc);if(phase==='capture')f.change(kind);const step=f.start();if(phase==='failure')f.change(kind);
   const captured=phase==='capture'&&step.witness!==null;step.fail();
   if(captured||f.currentPrior()!==null||!f.log.includes('neutral')||!f.log.includes('overview-neutral'))faults.push(phase+':'+kind);
  }
  assert.deepEqual(faults,[]);
 });
 test(surface+' original physical host must remain the exact current attached visible mount',()=>{
  const faults=[];for(const phase of ['capture','failure'])for(const kind of ['host-reparent','host-hidden','host-detached','host-doc']){
   const f=fixture(zoneSrc,brainSrc);if(phase==='capture')f.change(kind);const step=f.start();if(phase==='failure')f.change(kind);
   const captured=phase==='capture'&&step.witness!==null;step.fail();
   if(captured||f.currentPrior()!==null||!f.log.includes('neutral')||!f.log.includes('overview-neutral'))faults.push(phase+':'+kind);
  }
  assert.deepEqual(faults,[]);
 });
 test(surface+' normal overview and superseded catch do not preserve or mutate newer scope',()=>{
  const f=fixture(zoneSrc,brainSrc);f.overview();assert.equal(f.currentPrior(),null);assert(!f.log.includes('overview-neutral'));
  const r=fixture(zoneSrc,brainSrc),step=r.start(),prior=r.currentPrior();r.change('superseded');step.fail();
  assert.equal(r.currentPrior(),prior);assert.deepEqual(r.log,['clear-operation']);assert.equal(r.retry(),null);
 });
}

for(const [i,[z,b]] of files.entries())test((i?'App mirror':'Native')+' failed selected drill retires the one-use pose through its actual outer cleanup',()=>{
 const f=fixture(fs.readFileSync(path.join(root,z),'utf8'),fs.readFileSync(path.join(root,b),'utf8'));const step=f.start(true);step.fail();assert.equal(f.log.filter(v=>v==='pose-stop').length,1);
});
