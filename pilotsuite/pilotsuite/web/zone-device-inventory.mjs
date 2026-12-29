/**
 * Passive native device inventory from an existing W02 zone projection.
 *
 * The original Host membership aliases are supplied by the same caller;
 * W02 itself intentionally does not carry native entity identity. Native
 * descriptive metadata is another explicit input, never a State query,
 * identity-discovery operation, capability decision or navigation action.
 */
import {resolveNativeAnchorOccupancy,resolveAreaMeasurementReferences} from './zone-role-reference.mjs';

const VERSION='pilotsuite.passive-zone-device-inventory/1';
const LIMIT='Nur ausdrücklich übergebene Geräte- und Entitätsbezüge der gewählten Zone. Meldungen und Rollen stammen unverändert aus der vorhandenen Zonenprojektion. Fehlende Angaben bleiben offen. Ein Original-Ziel ist nur eine gelieferte Referenz.';
const freeze=Object.freeze;
const byId=(a,b)=>a<b?-1:a>b?1:0;
const byNullableId=(a,b)=>a===b?0:a===null?1:b===null?-1:byId(a,b);
const fail=(where,reason)=>{throw new TypeError(where+': '+reason);};

function record(value,keys,where){
  if(!value||typeof value!=='object'||Array.isArray(value)||
      ![Object.prototype,null].includes(Object.getPrototypeOf(value))||
      Object.keys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)))
    fail(where,'unexpected or missing record fields');
  return value;
}
function list(value,where){
  if(!Array.isArray(value)||Array.from(value).some((_,i)=>!Object.hasOwn(value,i)))
    fail(where,'expected a complete explicit array');
  return value;
}
function id(value,where){
  if(typeof value!=='string'||value.length===0||value.trim()!==value)
    fail(where,'expected an existing exact identifier');
  return value;
}
function optionalId(value,where){return value===null?null:id(value,where);}
function revision(value,where){
  if(Number.isSafeInteger(value)&&value>=0)return value;
  return id(value,where);
}
function literal(value,where){
  if(value!==null&&typeof value!=='string')fail(where,'expected supplied text or null');
  return value;
}
function zoneScope(value,where){
  const s=record(value,['zone_id','revision','snapshot_id'],where);
  return freeze({zone_id:id(s.zone_id,where+'.zone_id'),
    revision:revision(s.revision,where+'.revision'),
    snapshot_id:id(s.snapshot_id,where+'.snapshot_id')});
}
function sameScope(a,b){
  return a.zone_id===b.zone_id&&a.revision===b.revision&&a.snapshot_id===b.snapshot_id;
}
function explicitIds(value,where){
  const ids=list(value,where).map((value,i)=>id(value,where+'['+i+']'));
  if(new Set(ids).size!==ids.length)fail(where,'duplicate explicit identity');
  return ids;
}
function basis(value,where){
  const b=explicitIds(value,where);
  if(b.some(item=>item!=='direct'&&item!=='effective'))
    fail(where,'unknown membership basis');
  return b;
}
function sameSet(a,b){return a.length===b.length&&a.every(v=>b.includes(v));}
function stateStatus(report){
  if(report===null)return 'not_supplied';
  if(report.state===null||report.state===''||report.state==='unknown')return 'unknown';
  if(report.state==='unavailable')return 'unavailable';
  return 'supplied';
}
function normalizedReport(raw,scope,memberships,where){
  const m=record(raw,['id','snapshot_id','state','numeric','unit','brightnessPct','source_id','reported_at'],where);
  if(m.snapshot_id!==scope.snapshot_id||!memberships.has(id(m.id,where+'.id')))
    fail(where,'foreign reported member or snapshot');
  literal(m.state,where+'.state');
  optionalId(m.unit,where+'.unit');
  optionalId(m.source_id,where+'.source_id');
  optionalId(m.reported_at,where+'.reported_at');
  if(m.numeric!==null&&(typeof m.numeric!=='number'||!Number.isFinite(m.numeric)))
    fail(where,'invalid normalized numeric observation');
  if(m.brightnessPct!==null&&(typeof m.brightnessPct!=='number'||!Number.isFinite(m.brightnessPct)||
      m.brightnessPct<0||m.brightnessPct>100))
    fail(where,'invalid normalized brightness observation');
  // No State parsing, numeric re-projection, unit conversion or fallback.
  return m;
}
// A caller may explicitly supply ordinary camera presentation metadata.
// UTC timestamps are accepted as literal reported values, not calculated times.
function cameraTime(value,where){
  if(value===null)return null;
  if(typeof value!=='string'||
      !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?Z$/.test(value))
    fail(where,'expected an explicit canonical UTC timestamp or null');
  const second=value.slice(0,19);
  const date=new Date(second+'Z');
  if(!Number.isFinite(date.valueOf())||date.toISOString().slice(0,19)!==second)
    fail(where,'invalid calendar timestamp');
  return value;
}
// Shared producer/consumer shape check. Missing field means no declaration.
// State report times and preview capture/report/fetch times are independent.
export function validateCameraPreviewMetadata(native,where='camera_preview'){
  if(!Object.hasOwn(native,'camera_preview'))return null;
  if(native.domain!=='camera'||typeof native.entity_id!=='string'||
      !native.entity_id.startsWith('camera.')||native.entity_id.length<8)
    fail(where,'expected an explicitly camera-classified native entity');
  const p=record(native.camera_preview,['preview_kind','captured_at','reported_at','fetched_at'],where);
  if(p.preview_kind!=='still'&&p.preview_kind!=='unknown')
    fail(where,'expected supplied still preview metadata or explicit unknown');
  cameraTime(p.captured_at,where+'.captured_at');
  cameraTime(p.reported_at,where+'.reported_at');
  cameraTime(p.fetched_at,where+'.fetched_at');
  if(p.preview_kind==='unknown'&&p.captured_at!==null)
    fail(where,'capture time requires an explicitly supplied still preview kind');
  return p;
}
function metadata(raw,scope,aliases,where){
  const keys=['snapshot_id','member_id','entity_id','device_id','device_label','domain',
    'device_class','label','aliases','original_target'];
  const hasCameraPreview=!!(raw&&typeof raw==='object'&&Object.hasOwn(raw,'camera_preview'));
  const m=record(raw,hasCameraPreview?[...keys,'camera_preview']:keys,where);
  const member_id=id(m.member_id,where+'.member_id');
  const entity_id=id(m.entity_id,where+'.entity_id');
  if(m.snapshot_id!==scope.snapshot_id||aliases.get(member_id)!==entity_id)
    fail(where,'metadata does not match exact local membership alias and snapshot');
  const device_id=optionalId(m.device_id,where+'.device_id');
  const device_label=literal(m.device_label,where+'.device_label');
  if(device_id===null&&device_label!==null)fail(where,'device label without declared device identity');
  const names=list(m.aliases,where+'.aliases').map((name,i)=>{
    if(typeof name!=='string'||name.trim().length===0)
      fail(where+'.aliases['+i+']','expected supplied nonblank alias');
    return name;
  });
  const preview=validateCameraPreviewMetadata(m,where+'.camera_preview');
  return freeze({snapshot_id:scope.snapshot_id,member_id,entity_id,device_id,device_label,
    domain:optionalId(m.domain,where+'.domain'),
    device_class:optionalId(m.device_class,where+'.device_class'),
    label:literal(m.label,where+'.label'),aliases:freeze(names),
    original_target:optionalId(m.original_target,where+'.original_target'),
    ...(preview===null?{}:{camera_preview:freeze({preview_kind:preview.preview_kind,
      captured_at:preview.captured_at,reported_at:preview.reported_at,fetched_at:preview.fetched_at})})});
}
function checkBinding(value,role,refs,where){
  const b=record(value,['role','status','reason','reference_ids','reference_id','report_member_id'],where);
  if(b.role!==role||!['absent','ambiguous','unavailable','known'].includes(b.status))
    fail(where,'inconsistent projected role');
  id(b.reason,where+'.reason');
  const candidates=explicitIds(b.reference_ids,where+'.reference_ids').map(ref=>{
    if(!refs.has(ref))fail(where,'role references absent projected reference');
    return refs.get(ref);
  });
  const selected=optionalId(b.reference_id,where+'.reference_id');
  const report=optionalId(b.report_member_id,where+'.report_member_id');
  if(b.status==='absent'||b.status==='ambiguous'){
    if(selected!==null||report!==null||(b.status==='absent'?candidates.length!==0:candidates.length<2))
      fail(where,'inconsistent unresolved projected role');
  }else if(candidates.length!==1||selected!==candidates[0].reference_id||
      report!==candidates[0].report_member_id||(b.status==='known'&&report===null)){
    fail(where,'inconsistent selected projected reference');
  }
  return candidates;
}
function sameBinding(a,b){
  return a.role===b.role&&a.status===b.status&&a.reason===b.reason&&
    a.reference_id===b.reference_id&&a.report_member_id===b.report_member_id&&
    sameSet(a.reference_ids,b.reference_ids);
}

/**
 * Input:
 * {zone_projection,scope:{zone_id,revision,snapshot_id},
 *  membership_aliases:[{member_id,entity_id,basis}],
 *  entity_metadata:[{snapshot_id,member_id,entity_id,device_id,device_label,
 *    domain,device_class,label,aliases,original_target,camera_preview?:
 *      {preview_kind:'still'|'unknown',captured_at,reported_at,fetched_at}}]}
 * Camera preview timestamps are explicit canonical UTC strings or null. No
 * picture content, live source or original State timestamp supplies a capture time.
 *
 * Pass the actual projection and the exact original Host definition.memberships
 * for that projection. Metadata is strictly local, optional by member, and
 * its nullable fields are descriptive declarations only. This function checks
 * common scope and membership consistency, not the external provenance of the
 * supplied relation. The existing normalized reports are retained by reference.
 */
export function projectZoneDeviceInventory(input){
  const x=record(input,['zone_projection','scope','membership_aliases','entity_metadata'],'inventory');
  const scope=zoneScope(x.scope,'scope');
  const p=record(x.zone_projection,['zone_id','revision','snapshot_id','memberships','members',
    'references','presence','modules',...(x.zone_projection&&typeof x.zone_projection==='object'&&
      Object.hasOwn(x.zone_projection,'presence_anchor_report')?['presence_anchor_report']:[]),
    ...(x.zone_projection&&typeof x.zone_projection==='object'&&Object.hasOwn(x.zone_projection,'area_measurements')?['area_measurements']:[])],'zone_projection');
  if(!sameScope(scope,p))fail('zone_projection','zone, revision or snapshot differs from inventory scope');
  // Validate only the explicit separate anchor descriptor. Its local occupancy
  // belongs to the zone header, not another device/member/group or State row.
  resolveNativeAnchorOccupancy(p);
  const areaMeasurements=resolveAreaMeasurementReferences(p);

  const memberships=new Map(),reports=new Map(),aliases=new Map(),nativeIds=new Set(),details=new Map();
  for(const [i,raw] of list(p.memberships,'zone_projection.memberships').entries()){
    const where='zone_projection.memberships['+i+']';
    const m=record(raw,['id','basis'],where),key=id(m.id,where+'.id');
    basis(m.basis,where+'.basis');
    if(memberships.has(key))fail(where,'duplicate projected membership');
    memberships.set(key,m);
  }
  for(const [i,raw] of list(x.membership_aliases,'membership_aliases').entries()){
    const where='membership_aliases['+i+']';
    const a=record(raw,['member_id','entity_id','basis'],where);
    const member=id(a.member_id,where+'.member_id'),entity=id(a.entity_id,where+'.entity_id');
    if(!memberships.has(member)||aliases.has(member)||nativeIds.has(entity))
      fail(where,'foreign, duplicate or conflicting explicit membership alias');
    if(!sameSet(basis(a.basis,where+'.basis'),memberships.get(member).basis))
      fail(where,'membership basis differs from existing zone projection');
    aliases.set(member,entity);
    nativeIds.add(entity);
  }
  if(aliases.size!==memberships.size)fail('membership_aliases','missing original membership alias');

  for(const [i,raw] of list(p.members,'zone_projection.members').entries()){
    const where='zone_projection.members['+i+']';
    const m=normalizedReport(raw,scope,memberships,where);
    if(reports.has(m.id))fail(where,'duplicate projected report');
    reports.set(m.id,m);
  }
  for(const [i,raw] of list(x.entity_metadata,'entity_metadata').entries()){
    const where='entity_metadata['+i+']';
    const m=metadata(raw,scope,aliases,where);
    if(details.has(m.member_id))fail(where,'duplicate local entity metadata');
    details.set(m.member_id,m);
  }

  const refs=new Map();
  for(const [i,raw] of list(p.references,'zone_projection.references').entries()){
    const where='zone_projection.references['+i+']';
    const r=record(raw,['reference_id','member_ids','report_member_id'],where);
    const key=id(r.reference_id,where+'.reference_id');
    const members=explicitIds(r.member_ids,where+'.member_ids');
    const report=optionalId(r.report_member_id,where+'.report_member_id');
    if(refs.has(key)||members.some(member=>!memberships.has(member))||
        (report!==null&&!memberships.has(report)))
      fail(where,'duplicate reference or foreign projected membership');
    refs.set(key,r);
  }

  // This is a grouping index, not another role projection. Each role group
  // retains the exact existing W02 binding and every declared candidate
  // reference, including ambiguous ones. Listed members and the designated
  // report are distinct relationships; neither is an inferred role report.
  const role_groups=[],roleMembers=new Set(),moduleIds=new Set();
  function addRole(module_id,role,binding){
    const candidates=checkBinding(binding,role,refs,'role '+role);
    const memberIds=new Set();
    for(const ref of candidates){
      for(const member of ref.member_ids)memberIds.add(member);
      if(ref.report_member_id!==null)memberIds.add(ref.report_member_id);
    }
    const member_ids=freeze(Array.from(memberIds).sort(byId));
    member_ids.forEach(member=>roleMembers.add(member));
    role_groups.push(freeze({module_id,role,binding,references:freeze(candidates.slice()),member_ids}));
  }
  addRole(null,'presence',p.presence);
  const modules=list(p.modules,'zone_projection.modules').map((raw,i)=>{
    const where='zone_projection.modules['+i+']',m=record(raw,['module_id','roles'],where);
    const key=id(m.module_id,where+'.module_id');
    if(moduleIds.has(key))fail(where,'duplicate projected module');
    moduleIds.add(key);
    record(m.roles,['presence','light','lux'],where+'.roles');
    checkBinding(m.roles.presence,'presence',refs,where+'.roles.presence');
    if(!sameBinding(m.roles.presence,p.presence))fail(where,'contradictory shared presence binding');
    return m;
  }).sort((a,b)=>byId(a.module_id,b.module_id));
  for(const m of modules){
    addRole(m.module_id,'light',m.roles.light);
    addRole(m.module_id,'lux',m.roles.lux);
  }

  const groups=new Map(),devices=new Map(),unassigned_device_member_ids=[],unassigned_role_member_ids=[];
  const rows=Array.from(memberships.keys()).sort(byId).map(member_id=>{
    const report=reports.get(member_id)??null;
    const native=details.get(member_id)??null;
    const domain=native?.domain??null,device_class=native?.device_class??null;
    if(!groups.has(domain))groups.set(domain,new Map());
    const classes=groups.get(domain);
    if(!classes.has(device_class))classes.set(device_class,[]);
    classes.get(device_class).push(member_id);

    if(native===null||native.device_id===null)unassigned_device_member_ids.push(member_id);
    else{
      let device=devices.get(native.device_id);
      if(!device){
        device={device_id:native.device_id,label:null,member_ids:[]};
        devices.set(native.device_id,device);
      }
      if(native.device_label!==null){
        if(device.label!==null&&device.label!==native.device_label)
          fail('entity_metadata','conflicting supplied labels for the same native device identity');
        device.label=native.device_label;
      }
      device.member_ids.push(member_id);
    }
    if(!roleMembers.has(member_id))unassigned_role_member_ids.push(member_id);
    // Membership and report are the exact canonical existing objects. A
    // missing local report never becomes another zone's report; metadata
    // never supplies State. A label never replaces native identity.
    return freeze({member_id,entity_id:aliases.get(member_id),
      membership:memberships.get(member_id),native,report,report_status:stateStatus(report)});
  });

  const domain_groups=Array.from(groups.keys()).sort(byNullableId).map(domain=>{
    const classes=groups.get(domain);
    return freeze({domain,classes:freeze(Array.from(classes.keys()).sort(byNullableId).map(device_class=>
      freeze({device_class,member_ids:freeze(classes.get(device_class))})))});
  });
  const device_groups=Array.from(devices.values()).sort((a,b)=>byId(a.device_id,b.device_id)).map(d=>
    freeze({device_id:d.device_id,label:d.label,member_ids:freeze(d.member_ids)}));
  // New containers only: do not freeze, mutate or duplicate the original
  // W02 report, membership, binding or reference objects.
  return freeze({schema:VERSION,scope,rows:freeze(rows),domain_groups:freeze(domain_groups),
    device_groups:freeze(device_groups),role_groups:freeze(role_groups),
    unassigned_device_member_ids:freeze(unassigned_device_member_ids),
    unassigned_role_member_ids:freeze(unassigned_role_member_ids),statement_limit:LIMIT,
    ...(areaMeasurements!==null?{area_measurements:areaMeasurements}:{})});
}
