'use strict';
// Exercise the actual small-map closure and the existing dense projector in
// one realm with the same exact admitted IDs and literal configured topology.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const norm=x=>JSON.parse(JSON.stringify(x));
for(const file of ['../../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/web/app-panel/brain-v7.js']){
 const raw=fs.readFileSync(path.resolve(__dirname,file),'utf8'),clean=raw.replace(/^import .*\n/gm,'').replaceAll('export function','function');
 const first=raw.indexOf('  const completeZoneGraph=deviceNodes=>'),last=raw.indexOf('\n  };',first)+5;assert(first>=0&&last>first);
 const rule={entity:'automation.fixture',name:'Fixture',sources:[{kind:'state',entity:'binary_sensor.trigger'}],
  targets:['light.target','light.foreign'],incomplete:false,conditions:[{scope:'global',items:[{kind:'and',children:[
   {kind:'state',entities:['binary_sensor.trigger'],state:'on'},
   {kind:'or',children:[{kind:'numeric_state',entities:['sensor.guard'],below:'input_number.threshold'},
    {kind:'not',children:[{kind:'state',entities:['binary_sensor.nested'],state:'off'}]}]},
   {kind:'disabled',children:[{kind:'state',entities:['binary_sensor.disabled'],state:'on'}]},
   {kind:'state',entities:['binary_sensor.foreign'],state:'on'},
  ]}]}]};
 const entities=['binary_sensor.trigger','sensor.guard','input_number.threshold','binary_sensor.nested','binary_sensor.disabled','light.target'];
 function actual(record=rule){return norm(vm.runInNewContext(clean+'\n'+
   'const rules=JSON.parse(ruleJSON),scopedConcrete=new Set(JSON.parse(entityJSON)),inventoryIds=()=>new Set(scopedConcrete),inventoryName=id=>id,memberName=id=>id,manual=null,showRule=()=>{},inventoryCoverage={sensorsIncomplete:false,deviceScopeIncomplete:false,topologyUnavailable:false};'+
   raw.slice(first,last)+';({small:completeZoneGraph([]),dense:brainDenseCoverageProjection({anchor:"binary_sensor.zone",entities:scopedConcrete,rules,coverage:inventoryCoverage})});',
   {ruleJSON:JSON.stringify([record]),entityJSON:JSON.stringify(entities)}));}
 test(file+' small complete map matches same dense configured recursive subjects/thresholds, no invented foreign/disabled or duplicate live edge',()=>{
  const {small,dense}=actual();assert(small&&dense);
  const pairs=edges=>edges.map(row=>JSON.stringify(row)).sort();
  const expected=[['binary_sensor.trigger',rule.entity],[rule.entity,'light.target'],['sensor.guard',rule.entity],['input_number.threshold',rule.entity],['binary_sensor.nested',rule.entity]];
  assert.deepEqual(pairs(small.links),pairs(expected));
  assert.deepEqual(pairs(small.links),pairs(dense.links.map(row=>[row.from,row.to])));
  assert.deepEqual(pairs(small.configurationLinks),pairs(expected.slice(2)));
  assert.equal(small.links.filter(([from,to])=>from==='binary_sensor.trigger'&&to===rule.entity).length,1);
  assert(!JSON.stringify(small).includes('foreign'));assert(!small.configurationLinks.some(([from])=>from==='binary_sensor.disabled'));
  assert.equal(small.traceTargets.length,0);assert.deepEqual(small.omitted,{});
 });
 test(file+' small complete map refuses malformed nested projected conditions instead of silently reporting complete',()=>{
  const bad={...rule,conditions:[{scope:'global',items:[{kind:'and',children:[{kind:'numeric_state',below:'input_number.threshold'}]}]}],conditions_incomplete:true};
  const {small,dense}=actual(bad);assert.equal(small,null);assert.equal(dense.coverage.topology,'partial');
  assert(!dense.links.some(row=>row.from==='input_number.threshold'));
  const tooDeep={...rule,conditions:[{scope:'global',items:[Array.from({length:8}).reduce(child=>({kind:'and',children:[child]}),{kind:'state',entities:['binary_sensor.nested'],state:'on'})]}]};
  assert.equal(actual(tooDeep).small,null);
  const explicitNull={...rule,conditions:null};
  assert.equal(actual(explicitNull).small,null);assert.equal(actual(explicitNull).dense.coverage.topology,'partial');
  const {conditions:_,...omitted}=rule;
  const malformedMarker={...omitted,conditions_incomplete:'false'};
  assert.equal(actual(malformedMarker).small,null);assert.equal(actual(malformedMarker).dense.coverage.topology,'partial');
  // Genuine omitted conditions remain an ordinary complete small map.
  assert(actual(omitted).small);assert.equal(actual(omitted).dense.coverage.topology,'loaded');
 });
}
