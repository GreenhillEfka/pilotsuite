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
async function mount({programs={},enabled=[],extra=[],devices=[],areas=[],houseFixture,refreshFixture,sensorGroups=[],incomplete=false,hints=false,helperHints=[],automationHints,lightSets,labelTargets=[],labelTargetsLimited=false,view='rules',sensor='0',lampState='on',anchorState='off',added=[],scope='a',draft,withBrain=false,entityPreview,reuseReview,allowHelperEditor=false,prepareTiles,serviceRequest,ruleRequest,programTags=['room']}={}){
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
  add(anchor,anchorState,{device_class:'occupancy'},['room','habitus_zone']);
  add(lamp,lampState);add('light.far','on',{},['far']);
  if(sensor!==null)add(lux,sensor,{device_class:'illuminance',unit_of_measurement:'lx'});
  for(const args of extra)add(...args);
  for(const id of Object.keys(programs))add(id,enabled.includes(id)?'on':'off',{},programTags);
  for(const args of added)add(...args);
  const air=prepareTiles?.(entities,states);
  const helper_hints=helperHints.map(([role,entity_id,automation])=>({role,entity_id,automation,zone:'ha-zone-'+entities[0].id}));
  const {zones,health}=prepareHaZones({...air,labels,entities,areas,devices,states,programs,incomplete,hints_incomplete:hints,brain_label_targets:labelTargets,brain_label_targets_limited:labelTargetsLimited,
    sensor_groups:sensorGroups.map(([entity,reported=2,label_id='room'])=>{
      const row=entities.find(e=>e.entity_id===entity);
      row.value_origin='group';
      return {zone_id:'ha-zone-'+entities[0].id,label_id,member_id:'registry:'+row.id,kind:'presence',total:2,reported};
    }),helper_hints,automation_hints:automationHints?.(entities),light_sets:lightSets?.(entities),reuse_review:reuseReview?.(entities)},'snapshot');
  const zone=zones.find(z=>z.scope.anchor===anchor),facts=new Map(zones.map(z=>[z,zoneFacts(z)]));
  const doc={getElementById:id=>id==='ps-rules'?editor:id==='ps-rule-receipt'?receipt:null,createElement:tag=>({
    tag,dataset:{},children:[],ownerDocument:doc,attributes:{},setAttribute(k,v){this.attributes[k]=v;},
    removeAttribute(k){delete this.attributes[k];},get isConnected(){return this===host||this===editor||!!this.parentElement?.isConnected;},
    append(...nodes){for(const node of nodes){this.children.push(node);node.parentElement=this;}},
    replaceChildren(){for(const n of this.children)n.parentElement=null;this.children=[];},
    get textContent(){return this._text??'';},set textContent(text){this._text=text;this.replaceChildren();},
    querySelector(s){return find(this,n=>s===n.tag||s==='.'+n.className);},
    querySelectorAll(s){return s==='[data-live-caption]'?all(this).filter(n=>n.dataset.liveCaption!==undefined):
      s==='[data-direct-member]'?all(this).filter(n=>n.dataset.directMember):[];},
    get valueAsNumber(){return Number(this.value);},get selectedOptions(){return this.children.filter(n=>n.value===this.value);},checkValidity(){return true;}
  })};
  const host=doc.createElement('main'),editor=doc.createElement('details'),receipt=doc.createElement('p'),calls=[];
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
  const current=()=>active,visit=el=>{doc.focus=el;return true;},refresh=refreshFixture??(()=>assert.fail());
  const edit=bindRules(doc,zone,{layout_ref:'scope',draft_scope:scope.repeat(64)},current,null,visit,refresh,ruleRequest??(()=>assert.fail()));
  const live=showZoneControls({host,zones,zone,facts,health,house:houseFixture?.(zone),index:memberIndex(zones),labels:new Map(),current,edit,visit,ref:'scope',refresh,draft,
    selected:withBrain,brain,goBrain:()=>true,
    showMember:id=>calls.push(['member',id]),goRule:id=>calls.push(['rule',id]),
    format:v=>v.state,actions:{openQuick:(row,_,b,action)=>calls.push(action),openEntity:entityPreview??(()=>assert.fail())},
    preferences:{section:'detail',module:view,defaults:new Map()},...(serviceRequest?{serviceRequest}:{}),...(allowHelperEditor?{refresh:()=>assert.fail('kein HA-Aufruf')}: {})});
  const panel=find(host,n=>n.className==='ps-z-panel');
  const row=id=>zone.input.deviceContent.entity_metadata.find(r=>r.entity_id===id);
  const change=(id,state,second=1,attributes={},media_info)=>live.readings(acceptReadings(zones,[{member_id:row(id).member_id,entity_id:id,
    device_id:null,state,attributes,...(media_info?{media_info}:{}),last_updated:'2027-01-01T10:00:0'+second+'Z'}]));
  const changeAnchor=(state,second=1)=>live.readings(acceptReadings(zones,[{member_id:zone.input.scopeAliasInput.presenceAnchor.alias.member_id,entity_id:anchor,device_id:null,state,attributes:{},last_updated:'2027-01-01T10:00:0'+second+'Z'}]));
  const changeAt=(id,state,stamp,attributes={})=>live.readings(acceptReadings(zones,[{member_id:row(id).member_id,entity_id:id,device_id:null,state,attributes,last_updated:stamp}]));
  return {zones,health,zone,facts,panel,editor,doc,calls,live,change,changeAnchor,changeAt,edit,brain,host,rules:facts.get(zone).rules,expire:()=>{active=false;},row,open:id=>attr(host,'module',id).onclick()};
}

test('Brain und Segment zeigen dieselbe Regelkarte mit Helferentwurf und exaktem Rückweg',async()=>{
  const a='automation.a',b='automation.b',helper='input_number.delay';
  const source={...presence,declared:{role:'duration',helper},references:[anchor,helper]};
  for(const full of [false,true]){
    const {panel,host,brain,doc,live,calls,rules,editor,expire}=await mount({withBrain:true,
      programs:{[a]:rule('a',source,light),[b]:rule('b',presence,light)},
      extra:[[helper,'7',{min:0,max:60,step:1,unit_of_measurement:'min'}]]});
    const segment=host.querySelector('.ps-zone-segment');
    segment.hidden=false;
    const origin=doc.createElement('canvas');
    if(full){host.querySelector('.ps-z-brain').onclick();brain.append(origin);assert.ok(host.hidden);}
    else segment.append(origin);
    const surface=full?brain:segment.parentElement,line=attr(panel,'rule',a),path=line.querySelector('.ps-path');
    const edge=rules.find(r=>r.id===a).program.graph.edges[0].edge_id;
    const show=(id,rev,edgeId=null)=>live.openRulePath(id,rev.repeat(64),origin,edgeId);
    assert.equal(show(a,'b'),false);
    assert.equal(show(a,'a','other'),false);
    assert.ok(show(a,'a',edge));
    assert.equal(attr(surface,'brainRulePath',a),line);
    assert.ok(path.open);assert.equal(doc.focus,attr(path,'edgeId',edge));
    const input=find(line,n=>n.type==='number');
    input.value='9';input.oninput();
    const back=button(line,'Zurück zum Brain');
    assert.equal(line.children[0],back);
    assert.ok(show(b,'b'));
    assert.equal(attr(panel,'rule',a),line);
    back.onclick();
    assert.ok(attr(surface,'brainRulePath',b));
    assert.ok(show(a,'a'));assert.equal(doc.focus,path.querySelector('summary'));
    assert.equal(find(line,n=>n.type==='number'),input);assert.equal(input.value,'9');
    button(line,'Zurück zum Brain').onclick();
    assert.equal(doc.focus,origin);assert.equal(attr(panel,'rule',a),line);
    assert.equal(input.value,'9');assert.equal(line.dataset.brainRulePath,undefined);
    assert.ok(show(a,'a'));live.dock(false);
    assert.equal(attr(panel,'rule',a),line);
    assert.equal(input.value,'9');assert.deepEqual(calls,[]);assert.ok(!editor.open);
    expire();assert.equal(show(a,'a'),false);
  }
});

test('Modulplan verbindet echte Regeln am identischen Helfer und hält die Sonderregel getrennt',async()=>{
  const helper='input_boolean.ready',motion='binary_sensor.pir';
  const {panel,open,doc,calls}=await mount({view:'presence',
    extra:[[motion,'on',{device_class:'motion'}],[helper],['input_boolean.other']],
    programs:{
      'automation.source':rule('a',step('trigger','state',motion),step('action','input_boolean.turn_on',helper)),
      'automation.lamp':rule('b',step('trigger','state',helper),step('condition','numeric_state',lux),light),
      'automation.other':rule('c',step('trigger','state','input_boolean.other'),light)
    }});
  button(panel,'Modulplan ansehen').onclick();
  const planned=attr(panel,'moduleRule','automation.source'),target=attr(panel,'moduleRule','automation.lamp');
  assert.match(words(planned),/input_boolean.ready/);
  assert.match(words(target),/Helligkeit/);
  assert.doesNotMatch(words(planned),/automation.other/);
  const jump=attr(planned,'nextRule','automation.lamp');
  jump.onclick();assert.equal(target.open,true);assert.equal(doc.focus,target.querySelector('summary'));
  button(panel,'Zurück zu Anwesenheit').onclick();
  assert.equal(panel.dataset.active,'presence');assert.equal(doc.focus,button(panel,'Modulplan ansehen'));
  open('light');jump.onclick();assert.equal(panel.dataset.active,'light');assert.deepEqual(calls,[]);
});

test('Angleichen zeigt Festwerte einmal je Regel und kehrt zum genauen Ursprung zurück',async()=>{
  const a='automation.first',b='automation.second',limit='input_number.sun';
  const threshold=step('condition','numeric_state',lux,{declared:{role:'threshold',helper:limit},references:[lux,limit]});
  const on=step('action','light.turn_on',lamp,{declared:{role:'brightness',value:60}});
  const zero={...presence,declared:{role:'duration',value:0}};
  const {panel,doc,calls,editor,open}=await mount({extra:[[limit,'41',{unit_of_measurement:'lx'}]],
    programs:{[a]:rule('a',zero,threshold,on),[b]:rule('b',presence,light)}});
  const plan=find(panel,n=>n.className==='ps-z-item ps-module-plan');
  const fold=find(plan,n=>n.textContent==='Bestehende Regeln angleichen').parentElement;
  assert.equal(fold.tag,'details');assert.ok(!fold.open);fold.open=plan.open=true;
  assert.deepEqual(all(fold).filter(n=>n.dataset.reviewRule).map(n=>n.dataset.reviewRule),[a,b]);
  const first=attr(fold,'reviewRule',a),second=attr(fold,'reviewRule',b);
  assert.match(first.textContent,/automation.first · Deaktiviert/);
  const line=words(first.parentElement);
  assert.match(line,/Auslöserdauer · 0 min fest · Helfer kann vorbereitet werden/);
  assert.match(line,/Helligkeit · 60 % fest/);
  assert.match(line,/Luxgrenze · Gebunden an input_number.sun/);
  assert.doesNotMatch(line,/Nachlauf|41 lx fest|5 min/);
  assert.match(words(second.parentElement),/5 min fest/);
  const path=find(attr(panel,'rule',a),n=>n.className==='ps-path');
  const back=button(path,'Zurück zu „Module verbinden“');
  const original=button(attr(plan,'moduleRule',a),'Zum Regelpfad');
  for(const [trigger,prior] of [[first,false],[original,true]]){
    path.open=prior;trigger.onclick();
    assert.ok(path.open&&!back.hidden);assert.equal(doc.focus,path.querySelector('summary'));
    back.onclick();assert.equal(doc.focus,trigger);assert.equal(path.open,prior);
    assert.ok(back.hidden&&fold.open&&plan.open);
  }
  open('light');const focus=doc.focus;first.onclick();
  assert.equal(doc.focus,focus);assert.ok(!editor.open);assert.deepEqual(calls,[]);
});

test('Angleichen lässt Teilpfade, Sonderregeln und ausschließlich gebundene Werte unverändert',async()=>{
  const helper='input_number.duration';
  const bound={...presence,declared:{role:'duration',helper},references:[anchor,helper]};
  const {panel,calls}=await mount({extra:[[helper,'unavailable',{unit_of_measurement:'min'}]],programs:{
    'automation.partial':{...rule('a',presence,light),partial:true},
    'automation.special':rule('b',presence,{...light,branch:['Sonst']}),
    'automation.bound':rule('c',bound,light)
  }});
  assert.doesNotMatch(words(panel),/Bestehende Regeln angleichen|Keine direkt verknüpfte Regel/);
  assert.match(words(attr(panel,'rule','automation.partial')),/Bezüge unvollständig/);
  assert.match(words(attr(panel,'rule','automation.bound')),/input_number.duration/);
  assert.deepEqual(calls,[]);
});

test('Angleichen priorisiert belegte Labelhinweise und trennt passende Einheit von unklarer Helferlage',async()=>{
  const id='automation.fixed',programs={[id]:rule('a',presence,light)};
  const {panel,doc,calls}=await mount({programs,helperHints:[['nachlauf','timer.family',id]]});
  const plan=find(panel,n=>n.className==='ps-z-item ps-module-plan');
  const first=attr(plan,'reviewTag','nachlauf');
  const review=attr(plan,'reviewRule',id);
  assert.ok(all(plan).indexOf(first)<all(plan).indexOf(review));
  first.onclick();assert.equal(doc.focus.textContent,'Nachlauftimer · timer.family');
  assert.match(words(review.parentElement),/5 min fest · Helferbezug offen/);
  assert.ok(!button(panel,'Dauer als Helfer vorbereiten'));assert.deepEqual(calls,[]);
  for(const [options,expected] of [[{hints:true},'Helferbezug offen'],
    [{extra:[['input_number.local','7',{unit_of_measurement:'min'}]]},'Zahlenhelfer mit passender Einheit vorhanden']]){
    const other=await mount({programs,...options});
    const line=words(attr(other.panel,'reviewRule',id).parentElement);
    assert.ok(line.includes('5 min fest · '+expected));
    assert.doesNotMatch(line,/Gebunden|7 min|vorbereitet/);
    assert.deepEqual(other.calls,[]);
  }
});

test('Modulplan verlinkt Regel, Timer und Luxgrenze vor dem lokalen Vergleich nur mit gültigem Labelhinweis',async()=>{
  const id='automation.reading',motion='binary_sensor.motion',timer='timer.delay',threshold='input_number.threshold';
  for(const stale of [false,true]){
    const {panel,zone,doc,calls}=await mount({extra:[[motion,'off',{device_class:'motion'}]],
      helperHints:[['nachlauf',timer,id],['lux_grenze_entitaet',threshold,id]],
      automationHints:entities=>{
        const ref=entity_id=>({entity_id,member_id:'registry:'+entities.find(r=>r.entity_id===entity_id).id});
        return [{entity_id:id,member_id:'registry:'+'f'.repeat(32),revision:'a'.repeat(64),state:'on',
          zone_id:'ha-zone-'+entities[0].id,label_id:'room',motion:[ref(motion)],
          lights:[stale?{...ref(lamp),member_id:ref('light.far').member_id}:ref(lamp)]}];
      }});
    const plan=find(panel,n=>n.className==='ps-z-item ps-module-plan');
    const links=all(plan).filter(n=>n.dataset.reviewTag);
    assert.deepEqual(links.map(n=>n.dataset.reviewTag),stale?[]:['rule','nachlauf','lux_grenze_entitaet']);
    assert.equal(zone.programs.length,0);
    if(stale)continue;
    assert.doesNotMatch(words(plan),/Keine direkt verknüpfte Regel|Bestehende Regeln angleichen/);
    assert.ok(!button(plan,'Präsenzlicht mit Luxgrenze planen'));
    const compare=button(plan,'Lokales Licht mit Luxgrenze vergleichen');
    assert.ok(compare);plan.open=true;
    for(const [i,origin] of links.entries()){
      assert.ok(all(plan).indexOf(origin)<all(plan).indexOf(compare));
      origin.onclick();const target=doc.focus;
      assert.ok(words(target).includes([id,timer,threshold][i]));
      const back=button(target,'Zurück zum Modulplan');
      assert.ok(!back.hidden);back.onclick();assert.equal(doc.focus,origin);assert.ok(plan.open);
    }
    assert.equal(all(panel).filter(n=>n.tag==='a').length,3);
    assert.deepEqual(calls,[]);
  }
});

test('Vorschläge gehen in die vorhandene Vorschau, ohne Lücken oder Sollwerte zu erfinden',async()=>{
  const {panel,editor,doc,calls}=await mount();
  const compose=button(panel,'Präsenzlicht mit Luxgrenze planen');
  compose.onclick();
  assert.ok(editor.open);
  const field=s=>find(editor,n=>n.parentElement?.textContent===s);
  assert.equal(field('Helligkeit').value,lux);
  assert.equal(field('Nur unter diesem Luxwert').value,'');
  const sceneDraft=button(panel,'Lichtszene aus 1 Lampe vorbereiten');sceneDraft.onclick();
  assert.deepEqual(all(panel).filter(n=>n.name==='sources'&&n.checked).map(n=>n.value),[lamp]);
  assert.ok(button(panel,'In HA anlegen').hidden);
  assert.deepEqual(calls,[]);
  button(panel,'Zurück zu Verbindungen').onclick();
  assert.equal(doc.focus,button(panel,'Lichtszene aus 1 Lampe vorbereiten'));
  assert.ok(find(panel,n=>n.className==='ps-z-item ps-module-plan').open);
});

test('Präsenzlicht öffnet den bestehenden Pfad und nur bewusst die eigene Regel mit Helfer und Nachtfenster',async()=>{
  const id='automation.night',limit='input_number.dim';
  const start=step('trigger','state',anchor,{from:'off',to:'on',minutes:5});
  const threshold=step('condition','numeric_state',lux,{helper:limit,references:[lux,limit]});
  const time=step('condition','time',null,{after:'22:00:00',before:'06:00:00'});
  const program={...rule('a',start,threshold,time,step('action','light.turn_on',lamp)),managed:true};
  const options={programs:{[id]:program},extra:[[limit,'35',{unit_of_measurement:'lx'}]]};
  for(const enabled of [[id],[]]){
    const {panel,editor,calls,zone,doc}=await mount({...options,enabled});
    const plan=find(panel,n=>n.className==='ps-z-item ps-module-plan');
    const before=structuredClone(zone.programs[0].recipe);
    const path=find(attr(panel,'rule',id),n=>n.className==='ps-path');
    const link=attr(plan,'presencePath',id);
    assert.ok(link);
    assert.match(link.textContent,enabled.length?/Aktiviert/:/Deaktiviert/);
    assert.ok(!button(plan,'Lokales Licht mit Luxgrenze vergleichen'));
    assert.ok(button(panel,'Regel entwerfen & simulieren'));
    assert.ok(!path.open&&!editor.open);
    plan.open=true;link.onclick();
    assert.ok(path.open&&!editor.open);assert.equal(doc.focus,path.querySelector('summary'));
    button(path,'Zurück zu „Module verbinden“').onclick();
    assert.equal(doc.focus,link);assert.ok(!path.open&&plan.open);
    const adjust=attr(plan,'presenceEdit',id);
    if(enabled.length){
      adjust.onclick();
      assert.ok(editor.open);assert.match(words(editor),/Regel anpassen/);
      assert.equal(attr(editor,'ruleHelper','threshold').value,limit);
      const value=label=>find(editor,n=>n.parentElement?.textContent===label).value;
      assert.equal(value('Helligkeit'),lux);
      assert.equal(value('Zustand bleibt bestehen (Minuten, 0 für sofort)'),5);
      assert.equal(value('Tageszeit · ab (optional)'),'22:00');
      assert.equal(value('Bis (ausschließlich)'),'06:00');
    }else assert.ok(!adjust);
    assert.deepEqual(zone.programs[0].recipe,before);
    assert.equal(zone.programs[0].revision,program.revision);
    assert.deepEqual(calls,[]);
  }
});

test('Präsenzlicht erkennt die belegte Regel-ID auch bei anderer Aktion und lässt Abwesenheit separat',async()=>{
  const id='automation.existing';
  for(const entered of [true,false]){
    const start=step('trigger','state',anchor,{from:entered?'off':'on',to:entered?'on':'off',minutes:0});
    const {panel,calls,editor}=await mount({enabled:[id],programs:{[id]:{...rule('b',start,light),managed:true}}});
    const link=attr(panel,'presencePath',id);
    if(entered)assert.match(link.textContent,/Licht aus bei Präsenzbeginn/);
    else assert.ok(!link);
    assert.ok(!attr(panel,'presenceEdit',id));
    assert.equal(!!button(panel,'Lokales Licht mit Luxgrenze vergleichen'),!entered);
    assert.ok(!editor.open);assert.deepEqual(calls,[]);
  }
});

test('Zuordnung am vorhandenen Regelhinweis trennt direkte Labels, Geräte und bestätigte Mehrfachbezüge',async()=>{
  const motion='binary_sensor.motion',shared='light.shared',ruleId='automation.entry',timer='timer.delay';
  const label=label_id=>({label_id,name:label_id});
  for(const view of ['rules','manage']){
    const {panel,zone,calls,editor}=await mount({view,
      extra:[[motion,'on',{device_class:'motion'}],['binary_sensor.other','off',{device_class:'occupancy'},['far','habitus_zone']],
        [shared,'off',{},['room','far']]],
      helperHints:[['nachlauf',timer,ruleId]],
      devices:[{id:'combined',brain_labels:[label('room')]},{id:'other',brain_labels:[label('far')]}],
      automationHints:entities=>{
        const row=entity_id=>entities.find(r=>r.entity_id===entity_id);
        Object.assign(row(motion),{device_id:'combined',brain_labels:[label('room')]});
        Object.assign(row(shared),{device_id:'other',brain_labels:[label('room')]});
        const ref=entity_id=>({entity_id,member_id:'registry:'+row(entity_id).id});
        return [{entity_id:ruleId,member_id:'registry:'+'f'.repeat(32),revision:'a'.repeat(64),state:'off',
          zone_id:'ha-zone-'+entities[0].id,label_id:'room',motion:[ref(motion)],lights:[ref(shared),ref(lamp)]}];
      }});
    const detail=attr(panel,'tagEvidence',ruleId);
    assert.ok(detail&&!detail.open);
    assert.equal(detail.children.length,1);
    detail.open=true;detail.ontoggle();
    assert.match(words(detail),/Melder · Test · binary_sensor.motion · Zonenlabel an Entität und Gerät/);
    assert.match(words(detail),/Lichtziel · Test · light.shared · Zonenlabel an der Entität · Mehrere Zonen · room · far/);
    assert.match(words(detail),/Lichtziel · Test · light.desk · Labelherkunft offen/);
    assert.doesNotMatch(words(detail),/light.far|timer.delay|neue Regel/);
    assert.match(words(detail),/unverändert lassen/);
    assert.match(words(detail),/nicht geprüft/);
    assert.deepEqual(all(panel).filter(n=>n.tag==='a'&&n.attributes.href.includes('more-info-entity-id=')).map(n=>
      n.attributes.href.split('=')[1].split('&')[0]),[ruleId,timer]);
    assert.equal(zone.hints.length,1);assert.equal(zone.programs.length,0);
    assert.deepEqual(calls,[]);assert.ok(!editor.open);
  }
});

test('Ein Gerätebezug allein erzeugt keine Regel und bei fehlenden Daten bleibt die Herkunft offen',async()=>{
  const id='automation.orphan',tag={label_id:'room',name:'room'};
  for(const mode of ['inherited','missing','unknown','empty','withoutHint','retired']){
    const {panel,calls,zone,open}=await mount({devices:[{id:'d1',brain_labels:mode==='missing'?null:mode==='empty'?[]:[tag]}],
      automationHints:entities=>{
        const row=entities.find(e=>e.entity_id===lamp);
        Object.assign(row,{device_id:'d1',brain_labels:mode==='unknown'?null:[]});
        const ref=r=>({entity_id:r.entity_id,member_id:'registry:'+r.id});
        return mode==='withoutHint'?[]:[{kind:'anchor_light',when:'entered',operation:'light.turn_on',entity_id:id,
          zone_id:'ha-zone-'+entities[0].id,label_id:'room',member_id:'registry:'+'f'.repeat(32),
          revision:'a'.repeat(64),state:'on',motion:[ref(entities[0])],lights:[ref(row)]}];
      }});
    const detail=attr(panel,'tagEvidence',id);
    assert.equal(zone.programs.length,0);
    assert.deepEqual(calls,[]);
    if(mode==='withoutHint'){
      assert.ok(!detail);assert.equal(zone.hints.length,0);continue;
    }
    if(mode==='retired'){
      open('light');detail.open=true;detail.ontoggle();
      assert.equal(detail.children.length,1);assert.deepEqual(calls,[]);continue;
    }
    detail.open=true;detail.ontoggle();
    assert.match(words(detail),/Zonenanker · binary_sensor.anchor/);
    if(mode==='inherited')assert.match(words(detail),/Zonenlabel am Gerät/);
    if(mode==='missing')assert.match(words(detail),/Labelherkunft offen/);
    if(mode==='empty'){
      assert.match(words(detail),/Kein Zonenlabel an Entität oder Gerät/);
      assert.doesNotMatch(words(detail),/Labelherkunft offen/);
    }
    if(mode==='unknown')assert.match(words(detail),/Zonenlabel am Gerät · Entitätslabel offen/);
    assert.doesNotMatch(words(detail),/Fehler|entfernen|falsch|fehlt/);
    assert.equal(zone.hints.length,1);
  }
});

test('Die Gerätefamilie vergleicht nur bestätigte lokale Geschwister mit demselben Gerät',async()=>{
  const id='automation.at_desk',source='binary_sensor.near',sibling='sensor.battery';
  const tag={label_id:'room',name:'room'},far={label_id:'far',name:'far'};
  const {panel,calls,zone}=await mount({
    devices:[{id:'desk',name:'Leuchte',brain_labels:[tag]},{id:'desk2',name:'Leuchte',brain_labels:[tag]}],
    extra:[[source,'on',{device_class:'motion'}],[sibling,'on',{},['room','far']],
      ['binary_sensor.other','off',{device_class:'occupancy'},['far','habitus_zone']],
      ['sensor.agrees','on'],['sensor.uncertain','unknown'],['sensor.other','on']],
    automationHints:entities=>{
      const row=id=>entities.find(r=>r.entity_id===id);
      for(const target of [source,lamp,'sensor.agrees'])Object.assign(row(target),{device_id:'desk',brain_labels:[tag]});
      Object.assign(row(sibling),{device_id:'desk',brain_labels:[far]});
      Object.assign(row('sensor.uncertain'),{device_id:'desk'});
      Object.assign(row('light.far'),{device_id:'desk',brain_labels:[far]});
      Object.assign(row('sensor.other'),{device_id:'desk2',brain_labels:[]});
      const ref=entity_id=>({entity_id,member_id:'registry:'+row(entity_id).id});
      return [{entity_id:id,member_id:'registry:'+'f'.repeat(32),revision:'a'.repeat(64),state:'on',
        zone_id:'ha-zone-'+entities[0].id,label_id:'room',motion:[ref(source)],lights:[ref(lamp)]}];
    }});
  const detail=attr(panel,'tagEvidence',id);
  assert.match(words(detail.parentElement),/Mögliche Ergänzung.*Zonenlabel „room“.*an der Regel/);
  detail.open=true;detail.ontoggle();
  assert.equal(all(detail).filter(n=>n.dataset.tagFamily!==undefined).length,1);
  assert.match(words(detail),/Gerät · Leuchte/);
  assert.match(words(detail),/Anders zugeordnet.*sensor\.battery · Zonenlabel am Gerät · Mehrere Zonen · room · far/);
  assert.match(words(detail),/Herkunft offen · 1/);
  assert.doesNotMatch(words(detail),/sensor\.agrees|sensor\.other|light\.far|Fehler|fehlt|entfernen/);
  assert.equal(zone.hints.length,1);assert.equal(zone.programs.length,0);assert.deepEqual(calls,[]);
});

test('Bewusst so lassen bleibt pro Regel oder Helfer reversibel und nur in dieser Ansicht',async()=>{
  const id='automation.at_desk',timer='timer.delay',limit='input_number.lux';
  const options={helperHints:[['nachlauf',timer,id],['lux_grenze_entitaet',limit,id]],
    automationHints:entities=>{
      const ref=r=>({entity_id:r.entity_id,member_id:'registry:'+r.id});
      return [{kind:'anchor_light',when:'entered',operation:'light.turn_on',entity_id:id,
        zone_id:'ha-zone-'+entities[0].id,label_id:'room',member_id:'registry:'+'f'.repeat(32),
        revision:'a'.repeat(64),state:'off',motion:[ref(entities[0])],lights:[ref(entities[1])]}];
    }};
  const {panel,calls,editor,zone,open,host}=await mount(options);
  const tally=()=>find(host,n=>n.className==='ps-tag-open').textContent;
  const toggle=target=>attr(panel,'keepHint',target);
  const before=structuredClone([zone.hints,zone.helperHints]);
  assert.doesNotMatch(words(attr(panel,'tagEvidence',id).parentElement),/Mögliche Ergänzung/);
  const old=toggle(id);
  assert.equal(old.textContent,'Bewusst so lassen');
  old.onclick();
  assert.ok(attr(panel,'hintReview',id).hidden);
  assert.equal(old.textContent,'Erneut prüfen');
  assert.equal(toggle(timer).textContent,'Bewusst so lassen');
  toggle(limit).onclick();
  assert.match(tally(),/1 offen · 2 belassen/);
  open('manage');old.onclick();
  assert.ok(attr(panel,'hintReview',id).hidden);
  assert.ok(attr(panel,'hintReview',limit).hidden);
  assert.ok(!attr(panel,'hintReview',timer).hidden);
  assert.match(words(toggle(limit).parentElement),/Nur in dieser Ansicht/);
  toggle(timer).onclick();
  assert.match(tally(),/0 offen · 3 belassen/);
  toggle(id).onclick();
  open('rules');
  assert.match(words(panel),/1 offen · 2 belassen/);
  assert.ok(!attr(panel,'hintReview',id).hidden);
  assert.ok(attr(panel,'hintReview',limit).hidden);
  assert.deepEqual([zone.hints,zone.helperHints],before);
  assert.equal(zone.programs.length,0);assert.ok(!editor.open);assert.deepEqual(calls,[]);
  const next=await mount(options);
  assert.ok(!attr(next.panel,'hintReview',limit).hidden);
  assert.deepEqual(next.calls,[]);
});

test('Hausweite Begrenzung der Labelziele sichtbar, auch ohne zugeordneten lokalen Treffer',async()=>{
  for(const flag of [true,false,'true']){
    const {panel,zone,calls}=await mount({labelTargetsLimited:flag});
    assert.equal(words(panel).includes('Labelziele im Haus · Ausschnitt auf 256 Einträge begrenzt'),flag===true);
    assert.deepEqual(zone.brainLabelTargets,[]);
    assert.equal(zone.hints.length,0);
    assert.deepEqual(calls,[]);
  }
});
test('Zonenlabel als Aktionsziel nennt nur örtliche Regelbelege ohne neue Mitglieder oder Vorschläge',async()=>{
  const automation='automation.local',revision='b'.repeat(64);
  const target={automation,revision,label_id:'room',service:'light.turn_on'};
  const programs={[automation]:{...rule('b',presence,step('action','light.turn_on',null)),partial:true}};
  const {panel,zone,calls}=await mount({programs,labelTargets:[target,target,
    {...target,label_id:'far',service:'light.turn_off'}, {...target,revision:'a'.repeat(64),service:'light.toggle'}],
    automationHints:entities=>{
      entities.find(row=>row.entity_id===lamp).brain_labels=[{label_id:'room',name:'room'}];
      return [];
    }});
  const section=attr(panel,'zoneLabelTargets','room');
  assert.ok(section);
  assert.equal(section.children.length,1);
  section.open=true;section.ontoggle();
  assert.match(words(section),/1 Regel · Ausschnitt/);
  assert.match(words(section),/automation\.local · light\.turn_on/);
  assert.doesNotMatch(words(section),/light\.turn_off|light\.toggle/);
  assert.equal(zone.hints.length,0);
  assert.equal(zone.programs.length,1);
  assert.deepEqual(calls,[]);
  const open=find(section,n=>n.tag==='button');
  assert.equal((open.attributes['aria-label']??open.textContent).split(automation).length,2);
  open.onclick();
  assert.deepEqual(calls,[['rule',automation]]);
});

test('Der direkte Ankerhinweis ist kein Blueprint, kein Regelpfad und niemals eine neue Zuordnung',async()=>{
  const id='automation.loose_entry';
  for(const kind of ['entered','left','foreign','stale','mixed','conflict','unknown']){
    const {zone,panel,calls}=await mount({automationHints:entities=>{
      const ref=entity_id=>({entity_id,member_id:'registry:'+entities.find(e=>e.entity_id===entity_id).id});
      const hint={kind:'anchor_light',when:kind==='left'?'left':'entered',
        operation:['left','mixed'].includes(kind)?'light.turn_off':'light.turn_on',
        zone_id:'ha-zone-'+entities[0].id,label_id:'room',entity_id:id,
        member_id:'registry:'+'f'.repeat(32),revision:'a'.repeat(64),state:'off',
        motion:[ref(anchor)],lights:[ref(lamp)]};
      if(kind==='foreign')hint.zone_id+='x';
      if(kind==='stale')hint.motion[0].member_id=ref(lamp).member_id;
      if(kind==='unknown')hint.kind='other';
      return kind==='conflict'?[hint,{...hint,revision:'b'.repeat(64)}]:[hint];
    }});
    const positive=['entered','left'].includes(kind);
    assert.equal(zone.hints.length,positive?1:0);
    assert.equal(zone.programs.length,0);assert.equal(calls.length,0);
    if(!positive)continue;
    assert.match(words(panel),kind==='entered'?/Präsenzbeginn → Licht ein/:/Präsenzende → Licht aus/);
    assert.match(words(panel),/automation.loose_entry · Deaktiviert/);
    assert.ok(attr(panel,'reviewTag','rule'));
    assert.ok(!attr(panel,'presenceEdit',id));
    assert.ok(!button(panel,'Präsenzlicht mit Luxgrenze planen'));
  }
});

test('Warum? · Bei einem Licht führen die aktuelle Meldung und der Lauf zum selben vorhandenen Eintrag',async()=>{
  const id='automation.desk',revision='a'.repeat(64);
  const threshold=step('condition','numeric_state',lux,{declared:{role:'threshold',value:40}});
  const {panel,calls,live,editor,doc,change,open}=await mount({lampState:'off',
    programs:{[id]:rule('a',presence,threshold,light)}});
  const why=attr(panel,'lightWhy',lamp);
  assert.ok(why&&!why.parentElement.parentElement.open);
  assert.ok(!find(panel,n=>n.dataset.lightTarget!==undefined||n.dataset.lightCompare!==undefined));
  assert.match(words(why),/Zielmeldung · Aus.*automation.desk.*Auslöser · Zonenpräsenz.*Messung · Test · 0 lx.*Luxgrenze · 40 lx fest/);
  assert.match(words(why),/Kein aktueller Laufbeleg.*Ursache.*offen/);
  const go=attr(panel,'lightRule',id),target=attr(panel,'moduleRule',id);
  go.onclick();assert.ok(target.open);assert.equal(doc.focus,target.querySelector('summary'));
  button(target,'Zurück zum Lichtziel').onclick();assert.equal(doc.focus,go);
  live(new Map([[id,{revision:'c'.repeat(64),started:1000}]]));
  assert.doesNotMatch(words(why),/HA-Start/);
  live(new Map([[id,{revision,started:1000}]]),new Map([[id,{revision,text:'Laufend laut HA'}]]));
  assert.match(words(why),/HA-Start um .*Laufend laut HA · Wirkung offen/);
  live(new Map());change(lamp,'on');
  assert.match(words(why),/Zielmeldung · Ein.*Kein aktueller Laufbeleg/);
  change(lamp,'unavailable',2);assert.match(words(why),/Zielmeldung · Nicht verfügbar/);
  open('light');assert.ok(!why.isConnected);
  change(lamp,'off',3);assert.match(words(why),/Zielmeldung · Nicht verfügbar/);
  assert.ok(!editor.open);assert.deepEqual(calls,[]);
});

test('Warum? · Gleichnamige Lichtziele trennen Messstelle, Grenzwerthelfer und Sperren je Pfad',async()=>{
  const second='light.shelf',other='sensor.second',threshold='input_number.limit',id='automation.both';
  const gate='input_boolean.allow',block='input_boolean.block',unknown='input_boolean.sperre';
  const conditions={device_class:'illuminance',unit_of_measurement:'lx'};
  const limits={min:0,max:500,step:1,unit_of_measurement:'lx'};
  const input=step('condition','numeric_state',lux,{declared:{role:'threshold',helper:threshold},references:[lux,threshold]});
  const program=rule('b',presence,input,step('condition','state',gate),light,
    step('condition','numeric_state',other,{declared:{role:'threshold',value:55}}),
    step('condition','state',block),step('condition','state',unknown),step('action','light.turn_on',second));
  program.edges=[[0,1],[1,2],[2,3],[0,4],[4,5],[5,6],[6,7]];
  program.blueprint_inputs=[gate,block];
  program.blueprint_roles=[{role:'erlauben',entity_id:gate},{role:'sperre',entity_id:block}];
  const {panel,calls,editor,change}=await mount({extra:[[second,'off'],[other,'37',conditions],[threshold,'0',limits],
    [gate,'on'],[block,'off'],[unknown,'on',{friendly_name:'Sperre'}]],programs:{[id]:program}});
  const pick=find(panel,n=>n.dataset.lightTarget!==undefined);
  const select=key=>{pick.value=key;pick.onchange();return attr(panel,'lightWhy',key);};
  const a=select(lamp);
  assert.match(words(a),/Messung · Test · 0 lx.*Luxgrenze · Test · 0 lx.*Freigabe · Test · Ein/);
  assert.doesNotMatch(words(a),/Sperre|37 lx|55 lx/);
  change(lux,'27',1,conditions);change(threshold,'18',1,limits);change(gate,'unavailable',1);
  assert.match(words(a),/Messung · Test · 27 lx.*Luxgrenze · Test · 18 lx.*Freigabe · Test · Nicht verfügbar/);
  change(lux,'unknown',2,conditions);change(threshold,'unavailable',2);
  assert.match(words(a),/Messung · Test · Unbekannt.*Luxgrenze · Test · Nicht verfügbar/);
  const b=select(second);
  assert.match(words(b),/Zielmeldung · Aus.*Messung · Test · 37 lx.*Luxgrenze · 55 lx fest.*Sperre · Test · Aus/);
  assert.doesNotMatch(words(b),/Freigabe|Sperre · Sperre|Luxgrenze · Test/);
  change(lux,'42',3,conditions);assert.doesNotMatch(words(b),/42 lx/);
  assert.match(words(select(lamp)),/Messung · Test · 42 lx/);
  select('light.far');assert.ok(!find(panel,n=>n.dataset.lightWhy));
  assert.ok(!editor.open);assert.deepEqual(calls,[]);
});

test('Warum? · Szenenmitgliedschaft und reine Blueprint-Eingänge liefern keinen direkten Lichtpfad',async()=>{
  const gate='input_boolean.block',programs={
    'automation.scene':rule('a',presence,step('action','scene.turn_on',scene)),
    'automation.input':{revision:'b'.repeat(64),partial:true,managed:false,blueprint_inputs:[lamp,gate],
      blueprint_roles:[{role:'sperre',entity_id:gate}]},
    [scene]:{members:[lamp],partial:false}};
  const {panel,calls,editor}=await mount({programs,extra:[[gate,'on']]});
  const why=attr(panel,'lightWhy',lamp);
  assert.match(words(why),/Zielmeldung · Ein/);
  assert.doesNotMatch(words(why),/Sperre|Auslöser|Luxgrenze|Laufbeleg/);
  assert.match(words(panel),/Szenenbezug/);
  assert.ok(!editor.open);assert.deepEqual(calls,[]);
});
test('Warum? · Zwei Regeln, derselbe Name, eindeutige Pfade und kein übertragener HA-Start',async()=>{
  const first='automation.one',second='automation.two';
  const {panel,live,calls}=await mount({programs:{
    [first]:rule('a',presence,light),[second]:rule('b',presence,step('action','light.turn_on',lamp))}});
  const why=attr(panel,'lightWhy',lamp);
  const sections=why.children.filter(n=>n.tag==='details');
  assert.equal(sections.length,2);
  const one=sections.find(n=>words(n).includes(first)),two=sections.find(n=>words(n).includes(second));
  assert.match(words(one),/→ Licht ausschalten/);assert.match(words(two),/→ Licht einschalten/);
  live(new Map([[first,{revision:'a'.repeat(64),started:1000}]]));
  assert.match(words(one),/HA-Start/);
  assert.doesNotMatch(words(two),/HA-Start/);
  assert.deepEqual(calls,[]);
});

test('Gegenbefehle erfordern denselben Übergang und überlappende HA-Ortszeiten am gleichen Licht',async()=>{
  const a='automation.on',b='automation.off',start={...presence,from:'off',to:'on'};
  const on=step('action','light.turn_on',lamp);
  const at=(after,before)=>step('condition','time',null,{after,before});
  const day=at('18:00','23:00'),eve=at('19:00','22:00');
  for(const [title,t1,t2,positive,trigger=start] of [
    ['parallel',day,eve,true],['gleich',day,day,true],['voll',null,null,true],
    ['Nacht',at('22:00','01:00'),at('00:59:59','05:00'),true],
    ['Berührung',day,at('23:00','00:00'),false],['getrennt',day,at('06:00','09:00'),false],
    ['nur ein Fenster',null,day,true],['unbestimmt',day,at('19:00','19:00'),false],
    ['deaktiviert',day,eve,false],['reguläres Ende',day,eve,false,presence],
    ['andere Dauer',day,eve,false,{...start,declared:{role:'duration',value:7}}],
    ['Ausschnitt',day,eve,false],['gleiche Richtung',day,eve,false],
    ['weitere Bedingung',day,step('condition','numeric_state',lux,{declared:{role:'threshold',value:70}}),false]
  ]){
    const programs={[a]:rule('a',start,...(t1?[t1]:[]),on),
      [b]:rule('b',trigger,...(t2?[t2]:[]),title==='gleiche Richtung'?on:light)};
    if(title==='Ausschnitt')programs[b].partial=true;
    const {panel,editor,calls}=await mount({enabled:title==='deaktiviert'?[a]:[a,b],programs});
    const why=attr(panel,'lightWhy',lamp);
    assert.equal(words(why).includes('Möglicher Gegenbefehl'),positive,title);
    if(positive)assert.match(words(why),/automation.on.*automation.off|automation.off.*automation.on/);
    assert.ok(!editor.open);assert.deepEqual(calls,[]);
  }
});
test('Gegenbefehle vergleichen die Helferbindung, nicht zufällig gleich lange Wartezeiten',async()=>{
  const a='automation.one',b='automation.two',h='input_number.one',j='input_number.two';
  const bound=helper=>({...presence,declared:{role:'duration',helper},references:[anchor,helper]});
  for(const helper of [h,j]){
    const {panel,calls}=await mount({enabled:[a,b],extra:[h,j].map(k=>[k,'5',{unit_of_measurement:'min'}]),
      programs:{[a]:rule('a',bound(h),light),[b]:rule('b',bound(helper),step('action','light.turn_on',lamp))}});
    assert.equal(words(attr(panel,'lightWhy',lamp)).includes('Möglicher Gegenbefehl'),helper===h);
    assert.deepEqual(calls,[]);
  }
});

test('EIN allein lässt den Abschaltweg offen. Skripte und Sonderabschlüsse bleiben zu prüfen',async()=>{
  const a='automation.entry',start={...presence,from:'off',to:'on'};
  const programs={[a]:rule('a',start,step('action','light.turn_on',lamp))};
  const one=await mount({programs,enabled:[a]});
  assert.match(words(attr(one.panel,'lightWhy',lamp)),/Kein direkter Ausschaltweg.*Skripte.*Zonenabschluss/);
  assert.doesNotMatch(words(one.panel),/Ausschaltregel fehlt/);
  const pair=await mount({programs:{...programs,'automation.close':rule('b',presence,light)},enabled:[a,'automation.close']});
  assert.doesNotMatch(words(attr(pair.panel,'lightWhy',lamp)),/Kein direkter Ausschaltweg|Möglicher Gegenbefehl/);
  assert.deepEqual(one.calls.concat(pair.calls),[]);
});

test('Lichtabgleich ist zielbezogen und unterscheidet vorhandene, unklare und freie lokale Pfade',async()=>{
  const second='light.shelf',third='light.spot',r='automation.first',s='automation.via';
  const start=step('trigger','state',anchor,{from:'off',to:'on',minutes:0});
  const on=step('action','light.turn_on',lamp);
  const programs={[r]:{...rule('a',start,on),managed:true},[s]:rule('b',start,step('action','scene.turn_on',scene)),
    [scene]:{members:[third],partial:false}};
  const {panel,editor,doc,calls}=await mount({extra:[[second,'off'],[third,'on']],enabled:[r],programs});
  const pick=find(panel,n=>n.dataset.lightTarget!==undefined);
  const details=find(panel,n=>n.dataset.lightReview!==undefined);
  assert.ok(pick&&details);details.open=true;
  assert.equal(pick.value,'');
  const select=value=>{pick.value=value;pick.onchange();};
  const compare=()=>find(details,n=>n.dataset.lightCompare!==undefined);
  select(lamp);
  assert.match(words(details),/Präsenzbeginn → Licht ein · Aktiviert/);
  assert.ok(!compare());assert.ok(!editor.open);
  const go=attr(details,'lightRule',r);go.onclick();
  assert.ok(attr(panel,'moduleRule',r).open);
  assert.equal(doc.focus,attr(panel,'moduleRule',r).querySelector('summary'));
  const back=button(attr(panel,'moduleRule',r),'Zurück zum Lichtziel');
  details.open=false;back.onclick();
  assert.equal(doc.focus,go);assert.ok(details.open&&back.hidden);
  go.onclick();assert.ok(!back.hidden);
  select(third);
  assert.ok(back.hidden);
  assert.match(words(details),/Szenenbezug/);
  assert.doesNotMatch(words(details),/Präsenzbeginn → Licht ein · Aktiviert/);
  assert.ok(!compare());
  select(second);const old=compare();assert.ok(old);assert.ok(!editor.open);
  select(lamp);old.onclick();assert.ok(!editor.open);
  select('light.far');assert.ok(!compare());
  select(second);compare().onclick();assert.ok(editor.open);
  assert.equal(find(editor,n=>n.parentElement?.textContent==='Helligkeit').value,lux);
  assert.deepEqual(calls,[]);
});

test('Gemeinsames Licht und Hinweis gelten je Zone und führen nicht zur Doppelanlage',async()=>{
  const shared='light.room',other='binary_sensor.second';
  const {panel,editor,calls,zone}=await mount({extra:[
    [other,'on',{device_class:'occupancy'},['far','habitus_zone']],
    [shared,'off',{},['room','far']]
  ],automationHints:entities=>{
    const ref=entity_id=>({entity_id,member_id:'registry:'+entities.find(e=>e.entity_id===entity_id).id});
    return [{kind:'anchor_light',when:'entered',operation:'light.turn_on',
      zone_id:'ha-zone-'+entities[0].id,label_id:'room',entity_id:'automation.entry',
      member_id:'registry:'+'f'.repeat(32),revision:'a'.repeat(64),state:'on',
      motion:[ref(anchor)],lights:[ref(lamp)]}];
  }});
  assert.equal(zone.scope.anchor,anchor);
  const box=find(panel,n=>n.dataset.lightReview!==undefined);
  const pick=find(box,n=>n.dataset.lightTarget!==undefined);
  for(const id of [lamp,shared,lamp]){
    pick.value=id;pick.onchange();
    assert.equal(/Mehrere Zonen/.test(words(box)),id===shared);
    assert.equal(/Zonenlabel prüfen · automation.entry/.test(words(box)),id===lamp);
    assert.ok(!find(box,n=>n.dataset.lightCompare!==undefined));
  }
  assert.ok(!editor.open);assert.deepEqual(calls,[]);
});

test('Lichtbezug, Richtung und Zustand bleiben getrennt, unvollständige Prüfungen sperren die Vorwahl',async()=>{
  const second='light.shelf',id='automation.stock';
  const action=step('action','light.turn_on',lamp);
  const trigger=step('trigger','state',anchor);
  for(const mode of ['unknown','foreign','partial','other','hints','two']){
    let a=mode==='unknown'?trigger:{...trigger,from:'off',to:'on'};
    const p=rule('a',a,action);
    const programs={[id]:mode==='partial'?{...p,partial:true}:p};
    if(mode==='two')programs['automation.other']=rule('b',a,action);
    const {panel,editor,calls}=await mount({extra:[[second,'off']],programs,hints:mode==='hints',incomplete:mode==='other'});
    const target=find(panel,n=>n.dataset.lightTarget!==undefined);
    const box=find(panel,n=>n.dataset.lightReview!==undefined);
    target.value=lamp;target.onchange();
    assert.ok(!find(box,n=>n.dataset.lightCompare!==undefined));
    if(mode==='unknown')assert.doesNotMatch(words(box),/Präsenzbeginn → Licht ein/);
    if(mode==='two')assert.match(words(box),/Mehrere Regeln/);
    if(mode==='foreign')assert.match(words(box),/Präsenzbeginn → Licht ein · Deaktiviert/);
    if(mode==='partial')assert.match(words(box),/Ausschnitt|unvollständig/);
    target.value=second;target.onchange();
    if(['partial','other','hints'].includes(mode)){
      assert.ok(!find(box,n=>n.dataset.lightCompare!==undefined));
      assert.match(words(box),/unvollständig/);
    }
    assert.deepEqual(calls,[]);assert.ok(!editor.open);
  }
});

test('Eine lokale Regel- und Helfersuche lässt den Weg zur gefilterten Folgeregel offen',async()=>{
  const helper='input_boolean.ready',motion='binary_sensor.pir';
  const programs={
    'automation.source':rule('a',step('trigger','state',motion),step('action','input_boolean.turn_on',helper)),
    'automation.lamp':rule('b',step('trigger','state',helper),step('condition','numeric_state',lux),light)
  };
  for(const rev of ['c','d','e','f'])programs['automation.other_'+rev]=rule(rev,presence,light);
  const {panel,doc,calls}=await mount({programs,extra:[[motion,'on',{device_class:'motion'}],[helper]]});
  const plan=find(panel,n=>n.className==='ps-z-item ps-module-plan');
  plan.open=true;
  const input=find(plan,n=>n.type==='search');
  const visible=()=>all(plan).filter(n=>n.dataset.moduleRule&&!n.hidden).map(n=>n.dataset.moduleRule);
  assert.ok(input);assert.equal(visible().length,6);
  input.value='INPUT_BOOLEAN.ready';input.oninput();
  assert.deepEqual(visible().sort(),['automation.lamp','automation.source']);
  input.value='  PIR   Ready  ';input.oninput();
  assert.deepEqual(visible(),['automation.source']);
  const source=attr(plan,'moduleRule','automation.source'),target=attr(plan,'moduleRule','automation.lamp');
  source.open=true;
  attr(source,'nextRule','automation.lamp').onclick();
  assert.equal(input.value,'');assert.equal(visible().length,6);
  assert.ok(target.open&&source.open);
  assert.equal(doc.focus,target.querySelector('summary'));
  input.value='kein-treffer';input.oninput();assert.deepEqual(visible(),[]);
  assert.match(words(plan),/Keine Treffer im Modulplan/);
  input.value='';input.oninput();assert.ok(source.open&&target.open);
  assert.deepEqual(calls,[]);
});

test('Mehrere gleichnamige Lichtziele behalten eigene Regeln, Luxquellen und Grenzhelfer',async()=>{
  const a='automation.one',b='automation.two',second='light.shelf',otherLux='sensor.outside';
  const h1='input_number.inside',h2='input_number.outside';
  const make=(rev,sensor,limit,target)=>({...rule(rev,
    step('trigger','state',anchor,{from:'off',to:'on',minutes:0}),
    step('condition','numeric_state',sensor,{helper:limit,references:[sensor,limit]}),
    step('action','light.turn_on',target)),managed:true});
  for(const [selected,target,helper] of [[a,lamp,h1],[b,second,h2]]){
    const {panel,editor,calls,doc}=await mount({enabled:[a,b],programs:{
      [b]:make('b',otherLux,h2,second),[a]:make('a',lux,h1,lamp)},
      extra:[[second,'off'],[otherLux,'12',{device_class:'illuminance',unit_of_measurement:'lx'}],
        [h1,'35',{unit_of_measurement:'lx'}],[h2,'45',{unit_of_measurement:'lx'}]]});
    const plan=find(panel,n=>n.className==='ps-z-item ps-module-plan');
    plan.open=true;
    assert.equal(all(plan).filter(n=>n.dataset.presencePath).length,2);
    assert.ok(!button(plan,'Lokales Licht mit Luxgrenze vergleichen'));
    const entry=attr(plan,'moduleRule',selected);
    entry.open=true;
    const link=attr(entry,'presencePath',selected);
    assert.ok(link.textContent.includes(target));
    assert.ok(!button(entry,'Zum Regelpfad'));
    link.onclick();
    const path=find(attr(panel,'rule',selected),n=>n.className==='ps-path');
    assert.equal(doc.focus,path.querySelector('summary'));
    button(path,'Zurück zu „Module verbinden“').onclick();
    assert.equal(doc.focus,link);
    attr(entry,'presenceEdit',selected).onclick();
    assert.ok(editor.open);
    assert.equal(attr(editor,'ruleHelper','threshold').value,helper);
    assert.deepEqual(calls,[]);
  }
});

test('Eine bestehende Regel ohne Luxsensor hat ein Ziel, aber keine automatische Lux-Vorwahl',async()=>{
  const id='automation.room';
  const start=step('trigger','state',anchor,{from:'off',to:'on',minutes:0});
  const {panel}=await mount({sensor:null,enabled:[id],programs:{[id]:{...rule('a',start,
    step('action','light.turn_on',lamp)),managed:true}}});
  assert.ok(attr(panel,'presencePath',id));
  assert.ok(attr(panel,'presenceEdit',id));
  assert.ok(!button(panel,'Lokales Licht mit Luxgrenze vergleichen'));
});

test('Präsenzlicht trennt Fremdregel, unklare Richtung, Szenenbezug und veraltete Zuordnung',async()=>{
  const id='automation.native',delay='input_number.delay';
  const on=step('action','light.turn_on',lamp);
  const start=step('trigger','state',anchor,{from:'off',to:'on',declared:{role:'duration',helper:delay},
    references:[anchor,delay]});
  const threshold=step('condition','numeric_state',lux,{declared:{role:'threshold',value:35}});
  const options={extra:[[delay,'5',{unit_of_measurement:'min'}]],programs:{
    [id]:rule('a',start,threshold,on),'automation.unknown':rule('b',presence,threshold,on),
    'automation.leave':rule('c',{...start,from:'on',to:'off'},threshold,on),
    'automation.scene':rule('d',start,step('action','scene.turn_on',scene)),[scene]:{members:[lamp],partial:false}}};
  const {panel,editor,doc,calls,zone}=await mount(options);
  const plan=find(panel,n=>n.className==='ps-z-item ps-module-plan');
  const link=attr(plan,'presencePath',id);
  assert.ok(link);assert.equal(all(plan).filter(n=>n.dataset.presencePath).length,1);
  assert.ok(!attr(plan,'presenceEdit',id));
  assert.ok(button(plan,'Lokales Licht mit Luxgrenze vergleichen'));
  link.onclick();
  const path=find(attr(panel,'rule',id),n=>n.className==='ps-path');
  assert.equal(doc.focus,path.querySelector('summary'));assert.ok(!editor.open);
  button(path,'Zurück zu „Module verbinden“').onclick();
  zone.programs.find(p=>p.row.entity_id===id).graph.rule_revision='f'.repeat(64);
  link.onclick();assert.ok(!path.open&&!editor.open);assert.deepEqual(calls,[]);
});

test('Kein eindeutiges Angebot aus fehlenden, fremden, unvollständigen oder belegten Quellen',async()=>{
  for(const options of [{sensor:null},{sensor:'unavailable'},{lampState:'unknown'},{incomplete:true},{hints:true},
    {extra:[['sensor.other','90',{device_class:'illuminance',unit_of_measurement:'lx'}]]},
    {programs:{'automation.disabled':rule('a',presence,light)}}]){
    const {panel}=await mount(options);
    assert.ok(!button(panel,'Präsenzlicht mit Luxgrenze planen'));
  }
  for(const options of [{lampState:'unknown'},{incomplete:true},{hints:true},{programs:{[scene]:{members:[lamp],partial:false}}}]){
    const {panel}=await mount(options);
    assert.ok(!button(panel,'Lichtszene aus 1 Lampe vorbereiten'));
  }
});

test('Regelvergleich warnt auch vor vorhandener Szenenverknüpfung, ohne das Ziel doppelt zu zählen',async()=>{
  for(const direct of [false,true]){
    const {panel,editor,calls}=await mount({view:'light',programs:{[scene]:{members:[lamp],partial:false},
      'automation.linked':rule('d',presence,step('action','scene.turn_on',scene),...(direct?[light]:[]))}});
    button(panel,'Regel entwerfen').onclick();
    const box=find(editor,n=>n.className==='ps-rule-existing');
    assert.match(words(box),/über Szene · scene.late/);
    assert.equal((words(box).match(/automation\.linked/g)??[]).length,1);assert.deepEqual(calls,[]);
  }
});

test('Unvollständige Hausprüfung lässt lokale manuelle Entwürfe zu, meldet keine Lücke',async()=>{
  const {panel,editor,calls}=await mount({hints:true,programs:{'automation.old':rule('a',presence,light)}});
  assert.doesNotMatch(words(panel),/Keine direkt verknüpfte Regel/);
  button(panel,'Lokales Licht mit Luxgrenze vergleichen').onclick();
  assert.ok(editor.open);assert.match(words(editor),/Vergleich unvollständig/);
  assert.match(words(editor),/automation.old/);
  button(panel,'1 Lampe für Szenenvorlage auswählen').onclick();
  assert.match(words(panel),/Weitere Szenen/);
  assert.deepEqual(all(panel).filter(n=>n.name==='sources'&&n.checked).map(n=>n.value),[lamp]);
  assert.ok(button(panel,'In HA anlegen').hidden);
  assert.deepEqual(calls,[]);
});

test('Namensvorschlag und fehlendes Helferlabel folgen nur der exakt zugehörigen Regel',async()=>{
  const a='automation.first',b='automation.second',timer='timer.aux';
  const {panel,calls,editor}=await mount({programs:{
    [a]:{...rule('a',{...presence,minutes:5},light),managed:true},
    [b]:rule('b',presence,step('action','light.toggle',lamp))
  },helperHints:[['nachlauf',timer,b]]});
  const named=attr(panel,'ruleSuggestions',a),tag=attr(panel,'ruleSuggestions',b);
  assert.ok(named&&tag);
  assert.match(words(named),/Namensvorschlag für automation.first.*room.*Präsenz endet.*light.desk/);
  assert.doesNotMatch(words(named),/timer.aux/);
  assert.match(words(tag),/Nachlauftimer.*timer.aux.*Label/);
  assert.match(words(tag),/Schaltziele/);
  assert.doesNotMatch(words(tag),/Namensvorschlag/);
  assert.deepEqual(calls,[]);assert.ok(!editor.open);
});

test('Ein Helfer, mehrere Rollen: ein Label-Link, eindeutige Regelherkunft und Prüfung statt doppelter Anlage',async()=>{
  const a='automation.sun',b='automation.moon',gate='input_boolean.gate',limit='input_number.upper';
  const {panel,open,doc,calls}=await mount({programs:{[a]:rule('a',presence,light),[b]:rule('b',presence,light)},
    helperHints:[['erlauben',gate,a],['sperre',gate,b],['maximalnachlauf',limit,a],['maximalnachlauf',limit,b]]});
  const links=all(panel).filter(n=>n.tag==='a').map(n=>n.attributes.href);
  assert.equal(links.length,2);
  for(const id of [gate,limit])assert.equal(links.filter(s=>s.includes(id)).length,1);
  assert.match(words(panel),/Unterschiedliche Rollen/);
  assert.match(words(panel),/Freigabe.*automation.sun.*Sperre.*automation.moon/);
  assert.match(words(panel),/Maximaler Nachlauf.*automation.sun.*automation.moon/);
  assert.ok(!button(panel,'Dauer als Helfer vorbereiten'));
  open('presence');button(panel,'Maximaler Nachlauf · 1').onclick();
  assert.equal(doc.focus.textContent,'Maximaler Nachlauf · '+limit);
  open('light');button(panel,'Sperre · 1').onclick();
  assert.equal(doc.focus.textContent,'Sperre · '+gate);
  assert.deepEqual(calls,[]);
});

test('Offene Helferlabels bleiben neben einem manuellen Lichtvergleich sichtbar, ohne Lückenmeldung',async()=>{
  const id='automation.sun',gate='input_boolean.gate';
  const {panel,editor,calls}=await mount({programs:{[id]:rule('a',presence,light)},
    helperHints:[['erlauben',gate,id]]});
  assert.ok(!button(panel,'Präsenzlicht mit Luxgrenze planen'));
  assert.match(words(panel),/Zuerst die vorgeschlagenen Zuordnungen prüfen/);
  button(panel,'Lokales Licht mit Luxgrenze vergleichen').onclick();
  assert.match(words(editor),/automation.sun/);
  button(panel,'1 Lampe für Szenenvorlage auswählen').onclick();
  assert.match(words(panel),/Weitere Szenen/);
  assert.deepEqual(calls,[]);
});

test('SoundCloud über zentrale Steuerung ist auch ohne lokalen Player sichtbar, aber kein zweites Musikziel',async()=>{
  const id='automation.music',gate='input_boolean.gate';
  for(const parallel of [false,true]){
    const {panel,open,editor,calls}=await mount({extra:[[gate],...(parallel?[['script.local']]:[])],
      programs:{[id]:rule('a',step('trigger','state',anchor),step('action','script',null,
        {media_source:'SoundCloud',media_via:'controller',media_intent:'ein',references:[anchor,gate]}))}});
    const plan=attr(panel,'moduleRule',id);
    assert.match(words(panel),/Skript- oder Szenenbezug: 1/);
    assert.match(words(plan),/Präsenz → SoundCloud/);
    assert.match(words(plan),/Zentrale Steuerung · ein/);
    assert.match(words(plan),/Eingänge: binary_sensor.anchor, input_boolean.gate/);
    button(panel,'SoundCloud · 1').onclick();
    assert.ok(attr(panel,'rule',id));
    assert.match(words(attr(panel,'rule',id)),/SoundCloud-Eingang · Test/);
    assert.match(words(panel),/Keine lokale Wiedergabemeldung/);
    assert.doesNotMatch(words(panel),/aktuelle Wiedergabe steht beim Player/);
    open('light');button(panel,'Regel entwerfen').onclick();
    assert.match(words(editor),/Zentrale SoundCloud-Steuerung in dieser Zone: automation.music \(deaktiviert\)/);
    assert.match(words(editor),/Kein zusätzliches Musikskript im Entwurf/);
    const select=find(editor,n=>n.tag==='select'&&n.parentElement.textContent==='Parallel zum Einschalten des Lichts');
    if(parallel){
      assert.deepEqual(select.children.map(n=>n.value),['','script.local']);
      assert.equal(select.value,'');select.value='script.local';
      find(editor,n=>n.tag==='fieldset').onchange();
      assert.match(words(editor),/Zusätzlichen Skriptstart auf Doppelsteuerung prüfen/);
    }else assert.equal(select,undefined);
    assert.deepEqual(calls,[]);
  }
});

test('Tageszeit nimmt denselben HA-Sonnenstand samt Versatz wie der Modulplan, ohne Annahme eines Laufs',async()=>{
  const solar=step('condition','sun',null,{after:'sunset',after_offset:'-00:30:00'});
  const id='automation.sun',caption='HA-Sonnenstand · Nach Sonnenuntergang −00:30:00';
  const {panel,calls}=await mount({programs:{[id]:rule('a',step('trigger','state',anchor),solar,light)}});
  const plan=attr(panel,'moduleRule',id);
  assert.ok(words(plan).includes(caption));
  assert.match(words(plan),/Präsenz → Tageszeit → Licht/);
  button(panel,'Tageszeit · 1').onclick();
  assert.equal(panel.dataset.active,'time');
  assert.ok(words(attr(panel,'rule',id)).includes(caption));
  assert.doesNotMatch(words(panel),/Laufend laut HA/);
  assert.deepEqual(calls,[]);
});

test('Feste Auslöserdauer als Helferentwurf ±1/2, kein Schreiben und kein Ändern der Bestandsregel',async()=>{
  const {panel,calls,zone}=await mount({programs:{'automation.light':rule('f',presence,light)}});
  button(panel,'Dauer als Helfer vorbereiten').onclick();
  const field=find(panel,n=>n.name==='value');
  assert.equal(field.value,'5');
  for(const [delta,n] of [['−2',3],['−1',4],['+1',6],['+2',7]]){
    button(panel,delta+' min → '+n+' min').onclick();
    assert.equal(field.value,String(n));assert.equal(zone.programs[0].parameters[0].value,5);
    assert.ok(button(panel,'In HA anlegen').disabled);
  }
  assert.deepEqual(calls,[]);
});

test('Blueprint-Bestand · Rollen, laufende Regel und maximaler Nachlauf sind drei verschiedene Belege',async()=>{
  const gate='input_boolean.gate',limit='input_number.upper',id='automation.path';
  const roles=[{role:'erlauben',entity_id:gate},{role:'maximalnachlauf',entity_id:limit}];
  const revision='d'.repeat(64);
  const {panel,calls,live,open,zone}=await mount({extra:[[gate],[limit,'5',{unit_of_measurement:'min',min:1,max:10,step:2}]],
    programs:{[id]:{partial:true,revision,managed:false,blueprint_inputs:[gate,limit,lamp],blueprint_roles:roles}},hints:true});
  const plan=attr(panel,'moduleRule',id);
  assert.match(words(plan),/Freigabe · input_boolean.gate/);
  assert.match(words(plan),/Maximaler Nachlauf · input_number.upper/);
  assert.doesNotMatch(words(plan),/Auslöserdauer|Laufend laut HA/);
  live(new Map(),new Map([[id,{revision,text:'Laufend laut HA'}]]));
  assert.match(words(plan),/Laufend laut HA/);
  live(new Map());assert.doesNotMatch(words(plan),/Laufend laut HA/);
  open('presence');
  const editor=attr(panel,'ruleHelperId',limit);
  assert.match(words(editor),/Obergrenze/);
  assert.doesNotMatch(words(editor),/Auslöserdauer/);
  assert.ok(button(editor,'+1 min → Schrittweite passt nicht').disabled);
  button(editor,'+2 min → 7 min').onclick();
  assert.equal(find(editor,n=>n.tag==='input').value,'7');
  assert.deepEqual(calls,[]);
  zone.programs[0].startRevision='b'.repeat(64);
  open('rules');
  assert.doesNotMatch(words(panel),/Maximaler Nachlauf · input_number.upper|Obergrenze/);
});

test('Direkte Karten wechseln mit HA; keine alten Lautstärken, keine Befehle durch Aktualisierung',async()=>{
  const player='media_player.local',helper='input_boolean.ready';
  const {panel,open,row,change,calls}=await mount({view:'mood',extra:[
    [player,'playing',{supported_features:16389,volume_level:0.3}],[helper],['switch.table'],['binary_sensor.near','off',{device_class:'motion'}]
  ]});
  const card=id=>attr(panel,'directMember',row(id).member_id);
  const volume=attr(card(player),'directPart','volume');
  assert.equal(attr(card(player),'directPart','switch').textContent,'Pause');
  change(player,'paused');
  assert.equal(attr(card(player),'directPart','switch').textContent,'Fortsetzen');
  assert.ok(volume.disabled||!volume.isConnected);volume.onclick();assert.deepEqual(calls,[]);
  for(const [tab,id] of [['light','switch.table'],['switches',helper],['presence','binary_sensor.near']]){
    open(tab);change(id,'on');
    assert.equal(find(card(id),n=>n.className==='ps-z-value').textContent,'on');
    if(tab==='presence')continue;
    const toggle=attr(card(id),'directPart','switch');
    assert.equal(toggle.textContent,'Ausschalten');change(id,'unavailable',2);
    assert.ok(toggle.hidden);toggle.onclick();assert.deepEqual(calls,[]);
  }
});


test('Fester Regelwert · Anlage kehrt zu genau einem unveränderten Regelpfad und zum neuen Helfer zurück',async()=>{
  const id='automation.evening',helper='input_number.delay';
  const programs={[id]:rule('a',presence,light),'automation.other':rule('b',presence,light)};
  const origin=await mount({programs});
  const take=origin.edit.fixedHandoff(origin.rules.find(r=>r.id===id),'duration');
  const member='registry:'+'7'.padStart(32,'0');
  const created={status:'helper_created',kind:'duration',entity_id:helper,member_id:member};
  assert.equal(take({...created,kind:'threshold'}),undefined);
  assert.equal(take({...created,status:'helper_preview'}),undefined);
  const draft=take(created);
  assert.ok(draft);assert.deepEqual(origin.calls,[]);
  const settings={unit_of_measurement:'min',min:0,max:1440,step:1};
  const options={view:'manage',programs,draft,added:[[helper,'7',settings]]};
  const next=await mount(options);
  const box=attr(next.panel,'fixedReturn',id);
  assert.ok(box);
  assert.match(words(box),/Dauer · 5 min fest/);
  assert.match(words(box),/input_number\.delay/);
  assert.match(words(box),/nicht verknüpft/);
  assert.equal(next.rules.find(r=>r.id===id).state,'off');
  assert.deepEqual(next.calls,[]);
  button(box,'Zum angelegten Helfer').onclick();
  button(box,'Zur bestehenden Regel').onclick();
  assert.deepEqual(next.calls,[['member',member],['rule',id]]);
  for(const overrides of [
    {scope:'b'}, {added:[]}, {added:[[helper,'7',{...settings,unit_of_measurement:'lx'}]]},
    {added:[['input_boolean.another'],...options.added]},
    {programs:{...programs,[id]:rule('c',presence,light)}},
    {programs:{...programs,[id]:rule('a',{...presence,declared:{role:'duration',value:6}},light)}},
    {programs:{...programs,[id]:{...programs[id],partial:true}}}
  ]){
    const other=await mount({...options,...overrides});
    assert.ok(!attr(other.panel,'fixedReturn',id));
    assert.deepEqual(other.calls,[]);
  }
  origin.expire();
  assert.equal(take(created),undefined);
});

test('Lichtziel trennt Dimmvorgabe, Lampenmeldung und Lux auch bei gleichnamigen Zielen und Helfern',async()=>{
  const shelf='light.shelf',helper='input_number.scene',other='input_number.room';
  const range={unit_of_measurement:'%',min:0,max:100,step:1};
  const start=step('trigger','state',anchor,{from:'off',to:'on',minutes:0});
  const threshold=step('condition','numeric_state',lux,{declared:{role:'threshold',value:40}});
  const fixed=step('action','light.turn_on',lamp,{declared:{role:'brightness',value:60}});
  const bound=step('action','light.turn_on',shelf,{helper,references:[shelf,helper]});
  const {panel,editor,calls,change}=await mount({
    extra:[[shelf,'off'],[helper,'35',range],[other,'80',range]],
    programs:{'automation.first':rule('a',start,threshold,fixed),
      'automation.second':{...rule('b',start,bound),managed:true}}});
  const pick=find(panel,n=>n.dataset.lightTarget!==undefined);
  const select=id=>{pick.value=id;pick.onchange();return attr(panel,'lightWhy',id);};
  const a=select(lamp);
  assert.match(words(a),/Dimmvorgabe · 60 % fest/);
  assert.match(words(a),/Messung · Test · 0 lx/);
  assert.doesNotMatch(words(a),/Dimmwert|35 %|80 %/);
  change(lamp,'on',1,{brightness:42});
  assert.match(words(a),/Zielmeldung · Ein · Dimmwert 16 %.*Dimmvorgabe · 60 % fest/);
  const b=select(shelf);
  assert.match(words(b),/Zielmeldung · Aus.*Dimmvorgabe · Test · input_number\.scene · 35 %/);
  assert.doesNotMatch(words(b),/Dimmwert|16 %|60 %|80 %|0 lx/);
  change(shelf,'on',1,{brightness:0});change(helper,'55',2,range);
  change(helper,'71',1,range);change(other,'88',3,range);
  assert.match(words(b),/Dimmwert 0 %.*input_number\.scene · 55 %/);
  assert.doesNotMatch(words(b),/71 %|88 %/);
  change(helper,'unavailable',3);change(shelf,'on',2,{brightness:255});
  assert.match(words(b),/Dimmwert 100 %.*input_number\.scene · Nicht verfügbar/);
  assert.doesNotMatch(words(b),/35 %|55 %/);
  change(shelf,'off',3);assert.doesNotMatch(words(b),/Dimmwert/);
  assert.match(words(select(lamp)),/Dimmwert 16 %.*Dimmvorgabe · 60 % fest/);
  assert.deepEqual(calls,[]);assert.ok(!editor.open);
});

test('Dimmvorgabe bleibt am genauen Aktionsschritt. Keine Prozentzuordnung aus Namen, falscher Einheit oder veralteter Revision',async()=>{
  const helper='input_number.brightness',id='automation.test';
  const on=step('action','light.turn_on',lamp,{helper,references:[lamp,helper]});
  const start=step('trigger','state',anchor,{from:'off',to:'on',minutes:0});
  const extra=[[helper,'50',{unit_of_measurement:'lx',min:0,max:100,step:1}]];
  const {panel,calls,rules,open}=await mount({extra,programs:{[id]:{...rule('a',start,on),managed:true}}});
  const why=()=>words(attr(panel,'lightWhy',lamp));
  assert.match(why(),/Dimmvorgabe · Test · input_number\.brightness · Unbekannt/);
  assert.doesNotMatch(why(),/50 %|50 lx/);
  open('light');rules[0].revision='b'.repeat(64);open('rules');
  assert.doesNotMatch(why(),/Dimmvorgabe/);
  const bare=await mount({extra:[[helper,'70',{unit_of_measurement:'%'}]],
    programs:{[id]:rule('b',start,step('action','light.turn_on',lamp))}});
  assert.doesNotMatch(words(attr(bare.panel,'lightWhy',lamp)),/Dimmvorgabe|70 %/);
  assert.deepEqual([...calls,...bare.calls],[]);
});

test('Zwei Zweige derselben Regel zeigen nur die Dimmvorgabe des gewählten Ziels',async()=>{
  const peer='light.shelf';
  const action=(id,value)=>step('action','light.turn_on',id,{declared:{role:'brightness',value}});
  const program=rule('c',presence,action(lamp,50),action(peer,75));
  program.edges=[[0,1],[0,2]];
  const {panel,calls}=await mount({extra:[[peer,'off']],programs:{'automation.duo':program}});
  const pick=find(panel,n=>n.dataset.lightTarget!==undefined);
  for(const [id,want] of [[lamp,50],[peer,75],[lamp,50]]){
    pick.value=id;pick.onchange();
    const lines=all(attr(panel,'lightWhy',id)).filter(n=>n.textContent.startsWith('Dimmvorgabe'));
    assert.deepEqual(lines.map(n=>n.textContent),['Dimmvorgabe · '+want+' % fest']);
  }
  assert.deepEqual(calls,[]);
});

test('Sammelpräsenz bleibt ein eigener Auslöser in der Lichtprüfung',async()=>{
  const g='binary_sensor.group_one',h='binary_sensor.group_two',a='automation.entry',b='automation.block';
  const extra=[g,h].map(id=>[id,'off',{device_class:'occupancy',friendly_name:'Melder'}]);
  const build=(rev,source,op)=>({...rule(rev,
    step('trigger','state',source,{from:'off',to:'on',minutes:2}),
    step('action',op,lamp)),managed:true});
  for(const [source,conflict] of [[g,true],[h,false],[anchor,false]]){
    const {panel,calls}=await mount({extra,sensorGroups:[[g],[h]],enabled:[a,b],
      programs:{[a]:build('a',g,'light.turn_on'),[b]:build('b',source,'light.turn_off')}});
    const why=attr(panel,'lightWhy',lamp);
    assert.match(words(panel),/Präsenzbeginn → Licht ein · Sammelpräsenz · Melder.*group_one/);
    assert.match(words(panel),/Präsenzbeginn → Licht aus/);
    assert.equal(words(why).includes('Möglicher Gegenbefehl'),conflict,source);
    assert.deepEqual(calls,[]);
  }
  for(const sensorGroups of [[],[[g,2,'far']],[[g],[g]]]){
    const {panel,calls}=await mount({extra,sensorGroups,enabled:[a],programs:{[a]:build('a',g,'light.turn_on')}});
    assert.doesNotMatch(words(panel),/Präsenzbeginn → Licht ein/);
    assert.match(words(panel),/Lichtbezug · Funktion offen/);
    assert.deepEqual(calls,[]);
  }
});

test('Zwei lokale Ziele desselben AUS-Schritts sind kein Zonenabschluss',async()=>{
  const b='light.small',extra=[[b,'on',{friendly_name:'Leselicht'}]];
  const a='automation.both',both=step('action','light.turn_off',null,{references:[lamp,b]});
  const {panel,calls}=await mount({extra,enabled:[a],programs:{[a]:rule('a',presence,both)}});
  const pick=find(panel,n=>n.dataset.lightTarget!==undefined);
  pick.value=lamp;pick.onchange();
  const why=attr(panel,'lightWhy',lamp);
  assert.match(words(why),/Gemeinsames Aus · 2 Leuchten.*Leselicht/);
  assert.doesNotMatch(words(why),/Gesamtabschluss|Zone beenden|kein direkter Ausschaltweg/i);
  assert.deepEqual(calls,[]);
});

test('Modulsprünge zählen bewusst belassene Zuordnungen und wählen die erste offene derselben Rolle',async()=>{
  const ids=['automation.first','automation.second'],timers=['timer.first','timer.second'];
  const {panel,open,doc,calls,editor,host}=await mount({
    helperHints:ids.map((id,i)=>['nachlauf',timers[i],id]),
    automationHints:entities=>ids.map((id,i)=>{
      const ref=r=>({entity_id:r.entity_id,member_id:'registry:'+r.id});
      return {kind:'anchor_light',when:'entered',operation:'light.turn_on',entity_id:id,
        zone_id:'ha-zone-'+entities[0].id,label_id:'room',member_id:'registry:'+(i?'e':'f').repeat(32),
        revision:'a'.repeat(64),state:'off',motion:[ref(entities[0])],lights:[ref(entities[1])]};
    })});
  const toggle=id=>attr(panel,'keepHint',id);
  const info=()=>find(panel,n=>n.className==='ps-module-hints');
  const jump=title=>find(info(),n=>n.tag==='button'&&n.textContent.startsWith(title));
  const total=()=>find(host,n=>n.className==='ps-tag-open').textContent;
  const plan=()=>find(panel,n=>n.className==='ps-z-item ps-module-plan');
  for(const [targets,moduleName,role,title,back] of [
    [ids,'light','rule','Präsenz und Licht','Licht & Schalter'],
    [timers,'presence','nachlauf','Nachlauftimer','Anwesenheit']
  ]){
    const [a,b]=targets;
    toggle(a).onclick();
    open(moduleName);
    assert.equal(jump(title).textContent,title+' · 1 offen · 1 belassen');
    jump(title).onclick();
    assert.ok(words(doc.focus).includes(b));
    toggle(b).onclick();
    button(doc.focus,'Zurück zu '+back).onclick();
    assert.equal(doc.focus,jump(title));
    assert.equal(jump(title).textContent,title+' · 0 offen · 2 belassen');
    assert.doesNotMatch(jump(title).attributes['aria-label'],/Zonenlabel prüfen/);
    if(role==='rule'){
      assert.doesNotMatch(words(info()),/Zonenlabel prüfen/);
      assert.match(total(),/2 offen · 2 belassen/);
    }
    jump(title).onclick();
    assert.ok(words(doc.focus).includes(a));
    assert.equal(toggle(a).textContent,'Erneut prüfen');
    plan().open=true;
    const link=attr(plan(),'reviewTag',role);
    assert.equal(link.textContent,title+' · 0 offen · 2 belassen');
    toggle(b).onclick();
    assert.equal(link.textContent,title+' · 1 offen · 1 belassen');
    link.onclick();
    assert.ok(words(doc.focus).includes(b));
    toggle(b).onclick();
    button(doc.focus,'Zurück zum Modulplan').onclick();
    assert.equal(doc.focus,link);
    link.onclick();
    assert.ok(words(doc.focus).includes(a));
    button(doc.focus,'Zurück zum Modulplan').onclick();
    assert.equal(doc.focus,link);
  }
  assert.match(total(),/0 offen · 4 belassen/);
  assert.deepEqual(calls,[]);assert.ok(!editor.open);
});

test('Zwei gebundene Texthelfer bleiben reine Rollenhinweise ohne Status oder Schreibweg',async()=>{
  const id='automation.fixed',programs={[id]:rule('a',presence,light)};
  const owner='input_text.owner',journal='input_text.recent';
  const {panel,doc,calls,zone}=await mount({programs,helperHints:[
    ['buch',owner,id],['impulsbuch',journal,id],['anderer_besitz','input_text.other',id],
    ['buch','input_text.not_ours','automation.elsewhere']]});
  const plan=find(panel,n=>n.className==='ps-z-item ps-module-plan');
  assert.equal(zone.helperHints.length,2);
  for(const [role,title,key] of [['buch','Automatikbesitz',owner],['impulsbuch','Impulsbuch für den gestuften Nachlauf',journal]]){
    const origin=attr(plan,'reviewTag',role);
    assert.ok(origin);origin.onclick();assert.equal(doc.focus.textContent,title+' · '+key);
    assert.ok(!zone.input.deviceContent.entity_metadata.some(row=>row.entity_id===key));
    assert.ok(!zone.programs[0].references.some(row=>row.entity_id===key));
    assert.ok(!all(panel).some(n=>n.tag==='a'&&String(n.href).includes(key)));
    const keep=attr(panel,'keepHint',key);
    keep.onclick();assert.equal(keep.textContent,'Erneut prüfen');
    keep.onclick();assert.equal(keep.textContent,'Bewusst so lassen');
  }
  assert.match(words(panel),/Nur die Zuordnung prüfen/);
  assert.doesNotMatch(words(panel),/input_text\.other|input_text\.not_ours/);
  assert.deepEqual(calls,[]);
});

test('Direktes SoundCloud-Ziel zeigt die echte HA-Quelle auch im Regelpfad, ohne Fremdziel oder Ausführung',async()=>{
  const player='media_player.local',twin='media_player.twin',music='automation.music';
  const {panel,change,row,calls}=await mount({extra:[[player,'playing',{source:'TV'}],[twin,'playing',{source:'Radio'}]],
    programs:{[music]:rule('a',step('trigger','state',anchor),
      step('action','media_player.select_source',player,{media_source:'SoundCloud'}),
      step('action','media_player.media_pause',twin))}});
  const article=attr(panel,'rule',music);
  const wire=attr(article,'liveCaption',row(player).member_id);
  assert.ok(wire);
  assert.match(wire.textContent,/SoundCloud vorgesehen · Gemeldet · Wiedergabe · Quelle TV/);
  assert.doesNotMatch(words(article),/Quelle Radio/);
  const info={members:[row(player).member_id],previous:false,next:false,title:'Test'};
  change(player,'playing',2,{}, {...info,source:'HDMI'});
  change(player,'playing',1,{}, {...info,source:'TV'});
  assert.match(wire.textContent,/Quelle HDMI/);
  change(player,'playing',3,{},info);
  assert.doesNotMatch(wire.textContent,/Quelle /);
  assert.match(wire.textContent,/SoundCloud vorgesehen · Gemeldet · Wiedergabe/);
  change(player,'unavailable',4);
  assert.match(wire.textContent,/SoundCloud vorgesehen · Gemeldet · Nicht verfügbar/);
  assert.ok(wire.isConnected);
  assert.deepEqual(calls,[]);
});

test('Warum? verbindet die noch nicht markierte Regel mit ihren eigenen Quellen und dem exakten Rückweg',async()=>{
  const other='light.shelf',motion='binary_sensor.hall',a='automation.a',b='automation.b';
  const {panel,doc,calls,editor,change,expire}=await mount({
    extra:[[motion,'on',{device_class:'motion'}],[other,'off']],
    automationHints:entities=>{
      const ref=entity_id=>({entity_id,member_id:'registry:'+entities.find(e=>e.entity_id===entity_id).id});
      return [a,b].map((entity_id,i)=>({zone_id:'ha-zone-'+entities[0].id,label_id:'room',entity_id,
        member_id:'registry:'+(i?'f':'e').repeat(32),revision:'a'.repeat(64),state:i?'off':'on',
        lights:[ref(i?other:lamp)],motion:[ref(motion)]}));
    },
    helperHints:[['nachlauf','timer.hall',a],['lux_grenze_entitaet','input_number.lux',a],
      ['buch','input_text.internal',a],['nachlauf','timer.twin',b],['sperre','input_boolean.x',a],
      ['sperre','input_boolean.y',a]]
  });
  const pick=find(panel,n=>n.dataset.lightTarget!==undefined);
  const choose=id=>{pick.value=id;pick.onchange();return attr(panel,'lightWhy',id);};
  const why=choose(lamp);
  assert.match(words(why),/Nachlauftimer · timer\.hall/);
  assert.match(words(why),/Luxgrenze · input_number\.lux/);
  assert.match(words(why),/Automatikbesitz · input_text\.internal/);
  assert.doesNotMatch(words(why),/timer\.twin|input_boolean\.|\d+ lx|\d+ min/);
  const jump=attr(why,'lightHint',a);
  assert.ok(jump);
  jump.onclick();
  const card=doc.focus,back=attr(card,'lightHintReturn',a);
  assert.ok(back&&attr(card,'tagEvidence',a));
  change(lamp,'off');
  back.onclick();
  assert.equal(doc.focus,jump);
  assert.match(words(why),/Zielmeldung · Aus/);
  jump.onclick();
  assert.equal(doc.focus,card);
  const second=choose(other);
  assert.match(words(second),/timer\.twin/);
  assert.doesNotMatch(words(second),/timer\.hall|input_text\.|input_number\.lux/);
  assert.ok(back.hidden);
  const before=doc.focus;
  back.onclick();jump.onclick();assert.equal(doc.focus,before);
  const fresh=attr(choose(lamp),'lightHint',a);
  const saved=doc.focus;
  expire();fresh.onclick();assert.equal(doc.focus,saved);
  assert.deepEqual(calls,[]);assert.ok(!editor.open);
});

test('Lichtgruppen vergleichen die gelesene Zielmenge und übernehmen keine fremde Regel',async()=>{
  const names=['light.one','light.two','light.three','light.four'];
  const {panel,calls}=await mount({extra:names.map(name=>[name,'off']),lightSets:entities=>{
    const ids=names.map(name=>{
      const row=entities.find(e=>e.entity_id===name);
      row.value_origin='group';
      return 'registry:'+row.id;
    });
    const group=(...groups)=>({zone_id:'ha-zone-'+entities[0].id,label_id:'room',total:2,groups});
    return [group(ids[0],ids[1]),group(ids[2]),{...group(ids[3]),label_id:'other'}];
  }});
  const pick=find(panel,n=>n.dataset.lightTarget!==undefined);
  const select=id=>{pick.value=id;pick.onchange();return words(attr(panel,'lightWhy',id));};
  assert.match(select(names[0]),/2 Lichtziele.*Gleiche Zielmenge.*light.two/);
  assert.doesNotMatch(select(names[0]),/light.three|light.four/);
  const peer=attr(panel,'compareGroup',names[1]);
  assert.ok(peer);
  assert.ok(!attr(panel,'lightCompare',names[0]));
  peer.onclick();
  assert.equal(pick.value,names[1]);
  assert.ok(attr(panel,'lightWhy',names[1]).open);
  assert.match(select(names[1]),/Gleiche Zielmenge.*light.one/);
  assert.doesNotMatch(select(names[2]),/Gleiche Zielmenge/);
  assert.match(select(names[3]),/Zielmenge offen/);
  assert.ok(!find(panel,n=>n.dataset.lightCompare!==undefined));
  peer.onclick();
  assert.equal(pick.value,names[3]);
  assert.doesNotMatch(select(lamp),/Lichtgruppe|Gleiche Zielmenge/);
  assert.deepEqual(calls,[]);
});

test('Einzellichter abgleichen · exakte Menge, getrennte Gruppenziele, alter Treffer wirkungslos',async()=>{
  const ids=['light.first','light.second','light.split','light.uncertain'],wall='light.wall',other='light.other';
  const {panel,calls}=await mount({extra:[wall,other,...ids].map(e=>[e,'off']),lightSets:entities=>{
    const mid=e=>'registry:'+entities.find(r=>r.entity_id===e).id;
    for(const id of ids)entities.find(e=>e.entity_id===id).value_origin='group';
    const group=(groups,members)=>({zone_id:'ha-zone-'+entities[0].id,label_id:'room',total:2,
      groups:groups.map(mid),members:members.map(mid)});
    return [group(ids.slice(0,2),[wall,lamp]),group([ids[2]],[lamp,other])];
  }});
  const pick=find(panel,n=>n.dataset.lightTarget!==undefined);
  const change=(id,on=true)=>{const item=attr(panel,'lightChoice',id);item.checked=on;item.onchange();};
  const matches=()=>all(panel).filter(n=>n.dataset.lightMatch).map(n=>n.dataset.lightMatch);
  assert.ok(!attr(panel,'lightChoice',ids[0]));
  assert.ok(!attr(panel,'lightChoice','light.far'));
  change(lamp);
  assert.deepEqual(matches(),[]);
  change(wall);
  assert.deepEqual(matches(),ids.slice(0,2));
  assert.equal(pick.value,'');
  const stale=attr(panel,'lightMatch',ids[0]);
  attr(panel,'lightMatch',ids[1]).onclick();
  assert.equal(pick.value,ids[1]);
  assert.ok(attr(panel,'lightWhy',ids[1]).open);
  assert.ok(!attr(panel,'lightCompare',ids[1]));
  change(wall,false);change(other);
  assert.deepEqual(matches(),[ids[2]]);
  stale.onclick();
  assert.notEqual(pick.value,ids[0]);
  change(wall);
  assert.deepEqual(matches(),[]);
  assert.match(words(panel),/Kein exakter Treffer/);
  button(panel,'Auswahl leeren').onclick();
  assert.deepEqual(matches(),[]);
  assert.ok(!attr(panel,'lightChoice',wall).checked);
  assert.deepEqual(calls,[]);
});

test('Keine exakte Wahl aus fremden, doppelten, unbekannten oder unvollständigen Gruppenmitgliedern',async()=>{
  for(const bad of ['light.far',lamp,'light.all',lux,'missing',null]){
    const {panel}=await mount({extra:[['light.wall','on'],['light.all','off']],lightSets:entities=>{
      const mid=e=>'registry:'+entities.find(r=>r.entity_id===e)?.id;
      entities.find(e=>e.entity_id==='light.all').value_origin='group';
      return [{zone_id:'ha-zone-'+entities[0].id,label_id:'room',total:2,
        groups:[mid('light.all')],members:bad?[mid(lamp),mid(bad)]:[mid(lamp)]}];
    }});
    assert.ok(!find(panel,n=>n.dataset.lightMatch||n.dataset.lightChoice));
  }
});

test('Modulplan zeigt mehrere alternative Quellen, exakten Helfer und getrennte Licht-EIN/AUS-Zweige',async()=>{
  const motion='binary_sensor.pir',other='binary_sensor.second',door='binary_sensor.door',helper='input_boolean.ready',
    peer='light.peer',permit='input_boolean.permit',far='input_boolean.other',from='automation.source',to='automation.lamp',different='automation.unrelated';
  const source=(id,from,to)=>step('trigger','state',id,{state_transition:{from,to}});
  const choose=step('action','choose',null);
  const select=(nodes,branch)=>step('condition','trigger',null,{trigger_nodes:nodes,branch:[branch]});
  const writer=rule('a',source(motion,'off','on'),source(other,null,'on'),source(door,'on','off'),choose,
    select([0,1],'Variante 1'),step('action','input_boolean.turn_on',helper,{branch:['Variante 1']}),
    select([2],'Variante 2'),step('action','input_boolean.turn_off',helper,{branch:['Variante 2']}));
  writer.edges=[[0,3],[1,3],[2,3],[3,4],[4,5],[3,6],[6,7]];writer.partial=true;
  const reader=rule('b',source(helper,'off','on'),source(helper,'on','off'),choose,
    select([0],'Variante 1'),step('condition','numeric_state',lux,{branch:['Variante 1'],declared:{role:'threshold',value:42}}),
    step('condition','state',permit,{branch:['Variante 1']}),step('action','light.turn_on',lamp,{branch:['Variante 1']}),
    select([1],'Variante 2'),step('action','light.turn_off',peer,{branch:['Variante 2','Parallel 1']}));
  reader.edges=[[0,2],[1,2],[2,3],[3,4],[4,5],[5,6],[2,7],[7,8]];reader.partial=true;
  const closed=rule('c',step('trigger','state',far),step('action','light.turn_off',lamp));
  const f=await mount({view:'presence',enabled:[from,to],extra:[[motion,'off',{device_class:'motion'}],[other,'on',{device_class:'motion'}],
    [door,'off',{device_class:'motion'}],[helper],[peer],[permit],[far]],programs:{[from]:writer,[to]:reader,[different]:closed}});
  button(f.panel,'Modulplan ansehen').onclick();
  const first=attr(f.panel,'moduleRule',from),second=attr(f.panel,'moduleRule',to),otherRule=attr(f.panel,'moduleRule',different);
  const inPath=(card,node)=>words(attr(card,'moduleActionStep',node));
  assert.match(inPath(first,'n5'),/Schalthelfer einschalten.*Variante 1.*binary_sensor\.pir.*binary_sensor\.second.*input_boolean\.ready/);
  assert.match(inPath(first,'n5'),/Auslöser 1.*Aus → Ein.*binary_sensor\.pir.*Auslöser 2.*Zielzustand Ein.*binary_sensor\.second/);
  assert.doesNotMatch(inPath(first,'n5'),/binary_sensor\.door/);
  assert.match(inPath(first,'n7'),/Schalthelfer ausschalten.*Variante 2.*binary_sensor\.door.*input_boolean\.ready/);
  assert.doesNotMatch(inPath(first,'n7'),/binary_sensor\.pir|binary_sensor\.second/);
  assert.match(inPath(second,'n6'),/Licht einschalten.*Variante 1.*input_boolean\.ready.*light\.desk.*Auslöser 1.*Aus → Ein.*Bedingungen: sensor\.sun, input_boolean\.permit/);
  assert.doesNotMatch(inPath(second,'n6'),/light\.peer/);
  assert.match(inPath(second,'n8'),/Licht ausschalten.*Variante 2 › Parallel 1.*input_boolean\.ready.*light\.peer.*Auslöser 2.*Ein → Aus/);
  assert.doesNotMatch(inPath(second,'n8'),/light\.desk|sensor\.sun|input_boolean\.permit/);
  assert.match(inPath(otherRule,'n1'),/Richtung offen.*input_boolean\.other/);
  const jump=attr(first,'nextRule',to);
  assert.match(words(jump.parentElement),/Schreibt.*Schritt 6.*Schalthelfer einschalten.*Schritt 8.*Schalthelfer ausschalten.*Liest.*Auslöser 1.*Aus → Ein.*Auslöser 2.*Ein → Aus/);
  assert.doesNotMatch(words(first),/automation\.unrelated/);
  jump.onclick();assert.equal(f.doc.focus,second.querySelector('summary'));
  button(f.panel,'Zurück zu Anwesenheit').onclick();assert.equal(f.panel.dataset.active,'presence');
  assert.deepEqual(f.calls,[]);assert.ok(!f.editor.open);
});

test('Modulkonfiguration verwendet die exakt gebundenen Live-Werte und denselben Helferentwurf je Zweig',async()=>{
  const wait='input_number.wait_here',later='input_number.wait_other',limit='input_number.lux_here',level='input_number.light_here',
    unrelated='input_number.unrelated',peer='light.peer',id='automation.two_paths';
  const delay=(helper,from,to)=>step('trigger','state',anchor,{from,to,declared:{role:'duration',helper},references:[anchor,helper]});
  const threshold=step('condition','numeric_state',lux,{declared:{role:'threshold',helper:limit},references:[lux,limit],branch:['Variante 1']});
  const on=step('action','light.turn_on',lamp,{declared:{role:'brightness',helper:level},references:[lamp,level],branch:['Variante 1']});
  const off=step('action','light.turn_off',peer,{branch:['Variante 2']});
  const select=(nodes,b)=>step('condition','trigger',null,{trigger_nodes:nodes,branch:[b]});
  const config=rule('a',delay(wait,'off','on'),delay(later,'on','off'),step('action','choose',null),select([0],'Variante 1'),threshold,on,select([1],'Variante 2'),off);
  config.partial=true;config.edges=[[0,2],[1,2],[2,3],[3,4],[4,5],[2,6],[6,7]];
  const range=unit=>({unit_of_measurement:unit,min:0,max:100,step:1});
  const previews=[];
  const f=await mount({programs:{[id]:config},enabled:[id],lampState:'off',sensor:'0',extra:[[peer,'on'],
    [wait,'7',range('min')],[later,'9',range('min')],[limit,'42',range('lx')],[level,'35',range('%')],[unrelated,'80',range('%')]],
    entityPreview:(row,current,origin,action,data)=>previews.push({row,current,origin,action,data})});
  const entry=attr(f.panel,'moduleRule',id),a=attr(entry,'moduleActionStep','n5'),b=attr(entry,'moduleActionStep','n7');
  const settings=route=>find(route,n=>n.dataset.moduleConfig!==undefined);
  const text=route=>words(settings(route));
  assert.match(text(a),/Präsenzquelle.*binary_sensor\.anchor.*Aus.*Zielmeldung.*light\.desk.*Aus.*Helligkeitsmessung.*sensor\.sun.*0 lx/);
  assert.match(text(a),/Dauer.*input_number\.wait_here.*7 min.*Luxgrenze.*input_number\.lux_here.*42 lx.*Dimmvorgabe.*input_number\.light_here.*35 %/);
  assert.doesNotMatch(text(a),/wait_other|light\.peer|unrelated/);
  assert.match(text(b),/Zielmeldung.*light\.peer.*Ein.*Dauer.*input_number\.wait_other.*9 min/);
  assert.doesNotMatch(text(b),/wait_here|light_here|lux_here|sensor\.sun|light\.desk/);
  f.change(limit,'51',1,range('lx'));f.change(lamp,'on',1,{brightness:128});
  assert.match(text(a),/Zielmeldung.*Ein · Dimmwert 50 %.*51 lx/);assert.doesNotMatch(text(b),/51 lx|50 %/);
  f.change(limit,'unavailable',2);assert.match(text(a),/input_number\.lux_here.*Nicht verfügbar/);assert.doesNotMatch(text(a),/51 lx/);
  const jump=attr(settings(a),'moduleHelper',level),ruleCard=attr(f.panel,'rule',id),actual=attr(ruleCard,'ruleHelperId',level);
  assert.ok(jump&&actual);jump.onclick();assert.equal(f.doc.focus,actual.querySelector('summary'));
  assert.equal(actual.open,true);const input=find(actual,n=>n.type==='number');assert.equal(input.value,'35');
  input.value='45';input.oninput();button(actual,'Helferwert prüfen').onclick();
  assert.equal(previews.length,1);const proof=previews[0];assert.equal(proof.row,f.row(level));
  assert.deepEqual([proof.action,proof.data],['input_number.set_value',{value:45}]);assert.equal(proof.current(),true);
  button(ruleCard,'Zurück zu „Module verbinden“').onclick();assert.equal(f.doc.focus,jump);
  jump.onclick();assert.equal(find(actual,n=>n.type==='number'),input);assert.equal(input.value,'45');
  assert.equal(all(ruleCard).filter(n=>n.dataset.ruleHelperId===level).length,1);
  f.expire();assert.equal(proof.current(),false);jump.onclick();assert.equal(previews.length,1);assert.deepEqual(f.calls,[]);
});

test('Exakt eigener AUS-Pfad übernimmt vorhandenen dynamischen Nachlauf in den bestehenden Entwurf; Fremd- und deaktivierte Regeln nicht',async()=>{
  const helper='input_number.delay_to_keep',id='automation.known';
  const source=step('trigger','state',anchor,{from:'on',to:'off',helper,references:[anchor,helper]});
  const p={...rule('a',source,light),managed:true};
  const extra=[[helper,'7',{unit_of_measurement:'min',min:0,max:60,step:1}]];
  const f=await mount({programs:{[id]:p},enabled:[id],extra});
  const entry=attr(f.panel,'moduleRule',id),route=attr(entry,'moduleActionStep','n1');
  const helperJump=attr(route,'moduleHelper',helper),mounted=attr(attr(f.panel,'rule',id),'ruleHelperId',helper);
  assert.ok(helperJump&&mounted);helperJump.onclick();
  assert.match(words(mounted),/Vorabsimulation · Ist 7 min/);
  assert.ok(button(mounted,'+2 min → 9 min'));
  button(mounted,'+2 min → 9 min').onclick();
  assert.equal(find(mounted,n=>n.type==='number').value,'9');
  button(mounted,'Entwurf verwerfen').onclick();
  assert.equal(find(mounted,n=>n.type==='number').value,'7');
  const edit=attr(route,'moduleEditRule',id);assert.ok(edit);edit.onclick();
  assert.ok(f.editor.open);assert.equal(attr(f.editor,'ruleHelper','duration').value,helper);
  assert.ok(all(f.editor).some(n=>n.tag==='select'&&n.value==='left'));
  assert.ok(all(f.editor).some(n=>n.tag==='input'&&String(n.value)==='7'));
  assert.deepEqual(f.calls,[]);
  for(const [enabled,program] of [[[],p],[[id],{...p,managed:false}],[[id],{...p,partial:true}]]){
    const other=await mount({programs:{[id]:program},enabled,extra});
    assert.ok(!attr(other.panel,'moduleEditRule',id));assert.deepEqual(other.calls,[]);
  }
});

test('Native Blueprint-Sonderlogik behält echte gebundene Helfer mit Istwert, ohne einen Zweig zu erfinden',async()=>{
  const id='automation.native',timer='timer.after',max='input_number.maximum',gate='input_boolean.gate';
  const snapshot={revision:'a'.repeat(64),partial:true,managed:false,blueprint_inputs:[lamp,timer,max,gate],
    blueprint_roles:[{role:'nachlauf',entity_id:timer},{role:'maximalnachlauf',entity_id:max},{role:'erlauben',entity_id:gate}]};
  const f=await mount({programs:{[id]:snapshot},extra:[[timer,'idle',{duration:'00:05:00'}],
    [max,'8',{unit_of_measurement:'min',min:0,max:60,step:1}],[gate,'off']]});
  const entry=attr(f.panel,'moduleRule',id),card=attr(f.panel,'rule',id),bound=attr(entry,'moduleBlueprintInput',max);
  assert.ok(bound);assert.match(words(entry),/Maximaler Nachlauf · input_number\.maximum.*Istmeldung · 8 min · Zweig offen/);
  assert.match(words(entry),/Freigabe · input_boolean\.gate.*Istmeldung · Aus · Zweig offen/);
  assert.ok(!find(entry,n=>n.dataset.moduleConfig!==undefined));
  const editor=attr(card,'ruleHelperId',max);bound.onclick();assert.equal(f.doc.focus,editor.querySelector('summary'));
  const input=find(editor,n=>n.type==='number');assert.equal(input.value,'8');
  input.value='9';input.oninput();button(card,'Zurück zu „Module verbinden“').onclick();
  assert.equal(f.doc.focus,bound);assert.ok(!f.editor.open);assert.deepEqual(f.calls,[]);
});


// The current registry projection and existing configuration editor own the
// new shared module review; no rule, helper or membership is written on open.
function reuseFixture(specs){
  return entities=>{
    const zone_id='ha-zone-'+entities[0].id,label_id='room';
    return [{zone_id,label_id,complete:true,anchorSources:null,candidates:specs.map(({id,kind,local=true,...fields})=>{
      const entity=entities.find(e=>e.entity_id===id);
      assert.ok(entity,id);
      return {zone_id,label_id,member_id:'registry:'+entity.id,entity_id:id,kind,name:id,
        basis:local?'member':'area',group:false,shared:false,direct:local,roleCertain:true,reported:true,
        local,rules:[],sources:null,suggestedName:null,...fields};
    })}];
  };
}
test('gemeinsame Modulprüfung · stärkste Präsenzquelle zuerst, Gleichstand offen, dieselben Quellen',async()=>{
  const first='binary_sensor.pir',second='binary_sensor.second',helper='input_boolean.presence',
    id='automation.presence';
  const extra=[[first,'on',{device_class:'motion'}],[second,'off',{device_class:'motion'}],[helper,'off']];
  const programs={[id]:rule('a',step('trigger','state',first,{from:'off',to:'on'}),step('action','input_boolean.turn_on',helper))};
  const specs=[{id:first,kind:'presence'},{id:second,kind:'presence'},{id:helper,kind:'presence_helper',roleCertain:false}];
  const f=await mount({view:'presence',extra,programs,reuseReview:entities=>{
    const reviews=reuseFixture(specs)(entities);
    reviews[0].anchorSources=[{entity_id:first,member_id:'registry:'+entities.find(e=>e.entity_id===first).id}];
    return reviews;
  }});
  const matrix=attr(f.panel,'moduleSetup','presence'),top=attr(matrix,'setupRole','presence');
  assert.ok(top.open);assert.ok(words(top).includes('Vorschlag · '+first));
  assert.match(words(top),/Native Ankerquelle/);
  const bool=attr(matrix,'setupRole','presence_helper');
  assert.match(words(bool),/Optional.*Rolle prüfen/);
  assert.ok(!words(bool).includes('Vorschlag · '+helper));
  const b=attr(top,'moduleReuse',first);b.onclick();
  assert.deepEqual(f.calls,[['member',f.row(first).member_id]]);
  const tied=await mount({view:'presence',extra,reuseReview:reuseFixture(specs)});
  const choice=attr(tied.panel,'setupRole','presence');
  assert.match(words(choice),/Gleichrangige Quellen · Bitte auswählen/);
  assert.ok(!words(choice).includes('Vorschlag · '+first));
  assert.deepEqual(tied.calls,[]);
  attr(choice,'moduleReuse',second).onclick();
  assert.deepEqual(tied.calls,[['member',tied.row(second).member_id]]);
});
test('gemeinsame Modulprüfung · exakter nichtlokaler Vorschlag führt in vorhandene Zuordnungsprüfung und zurück',async()=>{
  const id='binary_sensor.extra';
  const f=await mount({view:'presence',extra:[[id,'on',{device_class:'motion'},[]]],
    reuseReview:reuseFixture([{id,kind:'presence',local:false}])});
  const b=attr(f.panel,'moduleReuse',id);assert.ok(b);b.onclick();
  assert.equal(f.panel.dataset.active,'manage');
  const back=button(f.panel,'Zurück zur Modulkonfiguration');assert.ok(back);
  assert.match(words(back.parentElement),/binary_sensor\.extra/);
  back.onclick();assert.equal(f.panel.dataset.active,'presence');
  assert.equal(f.doc.focus,attr(f.panel,'moduleReuse',id));assert.deepEqual(f.calls,[]);
});
test('gemeinsame Modulprüfung · Licht, Lux, Dimmvorgabe, Musik und gemeinsame Helfer bleiben getrennt',async()=>{
  const helper='input_number.shared',a='automation.off',b='automation.again';
  const trigger=step('trigger','state',anchor,{from:'on',to:'off',declared:{role:'duration',helper},references:[anchor,helper]});
  const f=await mount({view:'lux',extra:[[helper,'7',{min:0,max:60,step:1,unit_of_measurement:'min'}]],
    programs:{[a]:rule('a',trigger,light),[b]:rule('b',trigger,light)},
    reuseReview:reuseFixture([{id:helper,kind:'duration',roleCertain:false}])});
  const luxSetup=attr(f.panel,'moduleSetup','lux');
  assert.match(words(luxSetup),/Lux-Schaltgrenze \(lx\)/);assert.match(words(luxSetup),/Dimmvorgabe \(%\)/);
  assert.match(words(luxSetup),/Raumausleuchtung/);
  assert.equal(attr(luxSetup,'setupRole','soundcloud'),undefined);
  f.open('rules');const planSetup=attr(f.panel,'moduleSetup','plan');
  assert.equal(all(planSetup).filter(n=>n.dataset.moduleSetupMember===f.row(helper).member_id).length,1);
  const review=attr(planSetup,'moduleSetupMember',f.row(helper).member_id);
  review.onclick();assert.ok(button(f.panel,'Zurück zur Modulkonfiguration'));
  assert.deepEqual(f.calls,[]);
  button(f.panel,'Zurück zur Modulkonfiguration').onclick();assert.equal(f.doc.focus,review);
  f.open('mood');const mood=attr(f.panel,'moduleSetup','mood');
  assert.match(words(mood),/Unabhängige Präsenzmusik benötigt einen eigenen belegten Musikpfad/);
  assert.match(words(mood),/an deren Wartezeit und Bedingungen gekoppelt/);assert.equal(attr(mood,'setupRole','threshold'),undefined);
  assert.deepEqual(f.calls,[]);
});


test('gemeinsame Modulprüfung · Grundlicht ohne Lux, belegte Luxbedingung bei Ausfall nicht umgehen',async()=>{
  const basic=await mount({view:'light',sensor:null});
  const box=attr(basic.panel,'moduleSetup','light');
  assert.match(words(box),/auch ohne Helligkeitssensor möglich/);
  assert.match(words(attr(box,'setupLuxRequirement','')),/Kein lokaler Luxsensor belegt/);
  basic.open('rules');assert.ok(button(basic.panel,'Lichtregel bei Präsenz vorbereiten'));
  assert.deepEqual(basic.calls,[]);
  const a='automation.with_lux', gate=step('condition','numeric_state',lux,{declared:{role:'threshold',value:42}});
  const configured=await mount({view:'light',sensor:'unavailable',programs:{[a]:rule('a',presence,gate,light)},enabled:[a]});
  const requirement=attr(configured.panel,'setupLuxRequirement','');
  assert.match(words(requirement),/Konfigurierte Helligkeitsbedingung · Messung derzeit offen: sensor.sun/);
  assert.match(words(requirement),/vorhandene Bedingung nicht überspringen/);
  assert.deepEqual(configured.calls,[]);
});


test('gemeinsame Lichtregel · alle Funktionsmodule verweisen auf eine ID und Revision; Konflikte und alte Revision ohne Entwurf',async()=>{
  const a='automation.same_rule',b='automation.overlap',h='input_number.dim',
    start=step('trigger','state',anchor,{from:'off',to:'on',minutes:7}),
    condition=step('condition','numeric_state',lux,{below:40}),
    action=step('action','light.turn_on',lamp,{helper:h,references:[lamp,h]});
  const p={...rule('a',start,condition,action),managed:true};
  const extra=[[h,'35',{unit_of_measurement:'%',min:1,max:100,step:1}]];
  const f=await mount({view:'presence',programs:{[a]:p},enabled:[a],extra});
  for(const id of ['presence','light','lux','time','mood']){
    f.open(id);
    const item=attr(f.panel,'unifiedRule',a),link=attr(item,'unifiedRuleEdit',a);
    assert.equal(item.dataset.unifiedRevision,'a'.repeat(64));assert.ok(link,id);
    link.onclick();assert.ok(f.editor.open);assert.ok(all(f.editor).some(n=>n.dataset.ruleChangeReview!==undefined));
    assert.deepEqual(f.calls,[]);
  }
  const old=attr(f.panel,'unifiedRuleEdit',a);f.editor.open=false;f.rules[0].revision='b'.repeat(64);
  old.onclick();assert.ok(!f.editor.open);
  const overlap=await mount({view:'light',programs:{[a]:p,[b]:{...p,revision:'c'.repeat(64)}},enabled:[a,b],extra});
  for(const id of [a,b]){
    const item=attr(overlap.panel,'unifiedRule',id);assert.ok(item);
    assert.ok(!attr(item,'unifiedRuleEdit',id));assert.match(words(item),/Mehrfachsteuerung/);
    assert.equal(overlap.edit.canEdit(overlap.rules.find(r=>r.id===id).program),false);
  }
  assert.deepEqual(overlap.calls,[]);
});

test('Kompakter Einrichtungseinstieg ist geschlossen; Geräte bleiben im Hauptmodul; Luxwarnung bleibt sichtbar',async()=>{
  const a='automation.with_lux', gate=step('condition','numeric_state',lux,{declared:{role:'threshold',value:42}});
  const f=await mount({view:'light',sensor:'unavailable',programs:{[a]:rule('a',presence,gate,light)},enabled:[a]});
  const entry=attr(f.panel,'moduleSetupEntry','light'),summary=attr(f.panel,'setupSummary','light');
  assert.equal(entry.tag,'details');assert.notEqual(entry.open,true);
  assert.equal(summary.parentElement,entry);
  assert.match(summary.textContent,/Einrichtung · Luxmessung offen/);
  assert.match(summary.title,/nicht überspringen/);
  assert.ok(attr(entry,'setupLuxRequirement',''));
  assert.ok(find(f.panel,n=>n.className?.includes?.('ps-z-list')&&!all(entry).includes(n)));
  assert.equal(all(f.panel).filter(n=>n.dataset.moduleSetup==='light').length,1);
  entry.open=true;entry.open=false;assert.deepEqual(f.calls,[]);
  f.change(lux,'20',1,{device_class:'illuminance',unit_of_measurement:'lx'});
  assert.doesNotMatch(summary.textContent,/Luxmessung offen/);assert.notEqual(entry.open,true);
  f.change(lux,'unavailable',2,{device_class:'illuminance',unit_of_measurement:'lx'});
  assert.match(summary.textContent,/Luxmessung offen/);assert.notEqual(entry.open,true);
  f.open('lux');
  assert.notEqual(attr(f.panel,'moduleSetupEntry','lux').open,true);
  assert.match(attr(f.panel,'setupSummary','lux').textContent,/Luxmessung offen/);
  assert.deepEqual(f.calls,[]);
  const basic=await mount({view:'light',sensor:null});
  const cue=attr(basic.panel,'setupSummary','light');
  assert.doesNotMatch(cue.textContent,/Luxmessung offen/);
  assert.deepEqual(basic.calls,[]);
});

test('Vier fachliche Haupteinstiege · alte Geräte-/Detailansichten bleiben · lokale Lichtvertiefung',async()=>{
  const f=await mount({view:'light'});
  assert.deepEqual(all(f.host).filter(n=>n.dataset.configTopic).map(n=>n.dataset.configTopic),['presence','light','mood','climate']);
  for(const id of ['lux','time','climate','more','manage','rules','homekit','communication'])
    assert.ok(attr(f.host,'module',id),id);
  const entry=attr(f.panel,'moduleSetupEntry','light');entry.open=true;
  const before=attr(f.panel,'moduleSetup','light');
  for(const key of ['lux','illumination','time']){
    const b=attr(before,'configAspect',key),target=attr(before,'setupRole',key);
    assert.ok(b&&target);
    b.onclick();assert.equal(f.panel.dataset.active,'light');assert.equal(target.open,true);
    assert.equal(f.doc.focus,target.querySelector('summary'));
    const back=attr(target,'localSetupBack','');assert.ok(back);back.onclick();
    assert.equal(f.doc.focus,b);assert.equal(back.hidden,true);
    assert.equal(attr(f.panel,'moduleSetup','light'),before);
  }
  assert.deepEqual(f.calls,[]);
});

test('Modulkacheln: eindeutige Lampen, Musikfreigabe, Raumbezug und Fokus ohne Schaltbefehl',async()=>{
  const player='media_player.local',gate='input_boolean.gate',music='automation.music';
  const f=await mount({extra:[['light.hue','on'],['light.virtual','on'],[gate,'off'],[player,'playing'],
    ['climate.a','heat',{current_temperature:26,temperature:19,temperature_unit:'°C'}],
    ['climate.b','heat',{current_temperature:20,temperature:16.5,temperature_unit:'°C'}]],
    programs:{[music]:rule('a',step('trigger','state',anchor),step('action','script',null,
      {media_source:'SoundCloud',media_via:'controller',media_intent:'ein',references:[anchor,gate]}))},
    enabled:[music],prepareTiles:entities=>{
      for(const row of entities)if(row.entity_id.startsWith('light.'))
        row.light_kind=row.entity_id===lamp?'leaf':row.entity_id==='light.hue'?'group':'virtual';
    }});
  const tile=id=>attr(f.host,'configTopic',id);
  for(const id of ['presence','light','mood','climate']){
    const b=tile(id);
    assert.equal(b.type,'button');
    assert.equal(b.attributes['aria-controls'],'ps-module-body');
    b.onclick();assert.equal(f.panel.dataset.active,id);
    assert.equal(f.doc.focus.id,'ps-module-heading');
    attr(f.panel,'topicReturn',id).onclick();assert.equal(f.doc.focus,b);
  }
  assert.match(words(tile('light')),/Mind. 1 an.*0 lx.*1\sGruppe.*1\svirtuell/);
  assert.match(words(tile('mood')),/Spielt.*SoundCloud-Start: aus/);
  assert.match(words(tile('climate')),/Temp. offen.*Feuchte offen.*19\s°C.*16.5\s°C/);
  assert.doesNotMatch(words(tile('climate')),/26|20\s°C/);
  assert.match(words(tile('climate')),/Kein Lüftungshinweis/);
  const old=tile('mood');
  f.change(gate,'on');f.change(player,'playing',1,{},{title:'Nur im Test'});
  assert.match(words(old),/Spielt.*Nur im Test.*SoundCloud-Start: an/);
  f.change(player,'playing',2);
  assert.doesNotMatch(words(old),/Nur im Test/);
  f.change(player,'unavailable',3);f.change(gate,'unavailable',3);
  assert.match(words(old),/Status offen.*SoundCloud-Start: offen/);
  f.change(lamp,'off',1);
  assert.match(words(tile('light')),/Anzahl offen/);
  assert.equal(old,tile('mood'));assert.deepEqual(f.calls,[]);
  f.expire();old.onclick();assert.equal(f.panel.dataset.active,'climate');
});

test('Nur ein eindeutig verknüpfter aktiver Helfertimer liefert Restzeit, nie die Anwesenheit selbst',async()=>{
  const timer='timer.local',helper='input_boolean.here',set='automation.set',start='automation.start',finish='automation.end';
  const active={finishes_at:new Date(Date.now()+390000).toISOString()};
  const programs={
    [set]:rule('a',step('trigger','state',anchor,{to:'on'}),step('action','input_boolean.turn_on',helper)),
    [start]:rule('b',step('trigger','state',anchor,{to:'off'}),step('action','timer.start',timer)),
    [finish]:rule('c',step('trigger','timer.finished',timer),step('action','input_boolean.turn_off',helper))
  };
  const make=async (patch={},native=true,shared=false)=>mount({programs:{...programs,...patch},
    enabled:[set,start,finish,...Object.keys(patch)],
    extra:[['binary_sensor.far','off',{device_class:'occupancy'},['far','habitus_zone']],
      [helper,'on'],[timer,'active',active,shared?['room','far']:['room']],['timer.music','active',active]],
    prepareTiles:(entities,states)=>{
      states[0].state='on';
      if(native)for(const e of entities)if(e.entity_id.startsWith('timer.'))e.value_origin='timer';
    }});
  const read=f=>words(attr(f.host,'configTopic','presence'));
  const f=await make();
  assert.match(read(f),/Belegt.*Helfertimer: ca. 7\smin/);
  f.change(timer,'paused',1,{remaining:'0:00:20'});
  assert.match(read(f),/Belegt.*Timer pausiert/);
  f.change(timer,'active',2,{finishes_at:'2025-01-01T10:00:00Z'});
  assert.match(read(f),/Belegt.*Frist verstrichen/);
  f.change(timer,'active',3,{finishes_at:'2027-02-31T10:00:00Z'});
  assert.match(read(f),/Frist verstrichen/);
  f.change(timer,'idle',4);assert.match(read(f),/Timer inaktiv/);
  f.change(timer,'active',5,active);
  f.change(helper,'off',6);assert.match(read(f),/Belegt.*Timer offen/);
  assert.deepEqual(f.calls,[]);
  for(const [which,other] of [await make({},false),await make({},true,true),
    await make({[start]:{...programs[start],partial:true}}),
    await make({[finish]:rule('c',step('trigger','timer.finished','timer.music'),step('action','input_boolean.turn_off',helper))}),
    await make({'automation.conflict':rule('d',step('trigger','state',anchor,{to:'on'}),step('action','timer.start',timer))})].entries()){
    assert.match(read(other),/Belegt.*Timer offen/,'case '+which);assert.deepEqual(other.calls,[]);
  }
});

test('Klimakachel und Detail benötigen dasselbe unzweideutige, junge HA-Urteil, keine Lüftungsaktion',async()=>{
  const eid='sensor.air',now=Date.now()-2000,stamp=delta=>new Date(now+delta).toISOString();
  const extra=[[eid,'Außenluft wäre trockener']];
  const make=mutate=>mount({extra,view:'climate',prepareTiles:(entities,states)=>{
    const row=entities.find(e=>e.entity_id===eid);
    row.value_origin='template';
    states.find(e=>e.entity_id===eid).last_reported=stamp(0);
    const u={status:'unbound',basis:'native_label'};
    const house_context={schema:1,read_at:stamp(0),sources:{temperature:u,humidity:u}};
    const zone_air=[{zone_id:'ha-zone-'+entities[0].id,label_id:'room',member_id:'registry:'+row.id,
      effect:'trockener',difference_pp:12.45,observed_at:stamp(0),expires_at:stamp(120000),source_at:stamp(-10000),
      latest_source_at:stamp(0),source_span_us:10000000}];
    mutate?.(zone_air,house_context);
    return {house_context,zone_air};
  }});
  const f=await make();
  const tile=x=>words(attr(x.host,'configTopic','climate'));
  const detail=x=>words(attr(x.panel,'airComparison',''));
  assert.match(tile(f),/HA-Modell: außen wäre trockener.*Quellspanne 10 s.*älteste ca. 10 s vor Abruf/);
  assert.match(detail(f),/HA-Modell gemeldet:.*PilotSuite-Abruf:.*12,45 Prozentpunkte trockener.*Älteste Quellenmeldung.*Jüngste Quellenmeldung.*Zeitspanne: 10 s.*Meldezeiten beweisen keine zeitgleichen Messungen.*Kein Urteil über Kühlung/);
  const old=await make(rows=>{delete rows[0].latest_source_at;delete rows[0].source_span_us;});
  assert.match(tile(old),/HA-Modell: außen wäre trockener.*Quellspanne offen/);
  assert.match(detail(old),/Zeitspanne nicht belegt/);
  const skew=await make(rows=>Object.assign(rows[0],{source_at:stamp(-2700000),source_span_us:2700000000}));
  const equallyOld=await make(rows=>Object.assign(rows[0],{source_at:stamp(-2700000),latest_source_at:stamp(-2700000),source_span_us:0}));
  assert.match(tile(skew),/HA-Modell: außen wäre trockener.*Quellspanne 45 min.*älteste ca. 45 min vor Abruf/);
  assert.match(tile(equallyOld),/HA-Modell: außen wäre trockener.*Quellspanne 0 s.*älteste ca. 45 min vor Abruf/);
  assert.match(detail(skew),/Zeitspanne: 45 min.*Aktuelle Wirkung offen/);
  assert.match(detail(equallyOld),/Zeitspanne: 0 s.*Meldezeiten beweisen keine zeitgleichen Messungen/);
  const subMs=await make(rows=>Object.assign(rows[0],{source_at:stamp(0),source_span_us:500}));
  assert.match(tile(subMs),/Quellspanne 0,5 ms/);
  for(const sample of [old,skew,equallyOld,subMs])assert.deepEqual(sample.calls,[]);
  f.zone.air.expiry=Date.now();
  f.change(lamp,'off');
  assert.match(tile(f),/Kein Lüftungshinweis/);
  assert.doesNotMatch(detail(f),/12,45/);
  for(const twist of [
    rows=>rows.push({...rows[0]}),rows=>{rows[0].member_id='registry:'+'b'.repeat(32);},
    rows=>{rows[0].observed_at=stamp(-1);},rows=>{rows[0].difference_pp=-2;},
    rows=>{rows[0].source_at=stamp(-10801000);},rows=>{rows[0].effect='Lüften';},
    rows=>{delete rows[0].latest_source_at;},rows=>{delete rows[0].source_span_us;},
    rows=>{rows[0].latest_source_at=stamp(1);},rows=>{rows[0].latest_source_at=stamp(-10001);},
    rows=>{rows[0].source_span_us=9999000;},rows=>{rows[0].source_span_us=-1;},
    rows=>{rows[0].source_span_us='10000000';},rows=>{rows[0].source_span_us=NaN;},
    rows=>{rows[0].label_id='elsewhere';},(_,h)=>{h.sources.humidity={basis:'native_label',status:'ambiguous'};}
  ]){
    const bad=await make(twist);
    assert.match(tile(bad),/Kein Lüftungshinweis/);
    assert.doesNotMatch(detail(bad),/Prozentpunkte/);
    assert.deepEqual(bad.calls,[]);
  }
  assert.deepEqual(f.calls,[]);
});

test('Präsenz-Mehrfachwahl · Ankerbestand, Quellen, native Regel und gebundenen Wert direkt prüfen',async()=>{
  const first='binary_sensor.pir',second='binary_sensor.moving',unknown='binary_sensor.unknown',shared='binary_sensor.shared',group='binary_sensor.group',
    conditionOnly='binary_sensor.condition',helper='input_boolean.presence',timer='timer.presence',duration='input_number.minutes',
    a='automation.a',b='automation.b',c='automation.c';
  const trigger=step('trigger','state',second,{from:'on',to:'off',declared:{role:'duration',helper:duration},references:[second,duration]});
  const programs={
    [a]:rule('a',step('trigger','state',first,{from:'off',to:'on'}),step('action','input_boolean.turn_on',helper)),
    [b]:rule('b',trigger,step('action','timer.start',timer)),
    [c]:rule('c',step('trigger','state',anchor),step('condition','state',conditionOnly),step('action','input_boolean.turn_off',helper))
  };
  const sensed=(id,state)=>[id,state,{device_class:'motion'}],ref=(id,rev,relation)=>({entity_id:id,revision:rev.repeat(64),relation});
  const f=await mount({view:'presence',enabled:[a,b,c],programs,extra:[
    sensed(first,'on'),sensed(second,'off'),sensed(unknown,'unavailable'),sensed(shared,'on'),sensed(group,'on'),sensed(conditionOnly,'on'),
    [helper,'off'],[timer,'idle'],[duration,'7',{unit_of_measurement:'min',min:1,max:90,step:1}]],
    reuseReview:entities=>{
      const reviews=reuseFixture([
        {id:first,kind:'presence',basis:'trigger',rules:[ref(a,'a','trigger')]},
        {id:second,kind:'presence',basis:'trigger',rules:[ref(b,'b','trigger')]},
        {id:unknown,kind:'presence',reported:false},{id:shared,kind:'presence',shared:true},
        {id:group,kind:'presence',group:true,sources:[{entity_id:first,member_id:'registry:'+entities.find(x=>x.entity_id===first).id}]},
        {id:conditionOnly,kind:'presence',roleCertain:false,basis:'rule',rules:[ref(c,'c','reference')]}
      ])(entities);
      reviews[0].anchorSources=[{entity_id:first,member_id:'registry:'+entities.find(x=>x.entity_id===first).id}];return reviews;
    }
  });
  const pick=()=>attr(f.panel,'presenceSourceDraft','');
  const source=id=>attr(pick(),'presenceSourceDetail',id);
  const check=id=>attr(pick(),'presenceSourceChoice',f.row(id).member_id);
  const select=(id,v)=>{check(id).checked=v;check(id).onchange();};
  assert.ok(pick());assert.ok(check(first).checked);
  assert.equal(check(shared),undefined);assert.equal(check(group),undefined);assert.equal(check(conditionOnly),undefined);
  assert.match(words(pick()),/Native Ankerquellen beim Abruf · binary_sensor.pir/);
  assert.match(words(source(first)),/automation.a · Auslöser.*Schalthelferaktion · input_boolean.presence/);
  assert.ok(!source(second));
  select(second,true);select(unknown,true);
  assert.match(words(pick()),/3 Melder im Entwurf · 2 zusätzlich/);
  assert.match(words(source(unknown)),/Nicht verfügbar|Unbekannt/);
  assert.ok(!attr(source(unknown),'presenceSourcePath',a));
  f.change(unknown,'on',1);assert.match(words(source(unknown)),/Einzelmeldung · Ein/);
  assert.ok(attr(source(second),'presenceSourceTarget',timer));
  const param=attr(source(second),'presenceSourceHelper',duration);
  assert.ok(param);param.onclick();
  assert.equal(f.panel.dataset.active,'rules');
  const returned=button(f.panel,'Zurück zur Modulkonfiguration');
  assert.ok(returned);assert.equal(returned.parentElement.dataset.ruleHelperId,duration);
  assert.equal(find(returned.parentElement,n=>n.type==='number').value,'7');
  returned.onclick();assert.equal(f.panel.dataset.active,'presence');
  assert.equal(f.doc.focus,attr(source(second),'presenceSourceHelper',duration));
  assert.ok(check(first).checked&&check(second).checked&&check(unknown).checked);
  const read=attr(source(first),'presenceSourceTarget',helper);read.onclick();
  assert.deepEqual(f.calls,[['member',f.row(helper).member_id]]);
  select(first,false);assert.ok(source(first).hidden);
  assert.match(words(pick()),/1 bisherige abgewählt.*Native Referenz und Regeln unverändert/);
  const reset=button(pick(),'Nur Anwesenheits-Entwurf zurücksetzen');reset.onclick();
  assert.ok(check(first).checked&&!check(second).checked&&!check(unknown).checked);
  assert.ok(!source(first).hidden&&source(second).hidden);
  assert.match(words(pick()),/1 Melder im Entwurf/);
  const old=attr(source(first),'presenceSourcePath',a);
  f.rules.find(r=>r.id===a).revision='d'.repeat(64);old.onclick();assert.equal(f.panel.dataset.active,'presence');
  f.expire();old.onclick();assert.deepEqual(f.calls,[['member',f.row(helper).member_id]]);
});

test('Ankerquellenvergleich revalidiert Referenz und Auswahl, zeigt nur bedingte Beispiele und verwirft veraltete Antwort',async()=>{
  const existing='binary_sensor.pir',other='binary_sensor.more',ruleId='automation.a',helper='input_boolean.presence';
  const extra=[[existing,'on',{device_class:'motion'}],[other,'off',{device_class:'motion'}],[helper,'off']];
  const programs={[ruleId]:rule('a',step('trigger','state',anchor,{from:'off',to:'on'}),step('action','input_boolean.turn_on',helper))};
  const calls=[],rref=r=>({entity_id:r.entity_id,member_id:r.member_id,revision:r.revision});
  let reply,resolve;
  const f=await mount({view:'presence',programs,extra,
    prepareTiles:entities=>{
      const pick=id=>({entity_id:id,member_id:'registry:'+entities.find(e=>e.entity_id===id).id,revision:'a'.repeat(64)});
      const configured_reference={...pick(anchor),source_ids:[pick(existing)],group:true};
      const zone_id='ha-zone-'+entities[0].id,label_id='room';
      return {reference_roles:[{zone_id,label_id,role:'zone-presence',configured_reference,candidates:[configured_reference,pick(existing),pick(other)],complete:true}]};
    },
    reuseReview:entities=>{
      const review=reuseFixture([{id:existing,kind:'presence'},{id:other,kind:'presence'}])(entities);
      review[0].anchorSources=[{entity_id:existing,member_id:'registry:'+entities.find(r=>r.entity_id===existing).id}];return review;
    },serviceRequest:(path,body)=>{
      calls.push({path,body});return new Promise(r=>resolve=r);
    }
  });
  const control=()=>attr(f.panel,'presenceSourceDraft',''),output=()=>attr(control(),'presenceAnchorReview','');
  const box=()=>attr(control(),'presenceAnchorCheck','');
  const choose=(id,value)=>{const b=attr(control(),'presenceSourceChoice',f.row(id).member_id);b.checked=value;b.onchange();};
  choose(other,true);box().onclick();
  const inputs=calls.at(-1),selected=inputs.body.selection,refA=inputs.body.anchor;
  assert.equal(inputs.path,'zone-services');assert.equal(inputs.body.mode,'presence-source-review');
  assert.equal(refA.entity_id,anchor);assert.deepEqual(selected.map(r=>r.entity_id).sort(),[other,existing].sort());
  assert.equal(inputs.body.zone_id,f.zone.scope.zone_id);
  const old=selected.find(r=>r.entity_id===existing);
  const newRows=selected.map(r=>({...r,local:true,state:r.entity_id===existing?'on':'off',shared:false,other_zones:[]}));
  reply={status:'presence_source_review',zone_id:inputs.body.zone_id,label_id:'room',effect:'none',write_supported:false,
    all_consumers_proven:false,configured_group_operator:null,mode:'draft',native_group:true,anchor:{...refA,local:true,state:'off',shared:false,other_zones:[]},
    selection:newRows,existing:[{...old,local:true,state:'on',shared:false,other_zones:[]}],
    examples:{existing:{any:'on',all:'on'},selection:{any:'on',all:'off'}},
    consumers:[{entity_id:ruleId,revision:'a'.repeat(64),references:[anchor],helpers:[helper]}],external_count:1,consumer_status:'literal-read'};
  resolve(reply);await Promise.resolve();await Promise.resolve();
  assert.match(words(output()),/Native Ankerquellen bisher.*Gewählte Quellen im Entwurf/);
  assert.match(words(output()),/Entwurf · Wenn ODER: Ein · Wenn UND: Aus.*tatsächliche Gruppeneinstellung/);
  assert.match(words(output()),/automation.a.*Weitere genannte Helfer.*input_boolean.presence/);
  assert.match(words(output()),/keine freigegebene Änderung/i);
  assert.deepEqual(f.calls,[]);
  f.change(other,'unavailable');assert.equal(words(output()).trim(),'');
  box().onclick();choose(other,false);resolve(reply);await Promise.resolve();await Promise.resolve();
  assert.equal(words(output()).trim(),'');
  assert.ok(!box().disabled);
  choose(other,true);box().onclick();resolve({...reply,entity_id:'foreign',anchor:{...refA,revision:'b'.repeat(64),state:'off',local:true}});await Promise.resolve();await Promise.resolve();
  assert.equal(words(output()).trim(),'');
  assert.deepEqual(f.calls,[]);
});

test('Lichtmodul · getrennte EIN/AUS-Mengen, exakte native Gruppen, keine neue Zielausweitung',async()=>{
  const ids=['light.a','light.b','light.c'],[a,b,c]=ids,ein='light.ein',aus='light.aus',twin='light.twin',
    first='automation.ein',second='automation.aus',unknown='light.missing',virtual='light.virtual';
  const extra=[...ids.map(e=>[e,e===b?'on':'off']),[ein,'on'],[aus,'on'],[twin,'on'],[unknown,'unavailable'],[virtual,'on']];
  const recipe=(r,when,target,action,minutes)=>({...rule(r,step('trigger','state',anchor,{from:when==='entered'?'off':'on',to:when==='entered'?'on':'off',minutes}),
    step('action',action,target)),managed:true});
  const programs={[first]:recipe('a','entered',ein,'light.turn_on',3),[second]:recipe('b','left',aus,'light.turn_off',5)};
  const f=await mount({view:'light',extra,programs,enabled:[first,second],
    prepareTiles:entities=>{
      for(const row of entities)if([...ids,unknown].includes(row.entity_id))row.light_kind='leaf';
      else if([ein,aus,twin].includes(row.entity_id)){row.light_kind='group';row.value_origin='group';}
      else if(row.entity_id===virtual)row.light_kind='virtual';
    },lightSets:entities=>{
      const member=id=>'registry:'+entities.find(r=>r.entity_id===id).id;
      return [{zone_id:'ha-zone-'+entities[0].id,label_id:'room',total:2,groups:[ein,twin].map(member),members:[a,b].map(member)},
              {zone_id:'ha-zone-'+entities[0].id,label_id:'room',total:2,groups:[aus].map(member),members:[b,c].map(member)}];
    }});
  const group=when=>attr(f.panel,'lightTargetDirection',when);
  const check=(when,eid)=>attr(group(when),'lightTargetChoice',f.row(eid).member_id);
  const selected=when=>ids.filter(eid=>check(when,eid)?.checked);
  const choose=(when,eid,v)=>{const box=check(when,eid);box.checked=v;box.onchange();};
  const match=(when,eid)=>attr(group(when),'lightTargetMatch',eid);
  assert.deepEqual(selected('entered'),[a,b]);
  assert.deepEqual(selected('left'),[b,c]);
  assert.ok(check('entered',unknown).disabled);
  assert.equal(check('entered',virtual),undefined);
  assert.ok(match('entered',ein)&&match('entered',twin));
  assert.ok(!attr(match('entered',twin),'lightTargetDraft',twin));
  choose('entered',b,false);choose('entered',c,true);
  assert.deepEqual(selected('entered'),[a,c]);assert.deepEqual(selected('left'),[b,c]);
  assert.equal(match('entered',ein),undefined);
  assert.match(words(group('entered')),/Keine exakt belegte/);
  attr(group('entered'),'lightTargetReset','entered').onclick();
  const own=attr(match('entered',ein),'lightTargetEdit',first);assert.ok(own);
  own.onclick();assert.ok(f.editor.open);assert.match(words(f.editor),/Gewählte EIN-Einzelziele · light.a, light.b/);
  const {ruleInput}=await import(web+'ha-rules.mjs');
  const refs=xs=>xs.map(entity_id=>({entity_id,member_id:f.row(entity_id).member_id}));
  const request={when:'entered',action:'light.turn_on',target:ein,minutes:3,lux:null,below:null};
  assert.deepEqual(ruleInput(f.zone,'scope',{...request,light_targets:refs([a,b])}).light_targets,refs([a,b]));
  f.zone.timeDraft={sources:new Map([[1,{entity_id:'input_datetime.start',kind:'clock',value:'22:00:00'}],
                                    [2,{entity_id:'input_datetime.stop',kind:'clock',value:'06:00:00'}]])};
  const shifted={...request,light_targets:refs([a,b]),time_helpers:{after:'input_datetime.start',before:'input_datetime.stop'},time_offset_minutes:120};
  const both=ruleInput(f.zone,'scope',shifted);
  assert.deepEqual(both.light_targets,shifted.light_targets);
  assert.deepEqual(both.time_helpers,shifted.time_helpers);
  assert.equal(both.time_offset_minutes,120);
  assert.throws(()=>ruleInput(f.zone,'scope',{...shifted,time_window:{after:'21:00',before:'06:00'}}));

  for(const selection of [refs([a,c]),refs([a,b,c]),refs([a]),refs([ein]),refs([a,a])])
    assert.throws(()=>ruleInput(f.zone,'scope',{...request,light_targets:selection}));
  assert.throws(()=>ruleInput(f.zone,'scope',{...request,action:'light.turn_off',light_targets:refs([a,b])}));
  assert.ok(attr(match('left',aus),'lightTargetEdit',second));
  f.change(b,'unavailable');assert.equal(match('entered',ein),undefined);assert.equal(match('left',aus),undefined);
  assert.deepEqual(selected('entered'),[a,b]);assert.deepEqual(selected('left'),[b,c]);
  assert.throws(()=>ruleInput(f.zone,'scope',{...request,light_targets:refs([a,b])}));
  assert.deepEqual(f.calls,[]);
});


test('Lichtmodul · eindeutig neues Einzelziel erfordert einen bewussten Regelentwurf, nicht eine Schaltung',async()=>{
  const f=await mount({view:'light',prepareTiles:rows=>{
    for(const row of rows)if(row.entity_id===lamp)row.light_kind='leaf';
  }});
  const group=when=>attr(f.panel,'lightTargetDirection',when);
  const choice=when=>attr(group(when),'lightTargetChoice',f.row(lamp).member_id);
  const enter=choice('entered'),leave=choice('left');
  assert.equal(enter.checked,false);assert.equal(leave.checked,false);
  enter.checked=true;enter.onchange();
  assert.equal(leave.checked,false);
  const matcher=attr(group('entered'),'lightTargetMatch',lamp);
  assert.ok(matcher);
  const draft=attr(matcher,'lightTargetDraft',lamp);
  assert.ok(draft);draft.onclick();
  assert.ok(f.editor.open);
  assert.match(words(f.editor),/Neue HA-Automation/);
  assert.match(words(f.editor),/Gewählte EIN-Einzelziele · light.desk/);
  const minutes=find(f.editor,n=>n.type==='number');
  assert.equal(minutes.value,'');
  assert.deepEqual(f.calls,[]);
  f.change(lamp,'unavailable');
  assert.equal(attr(group('entered'),'lightTargetMatch',lamp),undefined);
  assert.deepEqual(f.calls,[]);
});

test('Haus-Präsenzhinweis springt in die exakte Quellenprüfung, ohne Teil-Aus als Entwarnung zu deuten',async()=>{
  const ids=['binary_sensor.one','binary_sensor.two','binary_sensor.three'];
  const f=await mount({view:'light',anchorState:'unknown',extra:ids.map((id,i)=>[id,i===2?'unavailable':'unknown',{device_class:'motion'}]),
    prepareTiles:entities=>{entities[0].value_origin='group';entities[0].platform='group';},
    reuseReview:entities=>{
      const record=reuseFixture(ids.map(id=>({id,kind:'presence'})))(entities);
      record[0].anchorSources=ids.map(entity_id=>({entity_id,member_id:'registry:'+entities.find(r=>r.entity_id===entity_id).id}));
      return record;
    },
    programs:{'automation.a':rule('a',step('trigger','state',anchor,{from:'off',to:'on'}),step('action','light.turn_on',lamp))}});
  const report=()=>attr(f.host,'housePresenceZone',f.zone.scope.zone_id);
  const tile=find(f.host,n=>n.className==='ps-z-tile'&&n.dataset.zone===f.zone.scope.zone_id);
  assert.notEqual(report().parentElement,tile);assert.ok(!report().hidden);assert.match(report().textContent,/Anker: Unbekannt.*2 unbekannt.*1 nicht verfügbar/);
  f.live.overview();report().onclick();
  const diagnostic=attr(f.panel,'presenceDiagnostic',f.zone.scope.zone_id);
  assert.equal(f.panel.dataset.active,'presence');assert.equal(f.doc.focus,diagnostic.querySelector('summary'));assert.ok(diagnostic.open);
  assert.match(words(diagnostic),/binary_sensor.one · Unbekannt.*binary_sensor.two · Unbekannt.*binary_sensor.three · Nicht verfügbar/);
  assert.match(words(diagnostic),/Automation deaktiviert \(HA meldet Aus\).*kein Laufbeleg/);
  assert.ok(button(diagnostic,'Zurück zum Präsenzhinweis im Haus'));button(diagnostic,'Zurück zum Präsenzhinweis im Haus').onclick();assert.equal(f.doc.focus,report());
  f.change(ids[0],'off');f.changeAnchor('off');assert.equal(tile.dataset.presence,'unknown');assert.match(report().textContent,/Präsenz offen/);
  report().onclick();assert.match(words(attr(f.panel,'presenceDiagnostic',f.zone.scope.zone_id)),/Keine Entwarnung/);
  button(attr(f.panel,'presenceDiagnostic',f.zone.scope.zone_id),'Zurück zum Präsenzhinweis im Haus').onclick();assert.equal(f.doc.focus,report());
  f.change(ids[1],'on');f.changeAnchor('on',2);assert.equal(tile.dataset.presence,'on');assert.match(report().textContent,/Teilquellen prüfen/);
  f.change(ids[1],'off',2);f.change(ids[2],'off',2);f.changeAnchor('off',3);
  assert.equal(tile.dataset.presence,'off');assert.ok(report().hidden);assert.deepEqual(f.calls,[]);
});

const climateFirstFixture=(options={})=>{
  const [a,b,g,h]=['sensor.one','sensor.two','sensor.group_temp','sensor.humidity'];
  const area='area-fixture',temp={device_class:'temperature',unit_of_measurement:'°C'},humid={device_class:'humidity',unit_of_measurement:'%'};
  const stamp=new Date(Date.now()-1000).toISOString();
  const configured=options.configured===true;
  const make=entities=>{
    const ref=(entity_id,kind,source_ids)=>({entity_id,member_id:'registry:'+entities.find(r=>r.entity_id===entity_id).id,revision:'a'.repeat(64),kind,source_ids,unit:'°C'});
    const climate={zone_id:'ha-zone-'+entities[0].id,label_id:'room',area_id:area,temperature:{status:'unbound',
      candidates:[ref(a,'sensor',[]),ref(g,'group',options.badSources?[a,'sensor.foreign']:[a,b])]},
      humidity:{status:'configured',candidates:[]}};
    return {zone_climate_references:[climate]};
  };
  return {ids:[a,b,g,h],temp,stamp,opts:{view:'climate',
    extra:[[a,'20',temp],[b,options.unavailable?'unavailable':'21',temp],[g,'20.5',temp],[h,'50',humid]],
    areas:[{area_id:area,temperature_entity_id:configured?a:null,humidity_entity_id:h}],
    prepareTiles:(entities,states)=>{
      for(const row of entities)if(row.labels.includes('room'))row.area_id=area;
      const group=entities.find(r=>r.entity_id===g);group.platform='group';group.value_origin='group';
      for(const state of states)state.last_updated=state.last_reported=stamp;
      return make(entities);
    },
    houseFixture:zone=>({snapshot_id:zone.scope.snapshot_id,members:[],zones:[{zone_id:zone.scope.zone_id,revision:zone.scope.revision,
      area_measurements:{area_id:area,scope:zone.scope,bindings:{
        temperature:configured?{configuration_status:'configured',entity_id:a}:{configuration_status:'not_configured',reason:'AREA_FIELD_NULL'},
        relative_humidity:{configuration_status:'configured',entity_id:h}}}}]})
  }};
};

test('Klima · freie native Temperaturreferenz, explizite Einzel- oder Gruppenauswahl, ein bestätigter Auftrag und Rücklesen',async()=>{
  const fixture=climateFirstFixture(),calls=[];
  let refreshed=0,request,respond;
  const f=await mount({...fixture.opts,serviceRequest:(path,body)=>{
    calls.push({path,body});request=body;return new Promise(r=>respond=r);
  },refreshFixture:async()=>{refreshed++;}});
  const [a,b,g,h]=fixture.ids;
  const box=attr(f.panel,'firstClimateReference','temperature');
  assert.ok(box);assert.equal(attr(f.panel,'firstClimateReference','humidity'),undefined);
  const choice=attr(box,'climateFirstChoice','temperature'),preview=attr(box,'firstClimatePreview','temperature'),confirm=attr(box,'firstClimateConfirm','temperature');
  assert.ok(preview.disabled&&confirm.hidden);
  choice.value=f.row(g).member_id;choice.onchange();
  assert.ok(!preview.disabled);assert.match(words(box),/Native Sammelentität.*sensor.one.*20 °C.*sensor.two.*21 °C.*2 von 2/);
  preview.onclick();
  assert.equal(calls.at(-1).path,'preview');const sel=request.climate_reference,action=request.action;
  assert.equal(sel.area_id,'area-fixture');assert.equal(sel.role,'temperature');assert.equal(sel.selection.entity_id,g);
  respond({status:'preview',climate_reference:sel,action,ticket:'p',other_consumers_unknown:true});
  await Promise.resolve();await Promise.resolve();
  assert.ok(!confirm.hidden);assert.equal(calls.length,1);
  // A member is no longer available. A stale selection never becomes a
  // hidden partial group even before the next backend read.
  f.changeAt(b,'unavailable',new Date().toISOString(),fixture.temp);
  assert.ok(confirm.hidden);assert.ok(preview.disabled);
  assert.equal(calls.length,1);
  choice.value=f.row(a).member_id;choice.onchange();
  assert.ok(!preview.disabled);preview.onclick();
  const chosen=request;
  respond({status:'preview',climate_reference:chosen.climate_reference,action:chosen.action,ticket:'q',other_consumers_unknown:true});
  await Promise.resolve();await Promise.resolve();
  confirm.onclick();assert.equal(calls.at(-1).path,'execute');
  confirm.onclick();assert.equal(calls.filter(c=>c.path==='execute').length,1);
  respond({status:'completed',rule_definition_changed:false,reference_saved:{area_id:'area-fixture',role:'temperature',entity_id:a,member_id:f.row(a).member_id}});
  await Promise.resolve();await Promise.resolve();assert.equal(refreshed,1);
  assert.deepEqual(f.calls,[]);
});

test('Klima · vorhandene Referenz oder unvollständiges Gruppenzeugnis niemals ersetzbar',async()=>{
  for(const flags of [{configured:true},{badSources:true}]){
    const fixture=climateFirstFixture(flags),f=await mount(fixture.opts);
    assert.equal(attr(f.panel,'firstClimateReference','temperature'),undefined);
  }
  const fixture=climateFirstFixture({unavailable:true}),f=await mount(fixture.opts);
  const box=attr(f.panel,'firstClimateReference','temperature');
  const choice=attr(box,'climateFirstChoice','temperature'),preview=attr(box,'firstClimatePreview','temperature');
  choice.value=f.row(fixture.ids[2]).member_id;choice.onchange();
  assert.ok(preview.disabled);assert.match(words(box),/keine Erstzuordnung/i);
  assert.deepEqual(f.calls,[]);
});


test('Klima-Erstzuordnung · explizite Labelherkunft pro Einzel- und Sammelquelle, keine Herleitung aus effektiven Labels',async()=>{
  const fixture=climateFirstFixture(),[a,b,g]=fixture.ids,prepare=fixture.opts.prepareTiles;
  const device='a'.repeat(32),label={label_id:'room',name:'Room'};
  const f=await mount({...fixture.opts,devices:[{id:device,area_id:'area-fixture',labels:['room'],brain_labels:[label]}],
    prepareTiles:(entities,states)=>{
      const result=prepare(entities,states);
      entities.find(r=>r.entity_id===a).device_id=device;
      entities.find(r=>r.entity_id===a).brain_labels=[];
      entities.find(r=>r.entity_id===b).brain_labels=[label];
      // The group's effective room label alone cannot prove it was directly
      // assigned; the source provenance remains explicit and independent.
      return result;
    }});
  const box=attr(f.panel,'firstClimateReference','temperature'),choice=attr(box,'climateFirstChoice','temperature');
  choice.value=f.row(a).member_id;choice.onchange();
  assert.match(words(box),/Über eindeutiges HA-Gerätelabel zugeordnet/);
  choice.value=f.row(g).member_id;choice.onchange();
  assert.match(words(box),/Labelherkunft hier nicht separat ausgewiesen/);
  assert.match(words(box),/sensor.one · 20 °C · Über eindeutiges HA-Gerätelabel zugeordnet/);
  assert.match(words(box),/sensor.two · 21 °C · Direktes HA-Zonenlabel/);
  assert.deepEqual(f.calls,[]);
});

test('Lichtziel-Konfiguration nennt denselben belegten Gegenregelgrund wie Warum, ohne fremde oder partielle Gegenregel zu behaupten',async()=>{
  const a='automation.clock_a',b='automation.clock_b',other='light.other_module',on=step('action','light.turn_on',lamp);
  const start={...presence,from:'off',to:'on'},at=(after,before)=>step('condition','time',null,{after,before});
  const day=at('18:00','23:00'),overlap=at('19:00','22:00'),apart=at('06:00','07:00');
  for(const mode of ['opposing','separate','partial','competing']){
    const programs={[a]:rule('a',start,day,on),[b]:rule('b',start,mode==='separate'?apart:overlap,
      mode==='competing'?on:light)};
    if(mode==='partial')programs[b].partial=true;
    const f=await mount({view:'light',extra:[[other,'off']],enabled:[a,b],programs,
      prepareTiles:rows=>{for(const r of rows)if([lamp,other].includes(r.entity_id))r.light_kind='leaf';}});
    const section=()=>attr(f.panel,'lightTargetDirection','entered');
    const choose=eid=>{
      for(const row of [lamp,other]){
        const box=attr(section(),'lightTargetChoice',f.row(row).member_id),selected=row===eid;
        if(box.checked!==selected){box.checked=selected;box.onchange();}
      }
      return attr(section(),'lightTargetMatch',eid);
    };
    const exact=choose(lamp);
    assert.ok(exact,mode);
    const warning=attr(exact,'lightTargetOpposition',lamp);
    const competing=attr(exact,'lightTargetCompeting',lamp);
    if(mode==='opposing'){
      assert.ok(warning,mode);
      assert.match(words(warning),/Möglicher Gegenbefehl.*automation.clock_a.*automation.clock_b.*Gleicher Präsenzwechsel.*überlappende Zeiten.*Priorität in HA prüfen/);
    }else assert.equal(warning,undefined,mode);
    assert.equal(!!competing,mode==='competing',mode);
    assert.ok(!attr(exact,'lightTargetDraft',lamp));
    const unrelated=choose(other);
    assert.ok(unrelated);
    assert.ok(!attr(unrelated,'lightTargetOpposition',other));
    assert.ok(!attr(unrelated,'lightTargetCompeting',other));
    if(mode==='opposing'){
      const text=words(warning);
      f.open('rules');
      const select=find(f.panel,n=>n.dataset.lightTarget!==undefined);
      select.value=lamp;select.onchange();
      assert.match(words(attr(f.panel,'lightWhy',lamp)),/Möglicher Gegenbefehl/);
      assert.ok(words(attr(f.panel,'lightWhy',lamp)).includes(text),'same exact explanation');
    }
    assert.ok(!f.editor.open);assert.deepEqual(f.calls,[]);
  }
});


test('Anker-Altquelle zeigt konkrete weitere Zonen ohne Freigabe und verwirft unbelegte Zuordnungen',async()=>{
  const existing='binary_sensor.pir',shared='binary_sensor.shared',other='binary_sensor.more',farAnchor='binary_sensor.far_anchor';
  const extra=[[existing,'on',{device_class:'motion'}],[shared,'on',{device_class:'motion'},['room','far']],
    [other,'off',{device_class:'motion'}],[farAnchor,'off',{device_class:'occupancy'},['habitus_zone','far']]];
  let resolve,body,pick,far;
  const f=await mount({view:'presence',extra,prepareTiles:entities=>{
    pick=id=>({entity_id:id,member_id:'registry:'+entities.find(e=>e.entity_id===id).id,revision:'a'.repeat(64)});
    far={zone_id:'ha-zone-'+entities.find(e=>e.entity_id===farAnchor).id,label_id:'far'};
    const configured_reference={...pick(anchor),source_ids:[pick(existing),pick(shared)],group:true};
    return {reference_roles:[{zone_id:'ha-zone-'+entities[0].id,label_id:'room',role:'zone-presence',configured_reference,
      candidates:[configured_reference,pick(existing),pick(shared),pick(other)],complete:true}]};
  },reuseReview:entities=>{
    const reviews=reuseFixture([{id:existing,kind:'presence'},{id:shared,kind:'presence',shared:true},{id:other,kind:'presence'}])(entities);
    reviews[0].anchorSources=[existing,shared].map(eid=>({entity_id:eid,member_id:pick(eid).member_id}));return reviews;
  },serviceRequest:(path,request)=>{assert.equal(path,'zone-services');body=request;return new Promise(r=>resolve=r);}});
  const draft=()=>attr(f.panel,'presenceSourceDraft',''),output=()=>attr(draft(),'presenceAnchorReview','');
  const box=()=>attr(draft(),'presenceAnchorCheck','');
  assert.equal(attr(draft(),'presenceSourceChoice',f.row(shared).member_id),undefined);
  const ordinary=r=>({...r,local:true,state:'on',shared:false,other_zones:[]});
  const reply=()=>({status:'presence_source_review',zone_id:body.zone_id,label_id:body.label_id,effect:'none',write_supported:false,
    all_consumers_proven:false,configured_group_operator:null,mode:'draft',native_group:true,anchor:ordinary(body.anchor),
    selection:body.selection.map(ordinary),existing:[ordinary(pick(existing)),{...ordinary(pick(shared)),shared:true,other_zones:[far]}],
    examples:{existing:{any:'on',all:'on'},selection:{any:'on',all:'on'}},consumers:[],external_count:0,consumer_status:'literal-read'});
  box().onclick();resolve(reply());await Promise.resolve();await Promise.resolve();
  assert.match(words(output()),/binary_sensor.shared · Ein · Mehreren Zonen zugeordnet · auch far/);
  assert.match(words(output()),/keine freigegebene Änderung am Anker/i);
  assert.deepEqual(f.calls,[]);
  box().onclick();const wrong=reply();wrong.existing[1].other_zones=[{zone_id:'ha-zone-'+'f'.repeat(32),label_id:'foreign'}];
  resolve(wrong);await Promise.resolve();await Promise.resolve();
  assert.equal(words(output()).trim(),'');
  assert.deepEqual(f.calls,[]);
});

test('AP16: Alternativauslöser und lokaler Abschaltbefehl in derselben partiellen Regel bleiben Konfiguration',async()=>{
  const id='automation.local_end',timer='timer.local_hold',helper='input_boolean.mode',script='script.local_end';
  const build=()=>({...rule('d',{...step('trigger','timer.finished',timer),trigger_position:2},
    {...step('trigger','time_pattern',null),trigger_position:3},
    {...step('trigger','homeassistant',null),trigger_position:4},
    {...step('trigger','event',null),trigger_position:5},step('condition','state',helper),
    step('condition','template',null),step('action',script,script),step('action','delay',null),
    step('action','input_boolean.turn_off',helper),step('action','timer.cancel',timer)),
    partial:true,edges:[[0,4],[1,4],[2,4],[3,4],[4,5],[5,6],[6,7],[7,8],[8,9]]});
  const extra=[[timer,'idle',{duration:'0:05:00'}],[helper,'on'],[script,'off']];
  const f=await mount({view:'presence',enabled:[id],programs:{[id]:build()},extra});
  const ruleCard=()=>attr(f.panel,'rule',id);
  const a=attr(ruleCard(),'configuredEndExcerpt',id);
  assert.ok(a);
  const original=words(a);
  for(const rx of [/Auslöser 1 \(HA-Auslöser 2\) · Timerablauf vorgesehen · timer\.local_hold/,
    /Periodische Prüfung · Intervall offen/,/HA-Lebenszyklus · Ereignis offen/,
    /HA-Ereignis · Art offen/,/Alternativen, keine Abfolge/,/Schritt 9.*Lokaler Boolean-Helfer input_boolean\.mode/,
    /Nicht ausgewertet: Bedingungserfüllung, Vorlagenauswertung, Skriptwirkung, Wartephase\./,
    /Kein Beleg für protokollierten Befehl oder beobachteten Zustandswechsel/])assert.match(original,rx);
  assert.doesNotMatch(original,/Wiederanlauf|Timer abgelaufen|Zweigwahl|Wiederholungsablauf|Anwesenheit (?:beendet|ausgeschaltet)/);
  button(f.panel,'Modulplan ansehen').onclick();
  const entry=attr(f.panel,'moduleRule',id),note=attr(entry,'configuredEndExcerpt',id);
  assert.equal(words(note),original);
  const jump=button(entry,'Zum Regelpfad');
  jump.onclick();
  assert.equal(f.doc.focus,find(ruleCard(),n=>n.className==='ps-path').querySelector('summary'));
  button(ruleCard(),'Zurück zu „Module verbinden“').onclick();
  assert.equal(f.doc.focus,jump);
  f.change(helper,'off',1);
  assert.equal(words(note),original,'a target state report is not a trace or cause');
  assert.deepEqual(f.calls,[]);
  assert.ok(!f.editor.open);

  for(const [label,mutate] of [
    ['untyped timer event',p=>p.steps[0]=step('trigger','event',timer)],
    ['foreign timer',p=>p.steps[0]=step('trigger','timer.finished','timer.foreign')],
    ['ambiguous timer',p=>p.steps[0]={kind:'trigger',label:'timer.finished',entity:null,references:[timer,'timer.foreign']}],
    ['other native action',p=>p.steps[8]=step('action','input_boolean.turn_on',helper)],
    ['foreign helper',p=>p.steps[8]=step('action','input_boolean.turn_off','input_boolean.foreign')],
    ['ambiguous target',p=>p.steps[8]={kind:'action',label:'input_boolean.turn_off',entity:null,references:[helper,'input_boolean.peer']}],
    ['only timer trigger',p=>{for(let i=1;i<=3;i++)p.steps[i]=step('condition','template',null);}]
  ]){
    const p=build();mutate(p);
    const q=await mount({view:'presence',enabled:[id],programs:{[id]:p},extra:[...extra,['input_boolean.peer','on']]});
    assert.equal(attr(q.panel,'configuredEndExcerpt',id),undefined,label);
    assert.deepEqual(q.calls,[]);
  }
});

test('AP16: Scope-, Schritt- und Revisionsdrift erzeugen keinen Abschalt-Hinweis',async()=>{
  const {configuredEndExcerpt}=await import(web+'ha-zone-controls.mjs');
  const id='automation.local_end',timer='timer.local_hold',helper='input_boolean.mode';
  const p={...rule('a',step('trigger','timer.finished',timer),step('trigger','homeassistant',null),
    step('action','input_boolean.turn_off',helper)),partial:true,edges:[[0,2],[1,2]]};
  const make=()=>mount({programs:{[id]:p},enabled:[id],extra:[[timer,'idle'],[helper,'on']]});
  const f=await make(),r=f.rules.find(r=>r.id===id);
  assert.ok(configuredEndExcerpt(f.zone,f.rules,r));
  for(const mutate of [
    r=>r.revision='b'.repeat(64),r=>r.program.startRevision='b'.repeat(64),
    r=>r.program.graph.scope.snapshot_id='stale',
    r=>r.program.moduleSteps[0].ids=[],
    r=>r.program.moduleSteps[2].primary='foreign',
    r=>r.refs.push({...r.refs[0],member_id:r.refs[0].member_id,snapshot_id:'stale'}),
  ]){
    const q=await make(),r=q.rules.find(r=>r.id===id);mutate(r);
    assert.equal(configuredEndExcerpt(q.zone,q.rules,r),null,String(mutate));
  }
  assert.equal(configuredEndExcerpt(f.zone,[r,r],r),null);
});

test('AP16: tatsächlich vorhandene Bedingungen, Zweige und opake Ablaufkategorien einzeln benennen',async()=>{
  const {configuredEndExcerpt}=await import(web+'ha-zone-controls.mjs');
  const id='automation.local_end',timer='timer.local_hold',helper='input_boolean.mode',script='script.local_end';
  const base=[step('trigger','timer.finished',timer),step('trigger','time_pattern',null)];
  const end=step('action','input_boolean.turn_off',helper);
  for(const [middle,expected] of [
    [[],[]],
    [[step('condition','state',helper)],['Bedingungserfüllung']],
    [[step('action','choose',null)],['Zweigwahl']],
    [[step('condition','template',null)],['Bedingungserfüllung','Vorlagenauswertung']],
    [[step('action',script,script)],['Skriptwirkung']],
    [[step('action','delay',null)],['Wartephase']],
    [[step('action','wait_template',null)],['Vorlagenauswertung','Wartephase']],
    [[step('action','wait_for_trigger',null)],['Wartephase']],
    [[step('action','repeat',null)],['Wiederholungsablauf']],
    [[step('condition','state',helper),step('action','if',null),step('condition','template',null),
      step('action',script,script),step('action','delay',null),step('action','repeat',null)],
      ['Bedingungserfüllung','Zweigwahl','Vorlagenauswertung','Skriptwirkung','Wartephase','Wiederholungsablauf']]
  ]){
    const p={...rule('a',...base,...middle,end),partial:true};
    const q=await mount({programs:{[id]:p},enabled:[id],extra:[[timer,'idle'],[helper,'on'],[script,'off']]});
    const r=q.rules.find(r=>r.id===id);
    assert.deepEqual(configuredEndExcerpt(q.zone,q.rules,r).open,expected);
    const note=attr(attr(q.panel,'rule',id),'configuredEndExcerpt',id);
    const actual=words(note);
    if(expected.length)assert.match(actual,new RegExp('Nicht ausgewertet: '+expected.join(', ')+'\\.'));
    else assert.doesNotMatch(actual,/Nicht ausgewertet:/);
    for(const category of ['Bedingungserfüllung','Zweigwahl','Vorlagenauswertung','Skriptwirkung','Wartephase','Wiederholungsablauf'])
      assert.equal(actual.includes(category),expected.includes(category),category);
    assert.deepEqual(q.calls,[]);
  }
});


const ap18Fixture=(options={})=>{
  const before='light.old',first='light.new_a',second='light.new_b',group='light.new_group',
    ruleId='automation.owned',otherId='automation.legacy',timer='input_number.minutes',
    threshold='input_number.lux',brightness='input_number.brightness',music='script.music';
  const trigger=step('trigger','state',anchor,{from:'off',to:'on',helper:timer,references:[anchor,timer]});
  const condition=step('condition','numeric_state',lux,{helper:threshold,references:[lux,threshold]});
  const time=step('condition','time',null,{after:'22:00:00',before:'06:00:00'});
  const branch=step('action','parallel',null);
  const target=step('action','light.turn_on',before,{helper:brightness,references:[before,brightness],branch:['Parallel 1']});
  const audio=step('action','script.turn_on',music,{branch:['Parallel 2']});
  const managed={...rule('a',trigger,condition,time,branch,target,audio),edges:[[0,1],[1,2],[2,3],[3,4],[3,5]],managed:true};
  const programs={[ruleId]:managed,...(options.programs??{})};
  const extra=[[before,'off'],[first,'off'],[second,'on'],[group,'on'],
    [timer,'7',{unit_of_measurement:'min'}],[threshold,'45',{unit_of_measurement:'lx'}],[brightness,'65',{unit_of_measurement:'%'}],[music,'off']];
  const prepareTiles=rows=>{
    for(const row of rows)if([before,first,second].includes(row.entity_id))row.light_kind='leaf';
    else if(row.entity_id===group){row.light_kind='group';row.platform='group';row.value_origin='group';}
  };
  const lightSets=rows=>{
    const ref=id=>'registry:'+rows.find(r=>r.entity_id===id).id;
    return [{zone_id:'ha-zone-'+rows[0].id,label_id:'room',total:2,groups:[ref(group)],members:[ref(first),ref(second)]}];
  };
  return {before,first,second,group,ruleId,otherId,timer,threshold,brightness,music,
    opts:{view:'light',extra,prepareTiles,lightSets,...options,programs,enabled:options.enabled??[ruleId]}};
};
const chooseAP18=(f,ids,when='entered')=>{
  const section=attr(f.panel,'lightTargetDirection',when);
  for(const n of all(section).filter(n=>n.dataset.lightTargetChoice!==undefined)){
    const checked=ids.some(id=>f.row(id).member_id===n.dataset.lightTargetChoice);
    if(n.checked!==checked){n.checked=checked;n.onchange();}
  }
  return section;
};

test('AP18: bewusster Zielwechsel derselben eigenen V1-Regel, Optionen aus der unveränderten Rezeptbasis und alter/neuer Zielbeleg',async()=>{
  const requests=[],x=ap18Fixture();
  let malformed='none',refresh=0;
  const f=await mount({...x.opts,refreshFixture:()=>++refresh,ruleRequest:async(path,data)=>{
    requests.push([path,data]);
    if(path==='rule-create')return {status:'rule_updated',entity_id:x.ruleId};
    const command={action:data.action,target:{entity_id:data.target}},script={action:'script.turn_on',target:{entity_id:data.music_script}};
    const reply={status:'rule_preview',ticket:'synthetic',editing:x.ruleId,recreate:false,legacy_count:0,
      definition:{alias:'Bestand',actions:[{parallel:[{sequence:[command]},{sequence:[script]}]}]},
      light_targets:data.light_targets,target_review:{kind:'group',members:data.light_targets.map(r=>r.entity_id)},
      replace_light_target:structuredClone(data.replace_light_target),helper_values:{duration:7,threshold:45,brightness:65}};
    if(malformed==='missing')delete reply.replace_light_target;
    if(malformed==='wrong')reply.replace_light_target.member_id='registry:'+'f'.repeat(32);
    if(malformed==='recreate')reply.recreate=true;
    if(malformed==='action')command.target.entity_id=x.before;
    return reply;
  }});
  const candidate=f.zone.programs.find(p=>p.row.entity_id===x.ruleId);
  assert.ok(candidate.recipe,JSON.stringify(candidate.moduleSteps));
  const section=chooseAP18(f,[x.first,x.second]);
  const match=attr(section,'lightTargetMatch',x.group);
  assert.ok(match);
  const b=attr(match,'lightTargetReplace',x.ruleId);
  assert.ok(attr(match,'lightTargetDraft',x.group),'new rule stays separately explicit');
  assert.ok(b,words(match));b.onclick();assert.ok(f.editor.open);
  const fields=find(f.editor,n=>n.tag==='fieldset'),check=button(f.editor,'Regel prüfen');
  assert.equal(fields.disabled,true);assert.match(words(f.editor),/Nur Lichtziel ersetzen.*Nur Zielwechsel · light.old → light.new_group/s);
  assert.match(words(f.editor),/Unverändert · Helfer input_number.minutes/);
  assert.match(words(f.editor),/Unverändert · sensor.sun · unter Helfer input_number.lux/);
  assert.match(words(f.editor),/Unverändert · HA-Ortszeit · ab 22:00 bis vor 06:00/);
  assert.match(words(f.editor),/Unverändert · script.music/);
  assert.equal(f.edit.open(candidate,null),false,'normal dirty edit must not downgrade replacement');
  assert.deepEqual(requests,[]);
  // Disabled controls may not accidentally replace a bound parameter.
  const dur=find(fields,n=>n.type==='number');dur.value='999';
  for(const fault of ['missing','wrong','recreate','action','none']){
    malformed=fault;await check.onclick();
    const [path,data]=requests.at(-1),old={entity_id:x.before,member_id:f.row(x.before).member_id,
      light_targets:[{entity_id:x.before,member_id:f.row(x.before).member_id}]};
    assert.equal(path,'rule-preview');
    assert.deepEqual(data.replace_light_target,old);
    assert.deepEqual(data.light_targets,[x.first,x.second].map(entity_id=>({entity_id,member_id:f.row(entity_id).member_id})));
    assert.deepEqual(data.edit,{entity_id:x.ruleId,revision:'a'.repeat(64)});
    assert.equal(data.target,x.group);assert.equal(data.minutes,7);assert.equal(data.lux,lux);assert.equal(data.below,45);
    assert.deepEqual(data.helpers,{duration:x.timer,threshold:x.threshold,brightness:x.brightness});
    assert.deepEqual(data.time_window,{after:'22:00',before:'06:00'});assert.equal(data.music_script,x.music);
    const save=all(f.editor).find(n=>n.tag==='button'&&['In HA anlegen und aktivieren','Nur Lichtziel in HA ersetzen'].includes(n.textContent));
    assert.equal(save.hidden,fault!=='none',fault);
  }
  const save=button(f.editor,'Nur Lichtziel in HA ersetzen'),accept=find(f.editor,n=>n.type==='checkbox');
  assert.ok(save&&!save.hidden&&save.disabled);
  await save.onclick();assert.equal(requests.length,5,'without confirm no request');
  accept.checked=true;accept.onchange();await save.onclick();
  assert.deepEqual(requests.at(-1),['rule-create',{ticket:'synthetic',edit:true}]);assert.equal(refresh,1);
  assert.deepEqual(f.calls,[]);
});

test('AP18: Fremdregel, deaktivierte Regel, überlappende oder veraltete Zielbelege sind kein Zielwechsel',async()=>{
  const first=ap18Fixture(),ruleId=first.ruleId;
  for(const [caption,options] of [
    ['foreign',{programs:{[ruleId]:{...first.opts.programs[ruleId],managed:false}}}],
    ['disabled',{enabled:[]}],
    ['incomplete',{incomplete:true}]
  ]){
    const x=ap18Fixture(options),f=await mount(x.opts),section=chooseAP18(f,[x.first,x.second]);
    assert.ok(!attr(section,'lightTargetReplace',ruleId),caption);
  }
  const x=ap18Fixture(),calls=[];
  const f=await mount({...x.opts,ruleRequest:async(...a)=>{calls.push(a);return {};}});
  const section=chooseAP18(f,[x.first,x.second]);
  const b=attr(section,'lightTargetReplace',x.ruleId);assert.ok(b);
  b.onclick();const check=button(f.editor,'Regel prüfen');
  f.change(x.before,'unavailable');
  assert.ok(!attr(section,'lightTargetReplace',x.ruleId));await check.onclick();assert.deepEqual(calls,[]);
  const p=f.zone.programs.find(p=>p.row.entity_id===x.ruleId);
  const refs=id=>({entity_id:id,member_id:f.row(id).member_id});
  const newRefs=[refs(x.first),refs(x.second)],old={...refs(x.before),light_targets:[refs(x.before)]};
  assert.equal(f.edit.canRetarget(p,{target:x.group,when:'entered',refs:newRefs,replace:old}),false);
  assert.equal(f.edit.canRetarget(p,{target:x.group,when:'left',refs:newRefs,replace:old}),false);
  assert.equal(f.edit.canRetarget(p,{target:x.group,when:'entered',refs:newRefs,replace:{...refs(x.group),light_targets:newRefs}}),false);
  assert.deepEqual(f.calls,[]);
});


test('AP18: AUS-Gruppenziel zu Einzellicht, veraltete Antwort und getrennte EIN-Auswahl',async()=>{
  const base=ap18Fixture(),ruleId=base.ruleId;
  const program={...rule('a',step('trigger','state',anchor,{from:'on',to:'off',minutes:5}),
    step('action','light.turn_off',base.group)),managed:true};
  const x=ap18Fixture({programs:{[ruleId]:program}});
  const requests=[];let resolve;
  const f=await mount({...x.opts,ruleRequest:async(path,data)=>{
    requests.push([path,data]);return requests.length===1?new Promise(r=>resolve=r):{};
  }});
  const section=chooseAP18(f,[x.before],'left');
  assert.equal(attr(attr(f.panel,'lightTargetDirection','entered'),'lightTargetChoice',f.row(x.before).member_id).checked,false);
  const match=attr(section,'lightTargetMatch',x.before);
  const change=attr(match,'lightTargetReplace',ruleId);assert.ok(change,words(match));change.onclick();
  const check=button(f.editor,'Regel prüfen'),pending=check.onclick();
  const [path,data]=requests[0];
  assert.equal(path,'rule-preview');
  assert.equal(data.action,'light.turn_off');assert.equal(data.when,'left');assert.equal(data.minutes,5);
  assert.equal(data.target,x.before);assert.equal(data.replace_light_target.entity_id,x.group);
  assert.deepEqual(data.replace_light_target.light_targets.map(r=>r.entity_id),[x.first,x.second]);
  assert.match(words(f.editor),/Bisherige Einzelziele · light.new_a, light.new_b · Neue Einzelziele · light.old/);
  const reply={status:'rule_preview',ticket:'synthetic',editing:ruleId,recreate:false,legacy_count:0,
    definition:{alias:'Bestand',actions:[{action:data.action,target:{entity_id:data.target}}]},
    light_targets:data.light_targets,replace_light_target:data.replace_light_target};
  // A new native source loss during a pending reply invalidates either
  // end of the draft; the pending response cannot grant a write ticket.
  f.change(x.before,'unavailable');resolve(reply);await pending;
  assert.ok(all(f.editor).find(n=>n.tag==='button'&&n.textContent==='In HA anlegen und aktivieren').hidden);
  assert.deepEqual(requests.map(([p])=>p),['rule-preview']);assert.deepEqual(f.calls,[]);
  f.change(x.before,'off',2);
  // Automations' enabled state is a snapshot field, not a liveBinary
  // delta. Directly mutate the retained binding to test the stale guard.
  f.zone.input.scopeAliasInput.preparation.registry_member_links.find(r=>r.entity_id===ruleId).stock_member.state='off';
  await check.onclick();assert.equal(requests.length,1,'no preview when existing rule disabled');
});

test('AP18: linked clock/offset remains an exact part of the target-only payload; unsupported modes cannot smuggle an edit',async()=>{
  const x=ap18Fixture(),f=await mount(x.opts);
  const {ruleInput,ruleWalk}=await import(web+'ha-rules.mjs');
  const pair={after:'input_datetime.start',before:'input_datetime.end'};
  f.zone.timeDraft={sources:new Map([[1,{entity_id:pair.after,kind:'clock',value:'22:00:00'}],
    [2,{entity_id:pair.before,kind:'clock',value:'06:00:00'}]])};
  const refs=id=>({entity_id:id,member_id:f.row(id).member_id});
  const fields={when:'entered',action:'light.turn_on',target:x.group,minutes:3,lux:null,below:null,
    time_helpers:pair,time_offset_minutes:-30,edit:{entity_id:x.ruleId,revision:'a'.repeat(64)},
    light_targets:[refs(x.first),refs(x.second)],replace_light_target:{...refs(x.before),light_targets:[refs(x.before)]}};
  const result=ruleInput(f.zone,'scope',fields);
  assert.deepEqual(result.time_helpers,pair);assert.equal(result.time_offset_minutes,-30);
  assert.deepEqual(result.replace_light_target,fields.replace_light_target);
  assert.equal(ruleWalk(f.zone,fields,{transition:'entered',elapsed:3,light:0,time:'21:31'}).status,'would_run');
  assert.equal(ruleWalk(f.zone,fields,{transition:'entered',elapsed:3,light:0,time:'21:29'}).status,'outside');
  for(const delta of [{edit:undefined},{recipe_version:2},{color_temperature:{}},{freeze_time_helpers:pair},{presence_source:anchor},
    {replace_light_target:{...refs(x.group),light_targets:fields.light_targets}},
    {replace_light_target:{...refs(x.first),light_targets:[refs(x.first)]}}])
    assert.throws(()=>ruleInput(f.zone,'scope',{...fields,...delta}));
  f.zone.timeDraft.sources.get(1).value='unknown';
  assert.throws(()=>ruleInput(f.zone,'scope',fields));
});


const healthShared='light.health_shared',healthCase='health:'+'a'.repeat(32),healthOther='binary_sensor.other_anchor';
function healthFixture(variant='ok'){
  return {
    extra:[[healthShared,'unavailable',{},['room','far']],[healthOther,'off',{device_class:'occupancy'},['habitus_zone','far']]],
    withBrain:true,view:'light',
    programs:{'automation.local_health':rule('a',step('trigger','state',anchor,{from:'off',to:'on',minutes:1}),
      step('action','light.turn_on',healthShared))},enabled:['automation.local_health'],
    prepareTiles:rows=>{
      const id=eid=>'ha-zone-'+rows.find(r=>r.entity_id===eid).id;
      const member='registry:'+rows.find(r=>r.entity_id===healthShared).id;
      const counts=(total,reported,unavailable,unknown=0,conflict=0)=>({total,reported,unavailable,unknown,conflict});
      const incident={incident_id:healthCase,member_id:member,zone_ids:[id(anchor),id(healthOther)],
        kind:'report_unavailable',sample_at:'2027-01-01T10:00:00Z',sample_basis:'ha_last_updated',
        intent:'unknown',expectation:'none',evidence:'ha_report',stages:[],status:'reported_unavailable',
        relevance:'configured_path',zone_relevance:{[id(anchor)]:'configured_path',[id(healthOther)]:'inventory_only'}};
      let health={schema:1,scope_valid:true,stream_valid:true,as_of:'2027-01-01T10:01:00Z',
        summary:{counts:counts(7,6,1),device_count:0,incident_count:1,functional_notice_count:1,inventory_notice_count:0,detail_count:1,detail_truncated:false},
        zones:[{zone_id:id(anchor),counts:counts(5,4,1),device_count:0,incident_count:1,functional_notice_count:1,inventory_notice_count:0,detail_count:1,detail_truncated:false},
          {zone_id:id(healthOther),counts:counts(3,2,1),device_count:0,incident_count:1,functional_notice_count:0,inventory_notice_count:1,detail_count:1,detail_truncated:false}],
        incidents:[incident],incident_total:1,truncated:false};
      if(variant==='owner-absent')return {};
      if(variant==='scope-invalid')health={...health,scope_valid:false,stream_valid:false,as_of:null,summary:null,zones:[],incidents:[],incident_total:0};
      if(variant==='stream-unknown')health={...health,stream_valid:false,
        summary:{counts:counts(7,0,0,7),device_count:0,incident_count:0,functional_notice_count:0,inventory_notice_count:0,detail_count:0,detail_truncated:false},
        zones:health.zones.map(r=>({...r,counts:counts(r.counts.total,0,0,r.counts.total),incident_count:0,
          functional_notice_count:0,inventory_notice_count:0,detail_count:0,detail_truncated:false})),
        incidents:[],incident_total:0};
      if(variant==='wrong-member')incident.member_id='registry:'+'f'.repeat(32);
      if(variant==='missing-zone'){incident.zone_ids=incident.zone_ids.slice(0,1);delete incident.zone_relevance[id(healthOther)];}
      if(variant==='signal-not-live'){incident.kind='signal_path_review';incident.status='path_not_observed';incident.intent='physical';}
      if(variant==='duplicate'){
        health.incidents.push({...incident});health.incident_total=health.summary.incident_count=health.summary.detail_count=2;
        health.summary.functional_notice_count=2;
        for(const z of health.zones){z.incident_count=z.detail_count=2;if(z.zone_id===id(anchor))z.functional_notice_count=2;else z.inventory_notice_count=2;}
      }
      if(variant==='truncated'){
        health.incident_total=health.summary.incident_count=377;
        Object.assign(health.summary,{counts:counts(400,23,377),functional_notice_count:1,inventory_notice_count:376,detail_truncated:true});
        Object.assign(health.zones[0],{counts:counts(400,23,377),incident_count:377,inventory_notice_count:376,detail_truncated:true});
        health.truncated=true;
      }
      if(variant==='priority-conflict')incident.zone_relevance[id(healthOther)]='configured_reference';
      return {health};
    }
  };
}
test('Health H01: derselbe konkrete Vorfall in Haus, Zone, Brain und Segment · Rückweg und konfigurierter Bezug',async()=>{
  const f=await mount(healthFixture());
  const house=attr(f.host,'healthSurface','house'),zone=attr(f.host,'healthSurface','zone'),brain=attr(f.brain,'healthSurface','brain');
  assert.ok(house&&zone&&brain);assert.equal(f.health.incident_total,1);
  const scope=f.zone.scope,segment=f.live.healthPanel(f.host,'segment',scope);
  assert.ok(segment);const surfaces=[house,zone,brain,segment.element];
  for(const panel of surfaces){
    const select=attr(panel,'healthIncident',healthCase);
    assert.ok(select);assert.match(select.textContent,/HA meldet nicht verfügbar.*light.health_shared/);
    select.onclick();
    const detail=attr(panel,'healthSelectedIncident',healthCase);assert.ok(detail&&!detail.hidden);
    const text=words(detail);
    assert.match(text,/Letztes HA-Update \(kein Heartbeat\)/);
    assert.match(text,/room.*light.health_shared.*Konfigurierter Regelpfad.*far.*light.health_shared.*Inventurhinweis/s);
    assert.match(text,/Konfigurierte Regelbezüge zum betroffenen Mitglied · prüfenswert, kein Ausfall- oder Laufbeleg/);
    assert.match(text,/automation.local_health · Schritt 2 · light.turn_on/);
    assert.match(text,/Nicht belegt: physischer Tastendruck, erwartete Signalfolge, Transportfehler, Ursache oder Wirkung/);
    assert.equal(f.doc.focus,find(detail,n=>n.tag==='h3'));
    const back=attr(detail,'healthReturn',healthCase);assert.ok(back);back.onclick();
    assert.equal(f.doc.focus,select);
    assert.ok(!attr(panel,'healthSelectedIncident',healthCase));
    assert.match(words(panel),/Aus ist eine Zustandsmeldung, kein fehlendes Tastensignal/);
  }
  assert.equal(all(house).filter(n=>n.dataset.healthIncident===healthCase).length,1);
  const far=f.zones.find(z=>z.scope.tag==='far');
  const remote=f.live.healthPanel(f.host,'segment',far.scope);
  const remoteNotice=attr(remote.element,'healthIncident',healthCase);
  assert.match(remoteNotice.textContent,/Inventurhinweis · funktionaler Bezug nicht belegt/);
  assert.match(words(remote.element),/0 mit belegtem Konfigurationsbezug; 1 weitere Inventurhinweise/);
  remote.setScope(f.zone.scope);
  assert.match(attr(remote.element,'healthIncident',healthCase).textContent,/Konfigurierter Regelpfad/);

  assert.deepEqual(f.calls,[]);
  const marker=f.doc.createElement('button');f.host.append(marker);
  assert.ok(segment.focusMember(f.row(healthShared).member_id,marker));
  const open=attr(segment.element,'healthOriginal',f.row(healthShared).member_id);assert.ok(open);open.onclick();
  assert.deepEqual(f.calls,[['member',f.row(healthShared).member_id]]);
  attr(segment.element,'healthReturn',healthCase).onclick();
  assert.equal(f.doc.focus,marker);
});

test('Health H01: akzeptierte neuere Meldung/Streamverlust entwertet denselben Vorfall ohne neue Diagnose oder Handlungslink',async()=>{
  const {ageHealth}=await import(web+'ha-zone-data.mjs'),f=await mount(healthFixture()),zone=attr(f.host,'healthSurface','zone');
  const select=attr(zone,'healthIncident',healthCase);select.onclick();
  const open=attr(zone,'healthOriginal',f.row(healthShared).member_id);
  assert.ok(open&&!open.disabled);
  const member=f.row(healthShared).member_id;
  assert.equal(ageHealth(f.health,new Map([[member,{state:'off'}]])),true);
  f.live.refreshHealth();
  assert.equal(open.disabled,true);open.onclick();assert.deepEqual(f.calls,[]);
  assert.equal(select.dataset.healthState,'historical');
  assert.match(words(zone),/Neuere Meldung übernommen.*früheren Abruf/);
  assert.equal(ageHealth(f.health,new Map(),true),true);f.live.refreshHealth();
  assert.match(words(zone),/Alter Abrufstand · Ereignisabgleich nicht vollständig/);
  assert.match(words(zone),/keine aktuelle Funktionsdiagnose/i);
  assert.equal(f.health.incidents.length,1);assert.equal(f.health.incidents[0].incident_id,healthCase);
});

test('Health H01: fehlende Owner-Projektion, offene Abdeckung, ungebundene/mehrdeutige Meldungen und truncation bleiben klar getrennt',async()=>{
  for(const variant of ['owner-absent','scope-invalid','stream-unknown','wrong-member','missing-zone','signal-not-live','duplicate','truncated','priority-conflict']){
    const f=await mount(healthFixture(variant)),house=attr(f.host,'healthSurface','house');
    if(variant==='owner-absent'){assert.equal(house,undefined);assert.equal(f.health,null);continue;}
    assert.ok(house,variant);
    const hit=attr(house,'healthIncident',healthCase),text=words(house);
    if(variant==='truncated'){
      assert.ok(hit);assert.match(text,/1 mit belegtem Konfigurationsbezug; 376 weitere Inventurhinweise/);assert.match(text,/Meldungshinweise insgesamt: 377; 1 Details.*Weitere Details können fehlen/);assert.doesNotMatch(text,/377 (?:Defekte|Funktionsausfälle|Funktionsvorfälle)/);continue;
    }
    assert.equal(hit,undefined,variant);
    assert.equal(find(house,n=>n.dataset.healthOriginal!==undefined),undefined,variant);
    if(variant==='scope-invalid')assert.match(text,/Abdeckung offen.*Keine eindeutig zugeordnete Health-Abdeckung/s);
    if(variant==='stream-unknown')assert.match(text,/Ereignisabgleich offen.*7 unklar.*Keine aktuelle Funktionsdiagnose|Ereignisabgleich offen.*Keine aktuelle Funktionsdiagnose.*7 unklar/s);
    if(['wrong-member','missing-zone','signal-not-live','duplicate','priority-conflict'].includes(variant))
      assert.match(text,/0 Details in dieser Ansicht auflösbar/);
    assert.deepEqual(f.calls,[]);
  }
});

function matterHealthFixture(variant='ok'){
  const f=healthFixture(variant==='gap'?'stream-unknown':'ok'),base=f.prepareTiles;
  f.prepareTiles=rows=>{
    const {health}=base(rows),counts=(r=1,u=0,x=0,c=0)=>({total:r+u+x+c,reported:r,unavailable:u,unknown:x,conflict:c});
    health.summary.device_count=1;for(const z of health.zones)z.device_count=1;
    const matter_map={schema:1,source:'admitted_native_matter_registry',scope_valid:true,stream_valid:health.stream_valid,
      as_of:health.as_of,inventory:{counts:counts(),device_count:1},zones:health.zones.map(z=>({zone_id:z.zone_id,counts:counts(),device_count:1})),
      map:{route_kind:'matter_network_map',reason:'verified_core_route',topology_status:'not_loaded',collected_at:null,server_support:'unknown'}};
    if(variant==='gap'){
      matter_map.inventory.counts=counts(0,0,1);matter_map.zones.forEach(z=>z.counts=counts(0,0,1));
      Object.assign(matter_map.map,{route_kind:null,reason:'stream_unverified'});
    }
    if(variant==='empty'){
      matter_map.inventory={counts:counts(0),device_count:0};matter_map.zones.forEach(z=>Object.assign(z,{counts:counts(0),device_count:0}));
      Object.assign(matter_map.map,{route_kind:null,reason:'no_admitted_device'});
    }
    if(variant==='unverified-version')Object.assign(matter_map.map,{route_kind:null,reason:'version_unverified'});
    if(variant==='wrong-time')matter_map.as_of='2027-01-01T10:01:01Z';
    if(variant==='foreign')matter_map.zones[1].zone_id='ha-zone-'+'b'.repeat(32);
    if(variant==='scope-subset')matter_map.zones.pop();
    if(variant==='too-many-reports')matter_map.inventory.counts=counts(99);
    if(variant==='too-many-zone-devices')matter_map.zones[0].device_count=2;
    if(variant==='mismatched-stream')health.stream_valid=false;
    if(variant==='wire-url')matter_map.map.url='https://foreign.invalid';
    if(variant==='scope-invalid')Object.assign(health,{scope_valid:false,summary:null,zones:[],incidents:[],incident_total:0});
    if(variant==='owner-absent')return {matter_map};
    return {health,matter_map};
  };
  return f;
}
test('Health H02: Matter inventory only in House/System, same scoped snapshot, passive no topology or native action',async()=>{
  for(const variant of ['ok','gap','empty','unverified-version']){
    const f=await mount(matterHealthFixture(variant));
    assert.ok(f.health.matterMap,variant);
    const house=attr(f.host,'healthSurface','house'),zone=attr(f.host,'healthSurface','zone'),brain=attr(f.brain,'healthSurface','brain');
    const locate=n=>find(n,x=>x.className==='ps-health-matter');
    const panel=locate(house);assert.ok(panel,variant);
    assert.equal(locate(zone),undefined);assert.equal(locate(brain),undefined);
    assert.equal(locate(f.live.healthPanel(f.host,'segment',f.zone.scope).element),undefined);
    assert.match(words(panel),/Matter · zugelassene Inventur/);
    assert.match(words(panel),/Letzte Topologiekarte in PilotSuite: nicht geladen/);
    assert.match(words(panel),/Keine Aussage über Erreichbarkeit, Mesh-Verbindungen oder Funkqualität/);
    assert.match(words(panel),/eigene Datenerfassung starten/);
    assert.equal(find(panel,n=>n.tag==='button'),undefined,'standalone fake host not native');
    assert.equal(find(panel,n=>n.tag==='a'),undefined);
    assert.deepEqual(f.calls,[]);
  }
});
test('Health H02: reject detached Matter DTO scope, counts, time, stream, fabricated route and absent Owner',async()=>{
  for(const variant of ['wrong-time','foreign','scope-subset','too-many-reports','too-many-zone-devices','mismatched-stream','wire-url','scope-invalid','owner-absent']){
    const f=await mount(matterHealthFixture(variant));
    assert.ok(!f.health?.matterMap,variant);
    assert.equal(find(f.host,x=>x.className==='ps-health-matter-fold'),undefined,variant);
    assert.deepEqual(f.calls,[]);
  }
});
test('Health H02: interruption immediately withdraws native map offer; retained counts never new diagnosis',async()=>{
  const {ageHealth}=await import(web+'ha-zone-data.mjs'),f=await mount(matterHealthFixture());
  const house=attr(f.host,'healthSurface','house'),fold=find(house,n=>n.className==='ps-health-matter-fold');
  assert.ok(fold);
  assert.ok(Object.isFrozen(f.health.matterMap.map)&&Object.isFrozen(f.health.matterMap.zones));
  ageHealth(f.health,new Map(),true);f.live.refreshHealth();
  assert.equal(find(fold,n=>n.className==='ps-health-matter'),undefined);
  assert.match(words(fold),/Matter-Abrufstand nicht mehr bestätigt.*Keine gültige Originalkartenfreigabe/s);
  assert.equal(find(fold,n=>n.tag==='button'),undefined);
  assert.deepEqual(f.calls,[]);
});


// H03 uses the actual verified effect reducer as Brain, never a fabricated
// incidence or a locally recomputed cause. Both zone labels deliberately
// refer to the same admitted rule, raw source and target.
async function mountObservedHealth(lightKind){
  const {verifiedActiveEffects}=await import(web+'ha-zone-data.mjs'),f=healthFixture(),base=f.prepareTiles;
  const source='binary_sensor.h03_motion',aid='automation.h03_effect';
  f.extra[0][1]='off';f.extra.push([source,'off',{device_class:'motion'},['room','far']]);f.programTags=['room','far'];
  f.programs={[aid]:rule('a',step('trigger','state',source,{from:'off',to:'on'}),step('action','light.turn_on',healthShared))};f.enabled=[aid];
  f.prepareTiles=rows=>{
    if(lightKind!==undefined)rows.find(e=>e.entity_id===healthShared).light_kind=lightKind;
    const {health}=base(rows);health.as_of='2027-01-01T10:00:00Z';health.incidents=[];health.incident_total=0;
    for(const entry of [health.summary,...health.zones]){
      entry.counts.reported+=entry.counts.unavailable;entry.counts.unavailable=0;
      Object.assign(entry,{incident_count:0,functional_notice_count:0,inventory_notice_count:0,detail_count:0,detail_truncated:false});
    }
    return {health};
  };
  const mounted=await mount(f),member=id=>mounted.row(id).member_id,rev='a'.repeat(64),ts=n=>'2027-01-01T10:00:0'+n+'Z';
  const events={connected:true,gap:false,signal:rev,structure:rev,revision:rev,snapshot_revision:rev};
  const claims=mounted.zones.map(z=>({zone_id:z.scope.zone_id,label_id:z.scope.tag,entity_id:aid,
    revision:rev,source_member_id:member(source),target_member_id:member(healthShared),operation:'light.turn_on',
    source_at:ts(1),observed_at:ts(2),current_at:ts(2),state:'on'}));
  const apply=(raw,ev=events)=>{
    const proven=verifiedActiveEffects(mounted.zones,raw,ev);
    for(const view of mounted.facts.values())for(const item of view.rules)item.activeEffects=proven.get(item.program)??[];
    mounted.live.refreshHealth();return proven;
  };
  mounted.change(source,'on',1);mounted.change(healthShared,'on',2);
  return {...mounted,source,aid,claims,apply,events,ts};
}
test('Health H03: current shared rule witness, exact trigger/operation/target and local scope; not an incident or physical intent',async()=>{
  const f=await mountObservedHealth(),house=attr(f.host,'healthSurface','house'),zone=attr(f.host,'healthSurface','zone'),brain=attr(f.brain,'healthSurface','brain');
  const seg=f.live.healthPanel(f.host,'segment',f.zone.scope);
  const flow=p=>find(p,n=>n.className==='ps-health-flow'),allFlows=[house,zone,brain,seg.element].map(flow);
  for(const p of allFlows){assert.ok(p);assert.match(words(p),/Keine derzeit durchgängig belegte HA-Wirkungskette/);}
  assert.equal(f.health.incident_total,0);
  assert.equal(f.apply([]).size,0,'equal ON readings are not a witness');
  const map=f.apply(f.claims);assert.equal(map.size,2);
  for(const p of allFlows){
    assert.equal(all(p).filter(n=>n.className==='ps-health-flow-item').length,1,'same shared witness once per view');
    let text=words(p);
    assert.match(text,/binary_sensor.h03_motion.*HA meldete aus → an.*automation.h03_effect.*zugehöriger HA-Start beobachtet.*light.turn_on.*Einzelziel-Aufruf beobachtet.*light.health_shared.*Zustandswechsel bestätigt: on/s);
    assert.match(text,/kein physischer Tastendruck, keine Bedienabsicht und kein Fehler aus einer AUS-Meldung oder einer fehlenden Kette/);
    assert.match(text,/Einzelzeitpunkte werden in diesem Beleg nicht übertragen/);
    assert.equal(find(p,n=>n.tag==='button'),undefined,'passive only');
    assert.equal(find(p,n=>n.dataset.healthIncident!==undefined),undefined);
  }
  assert.match(words(allFlows[0]),/room, far|far, room/);
  const far=f.zones.find(z=>z.scope.tag==='far');f.live.healthPanel(f.host,'segment',far.scope);
  seg.setScope(far.scope);assert.match(words(flow(seg.element)),/far/);assert.doesNotMatch(words(flow(seg.element)),/room, far|far, room/);
  assert.deepEqual(f.calls,[]);assert.equal(f.health.incident_total,0);
});
test('Health H03: conflicting witness, cutoff, target correction and a later same-valued manual report do not preserve or resurrect a chain',async()=>{
  const f=await mountObservedHealth(),house=attr(f.host,'healthSurface','house'),flow=find(house,n=>n.className==='ps-health-flow');
  const n=()=>all(flow).filter(el=>el.className==='ps-health-flow-item').length;
  f.apply(f.claims);assert.equal(n(),1);
  f.apply([f.claims[0],{...f.claims[0],source_at:f.ts(0)}]);assert.equal(n(),0);
  f.apply(f.claims);assert.equal(n(),1);
  f.apply(f.claims,{...f.events,gap:true});assert.equal(n(),0);
  f.apply(f.claims);assert.equal(n(),1);
  f.change(healthShared,'off',3);f.apply(f.claims);assert.equal(n(),0);
  f.change(healthShared,'on',4);f.apply(f.claims);assert.equal(n(),0);
  assert.match(words(flow),/kein Nachweis fehlender Funktion/);
  assert.doesNotMatch(words(flow),/Zustandswechsel bestätigt/);
  assert.equal(f.health.incident_total,0);assert.deepEqual(f.calls,[]);
});
test('Health H03: current owner snapshot retirement removes even a previously shown surviving Brain witness',async()=>{
  const {ageHealth}=await import(web+'ha-zone-data.mjs'),f=await mountObservedHealth(),house=attr(f.host,'healthSurface','house'),flow=find(house,n=>n.className==='ps-health-flow');
  f.apply(f.claims);assert.equal(all(flow).filter(el=>el.className==='ps-health-flow-item').length,1);
  ageHealth(f.health,new Map(),true);f.live.refreshHealth();
  assert.equal(all(flow).filter(el=>el.className==='ps-health-flow-item').length,0);
  assert.match(words(flow),/Abdeckung offen.*Aktuell keine verlässlich zugeordnete Wirkungsbeobachtung/s);
  assert.equal(f.health.incident_total,0);assert.deepEqual(f.calls,[]);
});
test('Health H03: a local Health-coverage omission cannot borrow the same Brain witness from the other zone',async()=>{
  const f=await mountObservedHealth(),house=attr(f.host,'healthSurface','house'),flow=find(house,n=>n.className==='ps-health-flow');
  const far=f.zones.find(z=>z.scope.tag==='far'),seg=f.live.healthPanel(f.host,'segment',far.scope);
  f.apply(f.claims);assert.match(words(flow),/room, far|far, room/);
  f.health.zones.delete(far.scope.zone_id);f.live.refreshHealth();
  const local=find(seg.element,n=>n.className==='ps-health-flow');
  assert.match(words(local),/Abdeckung offen/);assert.doesNotMatch(words(local),/Zustandswechsel bestätigt/);
  assert.match(words(flow),/light.health_shared · room/);assert.doesNotMatch(words(flow),/room, far|far, room/);
  assert.equal(f.health.incident_total,0);assert.deepEqual(f.calls,[]);
});

test('Health H03: known native grouped/virtual light never receives a positive shared witness, unknown kind keeps existing native proof contract',async()=>{
  for(const kind of ['group','virtual','unknown']){
    const f=await mountObservedHealth(kind);
    for(const z of f.zones)assert.equal(z.lightKinds.get(f.row(healthShared).member_id),kind);
    const proven=f.apply(f.claims),flow=find(attr(f.host,'healthSurface','house'),n=>n.className==='ps-health-flow');
    if(kind==='unknown'){
      assert.equal(proven.size,2);assert.equal(all(flow).filter(el=>el.className==='ps-health-flow-item').length,1);
    }else{
      assert.equal(proven.size,0);assert.doesNotMatch(words(flow),/Zustandswechsel bestätigt/);
      assert.match(words(flow),/kein Nachweis fehlender Funktion/);
    }
    assert.equal(f.health.incident_total,0);assert.deepEqual(f.calls,[]);
  }
});
