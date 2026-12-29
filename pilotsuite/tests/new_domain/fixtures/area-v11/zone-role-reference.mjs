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
    'members', 'modules', 'assignments'], ['presence_anchor_report']);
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
