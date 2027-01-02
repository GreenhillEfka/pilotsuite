'use strict';
// Exact owner-supplied native area grouping; no browser network or HA writes.
const test=require('node:test');
const assert=require('node:assert/strict');
const key=n=>'registry:'+n.toString(16).padStart(32,'0');
const web='../pilotsuite/web/';
const mk=(kind='temperature',unit='°C',origin='group')=>{
  const labels=['habitus_zone','room','other'].map(label_id=>({label_id,name:label_id}));
  const entities=[],states=[],area='area_one',other='area_other';
  const add=(n,eid,cls,u,state='20',a=area,tags=['room'],derivation=null)=>{
    entities.push({entity_id:eid,id:key(n).slice(9),labels:tags,area_id:a,hidden_by:null,disabled_by:null,
      ...(derivation?{value_origin:derivation}:{})});
    states.push({entity_id:eid,state,last_updated:'2027-01-02T12:00:00Z',attributes:{device_class:cls,
      friendly_name:eid,...(u?{unit_of_measurement:u}:{})}});
  };
  add(1,'binary_sensor.anchor','occupancy',null,'on',area,['habitus_zone','room']);
  add(2,'sensor.mean',kind,unit,'20',area,['room'],origin);
  add(3,'sensor.part_a',kind,unit,'19');add(4,'sensor.part_b',kind,unit,'21');
  add(5,'sensor.foreign',kind,unit,'22',other);
  const c={zone_id:'ha-zone-'+key(1).slice(9),label_id:'room',area_id:area,role:kind,entity_id:'sensor.mean',
    member_id:key(2),revision:'a'.repeat(64),unit,kind:'aggregate',sources_complete:true,source_ids:['sensor.part_a','sensor.part_b']};
  const field=kind==='temperature'?'temperature_entity_id':'humidity_entity_id';
  return {raw:{labels,entities,areas:[{area_id:area,[field]:'sensor.mean'}, {area_id:other}],devices:[],states,
    programs:{},zone_climate_history:[c]},c,field,entity:eid=>entities.find(r=>r.entity_id===eid),state:eid=>states.find(r=>r.entity_id===eid)};
};
test('Owner candidate needs the exact configured area group and same-area leaf source identities',async()=>{
  const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
  for(const [role,unit,origin] of [['temperature','°C','group'],['temperature','°F','min_max'],['humidity','%','group']]){
    const f=mk(role,unit,origin);
    f.state('sensor.part_b').state='unavailable'; // Native unit still explicit.
    const {zones:[zone]}=prepareHaZones(f.raw,'snapshot');
    const fact=zone.climateHistory.get(role);
    assert.ok(fact,role+' '+unit+' '+origin);
    assert.equal(fact.row,zone.input.deviceContent.entity_metadata.find(r=>r.entity_id==='sensor.mean'));
    assert.deepEqual(fact.sources.map(r=>r.member_id),[key(3),key(4)]);
    assert.equal(fact.unit,unit);assert.ok(Object.isFrozen(fact)&&Object.isFrozen(fact.source_ids));
  }
  for(const mutate of [
    f=>f.c.zone_id='foreign',f=>f.c.area_id='area_other',f=>f.c.label_id='other',f=>f.c.member_id=key(3),
    f=>f.c.revision='bad',f=>f.c.kind='sensor',f=>f.c.sources_complete=false,
    f=>f.c.source_ids=['sensor.part_a','sensor.part_a'],f=>f.c.source_ids=['sensor.part_b','sensor.part_a'],
    f=>f.c.source_ids=['sensor.mean','sensor.part_a'],f=>f.c.source_ids=['sensor.foreign','sensor.part_a'],
    f=>f.entity('sensor.part_b').area_id='area_other',f=>f.entity('sensor.part_b').value_origin='min_max',
    f=>f.entity('sensor.part_b').value_origin='template',f=>f.entity('sensor.mean').value_origin='statistics',
    f=>f.raw.areas[0][f.field]=null,f=>f.raw.areas[0][f.field]='sensor.part_a',
    f=>f.state('sensor.part_b').attributes.unit_of_measurement='°F',
    f=>delete f.state('sensor.part_b').attributes.unit_of_measurement,
    f=>f.state('sensor.part_b').attributes.restored=true,f=>f.state('sensor.mean').attributes.assumed_state=true,
    f=>f.state('sensor.mean').attributes.device_class='humidity',
    f=>f.raw.zone_climate_history.push({...f.c})
  ]){
    const f=mk();mutate(f);
    const {zones:[zone]}=prepareHaZones(f.raw,'snapshot');
    assert.equal(zone.climateHistory.size,0,mutate.toString());
  }
});
function docFixture(){
  const doc={activeElement:null,createElement:t=>new Elem(t),createElementNS:(_,t)=>new Elem(t)};
  class Elem extends EventTarget{
    constructor(tag){super();this.tag=tag;this.ownerDocument=doc;this.children=[];this.attrs={};this.style={};this.dataset={};}
    get isConnected(){return this===root||!!this.parentElement?.isConnected;}
    get textContent(){return this.text??this.children.map(n=>n.textContent).join(' ');}
    set textContent(v){this.text=String(v);this.replaceChildren();}
    setAttribute(k,v){this.attrs[k]=String(v);}getAttribute(k){return this.attrs[k]??null;}
    removeAttribute(k){delete this.attrs[k];}
    append(...items){for(const i of items){i.parentElement=this;this.children.push(i);}}
    replaceChildren(...items){for(const i of this.children)i.parentElement=null;this.children=[];this.append(...items);}
    focus(){doc.activeElement=this;}
    querySelector(tag){return descendants(this).find(n=>n.tag===tag);}
  }
  const root=doc.createElement('main');return {doc,root};
}
const descendants=n=>[n,...n.children.flatMap(descendants)];
const sample=(seconds,value,unit='°C')=>({timestamp_us:seconds*1000000,status:value===null?'unavailable':'recorded',value,unit:value===null?null:unit});
const response=(c,unit=c.unit)=>({status:'history_comparison',basis:'today_sources',unit,
  window:{start_us:0,end_us:7200000000},aggregate:{entity_id:c.entity_id,member_id:c.member_id,revision:c.revision},
  native:{entity_id:c.entity_id,name:'HA original',samples:[sample(30,18,unit)]},
  sources:c.source_ids.map((entity_id,i)=>({entity_id,name:entity_id,samples:i===0?
    [sample(25,19,unit),sample(350,0,unit),sample(400,null,unit),sample(610,24,unit)]:
    [sample(30,23,unit),sample(410,20,unit),sample(760,25,unit)]}))});
const zoneContext=c=>Object.fromEntries(['zone_id','label_id','area_id','role'].map(k=>[k,c[k]]));
test('Deliberate zonal history uses exact zone scope, unit, no auto read and same Recorder renderer',async t=>{
  const {mountHistoryComparison,}=await import(web+'ha-member.mjs');
  const {doc,root}=docFixture(),{c}=mk();
  const calls=[];
  t.mock.method(globalThis,'fetch',async(path,options)=>{calls.push([path,JSON.parse(options.body)]);return {ok:true,json:async()=>response(c)};});
  let current=true;
  const box=mountHistoryComparison(root,c,'layout-a',()=>current,zoneContext(c));
  assert.equal(box.dataset.zoneComparison,'temperature');assert.equal(box.dataset.houseComparison,undefined);
  assert.deepEqual(calls,[]);
  const button=box.children[0];await button.onclick();
  assert.equal(doc.activeElement,button);
  assert.deepEqual(calls,[['./history',{ref:'layout-a',zone_comparison:{...zoneContext(c),entity_id:c.entity_id,member_id:c.member_id,revision:c.revision}}]]);
  const fig=descendants(box).find(n=>n.dataset.sourceComparison==='');
  assert.ok(fig);assert.match(fig.textContent,/Vergleich der heute konfigurierten Quellen/);
  assert.match(fig.textContent,/HA-Aggregat · Originalaufzeichnung/);
  assert.match(fig.textContent,/21 °C/);
  assert.equal(descendants(fig).filter(n=>n.getAttribute('data-comparison-band')!==null).length,1,'no band over gap or >2 minutes');
  assert.match(fig.textContent,/keine früher belegte Gruppenmitgliedschaft/);
  current=false;await button.onclick();assert.equal(calls.length,1);
});
test('Zonal history rejects unit drift, stale response, changed candidate, blur and removal; house path unchanged',async t=>{
  const {mountHistoryComparison}=await import(web+'ha-member.mjs');
  const {doc,root}=docFixture(),{c}=mk(),calls=[];
  let resolve;
  t.mock.method(globalThis,'fetch',(path,opt)=>{calls.push(JSON.parse(opt.body));return new Promise(r=>resolve=r);});
  let current=true;
  const bad=mountHistoryComparison(root,c,'layout-a',()=>current,{...zoneContext(c),role:'humidity'});
  assert.equal(bad,null);
  const mount=()=>mountHistoryComparison(root,c,'layout-a',()=>current,zoneContext(c));
  const figure=box=>descendants(box).find(n=>n.dataset.sourceComparison==='');
  const finish=(r)=>resolve({ok:true,json:async()=>r});
  for(const drift of ['unit','scope','revision','blur','remove']){
    const box=mount(),button=box.children[0],click=button.onclick();
    if(drift==='scope')current=false;
    if(drift==='revision')c.revision='b'.repeat(64);
    if(drift==='blur'){button.dispatchEvent(new Event('blur'));doc.activeElement=root;}
    if(drift==='remove')root.replaceChildren();
    finish(response(c,drift==='unit'?'°F':c.unit));await click;
    assert.equal(figure(box),undefined,drift);current=true;c.revision='a'.repeat(64);
  }
  const h={entity_id:'sensor.house',member_id:key(8),revision:'d'.repeat(64),kind:'aggregate',sources_complete:true,
    unit:'lx',source_ids:['sensor.part_a','sensor.part_b']};
  const house=mountHistoryComparison(root,h,'layout-h',()=>true),click=house.children[0].onclick();
  finish(response(h,'lx'));await click;
  assert.equal(house.dataset.houseComparison,'');assert.equal(house.dataset.zoneComparison,undefined);
  assert.deepEqual(calls.at(-1),{ref:'layout-h',comparison:{entity_id:h.entity_id,member_id:h.member_id,revision:h.revision}});
  assert.match(figure(house).textContent,/Vergleich der heute gewählten Quellen/);
});
