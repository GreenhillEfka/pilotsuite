'use strict';

// Symbolic positions, not a floor plan or dependencies between zones.
const BRAIN_SLOTS = [[-1,.65,.70], [1,.70,-.62], [-.80,-.60,-.70], [.82,-.65,.48]];
const BRAIN_CAMERA_HOME = Object.freeze({yaw:18, pitch:-12, distance:5});
const BRAIN_SCOPE_HOME = Object.freeze({...BRAIN_CAMERA_HOME, yaw:0, pitch:0});
const brainClamp = (value, min, max) => Math.min(max, Math.max(min, value));
const svgObject = name => document.createElementNS('http://www.w3.org/2000/svg', name);

// Shared by the canonical replay and the archived evidence view. Structure alone
// cannot illuminate a rule or connect a device report to that rule.
function brainDecisionEvidence(graph, count = Infinity) {
  const events = graph?.schema === 'pilotsuite-decision-graph/1' &&
    Array.isArray(graph.events) ? graph.events.slice(0, count) : [];
  const neuron = events.some(row => row.kind === 'neuron');
  const synapse = neuron && events.some(row => row.kind === 'synapse') &&
    Array.isArray(graph.edges) && graph.edges.some(edge =>
      edge.kind === 'trace_attested_branch' && edge.from === 'neuron' && edge.to === 'synapse');
  return {events, neuron, synapse, output:events.some(row => row.kind === 'output_report')};
}

// A screen-space chevron stays readable while the camera rotates.
function brainTraceDirection(sensor, branch, attested=false) {
  const dx=branch.x-sensor.x, dy=branch.y-sensor.y, span=Math.hypot(dx,dy);
  const from=sensor.r+2, to=branch.r+2;
  if (!(span>from+to+5)) {
    // At narrow scales a full chevron will collide with the markers. Keep
    // a neutral connector only for an already attested edge, not for layout.
    return attested&&Number.isFinite(span)&&span>=5?
      `M${sensor.x} ${sensor.y} L${branch.x} ${branch.y}`:'';
  }
  const x=dx/span, y=dy/span, a=branch.x-x*to, b=branch.y-y*to;
  const h=Math.min(10,(span-from-to)*.55), w=h*.55;
  return `M${sensor.x+x*from} ${sensor.y+y*from} L${a} ${b} M${a-x*h-y*w} ${b-y*h+x*w} L${a} ${b} L${a-x*h+y*w} ${b-y*h-x*w}`;
}

function brainPerspective({yaw, pitch, distance}, width, height, focal = .96 * Math.min(width, height)) {
  const rad = Math.PI / 180;
  const cy = Math.cos(yaw * rad), sy = Math.sin(yaw * rad);
  const cp = Math.cos(pitch * rad), sp = Math.sin(pitch * rad);

  return ([x,y,z]) => {
    const side = cy*x + sy*z, forward = cy*z - sy*x;
    const depth = distance - (sp*y + cp*forward);
    const scale = focal / depth;
    return {x:width/2 + side*scale, y:height/2 - (cp*y - sp*forward)*scale, depth, scale};
  };
}

// The named overview renderer and deliberate camera reveal use the same
// clipping and front-to-back collision rule. Hidden labels never occlude.
function brainNamedMarkerHidden(item,width,height,visibleFront) {
  const {x,y,hitWidth}=item;
  return x-hitWidth/2<0||x+hitWidth/2>width||y-22<0||y+22>height||
    visibleFront.some(other=>Math.abs(x-other.x)<(hitWidth+(other.hitWidth??44))/2&&Math.abs(y-other.y)<44);
}

// Presentation-only search over bounded camera orientations, not per draw.
// Exact already-projected named nodes are the entire candidate roster.
function brainNamedRevealCamera(start,projection,match) {
  const {width,height,focal,nodes}=projection;
  if(nodes.length>100||!nodes.every(node=>node.button?.hasAttribute('data-brain-zone-name')&&
    Number.isFinite(node.hitWidth)&&Array.isArray(node.world)&&node.world.length===3&&node.world.every(Number.isFinite)))return null;
  const yawOffsets=[0,...Array.from({length:11},(_,i)=>[15*(i+1),-15*(i+1)]).flat(),180];
  const pitches=[...new Set([start.pitch,...Array.from({length:11},(_,i)=>-75+i*15)])];
  const candidates=[],seen=new Set();
  for(const yaw of yawOffsets)for(const pitch of pitches){
    const id=yaw+':'+pitch;
    if(!seen.has(id)){seen.add(id);candidates.push({yaw,pitch,cost:Math.hypot(yaw,pitch-start.pitch)});}
  }
  candidates.sort((a,b)=>a.cost-b.cost);
  const distances=[...new Set([Math.max(4.15,Math.min(start.distance,5)),4.15])];
  for(const candidate of candidates)for(const distance of distances){
    const target={...start,yaw:start.yaw+candidate.yaw,pitch:candidate.pitch,distance,panX:0,panY:0};
    const lens=brainPerspective(target,width,height,focal),point=lens(match.world);
    if(!(point.depth>0)||!Number.isFinite(point.x)||!Number.isFinite(point.y))continue;
    target.panX=(width/2-point.x)/width;target.panY=(height/2-point.y)/height;
    if(Math.abs(target.panX)>.85||Math.abs(target.panY)>.85)continue;
    const stack=nodes.map(node=>{
      const p=lens(node.world);
      return {...p,node,hitWidth:node.hitWidth,x:p.x+target.panX*width,y:p.y+target.panY*height,r:p.scale*node.radius};
    }).sort((a,b)=>b.depth-a.depth).reverse();
    const visibleFront=[];
    for(const item of stack){
      if(!(item.r>0))continue;
      const hidden=brainNamedMarkerHidden(item,width,height,visibleFront);
      if(item.node===match){if(!hidden)return target;break;}
      if(!hidden)visibleFront.push(item);
    }
  }
  return null;
}

// Two sagittal hemispheres and a shallow rear underside, drawn as solid SVG
// surfaces. Coordinates are schematic, not anatomical or a floor plan.
const BRAIN_PROFILE = [[-1.6,.02],[-1.53,.39],[-1.28,.70],[-.89,.87],[-.47,1.02],
  [.02,1.07],[.48,1.03],[.96,.89],[1.39,.67],[1.63,.37],[1.66,.08],
  [1.50,-.22],[1.23,-.36],[.81,-.40],[.49,-.46],[.13,-.39],
  [-.23,-.56],[-.68,-.58],[-1.15,-.43],[-1.48,-.22]];
const BRAIN_FOLDS = [
  [[-1.38,.22],[-1.16,.41],[-.94,.37],[-.72,.60],[-.45,.54],[-.29,.75]],
  [[-1.39,-.07],[-1.14,.11],[-.93,.04],[-.67,.29],[-.43,.17],[-.13,.37]],
  [[-.94,-.32],[-.62,-.25],[-.41,-.09],[-.17,-.23],[.10,-.04],[.42,-.19],[.65,-.04]],
  [[-.31,.89],[-.06,.68],[.14,.79],[.37,.60],[.27,.39],[.57,.32],[.56,.12]],
  [[.37,.93],[.68,.74],[.80,.55],[1.06,.59],[1.29,.40],[1.49,.42]],
  [[.77,-.17],[.91,.02],[1.16,.04],[1.35,.24],[1.48,.21]],
];
function brainClosedPath(points) {
  return points.map((p,i) => {
    const n=points[(i+1)%points.length];
    const end=`${(p.x+n.x)/2} ${(p.y+n.y)/2}`;
    return i ? `Q${p.x} ${p.y} ${end}` : `M${end}`;
  }).join(' ') + ` Q${points[0].x} ${points[0].y} ${(points[0].x+points[1].x)/2} ${(points[0].y+points[1].y)/2} Z`;
}
function brainProjectedHull(points) {
  const sorted=[...points].sort((a,b)=>a.x-b.x||a.y-b.y);
  const half=sequence=>{
    const edge=[];
    for(const p of sequence){
      while(edge.length>1){
        const [u,v]=edge.slice(-2);
        if((v.x-u.x)*(p.y-u.y)-(v.y-u.y)*(p.x-u.x)>0)break;
        edge.pop();
      }
      edge.push(p);
    }
    return edge.slice(0,-1);
  };
  return [...half(sorted),...half(sorted.reverse())];
}
function brainSurface() {
  const shape=svgObject('g');shape.setAttribute('class','brain-anatomy');shape.setAttribute('aria-hidden','true');
  return {shape,lobes:[-1,1].map(side => {
    const hemisphere=svgObject('g');
    hemisphere.setAttribute('class','brain-hemisphere');
    const outline=svgObject('path');outline.setAttribute('class','brain-cortex');
    const dark=svgObject('path');dark.setAttribute('class','brain-cerebellum');
    const lobe=svgObject('path');lobe.setAttribute('class','brain-lobe-boundary');
    const folds=BRAIN_FOLDS.map(()=>{const path=svgObject('path');path.setAttribute('class','brain-fold');return path;});
    const rim=BRAIN_PROFILE.map(()=>{const path=svgObject('path');path.setAttribute('class','brain-cortex-rim');return path;});
    hemisphere.append(dark,...rim,outline,lobe,...folds);shape.append(hemisphere);
    return {side,hemisphere,outline,dark,lobe,folds,rim};
  })};
}
function drawBrainSurface(surface, project) {
  const open=points=>points.map((p,i)=>`${i?'L':'M'}${p.x} ${p.y}`).join(' ');
  for(const {side,outline,dark,lobe,folds,rim} of surface.lobes){
    const outside=(z,y)=>project([side*(.70+.14*(1-(z/1.7)**2-(y/1.2)**2)),y,z]);
    const edge=BRAIN_PROFILE.map(([z,y])=>outside(z,y));
    const inner=BRAIN_PROFILE.map(([z,y])=>project([side*.09,y*.94,z*.96]));
    outline.setAttribute('d',brainClosedPath(edge));
    rim.forEach((face,i)=>{
      const j=(i+1)%edge.length;
      face.setAttribute('d',open([edge[i],edge[j],inner[j],inner[i]])+' Z');
    });
    dark.setAttribute('d',brainClosedPath([[-1.44,-.16],[-1.33,-.40],[-1.12,-.66],[-.83,-.74],
      [-.51,-.66],[-.44,-.43],[-.65,-.28],[-1.02,-.16]].map(([z,y])=>outside(z,y))));
    lobe.setAttribute('d',open([[-.65,.85],[-.70,.57],[-.47,.38],[-.56,.18],[-.23,-.09],[-.30,-.40]].map(([z,y])=>outside(z,y))));
    folds.forEach((path,index)=>path.setAttribute('d',open(BRAIN_FOLDS[index].map(([z,y])=>outside(z,y)))));
  }
  for(const lobe of [...surface.lobes].sort((a,b)=>project([b.side,0,0]).depth-project([a.side,0,0]).depth)){
    surface.shape.append(lobe.hemisphere);
  }
}
// Spread profile anchors by opaque zone identity. Probe collisions without using
// zone names, meaning, order in HA, or invented dependencies.
function brainZoneAnchors(keys) {
  const slots=[[-1.18,.18],[-.62,.39],[.08,.38],[.74,.34],[1.23,.20],[-1.06,-.12],[-.37,-.10],[.38,-.11],
    [.95,-.10],[-.68,.13],[.52,.62],[-.1,.65],[.23,.11],[-.37,.13],[-.99,.53]];
  const sorted=[...keys].sort(), taken=new Set();
  return new Map(sorted.map(key=>{
    let hash=2166136261;
    for(const c of key)hash=Math.imul(hash^c.charCodeAt(0),16777619)>>>0;
    const total=2*slots.length;
    let slot=hash%total;
    while(taken.has(slot)&&taken.size<total)slot=(slot+1)%total;
    taken.add(slot);
    const [z,y]=slots[slot%slots.length];
    return [key,[slot<slots.length?.51:-.51,y,z]];
  }));
}

// Keep colors consistent for the same roster, regardless of display order.
function brainZoneColors(keys){
  return new Map([...keys].sort().map((key,index)=>[key,`hsl(${Math.round(index*137.508)%360} 72% 54%)`]));
}

// A frame-local index of already supplied presentation evidence. This never
// persists proof across calls or changes the owner's scope/expiry validation.
function brainEdgePairs(rows) {
  const index=new Map();
  if(Array.isArray(rows))for(const pair of rows){
    if(!Array.isArray(pair)||pair.length!==2||typeof pair[0]!=='string'||typeof pair[1]!=='string')continue;
    if(!index.has(pair[0]))index.set(pair[0],new Set());
    index.get(pair[0]).add(pair[1]);
  }
  return (a,b)=>index.get(a)?.has(b)===true;
}

class BrainScene {
  constructor(view, regions, onFailure) {
    this.view = view;
    this.stage = view.querySelector('.brain-figure');
    this.svg = view.querySelector('.brain-drawing');
    this.layer = view.querySelector('.brain-objects');
    this.regions = regions;
    this.overviewProofHost=view.parentElement;this.overviewProofDocument=this.stage.ownerDocument;
    this.overviewProofHostParent=this.overviewProofHost?.parentNode??null;
    this.overviewProofRoot=this.overviewProofHost?.getRootNode()??null;
    this.camera = {...BRAIN_CAMERA_HOME};
    this.zones = [];
    this.replayVisible = false;
    this.objects = [
      this.sphere([-.62,0,.24], .22, 'brain-sensor', 'S'),
      this.sphere([.60,.14,-.38], .22, 'brain-branch', 'R'),
      this.sphere([.38,-.48,.50], .22, 'brain-device', 'G'),
    ];
    this.edge = svgObject('path');
    this.edge.setAttribute('class', 'brain-edge');
    this.onFailure = onFailure;
    this.lifetime = new AbortController();
    this.resizeWindow=this.stage.ownerDocument.defaultView;
    // The projected rule layout can legitimately adjust its own stage
    // height. Coalesce real external resizes outside the observer delivery
    // cycle and skip the size that was already drawn.
    this.observer = new ResizeObserver(()=>{
      if(this.resizeFrame!=null)return;
      const changed=()=>{
        const box=this.stage.getBoundingClientRect(),last=this.lastDrawnSize;
        return !last||Math.abs(last.width-box.width)>.5||Math.abs(last.height-box.height)>.5;
      };
      if(!changed())return;
      this.resizeFrame=this.resizeWindow.requestAnimationFrame(()=>{
        this.resizeFrame=null;
        if(!this.lifetime.signal.aborted&&this.stage.isConnected&&changed()){this.clearOverviewSurfaceHover();this.draw();}
      });
    });
    this.observer.observe(this.stage);
    this.installControls();
    const clearHover=()=>this.clearOverviewSurfaceHover();
    this.stage.ownerDocument.addEventListener('visibilitychange',clearHover,{signal:this.lifetime.signal});
    this.stage.ownerDocument.addEventListener('scroll',clearHover,{capture:true,passive:true,signal:this.lifetime.signal});
    const root=this.stage.getRootNode();if(root!==this.stage.ownerDocument)root.addEventListener('scroll',clearHover,{capture:true,passive:true,signal:this.lifetime.signal});
    this.view.hidden = false;
    this.draw();
  }

  destroy() {
    this.cancelFlight();this.lastProjection=null;this.overviewRuleLayer?.remove();
    this.setAnatomicalSurface(false);
    this.observer.disconnect();
    if(this.resizeFrame!=null)this.resizeWindow.cancelAnimationFrame(this.resizeFrame);
    this.resizeFrame=null;this.lifetime.abort();this.syncOverviewCurrentProof(false);
  }

  // A future verified presentation may supply the already persisted
  // record and its complete active visual IDs. Current UI intentionally
  // passes null until actor/instance binding is proven.
  setAnatomicalSurface(enabled,onStatus=()=>{},presentation=null) {
    this.clearOverviewSurfaceHover();
    // Geometry fallback must not withdraw a still-current symbolic proof,
    // but that exact publication cannot paint a replacement GL mount.
    const proofBinding=this.overviewAnatomicalBinding;
    if(proofBinding&&proofBinding.renderer===this.anatomyRenderer&&proofBinding.load===this.anatomyLoad&&this.overviewProofPublication)
      (this.overviewRetiredGLPublications??=new WeakSet()).add(this.overviewProofPublication);
    this.overviewAnatomicalBinding=null;
    this.anatomyLoad?.abort();
    this.anatomyLoad=null;
    this.anatomyRenderer?.destroy();
    this.anatomyRenderer=null;
    delete this.stage.dataset.anatomyUnderlay;delete this.stage.dataset.brainInteriorPlacement;
    // Invalidate geometric markers with the exact renderer that owns them.
    // If the underlay was lost during a render, repaint once on the current
    // symbolic scope after that render, rather than recursing into draw().
    const hadZonePoints=!!this.anatomyZonePoints;
    this.anatomyZonePoints=null;delete this.stage.dataset.anatomyAnchored;
    if(hadZonePoints)queueMicrotask(()=>{
      if(!this.anatomyZonePoints&&!this.lifetime.signal.aborted&&this.stage.isConnected&&this.scope?.spatialOverview)this.draw();
    });
    this.anatomyStatus=null;this.anatomyMini=false;this.anatomyPresenceSlots=null;
    const mini=this.stage.dataset.anatomyMini==='true'&&!!this.scope&&!this.scope.spatialOverview;
    if(!enabled||(!this.scope?.spatialOverview&&!mini)||this.lifetime.signal.aborted)return;
    const controller=new AbortController(),overviewScope=this.scope;
    this.anatomyLoad=controller;this.anatomyStatus=onStatus;this.anatomyMini=mini;
    const current=()=>this.anatomyLoad===controller&&!controller.signal.aborted&&
      (this.scope?.spatialOverview||(this.anatomyMini&&!!this.scope));
    const failed=()=>{
      if(!current())return;
      this.setAnatomicalSurface(false);
      onStatus('fallback');
    };
    onStatus('loading');
    void import('./brain-anatomy-renderer-v1.js').then(module=>{
      if(!current())return null;
      return module.createBrainAnatomyRenderer(this.stage,{signal:controller.signal,onLost:failed,presentation});
    }).then(renderer=>{
      if(!renderer)return;
      if(!current()){renderer.destroy();return;}
      this.anatomyRenderer=renderer;
      this.anatomyPresenceSlots=mini?null:new Map(presentation?.presenceSlots??[]);
      const proofSlots=this.anatomyPresenceSlots,proofBindings=proofSlots?[...proofSlots]:null;
      if(!mini&&this.scope?.spatialOverview){
        const keys=this.scope.nodes.map(node=>node.button.dataset.brainKey),bindings=presentation?.presenceSlots??[];
        const distinct=new Set(keys),slots=new Map(bindings);
        // Keep the entire symbolic layout if even one visible zone is
        // missing/ambiguous. Never place unknown zones on an anatomical mesh.
        if(keys.length>0&&distinct.size===keys.length&&bindings.length===keys.length&&slots.size===keys.length&&
          keys.every(key=>Number.isInteger(slots.get(key))&&slots.get(key)>=0&&slots.get(key)<13)&&
          new Set(slots.values()).size===keys.length){
          const points=keys.map(key=>[key,renderer.pointForSlot(slots.get(key))]);
          if(this.anatomyRenderer!==renderer||!current())return;
          if(points.every(([,point])=>!!point)){
            this.cancelFlight();this.anatomyZonePoints=new Map(points);
            this.stage.dataset.anatomyAnchored='';
          }
        }
      }
      if(!mini)this.bindOverviewAnatomicalProof(renderer,overviewScope,controller,proofSlots,proofBindings);
      this.refreshAnatomicalPresence();this.draw();
      if(this.stage.dataset.anatomyUnderlay==='true')onStatus('ready');
    }).catch(failed);
  }

  drawAnatomicalSurface(width,height,focal) {
    const renderer=this.anatomyRenderer;if(!renderer)return;
    try{
      if(this.scope?.spatialOverview||this.anatomyMini){
        const drawn=renderer.draw(this.camera,width,height,focal);
        if(this.anatomyRenderer!==renderer)return;
        if(drawn){this.stage.dataset.anatomyUnderlay='true';return;}
      }
    }catch{/* Preserve the SVG and its graph if the enhancement fails. */}
    if(this.anatomyRenderer!==renderer)return;
    const status=this.anatomyStatus;
    this.setAnatomicalSurface(false);
    status?.('fallback');
  }

  sphere(world, radius, style, letter) {
    const element = svgObject('g');
    const circle = svgObject('circle');
    circle.setAttribute('class', style);
    element.append(circle);
    if (letter) {
      const label = svgObject('text');
      label.textContent = letter;
      element.append(label);
    }
    return {world, radius, element, circle};
  }

  setPage() {
    for (const item of this.zones) item.element.remove();
    this.zones = Array.from(this.regions.children, (button, index) => ({
      ...this.sphere(BRAIN_SLOTS[index], .44, 'brain-zone'), button,
    }));
    this.draw();
  }

  setReplay(visible) {
    this.replayVisible = visible;
    this.draw();
  }

  attestReplayPath(active) {
    this.replayAttested = active === true;
    if (!this.replayAttested) this.edge.remove();
    this.draw();
  }

  pulseLive(key, active, output = false) {
    for (const node of this.scope?.nodes ?? []) {
      if (node.button.getAttribute('data-brain-key') === key) {
        node.circle.classList.toggle(output ? 'brain-live-output-pulse' : 'brain-live-input-pulse', active);
        node.button.classList.toggle(output ? 'brain-region-live-output' : 'brain-region-live-input', active);
      }
    }
  }

  setConfiguredRoute(anchor, sources=0, targets=0) {
    this.configuredRoute?.group.remove();
    this.configuredRoute=null;
    if(anchor){
      const group=svgObject('g');group.setAttribute('class','brain-configured-route');
      const attach=(length,kind)=>Array.from({length:Math.min(length,4)},()=>{
        const other=this.sphere([0,0,0],.073,'brain-configured-'+kind);
        const edge=svgObject('path');edge.setAttribute('class','brain-configured-edge');
        group.append(edge,other.element);
        return {other,edge};
      });
      const rule=this.sphere([0,0,0],.1,'brain-configured-rule');
      this.configuredRoute={anchor,group,rule,inbound:attach(sources,'input'),outbound:attach(targets,'output')};
      group.append(rule.element);
    }
    this.draw();
  }

  setVerifiedRoute(anchor, live = false) {
    this.verifiedRoute?.group.remove();
    this.verifiedRoute = null;
    if (anchor) {
      const group=svgObject('g'), path=svgObject('path');
      group.setAttribute('class', live ? 'brain-verified-route brain-verified-live' : 'brain-verified-route');
      path.setAttribute('class',live?'brain-verified-edge':'brain-verified-edge brain-verified-history');
      const input=this.sphere([0,0,0],.09,'brain-verified-input');
      const rule=this.sphere([0,0,0],.10,'brain-verified-rule');
      group.append(path,input.element,rule.element);
      this.verifiedRoute={anchor,group,path,input,rule};
    }
    this.draw();
  }

  currentStockEffectPairs(){
    const read=this.semanticGraph?.proof?.currentStockEffect;
    try{
      if(typeof read!=='function'||this.scope?.spatialOverview||this.view.dataset.brainLevel!=='rule'||this.view.hidden||
         !this.view.isConnected||!this.stage.isConnected||this.stage.parentNode!==this.view)return [];
      const rows=read();
      return Array.isArray(rows)&&Object.isFrozen(rows)&&rows.length===5&&rows.every(row=>Array.isArray(row)&&Object.isFrozen(row)&&
        row.length===2&&row.every(id=>typeof id==='string'))?rows:[];
    }catch{return [];}
  }

  currentStockWaitingPairs(){
    const read=this.semanticGraph?.proof?.currentStockWaiting;
    try{
      if(typeof read!=='function'||this.scope?.spatialOverview||this.view.dataset.brainLevel!=='rule'||this.view.hidden||
         !this.view.isConnected||!this.stage.isConnected||this.stage.parentNode!==this.view)return [];
      const rows=read();
      const dense=value=>Array.isArray(value)&&Object.isFrozen(value)&&Reflect.ownKeys(value).length===value.length+1&&
        Array.from({length:value.length},(_,i)=>Object.getOwnPropertyDescriptor(value,String(i))).every(d=>d?.enumerable===true&&Object.hasOwn(d,'value'));
      if(!dense(rows)||rows.length<2||rows.length>4||
         rows.some(row=>!dense(row)||row.length!==3||
           typeof row[0]!=='string'||typeof row[1]!=='string'||!['reached','passed','false'].includes(row[2]))||
         rows.filter(row=>row[2]==='reached').length!==2||new Set(rows.map(row=>JSON.stringify(row.slice(0,2)))).size!==rows.length)return [];
      return rows;
    }catch{return [];}
  }

  semanticRenderKey() {
    // All semantic proof styles, including live/historical, running, timer,
    // resolved, configuration and focus, plus layout-affecting scope data.
    // State badges/labels and live pulses are updated directly by the owner.
    // Draw may pass the exact effect rows just painted, so expiry between
    // drawing and recording the key cannot cache a stale active frame.
    const effectRows=arguments.length?arguments[0]:(this.currentStockEffectPairs?.()??[]);
    const waitingRows=arguments.length>1?arguments[1]:(this.currentStockWaitingPairs?.()??[]);
    return JSON.stringify([this.semanticGraph,this.manualEdges,this.camera,effectRows,waitingRows,
      this.stage.hasAttribute('data-brain-rule-frame'),
      this.stage.hasAttribute('data-brain-primary-viewport'),this.stage.hasAttribute('data-brain-mini-viewport'),
      this.scope?.spatialOverview,this.scope?.structure,
      (this.scope?.nodes??this.zones).map(({button,world,radius,hitWidth})=>[
        button?.dataset.brainKey,button?.dataset.nodeType,button?.getAttribute('aria-pressed'),
        world,radius,hitWidth])]);
  }

  setSemanticGraph(links, proof=null) {
    this.semanticGraph=links?{links,proof}:null;
    // The owner still revalidates current state, authorization and expiry
    // synchronously before every call. Skip only an already painted,
    // visually equivalent frame; geometry changes use their own draw path.
    const last=this.lastSemanticDraw;
    if(last&&last.scope===this.scope&&!this.view.hidden&&last.key===this.semanticRenderKey()){
      const {width,height}=this.stage.getBoundingClientRect();
      if(width>0&&height>0&&width===last.width&&height===last.height)return;
    }
    this.draw();
  }

  setManualEdges(pairs) {
    const key=JSON.stringify(pairs);
    if(this.manualEdgesKey===key)return;
    this.manualEdgesKey=key;this.manualEdges=pairs;this.draw();
  }

  highlightRegion(key) {
    // Focus is presentation-only: do not recalculate the stage height or
    // marker positions during pointerdown/focus before the click completes.
    this.regionFocus=key;
    for (const [region, volume] of this.zoneVolumes??[]) {
      volume.classList.toggle('is-focused',region===key);
    }
  }

  refreshAnatomicalPresence() {
    if(!this.anatomyRenderer||!this.anatomyPresenceSlots||!this.scope?.spatialOverview)return;
    const active=(this.scope.nodes??[]).flatMap(({button})=>{
      const slot=this.anatomyPresenceSlots.get(button?.dataset.brainKey);
      return button?.dataset.zonePresence==='on'&&Number.isInteger(slot)?[slot]:[];
    });
    this.anatomyRenderer.setActiveSlots(active);
  }

  setSelectedCurrentPath(active) {
    // Only the already selected anatomical surface can reflect its proved
    // running path; overview presence remains a separate existing signal.
    if(this.anatomyMini===true&&this.scope?.spatialOverview===false)
      this.anatomyRenderer?.setSelectedActive?.(active===true);
  }

  setZonePresence(key, state) {
    const volume=this.zoneVolumes?.get(key);
    if(volume?.getAttribute('data-presence')!==state)volume?.setAttribute('data-presence',state);
    this.refreshAnatomicalPresence();
  }

  setSelectedPresence(current) {
    // A selected atlas can reflect only the exact current zone State.
    // Never route occupancy through the selected active-path animation.
    if(this.anatomyMini===true&&this.scope?.spatialOverview===false)
      this.anatomyRenderer?.setSelectedPresence?.(typeof current==='function'?current:null);
  }

  setAnatomicalPalette(palette) {
    this.anatomicalPalette=palette;
    const fallback=brainZoneColors((this.scope?.nodes??this.zones).map(node=>node.button.dataset.brainKey));
    for(const [key,volume] of this.zoneVolumes??[])
      volume.setAttribute('fill',palette?.get(key)??fallback.get(key)??'hsl(0 72% 54%)');
  }

  // A publication belongs to one exact existing aggregate response and
  // physical overview mount. Camera paints and State feeds may only narrow
  // this receipt; a new accepted publication is the sole way to re-arm it.
  syncOverviewCurrentProof(publication=null,refreshAnatomy=true) {
    const doc=this.overviewProofDocument,scope=this.scope,host=this.overviewProofHost;
    const validPublication=value=>{try{return !!value&&typeof value==='object'&&Object.isFrozen(value)&&typeof value.current==='function'&&value.current()===true;}catch{return false;}};
    const roster=()=>{
      if(!doc||!host||this.scope!==scope||scope?.spatialOverview!==true||this.regions.dataset.zoneHulls!=='symbolic'||
        this.lifetime.signal.aborted||doc.hidden||doc.visibilityState==='hidden'||!host.isConnected||host.ownerDocument!==doc||host.hidden||
        !this.overviewProofHostParent||!this.overviewProofRoot||host.parentNode!==this.overviewProofHostParent||host.getRootNode()!==this.overviewProofRoot||
        !this.view.isConnected||this.view.ownerDocument!==doc||this.view.parentElement!==host||this.view.hidden||
        !this.stage.isConnected||this.stage.ownerDocument!==doc||this.stage.parentElement!==this.view||this.stage.hidden||
        !this.regions.isConnected||this.regions.ownerDocument!==doc||this.regions.parentElement!==this.stage||this.regions.hidden||
        !Array.isArray(scope.nodes)||!scope.nodes.length||scope.nodes.length>13)return null;
      const {width,height}=this.stage.getBoundingClientRect();
      if(!Number.isFinite(width)||width<=0||!Number.isFinite(height)||height<=0)return null;
      const keys=new Map();
      for(const node of scope.nodes){
        const button=node?.button,key=button?.dataset?.brainKey;
        if(!button?.isConnected||button.ownerDocument!==doc||button.parentElement!==this.regions||!this.regions.contains(button)||
          !button.hasAttribute('data-brain-zone-name')||typeof key!=='string'||!/^binary_sensor\.[a-z0-9_]{1,160}$/.test(key)||keys.has(key))return null;
        keys.set(key,button);
      }
      return keys;
    };
    let physical=roster();const clearPin=pin=>{if(pin?.hasAttribute('data-overview-current-path'))pin.toggleAttribute('data-overview-current-path',false);};
    const retire=()=>{
      for(const pin of this.overviewProofPins?.values()??[])clearPin(pin);
      if(scope?.spatialOverview===true&&Array.isArray(scope.nodes))for(const node of scope.nodes)clearPin(node?.button);
      this.overviewProofPins=null;this.overviewProofScope=null;this.overviewProofKeys=null;
    };
    if(publication===false)retire();
    else if(publication&&publication!==this.overviewProofPublication){
      // A late prior publication cannot retire, replace or extend a newer
      // receipt. An invalid new publication still has no paint authority.
      const live=validPublication(publication);physical=roster();
      if(live){
        this.overviewProofPublication=publication;
        if(physical){
          for(const [key,pin] of this.overviewProofPins??[])if(physical.get(key)!==pin)clearPin(pin);
          this.overviewProofScope=scope;this.overviewProofPins=physical;
          this.overviewProofKeys=new Set([...physical].filter(([,pin])=>pin.hasAttribute('data-overview-current-path')).map(([key])=>key));
        }else retire();
      }else if(!validPublication(this.overviewProofPublication))retire();
    }
    const pins=this.overviewProofPins,keys=this.overviewProofKeys;
    if(pins){
      const live=validPublication(this.overviewProofPublication);physical=roster();
      if(!live||!physical||scope!==this.overviewProofScope||
        physical.size!==pins.size||[...pins].some(([key,pin])=>physical.get(key)!==pin))retire();
      else {
        for(const key of keys)if(!pins.get(key).hasAttribute('data-overview-current-path'))keys.delete(key);
        for(const [key,pin] of pins)if(!keys.has(key))clearPin(pin);
      }
    }else if(scope?.spatialOverview===true&&Array.isArray(scope.nodes))for(const node of scope.nodes)clearPin(node?.button);
    for(const [key,volume] of this.zoneVolumes??[]){
      const wanted=this.overviewProofKeys?.has(key)===true&&!this.stage.hasAttribute('data-anatomy-underlay')&&volume.getAttribute('data-zone-volume')===key;
      if(volume.hasAttribute('data-overview-current-proof')!==wanted)volume.toggleAttribute('data-overview-current-proof',wanted);
    }
    // Only the existing owner publication/withdrawal may request a repaint.
    // Renderer preflight and ordinary camera draws never re-enter it.
    if(refreshAnatomy&&publication!==null)this.anatomyRenderer?.refreshOverviewCurrentProof?.();
  }

  bindOverviewAnatomicalProof(renderer,scope,load,slots,bindings) {
    if(renderer?.geometryMode!=='brain-volume-r48-v1'||!scope?.spatialOverview||!load||
      !Array.isArray(bindings)||bindings.length!==13||!(slots instanceof Map))return;
    const expected=new Map(bindings),points=this.anatomyZonePoints;
    if(!(points instanceof Map)||points.size!==13||expected.size!==13||new Set(expected.values()).size!==13||
      [...expected.values()].some(slot=>!Number.isInteger(slot)||slot<0||slot>=13))return;
    const expectedPoints=new Map(points);
    const owns=()=>this.anatomyRenderer===renderer&&this.anatomyLoad===load;
    const current=()=>owns()&&!load.signal.aborted&&this.scope===scope&&this.anatomyPresenceSlots===slots&&slots.size===13&&
      this.stage.hasAttribute('data-anatomy-anchored')&&this.anatomyZonePoints===points&&points.size===13&&
      Array.isArray(scope.nodes)&&scope.nodes.length===13&&new Set(scope.nodes.map(node=>node.button.dataset.brainKey)).size===13&&
      scope.nodes.every(node=>expected.has(node.button.dataset.brainKey))&&
      [...expected].every(([key,slot])=>slots.get(key)===slot&&points.has(key)&&points.get(key)===expectedPoints.get(key));
    if(!current())return;
    const bound=renderer.setOverviewCurrentProof?.(retire=>{
      if(!owns())return []; // A late old renderer cannot retire a new mount.
      if(retire||!current()){this.syncOverviewCurrentProof(false,false);return [];}
      // Read the same sticky publication before EVERY GL draw, including
      // direct presence/visibility redraws. No drawing or publication here.
      this.syncOverviewCurrentProof(null,false);
      if(!owns())return [];
      if(!current()){this.syncOverviewCurrentProof(false,false);return [];}
      return this.overviewProofScope===scope&&!this.overviewRetiredGLPublications?.has(this.overviewProofPublication)?
        [...(this.overviewProofKeys??[])].map(key=>expected.get(key)):[];
    });
    if(bound===true&&owns())this.overviewAnatomicalBinding={renderer,load};
  }

  drawZoneRegions(spheres, stack, width, height, project) {
    const group=this.regionHulls??=svgObject('g');group.setAttribute('class','brain-zone-hulls');
    group.setAttribute('aria-hidden','true');
    const order=[...spheres].sort((a,b)=>b.depth-a.depth);
    const keep=new Set();
    const palette=brainZoneColors((this.scope?.nodes??this.zones).map(node=>node.button.dataset.brainKey));
    for(const node of order){
      if(!node.button||node.x<0||node.y<0||node.x>width||node.y>height)continue;
      const key=node.button.dataset.brainKey;
      const active=key===this.regionFocus;
      const existing=this.zoneVolumes??=new Map();
      let volume=existing.get(key);
      if(!volume){
        volume=svgObject('path');
        volume.setAttribute('fill',this.anatomicalPalette?.get(key)??palette.get(key)??'hsl(0 72% 54%)');
        volume.setAttribute('data-zone-volume',key);
        existing.set(key,volume);
      }
      this.setZonePresence(key,node.button.dataset.zonePresence??'unknown');
      const [x,y,z]=node.world;
      // Model-space extents: orientation and overlap change on orbit, not
      // merely marker size or distance to the next visible screen label.
      const cloud=[project([x,y+.20,z]),project([x,y-.19,z])];
      for(const [dy,band] of [[-.12,.78],[.025,1],[.14,.72]]){
        for(let i=0;i<8;i++){
          const a=i*Math.PI/4;
          cloud.push(project([x+Math.cos(a)*.33*band,y+dy,z+Math.sin(a)*.43*band]));
        }
      }
      const hull=brainProjectedHull(cloud);
      if(hull.length<3)continue;
      volume.setAttribute('class',active?'brain-zone-hull is-focused':'brain-zone-hull');
      volume.setAttribute('d',brainClosedPath(hull));keep.add(key);
      const next=group.children[keep.size-1]??null;
      if(next!==volume)group.insertBefore(volume,next);
    }
    for(const [key,volume] of this.zoneVolumes??[]){
      if(!keep.has(key)){volume.remove();this.zoneVolumes.delete(key);}
    }
    this.syncOverviewCurrentProof();
    stack.push({element:group,depth:Infinity});
  }

  setScope(letter, reset, structure = true, spatialOverview = false, goUp = null, adopt = null, retainSelectedAnatomy = false) {
    this.cancelFlight();this.lastProjection=null;
    const keepSelected=retainSelectedAnatomy===true&&!reset&&!spatialOverview&&this.scope?.spatialOverview===false&&
      this.anatomyMini===true&&this.stage.dataset.anatomyMini==='true';
    if(!spatialOverview&&!keepSelected&&(this.anatomyLoad||this.anatomyRenderer))this.setAnatomicalSurface(false);
    this.layer.replaceChildren();
    this.scope = {
      structure, spatialOverview, goUp,
      anchor:letter ? this.sphere([0,0,0], .22, 'brain-zone', letter) : null,
      nodes:Array.from(this.regions.children, button => {
        const edge = svgObject('line');
        edge.setAttribute('class', 'brain-structure');
        const style = button.getAttribute('data-node-type');
        const node = this.sphere([0,0,0], .16,
          style === 'output' ? 'brain-device brain-output-node' : style === 'input' ? 'brain-sensor brain-input-node' : 'brain-sensor');
        if (button.getAttribute('data-readback') === 'changed') node.circle.classList.add('brain-readback-pulse');
        return {...node, button, edge};
      }),
    };
    this.syncOverviewCurrentProof?.();
    if (adopt && this.resumeGesture?.(adopt)) {
      // Continue applying the same contact movement after the native read.
    } else if (reset) {
      this.cancelGesture?.();
      this.camera = spatialOverview ? {...BRAIN_CAMERA_HOME,yaw:57,pitch:9} : {...BRAIN_SCOPE_HOME};
    }
    this.draw();
  }

  scopeLayout(width) {
    if(this.stage.dataset)delete this.stage.dataset.brainInteriorPlacement;
    const {anchor, nodes} = this.scope;
    const onAnatomy=()=>{
      const renderer=this.anatomyRenderer;if(!this.anatomyMini||!renderer)return;
      // An optional whole, exact selected GroupPlan can place the physical
      // member batch in the same retained volume frame. No branch/rule
      // point is promoted, and no partial set is committed on retirement.
      if(renderer.geometryMode==='brain-volume-r48-v1'&&typeof renderer.selectedInteriorPoints==='function'){
        const level=this.view.dataset.brainLevel,group=level==='device'?this.selectedInteriorGroup:null;
        const keys=nodes.map(node=>node.button?.dataset.brainKey);
        if(!['zone','device'].includes(level)||level==='device'&&!group||
           nodes.some((node,i)=>!keys[i]||['rule','branch','condition','helper'].includes(node.button?.dataset.nodeType)||
             /^(?:automation|scene|script|timer|counter|schedule|input_[a-z_]+)\./.test(keys[i])))return;
        const points=renderer.selectedInteriorPoints(keys,group);
        if(!this.anatomyMini||this.anatomyRenderer!==renderer||!Array.isArray(points)||points.length!==nodes.length||
           points.some(point=>!Array.isArray(point)||point.length!==3||!point.every(Number.isFinite)))return;
        for(let i=0;i<nodes.length;i++)nodes[i].world=points[i];
        if(this.stage.dataset)this.stage.dataset.brainInteriorPlacement='true';
        return;
      }
      // Retain the exact selected volume behind the existing device graph,
      // but do not paint independent boundary hashes as a physical cluster.
      // Device-level entity geometry remains schematic until the separate
      // admitted interior cluster/zoom contract is validated.
      if(this.view.dataset.brainLevel==='device'&&renderer.geometryMode==='brain-volume-r48-v1')return;
      // A lookup can synchronously retire its own selected lease and clear
      // this.anatomyRenderer via onLost. Keep the already computed symbolic
      // positions unless this whole layout still belongs to the same renderer.
      const positions=[];
      for(const node of nodes){
        if(!this.anatomyMini||this.anatomyRenderer!==renderer)return;
        const point=renderer.pointForSelectedEntity?.(node.button?.dataset.brainKey);
        if(!this.anatomyMini||this.anatomyRenderer!==renderer)return;
        if(point)positions.push([node,point]);
      }
      for(const [node,point] of positions)node.world=point;
    };
    // Dedicated Brain and the selected-zone Mini use the responsive CSS
    // minimum for projection, picking and the surface. The Mini's deep
    // views retain their previous sizing. The camera is not reset.
    const viewportMin=(this.stage.hasAttribute('data-brain-primary-viewport')||this.stage.hasAttribute('data-brain-mini-viewport'))?
      Math.ceil(parseFloat(this.stage.ownerDocument.defaultView.getComputedStyle(this.stage).minHeight)||0):0;
    if (this.scope.spatialOverview) {
      const height=Math.max(viewportMin,266,Math.min(width*.78,390));
      this.stage.style.height=`${height}px`;
      const keys=nodes.map(node=>node.button.dataset.brainKey), positions=brainZoneAnchors(keys);
      nodes.forEach((node,index)=>{
        node.world=this.anatomyZonePoints?.get(keys[index])??positions.get(keys[index]);node.radius=.115;
        node.button.classList.add('brain-region-spatial');
        // Named zone labels use a bounded, shared drawing/hit rectangle.
        // Overlapping or clipped labels remain reachable in the complete
        // named index rather than drawing over neighboring names.
        if(node.button.hasAttribute('data-brain-zone-name')){
          node.hitWidth=Math.max(44,Math.min(150,width*.45,Math.max(58,(node.button.dataset.brainZoneName?.length??0)*7.5+18)));
          // The HTML label is the zone marker. No extra unlabeled SVG dot
          // should remain when overlapping names are hidden.
          node.element.setAttribute('visibility','hidden');
        }else{
          // The older read-only, symbolic surface has no named marker
          // contract. Preserve its numbered index, not the native geometry.
          delete node.hitWidth;node.button.dataset.brainMarker=String(index+1);
        }
      });
      return {nodes, height, focal:Math.min(width,height)*1.48};
    }
    const frameFor=height=>{
      this.stage.style.height=`${height}px`;
      if(!this.anatomyMini||this.anatomyRenderer?.geometryMode!=='brain-volume-r48-v1')
        return {height,focal:1.15*Math.max(width,height)};
      // The selected R48 mesh is centered and scaled to at most 1.8 in
      // every axis. At the existing reset distance 5 its minimum depth
      // is 4.1: 2*.9*2.2/4.1 < 1 on either axis. Limit the *lens*, not
      // the camera or world points, so explicit zoom/rotation still work.
      // Measure after setting the layout height; use this same stage
      // rectangle for the SVG, markers and closed WebGL volume.
      const box=this.stage.getBoundingClientRect();
      width=box.width;height=box.height;
      if(!Number.isFinite(width)||width<=0||!Number.isFinite(height)||height<=0)return {width:0,height:0,focal:0};
      return {width,height,focal:Math.min(1.15*Math.max(width,height),2.2*Math.min(width,height))};
    };
    if(this.semanticGraph){
      const ruleFrame=this.stage.hasAttribute('data-brain-rule-frame');
      const lanes=['input','condition','rule','branch','helper','output','device'].filter(lane=>nodes.some(node=>node.button.dataset.nodeType===lane));
      const wholeZone=this.stage.hasAttribute('data-brain-complete-map');
      if(wholeZone||ruleFrame&&width<520){
        const columns=wholeZone?Math.max(1,Math.min(6,Math.floor(width/126))):Math.max(1,Math.min(3,Math.floor(width/88)));
        const groups=lanes.map(lane=>nodes.filter(node=>node.button.dataset.nodeType===lane));
        const count=groups.reduce((sum,group)=>sum+Math.ceil(group.length/columns),0);
        const frame=frameFor(Math.max(viewportMin,300,30+count*(wholeZone?78:64)));
        const {height,focal}=frame,scale=focal/BRAIN_SCOPE_HOME.distance;
        if(!focal)return {nodes:[],...frame};
        let base=0;
        for(const group of groups){
          group.forEach((node,index)=>{
            const row=Math.floor(index/columns),size=Math.min(columns,group.length-row*columns);
            node.world=[((index%columns+.5)/size-.5)*width*.86/scale,
              (.5-(base+row+.5)/Math.max(1,count))*height*.88/scale,(index%2-.5)*.12];
            node.radius=7/scale;node.hitWidth=Math.min(wholeZone?116:86,width/size-8);
          });
          base+=Math.ceil(group.length/columns);
        }
        onAnatomy();return {nodes,...frame};
      }
      const frame=frameFor(Math.max(viewportMin,300,Math.min(520,175+Math.ceil(nodes.length/4)*34)));
      const {height,focal}=frame,scale=focal/BRAIN_SCOPE_HOME.distance;
      if(!focal)return {nodes:[],...frame};
      lanes.forEach((lane,column)=>{
        const local=nodes.filter(node=>node.button.dataset.nodeType===lane);
        local.forEach((node,index)=>{
          node.world=[((column+.5)/lanes.length-.5)*width*.9/scale,
            (.5-(index+.5)/local.length)*height*.76/scale,(index%2-.5)*.24];
          node.radius=7/scale;node.hitWidth=Math.min(86,width/lanes.length-4);
        });
      });
      onAnatomy();return {nodes,...frame};
    }
    const columns = Math.min(Math.max(1, nodes.length), Math.max(1, Math.floor(width / 106)));
    const frame=frameFor(Math.max(viewportMin,240,104+Math.ceil(nodes.length/columns)*62));
    const {height,focal}=frame;
    if(!focal)return {nodes:[],...frame};
    if (!anchor) return frame.width===undefined?{nodes:[],height}:{nodes:[],...frame};
    // Fit the whole scope on entry, keeping even the outermost points in front of the orbit camera.
    const scale = focal / BRAIN_SCOPE_HOME.distance;
    const cell = width / columns;
    anchor.world = [0, (height/2 - (nodes.length ? 39 : height/2)) / scale, 0];
    nodes.forEach((node, i) => {
      const start = Math.floor(i / columns) * columns;
      const rowSize = Math.min(columns, nodes.length - start);
      node.world = [(i % columns + .5 - rowSize/2)*cell/scale,
        (height/2 - 88 - Math.floor(i / columns)*62)/scale, 0];
      node.hitWidth = Math.min(148, cell - 12);
      node.radius = 9 / scale;
    });
    anchor.radius = 17 / scale;
    onAnatomy();return {nodes:[anchor, ...nodes],...frame};
  }

  draw() {
    if (this.view.hidden){this.overviewRuleLayer?.remove();this.anatomyRenderer?.retireSelectedInteriorPoints?.();if(this.stage?.dataset)delete this.stage.dataset.brainInteriorPlacement;return;}
    try {
      const drawn=this.render();
      // A height/layout change can also change the actual width. A newer
      // rectangle is not the selected frame that was just drawn; retain
      // its actual projection size so the existing resize observer can
      // detect the mismatch rather than skipping the needed next draw.
      const selectedFrame=drawn&&this.anatomyMini&&this.anatomyRenderer?.geometryMode==='brain-volume-r48-v1'&&
        this.lastProjection?.scope===this.scope?this.lastProjection:null;
      const {width,height}=selectedFrame??this.stage.getBoundingClientRect();this.lastDrawnSize={width,height};
      this.lastSemanticDraw=drawn?{scope:this.scope,key:this.semanticRenderKey(this.lastDrawnCurrentEffectPairs??[],this.lastDrawnCurrentWaitingPairs??[]),width,height}:null;
      this.onHitGeometryChanged?.();
    } catch {
      const focused = this.view.getRootNode().activeElement ?? this.view.ownerDocument.activeElement;
      const lostFocus = this.view.contains(focused) ? focused : null;
      this.cancelFlight();this.lastProjection=null;
      this.setAnatomicalSurface(false);
      this.observer.disconnect();
      if(this.resizeFrame!=null)this.resizeWindow.cancelAnimationFrame(this.resizeFrame);
      this.resizeFrame=null;this.view.hidden = true;
      this.onFailure(lostFocus);
    }
  }

  // One explicit stock overview rule, separate from selected entity edges
  // and the native aggregate. Use only this frame's final visible endpoints.
  paintOverviewRuleConnection(visibleFront){
    const clear=()=>{this.overviewRuleLayer?.remove();};
    try{
      const scope=this.scope,doc=this.overviewProofDocument,host=this.overviewProofHost,read=this.readOverviewRulePair;
      const physical=()=>typeof read==='function'&&this.readOverviewRulePair===read&&this.scope===scope&&scope?.spatialOverview===true&&
        !this.lifetime.signal.aborted&&doc&&!doc.hidden&&doc.visibilityState!=='hidden'&&host?.isConnected&&host.ownerDocument===doc&&!host.hidden&&
        host.parentNode===this.overviewProofHostParent&&host.getRootNode()===this.overviewProofRoot&&
        this.view.parentElement===host&&this.view.isConnected&&!this.view.hidden&&this.view.dataset.brainLevel==='overview'&&
        this.stage.parentElement===this.view&&this.stage.isConnected&&!this.stage.hidden&&this.stage.ownerDocument===doc&&
        this.regions.parentElement===this.stage&&this.regions.isConnected&&!this.regions.hidden&&
        this.svg.parentElement===this.stage&&this.svg.isConnected&&this.layer.parentElement===this.svg&&
        (()=>{const box=this.stage.getBoundingClientRect();return Number.isFinite(box.width)&&Number.isFinite(box.height)&&box.width>0&&box.height>0;})();
      if(!physical()){clear();return;}
      const pair=read(),own=(row,key)=>{const d=row&&Object.getOwnPropertyDescriptor(row,key);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;};
      if(!Object.isFrozen(pair)||!pair||Reflect.ownKeys(pair).length!==5||!['configured','historical','current'].includes(own(pair,'kind'))||
         !/^automation\.[a-z0-9_]{1,128}$/.test(own(pair,'rule'))||typeof own(pair,'step')!=='string'||
         ![own(pair,'from'),own(pair,'to')].every(id=>typeof id==='string'&&/^binary_sensor\.[a-z0-9_]{1,160}$/.test(id))||pair.from===pair.to||!physical()){clear();return;}
      const endpoint=key=>{
        const nodes=scope.nodes.filter(node=>node.button?.dataset.brainKey===key);
        if(nodes.length!==1)return null;
        const button=nodes[0].button,visible=visibleFront.filter(node=>node.button===button);
        if(visible.length!==1||!button.isConnected||button.ownerDocument!==doc||button.parentElement!==this.regions||button.hidden||
           !button.hasAttribute('data-brain-zone-name'))return null;
        const p=visible[0];return [p.x,p.y,p.r].every(Number.isFinite)&&p.r>0?p:null;
      };
      const a=endpoint(pair.from),b=endpoint(pair.to);
      const geometry=a&&b&&brainTraceDirection(a,b,pair.kind!=='configured');
      if(!geometry){clear();return;}
      const line=svgObject('path');
      line.setAttribute('class',pair.kind==='current'?'brain-current-effect-path':pair.kind==='historical'?'brain-verified-edge brain-verified-history':'brain-configured-edge');
      line.setAttribute('data-brain-overview-rule-from',pair.from);line.setAttribute('data-brain-overview-rule-to',pair.to);
      line.setAttribute('data-brain-overview-rule-kind',pair.kind);line.setAttribute('d',geometry);
      if(read()!==pair||!physical()||endpoint(pair.from)!==a||endpoint(pair.to)!==b){clear();return;}
      this.overviewRuleLayer??=svgObject('g');
      this.overviewRuleLayer.setAttribute('aria-hidden','true');this.overviewRuleLayer.setAttribute('pointer-events','none');
      this.overviewRuleLayer.replaceChildren(line);this.svg.insertBefore(this.overviewRuleLayer,this.layer);
    }catch{clear();}
  }

  render() {
    this.lastDrawnCurrentEffectPairs=[];this.lastDrawnCurrentWaitingPairs=[];
    let {width, height:stageHeight} = this.stage.getBoundingClientRect();
    if (!Number.isFinite(width)||width<=0||!Number.isFinite(stageHeight)||stageHeight<=0) {
      this.anatomyRenderer?.retireSelectedInteriorPoints?.();if(this.stage?.dataset)delete this.stage.dataset.brainInteriorPlacement;
      this.syncOverviewCurrentProof?.(false);this.graphEdges?.replaceChildren();this.overviewRuleLayer?.remove();return;
    }
    const scoped = this.scope && this.scopeLayout(width);
    if(scoped?.width!==undefined)width=scoped.width;
    const height = scoped?.height ?? stageHeight;
    if(width<=0||height<=0){
      this.anatomyRenderer?.retireSelectedInteriorPoints?.();if(this.stage?.dataset)delete this.stage.dataset.brainInteriorPlacement;
      this.lastProjection=null;this.syncOverviewCurrentProof?.(false);this.graphEdges?.replaceChildren();this.overviewRuleLayer?.remove();return;
    }
    this.lastProjection=scoped?{scope:this.scope,width,height,focal:scoped.focal,nodes:scoped.nodes}:null;
    this.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    const lens = brainPerspective(this.camera, width, height, scoped?.focal);
    const project = world => {
      const p=lens(world);
      return {...p,x:p.x+(this.camera.panX??0)*width,y:p.y+(this.camera.panY??0)*height};
    };
    const spheres = (scoped?.nodes ?? [...this.zones, ...(this.replayVisible ? this.objects : [])]).map(item => {
      const point = project(item.world);
      const radius = point.scale * item.radius;
      item.element.setAttribute('transform', `translate(${point.x} ${point.y})`);
      item.circle.setAttribute('r', radius);
      item.circle.classList.toggle('is-selected', item.button?.getAttribute('aria-pressed') === 'true');
      return {...item, ...point, r:radius};
    });
    const stack = [...spheres];
    if (scoped && this.scope.spatialOverview) {
      this.surface ??= brainSurface();
      drawBrainSurface(this.surface,project);
      this.drawAnatomicalSurface(width,height,scoped.focal);
      stack.push({element:this.surface.shape, depth:Infinity});
      if(this.regions.dataset.zoneHulls==='symbolic')this.drawZoneRegions(spheres,stack,width,height,project);
    } else if (scoped) {
      if(this.anatomyMini)this.drawAnatomicalSurface(width,height,scoped.focal??.96*Math.min(width,height));
      const [anchor, ...children] = spheres;
      for (const {edge,x,y} of this.scope.structure ? children : []) {
        edge.setAttribute('x1', anchor.x); edge.setAttribute('y1', anchor.y);
        edge.setAttribute('x2', x); edge.setAttribute('y2', y);
        stack.push({element:edge, depth:Infinity});
      }
    } else if (this.replayVisible && this.replayAttested) {
      const [sensor, branch] = spheres.slice(this.zones.length);
      this.edge.setAttribute('d', brainTraceDirection(sensor, branch));
      stack.push({element:this.edge, depth:(sensor.depth + branch.depth) / 2});
    } else {
      this.edge.remove();
      if (!this.replayVisible) for (const item of this.objects) item.element.remove();
    }
    const byKey=!this.scope?.spatialOverview&&(this.semanticGraph||this.manualEdges?.length)?
      new Map(spheres.map(node=>[node.button?.dataset.brainKey,node])):null;
    if(this.semanticGraph&&!this.scope?.spatialOverview){
      const {links,proof}=this.semanticGraph;
      this.graphEdges??=svgObject('g');this.graphEdges.replaceChildren();
      const paintEdges=(effectRows,waitingRows)=>{
      const isVerified=brainEdgePairs(proof?.pairs),isResolved=brainEdgePairs(proof?.resolved),
        isTimer=brainEdgePairs(proof?.activeTimers),isRunning=brainEdgePairs(proof?.running),
        isAssociation=brainEdgePairs(proof?.configuration),isFocused=brainEdgePairs(proof?.focused),isEffect=brainEdgePairs(effectRows);
      const waiting=new Map(waitingRows.map(([a,b,kind])=>[JSON.stringify([a,b]),kind]));
      const inFrame=point=>[point.x,point.y,point.r].every(Number.isFinite)&&point.r>0&&point.x>=0&&point.x<width&&point.y>=0&&point.y<height;
      const paint=[];
      for(const [a,b] of links){
        const left=byKey.get(a),right=byKey.get(b);
        if(!left||!right)continue;
        const verified=isVerified(a,b);
        const resolved=isResolved(a,b);
        const activeTimer=isTimer(a,b);
        const running=isRunning(a,b);
        const association=isAssociation(a,b),effect=!association&&isEffect(a,b);
        const offered=waiting.size?waiting.get(JSON.stringify([a,b])):null;
        const wait=offered&&inFrame(left)&&inFrame(right)&&(association?offered==='passed'||offered==='false':offered==='reached')?offered:null;
        // A false guard is an evaluated relation to the reached else
        // arm, not an accepted condition or a live output edge.
        const span=Math.hypot(right.x-left.x,right.y-left.y);
        if(!Number.isFinite(span)||!Number.isFinite(left.r)||!Number.isFinite(right.r))continue;
        const geometry=association?(span>=5?`M${left.x} ${left.y} L${right.x} ${right.y}`:''):
          brainTraceDirection(left,right,!!(wait||effect||running||activeTimer||verified));
        // A logical relation can be present without drawable screen geometry.
        // Re-evaluate the exact pair on every camera render; never manufacture
        // a short edge or count an empty SVG path as a visible connection.
        if(!geometry)continue;
        const line=svgObject('path');
        line.setAttribute('class',wait?(wait==='false'?'brain-stock-wait-condition-false':'brain-stock-wait-read-path'):association?'brain-rule-association':effect?'brain-current-effect-path':running?'brain-running-path':activeTimer?'brain-timer-active':verified?(proof.live?'brain-verified-edge brain-verified-live':'brain-verified-edge brain-verified-history'):
          resolved?'brain-resolved-target':'brain-configured-edge');
        if(wait)line.setAttribute('data-brain-wait-result',wait);
        const focused=isFocused(a,b);
        if(focused)line.setAttribute('data-step-focus','selected');
        else if(proof?.focused?.length){
          line.setAttribute('data-step-focus','other');
          line.setAttribute('opacity',wait||effect||running||activeTimer||verified||resolved?'.65':'.24');
        }else if((proof?.running?.length||effectRows.length||waitingRows.length)&&!wait&&!effect&&!running&&!activeTimer&&!verified&&!resolved)
          line.setAttribute('opacity','.42');
        if(focused)line.style.strokeWidth=wait||effect||running||activeTimer||verified||resolved?'4':'3';
        line.setAttribute('d',geometry);
        // Identity is already present in the same admitted marker/list pair.
        line.setAttribute('data-brain-edge-from',a);line.setAttribute('data-brain-edge-to',b);
        paint.push({line,wait:!!wait,rank:wait?6:effect?5:running?4:activeTimer?3:verified?2:resolved?1:0});
      }
      return paint;
      };
      // Check the exact current relation immediately before semantic paint.
      // If it retires during geometry/class assembly, paint the same logical
      // edges once more in their original neutral/historical/native styles.
      let effectRows=this.currentStockEffectPairs?.()??[],waitingRows=this.currentStockWaitingPairs?.()??[];
      let paint=paintEdges(effectRows,waitingRows);
      if(effectRows.length&&JSON.stringify(this.currentStockEffectPairs?.()??[])!==JSON.stringify(effectRows)){
        effectRows=[];paint=paintEdges(effectRows,waitingRows);
      }
      // A clipped, omitted or retired waiting relation cannot make a
      // partial active chain. Keep the same configured geometry neutral.
      if(waitingRows.length&&(paint.filter(item=>item.wait).length!==waitingRows.length||
         JSON.stringify(this.currentStockWaitingPairs?.()??[])!==JSON.stringify(waitingRows))){
        waitingRows=[];paint=paintEdges(effectRows,waitingRows);
      }
      this.lastDrawnCurrentEffectPairs=effectRows;this.lastDrawnCurrentWaitingPairs=waitingRows;
      this.graphEdges.append(...paint.sort((a,b)=>a.rank-b.rank).map(item=>item.line));
      this.svg.insertBefore(this.graphEdges,this.layer);
    }else this.graphEdges?.remove();
    if(this.manualEdges?.length&&!this.scope?.spatialOverview){
      this.manualLayer??=svgObject('g');this.manualLayer.replaceChildren();
      this.manualLayer.setAttribute('aria-hidden','true');
      for(const [a,b] of this.manualEdges){
        const left=byKey.get(a),right=byKey.get(b);
        if(!left||!right)continue;
        const line=svgObject('path');
        line.setAttribute('class','brain-manual-path');
        // No arrow: configured manual scope, not causal flow.
        line.setAttribute('d',`M${left.x} ${left.y} L${right.x} ${right.y}`);
        this.manualLayer.append(line);
      }
      this.svg.insertBefore(this.manualLayer,this.layer);
    }else this.manualLayer?.remove();
    const layout=this.configuredRoute;
    if(layout&&this.scope?.spatialOverview){
      const center=spheres.find(node=>node.button?.dataset.brainKey===layout.anchor);
      if(center){
        const [x,y,z]=center.world, sign=z>0?-1:1;
        const place=(node, world)=>{
          const at=project(world), r=at.scale*node.radius;
          node.element.setAttribute('transform',`translate(${at.x} ${at.y})`);
          node.circle.setAttribute('r',r);
          return {...at,r};
        };
        const rule=place(layout.rule,[x,y+.32,z+sign*.25]);
        for(const [side,edges] of [[-1,layout.inbound],[1,layout.outbound]]){
          edges.forEach(({other,edge},index)=>{
            const point=place(other,[x+side*.48,y+.32+(index-(edges.length-1)/2)*.24,z+sign*(.48+index*.17)]);
            edge.setAttribute('d',side===-1?brainTraceDirection(point,rule):brainTraceDirection(rule,point));
          });
        }
        this.svg.append(layout.group);
      }else layout.group.remove();
    }else layout?.group.remove();
    const route=this.verifiedRoute;
    if (route && this.scope?.spatialOverview) {
      const center=spheres.find(node=>node.button?.dataset.brainKey===route.anchor);
      if (center) {
        const [x,y,z]=center.world;
        const sign=z>0?-1:1;
        const point=(node, world)=>{
          const at=project(world), r=at.scale*node.radius;
          node.element.setAttribute('transform',`translate(${at.x} ${at.y})`);
          node.circle.setAttribute('r',r);
          return {...at,r};
        };
        const input=point(route.input,[x,y-.35,z+sign*.16]);
        const rule=point(route.rule,[x,y+.32,z+sign*.31]);
        route.path.setAttribute('d',brainTraceDirection(input,rule));
        this.svg.append(route.group);
      } else route.group.remove();
    }else route?.group.remove();
    // Painter's order, with the same front-to-back order for HTML hit targets.
    stack.sort((a,b) => b.depth - a.depth);
    const front = [], visibleFront = [];
    for (const [index, item] of stack.entries()) {
      const next = this.layer.children[index] || null;
      if (next !== item.element) {
        if (item.element.parentNode === this.layer && this.layer.moveBefore) this.layer.moveBefore(item.element, next);
        else this.layer.insertBefore(item.element, next);
      }
      if (item.button) item.button.style.zIndex = index + 1;
    }
    for (const item of stack.reverse()) {
      if (!(item.r > 0)) continue;
      const {button, x, y, r} = item;
      if (!button) { front.push({...item, hit:r}); continue; }
      const d = Math.max(44, 2*r);
      Object.assign(button.style, {left:`${x}px`, top:`${y}px`, width:`${item.hitWidth ?? d}px`, height:`${scoped ? 44 : d}px`});
      // A marker whose center cannot be reached is available in the full list instead.
      const hadFocus = button === this.stage.getRootNode().activeElement;
      const namedZone=!!this.scope?.spatialOverview&&button.hasAttribute('data-brain-zone-name');
      button.hidden = namedZone?
        brainNamedMarkerHidden(item,width,height,visibleFront):
        x < 0 || x >= width || y < 0 || y >= height ||
        front.some(other => other.hitWidth && !other.button.hidden ?
          Math.abs(x-other.x) < other.hitWidth/2 && Math.abs(y-other.y) < 22 :
          Math.hypot(x-other.x, y-other.y) < other.hit);
      if (button.hidden && hadFocus) this.stage.focus({preventScroll:true});
      if(!button.hidden)visibleFront.push(item);
      front.push({...item, hit:button.hidden ? r : d/2});
    }
    this.paintOverviewRuleConnection?.(visibleFront);
    return true;
  }

  frameScope(manual=false) {
    this.cancelFlight(manual);this.cancelGesture?.();
    this.camera={...(this.scope?.spatialOverview?{...BRAIN_CAMERA_HOME,yaw:57,pitch:9}:BRAIN_SCOPE_HOME),panX:0,panY:0};
    this.draw();
  }

  cancelFlight(manual=false) {
    this.clearOverviewSurfaceHover();
    if(manual)this.manualCameraRevision=(this.manualCameraRevision??0)+1;
    const flight=this.flight;
    if(flight){flight.win.cancelAnimationFrame(flight.frame);this.flight=null;}
    delete this.stage.dataset.brainFlight;
  }

  // Presentation only; no click, semantic zoom, network, or selection event.
  // Position must come from the already projected exact current scene.
  flyTo(key=null,{revealNamed=false,onComplete=null,current=null,allowMini=false,keepVisible=false,flightOwner=null}={}) {
    const previous=this.flight;
    if(flightOwner===null)this.cancelFlight();
    if(!(this.stage.hasAttribute('data-brain-primary-viewport')||allowMini&&this.stage.hasAttribute('data-brain-mini-viewport'))||this.view.hidden||!this.stage.isConnected||
      this.stage.ownerDocument.hidden||this.stage.hidden||!this.scope||current&&current()!==true)return false;
    // A precise local presentation may synchronously lose its current
    // detail during the existing callback. Do not cancel a newer flight
    // it did not supersede on this deliberate gesture.
    if(flightOwner!==null){if(this.flight!==previous)return false;this.cancelFlight();}
    const projection=this.lastProjection;
    if(!projection||projection.scope!==this.scope||!projection.nodes.length)return false;
    const {width,height,focal,nodes}=projection;
    if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)return false;
    if(key===null&&this.scope.spatialOverview)return false;
    const matches=key===null?[]:nodes.filter(node=>node.button?.dataset.brainKey===key&&this.regions.contains(node.button));
    if(key!==null&&(matches.length!==1||!Array.isArray(matches[0].world)||matches[0].world.length!==3||
      !matches[0].world.every(Number.isFinite)))return false;
    const start={...this.camera,panX:this.camera.panX??0,panY:this.camera.panY??0};
    let target={...start,distance:Math.min(start.distance,key===null?4.6:4.15),panX:0,panY:0};
    if(revealNamed){
      if(!this.scope.spatialOverview||matches.length!==1)return false;
      target=brainNamedRevealCamera(start,projection,matches[0]);
      if(!target)return false;
    }else if(key!==null){
      const point=brainPerspective(target,width,height,focal)(matches[0].world);
      if(!Number.isFinite(point.x)||!Number.isFinite(point.y)||!(point.depth>0))return false;
      target.panX=(width/2-point.x)/width;target.panY=(height/2-point.y)/height;
      // Do not fly toward a guessed or out-of-bounds destination.
      if(Math.abs(target.panX)>.85||Math.abs(target.panY)>.85)return false;
    }
    let preserveNodes=null;
    if(keepVisible){
      // A focused semantic detail should not lose nodes that were actually
      // visible when entered. Use its already projected scope; no new pick.
      const visible=nodes.filter(node=>node.button&&!node.button.hidden&&this.regions.contains(node.button)).map(node=>{
        const rect=node.button.getBoundingClientRect();return {node,rx:rect.width/2,ry:rect.height/2};
      });
      const fits=pose=>{const project=brainPerspective(pose,width,height,focal);return visible.every(({node,rx,ry})=>{
        const p=project(node.world),x=p.x+(pose.panX??0)*width,y=p.y+(pose.panY??0)*height;
        return Number.isFinite(x)&&Number.isFinite(y)&&p.depth>0&&x>=rx&&x<=width-rx&&y>=ry&&y<=height-ry;
      });};
      // If the intended zoom would clip a previously visible point, use a
      // smaller motion towards the exact destination; otherwise keep the
      // existing fitted detail pose rather than cropping its graph.
      if(!visible.length||!fits(start))return false;
      let fraction=1;
      while(!fits(target)&&fraction>.0625){fraction/=2;
        target={...start,distance:start.distance+(Math.min(start.distance,key===null?4.6:4.15)-start.distance)*fraction,
          panX:start.panX*(1-fraction),panY:start.panY*(1-fraction)};
        if(key!==null){const p=brainPerspective(target,width,height,focal)(matches[0].world);
          target.panX=start.panX*(1-fraction)+(width/2-p.x)/width*fraction;
          target.panY=start.panY*(1-fraction)+(height/2-p.y)/height*fraction;}
      }
      if(!fits(target)||fraction<=.0625)return false;
      preserveNodes=visible.map(({node})=>node.button);
    }
    const preserves=()=>!preserveNodes||preserveNodes.every(button=>this.regions.contains(button)&&!button.hidden);
    const win=this.stage.ownerDocument.defaultView;
    if(!win)return false;
    if(win.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true){
      this.camera=target;this.draw();
      if(!preserves()){this.camera=start;this.draw();return false;}
      onComplete?.();return true;
    }
    const scope=this.scope,started=win.performance.now(),duration=420;
    const flight={win,frame:null,...(flightOwner===null?{}:{presentationOwner:flightOwner})};this.flight=flight;this.stage.dataset.brainFlight='active';
    const interpolate=stamp=>{
      if(this.flight!==flight)return;
      if(this.scope!==scope||!this.stage.isConnected||this.stage.hidden||this.view.hidden||this.stage.ownerDocument.hidden||current&&current()!==true||
        this.lastProjection?.width!==width||this.lastProjection?.height!==height){
        if(this.flight===flight)this.cancelFlight();return;
      }
      // current() may synchronously replace this flight. Never draw the
      // earlier camera into the newly accepted presentation.
      if(this.flight!==flight)return;
      const progress=brainClamp((stamp-started)/duration,0,1),eased=progress*progress*(3-2*progress);
      this.camera={...start,yaw:start.yaw+(target.yaw-start.yaw)*eased,pitch:start.pitch+(target.pitch-start.pitch)*eased,
        distance:start.distance+(target.distance-start.distance)*eased,
        panX:start.panX+(target.panX-start.panX)*eased,panY:start.panY+(target.panY-start.panY)*eased};
      this.draw();
      if(this.flight!==flight)return;
      if(!preserves()){this.cancelFlight();this.camera=start;this.draw();return;}
      if(progress>=1){this.cancelFlight();onComplete?.();return;}
      flight.frame=win.requestAnimationFrame(interpolate);
    };
    flight.frame=win.requestAnimationFrame(interpolate);return true;
  }

  rotate(yaw, pitch) {
    this.cancelFlight(true);
    this.camera.yaw = (this.camera.yaw + yaw) % 360;
    this.camera.pitch = brainClamp(this.camera.pitch + pitch, -75, 75);
    this.draw();
  }

  zoom(factor) {
    this.cancelFlight(true);
    this.camera.distance = brainClamp(this.camera.distance * factor, 3.2, 8);
    this.draw();
  }

  semanticZoom(inward, marker, beforeEntry=null) {
    if (!this.scope) return false;
    if (inward && marker && !marker.hidden && marker.getAttribute('aria-hidden')!=='true' && this.regions.contains(marker) &&
        (this.scope.spatialOverview || marker.dataset.nodeType==='rule' || typeof marker.brainZoom==='function')) {
      beforeEntry?.();
      if(typeof marker.brainZoom==='function')marker.brainZoom();
      else marker.click();
      return true;
    }
    if (!inward && this.closeInlineDetail?.())return true;
    if (!inward && this.scope.goUp && this.camera.distance >= BRAIN_SCOPE_HOME.distance-.01) {
      this.scope.goUp();
      return true;
    }
    return false;
  }

  // Only a trusted pointer over the current front-most assigned mesh may
  // select a zone. Existing marker/keyboard/interactive controls take precedence.
  overviewSurfaceMarker(event){
    if(event?.isTrusted!==true)return null;
    return this.overviewSurfaceMarkerAt(event.target,event.clientX,event.clientY);
  }
  overviewSurfaceMarkerAt(target,x,y){
    const stage=this.stage,renderer=this.anatomyRenderer;
    if(!this.scope?.spatialOverview||stage.dataset.cameraSemanticWheel!=='true'||
      stage.dataset.anatomyUnderlay!=='true'||!stage.hasAttribute('data-anatomy-anchored')||!stage.isConnected||stage.hidden||this.view.hidden||stage.ownerDocument.hidden||
      !renderer||!this.anatomyPresenceSlots||!stage.contains(target)||typeof target?.closest!=='function'||
      target.closest('button,a,input,select,textarea,[role="button"],.brain-quick-history,[data-brain-hit-choice]')||!Number.isFinite(x)||!Number.isFinite(y))return null;
    let slot;try{slot=renderer.pickOverviewSlot?.(x,y);}catch{return null;}
    if(!Number.isInteger(slot)||slot<0||slot>=13)return null;
    const matches=[...this.anatomyPresenceSlots].filter(([,value])=>value===slot);
    if(matches.length!==1)return null;
    const nodes=this.scope.nodes.filter(row=>row.button?.dataset.brainKey===matches[0][0]);
    if(nodes.length!==1)return null;
    const marker=nodes[0].button;
    return marker.isConnected&&this.regions.contains(marker)&&marker.hasAttribute('data-brain-zone-name')&&marker.getAttribute('aria-hidden')!=='true'&&!marker.disabled?marker:null;
  }

  clearOverviewSurfaceHover(){
    const pending=this.surfaceHoverPending;this.surfaceHoverPending=null;
    if(pending)pending.win.clearTimeout(pending.id);
    const marker=this.surfaceHoveredMarker;this.surfaceHoveredMarker=null;
    delete this.stage.dataset.brainSurfaceHover;
    marker?.brainAnatomyHover?.(false);
  }

  queueOverviewSurfaceHover(event){
    // One trailing pick after settled pointer intent, never a triangle scan
    // per pointermove, never keyboard/touch/drag or interactive overlays.
    this.clearOverviewSurfaceHover();
    const stage=this.stage,scope=this.scope,renderer=this.anatomyRenderer,win=stage.ownerDocument.defaultView;
    // Capture inside the trusted pointer listener. WebKit retargets the live
    // Event.target after dispatch exits the nested shadow; never replay it.
    const origin=event?.target,x=event?.clientX,y=event?.clientY;
    if(event?.isTrusted!==true||event.pointerType!=='mouse'||event.buttons!==0||!scope?.spatialOverview||
      !renderer||!win||!stage.isConnected||stage.hidden||this.view.hidden||stage.ownerDocument.hidden||
      this.lifetime.signal.aborted||stage.dataset.cameraSemanticWheel!=='true'||stage.dataset.anatomyUnderlay!=='true'||!stage.hasAttribute('data-anatomy-anchored')||
      !stage.contains(origin)||typeof origin?.closest!=='function'||origin.closest('button,a,input,select,textarea,[role="button"],.brain-quick-history,[data-brain-hit-choice]')||
      !Number.isFinite(x)||!Number.isFinite(y))return;
    const pose=()=>[this.camera.yaw,this.camera.pitch,this.camera.distance,this.camera.panX??0,this.camera.panY??0],
      bounds=()=>{const {left,top,width,height}=stage.getBoundingClientRect();return [left,top,width,height];};
    const camera=pose(),box=bounds(),pending={win,id:null};
    if(!camera.every(Number.isFinite)||!box.every(Number.isFinite)||box[2]<=0||box[3]<=0)return;
    this.surfaceHoverPending=pending;
    pending.id=win.setTimeout(()=>{
      if(this.surfaceHoverPending!==pending)return;this.surfaceHoverPending=null;
      if(this.scope!==scope||this.anatomyRenderer!==renderer||!stage.isConnected||stage.hidden||this.view.hidden||
        stage.ownerDocument.hidden||this.lifetime.signal.aborted||!pose().every((value,i)=>value===camera[i])||
        !bounds().every((value,i)=>value===box[i]))return;
      // The old trusted event is not a current hit test: an interactive
      // overlay can appear during the dwell without any pointer movement.
      // Walk the actual open shadow hit path from this owning document.
      let hit;try{
        hit=stage.ownerDocument.elementFromPoint(x,y);
        for(let depth=0;hit?.shadowRoot&&depth<16;depth++){
          const next=hit.shadowRoot.elementFromPoint(x,y);
          if(!next||next===hit)return;hit=next;
        }
      }catch{return;}
      if(!hit||hit.shadowRoot||!stage.contains(hit)||!stage.contains(origin)||!origin.contains(hit)||
        hit.closest('button,a,input,select,textarea,[role="button"],.brain-quick-history,[data-brain-hit-choice]'))return;
      // The exact same front-most assigned mesh witness as click/wheel. The
      // captured origin was trusted at admission and rechecked against the
      // fresh composed hit; no delayed or synthesized Event is consulted.
      const marker=this.overviewSurfaceMarkerAt(origin,x,y);
      if(!marker||typeof marker.brainAnatomyHover!=='function')return;
      this.surfaceHoveredMarker=marker;stage.dataset.brainSurfaceHover='true';
      marker.brainAnatomyHover(true);  // presentation only, no focus/selection
    },150);
  }

  installControls() {
    const {stage} = this;
    const actions = {
      ArrowLeft:() => this.rotate(-15,0), ArrowRight:() => this.rotate(15,0),
      ArrowUp:() => this.rotate(0,15), ArrowDown:() => this.rotate(0,-15),
      '+':() => this.zoom(1/1.15), '-':() => this.zoom(1.15),
    };
    stage.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey || !Object.hasOwn(actions, event.key)) return;
      const marker=event.target.closest('button[data-brain-key]');
      if(event.target!==stage&&(!marker||!['+','-'].includes(event.key)))return;
      event.preventDefault();this.cancelFlight(true);
      if(['+','-'].includes(event.key)&&this.semanticZoom(event.key==='+',marker))return;
      actions[event.key]();
    });
    this.view.querySelector('.brain-camera').addEventListener('click', event => {
      const action = event.target.closest('button')?.dataset.camera;
      if(action)this.cancelFlight(true);
      if (action === 'reset') { this.closeInlineDetail?.();this.camera = this.scope?.spatialOverview ? {...BRAIN_CAMERA_HOME,yaw:57,pitch:9} : {...(this.scope ? BRAIN_SCOPE_HOME : BRAIN_CAMERA_HOME)}; this.draw(); }
      else if (Object.hasOwn(actions, action) && (action !== '-' || !this.semanticZoom(false))) actions[action]();
    });
    const stageFocused=()=>stage.contains(stage.getRootNode().activeElement);
    let hoverWheel=null;
    const namedOverviewMarker=(marker,clipped=false)=>this.scope?.spatialOverview&&stage.dataset.cameraSemanticWheel==='true'&&
      stage.isConnected&&!stage.hidden&&!this.view.hidden&&!stage.ownerDocument.hidden&&marker&&
      marker.hasAttribute('data-brain-zone-name')&&(clipped||!marker.hidden)&&marker.getAttribute('aria-hidden')!=='true'&&this.regions.contains(marker);
    const hoveredZone=(event,marker)=>{
      if(!this.scope?.spatialOverview||stage.ownerDocument.hidden){hoverWheel=null;return null;}
      const x=event.clientX,y=event.clientY,now=stage.ownerDocument.defaultView.performance.now();
      // Camera projection can place a different named zone under the same
      // physical pointer between wheel ticks. Continue the already deliberate
      // target first, even if a neighbouring marker now occupies that pixel.
      // Moving away, leaving the stage/focus, changing scope or a pause
      // starts a new selection; no inferred target on arbitrary blank space.
      if(hoverWheel?.scope===this.scope&&stageFocused()&&namedOverviewMarker(hoverWheel.marker,true)&&
        (!hoverWheel.surface||hoverWheel.renderer===this.anatomyRenderer&&stage.dataset.anatomyUnderlay==='true'&&stage.hasAttribute('data-anatomy-anchored'))&&
        now<=hoverWheel.until&&Math.hypot(x-hoverWheel.x,y-hoverWheel.y)<=12){
        hoverWheel.until=now+350;return hoverWheel.marker;
      }
      if(namedOverviewMarker(marker)){
        const box=marker.getBoundingClientRect();
        if(x>=box.left&&x<=box.right&&y>=box.top&&y<=box.bottom){
          hoverWheel={marker,scope:this.scope,x,y,until:now+350,camera:{...this.camera}};
          if(!stageFocused()||stage.getRootNode().activeElement!==marker)marker.focus({preventScroll:true});
          return marker;
        }
      }
      const surface=marker?null:this.overviewSurfaceMarker(event);
      if(surface){
        hoverWheel={marker:surface,scope:this.scope,x,y,until:now+350,surface:true,renderer:this.anatomyRenderer,camera:{...this.camera}};
        if(surface.hidden)stage.focus({preventScroll:true});else surface.focus({preventScroll:true});
        return surface;
      }
      hoverWheel=null;return null;
    };
    stage.addEventListener('pointermove',event=>{
      if(hoverWheel&&Math.hypot(event.clientX-hoverWheel.x,event.clientY-hoverWheel.y)>12)hoverWheel=null;
      if(event.pointerType==='mouse')this.queueOverviewSurfaceHover(event);else this.clearOverviewSurfaceHover();
    },{signal:this.lifetime.signal});
    stage.addEventListener('pointerleave',()=>{hoverWheel=null;this.clearOverviewSurfaceHover();},{signal:this.lifetime.signal});
    stage.addEventListener('pointerdown',()=>{hoverWheel=null;this.clearOverviewSurfaceHover();},{signal:this.lifetime.signal});
    stage.addEventListener('wheel',()=>this.clearOverviewSurfaceHover(),{passive:true,signal:this.lifetime.signal});
    const acceptsPinch=event=>stage.dataset.cameraZoom==='anchored'&&stageFocused()&&
      !event.target.closest('.brain-quick-history[data-pinned], [data-brain-hit-choice]');
    let safariScale=null,safariMarker=null,safariScope=null,safariRetired=false;
    const resetSafari=()=>{safariScale=safariMarker=safariScope=null;safariRetired=false;};
    const retireSafariTarget=()=>{safariMarker=null;safariRetired=true;};
    const safariTargetCurrent=marker=>{
      try{
        if(!marker||marker!==safariMarker||this.scope!==safariScope||!stage.isConnected||stage.hidden||!this.view.isConnected||this.view.hidden||
          stage.ownerDocument.hidden||stage.ownerDocument.visibilityState==='hidden'||this.lifetime.signal.aborted||
          !marker.isConnected||marker.ownerDocument!==stage.ownerDocument||marker.hidden||marker.disabled||
          marker.getAttribute('aria-hidden')==='true'||marker!==stage.getRootNode().activeElement||!this.regions.contains(marker))return false;
        const matches=this.scope?.nodes?.filter(row=>row.button?.dataset.brainKey===marker.dataset.brainKey);
        const map=stage.getBoundingClientRect(),box=marker.getBoundingClientRect();
        return matches?.length===1&&matches[0].button===marker&&[map.width,map.height,box.width,box.height].every(n=>Number.isFinite(n)&&n>0);
      }catch{return false;}
    };
    // A continuous Safari gesture retains its original focus only. A
    // focus departure inside the map (including an observed A→B→A) ends
    // semantic intent, but remaining scale changes may still move the camera.
    stage.addEventListener('focusout',event=>{
      if(safariScale!==null&&safariMarker&&event.target===safariMarker&&event.relatedTarget!==safariMarker)retireSafariTarget();
      queueMicrotask(()=>{
        if(!stageFocused()){resetSafari();hoverWheel=null;}
        else if(safariScale!==null&&safariMarker&&!safariTargetCurrent(safariMarker))retireSafariTarget();
      });
    },{signal:this.lifetime.signal});
    const intentionalMarker=event=>{
      const marker=event.target.closest('button[data-brain-key]');
      return marker===stage.getRootNode().activeElement&&this.regions.contains(marker)?marker:null;
    };
    // Ordinary selected-zone wheel is a semantic gesture only on the exact
    // focused, currently hit physical group. A wheel transaction can retain
    // its original event.target even after the projected button has moved.
    const selectedDeviceWheelCurrent=(marker,point=null)=>{
      try{
        if(this.scope?.spatialOverview!==false||stage.dataset.cameraSemanticWheel!=='true'||
          !stage.isConnected||stage.hidden||this.view.hidden||stage.ownerDocument.hidden||
          stage.ownerDocument.visibilityState==='hidden'||this.lifetime.signal.aborted||
          !marker?.isConnected||marker.hidden||marker.disabled||marker.getAttribute('aria-hidden')==='true'||
          marker!==stage.getRootNode().activeElement||!this.regions.contains(marker)||
          marker.dataset.nodeType!=='device'||!/^device:[0-9a-f]{32}$/.test(marker.dataset.brainKey)||
          marker.brainInlineDetail===true||typeof marker.brainZoom!=='function'||typeof marker.brainWheelZoomCurrent!=='function')return false;
        const matches=this.scope.nodes.filter(row=>row.button?.dataset.brainKey===marker.dataset.brainKey);
        if(matches.length!==1||matches[0].button!==marker)return false;
        if(point){
          // Reuse the owning document's actual open-shadow hit path, not a
          // cached wheel target or a 3D/raycast-inferred point.
          let hit=stage.ownerDocument.elementFromPoint(point.x,point.y);
          for(let depth=0;hit?.shadowRoot&&depth<16;depth++){
            const next=hit.shadowRoot.elementFromPoint(point.x,point.y);
            if(!next||next===hit)return false;hit=next;
          }
          if(!hit||hit.shadowRoot||!stage.contains(hit)||!marker.contains(hit)||
            hit.closest('button[data-brain-key]')!==marker)return false;
        }
        return marker.brainWheelZoomCurrent(point)===true;
      }catch{return false;}
    };
    const selectedDeviceWheelMarker=event=>{
      try{
        if(event.isTrusted!==true||event.cancelable!==true||event.defaultPrevented===true||event.altKey||event.shiftKey||
          !Number.isFinite(event.clientX)||!Number.isFinite(event.clientY)||
          !Number.isFinite(event.deltaY)||!Number.isFinite(event.deltaX)||Math.abs(event.deltaX)>=Math.abs(event.deltaY))return null;
        const marker=intentionalMarker(event);
        return marker&&event.composedPath().includes(marker)&&
          selectedDeviceWheelCurrent(marker,{x:event.clientX,y:event.clientY})?marker:null;
      }catch{return null;}
    };
    const trackpadZoom=(factor,marker,hoverEntry=false,selectedWheelPoint=null,safariEntry=false)=>{
      const before=this.camera.distance;
      const after=brainClamp(before*factor,3.2,8);
      // A focused region/device can open deeper, but ordinary entity,
      // original-detail, rule and actuator buttons never receive a click.
      const inward=(before>=3.9||hoverEntry||selectedWheelPoint!==null)&&factor<1&&after<3.9&&marker&&(!marker.hidden||hoverEntry&&namedOverviewMarker(marker,true))&&
        marker.getAttribute('aria-hidden')!=='true'&&this.regions.contains(marker)&&
        (this.scope?.spatialOverview||(marker.dataset.nodeType==='device'||marker.brainInlineDetail===true)&&typeof marker.brainZoom==='function')&&
        (!selectedWheelPoint||selectedDeviceWheelCurrent(marker,selectedWheelPoint));
      const outward=before<5.7&&after>=5.7&&(this.closeInlineDetail||this.scope?.goUp);
      const enabled=(stage.dataset.cameraSemanticWheel==='true'||marker?.brainInlineDetail===true)&&!this.zoomTransfer;
      if(enabled&&inward&&marker.brainInlineDetail===true){
        this.zoom(factor);
        if(safariEntry&&!safariTargetCurrent(marker)){retireSafariTarget();return;}
        this.semanticZoom(true,marker);
      }else if(enabled&&inward){
        const map=stage.getBoundingClientRect(),target=marker.getBoundingClientRect(),scope=this.scope;
        const pan=(value,origin,length)=>Number.isFinite(value)?brainClamp((value-origin)/Math.max(1,length)-.5,-.20,.20):0;
        // Keep the exact projected center even if this camera step itself
        // clips the previously visible selected name. It is not a new,
        // inferred zone. Other semantic targets keep their visible guard.
        const center=hoverEntry&&hoverWheel?.marker===marker&&hoverWheel.surface?
          {x:hoverWheel.x,y:hoverWheel.y}:hoverEntry&&marker.hidden?
          {x:map.x+parseFloat(marker.style.left),y:map.y+parseFloat(marker.style.top)}:
          {x:target.x+target.width/2,y:target.y+target.height/2};
        // Preserve the overview as it was before this one continuous,
        // exact hovered wheel gesture. Arrival still adopts the zoom/pan
        // below; ordinary pinch, keyboard and direct clicks are unchanged.
        const overviewReturn=hoverEntry&&scope?.spatialOverview===true&&hoverWheel?.scope===scope&&hoverWheel.marker===marker?
          {scope,camera:{...hoverWheel.camera}}:null;
        const transfer={key:marker.dataset.brainKey,
          panX:pan(center.x,map.x,map.width),panY:pan(center.y,map.y,map.height),...(overviewReturn?{overviewReturn}:{})};
        this.zoomTransfer=transfer;
        this.zoom(factor);
        // The camera step itself moves the physical marker. Only the exact
        // still-visible/current admission may adopt this transfer; do not
        // demand the old pixel again or erase another scope's transfer.
        if(safariEntry&&(this.scope!==scope||this.zoomTransfer!==transfer||!safariTargetCurrent(marker))){
          retireSafariTarget();if(this.zoomTransfer===transfer)this.zoomTransfer=null;
          return;
        }
        if(selectedWheelPoint&&(this.scope!==scope||this.zoomTransfer!==transfer||!selectedDeviceWheelCurrent(marker))){
          if(this.zoomTransfer===transfer)this.zoomTransfer=null;
          return;
        }
        if(hoverEntry&&this.scope===scope&&namedOverviewMarker(marker,true)){
          if(!hoverWheel?.surface||hoverWheel.renderer===this.anatomyRenderer&&stage.dataset.anatomyUnderlay==='true'&&stage.hasAttribute('data-anatomy-anchored'))marker.click();
          else this.zoomTransfer=null;
        }else if(selectedWheelPoint){
          // This local device drill adopts synchronously; a declined or
          // retired callback must not leave a stale transfer blocking zoom.
          try{this.semanticZoom(true,marker);}
          finally{if(this.zoomTransfer===transfer)this.zoomTransfer=null;}
        }else if(!this.semanticZoom(true,marker))this.zoomTransfer=null;
      }else if(outward&&this.closeInlineDetail?.()){
        this.zoom(factor);
      }else if(stage.dataset.cameraSemanticWheel==='true'&&enabled&&outward){
        this.zoom(factor);
        if(safariEntry&&!safariTargetCurrent(marker)){retireSafariTarget();return;}
        this.semanticZoom(false);
      }else this.zoom(factor);
    };
    // Safari can deliver desktop trackpad pinches as GestureEvent rather
    // than a control-modified wheel event. Do not zoom the browser elsewhere.
    stage.addEventListener('gesturestart',event=>{
      if(!acceptsPinch(event))return;
      this.cancelFlight(true);safariScale=1;safariScope=this.scope;safariRetired=false;safariMarker=intentionalMarker(event);
      if(safariMarker&&!safariTargetCurrent(safariMarker))retireSafariTarget();
      event.preventDefault();
    },{passive:false});
    stage.addEventListener('gesturechange',event=>{
      if(safariScale===null)return;
      if(!acceptsPinch(event)){retireSafariTarget();return;}
      if(!Number.isFinite(event.scale)||event.scale<=0)return;
      if(this.scope!==safariScope||safariMarker&&!safariTargetCurrent(safariMarker))retireSafariTarget();
      event.preventDefault();
      const factor=safariScale/event.scale;
      if(safariRetired)this.zoom(factor);
      else trackpadZoom(factor,safariMarker,false,null,!!safariMarker);
      safariScale=event.scale;
    },{passive:false});
    stage.addEventListener('gestureend',event=>{
      if(safariScale!==null&&acceptsPinch(event))event.preventDefault();
      resetSafari();
    },{passive:false});
    stage.addEventListener('wheel', event => {
      if (!event.deltaY || event.metaKey || event.target.closest('.brain-quick-history[data-pinned], [data-brain-hit-choice]')) return;
      // Only a consumed camera gesture may cancel the current flight. Native
      // page scroll and browser zoom must leave intentional focus intact.
      if(event.ctrlKey){
        if(!acceptsPinch(event))return;
        this.cancelFlight(true);event.preventDefault();
        if(safariScale===null)trackpadZoom(Math.exp(brainClamp(event.deltaY*.012,-.24,.24)),intentionalMarker(event));
        return;
      }
      const pixels = event.deltaY * ([1, 16, stage.clientHeight][event.deltaMode] || 1);
      const marker=event.target.closest('button[data-brain-key]');
      const focused=stageFocused();
      if(stage.dataset.cameraZoom==='anchored'){
        const target=pixels<0?hoveredZone(event,marker):(hoverWheel=null);
        const factor=Math.exp(brainClamp(pixels*.002,-.35,.35));
        // Only deliberate inward scrolling on one exact visible Full Brain
        // zone opens its scoped read. Blank, unfocused map scroll is native.
        // Control/Safari/touch and keyboard retain their original contracts.
        if(target){this.cancelFlight(true);event.preventDefault();trackpadZoom(factor,target,true);return;}
        if(!focused)return;
        const deviceTarget=pixels<0&&this.scope?.spatialOverview===false?selectedDeviceWheelMarker(event):null;
        this.cancelFlight(true);event.preventDefault();
        const devicePoint=deviceTarget&&event.defaultPrevented===true?{x:event.clientX,y:event.clientY}:null;
        trackpadZoom(factor,devicePoint?deviceTarget:null,false,devicePoint);
        return;
      }
      // Desktop arrival need not click a zone first. Only consume scroll
      // on an actionable zoom marker; unlabeled canvas still scrolls normally
      // until intentionally focused, and browser pinch/zoom remains native.
      if(!focused){
        const canEnter=pixels<0&&stage.dataset.cameraZoom!=='continuous'&&marker&&
          !marker.hidden&&marker.getAttribute('aria-hidden')!=='true'&&this.regions.contains(marker);
        if(canEnter&&this.semanticZoom(true,marker,()=>this.cancelFlight(true)))event.preventDefault();
        return;
      }
      this.cancelFlight(true);event.preventDefault();
      if(stage.dataset.cameraZoom!=='continuous'&&(marker||pixels>0)&&this.semanticZoom(pixels<0,marker))return;
      this.zoom(Math.exp(brainClamp(pixels * .002, -.35, .35)));
    }, {passive:false});
    this.installGestures();
  }

  installGestures() {
    const {stage} = this;
    const pointers = new Map();
    this.cancelGesture = () => {pointers.clear();this.zoomTransfer=null;};
    let suppressClick = false, target, originalScope, pinchStart, startDistance, transitioned;
    const point = event => ({x:event.clientX, y:event.clientY});
    const span = () => {
      const [a,b] = pointers.values();
      return Math.hypot(a.x-b.x, a.y-b.y);
    };
    const centeredMarker = () => {
      const [a,b]=pointers.values();
      const midpoint={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
      const hits=[...this.regions.querySelectorAll('button[data-brain-key]:not([hidden]):not([aria-hidden="true"])')]
        .filter(marker=>this.scope?.spatialOverview||marker.dataset.nodeType==='rule'||typeof marker.brainZoom==='function')
        .map(marker=>{
          const box=marker.getBoundingClientRect();
          return {marker,distance:Math.hypot(midpoint.x-box.x-box.width/2,midpoint.y-box.y-box.height/2)};
        }).filter(hit=>hit.distance<=16).sort((a,b)=>a.distance-b.distance);
      return hits.length===1 ? hits[0].marker : null;
    };
    this.resumeGesture = key=>{
      const transfer=this.zoomTransfer;
      if(transfer?.key!==key)return false;
      this.zoomTransfer=null;
      this.camera.panX=transfer.panX;this.camera.panY=transfer.panY;
      if(pointers.size===2){
        originalScope=this.scope;pinchStart=span();startDistance=this.camera.distance;
        transitioned=false;target=null;
      }
      return true;
    };
    const capture = id => stage.setPointerCapture(id);
    stage.addEventListener('pointerdown', event => {
      if (event.target.closest('.brain-quick-history[data-pinned], [data-brain-hit-choice]') || event.button !== 0 || pointers.size >= 2 ||
        (pointers.size && (event.pointerType !== 'touch' || [...pointers.values()][0].type !== 'touch'))) return;
      this.cancelFlight(true);
      if (!pointers.size) {
        suppressClick = false;
        this.zoomTransfer=null;
        target = event.target.closest('button[data-brain-key]');
        originalScope = this.scope;
        startDistance = this.camera.distance;
        transitioned = false;
      }
      pointers.set(event.pointerId, {...point(event), type:event.pointerType});
      if (!event.target.closest('button')) stage.focus({preventScroll:true});
      if (pointers.size === 2) {
        suppressClick = true;
        pinchStart = span();
        // Native panel: the pinch must visibly surround one openable marker.
        // Never guess a distant or ambiguous marker from pinching blank space.
        if(stage.dataset.cameraZoom==='anchored')target=centeredMarker();
        for (const id of pointers.keys()) capture(id);
      }
    });
    stage.addEventListener('pointermove', event => {
      const previous = pointers.get(event.pointerId);
      if (!previous || transitioned || originalScope !== this.scope) return;
      const current = {...point(event), type:previous.type};
      const dx = current.x - previous.x, dy = current.y - previous.y;
      if (pointers.size === 2) {
        const before = span();
        pointers.set(event.pointerId, current);
        const after = span();
        if (before > 0 && after > 0) {
          const anchored=stage.dataset.cameraZoom==='anchored';
          // In a focused zone, allow the held pinch to acquire exactly one
          // openable rule at its new midpoint. Start a fresh depth threshold
          // there so the previous zone threshold cannot open a second level.
          if(anchored&&!this.scope?.spatialOverview&&!target&&after>before){
            const candidate=centeredMarker();
            if(candidate){target=candidate;pinchStart=after;}
          }
          const inward=pinchStart>0&&after/pinchStart>1.25;
          if(inward&&target&&anchored&&target.brainInlineDetail===true){
            const opening=target;target=null;pinchStart=after;
            this.zoom(before/after);
            this.semanticZoom(true,opening);
          }else if(inward&&target&&anchored&&(this.scope?.spatialOverview||target.dataset.nodeType==='rule'||typeof target.brainZoom==='function')){
            const stageBox=stage.getBoundingClientRect(),box=target.getBoundingClientRect();
            const pan=(value,origin,length)=>brainClamp((value-origin)/Math.max(1,length)-.5,-.20,.20);
            this.zoomTransfer={key:target.dataset.brainKey,
              panX:pan(box.x+box.width/2,stageBox.x,stageBox.width),
              panY:pan(box.y+box.height/2,stageBox.y,stageBox.height)};
            const opening=target;target=null;
            // Do not suspend physical zoom while the exact anchor is read.
            this.zoom(before/after);
            if(!this.semanticZoom(true,opening))this.zoomTransfer=null;
          }else if (stage.dataset.cameraZoom!=='continuous'&&((inward && this.semanticZoom(true,target)) ||
              (pinchStart > 0 && after/pinchStart < .75 && (startDistance >= BRAIN_SCOPE_HOME.distance-.01 ||
                stage.dataset.cameraZoom==='anchored' && this.camera.distance*before/after>=BRAIN_SCOPE_HOME.distance) &&
              (this.closeInlineDetail?.() || (stage.dataset.cameraZoom==='anchored' && this.scope?.goUp ? (this.scope.goUp(),true) : this.semanticZoom(false)))))) transitioned=true;
          else this.zoom(before/after);
        }
      } else if (suppressClick || Math.hypot(dx,dy) >= 6) {
        suppressClick = true;
        capture(event.pointerId);
        pointers.set(event.pointerId, current);
        this.rotate(dx*.55, dy*.55);
      }
    });
    // Use document so a mouse released outside the stage before capture is also cleared.
    document.addEventListener('pointerup', event => pointers.delete(event.pointerId), {signal:this.lifetime.signal});
    document.addEventListener('pointercancel', event => {
      if (pointers.delete(event.pointerId)) suppressClick = true;
    }, {signal:this.lifetime.signal});
    stage.addEventListener('lostpointercapture', event => {
      if (event.target === stage && pointers.delete(event.pointerId)) suppressClick = true;
    });
    stage.addEventListener('click', event => {
      if (suppressClick && event.detail !== 0) {
        event.preventDefault();
        event.stopImmediatePropagation();return;
      }
      if(event.isTrusted&&event.detail>0&&event.button===0&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&this.scope?.spatialOverview){
        const target=this.overviewSurfaceMarker(event);
        if(target&&typeof target.brainAnatomyClick==='function'){
          event.preventDefault();event.stopImmediatePropagation();target.brainAnatomyClick();return;
        }
      }
      // Only a deliberate, trusted primary pointer click after normal
      // gesture suppression may offer an actual visible hit choice. The
      // named overview and keyboard/programmatic actions stay unchanged.
      if(event.isTrusted&&event.detail>0&&event.button===0&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&
        !this.scope?.spatialOverview&&this.onAmbiguousPointerHit?.(event)===true){
        event.preventDefault();event.stopImmediatePropagation();
      }
    }, true);
  }
}

export {BrainScene,brainZoneColors};
