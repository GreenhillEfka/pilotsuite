'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),{pathToFileURL}=require('node:url');
const web=process.env.PS_ALT_WEB?pathToFileURL(path.resolve(process.env.PS_ALT_WEB)+'/').href:'../pilotsuite/web/';
const k=n=>'registry:'+n.toString(16).padStart(32,'0'),rev='a'.repeat(64),area='area_one',role='temperature';
function fixture(){
 const labels=['habitus_zone','room','other'].map(label_id=>({label_id,name:label_id}));
 const entities=[],states=[],devices=[],programs={};
 const add=(n,eid,cls,u,state='20',tags=['room'],derivation=null)=>{
  const physical=eid.startsWith('sensor.')&&!derivation,device_id=physical?'d'+n:null;
  if(physical)devices.push({id:device_id,area_id:area,labels:tags});
  entities.push({entity_id:eid,id:k(n).slice(9),labels:tags,area_id:area,device_id,hidden_by:null,disabled_by:null,
    ...(derivation?{value_origin:derivation}:{})});
  states.push({entity_id:eid,state,last_updated:'2027-01-02T12:00:00Z',attributes:{device_class:cls,friendly_name:eid,...(u?{unit_of_measurement:u}:{})}});
 };
 add(1,'binary_sensor.anchor','occupancy',null,'on',['habitus_zone','room']);
 add(2,'sensor.old',role,'°C','20');add(3,'sensor.next',role,'°C','21');
 add(4,'sensor.other',role,'°C','22');add(5,'script.opaque',null,null,'off');
 const step=(kind,label,entity,references)=>({kind,label,entity,references});
 const program=(n,name,steps,state='on',partial=false)=>{
  add(n,name,null,null,state);
  programs[name]={revision:rev,managed:false,partial,steps,edges:steps.slice(1).map((_,i)=>[i,i+1])};
 };
 program(6,'automation.literal',[step('trigger','numeric_state','sensor.old',['sensor.old']),
   step('condition','numeric_state','sensor.next',['sensor.next']),step('action','script.opaque','script.opaque',['script.opaque'])]);
 program(7,'automation.multi',[step('trigger','state',null,['sensor.old','sensor.next']),step('action','script.opaque','script.opaque',['script.opaque'])],'off');
 program(8,'automation.opaque',[step('trigger','template',null,[]),step('action','script.opaque','script.opaque',['script.opaque'])]);
 const point=(n,eid)=>({entity_id:eid,member_id:k(n),revision:rev,unit:'°C',kind:'sensor',source_ids:[]});
 const alt={zone_id:'ha-zone-'+k(1).slice(9),label_id:'room',area_id:area,role,
  configured_reference:point(2,'sensor.old'),candidates:[point(3,'sensor.next'),point(4,'sensor.other')],
  effect:'draft-only',consumer_status:'unknown',write_supported:false};
 return {labels,entities,areas:[{area_id:area,temperature_entity_id:'sensor.old'}],devices,states,programs,zone_climate_alternatives:[alt]};
}
async function load(raw=fixture()){
 const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
 const {zoneFacts,climateReferenceChangeReview}=await import(web+'ha-zone-controls.mjs');
 const {zones:[zone]}=prepareHaZones(raw,'snapshot'),view=zoneFacts(zone),model=zone.climateAlternatives.get(role);
 return {zone,view,model,review:c=>climateReferenceChangeReview(zone,view,role,c)};
}
test('Exact direct old/new step references, literal multiple source open, script and template not a consumer proof',async()=>{
 const v=await load(),c=v.model.candidates[0],r=v.review(c);
 assert.equal(r.consumer_status,'partial');assert.equal(r.write_supported,false);
 assert.equal(r.checked,3);assert.equal(r.scripts,1);assert.equal(r.opaque,3);
 assert.deepEqual(r.found.map(x=>x.rule.id),['automation.literal','automation.multi']);
 assert.deepEqual(r.found[0].matches.map(m=>[m.side,m.entity_id,m.step,m.direct]),[
  ['Bisher','sensor.old',1,true],['Alternative','sensor.next',2,true]]);
 assert.deepEqual(r.found[1].matches.map(m=>[m.side,m.entity_id,m.direct]),[
  ['Bisher','sensor.old',false],['Alternative','sensor.next',false]]);
 assert.equal(r.found[1].rule.state,'off');
 const other=v.review(v.model.candidates[1]);
 assert.ok(other.found.every(rule=>rule.matches.every(m=>m.entity_id==='sensor.old')));
 assert.equal(v.zone.input.scopeAliasInput.areaMeasurements.declaration.temperature_entity_id,'sensor.old');
});
test('Reject detached/substituted selection or changed role/scope; stale rule cannot acquire a direct hit',async()=>{
 const a=await load(),c=a.model.candidates[0];assert.equal(a.review({...c}),null);assert.equal(a.review(null),null);
 const decl=a.zone.input.scopeAliasInput.areaMeasurements.declaration;
 decl.temperature_entity_id='sensor.other';assert.equal(a.review(c),null);decl.temperature_entity_id='sensor.old';
 const rule=a.view.rules.find(r=>r.id==='automation.literal');
 rule.program.graph.scope={...rule.program.graph.scope,snapshot_id:'foreign'};
 const r=a.review(c);assert.equal(r.checked,2);assert.ok(r.found.every(x=>x.rule.id!==rule.id));
 assert.equal(r.write_supported,false);
});
test('Malformed step identity is never a direct witness; no graph means unknown, not no consumers',async()=>{
 const a=await load(),c=a.model.candidates[0],rule=a.view.rules.find(r=>r.id==='automation.literal');
 rule.program.moduleSteps[0].ids=['registry:99999999999999999999999999999999'];
 const review=a.review(c),found=review.found.find(x=>x.rule===rule);
 assert.equal(found.matches.length,2);assert.ok(found.matches.every(m=>m.step===null&&!m.direct));
 const raw=fixture();raw.programs={};
 const b=await load(raw),r=b.review(b.model.candidates[0]);
 assert.equal(r.checked,0);assert.equal(r.found.length,0);assert.equal(r.consumer_status,'unknown');
 assert.equal(r.write_supported,false);assert.equal(r.total,3);
});
