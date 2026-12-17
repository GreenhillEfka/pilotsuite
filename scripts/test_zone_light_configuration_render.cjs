const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Logic only: exercise the shipped renderer via a small DOM double, not a browser.
class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.textContent = ''; }
  append(...nodes) { this.children.push(...nodes); }

  get text() { return [this.textContent, ...this.children.map(n => n.text)].join('\n'); }
  get tags() { return [this.tag, ...this.children.flatMap(n => n.tags)]; }
}
const window = {};
const document = {createElement: tag => new Node(tag), createDocumentFragment: () => new Node('fragment')};
vm.runInNewContext(fs.readFileSync(`${__dirname}/../pilotsuite/pilotsuite/web/light-dependencies.js`, 'utf8'), {window, document});
const {render} = window.PilotSuiteLightDependencies;
const entry = {automation: 'automation.example', branch: '/triggers/0/below', source: 'native_automation_branch', unit: 'lx'};
const panel = (state, entries = [], rules = []) => render({light_configuration: {state, entries, rules}});

test('a confirmed native value without range explains why a draft is locked', () => {
  const node = panel('branches_found', [{...entry, state:'current', value:'0.00', helper:'input_number.example'}]);
  assert.match(node.text, /Vorschau gesperrt: Nativer Wertebereich nicht belegt/);
  assert.match(node.text, /0\.00 lx[\s\S]*automation\.example · \/triggers\/0\/below · input_number\.example/);
  assert.ok(!node.tags.includes('input'));
});

test('fixed, dynamic and ambiguous Lux sources are not presented as editable', () => {
  for (const [state, reason] of [
    ['fixed', 'Festwert in der Regel; kein bearbeitbarer Helfer'],
    ['unproven', 'Dynamische oder nicht eindeutig belegte Quelle'],
    ['ambiguous_helper', 'Native Helper-Identität ist mehrdeutig'],
  ]) {
    const node = panel('branches_found', [{...entry, state, value:'70', helper:state==='fixed'?undefined:'input_number.example'}]);
    assert.ok(node.text.includes(`Vorschau gesperrt: ${reason}`));
    assert.ok(!node.tags.some(tag => ['button','input','form'].includes(tag)));
    if (state !== 'fixed') assert.doesNotMatch(node.text, /70 lx/);
  }
});

test('current zero names native source and native helper path without an action', () => {
  const node = panel('branches_found', [{...entry, state: 'current', value: '0.00', helper: 'input_number.example'}]);
  assert.equal(node?.children[0]?.textContent, 'Konfiguration · Helligkeit und Präsenz');
  assert.match(node.text, /Lux-Grenzwert: 0\.00 lx · HA-Helper/);
  assert.match(node.text, /Home Assistant → Entitätendetails \(Mehr Informationen\): input_number\.example/);
  assert.match(node.text, /Keine Bearbeitung in PilotSuite/);
  assert.ok(!node.tags.some(tag => ['a', 'button', 'input', 'form'].includes(tag)));
});

test('rule literal and missing assignment have different configuration guidance', () => {
  const fixed = panel('branches_found', [{...entry, state: 'fixed', unit: '%', value: '35'}]);
  assert.match(fixed?.text ?? '', /Sollhelligkeit: 35 % · Festwert in der Regel/);
  assert.match(fixed.text, /Home Assistant → Automationen: automation\.example/);
  assert.doesNotMatch(fixed.text, /Entitätendetails/);
  const missing = panel('unproven');
  assert.match(missing?.text ?? '', /Kein eindeutig belegter Helligkeits-Parameter/);
  assert.match(missing.text, /Kein Konfigurationsweg für diese Zuordnung belegt/);
  assert.doesNotMatch(missing.text, /Home Assistant →/);
});

test('unavailable and changed bindings never display a supplied stale value or suggest a route', () => {
  const unavailable = panel('branches_found', [{...entry, state: 'unavailable', value: '99', helper: 'input_number.example'}]);
  assert.match(unavailable?.text ?? '', /HA-Quelle nicht verfügbar/);
  assert.doesNotMatch(unavailable.text, /99|Home Assistant →/);
  const changed = panel('unproven', [], [{...entry, state: 'revision_changed'}]);
  assert.match(changed?.text ?? '', /Regelstand geändert/);
  assert.doesNotMatch(changed.text, /Home Assistant →/);
});

test('zone configuration describes the native follow-on without presenting a timer or model value as its setting', () => {
  const node = render({
    light_configuration: {state: 'unproven', entries: [], rules: []},
    existing: {timer: {remaining_seconds: 987}},
    presence: {grace_seconds: 654},
  });
  assert.match(node.text, /Präsenz und Nachlauf/);
  assert.match(node.text, /Nachlaufwert: Nicht verfügbar/);
  assert.match(node.text, /keine eindeutig zugeordnete HA-Automation mit belegtem Parameter/);
  assert.match(node.text, /Restzeit eines laufenden Timers ist kein konfigurierter Nachlaufwert/);
  assert.doesNotMatch(node.text, /987|654|Home Assistant →/);
  assert.ok(!node.tags.some(tag => ['a', 'button', 'input', 'form'].includes(tag)));
});
