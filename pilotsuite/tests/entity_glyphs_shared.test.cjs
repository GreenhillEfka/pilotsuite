const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const {psEntityGlyph:g,psSetEntityGlyph:set}=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../scripts/entity_glyphs_shared.js'),'utf8')+'\n;({psEntityGlyph,psSetEntityGlyph})');
test('entity glyphs only classify exact reported capabilities and compatible units',()=>{
 for(const [kind,unit] of [['temperature','°C'],['humidity','%'],['power','W'],['energy','kWh'],['carbon_dioxide','ppm'],['illuminance','lx']]){
  const row={entity_id:'sensor.fixture',state:'1',attributes:{device_class:kind,unit_of_measurement:unit}};
  assert.equal(g('sensor.fixture',row,unit),kind);
  assert.equal(g('sensor.other',row),'sensor');
  assert.equal(g('sensor.fixture',row,'incorrect'),'sensor');
  assert.equal(g('sensor.fixture',{...row,attributes:{...row.attributes,assumed_state:true}}),'sensor');
  assert.equal(g('sensor.fixture',{...row,attributes:{...row.attributes,unit_of_measurement:'incorrect'}}),'sensor');
 }
 assert.equal(g('sensor.temperature',{attributes:{unit_of_measurement:'°C'}}),'sensor');
 assert.equal(g('binary_sensor.foo',{attributes:{device_class:'motion'}}),'presence');
 assert.equal(g('binary_sensor.foo',{attributes:{device_class:'door'}}),'opening');
 for(const [domain,kind] of [['climate','climate'],['vacuum','vacuum'],['fan','fan'],['media_player','media'],['camera','camera'],['light','light'],['cover','cover'],['switch','switch'],['automation','device']])assert.equal(g(domain+'.test'),kind);
 const outlet={entity_id:'switch.test',state:'on',attributes:{device_class:'outlet'}};
 assert.equal(g('switch.test',outlet),'outlet');assert.equal(g('switch.test',{...outlet,state:'unavailable'}),'switch');
 assert.equal(g('switch.other',outlet),'device');
});
test('repeated glyph snapshots produce no dataset attribute writes',()=>{
 let writes=0;const node={dataset:new Proxy({}, {set(target,key,value){writes++;target[key]=value;return true;}})};
 set(node,'power');assert.equal(writes,2);
 for(let i=0;i<100;i++)set(node,'power');assert.equal(writes,2);
 set(node,'energy');assert.equal(writes,4);set(node,'invalid');assert.equal(writes,6);
});
