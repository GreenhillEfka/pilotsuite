'use strict';
// Actual zone preparation and existing presence-module rule/HelperEditor
// with synthetic native rows. Nothing can call Home Assistant here.
const test=require('node:test');
const assert=require('node:assert/strict');
const path='../pilotsuite/web/';
const all=n=>[n,...n.children.flatMap(all)],words=n=>all(n).map(x=>x.textContent).join(' ');
const A='binary_sensor.anchor',MOTION='binary_sensor.motion',BASE='input_number.base',MAX='input_number.maximum',TIMER='timer.after',RULE='automation.native';
const rev='a'.repeat(64), mid=i=>'registry:'+i.toString(16).padStart(32,'0');
const zoneid='ha-zone-'+mid(1).slice(9);
const attrs=unit=>({unit_of_measurement:unit,min:0,max:60,step:1});
async function mount({baseUnit='[m]',baseState='5',maximumState='12',tweak=()=>{},missing=false,hintRevision=rev}={}){
  const {prepareHaZones,acceptReadings}=await import(path+'ha-zone-data.mjs');
  const {showZoneControls,zoneFacts}=await import(path+'ha-zone-controls.mjs');
  const {memberIndex}=await import(path+'ha-profile.mjs');
  const {reportText}=await import(path+'ha-presentation.mjs');
  const labels=['habitus_zone','room'].map(label_id=>({label_id,name:'Raum'})),entities=[],states=[];
  const add=(i,entity_id,state,attributes={},zone=['room'])=>{
    const row={entity_id,id:mid(i).slice(9),labels:zone,disabled_by:null,hidden_by:null,platform:entity_id.split('.')[0]};
    if(entity_id===TIMER)row.value_origin='timer';
    entities.push(row);states.push({entity_id,state,last_updated:'2027-01-01T10:00:00Z',
      attributes:{friendly_name:entity_id,...attributes}});
  };
  add(1,A,'on',{device_class:'occupancy'},['habitus_zone','room']);
  add(2,MOTION,'off',{device_class:'motion'});add(3,TIMER,'idle',{duration:'0:05:00'});
  add(4,BASE,baseState,attrs(baseUnit));if(!missing)add(5,MAX,maximumState,attrs('min'));add(6,RULE,'on');
  const adaptive={zone_id:zoneid,label_id:'room',revision:rev,timer:{entity_id:TIMER,member_id:mid(3)},
    parameters:[{role:'basisnachlauf',entity_id:BASE,member_id:mid(4),unit:baseUnit},
      ...(!missing?[{role:'adaptives_maximum',entity_id:MAX,member_id:mid(5),unit:'min'}]:[])]};
  const program={managed:false,revision:rev,partial:true,steps:[
    {kind:'trigger',label:'state',entity:MOTION,references:[MOTION]},
    {kind:'action',label:'timer.start',entity:TIMER,references:[TIMER]}],edges:[[0,1]],adaptive_afterrun:adaptive};
  tweak(adaptive,program);
  const helper_hints=missing?[{zone:zoneid,automation:RULE,role:'adaptives_maximum',entity_id:MAX,revision:hintRevision}]:[];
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
    get valueAsNumber(){return Number(this.value);},checkValidity(){return Number.isFinite(this.valueAsNumber)&&Number(this.min)<=this.valueAsNumber&&this.valueAsNumber<=Number(this.max);}
  })};
  const host=doc.createElement('main');
  const live=showZoneControls({host,zones:[zone],zone,facts,index:memberIndex([zone]),labels:new Map(),
    visit:el=>{doc.focus=el;return true;},current:()=>true,selected:true,
    goRule:id=>calls.push(['rule',id]),showMember:id=>calls.push(['member',id]),
    actions:{openQuick:assert.fail,openEntity:(row,current,origin,action,data)=>{assert.equal(current(),true);calls.push([row.entity_id,action,data]);}},
    format:reportText,preferences:{section:'detail',module:'presence',defaults:new Map()}});
  const change=(entity_id,member_id,state,attributes,second)=>live.readings(acceptReadings([zone],[{
    entity_id,member_id,device_id:null,state,attributes,last_updated:'2027-01-01T10:00:0'+second+'Z'}]));
  return {zone,facts:facts.get(zone),host,live,calls,change,openRules:()=>all(host).find(n=>n.dataset.module==='rules').onclick()};
}
test('Präsenzmodul nutzt genau einen vorhandenen Helfereditor, Legacy-Einheit bleibt lesend',async()=>{
  const {zone,facts,host,calls}=await mount();
  assert.equal(zone.programs[0].adaptiveParameters.length,2);
  assert.deepEqual(zone.programs[0].adaptiveParameters.map(v=>[v.role,v.editable]),[['basisnachlauf',false],['adaptives_maximum',true]]);
  const rule=facts.rules[0];
  assert.ok(rule.refs.some(r=>r.entity_id===MAX));
  assert.ok(!rule.refs.some(r=>r.entity_id===BASE));
  assert.ok(!rule.program.graph.nodes.some(n=>[mid(4),mid(5)].includes(n.member_id)));
  const note=all(host).find(n=>n.dataset.adaptiveRole==='basisnachlauf');
  assert.match(note.textContent,/Basis des Nachlaufmakros.*5 \[m\].*Nur lesen.*Keine Umdeutung/);
  assert.match(words(host),/Wirksame Dauer und laufende Frist bestimmt HA/);
  assert.equal(all(host).filter(n=>n.dataset.ruleHelperId===BASE).length,0);
  const matches=all(host).filter(n=>n.dataset.ruleHelperId===MAX);
  assert.equal(matches.length,1);
  assert.match(words(matches[0]),/Maximum-Parameter des Nachlaufmakros/);
  const input=all(matches[0]).find(n=>n.tag==='input');
  const button=all(matches[0]).find(n=>n.tag==='button'&&n.textContent==='Helferwert prüfen');
  assert.ok(input&&button);assert.equal(calls.length,0);
  input.value='13';input.oninput();assert.equal(button.disabled,false);
  button.onclick();assert.deepEqual(calls,[[MAX,'input_number.set_value',{value:13}]]);
});
test('Lesender Makroparameter folgt exakt der nativen Meldung, nicht altem/fremdem Wert',async()=>{
  const {host,change,calls}=await mount();
  const note=all(host).find(n=>n.dataset.adaptiveRole==='basisnachlauf');
  change(BASE,mid(4),'6',attrs('[m]'),2);
  assert.match(note.textContent,/6 \[m\]/);
  change(BASE,mid(4),'3',attrs('[m]'),1);
  change(BASE,mid(5),'17',attrs('[m]'),3);
  assert.match(note.textContent,/6 \[m\]/);
  assert.equal(calls.length,0);
});
test('Fremde Einheit, Ankerzone, Timer, Revision, doppelte Rolle werden nicht umgedeutet',async()=>{
  for(const tweak of [d=>{d.zone_id='foreign';},d=>{d.revision='b'.repeat(64);},
    d=>{d.timer.member_id=mid(4);},d=>{d.parameters[0].unit='min';},
    d=>{d.parameters[0].member_id=mid(5);},d=>{d.parameters[1].role='basisnachlauf';}]){
    const {zone,host,calls}=await mount({tweak});
    assert.deepEqual(zone.programs[0].adaptiveParameters,[]);
    assert.doesNotMatch(words(host),/Konfigurierte Makroargumente zum Nachlauf/);
    assert.equal(calls.length,0);
  }
});
test('Unbekannter kanonischer Istwert öffnet keine neue Bedienung',async()=>{
  const {zone,host,calls}=await mount({maximumState:'unavailable'});
  const p=zone.programs[0].adaptiveParameters.find(x=>x.role==='adaptives_maximum');
  assert.equal(p.editable,false);
  const note=all(host).find(n=>n.dataset.adaptiveRole==='adaptives_maximum');
  assert.match(note.textContent,/Nicht verfügbar.*Nur lesen.*Istwert oder Bedienbereich prüfen/);
  assert.ok(!all(host).some(n=>n.dataset.ruleHelperId===MAX));
  assert.equal(calls.length,0);
});
test('Fehlendes Label bleibt vorhandener Vorschlag derselben Revision, kein Wert/kein Mitglied',async()=>{
  for(const hintRevision of [rev,'b'.repeat(64)]){
    const {zone,host,calls,openRules}=await mount({missing:true,hintRevision});
    assert.ok(!zone.input.deviceContent.entity_metadata.some(r=>r.entity_id===MAX));
    assert.equal(zone.helperHints.length,hintRevision===rev?1:0);
    openRules();
    if(hintRevision===rev)assert.match(words(host),/Maximum-Parameter des Nachlaufmakros.*input_number\.maximum.*Label/);
    else assert.doesNotMatch(words(host),/input_number\.maximum/);
    assert.equal(calls.length,0);
  }
});
