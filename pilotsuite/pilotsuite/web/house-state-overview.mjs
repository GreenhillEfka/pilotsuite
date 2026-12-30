/**
 * Passive House-State overview projection of already-produced W02 zone DTOs.
 *
 * One supplied snapshot, one global member table. The caller must supply
 * actual outputs of the existing zone-role-reference projection. This module
 * checks the composition identities/shape; it neither recreates W02's
 * normalization or role evaluation nor establishes provenance or freshness.
 * No acquisition, persistence, control, aggregate presence or inferred KPI.
 */
import {resolveNativeAnchorOccupancy,resolveAreaMeasurementReferences} from './zone-role-reference.mjs';

const VERSION = 'pilotsuite.passive-house-state/1';
const LIMIT = 'Zonenbezogene gemeldete Zustände und Zuordnungen bleiben getrennt. Gemeinsame Mitglieder werden nur einmal geführt. Fehlende oder widersprüchliche Meldungen sind kein Beleg für Abwesenheit; keine Schlussfolgerung über den Hauszustand.';
const byId = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const ROLE_STATUS = new Set(['known','absent','ambiguous','unavailable']);
const BASIS = new Set(['direct','effective']);
const fail = (where,reason) => { throw new TypeError(where+': '+reason); };

function record(value, keys, where) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype,null].includes(Object.getPrototypeOf(value)) ||
      Object.keys(value).length !== keys.length ||
      keys.some(key => !Object.hasOwn(value,key))) fail(where,'unexpected or missing record fields');
  return value;
}
function list(value, where) {
  if (!Array.isArray(value) || Array.from(value).some((_,index)=>!Object.hasOwn(value,index)))
    fail(where,'expected a complete explicit array');
  return value;
}
function id(value,where) {
  if (typeof value !== 'string' || value.length === 0 || value.trim() !== value)
    fail(where,'expected an existing exact identifier');
  return value;
}
function revision(value,where) {
  if (Number.isSafeInteger(value) && value>=0) return value;
  return id(value,where);
}
function optId(value,where) {
  return value===null ? null : id(value,where);
}
function optNumber(value,where) {
  if (value !== null && (typeof value !== 'number' || !Number.isFinite(value)))
    fail(where,'expected supplied finite number or null');
  return value;
}
function ordered(map) {
  return Array.from(map.keys()).sort(byId).map(key=>map.get(key));
}
function index(indexMap,key,value,where) {
  if (indexMap.has(key)) fail(where,'duplicate identity');
  indexMap.set(key,value);
}
function uniqueIds(value,where) {
  const values = list(value,where).map(v=>id(v,where));
  if(new Set(values).size!==values.length) fail(where,'duplicate referenced identity');
  return values;
}
function deepFreeze(value) {
  if(value!==null && typeof value==='object'){
    for(const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
function suppliedMember(raw,snapshot,where) {
  const m=record(raw,['id','snapshot_id','state','numeric','unit','brightnessPct','source_id','reported_at'],where);
  if (m.snapshot_id!==snapshot) fail(where,'mixed observation snapshot');
  const state=m.state;
  if(state!==null && typeof state!=='string') fail(where,'invalid supplied State text');
  const numeric=optNumber(m.numeric,where+'.numeric');
  const brightnessPct=optNumber(m.brightnessPct,where+'.brightnessPct');
  // Structural invariants of the normalized W02 output. Do not recalculate
  // a number from State, substitute a unit, or re-evaluate role usability.
  if ((state===null || state==='' || state==='unknown' || state==='unavailable') && numeric!==null)
    fail(where,'missing/unavailable State cannot carry a normalized numeric value');
  if (brightnessPct!==null && ((state!=='on' && state!=='off') || brightnessPct<0 || brightnessPct>100))
    fail(where,'invalid normalized brightness');
  return {id:id(m.id,where+'.id'), snapshot_id:snapshot, state, numeric,
    unit:optId(m.unit,where+'.unit'),brightnessPct,
    source_id:optId(m.source_id,where+'.source_id'),reported_at:optId(m.reported_at,where+'.reported_at')};
}
function sameMember(a,b) {
  // Both are reconstructed from the same exact W02 member fields. Preserve
  // every normalized field, including source identity and reported time.
  return Object.keys(a).every(key=>Object.is(a[key],b[key]));
}
function reference(raw,memberships,where) {
  const r=record(raw,['reference_id','member_ids','report_member_id'],where);
  const reference_id=id(r.reference_id,where+'.reference_id');
  const member_ids=uniqueIds(r.member_ids,where+'.member_ids');
  const report_member_id=optId(r.report_member_id,where+'.report_member_id');
  if (member_ids.some(member=>!memberships.has(member)) ||
      (report_member_id!==null && !memberships.has(report_member_id)))
    fail(where,'reference outside local declared membership');
  return {reference_id,member_ids,report_member_id};
}
function binding(raw,role,references,members,where) {
  const b=record(raw,['role','status','reason','reference_ids','reference_id','report_member_id'],where);
  if(b.role!==role || !ROLE_STATUS.has(b.status)) fail(where,'invalid supplied role binding');
  const reason=id(b.reason,where+'.reason');
  const reference_ids=uniqueIds(b.reference_ids,where+'.reference_ids');
  const reference_id=optId(b.reference_id,where+'.reference_id');
  const report_member_id=optId(b.report_member_id,where+'.report_member_id');
  if(reference_ids.some(ref=>!references.has(ref))) fail(where,'undeclared local reference');
  if(b.status==='absent' || b.status==='ambiguous'){
    if(reference_id!==null || report_member_id!==null ||
       (b.status==='absent' ? reference_ids.length!==0 : reference_ids.length<2))
      fail(where,'inconsistent supplied role binding shape');
  } else {
    if(reference_ids.length!==1 || reference_id!==reference_ids[0] ||
       references.get(reference_id).report_member_id!==report_member_id)
      fail(where,'inconsistent designated reference');
    if(b.status==='known' && (report_member_id===null || !members.has(report_member_id)))
      fail(where,'known binding without its supplied local report');
  }
  // The actual W02 classification and reason survive as supplied. No
  // re-ranking of references or recalculation from a shared global report.
  return {role,status:b.status,reason,reference_ids,reference_id,report_member_id};
}
function zoneDescription(raw,snapshot,where) {
  const z=record(raw,['zone_id','revision','snapshot_id','memberships','members','references','presence','modules',
    ...(raw&&typeof raw==='object'&&Object.hasOwn(raw,'presence_anchor_report')?['presence_anchor_report']:[]),
    ...(raw&&typeof raw==='object'&&Object.hasOwn(raw,'area_measurements')?['area_measurements']:[])],where);
  const zone_id=id(z.zone_id,where+'.zone_id');
  const zone_revision=revision(z.revision,where+'.revision');
  if(z.snapshot_id!==snapshot) fail(where,'mixed zone snapshot');
  const memberships=new Map(), members=new Map(), references=new Map(), modules=new Map();
  for(const [i,row] of list(z.memberships,where+'.memberships').entries()){
    const mWhere=where+'.memberships['+i+']';
    const m=record(row,['id','basis'],mWhere);
    const mid=id(m.id,mWhere+'.id');
    const basis=list(m.basis,mWhere+'.basis').slice();
    if(basis.some(b=>!BASIS.has(b)) || new Set(basis).size!==basis.length)
      fail(mWhere,'invalid explicit membership basis');
    index(memberships,mid,{id:mid,basis},mWhere);
  }
  for(const [i,row] of list(z.members,where+'.members').entries()){
    const mWhere=where+'.members['+i+']';
    const member=suppliedMember(row,snapshot,mWhere);
    if(!memberships.has(member.id)) fail(mWhere,'observation outside declared membership');
    index(members,member.id,member,mWhere);
  }
  for(const [i,row] of list(z.references,where+'.references').entries()){
    const rWhere=where+'.references['+i+']';
    const ref=reference(row,memberships,rWhere);
    index(references,ref.reference_id,ref,rWhere);
  }
  const presence=binding(z.presence,'presence',references,members,where+'.presence');
  for(const [i,row] of list(z.modules,where+'.modules').entries()){
    const mWhere=where+'.modules['+i+']';
    const module=record(row,['module_id','roles'],mWhere);
    const module_id=id(module.module_id,mWhere+'.module_id');
    const roles=record(module.roles,['presence','light','lux'],mWhere+'.roles');
    const modulePresence=binding(roles.presence,'presence',references,members,mWhere+'.roles.presence');
    if(JSON.stringify(modulePresence)!==JSON.stringify(presence))
      fail(mWhere,'module has a different supplied zone presence binding');
    index(modules,module_id,{module_id,roles:{presence:modulePresence,
      light:binding(roles.light,'light',references,members,mWhere+'.roles.light'),
      lux:binding(roles.lux,'lux',references,members,mWhere+'.roles.lux')}},mWhere);
  }
  const presenceMember=presence.report_member_id===null ? null : members.get(presence.report_member_id);
  if(presence.status==='known' && (!presenceMember || !['on','off'].includes(presenceMember.state)))
    fail(where,'known supplied presence has no reported on/off State');
  const nativeOccupancy=resolveNativeAnchorOccupancy(z),areaMeasurements=resolveAreaMeasurementReferences(z);
  return {zone_id,revision:zone_revision,snapshot_id:snapshot,memberships,members,references,presence,modules,nativeOccupancy,areaMeasurements};
}
function memberPool(zones,snapshot) {
  const pool=new Map();
  for(const zone of ordered(zones)){
    for(const member of ordered(zone.memberships)){
      const observation=zone.members.get(member.id) || null;
      let entry=pool.get(member.id);
      if(!entry){
        entry={id:member.id,snapshot_id:snapshot,memberships:[],suppliedIn:[],first:null,conflict:false};
        pool.set(member.id,entry);
      }
      entry.memberships.push({zone_id:zone.zone_id,revision:zone.revision,basis:[...member.basis],
        report_supplied:observation!==null});
      if(observation!==null){
        entry.suppliedIn.push(zone.zone_id);
        if(entry.first===null) entry.first=observation;
        else if(!sameMember(entry.first,observation)) entry.conflict=true;
      }
    }
  }
  const result=new Map();
  for(const m of ordered(pool)){
    // No chosen newest/first value leaks from a conflicting member identity.
    // Missing a report in one zone does not invalidate a supplied report in
    // another zone, nor does the global value become a local report there.
    const status=m.conflict ? 'conflicting_reports' : m.first===null ? 'not_supplied' : 'consistent_supplied';
    result.set(m.id,{id:m.id,snapshot_id:m.snapshot_id,memberships:m.memberships,
      report:{status,supplied_in_zone_ids:m.suppliedIn,value:m.conflict ? null : m.first}});
  }
  return result;
}
function zoneOutput(z,pool) {
  const memberId=z.presence.report_member_id;
  const local=memberId===null ? null : (z.members.get(memberId) || null);
  const global=memberId===null ? null : pool.get(memberId);
  // Preserve the supplied zone binding and its exact locally supplied State
  // separately from the global report status. A conflicting shared report
  // cannot be selected as the unambiguous overview value.
  const suppliedState=z.presence.status==='known' ? local.state : null;
  const conflicting=global!==null && global.report.status==='conflicting_reports';
  return {zone_id:z.zone_id,revision:z.revision,snapshot_id:z.snapshot_id,
    memberships:ordered(z.memberships),references:ordered(z.references),
    presence:z.presence,
    reported_presence:{
      report_member_id:memberId,
      supplied_in_zone:local!==null,
      supplied_state:suppliedState,
      global_report_status:global===null ? null : global.report.status,
      display_state:conflicting ? null : suppliedState
    },
    modules:ordered(z.modules),
    // Native zone occupancy is a separate local fact, never a global member
    // or the ordinary role report. Preserve the prior role summary exactly.
    ...(z.nativeOccupancy.declared?{native_zone_occupancy:{source:'native_anchor',
      status:z.nativeOccupancy.status,display_state:z.nativeOccupancy.display_state,
      report:z.nativeOccupancy.status==='reported'?z.nativeOccupancy.report:null}}:{}),
    ...(z.areaMeasurements!==null?{area_measurements:z.areaMeasurements}:{})};
}

// A voluntary declared profile is only presentation metadata for an already
// supplied zone. It never explains, starts, or changes an observed member.
const PROFILE_FIELDS=['profile_id','label'];
const PROFILE_SCOPE=['zone_id','revision','snapshot_id'];
const profileOwn=(o,k)=>Object.hasOwn(o,k);
const profilePlain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(v));
const profileId=v=>typeof v==='string'&&v.length>0&&v.trim()===v;
function profileRecord(v,required,optional=[]){
  return profilePlain(v)&&required.every(key=>profileOwn(v,key))&&
    Reflect.ownKeys(v).every(key=>required.includes(key)||optional.includes(key));
}
const profileNeutral=(status,reason)=>({status,reason,profile_id:null,label:null,media_member_id:null});
function profileSelection(row,zone){
  if(!profileRecord(row,['scope','selection'])||!profileRecord(row.scope,PROFILE_SCOPE))
    return profileNeutral('invalid','INVALID_PROFILE_SELECTION');
  if(!PROFILE_SCOPE.every(key=>Object.is(row.scope[key],zone[key])))
    return profileNeutral('context_mismatch','PROFILE_SELECTION_SCOPE_MISMATCH');
  if(row.selection===null)return profileNeutral('not_selected','EXPLICIT_NO_PROFILE_SELECTED');
  const s=row.selection;
  if(!profileRecord(s,PROFILE_FIELDS,['media_member_id'])||!profileId(s.profile_id)||
    typeof s.label!=='string'||s.label.trim().length===0)
    return profileNeutral('invalid','INVALID_PROFILE_SELECTION');
  const member=profileOwn(s,'media_member_id')?s.media_member_id:null;
  if(member!==null&&!profileId(member))return profileNeutral('invalid','INVALID_PROFILE_SELECTION');
  // The relation is explicitly declared by the caller. The existing W02
  // membership is enough to check locality, not infer any media capability.
  if(member!==null&&!zone.memberships.has(member))
    return profileNeutral('context_mismatch','PROFILE_MEDIA_MEMBER_NOT_LOCAL');
  return {status:'selected',reason:'EXPLICIT_PROFILE_SELECTED',profile_id:s.profile_id,
    label:s.label,media_member_id:member};
}
function suppliedProfiles(value,zones){
  const result=new Map(),claims=new Map();
  const neutralAll=()=>{
    for(const zoneId of zones.keys())result.set(zoneId,profileNeutral('invalid','INVALID_PROFILE_SELECTION_LIST'));
    return result;
  };
  if(!Array.isArray(value)||!Array.from({length:value.length},(_,i)=>profileOwn(value,i)).every(Boolean))
    return neutralAll();
  for(const row of value){
    // A row without an identifiable zone cannot be safely assigned to a
    // particular existing zone. Keep the optional list neutral as a whole.
    if(!profilePlain(row)||!profilePlain(row.scope)||!profileId(row.scope.zone_id))return neutralAll();
    const zoneId=row.scope.zone_id;
    if(!zones.has(zoneId))continue; // a foreign declaration creates no zone or profile
    const local=claims.get(zoneId)??[];
    local.push(row);claims.set(zoneId,local);
  }
  for(const [zoneId,zone] of zones){
    const local=claims.get(zoneId)??[];
    // Never choose first or newest when a zone has more than one claim, even
    // when the declared profile identity/label is identical.
    result.set(zoneId,local.length===0?profileNeutral('not_supplied','NO_PROFILE_SELECTION_SUPPLIED'):
      local.length!==1?profileNeutral('ambiguous','MULTIPLE_PROFILE_SELECTIONS'):
      profileSelection(local[0],zone));
  }
  return result;
}

/**
 * Input: {snapshot_id, zones:[actual projectZoneRoleReferences DTO, ...],
 *   profile_selections?:[{scope:{zone_id,revision,snapshot_id},
 *     selection:null|{profile_id,label,media_member_id?}}]}.
 * Selection is the caller's explicit voluntary declaration, not proof of a
 * user gesture, media playback, atmosphere or rule effect. An explicit null
 * selection is distinct from an absent zone declaration. Omission of the
 * optional list preserves the exact prior House output with no profile field.
 * The optional media_member_id is only an explicitly linked local member.
 * No chosen profile or media relation is inferred from observed State.
 * A global member exists only by an explicitly supplied membership row.
 * Same opaque member ID across zones denotes one member within this snapshot,
 * not two physical devices and not a guessed relocation. A present global
 * report cannot upgrade an unavailable local role binding. All zones,
 * memberships and modules remain independent with their original revisions.
 */
export function projectHouseState(input) {
  const hasProfiles=input!==null&&typeof input==='object'&&Object.hasOwn(input,'profile_selections');
  const x=record(input,['snapshot_id','zones',...(hasProfiles?['profile_selections']:[])],'house');
  const snapshot_id=id(x.snapshot_id,'house.snapshot_id');
  const zoneIndex=new Map();
  for(const [i,raw] of list(x.zones,'house.zones').entries()){
    const zone=zoneDescription(raw,snapshot_id,'house.zones['+i+']');
    index(zoneIndex,zone.zone_id,zone,'house.zones['+i+']');
  }
  const pool=memberPool(zoneIndex,snapshot_id);
  const profiles=hasProfiles?suppliedProfiles(x.profile_selections,zoneIndex):null;
  return deepFreeze({schema:VERSION,snapshot_id,
    zones:ordered(zoneIndex).map(z=>{
      const output=zoneOutput(z,pool);
      if(profiles!==null)output.selected_profile=profiles.get(z.zone_id);
      return output;
    }),
    members:ordered(pool),statement_limit:LIMIT});
}
