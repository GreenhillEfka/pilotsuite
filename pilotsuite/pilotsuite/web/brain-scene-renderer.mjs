/**
 * Native WebGL presentation of the one explicitly supplied Brain scene.
 * Semantic design coordinates only. Nothing here acquires data, assigns HA
 * membership, changes the existing selection, runs rules or opens a route.
 */
import {forView,corticalHit,volumeMarkers} from './brain-atlas.mjs';
import {orbitTools,interpolateSide} from './brain-orbit.mjs';
import {BRAIN_DESIGN_MESH} from './brain-semantic-mesh.mjs';
import {roomPresenceNotice} from './ha-room-pilot.mjs';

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
// These keys mirror the persisted layout. Derived slots share only the
// coordinate frame used for placement. The atlas supplies disjoint triangles.
const baseKeys=[...slotById.keys()].sort();
export const brainShapeKeys=freeze(Array.from({length:1024},(_,i)=>
  baseKeys[i%baseKeys.length]+(i<baseKeys.length?'':'~'+Math.floor(i/baseKeys.length))));
const knownKeys=new Set(brainShapeKeys);
export function brainVolumeSlot(key){
  if(!knownKeys.has(key))return null;
  const slot=slotById.get(key.split('~')[0]);
  return slot.shape_id===key?slot:freeze({...slot,shape_id:key,
    geometry:freeze({...slot.geometry,shape_id:key})});
}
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
const catalog=BRAIN_DESIGN_MESH.slots.map((slot,i)=>{
  const all=trianglesFor(slot,false);
  // Only immutable packaged geometry contributes these half spaces. Reuse
  // their original normalized outward normals for every local member.
  // No positions, scene, HA values or selection belong to this catalog.
  const planes=all.map(tr=>{
    const a=V[tr[0]],n=unit(cross(sub(V[tr[1]],a),sub(V[tr[2]],a)));
    return {a,n};
  });
  return {slot,color:PALETTE[i],outer:trianglesFor(slot,true),all,planes,
    outline:polygonLines(slot,false)};
});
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
  return byShape.get(slot.shape_id.split('~')[0]).planes.every(({a,n})=>
    dot(n,sub(position,a))<=1e-8);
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
// Keep only known targetless HA steps in the caption. They have no geometry.
function textStep(node){
  if(node.member_id!==null||Object.hasOwn(node,'member_ids'))return null;
  if(node.kind==='trigger'&&/^(?:MQTT-Nachricht|HA-Ereignis)(?: · HA-Auslöser [1-9][0-9]{0,15})?$/.test(node.label))
    return node.label;
  if(node.kind==='condition'){
    if(node.label==='time')return 'Zeitfenster';
    if(node.label==='Auslöser prüfen · Zuordnung offen')return node.label;
    if(node.label.startsWith('Auslöser prüfen · Schritt ')){
      const choices=node.label.slice('Auslöser prüfen · Schritt '.length).split(' oder ');
      if(choices.length<=192&&choices.every(n=>/^[1-9][0-9]{0,2}$/.test(n)&&Number(n)<=192))
        return node.label;
    }
    if(/^HA-Ortszeit · (?:Ab (?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?: · Vor (?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?|Vor (?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)$/.test(node.label))return node.label;
    if(/^HA-Sonnenstand · (?:Sonne (?:über|unter) Horizont|Nach Sonnen(?:aufgang|untergang)(?: [−+](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)?(?: · Vor Sonnen(?:aufgang|untergang)(?: [−+](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)?)?|Vor Sonnen(?:aufgang|untergang)(?: [−+](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)?)$/.test(node.label))return node.label;
  }
  if(node.kind!=='action')return null;
  if(['Parallel','Wenn-Abfrage','Auswahl'].includes(node.label))return node.label;
  if(['SoundCloud · Steuerung vorgesehen · ein','SoundCloud · Steuerung vorgesehen · aus'].includes(node.label))return node.label;
  return node.label==='delay'?'Wartezeit':node.label==='wait_template'?'Warten auf Bedingung':null;
}
function rulePaths(zone,positions,local){
  const edges=[],captions=[];
  const placed=new Map(positions.map(p=>[p.member_id,p.position]));
  function unplacedCaption(node){
    const label=textStep(node);
    return label?freeze({...node,label}):null;
  }
  function endpoints(node){
    const group=Object.hasOwn(node,'member_ids');
    const ids=group?node.member_ids:[node.member_id];
    if(group&&(node.member_id!==null||!arr(ids)||ids.length<2||ids.length>1024||new Set(ids).size!==ids.length))
      fail('Ungültige Regelgruppe.');
    return ids.every(k=>id(k)&&(local.has(k)||k===zone.presence_anchor_id))?ids:null;
  }
  for(const module of arr(zone.modules)?zone.modules:[]){
    if(!plain(module)||!scopeOK(module.scope,M)||!sameZone(module.scope,zone.scope)||
       module.ruleProjection===null)continue;
    const graph=module.ruleProjection;
    if(!plain(graph)||graph.schema!=='pilotsuite.passive-rule-flow/1'||
       !sameScope(graph.scope,module.scope,M)||!arr(graph.rules))continue;
    try{
      const evidence=uniqueIndex(graph.evidence,'evidence_id','Beleg');
      uniqueIndex(graph.rules,'rule_id','Regel');
      const staged=[],labels=[];
      for(const rule of graph.rules){
        if(!revision(rule.rule_revision)||!displayText(rule.label))fail('Ungültige Regelidentität.');
        const nodes=uniqueIndex(rule.nodes,'node_id','Regelknoten');
        uniqueIndex(rule.edges,'edge_id','Regelbeziehung');
        for(const edge of rule.edges){
          const from=nodes.get(edge.from_node_id),to=nodes.get(edge.to_node_id);
          if(!from||!to)fail('Fremde Regelbeziehung.');
          const status=edgeStatus(edge,rule,evidence);
          if(status===null)fail('Unbestimmte Regelbelege.');
          const sources=endpoints(from),targets=endpoints(to);
          const path={scope:module.scope,graph,rule,edge,from,to,status};
          if(!sources||!targets){
            const start=sources?from:unplacedCaption(from),end=targets?to:unplacedCaption(to);
            if(start&&end)labels.push(freeze({...path,from:start,to:end,drawn:false}));
            continue;
          }
          // One caption per configured edge. Never invent a position for
          // zone presence or pair two independent groups of references.
          const count=Math.max(sources.length,targets.length);
          const pairs=[];
          if(sources.length===1||targets.length===1){
            for(let i=0;i<count;i++){
              const a=placed.get(sources[sources.length===1?0:i]);
              const b=placed.get(targets[targets.length===1?0:i]);
              if(a&&b&&length(sub(a,b))>1e-8)pairs.push(freeze({...path,a,b}));
            }
          }
          // A partial fan could make a single target look like the entire group.
          const drawn=pairs.length===count;
          if(drawn)staged.push(...pairs);
          labels.push(freeze({...path,drawn}));
        }
      }
      edges.push(...staged);
      captions.push(...labels);
    }catch{/* malformed optional graph has no spatial assertion */}
  }
  return {edges:freeze(edges),captions:freeze(captions)};
}

/** Closed shape assignment check and exact references, not a second domain
 * projection. Missing supplied scene geometry is not a design-slot mapping. */
export function prepareBrainScene3D(scene,geometryAsset=BRAIN_DESIGN_MESH,selectedScope=null,anatomical=false){
  if(geometryAsset!==BRAIN_DESIGN_MESH)fail('Kein freigegebener Designkatalog.');
  if(!plain(scene)||scene.schema!=='pilotsuite.passive-brain-scene/1'||!id(scene.snapshot_id))
    fail('Keine aktuelle Brain-Szenenprojektion.');
  const members=uniqueIndex(scene.members,'id','Mitglied');
  if(!arr(scene.zones))fail('Ungültige Zonenliste.');
  const zones=uniqueIndex(scene.zones.map(row=>({id:row?.scope?.zone_id,row})),'id','Zone');
  const mapped=new Map(),claimedShapes=new Map(),available=new Map(slotById);
  // Count every retained known catalog identity before qualification. The
  // central Bridge can already mark raw conflicting declarations invalid/null.
  for(const {row:z} of zones.values()){
    const shape=plain(z?.geometry)?z.geometry.shape_id:null;
    const current=anatomical?brainVolumeSlot(shape):slotById.get(shape);
    if(!current)continue;
    available.set(shape,current);
    claimedShapes.set(shape,(claimedShapes.get(shape)??0)+1);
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
    const slot=available.get(z.geometry.shape_id);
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
      positions:freeze(positions),...rulePaths(z,positions,local)}));
  }
  if(selectedScope!==null&&!selected)fail('Auswahl gehört nicht zum aktuellen Szenenbezug.');
  const slots=[...available.values()].map(slot=>freeze({shape_id:slot.shape_id,slot,
    binding:mapped.get(slot.shape_id)??null}));
  return freeze({scene,slots:freeze(slots),mappedCount:mapped.size,selectedScope:selected});
}

// Camera is purely visual; all distances are normalized design units.
export function brainCameraFrame(pose,aspect,orientation=DIRECTION,zoom=1,row=null){
  if(!vec(pose?.target)||!Number.isFinite(pose.radius)||pose.radius<=0||
     !Number.isFinite(aspect)||aspect<=0)fail('Ungültiger Kamerabezug.');
  let tanY=Math.tan(FOV/2),target=pose.target;
  let distance=pose.radius/Math.sin(Math.atan(tanY*Math.min(1,aspect)))*1.12/zoom;
  if(row){
    // Ease toward the actual device as zoom increases. Keep the entire
    // segment in front of the lens, even after turning to its far side.
    const radius=Math.max(...row.extent)*.54;
    target=lerp(row.center,target,Math.min(1,.35*(radius*zoom/pose.radius)**2));
    const front=dot(sub(row.center,target),orientation)+dot(row.extent,orientation.map(Math.abs))*.5;
    const outside=Math.max(distance,front+.3*radius);
    // Beyond the shell continue optically, using the same frustum for picks.
    tanY*=distance/outside;
    distance=outside;
  }
  const tanX=tanY*aspect;
  const eye=add(target,scale(orientation,distance));
  const forward=scale(orientation,-1),right=unit(cross(forward,UP)),up=cross(right,forward);
  const near=Math.max(.001,distance-2*fullPose.radius),far=distance+5*fullPose.radius;
  const f=1/tanY;
  const proj=[f/aspect,0,0,0,0,f,0,0,0,0,(far+near)/(near-far),-1,0,0,2*far*near/(near-far),0];
  const view=[right[0],up[0],-forward[0],0,right[1],up[1],-forward[1],0,
    right[2],up[2],-forward[2],0,-dot(right,eye),-dot(up,eye),dot(forward,eye),1];
  const matrix=new Float32Array(16);
  for(let col=0;col<4;col++)for(let row=0;row<4;row++)
    matrix[col*4+row]=[0,1,2,3].reduce((sum,k)=>sum+proj[k*4+row]*view[col*4+k],0);
  return {eye,forward,right,up,tanX,tanY,near,far,matrix,volume:!!row};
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
// A verified Blueprint input can own a visible spoke even when HA did
// not supply any steps. Retain the exact drawn reference, never an edge.
// Opening the card still goes through the zone's native rule resolver.
export function brainLineCollector(lines,binding){
  return (rule,a,b,edge=null,ref=null)=>{
    const program=rule?.program,graph=program?.graph;
    if(graph){
      if(!sameZone(graph.scope,binding.scope)||graph.rule_id!==rule.id||graph.rule_revision!==rule.revision)return;
    }else{
      if(graph!==null||program.hasGraph!==false||program.managed!==false||edge!==null||
         !ref||ref.snapshot_id!==binding.scope.snapshot_id||rule.row?.domain!=='automation'||
         !/^[a-f0-9]{64}$/.test(rule.revision)||program.startRevision!==rule.revision||
         !rule.refs.includes(ref)||!program.references.includes(ref))return;
      if(ref.domain!=='input_number'&&ref.domain!=='timer'&&
         !program.blueprintRoles?.some(entry=>entry.row===ref))return;
    }
    lines.push({binding,rule,a,b,edge});
  };
}
// Keep one owner per physical line, not one selectable item per dash,
// live overlay, or reference. Geometry is projected only when requested.
export function brainLineChoices(lines,frame,at=null){
  if(at&&(!(at.width>0&&at.height>0)||Math.abs(at.x)>1||Math.abs(at.y)>1))return [];
  const choices=new Map();
  for(const {binding,rule,a,b,edge=null} of lines){
    const scope=binding.scope;
    if(!rule?.revision||!rule.row||rule.row.snapshot_id!==scope.snapshot_id||
        rule.row.entity_id!==rule.id||rule.row.member_id!==rule.member||
        rule.program?.row!==rule.row||rule.program.startRevision!==rule.revision)continue;
    const u=screenPoint(frame,a),v=screenPoint(frame,b);
    if(!u||!v||Math.min(u.x,v.x)>1||Math.max(u.x,v.x)<-1||
       Math.min(u.y,v.y)>1||Math.max(u.y,v.y)<-1)continue;
    if(at){
      const x=(at.x-u.x)*at.width/2,y=(at.y-u.y)*at.height/2;
      const dx=(v.x-u.x)*at.width/2,dy=(v.y-u.y)*at.height/2;
      const d=dx*dx+dy*dy;
      if(!(d>1e-6))continue;
      const t=Math.max(0,Math.min(1,(x*dx+y*dy)/d));
      if(!(Math.hypot(x-t*dx,y-t*dy)<=(at.touch?7:4)))continue;
    }
    const key=JSON.stringify([scope.zone_id,rule.id,rule.revision]);
    const old=choices.get(key);
    if(!old)choices.set(key,{scope,rule,edge:at?edge:null});
    else if(old.edge!==edge)old.edge=null;
  }
  return [...choices.values()];
}

// Qualify collisions on the labels actually exposed to keyboard users.
export function brainRuleTitles(binding,rules,memberName){
  const titles=new Map();
  for(const r of rules)if(r.id&&r.member)titles.set(r.id,memberName(r.member)??r.id);
  for(const {rule} of binding.captions)titles.set(rule.rule_id,rule.label);
  const counts=new Map(),normal=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim().toLocaleLowerCase('de');
  for(const title of titles.values())counts.set(normal(title),(counts.get(normal(title))??0)+1);
  for(const [id,title] of titles)if(counts.get(normal(title))>1)titles.set(id,title+' · '+id);
  return titles;
}

// WebGL line width is often fixed at one physical pixel. Widen only the
// current live references, in clip space, keeping the exact dash endpoints.
export function brainStroke(frame,vertices,width,height,pixels){
  const triangles=[];
  if(!(width>0&&height>0&&pixels>0))return triangles;
  for(let i=0;i+1<vertices.length;i+=2){
    const a=screenPoint(frame,vertices[i]),b=screenPoint(frame,vertices[i+1]);
    if(!a||!b)continue;
    const x=(b.x-a.x)*width,y=(b.y-a.y)*height,size=Math.hypot(x,y);
    if(!(size>1e-6))continue;
    const dx=-y/size*pixels/width,dy=x/size*pixels/height;
    const p=[a.x+dx,a.y+dy,0],q=[a.x-dx,a.y-dy,0];
    const r=[b.x+dx,b.y+dy,0],s=[b.x-dx,b.y-dy,0];
    triangles.push(p,q,r,r,q,s);
  }
  return triangles;
}
// The original mesh without an icon overlay still paints its raw anchors.
function pickBrainAnchor(frame,positions,x,y,width,height,large){
  if(!(width>0&&height>0))return null;
  let best=null,depth=Infinity,tied=false;
  for(const p of positions){
    const s=screenPoint(frame,p.position);
    if(!s||Math.hypot((s.x-x)*width/2,(s.y-y)*height/2)>(large?.has(p.member_id)?13:9))continue;
    if(s.depth<depth-1e-8){best=p;depth=s.depth;tied=false;}
    else if(Math.abs(s.depth-depth)<=1e-8)tied=true;
  }
  return tied?null:best;
}
const hitRadius=large=>large?13:9;
export function pickProjectedPoint(icons,positions,x,y,width,height,centres=[],onMiss=null){
  if(!(width>0&&height>0&&Math.abs(x)<=1&&Math.abs(y)<=1))return null;
  // A small screen can put a visible device centre inside the touch target
  // of a child. Compare both types in CSS pixels, independent of paint order.
  let hit=null,best=Infinity;
  const consider=(point,radius)=>{
    const d=Math.hypot((point.x-(1+x)/2)*width,(point.y-(1-y)/2)*height);
    if(!(d<=radius))return;
    if(d<best-1e-8){hit=point;best=d;}
    else if(Math.abs(d-best)<=1e-8)hit=null;
  };
  for(const m of icons)consider(m,Math.max(m.radius??0,hitRadius(m.large)));
  for(const c of centres)consider(c,8);
  // An exact tie between two markers is ambiguous, not an empty target.
  if(best===Infinity)onMiss?.();
  if(!hit||hit.group)return hit;
  return positions.find(p=>p.member_id===hit.id)??null;
}
export function pickBrainMember(frame,positions,x,y,width,height,large=null,deviceMarkers=null){
  return pickProjectedPoint(brainIconPositions(frame,positions,width,height,large,deviceMarkers),
    positions,x,y,width,height);
}
// A configured action endpoint is a visual priority, never a run indication.
export function brainKeyMembers(details,snapshot,targets){
  const large=new Set();
  for(const [member,row] of details)if(row.member_id===member&&row.snapshot_id===snapshot&&
    (row.domain==='light'||row.domain==='media_player'))large.add(member);
  for(const row of targets){
    const detail=details.get(row.member_id);
    if(detail&&detail.member_id===row.member_id&&detail.snapshot_id===snapshot&&
       row.snapshot_id===snapshot&&detail.entity_id===row.entity_id)large.add(row.member_id);
  }
  return large;
}
// One keyboard step (+), or the equivalent wheel/pinch movement. Apply
// semantic zoom to both surfaces without changing the HA membership set.
// Keep the first fine wheel or pinch deltas optical. Select the level
// only after the user has travelled into it, while its target is visible.
const focusZoom=1.06,detailZoom=1.2;
function zoneHighlights(details,snapshot,important,rules){
  const keys=new Set(important);
  const controls=new Set(['switch','fan','cover','climate','humidifier','vacuum','camera',
    'input_boolean','input_number','input_select','timer']);
  const sensors=new Set(['occupancy','presence','motion','illuminance','door','opening']);
  for(const [member,row] of details){
    if(row.member_id!==member||row.snapshot_id!==snapshot)continue;
    if(controls.has(row.domain)||sensors.has(row.device_class))keys.add(member);
  }
  for(const rule of rules)for(const ref of rule.refs){
    const row=details.get(ref.member_id);
    if(row&&row.member_id===ref.member_id&&row.snapshot_id===snapshot&&
       ref.snapshot_id===snapshot&&ref.entity_id===row.entity_id&&row.domain!=='automation')keys.add(row.member_id);
  }
  return keys;
}
// Preserve all endpoints in links even at compact scale. The picker,
// overlays and drawing use the exact same filtered marker set.
export function brainDeviceLayer(points,devices,device,visible,important=null,{expanded=false,highlights=null,selected=null,favorites=null}={}){
  const first=new Map(),markers=[],links=[],large=new Set(),deviceMarkers=new Set();
  const compact=!device&&!expanded,keep=new Set(),starred=new Set();
  for(const p of points){
    const group=devices.get(p.member_id);
    if((visible&&!visible.has(p.member_id))||(device&&group!==device))continue;
    const anchor=compact&&group?first.get(group):null;
    const key=anchor?.member_id??p.member_id;
    if(important?.has(p.member_id))large.add(key);
    if(favorites?.has(p.member_id)){starred.add(key);large.add(key);keep.add(key);}
    if(highlights?.has(p.member_id)||selected===p.member_id)keep.add(key);
    if(anchor){
      links.push({...p,position:anchor.position});
      continue;
    }
    if(group&&compact){
      const marker=p.deviceCenter?{...p,position:p.deviceCenter}:p;
      first.set(group,marker);deviceMarkers.add(p.member_id);
      markers.push(marker);links.push(marker);continue;
    }
    markers.push(p);links.push(p);
  }
  // A sensor-only zone must not become an unexplained empty volume.
  const shown=compact&&highlights&&keep.size?markers.filter(p=>keep.has(p.member_id)):markers;
  // A grouping line has no direction, execution status or simulated signal.
  // Only siblings still visible in this local layer can be connected.
  const siblings=[],families=new Map();
  if(!compact){
    const roots=new Map();
    for(const p of shown){
      const group=devices.get(p.member_id);
      if(!group)continue;
      if(!families.has(group))families.set(group,[]);
      families.get(group).push(p);
      if(!roots.has(group)||selected===p.member_id||
          (roots.get(group).member_id!==selected&&large.has(p.member_id)&&!large.has(roots.get(group).member_id)))
        roots.set(group,p);
    }
    for(const p of shown){
      const owner=roots.get(devices.get(p.member_id));
      if(owner?.deviceCenter&&owner.deviceCenter===p.deviceCenter){
        if(families.get(devices.get(p.member_id)).length>1)siblings.push(owner.deviceCenter,p.position);
      }else if(owner&&owner!==p)siblings.push(owner.position,p.position);
    }
  }
  return {markers:shown,links,large,deviceMarkers,siblings,families,starred};
}

// A device centre comes from the same inside-volume sample used for
// layout. The centre is a grouping cue, never an additional HA entity.
export function brainDeviceSpokes(layer,icons,frame,focus=null){
  const lines=[],centres=[],visible=new Set(icons.map(icon=>icon.id));
  for(const [group,family] of layer.families){
    // The layer already excludes filtered members. In a device close-up
    // clip its star at the viewport rather than dropping every spoke when
    // the hub goes off screen. Off-screen endpoints never become hits.
    const framed=group===focus&&family[0]?.deviceCenter;
    const peers=framed?family:family.filter(p=>visible.has(p.member_id));
    if(peers.length<2)continue;
    const centre=peers[0].deviceCenter;
    if(!centre||!peers.every(p=>p.deviceCenter===centre)){
      // The flat model has no validated device centre.
      const members=new Set(peers.map(row=>row.position));
      for(let i=0;i<layer.siblings.length;i+=2)
        if(members.has(layer.siblings[i])&&members.has(layer.siblings[i+1]))
          lines.push(layer.siblings[i],layer.siblings[i+1]);
      continue;
    }
    const screen=screenPoint(frame,centre);
    if(screen&&Math.abs(screen.x)<=1&&Math.abs(screen.y)<=1){
      centres.push({group,position:centre,x:(1+screen.x)/2,y:(1-screen.y)/2});
    }else if(!framed)continue;
    for(const point of peers)lines.push(centre,point.position);
  }
  return {lines,centres};
}
// Preserve the zone's identity when several automations start together.
export function regionTint(rgb,remaining){
  if(!(remaining>0))return rgb;
  const wave=(1-Math.cos(Math.min(remaining,1600)*Math.PI/400))*.5;
  const lift=wave*(remaining>800 ? .68:.54);
  return rgb.map(c=>c+(1-c)*lift);
}

export function brainRegionNames(frame,atlas,names,focused,zoom){
  if(focused||zoom>=focusZoom)return [];
  const labels=[];
  for(const {shape,center,color} of atlas){
    if(!shape||!names.has(shape))continue;
    const projected=screenPoint(frame,center);
    if(projected)labels.push({...projected,shape,color,name:names.get(shape)});
  }
  labels.sort((a,b)=>a.x-b.x);
  const mid=Math.ceil(labels.length/2);
  return [labels.slice(0,mid),labels.slice(mid)].flatMap((column,index)=>
    column.sort((a,b)=>b.y-a.y).map((row,i)=>({...row,side:index?'right':'left',
      top:100*(i+.5)/column.length})));
}

// Shrink crowded symbols in place. The point, link endpoint and hit target
// always share the very same 3D projection on both the GL and 2D canvases.
// Only compare neighbours that can touch, including across grid boundaries.
function volumeIcons(anchors,width,height,starred){
  const grid=new Map(),cell=36;
  const stride=Math.ceil(width/cell)+3;
  for(const a of anchors){
    a.x=a.anchorX;a.y=a.anchorY;
    a.starred=!!starred?.has(a.id);
    a.radius=a.starred?18:a.large?15:9;
    const key=Math.floor(a.x*width/cell)+stride*Math.floor(a.y*height/cell);
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const rows=grid.get(key+i+j*stride);
      if(!rows)continue;
      for(const b of rows){
        const dx=(b.x-a.x)*width,dy=(b.y-a.y)*height,d=dx*dx+dy*dy;
        if(d>cell*cell)continue;
        // Share scarce space by priority without moving a physical anchor.
        const priority=p=>p.starred?1.7:p.large?1.4:1;
        const usable=Math.sqrt(d),share=priority(a)/(priority(a)+priority(b));
        a.radius=Math.min(a.radius,Math.max(3,Math.floor(usable*share)));
        b.radius=Math.min(b.radius,Math.max(3,Math.floor(usable*(1-share))));
      }
    }
    if(!grid.has(key))grid.set(key,[]);
    grid.get(key).push(a);
  }
  return anchors;
}
// Flat compatibility projections have no physical region. Only these
// may continue to place a screen label away from the raw coordinates.
const maxOffset=60,collisionRange=maxOffset+2*hitRadius(true)+2;
const iconOffsets=[[0,1],[15,6],[30,12],[45,18],[maxOffset,24]].flatMap(([r,n])=>
  Array.from({length:n},(_,i)=>[r*Math.cos(2*Math.PI*i/n),r*Math.sin(2*Math.PI*i/n)]));
export function brainIconPositions(frame,points,width,height,large=null,deviceMarkers=null,starred=null){
  if(!(width>0&&height>0&&Number.isFinite(width)&&Number.isFinite(height)))return [];
  const fronts=new Map();
  for(const p of points){
    const s=screenPoint(frame,p.position);
    if(!s||!(Math.abs(s.x)<=1&&Math.abs(s.y)<=1))continue;
    // Keep actual occlusion and exact ties distinct from adjacent anchors.
    const key=Math.round(s.x*1e9)+':'+Math.round(s.y*1e9),old=fronts.get(key);
    if(old&&s.depth>=old.depth){
      if(s.depth<=old.depth+1e-8)old.tied=true;
      continue;
    }
    const front={id:p.member_id,anchorX:(1+s.x)/2,anchorY:(1-s.y)/2,
      depth:s.depth,large:!!large?.has(p.member_id)};
    if(old&&old.depth<=s.depth+1e-8)front.tied=true;
    fronts.set(key,front);
  }
  const priority=a=>(a.large?2:0)+(deviceMarkers?.has(a.id)?1:0);
  const anchors=[...fronts.values()].filter(a=>!a.tied);
  anchors.sort((a,b)=>priority(b)-priority(a)||a.depth-b.depth||(a.id<b.id?-1:a.id>b.id?1:0));
  if(frame.volume)return volumeIcons(anchors,width,height,starred);
  const result=[];
  for(const a of anchors){
    const r=hitRadius(a.large),ax=a.anchorX*width,ay=a.anchorY*height;
    if(width<2*r||height<2*r)continue;
    const nearby=result.filter(b=>Math.abs(b.x*width-ax)<=collisionRange&&Math.abs(b.y*height-ay)<=collisionRange);
    for(const [dx,dy] of iconOffsets){
      const x=Math.max(r,Math.min(width-r,ax+dx)),y=Math.max(r,Math.min(height-r,ay+dy));
      if((x-ax)**2+(y-ay)**2>maxOffset**2+1e-8)continue;
      if(nearby.some(b=>(b.x*width-x)**2+(b.y*height-y)**2<Math.max(24,r+hitRadius(b.large)+2)**2))continue;
      result.push({...a,x:x===ax?a.anchorX:x/width,y:y===ay?a.anchorY:y/height});
      break;
    }
  }
  return result;
}

const brainSymbols=new Map([
  ['light',['☀','Licht']],['switch',['⏻','Schalter']],['media_player',['♫','Medienplayer']],
  ['climate',['♨','Klima']],['fan',['✣','Ventilator']],['cover',['▤','Beschattung']],
  ['camera',['◉','Kamera']],['sensor',['∿','Sensor']],['binary_sensor',['◐','Binärsensor']],
  ['humidifier',['≋','Luftbefeuchter']],['vacuum',['◎','Saugroboter']],
  ['scene',['✦','Szene']],['script',['▶','Skript']],['automation',['↯','Automation']],
  ['timer',['◷','Timer']],['input_boolean',['◒','Schalterhelfer']],
  ['input_number',['#','Zahlenhelfer']],['number',['#','Zahl']],
  ['select',['☰','Auswahl']],['input_select',['☰','Auswahlhelfer']]
]);
export function brainMemberMark(member,name,detail,snapshot){
  const row=detail?.member_id===member&&detail.snapshot_id===snapshot?detail:null;
  const [icon,type]=brainSymbols.get(row?.domain)??['◇','Typ unbekannt'];
  const status=displayText(row?.status)||Number.isFinite(row?.status)?row.status:'unbekannt';
  const eid=id(row?.entity_id)?row.entity_id:member;
  const label=displayText(row?.label)?row.label:name;
  return {icon,text:label+' · '+type+' · '+eid+' · Status: '+status};
}
// The marker is a navigation target. Only the separate existing quick control
// can act. Use the local raw states, never infer power from brightness or prose.
// One set of 24-unit outlines for entity cards, WebGL labels and the
// projected segment. Native text remains available without SVG or Path2D.
const outlines=new Map(Object.entries({
  zones:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  brain:'M12 6a3 3 0 0 0-6 0 4 4 0 0 0-2 7 4 4 0 0 0 2 6 3 3 0 0 0 6-1V6a3 3 0 0 1 6 0 4 4 0 0 1 2 7 4 4 0 0 1-2 6 3 3 0 0 1-6-1M6 6l2 2m-4 5 4-1m12 1-4-1m2-6-2 2M12 14l-3 3m3-3 3 3',
  day:'M12 7a5 5 0 1 1-.1 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  home:'M3 11l9-8 9 8M5 10v11h5v-7h4v7h5V10',
  notice:'M4 17l2-4V9a6 6 0 1 1 12 0v4l2 4H4ZM10 20q2 3 4 0M12 2v1',
  dashboard:'M3 4h18v16H3zM3 10h18M10 10v10',
  learn:'M4 5Q8 4 12 7Q16 4 20 5v14q-4-1-8 2-4-3-8-2zM12 7v14',
  light:'M9 17C9 14 5 13 5 9a7 7 0 1 1 14 0c0 4-4 5-4 8ZM9 20h6M11 22h2M12 17v-6m-2-2 2 2 2-2',
  switch:'M12 2v9M7 5a9 9 0 1 0 10 0',
  input_boolean:'M8 6h8a6 6 0 1 1 0 12H8A6 6 0 0 1 8 6ZM15 10a2 2 0 1 0 0 4 2 2 0 1 0 0-4',
  media_player:'M9 17V6l11-3v12M9 9l11-3M9 17a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0M20 15a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0',
  climate:'M9 14V5a3 3 0 1 1 6 0v9a5 5 0 1 1-6 0ZM12 9v9M18 7h3M18 11h2',
  sensor:'M2 13h5l3-9 4 16 3-10 2 3h3',
  binary_sensor:'M9 9a4 4 0 0 0 0 6m6-6a4 4 0 0 1 0 6M6 5a9 9 0 0 0 0 14M18 5a9 9 0 0 1 0 14M12 12h.01',
  automation:'M3 3h6v6H3ZM15 15h6v6h-6ZM9 6h5q4 0 4 4v5M3 15h6v6H3ZM9 18h6',
  timer:'M12 6a8 8 0 1 0 0 16 8 8 0 1 0 0-16ZM9 2h6M12 2v4M12 14l3-4M18 8l2-2',
  input_number:'M3 8h4M11 8h10M3 16h10M17 16h4M7 5h4v6H7ZM13 13h4v6h-4Z',
  camera:'M3 7h5l2-3h4l2 3h5v13H3ZM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 1 0 0-7',
  cover:'M4 21V4h16v17M4 8h16M4 12h16M4 16h16M10 19h4',
  scene:'M11 2l3 7 7 3-7 3-3 7-3-7-6-3 6-3ZM19 2v4M17 4h4',
  script:'M6 3l14 9-14 9Z',
  fan:'M12 10C5 4 16-2 15 6l-2 5M14 13c9-2 8 10 2 5l-4-5M10 13c-2 9-12 2-5 0l5-2M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  device:'M5 3h14v18H5ZM9 17h6M10 7h4'
}));
export function deviceSymbol(el,kind,replace=false){
  const path=outlines.get(kind),doc=el.ownerDocument;
  if(!path||!doc?.createElementNS||!el.prepend)return false;
  const ns='http://www.w3.org/2000/svg';
  const svg=doc.createElementNS(ns,'svg'),line=doc.createElementNS(ns,'path');
  for(const [attr,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
    'stroke-linecap':'round','stroke-linejoin':'round','stroke-width':'2','aria-hidden':'true',
    'class':'ps-device-symbol',width:'20',height:'20'}))svg.setAttribute(attr,v);
  line.setAttribute('d',path);svg.append(line);
  if(replace)el.replaceChildren(svg);else el.prepend(svg);
  return true;
}
const paths2d=new Map();
function drawSymbol(ctx,kind,x,y,scale,win){
  if(!outlines.has(kind)||!win?.Path2D||!ctx.save||!ctx.translate||!ctx.scale)return false;
  if(!paths2d.has(kind))paths2d.set(kind,new win.Path2D(outlines.get(kind)));
  ctx.save();ctx.translate(x-12*scale,y-12*scale);ctx.scale(scale,scale);
  ctx.strokeStyle='#10293d';ctx.lineWidth=2.4;ctx.lineCap='round';ctx.lineJoin='round';
  ctx.stroke(paths2d.get(kind));ctx.restore();return true;
}
const toggleDomains=new Set(['light','switch','input_boolean','fan']);
const symbolOrder=['light','media_player','switch','fan','input_boolean','climate','cover','automation'];
export function brainPointInfo(member,group,details,snapshot,visible=null){
  const local=key=>{
    const row=details.get(key);
    return row&&row.member_id===key&&row.snapshot_id===snapshot&&(!visible||visible.has(key))?row:null;
  };
  const first=local(member);
  const rows=!first?[]:!group?[first]:group.members.flatMap(item=>{
    const row=local(item.member_id);
    return row&&row.device_id===group.device_id&&item.device_id===group.device_id&&
      item.snapshot_id===snapshot&&item.entity_id===row.entity_id?[row]:[];
  });
  const toggles=rows.filter(r=>toggleDomains.has(r.domain));
  // A switch on the same device cannot supply the lamp's state. Use a
  // stable device glyph for unlike channels, even as their readings change.
  const diverse=toggles.some(r=>r.domain!==toggles[0].domain);
  const domain=diverse?'device':symbolOrder.find(d=>rows.some(r=>r.domain===d))??rows[0]?.domain;
  const on=toggles.filter(r=>r.state==='on').length,off=toggles.filter(r=>r.state==='off').length;
  const open=toggles.length-on-off;
  const power=on&&off?'mixed':diverse&&open?'unknown':on?'on':open?'unknown':off?'off':null;
  const quick=rows.some(r=>displayText(r.quickTitle)||r.volume===true);
  const caption=[];
  if(diverse){
    if(power==='mixed')caption.push('Gemischt');
    for(const type of symbolOrder){
      const channels=toggles.filter(r=>r.domain===type);
      if(!channels.length)continue;
      const name=brainSymbols.get(type)[1];
      const active=channels.filter(r=>r.state==='on').length;
      const inactive=channels.filter(r=>r.state==='off').length;
      const missing=channels.length-active-inactive;
      if(channels.length===1)caption.push(name+(active?' ein':inactive?' aus':' offen'));
      else caption.push(name+' '+[active&&active+' ein',inactive&&inactive+' aus',
        missing&&missing+' offen'].filter(Boolean).join(', '));
    }
  }else if(power){
    if(toggles.length===1&&domain==='light'&&displayText(toggles[0].status))caption.push(toggles[0].status);
    else if(toggles.length===1)caption.push(on?'Ein':off?'Aus':'Zustand offen');
    else caption.push(...[on&&on+' ein',off&&off+' aus',open&&open+' offen'].filter(Boolean));
  }else if(!group&&(domain==='media_player'||domain==='input_number'||domain==='timer')&&displayText(first.status))caption.push(first.status);
  if(quick)caption.push(diverse||toggleDomains.has(domain)?'Schaltbar':'Bedienbar');
  return {domain,power,quick,caption:caption.join(' · ')};
}
function describePoint(el,info){
  el.dataset.power=info.power??'';
  el.dataset.operable=String(info.quick);
}
function withStatus(name,info){
  return info.caption?name+' · '+info.caption:name;
}

function labelPoint(button,name,info){
  describePoint(button,info);
  const text=withStatus(name,info);
  // A device SVG, when supported, precedes the native text node.
  if(button.lastChild?.nodeType===3)button.lastChild.nodeValue=text;
  else button.textContent=text;
}
function deviceLabel(group,count=group.members.length){
  return group.label+' · '+count+(count===1?' Entität':' Entitäten');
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
// The end of a reference may light up independently of the automation. An
// enabled automation, lux value or selected source is not evidence of activity.
const binarySignals=new Set([...toggleDomains,'binary_sensor']);
// Literal, revision-bound chain only. Its strokes show the configuration
// belonging to a current run. They cannot identify an executed step.
function simpleRoute(item){
  const p=item?.program,g=p?.graph,steps=p?.moduleSteps;
  if(!p||p.partial||item.partial||!item.revision||p.revision!==item.revision||
     g?.rule_revision!==item.revision||g.rule_id!==item.id||!Array.isArray(steps)||
     steps.length<2||g.nodes?.length!==steps.length||g.edges?.length!==steps.length-1||
     !g.edges.every((e,i)=>e.from_node_id===g.nodes[i]?.node_id&&e.to_node_id===g.nodes[i+1]?.node_id))return false;
  return steps.every((step,i)=>!step.arm&&
    (i===0?step.kind==='trigger':step.kind==='condition'||step.kind==='action'&&
      !['if','choose','parallel','repeat','stop','wait_for_trigger'].includes(step.operation)))&&
    steps.at(-1).kind==='action';
}
function scriptActive(row,snapshot){
  return row?.domain==='script'&&!!snapshot&&row.snapshot_id===snapshot&&row.state==='on';
}
function reportedOn(item,ref){
  const sample=item.samples?.get(ref);
  if(!sample||sample.id!==ref.entity_id||ref.snapshot_id!==item.row?.snapshot_id)return false;
  return ref.domain==='media_player'?sample.state==='playing':
    binarySignals.has(ref.domain)&&sample.state==='on';
}
// Both the WebGL overview and the embedded Canvas segment use these same
// CSS-pixel widths. Only the existing short fresh-start animation changes
// their weight. A continuing HA run stays bright without a perpetual clock.
// The same non-colour explanation for all graph depths and both surfaces.
const signalLegend='Gold: HA meldet Start. Blauer Punkt/Ring: Regel oder Skript läuft laut HA (auch Warteschlange) – kein Wirkungsbeleg. Hellblau gestrichelt: möglicher Regelpfad. Grün: Gerät aktiv, auch manuell. Kräftig blau, durchgezogene Linie: Zielwechsel und fortbestehender Zustand belegt. Manuelle Übernahme oder Ereignislücke entzieht die alte Wirkungszuordnung, nicht den Gerätezustand.';

export function brainSignalStrokes(n,remaining=0){
  const lift=remaining>0?1-Math.cos(Math.min(remaining,1200)*Math.PI/400):0;
  return [
    {points:n.originLinks,rgb:[1,.78,.34],width:2.1},
    {points:n.activeLinks,rgb:[1,.78,.34],width:2.4},
    {points:n.routeLinks??[],rgb:[.49,.79,1],width:1.6},
    {points:n.runLinks,rgb:[.31,.80,1],width:2.65},
    ...(lift?[{points:n.flashLinks,rgb:[1,.84,.30],width:2.6+.58*lift}]:[]),
    {points:n.stateLinks,rgb:[.42,.97,.74],width:1.75}
  ].filter(s=>s.points.length);
}
// Highlight the already present rule-to-member spokes, not an extra direct
// edge from one automation to another. Both original rule points and the
// exact shared HA member must be admitted in this region and zoom layer.
function handoverSpokes(links,pos){
  const programs=new Map(),junctions=new Set(),spokes=new Map(),points=new Set();
  for(const item of links){
    if(!item.program)continue;
    programs.set(item.program,programs.has(item.program)?null:item);
    for(const j of item.junctions??[])junctions.add(j);
  }
  for(const j of junctions){
    const writer=programs.get(j.writer),reader=programs.get(j.reader),member=j.member;
    if(!writer||!reader||writer===reader||!member?.member_id||
       !writer.revision||writer.revision!==j.writerRevision||reader.revision!==j.readerRevision||
       writer.program.revision!==writer.revision||reader.program.revision!==reader.revision||
       !writer.junctions?.includes(j)||!reader.junctions?.includes(j)||
       !writer.refs.includes(member)||!reader.refs.includes(member)||
       writer.row?.snapshot_id!==member.snapshot_id||reader.row?.snapshot_id!==member.snapshot_id)continue;
    const a=pos.get(writer.member),b=pos.get(reader.member),p=pos.get(member.member_id);
    if(!a||!b||!p||length(sub(a,p))<1e-8||length(sub(b,p))<1e-8)continue;
    for(const rule of [writer,reader]){
      if(!spokes.has(rule))spokes.set(rule,new Set());
      spokes.get(rule).add(member);
    }
    points.add(p);
  }
  return {spokes,points:[...points]};
}
// Undirected membership in a definition, including partial branches. Never
// turn two references in a rule into a causal edge between their devices.
export function brainRuleNetwork(links,points,recent,runs=new Map(),pulse=null,collect=null){
  const pos=new Map(points.map(p=>[p.descriptor.member_id,p.position]));
  const {spokes,points:junctionPoints}=handoverSpokes(links,pos);
  const result={ready:[],off:[],unknown:[],starts:[],lines:[],dim:[],targets:[],activeLinks:[],running:[],runLinks:[],
    originLinks:[],lit:[],scripts:[],routeLinks:[],stateLinks:[],flashLinks:[],handoverLinks:[],dimHandoverLinks:[],junctionPoints};
  const seen=new Set(),lit=new Set();
  for(const item of links){
    const a=pos.get(item.member);
    if(!a)continue;
    const start=recent.get(item.id),run=runs.get(item.id);
    const live=run&&item.revision&&run.revision===item.revision&&Number.isSafeInteger(run.current)&&run.current>0;
    if(live)result.running.push(a);
    const begun=start&&item.revision&&start.revision===item.revision;
    const chain=(live||begun)&&simpleRoute(item);
    const linear=begun&&start.linear===true&&(!item.program||chain&&item.program.recipe&&!item.program.recipe.music_script);
    const traceable=live&&run.current===1&&chain;
    const fresh=begun&&pulse&&pulse.id===item.id&&pulse.started===start.started;
    if(fresh)result.flashPoint=a;
    if(begun)result.starts.push(a);
    result[item.state==='on'?'ready':item.state==='off'?'off':'unknown'].push(a);
    // A strong spoke represents only a verified native source->rule->target
    // episode whose target still reports the confirmed state. Use existing
    // positioned native points; a hidden/anchor source never creates a point.
    const witnessed=new Set();
    for(const effect of item.activeEffects??[]){
      if(effect.program!==item.program||!item.refs.includes(effect.target)||
         !reportedOn(item,effect.target))continue;
      const b=pos.get(effect.target.member_id);
      if(!b||a===b||length(sub(a,b))<1e-8)continue;
      witnessed.add(b);
      const source=pos.get(effect.source_member_id);
      if(source&&source!==a&&length(sub(a,source))>=1e-8)witnessed.add(source);
    }
    for(const b of witnessed)result.runLinks.push(a,b);
    for(const ref of item.refs){
      const b=pos.get(ref.member_id);
      if(!b||a===b||length(sub(a,b))<1e-8)continue;
      collect?.(item,a,b,null,ref);
      if(!seen.has(b)){seen.add(b);result.targets.push(b);}
      const on=reportedOn(item,ref);
      if(ref.domain==='script'&&ref.snapshot_id===item.row?.snapshot_id){
        const state=item.samples?.get(ref);
        if(state?.id===ref.entity_id&&state.state==='on'&&!result.scripts.includes(b))result.scripts.push(b);
      }
      if(on&&!lit.has(b)){lit.add(b);result.lit.push(b);}
      // HA current can include queued runs and says nothing about a particular step.
      // Keep the blue halo on the rule. Only independent start or target evidence
      // changes a spoke. Reserve runLinks for explicitly attributed step evidence.
      const junction=spokes.get(item)?.has(ref);
      const configuredJunction=junction&&!linear;
      const line=linear?
        result.activeLinks:configuredJunction?item.state==='on'?result.handoverLinks:result.dimHandoverLinks:
          item.state==='on'?result.lines:result.dim;
      const origin=begun&&!linear&&Number.isSafeInteger(start.started)&&start.started>0;
      for(let j=0;j<9;j++){
        const x=lerp(a,b,j/9),y=lerp(a,b,(j+(configuredJunction ? .18 : .62))/9);
        line.push(x,y);
        if(traceable)result.routeLinks.push(x,lerp(a,b,(j+.53)/9));
        if(origin&&j<3)result.originLinks.push(x,y);
        if(fresh&&(linear||origin&&j<3))result.flashLinks.push(x,y);
      }
      // A short terminal cap is the reported endpoint state, not a
      // second rule or a claim that the automation switched the device.
      if(on)result.stateLinks.push(lerp(a,b,.8),b);
    }
  }
  return result;
}
export function simulationCaption(example,visible,overlap=false){
  if(!example)return '';
  const note=!visible?' · Modellpunkte ausgeblendet.':overlap?' · Gleiche Modellpunkte, Vorschau nur als Text.':'';
  return 'Simulation · '+example.message+note+' Keine Aktion ausgeführt.';
}
export function brainRegionTitle(selected,scope,format){
  if(selected)return 'Zone · '+format(selected.scope.zone_id);
  return scope?format(scope.zone_id)+' · nicht zugeordnet':'Region zuordnen';
}
export function brainPathTitle({rule,from,to,edge},labels,title=rule.label){
  const fold=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
  const label=n=>labels?.get(n.node_id)??textStep(n)??n.label;
  const name=point=>rule.nodes.some(n=>n.node_id!==point.node_id&&fold(label(n))===fold(label(point)))?
    label(point)+' ('+point.node_id+')':label(point);
  return title+' · '+name(from)+' → '+name(to)+(displayText(edge.label)?' · '+edge.label:'');
}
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
export function drawBrainRulePaths({focused,placed,programMember,color,gpu,gl,rehearsal,dpr,onPath}){
  const mapped=new Map(focused.positions.map(p=>[p.position,placed.get(p.member_id)]));
  const a=placed.get(rehearsal?.anchor),b=placed.get(rehearsal?.target);
  let overlap=false;
  // Only a line drawn in this frame can hide a preview. Both lookups use
  // the same placed points. Sharing a segment says nothing about a run.
  function draw(path,start,end){
    if(!start||!end||length(sub(start,end))<=1e-8)return;
    gpu.dynamic(edgeLines({...path,a:start,b:end}),gl.LINES,color(path));
    onPath?.(path,start,end);
    if(rehearsal?.reached&&((start===a&&end===b)||(start===b&&end===a)))overlap=true;
  }
  for(const path of focused.edges)draw(path,mapped.get(path.a),mapped.get(path.b));
  // The automation itself is the represented node, never a fabricated
  // position for the report-only zone presence anchor.
  for(const path of focused.captions){
    if(!path.drawn&&path.from.member_id===focused.zone.presence_anchor_id&&path.from.member_id&&
        path.to.member_id&&path.from.kind==='trigger'&&path.from.label){
      draw(path,placed.get(programMember(path.rule.rule_id)),placed.get(path.to.member_id));
    }
  }
  if(!rehearsal)return '';
  const show=!!(a&&b);
  if(show&&!overlap){
    const violet=[.79,.65,1];
    gpu.dynamic([a],gl.POINTS,violet,32*dpr);
    if(rehearsal.reached&&length(sub(a,b))>1e-8){
      gpu.dynamic(edgeLines({a,b,status:'configured'}),gl.LINES,violet);
      gpu.dynamic([b],gl.POINTS,violet,24*dpr);
    }
  }
  return simulationCaption(rehearsal,show,overlap);
}
const vertexShader='uniform mediump float u_light; attribute vec3 a_position; attribute vec3 a_normal; uniform mat4 u_matrix; uniform float u_point; varying vec3 v_normal; void main(){gl_Position=u_light<0.0?vec4(a_position,1.0):u_matrix*vec4(a_position,1.0);gl_PointSize=u_point;v_normal=a_normal;}';
const fragmentShader='precision mediump float; varying vec3 v_normal; uniform vec4 u_color; uniform float u_light; void main(){if(u_light>1.5){float r=distance(gl_PointCoord,vec2(.5));if(r>.5)discard;gl_FragColor=vec4(r<.34?vec3(.04,.11,.17):u_color.rgb,u_color.a);return;}vec3 n=normalize(v_normal);float lit=.45+.84*max(0.,dot(n,normalize(vec3(-.4,.75,.9))))+.32*max(0.,dot(n,normalize(vec3(.32,.45,-1.))));gl_FragColor=vec4(u_color.rgb*mix(1.,lit,clamp(u_light,0.,1.)),u_color.a);}';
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
    return {items,release,upload:buffer,frame(f){gl.useProgram(program);gl.uniformMatrix4fv(matrix,false,f.matrix);},draw,
      dynamic(points,mode,rgb,size=1,alpha=1){
        const data=plainData(points);gl.bindBuffer(gl.ARRAY_BUFFER,dynamic.buffer);
        gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);
        draw({buffer:dynamic.buffer,count:data.length/6},mode,rgb,alpha,mode===gl.POINTS?2:mode===gl.TRIANGLES?-1:0,size);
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

// A presentation-only link to the mounted anatomy. The caller retains
// snapshot ownership and provides only verified rule starts for this view.
const activities=new WeakMap();
// Geometry is independent of the current selection, filters and live state.
// Only admitted local members affect placement. Never expose a command here.
export function brainRegionMarkers(region,{scope,positions},inventory){
  const rows=new Map(),devices=new Map();
  if(sameZone(scope,inventory?.scope)){
    for(const row of inventory.rows??[])if(row.snapshot_id===scope.snapshot_id&&id(row.member_id))
      rows.set(row.member_id,row);
    for(const group of inventory.devices??[])for(const member of group.members){
      const row=rows.get(member.member_id);
      if(row&&member.snapshot_id===scope.snapshot_id&&row.entity_id===member.entity_id&&
          row.device_id===member.device_id&&row.device_id===group.device_id)
        devices.set(member.member_id,group.device_id);
    }
  }
  function pointTheme(p){
    const m=rows.get(p.member_id);
    if(!m)return null;
    const d=m.domain,c=m.device_class;
    if(d==='light'||c==='illuminance')return '1-light';
    if(d==='media_player'||d==='remote')return '2-media';
    if(d==='camera')return '3-camera';
    if(['climate','fan','humidifier'].includes(d)||['humidity','temperature'].includes(c))return '4-climate';
    if(['occupancy','presence','motion','door','opening'].includes(c))return '5-presence';
    if(['switch','cover','vacuum'].includes(d))return '6-control';
    if(['automation','script','scene'].includes(d))return '7-program';
    if(d==='timer'||d?.startsWith('input_'))return '8-helper';
    return null;
  }
  return volumeMarkers(region,positions,p=>devices.get(p.member_id),scope.zone_id,pointTheme);
}

export function connectBrainRules(element,show,members,metadata,subscribe,networks,memberAction,tools){
  return activities.get(element)?.connect(show,members,metadata,subscribe,networks,memberAction,tools);
}

// The owner supplies current readings for this mounted selection only.
export function refreshBrainReadings(panel,changes,labelsByRule){
  return activities.get(panel)?.refreshReadings(changes,labelsByRule)??false;
}
export function refreshBrainRoomCoverage(panel){
  return activities.get(panel)?.refreshRoomCoverage()??false;
}

// The caller owns this short-lived JSON value. No DOM nodes, actions, prior
// readings or geometry coordinates are carried to a replacement renderer.
export function releasedBrainZoom(element){return activities.get(element)?.releasedZoom?.()??null;}
export function captureBrainView(element){return activities.get(element)?.capture()??null;}
export function restoreBrainView(element,saved){return activities.get(element)?.restore(saved)??false;}

// Only the positions already present in this region can appear. Neither
// a free-text label nor a reference in another region introduces a point.
export function pointText(row,display,full=false){
  const fields=[],labels=row.brainLabels;
  if(display.names)fields.push(row.label||row.entity_id);
  if(display.values){
    const time=row.brainTime;
    fields.push(row.status||'Wert offen');
    if(full)fields.push(time?new Date(time).toLocaleString('de-DE'):'Zeit offen');
    else if(time)fields.push(new Date(time).toLocaleTimeString('de-DE'));
  }
  // Scope-qualified native reference membership is provided by the same
  // admitted local sensor rows as the climate panel. No graph edge or value.
  if(full&&['Teil der aktuellen Referenz','Nicht Teil der aktuellen Referenz (Quellenliste vollständig belegt)',
    'Zugehörigkeit zur aktuellen Referenz offen','Aktuelle Sammelreferenz'].includes(row.brainClimateMembership))
    fields.push(row.brainClimateMembership+' · Stand beim Einlesen');
  if(display.tags){
    if(full&&labels?.viaName)fields.push('Verbunden über '+labels.viaName);
    for(const [key,name] of [['entity','Entität'],['device','Gerät']]){
      if(key==='device'&&!row.device_id)continue;
      const tags=labels?.[key];
      const shown=tags?.length?tags.map(t=>t.name).join(', '):tags?'keine':'unbekannt';
      if(full||tags?.length)fields.push(name+' · '+shown);
    }
  }
  return fields.filter(Boolean).join(' · ');
}
export function brainPointFilter(positions,metadata,linked,kind,query,label='',unknown=null){
  const fold=v=>String(v).normalize('NFKC').toLocaleLowerCase('de-DE').trim();
  const q=fold(query),shown=new Set();
  for(const {member_id:id} of positions){
    const row=metadata.get(id);
    if(kind==='links'?!linked.has(id):kind!=='all'&&kind!==row?.domain)continue;
    if(q&&![row?.label,row?.entity_id,row?.device_label,...(row?.aliases??[])]
        .some(value=>typeof value==='string'&&fold(value).includes(q)))continue;
    const tags=row?.brainLabels;
    if(label==='indirect'){
      if(tags?.directZone==null)unknown?.add(id);
      if(tags?.directZone!==false)continue;
    }else if(label&&!['entity','device'].some(source=>tags?.[source]?.some(t=>'id:'+t.id===label))){
      if(!tags?.entity||(row?.device_id&&!tags.device))unknown?.add(id);
      continue;
    }
    shown.add(id);
  }
  return shown;
}

// Read-only scene adapter for the already validated room projection. The
// native member roster stays the sole point/route identity. A room is a
// display/navigation handle and has no point or service target of its own.
export function brainRoomChoices(projection,scope,rows,positions){
  if(projection?.schema!==1||!sameZone(projection.scope,scope)||!id(projection.scope?.label_id)||
     !(rows instanceof Map)||!arr(positions)||!arr(projection.rooms)||!arr(projection.other_areas)||
     projection.rooms.length+projection.other_areas.length>128||
     !projection.rooms.length&&!projection.other_areas.length)return null;
  const placed=new Set(positions.map(p=>p.member_id)),used=new Set(),areas=new Set(),choices=new Map();
  const addChoice=(key,title,members,room=null,role=null)=>{
    if(!arr(members)||!displayText(title)||members.some(k=>!id(k)||used.has(k)||
       rows.get(k)?.member_id!==k||rows.get(k)?.snapshot_id!==scope.snapshot_id)||
       new Set(members).size!==members.length)return false;
    for(const k of members)used.add(k);
    choices.set(key,{title,count:members.length,ids:new Set(members.filter(k=>placed.has(k))),room,role});
    return true;
  };
  for(const room of projection.rooms){
    const r=room?.scope,a=r?.area_id;
    if(!sameZone(r,scope)||r?.label_id!==projection.scope.label_id||!id(a)||areas.has(a)||
       !addChoice('area:'+a,room.name,room.member_ids,room))return null;
    areas.add(a);
  }
  const other=projection.other_areas;
  for(const area of other){
    const r=area?.scope,a=r?.area_id;
    if(area?.role!=='unconfirmed'||!sameZone(r,scope)||r?.label_id!==projection.scope.label_id||
       !id(a)||areas.has(a)||!addChoice('open-area:'+a,area.name+' · Raumrolle offen',area.member_ids,null,'unconfirmed'))return null;
    areas.add(a);
  }
  if(!addChoice('shared','Gemeinsam in der Zone',projection.shared_member_ids)||
     !addChoice('unassigned','Raumzuordnung offen',projection.unassigned_member_ids)||
     used.size!==rows.size||[...placed].some(k=>!used.has(k)))return null;
  return {projection,choices};
}
const roomNumber=n=>Number.isFinite(n)?new Intl.NumberFormat('de-DE',{maximumFractionDigits:1}).format(n):null;
export function brainRoomReading(view,key=''){
  if(!view)return '';
  const {projection,choices}=view,choice=choices.get(key);
  if(key&&!choice)return 'Raumfokus nicht mehr bestätigt';
  if(choice&&!choice.room)return choice.count+' Entitäten · '+(choice.role==='unconfirmed'?'Raumrolle nicht bestätigt':'keine einzelne Raumzuordnung');
  if(choice){
    const {presence,temperature,lux,humidity}=choice.room;
    const state=presence?.state==='on'?'Belegt':presence?.state==='off'?'Frei gemeldet':'Anwesenheit offen';
    const value=typeof temperature?.unit==='string'&&temperature.status==='reported'&&roomNumber(temperature.value)!==null?
      roomNumber(temperature.value)+' '+temperature.unit:'Temperatur offen';
    const light=lux?.status==='reported'&&lux.unit==='lx'&&roomNumber(lux.value)!==null?
      roomNumber(lux.value)+' lx':'Helligkeit offen';
    const coverage=temperature?.coverage;
    const humid=humidity?.status==='reported'&&humidity.unit==='%'&&roomNumber(humidity.value)!==null?
      roomNumber(humidity.value)+' % Feuchte':'Feuchte offen';
    return state+' · '+value+(coverage&&coverage.reported<coverage.total?' · '+coverage.reported+'/'+coverage.total+' Messstellen':'')+' · '+humid+' · '+light+
      (projection.metrics_current===false?' · Nicht neu verifizierte Messwerte':'');
  }
  const temp=projection.summary?.temperature,state=projection.summary?.presence?.state;
  const presence=state==='on'?'Zone belegt':state==='off'?'Zone frei gemeldet':'Zonenanwesenheit offen';
  if(projection.metrics_current===false)return presence+' (nativer Sammelzustand) · Raumwert-Abdeckung nicht mehr verifiziert'+
    ' · Letzte HA-Werte · Messzeiten können abweichen'+
    (roomPresenceNotice(projection)?' · '+roomPresenceNotice(projection):'');
  const n=roomNumber(temp?.value);
  const known=temp?.reported,all=temp?.total;
  const totalsValid=Number.isSafeInteger(known)&&Number.isSafeInteger(all)&&known>=0&&known<=all&&all===projection.rooms.length;
  const count=totalsValid?all?' · '+known+'/'+all:' · Keine bestätigten Räume':'';
  const reported=projection.rooms.filter(r=>r.temperature?.status==='reported'&&
    r.temperature.unit===temp?.unit&&Number.isFinite(r.temperature.value));
  const usable=totalsValid&&known>0&&reported.length===known&&['°C','°F'].includes(temp?.unit)&&n!==null;
  // Same full-coverage boundary as the room cards; do not calculate a
  // second mean, claim simultaneous measurements or infer freshness.
  const complete=usable&&temp.status==='reported'&&temp.coverage_open===false&&known===all;
  const partial=usable&&(temp.status==='partial'||temp.status==='reported'&&known===all&&temp.coverage_open!==false);
  const value=complete||partial?
    (complete&&all>1?'Ø ':partial?'Teilwert ':'')+n+' '+temp.unit:'Temperatur offen';
  const origins=partial?reported.map(r=>r.name+(typeof r.temperature.entity_id==='string'&&r.temperature.entity_id?
    ' ('+r.temperature.entity_id+')':'')):[];
  const missing=projection.rooms.filter(r=>!reported.includes(r)).map(r=>r.name);
  const scopeOpen=(projection.other_areas??[]).filter(r=>r.possible_room===true).map(r=>r.name);
  const partialSources=projection.rooms.filter(r=>r.temperature?.coverage&&r.temperature.coverage.reported<r.temperature.coverage.total)
    .map(r=>r.name+' '+r.temperature.coverage.reported+'/'+r.temperature.coverage.total+' Messstellen');
  return presence+' (nativer Sammelzustand) · '+value+count+
    (missing.length?' · Offen: '+missing.join(', '):'')+
    (partialSources.length?' · '+partialSources.join(', '):'')+
    (temp?.coverage_open?' · Raumabdeckung offen'+(scopeOpen.length?': '+scopeOpen.join(', '):''):'')+
    (origins.length?' · Belegt: '+origins.slice(0,8).join(', ')+(origins.length>8?' · '+(origins.length-8)+' weitere belegte Räume':''):'')+
    ' · Letzte HA-Werte · Messzeiten können abweichen'+
    (roomPresenceNotice(projection)?' · '+roomPresenceNotice(projection):'');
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
  // The return tween changes projected label order on every frame. Wait for
  // its final pose before exposing names or accepting new region hits.
  let returning=false;
  let undockZone,segment=null,liveStatus='held',disposed=false,gpu=null,gl=null,observer=null,animation=null;
  const cleanups=[],memberCleanups=[],allButtons=new Set();
  const win=document.defaultView;
  const result=freeze({element,scene,get status(){return liveStatus;},dispose});
  function listen(el,name,fn,group=cleanups){el.addEventListener(name,fn);group.push(()=>el.removeEventListener(name,fn));}
  function stop(){
    returning=false;
    if(animation!==null&&typeof win?.cancelAnimationFrame==='function')win.cancelAnimationFrame(animation);
    animation=null;
  }
  function dispose(){
    if(disposed)return;disposed=true;stop();observer?.disconnect();
    for(const cleanup of [...cleanups.splice(0),...memberCleanups.splice(0)])cleanup();
    gpu?.release();gpu=null;
  }
  function hold(message){
    if(segment)segment.host.hidden=true;
    undockZone?.();
    liveStatus='held';status.textContent=message;
    element.setAttribute('data-brain-held','true');
    stop();for(const b of allButtons)b.disabled=true;
  }
  const anatomy=document.documentElement?.dataset?.brainAtlas==='anatomy-v1';
  let prepared;
  try{
    if(onIntent!==null&&typeof onIntent!=='function')fail('Ungültiger Auswahlhinweis.');
    if(typeof reducedMotion!=='boolean')fail('Ungültige Bewegungspräferenz.');
    prepared=prepareBrainScene3D(scene,geometryAsset,selectedScope,anatomy);
  }catch{hold('Brain: bereitgestellte Designzuordnungen sind nicht eindeutig darstellbar.');return result;}
  if(prepared.mappedCount===0&&!anatomy){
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
  if(anatomy)canvas.setAttribute('data-card-origin','brain-point');
  canvas.setAttribute('aria-hidden','true');
  canvas.setAttribute('style','display:block;width:100%;height:clamp(240px,55vw,540px);max-width:100%;');
  canvas.width=640;canvas.height=420;
  function openGL(){
    try{
      gl=canvas.getContext?.('webgl',{alpha:true,antialias:true,depth:true});
      if(!gl||gl.getContextAttributes?.()?.depth!==true)fail('Kein WebGL Tiefenpuffer.');
      gpu=buildGPU(gl);
      return true;
    }catch{hold('Brain: tatsächliche 3D-Darstellung nicht verfügbar.');return false;}
  }
  if(!anatomy&&!openGL())return result;
  let surface=element,regionTitle,regionPresence,hover,readout,openCard,regionButton,primary,chosenAction,levelInput,levelMember,
    volumeControl,volumeMember;
  let marks,captionSlot,whole;
  if(anatomy){
    element.className+=' ps-anatomical';heading.textContent='Habitus Brain';
    surface=node(document,'div','ps-cortex');
    element.append(surface);
    readout=node(document,'p','ps-cortex__path');
    hover=node(document,'span','ps-cortex__hover');
    hover.hidden=true;
    const stage=node(document,'div','ps-brain-stage');
    marks=node(document,'div','ps-brain-marks');marks.setAttribute('aria-hidden','true');
    captionSlot=node(document,'div','ps-cortex__caption');
    const help=node(document,'span','ps-cortex__guide','Region zoomen, Regelpfad per Linie öffnen. Minus führt eine Ebene zurück.');
    captionSlot.append(hover,help);
    stage.append(canvas,marks);surface.append(readout,stage,captionSlot);
    const inspector=node(document,'div','ps-brain-inspector');
    regionTitle=node(document,'h3','ps-brain-inspector__title');
    regionButton=button(document,'Region erkunden');regionButton.dataset.brainHome='';
    openCard=button(document,'Zur Gerätekarte');openCard.hidden=true;openCard.dataset.cardOrigin='brain';
    regionPresence=node(document,'span','ps-brain-presence');
    regionPresence.hidden=true;
    inspector.append(regionTitle,regionPresence,regionButton,openCard);
    element.append(inspector);
  }else element.append(canvas);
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
  const legend=node(document,'p','ps-brain-3d__legend',
    'Grau gestrichelt: konfiguriert. Gedämpft gestrichelt: historisch. Türkis gepunktet: aktuelle Beziehung belegt. Unbekannt ist nicht inaktiv. Keine Gerätewirkung abgeleitet.');
  if(anatomy)controls.append(memberList,zoneList,legend,paths);
  else controls.append(zoneList,memberList,legend,paths);
  element.append(limit,controls);
  if(anatomy){
    limit.textContent='Jede zugeordnete Zone hat eine eigene Farbe. Helle Eigenfarbe zeigt gemeldete Präsenz. Die graue Grundform ist keine Zone. Positionen im Modell sind symbolisch.';
    const credit=node(document,'a','ps-model-credit','Gehirnmodell · Human Reference Atlas, CC BY 4.0');
    credit.href='./brain-anatomy-attribution-v1.txt';credit.target='_blank';credit.rel='noopener';
    limit.append(node(document,'br',''),credit);
    legend.textContent='Gestrichelt zeigt eine konfigurierte Verbindung. Nur belegte Aktivitäten sind türkis markiert. Gerätewirkungen werden separat geprüft.';
  }
  const bound=prepared.slots.filter(s=>s.binding!==null);
  const recent=new Map(),captions=new Map(),running=new Map();
  let stepOrigin=null;
  const hasRun=b=>linksFor(b).some(r=>admitted(b,r.member)&&r.revision&&running.get(r.id)?.revision===r.revision);
  function runCaption(id,p){
    const signal=recent.get(id),run=running.get(id);
    p.hidden=!signal&&!run;
    p.dataset.running=String(!!run);
    p.textContent=[signal&&'HA-Start um '+new Date(signal.started).toLocaleTimeString('de-DE'),
      run?.text,(signal||run)&&'Start oder Lauf allein belegt keine Wirkung'].filter(Boolean).join(' · ');
  }
  function markRule(b,r){
    const run=r.revision&&running.get(r.id)?.revision===r.revision?running.get(r.id):null;
    b.dataset.started=String(!!r.revision&&recent.get(r.id)?.revision===r.revision);
    b.dataset.running=String(!!run);
    const explanation=run?'Blauer Punkt/Ring: laufende Regel laut HA, noch kein Wirkungsbeleg.':
      b.dataset.started==='true'?'Gold: Start laut HA, noch kein Wirkungsbeleg.':'Regelstatus ist kein Nachweis der Ausführung.';
    b.setAttribute('aria-description',explanation);
    b.textContent=memberName(r.member)+' · '+(r.state==='on'?'Aktiviert':r.state==='off'?'Deaktiviert':'Status offen')+
      (run?' · '+run.text:'');
    deviceSymbol(b,'automation');
  }
  let rehearsal=null,exampleNote=null;
  let openRule=null,ruleMembers=new Map(),detailsById=new Map(),visibleIds=null;
  let network=new Map(),denseOverview=false;
  const linksFor=b=>network.get(b?.scope.zone_id)??[];
  const started=b=>!filtered()&&b?.captions.some(({rule})=>rule.rule_revision&&recent.get(rule.rule_id)?.revision===rule.rule_revision)||
    linksFor(b).some(r=>admitted(b,r.member)&&r.revision&&recent.get(r.id)?.revision===r.revision);
  const programMember=id=>ruleMembers.get(id);
  // Starts from the current revision light a region briefly. There is no
  // idle frame loop. Keep the existing static 20 s witness independently.
  // One high-water mark per admitted automation for this mounted snapshot.
  // Empty updates and camera changes cannot turn the same start into a new one.
  const pulses=new Map(),latestStart=new Map();
  const visiblePulse=b=>{
    const pulse=pulses.get(b);
    return pulse&&admitted(b,pulse.member)?pulse:null;
  };
  const pulseRemaining=binding=>Math.max(0,(visiblePulse(binding)?.end??0)-performance.now());
  const freshRemaining=18400;
  let pulseFrame=null,lastPaint=-Infinity,loadingSample=null;
  function cancelPulse(){
    if(pulseFrame!==null)win.cancelAnimationFrame(pulseFrame);
    pulseFrame=null;pulses.clear();
  }
  cleanups.push(cancelPulse);
  // The owner already checked the anchor and snapshot. Keep the paint state
  // by exact binding, independent of device activity and rule lifetimes.
  const presence=new Map();
  const presenceText=state=>state==='on'?'Belegt':state==='off'?'Frei gemeldet':'Präsenz offen';
  function labelPresence(label,binding){
    const state=filtered()?null:presence.get(binding);
    label.hidden=!state;
    if(!state){delete label.dataset.presence;label.textContent='';return;}
    label.dataset.presence=state;
    label.textContent=(binding===selection&&roomChoice?'Zone · ':'')+presenceText(state);
  }
  function syncPresence(){
    if(typeof zoneTools?.zonePresence!=='function')return false;
    let changed=false;
    for(const {shape_id,binding} of bound){
      const report=zoneTools.zonePresence(binding.scope);
      const state=report==='on'||report==='off'?report:'unknown';
      if(presence.get(binding)===state)continue;
      presence.set(binding,state);
      const control=zoneButtons.get(shape_id);
      if(control){
        if(!filtered())control.dataset.presence=state;
        control.setAttribute('aria-description',presenceText(state));
        control.title=formatZone(binding.scope.zone_id)+' · '+presenceText(state);
      }
      if(binding===(focused??selection))labelPresence(regionPresence,binding);
      if(binding===selection&&segment){
        if(!filtered())segment.host.dataset.presence=state;
        labelPresence(segment.presenceLabel,binding);
      }
      changed=true;
    }
    return changed;
  }
  function illuminate(binding,base){
    // Always start from the original hue. Withdrawing the report removes
    // the lift immediately, even during an independent run or start pulse.
    if(filtered()&&!matches(binding)?.size)return base.map(c=>.065+.18*c);
    const state=filtered()?null:presence.get(binding);
    if(state==='on')base=base.map(c=>c+(1-c)*.28);
    else if(state==='off')base=base.map(c=>c*.76);
    else if(state==='unknown')base=base.map(c=>c*.48+.11);
    // Cool steady lift for a current run, independent of the short start signal.
    const tone=hasRun(binding)?base.map((c,i)=>c+(1-c)*[.12,.36,.60][i]):base;
    const pulse=visiblePulse(binding);
    return pulse?regionTint(tone,pulse.end-performance.now()):tone;
  }
  function glow(ms){
    pulseFrame=null;
    if(!usable()||document.hidden){cancelPulse();return;}
    if(prefReduced(win,reducedMotion)){cancelPulse();draw();return;}
    const now=performance.now();
    for(const [binding,p] of pulses)if(p.end<=now)pulses.delete(binding);
    if(ms-lastPaint>=40||!pulses.size){lastPaint=ms;draw();}
    if(pulses.size)pulseFrame=win.requestAnimationFrame(glow);
  }
  function flash(live){
    const now=performance.now();
    if(!atlas)loadingSample=now;
    const fresh=new Set();
    for(const [id,row] of recent){
      if(!(row.started>(latestStart.get(id)??0)))continue;
      latestStart.set(id,row.started);
      // Snapshots, resumed tabs and older observations remain static.
      if(live&&row.remaining>freshRemaining)fresh.add(id);
    }
    if(!recent.size||document.hidden||element.dataset.surface==='none'||prefReduced(win,reducedMotion)||
       !win?.requestAnimationFrame||!win?.cancelAnimationFrame){cancelPulse();return;}
    // A pulse has no animation clock until the first drawable atlas frame.
    // A repeated delivery cannot extend the original freshness deadline.
    const end=atlas?now+1200:null;
    for(const [binding,p] of pulses){
      if(recent.get(p.id)?.started!==p.started||(p.end===null&&now>=p.freshUntil))pulses.delete(binding);
      else if(p.end===null)p.end=end;
    }
    if(fresh.size)for(const {binding} of bound){
      for(const rule of linksFor(binding)){
        const row=recent.get(rule.id);
        if(fresh.has(rule.id)&&admitted(binding,rule.member)&&row.revision===rule.revision){
          pulses.set(binding,{id:rule.id,member:rule.member,started:row.started,end,freshUntil:now+row.remaining-freshRemaining});
          break;
        }
      }
    }
    if(!pulses.size)cancelPulse();
    else if(atlas&&pulseFrame===null)pulseFrame=win.requestAnimationFrame(glow);
  }
  function showStarts(){
    for(const [id,p] of captions)runCaption(id,p);
    segment?.refreshRules();
    for(const s of bound){
      const lit=started(s.binding);
      const key=s.binding.slot.shape_id;
      const b=zoneButtons.get(key);
      if(b){b.dataset.started=String(lit);b.dataset.running=String(hasRun(s.binding));}
    }
    for(const r of linksFor(focused)){
      const b=memberButtons.get(r.member);
      if(b)markRule(b,r);
    }
    if(roomChoice)updateTools();
    draw();
  }
  if(anatomy){
    const connect=(show,members,metadata,subscribe,networks,memberAction,tools)=>{
      network=networks??new Map();
      // Count configured memberships once. A start or end must not change
      // the contrast of the surrounding network or drop any of its points.
      let density=0;
      for(const {binding} of bound)for(const rule of linksFor(binding))density+=1+rule.refs.length;
      denseOverview=density>=48;
      chosenAction=memberAction?member=>currentMember(member)?memberAction(member):null:null;
      zoneTools=tools;undockZone=tools?.undock;
      if(tools?.brainHealth&&!regionHealth){
        regionHealth=button(document,'');regionHealth.hidden=true;
        regionHealth.dataset.healthPoint='brain';regionHealth.className='ps-health-point';
        openCard.parentElement.append(regionHealth);allButtons.add(regionHealth);
        listen(regionHealth,'click',()=>{
          const id=focusedMember?.member_id;
          if(usable()&&!regionHealth.hidden&&id&&localAdmitted(focused,id))
            tools.brainHealth.focusMember(id,regionHealth);
        });
        const offHealth=tools.watchHealth?.(syncHealthMarks);
        if(typeof offHealth==='function')cleanups.push(offHealth);
      }
      if(tools?.original&&!originalButton){
        originalButton=button(document,'Original in HA');
        originalButton.dataset.brainOriginal='';originalButton.hidden=true;
        openCard.parentElement.append(originalButton);
        allButtons.add(originalButton);
        listen(originalButton,'click',()=>{
          if(usable()&&focusedMember&&focused===selection&&currentMember(focusedMember.member_id))
            zoneTools.original(focusedMember.member_id,originalButton);
        });
        const classic=button(document,'Zur Habituszone · '+formatZone(selection?.scope.zone_id));
        classic.hidden=!selection;classic.dataset.zoneDetail='';openCard.parentElement.append(classic);
        listen(classic,'click',()=>{if(usable()&&selection)zoneTools.classic();});
      }
      if(memberAction&&!primary){
        primary=button(document,'');
        primary.dataset.brainQuick='';primary.hidden=true;
        listen(primary,'wheel',e=>{if(primary.dataset.pointCommand!==undefined)orbit?.wheel(e);});
        // Keep one focusable command in the canvas context even when the
        // projected symbols leave no space for an overlay.
        if(surface.insertBefore)surface.insertBefore(primary,captionSlot);else surface.append(primary);
        allButtons.add(primary);
        listen(primary,'click',()=>{
          if(!usable()||!focusedMember||focused!==selection||primary.hidden)return;
          const member=focusedMember.member_id,action=chosenAction?.(member);
          if(action&&primary.textContent===action.title+' · '+memberName(member))action.invoke(primary);
        });
      }
      if(tools?.more&&!moreButton){
        moreButton=button(document,'Weitere HA-Aktionen');
        moreButton.hidden=true;
        openCard.parentElement.append(moreButton);allButtons.add(moreButton);
        listen(moreButton,'click',()=>{
          if(usable()&&focusedMember&&focused===selection&&!moreButton.hidden&&currentMember(focusedMember.member_id))
            zoneTools.more?.(focusedMember.member_id)?.(moreButton);
        });
      }
      if(usable())caption();
      subscribe?.(next=>{
        if(!usable())return;
        rehearsal=null;
        if(next&&focused&&focused===selection&&captions.has(next.rule)&&
           next.anchor===programMember(next.rule)&&memberButtons.has(next.target)&&
           focused.captions.some(p=>p.rule.rule_id===next.rule&&p.rule.rule_revision===next.revision)){
          rehearsal=next;
        }
        draw();
      });
      detailsById=new Map(metadata);
      for(const group of tools?.devices??[])for(const row of group.members){
        const member=detailsById.get(row.member_id);
        if(currentMember(row.member_id)&&row.device_id===group.device_id&&row.snapshot_id===selection?.scope.snapshot_id&&
           row.entity_id===member?.entity_id&&row.device_id===member.device_id)
          deviceByMember.set(row.member_id,group);
      }
      // Resolve only exact action steps in the currently selected rule revision.
      const targets=[];
      if(tools?.targets)for(const path of selection?.captions??[]){
        if(path.to.kind==='action')targets.push(...tools.targets(path.rule.rule_id,path.rule.rule_revision,path.to.node_id));
      }
      important=brainKeyMembers(detailsById,selection?.scope.snapshot_id,targets);
      highlights=zoneHighlights(detailsById,selection?.scope.snapshot_id,important,linksFor(selection));
      if(tools?.watchPins){
        let init=true;
        const disposePins=tools.watchPins(ids=>{
          if(!usable())return;
          favorites=new Set([...ids].filter(currentMember));
          if(!init)draw();
        });
        init=false;
        if(typeof disposePins==='function')cleanups.push(disposePins);
      }
      local.clear();
      mainPicker??=ruleLinePicker(surface,canvas);
      mountFilters(tools);
      // A retained review changes its label only. Keep the very same button
      // for keyboard focus and the return path in both views.
      const offHints=tools?.watchRuleHints?.(()=>{
        if(usable())for(const p of panels)for(const update of p.reviewUpdates??[])update();
      });
      if(typeof offHints==='function')cleanups.push(offHints);
      bindSegment(tools);
      syncPresence();
      openRule=show;
      ruleMembers=members;
      // The selected card receives local changes only. Check references from
      // every region on the same HA callback, without a second subscription.
      const activeRefs=new Set();
      return (rows,counts=new Map(),pulse=false,effectsChanged=false)=>{
        if(!usable())return;
        const hadActivity=recent.size||running.size;
        let changed=syncPresence()||effectsChanged;
        if(syncMatches())changed=true;
        recent.clear();running.clear();
        for(const entry of bound)for(const p of entry.binding.captions){
          const id=p.rule.rule_id,row=rows.get(id);
          if(row?.revision===p.rule.rule_revision)recent.set(id,row);
        }
        for(const entry of bound)for(const r of linksFor(entry.binding)){
          for(const ref of r.refs){
            const on=ref.domain==='script'?r.samples?.get(ref)?.state==='on':reportedOn(r,ref);
            if(on===activeRefs.has(ref))continue;
            if(on)activeRefs.add(ref);else activeRefs.delete(ref);
            changed=true;
          }
          const signal=rows.get(r.id),run=counts.get(r.id);
          if(signal&&r.revision&&signal.revision===r.revision)recent.set(r.id,signal);
          if(run&&r.revision&&run.revision===r.revision&&Number.isSafeInteger(run.current)&&run.current>0)running.set(r.id,run);
        }
        flash(pulse);
        if(hadActivity||recent.size||running.size||!element.dataset.networkReady)showStarts();
        else if(changed){updateTools();draw();}
        element.dataset.networkReady="true";
      };
    };
    activities.set(element,{connect,capture,restore,refreshReadings,refreshRoomCoverage,releasedZoom:()=>releasedZoom});
    cleanups.push(()=>{activities.delete(element);recent.clear();openRule=null;});
    exampleNote=node(document,'p','ps-rule-example');
    exampleNote.hidden=true;surface.append(exampleNote);

  }
  const byID=new Map(bound.map(s=>[s.shape_id,s.binding]));
  const zoneButtons=new Map(),memberButtons=new Map(),pathJumps=new Map();
  const deviceByMember=new Map(),deviceButtons=new Map(),emptyDevices=new Map();
  let focusDevice=null,important=new Set(),highlights=null,favorites=new Set();
  const selection=bound.find(s=>sameScope(s.binding.scope,prepared.selectedScope))?.binding??null;
  function currentMember(key){
    const row=detailsById.get(key);
    return !!selection&&row?.member_id===key&&row?.snapshot_id===selection.scope.snapshot_id&&id(row.entity_id);
  }
  let focused=anatomy?null:selection,pendingZone=null,releasedZoom=null;
  let atlas=null,regions=null,orbit=null,hovered=null,hoverJob=null;
  const local=new Map();
  const region=b=>regions?.get(b?.slot.shape_id);
  function pointsFor(binding){
    if(!atlas)return binding.positions;
    if(!local.has(binding)){
      const inventory=zoneTools?.regionInventory?.(binding.scope)??(binding===selection?
        {scope:selection.scope,rows:detailsById.values(),devices:zoneTools?.devices}:null);
      local.set(binding,brainRegionMarkers(region(binding),binding,inventory));
    }
    return local.get(binding);
  }
  const expandedZone=()=>anatomy&&focused===selection&&!focusDevice&&orbit?.zoom>=detailZoom;
  function currentLayer(){
    if(focused!==selection)return brainDeviceLayer(pointsFor(focused),emptyDevices,null,visibleIds);
    const filtered=visibleIds&&visibleIds.size!==focused.positions.length;
    return brainDeviceLayer(pointsFor(focused),deviceByMember,focusDevice,visibleIds,important,
      {favorites,expanded:expandedZone(),highlights:filtered?null:highlights,selected:focusedMember?.member_id});
  }
  // Selecting a device may *expose* one unambiguous command, never run it.
  // Don't infer a target from a display label, registry order or stale title.
  function uniqueControl(group,valid){
    let found=null;
    for(const {member_id:id} of group.members){
      const row=detailsById.get(id);
      if(deviceByMember.get(id)!==group||!valid(id))continue;
      const shortcut=displayText(row?.quickTitle);
      const volume=row?.volume===true&&currentMember(id)&&zoneTools?.volumeAvailable?.(id);
      if(!shortcut&&!volume)continue;
      if(found||shortcut&&chosenAction?.(id)?.title!==row.quickTitle)return null;
      found=id;
    }
    return found;
  }
  let paintedIcons=[],paintedCentres=[],mainAnchor=null;
  function hitPoint(x,y,w,h,onMiss=null){
    const layer=currentLayer();
    return anatomy?pickProjectedPoint(paintedIcons,layer.markers,x,y,w,h,paintedCentres,onMiss):
      pickBrainAnchor(frame,layer.markers,x,y,w,h,layer.large);
  }
  function visibleGroup(id){
    return focused===selection&&!focusDevice&&!expandedZone()?deviceByMember.get(id):null;
  }
  function markerCaption(id){
    const group=visibleGroup(id);
    const info=brainPointInfo(id,group,detailsById,focused?.scope.snapshot_id,visibleIds);
    const count=group&&(visibleIds?group.members.filter(m=>visibleIds.has(m.member_id)).length:group.members.length);
    return group?withStatus(group.label+' · Gerät · '+count+(count===1?' Entität':' Entitäten'),info):markFor(id).text;
  }
  function showDevice(group,b){
    const members=visibleIds?group.members.filter(m=>visibleIds.has(m.member_id)):group.members;
    if(!members.length)return;
    const info=brainPointInfo(members[0].member_id,group,detailsById,focused.scope.snapshot_id,visibleIds);
    labelPoint(b,deviceLabel(group,members.length),info);
    const domain=info.domain??'device';
    if(b.dataset.symbol!==domain){
      b.querySelector?.('.ps-device-symbol')?.remove();
      deviceSymbol(b,domain);
      b.dataset.symbol=domain;
    }
  }
  function syncDevices(){
    const expanded=expandedZone();
    for(const [jump,id] of pathJumps)jump.hidden=!localAdmitted(selection,id);
    for(const [id,b] of memberButtons){
      const group=focused===selection?deviceByMember.get(id):null;
      b.hidden=!!(visibleIds&&!visibleIds.has(id))||(!expanded&&(group??null)!==focusDevice);
    }
    for(const [group,b] of deviceButtons){
      b.hidden=!!focusDevice||!!expanded||!group.members.some(m=>memberButtons.has(m.member_id)&&(!visibleIds||visibleIds.has(m.member_id)));
      if(!b.hidden)showDevice(group,b);
    }
  }
  // The zone borrows the same WebGL context. Its unmarked background is
  // cached off-DOM; only the interactive segment is mounted in zone detail.
  let zoneTools=null,originalButton,moreButton,pinButton,pinnedMember,buffer,bufferContext,regionHealth;
  // Use the very same scopes and lines for the keyboard list and for
  // crossings. No line is an action, a run claim or a new selection owner.
  let mainPicker;
  function ruleLinePicker(host,origin){
    if(!zoneTools?.openRulePath)return null;
    const fold=node(document,'details','ps-segment-loose ps-rule-lines');
    fold.dataset.brainLines='';
    const title=node(document,'summary','','Regelpfade auswählen');
    const note=node(document,'small','ps-segment-hint');
    const choices=node(document,'div','ps-segment-choices');
    choices.setAttribute('role','group');
    choices.setAttribute('aria-label','Regelpfade nach Zone');
    fold.append(title,note,choices);host.append(fold);fold.hidden=true;
    let lines=[],projection,shown=null;
    const ready=()=>usable()&&origin.isConnected&&fold.isConnected&&!fold.hidden&&
      element.dataset.surface!=='none'&&
      (origin===canvas?element.dataset.surface!=='segment'&&!returning:segment?.mirror===origin&&!segment.host.hidden);
    const label=({scope,rule})=>formatZone(scope.zone_id)+' · '+
      (rule.row.label&&rule.row.label!==rule.id?rule.row.label+' · ':'')+rule.id+
      (rule.program.hasGraph===false?' · Blueprint-Eingang, Schritte nicht verfügbar':'');
    function open(choice,source){
      if(!ready()||!source.isConnected)return;
      const {scope,rule,edge}=choice;
      if(!lines.some(l=>l.binding.scope===scope&&l.rule===rule&&(!edge||l.edge===edge)))return;
      zoneTools.openRulePath(scope,rule.id,rule.revision,source,edge);
    }
    function list(hits=null){
      const rows=hits??brainLineChoices(lines,projection);
      shown=rows;
      choices.replaceChildren();
      note.textContent=hits?'Mehrere Regelpfade an dieser Stelle. Bitte Regel wählen.':
        'Linie antippen oder Regel wählen. Angezeigt werden eingerichtete Bezüge.';
      for(const row of rows){
        const b=button(document,label(row));
        b.dataset.brainLineRule=row.rule.id;b.dataset.brainLineZone=row.scope.zone_id;
        b.onclick=()=>open(row,b);
        choices.append(b);
      }
      if(hits){
        const all=button(document,'Alle sichtbaren Regelpfade');
        all.onclick=()=>{list();title.focus();};
        choices.append(all);
      }
    }
    function close(){
      fold.open=false;shown=null;choices.replaceChildren();
    }
    listen(fold,'toggle',()=>{
      if(!fold.open){shown=null;choices.replaceChildren();}
      else if(!shown&&ready())list();
    });
    listen(fold,'keydown',event=>{
      if(event.key==='Escape'&&fold.open){event.preventDefault();close();title.focus();}
    });
    return {
      close,
      begin(view){projection=view;lines=[];},
      collect:binding=>brainLineCollector(lines,binding),
      finish(){
        fold.hidden=!lines.length;
        if(shown){
          const present=new Set(lines.map(l=>l.rule));
          if(shown.some(r=>!present.has(r.rule)))close();
        }
      },
      pick(x,y,width,height,touch){
        if(!ready())return false;
        const hits=brainLineChoices(lines,projection,{x,y,width,height,touch});
        if(!hits.length)return false;
        if(hits.length===1){
          close();origin.focus({preventScroll:true});open(hits[0],origin);
        }else{
          list(hits);fold.open=true;choices.firstElementChild.focus();
        }
        return true;
      }
    };
  }
  function leaveRule(){
    mainPicker?.close();segment?.linePicker?.close();zoneTools?.closeRulePath?.();
  }
  function bindSegment(tools){
    const host=tools?.host;
    if(!selection||!host||!selection.positions.length)return;
    buffer=document.createElement('canvas');
    buffer.width=720;buffer.height=600;
    bufferContext=buffer.getContext?.('2d');
    if(!bufferContext)return;
    const mirror=node(document,'canvas','ps-segment-view');
    mirror.setAttribute('data-card-origin','segment-point');
    mirror.width=buffer.width;mirror.height=buffer.height;
    const ctx=mirror.getContext?.('2d');
    if(!ctx)return;
    const inspector=node(document,'div','ps-segment-tools');
    const select=node(document,'select','ps-segment-select');
    select.setAttribute('aria-label','Gerät im Brain-Segment');
    const status=node(document,'output','ps-segment-reading');
    const commands=node(document,'div','ps-z-actions');
    const label=node(document,'strong','',formatZone(selection.scope.zone_id)+' · 3D-Segment');
    const inventory=new Set(),valid=new Set();
    for(const {member_id:id} of selection.positions){
      const detail=detailsById.get(id);
      if(detail?.member_id===id&&detail.snapshot_id===selection.scope.snapshot_id)inventory.add(id);
    }
    if(!inventory.size)return;
    const syncFiltered=()=>{
      valid.clear();
      for(const key of inventory)if(localAdmitted(selection,key))valid.add(key);
    };
    syncFiltered();
    const reading=id=>valid.has(id)?brainMemberMark(id,memberName(id),detailsById.get(id),selection.scope.snapshot_id).text:null;
    const wholeDevice=button(document,'Ganzes Gerät');
    wholeDevice.className='ps-whole-device';
    const back=button(document,'‹ Alle Geräte');
    back.className='ps-segment-up';
    const help='Wichtige Geräte und Helfer. Ab 120 % erscheinen alle Entitäten. Punkte öffnen die Bedienung, Linien den Regelpfad.';
    const allHelp='Punkt öffnet die HA-Karte. Die Liste erreicht auch Entitäten außerhalb des Bilds.';
    const deviceHelp='Punkt öffnet die HA-Karte. Weitere Entitäten findest du in der Liste. Herauszoomen führt zurück zur Zone.';
    const hint=node(document,'small','ps-segment-hint',help);
    const zoneName=formatZone(selection.scope.zone_id);
    let device=null,expanded=false;
    const deep=()=>!device&&camera.zoom>=detailZoom;
    const layer=()=>brainDeviceLayer(pointsFor(selection),deviceByMember,device,valid,important,
      {favorites,expanded,highlights:filtered()||roomChoice?null:highlights,selected:selected()});
    // The accessible directory also retains diagnostics hidden at zone scale.
    const options=new Map();
    let hinted=null;
    function labelRow(row){
      const info=brainPointInfo(row.id,row.group,detailsById,selection.scope.snapshot_id,valid);
      const title=withStatus(row.title,info);
      row.option.textContent=title;
      if(row.pick){
        labelPoint(row.pick,row.title,info);
        row.pick.title=row.group?title+' · '+row.group.device_id:reading(row.id);
      }
      return info;
    }
    const directory=node(document,'div','ps-segment-directory');
    const choices=new Map(),ruleButtons=new Map();
    const refreshRules=()=>{for(const [b,r] of ruleButtons)markRule(b,r);};
    const loose=node(document,'details','ps-segment-loose');
    loose.open=![...valid].some(id=>deviceByMember.has(id));
    function fill(){
      choices.clear();ruleButtons.clear();directory.replaceChildren();loose.replaceChildren();
      expanded=deep();
      host.dataset.detail=device?'device':expanded?'entities':'key';
      options.clear();hinted=null;hint.textContent=device?deviceHelp:expanded?allHelp:help;
      const title=device||expanded?'Entität wählen':'Gerät oder einzelnen Punkt wählen';
      const first=node(document,'option','',title);first.value='';
      select.replaceChildren(first);select.value='';
      select.setAttribute('aria-label',device?'Entität im Gerät':expanded?'Alle Entitäten im Brain-Segment':'Gerät im Brain-Segment');
      label.textContent=zoneName+' · '+(device?device.label:expanded?'Alle Entitäten':'3D-Segment');
      levels.hidden=back.hidden=wholeDevice.hidden=!device;
      host.dataset.level=device?'device':'zone';
      if(device)host.dataset.selectedDevice=device.device_id;
      else delete host.dataset.selectedDevice;
      const used=new Set();
      const rows=[];
      for(const id of valid){
        const group=deviceByMember.get(id);
        if(device&&device!==group)continue;
        if(!device&&!expanded&&group){
          if(used.has(group))continue;
          used.add(group);
          const n=group.members.filter(m=>valid.has(m.member_id)).length;
          rows.push({id,title:deviceLabel(group,n),
            main:group.members.some(m=>important.has(m.member_id)),group});
        }else{
          const detail=detailsById.get(id),name=memberName(id);
          const meaningful=detail.label&&detail.label!==detail.entity_id;
          rows.push({id,title:meaningful?name:name.includes(detail.entity_id)?name:name+' · '+detail.entity_id,
            main:important.has(id)});
        }
      }
      for(const row of rows.sort((a,b)=>Number(b.main)-Number(a.main))){
        const opt=node(document,'option','');
        row.option=opt;
        opt.value=row.id;
        if(row.group)opt.dataset.device=row.group.device_id;
        opt.dataset.large=String(row.main);
        options.set(row.id,row);select.append(opt);
      }
      // Never use the existence of a drawn edge to decide membership.
      // Reuse the same buttons and select for standalone points. The native
      // disclosure keeps its state when entering and leaving a device.
      const show=(title,items,kind)=>{
        if(!items.length)return;
        const section=kind==='loose'?loose:node(document,'div','ps-segment-set');
        section.append(node(document,kind==='loose'?'summary':'strong','',title+' · '+items.length));
        const list=node(document,'div','ps-segment-choices');
        for(const row of items){
          const pick=button(document,row.title);
          if(row.option)row.pick=pick;
          if(row.group)pick.dataset.segmentDevice=row.group.device_id;
          else if(kind==='rule'){
            pick.dataset.segmentRule=row.rule.id;
            ruleButtons.set(pick,row.rule);markRule(pick,row.rule);
          }
          else{pick.dataset.segmentMember=row.id;choices.set(row.id,pick);}
          pick.onclick=()=>{
            if(!active()||!pick.isConnected)return;
            if(kind==='rule'){
              if(programMember(row.rule.id)===row.rule.member)openRule?.(row.rule.id,pick);
              return;
            }
            open(row.id);select.focus({preventScroll:true});
          };
          list.append(pick);
        }
        section.append(list);directory.append(section);
      };
      if(device||expanded)show('Entitäten',rows,'member');
      else{
        const devices=rows.filter(row=>row.group);
        show('Geräte',devices,'device');
        show('Einzelne Entitäten & Helfer',rows.filter(r=>!r.group&&detailsById.get(r.id)?.domain!=='automation'),'loose');
        const rules=linksFor(selection).filter(r=>r.member&&valid.has(r.member)&&r.id&&
          detailsById.get(r.member)?.entity_id===r.id&&detailsById.get(r.member)?.snapshot_id===selection.scope.snapshot_id);
        const titles=brainRuleTitles(selection,rules,memberName);
        show('Automationen',rules.map(rule=>({rule,title:titles.get(rule.id)+' · '+
          (rule.state==='on'?'aktiviert':rule.state==='off'?'deaktiviert':'Status offen')})),'rule');
      }
      for(const row of rows){
        const info=labelRow(row);
        if(row.pick)deviceSymbol(row.pick,info.domain??'device');
      }
    }
    const selected=()=>options.has(select.value)&&(device||expanded||!deviceByMember.has(select.value))?select.value:null;
    function enter(group,member=null){
      if(!group&&!device||group&&!group.members.some(m=>valid.has(m.member_id)))return false;
      if(member&&(!valid.has(member)||deviceByMember.get(member)!==group))return false;
      device=group;anchor=null;
      camera.center();fill();select.value=member??'';choose();
      return true;
    }
    const control=(name,fn)=>{
      const b=button(document,name);
      const member=selected();
      b.onclick=()=>{if(usable()&&b.isConnected&&!b.hidden&&member&&selected()===member)fn(member,b);};
      commands.append(b);
      return b;
    };
    let quick=null,dimmer=null,volume=null,healthController=null,healthPoint=null;
    const healthSync=()=>{
      if(!healthPoint||!healthController)return;
      const id=selected(),incident=id&&valid.has(id)?healthController.memberIncident(id):null;
      healthPoint.hidden=!incident;
      healthPoint.textContent=incident?'Health · Hinweis zum Punkt':'';
      healthPoint.dataset.healthPointIncident=incident?.incident_id??'';
    };
    function segmentAction(action){
      if(!display.quick)return;
      if(action&&!quick){
        quick=control(action.title,(key,b)=>{
          const current=chosenAction?.(key);
          if(current?.title===b.textContent)current.invoke(b);
        });
        quick.dataset.directPart='segment';
        quick.onwheel=e=>{if(quick?.dataset.pointCommand!==undefined)camera.wheel(e);};
      }
      if(quick){
        action?.bindPress?.(quick);
        quick.hidden=!action;
        quick.textContent=action?.title??'';
      }
    }
    const segmentDim=(action,change)=>syncDimmer(dimmer,action,commands,'segment-brightness',()=>usable()?selected():null,change);
    function choose(paint=true){
      if(paint)leaveRule();
      const id=selected();
      host.dataset.level=id?'member':device?'device':'zone';
      if(!device&&!expanded&&choices.has(id))loose.open=true;
      for(const [member,pick] of choices)pick.setAttribute('aria-pressed',String(member===id));
      commands.replaceChildren();quick=dimmer=volume=null;status.textContent=reading(id)??'';
      if(id){
        const action=display.quick?chosenAction?.(id):null;
        segmentAction(action);
        if(tools.more?.(id))control('Weitere HA-Aktionen',(key,b)=>tools.more(key)?.(b));
        control('Gerätekarte',(key,b)=>tools.visit(key,b)).dataset.cardOrigin='segment';
        control('Original in HA',(key,b)=>tools.original(key,b)).dataset.originalLaunch='';
        tools.pin?.(commands,id,()=>usable()&&selected()===id);
        dimmer=segmentDim(action);
        if(display.quick)volume=tools.volume?.(id,commands,'segment-volume',()=>usable()?selected():null);
      }
      healthSync();
      updateTools();
      if(paint)draw();
    }
    const signalKey=node(document,'small','ps-signal-key');
    signalKey.hidden=true;
    const presenceLabel=node(document,'span','ps-brain-presence');
    presenceLabel.hidden=true;
    const levels=node(document,'div','ps-device-levels');
    levels.append(wholeDevice,back);
    inspector.append(label,presenceLabel,status,commands,levels,select,hint,signalKey);
    const linePicker=ruleLinePicker(inspector,mirror);
    inspector.append(directory);
    const active=()=>usable()&&segment?.host===host&&!host.hidden&&!!segment.projection;
    const pickAt=(event,scanLines=false)=>{
      if(!active()||!event)return null;
      const rect=mirror.getBoundingClientRect();
      const {icons,x,y,width,height,cssWidth,cssHeight}=segment.projection;
      const sx=rect.width/mirror.width,sy=rect.height/mirror.height;
      if(!(sx>0&&sy>0))return null;
      const px=((event.clientX-rect.left)/sx-x)/width;
      const py=((event.clientY-rect.top)/sy-y)/height;
      if(px<0||px>1||py<0||py>1)return null;
      return pickProjectedPoint(icons,layer().markers,2*px-1,1-2*py,cssWidth,cssHeight,segment.projection.centres,
        scanLines?()=>linePicker?.pick(2*px-1,1-2*py,cssWidth,cssHeight,event.pointerType==='touch'):null);
    };
    let anchor=null;
    const camera=orbitTools({document,canvas:mirror,host:inspector,listen,render:draw,usable:active,
      wheelTarget:e=>!!device||camera.zoom>1||!!pickAt(e),
      level:(before,after,point)=>{
        if(device){
          if(before<=1&&after>1)anchor=selected()??pickAt(point)?.member_id??null;
          return after<before&&after<=.85&&enter(null);
        }
        if(!point||after<=before||after<focusZoom)return false;
        const hit=pickAt(point);
        const group=hit?.group??deviceByMember.get(hit?.member_id);
        return !!group&&enter(group,expanded&&hit.member_id?hit.member_id:uniqueControl(group,key=>valid.has(key)));
      }});
    mirror.setAttribute('aria-label',label.textContent+'. Ziehen oder Pfeiltasten zum Drehen, Mausrad oder zwei Finger zum Zoomen. Pos1 zentriert.');
    listen(mirror,'pointerdown',event=>{
      if(active()&&event.isPrimary&&event.button===0)mirror.focus({preventScroll:true});
    });
    function open(id){
      if(!active()||!options.has(id))return;
      const group=!device&&deviceByMember.get(id);
      if(group){enter(group,expanded?id:uniqueControl(group,key=>valid.has(key)));return;}
      if(device&&camera.zoom>1)anchor=id;
      select.value=id;choose();
    }
    listen(wholeDevice,'click',()=>{
      if(!active()||!device)return;
      anchor=null;camera.center();draw();
    });
    listen(back,'click',()=>{if(active()&&enter(null))select.focus({preventScroll:true});});
    listen(select,'change',()=>{if(select.value)open(select.value);else choose();});
    listen(mirror,'click',event=>{
      if(!active()||camera.consume()||camera.dragging)return;
      const hit=pickAt(event,true);
      if(hit?.group)enter(hit.group);
      else if(hit){
        const id=hit.member_id;
        // A collapsed device may preselect a single control. It is still a
        // device hit. An actual entity tap never reframes the projection.
        if(!device&&!expanded&&deviceByMember.has(id)){open(id);return;}
        if(!options.has(id))return;
        select.value=id;choose();
        const stillSelected=()=>active()&&selected()===id;
        if(stillSelected())tools.originalPoint?.(id,mirror,stillSelected);
      }
    });
    const describe=event=>{
      if(!active()||camera.dragging)return;
      const point=event&&pickAt(event);
      if(point?.group){hinted=null;hint.textContent=point.group.label+' · Gerät';return;}
      hinted=point?.member_id;
      showHint(hinted);
    };
    function showHint(id){
      const group=!device&&!expanded&&deviceByMember.get(id);
      hint.textContent=group?withStatus(group.label+' · Gerät',brainPointInfo(id,group,detailsById,selection.scope.snapshot_id,valid))+' · Zum Öffnen wählen oder heranzoomen':
        reading(id)??(device?deviceHelp:expanded?allHelp:help);
    }
    function updateRows(changed){
      for(const row of options.values()){
        if(changed.has(row.id)||row.group?.members.some(m=>changed.has(m.member_id)))labelRow(row);
      }
      if(hinted)showHint(hinted);
      const id=selected();
      if(!changed.has(id))return;
      status.textContent=reading(id);
      const change=changed.get(id);
      segmentAction(change.action);
      if(display.quick)dimmer=segmentDim(change.action,change);
      volume?.refresh();
    }
    listen(mirror,'pointermove',describe);
    listen(mirror,'pointerleave',()=>describe(null));
    host.replaceChildren(filterPanel(true),mirror,inspector);
    // Keep diagnostic details below the two canvas/inspector columns.
    // The point button opens this same case, not a new graph node or command.
    healthController=tools?.healthPanel?.(host,'segment',selection.scope);
    if(healthController){
      healthPoint=button(document,'');healthPoint.hidden=true;
      healthPoint.dataset.healthPoint='segment';healthPoint.className='ps-health-point';
      inspector.append(healthPoint);
      listen(healthPoint,'click',()=>{
        const id=selected();
        if(active()&&!healthPoint.hidden&&id&&valid.has(id))healthController.focusMember(id,healthPoint);
      });
    }
    observer?.observe(mirror);
    segment={host,healthSync,ctx,mirror,linePicker,signalKey,presenceLabel,selected,camera,projection:null,layer,refreshRules,updateRows,get quick(){return quick;},get device(){return device;},get anchor(){return anchor;},
      filter(){
        const id=selected();
        syncFiltered();
        if(device&&!device.members.some(m=>valid.has(m.member_id))){device=anchor=null;}
        fill();select.value=id&&valid.has(id)&&options.has(id)?id:'';
        choose(false);
      },
      syncDepth(){
        if(deep()===expanded)return;
        const id=selected();
        fill();
        if(id)select.value=id;
        choose(false);
      },
      restore(group,id,aim){
        device=group;anchor=aim;fill();select.value=id??'';choose(false);
      }};
    fill();
    cleanups.push(()=>{host.replaceChildren();host.hidden=true;segment=null;});
  }
  // Reposition the actual, already bound button. There is no second
  // dispatch path, synthetic click or cloned control. Use its normal
  // toolbar location if the selected point is cropped or space is tight.
  function pointAction(button,id,icons,view,rect,crop=null){
    if(!button)return;
    const mark=!button.hidden&&id&&icons.find(icon=>icon.id===id);
    const reset=()=>{
      if(button.dataset.pointCommand===undefined)return;
      delete button.dataset.pointCommand;
      button.style.left='';button.style.top='';
    };
    if(!mark||!rect||rect.width<165||rect.height<138)return reset();
    const x=rect.width*(crop?(crop.x+mark.x*crop.width)/view.width:mark.x);
    const y=rect.height*(crop?(crop.y+mark.y*crop.height)/view.height:mark.y);
    const gap=Math.max(20,(mark.radius??9)+9);
    if(x<0||x>rect.width||y<0||y>rect.height)return reset();
    const label=detailsById.get(id)?.quickTitle;
    if(!label||label.length>32)return reset();
    if(button.dataset.pointCommand!==label)button.dataset.pointCommand=label;
    const parent=button.offsetParent;
    if(!parent)return reset();
    const w=button.offsetWidth,h=button.offsetHeight;
    if(!w||!h||w>rect.width-8)return reset();
    const hits=(p,left,top)=>{
      if(p===mark)return false;
      const cx=rect.width*(crop?(crop.x+p.x*crop.width)/view.width:p.x);
      const cy=rect.height*(crop?(crop.y+p.y*crop.height)/view.height:p.y);
      const margin=(p.radius??8)+4;
      return cx>left-margin&&cx<left+w+margin&&cy>top-margin&&cy<top+h+margin;
    };
    const centres=crop?segment.projection.centres:paintedCentres;
    const candidates=[.5,.23,.77].flatMap(k=>[y-gap-h,y+gap].map(top=>({
      left:Math.min(rect.width-w-4,Math.max(4,x-w*k)),top
    })));
    const free=candidates.find(({left,top})=>top>=4&&top+h<=rect.height-4&&
      !icons.some(p=>hits(p,left,top))&&!centres.some(p=>hits(p,left,top)));
    if(!free)return reset();
    const {left,top}=free;
    const origin=parent.getBoundingClientRect();
    button.style.left=Math.round(rect.left-origin.left-parent.clientLeft+left)+'px';
    button.style.top=Math.round(rect.top-origin.top-parent.clientTop+top)+'px';
  }
  // Draw only short labels that fit. The selected point also has a full
  // text readout, including provenance, independently of available pixels.
  const noteLayers=new Map();
  function placeNotes(view,icons,centres,selected,collapsed,quick,crop=null){
    let overlay=noteLayers.get(view);
    const notes=noteDisplay(!!crop||!!focused);
    if(!icons.length||!(notes.names||notes.tags||notes.values)){
      if(overlay)overlay.hidden=true;
      return;
    }
    const rect=view.getBoundingClientRect?.();
    const host=view.parentElement;
    if(!host||!rect?.width||!rect.height)return;
    if(!overlay){
      overlay=node(document,'div','ps-point-notes');
      overlay.setAttribute('aria-hidden','true');
      host.append(overlay);noteLayers.set(view,overlay);
    }
    const origin=host.getBoundingClientRect();
    overlay.hidden=false;
    overlay.style.left=(rect.left-origin.left-host.clientLeft)+'px';
    overlay.style.top=(rect.top-origin.top-host.clientTop)+'px';
    overlay.style.width=rect.width+'px';overlay.style.height=rect.height+'px';
    const areas=[];
    if(quick?.dataset.pointCommand){
      const {left,top,width,height}=quick.getBoundingClientRect();
      areas.push([left-rect.left-3,top-rect.top-3,width+6,height+6]);
    }
    const pos=p=>[rect.width*(crop?(crop.x+p.x*crop.width)/view.width:p.x),
      rect.height*(crop?(crop.y+p.y*crop.height)/view.height:p.y)];
    for(const p of [...icons,...centres]){
      const [x,y]=pos(p),r=(p.radius??9)+4;
      areas.push([x-r,y-r,2*r,2*r]);
    }
    let used=0;
    const chosen=icons.find(p=>p.id===selected);
    const ordered=chosen?[chosen,...icons.filter(p=>p!==chosen)]:icons;
    for(const mark of ordered.slice(0,36)){
      if(used>=Math.min(14,Math.ceil(rect.width/76)))break;
      const group=collapsed&&deviceByMember.get(mark.id);
      const row=detailsById.get(mark.id);
      if(!row)continue;
      const text=group?(notes.names?group.label:''):pointText(row,notes);
      if(!text)continue;
      const [x,y]=pos(mark),r=(mark.radius??9)+7;
      const w=Math.min(193,Math.ceil(text.length*7.7)+21),h=28;
      const spot=[[x+r,y-h/2],[x-r-w,y-h/2],[x-w/2,y+r],[x-w/2,y-r-h]].find(([a,b])=>
        a>=2&&b>=2&&a+w<=rect.width-2&&b+h<=rect.height-2&&
        !areas.some(([u,v,p,q])=>a<u+p&&u<a+w&&b<v+q&&v<b+h));
      if(!spot)continue;
      const [a,b]=spot;
      areas.push([a-3,b-3,w+6,h+6]);
      let chip=overlay.children[used++];
      if(!chip){chip=node(document,'span','');overlay.append(chip);}
      chip.hidden=false;
      chip.style.left=Math.round(a)+'px';chip.style.top=Math.round(b)+'px';
      chip.style.width=w+'px';
      if(chip.textContent!==text)chip.textContent=text;
    }
    for(let i=used;i<overlay.children.length;i++)overlay.children[i].hidden=true;
  }
  function paintSegment(selected,projection){
    if(!segment)return;
    const {host,ctx,mirror}=segment;
    host.hidden=selected!==selection;
    if(host.hidden)return;
    ctx.clearRect(0,0,buffer.width,buffer.height);
    ctx.drawImage(buffer,0,0);
    if(segment.device){
      ctx.fillStyle='rgba(6,23,41,.30)';
      ctx.fillRect?.(0,0,buffer.width,buffer.height);
    }
    const {frame,x,y,width,height}=projection;
    segment.syncDepth();
    const layer=segment.layer();
    const {markers:points,links,large,deviceMarkers}=layer;
    const rect=mirror.getBoundingClientRect();
    const sx=rect.width/mirror.width||1,sy=rect.height/mirror.height||1;
    const cssWidth=width*sx,cssHeight=height*sy,unit=1/Math.max(sx,sy);
    const icons=brainIconPositions(frame,points,cssWidth,cssHeight,large,deviceMarkers,layer.starred);
    const {lines:siblings,centres}=brainDeviceSpokes(layer,icons,frame,segment.device);
    segment.projection={...projection,icons,centres,cssWidth,cssHeight};
    pointAction(segment.quick,segment.selected(),icons,mirror,rect,projection);
    placeNotes(mirror,icons,centres,segment.selected(),!segment.device&&segment.camera.zoom<detailZoom,segment.quick,projection);
    segment.linePicker?.begin(frame);
    const n=brainRuleNetwork(display.paths?linksFor(selected):[],links,recent,running,visiblePulse(selected),segment.linePicker?.collect(selected));
    segment.linePicker?.finish();
    ctx.lineWidth=unit;
    function xy(p){
      const s=screenPoint(frame,p);
      return s?{x:x+width*(s.x+1)/2,y:y+height*(1-s.y)/2}:null;
    }
    const remaining=pulseRemaining(selected);
    const strokes=brainSignalStrokes(n,remaining);
    for(const {points:vertices,rgb,width:weight} of [
      {points:siblings,rgb:[.80,.76,1],width:1.15},{points:n.dim,rgb:[.56,.64,.76]},{points:n.lines,rgb:[.42,.82,.87]},
      {points:n.dimHandoverLinks,rgb:[.64,.70,.78],width:1.05},
      {points:n.handoverLinks,rgb:[.84,.91,1],width:1.3},...strokes]){
      if(!vertices.length)continue;
      ctx.beginPath();
      for(let i=0;i<vertices.length;i+=2){
        const a=xy(vertices[i]),b=xy(vertices[i+1]);
        if(a&&b){ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);}
      }
      if(weight){
        ctx.lineWidth=(weight+1.25)*unit;ctx.strokeStyle='#081c32';ctx.stroke();
      }
      ctx.lineWidth=(weight??.8)*unit;
      ctx.strokeStyle='rgb('+rgb.map(c=>Math.round(c*255)).join(',')+')';
      ctx.stroke();
    }
    ctx.lineWidth=unit;
    for(const {position} of centres){
      const c=xy(position);
      ctx.beginPath();ctx.arc(c.x,c.y,4.5*unit,0,Math.PI*2);
      ctx.fillStyle='#17203c';ctx.fill();ctx.strokeStyle='#d8cfff';ctx.lineWidth=2*unit;ctx.stroke();
    }
    const hot=new Set(n.starts),busy=new Set([...n.running,...n.scripts]),anchors=new Map(points.map(p=>[p.member_id,p.position]));
    const lit=new Set(n.lit),junctions=new Set(n.junctionPoints);
    // At zone scale an automation can be collapsed while its references
    // remain visible. Show the start/run at that exact junction too.
    const shown=new Set(anchors.values());
    for(const [marks,tint,radius] of [[junctions,'#f5f8ff',7],[busy,'#50ccff',11],[hot,'#ffc459',5]]){
      for(const p of marks){
        const c=shown.has(p)?null:xy(p);
        if(!c)continue;
        ctx.beginPath();ctx.arc(c.x,c.y,radius*unit,0,Math.PI*2);
        ctx.fillStyle='#081c32';ctx.fill();ctx.strokeStyle=tint;ctx.lineWidth=3*unit;ctx.stroke();
      }
    }
    if(n.flashPoint&&remaining>0){
      const center=xy(n.flashPoint);
      if(center){
        const id=icons.find(icon=>anchors.get(icon.id)===n.flashPoint);
        const t=1-remaining/1200;
        ctx.beginPath();
        ctx.arc(center.x,center.y,((id?.radius??6)+5+20*t)*unit,0,Math.PI*2);
        ctx.strokeStyle='rgba(255,209,94,'+(1-t*t)+')';
        ctx.lineWidth=2*unit;ctx.stroke();
      }
    }
    const key=[siblings.length&&'Feine violettgraue Linie: gleiches Gerät',
      junctions.size&&'Helle Punkte und Ring: gemeinsamer HA-Auslöser'].filter(Boolean).join(' · ');
    // Explain the absent evidence even when the blue effect stroke vanished.
    // The filter and path switch can also hide a stroke, so do not equate
    // "not drawn" with "no effect". Explain the symbols, not a new verdict.
    segment.signalKey.hidden=!(key||linksFor(selected).length||busy.size||hot.size||lit.size);
    const keyText=[signalLegend,key].filter(Boolean).join(' · ');
    if(segment.signalKey.textContent!==keyText)segment.signalKey.textContent=keyText;
    let primary=0;
    for(const icon of icons){
      const {id,large:big}=icon,picked=segment.selected()===id,device=deviceMarkers.has(id);
      if(big)primary++;
      const cx=x+width*icon.x,cy=y+height*icon.y;
      const active=hot.has(anchors.get(id)),live=busy.has(anchors.get(id))||scriptActive(detailsById.get(id),selected.scope.snapshot_id);
      const info=brainPointInfo(id,device?deviceByMember.get(id):null,detailsById,selected.scope.snapshot_id,matches(selected));
      ctx.fillStyle=active?'#ffc459':live?'#71bfff':info.power==='on'?'#fff3a8':info.power==='off'?'#b6c4d0':big?'#a1fff1':'#b0cfe2';
      ctx.strokeStyle='#10293d';ctx.lineWidth=2*unit;
      const radius=icon.radius??hitRadius(big);
      ctx.beginPath();ctx.arc(cx,cy,(radius-1)*unit,0,Math.PI*2);ctx.fill();ctx.stroke();
      if(junctions.has(anchors.get(id))){
        ctx.strokeStyle='#f5f8ff';ctx.lineWidth=2*unit;
        ctx.beginPath();ctx.arc(cx,cy,(radius+6)*unit,0,Math.PI*2);ctx.stroke();
      }
      if(lit.has(anchors.get(id))){
        ctx.strokeStyle='#73ff8f';ctx.lineWidth=3*unit;
        ctx.beginPath();ctx.arc(cx,cy,(radius+3)*unit,0,Math.PI*2);ctx.stroke();
      }
      if(live){
        // Keep the live ring distinct even while the node also has focus or a start.
        ctx.beginPath();ctx.arc(cx,cy,(radius+5)*unit,0,Math.PI*2);
        ctx.strokeStyle='#081c32';ctx.lineWidth=6*unit;ctx.stroke();
        ctx.strokeStyle='#50ccff';ctx.lineWidth=3.5*unit;ctx.stroke();
      }
      if(picked||info.quick){
        ctx.strokeStyle=picked?'#ffffff':'#5eead4';
        ctx.lineWidth=2*unit;ctx.beginPath();ctx.arc(cx,cy,(radius+1)*unit,0,Math.PI*2);ctx.stroke();
      }
      if(icon.starred&&radius>=8&&ctx.fillText){
        ctx.font='bold '+12*unit+'px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillStyle='#152845';ctx.beginPath();ctx.arc(cx-radius*.72*unit,cy-radius*.72*unit,7*unit,0,Math.PI*2);ctx.fill();
        ctx.fillStyle='#fff1ae';ctx.fillText('★',cx-radius*.72*unit,cy-radius*.72*unit);
      }
      if(radius<6)continue;
      if(!drawSymbol(ctx,info.domain??'device',cx,cy,.06*(radius-1)*unit,win)&&ctx.fillText){
        ctx.fillStyle='#10293d';ctx.font='bold '+Math.min(big?15:11,radius*1.25)*unit+'px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillText(device?'◈':brainMemberMark(id,memberName(id),
          detailsById.get(id),selected.scope.snapshot_id).icon,cx,cy);
      }
    }
    host.dataset.primary=String(primary);
    host.dataset.points=String(points.length);
    host.dataset.started=String(!!hot.size);
    host.dataset.running=String(hasRun(selected));
  }
  // Both projections use the same display preferences and the same set
  // of already accepted IDs. A missing inventory is not a count of zero.
  const regionRows=new Map(),masks=new Map(),uncertain=new Map(),panels=[];
  // Separate from the house-wide kind/label filters and from orbit state.
  // This is a local viewport preference, never a new zone or native entity.
  let roomChoice='',roomPointMask=null,roomWithdrawn=false;
  const roomsFor=b=>{
    if(!b||!zoneTools?.roomProjection)return null;
    try{return brainRoomChoices(zoneTools.roomProjection(b.scope),b.scope,regionRows.get(b),b.positions);}
    catch{return null;}
  };
  const roomMask=b=>roomChoice&&b===selection?roomPointMask:null;
  const chooseRoom=(key,view)=>{
    roomChoice=key;roomPointMask=key?(view?.choices.get(key)?.ids??new Set()):null;roomWithdrawn=false;
  };
  const localMatches=b=>{
    const base=matches(b),room=roomMask(b);
    if(!room)return base;
    return base?new Set([...room].filter(k=>base.has(k))):room;
  };
  const localAdmitted=(b,key)=>{
    const room=roomMask(b);
    return admitted(b,key)&&(!room||room.has(key));
  };
  const defaults={kind:'all',query:'',label:'',names:false,values:false,zoneValues:true,tags:false,paths:true,quick:true};
  let display={...defaults};
  // Keep the overview and local zone independently configurable. In a
  // mounted presentation the owner holds only these two preferences across
  // snapshot replacements; they do not carry any previously reported value.
  let notePreferences=null;
  const noteKey=inZone=>inZone?'zoneValues':'values';
  const noteDisplay=inZone=>({...display,values:display[noteKey(inZone)]});
  const filtered=()=>display.kind!=='all'||!!display.label||!!display.query;
  const matches=b=>filtered()?masks.get(b):null;
  const admitted=(b,id)=>!filtered()||!!matches(b)?.has(id);
  const project=b=>{
    const rows=regionRows.get(b);
    if(!rows)return;
    const linked=new Set();
    for(const path of b.captions){
      for(const p of [path.from,path.to])if(p.member_id)linked.add(p.member_id);
      for(const row of rows.values())if(row.entity_id===path.rule.rule_id)linked.add(row.member_id);
    }
    for(const r of linksFor(b))for(const id of [r.member,...r.refs.map(row=>row.member_id)])linked.add(id);
    const unknown=new Set();
    masks.set(b,brainPointFilter(b.positions,rows,linked,display.kind,display.query,display.label,unknown));
    uncertain.set(b,unknown.size);
  };
  // Project just the status of visible endpoints. A switched-on light is
  // not evidence of a particular rule, branch or cause.
  const activeMatches=new Map();
  function syncMatches(){
    if(!filtered()){
      const had=activeMatches.size>0;
      activeMatches.clear();
      return had;
    }
    let changed=false;
    for(const {binding} of bound){
      const rows=regionRows.get(binding),active=activeMatches.get(binding)??new Set();
      activeMatches.set(binding,active);
      for(const id of active)if(!admitted(binding,id)){active.delete(id);changed=true;}
      for(const id of matches(binding)??[]){
        const row=rows.get(id);
        const state=zoneTools?.pointState?zoneTools.pointState(binding.scope,row):row.state;
        const on=row.domain==='media_player'?state==='playing':
          (binarySignals.has(row.domain)||row.domain==='script')&&state==='on';
        if(on===active.has(id))continue;
        if(on)active.add(id);else active.delete(id);
        changed=true;
      }
    }
    return changed;
  }
  function syncFilter(){
    masks.clear();uncertain.clear();
    if(filtered())for(const {binding} of bound)project(binding);
    syncMatches();
    if(segment){
      if(filtered())delete segment.host.dataset.presence;
      else if(presence.has(selection))segment.host.dataset.presence=presence.get(selection);
      labelPresence(segment.presenceLabel,selection);
    }
    for(const binding of pulses.keys())if(!visiblePulse(binding))pulses.delete(binding);
  }
  function hitTotal(binding){
    const n=matches(binding)?.size;
    if(n===undefined)return 'offen';
    if(!uncertain.get(binding))return n;
    return n?n+'+':'offen';
  }
  // Keep suggestions out of the graph and its target/pulse network. Only
  // use the qualified existing zone review, never a new member or a line.
  function updateReviewPanel(p,binding){
    if(p.reviewBasis===binding)return;
    p.reviewBasis=binding;
    p.reviewUpdates=[];
    // The passive renderer also runs without an App review adapter. Do
    // not touch its empty disclosure or require any editor DOM operations.
    if(!zoneTools?.ruleHints){p.review.hidden=true;return;}
    p.reviewBody.replaceChildren();
    const nativeHints=b=>zoneTools?.ruleHints?.(b.scope)??[];
    const groups=binding?[{binding,hints:nativeHints(binding)}]:
      bound.map(({binding})=>({binding,hints:nativeHints(binding)}));
    const visible=groups.filter(g=>g.hints.length);
    p.review.hidden=!visible.length;
    if(!visible.length)return;
    const total=visible.reduce((sum,g)=>sum+g.hints.length,0);
    p.reviewSummary.textContent='Bestehende Regelhinweise · '+total;
    p.reviewBody.append(node(document,'p','ps-segment-hint','Noch nicht zugeordnet. Kein Wirkungsnachweis.'));
    for(const g of visible){
      if(!binding){
        const open=button(document,formatZone(g.binding.scope.zone_id)+' · '+g.hints.length+' Regelhinweise');
        open.onclick=()=>{if(usable()&&open.isConnected)inspectZone(g.binding);};
        p.reviewBody.append(open);
      }else if(binding===selection){
        for(const hint of g.hints){
          const label=()=>zoneTools?.ruleHintLabel?.(hint)??hint.entity_id+' · Zonenlabel prüfen';
          const open=button(document,label());
          p.reviewUpdates.push(()=>{open.textContent=label();});
          open.dataset.brainRuleHint=hint.entity_id;
          open.onclick=()=>{if(usable()&&open.isConnected)zoneTools?.openRuleHint?.(binding.scope,hint,open);};
          p.reviewBody.append(open);
        }
      }
    }
  }
  function syncHealthMarks(){
    const controller=zoneTools?.brainHealth;
    controller?.setScope(focused?.scope??null);
    if(regionHealth){
      const id=focusedMember?.member_id;
      const incident=id&&focused&&localAdmitted(focused,id)?controller?.memberIncident(id):null;
      regionHealth.hidden=!incident;
      regionHealth.textContent=incident?'Health · Hinweis zum Punkt':'';
      regionHealth.dataset.healthPointIncident=incident?.incident_id??'';
    }
    segment?.healthSync?.();
  }
  function syncRoomPanel(p,b){
    const view=b===selection?roomsFor(b):null;
    if(b===selection&&roomChoice&&!roomWithdrawn){
      const ids=view?.choices.get(roomChoice)?.ids;
      if(!ids||ids.size!==roomPointMask?.size||[...ids].some(k=>!roomPointMask.has(k))){
        // Scope/roster withdrawn: old room choice must never leave points
        // actionable as though the old partition still applied.
        roomPointMask=new Set();roomWithdrawn=true;
        if(focused===selection){visibleIds=roomPointMask;focusedMember=null;focusDevice=null;syncDevices();}
        segment?.filter();caption();
      }
    }
    if(!view){
      p.roomPanel.hidden=!(b===selection&&roomChoice);
      p.roomSelect.disabled=true;p.roomDetails.hidden=true;p.outside.hidden=true;
      p.roomStatus.textContent='Raumzuordnung aktuell nicht bestätigt. Keine alten Raumpunkte verfügbar.';
      return;
    }
    p.roomPanel.hidden=false;p.roomSelect.disabled=false;
    const choices=[['','Gesamte Zone · '+view.projection.rooms.length+' Räume']];
    for(const [key,choice] of view.choices){
      if(!choice.room&&!choice.count)continue;
      choices.push([key,choice.title+' · '+choice.count]);
    }
    const token=JSON.stringify(choices);
    if(p.roomOptions!==token){
      p.roomSelect.replaceChildren();
      for(const [key,title] of choices){
        const option=node(document,'option','',title);
        option.value=key;p.roomSelect.append(option);
      }
      p.roomOptions=token;
    }
    if(p.roomSelect.value!==roomChoice)p.roomSelect.value=roomChoice;
    const summary=roomWithdrawn?'Raumzuordnung geändert. Raum erneut auswählen.':brainRoomReading(view,roomChoice)+
      ' · Native Messwerte gemäß letzter Meldung; Sammelwerte beim Einlesen.';
    if(p.roomStatus.textContent!==summary)p.roomStatus.textContent=summary;
    const selected=view.choices.get(roomChoice)?.room;
    p.roomDetails.hidden=roomWithdrawn||!selected||typeof zoneTools?.openRoomModule!=='function';
    // No invented edge through an omitted point. Mention only a verified
    // current effect whose already admitted endpoints straddle the mask.
    const all=new Set(b.positions.map(x=>x.member_id)),mask=localMatches(b);
    const outside=new Set();
    if(roomChoice&&mask)for(const item of linksFor(b)){
      for(const effect of item.activeEffects??[]){
        if(effect.program!==item.program||!item.refs.includes(effect.target)||!reportedOn(item,effect.target))continue;
        const ids=[item.member,effect.target.member_id,effect.source_member_id].filter(k=>all.has(k));
        if(ids.some(k=>mask.has(k))&&ids.some(k=>!mask.has(k)))outside.add(item.id);
      }
    }
    const text=outside.size?'Belegter Wirkungspfad teilweise außerhalb des Ausschnitts · Alle Räume zeigen ('+outside.size+')':'';
    p.outside.hidden=!text;
    if(p.outside.textContent!==text)p.outside.textContent=text;
  }
  function refreshRoomCoverage(){
    if(!usable()||!element.isConnected)return false;
    for(const p of panels)syncRoomPanel(p,p.part?selection:focused);
    return true;
  }
  function updateTools(){
    // Textual, independently qualified incident marker only. No colour,
    // rule-effect network, placement, filter or camera state changes.
    syncHealthMarks();
    if(!panels.length)return;
    for(const p of panels){
      const b=p.part?selection:focused;
      updateReviewPanel(p,b);
      syncRoomPanel(p,b);
      const open=b?uncertain.get(b):bound.reduce((sum,{binding})=>sum+(uncertain.get(binding)??0),0);
      const group=p.part?segment?.device:focusDevice;
      const count=group&&b?group.members.filter(m=>localAdmitted(b,m.member_id)).length:0;
      const tally=(group&&b?(filtered()?count+' von '+group.members.length:count)+' im Gerät':
        b?(filtered()||roomChoice&&b===selection?(localMatches(b)?.size??'–')+' von ':'')+b.positions.length+' Punkte':
        (filtered()?bound.filter(({binding})=>matches(binding)?.size).length+' Zonen mit Treffern':'Alle Zonen'))+
        (filtered()&&open?' · '+open+' Zonenpunkte mit offenen Labels':'');
      if(p.count.textContent!==tally)p.count.textContent=tally;
      for(const btn of p.kinds)btn.setAttribute('aria-pressed',String(btn.dataset.kind===display.kind));
      for(const box of p.ticks)box.checked=display[box.dataset.display==='values'?noteKey(p.part||!!focused):box.dataset.display];
      p.kind.value=display.kind;p.label.value=display.label;
      if(p.search.value!==display.query)p.search.value=display.query;
      const id=p.part?segment?.selected():focusedMember?.member_id;
      const row=id&&detailsById.get(id);
      const text=row?pointText(row,noteDisplay(p.part||!!focused),true):'';
      if(p.info.textContent!==text)p.info.textContent=text;
      p.info.hidden=!text;
    }
    for(const {binding,shape_id} of bound){
      const b=zoneButtons.get(shape_id);
      if(!b)continue;
      const count=hitTotal(binding);
      const title=formatZone(binding.scope.zone_id)+(filtered()?' · '+(count??'offen'):'');
      if(title!==b.textContent)b.textContent=title;
      if(b.dataset){
        b.dataset.muted=String(count===0);
        b.dataset.started=String(!!started(binding));
        b.dataset.running=String(hasRun(binding));
        if(filtered())delete b.dataset.presence;
        else if(presence.has(binding))b.dataset.presence=presence.get(binding);
      }
    }
  }
  function applyDisplay(refresh=true){
    if(refresh){
      leaveRule();
      syncFilter();
    }
    visibleIds=localMatches(focused)??(filtered()&&focused?new Set():null);
    if(visibleIds&&focusDevice&&!focusDevice.members.some(m=>visibleIds.has(m.member_id))){
      focusDevice=null;focusedMember=null;mainAnchor=null;stop();
      pose={...regionPose(focused),rear:facing()};
    }
    if(focusedMember&&visibleIds&&!visibleIds.has(focusedMember.member_id))focusedMember=null;
    syncDevices();
    segment?.filter();
    caption();updateTools();draw();
  }
  function filterPanel(part){
    const box=node(document,'div','ps-brain-tools');
    const choices=node(document,'div','ps-brain-kinds');
    choices.setAttribute('role','group');choices.setAttribute('aria-label','Filtern');
    const kinds=[],ticks=[];
    for(const [key,title] of [['all','Alle'],['light','Licht'],['media_player','Medien'],['automation','Automationen']]){
      const b=button(document,title);b.dataset.kind=key;
      listen(b,'click',()=>{
        if(!usable())return;
        display.kind=key;
        if(key==='all'){display.label='';display.query='';}
        applyDisplay();
      });
      choices.append(b);kinds.push(b);
    }
    const more=node(document,'details','ps-brain-more');
    more.append(node(document,'summary','','Mehr'));
    const filters=node(document,'div','ps-point-filter');
    const kind=node(document,'select','ps-point-group');
    const search=node(document,'input','ps-point-query');
    const label=node(document,'select','ps-brain-label');
    const count=node(document,'output','ps-point-count');
    const roomPanel=node(document,'div','ps-brain-room ps-point-filter');
    roomPanel.setAttribute('role','group');roomPanel.setAttribute('aria-label','Raumfokus');
    roomPanel.setAttribute('style','flex:1 0 100%;min-width:0;margin-top:0');
    roomPanel.hidden=true;
    const roomSelect=node(document,'select','ps-brain-room-select');
    roomSelect.setAttribute('aria-label','Raum im Brain');
    const roomStatus=node(document,'small','ps-brain-room-status');
    roomStatus.setAttribute('style','grid-column:1/-1;overflow-wrap:anywhere');
    const roomDetails=button(document,'Raum-Anwesenheit ansehen');
    roomDetails.hidden=true;
    const outside=node(document,'small','ps-brain-room-outside');
    outside.setAttribute('style','grid-column:1/-1;overflow-wrap:anywhere');
    outside.hidden=true;
    roomPanel.append(roomSelect,roomStatus,roomDetails,outside);
    listen(roomSelect,'change',()=>{
      if(!usable()||roomPanel.hidden)return;
      const b=part?selection:focused,room=b===selection?roomsFor(b):null;
      if(!room||roomSelect.value&&!room.choices.has(roomSelect.value))return;
      chooseRoom(roomSelect.value,room);applyDisplay();
    });
    listen(roomDetails,'click',()=>{
      if(!usable()||roomWithdrawn||roomDetails.hidden||!roomDetails.isConnected)return;
      const b=part?selection:focused,view=b===selection?roomsFor(b):null;
      const room=view?.choices.get(roomChoice)?.room;
      if(room)zoneTools?.openRoomModule?.(room.scope,'presence',roomDetails);
    });
    const info=node(document,'small','ps-point-info');
    kind.setAttribute('aria-label','Gerätepunkte in der Region');
    label.setAttribute('aria-label','HA-Label');
    search.type='search';search.autocomplete='off';search.maxLength=180;
    search.setAttribute('aria-label','Punkte nach Name oder Entität filtern');
    search.placeholder='Name oder Entität';
    const add=(control,key,title)=>{
      const option=node(document,'option','',title);
      option.value=key;control.append(option);
    };
    const labels=new Map(),types=new Set();
    for(const data of regionRows.values())for(const row of data.values()){
      if(row.domain)types.add(row.domain);
      for(const source of ['entity','device'])for(const t of row.brainLabels?.[source]??[])labels.set(t.id,t.name);
    }
    const names={light:'Licht',switch:'Schalter',climate:'Klima',automation:'Automationen',
      scene:'Szenen',script:'Skripte',media_player:'Medien',sensor:'Messwerte',binary_sensor:'Zustände',
      cover:'Beschattung',camera:'Kameras',fan:'Lüfter',timer:'Timer',input_boolean:'Schalthelfer'};
    add(kind,'all','Alle Typen');add(kind,'links','Regelbezüge');
    for(const k of [...types].sort())add(kind,k,names[k]??k);
    add(label,'','Alle HA-Labels');
    add(label,'indirect','Ohne direktes Zonenlabel');
    const namesUsed=new Map();
    for(const name of labels.values())namesUsed.set(name,(namesUsed.get(name)??0)+1);
    for(const [key,title] of [...labels].sort((a,b)=>a[1].localeCompare(b[1],'de')))
      add(label,'id:'+key,namesUsed.get(title)>1?title+' · '+key:title);
    filters.append(kind,label,search);more.append(filters);
    for(const [control,key,event] of [[kind,'kind','change'],[label,'label','change'],[search,'query','input']]){
      listen(control,event,()=>{if(usable()){display[key]=control.value;applyDisplay();}});
    }
    const show=node(document,'details','ps-brain-show');
    show.append(node(document,'summary','','Einblenden'));
    for(const [key,title] of [['names','Namen'],['values','Messwerte'],['tags','HA-Labels'],['paths','Regelpfade'],['quick','Schnellsteuerung']]){
      const row=node(document,'label',''),tick=node(document,'input','');
      tick.type='checkbox';tick.dataset.display=key;tick.checked=display[key];
      row.append(tick,node(document,'span','',title));show.append(row);ticks.push(tick);
      listen(tick,'change',()=>{
        if(!usable())return;
        const prefKey=key==='values'?noteKey(part||!!focused):key;
        display[prefKey]=tick.checked;
        if(key==='values'&&notePreferences)notePreferences[prefKey]=tick.checked;
        if(key==='paths')leaveRule();
        if(key==='quick'){segment?.filter();caption();}
        updateTools();draw();
      });
    }
    // The disclosure height changes the canvas offset even when its own
    // width and height remain identical, so ResizeObserver need not fire.
    for(const fold of [more,show])listen(fold,'toggle',()=>{if(usable())draw();});
    const review=node(document,'details','ps-brain-more ps-brain-review');
    const reviewSummary=node(document,'summary','','Bestehende Regelhinweise');
    const reviewBody=node(document,'div','ps-segment-choices');
    review.append(reviewSummary,reviewBody);review.hidden=true;
    listen(review,'toggle',()=>{if(usable())draw();});
    box.append(choices,roomPanel,more,show,count,info,review);
    panels.push({part,kind,search,label,count,kinds,ticks,info,review,reviewSummary,reviewBody,reviewBasis:undefined,
      roomPanel,roomSelect,roomStatus,roomDetails,outside,roomOptions:null});
    return box;
  }
  function mountFilters(tools){
    display=tools?.brainDisplay??{};
    for(const [key,value] of Object.entries(defaults))if(typeof display[key]!==typeof value)display[key]=value;
    notePreferences=tools?.brainValuePreferences??null;
    for(const key of ['values','zoneValues'])if(typeof notePreferences?.[key]==='boolean')display[key]=notePreferences[key];
    for(const {binding} of bound){
      const inv=tools?.regionInventory?.(binding.scope);
      const rows=binding===selection?detailsById:new Map((inv?.rows??[]).map(row=>[row.member_id,row]));
      if(binding!==selection&&(!inv||!['zone_id','revision','snapshot_id'].every(k=>inv.scope?.[k]===binding.scope[k])))continue;
      if(binding.positions.every(p=>rows.get(p.member_id)?.snapshot_id===binding.scope.snapshot_id))regionRows.set(binding,rows);
    }
    syncFilter();
    const toolbar=filterPanel(false);
    if(surface.insertBefore)surface.insertBefore(toolbar,readout);else surface.append(toolbar);
    updateTools();
  }
  function bindPointFilter(){
    if(!anatomy)return;
    visibleIds=localMatches(focused)??(filtered()?new Set():null);
    updateTools();
  }
  const regionNames=new Map(bound.map(({shape_id,binding})=>[shape_id,formatZone(binding.scope.zone_id)]));
  const markFor=key=>brainMemberMark(key,memberName(key),
    focused&&focused===selection?detailsById.get(key):null,focused?.scope.snapshot_id);
  let currentTip=null;
  function tip(content){
    if(!hover)return;
    currentTip=content;
    const text=typeof content==='function'?content():content;
    const value=text||(focusedMember?markFor(focusedMember.member_id).text:'');
    hover.hidden=!value;hover.textContent=value;
  }
  function paintMarks(){
    const depth=focused?(focusDevice?'device':expandedZone()?'entities':'key'):'overview';
    if(element.dataset.detail!==depth){
      element.dataset.detail=depth;
      syncDevices();
    }
    const labels=brainRegionNames(frame,atlas,regionNames,focused||returning,orbit.zoom);
    const labelHeight=Math.ceil(labels.length/2)*26;
    const spread=labels.length?Math.max(1,labelHeight/Math.max(1,canvas.clientHeight)):1;
    const overflow=spread>1?'auto':'hidden';
    if(marks.style.overflowY!==overflow)marks.style.overflowY=overflow;
    const rect=focused&&canvas.getBoundingClientRect?.();
    const layer=rect&&currentLayer();
    const icons=rect?brainIconPositions(frame,layer.markers,rect.width,rect.height,layer.large,layer.deviceMarkers,layer.starred):[];
    paintedIcons=icons;
    if(!focusedMember)pointAction(primary,null,[],canvas,null);
    if(!focused)placeNotes(canvas,[],[],null,false,null);
    if(focused&&!focused.captions.length&&!linksFor(focused).length){
      legend.hidden=!layer?.siblings.length;
      if(!legend.hidden)legend.textContent='Feine Linien verbinden die Entitäten mit ihrem Gerät. Wähle den Mittelpunkt für die Geräteansicht.';
    }
    let used=0;
    function put(cls,text,left,top){
      let mark=marks.children[used++];
      if(!mark){mark=node(document,'span',cls);marks.append(mark);}
      mark.className=cls;
      if(cls!=='ps-brain-symbol'){
        mark.style.transform='';
        delete mark.dataset.symbol;
        if(mark.textContent!==text)mark.textContent=text;
      }
      mark.style.left=left;mark.style.top=top+'%';
      return mark;
    }
    for(const {name,shape,color,side,top} of labels){
      const count=hitTotal(byID.get(shape));
      const label=put('ps-brain-key',filtered()?name+' · '+(count??'–'):name,side==='left'?'0':'auto',top*spread);
      label.style.right=side==='right'?'0':'auto';
      label.style.setProperty('--swatch',color);
      delete label.dataset.favorite;delete label.dataset.large;delete label.dataset.power;delete label.dataset.operable;
      label.dataset.regionKey=shape;label.dataset.muted=String(count===0);
      if(filtered())delete label.dataset.presence;
      else label.dataset.presence=presence.get(byID.get(shape))??'unknown';
      label.dataset.started=String(!!started(byID.get(shape)));
      label.dataset.running=String(hasRun(byID.get(shape)));
      label.dataset.pulse=String(!!visiblePulse(byID.get(shape)));
    }
    const byMember=new Map(linksFor(focused).map(rule=>[rule.member,rule]));
    for(const {id,x,y,large,radius,starred} of icons){
      const mark=put('ps-brain-symbol',visibleGroup(id)?'◈':markFor(id).icon,x*100+'%',y*100);
      mark.dataset.large=String(large);
      mark.dataset.favorite=String(!!starred);
      mark.style.transform=radius&&radius!==hitRadius(large)?'translate(-50%,-50%) scale('+radius/hitRadius(large)+')':'';
      mark.style.right='auto';
      delete mark.dataset.regionKey;delete mark.dataset.presence;
      const info=brainPointInfo(id,visibleGroup(id),detailsById,focused?.scope.snapshot_id,visibleIds);
      describePoint(mark,info);
      const kind=info.domain??'device';
      if(mark.dataset.symbol!==kind){
        mark.dataset.symbol=kind;
        if(!deviceSymbol(mark,kind,true))mark.textContent=info.domain==='device'?'◈':markFor(id).icon;
      }
      const rule=byMember.get(id);
      mark.dataset.pulse=String(!!rule&&visiblePulse(focused)?.id===rule.id);
      mark.dataset.started=String(!!rule?.revision&&recent.get(rule.id)?.revision===rule.revision);
      mark.dataset.running=String(scriptActive(detailsById.get(id),focused?.scope.snapshot_id)||
        !!rule?.revision&&running.get(rule.id)?.revision===rule.revision);
    }
    while(marks.children.length>used)marks.lastElementChild.remove();
  }
  // Pointer events stay on the canvas so even a drag starting over text
  // reaches orbitTools. A tap on a name uses its own exact mapped zone.
  function labelAt(event){
    for(const mark of marks.children){
      if(!mark.dataset.regionKey)continue;
      const r=mark.getBoundingClientRect();
      if(event.clientX>=r.left&&event.clientX<=r.right&&event.clientY>=r.top&&event.clientY<=r.bottom)
        return mark.dataset.regionKey;
    }
    return null;
  }
  // A filtered marker may project over a different fold. Use the actual
  // drawn centre before the mesh, and never redirect a tie to another zone.
  const overviewHits=[];
  function pointRegion(x,y){
    if(!filtered())return null;
    const rect=canvas.getBoundingClientRect();
    let best=Infinity,hit=null;
    for(const point of overviewHits){
      const d=((point.x-x)*rect.width/2)**2+((point.y-y)*rect.height/2)**2;
      if(d>point.radius**2)continue;
      if(d<best-1e-6){best=d;hit=point.shape;}
      else if(Math.abs(d-best)<1e-6&&hit!==point.shape)hit=false;
    }
    return hit;
  }
  function hitRegion(event,x,y){
    const shape=labelAt(event)??pointRegion(x,y)??corticalHit(atlas,frame,x,y);
    return !filtered()||matches(byID.get(shape))?.size?shape:null;
  }
  // Fit the intact atlas more compactly, with one frame for drawing and picking.
  // A three-quarter overview exposes both hemispheres instead of letting
  // a single large lateral region fill most of the opening view. Reuse the
  // same camera tween to settle on the local side when a zone opens.
  const wide={target:[0,0,0],radius:1.68,rear:-.47};
  const facing=()=>focused?Number(region(focused).center[2]<0):wide.rear;
  const regionPose=b=>{
    const row=region(b);
    return row?{target:row.center,radius:Math.max(...row.extent)*.54}:
      poseOf(b.slot.geometry.bounds,b.slot.geometry.center);
  };
  let focusedMember=null,pose=focused?poseOf(focused.slot.geometry.bounds,focused.slot.geometry.center):fullPose;
  let frame=brainCameraFrame(pose,640/420);
  liveStatus='rendered';
  const usable=()=>!disposed&&liveStatus==='rendered';
  const viewLevel=(binding,device,member)=>member?'member':device?'device':binding?'zone':'full';
  // Existing sliders receive the owner's reading directly and own any draft.
  function syncDimmer(input,action,host,part,selected,change){
    if(!action?.dim||(change&&(change.state!=='on'||!Number.isInteger(change.brightnessPct)))){
      input?.parentElement?.remove();
      return null;
    }
    return input??action.dim(host,part,selected);
  }
  function showPrimary(change){
    if(!primary)return;
    const action=!display.quick?null:change?change.action:focusedMember&&focused===selection&&chosenAction?.(focusedMember.member_id);
    action?.bindPress?.(primary);
    primary.hidden=!action;
    const id=action?.dim?focusedMember.member_id:null;
    if(levelMember!==id){
      levelInput?.parentElement?.remove();
      levelMember=id;levelInput=null;
    }
    levelInput=syncDimmer(levelInput,action,openCard.parentElement,'brain-brightness',
      ()=>usable()&&focused===selection?focusedMember?.member_id:null,change);
    primary.textContent=action?action.title+' · '+memberName(focusedMember.member_id):'';
    primary.setAttribute('aria-label',primary.textContent);
    const member=display.quick&&focused===selection&&focusedMember&&currentMember(focusedMember.member_id)?focusedMember.member_id:null;
    if(volumeMember!==member){
      volumeControl?.box.remove();volumeControl=null;volumeMember=member;
    }
    if(member&&!volumeControl)volumeControl=zoneTools?.volume?.(member,openCard.parentElement,'brain-volume',
      ()=>usable()&&focused===selection?focusedMember?.member_id:null);
    if(change)volumeControl?.refresh();
  }
  // Keep the latest labels on this selection, separate from the supplied graph.
  const stepLabels=new Map(),pathTexts=new Map();
  function refreshReadings(changes,labelsByRule){
    if(!usable()||!element.isConnected||!selection||!(changes instanceof Map))return false;
    const updated=new Set();
    if(labelsByRule instanceof Map&&labelsByRule.size)for(const {rule} of selection.captions){
      const entry=labelsByRule.get(rule.rule_id);
      if(updated.has(rule)||entry?.revision!==rule.rule_revision||!(entry.nodes instanceof Map))continue;
      const labels=stepLabels.get(rule)??new Map();
      for(const step of rule.nodes){
        const value=entry.nodes.get(step.node_id);
        if(!displayText(value))continue;
        labels.set(step.node_id,textStep({...step,label:value})??value);
        updated.add(rule);
      }
      if(updated.has(rule))stepLabels.set(rule,labels);
    }
    if(updated.size)for(const [path,write] of pathTexts){
      if(updated.has(path.rule))write(stepLabels.get(path.rule));
    }
    if(!changes.size)return updated.size>0;
    const snapshot=selection.scope.snapshot_id,changed=new Map(),groups=new Set();
    for(const {member_id:id} of selection.positions){
      const value=changes.get(id),row=detailsById.get(id);
      if(!displayText(value?.text)||row?.member_id!==id||row.snapshot_id!==snapshot||
         (!binarySignals.has(row.domain)&&row.domain!=='script'&&row.domain!=='input_number'&&row.domain!=='timer'&&
          row.domain!=='media_player'&&!(row.domain==='sensor'&&value.metric===true)))continue;
      const action=chosenAction?.(id);
      detailsById.set(id,{...row,state:value.state,status:value.text,brainTime:value.brainTime??null,quickTitle:action?.title??null,
        volume:zoneTools?.volumeAvailable?.(id)===true});
      changed.set(id,{action,state:value.state,brightnessPct:value.brightnessPct});
      const group=deviceByMember.get(id);
      if(group)groups.add(group);
    }
    if(!changed.size)return updated.size>0;
    segment?.updateRows(changed);
    updateTools();
    if(focused===selection){
      for(const id of changed.keys()){
        const b=memberButtons.get(id);
        if(!b)continue;
        labelPoint(b,memberName(id),brainPointInfo(id,null,detailsById,snapshot));
        b.setAttribute('aria-description',markFor(id).text);
      }
      for(const group of groups){
        const b=deviceButtons.get(group);
        const member=group.members.find(m=>changed.has(m.member_id));
        if(b&&member&&!b.hidden)showDevice(group,b);
      }
      if(focusedMember&&changed.has(focusedMember.member_id))showPrimary(changed.get(focusedMember.member_id));
      if(!hover.hidden)tip(currentTip);
    }
    // No camera transition, activation, simulated step or change to rule starts.
    if(focused===selection||(!focused&&segment&&(!observer||!overview())))draw();
    return true;
  }
  function caption(){
    const current=prepared.selectedScope?'Aktuelle Auswahl: '+formatZone(prepared.selectedScope.zone_id)+'. ':
      'Keine aktuelle Zonenauswahl bereitgestellt. ';
    status.textContent=current+(focused?'Räumliche Inspektion: '+formatZone(focused.scope.zone_id)+
      (focusedMember?' · '+memberName(focusedMember.member_id):'')+'. ':'Gesamtansicht. ')+
      prepared.mappedCount+' von 13 Designvolumen zugeordnet. '+
      (13-prepared.mappedCount)+' nicht zugeordnet und nicht auswählbar.';
    back.textContent=focusedMember&&focusDevice?'Zum Gerät':focusedMember||focusDevice?'Zur Zonenansicht':'Zur Gesamtansicht';
    back.disabled=focused===null;
    if(anatomy){
      const selected=focused??selection;
      const label=selected?formatZone(selected.scope.zone_id):null;
      regionTitle.textContent=brainRegionTitle(selected,prepared.selectedScope,formatZone);
      labelPresence(regionPresence,selected);
      regionButton.textContent=selected?(focused?'Gesamtes Gehirn':'Region erkunden'):'Brain anordnen';
      openCard.hidden=!focusedMember;
      const localMember=focusedMember&&focused===selection&&currentMember(focusedMember.member_id);
      const favorite=localMember?focusedMember.member_id:null;
      if(zoneTools?.pin&&pinnedMember!==favorite){
        pinButton?.remove();pinnedMember=favorite;
        pinButton=favorite?zoneTools.pin(openCard.parentElement,favorite,
          ()=>usable()&&focused===selection&&focusedMember?.member_id===favorite):null;
      }
      if(originalButton){
        originalButton.hidden=!localMember;
        originalButton.dataset.brainOriginal=localMember?focusedMember.member_id:'';
      }
      if(moreButton)moreButton.hidden=!localMember||!zoneTools.more?.(focusedMember.member_id);
      showPrimary();
      openCard.textContent=focusedMember?'Gerätekarte · '+memberName(focusedMember.member_id):'';
      readout.textContent='Gehirn'+(focused?'  ›  '+label:!selection&&prepared.selectedScope?'  ›  '+regionTitle.textContent:'')+(focusDevice?'  ›  '+focusDevice.label:'')+(focusedMember?'  ›  '+memberName(focusedMember.member_id):'');
      status.textContent=atlas?prepared.mappedCount+' von '+prepared.scene.zones.length+' Zonen mit eigener Region'+
        (prepared.mappedCount?' · Zum Drehen ziehen. Über einer Region hineinzoomen. Herauszoomen führt zurück. Zwei Finger oder Mausrad verwenden.':' · Ordne zuerst deine Zonen unter „Brain anordnen“ zu.'):
        'Das Gehirnmodell wird geladen …';
      legend.textContent=signalLegend+' '+(focused?
        'Feine violettgraue Linien: gleiches Gerät. Regelpunkte: Türkis aktiviert, Grau deaktiviert, Weiß unklar. Gestrichelte Bezüge sind konfiguriert; helle Striche historisch; türkise Punkte markieren eine aktuell belegte Beziehung. Helle Punkte und Ring: gemeinsamer HA-Auslöser. Violett: Simulation.':
        (denseOverview?'Dezente':'Gestrichelte')+' Linien zeigen konfigurierte Bezüge. Weitere Schritte findest du im Segment.');
      legend.hidden=focused?!focused.captions.length&&!linksFor(focused).length:
        !bound.some(s=>linksFor(s.binding).length);
      if(filtered()&&!focused){
        legend.hidden=false;
        legend.textContent=signalLegend+' Der Filter zeigt passende Entitäten, auch ohne Regel.';
      }
      back.hidden=!focused;
      if(whole)whole.hidden=!focusDevice;
      tip();
      element.dataset.level=viewLevel(focused,focusDevice,focusedMember);
      if(focusDevice)element.dataset.selectedDevice=focusDevice.device_id;else delete element.dataset.selectedDevice;
    }
    updateTools();
    for(const [shape,b] of zoneButtons)b.setAttribute('aria-pressed',String(focused?.slot.shape_id===shape));
    for(const [key,b] of memberButtons)b.setAttribute('aria-pressed',String(focusedMember?.member_id===key));
  }
  function signal(kind,binding,p=null){
    if(!usable()||onIntent===null)return;
    const intent=freeze({kind,scope:binding.scope,shape_id:binding.slot.shape_id,
      ...(p?{member_id:p.member_id}:{})});
    try{onIntent(intent);}catch{if(usable())status.textContent+=' Auswahlhinweis konnte nicht übergeben werden.';}
  }
  let measured=null;
  const overview=()=>anatomy&&element.dataset?.overview==='true';
  const sizeKey=r=>[r.width,r.height,win?.devicePixelRatio,overview()].join('|');
  function resized(){
    const rect=canvas.getBoundingClientRect?.();
    const dpr=Math.max(1,Math.min(3,Number(win?.devicePixelRatio)||1));
    if(rect?.width>0&&rect?.height>0){
      const w=Math.min(4096,Math.max(1,Math.round(rect.width*dpr)));
      const h=Math.min(4096,Math.max(1,Math.round(rect.height*dpr)));
      measured=sizeKey(rect);
      if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
    }
  }
  let thumbnail=null;
  function paintAtlas(){
    const aspect=canvas.width/canvas.height;
    // Returning to a zone must not inherit another region's camera focus.
    const segmentOnly=element.dataset.surface==='segment';
    const selected=segmentOnly?selection:focused??selection;
    gl.disable(gl.CULL_FACE);gl.disable(gl.BLEND);
    gl.depthMask(true);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
    gl.clearColor(0,0,0,0);gl.clearDepth(1);
    const clear=()=>gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    // In the app only one of the two projections is visible at a time.
    if(selected&&segment&&element.dataset.surface!=='full'&&(!observer||!overview())){
      const row=region(selected),w=Math.min(canvas.width,buffer.width),h=Math.min(canvas.height,buffer.height);
      const rear=row.center[2]<0?1:0;
      const camera=selected===selection?segment.camera:null;
      const direction=camera?.direction(rear)??orbit.direction(rear),zoom=camera?.zoom??1;
      const s=Math.min(buffer.width/w,buffer.height/h);
      const x=(buffer.width-w*s)/2,y=(buffer.height-h*s)/2,width=w*s,height=h*s;
      gl.viewport(0,0,w,h);
      const capture=(heading,scale,focus=null)=>{
        // A canvas readback forces a GL flush. Keep the surface when only
        // readings change. Repaint live markers
        // and pick coordinates every time and never cache a pulse.
        const tone=illuminate(selected,row.rgb);
        const signature=focus||visiblePulse(selected)?null:[row.shape,w,h,scale,...heading,...tone].join('|');
        if(signature&&thumbnail?.key===signature)return thumbnail.frame;
        clear();
        const view=brainCameraFrame(focus?aimAt(devicePose(focus,selected),focus,scale,segment.anchor):regionPose(selected),w/h,heading,scale,row);
        gpu.frame(view);
        gpu.draw(row.buffer,gl.TRIANGLES,tone,1,1);
        bufferContext.clearRect(0,0,buffer.width,buffer.height);
        bufferContext.drawImage(canvas,0,canvas.height-h,w,h,x,y,width,height);
        thumbnail=signature?{key:signature,frame:view}:null;
        return view;
      };
      // The embedded canvas copies this frame and picks against the very same projection.
      const device=camera&&segment.device;
      paintSegment(selected,{frame:capture(direction,zoom,device),x,y,width,height});
    }
    if(segmentOnly){
      if(gl.getError()!==gl.NO_ERROR)throw Error('Anatomie');
      return;
    }
    gl.viewport(0,0,canvas.width,canvas.height);clear();
    frame=brainCameraFrame(aimAt(pose,focusDevice,orbit.zoom,mainAnchor),aspect,orbit.direction(pose.rear),orbit.zoom,region(focused));
    gpu.frame(frame);
    overviewHits.length=0;
    mainPicker?.begin(frame);
    paintMarks();
    for(const row of atlas){
      if(focused&&row!==region(focused))continue;
      const attached=byID.get(row.shape);
      const rgb=!attached?NEUTRAL:illuminate(attached,row.shape===hovered?row.rgb.map(x=>Math.min(1,x*1.3+.06)):row.rgb);
      gpu.draw(row.buffer,gl.TRIANGLES,rgb,1,1);
    }
    const dpr=Math.max(1,Math.min(3,Number(win?.devicePixelRatio)||1));
    const draw=(vertices,rgb,size,alpha=1)=>{
      if(vertices.length)gpu.dynamic(vertices,size?gl.POINTS:gl.LINES,rgb,size?size*dpr:1,alpha);
    };
    const membership=(n,dense=false)=>{
      draw(n.dim,[.56,.64,.76],0,dense ? .24 : 1);
      draw(n.lines,[.42,.82,.87],0,dense ? .25 : 1);
    };
    const rulePoints=(n,radius,alpha=1)=>{
      draw(n.off,[.58,.63,.7],radius,alpha);draw(n.unknown,[1,1,1],radius,alpha);
      draw(n.ready,[.21,1,.81],radius,alpha);
    };
    const handoverLinks=n=>{
      for(const [vertices,rgb,width] of [[n.dimHandoverLinks,[.64,.70,.78],1.05],[n.handoverLinks,[.84,.91,1],1.3]]){
        if(!vertices.length)continue;
        const strip=brainStroke(frame,vertices,canvas.width,canvas.height,width*dpr);
        if(strip.length)gpu.dynamic(strip,gl.TRIANGLES,rgb);
      }
    };
    const signalLinks=(n,binding)=>{
      for(const {points:vertices,rgb:tint,width} of brainSignalStrokes(n,pulseRemaining(binding))){
        for(const [pixels,rgb] of [[width+1.25,[.03,.11,.19]],[width,tint]]){
          const strip=brainStroke(frame,vertices,canvas.width,canvas.height,pixels*dpr);
          if(strip.length)gpu.dynamic(strip,gl.TRIANGLES,rgb);
        }
      }
    };
    const signalPoints=(n,radius,binding)=>{
      if(n.flashPoint){
        const t=pulseRemaining(binding)/1200;
        if(t>0)draw([n.flashPoint],[1,.65+.28*t,.28],radius+10+15*t);
      }
      draw(n.junctionPoints,[.96,.97,1],radius===6?15:38);
      draw(n.lit,[.45,1,.56],radius===6?11:31);
      draw(n.running,[.28,.64,1],radius+17);
      draw(n.scripts,[.28,.64,1],radius+13);
      draw(n.starts,[1,.74,.15],radius+10);
    };
    if(!focused){
      // Every zone supplies its own rule and member set, including shared
      // device IDs. Do not join two rooms by display name or fabricate edges.
      gl.disable(gl.DEPTH_TEST);
      if(denseOverview){
        gl.enable(gl.BLEND);
        if(gl.blendFuncSeparate)gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
        else gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      }
      const signals=[];
      let shown=0;
      for(const {binding} of bound){
        const links=linksFor(binding);
        if(!filtered()&&(!display.paths||!links.length))continue;
        const positions=filtered()?pointsFor(binding).filter(p=>admitted(binding,p.member_id)):pointsFor(binding);
        if(!positions.length)continue;
        if(filtered()){
          const idle=[],active=[],size=positions.length>40?5:7;
          for(const point of positions){
            const on=activeMatches.get(binding)?.has(point.member_id);
            (on?active:idle).push(point.position);
            const at=screenPoint(frame,point.position);
            if(at)overviewHits.push({...at,shape:binding.slot.shape_id,radius:(size+(on?3:0))/2});
          }
          draw(idle,[.82,.94,1],size);
          draw(active,[.45,1,.56],size+3);
        }
        if(!links.length||!display.paths&&!filtered())continue;
        // Paths are optional. Rule starts still belong to the matching
        // automation point, never to all its configured targets.
        const n=brainRuleNetwork(links,positions,recent,running,visiblePulse(binding),
          display.paths?mainPicker?.collect(binding):null);
        if(!display.paths){
          if(n.running.length||n.starts.length)signalPoints({...n,lit:[],scripts:[],junctionPoints:[]},6,binding);
          continue;
        }
        membership(n,denseOverview);
        if(!filtered())draw(n.targets,[.86,.95,1],denseOverview?2:3,denseOverview ? .4 : 1);
        rulePoints(n,denseOverview?4:6,denseOverview ? .68 : 1);
        if(n.running.length||n.starts.length||n.lit.length||n.scripts.length||n.junctionPoints.length||n.runLinks.length)signals.push({n,binding});
        shown++;
      }
      if(denseOverview)gl.disable(gl.BLEND);
      // A later zone's configured links must never cover a live indication.
      for(const {n} of signals)handoverLinks(n);
      for(const {n,binding} of signals)signalLinks(n,binding);
      for(const {n,binding} of signals)signalPoints(n,6,binding);
      element.dataset.networkZones=String(shown);
      gl.enable(gl.DEPTH_TEST);
    }
    if(focused){
      const layer=currentLayer(),{markers:points,links}=layer;
      const {lines:siblings,centres}=brainDeviceSpokes(layer,paintedIcons,frame,focusDevice);
      paintedCentres=centres;
      if(focusedMember)pointAction(primary,focusedMember.member_id,paintedIcons,canvas,canvas.getBoundingClientRect?.());
      placeNotes(canvas,paintedIcons,centres,focusedMember?.member_id,!focusDevice&&!expandedZone(),primary);
      const placed=new Map(links.map(p=>[p.descriptor.member_id,p.position]));
      // Use the same isolated volume as the embedded segment behind the network.
      gl.disable(gl.DEPTH_TEST);gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      gpu.draw(shade,gl.TRIANGLES,[.025,.06,.12],Math.min(.62,.23+orbit.zoom*.07+(focusedMember ? .08 : 0)),-1);
      gl.disable(gl.BLEND);
      // A start identifies the automation, not the branch taken. Only
      // complete, editor-owned linear rules receive a highlighted route.
      if(siblings.length){
        const strip=brainStroke(frame,siblings,canvas.width,canvas.height,1.15*dpr);
        if(strip.length)gpu.dynamic(strip,gl.TRIANGLES,[.80,.76,1]);
        const centres3d=centres.map(c=>c.position);
        draw(centres3d,[.84,.81,1],10);
        draw(centres3d,[.09,.13,.24],5);
      }
      const controls=new Map(linksFor(focused).map(r=>[r.id,r]));
      const routes=new Map();
      for(const [id,item] of controls){
        const run=running.get(id),start=recent.get(id);
        if((run||start)&&simpleRoute(item)){
          if(run?.revision===item.revision&&run.current===1)routes.set(id,[.49,.79,1]);
          else if(start?.revision===item.revision&&item.program.recipe&&!item.program.recipe.music_script)
            routes.set(id,[1,.76,.20]);
        }
      }
      const color=path=>{
        const rule=controls.get(path.rule.rule_id);
        if(rule?.revision===path.rule.rule_revision&&routes.has(rule.id)&&path.status==='configured')return routes.get(rule.id);
        return rule?.state==='off'?[.59,.66,.72]:PATH_STYLE[path.status].rgb;
      };
      const collect=mainPicker?.collect(focused);
      const line=drawBrainRulePaths({focused:display.paths?focused:{...focused,captions:[]},placed,programMember,color,gpu,gl,
        onPath:(path,a,b)=>{
          const rule=controls.get(path.rule.rule_id);
          if(rule?.revision===path.rule.rule_revision)collect?.(rule,a,b,path.edge.edge_id);
        },
        rehearsal:exampleNote&&display.paths?rehearsal:null,dpr:Math.min(3,Number(win?.devicePixelRatio)||1)});
      if(exampleNote){
        exampleNote.hidden=!rehearsal||!display.paths;
        if(exampleNote.textContent!==line)exampleNote.textContent=line;
      }
      const n=brainRuleNetwork(display.paths?linksFor(focused):[],links,recent,running,visiblePulse(focused),collect),radius=links.length>80?11:17;
      membership(n);handoverLinks(n);signalLinks(n,focused);rulePoints(n,radius);signalPoints(n,radius,focused);
      for(const [eid] of recent){
        const point=placed.get(programMember(eid));
        if(point)gpu.dynamic([point],gl.POINTS,[1,.76,.2],26*Math.min(3,Number(win?.devicePixelRatio)||1));
      }
      gl.enable(gl.DEPTH_TEST);gl.clear(gl.DEPTH_BUFFER_BIT);
      const ruleNodes=new Set(linksFor(focused).map(r=>r.member));
      const ordinary=[],primaryPoints=[],compact=[];
      let highlighted=null;
      for(const icon of paintedIcons){
        const at=placed.get(icon.id);
        if(!at)continue;
        if(icon.id===focusedMember?.member_id)highlighted=at;
        else if(!ruleNodes.has(icon.id))(icon.radius<hitRadius(icon.large)?compact:icon.large?primaryPoints:ordinary).push(at);
      }
      if(compact.length)gpu.dynamic(compact,gl.POINTS,[.34,.98,.89],5*dpr);
      if(primaryPoints.length)gpu.dynamic(primaryPoints,gl.POINTS,[.38,1,.92],24*dpr);
      if(ordinary.length)gpu.dynamic(ordinary,gl.POINTS,[.34,.98,.89],(points.length>80?6:points.length>24?10:15)*dpr);
      if(highlighted)gpu.dynamic([highlighted],gl.POINTS,[1,.72,.24],26*dpr);
    }
    mainPicker?.finish();
    if(gl.getError()!==gl.NO_ERROR)throw Error('Anatomie');
  }
  let shade;
  function draw(){
    if(!usable()||anatomy&&(!atlas||element.dataset.surface==='none'))return;
    try{
      resized();
      if(anatomy){paintAtlas();return;}
      frame=brainCameraFrame(pose,canvas.width/canvas.height);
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
    returning=anatomy&&!focused;
    if(orbit){
      // Start at the current effective camera distance even when the last gesture zoomed in.
      const factor=orbit.center();
      pose=aimAt(pose,focusDevice,factor,mainAnchor);
      mainAnchor=null;
      if(factor!==1)pose={...pose,radius:pose.radius/factor};
      target={...target,rear:facing()};
    }
    if(prefReduced(win,reducedMotion)||typeof win?.requestAnimationFrame!=='function'||
       typeof win?.cancelAnimationFrame!=='function'){
      returning=false;pose=target;draw();return;
    }
    const start=pose;let began=null,progress=0;
    const tick=now=>{
      if(!usable())return;animation=null;
      if(began===null)began=now;
      // Keep intermediate views when an expensive WebGL frame consumes the entire tween.
      const ceiling=anatomy?Math.min(1,progress+.25):1;
      const t=Math.max(progress,Math.min(ceiling,(now-began)/320)),ease=t*t*(3-2*t);
      progress=t;
      if(t===1)returning=false;
      pose={target:lerp(start.target,target.target,ease),
        rear:interpolateSide(start.rear??0,target.rear??0,ease),
        radius:t===1?target.radius:start.radius*Math.pow(target.radius/start.radius,ease)};
      draw();if(t<1&&usable())animation=win.requestAnimationFrame(tick);
    };
    animation=win.requestAnimationFrame(tick);
  }
  function refreshDetails(){
    for(const cleanup of memberCleanups.splice(0))cleanup();
    for(const b of memberButtons.values())allButtons.delete(b);
    for(const b of deviceButtons.values())allButtons.delete(b);
    deviceButtons.clear();pathJumps.clear();
    rehearsal=null;
    if(exampleNote){exampleNote.hidden=true;exampleNote.textContent='';}
    visibleIds=null;
    memberList.textContent='';paths.textContent='';memberButtons.clear();captions.clear();pathTexts.clear();
    paths.setAttribute('aria-label',focused?.captions.some(path=>!path.drawn)?
      'Bestehende Regelbeziehungen der Zone':'Räumlich darstellbare bestehende Regelbeziehungen');
    if(!focused){caption();updateTools();return;}
    const groupMode=anatomy&&focused===selection&&deviceByMember.size;
    memberList.append(node(document,'p','ps-brain-3d__placed-count',
      groupMode?'Ab 120 % erscheinen einzelne Entitäten. Außerhalb des Bilds erreichst du sie über die Liste.':
      anatomy?(focused.positions.length?focused.positions.length+' Gerätepunkte · Wähle einen Punkt oder Namen für die Detailansicht.':
        'Für diese Zone sind keine Gerätepunkte eingeblendet.'):
        focused.positions.length+' ausdrückliche Positionen; nicht platzierte Mitglieder bleiben ohne Marker.'));
    // Keep devices together above the loose entities, regardless of how
    // registry rows were ordered. Point coordinates and IDs are unchanged.
    const ordered=groupMode?[...focused.positions].sort((a,b)=>
      Number(deviceByMember.has(b.member_id))-Number(deviceByMember.has(a.member_id))):focused.positions;
    for(const p of ordered){
      const group=groupMode&&deviceByMember.get(p.member_id);
      if(group&&!deviceButtons.has(group)){
        const control=button(document,'');
        showDevice(group,control);
        allButtons.add(control);deviceButtons.set(group,control);control.dataset.brainDevice=group.device_id;
        control.title=group.label+' · '+group.device_id;
        listen(control,'click',()=>inspectDevice(group),memberCleanups);
        listen(control,'focus',()=>tip(()=>markerCaption(group.members.find(m=>!visibleIds||visibleIds.has(m.member_id))?.member_id??p.member_id)),memberCleanups);
        listen(control,'blur',()=>tip(),memberCleanups);
        memberList.append(control);
      }
      const b=button(document,memberName(p.member_id));allButtons.add(b);memberButtons.set(p.member_id,b);
      b.setAttribute('data-brain-member',p.member_id);
      if(anatomy){
        const {icon,text}=markFor(p.member_id);
        const info=brainPointInfo(p.member_id,null,detailsById,focused.scope.snapshot_id);
        labelPoint(b,memberName(p.member_id),info);
        if(info.domain!=='automation'&&!deviceSymbol(b,info.domain))b.dataset.brainIcon=icon;
        b.setAttribute('aria-description',text);
        listen(b,'focus',()=>tip(()=>markFor(p.member_id).text),memberCleanups);
        listen(b,'blur',()=>tip(),memberCleanups);
      }
      memberList.append(b);listen(b,'click',()=>inspectMember(p),memberCleanups);
    }
    // Keep the direct rule action and HA run badge visible. Long sets
    // expose the individual edges on demand without dropping any steps.
    const ruleTitles=brainRuleTitles(focused,linksFor(focused),memberName);
    const sections=new Map();
    if(anatomy&&focused.captions.length>6){
      for(const {rule} of focused.captions){
        if(!sections.has(rule.rule_id))sections.set(rule.rule_id,{count:0});
        sections.get(rule.rule_id).count++;
      }
    }
    for(const path of focused.captions){
      const section=sections.get(path.rule.rule_id);
      if(anatomy&&!captions.has(path.rule.rule_id)){
        const id=path.rule.rule_id;
        const ruleTitle=ruleTitles.get(id);
        const b=button(document,'Regel öffnen · '+ruleTitle);
        const info=node(document,'span','ps-next-run');
        runCaption(id,info);
        b.dataset.ruleJump=id;captions.set(id,info);paths.append(b,info);
        if(focused===selection&&zoneTools?.helpers&&zoneTools?.openHelper){
          const rev=path.rule.rule_revision;
          for(const {row,label} of zoneTools.helpers(id,rev)){
            const jump=button(document,'Zum Helfer · '+label);
            jump.dataset.brainHelper=row.entity_id;jump.dataset.helperRule=id;
            jump.title=row.entity_id;
            jump.setAttribute('aria-label',jump.textContent+' · '+ruleTitle+' · '+row.entity_id);
            paths.append(jump);
            listen(jump,'click',()=>{
              if(usable()&&jump.isConnected&&focused===selection)
                zoneTools.openHelper(id,rev,row,jump);
            },memberCleanups);
          }
        }
        if(section){
          section.group=node(document,'details','ps-brain-flow');
          const caption=node(document,'summary','',section.count+(section.count===1?' Verbindung':' Verbindungen'));
          caption.setAttribute('aria-label',caption.textContent+' · '+ruleTitle);
          section.group.append(caption);
          paths.append(section.group);
        }
        listen(b,'click',()=>{if(usable()&&b.isConnected)openRule?.(id,b);},memberCleanups);
      }
      const symbolic=anatomy&&!path.drawn&&path.from.kind==='trigger'&&path.from.member_id&&
        path.from.member_id===focused.zone.presence_anchor_id&&path.to.member_id&&
        memberButtons.has(programMember(path.rule.rule_id))&&memberButtons.has(path.to.member_id);
      const suffix=': '+PATH_STYLE[path.status].text+
        (symbolic?' · Ab Regelpunkt':path.drawn?'':' · Ohne räumliche Zuordnung');
      const {rule_id:ruleId,rule_revision:rev}=path.rule;
      const label=labels=>brainPathTitle(path,labels,ruleTitles.get(ruleId))+suffix;
      const text=label(focused===selection?stepLabels.get(path.rule):null);
      const item=node(document,'p',path.drawn?'ps-brain-3d__edge-caption':'ps-brain-3d__relation-caption');
      // Keep the link and any target shortcuts siblings. A live label update
      // must not replace the focused button or its original edge binding.
      let title;
      if(anatomy&&zoneTools?.openRulePath){
        const binding=focused;
        const jump=button(document,text);
        jump.dataset.brainEdge=path.edge.edge_id;
        jump.title='Regelpfad öffnen';
        listen(jump,'click',()=>{
          if(usable()&&jump.isConnected&&focused===binding)
            zoneTools.openRulePath(binding.scope,ruleId,rev,jump,path.edge.edge_id);
        },memberCleanups);
        item.append(jump);
        title=jump;
      }else{
        item.textContent=text;
        title=item.firstChild??item;
      }
      if(focused===selection)pathTexts.set(path,labels=>{title.textContent=label(labels);});
      item.setAttribute('data-rule-id',path.rule.rule_id);item.setAttribute('data-edge-id',path.edge.edge_id);
      item.setAttribute('data-evidence-state',path.status);
      (section?.group??paths).append(item);
      if(anatomy&&focused===selection&&path.to.kind==='action'&&zoneTools?.targets){
        for(const row of zoneTools.targets(path.rule.rule_id,path.rule.rule_revision,path.to.node_id)){
          const id=row.member_id;
          if(!memberButtons.has(id)||detailsById.get(id)?.entity_id!==row.entity_id)continue;
          const jump=button(document,'Im Brain ansehen · '+memberName(id));
          jump.className='ps-flow-target';jump.dataset.stepMember=id;jump.title=row.entity_id;
          pathJumps.set(jump,id);
          jump.setAttribute('aria-label',jump.textContent+' · '+row.entity_id);
          listen(jump,'click',()=>{
            if(!usable()||!jump.isConnected||jump.hidden||focused!==selection||!localAdmitted(selection,id))return;
            inspectMember({member_id:id},jump);
            if(focusedMember?.member_id===id){
              openCard?.focus?.();
            }
          },memberCleanups);
          item.append(jump);
        }
      }
    }
    for(const r of linksFor(focused)){
      // A native automation can be assigned even with no drawable steps.
      if(anatomy&&focused===selection&&r.member&&programMember(r.id)===r.member&&
         detailsById.get(r.member)?.entity_id===r.id&&!captions.has(r.id)){
        const jump=button(document,'Regel öffnen · '+ruleTitles.get(r.id));
        const info=node(document,'span','ps-next-run');
        jump.dataset.ruleJump=r.id;
        runCaption(r.id,info);captions.set(r.id,info);
        paths.append(jump,info);
        listen(jump,'click',()=>{if(usable()&&jump.isConnected)openRule?.(r.id,jump);},memberCleanups);
      }
      const b=memberButtons.get(r.member);
      if(!b)continue;
      b.dataset.ruleState=r.state??'unknown';
      markRule(b,r);
    }
    bindPointFilter();syncDevices();caption();
  }
  function revealZoom(){
    if(anatomy&&element.isConnected)element.scrollIntoView({block:'start'});
  }
  function inspectZone(binding,gesture=false){
    if(!usable()||anatomy&&!atlas||byID.get(binding.slot.shape_id)!==binding)return;
    leaveRule();
    if(orbit){hover.hidden=true;hovered=null;}
    // An overview hit is the same zone choice as its tile. Only the full
    // inspector drills into the graph and docks the controls inside it.
    if(anatomy&&element.dataset?.overview==='true'){signal('zone',binding);return;}
    stepOrigin=null;focused=binding;focusDevice=null;focusedMember=null;refreshDetails();
    animate(regionPose(binding));
    // A new zone replaces the canvas. Keep both contacts on this one
    // until the last release, even if the user reverses direction.
    pendingZone=gesture&&orbit?.dragging&&binding!==selection?binding:null;
    if(!pendingZone)signal('zone',binding);
    if(!gesture)revealZoom();
  }
  // Choose the optical centre once at the start of a zoom. A subsequent
  // tap may select a sibling without moving the pixel the user just hit.
  function aimAt(base,group,zoom,key){
    // The first zoom step uses the whole device. Only deeper zoom
    // steers toward a specific child. Both views share this transition.
    const wholeZoom=1.26;
    if(!group||zoom<=wholeZoom||!key||deviceByMember.get(key)!==group||!localAdmitted(selection,key))return base;
    const p=pointsFor(selection).find(p=>p.member_id===key);
    return p?{...base,target:lerp(base.target,p.position,1-(wholeZoom/zoom)**2)}:base;
  }
  const denseFamily=8;
  function devicePose(group,binding=focused){
    const members=pointsFor(binding).filter(p=>deviceByMember.get(p.member_id)===group&&localAdmitted(binding,p.member_id));
    if(!members.length)return regionPose(binding);
    const target=members[0].deviceCenter??scale(members.reduce((v,p)=>add(v,p.position),[0,0,0]),1/members.length);
    const spread=Math.max(...members.map(p=>length(sub(p.position,target))));
    // A single endpoint retains the parent context. Multiple nearby
    // entities need optical magnification, not a fan of leader lines.
    if(atlas&&members.length>=denseFamily){
      // The sphere around the shared centre contains every sibling, also
      // after rotation. Leave space for their symbols on the short axis.
      return {target,radius:Math.max(Math.max(...region(binding).extent)*.018,spread*1.32)};
    }
    if(atlas)return {target,radius:Math.max(regionPose(binding).radius*(members.length>1 ? .11 : .9),spread*2.45)};
    return {target,radius:spread>0?Math.max(.002,spread*1.9):Math.max(.012,regionPose(binding).radius*.085)};
  }
  // A device can preselect its sole actionable member. Keep its family in
  // frame until the user explicitly drills into an individual entity.
  function memberFrame(p,group,fromDevice){
    return p&&fromDevice&&group?.members.length>=denseFamily?{...p,frameFamily:true}:p;
  }
  function memberPose(p){
    if(atlas&&p.zoneFrame)return regionPose(focused);
    if(atlas&&p.frameFamily)return devicePose(focusDevice);
    if(atlas)return {target:[...p.position],radius:Math.min(regionPose(focused).radius*.67,
      focusDevice?devicePose(focusDevice).radius*.8:Infinity)};
    return {target:[...p.position],radius:focusDevice?devicePose(focusDevice).radius*.47:
      Math.max(.05,regionPose(focused).radius*.28)};
  }
  const viewReady=()=>usable()&&atlas&&selection&&element.isConnected&&(!focused||focused===selection);
  function capture(){
    if(!viewReady())return null;
    return {zone_id:selection.scope.zone_id,shape_id:selection.slot.shape_id,
      ...(Object.keys(defaults).some(key=>display[key]!==defaults[key])?{display:{...display}}:{}),
      orbit:orbit.capture(),segment:segment?.camera.capture()??null,
      ...(roomChoice?{roomChoice}:{}),
      ...(mainAnchor&&focusDevice?{mainAnchor}:{}),
      ...(segment?.anchor&&segment.device?{segmentAnchor:segment.anchor}:{}),
      segmentDevice:segment?.device?.device_id??deviceByMember.get(segment?.selected())?.device_id??null,
      ...(segment?.selected()&&!segment.device?{segmentZoneFrame:true}:{}),segmentMember:segment?.selected()??null,
      level:viewLevel(focused,focusDevice,focusedMember),
      ...(focusedMember?.frameFamily?{frameFamily:true}:{}),
      ...(focusedMember?.zoneFrame?{zoneFrame:true}:{}),
      device_id:focusDevice?.device_id??deviceByMember.get(focusedMember?.member_id)?.device_id??null,member_id:focusedMember?.member_id??null};
  }
  // Resolve the physical device and the point against this exact binding.
  // A fresh snapshot can have new readings, ordering and coordinates.
  function locate(device,member){
    if(device!==null&&!id(device)||member!==null&&!id(member))return null;
    if(device===null&&member===null)return {group:null,point:null};
    const points=pointsFor(selection);
    const matches=key=>{
      const row=detailsById.get(key);
      return row?.member_id===key&&row.snapshot_id===selection.scope.snapshot_id&&(row.device_id??null)===device;
    };
    let group=null,point=null;
    if(device!==null){
      for(const p of points){
        const g=deviceByMember.get(p.member_id);
        if(g?.device_id!==device)continue;
        if(!matches(p.member_id)||group&&group!==g)return null;
        group=g;
      }
      if(!group)return null;
    }
    if(member!==null){
      point=points.find(p=>p.member_id===member);
      if(!point||!matches(member)||(deviceByMember.get(member)??null)!==group)return null;
    }
    return {group,point};
  }
  function restore(saved){
    if(!viewReady()||!plain(saved)||
       saved.zone_id!==selection.scope.zone_id||saved.shape_id!==selection.slot.shape_id||
       !orbit.canRestore(saved.orbit))return false;
    const {level,member_id,device_id,segmentDevice,segmentMember}=saved;
    if(saved.segment===null?segmentDevice!==null||segmentMember!==null:
        !segment?.camera.canRestore(saved.segment))return false;
    const binding=level==='full'?null:selection;
    const main=locate(device_id,member_id),part=locate(segmentDevice,segmentMember);
    if(!main||!part||level!==viewLevel(binding,main.group,main.point))return false;
    if(plain(saved.display)){
      for(const [key,value] of Object.entries(defaults)){
        if(notePreferences&&['values','zoneValues'].includes(key))continue;
        const v=saved.display[key];
        if(typeof v===typeof value&&(typeof v!=='string'||v.length<=180))display[key]=v;
      }
      syncFilter();
      segment?.filter();
    }
    const restoredRoom=saved.roomChoice??'';
    const view=roomsFor(selection);
    if(restoredRoom&&(!id(restoredRoom)||!view?.choices.has(restoredRoom)))return false;
    const present=view?.choices.get(restoredRoom)?.ids;
    if(main.point&&(!admitted(selection,member_id)||present&&!present.has(member_id))||
       part.point&&(!admitted(selection,segmentMember)||present&&!present.has(segmentMember)))return false;
    chooseRoom(restoredRoom,view);
    segment?.filter();
    // No synthetic clicks, outgoing selection intents, scrolling or tweens.
    stop();
    if(hoverJob!==null)win.cancelAnimationFrame(hoverJob);
    hoverJob=null;hover.hidden=true;hovered=null;stepOrigin=null;
    orbit.restore(saved.orbit);
    mainAnchor=main.group&&deviceByMember.get(saved.mainAnchor)===main.group?saved.mainAnchor:null;
    if(saved.segment){
      segment.camera.restore(saved.segment);
      segment.restore(saved.segmentZoneFrame===true&&part.point?null:part.group,segmentMember,
        part.group&&deviceByMember.get(saved.segmentAnchor)===part.group?saved.segmentAnchor:null);
    }
    focused=binding;focusDevice=main.group;focusedMember=main.point;
    if(main.point&&saved.zoneFrame===true){focusDevice=null;focusedMember={...main.point,zoneFrame:true};}
    else if(main.point&&main.group&&saved.frameFamily===true)focusedMember={...main.point,frameFamily:true};
    const target=focusedMember?memberPose(focusedMember):focusDevice?devicePose(focusDevice):
      focused?regionPose(focused):wide;
    pose={...target,rear:facing()};
    refreshDetails();draw();
    return usable();
  }
  function inspectDevice(group){
    if(!usable()||!atlas||focused!==selection||!deviceButtons.has(group)||deviceButtons.get(group).hidden)return;
    const direct=uniqueControl(group,id=>memberButtons.has(id)&&(!visibleIds||visibleIds.has(id)));
    if(direct){
      inspectMember({member_id:direct},null,true);
      return;
    }
    leaveRule();
    stepOrigin=null;focusDevice=group;focusedMember=null;hover.hidden=true;syncDevices();caption();
    animate(devicePose(group));
    const first=group.members.map(m=>memberButtons.get(m.member_id)).find(b=>b&&!b.hidden);
    first?.focus?.({preventScroll:true});revealZoom();
  }
  function inspectPoint(point){
    const device=visibleGroup(point.member_id);
    if(point.group&&focused===selection&&deviceButtons.has(point.group)){
      leaveRule();
      focusDevice=point.group;focusedMember=null;stepOrigin=null;hover.hidden=true;
      syncDevices();caption();animate(devicePose(point.group));revealZoom();return;
    }
    if(device)inspectDevice(device);
    else if(anatomy&&focused===selection&&typeof zoneTools?.originalPoint==='function'){
      // Picking a painted entity is independent of camera movement. Keep
      // its current frame even at the optical limit and on the way back.
      const id=point.member_id;
      if(!currentMember(id))return;
      leaveRule();
      focusedMember=focusDevice?{...point,frameFamily:true}:{...point,zoneFrame:true};
      stepOrigin=null;hover.hidden=true;syncDevices();caption();draw();
      const picked=focusedMember;
      zoneTools.originalPoint(id,canvas,()=>usable()&&focused===selection&&focusedMember===picked);
    }else inspectMember(point);
  }
  function inspectMember(p,origin=null,fromDevice=false){
    if(!usable()||!focused)return;
    if(anatomy){
      if(!atlas)return;
      // A path target must not silently reset a user's type or label filter.
      if(visibleIds&&!visibleIds.has(p.member_id))return;
      p=pointsFor(focused).find(point=>point.member_id===p.member_id);
      if(!p)return;
      hover.hidden=true;
    }else if(!focused.positions.includes(p))return;
    leaveRule();
    const previous=focusDevice;
    focusDevice=focused===selection?deviceByMember.get(p.member_id)??null:null;
    // The family list can reach a sibling outside the current crop.
    // Retain the user's optical zoom and rotation when aiming at it.
    if(atlas&&!origin&&!fromDevice&&focusDevice&&previous===focusDevice&&orbit.zoom>1){
      stop();stepOrigin=null;mainAnchor=p.member_id;
      focusedMember={...p,frameFamily:true};
      pose={...devicePose(focusDevice),rear:facing()};
      syncDevices();caption();draw();
      return true;
    }
    stepOrigin=origin;focusedMember=memberFrame(p,focusDevice,fromDevice);syncDevices();caption();
    animate(memberPose(focusedMember));
    if(!anatomy)signal('member',focused,p);
    else revealZoom();
    return true;
  }
  for(const s of bound){
    const b=button(document,formatZone(s.binding.scope.zone_id));allButtons.add(b);zoneButtons.set(s.shape_id,b);
    b.setAttribute('data-shape-id',s.shape_id);zoneList.append(b);
    listen(b,'click',()=>inspectZone(s.binding));
  }
  function zoomOut(gesture=false){
    if(!usable()||!focused)return false;
    if(hover)hover.hidden=true;
    leaveRule();
    const old=focused,member=focusedMember;
    if(member){
      focusedMember=null;caption();animate(focusDevice?devicePose(focusDevice):regionPose(old));
      if(!gesture)memberButtons.get(member.member_id)?.focus?.({preventScroll:true});
    }else if(focusDevice){
      const group=focusDevice;
      focusDevice=null;syncDevices();caption();animate(regionPose(old));
      if(!gesture)deviceButtons.get(group)?.focus?.({preventScroll:true});
    }else{
      pendingZone=null;
      zoneTools?.undock?.();
      focused=null;refreshDetails();animate(anatomy?wide:fullPose);
      if(!gesture)zoneButtons.get(old.slot.shape_id)?.focus?.({preventScroll:true});
    }
    if(gesture){
      if(!focusedMember&&!focusDevice)stepOrigin=null;
      return true;
    }
    if(!focusedMember&&!focusDevice&&stepOrigin?.isConnected){
      stepOrigin.focus();stepOrigin=null;return;
    }
    revealZoom();
  }
  listen(back,'click',()=>zoomOut());
  listen(canvas,'click',event=>{
    if(!usable()||anatomy&&(!atlas||orbit.consume()||orbit.dragging||returning))return;
    const rect=canvas.getBoundingClientRect?.();
    if(!rect||!(rect.width>0&&rect.height>0)||!Number.isFinite(event.clientX)||!Number.isFinite(event.clientY))return;
    const x=(event.clientX-rect.left)*2/rect.width-1,y=1-(event.clientY-rect.top)*2/rect.height;
    if(Math.abs(x)>1||Math.abs(y)>1)return;
    if(focused){
      const pick=hitPoint(x,y,rect.width,rect.height,
        ()=>mainPicker?.pick(x,y,rect.width,rect.height,event.pointerType==='touch'));
      if(pick)inspectPoint(pick);
    }else{
      const name=atlas?(labelAt(event)??pointRegion(x,y)):null;
      if(name===false)return;
      if(!name&&mainPicker?.pick(x,y,rect.width,rect.height,event.pointerType==='touch'))return;
      const shape=atlas?name??corticalHit(atlas,frame,x,y):pickBrainShape(frame,x,y),binding=byID.get(shape);
      if(binding&&(!filtered()||matches(binding)?.size))inspectZone(binding);
    }
  });
  listen(canvas,'webglcontextlost',()=>hold('Brain: 3D-Kontext verloren. Keine aktuelle räumliche Darstellung.'));
  if(anatomy){
    pose=wide;
    function regionAt(point){
      if(!point||!frame||!atlas||returning)return null;
      const rect=canvas.getBoundingClientRect();
      if(!(rect.width>0&&rect.height>0))return null;
      const x=(point.clientX-rect.left)*2/rect.width-1,y=1-(point.clientY-rect.top)*2/rect.height;
      return Math.abs(x)<=1&&Math.abs(y)<=1?byID.get(hitRegion(point,x,y)):null;
    }
    whole=button(document,'Ganzes Gerät');
    whole.className='ps-whole-device';whole.hidden=true;
    orbit=orbitTools({document,canvas,host:surface,listen,render:draw,usable,fitButton:whole,
      endPinch:complete=>{
        const zone=pendingZone;
        pendingZone=null;
        if(!zone||zone!==focused||!element.isConnected)return;
        if(!complete){zoomOut(true);return;}
        // Only this synchronous zone selection can take the final camera.
        releasedZoom={zone_id:zone.scope.zone_id,shape_id:zone.slot.shape_id,orbit:orbit.capture()};
        try{signal('zone',zone);}finally{releasedZoom=null;}
      },
      wheelTarget:e=>!!atlas&&(!!focused||e.deltaY<0&&!!regionAt(e)||orbit.zoom>1),
      level:(before,after,point)=>{
        if(!atlas)return false;
        if(returning)return true;
        // A wheel burst can cross several levels before the first tween
        // settles. Preserve fractional deltas and retarget from this pose.
        if(focused&&after<before)return after<=.85&&zoomOut(true);
        // Keep pinch distance and optical zoom responsive even mid-flight.
        if(animation!==null||after<focusZoom)return false;
        if(!focused){
          if(after<=before||!point)return false;
          const binding=regionAt(point);
          if(!binding)return false;
          inspectZone(binding,true);
          return true;
        }
        // A selected endpoint and its device are separate zoom levels.
        // Never change a real device or steal focus to move up the model.
        if(focusDevice&&before<=1&&after>1){
          mainAnchor=focusedMember?.member_id??null;
          if(!mainAnchor&&point){
            const rect=canvas.getBoundingClientRect();
            mainAnchor=hitPoint((point.clientX-rect.left)*2/rect.width-1,1-(point.clientY-rect.top)*2/rect.height,rect.width,rect.height)?.member_id??null;
          }
        }
        if(focused!==selection||focusDevice||!point||after<=before)return false;
        const rect=canvas.getBoundingClientRect();
        const hit=hitPoint((point.clientX-rect.left)*2/rect.width-1,1-(point.clientY-rect.top)*2/rect.height,rect.width,rect.height);
        const group=hit?.group??deviceByMember.get(hit?.member_id);
        if(!group||!deviceButtons.has(group))return false;
        leaveRule();
        const key=expandedZone()&&hit.member_id?hit.member_id:uniqueControl(group,id=>!visibleIds||visibleIds.has(id));
        const selected=pointsFor(selection).find(p=>p.member_id===key);
        focusDevice=group;focusedMember=selected?{...selected,frameFamily:true}:null;
        stepOrigin=null;hover.hidden=true;syncDevices();caption();animate(devicePose(group));
        return true;
      }});
    allButtons.add(whole);
    listen(whole,'click',()=>{
      if(!usable()||!focusDevice||focused!==selection)return;
      stop();orbit.center();mainAnchor=null;
      if(focusedMember)focusedMember={...focusedMember,frameFamily:true};
      pose={...devicePose(focusDevice),rear:facing()};
      caption();draw();
    });
    allButtons.add(regionButton);allButtons.add(openCard);
    listen(regionButton,'click',()=>{
      if(!usable()||!atlas)return;
      if(focused){focusedMember=null;focusDevice=null;back.click();}
      else if(selection)inspectZone(selection);
      else {
        const panel=document.getElementById('brain-options');
        if(panel&&!panel.hidden){panel.open=true;panel.querySelector('summary')?.focus();}
      }
    });
    listen(openCard,'click',()=>{if(focused&&focusedMember)signal('member',focused,focusedMember);});
    function highlight(shape,text){
      if(disposed||!usable())return;
      tip(text);
      if(hovered!==shape){hovered=shape;draw();}
    }
    const leave=()=>{
      if(hoverJob!==null)win.cancelAnimationFrame(hoverJob);
      hoverJob=null;highlight(null,null);
    };
    listen(canvas,'pointerleave',leave);listen(canvas,'pointerdown',leave);
    listen(marks,'click',e=>{
      const entry=byID.get(e.target?.dataset?.regionKey);
      if(usable()&&!focused&&!returning&&entry&&atlas)inspectZone(entry);
    });
    listen(marks,'pointerover',e=>{
      const key=e.target?.dataset?.regionKey,entry=byID.get(key);
      if(e.pointerType==='mouse'&&!focused&&entry&&atlas)highlight(key,formatZone(entry.scope.zone_id));
    });
    listen(marks,'pointerleave',leave);
    listen(canvas,'pointermove',e=>{
      if(!atlas||e.pointerType==='touch'||orbit.dragging||animation!==null||!usable())return;
      if(hoverJob!==null)win.cancelAnimationFrame(hoverJob);
      hoverJob=win.requestAnimationFrame(()=>{
        hoverJob=null;if(!usable()||orbit.dragging)return;
        const r=canvas.getBoundingClientRect();
        if(!(r.width>0&&r.height>0))return;
        const x=2*(e.clientX-r.left)/r.width-1,y=1-2*(e.clientY-r.top)/r.height;
        if(focused){
          const p=hitPoint(x,y,r.width,r.height);
          highlight(null,p?()=>p.group?p.group.label+' · Gerät':markerCaption(p.member_id):null);
        }else{
          const shape=hitRegion(e,x,y),b=byID.get(shape);
          highlight(b?shape:null,b?formatZone(b.scope.zone_id):null);
        }
      });
    });
    cleanups.push(leave);
    for(const [key,b] of zoneButtons){
      listen(b,'pointerenter',e=>{
        if(e.pointerType==='mouse'&&!focused&&atlas)highlight(key,formatZone(byID.get(key).scope.zone_id));
      });
      listen(b,'pointerleave',leave);
      b.disabled=true;
    }
    regionButton.disabled=true;
    // The host selects its first surface synchronously. A session that stays
    // on the house overview never needs a GPU context or the anatomical mesh.
    let requested=false;
    function ensureAtlas(){
      if(requested||!usable()||element.dataset.surface==='none')return;
      requested=true;
      if(!openGL())return;
      forView(bound.map(s=>s.shape_id)).then(rows=>{
        if(!usable())return;
        element.dataset.zoneRegions=String(rows.filter(r=>r.shape).length);
        for(const row of rows){
          row.buffer=gpu.upload(row.data);
          const b=zoneButtons.get(row.shape);
          if(b){b.style.setProperty('--region',row.color);b.disabled=false;}
        }
        regions=new Map(rows.map(row=>[row.shape,row]));
        shade=gpu.upload(plainData([[-1,-1,0],[3,-1,0],[-1,3,0]]));
        atlas=rows;
        regionButton.disabled=false;caption();
        if(loadingSample!==null&&(recent.size||running.size)){
          // A slow load can consume the remaining witness before its expiry timer runs.
          const elapsed=performance.now()-loadingSample;
          for(const rows of [recent,running])for(const [id,row] of rows)if(row.remaining<=elapsed)rows.delete(id);
          if(pulses.size)flash(false);
          showStarts();
        }else draw();
        if(usable()){
          element.dataset.geometry='anatomy-v1';
          element.dispatchEvent(new win.Event('ps-atlas-ready'));
        }
      }).catch(()=>{
        if(usable())hold('Das Gehirnmodell konnte nicht vollständig geladen werden.');
      });
    }
    listen(element,'ps-brain-surface',()=>{
      if(segment&&element.dataset.surface!=='segment')segment.host.hidden=true;
      if(element.dataset.surface==='none')cancelPulse();
      else ensureAtlas();
      draw();
    });
    Promise.resolve().then(ensureAtlas);
  }
  refreshDetails();draw();
  if(usable()&&typeof win?.ResizeObserver==='function'){
    observer=new win.ResizeObserver(()=>{
      const r=(element.dataset.surface==='segment'&&segment?segment.mirror:canvas).getBoundingClientRect();
      const key=sizeKey(r);
      if(!r.width||!r.height){measured=null;return;}
      if(key===measured)return;
      measured=key;draw();
    });observer.observe(canvas);
  }
  return result;
}
