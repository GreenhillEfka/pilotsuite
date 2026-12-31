'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const web='../pilotsuite/web/';
const helper='input_number.minutes',anchor='binary_sensor.local',target='light.local';
async function fixture({state='5',unit='min',min=0,max=60,step=1,partial=false,external={}}={}){
  const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
  const controls=await import(web+'ha-zone-controls.mjs');
  const labels=['habitus_zone','room'].map(label_id=>({label_id,name:'Raum'})),entities=[],states=[];
  function add(entity_id,state,attributes={}){
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,labels:entity_id===anchor?['habitus_zone','room']:['room'],hidden_by:null,disabled_by:null});
    states.push({entity_id,state,attributes:{friendly_name:'Gleich',...attributes}});
  }
  add(anchor,'off',{device_class:'occupancy'});add(target,'on');
  add(helper,state,{unit_of_measurement:unit,min,max,step});
  add('input_number.other','11',{unit_of_measurement:'min',min:0,max:60,step:1});
  const programs={};
  for(const [id,on,mode] of [['a','on','left'],['b','off','entered'],['c','unknown','external'],['d','on','bare']]){
    const entity='automation.'+id;add(entity,on);
    const trigger={kind:'trigger',label:'state',entity:anchor,references:[anchor,helper]};
    const managed=['left','entered'].includes(mode);
    if(managed)Object.assign(trigger,{helper,from:mode==='left'?'on':'off',to:mode==='left'?'off':'on'});
    if(mode==='external')Object.assign(trigger,{declared:{role:'duration',helper}},external);
    programs[entity]={managed,revision:id.repeat(64),partial,steps:[trigger,
      {kind:'action',label:'light.turn_off',entity:target,references:[target]}],edges:[[0,1]]};
  }
  const {zones:[zone]}=prepareHaZones({labels,entities,areas:[],devices:[],states,programs},'S1');
  const view=controls.zoneFacts(zone),row=zone.input.deviceContent.entity_metadata.find(r=>r.entity_id===helper);
  return {zone,view,row,...controls,scenario:()=>controls.helperScenario(zone,view,row)};
}

test('Exakte Dauerbindung statt Namens- oder Minutenvergleich, nur nachgewiesene Wechselrichtung',async()=>{
  const {zone,view,scenario}=await fixture(),before=JSON.stringify(zone.input);
  const x=scenario();assert.equal(x.minutes,5);
  assert.deepEqual(x.variants.map(v=>[v.delta,v.minutes,v.valid]),[[-2,3,true],[-1,4,true],[1,6,true],[2,7,true]]);
  assert.deepEqual(x.bindings.map(b=>[b.rule.id,b.when,b.rule.state]),[
    ['automation.a','left','on'],['automation.b','entered','off'],['automation.c',null,null]]);
  assert.equal(view.rules.length,4);assert.equal(JSON.stringify(zone.input),before);
});

test('Keine Vorabsimulation bei fehlender Bindung, falscher Revision, fremder Zeile oder nicht gemeldetem Minutenwert',async()=>{
  for(const args of [{state:'unknown'},{state:'unavailable'},{state:'1.5'},{state:'1441',max:1500},
    {unit:'s'},{step:0},{min:6},{partial:true}])assert.equal((await fixture(args)).scenario(),null);
  const {zone,view,row,helperScenario,scenario}=await fixture();
  assert.equal(helperScenario(zone,view,{...row}),null);
  view.rules[0].revision='e'.repeat(64);
  view.rules[1].program.parameters[0].helper='input_number.other';
  view.rules[2].program.parameters[0].node='n1';
  assert.equal(scenario(),null);
  const stale=await fixture();stale.zone.scope.snapshot_id='S2';assert.equal(stale.scenario(),null);
});

test('Explizite Zustandsrichtung einer externen Regel gilt auch im Entwurf und im Diagramm',async()=>{
  for(const [external,when,caption] of [[{from:'on',to:'off'},'left','Ein → Aus'],
    [{from:'off',to:'on'},'entered','Aus → Ein'],[{to:'off'},null,null],[{from:'on',to:'on'},null,null]]){
    const {scenario}=await fixture({external});
    const bound=scenario().bindings.find(b=>b.rule.id==='automation.c');
    assert.equal(bound.when,when);
    assert.equal(bound.rule.managed,false);
    assert.equal(bound.rule.program.recipe,null);
    const label=bound.rule.program.graph.nodes[0].label;
    if(caption)assert.ok(label.includes(caption));
    else assert.doesNotMatch(label,/Ein → Aus|Aus → Ein/);
  }
});

test('Exakte Abstände ab Ist, Grenzen und native Schrittweite ohne Klemmen oder Ersatz',async()=>{
  for(const [args,want] of [[{state:'0'},[1,2]],[{state:'1440',max:1500},[1438,1439]],
    [{min:1,max:6,step:2},[3]],[{min:0.2,step:0.3},[]],[{step:0.1},[3,4,6,7]]]){
    const x=(await fixture(args)).scenario();
    assert.deepEqual(x.variants.filter(v=>v.valid).map(v=>v.minutes),want);
  }
});

function render({zone,view,showZoneControls},id=helper,index=0){
  const doc={getElementById:()=>null,createElement:tag=>({
    tag,dataset:{},ownerDocument:doc,children:[],textContent:'',isConnected:true,
    replaceChildren(){this.children=[];},append(el){this.children.push(el);},setAttribute(key,v){this[key]=v;},
    get valueAsNumber(){return Number(this.value);},checkValidity(){return this.valueAsNumber>=+this.min&&this.valueAsNumber<=+this.max;}
  })};
  const host=doc.createElement('main'),calls=[];
  let active=true;
  showZoneControls({host,zones:[zone],zone,facts:new Map([[zone,view]]),labels:new Map(),
    preferences:{defaults:new Map(),module:'rules'},current:()=>active,format:v=>v.state+' '+v.unit,
    actions:{openEntity:(...args)=>calls.push(args)}});
  const all=n=>[n,...n.children.flatMap(all)];
  const editor=all(host).filter(n=>n.dataset.ruleHelperId===id)[index];
  const nodes=all(editor);
  return {calls,nodes,input:nodes.find(n=>n.tag==='input'),
    button:label=>nodes.find(n=>n.tag==='button'&&n.textContent===label),expire:()=>{active=false;}};
}

test('Bloße Erwähnung zeigt den Helfer, aber keine Vorabsimulation für die fremde Regel',async()=>{
  const f=await fixture(),ui=render(f,helper,3);
  assert.match(ui.nodes.map(n=>n.textContent).join(' '),/input_number\.minutes/);
  assert.doesNotMatch(ui.nodes.map(n=>n.textContent).join(' '),/Vorabsimulation/);
  assert.equal(ui.button('+1 min → 6 min'),undefined);
  assert.deepEqual(ui.calls,[]);
});

test('Varianten setzen ausschließlich das bestehende lokale Feld. Prüfen bleibt ein eigener bewusster Schritt',async()=>{
  const f=await fixture(),ui=render(f),text=ui.nodes.map(n=>n.textContent).join(' ');
  assert.match(text,/Vorabsimulation/);assert.match(text,/Ist 5 min/);assert.match(text,/0 bis 60/);
  assert.match(text,/automation\.a.*Nachlauf/);assert.match(text,/automation\.b.*[Dd]eaktiviert/);
  assert.match(text,/automation\.c.*Richtung offen/);assert.doesNotMatch(text,/automation\.d/);
  const check=ui.button('Helferwert prüfen');assert(check.disabled);
  ui.button('+2 min → 7 min').onclick();assert.equal(ui.input.value,'7');
  ui.button('−1 min → 4 min').onclick();assert.equal(ui.input.value,'4');
  assert.equal(f.view.helpers.get(f.row).numeric,5);
  assert.equal(check.disabled,false);assert.deepEqual(ui.calls,[]);
  check.onclick();assert.equal(ui.calls.length,1);
  const [row,,button,action,data]=ui.calls[0];
  assert.strictEqual(row,f.row);assert.strictEqual(button,check);
  assert.equal(action,'input_number.set_value');assert.deepEqual(data,{value:4});
  ui.expire();ui.button('+1 min → 6 min').onclick();
  assert.equal(ui.input.value,'4');assert.equal(ui.calls.length,1);
});

test('Ein veralteter Messbeleg oder ein anderer Graph darf keine passende Simulationsgrundlage vortäuschen',async()=>{
  const f=await fixture(),original=f.view.helpers.get(f.row);
  f.view.helpers.set(f.row,{...original,state:'unknown'});assert.equal(f.scenario(),null);
  f.view.helpers.set(f.row,original);
  f.view.rules[0].program.graph.scope={...f.zone.scope,snapshot_id:'alt'};
  f.view.rules[1].program.recipe.helpers.duration='input_number.other';
  f.view.rules[2].program.graph.nodes[0].member_ids=['registry:fremd',f.row.member_id];
  assert.equal(f.scenario(),null);
  const ui=render(f);
  assert(!ui.nodes.some(n=>n.textContent.includes('Vorabsimulation')));
  assert.equal(ui.input.value,'5');assert(ui.button('Helferwert prüfen').disabled);
});

test('Nicht darstellbare Schritte bleiben gesperrt. Kein automatischer Grenzwert und kein Prüfen beim Klicken',async()=>{
  const ui=render(await fixture({min:1,max:6,step:2}));
  for(const label of ['−1 min → Schrittweite passt nicht','+2 min → außerhalb des Bereichs']){
    const b=ui.button(label);assert(b.disabled);b.onclick();
    assert.equal(ui.input.value,'5');assert(ui.button('Helferwert prüfen').disabled);
  }
  ui.button('−2 min → 3 min').onclick();
  assert.equal(ui.input.value,'3');assert.equal(ui.calls.length,0);
});

const tid='timer.local';
async function idleFixture({state='idle',duration='0:05:00',attrs={},ref=tid}={}){
  const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
  const controls=await import(web+'ha-zone-controls.mjs');
  const labels=['habitus_zone','room'].map(label_id=>({label_id,name:'Raum'}));
  const eid='automation.local',ids=[anchor,tid,'timer.other',eid];
  const entities=ids.map((entity_id,i)=>({entity_id,id:String(i+1).repeat(32),
    labels:i?['room']:['room','habitus_zone'],hidden_by:null,disabled_by:null}));
  const states=ids.map((entity_id,i)=>({entity_id,state:i===1?state:i===2?'idle':'off',
    attributes:{friendly_name:'Gleich',...[{device_class:'occupancy'},{duration,...attrs},{duration:'0:19:00'},{}][i]}}));
  const programs={[eid]:{managed:false,revision:'a'.repeat(64),partial:true,blueprint_inputs:[ref],
    steps:[{kind:'trigger',label:'state',entity:anchor,references:[anchor]}],edges:[]}};
  const {zones:[zone]}=prepareHaZones({labels,entities,areas:[],devices:[],states,programs},'T1');
  return {zone,view:controls.zoneFacts(zone),...controls};
}
test('Lokale Blueprint-ID und gemeldete Ruhedauer, auch bei deaktivierter Automation. Rein passiver Vergleich',async()=>{
  const f=await idleFixture(),ui=render(f,tid),txt=ui.nodes.map(n=>n.textContent).join(' ');
  assert.deepEqual(new Set(f.zone.programs[0].moduleRoles),new Set(['presence','timer']));
  assert.match(txt,/Gemeldete Timer-Dauer im Ruhezustand · 5 min/);
  assert.match(txt,/−2 min → 3 min.*−1 min → 4 min.*\+1 min → 6 min.*\+2 min → 7 min/);
  assert.doesNotMatch(txt,/19 min|Helferwert prüfen|Restzeit/);
  assert(!ui.input);assert.deepEqual(ui.calls,[]);
  assert.equal(ui.nodes.filter(n=>n.tag==='button').length,1);
  const other=await idleFixture({ref:'timer.other'});
  assert(!other.view.helpers.has(other.zone.input.deviceContent.entity_metadata.find(r=>r.entity_id===tid)));
  assert.match(render(other,'timer.other').nodes.map(n=>n.textContent).join(' '),/Ruhezustand · 19 min/);
});
test('Keine Varianten aus fehlender Dauer, Sekunden, uneindeutigem oder laufendem Timer',async()=>{
  for(const opts of [{duration:null},{duration:'0:05:01'},{duration:'0:60:00'},{duration:'0:00:00'},
    {duration:'5'},{state:'active'},{state:'paused'},{state:'unknown'},{state:'unavailable'},
    {attrs:{remaining:'0:05:00'}},{attrs:{finishes_at:'late'}},{attrs:{restored:true}},{attrs:{assumed_state:true}}]){
    const f=await idleFixture(opts);
    assert(!render(f,tid).nodes.some(n=>n.textContent.includes('Ruhezustand')),JSON.stringify(opts));
  }
  const short=render(await idleFixture({duration:'0:01:00'}),tid);
  assert.doesNotMatch(short.nodes.map(n=>n.textContent).join(' '),/→ (?:0|−1|-1) min/);
});
test('Stunden und Minuten der Meldung, keine Übernahme aus einem früheren Regelkontext',async()=>{
  const f=await idleFixture({duration:'1:07:00'});
  const text=()=>render(f,tid).nodes.map(n=>n.textContent).join(' ');
  assert.match(text(),/Ruhezustand · 67 min/);
  f.view.rules[0].program.graph.scope={...f.zone.scope,snapshot_id:'vorher'};
  assert.doesNotMatch(text(),/Ruhezustand/);
});
