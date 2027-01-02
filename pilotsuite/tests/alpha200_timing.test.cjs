'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const web='../pilotsuite/web/';
const z='ha-zone-'+'1'.repeat(32),member=n=>'registry:'+String(n).repeat(32);
const keys=['binary_sensor.anchor','binary_sensor.motion','input_boolean.presence','light.target','input_number.p','input_number.n','automation.p','automation.n'];
const first={role:'presence',zone_id:z,rule_id:keys[6],rule_member_id:member(7),revision:'a'.repeat(64),source:member(2),target:member(3),
  parameter:{entity_id:keys[4],member_id:member(5),unit:'min',minutes:2,min:0,max:6,step:1,variants:[0,1,2,3,4]}};
const second={role:'afterrun',zone_id:z,rule_id:keys[7],rule_member_id:member(8),revision:'b'.repeat(64),source:member(3),target:member(4),
  parameter:{entity_id:keys[5],member_id:member(6),unit:'min',minutes:1,min:1,max:5,step:2,variants:[1,3]}};
const chain={zone_id:z,members:[member(2),member(3),member(4)],stages:[first,second]};
const one={zone_id:z,members:chain.members.slice(0,2),stages:[first]};
const data={status:'insights',mode:'timing',start_us:0,end_us:900e6,common_us:890e6,streams:3,complete:false,coverage:'gaps',first_common_us:0,
  windows:[[10e6,70e6],[100e6,280e6],[300e6,500e6]],excluded:{left_edge:1,right_edge:1,broken:1,early_end:1,unset_target:0},model:chain};
async function fixture(){
  const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
  const ids=keys.map((entity_id,i)=>({entity_id,id:String(i+1).repeat(32),labels:i?['r']:['habitus_zone','r'],hidden_by:null,disabled_by:null}));
  const states=keys.map((entity_id,i)=>({entity_id,state:i===4?'2':i===5?'1':'on',last_updated:'2027-01-02T10:00:00Z',attributes:[{device_class:'occupancy'},{device_class:'motion'},{},{}, {unit_of_measurement:'min',min:0,max:6,step:1},{unit_of_measurement:'min',min:1,max:5,step:2},{},{}][i]}));
  const programs=Object.fromEntries([first,second].map(s=>[s.rule_id,{managed:false,revision:s.revision,partial:false,steps:[{kind:'trigger',label:'state',entity:keys[s.role==='presence'?1:2],references:[keys[s.role==='presence'?1:2],s.parameter.entity_id],declared:{role:'duration',helper:s.parameter.entity_id},from:'on',to:'off'}, {kind:'action',label:s.role==='presence'?'input_boolean.turn_off':'light.turn_off',entity:keys[s.role==='presence'?2:3],references:[keys[s.role==='presence'?2:3]]}],edges:[[0,1]]}]));
  const view=prepareHaZones({labels:[{label_id:'r',name:'Room'},{label_id:'habitus_zone',name:'Habitus'}],entities:ids,areas:[],devices:[],states,programs},'fixture');
  Object.assign(view,{timing_models:[one,chain],layout_ref:'scope'});return view;
}
test('Ein Freifenster wird nur einmal auf Präsenz- und Zusatzhaltezeit verteilt; 0 und Grenzfälle bleiben getrennt',async()=>{
  const {timingStats}=await import(web+'ha-insights.mjs');
  const a=timingStats([60e6,180e6,200e6],2,1);
  assert.deepEqual([a.presenceHold,a.additionalHold,a.total,a.presenceCovered,a.presenceBoundary,a.covered,a.boundary],[300e6,120e6,420e6,1,0,1,1]);
  const b=timingStats([60e6,120e6],0,1);assert.deepEqual([b.presenceHold,b.additionalHold,b.total,b.presenceBoundary,b.covered,b.boundary],[0,120e6,120e6,0,0,1]);
  for(const p of [0,1,2,3,4])for(const n of [0,1,3]){
    const s=timingStats([1,60e6,120e6,900e6],p,n);assert.equal(s.total,[1,60e6,120e6,900e6].reduce((sum,d)=>sum+Math.min(d,(p+n)*60e6),0));
  }
});
test('Auswahl, Antwort und aktuelle Helfergrenzen gehören zur selben Kette',async()=>{
  const {timingCandidates,validTimingResult}=await import(web+'ha-insights.mjs');
  const v=await fixture(),zone=v.zones[0];assert.deepEqual(timingCandidates(v,zone),[one,chain]);
  assert(validTimingResult(data,chain));
  for(const bad of [{windows:[[10e6,80e6],[79e6,90e6]]},{common_us:1},{model:one},{complete:true},{first_common_us:null},{streams:2}])assert(!validTimingResult({...data,...bad},chain));
  v.timing_models=[{...chain,stages:[first,{...second,parameter:{...second.parameter,variants:[1,2,3]}}]}];assert.deepEqual(timingCandidates(v,zone),[]);
  v.timing_models=[one,chain];const p=zone.input.scopeAliasInput.preparation.registry_member_links.find(l=>l.member_id===member(5));p.stock_member.numeric=3;
  assert.deepEqual(timingCandidates(v,zone),[]);
});
test('Modulweg fokussiert vorhandenen Vergleich ohne Aufruf; bewusster Klick, genau 1 Anfrage, keine Aktion, Rückfokus',async(t)=>{
  const {bindInsights}=await import(web+'ha-insights.mjs');const v=await fixture(),zone=v.zones[0];
  const doc={getElementById:id=>id==='ps-insights'?panel:null,createElement:tag=>({tag,ownerDocument:doc,children:[],textContent:'',isConnected:true,
    replaceChildren(){this.children=[];},append(el){this.children.push(el);},setAttribute(key,v){this[key]=v;},removeAttribute(key){delete this[key];}})};
  const panel=doc.createElement('details'),all=n=>[n,...n.children.flatMap(all)],rows=()=>all(panel),requests=[];
  t.mock.method(globalThis,'fetch',async(url,opts)=>{requests.push([url,JSON.parse(opts.body)]);return {ok:true,json:async()=>data};});
  const ui=bindInsights(doc,v,zone,()=>true,assert.fail,assert.fail,()=>{});let focus;
  const origin=doc.createElement('button');assert(ui.openTiming(first.rule_id,first.parameter.member_id,origin,node=>{focus=node;return true;}));
  assert(panel.open);assert.equal(focus.textContent,'Meldepausen vergleichen');assert.equal(requests.length,0);
  await focus.onclick();assert.deepEqual(requests,[['./insights',{ref:'scope',mode:'timing',members:chain.members}]]);
  const caption=()=>rows().map(n=>n.textContent).join(' ');
  assert.match(caption(),/Gemeinsamer Meldestand 890 von 900 s/);assert.match(caption(),/früheres Aus\/Sonderende 1/);
  assert.match(caption(),/insgesamt ohne Doppelzählung 420 s → 420 s/);
  const selects=rows().filter(n=>n.tag==='select');selects[1].value='0';selects[1].onchange();selects[2].value='3';selects[2].onchange();
  assert.match(caption(),/Präsenz-Haltezeit im Modell 300 s → 0 s/);assert.match(caption(),/zusätzlicher Lichtnachlauf 120 s → 420 s/);
  assert.equal(requests.length,1);
  rows().find(n=>n.textContent==='Zurück zum Zeithelfer').onclick();assert.equal(focus,origin);assert(!panel.open);assert.equal(requests.length,1);
});
