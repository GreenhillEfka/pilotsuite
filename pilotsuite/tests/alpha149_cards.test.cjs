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

test('Die bestätigte Sonos-Gruppe, Titel und Typangaben bleiben bei der tatsächlich meldenden Quelle',async()=>{
  const {prepareHaZones,acceptReadings}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const labels=['habitus_zone','room','office'].map(label_id=>({label_id}));
  const entities=[],states=[];
  const stamp=n=>'2027-01-01T09:00:0'+n+'Z';
  function add(entity_id,labels,state,attributes){
    const id=(entities.length+1).toString().padStart(32,'0');
    entities.push({entity_id,id,labels,disabled_by:null,hidden_by:null});
    states.push({entity_id,state,attributes,last_updated:stamp(0)});
    return 'registry:'+id;
  }
  add('binary_sensor.a',['room','habitus_zone'],'on',{device_class:'occupancy'});
  add('binary_sensor.b',['office','habitus_zone'],'off',{device_class:'occupancy'});
  const a=add('media_player.a',['room','office'],'playing',{friendly_name:'Audio A',supported_features:5}),
    b=add('media_player.b',['office'],'paused',{friendly_name:'Audio B'}),
    c=add('media_player.c',['room'],'playing',{friendly_name:'Audio C'});
  const common={members:[a,b],previous:true,next:false};
  states[2].media_info={...common,title:'Mein Titel',artist:'Künstler'};
  states[3].media_info={...common,title:'Pausiert B'};
  const {zones}=prepareHaZones({labels,entities,states,areas:[],devices:[]},'snap');
  const [first,second]=zones;
  const {zoneFacts,quickIntent}=await import('../pilotsuite/web/ha-zone-controls.mjs');
  const source=(z,key)=>zoneFacts(z).groups.mood.find(e=>e.row.member_id===key);
  const primary=source(first,a),same=source(second,a),peer=source(second,b);
  assert.deepEqual(quickIntent(primary),{title:'Gruppe pausieren',action:'media_player.media_pause',group:[a,b]});
  assert.deepEqual(quickIntent(primary),quickIntent(same));
  assert.equal(quickIntent(peer),null);
  const caption=(z,m)=>z.cardReadings.get(z.liveReports.get(m).row);
  const send=(member_id,n,state,media_info)=>acceptReadings(zones,[{entity_id:
    first.liveReports.get(member_id)?.row.entity_id??second.liveReports.get(member_id)?.row.entity_id,
    member_id,device_id:null,state,attributes:{},last_updated:stamp(n),...(media_info?{media_info}:{})}]);
  for(const z of zones){
    assert.deepEqual(z.mediaInfo.get(a).group,{members:[a,b],coordinator:a});
    assert.match(caption(z,a),/Titel Mein Titel · Künstler Künstler/);
    assert.match(caption(z,a),/Koordinator Audio A/);
    assert.equal(z.mediaInfo.get(a).next,false);
  }
  assert.match(caption(second,b),/Pausiert B/);
  assert.doesNotMatch(caption(second,b),/Mein Titel/);
  assert.equal(first.mediaInfo.has(b),false);
  assert.equal(primary.options.level,undefined);
  assert.equal(send(a,1,'playing',{...common,title:'Neu',volume_level:0}).size,1);
  assert.equal(primary.options.level,0);assert.equal(same.options.level,0);
  assert.equal(peer.options.level,undefined);
  assert.match(caption(first,a),/Lautstärke 0 %/);
  assert.match(caption(first,a),/Titel Neu/);
  assert.doesNotMatch(caption(first,a),/Mein Titel|Künstler/);
  assert.equal(send(a,1,'paused',{...common,title:'alt'}).size,0);
  assert.equal(send(b,2,'playing',{members:[b,a]}).size,1);
  assert.equal(quickIntent(primary),null);assert.equal(quickIntent(same),null);
  assert.equal(first.mediaInfo.get(a).group,null);
  assert.doesNotMatch(caption(first,a),/Koordinator/);
  assert.equal(send(b,3,'playing',{members:[a,b]}).size,1);
  assert.deepEqual(quickIntent(primary).group,[a,b]);
  assert.equal(first.mediaInfo.get(a).group.coordinator,a);
  assert.equal(send(c,4,'playing',{members:[c,a]}).size,1);
  assert.equal(first.mediaInfo.get(a).group,null);
  assert.equal(send(c,5,'unavailable').size,1);
  assert.equal(first.mediaInfo.get(a).group.coordinator,a);
  assert.equal(send(b,6,'unknown').size,1);
  assert.equal(first.mediaInfo.get(a).group,null);
  assert.equal(second.mediaInfo.has(b),false);
  assert.equal(send(a,2,'playing',{...common,volume_level:0.42}).size,1);
  assert.equal(primary.options.level,0.42);assert.equal(same.options.level,0.42);
  for(const [n,volume_level] of [[3,1.1],[4,'0'],[5,null],[6,false]]){
    assert.equal(send(a,n,'playing',{...common,volume_level}).size,1);
    assert.equal(primary.options.level,undefined);
    assert.doesNotMatch(caption(first,a),/Lautstärke/);
  }
  assert.equal(send(a,7,'playing').size,1);
  assert.equal(first.mediaInfo.has(a),false);
  assert.equal(quickIntent(primary),null);
  assert.equal(caption(first,a),'Wiedergabe');
  assert.deepEqual(first.sounds.get(a),{transport:'media_pause'});
  assert.equal(send(a,8,'unavailable').size,1);
  assert.equal(caption(first,a),undefined);
});

test('Wiedergabe gilt der angezeigten Sonos-Gruppe. Ein Gruppenwechsel während der Auswahl verwirft den Klick',async()=>{
  const {attachPlayerControls,quickIntent,bindPlayerPress,playerPressMatches}=await import('../pilotsuite/web/ha-zone-controls.mjs');
  class Node{
    children=[];dataset={};isConnected=true;
    get ownerDocument(){return {createElement:()=>new Node()};}
    append(...kids){this.children.push(...kids);}
    setAttribute(){}
  }
  const host=new Node(),calls=[],actions={openQuick:(...args)=>calls.push(args)};
  const row={member_id:'a',domain:'media_player',entity_id:'media_player.local'};
  const speaker={previous:true,next:true,group:{members:['a','b'],coordinator:'a'}};
  const entry={row,speaker:()=>speaker,value:{state:'playing'},options:{transport:'media_pause',level:0}};
  const {box,refresh}=attachPlayerControls(host,entry,actions,()=>true,'Test','brain-volume');
  const [bar,note,volume]=box.children,[back,next]=bar.children;
  assert.equal(back.textContent,'Gruppe · Vorheriger Titel');
  assert.equal(next.textContent,'Gruppe · Nächster Titel');
  assert.equal(note.hidden,true);
  assert.equal(volume.children[0].children[0].textContent,'Lautstärke dieses Lautsprechers · 0 %');
  const pause=new Node();
  bindPlayerPress(pause,quickIntent(entry));pause.onkeydown({key:'Enter'});next.onpointerdown();
  speaker.group.members=['a','c'];refresh();bindPlayerPress(pause,quickIntent(entry));
  assert.equal(playerPressMatches(pause,quickIntent(entry)),false);
  next.onclick();assert.deepEqual(calls,[]);
  next.onpointerdown();next.onclick();assert.equal(calls.length,1);
  assert.equal(calls[0][3],'media_player.media_next_track');assert.deepEqual(calls[0][4],{});
  assert.deepEqual(calls[0][5].group,['a','c']);
  speaker.group={members:['c','a'],coordinator:'c'};refresh();
  assert.equal(quickIntent(entry),null);assert.ok(bar.hidden&&!volume.hidden);
  assert.match(note.textContent,/Gruppenkoordinator/);
  back.onclick();assert.equal(calls.length,1);
  speaker.group=null;refresh();
  assert.ok(bar.hidden);assert.match(note.textContent,/Gruppe offen/);
  speaker.group={members:['a'],coordinator:'a'};speaker.next=false;refresh();
  assert.equal(quickIntent(entry).title,'Pause');assert.equal(back.textContent,'Vorheriger Titel');
  assert.equal(next.hidden,true);assert.equal(back.hidden,false);
  back.onclick();assert.equal(calls.length,2);assert.deepEqual(calls[1][5].group,['a']);
  assert.equal(calls[1][3],'media_player.media_previous_track');
  entry.value.state='unknown';refresh();assert.ok(bar.hidden);
  next.onclick();assert.equal(calls.length,2);
});

test('Ein geteilter Player behält nur die aktuell gemeldete Quelle, unabhängig von der SoundCloud-Regel',async()=>{
  const {prepareHaZones,acceptReadings}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const {zoneFacts,quickIntent}=await import('../pilotsuite/web/ha-zone-controls.mjs');
  const labels=['habitus_zone','a','b'].map(label_id=>({label_id}));
  const entity_id='media_player.shared',rule='automation.music',id='registry:'+'c'.repeat(32);
  const stamp=n=>'2027-01-01T09:00:'+String(n).padStart(2,'0')+'Z';
  const info={title:'Test',members:[id],previous:false,next:false};
  const entities=['binary_sensor.a','binary_sensor.b',entity_id,rule].map((entity_id,i)=>({
    entity_id,id:'abcd'[i].repeat(32),hidden_by:null,disabled_by:null,
    labels:i<2?['habitus_zone','ab'[i]]:i===2?['a','b']:['a']}));
  const states=entities.map(({entity_id},i)=>({entity_id,state:i===2?'playing':'off',last_updated:stamp(0),
    attributes:i===2?{supported_features:1,source:'SoundCloud'}:i<2?{device_class:'occupancy'}:{}}));
  states[2].media_info={...info,source:'SoundCloud'};
  const programs={[rule]:{revision:'a'.repeat(64),partial:false,edges:[],steps:[
    {kind:'action',label:'media_player.select_source',entity:entity_id,references:[entity_id],media_source:'SoundCloud'}]}};
  const {zones}=prepareHaZones({labels,entities,states,areas:[],devices:[],programs},'snapshot');
  const caption=z=>z.cardReadings.get(z.liveReports.get(id).row);
  const entries=zones.map(z=>zoneFacts(z).groups.mood.find(e=>e.row.member_id===id));
  const original=quickIntent(entries[0]);
  assert.equal(original.action,'media_player.media_pause');
  const update=(i,source)=>acceptReadings(zones,[{entity_id,member_id:id,device_id:null,last_updated:stamp(i),
    state:'playing',attributes:{},media_info:{...info,...(source===undefined?{}:{source})}}]);
  for(const z of zones)assert.match(caption(z),/Titel Test · Quelle SoundCloud/);
  assert.equal(update(2,'TV').size,1);
  assert.equal(update(1,'SoundCloud').size,0);
  for(const z of zones){
    assert.match(caption(z),/Titel Test · Quelle TV/);
    assert.doesNotMatch(caption(z),/SoundCloud/);
    assert.equal(z.mediaInfo.get(id).source,'TV');
  }
  let i=2;
  for(const absent of [undefined,'x-rincon:private','https://example.invalid','192.0.2.1','TV\n','x'.repeat(161)]){
    assert.equal(update(++i,absent).size,1);
    for(const z of zones){
      assert.match(caption(z),/Titel Test/);
      assert.doesNotMatch(caption(z),/Quelle/);
      assert.equal(z.mediaInfo.get(id).source,undefined);
    }
    for(const entry of entries)assert.deepEqual(quickIntent(entry),original);
  }
  assert.ok(zones[0].programs[0].moduleRoles.includes('soundcloud'));
  assert.equal(zones[1].programs.length,0);
  const invalid=await cards([['media_player.a','playing',{source:'file:///test'}]]);
  assert.equal(invalid['media_player.a'].text,'Wiedergabe');
});

test('Exact non-Sonos capabilities expose track buttons, playlist and text-only native source list',async()=>{
  const {prepareHaZones,acceptReadings}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const {zoneFacts,attachPlayerControls,playerControlsAvailable}=await import('../pilotsuite/web/ha-zone-controls.mjs');
  const labels=['habitus_zone','room'].map(label_id=>({label_id})),entities=[],states=[];
  const stamp=n=>'2027-01-02T10:00:0'+n+'Z';
  function add(entity_id,tags,state,attrs,report){
    const id=(entities.length+1).toString().padStart(32,'0');
    entities.push({entity_id,id,labels:tags,disabled_by:null,hidden_by:null});
    states.push({entity_id,state,attributes:attrs,last_updated:stamp(0),...(report?{media_info:report}:{})});
    return 'registry:'+id;
  }
  add('binary_sensor.a',['room','habitus_zone'],'on',{device_class:'occupancy'});
  const echo=add('media_player.echo',['room'],'playing',{friendly_name:'Same',supported_features:48},
    {title:'Own track',playlist:'Mix native',previous:true,next:true,sources:['Radio one','Radio two']});
  const sonos=add('media_player.sonos',['room'],'playing',{friendly_name:'Same',supported_features:32},
    {title:'Other track',playlist:'Other mix',previous:false,next:true,members:['registry:'+'3'.padStart(32,'0')]});
  const {zones:[zone]}=prepareHaZones({labels,entities,states,areas:[],devices:[]},'snap');
  const view=zoneFacts(zone),entry=view.groups.mood.find(x=>x.row.member_id===echo);
  class Node{children=[];dataset={};isConnected=true;get ownerDocument(){return {createElement:()=>new Node()};}
    append(...kids){this.children.push(...kids);}replaceChildren(...kids){this.children=kids;}setAttribute(){}}
  const host=new Node(),calls=[],actions={openQuick:(...args)=>calls.push(args)};
  assert.equal(playerControlsAvailable(entry),true);
  const c=attachPlayerControls(host,entry,actions,()=>true,'Same','brain-media'),[bar,groupNote]=c.box.children;
  assert.equal(groupNote.hidden,true);
  const [back,next]=bar.children;
  assert.equal(back.textContent,'Vorheriger Titel');assert.equal(next.textContent,'Nächster Titel');
  assert.match(zone.cardReadings.get(entry.row),/Playlist Mix native/);
  assert.doesNotMatch(zone.cardReadings.get(entry.row),/Other mix|Other track/);
  const playlist=c.box.children.find(n=>n.dataset.playerPlaylist!==undefined);
  const list=c.box.children.find(n=>n.dataset.playerSources!==undefined);
  assert.equal(playlist.textContent,'Gemeldete Playlist · Mix native');
  assert.deepEqual(list.children[1].children.map(n=>n.textContent),['Radio one','Radio two']);
  next.onpointerdown?.();next.onclick();assert.equal(calls.length,1);
  assert.equal(calls[0][0].entity_id,'media_player.echo');assert.equal(calls[0][3],'media_player.media_next_track');assert.equal(calls[0][5].group,undefined);
  const send=(n,state,media_info)=>acceptReadings([zone],[{member_id:echo,entity_id:'media_player.echo',device_id:null,state,attributes:{},last_updated:stamp(n),...(media_info?{media_info}:{})}]);
  back.onpointerdown?.();
  assert.equal(send(1,'playing',{previous:false,next:false,playlist:'https://example.invalid',sources:['//private/path','Visible later']}).size,1);
  c.refresh();assert.ok(back.hidden&&next.hidden&&playlist.hidden&&list.hidden);
  back.onclick();assert.equal(calls.length,1);
  assert.equal(send(2,'idle').size,1);c.refresh();assert.equal(playerControlsAvailable(entry),false);
  next.onclick();assert.equal(calls.length,1);
  assert.match(zone.cardReadings.get(zone.liveReports.get(sonos).row),/Other mix/);
});
