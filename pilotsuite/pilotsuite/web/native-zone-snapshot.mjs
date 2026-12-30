/**
 * Host-neutral bridge from already supplied native-like state records and a
 * single explicitly declared zone definition to the common W02 projection.
 * The caller alone supplies existing entity/member aliases and assignments.
 * No acquisition, registry lookup, role discovery, permission or action.
 */
import { projectZoneRoleReferences } from './zone-role-reference.mjs';

const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(v));
const id = v => typeof v === 'string' && v.length > 0 && v.trim() === v;
const fail = reason => { throw new TypeError(reason); };
function fields(value,required,optional,where) {
  if (!plain(value) || !required.every(k=>Object.hasOwn(value,k)) ||
      Object.keys(value).some(k=>!required.includes(k)&&!optional.includes(k))) fail(where);
  return value;
}
function rows(value,where) {
  if (!Array.isArray(value) || !Array.from({length:value.length},(_,i)=>i).every(i=>Object.hasOwn(value,i)))
    fail(where);
  return value;
}

// One existing native-like record mapping, used for ordinary reports and the
// explicitly separate anchor report. W02 still owns all normalized values.
function observationRow(r,member_id,snapshot_id) {
  const n=r.entity;
  const row={id:member_id,snapshot_id,state:n.state};
  if (Object.hasOwn(n,'attributes') && Object.hasOwn(n.attributes,'unit_of_measurement'))
    row.unit=n.attributes.unit_of_measurement;
  for(const key of ['numeric','brightnessPct','source_id','reported_at'])
    if(Object.hasOwn(r,key)) row[key]=r[key];
  return row;
}

/**
 * definition: {zone_id,revision,memberships:[{member_id,entity_id,basis}],
 *   module_ids:[module_id],assignments:[{module_id,role,reference_id,member_ids,report_member_id}],
 *   presence_anchor_alias?:null|{member_id,entity_id}}
 * snapshot: {snapshot_id,records:[{snapshot_id,entity:{entity_id,state,attributes?},
 *   numeric?,brightnessPct?,source_id?,reported_at?}],presence_anchor_record?:null|sameRecordShape}
 * The anchor alias must be an explicitly supplied existing native binary_sensor
 * zone anchor, separate from ordinary aliases. This is a declared report
 * subject, never a role assignment or inferred identity from an entity name.
 *
 * Each entity is the already supplied native-like state record. Other entity
 * fields/attributes are neither read nor passed through. Numeric/brightness
 * and source/report time are explicitly supplied normalized metadata, never
 * created from State text, native brightness, last_updated or labels.
 * Optional definition.area_measurements is an explicitly scoped native Area
 * declaration. snapshot.area_measurement_reporter_metadata contains only
 * already supplied native registry/class evidence; W02 qualifies the same
 * existing alias and canonical report. Never create an ordinary member.
 * Returns the exact result of W02. Missing member records are not synthesized.
 */
export function projectNativeZoneSnapshot(definition,snapshot) {
  const d=fields(definition,['zone_id','revision','memberships','module_ids','assignments'],['presence_anchor_alias','area_measurements'],
    'Expected one explicit zone definition.');
  const s=fields(snapshot,['snapshot_id','records'],['presence_anchor_record','area_measurement_reporter_metadata'],'Expected one declared observation snapshot.');
  const {zone_id,revision}=d, {snapshot_id}=s;
  if (!id(zone_id) || !(id(revision)||(Number.isSafeInteger(revision)&&revision>=0)) || !id(snapshot_id))
    fail('Invalid zone, revision or snapshot identity.');
  const alias=new Map(), memberIds=new Set(), memberships=[];
  for(const raw of rows(d.memberships,'Expected complete explicit memberships.')) {
    const m=fields(raw,['member_id','entity_id','basis'],[],'Invalid explicit membership alias.');
    if (!id(m.member_id)||!id(m.entity_id)||memberIds.has(m.member_id)||alias.has(m.entity_id))
      fail('Missing or conflicting member/entity alias.');
    memberIds.add(m.member_id);
    alias.set(m.entity_id,m.member_id);
    memberships.push({id:m.member_id,basis:rows(m.basis,'Expected declared membership basis.').slice()});
  }
  const anchorDeclared=Object.hasOwn(d,'presence_anchor_alias');
  const anchorRecordDeclared=Object.hasOwn(s,'presence_anchor_record');
  if (!anchorDeclared && anchorRecordDeclared) fail('Native anchor record needs an explicit anchor declaration.');
  let anchor=null;
  if (anchorDeclared && d.presence_anchor_alias!==null) {
    const a=fields(d.presence_anchor_alias,['member_id','entity_id'],[],'Invalid explicit native anchor alias.');
    const {member_id,entity_id}=a;
    if (!id(member_id)||!id(entity_id)||!entity_id.startsWith('binary_sensor.')||
        entity_id.length<='binary_sensor.'.length||memberIds.has(member_id)||alias.has(entity_id))
      fail('Invalid or conflicting native anchor alias.');
    anchor={member_id,entity_id};
  }
  if (!anchor && anchorRecordDeclared && s.presence_anchor_record!==null)
    fail('Native anchor record needs a qualified explicit anchor alias.');

  const modules=rows(d.module_ids,'Expected declared module identities.').map(module_id=>
    ({zone_id,revision,module_id}));
  const assignments=rows(d.assignments,'Expected declared role assignments.').map(raw=>{
    const a=fields(raw,['module_id','role','reference_id','member_ids','report_member_id'],[],
      'Invalid explicit role assignment.');
    return {zone_id,revision,module_id:a.module_id,role:a.role,reference_id:a.reference_id,
      member_ids:rows(a.member_ids,'Expected explicit reference member identities.').slice(),
      report_member_id:a.report_member_id};
  });
  const members=[], observed=new Set();
  for(const raw of rows(s.records,'Expected complete supplied observation records.')) {
    const r=fields(raw,['snapshot_id','entity'],['numeric','brightnessPct','source_id','reported_at'],
      'Invalid supplied observation wrapper.');
    const n=r.entity;
    if (r.snapshot_id!==snapshot_id || !plain(n) ||
        !Object.hasOwn(n,'entity_id') || !Object.hasOwn(n,'state') || !id(n.entity_id) ||
        !alias.has(n.entity_id) || observed.has(n.entity_id))
      fail('Foreign, duplicate or mismatched observation identity.');
    if (Object.hasOwn(n,'attributes') && !plain(n.attributes))
      fail('Invalid native attributes.');
    observed.add(n.entity_id);
    members.push(observationRow(r,alias.get(n.entity_id),snapshot_id));
  }
  // Existing W02 performs all canonical role, declaration, membership and
  // typed report qualification. Do not copy/reinterpret its output.
  const input={zone_id,revision,snapshot_id,memberships,members,modules,assignments};
  const areaDeclared=Object.hasOwn(d,'area_measurements');
  const areaMetadataDeclared=Object.hasOwn(s,'area_measurement_reporter_metadata');
  if(!areaDeclared&&areaMetadataDeclared)fail('Native Area metadata needs an explicit Area declaration.');
  if(areaDeclared)input.area_measurements={
    declaration:d.area_measurements,
    // Existing exact aliases and already supplied native registry/class rows.
    // No Area or State lookup and no inference from labels/names.
    member_aliases:d.memberships,
    reporter_metadata:areaMetadataDeclared?s.area_measurement_reporter_metadata:[],
  };
  if (anchorDeclared) {
    let report=null;
    if (anchor && anchorRecordDeclared && s.presence_anchor_record!==null) {
      const r=fields(s.presence_anchor_record,['snapshot_id','entity'],
        ['numeric','brightnessPct','source_id','reported_at'],'Invalid native anchor observation wrapper.');
      const n=r.entity;
      if(r.snapshot_id!==snapshot_id||!plain(n)||!Object.hasOwn(n,'entity_id')||
          !Object.hasOwn(n,'state')||n.entity_id!==anchor.entity_id)
        fail('Foreign or mismatched native anchor observation.');
      if(Object.hasOwn(n,'attributes')&&!plain(n.attributes))fail('Invalid native anchor attributes.');
      report=observationRow(r,anchor.member_id,snapshot_id);
    }
    input.presence_anchor_report=anchor===null?null:{id:anchor.member_id,report};
  }
  return projectZoneRoleReferences(input);
}
