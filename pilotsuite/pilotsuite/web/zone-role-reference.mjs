/**
 * Shared passive zone/role/reference projection.
 *
 * All identifiers, memberships, role assignments and observations are already
 * supplied by the caller. This module does not obtain, authorize, aggregate,
 * persist, or act on household data. A reference is not an implicit sensor
 * selection; report_member_id identifies the designated existing report.
 */

export class ZoneRoleInputError extends TypeError {
  constructor(message) {
    super(message);
    this.name = 'ZoneRoleInputError';
  }
}

const fail = message => { throw new ZoneRoleInputError(message); };
const freeze = Object.freeze;
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const byId = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const ROLE_NAMES = freeze(['presence', 'light', 'lux']);
const BASIS_NAMES = freeze(['direct', 'effective']);

function record(value, required, optional = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    fail('Expected a plain input record.');
  }
  if (required.some(key => !own(value, key)) ||
      Object.keys(value).some(key => !required.includes(key) && !optional.includes(key))) {
    fail('Missing or unexpected input field.');
  }
  return value;
}

function array(value) {
  if (!Array.isArray(value) || Array.from(value).some((_, index) => !own(value, index))) {
    fail('Expected an explicit input list.');
  }
  return value;
}

function identifier(value) {
  if (typeof value !== 'string' || value.length === 0 || value.trim() !== value) {
    fail('Expected an existing nonempty exact identifier.');
  }
  return value;
}

function revision(value) {
  if ((typeof value === 'string' && value.length > 0 && value.trim() === value) ||
      (Number.isSafeInteger(value) && value >= 0)) return value;
  fail('Expected an existing nonempty revision string or nonnegative safe integer.');
}

function optionalText(value) {
  return value === undefined || value === null ? null : identifier(value);
}

function uniqueIds(list) {
  const values = array(list).map(identifier);
  if (new Set(values).size !== values.length) fail('Duplicate member identity in a list.');
  return values.sort(byId);
}

function sameScope(value, zoneId, zoneRevision) {
  if (value.zone_id !== zoneId || value.revision !== zoneRevision) {
    fail('Mixed zone identity or definition revision.');
  }
}

function sameIds(a, b) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function isReportedState(value) {
  return typeof value === 'string' && value !== '' &&
    value !== 'unknown' && value !== 'unavailable';
}

// The number is not generated from the State string. It is an already supplied
// numeric projection; require the declared projection to agree before displaying it.
function coherentNumeric(state, value) {
  return isReportedState(state) && typeof value === 'number' && Number.isFinite(value) &&
    /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(state) &&
    Number(state) === value &&
    // A nonzero decimal can underflow to floating-point zero. Only a genuinely
    // zero significand may carry a supplied numeric zero.
    (value !== 0 || !/[1-9]/.test(state.split(/[eE]/, 1)[0])) ? value : null;
}

function normalizeMember(row, snapshotId) {
  record(row, ['id', 'snapshot_id', 'state'],
    ['numeric', 'unit', 'brightnessPct', 'source_id', 'reported_at']);
  if (row.snapshot_id !== snapshotId) fail('Mixed observation snapshot identity.');
  const id = identifier(row.id);
  if (row.state !== null && typeof row.state !== 'string') {
    fail('Expected reported State text or null.');
  }
  const state = row.state;
  const numeric = coherentNumeric(state, row.numeric);
  // A stale brightness attribute is not a switch state. Do not copy it into
  // an absent/unavailable reading or infer on/off from it.
  const brightnessPct = (state === 'on' || state === 'off') &&
    typeof row.brightnessPct === 'number' && Number.isFinite(row.brightnessPct) &&
    row.brightnessPct >= 0 && row.brightnessPct <= 100 ? row.brightnessPct : null;
  const unit = typeof row.unit === 'string' && row.unit !== '' &&
    row.unit.trim() === row.unit ? row.unit : null;
  return freeze({
    id, snapshot_id: snapshotId, state, numeric, unit, brightnessPct,
    source_id: optionalText(row.source_id), reported_at: optionalText(row.reported_at),
  });
}

// Optional native zone-anchor report is a separate, explicitly declared
// report subject. It is never an ordinary member or role reference.
function normalizePresenceAnchor(value, snapshotId, memberships) {
  if (value === null) return null;
  record(value, ['id', 'report']);
  const id = identifier(value.id);
  if (memberships.has(id)) fail('Presence anchor report collides with ordinary membership.');
  if (value.report === null) return freeze({id, report:null});
  const report = normalizeMember(value.report, snapshotId);
  if (report.id !== id) fail('Presence anchor report identity differs from its declaration.');
  return freeze({id, report});
}

function reportUsable(role, observed) {
  if (!observed || !isReportedState(observed.state)) return false;
  if (role === 'presence' || role === 'light') {
    return observed.state === 'on' || observed.state === 'off';
  }
  // The actual assigned reference must report illuminance with its unit.
  // Brightness percentages and other sensor units are not lux measurements.
  return observed.unit === 'lx' && observed.numeric !== null && observed.numeric >= 0;
}

function binding(role, candidates, observations) {
  const reference_ids = freeze(candidates.map(ref => ref.reference_id).sort(byId));
  const result = (status, reason, reference_id = null, report_member_id = null) =>
    freeze({role, status, reason, reference_ids, reference_id, report_member_id});

  if (!candidates.length) return result('absent', 'NO_DECLARATION');
  if (candidates.length !== 1) return result('ambiguous', 'MULTIPLE_REFERENCES');
  const {reference_id, report_member_id} = candidates[0];
  if (report_member_id === null) {
    return result('unavailable', 'REPORT_NOT_DECLARED', reference_id);
  }
  const observed = observations.get(report_member_id);
  if (!observed) {
    return result('unavailable', 'REPORT_NOT_SUPPLIED', reference_id, report_member_id);
  }
  if (!reportUsable(role, observed)) {
    return result('unavailable', 'REPORT_UNAVAILABLE', reference_id, report_member_id);
  }
  return result('known', 'REPORTED', reference_id, report_member_id);
}

// Optional native Area measurement references are room-wide uses of the same
// canonical reference map. They are not module roles, sensor aggregators,
// native entity identities, or commands. The caller supplies the actual Area
// scope, native fields, aliases and current reporter metadata.
const AREA_SCOPE = freeze(['zone_id','revision','snapshot_id']);
const AREA_CLASSES = freeze([
  freeze({key:'temperature',field:'temperature_entity_id',explicit:'temperature_reference_id',native_class:'temperature'}),
  freeze({key:'relative_humidity',field:'humidity_entity_id',explicit:'humidity_reference_id',native_class:'humidity'}),
]);
const AREA_METADATA = freeze(['snapshot_id','member_id','entity_id','registry_id','area_id','domain','device_class']);
const AREA_BINDING = freeze(['measurement_class','field','entity_id','configuration_status','reason',
  'reference_basis','reference_id','report_member_id','reporter_metadata','report_status','report_reason']);
const areaId = value => typeof value === 'string' && value.length > 0 && value.trim() === value;
const areaRev = value => areaId(value) || Number.isSafeInteger(value) && value >= 0;
const areaPlain = value => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  [Object.prototype,null].includes(Object.getPrototypeOf(value));
const areaField = (row, key) => {
  const d = Object.getOwnPropertyDescriptor(row,key);
  return !!d?.enumerable && own(d,'value');
};
function areaRecord(row,required,optional=[]){
  return areaPlain(row) && required.every(key=>areaField(row,key)) &&
    Reflect.ownKeys(row).every(key=>typeof key==='string' && [...required,...optional].includes(key) && areaField(row,key));
}
function areaList(rows){
  return Array.isArray(rows) && Reflect.ownKeys(rows).length === rows.length + 1 &&
    Array.from({length:rows.length},(_,i)=>areaField(rows,i)).every(Boolean);
}
function areaScopeMatch(row,scope){
  return areaRecord(row,AREA_SCOPE) && areaId(row.zone_id) && areaRev(row.revision) &&
    areaId(row.snapshot_id) && AREA_SCOPE.every(key=>row[key]===scope[key]);
}
function areaKey(area_id,field){
  return 'ha-area:'+encodeURIComponent(area_id)+':'+field;
}
function areaReporterType(row,scope,area_id,entity_id,member_id,kind){
  return areaRecord(row,AREA_METADATA) && row.snapshot_id===scope.snapshot_id &&
    row.area_id===area_id && row.entity_id===entity_id && areaId(row.member_id) &&
    row.member_id===member_id && typeof row.registry_id==='string' &&
    /^[0-9a-f]{32}$/.test(row.registry_id) &&
    (!member_id.startsWith('registry:') || member_id==='registry:'+row.registry_id) &&
    row.domain==='sensor' && entity_id.startsWith('sensor.') && entity_id.length>'sensor.'.length &&
    row.device_class===kind.native_class;
}
function areaReportState(kind,report){
  if(!report)return ['not_supplied','REPORT_NOT_SUPPLIED'];
  if(report.state==='unavailable')return ['unavailable','REPORT_UNAVAILABLE'];
  if(!isReportedState(report.state))return ['unknown','REPORT_UNKNOWN'];
  if(kind.key==='temperature' ? !['°C','°F'].includes(report.unit) : report.unit!=='%')
    return ['invalid','REPORT_UNIT_MISMATCH'];
  if(typeof report.numeric!=='number' || !Number.isFinite(report.numeric) ||
     !Object.is(coherentNumeric(report.state,report.numeric),report.numeric))
    return ['invalid','REPORT_VALUE_INVALID'];
  if(kind.key==='temperature' ?
    report.numeric < (report.unit==='°C'?-273.15:-459.67) : report.numeric<0 || report.numeric>100)
    return ['invalid','REPORT_VALUE_INVALID'];
  return ['reported','REPORTED'];
}
function areaNeutral(kind,status,reason,entity_id=null){
  return freeze({measurement_class:kind.key,field:kind.field,entity_id,
    configuration_status:status,reason,reference_basis:null,reference_id:null,
    report_member_id:null,reporter_metadata:null,report_status:'not_applicable',
    report_reason:'REFERENCE_NOT_CONFIGURED'});
}
function configuredAreaBinding(kind,entity_id,reference_basis,reference,metadata,observations){
  const [report_status,report_reason]=areaReportState(kind,observations.get(reference.report_member_id));
  return freeze({measurement_class:kind.key,field:kind.field,entity_id,
    configuration_status:'configured',reason:'REFERENCE_CONFIGURED',reference_basis,
    reference_id:reference.reference_id,report_member_id:reference.report_member_id,
    reporter_metadata:freeze({...metadata}),report_status,report_reason});
}
function roomAreaOutput(scope,area_id,bindings){
  return freeze({scope:freeze({...scope}),area_id,bindings:freeze(Object.fromEntries(
    AREA_CLASSES.map(kind=>[kind.key,bindings.get(kind.key)])))});
}
function neutralAreaOutput(scope,reason){
  return roomAreaOutput(scope,null,new Map(AREA_CLASSES.map(kind=>
    [kind.key,areaNeutral(kind,'unresolved',reason)])));
}
function projectAreaMeasurements(input,scope,memberships,observations,references){
  if(!areaRecord(input,['declaration','member_aliases','reporter_metadata']))return neutralAreaOutput(scope,'AREA_CONTEXT_INVALID');
  const d=input.declaration;
  if(!areaRecord(d,['scope','area_id'],AREA_CLASSES.flatMap(kind=>[kind.field,kind.explicit])) ||
    !areaScopeMatch(d.scope,scope) || !areaId(d.area_id))return neutralAreaOutput(scope,'AREA_CONTEXT_INVALID');
  try{areaKey(d.area_id,AREA_CLASSES[0].field);}catch(error){
    if(error instanceof URIError)return neutralAreaOutput(scope,'AREA_CONTEXT_INVALID');
    throw error;
  }
  const aliases=new Map(),aliasMembers=new Set();
  let aliasesOk=areaList(input.member_aliases);
  if(aliasesOk)for(const row of input.member_aliases){
    if(!areaRecord(row,['member_id','entity_id','basis'])||!areaId(row.member_id)||!areaId(row.entity_id)||
      aliases.has(row.entity_id)||aliasMembers.has(row.member_id)||!memberships.has(row.member_id)||
      !areaList(row.basis)||new Set(row.basis).size!==row.basis.length||
      !sameIds(row.basis.slice().sort(byId),memberships.get(row.member_id).basis.slice().sort(byId))){
      aliasesOk=false;break;
    }
    aliases.set(row.entity_id,row.member_id);aliasMembers.add(row.member_id);
  }
  aliasesOk=aliasesOk&&aliasMembers.size===memberships.size;
  const metadata=input.reporter_metadata;
  const metadataOk=areaList(metadata)&&metadata.every(row=>areaRecord(row,AREA_METADATA));
  const bindings=new Map(),plans=[];
  for(const kind of AREA_CLASSES){
    if(!own(d,kind.field)){bindings.set(kind.key,areaNeutral(kind,'not_declared','AREA_FIELD_NOT_SUPPLIED'));continue;}
    const entity_id=d[kind.field];
    if(entity_id===null){bindings.set(kind.key,areaNeutral(kind,'not_configured','AREA_FIELD_NULL'));continue;}
    if(!areaId(entity_id)){bindings.set(kind.key,areaNeutral(kind,'unresolved','AREA_FIELD_INVALID'));continue;}
    const unresolved=reason=>areaNeutral(kind,'unresolved',reason,entity_id);
    const member_id=aliases.get(entity_id);
    if(!aliasesOk||!member_id){bindings.set(kind.key,unresolved('REPORT_MEMBER_UNRESOLVED'));continue;}
    if(!metadataOk){bindings.set(kind.key,unresolved('REPORTER_METADATA_INVALID'));continue;}
    const rows=metadata.filter(row=>row.entity_id===entity_id);
    if(rows.length!==1){bindings.set(kind.key,unresolved(rows.length?'REPORTER_METADATA_CONFLICT':'REPORTER_METADATA_MISSING'));continue;}
    const row=rows[0];
    if(metadata.filter(r=>r.member_id===row.member_id).length!==1 ||
       metadata.filter(r=>r.registry_id===row.registry_id).length!==1 ||
       !areaReporterType(row,scope,d.area_id,entity_id,member_id,kind)){
      bindings.set(kind.key,unresolved('REPORTER_METADATA_MISMATCH'));continue;
    }
    const explicit=own(d,kind.explicit);
    if(explicit&&!areaId(d[kind.explicit])){bindings.set(kind.key,unresolved('REFERENCE_ID_INVALID'));continue;}
    const reference_id=explicit?d[kind.explicit]:areaKey(d.area_id,kind.field);
    const previous=references.get(reference_id);
    if(previous&&(previous.report_member_id!==member_id||
      (!explicit&&!sameIds(previous.member_ids,[member_id])))){
      bindings.set(kind.key,unresolved('REFERENCE_ID_CONFLICT'));continue;
    }
    const reference=previous||freeze({reference_id,member_ids:freeze([member_id]),report_member_id:member_id});
    plans.push({kind,entity_id,row,reference_basis:explicit?'explicit_reference_id':'native_area_field',reference});
  }
  for(const plan of plans){
    const {kind,entity_id,reference_basis,reference,row}=plan;
    if(plans.filter(other=>other.reference.reference_id===reference.reference_id).length!==1){
      bindings.set(kind.key,areaNeutral(kind,'unresolved','REFERENCE_ID_CONFLICT',entity_id));continue;
    }
    references.set(reference.reference_id,reference);
    bindings.set(kind.key,configuredAreaBinding(kind,entity_id,reference_basis,reference,row,observations));
  }
  return roomAreaOutput(scope,d.area_id,bindings);
}
/** Validate and return the exact existing optional Area-reference descriptor.
 * Ordinary consumers retain the same canonical report/ref objects. No new
 * State, fallback, aggregation or query is performed. Omission stays null.
 */
export function resolveAreaMeasurementReferences(projection){
  if(!own(projection,'area_measurements'))return null;
  const a=projection.area_measurements;
  if(!areaRecord(a,['scope','area_id','bindings'])||!areaScopeMatch(a.scope,projection)||
    (a.area_id!==null&&!areaId(a.area_id))||!areaRecord(a.bindings,AREA_CLASSES.map(kind=>kind.key)))
    fail('Invalid supplied native Area measurement context.');
  const memberships=new Map(array(projection.memberships).map(row=>[identifier(row.id),row]));
  const observations=new Map(array(projection.members).map(row=>[identifier(row.id),row]));
  const references=new Map(array(projection.references).map(row=>[identifier(row.reference_id),row]));
  if(memberships.size!==projection.memberships.length||observations.size!==projection.members.length||
    references.size!==projection.references.length)fail('Duplicate identity in Area measurement projection.');
  const used=new Set(),usedEntities=new Set(),usedMembers=new Set(),usedRegistryIds=new Set();
  for(const kind of AREA_CLASSES){
    const binding=a.bindings[kind.key];
    if(!areaRecord(binding,AREA_BINDING)||binding.measurement_class!==kind.key||binding.field!==kind.field||
      (binding.entity_id!==null&&!areaId(binding.entity_id)))fail('Invalid native Area measurement binding.');
    if(binding.configuration_status==='configured'){
      const ref=references.get(binding.reference_id);
      if(a.area_id===null||binding.reason!=='REFERENCE_CONFIGURED'||!areaId(binding.entity_id)||
        !areaId(binding.reference_id)||!areaId(binding.report_member_id)||
        !memberships.has(binding.report_member_id)||!ref||
        !areaRecord(ref,['reference_id','member_ids','report_member_id'])||
        !areaList(ref.member_ids)||new Set(ref.member_ids).size!==ref.member_ids.length||
        ref.member_ids.some(id=>!memberships.has(id))||ref.report_member_id!==binding.report_member_id||
        used.has(binding.reference_id)||usedEntities.has(binding.entity_id)||usedMembers.has(binding.report_member_id)||
        !areaReporterType(binding.reporter_metadata,a.scope,a.area_id,binding.entity_id,binding.report_member_id,kind)||
        usedRegistryIds.has(binding.reporter_metadata.registry_id))
        fail('Inconsistent configured Area measurement reference.');
      if(binding.reference_basis==='native_area_field'){
        if(binding.reference_id!==areaKey(a.area_id,kind.field)||!sameIds(ref.member_ids,[binding.report_member_id]))
          fail('Invalid internal native Area-reference-use key.');
      }else if(binding.reference_basis!=='explicit_reference_id')fail('Invalid Area reference identity basis.');
      const report=observations.get(binding.report_member_id);
      if(report&&report.snapshot_id!==a.scope.snapshot_id)fail('Foreign Area reference report.');
      const [status,reason]=areaReportState(kind,report);
      if(binding.report_status!==status||binding.report_reason!==reason)fail('Area report status differs from existing W02 report.');
      used.add(binding.reference_id);
      usedEntities.add(binding.entity_id);
      usedMembers.add(binding.report_member_id);
      usedRegistryIds.add(binding.reporter_metadata.registry_id);
    }else{
      const reasons={
        not_declared:['AREA_FIELD_NOT_SUPPLIED'],
        not_configured:['AREA_FIELD_NULL'],
        unresolved:['AREA_CONTEXT_INVALID','AREA_FIELD_INVALID','REPORT_MEMBER_UNRESOLVED',
          'REPORTER_METADATA_INVALID','REPORTER_METADATA_MISSING','REPORTER_METADATA_CONFLICT',
          'REPORTER_METADATA_MISMATCH','REFERENCE_ID_INVALID','REFERENCE_ID_CONFLICT']
      };
      if(!own(reasons,binding.configuration_status)||!reasons[binding.configuration_status].includes(binding.reason)||
        (binding.configuration_status!=='unresolved'&&binding.entity_id!==null)||
        (a.area_id===null&&(binding.configuration_status!=='unresolved'||binding.reason!=='AREA_CONTEXT_INVALID'||binding.entity_id!==null))||
        binding.reference_basis!==null||binding.reference_id!==null||binding.report_member_id!==null||
        binding.reporter_metadata!==null||binding.report_status!=='not_applicable'||binding.report_reason!=='REFERENCE_NOT_CONFIGURED')
        fail('Inconsistent neutral Area measurement binding.');
    }
  }
  return a;
}

/**
 * Input: zone_id, revision, snapshot_id, memberships, members, modules, assignments.
 * The zone's single shared main presence reference is declared with module_id:null.
 * Light and lux role references are separately declared for existing module IDs.
 * Distinct candidates are ambiguous, not an instruction to select a substitute.
 * Errors in identity or record structure reject the complete input, never a partial
 * view. Missing/unsuitable reports are neutral typed binding results.
 */
export function projectZoneRoleReferences(input) {
  record(input, ['zone_id', 'revision', 'snapshot_id', 'memberships',
    'members', 'modules', 'assignments'], ['presence_anchor_report','area_measurements']);
  const zone_id = identifier(input.zone_id);
  const zoneRevision = revision(input.revision);
  const snapshot_id = identifier(input.snapshot_id);

  const memberships = new Map();
  for (const row of array(input.memberships)) {
    record(row, ['id', 'basis']);
    const id = identifier(row.id);
    if (memberships.has(id)) fail('Duplicate zone membership identity.');
    const basis = array(row.basis);
    if (basis.some(item => !BASIS_NAMES.includes(item)) || new Set(basis).size !== basis.length) {
      fail('Invalid or duplicate explicitly supplied membership basis.');
    }
    memberships.set(id, freeze({
      id, basis: freeze(BASIS_NAMES.filter(item => basis.includes(item))),
    }));
  }

  // Membership is an input consistency relation, never an access decision.
  const requireMember = id => {
    identifier(id);
    if (!memberships.has(id)) fail('Reference or observation outside declared membership.');
    return id;
  };
  const observations = new Map();
  for (const row of array(input.members)) {
    const member = normalizeMember(row, snapshot_id);
    requireMember(member.id);
    if (observations.has(member.id)) fail('Duplicate reported member identity.');
    observations.set(member.id, member);
  }

  const moduleCandidates = new Map();
  for (const row of array(input.modules)) {
    record(row, ['zone_id', 'revision', 'module_id']);
    sameScope(row, zone_id, zoneRevision);
    const moduleId = identifier(row.module_id);
    if (moduleCandidates.has(moduleId)) fail('Duplicate module identity.');
    moduleCandidates.set(moduleId, {light: [], lux: []});
  }

  const presenceCandidates = [];
  const references = new Map();
  for (const row of array(input.assignments)) {
    record(row, ['zone_id', 'revision', 'module_id', 'role', 'reference_id',
      'member_ids', 'report_member_id']);
    sameScope(row, zone_id, zoneRevision);
    if (!ROLE_NAMES.includes(row.role)) fail('Unknown declared role.');
    let candidates;
    if (row.role === 'presence') {
      if (row.module_id !== null) fail('Main presence reference is zone-level only.');
      candidates = presenceCandidates;
    } else {
      const moduleId = identifier(row.module_id);
      if (!moduleCandidates.has(moduleId)) fail('Assignment references an undeclared module.');
      candidates = moduleCandidates.get(moduleId)[row.role];
    }

    const reference_id = identifier(row.reference_id);
    if (candidates.some(ref => ref.reference_id === reference_id)) {
      fail('Duplicate reference declaration for one role.');
    }
    const member_ids = uniqueIds(row.member_ids);
    member_ids.forEach(requireMember);
    // A group report can itself be a declared zone member separate from its
    // listed source members. It still must be explicitly designated.
    const report_member_id = row.report_member_id === null ? null : requireMember(row.report_member_id);
    let reference = references.get(reference_id);
    if (reference) {
      if (!sameIds(reference.member_ids, member_ids) || reference.report_member_id !== report_member_id) {
        fail('Contradictory declarations for the same reference identity.');
      }
    } else {
      reference = freeze({reference_id, member_ids: freeze(member_ids), report_member_id});
      references.set(reference_id, reference);
    }
    candidates.push(reference);
  }

  const presence = binding('presence', presenceCandidates, observations);
  const modules = Array.from(moduleCandidates.keys()).sort(byId).map(module_id => {
    const candidates = moduleCandidates.get(module_id);
    return freeze({
      module_id,
      roles: freeze({
        presence,
        light: binding('light', candidates.light, observations),
        lux: binding('lux', candidates.lux, observations),
      }),
    });
  });
  const areaMeasurements = own(input,'area_measurements') ? projectAreaMeasurements(input.area_measurements,
    {zone_id,revision:zoneRevision,snapshot_id},memberships,observations,references) : null;
  const orderedValues = map => freeze(Array.from(map.keys()).sort(byId).map(key => map.get(key)));
  const result = {
    zone_id, revision: zoneRevision, snapshot_id,
    memberships: orderedValues(memberships),
    members: orderedValues(observations),
    references: orderedValues(references),
    presence, modules: freeze(modules),
  };
  // Omission preserves the exact legacy eight-field output. Explicit null is
  // a declared neutral anchor-report case, not an ordinary presence fallback.
  if (own(input, 'presence_anchor_report')) {
    result.presence_anchor_report = normalizePresenceAnchor(input.presence_anchor_report, snapshot_id, memberships);
  }
  if(areaMeasurements!==null)result.area_measurements=areaMeasurements;
  return freeze(result);
}

/**
 * Resolve the separately declared native effective-zone occupancy report.
 * Explicitly omitted field means the caller retains its existing legacy
 * presentation; a present null, missing report or unsuitable State remains
 * neutral, never a fallback to an ordinary role binding or another member.
 * Return the exact canonical report object, not another report or inference.
 */
export function resolveNativeAnchorOccupancy(projection) {
  if (!projection || typeof projection !== 'object' || Array.isArray(projection))
    fail('Expected the existing projected zone.');
  if (!own(projection, 'presence_anchor_report')) return freeze({declared:false});
  const value = projection.presence_anchor_report;
  const result = (id, report, status, display_state = null) =>
    freeze({declared:true, id, report, status, display_state});
  if (value === null) return result(null, null, 'not_supplied');
  record(value, ['id', 'report']);
  const id = identifier(value.id);
  const snapshotId = identifier(projection.snapshot_id);
  if (array(projection.memberships).some(m => m.id === id))
    fail('Presence anchor report collides with ordinary membership.');
  if (value.report === null) return result(id, null, 'not_supplied');
  const report = record(value.report, ['id', 'snapshot_id', 'state', 'numeric', 'unit',
    'brightnessPct', 'source_id', 'reported_at']);
  if (report.id !== id || report.snapshot_id !== snapshotId ||
      (report.state !== null && typeof report.state !== 'string'))
    fail('Presence anchor report differs from the declared identity or snapshot.');
  // This is an already canonical report, not another native observation.
  // Reuse the existing normalization as an idempotence check only. Reject a
  // contradictory representation; preserve the exact supplied report object.
  const canonical = normalizeMember(report, snapshotId);
  if (!Object.keys(canonical).every(key => Object.is(canonical[key], report[key])))
    fail('Presence anchor report is not already canonical.');
  if (reportUsable('presence', report)) return result(id, report, 'reported', report.state);
  return result(id, report, report.state === 'unavailable' ? 'unavailable' : 'unknown');
}
