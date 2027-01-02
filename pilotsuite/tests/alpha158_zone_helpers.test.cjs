const test=require('node:test');
const assert=require('node:assert/strict');
const web='../pilotsuite/web/';

// Local elements only. The test drives the same callbacks as the two visible steps.
function document(){
  const doc={createElement(tag){
    return {tag,ownerDocument:doc,children:[],text:'',value:'',checked:false,hidden:false,disabled:false,
      append(child){child.parentElement=this;this.children.push(child);},
      get isConnected(){return this===doc.panel||!!this.parentElement?.isConnected;},
      setAttribute(k,v){this[k]=v;},
      get textContent(){return this.text+this.children.map(c=>c.textContent).join(' ');},
      set textContent(t){this.text=String(t);for(const c of this.children)c.parentElement=null;this.children=[];}
    };
  }};
  doc.panel=doc.createElement('div');return doc;
}
function nodes(node){return [node,...node.children.flatMap(nodes)];}
const responses={presence:['binary_sensor',null],presence_helper:['input_boolean',null],lux:['sensor','lx'],temperature:['sensor','°C'],
  humidity:['sensor','%'],timer:['timer','min'],duration:['input_number','min'],
  threshold:['input_number','lx'],brightness:['input_number','%']};
function preview(body){
  const [domain,unit]=responses[body.kind];
  const {zone_id,label_id,kind,sources,method,value}=body;
  return {status:'helper_preview',ticket:'test-ticket',name:'Neuer Helfer',zone_id,label_id,
    kind,sources:[...sources].reverse(),domain,unit,method,value};
}
async function fixture({extra=0,alter=()=>{},ref='r',initialKind,area,more=()=>{},offer=false}={}){
  const {bindZoneHelpers,presenceHelperOffer}=await import(web+'ha-zone-helpers.mjs');
  const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
  const {zoneFacts}=await import(web+'ha-zone-controls.mjs');
  const labels=['habitus_zone','a','b'].map(label_id=>({label_id,name:'Gleicher Raum'})),entities=[],states=[];
  function add(entity_id,state,device_class,unit,tags=['a']){
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,labels:tags,hidden_by:null,disabled_by:null});
    states.push({entity_id,state,attributes:{friendly_name:'Gleich',device_class,unit_of_measurement:unit}});
  }
  for(const tag of ['a','b'])add('binary_sensor.'+tag,'off','occupancy',null,['habitus_zone',tag]);
  add('input_number.minutes','0',null,'min');add('timer.delay','unavailable');
  add('input_number.foreign','19',null,'min',['b']);
  add('binary_sensor.entry','on','motion');add('binary_sensor.room','off','presence',null,['a','b']);
  add('binary_sensor.door','off','door');add('binary_sensor.old','unknown','occupancy');
  add('sensor.out','12','illuminance','lx',['b']);add('sensor.wrong','13','illuminance','%');
  for(const n of [1,2]){
    add('sensor.l'+n,n===1?'0':'18','illuminance','lx');
    add('sensor.t'+n,'22','temperature','°C');add('sensor.f'+n,'70','temperature','°F');
    add('sensor.h'+n,'52','humidity','%');
  }
  for(let i=0;i<extra;i++)add('sensor.extra'+i,'1','illuminance','lx');
  more(add,entities);
  if(area)for(const e of entities)e.area_id='room';
  const areas=area?[{area_id:'room',...area}]:[];
  const {zones:[zone]}=prepareHaZones({labels,entities,states,devices:[],areas},'s1');
  const rows=zone.input.deviceContent.entity_metadata;
  zone.parts=new Map(rows.filter(r=>['input_number.minutes','sensor.l1'].includes(r.entity_id)).map(r=>[r,'eingang']));
  const view=zoneFacts(zone);alter(rows,view,zone);
  const doc=document(),{panel}=doc;
  const f={zone,view,rows,panel,active:true,loads:0,calls:[],backs:0,
    review:preview,save:()=>({status:'helper_created',entity_id:'input_number.neu',kind:'duration'}),
    find:fn=>nodes(panel).find(fn),field:key=>f.find(n=>n.name===key),
    source:eid=>f.find(n=>n.name==='sources'&&n.value===eid),
    change(key,value){const input=f.field(key);input.value=value;input.onchange();},
    tick(eid){const box=f.source(eid);box.checked=!box.checked;box.onchange();},
    button:text=>f.find(n=>n.tag==='button'&&n.textContent===text),
    check:()=>f.button('Vorschau prüfen').onclick(),create:()=>f.button('In HA anlegen').onclick()
  };
  const entry=offer?{proposal:presenceHelperOffer(zone,view),backLabel:'Zurück zu Anwesenheit',back:()=>f.backs++}:undefined;
  f.handle=bindZoneHelpers({zone,view,panel,ref,initialKind,entry,current:()=>f.active,refresh:reply=>{f.loads++;f.receipt=reply;},visit:n=>{f.focus=n;},
    ask:async(path,body)=>{f.calls.push([path,structuredClone(body)]);return path==='helper-preview'?f.review(body):f.save(body);}});
  return f;
}

test('Vorhandene Helfer und Kandidaten bleiben zonenlokal, mit Teilbereich, ID, Null und Meldezustand',async()=>{
  const f=await fixture(),text=f.panel.textContent;
  assert.match(text,/input_number\.minutes.*0 min/);assert.match(text,/timer\.delay.*[Nn]icht verfügbar/);
  assert.match(text,/Teilbereich.*eingang/);assert.doesNotMatch(text,/foreign|19 min/);
  assert.equal(f.field('kind').value,'');
  f.change('kind','lux');
  assert.match(f.source('sensor.l1').parentElement.textContent,/sensor\.l1.*0 lx.*eingang/);
  assert(!f.source('sensor.out'));assert(!f.source('sensor.wrong'));
  assert(!f.source('sensor.l1').checked);assert.equal(f.field('method').value,'');
  f.tick('sensor.l1');f.tick('sensor.l2');await f.check();
  f.change('kind','presence');
  assert(!f.source('binary_sensor.a'));assert(!f.source('binary_sensor.door'));
  assert(!f.source('binary_sensor.old')||f.source('binary_sensor.old').disabled);
  f.tick('binary_sensor.room');await f.check();
  assert.deepEqual(f.calls,[]);
});

test('Vorschau verlangt zwei bestätigte Quellen und eine passende Methode. Nur die Bestätigung verbraucht das Ticket',async()=>{
  for(const [kind,prefix,method] of [['presence','binary_sensor.','any'],['lux','sensor.l','min'],
    ['temperature','sensor.t','max'],['humidity','sensor.h','median'],['temperature','sensor.f','mean']]){
    const f=await fixture(),ids=kind==='presence'?['binary_sensor.entry','binary_sensor.room']:[prefix+'1',prefix+'2'];
    f.change('kind',kind);if(kind!=='presence')f.change('method',method);
    for(const id of ids)f.tick(id);
    if(prefix==='sensor.f')f.review=body=>({...preview(body),unit:'°F'});
    await f.check();
    assert.deepEqual(f.calls,[['helper-preview',{ref:'r',zone_id:f.zone.scope.zone_id,label_id:'a',kind,sources:ids,method,value:null}]]);
    assert.match(f.panel.textContent,/Vorschau · Neuer Helfer/);assert.equal(f.button('In HA anlegen').disabled,false);
    const domain=responses[kind][0];
    f.save=()=>({status:'helper_created',kind,entity_id:domain+'.neu'});
    await Promise.all([f.create(),f.create()]);await f.create();
    assert.deepEqual(f.calls[1],['helper-create',{ticket:'test-ticket'}]);
    assert.equal(f.calls.length,2);assert.equal(f.loads,1);
    assert(f.panel.textContent.includes(domain+'.neu'));
  }
});

test('Keine gemischten Einheiten, fremden, doppelt belegten oder veralteten Zeilen. Obergrenze 128',async()=>{
  const f=await fixture({extra:127});f.change('kind','temperature');f.change('method','mean');
  f.tick('sensor.t1');f.tick('sensor.f1');await f.check();assert.equal(f.calls.length,0);
  f.change('kind','lux');f.change('method','mean');f.tick('sensor.l1');f.tick('sensor.l2');
  for(let i=0;i<127;i++)f.tick('sensor.extra'+i);
  await f.check();assert.equal(f.calls.length,0);
  f.tick('sensor.extra126');await f.check();assert.equal(f.calls[0][1].sources.length,128);
  const bad=await fixture({alter:rows=>{
    const row=rows.find(x=>x.entity_id==='sensor.l1');
    rows.push({...row});rows.find(x=>x.entity_id==='sensor.l2').snapshot_id='s0';
  }});
  bad.change('kind','lux');assert(!bad.source('sensor.l1'));assert(!bad.source('sensor.l2'));
});

test('Timer und Zahlenhelfer akzeptieren nur ganze Werte innerhalb ihrer Grenzen. Neustarthinweis und Abbruch',async()=>{
  for(const [kind,min,max] of [['timer',1,1440],['duration',0,1440],['threshold',1,200000],['brightness',1,100]]){
    const f=await fixture();f.change('kind',kind);
    for(const value of ['',String(min-1),String(max+1),'1.5']){f.change('value',value);await f.check();}
    assert.deepEqual(f.calls,[]);
    for(const value of [min,max]){
      f.change('value',String(value));await f.check();
      assert.deepEqual(f.calls.at(-1),['helper-preview',{ref:'r',zone_id:f.zone.scope.zone_id,label_id:'a',kind,sources:[],method:null,value}]);
      if(kind!=='timer')assert.match(f.panel.textContent,/Neustart.*Anfangswert/);
      f.button('Vorschau verwerfen').onclick();await f.create();
      assert.equal(f.focus,f.button('Vorschau prüfen'));
    }
    assert.equal(f.calls.length,2);assert.equal(f.loads,0);
  }
});

test('Unpassende Vorschauen, doppelte Quellen und veränderte Auswahl liefern kein verwendbares Ticket',async()=>{
  const f=await fixture();f.change('kind','lux');f.change('method','mean');f.tick('sensor.l1');f.tick('sensor.l2');
  for(const change of [{zone_id:'z2'},{label_id:'b'},{sources:['sensor.l1','sensor.l1']},{sources:['sensor.l1','sensor.out']},
    {method:'median'},{unit:'%'},{domain:'binary_sensor'},{kind:'humidity'},{ticket:''},{value:0}]){
    f.review=body=>({...preview(body),...change});await f.check();await f.create();
    assert(f.button('In HA anlegen').disabled);
  }
  f.review=preview;await f.check();f.source('sensor.l1').checked=false;await f.create();
  assert(f.calls.every(([path])=>path==='helper-preview'));
});

test('Späte Antwort, gelöste Ansicht, veralteter Bezug und Wechsel des Mitglieds erlauben keine Übernahme',async()=>{
  for(const invalidate of [f=>{f.active=false;},f=>{f.panel.textContent='';},
    f=>{f.zone.scope.snapshot_id='s2';},f=>{f.rows.find(r=>r.entity_id==='sensor.l1').member_id='registry:alt';}]){
    const f=await fixture();f.change('kind','lux');f.change('method','mean');f.tick('sensor.l1');f.tick('sensor.l2');await f.check();
    const save=f.button('In HA anlegen');invalidate(f);await save.onclick();assert.equal(f.calls.length,1);
  }
  const f=await fixture(),pending=Promise.withResolvers();f.change('kind','duration');f.change('value','0');
  f.review=()=>pending.promise;const waiting=f.check();f.change('value','15');
  pending.resolve(preview(f.calls[0][1]));await waiting;await f.create();
  assert.equal(f.calls.length,1);assert.equal(f.loads,0);
});

test('Ausdrückliche Ablehnung verlangt neue Prüfung. Unklare Anlage sperrt Wiederholung und Erfolgsanzeige',async()=>{
  for(const code of ['helper_exists','helper_unavailable','selection_expired','invalid_request','expired','owner_required','room_pilot_read_only']){
    const f=await fixture();f.change('kind','duration');f.change('value','0');await f.check();
    f.save=()=>{throw Error(code);};await f.create();await f.create();
    assert.equal(f.loads,0);assert.equal(f.calls.length,2);assert(!f.button('Vorschau prüfen').disabled);
    if(code==='room_pilot_read_only')assert.match(f.panel.textContent,/Lesender Raum-Pilot aktiv.*bewusst beenden/);
  }
  for(const result of [null,{status:'helper_uncertain'},{status:'helper_created',kind:'duration',entity_id:'timer.falsch'},
    {status:'helper_created',kind:'timer',entity_id:'input_number.falsch'},
    {status:'helper_created',kind:'duration',entity_id:'input_number.minutes'}]){
    const f=await fixture();f.change('kind','duration');f.change('value','0');await f.check();
    f.save=()=>{if(!result)throw Error('timeout');return result;};
    await f.create();await f.create();await f.check();
    assert.match(f.panel.textContent,/nicht bestätigt/);assert.equal(f.loads,0);assert.equal(f.calls.length,2);
  }
});

test('Ohne aktuellen Bezug nur Bestandsanzeige. Ein nach der Vorschau entfallener Messwert entwertet die Auswahl',async()=>{
  const read=await fixture({ref:null});
  assert.match(read.panel.textContent,/input_number\.minutes.*0 min/);
  assert(!read.field('kind'));assert.deepEqual(read.calls,[]);
  const f=await fixture();
  f.change('kind','presence');f.tick('binary_sensor.entry');f.tick('binary_sensor.room');await f.check();
  const links=f.zone.input.scopeAliasInput.preparation.registry_member_links;
  links.find(l=>l.entity_id==='binary_sensor.entry').stock_member.state='unavailable';
  await f.create();assert.equal(f.calls.length,1);assert.equal(f.loads,0);
});

const offers=f=>nodes(f.panel).filter(n=>n.tag==='button'&&n.textContent.includes('vorschlagen'));
const offer=(f,name)=>offers(f).find(n=>n.textContent.includes(name));
const picked=f=>nodes(f.panel).filter(n=>n.name==='sources'&&n.checked).map(n=>n.value).sort();
function platform(zone,rows,id,kind){
  zone.platforms.set(rows.find(r=>r.entity_id===id).member_id,kind);
}

test('Vorschlag füllt nur nach Wunsch dasselbe Formular. Teilbereiche, Null, Auswahl und Methode bleiben erhalten bzw. änderbar',async()=>{
  const f=await fixture({extra:1,alter(rows,view,zone){
    zone.parts.set(rows.find(r=>r.entity_id==='sensor.l2'),'innen');
  }});
  const form=f.field('kind');
  assert.equal(form.value,'');assert.equal(f.calls.length,0);
  assert.match(f.panel.textContent,/Zonenanker.*binary_sensor\.a/);
  const suggest=offer(f,'Helligkeit');
  assert.match(suggest.parentElement.textContent,/3 Einzelquellen/);
  assert.match(suggest.parentElement.textContent,/eingang/);assert.match(suggest.parentElement.textContent,/innen/);
  suggest.onclick();
  assert.strictEqual(f.field('kind'),form);assert.equal(form.value,'lux');
  assert.deepEqual(picked(f),['sensor.extra0','sensor.l1','sensor.l2']);
  assert.equal(f.field('method').value,'');await f.check();assert.equal(f.calls.length,0);
  f.tick('sensor.extra0');f.change('method','median');await f.check();
  assert.equal(f.calls.length,1);assert.deepEqual(f.calls[0][1].sources.sort(),['sensor.l1','sensor.l2']);
  offer(f,'Präsenz').onclick();await f.create();
  assert.deepEqual(picked(f),['binary_sensor.entry','binary_sensor.room']);assert.equal(f.calls.length,1);
});

test('Temperaturen werden nur einheitlich angeboten. Ausfall und zu große Auswahl ergeben keine voreilige Vorbelegung',async()=>{
  const f=await fixture({extra:127});assert(!offer(f,'Helligkeit'));
  offer(f,'°C').onclick();assert.deepEqual(picked(f),['sensor.t1','sensor.t2']);
  offer(f,'°F').onclick();assert.deepEqual(picked(f),['sensor.f1','sensor.f2']);
  offer(f,'Luftfeuchte').onclick();assert.deepEqual(picked(f),['sensor.h1','sensor.h2']);
  assert.equal(f.calls.length,0);
  const scarce=await fixture({alter(rows,view){
    for(const {row,value} of view.groups.climate)if(row.entity_id.endsWith('2'))value.state='unavailable';
  }});
  assert(!offer(scarce,'Temperatur'));assert(!offer(scarce,'Luftfeuchte'));
});

test('Bestätigte Gruppen einschließlich Anker und ausgefallene Gruppen werden weder vorgeschlagen noch verschachtelt',async()=>{
  const f=await fixture({more(add){
    add('binary_sensor.g','on','occupancy');add('sensor.g','unavailable','illuminance','lx');
    add('sensor.avg','50','humidity','%');
  },alter(rows,view,zone){
    platform(zone,rows,'binary_sensor.g','group');platform(zone,rows,'sensor.g','group');
    platform(zone,rows,'sensor.avg','min_max');
  }});
  assert(!offer(f,'Präsenz'));assert(!offer(f,'Helligkeit'));assert(!offer(f,'Luftfeuchte'));
  assert.match(f.panel.textContent,/Sammelsensor.*sensor\.g.*Nicht verfügbar/);
  f.change('kind','presence');assert(!f.source('binary_sensor.g'));
  f.change('kind','humidity');assert(!f.source('sensor.avg'));
  const anchor=await fixture({alter(rows,view,zone){
    zone.platforms.set(zone.input.scopeAliasInput.presenceAnchor.alias.member_id,'group');
  }});
  assert(!offer(anchor,'Präsenz'));assert.match(anchor.panel.textContent,/Zonenanker.*Sammelsensor/);
});

test('Raumreferenz bleibt separat. Ein ausgefallener oder ungeklärter konfigurierter Bezug erzeugt keinen Ersatzvorschlag',async()=>{
  const area={temperature_entity_id:'sensor.t1',humidity_entity_id:null};
  const f=await fixture({area});
  assert.match(f.panel.textContent,/Raumreferenz Temperatur.*sensor\.t1.*22 °C/);
  assert.match(f.panel.textContent,/Raumreferenz Luftfeuchte.*nicht eingerichtet/);
  assert(offer(f,'Luftfeuchte'));
  const lost=await fixture({area,more:add=>add('sensor.t3','24','temperature','°C'),alter(rows,view){
    view.groups.climate.find(x=>x.row.entity_id==='sensor.t1').value.state='unavailable';
  }});
  assert.match(lost.panel.textContent,/Raumreferenz Temperatur.*sensor\.t1.*Nicht verfügbar/);
  assert(!offer(lost,'Temperatur'));
  const stale=await fixture({area,alter(rows,view,zone){
    zone.input.scopeAliasInput.areaMeasurements.declaration.scope.snapshot_id='alt';
  }});
  assert(!offer(stale,'Temperatur'));assert.match(stale.panel.textContent,/Raumreferenz Temperatur.*offen/);
});

test('Direkter Einstieg wählt nur den Typ. Fokus bleibt beim Aufrufer bis zum bewussten Sprung',async()=>{
  for(const initialKind of [...Object.keys(responses),'ungueltig']){
    const f=await fixture({initialKind});
    assert.equal(f.field('kind').value,initialKind==='ungueltig'?'':initialKind);
    assert.deepEqual(picked(f),[]);assert.equal(f.field('value')?.value??'','');
    assert.equal(f.field('method')?.value??'','');assert.equal(f.focus,undefined);
    assert.equal(nodes(f.panel).filter(n=>n.tag==='fieldset').length,1);
    f.handle.focus();assert.strictEqual(f.focus,f.field('kind'));
    f.active=false;f.focus=null;f.handle.focus();assert.equal(f.focus,null);assert.equal(f.calls.length,0);
  }
});

test('Raumreferenz zählt nur einmal. Eine neu gemeldete Gruppe sperrt die alte Vorschau sichtbar',async()=>{
  const area={temperature_entity_id:'sensor.t1',humidity_entity_id:null};
  const f=await fixture({area});
  const before=f.zone.input.scopeAliasInput.areaMeasurements.declaration;
  offer(f,'°C').onclick();
  assert.deepEqual(picked(f),['sensor.t1','sensor.t2']);
  f.change('method','mean');await f.check();
  assert.deepEqual(f.calls[0][1].sources.sort(),['sensor.t1','sensor.t2']);
  assert.equal(f.button('In HA anlegen').disabled,false);
  f.zone.aggregates.set({}, {kind:'temperature',total:2,reported:2});
  await f.create();
  assert.equal(f.calls.length,1);
  assert.equal(f.button('In HA anlegen').disabled,true);
  assert.match(f.panel.textContent,/veraltet/);
  assert.equal(f.zone.input.scopeAliasInput.areaMeasurements.declaration,before);
  assert.equal(before.temperature_entity_id,'sensor.t1');
});

test('Bei neuer Gruppeninformation und nach Zonenwechsel greift keine alte Vorbelegung oder Übernahme',async()=>{
  const f=await fixture();const suggest=offer(f,'Helligkeit');suggest.onclick();
  f.change('method','min');await f.check();
  platform(f.zone,f.rows,'sensor.l2','min_max');await f.create();assert.equal(f.calls.length,1);
  f.change('kind','timer');suggest.onclick();assert.equal(f.field('kind').value,'timer');
  f.active=false;offer(f,'Luftfeuchte').onclick();assert.equal(f.field('kind').value,'timer');
});

test('Offene Ankermeldung und physikalisch unpassende Einzelmeldungen erzeugen keinen Vorschlag',async()=>{
  const f=await fixture({alter(rows,view,zone){
    zone.input.scopeAliasInput.presenceAnchor.record.entity.state='unknown';
    for(const {row,value} of [...view.groups.lux,...view.groups.climate]){
      if(!row.entity_id.endsWith('2'))continue;
      value.numeric=row.device_class==='humidity'?101:-500;
      value.state=String(value.numeric);
    }
  }});
  assert.equal(offers(f).length,0);assert.equal(f.calls.length,0);
});

test('Lange Helferlisten nach Typ und Einheit einklappen, einzelne IDs und 0 unverändert lassen',async()=>{
  const f=await fixture({more:add=>{
    for(let i=0;i<8;i++)add('input_number.lux_'+i,String(i),null,'lx');
    add('input_number.without','unknown');
    add('input_boolean.override','off');
    add('input_select.profile','Ruhe');
    add('input_number.spare','14',null,'min',['b']);
  }});
  const groups=nodes(f.panel).filter(e=>e.tag==='details'&&e.className==='ps-helper-set');
  assert.equal(groups.length,6);
  assert.ok(groups.every(e=>!e.open));
  const names=groups.map(g=>g.children[0].textContent);
  assert.ok(names.includes('Zahlenhelfer · lx (8)'));
  assert.ok(names.includes('Zahlenhelfer · min (1)'));
  assert.ok(names.includes('Zahlenhelfer · ohne Einheit (1)'));
  assert.ok(names.includes('Timer (1)'));
  const lx=groups.find(e=>e.textContent.includes('Zahlenhelfer · lx'));
  assert.equal(nodes(lx).filter(e=>e.tag==='li').length,8);
  assert.match(lx.textContent,/input_number\.lux_0 · 0 lx/);
  assert.doesNotMatch(lx.textContent,/minutes|spare|foreign|timer\./);
  assert.doesNotMatch(f.panel.textContent,/input_number\.spare/);
  assert.deepEqual(f.calls,[]);
  const small=await fixture();
  assert.ok(nodes(small.panel).filter(e=>e.className==='ps-helper-set').every(e=>e.open));
});

test('Einzelne Entitäten bleiben in ihrer eigenen Klasse ohne fingierte Geräte-ID',async()=>{
  const {zoneSections}=await import(web+'ha-zone-helpers.mjs');
  const z={platforms:new Map([['S','group']])};
  const data=[['input_number','min'],['input_number','min'],['input_number','lx'],
    ['sensor','lx','S'],['sensor','lx'],['binary_sensor'],['light'],['scene'],['script']];
  const items=data.map(([domain,unit,member_id])=>({row:{domain,member_id},value:{unit}}));
  const sets=zoneSections(z,items);
  assert.equal(sets.size,8);
  assert.deepEqual(sets.get('Zahlenhelfer · min'),items.slice(0,2));
  assert.equal(sets.get('Sammelsensoren · lx')[0],items[3]);
  assert.equal(sets.get('Sensoren · lx')[0],items[4]);
  assert.equal([...sets.values()].flat().length,items.length);
  assert.equal(new Set([...sets.values()].flat()).size,items.length);
  assert.equal(zoneSections(z,items,true).size,3);
  assert.equal(zoneSections(z,[{row:{domain:'light',member_id:'S'},value:{}}],true).size,0);
});

test('Lichtszene bietet nur Einzellampen an, Lichtgruppe bleibt in der Zone sichtbar',async()=>{
  const f=await fixture({initialKind:'scene',more(add,entities){
    add('light.gruppe','on');entities.at(-1).value_origin='group';
    add('light.einzeln','off');
  }});
  assert(f.rows.some(r=>r.entity_id==='light.gruppe'));
  assert(!f.source('light.gruppe'));assert(f.source('light.einzeln'));
  assert.match(f.panel.textContent,/Lichtgruppen/);
  assert.deepEqual(f.calls,[]);
});

test('Nur eine bestätigte Helferanlage liefert die Identität an dieselbe Aktualisierung',async()=>{
  const f=await fixture({initialKind:'duration'});
  f.change('value','0');await f.check();
  const created={status:'helper_created',entity_id:'input_number.neu',kind:'duration',member_id:'registry:'+'a'.repeat(32)};
  f.save=()=>created;await f.create();
  assert.equal(f.loads,1);assert.deepEqual(f.receipt,created);
});

test('Nur das konkret gewählte lokale Licht erhält die Helligkeitsvorwahl',async()=>{
  const {presenceLightDraft}=await import(web+'ha-zone-helpers.mjs');
  const {zoneFacts}=await import(web+'ha-zone-controls.mjs');
  const {zone}=await fixture({more:add=>{add('light.a','off');add('light.b','on');}});
  const view=zoneFacts(zone);
  const [first,second]=view.groups.light.filter(e=>e.row.domain==='light');
  assert.equal(presenceLightDraft(zone,view,second.row),null);
  view.groups.lux=view.groups.lux.filter(e=>e.row.entity_id==='sensor.l1');
  assert.equal(presenceLightDraft(zone,view),null);
  assert.equal(presenceLightDraft(zone,view,{...second.row}),null);
  assert.equal(presenceLightDraft(zone,view,second.row)?.target,'light.b');
  assert.equal(presenceLightDraft(zone,view,first.row)?.target,'light.a');
  second.value.state='unavailable';
  assert.equal(presenceLightDraft(zone,view,second.row),null);
});


test('Anwesenheitshelfer: eindeutiger Bestand, exakter Anker und native Aufnahme statt fake Sensor',async()=>{
  const {presenceHelperOffer}=await import(web+'ha-zone-helpers.mjs');
  const complete=(_r,_v,z)=>{z.reuseReview={complete:true,candidates:[]};};
  const f=await fixture({alter:complete,initialKind:'presence_helper',offer:true});
  const p=presenceHelperOffer(f.zone,f.view);
  assert.equal(p.caption,'Anwesenheitshelfer erstellen');
  assert.deepEqual(p.rows.map(r=>r.entity_id),['binary_sensor.entry','binary_sensor.room']);
  assert.match(f.panel.textContent,/Zonenanker · binary_sensor.a/);
  assert.match(f.panel.textContent,/noch nicht mit einer Automation verbunden/);
  assert.equal(f.field('kind').value,'presence_helper');
  assert.equal(f.source('binary_sensor.entry').checked,true);
  assert.equal(f.source('binary_sensor.room').checked,true);
  assert.equal(f.find(n=>n.name==='method'),undefined);
  await f.check();
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0][1].kind,'presence_helper');
  assert.deepEqual(f.calls[0][1].sources,['binary_sensor.entry','binary_sensor.room']);
  assert.equal(f.calls[0][1].method,null);
  assert.match(f.panel.textContent,/Startwert Aus, auch nach HA-Neustart/);
  assert.match(f.panel.textContent,/keine Abwesenheitsmeldung/);
  assert.equal(f.button('In HA anlegen').disabled,false);
  const receipt={status:'helper_created',kind:'presence_helper',entity_id:'input_boolean.raum',member_id:'registry:'+'c'.repeat(32)};
  f.save=()=>receipt;
  await Promise.all([f.create(),f.create()]);await f.create();
  assert.deepEqual(f.calls[1],['helper-create',{ticket:'test-ticket'}]);
  assert.equal(f.calls.length,2);
  assert.equal(f.loads,1);
  assert.deepEqual(f.receipt,receipt);
});
test('Anwesenheitshelfer fehlend ist kein Beweis ohne Bestand, bei Helferkonflikt, oder veraltetem Anker',async()=>{
  const {presenceHelperOffer}=await import(web+'ha-zone-helpers.mjs');
  for(const alter of [
    ()=>{},
    (_r,_v,z)=>{z.reuseReview={complete:false,candidates:[]}},
    (_r,_v,z)=>{z.reuseReview={complete:true,candidates:[{kind:'presence_helper'}]}},
    (_r,_v,z)=>{z.reuseReview={complete:true,candidates:[]};z.incomplete=true},
    (_r,_v,z)=>{z.reuseReview={complete:true,candidates:[]};z.input.scopeAliasInput.presenceAnchor.record.entity.state='unknown'}
  ]){
    const f=await fixture({alter,initialKind:'presence_helper'});
    assert.equal(presenceHelperOffer(f.zone,f.view),null);
    assert.ok(f.button('Vorschau prüfen').disabled);
    await f.check();assert.equal(f.calls.length,0);
  }
  const f=await fixture({initialKind:'presence_helper',offer:true,alter:(_r,_v,z)=>{z.reuseReview={complete:true,candidates:[]}}});
  await f.check();
  f.zone.reuseReview.candidates.push({kind:'presence_helper'});
  await f.create();
  assert.equal(f.calls.length,1);
  assert.equal(f.loads,0);
});
test('Anwesenheitshelfer Vorschau verworfen oder fehlerhafter Anlagebeleg: kein zweiter Schreibversuch',async()=>{
  const options={initialKind:'presence_helper',offer:true,alter:(_r,_v,z)=>{z.reuseReview={complete:true,candidates:[]}}};
  const f=await fixture(options);
  await f.check();
  f.button('Vorschau verwerfen').onclick();
  await f.create();assert.equal(f.calls.length,1);
  f.button('Zurück zu Anwesenheit').onclick();assert.equal(f.backs,1);
  const other=await fixture(options);
  await other.check();
  other.save=()=>({status:'helper_created',kind:'presence_helper',entity_id:'input_boolean.raum'});
  await other.create();await other.create();
  assert.equal(other.loads,0);
  assert.equal(other.calls.length,2);
  assert.match(other.panel.textContent,/Anlage nicht bestätigt/);
});
