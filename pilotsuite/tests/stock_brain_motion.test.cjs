const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const web=path.join(__dirname,'../pilotsuite/web');
const uri=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const inventory=uri(fs.readFileSync(path.join(web,'stock-habitus-inventory.js'),'utf8'));
const lib=import(uri(fs.readFileSync(path.join(web,'stock-brain-motion.js'),'utf8').replace('./stock-habitus-inventory.js',inventory)));
const now=Date.parse('2026-12-22T14:00:00Z'),start=now-7200000;
const point=(seconds,s)=>({lu:start/1000+seconds,s});
const pair={a:'binary_sensor.a',b:'binary_sensor.b'};
const known=()=>({[pair.a]:[point(1,'off'),point(20,'on'),point(40,'off'),point(65,'on')],
 [pair.b]:[point(2,'off'),point(30,'on'),point(45,'off'),point(55,'on')]});
test('counts distinct observed directions only; gaps and ties do not bridge',async()=>{
 const {summarizeStockMotion:report}=await lib;
 assert.deepEqual(report(known(),pair,start,now),{aToB:1,bToA:1,gaps:false,fullCoverage:false});
 const gap=known();gap[pair.b].push(point(25,'unavailable'));
 assert.deepEqual(report(gap,pair,start,now),{aToB:0,bToA:1,gaps:true,fullCoverage:false});
 const ties=known();ties[pair.b][1]=point(20,'on');
 assert.equal(report(ties,pair,start,now).aToB,0);
 assert.equal(report({[pair.a]:known()[pair.a]},pair,start,now),null);
 assert.equal(report({[pair.a]:[point(1,'on')],[pair.b]:[point(2,'on')]},pair,start,now).aToB,0);
 const boundary={ [pair.a]:[point(1,'off'),point(20,'on')], [pair.b]:[point(2,'off'),point(65,'on')] };
 assert.equal(report(boundary,pair,start,now).aToB,1);
 boundary[pair.b][1]=point(66,'on');
 assert.equal(report(boundary,pair,start,now).aToB,0);

});
test('reads precisely two hours and two exact current stock entities; revoked false after read',async()=>{
 const {readStockMotionComparison:read}=await lib;
 const anchors=['binary_sensor.anchor_a','binary_sensor.anchor_b'];
 const classes=['occupancy','presence','motion','motion'];
 const entries=[{entity_id:anchors[0],area_id:'area_a',labels:['habitus_zone','a']},
   {entity_id:anchors[1],area_id:'area_b',labels:['habitus_zone','b']},
   {entity_id:pair.a,labels:['a']},{entity_id:pair.b,labels:['b']}];
 const states=entries.map((row,i)=>({entity_id:row.entity_id,state:'off',attributes:{device_class:classes[i]}}));
 const registries={'config/entity_registry/list':entries,'config/area_registry/list':[
   {area_id:'area_a',labels:['a']},{area_id:'area_b',labels:['b']}],
   'config/label_registry/list':['habitus_zone','a','b'].map(label_id=>({label_id}))};
 let revoke=false;const history=[];
 const facade={states,async callWS(request){
   if(Object.hasOwn(registries,request.type))return registries[request.type];
   assert.equal(request.type,'history/history_during_period');history.push(request);
   if(revoke)entries[3].labels=['a','b'];
   return known();
 }};
 const run=()=>read(facade,()=>true,...anchors,now);
 assert.equal((await run()).bToA,1);
 assert.deepEqual(history[0].entity_ids,[pair.a,pair.b]);
 assert.equal(Date.parse(history[0].end_time)-Date.parse(history[0].start_time),7200000);
 revoke=true;assert.equal(await run(),null);
 assert.equal(await run(),null);
 assert.equal(history.length,2,'shared sensor does not cause a Recorder read');
 entries[3].labels=['b'];states[3].attributes.device_class='occupancy';
 assert.equal(await run(),null);assert.equal(history.length,2);
});
