const assert=require('node:assert/strict');
const test=require('node:test');

const fields={device_class:'illuminance',unit_of_measurement:'lx'};
const start='2026-01-01T08:00:00.000000Z';
const tag=(label_id,name)=>({label_id,name});
function snapshot(){
  const visible={disabled_by:null,hidden_by:null};
  return {
    labels:[tag('habitus_zone','Zone'),tag('a','Flur'),tag('b','Küche')],
    entities:[
      ...['a','b'].map(x=>({...visible,id:x.repeat(32),entity_id:'binary_sensor.'+x,labels:['habitus_zone',x]})),
      {...visible,id:'c'.repeat(32),entity_id:'sensor.lux',device_id:'dev1',labels:['a','b'],
       brain_labels:[tag('a','Flur'),tag('low','Wert')]},
      {...visible,id:'d'.repeat(32),entity_id:'sensor.other',labels:[],brain_labels:[tag('a','Flur')]}
    ],
    devices:[{id:'dev1',name:'Sensor',brain_labels:[tag('b','Küche'),tag('high','Wert')]}],
    areas:[],states:[
      ...['a','b'].map(x=>({entity_id:'binary_sensor.'+x,state:'on',attributes:{device_class:'occupancy'}})),
      {entity_id:'sensor.lux',state:'0',last_updated:start,attributes:fields},
      {entity_id:'sensor.other',state:'12',last_updated:start,attributes:fields}
    ]
  };
}
const local=z=>z.input.deviceContent.entity_metadata[0];
const api=import('../pilotsuite/web/ha-zone-data.mjs');

test('direct labels are scoped to each admitted Brain row, independent of inherited zone tags',async()=>{
  const {prepareHaZones,brainMemberInfo}=await api;
  const raw=snapshot(),{zones:[a,b]}=prepareHaZones(raw,'s1');
  const entity=[{id:'a',name:'Flur'},{id:'low',name:'Wert'}],device=[{id:'b',name:'Küche'},{id:'high',name:'Wert'}];
  assert.deepEqual(brainMemberInfo(a,local(a)).brainLabels,{entity,device,directZone:true});
  assert.deepEqual(brainMemberInfo(b,local(b)).brainLabels,{entity,device,directZone:false});
  assert.equal(brainMemberInfo(a,local(b)).brainLabels.entity,null);
  const other=prepareHaZones(raw,'s2').zones[0];
  assert.equal(brainMemberInfo(a,local(other)).brainTime,null);
  local(other).device_id='different';
  assert.equal(brainMemberInfo(other,local(other)).brainLabels.device,null);
  assert.equal(brainMemberInfo(other,local(other)).brainTime,null);
  assert.equal(a.input.deviceContent.entity_metadata.length,1);
  for(const entry of [...raw.entities,...raw.devices])delete entry.brain_labels;
  const baseline=prepareHaZones(raw,'s1').zones;
  assert.deepEqual([a.input,b.input],baseline.map(z=>z.input));
  assert.deepEqual(brainMemberInfo(baseline[0],local(baseline[0])).brainLabels,{entity:null,device:null,directZone:null});
});

test('via device is a local display hint, never inferred from labels or a foreign or ambiguous device',async()=>{
  const {prepareHaZones,brainMemberInfo}=await api;
  const raw=snapshot(),child=raw.devices[0];
  const hub={id:'hub',name:'Original',name_by_user:'Funkzentrale'};
  raw.devices.push(hub);
  raw.entities[3].labels=['a'];
  raw.entities[3].device_id='hub';
  const via=()=>prepareHaZones(raw,'s1').zones.map(zone=>brainMemberInfo(zone,local(zone)).brainLabels.viaName);
  assert.deepEqual(via(),[undefined,undefined]);
  child.via_device_id='hub';
  assert.deepEqual(via(),['Funkzentrale',undefined]);
  for(const ref of ['dev1','hub','unknown']){
    hub.via_device_id=ref;
    assert.deepEqual(via(),[undefined,undefined]);
  }
  delete hub.via_device_id;
  for(const name of ['  Funk','funk\nzentrale','sensor','SENSOR']){
    hub.name_by_user=name;
    assert.deepEqual(via(),[undefined,undefined]);
  }
  delete hub.name_by_user;
  assert.deepEqual(via(),['Original',undefined]);
  hub.hidden_by='user';
  assert.deepEqual(via(),[undefined,undefined]);
});

test('only explicit valid lists establish that a direct tag is absent',async()=>{
  const {prepareHaZones,brainMemberInfo}=await api;
  const raw=snapshot(),entry=raw.entities[2],info=()=>{
    const [zone]=prepareHaZones(raw,'s1').zones;
    return brainMemberInfo(zone,local(zone)).brainLabels;
  };
  entry.brain_labels=[];
  assert.equal(info().directZone,false);
  assert.deepEqual(info().entity,[]);
  for(const value of [undefined,null,{},[null],[tag('a','A'),tag('a','B')],[tag('a/b','Flur')],
      [tag('a','Flur\nA')],[tag('a','x'.repeat(161))],[{...tag('a','Flur'),extra:true}],
      Array.from({length:65},(_,i)=>tag('id'+i,'A'))]){
    entry.brain_labels=value;
    const labels=info();
    assert.equal(labels.entity,null);
    assert.equal(labels.directZone,null);
    assert.equal(labels.device[0].id,'b');
  }
  entry.brain_labels=[tag('a','Flur')];
  raw.devices[0].disabled_by='user';
  assert.equal(info().device,null);
  entry.device_id='absent';
  assert.equal(info().device,null);
  assert.equal(info().directZone,true);
});

test('Brain status and ISO time come from the same observation even when the numeric reading stays zero',async()=>{
  const {prepareHaZones,brainMemberInfo,acceptReadings}=await api;
  const {reportText}=await import('../pilotsuite/web/ha-presentation.mjs');
  const raw=snapshot(),s=raw.states[2],reported='2026-01-01T09:00:01.000001+01:00';
  s.last_reported=reported;
  const {zones}=prepareHaZones(raw,'s1'),id=local(zones[0]).member_id;
  const reading=()=>zones.map(z=>[reportText(z.liveReports.get(id).link.stock_member),brainMemberInfo(z,local(z)).brainTime]);
  assert.deepEqual(reading(),[['0 lx',reported],['0 lx',reported]]);
  const next='2026-01-01T08:00:02.000003Z';
  const sample={entity_id:s.entity_id,member_id:id,device_id:'dev1',state:'0',last_updated:next,attributes:fields};
  assert.equal(acceptReadings(zones,[sample]).size,1);
  assert.equal(acceptReadings(zones,[{...sample,state:'9',last_updated:start}]).size,0);
  const later='2026-01-01T08:00:03Z';
  assert.equal(acceptReadings(zones,[{...sample,state:'10',last_updated:later,device_id:'dev2'}]).size,0);
  assert.deepEqual(reading(),[['0 lx',next],['0 lx',next]]);
  assert.equal(acceptReadings(zones,[{...sample,state:'unavailable',last_updated:later}]).size,1);
  for(const [value,time] of reading()){
    assert.doesNotMatch(value,/lx/);
    assert.equal(time,later);
  }
  for(const invalid of ['2026-02-30T08:00:00Z','2026-01-02T08:00:00','yesterday']){
    s.last_reported=invalid;
    const z=prepareHaZones(raw,'s2').zones[0];
    assert.equal(brainMemberInfo(z,local(z)).brainTime,null);
  }
});

const literal={automation:'automation.first',revision:'1'.repeat(64),label_id:'a',service:'light.turn_on'};
function ruleSnapshot(){
  const raw=snapshot();
  raw.programs={};
  for(const [id,key,zones] of [['first','e',['a','b']],['second','f',['b']]]){
    const entity_id='automation.'+id;
    raw.entities.push({id:key.repeat(32),entity_id,labels:zones,disabled_by:null,hidden_by:null});
    raw.states.push({entity_id,state:'off',attributes:{friendly_name:'Licht'}}); // same title and revision
    raw.programs[entity_id]={revision:literal.revision,partial:true,edges:[],
      steps:[{kind:'action',label:'light.turn_on',references:[]}]};
  }
  return raw;
}

test('label actions stay with the exact local program and tag without adding any rule references or proposals',async()=>{
  const {prepareHaZones}=await api;
  const raw=ruleSnapshot(),read=()=>prepareHaZones(raw,'s1').zones;
  const baseline=read();
  assert.deepEqual(baseline.map(z=>z.brainLabelTargets),[[],[]]);
  const second={...literal,automation:'automation.second'},both={...literal,label_id:'b'};
  const other={...second,label_id:'b'},off={...literal,service:'light.turn_off'};
  raw.brain_label_targets=[{...literal},{...literal},off,second,both,other,{...other},{...literal,label_id:'elsewhere'}];
  const zones=read();
  assert.deepEqual(zones.map(z=>z.brainLabelTargets),[[literal,off],[both,other]]);
  raw.brain_label_targets[0].service='light.toggle';
  assert.deepEqual(zones[0].brainLabelTargets[0],literal);
  const relevant=({input,hints,helperHints,programs})=>({input,hints,helperHints,programs});
  assert.deepEqual(zones.map(relevant),baseline.map(relevant));
});

test('missing graph need not hide an explicit label action, stale, invalid or unadmitted programs do',async()=>{
  const {prepareHaZones}=await api;
  const raw=ruleSnapshot(),read=()=>prepareHaZones(raw,'s1').zones.map(z=>z.brainLabelTargets);
  const current=raw.programs[literal.automation],entry=raw.entities.find(e=>e.entity_id===literal.automation);
  raw.brain_label_targets=[literal];
  delete current.steps;
  assert.deepEqual(read(),[[literal],[]]);
  entry.hidden_by='user';
  assert.deepEqual(read(),[[],[]]);
  entry.hidden_by=null;
  for(const revision of [null,undefined,literal.revision.slice(1),'2'.repeat(64),'z'.repeat(64),[literal.revision]]){
    current.revision=revision;
    assert.deepEqual(read(),[[],[]]);
  }
  delete raw.programs[literal.automation];
  assert.deepEqual(read(),[[],[]]);
});

test('malformed label action records remain neutral, including dynamic and oversized service names',async()=>{
  const {prepareHaZones}=await api;
  const raw=ruleSnapshot(),read=()=>prepareHaZones(raw,'s1').zones.map(z=>z.brainLabelTargets);
  for(const list of [null,{},[null,{},[],{...literal,label_id:['a']},{...literal,automation:'sensor.lux'},
      {...literal,revision:[literal.revision]},{...literal,service:'light.{{ action }}'},
      {...literal,service:'light.turn_on\n'},{...literal,service:'light.'+'x'.repeat(193)},
      {...literal,service:['light.turn_on']},{...literal,extra:'ignored'}],Array(257).fill(literal)]){
    raw.brain_label_targets=list;
    assert.deepEqual(read(),[[],[]]);
  }
});
