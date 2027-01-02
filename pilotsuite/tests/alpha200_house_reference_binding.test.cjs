'use strict';
// Exercise the actual zone projection and tab entry points on synthetic HA data.
const test=require('node:test');
const assert=require('node:assert/strict');
const web='../pilotsuite/web/';
const all=n=>[n,...n.children.flatMap(all)];
const find=(box,key)=>all(box).find(key);
const words=box=>all(box).map(n=>n.textContent).join(' ');
const button=(box,t)=>find(box,n=>n.tag==='button'&&n.textContent===t);
const attr=(box,k,v)=>find(box,n=>n.dataset[k]===v);
const step=(kind,label,entity,fields={})=>({kind,label,entity,references:entity?[entity]:[],...fields});
const rule=(rev,...steps)=>({revision:rev.repeat(64),managed:false,partial:false,steps,
  edges:steps.slice(1).map((_,i)=>[i,i+1])});
const anchor='binary_sensor.anchor',lamp='light.desk',lux='sensor.sun',scene='scene.late';
const presence=step('trigger','state',anchor,{from:'on',to:'off',declared:{role:'duration',value:5}});
const light=step('action','light.turn_off',lamp);
async function mount({programs={},enabled=[],extra=[],devices=[],sensorGroups=[],incomplete=false,hints=false,helperHints=[],automationHints,lightSets,labelTargets=[],labelTargetsLimited=false,view='rules',sensor='0',lampState='on',added=[],scope='a',draft,withBrain=false,entityPreview,reuseReview,allowHelperEditor=false,prepareTiles,initialSection="detail",request,reload}={}){
  const {prepareHaZones,acceptReadings}=await import(web+'ha-zone-data.mjs');
  const {showZoneControls,zoneFacts}=await import(web+'ha-zone-controls.mjs');
  const {bindRules}=await import(web+'ha-rules.mjs');
  const {memberIndex}=await import(web+'ha-profile.mjs');
  const entities=[],states=[],labels=['habitus_zone','room','far'].map(label_id=>({label_id,name:label_id}));
  const add=(entity_id,state='off',attributes={},tags=['room'])=>{
    const id=String(entities.length+1).padStart(32,'0');
    entities.push({entity_id,id,labels:tags,hidden_by:null,disabled_by:null});
    states.push({entity_id,state,last_updated:'2027-01-01T10:00:00Z',attributes:{friendly_name:'Test',...attributes}});
  };
  add(anchor,'off',{device_class:'occupancy'},['room','habitus_zone']);
  add(lamp,lampState);add('light.far','on',{},['far']);
  if(sensor!==null)add(lux,sensor,{device_class:'illuminance',unit_of_measurement:'lx'});
  for(const args of extra)add(...args);
  for(const id of Object.keys(programs))add(id,enabled.includes(id)?'on':'off');
  for(const args of added)add(...args);
  const air=prepareTiles?.(entities,states);
  const helper_hints=helperHints.map(([role,entity_id,automation])=>({role,entity_id,automation,zone:'ha-zone-'+entities[0].id}));
  const {zones}=prepareHaZones({...air,labels,entities,areas:[],devices,states,programs,incomplete,hints_incomplete:hints,brain_label_targets:labelTargets,brain_label_targets_limited:labelTargetsLimited,
    sensor_groups:sensorGroups.map(([entity,reported=2,label_id='room'])=>{
      const row=entities.find(e=>e.entity_id===entity);
      row.value_origin='group';
      return {zone_id:'ha-zone-'+entities[0].id,label_id,member_id:'registry:'+row.id,kind:'presence',total:2,reported};
    }),helper_hints,automation_hints:automationHints?.(entities),light_sets:lightSets?.(entities),reuse_review:reuseReview?.(entities)},'snapshot');
  const zone=zones.find(z=>z.scope.anchor===anchor),facts=new Map(zones.map(z=>[z,zoneFacts(z)]));
  const doc={getElementById:id=>id==='ps-rules'?editor:null,createElement:tag=>({
    tag,dataset:{},children:[],ownerDocument:doc,attributes:{},setAttribute(k,v){this.attributes[k]=v;},
    removeAttribute(k){delete this.attributes[k];},get isConnected(){return this===host||this===editor||!!this.parentElement?.isConnected;},
    append(...nodes){for(const node of nodes){this.children.push(node);node.parentElement=this;}},
    replaceChildren(){for(const n of this.children)n.parentElement=null;this.children=[];},
    get textContent(){return this._text??'';},set textContent(text){this._text=text;this.replaceChildren();},
    querySelector(s){return find(this,n=>s===n.tag||s==='.'+n.className);},
    querySelectorAll(s){return s==='[data-live-caption]'?all(this).filter(n=>n.dataset.liveCaption!==undefined):
      s==='[data-direct-member]'?all(this).filter(n=>n.dataset.directMember):[];},
    get valueAsNumber(){return Number(this.value);},checkValidity(){return true;}
  })};
  const host=doc.createElement('main'),editor=doc.createElement('details'),calls=[];
  const brain=withBrain?doc.createElement('section'):null;
  if(brain){
    Object.defineProperty(brain,'isConnected',{value:true});
    const limit=doc.createElement('p');limit.className='ps-brain-3d__limit';
    brain.append(limit);
    const create=doc.createElement;
    const movable=node=>{
      const insert=(parent,child,at)=>{
        child.remove();
        parent.children.splice(at,0,child);child.parentElement=parent;
      };
      node.contains=el=>all(node).includes(el);
      node.closest=selector=>selector==='.'+node.className?node:node.parentElement?.closest(selector);
      node.remove=()=>{
        const parent=node.parentElement;
        if(parent){parent.children.splice(parent.children.indexOf(node),1);node.parentElement=null;}
      };
      node.before=child=>insert(node.parentElement,child,node.parentElement.children.indexOf(node));
      node.after=child=>insert(node.parentElement,child,node.parentElement.children.indexOf(node)+1);
      node.replaceWith=child=>{node.before(child);node.remove();};
      node.prepend=child=>insert(node,child,0);
      const original=node.querySelectorAll;
      node.querySelectorAll=s=>s==='[data-edge-id]'?all(node).filter(el=>el.dataset.edgeId):original.call(node,s);
      return node;
    };
    for(const item of [brain,limit,host])movable(item);
    doc.createElement=tag=>movable(create(tag));
  }
  let active=true;
  const current=()=>active,visit=el=>{doc.focus=el;return true;},refresh=reload??(()=>assert.fail());
  const edit=bindRules(doc,zone,{layout_ref:'scope',draft_scope:scope.repeat(64)},current,null,visit,refresh,()=>assert.fail());
  const live=showZoneControls({host,zones,zone,facts,index:memberIndex(zones),labels:new Map(),current,edit,visit,ref:'scope',refresh,draft,
    selected:withBrain,brain,goBrain:()=>true,
    showMember:id=>calls.push(['member',id]),goRule:id=>calls.push(['rule',id]),
    format:v=>v.state,actions:{openQuick:(row,_,b,action)=>calls.push(action),openEntity:entityPreview??(()=>assert.fail())},
    ...(request?{serviceRequest:request}:{}),preferences:{section:initialSection,module:view,defaults:new Map()},...(allowHelperEditor?{refresh:()=>assert.fail('kein HA-Aufruf')}: {})});
  const panel=find(host,n=>n.className==='ps-z-panel');
  const row=id=>zone.input.deviceContent.entity_metadata.find(r=>r.entity_id===id);
  const change=(id,state,second=1,attributes={},media_info)=>live.readings(acceptReadings(zones,[{member_id:row(id).member_id,entity_id:id,
    device_id:null,state,attributes,...(media_info?{media_info}:{}),last_updated:'2027-01-01T10:00:0'+second+'Z'}]));
  return {zone,panel,editor,doc,calls,live,change,edit,brain,host,rules:facts.get(zone).rules,expire:()=>{active=false;},row,open:id=>attr(host,'module',id).onclick()};
}


function context(saved=false){
  const at=new Date(Date.now()-1000).toISOString();
  const end=new Date(Date.now()+300000).toISOString();
  const src={status:saved?'stale':'unbound',basis:'native_label'};
  const eid='sensor.outdoor_fixture',mid='registry:'+'a'.repeat(32);
  return {house_context:{schema:1,read_at:at,sources:{lux:src},lux_candidates_complete:true,
    lux_candidates:[{entity_id:eid,member_id:mid,revision:'b'.repeat(64),name:'Wetterquelle',
      kind:'sensor',role:saved?'lux':null,status:'observed',observed_at:at,expires_at:end,
      values:{value:40,unit:'lx'},source_ids:[],sources_complete:false,consumers:[],
      first_binding_eligible:!saved,consumers_complete:false}]}};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('Hausreferenz: im bestehenden Wettermodul kein Schreibaufruf vor bewusster Bestätigung',async()=>{
  const requests=[];let refreshes=0;
  const f=await mount({initialSection:'settings',prepareTiles:()=>context(),
    reload:()=>{refreshes++;},
    request:async(path,body)=>{
      requests.push([path,body]);
      if(path==='preview')return {status:'preview',ticket:'test-ticket',action:body.action,
        house_reference:body.house_reference,added_label:'pilotsuite_aussenhelligkeit',other_consumers_unknown:true};
      if(path==='execute')return {status:'completed',reference_saved:{entity_id:body.action.target.entity_id,
        member_id:'registry:'+'a'.repeat(32),revision:'c'.repeat(64)},rule_definition_changed:false};
      assert.fail(path);
    }});
  attr(f.host,'houseSetting','weather').onclick();
  const select=attr(f.host,'luxReference','');
  const box=attr(f.host,'outerLuxDraft','');
  let preview=attr(box,'firstLuxPreview',''), confirm=attr(box,'firstLuxConfirm','');
  assert.ok(preview.disabled);assert.ok(confirm.hidden);assert.deepEqual(requests,[]);
  select.value='registry:'+'a'.repeat(32);select.onchange();
  assert.equal(preview.disabled,false);
  preview.onclick();await tick();
  assert.deepEqual(requests.map(r=>r[0]),['preview']);
  assert.equal(confirm.hidden,false);
  assert.match(words(box),/Nicht vollständig auflösbare Skripte und Vorlagen/);
  attr(box,'firstLuxCancel','').onclick();confirm.onclick();await tick();
  assert.equal(requests.length,1);assert.ok(confirm.hidden);
  preview.onclick();await tick();confirm.onclick();confirm.onclick();await tick();
  assert.deepEqual(requests.map(r=>r[0]),['preview','preview','execute']);
  assert.equal(refreshes,1);
  // A new native snapshot contains the confirmed label assignment. The new
  // view has no initial-bind button for a role that is already bound.
  const g=await mount({initialSection:'settings',prepareTiles:()=>context(true),
    reload:()=>assert.fail(),request:()=>assert.fail()});
  attr(g.host,'houseSetting','weather').onclick();
  assert.equal(attr(g.host,'firstLuxPreview',''),undefined);
  assert.match(words(attr(g.host,'outerLuxDraft','')),/Hinterlegte Außenreferenz.*sensor.outdoor_fixture/);
});
test('Hausreferenz: falsche Rückmeldung oder Auswahlwechsel lassen keine Bestätigung zu',async()=>{
  let reply;const requests=[];
  const f=await mount({initialSection:'settings',prepareTiles:()=>context(),reload:()=>assert.fail(),
    request:(path,body)=>{requests.push(path);return new Promise(resolve=>reply=()=>resolve({
      status:'preview',ticket:'held',house_reference:body.house_reference,action:body.action,
      added_label:'pilotsuite_aussenhelligkeit',other_consumers_unknown:true}));}});
  attr(f.host,'houseSetting','weather').onclick();
  const select=attr(f.host,'luxReference','');
  select.value='registry:'+'a'.repeat(32);select.onchange();
  attr(f.host,'firstLuxPreview','').onclick();await tick();
  select.value='';select.onchange();reply();await tick();
  const confirm=attr(f.host,'firstLuxConfirm','');
  assert.ok(confirm.hidden);confirm.onclick();assert.deepEqual(requests,['preview']);
});

const macroReply=(body,matches=[])=>({status:'macro-role-review',mode:'macro-roles',zone_id:body.zone_id,label_id:body.label_id,review:'d'.repeat(64),
  candidates:{presence:[{name:'example_presence.jinja',rule_count:1}],request:[],daylight:[],duration_variable:[]},matches,
  reviewed_rules:1,omitted:0,truncated:false,all_consumers_proven:false,template_semantics_proven:false,persistent:false,write_supported:false});
test('Makro-Verträge: ausdrücklich prüfen, nur vorhandene Kandidaten auswählen, kein Preview/Execute',async()=>{
  const requests=[];
  const f=await mount({initialSection:'settings',request:async(path,body)=>{
    requests.push([path,body]);assert.equal(path,'zone-services');assert.equal(body.mode,'macro-roles');
    if(!body.selection)return macroReply(body);
    return macroReply(body,[{entity_id:'automation.example',kinds:['adaptive-declaration'],revision:'e'.repeat(64)}]);
  }});
  attr(f.host,'houseSetting','macro').onclick();
  assert.deepEqual(requests,[]);
  attr(f.host,'macroRead','').onclick();await tick();
  assert.equal(requests.length,1);assert.equal(requests[0][1].selection,null);
  const el=attr(f.host,'macroRole','presence'),compare=attr(f.host,'macroCompare','');
  assert.equal(compare.disabled,true);
  el.value='example_presence.jinja';el.onchange();
  assert.equal(compare.disabled,false);
  compare.onclick();await tick();
  assert.deepEqual(requests[1][1].selection,{presence:'example_presence.jinja'});
  assert.equal(requests[1][1].review,'d'.repeat(64));
  assert.match(words(attr(f.host,'macroMatches','')),/automation.example.*Nachlaufdeklaration.*keine neue Helferbindung/);
  assert.equal(f.calls.length,0);
  attr(f.host,'houseSetting','time').onclick();
  attr(f.host,'houseSetting','macro').onclick();
  assert.equal(attr(f.host,'macroRole','presence'),undefined);
  assert.equal(requests.length,2);
});
test('Makro-Verträge: alte Antwort nach Seitenwechsel oder fremde Autoritätsangabe verworfen',async()=>{
  let reply;
  const f=await mount({initialSection:'settings',request:(path,body)=>new Promise(resolve=>{reply=()=>resolve(macroReply(body));})});
  attr(f.host,'houseSetting','macro').onclick();
  attr(f.host,'macroRead','').onclick();
  attr(f.host,'houseSetting','time').onclick();
  reply();await tick();
  attr(f.host,'houseSetting','macro').onclick();
  assert.equal(attr(f.host,'macroRole','presence'),undefined);
  const g=await mount({initialSection:'settings',request:async(path,body)=>({...macroReply(body),write_supported:true})});
  attr(g.host,'houseSetting','macro').onclick();attr(g.host,'macroRead','').onclick();await tick();
  assert.equal(attr(g.host,'macroRole','presence'),undefined);
  assert.match(words(attr(g.host,'macroStatus','')),/Prüfung nicht bestätigt/);
});
