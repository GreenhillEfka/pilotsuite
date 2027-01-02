const assert=require('node:assert/strict');
const test=require('node:test');
const web='../pilotsuite/web/';
async function load(option={}){
  const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
  const {zoneFacts}=await import(web+'ha-zone-controls.mjs');
  const {presenceLightDraft}=await import(web+'ha-zone-helpers.mjs');
  const labels=['habitus_zone','z'].map(label_id=>({label_id,name:label_id}));
  const areas=['a','b','logical',...Array.from({length:6},(_,i)=>'technical'+i)].map(area_id=>({area_id,temperature_entity_id:null,humidity_entity_id:null}));
  const discovery_areas=areas.map(a=>({area_id:a.area_id,label_id:'z'}));
  const states=[],entities=[],devices=[];
  function add(entity_id,area_id,state,device_class,unit,anchor=false,platform='fixture'){
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,platform,area_id,labels:anchor?['habitus_zone','z']:['z'],hidden_by:null,disabled_by:null});
    const attributes={friendly_name:'gleich',device_class}; if(unit)attributes.unit_of_measurement=unit;
    states.push({entity_id,state,attributes,last_updated:'2027-01-01T10:00:00Z'});
  }
  add('binary_sensor.anchor','logical','on','occupancy',null,true);
  add('binary_sensor.motion_a','a','on','motion');
  add('light.a','a','off');
  if(option.two){add('binary_sensor.motion_b','b','off','motion');add('light.b','b','off');}
  add('sensor.lux_a',option.cross?'b':'a','0','illuminance','lx',false,option.cross?'group':'fixture');
  if(option.technical){
    add('sensor.technical','technical0','22','temperature','°C');
    entities.at(-1).entity_category=option.technical;
  }
  if(option.diagnosticLux)entities.find(e=>e.entity_id==='sensor.lux_a').entity_category='diagnostic';
  const {zones:[z]}=prepareHaZones({labels,entities,areas,devices,states,discovery_areas},'fixture');
  const v=zoneFacts(z),lit=v.groups.light.find(e=>e.row.entity_id===(option.two?'light.b':'light.a')).row;
  return {draft:presenceLightDraft(z,v,lit),ids:v.groups.light.map(x=>x.row.entity_id),categories:[...z.nativeCategories.values()]};
}
test('Two actual rooms retain their listed lights, no automatic cross-room draft',async()=>{
  const f=await load({two:true});
  assert.deepEqual(f.ids,['light.a','light.b']);assert.equal(f.draft,null);
});
test('Empty technical/anchor areas do not suppress a one-room zero-lux draft',async()=>{
  const f=await load();assert.equal(f.draft.target,'light.a');assert.equal(f.draft.lux,'sensor.lux_a');
});
test('Even if a grouped lux source is not itself counted as a direct room, known foreign-area relation never prefills it',async()=>{
  const f=await load({cross:true});assert.equal(f.draft,null);
});

test('Explicit native diagnostic/config environmental sensor in technical area is not a second room',async()=>{
  for(const category of ['diagnostic','config']){
    const f=await load({technical:category});
    assert.deepEqual(f.categories,[category]);assert.equal(f.draft.target,'light.a');
  }
});
test('Technical lux alone is not silently selected as independent room source',async()=>{
  const f=await load({diagnosticLux:true});
  assert.equal(f.draft,null);assert.equal(f.categories[0],'diagnostic');
});
