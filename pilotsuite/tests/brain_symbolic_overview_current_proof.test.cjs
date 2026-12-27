'use strict';
// Exact renderer and existing overview-presentation excerpts, local DOM/pose
// doubles only. Actual WebKit/HA/geometry remains a separate acceptance.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.resolve(__dirname,f),'utf8');
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i,a);return s.slice(i,j);};
const native='../../custom_components/pilotsuite_single_action/',app='../pilotsuite/web/app-panel/';
function fake(name){
 const attrs=new Map();
 return {localName:name,dataset:{},hidden:false,isConnected:true,children:[],writes:0,
  setAttribute(k,v){attrs.set(k,String(v));},getAttribute(k){return attrs.has(k)?attrs.get(k):null;},hasAttribute(k){return attrs.has(k);},
  toggleAttribute(k,v){this.writes++;if(v)attrs.set(k,'');else attrs.delete(k);return !!v;},
  insertBefore(el,next){el.remove();const i=next==null?this.children.length:this.children.indexOf(next);this.children.splice(i<0?this.children.length:i,0,el);el.parent=this;el.isConnected=true;},
  remove(){if(this.parent){const i=this.parent.children.indexOf(this);if(i>=0)this.parent.children.splice(i,1);this.parent=null;}this.isConnected=false;}};
}
function harness(brain,scene,count=2){
 const helpers=cut(scene,'function brainClosedPath(','function brainSurface()')+cut(scene,'function brainZoneColors(','// A frame-local index');
 const methods=cut(scene,'  syncOverviewCurrentProof(','  setScope(')+cut(scene,'  render() {','  frameScope(');
 const Scene=new Function('svgObject',helpers+'return class {'+cut(scene,'  setZonePresence(key, state) {','  setAnatomicalPalette(')+methods+'}')(fake);
 const model=new Scene(),doc={hidden:false,visibilityState:'visible'},host=fake('div'),stage=fake('div'),view=fake('section'),regions={dataset:{zoneHulls:'symbolic'},isConnected:true,ownerDocument:doc,parentElement:stage,contains:el=>pins.includes(el)};
 const root={};let mountedRoot=root,box={width:320,height:240};
 Object.assign(host,{ownerDocument:doc,parentNode:root,getRootNode:()=>mountedRoot});Object.assign(view,{ownerDocument:doc,parentElement:host});Object.assign(stage,{ownerDocument:doc,parentElement:view,getBoundingClientRect:()=>({...box})});
 const keys=['binary_sensor.room_a','binary_sensor.room_b',...Array.from({length:count-2},(_,i)=>'binary_sensor.room_'+(i+2))],pins=keys.map(key=>{const pin=fake('button');pin.dataset.brainKey=key;pin.dataset.zonePresence='off';pin.ownerDocument=doc;pin.parentElement=regions;pin.setAttribute('data-brain-zone-name',key);return pin;});
 const nodes=pins.map((button,i)=>({button,depth:i,world:[i*.7,0,.1],x:100+i*70,y:110}));stage.ownerDocument=doc;
 Object.assign(model,{stage,view,regions,scope:{spatialOverview:true,nodes},lifetime:{signal:{aborted:false}},anatomicalPalette:new Map([[keys[0],'#66b0f3'],[keys[1],'#8291a8']]),refreshAnatomicalPresence(){}});
 new Function('view',cut(scene,'    this.overviewProofHost=','    this.camera =')).call(model,view);
 const overviewRows=new Map(keys.map((key,i)=>[key,{pin:pins[i],currentPath:{hidden:true,dataset:{},textContent:''}}]));
 // The existing method closes over the current local zone variable.
 const publish=new Function('overviewRows','scene','doc','refreshLegend','zone','return ({'+cut(brain,'    showOverviewActivePaths(','    beginActivePaths(anchor)')+'});')(overviewRows,model,doc,()=>{},null);
 const draw=()=>model.drawZoneRegions(nodes,[],320,240,([x,y,z])=>({x:100+x*100+z*15,y:110+y*100+z*18}));
 const hull=i=>model.zoneVolumes?.get(keys[i]),proof=i=>hull(i)?.hasAttribute('data-overview-current-proof')??false;
 let token=null,live=true;
 return {model,doc,root,rootNode:value=>{mountedRoot=value;},box:(width,height)=>{box={width,height};},host,stage,view,regions,keys,pins,nodes,overviewRows,draw,hull,proof,owner:value=>{live=value;},repeat:rows=>publish.showOverviewActivePaths(rows,token),publish:rows=>{
  if(rows===null){token=null;publish.showOverviewActivePaths(null);return;}
  const current=Object.freeze({current:()=>token===current&&(typeof live==='function'?live():live)});token=current;publish.showOverviewActivePaths(rows,token);
 }};
}
for(const [surface,brainPath,scenePath] of [['Native',native+'native_brain.js',native+'shared_brain_scene.js'],['App',app+'brain-v7.js',app+'brain-scene-v5.js']]){
 const brain=read(brainPath),scene=read(scenePath);
 test(surface+' exact current proof stays on visible symbolic hull when marker is culled; presence, hue and focus unchanged',()=>{
  const x=harness(brain,scene);x.draw();x.pins[0].hidden=true;
  const before=x.hull(0).getAttribute('d'),fill=x.hull(0).getAttribute('fill');
  x.publish(new Map([[x.keys[0],1],[x.keys[1],0],['binary_sensor.foreign',99]]));
  assert(x.proof(0));assert(!x.proof(1));assert(x.pins[0].hidden);assert.equal(x.overviewRows.get(x.keys[0]).currentPath.textContent,'1 belegter aktueller Pfad');
  assert.equal(x.hull(0).getAttribute('d'),before);assert.equal(x.hull(0).getAttribute('fill'),fill);
  const writes=x.hull(0).writes;x.publish(new Map([[x.keys[0],1],[x.keys[1],0]]));assert.equal(x.hull(0).writes,writes);
  x.pins[0].dataset.zonePresence='on';x.model.regionFocus=x.keys[0];x.draw();
  assert(x.proof(0));assert.equal(x.hull(0).getAttribute('data-presence'),'on');assert.match(x.hull(0).getAttribute('class'),/is-focused/);assert.equal(x.hull(0).getAttribute('fill'),fill);
  for(const rows of [new Map([[x.keys[0],0]]),new Map([[x.keys[0],null]]),new Map([[x.keys[0],1.5]]),new Map([[x.keys[0],-1]]),null]){
   x.publish(new Map([[x.keys[0],1]]));assert(x.proof(0));x.publish(rows);assert(!x.proof(0));assert.equal(x.hull(0).getAttribute('data-presence'),'on');
  }
 });
 test(surface+' rotation rebuilds only current real hulls; expiry revocation clears no replay, original color stable',()=>{
  const x=harness(brain,scene);x.draw();x.publish(new Map([[x.keys[0],2]]));
  const held=x.hull(0);assert(x.proof(0));x.nodes[0].x=-1;x.draw();assert.equal(x.hull(0),undefined);assert.equal(held.isConnected,false);
  x.nodes[0].x=110;x.nodes[0].world=[.1,.2,.3];x.draw();assert.notEqual(x.hull(0),held);assert(x.proof(0));assert.equal(x.hull(0).getAttribute('fill'),'#66b0f3');
  x.nodes[0].x=-1;x.draw();x.publish(null);x.nodes[0].x=110;x.draw();assert(!x.proof(0));
  x.publish(new Map([[x.keys[0],1]]));x.model.scope={...x.model.scope};x.model.syncOverviewCurrentProof();assert(!x.proof(0));x.draw();assert(!x.proof(0));
  x.publish(new Map([[x.keys[0],1]]));assert(x.proof(0));x.doc.hidden=true;x.doc.visibilityState='hidden';x.model.syncOverviewCurrentProof(false);assert(!x.proof(0));
  x.doc.hidden=false;x.doc.visibilityState='visible';x.draw();assert(!x.proof(0),'no replay from old rendered pin attributes after local retirement');
 });
 test(surface+' no symbolic proof outline on GL, detached/foreign/duplicate marker, or current selected scope',()=>{
  const x=harness(brain,scene);x.draw();x.publish(new Map([[x.keys[0],1]]));assert(x.proof(0));
  x.stage.setAttribute('data-anatomy-underlay','true');x.model.syncOverviewCurrentProof();assert(!x.proof(0));
  x.stage.toggleAttribute('data-anatomy-underlay',false);x.model.syncOverviewCurrentProof();assert(x.proof(0),'still-current proof may mark schematic fallback only');
  x.pins[0].isConnected=false;x.model.syncOverviewCurrentProof();assert(!x.proof(0));x.pins[0].isConnected=true;
  x.pins[1].dataset.brainKey=x.keys[0];x.model.syncOverviewCurrentProof();assert(!x.proof(0));x.pins[1].dataset.brainKey=x.keys[1];
  x.model.scope={spatialOverview:false,nodes:x.nodes};x.model.syncOverviewCurrentProof();assert(!x.proof(0));
  x.model.scope={spatialOverview:true,nodes:x.nodes};x.model.syncOverviewCurrentProof();assert(!x.proof(0));
  x.publish(new Map([[x.keys[0],1]]));assert(x.proof(0));x.model.lifetime.signal.aborted=true;x.model.syncOverviewCurrentProof();assert(!x.proof(0));
 });
 test(surface+' static dashed accent only symbolic, no new read/mutation authority or motion, existing source proof unchanged',()=>{
  const selector='.brain-figure:not([data-anatomy-underlay]) .brain-zone-hull[data-overview-current-proof]';
  assert(brain.includes(selector+'{stroke-dasharray:4 3}'));
  assert(brain.includes(selector+':not([data-presence=on]):not(.is-focused){stroke:#73eced;stroke-width:2.25}'));
  assert(!brain.includes(selector+'{animation'));assert(brain.includes('.brain-zone-hull[data-presence=on]:not(.is-focused){stroke:#a6eaf5;stroke-width:1.75}'));
  const method=cut(scene,'  syncOverviewCurrentProof(','  drawZoneRegions(');
  assert(!/fetch|callWS|setTimeout|requestAnimationFrame|\.draw\(|\.click\(/.test(method));
  const owner=cut(brain,'    showOverviewActivePaths(','    beginActivePaths(anchor)');
  assert(owner.includes('scene?.syncOverviewCurrentProof?.(rows!=null?publication:false)'));assert(!/fetch|callWS|setTimeout|requestAnimationFrame/.test(owner));
  assert(brain.includes('scene?.syncOverviewCurrentProof?.(false);retireSymbolicAssignment()'));
 });
 test(surface+' physical retirement is sticky for same accepted aggregate, fresh publication only, existing counts and culled marker independent',()=>{
  for(const kind of ['stage-hidden','pin-detached','duplicate-key','view-reparented','stage-reparented','scope-replaced','owner-lost','explicit-clear']){
   const x=harness(brain,scene);x.draw();const active=new Map([[x.keys[0],1],[x.keys[1],0]]);
   x.publish(active);assert(x.proof(0));let restore=()=>{};
   if(kind==='stage-hidden'){x.stage.hidden=true;restore=()=>{x.stage.hidden=false;};}
   if(kind==='pin-detached'){x.pins[1].isConnected=false;restore=()=>{x.pins[1].isConnected=true;};}
   if(kind==='duplicate-key'){x.pins[1].dataset.brainKey=x.keys[0];restore=()=>{x.pins[1].dataset.brainKey=x.keys[1];};}
   if(kind==='view-reparented'){x.view.parentElement={};restore=()=>{x.view.parentElement=x.host;};}
   if(kind==='stage-reparented'){x.stage.parentElement={};restore=()=>{x.stage.parentElement=x.view;};}
   if(kind==='scope-replaced'){const previous=x.model.scope;x.model.scope={...previous};restore=()=>{x.model.scope=previous;};}
   if(kind==='owner-lost'){x.owner(false);restore=()=>x.owner(true);}
   x.model.syncOverviewCurrentProof(kind==='explicit-clear'?false:null);
   assert(!x.proof(0),kind);restore();x.draw();assert(!x.proof(0),kind+' draw may not replay');
   x.repeat(active);assert(!x.proof(0),kind+' same-token State update may not replay');
   assert(!x.pins[0].hasAttribute('data-overview-current-path'),kind+' marker also retired');
   x.publish(active);assert(x.proof(0),kind+' fresh publication on same exact repaired current mount');
  }
  const first=harness(brain,scene);first.draw();first.stage.hidden=true;
  const active=new Map([[first.keys[0],1],[first.keys[1],0]]);
  first.publish(active);assert(!first.proof(0));first.stage.hidden=false;
  first.repeat(active);assert(!first.proof(0),'publication first seen on hidden mount remains retired');
  first.publish(active);assert(first.proof(0));
 });
 test(surface+' one admitted aggregate may only narrow its visible proof keys, not add or reinstate them',()=>{
  const x=harness(brain,scene);x.draw();x.publish(new Map([[x.keys[0],1],[x.keys[1],0]]));assert(x.proof(0));assert(!x.proof(1));
  x.repeat(new Map([[x.keys[0],0],[x.keys[1],1]]));assert(!x.proof(0));assert(!x.proof(1));
  x.repeat(new Map([[x.keys[0],1],[x.keys[1],1]]));assert(!x.proof(0));assert(!x.proof(1));
  x.publish(new Map([[x.keys[0],0],[x.keys[1],1]]));assert(x.proof(1));assert(!x.proof(0));
 });
 test(surface+' exact accepted aggregate snapshot owns the publication; State feeds/expiry/retirement cannot mint a new proof',()=>{
  const zone=read(surface==='Native'?native+'zone.js':app+'zone-v27.js'),pathRow={timer:'timer.fixture',output:'light.fixture',
   timer_updated:'2026-12-26T00:00:02.123456+00:00',output_updated:'2026-12-26T00:00:02.123456+00:00',
   timer_context:'fixture-context',output_context:'fixture-context',finishes_at:'2026-12-26T00:02:00+00:00',invalid:false,localDeadline:16000};
  const timer=pathRow.timer,output=pathRow.output,anchor='binary_sensor.room_a';
  const states={[timer]:{entity_id:timer,state:'active',attributes:{finishes_at:pathRow.finishes_at},last_updated:'2026-12-26T00:00:02.123Z',context:{id:'fixture-context'}},
   [output]:{entity_id:output,state:'on',attributes:{},last_updated:'2026-12-26T00:00:02.123Z',context:{id:'fixture-context'}}};
  const adapter=new Function('return ({'+cut(zone,'  currentBrainActivePaths(paths,states){','  brainTimerEventMarkers(')+'}).currentBrainActivePaths;')();
  const refresh=cut(zone,zone.includes('      const overviewReadCurrent=()=>')?'      const overviewReadCurrent=()=>':'      const refreshOverviewPaths=states=>{','      const scheduleOverview=');
  const clear=cut(zone,'      const clearOverviewProof=()=>{','      const clearOverviewPaths=');
  const accept=cut(zone,'          overviewLease=started+overviewWindow;overviewSnapshot=rows;','        }catch{/* Unknown is distinct');
  const env={now:1000,wall:Date.parse('2026-12-26T00:00:05.000Z'),owner:true,watch:true,emissions:[]};
  const panel={ha:{states},currentBrainActivePaths:adapter};
  const make=new Function('env','Date','performance','setTimeout','clearTimeout',
   'let overviewGeneration=1,overviewLease=0,overviewSnapshot=null,overviewPublication=null,overviewExpiry=null,overviewReady=true;const inAppShell=true,overviewCapable=true,overviewWindow=15000,overviewCurrent=()=>env.owner,overviewWatch={current:()=>env.watch};const brain={showOverviewActivePaths(rows,token){env.emissions.push({rows,token});}};'+clear+refresh+
   'return {accept:(rows)=>{const started=performance.now(),generation=overviewGeneration;'+accept+'},feed:(states)=>{this.ha.states=states;refreshOverviewPaths(states);},clear(){clearOverviewProof();}};');
  const api=make.call(panel,env,{now:()=>env.wall,parse:Date.parse},{now:()=>env.now},()=>1,()=>{});
  const snapshot=()=>[{anchor,status:'observed',paths:[{...pathRow,localDeadline:env.now+15000}]}],last=()=>env.emissions.at(-1);
  api.accept(snapshot());const token=last().token;
  assert(token&&Object.isFrozen(token)&&token.current()===true);assert.equal(last().rows.get(anchor),1);
  api.feed(states);assert.equal(last().token,token);assert.equal(last().rows.get(anchor),1);
  for(const [entity,alter] of [[timer,row=>row.entity_id='timer.foreign'],[output,row=>delete row.entity_id],
   [output,row=>delete row.attributes],[timer,row=>row.attributes.restored=null],[output,row=>row.attributes.assumed_state='']]){
   api.feed(states);api.accept(snapshot());const current=last().token;assert.equal(last().rows.get(anchor),1);
   const broken=structuredClone(states);alter(broken[entity]);api.feed(broken);
   assert.equal(last().token,current);assert.equal(last().rows.get(anchor),null);
   api.feed(states);assert.equal(last().rows.get(anchor),null,'same State feed cannot restore invalid path');
  }
  api.feed(states);const prior=last().token;api.accept(snapshot());const lost=last().token;assert.notEqual(lost,prior);assert.equal(prior.current(),false);env.watch=false;
  api.feed(states);assert.equal(last().rows,null);assert.equal(lost.current(),false);
  env.watch=true;assert.equal(lost.current(),false,'retired owner receipt never reopens');
  api.accept(snapshot());const fresh=last().token;assert.notEqual(fresh,lost);assert(fresh.current());
  env.now+=15000;api.feed(states);assert.equal(last().rows,null);assert.equal(fresh.current(),false);
 });

 test(surface+' same connected host tree cannot carry overview proof into a different physical parent or root',()=>{
  const zone=read(surface==='Native'?native+'zone.js':app+'zone-v27.js');
  const run=cut(zone,'      const runAuthority=()=>','      let anatomyOverview=');
  const scope=cut(zone,'      const overviewCurrent=()=>','      const refreshOverviewPaths=');
  const ha={user:{id:'fixture',is_admin:true},connection:{connected:true},panelContract:{legacy:false}};
  const owner=new Function('host','document','inAppShell','overviewWatch','panel',
   'const seq=1,nativeActor="fixture",nativeAdmin=true,nativeLegacy=false,nativeConnection=panel.ha.connection,overviewCapable=true,overviewInvalidated=false,overviewReady=true;return (function(){'+run+scope+'return overviewReadCurrent();}).call(panel);');
  for(const kind of ['host-parent','host-root']){
   const x=harness(brain,scene),active=new Map([[x.keys[0],1],[x.keys[1],0]]);
   const panel={seq:1,ha,offline:false,brainResume:null,shadowRoot:x.root};
   const current=()=>owner(x.host,x.doc,surface==='App',{current:()=>true},panel);
   x.draw();x.publish(active);assert(x.proof(0));assert(current());let restore;
   if(kind==='host-parent'){x.host.parentNode={};restore=()=>{x.host.parentNode=x.root;};}
   else{x.rootNode({});restore=()=>{x.rootNode(x.root);};}
   x.model.syncOverviewCurrentProof();
   assert(!x.proof(0),kind+' must retire its exact physical lineage');
   assert(!x.pins[0].hasAttribute('data-overview-current-path'));
   if(kind==='host-parent')assert(!current(),'old owning panel must not admit a reparented host');
   restore();assert(current());x.draw();x.repeat(active);assert(!x.proof(0),kind+' same-token restoration');
   x.publish(active);assert(x.proof(0),'fresh response on repaired exact mount');
  }
 });
 test(surface+' collapsed overview actual render retires proof before early return and does not replay on resize',()=>{
  for(const [width,height] of [[0,240],[320,0]]){
   const x=harness(brain,scene),active=new Map([[x.keys[0],1]]);
   x.draw();x.publish(active);assert(x.proof(0));
   let cleared=0;x.model.graphEdges={replaceChildren(){cleared++;}};
   x.box(width,height);assert.equal(x.model.render(),undefined);assert.equal(cleared,1);
   assert(!x.proof(0),'zero-sized render must clear the retained hull proof');
   x.box(320,240);x.draw();x.repeat(active);assert(!x.proof(0));assert(!x.pins[0].hasAttribute('data-overview-current-path'));
   x.publish(active);assert(x.proof(0));
  }
  for(const [width,height] of [[0,240],[320,0],[NaN,240],[320,Infinity],[-1,240],[320,-1]]){
   const x=harness(brain,scene),active=new Map([[x.keys[0],1]]);
   x.draw();x.box(width,height);x.publish(active);assert(!x.proof(0),'no proof on invalid measured stage');
   x.box(320,240);x.draw();x.repeat(active);assert(!x.proof(0));x.publish(active);assert(x.proof(0));
  }
 });
 // Exact source closures and packaged R48 range/palette data. The local
 // named-uniform recorder is not a GPU, mesh, pixel or HA acceptance.
 function glOverview(x,{atlas=true,selected=false,rangesOverride=null,loadLater=false}={}){
  const rendererSource=read(surface==='Native'?native+'brain_anatomy_renderer.js':app+'brain-anatomy-renderer-v1.js');
  const dir=surface==='Native'?native:app;
  const palette=new Map(JSON.parse(read(dir+'brain-anatomy-segments-v1.json')).map(row=>[row.id,Array.from(Buffer.from(row.color.slice(1),'hex'),v=>v/255)]));
  const exactRanges=JSON.parse(read(dir+'brain-volume-r48-v1-overview.ranges.json')).map(row=>({...row,rgb:palette.get(row.slot)}));
  assert.equal(exactRanges.length,13);assert.equal(exactRanges.reduce((n,r)=>n+r.count,0),204930);
  const ranges=rangesOverride??(selected?[exactRanges[3]]:exactRanges);
  const bindings=x.keys.map((key,i)=>[key,12-i]),presentation={presenceSlots:bindings};
  const frames=[],current={},timers=new Map();let seq=0,sets=0,reduced=false,retired=0;
  const doc=x.doc,stage=x.stage;doc.defaultView={devicePixelRatio:1,performance:{now:()=>600},matchMedia:()=>({matches:reduced,removeEventListener(){}}),
   setTimeout(fn,delay){assert.equal(delay,125);sets++;const id=++seq;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id)};
  doc.removeEventListener=()=>{};
  const canvas={hidden:true,width:0,height:0,isConnected:true,ownerDocument:doc,parentElement:stage,removeEventListener(){},remove(){this.isConnected=false;this.parentElement=null;}};
  const gl={NO_ERROR:0,COLOR_BUFFER_BIT:1,DEPTH_BUFFER_BIT:2,TRIANGLES:4,UNSIGNED_SHORT:2,isContextLost:()=>false,getError:()=>0,viewport(){},clear(){frames.push([]);},uniform4f(){},uniform2f(){},
   uniform1i(k,v){if(k==='present')current.present=v;},uniform1f(k,v){if(k==='overviewCurrentProof')current.proof=v;},uniform3f(k,...v){if(k==='baseColor')current.rgb=v;},
   drawElements(mode,count,type,offset){assert.equal(mode,4);assert.equal(type,2);frames.at(-1).push({...current,count,offset});}};
  const declarations=cut(rendererSource,'  let activeSlots=new Set()',"  doc.addEventListener('visibilitychange',refreshPulse);");
  const lifecycle=cut(rendererSource,'  const destroy=()=>{','  canvas.addEventListener(');
  const render=cut(rendererSource,'render=(camera,width,height,focal)=>{','    return {');
  const methods=cut(rendererSource,'    return {\n      geometryMode:','    };\n  }catch(error)');
  const strict=cut(rendererSource,'const ownValue=','const validVisualId=');
  const make=new Function('stage','doc','ranges','selected','atlas','presentation','env',
   'const {canvas,gl}=env,win=doc.defaultView,reduced=win.matchMedia(),admitted=()=>env.admitted,onLost=()=>env.onLost(),rotation="rotation",lens="lens",pan="pan",modelCenter="modelCenter",modelScaleUniform="modelScale",presenceUniform="present",overviewProofUniform="overviewCurrentProof",baseColor="baseColor",center=[0,0,0],modelScale=1,indices={length:204930},VOLUME_ASSET_REVISION="brain-volume-r48-v1",slotPoints=new Map(ranges.map(r=>[r.slot,[r.slot/20,0,0]])),selectedPoints=new Map();let closed=false,vertexBuffer=null,indexBuffer=null,program=null,interiorRead=null,interiorRequested=false;'+strict+declarations+lifecycle+render+methods+'refreshPulse,lostForContextTest:lost};');
  const env={canvas,gl,admitted:true,onLost:()=>{retired++;}};
  const renderer=make(stage,doc,ranges,selected?ranges[0]:null,atlas?{view:selected?'slot-3':'overview'}:null,presentation,env);
  let reader=null;
  if(renderer.setOverviewCurrentProof){const bind=renderer.setOverviewCurrentProof;renderer.setOverviewCurrentProof=fn=>{reader=fn;return bind(fn);};}
  const camera={yaw:57,pitch:9,distance:5,panX:0,panY:0};
  const direct=()=>renderer.draw(camera,320,270,240);
  // Exact scene loader after replacing only its import expression with a
  // deferred inert renderer module. No simulated product read or proof.
  const source=cut(scene,'  setAnatomicalSurface(enabled','  sphere(');
  assert.equal(source.split("import('./brain-anatomy-renderer-v1.js')").length,2);
  let resolveLoad;
  const module={createBrainAnatomyRenderer:(owner,options)=>{assert.equal(owner,stage);assert.equal(options.presentation,presentation);assert(!options.signal.aborted);env.onLost=()=>{retired++;options.onLost();};return renderer;}};
  const load=()=>loadLater?new Promise(resolve=>{resolveLoad=resolve;}):Promise.resolve(module);
  const Loader=new Function('load','return class {'+source.replace("import('./brain-anatomy-renderer-v1.js')",'load()')+'}')(load);
  const methodsScene=Loader.prototype;
  Object.assign(x.model,{camera,clearOverviewSurfaceHover(){},cancelFlight(){},setAnatomicalSurface:methodsScene.setAnatomicalSurface,drawAnatomicalSurface:methodsScene.drawAnatomicalSurface,
   draw(){this.drawAnatomicalSurface(320,270,240);},refreshAnatomicalPresence:new Function('return class {'+cut(scene,'  refreshAnatomicalPresence() {','  setSelectedCurrentPath(')+'}')().prototype.refreshAnatomicalPresence});
  const origHas=stage.hasAttribute;stage.hasAttribute=name=>name==='data-anatomy-anchored'?Object.hasOwn(stage.dataset,'anatomyAnchored')||origHas.call(stage,name):name==='data-anatomy-underlay'?Object.hasOwn(stage.dataset,'anatomyUnderlay')||origHas.call(stage,name):origHas.call(stage,name);
  const statuses=[];const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
  const begin=()=>x.model.setAnatomicalSurface(true,status=>statuses.push(status),presentation);
  const start=async()=>{begin();await settle();assert.equal(x.model.anatomyRenderer,renderer);assert.equal(statuses.at(-1),'ready');assert.equal(frames.at(-1).length,ranges.length);};
  return {renderer,env,frames,timers,canvas,read:()=>frames.at(-1),direct,start,begin,settle,resolve:()=>resolveLoad?.(module),reader:()=>reader,sets:()=>sets,lost:()=>retired,
   motion:value=>{reduced=value;renderer.refreshPulse();},bindings,exactRanges};
 }
 test(surface+' R48 current proof is exact fragment uniform independent of all 13 presence colors, no recurring or duplicate draw',async()=>{
  const x=harness(brain,scene,13),r=glOverview(x);x.draw();await r.start();
  x.pins[7].dataset.zonePresence='on';x.pins[4].dataset.zonePresence='on';x.model.refreshAnatomicalPresence();
  const baseline=r.read().map(row=>({...row}));assert.deepEqual(baseline.map(row=>row.proof),Array(13).fill(0));
  const active=new Map([[x.keys[2],1],[x.keys[7],2]]),before=r.frames.length;
  x.publish(active);
  assert.equal(r.frames.length,before+1,'one existing owner publication repaints exactly once');
  const wanted=baseline.map((row,i)=>({...row,proof:i===10||i===5?1:0}));
  assert.deepEqual(r.read(),wanted,'nonidentity anchor-to-slot mapping, presence and palette untouched');
  assert.deepEqual(r.read().map(row=>[row.count,row.offset]),r.exactRanges.map(row=>[row.count,row.start*2]));
  const stable=r.frames.length;x.repeat(active);x.model.refreshAnatomicalPresence();assert.equal(r.frames.length,stable);
  r.direct();assert.deepEqual(r.read(),wanted);
  for(const reduce of [false,true]){r.motion(reduce);assert.deepEqual(r.read(),wanted);assert.equal(r.timers.size,0);}
  assert.equal(r.sets(),0,'static segment proof does not schedule another timer');
  x.publish(null);assert.deepEqual(r.read(),baseline);
  const source=read(surface==='Native'?native+'brain_anatomy_renderer.js':app+'brain-anatomy-renderer-v1.js');
  assert.match(source,/uniform float overviewCurrentProof;/);
  assert.match(source,/if\(overviewCurrentProof>0\.5\)/);
  assert(source.includes('color=mix(color,ink,0.55*stripe)')&&source.includes('step(9.0,mod(mod(gl_FragCoord.x,12.0)+mod(gl_FragCoord.y,12.0),12.0))'));
  assert.equal((source.match(/gl\.drawElements\(/g)||[]).length,2,'no extra mesh draw pass');
 });
 test(surface+' every actual GL renderer draw/unchanged presence refresh retires invalid physical roster or mapping before paint',async()=>{
  for(const kind of ['unrelated-pin','changed-slot-map','changed-point-map','hidden-stage','collapsed-stage','owner-lost','scope-replaced','document-hidden']){
   const x=harness(brain,scene,13),r=glOverview(x);x.draw();await r.start();
   const active=new Map([[x.keys[2],1]]);x.publish(active);assert.equal(r.read()[10].proof,1);let restore;
   if(kind==='unrelated-pin'){x.pins[4].isConnected=false;restore=()=>{x.pins[4].isConnected=true;};}
   if(kind==='changed-slot-map'){const slots=x.model.anatomyPresenceSlots;slots.set(x.keys[2],9);restore=()=>{slots.set(x.keys[2],10);};}
   if(kind==='changed-point-map'){const points=x.model.anatomyZonePoints;x.model.anatomyZonePoints=new Map(points);restore=()=>{x.model.anatomyZonePoints=points;};}
   if(kind==='hidden-stage'){x.stage.hidden=true;restore=()=>{x.stage.hidden=false;};}
   if(kind==='collapsed-stage'){x.box(0,240);restore=()=>x.box(320,240);}
   if(kind==='owner-lost'){x.owner(false);restore=()=>x.owner(true);}
   if(kind==='scope-replaced'){const old=x.model.scope;x.model.scope={...old};restore=()=>{x.model.scope=old;};}
   if(kind==='document-hidden'){x.doc.hidden=true;x.doc.visibilityState='hidden';restore=()=>{x.doc.hidden=false;x.doc.visibilityState='visible';};}
   if(kind==='changed-slot-map')x.model.refreshAnatomicalPresence(); // same slot set, no new State proof
   else if(kind==='document-hidden')r.renderer.refreshPulse();
   else if(kind==='collapsed-stage')x.model.render(); // actual early-return source
   else r.direct(); // before any symbolic redraw
   assert(kind==='document-hidden'?r.canvas.hidden:r.read().every(row=>row.proof===0),kind+' old uniform is not painted');
   restore();r.direct();x.repeat(active);assert(r.read().every(row=>row.proof===0),kind+' no ordinary/same-token re-arm');
   assert(!x.pins[2].hasAttribute('data-overview-current-path'));
   x.publish(active);assert.equal(r.read()[10].proof,1,kind+' fresh current publication only');
  }
 });
 test(surface+' canvas loss or a stale loader callback cannot paint/revive another physical overview',async()=>{
  for(const kind of ['reparent-canvas','detach-canvas','owner-callback-reparent','geometry-lease-lost']){
   const x=harness(brain,scene,13),r=glOverview(x);x.draw();await r.start();const active=new Map([[x.keys[2],1]]);x.publish(active);
   assert.equal(r.read()[10].proof,1);const before=r.frames.length;
   if(kind==='reparent-canvas')r.canvas.parentElement={};
   if(kind==='detach-canvas')r.canvas.isConnected=false;
   if(kind==='geometry-lease-lost')r.env.admitted=false;
   if(kind==='owner-callback-reparent')x.owner(()=>{r.canvas.parentElement={};return true;});
   assert.equal(r.direct(),false);assert.equal(r.frames.length,before);assert.equal(r.lost(),1);assert(r.canvas.hidden);assert(!x.pins[2].hasAttribute('data-overview-current-path'));
   x.owner(true);const repaired=glOverview(x);await repaired.start();x.repeat(active);assert(repaired.read().every(row=>row.proof===0),kind+' old publication cannot paint replacement renderer');x.publish(active);assert.equal(repaired.read()[10].proof,1);
  }
  const x=harness(brain,scene,13),r=glOverview(x);x.draw();await r.start();const active=new Map([[x.keys[2],1]]);x.publish(active);
  const oldReader=r.reader();assert.equal(typeof oldReader,'function');
  const next=glOverview(x);await next.start();x.publish(active);assert.equal(next.read()[10].proof,1);
  assert.deepEqual(oldReader(true),[]);next.direct();assert.equal(next.read()[10].proof,1,'late old renderer cannot revoke current publication');
  // A deferred old loader is not entitled to install its callback.
  const stale=glOverview(x,{loadLater:true});stale.begin();await stale.settle();
  const current=glOverview(x);await current.start();stale.resolve();await stale.settle();
  assert.equal(x.model.anatomyRenderer,current.renderer);assert.equal(stale.reader(),null);
 });
 test(surface+' only complete R48 overview accepts one private proof reader; legacy and selected remain zero',()=>{
  for(const options of [{atlas:false},{selected:true},{rangesOverride:[{slot:0,start:0,count:3,rgb:[.3,.4,.5]}]}]){
   const x=harness(brain,scene,13),r=glOverview(x,options);let calls=0;
   r.renderer.setOverviewCurrentProof(()=>{calls++;return [3];});assert(r.direct());assert(r.read().every(row=>row.proof===0));assert.equal(calls,0);
  }
  for(const malformed of [[3,3],[13],['3'],Array(14).fill(0),Object.create({0:3,length:1}),null]){
   const x=harness(brain,scene,13),r=glOverview(x);let withdrawn=0;
   r.renderer.setOverviewCurrentProof(retire=>{if(retire){withdrawn++;return [];}return malformed;});
   assert(r.direct());assert(r.read().every(row=>row.proof===0));assert.equal(withdrawn,1);
   r.renderer.setOverviewCurrentProof(()=>[3]);r.direct();assert(r.read().every(row=>row.proof===0),'malformed reader cannot replace its own lineage');
  }
 });

 test(surface+' exact context loss keeps valid symbolic proof but replacement GL needs a new accepted publication',async()=>{
  for(const kind of ['context-loss','explicit-renderer-off']){
   const x=harness(brain,scene,13),r=glOverview(x);x.draw();await r.start();
   const active=new Map([[x.keys[2],1]]);x.publish(active);x.draw();
   const publication=x.model.overviewProofPublication;
   assert.equal(r.read()[10].proof,1);assert(x.pins[2].hasAttribute('data-overview-current-path'));assert(!x.proof(2));
   if(kind==='context-loss'){
    const source=read(surface==='Native'?native+'brain_anatomy_renderer.js':app+'brain-anatomy-renderer-v1.js');
    assert(source.includes("canvas.addEventListener('webglcontextlost',lost)"));
    r.renderer.lostForContextTest(); // exact installed listener body, not actual GL
    assert.equal(r.lost(),1);
   }else x.model.setAnatomicalSurface(false);
   await r.settle();x.draw();assert.equal(x.model.anatomyRenderer,null);
   assert.equal(x.model.overviewProofPublication,publication);
   assert(x.pins[2].hasAttribute('data-overview-current-path'));assert(x.proof(2),'confirmed symbolic proof remains');
   const replacement=glOverview(x);await replacement.start();x.repeat(active);replacement.direct();x.draw();
   assert(replacement.read().every(row=>row.proof===0),kind+' replacement cannot use retired physical publication');
   assert(x.pins[2].hasAttribute('data-overview-current-path'));assert(!x.proof(2),'active GL suppresses only symbolic hull');
   x.publish(active);assert.notEqual(x.model.overviewProofPublication,publication);
   assert.equal(replacement.read()[10].proof,1,'fresh actual publication, same exact roster');
   assert.equal(replacement.sets(),0);
  }
  // Existing aggregate cadence may publish while the fresh loader is in
  // flight. That new response is not a retired renderer publication.
  const x=harness(brain,scene,13),r=glOverview(x);x.draw();await r.start();
  const active=new Map([[x.keys[2],1]]);x.publish(active);
  const old=x.model.overviewProofPublication;r.renderer.lostForContextTest();
  const replacement=glOverview(x,{loadLater:true});replacement.begin();await replacement.settle();
  x.publish(active);assert.notEqual(x.model.overviewProofPublication,old);
  replacement.resolve();await replacement.settle();
  assert.equal(x.model.anatomyRenderer,replacement.renderer);assert.equal(replacement.read()[10].proof,1);
  assert(x.pins[2].hasAttribute('data-overview-current-path'));assert.equal(replacement.sets(),0);
 });

}
test('classic scene stays the exact canonical mirror without module export',()=>{
 const source=read(native+'shared_brain_scene.js'),classic=read('../pilotsuite/web/brain-scene.js');
 assert.equal(classic,source.replace('\nexport {BrainScene,brainZoneColors};\n',''));
});
