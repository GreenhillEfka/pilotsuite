'use strict';
// Use the existing zone assembly and its real member cards with fictional HA reports.
const test=require('node:test');
const assert=require('node:assert/strict');

async function cards(entries,inspect){
  const {prepareHaZones}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const {memberTools}=await import('../pilotsuite/web/ha-member.mjs');
  const {reportText}=await import('../pilotsuite/web/ha-presentation.mjs');
  const {makeStockPresentationDocument}=await import('./new_domain/independent-selected-stock-apprequests.test.mjs');
  const {composeSelectedStockZonePane}=await import('../pilotsuite/web/stock-selected-zone-pane.mjs');
  const {default:{plan}}=await import('../pilotsuite/web/native-habitus-layout.js');
  const labels=['habitus_zone','room'].map(label_id=>({label_id}));
  const entities=[],states=[];
  for(const [entity_id,state,attributes] of [['binary_sensor.anchor','off',{device_class:'occupancy'}],...entries]){
    entities.push({entity_id,id:String(entities.length+1).padStart(32,'0'),
      disabled_by:null,hidden_by:null,labels:entities.length?['room']:['habitus_zone','room']});
    states.push({entity_id,state,attributes});
  }
  const [zone]=prepareHaZones({labels,entities,states,devices:[],areas:[]},'snap').zones;
  const doc=makeStockPresentationDocument();
  if(inspect){
    const jumps=doc.createElement('nav');
    doc.getElementById=id=>id==='ps-jumps'?jumps:null;
  }
  const out=composeSelectedStockZonePane(doc,zone.input,{plan,stockSnapshotText:reportText});
  assert.equal(out.status,'assembled');
  const walk=node=>[node,...node.children.flatMap(walk)];
  const rows=walk(out.assembly.element).filter(n=>n.className==='ps-device-inventory__member-row');
  assert.equal(rows.length,entries.length);
  for(const card of rows)card.querySelector=selector=>walk(card).find(n=>'.'+n.className===selector);
  memberTools({ownerDocument:doc,querySelectorAll:()=>rows},zone,{layout_ref:'test'},()=>true,()=>assert.fail());
  const inventory=walk(out.assembly.element).find(node=>node.className==='ps-device-inventory');
  if(inspect)inspect(inventory,walk);
  else assert.equal(walk(inventory).some(node=>node.className==='ps-inventory-fold'),false);
  return Object.fromEntries(rows.map(card=>{
    const nodes=walk(card),buttons=nodes.filter(n=>n.tagName==='button');
    const eid=nodes.find(n=>n.name==='entity_id').value;
    return [eid,{text:card.querySelector('.ps-device-inventory__report-value')?.textContent,
      name:card.querySelector('.ps-device-inventory__member-title').textContent,
      labels:buttons.map(n=>n.getAttribute('aria-label'))}];
  }));
}

test('media details retain reported zero, independent mute and literal text from each player',async()=>{
  const results=await cards([
    ['media_player.a','playing',{media_title:'<Abend>',source:'Radio',volume_level:0,is_volume_muted:false}],
    ['media_player.b','paused',{volume_level:0.37,is_volume_muted:true}],
    ['media_player.c','playing',{volume_level:0,group_members:['media_player.a']}],
    ['media_player.d','playing',{volume_level:'0',is_volume_muted:'true',media_title:{name:'fremd'}}]
  ]);
  assert.equal(results['media_player.a'].text,'Wiedergabe · Titel <Abend> · Quelle Radio · Lautstärke 0 % · Stummschaltung aus');
  assert.equal(results['media_player.b'].text,'Pausiert · Lautstärke 37 % · Stummgeschaltet');
  assert.equal(results['media_player.c'].text,'Wiedergabe · Lautstärke 0 %');
  assert.equal(results['media_player.d'].text,'Wiedergabe');
});

test('climate mode is distinct from activity, with exact separately reported values and units',async()=>{
  const results=await cards([
    ['climate.a','heat',{current_temperature:19.5,temperature:21,temperature_unit:'°C',hvac_action:'idle'}],
    ['climate.b','heat_cool',{current_temperature:0,target_temp_low:60,target_temp_high:71,temperature_unit:'°F'}],
    ['climate.c','cool',{current_temperature:20,temperature:25}],
    ['climate.d','auto',{temperature_unit:'K',current_temperature:15}],
    ['climate.e','heat_cool',{temperature_unit:'°C',current_temperature:-274,target_temp_low:20,target_temp_high:18}]
  ]);
  assert.equal(results['climate.a'].text,'Modus Heizen · Aktivität Wartet · Ist 19,5 °C · Soll 21 °C');
  assert.equal(results['climate.b'].text,'Modus Heizen/Kühlen · Ist 0 °F · Soll 60–71 °F');
  for(const id of ['c','d','e'])assert.doesNotMatch(results['climate.'+id].text,/Ist|Soll|°/);
});

test('standby, unknown or uncertain rows do not retain details and lights retain their formatter',async()=>{
  for(const state of ['standby','off','unknown','unavailable']){
    const results=await cards([
      ['media_player.a',state,{source:'Alt',volume_level:0.5}],
      ['climate.a',state,{temperature_unit:'°C',temperature:22}],
      ['media_player.b','playing',{assumed_state:0,media_title:'Alt'}],
      ['climate.b','heat',{restored:true,temperature_unit:'°C',temperature:18}],
      ['light.a','on',{brightness:1}]
    ]);
    for(const id of ['media_player.a','media_player.b','climate.a','climate.b'])
      assert.doesNotMatch(results[id].text??'',/Alt|Lautstärke|Soll|°/);
    assert.equal(results['light.a'].text,'Ein · 1 %');
  }
});

test('same-name cards reserve distinct raw labels, disambiguate controls and keep exact form targets',async()=>{
  const entries=[
    ['media_player.a','playing',{friendly_name:'Büro'}],
    ['media_player.b','paused',{friendly_name:'BU\u0308RO'}],
    ['media_player.c','idle',{friendly_name:'Büro (media_player.a)'}],
    ['sensor.a','0',{friendly_name:'Wand',unit_of_measurement:'W'}],
    ['sensor.b','0',{friendly_name:'Wand',unit_of_measurement:'W'}]
  ];
  const results=await cards(entries);
  assert.deepEqual(await cards([...entries].reverse()),results);
  assert.equal(results['media_player.c'].name,'Büro (media_player.a)');
  assert.equal(new Set(Object.values(results).map(row=>row.name)).size,entries.length);
  for(const id of ['media_player.a','media_player.b','sensor.a','sensor.b']){
    const {name,labels}=results[id];
    assert.ok(name.includes(id));
    assert.equal(labels.length,id.startsWith('sensor.')?2:1);
    assert.ok(labels.every(label=>label.includes(name)));
  }
});

test('timer status uses only the exact card, with an explicit end zone and no ticking remaining on active',async()=>{
  const results=await cards([
    ['timer.a','active',{friendly_name:'Nachlauf',finishes_at:'2026-12-30T16:47:03+01:00',remaining:'0:10:00'}],
    ['timer.b','paused',{friendly_name:'Nachlauf',remaining:'0:00:47'}],
    ['timer.c','idle',{last_transition:'finished'}],
    ['timer.d','idle',{last_transition:'cancelled'}],
    ['timer.e','idle',{}],
    ['timer.f','active',{finishes_at:'2028-02-29T04:05:06Z'}],
    ['timer.g','paused',{remaining:'0:00:00'}]
  ]);
  assert.equal(results['timer.a'].text,'Aktiv gemeldet · Geplantes Ende 30.12.2026 16:47:03 UTC+01:00');
  assert.equal(results['timer.b'].text,'Pausiert · Restzeit 0:00:47');
  assert.equal(results['timer.c'].text,'Inaktiv · Zuletzt beendet');
  assert.equal(results['timer.d'].text,'Inaktiv · Zuletzt abgebrochen');
  assert.equal(results['timer.e'].text,'Inaktiv');
  assert.equal(results['timer.f'].text,'Aktiv gemeldet · Geplantes Ende 29.02.2028 04:05:06 UTC');
  assert.equal(results['timer.g'].text,'Pausiert · Restzeit 0:00:00');
});

test('missing timezone, impossible dates, unavailable states and ambiguous finish stay neutral',async()=>{
  for(const finishes_at of ['2026-02-29T08:03:12Z','2026-12-30T18:09:10','2026-12-30T18:09:10+29:80',
      '2026-12-30T25:09:10Z',{},null]){
    const results=await cards([
      ['timer.a','active',{finishes_at,remaining:'0:00:30'}],
      ['timer.b','paused',{remaining:'0:60:09'}],
      ['timer.c','idle',{last_transition:'finished',remaining:'0:00:01'}],
      ['timer.d','unavailable',{last_transition:'finished'}],
      ['timer.e','unknown',{remaining:'0:00:17'}],
      ['timer.f','active',{finishes_at:'2026-12-30T16:47:03Z',restored:true}],
      ['timer.g','finished',{}]
    ]);
    assert.equal(results['timer.a'].text,'Aktiv gemeldet');
    assert.equal(results['timer.b'].text,'Pausiert');
    assert.equal(results['timer.c'].text,'Inaktiv');
    for(const id of ['d','e','f'])assert.equal(results['timer.'+id].text,undefined);
    assert.equal(results['timer.g'].text,'Timerstatus unklar');
  }
});

test('HA zone navigation keeps one mounted card per member behind counted, initially closed inventory groups',async()=>{
  const result=await cards([
    ['light.wall','on',{}],['sensor.lux','0',{device_class:'illuminance',unit_of_measurement:'lx'}],
    ['sensor.outdoor','unavailable',{}]
  ],(inventory,walk)=>{
    const fold=inventory.children.find(e=>e.className==='ps-inventory-fold');
    function caption(group){
      assert.equal(group?.tagName,'details');
      assert.equal(group.getAttribute('open'),null);
      assert.equal(group.children[0].tagName,'summary');
      return group.children[0].textContent;
    }
    assert.match(caption(fold),/3 Entitäten/);
    const nodes=walk(fold);
    const groups=nodes.filter(e=>e.className==='ps-device-inventory__member-group');
    assert.deepEqual(groups.map(caption),['Direkt zugeordnete Beleuchtung · 1','Sensoren und Binärsensoren · 2']);
    for(const group of groups)assert.equal(walk(group).filter(n=>n.className==='ps-device-inventory__member-row').length,
      Number(caption(group).split(' · ').pop()));
    for(const [name,count] of [['devices',/3 ohne Geräte-ID/],['categories',/2/],['roles',/\d+/]]){
      const group=nodes.find(e=>e.className==='ps-device-inventory__'+name);
      assert.match(caption(group),count);
      assert.equal(walk(group).some(n=>n.className==='ps-device-inventory__member-row'),false);
    }
  });
  assert.deepEqual(Object.keys(result),['light.wall','sensor.lux','sensor.outdoor']);
  assert.match(result['sensor.lux'].text,/0 lx/);
});
