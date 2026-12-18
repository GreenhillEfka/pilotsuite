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
function brainTraceDirection(sensor, branch) {
  const dx=branch.x-sensor.x, dy=branch.y-sensor.y, span=Math.hypot(dx,dy);
  const from=sensor.r+2, to=branch.r+2;
  if (!(span>from+to+5)) return '';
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
    this.observer = new ResizeObserver(() => this.draw());
    this.observer.observe(this.stage);
    this.installControls();
    this.view.hidden = false;
    this.draw();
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
      }
    }
  }

  setScope(letter, reset, structure = true) {
    this.layer.replaceChildren();
    this.scope = {
      structure,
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
    if (reset) this.camera = {...BRAIN_SCOPE_HOME};
    this.draw();
  }

  scopeLayout(width) {
    const {anchor, nodes} = this.scope;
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
      const focused = document.activeElement;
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
    const project = brainPerspective(this.camera, width, height, scoped?.focal);
    const spheres = (scoped?.nodes ?? [...this.zones, ...(this.replayVisible ? this.objects : [])]).map(item => {
      const point = project(item.world);
      const radius = point.scale * item.radius;
      item.element.setAttribute('transform', `translate(${point.x} ${point.y})`);
      item.circle.setAttribute('r', radius);
      item.circle.classList.toggle('is-selected', item.button?.getAttribute('aria-pressed') === 'true');
      return {...item, ...point, r:radius};
    });
    const stack = [...spheres];
    if (scoped) {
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

  installControls() {
    const {stage} = this;
    const actions = {
      ArrowLeft:() => this.rotate(-15,0), ArrowRight:() => this.rotate(15,0),
      ArrowUp:() => this.rotate(0,15), ArrowDown:() => this.rotate(0,-15),
      '+':() => this.zoom(1/1.15), '-':() => this.zoom(1.15),
    };
    stage.addEventListener('keydown', event => {
      if (event.target !== stage || event.altKey || event.ctrlKey || event.metaKey || !Object.hasOwn(actions, event.key)) return;
      event.preventDefault();
      actions[event.key]();
    });
    this.view.querySelector('.brain-camera').addEventListener('click', event => {
      const action = event.target.closest('button')?.dataset.camera;
      if (action === 'reset') { this.camera = {...(this.scope ? BRAIN_SCOPE_HOME : BRAIN_CAMERA_HOME)}; this.draw(); }
      else if (Object.hasOwn(actions, action)) actions[action]();
    });
    stage.addEventListener('wheel', event => {
      if (!stage.contains(document.activeElement) || !event.deltaY) return;
      event.preventDefault();
      const pixels = event.deltaY * ([1, 16, stage.clientHeight][event.deltaMode] || 1);
      this.zoom(Math.exp(brainClamp(pixels * .002, -.35, .35)));
    }, {passive:false});
    this.installGestures();
  }

  installGestures() {
    const {stage} = this;
    const pointers = new Map();
    let suppressClick = false;
    const point = event => ({x:event.clientX, y:event.clientY});
    const span = () => {
      const [a,b] = pointers.values();
      return Math.hypot(a.x-b.x, a.y-b.y);
    };
    const capture = id => stage.setPointerCapture(id);
    stage.addEventListener('pointerdown', event => {
      if (event.button !== 0 || pointers.size >= 2 ||
        (pointers.size && (event.pointerType !== 'touch' || [...pointers.values()][0].type !== 'touch'))) return;
      if (!pointers.size) suppressClick = false;
      pointers.set(event.pointerId, {...point(event), type:event.pointerType});
      if (!event.target.closest('button')) stage.focus({preventScroll:true});
      if (pointers.size === 2) {
        suppressClick = true;
        for (const id of pointers.keys()) capture(id);
      }
    });
    stage.addEventListener('pointermove', event => {
      const previous = pointers.get(event.pointerId);
      if (!previous) return;
      const current = {...point(event), type:previous.type};
      const dx = current.x - previous.x, dy = current.y - previous.y;
      if (pointers.size === 2) {
        const before = span();
        pointers.set(event.pointerId, current);
        const after = span();
        if (before > 0 && after > 0) this.zoom(before/after);
      } else if (suppressClick || Math.hypot(dx,dy) >= 6) {
        suppressClick = true;
        capture(event.pointerId);
        pointers.set(event.pointerId, current);
        this.rotate(dx*.55, dy*.55);
      }
    });
    // Use document so a mouse released outside the stage before capture is also cleared.
    document.addEventListener('pointerup', event => pointers.delete(event.pointerId));
    document.addEventListener('pointercancel', event => {
      if (pointers.delete(event.pointerId)) suppressClick = true;
    });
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
