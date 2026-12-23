const assert=require('node:assert/strict'), {readFileSync}=require('node:fs'), path=require('node:path');
const test=require('node:test');
const code=readFileSync(path.join(__dirname,'../pilotsuite/web/stock-habitus-inventory.js'),'utf8');
const lib=import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
function fixture(){
 const sensor=(entity_id,labels,extra={})=>({entity_id,labels,...extra});
 const state=(entity_id,attributes={},value='on')=>({entity_id,state:value,attributes});
 return {labels:['habitus_zone','kitchen','office'].map(label_id=>({label_id})),
  areas:[{area_id:'a',labels:['kitchen']},{area_id:'b',labels:['office']}],
  entities:[sensor('binary_sensor.kitchen',['habitus_zone','kitchen'],{area_id:'a'}),
   sensor('binary_sensor.office',['habitus_zone','office'],{area_id:'b'}),
   sensor('sensor.shared',['office','kitchen']),sensor('light.unread',['office']),
   sensor('light.area_only',[],{area_id:'a'}),sensor('sensor.hidden',['kitchen'],{hidden_by:'user'})],
  states:[state('binary_sensor.kitchen',{device_class:'presence'}),state('binary_sensor.office',{device_class:'occupancy'},'off'),
   state('sensor.shared',{unit_of_measurement:'lx',private_secret:'never'},'19'),state('light.area_only'),state('sensor.hidden')]};
}
test('direct label and unique zone area, readable shared associations, no private fields',async()=>{
 const {projectStockHabitusInventory:project}=await lib;
 const input=fixture();input.selected={anchor:'binary_sensor.office',entity:'sensor.shared'};
 const result=project(input);
 assert.equal(result.status,'current');
 assert.deepEqual(result.zones.map(z=>z.members.map(x=>x.id)),[['sensor.shared'],['sensor.shared']]);
 assert.equal(result.selected.member.state,'19');
 assert.doesNotMatch(JSON.stringify(result),/private_secret|unread|area_only|hidden/);
 input.selected={anchor:'binary_sensor.office',entity:'light.unread'};
 assert.equal(project(input).selected,null);
});
test('ambiguous and unreadable anchors do not merge',async()=>{
 const {projectStockHabitusInventory:project}=await lib;
 const input=fixture();
 input.entities.push({entity_id:'binary_sensor.duplicated',labels:['habitus_zone','kitchen'],area_id:'a'});
 assert.deepEqual(project(input).zones.map(z=>z.id),['binary_sensor.office']);
 input.areas.push({area_id:'conflict',labels:['office']});
 assert.deepEqual(project(input).zones,[]);
 input.labels.pop();input.labels.shift();
 assert.equal(project(input).status,'label_missing');
});
test('reads only three stock registries, using current session states and rejecting late route',async()=>{
 const {readStockHabitusInventory:read}=await lib,input=fixture(),calls=[];
 const byType={'config/entity_registry/list':'entities','config/label_registry/list':'labels','config/area_registry/list':'areas'};
 let active=true;
 const facade={states:input.states,async callWS(request){calls.push(request.type);return input[byType[request.type]];}};
 const value=await read(facade,()=>active);
 assert.equal(value.zones.length,2);
 assert.deepEqual(calls.sort(),Object.keys(byType).sort());
 const pending=read(facade,()=>active);active=false;
 assert.equal((await pending).status,'unavailable');
});

test('original URL is fixed same-origin and rechecks exact current membership',async()=>{
 const {resolveStockOriginal:original}=await lib,input=fixture(),calls=[];
 const byType={'config/entity_registry/list':'entities','config/label_registry/list':'labels','config/area_registry/list':'areas'};
 let active=true;
 const facade={states:input.states,async callWS(request){calls.push(request.type);return input[byType[request.type]];}};
 const resolve=(id='sensor.shared',origin='https://ha.example')=>original(facade,()=>active,'binary_sensor.office',id,origin);
 assert.equal(await resolve(),'https://ha.example/?more-info-entity-id=sensor.shared');
 assert.equal(await resolve('https://outside.example'),null);
 assert.equal(await resolve('sensor.shared','https://ha.example/ingress'),null);
 input.entities.find(row=>row.entity_id==='sensor.shared').labels=['kitchen'];
 assert.equal(await resolve(),null,'a reassigned entity has no original link');
 const pending=resolve();active=false;
 assert.equal(await pending,null);
 assert.ok(calls.every(type=>Object.hasOwn(byType,type)));
});

test('one light, exactly two hours, gaps retained, revocation after history fails closed',async()=>{
 const {readStockLightHistory:read}=await lib,input=fixture(),calls=[],now=Date.parse('2026-12-22T14:00:00Z');
 input.entities.push({entity_id:'light.fixture',labels:['office']});
 input.states.push({entity_id:'light.fixture',state:'on'});
 const byType={'config/entity_registry/list':'entities','config/label_registry/list':'labels','config/area_registry/list':'areas'};
 let revoke=false;
 const facade={states:input.states,async callWS(request){
  calls.push(request);
  if(Object.hasOwn(byType,request.type))return input[byType[request.type]];
  if(revoke)input.entities.find(row=>row.entity_id==='light.fixture').labels=[];
  return {'light.fixture':[{lu:now/1000-1,s:'on'},{lu:now/1000-60,s:'unavailable'},{lu:now/1000-120,s:'off'}],
   'light.foreign':[{lu:now/1000-2,s:'on'}]};
 }};
 const run=()=>read(facade,()=>true,'binary_sensor.office','light.fixture',now);
 assert.deepEqual((await run()).map(row=>row.state),['off',null,'on']);
 const history=calls.filter(row=>row.type==='history/history_during_period');
 assert.equal(history.length,1);assert.deepEqual(history[0].entity_ids,['light.fixture']);
 assert.equal(Date.parse(history[0].end_time)-Date.parse(history[0].start_time),7200000);
 assert.equal(history[0].no_attributes,true);
 revoke=true;assert.equal(await run(),null);
 const count=calls.length;
 assert.equal(await read(facade,()=>true,'binary_sensor.office','sensor.shared',now),null);
 assert.equal(calls.length,count);
});

test('snapshots distinguish explicit off, valid on intensity, and exact numeric sensor unit',async()=>{
 const {projectStockHabitusInventory:project,stockSnapshotText:text}=await lib,input=fixture();
 input.entities.push({entity_id:'light.fixture',labels:['office']});
 const light={entity_id:'light.fixture',state:'on',attributes:{brightness:128}};
 input.states.push(light);
 const member=id=>project(input).zones.find(z=>z.tag==='office').members.find(m=>m.id===id);
 assert.equal(text(member('sensor.shared')),'19 lx');
 assert.equal(text(member('light.fixture')),'Ein · 50 %');
 light.state='off';assert.equal(text(member('light.fixture')),'Aus');
 light.state='on';light.attributes.brightness='128';assert.equal(text(member('light.fixture')),'Ein');
 light.attributes.restored=true;assert.equal(text(member('light.fixture')),'Unbekannt');
});
test('numeric history retains decimal raw strings and observed gaps with no historic unit',async()=>{
 const {readStockSensorHistory:read}=await lib,input=fixture(),calls=[],now=Date.parse('2026-12-22T14:00:00Z');
 const byType={'config/entity_registry/list':'entities','config/label_registry/list':'labels','config/area_registry/list':'areas'};
 let active=true,mode='';
 const facade={states:input.states,async callWS(request){
  calls.push(request);
  if(byType[request.type])return input[byType[request.type]];
  if(mode==='scope')input.entities.find(r=>r.entity_id==='sensor.shared').labels=['kitchen'];
  if(mode==='session')active=false;
  return {'sensor.shared':[{lu:now/1000-1,s:'21.50',a:{unit_of_measurement:'private'}},
   {lu:now/1000-8,s:'unavailable'},{lu:now/1000-19,s:'-1.10e1'},
   {lu:now/1000-9000,s:'ancient'},{lu:now/1000-10,s:'0x10'}],
   'sensor.foreign':[{lu:now/1000-2,s:'334'}]};
 }};
 const run=()=>read(facade,()=>active,'binary_sensor.office','sensor.shared',now);
 assert.deepEqual(await run(),[{at:now-19000,value:'-1.10e1'},{at:now-10000,value:null},
   {at:now-8000,value:null},{at:now-1000,value:'21.50'}]);
 const history=calls.filter(r=>!byType[r.type]);
 assert.equal(history.length,1);assert.deepEqual(history[0].entity_ids,['sensor.shared']);
 assert.equal(Date.parse(history[0].end_time)-Date.parse(history[0].start_time),7200000);
 assert.equal(history[0].no_attributes,true);
 mode='session';assert.equal(await run(),null);
 active=true;mode='scope';assert.equal(await run(),null);
 const n=calls.filter(r=>!byType[r.type]).length;
 assert.equal(await run(),null);assert.equal(calls.filter(r=>!byType[r.type]).length,n);
});

test('visual identity is an optional presentation key from the exact readable registry row',async()=>{
 const {projectStockHabitusInventory:project,readStockHabitusInventory:read}=await lib,input=fixture();
 const a='a'.repeat(32),b='b'.repeat(32),secret='c'.repeat(32);
 input.entities[0].id=a;input.entities[1].id=b;input.entities[3].id=secret; // unavailable state, never exposed
 input.selected={anchor:'binary_sensor.office'};
 const result=project(input),office=result.zones.find(row=>row.id===input.selected.anchor);
 assert.equal(office.visual_id,'registry:'+b);assert.equal(result.selected.visual_id,office.visual_id);
 assert(!JSON.stringify(result).includes(secret));
 input.entities[1].entity_id='binary_sensor.renamed';input.entities[1].name='Neuer Name';input.states[1].entity_id=input.entities[1].entity_id;
 input.selected={anchor:input.entities[1].entity_id};
 assert.equal(project(input).selected.visual_id,office.visual_id);
 input.entities.push({entity_id:'sensor.duplicate',id:b,labels:[]});
 assert.equal(Object.hasOwn(project(input).selected,'visual_id'),false);
 input.entities.pop();input.entities[1].id='invalid';
 assert.equal(Object.hasOwn(project(input).selected,'visual_id'),false);
 delete input.entities[1].id;
 assert.equal(Object.hasOwn(project(input).selected,'visual_id'),false);
 input.entities[1].id=b;const calls=[],byType={'config/entity_registry/list':'entities','config/label_registry/list':'labels','config/area_registry/list':'areas'};
 const facade={states:input.states,async callWS(request){calls.push(request.type);return input[byType[request.type]];}};
 assert.equal((await read(facade,()=>true,input.selected)).selected.visual_id,office.visual_id);
 assert.deepEqual(calls.sort(),Object.keys(byType).sort());
});
