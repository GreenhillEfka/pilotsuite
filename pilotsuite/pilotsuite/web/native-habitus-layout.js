/* Presentation order only. The caller retains zone identity, data, DOM and authorization. */
(function(root) {
  'use strict';
  const orders = Object.freeze({
    overview: Object.freeze(['hero','atlas','notices','house-controls','energy','events','quality']),
    zone: Object.freeze(['hero','settings','subareas','exception','quick','media','activity','light',
      'presence','climate','special','measurements']),
    settings: Object.freeze(['hero','guide','light','presence','media','schedules','devices',
      'announcements','scenes','shutdown','safety','apple','measurements','rules','manuals']),
  });
  const foldedOverview = new Set(['house-controls','energy','events','quality']);
  const allowedKinds = new Set(['content','link','unavailable']);

  function plan(surface, declarations) {
    if (!Object.hasOwn(orders,surface) || !Array.isArray(declarations)) return [];
    const roles = new Map(), duplicates = new Set();
    for (const slot of declarations) {
      if (!slot || typeof slot.role !== 'string' || !orders[surface].includes(slot.role)) continue;
      if (roles.has(slot.role)) duplicates.add(slot.role);
      // Record all claims, including malformed ones, so ambiguity cannot choose an owner.
      roles.set(slot.role, slot.kind);
    }
    return orders[surface].filter(role => !duplicates.has(role) && allowedKinds.has(roles.get(role)))
      .map(id => ({id,kind:roles.get(id),collapsed:surface === 'overview' && foldedOverview.has(id)}));
  }
  const api = Object.freeze({plan});
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PilotSuiteNativeHabitusLayout = api;
})(globalThis);
