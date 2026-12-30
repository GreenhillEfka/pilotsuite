/**
 * Focused ordinary source and inert DOM/GL protocol tests.
 * Actual zone, module, App, RuleFlow, Bridge and mesh are imported by runner.
 * The injected GL records uploads and draw calls. It is not a GPU/browser.
 */
export function makeBrainGLProtocolFixture(assert,{badShader=false,depth=true}={}){
    let next=1,bound=null;const calls=[],matrices=[],draws=[],buffers=new Map(),deleted=[],errors=[];
    const g={calls,matrices,draws,buffers,deleted,errors,
      ARRAY_BUFFER:1,STATIC_DRAW:2,DYNAMIC_DRAW:3,VERTEX_SHADER:4,FRAGMENT_SHADER:5,
      COMPILE_STATUS:6,LINK_STATUS:7,FLOAT:8,TRIANGLES:9,LINES:10,POINTS:11,
      DEPTH_TEST:12,CULL_FACE:13,BLEND:14,LEQUAL:15,FRONT:16,BACK:17,SRC_ALPHA:18,
      ONE_MINUS_SRC_ALPHA:19,COLOR_BUFFER_BIT:32,DEPTH_BUFFER_BIT:64,NO_ERROR:0,
      getContextAttributes:()=>({depth}),
      createShader:()=>({id:next++}),shaderSource(s,t){assert.ok(t.includes('void main'));},
      compileShader(){},getShaderParameter:()=>!badShader,deleteShader(s){deleted.push(s);},
      createProgram:()=>({id:next++}),attachShader(){},linkProgram(){},getProgramParameter:()=>true,
      deleteProgram(p){deleted.push(p);},useProgram(){},
      getAttribLocation:(_p,n)=>n==='a_position'?0:1,getUniformLocation:(_p,n)=>n,
      enableVertexAttribArray(){},createBuffer:()=>({id:next++}),
      deleteBuffer(b){deleted.push(b);},bindBuffer(_target,b){bound=b;},
      bufferData(_target,data,_usage){assert.ok(ArrayBuffer.isView(data));assert.ok([...data].every(Number.isFinite));
        buffers.set(bound,[...data]);},
      vertexAttribPointer(_a,n,_type,_normalized,stride,offset){assert.equal(n,3);assert.equal(stride,24);assert.ok(offset===0||offset===12);},
      uniform4f(k,...v){if(k==='u_color')this.color=v;},uniform1f(){},
      uniformMatrix4fv(k,t,m){assert.equal(k,'u_matrix');assert.equal(t,false);assert.equal(m.length,16);
        assert.ok([...m].every(Number.isFinite));matrices.push([...m]);},
      drawArrays(mode,start,count){assert.equal(start,0);assert.equal(buffers.get(bound).length/6,count);
        draws.push({mode,count,color:this.color,data:buffers.get(bound),depthMask:calls.filter(c=>c[0]==='depthMask').at(-1)?.[1]});},
      getError(){return errors.shift()??0;}
    };
    for(const k of ['viewport','clearColor','clearDepth','depthMask','enable','disable','depthFunc','clear','cullFace','blendFunc'])
      g[k]=(...args)=>calls.push([k,...args]);
    return g;
  }

export function registerSemanticBrainRendererTests({test,assert,visual,mesh,bridge,compose,app,projectZone}){
  const SNAP='fictional-brain-snapshot';
  const C=mesh.BRAIN_DESIGN_MESH;
  const revision=i=>i%2===0?7:'7';
  class Element {
    constructor(tag,doc){this.tagName=tag.toUpperCase();this.ownerDocument=doc;this.children=[];
      this.parentNode=null;this.className='';this.attrs=new Map();this.listeners=new Map();this.ownText='';
      this.nodeType=1;this.width=640;this.height=420;this.disabled=false;this.focuses=[];}
    set textContent(v){this.ownText=String(v);for(const n of this.children)n.parentNode=null;this.children=[];}
    get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
    get childNodes(){return this.children;}
    append(...nodes){for(const n of nodes){assert.equal(n.parentNode,null);n.parentNode=this;this.children.push(n);}}
    setAttribute(k,v){this.attrs.set(k,String(v));}
    getAttribute(k){return this.attrs.get(k)??null;}
    addEventListener(k,f){const list=this.listeners.get(k)??new Set();list.add(f);this.listeners.set(k,list);}
    removeEventListener(k,f){this.listeners.get(k)?.delete(f);}
    fire(k,event={}){if(k==='click'&&this.disabled)return;for(const f of [...(this.listeners.get(k)??[])])f(event);}
    focus(o){this.focuses.push(o);this.ownerDocument.activeElement=this;}
    getContext(kind,options){this.ownerDocument.contextCalls.push({kind,options});return this.ownerDocument.gl;}
    getBoundingClientRect(){return {left:0,top:0,width:640,height:420};}
  }
  const glFixture=options=>makeBrainGLProtocolFixture(assert,options);
  function docFixture({gl=glFixture(),mediaReduced=false,animation=false}={}){
    const raf=new Map();let sequence=0;
    const doc={gl,contextCalls:[],activeElement:null,
      defaultView:{devicePixelRatio:1,matchMedia:()=>({matches:mediaReduced})},
      createElement(tag){return new Element(tag,this);},
      step(time){const q=[...raf.values()];raf.clear();for(const f of q)f(time);},raf
    };
    if(animation){
      doc.defaultView.requestAnimationFrame=f=>{const key=++sequence;raf.set(key,f);return key;};
      doc.defaultView.cancelAnimationFrame=key=>raf.delete(key);
    }
    return doc;
  }
  const flatten=el=>[el,...el.children.flatMap(flatten)];
  const byClass=(el,cls)=>flatten(el).filter(n=>n.className===cls);
  const scope=i=>({zone_id:'fictional-zone-'+i,revision:revision(i),snapshot_id:SNAP});
  const modScope=i=>({...scope(i),module_id:'module-light'});
  const identities=i=>({p:'motion.synthetic_'+i,l:'light.synthetic_'+i,x:'sensor.synthetic_'+i,shared:'sensor.shared'});
  function graphInput(i,sc=modScope(i),rule_revision=2,ruleLabel='Fiktive vorhandene Regel'){
    const {p,l,x}=identities(i),rule_id='fictional-rule-'+i;
    const node=(node_id,kind,member_id)=>({node_id,kind,label:node_id,member_id});
    const edge=(edge_id,from_node_id,to_node_id)=>({edge_id,from_node_id,to_node_id,label:null});
    const evidence=(target_id,state,evidence_id)=>({scope:sc,rule_id,rule_revision:rule_revision===0?0:rule_revision,target_kind:'edge',target_id,state,evidence_id,
      run_id:'fictive-run-'+evidence_id,observed_at:'2030-01-01T10:00:00Z',reason:null});
    return {scope:sc,rules:[{scope:sc,rule_id,rule_revision,label:ruleLabel,
      nodes:[node('trigger','trigger',p),node('condition','condition',x),node('action','action',l),node('unplaced','action','sensor.unplaced')],
      edges:[edge('configured','trigger','condition'),edge('historical','condition','action'),
        edge('current','trigger','action'),edge('without-position','action','unplaced')]}],
      evidence:[evidence('historical','historical_observed','past'),evidence('current','active_evidenced','now'),
        evidence('without-position','active_evidenced','cannot-place')],coverage:null,proposals:[]};
  }
  function makeCase({zeroRevision=false,ruleLabel='Fiktive vorhandene Regel'}={}){
    const scopeFor=i=>zeroRevision&&i===0?{...scope(i),revision:-0}:scope(i);
    const zoneViews=C.slots.map((slot,i)=>{
      const s=scopeFor(i),{p,l,x,shared}=identities(i);
      const zoneInput={...s,memberships:[p,l,x,shared].map(id=>({id,basis:['direct']})),
        members:[{id:p,snapshot_id:SNAP,state:'on'},{id:l,snapshot_id:SNAP,state:'off'},
          {id:x,snapshot_id:SNAP,state:'0',numeric:0,unit:'lx'},
          {id:shared,snapshot_id:SNAP,state:'unknown'}],
        modules:[{zone_id:s.zone_id,revision:s.revision,module_id:'module-light'}],
        assignments:[{zone_id:s.zone_id,revision:s.revision,module_id:null,role:'presence',reference_id:'p-'+i,member_ids:[p],report_member_id:p},
          {zone_id:s.zone_id,revision:s.revision,module_id:'module-light',role:'light',reference_id:'l-'+i,member_ids:[l],report_member_id:l},
          {zone_id:s.zone_id,revision:s.revision,module_id:'module-light',role:'lux',reference_id:'x-'+i,member_ids:[x],report_member_id:x}]};
      const proj=projectZone(zoneInput);
      return compose(docFixture(),proj,i===0?{ruleInputs:[graphInput(i,{...s,module_id:'module-light'},zeroRevision?-0:2,ruleLabel)]}:{},
        {stockSnapshotText:r=>r.numeric===null?r.state:String(r.numeric)+' '+r.unit});
    });
    const sceneApp=app({snapshot_id:SNAP,zoneViews});
    const layouts=C.slots.map((slot,i)=>{
      const g=slot.geometry,{p,l,x,shared}=identities(i);
      const first=C.faces.find(f=>f.face_id===slot.faces[0].face_id);
      const toward=(idx,frac)=>g.center.map((v,k)=>v+(C.vertices[first.polygon[idx]][k]-v)*frac);
      // Actual design coordinates are expressly provided, not derived as fake
      // physical locations. Same globally canonical member is unplaced here.
      return {scope:zeroRevision&&i===0?{...scopeFor(i),revision:0}:scopeFor(i),geometry:g,placements:[{member_id:p,position:g.center},
        {member_id:l,position:toward(0,.15)},{member_id:x,position:toward(1,.22)},
        {member_id:shared,position:null}]};
    });
    const makeScene=rows=>bridge(sceneApp,{snapshot_id:SNAP,zones:rows});
    return {sceneApp,layouts,makeScene,scene:makeScene(layouts)};
  }
  const fixture=makeCase();
  const cloneGeometry=g=>({shape_id:g.shape_id,center:[...g.center],
    bounds:{min:[...g.bounds.min],max:[...g.bounds.max]}});
  test('Brain design mapping preserves actual scopes and local memberships, no shape-name inference',()=>{
    const p=visual.prepareBrainScene3D(fixture.scene,C,scope(0));
    assert.strictEqual(p.scene,fixture.scene);assert.equal(p.mappedCount,13);
    for(const item of p.slots){
      const zone=fixture.scene.zones.find(z=>z.geometry.shape_id===item.shape_id);
      assert.strictEqual(item.binding.scope,zone.scope);
      assert.strictEqual(item.binding.zone,zone);assert.equal(item.binding.positions.length,3);
      for(const row of item.binding.positions){
        assert.ok(zone.placements.includes(row.descriptor));
        assert.equal(row.member_id,row.descriptor.member_id);
        assert.deepEqual(row.position,row.descriptor.position);
        assert.notStrictEqual(row.position,row.descriptor.position);
        assert.ok(Object.isFrozen(row.position));
      }
      assert.ok(item.binding.positions.every(row=>row.member_id!=='sensor.shared'));
    }
    assert.equal(fixture.scene.members.filter(m=>m.id==='sensor.shared').length,1);
    const reversed=visual.prepareBrainScene3D(fixture.makeScene([...fixture.layouts].reverse()),C);
    assert.deepEqual(reversed.slots.map(s=>s.binding.scope),p.slots.map(s=>s.binding.scope));
    const partial=visual.prepareBrainScene3D(fixture.makeScene(fixture.layouts.slice(0,2)),C);
    assert.equal(partial.mappedCount,2);assert.equal(partial.slots.filter(s=>s.binding===null).length,11);
    assert.equal(visual.prepareBrainScene3D(fixture.makeScene([]),C).mappedCount,0);
    const first=fixture.layouts[0],second=fixture.layouts[1],g=first.geometry;
    const invalid=[
      [{...first,geometry:{...cloneGeometry(g),shape_id:'unknown-shape'}}],
      [{...first,geometry:{...cloneGeometry(g),center:g.center.map((n,i)=>n+(i===0?.00001:0))}}],
      [first,{...second,geometry:g}],
      [{...first,geometry:{...cloneGeometry(g),bounds:{min:g.bounds.min,max:g.bounds.max.map((n,i)=>n+(i===0?.01:0))}}}]
    ];
    for(const l of invalid){
      const scene=fixture.makeScene(l),neutral=visual.prepareBrainScene3D(scene,C);
      assert.equal(neutral.mappedCount,0);assert.ok(neutral.slots.every(s=>s.binding===null));
      const noGPU=docFixture(),withheld=visual.renderBrainScene3D(noGPU,scene,{});
      assert.equal(withheld.status,'held');assert.equal(noGPU.contextCalls.length,0);withheld.dispose();
    }
    assert.throws(()=>visual.prepareBrainScene3D(fixture.scene,{...C}));
    assert.throws(()=>visual.prepareBrainScene3D(fixture.scene,C,{...scope(0),revision:'7'}));
    const good=fixture.scene.zones[0],place=good.placements[0];
    const foreign={...fixture.scene,zones:[{...good,placements:[{...place,membership:{...place.membership}},...good.placements.slice(1)]},...fixture.scene.zones.slice(1)]};
    assert.throws(()=>visual.prepareBrainScene3D(foreign,C));
    const tooFar={...first,placements:first.placements.map(p=>p.member_id===identities(0).l?{...p,position:[20,20,20]}:p)};
    const only=visual.prepareBrainScene3D(fixture.makeScene([tooFar]),C);
    assert.equal(only.slots.find(s=>s.binding).binding.positions.length,2);
  });
  test('Actual directed edge evidence survives exact spatial endpoint check without foreign position or activation',()=>{
    const p=visual.prepareBrainScene3D(fixture.scene,C);
    const a=p.slots[0].binding,graph=fixture.scene.zones[0].modules[0].ruleProjection;
    assert.equal(a.edges.length,3);
    assert.deepEqual(a.edges.map(e=>[e.edge.edge_id,e.status]),[
      ['configured','configured'],['historical','historical_observed'],['current','active_evidenced']]);
    for(const e of a.edges){assert.strictEqual(e.graph,graph);assert.strictEqual(e.rule,graph.rules[0]);
      assert.ok(graph.rules[0].edges.includes(e.edge));assert.ok(a.positions.some(p=>p.position===e.a));
      assert.ok(a.positions.some(p=>p.position===e.b));}
    assert.ok(!a.edges.some(e=>e.edge.edge_id==='without-position'));
    const r=graph.rules[0],bogus={...r,edges:r.edges.map(e=>e.edge_id==='configured'?
      {...e,current:{...e.current,state:'active_evidenced',evidence_ids:['missing']}}:e)};
    const z=fixture.scene.zones[0];
    const forged={...fixture.scene,zones:[{...z,modules:[{...z.modules[0],ruleProjection:{...graph,rules:[bogus]}}]},...fixture.scene.zones.slice(1)]};
    assert.equal(visual.prepareBrainScene3D(forged,C).slots[0].binding.edges.length,0);
  });
  // Independent exterior-ray oracle uses same admitted triangle coordinates
  // but plane hit then barycentric point inclusion, not Moller-Trumbore.
  function oracle(frame,x,y){
    const add=(a,b)=>a.map((n,i)=>n+b[i]),sub=(a,b)=>a.map((n,i)=>n-b[i]);
    const mul=(a,n)=>a.map(v=>v*n),dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0);
    const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
    const d=add(add(frame.forward,mul(frame.right,x*frame.tanX)),mul(frame.up,y*frame.tanY));
    let best=Infinity,shape=null,tie=false;
    for(const face of C.faces.filter(f=>f.kind==='exterior'))for(const t of face.triangles){
      const [a,b,c]=t.map(i=>C.vertices[i]),u=sub(b,a),v=sub(c,a),n=cross(u,v),den=dot(n,d);
      if(den>=-1e-10)continue;
      const k=dot(n,sub(a,frame.eye))/den;if(k<frame.near||k>frame.far)continue;
      const q=sub(add(frame.eye,mul(d,k)),a),uu=dot(u,u),uv=dot(u,v),vv=dot(v,v),qu=dot(q,u),qv=dot(q,v);
      const det=uu*vv-uv*uv,A=(qu*vv-qv*uv)/det,B=(qv*uu-qu*uv)/det;
      if(A<0||B<0||A+B>1)continue;
      if(k<best-1e-8){best=k;shape=face.owners[0].shape_id;tie=false;}
      else if(Math.abs(k-best)<=1e-8&&shape!==face.owners[0].shape_id)tie=true;
    }
    return tie?null:shape;
  }
  test('True exterior triangle picking agrees with independent 121 ray plane intersections and visible depth',()=>{
    const frame=visual.brainCameraFrame({target:[0,.1,.04],radius:1.9},640/420);
    let hits=0,misses=0;
    for(let i=-5;i<=5;i++)for(let j=-5;j<=5;j++){
      const x=i*.17,y=j*.17,want=oracle(frame,x,y),got=visual.pickBrainShape(frame,x,y);
      assert.equal(got,want);if(got)hits++;else misses++;
    }
    assert.ok(hits>5&&misses>5);
    assert.equal(visual.pickBrainShape(frame,1.1,0),null);
    const positions=[{member_id:'a',position:[0,.1,.04]},{member_id:'b',position:[0,.1,.04]}];
    assert.equal(visual.pickBrainMember(frame,positions,0,0,640,420),null);
    assert.strictEqual(visual.pickBrainMember(frame,[positions[0]],0,0,640,420),positions[0]);
  });
  test('Detached genuine triangle/depth draw protocol, keyboard and explicit current-vs-inspection with return',()=>{
    const d=docFixture(),intents=[];
    const out=visual.renderBrainScene3D(d,fixture.scene,{geometryAsset:C,onIntent:i=>intents.push(i),reducedMotion:true});
    assert.equal(out.status,'rendered');assert.equal(out.element.parentNode,null);assert.strictEqual(out.scene,fixture.scene);
    assert.deepEqual(d.contextCalls,[{kind:'webgl',options:{alpha:true,antialias:true,depth:true}}]);
    assert.ok(d.gl.calls.some(c=>c[0]==='enable'&&c[1]===d.gl.DEPTH_TEST));
    const tris=d.gl.draws.filter(x=>x.mode===d.gl.TRIANGLES);
    assert.equal(tris.length,13);assert.equal(tris.reduce((n,x)=>n+x.count,0),420*3);
    const zones=byClass(out.element,'ps-brain-3d__button').filter(b=>b.getAttribute('data-shape-id'));
    assert.equal(zones.length,13);
    const first=zones.find(b=>b.getAttribute('data-shape-id')===C.slots[0].shape_id);
    first.focus({preventScroll:true});first.fire('click');
    assert.equal(intents.length,1);assert.equal(intents[0].kind,'zone');assert.strictEqual(intents[0].scope,fixture.scene.zones[0].scope);
    assert.match(out.element.textContent,/Keine aktuelle Zonenauswahl bereitgestellt.*Räumliche Inspektion: fictional-zone-0/);
    const members=byClass(out.element,'ps-brain-3d__members')[0].children.filter(b=>b.tagName==='BUTTON');
    assert.equal(members.length,3);assert.ok(d.gl.draws.some(x=>x.mode===d.gl.POINTS&&x.count===3));
    const captions=byClass(out.element,'ps-brain-3d__edge-caption');
    assert.deepEqual(captions.map(x=>x.getAttribute('data-evidence-state')),['configured','historical_observed','active_evidenced']);
    assert.ok(captions.every(x=>x.getAttribute('data-edge-id')!=='without-position'));
    const m=members[0],back=byClass(out.element,'ps-brain-3d__controls')[0].children[0];
    m.fire('click');assert.equal(intents[1].kind,'member');assert.equal(intents[1].member_id,m.textContent);
    back.fire('click');assert.strictEqual(d.activeElement,m);assert.equal(intents.length,2);
    back.fire('click');assert.strictEqual(d.activeElement,first);assert.equal(intents.length,2);
    m.fire('click');assert.equal(intents.length,2); // retired detached button cannot signal
    const drawCount=d.gl.draws.length;out.dispose();out.dispose();first.fire('click');
    assert.equal(intents.length,2);assert.equal(d.gl.draws.length,drawCount);
    assert.equal(out.element.parentNode,null);assert.ok(d.gl.deleted.length>=42);
  });
  test('Nearest pointer hit and actual type-safe selected scope, one neutral unassigned mapping and no implied data',()=>{
    const d=docFixture(),intents=[];
    const out=visual.renderBrainScene3D(d,fixture.scene,{onIntent:i=>intents.push(i),reducedMotion:true});
    const canvas=byClass(out.element,'ps-brain-3d__canvas')[0];
    canvas.fire('click',{clientX:320,clientY:210});
    assert.equal(intents.length,1);
    assert.strictEqual(intents[0].scope,fixture.scene.zones.find(z=>z.geometry.shape_id===intents[0].shape_id).scope);
    assert.ok(C.slots.some(s=>s.shape_id===intents[0].shape_id));out.dispose();
    const pdoc=docFixture(),partial=visual.renderBrainScene3D(pdoc,fixture.makeScene([fixture.layouts[0]]),{reducedMotion:true});
    assert.equal(partial.status,'rendered');
    assert.equal(byClass(partial.element,'ps-brain-3d__button').filter(b=>b.getAttribute('data-shape-id')).length,1);
    assert.match(partial.element.textContent,/1 von 13 Designvolumen zugeordnet/);partial.dispose();
    const sel=visual.renderBrainScene3D(docFixture(),fixture.scene,{selectedScope:scope(1),reducedMotion:true});
    assert.equal(sel.status,'rendered');assert.match(sel.element.textContent,/Aktuelle Auswahl: fictional-zone-1.*Räumliche Inspektion: fictional-zone-1/);sel.dispose();
    const stale=docFixture(),held=visual.renderBrainScene3D(stale,fixture.scene,{selectedScope:{...scope(1),revision:7}});
    assert.equal(held.status,'held');assert.equal(stale.contextCalls.length,0);
    const absent=docFixture(),none=visual.renderBrainScene3D(absent,fixture.makeScene([]),{});
    assert.equal(none.status,'held');assert.equal(absent.contextCalls.length,0);assert.match(none.element.textContent,/keine aktuellen Designzuordnungen/);
  });
  test('Smooth local camera stepping, reduced motion and unavailable/lost context stay honest without substitute graphic',()=>{
    const d=docFixture({animation:true}),out=visual.renderBrainScene3D(d,fixture.scene,{});
    const initial=d.gl.matrices.at(-1),first=byClass(out.element,'ps-brain-3d__button').find(b=>b.getAttribute('data-shape-id'));
    first.fire('click');assert.equal(d.raf.size,1);d.step(0);assert.equal(d.raf.size,1);
    d.step(160);const mid=d.gl.matrices.at(-1);d.step(320);const end=d.gl.matrices.at(-1);
    assert.equal(d.raf.size,0);assert.notDeepEqual(initial,mid);assert.notDeepEqual(mid,end);
    // view direction and perspective terms remain exactly unchanged through zoom,
    // translation/clipping terms may change.
    for(const i of [0,1,3,4,5,7,8,9,11])assert.equal(initial[i],end[i]);out.dispose();
    for(const options of [{reducedMotion:true},{reducedMotion:false}]){
      const dr=docFixture({animation:true,mediaReduced:!options.reducedMotion});
      const a=visual.renderBrainScene3D(dr,fixture.scene,options);
      byClass(a.element,'ps-brain-3d__button').find(b=>b.getAttribute('data-shape-id')).fire('click');
      assert.equal(dr.raf.size,0);a.dispose();
    }
    for(const gl of [null,glFixture({badShader:true}),glFixture({depth:false})]){
      const impossible=visual.renderBrainScene3D(docFixture({gl}),fixture.scene,{});
      assert.equal(impossible.status,'held');assert.equal(byClass(impossible.element,'ps-brain-3d__canvas').length,0);
      assert.equal(impossible.element.getAttribute('data-brain-held'),'true');
      assert.match(impossible.element.textContent,/3D-Darstellung nicht verfügbar/);impossible.dispose();
    }
    const lossDoc=docFixture(),intents=[],loss=visual.renderBrainScene3D(lossDoc,fixture.scene,{onIntent:i=>intents.push(i)});
    const c=byClass(loss.element,'ps-brain-3d__canvas')[0],b=byClass(loss.element,'ps-brain-3d__button').find(x=>x.getAttribute('data-shape-id'));
    assert.equal(loss.element.getAttribute('data-brain-held'),null);
    c.fire('webglcontextlost');assert.equal(loss.status,'held');b.fire('click');assert.equal(intents.length,0);
    assert.equal(loss.element.getAttribute('data-brain-held'),'true');
    assert.match(loss.element.textContent,/3D-Kontext verloren/);loss.dispose();
  });
  test('Shared JSON numeric revision equivalence accepts signed zero but not string zero',()=>{
    const exact=makeCase({zeroRevision:true});
    const z=exact.scene.zones[0],requested={...z.scope,revision:0};
    assert.ok(Object.is(z.scope.revision,-0));
    const prepared=visual.prepareBrainScene3D(exact.scene,C,requested);
    assert.strictEqual(prepared.selectedScope,z.scope);
    const binding=prepared.slots[0].binding;
    assert.equal(binding.edges.length,3);
    const active=binding.edges.find(e=>e.status==='active_evidenced');
    assert.ok(Object.is(active.rule.rule_revision,-0));
    assert.ok(Object.is(active.graph.evidence.find(e=>e.state==='active_evidenced').rule_revision,0));
    assert.throws(()=>visual.prepareBrainScene3D(exact.scene,C,{...requested,revision:'0'}));
    const d=docFixture(),out=visual.renderBrainScene3D(d,exact.scene,{selectedScope:requested,reducedMotion:true});
    assert.equal(out.status,'rendered');assert.match(out.element.textContent,/Aktuelle Auswahl: fictional-zone-0/);out.dispose();
  });
  test('Opaque zone shell then faded real positioned member pointer agrees with keyboard and return',()=>{
    const d=docFixture(),intents=[];
    const out=visual.renderBrainScene3D(d,fixture.scene,{onIntent:i=>intents.push(i),reducedMotion:true});
    const canvas=byClass(out.element,'ps-brain-3d__canvas')[0];
    assert.equal(d.gl.draws.some(x=>x.mode===d.gl.POINTS),false);
    assert.ok(d.gl.draws.filter(x=>x.mode===d.gl.TRIANGLES).every(x=>x.color[3]===1&&x.depthMask===true));
    canvas.fire('click',{clientX:320,clientY:210});
    assert.equal(intents.length,1);const zoneIntent=intents[0];
    assert.equal(zoneIntent.kind,'zone');assert.equal(Object.hasOwn(zoneIntent,'member_id'),false);
    const binding=visual.prepareBrainScene3D(fixture.scene,C).slots.find(s=>s.shape_id===zoneIntent.shape_id).binding;
    assert.strictEqual(zoneIntent.scope,binding.scope);
    assert.ok(d.gl.draws.some(x=>x.mode===d.gl.TRIANGLES&&x.color[3]===.24&&x.depthMask===false));
    assert.ok(d.gl.draws.some(x=>x.mode===d.gl.POINTS&&x.count===binding.positions.length&&x.depthMask===true));
    const matrix=d.gl.matrices.at(-1);
    // Independent clip-coordinate calculation from the exact GPU matrix. Use
    // the frontmost explicitly positioned point, not a guessed device spot.
    const screen=p=>{
      const v=[...p.position,1],clip=[0,1,2,3].map(row=>v.reduce((sum,n,col)=>sum+matrix[col*4+row]*n,0));
      return {p,x:clip[0]/clip[3],y:clip[1]/clip[3],z:clip[2]/clip[3]};
    };
    const visible=binding.positions.map(screen).filter(p=>Math.abs(p.x)<1&&Math.abs(p.y)<1&&Math.abs(p.z)<1).sort((a,b)=>a.z-b.z);
    assert.ok(visible.length);const hit=visible[0];
    canvas.fire('click',{clientX:(hit.x+1)*320,clientY:(1-hit.y)*210});
    assert.equal(intents.length,2);const memberIntent=intents[1];
    assert.equal(memberIntent.kind,'member');assert.strictEqual(memberIntent.scope,zoneIntent.scope);
    assert.equal(memberIntent.shape_id,zoneIntent.shape_id);assert.equal(memberIntent.member_id,hit.p.member_id);
    const member=byClass(out.element,'ps-brain-3d__members')[0].children.find(b=>b.tagName==='BUTTON'&&b.textContent===hit.p.member_id);
    member.fire('click');assert.equal(intents.length,3);assert.deepEqual(intents[2],memberIntent);
    const back=byClass(out.element,'ps-brain-3d__controls')[0].children[0];
    const zone=byClass(out.element,'ps-brain-3d__button').find(b=>b.getAttribute('data-shape-id')===zoneIntent.shape_id);
    back.fire('click');assert.strictEqual(d.activeElement,member);
    back.fire('click');assert.strictEqual(d.activeElement,zone);assert.equal(intents.length,3);
    out.dispose();
  });
  test('V3 ambiguous or unsupported design assignment neutral without hiding valid unrelated slot',()=>{
    const [a,b,c,d]=fixture.layouts;
    // The central current Bridge must neutralize every repeated new-design
    // declaration, including one malformed triple with that explicit ID.
    const duplicate={...b,geometry:{...cloneGeometry(a.geometry),center:[40,40,40]}};
    const legacy={...d,geometry:{...cloneGeometry(d.geometry),shape_id:'legacy-generic-shape'}};
    const scene=fixture.makeScene([a,duplicate,c,legacy]);
    assert.deepEqual(scene.zones.slice(0,4).map(z=>z.geometry_status),
      ['invalid_geometry','invalid_geometry','supplied','supplied']);
    const qualified=visual.prepareBrainScene3D(scene,C);
    assert.equal(qualified.mappedCount,1);
    const bound=qualified.slots.filter(s=>s.binding!==null);
    assert.equal(bound[0].shape_id,c.geometry.shape_id);
    assert.strictEqual(bound[0].binding.scope,scene.zones[2].scope);
    const d0=docFixture(),intents=[];
    const out=visual.renderBrainScene3D(d0,scene,{onIntent:i=>intents.push(i),reducedMotion:true});
    assert.equal(out.status,'rendered');
    const buttons=byClass(out.element,'ps-brain-3d__button').filter(b=>b.getAttribute('data-shape-id'));
    assert.equal(buttons.length,1);assert.equal(buttons[0].getAttribute('data-shape-id'),c.geometry.shape_id);
    assert.match(out.element.textContent,/1 von 13 Designvolumen zugeordnet. 12 nicht zugeordnet und nicht auswählbar/);
    buttons[0].fire('click');assert.equal(intents.length,1);
    assert.strictEqual(intents[0].scope,scene.zones[2].scope);out.dispose();
    // Independently retained duplicate known IDs in a scene record are likewise
    // never first-valid. Invalid triple still counts before catalog acceptance.
    const raw=fixture.scene;
    const direct={...raw,zones:[raw.zones[0],{...raw.zones[1],geometry:duplicate.geometry},...raw.zones.slice(2)]};
    const kept=visual.prepareBrainScene3D(direct,C);
    assert.equal(kept.mappedCount,11);
    assert.equal(kept.slots.find(s=>s.shape_id===a.geometry.shape_id).binding,null);
    assert.equal(kept.slots.find(s=>s.shape_id===b.geometry.shape_id).binding,null);
    assert.strictEqual(kept.slots.find(s=>s.shape_id===c.geometry.shape_id).binding.scope,raw.zones[2].scope);
    const emptyDoc=docFixture(),empty=visual.renderBrainScene3D(emptyDoc,fixture.makeScene([a,duplicate,legacy]),{});
    assert.equal(empty.status,'held');assert.equal(emptyDoc.contextCalls.length,0);empty.dispose();
  });
  test('V3 actual padded human rule label retains directed spatial evidence and literal caption',()=>{
    const label='  Fiktive Regel mit Leerraum  ';
    const actual=makeCase({ruleLabel:label});
    const zone=actual.scene.zones[0],graph=zone.modules[0].ruleProjection;
    assert.equal(graph.rules[0].label,label); // actual RuleFlow text contract
    const displayed=visual.prepareBrainScene3D(actual.scene,C).slots[0].binding;
    assert.deepEqual(displayed.edges.map(e=>e.status),['configured','historical_observed','active_evidenced']);
    for(const edge of displayed.edges){
      assert.strictEqual(edge.rule,graph.rules[0]);assert.equal(edge.rule.label,label);
    }
    const out=visual.renderBrainScene3D(docFixture(),actual.scene,{selectedScope:zone.scope,reducedMotion:true});
    assert.equal(out.status,'rendered');
    const captions=byClass(out.element,'ps-brain-3d__edge-caption');
    assert.equal(captions.length,3);assert.ok(captions.every(p=>p.textContent.startsWith(label+' · ')));out.dispose();
  });
  test('V3 caller-owned raw position mutation cannot alter admitted draw pick or local zoom',()=>{
    const base=fixture.layouts[0];
    const layout={...base,placements:base.placements.map(p=>p.position===null?p:{...p,position:[...p.position]})};
    const scene=fixture.makeScene([layout]),z=scene.zones[0];
    const admitted=visual.prepareBrainScene3D(scene,C).slots[0].binding;
    const mutable=layout.placements.filter(p=>p.position!==null);
    const originals=new Map(mutable.map(p=>[p.member_id,[...p.position]]));
    for(const row of mutable)assert.strictEqual(z.placements.find(p=>p.member_id===row.member_id).position,row.position);
    const d=docFixture(),intents=[];
    const out=visual.renderBrainScene3D(d,scene,{selectedScope:z.scope,onIntent:i=>intents.push(i),reducedMotion:true});
    assert.equal(out.status,'rendered');
    const firstDraw=d.gl.draws.filter(x=>x.mode===d.gl.POINTS).at(-1);
    assert.equal(firstDraw.count,3);
    const m=d.gl.matrices.at(-1),clipFor=(matrix,pos)=>{
      const v=[...pos,1],p=[0,1,2,3].map(row=>v.reduce((sum,n,col)=>sum+matrix[col*4+row]*n,0));
      return {x:p[0]/p[3],y:p[1]/p[3],z:p[2]/p[3]};
    };
    const screen=[...originals].map(([member_id,position])=>({member_id,position,...clipFor(m,position)}))
      .filter(p=>Math.abs(p.x)<1&&Math.abs(p.y)<1&&Math.abs(p.z)<1).sort((a,b)=>a.z-b.z);
    assert.ok(screen.length);const target=screen[0];
    mutable.forEach((row,i)=>row.position.splice(0,3,80+i,81,82)); // external caller mutates actual retained vectors
    const zoneButton=byClass(out.element,'ps-brain-3d__button').find(b=>b.getAttribute('data-shape-id')===base.geometry.shape_id);
    const beforeCount=d.gl.draws.length;
    zoneButton.fire('click');
    assert.equal(out.status,'rendered');assert.ok(d.gl.draws.length>beforeCount);
    const laterDraw=d.gl.draws.filter(x=>x.mode===d.gl.POINTS).at(-1);
    assert.deepEqual(laterDraw.data,firstDraw.data); // V2 paints changed external values
    for(const row of admitted.positions){
      assert.deepEqual(row.position,originals.get(row.member_id));
      assert.ok(Object.isFrozen(row.position));
      assert.strictEqual(row.descriptor,z.placements.find(p=>p.member_id===row.member_id));
      assert.notStrictEqual(row.position,row.descriptor.position);
    }
    const canvas=byClass(out.element,'ps-brain-3d__canvas')[0];
    canvas.fire('click',{clientX:(target.x+1)*320,clientY:(1-target.y)*210});
    assert.equal(intents.length,2);assert.equal(intents[1].kind,'member');
    assert.strictEqual(intents[1].scope,z.scope);
    assert.equal(intents[1].member_id,target.member_id);
    const lastDraw=d.gl.draws.filter(x=>x.mode===d.gl.POINTS).at(-1);
    assert.equal(lastDraw.count,1);
    assert.deepEqual(lastDraw.data.slice(0,3),[...new Float32Array(target.position)]);
    const zoomTarget=clipFor(d.gl.matrices.at(-1),target.position);
    assert.ok(Math.abs(zoomTarget.x)<1e-5&&Math.abs(zoomTarget.y)<1e-5);
    out.dispose();
  });
}
