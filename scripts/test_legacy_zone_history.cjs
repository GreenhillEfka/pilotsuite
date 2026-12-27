'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
  const file=path.resolve(__dirname,'../pilotsuite/pilotsuite/web/legacy-zone-history.js');
  const {normalizeLegacyZoneHistory:normalize,normalizeLegacyHabitusHistory:associate}=await import('data:text/javascript;base64,'+fs.readFileSync(file).toString('base64'));
  const anchor='binary_sensor.room',light='light.desk',other='light.shelf';
  const scope={anchor,lights:[light,other],names:{[light]:'Tischlampe'},start:0,end:7200000};
  const rows={[anchor]:[{s:'off',lu:1},{s:'on',lu:2},{s:'on',lu:3}],
    [light]:[{state:'on',last_updated:'1970-01-01T00:00:01.000Z',entity_id:light},{s:'unavailable',lu:2},
      {s:'off',lu:3},{s:'off',lu:4},{s:'on',lu:5},{s:'off',lu:6},{s:'on',lu:6},{s:'off',lu:7}]};
  const result=normalize(rows,scope);
  assert.deepEqual(result,{zone:anchor,timeline:[
    {at:'1970-01-01T00:00:05.000Z',label:'Tischlampe · Ein',kind:'Beobachtet'},
    {at:'1970-01-01T00:00:02.000Z',label:'Zonenpräsenz · Anwesend',kind:'Beobachtet'}
  ],actions:[],gaps:3,truncated:false});
  assert.equal(normalize({...rows,'light.foreign':[]},scope),null);
  assert.equal(normalize(rows,{...scope,end:7200001}),null);
  assert.equal(normalize({...rows,[light]:Array(1501).fill({s:'on',lu:1})},scope),null);
  assert.deepEqual(normalize({},scope),{zone:anchor,timeline:[],actions:[],gaps:3,truncated:false});
  assert.equal(normalize({...rows,[light]:[{s:'on',lu:1},{s:'off',lu:'broken'},{s:'on',lu:3}]},scope).timeline.length,1);
  const clipped=normalize({[anchor]:Array.from({length:200},(_,i)=>({s:i%2?'on':'off',lu:i}))},scope);
  assert.equal(clipped.timeline.length,160);assert(clipped.truncated);
  const exact={anchor,entity:light,start:0,end:7200000};
  const presence=(s,lu,a={})=>({s,lu,a:{device_class:'occupancy',...a}});
  const lamp=(s,lu,a={})=>({s,lu,a});
  const evidence={
    [anchor]:[presence('off',1),presence('on',10),presence('off',90),presence('on',100),
      presence('unknown',120),presence('off',190),presence('on',200),presence('off',350),presence('on',400)],
    [light]:[lamp('off',2),lamp('on',50),lamp('off',80),lamp('on',121),lamp('off',190),
      lamp('on',200),lamp('off',360),lamp('on',521)],
  };
  assert.deepEqual(associate(evidence,exact),{entity:light,paired:1,gaps:1});
  assert.equal(associate({...evidence,'light.foreign':[]},exact),null);
  assert.equal(associate({...evidence,[light]:[lamp('off',100),lamp('on',90)]},exact),null);
  assert.equal(associate({...evidence,[light]:[lamp('off',2),lamp('on',50,{restored:true})]},exact).paired,0);
  assert.equal(associate({...evidence,[light]:[lamp('off',2),lamp('on',50),lamp('off',50)]},exact).paired,0);
  console.log('Legacy zone history normalization checks passed.');
})().catch(err=>{console.error(err);process.exitCode=1;});

(async()=>{
 const file=path.resolve(__dirname,'../pilotsuite/pilotsuite/web/legacy-zone-history.js');
 const {projectSelectedStockZoneHistory:history,captureSelectedStockZoneSample:capture,projectSelectedStockZoneSamples:live}=await import('data:text/javascript;base64,'+fs.readFileSync(file).toString('base64'));
 assert.equal(typeof history,'function');assert.equal(typeof capture,'function');assert.equal(typeof live,'function');
 const anchor='binary_sensor.room',A='binary_sensor.motion_a',B='binary_sensor.motion_b',start=1000,end=start+21600000;
 const selected=(sources=[{id:A,deviceClass:'motion'},{id:B,deviceClass:'occupancy'}])=>Object.freeze({anchor,sources:Object.freeze(sources.map(row=>Object.freeze({role:'presence',decision:'relevant',...row})))});
 const scope=selected(),short=(id,s,lu,lc=lu,attrs={})=>({ei:id,s,lu,...(lc===lu?{}:{lc}),a:{device_class:id===A?'motion':'occupancy',...attrs}});
 const full=(id,state,at,changed=at,attrs={})=>({entity_id:id,state,last_updated:new Date(at).toISOString(),last_changed:new Date(changed).toISOString(),attributes:{device_class:id===A?'motion':'occupancy',...attrs},context:{user_id:'not_returned'}});
 const at=seconds=>Math.round(seconds*1e6),results=[];
 const check=(name,fn)=>{fn();results.push(name);};
 check('one selected zone with exact relevant typed rows, episodes 300s and no claimed completeness',()=>{
  const raw={[A]:[short(A,'off',1),short(A,'on',2),short(A,'on',3,2),short(A,'off',10),short(A,'on',302),short(A,'on',302)],
   [B]:[short(B,'off',1),short(B,'on',2),short(B,'off',40),short(B,'on',301.999999)]};
  const r=history(raw,scope,start,end);
  assert(r);assert.equal(r.anchor,anchor);assert.equal(r.source,'ha-recorder-at-read');assert.equal(r.fullCoverage,false);assert.equal(r.historicalIdentity,'not-established');assert.equal(r.persisted,false);
  assert.deepEqual(r.observations,[{entity:A,at_us:at(2)},{entity:B,at_us:at(2)},{entity:B,at_us:at(301.999999)},{entity:A,at_us:at(302)}]);
  assert.deepEqual(r.episodes,[at(2),at(302)]);assert.equal(r.sources.find(x=>x.entity===A).activations,2);
  assert(Object.isFrozen(r)&&Object.isFrozen(r.sources)&&Object.isFrozen(r.observations));assert(!JSON.stringify(r).includes('user_id'));
 });
 check('one role source works, foreign/unknown scope/duplicate/unfrozen source denied',()=>{
  const raw={[A]:[short(A,'off',1),short(A,'on',2)]};
  assert.equal(history(raw,selected([{id:A,deviceClass:'motion'}]),start,end).observations.length,1);
  for(const candidate of [selected([{id:A,deviceClass:'motion',decision:'ignored'}]),selected([{id:A,deviceClass:'motion',role:'other'}]),selected([{id:A,deviceClass:'door'}]),selected([{id:A,deviceClass:'motion'},{id:A,deviceClass:'motion'}]),{anchor,sources:scope.sources},selected([]),selected(Array.from({length:49},(_,i)=>({id:'binary_sensor.x'+i,deviceClass:'motion'})))])assert.equal(history(raw,candidate,start,end),null);
  assert.equal(history({...raw,'binary_sensor.foreign':[]},scope,start,end),null);assert.equal(history(raw,scope,start,end+1),null);
  const sparse=[];sparse[1]=Object.freeze({id:A,role:'presence',deviceClass:'motion',decision:'relevant'});
  assert.equal(history(raw,Object.freeze({anchor,sources:Object.freeze(sparse)}),start,end),null);
 });
 check('missing series is unknown, duplicate conflicts and restored/assumed reset positive baseline',()=>{
  const raw={[A]:[short(A,'off',1),short(A,'on',2),short(A,'off',2),short(A,'on',2),short(A,'on',3),
    short(A,'off',4),short(A,'on',5,5,{restored:true}),short(A,'on',6),short(A,'off',7),short(A,'on',8,8,{assumed_state:true}),short(A,'on',9),
    short(A,'off',10),short(A,'on',11),short(A,'off',12),short(A,'on',13,13,{device_class:'door'}),short(A,'on',14),
    short(A,'off',15),short(A,'on',16,15),short(A,'off',17),short(A,'on',18)]};
  const r=history(raw,scope,start,end);
  assert(r);assert.equal(r.fullCoverage,false);assert.equal(r.gaps,true);
  assert.deepEqual(r.observations,[{entity:A,at_us:at(11)},{entity:A,at_us:at(18)}]);
  assert.deepEqual(r.episodes,[at(11)]);assert.equal(r.sources.find(x=>x.entity===B).status,'not-recorded');
 });
 check('no baseline no activation, no bridging same-state changed time or invalid sample, explicit gaps',()=>{
  const raw={[A]:[short(A,'on',1),short(A,'off',2),short(A,'off',3,3),short(A,'on',4),
   short(A,'off',5),short(A,'unknown',6),short(A,'on',7),short(A,'off',8),short(A,'on',9)]};
  const r=history(raw,scope,start,end);assert.deepEqual(r.observations,[{entity:A,at_us:at(9)}]);assert(r.gaps);
  assert.equal(history({[A]:[]},scope,start,end).observations.length,0);assert(history({[A]:[short(A,'off',10),short(A,'on',11)]},selected([{id:A,deviceClass:'motion'}]),start,end).gaps);
  assert.equal(history({[A]:[short(A,'off',3),short(A,'on',2)]},scope,start,end),null);
 });
 check('wrong entity, mixed aliases, malformed timestamp, bound and foreign prototype never read',()=>{
  for(const raw of [
    {[A]:[{...short(B,'off',1),a:{device_class:'motion'}}]},
    {[A]:[{...short(A,'off',1),state:'off'}]},
    {[A]:[{...short(A,'off',1),last_updated:'1970-01-01T00:00:01.000Z'}]},
    {[A]:[{...short(A,'off',1),lu:'bad'}]},
    {[A]:[{...short(A,'off',1),lu:21602}]},
    {[A]:Array.from({length:1501},()=>short(A,'off',1))},
    {[A]:[Object.create({s:'off',lu:1,a:{device_class:'motion'}})]},
  ])assert.equal(history(raw,scope,start,end),null);
  const getter={};Object.defineProperty(getter,A,{enumerable:true,get(){assert.fail('never invoke raw accessor');}});assert.equal(history(getter,scope,start,end),null);
 });
 check('full UTC microsecond timestamps preserved, invalid calendar not normalized, no outside-window positives',()=>{
  const raw={[A]:[
   {entity_id:A,state:'off',last_updated:'1970-01-01T00:00:01.000000+00:00',last_changed:'1970-01-01T00:00:01.000000+00:00',attributes:{device_class:'motion'},context:{private:'never'}},
   {entity_id:A,state:'on',last_updated:'1970-01-01T00:00:02.000001Z',last_changed:'1970-01-01T00:00:02.000001Z',attributes:{device_class:'motion'}}
  ]};
  assert.deepEqual(history(raw,scope,start,end).observations,[{entity:A,at_us:2000001}]);
  assert.equal(history({[A]:[{...raw[A][0],last_updated:'1970-02-31T00:00:01Z'}]},scope,start,end),null);
  assert.equal(history({[A]:[short(A,'off',0),short(A,'on',2)]},scope,start,end).observations.length,0);
  assert.equal(history({[A]:[short(A,'off',1),short(A,'on',end/1000)]},scope,start,end).observations.length,0);
 });
 const sample=(at,states)=>capture(states,scope,at);
 check('live actual reported between-sample appearance is distinct from Recorder and no inferred episode',()=>{
  const from=sample(1000,{[A]:full(A,'off',900),[B]:full(B,'off',900)});
  const to=sample(2000,{[A]:full(A,'on',1800,1500),[B]:full(B,'unknown',1800)});
  const r=live(from,to,scope);assert(r);assert.equal(r.source,'ha-current-state-samples');assert.equal(r.fullCoverage,false);assert.equal(r.persisted,false);assert.equal(r.episodes,undefined);assert.equal(r.gaps,true);
  assert.deepEqual(r.observations,[{entity:A,at_us:1500000}]);assert.equal(r.sources.find(x=>x.entity===B).records,2);assert.equal(r.sources.find(x=>x.entity===B).usable,1);
  assert(!JSON.stringify(r).includes('user_id')&&!JSON.stringify(r).includes('not_returned'));
 });
 check('live stale, clock rollback, hidden restored, unknown, attr-only and foreign never positive',()=>{
  const from=sample(1000,{[A]:full(A,'off',900),[B]:full(B,'off',900)});
  for(const next of [full(A,'on',1800,900),full(A,'on',2200,1500),full(A,'on',1800,1500,{restored:true}),full(A,'on',1800,1500,{assumed_state:true}),full(A,'on',1800,1500,{device_class:'door'}),full(A,'unknown',1800),full(A,'off',1800,900),full(A,'off',1800,1700)]){
   assert.equal(live(from,sample(2000,{[A]:next}),scope).observations.length,0);
  }
  assert.equal(live(from,sample(999,{[A]:full(A,'on',900)}),scope),null);
  assert.equal(live(from,sample(2000,{[A]:full(A,'on',1800,1500),'binary_sensor.foreign':full(B,'on',1800)}),scope),null);
  assert.equal(live(sample(1000,{[A]:full(A,'unknown',900)}),sample(2000,{[A]:full(A,'on',1800,1500)}),scope).observations.length,0);
  assert.equal(live(from,sample(2000,{[A]:short(A,'on',1.8)}),scope),null);
 });
 check('live captured value is immutable and exact scope identity not a mutable HA map or fake receipt',()=>{
  const row=full(A,'off',900),first=sample(1000,{[A]:row}),other=selected();
  assert(first&&Object.isFrozen(first)&&Object.isFrozen(first.rows)&&Object.isFrozen(first.rows[0]));
  row.state='on';row.attributes.device_class='door';
  const next=sample(2000,{[A]:full(A,'on',1800,1500)});
  assert.deepEqual(live(first,next,scope).observations,[{entity:A,at_us:1500000}]);
  assert.equal(live(first,next,other),null);assert.equal(live(Object.freeze({...first}),next,scope),null);
  assert(!JSON.stringify(first).includes('user_id'));
 });
 console.log('Selected stock learning observation checks passed: '+results.length+' / '+results.length);
})().catch(err=>{console.error(err);process.exitCode=1;});

(async()=>{
 const file=path.resolve(__dirname,'../pilotsuite/pilotsuite/web/legacy-zone-history.js');
 const {projectSelectedStockZoneHistory:history,captureSelectedStockZoneSample:capture,projectSelectedStockZoneSamples:live}=await import('data:text/javascript;base64,'+fs.readFileSync(file).toString('base64'));
 const id='binary_sensor.motion_a',scope=Object.freeze({anchor:'binary_sensor.room',sources:Object.freeze([Object.freeze({id,role:'presence',deviceClass:'motion',decision:'relevant'})])});
 const p=(s,lu,lc=lu)=>({ei:id,s,lu,...(lc===lu?{}:{lc}),a:{device_class:'motion'}});
 const start=1000,end=start+21600000;
 const invalidAt=history({[id]:[p('off',1),p('on',2.0000004)]},scope,start,end);
 const invalidBoth=history({[id]:[p('off',1),p('on',2.0000004,2.0000003)]},scope,start,end);
 const invalidChange=history({[id]:[p('off',1),p('on',2,1.9999997)]},scope,start,end);
 const rejected={invalidAt:invalidAt===null,invalidBoth:invalidBoth===null,invalidChange:!!invalidChange&&invalidChange.observations.length===0&&invalidChange.gaps===true};
 console.log('MICROSECOND-REJECT='+JSON.stringify(rejected));assert.deepEqual(rejected,{invalidAt:true,invalidBoth:true,invalidChange:true});
 const good=history({[id]:[p('off',1.000001),p('on',2.000001)]},scope,start,end);
 assert.deepEqual(good.observations,[{entity:id,at_us:2000001}]);
 // Round-trip a realistic HA epoch, including one-microsecond neighbours.
 const epoch=1798340000,ms=(epoch-1)*1000,us=epoch*1000000+1;
 const exact=history({[id]:[p('off',epoch-1),p('on',us/1000000),p('off',(us+1)/1000000),p('on',(us+2)/1000000)]},
  scope,ms,ms+21600000);
 assert.deepEqual(exact.observations,[{entity:id,at_us:us},{entity:id,at_us:us+2}]);

 const first=capture({[id]:{entity_id:id,state:'off',last_updated:0.9,last_changed:0.9,attributes:{device_class:'motion'}}},scope,1000);
 const last=capture({[id]:{entity_id:id,state:'on',last_updated:1.9,last_changed:1.5000004,attributes:{device_class:'motion'}}},scope,2000);
 assert(first&&last);const sampled=live(first,last,scope);assert(sampled.gaps);assert.deepEqual(sampled.observations,[]);
 console.log('Selected stock learning microsecond checks passed: 6 / 6');
})().catch(err=>{console.error(err);process.exitCode=1;});

(async()=>{
 const file=path.resolve(__dirname,'../pilotsuite/pilotsuite/web/legacy-zone-history.js');
 const {projectSelectedStockSensorHistory:history,isSelectedStockNumericSensorScope:eligible}=await import('data:text/javascript;base64,'+fs.readFileSync(file).toString('base64'));
 assert.equal(typeof history,'function');assert.equal(typeof eligible,'function');
 const entity='sensor.room_temperature',other='sensor.foreign',start=1000,end=start+7200000;
 const scopeFor=(deviceClass='temperature',unit='°C',id=entity)=>Object.freeze({entity:id,unit,deviceClass});
 const scope=scopeFor(),attrs=(extra={})=>({device_class:'temperature',unit_of_measurement:'°C',...extra});
 const row=(s,lu,a=attrs())=>({ei:entity,s,lu,a});
 const project=(rows,selected=scope)=>history({[selected.entity]:rows},selected,start,end);
 const checks=[];const check=(name,fn)=>{fn();checks.push(name);};
 check('exact known actual points, zero/negative, foreign context absent and current value never injected',()=>{
  const r=project([row('99',0),{...row('-4.5',1.000001),c:{user_id:'private'}},row('0',2),row('18.75',4.000001)]);
  assert.deepEqual(r.rows,[{lu:1.000001,s:'-4.5',a:{unit_of_measurement:'°C'}},{lu:2,s:'0',a:{unit_of_measurement:'°C'}},
    {lu:4.000001,s:'18.75',a:{unit_of_measurement:'°C'}}]);
  assert.deepEqual(r.lastRecorded,{at_us:4000001,value:18.75});assert.deepEqual(r.latestReported,{at_us:4000001,status:'recorded'});
  assert.equal(r.window_start_us,1000000);assert.equal(r.window_end_us,7201000000);assert.equal(r.fullCoverage,false);
  assert.equal(r.historicalIdentity,'not-established');assert.equal(r.status,'recorded');assert.equal(r.gaps,0);
  assert(Object.isFrozen(r)&&Object.isFrozen(r.rows)&&r.rows.every(x=>Object.isFrozen(x)&&Object.isFrozen(x.a)));
  assert(!JSON.stringify(r).includes('private'));assert.equal(Object.hasOwn(r,'currentValue'),false);
 });
 check('one actual scope only; unit-bearing generic, known class and exact unit, no authority or synthetic scope',()=>{
  assert.equal(project([row('0',2,{unit_of_measurement:'W'})],scopeFor(null,'W')).lastRecorded.value,0);
  assert.equal(project([row('12',2,{device_class:'aqi'})],scopeFor('aqi',null)).rows[0].a.unit_of_measurement,null);
  assert.equal(project([row('7.1',2,{device_class:'ph'})],scopeFor('ph',null)).lastRecorded.value,7.1);
  assert.equal(project([row('0',2,{})],scopeFor(null,null)).lastRecorded.value,0);
  assert(eligible(scopeFor('power_factor',null)));assert(!eligible(scopeFor('uptime','s')));assert(!eligible(scopeFor('temperature',null)));
  assert.equal(project([row('5',2,attrs({device_class:'humidity',unit_of_measurement:'%'}))],scopeFor('humidity','%')).lastRecorded.value,5);
  assert.equal(project([row('0',2,attrs({device_class:'illuminance',unit_of_measurement:'lx'}))],scopeFor('illuminance','lx')).lastRecorded.value,0);
  for(const candidate of [scopeFor('temperature','banana'),scopeFor('enum','%'),scopeFor('timestamp','s'),scopeFor('date','d'),
   scopeFor('motion','°C'),scopeFor('temperature',' °C '),scopeFor(null,''),scopeFor(null,'W\nx'),scopeFor('sensor.other','°C'),scopeFor('temperature','°C','binary_sensor.room'),scopeFor('temperature','°C',entity+'\n'),scopeFor('unknown_class','W'),
   {...scope},Object.freeze({...scope,currentValue:25})])assert.equal(history({[entity]:[]},candidate,start,end),null);
  assert.equal(history({[entity]:[]},scope,start,end+1),null);assert.equal(history({[entity]:[],[other]:[]},scope,start,end),null);
 });
 check('actual full UTC and compressed time remain distinct at microsecond precision',()=>{
  const full=(state,at)=>({entity_id:entity,state,last_updated:at,last_changed:at,attributes:attrs(),context:{secret:'do-not-return'}});
  const r=project([full('20.5','1970-01-01T00:00:02.000001Z'),row('20.6',2.000002),full('20.7','1970-01-01T00:00:02.000003+00:00')]);
  assert.deepEqual(r.rows.map(x=>x.lu),[2.000001,2.000002,2.000003]);
  assert.equal(r.lastRecorded.at_us,2000003);assert(!JSON.stringify(r).includes('secret'));
  assert.equal(project([row('2',2.0000004)]),null);
  assert.equal(project([full('3','1970-02-31T00:00:02Z')]),null);
  assert.equal(project([full('3','1970-01-01T00:00:02Z\n')]),null);
  const a=1798369200001,b=a+7200000;
  const recent=history({[entity]:[row('1',1798369200.001001),row('2',1798369200.001002)]},scope,a,b);
  assert.deepEqual(recent.rows.map(x=>x.lu),[1798369200.001001,1798369200.001002]);assert.equal(recent.lastRecorded.at_us,1798369200001002);
 });
 check('conflicting duplicate including rounded numbers remains an explicit gap forever',()=>{
  const r=project([row('1.0',2),row('01e0',2),row('2',3),row('2.1',3),row('2',3),
    row('9007199254740992',4),row('9007199254740993',4),row('0',5),row('unknown',5),
    row('6',6),row('6',6),row('7',7),row('8',7),row('7',7)]);
  assert.deepEqual(r.rows.map(x=>[x.lu,x.s]),[[2,'1.0'],[3,'unknown'],[4,'unknown'],[5,'unknown'],[6,'6'],[7,'unknown']]);
  assert.equal(r.gaps,4);assert.deepEqual(r.lastRecorded,{at_us:6000000,value:6});
  assert.deepEqual(r.latestReported,{at_us:7000000,status:'gap'});
 });
 check('different/missing unit or class, restored, assumed, wrappers, invalid decimals all reported gaps',()=>{
  const r=project([
   row('20',1),row('20',2,attrs({unit_of_measurement:'°F'})),row('20',3,attrs({device_class:'humidity'})),
   row('20',4,{}),row('20',5,attrs({restored:true})),row('20',6,attrs({assumed_state:true})),
   row('20',7,attrs({entity_id:[entity]})),row('',8),row('NaN',9),row('Infinity',10),row('  ',11),row('1e999',12),
   row('1e-999',13),row('0x10',14),row('2',15,attrs({restored:undefined})),row('2',16,attrs({unit_of_measurement:undefined})),
   row('2',17,attrs({device_class:undefined})),row('2',18,attrs({group:false})),row('2',19,attrs({assumed_state:false,restored:false})),
   {...row('4',20),lc:20.000001},{...row('4',21),lc:20.0000004}]);
  assert.equal(r.rows.length,21);assert.deepEqual(r.rows.filter(x=>x.s!=='unknown').map(x=>[x.lu,x.s]),[[1,'20'],[19,'2']]);
  assert.equal(r.gaps,19);assert.equal(r.latestReported.status,'gap');
  assert.equal(project([row('2\n',1)]).gaps,1);
  assert.equal(project([row('2',1,{device_class:'temperature',unit_of_measurement:null})]).gaps,1);
  assert.equal(project([row('8',2,{device_class:'temperature',unit_of_measurement:'°C'})],scopeFor(null,'°C')).gaps,1);
  assert.equal(project([row('8',2,{device_class:undefined,unit_of_measurement:'°C'})],scopeFor(null,'°C')).gaps,1);
 });
 check('empty, all invalid, start/end actual records, no extrapolated history',()=>{
  for(const r of [history({},scope,start,end),project([]),project([row('2',0)])]){
   assert.equal(r.status,'not-recorded');assert.deepEqual(r.rows,[]);assert.equal(r.lastRecorded,null);assert.equal(r.latestReported,null);assert.equal(r.fullCoverage,false);
  }
  const bad=project([row('unknown',2)]);assert.equal(bad.status,'unknown');assert.equal(bad.lastRecorded,null);assert.deepEqual(bad.latestReported,{at_us:2000000,status:'gap'});
  const edges=project([row('5',1),row('6',end/1000)]);assert.deepEqual(edges.rows.map(x=>x.lu),[1,end/1000]);assert.equal(edges.fullCoverage,false);
  assert.equal(project([row('5',end/1000+1)]),null);
  assert.equal(project([row('5',3),row('6',2)]),null);
 });
 check('malformed own records or identity cannot leak or silently make a numeric point',()=>{
  const foreign={...row('4',2),ei:other};
  const get=Object.defineProperty({},entity,{enumerable:true,get(){assert.fail('never invoke raw scope getter');}});
  assert.equal(history(get,scope,start,end),null);
  const badAttrs=Object.defineProperty(attrs(),'unit_of_measurement',{enumerable:true,get(){assert.fail('never invoke attrs getter');}});
  assert.equal(project([row('4',2,badAttrs)]).gaps,1);
  const inherited=Object.create({unit_of_measurement:'°C',device_class:'temperature'});
  assert.equal(project([row('4',2,inherited)]).gaps,1);
  for(const candidate of [foreign,{...row('4',2),ei:undefined},{...row('4',2),state:'4'},{...row('4',2),last_updated:'1970-01-01T00:00:02Z'},
   {...row('4',2),entity_id:entity},null,Object.create(row('4',2)),{s:'4',a:attrs()},{s:'4',a:attrs(),lc:2},{...row('4',2),lu:NaN}]){
   assert.equal(project([candidate]),null);
  }
  const missing=[];missing[1]=row('4',2);assert.equal(project(missing),null);
  assert.equal(project(Array.from({length:1501},()=>row('4',2))),null);
 });
 console.log('Selected stock numeric sensor history checks passed: '+checks.length+' ('+checks.join('; ')+').');
})().catch(err=>{console.error(err);process.exitCode=1;});

(async()=>{
 const file=path.resolve(__dirname,'../pilotsuite/pilotsuite/web/legacy-zone-history.js');
 const {projectSelectedStockSensorHistory:history}=await import('data:text/javascript;base64,'+fs.readFileSync(file).toString('base64'));
 const entity='sensor.physical',start=1000,end=start+7200000;
 const project=(kind,unit,values)=>history({[entity]:values.map((s,i)=>({s,lu:i+2,a:{device_class:kind,unit_of_measurement:unit}}))},
  Object.freeze({entity,unit,deviceClass:kind}),start,end);
 const exact=[['illuminance','lx','-1'],['temperature','°C','-300'],['humidity','%','120']];
 console.log('PHYSICAL-BOUND-CONTROL='+JSON.stringify(exact.map(([kind,unit,value])=>{const r=project(kind,unit,[value]);return {kind,unit,value,status:r.status,gaps:r.gaps,last:r.lastRecorded};})));
 for(const [kind,unit,value] of exact){
  const r=project(kind,unit,[value]);assert.equal(r.status,'unknown');assert.equal(r.rows[0].s,'unknown');assert.equal(r.gaps,1);
  assert.equal(r.lastRecorded,null);assert.deepEqual(r.latestReported,{at_us:2000000,status:'gap'});
 }
 for(const [kind,unit,good,bad] of [
  ['illuminance','lx','0','-0.01'],['illuminance','lux','0','-1'],['temperature','°C','-273.15','-273.15000000000001'],
  ['temperature','°F','-459.67','-459.67000000000001'],['temperature','K','0','-1'],
  ['temperature','°C','-5','-274'],['humidity','%','100','100.000000000000001'],['humidity','%','0','-0.1']
 ]){
  const r=project(kind,unit,[good,bad]);assert.equal(r.status,'recorded');assert.equal(r.rows[0].s,good);assert.equal(r.rows[1].s,'unknown');assert.equal(r.gaps,1);
  assert.deepEqual(r.lastRecorded,{at_us:2000000,value:Number(good)});assert.deepEqual(r.latestReported,{at_us:3000000,status:'gap'});
 }
 // These are actual reported numeric magnitudes, not inferred physical bounds.
 assert.equal(project('temperature_delta','°C',['-400']).lastRecorded.value,-400);
 assert.equal(project('power','W',['-12.5']).lastRecorded.value,-12.5);
 assert.equal(project('temperature','°C',['-2.7315e2']).lastRecorded.value,-273.15);
 assert.equal(project('humidity','%',['1e2']).lastRecorded.value,100);
 console.log('Selected stock numeric sensor physical plausibility checks passed: 15 / 15.');
})().catch(err=>{console.error(err);process.exitCode=1;});


// At-read manual review is not the native reconciled proposal or a learned
// rule. Keep the existing observation and live sample contracts unchanged.
(async()=>{
 const file=path.resolve(__dirname,'../pilotsuite/pilotsuite/web/legacy-zone-history.js');
 const {projectSelectedStockZoneHistory:history,captureSelectedStockZoneSample:capture,
  projectSelectedStockZoneSamples:live,reviewSelectedStockZoneObservation:review}=await import('data:text/javascript;base64,'+fs.readFileSync(file).toString('base64'));
 const A='binary_sensor.motion_a',B='binary_sensor.motion_b',anchor='binary_sensor.room',start=1000,end=start+21600000;
 const selected=(classes=['motion','motion'])=>Object.freeze({anchor,sources:Object.freeze(classes.map((deviceClass,i)=>Object.freeze({
  id:[A,B][i],role:'presence',deviceClass,decision:'relevant'})))});
 const scope=selected(),point=(id,s,lu,lc=lu,attrs={})=>({ei:id,s,lu,...(lc===lu?{}:{lc}),a:{device_class:'motion',...attrs}});
 const repeated={[A]:[point(A,'off',1),point(A,'on',2),point(A,'off',10),point(A,'on',302)]};
 const always=()=>true,observe=(raw=repeated,s=scope)=>history(raw,s,start,end),checks=[];
 const check=(name,fn)=>{fn();checks.push(name);};
 check('exact repeated positive episodes yield a bounded non-executable review, not a learned setting',()=>{
  const observation=observe(),r=review(observation,scope,always);
  assert.deepEqual(r,{status:'at_read_review',next_analysis:'review_existing_zone_rules',executable:false,learned:false,
   source:'ha-recorder-at-read',anchor,observed_activations:2,observed_episodes:2,
   sources:[{entity:A,activations:2}],gaps:true,fullCoverage:false,historicalIdentity:'not-established',persisted:false});
  assert(Object.isFrozen(r)&&Object.isFrozen(r.sources)&&Object.isFrozen(r.sources[0]));
  assert(!Object.hasOwn(r,'candidate_seconds')&&!Object.hasOwn(r,'rule_id')&&!Object.hasOwn(r,'yaml')&&r.learned===false);
  assert.equal(observation.observations.length,2);assert.equal(observation.sources[1].status,'not-recorded');
 });
 check('one or multiple rises in one five-minute cluster, empty and unknown are not a review',()=>{
  for(const raw of [{}, {[A]:[]}, {[A]:[point(A,'on',1)]},
   {[A]:[point(A,'off',1),point(A,'on',2),point(A,'off',10),point(A,'on',301.999999)]},
   {[A]:[point(A,'unknown',1),point(A,'off',2),point(A,'on',3,3,{restored:true})]}]){
   const observation=observe(raw);assert(observation);assert.equal(review(observation,scope,always),null);
  }
 });
 check('simultaneous sensor rises share one episode; source counts preserve actual rows',()=>{
  const simultaneous={[A]:[point(A,'off',1),point(A,'on',2)],[B]:[point(B,'off',1),point(B,'on',2)]};
  assert.equal(review(observe(simultaneous),scope,always),null);
  const two={...simultaneous,[B]:[...simultaneous[B],point(B,'off',10),point(B,'on',302)]};
  const r=review(observe(two),scope,always);assert.equal(r.observed_episodes,2);assert.equal(r.observed_activations,3);
  assert.deepEqual(r.sources,[{entity:A,activations:1},{entity:B,activations:2}]);assert.equal(r.fullCoverage,false);
 });
 check('mixed occupancy or live samples must not become a direct motion review',()=>{
  const mixed=selected(['motion','occupancy']);
  assert.equal(review(observe(repeated,mixed),mixed,always),null);
  const full=(state,t)=>({entity_id:A,state,last_updated:t,last_changed:t,attributes:{device_class:'motion'}});
  const first=capture({[A]:full('off',0.9)},scope,1000),next=capture({[A]:full('on',1.8)},scope,2000);
  assert(first&&next);assert.equal(review(live(first,next,scope),scope,always),null);
 });
 check('genuine local result and exact scope only; forged or foreign cannot consume valid receipt',()=>{
  const observation=observe(),other=selected();
  assert.equal(review(Object.freeze({...observation}),scope,always),null);
  assert.equal(review(observation,other,always),null);
  assert.equal(review(observe(repeated,other),scope,always),null);
  assert.equal(review(observe({...repeated,'binary_sensor.foreign':[]}),scope,always),null);
  assert(review(observation,scope,always));
 });
 check('observed owner withdrawal and exception retire exact receipt; a fresh deliberate read may recover',()=>{
  for(const bad of [()=>false,()=>1,()=>{throw Error('withdrawn');}]){
   const observation=observe();assert.equal(review(observation,scope,bad),null);assert.equal(review(observation,scope,always),null);
  }
  const observation=observe();let polls=0;
  assert.equal(review(observation,scope,()=>++polls===1),null);assert.equal(polls,2);
  assert.equal(review(observation,scope,always),null);
  assert(review(observe(),scope,always));
 });
 check('synchronously observed reentrant retirement during either external current check cannot publish',()=>{
  for(const when of [1,2]){
   const observation=observe();let polls=0;
   assert.equal(review(observation,scope,()=>{if(++polls===when)assert.equal(review(observation,scope,()=>false),null);return true;}),null);
   assert.equal(polls,when);assert.equal(review(observation,scope,always),null);
  }
  assert(review(observe(),scope,always));
 });
 console.log('Selected stock at-read rule review checks passed: '+checks.length+' / '+checks.length);
})().catch(err=>{console.error(err);process.exitCode=1;});

const {test:stockClockTest}=require('node:test');
const stockClockModule=import('data:text/javascript;base64,'+fs.readFileSync(path.resolve(__dirname,'../pilotsuite/pilotsuite/web/legacy-zone-history.js')).toString('base64'));
const stockTemp='sensor.pilotsuite_lab_history_temperature',stockMotion='binary_sensor.pilotsuite_lab_history_motion';
// Exact retained isolated Core 2026.12.3 occurrence 2 compact history values.
const stockTemperatureRows=[
 {s:'0',lu:1798366763.2529087,a:{device_class:'temperature',state_class:'measurement',unit_of_measurement:'°C'}},
 {s:'12.5',lu:1798366763.769978,a:{device_class:'temperature',state_class:'measurement',unit_of_measurement:'°C'}},
 {s:'unknown',lu:1798366764.2836406,a:{device_class:'temperature',state_class:'measurement',unit_of_measurement:'°C'}},
 {s:'14.25',lu:1798366764.793273,a:{device_class:'temperature',state_class:'measurement',unit_of_measurement:'°C'}}];
const stockMotionRows=[
 {s:'off',lu:1798366763.767854,a:{device_class:'motion'}},
 {s:'on',lu:1798366763.7698119,a:{device_class:'motion'}},
 {s:'off',lu:1798366764.792826,a:{device_class:'motion'}}];
const stockNumericScope=Object.freeze({entity:stockTemp,deviceClass:'temperature',unit:'°C'});
const stockLearningScope=Object.freeze({anchor:'binary_sensor.room',sources:Object.freeze([Object.freeze({id:stockMotion,role:'presence',deviceClass:'motion',decision:'relevant'})])});
const stockTimelineAnchor='binary_sensor.room',stockTimelineLight='light.room';
const stockTimelineScope=Object.freeze({anchor:stockTimelineAnchor,anchorClass:'occupancy',lights:Object.freeze([stockTimelineLight]),names:Object.freeze({[stockTimelineAnchor]:'Zone',[stockTimelineLight]:'Licht'})});
const stockEpoch=1798366763,stockStart=(stockEpoch-1)*1000,stockULP=2**-22;
const stockMotionPoint=(s,lu,lc=lu)=>({s,lu,...(lc===lu?{}:{lc}),a:{device_class:'motion'}});
const stockLightPoint=(s,lu,lc=lu)=>({s,lu,...(lc===lu?{}:{lc}),a:{}});
const stockTempPoint=(s,lu,lc=lu)=>({s,lu,...(lc===lu?{}:{lc}),a:{device_class:'temperature',unit_of_measurement:'°C'}});
const stockOccupancyPoint=(s,lu)=>({s,lu,a:{device_class:'occupancy'}});

stockClockTest('stock compact clock actual four numeric Recorder rows recover exact independently observed State microseconds, including two ULP',async()=>{
 const j=await stockClockModule;
 const start=1798366763250,end=start+7200000;
 const actual=j.projectSelectedStockSensorHistory({[stockTemp]:stockTemperatureRows},stockNumericScope,start,end);
 assert(actual);
 assert.deepEqual(actual.rows.map(row=>[row.s,row.lu]),[['0',1798366763.252909],['12.5',1798366763.769978],['unknown',1798366764.283641],['14.25',1798366764.793273]]);
 assert.equal(actual.gaps,1);assert.deepEqual(actual.lastRecorded,{at_us:1798366764793273,value:14.25});
 assert.equal(Math.abs(stockTemperatureRows[0].lu-actual.rows[0].lu),stockULP);
 assert.equal(Math.abs(stockTemperatureRows[2].lu-actual.rows[2].lu),2*stockULP);
});
stockClockTest('stock compact clock actual three motion Recorder rows recover independently observed rise without claimed continuity',async()=>{
 const j=await stockClockModule;
 const start=1798366763767,end=start+21600000;
 const actual=j.projectSelectedStockZoneHistory({[stockMotion]:stockMotionRows},stockLearningScope,start,end);
 assert(actual);assert.deepEqual(actual.observations,[{entity:stockMotion,at_us:1798366763769812}]);
 assert(actual.gaps);assert(!actual.fullCoverage);assert.equal(actual.historicalIdentity,'not-established');
});
stockClockTest('stock compact clock selected timeline preserves exact distinct reconstructed microseconds; synthetic occupancy is not actual light evidence',async()=>{
 const j=await stockClockModule;
 const start=stockStart,end=start+7200000;
 const raw={[stockTimelineAnchor]:[stockOccupancyPoint('off',start/1000),stockOccupancyPoint('on',1798366763.2529087)],
  [stockTimelineLight]:[stockLightPoint('off',start/1000),stockLightPoint('on',1798366763.7698119),stockLightPoint('off',1798366764.2836406)]};
 const out=j.projectSelectedStockZoneTimeline(raw,stockTimelineScope,start,end);assert(out);
 assert.deepEqual(out.timeline.map(row=>[row.label,row.at]),[
  ['Licht · Aus','2026-12-27T10:19:24.283641Z'],['Licht · Ein','2026-12-27T10:19:23.769812Z'],['Zone · Anwesend','2026-12-27T10:19:23.252909Z']]);
 assert.equal(out.gaps,0);assert.deepEqual(out.actions,[]);
});
stockClockTest('stock compact clock refuses true half microseconds, nonqualified epoch bins, malformed/full-live/submicro ISO and unsafe time',async()=>{
 const j=await stockClockModule;
 const at=(s,stamp)=>({entity_id:stockMotion,state:s,last_updated:stamp,last_changed:stamp,attributes:{device_class:'motion'}});
 const tie=stockEpoch+0.0078125;
 assert.equal(((tie-Math.floor(tie))*1e6)%1,0.5);
 const cases=[{value:tie,start:stockStart},{value:2+0.0000004,start:1000},
  {value:2**30-1+2**-23,start:(2**30-2)*1000},{value:2**31+2**-21,start:(2**31-1)*1000},
  {value:Infinity,start:stockStart},{value:NaN,start:stockStart},{value:-1,start:stockStart},
  {value:Number.MAX_SAFE_INTEGER,start:stockStart}];
 for(const c of cases)assert.equal(j.projectSelectedStockZoneHistory({[stockMotion]:[stockMotionPoint('off',c.start/1000),stockMotionPoint('on',c.value)]},stockLearningScope,c.start,c.start+21600000),null);
 for(const stamp of [1798366763.7698119,'2026-12-27T10:19:23.7698119Z'])
  assert.equal(j.projectSelectedStockZoneHistory({[stockMotion]:[at('on',stamp)]},stockLearningScope,stockStart,stockStart+21600000),null);
 assert.equal(j.captureSelectedStockZoneSample({[stockMotion]:at('on',1798366763.7698119)},stockLearningScope,stockStart+5000),null);
});
stockClockTest('stock compact clock distinct raw instants sharing one reconstructed microsecond produce gaps, never invented switches',async()=>{
 const j=await stockClockModule;
 const middle=stockEpoch+.25,first=middle-stockULP,second=middle+stockULP,after=stockEpoch+1;
 assert(first<middle&&middle<second);
 const numeric=j.projectSelectedStockSensorHistory({[stockTemp]:[stockTempPoint('1',first),stockTempPoint('1',second),stockTempPoint('2',after)]},stockNumericScope,stockStart,stockStart+7200000);
 assert(numeric);assert.deepEqual(numeric.rows.map(row=>row.s),['unknown','2']);assert.equal(numeric.gaps,1);
 const motion=j.projectSelectedStockZoneHistory({[stockMotion]:[stockMotionPoint('off',stockStart/1000),stockMotionPoint('on',first),stockMotionPoint('on',second),stockMotionPoint('on',after)]},stockLearningScope,stockStart,stockStart+21600000);
 assert(motion&&motion.gaps);assert.deepEqual(motion.observations,[]);
 const raw={[stockTimelineAnchor]:[stockOccupancyPoint('off',stockStart/1000)],
  [stockTimelineLight]:[stockLightPoint('off',stockStart/1000),stockLightPoint('on',first),stockLightPoint('on',second),stockLightPoint('on',after)]};
 const timeline=j.projectSelectedStockZoneTimeline(raw,stockTimelineScope,stockStart,stockStart+7200000);
 assert(timeline);assert.equal(timeline.gaps,1);assert.deepEqual(timeline.timeline,[]);
 const duplicate=j.projectSelectedStockSensorHistory({[stockTemp]:[stockTempPoint('1',first),stockTempPoint('1',first)]},stockNumericScope,stockStart,stockStart+7200000);
 assert(duplicate);assert.equal(duplicate.rows.length,1);assert.equal(duplicate.gaps,0);
 assert.equal(j.projectSelectedStockSensorHistory({[stockTemp]:[stockTempPoint('1',second),stockTempPoint('1',first)]},stockNumericScope,stockStart,stockStart+7200000),null);
 assert.equal(j.projectSelectedStockZoneHistory({[stockMotion]:[stockMotionPoint('on',second),stockMotionPoint('on',first)]},stockLearningScope,stockStart,stockStart+21600000),null);
 // Different raw LC and LU in the same quantum cannot prove an activation.
 const lc=j.projectSelectedStockZoneHistory({[stockMotion]:[stockMotionPoint('off',stockStart/1000),stockMotionPoint('on',second,first)]},stockLearningScope,stockStart,stockStart+21600000);
 assert(lc&&lc.gaps);assert.deepEqual(lc.observations,[]);
 const forwardLc=j.projectSelectedStockSensorHistory({[stockTemp]:[stockTempPoint('2',first,second)]},stockNumericScope,stockStart,stockStart+7200000);
 assert(forwardLc);assert.equal(forwardLc.gaps,1);
 // Mixed full and raw compact representations at the same quantized instant
 // also cannot prove that the two observed rows are a single State.
 const mixed=j.projectSelectedStockSensorHistory({[stockTemp]:[stockTempPoint('1',first),{entity_id:stockTemp,state:'1',
  last_changed:'2026-12-27T10:19:23.250000Z',last_updated:'2026-12-27T10:19:23.250000Z',attributes:{device_class:'temperature',unit_of_measurement:'°C'}}]},stockNumericScope,stockStart,stockStart+7200000);
 assert(mixed);assert.equal(mixed.gaps,1);assert.equal(mixed.rows[0].s,'unknown');
});
stockClockTest('stock compact clock never admits a non-grid receipt rounded onto an exact window boundary',async()=>{
 const j=await stockClockModule;const from=stockStart/1000,to=(stockStart+7200000)/1000,learningTo=(stockStart+21600000)/1000;
 for(const edge of [from-stockULP,from+stockULP,to-stockULP,to+stockULP]){
  assert.equal(j.projectSelectedStockSensorHistory({[stockTemp]:[stockTempPoint('1',edge)]},stockNumericScope,stockStart,stockStart+7200000),null);
  assert.equal(j.projectSelectedStockZoneTimeline({[stockTimelineAnchor]:[stockOccupancyPoint('on',edge)]},stockTimelineScope,stockStart,stockStart+7200000),null);
 }
 for(const edge of [from-stockULP,from+stockULP,learningTo-stockULP,learningTo+stockULP])
  assert.equal(j.projectSelectedStockZoneHistory({[stockMotion]:[stockMotionPoint('on',edge)]},stockLearningScope,stockStart,stockStart+21600000),null);
 const exactEnd=j.projectSelectedStockZoneTimeline({[stockTimelineAnchor]:[stockOccupancyPoint('off',from),stockOccupancyPoint('on',to)]},stockTimelineScope,stockStart,stockStart+7200000);
 assert(exactEnd&&exactEnd.timeline.length===0);assert.equal(exactEnd.gaps,1); // unknown missing light series
 const exactNumeric=j.projectSelectedStockSensorHistory({[stockTemp]:[stockTempPoint('1',from),stockTempPoint('2',to)]},stockNumericScope,stockStart,stockStart+7200000);
 assert.deepEqual(exactNumeric.rows.map(row=>row.s),['1','2']);
 const inside=j.projectSelectedStockZoneTimeline({[stockTimelineAnchor]:[stockOccupancyPoint('off',from),stockOccupancyPoint('on',to-1e-6)]},stockTimelineScope,stockStart,stockStart+7200000);
 assert(inside);assert.equal(inside.timeline[0].at,'2026-12-27T12:19:21.999999Z');
});
