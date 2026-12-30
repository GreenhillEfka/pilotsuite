/**
 * Mount a fully composed module view into the caller's existing DOM pane.
 * This boundary does not own application state, routing, subscriptions,
 * provider access, or any device/automation action.
 */
import { projectNativeZoneSnapshot } from './native-zone-snapshot.mjs';
import { composeProjectedZoneModuleView } from './zone-module-composition.mjs';

const companionKeys = Object.freeze(['ruleInputs', 'parameterInputs', 'learningProjections']);
function exactOwnRecord(value, required, optional = []) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    required.every(key => Object.hasOwn(value, key)) &&
    Reflect.ownKeys(value).every(key => required.includes(key) || optional.includes(key));
}

/**
 * @param {Element|ShadowRoot} existingPane The actual caller-selected DOM pane
 * @param {object} input {definition, snapshot, ruleInputs?, parameterInputs?, learningProjections?}
 * @param {{stockSnapshotText:function}} options Existing passive value formatter
 * @returns {object} The actual composition result, its element now mounted
 *
 * Host projection and composition run once, synchronously, before any pane
 * replacement. A producer/composer exception is propagated unchanged, with the
 * previous pane untouched. The only mount operation is normal DOM
 * replaceChildren on the supplied pane; no rollback is promised for a faulty
 * caller-provided replacement method. There is no implicit refresh or cache.
 */
export function mountZoneModulePane(existingPane, input, options) {
  const document = existingPane?.ownerDocument;
  if (!document || typeof document.createElement !== 'function' ||
      typeof existingPane.replaceChildren !== 'function') {
    throw new TypeError('An existing DOM pane with its document and replaceChildren is required.');
  }
  // Validate the actual wrapper declaration before copying optional companions.
  // Never silently drop a misspelled field and replace a previously richer pane.
  if (!exactOwnRecord(input, ['definition', 'snapshot'], companionKeys) ||
      !exactOwnRecord(options, ['stockSnapshotText']) ||
      typeof options.stockSnapshotText !== 'function') {
    throw new TypeError('Exact supplied host input and existing value formatter options are required.');
  }
  const companions = {};
  for (const key of companionKeys) {
    if (Object.hasOwn(input, key)) companions[key] = input[key];
  }

  // The host adapter already produces the actual canonical W02 projection.
  // Never reconstruct its raw input, reproject, or infer any association.
  const projection = projectNativeZoneSnapshot(input.definition, input.snapshot);
  const composition = composeProjectedZoneModuleView(document, projection, companions, {
    stockSnapshotText: options.stockSnapshotText
  });
  const element = composition?.element;
  // Keep the current view intact until both actual producers/consumer and the
  // detached-element contract have succeeded. Replace only this pane once.
  replaceDetachedPaneElement(existingPane, document, element);
  return composition;
}

/** Shared same-document, detached-element check for the existing pane mounts.
 * This is a presentation consistency primitive, not a selection or data owner.
 */
export function requireDetachedPaneElement(existingPane, document, element) {
  if (!element || element === existingPane || element.nodeType !== 1 ||
      element.ownerDocument !== document || element.parentNode !== null) {
    throw new TypeError('Composition must return one detached element from the pane document.');
  }
}

/** One normal DOM replacement, shared by both existing caller-owned mounts. */
export function replaceDetachedPaneElement(existingPane, document, element) {
  requireDetachedPaneElement(existingPane, document, element);
  existingPane.replaceChildren(element);
}
