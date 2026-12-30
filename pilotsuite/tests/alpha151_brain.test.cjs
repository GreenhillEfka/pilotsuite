'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const rules=()=>import('../pilotsuite/web/ha-rules.mjs');
const data=()=>import('../pilotsuite/web/ha-zone-data.mjs');
const anchor='binary_sensor.presence',target='light.hall',lux='sensor.lux',rev='e'.repeat(64);
const fields={target,when:'entered',minutes:3,lux,below:30,action:'light.turn_on'};
const zone={scope:{anchor,zone_id:'z',tag:'a'},input:{scopeAliasInput:{preparation:{registry_member_links:[
  {entity_id:lux,stock_member:{unit:'lx'}}]}},deviceContent:{entity_metadata:[
  {entity_id:target,domain:'light',label:'Lampe'},
  {entity_id:lux,domain:'sensor',device_class:'illuminance',label:'Sensor'}]}}};
const probe={transition:'entered',elapsed:3,light:0};
const step=(kind,label,entity,extra={})=>({kind,label,entity,references:[entity],...extra});
const spec={managed:true,partial:false,revision:rev,steps:[
  step('trigger','state',anchor,{from:'off',to:'on',minutes:3}),
  step('condition','numeric_state',lux,{below:30}),step('action','light.turn_on',target)],edges:[[0,1],[1,2]]};
test('simulate exact transition, strict threshold, waiting, zero and unknown with no transport',async()=>{
  const {simulateRule}=await rules();
  for(const [sample,result] of [[{},'would_run'],[{transition:'left'},'different'],[{transition:'unchanged'},'different'],
    [{transition:'unknown'},'unknown'],[{elapsed:2},'waiting'],[{elapsed:null},'unknown'],[{light:30},'blocked'],
    [{light:29.9},'would_run'],[{light:31},'blocked'],[{light:null},'unknown'],[{light:''},'unknown'],[{light:-1},'unknown']]){
      assert.equal(simulateRule(zone,fields,{...probe,...sample}),result);
  }
  assert.equal(simulateRule(zone,{...fields,lux:null,below:null,minutes:0},{...probe,elapsed:0,light:null}),'would_run');
  assert.equal(simulateRule(zone,{...fields,target:'light.elsewhere'},probe),'unknown');
  assert.equal(simulateRule(zone,{...fields,when:'left'},{...probe,transition:'left'}),'would_run');
});
test('editing requires a complete personal linear HA rule of this very zone',async()=>{
  const {managedRecipe}=await data();
  assert.deepEqual(managedRecipe(spec,anchor),fields);
  for(const other of [{managed:false},{partial:true},{edges:[[0,2]]},{steps:[...spec.steps,spec.steps[2]]},
    {steps:[{...spec.steps[0],minutes:2.5},...spec.steps.slice(1)]},
    {steps:[...spec.steps.slice(0,2),{...spec.steps[2],references:[target,'light.b']}]}]){
    assert.equal(managedRecipe({...spec,...other},anchor),null);
  }
  assert.equal(managedRecipe(spec,'binary_sensor.other'),null);
});
test('activity belongs to the shown revision, expires, never borrows a neighbouring rule',async()=>{
 const {windowStarts}=await rules();
 const r={entity_id:'automation.hall',revision:rev,started_ms:12345000,age_ms:17999};
 const programs=[{row:{entity_id:r.entity_id,domain:'automation'},revision:rev,hasGraph:true}];
 assert.equal(windowStarts(programs,[r],300).get(r.entity_id).remaining,1701);
 for(const other of [{age_ms:20000},{age_ms:-2},{revision:'f'.repeat(64)},{entity_id:'automation.neighbour'},{started_ms:null}]){
   assert.equal(windowStarts(programs,[{...r,...other}],0).size,0);
 }
 assert.equal(windowStarts(programs,[r,r],0).size,0);
 assert.equal(windowStarts(programs,[r],2200).size,0);
});
test('a dense region can isolate its configured paths, never borrowing a foreign point',async()=>{
 const {brainPointFilter}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
 const positions=Array.from({length:210},(_,i)=>({member_id:'m'+i}));
 const metadata=new Map([['m4',{domain:'light',label:'Licht Süd',entity_id:'light.wall',aliases:['Wand']}],
  ['m6',{domain:'light',label:'Licht Süd',entity_id:'light.other'}],
  ['outside',{domain:'light',label:'Licht Süd',entity_id:'light.outside'}]]);
 const joined=new Set(['m4','m42','outside']);
 const show=(mode,q='')=>[...brainPointFilter(positions,metadata,joined,mode,q)];
 assert.deepEqual(show('links'),['m4','m42']);
 assert.deepEqual(show('all',' SU\u0308D '),['m4','m6']);
 assert.deepEqual(show('all','light.wall'),['m4']);
 assert.deepEqual(show('light','WAND'),['m4']);
 assert.deepEqual(show('light'),['m4','m6']);
 assert.deepEqual(show('links','other'),[]);
 assert.deepEqual(show('all','outside'),[]);
 assert.deepEqual(show('unknown'),[]);
 assert.equal(show('all').length,210);
});
test('simulation stops where the evidence ends and marks the proposed request as hypothetical',async()=>{
 const {ruleWalk}=await rules();
 for(const [delta,status,modes] of [
   [{transition:'left'},'different',['stop','pending','pending','pending']],
   [{elapsed:2},'waiting',['ok','wait','pending','pending']],
   [{elapsed:NaN},'unknown',['ok','unknown','pending','pending']],
   [{light:null},'unknown',['ok','ok','unknown','pending']],
   [{light:30},'blocked',['ok','ok','stop','pending']],
   [{light:0},'would_run',['ok','ok','ok','example']]]){
   const out=ruleWalk(zone,fields,{...probe,...delta});
   assert.deepEqual(out,{status,stages:modes});
 }
 assert.deepEqual(ruleWalk(zone,{...fields,lux:null,below:null},probe).stages,['ok','ok','skipped','example']);
 assert.equal(ruleWalk(zone,{...fields,target:'light.foreign'},probe).stages.includes('example'),false);
});
test('orbit zoom preserves the heading through the rear hemisphere and recenters without a scale jump',async()=>{
  const {orbitTools}=await import('../pilotsuite/web/brain-orbit.mjs');
  const element=()=>({append(){},setAttribute(){},removeAttribute(){}});
  const canvas=element(),document={createElement:element,activeElement:canvas};
  const orbit=orbitTools({document,canvas,host:element(),render(){},usable:()=>true,
    listen(node,name,fn){node[name]=fn;}});
  const [front,mid,back]=[0,.5,1].map(side=>orbit.direction(side));
  assert.ok(front[2]>.9&&Math.abs(mid[2])<1e-8&&back[2]<-.9);
  assert.ok(Math.abs(front[0]-back[0])<1e-8);
  assert.ok(Math.abs(back[2]+front[2])<1e-8);
  for(const side of [0,.25,.5,.75,1]){
    const v=orbit.direction(side);
    assert.ok(Math.abs(Math.hypot(...v)-1)<1e-8);
    assert.equal(v[1],front[1]);
  }
  const press=key=>canvas.keydown({key,preventDefault(){}});
  press('=');
  assert.equal(orbit.center(),1.2);
  assert.equal(orbit.zoom,1);
  press('ArrowRight');
  const turned=orbit.direction(.5);
  assert.ok(turned[2]<mid[2]);
  assert.ok(orbit.direction(0)[0]>front[0]);
  assert.ok(orbit.direction(1)[0]<back[0]);
  press('Home');
  assert.deepEqual(orbit.direction(0),front);
  assert.deepEqual(orbit.direction(1),back);
});
