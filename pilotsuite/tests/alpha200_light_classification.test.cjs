'use strict';
// Synthetic fixture through native program preparation and the actual light
// module. No physical lamps, no network, no second execution path.
const test=require('node:test');
const assert=require('node:assert/strict');
const path='../pilotsuite/web/';
const all=n=>[n,...n.children.flatMap(all)],words=n=>all(n).map(x=>x.textContent).join(' ');
const A='binary_sensor.anchor',MOTION='binary_sensor.motion',MAIN='light.main',OTHER='light.other',
  COVER='sensor.coverage',RAW='sensor.raw',GOAL='input_number.goal',REF='input_number.reference',
  EST='sensor.estimate',CAND='binary_sensor.candidate',RULE='automation.native';
const ENABLE='input_boolean.enable',MANUAL='input_boolean.manual',OUTSIDE='sensor.outside',
  PRESENT='binary_sensor.present',ALLOWED='input_boolean.allowed',HAE='input_boolean.hae',
  OWNED='input_boolean.owned',LATCH='input_boolean.latch';
const mid=i=>'registry:'+i.toString(16).padStart(32,'0'), rev='a'.repeat(64),zoneid='ha-zone-'+mid(1).slice(9);
const attrs=unit=>({unit_of_measurement:unit,min:0,max:100,step:5});
async function mount({mode='percent',legacy=false,missing=true,otherState='on',estimateState='unavailable',
  tweak=()=>{},editor=true,hintRevision=rev,fullPlan=false,ruleState='on'}={}){
  const {prepareHaZones,acceptReadings}=await import(path+'ha-zone-data.mjs');
  const {showZoneControls,zoneFacts}=await import(path+'ha-zone-controls.mjs');
  const {memberIndex}=await import(path+'ha-profile.mjs');
  const {reportText}=await import(path+'ha-presentation.mjs');
  const labels=['habitus_zone','room'].map(label_id=>({label_id,name:'Raum'})),entities=[],states=[];
  const idBy=new Map(),add=(i,entity_id,state,attributes={},zone=['room'])=>{
    const row={entity_id,id:mid(i).slice(9),labels:zone,disabled_by:null,hidden_by:null,platform:entity_id.split('.')[0]};
    entities.push(row);states.push({entity_id,state,last_updated:'2027-01-01T10:00:00Z',
      attributes:{friendly_name:entity_id,...attributes}});idBy.set(entity_id,mid(i));};
  add(1,A,'on',{device_class:'occupancy'},['habitus_zone','room']);
  add(2,MOTION,'on',{device_class:'motion'});add(3,MAIN,'on',{brightness:128});add(4,OTHER,otherState,{brightness:100});
  add(5,COVER,'40',{unit_of_measurement:'%',state_class:'measurement'});
  add(6,RAW,'20',{unit_of_measurement:'lx',device_class:'illuminance',state_class:'measurement'});
  const gunit=legacy?'[lux]':mode==='lux'?'lx':'%';
  add(7,GOAL,'60',attrs(gunit));add(8,REF,'40',attrs('lx'));add(9,RULE,ruleState);
  if(!missing){add(10,EST,estimateState,{unit_of_measurement:'lx',device_class:'illuminance',state_class:'measurement'});
    add(11,CAND,fullPlan?'off':'unknown',{device_class:'presence'});}
  if(fullPlan){
    add(12,ENABLE,'on');add(13,MANUAL,'off');add(14,OUTSIDE,'42',{device_class:'illuminance',unit_of_measurement:'lx'});
    add(15,PRESENT,'on',{device_class:'presence'});add(16,ALLOWED,'on');add(17,HAE,'on');add(18,OWNED,'on');add(19,LATCH,'off');
  }
  const dto=(eid,unit)=>({entity_id:eid,member_id:idBy.get(eid),unit});
  const comparisons=mode==='dynamic'?[]:[{kind:mode==='lux'?'lux_gate':'percent_gate',
    source:dto(mode==='lux'?RAW:COVER,mode==='lux'?'lx':'%'),goal:dto(GOAL,gunit),direction:'below',
    origin:'condition',effect:'light.turn_on',same_unit:!legacy}];
  const roles={main:dto(MAIN,null),raw:dto(RAW,'lx'),outside:null,estimate:missing?null:dto(EST,'lx'),
    candidate:missing?null:dto(CAND,null),latch:null,presence:null,allowed:null,hae:null,manual:null,owned_flag:null,enable:null,
    ref:dto(REF,'lx'),goal:dto(GOAL,'%')};
  if(fullPlan)Object.assign(roles,{enable:dto(ENABLE,null),manual:dto(MANUAL,null),outside:dto(OUTSIDE,'lx'),
    presence:dto(PRESENT,null),allowed:dto(ALLOWED,null),hae:dto(HAE,null),owned_flag:dto(OWNED,null),latch:dto(LATCH,null)});
  const context={zone_id:zoneid,label_id:'room',revision:rev,comparisons,plan:mode==='dynamic'?{
    kind:'declared_feedback',roles,others:[dto(OTHER,null)],other_total:1}:null};
  const program={managed:false,revision:rev,partial:true,steps:[
    {kind:'trigger',label:'state',entity:MOTION,references:[MOTION]},
    {kind:'condition',label:'numeric_state',entity:mode==='lux'?RAW:COVER,references:[mode==='lux'?RAW:COVER]},
    {kind:'action',label:'light.turn_on',entity:MAIN,references:[MAIN]}],edges:[[0,1],[1,2]],light_context:context};
  tweak(context,program);
  const helper_hints=mode==='dynamic'&&missing?[{zone:zoneid,automation:RULE,role:'tageslicht_schaetzer',entity_id:EST,revision:hintRevision},
    {zone:zoneid,automation:RULE,role:'tageslicht_kandidat',entity_id:CAND,revision:hintRevision}]:[];
  const {zones:[zone]}=prepareHaZones({labels,entities,areas:[],devices:[],states,programs:{[RULE]:program},helper_hints},'snap');
  const facts=new Map([[zone,zoneFacts(zone)]]),calls=[];
  const doc={getElementById:()=>null,createElement:tag=>({
    tag,dataset:{},children:[],ownerDocument:doc,attributes:{},
    setAttribute(k,v){this.attributes[k]=v;},removeAttribute(k){delete this.attributes[k];},
    get isConnected(){return this===host||!!this.parentElement?.isConnected;},
    append(...nodes){for(const node of nodes){this.children.push(node);node.parentElement=this;}},
    replaceChildren(){for(const n of this.children)n.parentElement=null;this.children=[];},
    get textContent(){return this._text??'';},set textContent(text){this._text=text;this.replaceChildren();},
    querySelector(s){return all(this).find(n=>s===n.tag||s==='.'+n.className);},
    querySelectorAll(s){return s==='[data-live-caption]'?all(this).filter(n=>n.dataset.liveCaption!==undefined):
      s==='[data-direct-member]'?all(this).filter(n=>n.dataset.directMember):[];},
    get valueAsNumber(){return Number(this.value);},checkValidity(){return Number.isFinite(this.valueAsNumber)&&Number(this.min)<=this.valueAsNumber&&this.valueAsNumber<=Number(this.max)&&Number.isInteger((this.valueAsNumber-Number(this.min))/Number(this.step));}
  })};
  const host=doc.createElement('main');
  const live=showZoneControls({host,zones:[zone],zone,facts,index:memberIndex([zone]),labels:new Map(),
    visit:el=>{doc.focus=el;return true;},current:()=>true,selected:true,
    goRule:id=>calls.push(['rule',id]),showMember:id=>calls.push(['member',id]),
    actions:{openQuick:assert.fail,openEntity:(row,current,origin,action,data)=>{assert.equal(current(),true);calls.push([row.entity_id,action,data]);}},
    format:reportText,preferences:{section:'detail',module:'light',defaults:new Map()}});
  const change=(entity_id,state,attributes,second)=>live.readings(acceptReadings([zone],[{
    entity_id,member_id:idBy.get(entity_id),device_id:null,state,attributes,last_updated:'2027-01-01T10:00:0'+second+'Z'}]));
  return {zone,facts:facts.get(zone),host,live,calls,change,openRules:()=>all(host).find(n=>n.dataset.module==='rules').onclick()};
}
test('Prozent-Messvergleich ist nicht Luxwert oder Dimmleistung und nutzt vorhandenen Entwurf',async()=>{
  const {zone,host,calls}=await mount();
  assert.equal(zone.programs[0].lightBindings.comparisons[0].kind,'percent_gate');
  const card=all(host).find(n=>n.dataset.lightContext===RULE);
  assert.match(words(card),/Prozent-Messvergleich · keine Dimmleistung.*40 %.*Ziel 60 %.*Kein Laufbeleg/);
  const helpers=all(host).filter(n=>n.dataset.ruleHelperId===GOAL);
  assert.equal(helpers.length,1);const input=all(helpers[0]).find(n=>n.tag==='input');
  const button=all(helpers[0]).find(n=>n.tag==='button'&&n.textContent==='Helferwert prüfen');
  assert.equal(calls.length,0);input.value='62';input.oninput();assert.equal(button.disabled,true);
  input.value='65';input.oninput();assert.equal(button.disabled,false);button.onclick();
  assert.deepEqual(calls,[[GOAL,'input_number.set_value',{value:65}]]);
});
test('Lux-Schaltschwelle bleibt getrennt und Alt-Einheit nur lesend',async()=>{
  const {zone,host,calls}=await mount({mode:'lux',legacy:true});
  assert.equal(zone.programs[0].lightBindings.comparisons[0].editable,false);
  const card=all(host).find(n=>n.dataset.lightContext===RULE);
  assert.match(words(card),/Lux-Schaltschwelle.*20 lx.*60 \[lux\].*Einheit prüfen.*nur lesend/);
  assert.match(words(card),/Aktueller Vergleich offen: Einheiten gehen nicht zusammen/);
  assert.ok(!all(host).some(n=>n.dataset.ruleHelperId===GOAL));assert.equal(calls.length,0);
});
test('Deklarierter dynamischer Plan mit eingeschalteten Nebenleuchten meldet möglichen Pausenhinweis, keine Makroausläufe',async()=>{
  const {zone,host,change,calls}=await mount({mode:'dynamic'});
  const c=all(host).find(n=>n.dataset.lightContext===RULE);
  assert.match(words(c),/Deklarierte dynamische Zielwertregelung.*Innenmessung 20 lx.*Zieldeckung 60 %.*Tageslichtschätzung Zuordnung offen.*Leuchten-Dimmwert 50 %/);
  assert.match(words(c),/Möglicher Pausenhinweis · Weitere Lichtquellen melden EIN.*kein Sensorfehler nachgewiesen/);
  change(OTHER,'off',{},2);
  assert.doesNotMatch(words(c),/Weitere Lichtquellen melden EIN/);
  assert.match(words(c),/Tageslichtschätzung nicht lokal zugeordnet/);
  assert.equal(zone.helperHints.length,2);
  assert.equal(calls.length,0);
});
test('Unbekannter Schätzwert ohne beobachtete Nebenlichtpause bleibt neutral und außerhalb physischer Module',async()=>{
  const {facts,host,calls}=await mount({mode:'dynamic',missing:false,otherState:'off'});
  const c=all(host).find(n=>n.dataset.lightContext===RULE);
  assert.match(words(c),/Tageslichtschätzung Nicht verfügbar/);
  assert.match(words(c),/Tageslichtschätzung fehlt.*Verfügbarkeit.*kein Defekt nachgewiesen/);
  assert.doesNotMatch(words(c),/Möglicher Pausenhinweis · Weitere Lichtquellen/);
  assert.ok(!facts.groups.lux.some(e=>e.row.entity_id===EST));
  assert.ok(!facts.groups.presence.some(e=>e.row.entity_id===CAND));
  assert.equal(calls.length,0);
});
test('Scope, alte Revision, falsche Units oder fremde Rolle liefern keinen neuen Bezug',async()=>{
  for(const tweak of [c=>{c.zone_id='foreign';},c=>{c.revision='b'.repeat(64);},c=>{c.comparisons[0].source.member_id=mid(3);},
    c=>{c.comparisons[0].source.unit='lx';},c=>{c.comparisons.push({...c.comparisons[0]});},c=>{delete c.plan;c.bad=null;}]){
    const {zone,host,calls}=await mount({tweak});
    assert.equal(zone.programs[0].lightBindings,null);
    assert.ok(!all(host).some(n=>n.dataset.lightContext===RULE));assert.equal(calls.length,0);
  }
});
test('Fehlende native Schätz-/Kandidatenlabels nur Vorschlag der passenden Revision',async()=>{
  for(const hintRevision of [rev,'b'.repeat(64)]){
    const {zone,host,calls,openRules}=await mount({mode:'dynamic',hintRevision});
    assert.equal(zone.helperHints.length,hintRevision===rev?2:0);
    assert.ok(!zone.input.deviceContent.entity_metadata.some(r=>[EST,CAND].includes(r.entity_id)));
    openRules();
    if(hintRevision===rev){assert.match(words(host),/Tageslichtschätzung · kein physischer Lux-Sensor.*sensor\.estimate/);}
    else assert.doesNotMatch(words(host),/sensor\.estimate/);
    assert.equal(calls.length,0);
  }
});

test('Ausschaltgrenze und Schwellendurchgang behalten ihre tatsächliche Aktion',async()=>{
  const {host,calls}=await mount({mode:'lux',tweak(c,p){
    Object.assign(c.comparisons[0],{effect:'light.turn_off',direction:'above',origin:'trigger'});
    p.steps[2].label='light.turn_off';
  }});
  const card=all(host).find(n=>n.dataset.lightContext===RULE);
  assert.match(words(card),/Ausschaltgrenze.*Schwellendurchgang/);
  assert.doesNotMatch(words(card),/Einschaltgrenze/);
  assert.equal(calls.length,0);
});
test('Unklare Rolle bleibt im Regelbezug sichtbar und bietet keine modulbedingte Werteänderung',async()=>{
  const {host,calls}=await mount({mode:'lux',tweak(c,p){
    delete p.light_context;
    p.steps[1].references.push(GOAL);
    p.steps[1].original_only=true;
  }});
  assert.ok(!all(host).some(n=>n.dataset.lightContext===RULE));
  const editor=all(host).find(n=>n.dataset.ruleHelperId===GOAL);
  assert.ok(editor);
  assert.match(words(editor),/Fachliche Rolle nicht eindeutig/);
  assert.ok(!all(editor).some(n=>n.textContent==='Helferwert prüfen'));
  assert.ok(all(editor).some(n=>n.textContent==='Zur Helferkarte'));
  assert.equal(calls.length,0);
});


test('Current Lux comparison is strict and updates without claiming the historical branch',async()=>{
  const {host,change,calls}=await mount({mode:'lux'});
  const c=all(host).find(n=>n.dataset.lightContext===RULE),setup=all(host).find(n=>n.dataset.setupLightComparison===RULE);
  assert.ok(c&&setup);
  const both=pattern=>{for(const node of [c,setup])assert.match(words(node),pattern);};
  both(/Konfiguration: <.*Ziel 60 lx/);
  both(/Aktueller Zahlenvergleich erfüllt; tatsächliche Zweigauswertung offen/);
  change(GOAL,'20',attrs('lx'),1);
  both(/Aktueller Zahlenvergleich nicht erfüllt/);
  change(GOAL,'10',attrs('lx'),2);
  both(/Aktueller Zahlenvergleich nicht erfüllt/);
  change(GOAL,'unknown',attrs('lx'),3);
  both(/Aktueller Vergleich offen: Mess- oder Zielwert fehlt/);
  assert.equal(calls.length,0);
});
test('Current trigger sample does not attest a threshold crossing',async()=>{
  const {host,change,calls}=await mount({mode:'lux',tweak(c,p){
    Object.assign(c.comparisons[0],{effect:'light.turn_off',direction:'above',origin:'trigger'});
    p.steps[2].label='light.turn_off';
  }});
  const c=all(host).find(n=>n.dataset.lightContext===RULE);
  assert.match(words(c),/Wert liegt aktuell unter der Schwelle; ein Schwellendurchgang ist damit nicht belegt/);
  change(RAW,'80',{device_class:'illuminance',unit_of_measurement:'lx'},1);
  assert.match(words(c),/Wert liegt aktuell über der Schwelle; ein Schwellendurchgang ist damit nicht belegt/);
  assert.doesNotMatch(words(c),/Aktueller Zahlenvergleich erfüllt/);
  assert.deepEqual(calls,[]);
});
test('Dynamic light module distinguishes all simultaneous pause indicators and persistent uncertainty',async()=>{
  const {host,change,calls}=await mount({mode:'dynamic',missing:false,estimateState:'12',otherState:'on',fullPlan:true});
  const c=all(host).find(n=>n.dataset.lightContext===RULE),setup=all(host).find(n=>n.dataset.setupDynamicStatus===RULE);
  assert.ok(c&&setup);
  change(ENABLE,'off',{},1);change(MANUAL,'on',{},1);
  for(const node of [c,setup]){
    const text=words(node);
    assert.match(text,/Weitere Lichtquellen melden EIN/);
    assert.match(text,/Dimmfreigabe AUS gemeldet/);
    assert.match(text,/Manuelle Sperre EIN gemeldet/);
    assert.match(text,/Regelschritt und Wirkung bleiben offen/i);
    assert.match(text,/keine Makroauswertung/);
    assert.doesNotMatch(text,/Regelung pausiert|Erwartete Pause|Regelschritt ausgeführt/);
  }
  change(OTHER,'off',{},2);change(ENABLE,'on',{},2);change(MANUAL,'off',{},2);
  assert.doesNotMatch(words(setup),/Möglicher Pausenhinweis/);
  assert.match(words(setup),/Konfigurierte Eingänge gemeldet\. Tatsächlicher Regelschritt und Wirkung bleiben offen/);
  change(EST,'unavailable',{device_class:'illuminance',unit_of_measurement:'lx'},3);
  assert.match(words(setup),/Tageslichtschätzung fehlt/);
  change(MANUAL,'unknown',{},4);
  assert.match(words(setup),/Manuelle Sperre \(Meldung offen\)/);
  assert.doesNotMatch(words(setup),/Konfigurierte Eingänge gemeldet\./);
  assert.equal(calls.length,0);
});
test('Dynamic plan without qualified guard inputs never claims that every input is reported',async()=>{
  const {host,calls}=await mount({mode:'dynamic',otherState:'off',missing:false,estimateState:'12',ruleState:'off'});
  const line=all(host).find(n=>n.dataset.setupDynamicStatus===RULE);
  assert.match(words(line),/Regel deaktiviert laut HA/);
  assert.match(words(line),/Manuelle Sperre \(Zuordnung offen\)/);
  assert.match(words(line),/Dimmfreigabe \(Zuordnung offen\)/);
  assert.doesNotMatch(words(line),/Konfigurierte Eingänge gemeldet\./);
  assert.deepEqual(calls,[]);
});

test('Invalid declared reference is not converted into a known dynamic target or applied regulation',async()=>{
  const {host,change,calls}=await mount({mode:'dynamic',missing:false,estimateState:'12',otherState:'off',fullPlan:true});
  const setup=all(host).find(n=>n.dataset.setupDynamicStatus===RULE);
  assert.match(words(setup),/Konfigurierte Eingänge gemeldet/);
  change(REF,'0',attrs('lx'),1);
  assert.match(words(setup),/Raumreferenz \(Wert außerhalb des vorgesehenen Bereichs\)/);
  assert.doesNotMatch(words(setup),/Konfigurierte Eingänge gemeldet\./);
  assert.match(words(setup),/keine Makroauswertung/);
  assert.equal(calls.length,0);
});
test('A request is not a physical light action even where the comparison currently meets its threshold',async()=>{
  const {host,calls}=await mount({mode:'lux',tweak(c){c.comparisons[0].effect='request';}});
  const setup=all(host).find(n=>n.dataset.setupLightComparison===RULE);
  assert.match(words(setup),/Startanfrage · Wirkung nicht belegt.*Aktueller Zahlenvergleich erfüllt.*tatsächliche Zweigauswertung offen/);
  assert.doesNotMatch(words(setup),/Einschaltgrenze|Ausschaltgrenze/);
  assert.equal(calls.length,0);
});

test('Missing additional light inputs remain visible alongside the known possible pause',async()=>{
  const {host,change,calls}=await mount({mode:'dynamic',missing:false,estimateState:'12',otherState:'on',fullPlan:true,
    tweak(c){c.plan.other_total=2;}});
  const setup=all(host).find(n=>n.dataset.setupDynamicStatus===RULE);
  assert.match(words(setup),/Weitere Lichtquellen melden EIN \(1 von 2\)/);
  assert.match(words(setup),/Nebenleuchten nicht vollständig zugeordnet oder gemeldet/);
  change(OTHER,'off',{},1);
  assert.doesNotMatch(words(setup),/Weitere Lichtquellen melden EIN/);
  assert.match(words(setup),/Nebenleuchten nicht vollständig zugeordnet oder gemeldet/);
  assert.doesNotMatch(words(setup),/Konfigurierte Eingänge gemeldet\./);
  assert.equal(calls.length,0);
});

test('Same dynamic measured/declared quantities in setup and rule, with no retained dim value on OFF',async()=>{
  const {host,change,calls}=await mount({mode:'dynamic',missing:false,estimateState:'12',otherState:'off',fullPlan:true});
  const setup=all(host).find(n=>n.dataset.setupDynamicValues===RULE),detail=all(host).find(n=>n.dataset.lightContext===RULE);
  assert.ok(setup&&detail);
  const both=pattern=>{for(const node of [setup,detail])assert.match(words(node),pattern);};
  both(/Innenmessung 20 lx.*Raumreferenz 40 lx.*Zieldeckung 60 %.*Hauptleuchte EIN gemeldet.*Leuchten-Dimmwert 50 %/);
  change(MAIN,'off',{brightness:128},1);
  both(/Hauptleuchte AUS gemeldet.*Leuchten-Dimmwert kein aktueller Dimmwert/);
  for(const node of [setup,detail])assert.doesNotMatch(words(node),/Leuchten-Dimmwert 50 %/);
  change(MAIN,'unavailable',{brightness:128},2);
  both(/Hauptleuchte Nicht verfügbar.*Leuchten-Dimmwert Unbekannt/);
  change(MAIN,'on',{brightness:0},3);
  both(/Hauptleuchte EIN gemeldet.*Leuchten-Dimmwert 0 %/);
  change(RAW,'25',{device_class:'illuminance',unit_of_measurement:'lx'},4);
  both(/Innenmessung 25 lx.*Raumreferenz 40 lx.*Zieldeckung 60 %/);
  assert.match(words(setup),/Lux-Soll und berechneter Regelschritt bleiben offen/);
  assert.deepEqual(calls,[]);
});
