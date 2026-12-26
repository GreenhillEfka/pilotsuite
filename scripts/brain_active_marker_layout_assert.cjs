'use strict';
// Physical layout of the separate authored two-rule fixture only. No HA/
// timer authority, arbitrary camera collision or pixel occlusion claim.
const assert=require('node:assert/strict');
const {RULES}=require('./brain_active_marker_layout_fixture.cjs');
const EPS=.5;
const boxOK=b=>!!b&&['left','top','right','bottom','width','height'].every(k=>Number.isFinite(b[k]))&&b.width>0&&b.height>0&&Math.abs(b.right-b.left-b.width)<=EPS&&Math.abs(b.bottom-b.top-b.height)<=EPS;
const inside=(a,b)=>a.left>=b.left-EPS&&a.top>=b.top-EPS&&a.right<=b.right+EPS&&a.bottom<=b.bottom+EPS;
const disjoint=(a,b)=>a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top;
const finiteNonnegative=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
function clipRecordOK(c){
 return c?.valid===true&&typeof c.stage==='boolean'&&typeof c.x==='boolean'&&typeof c.y==='boolean'&&(c.x||c.y)&&boxOK(c.box)&&Array.isArray(c.radii)&&c.radii.length===4&&c.radii.every(r=>Array.isArray(r)&&r.length===2&&r.every(finiteNonnegative));
}
// The client/scrollport box, not the ancestor's border rect, clips descendants.
// All four corners must be in the convex rounded padding region. No .5px
// tolerance at the actual clip edge (a clipped pixel cannot be credited).
function insideClip(rect,clip){
 if(!boxOK(rect)||!clipRecordOK(clip))return false;
 const b=clip.box;if(clip.x&&(rect.left<b.left||rect.right>b.right)||clip.y&&(rect.top<b.top||rect.bottom>b.bottom))return false;
 if(!clip.x||!clip.y)return true;
 const corners=[[b.left,b.top,1,1],[b.right,b.top,-1,1],[b.right,b.bottom,-1,-1],[b.left,b.bottom,1,-1]];
 for(const x of [rect.left,rect.right])for(const y of [rect.top,rect.bottom])for(let i=0;i<4;i++){
  const [rx,ry]=clip.radii[i];if(!rx||!ry)continue;
  const [ox,oy,sx,sy]=corners[i],dx=(x-ox)*sx,dy=(y-oy)*sy;
  if(dx<rx&&dy<ry&&((rx-dx)/rx)**2+((ry-dy)/ry)**2>1)return false;
 }
 return true;
}
function rowClipOK(row,name,stageClip){
 const records=row.clips?.[name];return Array.isArray(records)&&records.length>0&&records.length<=64&&
   records.filter(c=>c.stage===true).length===1&&JSON.stringify(records.find(c=>c.stage===true))===JSON.stringify(stageClip)&&records.every(c=>insideClip(row[name],c));
}
function assertActiveMarkerFrame(frame,width,active){
 assert([320,1280].includes(width)&&frame?.width===width&&frame.height===780,'exact authored viewport');
 assert(active==='two'||active==='remaining','exact fixture path state');
 const viewport={left:0,top:0,right:width,bottom:frame.height,width,height:frame.height};
 assert(frame.stageVisible===true&&boxOK(frame.stage)&&clipRecordOK(frame.stageClip)&&frame.stageClip.stage&&frame.stageClip.x&&frame.stageClip.y&&frame.stageClip.box.left>frame.stage.left&&frame.stageClip.box.top>frame.stage.top&&frame.stageClip.box.right<frame.stage.right&&frame.stageClip.box.bottom<frame.stage.bottom,'actual stage client/rounded clip, not whole stage viewport');
 assert(Array.isArray(frame.rows)&&frame.rows.length===2,'exact two authored rule observations');
 const expected=active==='two'?['1','2']:['2'];assert.deepEqual(frame.numbers,expected,'exact current badge roster');
 const viewportClip={valid:true,stage:false,x:true,y:true,box:viewport,radii:[[0,0],[0,0],[0,0],[0,0]]};
 for(const [i,wanted] of RULES.entries()){
  const row=frame.rows[i],badgeExpected=active==='two'||i===1;
  assert(row?.key===wanted.key&&row.samePhysical===true&&row.name===wanted.name&&row.captionText===wanted.name&&row.accessible===true&&row.markerVisible===true&&row.markerAriaHidden===false,'exact physical rule marker and full accessible name');
  assert(row.captionDirect===true&&row.labelDirect===true&&row.captionAriaHidden===true&&row.captionVisible===true&&row.labelVisible===true,'visual-only direct caption and real label');
  for(const name of ['hit','caption','label'])assert(boxOK(row[name])&&insideClip(row[name],viewportClip)&&rowClipOK(row,name,frame.stageClip),'actual visible '+name+' within viewport and every ancestor clip');
  assert(row.hit.width>=44&&row.hit.height>=44,'preserve 44px marker hit target');assert(inside(row.label,row.caption),'label within caption (ellipsis allowed)');
  if(badgeExpected){assert(row.badgeCount===1&&row.badgeText===wanted.number&&row.badgeAriaHidden===true&&row.badgeDirect===true&&row.badgeVisible===true,'exact visual-only badge');
   assert(boxOK(row.badge)&&inside(row.badge,row.caption)&&insideClip(row.badge,viewportClip)&&rowClipOK(row,'badge',frame.stageClip),'badge real bounds and ancestor clips');assert(row.badge.right<=row.label.left+EPS&&disjoint(row.badge,row.label),'distinct badge/label do not overlap');
  }else assert(row.badgeCount===0&&row.badge===null&&row.clips?.badge===null,'retired rule cannot retain the badge');
 }
 assert(disjoint(frame.rows[0].caption,frame.rows[1].caption),'adjacent visible authored rule captions do not overlap');
 return true;
}
function pinFor(scene,key){return scene.locator('button.brain-region[data-node-type="rule"][data-brain-key="'+key+'"]');}
async function captureActiveMarkerIdentity(scene){
 const handles=[];
 try{for(const r of RULES){const pin=pinFor(scene,r.key);await pin.waitFor({state:'attached'});assert.equal(await pin.count(),1);const held=await pin.elementHandle();assert(held,'actual authored rule handle');handles.push(held);
   const named=scene.getByRole('button',{name:r.name,exact:true,includeHidden:true}).and(pin);assert.equal(await named.count(),1,'full original accessible name before active badge');assert(await named.evaluate((el,h)=>el===h,held),'same named rule before active badge');}
 }catch(error){for(const held of handles)await held.dispose();throw error;}
 return {handles,dispose:async()=>{for(const held of handles)await held.dispose();}};
}
async function readActiveMarkerFrame(scene,identity){
 assert(Array.isArray(identity?.handles)&&identity.handles.length===2);
 const accessible=[];for(const [i,r] of RULES.entries()){
  const named=scene.getByRole('button',{name:r.name,exact:true}).and(pinFor(scene,r.key));
  accessible.push(await named.count()===1&&await named.evaluate((el,held)=>el===held,identity.handles[i]));
 }
 return scene.evaluate((stage,{rules,held,accessible})=>{
  const doc=stage.ownerDocument,win=doc.defaultView;
  const rect=el=>{if(!el)return null;const r=el.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height};};
  const overflowClips=v=>['hidden','clip','auto','scroll','overlay'].includes(v),cssLength=(v,len)=>{const m=/^(\d+(?:\.\d+)?|\.\d+)(px|%)$/.exec(v)||(/^(0(?:\.0+)?)$/.test(v)?[v,'0','px']:null);return m?Number(m[1])*(m[2]==='%'?len/100:1):NaN;};
  function supportedVisualStyle(s){
   // Check the measured element itself as well as every ancestor. A clip
   // path or transparent mask can hide its whole border rectangle without
   // changing getBoundingClientRect/opacity. Ellipsis's ordinary overflow
   // is allowed; its own padding box does not clip its own border rectangle.
   if([s.clipPath,s.webkitClipPath,s.maskImage,s.webkitMaskImage,s.filter,s.webkitFilter].some(v=>v&&v!=='none')||s.clip&&s.clip!=='auto'||
      s.contentVisibility==='hidden'||((s.overflowX==='clip'||s.overflowY==='clip')&&s.overflowClipMargin&&!['0px','padding-box','padding-box 0px'].includes(s.overflowClipMargin))||
      !['visible','hidden','clip','auto','scroll','overlay'].includes(s.overflowX)||!['visible','hidden','clip','auto','scroll','overlay'].includes(s.overflowY))return false;
   try{if(s.transform!=='none'){const m=new win.DOMMatrixReadOnly(s.transform);if(!m.is2D||m.a!==1||m.b!==0||m.c!==0||m.d!==1)return false;}
     if(s.zoom&&s.zoom!=='normal'&&Number(s.zoom)!==1||s.scale&&!['none','1','1 1','1 1 1'].includes(s.scale)||s.rotate&&!['none','0deg'].includes(s.rotate)||s.translate&&s.translate!=='none')return false;
   }catch{return false;}
   return true;
  }
  const visible=el=>{if(!el?.isConnected||el.closest('[hidden]'))return false;const r=rect(el);if(!(r.width>0&&r.height>0))return false;let n=el,i=0;for(;n&&i<64;n=n.parentNode??n.host,i++){if(n.nodeType!==1)continue;const s=win.getComputedStyle(n);if(s.visibility!=='visible'||s.display==='none'||!(Number(s.opacity)>0)||!supportedVisualStyle(s))return false;}return n==null;};
  function clippingAncestor(n){
   const s=win.getComputedStyle(n),isStage=n===stage,paint=String(s.contain).split(/\s+/).some(v=>['paint','strict','content'].includes(v));
   const x=paint||overflowClips(s.overflowX),y=paint||overflowClips(s.overflowY);
   // A parent scale would also affect any nested clipping element, so
   // reject unsupported transforms even on nonclipping ancestors.
   if(!supportedVisualStyle(s))return {valid:false,stage:isStage};
   if(!x&&!y)return null;
   const b=rect(n),borders=[s.borderLeftWidth,s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth].map(v=>cssLength(v,0));
   const [bl,bt,br,bb]=borders,left=Math.max(b.left+bl,b.left+n.clientLeft),top=Math.max(b.top+bt,b.top+n.clientTop),
     right=Math.min(b.right-br,b.left+n.clientLeft+n.clientWidth),bottom=Math.min(b.bottom-bb,b.top+n.clientTop+n.clientHeight);
   const box={left,top,right,bottom,width:right-left,height:bottom-top};
   const radii=[s.borderTopLeftRadius,s.borderTopRightRadius,s.borderBottomRightRadius,s.borderBottomLeftRadius].map((v,i)=>{
    const parts=String(v).split(/\s+/);if(parts.length<1||parts.length>2)return [NaN,NaN];
    const rx=cssLength(parts[0],b.width),ry=cssLength(parts[1]??parts[0],b.height);
    return [Math.max(0,rx-(i===0||i===3?bl:br)),Math.max(0,ry-(i===0||i===1?bt:bb))];
   });
   // The unnormalized specified radii are a conservative subset when CSS
   // shrinks overlapping corner radii. Border/client rounding is inset.
   return {valid:[...borders,left,top,right,bottom,...radii.flat()].every(Number.isFinite),stage:isStage,x,y,box,radii};
  }
  function clips(el){
   if(!el)return null;const result=[];let n=el.parentNode??el.getRootNode()?.host,i=0;
   for(;n&&i<64;n=n.parentNode??n.host,i++){if(n.nodeType!==1)continue;const c=clippingAncestor(n);if(c)result.push(c);}
   if(n)result.push({valid:false,stage:false});return result;
  }
  const rows=rules.map((r,i)=>{const pins=stage.querySelectorAll('button.brain-region[data-node-type="rule"][data-brain-key="'+r.key+'"]'),pin=pins[0];const captions=pin?.querySelectorAll(':scope > .brain-rule-node-caption'),caption=captions?.[0],labels=caption?.querySelectorAll(':scope > .brain-rule-node-caption-label'),label=labels?.[0],badges=pin?.querySelectorAll('.brain-live-path-number'),badge=badges?.[0];
   return {key:r.key,samePhysical:pins.length===1&&pin===held[i],name:pin?.title??null,captionText:label?.textContent??null,accessible:accessible[i],markerVisible:visible(pin),markerAriaHidden:pin?.getAttribute('aria-hidden')==='true',captionDirect:captions?.length===1&&caption.parentElement===pin,labelDirect:labels?.length===1&&label.parentElement===caption,captionAriaHidden:caption?.getAttribute('aria-hidden')==='true',captionVisible:visible(caption),labelVisible:visible(label),badgeCount:badges?.length??0,badgeText:badge?.textContent??null,badgeAriaHidden:badge?.getAttribute('aria-hidden')==='true',badgeDirect:badge?.parentElement===caption,badgeVisible:visible(badge),hit:rect(pin),caption:rect(caption),label:rect(label),badge:rect(badge),clips:{hit:clips(pin),caption:clips(caption),label:clips(label),badge:clips(badge)}};
  });
  return {width:win.innerWidth,height:win.innerHeight,stageVisible:visible(stage),stage:rect(stage),stageClip:clippingAncestor(stage),rows,numbers:[...stage.querySelectorAll('.brain-live-path-number')].map(n=>n.textContent)};
 },{rules:RULES,held:identity.handles,accessible});
}
async function readLayoutResize(scene){
 return scene.evaluate(stage=>{const w=stage.ownerDocument.defaultView;return {width:w.innerWidth,height:w.innerHeight,stageWidth:stage.getBoundingClientRect().width,viewBoxWidth:stage.querySelector('.brain-drawing').viewBox.baseVal.width};});
}
async function verifyActiveMarkerLayout(page,scene,identity,width,active){
 const before=await readLayoutResize(scene);
 await page.setViewportSize({width,height:780});
 await page.waitForFunction(w=>window.innerWidth===w&&Math.abs(document.querySelector('.brain-drawing').viewBox.baseVal.width-document.querySelector('.brain-figure').getBoundingClientRect().width)<1,width,{timeout:3000});
 // Scroll only the two actual authored captions, not an entire tall stage.
 // If both rows including their hits do not fit together, fail closed.
 for(const row of RULES)await pinFor(scene,row.key).locator(':scope > .brain-rule-node-caption').scrollIntoViewIfNeeded({timeout:3000});
 const frame=await readActiveMarkerFrame(scene,identity);assertActiveMarkerFrame(frame,width,active);const after=await readLayoutResize(scene);
 assert(after.width===frame.width&&after.height===frame.height&&Math.abs(after.stageWidth-frame.stage.width)<.5,'same measured stage after resize');
 return {width,active,exactVisibleMarkers:2,activeBadges:active==='two'?2:1,fullAccessibleNames:true,adjacentCaptionsDisjoint:true,resize:{before,after},frame};
}
// Separate compact map contract: numbers are direct marker badges, not a
// caption strip. Keep the original marker hit minimum and viewport bound.
// This callback is evaluated on actual mounted badge nodes, not fixture data.
function readCompactMarkerGeometry(nodes){
 const visible=el=>{const style=getComputedStyle(el);return el.isConnected&&style.display!=='none'&&style.visibility==='visible'&&Number(style.opacity)>0;};
 return nodes.map(node=>{
  const pin=node.closest('.brain-region');if(!pin)return {id:null,number:node.textContent,direct:false,fit:false};
  const badge=node.getBoundingClientRect(),hit=pin.getBoundingClientRect();
  return {id:pin.dataset.brainKey,number:node.textContent,direct:pin.dataset.nodeType==='rule'&&node.parentElement===pin&&pin.querySelector('.brain-rule-node-caption')===null&&node.getAttribute('aria-hidden')==='true',fit:visible(node)&&visible(pin)&&badge.width>0&&badge.height>0&&badge.left>=0&&badge.right<=window.innerWidth&&hit.width>=44&&hit.height>=44};
 });
}
module.exports={assertActiveMarkerFrame,captureActiveMarkerIdentity,readActiveMarkerFrame,verifyActiveMarkerLayout,insideClip,RULES,readCompactMarkerGeometry};
