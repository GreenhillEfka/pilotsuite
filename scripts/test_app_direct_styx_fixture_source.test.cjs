'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
// Pure extracted actual producer/validator; no HA/Core process, Browser,
// provider, request or permission. Python's AST harness creates inert rows.
const source=fs.readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8');
const slice=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);assert(i>=0&&j>i);return source.slice(i,j);};
const code=slice('const editorExact=','function editorRegistryAnswer(')+slice('const zoneLabelSame=','function zoneLabelEntry(')+slice('const directStyxHumiditySpecs=','function selectedEffect(');
const gate=new Function('require',code+';return {directStyxHumiditySeed,directStyxHumidityRegistry,directStyxHumidityStateWitness};')(require);
const generated=JSON.parse(cp.execFileSync(process.env.PYTHON||'python',['-B',path.join(__dirname,'test_app_direct_styx_fixture_source.py'),'--emit-receipt'],{encoding:'utf8'}));
const seed=gate.directStyxHumiditySeed(generated);assert(seed);
const rows=()=>seed.map(row=>({entity_id:row.entity_id,id:row.registry_id,unique_id:row.unique_id,platform:row.platform,area_id:row.area_id,labels:[...row.labels],hidden_by:null,disabled_by:null,name:row.name}));
const holder=()=>({host:{hass:{states:Object.fromEntries(seed.map(row=>[row.entity_id,{entity_id:row.entity_id,state:row.state,attributes:{device_class:row.device_class,unit_of_measurement:row.unit_of_measurement,friendly_name:row.name}}]))}}});
const mutateSeed=(i,delta)=>({...generated,styx_fixture:{rows:generated.styx_fixture.rows.map((row,k)=>k===i?{...row,...delta}:row)}});
test('current Core source-produced exact humidity/decoy receipts accepted; all foreign or ambiguous roster mutations denied',()=>{
 assert.equal(seed.length,4);assert(Object.isFrozen(seed)&&seed.every(row=>Object.isFrozen(row)&&Object.isFrozen(row.labels)));
 for(const [i,change] of [[0,{state:'42.6'}],[0,{device_class:'moisture'}],[0,{unit_of_measurement:'g/m³'}],[0,{hidden_by:'user'}],[0,{disabled_by:'user'}],[0,{area_id:null}],[0,{registry_id:seed[1].registry_id}],[1,{device_class:'humidity'}],[2,{unit_of_measurement:'%'}],[3,{labels:['direct_fixture_zone']}],[3,{area_id:generated.area}],[0,{extra:'foreign'}],[0,{unique_id:'other'}]])assert.equal(gate.directStyxHumiditySeed(mutateSeed(i,change)),null);
 for(const bad of [{...generated,styx_fixture:{rows:generated.styx_fixture.rows.slice(1)}},{...generated,styx_fixture:{rows:[...generated.styx_fixture.rows,generated.styx_fixture.rows[0]]}},{...generated,styx_fixture:{rows:[...generated.styx_fixture.rows].reverse()}},{...generated,area:''}])assert.equal(gate.directStyxHumiditySeed(bad),null);
});
test('existing stock Registry answer must contain all four exact visible identities, one each and no foreign assignment',()=>{
 assert(gate.directStyxHumidityRegistry(rows(),seed));
 for(const [i,delta] of [[0,{id:seed[1].registry_id}],[0,{unique_id:'foreign'}],[0,{hidden_by:'user'}],[0,{disabled_by:'user'}],[1,{platform:'other'}],[3,{area_id:generated.area}],[3,{labels:['direct_fixture_zone']}],[0,{name:'foreign'}]]){const r=rows();Object.assign(r[i],delta);assert(!gate.directStyxHumidityRegistry(r,seed));}
 for(const r of [rows().slice(1),[...rows(),rows()[0]],[...rows(),{...rows()[0],entity_id:'sensor.foreign'}],[...rows(),{...rows()[0],id:'f'.repeat(32),entity_id:'sensor.foreign'}]])assert(!gate.directStyxHumidityRegistry(r,seed));
});
test('same already-owned stock State witness checks admitted and all decoy values, never accepts missing or inherited samples',()=>{
 const good=holder();assert(gate.directStyxHumidityStateWitness(good,seed));
 for(const row of seed){const h=holder(),states=h.host.hass.states;delete states[row.entity_id];assert(!gate.directStyxHumidityStateWitness(h,seed));}
 for(const [i,key,value] of [[0,'state','42.6'],[0,'entity_id','sensor.foreign'],[3,'state','42.5']]){const h=holder();h.host.hass.states[seed[i].entity_id][key]=value;assert(!gate.directStyxHumidityStateWitness(h,seed));}
 for(const [i,key,value] of [[1,'device_class','humidity'],[2,'unit_of_measurement','%'],[0,'friendly_name','Foreign']]){const h=holder();h.host.hass.states[seed[i].entity_id].attributes[key]=value;assert(!gate.directStyxHumidityStateWitness(h,seed));}
 const h=holder();h.host.hass.states=Object.create(h.host.hass.states);assert(!gate.directStyxHumidityStateWitness(h,seed));
});
test('only actual Styx mode uses the seed, exact three-answer terminal and no extra wire success claim',()=>{
 assert(source.includes("mainApp?(directStyxMenu?['--main-app','--direct-styx-menu']:(zoneBCrosslinks||zoneBOriginalRepeat)"));
 assert(source.includes('if(styxRegistryAccepted||!directStyxHumidityRegistry(row.result,styxSeed))return false;'));
 assert(source.includes('actual.styx_fixture_unchanged===true&&actual.audit.services===0&&actual.audit.registry===0'));
 const expr=source.match(/styxReceipt=Object\.freeze\((\{width,oneExistingOwner:true,menuEntries:2,localAnswers:3,.*?\})\);/s)?.[1];assert(expr);
 const marker=source.match(/else if\(directStyxMenu\)console\.log\(([^\n]+relative humidity[^\n]+)\);/)?.[1];assert(marker);
 for(const width of [320,1280]){
  const output=new Function('width','return ['+expr+','+marker+'];')(width);
  assert.deepEqual(output,[{width,oneExistingOwner:true,menuEntries:2,localAnswers:3,freePromptDenied:true,humidityPresetRequired:true,humidityExact:true,humidityDecoysExcluded:true,humidityCleared:true,retiredValueCleared:true,additionalRead:false,popup:false,mutation:false,provider:false,chatOpened:false},'PASS stock Main App '+width+', one existing direct owner and two distinct Styx menu entries, selected local temperature, relative humidity and presence, free prompt denied, retired result cleared, no provider, extra auth, custom call or write; Chat not opened in this mode']);
 }
 assert(source.includes("await humidityPreset.evaluate(el=>el.click());assert.equal(await field.inputValue(),'');"));
 assert(source.includes("await field.fill(humidityQuestion);await operate(submit);"));
 assert(source.includes("await operate(humidityPreset);assert.equal(await field.inputValue(),humidityQuestion);await operate(submit);"));
 assert(source.includes('Direct Fixture Zone: Temperatur 18,75 °C. Beim Lesen gemeldeter Einzelmesswert'));
 assert(source.includes('Direct Fixture Zone: Das Präsenzsignal war beim Lesen aktiv.'));
 assert(source.includes('Direct Fixture Zone: Luftfeuchtigkeit 42,5 %. Beim Lesen gemeldeter Einzelmesswert'));
});
