/**
 * Passive, caller-supplied rule graph projection.
 *
 * One graph DTO is intended for both module detail and Brain. This module has
 * no data acquisition, rule evaluator, execution path or current-time input.
 * The caller must qualify native graph identity and evidence before supplying
 * them. A projection validates their internal shape and context, not their
 * actual provenance. Neither a graph descriptor nor a proposal changes HA.
 */
const VERSION = 'pilotsuite.passive-rule-flow/1';
const NODE_KINDS = new Set(['trigger', 'condition', 'action']);
const EVIDENCE_STATES = new Set(['historical_observed', 'active_evidenced', 'unknown']);
const COVERAGE_STATES = new Set(['passt', 'unklar', 'belegte Lücke']);

function fail(where, reason) {
  throw new TypeError(where + ': ' + reason);
}
function record(value, keys, where) {
  if (value === null || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    fail(where, 'expected a plain record');
  }
  const ownKeys = Object.keys(value);
  if (ownKeys.length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) {
    fail(where, 'unexpected or missing fields');
  }
  return value;
}
function sequence(value, limit, where) {
  if (!Array.isArray(value) || value.length > limit ||
      Array.from({length: value.length}, (_, index) => index)
        .some(index => !Object.hasOwn(value, index))) {
    fail(where, 'expected a complete bounded array');
  }
  return value;
}
function nonempty(value, where, max = 4096) {
  if (typeof value !== 'string' || value.length > max || !value.trim()) {
    fail(where, 'expected nonempty text');
  }
  return value;
}
function identity(value, where) {
  if (typeof value !== 'string' || value.length === 0 || value.trim() !== value) {
    fail(where, 'expected a nonempty exact identifier');
  }
  return value;
}
function optionalIdentity(value, where) {
  return value === null ? null : identity(value, where);
}
function optionalText(value, where) {
  return value === null ? null : nonempty(value, where);
}
function revision(value, where) {
  if (Number.isSafeInteger(value) && value >= 0) return value;
  return identity(value, where);
}
function scopeOf(value, where) {
  const x = record(value, ['zone_id', 'revision', 'snapshot_id', 'module_id'], where);
  return {
    zone_id: identity(x.zone_id, where + '.zone_id'),
    revision: revision(x.revision, where + '.revision'),
    snapshot_id: identity(x.snapshot_id, where + '.snapshot_id'),
    module_id: identity(x.module_id, where + '.module_id')
  };
}
function exactScope(value, expected, where) {
  const actual = scopeOf(value, where);
  if (Object.keys(expected).some(key => actual[key] !== expected[key])) {
    fail(where, 'scope differs from the declared projection');
  }
}
function freezeTree(value) {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freezeTree(child);
    Object.freeze(value);
  }
  return value;
}
function initialTarget() {
  return {historical: [], active: [], unknownIds: [], unknownReasons: [], anonymousUnknownReasons: new Set()};
}
function targetOutput(target, evidence) {
  const active = target.active.length > 0;
  if (active && target.unknownReasons.length) {
    fail('evidence', 'contradictory current claims for a graph element');
  }
  return {
    configured: true,
    historical_evidence: [...target.historical],
    current: {
      state: active ? 'active_evidenced' : 'unknown',
      evidence_ids: active ? [...target.active] : [...target.unknownIds],
      reasons: active
        ? target.active.map(id => evidence.get(id).reason).filter(reason => reason !== null)
        : target.unknownReasons.length
          ? [...target.unknownReasons]
          : ['Keine aktuelle belegte Beziehung übergeben.']
    }
  };
}
function ruleDescriptor(raw, expected, where) {
  const x = record(raw, ['scope', 'rule_id', 'rule_revision', 'label', 'nodes', 'edges'], where);
  exactScope(x.scope, expected, where + '.scope');
  const rule = {
    rule_id: identity(x.rule_id, where + '.rule_id'),
    rule_revision: revision(x.rule_revision, where + '.rule_revision'),
    label: nonempty(x.label, where + '.label')
  };
  const nodes = new Map(), edges = new Map();
  for (const [index, rawNode] of sequence(x.nodes, 1024, where + '.nodes').entries()) {
    const nWhere = where + '.nodes[' + index + ']';
    // A group remains one configured step, with one evidence identity.
    const group = rawNode != null && Object.hasOwn(rawNode, 'member_ids');
    const node = record(rawNode, ['node_id', 'kind', 'label', 'member_id', ...(group ? ['member_ids'] : [])], nWhere);
    const members = group ? sequence(node.member_ids, 1024, nWhere + '.member_ids')
      .map(value => identity(value, nWhere + '.member_ids')) : null;
    if (group && (node.member_id !== null || members.length < 2 || new Set(members).size !== members.length))
      fail(nWhere, 'expected distinct group members and no single member');
    const id = identity(node.node_id, nWhere + '.node_id');
    if (nodes.has(id) || !NODE_KINDS.has(node.kind)) fail(nWhere, 'duplicate node or unknown node kind');
    nodes.set(id, {
      descriptor: {
        node_id: id, kind: node.kind,
        label: nonempty(node.label, nWhere + '.label'),
        member_id: optionalIdentity(node.member_id, nWhere + '.member_id'),
        ...(group ? {member_ids: members} : {})
      },
      target: initialTarget()
    });
  }
  for (const [index, rawEdge] of sequence(x.edges, 2048, where + '.edges').entries()) {
    const eWhere = where + '.edges[' + index + ']';
    const edge = record(rawEdge, ['edge_id', 'from_node_id', 'to_node_id', 'label'], eWhere);
    const id = identity(edge.edge_id, eWhere + '.edge_id');
    const from = identity(edge.from_node_id, eWhere + '.from_node_id');
    const to = identity(edge.to_node_id, eWhere + '.to_node_id');
    if (edges.has(id) || !nodes.has(from) || !nodes.has(to)) {
      fail(eWhere, 'duplicate edge or undeclared endpoint');
    }
    edges.set(id, {
      descriptor: {edge_id: id, from_node_id: from, to_node_id: to,
        label: optionalText(edge.label, eWhere + '.label')},
      target: initialTarget()
    });
  }
  return {rule, nodes, edges};
}
function addEvidence(raw, scope, rules, evidence, where) {
  const x = record(raw, [
    'scope', 'rule_id', 'rule_revision', 'target_kind', 'target_id', 'state',
    'evidence_id', 'run_id', 'observed_at', 'reason'
  ], where);
  exactScope(x.scope, scope, where + '.scope');
  const ruleId = identity(x.rule_id, where + '.rule_id');
  const rev = revision(x.rule_revision, where + '.rule_revision');
  const r = rules.get(ruleId);
  if (!r || r.rule.rule_revision !== rev) fail(where, 'evidence references an undeclared rule revision');
  if (x.target_kind !== 'node' && x.target_kind !== 'edge') fail(where, 'unknown target kind');
  const targetId = identity(x.target_id, where + '.target_id');
  const item = (x.target_kind === 'node' ? r.nodes : r.edges).get(targetId);
  if (!item || !EVIDENCE_STATES.has(x.state)) fail(where, 'undeclared target or evidence state');

  const evidenceId = optionalIdentity(x.evidence_id, where + '.evidence_id');
  const runId = optionalIdentity(x.run_id, where + '.run_id');
  const observedAt = optionalIdentity(x.observed_at, where + '.observed_at');
  const reason = optionalText(x.reason, where + '.reason');
  if (x.state === 'unknown') {
    if (reason === null) fail(where, 'explicit uncertainty needs a supplied reason');
    if (evidenceId === null && (runId !== null || observedAt !== null)) {
      fail(where, 'an unidentified uncertainty cannot refer to a run or observation');
    }
  } else if (evidenceId === null || runId === null || observedAt === null) {
    fail(where, 'positive evidence requires the supplied evidence identity, run identity and time');
  }
  if (evidenceId !== null) {
    // All target relations refer back to the same canonical supplied record.
    // Reusing an identifier does not manufacture another observation or run.
    const normalized = {
      evidence_id: evidenceId, rule_id: ruleId, rule_revision: rev,
      state: x.state, run_id: runId, observed_at: observedAt, reason
    };
    const previous = evidence.get(evidenceId);
    if (previous && JSON.stringify(previous) !== JSON.stringify(normalized)) {
      fail(where, 'same evidence identity has contradictory metadata');
    }
    if (!previous) evidence.set(evidenceId, normalized);
  }
  const t = item.target;
  const relationList = x.state === 'active_evidenced' ? t.active
    : x.state === 'historical_observed' ? t.historical : t.unknownIds;
  if (evidenceId !== null) {
    if (relationList.includes(evidenceId)) fail(where, 'duplicate evidence relation');
    relationList.push(evidenceId);
  }
  if (x.state === 'unknown') {
    // An identified assessment and an anonymous uncertainty can give
    // the same reason. Only duplicate anonymous declarations are invalid.
    if (evidenceId === null) {
      if (t.anonymousUnknownReasons.has(reason)) fail(where, 'duplicate uncertainty declaration');
      t.anonymousUnknownReasons.add(reason);
    }
    if (!t.unknownReasons.includes(reason)) t.unknownReasons.push(reason);
  }
}
function coverageOf(value, scope) {
  if (value === null) return null;
  const c = record(value, ['scope', 'zustand', 'gruende'], 'coverage');
  exactScope(c.scope, scope, 'coverage.scope');
  if (!COVERAGE_STATES.has(c.zustand)) fail('coverage', 'unknown declared coverage');
  const reasons = sequence(c.gruende, 128, 'coverage.gruende')
    .map((reason, i) => nonempty(reason, 'coverage.gruende[' + i + ']'));
  // Existing N3 judgement, not re-evaluated from graph elements or observations.
  return {zustand: c.zustand, gruende: reasons};
}
function proposalsOf(value, scope, rules) {
  const proposals = [], ids = new Set();
  for (const [index, raw] of sequence(value, 1024, 'proposals').entries()) {
    const where = 'proposals[' + index + ']';
    const p = record(raw, ['scope', 'proposal_id', 'label', 'rationale', 'rule_ref'], where);
    exactScope(p.scope, scope, where + '.scope');
    const id = identity(p.proposal_id, where + '.proposal_id');
    if (ids.has(id)) fail(where, 'duplicate proposal identity');
    ids.add(id);
    let ruleRef = null;
    if (p.rule_ref !== null) {
      const r = record(p.rule_ref, ['rule_id', 'rule_revision'], where + '.rule_ref');
      const rule_id = identity(r.rule_id, where + '.rule_ref.rule_id');
      const rule_revision = revision(r.rule_revision, where + '.rule_ref.rule_revision');
      if (!rules.has(rule_id) || rules.get(rule_id).rule.rule_revision !== rule_revision) {
        fail(where, 'proposal refers to an undeclared existing rule revision');
      }
      ruleRef = {rule_id, rule_revision};
    }
    proposals.push({
      proposal_id: id, label: nonempty(p.label, where + '.label'),
      rationale: nonempty(p.rationale, where + '.rationale'), rule_ref: ruleRef
    });
  }
  return proposals;
}

/**
 * Project one qualified, explicitly declared module snapshot.
 *
 * The result is a detached, deeply frozen descriptive DTO. Historical and
 * currently evidenced links are separate. Missing current observations become
 * unknown, never inactive. No edge or node receives evidence by adjacency.
 * An action descriptor or its run relationship is not a device-effect claim.
 * A declared proposal stays outside the existing configured graph.
 */
export function projectRuleFlow(input) {
  const x = record(input, ['scope', 'rules', 'evidence', 'coverage', 'proposals'], 'input');
  const scope = scopeOf(x.scope, 'scope');
  const ruleIndex = new Map(), evidenceIndex = new Map();
  for (const [i, raw] of sequence(x.rules, 256, 'rules').entries()) {
    const value = ruleDescriptor(raw, scope, 'rules[' + i + ']');
    const id = value.rule.rule_id;
    if (ruleIndex.has(id)) fail('rules[' + i + ']', 'duplicate rule identity');
    ruleIndex.set(id, value);
  }
  for (const [i, raw] of sequence(x.evidence, 16384, 'evidence').entries()) {
    addEvidence(raw, scope, ruleIndex, evidenceIndex, 'evidence[' + i + ']');
  }
  const coverage = coverageOf(x.coverage, scope);
  const proposals = proposalsOf(x.proposals, scope, ruleIndex);
  const rules = Array.from(ruleIndex.values(), r => ({
    ...r.rule,
    nodes: Array.from(r.nodes.values(), n => ({...n.descriptor, ...targetOutput(n.target, evidenceIndex)})),
    edges: Array.from(r.edges.values(), e => ({...e.descriptor, ...targetOutput(e.target, evidenceIndex)}))
  }));
  return freezeTree({
    schema: VERSION, scope, rules, evidence: Array.from(evidenceIndex.values()),
    coverage, proposals,
    statement_limit: 'Konfigurierte Struktur, zugeordnete Laufbelege und Vorschläge sind getrennt. Unbekannt bedeutet nicht inaktiv. Eine belegte Laufbeziehung ist kein Nachweis einer Gerätewirkung.'
  });
}
