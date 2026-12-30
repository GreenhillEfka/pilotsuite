/**
 * Passive module-detail DOM renderer for the shared ZoneRoleReference projection.
 * The caller supplies the existing stockSnapshotText(member) presentation function.
 * Optional rule-flow projections stay intact for the shared passive visual component.
 * Optional parameter projections contribute only their explicit projected rows.
 * Optional local parameter drafts are previews only, never actual parameter rows.
 * Optional W08 attachments contribute whole already-computed learning results.
 * No acquisition, persistence, execution, or interpretation of rule paths happens here.
 *
 * @param {Document} document DOM document (injected for reuse and testing)
 * @param {object} projection result of projectZoneRoleReferences(input)
 * @param {{stockSnapshotText:function,ruleProjections?:object[],parameterProjections?:object[],learningProjections?:{scope:object,result:object|null}[],parameterDraftProjections?:object[]}} options
 * @returns {HTMLElement} detached, read-only module-detail section
 */
import { renderRuleFlowGraph } from './rule-flow-visual.mjs';
import { resolveNativeAnchorOccupancy, resolveAreaMeasurementReferences } from './zone-role-reference.mjs';

const STATUS_TEXT = Object.freeze({
  absent: 'Unbekannt: keine Zuordnung deklariert',
  ambiguous: 'Mehrdeutige Zuordnung',
  unavailable: 'Gemeldeter Wert nicht verfügbar',
  known: 'Gemeldeter Wert'
});
const REASON_TEXT = Object.freeze({
  NO_DECLARATION: 'Keine Referenzzuordnung deklariert.',
  MULTIPLE_REFERENCES: 'Mehrere Referenzen ausdrücklich deklariert.',
  REPORT_NOT_DECLARED: 'Kein Meldebezug ausdrücklich deklariert.',
  REPORT_NOT_SUPPLIED: 'Für den Meldebezug liegt in diesem Snapshot keine Meldung vor.',
  REPORT_UNAVAILABLE: 'Die bereitgestellte Meldung ist für diese Rolle nicht geeignet.',
  REPORTED: 'Geeignete Meldung im bereitgestellten Snapshot; keine Aussage über Aktualität oder Wirkung.'
});
const REASONS = Object.freeze({
  absent: Object.freeze(['NO_DECLARATION']),
  ambiguous: Object.freeze(['MULTIPLE_REFERENCES']),
  unavailable: Object.freeze(['REPORT_NOT_DECLARED', 'REPORT_NOT_SUPPLIED', 'REPORT_UNAVAILABLE']),
  known: Object.freeze(['REPORTED'])
});
const BASIS_TEXT = Object.freeze({
  direct: 'Direkt angegeben',
  effective: 'Effektiv angegeben'
});

function expect(condition, message) {
  if (!condition) throw new TypeError(message);
}
function identifier(value) {
  return typeof value === 'string' && value.length > 0 && value.trim() === value;
}
function displayLabel(value) {
  // Human-readable labels are not identities. Preserve their supplied padding.
  return typeof value === 'string' && value.trim().length > 0;
}
function revisionValue(value) {
  return identifier(value) || (Number.isSafeInteger(value) && value >= 0);
}
function nullableID(value) {
  return value === null || identifier(value);
}
function array(value, label) {
  expect(Array.isArray(value), label + ' muss eine Liste sein.');
  return value;
}
function uniqueIDs(rows, key, label) {
  const result = new Map();
  for (const row of array(rows, label)) {
    expect(row && identifier(row[key]) && !result.has(row[key]), label + ': ungültige oder mehrfache Kennung.');
    result.set(row[key], row);
  }
  return result;
}
function element(document, tag, klass, text) {
  const node = document.createElement(tag);
  if (klass) node.className = klass;
  if (text !== undefined) node.textContent = text;
  return node;
}
function child(parent, document, tag, klass, text) {
  const node = element(document, tag, klass, text);
  parent.append(node);
  return node;
}
// Fixed local presentation only. Native details/summary supplies keyboard and
// pointer disclosure without a second selection owner, event listener or state.
const CARD_STYLE = 'min-width:0;max-width:100%;overflow-wrap:anywhere;box-sizing:border-box';
const ROLE_GRID_STYLE = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.6rem;'+CARD_STYLE;
function detailDisclosure(parent, document, kind, label) {
  const panel = child(parent, document, 'details', 'ps-module-detail__disclosure');
  panel.setAttribute('data-detail-kind', kind);
  panel.setAttribute('style', CARD_STYLE+';border:1px solid var(--divider-color,#8886);border-radius:.5rem;padding:.15rem .55rem');
  const summary = child(panel, document, 'summary', 'ps-module-detail__disclosure-title', label);
  summary.setAttribute('style', 'min-height:44px;box-sizing:border-box;padding:.6rem 0;cursor:pointer;font-weight:600;overflow-wrap:anywhere');
  return panel;
}
function pair(document, parent, label, value, klass) {
  const entry = child(parent, document, 'div', 'ps-module-detail__field');
  child(entry, document, 'dt', '', label);
  return child(entry, document, 'dd', klass || '', value);
}
function revisionText(value) {
  // Retain the distinction between string and integer revision in plain DOM.
  return String(value) + (typeof value === 'number' ? ' (Zahl)' : ' (Text)');
}
function descriptorContext(scope, projection, moduleID) {
  return scope &&
    scope.zone_id === projection.zone_id &&
    scope.revision === projection.revision &&
    scope.snapshot_id === projection.snapshot_id &&
    scope.module_id === moduleID;
}
function ruleGraphsByModule(ruleProjections, projection, modules) {
  const graphByModule = new Map();
  for (const graph of array(ruleProjections, 'Regelbeschreibungen')) {
    const moduleID = graph?.scope?.module_id;
    expect(identifier(moduleID) && modules.has(moduleID) &&
      descriptorContext(graph.scope, projection, moduleID) &&
      !graphByModule.has(moduleID),
    'Regelbeschreibung gehört nicht eindeutig zum angezeigten Modulkontext.');
    const seen = new Set();
    for (const rule of array(graph.rules, 'Regelreferenzen')) {
      expect(rule && identifier(rule.rule_id) && revisionValue(rule.rule_revision) &&
        displayLabel(rule.label) && rule.label.length <= 4096 && !seen.has(rule.rule_id),
      'Ungültige oder mehrfache Regelbeschreibung.');
      seen.add(rule.rule_id);
    }
    // Preserve the actual supplied graph object and revision metadata. Only
    // the shared visual component reads its existing nodes/edges/evidence;
    // there is no second graph, descriptor clone or derived activity here.
    graphByModule.set(moduleID, graph);
  }
  return graphByModule;
}
function prepareBinding(binding, role, members) {
  expect(binding && binding.role === role &&
    typeof binding.status === 'string' && Object.hasOwn(REASONS, binding.status) &&
    REASONS[binding.status].includes(binding.reason) &&
    nullableID(binding.reference_id) && nullableID(binding.report_member_id),
  'Rollenanzeige besitzt keinen gültigen Projektionsstatus.');
  const ids = array(binding.reference_ids, 'Referenzkennungen');
  expect(ids.every(identifier) && new Set(ids).size === ids.length,
    'Rollenanzeige besitzt ungültige Referenzkennungen.');
  if (binding.status !== 'known') return null;
  expect(identifier(binding.reference_id) && ids.includes(binding.reference_id) &&
    identifier(binding.report_member_id) && members.has(binding.report_member_id),
  'Bekannte Rollenanzeige besitzt keine bereitgestellte bezeichnete Meldung.');
  // The projection has already selected the explicit report member and qualified
  // its role. This is a lookup only: never choose from member_ids or reference_ids.
  return members.get(binding.report_member_id);
}
function roleElement(document, binding, member, heading, title, stockSnapshotText) {
  const card = element(document, 'section', 'ps-module-detail__role');
  card.setAttribute('data-role', binding.role);
  card.setAttribute('data-status', binding.status);
  card.setAttribute('data-reason', binding.reason);
  card.setAttribute('style', CARD_STYLE);
  child(card, document, heading, 'ps-module-detail__role-title', title);
  child(card, document, 'p', 'ps-module-detail__status', STATUS_TEXT[binding.status]);
  if (member !== null) {
    // Primary visible value uses the exact existing formatter once. No new
    // value, fallback, conversion, unit or measurement is calculated.
    const value = stockSnapshotText(member);
    expect(typeof value === 'string' && value.trim().length > 0,
      'Bestehender Meldewert-Formatter lieferte keinen Anzeigetext.');
    const primary = child(card, document, 'dl', 'ps-module-detail__fields');
    const shown = pair(document, primary, 'Meldung', value, 'ps-module-detail__reported-value');
    shown.setAttribute('style', 'font-size:1.15rem;font-weight:700;overflow-wrap:anywhere');
  }
  // An absent, ambiguous, missing or unavailable report keeps its actual
  // reason visible even when the optional technical references are collapsed.
  if (binding.status !== 'known')
    child(card, document, 'p', 'ps-module-detail__reason', REASON_TEXT[binding.reason]);
  if (binding.reference_ids.length || binding.reference_id !== null ||
      binding.report_member_id !== null || member !== null) {
    const details = detailDisclosure(card, document, 'role-reference', 'Bezug und Meldungsdetails');
    if (binding.status === 'known')
      child(details, document, 'p', 'ps-module-detail__reason', REASON_TEXT[binding.reason]);
    const fields = child(details, document, 'dl', 'ps-module-detail__fields');
    if (binding.reference_ids.length) {
      const refs = pair(document, fields, 'Deklarierte Referenzen', '', 'ps-module-detail__reference-list');
      const list = child(refs, document, 'ul', '');
      for (const id of binding.reference_ids) child(list, document, 'li', '', id);
    }
    if (binding.reference_id !== null) pair(document, fields, 'Bezeichnete Referenz', binding.reference_id);
    if (binding.report_member_id !== null) pair(document, fields, 'Bezeichneter Meldebezug', binding.report_member_id);
    if (member !== null) {
      if (member.source_id !== null) pair(document, fields, 'Angegebene Meldungsquelle', member.source_id);
      if (member.reported_at !== null) pair(document, fields, 'Angegebener Meldungszeitpunkt', member.reported_at);
    }
  }
  return card;
}
// This is an explicit native effective-zone report, never a fallback to
// motion, ordinary members, reference assignments or a person count.
function nativeAnchorCaption(occupancy) {
  if (occupancy.status === 'reported') {
    return occupancy.display_state === 'on' ? 'Anwesenheit gemeldet' : 'Keine Anwesenheit gemeldet';
  }
  if (occupancy.status === 'unavailable') return 'Native Zonenmeldung nicht verfügbar';
  if (occupancy.status === 'not_supplied') return 'Keine native Zonenmeldung vorgelegt';
  return 'Native Zonenanwesenheit unbekannt';
}
function ruleFlowSection(document, graph, expectedScope) {
  const section = renderRuleFlowGraph(document, graph, expectedScope);
  // One self-contained visual section in this same module card; keep the
  // existing compatibility marker without repeating headings or rule labels.
  section.className += ' ps-module-detail__rule-references';
  return section;
}

const PARAMETER_ROLE_TITLES = Object.freeze({
  presence: 'Anwesenheit',
  light: 'Licht',
  lux: 'Helligkeit (Lux)'
});
const PARAMETER_STATUS = Object.freeze(['konfiguriert', 'fehlt', 'optional', 'ungültig']);
const PARAMETER_REASON = Object.freeze([
  'CONFIGURED_VALUE', 'REQUIRED_VALUE_MISSING', 'OPTIONAL_VALUE_NOT_SET',
  'DUPLICATE_PARAMETER_ID', 'INVALID_PARAMETER_DESCRIPTOR', 'INVALID_UNIT', 'INVALID_VALUE'
]);
// This verifies the representation contract only. Parameter validity, units,
// requiredness, statuses, reasons, and issues come exclusively from the adapter.
function validateProjectedParameter(parameter) {
  expect(parameter && identifier(parameter.parameter_id) &&
    (parameter.label === null || displayLabel(parameter.label)) &&
    (parameter.kind === null || identifier(parameter.kind)) &&
    (parameter.required === null || typeof parameter.required === 'boolean') &&
    (parameter.unit === null || identifier(parameter.unit)) &&
    PARAMETER_STATUS.includes(parameter.status) && PARAMETER_REASON.includes(parameter.reason),
  'Parameterbeschreibung besitzt keinen gültigen Projektionsumfang.');
  const hasValue = Object.hasOwn(parameter, 'value');
  expect(hasValue === (parameter.status === 'konfiguriert'),
    'Projizierter Parameterstatus und ausgegebener Wert widersprechen sich.');
  if (hasValue) {
    const value = parameter.value;
    expect(typeof value === 'string' || typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value)),
    'Projizierter Parameterwert besitzt keinen darstellbaren Typ.');
  }
}
function parameterDescriptors(parameterProjections, projection, modules) {
  const byModule = new Map();
  for (const parameters of array(parameterProjections, 'Parameterbeschreibungen')) {
    const moduleID = parameters?.scope?.module_id;
    const role = parameters?.module_role;
    expect(identifier(moduleID) && modules.has(moduleID) &&
      descriptorContext(parameters.scope, projection, moduleID) &&
      typeof role === 'string' && Object.hasOwn(PARAMETER_ROLE_TITLES, role),
    'Parameterbeschreibung gehört nicht zum angezeigten Modulkontext.');
    let byRole = byModule.get(moduleID);
    if (!byRole) { byRole = new Map(); byModule.set(moduleID, byRole); }
    expect(!byRole.has(role), 'Mehrfache Parameterbeschreibung für denselben Modulbezug.');
    for (const binding of array(parameters.bindings, 'Projizierte Parameterbindungen')) {
      expect(binding && displayLabel(binding.label), 'Projizierte Parameterbindung besitzt keine Beschreibung.');
      if (binding.binding_kind === 'rule') {
        expect(identifier(binding.rule_id) && revisionValue(binding.rule_revision),
          'Projizierte Regelparameter besitzen keine Regelbeschreibung.');
      } else {
        expect(binding.binding_kind === 'helper' && identifier(binding.helper_id) &&
          (!Object.hasOwn(binding, 'helper_revision') || revisionValue(binding.helper_revision)),
        'Projizierte Helferparameter besitzen keine Helferbeschreibung.');
      }
      for (const parameter of array(binding.parameters, 'Projizierte Parameter')) validateProjectedParameter(parameter);
    }
    for (const issue of array(parameters.issues, 'Projizierte Parameterhinweise')) {
      expect(issue && identifier(issue.code) &&
        (issue.binding_index === null || (Number.isSafeInteger(issue.binding_index) && issue.binding_index >= 0)) &&
        (issue.parameter_index === null || (Number.isSafeInteger(issue.parameter_index) && issue.parameter_index >= 0)),
      'Projizierter Parameterhinweis besitzt keine darstellbare Beschreibung.');
    }
    // Preserve the supplied projection, ordering, exact role and raw values.
    // No association to a reference/graph, no default value, no new diagnosis.
    byRole.set(role, parameters);
  }
  return byModule;
}
function projectedValueText(value) {
  // Plain text only, not a unit conversion or a truthiness fallback.
  return Object.is(value, -0) ? '-0' : String(value);
}
// Read-only presentation identity for native parameter disclosures. This
// is not a parameter, graph, device, persistence or navigation identity.
// A later existing caller still has to qualify same-selection refresh,
// owner, scope and unique current elements. Snapshot is deliberately not
// a stable UI key; the actual current snapshot remains on the root.
function typedParameterRevision(value) {
  if (!revisionValue(value)) return null;
  return typeof value === 'string' ? ['string', value] :
    ['number', Object.is(value, -0) ? '-0' : String(value)];
}
function parameterDisclosureContext(parameters, projection, module) {
  // Existing display policies remain unchanged. Advertise a reusable
  // presentation identity only from the actual own-data current context.
  if (!draftRecord(parameters, ['scope', 'module_role', 'bindings', 'issues']) ||
      !draftRecord(parameters.scope, ['zone_id', 'revision', 'snapshot_id', 'module_id']) ||
      !draftList(parameters.bindings) || !draftList(parameters.issues) ||
      !draftField(projection, 'zone_id') || !draftField(projection, 'revision') ||
      !draftField(projection, 'snapshot_id') || !draftField(module, 'module_id'))
    return null;
  const { scope, module_role } = parameters;
  const revision = typedParameterRevision(scope.revision);
  if (!identifier(scope.zone_id) || !identifier(scope.snapshot_id) ||
      !identifier(scope.module_id) || !revision ||
      scope.zone_id !== projection.zone_id || scope.snapshot_id !== projection.snapshot_id ||
      !Object.is(scope.revision, projection.revision) || scope.module_id !== module.module_id ||
      !Object.hasOwn(PARAMETER_ROLE_TITLES, module_role)) return null;
  return [scope.zone_id, revision, scope.module_id, module_role];
}
function statedParameterBindingIdentity(binding) {
  // The existing projector counts kind and native ID, even across revisions.
  // Count every displayed declaration before deciding which may have a key.
  return JSON.stringify([binding.binding_kind,
    binding.binding_kind === 'rule' ? binding.rule_id : binding.helper_id]);
}
function presentationIdentityCounts(rows, keyOf) {
  const counts = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}
function parameterBindingDisclosureIdentity(context, binding, counts) {
  if (context === null || counts.get(statedParameterBindingIdentity(binding)) !== 1)
    return null;
  const isRule = binding.binding_kind === 'rule';
  const idField = isRule ? 'rule_id' : 'helper_id';
  const revisionField = isRule ? 'rule_revision' : 'helper_revision';
  const hasRevision = Object.hasOwn(binding, revisionField);
  const fields = ['binding_kind', 'label', 'parameters', idField];
  if (isRule || hasRevision) fields.push(revisionField);
  // Only an exact own-data projected descriptor can advertise a key.
  // Unknown, contradictory or inherited identity remains unkeyed without
  // changing the already admitted visual contents.
  if (!draftRecord(binding, fields) || !identifier(binding[idField]) || !draftList(binding.parameters)) return null;
  const revision = isRule || hasRevision ?
    typedParameterRevision(binding[revisionField]) : ['absent'];
  if (revision === null) return null;
  return [...context, binding.binding_kind, binding[idField], revision];
}
function qualifiedParameterDisclosureID(parameter, counts) {
  // An invalid or ambiguous declaration never advertises a reusable field
  // key. A uniquely declared required/optional missing value is not a
  // missing identity. No value or label is part of the key.
  const reason = { konfiguriert: 'CONFIGURED_VALUE', fehlt: 'REQUIRED_VALUE_MISSING',
    optional: 'OPTIONAL_VALUE_NOT_SET' };
  const fields = ['parameter_id', 'label', 'kind', 'required', 'unit', 'status', 'reason'];
  if (Object.hasOwn(parameter, 'value')) fields.push('value');
  if (counts.get(parameter.parameter_id) !== 1 || !draftRecord(parameter, fields) ||
      !identifier(parameter.parameter_id) || !displayLabel(parameter.label) ||
      !['duration', 'illuminance', 'reference', 'boolean'].includes(parameter.kind) ||
      typeof parameter.required !== 'boolean' || !Object.hasOwn(reason, parameter.status) ||
      parameter.reason !== reason[parameter.status] ||
      (parameter.status === 'fehlt' && parameter.required !== true) ||
      (parameter.status === 'optional' && parameter.required !== false)) return null;
  return parameter.parameter_id;
}
function setParameterDisclosureKey(panel, kind, bindingIdentity, fieldID = null) {
  if (bindingIdentity === null || (kind === 'parameter-field' && fieldID === null)) return;
  panel.setAttribute('data-disclosure-key', JSON.stringify([
    'pilotsuite.parameter-disclosure/1', kind, ...bindingIdentity,
    ...(fieldID === null ? [] : [fieldID])
  ]));
}
function projectedParameters(document, parameters, projection, module) {
  const section = element(document, 'section', 'ps-module-detail__parameter-projection');
  section.setAttribute('data-parameter-role', parameters.module_role);
  child(section, document, 'h5', '', 'Deklarierte Parameter · ' + PARAMETER_ROLE_TITLES[parameters.module_role]);
  child(section, document, 'p', 'ps-module-detail__note',
    'Bereitgestellte Parameterbeschreibung dieses Modulbezugs; keine neue Zuordnung, Meldung, Regelwirkung oder Änderung.');
  if (parameters.bindings.length) {
    const disclosureContext = parameterDisclosureContext(parameters, projection, module);
    const bindingCounts = presentationIdentityCounts(parameters.bindings, statedParameterBindingIdentity);
    const bindings = child(section, document, 'ul', 'ps-module-detail__parameter-bindings');
    for (const binding of parameters.bindings) {
      const bindingIdentity = parameterBindingDisclosureIdentity(disclosureContext, binding, bindingCounts);
      const row = child(bindings, document, 'li', 'ps-module-detail__parameter-binding');
      row.setAttribute('data-binding-kind', binding.binding_kind);
      child(row, document, 'p', 'ps-module-detail__parameter-binding-label', binding.label);
      const bindingDetails = detailDisclosure(row, document, 'parameter-binding', 'Regel- oder Helferkennung');
      setParameterDisclosureKey(bindingDetails, 'parameter-binding', bindingIdentity);
      const source = child(bindingDetails, document, 'dl', 'ps-module-detail__fields');
      if (binding.binding_kind === 'rule') {
        pair(document, source, 'Regelkennung', binding.rule_id);
        pair(document, source, 'Regelrevision', revisionText(binding.rule_revision));
      } else {
        pair(document, source, 'Helferkennung', binding.helper_id);
        if (Object.hasOwn(binding, 'helper_revision')) {
          pair(document, source, 'Helferrevision', revisionText(binding.helper_revision));
        }
      }
      if (!binding.parameters.length) continue;
      const fieldCounts = presentationIdentityCounts(binding.parameters, parameter => parameter.parameter_id);
      const list = child(row, document, 'ul', 'ps-module-detail__parameters');
      for (const parameter of binding.parameters) {
        const item = child(list, document, 'li', 'ps-module-detail__parameter');
        item.setAttribute('data-parameter-id', parameter.parameter_id);
        item.setAttribute('data-parameter-status', parameter.status);
        item.setAttribute('data-parameter-reason', parameter.reason);
        child(item, document, 'p', 'ps-module-detail__parameter-label',
          parameter.label === null ? parameter.parameter_id : parameter.label);
        const fields = child(item, document, 'dl', 'ps-module-detail__fields');
        if (Object.hasOwn(parameter, 'value')) {
          pair(document, fields, 'Deklarierter Wert', projectedValueText(parameter.value), 'ps-module-detail__parameter-value');
        }
        if (parameter.unit !== null) pair(document, fields, 'Deklarierte Einheit', parameter.unit);
        pair(document, fields, 'Status', parameter.status, 'ps-module-detail__parameter-status');
        pair(document, fields, 'Grund', parameter.reason, 'ps-module-detail__parameter-reason');
        const details = detailDisclosure(item, document, 'parameter-field', 'Parameterdetails');
        setParameterDisclosureKey(details, 'parameter-field', bindingIdentity,
          qualifiedParameterDisclosureID(parameter, fieldCounts));
        const technical = child(details, document, 'dl', 'ps-module-detail__fields');
        pair(document, technical, 'Parameterkennung', parameter.parameter_id);
        if (parameter.kind !== null) pair(document, technical, 'Deklarierter Typ', parameter.kind);
        if (parameter.required !== null) pair(document, technical, 'Pflichtangabe (deklariert)', String(parameter.required));
      }
    }
  }
  if (parameters.issues.length) {
    child(section, document, 'p', 'ps-module-detail__note', 'Bereitgestellte Parameterhinweise');
    const list = child(section, document, 'ul', 'ps-module-detail__parameter-issues');
    for (const issue of parameters.issues) {
      const row = child(list, document, 'li', 'ps-module-detail__parameter-issue');
      const fields = child(row, document, 'dl', 'ps-module-detail__fields');
      pair(document, fields, 'Hinweiscode', issue.code);
      if (issue.binding_index !== null) pair(document, fields, 'Bindungsindex', String(issue.binding_index));
      if (issue.parameter_index !== null) pair(document, fields, 'Parameterindex', String(issue.parameter_index));
    }
  }
  if (!parameters.bindings.length && !parameters.issues.length) child(section, document, 'p',
    'ps-module-detail__note', 'Keine Parameterbindungen in der bereitgestellten Beschreibung.');
  return section;
}

// Check the supplied local DTO's exact correspondence to the current
// parameter presentation. The existing parameter projector still owns all
// field semantics; no raw declaration is reconstructed here. In particular
// Object.is preserves signed zero and explicit value absence.
const draftPlain = value => value !== null && typeof value === 'object' &&
  !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const draftField = (value, key) => {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor?.enumerable && Object.hasOwn(descriptor, 'value') ? descriptor : null;
};
function draftRecord(value, keys) {
  return draftPlain(value) && Reflect.ownKeys(value).length === keys.length &&
    keys.every(key => draftField(value, key) !== null);
}
function draftList(value) {
  return Array.isArray(value) && Reflect.ownKeys(value).length === value.length + 1 &&
    Array.from({length: value.length},
    (_, index) => draftField(value, index) !== null).every(Boolean);
}
function sameDraftValue(a, b) {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return draftList(a) && draftList(b) && a.length === b.length &&
      a.every((value, index) => sameDraftValue(value, b[index]));
  }
  if (!draftPlain(a) || !draftPlain(b)) return false;
  const keys = Reflect.ownKeys(a);
  return Reflect.ownKeys(b).length === keys.length && keys.every(key => {
    const left = draftField(a, key), right = draftField(b, key);
    return left !== null && right !== null && sameDraftValue(left.value, right.value);
  });
}
const bindingDescription = ({parameters, ...description}) => description;
const fieldDescription = ({status, reason, value, ...description}) => description;

function matchingParameterDraft(draft, current, projection, modules) {
  if (!draftRecord(draft, ['schema', 'scope', 'module_role', 'before', 'after',
      'changes', 'candidate_complete', 'status', 'statement_limit']) ||
      draft.schema !== 'pilotsuite.module-parameter-draft/1' ||
      draft.statement_limit !== 'UNSAVED_LOCAL_DRAFT_ONLY' ||
      !current || current.issues.length || draft.module_role !== current.module_role ||
      !sameDraftValue(draft.scope, current.scope) || !sameDraftValue(draft.before, current) ||
      !draftRecord(draft.after, ['scope', 'module_role', 'bindings', 'issues']) ||
      !sameDraftValue(draft.after.scope, current.scope) ||
      draft.after.module_role !== current.module_role || !draftList(draft.after.issues) ||
      draft.after.issues.length || !draftList(draft.changes) || !draft.changes.length ||
      !draftList(draft.after.bindings) || draft.after.bindings.length !== current.bindings.length)
    return false;
  parameterDescriptors([draft.after], projection, modules);
  const byBefore = new Map();
  for (const change of draft.changes) {
    if (!draftRecord(change, ['binding', 'parameter_id', 'operation', 'before', 'after', 'changed']) ||
        !['set', 'unset'].includes(change.operation) || byBefore.has(change.before)) return false;
    byBefore.set(change.before, change);
  }
  let matched = 0;
  for (let i = 0; i < draft.before.bindings.length; i++) {
    const before = draft.before.bindings[i], after = draft.after.bindings[i];
    if (!sameDraftValue(bindingDescription(before), bindingDescription(after)) ||
        !draftList(after.parameters) || after.parameters.length !== before.parameters.length) return false;
    for (let j = 0; j < before.parameters.length; j++) {
      const was = before.parameters[j], proposed = after.parameters[j];
      if (!sameDraftValue(fieldDescription(was), fieldDescription(proposed))) return false;
      const change = byBefore.get(was);
      if (!change) {
        if (!sameDraftValue(was, proposed)) return false;
        continue;
      }
      if (change.after !== proposed || change.parameter_id !== was.parameter_id ||
          !sameDraftValue(change.binding, bindingDescription(after)) ||
          (change.operation === 'unset' && Object.hasOwn(proposed, 'value')) ||
          change.changed !== (proposed.status === 'ungültig' ? null : !sameDraftValue(was, proposed)))
        return false;
      matched++;
    }
  }
  // Check only consistency of the already-projected presentation status.
  const complete = draft.after.bindings.every(binding => binding.parameters.every(
    field => field.status === 'konfiguriert' || field.status === 'optional'));
  return matched === draft.changes.length && draft.candidate_complete === complete &&
    draft.status === (!complete ? 'incomplete' : draft.changes.some(change => change.changed) ? 'review' : 'unchanged');
}

function parameterDraftDescriptors(drafts, projection, modules, parameterByModule) {
  if (!draftList(drafts)) return new Map();
  const result = new Map();
  try {
    for (const draft of drafts) {
      if (!draftPlain(draft)) return new Map();
      const moduleId = draft.scope?.module_id, role = draft.module_role;
      const current = parameterByModule.get(moduleId)?.get(role);
      if (!matchingParameterDraft(draft, current, projection, modules)) return new Map();
      let byRole = result.get(moduleId);
      if (!byRole) result.set(moduleId, byRole = new Map());
      if (byRole.has(role)) return new Map();
      byRole.set(role, draft);
    }
  } catch (error) {
    if (error instanceof TypeError) return new Map();
    throw error;
  }
  return result;
}

function draftValueText(field) {
  return Object.hasOwn(field, 'value') ?
    projectedValueText(field.value) + (field.unit === null ? '' : ' ' + field.unit) :
    'Kein Wert';
}
function parameterDraftSection(document, draft) {
  const section = element(document, 'section', 'ps-module-detail__parameter-draft');
  section.setAttribute('data-draft-role', draft.module_role);
  section.setAttribute('data-draft-status', draft.status);
  section.setAttribute('data-statement-limit', draft.statement_limit);
  child(section, document, 'h6', '', 'Ungespeicherter Vorschlag – keine Änderung in Home Assistant');
  child(section, document, 'p', 'ps-module-detail__note',
    'Nur lokale Deklarationsprüfung; keine Prüfung tatsächlicher Helfergrenzen, Referenzexistenz, Regelwirkung oder Übernahme.');
  const fields = child(section, document, 'dl', 'ps-module-detail__fields');
  pair(document, fields, 'Entwurfsstatus', {review:'Zur Prüfung', incomplete:'Unvollständig oder ungültig',
    unchanged:'Unverändert'}[draft.status]);
  pair(document, fields, 'Lokale Deklarationsprüfung vollständig', draft.candidate_complete ? 'Ja' : 'Nein');
  const list = child(section, document, 'ul', 'ps-module-detail__draft-changes');
  for (const change of draft.changes) {
    const row = child(list, document, 'li', 'ps-module-detail__draft-change');
    row.setAttribute('data-draft-parameter-id', change.parameter_id);
    const binding = change.binding;
    child(row, document, 'p', '', binding.label + ' · ' + (change.before.label ?? change.parameter_id));
    const details = child(row, document, 'dl', 'ps-module-detail__fields');
    pair(document, details, 'Bindungsart', binding.binding_kind);
    if (binding.binding_kind === 'rule') {
      pair(document, details, 'Regelkennung', binding.rule_id);
      pair(document, details, 'Regelrevision', revisionText(binding.rule_revision));
    } else {
      pair(document, details, 'Helferkennung', binding.helper_id);
      if (Object.hasOwn(binding, 'helper_revision')) {
        pair(document, details, 'Helferrevision', revisionText(binding.helper_revision));
      }
    }
    pair(document, details, 'Parameterkennung', change.parameter_id);
    pair(document, details, 'Deklarierter Iststand', draftValueText(change.before), 'ps-module-detail__draft-before');
    pair(document, details, 'Iststatus', change.before.status + ' · ' + change.before.reason);
    pair(document, details, 'Lokaler Vorschlagswert', draftValueText(change.after), 'ps-module-detail__draft-after');
    pair(document, details, 'Vorschlagsstatus', change.after.status + ' · ' + change.after.reason);
    pair(document, details, 'Lokale Änderung', change.changed === null ? 'Nicht vergleichbar' :
      change.changed ? 'Geändert' : 'Unverändert');
  }
  return section;
}

const LEARNING_STATUS_TEXT = Object.freeze({
  linked: 'Kontext zugeordnet',
  provided: 'Bereitgestellt',
  not_provided: 'Nicht bereitgestellt',
  unknown: 'Unbekannt',
  corresponds: 'Entspricht der erklärten Erwartung',
  differs: 'Weicht von der erklärten Erwartung ab'
});
function attachedLearningByModule(learningProjections, projection, modules) {
  const byModule = new Map();
  for (const attachment of array(learningProjections, 'Lernbeobachtungen')) {
    const moduleID = attachment?.scope?.module_id;
    expect(identifier(moduleID) && modules.has(moduleID) &&
      descriptorContext(attachment.scope, projection, moduleID) &&
      Object.hasOwn(attachment, 'result') && !byModule.has(moduleID),
    'Lernbeobachtung gehört nicht eindeutig zum angezeigten Modulkontext.');
    const result = attachment.result;
    if (result !== null) {
      // The compositor supplies the exact result already returned by
      // attachW08LearningResult. Retain the whole object. Check display scope
      // only; do not re-establish evidence/proposal/role binding here.
      expect(result && result.status === 'linked' && result.context &&
        result.context.zone_id === projection.zone_id &&
        result.context.revision === projection.revision &&
        result.context.module_id === moduleID &&
        result.binding_snapshot_id === projection.snapshot_id,
      'Angefügte Lernbeobachtung besitzt keinen passenden dargestellten Kontext.');
    }
    byModule.set(moduleID, result);
  }
  return byModule;
}
function learningText(value) {
  expect(typeof value === 'string', 'Bereitgestellter W08-Anzeigetext erforderlich.');
  return value;
}
function learningUintText(value) {
  expect(Number.isSafeInteger(value) && value >= 0, 'Bereitgestellte W08-Zeitmarke oder Anzahl nicht darstellbar.');
  return String(value);
}
function learningStatus(document, parent, record) {
  expect(record && typeof record.status === 'string' &&
    Object.hasOwn(LEARNING_STATUS_TEXT, record.status) && identifier(record.reason),
  'Bereitgestellter W08-Abschnitt besitzt keinen darstellbaren Status.');
  parent.setAttribute('data-learning-status', record.status);
  parent.setAttribute('data-learning-reason', record.reason);
  child(parent, document, 'p', 'ps-module-detail__learning-status', LEARNING_STATUS_TEXT[record.status]);
  child(parent, document, 'p', 'ps-module-detail__learning-reason', record.reason);
}
function historicalWindowDisplay(document, parent, display) {
  // Captions, readably rounded interval and uncertainty explanations have
  // already been produced by W08. Render them verbatim, without arithmetic.
  expect(display && typeof display === 'object', 'Bereitgestellte W08-Fensteranzeige erforderlich.');
  const card = child(parent, document, 'article', 'ps-module-detail__learning-window');
  child(card, document, 'p', 'ps-module-detail__learning-window-title', learningText(display.title));
  for (const key of ['eligible', 'hits', 'misses', 'unknown_with_b', 'unknown_without_b', 'observed_share',
    'binomial_basis', 'interval_status']) {
    const line = child(card, document, 'p', 'ps-module-detail__learning-caption', learningText(display[key]));
    line.setAttribute('data-learning-field', key);
  }
  if (display.interval_value !== null) {
    const line = child(card, document, 'p', 'ps-module-detail__learning-interval', learningText(display.interval_value));
    line.setAttribute('data-learning-field', 'interval_value');
  }
}
function historicalLearning(document, parent, history) {
  const section = child(parent, document, 'section', 'ps-module-detail__learning-history');
  child(section, document, 'h6', '', 'Frühere Beobachtungs- und Referenzfenster');
  learningStatus(document, section, history);
  if (history.status !== 'provided') return;
  const fields = child(section, document, 'dl', 'ps-module-detail__fields');
  pair(document, fields, 'Historischer Stand (Zeitmarke)', learningUintText(history.as_of_tick));
  const windows = child(section, document, 'div', 'ps-module-detail__learning-windows');
  historicalWindowDisplay(document, windows, history.display?.episodes);
  historicalWindowDisplay(document, windows, history.display?.reference);
  child(section, document, 'p', 'ps-module-detail__learning-interpretation', learningText(history.display.interpretation));
}
function learningProposal(document, parent, proposal) {
  const section = child(parent, document, 'section', 'ps-module-detail__learning-proposal');
  child(section, document, 'h6', '', 'Vorab erklärte Beobachtungsfrage');
  learningStatus(document, section, proposal);
  if (proposal.status !== 'provided') return;
  const request = proposal.request;
  expect(request, 'Bereitgestellte W08-Beobachtungsfrage erforderlich.');
  const fields = child(section, document, 'dl', 'ps-module-detail__fields');
  pair(document, fields, 'Fragekennung', learningText(request.proposal_id));
  pair(document, fields, 'Vorab formuliert (Zeitmarke)', learningUintText(request.formulated_tick));
  pair(document, fields, 'Fensterbeginn (Zeitmarke)', learningUintText(request.start_tick));
  pair(document, fields, 'Fensterende (Zeitmarke)', learningUintText(request.end_tick));
  pair(document, fields, 'Erklärte Erwartung', learningText(request.expected));
  pair(document, fields, 'Angegebene historische Verknüpfung', learningText(proposal.historical_record_link));
}
function laterLearning(document, parent, later) {
  const section = child(parent, document, 'section', 'ps-module-detail__learning-later');
  child(section, document, 'h6', '', 'Spätere Beobachtung');
  learningStatus(document, section, later);
  if (Object.hasOwn(later, 'text')) {
    child(section, document, 'p', 'ps-module-detail__learning-later-text', learningText(later.text));
  }
  if (Object.hasOwn(later, 'counts')) {
    const fields = child(section, document, 'dl', 'ps-module-detail__fields');
    pair(document, fields, 'Erfasst (Zeitmarke)', learningUintText(later.recorded_tick));
    const counts = later.counts;
    for (const [key,label] of [
      ['eligible','Geeignete Fenster'], ['hits','Treffer'], ['misses','Nichttreffer'],
      ['unknown_with_b','Eignung unbekannt, B beobachtet'],
      ['unknown_without_b','Eignung unbekannt, kein B beobachtet']
    ]) {
      const row = pair(document, fields, label, learningUintText(counts[key]));
      row.setAttribute('data-learning-count', key);
    }
    const share = counts.observed_share;
    // The pair is an already-provided share. Do not divide, infer from counts,
    // or turn a missing share into 0.
    const shareText = share === null ? 'Kein Anteil ausgegeben' :
      learningUintText(share.numerator) + '/' + learningUintText(share.denominator);
    pair(document, fields, 'Beobachteter Anteil (ausgegeben)', shareText, 'ps-module-detail__learning-share');
  }
}
function feedbackLearning(document, parent, feedback) {
  const section = child(parent, document, 'section', 'ps-module-detail__learning-feedback');
  child(section, document, 'h6', '', 'Freiwillige Rückmeldung');
  learningStatus(document, section, feedback);
  if (feedback.status !== 'provided') return;
  child(section, document, 'p', 'ps-module-detail__learning-feedback-text', learningText(feedback.text));
  const fields = child(section, document, 'dl', 'ps-module-detail__fields');
  pair(document, fields, 'Rückmeldungskennung', learningText(feedback.feedback_id));
  pair(document, fields, 'Erfasst (Zeitmarke)', learningUintText(feedback.recorded_tick));
  pair(document, fields, 'Ausdrückliche Auswahl', learningText(feedback.choice), 'ps-module-detail__learning-choice');
}
function learningResultElement(document, result) {
  const section = element(document, 'section', 'ps-module-detail__learning');
  child(section, document, 'h5', '', 'Lernbeobachtung · bereitgestellte Auswertung');
  learningStatus(document, section, result);
  child(section, document, 'p', 'ps-module-detail__note',
    'Anlass A und Folgebeobachtung B gehören zum deklarierten Beobachtungskontext. Die Anzeigebindung ist keine historische Messung. Beobachtung und freiwillige Rückmeldung werden getrennt gezeigt.');
  const evidence = detailDisclosure(section, document, 'learning-evidence', 'Beobachtungsfenster, Vorschlag und Rückmeldung');
  const context = child(evidence, document, 'dl', 'ps-module-detail__fields');
  pair(document, context, 'Anzeigebindung (Snapshot)', learningText(result.binding_snapshot_id));
  pair(document, context, 'Deklarierter Anwesenheitsbezug', learningText(result.context.presence_reference_id));
  pair(document, context, 'Deklarierte Beobachtungsrolle', learningText(result.context.observed_role));
  pair(document, context, 'Deklarierter Beobachtungsbezug', learningText(result.context.observed_reference_id));
  pair(document, context, 'Deklariertes beobachtetes Mitglied', learningText(result.context.observed_member_id));
  pair(document, context, 'Angegebene historische Quelle', learningText(result.context.source_id));
  pair(document, context, 'Angegebene Zeitbasis', learningText(result.context.time_basis));
  historicalLearning(document, evidence, result.history);
  learningProposal(document, evidence, result.proposal);
  laterLearning(document, evidence, result.later);
  feedbackLearning(document, evidence, result.feedback);
  child(section, document, 'p', 'ps-module-detail__learning-limit', learningText(result.statement_limit));
  return section;
}

/** Render only the supplied shared projection. This function returns a detached
 * section; mounting, refresh lifecycle and the existing app route stay with the
 * calling view. No implicit data, navigation, actions or application state. */
// The native Area field is a room reference, not an activated Module or a
// second value. Only a configured binding can render an actual metric.
// Missing/unclear configuration stays a neutral setup indication.
export function areaMeasurementCaption(binding,report){
  if(binding.configuration_status==='configured'){
    return binding.report_status==='reported' ? report.state+' '+report.unit :
      binding.report_status==='unavailable' ? 'Aktuell nicht verfügbar' :
      binding.report_status==='invalid' ? 'Meldung oder Einheit ungeeignet' : 'Aktuell unbekannt';
  }
  return binding.configuration_status==='not_configured' ? 'Referenz nicht eingerichtet' :
    binding.configuration_status==='not_declared' ? 'Referenz nicht mitgeliefert' : 'Bezug unklar';
}
function renderAreaMeasurements(document,area,memberMap){
  const section=element(document,'section','ps-module-detail__area-measurements');
  child(section,document,'h3','','Raumreferenzen');
  child(section,document,'p','ps-module-detail__note',
    'Ausdrücklich bereitgestellte native Area-Referenzen. Keine eigene Berechnung oder Modulaktivierung.');
  const fields=child(section,document,'dl','ps-module-detail__fields');
  fields.setAttribute('style',ROLE_GRID_STYLE);
  const labels={temperature:'Raumtemperatur',relative_humidity:'Raumfeuchte'};
  for(const kind of ['temperature','relative_humidity']){
    const b=area.bindings[kind];
    const row=child(fields,document,'div','ps-module-detail__area-reference');
    row.setAttribute('data-area-measurement',kind);
    row.setAttribute('data-configuration-status',b.configuration_status);
    row.setAttribute('data-report-status',b.report_status);
    row.setAttribute('style',CARD_STYLE);
    child(row,document,'dt','',labels[kind]);
    child(row,document,'dd','ps-module-detail__area-value',
      areaMeasurementCaption(b,memberMap.get(b.report_member_id)));
    if(b.configuration_status==='configured'){
      row.setAttribute('data-reference-id',b.reference_id);
      child(row,document,'dd','ps-module-detail__area-reporter',b.entity_id);
    }
  }
  return section;
}

export function renderModuleDetail(document, projection, options) {
  expect(document && typeof document.createElement === 'function', 'DOM-Dokument erforderlich.');
  expect(options && typeof options.stockSnapshotText === 'function', 'Bestehender Meldewert-Formatter erforderlich.');
  const { stockSnapshotText, ruleProjections = [], parameterProjections = [], learningProjections = [],
    parameterDraftProjections = [] } = options;
  expect(projection && identifier(projection.zone_id) && revisionValue(projection.revision) &&
    identifier(projection.snapshot_id), 'Deklarierter Zonen-, Revisions- und Snapshotkontext erforderlich.');
  const members = uniqueIDs(projection.members, 'id', 'Bereitgestellte Meldungen');
  const memberships = uniqueIDs(projection.memberships, 'id', 'Deklarierte Mitgliedschaften');
  const modules = uniqueIDs(projection.modules, 'module_id', 'Deklarierte Module');

  for (const member of members.values()) {
    expect(member.snapshot_id === projection.snapshot_id &&
      nullableID(member.source_id) && nullableID(member.reported_at),
    'Meldungszeile besitzt keinen passenden dargestellten Snapshotkontext.');
  }
  for (const membership of memberships.values()) {
    const basis = array(membership.basis, 'Mitgliedschaftsherkunft');
    expect(basis.every(b => typeof b === 'string' && Object.hasOwn(BASIS_TEXT, b)) &&
      new Set(basis).size === basis.length, 'Ungültige deklarierte Mitgliedschaftsherkunft.');
  }
  const graphByModule = ruleGraphsByModule(ruleProjections, projection, modules);
  const parameterByModule = parameterDescriptors(parameterProjections, projection, modules);
  const parameterDraftByModule = parameterDraftDescriptors(parameterDraftProjections, projection, modules, parameterByModule);
  const learningByModule = attachedLearningByModule(learningProjections, projection, modules);
  const presenceMember = prepareBinding(projection.presence, 'presence', members);
  const occupancy = resolveNativeAnchorOccupancy(projection);
  const areaMeasurements = resolveAreaMeasurementReferences(projection);
  const moduleRows = [];
  for (const module of modules.values()) {
    expect(module.roles, 'Deklarierte Modulrollen erforderlich.');
    // Presence is already projected once at zone level; do not render or derive
    // a separate presence binding inside a module.
    moduleRows.push({ module, lightMember: prepareBinding(module.roles.light, 'light', members),
      luxMember: prepareBinding(module.roles.lux, 'lux', members) });
  }

  const root = element(document, 'section', 'ps-module-detail');
  root.setAttribute('aria-label', 'Moduldetails der Zone ' + projection.zone_id);
  root.setAttribute('data-zone-id', projection.zone_id);
  root.setAttribute('data-revision', String(projection.revision));
  root.setAttribute('data-revision-type', typeof projection.revision);
  root.setAttribute('data-snapshot-id', projection.snapshot_id);
  root.setAttribute('style', 'display:grid;gap:.65rem;'+CARD_STYLE);
  child(root, document, 'h2', '', 'Moduldetails');
  const context = child(root, document, 'dl', 'ps-module-detail__context');
  pair(document, context, 'Zone', projection.zone_id);
  const contextDetails = detailDisclosure(root, document, 'zone-context', 'Revisions- und Snapshotdetails');
  const technicalContext = child(contextDetails, document, 'dl', 'ps-module-detail__fields');
  pair(document, technicalContext, 'Revision', revisionText(projection.revision));
  pair(document, technicalContext, 'Snapshot', projection.snapshot_id);
  child(root, document, 'p', 'ps-module-detail__note',
    'Anwesenheit ist zonengemeinsam und wird einmal gezeigt. Meldungen, Zuordnungen und Regelbeschreibungen bleiben getrennt.');

  const sharedPresence = roleElement(document, projection.presence, presenceMember, 'h3',
    occupancy.declared ? 'Anwesenheitsrolle (zonengemeinsam)' : 'Anwesenheit (zonengemeinsam)', stockSnapshotText);
  if (occupancy.declared) {
    // Additional native reporting within this same shared role card, not a
    // second membership row or role binding.
    const nativeReport = child(sharedPresence, document, 'div', 'ps-module-detail__native-zone-occupancy');
    nativeReport.setAttribute('data-native-occupancy-status', occupancy.status);
    child(nativeReport, document, 'h4', '', 'Native Zonenanwesenheit (HA-Meldung)');
    child(nativeReport, document, 'p', 'ps-module-detail__status', nativeAnchorCaption(occupancy));
    child(nativeReport, document, 'p', 'ps-module-detail__note',
      'Separat von der Anwesenheitsrolle. Nur die vorgelegte native Zonenmeldung, kein Nachweis vollständiger Abwesenheit.');
  }
  root.append(sharedPresence);
  if(areaMeasurements!==null)root.append(renderAreaMeasurements(document,areaMeasurements,members));

  const moduleSection = child(root, document, 'section', 'ps-module-detail__modules');
  child(moduleSection, document, 'h3', '', 'Module');
  if (!moduleRows.length) child(moduleSection, document, 'p', 'ps-module-detail__note',
    'Keine Module im bereitgestellten Zonenstand deklariert.');
  for (const row of moduleRows) {
    const item = child(moduleSection, document, 'article', 'ps-module-detail__module');
    item.setAttribute('data-module-id', row.module.module_id);
    item.setAttribute('style', 'display:grid;gap:.55rem;'+CARD_STYLE);
    child(item, document, 'h4', '', row.module.module_id);
    child(item, document, 'p', 'ps-module-detail__note', 'Anwesenheit: gemeinsame Zonenanzeige oben.');
    const roles = child(item, document, 'div', 'ps-module-detail__role-grid');
    roles.setAttribute('style', ROLE_GRID_STYLE);
    roles.append(roleElement(document, row.module.roles.light, row.lightMember, 'h5', 'Licht', stockSnapshotText));
    roles.append(roleElement(document, row.module.roles.lux, row.luxMember, 'h5', 'Helligkeit (Lux)', stockSnapshotText));
    const parameterRows = parameterByModule.get(row.module.module_id);
    if (parameterRows) {
      for (const parameters of parameterRows.values()) {
        const section = projectedParameters(document, parameters, projection, row.module);
        const draft = parameterDraftByModule.get(row.module.module_id)?.get(parameters.module_role);
        if (draft) section.append(parameterDraftSection(document, draft));
        item.append(section);
      }
    }
    const graph = graphByModule.get(row.module.module_id);
    if (graph !== undefined) {
      // Existing graph visual remains the one exact subtree. Keep its explicit
      // neutral message visible when unavailable/empty; nonempty supplied
      // details follow the primary role and parameter information.
      const section = ruleFlowSection(document, graph, {
        zone_id: projection.zone_id, revision: projection.revision,
        snapshot_id: projection.snapshot_id, module_id: row.module.module_id
      });
      if (section.getAttribute('data-rule-flow-status') === 'supplied' && graph.rules.length)
        detailDisclosure(item, document, 'rule-flow', 'Regelpfad und Belege').append(section);
      else item.append(section);
    }
    const learning = learningByModule.get(row.module.module_id);
    if (learning !== undefined && learning !== null) item.append(learningResultElement(document, learning));
  }

  const membershipSection = child(root, document, 'section', 'ps-module-detail__memberships');
  child(membershipSection, document, 'h3', '', 'Deklarierte Mitgliedschaften');
  child(membershipSection, document, 'p', 'ps-module-detail__note',
    'Die Liste bezeichnet die bestehenden Mitgliedschaften getrennt von den Modulreferenzen; sie ist keine Meldung oder Zuordnung zu einer bestimmten Rolle.');
  if (!memberships.size) {
    child(membershipSection, document, 'p', 'ps-module-detail__note', 'Keine Mitgliedschaften im bereitgestellten Zonenstand deklariert.');
  } else {
    const details = detailDisclosure(membershipSection, document, 'membership', 'Mitgliedschaftsdetails');
    const list = child(details, document, 'ul', 'ps-module-detail__membership-list');
    for (const membership of memberships.values()) {
      const row = child(list, document, 'li', 'ps-module-detail__membership');
      child(row, document, 'p', '', membership.id);
      child(row, document, 'p', 'ps-module-detail__note', membership.basis.length
        ? membership.basis.map(b => BASIS_TEXT[b]).join(' · ')
        : 'Herkunftsart nicht angegeben');
    }
  }
  return root;
}
