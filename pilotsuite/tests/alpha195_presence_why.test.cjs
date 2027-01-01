'use strict';
// One synthetic snapshot through the ordinary HA projection and “Warum?”.
// No external service, clock, timer tick or effect.
const test=require('node:test');
const assert=require('node:assert/strict');
const path='../pilotsuite/web/';
const anchor='binary_sensor.room',motion='binary_sensor.hall',timer='timer.after',cap='input_number.cap';
const lamp='light.wall',right='light.right',rule='automation.hall',source='binary_sensor.combined';
const minutes={unit_of_measurement:'min',min:0,max:30,step:1};
const all=n=>[n,...n.children.flatMap(all)];
const text=n=>all(n).map(x=>x.textContent).join(' ');
const step=(kind,label,entity)=>({kind,label,entity,references:[entity]});
const program=(target,trigger=motion,after=timer,maximum=cap)=>({
  revision:(target===lamp?'a':'b').repeat(64),partial:true,managed:false,
  blueprint_inputs:[target,trigger,after,maximum],
  blueprint_roles:[{role:'nachlauf',entity_id:after},{role:'maximalnachlauf',entity_id:maximum}],
  steps:[step('trigger','state',trigger),step('trigger','timer.finished',after),
         step('action','light.turn_on',target),step('action','light.turn_off',target)],
  edges:[[0,2],[1,3]]
});
async function setup({programs={[rule]:program(lamp)},timerState='active',helperHints=[],extra=[],tweak=()=>{}}={}){
  const {prepareHaZones,acceptReadings}=await import(path+'ha-zone-data.mjs');
  const {showZoneControls,zoneFacts}=await import(path+'ha-zone-controls.mjs');
  const {reportText}=await import(path+'ha-presentation.mjs');
  const entities=[],states=[],members=new Map();
  function add(entity_id,state,attributes={},labels=['room']){
    const id=String(entities.length+1).padStart(32,'0');
    members.set(entity_id,'registry:'+id);
    entities.push({entity_id,id,labels,disabled_by:null,hidden_by:null});
    if(entity_id.startsWith('timer.'))entities.at(-1).value_origin='timer';
    states.push({entity_id,state,last_updated:'2027-01-01T10:00:00Z',attributes:{friendly_name:'Test',...attributes}});
  }
  add(anchor,'off',{device_class:'occupancy'},['habitus_zone','room']);
  add(motion,'on',{device_class:'motion'});
  add(source,'off',{device_class:'occupancy'});
  entities.at(-1).value_origin='group';
  add(timer,timerState,{duration:'00:45:00',...(timerState==='active'?{finishes_at:'2027-01-01T10:02:30Z'}:{})});
  add(cap,'7',minutes);
  add('timer.second','paused',{remaining:'0:01:40'});
  add('input_number.second','13',minutes);
  add('timer.other_zone','active',{},['far']);
  add(lamp,'on');add(right,'off');
  for(const entity of extra)add(...entity);
  for(const id of Object.keys(programs))add(id,'on');
  const {zones}=prepareHaZones({entities,states,devices:[],areas:[],programs,
    helper_hints:helperHints.map(([automation,role,entity_id])=>({zone:'ha-zone-'+entities[0].id,automation,role,entity_id})),
    labels:['habitus_zone','room','far'].map(label_id=>({label_id,name:label_id==='room'?'Werkstatt':label_id})),
    sensor_groups:[{zone_id:'ha-zone-'+entities[0].id,label_id:'room',member_id:members.get(source),
      kind:'presence',total:2,reported:1}]},'snapshot');
  const [zone]=zones;
  tweak(zone);
  const doc={getElementById:()=>null,createElement:tag=>({
    tag,children:[],dataset:{},ownerDocument:doc,setAttribute(){},removeAttribute(){},checkValidity(){return true;},
    get valueAsNumber(){return Number(this.value);},
    get isConnected(){return this===host||!!this.parentElement?.isConnected;},
    append(...nodes){for(const n of nodes){this.children.push(n);n.parentElement=this;}},
    replaceChildren(){for(const n of this.children)n.parentElement=null;this.children=[];},
    get textContent(){return this._text??'';},set textContent(s){this._text=s;this.replaceChildren();},
    querySelector(s){return all(this).find(n=>s===n.tag||s==='.'+n.className);},
    querySelectorAll(s){return s==='[data-live-caption]'?all(this).filter(n=>n.dataset.liveCaption!==undefined):[];}
  })};
  const host=doc.createElement('main');
  const live=showZoneControls({host,zones,zone,facts:new Map([[zone,zoneFacts(zone)]]),
    labels:new Map(),ref:'scope',current:()=>true,format:reportText,visit:()=>true,
    serviceRequest:assert.fail,goRule:assert.fail,actions:{openQuick:assert.fail,openEntity:assert.fail},
    preferences:{module:'rules',section:'detail',defaults:new Map()}});
  const pick=all(host).find(n=>n.dataset.lightTarget!==undefined);
  const select=id=>{
    pick.value=id;pick.onchange();
    const box=all(host).find(n=>n.dataset.lightWhy===id);
    return ()=>text(box);
  };
  const change=(entity_id,state,second,attributes={})=>live.readings(acceptReadings(zones,[{
    entity_id,member_id:members.get(entity_id),device_id:null,state,attributes,
    last_updated:'2027-01-01T10:00:0'+second+'Z'}]));
  return {select,change,host};
}

test('Warum? zeigt denselben Regelbezug einmal, getrennt von aktuellem Melder, Timerbericht und Obergrenze',async()=>{
  const {select,change}=await setup();
  const why=select(lamp);
  assert.match(why(),/Präsenzquelle.*binary_sensor\.hall · Ein/);
  assert.match(why(),/Nachlauftimer.*timer\.after · Aktiv gemeldet · Geplantes Ende/);
  assert.match(why(),/Obergrenze.*input_number\.cap · 7 min.*Dauer offen/);
  assert.equal(why().split('Obergrenze').length,2);
  assert.doesNotMatch(why(),/45:00|timer\.second|13 min|timer\.other_zone/);
  change(motion,'off',1);change(cap,'0',1,minutes);
  assert.match(why(),/binary_sensor\.hall · Aus.*input_number\.cap · 0 min/);
  change(cap,'9',2,minutes);change(cap,'8',1,minutes);
  assert.match(why(),/input_number\.cap · 9 min/);
  change(motion,'unknown',2);change(cap,'unavailable',3);
  assert.match(why(),/binary_sensor\.hall · Unbekannt.*input_number\.cap · Nicht verfügbar/);
  assert.doesNotMatch(why(),/9 min|7 min/);
});

test('Warum? Anker und eigene Sammelpräsenz bleiben auch bei gleichnamigen Zielen und Livewechsel getrennt',async()=>{
  const {select,change,host}=await setup({programs:{[rule]:program(lamp,anchor),
    'automation.other':program(right,source,'timer.second','input_number.second')},timerState:'idle'});
  const a=select(lamp);
  assert.match(a(),/Präsenzquelle · Zonenanker · Werkstatt · Aus.*timer\.after · Inaktiv/);
  assert.doesNotMatch(a(),/binary_sensor\.room/);
  assert.ok(all(host).some(n=>n.title===anchor&&n.textContent.includes('Zonenanker · Werkstatt')));
  assert.doesNotMatch(a(),/45:00|13 min|timer\.second/);
  change(anchor,'on',1);
  assert.match(a(),/Zonenanker · Werkstatt · Ein/);
  const b=select(right);
  assert.match(b(),/Sammelpräsenz.*binary_sensor\.combined · Aus.*timer\.second · Pausiert · Restzeit 0:01:40.*13 min/);
  change(anchor,'unavailable',2);
  assert.doesNotMatch(b(),/Nicht verfügbar|Zonenanker|timer\.after|7 min/);
  assert.match(select(lamp)(),/Zonenanker · Werkstatt · Nicht verfügbar/);
});

test('Warum? Fremde, doppelte oder fehlende Blueprint-Rollen werden niemals anhand des Namens ersetzt',async()=>{
  const p=program(lamp,motion,'timer.other_zone');
  const {select}=await setup({programs:{[rule]:p}});
  const why=select(lamp);
  assert.match(why(),/Nachlauftimer · Zuordnung offen.*Obergrenze.*7 min/);
  assert.doesNotMatch(why(),/timer\.after|timer\.other_zone|timer\.second|Aktiv gemeldet/);
  const bad=program(lamp);
  bad.blueprint_inputs.push('input_number.second');
  bad.blueprint_roles.push({role:'maximalnachlauf',entity_id:'input_number.second'});
  const second=await setup({programs:{[rule]:bad},timerState:'unavailable'});
  const detail=second.select(lamp);
  assert.match(detail(),/timer\.after · Nicht verfügbar.*Obergrenze · Zuordnung offen/);
  assert.doesNotMatch(detail(),/7 min|13 min|Aktiv gemeldet/);
});

test('Timer in Warum?, Regelkarte und Verbindungszeile wechseln zusammen und behalten die offene Karte',async()=>{
  const {select,change,host}=await setup({timerState:'idle'});
  const why=select(lamp);
  const helper=all(host).find(n=>n.dataset.ruleHelperId===timer);
  const wire=all(host).find(n=>n.tag==='button'&&n.textContent.startsWith('Nachlauftimer · '));
  helper.open=true;
  const same=pattern=>{
    for(const value of [why(),text(helper),text(wire)])assert.match(value,pattern);
    assert.equal(helper.open,true);
    assert.ok(helper.isConnected&&wire.isConnected);
  };
  same(/Inaktiv/);
  assert.match(text(helper),/Ruhezustand · 45 min.*−2 min → 43 min/);
  change(timer,'active',1,{finishes_at:'2027-01-01T10:04:00+01:00'});
  same(/Aktiv gemeldet · Geplantes Ende 01\.01\.2027 10:04:00/);
  assert.doesNotMatch(text(helper),/Ruhezustand|Entwurfsvergleich|45 min/);
  change(timer,'active',2);
  same(/Aktiv gemeldet/);
  assert.doesNotMatch(text(helper)+why()+text(wire),/Geplantes Ende|Entwurfsvergleich/);
  change(timer,'paused',3,{remaining:'0:01:37'});
  same(/Pausiert · Restzeit 0:01:37/);
  change(timer,'paused',4);
  same(/Pausiert/);
  assert.doesNotMatch(text(helper)+why()+text(wire),/Restzeit/);
  change(timer,'idle',5,{duration:'0:07:00',last_transition:'finished'});
  same(/Inaktiv · Zuletzt beendet/);
  assert.match(text(helper),/Ruhezustand · 7 min.*−2 min → 5 min.*\+2 min → 9 min/);
  change(timer,'active',1);
  assert.match(text(helper),/Ruhezustand · 7 min/);
  change(timer,'idle',6);
  same(/Inaktiv/);
  assert.doesNotMatch(text(helper),/Ruhezustand|Entwurfsvergleich|Zuletzt beendet/);
  change(timer,'unavailable',7);
  same(/Nicht verfügbar/);
  assert.match(why(),/Obergrenze.*input_number\.cap · 7 min/);
  change(timer,'unknown',8);
  same(/Unbekannt/);
  assert.doesNotMatch(text(helper),/Ruhezustand|Inaktiv|Aktiv gemeldet|Pausiert/);
});

test('Warum? Anzeige allein erzeugt weder einen Präsenzbezug noch eine Timerdauer bei entfallener Bindung',async()=>{
  const {select}=await setup({tweak:z=>{z.programs[0].startRevision='b'.repeat(64);}});
  assert.doesNotMatch(select(lamp)(),/Präsenzquelle|Nachlauftimer|Obergrenze/);
});

test('Warum? übernimmt nur die geprüften Labelhinweise derselben Regel, ohne Messwert oder fremde Zuordnung',async()=>{
  const twin='automation.same_name',limit='input_number.limit',other='input_number.other';
  const options={programs:{[rule]:program(lamp),[twin]:program(right)},
    helperHints:[[rule,'lux_grenze_entitaet',limit],[twin,'lux_grenze_entitaet',other]]};
  const {select,host}=await setup(options);
  const why=select(lamp);
  const note='Luxgrenze · input_number.limit · Label „Werkstatt“ prüfen.';
  assert.ok(text(all(host).find(n=>n.dataset.ruleSuggestions===rule)).includes(note));
  assert.equal(why().split(note).length,2);
  assert.doesNotMatch(why(),/input_number\.other|limit · \d+ lx/);
  const otherWhy=select(right);
  assert.match(otherWhy(),/input_number\.other/);
  assert.doesNotMatch(otherWhy(),/input_number\.limit/);
  const stale=await setup({...options,tweak:z=>{z.programs.find(p=>p.row.entity_id===rule).startRevision='9'.repeat(64);}});
  assert.doesNotMatch(stale.select(lamp)(),/input_number\.limit/);
  const duplicate=await setup({...options,helperHints:[...options.helperHints,[rule,'lux_grenze_entitaet',other]]});
  assert.doesNotMatch(duplicate.select(lamp)(),/input_number\.(other|limit)/);
});

test('Luxgrenze ohne Bedingungszuordnung bleibt ein Eingang des Blueprints und folgt exakt dem Helfer',async()=>{
  const id='input_number.limit',limits={unit_of_measurement:'lx',min:0,max:200,step:1};
  const native=program(lamp);
  native.blueprint_inputs.push(id);
  native.blueprint_roles.push({role:'lux_grenze_entitaet',entity_id:id});
  const {select,change}=await setup({programs:{[rule]:native},extra:[[id,'35',limits]]});
  const why=select(lamp);
  assert.match(why(),/Blueprint-Eingang · Luxgrenze · Test · input_number.limit · 35 lx/);
  assert.equal(why().split('Luxgrenze · ').length,2);
  change(id,'0',1,limits);
  assert.match(why(),/Luxgrenze · Test · input_number.limit · 0 lx/);
  change(id,'unavailable',2);
  assert.doesNotMatch(why(),/limit · (35|0) lx/);
});
