'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const web='../pilotsuite/web/';
const helper='input_number.minutes',anchor='binary_sensor.local',target='light.local';
async function fixture({state='5',unit='min',min=0,max=60,step=1,partial=false,external={},endAction='light.turn_off',secondLight=false}={}){
  const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
  const controls=await import(web+'ha-zone-controls.mjs');
  const labels=['habitus_zone','room'].map(label_id=>({label_id,name:'Raum'})),entities=[],states=[];
  function add(entity_id,state,attributes={}){
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,labels:entity_id===anchor?['habitus_zone','room']:['room'],hidden_by:null,disabled_by:null});
    states.push({entity_id,state,last_updated:'2026-12-20T10:00:00Z',attributes:{friendly_name:'Gleich',...attributes}});
  }
  add(anchor,'off',{device_class:'occupancy'});add(target,'on');
  add(helper,state,{unit_of_measurement:unit,min,max,step});
  add('input_number.other','11',{unit_of_measurement:'min',min:0,max:60,step:1});
  if(secondLight)add('light.peer','off');
  const programs={};
  for(const [id,on,mode] of [['a','on','left'],['b','off','entered'],['c','unknown','external'],['d','on','bare']]){
    const entity='automation.'+id;add(entity,on);
    const trigger={kind:'trigger',label:'state',entity:anchor,references:[anchor,helper]};
    const managed=['left','entered'].includes(mode);
    if(managed)Object.assign(trigger,{helper,from:mode==='left'?'on':'off',to:mode==='left'?'off':'on'});
    if(mode==='external')Object.assign(trigger,{declared:{role:'duration',helper}},external);
    programs[entity]={managed,revision:id.repeat(64),partial,steps:[trigger,
      {kind:'action',label:mode==='left'?endAction:'light.turn_off',entity:target,references:[target]}],edges:[[0,1]]};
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

function render({zone,view,showZoneControls},id=helper,index=0,navigation={}){
  const doc={getElementById:()=>null,createElement:tag=>({
    tag,dataset:{},ownerDocument:doc,children:[],textContent:'',isConnected:true,
    addEventListener(type,fn){this['on'+type]=fn;},
    replaceChildren(){this.children=[];},append(el){this.children.push(el);},setAttribute(key,v){this[key]=v;},
    get valueAsNumber(){return Number(this.value);},checkValidity(){return this.valueAsNumber>=+this.min&&this.valueAsNumber<=+this.max;}
  })};
  const host=doc.createElement('main'),calls=[];
  let active=true;
  showZoneControls({...navigation,host,zones:[zone],zone,facts:new Map([[zone,view]]),labels:new Map(),
    preferences:{defaults:new Map(),module:'rules'},current:()=>active,format:v=>v.state+' '+v.unit,
    actions:{openEntity:(...args)=>calls.push(args)}});
  const all=n=>[n,...n.children.flatMap(all)];
  const editors=all(host).filter(n=>n.dataset.ruleHelperId===id),editor=editors[index];
  return {calls,editors,editor,get nodes(){return all(editor);},input:all(editor).find(n=>n.tag==='input'),
    button:label=>all(editor).find(n=>n.tag==='button'&&n.textContent===label),expire:()=>{active=false;}};
}

function reading(f,ui,n){
  const member=f.view.helpers.get(f.row);
  const detail=typeof n==='number'?{state:String(n),numeric:n,unit:'min',text:n+' min'}:
    {state:n,text:n==='unknown'?'Unbekannt':'Nicht verfügbar'};
  Object.assign(member,{state:detail.state,numeric:detail.numeric,unit:detail.unit});
  assert.equal(ui.editor.dataset.liveHelper,f.row.member_id);
  ui.editor['onps-reading']({target:ui.editor,detail});
}

test('Geänderter Istwert lässt offenen Entwurf unberührt, Verwerfen nimmt den letzten Bericht',async()=>{
  const f=await fixture(),ui=render(f),check=ui.button('Helferwert prüfen');
  const definition=JSON.stringify(f.view.rules[0].program.parameters);
  ui.editor.open=true;ui.input.value='15';ui.input.oninput();
  reading(f,ui,5);assert(!check.disabled);
  reading(f,ui,7);reading(f,ui,7);
  assert.equal(ui.input.value,'15');assert(ui.editor.open);
  const text=ui.nodes.map(n=>n.textContent).join(' ');
  assert.match(text,/Gemeldet · 7 min/);assert.match(text,/Dauer.*input_number\.minutes/);
  assert.match(text,/Ist 7 min/);assert.match(text,/Entwurf/);assert.match(text,/Konflikt/);
  assert(!ui.button('−2 min → 3 min'));
  for(const label of ['−2 min → 5 min','−1 min → 6 min','+1 min → 8 min','+2 min → 9 min'])
    assert(ui.button(label));
  assert(check.disabled);check.onclick();assert.deepEqual(ui.calls,[]);
  ui.button('Entwurf verwerfen').onclick();
  assert.equal(ui.input.value,'7');assert(check.disabled);
  assert.equal(JSON.stringify(f.view.rules[0].program.parameters),definition);
  assert.deepEqual(ui.calls,[]);
});

test('Null bleibt gültig. Fehlende Berichte blockieren Entwurf und Simulation bis zur Rückkehr',async()=>{
  const f=await fixture(),ui=render(f),check=ui.button('Helferwert prüfen');
  reading(f,ui,0);
  assert.equal(ui.input.value,'0');assert(check.disabled);
  assert(ui.button('−1 min → außerhalb des Bereichs').disabled);
  ui.button('+1 min → 1 min').onclick();assert(!check.disabled);
  for(const unavailable of ['unknown','unavailable']){
    reading(f,ui,unavailable);
    const text=ui.nodes.map(n=>n.textContent).join(' ');
    assert.match(text,unavailable==='unknown'?/Unbekannt/:/Nicht verfügbar/);
    assert.doesNotMatch(text,/Ist 0 min|Vorabsimulation/);
    assert.equal(ui.input.value,'1');assert(ui.input.disabled);assert(check.disabled);
    check.onclick();assert.deepEqual(ui.calls,[]);
  }
  reading(f,ui,7);assert(!ui.input.disabled);assert(check.disabled);
  assert.equal(ui.input.value,'1');ui.button('Entwurf verwerfen').onclick();
  assert.equal(ui.input.value,'7');assert.deepEqual(ui.calls,[]);
});

test('Eine neue Meldung beendet die bisherige Prüfung, ohne neue Prüfung oder Übernahme auszulösen',async()=>{
  const f=await fixture(),ui=render(f);
  ui.input.value='15';ui.input.oninput();ui.button('Helferwert prüfen').onclick();
  const current=ui.calls[0][1];assert(current());
  reading(f,ui,7);assert(!current());assert.equal(ui.calls.length,1);
  ui.input.value='14';ui.input.oninput();
  ui.button('Helferwert prüfen').onclick();
  assert.equal(ui.calls.length,2);assert.equal(ui.calls[1][5].state,'7');
  assert.deepEqual(ui.calls[1][4],{value:14});
  ui.expire();reading(f,ui,3);
  assert.equal(ui.input.value,'14');assert.equal(ui.calls.length,2);
});

test('Mehrere Regeln teilen die aktuelle Meldung, nicht ihre lokalen Entwürfe',async()=>{
  const f=await fixture(),ui=render(f);
  const second=ui.editors[1],all=n=>[n,...n.children.flatMap(all)];
  ui.input.value='15';ui.input.oninput();
  reading(f,ui,7);reading(f,{editor:second},7);
  assert.equal(ui.input.value,'15');
  assert.equal(all(second).find(n=>n.tag==='input').value,'7');
  assert(!all(second).some(n=>n.textContent.includes('Konflikt')));
  assert(all(second).some(n=>n.textContent==='+2 min → 9 min'));
  assert.deepEqual(ui.calls,[]);
});

test('Bei ursprünglich fehlenden Grenzen bleibt eine neue Zahlenmeldung rein informativ',async()=>{
  const f=await fixture({state:'unavailable'}),ui=render(f);
  reading(f,ui,0);
  assert.match(ui.nodes.find(n=>n.tag==='summary').textContent,/Gemeldet · 0 min/);
  assert(!ui.nodes.some(n=>n.tag==='input'||n.textContent==='Helferwert prüfen'));
  assert.deepEqual(ui.calls,[]);
});

test('Erneut geöffnete Helferansicht nach Meldungsausfall verwendet nur bestätigte Grenzen und Einheit',async()=>{
  const {acceptReadings}=await import(web+'ha-zone-data.mjs');
  const f=await fixture(),{row,zone}=f;
  const send=(state,seconds,attributes={})=>acceptReadings([zone],[{
    member_id:row.member_id,entity_id:row.entity_id,device_id:null,state,attributes,
    last_updated:'2026-12-20T10:00:0'+seconds+'Z'
  }]);
  assert.equal(send('unknown',1).size,1);
  const ui=render(f);
  assert(ui.input?.disabled);assert.equal(ui.input.value,'');
  const limits={min:0,max:60,step:1,unit_of_measurement:'min'};
  assert.equal(send('7',2,{...limits,unit_of_measurement:'lx'}).size,0);
  const report=send('7',3,limits).get(row.member_id);
  assert.equal(report.numeric,7);
  ui.editor['onps-reading']({target:ui.editor,detail:{...report,text:'7 min'}});
  assert.equal(ui.input.value,'7');assert(!ui.input.disabled);
  assert(ui.button('+1 min → 8 min'));assert.deepEqual(ui.calls,[]);
});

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
  assert.match(text,/automation\.c.*Richtung offen/);
  const impact=ui.nodes.find(n=>n.dataset.helperImpact!==undefined),simulation=ui.nodes.find(n=>n.dataset.helperSimulation!==undefined);
  assert.match(impact.children.map(n=>n.textContent).join(' '),/automation\.d.*Bezug allein belegt weder Rolle noch Lauf/);
  assert.doesNotMatch(simulation.children.flatMap(n=>[n.textContent,...n.children.map(c=>c.textContent)]).join(' '),/automation\.d/);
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

const sample={
  status:'insights',mode:'habitus',complete:false,coverage:'limited',start_us:0,end_us:900e6,
  first_common_us:0,streams:2,starts:2,with_light:1,reference:0,eligible:0,omitted:0,
  timeline:[[20e6,'presence','off'],[330e6,'presence','on'],[350e6,'presence','off'],
    [360e6,'light','on'],[780e6,'presence','on']],return_seconds:[310,430]
};
async function compareLight(t,f,report=sample,fromHelper=false){
  const {bindInsights}=await import(web+'ha-insights.mjs');
  const {zone,view}=f,light=zone.input.deviceContent.entity_metadata.find(m=>m.entity_id===target);
  const doc={getElementById:id=>id==='ps-insights'?panel:null,createElement:tag=>({
    tag,ownerDocument:doc,children:[],textContent:'',isConnected:true,
    replaceChildren(){this.children=[];},append(el){this.children.push(el);},setAttribute(key,v){this[key]=v;},
    removeAttribute(key){delete this[key];},get valueAsNumber(){return Number(this.value);},checkValidity(){return true;}
  })};
  const panel=doc.createElement('details'),all=n=>[n,...n.children.flatMap(all)],rows=()=>all(panel);
  const requests=[],evidence=new Map();
  let lookups=0;
  const mock=t.mock.method(globalThis,'fetch',async(url,options)=>{
    requests.push([url,JSON.parse(options.body)]);
    return {ok:true,json:async()=>report};
  });
  try{
    const eligible=zone.input.deviceContent.entity_metadata.filter(row=>row.domain==='light').map(row=>row.member_id);
    const insights=bindInsights(doc,{layout_ref:'scope',zones:[zone],eligible},zone,()=>true,
      assert.fail,assert.fail,(mode,text)=>evidence.set(mode,text),selected=>{
        lookups++;return f.lightAfterrun(zone,view,selected);
      });
    assert.deepEqual(requests,[]);
    const select=rows().find(n=>n.tag==='select');
    const go=rows().find(n=>n.textContent==='Präsenz und Licht vergleichen');
    let editor,origin,focus;
    if(fromHelper){
      assert.equal(eligible.length,2);
      const visit=el=>{focus=el;return true;};
      editor=render(f,helper,0,{insights,visit});
      editor.input.value='9';editor.input.oninput();
      origin=editor.button('Mit Präsenzverlauf vergleichen');
      assert.ok(origin&&!origin.hidden);
      origin.onclick();
      assert.equal(panel.open,true);
      assert.equal(select.value,light.member_id);
      assert.equal(focus,go);
      assert.deepEqual(requests,[]);
    }else{
      panel.open=true;
      select.value=light.member_id;select.onchange();
    }
    await go.onclick();
    if(fromHelper){
      assert.match(evidence.get('habitus'),/gemeldet 7 min · automation\.a/);
      rows().find(n=>n.textContent==='Zurück zum Nachlaufhelfer').onclick();
      assert.equal(focus,origin);
      assert.equal(panel.open,false);
      assert.equal(editor.input.value,'9');
      assert.equal(evidence.get('habitus'),'');
      assert.deepEqual(editor.calls,[]);
    }
    return {rows,requests,clear(){select.value='';select.onchange();},light,
      get evidence(){return evidence.get('habitus');},get lookups(){return lookups;},
      text:()=>rows().map(n=>n.textContent).join(' ')};
  }finally{mock.mock.restore();}
}
test('Nachlaufhelfer öffnet exakt die lokale Lampe, vergleicht nur den Istwert und erhält den Entwurf',async t=>{
  const ui=await compareLight(t,await fixture({state:'7',secondLight:true}),sample,true);
  assert.deepEqual(ui.requests,[['./insights',{ref:'scope',mode:'habitus',members:[ui.light.member_id]}]]);
});

test('Neue Meldung bestätigt nur den passenden Vergleich, unbekannter Istwert sperrt den Sprung',async()=>{
  const f=await fixture({state:'7'});
  const light=f.view.groups.light.find(e=>e.row.entity_id===target);
  const chosen=[],insights={lights:[{id:light.row.member_id,zone:f.zone.scope.zone_id}],
    openAfterrun:id=>chosen.push(id)};
  const ui=render(f,helper,0,{insights});
  const jump=ui.button('Mit Präsenzverlauf vergleichen');
  reading(f,ui,'unavailable');
  assert.equal(jump.hidden,true);
  jump.onclick();
  assert.deepEqual(chosen,[]);
  reading(f,ui,9);
  assert.equal(jump.hidden,false);
  assert.equal(ui.button('Mit Präsenzverlauf vergleichen'),jump);
  jump.onclick();
  assert.deepEqual(chosen,[light.row.member_id]);
  assert.deepEqual(ui.calls,[]);
});

test('Kein Verlaufssprung aus einer anderen Regel, für fremde Lichter oder ohne sichere Ausschaltbindung',async()=>{
  for(const [options,index,missing] of [[{},1,false],[{},0,true],[{endAction:'light.toggle'},0,false],
       [{endAction:'light.turn_on'},0,false],[{partial:true},0,false],[{state:'unknown'},0,false]]){
    const f=await fixture(options);
    const id=f.view.groups.light.find(e=>e.row.entity_id===target).row.member_id;
    const insights={lights:[{id,zone:missing?'foreign':f.zone.scope.zone_id}],openAfterrun:assert.fail};
    const ui=render(f,helper,index,{insights,visit:assert.fail});
    const jump=ui.button('Mit Präsenzverlauf vergleichen');
    assert(!jump||jump.hidden);
    assert.deepEqual(ui.calls,[]);
  }
});

test('Nur die beobachtete Lichtfolge ergänzt den Präsenzvergleich in Habitus und Styx',async t=>{
  const f=await fixture({state:'5'}),times=[100e6,400e6,430e6,440e6];
  const timeline=[[times[0],'presence','off'],[times[1],'light','off'],[times[2],'presence','on'],[times[3],'light','on']];
  const base={...sample,starts:1,return_seconds:[330],timeline};
  const positive={...base,last_light_return_us:times};
  const extra=Array.from({length:62},(_,i)=>[(441+i)*1e6,'light',i%2?'on':'off']);
  const date=new Date(100e3).toLocaleString('de-DE');
  for(const r of [positive,{...positive,omitted:6,timeline:extra.slice(2)},
       {...positive,omitted:2,timeline:[...timeline.slice(2),...extra.slice(0,58)]}]){
    const ui=await compareLight(t,f,r);
    const line=ui.rows().find(n=>n.textContent.startsWith('Letzte beobachtete Folge'))?.textContent;
    assert.ok(line&&line.includes(date)&&ui.evidence.includes(line));
    assert.match(ui.text(),/Ein beobachteter Aus–Ein-Abstand der Zonenpräsenz/);
    assert.match(ui.text(),/5 Min\. · 0 von 1 · Rückkehr nach Ablauf/);
    assert.match(ui.text(),/6 Min\. · 1 von 1 · Rückkehr vor Ablauf/);
    assert.match(line,/5 min 30 s.*10 s.*40 s.*Ursache offen/);
    assert.match(ui.evidence,/5 min 0\/1, 6 min 1\/1, 7 min 1\/1/);
    assert.equal(ui.requests.length,1);
    ui.clear();assert.equal(ui.evidence,'');
  }
  // Legacy payloads, initially off, continuously on, missing and simultaneous reports.
  for(const r of [base,{...base,timeline:timeline.filter((_,i)=>i!==1)},
       {...base,with_light:0,timeline:[timeline[0],timeline[2]]},
       ...[410e6,430e6].map(at=>({...base,coverage:'gaps',starts:0,with_light:0,return_seconds:[],
         timeline:[...timeline.slice(0,2),[at,'gap',null]]}))]){
    const ui=await compareLight(t,f,r);
    assert.doesNotMatch(ui.text()+ui.evidence,/Letzte beobachtete Folge/);
    assert.match(ui.evidence,/Fenster mit Licht/);
    if(r.return_seconds.length)assert.match(ui.evidence,/5 min 0\/1, 6 min 1\/1/);
  }
});

test('Lichtfolge braucht vier passende, streng geordnete Meldungen im selben Zeitfenster',async()=>{
  const {validResult}=await import(web+'ha-insights.mjs');
  const times=[100e6,400e6,430e6,440e6];
  const timeline=[[times[0],'presence','off'],[times[1],'light','off'],[times[2],'presence','on'],[times[3],'light','on']];
  const report={...sample,starts:1,return_seconds:[330],timeline,last_light_return_us:times};
  const valid=patch=>validResult({...report,...patch},'habitus',[{id:'local'}]);
  assert.equal(valid({}),true);
  for(const last_light_return_us of [null,{},[],times.slice(1),[...times,450e6],
       [100e6,430e6,430e6,440e6],[100e6,400e6,430e6,901e6],[100e6,400e6+.5,430e6,440e6]])
    assert.equal(valid({last_light_return_us}),false);
  for(const patch of [{first_common_us:100e6},{return_seconds:[329]},{timeline:[]},
      {timeline:timeline.slice(1)},{timeline:timeline.slice(0,3)},
      {timeline:[timeline[0],[400e6,'light','on'],...timeline.slice(2)]},
      {timeline:[...timeline.slice(0,2),[410e6,'gap',null],...timeline.slice(2)]},
      {timeline:[...timeline,...timeline.map(([t,k,v])=>[t+400e6,k,v])],return_seconds:[330,330]}])
    assert.equal(valid(patch),false);
});

test('Genau am Ablauf bleibt die Reihenfolge offen, im Modul, freien Vergleich und Styx',async t=>{
  const f=await fixture({state:'5'});
  const report={...sample,starts:3,reference:0,with_light:0,return_seconds:[239.999999,240,240.000001],
    timeline:[[1e6,'presence','off'],[241e6-1,'presence','on'],[250e6,'presence','off'],
      [490e6,'presence','on'],[500e6,'presence','off'],[740e6+1,'presence','on']]};
  const ui=await compareLight(t,f,report),context=ui.evidence;
  assert.match(ui.text(),/4 Min\. · 1 von 3 Abständen · 1 genau an der Grenze/);
  assert.match(context,/4 min 1\/3 \(1 genau an der Grenze\)/);
  assert.match(context,/5 min 3\/3/);
  assert.match(context,/Reihenfolge am Grenzwert offen/);
  assert.doesNotMatch(ui.rows().find(n=>n.tag==='li'&&n.textContent.startsWith('4 Min.')).textContent,/mehr vor Ablauf|weniger vor Ablauf|gleich viele vor Ablauf/);
  const input=ui.rows().find(n=>n.type==='number');
  input.value='4';input.oninput();
  assert.match(ui.text(),/4 Min\. · 1 von 3 Abständen · Vergleichswert · 1 genau an der Grenze/);
  assert.equal(ui.evidence,context);
  assert.equal(ui.requests.length,1);
});

test('Gebundener 7-min-Nachlauf und freie Rechnung nutzen dieselben beiden Rückkehrabstände',async t=>{
  const f=await fixture({state:'7'}),before=JSON.stringify(f.zone.input);
  const ui=await compareLight(t,f);
  assert.match(ui.text(),/automation\.a.*input_number\.minutes.*7 min/);
  assert.doesNotMatch(ui.text(),/automation\.[bcd]/);
  const lines=()=>ui.rows().filter(n=>n.tag==='li'&&n.textContent.includes('Abständen')).map(n=>n.textContent);
  assert.deepEqual(lines().map(s=>s.split(' Abständen')[0]),[0,1,1,2,2].map((n,i)=>(5+i)+' Min. · '+n+' von 2'));
  assert.match(lines()[2],/gemeldet/);
  assert.match(lines()[0],/1 weniger vor Ablauf/);
  assert.match(lines()[1],/gleich viele vor Ablauf/);
  assert.match(lines()[3],/1 mehr vor Ablauf/);
  for(const value of [ui.text(),ui.evidence])assert.match(value,/Ein vorgelagerter Timer lässt sich damit nicht bewerten/);
  const context=ui.evidence;
  assert.ok(context.includes(ui.rows().find(n=>n.getAttribute?.('role')==='status'||n.role==='status').textContent));
  assert.match(context,/Nachlauf beim Vergleich · input_number\.minutes · gemeldet 7 min · automation\.a \(aktiviert\)/);
  assert.match(context,/Hypothetisch ab Freimeldung für die Präsenzabstände · 5 min 0\/2, 6 min 1\/2, 7 min 1\/2, 8 min 2\/2, 9 min 2\/2\. Keine Wirkung belegt\.$/);
  assert.equal(ui.lookups,1);
  const input=ui.rows().find(n=>n.type==='number');
  input.value='6';input.oninput();
  assert.ok(lines().some(s=>s.startsWith('6 Min. · 1 von 2')&&s.includes('Vergleichswert')));
  assert.equal(ui.evidence,context);
  assert.equal(JSON.stringify(f.zone.input),before);
  ui.clear();assert.doesNotMatch(ui.text(),/input_number|Nachlauf vergleichen/);
  assert.equal(ui.evidence,'');
  assert.deepEqual(ui.requests,[['./insights',{ref:'scope',mode:'habitus',members:[ui.light.member_id]}]]);
});
test('Livewechsel von 7 auf 9 min lässt Habitus und Styx ausdrücklich beim Vergleichswert',async t=>{
  const {acceptReadings}=await import(web+'ha-zone-data.mjs');
  const f=await fixture({state:'7'}),{row,zone}=f,ui=await compareLight(t,f);
  const old=ui.evidence;
  const updated=acceptReadings([zone],[{member_id:row.member_id,entity_id:helper,device_id:null,state:'9',
    attributes:{min:0,max:60,step:1,unit_of_measurement:'min'},last_updated:'2026-12-20T10:00:01Z'}]);
  assert.equal(updated.get(row.member_id).numeric,9);
  assert.equal(f.scenario().minutes,9);
  assert.match(ui.text(),/input_number\.minutes · beim Vergleich gemeldet 7 min/);
  assert.match(ui.text(),/7 Min\. · 1 von 2 Abständen · beim Vergleich gemeldeter Wert/);
  assert.equal(ui.evidence,old);
  assert.match(old,/Nachlauf beim Vergleich · input_number\.minutes · gemeldet 7 min/);
  assert.equal(ui.lookups,1);assert.equal(ui.requests.length,1);
  const fresh=await compareLight(t,f);
  assert.match(fresh.text(),/input_number\.minutes · beim Vergleich gemeldet 9 min/);
  assert.match(fresh.evidence,/Nachlauf beim Vergleich · input_number\.minutes · gemeldet 9 min/);
});
test('Freimeldung mit Einschalten oder Umschalten behält den freien Vergleich ohne Nachlaufbindung',async t=>{
  const {standardReview}=await import(web+'ha-zone-data.mjs');
  for(const endAction of ['light.turn_on','light.toggle']){
    const f=await fixture({state:'7',endAction}),{program}=f.view.rules[0];
    const review=standardReview(f.zone,program);
    if(endAction==='light.turn_on')assert.equal(review.bound[0].helper,helper);
    else assert.equal(review,null);
    const ui=await compareLight(t,f);
    assert.doesNotMatch(ui.text(),/input_number|automation\./);
    assert.match(ui.text(),/Vergleichswert in Minuten/);
    const input=ui.rows().find(n=>n.type==='number');
    input.value='6';input.oninput();
    assert.match(ui.text(),/6 Min\. · 1 von 2 Abständen · Vergleichswert/);
    assert.doesNotMatch(ui.evidence,/Nachlauf|input_number|automation\.|Hypothetisch/);
    assert.equal(ui.requests.length,1);
  }
});
test('Nur der eindeutige typisierte Ausschaltaufruf zählt, auch bei einer externen Regel',async t=>{
  const args={state:'7',endAction:'light.turn_on',external:{from:'on',to:'off'}};
  const f=await fixture(args),rule=f.view.rules.find(r=>r.id==='automation.c');
  assert.equal(rule.program.recipe,null);
  const ui=await compareLight(t,f);
  assert.match(ui.evidence,/gemeldet 7 min · automation\.c/);
  assert.doesNotMatch(ui.text(),/automation\.a/);
  for(const modify of [p=>p.moduleSteps=null,p=>p.moduleSteps.pop(),p=>p.moduleSteps.at(-1).primary='foreign',
    p=>p.moduleSteps.at(-1).ids.push('extra'),p=>p.moduleSteps.at(-1).operation='light.turn_on']){
    const x=await fixture(args);
    modify(x.view.rules.find(r=>r.id==='automation.c').program);
    const unbound=await compareLight(t,x);
    assert.doesNotMatch(unbound.evidence,/Nachlauf/);
    assert.match(unbound.text(),/Vergleichswert in Minuten/);
  }
});
test('Nur zulässige Schritte des gemeldeten Helfers, keine Zuordnung bei mehrdeutigem Bezug oder Lücken',async t=>{
  const ui=await compareLight(t,await fixture({state:'7',min:5,max:9,step:2}));
  assert.match(ui.text(),/5 Min\..*7 Min\..*9 Min\./);
  assert.doesNotMatch(ui.text(),/[68] Min\. ·/);
  assert.match(ui.evidence,/5 min 0\/2, 7 min 1\/2, 9 min 2\/2/);
  for(const [args,report] of [[{external:{from:'on',to:'off'}}],[{partial:true}],[{state:'unavailable'}],
    [{},{...sample,timeline:[[300e6,'gap',null]]}],
    [{},{...sample,coverage:'gaps'}],[{},{...sample,return_seconds:[]}]]){
    const negative=await compareLight(t,await fixture(args),report);
    assert.doesNotMatch(negative.text(),/input_number|automation\./);
    assert.doesNotMatch(negative.evidence,/Nachlauf|input_number|automation\.|Hypothetisch/);
    if(report?.return_seconds.length!==0)assert.match(negative.text(),/Vergleichswert in Minuten/);
  }
});
test('Styx zeigt beim Vergleich auch 0 min und übernimmt keine freiwillige Einschätzung',async t=>{
  const ui=await compareLight(t,await fixture({state:'0'}),{...sample,with_light:2});
  assert.match(ui.evidence,/gemeldet 0 min.*0 min 0\/2, 1 min 0\/2, 2 min 0\/2/);
  const line=ui.evidence,answer=ui.rows().find(n=>n.textContent==='Hilfreich');
  answer.onclick({currentTarget:answer});
  assert.match(ui.text(),/Deine Einschätzung · Hilfreich/);
  assert.equal(ui.evidence,line);
  assert.equal(ui.requests.length,1);
});
test('Kein Nachlauf aus Belegtmeldung, fremdem Licht, anderem Anker oder veralteter Regel',async()=>{
  const f=await fixture({state:'7'}),{zone,view}=f;
  const light={zone:zone.scope.zone_id,id:zone.input.deviceContent.entity_metadata.find(m=>m.entity_id===target).member_id};
  const check=(patch={},facts=view)=>f.lightAfterrun(zone,facts,{...light,...patch});
  assert.equal(check({zone:'other'}),null);
  assert.equal(check({id:'another'}),null);
  assert.equal(check({}, {...view,rules:view.rules.slice(1)}),null);
  for(const modify of [rule=>rule.revision='e'.repeat(64),rule=>rule.program.parameters[0].entity='binary_sensor.other',
    rule=>rule.program.graph.nodes.at(-1).member_id='another',rule=>rule.program.graph.scope={...zone.scope,snapshot_id:'S2'}]){
    const x=await fixture({state:'7'});modify(x.view.rules[0]);
    assert.equal(x.lightAfterrun(x.zone,x.view,light),null);
  }
});

function selectTimeModel(ui,minutes){
  const select=ui.rows().filter(n=>n.tag==='select')[1];
  assert.ok(select);
  const choice=String(minutes);
  assert.ok(select.children.some(option=>option.value===choice));
  select.value=choice;select.onchange();
  const text=ui.rows().find(n=>n.tag==='p'&&n.textContent.startsWith('Zeitmodell · '))?.textContent;
  assert.ok(text&&ui.evidence.endsWith(' '+text));
  return text;
}

test('Gebundene Auswahl zählt auf beiden Seiten dieselben Intervalle und summiert nur bis zur Rückkehr',async t=>{
  const f=await fixture({state:'7'}),before=JSON.stringify(f.zone.input);
  const ui=await compareLight(t,f,{...sample,with_light:2}),base=ui.evidence;
  assert.doesNotMatch(base,/Zeitmodell/);
  assert.match(base,/vorgefiltert oder verzögert/);
  // 310 s and 430 s. Totals at 5, 7 and 9 min are 600 s, 730 s and 740 s.
  assert.match(selectTimeModel(ui,5),/7 → 5 min.*1\/2 → 0\/2 \(−1\).*insgesamt −130 s/);
  assert.match(selectTimeModel(ui,6),/7 → 6 min.*1\/2 → 1\/2 \(0\).*insgesamt −60 s/);
  const text=selectTimeModel(ui,9);
  assert.match(text,/7 → 9 min.*1\/2 → 2\/2 \(\+1\).*insgesamt \+10 s.*Keine Lichtdauer oder Prognose/);
  assert.doesNotMatch(ui.evidence,/7 → 5 min|7 → 6 min/);
  const input=ui.rows().find(n=>n.type==='number');
  input.value='11';input.oninput();
  const yes=ui.rows().find(n=>n.textContent==='Hilfreich');
  yes.onclick({currentTarget:yes});
  assert.equal(ui.evidence,base+' '+text);
  const select=ui.rows().filter(n=>n.tag==='select')[1];
  select.value='';select.onchange();
  assert.equal(ui.evidence,base);
  selectTimeModel(ui,8);
  ui.clear();select.onchange();
  assert.equal(ui.evidence,'');
  assert.equal(ui.requests.length,1);
  assert.equal(JSON.stringify(f.zone.input),before);
});

test('Mikrosekunden vor und nach der Grenze bleiben erhalten. Gleichstand zählt gesondert',async t=>{
  const report={...sample,starts:3,with_light:0,return_seconds:[239.999999,240,240.000001],
    timeline:[[1e6,'presence','off'],[241e6-1,'presence','on'],[250e6,'presence','off'],
      [490e6,'presence','on'],[500e6,'presence','off'],[740e6+1,'presence','on']]};
  const up=await compareLight(t,await fixture({state:'4'}),report);
  assert.match(selectTimeModel(up,5),/1\/3 → 3\/3 \(\+2\).*Grenze 1 → 0.*offen.*insgesamt \+0,000001 s/);
  const down=await compareLight(t,await fixture({state:'5'}),report);
  assert.match(selectTimeModel(down,4),/3\/3 → 1\/3 \(−2\).*Grenze 0 → 1.*offen.*insgesamt −0,000001 s/);
  assert.match(selectTimeModel(down,6),/3\/3 → 3\/3 \(0\).*insgesamt 0 s/);
});

test('Null als Ausgang und als Variante. Nur gültige Werte des Minutenhelfers sind auswählbar',async t=>{
  const up=await compareLight(t,await fixture({state:'0',step:2}));
  const select=up.rows().filter(n=>n.tag==='select')[1];
  assert.deepEqual(select.children.map(o=>o.value),['','2']);
  assert.match(selectTimeModel(up,2),/0 → 2 min.*insgesamt \+240 s/);
  select.value='1';select.onchange();
  assert.doesNotMatch(up.text()+up.evidence,/Zeitmodell · /);
  const down=await compareLight(t,await fixture({state:'2',min:0,max:2,step:2}));
  assert.match(selectTimeModel(down,0),/2 → 0 min.*insgesamt −240 s/);
  for(const [args,report] of [[{state:'6',step:3}],[{state:'unknown'}],[{unit:'s'}],[{partial:true}],
      [{},{...sample,coverage:'gaps'}],[{},{...sample,timeline:[[300e6,'gap',null]]}],
      [{},{...sample,return_seconds:[]}],[{},{...sample,return_seconds:[239.9999999]}]]){
    const ui=await compareLight(t,await fixture(args),report);
    assert.equal(ui.rows().filter(n=>n.tag==='select').length,1);
    assert.doesNotMatch(ui.text()+ui.evidence,/Zeitmodell · /);
  }
});
