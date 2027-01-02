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
async function mount({programs={},enabled=[],extra=[],devices=[],sensorGroups=[],incomplete=false,hints=false,helperHints=[],automationHints,lightSets,labelTargets=[],labelTargetsLimited=false,view='rules',sensor='0',lampState='on',added=[],scope='a',draft,withBrain=false}={}){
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
  const helper_hints=helperHints.map(([role,entity_id,automation])=>({role,entity_id,automation,zone:'ha-zone-'+entities[0].id}));
  const {zones}=prepareHaZones({labels,entities,areas:[],devices,states,programs,incomplete,hints_incomplete:hints,brain_label_targets:labelTargets,brain_label_targets_limited:labelTargetsLimited,
    sensor_groups:sensorGroups.map(([entity,reported=2,label_id='room'])=>{
      const row=entities.find(e=>e.entity_id===entity);
      row.value_origin='group';
      return {zone_id:'ha-zone-'+entities[0].id,label_id,member_id:'registry:'+row.id,kind:'presence',total:2,reported};
    }),helper_hints,automation_hints:automationHints?.(entities),light_sets:lightSets?.(entities)},'snapshot');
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
  const current=()=>active,visit=el=>{doc.focus=el;return true;},refresh=()=>assert.fail();
  const edit=bindRules(doc,zone,{layout_ref:'scope',draft_scope:scope.repeat(64)},current,null,visit,refresh,()=>assert.fail());
  const live=showZoneControls({host,zones,zone,facts,index:memberIndex(zones),labels:new Map(),current,edit,visit,ref:'scope',refresh,draft,
    selected:withBrain,brain,goBrain:()=>true,
    showMember:id=>calls.push(['member',id]),goRule:id=>calls.push(['rule',id]),
    format:v=>v.state,actions:{openQuick:(row,_,b,action)=>calls.push(action),openEntity:()=>assert.fail()},
    preferences:{section:'detail',module:view,defaults:new Map()}});
  const panel=find(host,n=>n.className==='ps-z-panel');
  const row=id=>zone.input.deviceContent.entity_metadata.find(r=>r.entity_id===id);
  const change=(id,state,second=1,attributes={},media_info)=>live.readings(acceptReadings(zones,[{member_id:row(id).member_id,entity_id:id,
    device_id:null,state,attributes,...(media_info?{media_info}:{}),last_updated:'2027-01-01T10:00:0'+second+'Z'}]));
  return {zone,panel,editor,doc,calls,live,change,edit,brain,host,rules:facts.get(zone).rules,expire:()=>{active=false;},row,open:id=>attr(host,'module',id).onclick()};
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
