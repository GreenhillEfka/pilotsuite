// Local, unsaved draft of already declared module parameters.
// Both value projections use the existing passive parameter contract.
import {projectModuleParameters} from "./module_parameter_display.mjs";

const scopeKeys = ["zone_id", "revision", "snapshot_id", "module_id"];
const own = (row, key) => Object.hasOwn(row, key);
const record = row => row !== null && typeof row === "object" &&
  !Array.isArray(row) && [Object.prototype, null].includes(Object.getPrototypeOf(row));
const read = (row, key) => {
  const d = Object.getOwnPropertyDescriptor(row, key);
  return d?.enumerable && own(d, "value") ? d.value : undefined;
};
const exact = (row, keys) => record(row) &&
  Reflect.ownKeys(row).length === keys.length && keys.every(key => {
    const d = Object.getOwnPropertyDescriptor(row, key);
    return d?.enumerable && own(d, "value");
  });
const sameScope = (expected, supplied) => exact(supplied, scopeKeys) &&
  scopeKeys.every(key => expected[key] === supplied[key]);
const id = value => typeof value === "string" && value.length > 0 && value.trim() === value;
const fail = (code, index = null) => {
  throw new TypeError(index === null ? code : code + ":" + index);
};

// Only the explicitly selected own field is changed on a fresh shallow copy.
// Retain data and descriptors of all other declared fields for the same projector.
function replaceField(row, key, value, remove = false) {
  const descriptors = Object.getOwnPropertyDescriptors(row);
  delete descriptors[key];
  const next = Object.create(Object.getPrototypeOf(row), descriptors);
  if (!remove) Object.defineProperty(next, key, {
    value, enumerable:true, writable:true, configurable:true
  });
  return next;
}

const complete = field => field.status === "konfiguriert" || field.status === "optional";
function sameProjectedValue(a, b) {
  return a.status === b.status && a.reason === b.reason &&
    own(a, "value") === own(b, "value") &&
    (!own(a, "value") || Object.is(a.value, b.value));
}
function freezeNew(value) {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) freezeNew(child);
    Object.freeze(value);
  }
  return value;
}

/**
 * current: one actual projectModuleParameters input declaration;
 * changes: the complete local edit list, not a series of applied writes.
 * Removing an edit restores that field's baseline. Empty changes discard all.
 */
export function projectModuleParameterDraft(input) {
  if (!exact(input, ["current", "changes"])) fail("INVALID_DRAFT_INPUT");
  const current = input.current, edits = input.changes;
  if (!Array.isArray(edits)) fail("CHANGES_NOT_DECLARED");

  const before = projectModuleParameters(current);
  // A structurally unusable declaration cannot serve as a draft baseline.
  // Missing values and invalid values are still actual projected fields.
  if (!before.scope || !before.module_role || before.issues.length) fail("BASELINE_DECLARATION_INVALID");
  const rawBindings = read(current, "bindings");
  const candidates = Array.from({length:rawBindings.length}, (_, i) => read(rawBindings, i));
  if (before.bindings.length !== candidates.length) fail("BASELINE_DECLARATION_INVALID");

  const seen = new Set(), targets = [];
  for (let index = 0; index < edits.length; index++) {
    const edit = read(edits, index);
    if (!record(edit)) fail("INVALID_EDIT", index);
    const kind = read(edit, "binding_kind"), operation = read(edit, "operation");
    if (!["rule","helper"].includes(kind) || !["set","unset"].includes(operation)) {
      fail("INVALID_EDIT_DESCRIPTOR", index);
    }
    const idField = kind === "rule" ? "rule_id" : "helper_id";
    const revField = kind === "rule" ? "rule_revision" : "helper_revision";
    const keys = ["scope","module_role","binding_kind",idField,"parameter_id","operation"];
    if (kind === "rule" || own(edit, revField)) keys.push(revField);
    if (operation === "set") keys.push("value");
    if (!exact(edit, keys) || !id(edit[idField]) || !id(edit.parameter_id) ||
        (operation === "set" && edit.value === null)) fail("INVALID_EDIT_DESCRIPTOR", index);
    if (!sameScope(before.scope, edit.scope) || edit.module_role !== before.module_role) {
      fail("EDIT_SCOPE_MISMATCH", index);
    }

    const bindingIndex = before.bindings.findIndex(binding =>
      binding.binding_kind === kind && binding[idField] === edit[idField]);
    if (bindingIndex < 0) fail("EDIT_BINDING_NOT_DECLARED", index);
    const binding = before.bindings[bindingIndex];
    if (own(binding, revField) !== own(edit, revField) ||
        (own(binding, revField) && binding[revField] !== edit[revField])) {
      fail("EDIT_BINDING_REVISION_MISMATCH", index);
    }
    const field = binding.parameters.find(row => row.parameter_id === edit.parameter_id);
    if (!field) fail("EDIT_PARAMETER_NOT_DECLARED", index);
    // Duplicate IDs, invalid descriptors and invalid units cannot be repaired
    // by a value edit. Delegate all of those classifications to the projector.
    if (field.status === "ungültig" && field.reason !== "INVALID_VALUE") {
      fail("EDIT_PARAMETER_NOT_EDITABLE", index);
    }
    const key = JSON.stringify([bindingIndex, edit.parameter_id]);
    if (seen.has(key)) fail("DUPLICATE_EDIT", index);
    seen.add(key);

    const raw = candidates[bindingIndex], params = read(raw, "parameters");
    const rows = Array.from({length:params.length}, (_, i) => read(params, i));
    const parameterIndex = rows.findIndex(row =>
      record(row) && read(row, "parameter_id") === edit.parameter_id);
    if (parameterIndex < 0) fail("BASELINE_DECLARATION_INVALID");
    rows[parameterIndex] = replaceField(rows[parameterIndex], "value",
      operation === "set" ? edit.value : undefined, operation === "unset");
    candidates[bindingIndex] = replaceField(raw, "parameters", rows);
    targets.push({bindingIndex, field, operation});
  }

  // The actual projector validates precisely the same fields, types and units.
  // No projected result is copied back into the baseline or treated as live.
  const after = projectModuleParameters(replaceField(current, "bindings", candidates));
  if (!sameScope(before.scope, after.scope) || before.module_role !== after.module_role ||
      after.issues.length || before.bindings.length !== after.bindings.length) {
    fail("CANDIDATE_DECLARATION_INVALID");
  }
  const changes = targets.map(({bindingIndex, field, operation}) => {
    const binding = after.bindings[bindingIndex];
    const next = binding.parameters.find(row => row.parameter_id === field.parameter_id);
    if (!next) fail("CANDIDATE_DECLARATION_INVALID");
    const {parameters, ...bindingRef} = binding;
    return {
      binding: bindingRef, parameter_id:field.parameter_id, operation,
      before:field, after:next,
      // Invalid values are not comparable as projected values. Do not silently
      // display two invalid entries as proven equal or as a valid edit.
      changed:next.status === "ungültig" ? null : !sameProjectedValue(field, next)
    };
  });
  const candidateComplete = after.bindings.every(binding => binding.parameters.every(complete));
  return freezeNew({
    schema:"pilotsuite.module-parameter-draft/1",
    scope:before.scope, module_role:before.module_role, before, after, changes,
    candidate_complete:candidateComplete,
    status:!candidateComplete ? "incomplete" : changes.some(change => change.changed) ? "review" : "unchanged",
    statement_limit:"UNSAVED_LOCAL_DRAFT_ONLY"
  });
}
