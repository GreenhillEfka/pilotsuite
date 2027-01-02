'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const web='../pilotsuite/web/';
const key=n=>String(n).padStart(32,'0');
const time=n=>'2026-12-17T12:00:00.'+String(n).padStart(6,'0')+'Z';
const motion='binary_sensor.pair',act='input_boolean.gate',lamp='light.a',scene='scene.end',
  music='media_player.shared',lux='sensor.sun',limit='input_number.threshold',anchor='binary_sensor.anchor';
const names=rows=>rows.map(r=>r.entity_id);
const step=(kind,label,entity=null,fields={})=>({kind,label,entity,references:entity?[entity]:[],...fields});
const trigger=id=>step('trigger','state',id);
const action=(service,id,fields)=>step('action',service,id,fields);
const sound=()=>action('media_player.play_media',music,{media_source:'SoundCloud'});
const luxGate=()=>step('condition','numeric_state',lux,{declared:{role:'threshold',helper:limit},references:[lux,limit]});
const clock=()=>step('condition','time',null,{after:'22:00:00',before:'07:00:00'});
const linear=steps=>({steps,edges:steps.slice(1).map((_,i)=>[i,i+1]),revision:'a'.repeat(64),partial:false,managed:false});
async function fixture(change){
  const api=await import(web+'ha-zone-data.mjs');
  const labels=['habitus_zone','a','b'].map(label_id=>({label_id,name:label_id}));
  const states=[],entities=[],programs={};
  function add(entity_id,state='off',attributes={},tags=['a'],extra={}){
    entities.push({entity_id,id:key(entities.length+1),labels:tags,disabled_by:null,hidden_by:null,...extra});
    states.push({entity_id,state,attributes:{friendly_name:'Gleich',...attributes},last_updated:time(1)});
  }
  add(anchor,'on',{device_class:'occupancy'},['habitus_zone','a']);
  add('binary_sensor.other','off',{device_class:'occupancy'},['habitus_zone','b']);
  add(motion,'off',{},['a'],{value_origin:'group'});
  add(act);add('input_boolean.twin');add('switch.plug');
  add(lux,'0',{device_class:'illuminance',unit_of_measurement:'lx'});
  add(limit,'25',{unit_of_measurement:'lx',min:0,max:50,step:1});
  add(lamp);add('light.far','off',{},['b']);add(scene);
  add(music,'playing',{media_title:'Alt',source:'Alte Quelle',supported_features:16397,volume_level:0.6,
    is_volume_muted:true},['a','b']);
  add('automation.presence','on');add('automation.follow','off');add('automation.end','on');
  programs['automation.presence']=linear([trigger(motion),action('input_boolean.turn_on',act)]);
  programs['automation.follow']=linear([trigger(act),luxGate(),clock(),action('light.turn_on',lamp),sound()]);
  programs['automation.end']=linear([trigger(anchor),action('scene.turn_on',scene)]);
  programs[scene]={partial:false,members:[lamp]};
  const sensor_groups=[{zone_id:'ha-zone-'+key(1),label_id:'a',member_id:'registry:'+key(3),kind:'presence',reported:1,total:2}];
  const rows={labels,states,entities,programs,areas:[],devices:[],sensor_groups};
  change?.(programs,add,states,rows);
  const calls=[];
  const {zones}=await api.collectHaZones(async path=>{calls.push(path);return {rows,marker:'habitus_zone',status:'supplied'};},()=>true,'fresh');
  assert.deepEqual(calls,['./snapshot']);
  const [zone]=zones;
  const row=(id,z=zone)=>z.input.deviceContent.entity_metadata.find(r=>r.entity_id===id);
  const reading=(id,state,n=2,extra={})=>({entity_id:id,member_id:row(id).member_id,device_id:null,state,
    attributes:{},last_updated:time(n),...extra});
  return {api,zones,zone,row,reading,links:()=>api.zoneModuleLinks(zone),apply:updates=>api.acceptReadings(zones,updates)};
}

test('Installed snapshot links existing group, boolean and two branches; no scene expansion or claim of execution',async()=>{
  const {zone,row,links}=await fixture();
  const [p,l,m,s]=links();
  assert.equal(p.from,'presence');
  assert.equal(p.to,'helper');
  assert.deepEqual(p.sources,[row(motion)]);
  assert.deepEqual(p.targets,[row(act)]);
  assert.deepEqual(p.next,[l.program]);
  assert.deepEqual(l.previous,[p.program]);
  assert.equal(l.program,m.program);
  assert.equal(l.enabled,false);
  assert.equal(m.enabled,false);
  assert.deepEqual(l.sources,[row(act)]);
  assert.deepEqual(l.targets,[row(lamp)]);
  assert.equal(l.to,'light');
  assert.equal(m.to,'soundcloud');
  assert.deepEqual(m.targets,[row(music)]);
  assert.deepEqual(l.gates,['lux','time']);
  assert.deepEqual(l.gateRows,[row(lux)]);
  assert.equal(l.parameters[0],l.program.parameters[0]);
  assert.equal(l.parameters[0].helper,limit);
  assert.equal(s.from,'presence');
  assert.deepEqual(names(s.sources),[anchor]);
  assert.deepEqual(s.targets,[row(scene)]);
  assert.equal(s.to,'scene');
  assert.deepEqual(zone.input.companions.ruleInputs[0].evidence,[]);
  assert.equal(zone.programs.every(p=>!p.managed),true);
});

test('Lux and time belong only to their own configured branches; no foreign or disconnected target',async()=>{
  const {links}=await fixture(p=>{
    const d=p['automation.follow']=linear([trigger(act),step('action','parallel'),luxGate(),
      action('light.turn_on',lamp),clock(),sound(),action('light.turn_on','light.far'),action('scene.turn_on',scene)]);
    d.edges=[[0,1],[1,2],[2,3],[1,4],[4,5],[1,6]];
    d.partial=true;
  });
  const result=links().filter(l=>l.program.row.entity_id==='automation.follow');
  assert.deepEqual(result.map(l=>[l.to,l.gates,l.partial]),[['light',['lux'],true],['soundcloud',['time'],true]]);
  assert.deepEqual(result[1].parameters,[]);
  assert.deepEqual(result[1].gateRows,[]);
});

test('Bare switch/name, blueprint list, unverified media and wrong helper ID never prove a relation',async()=>{
  const {links}=await fixture(p=>{
    const d=p['automation.follow']=linear([trigger('input_boolean.twin'),action('media_player.play_media',music)]);
    d.blueprint_inputs=[lamp];
    p['automation.end']={revision:'b'.repeat(64),blueprint_inputs:[motion,lamp],partial:true};
  });
  const [p,m]=links();
  assert.equal(links().length,2);
  assert.deepEqual(p.next,[]);
  assert.deepEqual(m.previous,[]);
  assert.equal(m.to,'media_player');
  assert.deepEqual(m.gates,[]);
});

test('No stale link survives a changed graph revision, member, scope, duplicate rule or broken edge',async()=>{
  for(const alter of [
    (z,p)=>p.graph.rule_revision='b'.repeat(64),
    (z,p)=>p.startRevision='b'.repeat(64),
    (z,p)=>p.graph.scope.zone_id='other',
    (z,p)=>p.graph.nodes[0].member_id='registry:'+key(5),
    (z,p)=>p.graph.edges[1].to_node_id='n0',
    (z,p)=>z.programs.push({...p}),
    (z,p)=>p.references[0].snapshot_id='other'
  ]){
    const {zone,links}=await fixture();
    const item=zone.programs.find(p=>p.row.entity_id==='automation.follow');
    alter(zone,item);
    assert.ok(links().every(x=>x.program.row.entity_id!=='automation.follow'&&!x.next.includes(item)));
  }
});

test('Binary, switch and media events refresh the original local rows, never grant new capabilities',async()=>{
  const {zone,zones,row,reading,apply}=await fixture();
  const value=(r,z=zone)=>z.liveReports.get(r.member_id).link.stock_member;
  const m=row(music),known=value(m);
  assert.match(zone.cardReadings.get(m),/Alt/);
  const updated=apply([reading(motion,'on'),reading(act,'on'),reading('switch.plug','on'),reading(music,'playing')]);
  assert.equal(updated.size,4);
  for(const id of [motion,act,'switch.plug'])assert.equal(value(row(id)).state,'on');
  assert.equal(value(m),known);
  assert.equal(zone.cardReadings.get(m),'Wiedergabe');
  assert.deepEqual(zone.sounds.get(m.member_id),{transport:'media_pause'});
  assert.equal(apply([reading(music,'paused',3)]).size,1);
  assert.equal(zone.sounds.get(m.member_id).transport,'media_play');
  assert.equal(value(row(music,zones[1]),zones[1]).state,'paused');
  assert.equal(apply([reading(music,'unavailable',4)]).size,1);
  assert.equal(zone.cardReadings.has(m),false);
  assert.deepEqual(zone.sounds.get(m.member_id),{});
  assert.equal(apply([reading(motion,'unknown',3)]).size,1);
  assert.equal(value(row(motion)).state,'unknown');
  assert.equal(zone.input.scopeAliasInput.presenceAnchor.record.entity.state,'on');
});

test('Wrong state/domain, stale microseconds, changed device and arbitrary metadata are rejected',async()=>{
  const {zone,row,reading,apply}=await fixture();
  for(const invalid of [reading(motion,'paused'),reading(act,'5'),reading(music,'open'),reading('switch.plug','on',1),
    reading(music,'playing',2,{device_id:'wrong'}),reading(music,'paused',2,{attributes:{media_title:'Nicht zulässig'}}),
    reading(motion,'on',2,{attributes:{restored:true}}),reading('switch.plug','on',2,{member_id:row(act).member_id})]){
    assert.equal(apply([invalid]).size,0);
  }
  assert.match(zone.cardReadings.get(row(music)),/Alt/);
  assert.equal(apply([reading(act,'on'),reading(act,'on')]).size,0);
});

test('Triggered-by keeps timer expiry distinct from motion and a media state condition is not playback',async()=>{
  const {links}=await fixture((p,add)=>{
    add('timer.wait');add('script.controller');
    const d=p['automation.follow']=linear([trigger(motion),step('trigger','timer.finished','timer.wait'),
      step('action','choose'),step('condition','trigger',null,{trigger_nodes:[0]}),step('condition','state',music),
      step('condition','state',act),action('script.controller','script.controller'),
      step('condition','trigger',null,{trigger_nodes:[1]}),action('switch.turn_off','switch.plug')]);
    d.partial=true;d.edges=[[0,2],[1,2],[2,3],[3,4],[4,5],[5,6],[2,7],[7,8]];
  });
  const routes=links().filter(l=>l.program.row.entity_id==='automation.follow');
  assert.deepEqual(routes.map(l=>[l.from,l.gates,l.to,names(l.sources),names(l.targets)]),[
    ['presence',['media_player','helper'],'script',[motion],['script.controller']],
    ['timer',[],'helper',['timer.wait'],['switch.plug']]
  ]);
  assert.deepEqual(names(routes[0].gateRows),[music,act]);
});

test('Unresolvable trigger selector must not turn a conditional branch into an unconditional path',async()=>{
  for(const trigger_nodes of [[],[4],undefined,['0'],[-1]]){
    const {links}=await fixture(p=>{
      p['automation.follow']=linear([trigger(act),step('condition','trigger',null,{trigger_nodes}),sound()]);
    });
    assert.equal(links().some(l=>l.program.row.entity_id==='automation.follow'),false);
  }
});

test('A trigger-only if directs timer expiry to the local off branch; motion takes the other branch',async()=>{
  for(const selection of [[1],[],[0]]){
    const {links}=await fixture((p,add)=>{
      add('timer.wait');
      const d=p['automation.follow']=linear([trigger(motion),step('trigger','timer.finished','timer.wait'),
        step('action','if',null,{if_tests:[3]}),
        step('condition','trigger',null,{trigger_nodes:selection,branch:['Wenn']}),
        action('light.turn_off',lamp,{branch:['Dann']}),action('light.turn_on',lamp,{branch:['Sonst']})]);
      d.partial=true;d.edges=[[0,2],[1,2],[2,3],[2,4],[2,5]];
    });
    const routes=links().filter(l=>l.program.row.entity_id==='automation.follow');
    const on=selection[0]===1?'presence':'timer',off=selection[0]===1?'timer':'presence';
    assert.deepEqual(routes.map(l=>[l.node,l.from,names(l.targets)]),selection.length?
      [['n4',off,[lamp]],['n5',on,[lamp]]]:[]);
  }
});

test('Lux and time in if qualify only Dann, not Sonst or a detached condition',async()=>{
  const {links}=await fixture(p=>{
    const d=p['automation.follow']=linear([trigger(act),step('action','if',null,{if_tests:[2,3]}),
      {...luxGate(),branch:['Wenn']},{...clock(),branch:['Wenn']},
      action('light.turn_on',lamp,{branch:['Dann']}),action('scene.turn_on',scene,{branch:['Sonst']})]);
    d.partial=true;d.edges=[[0,1],[1,2],[2,3],[1,4],[1,5]];
  });
  const routes=links().filter(l=>l.program.row.entity_id==='automation.follow');
  assert.deepEqual(routes.map(l=>[l.node,l.gates]),[['n4',['lux','time']],['n5',[]]]);
});

test('Blueprint switch and maximum delay hints stay role-specific, unique and outside the member set',async()=>{
  const {zone,api}=await fixture();
  const base={zone:zone.scope.zone_id,automation:'automation.follow'};
  const enable={...base,role:'erlauben',entity_id:'input_boolean.mode'};
  const block={...base,role:'sperre',entity_id:'input_boolean.mode'};
  const maximum={...base,role:'maximalnachlauf',entity_id:'input_number.max'};
  const rows=zone.input.deviceContent.entity_metadata;
  const hints=entries=>api.helperTagHints(zone.scope,rows,[],zone.programs,entries);
  assert.deepEqual(hints([enable,block,maximum]),[enable,block,maximum]);
  assert.deepEqual(hints([enable,{...enable,entity_id:'input_boolean.possible'},maximum]),[maximum]);
  for(const item of [{...enable,entity_id:'switch.mode'},{...block,entity_id:act},
    {...enable,entity_id:'input_boolean.'+'a'.repeat(193)},{...maximum,entity_id:'timer.wait'},
    {...maximum,zone:'foreign'},{...maximum,automation:'automation.foreign'}])assert.deepEqual(hints([item]),[]);
  for(const item of [enable,block,maximum])assert.ok(!rows.some(r=>r.entity_id===item.entity_id));
});

test('Labelled blueprint helper is a configuration reference, not a new output edge',async()=>{
  const {zone,row,links}=await fixture(p=>{
    p['automation.end'].blueprint_inputs=[act,'input_boolean.absent',limit];
  });
  const sceneRoute=links().find(l=>l.to==='scene');
  assert.ok(sceneRoute.program.references.includes(row(act)));
  assert.ok(!sceneRoute.program.references.some(r=>r.entity_id==='input_boolean.absent'));
  assert.deepEqual(sceneRoute.previous,[]);
  assert.deepEqual(sceneRoute.gateRows,[]);
  assert.deepEqual(names(sceneRoute.targets),[scene]);
  assert.deepEqual(zone.helperHints,[]);
});

const anchorChange=(state='off',n=2,extra={})=>({entity_id:anchor,member_id:'registry:'+key(1),
  device_id:null,state,attributes:{},last_updated:time(n),...extra});
test('Live anchor refreshes the same zone and only its reported presence, never inventory or actions',async()=>{
  const {zone,zones,apply,api,links}=await fixture();
  const {zoneFacts}=await import(web+'ha-zone-controls.mjs');
  const source=zone.input.scopeAliasInput.presenceAnchor;
  const original=source.record,alias=source.alias,other=zones[1].input.scopeAliasInput.presenceAnchor.record;
  assert.equal(zoneFacts(zone).presence,'on');
  for(const [stamp,state] of [[2,'off'],[3,'unknown'],[4,'unavailable'],[5,'on']]){
    assert.deepEqual([...apply([anchorChange(state,stamp)])],[[alias.member_id,{state}]]);
    assert.equal(source.record.entity.state,state);
    assert.equal(source.record.reported_at,time(stamp));
    assert.equal(zoneFacts(zone).presence,['unknown','unavailable'].includes(state)?null:state);
    assert.equal(source.alias,alias);
    assert.equal(api.zoneDeviceGroups(zone).anchor,alias);
    assert.equal(links().find(x=>x.to==='scene').sources[0],alias);
    assert.equal(zones[1].input.scopeAliasInput.presenceAnchor.record,other);
    assert.ok(!zone.liveReports.has(alias.member_id));
    assert.ok(!zone.input.deviceContent.entity_metadata.some(r=>r.member_id===alias.member_id));
    assert.ok(!zone.input.scopeAliasInput.native_observations.records.some(r=>r.member_id===alias.member_id));
  }
  assert.equal(original.reported_at,time(1));
});

test('Anchor reports require exact device, scope, registry, entity and a single fresh binary report',async()=>{
  const {apply,zone}=await fixture((_p,_add,_states,rows)=>{
    rows.devices.push({id:'dev'});
    rows.entities[0].device_id='dev';
  });
  const change=opts=>anchorChange('off',2,{device_id:'dev',...opts});
  for(const invalid of [{device_id:'wrong'},{device_id:null},{entity_id:motion},{entity_id:'binary_sensor.other'},
      {member_id:'registry:'+key(2)},{state:'active'},{last_updated:time(1)},{last_updated:time(0)},
      {attributes:{assumed_state:true}},{attributes:{brightness:1}}])
    assert.equal(apply([change(invalid)]).size,0);
  assert.equal(apply([change(),change()]).size,0);
  assert.equal(apply([change()]).size,1);
  assert.equal(zone.input.scopeAliasInput.presenceAnchor.record.entity.state,'off');
  for(const alter of [
    (z,a)=>z.scope.snapshot_id='old',
    (z,a)=>z.scope.tag='other',
    (z,a)=>a.alias={...a.alias},
    (z,a)=>a.alias.member_id='registry:'+key(2),
    (z,a)=>a.record.entity.entity_id=motion,
    (z,a)=>a.anchor_registry_row={...a.anchor_registry_row},
    (z,a)=>a.anchor_registry_row.id=key(2)
  ]){
    const x=await fixture();
    alter(x.zone,x.zone.input.scopeAliasInput.presenceAnchor);
    assert.equal(x.apply([anchorChange()]).size,0);
  }
});

test('All six blueprint roles link only original rows, with neither a new action nor a synthetic rule',async()=>{
  const refs={nachlauf:'timer.wait',lux,lux_grenze_entitaet:limit,erlauben:act,
    sperre:'input_boolean.twin',maximalnachlauf:'input_number.max'};
  const {zone,row,links}=await fixture((p,add)=>{
    add(refs.nachlauf,'idle');add(refs.maximalnachlauf,'0',{unit_of_measurement:'min'});
    p['automation.end']={revision:'b'.repeat(64),managed:false,partial:true,
      blueprint_inputs:Object.values(refs),blueprint_roles:Object.entries(refs).map(([role,entity_id])=>({role,entity_id}))};
  });
  const item=zone.programs.find(p=>p.row.entity_id==='automation.end');
  assert.deepEqual(item.blueprintRoles,Object.entries(refs).map(([role,id])=>({role,row:row(id)})));
  assert.ok(item.blueprintRoles.every(r=>item.references.includes(r.row)));
  assert.equal(item.graph,null);
  assert.ok(!links().some(l=>l.program===item));
});

test('Blueprint roles reject ambiguity, bad revision, absent input or wrong unit without hiding inventory',async()=>{
  const allow={role:'erlauben',entity_id:act};
  for(const delta of [
    {managed:true},{revision:'wrong'},{blueprint_inputs:[]},{blueprint_inputs:[act,act]},
    {blueprint_roles:[allow,{...allow,entity_id:'input_boolean.twin'}]},
    {blueprint_roles:[allow,{...allow,role:'sperre'}]},
    {blueprint_roles:[{role:'erlauben',entity_id:limit}]},
    {blueprint_roles:[{role:'maximalnachlauf',entity_id:limit}]},
    {blueprint_roles:[{role:'other',entity_id:act}]},
    {blueprint_roles:[{role:'erlauben',entity_id:'input_boolean.not_local'}]},
  ]){
    const {zone,row}=await fixture(p=>{
      Object.assign(p['automation.end'],{blueprint_inputs:[act,'input_boolean.twin',limit,'input_boolean.not_local'],
        blueprint_roles:[allow],...delta});
    });
    const item=zone.programs.find(p=>p.row.entity_id==='automation.end');
    assert.deepEqual(item.blueprintRoles,[]);
    assert.ok(row(act));
  }
});

const controller=(extra={})=>action('script',null,{media_source:'SoundCloud',media_via:'controller',
  media_intent:'ein',references:[motion,act],...extra});
test('SoundCloud controller stays a targetless intent, never switches an input, invents playback or paints a false junction',async()=>{
  const {zone,row,links}=await fixture((p,add)=>{
    add('timer.wait');
    const d=p['automation.follow']=linear([trigger(motion),step('trigger','timer.finished','timer.wait'),
      step('action','choose'),step('condition','trigger',null,{trigger_nodes:[0]}),
      step('condition','state',music),controller({branch:['Variante 1']}),
      step('condition','trigger',null,{trigger_nodes:[1]}),
      controller({media_intent:'aus',references:[],branch:['Variante 2']})]);
    d.edges=[[0,2],[1,2],[2,3],[3,4],[4,5],[2,6],[6,7]];
    d.partial=true;
    p['automation.end']=linear([trigger(act),action('scene.turn_on',scene)]);
  });
  const routes=links().filter(l=>l.program.row.entity_id==='automation.follow');
  assert.deepEqual(routes.map(l=>[l.from,l.to,l.mediaVia,l.mediaIntent]),
    [['presence','soundcloud','controller','ein'],['timer','soundcloud','controller','aus']]);
  assert.deepEqual(routes[0].gateRows,[row(music)]);
  assert.deepEqual(routes[0].controllerRows,[row(motion),row(act)]);
  assert.deepEqual(routes[1].controllerRows,[]);
  for(const r of routes){
    assert.ok(r.program.moduleRoles.includes('soundcloud'));
    assert.deepEqual(r.targets,[]);
    assert.deepEqual(r.next,[]);
    const n=r.program.graph.nodes.find(n=>n.node_id===r.node);
    assert.equal(n.label,'SoundCloud · Steuerung vorgesehen · '+r.mediaIntent);
    assert.equal(n.member_id,null);
    assert.ok(!n.member_ids);
    const edge=r.program.graph.edges.find(edge=>edge.to_node_id===r.node);
    assert.equal(edge.label,r.mediaIntent==='ein'?'Variante 1':'Variante 2');
  }
  assert.deepEqual(zone.input.companions.ruleInputs[0].evidence,[]);
});

test('No controller label from names, malformed controller input, foreign presence or an ambiguous output',async()=>{
  for(const delta of [{references:[]},{references:[act]},{references:[motion,music]},
    {references:['binary_sensor.other',act]},{references:[motion,act,act]},{entity:act},
    {media_via:undefined},{media_source:'Other'},{media_intent:'toggle'},{label:'script.any'}]){
    const {zone,links}=await fixture(p=>{
      p['automation.follow']=linear([trigger(motion),controller(delta)]);
    });
    const item=zone.programs.find(p=>p.row.entity_id==='automation.follow');
    assert.ok(!item.moduleRoles.includes('soundcloud'));
    assert.ok(!links().some(l=>l.program===item));
    assert.ok(!item.graph.nodes[1].member_id&&!item.graph.nodes[1].member_ids);
  }
});

test('Local time and solar conditions remain attached to Dann, separate from Sonst or execution evidence',async()=>{
  const {zone,links}=await fixture(p=>{
    const solar=step('condition','sun',null,{after:'sunset',after_offset:'-00:30:00',
      before:'sunrise',before_offset:'00:15:00',branch:['Wenn']});
    const d=p['automation.follow']=linear([trigger(act),step('action','if',null,{if_tests:[2,3]}),
      solar,{...clock(),branch:['Wenn']},action('light.turn_on',lamp,{branch:['Dann']}),
      action('scene.turn_on',scene,{branch:['Sonst']})]);
    d.partial=true;d.edges=[[0,1],[1,2],[2,3],[1,4],[1,5]];
  });
  const [yes,no]=links().filter(l=>l.program.row.entity_id==='automation.follow');
  assert.deepEqual(yes.gates,['time']);
  assert.deepEqual(no.gates,[]);
  assert.equal(yes.program.graph.nodes[2].label,'HA-Sonnenstand · Nach Sonnenuntergang −00:30:00 · Vor Sonnenaufgang +00:15:00');
  assert.equal(yes.program.graph.nodes[2].member_id,null);
  assert.equal(yes.program.graph.edges[1].label,'Wenn');
  assert.equal(yes.program.graph.nodes[3].label,'HA-Ortszeit · Ab 22:00:00 · Vor 07:00:00');
  assert.deepEqual(zone.input.companions.ruleInputs[0].evidence,[]);
});

test('Only optionless horizon checks and intact solar bounds qualify, no template or partial clock',async()=>{
  for(const [kind,params,caption] of [
    ['sun.is_up',{},'Sonne über Horizont'],['sun.is_set',{},'Sonne unter Horizont'],
    ['sun',{before:'sunset'},'Vor Sonnenuntergang'],['sun',{after:'sunrise'},'Nach Sonnenaufgang'],
    ['sun.is_up',{after:'sunset'}],['sun',{after:'sunrise',before:'other'}],
    ['sun',{before:'sunset',after_offset:'00:01:00'}],['sun',{after:'sunrise',after_offset:'{{ private }}'}],
    ['sun',{after:'sunrise',references:[act]}],['time',{before:'22:00',after:'input_datetime.private'}]
  ]){
    const {links}=await fixture(p=>{
      p['automation.follow']=linear([trigger(act),step('condition',kind,null,params),action('light.turn_on',lamp)]);
    });
    const route=links().find(l=>l.program.row.entity_id==='automation.follow');
    assert.deepEqual(route.gates,caption?['time']:[]);
    if(caption){
      assert.equal(route.program.graph.nodes[1].label,'HA-Sonnenstand · '+caption);
      assert.ok(route.program.moduleRoles.includes('time'));
    }
    assert.equal(route.program.recipe,null);
    assert.ok(!JSON.stringify(route.program.graph).includes('private'));
  }
});

test('Configured trigger references name actual steps and retain original HA positions after omissions',async()=>{
  for(const [selection,caption] of [[[0,1],'Auslöser prüfen · Schritt 1 oder 2'],[[1],'Auslöser prüfen · Schritt 2'],
      [[], 'Auslöser prüfen · Zuordnung offen'],[[1,1],'Auslöser prüfen · Zuordnung offen'],
      [[0,2],'Auslöser prüfen · Zuordnung offen']]){
    const {zone,links}=await fixture((p,add)=>{
      add('timer.wait');
      const d=p['automation.follow']=linear([{...trigger(motion),trigger_position:2},
        step('trigger','timer.finished','timer.wait',{trigger_position:3}),
        step('condition','trigger',null,{trigger_nodes:selection,branch:['Wenn']}),
        action('light.turn_on',lamp)]);
      d.edges=[[0,2],[1,2],[2,3]];d.partial=true;
    });
    const item=zone.programs.find(p=>p.row.entity_id==='automation.follow');
    const nodes=item.graph.nodes;
    assert.match(nodes[0].label,/HA-Auslöser 2/);
    assert.match(nodes[1].label,/HA-Auslöser 3/);
    assert.equal(nodes[2].label,caption);
    assert.deepEqual(item.graph.edges.slice(0,2).map(e=>e.label),['Wenn','Wenn']);
    if(caption.endsWith('offen'))assert.ok(!links().some(l=>l.program===item));
    assert.deepEqual(zone.input.companions.ruleInputs[0].evidence,[]);
  }
});

test('Long per-rule snapshots keep late trigger selection and light links through 192 steps',async()=>{
  for(const size of [189,192,193]){
    const count=size-2;
    const {zone,links,row}=await fixture(p=>{
      const triggers=Array.from({length:count},(_,i)=>trigger(i===count-1?act:motion));
      const d=p['automation.follow']=linear([...triggers,step('condition','trigger',null,{trigger_nodes:[count-1]}),
        action('light.turn_on',lamp)]);
      d.edges=[...triggers.map((_,i)=>[i,count]),[count,count+1]];
    });
    const item=zone.programs.find(p=>p.row.entity_id==='automation.follow');
    const routes=links().filter(l=>l.program===item);
    assert.ok(links().some(l=>l.program.row.entity_id==='automation.end'));
    if(size===193){
      assert.equal(item.graph,null);
      assert.equal(item.partial,true);
      assert.deepEqual(routes,[]);
      continue;
    }
    assert.equal(item.graph?.nodes.length,size);
    assert.equal(item.graph.nodes[count].label,'Auslöser prüfen · Schritt '+count);
    assert.equal(item.graph.edges.at(-1).to_node_id,'n'+(size-1));
    assert.equal(routes.length,1);
    assert.deepEqual(routes[0].sources,[row(act)]);
    assert.deepEqual(routes[0].targets,[row(lamp)]);
    assert.deepEqual(zone.input.companions.ruleInputs[0].evidence,[]);
  }
});

test('A 189-step partial path keeps its long Wenn chain attached only to Dann',async()=>{
  const tests=Array.from({length:185},(_,i)=>i+2);
  const {zone,links}=await fixture(p=>{
    const d=p['automation.follow']=linear([trigger(act),step('action','if',null,{if_tests:tests}),
      ...tests.map(()=>({...clock(),branch:['Wenn']})),action('light.turn_on',lamp,{branch:['Dann']}),
      action('light.turn_off',lamp,{branch:['Sonst']})]);
    d.edges=[[0,1],...tests.map(i=>[i-1,i]),[1,187],[1,188]];
    d.partial=true;
  });
  const item=zone.programs.find(p=>p.row.entity_id==='automation.follow');
  assert.equal(item.graph?.nodes.length,189);
  assert.deepEqual(item.moduleSteps[1].tests,tests);
  assert.deepEqual(links().filter(l=>l.program===item).map(l=>[l.node,l.gates,l.partial]),
    [['n187',['time'],true],['n188',[],true]]);
});

test('Shared module and Brain graph distinguish a waiting script call from a background start',async()=>{
  const id='script.finish';
  const {zone,row}=await fixture((p,add)=>{
    add(id,'off',{friendly_name:'Abschluss'});
    p['automation.follow']=linear([trigger(act),action(id,id),
      action('script.turn_on',id,{branch:['Parallel 2']}),action('script.turn_off',id),
      action('script',null),action('script.foreign',null)]);
  });
  const item=zone.programs.find(p=>p.row.entity_id==='automation.follow');
  const nodes=item.graph.nodes;
  assert.equal(nodes[1].label,'Skript aufrufen und warten · Abschluss');
  assert.equal(nodes[2].label,'Parallel 2 · Skript im Hintergrund starten · Abschluss');
  assert.equal(nodes[1].member_id,row(id).member_id);
  assert.equal(nodes[2].member_id,row(id).member_id);
  for(const node of nodes.slice(3))assert.doesNotMatch(node.label,/warten|im Hintergrund/);
  assert.deepEqual(zone.input.companions.ruleInputs[0].evidence,[]);
});

test('Route retains exact trigger alternatives, action/branch and bound condition nodes without merging sibling directions',async()=>{
  const second='binary_sensor.second',door='binary_sensor.door',peer='light.peer';
  const {links,row}=await fixture((p,add)=>{
    add(second,'on',{device_class:'motion'});add(door,'off',{device_class:'motion'});add(peer,'off');
    const source=(id,from,to)=>step('trigger','state',id,{state_transition:{from,to}});
    const choose=step('action','choose',null);
    const select=(nodes,branch)=>step('condition','trigger',null,{trigger_nodes:nodes,branch:[branch]});
    const writer=p['automation.presence']=linear([source(motion,'off','on'),source(second,null,'on'),source(door,'on','off'),choose,
      select([0,1],'Variante 1'),action('input_boolean.turn_on',act,{branch:['Variante 1']}),
      select([2],'Variante 2'),action('input_boolean.turn_off',act,{branch:['Variante 2']})]);
    writer.edges=[[0,3],[1,3],[2,3],[3,4],[4,5],[3,6],[6,7]];writer.partial=true;
    const reader=p['automation.follow']=linear([source(act,'off','on'),source(act,'on','off'),choose,
      select([0],'Variante 1'),{...luxGate(),branch:['Variante 1']},action('light.turn_on',lamp,{branch:['Variante 1']}),
      select([1],'Variante 2'),action('light.turn_off',peer,{branch:['Variante 2','Parallel 1']})]);
    reader.edges=[[0,2],[1,2],[2,3],[3,4],[4,5],[2,6],[6,7]];reader.partial=true;
  });
  const routes=links().filter(r=>r.program.row.entity_id!=='automation.end');
  assert.deepEqual(routes.map(r=>[r.node,r.operation,r.branch,r.triggerSteps.map(t=>[t.node,t.sources.map(r=>r.entity_id),t.transition]),r.conditionSteps,r.targets.map(r=>r.entity_id)]),[
    ['n5','input_boolean.turn_on','Variante 1',[['n0',[motion],{from:'off',to:'on'}],['n1',[second],{from:null,to:'on'}]],[],[act]],
    ['n7','input_boolean.turn_off','Variante 2',[['n2',[door],{from:'on',to:'off'}]],[],[act]],
    ['n5','light.turn_on','Variante 1',[['n0',[act],{from:'off',to:'on'}]],['n4'],[lamp]],
    ['n7','light.turn_off','Variante 2 › Parallel 1',[['n1',[act],{from:'on',to:'off'}]],[],[peer]]]);
  assert.equal(routes[0].triggerSteps[0].sources[0],row(motion));
  assert.equal(routes[2].gateRows[0],row(lux));
  assert.deepEqual(routes[2].previous,[routes[0].program]);
  assert.equal(routes.every(r=>r.partial),true);
});

test('One snapshot preserves independent timing models and native active evidence',async()=>{
  const {collectHaZones}=await import(web+'ha-zone-data.mjs');
  const rows={entities:[],states:[],areas:[],devices:[],labels:[]};
  const timing_models=[{id:'timing-fixture'}],active_effects=[{entity_id:'automation.fixture'}];
  let reads=0;
  const view=await collectHaZones(async route=>{
    assert.equal(route,'./snapshot');reads++;
    return {status:'supplied',marker:'habitus_zone',rows,timing_models,active_effects};
  },()=>true,'fresh');
  assert.equal(reads,1);
  // Only test transport continuity here; each feature validates its own DTO.
  assert.deepEqual(view.timing_models,timing_models);
  assert.deepEqual(view.active_effects,active_effects);
});

test('Zeitprofil · eine gemeinsame leere Sitzungswahl und exakte native Kennung',async()=>{
  const {timePolicyDraft}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const source={member_id:'registry:'+'a'.repeat(32),entity_id:'input_datetime.test',revision:'b'.repeat(64),name:'Test',kind:'clock',value:'06:00:00'};
  const model=timePolicyDraft([source]);
  assert.ok(model);assert.equal(model.sources.get(source.member_id).value,'06:00:00');assert.equal(model.house.size,0);
  assert.equal(model.houseBounds.size,0);assert.equal(model.zones.size,0);
  model.house.set('morgen',{member_id:source.member_id});
  assert.equal(timePolicyDraft([source]).house.size,0);
  assert.equal(timePolicyDraft([source,{...source,name:'zweiter Name'}]),null);
  assert.equal(timePolicyDraft(undefined),null);
  assert.equal(timePolicyDraft([{...source,member_id:'falsch'}]).sources.size,0);
});

test('Hauskontext · kein Null-Ersatz, native Zeitstempel und Rollen getrennt',async()=>{
  const {houseContextReport}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const at='2027-01-02T10:00:00.000Z',until='2027-01-02T10:05:00.000Z';
  const base={status:'observed',basis:'native_label',observed_at:at,expires_at:until};
  const data={schema:1,read_at:at,sources:{sun:{status:'unavailable',basis:'native_sun'},
    rain:{...base,entity_id:'sensor.rain',values:{value:0,unit:'mm'}},
    weather:{status:'unbound',basis:'native_label'},
    temperature:{...base,entity_id:'sensor.temp',values:{value:7,unit:'invalid'}},
    lux_mean:{...base,entity_id:'sensor.lux_mean',values:{value:400,unit:'lx',age_coverage_ratio:0.4}}}};
  const r=houseContextReport(data);
  assert.equal(r.sources.weather.status,'unbound');assert.ok(!('values' in r.sources.weather));
  assert.equal(r.sources.rain.values.value,0);assert.equal(r.sources.temperature.status,'invalid');
  assert.equal(r.sources.lux_mean.values.age_coverage_ratio,0.4);assert.equal(houseContextReport(undefined),null);
});

test('Haus-Lux-Entwurf · Mitgliedschaft und Zeitstatistik bleiben getrennt',async()=>{
 const {houseContextReport}=await import('../pilotsuite/web/ha-zone-data.mjs');
 const mk=(n,kind,role,source_ids=[])=>({entity_id:'sensor.test_'+n,member_id:'registry:'+String(n).padStart(32,'0'),revision:String(n).padStart(64,'a'),
  name:'Test '+n,kind,role,status:'unavailable',source_ids,sources_complete:source_ids.length>0,consumers:[],consumers_complete:false});
 const a=mk(1,'sensor',null),b=mk(2,'sensor',null),group=mk(3,'aggregate','lux',[a.entity_id,b.entity_id]),mean=mk(4,'statistics','lux_mean');
 const r=houseContextReport({schema:1,read_at:'2027-01-02T10:00:00.000Z',sources:{},lux_candidates:[a,b,group,mean],lux_candidates_complete:true});
 assert.equal(r.luxSelection.reference,group.member_id);assert.equal(r.luxSelection.meanReference,mean.member_id);
 assert.deepEqual([...r.luxSelection.sources],[a.member_id,b.member_id]);assert.equal(r.luxSelection.baselineKnown,true);
 r.luxSelection.sources.delete(a.member_id);assert.equal(r.luxSelection.baseline.size,2);
});
