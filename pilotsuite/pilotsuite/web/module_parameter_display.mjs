// PilotSuite: pure module-parameter display adapter, no product I/O.
export function projectModuleParameters(input) {
  // Passive product projection of explicitly declared parameters of existing
  // bindings. No default fields, value conversion, reference discovery or rule evaluation.
  const roles = ["presence", "light", "lux"];
  const kinds = ["duration", "illuminance", "reference", "boolean"];
  const scopeKeys = ["zone_id", "revision", "snapshot_id", "module_id"];
  const record = value => value !== null && typeof value === "object" &&
    !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
  const owned = (value, key) => Object.hasOwn(value, key);
  const read = (value, key) => {
    const d = Object.getOwnPropertyDescriptor(value, key);
    return d?.enumerable && Object.hasOwn(d, "value") ? d.value : undefined;
  };
  const identifier = value => typeof value === "string" && value.length > 0 && value.trim() === value;
  const revision = value => identifier(value) || Number.isSafeInteger(value) && value >= 0;
  const scope = value => {
    if (!record(value) || Object.keys(value).length !== scopeKeys.length ||
        !scopeKeys.every(key => owned(value, key))) return null;
    const s = Object.fromEntries(scopeKeys.map(key => [key, read(value, key)]));
    return identifier(s.zone_id) && revision(s.revision) && identifier(s.snapshot_id) &&
      identifier(s.module_id) ? s : null;
  };
  const sameScope = (a, b) => !!a && !!b && scopeKeys.every(key => a[key] === b[key]);
  const issues = [], bindings = [];
  const issue = (code, binding_index = null, parameter_index = null) =>
    issues.push({code, binding_index, parameter_index});
  const rootScope = record(input) ? scope(read(input, "scope")) : null;
  const moduleRole = record(input) && roles.includes(read(input, "module_role")) ? read(input, "module_role") : null;
  const result = () => ({scope:rootScope, module_role:moduleRole, bindings, issues});
  if (!rootScope) issue("INVALID_SCOPE");
  if (!moduleRole) issue("INVALID_MODULE_ROLE");
  if (!rootScope || !moduleRole) return result();

  const supplied = read(input, "bindings");
  if (!Array.isArray(supplied)) {
    issue("BINDINGS_NOT_DECLARED");
    return result();
  }

  // This is a declared source reference, not a check of actual rule/Helper existence.
  const candidates = [], sourceCounts = new Map();
  for (let i = 0; i < supplied.length; i++) {
    const binding = read(supplied, i);
    if (!record(binding)) { issue("INVALID_BINDING", i); continue; }
    if (!sameScope(rootScope, scope(read(binding, "scope")))) {
      issue("BINDING_SCOPE_MISMATCH", i); continue;
    }
    const kind = read(binding, "binding_kind"), label = read(binding, "label");
    if (!["rule", "helper"].includes(kind)) {
      issue("INVALID_BINDING_DESCRIPTOR", i); continue;
    }
    const idField = kind === "rule" ? "rule_id" : "helper_id";
    const revField = kind === "rule" ? "rule_revision" : "helper_revision";
    const otherFields = kind === "rule" ? ["helper_id","helper_revision"] : ["rule_id","rule_revision"];
    const id = read(binding, idField);
    if (!identifier(id)) { issue("INVALID_BINDING_REFERENCE", i); continue; }
    // Count stated identities in the exact scope even if another field is malformed.
    // Do not display a valid-looking first copy of an ambiguous declared binding.
    const key = JSON.stringify([kind, id]);
    sourceCounts.set(key, (sourceCounts.get(key) || 0) + 1);
    if (!identifier(label)) { issue("INVALID_BINDING_DESCRIPTOR", i); continue; }
    if (otherFields.some(key => owned(binding, key))) {
      issue("INVALID_BINDING_REFERENCE", i); continue;
    }
    const suppliedRevision = read(binding, revField);
    if ((kind === "rule" || owned(binding, revField)) && !revision(suppliedRevision)) {
      issue("INVALID_BINDING_REVISION", i); continue;
    }
    const ref = {binding_kind:kind, [idField]:id, label};
    if (kind === "rule" || owned(binding, revField)) ref[revField] = suppliedRevision;
    // Rule identity is unique across rule revisions within this exact scope.
    // Rule and Helper identities are separate declared kinds, never inferred.
    candidates.push({index:i, binding, ref, key});
  }

  function projectFields(raw, bindingIndex) {
    if (!Array.isArray(raw)) {
      issue("PARAMETERS_NOT_DECLARED", bindingIndex);
      return [];
    }
    const fields = [], idCounts = new Map(), duplicatesReported = new Set();
    for (let i = 0; i < raw.length; i++) {
      const row = read(raw, i), id = record(row) ? read(row, "parameter_id") : null;
      if (identifier(id)) idCounts.set(id, (idCounts.get(id) || 0) + 1);
    }
    const pushStatus = (base, status, reason) => fields.push({...base, status, reason});
    for (let i = 0; i < raw.length; i++) {
      const row = read(raw, i), id = record(row) ? read(row, "parameter_id") : null;
      if (!identifier(id)) { issue("INVALID_PARAMETER_ID", bindingIndex, i); continue; }
      if (idCounts.get(id) > 1) {
        if (!duplicatesReported.has(id)) {
          duplicatesReported.add(id);
          pushStatus({parameter_id:id, label:null, kind:null, required:null, unit:null},
            "ungültig", "DUPLICATE_PARAMETER_ID");
        }
        continue;
      }
      const label = read(row, "label"), kind = read(row, "kind"), required = read(row, "required");
      const base = {parameter_id:id, label:identifier(label) ? label : null,
        kind:kinds.includes(kind) ? kind : null, required:typeof required === "boolean" ? required : null,
        unit:null};
      if (!base.label || !base.kind || base.required === null) {
        pushStatus(base, "ungültig", "INVALID_PARAMETER_DESCRIPTOR"); continue;
      }
      const unit = read(row, "unit");
      const isNumeric = kind === "duration" || kind === "illuminance";
      const unitValid = kind === "duration" ? ["s","min","h"].includes(unit) :
        kind === "illuminance" ? unit === "lx" : (!owned(row, "unit") || unit === null);
      if (!unitValid) { pushStatus(base, "ungültig", "INVALID_UNIT"); continue; }
      if (isNumeric) base.unit = unit;
      const value = read(row, "value");
      // A declared field without a value is separate from an invalid value.
      // An absent roster never creates fields. Optionality is caller-declared.
      if (!owned(row, "value") || value === null) {
        pushStatus(base, required ? "fehlt" : "optional",
          required ? "REQUIRED_VALUE_MISSING" : "OPTIONAL_VALUE_NOT_SET");
        continue;
      }
      const valueValid = isNumeric ? typeof value === "number" && Number.isFinite(value) && value >= 0 :
        kind === "reference" ? identifier(value) : typeof value === "boolean";
      if (!valueValid) { pushStatus(base, "ungültig", "INVALID_VALUE"); continue; }
      fields.push({...base, status:"konfiguriert", reason:"CONFIGURED_VALUE", value});
    }
    return fields;
  }

  for (const candidate of candidates) {
    if (sourceCounts.get(candidate.key) !== 1) {
      issue("DUPLICATE_BINDING_REFERENCE", candidate.index); continue;
    }
    bindings.push({...candidate.ref,
      parameters:projectFields(read(candidate.binding, "parameters"), candidate.index)});
  }
  return result();
}
