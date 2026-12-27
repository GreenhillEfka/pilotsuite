'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
for(const file of ['../../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/web/app-panel/brain-v7.js']){
 const raw=fs.readFileSync(path.resolve(__dirname,file),'utf8'),start=raw.indexOf('  function updateInventory(states){'),end=raw.indexOf('  function drawLevel(',start);assert(start>=0&&end>start);
 const lightStart=raw.indexOf('function brainLightReport('),lightEnd=raw.indexOf('// Associations are configured only;',lightStart);assert(lightStart>=0&&lightEnd>lightStart);
 const fmt=raw.indexOf('  const metricsFormat='),limit=raw.indexOf('  const updateSensors=states=>',fmt);assert(fmt>=0&&limit>fmt);
 const group=raw.slice(raw.indexOf('const deviceMetricKinds='),raw.indexOf('// Reads only the already projected exact native device group.'));
 const formats=group.replace('export function','function')+raw.slice(fmt,limit);
 const run=(states,ids=Object.keys(states))=>{
  const inventoryValues=new Map(ids.map(id=>[id,{textContent:'initial'}]));
  vm.runInNewContext(formats+raw.slice(lightStart,lightEnd)+'\n'+raw.slice(start,end)+'\nupdateInventory(states);',{states,inventoryValues});
  return Object.fromEntries([...inventoryValues].map(([id,node])=>[id,node.textContent]));
 };
 const row=(id,state,attributes={})=>({entity_id:id,state,attributes});
 test(file+' exact Home Assistant vacuum activity and climate mode are reported without implying heating/cooling action',()=>{
  const vacuum={docked:'An Ladestation',idle:'Inaktiv',cleaning:'Reinigt',paused:'Pausiert',returning:'Kehrt zurück',error:'Fehler'},climate={off:'Modus: Aus',heat:'Modus: Heizen',cool:'Modus: Kühlen',heat_cool:'Modus: Heizen/Kühlen',auto:'Modus: Automatik',dry:'Modus: Entfeuchten',fan_only:'Modus: Lüfter'};
  for(const [domain,labels] of [['vacuum',vacuum],['climate',climate]])for(const [state,label] of Object.entries(labels)){
   const id=domain+'.fixture';assert.equal(run({[id]:row(id,state,{hvac_action:'idle',friendly_name:'Fixture'})})[id],label,state);
  }
 });
 test(file+' domain status stays neutral for invalid, unavailable, foreign, assumed/restored, wrong entity and malformed attributes',()=>{
  const expected='Nicht verfügbar',id='vacuum.fixture',climate='climate.fixture';
  for(const [key,state] of [[id,'unavailable'],[id,'unknown'],[id,'auto'],[id,'__proto__'],[climate,'cleaning'],[climate,'docked'],[climate,'idle'],[climate,'toString']])assert.equal(run({[key]:row(key,state)})[key],expected,key+state);
  for(const [key,state] of [[id,'docked'],[climate,'heat_cool']]){
   for(const attrs of [{assumed_state:true},{restored:true},null,[],true,'bad'])assert.equal(run({[key]:row(key,state,attrs)})[key],expected);
   assert.equal(run({[key]:row('vacuum.foreign',state)})[key],expected);assert.equal(run({[key]:{state,attributes:{}}})[key],expected);
   assert.equal(run(Object.create({[key]:row(key,state)}),[key])[key],expected);assert.equal(run({[key]:row(key,{state})})[key],expected);
  }
  for(const key of ['input_boolean.fixture','media_player.fixture','fan.fixture'])for(const state of ['docked','cleaning','returning','error','heat_cool','auto','dry','fan_only'])assert.equal(run({[key]:row(key,state)})[key],expected,key+state);
  assert.deepEqual(run({[id]:row(id,'cleaning')},['sensor.other']),{'sensor.other':expected});
 });
 test(file+' typed domain status requires own state/attributes and absent or own exact false report flags',()=>{
  const expected='Nicht verfügbar';for(const [id,state,label] of [['vacuum.fixture','docked','An Ladestation'],['climate.fixture','auto','Modus: Automatik']]){
   assert.equal(run({[id]:row(id,state,{restored:false,assumed_state:false})})[id],label);
   for(const flag of ['restored','assumed_state']){
    for(const value of [0,'',null,undefined,'false',true])assert.equal(run({[id]:row(id,state,{[flag]:value})})[id],expected,flag+String(value));
    const attrs=Object.create({[flag]:false});assert.equal(run({[id]:row(id,state,attrs)})[id],expected);
   }
   const inheritedState=Object.assign(Object.create({state}),{entity_id:id,attributes:{}}),inheritedAttrs=Object.assign(Object.create({attributes:{}}),{entity_id:id,state});
   assert.equal(run({[id]:inheritedState})[id],expected);assert.equal(run({[id]:inheritedAttrs})[id],expected);
   for(const malformed of [Object.assign([],{entity_id:id,state,attributes:{}}),Object.assign(()=>{},{entity_id:id,state,attributes:{}})])assert.equal(run({[id]:malformed})[id],expected);
  }
 });
 test(file+' small sensor readings keep their sign on the badge, title, accessible name and inventory',()=>{
  const a=raw.indexOf('    for(const [key,entry] of numericPins){'),b=raw.indexOf('    for(const [key,{pin,badge,value,label,dimmable}] of lightRows){',a);
  assert(a>=0&&b>a);
  const id='sensor.fixture',pin={getAttribute(){return this.name;},setAttribute(k,v){assert.equal(k,'aria-label');this.name=v;}},badge={};
  for(const [state,unit,text] of [['0.001','lx','0,001 lx'],['-0.001','°C','-0,001 °C'],['0','lx','0 lx'],['-0','°C','0 °C'],['21.234','°C','21,23 °C'],['unknown','lx',null],
    ['1e-400','lx',null],['-1e-400','lx',null],['-.10E-399','°C',null],['-0.00E-400','lx','0 lx'],
    ['1e-300','lx','1e-300 lx'],['-1.25e-300','°C','-1,25e-300 °C'],['5e-324','lx','5e-324 lx'],['-1e-300','lx',null]]){
   const states={[id]:row(id,state,{unit_of_measurement:unit})},numericPins=new Map([[id,{pin,badge,label:'Sensor',expectedUnit:unit}]]);
   vm.runInNewContext(formats+raw.slice(a,b),{states,numericPins,psEntityGlyph:()=>'',setData(){},setHidden(n,v){n.hidden=v;}});
   const title='Sensor · '+(text??'Messwert nicht verfügbar');
   assert.equal(badge.textContent,text??'—');assert.equal(badge.hidden,false);assert.equal(pin.title,title);
   assert.equal(pin.name,title+': Verlauf anzeigen');assert.equal(run(states)[id],text??'Nicht verfügbar');
   states[id].attributes.device_class=unit==='lx'?'illuminance':'temperature';
   const rows=vm.runInNewContext(formats+"brainDeviceReadingRows({entities:[id]},states).map(r=>metricText(r.value)+' '+r.unit)",{id,states});
   assert.deepEqual(Array.from(rows),text===null?[]:[text]);
  }
 });
 test(file+' existing light dimming, switch, numeric and generic status labels unchanged',()=>{
  const states={'light.fixture':row('light.fixture','on',{brightness:128}),'switch.fixture':row('switch.fixture','off'),'sensor.fixture':row('sensor.fixture','21.5',{unit_of_measurement:'°C'}),'input_number.fixture':row('input_number.fixture','42'),'media_player.fixture':row('media_player.fixture','playing'),'binary_sensor.fixture':row('binary_sensor.fixture','on'),'fan.fixture':row('fan.fixture','off')};
  assert.deepEqual(run(states),{'light.fixture':'Ein · 50 %','switch.fixture':'Aus','sensor.fixture':'21,5 °C','input_number.fixture':'42','media_player.fixture':'Wiedergabe','binary_sensor.fixture':'Ein','fan.fixture':'Aus'});
 });
}
