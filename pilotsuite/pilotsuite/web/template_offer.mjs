/**
 * Declarative, passive offer metadata for PilotSuite's standard-template catalogue.
 * Consumes the supplied W02 zone projection and an explicitly scoped N3 result.
 * An offer describes a reviewable idea, never an existing rule or its execution.
 * No acquisition, generation, default values, adoption or rule evaluation.
 */
export function projectTemplateOffer(input) {
  const roles = ['presence', 'light', 'lux'];
  const keys = ['zone_id', 'revision', 'snapshot_id', 'module_id'];
  const id = v => typeof v === 'string' && v.length > 0 && v.trim() === v;
  const revision = v => id(v) || (Number.isSafeInteger(v) && v >= 0);
  const scopeOf = v => v && typeof v === 'object' && !Array.isArray(v) &&
    Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k)) &&
    id(v.zone_id) && revision(v.revision) && id(v.snapshot_id) && id(v.module_id)
      ? Object.fromEntries(keys.map(k => [k, v[k]])) : null;
  const sameScope = (a, b) => !!a && !!b && keys.every(k => a[k] === b[k]);
  const scope = scopeOf(input?.scope);
  const module_role = roles.includes(input?.module_role) ? input.module_role : null;
  let coverage_result = null;
  const answer = (reason, unresolved_roles = [], proposal = null) =>
    ({scope, module_role, coverage_result, reason, unresolved_roles, proposal});
  if (!scope || !module_role) return answer('INVALID_CONTEXT');

  const projection = input.zone_projection;
  if (!projection || !['zone_id', 'revision', 'snapshot_id'].every(k => scope[k] === projection[k]) ||
      !Array.isArray(projection.modules)) return answer('INVALID_CONTEXT');
  const moduleIDs = Array.from(projection.modules, row => row?.module_id);
  if (!moduleIDs.every(id) || new Set(moduleIDs).size !== moduleIDs.length ||
      !moduleIDs.includes(scope.module_id)) return answer('INVALID_CONTEXT');
  const module = projection.modules.find(row => row.module_id === scope.module_id);

  // The explicitly scoped assessment remains the only coverage source.
  const coverage = input.coverage;
  if (!sameScope(scope, scopeOf(coverage?.scope)) || coverage?.module_role !== module_role)
    return answer('COVERAGE_CONTEXT_MISMATCH');
  const result = coverage.result;
  if (!result || !['passt', 'unklar', 'belegte Lücke'].includes(result.zustand) ||
      !Array.isArray(result.gruende) || !result.gruende.length ||
      !Array.from(result.gruende).every(v => typeof v === 'string' && v.trim().length > 0))
    return answer('COVERAGE_NOT_DECLARED');
  coverage_result = {zustand:result.zustand, gruende:result.gruende.slice()};
  if (coverage_result.zustand === 'passt') return answer('COVERAGE_MATCHES');
  if (coverage_result.zustand === 'unklar') return answer('COVERAGE_UNCLEAR');
  if (module_role === 'lux') return answer('NO_TEMPLATE_FOR_ROLE');

  // Use only the already-qualified report reference, never search for an
  // alternative sensor, reinterpret its state, or derive actual rule/Helper IDs.
  const unique = (rows, key, value) => {
    if (!Array.isArray(rows)) return null;
    const matches = rows.filter(row => row && row[key] === value);
    return matches.length === 1 ? matches[0] : null;
  };
  const declaredReference = role => {
    const b = role === 'presence' ? projection.presence : module.roles?.[role];
    if (!b || b.role !== role || b.status !== 'known' || b.reason !== 'REPORTED' ||
        !id(b.reference_id) || !id(b.report_member_id) ||
        !Array.isArray(b.reference_ids) || b.reference_ids.length !== 1 ||
        b.reference_ids[0] !== b.reference_id) return null;
    const ref = unique(projection.references, 'reference_id', b.reference_id);
    const report = unique(projection.members, 'id', b.report_member_id);
    if (!ref || ref.report_member_id !== b.report_member_id ||
        !report || report.snapshot_id !== scope.snapshot_id) return null;
    return {role, reference_id:b.reference_id, report_member_id:b.report_member_id};
  };
  const presence = declaredReference('presence');
  const light = module_role === 'light' ? declaredReference('light') : null;
  const unresolved = [];
  if (!presence) unresolved.push('presence');
  if (module_role === 'light' && !light) unresolved.push('light');
  if (unresolved.length) return answer('REQUIRED_REFERENCES_UNAVAILABLE', unresolved);

  // This offer needs separately described presence and light references.
  // Equal references do not establish that distinction; they are not a diagnosis.
  if (light && (light.reference_id === presence.reference_id ||
                light.report_member_id === presence.report_member_id))
    return answer('REQUIRED_REFERENCE_DISTINCTION_UNCLEAR', ['presence', 'light']);

  // Template metadata, not the actual existing rule's parameter roster.
  const presenceHelper = {role:'presence', kind:'boolean-state',
    purpose:'Erwarteter vorhandener Anwesenheits-Helfer; konkrete Bindung nicht bestimmt'};
  const presenceReference = {purpose:'Anwesenheitsbezug', kind:'reference', required:true};
  const base = {template_version:1, user_review_required:true,
    metadata_only:true,
    expected_helpers:[presenceHelper],
    required_references:[presence],
    optional_references:[]};
  if (module_role === 'presence') {
    return answer('DESCRIPTIVE_TEMPLATE_OFFERED', [], {...base,
      template_id:'presence-with-followup',
      label:'Anwesenheit mit Nachlauf',
      description:'Fachliche Vorlage für vorhandene Präsenzsignale und den zugeordneten Anwesenheitszustand.',
      expected_parameters:[presenceReference,
        {purpose:'Nachlauf', kind:'duration', required:true, permitted_units:['s','min','h']}]
    });
  }

  const lux = declaredReference('lux');
  const expected_parameters = [presenceReference,
    {purpose:'Lichtbezug', kind:'reference', required:true}];
  // An optional brightness condition is merely described when its existing
  // reference has a suitable supplied report. No selection or threshold value.
  if (lux) expected_parameters.push(
    {purpose:'Helligkeitsbezug', kind:'reference', required:false},
    {purpose:'Luxschwelle', kind:'illuminance', required:false, permitted_units:['lx']});
  return answer('DESCRIPTIVE_TEMPLATE_OFFERED', [], {...base,
    template_id:'presence-driven-light',
    label:'Licht nach Anwesenheit',
    description:'Fachliche Vorlage zur Verbindung des gemeinsamen Anwesenheitsbezugs mit dem vorhandenen Lichtbezug.',
    required_references:[presence, light],
    optional_references:lux ? [lux] : [],
    expected_parameters
  });
}
