/**
 * One passive frontend composition entry point for an already supplied zone.
 *
 * The imported domain modules own their respective projections. This module
 * checks common context identity, calls them without reconstructing their input
 * or output, and returns a detached DOM section plus those same projections.
 * No acquisition, subscription, mounting, persistence, execution or new engine.
 */
import { projectZoneRoleReferences, resolveNativeAnchorOccupancy, resolveAreaMeasurementReferences } from './zone-role-reference.mjs';
import { projectRuleFlow } from './passive_rule_flow.mjs';
import { projectModuleParameters } from './module_parameter_display.mjs';
import { projectModuleParameterDraft } from './module-parameter-draft.mjs';
import { renderModuleDetail } from './module-detail-renderer.mjs';
import { attachW08LearningResult } from './w08-learning-attachment.mjs';

export class ZoneModuleCompositionError extends TypeError {
  constructor(message) {
    super(message);
    this.name = 'ZoneModuleCompositionError';
  }
}

const fail = message => { throw new ZoneModuleCompositionError(message); };
const freeze = Object.freeze;
const roles = freeze(['presence', 'light', 'lux']);
const scopeKeys = freeze(['zone_id', 'revision', 'snapshot_id', 'module_id']);
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

function record(value, required, optional = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    fail('Expected a plain composition record.');
  }
  if (required.some(key => !own(value, key)) ||
      Object.keys(value).some(key => !required.includes(key) && !optional.includes(key))) {
    fail('Missing or unexpected composition field.');
  }
  return value;
}

function declaredList(input, field) {
  // A missing list means no descriptors supplied, never a manufactured projection.
  if (!own(input, field)) return [];
  const value = input[field];
  if (!Array.isArray(value) ||
      Array.from(value).some((_, index) => !own(value, index))) {
    fail('Expected an explicit descriptor list.');
  }
  return value;
}

// Shape and relation assertions for the already-projected domain DTO. These
// assertions do not derive a role, select a reference, normalize a value or
// turn a neutral result into a known one. They do not prove source provenance.
const exactId = value => typeof value === 'string' && value.length > 0 && value.trim() === value;
const nullableId = value => value === null || exactId(value);
const validRevision = value => exactId(value) || Number.isSafeInteger(value) && value >= 0;
const bindingKeys = freeze(['role', 'status', 'reason', 'reference_ids', 'reference_id', 'report_member_id']);

function projectedList(value) {
  if (!Array.isArray(value) || Array.from(value).some((_, index) => !own(value, index))) {
    fail('Invalid projected list.');
  }
  return value;
}

function projectedIds(value) {
  const ids = projectedList(value);
  if (!ids.every(exactId) || new Set(ids).size !== ids.length) {
    fail('Invalid or duplicate projected identity.');
  }
  return ids;
}

function projectedIndex(rows, fields, idKey) {
  const index = new Map();
  for (const row of projectedList(rows)) {
    record(row, fields);
    const id = row[idKey];
    if (!exactId(id) || index.has(id)) fail('Invalid or duplicate projected record identity.');
    index.set(id, row);
  }
  return index;
}

function assertProjectedMember(member, snapshotId, memberships) {
  if (!memberships.has(member.id)) fail('Projected member has an invalid shape, membership or snapshot.');
  assertProjectedReport(member, snapshotId);
}

// The existing canonical report shape is also used by the separately declared
// native anchor. Only ordinary member rows require ordinary membership.
function assertProjectedReport(member, snapshotId) {
  if (member.snapshot_id !== snapshotId ||
      !(member.state === null || typeof member.state === 'string') ||
      !nullableId(member.unit) || !nullableId(member.source_id) || !nullableId(member.reported_at)) {
    fail('Projected member has an invalid shape, membership or snapshot.');
  }
  // Assert coherence of a supplied normalized field, never compute a new
  // numeric value or derive one from State. In particular a nonzero text must
  // not masquerade as zero on the projected-input path.
  if (member.numeric !== null &&
      (typeof member.numeric !== 'number' || !Number.isFinite(member.numeric) ||
       typeof member.state !== 'string' ||
       !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(member.state) ||
       Number(member.state) !== member.numeric ||
       (member.numeric === 0 && /[1-9]/.test(member.state.split(/[eE]/, 1)[0])))) {
    fail('Incoherent supplied projected numeric field.');
  }
  if (member.brightnessPct !== null &&
      (typeof member.brightnessPct !== 'number' || !Number.isFinite(member.brightnessPct) ||
       member.brightnessPct < 0 || member.brightnessPct > 100 ||
       (member.state !== 'on' && member.state !== 'off'))) {
    fail('Incoherent supplied projected brightness field.');
  }
}

function sameProjectedBinding(a, b) {
  return bindingKeys.filter(key => key !== 'reference_ids').every(key => a[key] === b[key]) &&
    a.reference_ids.length === b.reference_ids.length &&
    a.reference_ids.every((id, index) => id === b.reference_ids[index]);
}

function assertProjectedBinding(binding, role, references, members, usedReferences) {
  record(binding, bindingKeys);
  if (binding.role !== role || !nullableId(binding.reference_id) ||
      !nullableId(binding.report_member_id)) fail('Invalid projected role binding shape.');
  const ids = projectedIds(binding.reference_ids);
  for (const id of ids) {
    if (!references.has(id)) fail('Role references an undeclared projected reference.');
    usedReferences.add(id);
  }
  if (binding.status === 'absent' || binding.status === 'ambiguous') {
    const absent = binding.status === 'absent';
    if (binding.reason !== (absent ? 'NO_DECLARATION' : 'MULTIPLE_REFERENCES') ||
        (absent ? ids.length !== 0 : ids.length < 2) ||
        binding.reference_id !== null || binding.report_member_id !== null) {
      fail('Incoherent supplied neutral role binding.');
    }
    return;
  }
  if (ids.length !== 1 || binding.reference_id !== ids[0] ||
      binding.report_member_id !== references.get(ids[0]).report_member_id) {
    fail('Role binding differs from its single explicitly supplied reference.');
  }
  const member = members.get(binding.report_member_id);
  if (binding.status === 'known') {
    if (binding.reason !== 'REPORTED' || !member ||
        (role === 'presence' || role === 'light'
          ? !['on', 'off'].includes(member.state)
          : member.numeric === null || member.numeric < 0 || member.unit !== 'lx')) {
      fail('Known projected role lacks a coherent designated report.');
    }
  } else if (binding.status === 'unavailable') {
    if (!((binding.reason === 'REPORT_NOT_DECLARED' && binding.report_member_id === null) ||
          (binding.reason === 'REPORT_NOT_SUPPLIED' && binding.report_member_id !== null && !member) ||
          (binding.reason === 'REPORT_UNAVAILABLE' && member))) {
      fail('Incoherent supplied unavailable role binding.');
    }
  } else {
    fail('Unknown projected role status.');
  }
}

function assertProjectedZone(projection) {
  record(projection, ['zone_id', 'revision', 'snapshot_id', 'memberships',
    'members', 'references', 'presence', 'modules'], ['presence_anchor_report','area_measurements']);
  if (!exactId(projection.zone_id) || !validRevision(projection.revision) ||
      !exactId(projection.snapshot_id)) fail('Invalid projected zone context.');
  const memberships = projectedIndex(projection.memberships, ['id', 'basis'], 'id');
  for (const membership of memberships.values()) {
    if (projectedIds(membership.basis).some(value => value !== 'direct' && value !== 'effective')) {
      fail('Invalid projected membership basis.');
    }
  }
  const members = projectedIndex(projection.members, ['id', 'snapshot_id', 'state',
    'numeric', 'unit', 'brightnessPct', 'source_id', 'reported_at'], 'id');
  for (const member of members.values()) assertProjectedMember(member, projection.snapshot_id, memberships);
  if (own(projection, 'presence_anchor_report')) {
    let occupancy;
    try {
      occupancy = resolveNativeAnchorOccupancy(projection);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      fail('Invalid supplied native zone-anchor report.');
    }
    if (occupancy.report !== null) assertProjectedReport(occupancy.report, projection.snapshot_id);
  }
  const references = projectedIndex(projection.references,
    ['reference_id', 'member_ids', 'report_member_id'], 'reference_id');
  for (const reference of references.values()) {
    if (!nullableId(reference.report_member_id) ||
        (reference.report_member_id !== null && !memberships.has(reference.report_member_id)) ||
        projectedIds(reference.member_ids).some(id => !memberships.has(id))) {
      fail('Reference differs from the declared zone membership.');
    }
  }
  const usedReferences = new Set();
  assertProjectedBinding(projection.presence, 'presence', references, members, usedReferences);
  const modules = projectedIndex(projection.modules, ['module_id', 'roles'], 'module_id');
  for (const module of modules.values()) {
    record(module.roles, roles);
    for (const role of roles) {
      assertProjectedBinding(module.roles[role], role, references, members, usedReferences);
    }
    if (!sameProjectedBinding(module.roles.presence, projection.presence)) {
      fail('Module presence differs from the shared zone binding.');
    }
  }
  const area=resolveAreaMeasurementReferences(projection);
  if(area!==null)for(const binding of Object.values(area.bindings))
    if(binding.configuration_status==='configured')usedReferences.add(binding.reference_id);
  if (usedReferences.size !== references.size) fail('Projected reference has no declared role or Area-reference use.');
}

function renderOptions(document, options) {
  record(options, ['stockSnapshotText']);
  if (!document || typeof document.createElement !== 'function' ||
      typeof options.stockSnapshotText !== 'function') {
    fail('An injected DOM document and existing snapshot formatter are required.');
  }
}

function moduleScope(raw, projection, moduleIds) {
  const scope = record(raw, scopeKeys);
  if (scope.zone_id !== projection.zone_id ||
      scope.revision !== projection.revision ||
      scope.snapshot_id !== projection.snapshot_id ||
      !moduleIds.has(scope.module_id)) {
    fail('Descriptor scope differs from the supplied zone snapshot or module.');
  }
  return scope.module_id;
}

function graphInputsByModule(entries, projection, moduleIds) {
  const found = new Map();
  for (const raw of entries) {
    record(raw, ['scope', 'rules', 'evidence', 'coverage', 'proposals']);
    const moduleId = moduleScope(raw.scope, projection, moduleIds);
    if (found.has(moduleId)) fail('Duplicate rule-flow description for module.');
    found.set(moduleId, raw);
  }
  return found;
}

function parameterInputsByModule(entries, projection, moduleIds) {
  const found = new Map();
  for (const raw of entries) {
    // Bindings may be missing; the parameter projector owns its neutral issue.
    record(raw, ['scope', 'module_role'], ['bindings']);
    const moduleId = moduleScope(raw.scope, projection, moduleIds);
    if (!roles.includes(raw.module_role)) fail('Undeclared parameter role.');
    let byRole = found.get(moduleId);
    if (!byRole) {
      byRole = new Map();
      found.set(moduleId, byRole);
    }
    if (byRole.has(raw.module_role)) fail('Duplicate parameter description for module role.');
    byRole.set(raw.module_role, raw);
  }
  return found;
}

// Optional local previews use only the very same declared raw parameter
// record. Invalid or ambiguous optional requests leave the actual view intact.
function draftDataRecord(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value)) &&
    Reflect.ownKeys(value).length === keys.length && keys.every(key => {
      const field = Object.getOwnPropertyDescriptor(value, key);
      return field?.enumerable && own(field, 'value');
    });
}

function parameterDraftPreviews(companions, projection, moduleIds, parameterInputs) {
  const descriptor = Object.getOwnPropertyDescriptor(companions, 'parameterDraftInputs');
  if (!descriptor?.enumerable || !own(descriptor, 'value') ||
      !Array.isArray(descriptor.value) ||
      Reflect.ownKeys(descriptor.value).length !== descriptor.value.length + 1) return [];
  const previews = [], seen = new Map(), requests = descriptor.value;
  try {
    for (let index = 0; index < requests.length; index++) {
      const field = Object.getOwnPropertyDescriptor(requests, index);
      if (!field?.enumerable || !own(field, 'value')) return [];
      const request = field.value;
      if (!draftDataRecord(request, ['scope', 'module_role', 'changes']) ||
          !draftDataRecord(request.scope, scopeKeys) || !roles.includes(request.module_role) ||
          !Array.isArray(request.changes)) return [];
      const moduleId = moduleScope(request.scope, projection, moduleIds);
      const role = request.module_role;
      const current = parameterInputs.get(moduleId)?.get(role);
      if (!current) return [];
      let used = seen.get(moduleId);
      if (!used) seen.set(moduleId, used = new Set());
      if (used.has(role)) return [];
      used.add(role);
      const draft = projectModuleParameterDraft({current, changes: request.changes});
      // An empty local edit list discards the preview. Neither the raw
      // current input nor the current projected parameter DTO is replaced.
      if (draft.changes.length) previews.push(draft);
    }
  } catch (error) {
    if (error instanceof TypeError) return [];
    throw error;
  }
  return previews;
}

function learningInputsByModule(entries, projection, moduleIds) {
  const found = new Map();
  for (const raw of entries) {
    record(raw, ['scope', 'expectedProposalId', 'result']);
    const moduleId = moduleScope(raw.scope, projection, moduleIds);
    if (found.has(moduleId)) fail('Duplicate learning attachment for module.');
    const expected = raw.expectedProposalId;
    if (expected !== null &&
        (typeof expected !== 'string' || expected.length === 0 || expected.trim() !== expected)) {
      fail('Expected explicit proposal identity or null.');
    }
    found.set(moduleId, raw);
  }
  return found;
}

function freezeParameterProjection(value) {
  // The parameter projector returns a new ordinary DTO. Keep that DTO and its
  // exact values, but make this composition's shared snapshot immutable.
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freezeParameterProjection(child);
    freeze(value);
  }
  return value;
}

function verifyRuleRevisionAgreement(ruleRevisions, parameters) {
  for (const binding of parameters.bindings) {
    // This map is scoped to one module snapshot, seeded by its supplied graph
    // (if any), and accumulates only actual projected rule bindings by identity.
    // Never infer a missing relation or compare unrelated Helper identities.
    if (binding.binding_kind !== 'rule') continue;
    if (ruleRevisions.has(binding.rule_id) &&
        ruleRevisions.get(binding.rule_id) !== binding.rule_revision) {
      fail('Conflicting revisions for the same declared rule in this module snapshot.');
    }
    ruleRevisions.set(binding.rule_id, binding.rule_revision);
  }
}

/**
 * @param {Document} document ordinary injected DOM document
 * @param {{zoneSnapshot: object, ruleInputs?: object[], parameterInputs?: object[], learningProjections?: {scope:object,expectedProposalId:string|null,result:object|null}[], parameterDraftInputs?: {scope:object,module_role:string,changes:object[]}[]}} input
 * @param {{stockSnapshotText: function}} options existing passive formatter
 * @returns {object} one detached DOM view and same domain projections for other consumers
 *
 * The caller owns obtaining/qualifying the input and mounting the returned
 * element after success. Missing rule or parameter descriptions stay null in
 * moduleViews; no empty graph or parameters are projected on their behalf.
 * A learning attachment is the original computed W08 result or null, never a new analysis.
 */
export function composeZoneModuleView(document, input, options) {
  record(input, ['zoneSnapshot'], ['ruleInputs', 'parameterInputs', 'learningProjections', 'parameterDraftInputs']);
  renderOptions(document, options);
  // Preserve the actual supplied existing companion values. The new
  // optional local preview must be an explicit own enumerable data field.
  const companions = {};
  for (const key of ['ruleInputs', 'parameterInputs', 'learningProjections']) {
    if (Object.prototype.propertyIsEnumerable.call(input, key)) companions[key] = input[key];
  }
  const draftField = Object.getOwnPropertyDescriptor(input, 'parameterDraftInputs');
  if (draftField?.enumerable && own(draftField, 'value')) companions.parameterDraftInputs = draftField.value;
  return composeProjected(document, projectZoneRoleReferences(input.zoneSnapshot), companions, options);
}

/**
 * Compose a projection already returned by the existing domain producer
 * (for example via projectNativeZoneSnapshot). No raw reconstruction or repeat
 * W02 call. This entry validates the supplied DTO relationships, not its
 * provenance. The original projection object is passed to the same inner path.
 */
export function composeProjectedZoneModuleView(document, projection, companions, options) {
  record(companions, [], ['ruleInputs', 'parameterInputs', 'learningProjections', 'parameterDraftInputs']);
  renderOptions(document, options);
  return composeProjected(document, projection, companions, options);
}

function composeProjected(document, projection, companions, options) {
  assertProjectedZone(projection);
  const moduleIds = new Set(projection.modules.map(row => row.module_id));
  const graphInputs = graphInputsByModule(declaredList(companions, 'ruleInputs'), projection, moduleIds);
  const parameterInputs = parameterInputsByModule(
    declaredList(companions, 'parameterInputs'), projection, moduleIds);
  const learningInputs = learningInputsByModule(
    declaredList(companions, 'learningProjections'), projection, moduleIds);

  // Finish all supplied domain projections and same-context checks before
  // creating any DOM. The original arrays/records are passed through as-is.
  const moduleViews = [];
  const ruleProjections = [];
  const parameterProjections = [];
  const learningProjections = [];
  for (const existing of projection.modules) {
    const module_id = existing.module_id;
    const scope = freeze({
      zone_id: projection.zone_id, revision: projection.revision,
      snapshot_id: projection.snapshot_id, module_id,
    });
    let ruleProjection = null;
    if (graphInputs.has(module_id)) {
      ruleProjection = projectRuleFlow(graphInputs.get(module_id));
      if (moduleScope(ruleProjection.scope, projection, moduleIds) !== module_id) {
        fail('Rule-flow projection returned a different module context.');
      }
      ruleProjections.push(ruleProjection);
    }

    const ruleRevisions = new Map(ruleProjection === null ? [] :
      ruleProjection.rules.map(rule => [rule.rule_id, rule.rule_revision]));
    const slot = {};
    const byRole = parameterInputs.get(module_id);
    for (const role of roles) {
      let parameters = null;
      if (byRole && byRole.has(role)) {
        parameters = projectModuleParameters(byRole.get(role));
        if (moduleScope(parameters.scope, projection, moduleIds) !== module_id ||
            parameters.module_role !== role ||
            parameters.issues.some(issue => issue.code === 'BINDING_SCOPE_MISMATCH')) {
          fail('Parameter projection contains a different module, role or binding context.');
        }
        verifyRuleRevisionAgreement(ruleRevisions, parameters);
        freezeParameterProjection(parameters);
        parameterProjections.push(parameters);
      }
      slot[role] = parameters;
    }
    let learningResult = null;
    if (learningInputs.has(module_id)) {
      const declared = learningInputs.get(module_id);
      // The exact attachment helper verifies this existing W08 result against
      // the original explicit scope/proposal. Preserve its result identity;
      // null is neutral. Do not copy, mutate, or compute any learning fields.
      learningResult = attachW08LearningResult(
        projection, declared.scope, declared.expectedProposalId, declared.result);
      learningProjections.push(freeze({scope, result: learningResult}));
    }
    moduleViews.push(freeze({scope, ruleProjection, parameterProjections: freeze(slot), learningResult}));
  }

  freeze(moduleViews);
  freeze(ruleProjections);
  freeze(parameterProjections);
  freeze(learningProjections);
  // One render call receives the same graph/parameter DTO objects returned for
  // other frontend consumers (e.g. Brain). It returns a detached element.
  // Draft results are presentation companions only. They are never added to
  // the actual App/ModuleView output (or substituted for live projections).
  const parameterDraftProjections = parameterDraftPreviews(
    companions, projection, moduleIds, parameterInputs);
  const element = renderModuleDetail(document, projection, {
    stockSnapshotText: options.stockSnapshotText, ruleProjections, parameterProjections, learningProjections,
    ...(parameterDraftProjections.length ? {parameterDraftProjections} : {}),
  });
  return freeze({projection, moduleViews, ruleProjections, parameterProjections, learningProjections, element});
}
