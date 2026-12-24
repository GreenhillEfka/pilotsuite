'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 for(const file of ['../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/pilotsuite/web/app-panel/brain-v7.js']){
  const source=fs.readFileSync(path.resolve(__dirname,file),'utf8').replace(/^import .*?;\n/,'');
  const {brainDeviceRuleRelations}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
  const all=Array.from({length:5},(_,i)=>({entity:'automation.light_'+i,targets:['light.desk']}));
  all.push({entity:'automation.guard',conditions:[{scope:'global',items:[{kind:'state',entities:['sensor.temp']}]}]});
  all.push({entity:'automation.nested',conditions:[{scope:'action/2',items:[{kind:'and',children:[{kind:'numeric_state',entities:['sensor.temp','sensor.foreign']}]}]}]});
  all.push({entity:'automation.disabled',conditions:[{scope:'global',items:[{kind:'disabled',entities:['sensor.temp'],children:[{kind:'state',entities:['sensor.temp']}]}]}]});
  all.push({entity:'automation.foreign',targets:['light.foreign'],sources:[{entity:'sensor.foreign'}]});
  all.push({entity:'automation.combined',sources:[{entity:'sensor.temp'}],targets:['light.desk','light.desk'],conditions:[{scope:'global',items:[{kind:'state',entities:['sensor.temp']}]}]});
  const rows=brainDeviceRuleRelations(all,new Set(['light.desk','sensor.temp']));
  assert.equal(rows.length,8);
  assert.deepEqual(rows.slice(0,5).map(x=>x.rule.entity),all.slice(0,5).map(x=>x.entity));
  assert.deepEqual(rows[5].conditions,['sensor.temp']);assert.deepEqual(rows[6].conditions,['sensor.temp']);
  assert.deepEqual(rows[7].sources,['sensor.temp']);assert.deepEqual(rows[7].targets,['light.desk']);assert.deepEqual(rows[7].conditions,['sensor.temp']);
  const threshold={entity:'automation.threshold',conditions_incomplete:true,conditions:[{scope:'global',items:[
    {kind:'numeric_state',entities:['sensor.foreign'],above:'input_number.threshold',below:'input_number.other'},
    {kind:'numeric_state',entities:['sensor.foreign'],above:'input_number.threshold',below:'{{input_number.template}}'},
    {kind:'numeric_state',entities:['sensor.foreign'],above:2,below:'sensor.absent'},
    {kind:'state',entities:['sensor.foreign'],above:'input_number.not_numeric'},
    {kind:'disabled',children:[{kind:'numeric_state',above:'input_number.disabled'}]}
  ]}]};
  const match=brainDeviceRuleRelations([threshold],['input_number.threshold','input_number.not_numeric','input_number.disabled','{{input_number.template}}']);
  assert.equal(match.length,1);assert.deepEqual(match[0].conditions,[]);assert.deepEqual(match[0].thresholds,['input_number.threshold']);
  assert.equal(brainDeviceRuleRelations(all,['sensor.absent']).length,0);
  assert(!rows.some(x=>x.rule.entity==='automation.disabled'||x.rule.entity==='automation.foreign'));
  console.log(file+': exact eight scoped relationships, no four-row omission, nested conditions, disabled/foreign excluded and distinct deduplicated roles');
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
