const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const layout = require('../pilotsuite/web/native-habitus-layout.js');

// Exercise the real branch renderer with an inert template and minimal DOM double.
const source = fs.readFileSync(`${__dirname}/../pilotsuite/web/workspace.js`, 'utf8');
const start = source.indexOf(' function renderHabitusBranch(');
const end = source.indexOf('\n const setup=', start);
const plannerStart = source.indexOf(' function placeNativeModules(');
const plannerEnd = source.indexOf('\n let graphReturn=', plannerStart);
assert.ok(start >= 0 && end > start && plannerStart >= 0 && plannerEnd > plannerStart);
class Node {
  constructor(tag, text = '') { this.tag = tag; this.text = text; this.dataset = {}; this.children = []; this.classList = {add() {}}; }
  append(...children) { this.children.push(...children); }
  insertBefore(child) { this.children.splice(1, 0, child); }
  querySelector() { return null; }
  querySelectorAll(selector) { return selector === '[data-ps-favorite]' ? this.children : []; }
  set textContent(value) { this.text = value; }
  setAttribute() {}
}
function render({product = true, native = true, sourceStatus = 'current', confirmed = true, favorite,
                 physicalStatus = 'current'} = {}) {
  let clones = 0;
  const row = {anchor_id: 'binary_sensor.fixture', area_name: 'Fixture', name: 'Fixture', status: 'open',
    native_anchor_valid: confirmed, area_labels: [{status: confirmed ? 'confirmed' : 'ambiguous'}],
    favorite: {room: 'Fremder Profilwert'}, sonos_favorite: favorite,
    physical_inventory: {status: physicalStatus, entities: [], devices: []}};
  const template = {content: {firstElementChild: {cloneNode(deep) {
    assert.equal(deep, true); clones++;
    const panel = new Node('favorite');
    for (const key of ['room_choice', 'saved_room', 'central_choice', 'saved_central', 'effective']) {
      const field = new Node('span', 'Unbekannt');field.dataset.psFavorite = key;panel.append(field);
    }
    return panel;
  }}}};
  const E = (tag, text) => new Node(tag, text);
  const branch = vm.runInNewContext(source.slice(plannerStart, plannerEnd) + source.slice(start, end)
    + '\nrenderHabitusBranch(row, [], native, inventory, new Map())', {
    E, row, native, inventory: {source_status: sourceStatus, native_objects_status: 'current'},
    productEvidence: product, window: {PilotSuiteNativeHabitusLayout: layout}, graphLabelStates: {},
    $: id => id === 'ps-zone-sonos-favorite' ? template : null,
    renderZoneOverview: () => null, renderPhysicalInventory: () => E('inventory'), habitusLink: () => E('a'),
  });
  const texts = node => [node.text, ...node.children.flatMap(texts)];
  return {clones, panels: branch.children.filter(node => node.dataset.psNativeModule === 'media')
    .map(node => [node.dataset.psNativeModule, ...texts(node).filter(Boolean)])};
}

test('current stock detail mounts the read-only block even when the binding is unknown', () => {
  for (const confirmed of [true, false]) {
    assert.deepEqual(render({confirmed}), {clones: 1, panels: [['media', ...Array(5).fill('Unbekannt')]]});
  }
});

test('snapshot, unavailable source and non-product branch do not mount stock favorite', () => {
  for (const options of [{sourceStatus: 'lab_snapshot'}, {sourceStatus: 'unavailable'}, {native: false}, {product: false}]) {
    assert.deepEqual(render(options), {clones: 0, panels: []});
  }
});

test('real zone branch displays distinct native values as text, not markup or a profile value', () => {
  const favorite = {room_choice: '<img src=x>', saved_room: 'Raum gespeichert', central_choice: 'Zentral',
    saved_central: 'Zentral gespeichert', effective: 'Unbekannt · Favoritenzweig nicht belegt.'};
  const {panels} = render({favorite});
  assert.equal(panels.length, 1);
  for (const value of Object.values(favorite)) assert.ok(panels[0].includes(value), value);
  assert.ok(!panels[0].includes('Fremder Profilwert'));
  assert.equal(render({favorite, confirmed: false}).panels[0].includes('<img src=x>'), false);
  assert.equal(render({favorite, physicalStatus: 'limit_exceeded'}).panels[0].includes('<img src=x>'), false);
  assert.equal(render({favorite, sourceStatus: 'lab_snapshot'}).panels.length, 0);
});

test('stale room favorite and unproven branch never promote the visible central standard', () => {
  const {panels} = render({favorite: {room_choice: 'Veralteter Favorit', central_choice: 'Zentral',
    effective: 'Unbekannt · Favoritenzweig nicht belegt.'}});
  assert.deepEqual(panels, [['media', 'Veralteter Favorit', 'Unbekannt', 'Zentral', 'Unbekannt',
    'Unbekannt · Favoritenzweig nicht belegt.']]);
});
