'use strict';
// Exercise the actual zone projection and tab entry points on synthetic HA data.
const test=require('node:test');
const assert=require('node:assert/strict');
const web='../pilotsuite/web/';
const all=n=>[n,...n.children.flatMap(all)];
const find=(box,key)=>all(box).find(key);
const words=box=>all(box).map(n=>n.textContent).join(' ');
const button=(box,t)=>find(box,n=>n.tag==='button'&&n.textContent===t);
const attr=(box,k,v)=>find(box,n=>n.dataset[k]===v);
const step=(kind,label,entity,fields={})=>({kind,label,entity,references:entity?[entity]:[],...fields});
const rule=(rev,...steps)=>({revision:rev.repeat(64),managed:false,partial:false,steps,
  edges:steps.slice(1).map((_,i)=>[i,i+1])});
const anchor='binary_sensor.anchor',lamp='light.desk',lux='sensor.sun',scene='scene.late';
const presence=step('trigger','state',anchor,{from:'on',to:'off',declared:{role:'duration',value:5}});
const light=step('action','light.turn_off',lamp);
async function mount({programs={},extra=[],incomplete=false,hints=false,helperHints=[],view='rules',sensor='0',lampState='on',added=[],scope='a',draft}={}){
  const {prepareHaZones,acceptReadings}=await import(web+'ha-zone-data.mjs');
  const {showZoneControls,zoneFacts}=await import(web+'ha-zone-controls.mjs');
  const {bindRules}=await import(web+'ha-rules.mjs');
  const entities=[],states=[],labels=['habitus_zone','room','far'].map(label_id=>({label_id,name:label_id}));
  const add=(entity_id,state='off',attributes={},tags=['room'])=>{
    const id=String(entities.length+1).padStart(32,'0');
    entities.push({entity_id,id,labels:tags,hidden_by:null,disabled_by:null});
    states.push({entity_id,state,last_updated:'2027-01-01T10:00:00Z',attributes:{friendly_name:'Test',...attributes}});
  };
  add(anchor,'off',{device_class:'occupancy'},['room','habitus_zone']);
  add(lamp,lampState);add('light.far','on',{},['far']);
  if(sensor!==null)add(lux,sensor,{device_class:'illuminance',unit_of_measurement:'lx'});
  for(const args of extra)add(...args);
  for(const id of Object.keys(programs))add(id);
  for(const args of added)add(...args);
  const helper_hints=helperHints.map(([role,entity_id,automation])=>({role,entity_id,automation,zone:'ha-zone-'+entities[0].id}));
  const {zones}=prepareHaZones({labels,entities,areas:[],devices:[],states,programs,incomplete,hints_incomplete:hints,helper_hints},'snapshot');
  const [zone]=zones,facts=new Map([[zone,zoneFacts(zone)]]);
  const doc={getElementById:id=>id==='ps-rules'?editor:null,createElement:tag=>({
    tag,dataset:{},children:[],ownerDocument:doc,attributes:{},setAttribute(k,v){this.attributes[k]=v;},
    removeAttribute(k){delete this.attributes[k];},get isConnected(){return this===host||this===editor||!!this.parentElement?.isConnected;},
    append(...nodes){for(const node of nodes){this.children.push(node);node.parentElement=this;}},
    replaceChildren(){for(const n of this.children)n.parentElement=null;this.children=[];},
    get textContent(){return this._text??'';},set textContent(text){this._text=text;this.replaceChildren();},
    querySelector(s){return find(this,n=>s===n.tag||s==='.'+n.className);},
    querySelectorAll(s){return s==='[data-direct-member]'?all(this).filter(n=>n.dataset.directMember):[];},
    get valueAsNumber(){return Number(this.value);},checkValidity(){return true;}
  })};
  const host=doc.createElement('main'),editor=doc.createElement('details'),calls=[];
  let active=true;
  const current=()=>active,visit=el=>{doc.focus=el;return true;},refresh=()=>assert.fail();
  const edit=bindRules(doc,zone,{layout_ref:'scope',draft_scope:scope.repeat(64)},current,null,visit,refresh,()=>assert.fail());
  const live=showZoneControls({host,zones,zone,facts,labels:new Map(),current,edit,visit,ref:'scope',refresh,draft,
    showMember:id=>calls.push(['member',id]),goRule:id=>calls.push(['rule',id]),
    format:v=>v.state,actions:{openQuick:(row,_,b,action)=>calls.push(action),openEntity:()=>assert.fail()},
    preferences:{section:'detail',module:view,defaults:new Map()}});
  const panel=find(host,n=>n.className==='ps-z-panel');
  const row=id=>zone.input.deviceContent.entity_metadata.find(r=>r.entity_id===id);
  const change=(id,state,second=1)=>live.readings(acceptReadings(zones,[{member_id:row(id).member_id,entity_id:id,
    device_id:null,state,attributes:{},last_updated:'2027-01-01T10:00:0'+second+'Z'}]));
  return {zone,panel,editor,doc,calls,live,change,edit,rules:facts.get(zone).rules,expire:()=>{active=false;},row,open:id=>attr(host,'module',id).onclick()};
}

test('Modulplan verbindet echte Regeln am identischen Helfer und hält die Sonderregel getrennt',async()=>{
  const helper='input_boolean.ready',motion='binary_sensor.pir';
  const {panel,open,doc,calls}=await mount({view:'presence',
    extra:[[motion,'on',{device_class:'motion'}],[helper],['input_boolean.other']],
    programs:{
      'automation.source':rule('a',step('trigger','state',motion),step('action','input_boolean.turn_on',helper)),
      'automation.lamp':rule('b',step('trigger','state',helper),step('condition','numeric_state',lux),light),
      'automation.other':rule('c',step('trigger','state','input_boolean.other'),light)
    }});
  button(panel,'Modulplan ansehen').onclick();
  const planned=attr(panel,'moduleRule','automation.source'),target=attr(panel,'moduleRule','automation.lamp');
  assert.match(words(planned),/input_boolean.ready/);
  assert.match(words(target),/Helligkeit/);
  assert.doesNotMatch(words(planned),/automation.other/);
  const jump=attr(planned,'nextRule','automation.lamp');
  jump.onclick();assert.equal(target.open,true);assert.equal(doc.focus,target.querySelector('summary'));
  button(panel,'Zurück zu Anwesenheit').onclick();
  assert.equal(panel.dataset.active,'presence');assert.equal(doc.focus,button(panel,'Modulplan ansehen'));
  open('light');jump.onclick();assert.equal(panel.dataset.active,'light');assert.deepEqual(calls,[]);
});

test('Vorschläge gehen in die vorhandene Vorschau, ohne Lücken oder Sollwerte zu erfinden',async()=>{
  const {panel,editor,doc,calls}=await mount();
  const compose=button(panel,'Präsenzlicht mit Luxgrenze planen');
  compose.onclick();
  assert.ok(editor.open);
  const field=s=>find(editor,n=>n.parentElement?.textContent===s);
  assert.equal(field('Helligkeit').value,lux);
  assert.equal(field('Nur unter diesem Luxwert').value,'');
  const sceneDraft=button(panel,'Lichtszene aus 1 Lampe vorbereiten');sceneDraft.onclick();
  assert.deepEqual(all(panel).filter(n=>n.name==='sources'&&n.checked).map(n=>n.value),[lamp]);
  assert.ok(button(panel,'In HA anlegen').hidden);
  assert.deepEqual(calls,[]);
  button(panel,'Zurück zu Verbindungen').onclick();
  assert.equal(doc.focus,button(panel,'Lichtszene aus 1 Lampe vorbereiten'));
  assert.ok(find(panel,n=>n.className==='ps-z-item ps-module-plan').open);
});

test('Kein eindeutiges Angebot aus fehlenden, fremden, unvollständigen oder belegten Quellen',async()=>{
  for(const options of [{sensor:null},{sensor:'unavailable'},{lampState:'unknown'},{incomplete:true},{hints:true},
    {extra:[['sensor.other','90',{device_class:'illuminance',unit_of_measurement:'lx'}]]},
    {programs:{'automation.disabled':rule('a',presence,light)}}]){
    const {panel}=await mount(options);
    assert.ok(!button(panel,'Präsenzlicht mit Luxgrenze planen'));
  }
  for(const options of [{lampState:'unknown'},{incomplete:true},{hints:true},{programs:{[scene]:{members:[lamp],partial:false}}}]){
    const {panel}=await mount(options);
    assert.ok(!button(panel,'Lichtszene aus 1 Lampe vorbereiten'));
  }
});

test('Regelvergleich warnt auch vor vorhandener Szenenverknüpfung, ohne das Ziel doppelt zu zählen',async()=>{
  for(const direct of [false,true]){
    const {panel,editor,calls}=await mount({view:'light',programs:{[scene]:{members:[lamp],partial:false},
      'automation.linked':rule('d',presence,step('action','scene.turn_on',scene),...(direct?[light]:[]))}});
    button(panel,'Regel entwerfen').onclick();
    const box=find(editor,n=>n.className==='ps-rule-existing');
    assert.match(words(box),/über Szene · scene.late/);
    assert.equal((words(box).match(/automation\.linked/g)??[]).length,1);assert.deepEqual(calls,[]);
  }
});

test('Unvollständige Hausprüfung lässt lokale manuelle Entwürfe zu, meldet keine Lücke',async()=>{
  const {panel,editor,calls}=await mount({hints:true,programs:{'automation.old':rule('a',presence,light)}});
  assert.doesNotMatch(words(panel),/Keine direkt verknüpfte Regel/);
  button(panel,'Lokales Licht mit Luxgrenze vergleichen').onclick();
  assert.ok(editor.open);assert.match(words(editor),/Vergleich unvollständig/);
  assert.match(words(editor),/automation.old/);
  button(panel,'1 Lampe für Szenenvorlage auswählen').onclick();
  assert.match(words(panel),/Weitere Szenen/);
  assert.deepEqual(all(panel).filter(n=>n.name==='sources'&&n.checked).map(n=>n.value),[lamp]);
  assert.ok(button(panel,'In HA anlegen').hidden);
  assert.deepEqual(calls,[]);
});

test('Ein Helfer, mehrere Rollen: ein Label-Link, eindeutige Regelherkunft und Prüfung statt doppelter Anlage',async()=>{
  const a='automation.sun',b='automation.moon',gate='input_boolean.gate',limit='input_number.upper';
  const {panel,open,doc,calls}=await mount({programs:{[a]:rule('a',presence,light),[b]:rule('b',presence,light)},
    helperHints:[['erlauben',gate,a],['sperre',gate,b],['maximalnachlauf',limit,a],['maximalnachlauf',limit,b]]});
  const links=all(panel).filter(n=>n.tag==='a').map(n=>n.attributes.href);
  assert.equal(links.length,2);
  for(const id of [gate,limit])assert.equal(links.filter(s=>s.includes(id)).length,1);
  assert.match(words(panel),/Unterschiedliche Rollen/);
  assert.match(words(panel),/Freigabe.*automation.sun.*Sperre.*automation.moon/);
  assert.match(words(panel),/Maximaler Nachlauf.*automation.sun.*automation.moon/);
  assert.ok(!button(panel,'Dauer als Helfer vorbereiten'));
  open('presence');button(panel,'Maximaler Nachlauf · 1').onclick();
  assert.equal(doc.focus.textContent,'Maximaler Nachlauf · '+limit);
  open('light');button(panel,'Sperre · 1').onclick();
  assert.equal(doc.focus.textContent,'Sperre · '+gate);
  assert.deepEqual(calls,[]);
});

test('Offene Helferlabels bleiben neben einem manuellen Lichtvergleich sichtbar, ohne Lückenmeldung',async()=>{
  const id='automation.sun',gate='input_boolean.gate';
  const {panel,editor,calls}=await mount({programs:{[id]:rule('a',presence,light)},
    helperHints:[['erlauben',gate,id]]});
  assert.ok(!button(panel,'Präsenzlicht mit Luxgrenze planen'));
  assert.match(words(panel),/Zuerst die vorgeschlagenen Zuordnungen prüfen/);
  button(panel,'Lokales Licht mit Luxgrenze vergleichen').onclick();
  assert.match(words(editor),/automation.sun/);
  button(panel,'1 Lampe für Szenenvorlage auswählen').onclick();
  assert.match(words(panel),/Weitere Szenen/);
  assert.deepEqual(calls,[]);
});

test('SoundCloud über zentrale Steuerung ist auch ohne lokalen Player sichtbar, aber kein zweites Musikziel',async()=>{
  const id='automation.music',gate='input_boolean.gate';
  for(const parallel of [false,true]){
    const {panel,open,editor,calls}=await mount({extra:[[gate],...(parallel?[['script.local']]:[])],
      programs:{[id]:rule('a',step('trigger','state',anchor),step('action','script',null,
        {media_source:'SoundCloud',media_via:'controller',media_intent:'ein',references:[anchor,gate]}))}});
    const plan=attr(panel,'moduleRule',id);
    assert.match(words(panel),/Skript- oder Szenenbezug: 1/);
    assert.match(words(plan),/Präsenz → SoundCloud/);
    assert.match(words(plan),/Zentrale Steuerung · ein/);
    assert.match(words(plan),/Eingänge: binary_sensor.anchor, input_boolean.gate/);
    button(panel,'SoundCloud · 1').onclick();
    assert.ok(attr(panel,'rule',id));
    assert.match(words(attr(panel,'rule',id)),/SoundCloud-Eingang · Test/);
    assert.match(words(panel),/Keine lokale Wiedergabemeldung/);
    assert.doesNotMatch(words(panel),/aktuelle Wiedergabe steht beim Player/);
    open('light');button(panel,'Regel entwerfen').onclick();
    assert.match(words(editor),/Zentrale SoundCloud-Steuerung in dieser Zone: automation.music \(deaktiviert\)/);
    assert.match(words(editor),/Kein zusätzliches Musikskript im Entwurf/);
    const select=find(editor,n=>n.tag==='select'&&n.parentElement.textContent==='Parallel zum Einschalten des Lichts');
    if(parallel){
      assert.deepEqual(select.children.map(n=>n.value),['','script.local']);
      assert.equal(select.value,'');select.value='script.local';
      find(editor,n=>n.tag==='fieldset').onchange();
      assert.match(words(editor),/Zusätzlichen Skriptstart auf Doppelsteuerung prüfen/);
    }else assert.equal(select,undefined);
    assert.deepEqual(calls,[]);
  }
});

test('Tageszeit nimmt denselben HA-Sonnenstand samt Versatz wie der Modulplan, ohne Annahme eines Laufs',async()=>{
  const solar=step('condition','sun',null,{after:'sunset',after_offset:'-00:30:00'});
  const id='automation.sun',caption='HA-Sonnenstand · Nach Sonnenuntergang −00:30:00';
  const {panel,calls}=await mount({programs:{[id]:rule('a',step('trigger','state',anchor),solar,light)}});
  const plan=attr(panel,'moduleRule',id);
  assert.ok(words(plan).includes(caption));
  assert.match(words(plan),/Präsenz → Tageszeit → Licht/);
  button(panel,'Tageszeit · 1').onclick();
  assert.equal(panel.dataset.active,'time');
  assert.ok(words(attr(panel,'rule',id)).includes(caption));
  assert.doesNotMatch(words(panel),/Laufend laut HA/);
  assert.deepEqual(calls,[]);
});

test('Feste Auslöserdauer als Helferentwurf ±1/2, kein Schreiben und kein Ändern der Bestandsregel',async()=>{
  const {panel,calls,zone}=await mount({programs:{'automation.light':rule('f',presence,light)}});
  button(panel,'Dauer als Helfer vorbereiten').onclick();
  const field=find(panel,n=>n.name==='value');
  assert.equal(field.value,'5');
  for(const [delta,n] of [['−2',3],['−1',4],['+1',6],['+2',7]]){
    button(panel,delta+' min → '+n+' min').onclick();
    assert.equal(field.value,String(n));assert.equal(zone.programs[0].parameters[0].value,5);
    assert.ok(button(panel,'In HA anlegen').disabled);
  }
  assert.deepEqual(calls,[]);
});

test('Blueprint-Bestand · Rollen, laufende Regel und maximaler Nachlauf sind drei verschiedene Belege',async()=>{
  const gate='input_boolean.gate',limit='input_number.upper',id='automation.path';
  const roles=[{role:'erlauben',entity_id:gate},{role:'maximalnachlauf',entity_id:limit}];
  const revision='d'.repeat(64);
  const {panel,calls,live,open,zone}=await mount({extra:[[gate],[limit,'5',{unit_of_measurement:'min',min:1,max:10,step:2}]],
    programs:{[id]:{partial:true,revision,managed:false,blueprint_inputs:[gate,limit,lamp],blueprint_roles:roles}},hints:true});
  const plan=attr(panel,'moduleRule',id);
  assert.match(words(plan),/Freigabe · input_boolean.gate/);
  assert.match(words(plan),/Maximaler Nachlauf · input_number.upper/);
  assert.doesNotMatch(words(plan),/Auslöserdauer|Laufend laut HA/);
  live(new Map(),new Map([[id,{revision,text:'Laufend laut HA'}]]));
  assert.match(words(plan),/Laufend laut HA/);
  live(new Map());assert.doesNotMatch(words(plan),/Laufend laut HA/);
  open('presence');
  const editor=attr(panel,'ruleHelperId',limit);
  assert.match(words(editor),/Obergrenze/);
  assert.doesNotMatch(words(editor),/Auslöserdauer/);
  assert.ok(button(editor,'+1 min → Schrittweite passt nicht').disabled);
  button(editor,'+2 min → 7 min').onclick();
  assert.equal(find(editor,n=>n.tag==='input').value,'7');
  assert.deepEqual(calls,[]);
  zone.programs[0].startRevision='b'.repeat(64);
  open('rules');
  assert.doesNotMatch(words(panel),/Maximaler Nachlauf · input_number.upper|Obergrenze/);
});

test('Direkte Karten wechseln mit HA; keine alten Lautstärken, keine Befehle durch Aktualisierung',async()=>{
  const player='media_player.local',helper='input_boolean.ready';
  const {panel,open,row,change,calls}=await mount({view:'mood',extra:[
    [player,'playing',{supported_features:16389,volume_level:0.3}],[helper],['switch.table'],['binary_sensor.near','off',{device_class:'motion'}]
  ]});
  const card=id=>attr(panel,'directMember',row(id).member_id);
  const volume=attr(card(player),'directPart','volume');
  assert.equal(attr(card(player),'directPart','switch').textContent,'Pause');
  change(player,'paused');
  assert.equal(attr(card(player),'directPart','switch').textContent,'Fortsetzen');
  assert.ok(volume.disabled||!volume.isConnected);volume.onclick();assert.deepEqual(calls,[]);
  for(const [tab,id] of [['light','switch.table'],['switches',helper],['presence','binary_sensor.near']]){
    open(tab);change(id,'on');
    assert.equal(find(card(id),n=>n.className==='ps-z-value').textContent,'on');
    if(tab==='presence')continue;
    const toggle=attr(card(id),'directPart','switch');
    assert.equal(toggle.textContent,'Ausschalten');change(id,'unavailable',2);
    assert.ok(toggle.hidden);toggle.onclick();assert.deepEqual(calls,[]);
  }
});


test('Fester Regelwert · Anlage kehrt zu genau einem unveränderten Regelpfad und zum neuen Helfer zurück',async()=>{
  const id='automation.evening',helper='input_number.delay';
  const programs={[id]:rule('a',presence,light),'automation.other':rule('b',presence,light)};
  const origin=await mount({programs});
  const take=origin.edit.fixedHandoff(origin.rules.find(r=>r.id===id),'duration');
  const member='registry:'+'7'.padStart(32,'0');
  const created={status:'helper_created',kind:'duration',entity_id:helper,member_id:member};
  assert.equal(take({...created,kind:'threshold'}),undefined);
  assert.equal(take({...created,status:'helper_preview'}),undefined);
  const draft=take(created);
  assert.ok(draft);assert.deepEqual(origin.calls,[]);
  const settings={unit_of_measurement:'min',min:0,max:1440,step:1};
  const options={view:'manage',programs,draft,added:[[helper,'7',settings]]};
  const next=await mount(options);
  const box=attr(next.panel,'fixedReturn',id);
  assert.ok(box);
  assert.match(words(box),/Dauer · 5 min fest/);
  assert.match(words(box),/input_number\.delay/);
  assert.match(words(box),/nicht verknüpft/);
  assert.equal(next.rules.find(r=>r.id===id).state,'off');
  assert.deepEqual(next.calls,[]);
  button(box,'Zum angelegten Helfer').onclick();
  button(box,'Zur bestehenden Regel').onclick();
  assert.deepEqual(next.calls,[['member',member],['rule',id]]);
  for(const overrides of [
    {scope:'b'}, {added:[]}, {added:[[helper,'7',{...settings,unit_of_measurement:'lx'}]]},
    {added:[['input_boolean.another'],...options.added]},
    {programs:{...programs,[id]:rule('c',presence,light)}},
    {programs:{...programs,[id]:rule('a',{...presence,declared:{role:'duration',value:6}},light)}},
    {programs:{...programs,[id]:{...programs[id],partial:true}}}
  ]){
    const other=await mount({...options,...overrides});
    assert.ok(!attr(other.panel,'fixedReturn',id));
    assert.deepEqual(other.calls,[]);
  }
  origin.expire();
  assert.equal(take(created),undefined);
});
