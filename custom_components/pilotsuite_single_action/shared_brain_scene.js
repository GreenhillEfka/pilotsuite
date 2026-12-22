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

class BrainScene {
  constructor(view, regions, onFailure) {
    this.view = view;
    this.stage = view.querySelector('.brain-figure');
    this.svg = view.querySelector('.brain-drawing');
    this.layer = view.querySelector('.brain-objects');
    this.regions = regions;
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
    this.observer = new ResizeObserver(() => this.draw());
    this.observer.observe(this.stage);
    this.installControls();
    this.view.hidden = false;
    this.draw();
  }

  destroy() {
    this.observer.disconnect();
    this.lifetime.abort();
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
      path.setAttribute('class','brain-verified-edge');
      const input=this.sphere([0,0,0],.09,'brain-verified-input');
      const rule=this.sphere([0,0,0],.10,'brain-verified-rule');
      group.append(path,input.element,rule.element);
      this.verifiedRoute={anchor,group,path,input,rule};
    }
    this.draw();
  }

  setSemanticGraph(links, proof=null) {
    this.semanticGraph=links?{links,proof}:null;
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

  setZonePresence(key, state) {
    const volume=this.zoneVolumes?.get(key);
    if(volume?.getAttribute('data-presence')!==state)volume?.setAttribute('data-presence',state);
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
        volume.setAttribute('fill',palette.get(key)??'hsl(0 72% 54%)');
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
    stack.push({element:group,depth:Infinity});
  }

  setScope(letter, reset, structure = true, spatialOverview = false, goUp = null, adopt = null) {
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
    if (adopt && this.resumeGesture?.(adopt)) {
      // Continue applying the same contact movement after the native read.
    } else if (reset) {
      this.cancelGesture?.();
      this.camera = spatialOverview ? {...BRAIN_CAMERA_HOME,yaw:57,pitch:9} : {...BRAIN_SCOPE_HOME};
    }
    this.draw();
  }

  scopeLayout(width) {
    const {anchor, nodes} = this.scope;
    if (this.scope.spatialOverview) {
      const height=Math.max(266,Math.min(width*.78,390));
      this.stage.style.height=`${height}px`;
      const keys=nodes.map(node=>node.button.dataset.brainKey), positions=brainZoneAnchors(keys);
      nodes.forEach((node,index)=>{
        node.world=positions.get(keys[index]);node.radius=.115;
        node.button.classList.add('brain-region-spatial');
        node.button.dataset.brainMarker=String(index+1);
      });
      return {nodes, height, focal:Math.min(width,height)*1.48};
    }
    if(this.semanticGraph){
      const height=Math.max(300,Math.min(520,175+Math.ceil(nodes.length/4)*34));
      this.stage.style.height=`${height}px`;
      const focal=1.15*Math.max(width,height),scale=focal/BRAIN_SCOPE_HOME.distance;
      const lanes=['input','rule','branch','output','device'].filter(lane=>nodes.some(node=>node.button.dataset.nodeType===lane));
      lanes.forEach((lane,column)=>{
        const local=nodes.filter(node=>node.button.dataset.nodeType===lane);
        local.forEach((node,index)=>{
          node.world=[((column+.5)/lanes.length-.5)*width*.9/scale,
            (.5-(index+.5)/local.length)*height*.76/scale,(index%2-.5)*.24];
          node.radius=7/scale;node.hitWidth=Math.min(86,width/lanes.length-4);
        });
      });
      return {nodes,height,focal};
    }
    const columns = Math.min(Math.max(1, nodes.length), Math.max(1, Math.floor(width / 106)));
    const height = Math.max(240, 104 + Math.ceil(nodes.length / columns) * 62);
    this.stage.style.height = `${height}px`;
    if (!anchor) return {nodes:[], height};
    // Fit the whole scope on entry, keeping even the outermost points in front of the orbit camera.
    const focal = 1.15 * Math.max(width, height);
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
    return {nodes:[anchor, ...nodes], height, focal};
  }

  draw() {
    if (this.view.hidden) return;
    try {
      this.render();
    } catch {
      const focused = this.view.getRootNode().activeElement ?? this.view.ownerDocument.activeElement;
      const lostFocus = this.view.contains(focused) ? focused : null;
      this.observer.disconnect();
      this.view.hidden = true;
      this.onFailure(lostFocus);
    }
  }

  render() {
    const {width, height:stageHeight} = this.stage.getBoundingClientRect();
    if (!width || !stageHeight) return;
    const scoped = this.scope && this.scopeLayout(width);
    const height = scoped?.height ?? stageHeight;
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
      stack.push({element:this.surface.shape, depth:Infinity});
      if(this.regions.dataset.zoneHulls==='symbolic')this.drawZoneRegions(spheres,stack,width,height,project);
    } else if (scoped) {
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
    if(this.semanticGraph&&!this.scope?.spatialOverview){
      const {links,proof}=this.semanticGraph;
      const byKey=new Map(spheres.map(node=>[node.button?.dataset.brainKey,node]));
      this.graphEdges??=svgObject('g');this.graphEdges.replaceChildren();
      const paint=[];
      for(const [a,b] of links){
        const left=byKey.get(a),right=byKey.get(b);
        if(!left||!right)continue;
        const line=svgObject('path');
        const verified=proof?.pairs?.some(pair=>pair[0]===a&&pair[1]===b);
        const resolved=proof?.resolved?.some(pair=>pair[0]===a&&pair[1]===b);
        const activeTimer=proof?.activeTimers?.some(pair=>pair[0]===a&&pair[1]===b);
        const running=proof?.running?.some(pair=>pair[0]===a&&pair[1]===b);
        line.setAttribute('class',running?'brain-running-path':activeTimer?'brain-timer-active':verified?(proof.live?'brain-verified-edge brain-verified-live':'brain-verified-edge'):
          resolved?'brain-resolved-target':'brain-configured-edge');
        const focused=proof?.focused?.some(pair=>pair[0]===a&&pair[1]===b);
        if(focused)line.setAttribute('data-step-focus','selected');
        else if(proof?.focused?.length){
          line.setAttribute('data-step-focus','other');
          line.setAttribute('opacity',running||activeTimer||verified||resolved?'.65':'.24');
        }else if(proof?.running?.length&&!running&&!activeTimer&&!verified&&!resolved)
          line.setAttribute('opacity','.42');
        if(focused)line.style.strokeWidth=running||activeTimer||verified||resolved?'4':'3';
        line.setAttribute('d',brainTraceDirection(left,right,!!(running||activeTimer||verified)));
        paint.push({line,rank:running?4:activeTimer?3:verified?2:resolved?1:0});
      }
      this.graphEdges.append(...paint.sort((a,b)=>a.rank-b.rank).map(item=>item.line));
      this.svg.insertBefore(this.graphEdges,this.layer);
    }else this.graphEdges?.remove();
    if(this.manualEdges?.length&&!this.scope?.spatialOverview){
      const byKey=new Map(spheres.map(node=>[node.button?.dataset.brainKey,node]));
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
    const front = [];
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
      const hadFocus = button === document.activeElement;
      button.hidden = x < 0 || x >= width || y < 0 || y >= height ||
        front.some(other => other.hitWidth && !other.button.hidden ?
          Math.abs(x-other.x) < other.hitWidth/2 && Math.abs(y-other.y) < 22 :
          Math.hypot(x-other.x, y-other.y) < other.hit);
      if (button.hidden && hadFocus) this.stage.focus({preventScroll:true});
      front.push({...item, hit:button.hidden ? r : d/2});
    }
  }

  rotate(yaw, pitch) {
    this.camera.yaw = (this.camera.yaw + yaw) % 360;
    this.camera.pitch = brainClamp(this.camera.pitch + pitch, -75, 75);
    this.draw();
  }

  zoom(factor) {
    this.camera.distance = brainClamp(this.camera.distance * factor, 3.2, 8);
    this.draw();
  }

  semanticZoom(inward, marker) {
    if (!this.scope) return false;
    if (inward && marker && !marker.hidden && marker.getAttribute('aria-hidden')!=='true' && this.regions.contains(marker) &&
        (this.scope.spatialOverview || marker.dataset.nodeType==='rule' || typeof marker.brainZoom==='function')) {
      if(typeof marker.brainZoom==='function')marker.brainZoom();
      else marker.click();
      return true;
    }
    if (!inward && this.scope.goUp && this.camera.distance >= BRAIN_SCOPE_HOME.distance-.01) {
      this.scope.goUp();
      return true;
    }
    return false;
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
      event.preventDefault();
      if(['+','-'].includes(event.key)&&this.semanticZoom(event.key==='+',marker))return;
      actions[event.key]();
    });
    this.view.querySelector('.brain-camera').addEventListener('click', event => {
      const action = event.target.closest('button')?.dataset.camera;
      if (action === 'reset') { this.camera = this.scope?.spatialOverview ? {...BRAIN_CAMERA_HOME,yaw:57,pitch:9} : {...(this.scope ? BRAIN_SCOPE_HOME : BRAIN_CAMERA_HOME)}; this.draw(); }
      else if (Object.hasOwn(actions, action) && (action !== '-' || !this.semanticZoom(false))) actions[action]();
    });
    const stageFocused=()=>stage.contains(stage.getRootNode().activeElement);
    const acceptsPinch=event=>stage.dataset.cameraZoom==='anchored'&&stageFocused()&&
      !event.target.closest('.brain-quick-history[data-pinned]');
    let safariScale=null,safariMarker=null;
    // Safari can finish a gesture outside the map after focus moved to a
    // nearby control. Do not retain its scale and swallow the next pinch.
    stage.addEventListener('focusout',()=>{
      queueMicrotask(()=>{
        if(!stageFocused())safariScale=safariMarker=null;
      });
    },{signal:this.lifetime.signal});
    const intentionalMarker=event=>{
      const marker=event.target.closest('button[data-brain-key]');
      return marker===stage.getRootNode().activeElement&&this.regions.contains(marker)?marker:null;
    };
    const trackpadZoom=(factor,marker)=>{
      const before=this.camera.distance;
      const after=brainClamp(before*factor,3.2,8);
      // A focused region/device can open deeper, but ordinary entity,
      // original-detail, rule and actuator buttons never receive a click.
      const inward=before>=3.9&&after<3.9&&marker&&!marker.hidden&&
        marker.getAttribute('aria-hidden')!=='true'&&this.regions.contains(marker)&&
        (this.scope?.spatialOverview||marker.dataset.nodeType==='device'&&typeof marker.brainZoom==='function');
      const outward=before<5.7&&after>=5.7&&this.scope?.goUp;
      const enabled=stage.dataset.cameraSemanticWheel==='true'&&!this.zoomTransfer;
      if(enabled&&inward){
        const map=stage.getBoundingClientRect(),target=marker.getBoundingClientRect();
        const pan=(value,origin,length)=>brainClamp((value-origin)/Math.max(1,length)-.5,-.20,.20);
        this.zoomTransfer={key:marker.dataset.brainKey,
          panX:pan(target.x+target.width/2,map.x,map.width),
          panY:pan(target.y+target.height/2,map.y,map.height)};
        this.zoom(factor);
        if(!this.semanticZoom(true,marker))this.zoomTransfer=null;
      }else if(enabled&&outward){
        this.zoom(factor);
        this.semanticZoom(false);
      }else this.zoom(factor);
    };
    // Safari can deliver desktop trackpad pinches as GestureEvent rather
    // than a control-modified wheel event. Do not zoom the browser elsewhere.
    stage.addEventListener('gesturestart',event=>{
      if(!acceptsPinch(event))return;
      safariScale=1;safariMarker=intentionalMarker(event);event.preventDefault();
    },{passive:false});
    stage.addEventListener('gesturechange',event=>{
      if(safariScale===null||!acceptsPinch(event)||!Number.isFinite(event.scale)||event.scale<=0)return;
      event.preventDefault();
      trackpadZoom(safariScale/event.scale,safariMarker);safariScale=event.scale;
    },{passive:false});
    stage.addEventListener('gestureend',event=>{
      if(safariScale!==null&&acceptsPinch(event))event.preventDefault();
      safariScale=safariMarker=null;
    },{passive:false});
    stage.addEventListener('wheel', event => {
      if (!event.deltaY || event.metaKey || event.target.closest('.brain-quick-history[data-pinned]')) return;
      if(event.ctrlKey){
        if(!acceptsPinch(event))return;
        event.preventDefault();
        if(safariScale===null)trackpadZoom(Math.exp(brainClamp(event.deltaY*.012,-.24,.24)),intentionalMarker(event));
        return;
      }
      const pixels = event.deltaY * ([1, 16, stage.clientHeight][event.deltaMode] || 1);
      const marker=event.target.closest('button[data-brain-key]');
      const focused=stageFocused();
      if(stage.dataset.cameraZoom==='anchored'){
        // Trackpad scrolling changes camera distance, not logical selection.
        if(!focused)return;
        event.preventDefault();
        this.zoom(Math.exp(brainClamp(pixels*.002,-.35,.35)));
        return;
      }
      // Desktop arrival need not click a zone first. Only consume scroll
      // on an actionable zoom marker; unlabeled canvas still scrolls normally
      // until intentionally focused, and browser pinch/zoom remains native.
      if(!focused){
        const canEnter=pixels<0&&stage.dataset.cameraZoom!=='continuous'&&marker&&
          !marker.hidden&&marker.getAttribute('aria-hidden')!=='true'&&this.regions.contains(marker);
        if(canEnter&&this.semanticZoom(true,marker))event.preventDefault();
        return;
      }
      event.preventDefault();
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
      if (event.target.closest('.brain-quick-history[data-pinned]') || event.button !== 0 || pointers.size >= 2 ||
        (pointers.size && (event.pointerType !== 'touch' || [...pointers.values()][0].type !== 'touch'))) return;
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
          if(inward&&target&&anchored&&(this.scope?.spatialOverview||target.dataset.nodeType==='rule'||typeof target.brainZoom==='function')){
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
              (stage.dataset.cameraZoom==='anchored' && this.scope?.goUp ? (this.scope.goUp(),true) : this.semanticZoom(false))))) transitioned=true;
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
        event.stopImmediatePropagation();
      }
    }, true);
  }
}

export {BrainScene,brainZoneColors};
