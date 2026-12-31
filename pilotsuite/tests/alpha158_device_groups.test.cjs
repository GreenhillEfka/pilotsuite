const test=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('../pilotsuite/web/ha-zone-data.mjs');
const meta=z=>z.input.deviceContent.entity_metadata;
const ids=rows=>rows.map(m=>m.entity_id).sort();

function fixture(){
  const labels=['habitus_zone','a','b','c'].map(label_id=>({label_id,name:'Raum'}));
  const devices=[{id:'dev-a',name:'Original',name_by_user:'Lampe vorn'},
    {id:'dev-b',name:'LAMPE\u00a0 vorn'},{id:'dev-c',name:'Lampe vorn (dev-a)'},{id:'dev-d'}];
  const entities=[],states=[];
  function add(entity_id,labels,device_id,state='unknown',attributes={}){
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,device_id,labels,hidden_by:null,disabled_by:null});
    states.push({entity_id,state,attributes:{friendly_name:'Licht',...attributes}});
  }
  for(const z of ['a','b','c'])add('binary_sensor.'+z,['habitus_zone',z],'dev-a','off',{device_class:'occupancy'});
  add('light.shared',['a','b'],'dev-a','on',{brightness:1});
  add('sensor.voltage',['a'],'dev-a','unavailable');
  add('switch.power',['b'],'dev-a','off');
  add('light.second',['a'],'dev-b');
  add('sensor.third',['a'],'dev-c');
  add('media_player.unnamed',['a'],'dev-d','playing',{volume_level:0});
  add('input_number.single',['a'],null,'0');
  add('sensor.no_registry',['a'],'missing');
  add('sensor.outside',[],'dev-a');
  return {labels,entities,devices,states,areas:[]};
}

test('Eine Zone je Aufruf, ein Gerät je ID, Originalzeilen und Zonenanker bleiben getrennt',async()=>{
  const {prepareHaZones,zoneDeviceGroups}=await load();
  const {zones:[a,b,c]}=prepareHaZones(fixture(),'s1');
  const before=JSON.stringify(a.input),x=zoneDeviceGroups(a),y=zoneDeviceGroups(b);
  assert.notEqual(a.title,b.title);
  assert.strictEqual(x.anchor,a.input.scopeAliasInput.presenceAnchor.alias);
  assert.equal(x.anchor.entity_id,'binary_sensor.a');
  assert.equal(x.groups.length,4);
  const first=x.groups.find(g=>g.device_id==='dev-a');
  assert.deepEqual(ids(first.members),['light.shared','sensor.voltage']);
  assert.deepEqual(ids(x.singles),['input_number.single','sensor.no_registry']);
  const all=x.groups.flatMap(g=>g.members).concat(x.singles);
  assert.equal(all.length,meta(a).length);
  assert(meta(a).every(r=>all.filter(m=>m===r).length===1));
  assert.deepEqual(ids(y.groups[0].members),['light.shared','switch.power']);
  assert.equal(y.groups.length,1);
  assert.equal(y.groups[0].device_id,first.device_id);
  const shared=rows=>rows.find(m=>m.entity_id==='light.shared');
  assert.equal(shared(first.members).member_id,shared(y.groups[0].members).member_id);
  assert.notStrictEqual(shared(first.members),shared(y.groups[0].members));
  assert.strictEqual(shared(first.members),shared(meta(a)));
  const [player]=x.groups.find(g=>g.device_id==='dev-d').members;
  assert.equal(a.cardReadings.get(player),'Wiedergabe · Lautstärke 0 %');
  const link=a.input.scopeAliasInput.preparation.registry_member_links.find(l=>l.member_id===shared(first.members).member_id);
  assert.equal(link.stock_member.brightnessPct,1);
  assert.deepEqual(zoneDeviceGroups(c),{anchor:c.input.scopeAliasInput.presenceAnchor.alias,groups:[],singles:[]});
  assert.equal(JSON.stringify(a.input),before);
});

test('Gerätenamen dienen nur zur Anzeige, einschließlich reservierter Namen und echter Schreibweisen',async()=>{
  const {prepareHaZones,zoneDeviceGroups}=await load(),data=fixture();
  const read=()=>zoneDeviceGroups(prepareHaZones(data,'s1').zones.find(z=>z.scope.tag==='a'));
  const labels=x=>Object.fromEntries(x.groups.map(g=>[g.device_id,g.label]));
  const first=labels(read());
  assert.deepEqual(first,{'dev-a':'Lampe vorn (dev-a) · 2','dev-b':'LAMPE\u00a0 vorn (dev-b)',
    'dev-c':'Lampe vorn (dev-a)','dev-d':'Licht'});
  data.devices.reverse();data.entities.reverse();
  assert.deepEqual(labels(read()),first);
  data.devices.find(d=>d.id==='dev-a').name_by_user='Neu';
  assert.equal(labels(read())['dev-a'],'Neu');
  assert.deepEqual(ids(read().groups.find(g=>g.device_id==='dev-a').members),['light.shared','sensor.voltage']);
});

test('Fehlende Registry-Zeile bleibt einzeln, doppelte Registry-Identität wird unverändert abgewiesen',async()=>{
  const {prepareHaZones,zoneDeviceGroups}=await load(),data=fixture();
  const [removed]=data.devices.splice(0,1);
  const result=zoneDeviceGroups(prepareHaZones(data,'s1').zones[0]);
  assert(!result.groups.some(g=>g.device_id===removed.id));
  assert.deepEqual(ids(result.singles),['input_number.single','light.shared','sensor.no_registry','sensor.voltage']);
  data.devices.push(removed,{...removed,name:'Zweitname'});
  assert.throws(()=>prepareHaZones(data,'s2'),/HA_IDENTITY_UNCLEAR/);
});

test('Kein Wechsel durch veraltete, fremde oder nachträglich ersetzte Geräte- und Memberbezüge',async()=>{
  const {prepareHaZones,zoneDeviceGroups}=await load(),{zones:[a,b]}=prepareHaZones(fixture(),'s1');
  assert.deepEqual(zoneDeviceGroups({...a,scope:b.scope}),{anchor:null,groups:[],singles:[]});
  const all=meta(a),member=all.find(m=>m.entity_id==='light.shared');
  const other=meta(b).find(m=>m.entity_id==='switch.power');
  all.push(other,member);
  member.device_id='dev-b';
  const moved=zoneDeviceGroups(a);
  assert(!moved.groups.some(g=>g.members.includes(member)));
  assert.equal(moved.singles.filter(m=>m===member).length,1);
  assert(!moved.groups.flatMap(g=>g.members).concat(moved.singles).includes(other));
  member.snapshot_id='s0';
  assert(!zoneDeviceGroups(a).singles.includes(member));
  a.input.scopeAliasInput.presenceAnchor.alias=b.input.scopeAliasInput.presenceAnchor.alias;
  assert.equal(zoneDeviceGroups(a).anchor,null);
});

test('Opaque device IDs stay intact, friendly device hints distinguish collisions without long IDs',async()=>{
  const {prepareHaZones,zoneDeviceGroups}=await load(),data=fixture();
  const a='a'.repeat(32),b='a'.repeat(31)+'b';
  for(const e of [...data.devices,...data.entities]){
    const k=e.entity_id?'device_id':'id';
    if(e[k]==='dev-a')e[k]=a;else if(e[k]==='dev-b')e[k]=b;
  }
  const lamp=data.states.find(s=>s.entity_id==='light.shared');
  const other=data.states.find(s=>s.entity_id==='light.second');
  lamp.attributes.friendly_name='Lampe vorn Wand';
  other.attributes.friendly_name='Decke';
  const read=()=>Object.fromEntries(zoneDeviceGroups(prepareHaZones(data,'s1').zones.find(z=>z.scope.tag==='a')).groups.map(g=>[g.device_id,g.label]));
  const names=read();
  assert.equal(names[a],'Lampe vorn (Wand)');
  assert.equal(names[b],'LAMPE\u00a0 vorn (Decke)');
  data.entities.reverse();data.devices.reverse();
  assert.deepEqual(read(),names);
  lamp.attributes.friendly_name=other.attributes.friendly_name='Lampe vorn';
  const shorter=read();
  assert.ok(!shorter[a].includes(a)&&!shorter[b].includes(b));
  assert.notEqual(shorter[a].normalize('NFKC').toLowerCase().replace(/\s+/g,' '),
    shorter[b].normalize('NFKC').toLowerCase().replace(/\s+/g,' '));
});
