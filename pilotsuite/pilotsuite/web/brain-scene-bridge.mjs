/**
 * Passive Brain scene bridge for an already composed app read view.
 * The caller supplies existing scene shape references and positions. This is
 * not an anatomical layout generator, mesh/graph renderer or route executor.
 */
const ZONE=['zone_id','revision','snapshot_id'];
const MODULE=[...ZONE,'module_id'];
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(v));
const id=v=>typeof v==='string'&&v.length>0&&v.trim()===v;
const rev=v=>id(v)||(Number.isSafeInteger(v)&&v>=0);
const arr=v=>Array.isArray(v)&&Array.from({length:v.length},(_,i)=>i).every(i=>Object.hasOwn(v,i));
const exact=(v,ks)=>plain(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const zoneScope=v=>exact(v,ZONE)&&id(v.zone_id)&&rev(v.revision)&&id(v.snapshot_id);
const moduleScope=v=>exact(v,MODULE)&&id(v.zone_id)&&rev(v.revision)&&id(v.snapshot_id)&&id(v.module_id);
const sameZone=(a,b)=>a&&b&&ZONE.every(k=>a[k]===b[k]);
const sameModule=(a,b)=>moduleScope(a)&&moduleScope(b)&&MODULE.every(k=>a[k]===b[k]);
const sameList=(a,b)=>arr(a)&&arr(b)&&a.length===b.length&&a.every((v,i)=>v===b[i]);
const fail=reason=>{throw new TypeError(reason);};
const finitePosition=v=>arr(v)&&v.length===3&&v.every(n=>typeof n==='number'&&Number.isFinite(n));
const freeze=Object.freeze;

function index(rows,key,where) {
  if(!arr(rows))fail('Invalid '+where+' list.');
  const result=new Map();
  for(const row of rows){
    if(!plain(row)||!id(row[key])||result.has(row[key]))fail('Invalid or duplicate '+where+' identity.');
    result.set(row[key],row);
  }
  return result;
}

function readApp(app) {
  if(!plain(app)||app.schema!=='pilotsuite.passive-app-view/2'||!id(app.snapshot_id)||
      !plain(app.houseState)||app.houseState.schema!=='pilotsuite.passive-house-state/1'||
      app.houseState.snapshot_id!==app.snapshot_id||!arr(app.zoneViews)||
      !exact(app.nativeInventories,['status','entries'])||
      !['not_provided','empty','provided'].includes(app.nativeInventories.status)||
      !arr(app.nativeInventories.entries)||
      (app.nativeInventories.status==='provided' ? app.nativeInventories.entries.length===0
        : app.nativeInventories.entries.length!==0))fail('Invalid composed App V2 snapshot.');
  // The additive V2 native inventory is an existing companion, not a source
  // of scene positions or routes. Only its explicit envelope is checked.
  const house=app.houseState, members=index(house.members,'id','canonical member');
  const houseZones=index(house.zones,'zone_id','canonical zone'), houseMemberships=new Map();
  for(const [key,zone] of houseZones){
    if(!zoneScope({zone_id:zone.zone_id,revision:zone.revision,snapshot_id:zone.snapshot_id})||
        zone.snapshot_id!==app.snapshot_id)fail('Invalid canonical House zone scope.');
    houseMemberships.set(key,index(zone.memberships,'id','House member'));
  }
  const zones=new Map(), memberMemberships=new Map();
  // Canonical household members are retained once, never copied into per-zone
  // report/measurement rows. Verify their declared zone membership references.
  for(const member of members.values()){
    if(member.snapshot_id!==app.snapshot_id)fail('Mixed canonical member snapshot.');
    const memberships=index(member.memberships,'zone_id','member zone membership');
    if(!memberships.size)fail('Canonical member has no explicit zone membership.');
    memberMemberships.set(member.id,memberships);
    for(const row of memberships.values()){
      const zone=houseZones.get(row.zone_id);
      if(!zone||zone.revision!==row.revision)fail('Foreign canonical membership scope.');
      const membership=houseMemberships.get(row.zone_id).get(member.id);
      if(!membership||!sameList(membership.basis,row.basis))fail('Inconsistent canonical membership.');
    }
  }
  for(const view of app.zoneViews){
    if(!plain(view)||!plain(view.projection))fail('Invalid composed zone view.');
    const p=view.projection;
    const scope={zone_id:p.zone_id,revision:p.revision,snapshot_id:p.snapshot_id};
    if(!zoneScope(scope)||scope.snapshot_id!==app.snapshot_id||zones.has(scope.zone_id))
      fail('Invalid, duplicate or mixed composed zone scope.');
    const hz=houseZones.get(scope.zone_id);
    if(!hz||!sameZone(hz,scope))fail('Missing or foreign House zone.');
    const declared=index(p.memberships,'id','projected member');
    const owned=houseMemberships.get(scope.zone_id);
    if(owned.size!==declared.size)fail('House membership differs from composed zone.');
    for(const row of declared.values()){
      const houseMembership=owned.get(row.id);
      const member=members.get(row.id);
      if(!houseMembership||!sameList(houseMembership.basis,row.basis)||!member)
        fail('Missing canonical member identity.');
      const membership=memberMemberships.get(member.id).get(scope.zone_id);
      if(!membership||membership.revision!==scope.revision||!sameList(membership.basis,row.basis))
        fail('Foreign or inconsistent member scope.');
    }
    const moduleIDs=index(p.modules,'module_id','projected module');
    if(!arr(view.moduleViews))fail('Missing composed module views.');
    const modules=[],used=new Set();
    for(const m of view.moduleViews){
      if(!plain(m)||!moduleScope(m.scope)||!sameZone(m.scope,scope)||
          !moduleIDs.has(m.scope.module_id)||used.has(m.scope.module_id))
        fail('Foreign or duplicate composed module scope.');
      used.add(m.scope.module_id);
      if(m.ruleProjection!==null&&(!plain(m.ruleProjection)||
          m.ruleProjection.schema!=='pilotsuite.passive-rule-flow/1'||
          !sameModule(m.ruleProjection.scope,m.scope)))fail('Foreign existing RuleFlow scope.');
      // No graph traversal, copy, new edge, or status interpretation.
      modules.push(freeze({scope:m.scope,ruleProjection:m.ruleProjection}));
    }
    if(used.size!==moduleIDs.size)fail('Missing composed module.');
    // Carry the existing zone-only identity separately from placeable members.
    const anchor=p.presence_anchor_report?.id;
    zones.set(scope.zone_id,{scope,houseZone:hz,owned,modules:freeze(modules),
      anchor:id(anchor)&&!owned.has(anchor)&&hz.native_zone_occupancy?.source==='native_anchor'?anchor:null});
  }
  if(zones.size!==houseZones.size)fail('House and composed zones differ.');
  return {house,members,zones};
}

// Bounds are merely supplied metadata, not proof of volume shape or overlap.
// Preserve the entire valid geometry object (including vectors) by identity.
function geometryFact(value){
  if(value===undefined||value===null)return {geometry_status:'not_supplied',geometry:null};
  if(!exact(value,['shape_id','center','bounds'])||!id(value.shape_id)||
      !finitePosition(value.center)||!exact(value.bounds,['min','max'])||
      !finitePosition(value.bounds.min)||!finitePosition(value.bounds.max)||
      value.bounds.min.some((v,i)=>v>value.bounds.max[i]||
        value.center[i]<v||value.center[i]>value.bounds.max[i]))
    return {geometry_status:'invalid_geometry',geometry:null};
  return {geometry_status:'supplied',geometry:value};
}
// Only the new explicit visual-assignment namespace is one-to-one.
// Legacy shape IDs remain generic supplied metadata, as before. Read own
// data declarations before qualifying geometry so malformed coordinates
// cannot erase an otherwise explicit competing design-slot claim.
function declaredDesignShape(row){
  const geometry=Object.getOwnPropertyDescriptor(row,'geometry');
  if(!geometry||!Object.hasOwn(geometry,'value')||!plain(geometry.value))return null;
  const shape=Object.getOwnPropertyDescriptor(geometry.value,'shape_id');
  const prefix='ps-brain-13-v1:';
  return shape&&Object.hasOwn(shape,'value')&&id(shape.value)&&
    shape.value.startsWith(prefix)&&shape.value.length>prefix.length?shape.value:null;
}
function readLayout(layout,snapshot,zones){
  if(layout===undefined||layout===null)return new Map();
  if(!exact(layout,['snapshot_id','zones'])||layout.snapshot_id!==snapshot||!arr(layout.zones))
    fail('Invalid or foreign scene layout snapshot.');
  const result=new Map(),designClaims=new Map();
  for(const row of layout.zones){
    if(!plain(row)||!Object.hasOwn(row,'scope')||
        Object.keys(row).some(k=>!['scope','geometry','placements','originalRoutes'].includes(k))||
        !zoneScope(row.scope)||row.scope.snapshot_id!==snapshot||result.has(row.scope.zone_id))
      fail('Invalid, duplicate or mixed scene zone scope.');
    const zone=zones.get(row.scope.zone_id);
    if(!zone||!sameZone(row.scope,zone.scope))fail('Foreign scene zone scope.');
    const placements=new Map(),routes=new Map();
    const ps=Object.hasOwn(row,'placements')?row.placements:[];
    const rs=Object.hasOwn(row,'originalRoutes')?row.originalRoutes:[];
    if(!arr(ps)||!arr(rs))fail('Invalid declared placement/route list.');
    for(const p of ps){
      if(!exact(p,['member_id','position'])||!id(p.member_id)||
          !zone.owned.has(p.member_id)||placements.has(p.member_id)||
          (p.position!==null&&!finitePosition(p.position)))fail('Foreign, duplicate or nonfinite member placement.');
      placements.set(p.member_id,p.position);
    }
    for(const r of rs){
      if(!exact(r,['member_id','descriptor'])||!id(r.member_id)||
          !zone.owned.has(r.member_id)||routes.has(r.member_id)||
          !exact(r.descriptor,['kind','route_id'])||r.descriptor.kind!=='native-original'||!id(r.descriptor.route_id))
        fail('Invalid, foreign or duplicate explicit original route.');
      routes.set(r.member_id,r.descriptor);
    }
    const designShape=declaredDesignShape(row);
    if(designShape!==null)designClaims.set(designShape,(designClaims.get(designShape)??0)+1);
    result.set(row.scope.zone_id,{row,designShape,placements,routes});
  }
  // All scope/placement/route declarations have passed the original checks.
  // Neutralize every competing explicit new visual assignment, not a first
  // valid winner. Other geometry facts preserve their original disposition.
  for(const [zoneId,{row,designShape,placements,routes}] of result){
    const geometry=designShape!==null&&designClaims.get(designShape)>1?
      {geometry_status:'invalid_geometry',geometry:null}:geometryFact(row.geometry);
    result.set(zoneId,{geometry,placements,routes});
  }
  return result;
}

/**
 * Whole scene: actual canonical member list once, scoped zone shape/context
 * and optional member-local placement or opaque existing original route.
 * Missing inputs stay neutral. No geometry, position or route is generated.
 * Shape IDs are not zone identities and no overlap/anatomical fit is asserted.
 * Only new containers are frozen; caller-owned objects remain untouched.
 */
export function projectBrainScene(appView,layout=null){
  const app=readApp(appView);
  const sceneLayout=readLayout(layout,appView.snapshot_id,app.zones);
  const zones=[];
  for(const zone of app.zones.values()){
    const entry=sceneLayout.get(zone.scope.zone_id);
    const geometry=entry?entry.geometry:geometryFact(null);
    const scope=freeze(zone.scope);
    const placements=[];
    for(const member of zone.owned.values()){
      const position=entry?.placements.get(member.id)??null;
      placements.push(freeze({
        member_id:member.id,membership:member, // original local membership object
        position_status:position===null?'not_supplied':'supplied',position,
        originalRoute:entry?.routes.get(member.id)??null,
      }));
    }
    zones.push(freeze({scope,zone:zone.houseZone,...geometry,
      ...(zone.anchor===null?{}:{presence_anchor_id:zone.anchor}),
      placements:freeze(placements),modules:zone.modules}));
  }
  return freeze({schema:'pilotsuite.passive-brain-scene/1',snapshot_id:appView.snapshot_id,
    members:app.house.members,zones:freeze(zones),
    statement_limit:'Nur vorgelegte Szenenbezüge und Positionen, keine anatomische Passform oder abgeleitete Lage. Geteilte Mitgliedschaft ist keine physische Verlagerung. Regelbezüge bleiben unverändert; keine Ausführung, Ursache oder Gerätewirkung.'});
}
