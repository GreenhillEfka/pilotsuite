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
const draft={phases:[{phase:'nacht',after:{member_id:member(1),revision:'a'},before:{member_id:member(2),revision:'b'}},
  {phase:'tag',after:{member_id:member(3),revision:'c'},before:{member_id:member(4),revision:'d'}}],
  zone:{mode:'inherit'},module:{mode:'inherit',base:'house'}};
const phaseReply={...data,phase_comparison:{draft,timezone:'Europe/Berlin',basis:'current_phase_draft',historical_phase_evidence:'not_read',write_supported:false,
  effective:[{phase:'nacht',basis:'native-clock',after:'22:00:00',before:'06:00:00'},
    {phase:'tag',basis:'native-clock',after:'09:00:00',before:'18:00:00'}],
  assignments:[{phase:'nacht',status:'assigned'},{phase:'tag',status:'assigned'},{phase:null,status:'gap'}]}};
test('Phasenmodell bleibt hypothetisch, hält dieselben Teilfenster fest und zählt weder Lichtnachlauf noch Lücken doppelt',async()=>{
  const {phaseTimingStats,validTimingPhase}=await import(web+'ha-insights.mjs');
  assert(validTimingPhase(phaseReply,draft));assert(!validTimingPhase(phaseReply,null));assert(validTimingPhase(data,null));
  const result=phaseTimingStats([60e6,180e6,200e6],phaseReply.phase_comparison.assignments,2,1,{nacht:0,tag:3});
  assert.deepEqual(result.counts,{assigned:2,gap:1,overlap:0,dst:0});
  assert.deepEqual(result.rows,{nacht:1,tag:1});
  assert.deepEqual([result.fixed.presenceHold,result.fixed.additionalHold,result.fixed.total],[180e6,60e6,240e6]);
  assert.deepEqual([result.profile.presenceHold,result.profile.additionalHold,result.profile.total],[180e6,60e6,240e6]);
  assert.equal(result.fixed.covered,1);assert.equal(result.fixed.boundary,1);
  assert.equal(result.profile.covered,1);assert.equal(result.profile.boundary,1);
  assert.equal(result.profile.presenceBoundary,1);
  const a=phaseReply.phase_comparison;
  for(const bad of [{draft:{...draft,module:{mode:'shift',base:'house',minutes:1}}},{basis:'actual_recorded_phase'},
    {historical_phase_evidence:'confirmed'},{write_supported:true},{assignments:a.assignments.slice(1)},
    {assignments:[{phase:'morgen',status:'assigned'},...a.assignments.slice(1)]},
    {assignments:[{phase:'nacht',status:'gap'},...a.assignments.slice(1)]},
    {effective:[{...a.effective[0],phase:'morgen'}]}])assert(!validTimingPhase({...phaseReply,phase_comparison:{...a,...bad}},draft));
  assert.equal(phaseTimingStats([60e6], [{phase:null,status:'overlap'}],2,1,{}).fixed.total,0);
  assert.equal(phaseTimingStats([60e6], [{phase:null,status:'dst'}],2,1,{}).counts.dst,1);
});
test('Modulweg: Phasen nur per ausdrücklicher Auswahl, gleiche Recorder-Anfrage, geringe Fallzahl, Rückfokus und abgelaufener Entwurf',async(t)=>{
  const {bindInsights,timingPhaseDraft}=await import(web+'ha-insights.mjs');
  const v=await fixture(),zone=v.zones[0];
  zone.timeDraft={revision:0,house:new Map(draft.phases.map(p=>[p.phase,p])),sources:new Map([[member(1),{}]]),houseBounds:new Map(),zones:new Map()};
  assert.deepEqual(timingPhaseDraft(zone),draft);
  const doc={getElementById:id=>id==='ps-insights'?panel:null,createElement:tag=>({tag,ownerDocument:doc,children:[],textContent:'',isConnected:true,
    replaceChildren(){this.children=[];},append(el){this.children.push(el);},setAttribute(key,v){this[key]=v;},removeAttribute(key){delete this[key];}})};
  const panel=doc.createElement('details'),all=n=>[n,...n.children.flatMap(all)],rows=()=>all(panel),requests=[];
  let hold=false,resolve;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    const body=JSON.parse(opts.body);requests.push(body);
    if(hold)await new Promise(r=>resolve=r);
    return {ok:true,json:async()=>body.phase_draft?phaseReply:data};
  });
  const ui=bindInsights(doc,v,zone,()=>true,assert.fail,assert.fail,()=>{});let focus;
  const origin=doc.createElement('button');
  assert(ui.openTiming(first.rule_id,first.parameter.member_id,origin,node=>{focus=node;return true;},one.members));
  assert.equal(rows().filter(n=>n.tag==='select').at(-1).value,'0');
  assert(!ui.openTiming(first.rule_id,first.parameter.member_id,origin,node=>{focus=node;return true;},[member(9)]));
  rows().find(n=>n.textContent==='Zurück zum Zeithelfer').onclick();
  assert(ui.openTiming(first.rule_id,first.parameter.member_id,origin,node=>{focus=node;return true;},chain.members));
  assert.equal(rows().filter(n=>n.tag==='select').at(-1).value,'1');
  const phase=rows().find(n=>n.tag==='input'&&n.type==='checkbox');
  assert(phase);assert.equal(phase.disabled,false);
  phase.checked=true;phase.onchange();
  assert.equal(requests.length,0);
  await focus.onclick();
  assert.deepEqual(requests,[{ref:'scope',mode:'timing',members:chain.members,phase_draft:draft}]);
  const caption=()=>rows().map(n=>n.textContent).join(' ');
  assert.match(caption(),/damalige Tagesphase ist nicht aufgezeichnet oder verifiziert/);
  assert.match(caption(),/Neustart oder Neuladen einer HA-Regel kann die laufende native Frist unterbrechen/);
  assert.match(caption(),/2 Freifenster mit eindeutiger Entwurfsphase von 3/);
  assert.match(caption(),/Geringe Fallzahl: nur Beispiel, kein Optimierungswert/);
  assert.match(caption(),/insgesamt ohne Doppelzählung 240 s → 240 s/);
  assert.match(caption(),/Adaptive Regeln, Stufen und Sonderabschlüsse werden hier nicht nachgebildet/);
  const back=rows().find(n=>n.textContent==='Zurück zum Zeithelfer');assert.equal(back.hidden,false);
  back.onclick();assert.equal(focus,origin);assert(!panel.open);
  assert(ui.openTiming(first.rule_id,first.parameter.member_id,origin,node=>{focus=node;return true;}));
  hold=true;const pending=focus.onclick();
  await new Promise(r=>setImmediate(r));assert.equal(requests.length,2);
  zone.timeDraft.revision++;resolve();await pending;
  assert.match(caption(),/Auswahl oder Istwert geändert/);assert.doesNotMatch(caption(),/2 Freifenster mit eindeutiger Entwurfsphase/);
});

test('Adaptive Beispielstatistik vergleicht dieselben Fenster, keine Vorhistorie bleibt offen',async()=>{
 const {adaptiveExampleStats,validAdaptiveExample}=await import(web+'ha-insights.mjs');
 const R={...data,adaptive_example:{basis:'observed_motion_rises_only',lookback_seconds:300,rises:[null,2,4],actual_rule_evidence:false,write_supported:false}};
 assert(validAdaptiveExample(R,true));assert(!validAdaptiveExample(R,false));assert(validAdaptiveExample(data,false));
 for(const a of [{rises:[0]},{rises:[null,2,-1]},{actual_rule_evidence:true},{write_supported:true},{basis:'native-adaptive'}])assert(!validAdaptiveExample({...R,adaptive_example:{...R.adaptive_example,...a}},true));
 const gaps=[60e6,180e6,200e6],a=phaseReply.phase_comparison.assignments;
 const result=adaptiveExampleStats(gaps,[null,2,4],2,1,1,2,5,a,{nacht:0,tag:3});
 assert.equal(result.used,1);assert.equal(result.missingRises,1);assert.equal(result.missingPhase,1);
 assert.deepEqual([result.fixed.presenceHold,result.profile.presenceHold,result.example.presenceHold],[120e6,180e6,180e6]);
 assert.deepEqual([result.fixed.additionalHold,result.profile.additionalHold,result.example.additionalHold],[60e6,0,0]);
 assert.equal(result.profile.presenceBoundary,1);assert.equal(result.example.presenceCovered,1);
 assert.equal(result.low,5);assert.equal(result.high,5);
 const noPhase=adaptiveExampleStats(gaps,[null,2,4],2,1,1,2,5);assert.equal(noPhase.used,2);assert.equal(noPhase.example.total,380e6);
 assert.equal(adaptiveExampleStats(gaps,[null,2,4],2,1,1,2,2,a,{nacht:0,tag:3}),null);
});
test('Frei gewählte adaptive Rechnung nur nach Lesewunsch, genau eine bestehende Timing-Abfrage',async(t)=>{
 const {bindInsights}=await import(web+'ha-insights.mjs');const v=await fixture(),zone=v.zones[0];
 zone.timeDraft={revision:0,house:new Map(draft.phases.map(p=>[p.phase,p])),sources:new Map([[member(1),{}]]),houseBounds:new Map(),zones:new Map()};
 const reply={...phaseReply,adaptive_example:{basis:'observed_motion_rises_only',lookback_seconds:300,rises:[null,6,2],actual_rule_evidence:false,write_supported:false}};
 const doc={getElementById:id=>id==='ps-insights'?panel:null,createElement:tag=>({tag,ownerDocument:doc,children:[],textContent:'',isConnected:true,
   replaceChildren(){this.children=[];},append(el){this.children.push(el);},setAttribute(key,v){this[key]=v;},removeAttribute(key){delete this[key];}})};
 const panel=doc.createElement('details'),all=n=>[n,...n.children.flatMap(all)],rows=()=>all(panel),requests=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{requests.push(JSON.parse(opts.body));return {ok:true,json:async()=>reply};});
 const ui=bindInsights(doc,v,zone,()=>true,assert.fail,assert.fail,()=>{});let focus;
 assert(ui.openTiming(first.rule_id,first.parameter.member_id,doc.createElement('button'),n=>{focus=n;return true;},chain.members));
 for(const item of rows().filter(n=>n.tag==='input'&&n.type==='checkbox')){item.checked=true;item.onchange();}
 assert.equal(requests.length,0);await focus.onclick();assert.deepEqual(requests,[{ref:'scope',mode:'timing',members:chain.members,phase_draft:draft,adaptive_example:true}]);
 const caption=()=>rows().map(n=>n.textContent).join(' ');
 assert.match(caption(),/Frei gewählte Vergleichsformel, nicht das bestehende HA-Makro/);
 assert.match(caption(),/Fest → Entwurfsphase → adaptives Beispiel · 1 gemeinsame Freifenster von 3/);
 assert.match(caption(),/Keine historische oder aktuelle adaptive Makrolaufzeit belegt/);
 assert.match(caption(),/ohne hinreichenden vorherigen Meldestand 1 · ohne eindeutige Phase 1/);
 assert.equal(requests.length,1);
});
test('Adaptive Beispielstatistik stimmt für 1440 getrennte Parameterkombinationen mit unabhängiger Ganzsekunden-Simulation überein',async()=>{
 const {adaptiveExampleStats}=await import(web+'ha-insights.mjs');
 const gaps=[59,60,61,119,120,121,179,180,181,300];const rises=[0,1,null,2,3,4,0,6,9,10];
 const phases=['nacht','tag','tag','nacht',null,'nacht','tag','nacht','tag','nacht'].map(p=>p?{phase:p,status:'assigned'}:{phase:null,status:'overlap'});
 const stat=(selected,param,afterrun)=>{
   let result={presenceHold:0,additionalHold:0,presenceCovered:0,presenceBoundary:0,covered:0,boundary:0,total:0};
   for(const i of selected){const p=param(i)*60,n=afterrun*60;
     for(let sec=0;sec<gaps[i];sec++){
       if(sec<p)result.presenceHold+=1e6;
       else if(sec<p+n)result.additionalHold+=1e6;
       if(sec<p+n)result.total+=1e6;
     }
     if(gaps[i]<p)result.presenceCovered++;if(gaps[i]===p)result.presenceBoundary++;
     if(gaps[i]<p+n)result.covered++;if(gaps[i]===p+n)result.boundary++;
   }
   return result;
 };
 let tested=0;
 for(const base of [0,1,2,3])for(const offset of [0,1,2])for(const after of [0,1,2])for(const group of [1,2,3,4])for(const bonus of [0,1,2,3,4])for(const usePhase of [false,true]){
   const cap=base+offset,profile={nacht:Math.max(0,base-1),tag:cap};
   const selected=gaps.map((_,i)=>i).filter(i=>rises[i]!==null&&(!usePhase||phases[i].status==='assigned'));
   const phase=i=>usePhase?profile[phases[i].phase]:base;
   const adaptive=i=>{let v=phase(i);for(let n=group;n<=rises[i];n+=group)v=Math.min(cap,v+bonus);return v;};
   const actual=adaptiveExampleStats(gaps.map(n=>n*1e6),rises,base,after,group,bonus,cap,usePhase?phases:null,usePhase?profile:null);
   assert.equal(actual.used,selected.length);assert.equal(actual.missingRises,1);assert.equal(actual.missingPhase,usePhase?1:0);
   assert.deepEqual(actual.fixed,stat(selected,()=>base,after));assert.deepEqual(actual.profile,stat(selected,phase,after));assert.deepEqual(actual.example,stat(selected,adaptive,after));
   assert.equal(actual.low,Math.min(...selected.map(adaptive)));assert.equal(actual.high,Math.max(...selected.map(adaptive)));
   tested++;
 }
 assert.equal(tested,1440);
 assert.equal(adaptiveExampleStats([1],[1],1,1,3,1,3,[{status:'assigned',phase:'bogus'}],{bogus:1}),null);
 assert.equal(adaptiveExampleStats([1],[1],1,1,3,1,3,[{status:'gap',phase:'nacht'}],{nacht:1}),null);
});
test('5/7/9-Minuten-Varianten desselben geschlossenen 12-Minuten-Rückkehrfensters zählen nicht als Ausbleiben',async()=>{
 const {timingStats,phaseTimingStats,adaptiveExampleStats}=await import(web+'ha-insights.mjs');
 const us=720e6;
 const options=[5,7,9].map(n=>timingStats([us],n));
 assert.deepEqual(options.map(x=>x.presenceHold),[300e6,420e6,540e6]);
 assert.equal(options[2].presenceHold-options[0].presenceHold,240e6);
 assert.deepEqual(options.map(x=>[x.presenceCovered,x.presenceBoundary,1-x.presenceCovered-x.presenceBoundary]),[[0,0,1],[0,0,1],[0,0,1]]);
 // A closed window with actual return is shared by all alternatives. An
 // unknown right edge is never converted into a duration in this API.
 const phase=phaseTimingStats([us],[{phase:'nacht',status:'assigned'}],5,0,{nacht:9});
 assert.equal(phase.profile.total-phase.fixed.total,240e6);
 assert.equal(phase.counts.assigned,1);
 const unknown=adaptiveExampleStats([],[],5,0,3,2,9);
 assert.equal(unknown.used,0);assert.equal(unknown.fixed.total,0);assert.equal(unknown.example.total,0);
});
test('Nur offene Fenster bleiben ohne Zahlen/Score; Return-Vorschau kennzeichnet späte beobachtete Rückkehr',async(t)=>{
 const {bindInsights,validTimingResult}=await import(web+'ha-insights.mjs');const v=await fixture(),zone=v.zones[0];
 const doc={getElementById:id=>id==='ps-insights'?panel:null,createElement:tag=>({tag,ownerDocument:doc,children:[],textContent:'',isConnected:true,
   replaceChildren(){this.children=[];},append(el){this.children.push(el);},setAttribute(key,v){this[key]=v;},removeAttribute(key){delete this[key];}})};
 const panel=doc.createElement('details'),all=n=>[n,...n.children.flatMap(all)],rows=()=>all(panel);
 const openOnly={...data,coverage:'limited',common_us:900e6,windows:[],excluded:{left_edge:0,right_edge:1,broken:0,early_end:0,unset_target:0}};
 assert(validTimingResult(openOnly,chain));assert(!validTimingResult({...openOnly,complete:true},chain));
 let reply=openOnly;
 t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>reply}));
 const ui=bindInsights(doc,v,zone,()=>true,assert.fail,assert.fail,()=>{});let focus;
 const origin=doc.createElement('button');assert(ui.openTiming(first.rule_id,first.parameter.member_id,origin,node=>{focus=node;return true;}));
 await focus.onclick();
 const caption=()=>rows().map(n=>n.textContent).join(' ');
 assert.match(caption(),/0 geschlossene Freifenster mit beobachteter Rückkehr/);
 assert.match(caption(),/laufender rechter Rand 1/);
 assert.match(caption(),/Rechts abgeschnittene oder unterbrochene Fenster bleiben unbekannt/);
 assert.match(caption(),/Keine abgeschlossene Rückkehr belegt/);
 assert.match(caption(),/kein Optimalscore/);
 assert.doesNotMatch(caption(),/Präsenz-Haltezeit im Modell \d/);
 reply={...data,windows:[[10e6,730e6]],excluded:{left_edge:0,right_edge:0,broken:0,early_end:0,unset_target:0}};
 await focus.onclick();
 assert.match(caption(),/1 geschlossene Freifenster mit beobachteter Rückkehr/);
 assert.match(caption(),/Rückkehr erst nach Ablauf 1 → 1/);
 assert.match(caption(),/kein bewiesener Fall ohne Rückkehr/);
});
