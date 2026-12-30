/**
 * Native WebGL presentation of the one explicitly supplied Brain scene.
 * Semantic design coordinates only. Nothing here acquires data, assigns HA
 * membership, changes the existing selection, runs rules or opens a route.
 */
import {BRAIN_DESIGN_MESH} from './brain-semantic-mesh.mjs';

const Z=['zone_id','revision','snapshot_id'];
const M=[...Z,'module_id'];
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(v));
const id=v=>typeof v==='string'&&v.length>0&&v===v.trim();
const displayText=v=>typeof v==='string'&&v.trim().length>0;
const revision=v=>id(v)||(Number.isSafeInteger(v)&&v>=0);
const arr=v=>Array.isArray(v)&&Array.from({length:v.length},(_,i)=>Object.hasOwn(v,i)).every(Boolean);
const vec=v=>arr(v)&&v.length===3&&v.every(Number.isFinite);
const sameVec=(a,b)=>vec(a)&&vec(b)&&a.every((n,i)=>Object.is(n,b[i]));
const scopeOK=(s,keys=Z)=>plain(s)&&Object.keys(s).length===keys.length&&
  keys.every(k=>Object.hasOwn(s,k)&&(k==='revision'?revision(s[k]):id(s[k])));
const sameScope=(a,b,keys=Z)=>scopeOK(a,keys)&&scopeOK(b,keys)&&keys.every(k=>a[k]===b[k]);
const sameZone=(a,b)=>a&&b&&Z.every(k=>a[k]===b[k]);
const sameList=(a,b)=>arr(a)&&arr(b)&&a.length===b.length&&a.every((v,i)=>v===b[i]);
const fail=reason=>{throw new TypeError(reason);};
const freeze=Object.freeze;
const V=BRAIN_DESIGN_MESH.vertices;
const faceById=new Map(BRAIN_DESIGN_MESH.faces.map(f=>[f.face_id,f]));
const slotById=new Map(BRAIN_DESIGN_MESH.slots.map(s=>[s.shape_id,s]));
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const scale=(v,s)=>v.map(n=>n*s);
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const length=v=>Math.hypot(...v);
const unit=v=>scale(v,1/length(v));
const lerp=(a,b,t)=>add(a,scale(sub(b,a),t));
const UP=[0,1,0];
const DIRECTION=unit([1.05,.65,2.4]);
const FOV=Math.PI/4;
const PALETTE=[
  [.32,.62,.91],[.32,.81,.72],[.64,.52,.86],[.92,.56,.45],
  [.90,.76,.35],[.48,.71,.46],[.89,.47,.70],[.31,.72,.93],
  [.70,.71,.33],[.82,.55,.31],[.46,.65,.82],[.70,.57,.83],[.84,.77,.57]
];
const NEUTRAL=[.43,.47,.52];
function orientedTriangles(face,orientation){
  return face.triangles.map(tr=>orientation===1?tr:[tr[0],tr[2],tr[1]]);
}
function trianglesFor(slot,outerOnly){
  return slot.faces.flatMap(ref=>{
    const f=faceById.get(ref.face_id);
    return outerOnly&&f.kind!=='exterior'?[]:orientedTriangles(f,ref.orientation);
  });
}
function polygonLines(slot,outerOnly){
  const found=new Set(),lines=[];
  for(const ref of slot.faces){
    const f=faceById.get(ref.face_id);
    if(outerOnly&&f.kind!=='exterior')continue;
    for(let i=0;i<f.polygon.length;i++){
      const a=f.polygon[i],b=f.polygon[(i+1)%f.polygon.length];
      const key=a<b?a+':'+b:b+':'+a;
      if(found.has(key))continue;
      found.add(key);lines.push([V[a],V[b]]);
    }
  }
  return lines;
}
const catalog=BRAIN_DESIGN_MESH.slots.map((slot,i)=>({
  slot,color:PALETTE[i],outer:trianglesFor(slot,true),all:trianglesFor(slot,false),
  outline:polygonLines(slot,false)
}));
const byShape=new Map(catalog.map(row=>[row.slot.shape_id,row]));
const fullBounds={min:[0,1,2].map(i=>Math.min(...V.map(v=>v[i]))),
  max:[0,1,2].map(i=>Math.max(...V.map(v=>v[i])))};
function poseOf(bounds,target){
  const radius=Math.max(...VEC_CORNERS(bounds).map(v=>length(sub(v,target))),.025);
  return {target:[...target],radius};
}
function VEC_CORNERS({min,max}){
  return [min[0],max[0]].flatMap(x=>[min[1],max[1]].flatMap(y=>[min[2],max[2]].map(z=>[x,y,z])));
}
const fullPose=poseOf(fullBounds,scale(add(fullBounds.min,fullBounds.max),.5));
function sameGeometry(g,k){
  return plain(g)&&Object.keys(g).length===3&&g.shape_id===k.shape_id&&
    sameVec(g.center,k.center)&&plain(g.bounds)&&Object.keys(g.bounds).length===2&&
    sameVec(g.bounds.min,k.bounds.min)&&sameVec(g.bounds.max,k.bounds.max);
}
// The sealed design is a convex partition; outward oriented cell triangles
// define its closed half spaces. This is design containment, not room location.
function inside(position,slot){
  if(!vec(position))return false;
  const {min,max}=slot.geometry.bounds;
  if(position.some((v,i)=>v<min[i]-1e-8||v>max[i]+1e-8))return false;
  return byShape.get(slot.shape_id).all.every(tr=>{
    const a=V[tr[0]],n=unit(cross(sub(V[tr[1]],a),sub(V[tr[2]],a)));
    return dot(n,sub(position,a))<=1e-8;
  });
}
function uniqueIndex(rows,key,where){
  if(!arr(rows))fail('Ungültige '+where+' Liste.');
  const result=new Map();
  for(const row of rows){
    if(!plain(row)||!id(row[key])||result.has(row[key]))fail('Mehrdeutige '+where+' Identität.');
    result.set(row[key],row);
  }
  return result;
}
function edgeStatus(edge,rule,evidence){
  if(edge.configured!==true||!arr(edge.historical_evidence)||!plain(edge.current)||
     !arr(edge.current.evidence_ids)||!['active_evidenced','unknown'].includes(edge.current.state))return null;
  const links=(ids,state)=>new Set(ids).size===ids.length&&ids.every(k=>{
    const e=evidence.get(k);
    return id(k)&&e&&e.state===state&&e.rule_id===rule.rule_id&&
      e.rule_revision===rule.rule_revision&&
      (state==='unknown'||id(e.run_id)&&id(e.observed_at));
  });
  if(!links(edge.historical_evidence,'historical_observed')||
     !links(edge.current.evidence_ids,edge.current.state))return null;
  if(edge.current.state==='active_evidenced')
    return edge.current.evidence_ids.length?'active_evidenced':null;
  return edge.historical_evidence.length?'historical_observed':'configured';
}
function placedEdges(zone,positions){
  const result=[];
  if(!arr(zone.modules))return result;
  for(const module of zone.modules){
    if(!plain(module)||!scopeOK(module.scope,M)||!sameZone(module.scope,zone.scope)||
       module.ruleProjection===null)continue;
    const graph=module.ruleProjection;
    if(!plain(graph)||graph.schema!=='pilotsuite.passive-rule-flow/1'||
       !sameScope(graph.scope,module.scope,M)||!arr(graph.rules))continue;
    try{
      const evidence=uniqueIndex(graph.evidence,'evidence_id','Beleg');
      uniqueIndex(graph.rules,'rule_id','Regel');
      const staged=[];
      for(const rule of graph.rules){
        if(!revision(rule.rule_revision)||!displayText(rule.label))fail('Ungültige Regelidentität.');
        const nodes=uniqueIndex(rule.nodes,'node_id','Regelknoten');
        uniqueIndex(rule.edges,'edge_id','Regelbeziehung');
        for(const edge of rule.edges){
          const from=nodes.get(edge.from_node_id),to=nodes.get(edge.to_node_id);
          if(!from||!to)fail('Fremde Regelbeziehung.');
          const status=edgeStatus(edge,rule,evidence);
          if(status===null)fail('Unbestimmte Regelbelege.');
          const a=positions.find(p=>p.member_id===from.member_id);
          const b=positions.find(p=>p.member_id===to.member_id);
          if(!a||!b||length(sub(a.position,b.position))<=1e-8)continue;
          staged.push(freeze({scope:module.scope,graph,rule,edge,from,to,a:a.position,b:b.position,status}));
        }
      }
      result.push(...staged);
    }catch{/* malformed optional graph has no spatial assertion */}
  }
  return freeze(result);
}

/** Closed shape assignment check and exact references, not a second domain
 * projection. Missing supplied scene geometry is not a design-slot mapping. */
export function prepareBrainScene3D(scene,geometryAsset=BRAIN_DESIGN_MESH,selectedScope=null){
  if(geometryAsset!==BRAIN_DESIGN_MESH)fail('Kein freigegebener Designkatalog.');
  if(!plain(scene)||scene.schema!=='pilotsuite.passive-brain-scene/1'||!id(scene.snapshot_id))
    fail('Keine aktuelle Brain-Szenenprojektion.');
  const members=uniqueIndex(scene.members,'id','Mitglied');
  if(!arr(scene.zones))fail('Ungültige Zonenliste.');
  const zones=uniqueIndex(scene.zones.map(row=>({id:row?.scope?.zone_id,row})),'id','Zone');
  const mapped=new Map(),claimedShapes=new Map();
  // Count every retained known catalog identity before qualification. The
  // central Bridge can already mark raw conflicting declarations invalid/null.
  for(const {row:z} of zones.values()){
    const shape=plain(z?.geometry)?z.geometry.shape_id:null;
    if(slotById.has(shape))claimedShapes.set(shape,(claimedShapes.get(shape)??0)+1);
  }
  let selected=null;
  for(const {row:z} of zones.values()){
    if(!scopeOK(z.scope)||z.scope.snapshot_id!==scene.snapshot_id||
       !plain(z.zone)||!sameZone(z.zone,z.scope)||!arr(z.placements))
      fail('Fremder Szenenbezug.');
    if(selectedScope!==null&&sameScope(z.scope,selectedScope))selected=z.scope;
    // A missing, unsupported or conflicting geometry affects only that slot;
    // never select it, and never let it hide independently valid other slots.
    if(z.geometry_status!=='supplied'||!plain(z.geometry))continue;
    const slot=slotById.get(z.geometry.shape_id);
    if(!slot||claimedShapes.get(slot.shape_id)!==1||!sameGeometry(z.geometry,slot.geometry))continue;
    const positions=[],used=new Set(),local=uniqueIndex(z.zone.memberships,'id','lokales Mitglied');
    if(local.size!==z.placements.length)fail('Fehlender lokaler Mitgliedsbezug.');
    for(const p of z.placements){
      if(!plain(p)||!id(p.member_id)||!members.has(p.member_id)||used.has(p.member_id)||
         !plain(p.membership)||local.get(p.member_id)!==p.membership)fail('Fremde lokale Platzierung.');
      const canonical=members.get(p.member_id);
      if(canonical.snapshot_id!==scene.snapshot_id||!arr(canonical.memberships))fail('Fremder Mitgliedsbezug.');
      const refs=canonical.memberships.filter(m=>m.zone_id===z.scope.zone_id&&m.revision===z.scope.revision);
      if(refs.length!==1||!sameList(refs[0].basis,p.membership.basis))fail('Unbestimmte lokale Zuordnung.');
      used.add(p.member_id);
      if(p.position_status==='not_supplied'&&p.position===null)continue;
      if(p.position_status!=='supplied'||!arr(p.position)||p.position.length!==3)
        fail('Ungültige lokale Platzierung.');
      // Bridge preserves caller-owned raw vectors by identity. Capture only
      // the admitted visual numbers, then validate the same immutable points
      // used by draw, picking, zoom and situated edges. Keep original DTO ref.
      const position=freeze([p.position[0],p.position[1],p.position[2]]);
      if(!vec(position))fail('Ungültige lokale Platzierung.');
      if(inside(position,slot))positions.push(freeze({descriptor:p,member_id:p.member_id,position}));
    }
    mapped.set(slot.shape_id,freeze({zone:z,scope:z.scope,slot,
      positions:freeze(positions),edges:placedEdges(z,positions)}));
  }
  if(selectedScope!==null&&!selected)fail('Auswahl gehört nicht zum aktuellen Szenenbezug.');
  const slots=catalog.map(row=>freeze({shape_id:row.slot.shape_id,slot:row.slot,
    binding:mapped.get(row.slot.shape_id)??null}));
  return freeze({scene,slots:freeze(slots),mappedCount:mapped.size,selectedScope:selected});
}

// Camera is purely visual; all distances are normalized design units.
export function brainCameraFrame(pose,aspect){
  if(!vec(pose?.target)||!Number.isFinite(pose.radius)||pose.radius<=0||
     !Number.isFinite(aspect)||aspect<=0)fail('Ungültiger Kamerabezug.');
  const tanY=Math.tan(FOV/2),tanX=tanY*aspect;
  const distance=pose.radius/Math.sin(Math.atan(Math.min(tanY,tanX)))*1.12;
  const eye=add(pose.target,scale(DIRECTION,distance));
  const forward=scale(DIRECTION,-1),right=unit(cross(forward,UP)),up=cross(right,forward);
  const near=Math.max(.001,distance-2*fullPose.radius),far=distance+5*fullPose.radius;
  const f=1/tanY;
  const proj=[f/aspect,0,0,0,0,f,0,0,0,0,(far+near)/(near-far),-1,0,0,2*far*near/(near-far),0];
  const view=[right[0],up[0],-forward[0],0,right[1],up[1],-forward[1],0,
    right[2],up[2],-forward[2],0,-dot(right,eye),-dot(up,eye),dot(forward,eye),1];
  const matrix=new Float32Array(16);
  for(let col=0;col<4;col++)for(let row=0;row<4;row++)
    matrix[col*4+row]=[0,1,2,3].reduce((sum,k)=>sum+proj[k*4+row]*view[col*4+k],0);
  return {eye,forward,right,up,tanX,tanY,near,far,matrix};
}
function rayTriangle(origin,direction,tr){
  const a=V[tr[0]],e1=sub(V[tr[1]],a),e2=sub(V[tr[2]],a);
  const p=cross(direction,e2),det=dot(e1,p);
  if(det<=1e-10)return null; // nearest front-facing visible exterior
  const inv=1/det,t=sub(origin,a),u=dot(t,p)*inv;
  if(u<0||u>1)return null;
  const q=cross(t,e1),v=dot(direction,q)*inv;
  if(v<0||u+v>1)return null;
  const dist=dot(e2,q)*inv;
  return dist>0?dist:null;
}
/** Pick actual frontmost exterior, including unassigned faces as occluders.
 * Border ties between different slots remain neutral. */
export function pickBrainShape(frame,x,y){
  if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>1||Math.abs(y)>1)return null;
  const direction=unit(add(add(frame.forward,scale(frame.right,x*frame.tanX)),scale(frame.up,y*frame.tanY)));
  let nearest=Infinity,shape=null,ambiguous=false;
  for(const row of catalog)for(const tr of row.outer){
    const dist=rayTriangle(frame.eye,direction,tr);
    if(dist===null)continue;
    const depth=dist*dot(direction,frame.forward);
    if(depth<frame.near||depth>frame.far)continue;
    if(dist<nearest-1e-8){nearest=dist;shape=row.slot.shape_id;ambiguous=false;}
    else if(Math.abs(dist-nearest)<=1e-8&&shape!==row.slot.shape_id)ambiguous=true;
  }
  return ambiguous?null:shape;
}
function screenPoint(frame,p){
  const q=sub(p,frame.eye),depth=dot(q,frame.forward);
  if(depth<frame.near||depth>frame.far)return null;
  return {x:dot(q,frame.right)/(depth*frame.tanX),y:dot(q,frame.up)/(depth*frame.tanY),depth};
}
export function pickBrainMember(frame,positions,x,y,width,height){
  if(!(width>0&&height>0))return null;
  let best=null,depth=Infinity,tied=false;
  for(const p of positions){
    const s=screenPoint(frame,p.position);
    if(!s||Math.hypot((s.x-x)*width/2,(s.y-y)*height/2)>9)continue;
    if(s.depth<depth-1e-8){best=p;depth=s.depth;tied=false;}
    else if(Math.abs(s.depth-depth)<=1e-8)tied=true;
  }
  return tied?null:best;
}
function triangleData(triangles){
  const data=[];
  for(const tr of triangles){
    const [a,b,c]=tr.map(i=>V[i]),n=unit(cross(sub(b,a),sub(c,a)));
    for(const p of [a,b,c])data.push(...p,...n);
  }
  return new Float32Array(data);
}
function plainData(points){
  return new Float32Array(points.flatMap(p=>[...p,0,0,1]));
}
// Patterns are drawn as explicit line segments, not a time/run animation.
const PATH_STYLE={
  configured:{rgb:[.45,.50,.57],steps:12,duty:.48,text:'Konfiguriert; aktuelle Beziehung unbekannt'},
  historical_observed:{rgb:[.68,.74,.84],steps:8,duty:.65,text:'Historisch zugeordnet; aktuelle Beziehung unbekannt'},
  active_evidenced:{rgb:[.23,.86,.75],steps:18,duty:.22,text:'Aktuelle Beziehung belegt'}
};
function edgeLines(path){
  const style=PATH_STYLE[path.status],points=[];
  for(let i=0;i<style.steps;i++)
    points.push(lerp(path.a,path.b,i/style.steps),lerp(path.a,path.b,(i+style.duty)/style.steps));
  const d=unit(sub(path.b,path.a)),side=unit(cross(d,Math.abs(dot(d,UP))>.95?[1,0,0]:UP));
  const size=Math.min(.045,length(sub(path.b,path.a))*.16);
  const base=sub(path.b,scale(d,size));
  points.push(add(base,scale(side,size*.45)),path.b,sub(base,scale(side,size*.45)),path.b);
  return points;
}
const vertexShader='attribute vec3 a_position; attribute vec3 a_normal; uniform mat4 u_matrix; uniform float u_point; varying vec3 v_normal; void main(){gl_Position=u_matrix*vec4(a_position,1.0);gl_PointSize=u_point;v_normal=a_normal;}';
const fragmentShader='precision mediump float; varying vec3 v_normal; uniform vec4 u_color; uniform float u_light; void main(){float lit=0.66+0.34*max(0.0,dot(normalize(v_normal),normalize(vec3(0.45,0.8,0.95))));gl_FragColor=vec4(u_color.rgb*mix(1.0,lit,u_light),u_color.a);}';
function buildGPU(gl){
  let program=null,shaders=[],buffers=[];
  const release=()=>{
    for(const b of buffers)gl.deleteBuffer(b);
    for(const s of shaders)gl.deleteShader(s);
    if(program)gl.deleteProgram(program);
    buffers=[];shaders=[];program=null;
  };
  const shader=(type,source)=>{
    const s=gl.createShader(type);if(!s)fail('Shader nicht verfügbar.');
    shaders.push(s);gl.shaderSource(s,source);gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))fail('3D Shader nicht verfügbar.');
    return s;
  };
  const buffer=(data,usage=gl.STATIC_DRAW)=>{
    const b=gl.createBuffer();if(!b)fail('GPU-Puffer nicht verfügbar.');
    buffers.push(b);gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,data,usage);
    return {buffer:b,count:data.length/6};
  };
  try{
    program=gl.createProgram();if(!program)fail('GPU-Programm nicht verfügbar.');
    gl.attachShader(program,shader(gl.VERTEX_SHADER,vertexShader));
    gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fragmentShader));gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))fail('3D Programm nicht verfügbar.');
    gl.useProgram(program);
    const p=gl.getAttribLocation(program,'a_position'),n=gl.getAttribLocation(program,'a_normal');
    const matrix=gl.getUniformLocation(program,'u_matrix'),color=gl.getUniformLocation(program,'u_color'),
      light=gl.getUniformLocation(program,'u_light'),point=gl.getUniformLocation(program,'u_point');
    if(p<0||n<0||[matrix,color,light,point].some(x=>x===null))fail('GPU-Programm unvollständig.');
    gl.enableVertexAttribArray(p);gl.enableVertexAttribArray(n);
    const items=new Map(catalog.map(row=>[row.slot.shape_id,{
      outer:buffer(triangleData(row.outer)),all:buffer(triangleData(row.all)),
      outline:buffer(plainData(row.outline.flat()))
    }]));
    const dynamic=buffer(new Float32Array(0),gl.DYNAMIC_DRAW);
    const draw=(b,mode,rgb,alpha=1,lit=0,size=1)=>{
      if(!b.count)return;
      gl.bindBuffer(gl.ARRAY_BUFFER,b.buffer);
      gl.vertexAttribPointer(p,3,gl.FLOAT,false,24,0);gl.vertexAttribPointer(n,3,gl.FLOAT,false,24,12);
      gl.uniform4f(color,...rgb,alpha);gl.uniform1f(light,lit);gl.uniform1f(point,size);
      gl.drawArrays(mode,0,b.count);
    };
    return {items,release,frame(f){gl.useProgram(program);gl.uniformMatrix4fv(matrix,false,f.matrix);},draw,
      dynamic(points,mode,rgb,size=1){
        const data=plainData(points);gl.bindBuffer(gl.ARRAY_BUFFER,dynamic.buffer);
        gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);
        draw({buffer:dynamic.buffer,count:data.length/6},mode,rgb,1,0,size);
      }};
  }catch(error){release();throw error;}
}
function node(document,tag,cls,text){
  const el=document.createElement(tag);el.className=cls;
  if(text!==undefined)el.textContent=text;return el;
}
function prefReduced(win,explicit){
  if(explicit===true||typeof win?.matchMedia!=='function')return true;
  try{return win.matchMedia('(prefers-reduced-motion: reduce)').matches!==false;}
  catch{return true;}
}
const button=(document,text)=>{const b=node(document,'button','ps-brain-3d__button',text);
  b.setAttribute('type','button');b.setAttribute('style','min-height:44px;max-width:100%;overflow-wrap:anywhere;');return b;};

// Display labels only: qualify each already admitted identity once. Never
// use a label as a scope key or invoke the formatter during later rendering.
function qualifyZoneDisplayLabels(zoneIds,options){
  let formatter;
  try{formatter=Object.getOwnPropertyDescriptor(options,'formatZone')?.value;}
  catch{/* optional formatter is not usable */}
  const labels=new Map();
  for(const id of zoneIds){
    if(labels.has(id))continue;
    let label=id;
    if(typeof formatter==='function'){
      try{
        const candidate=formatter(id);
        if(typeof candidate==='string'&&candidate.trim().length>0)label=candidate;
      }catch{/* preserve the exact existing ID */}
    }
    labels.set(id,label);
  }
  return labels;
}

/** Detached single-slot renderer. Caller gates intent to the existing current
 * selection owner. Dispose releases resources only, never focus or DOM. */
export function renderBrainScene3D(document,scene,options={}){
  const {geometryAsset=BRAIN_DESIGN_MESH,selectedScope=null,onIntent=null,reducedMotion=false}=options;
  if(!document||typeof document.createElement!=='function')fail('Dokument fehlt.');
  const element=node(document,'section','ps-brain-3d');
  element.setAttribute('aria-label','Brain · räumliche Designansicht');
  const heading=node(document,'h2','ps-brain-3d__heading','Brain');
  const status=node(document,'p','ps-brain-3d__status');status.setAttribute('role','status');
  element.append(heading,status);
  let liveStatus='held',disposed=false,gpu=null,gl=null,observer=null,animation=null;
  const cleanups=[],memberCleanups=[],allButtons=new Set();
  const win=document.defaultView;
  const result=freeze({element,scene,get status(){return liveStatus;},dispose});
  function listen(el,name,fn,group=cleanups){el.addEventListener(name,fn);group.push(()=>el.removeEventListener(name,fn));}
  function stop(){
    if(animation!==null&&typeof win?.cancelAnimationFrame==='function')win.cancelAnimationFrame(animation);
    animation=null;
  }
  function dispose(){
    if(disposed)return;disposed=true;stop();observer?.disconnect();
    for(const cleanup of [...cleanups.splice(0),...memberCleanups.splice(0)])cleanup();
    gpu?.release();gpu=null;
  }
  function hold(message){
    liveStatus='held';status.textContent=message;
    stop();for(const b of allButtons)b.disabled=true;
  }
  let prepared;
  try{
    if(onIntent!==null&&typeof onIntent!=='function')fail('Ungültiger Auswahlhinweis.');
    if(typeof reducedMotion!=='boolean')fail('Ungültige Bewegungspräferenz.');
    prepared=prepareBrainScene3D(scene,geometryAsset,selectedScope);
  }catch{hold('Brain: bereitgestellte Designzuordnungen sind nicht eindeutig darstellbar.');return result;}
  if(prepared.mappedCount===0){
    hold('Brain: keine aktuellen Designzuordnungen eindeutig darstellbar.');return result;
  }
  const zoneIds=prepared.slots.filter(s=>s.binding!==null).map(s=>s.binding.scope.zone_id);
  if(prepared.selectedScope!==null)zoneIds.push(prepared.selectedScope.zone_id);
  const zoneLabels=qualifyZoneDisplayLabels(zoneIds,options);
  const formatZone=id=>zoneLabels.get(id)??id;
  const formatter=Object.getOwnPropertyDescriptor(options,'formatMember')?.value;
  const names=new Map();
  if(typeof formatter==='function'){
    for(const slot of prepared.slots)for(const p of slot.binding?.positions??[]){
      if(names.has(p.member_id))continue;
      try{
        const label=formatter(p.member_id);
        if(displayText(label))names.set(p.member_id,label);
      }catch{ /* retain identity */ }
    }
  }
  const memberName=id=>names.get(id)??id;
  const canvas=node(document,'canvas','ps-brain-3d__canvas');
  canvas.setAttribute('aria-hidden','true');
  canvas.setAttribute('style','display:block;width:100%;height:clamp(240px,55vw,540px);max-width:100%;');
  canvas.width=640;canvas.height=420;
  try{
    gl=canvas.getContext?.('webgl',{alpha:true,antialias:true,depth:true});
    if(!gl||gl.getContextAttributes?.()?.depth!==true)fail('Kein WebGL Tiefenpuffer.');
    gpu=buildGPU(gl);
  }catch{hold('Brain: tatsächliche 3D-Darstellung nicht verfügbar.');return result;}
  element.append(canvas);
  const limit=node(document,'p','ps-brain-3d__limit','Verzahnte Designvolumen, keine physische Lage. Nur ausdrücklich gelieferte Zonen- und Mitgliedsbezüge.');
  const controls=node(document,'div','ps-brain-3d__controls');
  controls.setAttribute('style','display:grid;min-width:0;gap:.5rem;');
  const back=button(document,'Zur Gesamtansicht');allButtons.add(back);controls.append(back);
  const zoneList=node(document,'div','ps-brain-3d__zones');
  zoneList.setAttribute('aria-label','Zonen räumlich inspizieren');
  zoneList.setAttribute('style','display:flex;flex-wrap:wrap;gap:.35rem;');
  const memberList=node(document,'div','ps-brain-3d__members');
  memberList.setAttribute('aria-label','Ausdrücklich platzierte Mitglieder');
  memberList.setAttribute('style','display:flex;flex-wrap:wrap;gap:.35rem;');
  const paths=node(document,'div','ps-brain-3d__paths');
  paths.setAttribute('aria-label','Räumlich darstellbare bestehende Regelbeziehungen');
  const legend=node(document,'p','ps-brain-3d__legend',
    'Grau gestrichelt: konfiguriert. Gedämpft gestrichelt: historisch. Türkis gepunktet: aktuelle Beziehung belegt. Unbekannt ist nicht inaktiv. Keine Gerätewirkung abgeleitet.');
  controls.append(zoneList,memberList,legend,paths);element.append(limit,controls);
  const bound=prepared.slots.filter(s=>s.binding!==null);
  const byID=new Map(bound.map(s=>[s.shape_id,s.binding]));
  const zoneButtons=new Map(),memberButtons=new Map();
  let focused=bound.find(s=>sameScope(s.binding.scope,prepared.selectedScope))?.binding??null;
  let focusedMember=null,pose=focused?poseOf(focused.slot.geometry.bounds,focused.slot.geometry.center):fullPose;
  let frame=brainCameraFrame(pose,640/420);
  liveStatus='rendered';
  const usable=()=>!disposed&&liveStatus==='rendered';
  function caption(){
    const current=prepared.selectedScope?'Aktuelle Auswahl: '+formatZone(prepared.selectedScope.zone_id)+'. ':
      'Keine aktuelle Zonenauswahl bereitgestellt. ';
    status.textContent=current+(focused?'Räumliche Inspektion: '+formatZone(focused.scope.zone_id)+
      (focusedMember?' · '+memberName(focusedMember.member_id):'')+'. ':'Gesamtansicht. ')+
      prepared.mappedCount+' von 13 Designvolumen zugeordnet. '+
      (13-prepared.mappedCount)+' nicht zugeordnet und nicht auswählbar.';
    back.textContent=focusedMember?'Zur Zonenansicht':'Zur Gesamtansicht';
    back.disabled=focused===null;
    for(const [shape,b] of zoneButtons)b.setAttribute('aria-pressed',String(focused?.slot.shape_id===shape));
    for(const [key,b] of memberButtons)b.setAttribute('aria-pressed',String(focusedMember?.member_id===key));
  }
  function signal(kind,binding,p=null){
    if(!usable()||onIntent===null)return;
    const intent=freeze({kind,scope:binding.scope,shape_id:binding.slot.shape_id,
      ...(p?{member_id:p.member_id}:{})});
    try{onIntent(intent);}catch{if(usable())status.textContent+=' Auswahlhinweis konnte nicht übergeben werden.';}
  }
  function resized(){
    const rect=canvas.getBoundingClientRect?.();
    const dpr=Math.max(1,Math.min(3,Number(win?.devicePixelRatio)||1));
    if(rect?.width>0&&rect?.height>0){
      const w=Math.min(4096,Math.max(1,Math.round(rect.width*dpr)));
      const h=Math.min(4096,Math.max(1,Math.round(rect.height*dpr)));
      if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
    }
  }
  function draw(){
    if(!usable())return;
    try{
      resized();frame=brainCameraFrame(pose,canvas.width/canvas.height);
      gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(0,0,0,0);
      gl.clearDepth(1);gl.depthMask(true);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gpu.frame(frame);
      gl.enable(gl.CULL_FACE);gl.cullFace(gl.BACK);
      if(!focused){
        for(const s of prepared.slots){
          const row=byShape.get(s.shape_id),b=gpu.items.get(s.shape_id);
          gpu.draw(b.outer,gl.TRIANGLES,s.binding?row.color:NEUTRAL,1,1);
        }
      }else{
        const shape=focused.slot.shape_id,b=gpu.items.get(shape),row=byShape.get(shape);
        // Inspect the actual closed cell with translucent faces; the position
        // markers remain depth-tested and no placement is fabricated.
        gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);gl.cullFace(gl.FRONT);gpu.draw(b.all,gl.TRIANGLES,row.color,.24,1);
        gl.cullFace(gl.BACK);gpu.draw(b.all,gl.TRIANGLES,row.color,.24,1);
        gl.depthMask(true);gl.disable(gl.BLEND);gl.disable(gl.CULL_FACE);
        gpu.draw(b.outline,gl.LINES,row.color,1,0);
        for(const path of focused.edges)gpu.dynamic(edgeLines(path),gl.LINES,PATH_STYLE[path.status].rgb);
        const ordinary=focused.positions.filter(p=>p!==focusedMember).map(p=>p.position);
        const dpr=Math.max(1,Math.min(3,Number(win?.devicePixelRatio)||1));
        if(ordinary.length)gpu.dynamic(ordinary,gl.POINTS,[.93,.95,.98],10*dpr);
        if(focusedMember)gpu.dynamic([focusedMember.position],gl.POINTS,[1,.72,.24],16*dpr);
      }
      if(gl.getError()!==gl.NO_ERROR)fail('3D Zeichenfehler.');
    }catch{hold('Brain: tatsächliche 3D-Darstellung nicht verfügbar.');}
  }
  function animate(target){
    stop();
    if(prefReduced(win,reducedMotion)||typeof win?.requestAnimationFrame!=='function'||
       typeof win?.cancelAnimationFrame!=='function'){
      pose=target;draw();return;
    }
    const start=pose;let began=null;
    const tick=now=>{
      if(!usable())return;animation=null;
      if(began===null)began=now;
      const t=Math.max(0,Math.min(1,(now-began)/320)),ease=t*t*(3-2*t);
      pose={target:lerp(start.target,target.target,ease),
        radius:start.radius+(target.radius-start.radius)*ease};
      draw();if(t<1&&usable())animation=win.requestAnimationFrame(tick);
    };
    animation=win.requestAnimationFrame(tick);
  }
  function refreshDetails(){
    for(const cleanup of memberCleanups.splice(0))cleanup();
    for(const b of memberButtons.values())allButtons.delete(b);
    memberList.textContent='';paths.textContent='';memberButtons.clear();
    if(!focused){caption();return;}
    memberList.append(node(document,'p','ps-brain-3d__placed-count',
      focused.positions.length+' ausdrückliche Positionen; nicht platzierte Mitglieder bleiben ohne Marker.'));
    for(const p of focused.positions){
      const b=button(document,memberName(p.member_id));allButtons.add(b);memberButtons.set(p.member_id,b);
      b.setAttribute('data-brain-member',p.member_id);
      memberList.append(b);listen(b,'click',()=>inspectMember(p),memberCleanups);
    }
    for(const path of focused.edges){
      const text=path.rule.label+' · '+path.from.label+' → '+path.to.label+': '+PATH_STYLE[path.status].text;
      const item=node(document,'p','ps-brain-3d__edge-caption',text);
      item.setAttribute('data-rule-id',path.rule.rule_id);item.setAttribute('data-edge-id',path.edge.edge_id);
      item.setAttribute('data-evidence-state',path.status);paths.append(item);
    }
    caption();
  }
  function inspectZone(binding){
    if(!usable()||byID.get(binding.slot.shape_id)!==binding)return;
    focused=binding;focusedMember=null;refreshDetails();
    animate(poseOf(binding.slot.geometry.bounds,binding.slot.geometry.center));
    signal('zone',binding);
  }
  function inspectMember(p){
    if(!usable()||!focused||!focused.positions.includes(p))return;
    focusedMember=p;caption();
    animate({target:[...p.position],radius:Math.max(.05,poseOf(focused.slot.geometry.bounds,focused.slot.geometry.center).radius*.28)});
    signal('member',focused,p);
  }
  for(const s of bound){
    const b=button(document,formatZone(s.binding.scope.zone_id));allButtons.add(b);zoneButtons.set(s.shape_id,b);
    b.setAttribute('data-shape-id',s.shape_id);zoneList.append(b);
    listen(b,'click',()=>inspectZone(s.binding));
  }
  listen(back,'click',()=>{
    if(!usable()||!focused)return;
    const old=focused,member=focusedMember;
    if(member){
      focusedMember=null;caption();animate(poseOf(old.slot.geometry.bounds,old.slot.geometry.center));
      memberButtons.get(member.member_id)?.focus?.({preventScroll:true});
    }else{
      focused=null;refreshDetails();animate(fullPose);
      zoneButtons.get(old.slot.shape_id)?.focus?.({preventScroll:true});
    }
  });
  listen(canvas,'click',event=>{
    if(!usable())return;
    const rect=canvas.getBoundingClientRect?.();
    if(!rect||!(rect.width>0&&rect.height>0)||!Number.isFinite(event.clientX)||!Number.isFinite(event.clientY))return;
    const x=(event.clientX-rect.left)*2/rect.width-1,y=1-(event.clientY-rect.top)*2/rect.height;
    if(Math.abs(x)>1||Math.abs(y)>1)return;
    if(focused){
      const pick=pickBrainMember(frame,focused.positions,x,y,rect.width,rect.height);
      if(pick)inspectMember(pick);
    }else{
      const shape=pickBrainShape(frame,x,y),binding=byID.get(shape);
      if(binding)inspectZone(binding);
    }
  });
  listen(canvas,'webglcontextlost',()=>hold('Brain: 3D-Kontext verloren. Keine aktuelle räumliche Darstellung.'));
  refreshDetails();draw();
  if(usable()&&typeof win?.ResizeObserver==='function'){
    observer=new win.ResizeObserver(()=>draw());observer.observe(canvas);
  }
  return result;
}
