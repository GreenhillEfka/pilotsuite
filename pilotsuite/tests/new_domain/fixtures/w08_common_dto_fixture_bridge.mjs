  const HOME = 'zone-reading-room';
  const SNAP = 'snapshot-17';
  const REV = 7;
  const P = 'binary_sensor.presence_group';
  const M = 'binary_sensor.motion';
  const L = 'light.reading';
  const X = 'sensor.reading_lux';
  const AUX = 'sensor.other_lux';
  const scope = (module_id, extra = {}) => ({zone_id: HOME, revision: REV, module_id, ...extra});
  const assignment = (module_id, role, reference_id, member_ids, report_member_id) =>
    scope(module_id, {role, reference_id, member_ids, report_member_id});

  function baseline() {
    return {
      zone_id: HOME, revision: REV, snapshot_id: SNAP,
      memberships: [
        {id: X, basis: ['effective', 'direct']}, {id: P, basis: ['direct']},
        {id: L, basis: []}, {id: M, basis: ['effective']}, {id: AUX, basis: ['direct']},
      ],
      members: [
        {id: X, snapshot_id: SNAP, state: '0.00', numeric: 0, unit: 'lx',
          source_id: 'source-fixture', reported_at: '2030-01-01T10:00:00Z'},
        {id: P, snapshot_id: SNAP, state: 'off'},
        {id: M, snapshot_id: SNAP, state: 'on'},
        {id: L, snapshot_id: SNAP, state: 'on', brightnessPct: 25},
        {id: AUX, snapshot_id: SNAP, state: '42', numeric: 42, unit: 'lx'},
      ],
      modules: [scope('overview'), scope('lighting')],
      assignments: [
        // The group report is explicitly designated and not one of its
        // motion source members. The group's reported off is not inferred.
        assignment(null, 'presence', 'main-presence', [M], P),
        assignment('lighting', 'light', 'reading-light', [L], L),
        assignment('overview', 'light', 'reading-light', [L], L),
        assignment('lighting', 'lux', 'selected-lux', [X], X),
      ],
    };
  }
console.log(JSON.stringify(projectZoneRoleReferences(baseline())));
