'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {test}=require('node:test');
const src=fs.readFileSync(require('node:path').join(__dirname,'../../custom_components/pilotsuite_single_action/native_brain.js'),'utf8');
const binding=vm.runInNewContext(src.replace(/^import .*\n/,'').replaceAll('export function','function')+'\n;brainRuleDetailBinding',{});
test('inline rule detail is bound to an exact unique supported step and original helper',()=>{
 const rule='automation.fixture',helper='input_number.minutes',path='action/0/choose/0/sequence/0';
 const steps=[{path}],row={rule,entity:helper,kind:'afterrun_minutes',minutes:10,name:'Original',step_paths:[path]};
 const actual=value=>JSON.parse(JSON.stringify(value));
 assert.deepEqual(actual(binding({entity:rule,steps},[row])),{rule,helper,path,minutes:10,name:'Original'});
 assert.equal(binding({entity:rule,steps},[row,{...row,entity:'input_number.other'}]),null);
 assert.equal(binding({entity:rule,steps:[...steps,...steps]},[row]),null);
 assert.equal(binding({entity:'automation.other',steps},[row]),null);
 assert.equal(binding({entity:rule,steps:[{path:'action/7'}]},[row]),null);
 assert.equal(binding({entity:rule,steps},[{...row,entity:'sensor.other'}]),null);
 assert.equal(binding({entity:rule,steps},[{...row,minutes:31}]),null);
 assert.equal(binding({entity:rule,steps},[row,...Array(32).fill({rule:'automation.other'})]),null);
 const second='action/1/then/0';
 assert.equal(binding({entity:rule,steps:[...steps,{path:second}]},[{...row,step_paths:[path,second]}]),null);
});

const associations=vm.runInNewContext(src.replace(/^import .*\n/,'').replaceAll('export function','function')+'\n;brainRuleAssociations',{});
test('rule annotations are exact configured relationships, never inferred branch execution',()=>{
 const rule='automation.fixture',helper='input_number.minutes',path='action/0/choose/0/sequence/0';
 const params=[{rule,entity:helper,kind:'afterrun_minutes',minutes:10,name:'Original',step_paths:[path]}];
 const topology={entity:rule,steps:[{path}],conditions:[
  {scope:'global',items:[{kind:'state',entities:['binary_sensor.presence'],state:'on'}]},
  {scope:'action/0/choose/0',items:[{kind:'disabled'}]}]};
 const normalized=value=>JSON.parse(JSON.stringify(value));
 const result=normalized(associations(topology,params,[path],id=>id));
 assert.deepEqual(result.nodes.map(row=>[row.kind,row.key]),[['condition','condition:global'],['condition','condition:action/0/choose/0'],['helper','helper:'+helper]]);
 assert.deepEqual(result.links,[['condition:global',rule],['condition:action/0/choose/0',rule],['helper:'+helper,'branch:'+path]]);
 assert(result.nodes[1].label.includes('deaktiviert'));
 assert(!result.nodes.some(row=>row.kind==='output'||row.live===true));
 assert.equal(associations(topology,params,[]).nodes.filter(row=>row.kind==='helper').length,0);
 assert.equal(associations(topology,[...params,{...params[0],entity:'input_number.other'}],[path]).nodes.filter(row=>row.kind==='helper').length,0);
 assert.equal(associations({...topology,conditions:[...topology.conditions,topology.conditions[0]]},params,[path]).nodes.filter(row=>row.key==='condition:global').length,0);
 assert.equal(associations({entity:rule,steps:[]},[],[]).nodes.length,0);
});
