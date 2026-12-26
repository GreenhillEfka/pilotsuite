'use strict';
// Existing selected workspace scenes + device grouping only; no transport/DOM.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 for(const file of ['../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/pilotsuite/web/app-panel/brain-v7.js']){
  const source=fs.readFileSync(path.resolve(__dirname,file),'utf8').replace(/^import .*?;\n/,'');
  const ui=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
  // The actual complete-map closure now shares the existing recursive
  // condition validator. Bind the real source helper, never a permissive stub.
  const validateConditions=Function(source.replaceAll('export function','function')+';return boundedCoverageConditions;')();
  const good={entity:'scene.good',name:'Abend',revision:'a'.repeat(64),targets:2,aftercheck_watch_supported:true};
  const {aftercheck_watch_supported:_,...ordinary}=good;
  const scene=(id,patch={})=>({...ordinary,entity:'scene.'+id,...patch});
  const rows=[good,scene('foreign'),scene('duplicate'),scene('duplicate'),scene('malformed',{targets:'2'}),scene('ambiguous'),scene('grouped'),scene('dashboard',{from_dashboard:true,view:'fixture'}),scene('dry',{revision:null}),scene('ordinary'),scene('flag',{aftercheck_watch_supported:false}),scene('unknown',{other:true}),scene('invalid_rev',{revision:'AB'.repeat(32)}),scene('empty',{targets:0}),scene('oversize',{targets:33})];
  const grouping={standalone:['scene.good','scene.unlisted','scene.duplicate','scene.malformed','scene.ambiguous','scene.ambiguous','scene.grouped','scene.dashboard','scene.dry','scene.ordinary','scene.flag','scene.unknown','scene.invalid_rev','scene.empty','scene.oversize'],devices:[{id:'dev',name:'Device',entities:['scene.grouped']}]};
  const selected=new Set(['light.original','sensor.original']);
  // The actual existing small-map closure formerly ignored the display-only
  // roster. Exercise it with exactly the original concrete scope unchanged.
  const sourceGraph=source.slice(source.indexOf('  const completeZoneGraph=deviceNodes=>'),source.indexOf('\n  };',source.indexOf('  const completeZoneGraph=deviceNodes=>'))+5);
  const scopeNames=new Map([['light.original','Original']]),sceneNames=new Map([['scene.good','Abend']]);
  const smallRules=[{entity:'automation.fixture',name:'Regel',sources:[],targets:['scene.good','scene.foreign'],incomplete:false}];
  const smallGraph=Function('scopedConcrete','scopedNames','rules','inventoryCoverage','inventoryIds','inventoryName','memberName','manual','showRule','boundedCoverageConditions','brainDeviceRuleRelations',sourceGraph+';return completeZoneGraph([]);')(selected,scopeNames,smallRules,{sensorsIncomplete:false,topologyUnavailable:false},()=>new Set([...selected,...sceneNames.keys()]),id=>sceneNames.get(id)||scopeNames.get(id),()=>null,null,()=>{},validateConditions,ui.brainDeviceRuleRelations);
  assert.equal(smallGraph.nodes.length,4,'actual small map includes confirmed scene');
  assert.equal(smallGraph.nodes.find(n=>n.key==='scene.good').label,'Abend');
  assert.equal(smallGraph.nodes.find(n=>n.key==='scene.good').open,undefined);
  assert.deepEqual(smallGraph.links,[['automation.fixture','scene.good']]);
  const names=ui.brainStandaloneSceneInventory(rows,grouping);
  assert.deepEqual([...names],[['scene.good','Abend'],['scene.ordinary','Abend']]);
  assert.deepEqual([...selected],['light.original','sensor.original'],'no modification of existing scope');
  assert.deepEqual([...ui.brainStandaloneSceneInventory(rows,{...grouping,standalone:null})],[]);
  assert.deepEqual([...ui.brainStandaloneSceneInventory(rows,{...grouping,devices:null})],[]);
  for(const malformed of [{...grouping,standalone:[...grouping.standalone,5]},{...grouping,devices:[{id:7,entities:[]}]},
   {...grouping,standalone:Array(769).fill('scene.good')},{...grouping,devices:[{id:'dev',entities:Array(769).fill('sensor.x')}]},
   {...grouping,devices:Array(769).fill({id:'dev',entities:[]})},
   {...grouping,standalone:['scene.good'],devices:[{id:'dev',entities:Array(768).fill('sensor.x')}] }])
   assert.deepEqual([...ui.brainStandaloneSceneInventory(rows,malformed)],[]);
  const rule={entity:'automation.fixture',sources:[],targets:['scene.good','scene.foreign','scene.unlisted'],incomplete:false};
  const projection=ui.brainDenseCoverageProjection({anchor:'binary_sensor.office',entities:new Set([...selected,...names.keys()]),rules:[rule],coverage:{topologyUnavailable:false,sensorsIncomplete:false,deviceScopeIncomplete:false}});
  assert.equal(projection.knownEntityCount,5);
  assert.deepEqual(projection.groups.find(g=>g.key==='scenes').ids,['scene.good','scene.ordinary']);
  assert.deepEqual(projection.links,[{from:'automation.fixture',to:'scene.good',roles:['target']}]);
  assert.deepEqual(ui.brainDenseCoveragePage(projection,'scenes',0,0).primaryIds,['scene.good','scene.ordinary']);
  assert(!JSON.stringify(projection).includes('foreign'));
  console.log(file,'standalone authorized scene only, exact total and configured relation, original authority unchanged');
 }
})().catch(err=>{console.error(err.message);process.exitCode=1;});
