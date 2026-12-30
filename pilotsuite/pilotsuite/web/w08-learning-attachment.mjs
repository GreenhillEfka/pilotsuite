/**
 * Passive attachment of an indivisible already-computed W08 projection.
 * The current snapshot is a binding identity, not historical evidence.
 * This module does not compute history, coverage, proposals or feedback.
 */
const moduleKeys = ['zone_id', 'revision', 'snapshot_id', 'module_id'];
const scopeKeys = ['zone_id', 'revision', 'module_id', 'presence_reference_id',
  'observed_role', 'observed_reference_id', 'observed_member_id', 'source_id', 'time_basis'];
const resultKeys = ['status', 'reason', 'context', 'binding_snapshot_id',
  'history', 'proposal', 'later', 'feedback', 'statement_limit'];
const roleKeys = ['role', 'status', 'reason', 'reference_ids', 'reference_id', 'report_member_id'];
const requestKeys = ['scope', 'proposal_id', 'formulated_tick', 'start_tick', 'end_tick', 'expected'];

const object = value => value !== null && typeof value === 'object' &&
  !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const exact = (value, keys) => object(value) && Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));
const id = value => typeof value === 'string' && value.length > 0 && value.trim() === value;
const revision = value => id(value) || (Number.isSafeInteger(value) && value >= 0);
const roles = ['presence', 'light', 'lux'];
const one = (rows, key, value) => {
  if (!Array.isArray(rows) || !rows.every(object)) return null;
  const matches = rows.filter(row => row[key] === value);
  return matches.length === 1 ? matches[0] : null;
};
const listEquals = (a, b) => Array.isArray(a) && Array.isArray(b) &&
  a.length === b.length && a.every((value, i) => value === b[i]);
const exactScope = value => exact(value, scopeKeys) && revision(value.revision) &&
  scopeKeys.filter(key => key !== 'revision').every(key => id(value[key])) &&
  roles.includes(value.observed_role);
const sameScope = (a, b) => exactScope(a) && exactScope(b) &&
  scopeKeys.every(key => a[key] === b[key]);
const sameBinding = (a, b) => exact(a, roleKeys) && exact(b, roleKeys) &&
  roleKeys.filter(key => key !== 'reference_ids').every(key => a[key] === b[key]) &&
  listEquals(a.reference_ids, b.reference_ids);

function boundReference(zone, binding, role, refId) {
  if (!exact(binding, roleKeys) || binding.role !== role ||
      !['known', 'unavailable'].includes(binding.status) ||
      binding.reference_id !== refId || !listEquals(binding.reference_ids, [refId])) return null;
  const ref = one(zone.references, 'reference_id', refId);
  if (!ref || ref.report_member_id !== binding.report_member_id ||
      !Array.isArray(ref.member_ids) || !ref.member_ids.every(id) ||
      new Set(ref.member_ids).size !== ref.member_ids.length ||
      (ref.report_member_id !== null && !id(ref.report_member_id))) return null;
  const members = [...new Set([...ref.member_ids,
    ...(ref.report_member_id === null ? [] : [ref.report_member_id])])];
  return members.length && members.every(member => one(zone.memberships, 'id', member))
    ? members : null;
}

const neutral = section => exact(section, ['status', 'reason']) &&
  ['unknown', 'not_provided'].includes(section.status) && id(section.reason);

// Verify only the section envelope. The whole record must be the indivisible
// result of the W08 producer, not a reconstruction or a splice of subrecords.
function sections(result, expectedProposalId) {
  const {context, history, proposal, later, feedback} = result;
  if (!neutral(history) && !(exact(history,
      ['status', 'reason', 'as_of_tick', 'episodes', 'reference', 'display']) &&
      history.status === 'provided' && object(history.episodes) &&
      object(history.reference) && object(history.display) && id(history.reason))) return false;
  const provided = exact(proposal, ['status', 'reason', 'request', 'historical_record_link']) &&
    proposal.status === 'provided' && id(proposal.reason) && exact(proposal.request, requestKeys) &&
    sameScope(proposal.request.scope, context) && id(expectedProposalId) &&
    proposal.request.proposal_id === expectedProposalId;
  if (!provided && !(expectedProposalId === null && neutral(proposal) &&
      proposal.status === 'not_provided')) return false;
  // Coverage-unknown later records may contain counts of the explicitly
  // requested window. They remain unchanged, not eligible or a zero outcome.
  if (!neutral(later) && !(provided && exact(later,
      ['status', 'reason', 'recorded_tick', 'counts', 'text']) &&
      ['unknown', 'corresponds', 'differs'].includes(later.status) &&
      object(later.counts) && id(later.reason) && typeof later.text === 'string')) return false;
  if (!neutral(feedback) && !(provided && exact(feedback,
      ['status', 'reason', 'feedback_id', 'recorded_tick', 'choice', 'text']) &&
      feedback.status === 'provided' && id(feedback.reason) && id(feedback.feedback_id) &&
      ['helpful', 'not_helpful', 'unsure'].includes(feedback.choice) &&
      typeof feedback.text === 'string')) return false;
  return true;
}

/**
 * Return the exact original W08 result, or null without an attached result.
 * expectedProposalId is an explicit caller selection, never an inferred ID.
 * A compositor owns unique attachment per module; consumers must not splice
 * or mutate results, and must call again when current scope changes.
 */
export function attachW08LearningResult(projection, moduleScope, expectedProposalId, result) {
  if (!object(projection) || !exact(moduleScope, moduleKeys) ||
      !revision(moduleScope.revision) ||
      !['zone_id', 'snapshot_id', 'module_id'].every(key => id(moduleScope[key])) ||
      !['zone_id', 'revision', 'snapshot_id'].every(key => projection[key] === moduleScope[key]) ||
      !exact(result, resultKeys) || result.status !== 'linked' || !id(result.reason) ||
      !exactScope(result.context) || typeof result.statement_limit !== 'string' ||
      result.binding_snapshot_id !== moduleScope.snapshot_id ||
      !['zone_id', 'revision', 'module_id'].every(key => result.context[key] === moduleScope[key])) return null;
  const context = result.context;
  const module = one(projection.modules, 'module_id', moduleScope.module_id);
  if (!module || !object(module.roles) || !sameBinding(module.roles.presence, projection.presence) ||
      !boundReference(projection, projection.presence, 'presence', context.presence_reference_id)) return null;
  const observed = boundReference(projection, module.roles[context.observed_role],
    context.observed_role, context.observed_reference_id);
  if (!observed || !observed.includes(context.observed_member_id) ||
      !sections(result, expectedProposalId)) return null;
  return result;
}
