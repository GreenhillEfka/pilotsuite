import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Register the actual same unit cases with the ordinary ES-module exports.
 * This keeps the test data independent of app/runtime loaders.
 */
export function registerZoneRoleReferenceTests({projectZoneRoleReferences: project, ZoneRoleInputError}) {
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

  const moduleFor = (view, id) => view.modules.find(value => value.module_id === id);
  const role = (view, moduleId, roleName) => moduleFor(view, moduleId).roles[roleName];
  const observation = (view, id) => view.members.find(value => value.id === id);
  const reference = (view, id) => view.references.find(value => value.reference_id === id);
  const sourceRow = (input, id) => input.members.find(value => value.id === id);
  const assignRow = (input, roleName) => input.assignments.find(value => value.role === roleName);
  const expectError = input => assert.throws(() => project(input), ZoneRoleInputError);

  test('two modules share the explicitly declared main presence reference and one member report', () => {
    const view = project(baseline());
    assert.equal(view.zone_id, HOME);
    assert.equal(view.revision, REV);
    assert.equal(view.snapshot_id, SNAP);
    assert.equal(view.presence.status, 'known');
    assert.equal(view.presence.report_member_id, P);
    assert.equal(view.presence.reference_id, 'main-presence');
    assert.strictEqual(role(view, 'lighting', 'presence'), view.presence);
    assert.strictEqual(role(view, 'overview', 'presence'), view.presence);
    assert.deepEqual(reference(view, 'main-presence'), {
      reference_id:'main-presence', member_ids:[M], report_member_id:P,
    });
    assert.equal(observation(view, P).state, 'off');
    assert.equal(observation(view, M).state, 'on');
    assert.equal(view.members.filter(item => item.id === P).length, 1);
    assert.equal(view.references.filter(item => item.reference_id === 'reading-light').length, 1);
    assert.equal(role(view, 'lighting', 'light').report_member_id, L);
    assert.equal(role(view, 'overview', 'light').report_member_id, L);
    assert.equal(view.members.filter(item => item.id === L).length, 1);
    assert.equal(observation(view, L).brightnessPct, 25);
  });

  test('optional lux is absent where undeclared; explicit zero lux is a known reported value', () => {
    const view = project(baseline());
    const present = role(view, 'lighting', 'lux');
    const missing = role(view, 'overview', 'lux');
    assert.deepEqual(missing, {role:'lux',status:'absent',reason:'NO_DECLARATION',
      reference_ids:[],reference_id:null,report_member_id:null});
    assert.equal(present.status, 'known');
    assert.equal(present.reference_id, 'selected-lux');
    assert.equal(present.report_member_id, X);
    assert.deepEqual(observation(view, X), {
      id:X,snapshot_id:SNAP,state:'0.00',numeric:0,unit:'lx',brightnessPct:null,
      source_id:'source-fixture',reported_at:'2030-01-01T10:00:00Z',
    });
    assert.equal(observation(view, AUX).numeric, 42);
    assert.equal(view.references.some(ref => ref.report_member_id === AUX), false);
  });

  test('the original presence declaration is absent without turning motion into presence', () => {
    const input = baseline();
    input.assignments = input.assignments.filter(row => row.role !== 'presence');
    const view = project(input);
    assert.equal(view.presence.status, 'absent');
    assert.equal(view.presence.reason, 'NO_DECLARATION');
    assert.equal(view.presence.report_member_id, null);
    assert.equal(observation(view, M).state, 'on');
    assert.strictEqual(role(view, 'lighting', 'presence'), view.presence);
  });

  test('multiple explicit candidate references are ambiguous without choosing an available one', () => {
    const input = baseline();
    input.assignments.push(assignment(null, 'presence', 'another-presence', [M], M));
    input.assignments.push(assignment('lighting', 'lux', 'alternative-lux', [AUX], AUX));
    const view = project(input);
    assert.deepEqual(view.presence, {role:'presence',status:'ambiguous',
      reason:'MULTIPLE_REFERENCES',reference_ids:['another-presence','main-presence'],
      reference_id:null,report_member_id:null});
    assert.deepEqual(role(view, 'lighting', 'lux'), {role:'lux',status:'ambiguous',
      reason:'MULTIPLE_REFERENCES',reference_ids:['alternative-lux','selected-lux'],
      reference_id:null,report_member_id:null});
    assert.equal(view.references.length, 5);
  });

  test('no designated group report stays unavailable even if a single source is on', () => {
    const input = baseline();
    assignRow(input, 'presence').report_member_id = null;
    const view = project(input);
    assert.equal(view.presence.status, 'unavailable');
    assert.equal(view.presence.reason, 'REPORT_NOT_DECLARED');
    assert.equal(view.presence.reference_id, 'main-presence');
    assert.equal(view.presence.report_member_id, null);
    assert.equal(observation(view, M).state, 'on');
  });

  test('missing designated observation is unavailable without an invented row or spare reference', () => {
    const input = baseline();
    input.members = input.members.filter(row => row.id !== P && row.id !== X);
    const view = project(input);
    assert.equal(view.presence.reason, 'REPORT_NOT_SUPPLIED');
    assert.equal(view.presence.report_member_id, P);
    assert.equal(role(view, 'lighting', 'lux').reason, 'REPORT_NOT_SUPPLIED');
    assert.equal(role(view, 'lighting', 'lux').report_member_id, X);
    assert.equal(observation(view, P), undefined);
    assert.equal(observation(view, X), undefined);
    assert.equal(view.memberships.some(row => row.id === X), true);
    assert.equal(observation(view, AUX).state, '42');
  });

  test('unknown, unavailable, null, empty and other presence/light states are not on or off', () => {
    for (const state of ['unknown','unavailable',null,'','on?','restored','ON']) {
      const input = baseline();
      Object.assign(sourceRow(input, P), {state, brightnessPct:10});
      Object.assign(sourceRow(input, L), {state, brightnessPct:20});
      const view = project(input);
      assert.equal(view.presence.reason, 'REPORT_UNAVAILABLE');
      assert.equal(role(view, 'lighting', 'light').reason, 'REPORT_UNAVAILABLE');
      assert.equal(observation(view, P).state, state);
      assert.equal(observation(view, L).brightnessPct, null);
    }
  });

  test('lux requires the explicitly reported numeric value and lux unit; no default or parse-only value', () => {
    const valid = [
      {state:'0', numeric:0, unit:'lx'}, {state:'12.50', numeric:12.5, unit:'lx'},
      {state:'1e2', numeric:100, unit:'lx'},
    ];
    for (const fields of valid) {
      const input = baseline();
      Object.assign(sourceRow(input,X), fields);
      const view = project(input);
      assert.equal(role(view,'lighting','lux').status, 'known');
      assert.equal(observation(view,X).numeric, fields.numeric);
    }
    const invalid = [
      {state:'unknown',numeric:0,unit:'lx'}, {state:'unavailable',numeric:0,unit:'lx'},
      {state:'12',numeric:null,unit:'lx'}, {state:'12',numeric:'12',unit:'lx'},
      {state:'12',numeric:13,unit:'lx'}, {state:'12',numeric:12,unit:'%'},
      {state:'12',numeric:12,unit:null}, {state:'on',numeric:12,unit:'lx'},
      {state:'-1',numeric:-1,unit:'lx'}, {state:'12',numeric:Infinity,unit:'lx'},
      {state:'',numeric:0,unit:'lx'}, {state:'0x10',numeric:16,unit:'lx'},
      {state:' 0',numeric:0,unit:'lx'}, {state:'NaN',numeric:NaN,unit:'lx'},
    ];
    for (const fields of invalid) {
      const input = baseline();
      Object.assign(sourceRow(input,X), fields);
      const view = project(input);
      assert.equal(role(view,'lighting','lux').status, 'unavailable',
        JSON.stringify(fields));
      assert.equal(role(view,'lighting','lux').reason, 'REPORT_UNAVAILABLE');
      if (fields.state === 'unknown' || fields.state === 'unavailable' ||
          fields.state === '12' && fields.numeric !== 12 || fields.state === 'on') {
        assert.equal(observation(view,X).numeric, null);
      }
    }
  });

  test('nonzero decimal underflow is not an observed zero lux value', () => {
    for (const [state, numeric] of [
      ['1e-400', 0], ['-1e-400', -0], ['1e-324', 0], ['-1e-324', 0],
      ['0.00000000001e-400', 0], ['-0.1e-9999', -0],
    ]) {
      const input = baseline();
      Object.assign(sourceRow(input, X), {state, numeric, unit:'lx'});
      const view = project(input);
      assert.equal(role(view, 'lighting', 'lux').status, 'unavailable', state);
      assert.equal(role(view, 'lighting', 'lux').reason, 'REPORT_UNAVAILABLE', state);
      assert.equal(observation(view, X).state, state);
      assert.equal(observation(view, X).numeric, null, state);
    }
    for (const [state, numeric] of [
      ['0', 0], ['0e-400', 0], ['-0.00', -0], ['+0.0e+9999', 0],
      ['0.000e-9999', 0], ['-0.0E-9999', 0],
      ['1.25', 1.25], ['5e-324', 5e-324], ['3e-300', 3e-300],
    ]) {
      const input = baseline();
      Object.assign(sourceRow(input, X), {state, numeric, unit:'lx'});
      const view = project(input);
      assert.equal(role(view,'lighting','lux').status, 'known', state);
      assert.ok(Object.is(observation(view, X).numeric, numeric), state);
    }
  });

  test('zero and remembered brightness do not decide reported light state', () => {
    for (const [state, brightnessPct] of [['on',0],['off',48],['on',0.5],['on',100]]) {
      const input = baseline();
      Object.assign(sourceRow(input,L), {state,brightnessPct});
      const view = project(input);
      assert.equal(role(view,'lighting','light').status,'known');
      assert.equal(observation(view,L).state,state);
      assert.equal(observation(view,L).brightnessPct,brightnessPct);
    }
    for (const brightnessPct of [-1,101,NaN,'25',Infinity]) {
      const input = baseline();
      sourceRow(input,L).brightnessPct = brightnessPct;
      const view = project(input);
      assert.equal(role(view,'lighting','light').status,'known');
      assert.equal(observation(view,L).brightnessPct,null);
    }
  });

  test('explicit direct/effective basis remains literal; empty basis does not erase membership', () => {
    const view = project(baseline());
    const member = id => view.memberships.find(row => row.id === id);
    assert.deepEqual(member(X).basis,['direct','effective']);
    assert.deepEqual(member(M).basis,['effective']);
    assert.deepEqual(member(P).basis,['direct']);
    assert.deepEqual(member(L).basis,[]);
    assert.equal(role(view,'lighting','light').status,'known');
  });

  test('shared entity identities can legitimately occur in different zone scopes', () => {
    const first = baseline();
    const second = baseline();
    second.zone_id = 'zone-sitting-room';
    second.revision = 'definition-8';
    for (const row of second.modules.concat(second.assignments)) {
      row.zone_id = second.zone_id;
      row.revision = second.revision;
    }
    const a = project(first);
    const b = project(second);
    assert.notEqual(a.zone_id,b.zone_id);
    assert.equal(b.revision,'definition-8');
    assert.equal(a.snapshot_id,b.snapshot_id);
    assert.deepEqual(observation(a,P),observation(b,P));
    assert.deepEqual(observation(a,L),observation(b,L));
    assert.notStrictEqual(a.presence,b.presence);
    assert.equal(b.memberships.filter(row => row.id === L).length,1);
  });

  test('mixed zone, revision, revision type or observation snapshots reject the whole projection', () => {
    const invalid = [
      input => {input.modules[0].zone_id='other-zone';},
      input => {input.modules[0].revision='7';},
      input => {input.assignments[0].revision=8;},
      input => {input.assignments[0].revision='7';},
      input => {input.assignments[0].zone_id='other-zone';},
      input => {input.members[0].snapshot_id='different-snapshot';},
      input => {input.revision=true;},
      input => {input.revision=Number.MAX_SAFE_INTEGER+1;},
    ];
    for (const alter of invalid) {
      const input = baseline();
      alter(input);
      expectError(input);
    }
  });

  test('duplicates across canonical membership, module, observation and reference declarations reject', () => {
    const invalid = [
      input => input.memberships.push({...input.memberships[0]}),
      input => input.memberships[0].basis.push('direct'),
      input => input.modules.push({...input.modules[0]}),
      input => input.members.push({...sourceRow(input,P),state:'on'}),
      input => input.assignments.push({...input.assignments[0]}),
      input => assignRow(input,'presence').member_ids.push(M),
    ];
    for (const alter of invalid) {
      const input = baseline();
      alter(input);
      expectError(input);
    }
  });

  test('contradictory shared reference identity or undeclared membership rejects without widening', () => {
    const invalid = [
      input => {input.assignments[2].member_ids=[X];},
      input => {input.assignments[2].report_member_id=P;},
      input => {assignRow(input,'presence').report_member_id='binary_sensor.unlisted';},
      input => {assignRow(input,'presence').member_ids=['binary_sensor.unlisted'];},
      input => input.members.push({id:'sensor.unlisted',state:'1',numeric:1,
        unit:'lx',snapshot_id:SNAP}),
      input => {input.assignments[0].module_id='lighting';},
      input => {input.assignments[1].module_id='unknown-module';},
      input => {input.assignments[1].role='unassigned-role';},
      input => {input.memberships[0].basis=['not-defined'];},
    ];
    for (const alter of invalid) {
      const input = baseline();
      alter(input);
      expectError(input);
    }
  });

  test('invalid input records and nontext IDs reject rather than coercing names or values', () => {
    const invalid = [
      input => {input.zone_id='';},
      input => {input.zone_id=' zone-a';},
      input => {input.members[0].id=42;},
      input => {input.members[0].state=0;},
      input => {delete input.assignments[0].report_member_id;},
      input => {input.modules[0].module_id=null;},
      input => {input.modules[0].module_id=' ';},
      input => {input.members[0].source_id=0;},
      input => {delete input.memberships[1];},
      input => {input.extra='unexpected';},
      input => {input.assignments[0].revision=null;},
    ];
    for (const alter of invalid) {
      const input = baseline();
      alter(input);
      expectError(input);
    }
    assert.throws(() => project(null),ZoneRoleInputError);
  });

  test('deterministic order and exact immutable projection without mutating input', () => {
    const input = baseline();
    const prior = JSON.stringify(input);
    const original = project(input);
    assert.equal(JSON.stringify(input),prior);
    const reordered = baseline();
    reordered.members.reverse();
    reordered.memberships.reverse();
    reordered.modules.reverse();
    reordered.assignments.reverse();
    for (const row of reordered.memberships) row.basis.reverse();
    for (const row of reordered.assignments) row.member_ids.reverse();
    assert.deepEqual(project(reordered),original);
    assert.deepEqual(original.modules.map(row=>row.module_id),['lighting','overview']);
    assert.deepEqual(original.members.map(row=>row.id),[M,P,L,AUX,X]);
    assert.deepEqual(Object.keys(original.modules[0].roles),['presence','light','lux']);
    assert.ok(Object.isFrozen(original));
    assert.ok(Object.isFrozen(original.members));
    assert.ok(Object.isFrozen(original.members[0]));
    assert.ok(Object.isFrozen(original.memberships[0].basis));
    assert.ok(Object.isFrozen(original.references[0].member_ids));
    assert.ok(Object.isFrozen(original.modules[0].roles));
    assert.ok(Object.isFrozen(original.presence.reference_ids));
    sourceRow(input,L).state='off';
    assert.equal(observation(original,L).state,'on');
    assert.throws(() => {observation(original,L).state='off';},TypeError);
  });

  test('empty declared membership and module roles do not invent a reference, report, or module', () => {
    const empty = {zone_id:'zone-empty',revision:0,snapshot_id:'empty-snapshot',
      memberships:[],members:[],modules:[],assignments:[]};
    const view = project(empty);
    assert.deepEqual(view.members,[]);
    assert.deepEqual(view.references,[]);
    assert.deepEqual(view.modules,[]);
    assert.equal(view.presence.status,'absent');
    empty.modules.push({zone_id:empty.zone_id,revision:0,module_id:'existing-empty-module'});
    const present = project(empty);
    assert.equal(present.modules.length,1);
    for (const name of ['presence','light','lux']) {
      assert.equal(present.modules[0].roles[name].status,'absent');
    }
  });
}
