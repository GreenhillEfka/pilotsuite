import assert from 'node:assert/strict';
import test from 'node:test';
export function checkW04(host,compose,fixture,rendererVersion){
 class El {constructor(tagName){this.tagName=tagName;this.className='';this.parentNode=null;this.children=[];this.attributes=new Map();this.ownText=''}set textContent(v){this.ownText=String(v);this.children=[]}get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('')}append(...nodes){for(const node of nodes){assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node)}}setAttribute(k,v){this.attributes.set(k,String(v))}getAttribute(k){return this.attributes.get(k)??null}}
 const doc=()=>({created:[],createElement(tag){const n=new El(tag);this.created.push(n);return n}});
 const descendants=(n,p)=>[...(p(n)?[n]:[]),...n.children.flatMap(c=>descendants(c,p))];
 const cp=()=>structuredClone(fixture);
 const timeLink=fixture.fixture_asserted_links.timer_start,lights=fixture.fixture_asserted_links.lights;
 const viewFor=(v,s)=>v.moduleViews.find(m=>m.scope.module_id===s.module_id);
 const paramFor=(v,s,role)=>viewFor(v,s).parameterProjections[role];
 const item=(n,p)=>n.parameters.find(x=>x.parameter_id===p);
 const durationInput=f=>item(f.parameterInputs.find(p=>p.module_role==='presence').bindings.find(b=>b.helper_id===timeLink.duration_helper_entity_id),timeLink.duration_helper_parameter_id);
 const durationOutput=v=>item(paramFor(v,timeLink.scope,'presence').bindings.find(b=>b.helper_id===timeLink.duration_helper_entity_id),timeLink.duration_helper_parameter_id);
 const make=(f,document=doc())=>{const before=structuredClone(f),zone=host(f.zone_definition,f.native_snapshot),v=compose(document,zone,{ruleInputs:f.ruleInputs,parameterInputs:f.parameterInputs},{stockSnapshotText:r=>r.state??'Nicht gemeldet'});assert.deepEqual(f,before);assert.equal(v.projection,zone);assert.equal(v.element.parentNode,null);return {v,zone,document}};
 const allTargets=v=>v.ruleProjections.flatMap(g=>g.rules.flatMap(r=>[...r.nodes,...r.edges]));
 const baseline=make(cp()).v;
 test(rendererVersion+' configured duration vs arbitrary separate raw timer report and different config report (128 contrasts)',()=>{
  let n=0;
  for(const declared of [0,5,null,-1])for(const separatelyReported of [0,19,null,'unavailable'])
    for(const timerState of ['idle','active'])for(const rawDuration of ['00:00:00','00:03:00','00:41:17',null]){
    const f=cp(),p=durationInput(f);if(declared===null)delete p.value;else p.value=declared;
    const records=f.native_snapshot.records,rawConfig=records.find(r=>r.entity.entity_id===timeLink.duration_helper_entity_id),rawTimer=records.find(r=>r.entity.entity_id===timeLink.timer_entity_id);
    if(separatelyReported===null)f.native_snapshot.records=records.filter(r=>r!==rawConfig);
    else{rawConfig.entity.state=String(separatelyReported);if(typeof separatelyReported==='number')rawConfig.numeric=separatelyReported;else delete rawConfig.numeric;}
    rawTimer.entity.state=timerState;
    if(rawDuration===null)delete rawTimer.entity.attributes.duration;else rawTimer.entity.attributes.duration=rawDuration;
    const {v,zone}=make(f),actual=durationOutput(v),timer=zone.members.find(r=>r.id===timeLink.timer_member_id);
    assert.deepEqual([timer.state,timer.numeric,timer.unit],[timerState,null,null]);assert.equal(Object.hasOwn(timer,'duration'),false);
    assert.equal(actual.status,declared===null?'fehlt':declared<0?'ungültig':'konfiguriert');
    assert.equal(Object.hasOwn(actual,'value'),declared!==null&&declared>=0);
    if(declared!==null&&declared>=0)assert.equal(actual.value,declared);
    assert.deepEqual(v.ruleProjections,baseline.ruleProjections);
    assert.deepEqual(paramFor(v,lights[0].scope,'light'),paramFor(baseline,lights[0].scope,'light'));
    const rows=descendants(v.element,x=>x.getAttribute('data-parameter-id')===timeLink.duration_helper_parameter_id);
    assert.equal(rows.length,1);assert.equal(rows[0].getAttribute('data-parameter-status'),actual.status);
    if(declared!==null&&declared>=0){assert.match(rows[0].textContent,new RegExp('Deklarierter Wert'+declared));assert.match(rows[0].textContent,/Deklarierte Einheitmin/);}
    else assert.equal(rows[0].textContent.includes('Deklarierter Wert'),false);
    if(rawDuration!==null)assert.equal(v.element.textContent.includes(rawDuration),false);
    n++;
  }
  assert.equal(n,128);
 });
 test(rendererVersion+' explicit rule and helper identity order permutations, no inherited duration (8 contrasts)',()=>{
  const results=[];
  for(const reverseOuter of [false,true])for(const reverseRules of [false,true])for(const reverseBindings of [false,true]){
   const f=cp();if(reverseOuter){f.ruleInputs.reverse();f.parameterInputs.reverse();}
   const g=f.ruleInputs.find(g=>g.scope.module_id===lights[0].scope.module_id),p=f.parameterInputs.find(p=>p.module_role==='light');
   if(reverseRules)g.rules.reverse();if(reverseBindings)p.bindings.reverse();
   const {v}=make(f);const actual=viewFor(v,lights[0].scope);
   for(const link of lights){
    const r=actual.ruleProjection.rules.find(r=>r.rule_id===link.rule_id),b=actual.parameterProjections.light.bindings.find(b=>b.rule_id===link.rule_id);
    assert.equal(r.rule_revision,link.rule_revision);assert.equal(b.rule_revision,r.rule_revision);
    assert.deepEqual(r.nodes.map(n=>n.member_id),[link.light_helper_member_id,link.manual_member_id,link.light_member_id]);
    assert.deepEqual(b.parameters.map(p=>[p.kind,p.value]),[['reference',link.light_helper_entity_id],['reference',link.manual_entity_id],['reference',link.light_entity_id]]);
   }
   assert.equal(actual.parameterProjections.presence,null);assert.equal(actual.parameterProjections.lux,null);
   assert.equal(actual.parameterProjections.light.bindings.some(b=>b.helper_id===timeLink.timer_entity_id||b.helper_id===timeLink.duration_helper_entity_id||b.parameters.some(p=>p.kind==='duration')),false);
   results.push(actual);
  }assert.equal(results.length,8);
 });
 test(rendererVersion+' reported presence not evidence; explicit relation only (12 contrasts)',()=>{
  let count=0;
  for(const motion of [null,'on','off','unavailable'])for(const evidenceState of [null,'historical_observed','active_evidenced']){
   const f=cp();
   if(motion!==null)f.native_snapshot.records.push({snapshot_id:f.scope.snapshot_id,entity:{entity_id:'binary_sensor.example_nested_motion',state:motion}});
   const g=f.ruleInputs.find(g=>g.scope.module_id===timeLink.scope.module_id);
   if(evidenceState!==null)g.evidence.push({scope:{...g.scope},rule_id:timeLink.rule_id,rule_revision:timeLink.rule_revision,target_kind:'edge',target_id:'configured-afterrun-edge',state:evidenceState,evidence_id:'fictional-evidence',run_id:'fictional-run',observed_at:'fictional-report-time',reason:null});
   const {v,zone}=make(f),target=viewFor(v,timeLink.scope).ruleProjection.rules[0].edges[0];
   assert.equal(zone.presence.status,motion==='on'||motion==='off'?'known':'unavailable');
   for(const t of allTargets(v)){
     assert.equal(t.configured,true);
     assert.equal(t.current.state,t===target&&evidenceState==='active_evidenced'?'active_evidenced':'unknown');
     assert.equal(t.historical_evidence.length,t===target&&evidenceState==='historical_observed'?1:0);
   }
   if(rendererVersion==='V4'){
     const nodes=descendants(v.element,x=>x.getAttribute('data-node-id')!==null),edges=descendants(v.element,x=>x.getAttribute('data-edge-id')!==null),visuals=descendants(v.element,x=>x.getAttribute('data-rule-flow-status')==='supplied');
     assert.equal(visuals.length,2);assert.equal(nodes.length,13);assert.equal(edges.length,8);
     assert.equal(nodes.filter(n=>n.getAttribute('data-current')==='active_evidenced').length,0);
     assert.equal(edges.filter(n=>n.getAttribute('data-current')==='active_evidenced').length,evidenceState==='active_evidenced'?1:0);
     assert.equal(edges.filter(n=>n.getAttribute('data-historical-links')==='1').length,evidenceState==='historical_observed'?1:0);
     assert.equal(v.element.textContent.includes('fictional-evidence'),false);
   }
   count++;
  }assert.equal(count,12);
 });
 test(rendererVersion+' exact explicit rule revision, foreign evidence, duplicate input deny before DOM (9 contrasts)',()=>{
  let n=0;for(const edit of [
   f=>{f.parameterInputs[0].bindings[0].rule_revision=1;},
   f=>{f.parameterInputs[1].bindings[0].rule_revision=f.parameterInputs[1].bindings[1].rule_revision;},
   f=>{f.ruleInputs[1].rules[1].rule_revision=10;f.parameterInputs[1].bindings[1].rule_revision='10';},
   f=>{f.ruleInputs[1].rules[0].scope.module_id=timeLink.scope.module_id;},
   f=>{f.parameterInputs[1].bindings[1].scope.snapshot_id='foreign';},
   f=>{f.ruleInputs.push(f.ruleInputs[1]);},
   f=>{f.parameterInputs.push(f.parameterInputs[1]);},
   f=>{const g=f.ruleInputs[0];g.evidence.push({scope:{...g.scope},rule_id:timeLink.rule_id,rule_revision:'foreign',target_kind:'node',target_id:timeLink.node_id,state:'active_evidenced',evidence_id:'fictional',run_id:'run',observed_at:'t',reason:null})},
   f=>{const g=f.ruleInputs[0];g.evidence.push({scope:{...g.scope},rule_id:timeLink.rule_id,rule_revision:timeLink.rule_revision,target_kind:'edge',target_id:'foreign-edge',state:'active_evidenced',evidence_id:'fictional',run_id:'run',observed_at:'t',reason:null})}
  ]){const f=cp(),d=doc();edit(f);assert.throws(()=>make(f,d),TypeError);assert.equal(d.created.length,0);n++;}assert.equal(n,9);
 });
}
