const assert=require('node:assert/strict');
const {test}=require('node:test');
const web='../pilotsuite/web/';
async function fixture(withHelpers=false){
  const controls=await import(web+'ha-zone-controls.mjs');
  const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
  const labels=['habitus_zone','a','b'].map(label_id=>({label_id,name:label_id}));
  const entities=[],states=[];
  const add=(entity_id,labels,state,attributes={})=>{
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,labels,hidden_by:null,disabled_by:null,area_id:null,...(entity_id.startsWith('light.')?{light_kind:'leaf'}:{})});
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
  if(withHelpers){
    for(const [i,state,key] of [[0,'idle','ready'],[19,'unavailable','disabled']]){
      const id='input_number.minutes_'+i,timer='timer.after_'+i;
      add(id,['a'],String(i),{unit_of_measurement:'min'});
      add(timer,['a'],state,{});
      programs['automation.'+key]={...flow,steps:[...flow.steps,{kind:'action',label:'timer.start',references:[id,timer,id]}]};
    }
  }
  const {zones}=prepareHaZones({labels,entities,areas:[],devices:[],states,programs},'r1');
  return {...controls,zones};
}
test('Anwesenheit stammt vom Anker, 0 lx bleibt sichtbar, geteiltes Licht in beiden Zonen',async()=>{
  const {zones,zoneFacts}=await fixture();
  const [a,b]=zones.map(zoneFacts);
  assert.equal(a.presence,'off');assert.equal(b.presence,null);
  assert.deepEqual(a.lights,{on:1,off:0,unknown:1,groups:0,groupMissing:0,unresolvedGroups:0,incomplete:false,conflicts:0});
  assert.deepEqual(b.lights,{on:1,off:1,unknown:0,groups:0,groupMissing:0,unresolvedGroups:0,incomplete:false,conflicts:0});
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
  assert.deepEqual(summary,{present:0,unknown:1,lights:1,off:1,missing:1,groups:0,groupMissing:0,unresolvedGroups:0,incomplete:false});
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

test('Lernen und Styx unterscheiden den ersten gemeinsamen Stand vom angefragten Zeitraum, auch bei 0',async()=>{
  const {insightWindow}=await import(web+'ha-insights.mjs');
  const r={mode:'habitus',start_us:0,end_us:900e6,coverage:'gaps',streams:2};
  const reported=first_common_us=>insightWindow({...r,first_common_us});
  for(const at of [0,600e6]){
    assert.ok(reported(at).includes('Gemeinsamer Ausgangsstand ab '+new Date(at/1000).toLocaleString('de-DE')));
    assert.match(reported(at),/Lücken/);
  }
  assert.notEqual(reported(0),reported(600e6));
  assert.match(reported(null),/Keine gemeinsame Ausgangsmeldung/);
  assert.doesNotMatch(insightWindow({...r,mode:'motion',first_common_us:0}),/Ausgangsstand/);
});
test('Ein geteiltes Mitglied übernimmt ausschließlich bestätigte Zonentitel desselben Registryschlüssels',async()=>{
  const {zones,zoneFacts,sharedZoneText}=await fixture();
  const {memberIndex}=await import(web+'ha-profile.mjs');
  const index=memberIndex(zones),member=zoneFacts(zones[0]).groups.light[0].row;
  const titles='Mehrere Zonen · '+zones.map(z=>z.title).join(' · ');
  for(const z of zones)assert.equal(sharedZoneText(zoneFacts(z).groups.light[0].row,index),titles);
  assert.equal(sharedZoneText({...member,member_id:'registry:'+'f'.repeat(32)},index),'');
  assert.equal(sharedZoneText(member,memberIndex(zones.slice(0,1))),'');
  assert.equal(sharedZoneText(member,memberIndex([zones[0],zones[0]])),'');
  assert.equal(sharedZoneText(member,null),'');
});

test('Brain trennt optisch gleich benannte Knoten, auch bei geschütztem oder mehrfachem Leerzeichen',async()=>{
  const {brainPathTitle}=await import(web+'brain-scene-renderer.mjs');
  const from={node_id:'c1',label:'Lux'},x={node_id:'d1',label:'Licht  vorn'},y={node_id:'d2',label:'Licht\u00a0vorn'};
  const rule={label:'Abend',nodes:[from,x,y]};
  for(const to of [x,y])assert.ok(brainPathTitle({from,to,rule,edge:{}}).includes('('+to.node_id+')'));
});
test('Text einer Simulation bleibt im selben Kontext trotz Punktfilter erhalten und endet beim Verlassen',async()=>{
  const {simulationCaption}=await import(web+'brain-scene-renderer.mjs');
  const example={message:'Licht würde angefordert.'};
  assert.match(simulationCaption(example,false),/Modellpunkte ausgeblendet.*Keine Aktion ausgeführt/);
  assert.equal(simulationCaption(example,true),'Simulation · Licht würde angefordert. Keine Aktion ausgeführt.');
  assert.equal(simulationCaption(null,false),'');
});
test('Nicht zugeordnete ausgewählte Region wird beim Namen genannt, ohne fremde Geometrie',async()=>{
  const {brainRegionTitle}=await import(web+'brain-scene-renderer.mjs');
  const zone={zone_id:'z1'},format=id=>id==='z1'?'Bad':'Gang';
  assert.equal(brainRegionTitle(null,zone,format),'Bad · nicht zugeordnet');
  assert.equal(brainRegionTitle({scope:zone},zone,format),'Zone · Bad');
  assert.equal(brainRegionTitle(null,null,format),'Region zuordnen');
});
test('Gegensätzliche Lichtmeldungen sind von fehlenden unterscheidbar, unabhängig von der Zonenreihenfolge',async()=>{
  const {houseSummary}=await fixture();
  for(const states of [['off','on'],['on','unknown'],['unknown','on','off'],['on','on']]){
    const facts=new Map(states.map((state,i)=>[{lightKinds:new Map([['l','leaf']])},{presence:'off',groups:{light:[{row:{domain:'light',member_id:'l'},value:{state}}]}}]));
    const all=[...facts.keys()];
    for(const order of [all.slice(),all.reverse()]){
      const summary=houseSummary(order,facts);
      assert.equal(summary.lights,Number(states.every(x=>x==='on')));
      assert.equal(summary.missing,1-summary.lights);
      assert.equal(summary.conflicts??0,Number(states.includes('off')));
    }
  }
});
test('Lokale Hilfswerte der Regel zeigen den gemeldeten Stand mit Einheit und getrenntem Timer',async()=>{
  const {zoneFacts,helperCaption,zones}=await fixture(true);
  const a=zoneFacts(zones[0]),b=zoneFacts(zones[1]);
  const {reportText}=await import(web+'ha-presentation.mjs');
  const show=(facts,rule)=>rule.refs.map(row=>helperCaption(facts,row,reportText)).filter(Boolean);
  assert.deepEqual(show(a,a.rules[0]),['Gemeldet · 0 min','Timer · Inaktiv']);
  assert.deepEqual(show(a,a.rules[1]),['Gemeldet · 19 min','Timer · Nicht verfügbar']);
  assert.deepEqual(show(b,a.rules[0]),[]);
  assert.deepEqual(show(a,a.rules[0]),['Gemeldet · 0 min','Timer · Inaktiv']);
  assert.equal(a.rules[1].state,'off');
  assert.equal(a.rules[0].refs.filter(x=>x.domain==='input_number').length,1);
});

test('Frühere Einschätzung und neuer Lichtbefund bleiben getrennt, ohne Übertragung durch Wechsel oder Lücke',async()=>{
  const {feedbackFor,feedbackCaption,validResult}=await import(web+'ha-insights.mjs');
  const scope={zone_id:'A',revision:7,snapshot_id:'s1',anchor:'binary_sensor.a',tag:'a'};
  const r={status:'insights',mode:'habitus',complete:false,coverage:'limited',start_us:0,end_us:900e6,
    first_common_us:0,streams:2,starts:3,with_light:2,reference:0,eligible:0,timeline:[],omitted:0,return_seconds:[50,107]};
  const light={zone:'A',id:'r-a',name:'Flurlicht'};
  const saved=feedbackFor(scope,light,r,'Hilfreich');
  const later={...r,start_us:901e6,end_us:1801e6,first_common_us:901e6,with_light:0};
  assert.ok(validResult(later,'habitus',[light]));
  const note=feedbackCaption(saved,scope,light,later);
  assert.match(note,/Frühere Prüffrage.*2 von 3.*Hilfreich/);
  assert.match(note,/Spätere Beobachtung.*0 von 3/);
  assert.doesNotMatch(note,/verbessert|verschlechtert|bewährt/i);
  assert.equal(feedbackFor(scope,light,later,'Hilfreich'),null);
  for(const delta of [{revision:8},{zone_id:'B'},{anchor:'binary_sensor.b'},{snapshot_id:'s2'},{tag:'b'}])
    assert.equal(feedbackCaption(saved,{...scope,...delta},light,later),'');
  assert.equal(feedbackCaption(saved,scope,{...light,id:'r-b'},later),'');
  for(const change of [{coverage:'gaps'},{first_common_us:null},{start_us:800e6,end_us:1700e6},{starts:0}])
    assert.equal(feedbackCaption(saved,scope,light,{...later,...change}),'');
  assert.equal(validResult({...r,first_common_us:null},'habitus',[light]),false);
  assert.equal(validResult({...r,first_common_us:null,starts:0,with_light:0,return_seconds:[]},'habitus',[light]),true);
});

test('Innerhalb derselben 15-Minuten-Ansicht gilt nur eine später datierte neue Meldung als Folgebeobachtung',async()=>{
  const {feedbackFor,feedbackCaption}=await import(web+'ha-insights.mjs');
  const scope={zone_id:'A',revision:7,snapshot_id:'s1',anchor:'binary_sensor.a',tag:'a'};
  const a={status:'insights',mode:'habitus',complete:false,coverage:'limited',start_us:0,end_us:900e6,
    first_common_us:0,streams:2,starts:3,with_light:2,reference:0,eligible:0,timeline:[],omitted:0,return_seconds:[]};
  const light={zone:'A',id:'r-a',name:'Flurlicht'};
  const saved=feedbackFor(scope,light,a,'Hilfreich');
  const b={...a,start_us:120e6,end_us:1020e6,first_common_us:120e6,starts:1,with_light:0,
    timeline:[[900e6,'light','on'],[960e6,'presence','on'],[965e6,'light','off']]};
  const label=feedbackCaption(saved,scope,light,b);
  assert.match(label,/Hilfreich.*überlappen.*Flurlicht · Aus/);
  assert.doesNotMatch(label,/Flurlicht · Ein|Erfolg|verbessert/);
  for(const delta of [{coverage:'gaps'},{timeline:b.timeline.slice(0,1)},{timeline:[]},{timeline:[[950e6,'gap',null]]}])
    assert.equal(feedbackCaption(saved,scope,light,{...b,...delta}),'');
});

test('Brain-Vorschau behält Regel und Ziel aus den qualifizierten Karten bei identischen Namen',async()=>{
  const {simulationMessage}=await import(web+'ha-presentation.mjs');
  const labels=new Map([['r1','Abend · automation.eins'],['r2','Abend · automation.zwei'],
    ['m1','Licht · light.eins'],['m2','Licht · light.zwei']]);
  const msg=simulationMessage({message:'Prüfung',data:{action:'light.turn_on'}},
    {member_id:'r1',label:'Abend'},{member_id:'m1',label:'Licht'},labels);
  assert.match(msg,/automation\.eins.*light\.turn_on.*light\.eins/);
  assert.doesNotMatch(msg,/zwei/);
});

test('Styx übernimmt höchstens drei datierte Lückenhinweise und kürzt nur ganze Zeilen',async()=>{
  const {insightWindow}=await import(web+'ha-insights.mjs');
  const {evidenceText}=await import(web+'ha-presentation.mjs');
  const r={start_us:0,end_us:900e6,mode:'habitus',coverage:'gaps',first_common_us:0,streams:2};
  const gaps=(...times)=>insightWindow({...r,timeline:times.map(x=>[x,'gap',null])});
  assert.notEqual(gaps(300e6),gaps(600e6));
  const line=gaps(60e6,120e6,180e6,240e6);
  assert.match(line,/Lückenzeiten.*weitere/);
  assert.doesNotMatch(line,/00:01:00/);
  const title='x'.repeat(2900);
  assert.equal(evidenceText([title,line]),title+'\nAuswahl gekürzt.');
});

test('Nur eine passende erneute lückenhafte Meldung bekommt den Hinweis zur fehlenden Vergleichbarkeit',async()=>{
  const {feedbackFor,feedbackUnavailable}=await import(web+'ha-insights.mjs');
  const scope={zone_id:'A',revision:7,snapshot_id:'s1',anchor:'binary_sensor.a',tag:'a'};
  const a={status:'insights',mode:'habitus',complete:false,coverage:'limited',start_us:0,end_us:900e6,
    first_common_us:0,streams:2,starts:3,with_light:2,reference:0,eligible:0,timeline:[],omitted:0,return_seconds:[]};
  const light={zone:'A',id:'r-a',name:'Flurlicht'};
  const saved=feedbackFor(scope,light,a,'Hilfreich'),b={...a,start_us:120e6,end_us:1020e6,
    first_common_us:120e6,coverage:'gaps',timeline:[[935e6,'gap',null]]};
  assert.match(feedbackUnavailable(saved,scope,light,b),/Spätere Beobachtung nicht bewertbar/);
  assert.equal(feedbackUnavailable(null,scope,light,b),'');
  assert.equal(feedbackUnavailable(saved,{...scope,revision:8},light,b),'');
  assert.equal(feedbackUnavailable(saved,scope,light,a),'');
});

test('Styx trennt ausgeblendete ältere Meldungen von tatsächlichen Zeitlücken',async()=>{
  const {insightWindow}=await import(web+'ha-insights.mjs');
  const r={start_us:0,end_us:900e6,mode:'habitus',streams:2,coverage:'gaps',first_common_us:0,timeline:[[300e6,'gap',null]]};
  const full=insightWindow({...r,omitted:0});
  assert.equal(full,insightWindow(r));
  assert.equal(insightWindow({...r,omitted:7}),full+' · 7 ältere Meldungen ausgeblendet');
  assert.match(insightWindow({...r,timeline:[],omitted:1}),/1 ältere Meldung ausgeblendet$/);
  assert.doesNotMatch(insightWindow({...r,mode:'motion',omitted:7}),/ausgeblendet/);
});

test('Überlagerte Brain-Vorschau behält gerichtete Pfade und ihren eigenen Text',async()=>{
  const {drawBrainRulePaths}=await import(web+'brain-scene-renderer.mjs');
  const a=[0,0,0],b=[1,0,0],c=[0,1,0];
  const positions=['R','L','X'].map((member_id,i)=>({member_id,position:[i,0,1]}));
  const example={anchor:'R',target:'L',message:'Regel R → Lampe L.',reached:true};
  const run=({edges=[],captions=[],target='L',shown=true,reached=true})=>{
    const placed=new Map([['R',a],['L',b],['X',c]]);
    if(!shown)placed.delete(target);
    const calls=[];
    const line=drawBrainRulePaths({
      focused:{positions,edges,captions,zone:{presence_anchor_id:'P'}},placed,
      programMember:id=>id,color:path=>path.status,gl:{LINES:'lines',POINTS:'points'},
      gpu:{dynamic:(_,kind,color)=>calls.push([kind,color])},dpr:1,
      rehearsal:{...example,target,reached}
    });
    return {line,calls};
  };
  const path={a:positions[0].position,b:positions[1].position,status:'active_evidenced'};
  const same=run({edges:[path]});
  assert.deepEqual(same.calls,[['lines','active_evidenced']]);
  assert.match(same.line,/Regel R → Lampe L.*Vorschau nur als Text.*Keine Aktion ausgeführt/);
  assert.deepEqual(run({edges:[{...path,a:path.b,b:path.a}]}),same);
  const from={kind:'trigger',member_id:'P',label:'Präsenz'},to={member_id:'L'};
  const via=run({captions:[{rule:{rule_id:'R'},from,to,status:'historical_observed'}]});
  assert.deepEqual(via.calls,[['lines','historical_observed']]);
  assert.match(via.line,/Vorschau nur als Text/);
  const distinct=run({edges:[{...path,b:positions[2].position}]});
  assert.deepEqual(distinct.calls.map(x=>x[0]),['lines','points','lines','points']);
  assert.doesNotMatch(distinct.line,/nur als Text/);
  const hidden=run({edges:[path],shown:false});
  assert.deepEqual(hidden.calls,[]);
  assert.match(hidden.line,/Modellpunkte ausgeblendet/);
  assert.deepEqual(run({edges:[path],reached:false}).calls.map(x=>x[0]),['lines','points']);
});

test('Ein Einstieg für Habituszonen, die gewählte Zone öffnet separat ohne zweites Raster',async()=>{
  const {showZoneControls,zoneFacts,zones}=await fixture();
  const zone=zones[0],navItems=[],nodes=[];
  const doc={getElementById:id=>id==='ps-navigation'?nav:null,createElement:tag=>{
    const attrs=new Map();
    const row={ownerDocument:doc,isConnected:true,dataset:{},tag,children:[],
      setAttribute:(key,value)=>attrs.set(key,value),getAttribute:key=>attrs.get(key),
      removeAttribute:key=>attrs.delete(key),replaceChildren(){this.children=[];},
      append(child){this.children.push(child);if(this.className==='ps-main-links')navItems.push(child);},
      querySelector(selector){return this.children.find(x=>x.tag===selector);}};
    nodes.push(row);return row;
  }};
  const nav=doc.createElement('nav'),host=doc.createElement('section'),chooser=doc.createElement('label');
  const current=()=>navItems.filter(b=>b.getAttribute('aria-current')==='page').map(b=>b.textContent);
  const click=name=>navItems.find(b=>b.textContent===name).onclick();
  const preferences={section:'house',module:'presence',defaults:new Map()};
  const brain=doc.createElement('section'),canvas=doc.createElement('canvas');
  canvas.tabIndex=0;
  let resets=0;
  const home={click(){resets++;brain.dataset.level='full';}};
  brain.querySelector=selector=>selector==='canvas'?canvas:selector==='[data-brain-home]'?home:null;
  let focused;
  const activity=showZoneControls({host,zones,zone,preferences,chooser,brain,selected:true,current:()=>true,labels:new Map(),
    facts:new Map(zones.map(z=>[z,{...zoneFacts(z),groups:{...zoneFacts(z).groups,presence:[],mood:[]},rules:[]}])),
    visit:node=>{focused=node;return true;},goBrain:()=>true});
  assert.deepEqual(navItems.filter(b=>b.tag==='button').map(b=>b.textContent),['Alle Zonen','Hauseinstellungen','Brain','Automationen','Szenen','Lernen & Styx']);
  assert.deepEqual(current(),['Alle Zonen']);
  assert.equal(navItems[2].children[0],chooser);
  assert.equal(navItems[2].children[1].getAttribute('aria-label'),'Zone öffnen · '+zone.title);
  assert.deepEqual(navItems.filter(b=>b.dataset.page).map(b=>b.dataset.page),['house','settings','brain','rules','mood','learn']);
  const context=navItems.find(b=>b.className==='ps-nav-context');
  assert.equal(context.textContent,'Alle Zonen');
  assert.equal(navItems.find(b=>b.dataset.page==='rules').getAttribute('aria-describedby'),'ps-zone-context');
  assert.equal(navItems.find(b=>b.dataset.page==='house').getAttribute('aria-describedby'),undefined);
  const mod=nodes.filter(n=>n.dataset.module&&n.tag==='button');
  assert.ok(mod.length>3);
  assert.ok(mod.every(b=>b.getAttribute('aria-controls')==='ps-module-body'));
  const body=nodes.find(n=>n.id==='ps-module-body');
  assert.equal(body.getAttribute('aria-labelledby'),'ps-module-heading');
  const skip=nodes.find(x=>x.className==='ps-skip-content');
  const summary=nodes.find(x=>x.className==='ps-z-house');
  const grid=nodes.find(x=>x.className==='ps-z-grid');
  const detail=nodes.find(x=>x.className==='ps-zone-detail');
  const back=nodes.find(x=>x.className==='ps-z-back');
  const overview=()=>{
    assert.deepEqual(current(),['Alle Zonen']);
    assert.equal(summary.hidden,false);
    assert.equal(context.textContent,'Alle Zonen');
    assert.equal(navItems[2].children[1].hidden,true);
    assert.equal(grid.children.some(card=>card.children[0].getAttribute('aria-current')==='true'),false);
    assert.equal(grid.hidden,false);
    assert.equal(detail.hidden,true);
    assert.equal(back.hidden,true);
    assert.equal(grid.children.length,zones.length);
    assert.equal(nodes.filter(x=>x.className==='ps-z-grid').length,1);
  };
  overview();
  click('Hauseinstellungen');
  const settings=nodes.find(x=>x.className==='ps-house-settings');
  assert.equal(settings.hidden,false);assert.equal(grid.hidden,true);assert.equal(detail.hidden,true);
  assert.deepEqual(current(),['Hauseinstellungen']);assert.equal(focused.textContent,'Zeit & Sonne');
  assert.equal(context.textContent,'Hauseinstellungen');
  skip.onclick();assert.equal(focused.textContent,'Hauseinstellungen');
  click('Alle Zonen');overview();assert.equal(settings.hidden,true);
  skip.onclick();assert.equal(focused.textContent,'Habituszonen');
  grid.children[0].children[0].onclick();
  assert.equal(navItems[2].children[1].hidden,false);
  assert.equal(context.textContent,zone.title);
  navItems[2].children[1].onclick();assert.equal(focused.id,'ps-zone-title');
  back.onclick();overview();
  grid.children[0].children[0].onclick();
  assert.equal(grid.hidden,true);
  assert.equal(summary.hidden,true);
  assert.equal(detail.hidden,false);
  assert.equal(back.hidden,false);
  assert.equal(focused.id,'ps-zone-title');
  assert.deepEqual(current(),['Alle Zonen']);
  back.onclick();overview();assert.equal(focused,grid.children[0].children[0]);
  click('Alle Zonen');overview();
  assert.equal(focused.textContent,'Habituszonen');
  for(const name of ['Szenen','Automationen','Lernen & Styx','Brain']){
    click(name);assert.deepEqual(current(),[name]);assert.ok(grid.hidden);assert.ok(!detail.hidden);
    if(name!=='Brain'){
      assert.equal(body.dataset.active,preferences.module);
      assert.equal(body.children[0].id,'ps-module-heading');
      assert.equal(body.children[1].textContent,zone.title);
    }
  }
  brain.dataset.level='device';
  click('Brain');
  assert.equal(brain.dataset.level,'full');
  assert.equal(resets,1);
  assert.equal(focused,canvas);
  const panel=nodes.find(x=>x.className==='ps-z-panel'),mounted=panel.children[0];
  activity.classic();
  assert.equal(preferences.section,'detail');
  assert.deepEqual(current(),['Alle Zonen']);
  assert.equal(focused.id,'ps-zone-title');
  assert.equal(panel.children[0],mounted);
  skip.onclick();assert.equal(focused.id,'ps-zone-title');
  nodes.find(x=>x.className==='ps-z-back').onclick();
  overview();
  assert.equal(focused.dataset.zone,zone.scope.zone_id);
});

test('step links are exact local members for that rule, revision, step and zone',async()=>{
 const {zones,zoneFacts,stepLinks}=await fixture(true),[a,b]=zones;
 const rule=zoneFacts(a).rules[0],step=rule.program.graph.nodes[2];
 const rows=(z,r=rule,node=step.node_id)=>stepLinks(z,r,node).map(s=>s.entity_id);
 assert.deepEqual(rows(a),['input_number.minutes_0','timer.after_0']);
 assert.deepEqual(rows(a,rule,'n0'),[]); // no navigation for a synthetic presence anchor
 assert.deepEqual(rows(a,rule,'n1'),['light.shared']);
 assert.deepEqual(rows(b),[]);
 assert.deepEqual(rows(a,{...rule,revision:'e'.repeat(64)}),[]);
 assert.deepEqual(rows(a,rule,'n99'),[]);
 assert.deepEqual(rows(a,{...rule,refs:[...rule.refs,...rule.refs]}),[]);
 const changed={...a,scope:{...a.scope,snapshot_id:'new'}};
 assert.deepEqual(rows(changed),[]);
});

async function dimControl(start=45){
 const {attachDimmer}=await import('../pilotsuite/web/ha-zone-controls.mjs');
 const ownerDocument={hidden:false,createElement:()=>({ownerDocument,dataset:{},style:{setProperty(){}},isConnected:true,children:[],
   append(...items){this.children.push(...items);},setAttribute(k,v){this[k]=v;},removeAttribute(k){delete this[k];}})};
 const host=ownerDocument.createElement(),calls=[];
 const row={entity_id:'light.zone',member_id:'registry:lamp',domain:'light'};
 let active=true;
 const actions={openQuick:(r,current,origin,action,data,guide)=>{calls.push([r.entity_id,action,data,guide.state]);}};
 const slider=attachDimmer(host,row,{state:'on',brightnessPct:start},actions,()=>active,'Lampe');
 return {slider,host,calls,ownerDocument,retire:()=>{active=false;}};
}
test('direct dimmer commits just the final percentage on release and never when mounted',async()=>{
 const {slider,calls}=await dimControl();
 assert.equal(slider.min,'1');assert.equal(slider.max,'100');
 slider.onpointerdown({pointerId:5});
 for(const value of ['46','62','83']){slider.value=value;slider.oninput();}
 assert.equal(slider['aria-valuetext'],'83 %');
 assert.equal(calls.length,0);
 slider.onpointerup({pointerId:5});slider.onchange();
 assert.deepEqual(calls,[['light.zone','light.turn_on',{brightness_pct:83},'on']]);
});
test('dimmer keeps an interrupted gesture, stale card, hidden view, and unchanged or invalid value inert',async()=>{
 for(const exit of ['escape','cancel','blur','hidden','removed','expired','same','invalid']){
   const {slider,calls,ownerDocument,retire}=await dimControl();
   slider.onpointerdown({pointerId:1});
   slider.value=exit==='same'?'45':exit==='invalid'?'123':'71';slider.oninput();
   if(exit==='cancel')slider.onpointercancel({pointerId:1});
   if(exit==='escape')slider.onkeydown({key:'Escape',preventDefault(){}});
   if(exit==='blur')slider.onblur();
   if(exit==='hidden')ownerDocument.hidden=true;
   if(exit==='removed')slider.isConnected=false;
   if(exit==='expired')retire();
   slider.onpointerup({pointerId:1});slider.onchange();
   assert.deepEqual(calls,[],exit);
 }
});
test('keyboard dimmer combines repeats and refuses to cross zones during the quiet period',async()=>{
 for(const leave of [true,false]){
   const {slider,calls,retire}=await dimControl();
   for(const v of ['46','47','48']){
     slider.onkeydown({key:'ArrowRight'});slider.value=v;slider.oninput();slider.onchange();slider.onkeyup({key:'ArrowRight'});
   }
   if(leave)retire();
   assert.deepEqual(calls,[]);
   await new Promise(resolve=>setTimeout(resolve,300));
   assert.deepEqual(calls,leave?[]:[['light.zone','light.turn_on',{brightness_pct:48},'on']]);
 }
});

test('Gruppen, virtuell und unklare native Typen zählen nicht als Einzellicht-Entitäten',async()=>{
 const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
 const {zoneFacts,houseSummary}=await import(web+'ha-zone-controls.mjs');
 const rows=[['binary_sensor.anchor',null],['light.real','leaf'],['light.g','group'],
             ['light.v','virtual'],['light.u','unknown'],['light.old',null]];
 const entities=rows.map(([entity_id,kind],i)=>({entity_id,id:String(i+1).repeat(32),
    labels:i?['r']:['habitus_zone','r'],hidden_by:null,disabled_by:null,...(kind?{light_kind:kind}:{})}));
 const states=rows.map(([entity_id],i)=>({entity_id,state:'on',attributes:i?{}:{device_class:'occupancy'}}));
 const {zones}=prepareHaZones({labels:[{label_id:'r',name:'R'},{label_id:'habitus_zone',name:'H'}],entities,states,areas:[],devices:[]},'fixture');
 const z=zones[0],facts=zoneFacts(z);
 assert.equal(facts.lights.on,1);assert.equal(facts.lights.groups,1);
 assert.equal(facts.lights.virtual,1);assert.equal(facts.lights.unclassified,2);assert.equal(facts.lights.incomplete,true);
 assert.equal(houseSummary(zones,new Map([[z,facts]])).lights,1);
 assert.equal(facts.groups.light.length,5,'No command/device is removed by semantic count');
});
