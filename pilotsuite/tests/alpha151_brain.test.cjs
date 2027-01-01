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

// Sensor identity and unit may be known even when there is no measurement.
async function luxZone(state,attrs={}){
  const {prepareHaZones}=await data();
  const ids=[anchor,target,lux,'automation.hall'];
  const supplied={labels:[{label_id:'habitus_zone'},{label_id:'a',name:'A'}],areas:[],devices:[],
    entities:ids.map((entity_id,i)=>({entity_id,id:String(i+1).repeat(32),disabled_by:null,hidden_by:null,
      labels:i===0?['a','habitus_zone']:['a']})),
    states:ids.map((entity_id,i)=>({entity_id,state:i===2?state:'on',
      attributes:i===0?{device_class:'occupancy'}:i===2?{device_class:'illuminance',unit_of_measurement:'lx',...attrs}:{}})),
    programs:{'automation.hall':spec}};
  const {zones:[current]}=prepareHaZones(supplied,'current');
  return current;
}
test('retained lx metadata permits an explicit example without inventing a live value',async()=>{
  const {ruleChoices,ruleWalk,ruleInput}=await rules();
  for(const state of ['unavailable','unknown']){
    const z=await luxZone(state);
    const link=z.input.scopeAliasInput.preparation.registry_member_links.find(r=>r.entity_id===lux);
    assert.deepEqual(link.stock_member,{id:lux,state});
    const options=ruleChoices(z).sensors;
    assert.equal(options.length,1);
    assert.equal(options[0].eid,lux);
    assert.match(options[0].name,/Messwert fehlt/);
    const saved=z.programs[0].recipe;
    const actual=ruleInput(z,'ref',saved);
    assert.equal(actual.lux,lux);assert.equal(actual.below,30);
    assert.equal(ruleWalk(z,actual,{...probe,light:NaN}).status,'unknown');
    assert.equal(ruleWalk(z,actual,{...probe,light:30}).status,'blocked');
    assert.equal(ruleWalk(z,actual,probe).status,'would_run');
  }
});
test('a missing unit, wrong class or uncertain identity never drops the saved lux condition',async()=>{
  const {ruleChoices,ruleInput}=await rules();
  for(const attrs of [{unit_of_measurement:undefined},{unit_of_measurement:'W'},{device_class:'power'},
    {restored:true},{assumed_state:true},{restored:null},{assumed_state:0}]){
    const z=await luxZone('unavailable',attrs);
    assert.equal(ruleChoices(z).sensors.length,0);
    assert.throws(()=>ruleInput(z,'ref',fields),/invalid/);
    assert.equal(z.programs[0].recipe.lux,lux);
  }
  const fresh=await luxZone('0');
  assert.doesNotMatch(ruleChoices(fresh).sensors[0].name,/Messwert fehlt/);
});

test('only editable definitions offer the simulator, keeping the previous lux selection intact',async()=>{
  const {bindRules}=await rules();
  for(const [attrs,allowed] of [[{},true],[{unit_of_measurement:null},false],[{restored:true},false]]){
    const z=await luxZone('unavailable',attrs);
    const nodes=[];
    function createElement(tag){
      const o={tag,children:[],isConnected:true,append(c){this.children.push(c);c.parentElement=this;},
        setAttribute(k,v){this[k]=v;},focus(){},scrollIntoView(){}};
      nodes.push(o);return o;
    }
    const panel=createElement('details'),notice=createElement('p');
    const doc={createElement,getElementById:id=>id==='ps-rules'?panel:notice};
    const denied=()=>assert.fail('passive editor opening must not issue a request');
    const editor=bindRules(doc,z,{layout_ref:'x'},()=>true,null,denied,denied,denied);
    const [item]=z.programs;
    assert.equal(editor.canEdit(item),allowed);
    assert.equal(editor.canEdit({...item}),false);
    assert.equal(nodes.some(n=>n.tag==='button'&&n.textContent.startsWith('Anpassen und simulieren')),allowed);
    assert.equal(editor.open(item,null),allowed);
    if(allowed){
      assert.equal(nodes.filter(n=>n.tag==='select')[2].value,lux);
      assert.equal(nodes.filter(n=>n.tag==='input')[1].value,30);
    }else assert.ok(!panel.open);
    assert.equal(item.recipe.lux,lux);
  }
});

test('current HA runs require positive counts and exact revisions, never a new start',async()=>{
  const {windowRuns,windowStarts}=await rules();
  const id='automation.timer',revision='a'.repeat(64);
  const local={row:{domain:'automation',entity_id:id},hasGraph:true,revision};
  const item={entity_id:id,revision,current:2};
  for(const p of [local,{...local,hasGraph:false,revision:null,startRevision:revision}]){
    assert.equal(windowRuns([p],[item],0).get(id).current,2);
    assert.match(windowRuns([p],[item],0).get(id).text,/2 Läufe.*Warteschlange/);
    assert.doesNotMatch(windowRuns([p],[{...item,current:1}],0).get(id).text,/Warteschlange/);
    assert.equal(windowStarts([p],[item],0).size,0);
    assert.equal(windowRuns([p],[item,item],0).size,0);
    for(const bad of [{revision:'b'.repeat(64)},{entity_id:id+'0'},...[0,null,true,'1',NaN,-1,1.1,2**53].map(current=>({current}))])
      assert.equal(windowRuns([p],[{...item,...bad}],0).size,0);
    assert.equal(windowRuns([p],[item],35000).size,0);
    assert.equal(windowRuns([p],[item],-1).size,0);
    assert.equal(windowRuns([p],null,0).size,0);
  }
  assert.equal(windowRuns([{...local,row:{domain:'scene',entity_id:id}}],[item],0).size,0);
});
