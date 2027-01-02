// A view over the same admitted rows used by the device cards and Brain.
// No registry requests, inferred membership or independent state cache.
import {catalogMatch,communicationDesk,isDerivedOrigin} from './ha-profile.mjs';
import {homeKitModule} from './ha-member.mjs';
import {brainMemberInfo,liveMetric,standardReview,zoneDeviceGroups,zoneModuleLinks} from './ha-zone-data.mjs';
import {exchange} from './ha-actions.mjs';
import {bindZoneHelpers,moduleProposals,presenceLightDraft,zoneSections} from './ha-zone-helpers.mjs';
import {ruleHelperChoices,helperAvailability} from './ha-rules.mjs';

export function sharedZoneText(row,index){
  const [kind,titles]=catalogMatch(row.entity_id,{member:row.member_id},index);
  return kind==='shared'?'Mehrere Zonen · '+titles:'';
}
const binary=s=>s==='on'||s==='off'?s:null;
const known=s=>typeof s==='string'&&s!==''&&!['unknown','unavailable'].includes(s);
const facets={presence:'Präsenz',sensor:'Sensor',helper:'Schalthelfer',timer:'Timer',time:'Tageszeit',
  lux:'Helligkeit',light:'Licht',scene:'Szene',script:'Skript',media_player:'Medien',soundcloud:'SoundCloud'};
const groupsOf=()=>({light:[],presence:[],lux:[],mood:[],climate:[],more:[]});
function group(row){
  const d=row.domain;
  if(['light','switch','input_boolean'].includes(d))return 'light';
  if(d==='timer'||(d==='binary_sensor'&&['occupancy','presence','motion'].includes(row.device_class)))return 'presence';
  if(d==='sensor'&&row.device_class==='illuminance')return 'lux';
  if(['scene','media_player'].includes(d))return 'mood';
  if(['climate','fan','humidifier'].includes(d)||d==='sensor'&&['temperature','humidity'].includes(row.device_class))return 'climate';
  return 'more';
}
export function modulePlan(zone,view){
  const lights=view.groups.light.filter(e=>e.row.domain==='light');
  const scenes=view.groups.mood.filter(e=>e.row.domain==='scene');
  const lightRules=view.rules.filter(r=>r.refs.some(m=>m.domain==='light'));
  const musicRules=view.rules.filter(r=>r.program?.moduleRoles?.includes('soundcloud'));
  const moodRules=view.rules.filter(r=>musicRules.includes(r)||r.refs.some(m=>['scene','media_player','script'].includes(m.domain)));
  // A local planning entry point is not evidence that no other HA rule exists.
  const gap=lights.length>0&&zone.incomplete===false&&!zone.hintsIncomplete&&!zone.anchorReview&&
    !view.rules.length&&!zone.hints?.length&&!zone.helperHints?.length;
  const role=id=>view.rules.filter(r=>r.program?.moduleRoles?.includes(id));
  const reviews=new Map();
  for(const rule of lightRules){
    const review=standardReview(zone,rule.program);
    if(review&&review.rule_id===rule.id&&review.rule_revision===rule.revision)reviews.set(rule,review);
  }
  return {lights,scenes,lightRules,moodRules,gap,reviews,timeRules:role('time'),musicRules};
}

// Resolve the displayed rule only in the exact zone projection that drew it.
// The house-level program index cannot distinguish shared automations.
export function brainLineRule(zone,rules,scope,id,revision,edgeId=null){
  const same=other=>['zone_id','revision','snapshot_id'].every(k=>
    typeof scope?.[k]==='string'&&scope[k].length>0&&other?.[k]===scope[k]);
  if(!same(zone?.scope)||typeof revision!=='string'||!/^[a-f0-9]{64}$/.test(revision))return null;
  const matches=rules.filter(r=>r.id===id);
  if(matches.length!==1)return null;
  const [rule]=matches,{program,row}=rule;
  if(rule.revision!==revision||program?.startRevision!==revision||
     row?.domain!=='automation'||row.snapshot_id!==scope.snapshot_id||row.entity_id!==id||
     row.member_id!==rule.member||program.row!==row||!zone.programs.includes(program))return null;
  const graph=program.graph;
  if(graph&&(!same(graph.scope)||graph.rule_id!==id||graph.rule_revision!==revision))return null;
  if(edgeId!==null&&(!graph||graph.edges.filter(e=>e.edge_id===edgeId).length!==1))return null;
  return rule;
}

// Compare literal HA wall-clock intervals, including a span crossing
// midnight. A shared boundary alone does not establish an overlap.
function lightIntervals(steps){
  if(steps.length===2)return [[0,86400]];
  if(steps.length!==3||!steps[1].window)return null;
  const seconds=value=>{
    const [h,m,s=0]=value.split(':').map(Number);
    return h*3600+m*60+s;
  };
  const [lower,upper]=steps[1].window;
  const start=lower?seconds(lower):0,end=upper?seconds(upper):86400;
  if(start===end)return null;
  return start<end?[[start,end]]:[[start,86400],[0,end]];
}

// A potential opposition is narrower than two configured references.
// Compare only enabled, linear paths with the exact same trigger and
// hold setting. Do not infer priority, actual execution or a missing rule.
function opposingLights(paths){
  const first=new Map();
  for(const {rule,change,operation,source} of paths){
    if(rule.state!=='on')continue;
    const p=rule.program,windows=lightIntervals(p.moduleSteps);
    if(!windows)continue;
    const delay=p.parameters.find(f=>f.role==='duration'&&f.node==='n0');
    const key=JSON.stringify([source.member_id,change,delay?.helper??delay?.value??0]);
    const active=first.get(key)??[];
    for(const prior of active){
      if(prior.operation===operation||prior.rule.id===rule.id)continue;
      if(prior.windows.some(([a,b])=>windows.some(([c,d])=>Math.max(a,c)<Math.min(b,d))))
        return [prior.rule,rule];
    }
    active.push({rule,windows,operation});
    first.set(key,active);
  }
  return null;
}

// Classify only configured relationships in this exact snapshot. A reference
// in a condition or a scene is not an instruction to switch that lamp.
export function lightTargetReview(zone,view,row,zones=[zone]){
  const hits=view.groups.light.filter(e=>e.row.member_id===row?.member_id||e.row.entity_id===row?.entity_id);
  if(hits.length!==1||hits[0].row!==row||row.domain!=='light'||row.snapshot_id!==zone.scope.snapshot_id)return null;
  const scenes=hits[0].scenes??[];
  const shared=zones.some(z=>z!==zone&&z.input.deviceContent.entity_metadata.some(other=>
    other.member_id===row.member_id&&other.entity_id===row.entity_id));
  const tags=(zone.hints??[]).filter(h=>h.lights.some(l=>l.entity_id===row.entity_id&&l.member_id===row.member_id));
  const related=[];
  const directions=new Set(),direct=[];
  let competing=false;
  for(const r of view.rules){
    const via=scenes.filter(s=>s.rules.includes(r.row));
    if(!r.refs.includes(row)&&!via.length)continue;
    const p=r.program;
    const routes=view.moduleRoutes.filter(link=>link.program===p&&link.to==='light'&&
      link.targets.length===1&&link.targets[0]===row&&link.from==='presence'&&
      link.sources.length===1);
    const source=routes.length===1?routes[0].sources[0]:null;
    // A room and its presence group may drive the same light independently.
    // Recover the trigger from the exact local projection, never its label.
    const aggregate=source&&source.entity_id!==zone.scope.anchor&&
      zone.aggregates?.get(source)?.kind==='presence'&&p.references.includes(source);
    const exact=source&&(source.entity_id===zone.scope.anchor||aggregate)&&
      p.moduleSteps[0]?.primary===source.member_id&&
      (!p.recipe||(p.recipe.presence_source??zone.scope.anchor)===source.entity_id);
    let purpose=null;
    if(exact&&!p.partial&&!routes[0].partial&&(p.recipe||p.directLight)&&
       p.graph?.rule_revision===r.revision&&p.startRevision===r.revision&&
       p.graph.rule_id===r.id&&p.row===r.row&&p.references.includes(row)&&
       ['zone_id','revision','snapshot_id'].every(k=>p.graph.scope[k]===zone.scope[k])){
      const step=p.moduleSteps[p.graph.nodes.findIndex(n=>n.node_id===routes[0].node)];
      const change=p.moduleSteps[0]?.change;
      if(step?.primary===row.member_id&&change&&(!p.recipe||p.recipe.when===change&&
          p.recipe.action===step.operation&&p.recipe.target===row.entity_id)){
        if(change==='entered'&&step.operation==='light.turn_on')purpose='Präsenzbeginn → Licht ein';
        if(change==='left'&&step.operation==='light.turn_off')purpose='Präsenzende → Licht aus';
        if(p.directLight&&step===p.moduleSteps.at(-1)&&['light.turn_on','light.turn_off'].includes(step.operation)){
          if(!purpose)purpose=change==='entered'?'Präsenzbeginn → Licht aus':'Präsenzende → Licht ein';
          direct.push({rule:r,change,operation:step.operation,source});
        }
      }
    }
    if(purpose){
      const direction=JSON.stringify([source.member_id,purpose]);
      if(directions.has(direction))competing=true;
      directions.add(direction);
    }
    related.push({rule:r,purpose,via,...(purpose&&aggregate?{aggregate:source}:{})});
  }
  const incomplete=zone.incomplete||zone.hintsIncomplete||zone.anchorReview||view.rules.some(r=>r.partial||!r.program.graph)||
    zone.programs.some(p=>p.row.domain==='scene'&&p.partial);
  // Unknown or equivalent group targets need a review before suggesting a
  // missing action. Do not transfer configured routes between group IDs.
  const inspectGroup=zone.platforms?.get(row.member_id)==='group'&&zone.lightSets?.get(row)?.entries.length!==1;
  const checkOff=!inspectGroup&&!shared&&!incomplete&&!tags.length&&!scenes.length&&direct.length===related.length&&
    direct.some(item=>item.operation==='light.turn_on'&&item.rule.state==='on')&&
    !direct.some(item=>item.operation==='light.turn_off');
  return {related,shared,tags,scenes,competing,incomplete,checkOff,opposing:opposingLights(direct),
    compare:!inspectGroup&&!incomplete&&!related.length&&!tags.length&&!scenes.length&&!shared};
}

function anchorState(zone){
  const {scope,input}=zone;
  const anchor=input.scopeAliasInput.presenceAnchor?.record;
  return anchor?.snapshot_id===scope.snapshot_id&&anchor.entity?.entity_id===scope.anchor?
    binary(anchor.entity.state):null;
}
// With more than one sensor there is no implicit choice of room reference.
function luxReading(entries){
  const value=entries.length===1?entries[0].value:null;
  return value?.unit==='lx'&&Number.isFinite(value.numeric)&&value.numeric>=0?value.state+' lx':null;
}
export function zoneFacts(zone){
  const {scope,input}=zone,{preparation}=input.scopeAliasInput;
  const presence=anchorState(zone);
  const source=new Map(preparation.registry_member_links.map(link=>[link.member_id,link]));
  const groups=groupsOf(),rules=[],local=new Map();
  for(const row of input.deviceContent.entity_metadata){
    const link=source.get(row.member_id);
    if(row.snapshot_id!==scope.snapshot_id||link?.entity_id!==row.entity_id)continue;
    const value=link.stock_member;
    const entry={row,value,options:zone.sounds?.get(row.member_id),climateTarget:zone.climateTargets?.get(row.member_id)};
    if(row.domain==='media_player')entry.speaker=()=>zone.liveReports?.get(row.member_id)?.speaker?
      zone.mediaInfo.get(row.member_id)??{}:null;
    local.set(row,entry);
    if(row.domain==='automation')continue;
    const category=zone.aggregates?.get(row)?.kind==='presence'?'presence':group(row);
    groups[category].push(entry);
  }
  for(const p of zone.programs){
    const entry=local.get(p.row);
    // Scene membership is local to this snapshot. Keep the reverse link on
    // the display entry, never in the rule's own targets or Brain graph.
    if(entry&&p.row.domain==='scene'){
      const members=p.references.filter(r=>local.has(r)&&r!==p.row);
      entry.scene={row:p.row,members,partial:p.partial||members.length!==p.references.length,rules:[]};
      for(const row of members)if(row.domain==='light')
        (local.get(row).scenes??=[]).push(entry.scene);
      continue;
    }
    if(!entry||p.row.domain!=='automation')continue;
    const refs=p.references.filter(r=>local.has(r)&&r!==p.row);
    // Keep references to this snapshot's original observations. The live
    // updater mutates those objects in place, including in overlapping zones.
    rules.push({id:p.row.entity_id,member:p.row.member_id,row:p.row,state:binary(entry.value.state),
      revision:p.revision??p.startRevision??null,partial:p.partial,refs,
      samples:new Map(refs.map(row=>[row,local.get(row).value])),
      managed:p.managed,program:p,anchor:p.anchor===true});
  }
  // The domain projection already validates the original HA rule and step
  // identities. Reuse it for both the module plan and spatial handovers.
  const moduleRoutes=zoneModuleLinks(zone),junctions=[];
  const byProgram=new Map(rules.map(r=>[r.program,r]));
  for(const rule of rules){rule.junctions=[];rule.controllerInputs=new Set();rule.soundTargets=new Set();}
  const readers=new Map();
  for(const route of moduleRoutes){
    const rule=byProgram.get(route.program);
    for(const input of route.controllerRows??[])rule?.controllerInputs.add(input);
    if(rule&&route.to==='soundcloud'&&!route.mediaVia)for(const target of route.targets){
      if(target.domain==='media_player'&&rule.refs.includes(target))rule.soundTargets.add(target);
    }
    for(const row of route.sources){
      if(!readers.has(row))readers.set(row,new Set());
      readers.get(row).add(route.program);
    }
  }
  const recorded=new Map();
  for(const route of moduleRoutes)for(const row of route.targets){
    const writer=byProgram.get(route.program);
    if(!writer?.refs.includes(row))continue;
    for(const peer of readers.get(row)??[]){
      const reader=byProgram.get(peer);
      if(!route.next.includes(peer)||reader===writer||!reader?.refs.includes(row))continue;
      if(!recorded.has(row))recorded.set(row,new Map());
      const pairs=recorded.get(row);
      if(!pairs.has(writer))pairs.set(writer,new Set());
      if(pairs.get(writer).has(reader))continue;
      pairs.get(writer).add(reader);
      const junction={member:row,writer:writer.program,reader:reader.program,
        writerRevision:writer.revision,readerRevision:reader.revision};
      writer.junctions.push(junction);reader.junctions.push(junction);junctions.push(junction);
    }
  }
  const lux=luxReading(groups.lux);
  const helpers=new Map();
  for(const rule of rules)for(const row of rule.refs){
    if(row.domain==='input_number'||row.domain==='timer')helpers.set(row,local.get(row).value);
    const scene=local.get(row).scene;
    if(!scene)continue;
    const graph=rule.program.graph;
    if(graph&&graph.rule_id===rule.id&&graph.rule_revision===rule.revision&&
       rule.program.startRevision===rule.revision&&
       ['zone_id','revision','snapshot_id'].every(k=>graph.scope?.[k]===scope[k])&&
       graph.nodes.some(n=>n.member_id===row.member_id||n.member_ids?.includes(row.member_id)))
      scene.rules.push(rule.row);
  }
  return {presence,lights:lightCounts([{zone,entries:groups.light}]),lux,groups,rules,helpers,moduleRoutes,junctions,timerReadings:zone.cardReadings};
}

function timerReport(facts,row,value,format){
  return known(value.state)?facts.timerReadings?.get(row)??format(value):format(value);
}

// Only an exact reference in this zone's current definition is a rule helper.
// A report neither defines the configured parameter nor proves that the rule ran.
export function helperCaption(facts,row,format){
  const value=facts.helpers.get(row);
  if(!value)return '';
  const timer=row.domain==='timer';
  const state=timer?timerReport(facts,row,value,format):format(value);
  return (timer?'Timer':'Gemeldet')+' · '+state;
}

// Compare the threshold at an existing duration trigger, never a timer deadline.
// Direction comes from a verified recipe or an explicit source transition.
export function helperScenario(zone,view,row,choices=ruleHelperChoices(zone)){
  const value=view.helpers.get(row),limit=zone.limits?.get(row);
  const minutes=choices.duration.get(row.entity_id)?.value;
  if(!limit||!Number.isSafeInteger(minutes)||value?.unit!=='min'||value.numeric!==minutes||
     row.snapshot_id!==zone.scope.snapshot_id||!zone.input.deviceContent.entity_metadata.includes(row))return null;
  const link=zone.input.scopeAliasInput.preparation.registry_member_links.find(l=>
    l.member_id===row.member_id&&l.entity_id===row.entity_id);
  if(link?.stock_member!==value)return null;
  const {min,max,step}=limit;
  if(![min,max,step].every(Number.isFinite)||min>=max||step<=0||minutes<min||minutes>max)return null;
  const bindings=[];
  for(const rule of view.rules){
    if(rule.partial||!rule.refs.includes(row)||helperAvailability(zone,'duration',rule,choices)!=='bound')continue;
    const {graph,parameters,recipe}=rule.program;
    if(!['zone_id','revision','snapshot_id'].every(k=>graph.scope?.[k]===zone.scope[k]))continue;
    const fields=parameters.filter(f=>f.role==='duration'&&f.unit==='min'&&f.helper===row.entity_id);
    if(fields.length!==1||recipe&&recipe.helpers?.duration!==row.entity_id)continue;
    const [field]=fields;
    const source=field.entity===zone.scope.anchor?zone.input.scopeAliasInput.presenceAnchor.alias:
      rule.refs.find(m=>m.entity_id===field.entity);
    const trigger=graph.nodes.find(n=>n.node_id===field.node&&n.kind==='trigger');
    if(!source||!Array.isArray(trigger?.member_ids)||trigger.member_ids.length!==2||
       !trigger.member_ids.includes(source.member_id)||!trigger.member_ids.includes(row.member_id))continue;
    bindings.push({rule,when:recipe?.when??field.when??null,entity:field.entity});
  }
  if(!bindings.length)return null;
  return {minutes,bindings,variants:minuteVariants(minutes,limit)};
}

function minuteVariants(minutes,{min,max,step}){
  // Respect both the duration contract (whole minutes) and HA's grid relative to min.
  return [-2,-1,1,2].map(delta=>{
    const n=minutes+delta,steps=(n-min)/step,nearest=Math.round(steps);
    const inRange=n>=0&&n<=1440&&n>=min&&n<=max;
    const valid=inRange&&Number.isSafeInteger(nearest)&&Math.abs(steps-nearest)<=Number.EPSILON*Math.max(1,steps)*4;
    return {delta,minutes:n,valid,inRange};
  });
}

// Match the exact local presence trigger and the selected light's action.
// An ambiguous binding stays ambiguous even if only one helper has a report.
export function lightAfterrun(zone,view,light,preparedPlan){
  if(!view||!light?.id||light.zone!==zone.scope.zone_id)return null;
  const {lights,reviews}=preparedPlan??modulePlan(zone,view);
  const target=lights.find(({row})=>row.member_id===light.id)?.row;
  if(!target)return null;
  let match=null;
  for(const [rule,review] of reviews){
    const {graph,recipe,moduleSteps}=rule.program;
    // The standard review also accepts switch-on rules. Only a typed,
    // single-target switch-off can support this afterrun comparison.
    if(!Array.isArray(moduleSteps)||moduleSteps.length!==graph.nodes.length)continue;
    const step=moduleSteps.at(-1),action=graph.nodes.at(-1);
    if(step?.kind!=='action'||step.operation!=='light.turn_off'||step.primary!==light.id||
       !Array.isArray(step.ids)||step.ids.length!==1||step.ids[0]!==light.id)continue;
    const field=review.bound.find(f=>f.role==='duration');
    if(!field||field.entity!==zone.scope.anchor||(recipe?.when??field.when)!=='left'||
       action.kind!=='action'||action.member_id!==light.id||!rule.refs.includes(target)||
       (recipe&&(recipe.action!==step.operation||recipe.target!==target.entity_id)))continue;
    if(match)return null;
    match={rule,helper:field.helper};
  }
  if(!match)return null;
  const {rule,helper}=match;
  const row=rule.refs.find(r=>r.entity_id===helper);
  const example=row&&helperScenario(zone,view,row);
  if(!example?.bindings.some(b=>b.rule===rule&&b.when==='left'&&b.entity===zone.scope.anchor))return null;
  return {rule:rule.id,state:rule.state,helper,minutes:example.minutes,variants:example.variants};
}

// Keep the intent from pointer/key down if a live update replaces the
// members of a group before click. A later, distinct activation may proceed.
const playerPress=new WeakMap();
export function bindPlayerPress(button,intent){
  if(!intent?.group)return;
  const start=()=>playerPress.set(button,JSON.stringify(intent));
  button.onpointerdown=start;
  button.onkeydown=e=>{if(!e.repeat&&(e.key==='Enter'||e.key===' '))start();};
  button.onpointercancel=()=>playerPress.delete(button);
}
export function playerPressMatches(button,intent){
  const before=playerPress.get(button);
  playerPress.delete(button);
  return before===undefined||before===JSON.stringify(intent);
}

// Resolve transport from the current reciprocal reports on every redraw.
// A secondary speaker retains its own volume but cannot redirect transport.
function playerIntent(entry,operation){
  const speaker=entry.speaker?.(),id=entry.row.member_id;
  const group=speaker?.group?.members;
  if(speaker&&(!group||group[0]!==id||speaker.group.coordinator!==id))return null;
  const collective=group?.length>1;
  const title=operation==='media_pause'?(collective?'Gruppe pausieren':'Pause'):
    operation==='media_play'?(collective?'Gruppe fortsetzen':'Fortsetzen'):
    operation==='media_previous_track'?(collective?'Gruppe · Vorheriger Titel':'Vorheriger Titel'):
    (collective?'Gruppe · Nächster Titel':'Nächster Titel');
  return {title,action:'media_player.'+operation,...(group?{group:group.slice()}:{})};
}

export function quickIntent(entry){
  const {row,value,options}=entry;
  const d=row.domain,state=value.state;
  if(d==='scene'&&state!=null&&state!=='unavailable')return {title:'Szene aktivieren',action:'scene.turn_on'};
  if(!known(state))return null;
  if(['light','input_boolean','switch','fan'].includes(d)&&binary(state)){
    return state==='on'?{title:'Ausschalten',action:d+'.turn_off'}:{title:'Einschalten',action:d+'.turn_on'};
  }
  if(d==='media_player'&&((state==='playing'&&options?.transport==='media_pause')||
     (state==='paused'&&options?.transport==='media_play')))
    return playerIntent(entry,options.transport);
  return null;
}
export function climateIntent(entry){
  if(entry?.row?.domain!=='climate'||!['heat','cool','auto'].includes(entry.value?.state)||
     !Number.isFinite(entry.climateTarget?.target)||!['°C','°F'].includes(entry.climateTarget?.unit))return null;
  return {title:'Solltemperatur in HA einstellen',action:'climate.set_temperature',
    parameters:{temperature:entry.climateTarget.target}};
}
export function volumeAvailable(entry){
  return entry?.row?.domain==='media_player'&&['playing','paused','buffering'].includes(entry.value?.state)&&
    Number.isFinite(entry.options?.level)&&entry.options.level>=0&&entry.options.level<=1;
}
// A single transport and volume strip for detail, zone and both zoom levels.
// It owns no player state. A changed group must be seen before activation.
export function attachPlayerControls(host,entry,actions,current,name,part='volume'){
  if(entry?.row.domain!=='media_player'||!actions?.openQuick)return null;
  if(!entry.speaker?.())return attachVolume(host,entry,actions,current,name,part);
  const doc=host.ownerDocument,box=doc.createElement('div'),bar=doc.createElement('div');
  box.className='ps-player-controls';bar.className='ps-tools';
  const groupNote=doc.createElement('small');
  groupNote.className='ps-z-meta';
  box.append(bar,groupNote);host.append(box);
  let volume=null;
  const {row,value}=entry;
  const track=(key,operation)=>{
    const button=doc.createElement('button');
    button.type='button';button.dataset.directPart=part+'-'+key;
    bar.append(button);
    let drawn=null;
    const intent=()=>['paused','playing'].includes(value.state)&&entry.speaker?.()?.[key]===true?
      playerIntent(entry,operation):null;
    button.onclick=()=>{
      const next=intent();
      if(!playerPressMatches(button,next)||!current()||!button.isConnected||button.hidden||
         !next||drawn!==JSON.stringify(next))return;
      return actions.openQuick(row,current,button,next.action,{},
        {name,title:next.title,state:value.state,group:next.group});
    };
    return ()=>{
      const next=intent();
      drawn=next?JSON.stringify(next):null;
      bindPlayerPress(button,next);
      button.hidden=!next;
      if(next)button.textContent=next.title;
      return !!next;
    };
  };
  const prev=track('previous','media_previous_track'),next=track('next','media_next_track');
  const refresh=()=>{
    const before=prev(),after=next(),group=entry.speaker?.()?.group;
    bar.hidden=!before&&!after;
    groupNote.textContent=!group?'Gruppe offen · Transport nicht verfügbar':
      group.coordinator!==row.member_id?'Wiedergabe am Gruppenkoordinator steuern':'';
    groupNote.hidden=!groupNote.textContent;
    if(!volume&&volumeAvailable(entry))volume=attachVolume(box,entry,actions,current,name,part);
    else volume?.refresh();
    box.hidden=bar.hidden&&groupNote.hidden&&(!volume||volume.box.hidden);
  };
  refresh();
  return {box,refresh};
}

// Single shared control for the module and both Brain point inspectors.
// Retire an unconfirmed draft when the transport-only event feed has no
// fresh volume reading. Never switch playback on to reveal this control.
export function attachVolume(host,entry,actions,current,name,part='volume'){
  if(!actions?.openQuick||!volumeAvailable(entry))return null;
  const {row,value}=entry,doc=host.ownerDocument;
  const box=doc.createElement('div'),label=doc.createElement('label'),text=doc.createElement('span'),
    slider=doc.createElement('input'),set=doc.createElement('button');
  box.className='ps-z-adjust';slider.type='range';slider.min='0';slider.max='100';slider.step='1';
  slider.setAttribute('aria-label','Lautstärke · '+name);
  set.type='button';set.dataset.directPart=part;set.textContent='Lautstärke einstellen';
  let busy=false;
  const reset=()=>{
    slider.value=String(Math.round(entry.options.level*100));
    text.textContent=(entry.speaker?.()?'Lautstärke dieses Lautsprechers · ':'Lautstärke · ')+slider.value+' %';
  };
  const refresh=()=>{
    const valid=volumeAvailable(entry)&&current();
    box.hidden=!valid;set.disabled=slider.disabled=!valid||busy;
    if(valid)reset();
  };
  slider.oninput=()=>{if(current()&&volumeAvailable(entry))text.textContent='Wunsch · '+slider.value+' %';};
  set.onclick=async()=>{
    const pct=Number(slider.value);
    if(busy||!current()||!box.isConnected||!set.isConnected||set.disabled||!volumeAvailable(entry)||
       !Number.isInteger(pct)||pct<0||pct>100||pct===Math.round(entry.options.level*100))return;
    busy=true;set.disabled=slider.disabled=true;
    try{
      await actions.openQuick(row,current,set,'media_player.volume_set',{volume_level:pct/100},
        {name,title:'Lautstärke auf '+pct+' % setzen',state:value.state});
    }finally{
      busy=false;if(box.isConnected)refresh();
    }
  };
  label.append(text,slider);box.append(label,set);host.append(box);refresh();
  return {box,refresh};
}
// Resolve a step only through its own local rule graph. A partial target
// list is a set of references, never an instruction to switch the group.
export function stepLinks(zone,rule,nodeId){
  const graph=rule?.program?.graph;
  if(!graph||!zone.programs.includes(rule.program)||rule.id!==graph.rule_id||rule.revision!==graph.rule_revision||
     !['zone_id','revision','snapshot_id'].every(k=>graph.scope[k]===zone.scope[k]))return [];
  const nodes=graph.nodes.filter(n=>n.node_id===nodeId);
  if(nodes.length!==1)return [];
  const node=nodes[0];
  const ids=node.member_ids??[node.member_id];
  if(!Array.isArray(ids)||ids.length!==new Set(ids).size)return [];
  const byId=new Map(),references=new Set(rule.program.references);
  for(const row of rule.refs){
    if(row.snapshot_id!==zone.scope.snapshot_id||!references.has(row)||byId.has(row.member_id))return [];
    byId.set(row.member_id,row);
  }
  return ids.filter(id=>byId.has(id)).map(id=>byId.get(id));
}

export function ruleSignal(rule,recent){
  const start=recent.get(rule.id);
  return start&&rule.revision&&start.revision===rule.revision?start.started:null;
}

// All transitions return through the existing presentation owner. A refresh
// retires every old callback, including those on already detached controls.
// Aggregate the exact same HA rows at both scales. A native light group
// is not another single light and neither its any/all state nor a matching
// target set establishes an individual light's current state. Shared IDs
// count once in the house; unknown/conflicting reports remain unknown.
function lightCounts(views){
  const reports=new Map();
  let incomplete=false;
  for(const {zone,entries} of views){
    incomplete ||= zone.incomplete===true;
    for(const {row,value} of entries){
      if(row.domain!=='light')continue;
      const id=row.member_id;
      const report=reports.get(id)??{states:new Set(),group:false,unresolved:false};
      report.states.add(binary(value.state));
      if(zone.platforms?.get(id)==='group'){
        report.group=true;
        // The existing set is only a comparison at the time of the read.
        const members=zone.lightSets?.get(row)?.members;
        if(!Array.isArray(members)||!members.length)report.unresolved=true;
      }
      reports.set(id,report);
    }
  }
  const counts={on:0,off:0,unknown:0,groups:0,groupMissing:0,unresolvedGroups:0,incomplete,conflicts:0};
  for(const report of reports.values()){
    const state=report.states.size===1?[...report.states][0]:null;
    if(report.group){
      counts.groups++;
      if(state===null)counts.groupMissing++;
      if(report.unresolved)counts.unresolvedGroups++;
      continue;
    }
    counts[state??'unknown']++;
    if(report.states.has('on')&&report.states.has('off'))counts.conflicts++;
  }
  return counts;
}
export function houseSummary(zones,facts){
  let present=0,unknown=0;
  for(const z of zones){
    const value=facts.get(z);
    if(value.presence==='on')present++;
    else if(value.presence!=='off')unknown++;
  }
  const c=lightCounts(zones.map(zone=>({zone,entries:facts.get(zone).groups.light})));
  return {present,unknown,lights:c.on,off:c.off,missing:c.unknown,groups:c.groups,
    groupMissing:c.groupMissing,unresolvedGroups:c.unresolvedGroups,incomplete:c.incomplete,
    ...(c.conflicts?{conflicts:c.conflicts}:{})};
}
// A confirmed read-time light set is a comparison, not a zone-wide command
// or a semantic role. In particular a larger count is not proof of coverage.
export function houseLightChoices(zone,view,zones=[zone]){
  const rows=new Set(zone.input.deviceContent.entity_metadata);
  const lights=view.groups.light.filter(e=>e.row.domain==='light'&&
    e.row.snapshot_id===zone.scope.snapshot_id&&rows.has(e.row));
  const groups=lights.filter(e=>zone.platforms?.get(e.row.member_id)==='group');
  const groupRows=new Set(groups.map(e=>e.row));
  const leaves=lights.filter(e=>!groupRows.has(e.row)).map(e=>e.row);
  const local=new Set(leaves),elsewhere=new Map();
  for(const z of zones)if(z!==zone)for(const r of z.input.deviceContent.entity_metadata){
    if(r.domain!=='light')continue;
    if(!elsewhere.has(r.member_id))elsewhere.set(r.member_id,new Set());
    elsewhere.get(r.member_id).add(r.entity_id);
  }
  const shared=row=>elsewhere.get(row.member_id)?.has(row.entity_id)===true;
  return groups.map(entry=>{
    const row=entry.row,set=zone.lightSets?.get(row);
    const members=set?.members;
    const valid=Array.isArray(members)&&members.length>0&&members.length===set.total&&
      Array.isArray(set.entries)&&set.entries.includes(row)&&new Set(members).size===members.length&&members.every(r=>local.has(r));
    const full=valid&&!zone.incomplete&&members.length===local.size&&leaves.every(r=>members.includes(r));
    const across=shared(row)||valid&&members.some(shared);
    return {entry,total:valid?members.length:null,full,shared:across};
  });
}
// A house request names one current native group or one already bound script.
// It is only a request for the existing HA preview, not a direct command.
export function housePreviewIntent(zone,view,zones,row,role){
  if(role==='light'){
    const match=houseLightChoices(zone,view,zones).find(c=>c.entry.row===row);
    if(!match||!Number.isSafeInteger(match.total)||match.total<1||match.total>255||match.entry.value.state!=='on')return null;
    return {action:'light.turn_off',state:'on',count:match.total,shared:match.shared,title:'Diese HA-Lichtgruppe ausschalten · '+match.total+
      (match.total===1?' Lichtziel':' Lichtziele')+' beim Einlesen · '+(match.full?'Sichtbare Einzellichter beim Einlesen abgedeckt; keine bestätigte Gesamtrolle.':'Teilmenge.')+
      (match.shared?' Auch andere Zonen können betroffen sein.':'')+
      ' Aktueller Gruppenumfang und Wiederaktivierung durch Regeln offen.'};
  }
  if(role==='end'){
    const match=view.groups.more.find(e=>e.row===row&&e.row===zone.endScript&&e.row.domain==='script'&&
      e.row.snapshot_id===zone.scope.snapshot_id);
    if(match?.value.state==='off')return {action:'script.turn_on',state:'off',
      title:'Bestehendes Zonenabschluss-Skript starten · Kann mehrere Geräte beeinflussen. Skriptwirkung offen.'};
  }
  return null;
}
export function roomSummary(zone,house){
  const area=house?.zones.find(z=>z.zone_id===zone.scope.zone_id&&z.revision===zone.scope.revision)?.area_measurements;
  if(!area||house.snapshot_id!==zone.scope.snapshot_id)return [];
  const values=[];
  for(const [type,unit] of [['temperature','°C'],['relative_humidity','%']]){
    const b=area.bindings[type];
    if(b?.configuration_status!=='configured')continue;
    const {status,value:initial}=house.members.find(m=>m.id===b.report_member_id)?.report??{};
    // The snapshot owns the native reference. Only its accepted local reading
    // may supersede the value, including when the new report is unknown.
    const current=liveMetric(zone,b.report_member_id);
    const value=current ? (current.row.entity_id===b.entity_id&&
      current.metric===(type==='temperature'?'temperature':'humidity')?current.link.stock_member:null)
      : b.report_status==='reported'?initial:null;
    if(status==='consistent_supplied'&&initial?.snapshot_id===house.snapshot_id&&initial.id===b.report_member_id&&
       (value?.unit===unit||type==='temperature'&&value?.unit==='°F'))
      values.push(value.state+' '+value.unit);
    else values.push(type==='temperature'?'Temperatur offen':'Feuchte offen');
  }
  return values;
}
const stepTitles=new Map([['state','Zustand'],['numeric_state','Zahlenwert'],['time','Uhrzeit'],
  ['delay','Wartezeit'],['wait_template','Auf Bedingung warten'],['wait_for_trigger','Auf Auslöser warten'],
  ['light.turn_on','Licht einschalten'],['light.turn_off','Licht ausschalten'],['timer.start','Timer starten'],
  ['timer.finished','Timer abgelaufen'],['timer.cancel','Timer abbrechen'],['trigger','Auslöser prüfen'],
  ['input_boolean.turn_on','Schalthelfer einschalten'],['input_boolean.turn_off','Schalthelfer ausschalten'],
  ['switch.turn_on','Schalter einschalten'],['switch.turn_off','Schalter ausschalten'],
  ['switch.is_on','Schalter ist an'],['switch.is_off','Schalter ist aus'],
  ['switch.turned_on','Schalter eingeschaltet'],['switch.turned_off','Schalter ausgeschaltet'],
  ['scene.turn_on','Szene aktivieren'],['script.turn_on','Skript starten'],
  ['media_player.select_source','Medienquelle wählen'],['media_player.play_media','Medium wiedergeben']]);
export function stepCaption(label){
  const name=label.split(' · ',1)[0],title=stepTitles.get(name);
  return title?title+label.slice(name.length):label;
}
export function zoneDeviceSections(entries,devices){
  const source=new Map(entries.map(entry=>[entry.row,entry])),sections=[];
  for(const group of devices){
    const members=[];
    for(const row of group.members)if(source.has(row)){
      members.push(source.get(row));source.delete(row);
    }
    if(members.length)sections.push({group,entries:members});
  }
  if(source.size)sections.push({group:null,entries:[...source.values()]});
  return sections;
}

const switchOrder=['light','switch','input_boolean'];
// Only divide long switch lists. Classify by the actual HA domain, never
// by a name or reported state. Each card keeps its exact row and binding.
export function moduleCollections(zone,id,entries){
  if(entries.length<=8||!['light','switches'].includes(id))return null;
  const byType=Array.from(zoneSections(zone,entries),([title,rows])=>({title,rows,kind:rows[0].row.domain}));
  return byType.sort((a,b)=>switchOrder.indexOf(a.kind)-switchOrder.indexOf(b.kind));
}

// One dimmer for the zone, device card and both Brain views. Native input
// events paint the target. A completed gesture dispatches one existing action.
export function attachDimmer(host,row,reading,actions,current,name,part='brightness'){
  let reported=reading?.brightnessPct;
  if(row?.domain!=='light'||reading?.state!=='on'||!actions?.openQuick||
     !Number.isInteger(reported)||reported<0||reported>100)return null;
  const doc=host.ownerDocument,el=tag=>doc.createElement(tag);
  const box=el('div'),label=el('span'),slider=el('input');
  box.className='ps-z-adjust ps-dimmer';
  slider.type='range';slider.min='1';slider.max='100';slider.step='1';
  slider.dataset.directPart=part;
  slider.setAttribute('aria-label','Helligkeit · '+name);
  slider.title='Ziehen und loslassen oder Pfeiltasten verwenden. Escape bricht ab.';
  let baseline=Math.max(1,reported);
  const keys=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'];
  let pointer=null,pressed=false,cancelled=false,timer=null,busy=false;
  const paint=(value,target)=>{
    label.textContent=(target?'Ziel':'Helligkeit')+' · '+value+' %';
    slider.setAttribute('aria-valuetext',value+' %');
    box.dataset.adjusting=String(target);
  };
  const reset=()=>{
    slider.value=String(baseline);
    paint(reported,false);
  };
  const cancel=()=>{
    clearTimeout(timer);timer=null;pressed=false;cancelled=true;reset();
  };
  const valid=()=>current()&&slider.isConnected&&!doc.hidden;
  const commit=async()=>{
    clearTimeout(timer);timer=null;
    if(busy||cancelled||pointer!==null||pressed)return;
    const value=Number(slider.value);
    if(!valid()||!Number.isInteger(value)||value<1||value>100||value===baseline)return reset();
    busy=true;slider.setAttribute('aria-disabled','true');
    try{
      await actions.openQuick(row,current,slider,'light.turn_on',{brightness_pct:value},
        {name,title:'Helligkeit auf '+value+' % setzen',state:'on'});
    }finally{
      busy=false;slider.removeAttribute('aria-disabled');
      if(slider.isConnected)reset();
    }
  };
  slider.dataset.liveDimmer=row.member_id;
  slider.addEventListener?.('ps-reading',()=>{
    if(!slider.isConnected||!current())return;
    const n=reading.brightnessPct;
    if(reading.state!=='on'||!Number.isInteger(n)){
      cancel();box.remove();return;
    }
    if(n===reported)return;
    reported=n;baseline=Math.max(1,n);
    // A delayed key commit or drag begun on a different value must not
    // undo a newer external adjustment. No change event is synthesized.
    if(!busy&&(pointer!==null||pressed||timer!==null))cancel();
    else if(!busy)reset();
  });
  slider.onpointerdown=e=>{
    if(busy||e.isPrimary===false||(e.button!=null&&e.button!==0)){e.preventDefault();return;}
    clearTimeout(timer);timer=null;cancelled=false;pressed=false;pointer=e.pointerId;
  };
  slider.onpointercancel=e=>{
    if(e.pointerId===pointer){pointer=null;cancel();}
  };
  slider.onpointerup=e=>{
    if(e.pointerId!==pointer)return;
    pointer=null;
    if(cancelled)reset();
    else void commit();
  };
  slider.onkeydown=e=>{
    if(e.key==='Escape'){e.preventDefault();if(!busy)cancel();return;}
    if(!keys.includes(e.key))return;
    if(busy||pointer!==null){e.preventDefault();return;}
    clearTimeout(timer);timer=null;cancelled=false;pressed=true;
  };
  slider.onkeyup=e=>{
    if(!pressed||!keys.includes(e.key))return;
    pressed=false;
    timer=setTimeout(commit,240);
  };
  slider.onblur=()=>{if(!busy&&(pressed||timer!==null||pointer!==null)){pointer=null;cancel();}};
  slider.oninput=()=>{
    if(cancelled||!valid())return reset();
    if(!busy)paint(Number(slider.value),true);
  };
  slider.onchange=()=>{
    if(cancelled)return reset();
    if(timer===null)void commit();
  };
  reset();box.append(label,slider);host.append(box);
  return slider;
}

// A closed group may have no DOM cards yet. Its identity must still include
// every local member, even while quick controls have borrowed a mounted card.
const controlSets=new WeakMap();
export function controlSetKey(box){return controlSets.get(box)?.key;}
export function showControlGroup(panel,member){
  for(const box of panel.querySelectorAll('details.ps-control-set[data-control-set]')){
    const group=controlSets.get(box);
    if(group?.contains(member)){group.open();return;}
  }
}
export function restoreControlSet(box,open){
  const group=controlSets.get(box);
  if(!group)return;
  if(open)group.open();
  else box.open=false;
}

// Navigation hints and the rendered menu share a vocabulary. Only the
// current snapshot decides which of these modules may actually be shown.
export const zonePages=Object.freeze({rules:'Automationen',mood:'Szenen',learn:'Lernen & Styx',
  communication:'Nachrichten & Sprache',dashboards:'Weitere HA-Ansichten'});
export function zoneModuleNames(ref=true,hasSwitches=true){
  const names={light:'Licht & Schalter',presence:'Anwesenheit',lux:'Helligkeit',time:'Tageszeit',mood:'Stimmung & Musik',climate:'Raumklima',rules:'Verbindungen',more:'Geräte',manage:'Verwalten'};
  if(ref){
    names.homekit='HomeKit';
    names.communication=zonePages.communication;
  }
  if(hasSwitches)names.switches='Schalthelfer';
  return names;
}

// A trace is a bounded excerpt of one HA run. Neither current readings nor
// the configured graph supply missing steps or prove a device response.
const runOutcomes={finished:'Beendet',aborted:'Abgebrochen',error:'Fehler',stopped:'Gestoppt'};
const runCommands={'light.turn_on':'Licht einschalten','light.turn_off':'Licht ausschalten',
  'switch.turn_on':'Schalter einschalten','switch.turn_off':'Schalter ausschalten',
  'timer.start':'Timer starten','timer.cancel':'Timer abbrechen'};
const runEffect='Gerätewirkung offen. Die aktuelle Meldung steht am Gerät.';
function runExcerpt(zone,name,body,reply,lightId){
  const exact=(item,keys)=>item&&typeof item==='object'&&!Array.isArray(item)&&
    Object.keys(item).length===keys.length&&keys.every(k=>Object.hasOwn(item,k));
  const keys=Object.keys(body);
  if(!exact(reply,[...keys,'status','observation'])||reply.status!=='rule-run'||
     keys.some(k=>reply[k]!==body[k]))return null;
  const run=reply.observation;
  if(run===null)return {text:'Kein eindeutig zugeordneter Lauf verfügbar.'};
  if(!exact(run,['start','outcome','trigger','check','actions']))return null;
  const {start,outcome,trigger,check,actions}=run;
  if(typeof start!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(start)||
     !Number.isFinite(Date.parse(start))||new Date(start).toISOString().slice(0,19)!==start.slice(0,19)||
     typeof outcome!=='string'||!Object.hasOwn(runOutcomes,outcome)||
     trigger!==null&&(!Number.isSafeInteger(trigger)||trigger<1||trigger>192)||
     !Array.isArray(actions)||actions.length>6)return null;
  const {scope,input}=zone;
  const local=id=>{
    const rows=input.deviceContent.entity_metadata.filter(r=>r.entity_id===id);
    const alias=input.scopeAliasInput.presenceAnchor?.alias;
    if(id===scope.anchor&&alias?.entity_id===id&&alias.member_id==='registry:'+scope.zone_id.slice(8)&&!rows.length)
      return 'Zonenpräsenz';
    return rows.length===1&&rows[0].snapshot_id===scope.snapshot_id?name(rows[0]):null;
  };
  const parts=['HA-Lauf vom '+new Date(start).toLocaleString('de-DE')+' · '+runOutcomes[outcome]+' · Ausschnitt'];
  if(trigger!==null)parts.push('Auslöser '+trigger);
  if(check!==null){
    if(outcome!=='aborted'||!exact(check,['entity','state','wanted'])||typeof check.entity!=='string'||
       !/^(?:binary_sensor|input_boolean)\.[a-z0-9_]{1,192}$/.test(check.entity)||
       !binary(check.state)||!binary(check.wanted)||check.state===check.wanted)return null;
    const title=local(check.entity);
    if(!title)return null;
    const state=v=>v==='on'?'Ein':'Aus';
    parts.push('Bedingung '+title+' im Lauf · '+state(check.state)+' gemeldet, '+state(check.wanted)+' erwartet (abweichend)');
  }
  // Validate the entire excerpt even when displaying only one light.
  const commands=[];
  for(const action of actions){
    if(!exact(action,['entity','operation'])||typeof action.operation!=='string'||
       !Object.hasOwn(runCommands,action.operation)||typeof action.entity!=='string'||
       !action.entity.startsWith(action.operation.split('.')[0]+'.'))return null;
    const title=local(action.entity);
    if(!title)return null;
    if(!lightId||action.entity===lightId)commands.push('Befehl · '+title+' · '+runCommands[action.operation]);
  }
  if(lightId&&commands.length)return {text:parts.join('. ')+'.',highlight:commands.join('. ')+'.'};
  if(lightId)parts.push('Im Ausschnitt ist kein Befehl für dieses Licht belegt');
  if(commands.length)parts.push(...commands,runEffect);
  return {text:parts.join('. ')+(commands.length?'':'.')};
}

export function showZoneControls({deviceSymbol,house,host,chooser,scopeChanged,zones,zone,facts,selected,labels,index,visit,current,showMember,
  goZone,goBrain,goRule,edit,actions,format,preferences,brain,browseMembers,devices=[],grouped,openOriginal,goHouseMember,cameraFor,moodPanel,pin,presentHere,insights,attention,ref,reviewLabels,draft,refresh:reloadZone,serviceRequest=exchange}){
  if(!host?.replaceChildren)return;
  host.replaceChildren();host.hidden=false;
  const doc=host.ownerDocument,view=facts.get(zone),allCards=new Map(),badges=new Map();
  const key=JSON.stringify([zone.scope.zone_id,zone.scope.anchor,zone.scope.tag]);
  const storage=preferences.defaults;
  const append=(box,tag,cls='',text='')=>{
    const el=doc.createElement(tag);if(cls)el.className=cls;
    el.textContent=text;box.append(el);return el;
  };
  const make=(box,text,fn,cls='')=>{
    const b=append(box,'button',cls,text);b.type='button';
    b.onclick=()=>{if(current()&&b.isConnected)fn(b);};return b;
  };
  const icon={house:'zones',brain:'brain',light:'light',presence:'binary_sensor',lux:'day',time:'timer',
    mood:'media_player',climate:'climate',rules:'automation',more:'device',manage:'input_number',
    switches:'input_boolean',homekit:'home',communication:'notice',dashboards:'dashboard',learn:'learn'};
  const signalText=s=>s==='on'?'Belegt':s==='off'?'Frei gemeldet':'Präsenz offen';
  const lightsText=l=>{
    const total=l.on+l.off+l.unknown;
    if(!total)return 'Kein Licht zugeordnet';
    return l.on+' an'+(l.off?' · '+l.off+' aus':'')+(l.unknown?' · '+l.unknown+' offen':'');
  };
  const groupCaption=c=>c.groups?c.groups+(c.groups===1?' Gruppe separat':' Gruppen separat'):'';
  const lightCaveats=c=>[c.groupMissing?'Gruppenstatus offen bei '+c.groupMissing:'',
    c.unresolvedGroups?'Gruppenziele beim Abruf offen bei '+c.unresolvedGroups:'',
    c.incomplete?'Lichtdaten unvollständig':''].filter(Boolean);
  const lightReportText=c=>[c.on+c.off+c.unknown?'Einzellichter · '+lightsText(c):
    c.groups||c.incomplete?'Keine Einzellichtmeldung':'Kein Licht zugeordnet',groupCaption(c),...lightCaveats(c)].filter(Boolean).join(' · ');
  const name=row=>labels.get(row.member_id)??row.label;
  const recent=new Map();
  const groupReadings=new Map();
  let linkedActivity,updateWhy;
  let runs=new Map();
  const running=rule=>rule.revision&&runs.get(rule.id)?.revision===rule.revision?runs.get(rule.id):null;
  const summaryOf=rules=>{
    const active=rules.filter(running);
    return active.length?'Laufend laut HA · '+active.length+(active.length===1?' Regel':' Regeln'):'';
  };
  function paint(){
    let total=0,elsewhere=false;
    for(const [z,{tile,badge}] of allCards){
      const starts=facts.get(z).rules.filter(rule=>ruleSignal(rule,recent));
      total+=starts.length;
      tile.dataset.started=String(!!starts.length);
      const ongoing=summaryOf(facts.get(z).rules);
      if(ongoing)elsewhere=true;
      tile.dataset.running=String(!!ongoing);
      badge.hidden=!starts.length&&!ongoing;
      badge.textContent=[starts.length?'HA-Start · '+starts.length:'',ongoing].filter(Boolean).join(' · ');
    }
    const here=view.rules.filter(r=>ruleSignal(r,recent));
    const last=here.sort((a,b)=>ruleSignal(b,recent)-ruleSignal(a,recent))[0];
    const ongoing=summaryOf(view.rules);
    live.dataset.started=String(!!last||!!total&&!ongoing);
    live.dataset.running=String(!!ongoing||!last&&elsewhere);
    live.hidden=preferences.section==='house'||!total&&!elsewhere;
    live.textContent=[last?'HA-Start · '+name(last.row)+' · '+time(ruleSignal(last,recent))+(here.length>1?' + '+(here.length-1)+' weitere':''):
      total&&!ongoing?'HA-Start in anderer Zone · Zonenübersicht öffnen':'',
      ongoing||(!last&&elsewhere?'Laufend in anderer Zone · Zonenübersicht öffnen':'')].filter(Boolean).join(' · ');
    linkedActivity?.();
    for(const [rule,{line,stamp,planStamp}] of badges){
      const ts=ruleSignal(rule,recent);
      line.dataset.started=String(!!ts);
      const run=running(rule);
      line.dataset.running=String(!!run);
      stamp.hidden=!ts&&!run;
      stamp.textContent=[ts&&'HA-Start um '+time(ts),run?.text,(ts||run)&&'Wirkung offen'].filter(Boolean).join(' · ');
      if(planStamp){
        planStamp.hidden=stamp.hidden;
        planStamp.textContent=stamp.hidden?'':' · '+stamp.textContent;
      }
    }
    updateWhy?.();
  }
  const time=ts=>new Date(ts).toLocaleTimeString('de-DE');
  const cardsLive=new WeakMap(),quickLive=new Map(),liveLabels=new WeakMap();
  const trackCaption=(el,node,tag)=>{
    if(node)liveLabels.set(el,()=>{
      el.textContent=stepCaption(node.label);
      if(tag&&el.textContent!==node.label)el.title=node.label;
    });
    el.dataset.liveCaption='';
  };
  const stats=houseSummary(zones,facts);
  const home=append(host,'section','ps-z-house');
  const houseTitle=append(home,'h2','','Habituszonen');
  const totalLabel=append(home,'strong'),uncertain=append(home,'small'),conflict=append(home,'small');
  function showTotals(stats){
    totalLabel.textContent=stats.present+' von '+zones.length+
      (zones.length===1?' Zone':' Zonen')+' belegt · '+[stats.lights+stats.off+stats.missing?
        stats.lights+(stats.lights===1?' Einzellicht an':' Einzellichter an'):'Keine Einzellichtmeldung',groupCaption(stats)].filter(Boolean).join(' · ');
    const gaps=[stats.unknown?'Präsenz offen in '+stats.unknown+(stats.unknown===1?' Zone':' Zonen'):'',
      stats.missing?'Einzellichtzustand offen bei '+stats.missing:'',...lightCaveats(stats)].filter(Boolean);
    uncertain.hidden=!gaps.length;
    uncertain.textContent=gaps.join(' · ');
    conflict.hidden=!stats.conflicts;
    conflict.textContent=stats.conflicts?'Widersprüchliche Einzellichtmeldungen bei '+stats.conflicts+
      (stats.conflicts===1?' Licht':' Lichtern'):'';
  }
  showTotals(stats);
  const top=append(host,'div','ps-zone-heading');
  const back=make(top,'‹ Alle Habituszonen · '+zones.length,overview,'ps-z-back');
  back.setAttribute('aria-controls','ps-zone-grid');
  const live=make(top,'',()=>{if(view.rules.some(r=>ruleSignal(r,recent)||running(r)))draw('rules',true);else overview();},'ps-z-live');
  live.hidden=true;
  const grid=append(host,'div','ps-z-grid');grid.id='ps-zone-grid';
  function fullBrain(){
    if(['zone','member','device'].includes(brain.dataset.level))brain.querySelector('[data-brain-home]')?.click();
  }
  for(const z of zones){
    const item=facts.get(z),{presence,lights,lux,rules}=item;
    const card=append(grid,'article','ps-z-house-card');
    card.dataset.houseZone=z.scope.zone_id;
    const detailFor=()=>{
      // Opening the current zone preserves the mounted module and its draft.
      if(z===zone)return openDetail();
      actions?.releaseHouse?.();
      preferences.section='detail';preferences.module=null;
      goZone?.(z.scope.zone_id);
    };
    const tile=make(card,'',detailFor,'ps-z-tile');
    tile.dataset.presence=presence??'unknown';tile.dataset.zone=z.scope.zone_id;
    append(tile,'strong','',z.title);
    const presenceLabel=append(tile,'span','ps-z-presence',signalText(presence));
    const count=z===zone?devices.length:(grouped?.get(z)??zoneDeviceGroups(z).groups).length;
    const lampCount=append(tile,'span','ps-z-light-count',lightReportText(lights));
    append(tile,'span','ps-z-inventory',count+(count===1?' Gerät':' Geräte')+' · '+
      rules.length+(rules.length===1?' Automation':' Automationen'));
    const luxLabel=item.groups.lux.length?append(tile,'small','',lux??'Lux prüfen'):null;
    const room=roomSummary(z,house);
    const roomLabel=room.length?append(tile,'small','',room.join(' · ')):null;
    const badge=append(tile,'span','ps-z-live');badge.hidden=true;
    // Keep commands as siblings of the navigation button. The house may
    // show every zone but cannot reuse the previous zone's native form.
    const actionBar=append(card,'div','ps-z-house-actions');
    const choices=houseLightChoices(z,item,zones),full=choices.filter(c=>c.full);
    const originalLink=(parent,row,role,text)=>{
      const b=make(parent,text,origin=>{
        if(preferences.section!=='house'||grid.hidden||origin.getAttribute?.('aria-busy')==='true')return;
        goHouseMember(z,row,role,origin);
      },'ps-z-house-original');
      b.dataset.houseMember=row.member_id;
      b.dataset.houseRole=role;
      b.dataset.originalLaunch='';
      b.title=row.entity_id;
      b.setAttribute('aria-label',z.title+' · '+text+' · '+row.entity_id);
      return b;
    };
    const previewLink=(parent,row,role,text)=>{
      if(!ref||typeof goHouseMember!=='function'||!actions?.openEntity)return null;
      const b=make(parent,text,origin=>{
        if(preferences.section!=='house'||grid.hidden||origin.disabled||
           !housePreviewIntent(z,item,zones,row,role))return;
        goHouseMember(z,row,role,origin,true);
      },'ps-z-house-preview');
      b.dataset.housePreviewMember=row.member_id;
      b.dataset.housePreviewRole=role;
      b.title=row.entity_id;
      b.setAttribute('aria-label',z.title+' · '+text+' · '+row.entity_id);
      const update=()=>{b.disabled=!housePreviewIntent(z,item,zones,row,role);};
      update();return {member:row.member_id,update};
    };
    const groupStates=[];
    if(item.groups.light.some(e=>e.row.domain==='light')){
      const fold=append(actionBar,'details','ps-z-house-light');
      const heading=append(fold,'summary','',full.length?'Lichtgruppe ausschalten …':'Lichter prüfen …');
      heading.setAttribute('aria-label',z.title+' · '+heading.textContent);
      append(fold,'small','',full.length?
        'Alle sichtbaren Einzellichter beim Einlesen abgedeckt. Keine bestätigte Gesamtrolle. Wähle die HA-Gruppe; Vorschau und Original öffnen schalten nichts.':
        'Keine vollständige Gesamtlichtgruppe belegt. Keine pauschale Abschaltung.');
      // Complete sets lead; partial or unknown sets are not an all-off
      // candidate, but may be deliberately inspected as native groups.
      const offered=full.length?full:choices;
      if(ref&&typeof goHouseMember==='function')for(const {entry,total,full:complete,shared} of offered){
        const {row,value}=entry;
        const line=append(fold,'div','ps-z-house-group');
        append(line,'strong','',row.label);
        if(choices.some(other=>other.entry!==entry&&other.entry.row.label===row.label))
          append(line,'small','',row.entity_id);
        const description=total===null?'Zielmenge offen':total+(total===1?' Lichtziel':' Lichtziele')+
          (complete?' · vollständig beim Einlesen':' · Teilmenge beim Einlesen');
        append(line,'small','',description+(shared?' · auch andere Zonen betroffen möglich':''));
        const report=append(line,'small');
        const update=()=>{report.textContent='Aktuell · '+(binary(value.state)==='on'?'Ein':binary(value.state)==='off'?'Aus':'Zustand offen');};
        update();groupStates.push({member:row.member_id,update});
        // Only a positively enumerated group offers a confirmed-action
        // preview. A missing set has the original HA card as its alternative.
        if(total!==null){
          const press=previewLink(line,row,'light','Ausschalten prüfen');
          if(press)groupStates.push(press);
        }
        originalLink(line,row,'light','Gruppe in HA öffnen');
      }
      append(fold,'small','','HA führt nur die dort bewusst gewählte Aktion aus. Prüfe vor dem Ausschalten Zielumfang und mögliche Wiederaktivierung durch Regeln.');
      if(!full.length||choices.length>full.length||!ref||typeof goHouseMember!=='function')
        make(fold,'Zone öffnen · Licht prüfen',detailFor);
    }
    const end=item.groups.more.find(e=>e.row===z.endScript&&e.row.domain==='script'&&
      e.row.snapshot_id===z.scope.snapshot_id);
    if(ref&&typeof goHouseMember==='function'&&end){
      const press=previewLink(actionBar,end.row,'end','Zone beenden prüfen');
      if(press)groupStates.push(press);
      const b=originalLink(actionBar,end.row,'end','Zone beenden · in HA öffnen');
      b.title=end.row.entity_id+' · Bestehendes HA-Skript; kann mehrere Geräte beeinflussen.';
      append(actionBar,'small','','HA-Skript kann mehrere Geräte beeinflussen.');
    }else if(end)make(actionBar,'Zonenabschluss ansehen',detailFor);
    else append(actionBar,'small','ps-z-house-missing','Zonenabschluss nicht eindeutig zugeordnet');
    allCards.set(z,{tile,badge,lampCount,presenceLabel,luxLabel,roomLabel,groupStates});
  }
  // The workspace owns exactly one set of zone controls. Keep the same
  // nodes (including unsent input and focus targets) when the 3D view opens.
  const place=host.parentElement,next=host.nextSibling;
  let docked,brainPath,closeRun;
  // Borrow the live rule article and keep its exact place in the module.
  // In particular, a helper draft belongs to this node, not a second editor.
  function closeRulePath(){
    if(!brainPath)return;
    closeRun?.();
    const {line,marker,back,rule}=brainPath;
    brainPath=null;
    back.remove();
    delete line.dataset.brainRulePath;
    marker.replaceWith(line);
    const extra=badges.get(rule)?.extra;
    if(extra){
      if(line.querySelector('[data-dirty-helper="true"]'))extra.hidden=false;
      else{
        badges.delete(rule);
        extra.remove();
        for(const [key,entry] of helperOrigins)if(line.contains(entry.button))helperOrigins.delete(key);
      }
    }
  }
  function dock(open){
    if(!open)closeRulePath();
    if(open){
      if(!current()||!selected||!brain?.isConnected||brain.dataset.brainHeld!==undefined)return;
      const slot=brain.querySelector('.ps-brain-3d__legend');
      if(!slot||brain.contains(host))return;
      // Keep the point inspector immediately usable. The same zone
      // controls, including unsaved fields, are available on demand.
      docked=doc.createElement('details');
      docked.className='ps-brain-zone-tools';
      append(docked,'summary','','Zonensteuerung · '+zone.title);
      slot.before(docked);
      docked.append(host);
      section('brain');
    }else if(place&&host.parentElement!==place){
      place.insertBefore(host,next?.parentElement===place?next:null);
      docked?.remove();docked=null;
      host.hidden=preferences.section==='brain';
    }
  }
  const links=new Map();
  let openChosen,navContext;
  function section(id){
    if(id!==preferences.section)closeRun?.();
    if(preferences.section==='house'&&id!=='house')actions?.releaseHouse?.();
    const atHome=id==='house';
    if(atHome)quick?.(false);
    if(id!=='brain')dock(false);
    preferences.section=id;
    if(openChosen)openChosen.hidden=atHome;
    if(navContext)navContext.textContent=navContext.title=atHome?'Alle Zonen':zone.title;
    scopeChanged?.(atHome);
    // The full camera belongs to Brain only. Keep the existing zone controls
    // mounted (including drafts); the segment is shown only in zone detail.
    host.hidden=id==='brain'&&!!brain&&!brain.contains?.(host);
    home.hidden=grid.hidden=!atHome;
    top.hidden=detail.hidden=back.hidden=atHome;
    if(brain){
      brain.hidden=id!=='brain';
      const surface=id==='detail'?'segment':id==='brain'?'full':'none';
      if(brain.dataset.surface!==surface){
        brain.dataset.surface=surface;
        if(brain.dispatchEvent)brain.dispatchEvent(new doc.defaultView.Event('ps-brain-surface'));
      }
    }
    back.setAttribute('aria-expanded',String(atHome));
    if(atHome)live.hidden=true;
    else if(recent.size||runs.size)paint();
    for(const [key,link] of links){
      if(key===id||(key==='house'&&id==='detail'))link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
  }
  function openDetail(){
    if(!current())return;
    section('detail');
    visit(title);
  }
  function overview(){
    section('house');
    visit(allCards.get(zone).tile);
  }
  const detail=append(host,'section','ps-zone-detail');
  detail.addEventListener?.('ps-reveal-detail',()=>{
    if(current())section('detail');
  });
  brain?.addEventListener?.('ps-reveal-brain',()=>{
    if(current()&&brain.hidden)section('brain');
  });
  const caption=append(detail,'div','ps-zone-heading');
  const title=append(caption,'h2','',zone.title);title.id='ps-zone-title';
  detail.setAttribute('aria-labelledby',title.id);
  // Jump to the existing control, never to a second switch. Re-evaluate
  // eligibility on activation, as a live report may have retired the target.
  let lightJump;
  if(actions?.openQuick&&view.groups.light.length){
    lightJump=make(caption,'Licht & Schalter ↓',()=>{
      for(const domain of switchOrder){
        const entry=view.groups.light.find(e=>e.row.domain===domain&&quickIntent(e));
        if(!entry)continue;
        quick?.(false);
        if(panel.dataset.active!=='light'){
          section('detail');
          draw('light');
        }
        const member=entry.row.member_id;
        groupReadings.get(member)?.open();
        const card=Array.from(panel.querySelectorAll('[data-direct-member]')).find(el=>el.dataset.directMember===member);
        // Keep the star and the focus outline inside the viewport too.
        if(card&&visit(card.querySelector('.ps-z-name')))card.scrollIntoView?.({block:'start'});
        return;
      }
    });
    lightJump.dataset.lightJump='';
    lightJump.setAttribute('aria-label','Zu Licht & Schalter');
    lightJump.setAttribute('aria-controls','ps-module-body');
    lightJump.hidden=!view.groups.light.some(quickIntent);
  }
  make(caption,selected?'Im Brain öffnen':'Brain einrichten',enterBrain,'ps-z-brain');
  // House-wide, as of the snapshot. Use the existing rows and the same
  // detail tools, including the exact zone link for each shared device.
  const warningTitle=attention?.querySelector('summary');
  if(warningTitle){
    const close=make(attention,'Schließen',()=>attention.hidePopover?.(),'ps-attention-close');
    warningTitle.after(close);
    const show=b=>{
      if(!attention.isConnected)return;
      attention.open=true;
      presentHere(attention,b,warningTitle);
    };
    for(const box of [home,caption]){
      const b=make(box,'Haus · '+warningTitle.textContent,show,'ps-z-attention');
      b.title='Hausmeldungen beim letzten Abruf ansehen';
    }
    close.before(append(attention,'small','ps-attention-when','Hausweit · Stand beim Abruf'));
  }
  const readings=append(detail,'div','ps-zone-readings');
  readings.setAttribute('aria-label','Aktuelle Meldungen');readings.setAttribute('role','group');
  let lightField,presenceField,presenceModule,luxField;
  const roomFields=[];
  const updateMetric=(field,text)=>{
    if(!field||field.textContent===text)return;
    field.textContent=text;
    deviceSymbol?.(field,icon[field.dataset.signal]);
  };
  for(const [kind,text] of [['presence',signalText(view.presence)],['light',lightReportText(view.lights)],
    ['lux',view.groups.lux.length===1?view.lux??'Helligkeit offen':null],...roomSummary(zone,house).map(value=>['climate',value])]){
    if(!text)continue;
    const field=append(readings,'span','ps-reading',text);
    field.dataset.signal=kind;
    if(kind==='light')lightField=field;
    if(kind==='lux')luxField=field;
    if(kind==='climate')roomFields.push(field);
    if(kind==='presence'){presenceField=field;field.dataset.presence=view.presence??'unknown';}
    deviceSymbol?.(field,icon[kind]);
  }
  if(selected&&brain){
    const dock=append(detail,'section','ps-zone-segment');
    dock.hidden=true;dock.setAttribute('aria-label','Brain · '+zone.title);
  }
  const command=append(detail,'section','ps-zone-command');
  command.setAttribute('aria-labelledby','ps-zone-command-heading');
  const heading=append(command,'h3','','Zonensteuerung');
  heading.id='ps-zone-command-heading';
  const primary=append(command,'div','ps-z-tabs');
  // Explicit local switch helpers retain their HA identity. A switch is
  // never treated as a master for the zone or for matching names.
  const switches=view.groups.light.filter(e=>e.row.domain==='input_boolean');
  // Borrow the actual module card while open. A member must have only one
  // direct control and one focus/receipt destination in the zone workspace.
  function quickStrip(){
    if(!actions?.openQuick)return;
    const lights=view.groups.light.filter(e=>e.row.domain==='light'&&quickIntent(e));
    const total=lights.find(e=>e.row===zone.totalLight);
    const entries=total?[total]:lights.slice(0,2);
    const player=view.groups.mood.find(e=>e.row.domain==='media_player'&&
      (quickIntent(e)||e.options?.level!=null));
    if(player)entries.push(player);
    if(!entries.length)return;
    const strip=append(command,'section','ps-zone-quick');
    strip.setAttribute('aria-label','Schnellbedienung');
    const toggle=make(strip,'Schnellbedienung',()=>expand(list.hidden),'ps-quick-toggle');
    const summary=append(strip,'div','ps-quick-summary');
    for(const {row,value,options} of entries){
      const label=append(summary,'span','ps-quick-name',name(row));
      const level=options?.level;
      const note=append(label,'span','ps-quick-reading',' · '+format(value)+(level==null?'':' · '+Math.round(level*100)+' %'));
      quickLive.set(row.member_id,()=>{
        const currentLevel=options?.level;
        note.textContent=' · '+format(value)+(currentLevel==null?'':' · '+Math.round(currentLevel*100)+' %');
      });
    }
    const list=append(strip,'div','ps-quick-list'),borrowed=new Map();
    list.id='ps-quick-list';list.hidden=true;
    toggle.setAttribute('aria-controls',list.id);
    toggle.setAttribute('aria-expanded','false');
    function expand(open){
      if(open!==list.hidden)return;
      preferences.quickZone=open?key:null;
      toggle.setAttribute('aria-expanded',String(open));
      toggle.textContent=open?'Schnellbedienung schließen':'Schnellbedienung';
      summary.hidden=open;list.hidden=!open;
      if(!open){
        for(const [card,back] of borrowed)back.replaceWith(card);
        borrowed.clear();list.replaceChildren();return;
      }
      const mounted=new Map([...panel.querySelectorAll('[data-direct-member]')].map(el=>[el.dataset.directMember,el]));
      for(const entry of entries){
        const slot=append(list,'div','ps-quick-item'),card=mounted.get(entry.row.member_id);
        if(!card){control(slot,entry);continue;}
        const back=make(slot,name(entry.row)+' · Hier bedienen',()=>{
          expand(false);visit(card.querySelector('.ps-z-name'));
        },'ps-quick-here');
        card.replaceWith(back);slot.append(card);borrowed.set(card,back);
      }
    }
    strip.onkeydown=e=>{
      if(e.key==='Escape'&&!e.defaultPrevented&&!list.hidden&&current()){
        e.preventDefault();expand(false);toggle.focus();
      }
    };
    return expand;
  }
  const quick=quickStrip();
  if(zone.aggregates?.size){
    const summary=append(detail,'div','ps-z-actions ps-z-aggregate');
    append(summary,'strong','','HA-Sammelwerte');
    const names={lux:'Helligkeit',humidity:'Luftfeuchte',temperature:'Temperatur',presence:'Präsenz'};
    for(const {row,value} of Object.values(view.groups).flat()){
      const a=zone.aggregates.get(row);
      if(!a)continue;
      const b=make(summary,'',origin=>show(row,origin));
      b.title=name(row)+' · '+row.entity_id;
      const update=(live=false)=>{
        const label=names[a.kind]+' · '+format(value)+' · '+(live?'Beim Abruf: ':'')+
          a.reported+'/'+a.total+' Quellen'+(a.reported<a.total?' · Lücke':'');
        b.textContent=label;b.setAttribute('aria-label',label+' · '+b.title);
      };
      update();
      if(zone.liveReports?.has(row.member_id))quickLive.set(row.member_id,()=>update(true));
      b.dataset.aggregate=a.kind;
    }
  }
  const moduleHeading=append(detail,'h3','ps-z-options-title','Weitere Module');
  moduleHeading.id='ps-modules-title';
  const options=append(detail,'div','ps-z-tabs');
  options.setAttribute('role','group');options.setAttribute('aria-labelledby',moduleHeading.id);
  options.dataset.group='modules';
  const buttons=new Map();
  const names=zoneModuleNames(!!ref,switches.length>0);
  const primaryLabels=new Map([['light','Licht & Schalter'],['switches','Schalthelfer'],['more','Geräte'],
    ['rules','Automationen'],['manage','Verwalten']]);
  const counts={more:devices.length,rules:view.rules.length,switches:switches.length};
  const defaultTab=()=>{
    const saved=storage.get(key);
    return buttons.has(saved)?saved:view.groups.light.length?'light':view.rules.length?'rules':'presence';
  };
  for(const id of new Set([...primaryLabels.keys(),...Object.keys(names)])){
    if(!names[id])continue;
    const label=primaryLabels.get(id)??names[id];
    const b=make(primaryLabels.has(id)?primary:options,label,()=>draw(id,true));
    if(Object.hasOwn(counts,id)){
      b.dataset.count=String(counts[id]);
      append(b,'span','ps-z-quantity',String(counts[id]));
    }
    if(id==='rules')b.title='Zugeordnete Automationen und Verbindungen prüfen';
    if(id==='manage')b.title='Zuordnungen, Sammelsensoren und Helfer verwalten';
    b.dataset.module=id;buttons.set(id,b);
    b.setAttribute('aria-controls','ps-module-body');
    deviceSymbol?.(b,icon[id]);
  }
  const plan=modulePlan(zone,view);
  edit?.onModules?.(plan.lights,view.moduleRoutes);
  const openTags=new Set([...(zone.hints??[]),...(zone.helperHints??[])].map(h=>h.entity_id)).size;
  // A partial house-wide read is not evidence of a missing local rule.
  // A jump into the existing review is navigation only. Never request a
  // second snapshot implicitly or discard a mounted management form here.
  let labelReport,reviewButton,tagJump;
  if(openTags||zone.hintsIncomplete||zone.anchorReview){
    const title=openTags?'Zuordnung prüfen · '+openTags:'Labelprüfung im Haus offen';
    const jump=make(primary,title,()=>{
      if(ruleFilter||!['rules','manage'].includes(panel.dataset.active))draw('rules',true);
      if(openTags&&planView?.box.isConnected){
        planView.box.open=true;
        visit(planView.summary);
      }else{
        const target=openTags?firstHint():reviewButton??labelReport;
        if(target?.isConnected)visit(target);
      }
    },'ps-tag-open');
    tagJump=jump;
    jump.title=openTags?'Vorhandene Regeln und Quellen dieser Zone prüfen':
      'Die hausweite Labelprüfung ist unvollständig. Details zu den offenen Zuordnungen anzeigen.';
    jump.setAttribute('aria-controls','ps-module-body');
  }
  // Navigate to the existing card only. Neither a script name nor a sole
  // script in a zone establishes the dedicated zone-end role.
  const captionFor=row=>row.label===row.entity_id?row.entity_id:row.label+' · '+row.entity_id;
  if(typeof showMember==='function'){
    const scripts=view.groups.more.filter(e=>e.row.domain==='script').map(e=>e.row);
    const end=zone.endScript;
    const known=scripts.includes(end);
    if(known){
      const b=make(primary,'Zonenabschluss ansehen',origin=>show(end,origin));
      b.dataset.zoneEndMember=end.member_id;
      b.title=captionFor(end);
      b.setAttribute('aria-label',b.textContent+' · '+b.title);
    }
    const others=scripts.filter(row=>row!==end);
    if(others.length){
      const list=append(command,'details','ps-zone-scripts');
      list.dataset.zoneScripts='';
      append(list,'summary','',(known?'Weitere Skripte · ':'Skripte · ')+others.length);
      const bar=tools(list);
      for(const row of others)
        make(bar,'Ansehen · '+captionFor(row),origin=>show(row,origin)).dataset.zoneScriptMember=row.member_id;
    }
  }
  const panel=append(detail,'div','ps-z-panel');
  panel.id='ps-module-body';panel.setAttribute('role','region');
  panel.setAttribute('aria-labelledby','ps-module-heading');
  const open=(id,field)=>{
    const target=doc.getElementById(id);
    if(!target||target.hidden)return;
    target.open=true;visit((field&&target.querySelector(field))||target.querySelector('summary')||target);
  };
  function tools(box){return append(box,'div','ps-z-actions');}
  function show(row,origin){showMember(row.member_id,origin);}
  const connectionOrigins=new Map();
  function control(box,entry,compact=false){
    const {row,value}=entry;
    const card=append(box,'article','ps-z-item');
    card.dataset.directMember=row.member_id;
    pin?.(card,row.member_id);
    const cardLabel=make(card,name(row),b=>show(row,b),'ps-z-name');
    cardLabel.title=row.entity_id;
    deviceSymbol?.(cardLabel,row.domain);
    if(['light','switch','input_boolean','fan'].includes(row.domain))
      card.dataset.power=binary(value.state)??'unknown';
    const shared=sharedZoneText(row,index);
    if(shared)append(card,'small','ps-z-meta',shared);
    if(zone.parts?.has(row))append(card,'small','ps-z-meta','Teilbereich · '+zone.parts.get(row));
    if(['group','min_max'].includes(zone.platforms?.get(row.member_id)))
      append(card,'small','ps-z-meta','HA-Sammelsensor · eigene Meldung');
    else if(row.domain==='sensor'&&isDerivedOrigin(zone.platforms?.get(row.member_id)))
      append(card,'small','ps-z-meta','Abgeleiteter Wert · für Sammelsensoren einzeln prüfen');
    const detailInfo=append(card,'details','ps-entity-information');
    if(compact)card.dataset.compactControl='';
    const infoTitle=append(detailInfo,'summary','',compact?'Details':'Entitätsdetails');
    append(detailInfo,'small','ps-z-meta',row.entity_id+(row.device_label?' · '+row.device_label:''));
    if(row.aliases?.length)append(detailInfo,'small','ps-z-meta','Auch bekannt als '+row.aliases.join(' · '));
    if(zone.aggregates?.has(row)){
      const coverage=zone.aggregates.get(row);
      append(detailInfo,'small','ps-z-meta',coverage.reported+' von '+coverage.total+' Quellen mit Messung');
    }
    const currentValue=()=>row.domain==='scene'?'HA-Szene':
      row.domain==='timer'?timerReport(view,row,value,format):zone.cardReadings?.get(row)??format(value);
    const readingLabel=append(card,'span','ps-z-value',currentValue());
    const bar=tools(card),intent=quickIntent(entry);
    const extra=compact?tools(detailInfo):bar;
    const direct=(origin,intent,data={})=>actions.openQuick(row,current,origin,intent.action,data,
      {name:name(row),title:intent.title,state:value.state,...(intent.group?{group:intent.group}:{})});
    let toggle=null,slider=null,refreshVolume=null;
    const updateSwitch=()=>{
      const next=quickIntent(entry);
      if(!actions?.openQuick)return;
      if(next&&!toggle){
        toggle=make(bar,next.title,b=>{
          const latest=quickIntent(entry);
          if(playerPressMatches(b,latest)&&latest&&latest.title===b.textContent)direct(b,latest);
        },'ps-z-primary');
        toggle.dataset.directPart='switch';
      }
      if(toggle){
        toggle.hidden=!next;
        if(next){toggle.textContent=next.title;bindPlayerPress(toggle,next);}
      }
    };
    if(intent)updateSwitch();
    const camera=row.domain==='camera'&&cameraFor?.(row);
    make(extra,camera?.title??'Gerätekarte',b=>camera?camera.invoke(b):show(row,b)).dataset.cardOrigin='zone';
    if(openOriginal)make(bar,'Original in HA',b=>openOriginal(row.member_id,b)).dataset.originalLaunch='';
    slider=attachDimmer(card,row,value,actions,current,name(row));
    if(zone.liveReports?.has(row.member_id))cardsLive.set(card,()=>{
      readingLabel.textContent=currentValue();
      if(['light','input_boolean','switch','fan'].includes(row.domain))card.dataset.power=binary(value.state)??'unknown';
      updateSwitch();
      refreshVolume?.();
      if(row.domain==='light'&&!slider?.isConnected)slider=attachDimmer(card,row,value,actions,current,name(row));
    });
    if(edit&&['light','scene','script'].includes(row.domain))
      make(extra,'Regel entwerfen',b=>edit.open(null,b,row.entity_id));
    const volume=attachPlayerControls(card,entry,actions,current,name(row));
    refreshVolume=volume?.refresh;
    const climate=climateIntent(entry);
    if(climate&&actions?.openEntity)make(bar,climate.title,b=>{
      if(current()&&b.isConnected&&climateIntent(entry)?.action===climate.action)
        actions.openEntity(row,current,b,climate.action,climate.parameters);
    });
    const links=view.rules.filter(r=>r.refs.includes(row));
    if(links.length){
      const origin=make(extra,'Verbindungen · '+links.length,()=>{
        draw('rules',true,{entry,from:preferences.module,quickOpen:preferences.quickZone===key});
      });
      connectionOrigins.set(row,origin);
      if(compact)infoTitle.textContent='Details · '+links.length+(links.length===1?' Verbindung':' Verbindungen');
    }
    if(entry.scene){
      const {members,partial}=entry.scene;
      if(!members.length)append(card,'small','ps-z-meta',partial?'Szenenmitglieder nicht belegt':'Keine lokalen Szenenmitglieder gemeldet');
      else{
        const info=append(card,'details','ps-entity-information');
        append(info,'summary','','Szenenmitglieder · '+members.length+(partial?' · Ausschnitt':''));
        const targets=tools(info);
        for(const target of members)make(targets,'Ansehen · '+captionFor(target),b=>show(target,b));
      }
    }
    if(entry.scenes?.length){
      const info=append(card,'details','ps-entity-information');
      append(info,'summary','','Szenenbezüge · '+entry.scenes.length);
      for(const scene of entry.scenes){
        const group=tools(info);
        make(group,'Über Szene · '+captionFor(scene.row),b=>show(scene.row,b));
        for(const rule of scene.rules){
          const alsoDirect=links.some(link=>link.row===rule);
          make(group,'Regel mit Szenenbezug · '+(alsoDirect?'auch direkt · ':'')+captionFor(rule),b=>show(rule,b));
        }
      }
    }
    if(compact)card.append(detailInfo);
  }
  const link=(box,caption,path)=>{
    const a=append(box,'a','ps-handoff',caption);
    a.setAttribute('href',path);a.setAttribute('target','_blank');
    a.setAttribute('rel','noopener noreferrer');a.setAttribute('referrerpolicy','no-referrer');
    a.setAttribute('aria-label',caption+' (neuer Tab)');
  };
  function labelLink(box,id){
    if(typeof id==='string'&&/^(?:automation|binary_sensor|sensor|input_number|input_boolean|light|timer)\.[a-z0-9_]{1,192}$/.test(id))
      link(box,'Label in HA prüfen · '+id,'/config/entities?more-info-entity-id='+encodeURIComponent(id)+'&more-info-view=settings');
  }
  const hintTargets=new Map();
  const helperLabels={nachlauf:'Nachlauftimer',lux_grenze_entitaet:'Luxgrenze',lux:'Helligkeitssensor',
    erlauben:'Freigabe',sperre:'Sperre',maximalnachlauf:'Maximaler Nachlauf',
    buch:'Automatikbesitz',impulsbuch:'Impulsbuch für den gestuften Nachlauf'};
  // A loaded blueprint input is a role, not a step or an executed action.
  // Do not infer the role from the entity's name or unit.
  function blueprintBindings(rule){
    const p=rule.program;
    if(!p.blueprintRoles?.length||!rule.revision||rule.revision!==p.startRevision||
       !zone.programs.includes(p)||rule.row.snapshot_id!==zone.scope.snapshot_id||p.row!==rule.row||
       p.graph&&(p.graph.rule_revision!==rule.revision||p.graph.rule_id!==rule.id||
       !['zone_id','revision','snapshot_id'].every(k=>p.graph.scope?.[k]===zone.scope[k])))return [];
    return p.blueprintRoles.filter(({role,row})=>Object.hasOwn(helperLabels,role)&&
      row.snapshot_id===zone.scope.snapshot_id&&rule.refs.includes(row)&&p.references.includes(row));
  }
  function runControl(line,bar,item,rule=null,light=null){
    const lightId=light?.entity_id,lightMember=light?.member_id;
    const {member_id,entity_id}=item,revision=rule?rule.revision:item.revision;
    const {zone_id,tag:label_id,snapshot_id}=zone.scope;
    if(!ref||!/^automation\.[a-z0-9_]+$/.test(entity_id)||!/^registry:[a-f0-9]{32}$/.test(member_id)||
       !/^[a-f0-9]{64}$/.test(revision))return;
    const targetBound=()=>{
      if(!light)return true;
      const matches=zone.input.deviceContent.entity_metadata.filter(r=>r.member_id===lightMember||r.entity_id===lightId);
      return matches.length===1&&matches[0]===light&&light.domain==='light'&&light.snapshot_id===snapshot_id&&
        light.entity_id===lightId&&light.member_id===lightMember&&rule?.refs.includes(light)&&
        brainLineRule(zone,view.rules,zone.scope,entity_id,revision)===rule&&
        view.moduleRoutes.some(path=>path.program===rule.program&&path.to==='light'&&path.targets.includes(light));
    };
    const bound=()=>zone.scope.zone_id===zone_id&&zone.scope.tag===label_id&&zone.scope.snapshot_id===snapshot_id&&targetBound()&&
      item.member_id===member_id&&item.entity_id===entity_id&&(rule?
        rule.row===item&&item.snapshot_id===snapshot_id&&rule.program.startRevision===revision&&rule.revision===revision&&
        zone.programs.includes(rule.program):
        item.zone_id===zone_id&&item.label_id===label_id&&item.revision===revision&&zone.hints.includes(item)&&
        !zone.input.deviceContent.entity_metadata.some(r=>r.member_id===member_id||r.entity_id===entity_id)&&
        !zone.hints.some(other=>other!==item&&(other.member_id===member_id||other.entity_id===entity_id)));
    if(!bound())return;
    const body={ref,mode:'rule-run',zone_id,label_id,member_id,entity_id,revision};
    const title=(rule?name(item):entity_id)+(light?' · '+name(light):'');
    const toggle=make(bar??tools(line),'',async()=>{
      if(note&&!note.hidden){closeRun?.();return;}
      if(!bound())return;
      closeRun?.();
      const clear=()=>{
        note.hidden=true;note.textContent='';
        label(false);closeRun=null;
      };
      closeRun=clear;
      if(!note){
        note=append(line,'p','ps-z-meta');
        note.setAttribute('role','status');
        note.setAttribute('aria-atomic','true');
      }
      note.hidden=false;label(true);
      note.textContent='Lauf wird geprüft …';
      let reply;
      try{reply=await serviceRequest('insights',body,AbortSignal.timeout(30000));}
      catch{/* A read error says nothing about the outcome. */}
      if(closeRun!==clear||!current()||!toggle.isConnected||!note.isConnected)return;
      if(!bound())return clear();
      const excerpt=runExcerpt(zone,name,body,reply,lightId);
      note.textContent=excerpt?.text??'Lauf derzeit nicht prüfbar.';
      if(excerpt?.highlight){
        append(note,'strong','',' '+excerpt.highlight);
        append(note,'span','',' '+runEffect);
      }
    });
    let note;
    const label=open=>{
      toggle.textContent=open?'Lauf schließen':'Letzten Lauf prüfen';
      toggle.setAttribute('aria-label',toggle.textContent+' · '+title);
      toggle.setAttribute('aria-expanded',String(open));
    };
    label(false);
  }
  // A decision here applies to a single zone-label target on this mounted
  // view. Keep all references and coverage checks even when a hint is folded.
  const retainedHints=new Set();
  function addHintTarget(role,id,target){
    if(!hintTargets.has(role))hintTargets.set(role,new Map());
    hintTargets.get(role).set(id,target);
  }
  // Resolve at click time. A decision may have changed since the plan was
  // drawn. Once everything is retained the first entry still offers review.
  function firstHint(role){
    let first;
    for(const [key,targets] of hintTargets){
      if(role&&key!==role)continue;
      for(const [id,target] of targets){
        first??=target;
        if(!retainedHints.has(id))return target;
      }
    }
    return first;
  }
  const hintSuffix=(count,kept)=>kept?' · '+(count-kept)+' offen · '+kept+' belassen':' · '+count;
  function updateHintCounts(){
    const left=openTags-retainedHints.size,suffix=hintSuffix(openTags,retainedHints.size);
    if(tagJump)tagJump.textContent=(left?'Zuordnung prüfen':'Zuordnungen')+suffix;
    if(planView?.hintTitle)planView.hintTitle.textContent=(left?'Zuerst die vorgeschlagenen Zuordnungen prüfen':'Zuordnungen')+suffix;
    for(const [link,hint] of planView?.hintLinks??[])link.textContent=hintCaption(hint);
  }
  function hintReview(box,id){
    const review=append(box,'div');
    review.dataset.hintReview=id;
    const status=append(box,'span','ps-z-meta');
    status.setAttribute('role','status');
    const button=make(box,'',()=>{
      if(retainedHints.has(id))retainedHints.delete(id);else retainedHints.add(id);
      updateHintCounts();
      update();
    });
    button.dataset.keepHint=id;
    function update(){
      const retained=retainedHints.has(id);
      review.hidden=retained;
      status.textContent=retained?'Bewusst belassen · Nur in dieser Ansicht. HA bleibt unverändert. ':'';
      button.textContent=retained?'Erneut prüfen':'Bewusst so lassen';
      button.setAttribute('aria-label',button.textContent+' · '+id);
    }
    update();
    return review;
  }
  // A rule hint is not a member. Explain only already admitted endpoints
  // from this snapshot, without proposing changes to their own labels.
  let hintRows;
  function tagEvidence(card,hint,basis){
    const {scope}=zone;
    hintRows??=new Map(zone.input.deviceContent.entity_metadata.map(row=>[row.member_id,row]));
    const endpoints=new Map();
    const anchored=hint.kind==='anchor_light';
    function collect(ref,role){
      const row=hintRows.get(ref.member_id);
      if(row&&row.entity_id===ref.entity_id&&row.snapshot_id===scope.snapshot_id)endpoints.set(row,role);
    }
    if(!anchored)for(const ref of hint.motion)collect(ref,'Melder');
    for(const ref of hint.lights)collect(ref,'Lichtziel');
    const direct=hint.zone_id===scope.zone_id&&hint.label_id===scope.tag&&hint.lights.length&&
      endpoints.size===(anchored?0:hint.motion.length)+hint.lights.length&&
      [...endpoints.keys()].every(row=>brainMemberInfo(zone,row).brainLabels.directZone===true);
    const label='Zonenlabel „'+zone.title+'“ ('+scope.tag+')';
    append(card,'p','',basis+' '+(direct?'Mögliche Ergänzung · '+label+' an der Regel in HA.':
      label+' an der Regel in HA prüfen.'));
    if(!hint.motion.length||!hint.lights.length)return;
    const fold=append(card,'details','ps-entity-information');
    fold.dataset.tagEvidence=hint.entity_id;
    const caption=(refs,role)=>refs.length===1?(labels.get(refs[0].member_id)??role):refs.length+' '+role;
    const source=anchored?'Zonenanker':caption(hint.motion,'Melder');
    append(fold,'summary','','Zuordnung prüfen · '+source+' · '+caption(hint.lights,hint.lights.length===1?'Lichtziel':'Lichtziele'));
    fold.ontoggle=()=>{
      if(!fold.open||!fold.isConnected||!current()||!zone.hints.includes(hint))return;
      fold.ontoggle=null;
      function assignment(row){
        const {directZone,device}=brainMemberInfo(zone,row).brainLabels;
        const onDevice=device?.some(label=>label.id===scope.tag)??null;
        let origin='Labelherkunft offen';
        if(directZone===true){
          origin=onDevice?'Zonenlabel an Entität und Gerät':'Zonenlabel an der Entität';
          if(row.device_id&&onDevice===null)origin+=' · Gerätelabel offen';
        }else if(onDevice)origin='Zonenlabel am Gerät'+(directZone===null?' · Entitätslabel offen':'');
        else if(directZone===false&&onDevice===false)origin='Kein Zonenlabel an Entität oder Gerät';
        return {directZone,onDevice,origin};
      }
      const describe=(row,role,origin)=>append(fold,'small','ps-z-meta',
        [role,captionFor(row),origin,sharedZoneText(row,index)].filter(Boolean).join(' · '));
      if(anchored)append(fold,'small','ps-z-meta','Zonenanker · '+scope.anchor);
      // Use the existing device join, never a common name, area or device type.
      // Compare just this zone's label, not unrelated tags or other zones.
      for(const family of grouped?.get(zone)??zoneDeviceGroups(zone).groups){
        const linked=family.members.filter(r=>endpoints.has(r)&&r.device_id===family.device_id);
        if(!linked.length)continue;
        append(fold,'strong','','Gerät · '+family.label).dataset.tagFamily='';
        const directAt=new Set();
        for(const row of linked){
          const {directZone,onDevice,origin}=assignment(row);
          describe(row,endpoints.get(row),origin);
          if(onDevice===true&&directZone!==null)directAt.add(directZone);
        }
        let open=0,other=0,without=0;
        for(const row of family.members){
          if(endpoints.has(row)||row.device_id!==family.device_id)continue;
          const {directZone,onDevice,origin}=assignment(row);
          if(directZone===null||onDevice===null){open++;continue;}
          if(!directZone&&!onDevice){without++;continue;}
          if(onDevice&&directAt.has(!directZone)){
            other++;
            if(other<=3)describe(row,'Anders zugeordnet',origin);
          }
        }
        if(other>3)append(fold,'small','ps-z-meta','Weitere abweichende Zuordnungen · '+(other-3));
        if(without)append(fold,'small','ps-z-meta','Weitere Entitäten · Kein Zonenlabel an Entität oder Gerät · '+without);
        if(open)append(fold,'small','ps-z-meta','Weitere Entitäten · Herkunft offen · '+open);
        for(const row of linked)endpoints.delete(row);
      }
      for(const [row,role] of endpoints)describe(row,role,assignment(row).origin);
      append(fold,'small','ps-z-meta','Verschiedene Zuordnungen können beabsichtigt sein. Du kannst die Regel unverändert lassen. Auswirkungen auf andere Regeln und Skripte sind nicht geprüft.');
    };
  }
  function tagSuggestions(filter){
    const limits=zone.hintLimits;
    if(zone.hintsIncomplete||zone.anchorReview||limits?.extended){
      const message=[limits?.extended?(zone.hintsIncomplete?'Vertiefte Labelprüfung unvollständig.':'Vertiefte Labelprüfung abgeschlossen.'):
        zone.hintsIncomplete?'Hausweite Labelprüfung unvollständig.':'Direkte Lichtregeln am Zonenanker prüfen.'];
      if(zone.anchorReview)message.push('Die vertiefte Prüfung kann weitere Zonenbezüge zeigen.');
      if(limits){
        if(limits.count)message.push('Abrufgrenze erreicht.');
        if(limits.time)message.push('Zeitgrenze erreicht.');
        const slow=zone.hintDiagnostics?.sourceTimeouts;
        if(slow)message.push(limits.source_reads===1?'Zeitlimit beim Lesen der gespeicherten Definition.':
          slow+' von '+limits.source_reads+' gespeicherten Definitionen · Zeitlimit beim Lesen.');
        if(limits.read&&(!slow||zone.hintDiagnostics.rows.size>slow))message.push('Einige Daten waren nicht auswertbar.');
        message.push('Abrufe für Regelkonfigurationen ('+limits.config_reads+') und gespeicherte Definitionen ('+limits.source_reads+').');
      }
      if(openTags)message.push('Angezeigte Vorschläge bleiben gültig.');
      if(zone.hintsIncomplete)message.push('Weitere Zuordnungen sind möglich.');
      const note=append(panel,'p','ps-z-item',message.join(' '));
      note.dataset.labelReport='';
      labelReport=note;
      if(openTags&&!filter&&panel.dataset.active==='rules')make(panel,'Hinweise im Modulplan · '+openTags,()=>{
        if(!planView?.box.isConnected)return;
        planView.box.open=true;
        visit(planView.summary);
      });
      const report=zone.hintDiagnostics;
      if(report){
        if(report.skipped_budget)append(panel,'p','ps-z-meta',(limits.count?'Nicht geprüft · Abrufgrenze · ':'Nicht geprüft · außerhalb der ersten 256 Regeln · ')+report.skipped_budget);
        if(report.skipped_time)append(panel,'p','ps-z-meta','Nicht geprüft · Zeitgrenze · '+report.skipped_time);
        if(report.rows.size){
          const list=append(panel,'details','ps-entity-information');
          append(list,'summary','','Nicht auswertbar · '+report.rows.size+' · Hausweite Regeln');
          for(const [id,reason] of report.rows)append(list,'p','ps-z-meta',id+' · '+reason);
          if(report.sourceNote)append(list,'p','ps-z-meta',report.sourceNote);
        }
      }
      const timedOut=limits?.time||report?.sourceTimedOut;
      if(limits&&(timedOut||zone.anchorReview)&&!limits.count&&!limits.extended&&limits.config_reads+limits.source_reads<256&&typeof reviewLabels==='function'){
        const bar=tools(panel);
        reviewButton=make(bar,'Labelprüfung vertiefen',b=>{
          if(b.disabled)return;
          b.disabled=true;
          reviewLabels();
        });
        append(bar,'small','ps-z-meta','Liest die Zonen neu ein und prüft Regeln bis zu 25 Sekunden. Höchstens 5 Sekunden pro gespeicherter Definition. Ändert keine Labels.');
      }
    }
    // A label can be used as an HA action target. Keep this evidence
    // separate from the tag proposals. No recipients are inferred here.
    if(!filter&&zone.brainLabelTargetsLimited)
      append(panel,'p','ps-z-meta','Labelziele im Haus · Ausschnitt auf 256 Einträge begrenzt. Weitere Bezüge sind möglich.');
    if(!filter&&zone.brainLabelTargets?.length){
      const local=new Map(view.rules.map(rule=>[rule.id,rule]));
      const references=new Map();
      for(const item of zone.brainLabelTargets){
        const rule=local.get(item.automation);
        if(!rule||item.label_id!==zone.scope.tag||rule.program.startRevision!==item.revision||
           rule.revision!==item.revision||rule.row.snapshot_id!==zone.scope.snapshot_id)continue;
        if(!references.has(rule))references.set(rule,new Set());
        references.get(rule).add(item.service);
      }
      if(references.size){
        const section=append(panel,'details','ps-entity-information');
        section.dataset.zoneLabelTargets=zone.scope.tag;
        append(section,'summary','','Zonenlabel als Aktionsziel · '+references.size+
          (references.size===1?' Regel':' Regeln')+' · Ausschnitt');
        section.ontoggle=()=>{
          if(!section.open||!section.isConnected||!current())return;
          section.ontoggle=null;
          append(section,'p','ps-z-meta','Ein zusätzliches Label kann ändern, welche Entitäten HA anspricht. Diese Regeln nennen „'+zone.title+'“ ausdrücklich als Ziel. Tatsächliche Empfänger, Vorlagen und Skriptinhalte sind offen.');
          for(const [rule,services] of references){
            const entry=append(section,'div');
            const title=name(rule.row);
            const open=make(entry,title,b=>goRule(rule.id,b),'ps-z-name');
            open.setAttribute('aria-label',title===rule.id||title.endsWith('('+rule.id+')')?title:title+' · '+rule.id);
            append(entry,'small','ps-z-meta',rule.id+' · '+[...services].join(', '));
          }
        };
      }
    }
    const visible=new Set();
    for(const hint of zone.hints??[]){
      const refs=[...hint.motion,...hint.lights];
      if(filter&&!refs.some(ref=>ref.member_id===filter.member_id))continue;
      visible.add(hint.entity_id);
      const card=append(panel,'article','ps-z-item ps-tag-hint');
      addHintTarget('rule',hint.entity_id,card);
      append(card,'strong','','Bestehende Regel · Zonenlabel');
      append(card,'span','',hint.entity_id+' · '+(hint.state==='on'?'Aktiviert':'Deaktiviert'));
      const review=hintReview(card,hint.entity_id);
      labelLink(review,hint.entity_id);
      const basis=hint.kind==='anchor_light'?
        'Direkter Bezug zum Zonenanker · '+(hint.when==='entered'?'Präsenzbeginn → Licht ein':'Präsenzende → Licht aus')+'.':
        'Die Regel nennt diese Zone, einen Melder und Licht.';
      tagEvidence(review,hint,basis);
      append(review,'small','ps-z-meta','Nur Vorschlag. Es wurde keine Regel angelegt und kein Label geändert.');
      runControl(card,null,hint);
    }
    const bySource=new Map();
    for(const hint of zone.helperHints??[]){
      if(filter&&!visible.has(hint.automation)&&!view.rules.some(r=>r.id===hint.automation&&r.refs.includes(filter)))continue;
      if(!Object.hasOwn(helperLabels,hint.role))continue;
      if(!bySource.has(hint.entity_id))bySource.set(hint.entity_id,new Map());
      const roles=bySource.get(hint.entity_id);
      if(!roles.has(hint.role))roles.set(hint.role,new Set());
      roles.get(hint.role).add(hint.automation);
    }
    if(bySource.size){
      const card=append(panel,'article','ps-z-item ps-helper-hint');
      append(card,'strong','','Vorhandene Quellen · Zonenlabel');
      const list=append(card,'ul');
      for(const [id,roles] of bySource){
        const li=append(list,'li');
        if(roles.size>1)append(li,'strong','','Unterschiedliche Rollen · Zuordnung je Regel prüfen');
        for(const [role,rules] of roles){
          const caption=append(li,'div','',helperLabels[role]+' · '+id);
          addHintTarget(role,id,caption);
          append(li,'small','ps-z-meta','Genannt in '+[...rules].join(', '));
        }
        const review=hintReview(li,id);
        if(id.startsWith('input_text.'))
          append(li,'small','ps-z-meta','Interner Helfer der Regel · Nur die Zuordnung prüfen. Der Inhalt bleibt privat.');
        else labelLink(review,id);
      }
      append(card,'small','ps-z-meta','Prüfe in HA bei der jeweiligen Entität das Label „'+zone.title+'“. Anschließend Zonen aktualisieren. Die Quellen bestehen bereits. Auswirkungen auf andere Regeln und Skripte sind nicht geprüft.');
    }
  }
  // The existing snapshot already qualifies these label suggestions. A
  // referenced timer can occur in two rules but needs only one zone label.
  const ruleHint=['rule','Präsenz und Licht',new Set((zone.hints??[]).map(h=>h.entity_id))];
  const roleHint=role=>[role,helperLabels[role],new Set((zone.helperHints??[]).filter(h=>h.role===role).map(h=>h.entity_id))];
  const luxHint=roleHint('lux'),suggestedLux=luxHint[2].size;
  function hintCaption([role,title,ids],withUnit=false){
    const kept=[...ids].filter(id=>retainedHints.has(id)).length;
    const unit=!kept&&withUnit&&role==='rule'?(ids.size===1?' Regel':' Regeln'):'';
    return title+hintSuffix(ids.size,kept)+unit;
  }
  const gates=['erlauben','sperre'].map(roleHint);
  const moduleHints={
    light:[ruleHint,roleHint('buch'),...gates],
    switches:gates,
    presence:[ruleHint,roleHint('nachlauf'),roleHint('maximalnachlauf'),roleHint('impulsbuch'),...gates],
    lux:[luxHint,roleHint('lux_grenze_entitaet')]
  };
  const hintOrigins=new Map();
  function showModuleHints(id){
    const candidates=moduleHints[id]?.filter(([,,ids])=>ids.size);
    if(!candidates?.length)return;
    const notice=append(panel,'div','ps-module-hints');
    const hasOpen=([,,ids])=>[...ids].some(key=>!retainedHints.has(key));
    const heading=open=>open?'Zonenlabel prüfen':'Zuordnungen';
    append(notice,'strong','',heading(candidates.some(hasOpen)));
    for(const hint of candidates){
      const [role]=hint,caption=hintCaption(hint,true);
      const origin=make(notice,caption,()=>{
        draw('rules',true);
        const target=firstHint(role);
        if(!target?.isConnected)return;
        make(target,'Zurück zu '+names[id],()=>{
          draw(id,true);
          const button=hintOrigins.get(role);
          if(button?.isConnected)visit(button);
        },'ps-hint-back');
        visit(target);
      });
      origin.setAttribute('aria-label',heading(hasOpen(hint))+' · '+caption);
      hintOrigins.set(role,origin);
    }
  }
  let planView,planOrigin;
  function planShortcut(id){
    planOrigin=make(panel,'Modulplan ansehen',()=>{
      draw('rules',true);
      if(!planView?.box.isConnected)return;
      planView.box.open=true;
      make(planView.returnSlot,'Zurück zu '+names[id],()=>{
        draw(id,true);
        if(planOrigin?.isConnected)visit(planOrigin);
      },'ps-hint-back');
      visit(planView.summary);
    });
  }
  // Only the projected route knows which gates precede this action.
  // Current reports describe the inputs, never a historical branch decision.
  function lightWhy(box,paths,review,entry,compareGroup){
    const {row:target,value}=entry;
    const updates=[];
    const report=(parent,read)=>{
      const line=append(parent,'div','ps-z-meta');
      updates.push(()=>{
        const text=read();
        if(line.textContent!==text)line.textContent=text;
      });
      return line;
    };
    const missing=v=>v?.state==='unavailable'?'Nicht verfügbar':'Unbekannt';
    const state=v=>v?.state==='on'?'Ein':v?.state==='off'?'Aus':missing(v);
    const lux=v=>v?.unit==='lx'&&Number.isFinite(v.numeric)&&v.numeric>=0?v.numeric+' lx':missing(v);
    const validLevel=n=>Number.isSafeInteger(n)&&n>=1&&n<=100;
    report(box,()=>'Zielmeldung · '+state(value)+(value?.state==='on'&&value.brightnessPct!=null?
      ' · Dimmwert '+value.brightnessPct+' %':''));
    if(zone.platforms?.get(target.member_id)==='group'){
      const set=zone.lightSets?.get(target);
      if(!set)append(box,'small','ps-z-meta','Lichtgruppe · Zielmenge offen. Nicht alle Bezüge sind für diese Zone bestätigt.');
      else{
        const count=set.total+(set.total===1?' Lichtziel':' Lichtziele')+' beim Einlesen';
        append(box,'div','ps-z-meta','Lichtgruppe · '+count);
        if(set.entries.length>1){
          const peers=append(box,'details','ps-entity-information');
          append(peers,'summary','','Gleiche Zielmenge · '+(set.entries.length-1)+' weitere');
          for(const row of set.entries)if(row!==target){
            const jump=make(peers,'Prüfen · '+captionFor(row),()=>compareGroup(row));
            jump.dataset.compareGroup=row.entity_id;
          }
          append(peers,'small','ps-z-meta','Die Regeln können abweichen. Einschalten und Sammel-Aus getrennt prüfen.');
        }
      }
    }
    if(review.opposing){
      const [a,b]=review.opposing;
      append(box,'div','ps-z-meta','Möglicher Gegenbefehl · '+captionFor(a.row)+' / '+captionFor(b.row)+
        ' · Gleicher Präsenzwechsel, überlappende Zeiten und gegensätzliche Lichtbefehle. Priorität in HA prüfen.');
    }else if(review.checkOff){
      append(box,'div','ps-z-meta','Kein direkter Ausschaltweg in diesen Lichtregeln belegt. Skripte und Zonenabschluss prüfen.');
    }
    for(const {rule} of review.related){
      const routes=paths.transitions.get(rule.program)?.filter(path=>path.to==='light'&&path.targets.includes(target));
      if(!routes?.length)continue;
      const stamp=badges.get(rule)?.stamp;
      const inputs=blueprintBindings(rule);
      const sample=row=>rule.samples.get(row);
      const section=review.related.length>1?append(box,'details','ps-entity-information'):box;
      append(section,section===box?'strong':'summary','',captionFor(rule.row)+(rule.partial?' · Ausschnitt':''));
      // Only the selected light's paths establish sources. Blueprint inputs
      // describe the rule as a whole, never which path ran or for how long.
      const presenceSources=new Set(routes.filter(route=>route.from==='presence').flatMap(route=>route.sources));
      const anchor=zone.input.scopeAliasInput.presenceAnchor;
      for(const row of presenceSources){
        if(row===anchor?.alias&&row.entity_id===zone.scope.anchor){
          report(section,()=>{
            const record=anchor.record;
            const reading=record?.snapshot_id===zone.scope.snapshot_id&&record.entity?.entity_id===row.entity_id?
              record.entity:null;
            return 'Präsenzquelle · Zonenanker · '+zone.title+' · '+state(reading);
          }).title=row.entity_id;
        }else if(row.domain==='binary_sensor'&&rule.refs.includes(row)){
          const role=zone.aggregates?.get(row)?.kind==='presence'?'Sammelpräsenz':'Präsenzquelle';
          report(section,()=>role+' · '+captionFor(row)+' · '+state(sample(row)));
        }
      }
      const bound=role=>{
        const links=inputs.filter(input=>input.role===role);
        const row=links.length===1?links[0].row:null;
        return row&&sample(row)&&sample(row)===view.helpers.get(row)?row:null;
      };
      const timer=bound('nachlauf'),maximum=bound('maximalnachlauf'),threshold=bound('lux_grenze_entitaet');
      let thresholdShown=false;
      if(timer||maximum){
        if(!presenceSources.size)append(section,'div','ps-z-meta','Präsenzquelle im Lichtpfad offen');
        report(section,()=>'Nachlauftimer · '+(timer?
          captionFor(timer)+' · '+timerReport(view,timer,sample(timer),format):'Zuordnung offen'));
        report(section,()=>{
          if(!maximum)return 'Obergrenze · Zuordnung offen';
          const value=sample(maximum);
          const limit=known(value.state)&&value.unit==='min'&&Number.isFinite(value.numeric)&&value.numeric>=0?
            value.numeric+' min':missing(value);
          return 'Obergrenze · '+captionFor(maximum)+' · '+limit+' · Tatsächliche Dauer offen';
        });
      }
      for(const route of routes){
        const sources=route.sources.map(r=>r.entity_id===zone.scope.anchor?'Zonenpräsenz':name(r));
        const action=rule.program.moduleSteps[rule.program.graph.nodes.findIndex(n=>n.node_id===route.node)];
        const title='Auslöser · '+sources.join(', ')+' → '+stepCaption(action.operation);
        const part=routes.length>1?append(section,'details','ps-entity-information'):section;
        append(part,part===section?'div':'summary','ps-z-meta',title);
        if(action.operation==='light.turn_off'&&!route.partial&&route.targets.length>1&&
           route.targets.length===action.ids.length&&route.targets.every(r=>r.domain==='light'&&action.ids.includes(r.member_id))){
          const shared=append(part,'details','ps-entity-information');
          append(shared,'summary','','Gemeinsames Aus · '+route.targets.length+' Leuchten');
          for(const row of route.targets){
            const collision=route.targets.some(r=>r!==row&&name(r)===name(row));
            append(shared,'div','ps-z-meta',collision?captionFor(row):name(row));
          }
        }
        // Keep the configured turn-on level on its exact action. Only the lamp
        // reports its actual level, even when another helper has the same unit.
        if(action.operation==='light.turn_on'&&action.primary===target.member_id){
          const fields=route.parameters.filter(f=>f.node===route.node&&f.entity===target.entity_id&&
            f.role==='brightness'&&f.unit==='%');
          const field=fields.length===1?fields[0]:null;
          const refs=field&&stepLinks(zone,rule,route.node);
          if(refs?.includes(target)){
            const helper=refs.find(r=>r.entity_id===field.helper&&r.domain==='input_number');
            if(helper&&refs.length===2)report(part,()=>{
              const v=sample(helper);
              return 'Dimmvorgabe · '+captionFor(helper)+' · '+
                (v?.unit==='%'&&validLevel(v.numeric)?v.numeric+' %':missing(v));
            });
            else if(!field.helper&&refs.length===1&&validLevel(field.value))
              append(part,'div','ps-z-meta','Dimmvorgabe · '+field.value+' % fest');
          }
        }
        for(const row of route.gateRows){
          if(route.gates.includes('lux')&&row.domain==='sensor'&&row.device_class==='illuminance'){
            report(part,()=>'Messung · '+name(row)+' · '+lux(sample(row)));
            for(const field of route.parameters){
              if(field.role!=='threshold'||field.entity!==row.entity_id||field.unit!=='lx')continue;
              const refs=stepLinks(zone,rule,field.node);
              if(!refs.includes(row))continue;
              const helper=refs.find(r=>r.entity_id===field.helper&&r.domain==='input_number');
              if(helper){
                if(helper===threshold)thresholdShown=true;
                report(part,()=>'Luxgrenze · '+name(helper)+' · '+lux(sample(helper)));
              }
              else if(!field.helper&&Number.isFinite(field.value))
                append(part,'div','ps-z-meta','Luxgrenze · '+field.value+' lx fest');
            }
          }
          const role=inputs.find(i=>i.row===row)?.role;
          if(route.gates.includes('helper')&&(role==='erlauben'||role==='sperre'))
            report(part,()=>helperLabels[role]+' · '+name(row)+' · '+state(sample(row)));
        }
      }
      // This validated input belongs to the blueprint, not necessarily
      // to this lamp's branch. Show it once outside the action steps.
      if(threshold&&!thresholdShown)
        report(section,()=>'Blueprint-Eingang · Luxgrenze · '+captionFor(threshold)+' · '+lux(sample(threshold))+' · Zweig offen');
      const tags=ruleTagHints(rule);
      if(tags.length){
        const fold=append(section,'details','ps-entity-information');
        append(fold,'summary','','Zonenlabel der Regel prüfen · '+tags.length);
        renderRuleTags(fold,tags);
      }
      report(section,()=>stamp&&!stamp.hidden&&stamp.textContent?stamp.textContent:'Kein aktueller Laufbeleg');
      runControl(section,null,rule.row,rule,target);
    }
    append(box,'small','ps-z-meta','Konfiguration und aktuelle Meldungen. Die Ursache des Lichtzustands bleibt offen.');
    updateWhy=()=>{for(const update of updates)update();};
    updateWhy();
  }
  function compareLights(fold,selectGroup,clearGroup){
    const singles=plan.lights.map(item=>item.row).filter(row=>zone.platforms.get(row.member_id)!=='group');
    const local=new Set(singles);
    const sets=[...new Set(zone.lightSets?.values())].filter(set=>set.members?.length>=2&&
      set.members.every(row=>local.has(row))&&set.entries.every(row=>plan.lights.some(e=>e.row===row)));
    if(!sets.length)return;
    const box=append(fold,'details','ps-helper-set');
    const heading=append(box,'summary','','Einzellichter abgleichen');
    append(box,'p','ps-z-meta','Welche vorhandene Gruppe passt zum Einschalten? Der Vergleich gilt beim Einlesen. Die Abschaltwahl bleibt unverändert.');
    const choices=append(box,'div','ps-light-choices');
    const inputs=new Map();
    for(const row of singles){
      const label=append(choices,'label');
      const input=append(label,'input');
      input.type='checkbox';input.checked=false;
      input.dataset.lightChoice=row.entity_id;
      input.onchange=refresh;
      inputs.set(row,input);
      const title=append(label,'span','',name(row));
      if(name(row)!==row.entity_id)append(title,'small','ps-z-meta',row.entity_id);
    }
    const clear=make(tools(box),'Auswahl leeren',()=>{
      for(const input of inputs.values())input.checked=false;
      refresh();visit(heading);
    });
    const matches=append(box,'div','ps-light-matches');
    matches.setAttribute('aria-live','polite');
    const selected=()=>new Set(singles.filter(row=>inputs.get(row).checked));
    const same=(set,chosen)=>chosen.size===set.total&&set.members.every(row=>chosen.has(row));
    function refresh(){
      if(!current()||!box.isConnected)return;
      clearGroup();
      const chosen=selected();
      clear.hidden=!chosen.size;
      heading.textContent='Einzellichter abgleichen'+(chosen.size?' · '+chosen.size+' gewählt':'');
      matches.replaceChildren();
      const targets=sets.filter(set=>same(set,chosen)).flatMap(set=>set.entries);
      if(!targets.length){
        append(matches,'small','ps-z-meta',chosen.size<2?'Wähle mindestens zwei Lichter.':
          'Kein exakter Treffer in den vollständig geprüften Gruppen dieser Zone.');
        return;
      }
      append(matches,'strong','','Passende Lichtgruppen · '+targets.length);
      append(matches,'small','ps-z-meta','Prüfen öffnet die jeweilige Zuordnung. Regeln und Freigaben können abweichen.');
      for(const row of targets){
        const open=make(tools(matches),'Prüfen · '+captionFor(row),origin=>{
          const set=zone.lightSets.get(row);
          if(sets.includes(set)&&same(set,selected()))selectGroup(row,origin,box);
        });
        open.dataset.lightMatch=row.entity_id;
      }
    }
    clear.hidden=true;
    append(matches,'small','ps-z-meta','Wähle mindestens zwei Lichter.');
  }
  function lightReview(box,paths){
    if(!plan.lights.length)return;
    const single=plan.lights.length===1?plan.lights[0]:null;
    const fold=append(box,'details','ps-helper-set');
    fold.dataset.lightReview='';
    append(fold,'summary','',single?'Warum? · '+name(single.row):'Lichtziele prüfen · '+plan.lights.length);
    let pick;
    if(!single){
      const label=append(fold,'label','ps-light-pick','Licht für Präsenzregel');
      pick=append(label,'select');
      pick.dataset.lightTarget='';
      append(pick,'option','','Licht auswählen').value='';
      for(const {row} of plan.lights)append(pick,'option','',name(row)).value=row.entity_id;
      pick.value='';
    }
    // Comparing a selection never writes it into a rule or into shutdown.
    let fromMatch=null;
    if(pick&&zone.lightSets?.size)compareLights(fold,(row,origin,choices)=>{
      pick.value=row.entity_id;
      display(true);
      fromMatch=row;
      const back=make(tools(result),'Zurück zur Lichtauswahl',()=>{
        if(fromMatch!==row||!origin.isConnected)return;
        choices.open=true;
        visit(origin);
      });
      back.dataset.backToChoices=row.entity_id;
    },()=>{
      if(fromMatch&&selected()?.row===fromMatch){pick.value='';display();}
      fromMatch=null;
    });
    const result=append(fold,'div','ps-light-review-result');
    result.setAttribute('aria-live','polite');
    const selected=()=>single??plan.lights.find(e=>e.row.entity_id===pick.value);
    const hintReturns=new Map();
    const display=(fromGroup=false)=>{
      if(!current()||!fold.isConnected)return;
      fromMatch=null;
      updateWhy=null;
      for(const item of paths.entries.values())if(item.lightBack){
        item.lightBack.hidden=true;item.lightOrigin=null;
      }
      for(const link of hintReturns.values()){
        link.back.hidden=true;
        link.origin=null;
      }
      result.replaceChildren();
      const active=selected();
      if(!active)return;
      const target=active.row;
      const review=lightTargetReview(zone,view,target,zones);
      if(!review)return;
      const why=append(result,single?'div':'details','ps-helper-set');
      why.dataset.lightWhy=target.entity_id;
      const heading=single?null:append(why,'summary','','Warum? · '+name(target));
      lightWhy(why,paths,review,active,row=>{
        if(!pick||!current()||selected()!==active||!plan.lights.some(e=>e.row===row))return;
        pick.value=row.entity_id;
        display(true);
      });
      if(fromGroup===true&&heading){
        why.open=true;
        visit(heading);
      }
      // An unlabelled automation has a qualified suggestion, not a zone
      // program. Its sources describe that definition, never a live branch.
      for(const hint of review.tags){
        const id=hint.entity_id,card=hintTargets.get('rule')?.get(id);
        if(!card||!zone.hints.includes(hint)||hint.zone_id!==zone.scope.zone_id||hint.label_id!==zone.scope.tag||
           zone.hints.some(h=>h!==hint&&(h.entity_id===id||h.member_id===hint.member_id)))continue;
        const tags=sourceHints(id);
        const group=append(why,'details','ps-entity-information');
        append(group,'summary','','Zonenlabel prüfen · '+id+(tags.length?' · '+tags.length+(tags.length===1?' Quelle':' Quellen'):''));
        append(group,'small','ps-z-meta',(hint.state==='on'?'Aktiviert':'Deaktiviert')+
          ' · Bezug zum Licht angegeben. Die Zonenzuordnung ist offen.');
        if(tags.length)renderRuleTags(group,tags);
        const jump=make(group,'Zur Zuordnung',origin=>{
          if(selected()!==active||!card.isConnected||!zone.hints.includes(hint)||!visit(card))return;
          let link=hintReturns.get(card);
          if(!link){
            link={};
            link.back=make(card,'Zurück zum Lichtziel',back=>{
              if(back.hidden||!link.origin?.isConnected)return;
              box.open=fold.open=true;
              if(visit(link.origin))back.hidden=true;
            },'ps-hint-back');
            link.back.dataset.lightHintReturn=id;
            hintReturns.set(card,link);
          }
          link.origin=origin;link.back.hidden=false;
        });
        jump.dataset.lightHint=id;
        jump.setAttribute('aria-label','Zur Zuordnung · '+id);
      }
      const info=text=>append(result,'p','ps-z-meta',text);
      if(review.shared)info('Mehrere Zonen · Hier zählen nur die Regelpfade dieser Zone.');
      if(review.competing)info('Mehrere Regeln für dieselbe Funktion. Aktivierung und Zeitfenster einzeln prüfen.');
      if(review.tags.length&&!single)info('Zonenlabel offen · Details unter „Warum?“');
      if(review.scenes.length)info('Szenenbezug · '+review.scenes.map(s=>name(s.row)).join(', '));
      for(const {rule,purpose,via,aggregate} of review.related){
        const item=paths.entries.get(rule.program);
        const reason=purpose??(rule.partial?'Ausschnitt':via.length?'Über Szene':'Lichtbezug · Funktion offen');
        const state=rule.state==='on'?'Aktiviert':rule.state==='off'?'Deaktiviert':'Status offen';
        const ambiguous=aggregate&&[...zone.aggregates].some(([row,g])=>g.kind==='presence'&&
          row!==aggregate&&name(row)===name(aggregate));
        const origin=aggregate?' · Sammelpräsenz · '+(ambiguous?captionFor(aggregate):name(aggregate)):'';
        info(reason+origin+' · '+state);
        if(!item){info(captionFor(rule.row));continue;}
        const link=make(tools(result),name(rule.row)+' · Zum Eintrag',origin=>{
          if(selected()!==active||!item.entry.isConnected)return;
          paths.reveal?.(item.entry);
          item.entry.open=true;
          if(!item.lightBack){
            item.lightBack=make(item.entry,'Zurück zum Lichtziel',()=>{
              if(item.lightOrigin?.isConnected){
                fold.open=true;box.open=true;
                visit(item.lightOrigin);item.lightBack.hidden=true;
              }
            },'ps-hint-back');
          }
          item.lightOrigin=origin;item.lightBack.hidden=false;
          visit(item.heading);
        });
        link.dataset.lightRule=rule.id;
      }
      if(review.incomplete)info('Prüfung unvollständig. Weitere Regelpfade sind möglich.');
      if(review.related.length||review.tags.length||review.scenes.length)return;
      info('Kein eindeutiger direkter Pfad in den vorliegenden Zonenregeln. Weitere HA-Regeln sind möglich.');
      if(single||!edit||!review.compare)return;
      const preset=presenceLightDraft(zone,view,target);
      if(!preset)return;
      const compare=make(tools(result),'Präsenzlicht für dieses Ziel vergleichen',origin=>{
        if(selected()!==active)return;
        const fresh=presenceLightDraft(zone,view,target);
        if(!fresh||fresh.lux!==preset.lux||!lightTargetReview(zone,view,target,zones)?.compare){
          pick.onchange();visit(pick);return;
        }
        edit.open(null,origin,null,fresh);
      });
      compare.dataset.lightCompare=target.entity_id;
    };
    if(single)paths.showLight=display;
    else pick.onchange=display;
  }
  function moduleLinks(){
    const box=append(panel,'details','ps-z-item ps-module-plan');
    const summary=append(box,'summary','','Module verbinden · '+view.rules.length+(view.rules.length===1?' Regel':' Regeln')+
      ' · '+plan.lightRules.length+' mit Lichtbezug');
    planView={box,summary,returnSlot:tools(box)};
    const transitions=new Map();
    for(const link of view.moduleRoutes){
      if(!transitions.has(link.program))transitions.set(link.program,[]);
      transitions.get(link.program).push(link);
    }
    append(box,'small','ps-z-meta',zone.title+' · Eingerichtete Verbindungen. Die Pfeile zeigen mögliche Wege, keine ausgeführten Schritte.');
    const paths={entries:new Map(),transitions};
    if(hintTargets.size){
      const notice=append(box,'div','ps-module-hints');
      planView.hintTitle=append(notice,'strong');
      planView.hintLinks=new Map();
      // One shortcut per role, to the original labelled list. Keep the path
      // and any uncommitted helper values mounted during the round trip.
      for(const role of hintTargets.keys()){
        const backs=new Map();
        const origin=make(notice,'',()=>{
          const target=firstHint(role);
          if(!target?.isConnected||!visit(target))return;
          if(!backs.has(target))backs.set(target,make(target,'Zurück zum Modulplan',back=>{
            if(visit(origin))back.hidden=true;
          },'ps-hint-back'));
          for(const [entry,back] of backs)back.hidden=entry!==target;
        });
        origin.dataset.reviewTag=role;
        planView.hintLinks.set(origin,role==='rule'?ruleHint:roleHint(role));
      }
      updateHintCounts();
      append(notice,'small','ps-z-meta','Vorhandene Quellen weiterverwenden.');
    }
    lightReview(box,paths);
    const setup=append(box,'details','ps-helper-set');
    append(setup,'summary','','Planung für die Zone');
    const steps=append(setup,'ol');
    const groups=[...(zone.aggregates?.values()??[])].filter(x=>x.kind==='presence');
    append(steps,'li','','Anwesenheit · '+zone.title+' · '+zone.scope.anchor+(groups.length?' · Sammelsensoren: '+groups.length:''));
    const lightSource=view.groups.lux.length?'Helligkeit · '+view.groups.lux.length+(view.groups.lux.length===1?' Messstelle':' Messstellen')+' · Luxgrenze optional':
      suggestedLux?'Helligkeitssensor noch nicht zugeordnet · Label prüfen':'Kein Helligkeitssensor zugeordnet.';
    append(steps,'li','',lightSource);
    append(steps,'li','','Tageszeit · Regeln mit Zeitbezug: '+plan.timeRules.length+' · im Entwurf optionales Zeitfenster nach der Wartezeit');
    append(steps,'li','','Lichtziele: '+plan.lights.length+' · Szenen: '+plan.scenes.length+' · Regeln mit Medien-, Skript- oder Szenenbezug: '+plan.moodRules.length);
    const bar=tools(box);
    if(plan.timeRules.length)make(bar,'Tageszeit · '+plan.timeRules.length,()=>draw('time',true));
    if(plan.musicRules.length)make(bar,'SoundCloud · '+plan.musicRules.length,()=>draw('mood',true));
    // A new draft needs unambiguous defaults. An existing rule already
    // declares its own target, even with many lights or no lux gate.
    const luxDraft=edit&&presenceLightDraft(zone,view);
    paths.entered=new Map();
    for(const rule of view.rules){
      const recipe=rule.program.recipe;
      if(!rule.managed||recipe?.when!=='entered')continue;
      if(!paths.entered.has(recipe.target))paths.entered.set(recipe.target,[]);
      paths.entered.get(recipe.target).push(rule);
    }
    if(plan.gap&&edit){
      append(box,'p','','Keine direkt verknüpfte Regel. Prüfe vor dem Anlegen auch weitere HA-Regeln für das Ziel.');
      if(!luxDraft)make(bar,'Lichtregel bei Präsenz vorbereiten',b=>edit.open(null,b,plan.lights.length===1?plan.lights[0].row.entity_id:null));
    }else if(!openTags&&view.rules.length)append(box,'p','','Prüfe zuerst die vorhandenen Regeln und ihre Helfer. Auch deaktivierte Regeln bleiben erhalten.');
    if(zone.hintsIncomplete)append(box,'p','ps-z-meta','Hausprüfung unvollständig. Lokale Entwürfe können sich mit weiteren Regeln oder Szenen überschneiden.');
    if(luxDraft){
      // The HA rule key uses zone, transition and target, even if the
      // existing rule has another condition, action or presence source.
      paths.presence={target:luxDraft.target,bar:tools(box)};
      if(!zone.anchorReview&&!paths.entered.has(luxDraft.target)&&!zone.hints?.some(h=>h.kind==='anchor_light'&&
          h.lights.some(l=>l.entity_id===luxDraft.target))){
        const caption=plan.gap?'Präsenzlicht mit Luxgrenze planen':'Lokales Licht mit Luxgrenze vergleichen';
        make(paths.presence.bar,caption,b=>{
          const preset=presenceLightDraft(zone,view);
          if(preset&&preset.target===luxDraft.target&&preset.lux===luxDraft.lux)edit.open(null,b,null,preset);
        });
      }
    }
    if(reloadZone&&ref){
      const offers=moduleProposals(zone,view,'plan');
      for(const proposal of offers){
        const {kind,unit,caption}=proposal;
        fromModule(bar,kind==='scene'?caption:'Sammelsensor · '+caption,kind,
          JSON.stringify(['plan',kind,unit]),{proposal,path:box});
      }
      make(bar,'Quellen & Helfer verwalten',()=>draw('manage',true));
      if(plan.lights.length&&!offers.some(x=>x.kind==='scene'))
        fromModule(bar,'Lichtszene vorbereiten','scene','manual-scene',{path:box});
    }
    paths.reviewSlot=append(box,'div');
    paths.search=append(box,'div');
    paths.root=append(box,'div');
    return paths;
  }
  // Filter only the mounted list, keeping the rule path, editor and drafts
  // intact. A link to a different rule must also reveal its destination.
  function planSearch(paths){
    if(!paths||paths.entries.size<6)return;
    const norm=value=>value.normalize('NFKC').replace(/\s+/g,' ').trim().toLocaleLowerCase('de');
    const records=[];
    for(const [program,{entry,heading}] of paths.entries){
      const terms=[heading.textContent];
      for(const row of [program.row,...(program.references??[])]){
        if(!row)continue;
        terms.push(row.entity_id,row.label,row.device_label,...(row.aliases??[]));
      }
      records.push([entry,norm(terms.join(' '))]);
    }
    const bar=paths.search;
    bar.className='ps-plan-find';
    const label=append(bar,'label','','Regel, Gerät oder Helfer im Modulplan');
    const field=append(label,'input');
    field.type='search';field.maxLength=96;field.autocomplete='off';
    field.placeholder='Name oder Entitäts-ID';
    const count=append(bar,'span','ps-z-meta');
    count.setAttribute('role','status');
    function filter(){
      const words=norm(field.value).split(' ');
      let total=0;
      for(const [entry,text] of records){
        entry.hidden=!words.every(word=>text.includes(word));
        if(!entry.hidden)total++;
      }
      count.textContent=total===records.length?total+' Regeleinträge':
        total?'Passende Regeleinträge · '+total+' von '+records.length:'Keine Treffer im Modulplan';
    }
    field.value='';
    field.oninput=filter;
    paths.reveal=entry=>{if(entry.hidden){field.value='';filter();}};
    filter();
  }
  function presencePath(paths,r,routes,state,jump,localBar){
    if(!edit)return;
    const p=r.program,{recipe,graph}=p;
    const eligible=routes.filter(link=>link.from==='presence'&&link.to==='light');
    if(eligible.length!==1||eligible[0].targets.length!==1)return;
    const target=eligible[0].targets[0];
    if(!plan.lights.some(({row})=>row===target))return;
    const owned=paths.entered.get(target.entity_id)??[];
    // The typed binding carries the transition for some external rules.
    // Neither an arbitrary state trigger nor a scene membership proves it.
    const explicit=plan.reviews.get(r)?.bound.find(f=>f.role==='duration'&&f.entity===zone.scope.anchor);
    if(!owned.includes(r)&&(r.managed||explicit?.when!=='entered'&&
        !(p.directLight&&p.moduleSteps[0]?.change==='entered')))return;
    const source=recipe?.presence_source??zone.scope.anchor;
    const action=recipe?.action??'light.turn_on';
    const matches=links=>links.some(link=>{
      if(link.program!==p||link.partial||link.from!=='presence'||link.to!=='light'||
         link.sources.length!==1||link.sources[0].entity_id!==source||
         link.targets.length!==1||link.targets[0]!==target)return false;
      const step=p.moduleSteps[graph.nodes.findIndex(n=>n.node_id===link.node)];
      return step?.primary===target.member_id&&step.operation===action;
    });
    if(!matches(routes))return;
    const valid=()=>p.graph===graph&&p.recipe===recipe&&p.revision===r.revision&&
      matches(zoneModuleLinks(zone));
    const same=source===zone.scope.anchor&&action==='light.turn_on';
    const label=same?'Präsenzlicht':action==='light.turn_off'?'Licht aus bei Präsenzbeginn':'Andere Präsenzquelle';
    const bar=paths.presence?.target===target.entity_id?paths.presence.bar:localBar;
    const title=label+' · '+captionFor(target)+' · '+(bar===localBar?'':captionFor(r.row)+' · ')+state;
    const link=make(bar,title,b=>{if(valid())jump(b);});
    link.dataset.presencePath=r.id;
    if(same&&owned.length===1&&owned[0]===r&&r.state==='on'&&edit.canEdit?.(p)){
      const adjust=make(bar,'Bestehende Regel anpassen',b=>{
        if(valid()&&r.state==='on'&&edit.canEdit(p))edit.open(p,b);
      });
      adjust.setAttribute('aria-label',adjust.textContent+' · '+title);
      adjust.dataset.presenceEdit=r.id;
    }
    return bar===localBar;
  }
  // One local rule can cover several modules. Link the mounted path directly:
  // opening a managed rule through goRule would open its editor instead.
  function moduleRow(paths,r,path,summary,roles,state){
    const {graph,parameters,startRevision}=r.program;
    const routes=paths?.transitions.get(r.program)??[];
    const assigned=blueprintBindings(r);
    if(!paths||(!assigned.length&&(!graph||!roles&&!routes.length))||startRevision!==r.revision||
       r.row.snapshot_id!==zone.scope.snapshot_id||
       graph&&!['zone_id','revision','snapshot_id'].every(k=>graph.scope?.[k]===zone.scope[k]))return;
    const entry=append(paths.root,'details','ps-helper-set');
    entry.dataset.moduleRule=r.id;entry.dataset.moduleRevision=r.revision;
    const review=plan.reviews.get(r);
    const heading=append(entry,'summary','',name(r.row)+' · '+(roles||'Modulbezüge')+
      (review?.fixed.length?' · Feste Werte prüfen ('+review.fixed.length+')':''));
    badges.get(r).planStamp=append(heading,'strong','ps-z-live');
    paths.entries.set(r.program,{entry,heading});
    append(entry,'small','ps-z-meta',r.id+' · '+state+(r.partial?' · Ausschnitt':''));
    if(assigned.length){
      append(entry,'strong','','Zugeordnete Blueprint-Eingänge');
      const inputs=append(entry,'ul');
      for(const {role,row} of assigned)append(inputs,'li','',helperLabels[role]+' · '+row.entity_id);
    }
    for(const route of routes){
      const {from,to,gates,sources,targets,gateRows}=route;
      const line=append(entry,'p','ps-z-meta');
      append(line,'strong','',[from,...gates,to].map(k=>facets[k]).join(' → '));
      const ids=rows=>rows.map(r=>r.entity_id).join(', ');
      const target=route.mediaVia==='controller'?'Zentrale Steuerung · '+route.mediaIntent:ids(targets);
      append(line,'span','',' · '+ids(sources)+' → '+target);
      if(gateRows.length)append(line,'span','',' · Bedingungen: '+ids(gateRows));
      if(route.controllerRows?.length)append(line,'span','',' · Eingänge: '+ids(route.controllerRows));
    }
    // Reuse the qualified captions, including explicit helper bindings and
    // missing reports. A role or a matching unit alone supplies no parameter.
    const fields=new Set(parameters.map(p=>p.node));
    const steps=graph?.nodes.filter(n=>n.kind==='condition'||fields.has(n.node_id))??[];
    if(steps.length){
      const list=append(entry,'ul');
      // Text-only time conditions carry their branch on the incoming edge.
      // Never pick a predecessor at a join or infer a branch from step order.
      const incoming=new Map();
      for(const {from_node_id:from,to_node_id:to,label} of graph.edges)
        incoming.set(to,from===to||incoming.has(to)?null:label);
      for(const node of steps){
        const branch=node.kind==='condition'&&!node.member_id&&!node.member_ids?.length&&incoming.get(node.node_id);
        const line=append(list,'li');
        if(branch)append(line,'span','',branch+' · ');
        const caption=branch?append(line,'span'):line;
        caption.textContent=stepCaption(node.label);
        trackCaption(caption,node);
      }
    }
    let wasOpen,origin;
    const jump=button=>{
      if(!path.isConnected)return;
      if(back.hidden)wasOpen=!!path.open;
      origin=button;
      path.open=true;back.hidden=false;visit(summary);
    };
    const localBar=tools(entry);
    const back=make(path,'Zurück zu „Module verbinden“',()=>{
      if(visit(origin)){back.hidden=true;path.open=wasOpen;}
    });
    back.hidden=true;
    if(!graph||!presencePath(paths,r,routes,state,jump,localBar))
      make(localBar,graph?'Zum Regelpfad':'Zu den Eingängen',jump);
    // Index only qualified fixed settings. Both shortcuts open the same
    // mounted path, including its original helper choices and draft.
    if(review?.fixed.length){
      if(!paths.reviewList){
        const fold=append(paths.reviewSlot,'details','ps-helper-set');
        append(fold,'summary','','Bestehende Regeln angleichen');
        append(fold,'small','ps-z-meta','Prüfe feste Werte im Regelpfad. Bestehende Bindungen bleiben erhalten.');
        paths.reviewList=append(fold,'ul');
      }
      const item=append(paths.reviewList,'li');
      const link=make(item,captionFor(r.row)+' · '+state,jump);
      link.dataset.reviewRule=r.id;
      for(const field of review.fixed){
        const status=helperAvailability(zone,field.role,r,choices);
        const hint=status==='present'?'Zahlenhelfer mit passender Einheit vorhanden':
          status==='offer'&&ref&&reloadZone?'Helfer kann vorbereitet werden':'Helferbezug offen';
        const title=field.role==='duration'?'Auslöserdauer':field.title;
        append(item,'div','ps-z-meta',title+' · '+field.value+' '+field.unit+' fest · '+hint);
      }
      for(const field of review.bound)
        append(item,'div','ps-z-meta',field.title+' · Gebunden an '+field.helper);
    }
    for(const [direction,side,text] of [['previous','reader','Gemeinsamer Auslöser aus Regel'],['next','writer','Gemeinsames Ziel als Auslöser für']]){
      for(const junction of r.junctions.filter(j=>j[side]===r.program)){
        const related=junction[side==='reader'?'writer':'reader'];
        const link=make(entry,text+' · '+related.row.entity_id+' · über '+junction.member.entity_id,()=>{
          const other=paths.entries.get(related);
          if(!other?.entry.isConnected)return;
          paths.reveal?.(other.entry);
          other.entry.open=true;visit(other.heading);
        });
        link.dataset[direction+'Rule']=related.row.entity_id;
        link.dataset.handoverMember=junction.member.entity_id;
      }
    }
  }
  const choices=ruleHelperChoices(zone);
  const helpersOpen=(role,carry,entry)=>draw('manage',true,null,role,carry,entry);
  const helperOrigins=new Map();
  let ruleFilter=null;
  function fromModule(parent,label,kind,token,{proposal,rule,path}={}){
    const from=preferences.module,filter=ruleFilter;
    const button=make(parent,label,()=>{
      if(rule&&helperAvailability(zone,kind,rule,choices)!=='offer')return;
      const fixed=rule?.program.parameters.filter(p=>p.role===kind);
      helpersOpen(kind,rule?edit?.fixedHandoff?.(rule,kind):null,{
        proposal,rule:rule?{id:rule.id,value:fixed.length===1?fixed[0].value:null}:null,
        backLabel:rule?'Zurück zum Regelpfad':'Zurück zu '+names[from],
        back:()=>{
          draw(from,true,filter);
          if(rule&&!helperOrigins.has(token))draw('rules',true);
          const origin=helperOrigins.get(token);
          if(!origin?.button.isConnected)return;
          if(origin.path)origin.path.open=true;
          visit(origin.button);
        }
      });
    });
    helperOrigins.set(token,{button,path});
  }
  function moduleHelpers(id){
    const offered=moduleProposals(zone,view,id);
    if(offered.length){
      const box=append(panel,'div','ps-module-hints ps-group-hints');
      append(box,'strong','','Sammelsensor vorbereiten');
      for(const proposal of offered){
        const {caption,kind,unit}=proposal;
        fromModule(box,caption,kind,JSON.stringify([kind,unit]),{proposal});
      }
    }
    fromModule(panel,'Sammelsensoren & Helfer',['presence','lux'].includes(id)?id:null,'helpers');
  }
  if(ref&&reloadZone)edit?.onHelpers?.(helpersOpen);
  function helperEditor(parent,row,rule){
    const value=view.helpers.get(row),limit=zone.limits?.get(row);
    const details=append(parent,'details','ps-helper');
    details.dataset.ruleHelperId=row.entity_id;
    const summary=append(details,'summary','',name(row)+' · '+helperCaption(view,row,format));
    const roles=(rule.program.parameters??[]).filter(p=>p.helper===row.entity_id).map(p=>p.title);
    for(const input of blueprintBindings(rule))if(input.row===row)roles.push(helperLabels[input.role]);
    append(details,'small','ps-z-meta',roles.length?'Konfiguriert · '+[...new Set(roles)].join(', ')+' über '+row.entity_id:row.entity_id);
    let update;
    if(row.domain==='input_number'){
      details.dataset.liveHelper=row.member_id;
      details.addEventListener?.('ps-reading',event=>{
        if(!current()||!details.isConnected||event.target!==details)return;
        const report=event.detail;
        summary.textContent=name(row)+' · Gemeldet · '+report.text;
        update?.(report);
      });
    }
    const uses=view.rules.filter(r=>r.refs.includes(row));
    if(uses.length>1)append(details,'p','ps-z-meta','Gemeinsamer Helfer in '+uses.length+' Regeln dieser Zone.');
    if(row.domain==='timer'){
      const comparison=append(details,'div');
      const syncTimer=()=>{
        summary.textContent=name(row)+' · '+helperCaption(view,row,format);
        comparison.replaceChildren();
        const minutes=zone.idleMinutes?.get(row),scope=rule.program.graph?.scope;
        if(value?.state!=='idle'||!Number.isSafeInteger(minutes)||minutes<=0||
           row.snapshot_id!==zone.scope.snapshot_id||!rule.refs.includes(row)||!rule.program.references.includes(row)||
           !['zone_id','revision','snapshot_id'].every(k=>scope?.[k]===zone.scope[k]))return;
        append(comparison,'strong','','Gemeldete Timer-Dauer im Ruhezustand · '+minutes+' min');
        const variants=[-2,-1,1,2].filter(d=>minutes+d>0).map(d=>
          (d<0?'−':'+')+Math.abs(d)+' min → '+(minutes+d)+' min');
        append(comparison,'p','ps-z-meta','Entwurfsvergleich · '+variants.join(' · '));
        append(comparison,'small','ps-z-meta','Nur zum Vergleich. Start und tatsächliche Laufdauer bleiben offen. Es wird nichts geändert.');
      };
      details.dataset.liveCaption=row.member_id;
      liveLabels.set(details,syncTimer);
      syncTimer();
    }
    if(limit&&value&&actions?.openEntity){
      // Reopening during an outage can recover only the snapshot's original
      // unit and limits. A subsequent reading cannot introduce a new range.
      const unit=zone.liveReports?.get(row.member_id)?.unit??value.unit;
      const label=append(details,'label','ps-z-adjust','Entwurf · Wert in '+(unit??'HA')+' · '+limit.min+' bis '+limit.max);
      const n=append(label,'input');n.type='number';n.min=String(limit.min);n.max=String(limit.max);n.step=String(limit.step);
      n.required=true;
      const notice=append(details,'small','ps-z-meta');
      notice.setAttribute('role','status');
      const simulation=append(details,'div');
      let actual,dirty=false,conflict=false,version=0;
      // Only the local, eligible target of this exact off rule can preselect
      // the Recorder view. Its comparison baseline always comes from HA.
      const target=rule.program.moduleSteps?.at(-1)?.primary;
      const candidate=unit==='min'&&target&&plan.reviews.has(rule)&&
        insights?.lights.find(light=>light.id===target);
      const eligible=()=>{
        if(!candidate||actual===null)return false;
        const bound=lightAfterrun(zone,view,candidate,plan);
        return bound?.rule===rule.id&&bound.helper===row.entity_id&&bound.minutes===actual;
      };
      let compare;
      function updateComparison(){
        const ready=eligible();
        if(ready&&!compare){
          compare=make(details,'Mit Präsenzverlauf vergleichen',origin=>{
            if(!eligible())return;
            insights.openAfterrun(candidate.id,origin,destination=>{
              if(!current())return false;
              return visit(destination===origin&&origin.hidden?summary:destination);
            });
          });
          compare.title=candidate.name;
        }
        if(compare)compare.hidden=!ready;
      }
      function simulate(example){
        simulation.replaceChildren();
        const capped=actual!==null&&unit==='min'&&Number.isSafeInteger(actual)&&actual>=0&&actual<=1440&&
          blueprintBindings(rule).some(f=>f.role==='maximalnachlauf'&&f.row===row);
        if(!capped&&!example?.bindings.some(binding=>binding.rule===rule))return;
        const baseline=actual;
        append(simulation,'strong','','Vorabsimulation · Ist '+baseline+' min · Schrittweite '+limit.step+' min');
        const affected=append(simulation,'ul','ps-z-meta');
        if(capped)append(affected,'li','',rule.id+' · Obergrenze des gestuften Nachlaufs. Die tatsächliche Dauer kann kürzer sein.');
        for(const {rule,when,entity} of example?.bindings??[]){
          const role=when==='left'?'Nachlauf ab Freimeldung':when==='entered'?'Dauer ab Belegtmeldung':'Auslöserdauer · Richtung offen';
          const status=rule.state==='on'?'aktiviert':rule.state==='off'?'deaktiviert':'Status offen';
          append(affected,'li','',name(rule.row)+' · '+rule.id+' · '+role+' · '+entity+' · '+status);
        }
        append(simulation,'p','ps-z-meta',capped?'Nur Vergleich der Obergrenze. Ein laufender Timer wird nicht geändert.':
          'Nur Entwurf. Die Meldung müsste beim nächsten passenden Wechsel entsprechend kürzer oder länger anhalten. Lauf und Gerätewirkung bleiben offen.');
        const bar=tools(simulation);
        for(const v of example?.variants??minuteVariants(baseline,limit)){
          const sign=v.delta<0?'−':'+';
          const caption=sign+Math.abs(v.delta)+' min → '+(v.valid?v.minutes+' min':v.inRange?'Schrittweite passt nicht':'außerhalb des Bereichs');
          const adjust=make(bar,caption,()=>{
            if(!v.valid||baseline!==actual||value.numeric!==actual)return;
            const previous=n.value;
            n.value=String(v.minutes);
            if(!n.checkValidity())n.value=previous;
            n.oninput();
          });
          adjust.disabled=!v.valid;
        }
      }
      const check=make(details,'Helferwert prüfen',b=>{
        if(b.disabled||!canCheck())return;
        const checked=version;
        actions.openEntity(row,()=>current()&&details.isConnected&&version===checked,b,'input_number.set_value',{value:n.valueAsNumber},
          {name:name(row),state:value.state,title:'Helfer auf '+n.valueAsNumber+' '+(unit??'')+' setzen · kann weitere Regeln betreffen'});
      });
      const discard=make(details,'Entwurf verwerfen',()=>{
        n.value=actual===null?'':String(actual);
        dirty=conflict=false;
        sync();
      });
      function canCheck(){
        return actual!==null&&actual===value.numeric&&value.unit===unit&&!conflict&&
          n.value!==''&&n.checkValidity()&&Number.isFinite(n.valueAsNumber)&&n.valueAsNumber!==actual;
      }
      function sync(){
        version++;
        n.disabled=actual===null;
        check.disabled=!canCheck();
        discard.disabled=!dirty;
        if(details.dataset)details.dataset.dirtyHelper=String(dirty);
        notice.textContent=actual===null?'Kein gültiger Istwert. Prüfung pausiert.':
          conflict?'Konflikt · Der Istwert hat sich geändert. Entwurf neu eingeben oder verwerfen.':'';
      }
      n.oninput=()=>{
        if(n.disabled)return;
        dirty=n.value===''||n.valueAsNumber!==actual;
        conflict=false;
        sync();
      };
      update=report=>{
        // The shared HA report is updated before dispatch. Keep an independent
        // baseline for this editor so a new report cannot overwrite local input.
        const next=known(report.state)&&report.state.trim()&&Number.isFinite(report.numeric)&&
          Number(report.state)===report.numeric&&report.numeric===value.numeric&&
          report.unit===unit&&value.unit===unit&&report.numeric>=limit.min&&report.numeric<=limit.max?
          report.numeric:null;
        if(next===actual)return;
        if(!dirty)n.value=next===null?'':String(next);
        else if(next!==null&&n.value!==''&&n.valueAsNumber===next)dirty=false;
        conflict=dirty;
        actual=next;
        sync();
        updateComparison();
        simulate(actual===null||unit!=='min'?null:helperScenario(zone,view,row,
          choices.duration.get(row.entity_id)?.value===actual?choices:undefined));
      };
      update(value);
    }
    make(details,'Zur Helferkarte',b=>show(row,b));
    if(openOriginal)make(details,'Original in HA',b=>openOriginal(row.member_id,b));
    return details;
  }
  function rulePath(line,r,paths,roles,state){
    const {graph,parameters}=r.program;
    const helperRows=r.refs.filter(row=>view.helpers.has(row));
    if(!graph){
      const assigned=blueprintBindings(r);
      if(r.program.hasGraph===false&&r.program.startRevision&&(helperRows.length||assigned.length)){
        const box=append(line,'details','ps-path');
        const title=assigned.length?assigned.length+' Blueprint-Eingänge':helperRows.length+' Helfer';
        const summary=append(box,'summary','',title+' · Regelpfad nicht verfügbar');
        if(assigned.length){
          moduleRow(paths,r,box,summary,roles,state);
          for(const {role,row} of assigned)if(!view.helpers.has(row))
            make(box,helperLabels[role]+' · '+row.entity_id,b=>show(row,b));
        }
        for(const row of helperRows)helperEditor(box,row,r);
      }
      return;
    }
    if(graph.rule_id!==r.id||graph.rule_revision!==r.revision)return;
    const box=append(line,'details','ps-path');
    const order=new Map(graph.nodes.map((node,i)=>[node.node_id,i+1]));
    const kinds={trigger:'Auslöser',condition:'Bedingung',action:'Aktion'};
    const steps=graph.nodes.map(n=>kinds[n.kind]);
    const caption=[...new Set(steps)].join(' · ');
    const review=plan.reviews.get(r);
    const count=review?.fixed.length??0;
    const summary=append(box,'summary','',caption+'  ·  '+steps.length+' Schritte'+(helperRows.length?'  ·  '+helperRows.length+' Helfer':'')+
      (count?' · Feste Einstellungen prüfen ('+count+')':''));
    moduleRow(paths,r,box,summary,roles,state);
    if(count){
      const parts=append(box,'div','ps-review-settings');
      for(const field of review.fixed)
        append(parts,'span','',field.title+' · '+field.value+' '+field.unit+' fest');
      for(const field of review.bound)
        append(parts,'span','',field.title+' · Helfer '+field.helper);
      append(box,'p','ps-z-meta','Vorschlag für diese Präsenz-Licht-Regel · Prüfe unten, welche festen Werte du über Zonenhelfer einstellen möchtest. Vorhandene Bindungen bleiben bestehen.');
    }
    append(box,'small','ps-z-meta','Konfigurierter Regelpfad · '+r.id+(r.partial?' · '+(r.program.excerpt||'Ausschnitt'):''));
    const flow=append(box,'ol','ps-flow-items'),helpers=new Map();
    // Numbered destinations come only from the same directed graph shown in the Brain.
    for(const node of graph.nodes){
      const item=append(flow,'li','ps-flow-step');
      item.dataset.nodeId=node.node_id;
      append(item,'strong','',order.get(node.node_id)+' · '+kinds[node.kind]);
      const caption=stepCaption(node.label);
      const content=append(item,'span','',caption);
      if(caption!==node.label)content.title=node.label;
      trackCaption(content,node,true);
      const refs=stepLinks(zone,r,node.node_id);
      for(const row of refs){
        const helper=helperRows.includes(row);
        const title=helper?'Zum Helfer':node.kind==='action'?'Zur Zielkarte':'Zur Quelle';
        const jump=make(item,title+' · '+name(row),b=>{
          const editor=helpers.get(row);
          if(!editor)return show(row,b);
          editor.open=true;visit(editor.querySelector('summary'));
        },'ps-flow-target');
        jump.dataset.stepMember=row.member_id;
        jump.title=row.entity_id;
        jump.setAttribute('aria-label',jump.textContent+' · '+row.entity_id);
      }
      for(const edge of graph.edges)if(edge.from_node_id===node.node_id&&order.has(edge.to_node_id)){
        const arrow=append(item,'small','ps-flow-link',(edge.label?edge.label+' ':'')+'→ Schritt '+order.get(edge.to_node_id));
        arrow.dataset.edgeId=edge.edge_id;
      }
    }
    for(const row of helperRows)helpers.set(row,helperEditor(box,row,r));
    const seen=new Set();
    for(const field of parameters){
      if(field.helper||seen.has(field.role))continue;
      seen.add(field.role);
      const status=helperAvailability(zone,field.role,r,choices);
      if(status==='bound')continue;
      const hint=append(box,'div','ps-z-actions');
      if(status==='present'){
        append(hint,'small','ps-z-meta',field.title+' · Fester Wert. Passende Einheit bei '+choices[field.role].size+' Zahlenhelfern in der Zone.');
        if(r.managed&&edit?.canEdit(r.program))make(hint,'Helfer auswählen',b=>edit.open(r.program,b));
      }else if(status==='offer'&&ref&&reloadZone){
        append(hint,'small','ps-z-meta',field.title+' ist fest eingestellt. Kein passender Zahlenhelfer in der Zone gemeldet.');
        fromModule(hint,field.title+' als Helfer vorbereiten',field.role,
          JSON.stringify([r.id,r.revision,field.role]),{rule:r,path:box});
      }else append(hint,'small','ps-z-meta',field.title+' · Helferbezug offen');
    }
    if(!r.managed&&parameters.length)append(box,'small','ps-z-meta','Bestehende HA-Regel · Ein neuer Helfer ändert diese Regel nicht.');
  }
  function rulesView(origin){
    const filter=origin?.entry.row;
    tagSuggestions(filter);
    const paths=filter?null:moduleLinks();
    append(panel,'p','ps-z-meta','Gestrichelt zeigt eingerichtete Bezüge. Gold markiert einen gemeldeten HA-Start für bis zu 20 Sekunden. Ablauf und Gerätewirkung bleiben offen.');
    const bar=tools(panel);
    if(edit)make(bar,'Regel entwerfen & simulieren',b=>edit.open(null,b));
    if(filter){
      make(bar,'Zurück zu '+(origin.quickOpen?'Schnellbedienung':names[origin.from]),()=>{
        draw(origin.from,true);
        if(origin.quickOpen)quick?.(true);
        // Native toggle fires later. Build only the returning member's group
        // before finding its exact button in the newly drawn module.
        groupReadings.get(filter.member_id)?.open();
        const target=connectionOrigins.get(filter);
        if(target?.isConnected)visit(target);
      });
      make(bar,'Alle Regeln',()=>draw('rules',true));
    }
    const list=filter?view.rules.filter(r=>r.refs.includes(filter)):view.rules;
    if(!list.length&&!zone.hintsIncomplete)append(panel,'p','',filter?'Kein eindeutig verknüpfter Regelpfad für diese Entität.':
      openTags?'Die Hinweise betreffen bestehende HA-Einträge. Hier wurde keine Regel hinzugefügt.':zone.incomplete?'Regelbestand unvollständig.':'Keine Automation in dieser Zone zugeordnet.');
    renderRules(list,paths,origin?.entry.scenes);
    planSearch(paths);
    paths?.showLight?.();
  }
  const ruleNames=new Map();
  const normalized=row=>(row.label||row.entity_id).normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase();
  for(const {row} of view.rules){
    const key=normalized(row);
    ruleNames.set(key,(ruleNames.get(key)??0)+1);
  }
  function ruleTagHints(rule){
    if(!rule.revision||rule.program.startRevision!==rule.revision||!zone.programs.includes(rule.program))return [];
    return sourceHints(rule.id);
  }
  function sourceHints(id){
    // A qualified rule-level hint never supplies a value or proves a branch.
    return (zone.helperHints??[]).filter(h=>h.zone===zone.scope.zone_id&&h.automation===id&&
      Object.hasOwn(helperLabels,h.role));
  }
  function ruleSuggestions(line,rule){
    if(!rule.revision||rule.program.startRevision!==rule.revision||!zone.programs.includes(rule.program))return;
    const tags=ruleTagHints(rule);
    const {row,program}=rule;
    let suggested;
    if((ruleNames.get(normalized(row))>1||row.label===rule.id)&&!rule.partial&&
       program.graph?.rule_revision===rule.revision&&program.graph?.rule_id===rule.id){
      const recipe=program.recipe;
      const target=recipe&&rule.refs.find(r=>r.entity_id===recipe.target);
      if(target&&!recipe.music_script&&(!recipe.presence_source||recipe.presence_source===zone.scope.anchor)&&
         (recipe.when==='entered'&&recipe.action==='light.turn_on'||recipe.when==='left'&&recipe.action==='light.turn_off')){
        const action=recipe.when==='entered'?'Präsenz beginnt':'Präsenz endet';
        suggested=zone.title+' · '+action+' · '+captionFor(target);
        if(view.rules.some(other=>other!==rule&&other.program.recipe?.target===recipe.target&&
           other.program.recipe.when===recipe.when&&other.program.recipe.action===recipe.action))
          suggested+=' · '+rule.id;
      }
    }
    if(!suggested&&!tags.length)return;
    const fold=append(line,'details','ps-entity-information');
    fold.dataset.ruleSuggestions=rule.id;
    append(fold,'summary','',suggested&&tags.length?'Name und Zonenlabel prüfen':suggested?'Namensvorschlag':'Zonenlabel prüfen');
    if(suggested)append(fold,'p','ps-z-meta','Namensvorschlag für '+rule.id+' · '+suggested);
    renderRuleTags(fold,tags);
  }
  function renderRuleTags(fold,tags){
    for(const hint of tags){
      append(fold,'p','ps-z-meta',helperLabels[hint.role]+' · '+hint.entity_id+' · Label „'+zone.title+'“ prüfen.');
    }
    if(tags.length)append(fold,'small','ps-z-meta','Labels können Schaltziele erweitern. Prüfe vor der Zuordnung auch andere Regeln und Skripte.');
    append(fold,'small','ps-z-meta','Nur Vorschlag. Die HA-Konfiguration bleibt unverändert.');
  }
  function renderRules(list,paths,viaScenes,container=panel){
    for(const r of list){
      const line=append(container,'article','ps-z-rule');line.dataset.rule=r.id;line.dataset.state=r.state??'unknown';
      const text=r.state==='on'?'Aktiviert':r.state==='off'?'Deaktiviert':'Status offen';
      append(line,'small','ps-z-kind',(r.managed?'PilotSuite':'Home Assistant')+' · '+text);
      make(line,name(r.row),b=>goRule(r.id,b),'ps-z-name');
      const roles=(r.program.moduleRoles??[]).map(k=>facets[k]).filter(Boolean).join(' · ');
      if(roles)append(line,'small','ps-z-meta','Regelbezüge · '+roles);
      for(const scene of viaScenes??[])if(scene.rules.includes(r.row))
        append(line,'small','ps-z-meta','Direkt und über Szene · '+captionFor(scene.row));
      const stamp=append(line,'strong','ps-z-live');badges.set(r,{line,stamp});
      ruleSuggestions(line,r);
      rulePath(line,r,paths,roles,text);
      const bound=new Map(blueprintBindings(r).map(({role,row})=>[row,helperLabels[role]]));
      let holder=line;
      if(r.refs.length>4){
        holder=append(line,'details','ps-z-linked');
        append(holder,'summary','','Zugeordnete Einträge · '+(r.refs.length+(r.anchor?1:0)));
      }
      const links=append(holder,'div','ps-z-wires');
      if(r.anchor)append(links,'span','','Zonenpräsenz');
      for(const row of r.refs){
        const sensor=view.groups.lux.find(entry=>entry.row===row)?.value;
        const label=(bound.has(row)?bound.get(row)+' · ':'')+(r.controllerInputs.has(row)?'SoundCloud-Eingang · ':'')+name(row);
        const soundTarget=r.soundTargets.has(row);
        const caption=()=>{
          if(soundTarget){
            const sample=r.samples.get(row);
            const reading=zone.cardReadings.get(row)??(sample?.state==='unavailable'?'Nicht verfügbar':
              known(sample?.state)?format(sample):'Unbekannt');
            return label+' · SoundCloud vorgesehen · Gemeldet · '+reading;
          }
          const reading=helperCaption(view,row,format)||(sensor?.unit==='lx'&&
            Number.isFinite(sensor.numeric)&&sensor.numeric>=0?'Gemeldet · '+format(sensor):'');
          return label+(reading?' · '+reading:'');
        };
        const wire=make(links,caption(),b=>show(row,b));
        if(view.helpers.has(row)||sensor||soundTarget){
          wire.dataset.liveCaption=row.member_id;
          liveLabels.set(wire,()=>{wire.textContent=caption();});
        }
      }
      if(!r.refs.length&&!r.anchor)append(links,'span','','Keine eindeutigen lokalen Bezüge');
      if(r.partial)append(line,'small','','Bezüge unvollständig');
      const bar=tools(line);
      runControl(line,bar,r.row,r);
      make(bar,r.managed&&edit?.canEdit(r.program)?'Anpassen und simulieren':r.program.hasGraph?'Regelpfad ansehen':r.refs.length?'Regelbezüge ansehen':'Eintrag ansehen',b=>goRule(r.id,b));
    }
  }
  function manage(initialKind,carry,entry){
    if(draft?.fixed){
      const pair=edit?.fixedReturn?.(draft,view.rules);
      if(pair){
        const {rule,field,helper}=pair;
        const note=append(panel,'div','ps-module-hints');
        note.dataset.fixedReturn=rule.id;
        append(note,'strong','','Helfer angelegt · '+helper.entity_id);
        append(note,'p','ps-z-meta',rule.id+' · '+field.title+' · '+field.value+' '+field.unit+' fest · Helfer noch nicht verknüpft.');
        const bar=tools(note);
        make(bar,'Zum angelegten Helfer',b=>show(helper,b));
        make(bar,edit.canEdit(rule.program)?'Regel prüfen und anpassen':'Zur bestehenden Regel',b=>goRule(rule.id,b));
        if(!edit.canEdit(rule.program))append(note,'small','ps-z-meta','Prüfe die Bindung in Home Assistant. Deine bestehende Regel bleibt unverändert.');
      }
    }else if(draft)edit?.offerDraft?.(panel,draft);
    tagSuggestions();
    const helper=ref&&reloadZone?bindZoneHelpers({panel,zone,view,ref,current,
      refresh:created=>reloadZone(carry?.(created)),visit,initialKind,entry}):null;
    if(actions?.openHints)make(panel,'Weitere Gerätezuordnungen prüfen',()=>actions.openHints(current,zone.title));
    append(panel,'p','','HA-Label · '+zone.scope.tag+'  ·  Präsenzmelder · '+zone.scope.anchor);
    append(panel,'p','ps-z-meta','Die Mitglieder kommen aus den HA-Labels. Für mehrere Zonen dasselbe Gerät mit jedem passenden Zonenlabel kennzeichnen. Danach „Zonen aktualisieren“ wählen.');
    const select=append(append(panel,'label','ps-z-adjust','Startmodul dieser Zone bis zum Schließen der Seite'),'select');
    for(const [id,text] of Object.entries(names))if(id!=='manage')append(select,'option','',text).value=id;
    select.value=defaultTab();
    select.onchange=()=>{if(current()&&select.isConnected&&buttons.has(select.value)&&select.value!=='manage')storage.set(key,select.value);};
    const bar=tools(panel);
    for(const [id,title] of [['ps-profile','Favoriten & Stimmung'],['ps-rules','Eigene Regeln'],['brain-options','Brain anordnen'],['ps-insights','Auswertung'],['ps-styx','Styx']]){
      const target=doc.getElementById(id);
      if(target&&!target.hidden)make(bar,title,()=>open(id));
    }
    return helper;
  }
  let fallbackPresence;
  // These are current zone links, independent of GPU picks and the 3D intent channel.
  if(brain){
    const routes=append(brain,'div','ps-brain-fallback ps-z-actions');
    fallbackPresence=append(routes,'span','ps-brain-presence',zone.title+' · '+signalText(view.presence));
    fallbackPresence.dataset.presence=view.presence??'unknown';
    make(routes,'Zur Zonenübersicht',overview);
    if(browseMembers)make(routes,'Zu den Geräten',browseMembers);
    if(view.rules.length)make(routes,'Zu den Verbindungen',()=>draw('rules',true));
  }
  function enterBrain(b){
    if(goBrain(b))section('brain');
  }
  let menu;
  const nav=doc.getElementById('ps-navigation');
  if(nav){
    nav.hidden=false;nav.replaceChildren();
    make(nav,'Zum Inhalt',()=>{
      setMenu(false);
      const id=preferences.section;
      if(id==='brain'&&visit(selected?brain?.querySelector('.ps-brain-3d__heading'):doc.getElementById('brain-suggest')))return;
      visit(id==='house'?houseTitle:id==='detail'?title:panel.querySelector('h3')??title);
    },'ps-skip-content');
    menu=make(nav,'Menü',()=>setMenu(menu.getAttribute('aria-expanded')!=='true'),'ps-menu-toggle');
    const pages=append(nav,'div','ps-main-links');
    pages.id='ps-main-links';menu.setAttribute('aria-controls',pages.id);
    function setMenu(expand){menu.setAttribute('aria-expanded',String(expand));nav.dataset.expanded=String(expand);}
    setMenu(false);
    const jump=(id,label,fn)=>{
      const b=make(pages,label,origin=>{setMenu(false);fn(origin);});
      b.dataset.page=id;
      if(!['house','brain','dashboards'].includes(id))b.setAttribute('aria-describedby','ps-zone-context');
      deviceSymbol?.(b,id==='mood'?'scene':icon[id]);links.set(id,b);
    };
    jump('house','Habituszonen',()=>{section('house');visit(houseTitle);});
    if(chooser){
      // Move the existing selector with its exact HA IDs and change handler.
      // Its current option can be opened even when the value hasn't changed.
      const pick=append(pages,'div','ps-zone-choice');
      pick.append(chooser);
      const enter=make(pick,'→',()=>{setMenu(false);openDetail();});
      openChosen=enter;
      enter.title='Zone öffnen · '+zone.title;
      enter.setAttribute('aria-label',enter.title);
    }
    jump('brain','Brain',b=>{
      if(!selected||!brain?.isConnected||brain.dataset.brainHeld!==undefined)return enterBrain(b);
      section('brain');
      fullBrain();
      if(visit(brain.querySelector('canvas')??brain))brain.scrollIntoView?.({block:'start'});
    });
    links.get('brain').dataset.brainEntry='';
    const context=append(pages,'span','ps-nav-context',zone.title);
    context.id='ps-zone-context';navContext=context;
    jump('rules',zonePages.rules,()=>draw('rules',true));
    jump('mood',zonePages.mood,()=>draw('mood',true));
    jump('learn',zonePages.learn,()=>draw('learn',true));
    if(ref){
      jump('communication',zonePages.communication,()=>draw('communication',true));
      append(pages,'span','ps-nav-caption','Home Assistant');
      jump('dashboards',zonePages.dashboards,()=>draw('dashboards',true));
    }
    nav.onkeydown=e=>{
      if(e.key==='Escape'&&nav.dataset.expanded==='true'){setMenu(false);menu.focus();e.preventDefault();}
    };
  }
  function servicePanel(mode,mounted,requested){
    const wrap=append(mounted,'div','ps-service');
    const status=append(wrap,'p','ps-z-meta');
    status.setAttribute('role','status');
    const content=append(wrap,'div','ps-service-body');
    let expired=false;
    const again=make(wrap,'Aktualisieren',()=>{
      if(!expired)return load();
      if(live()&&!again.disabled&&reloadZone){again.disabled=true;reloadZone();}
    });
    if(mode==='homekit')again.dataset.cardOrigin='homekit';
    const live=()=>current()&&wrap.isConnected&&preferences.module===mode;
    let busy=false;
    const load=async()=>{
      if(!live()||busy)return;
      content.replaceChildren();busy=true;again.disabled=true;again.textContent='Aktualisieren';
      status.textContent='Home Assistant wird gelesen …';
      try{
        const body={mode,ref,zone_id:zone.scope.zone_id,label_id:zone.scope.tag};
        const data=await serviceRequest('zone-services',body,AbortSignal.timeout(30000));
        if(!live())return;
        if(!data||data.status!=='zone-services'||!ref||!Object.keys(body).every(k=>body[k]===data[k]))
          throw Error('selection_expired');
        const d=data.destination;
        if(mode==='homekit'){
          const local=new Map(zone.input.deviceContent.entity_metadata.map(row=>[
            row.entity_id,b=>{if(live())show(row,b);}
          ]));
          const matched=homeKitModule(content,d,local);
          status.textContent=matched&&d.topics.includes('homekit')?
            'Die aktuelle Auswahl siehst du in Home Assistant.':'';
        }else if(mode==='communication'){
          status.textContent='Die Links öffnen Home Assistant in einem neuen Tab.';
          const local=append(content,'section','ps-communication-zone');
          append(local,'h4','','Aktuelle Zone · '+zone.title);
          if(typeof d?.view==='string'&&/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(d.view)&&
             Array.isArray(d.topics)&&d.topics.includes('sprache')){
            link(local,'Sprachprofil öffnen','/habitus-zonen/'+d.view+'#sprache');
          }else append(local,'small','','Kein eindeutiges Sprachprofil für diese Zone gemeldet.');
          communicationDesk(append(content,'div'),data,
            box=>link(box,'Gemeinsames Zonenprofil','/dashboard-sprachausgabe/zonen#habituszonen-profil'));
        }else{
          status.textContent='Die vorhandenen Ansichten öffnen in Home Assistant. Deine Zone bleibt hier erhalten.';
          const list=append(content,'div','ps-service-pages');
          for(const [path,label] of [['habitus-zonen','Habituszonen in HA'],['dashboard-multimedia','Multimedia'],
            ['dashboard-haushalt','Haushalt'],['dashboard-haushaltsgeraete','Haushaltsgeräte'],
            ['dashboard-system','System'],['dashboard-sprachausgabe','Sprachausgabe']]){
            if(Array.isArray(data.dashboards)&&data.dashboards.includes(path))link(list,label,'/'+path);
          }
          link(list,'HA-Einstellungen','/config');
          const spec=append(list,'a','ps-service-reference','PilotSuite · API-Referenz (JSON)');
          spec.href='./ingress-openapi.json';spec.download='pilotsuite-ingress-openapi.json';
        }
      }catch(err){
        if(!live())return;
        content.replaceChildren();
        expired=err?.message==='selection_expired';
        if(expired)again.textContent='Zonen aktualisieren';
        status.textContent=expired?'Auswahl abgelaufen. Bitte die Zonen aktualisieren.':
          'Diese Ansicht ist gerade nicht verfügbar. Deine Einstellungen bleiben erhalten.';
      }finally{busy=false;again.disabled=expired&&!reloadZone;}
    };
    if(requested)void load();
    else{status.textContent='Für '+zone.title+' bei Bedarf neu laden.';again.textContent='Öffnen';}
  }
  function deviceList(list,id,group,compact=false){
    for(const {group:device,entries} of zoneDeviceSections(group,devices)){
      if(!device){
        if(id==='more')append(list,'h4','ps-z-unbound','Einzelne Entitäten ohne Gerätezuordnung');
        if(id==='more'&&entries.length>6){
          for(const [label,rows] of zoneSections(zone,entries)){
            const section=append(list,'details','ps-zone-device ps-loose-set');
            const title=append(section,'summary');
            append(title,'strong','',label+' ('+rows.length+')');
            for(const row of rows)control(section,row);
          }
        }else for(const row of entries)control(list,row,compact);
        continue;
      }
      const wrapper=append(list,'details','ps-zone-device');
      wrapper.dataset.zoneDevice=device.device_id;
      wrapper.open=id!=='more'&&(!compact||entries.length===1||entries[0].row.domain==='light');
      const header=append(wrapper,'summary');
      append(header,'strong','',device.label).title=device.device_id;
      append(header,'small','ps-z-meta',entries.length===1?'1 Entität':entries.length+' Entitäten');
      if(selected&&brain&&!brain.hasAttribute('data-brain-held'))
        make(wrapper,'Gerät im Brain',origin=>goBrain(origin,device.device_id));
      const target=compact?append(wrapper,'div','ps-z-list ps-group-members'):wrapper;
      if(compact)wrapper.className+=' ps-wide-device';
      for(const row of entries)control(target,row,compact);
    }
  }
  // One count per typed group. Update the summary in place so a report
  // cannot move an open control, close a group or change the reading order.
  function compactList(id,collections){
    const jumps=collections.length>1?tools(panel):null;
    if(jumps)jumps.className+=' ps-set-jumps';
    const stack=append(panel,'div','ps-z-list ps-control-sets');
    for(const [i,{title,rows,kind}] of collections.entries()){
      const box=append(stack,'details','ps-control-set');
      box.dataset.controlSet=kind;
      box.open=i===0;
      const heading=append(box,'summary');
      append(heading,'strong','',title+' · '+rows.length);
      let mounted=false;
      const mount=()=>{
        if(mounted||!box.open||!box.isConnected||!current())return;
        mounted=true;
        deviceList(append(box,'div','ps-z-list ps-compact-list'),id,rows,true);
      };
      const open=()=>{box.open=true;mount();};
      box.ontoggle=mount;
      if(jumps)make(jumps,title,()=>{open();visit(heading);}).setAttribute('aria-label','Zur Gruppe '+title);
      const note=append(heading,'span','ps-set-count');
      const update=()=>{
        const tally={on:0,off:0,unknown:0};
        for(const {value} of rows)tally[binary(value.state)??'unknown']++;
        note.textContent=lightsText(tally);
      };
      update();
      const group={open,update,contains:id=>rows.some(e=>e.row.member_id===id),key:JSON.stringify(['set',kind,...rows.map(e=>e.row.member_id).sort()])};
      controlSets.set(box,group);
      for(const {row} of rows)groupReadings.set(row.member_id,group);
      mount();
    }
  }
  function draw(id,move=false,connection=null,initialKind=null,carry=null,entry=null){
    closeRun?.();
    closeRulePath();
    linkedActivity=updateWhy=null;
    groupReadings.clear();
    presenceModule=null;
    helperOrigins.clear();
    planView=planOrigin=null;
    labelReport=reviewButton=null;
    ruleFilter=connection;
    const filter=connection?.entry.row;
    if(!buttons.has(id)&&id!=='learn'&&!(ref&&id==='dashboards'))id=defaultTab();
    if(move){quick?.(false);section(links.has(id)?id:'detail');}
    preferences.module=id;
    for(const [k,b] of buttons)b.setAttribute('aria-pressed',String(k===id));
    if(id!=='mood')moodPanel?.place();
    badges.clear();hintTargets.clear();hintOrigins.clear();connectionOrigins.clear();panel.replaceChildren();
    const h=append(panel,'h3','',(id==='learn'?'Lernen & Styx':id==='dashboards'?'Weitere HA-Ansichten':names[id])+(filter?' · '+name(filter):''));
    panel.dataset.active=id;
    h.id='ps-module-heading';
    const scope=append(panel,'span','ps-module-context',id==='dashboards'?'Home Assistant':zone.title);
    scope.title=scope.textContent;h.setAttribute('aria-describedby','ps-module-context');
    scope.id='ps-module-context';
    if(['presence','light','switches','lux','time','mood','climate'].includes(id))planShortcut(id);
    let editor;
    if(['homekit','communication','dashboards'].includes(id))servicePanel(id,panel,move);
    else if(id==='manage')editor=manage(initialKind,carry,entry);
    else if(id==='rules')rulesView(connection);
    else if(id==='time'){
      append(panel,'p','ps-z-meta','Zeitfenster verwenden die Ortszeit von Home Assistant. Auch Sonnenstand und Zeitversatz gelten nur im jeweiligen Regelzweig.');
      if(plan.timeRules.length)renderRules(plan.timeRules);
      else append(panel,'p','','Kein eindeutiges Zeitfenster in den vorliegenden Regelpfaden.');
      const bar=tools(panel);
      make(bar,'Alle Verbindungen',()=>draw('rules',true));
      if(edit&&plan.lights.length)make(bar,'Zeitfenster im Entwurf prüfen',b=>edit.open(null,b,plan.lights.length===1?plan.lights[0].row.entity_id:null));
    }
    else if(id==='learn'){
      append(panel,'p','ps-z-meta','Deine Auswahl · '+zone.title);
      const bar=tools(panel);
      const available=key=>{const el=doc.getElementById(key);return el&&!el.hidden;};
      if(available('ps-insights'))make(bar,'Beobachtungen & Wegkarte',()=>open('ps-insights'));
      else append(panel,'p','','Für diese Auswahl fehlen geeignete Beobachtungssignale.');
      if(available('ps-styx'))make(bar,'Styx zur Zone fragen',()=>open('ps-styx','textarea'));
    }
    else{
      const group=id==='more'?Object.values(view.groups).flat():id==='switches'?switches:view.groups[id];
      if(id==='presence')presenceModule=append(panel,'p','ps-presence-anchor',signalText(view.presence)+' · '+zone.scope.anchor);
      showModuleHints(id);
      if(ref&&reloadZone&&['presence','lux','light','climate','mood'].includes(id))
        moduleHelpers(id);
      if(id==='mood'&&plan.musicRules.length){
        const player=group.some(x=>x.row.domain==='media_player');
        append(panel,'p','ps-z-meta','SoundCloud · In '+plan.musicRules.length+(plan.musicRules.length===1?' Automation vorgesehen.':' Automationen vorgesehen.')+
          (player?' Die aktuelle Wiedergabe steht beim Player.':' Keine lokale Wiedergabemeldung.'));
        if(view.moduleRoutes.some(link=>link.mediaVia==='controller'))
          append(panel,'small','ps-z-meta','Zentrale Steuerung und Freigabe prüfen, bevor du ein weiteres Musikskript einplanst.');
      }
      if(id==='mood'&&plan.lights.length&&ref&&reloadZone){
        if(!plan.scenes.length&&!zone.incomplete)append(panel,'small','ps-z-meta','Keine Szene direkt zugeordnet. Prüfe vorhandene Szenen und Labels oder erstelle eine Vorlage aus den Lichtwerten.');
        make(panel,'Lichtszene vorbereiten',()=>helpersOpen('scene'));
      }
      if(id==='mood'&&edit&&plan.lights.length&&view.groups.more.some(e=>e.row.domain==='script'))
        make(panel,'Licht mit Skript planen',b=>edit.open(null,b,plan.lights.length===1?plan.lights[0].row.entity_id:null));
      if(id==='mood'&&moodPanel){
        moodPanel.place(panel);
        append(panel,'small','ps-z-meta','Deine Auswahl gilt für diese Zonenansicht bis zur nächsten Aktualisierung.');
      }else if(id==='mood'&&group.some(x=>x.row.domain==='media_player'))
        make(panel,'Stimmung auswählen',()=>open('ps-profile','fieldset select'));
      if(edit&&['presence','lux'].includes(id))make(panel,'Präsenz- und Lichtregel planen',b=>edit.open(null,b));
      if(!group.length)append(panel,'p','ps-z-meta',({presence:'Keine weiteren Melder oder Timer zugeordnet.',lux:'Kein Helligkeitssensor zugeordnet.',mood:'Keine Szene und kein Player zugeordnet.'})[id]??'Keine passenden Geräte zugeordnet.');
      const collections=moduleCollections(zone,id,group);
      const related=collections?append(panel,'div','ps-related-slot'):null;
      if(collections)compactList(id,collections);
      else deviceList(append(panel,'div','ps-z-list'),id,group);
      if(id!=='more'){
        const members=new Set(group.map(x=>x.row));
        const affected=view.rules.filter(r=>id==='presence'&&(r.anchor||r.program.moduleRoles?.includes('presence'))||
          id==='mood'&&plan.moodRules.includes(r)||
          blueprintBindings(r).some(({role})=>moduleHints[id]?.some(([key])=>key===role))||
          r.refs.some(row=>members.has(row)));
        if(affected.length){
          const title='Zugehörige Automationen · '+affected.length;
          if(related){
            const box=append(related,'details','ps-control-set ps-linked-rules');
            const summary=append(box,'summary');
            append(summary,'strong','',title);
            const status=append(summary,'span','ps-set-count');
            linkedActivity=()=>{
              const n=affected.filter(r=>ruleSignal(r,recent)).length;
              status.textContent=[n?'HA-Start · '+n:'',summaryOf(affected)].filter(Boolean).join(' · ');
              status.hidden=!status.textContent;
            };
            renderRules(affected,null,null,box);
          }else{
            append(panel,'h4','',title);
            renderRules(affected);
          }
        }
      }
    }
    paint();if(move)visit(h);
    if(move&&(initialKind||entry))editor?.focus();
  }
  if(!ref&&['dashboards','communication'].includes(preferences.section))preferences.section='detail';
  section(preferences.section??'house');
  draw(preferences.module);
  draft=null;
  if(quick&&preferences.quickZone===key&&preferences.section!=='house')quick(true);
  else preferences.quickZone=null;
  const refresh=(starts,currentRuns=new Map())=>{runs=currentRuns;recent.clear();for(const [id,v] of starts)recent.set(id,v);paint();};
  refresh.readings=changes=>{
    if(!current()||!changes.size)return;
    updateWhy?.();
    let totals=false;
    for(const [z,{tile,presenceLabel,lampCount,luxLabel,roomLabel,groupStates}] of allCards){
      for(const report of groupStates)if(changes.has(report.member))report.update();
      const item=facts.get(z);
      const anchor=z.input.scopeAliasInput.presenceAnchor;
      if(anchor?.alias?.entity_id===z.scope.anchor&&changes.has(anchor.alias.member_id)){
        // The native anchor is not an ordinary, controllable member. Read its
        // accepted observation, not a local inference from motion or automation.
        const next=anchorState(z);
        if(item.presence!==next){
          item.presence=next;
          tile.dataset.presence=next??'unknown';
          presenceLabel.textContent=signalText(next);
          if(z===zone){
            if(fallbackPresence){
              fallbackPresence.dataset.presence=next??'unknown';
              fallbackPresence.textContent=z.title+' · '+signalText(next);
            }
            if(presenceField){
              presenceField.dataset.presence=next??'unknown';
              presenceField.textContent=signalText(next);
              deviceSymbol?.(presenceField,icon.presence);
            }
            if(presenceModule)presenceModule.textContent=signalText(next)+' · '+z.scope.anchor;
          }
          totals=true;
        }
      }
      if(luxLabel&&item.groups.lux.length===1&&changes.has(item.groups.lux[0].row.member_id)){
        item.lux=luxReading(item.groups.lux);
        luxLabel.textContent=item.lux??'Lux prüfen';
        if(z===zone)updateMetric(luxField,item.lux??'Helligkeit offen');
      }
      if(roomLabel&&item.groups.climate.some(({row})=>row.domain==='sensor'&&changes.has(row.member_id))){
        const room=roomSummary(z,house),text=room.join(' · ');
        if(roomLabel.textContent!==text)roomLabel.textContent=text;
        if(z===zone)room.forEach((value,i)=>updateMetric(roomFields[i],value));
      }
      if(!item.groups.light.some(({row})=>row.domain==='light'&&changes.has(row.member_id)))continue;
      const counts=lightCounts([{zone:z,entries:item.groups.light}]);
      Object.assign(item.lights,counts);
      lampCount.textContent=lightReportText(counts);
      totals=true;
      if(z===zone&&lightField){
        lightField.textContent=lightReportText(counts);
        deviceSymbol?.(lightField,icon.light);
      }
    }
    if(totals)showTotals(houseSummary(zones,facts));
    actions?.houseStateChanged?.();
    if(lightJump&&view.groups.light.some(e=>changes.has(e.row.member_id)))
      lightJump.hidden=!view.groups.light.some(quickIntent);
    const helpersChanged=[...changes.keys()].some(id=>zone.liveReports?.get(id)?.row.domain==='input_number');
    const timerChanged=[...changes.keys()].some(id=>zone.liveReports?.get(id)?.row.domain==='timer');
    const soundChanged=view.groups.mood.some(({row})=>row.domain==='media_player'&&changes.has(row.member_id));
    if(helpersChanged||timerChanged||soundChanged||view.groups.lux.some(({row})=>changes.has(row.member_id))){
      for(const parent of brainPath?[panel,brainPath.line]:[panel]){
        for(const el of parent.querySelectorAll('[data-live-caption]')){
          if(el.dataset.liveCaption?changes.has(el.dataset.liveCaption):helpersChanged)liveLabels.get(el)?.();
        }
      }
    }
    const changedGroups=new Set();
    for(const id of changes.keys()){
      quickLive.get(id)?.();
      const update=groupReadings.get(id)?.update;
      if(update)changedGroups.add(update);
    }
    for(const update of changedGroups)update();
    for(const card of host.querySelectorAll('[data-direct-member]'))
      if(changes.has(card.dataset.directMember))cardsLive.get(card)?.();
  };
  // Expose only the same bindings that the selected rule path can render.
  // The Brain never makes an editor from a caption or a nearby point.
  const boundHelpers=(id,revision)=>{
    const rule=view.rules.find(r=>r.id===id&&r.revision===revision);
    const graph=rule?.program?.graph;
    if(!current()||!graph)return [];
    const used=new Set(graph.nodes.flatMap(node=>stepLinks(zone,rule,node.node_id)));
    return rule.refs.filter(row=>used.has(row)&&view.helpers.has(row));
  };
  refresh.helpers=(id,revision)=>boundHelpers(id,revision).map(row=>({row,label:name(row)}));
  refresh.closeRulePath=closeRulePath;
  refresh.openRulePath=(id,revision,origin,edgeId=null)=>{
    if(!current()||!origin?.isConnected||!panel?.isConnected||!brain?.isConnected||brain.dataset.brainHeld!==undefined||origin.disabled)return false;
    const rule=brainLineRule(zone,view.rules,zone.scope,id,revision,edgeId);
    if(!rule)return false;
    if(!rule.program.graph&&!blueprintBindings(rule).length&&!rule.refs.some(row=>view.helpers.has(row)))return false;
    const full=brain.dataset.surface==='full';
    const slot=full?brain.querySelector('.ps-brain-3d__limit'):brain.dataset.surface==='segment'&&detail.querySelector('.ps-zone-segment');
    if(!slot?.isConnected||(!full&&slot.hidden))return false;
    if(brainPath?.rule===rule)closeRulePath();
    let line=badges.get(rule)?.line;
    if(!line){
      if(panel.querySelector('[data-dirty-helper="true"]'))return false;
      // Keep the selected module, its filter and expanded groups in place.
      // Build only the missing article with the regular renderer. Its return
      // slot stays visible after closing only if the user has a draft.
      const extra=append(panel,'details','ps-linked-rules');
      extra.hidden=true;
      append(extra,'summary','','Helferentwurf aus dem Brain · '+name(rule.row)+' · '+id);
      renderRules([rule],null,null,extra);
      const binding=badges.get(rule);
      binding.extra=extra;
      line=binding.line;
      paint();
    }
    const path=line?.querySelector('.ps-path');
    if(!path||!line.isConnected||!panel.contains(line)||line.dataset.rule!==id||!origin.isConnected)return false;
    closeRun?.();
    closeRulePath();
    const marker=doc.createElement('span');
    marker.hidden=true;
    line.before(marker);
    const extra=badges.get(rule)?.extra;
    if(extra)extra.hidden=true;
    const back=make(line,'Zurück zum Brain',()=>{
      if(brainPath?.back!==back)return;
      closeRulePath();
      if(origin.isConnected)visit(origin);
    });
    line.prepend(back);
    line.dataset.brainRulePath=id;
    if(full)slot.before(line);
    else slot.after(line);
    brainPath={line,marker,back,rule};
    path.open=true;
    const edge=edgeId&&Array.from(path.querySelectorAll('[data-edge-id]')).find(el=>el.dataset.edgeId===edgeId);
    const focus=edge||path.querySelector('summary');
    if(visit(focus)){
      // Keep the title and return button on screen without stealing focus
      // from an explicitly selected step further down a long graph.
      if(line.getBoundingClientRect&&focus.getBoundingClientRect&&
         focus.getBoundingClientRect().bottom-line.getBoundingClientRect().top<doc.defaultView.innerHeight-32)
        line.scrollIntoView({block:'start'});
      return true;
    }
    closeRulePath();
    return false;
  };
  refresh.openHelper=(id,revision,row,origin)=>{
    if(!origin.isConnected||!boundHelpers(id,revision).includes(row))return;
    closeRulePath();
    const find=()=>Array.from(panel.querySelectorAll('.ps-z-rule .ps-helper')).find(el=>
      el.dataset.ruleHelperId===row.entity_id&&el.closest('.ps-z-rule').dataset.rule===id);
    let editor=find();
    if(!editor){
      // A different filtered view can own an unfinished local edit.
      // Keep that editor mounted rather than rebuilding its panel.
      if(panel.querySelector('[data-dirty-helper="true"]')){
        const info=origin.parentElement;
        if(!info.querySelector('.ps-helper-busy'))
          append(info,'small','ps-helper-busy','Ein anderer Helfer hat einen offenen Entwurf. Prüfe ihn zuerst in der Zonensteuerung.');
        return;
      }
      draw('rules');
      editor=find();
    }
    if(!editor)return;
    editor.querySelector('[data-helper-return]')?.remove();
    const back=make(editor,'Zurück zum Brain',b=>{
      if(!origin.isConnected)return;
      if(visit(origin))b.remove();
    });
    back.dataset.helperReturn='';
    editor.querySelector('summary').after(back);
    editor.open=true;
    presentHere(editor,origin,editor.querySelector('summary'));
  };
  refresh.dock=dock;
  refresh.classic=openDetail;
  refresh.overview=overview;
  return refresh;
}
