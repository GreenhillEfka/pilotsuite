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
 test(file+' admitted light and switch keep their actual glyph and State badge across configured and historical dual roles',()=>{
  const scope={key:'binary_sensor.fixture'},automation='automation.dual',motion='binary_sensor.motion',path='action/0';
  const mapStart=raw.indexOf('    links=built.links;configurationLinks=built.configurationLinks;'),mapEnd=raw.indexOf('    const deviceOriginal=',mapStart);
  const glyphStart=raw.indexOf('    if(node.zoom)m.brainZoom=node.zoom;'),glyphEnd=raw.indexOf('    if(node.configuredGuard)',glyphStart);
  const badgeEnd=raw.indexOf("        if(node.original&&node.kind==='input'&&node.key.startsWith('sensor.'))"),badgeStart=raw.lastIndexOf("        if(",badgeEnd-2);
  const priorBadgeStart=raw.lastIndexOf("        if(node.kind==='output'&&/^(?:light|switch)",badgeEnd);
  const actualBadgeStart=priorBadgeStart>=0?priorBadgeStart:badgeStart;
  const stateStart=raw.indexOf('    for(const [key,{pin,badge,value,label,dimmable}] of lightRows){'),stateEnd=raw.indexOf('    for(const [key,value] of deviceStateRows){',stateStart);
  assert([mapStart,mapEnd,glyphStart,glyphEnd,actualBadgeStart,badgeEnd,stateStart,stateEnd].every(n=>n>=0));
  const elem=()=>({hidden:false,textContent:'',setAttribute(){}});
  const report=get('brainLightReport'),psEntityGlyph=get('psEntityGlyph'),actualOutletGlyph=raw.match(/^  const outletGlyph=.*;$/m);assert(actualOutletGlyph);
  const draw=(device,receipt=null,admitted=true)=>{
   const rule={entity:automation,name:'Dual',sources:[{kind:'state',entity:motion},{kind:'state',entity:device}],targets:[device],steps:[{path,targets:[device],configured_operation:'turn_on'}],conditions:[],incomplete:false};
   const built=vm.runInNewContext(raw.slice(graphStart,graphEnd)+'\ngraph([rule],true,[],[])',{rule,embedded:false,receipt,zone:scope,selected:rule,inlineRuleParameters:[],stepPage:0,stepPageSize:8,onRuleHelper:null,memberName:id=>id,source:row=>({key:row.entity,kind:'input',label:row.entity}),outputNode:(_rule,id,verifiedTarget=false)=>({key:id,kind:'output',verifiedTarget,label:id}),brainConfiguredStepCaption:get('brainConfiguredStepCaption'),brainConfiguredStepTargets:get('brainConfiguredStepTargets'),brainConfiguredStepTraceTargets:get('brainConfiguredStepTraceTargets'),brainRuleAssociations:get('brainRuleAssociations'),brainPercentTriggerBindings:get('brainPercentTriggerBindings')});
   const scopedConcrete=new Set(admitted?[device,motion]:[motion]);
   const nodes=vm.runInNewContext('let links,configurationLinks,traceTargets,timerKeys,currentNodes;'+raw.slice(mapStart,mapEnd)+';currentNodes;',
    {built,manual:null,sensors:[],scopedConcrete,embedded:false,inlineEntityDetailsMode:'stock-direct',onOriginalEntity:null,selectedDevice:null,selected:rule});
   const node=nodes.find(row=>row.key===device),pin={dataset:{},classList:{add(){}},append(){},setAttribute(){},title:''},li={append(){}},lightRows=new Map();
   vm.runInNewContext(raw.slice(glyphStart,glyphEnd)+raw.slice(actualBadgeStart,badgeEnd),{node,m:pin,pin,li,lightRows,elem,fans:[],scopedConcrete});
   const update=states=>vm.runInNewContext(actualOutletGlyph[0]+'\n'+raw.slice(stateStart,stateEnd),{lightRows,states,scopedConcrete,brainLightReport:report,psEntityGlyph,setHidden:(n,v)=>n.hidden=v,setData:(n,k,v)=>{if(v===null)delete n.dataset[k];else n.dataset[k]=v;}});
   return {built,node,pin,lightRows,scopedConcrete,update};
  };
  for(const domain of ['light','switch']){
   const device=domain+'.fixture',run={input:motion,rule:automation,action_path:path,resolved_targets:[device],started:'2026-12-27T18:00:00Z'},historical={anchor:scope.key,run,live:false};
   const config=draw(device),history=draw(device,historical);
   assert.equal(config.node.kind,'input');assert.equal(config.node.verifiedTarget,undefined);assert.equal(config.node.original,false);
   assert.equal(history.node.kind,'output');assert.equal(history.node.verifiedTarget,true);assert.equal(history.node.original,false);
   assert.deepEqual(norm(config.built.links),norm(history.built.links));assert.deepEqual(norm(config.built.traceTargets),[]);
   assert.deepEqual(norm(history.built.traceTargets),[['branch:'+path,device]]);
   for(const v of [config,history]){
    assert.equal(v.pin.dataset.nodeGlyph,domain,'exact device glyph cannot depend on historical read');
    const row=v.lightRows.get(device);assert.ok(row,'actual State badge must not depend on graph role');
    // The direct stock State feed currently supplies on/off, not enhanced
    // brightness or device_class metadata. Do not infer either from the graph.
    const sample={entity_id:device,state:'on',attributes:{}};
    v.update({[device]:sample});assert.equal(row.value.textContent,'Ein');assert.equal(row.value.hidden,false);
    v.update({[device]:{...sample,state:'off'}});assert.equal(row.value.textContent,'Aus');assert.equal(row.value.hidden,false);
    v.update({[device]:{...sample,state:'unavailable'}});assert.equal(row.value.hidden,true);
    v.update({[device]:{...sample,attributes:{restored:true}}});assert.equal(row.value.hidden,true);
    v.update({[device]:sample});assert.equal(row.value.hidden,false);
   }
   config.scopedConcrete.delete(device);config.update({[device]:{entity_id:device,state:'on',attributes:{}}});
   assert.equal(config.lightRows.get(device).value.hidden,true,'retired admission must not show stale live State');
   assert.equal(config.lightRows.get(device).value.textContent,'');
   config.scopedConcrete.add(device);config.update({[device]:{entity_id:device,state:'on',attributes:{}}});
   assert.equal(config.lightRows.get(device).value.hidden,true,'observed loss permanently retires the old badge');
   const fresh=draw(device);fresh.update({[device]:{entity_id:'light.foreign',state:'on',attributes:{}}});
   assert.equal(fresh.lightRows.get(device).value.hidden,true,'wrong State identity never lights a new source badge');
   fresh.update({[device]:{entity_id:device,state:'on',attributes:{}}});assert.equal(fresh.lightRows.get(device).value.hidden,false);
   if(domain==='switch'){
    // This is the actual shared renderer glyph path with a corroborated
    // outlet sample (not a claim that the direct feed supplies device_class).
    const outlet={entity_id:device,state:'on',attributes:{device_class:'outlet'}},v=draw(device),h=draw(device,historical);
    v.update({[device]:outlet});h.update({[device]:outlet});assert.equal(v.pin.dataset.nodeGlyph,'outlet');assert.equal(h.pin.dataset.nodeGlyph,'outlet');
    v.scopedConcrete.delete(device);v.update({[device]:outlet});v.scopedConcrete.add(device);v.update({[device]:outlet});
    const retiredGlyph=v.pin.dataset.nodeGlyph,retiredHidden=v.lightRows.get(device).value.hidden;
    let accessorReads=0;const accessor={};Object.defineProperty(accessor,device,{enumerable:true,get(){accessorReads++;return outlet;}});
    const exact=draw(device);exact.update(accessor);
    const accessorGlyph=exact.pin.dataset.nodeGlyph,accessorHidden=exact.lightRows.get(device).value.hidden;
    const invalid=draw(device);invalid.update({[device]:{...outlet,state:'unavailable'}});
    const invalidGlyph=invalid.pin.dataset.nodeGlyph,invalidHidden=invalid.lightRows.get(device).value.hidden;
    assert.deepEqual({retiredGlyph,retiredHidden,accessorReads,accessorGlyph,accessorHidden,invalidGlyph,invalidHidden},
      {retiredGlyph:'switch',retiredHidden:true,accessorReads:0,accessorGlyph:'switch',accessorHidden:true,invalidGlyph:'switch',invalidHidden:true});
    // The preexisting output glyph path is still used by a verified target.
    h.update({[device]:outlet});assert.equal(h.pin.dataset.nodeGlyph,'outlet');
   }
   const foreign=draw(device,null,false);assert.equal(foreign.node.kind,'input');assert.equal(foreign.pin.dataset.nodeGlyph,'sensor');assert.equal(foreign.lightRows.has(device),false);
  }
 });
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

for(const file of ['../../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/web/app-panel/brain-v7.js']){
 const raw=fs.readFileSync(path.resolve(__dirname,file),'utf8'),clean=raw.replace(/^import .*\n/gm,'').replaceAll('export function','function');
 const get=name=>vm.runInNewContext(clean+'\n;'+name,{}),start=raw.includes('    const qualifiedSteps=new Map();')?raw.indexOf('    const qualifiedSteps=new Map();'):raw.indexOf('    const signature=JSON.stringify(rows);'),end=raw.indexOf("    const expires=activePathStatus===",start);
 assert(start>=0&&end>start);
 const input='binary_sensor.fixture',ruleId='automation.fixture',timer='timer.fixture',output='light.fixture';
 const make=(tag,kind,text='')=>({tag,kind,textContent:text,attributes:{},dataset:{},children:[],isConnected:true,append(...nodes){this.children.push(...nodes)},setAttribute(k,v){this.attributes[k]=v},replaceChildren(...nodes){this.children=nodes},contains(){return false},focus(){}});
 const flatten=node=>typeof node==='string'?[]:[node,...node.children.flatMap(flatten)];
 const fixture=(prefix='action/')=>{
  const rule={entity:ruleId,name:'Fixture',timer_targets:[timer],steps:[{path:prefix+'0',targets:[timer]},{path:prefix+'1',targets:[output],configured_operation:'turn_on'}]};
  const p={input,rule:ruleId,timer,output,expires:Date.now()+60000,timerMapDeadline:16000,stepNumber:2,outputStep:prefix+'1',timerStepNumber:1,timerStep:prefix+'0'};
  return {rule,p};
 };
 function mount(rule,p,options={}){
  const key=JSON.stringify([p.input,p.rule,p.timer,p.output]),rules=options.rules??[rule],activePaths=options.paths??[p],calls=[],timing=options.timing??{mono:1000,deadline:16000};
  const row={key,number:1,inMap:false,ruleId:p.rule,timer:p.timer,names:[input,rule.name,timer,output],expires:p.expires,outputLabel:'Licht',waiting:false,sharedTimer:false,stepNumber:p.stepNumber??null,output:p.output,outputStep:p.outputStep??null};
  const activeList=make('ol',''),ctx={rows:[row],rules,activePaths,activeList,scope:{activeElement:null},elem:make,
    pathKey:p=>JSON.stringify([p.input,p.rule,p.timer,p.output]),brainConfiguredPathLabel:get('brainConfiguredPathLabel'),brainCurrentOutputStep:get('brainCurrentOutputStep'),
    brainCurrentTimerStep:get('brainCurrentTimerStep'),brainConfiguredStepTargets:get('brainConfiguredStepTargets'),
    activePathsLease:Date.now()+15000,activePathsDeadline:timing.deadline,performance:{now:()=>timing.mono},showRule:(...args)=>calls.push(args),list:{querySelectorAll:()=>[]},index:{},focusMapOrList:()=>{}};
  const draw=vm.runInNewContext("let activeListSignature='';(()=>{"+raw.slice(start,end)+"})",ctx);
  const elements=()=>flatten(activeList),captions=()=>elements().filter(n=>['brain-active-path-exact-step','brain-active-path-branch-cue'].includes(n.kind)).map(n=>n.textContent);
  return {draw,elements,captions,calls,rules,activePaths};
 }
 test(file+' actual active list captions exact timer and output branch; existing jump unchanged',()=>{
  for(const [prefix,expected] of [
   ['action/',['Aktion 1','Aktion 2']],['action/0/then/',['Aktion 1 · Dann 1','Aktion 1 · Dann 2']],
   ['action/0/choose/3/sequence/',['Aktion 1 · Auswahl 4 · Schritt 1','Aktion 1 · Auswahl 4 · Schritt 2']]]){
   const {rule,p}=fixture(prefix),m=mount(rule,p);m.draw();
   assert.deepEqual(m.captions(),expected);
   const actions=m.elements().filter(n=>n.tag==='button'),jump=actions.find(n=>n.kind==='brain-active-path-output-jump');
   assert.equal(actions.length,2,'no new control for the timer or captions');
   assert.equal(jump.attributes['aria-label'],'Zu Schritt 2: light.fixture');assert.equal(jump.attributes['aria-description'],expected[1]);assert.equal(jump.textContent,'Schritt 2');
   jump.onclick();assert.equal(m.calls.length,1);assert.equal(m.calls[0][3],p.outputStep,'same exact existing jump');
  }
 });
 test(file+' active captions deny unproved/ambiguous step and retire on unchanged-row topology loss',()=>{
  const {rule,p}=fixture('action/0/choose/3/sequence/'),out='Aktion 1 · Auswahl 4 · Schritt 2';
  for(const change of [{timerStep:null},{timerStepNumber:2},{timerStep:p.outputStep,timerStepNumber:2},{timerStep:'action/0/choose/2/sequence/0'}]){
   const m=mount(rule,{...p,...change});m.draw();assert.deepEqual(m.captions(),[out],'output proof alone cannot synthesize timer step');
  }
  for(const changed of [{...rule,timer_targets:[]},{...rule,steps:[...rule.steps,rule.steps[0]]},
   {...rule,steps:[{...rule.steps[0],targets:['timer.foreign']},rule.steps[1]]}]){
   const m=mount(changed,p);m.draw();assert.deepEqual(m.captions(),[out]);
  }
  for(const options of [
   {p:{...p,outputStep:null,stepNumber:null}},
   {p:{...p,stepNumber:1}},
   {rule:{...rule,steps:[...rule.steps,rule.steps[1]]}},
   {rule:{...rule,steps:[rule.steps[0],{...rule.steps[1],targets:['light.foreign']}]}},
   {rules:[rule,{...rule}]},
   {paths:[p,{...p,expires:p.expires+1000}]}]){
   const m=mount(options.rule??rule,options.p??p,options);m.draw();assert.deepEqual(m.captions(),[]);
  }
  const m=mount(rule,p);m.draw();assert.equal(m.captions().length,2);
  const oldJump=m.elements().find(n=>n.kind==='brain-active-path-output-jump');
  m.rules[0]={...rule,steps:[rule.steps[0],{...rule.steps[1],targets:['light.foreign']}]};
  oldJump.onclick();assert.deepEqual(m.calls,[],'existing revalidation on a retained old jump is unchanged');
  m.draw();assert.deepEqual(m.captions(),[],'same receipt/list key cannot retain a stale exact caption');
  assert.equal(m.elements().filter(n=>n.kind==='brain-active-path-output-jump').length,0);
 });
 for(const [kind,horizon] of [['whole snapshot',16000],['shorter path',5000]])test(file+' both retained current path jumps deny expired '+kind+' even with future wall date',()=>{
  const {rule,p}=fixture('action/0/choose/3/sequence/'),timing={mono:1000,deadline:16000},m=mount(rule,{...p,timerMapDeadline:horizon},{timing});
  m.draw();const buttons=m.elements().filter(n=>n.tag==='button');assert.equal(buttons.length,2);
  timing.mono=horizon-1;buttons[0].onclick();assert.equal(m.calls.length,1);
  timing.mono=horizon;for(const button of buttons)button.onclick();
  assert.equal(m.calls.length,1,'no stale timer or output jump at the exact monotonic boundary');
 });
 test(file+' authored ordinary browser positive uses exact State identity for its original active paths',()=>{
  const driver=fs.readFileSync(path.resolve(__dirname,'../../scripts/test_native_brain_active_timer_browser.cjs'),'utf8'),a=driver.indexOf('    window.testLight='),b=driver.indexOf('    window.changeOffPageWaiting=',a);assert(a>=0&&b>a);
  const timers={},window={},rows=[],brains={updateSensors(){},showActivePaths(_anchor,r){rows.push(...r)}};
  vm.runInNewContext(driver.slice(a,b),{timers,window,brain:brains,running:{entity:ruleId},another:{entity:'automation.other'},second:{entity:'automation.second'}});
  window.testActivePaths(60000,true);
  const strict=get('brainStrictPathState');
  for(const p of [rows[0],rows[2]]){assert.equal(strict(timers[p.timer],p.timer,'active'),true);assert.equal(strict(timers[p.light],p.light,'on'),true);}
  window.testLight('off');assert.equal(strict(timers['light.unlinked'],'light.unlinked','off'),true);
 });
}
