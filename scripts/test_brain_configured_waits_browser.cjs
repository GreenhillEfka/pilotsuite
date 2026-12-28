'use strict';
// Opt-in next-cycle authored actual-renderer UI fixture. The seven static
// descriptors are the exact a630d2c expected model independently witnessed by
// that genuine disabled-rule Core .12.3 backend fixture. THIS browser fixture
// has no HA, stock owner, real automation run, live wait or Original editor.
const assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path');
const fs=require('node:fs/promises'),{createHash}=require('node:crypto'),{once}=require('node:events');
const {pinnedCIWebKit,transport,transportOK,createRouteHandler,createServerHandler,observeResponse,observeFinished,finishOwned}=require('./brain_active_marker_layout_runtime.cjs');
const MODEL_JSON='{"incomplete": true, "sources": [{"kind": "event"}], "steps": [{"configured_alias": "Kurze Pause", "configured_delay_ms": 1000, "configured_operation": "delay", "path": "action/0", "targets": []}, {"configured_operation": "wait_template", "path": "action/1", "targets": []}, {"configured_operation": "wait_template", "configured_timeout_ms": 0, "configured_timeout_policy": "continue", "path": "action/2", "targets": []}, {"configured_operation": "wait_for_trigger", "configured_timeout_ms": 1500, "configured_timeout_policy": "abort", "path": "action/3", "targets": []}, {"configured_operation": "wait_for_trigger", "configured_timeout_policy": "default_continue", "configured_timeout_unresolved": true, "path": "action/4", "targets": []}, {"configured_operation": "wait_template", "configured_timeout_ms": 10000, "configured_timeout_policy": "default_continue", "path": "action/5", "targets": []}, {"configured_operation": "wait_for_trigger", "path": "action/6", "targets": []}], "targets": []}\n';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const MODEL_SHA='c84ec1072dc198afe50727790d79b2c47553ac1c9633ebae2d38e50c274b0f51';
assert.equal(digest(MODEL_JSON),MODEL_SHA);
const MODEL=JSON.parse(MODEL_JSON),anchor='binary_sensor.static_wait_anchor',rule='automation.static_wait_fixture',id='static_wait_fixture',name='Static Wait Fixture',zoneName='Wartezone';
const ruleRow={entity:rule,name,state:'off',editor_id:id,...MODEL};
const sourceKey=rule+':event',branches=Object.freeze(MODEL.steps.map(step=>'branch:'+step.path));
const EXPECTED_LABELS=Object.freeze([
 'Aktion 1 · Bezeichnung: Kurze Pause · Konfiguriert: Warten · 1 s',
 'Aktion 2 · Konfiguriert: Warten bis Bedingung erfüllt',
 'Aktion 3 · Konfiguriert: Warten bis Bedingung erfüllt · Zeitlimit: 0 s · Bei Zeitlimit: Fortsetzen',
 'Aktion 4 · Konfiguriert: Warten auf Auslöser · Zeitlimit: 1,5 s · Bei Zeitlimit: Abbrechen',
 'Aktion 5 · Konfiguriert: Warten auf Auslöser · Zeitlimit nicht aufgelöst · Bei Zeitlimit: Fortsetzen (Standard)',
 'Aktion 6 · Konfiguriert: Warten bis Bedingung erfüllt · Zeitlimit: 10 s · Bei Zeitlimit: Fortsetzen (Standard)',
 'Aktion 7 · Konfiguriert: Warten auf Auslöser']);
const EXPECTED_PAIRS=Object.freeze([[sourceKey,rule],...branches.map(key=>[rule,key])].map(Object.freeze));
const CASES=Object.freeze(['native-320','native-1280','packaged-app-320','packaged-app-1280']);
const NO_PROOF='.brain-running-path,.brain-verified-edge,.brain-resolved-target,.brain-timer-active,.brain-live-path-number,[data-brain-live-timer],[data-overview-current-path]';
const shape=x=>JSON.stringify(x);
function configuredWaitHTML(){
 // Existing authored-layout onDrill mechanism: one exact selected scope,
 // no HA actor, no fake authentication/watch/reader, no path receipt input.
 const spec={anchor,zoneName,ruleRow,deviceScope:{devices:[],players:[],cameras:[],parameters:[],inventoryCoverage:{sensorsIncomplete:false,topologyUnavailable:false,denseScopeWatched:true}}};
 return '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main id="mount"></main><script type="module">\n'+
 'import {mountNativeBrain} from "/native_brain.js";\n'+
 'const spec='+JSON.stringify(spec)+';\n'+
 'const host=document.querySelector("#mount");let brain,lease=null,drills=0,unexpected=0;\n'+
 'const states={[spec.anchor]:{entity_id:spec.anchor,state:"off",attributes:{device_class:"occupancy"}},[spec.ruleRow.entity]:{entity_id:spec.ruleRow.entity,state:"off",attributes:{id:spec.ruleRow.editor_id,current:0,last_triggered:null}}};\n'+
 'const current=anchor=>lease!==null&&lease.anchor===spec.anchor&&lease.scope===spec.deviceScope&&anchor===spec.anchor&&host.isConnected&&!document.hidden;\n'+
 'brain=mountNativeBrain(host,[{anchor:spec.anchor,name:spec.zoneName,state:"off"}],{selectionScopeCurrent:current,onOverview:()=>{lease=null;},onDrill:anchor=>{if(anchor!==spec.anchor||lease!==null||drills!==0){unexpected++;throw Error("unexpected authored drill");}drills++;lease={anchor,scope:spec.deviceScope};brain.showZone(anchor,[spec.ruleRow],[],true,false,[],spec.deviceScope);brain.updateSensors({...states});},onSelect:()=>{unexpected++;throw Error("unexpected authored device selection");},memberName:id=>id===spec.ruleRow.entity?spec.ruleRow.name:id});\n'+
 'window.waitFixture=Object.freeze({status:()=>({drills,unexpected,current:current(spec.anchor),ruleState:states[spec.ruleRow.entity].state,reportedRuns:states[spec.ruleRow.entity].attributes.current,lastTriggered:states[spec.ruleRow.entity].attributes.last_triggered})});\n'+
 '</script>';
}
function readWaitMap(stage){
 const doc=stage.ownerDocument,win=doc.defaultView;
 // Geometry is a bounded, conservative witness of the actual DOM. In
 // particular, nonempty authored boxes outside a clipping ancestor are
 // not visible captions, and a client rectangle alone is not a rounded
 // stage. The list below still proves complete (unellipsized) text.
 const overflowClip=value=>['hidden','clip','scroll','auto','overlay'].includes(value);
 const finiteBox=b=>b&&[b.left,b.top,b.right,b.bottom,b.width,b.height].every(Number.isFinite)&&b.width>0&&b.height>0&&b.right>b.left&&b.bottom>b.top;
 const inside=(p,r)=>p.x>r.left&&p.x<r.right&&p.y>r.top&&p.y<r.bottom;
 const intersect=(a,b)=>{a.left=Math.max(a.left,b.left);a.right=Math.min(a.right,b.right);a.top=Math.max(a.top,b.top);a.bottom=Math.min(a.bottom,b.bottom);};
 const translateOnly=css=>{
  if([css.rotate,css.scale,css.translate].some(value=>value&&value!=='none'))return false;
  const value=css.transform;if(!value||value==='none')return true;
  const m=/^matrix\(([^)]+)\)$/.exec(value),v=m?.[1].split(',').map(Number);
  return !!v&&v.length===6&&v.every(Number.isFinite)&&v[0]===1&&v[1]===0&&v[2]===0&&v[3]===1;
 };
 const radiusPair=(value,b)=>{
  const parts=String(value).trim().split(/\s+/);if(parts.length<1||parts.length>2)return null;
  const length=(s,size)=>{const m=/^(\d+(?:\.\d+)?|\.\d+)(px|%)?$/.exec(s);if(!m||!m[2]&&Number(m[1])!==0)return NaN;return Number(m[1])*(m[2]==='%'?size/100:1);};
  const rx=length(parts[0],b.width),ry=length(parts[1]??parts[0],b.height);
  return Number.isFinite(rx)&&Number.isFinite(ry)?[rx,ry]:null;
 };
 const rounded=(css,b,clip)=>{
  const corners=['borderTopLeftRadius','borderTopRightRadius','borderBottomRightRadius','borderBottomLeftRadius'];
  const radii=corners.map(key=>radiusPair(css[key],b));
  if(radii.some(r=>!r))return null;
  // CSS reduces overlapping corner radii together on the border box.
  // Retain these *outer* radii at the inset client edges, rather than
  // guessing a smaller inner radius; this can only withhold credit near
  // a rounded corner or scrollbar, not claim a clipped point is visible.
  const [tl,tr,br,bl]=radii,ratio=(extent,sum)=>sum>0?extent/sum:1,scale=Math.min(1,
   ratio(b.width,tl[0]+tr[0]),ratio(b.width,bl[0]+br[0]),ratio(b.height,tl[1]+bl[1]),ratio(b.height,tr[1]+br[1]));
  if(!Number.isFinite(scale)||scale<=0)return null;
  return {clip,radii:radii.map(r=>r.map(v=>v*scale))};
 };
 const roundedInside=(point,region)=>{
  const {clip,radii}=region;
  const distances=[[point.x-clip.left,point.y-clip.top],[clip.right-point.x,point.y-clip.top],
   [clip.right-point.x,clip.bottom-point.y],[point.x-clip.left,clip.bottom-point.y]];
  return inside(point,clip)&&radii.every(([rx,ry],i)=>{
   const [dx,dy]=distances[i];return rx===0||ry===0||dx>=rx||dy>=ry||((rx-dx)/rx)**2+((ry-dy)/ry)**2<1;
  });
 };
 const clipChain=node=>{
  const bounds={left:0,top:0,right:win.innerWidth,bottom:win.innerHeight},rounds=[];
  let foundStage=false,depth=0;
  if(![bounds.right,bounds.bottom].every(v=>Number.isFinite(v)&&v>0))return null;
  for(let n=node;n;n=n.parentElement){
   if(++depth>64||n.ownerDocument!==doc||!n.isConnected)return null;
   const css=win.getComputedStyle(n);
   if(css.display==='none'||css.visibility!=='visible'||!Number.isFinite(Number(css.opacity))||!(Number(css.opacity)>0)||
      [css.clipPath,css.webkitClipPath,css.maskImage,css.webkitMaskImage,css.maskBorderSource,css.webkitMaskBoxImageSource,css.filter,css.webkitFilter,css.perspective].some(v=>v&&v!=='none')||
      css.clip&&css.clip!=='auto'&&css.clip!=='none'||css.contentVisibility&&css.contentVisibility!=='visible'||!translateOnly(css)||
      css.zoom&&css.zoom!=='normal'&&Number(css.zoom)!==1)return null;
   const paint=/\b(?:paint|strict|content)\b/.test(css.contain??'');
   const clipX=n===stage||paint||overflowClip(css.overflowX),clipY=n===stage||paint||overflowClip(css.overflowY);
   if(n===stage)foundStage=true;
   if(!clipX&&!clipY)continue;
   const b=n.getBoundingClientRect(),l=n.clientLeft,t=n.clientTop,w=n.clientWidth,h=n.clientHeight;
   if(!finiteBox(b)||![l,t,w,h].every(Number.isFinite)||l<0||t<0||w<=0||h<=0)return null;
   // Integer client measurements can round outwards; inset by half a CSS
   // pixel. A tiny/boundary-only intersection is not a visible witness.
   const clip={left:Math.max(b.left,b.left+l)+.5,top:Math.max(b.top,b.top+t)+.5,
    right:Math.min(b.right,b.left+l+w)-.5,bottom:Math.min(b.bottom,b.top+t+h)-.5};
   if(clipX){bounds.left=Math.max(bounds.left,clip.left);bounds.right=Math.min(bounds.right,clip.right);}
   if(clipY){bounds.top=Math.max(bounds.top,clip.top);bounds.bottom=Math.min(bounds.bottom,clip.bottom);}
   const region=rounded(css,b,clip);if(!region)return null;
   if(region.radii.some(([rx,ry])=>rx>0&&ry>0)){
    // A one-axis rounded clip is ambiguous. Withhold the geometry credit
    // rather than invent a corner shape or count a clipped point.
    if(!clipX||!clipY)return null;rounds.push(region);
   }
  }
  if(!foundStage||bounds.right<=bounds.left||bounds.bottom<=bounds.top)return null;
  return {bounds,rounds};
 };
 const pointVisible=(p,geometry)=>!!geometry&&Number.isFinite(p?.x)&&Number.isFinite(p?.y)&&
  inside(p,geometry.bounds)&&geometry.rounds.every(region=>roundedInside(p,region));
 const captionVisible=caption=>{
  if(!caption)return false;
  try{
   const box=caption.getBoundingClientRect(),geometry=clipChain(caption);if(!finiteBox(box)||!geometry)return false;
   const overlap={left:box.left,top:box.top,right:box.right,bottom:box.bottom};intersect(overlap,geometry.bounds);
   if(overlap.right<=overlap.left||overlap.bottom<=overlap.top)return false;
   // A bounded strict interior witness is sufficient for a nonempty
   // caption intersection (the caption is intentionally ellipsized).
   // We do not infer full text fit, occlusion, or rendered pixels here.
   return [.125,.5,.875].some(x=>[.125,.5,.875].some(y=>pointVisible({
    x:overlap.left+(overlap.right-overlap.left)*x,y:overlap.top+(overlap.bottom-overlap.top)*y},geometry)));
  }catch{return false;}
 };
 const nodes=[...stage.querySelectorAll('button.brain-region[data-brain-key]')].map(pin=>{
  const caption=pin.querySelector(':scope > .brain-rule-node-caption'),css=win.getComputedStyle(pin);
  return {key:pin.dataset.brainKey,kind:pin.dataset.nodeType,connected:pin.isConnected,hidden:pin.hidden,
   caption:caption?.textContent??null,captionDirect:caption?.parentElement===pin,captionHidden:caption?.getAttribute('aria-hidden')??null,
   captionPresent:captionVisible(caption),
   title:pin.getAttribute('title'),ariaHidden:pin.getAttribute('aria-hidden'),tabindex:pin.getAttribute('tabindex'),pointer:css.pointerEvents};
 });
 const edges=[...stage.querySelectorAll('path[data-brain-edge-from][data-brain-edge-to]')].map(edge=>{
  const css=win.getComputedStyle(edge);let length=0,midpoint=false,geometry=null;
  try{geometry=clipChain(edge);length=edge.getTotalLength();const local=edge.getPointAtLength(length/2),ctm=edge.getScreenCTM(),point=local.matrixTransform(ctm);
   midpoint=pointVisible(point,geometry);
  }catch{}
  const painted=!!geometry&&['#b1bfdb','rgb(177, 191, 219)'].includes(css.stroke.toLowerCase())&&Number(css.strokeOpacity)>0&&parseFloat(css.strokeWidth)>0&&css.strokeDasharray!=='none';
  return {from:edge.getAttribute('data-brain-edge-from'),to:edge.getAttribute('data-brain-edge-to'),
   configured:edge.classList.contains('brain-configured-edge'),d:!!edge.getAttribute('d'),length:Number.isFinite(length)&&length>0,midpoint,painted};
 });
 return {nodes,edges};
}
function assertWaitMap(frame){
 assert.deepEqual(frame.nodes.map(node=>[node.key,node.kind]),[[sourceKey,'input'],[rule,'rule'],...branches.map(key=>[key,'branch'])]);
 assert(frame.nodes.every(node=>node.connected&&!node.hidden));
 const steps=frame.nodes.filter(node=>node.kind==='branch');
 assert.deepEqual(steps.map(node=>node.caption),EXPECTED_LABELS);
 for(let i=0;i<steps.length;i++){const node=steps[i];
  assert(node.captionDirect&&node.captionPresent);assert.equal(node.captionHidden,'true');assert.equal(node.title,'Regelschritt '+(i+1)+' · '+EXPECTED_LABELS[i]);
  assert.equal(node.ariaHidden,'true');assert.equal(node.tabindex,'-1');assert.equal(node.pointer,'none');
 }
 const expected=new Set(EXPECTED_PAIRS.map(shape)),seen=new Set();
 for(const edge of frame.edges){const key=shape([edge.from,edge.to]);assert(expected.has(key)&&!seen.has(key),'exact configured edge identity');
  seen.add(key);assert(edge.configured&&edge.d&&edge.length&&edge.midpoint&&edge.painted,'actual nonempty configured edge paint and path-own screen position');
 }
 // A missing projection is explicitly HOLD for complete map geometry, not
 // an invented edge, false current proof, or a request to force another pose.
 return EXPECTED_PAIRS.filter(pair=>!seen.has(shape(pair)));
}
function readTextFit(el){
 // Full list text, not the intentionally ellipsized visual map caption.
 const doc=el.ownerDocument,win=doc.defaultView,parent=el.closest('li'),row=parent?.getBoundingClientRect(),r=doc.createRange();r.selectNodeContents(el);
 const rects=[...r.getClientRects()],ordinary=node=>{const css=win.getComputedStyle(node);return node.isConnected&&css.display!=='none'&&css.visibility==='visible'&&Number(css.opacity)>0&&
  [css.clipPath,css.webkitClipPath,css.maskImage,css.webkitMaskImage,css.filter].every(v=>!v||v==='none')&&(!css.contentVisibility||css.contentVisibility==='visible');};
 const clip={left:0,right:win.innerWidth,top:0,bottom:win.innerHeight};
 let current=!!row;for(let n=el;current&&n;n=n.parentElement){
  current=ordinary(n);const css=win.getComputedStyle(n),box=n.getBoundingClientRect();
  const clipX=['hidden','clip','scroll','auto','overlay'].includes(css.overflowX),clipY=['hidden','clip','scroll','auto','overlay'].includes(css.overflowY);
  if(clipX){clip.left=Math.max(clip.left,box.left+n.clientLeft);clip.right=Math.min(clip.right,box.left+n.clientLeft+n.clientWidth);}
  if(clipY){clip.top=Math.max(clip.top,box.top+n.clientTop);clip.bottom=Math.min(clip.bottom,box.top+n.clientTop+n.clientHeight);}
 }
 return current&&rects.length>0&&rects.length<=64&&rects.every(box=>[box.left,box.right,box.top,box.bottom].every(Number.isFinite)&&box.width>0&&box.height>0&&
  box.left>=Math.max(row.left,clip.left)-.75&&box.right<=Math.min(row.right,clip.right)+.75&&box.top>=Math.max(row.top,clip.top)-.75&&box.bottom<=Math.min(row.bottom,clip.bottom)+.75);
}
async function assertNoRun(panel,stage){
 assert.equal(await panel.locator(NO_PROOF).count(),0);
 assert.equal(await stage.getAttribute('data-active-light-paths'),null);
 assert.equal(await panel.locator('.brain-active-path-cue').isVisible(),false);
 assert.equal(await panel.locator('.brain-completed-run-cue').isVisible(),false);
 assert.equal(await panel.locator('.brain-verified-lane').isVisible(),false);
 assert.equal(await panel.locator('.brain-active-paths li').count(),0);
 assert.equal(await panel.locator('.brain-timer-countdown:visible,[role="timer"]:visible').count(),0);
 const neutral=panel.locator('.brain-active-path-message');
 assert.equal(await neutral.textContent(),'Kein aktueller Live-Stand verfügbar.');
 assert.doesNotMatch(await panel.textContent(),/SYNTHETIC_PRIVATE|ps_static_wait_root_never_fired/);
}
async function exercise(page,origin,width){
 await page.goto(origin+'/');const panel=page.locator('.brain-panel'),stage=panel.locator('.brain-figure'),index=panel.locator('.brain-index');
 assert.equal(await panel.count(),1);
 await panel.getByRole('button',{name:'In '+zoneName+' zoomen',exact:true}).click();
 await panel.getByRole('heading',{name:'Zonenkarte: '+zoneName,exact:true}).waitFor();
 assert.equal(await panel.getAttribute('data-brain-level'),'zone');
 assert.equal(await panel.locator('[data-brain-list-step]').count(),0,'no free wait nodes in the zone overview');
 const status=()=>page.evaluate(()=>window.waitFixture.status());
 const current={drills:1,unexpected:0,current:true,ruleState:'off',reportedRuns:0,lastTriggered:null};
 assert.deepEqual(await status(),current);
 if(!await index.evaluate(el=>el.open))await index.locator(':scope > summary').click();
 const choose=index.locator('button[data-brain-configured-rule="'+rule+'"]');assert.equal(await choose.count(),1);
 await choose.click();await panel.getByRole('heading',{name:'Regelkarte: '+name,exact:true}).waitFor();
 assert.equal(await panel.getAttribute('data-brain-level'),'rule');
 const physicalStage=await stage.elementHandle();assert(physicalStage);
 const sameStage=()=>physicalStage.evaluate(el=>el.isConnected&&el===el.ownerDocument.querySelector('.brain-figure'));
 try{
  await stage.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>{
   const el=document.querySelector('.brain-figure'),svg=el?.querySelector('.brain-drawing');
   if(!svg||Math.abs(svg.viewBox.baseVal.width-el.getBoundingClientRect().width)>=1)return false;
   const keys=[...el.querySelectorAll('button.brain-region[data-brain-key]')].map(pin=>[pin.dataset.brainKey,pin.style.left,pin.style.top]);
   if(keys.length!==9||keys.some(row=>!Number.isFinite(parseFloat(row[1]))||!Number.isFinite(parseFloat(row[2]))))return false;
   const sample=JSON.stringify(keys),prior=window.__authoredWaitPose;
   const stable=prior?.stage===el&&prior.sample===sample?prior.stable+1:0;
   window.__authoredWaitPose={stage:el,sample,stable};return stable>=3;
  },null,{timeout:5000});
  await page.evaluate(()=>{delete window.__authoredWaitPose;});
  assert.equal(await page.evaluate(()=>innerWidth),width);assert.equal(await sameStage(),true);
  const frame=await stage.evaluate(readWaitMap),missing=assertWaitMap(frame);await assertNoRun(panel,stage);
  if(!await index.evaluate(el=>el.open))await index.locator(':scope > summary').click();
  assert.deepEqual(await index.locator('[data-brain-list-step]').evaluateAll(rows=>rows.map(row=>row.dataset.brainListStep)),branches);
  for(let i=0;i<branches.length;i++){
   const row=index.locator('[data-brain-list-step="'+branches[i]+'"]'),label=row.locator('.brain-configured-step-label'),action=row.getByRole('button',{name:'Regelschritt '+(i+1)+' hervorheben',exact:true});
   assert.equal(await row.count(),1);assert.equal(await label.count(),1);assert.equal(await action.count(),1);
   await label.scrollIntoViewIfNeeded();assert.equal(await label.textContent(),EXPECTED_LABELS[i]);assert.equal(await label.evaluate(readTextFit),true,'readable exact configured list label');
   await action.scrollIntoViewIfNeeded();const box=await action.boundingBox();assert(box&&box.width>=44&&box.height>=44);
   assert.equal(await action.getAttribute('aria-description'),EXPECTED_LABELS[i]);assert.equal(await action.getAttribute('aria-pressed'),'false');
  }
  const action=index.locator('[data-brain-step-focus="'+branches[3]+'"]');assert.equal(await action.count(),1);
  await action.focus();await action.press('Enter');assert.equal(await action.evaluate(el=>el.ownerDocument.activeElement===el),true);
  assert.deepEqual(await index.locator('[data-brain-step-focus][aria-pressed="true"]').evaluateAll(rows=>rows.map(row=>row.dataset.brainStepFocus)),[branches[3]]);
  const focused=await stage.locator('path[data-step-focus="selected"]').evaluateAll(rows=>rows.map(row=>[row.getAttribute('data-brain-edge-from'),row.getAttribute('data-brain-edge-to')]));
  assert.deepEqual(focused,missing.some(pair=>pair[1]===branches[3])?[]:[[rule,branches[3]]]);
  await assertNoRun(panel,stage);await action.press('Enter');assert.equal(await action.getAttribute('aria-pressed'),'false');
  const open=panel.getByRole('button',{name:'Auslöser, Bedingungen und Ziele',exact:true}),opener=await open.elementHandle();assert(opener);
  try{
   await open.click();const conditions=panel.getByRole('region',{name:'Konfigurierte Bedingungen',exact:true});
   assert.equal(await conditions.evaluate(el=>el.ownerDocument.activeElement===el),true);
   assert(await conditions.getByText('Zeigt, was eingestellt ist. Kein Nachweis, welche Bedingungen beim letzten Lauf erfüllt waren.',{exact:true}).isVisible());
   const targetList=conditions.locator('details.brain-configured-targets');assert.equal(await targetList.evaluate(el=>el.open),true);
   const targetRows=targetList.locator('li');assert.deepEqual(await targetRows.allTextContents(),EXPECTED_LABELS.map(label=>label.replace(/^Aktion /,'Schritt ')));
   for(let i=0;i<branches.length;i++){const row=targetRows.nth(i);await row.scrollIntoViewIfNeeded();assert.equal(await row.evaluate(readTextFit),true);}
   await conditions.getByRole('button',{name:'Zur Regelkarte',exact:true}).click();
   assert.equal(await opener.evaluate(el=>el.isConnected&&el.ownerDocument.activeElement===el),true);
  }finally{await opener.dispose();}
  assert.deepEqual(await status(),current);assert.equal(await sameStage(),true);
  await assertNoRun(panel,stage);
  return {drills:1,configuredSteps:7,drawnPairs:frame.edges.map(edge=>[edge.from,edge.to]),missingPairs:missing,localHighlight:true,fullListReadable:true,configurationReturn:true,positiveRunProof:false};
 }finally{await physicalStage.dispose();}
}
const assetsOK=x=>x&&Object.keys(x).length===3&&['/','/native_brain.js','/brain-scene-v5.js'].every(k=>Number.isSafeInteger(x[k]?.bytes)&&x[k].bytes>0&&x[k].bytes<=2*1024*1024&&/^[a-f0-9]{64}$/.test(x[k]?.sha256??''));
const serverClosed=x=>x&&x.closed===true&&x.listening===false&&x.connections===0&&x.sockets===0&&x.pending===0&&x.closeEvents===1;
const bump=(x,k)=>{x[k]=Math.min(4096,x[k]+1);};
async function runCase(caseName){
 assert(CASES.includes(caseName));const app=caseName.startsWith('packaged-app'),width=Number(caseName.split('-').at(-1));
 const book=transport(),track={sockets:new Set(),pending:new Set(),closeEvents:0},tasks=new Set();let server,browser,context,page,host=null,assets=null,result=null,error=null,stage='preload';
 try{
  const webkit=pinnedCIWebKit(require('playwright').webkit),root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const bytes={'/':Buffer.from(configuredWaitHTML(),'utf8'),'/native_brain.js':await fs.readFile(path.join(root,app?'brain-v7.js':'native_brain.js')),
   '/brain-scene-v5.js':await fs.readFile(path.join(root,app?'brain-scene-v5.js':'shared_brain_scene.js'))};
  assets=Object.fromEntries(Object.entries(bytes).map(([k,b])=>[k,{bytes:b.length,sha256:digest(b)}]));assert(assetsOK(assets));
  stage='server';server=http.createServer(createServerHandler(book,()=>host,bytes,track.pending));
  server.on('connection',socket=>{track.sockets.add(socket);socket.once('close',()=>track.sockets.delete(socket));socket.once('error',()=>bump(book,'serverErrors'));});
  server.on('error',()=>bump(book,'serverErrors'));server.on('clientError',(_error,socket)=>{bump(book,'serverErrors');socket.destroy();});server.on('close',()=>track.closeEvents++);
  const listening=once(server,'listening');server.listen(0,'127.0.0.1');await listening;const address=server.address();assert(address&&address.address==='127.0.0.1'&&Number.isSafeInteger(address.port)&&address.port>0);host='127.0.0.1:'+address.port;const origin='http://'+host;
  stage='launch';browser=await webkit.launch({timeout:15000});
  stage='context';context=await browser.newContext({viewport:{width,height:780},serviceWorkers:'block'});page=await context.newPage();page.setDefaultTimeout(5000);
  context.on('page',other=>{if(other!==page)bump(book,'popups');});context.on('serviceworker',()=>bump(book,'serviceWorkers'));context.on('requestfailed',()=>bump(book,'requestFailed'));
  context.on('response',response=>{const task=observeResponse(book,page,origin,response,assets);tasks.add(task);void task.then(()=>tasks.delete(task),()=>{tasks.delete(task);bump(book,'responseFaults');});});
  context.on('requestfinished',request=>observeFinished(book,page,origin,request));page.on('pageerror',()=>bump(book,'pageErrors'));page.on('crash',()=>bump(book,'pageCrashes'));page.on('websocket',()=>bump(book,'wsObserved'));
  stage='routes';await context.route('**/*',createRouteHandler(book,page,origin));await context.routeWebSocket(()=>true,socket=>{bump(book,'wsBlocked');try{void socket.close({code:1008,reason:'authored fixture'}).catch(()=>bump(book,'routeErrors'));}catch{bump(book,'routeErrors');}});
  stage='view';result=await exercise(page,origin,width);await Promise.all([...tasks]);
  assert(context.pages().length===1&&page.frames().length===1&&context.serviceWorkers().length===0&&transportOK(book,assets));
 }catch(e){error=e?.name==='AssertionError'?'assertion':e?.name==='TimeoutError'?'timeout':'other';}
 const closed=await finishOwned(context,browser,server,track);await Promise.all([...tasks]);
 const clean=closed.contextClosed===true&&closed.browserClosed===true&&serverClosed(closed.server)&&transportOK(book,assets);
 const status=error||!clean||!result?'RED':result.missingPairs.length?'HOLD_GEOMETRY':'PASS_AUTHORED_WAIT_UI_ONLY';
 console.log('CONFIGURED_WAIT_UI '+JSON.stringify({case:caseName,status,stage:error?stage:!clean?'cleanup':'done',error:error??(!clean?'cleanup':null),modelSha256:MODEL_SHA,result,assets,transport:book,...closed}));
 return status==='PASS_AUTHORED_WAIT_UI_ONLY';
}
async function main(){
 assert(!process.env.PILOTSUITE_PLAYWRIGHT&&!process.env.PILOTSUITE_WEBKIT_PATH&&!process.env.PILOTSUITE_BROWSER_ENGINE,'only pinned CI WebKit');
 const args=process.argv.slice(2);assert(args.length===2&&args[0]==='--case'&&CASES.includes(args[1]),'exactly one separately scheduled case');
 if(!await runCase(args[1]))process.exitCode=1;
}
if(require.main===module)main().catch(()=>{console.error('CONFIGURED_WAIT_UI RED setup');process.exitCode=1;});
module.exports={MODEL_JSON,MODEL_SHA,EXPECTED_LABELS,EXPECTED_PAIRS,configuredWaitHTML,readWaitMap,assertWaitMap,readTextFit,exercise};
