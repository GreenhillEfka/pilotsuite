'use strict';
// Integrated rule cards on a synthetic HA snapshot. The only transport is the
// injected queue below. No gateway, service invocation or real clock is needed.
const test=require('node:test');
const assert=require('node:assert/strict');
const web='../pilotsuite/web/';
const all=n=>[n,...n.children.flatMap(all)];
const find=(box,key)=>all(box).find(key);
const text=box=>all(box).map(n=>n.textContent).join(' ');
const button=(box,label='Letzten Lauf prüfen')=>find(box,n=>n.tag==='button'&&n.textContent===label);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const one='automation.first',two='automation.second',hint='automation.suggested';
const anchor='binary_sensor.room',sensor='binary_sensor.motion',lamp='light.left',other='light.right';
const ref='r'.repeat(24),revision='a'.repeat(64);
const trace={start:'2027-01-01T14:15:16.123456Z',outcome:'finished',trigger:2,check:null,
  actions:[{entity:other,operation:'light.turn_off'}]};

function documentStub(){
  const doc={getElementById:()=>null,createElement:tag=>({
    tag,dataset:{},children:[],ownerDocument:doc,attributes:{},
    setAttribute(k,v){this.attributes[k]=v;},removeAttribute(k){delete this.attributes[k];},
    get isConnected(){return this===doc.root||!!this.parentElement?.isConnected;},
    remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(n=>n!==this);this.parentElement=null;},
    append(...nodes){for(const n of nodes){n.remove();this.children.push(n);n.parentElement=this;}},
    prepend(n){n.remove();this.children.unshift(n);n.parentElement=this;},
    before(n){n.remove();const p=this.parentElement;p.children.splice(p.children.indexOf(this),0,n);n.parentElement=p;},
    replaceWith(n){this.before(n);this.remove();},
    replaceChildren(){for(const n of this.children)n.parentElement=null;this.children=[];},
    get textContent(){return this._text??'';},set textContent(s){this._text=s;this.replaceChildren();},
    contains(n){return all(this).includes(n);},
    querySelector(s){return find(this,n=>s===n.tag||s==='.'+n.className);},
    querySelectorAll(){return [];}
  })};
  doc.root=doc.createElement('div');
  return doc;
}

async function setup(edit=()=>{},firstTarget=other,timerCase=false){
  const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
  const {showZoneControls,zoneFacts}=await import(web+'ha-zone-controls.mjs');
  const {cardLabels}=await import(web+'ha-member.mjs');
  const entities=[],states=[];
  function add(entity_id,friendly_name,device_class){
    const id=(entities.length+1).toString().padStart(32,'0');
    entities.push({entity_id,id,labels:entity_id===anchor?['habitus_zone','room']:['room'],
      hidden_by:null,disabled_by:null});
    states.push({entity_id,state:'on',attributes:{friendly_name,device_class}});
    return {member_id:'registry:'+id,entity_id};
  }
  add(anchor,'Werkraum','occupancy');
  const motion=add(sensor,'Türmelder','motion'),left=add(lamp,'Licht');
  add(other,'Licht');const a=add(one,'Start');add(two,'Start');
  const tim=add('timer.afterrun','Nachlauf');states.at(-1).state='idle';
  const zone_id='ha-zone-'+entities[0].id,label_id='room';
  const program=(r,e)=>({managed:false,revision:r.repeat(64),partial:false,edges:timerCase&&r==='a'?[[0,1],[1,2]]:[[0,1]],steps:[
    {kind:'trigger',label:'state',entity:anchor,references:[anchor],from:'off',to:'on'},
    {kind:'action',label:'light.turn_on',entity:e,references:[e]},...(timerCase&&r==='a'?[{kind:'action',label:'timer.start',entity:tim.entity_id,references:[tim.entity_id]}]:[])]});
  const proposal={zone_id,label_id,entity_id:hint,member_id:'registry:'+'f'.repeat(32),revision:'c'.repeat(64),
    state:'off',motion:[motion],lights:[left]};
  const {zones}=prepareHaZones({labels:['habitus_zone',label_id].map(label_id=>({label_id,name:label_id})),
    entities,states,areas:[],devices:[],programs:{[one]:program('a',firstTarget),[two]:program('b',lamp)},
    automation_hints:[proposal]},'snapshot');
  const [zone]=zones;edit(zone);
  const rows=zone.input.deviceContent.entity_metadata,names=cardLabels(rows);
  const labels=new Map(rows.map(r=>[r.member_id,names.get(r)??r.label]));
  const doc=documentStub(),host=doc.createElement('main'),brain=doc.createElement('section');
  const slot=doc.createElement('div'),canvas=doc.createElement('canvas');
  slot.className='ps-brain-3d__limit';brain.append(slot,canvas);doc.root.append(host,brain);
  const queue=[];
  const serviceRequest=(route,body,signal)=>new Promise(resolve=>queue.push({route,body,signal,
    send:(observation,overrides)=>resolve({...body,status:'rule-run',observation,...overrides})}));
  let active=true;
  const live=showZoneControls({host,brain,selected:true,zones,zone,labels,ref,current:()=>active,serviceRequest,
    facts:new Map([[zone,zoneFacts(zone)]]),format:v=>v.state,visit:el=>{doc.focus=el;return true;},goBrain:()=>true,
    preferences:{module:'rules',section:'detail',defaults:new Map()}});
  const line=id=>find(doc.root,n=>n.dataset.rule===id);
  const suggestion=find(host,n=>n.className==='ps-z-item ps-tag-hint');
  return {zone,queue,doc,live,canvas,brain,line,suggestion,host,expire:()=>{active=false;},
    body:{ref,mode:'rule-run',zone_id,label_id,...a,revision},proposal};
}

test('Nur bewusste Abfrage am richtigen gleichnamigen Eintrag, Befehle bleiben von der Wirkung getrennt',async()=>{
  const {queue,line,body,doc}=await setup();
  const b=button(line(one)),second=button(line(two));
  assert.notEqual(b.attributes['aria-label'],second.attributes['aria-label']);
  assert.equal(queue.length,0);assert.equal(b.attributes['aria-expanded'],'false');
  doc.focus=b;b.onclick();
  assert.equal(queue.length,1);assert.equal(queue[0].route,'insights');
  assert.deepEqual(queue[0].body,body);assert.ok(queue[0].signal instanceof AbortSignal);
  queue[0].send(trace);await tick();
  const note=find(line(one),n=>n.attributes.role==='status');
  assert.match(text(note),/Beendet.*Ausschnitt.*Auslöser 2.*Befehl.*Licht \(light.right\).*ausschalten.*Gerätewirkung offen/);
  assert.doesNotMatch(text(note),/registry:|light\.left|automatisch|ausgeschaltet/);
  assert.doesNotMatch(text(line(two)),/Ausschnitt/);
  assert.equal(doc.focus,b);assert.equal(b.attributes['aria-expanded'],'true');
  b.onclick();assert.ok(note.hidden);assert.equal(text(note),'');assert.equal(queue.length,1);
});

function selectLight(host,id){
  const pick=find(host,n=>n.dataset.lightTarget!==undefined);
  pick.value=id;pick.onchange();
  return find(host,n=>n.dataset.lightWhy===id);
}

test('Warum? prüft die exakt gebundene Regel und hebt nur Befehle an das gewählte Licht hervor',async()=>{
  const {host,queue,body,line}=await setup();
  const why=selectLight(host,other),b=button(why);
  assert.equal(queue.length,0);
  assert.doesNotMatch(text(why),/Im Ausschnitt|Befehl für dieses Licht/);
  assert.ok(b);
  assert.match(b.attributes['aria-label'],/automation\.first.*light\.right/);
  b.onclick();
  assert.equal(queue.length,1);assert.deepEqual(queue[0].body,body);
  const mixed={...trace,actions:[{entity:'timer.afterrun',operation:'timer.start'},
    {entity:lamp,operation:'light.turn_on'},...trace.actions]};
  queue[0].send(mixed);await tick();
  const note=find(why,n=>n.attributes.role==='status');
  assert.match(text(note),/Beendet.*Ausschnitt.*Gerätewirkung offen/);
  assert.match(find(note,n=>n.tag==='strong').textContent,/Befehl.*Licht \(light\.right\).*ausschalten/);
  assert.doesNotMatch(text(note),/light\.left|Nachlauf|einschalten|ausgeschaltet/);
  button(line(one)).onclick();queue[1].send(mixed);await tick();
  assert.match(text(line(one)),/Nachlauf.*light\.left.*einschalten.*light\.right.*ausschalten/);
  assert.equal(text(note),'');
});

test('Warum? trennt fremdes Ziel, ungeprüften Lauf und ungültige Daten auch nach Lichtwechsel',async()=>{
  const {host,queue,expire}=await setup();
  const right=selectLight(host,other);
  button(right).onclick();
  const left=selectLight(host,lamp),b=button(left);
  assert.ok(b);
  assert.equal(queue.length,1);
  queue[0].send(trace);await tick();
  assert.doesNotMatch(text(left),/Beendet|Im Ausschnitt/);
  for(const [run,expected] of [
    [trace,/Im Ausschnitt ist kein Befehl für dieses Licht belegt\./],
    [{...trace,actions:[]},/Im Ausschnitt ist kein Befehl für dieses Licht belegt\./],
    [null,/Kein eindeutig zugeordneter Lauf/],
    [{...trace,actions:[{entity:lamp,operation:'light.turn_on'},{entity:'light.far',operation:'light.turn_off'}]},
      /Lauf derzeit nicht prüfbar/]
  ]){
    b.onclick();assert.equal(queue.at(-1).body.entity_id,two);
    queue.at(-1).send(run);await tick();
    const note=find(left,n=>n.attributes.role==='status');
    assert.match(text(note),expected);
    assert.doesNotMatch(text(note),/ausschalten|einschalten|light\.right|Gerätewirkung/);
    if(run!==trace&&run?.actions.length!==0)assert.doesNotMatch(text(note),/Im Ausschnitt/);
    b.onclick();
  }
  b.onclick();expire();queue.at(-1).send(trace);await tick();
  assert.doesNotMatch(text(left),/Beendet|Im Ausschnitt/);
});

test('Zwei gleichnamige Regeln am selben Ziel bleiben getrennt. Veraltete Bindung verwirft die Antwort.',async()=>{
  const {host,queue,zone}=await setup(undefined,lamp);
  const why=selectLight(host,lamp);
  const buttons=all(why).filter(n=>n.tag==='button'&&n.textContent==='Letzten Lauf prüfen');
  assert.equal(buttons.length,2);
  assert.equal(queue.length,0);
  for(const id of [one,two]){
    const check=buttons.find(b=>b.attributes['aria-label'].includes(id));
    check.onclick();
    assert.equal(queue.at(-1).body.entity_id,id);
  }
  assert.equal(queue.length,2);
  assert.notEqual(queue[0].body.revision,queue[1].body.revision);
  const rows=zone.input.deviceContent.entity_metadata;
  const i=rows.findIndex(r=>r.entity_id===lamp);
  rows[i]={...rows[i]};
  for(const read of queue)read.send({...trace,actions:[{entity:lamp,operation:'light.turn_on'}]});
  await tick();
  assert.doesNotMatch(text(why),/Beendet|Befehl ·|Lauf wird geprüft/);
});

test('Taghinweis prüft die konkrete Fremdregel und den damaligen lokalen Sensor, ohne neue Zuordnung',async()=>{
  const {queue,suggestion,proposal,zone}=await setup();
  const before=text(suggestion);button(suggestion).onclick();
  const {zone_id,label_id,member_id,entity_id,revision}=proposal;
  assert.deepEqual(queue[0].body,{ref,mode:'rule-run',zone_id,label_id,member_id,entity_id,revision});
  queue[0].send({...trace,start:'2027-01-01T10:11:12Z',outcome:'aborted',trigger:null,
    check:{entity:sensor,state:'off',wanted:'on'},actions:[]});await tick();
  assert.match(text(suggestion),/Abgebrochen.*Türmelder.*Aus gemeldet, Ein erwartet \(abweichend\)/);
  assert.doesNotMatch(text(suggestion),/Auslöser|Befehl|deshalb|Ursache/);
  assert.ok(zone.hints.includes(proposal));assert.ok(!zone.programs.some(p=>p.row.entity_id===hint));
  button(suggestion,'Lauf schließen').onclick();
  assert.equal(text(suggestion).trim(),before.trim());
  const duplicate=await setup(z=>{z.hints[0].member_id=z.input.deviceContent.entity_metadata[0].member_id;});
  assert.equal(button(duplicate.suggestion),undefined);
});

test('Fehlender Lauf, ungültige Zuordnung oder fremde Einträge bleiben neutral',async()=>{
  const {queue,line}=await setup();
  const card=line(one),b=button(card);
  b.onclick();queue.at(-1).send(null);await tick();
  assert.match(text(card),/Kein eindeutig zugeordneter Lauf/);b.onclick();
  for(const bad of [{revision:'b'.repeat(64)},{ref:'s'.repeat(24)},{label_id:'other'},{zone_id:'outside'},
    {entity_id:two},{member_id:'registry:'+'f'.repeat(32)},{status:'failed'},{extra:1},
    ...[{start:'2027-02-31T10:11:12Z'},{start:'2027-01-01T10:11:12'},{trigger:193},{trigger:0},
      {outcome:'aborted',check:{entity:'binary_sensor.far',state:'off',wanted:'on'}},
      {outcome:'aborted',check:{entity:lamp,state:'off',wanted:'on'}},
      {outcome:'aborted',check:{entity:anchor,state:'on',wanted:'on'}},
      {outcome:'stopped',check:{entity:anchor,state:'on',wanted:'off'}},
      {actions:[{entity:'light.far',operation:'light.turn_on'}]},
      {actions:[{entity:lamp,operation:'timer.start'}]},{actions:Array(7).fill(trace.actions[0])}]
    .map(v=>({observation:{...trace,...v}}))]){
    b.onclick();queue.at(-1).send(trace,bad);await tick();
    assert.match(text(card),/Lauf derzeit nicht prüfbar/);
    assert.doesNotMatch(text(card),/Ausschnitt|Beendet|Befehl/);b.onclick();
  }
});

test('Schließen, erneute Prüfung, Modulwechsel und abgelöste Ansicht verwerfen alte Antworten',async()=>{
  const {queue,line,expire,host}=await setup(),card=line(one),b=button(card);
  b.onclick();b.onclick();b.onclick();
  queue[1].send({...trace,outcome:'aborted',check:{entity:anchor,state:'on',wanted:'off'}});await tick();
  queue[0].send(trace);await tick();
  assert.match(text(card),/Abgebrochen.*Zonenpräsenz/);assert.doesNotMatch(text(card),/Beendet/);
  b.onclick();b.onclick();find(host,n=>n.dataset.module==='time').onclick();
  queue[2].send(trace);await tick();assert.doesNotMatch(text(host),/Beendet/);
  find(host,n=>n.dataset.module==='rules').onclick();
  button(line(one)).onclick();expire();queue[3].send(trace);await tick();
  assert.doesNotMatch(text(host),/Beendet/);
});

test('Aus dem Brain dieselbe Regelkarte, kein Nachladen beim Öffnen oder nach dem Rückweg',async()=>{
  const {queue,line,host,brain,canvas,live,doc}=await setup();
  const card=line(one);find(host,n=>n.className==='ps-z-brain').onclick();
  assert.equal(live.openRulePath(one,revision,canvas),true);
  assert.ok(brain.contains(card));assert.equal(queue.length,0);
  button(card).onclick();button(card,'Zurück zum Brain').onclick();
  queue[0].send(trace);await tick();
  assert.equal(doc.focus,canvas);assert.ok(host.contains(card));assert.doesNotMatch(text(card),/Beendet/);
  assert.equal(button(card).attributes['aria-expanded'],'false');
});

test('Native timer arguments are opt-in, start and signed delta are never summed; current state separate',async()=>{
 const {queue,line}=await setup(()=>{},other,true),b=button(line(one));
 b.onclick();assert.equal(queue[0].body.timer_details,true);
 const calls=[{entity:'timer.afterrun',operation:'timer.start',argument:'recorded',seconds:420},
   {entity:'timer.afterrun',operation:'timer.change',argument:'recorded',seconds:-90}];
 queue[0].send({...trace,timer_calls:calls});await tick();
 const note=find(line(one),n=>n.attributes.role==='status');
 assert.match(text(note),/Startwert im protokollierten Befehl · 420 s/);
 assert.match(text(note),/Änderungsbetrag im protokollierten Befehl \(Delta\) · -90 s/);
 assert.match(text(note),/Keine eindeutige adaptive Rollenbindung belegt/);
 assert.match(text(note),/nicht addiert.*nicht diesem Lauf zugerechnet/);
 assert.doesNotMatch(text(note),/330 s/);
 b.onclick();b.onclick();queue[1].send({...trace,timer_calls:[{...calls[0],seconds:-1}]});await tick();
 assert.match(text(note),/Lauf derzeit nicht prüfbar/);assert.doesNotMatch(text(note),/Startwert/);
});
