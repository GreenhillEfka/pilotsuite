'use strict';
// Exact existing workspace projection + actual selected renderer assignment;
// no transport, control or real HA. Backend grouping tested independently.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 for(const file of ['../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/pilotsuite/web/app-panel/brain-v7.js']){
  const source=fs.readFileSync(path.resolve(__dirname,file),'utf8').replace(/^import .*?;\n/,'');
  const ui=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
  // The actual complete-map closure now shares the existing recursive
  // condition validator. Bind the real source helper, never a permissive stub.
  const validateConditions=Function(source.replaceAll('export function','function')+';return boundedCoverageConditions;')();
  const revision='b'.repeat(64),climate=(id,patch={})=>({entity:'climate.'+id,name:'Klima '+id,revision,...patch}),
   vacuum=(id,patch={})=>({entity:'vacuum.'+id,name:'Sauger '+id,revision,state:'docked',actions:['start','pause'],...patch}),
   scene={entity:'scene.good',name:'Abendlicht',revision,targets:1,aftercheck_watch_supported:true};
  const deviceScope={inventoryScenes:[scene],
   inventoryThermostats:[climate('standalone'),climate('grouped'),climate('foreign'),climate('duplicate'),climate('duplicate'),climate('bad_rev',{revision:'x'}),climate('extra',{state:'heat'}),climate('ambiguous'),climate('both')],
   inventoryVacuums:[vacuum('standalone'),vacuum('empty_actions',{actions:[]}),vacuum('grouped'),vacuum('foreign'),vacuum('duplicate'),vacuum('duplicate'),vacuum('bad_rev',{revision:'A'.repeat(64)}),vacuum('unknown_state',{state:'unknown'}),vacuum('bad_action',{actions:['turn_on']}),vacuum('repeated_action',{actions:['pause','pause']}),vacuum('malformed_action',{actions:'start'}),vacuum('extra',{device_id:'x'}),vacuum('ambiguous'),vacuum('both')],
   standalone:['scene.good','climate.standalone','vacuum.standalone','vacuum.empty_actions','climate.duplicate','vacuum.duplicate','climate.bad_rev','vacuum.bad_rev','climate.extra','vacuum.extra','vacuum.unknown_state','vacuum.bad_action','vacuum.repeated_action','vacuum.malformed_action','climate.ambiguous','climate.ambiguous','vacuum.ambiguous','vacuum.ambiguous','climate.both','vacuum.both','climate.unlisted','vacuum.unlisted'],
   devices:[{id:'dev',name:'Device',entities:['climate.grouped','vacuum.grouped','climate.both','vacuum.both']}]};
  // Invoke the exact existing showZone admission assignment, not a fabricated
  // display roster. The old source has no climate/vacuum sidecar input.
  const assignment=source.match(/^\s*(scoped(?:StandaloneInventory|InventoryScenes))=denseScopeCurrentForInventory\(anchor\)\?.*?;$/m);
  assert(assignment,'actual selected inventory assignment');
  const receive=Function('anchor','deviceScope','denseScopeCurrentForInventory','brainStandaloneSceneInventory','brainStandaloneInventory',
   'let '+assignment[1]+';'+assignment[0]+';return '+assignment[1]+';');
  const selected=new Set(['light.original','sensor.original','climate.grouped','vacuum.grouped']);
  const names=receive('binary_sensor.office',deviceScope,()=>true,ui.brainStandaloneSceneInventory,ui.brainStandaloneInventory);
  const scopeNames=new Map([['light.original','Licht'],['climate.grouped','Gruppiert'],['vacuum.grouped','Gruppiert']]);
  const rule={entity:'automation.fixture',name:'Regel',sources:[],targets:['scene.good','climate.standalone','vacuum.standalone','vacuum.empty_actions','climate.grouped','vacuum.grouped','climate.foreign','vacuum.foreign'],incomplete:false};
  const start=source.indexOf('  const completeZoneGraph=deviceNodes=>'),end=source.indexOf('\n  };',start)+5;
  assert(start>=0&&end>start);
  const small=Function('scopedConcrete','scopedNames','rules','inventoryCoverage','inventoryIds','inventoryName','memberName','manual','showRule','boundedCoverageConditions','brainDeviceRuleRelations',source.slice(start,end)+';return completeZoneGraph([]);')(selected,scopeNames,[rule],{sensorsIncomplete:false,topologyUnavailable:false},()=>new Set([...selected,...names.keys()]),id=>names.get(id)||scopeNames.get(id),()=>null,null,()=>{},validateConditions,ui.brainDeviceRuleRelations);
  assert.equal(small.nodes.length,9,'actual complete map includes both standalone climate and vacuum plus empty-action vacuum');
  assert.deepEqual([...names],[['scene.good','Abendlicht'],['climate.standalone','Klima standalone'],['vacuum.standalone','Sauger standalone'],['vacuum.empty_actions','Sauger empty_actions']]);
  assert.deepEqual([...selected],['light.original','sensor.original','climate.grouped','vacuum.grouped']);
  for(const id of names.keys()){assert.equal(small.nodes.find(n=>n.key===id).open,undefined);assert(small.links.some(([from,to])=>from===rule.entity&&to===id));}
  assert.equal(small.links.length,6);assert(!JSON.stringify(small).includes('foreign'));
  const project=ui.brainDenseCoverageProjection({anchor:'binary_sensor.office',entities:new Set([...selected,...names.keys()]),rules:[rule],coverage:{topologyUnavailable:false,sensorsIncomplete:false,deviceScopeIncomplete:false}});
  assert.equal(project.knownEntityCount,9);assert.equal(project.knownLinkCount,6);
  assert.deepEqual(project.groups.find(g=>g.key==='climate').ids,['climate.grouped','climate.standalone']);
  assert.deepEqual(project.groups.find(g=>g.key==='cleaning').ids,['vacuum.empty_actions','vacuum.grouped','vacuum.standalone']);
  assert.deepEqual(project.groups.find(g=>g.key==='scenes').ids,['scene.good']);assert.deepEqual(project.groups.find(g=>g.key==='other').ids,[]);
  assert.deepEqual(project.links.filter(x=>names.has(x.to)).map(x=>x.to),['climate.standalone','scene.good','vacuum.empty_actions','vacuum.standalone']);
  assert.deepEqual([...receive('binary_sensor.office',deviceScope,()=>false,ui.brainStandaloneSceneInventory,ui.brainStandaloneInventory)],[]);
  for(const malformed of [{...deviceScope,standalone:null},{...deviceScope,standalone:Array(769).fill('climate.standalone')},
   {...deviceScope,devices:[{id:'dev',entities:Array(768).fill('sensor.x')}]}])
   assert.deepEqual([...receive('binary_sensor.office',malformed,()=>true,ui.brainStandaloneSceneInventory,ui.brainStandaloneInventory)],[]);
  const oversized={...deviceScope,inventoryVacuums:Array(33).fill(vacuum('standalone')),inventoryThermostats:Array(33).fill(climate('standalone'))};
  assert.deepEqual([...receive('binary_sensor.office',oversized,()=>true,ui.brainStandaloneSceneInventory,ui.brainStandaloneInventory)],[['scene.good','Abendlicht']]);
  console.log(file,'actual selected passive inventory assignment and small/dense graphs: climate/vacuum, exact names/count/links, malformed/foreign/grouped duplicate omitted; original scope untouched');
 }
})().catch(err=>{console.error(err.message);process.exitCode=1;});
