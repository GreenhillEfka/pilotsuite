const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone_camera_detail.js'),'utf8');
const sandbox={module:{exports:{}}};vm.runInNewContext(source.replaceAll('export function','function')+';module.exports={cameraWatchScope,cameraScopeAffected};',sandbox);
const {cameraWatchScope:parse,cameraScopeAffected:affected}=sandbox.module.exports;
const raw={schema:'pilotsuite/camera-watch/1',entity_ids:['binary_sensor.work','camera.office'],registry_ids:['anchor-id','camera-id'],area_ids:['office'],device_ids:['camera-device'],label_ids:['habitus_zone','work']};
test('camera watch binds only exact dependency IDs, rejects invalid proof',()=>{
 const scope=parse(raw,'binary_sensor.work','camera.office');assert.ok(scope);
 assert.equal(parse(raw,'binary_sensor.other','camera.office'),null);
 assert.equal(parse({...raw,entity_ids:['binary_sensor.work','camera.office','camera.foreign']},'binary_sensor.work','camera.office'),null);
 assert.equal(parse({...raw,device_ids:['https://outside']},'binary_sensor.work','camera.office'),null);
 assert.equal(parse({...raw,area_ids:['office','office']},'binary_sensor.work','camera.office'),null);
});
test('unrelated registry events and exact display-name changes do not invalidate; exact membership loss does',()=>{
 const scope=parse(raw,'binary_sensor.work','camera.office');
 for(const [type,data] of [
  ['entity_registry_updated',{action:'update',entity_id:'camera.other',changes:{labels:['other']}}],
  ['entity_registry_updated',{action:'update',entity_id:'camera.office',changes:{name:'New name'}}],
  ['area_registry_updated',{action:'update',area_id:'different',changes:{labels:['work']}}],
  ['device_registry_updated',{action:'update',device_id:'other-device',changes:{area_id:'office'}}],
  ['label_registry_updated',{action:'remove',label_id:'other'}]
 ])assert.equal(affected(scope,type,data),false);
 for(const [type,data] of [
  ['entity_registry_updated',{action:'update',entity_id:'camera.office',changes:{labels:['work']}}],
  ['entity_registry_updated',{action:'remove',entity_id:'binary_sensor.work'}],
  ['entity_registry_updated',{action:'update',entity_id:'camera.new',old_entity_id:'camera.office'}],
  ['entity_registry_updated',{action:'update',entity_id:'binary_sensor.new',new_labels:['habitus_zone','work']}],
  ['area_registry_updated',{action:'update',area_id:'office',changes:{labels:[]}}],
  ['device_registry_updated',{action:'update',device_id:'camera-device',changes:{area_id:'new'}}],
  ['label_registry_updated',{action:'remove',label_id:'work'}]
 ])assert.equal(affected(scope,type,data),true);
});
