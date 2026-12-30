const test=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('../pilotsuite/web/ha-profile.mjs');

async function fixture(){
  const {prepareHaZones}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const labels=['habitus_zone','a','b','c'].map(label_id=>({label_id,name:label_id.toUpperCase()}));
  const entities=[],states=[],entries={};
  function add(entity_id,tags=[],device_id=null,area_id=null){
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,labels:tags,area_id,device_id,hidden_by:null,disabled_by:null});
    states.push({entity_id,state:'unknown',attributes:tags.includes('habitus_zone')?{device_class:'occupancy'}:{}});
    entries[entity_id]={name:'Gleich',member:'registry:'+id,device_id,area_id};
  }
  for(const z of ['a','b','c'])add('binary_sensor.'+z,['habitus_zone',z],null,'anchor');
  add('light.shared',['a','b'],'dev');
  add('sensor.extra',[],'dev','entry');
  add('sensor.b',['b'],'dev','entry');
  add('sensor.area',[],null,'entry');
  add('sensor.name',[],null,'anchor');
  const {zones}=prepareHaZones({labels,entities,states,devices:[{id:'dev'}],areas:[{area_id:'anchor'}]},'s1');
  // Additional area evidence must be explicitly supplied. C has no regular member.
  zones[0].discovery_areas=['entry'];
  zones[2].discovery_areas=['entry'];
  return {entries,zones};
}

test('Ungemarkierte Entität erhält jede belegte Zone einmal, auch bei zwei Gründen. Mitgliedschaften bleiben unverändert',async()=>{
  const {memberIndex,assignmentHints,catalogMatch}=await load(),{entries,zones}=await fixture();
  const index=memberIndex(zones),copy=structuredClone(entries),out=assignmentHints(entries,index);
  const [a,b,c]=zones.map(z=>z.scope.zone_id);
  assert.deepEqual(out.get('sensor.extra').map(h=>h.zone).sort(),[a,b,c].sort());
  assert.deepEqual(out.get('sensor.extra').find(h=>h.zone===a),{zone:a,title:'A',peer:'light.shared',area:'entry'});
  assert.deepEqual(out.get('sensor.area').map(h=>h.zone).sort(),[a,c].sort());
  assert.deepEqual(out.get('sensor.b').map(h=>h.zone).sort(),[a,c].sort());
  assert(!out.has('light.shared'));
  assert(!out.has('sensor.name'),'gleicher Name und Ankerbereich reichen nicht');
  assert.deepEqual(catalogMatch('light.shared',entries['light.shared'],index),['shared','A · B']);
  assert.deepEqual(catalogMatch('sensor.extra',entries['sensor.extra'],index)[0],'outside');
  assert.deepEqual(entries,copy);
  assert.equal(index.size,2);
});

test('Unsichere, doppelte, ersetzte oder fremde IDs begründen keinen Vorschlag',async()=>{
  const {memberIndex,assignmentHints}=await load();
  for(const change of [
    e=>e['sensor.extra'].member=null,
    e=>e['sensor.extra'].member=e['sensor.b'].member,
    e=>e['sensor.name'].member=e['sensor.extra'].member,
    e=>e['sensor.extra'].member=['registry:'+'a'.repeat(32)],
    e=>e['sensor.extra'].member='registry:bad'
  ]){
    const {entries,zones}=await fixture();change(entries);
    assert(!assignmentHints(entries,memberIndex(zones)).has('sensor.extra'));
  }
  const {entries,zones}=await fixture();
  delete entries['sensor.extra'].area_id;
  entries['sensor.b'].device_id='other';
  entries['light.shared'].member='registry:'+'f'.repeat(32);
  assert(!assignmentHints(entries,memberIndex(zones)).has('sensor.extra'));
  assert(!assignmentHints(entries,memberIndex(zones)).has('light.shared'));
  assert.equal(assignmentHints(entries,null).size,0);
});

test('Keine Namenssuche als Beleg, keine Anker, kein alter Bereich bei fehlender Freigabe',async()=>{
  const {memberIndex,assignmentHints}=await load(),{entries,zones}=await fixture();
  for(const z of zones)delete z.discovery_areas;
  entries['binary_sensor.a'].device_id='dev';
  entries['sensor.name'].device_id=' dev ';
  const out=assignmentHints(entries,memberIndex(zones));
  assert(!out.has('sensor.area'));
  assert(!out.has('sensor.name'));
  assert(!out.has('binary_sensor.a'));
  for(const row of Object.values(entries)){delete row.device_id;delete row.area_id;}
  assert.equal(assignmentHints(entries,memberIndex(zones)).size,0);
});

test('Vorschläge im vorhandenen Suchfilter bleiben passiv und verschwinden nach Indexwechsel',async()=>{
  const {memberIndex,discovery}=await load(),{entries,zones}=await fixture();
  const doc={createElement:tag=>({tag,ownerDocument:doc,children:[],isConnected:true,
    append(node){this.children.push(node);},replaceChildren(){this.children=[];},setAttribute(){}})};
  const panel=doc.createElement('details');
  const all=node=>[node,...node.children.flatMap(all)],get=tag=>all(panel).find(n=>n.tag===tag);
  let index=memberIndex(zones);
  discovery(panel,entries,()=>index,()=>assert.fail('kein Auswählen'),()=>true);
  const select=get('select'),search=get('input'),list=get('ul');
  assert(select.children.some(n=>n.value==='suggestions'));
  panel.open=true;select.value='suggestions';search.value='SENSOR.EXTRA';select.onchange();
  assert.equal(list.children.length,1);
  const text=all(list).map(n=>n.textContent).join(' ');
  assert.match(text,/sensor\.extra/);assert.match(text,/light\.shared/);assert.match(text,/entry/);
  assert(!get('button'),'keine neue Aktion im Vorschlagsfilter');
  search.value='sensor.name';search.oninput();assert.equal(list.children.length,0);
  search.value='';search.oninput();assert.equal(list.children.length,3);
  index=memberIndex(zones);search.oninput();
  assert.equal(list.children.length,0);
  select.value='outside';select.onchange();
  assert(get('button'),'bestehende Katalogsuche erhalten');
});

test('Gewechseltes Gerät, überholte Mitgliedszeile und gemischte Snapshots liefern keinen scheinbar passenden Bereich',async()=>{
  const {memberIndex,assignmentHints}=await load(),{entries,zones}=await fixture();
  const b=entries['sensor.b'];
  b.device_id='moved';
  assert(!assignmentHints(entries,memberIndex(zones)).has('sensor.b'));
  b.device_id='dev';
  zones[1].input.deviceContent.entity_metadata.find(m=>m.entity_id==='sensor.b').snapshot_id='previous';
  assert(!assignmentHints(entries,memberIndex(zones)).has('sensor.b'));
  zones[2].scope.snapshot_id='s2';
  assert.equal(assignmentHints(entries,memberIndex(zones)).size,0);
});
