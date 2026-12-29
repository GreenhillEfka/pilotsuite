/** Passive standard-template metadata in an existing detached module card.
 * Consumes the actual App result; never evaluates rule coverage or generates
 * rules, values, controls, navigation, or actions.
 */
const ROLES = ['presence', 'light', 'lux'];
const SCOPE = ['zone_id', 'revision', 'snapshot_id', 'module_id'];
const CLASS = 'ps-module-detail__template-offer';
const id = value => typeof value === 'string' && value.length > 0 && value.trim() === value;
const revision = value => id(value) || Number.isSafeInteger(value) && value >= 0;
const text = value => typeof value === 'string' && value.trim().length > 0;
const list = value => Array.isArray(value) && Array.from(value).every((_, i) => Object.hasOwn(value, i));
const scopeOk = value => value && typeof value === 'object' &&
  Object.keys(value).length === SCOPE.length && SCOPE.every(k => Object.hasOwn(value, k)) &&
  id(value.zone_id) && revision(value.revision) && id(value.snapshot_id) && id(value.module_id);
const sameScope = (a, b) => scopeOk(a) && scopeOk(b) && SCOPE.every(k => a[k] === b[k]);
const sole = (rows, predicate) => {
  const matches = rows.filter(predicate);
  return matches.length === 1 ? matches[0] : null;
};
function isElement(node, document, parent, tag, className) {
  return node && node.nodeType === 1 && node.ownerDocument === document &&
    node.parentNode === parent && typeof node.tagName === 'string' &&
    node.tagName.toLowerCase() === tag && node.className === className;
}
function childrenOf(node, document) {
  if (!node || node.children == null) return [];
  const rows = Array.from(node.children);
  return rows.every(row => row?.nodeType === 1 && row.ownerDocument === document &&
    row.parentNode === node) ? rows : [];
}
function cardFor(document, view, scope) {
  const root = view.element;
  if (!isElement(root, document, null, 'section', 'ps-module-detail') ||
      root.getAttribute('data-zone-id') !== scope.zone_id ||
      root.getAttribute('data-revision') !== String(scope.revision) ||
      root.getAttribute('data-revision-type') !== typeof scope.revision ||
      root.getAttribute('data-snapshot-id') !== scope.snapshot_id) return null;
  const modules = sole(childrenOf(root, document), row => row.className === 'ps-module-detail__modules');
  if (!isElement(modules, document, root, 'section', 'ps-module-detail__modules')) return null;
  const card = sole(childrenOf(modules, document), row => row.className === 'ps-module-detail__module' &&
    row.getAttribute('data-module-id') === scope.module_id);
  return isElement(card, document, modules, 'article', 'ps-module-detail__module') ? card : null;
}
function describe(entry, module) {
  const role = entry.module_role, scope = module.scope, result = entry.result;
  const coverage = entry.declaredCoverage, proposal = result?.proposal;
  if (entry.status !== 'projected' || !ROLES.includes(role) ||
      !sameScope(entry.scope, scope) || !sameScope(coverage?.scope, scope) ||
      coverage.module_role !== role || entry.moduleRuleCoverage !== (module.ruleProjection?.coverage ?? null) ||
      coverage.result?.zustand !== 'belegte Lücke' ||
      (entry.moduleRuleCoverage !== null && entry.moduleRuleCoverage.zustand !== coverage.result.zustand) ||
      !sameScope(result?.scope, scope) || result.module_role !== role ||
      result.reason !== 'DESCRIPTIVE_TEMPLATE_OFFERED' ||
      result.coverage_result?.zustand !== coverage.result.zustand ||
      !list(coverage.result.gruende) || !coverage.result.gruende.length ||
      !coverage.result.gruende.every(text) || !list(result.coverage_result.gruende) ||
      coverage.result.gruende.length !== result.coverage_result.gruende.length ||
      !coverage.result.gruende.every((reason, i) => reason === result.coverage_result.gruende[i]) ||
      !proposal || proposal.metadata_only !== true || proposal.user_review_required !== true ||
      !id(proposal.template_id) || !Number.isSafeInteger(proposal.template_version) ||
      proposal.template_version < 1 || !text(proposal.label) || !text(proposal.description)) return null;
  const references = rows => list(rows) && rows.every(row => row && ROLES.includes(row.role) &&
    id(row.reference_id) && id(row.report_member_id));
  if (!references(proposal.required_references) || !references(proposal.optional_references) ||
      !list(proposal.expected_helpers) || !proposal.expected_helpers.every(row => row &&
        ROLES.includes(row.role) && text(row.kind) && text(row.purpose)) ||
      !list(proposal.expected_parameters) || !proposal.expected_parameters.every(row => row &&
        text(row.purpose) && text(row.kind) && typeof row.required === 'boolean' &&
        (!Object.hasOwn(row, 'permitted_units') || list(row.permitted_units) && row.permitted_units.every(text)))) return null;
  return proposal;
}
function add(parent, document, tag, value) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  parent.append(node);
  return node;
}
function detailRows(section, document, heading, rows) {
  if (rows.length === 0) return;
  add(section, document, 'h6', heading);
  const items = add(section, document, 'ul');
  for (const row of rows) add(items, document, 'li', row);
}
const roleLabel = role => ({presence:'Anwesenheit', light:'Licht', lux:'Helligkeit'})[role];
function render(document, entry, proposal) {
  const section = document.createElement('section');
  section.className = CLASS;
  section.setAttribute('data-template-role', entry.module_role);
  section.setAttribute('data-template-id', proposal.template_id);
  section.setAttribute('data-template-version', String(proposal.template_version));
  add(section, document, 'h5', 'Vorlagenvorschlag · ' + proposal.label);
  add(section, document, 'p', proposal.description);
  add(section, document, 'p', 'Nur Vorschlag zur bewussten Prüfung. Keine eingerichtete Regel, keine Übernahme oder Ausführung.');
  add(section, document, 'p', 'Vorlage ' + proposal.template_id + ' · Version ' + proposal.template_version);
  detailRows(section, document, 'Angegebene Gründe der Funktionslücke', entry.declaredCoverage.result.gruende);
  const referenceText = row => roleLabel(row.role) + ': ' + row.reference_id + ' · Meldungsbezug ' + row.report_member_id;
  detailRows(section, document, 'Erforderliche Bezüge', proposal.required_references.map(referenceText));
  detailRows(section, document, 'Optionale Bezüge', proposal.optional_references.map(referenceText));
  detailRows(section, document, 'Erwartete Helfer', proposal.expected_helpers.map(row => row.purpose + ' · ' + row.kind));
  detailRows(section, document, 'Erwartete Parameter (keine Werte vorgegeben)', proposal.expected_parameters.map(row =>
    row.purpose + ' · ' + row.kind + ' · ' + (row.required ? 'erforderlich' : 'optional') +
    (row.permitted_units?.length ? ' · Einheiten: ' + row.permitted_units.join(', ') : '')));
  return section;
}
/** Append each uniquely scoped actual offered descriptor to its one existing
 * selected card. Only the original detached Composer view owned by this App
 * may receive an adjunct. No second view or coverage decision is made.
 */
export function appendSelectedModuleTemplateOffers(document, appView, selectedView) {
  if (!document || typeof document.createElement !== 'function' ||
      appView?.schema !== 'pilotsuite.passive-app-view/2' ||
      !selectedView?.projection || appView.snapshot_id !== selectedView.projection.snapshot_id ||
      !list(appView.zoneViews) || appView.zoneViews.filter(row => row === selectedView).length !== 1 ||
      appView.zoneViews.filter(row => row?.projection?.zone_id === selectedView.projection.zone_id).length !== 1 ||
      !list(selectedView.moduleViews) || appView.templateOffers?.status !== 'provided' ||
      !list(appView.templateOffers.entries)) return 0;
  const entries = appView.templateOffers.entries;
  let count = 0;
  for (const module of selectedView.moduleViews) {
    const scope = module?.scope, projection = selectedView.projection;
    if (!scopeOk(scope) || !['zone_id','revision','snapshot_id'].every(k => scope[k] === projection[k]) ||
        selectedView.moduleViews.filter(row => row?.scope?.module_id === scope.module_id).length !== 1) continue;
    const card = cardFor(document, selectedView, scope);
    if (!card || typeof card.append !== 'function') continue;
    for (const role of ROLES) {
      const entry = sole(entries, row => row?.module_role === role && sameScope(row.scope, scope));
      if (!entry || !id(entry.request_id) || entries.filter(row => row?.request_id === entry.request_id).length !== 1 ||
          childrenOf(card, document).some(row => row.className === CLASS &&
            row.getAttribute('data-template-role') === role)) continue;
      const proposal = describe(entry, module);
      if (proposal === null) continue;
      card.append(render(document, entry, proposal));
      count++;
    }
  }
  return count;
}
