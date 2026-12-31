const test=require('node:test');
const assert=require('node:assert/strict');
const rules=()=>import('../pilotsuite/web/ha-rules.mjs');
const data=()=>import('../pilotsuite/web/ha-zone-data.mjs');
const A='binary_sensor.anchor',G='binary_sensor.group',L='light.one',S='script.music',X='sensor.x';
const sample={transition:'entered',elapsed:1,light:35,time:'23:00'};
const draft={when:'entered',target:L,action:'light.turn_on',lux:X,below:50,minutes:1,
  time_window:{after:'22:00',before:'06:00'},music_script:S,presence_source:G};
function fixture(){
 const meta=[G,L,S,X].map(id=>({entity_id:id,member_id:'registry:'+id,snapshot_id:'s',label:id,domain:id.split('.')[0],
   device_class:id===X?'illuminance':null}));
 const links=meta.map(row=>({...row,stock_member:{id:row.entity_id,unit:row.entity_id===X?'lx':null,state:'off'}}));
 return {scope:{anchor:A,tag:'a',zone_id:'z',snapshot_id:'s'},aggregates:new Map([[meta[0],{kind:'presence',reported:2,total:2}]]),
  input:{deviceContent:{entity_metadata:meta},scopeAliasInput:{preparation:{registry_member_links:links}}}};
}
test('Standard · native time at condition check, lux and both targets, no effect inferred',async()=>{
 const {ruleWalk,ruleInput}=await rules(),z=fixture();
 const fields=ruleInput(z,'r',draft);
 for(const key of ['time_window','music_script','presence_source'])assert.deepEqual(fields[key],draft[key]);
 for(const [time,out] of [['21:59','outside'],['22:00','would_run'],['05:59','would_run'],['06:00','outside'],['','unknown'],['24:00','unknown']])
   assert.equal(ruleWalk(z,fields,{...sample,time}).status,out);
 assert.equal(ruleWalk(z,fields,{...sample,light:50}).status,'blocked');
 assert.equal(ruleWalk(z,fields,{...sample,elapsed:0}).status,'waiting');
 assert.equal(ruleWalk(z,fields,sample).stages.length,5);
 assert.equal(ruleWalk(z,{...fields,time_window:{after:'06:00',before:'22:00'}},sample).status,'outside');
});
test('Standard · no fallback to foreign script, degraded group or malformed time',async()=>{
 const {ruleInput}=await rules(),z=fixture();
 for(const delta of [{music_script:'script.foreign'},{presence_source:A},{when:'left'},{action:'light.turn_off'},
   {time_window:{after:'23:00',before:'23:00'}},{time_window:{after:'00:00',before:'24:01'}},{time_window:null}])
   assert.throws(()=>ruleInput(z,null,{...draft,...delta}));
 z.aggregates.values().next().value.reported=1;
 assert.throws(()=>ruleInput(z,null,draft));
});
test('Standard · read exact graph back, never flatten changed branch or order into an editable recipe',async()=>{
 const {managedRecipe}=await data();
 const step=(kind,label,entity,extra={})=>({kind,label,entity,references:entity?[entity]:[],...extra});
 const d={managed:true,partial:false,steps:[
    step('trigger','state',A,{from:'off',to:'on',minutes:1}),
    step('condition','numeric_state',X,{below:50}),
    step('condition','time',null,{after:'22:00:00',before:'06:00:00'}),
    step('action','parallel',null),step('action','light.turn_on',L,{branch:['Parallel 1']}),
    step('action','script.turn_on',S,{branch:['Parallel 2']})],
    edges:[[0,1],[1,2],[2,3],[3,4],[3,5]]};
 const {presence_source,...expected}=draft;
 assert.deepEqual(managedRecipe(d,A),expected);
 for(const mutate of [x=>x.steps[2].after='22:00:10',x=>x.edges[4][0]=4,x=>x.steps[0].entity=G,x=>x.steps[5].branch=['Parallel 1'],x=>x.steps[3].references=[L]]){
   const b=structuredClone(d);mutate(b);assert.equal(managedRecipe(b,A),null);
 }
});

test('Werkstatt · tag proposals stay descriptive, unique and local. Check labels before another helper',async()=>{
 const {helperTagHints}=await data(),{helperAvailability}=await rules(),z=fixture();
 const rule='automation.test_shop',rows=z.input.deviceContent.entity_metadata;
 const hint={zone:'z',automation:rule,role:'nachlauf',entity_id:'timer.shop'};
 const limit={...hint,role:'lux_grenze_entitaet',entity_id:'input_number.shop'};
 const check=(items,hints=[{entity_id:rule}],programs=[])=>helperTagHints(z.scope,rows,hints,programs,items);
 assert.deepEqual(check([hint,limit]),[hint,limit]);
 assert.deepEqual(check([hint,hint,limit]),[limit]);
 assert.deepEqual(check([hint,{...hint,entity_id:'timer.foreign'}]),[]);
 assert.deepEqual(check([{...hint,zone:'foreign'},{...hint,role:'lux'},{...hint,entity_id:'timer.shop\n'},
    {...hint,entity_id:X,role:'lux'},{...hint,automation:'automation.other'}]),[]);
 assert.deepEqual(check([hint],[]),[]);
 const local={row:{entity_id:rule,domain:'automation',snapshot_id:'s'},startRevision:'a'.repeat(64)};
 assert.deepEqual(check([hint],[],[local]),[hint]);
 assert.deepEqual(check([hint],[],[{...local,row:{...local.row,snapshot_id:'old'}}]),[]);
 assert.equal(helperAvailability(z,'threshold'),'offer');
 z.helperHints=check([hint,limit]);
 assert.equal(helperAvailability(z,'threshold'),'uncertain');
 assert.equal(helperAvailability(z,'duration'),'uncertain');
 assert.equal(helperAvailability(z,'brightness'),'offer');
});
test('Standard · module links retain the actual rule and helper, including disabled or partial rules',async()=>{
 const {modulePlan}=await import('../pilotsuite/web/ha-zone-controls.mjs');
 const zone=fixture(),[g,l,s,x]=zone.input.deviceContent.entity_metadata;
 const rule={id:'automation.existing',state:'off',refs:[g,l,s,x],partial:false,program:{moduleRoles:['time','light','script','presence','lux']}};
 const view={rules:[rule],groups:{light:[{row:l}],mood:[],more:[{row:s}],lux:[{row:x}],presence:[{row:g}]}};
 let plan=modulePlan(zone,view);
 assert.deepEqual(plan.lightRules,[rule]);assert.deepEqual(plan.moodRules,[rule]);
 assert.equal(plan.gap,false);
 rule.partial=true;rule.refs=[];rule.program.moduleRoles=[];
 assert.equal(modulePlan(zone,view).gap,false);
 view.rules=[];zone.hints=[{entity_id:rule.id}];
 assert.equal(modulePlan(zone,view).gap,false);
 zone.hints=[];zone.incomplete=true;
 assert.equal(modulePlan(zone,view).gap,false);
 zone.incomplete=false;
 assert.equal(modulePlan(zone,view).gap,true);
});
