'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const norm=x=>JSON.parse(JSON.stringify(x));
for(const file of ['../../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/web/app-panel/brain-v7.js']){
 const raw=fs.readFileSync(path.resolve(__dirname,file),'utf8'),clean=raw.replace(/^import .*\n/gm,'').replaceAll('export function','function');
 const get=name=>vm.runInNewContext(clean+'\n;'+name,{}),graphStart=raw.indexOf('  const graph=(batch,detail,'),graphEnd=raw.indexOf('  // Whole-zone configured map',graphStart),rowStart=raw.indexOf('    const timerOutputs=new Map();'),rowEnd=raw.indexOf('    for(const [key,node] of visibleRules)',rowStart),highlightStart=raw.indexOf('    const currentPairs='),highlightEnd=raw.indexOf('    const focused=',highlightStart);assert([graphStart,graphEnd,rowStart,rowEnd,highlightStart,highlightEnd].every(n=>n>=0));
 const ruleId='automation.fixture',input='sensor.input_8',output='light.fixture',timer='timer.fixture',outPath='action/0/choose/0/sequence/1',otherPath='action/0/choose/1/sequence/1',branch='branch:'+outPath,other='branch:'+otherPath;
 const rule={entity:ruleId,name:'Fixture',sources:Array.from({length:9},(_,i)=>({entity:'sensor.input_'+i,kind:'state'})),targets:[output,timer],timer_targets:[timer],steps:[{path:outPath,targets:[output],configured_operation:'turn_on'},{path:otherPath,targets:[output],configured_operation:'turn_off'},{path:'action/1',targets:[timer]}],conditions:[],incomplete:false};
 const activePath={input,rule:ruleId,timer,output,stepNumber:2,outputStep:outPath,expires:1000,waiting:true};
 const graph=detail=>norm(vm.runInNewContext(raw.slice(graphStart,graphEnd)+'\ngraph([rule],detail,[],[])',{rule,detail,embedded:false,receipt:null,zone:{key:'binary_sensor.fixture'},selected:detail?rule:null,inlineRuleParameters:[],stepPage:0,stepPageSize:8,onRuleHelper:null,memberName:id=>id,source:row=>({key:row.entity,kind:'input',label:row.entity}),outputNode:(_rule,id)=>({key:id,kind:'output',label:id}),brainConfiguredStepCaption:get('brainConfiguredStepCaption'),brainConfiguredStepTargets:get('brainConfiguredStepTargets'),brainRuleAssociations:get('brainRuleAssociations'),brainPercentTriggerBindings:get('brainPercentTriggerBindings')}));
 const run=({p=activePath,selected=rule,built=graph(true),configurationLinks=built.configurationLinks,visible=true}={})=>{
  const activePaths=[p],links=built.links,memberName=id=>id,visibleRules=new Map(visible?[[ruleId,{}]]:[]),mapped=new Map(),activeNumbers=new Map(),usedNumbers=new Set(),rules=[rule],pathKey=p=>JSON.stringify([p.input,p.rule,p.timer,p.output]),timerGroup=p=>JSON.stringify([p.rule,p.timer]),brainCurrentPathPairs=get('brainCurrentPathPairs');
  const configured=new Set(configurationLinks.map(pair=>JSON.stringify(pair))),executionEdges=links.filter(pair=>!configured.has(JSON.stringify(pair)));
  return norm(vm.runInNewContext(raw.slice(rowStart,rowEnd)+'\n'+raw.slice(highlightStart,highlightEnd)+'\n;({rows,mapped:[...mapped],running})',{activePaths,links,configurationLinks,executionEdges,selected,memberName,visibleRules,mapped,activeNumbers,usedNumbers,rules,pathKey,timerGroup,brainCurrentPathPairs}));
 };
 test(file+' actual selected branch running edges map current rule badge even when ninth exact input is not drawn',()=>{
  const built=graph(true);assert.match(built.nodes.find(row=>row.key===branch).pathLabel,/Konfiguriert: Einschalten$/);assert.match(built.nodes.find(row=>row.key===other).pathLabel,/Konfiguriert: Ausschalten$/);assert.equal(built.nodes.filter(row=>row.kind==='input').length,8);assert(!built.nodes.some(row=>row.key===input));assert(!built.links.some(([a])=>a===input));
  const actual=run({built});assert.deepEqual(actual.running,[[ruleId,branch],[branch,output]]);assert.equal(actual.rows[0].inMap,true);assert.deepEqual(actual.mapped,[[ruleId,[1]]]);
 });
 test(file+' wrong/ambiguous path, absent rule, configuration-only pairs never map a badge; compact actual proof unchanged',()=>{
  const built=graph(true);
  for(const options of [{p:{...activePath,outputStep:null}},{p:{...activePath,stepNumber:3}},{selected:{...rule,entity:'automation.other'}},{selected:{...rule,steps:[...rule.steps,rule.steps[0]]}},{selected:{...rule,steps:[{path:outPath,targets:['light.other']}]}},{built:{...built,links:[[ruleId,other],[other,output]]}},{configurationLinks:[[ruleId,branch],[branch,output]]}]){
   const actual=run({built,...options});assert.deepEqual(actual.running,[]);assert.equal(actual.rows[0].inMap,false);assert.deepEqual(actual.mapped,[]);
  }
  const hidden=run({built,visible:false});assert.deepEqual(hidden.running,[[ruleId,branch],[branch,output]]);assert.equal(hidden.rows[0].inMap,false);
  const compact=graph(false),actual=run({built:compact,selected:null});assert.deepEqual(actual.running,[[ruleId,output],[ruleId,timer]]);assert.equal(actual.rows[0].inMap,true);assert.deepEqual(actual.mapped,[[ruleId,[1]]]);
 });
}
