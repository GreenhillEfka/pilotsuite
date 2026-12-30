const assert=require('node:assert/strict');
const {test}=require('node:test');
const web='../pilotsuite/web/';
async function fixture(){
  const controls=await import(web+'ha-zone-controls.mjs');
  const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
  const labels=['habitus_zone','a','b'].map(label_id=>({label_id,name:label_id}));
  const entities=[],states=[];
  const add=(entity_id,labels,state,attributes={})=>{
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,labels,hidden_by:null,disabled_by:null,area_id:null});
    states.push({entity_id,state,attributes,last_updated:'2026-01-02T03:04:05Z'});
  };
  add('binary_sensor.a',['habitus_zone','a'],'off',{device_class:'occupancy'});
  add('binary_sensor.b',['habitus_zone','b'],'unknown',{device_class:'occupancy'});
  add('sensor.zero',['a'],'0',{device_class:'illuminance',unit_of_measurement:'lx'});
  add('light.shared',['a','b'],'on',{brightness:1});
  add('light.dark',['a'],'unknown');
  add('light.remote',['b'],'off');
  add('automation.ready',['a'],'on');
  add('automation.disabled',['a'],'off');
  add('automation.partial',['a'],'unknown');
  add('scene.dusk',['a'],'unknown');
  add('switch.unclear',['a'],'on',{assumed_state:true});
  const flow={revision:'0'.repeat(64),partial:false,steps:[
    {kind:'trigger',label:'state',references:['binary_sensor.a']},
    {kind:'action',label:'light.turn_on',references:['light.shared','light.remote']}],edges:[[0,1]]};
  const programs={'automation.ready':flow,'automation.disabled':flow};
  const {zones}=prepareHaZones({labels,entities,areas:[],devices:[],states,programs},'r1');
  return {...controls,zones};
}
test('Anwesenheit stammt vom Anker, 0 lx bleibt sichtbar, geteiltes Licht in beiden Zonen',async()=>{
  const {zones,zoneFacts}=await fixture();
  const [a,b]=zones.map(zoneFacts);
  assert.equal(a.presence,'off');assert.equal(b.presence,null);
  assert.deepEqual(a.lights,{on:1,off:0,unknown:1});
  assert.deepEqual(b.lights,{on:1,off:1,unknown:0});
  assert.equal(a.lux,'0 lx');assert.equal(b.lux,null);
  assert.equal(a.groups.light[0].row.entity_id,'light.shared');
  assert.equal(a.groups.light[0].row.member_id,b.groups.light[0].row.member_id);
});
test('Regelbezüge enthalten nur lokale, belegte Mitglieder, auch bei deaktiviertem und unaufgelöstem Bestand',async()=>{
  const {zones,zoneFacts}=await fixture();
  const {rules}=zoneFacts(zones[0]);
  assert.deepEqual(rules.map(r=>r.state),['on','off',null]);
  assert.deepEqual(rules.map(r=>r.refs.length),[1,1,0]);
  assert.equal(rules[0].refs[0].entity_id,'light.shared');
  assert.equal(rules[0].partial,true);
  assert.equal(rules[0].program,zones[0].programs.find(p=>p.row===rules[0].row));
  assert.equal(rules[2].revision,null);
  assert.equal(zoneFacts(zones[1]).rules.length,0);
});
test('Keine gegenteilige Schaltannahme ohne Meldung, keine Wirkung aus einer Szene',async()=>{
  const {zones,zoneFacts,quickIntent}=await fixture();
  const {groups}=zoneFacts(zones[0]);
  assert.equal(quickIntent(groups.light[0]).action,'light.turn_off');
  assert.equal(quickIntent(groups.light[1]),null);
  assert.equal(quickIntent(groups.light[2]),null);
  assert.equal(quickIntent(groups.mood[0]).action,'scene.turn_on');
  assert.equal(quickIntent(groups.lux[0]),null);
});
test('Regelstart gilt nur für diese Revision und erlischt auch im geöffneten Modul',async()=>{
  const {zones,zoneFacts,ruleSignal}=await fixture();
  const {windowStarts}=await import(web+'ha-rules.mjs');
  const facts=zoneFacts(zones[0]),p=facts.rules[0];
  const event={entity_id:'automation.ready',revision:'0'.repeat(64),started_ms:1000,age_ms:0};
  const read=(elapsed,eventRow=event)=>windowStarts(zones[0].programs,[eventRow],elapsed);
  assert.equal(ruleSignal(p,read(19999)),1000);
  assert.equal(ruleSignal(p,read(20000)),null);
  assert.equal(ruleSignal(p,read(100,{...event,revision:'1'.repeat(64)})),null);
  assert.equal(ruleSignal(facts.rules[1],read(0)),null);
});

test('Brain zeigt bestätigte lokale Bezüge ohne falsche Kante trotz Teilzuordnung und Zoomfilter',async()=>{
  const {zones,zoneFacts}=await fixture();
  const {brainRuleNetwork}=await import(web+'brain-scene-renderer.mjs');
  const {rules}=zoneFacts(zones[0]);
  const points=[...rules.map(r=>r.member),rules[0].refs[0].member_id].map((id,i)=>({
    descriptor:{member_id:id},position:[i,0,0]}));
  const recent=new Map([[rules[0].id,{revision:rules[0].revision}],[rules[1].id,{revision:'changed'}]]);
  const network=brainRuleNetwork(rules,points,recent);
  assert.deepEqual(network.ready,[[0,0,0]]);
  assert.deepEqual(network.off,[[1,0,0]]);
  assert.deepEqual(network.unknown,[[2,0,0]]);
  assert.deepEqual(network.starts,[[0,0,0]]);
  assert.deepEqual(network.targets,[[3,0,0]]);
  assert.ok(network.lines.length>0&&network.dim.length>0);
  assert.deepEqual(brainRuleNetwork(rules,points.slice(0,3),recent).lines,[]);
  assert.deepEqual(brainRuleNetwork(rules,[],recent).starts,[]);
});

test('Im Haus zählt eine gemeinsam genutzte Leuchte einmal, unbekannte Präsenz bleibt offen',async()=>{
  const {zones,zoneFacts,houseSummary}=await fixture();
  const summary=houseSummary(zones,new Map(zones.map(z=>[z,zoneFacts(z)])));
  assert.deepEqual(summary,{present:0,unknown:1,lights:1,missing:1});
});

test('Styx behält ganze Belegzeilen und datierte Zeitgrenzen mit ihrer Abdeckung',async()=>{
  const {evidenceText}=await import(web+'ha-presentation.mjs');
  const {insightWindow}=await import(web+'ha-insights.mjs');
  const first='Zone A · 0 lx',long='Wert'.repeat(744)+' · Abdeckung unbekannt';
  assert.equal(evidenceText([first,long,'Zusatz']),first+'\nAuswahl gekürzt.');
  assert.equal(evidenceText([first,long.slice(0,40)]),first+'\n'+long.slice(0,40));
  for(const coverage of ['gaps','limited']){
    const dates=insightWindow({start_us:Date.UTC(2025,5,1)*1000,end_us:Date.UTC(2025,5,1,0,15)*1000,streams:2,coverage});
    assert.match(dates,/2025.*2025.*2 Quellen/);
    assert.match(dates,coverage==='gaps'?/Lücken/:/begrenzt/);
  }
});

test('Brain trennt Dann und Sonst sowie gleichnamige Ziele und bewahrt die Warteart',async()=>{
  const {brainPathTitle}=await import(web+'brain-scene-renderer.mjs');
  const from={node_id:'c1',label:'Helligkeit'},a={node_id:'a1',label:'Licht'},b={node_id:'b2',label:'Licht'};
  const rule={label:'Abendlicht',nodes:[from,a,b]};
  const shown=(to,label)=>brainPathTitle({rule,from,to,edge:{label}});
  assert.equal(shown(a,'Dann'),'Abendlicht · Helligkeit → Licht (a1) · Dann');
  assert.equal(shown(b,'Sonst'),'Abendlicht · Helligkeit → Licht (b2) · Sonst');
  assert.equal(shown({node_id:'n4',label:'Wartezeit'},null),'Abendlicht · Helligkeit → Wartezeit');
});
