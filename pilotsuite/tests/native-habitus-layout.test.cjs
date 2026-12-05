const {test} = require('node:test');
const assert = require('node:assert/strict');
const {plan} = require('../pilotsuite/web/native-habitus-layout.js');
const ids = result => result.map(item => item.id);
const declarations = (...roles) => roles.map(role => ({role, kind:'content'}));

test('native overview ordering, collapsed extra panels and one zone entry', () => {
  const result = plan('overview', declarations('events','atlas','house-controls','notices','hero','quality','energy'));
  assert.deepEqual(ids(result), ['hero','atlas','notices','house-controls','energy','events','quality']);
  assert.deepEqual(result.map(item => item.collapsed), [false,false,false,true,true,true,true]);
});

test('native zone sequence keeps exceptional and media blocks conditional', () => {
  assert.deepEqual(ids(plan('zone', declarations('measurements','presence','quick','activity','subareas','light','hero','settings'))),
    ['hero','settings','subareas','quick','activity','light','presence','measurements']);
  assert.deepEqual(ids(plan('zone', declarations('measurements','presence','media','quick','activity','subareas','light','hero','settings','exception','special','climate'))),
    ['hero','settings','subareas','exception','quick','media','activity','light','presence','climate','special','measurements']);
});

test('settings order keeps one editor owner and leaves link-only modules as links', () => {
  const result = plan('settings', [...declarations('manuals','apple','announcements','schedules','presence','light','guide','hero','rules','shutdown','scenes','safety','measurements'),
    {role:'media',kind:'unavailable'}, {role:'devices',kind:'link'}]);
  assert.deepEqual(ids(result), ['hero','guide','light','presence','media','schedules','devices','announcements','scenes','shutdown','safety','apple','measurements','rules','manuals']);
  assert.equal(result.find(item => item.id === 'devices').kind,'link');
  assert.equal(result.find(item => item.id === 'media').kind,'unavailable');
  assert.equal(plan('settings', declarations('hero','guide','light')).some(item => item.id === 'devices'),false);
  assert.equal(result.some(item => Object.hasOwn(item,'write') || Object.hasOwn(item,'entity')),false);
});

test('invalid role kind is refused, duplicate claims do not pick an editor', () => {
  assert.deepEqual(plan('zone', [{role:'light',kind:'edit'}, {role:'media',kind:'content'}, {role:'media',kind:'link'}]), []);
  assert.deepEqual(plan('foreign', declarations('hero')), []);
});
