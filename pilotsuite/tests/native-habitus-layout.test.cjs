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

const {devicePlan} = require('../pilotsuite/web/native-habitus-layout.js');
test('one zone: mixed devices are ordered by action, names never establish identity', () => {
  const ids=['sensor.lx','switch.x','light.x','sensor.a','sensor.b','sensor.alone','sensor.free'];
  const links=ids.map((entity,i)=>{
    const id='aaabbdd'[i].repeat(32);
    return {entity,device:id,id,name:'Tisch'};
  });
  links[6]=null;
  const plan=devicePlan(ids,links);
  assert.deepEqual(plan.devices,[
    {id:links[0].id,name:'Tisch',entities:['light.x','switch.x','sensor.lx']},
    {id:links[3].id,name:'Tisch',entities:['sensor.a','sensor.b']}]);
  assert.deepEqual(plan.ungrouped,['sensor.alone','sensor.free']);
  assert(Object.isFrozen(plan.devices[0].entities)&&Object.isFrozen(plan.ungrouped));
  assert.equal(ids[0],'sensor.lx');
});

test('no group for incomplete, conflicting or duplicated claims', () => {
  const ids=['switch.a','sensor.a'],id='a'.repeat(32);
  const a={entity:ids[0],id,device:id,name:'A'},b={...a,entity:ids[1]};
  for(const row of [null,{...b,entity:'sensor.foreign'},{...b,id:'b'.repeat(32)},
    {...b,device:'b'.repeat(32)},{...b,name:'B'},Object.create(b)])
    assert.deepEqual(devicePlan(ids,[a,row]),{devices:[],ungrouped:ids});
  assert.equal(devicePlan(ids,[a]),null);
  assert.equal(devicePlan([ids[0],ids[0]],[a,a]),null);
  assert.equal(devicePlan(ids,[{...a,id:'x',device:'x'},{...b,id:'x',device:'x'}]).devices.length,0);
});

const {deviceEntryOrder} = require('../pilotsuite/web/native-habitus-layout.js');
test('direct zone device ordering combines physical groups and singleton entries without changing either', () => {
  const entries = [
    ['sensor.battery','sensor.temperature'], ['light.group','sensor.group'],
    ['sensor.lux'], ['light.singleton'], ['media_player.room'], ['climate.room'],
    ['camera.room'], ['switch.socket'], ['light.tie'], ['fan.room'], ['vacuum.room'],
  ].map(row=>Object.freeze(row));
  Object.freeze(entries);
  const before=JSON.stringify(entries), actual=deviceEntryOrder(entries);
  assert.deepEqual(actual,[1,3,8,4,5,7,9,10,0,2,6]);
  assert(Object.isFrozen(actual));assert.equal(JSON.stringify(entries),before);
  // Partial and device-less rosters preserve singleton identities and tie order.
  assert.deepEqual(deviceEntryOrder([['sensor.one'],['light.a'],['light.b'],['camera.c'],['climate.r']]),[1,2,4,0,3]);
  assert.deepEqual(deviceEntryOrder([]),[]);
});
test('direct zone device ordering rejects missing, duplicate and accessor members without invoking them',()=>{
  let reads=0;
  const getter=[];Object.defineProperty(getter,'0',{enumerable:true,get(){reads++;throw Error('not read');}});
  const inherited=Array(1);Object.setPrototypeOf(inherited,Object.create(Array.prototype,{0:{get(){reads++;throw Error('not read');}}}));
  const outer=Array(1);Object.defineProperty(outer,'0',{enumerable:true,get(){reads++;throw Error('not read');}});
  for(const rows of [[['light.x'],['sensor.x','light.x']],[['light.x'],[]],[['light.x'],['foreign']],
                    [getter],[inherited],outer,[Array(1)],Array(1),[[null]],Array.from({length:2049},(_,i)=>['light.x'+i])])
    assert.equal(deviceEntryOrder(rows),null);
  assert.equal(reads,0);
});

const {memberLabels} = require('../pilotsuite/web/native-habitus-layout.js');
const member = (id,name,state='off') => Object.freeze({id,name,state});

test('one current zone distinguishes different IDs, not repeated observations', () => {
  const a=member('light.east','Decke'), b=member('light.west','Decke'), c=member('light.wall','Wand');
  assert.equal(memberLabels([a,a]).get(a.id),'Decke');
  const names=memberLabels(Object.freeze([a,b,c]));
  assert.deepEqual([...names.values()],['Decke (light.east)','Decke (light.west)','Wand']);
  assert.deepEqual(memberLabels([c,b,a]),names);
});

test('normalized natural names reserve even the numbered fallback', () => {
  const rows=[member('sensor.a','Küche'),member('sensor.b','Ku\u0308che'),
    member('sensor.c','Küche  (sensor.a)'),member('sensor.d','Küche (sensor.a) #2')];
  const names=memberLabels(rows);
  assert.equal(names.get('sensor.a'),'Küche (sensor.a) #3');
  assert.equal(names.get('sensor.b'),'Ku\u0308che (sensor.b)');
  for (const r of rows.slice(2)) assert.equal(names.get(r.id),r.name);
  assert.deepEqual(memberLabels(rows.reverse()),names);
});

test('an ID used as a natural label stays distinct, unreadable rows cannot rename it', () => {
  const a=member('light.a','light.a','unknown'), b=member('light.b','light.a','unavailable');
  const bad={id:'light.c',name:'light.a (light.b)',get state(){throw Error('unreadable');}};
  const hidden=Object.defineProperty({id:'light.e',name:'light.a (light.b)'},'state',{value:'on'});
  const names=memberLabels([a,b,bad,hidden,{id:'light.d',name:'light.a (light.b)'},Object.create(a)]);
  assert.deepEqual([...names],[[a.id,a.name],[b.id,'light.a (light.b)']]);
});

test('the same Original opener can retain its entity across a roster change', () => {
  const a=member('light.a','Decke'), b=member('light.b','Decke');
  const before=memberLabels([a,b]), after=memberLabels([b]);
  const label=table=>'Home-Assistant-Original: '+table.get(b.id);
  assert.equal(label(before),'Home-Assistant-Original: Decke (light.b)');
  assert.equal(label(after),'Home-Assistant-Original: Decke');
  assert.equal(after.has(a.id),false);assert.equal(b.name,'Decke');
  assert.equal(memberLabels([a,member(a.id,'Andere'),b]).has(a.id),false);
});
