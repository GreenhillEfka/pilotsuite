'use strict';
const test=require('node:test'),assert=require('node:assert/strict');const web='../pilotsuite/web/';
const names=['binary_sensor.anchor','light.warm','light.rgbw','light.group','light.unknown','scene.work','scene.excess','automation.light'];
const id=i=>'registry:'+String(i+1).repeat(32);
const white={modes:['color_temp'],kelvin:[3000,3800],effect_active:false};const rgbw={modes:['rgbw'],current:{mode:'rgbw',value:[1,2,3,4]},effect_active:false};
async function fixture(){
 const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
 const entities=names.map((entity_id,i)=>({entity_id,id:String(i+1).repeat(32),labels:i?['r']:['habitus_zone','r'],hidden_by:null,disabled_by:null,platform:i===3?'group':entity_id.split('.')[0],brain_labels:i===5?[{label_id:'pilotsuite_absicht_arbeit',name:'PilotSuite Absicht Arbeit'}]:i===6?[{label_id:'pilotsuite_atmosphare_regen',name:'PilotSuite Atmosphäre Regen'}]:[]}));
 const states=names.map((entity_id,i)=>({entity_id,state:i===1?'off':'on',last_updated:'2027-01-02T10:00:00Z',attributes:[{device_class:'occupancy'},{color_info:white},{color_info:rgbw,brightness:100},{color_info:white},{},{},{},{}][i]}));
 const programs={[names[5]]:{members:[names[1],names[2]],partial:false},[names[6]]:{members:[names[1],names[3]],partial:false},[names[7]]:{managed:false,revision:'a'.repeat(64),partial:false,steps:[{kind:'trigger',label:'state',entity:names[0],references:[names[0]],from:'off',to:'on'}, {kind:'action',label:'light.turn_on',entity:names[1],references:[names[1]]}],edges:[[0,1]]}};
 const view=prepareHaZones({labels:[{label_id:'r',name:'Room'},{label_id:'habitus_zone',name:'Habitus'}],entities,areas:[],devices:[],states,programs},'fixture');
 const z=view.zones[0];return {view,z,rows:z.input.deviceContent.entity_metadata};
}
const sel=(...roles)=>new Map(roles.map(([i,mode,value])=>[id(i),{mode,value:value??''}]));
const cfg=(selected=sel([1,'color_temp'],[2,'rgbw','5,6,7,8']),preference='neutral')=>({selected,preference,enabled:true,paused:false,sceneId:''});
test('Nur individuell bestätigte native Fähigkeiten, Kein Helligkeitswert und kein Player erforderlich',async()=>{
 const {view,z,rows}=await fixture(),{lightMoodPlan}=await import(web+'ha-profile.mjs');
 const p=lightMoodPlan(view,z,cfg());assert.equal(z.lightColors.size,2);assert.deepEqual(p.targets.map(t=>[t.row.entity_id,t.state,t.color]),[[names[1],'off',3500],[names[2],'on',[5,6,7,8]]]);
 assert(!p.blocked);assert.equal(p.affected.length,1);assert.equal(p.outside.length,1);assert.equal(p.chosen,null);
 assert.equal(lightMoodPlan(view,z,cfg(sel([1,'color_temp']),'focus')).targets[0].color,3800);
 assert.equal(lightMoodPlan(view,z,cfg(sel([1,'color_temp']),'relax')).targets[0].color,3000);
 for(const draft of [sel([3,'color_temp']),sel([4,'rgb']),sel([1,'rgbw','2,3,4,5']),sel([7,'rgb'])])assert(lightMoodPlan(view,z,cfg(draft)).blocked);
});
test('Passende markierte Szene vor Farbentwurf; fremde Ausgabe und unbestätigtes Wetter nie hinein',async()=>{
 const {view,z}=await fixture(),{lightMoodPlan}=await import(web+'ha-profile.mjs');
 const focus=lightMoodPlan(view,z,cfg(undefined,'focus'));assert.equal(focus.chosen,null);assert.equal(focus.marked[0].row.entity_id,names[5]);
 assert.equal(lightMoodPlan(view,z,{...cfg(),sceneId:id(5)}).chosen.row.entity_id,names[5]);
 z.brainMembers.get(focus.marked[0].row).brainLabels.entity[0].name='Umbenannt';
 assert.equal(lightMoodPlan(view,z,cfg(undefined,'focus')).marked.length,1);
 assert(!lightMoodPlan(view,z,cfg(sel([1,'color_temp']),'focus')).chosen);
 assert(lightMoodPlan(view,z,{...cfg(),sceneId:id(6)}).blocked);
 assert(!lightMoodPlan(view,z,cfg(undefined,'rain')).chosen);
 view.houseWeather={condition:'rainy',observed_at:new Date().toISOString()};const rain=lightMoodPlan(view,z,cfg(undefined,'rain'));assert(!rain.chosen);assert.equal(rain.outside.length,1);
});
test('Falscher Farbraum, falsche Weißkanäle, Null als Schwarz, Effekt und manueller Vorrang',async()=>{
 const {view,z,rows}=await fixture(),{lightMoodPlan}=await import(web+'ha-profile.mjs'),{lightColorReport,acceptReadings}=await import(web+'ha-zone-data.mjs');
 for(const value of ['1,2,3','1,2,3,256','-1,2,3,4','1,2,3,4.5','0,0,0,0'])assert.equal(lightMoodPlan(view,z,cfg(sel([2,'rgbw',value]))).targets[0].color,null);
 assert(lightMoodPlan(view,z,{...cfg(),paused:true}).blocked);
 assert.equal(lightColorReport({...white,kelvin:[4000,3000]},'off'),null);
 const row=rows.find(r=>r.entity_id===names[2]),reading={entity_id:row.entity_id,member_id:row.member_id,device_id:null,state:'on',last_updated:'2027-01-02T10:00:01Z',attributes:{color_info:{modes:['rgbw'],effect_active:true},brightness:100}};
 assert.equal(acceptReadings([z],[reading]).size,1);assert(lightMoodPlan(view,z,cfg()).protectedEffect);
 acceptReadings([z],[{...reading,last_updated:'2027-01-02T10:00:02Z',attributes:{color_info:{modes:['rgb'],effect_active:false},brightness:100}}]);assert(!z.lightColors.has(row));assert(lightMoodPlan(view,z,cfg()).blocked);
 // New event cannot reintroduce eligibility after mismatched capability.
 acceptReadings([z],[{...reading,last_updated:'2027-01-02T10:00:03Z',attributes:{color_info:rgbw,brightness:100}}]);assert(!z.lightColors.has(row));
});

test('Szenenbezogene Regeln können einen Leser oder Schreiber betreffen; ein Marker schaltet nichts',async()=>{
 const {view,z,rows}=await fixture(),{lightMoodPlan}=await import(web+'ha-profile.mjs');
 const rule=z.programs.find(p=>p.row.domain==='automation');
 const scene=z.programs.find(p=>p.row.entity_id===names[5]);
 rule.references=[scene.row];
 const p=lightMoodPlan(view,z,cfg(undefined,'focus'));
 assert.equal(p.chosen,null);assert.equal(p.marked[0],scene);assert(p.affected.includes(rule));
 const subset=lightMoodPlan(view,z,cfg(sel([1,'color_temp']),'focus'));
 assert.equal(subset.marked.length,0);
});

test('Wettervorschlag endet an derselben exklusiven 3h-Grenze wie Hauskontext',async()=>{
 const {view,z}=await fixture(),{lightMoodPlan}=await import(web+'ha-profile.mjs');
 const stamp=Date.parse('2027-01-02T07:00:00Z'),now=Date.now;
 view.houseWeather={condition:'rainy',observed_at:new Date(stamp).toISOString()};
 try{
  for(const [delta,expected] of [[10800e3-1,true],[10800e3,false],[10800e3+1,false],[-1,false]]){
   Date.now=()=>stamp+delta;
   assert.equal(lightMoodPlan(view,z,cfg(undefined,'rain')).rain,expected);
  }
 }finally{Date.now=now;}
});
