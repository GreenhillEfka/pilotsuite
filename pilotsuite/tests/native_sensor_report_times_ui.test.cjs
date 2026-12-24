'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['App','../pilotsuite/web/app-panel/zone-v27.js']]){
 const source=fs.readFileSync(path.join(__dirname,file),'utf8'),context={HTMLElement:class{},customElements:{get(){},define(){}}};
 vm.runInNewContext(source+'\nthis.underTest=psZoneSensorReportTimes;',context);
 const validate=context.underTest,anchor='binary_sensor.anchor',owner='a'.repeat(32),entity='sensor.temp',id='b'.repeat(32);
 const t=n=>'2026-01-02T03:04:0'+n+'.123456+00:00';
 const row={entity,registry_id:id,state_status:'reported',time_status:'observed',last_changed:t(1),last_updated:t(2),last_reported:t(3)};
 const registry={[anchor]:{entity_id:anchor,id:owner,labels:['habitus_zone','z']},[entity]:{entity_id:entity,id,labels:['z']}};
 const data={visual_id:'registry:'+owner,sensors:{truncated:false,items:[{entity,unit:'°C',state:'21.5'}]},label_membership:{truncated:false,items:[{entity,relation:'assignment',label_ids:['z']}]},
  sensor_report_times:{schema:'pilotsuite/zone-sensor-report-times/1',basis:'ha_state_machine_timestamps_only',anchor,owner_registry_id:owner,evaluated_at:t(4),coverage:'complete_authorized_roster',truncated:false,items:[row]}};
 const value=(r=data.sensor_report_times,registryArg=registry,other={})=>validate({...data,...other,sensor_report_times:r},anchor,registryArg);
 test(surface+' exact closed report schema, owner, roster and current exposed identity',()=>{
  const checked=value();assert.equal(checked.items.get(entity).registry_id,id);assert.equal(checked.evaluated_at,t(4));
  // The actual stock display map may omit registry IDs; server remains sole source.
  assert(value(data.sensor_report_times,{[anchor]:{entity_id:anchor,labels:['habitus_zone','z']},[entity]:{entity_id:entity,labels:['z']}}));
  assert.equal(value(data.sensor_report_times,null),null);assert.equal(value(data.sensor_report_times,{[anchor]:registry[anchor]}),null);
  assert.equal(value(data.sensor_report_times,{...registry,[entity]:{...registry[entity],id:'c'.repeat(32)}}),null);
  assert.equal(value(data.sensor_report_times,{...registry,[entity]:{...registry[entity],labels:[]}}),null);
  assert.equal(value(data.sensor_report_times,registry,{visual_id:'registry:'+'c'.repeat(32)}),null);
  for(const bad of [{...data.sensor_report_times,extra:1},{...data.sensor_report_times,anchor:'binary_sensor.other'},
   {...data.sensor_report_times,owner_registry_id:'c'.repeat(32)},{...data.sensor_report_times,truncated:true},
   {...data.sensor_report_times,coverage:'partial_authorized_roster'},{...data.sensor_report_times,items:[{...row,registry_id:owner}]},
   {...data.sensor_report_times,items:[{...row,entity:'sensor.other'}]}])assert.equal(value(bad),null);
 });
 test(surface+' exact ordered canonical server timestamps; missing remains missing',()=>{
  const partial={...row,time_status:'partial',last_reported:null};assert.equal(value({...data.sensor_report_times,items:[partial]}).items.get(entity).last_reported,null);
  for(const bad of [{...row,last_reported:t(5)},{...row,last_changed:t(3)},{...row,last_updated:'2026-02-31T03:04:02.123456+00:00'},
    {...row,last_changed:'2026-01-02T03:04:01.123Z'},{...row,last_changed:'2026-01-02T04:04:01.123456+01:00'},
    {...row,time_status:'partial'},{...row,state_status:'unknown'},{...row,raw:'unexpected'}])assert.equal(value({...data.sensor_report_times,items:[bad]}),null);
  const unknown={...row,state_status:'unknown',time_status:'unknown',last_changed:null,last_updated:null,last_reported:null};
  assert(value({...data.sensor_report_times,items:[unknown]},registry,{sensors:{...data.sensors,items:[{entity,unit:'°C',state:'unknown'}]}}));
 });
}
