import * as memberTools from './ha-member.mjs';
// A view over the same admitted rows used by the device cards and Brain.
// No registry requests, inferred membership or independent state cache.
import {catalogMatch,communicationDesk,isDerivedOrigin} from './ha-profile.mjs';
import {homeKitModule} from './ha-member.mjs';
import {brainMemberInfo,helperRoles,liveMetric,standardReview,zoneDeviceGroups,zoneModuleLinks,selectedLightRefs} from './ha-zone-data.mjs';
import {exchange} from './ha-actions.mjs';
import {bindZoneHelpers,moduleProposals,presenceLightDraft,reuseStatus,zoneSections} from './ha-zone-helpers.mjs';
import {ruleHelperChoices,helperAvailability} from './ha-rules.mjs';
import {mountMatterMap} from './ha-network-map.mjs';
import {roomProjection,acceptDashboardRoomStructure} from './ha-zone-data.mjs';
import {mountRoomPilot,roomPilotEnabled,roomPilotReady,roomPilotOffered,missingRoomPilotSelection} from './ha-room-pilot.mjs';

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

// A controller's input selectors prove a configured start permission, not a
// speaker or a running automation. Reuse the exact local graph/program rows,
// including the read-only presence anchor, even when other steps are partial.
export function soundCloudInputs(zone,view){
  const groups=new Map(),anchor=zone.input.scopeAliasInput.presenceAnchor?.alias;
  for(const rule of view.rules){
    if(!rule.program.moduleRoles?.includes('soundcloud')||
       brainLineRule(zone,view.rules,zone.scope,rule.id,rule.revision)!==rule)continue;
    const candidates=[...(rule.anchor&&anchor?[anchor]:[]),...rule.refs];
    const byId=new Map(candidates.map(row=>[row.member_id,row]));
    if(byId.size!==candidates.length)continue;
    for(const step of rule.program.moduleSteps??[]){
      if(step.mediaIntent!=='ein'||step.operation!=='script'||step.controllerIds?.length!==2||
         new Set(step.controllerIds).size!==2)continue;
      const rows=step.controllerIds.map(id=>byId.get(id));
      if(rows.some(row=>!row))continue;
      const source=rows.find(row=>row===anchor||row.domain==='binary_sensor');
      const gate=rows.find(row=>row.domain==='input_boolean');
      if(!source||!gate||!rule.samples.has(gate)||source!==anchor&&!rule.samples.has(source))continue;
      if(!groups.has(gate))groups.set(gate,[]);
      const entries=groups.get(gate);
      if(entries.some(entry=>entry.rule===rule&&entry.source===source))continue;
      const afterrun=rule.program.mediaAfterrun;
      entries.push({rule,source,afterrun:afterrun?.source===source&&afterrun.gate===gate&&
        rule.refs.includes(afterrun.timer)&&rule.refs.includes(afterrun.helper)&&
        view.helpers.has(afterrun.timer)&&view.helpers.has(afterrun.helper)?afterrun:null});
    }
  }
  return groups;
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
// Preserve the native occupancy observation. A grouped anchor that reports
// Off while its explicitly enumerated source reports are incomplete is not
// sufficient evidence that the whole zone is free. Never infer an operator,
// synthesize a replacement anchor, or use these display facts for a command.
export function presenceAttention(zone,view){
  const anchor=zone.input?.scopeAliasInput?.presenceAnchor,alias=anchor?.alias;
  const native=anchor?.record&&anchor.record.snapshot_id===zone.scope?.snapshot_id&&
    anchor.record.entity?.entity_id===zone.scope?.anchor?anchor.record.entity.state:null;
  const group=!!alias&&zone.platforms?.get(alias.member_id)==='group';
  const refs=group?zone.reuseReview?.anchorSources:null;
  const rows=zone.input?.deviceContent?.entity_metadata??[];
  const links=zone.input?.scopeAliasInput?.preparation?.registry_member_links??[];
  const sources=Array.isArray(refs)?refs.map(r=>{
    const row=rows.find(m=>m.member_id===r.member_id&&m.entity_id===r.entity_id&&m.snapshot_id===zone.scope.snapshot_id);
    const link=row&&links.find(m=>m.member_id===row.member_id&&m.entity_id===row.entity_id);
    const state=link?.stock_member?.id===r.entity_id?link.stock_member.state:null;
    return {ref:r,row,state};
  }):[];
  const complete=group&&Array.isArray(refs)&&refs.length>0&&sources.every(r=>!!r.row);
  const known=sources.filter(r=>binary(r.state));
  const unknown=sources.filter(r=>r.state==='unknown').length;
  const unavailable=sources.filter(r=>r.state==='unavailable').length;
  const missing=sources.length-known.length-unknown-unavailable;
  const inputOpen=group&&(!complete||known.length!==sources.length||sources.some(r=>r.state==='on')&&native==='off');
  // Genuine native On remains authoritative; raw source On alone does not
  // prove the configured group operator, timers or rule conditions.
  const actual=anchor?binary(native):view?.presence??null;
  const state=actual==='on'?'on':actual==='off'&&!inputOpen?'off':null;
  return {state,native,group,complete,sources,inputOpen,unknown,unavailable,missing,
    notice:state===null||inputOpen};
}
function presenceStateText(value){
  return value==='on'?'Ein':value==='off'?'Aus':value==='unknown'?'Unbekannt':
    value==='unavailable'?'Nicht verfügbar':'Keine bestätigte Meldung';
}
function presenceIssueText(report){
  const details=[];
  if(report.native!=='on'&&report.native!=='off')details.push('Anker: '+presenceStateText(report.native));
  if(report.unknown)details.push(report.unknown+' unbekannt');
  if(report.unavailable)details.push(report.unavailable+' nicht verfügbar');
  if(report.missing)details.push(report.missing+' ohne Meldung');
  if(report.group&&!report.complete)details.push('Quellenliste offen');
  if(report.group&&report.complete&&report.native==='off'&&report.sources.some(r=>r.state==='on'))details.push('Teilquelle Ein trotz Anker Aus');
  return (report.state===null?'Präsenz offen – prüfen':'Teilquellen prüfen')+(details.length?' · '+details.join(' · '):'');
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
  // A declared estimate/candidate is a diagnostic role, never automatically
  // a physical Lux source or ordinary presence input.
  const contextOnly=new Set(zone.programs.flatMap(p=>['estimate','candidate'].map(k=>p.lightBindings?.plan?.roles[k]?.row).filter(Boolean)));
  for(const row of input.deviceContent.entity_metadata){
    const link=source.get(row.member_id);
    if(row.snapshot_id!==scope.snapshot_id||link?.entity_id!==row.entity_id)continue;
    const value=link.stock_member;
    const entry={row,value,options:zone.sounds?.get(row.member_id),climateTarget:zone.climateTargets?.get(row.member_id)};
    if(row.domain==='media_player'){
      entry.mediaReport=()=>zone.mediaInfo.get(row.member_id)??null;
      entry.speaker=()=>zone.liveReports?.get(row.member_id)?.speaker?entry.mediaReport()??{}:null;
    }
    local.set(row,entry);
    if(row.domain==='automation')continue;
    const category=contextOnly.has(row)?'more':zone.aggregates?.get(row)?.kind==='presence'?'presence':group(row);
    groups[category].push(entry);
  }
  for(const p of zone.programs){
    const entry=local.get(p.row);
    // Scene membership is local to this snapshot. Keep the reverse link on
    // the display entry, never in the rule's own targets or Brain graph.
    if(entry&&p.row.domain==='scene'){
      const members=p.references.filter(r=>local.has(r)&&r!==p.row);
      entry.scene={row:p.row,members,partial:p.partial||members.length!==p.references.length,rules:[],callers:[],listeners:[]};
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
       graph.nodes.some(n=>n.member_id===row.member_id||n.member_ids?.includes(row.member_id))){
      scene.rules.push(rule.row);
      const steps=rule.program.moduleSteps??[];
      if(steps.some(s=>s.kind==='action'&&s.operation==='scene.turn_on'&&
          (s.primary===row.member_id||s.ids?.includes(row.member_id))))scene.callers.push(rule.row);
      if(graph.nodes.some(n=>n.kind==='trigger'&&(n.member_id===row.member_id||n.member_ids?.includes(row.member_id))))
        scene.listeners.push(rule.row);
    }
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
  if((entry.mediaReport?.()??speaker)?.transportBlocked===true)return null;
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
// A complete nominal-day partition from the owner-only time-policy preview.
// This drawing must not promote a proposal to observed temperature or execution.
export function checkedTemperatureProfile(raw,requested,currentTarget,effective){
  const c=raw?.control,rows=raw?.timeline,evidence=raw?.native_evidence;
  if(raw?.member_id!==requested?.member_id||raw?.entity_id!==requested?.entity_id||raw?.hypothetical!==true||
     raw?.persistent!==false||raw?.write_supported!==false||raw?.nominal_day_seconds!==86400||
     c?.mode!=='heat'||c.unit!==requested.unit||c.target!==currentTarget||
     ![c.min,c.max,c.step,c.target].every(Number.isFinite)||c.min>=c.max||c.step<=0||
     !Array.isArray(rows)||!rows.length||rows.length>48||evidence?.status!=='snapshot_partial'||evidence.all_writers_proven!==false)return null;
  const onGrid=v=>Number.isFinite(v)&&v>=c.min&&v<=c.max&&Math.abs((v-c.min)/c.step-Math.round((v-c.min)/c.step))<1e-8;
  const phases=['morgen','vormittag','mittag','nachmittag','tag','abend','nacht'];
  const minute=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(v)?v.split(':').reduce((n,t)=>n*60+Number(t),0)*(v.length===5?60:1):null;
  const inWindow=(from,to,n)=>from!==to&&(from<to?from<=n&&n<to:n>=from||n<to);
  const active=(w,n)=>!!w&&inWindow(minute(w.after),minute(w.before),n);
  if(!Array.isArray(effective)||effective.some(r=>!r||!phases.includes(r.phase)||minute(r.after)===null||minute(r.before)===null||minute(r.after)===minute(r.before)))return null;
  const expectedPhases=n=>[...new Set(effective.filter(w=>active(w,n)).map(w=>w.phase))].sort();
  const requiredEdges=new Set([0,86400,...effective.flatMap(w=>[minute(w.after),minute(w.before)]),...['manual','protection'].flatMap(k=>requested[k]?[minute(requested[k].after),minute(requested[k].before)]:[])]);
  let end=0;const actualEdges=new Set([0]);
  for(const s of rows){
    if(!s||s.start_second!==end||!Number.isInteger(s.end_second)||s.end_second<=end||s.end_second>86400||
       !Array.isArray(s.phases)||new Set(s.phases).size!==s.phases.length||s.phases.some(p=>!phases.includes(p))||
       typeof s.protected!=='boolean'||[s.profile_target,s.manual_target,s.hypothetical_target].some(v=>v!==null&&!onGrid(v)))return null;
    if(JSON.stringify([...s.phases].sort())!==JSON.stringify(expectedPhases(s.start_second))||
       JSON.stringify([...s.phases].sort())!==JSON.stringify(expectedPhases(s.end_second-1)))return null;
    actualEdges.add(s.end_second);
    const base=s.phases.length>1?'overlap':s.phases.length===0?'gap':Object.hasOwn(requested.targets,s.phases[0])?'target':'unset';
    const target=base==='target'?requested.targets[s.phases[0]]:null;
    const hand=active(requested.manual,end)?requested.manual.temperature:null,protect=active(requested.protection,end);
    if(s.base_status!==base||s.profile_target!==target||s.manual_target!==hand||s.protected!==protect||
       s.hypothetical_target!==(protect?null:hand??target)||
       active(requested.manual,s.end_second-1)!==(hand!==null)||active(requested.protection,s.end_second-1)!==protect)return null;
    end=s.end_second;
  }
  return end===86400&&[...requiredEdges].every(n=>actualEdges.has(n))?raw:null;
}

export function climateIntent(entry){
  if(entry?.row?.domain!=='climate'||!['heat','cool','auto'].includes(entry.value?.state)||
     !Number.isFinite(entry.climateTarget?.target)||!['°C','°F'].includes(entry.climateTarget?.unit))return null;
  return {title:'Solltemperatur in HA einstellen',action:'climate.set_temperature',
    parameters:{temperature:entry.climateTarget.target}};
}
export function volumeAvailable(entry){
  return entry?.row?.domain==='media_player'&&(entry.mediaReport?.()??entry.speaker?.())?.transportBlocked!==true&&['playing','paused','buffering'].includes(entry.value?.state)&&
    Number.isFinite(entry.options?.level)&&entry.options.level>=0&&entry.options.level<=1;
}
// Use the very same capability report on a non-Sonos entity. The Sonos
// coordinator guard is still applied by playerIntent. An alias/name, idle
// flag, or another player's features never authorises a local operation.
function trackIntent(entry,key,operation){
  if(!['paused','playing'].includes(entry.value?.state))return null;
  const report=entry.mediaReport?.()??entry.speaker?.();
  return report?.[key]===true?playerIntent(entry,operation):null;
}
export function playerControlsAvailable(entry){
  if(entry?.row?.domain!=='media_player')return false;
  const report=entry.mediaReport?.()??entry.speaker?.();
  return !!(entry.speaker?.()||volumeAvailable(entry)||report?.playlist||report?.sources?.length||
    trackIntent(entry,'previous','media_previous_track')||trackIntent(entry,'next','media_next_track'));
}
// A single transport and volume strip for detail, zone and both zoom levels.
// It owns no player state. A changed group must be seen before activation.
export function attachPlayerControls(host,entry,actions,current,name,part='volume'){
  if(entry?.row.domain!=='media_player'||!actions?.openQuick)return null;
  const doc=host.ownerDocument,box=doc.createElement('div'),bar=doc.createElement('div');
  box.className='ps-player-controls';bar.className='ps-tools';
  const groupNote=doc.createElement('small');
  groupNote.className='ps-z-meta';
  box.append(bar,groupNote);host.append(box);
  let volume=null,metadata=null,sourcesFold=null,sourcesList=null,lastSources='';
  const {row,value}=entry;
  const track=(key,operation)=>{
    const button=doc.createElement('button');
    button.type='button';button.dataset.directPart=part+'-'+key;
    bar.append(button);
    let drawn=null;
    const intent=()=>trackIntent(entry,key,operation);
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
    groupNote.textContent=entry.speaker?.()?(!group?'Gruppe offen · Transport nicht verfügbar':
      group.coordinator!==row.member_id?'Wiedergabe am Gruppenkoordinator steuern':''):'';
    groupNote.hidden=!groupNote.textContent;
    if(!volume&&volumeAvailable(entry))volume=attachVolume(box,entry,actions,current,name,part);
    else volume?.refresh();
    const report=entry.mediaReport?.()??entry.speaker?.();
    if(report?.playlist&&!metadata){
      metadata=doc.createElement('small');metadata.className='ps-z-meta';metadata.dataset.playerPlaylist='';box.append(metadata);
    }
    if(metadata){
      metadata.textContent=report?.playlist?'Gemeldete Playlist · '+report.playlist:'';
      metadata.hidden=!metadata.textContent;
    }
    const offered=report?.sources??[],serial=JSON.stringify([offered,report?.sourcesLimited===true]);
    if(offered.length&&!sourcesFold){
      sourcesFold=doc.createElement('details');sourcesList=doc.createElement('ul');
      sourcesFold.className='ps-entity-information';sourcesFold.dataset.playerSources='';
      const summary=doc.createElement('summary');summary.textContent='Gemeldete Quellen (nur ansehen)';
      sourcesFold.append(summary,sourcesList);box.append(sourcesFold);
    }
    if(sourcesFold){
      sourcesFold.hidden=!offered.length;
      if(serial!==lastSources){
        sourcesList.replaceChildren();
        for(const label of offered){
          const li=doc.createElement('li');li.textContent=label;sourcesList.append(li);
        }
        if(report?.sourcesLimited){const li=doc.createElement('li');li.textContent='Weitere gemeldete Quellen nicht dargestellt.';sourcesList.append(li);}
        lastSources=serial;
      }
    }
    box.hidden=bar.hidden&&groupNote.hidden&&(!volume||volume.box.hidden)&&(!metadata||metadata.hidden)&&(!sourcesFold||sourcesFold.hidden);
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

// Compare only the literal, local configuration projection already in this
// layout. This is not a consumer census, a live trace or a write admission.
export function climateReferenceChangeReview(zone,view,kind,choice){
  const comparison=zone?.climateAlternatives?.get(kind),prior=comparison?.configured;
  const declaration=zone?.input?.scopeAliasInput?.areaMeasurements?.declaration;
  const field=kind==='temperature'?'temperature_entity_id':kind==='humidity'?'humidity_entity_id':null;
  if(!field||!prior||!choice||!comparison.candidates.includes(choice)||prior.row===choice.row||
    declaration?.area_id!==comparison.area_id||declaration?.[field]!==prior.entity_id||
    !['zone_id','revision','snapshot_id'].every(k=>declaration.scope?.[k]===zone.scope[k])||
    !Array.isArray(view?.rules)||!Array.isArray(zone.programs))return null;
  const metadata=zone.input.deviceContent.entity_metadata;
  if(!Array.isArray(metadata)||![prior,choice].every(c=>metadata.includes(c.row)&&c.row.snapshot_id===zone.scope.snapshot_id&&
    c.row.entity_id===c.entity_id&&c.row.member_id===c.member_id&&c.row.domain==='sensor'&&
    c.row.device_class===kind&&c.unit===prior.unit))return null;
  const subjects=[{row:prior.row,side:'Bisher'},{row:choice.row,side:'Alternative'}];
  const found=[];let checked=0,partial=0,opaque=0;
  for(const rule of view.rules){
    if(brainLineRule(zone,view.rules,zone.scope,rule.id,rule.revision)!==rule)continue;
    const program=rule.program,graph=program.graph,steps=program.moduleSteps;
    if(!Array.isArray(rule.refs)||!Array.isArray(program.references))continue;
    checked++;
    const refs=subjects.filter(x=>rule.refs.includes(x.row)&&program.references.includes(x.row));
    const valid=graph&&Array.isArray(graph.nodes)&&graph.nodes.length>0&&Array.isArray(steps)&&steps.length===graph.nodes.length&&graph.nodes.every((node,i)=>{
      if(!node)return false;
      const step=steps[i],ids=node.member_ids??(node.member_id?[node.member_id]:[]);
      return node.node_id==='n'+i&&step?.kind===node.kind&&typeof step.operation==='string'&&
        Array.isArray(ids)&&Array.isArray(step.ids)&&new Set(ids).size===ids.length&&
        ids.length===step.ids.length&&ids.every((id,j)=>id===step.ids[j]);
    });
    if(!valid||rule.partial)partial++;
    if(!valid||rule.partial||steps.some(step=>step.operation==='template'||step.operation==='wait_template'||
      step.operation==='script'||step.operation.startsWith('script.')||step.operation.startsWith('scene.')||
      step.mediaIntent))opaque++;
    if(!refs.length)continue;
    const matches=[];
    for(const subject of refs){
      let linked=false;
      if(valid)for(const [i,node] of graph.nodes.entries()){
        const step=steps[i];
        if(!step.ids.includes(subject.row.member_id)||!stepLinks(zone,rule,node.node_id).includes(subject.row))continue;
        linked=true;
        const direct=['trigger','condition'].includes(step.kind)&&['state','numeric_state'].includes(step.operation)&&
          step.primary===subject.row.member_id;
        matches.push({side:subject.side,entity_id:subject.row.entity_id,step:i+1,node_id:node.node_id,
          kind:step.kind,operation:step.operation,direct});
      }
      if(!linked)matches.push({side:subject.side,entity_id:subject.row.entity_id,step:null,direct:false});
    }
    found.push({rule,matches});
  }
  return {found,checked,total:view.rules.length,partial,opaque,
    scripts:zone.programs.filter(p=>p.row?.domain==='script').length,
    scenes:zone.programs.filter(p=>p.row?.domain==='scene').length,
    consumer_status:checked?'partial':'unknown',write_supported:false};
}

// Describe the same read-only configured steps, not a second end rule.
// A timer and switch in the same rule do not prove which alternative ran,
// which branch reached the command, or whether the helper changed state.
export function configuredEndExcerpt(zone,rules,rule){
  const {graph,moduleSteps}=rule?.program??{};
  if(!graph||!Array.isArray(moduleSteps)||moduleSteps.length!==graph.nodes.length||
     !moduleSteps.some(s=>s?.kind==='trigger'&&s.operation==='timer.finished')||
     !moduleSteps.some(s=>s?.kind==='action'&&s.operation==='input_boolean.turn_off')||
     brainLineRule(zone,rules,zone.scope,rule.id,rule.revision)!==rule)return null;
  const entries=[];
  for(const [i,node] of graph.nodes.entries()){
    const step=moduleSteps[i],ids=node.member_ids??(node.member_id?[node.member_id]:[]);
    if(node.node_id!=='n'+i||step?.kind!==node.kind||typeof step.operation!=='string'||
       !Array.isArray(ids)||!Array.isArray(step.ids)||
       ids.length!==step.ids.length||ids.some((id,j)=>id!==step.ids[j]))return null;
    const endpoint=(step.kind==='trigger'&&step.operation==='timer.finished')||
      (step.kind==='action'&&step.operation==='input_boolean.turn_off');
    const rows=endpoint&&ids.length===1?stepLinks(zone,rule,node.node_id):[];
    const exact=ids.length===1&&rows.length===1&&rows[0].member_id===ids[0]&&step.primary===ids[0]?
      rows[0]:null;
    entries.push({i:i+1,step,exact});
  }
  const sources=entries.filter(e=>e.step.kind==='trigger');
  const timers=sources.filter(e=>e.step.operation==='timer.finished'&&e.exact?.domain==='timer'&&
    e.exact.entity_id.startsWith('timer.'));
  const helpers=entries.filter(e=>e.step.kind==='action'&&e.step.operation==='input_boolean.turn_off'&&
    e.exact?.domain==='input_boolean'&&e.exact.entity_id.startsWith('input_boolean.'));
  if(!timers.length||sources.length<2||!helpers.length)return null;
  const triggerText=new Map([['time_pattern','Periodische Prüfung · Intervall offen'],
    ['homeassistant','HA-Lebenszyklus · Ereignis offen'],['event','HA-Ereignis · Art offen']]);
  return {
    sources:sources.map(e=>({position:e.i,
      ...(Number.isSafeInteger(e.step.triggerPosition)&&e.step.triggerPosition>e.i?{haPosition:e.step.triggerPosition}:{}),
      text:timers.includes(e)?
      'Timerablauf vorgesehen · '+e.exact.entity_id:
      e.step.operation==='timer.finished'?'Timer-Auslöser · Zuordnung offen':
        triggerText.get(e.step.operation)??stepCaption(e.step.operation)})),
    helpers:helpers.map(e=>({position:e.i,entity:e.exact.entity_id})),
    open:[
      [entries.some(e=>e.step.kind==='condition'),'Bedingungserfüllung'],
      [entries.some(e=>e.step.kind==='action'&&['choose','if'].includes(e.step.operation)),'Zweigwahl'],
      [entries.some(e=>e.step.operation==='template'||e.step.operation==='wait_template'),'Vorlagenauswertung'],
      [entries.some(e=>e.step.kind==='action'&&(e.step.operation==='script'||e.step.operation.startsWith('script.'))),'Skriptwirkung'],
      [entries.some(e=>e.step.kind==='action'&&['delay','wait_template','wait_for_trigger'].includes(e.step.operation)),'Wartephase'],
      [entries.some(e=>e.step.kind==='action'&&e.step.operation==='repeat'),'Wiederholungsablauf']
    ].filter(([present])=>present).map(([,label])=>label)
  };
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
      const report=reports.get(id)??{states:new Set(),kinds:new Set(),unresolved:false};
      report.states.add(binary(value.state));
      const kind=zone.platforms?.get(id)==='group'?'group':zone.lightKinds?.get(id)??'unknown';
      report.kinds.add(['leaf','group','virtual','unknown'].includes(kind)?kind:'unknown');
      if(kind==='group'){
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
    const kind=report.kinds.size===1?[...report.kinds][0]:'unknown';
    if(kind==='group'){
      counts.groups++;
      if(state===null)counts.groupMissing++;
      if(report.unresolved)counts.unresolvedGroups++;
      continue;
    }
    if(kind==='virtual'){
      counts.virtual=(counts.virtual??0)+1;continue;
    }
    if(kind!=='leaf'){
      counts.unclassified=(counts.unclassified??0)+1;counts.incomplete=true;continue;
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
    const assessed=presenceAttention(z,value).state;
    if(assessed==='on')present++;
    else if(assessed!=='off')unknown++;
  }
  const c=lightCounts(zones.map(zone=>({zone,entries:facts.get(zone).groups.light})));
  return {present,unknown,lights:c.on,off:c.off,missing:c.unknown,groups:c.groups,
    groupMissing:c.groupMissing,unresolvedGroups:c.unresolvedGroups,incomplete:c.incomplete,
    ...(c.virtual?{virtual:c.virtual}:{}),...(c.unclassified?{unclassified:c.unclassified}:{}),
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
// Formatting only: no age/dispersion quality cutoff. The report span is
// the exact native model input timestamp range, not a sensor sample-time proof.
function airDuration(us){
  const seconds=Math.floor(us/1000000),fraction=us%1000000;
  if(0<us&&us<1000000)return (us/1000).toLocaleString('de-DE',{maximumFractionDigits:3})+' ms';
  const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=seconds%60+fraction/1000000;
  const parts=[...(h?[h+' h']:[]),...(m?[m+' min']:[])];
  if(s||!parts.length)parts.push(s.toLocaleString('de-DE',{maximumFractionDigits:6})+' s');
  return parts.join(' ');
}
function airSummary(zone){
  const r=zone.air,now=Date.now();
  if(!r||now<r.read||now>=r.expiry)return {caption:'Kein Lüftungshinweis',
    detail:'Kein aktueller, eindeutig zugeordneter HA-Luftvergleich. Das sagt nichts über den Lüftungsbedarf aus.'};
  const clock=t=>new Date(t).toISOString().replace('T',' ').replace('Z',' UTC');
  const difference=r.pp.toLocaleString('de-DE',{maximumFractionDigits:2});
  // Age at the observed snapshot, not an implied continuously updating timer.
  const ageSeconds=(r.read-r.source)/1000;
  const age=ageSeconds>=60?Math.round(ageSeconds/60)+' min':Math.round(ageSeconds)+' s';
  const known=Number.isSafeInteger(r.spanUs)&&Number.isFinite(r.latest);
  const span=known?airDuration(r.spanUs):'offen';
  return {caption:'HA-Modell: außen wäre '+r.effect+' · Quellspanne '+span+
      ' · älteste ca. '+age+' vor Abruf',refreshIn:r.expiry-now,
    detail:'HA-Modell gemeldet: '+clock(r.observed)+'. PilotSuite-Abruf: '+clock(r.read)+
      '. Laut HA bei gleicher Raumtemperatur '+difference+' Prozentpunkte '+r.effect+
      '. Vier Quellmeldungen eigener Messstellen, nicht der Zonenmittelwert. '+
      'Älteste Quellenmeldung: '+clock(r.source)+'. '+
      (known?'Jüngste Quellenmeldung: '+clock(r.latest)+'. Zeitspanne: '+span+'. '+
        (r.spanUs!==(r.latest-r.source)*1000?'Zeitstempel in Millisekunden, Spanne aus genaueren Originalmeldungen. ':''):
        'Jüngste Quellenmeldung und Zeitspanne nicht belegt. ')+
      'Meldezeiten beweisen keine zeitgleichen Messungen. Aktuelle Wirkung offen. Kein Urteil über Kühlung oder Lüftungsbedarf.'};
}

// Compact navigation uses observations already admitted by the same module.
// It neither enables a controller nor infers a room value from thermostats.
function topicSummaries(zone,view,house,timer,air){
  const occupancy=presenceAttention(zone,view).state;
  const c=view.lights,n=c.on+c.off+c.unknown,uncertain=c.unknown||c.unclassified||c.incomplete||c.unresolvedGroups;
  const light=uncertain?(c.on?'Mind. '+c.on+' an':'Anzahl offen'):
    n?c.on+' von '+n+' an':'Kein Einzellicht';
  const caveats=[c.groups?c.groups+(c.groups===1?' Gruppe':' Gruppen'):'',
    c.virtual?c.virtual+' virtuell':''].filter(Boolean).join(' · ');
  const room=areaReadings(zone,house);
  const local=(kind,missing)=>{
    const a=room.find(x=>x.kind===kind);
    return a?.available?a.text:missing;
  };
  const media=view.groups.mood.filter(e=>e.row.domain==='media_player');
  const playing=media.filter(e=>e.value.state==='playing');
  const source=playing.length===1?zone.mediaInfo?.get(playing[0].row.member_id):null;
  const playback=playing.length?playing.length===1?'Spielt':playing.length+' spielen':
    !media.length?'Kein Player':media.some(e=>e.value.state==='buffering')?'Lädt':
    !media.every(e=>['on','off','paused','idle','standby'].includes(e.value.state))?'Status offen':
    media.some(e=>e.value.state==='paused')?'Pausiert':'Keine Wiedergabe';
  const gates=[...soundCloudInputs(zone,view)].map(([row,entries])=>{
    const states=new Set(entries.map(e=>binary(e.rule.samples.get(row)?.state)));
    return states.size===1?[...states][0]:null;
  });
  const permission=gates.length?(gates.every(x=>x==='on')?'an':gates.every(x=>x==='off')?'aus':
    gates.some(x=>x==null)?'offen':'gemischt'):null;
  const thermostats=view.groups.climate.filter(e=>e.row.domain==='climate');
  const targets=thermostats.filter(climateIntent);
  const values=targets.slice(0,2).map(e=>e.climateTarget.target+' '+e.climateTarget.unit);
  const more=targets.length>2?' +'+(targets.length-2):'';
  const targetText=targets.length?'Soll (Abruf): '+values.join(' / ')+more+
    (thermostats.length>targets.length?' · weitere offen':''):'Sollwert offen';
  return new Map([
    ['presence',[occupancy==='on'?'Belegt':occupancy==='off'?'Frei gemeldet':'Präsenz offen',timer]],
    ['light',[light,view.lux??'Raumlux offen',caveats?'Separat: '+caveats:'']],
    ['mood',[playback,source?.title??source?.source??'',permission?'SoundCloud-Start: '+permission:'']],
    ['climate',[local('temperature','Temp. offen')+' · '+local('humidity','Feuchte offen'),targetText,air]]
  ]);
}

// Bind the timer to a specific presence-driven helper, not to the first
// running timer in the zone. This proves a configured relationship only;
// neither the timer nor its deadline ever controls the occupancy indication.
function topicTimer(zone,view,zones){
  if(zone.incomplete)return null;
  const routes=view.moduleRoutes,anchor=zone.input.scopeAliasInput.presenceAnchor?.alias;
  const direct=r=>r.enabled===true&&!r.partial&&r.targets.length===1&&r.sources.length===1&&
    r.triggerSteps?.length===1&&r.triggerSteps[0].sources.length===1&&
    r.triggerSteps[0].sources[0]===r.sources[0];
  const presence=r=>direct(r)&&r.from==='presence'&&r.triggerSteps[0].operation==='state'&&
    (r.sources[0]===anchor||zone.reuseReview?.anchorSources?.some(s=>
      s.member_id===r.sources[0].member_id&&s.entity_id===r.sources[0].entity_id));
  const starts=routes.filter(r=>presence(r)&&r.operation==='timer.start'&&r.triggerSteps[0].transition?.to);
  const sets=routes.filter(r=>presence(r)&&r.operation==='input_boolean.turn_on'&&r.triggerSteps[0].transition?.to==='on');
  if(!starts.length||!sets.length)return null;
  const gates=soundCloudInputs(zone,view);
  const pairs=[];
  for(const end of routes){
    if(!direct(end)||end.from!=='timer'||end.operation!=='input_boolean.turn_off'||
       end.triggerSteps[0].operation!=='timer.finished')continue;
    const timer=end.sources[0],helper=end.targets[0];
    const start=starts.filter(s=>s.targets[0]===timer);
    if(start.length!==1||!sets.some(s=>s.targets[0]===helper&&s.sources[0]===start[0].sources[0]))continue;
    if(gates.has(helper)||zones.some(z=>z!==zone&&z.input.deviceContent.entity_metadata.some(r=>
         r.member_id===timer.member_id||r.member_id===helper.member_id))||
       routes.some(r=>r!==start[0]&&r.operation==='timer.start'&&r.targets.includes(timer))||
       view.rules.some(r=>r.program.mediaAfterrun?.timer===timer||r.controllerInputs.has(helper)))continue;
    pairs.push({timer,helper});
  }
  return pairs.length===1?pairs[0]:null;
}
function timerSummary(zone,view,binding){
  if(view.presence!=='on')return {};
  const fact=binding&&view.groups.light.find(e=>e.row===binding.helper)?.value.state==='on'&&
    zone.timerFacts?.get(binding.timer);
  if(!fact)return {text:'Timer offen'};
  if(fact.state==='paused')return {text:'Timer pausiert'};
  if(fact.state==='idle')return {text:'Timer inaktiv'};
  const ms=fact.deadline-Date.now();
  if(!(ms>0))return {text:'Frist verstrichen'};
  return {text:'Helfertimer: ca. '+Math.ceil(ms/60000)+' min',refreshIn:(ms-1)%60000+1};
}

// The zone header and the climate setup use the same validated HA area
// readings. Neither a unit, a device class nor a thermostat selects a sensor.
function areaReadings(zone,house){
  const area=house?.zones.find(z=>z.zone_id===zone.scope.zone_id&&z.revision===zone.scope.revision)?.area_measurements;
  if(!area||house.snapshot_id!==zone.scope.snapshot_id||
     !['zone_id','revision','snapshot_id'].every(k=>area.scope?.[k]===zone.scope[k]))return [];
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
    const available=status==='consistent_supplied'&&initial?.snapshot_id===house.snapshot_id&&
      initial.id===b.report_member_id&&(value?.unit===unit||type==='temperature'&&value?.unit==='°F');
    values.push({kind:type==='temperature'?'temperature':'humidity',binding:b,available,
      text:available?value.state+' '+value.unit:type==='temperature'?'Temperatur offen':'Feuchte offen'});
  }
  return values;
}
export function roomSummary(zone,house){
  return areaReadings(zone,house).map(r=>r.text);
}
function climateReferences(zone,view,house){
  const refs=new Map();
  for(const item of areaReadings(zone,house)){
    const {kind,binding:b}=item;
    const matches=view.groups.climate.filter(({row:r})=>r.entity_id===b.entity_id||r.member_id===b.report_member_id);
    const row=matches[0]?.row;
    if(matches.length===1&&row.domain==='sensor'&&row.snapshot_id===zone.scope.snapshot_id&&
       row.device_class===kind&&row.entity_id===b.entity_id&&row.member_id===b.report_member_id&&
       row.member_id==='registry:'+b.reporter_metadata?.registry_id)refs.set(kind,{row,...item});
  }
  return refs;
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
  if(!exact(run,['start','outcome','trigger','check','actions',...(body.timer_details===true?['timer_calls']:[])]))return null;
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
  if(body.timer_details===true){
    const calls=run.timer_calls;
    if(lightId||!Array.isArray(calls)||calls.length>8)return null;
    const matches=zone.programs.filter(p=>p.row.entity_id===body.entity_id&&p.startRevision===body.revision);
    if(matches.length!==1)return null;
    const program=matches[0],shown=new Set();
    for(const c of calls){
      if(!exact(c,['entity','operation','argument','seconds'])||!/^timer\.[a-z0-9_]{1,192}$/.test(c.entity)||
         !['timer.start','timer.change'].includes(c.operation)||!['recorded','unresolved','not_explicit'].includes(c.argument)||
         (c.argument==='recorded'?(!Number.isSafeInteger(c.seconds)||Math.abs(c.seconds)>2147483647||c.operation==='timer.start'&&c.seconds<0):c.seconds!==null)||
         c.operation==='timer.change'&&c.argument==='not_explicit')return null;
      const rows=zone.input.deviceContent.entity_metadata.filter(x=>x.entity_id===c.entity);
      if(rows.length!==1||rows[0].domain!=='timer'||rows[0].snapshot_id!==zone.scope.snapshot_id||!program.references?.includes(rows[0])||!local(c.entity))return null;
      const description=c.operation==='timer.start'?'Startwert im protokollierten Befehl':'Änderungsbetrag im protokollierten Befehl (Delta)';
      parts.push(local(c.entity)+' · '+description+' · '+(c.argument==='recorded'?(c.operation==='timer.change'&&c.seconds>0?'+':'')+c.seconds+' s':
        c.argument==='not_explicit'?'keine explizite Dauer':'Zahlenwert nicht eindeutig belegt'));
      if(!shown.has(c.entity)){
        const timer=rows[0],roles=(program.adaptiveParameters??[]).filter(r=>r.timer===timer);
        if(roles.length)parts.push('Konfigurierte Makroargumente: '+roles.map(r=>r.role==='basisnachlauf'?'Basis':'Maximum').join(' / ')+'. Kein berechneter Makroverlauf belegt');
        else parts.push('Keine eindeutige adaptive Rollenbindung belegt');
        const fact=zone.timerFacts?.get(timer);
        if(Number.isFinite(fact?.deadline)&&Number.isFinite(new Date(fact.deadline).getTime()))parts.push('Davon unabhängig aktuell gemeldetes Timerende '+new Date(fact.deadline).toISOString()+' (UTC)');
        else if(fact?.state==='paused'||fact?.state==='idle')parts.push('Davon unabhängig aktuell '+(fact.state==='paused'?'pausiert':'inaktiv')+' gemeldet');
        else parts.push('Aktuelle native Timerfrist offen');
        shown.add(c.entity);
      }
    }
    if(!calls.length)parts.push('Kein eindeutiger lokaler Start- oder Änderungswert im Lauf-Ausschnitt belegt');
    parts.push('Timerbefehle sind ein Ausschnitt: Start und Delta werden nicht addiert, aktuelle Frist nicht diesem Lauf zugerechnet. Tatsächlicher Gesamtverlauf und Ursache offen');
  }
  if(lightId&&commands.length)return {text:parts.join('. ')+'.',highlight:commands.join('. ')+'.'};
  if(lightId)parts.push('Im Ausschnitt ist kein Befehl für dieses Licht belegt');
  if(commands.length)parts.push(...commands,runEffect);
  return {text:parts.join('. ')+(commands.length?'':'.')};
}

// Review must return exactly the same server-admitted configured path.
// Never reinterpret an active deadline or an unknown value as idle duration.
export function fixedTimerReviewMatches(reply,path){
  const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
  const fields=['zone_id','label_id','revision','source','timer','branches','timer_state',
    'idle_duration_seconds','status','all_writers_proven','write_supported'];
  const b=reply?.path;
  const ref=(a,c)=>exact(a,['entity_id','member_id'])&&exact(c,['entity_id','member_id'])&&
    a.entity_id===c.entity_id&&a.member_id===c.member_id;
  return exact(reply,['status','zone_id','label_id','path'])&&reply.status==='fixed_timer_review'&&
    reply.zone_id===path?.zone_id&&reply.label_id===path?.label_id&&exact(path,fields)&&exact(b,fields)&&
    path.status==='configured_partial'&&path.all_writers_proven===false&&path.write_supported===false&&
    /^[a-f0-9]{64}$/.test(path.revision)&&['idle','active','paused','unknown','unavailable'].includes(path.timer_state)&&
    (path.idle_duration_seconds===null||path.timer_state==='idle'&&Number.isSafeInteger(path.idle_duration_seconds)&&
      path.idle_duration_seconds>0&&path.idle_duration_seconds<=2147483647)&&
    fields.filter(k=>!['source','timer','branches'].includes(k)).every(k=>b[k]===path[k])&&
    ref(b.source,path.source)&&ref(b.timer,path.timer)&&
    exact(b.branches,['on','off'])&&exact(path.branches,['on','off'])&&
    b.branches.on==='timer.cancel'&&b.branches.off==='timer.start'&&
    path.branches.on===b.branches.on&&path.branches.off===b.branches.off;
}

const healthTitles={report_unavailable:'HA meldet nicht verfügbar',report_unknown:'Meldung unklar',report_conflict:'Meldungsdaten widersprüchlich'};
const healthRelevanceText={configured_reference:'Konfigurierte Referenz',configured_path:'Konfigurierter Regelpfad',inventory_only:'Inventurhinweis · funktionaler Bezug nicht belegt'};
const healthSurfaceTitles={house:'Haus',zone:'Zone',brain:'Brain',segment:'Brain-Segment'};
const healthScopeEqual=(a,b)=>a===b||!!a&&!!b&&['zone_id','revision','snapshot_id'].every(k=>a[k]===b[k]);
const healthTimeText=t=>t?new Date(t).toLocaleString('de-DE'):'Zeit nicht belegt';
// Explain the very same current, verified native witnesses already used by
// Brain spokes. Group identical shared witnesses only for presentation; do
// not concatenate different rules, infer conditions or classify incidents.
export function healthObservedChains(zones,facts,scope=null){
  const found=new Map();
  for(const z of zones){
    if(scope&&!healthScopeEqual(z.scope,scope))continue;
    const local=facts.get(z);
    if(!local)continue;
    for(const rule of local.rules){
      if(brainLineRule(z,local.rules,z.scope,rule.id,rule.revision)!==rule)continue;
      for(const effect of rule.activeEffects??[]){
        const witness=effect.evidence;
        if(!witness||effect.program!==rule.program||!rule.refs.includes(effect.target)||
           !z.input.deviceContent.entity_metadata.includes(effect.target)||
           rule.samples.get(effect.target)?.state!==witness.state)continue;
        // The verifier already rejects contradictory claims for this exact
        // target across zones. Its witness key excludes only zone identity.
        const prior=found.get(witness.key);
        if(prior){prior.zones.push(z.title);continue;}
        found.set(witness.key,{witness,rule:rule.id,target:effect.target.entity_id,zones:[z.title]});
      }
    }
  }
  return [...found.values()];
}
// One passive detail renderer for all four surfaces. No alternate diagnostic
// algorithm: use only the already bound report kind, time and entity rows.
export function mountHealthPanel(parent,health,{surface='zone',scope=null,current=()=>true,visit,localMember,configuredLinks,observedChains}={}){
  if(!parent||!health)return null;
  const doc=parent.ownerDocument;
  const el=(host,tag,text='',cls='')=>{
    const n=doc.createElement(tag);if(cls)n.className=cls;n.textContent=text;host.append(n);return n;
  };
  const button=(host,text,fn)=>{
    const b=el(host,'button',text);b.type='button';b.onclick=()=>{if(current()&&b.isConnected)fn(b);};return b;
  };
  const fold=el(parent,'details','','ps-health');fold.dataset.healthSurface=surface;
  fold.setAttribute('aria-label','Health · '+(healthSurfaceTitles[surface]??'Zonenansicht'));
  const title=el(fold,'summary','Health');
  const body=el(fold,'div','','ps-health-body');
  const coverage=el(body,'p','','ps-health-coverage');
  // House/System only. A compact disclosure is not a second topology
  // renderer or new device-card path; it uses the one qualified projection.
  const matter=surface==='house'&&health.matterMap||null;
  const matterFold=matter?el(body,'details','','ps-health-matter-fold'):null;
  const matterTitle=matterFold&&el(matterFold,'summary','Matter · Inventur und Originalkarte');
  const matterHost=matterFold&&el(matterFold,'div');
  let matterRetired=false;
  const matterCurrent=()=>current()&&health.scope_valid&&!health.retired&&health.matterMap===matter;
  if(matterHost)mountMatterMap(matterHost,matter,{current:matterCurrent});
  // Current positive observation is separate from the dated H01 notices.
  // Existing Brain witnesses are neither incident IDs nor health scores.
  const flowFold=typeof observedChains==='function'?el(body,'details','','ps-health-flow'):null;
  const flowTitle=flowFold&&el(flowFold,'summary','Belegte HA-Wirkungsketten');
  const flowBody=flowFold&&el(flowFold,'div');
  let flowSignature=null;
  const list=el(body,'div','','ps-health-list');
  const detail=el(body,'section','','ps-health-detail');detail.hidden=true;
  const issueButtons=new Map();
  let activeScope=scope,active=null,origin=null,detailState=null,action=null;
  const selectedZone=()=>activeScope?.zone_id??null;
  const visible=()=>health.incidents.filter(i=>!selectedZone()||
    i.bindings.some(b=>healthScopeEqual(b.zone.scope,activeScope)));
  const tally=()=>selectedZone()&&healthScopeEqual(health.scopeMap.get(selectedZone())?.scope,activeScope)?health.zones.get(selectedZone()):selectedZone()?null:health.summary;
  const canFocus=n=>current()&&n?.isConnected&&!n.hidden;
  function focus(n){
    if(!canFocus(n))return false;
    if(visit)return visit(n)!==false;
    n.focus?.({preventScroll:true});n.scrollIntoView?.({block:'nearest'});return true;
  }
  function status(i){
    return health.retired?'Alter Abrufstand · Ereignisabgleich nicht vollständig. Aktuelle Meldung offen.':
      health.stale.has(i.incident_id)?'Neuere Meldung übernommen · dieser Befund gilt nur dem früheren Abruf. Aktuelle Bewertung offen.':
      'HA-Zustandsmeldung beim Abruf · keine bestätigte Gerätefunktion.';
  }
  function refresh(){
    if(!current())return;
    const t=tally(),n=t?.incident_count??0;
    title.textContent='Health · '+(!health.scope_valid||!t?'Abdeckung offen':
      health.retired?'alter Abrufstand':!health.stream_valid?'Ereignisabgleich offen':
      n?t.functional_notice_count+' mit Konfigurationsbezug · '+t.inventory_notice_count+' Inventurhinweise':'keine Meldungshinweise beim Abruf');
    const parts=[];
    if(!health.scope_valid||!t)parts.push('Keine eindeutig zugeordnete Health-Abdeckung. Keine Aussage über fehlende oder fehlerfreie Geräte.');
    else{
      parts.push('Stand beim Abruf: '+healthTimeText(health.as_of)+'.');
      if(!health.stream_valid||health.retired)parts.push('Ereignisabgleich nicht vollständig aktuell. Keine aktuelle Funktionsdiagnose.');
      parts.push(t.counts.total+' HA-Entitäten · '+t.device_count+' zugeordnete Geräte · '+t.counts.reported+' Meldung vorhanden · '+
        t.counts.unavailable+' nicht verfügbar · '+t.counts.unknown+' unklar · '+t.counts.conflict+' widersprüchlich.');
      parts.push('Meldungshinweise beim Abruf: '+t.functional_notice_count+' mit belegtem Konfigurationsbezug; '+t.inventory_notice_count+
        ' weitere Inventurhinweise ohne belegten funktionalen Bezug im geprüften Ausschnitt. Weder ein Konfigurationsbezug noch ein Inventurhinweis beweist einen Funktionsausfall.');
      const shown=visible().length;
      if(n>shown||t.detail_truncated||t.detail_count!==shown)parts.push('Meldungshinweise insgesamt: '+n+'; '+shown+' Details in dieser Ansicht auflösbar. Weitere Details können fehlen.');
      if(health.stream_valid&&!health.retired&&!n)parts.push('Keine solchen Meldungsauffälligkeiten im geprüften Ausschnitt. Kein Nachweis fehlerfreier Funktion.');
    }
    parts.push('Nur logische Zonen-/Entitätszuordnung. Kein Netzscan, keine bestätigte Ursache. Aus ist eine Zustandsmeldung, kein fehlendes Tastensignal.');
    coverage.textContent=parts.join(' ');
    if(flowBody){
      const available=health.scope_valid&&health.stream_valid&&!health.retired&&!!t;
      const chains=available?observedChains(activeScope):[];
      const visible=chains.slice(0,12);
      const signature=JSON.stringify([available,chains.length,visible.map(c=>[c.witness.key,c.zones])]);
      if(signature!==flowSignature){
        flowSignature=signature;
        flowTitle.textContent='Belegte HA-Wirkungsketten · '+(available?chains.length+' aktuell gehalten':'Abdeckung offen');
        flowBody.replaceChildren();
        el(flowBody,'p','Nur vollständig zugeordnete HA-Ereignisse mit weiterhin bestätigtem Zielzustand; kein physischer Tastendruck, keine Bedienabsicht und kein Fehler aus einer AUS-Meldung oder einer fehlenden Kette ableitbar.');
        if(!available)el(flowBody,'p','Aktuell keine verlässlich zugeordnete Wirkungsbeobachtung aus diesem Abruf.');
        else if(!chains.length)el(flowBody,'p','Keine derzeit durchgängig belegte HA-Wirkungskette. Das ist kein Nachweis fehlender Funktion.');
        for(const {witness:w,rule,target,zones} of visible){
          const item=el(flowBody,'div','','ps-health-flow-item');
          el(item,'strong',target+' · '+zones.join(', '));
          const path=el(item,'ol','','ps-health-evidence');
          el(path,'li','Eingang · '+w.source_entity_id+' · HA meldete aus → an · '+healthTimeText(w.source_at));
          el(path,'li','Regel · '+rule+' · zugehöriger HA-Start beobachtet');
          el(path,'li','Aktion · '+w.operation+' · zugeordneter Einzelziel-Aufruf beobachtet');
          el(path,'li','Ziel · '+target+' · Zustandswechsel bestätigt: '+w.state+' · '+healthTimeText(w.observed_at)+
            ' · zuletzt bestätigt '+healthTimeText(w.current_at));
          el(item,'small','Regelstart und Aufruf sind zugeordnet; deren Einzelzeitpunkte werden in diesem Beleg nicht übertragen. Weitere Zweige und Wirkung außerhalb des Zielzustands bleiben offen.');
        }
        if(chains.length>visible.length)el(flowBody,'p','Weitere '+(chains.length-visible.length)+' aktuell belegte Ketten in diesem Ausschnitt.');
      }
    }
    if(matterHost&&!matterCurrent()&&!matterRetired){
      const hadFocus=matterFold.contains?.(doc.activeElement);
      matterRetired=true;
      matterHost.replaceChildren();
      el(matterHost,'p','Matter-Abrufstand nicht mehr bestätigt. Keine gültige Originalkartenfreigabe aus diesem Abruf. Bei Bedarf „Zonen aktualisieren“.');
      if(hadFocus)focus(matterTitle);
    }
    for(const i of visible()){
      const b=issueButtons.get(i.incident_id);
      if(!b)continue;
      const title=healthTitles[i.kind];
      const related=i.bindings.find(r=>healthScopeEqual(r.zone.scope,activeScope))??i.bindings[0];
      const relevance=selectedZone()?i.zone_relevance[selectedZone()]:i.relevance;
      b.textContent=title+' · '+(related.row.label??related.row.entity_id)+' · '+related.row.entity_id+
        ' · '+healthRelevanceText[relevance]+(selectedZone()?'':' · '+i.bindings.map(r=>r.zone.title).join(', '))+
        (health.retired||health.stale.has(i.incident_id)?' · früherer Abruf':'');
      b.dataset.healthState=health.retired||health.stale.has(i.incident_id)?'historical':'snapshot';
    }
    if(active&&detailState){detailState.textContent=status(active);
      if(action)action.disabled=health.retired||health.stale.has(active.incident_id)||!health.stream_valid;}
  }
  function close(restore=true){
    const from=origin;active=origin=detailState=action=null;
    detail.hidden=true;delete detail.dataset.healthSelectedIncident;detail.replaceChildren();list.hidden=false;
    if(restore)focus(canFocus(from)?from:title);
  }
  function open(incident,from){
    if(!current()||!visible().includes(incident)||!canFocus(from))return false;
    close(false);active=incident;origin=from;fold.open=true;list.hidden=true;detail.hidden=false;
    detail.dataset.healthSelectedIncident=incident.incident_id;
    const heading=el(detail,'h3',healthTitles[incident.kind]);heading.tabIndex=-1;
    detailState=el(detail,'p',status(incident),'ps-health-state');
    const facts=el(detail,'ol','','ps-health-evidence');
    el(facts,'li','HA meldete: '+healthTitles[incident.kind]+' · '+
      (incident.sample_basis==='ha_last_reported'?'Letzte HA-Meldung':incident.sample_basis==='ha_last_updated'?
       'Letztes HA-Update (kein Heartbeat)':'Zeitbasis offen')+' · '+healthTimeText(incident.sample_at));
    const links=el(facts,'li','Entität und logische Zonenbindung:');
    for(const {zone,row} of incident.bindings)
      el(links,'div',zone.title+' · '+row.entity_id+' · '+healthRelevanceText[incident.zone_relevance[zone.scope.zone_id]]+
        (row.device_label?' · Gerät '+row.device_label:row.device_id?' · Zugeordnetes Gerät':' · Gerätezuordnung nicht belegt'));
    const configured=configuredLinks?.(incident)??[];
    if(configured.length){
      const uses=el(facts,'li','Konfigurierte Regelbezüge zum betroffenen Mitglied · prüfenswert, kein Ausfall- oder Laufbeleg:');
      for(const row of configured.slice(0,8))el(uses,'div',row);
      if(configured.length>8)el(uses,'small','Weitere konfigurierte Bezüge beim Abruf vorhanden.');
    }
    el(facts,'li','Meldungshinweis · '+incident.incident_id);
    el(facts,'li','Nicht belegt: physischer Tastendruck, erwartete Signalfolge, Transportfehler, Ursache oder Wirkung. Keine Aktion ausgeführt.');
    const member=localMember?.(incident);
    if(member&&typeof member.open==='function'){
      action=button(detail,'Vorhandene Entitätskarte öffnen',b=>{
        if(!active||active!==incident||health.retired||health.stale.has(incident.incident_id)||!health.stream_valid)return;
        const fresh=localMember?.(incident);if(fresh?.member_id===member.member_id)fresh.open(b);
      });action.dataset.healthOriginal=member.member_id;
      action.disabled=health.retired||health.stale.has(incident.incident_id)||!health.stream_valid;
    }
    button(detail,'Zurück zu Health-Hinweisen',()=>close()).dataset.healthReturn=incident.incident_id;
    focus(heading);return true;
  }
  function build(){
    close(false);issueButtons.clear();list.replaceChildren();
    for(const i of visible()){
      const b=button(list,'',node=>open(i,node));b.dataset.healthIncident=i.incident_id;issueButtons.set(i.incident_id,b);
    }
    refresh();
  }
  fold.addEventListener?.('keydown',event=>{
    if(event.key==='Escape'&&active){event.preventDefault();event.stopPropagation();close();}
  });
  fold.ontoggle=()=>{if(!fold.open&&active){close(false);focus(title);}};
  build();
  return {element:fold,refresh,
    setScope(next){
      if(healthScopeEqual(activeScope,next))return;
      const inside=fold.contains?.(doc.activeElement);
      activeScope=next;build();if(inside)focus(title);
    },
    memberIncident(member){
      if(!health.scope_valid||!health.stream_valid||health.retired||!member)return null;
      const matches=visible().filter(i=>i.member_id===member&&!health.stale.has(i.incident_id));
      return matches.length===1?matches[0]:null;
    },
    focusMember(member,from){
      const i=this.memberIncident(member);
      return !!i&&open(i,from);
    }
  };
}

export function showZoneControls({deviceSymbol,house,health,host,chooser,scopeChanged,zones,zone,facts,selected,labels,index,visit,current,showMember,
  goZone,goHousePresence,goBrain,goRule,edit,actions,format,preferences,brain,browseMembers,devices=[],grouped,openOriginal,goHouseMember,cameraFor,moodPanel,pin,presentHere,insights,attention,ref,reviewLabels,draft,refresh:reloadZone,serviceRequest=exchange}){
  if(!host?.replaceChildren)return;
  host.replaceChildren();host.hidden=false;
  const doc=host.ownerDocument,view=facts.get(zone),allCards=new Map(),badges=new Map();
  const currentPilotScope=choice=>choice?.zone_id===zone.scope.zone_id&&choice?.tag===zone.scope.tag;
  // Only an acknowledged exit followed by a fresh native snapshot without
  // its server marker can retire the local quarantine. No draft restoration.
  const exitPending=preferences.roomPilotPending;
  if(currentPilotScope(exitPending)&&exitPending.exitAccepted===true&&
     exitPending.zone!==zone&&zone.roomPilot!==true){
    delete preferences.roomPilotPending;preferences.section='house';preferences.module=null;
  }
  const pilotActive=roomPilotEnabled(zone,preferences);
  let roomPilot=null;
  const healthViews=new Set();
  const healthObservers=new Set();
  function healthPanel(parent,surface,scope=null){
    if(!health)return null;
    const controller=mountHealthPanel(parent,health,{surface,scope,current,visit,
      observedChains:scope=>healthObservedChains(zones.filter(z=>health.zones.has(z.scope.zone_id)&&
        healthScopeEqual(health.scopeMap.get(z.scope.zone_id)?.scope,z.scope)),facts,scope),
      configuredLinks:incident=>{
        const found=[];
        for(const binding of incident.bindings){
          const z=binding.zone,local=facts.get(z);
          if(!local||incident.zone_relevance[z.scope.zone_id]==='inventory_only')continue;
          for(const rule of local.rules){
            if(brainLineRule(z,local.rules,z.scope,rule.id,rule.revision)!==rule||!rule.program.graph)continue;
            const anchor=z.input.scopeAliasInput.presenceAnchor?.alias;
            const nodes=rule.program.graph.nodes;
            for(const [index,node] of nodes.entries()){
              const step=rule.program.moduleSteps?.[index],ids=node.member_ids??[node.member_id];
              if(!step||step.kind!==node.kind||!Array.isArray(step.ids)||!Array.isArray(ids)||
                 !ids.includes(incident.member_id)||!step.ids.includes(incident.member_id))continue;
              const direct=stepLinks(z,rule,node.node_id).some(row=>row===binding.row);
              const anchorRef=rule.anchor&&anchor?.member_id===incident.member_id&&
                anchor.entity_id===binding.row.entity_id&&anchor.entity_id===z.scope.anchor;
              if(!direct&&!anchorRef)continue;
              found.push(z.title+' · '+rule.id+' · Schritt '+(index+1)+' · '+step.operation);
              if(found.length>8)return found;
            }
          }
        }
        return found;
      },
      localMember:incident=>{
        const binding=incident.bindings.find(b=>b.zone===zone&&healthScopeEqual(b.zone.scope,zone.scope));
        if(!binding||!zone.input.deviceContent.entity_metadata.includes(binding.row))return null;
        const row=binding.row;
        return typeof showMember==='function'?{member_id:row.member_id,open:origin=>showMember(row.member_id,origin)}:null;
      }});
    if(controller)healthViews.add(controller);return controller;
  }
  function refreshHealth(){
    for(const panel of healthViews)if(panel.element.isConnected)panel.refresh();else healthViews.delete(panel);
    for(const update of healthObservers)update();
  }
  // The full panel is reachable even when WebGL is unavailable. It is after
  // the existing canvas/control area; never part of a hit or camera layer.
  const brainHealth=brain&&healthPanel(brain,'brain');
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
    c.virtual?c.virtual+' virtuelle Licht-Entitäten separat':'',
    c.unclassified?c.unclassified+' Typzuordnungen offen':'',
    c.incomplete?'Lichtdaten unvollständig':''].filter(Boolean);
  const lightReportText=c=>[c.on+c.off+c.unknown?'Einzellichter · '+lightsText(c)+' (HA-Entitäten, keine Gerätezahl)':
    c.groups||c.virtual||c.unclassified||c.incomplete?'Keine Einzellichtmeldung':'Kein Licht zugeordnet',groupCaption(c),...lightCaveats(c)].filter(Boolean).join(' · ');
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
  const cardsLive=new WeakMap(),quickLive=new Map(),liveLabels=new WeakMap(),routeReports=new Map();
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
        stats.lights+(stats.lights===1?' Einzellicht an':' Einzellichter an')+' (HA-Entitäten)':'Keine Einzellichtmeldung',groupCaption(stats)].filter(Boolean).join(' · ');
    const gaps=[stats.unknown?'Präsenz offen in '+stats.unknown+(stats.unknown===1?' Zone':' Zonen'):'',
      stats.missing?'Einzellichtzustand offen bei '+stats.missing:'',...lightCaveats(stats)].filter(Boolean);
    uncertain.hidden=!gaps.length;
    uncertain.textContent=gaps.join(' · ');
    conflict.hidden=!stats.conflicts;
    conflict.textContent=stats.conflicts?'Widersprüchliche Einzellichtmeldungen bei '+stats.conflicts+
      (stats.conflicts===1?' Licht':' Lichtern'):'';
  }
  showTotals(stats);
  const oldPilot=missingRoomPilotSelection(zones,preferences);
  if(oldPilot){
    const recovery=append(home,'section','ps-z-item ps-room-pilot-recovery');
    append(recovery,'strong','','Zuvor ausgewählter Lesepilot fehlt im aktuellen Bestand');
    const note=append(recovery,'p','ps-z-meta','Neue Pilot-Auswahl gesperrt. Den zuvor bewusst ausgewählten Bereich zuerst ausdrücklich beenden, ohne Konfiguration zu ändern.');
    note.setAttribute('role','status');
    if(typeof ref==='string'&&ref.trim()===ref&&ref&&reloadZone){
      const close=make(recovery,'Alten Lesepilot beenden',async origin=>{
        const pair=missingRoomPilotSelection(zones,preferences);
        if(!current()||preferences.section!=='house'||!pair||pair.zone_id!==oldPilot.zone_id||pair.tag!==oldPilot.tag)return;
        const token={...pair,busy:true,kind:'recovery'};
        preferences.roomPilotPending=token;origin.disabled=true;
        note.textContent='Explizites Beenden des alten Lesepiloten wird geprüft …';
        const same=x=>x?.zone_id===pair.zone_id&&x?.tag===pair.tag;
        try{
          const result=await serviceRequest('zone-services',{mode:'room-pilot-exit',ref,zone_id:pair.zone_id,label_id:pair.tag},AbortSignal.timeout(30000));
          if(preferences.roomPilotPending===token&&result?.status==='room-pilot-exited'&&result.mode==='room-pilot-exit'&&
             result.ref===ref&&result.zone_id===pair.zone_id&&result.label_id===pair.tag&&result.room_pilot_active===false){
            // Exact previously selected marker exited. Clear only that
            // local quarantine; never mount or restore an older draft.
            if(same(preferences.roomPilot))delete preferences.roomPilot;
            if(same(preferences.roomPilotPending))delete preferences.roomPilotPending;
            if(same(preferences.roomPilotBinding?.zone?.scope))delete preferences.roomPilotBinding;
            if(current()&&origin.isConnected){
              preferences.section='house';preferences.module=null;
              note.textContent='Alter Lesepilot beendet. Aktuelle Übersicht wird neu gelesen.';
              void Promise.resolve(reloadZone()).catch(()=>{});
            }
            return;
          }
        }catch{}
        if(preferences.roomPilotPending===token)preferences.roomPilotPending={...token,busy:false};
        if(current()&&origin.isConnected){
          origin.disabled=false;
          note.textContent='Beenden nicht bestätigt. Alte Pilot-Sperre bleibt bestehen.';
        }
      });
      close.dataset.roomPilotRecovery='';
    }
  }
  healthPanel(home,'house');
  const settings=append(host,'section','ps-house-settings');settings.hidden=true;
  const settingsTitle=append(settings,'h2','','Hauseinstellungen');
  const settingsReturn=make(settings,'Zurück zum Modul',()=>{
    const resume=settingsResume;settingsResume=null;
    settingsReturn.hidden=true;if(resume&&current())resume();
  },'ps-hint-back');
  settingsReturn.hidden=true;settingsReturn.dataset.settingsReturn='';
  const settingsNav=append(settings,'div','ps-z-tabs');
  settingsNav.setAttribute('role','group');settingsNav.setAttribute('aria-label','Hauseinstellungen');
  const settingButtons=new Map();
  for(const [id,label] of [['time','Zeit & Sonne'],['weather','Wetter & Außenwerte'],['macro','Makro-Verträge']]){
    const b=make(settingsNav,label,()=>showSettingsPage(id,true));b.dataset.houseSetting=id;settingButtons.set(id,b);
  }
  const timeSetting=append(settings,'section','ps-house-setting');timeSetting.dataset.houseSettingBody='time';
  const weatherSetting=append(settings,'section','ps-house-setting');weatherSetting.dataset.houseSettingBody='weather';
  const macroSetting=append(settings,'section','ps-house-setting');macroSetting.dataset.houseSettingBody='macro';
  const timeTitle=append(timeSetting,'h3','','Zeit & Sonne'),weatherTitle=append(weatherSetting,'h3','','Wetter & Außenwerte'),macroTitle=append(macroSetting,'h3','','Makro-Verträge');
  const sunPanel=append(timeSetting,'div','ps-house-context');sunPanel.dataset.houseContext='sun';
  const weatherPanel=append(weatherSetting,'div','ps-house-context');weatherPanel.dataset.houseContext='weather';
  let settingsTab='time',settingsResume=null,contextTimer=null;
  const macroPanel=append(macroSetting,'div','ps-house-source ps-macro-review');
  let macroSerial=0,macroBasis=null,macroChoices=new Map(),macroUi={};
  const macroCaption={presence:'Anwesenheit / Nachlauf',request:'Lichtauftrag / Frist',daylight:'Dynamischer Tageslichtplan',duration_variable:'Dauer-Variable im Regeltext'};
  const macroRoles=Object.keys(macroCaption);
  const titleFor=id=>id==='macro'?macroTitle:id==='weather'?weatherTitle:timeTitle;
  const settingFor=id=>id==='macro'?'macro':id==='weather'?'weather':'time';
  function resetMacro(){
    macroSerial++;macroBasis=null;macroChoices=new Map();macroPanel.replaceChildren();
    append(macroPanel,'p','ps-z-meta','Nur wörtliche Importkandidaten aus bereits zugelassenen HA-Regeln. Auswahl ist ein flüchtiger Prüfentwurf; keine Datei wird gelesen oder ausgeführt, keine Zuordnung gespeichert und kein Helfer freigegeben.');
    if(!ref){append(macroPanel,'p','','Kein aktueller autorisierter Regelbestand.');return;}
    make(macroPanel,'Bestandsdeklarationen prüfen',b=>readMacro(b,null)).dataset.macroRead='';
    macroUi={status:append(macroPanel,'div','ps-z-meta'),candidates:append(macroPanel,'div','ps-group-hints'),matches:append(macroPanel,'div','ps-group-hints')};
    for(const [k,v] of Object.entries(macroUi))v.dataset['macro'+k[0].toUpperCase()+k.slice(1)]='';
  }
  function validMacroReply(r){
    const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
    if(!r||r.status!=='macro-role-review'||r.mode!=='macro-roles'||r.zone_id!==zone.scope.zone_id||r.label_id!==zone.scope.tag||
      !hex(r.review)||r.persistent!==false||r.write_supported!==false||r.template_semantics_proven!==false||
      r.all_consumers_proven!==false||typeof r.truncated!=='boolean'||!Number.isSafeInteger(r.reviewed_rules)||r.reviewed_rules<0||r.reviewed_rules>256||
      !Number.isSafeInteger(r.omitted)||r.omitted<0||r.omitted>r.reviewed_rules||!r.candidates||
      Array.isArray(r.candidates)||Object.keys(r.candidates).length!==macroRoles.length||!Array.isArray(r.matches)||r.matches.length>r.reviewed_rules)return false;
    for(const role of macroRoles){
      const rows=r.candidates[role],pattern=role==='duration_variable'?/^_[a-z][a-z0-9_]{0,118}$/:/^[a-z][a-z0-9_-]{0,87}\.jinja$/;
      if(!Array.isArray(rows)||rows.length>64||new Set(rows.map(x=>x?.name)).size!==rows.length||
        rows.some(x=>!x||typeof x.name!=='string'||!pattern.test(x.name)||!Number.isSafeInteger(x.rule_count)||x.rule_count<1||x.rule_count>r.reviewed_rules))return false;
    }
    const ids=new Set();
    for(const m of r.matches){
      if(!m||typeof m.entity_id!=='string'||!/^automation\.[a-z0-9_]{1,192}$/.test(m.entity_id)||ids.has(m.entity_id)||!hex(m.revision)||
         !Array.isArray(m.kinds)||!m.kinds.length||new Set(m.kinds).size!==m.kinds.length||
         m.kinds.some(k=>!['adaptive-declaration','daylight-declaration'].includes(k)))return false;
      ids.add(m.entity_id);
    }
    return true;
  }
  function drawMacroChoices(r){
    const list=macroUi.candidates;
    list.replaceChildren();macroChoices.clear();
    for(const role of macroRoles){
      const select=append(append(list,'label','',''+macroCaption[role]),'select');
      select.dataset.macroRole=role;append(select,'option','','Nicht zugeordnet').value='';
      for(const row of r.candidates[role])append(select,'option','',row.name+' · '+row.rule_count+' Regelbezug(e)').value=row.name;
      macroChoices.set(role,select);
      select.onchange=()=>{
        ++macroSerial;macroUi.matches.replaceChildren();
        check.disabled=r.truncated||![...macroChoices].some(([k,v])=>k!=='duration_variable'&&v.value);
        macroUi.status.textContent='Entwurf geändert · erneut unverbindlich prüfen.';
      };
    }
    const check=make(list,'Ausgewählte Makro-Rollen vergleichen',b=>{
      const choice=Object.fromEntries([...macroChoices].filter(([,v])=>v.value).map(([k,v])=>[k,v.value]));
      readMacro(b,choice);
    });check.dataset.macroCompare='';check.disabled=true;
  }
  async function readMacro(button,selection){
    const token=++macroSerial,base=selection?macroBasis:null;
    const status=macroUi.status,result=macroUi.matches;
    const live=()=>current()&&settings.isConnected&&!settings.hidden&&settingsTab==='macro'&&button.isConnected&&token===macroSerial;
    if(!live()||!status||!result||selection&&!base)return;
    const request={mode:'macro-roles',ref,zone_id:zone.scope.zone_id,label_id:zone.scope.tag,selection,review:base?.review??null};
    button.disabled=true;result.replaceChildren();
    if(!selection){
      macroBasis=null;macroChoices.clear();macroUi.candidates.replaceChildren();
    }
    status.textContent='Aktuelle zugelassene Regeldeklarationen prüfen …';
    try{
      const r=await serviceRequest('zone-services',request,AbortSignal.timeout(30000));
      if(!live())return;
      if(!validMacroReply(r)||selection&&r.review!==base.review||!selection&&r.matches.length)throw Error('invalid_response');
      if(!selection){
        macroBasis=r;drawMacroChoices(r);
        status.textContent=r.reviewed_rules+' gelesene Regelverknüpfungen · Kandidaten, keine bestätigte Makro-Semantik.'+
          (r.omitted||r.truncated?' Unvollständige Kandidatenprüfung.':'');
      }else{
        status.textContent=r.matches.length+' zusätzliche strukturelle Deklarationsübereinstimmung(en) im flüchtigen Entwurf. Keine native Änderung.';
        for(const row of r.matches){
          const line=append(result,'p','ps-z-meta',row.entity_id+' · '+row.kinds.map(k=>k==='adaptive-declaration'?'Nachlaufdeklaration':'Tageslichtdeklaration').join(' / ')+' · Revision '+row.revision.slice(0,8));
          line.dataset.macroResult='';
        }
        if(!r.matches.length)append(result,'p','ps-z-meta','Keine weitere strenge Deklarationsübereinstimmung. Originalregel prüfen; öffentliche bereits erkannte Verträge benötigen keine Alias-Zuordnung.');
        append(result,'p','ps-z-meta','Geladene Makroimplementierung, native Einheiten und tatsächliche Laufzeitwirkung sind damit nicht belegt; keine neue Helferbindung. Andere Verbraucher bleiben offen.');
      }
    }catch{
      if(live()){
        status.textContent='Prüfung nicht bestätigt. Bestand erneut einlesen; keine Änderung.';
        macroBasis=null;macroChoices.clear();macroUi.candidates.replaceChildren();
      }
    }finally{if(live())button.disabled=false;}
  }
  resetMacro();

  function showSettingsPage(id,focus=false){
    if(settingsTab==='macro'&&id!=='macro')resetMacro();
    settingsTab=settingFor(id);
    timeSetting.hidden=settingsTab!=='time';weatherSetting.hidden=settingsTab!=='weather';macroSetting.hidden=settingsTab!=='macro';
    for(const [key,b] of settingButtons)b.setAttribute('aria-pressed',String(key===settingsTab));
    if(settingsTab==='time')timeHome?.refresh();
    renderHouseContext();
    if(focus)visit(titleFor(settingsTab));
  }
  function showHouseSettings(id,origin,resume){
    if(!current())return;
    if(settingsTab==='macro'&&id!=='macro')resetMacro();
    settingsTab=settingFor(id);
    section('settings');
    settingsResume=origin?.isConnected?()=>{
      if(!origin.isConnected||!current())return;
      section('detail');resume?.();visit(origin);
    }:null;
    settingsReturn.hidden=!settingsResume;
    visit(titleFor(settingsTab));
  }
  function renderHouseContext(){
    if(contextTimer!==null){clearTimeout(contextTimer);contextTimer=null;}
    if(settings.hidden||!current())return;
    const ctx=zone.houseContext;
    const active=doc.activeElement,focusKey=active&&weatherPanel.contains?.(active)?
      ['luxCandidate','luxReference','luxMeanReference','referenceRoleCheck','luxReset'].find(k=>active.dataset&&Object.hasOwn(active.dataset,k)):null;
    const previousFocus=focusKey?active.dataset[focusKey]:null;
    sunPanel.replaceChildren();weatherPanel.replaceChildren();
    const names={sun:'Sonnenstand · native HA-Quelle',weather:'Wetterlage · ausdrücklich markierte Quelle',lux:'Außenhelligkeit · Messwert',
      lux_mean:'Außenhelligkeit · gedämpfter Mittelwert',rain:'Niederschlag · native Mengenmeldung',temperature:'Außentemperatur',humidity:'Außenluftfeuchte'};
    const states={unbound:'Keine eindeutige Referenz eingerichtet',ambiguous:'Mehrere mögliche Quellen · Auswahl offen',
      unavailable:'Quelle nicht verfügbar',stale:'Messung veraltet · aktuell offen',invalid:'Meldung nicht eindeutig verwertbar'};
    const weatherNames={'clear-night':'Klar (Nacht)',cloudy:'Bewölkt',exceptional:'Außergewöhnlich',fog:'Nebel',hail:'Hagel',
      lightning:'Gewitter','lightning-rainy':'Gewitter und Regen',partlycloudy:'Teilweise bewölkt',pouring:'Starkregen',rainy:'Regen',
      snowy:'Schnee','snowy-rainy':'Schneeregen',sunny:'Sonnig',windy:'Windig','windy-variant':'Windig, wechselnd'};
    const num=value=>new Intl.NumberFormat('de-DE',{maximumFractionDigits:2}).format(value);
    function rows(host,keys){
      if(!ctx){append(host,'p','','Keine freigegebenen Hausquellen in diesem Abruf. Keine Ersatzquelle angenommen.');return;}
      append(host,'small','ps-z-meta','Stand des Hausabrufs (UTC) · '+ctx.read_at);
      for(const key of keys){
        const item=ctx.sources[key],card=append(host,'article','ps-house-source');
        card.dataset.houseSource=key;append(card,'strong','',names[key]);
        const expires=item?.status==='observed'?Date.parse(item.expires_at):NaN;
        const status=item?.status==='observed'&&!(expires>Date.now())?'stale':item?.status??'invalid';
        card.dataset.sourceStatus=status;
        if(item?.entity_id)append(card,'small','ps-z-meta','Quelle · '+item.entity_id);
        if(status!=='observed'){append(card,'p','ps-z-meta',states[status]??'Zustand offen');continue;}
        append(card,'small','ps-z-meta','Gemeldet (UTC) · '+item.observed_at+' · verwendbar bis '+item.expires_at);
        const v=item.values;
        if(key==='sun'){
          append(card,'p','','Sonne '+(v.horizon==='above_horizon'?'über':'unter')+' dem Horizont');
          for(const [prop,label] of [['next_rising','Nächster Aufgang'],['next_setting','Nächster Untergang'],['next_dawn','Nächste Morgendämmerung'],['next_dusk','Nächste Abenddämmerung']])
            if(v[prop])append(card,'div','ps-z-meta',label+' (UTC) · '+v[prop]);
          if(Number.isFinite(v.elevation))append(card,'div','ps-z-meta','Sonnenhöhe · '+num(v.elevation)+'°');
          if(Number.isFinite(v.azimuth))append(card,'div','ps-z-meta','Azimut · '+num(v.azimuth)+'°');
          append(card,'small','ps-z-meta','Native Sonnenbeobachtung. Modulverschiebungen der Tagesphasen werden nicht auf diese Zeitpunkte addiert.');
        }else if(key==='weather'){
          append(card,'p','',weatherNames[v.condition]??'Wetterlage offen');
          if(Number.isFinite(v.cloud_coverage))append(card,'small','ps-z-meta','Wolkenbedeckung · '+num(v.cloud_coverage)+' %');
          append(card,'small','ps-z-meta','Gemeldete Wetterlage, keine eigene Prognose.');
        }else{
          append(card,'p','',num(v.value)+' '+v.unit);
          if(key==='lux_mean'&&Number.isFinite(v.age_coverage_ratio))append(card,'small','ps-z-meta','Pufferspanne · '+num(100*v.age_coverage_ratio)+' % des Zeitfensters · Messlücken unbekannt');
          if(key==='rain')append(card,'small','ps-z-meta','Mengenwert allein belegt weder aktuell Regen noch Trockenheit.');
          if(key==='lux'||key==='lux_mean')append(card,'small','ps-z-meta','Gemessener oder nativer gemittelter Außenwert; keine Wetterprognose.');
        }
      }
    }
    rows(sunPanel,['sun']);rows(weatherPanel,['weather','lux','lux_mean','rain','temperature','humidity']);
    if(ctx)outerLuxDraft(weatherPanel,ctx);
    if(focusKey){
      const replacement=[...weatherPanel.querySelectorAll('input,select,button')].find(e=>e.dataset?.[focusKey]===previousFocus);
      if(replacement?.isConnected)replacement.focus({preventScroll:true});
    }
    if(ctx){
      const next=Math.min(...Object.values(ctx.sources).map(r=>r.status==='observed'?Date.parse(r.expires_at):NaN).filter(t=>t>Date.now()));
      if(Number.isFinite(next))contextTimer=setTimeout(()=>{if(current()&&settings.isConnected&&!settings.hidden)renderHouseContext();},Math.min(2147483647,Math.max(1,next-Date.now()+10)));
    }
  }
  function referenceDraftCheck(parent,role,choice){
    if(!ref)return;
    const status=append(parent,'div','ps-z-meta');status.setAttribute('role','status');
    let serial=0;
    const asRef=r=>r?{entity_id:r.entity_id,member_id:r.member_id,revision:r.revision}:null;
    const button=make(parent,'Referenzentwurf unverbindlich prüfen',async b=>{
      const selection=asRef(choice()),token=++serial,key=JSON.stringify(selection);
      const live=()=>current()&&parent.isConnected&&b.isConnected&&token===serial&&JSON.stringify(asRef(choice()))===key;
      b.disabled=true;status.textContent='Aktuelle Identität wird geprüft …';
      try{
        const result=await serviceRequest('zone-services',{mode:'reference-role',role,selection,ref,zone_id:zone.scope.zone_id,label_id:zone.scope.tag},AbortSignal.timeout(30000));
        if(!live())return;
        if(result?.status!=='reference_role'||result.role!==role||result.effect!=='none'||result.write_supported!==false||
           result.configured_runtime_change!==false||result.zone_id!==zone.scope.zone_id||result.label_id!==zone.scope.tag){
          status.textContent='Referenz im aktuellen Abruf nicht erneut bestätigt. Keine HA-Änderung.';return;
        }
        const checks={native_reference_binding:'Native Referenzbindung prüfen',affected_rules:'Betroffene Regeln erneut prüfen',
          anchor_semantics_review:'Anker-/Teilzonenlogik prüfen',anchor_aggregate_replacement:'Vorhandenen Sammelanker nicht ersetzen',
          zone_label:'Zonenlabel prüfen',group_members:'Gruppenmitglieder prüfen'};
        const pending=Array.isArray(result.runtime_review_required)?result.runtime_review_required.map(k=>checks[k]??'Weitere Bezüge prüfen'):[];
        status.textContent='Neutraler Entwurf · '+(result.configured_reference?.entity_id??'native Referenz offen')+' → '+(result.display_reference?.entity_id??'Entwurfsreferenz offen')+
          (pending.length?' · '+pending.join('; '):'')+' · Keine native Laufzeitänderung.';
      }catch{if(live())status.textContent='Referenzprüfung nicht verfügbar. Keine HA-Änderung.';}
      finally{if(b.isConnected)b.disabled=false;}
    });button.dataset.referenceRoleCheck=role;
    return ()=>{serial++;status.textContent='Entwurf geändert · neu prüfen.';};
  }

  function firstLuxBinding(parent,ctx,choice){
    if(!ref||!reloadZone||ctx.sources.lux?.status!=='unbound')return;
    const say=append(parent,'p','ps-z-meta','Nur wenn die native Hausreferenz noch frei ist, kann einer vorhandenen, eindeutig zugeordneten Wetter-Lux-Messstelle das vorhandene Hauslabel ergänzt werden.');
    say.setAttribute('role','status');
    let serial=0,pending=null,busy=false;
    const candidate=()=>choice();
    const eligible=r=>r?.firstBindingEligible===true&&r.kind==='sensor'&&r.status==='observed'&&r.role===null&&Date.parse(r.expires_at)>Date.now();
    const active=(token,key)=>current()&&parent.isConnected&&!settings.hidden&&settingsTab==='weather'&&
      token===serial&&candidate()?.member_id===key;
    const preview=make(parent,'Erstzuordnung in HA prüfen',async b=>{
      const r=candidate(),token=++serial;if(!eligible(r)||busy)return;
      pending=null;confirm.hidden=true;busy=true;b.disabled=true;
      const selection={ref,zone_id:zone.scope.zone_id,label_id:zone.scope.tag,
        selection:{entity_id:r.entity_id,member_id:r.member_id,revision:r.revision}};
      const action={action:'reference.bind_house_lux',target:{entity_id:r.entity_id},data:{}};
      say.textContent='Aktuelle Wetterzuordnung und Regelbezüge prüfen …';
      try{
        const result=await serviceRequest('preview',{house_reference:selection,action},AbortSignal.timeout(30000));
        if(!active(token,r.member_id))return;
        if(result?.status!=='preview'||typeof result.ticket!=='string'||
           result.added_label!=='pilotsuite_aussenhelligkeit'||result.other_consumers_unknown!==true||
           JSON.stringify(result.house_reference)!==JSON.stringify(selection)||JSON.stringify(result.action)!==JSON.stringify(action)){
          say.textContent='Erstzuordnung nicht bestätigt. Bestehende Referenz und Regeln bleiben unangetastet.';return;
        }
        pending={ticket:result.ticket,action,key:r.member_id,token,until:Date.now()+45000};
        say.textContent=r.name+' ('+r.entity_id+') · Vorhandenes Label „PilotSuite Außenhelligkeit“ ergänzen. Andere Labels bleiben erhalten. Keine Änderung der Regeldefinitionen oder der Sensormessung. Nicht vollständig auflösbare Skripte und Vorlagen können künftig dieses Label verwenden.';
        confirm.hidden=false;confirm.disabled=false;
      }catch{if(active(token,r.member_id))say.textContent='Erstzuordnung nicht möglich. Vorhandene Zuordnung oder Wetterquelle bitte über Home Assistant prüfen.';}
      finally{busy=false;if(b.isConnected)b.disabled=!eligible(candidate());}
    });preview.dataset.firstLuxPreview='';
    const confirm=make(parent,'Genau dieses Hauslabel hinzufügen',async b=>{
      const p=pending;if(!p||busy||!active(p.token,p.key))return;
      if(Date.now()>=p.until){changed();say.textContent='Vorschau abgelaufen. Bitte erneut prüfen.';return;}
      pending=null;busy=true;preview.disabled=true;b.disabled=true;cancel.disabled=true;
      say.textContent='Bestätigte Zuordnung wird einmal an Home Assistant übergeben …';
      try{
        const result=await serviceRequest('execute',{ticket:p.ticket,action:p.action},AbortSignal.timeout(55000));
        if(!active(p.token,p.key))return;
        if(result?.status==='completed'&&result.rule_definition_changed===false&&
           result.reference_saved?.entity_id===p.action.target.entity_id&&result.reference_saved?.member_id===p.key){
          say.textContent='Native Referenz gespeichert und zurückgelesen. Regelwirkung nicht geprüft. Aktualisierung läuft …';
          await reloadZone();return;
        }
        say.textContent='Zuordnung nicht eindeutig bestätigt. Neu einlesen und Original prüfen. Kein automatischer Neuversuch.';
      }catch{if(active(p.token,p.key))say.textContent='Antwort unklar. Neu einlesen und Original prüfen; kein erneuter Labelauftrag.';}
      finally{busy=false;if(cancel.isConnected)cancel.disabled=false;}
    });confirm.dataset.firstLuxConfirm='';confirm.hidden=true;
    const changed=()=>{
      serial++;pending=null;confirm.hidden=true;preview.disabled=busy||!eligible(candidate());
      say.textContent='Erstzuordnung für die ausgewählte Wetterquelle nur nach Prüfung. Bereits gebundene Referenzen werden nicht ersetzt.';
    };
    const cancel=make(parent,'Zuordnung abbrechen',()=>changed());cancel.dataset.firstLuxCancel='';
    changed();return changed;
  }
  function outerLuxDraft(parent,ctx){
    if(!Array.isArray(ctx.luxCandidates))return;
    const candidates=ctx.luxCandidates,model=ctx.luxSelection;
    if(!model)return;
    const box=append(parent,'section','ps-house-source ps-house-lux-draft');box.dataset.outerLuxDraft='';
    append(box,'strong','','Außenhelligkeit · Referenz und Messstellen');
    append(box,'small','ps-z-meta','Mehrere Messorte und ein Zeitmittel sind verschiedene Dinge. Auswahl ist ein Vorschlag; kein automatisches Taggen, keine neue Berechnung und kein HA-Schreibvorgang.');
    if(!ctx.luxCandidatesComplete)append(box,'p','ps-z-meta','Kandidatenbestand möglicherweise unvollständig. Fehlendes nicht automatisch neu anlegen.');
    if(!candidates.length){append(box,'p','','Keine qualifizierte Messstellenliste im Abruf. Vorhandene Quellmeldungen oben bleiben erhalten.');return;}
    const kinds={sensor:'Einzelne Lux-Messstelle',aggregate:'Zusammenfassung mehrerer Werte · Methode offen',statistics:'Zeitstatistik · Zeitfenster nicht belegt',derived:'Abgeleiteter Wert · Berechnung offen'};
    for(const role of ['lux','lux_mean']){
      const matching=candidates.filter(r=>r.role===role),part=append(box,'section','ps-time-part');
      append(part,'strong','',role==='lux'?'Hinterlegte Außenreferenz':'Getrenntes Zeitmittel');
      if(matching.length!==1){append(part,'p','',matching.length?'Mehrere Referenzen · Zuordnung offen':'Kein eindeutiger Referenzbezug gemeldet.');continue;}
      const r=matching[0];append(part,'div','ps-z-meta',r.name+' · '+r.entity_id+' · '+kinds[r.kind]);
      const rows=zone.input.deviceContent.entity_metadata.filter(m=>m.entity_id===r.entity_id&&m.member_id===r.member_id&&m.snapshot_id===zone.scope.snapshot_id);
      if(rows.length===1&&typeof openOriginal==='function')make(part,'Original in HA öffnen',b=>openOriginal(r.member_id,b));
      else append(part,'small','ps-z-meta','Direkte Originalkarte nur bei vorhandener, verifizierter Zonenberechtigung.');
      if(r.source_ids.length)for(const id of r.source_ids)append(part,'small','ps-z-meta','Verwendete Quelle · '+id);
      if(!r.sources_complete)append(part,'small','ps-z-meta','Quellenliste und Abdeckung nicht vollständig belegt.');
      else if(r.source_ids.length){const count=r.source_ids.filter(id=>candidates.some(m=>m.entity_id===id&&m.status==='observed'&&Date.parse(m.expires_at)>Date.now())).length;
        append(part,'small','ps-z-meta',count+' von '+r.source_ids.length+' aktuell gemeldet. Mitgliedschaft belegt; Teilausfall möglich, historische Zeitdeckung offen.');}
      if(r.consumers.length)for(const consumer of r.consumers)append(part,'small','ps-z-meta','Konfigurationsbezug · '+consumer.entity_id+' · '+consumer.revision.slice(0,8));
      append(part,'small','ps-z-meta','Weitere Verwendungen möglich; die Liste belegt keine vollständige Ausführung oder Wirkung.');
    }
    const historySlot=append(box,'div','ps-lux-history');historySlot.dataset.luxHistory='';
    const proposed=append(box,'details','ps-time-part');append(proposed,'summary','','Vorschlag A · vorhandene Referenz prüfen/zuordnen');proposed.open=model.openReference===true;proposed.ontoggle=()=>{model.openReference=proposed.open;};
    append(proposed,'small','ps-z-meta','Nur bestehende Identität für einen späteren Zuordnungsvorschlag wählen; Regelverhalten und Berechnung bleiben unverändert.');
    const reference=append(append(proposed,'label','','Referenz für den Entwurf'),'select');reference.dataset.luxReference='';
    append(reference,'option','','Keine Entwurfsreferenz').value='';
    for(const r of candidates){
      const option=append(reference,'option','',r.name+' · '+r.entity_id+' · '+kinds[r.kind]);option.value=r.member_id;
    }
    reference.value=model.reference;
    const clearReference=referenceDraftCheck(proposed,'house-lux',()=>candidates.find(r=>r.member_id===model.reference));
    const clearFirstLux=firstLuxBinding(proposed,ctx,()=>candidates.find(r=>r.member_id===model.reference));
    const means=append(box,'details','ps-time-part');append(means,'summary','','Vorhandene Zeitmittelreferenz separat prüfen');
    const meanSelect=append(append(means,'label','','Zeitmittelreferenz im Entwurf'),'select');meanSelect.dataset.luxMeanReference='';
    append(meanSelect,'option','','Keine Entwurfsreferenz').value='';
    for(const r of candidates.filter(r=>r.kind==='statistics'))append(meanSelect,'option','',r.name+' · '+r.entity_id).value=r.member_id;
    meanSelect.value=model.meanReference;
    const clearMean=referenceDraftCheck(means,'house-lux-mean',()=>candidates.find(r=>r.member_id===model.meanReference));
    meanSelect.onchange=()=>{model.meanReference=meanSelect.value;clearMean?.();};

    const group=append(box,'details','ps-time-part');append(group,'summary','','Vorschlag B · Messstellen einer möglichen Zusammenfassung');group.open=model.openSources===true;group.ontoggle=()=>{model.openSources=group.open;};
    append(group,'small','ps-z-meta','Nur einzelne qualifizierte Lux-Messstellen. Prüfe den tatsächlichen Außenbezug; Zeitstatistik und abgeleitete Werte sind keine Rohquellen. Keine rechnerische Zusammenfassung im Entwurf.');
    const inputs=[];
    for(const r of candidates.filter(r=>r.kind==='sensor')){
      const label=append(group,'label','ps-lux-choice');
      const input=append(label,'input');input.type='checkbox';input.dataset.luxCandidate=r.member_id;
      input.checked=model.sources.has(r.member_id);inputs.push([input,r]);
      const text=append(label,'span','',r.name+' · '+r.entity_id);
      const old=model.baseline.has(r.member_id);
      const currentValue=r.status==='observed'&&Date.parse(r.expires_at)>Date.now()?r.value:null;
      append(text,'small','ps-z-meta',(old?'Belegte bisherige Quelle · ':'')+(currentValue===null?'Aktueller Wert offen':currentValue+' lx'));
      input.onchange=()=>{if(current()&&input.isConnected){if(input.checked)model.sources.add(r.member_id);else model.sources.delete(r.member_id);update();}};
    }
    const report=append(box,'div','ps-z-meta');report.setAttribute('role','status');
    function update(){
      const additions=[...model.sources].filter(id=>!model.baseline.has(id));
      const removals=[...model.baseline].filter(id=>!model.sources.has(id));
      const label=id=>candidates.find(r=>r.member_id===id)?.entity_id??'Quelle offen';
      report.textContent=(model.reference===model.originalReference?'Referenzentwurf unverändert.':'Andere vorhandene Referenz nur vorgeschlagen.')+
        ' '+model.sources.size+' Messstellen im Entwurf. '+(model.baselineKnown?'Ergänzungen: '+(additions.map(label).join(', ')||'keine')+' · Entnahmen: '+(removals.map(label).join(', ')||'keine'):
        'Bisherige Quellenliste nicht vollständig belegt; keine zuverlässige Vorher/nachher-Zählung.')+' Keine HA-Änderung.';
    }
    let shownHistory=null;
    function selectedHistory(){
      if(shownHistory===model.reference)return;
      historySlot.replaceChildren();shownHistory=model.reference;
      const chosen=candidates.find(r=>r.member_id===model.reference);
      if(!chosen||chosen.kind!=='aggregate'||!chosen.sources_complete||chosen.source_ids.length<2||chosen.source_ids.length>8)return;
      const live=()=>current()&&settings.isConnected&&!settings.hidden&&settingsTab==='weather'&&historySlot.isConnected&&
        zone.houseContext===ctx&&model.reference===chosen.member_id;
      if(typeof memberTools.mountHistoryComparison==='function'){
        append(historySlot,'small','ps-z-meta','Verlauf der ausgewählten vorhandenen Zusammenfassung · keine neue Berechnung aus der freien Messstellenwahl.');
        const mounted=memberTools.mountHistoryComparison(historySlot,chosen.record,ref,live);
        if(mounted)make(historySlot,'Quellenvergleich zurücksetzen',()=>{
          shownHistory=null;selectedHistory();const opener=historySlot.querySelector('[data-house-comparison] button');if(opener?.isConnected)visit(opener);
        }).dataset.historyReset='';
      }
    }
    reference.onchange=()=>{if(current()){model.reference=reference.value;clearReference?.();clearFirstLux?.();update();selectedHistory();}};
    make(box,'Nur Außenhelligkeits-Entwurf zurücksetzen',()=>{
      model.reference=model.originalReference;model.meanReference=model.originalMeanReference;model.sources=new Set(model.baseline);reference.value=model.reference;meanSelect.value=model.meanReference;clearReference?.();clearFirstLux?.();clearMean?.();
      for(const [input,r] of inputs)input.checked=model.sources.has(r.member_id);update();selectedHistory();
    }).dataset.luxReset='';
    selectedHistory();update();
  }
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
    const item=facts.get(z),{lights,lux,rules}=item;
    const presence=presenceAttention(z,item).state;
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
    // Independent native button: the overview tile remains a real sibling,
    // never a nested control or a parlor shortcut that changes HA.
    const presenceIssue=make(actionBar,'',origin=>{
      if(preferences.section!=='house'||grid.hidden||origin.hidden||!presenceAttention(z,item).notice)return;
      if(z===zone)openHousePresence(origin);else goHousePresence?.(z,origin);
    },'ps-z-house-presence');
    presenceIssue.dataset.housePresenceZone=z.scope.zone_id;
    const updatePresence=()=>{
      const report=presenceAttention(z,item);
      tile.dataset.presence=report.state??'unknown';presenceLabel.textContent=signalText(report.state);
      if(!report.notice&&doc.activeElement===presenceIssue&&!grid.hidden)visit(tile);
      presenceIssue.hidden=!report.notice;
      presenceIssue.textContent=presenceIssueText(report);
      presenceIssue.setAttribute('aria-label',z.title+' · '+presenceIssue.textContent);
      return report;
    };
    updatePresence();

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
    allCards.set(z,{tile,badge,lampCount,presenceLabel,luxLabel,roomLabel,groupStates,presenceIssue,updatePresence});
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
  let openChosen,navContext,timeHome;
  function section(id){
    if(id!==preferences.section)closeRun?.();
    if(preferences.section==='house'&&id!=='house')actions?.releaseHouse?.();
    const atHome=id==='house',atSettings=id==='settings',globalPage=atHome||atSettings;
    if(globalPage)quick?.(false);
    if(id!=='brain')dock(false);
    preferences.section=id;
    if(openChosen)openChosen.hidden=globalPage;
    if(navContext)navContext.textContent=navContext.title=atSettings?'Hauseinstellungen':atHome?'Alle Zonen':zone.title;
    scopeChanged?.(globalPage);
    // The full camera belongs to Brain only. Keep the existing zone controls
    // mounted (including drafts); the segment is shown only in zone detail.
    host.hidden=id==='brain'&&!!brain&&!brain.contains?.(host);
    home.hidden=grid.hidden=!atHome;
    settings.hidden=!atSettings;
    if(atSettings)showSettingsPage(settingsTab);
    else{if(settingsTab==='macro')resetMacro();settingsResume=null;settingsReturn.hidden=true;if(contextTimer!==null){clearTimeout(contextTimer);contextTimer=null;}}
    top.hidden=detail.hidden=back.hidden=globalPage;
    if(brain){
      brain.hidden=id!=='brain';
      const surface=id==='detail'?'segment':id==='brain'?'full':'none';
      if(brain.dataset.surface!==surface){
        brain.dataset.surface=surface;
        if(brain.dispatchEvent)brain.dispatchEvent(new doc.defaultView.Event('ps-brain-surface'));
      }
    }
    back.setAttribute('aria-expanded',String(atHome));
    if(globalPage)live.hidden=true;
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
  let presenceReturn=false,presenceDiagnostic=null;
  function overview(){
    section('house');
    const card=allCards.get(zone);
    const target=presenceReturn&&card?.presenceIssue?.isConnected&&!card.presenceIssue.hidden?card.presenceIssue:card?.tile;
    presenceReturn=false;
    visit(target);
  }
  function openHousePresence(origin){
    if(!current()||preferences.section!=='house'||origin!==allCards.get(zone)?.presenceIssue||origin.hidden||
       !presenceAttention(zone,view).notice)return false;
    if(panel.querySelector('[data-dirty-helper="true"]')||edit?.canLeave?.()===false){
      if(!origin.nextElementSibling?.classList?.contains('ps-helper-busy'))
        append(origin.parentElement,'small','ps-helper-busy','Offenen Entwurf zuerst abschließen.');
      return false;
    }
    presenceReturn=true;
    section('detail');draw('presence');
    if(roomPilot)return roomPilot.focus();
    return presenceDiagnostic?.isConnected?visit(presenceDiagnostic):false;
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
  if(!pilotActive&&actions?.openQuick&&view.groups.light.length){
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
  function pausePilotWriters(message){
    // Retire old mounted forms during the explicit read/exit handoff. The
    // selected scope is already quarantined; no rule request is made here.
    panel.replaceChildren();
    append(panel,'p','ps-z-meta',message);
    command.replaceChildren();command.hidden=true;command.inert=true;
    options.replaceChildren();options.hidden=true;options.inert=true;
    const external=['ps-rules','ps-insights'];
    for(const id of external){
      const section=doc.getElementById(id);
      if(section){section.hidden=true;section.replaceChildren();}
    }
  }
  let dashboardAvailable=false;
  try{dashboardAvailable=roomPilotReady(zone,preferences)&&roomProjection(zone)?.role_confirmation==='native-dashboard';}catch{}
  const wantsDashboard=roomPilotOffered(zone)&&(!pilotActive||!dashboardAvailable);
  if(wantsDashboard&&typeof ref==='string'&&ref&&goZone){
    const enter=make(caption,pilotActive?'Raumstruktur erneut lesen':'Lesender Raum-Pilot öffnen',async origin=>{
      const active=preferences.roomPilot,pending=preferences.roomPilotPending;
      if(!roomPilotOffered(zone)||!current()||!origin.isConnected||
         active&&!currentPilotScope(active)||pending&&!currentPilotScope(pending)||pending?.busy)return;
      if(panel?.querySelector('[data-dirty-helper="true"]')||edit?.canLeave?.()===false){
        origin.title='Offenen Entwurf zuerst abschließen.';return;
      }
      const bound={...zone.scope},token={zone_id:bound.zone_id,tag:bound.tag,zone,busy:true,kind:'read'};
      preferences.roomPilotPending=token;delete preferences.roomPilotBinding;
      zone.roomDashboard=null;origin.disabled=true;
      pausePilotWriters('Raumstruktur aus dem nativen Dashboard wird gelesen …');
      const live=()=>current()&&origin.isConnected&&preferences.roomPilotPending===token&&
        ['zone_id','tag','anchor','revision','snapshot_id'].every(k=>zone.scope[k]===bound[k]);
      let accepted=false;
      try{
        const result=await serviceRequest('zone-services',{mode:'room-structure',ref,zone_id:bound.zone_id,label_id:bound.tag},
          AbortSignal.timeout(30000));
        if(live()&&result?.status==='zone-services'&&result.mode==='room-structure'&&
           result.room_pilot_active===true&&result.ref===ref&&result.zone_id===bound.zone_id&&result.label_id===bound.tag&&
           acceptDashboardRoomStructure(zone,result,ref)){
          preferences.roomPilot=Object.freeze({zone_id:bound.zone_id,tag:bound.tag});
          preferences.roomPilotBinding=Object.freeze({zone,ref,dashboard:zone.roomDashboard});
          delete preferences.roomPilotPending;preferences.module='overview';accepted=true;
        }
      }catch{}
      if(preferences.roomPilotPending===token)preferences.roomPilotPending={...token,busy:false};
      if(!current()||!origin.isConnected)return;
      if(!accepted)pausePilotWriters('Dashboard-Raumzuordnung offen. Lesender Scope gesperrt; erneut bewusst prüfen.');
      goZone(zone.scope.zone_id);
      if(current()&&origin.isConnected){
        // A failed remount must never revive the older zone-level forms.
        pausePilotWriters('Raum-Pilot konnte nicht vollständig geöffnet werden. Keine Konfiguration anbieten.');
      }
    });
    enter.dataset.roomPilotEntry='';
    if(preferences.roomPilot&&!currentPilotScope(preferences.roomPilot)||
       preferences.roomPilotPending&&(!currentPilotScope(preferences.roomPilotPending)||preferences.roomPilotPending.busy)){
      enter.disabled=true;enter.title='Nur eine bewusst ausgewählte Pilotzone je laufender Ansicht.';
    }
  }
  if(pilotActive&&typeof ref==='string'&&ref&&reloadZone){
    const leave=make(caption,'Lesepilot bewusst verlassen',async origin=>{
      const pending=preferences.roomPilotPending;
      if(!roomPilotEnabled(zone,preferences)||pending?.busy||!current())return;
      const bound={...zone.scope},token={zone_id:bound.zone_id,tag:bound.tag,zone,busy:true,kind:'exit'};
      preferences.roomPilotPending=token;origin.disabled=true;
      pausePilotWriters('Beenden des lesenden Piloten wird geprüft …');
      const live=()=>current()&&origin.isConnected&&preferences.roomPilotPending===token&&
        ['zone_id','tag','anchor','revision','snapshot_id'].every(k=>zone.scope[k]===bound[k]);
      try{
        const result=await serviceRequest('zone-services',{mode:'room-pilot-exit',ref,zone_id:bound.zone_id,label_id:bound.tag},AbortSignal.timeout(30000));
        if(live()&&result?.status==='room-pilot-exited'&&result.mode==='room-pilot-exit'&&result.ref===ref&&
           result.zone_id===bound.zone_id&&result.label_id===bound.tag&&result.room_pilot_active===false){
          if(currentPilotScope(preferences.roomPilot))delete preferences.roomPilot;
          delete preferences.roomPilotBinding;zone.roomDashboard=null;
          preferences.roomPilotPending={...token,busy:false,exitAccepted:true};
          preferences.section='house';preferences.module=null;
          void Promise.resolve(reloadZone()).catch(()=>{});return;
        }
      }catch{}
      if(preferences.roomPilotPending===token)preferences.roomPilotPending={...token,busy:false};
      if(current()&&origin.isConnected){
        pausePilotWriters('Beenden nicht bestätigt. Der lesende Scope bleibt gesperrt.');
        goZone?.(bound.zone_id);
      }
    });
    leave.dataset.roomPilotExit='';
    if(preferences.roomPilotPending?.busy)leave.disabled=true;
  }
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
  if(pilotActive)readings.hidden=true;
  readings.setAttribute('aria-label','Aktuelle Meldungen');readings.setAttribute('role','group');
  let lightField,presenceField,presenceModule,luxField;
  const roomFields=[];
  const updateMetric=(field,text)=>{
    if(!field||field.textContent===text)return;
    field.textContent=text;
    deviceSymbol?.(field,icon[field.dataset.signal]);
  };
  for(const [kind,text] of [['presence',signalText(presenceAttention(zone,view).state)],['light',lightReportText(view.lights)],
    ['lux',view.groups.lux.length===1?view.lux??'Helligkeit offen':null],...roomSummary(zone,house).map(value=>['climate',value])]){
    if(!text)continue;
    const field=append(readings,'span','ps-reading',text);
    field.dataset.signal=kind;
    if(kind==='light')lightField=field;
    if(kind==='lux')luxField=field;
    if(kind==='climate')roomFields.push(field);
    if(kind==='presence'){presenceField=field;field.dataset.presence=presenceAttention(zone,view).state??'unknown';}
    deviceSymbol?.(field,icon[kind]);
  }
  if(selected&&brain){
    const dock=append(detail,'section','ps-zone-segment');
    dock.hidden=true;dock.setAttribute('aria-label','Brain · '+zone.title);
  }
  if(!pilotActive)healthPanel(detail,'zone',zone.scope);
  const command=append(detail,'section','ps-zone-command');
  if(pilotActive){command.hidden=true;command.inert=true;}
  command.setAttribute('aria-labelledby','ps-zone-command-heading');
  const heading=append(command,'h3','','Zonensteuerung');
  heading.id='ps-zone-command-heading';
  const primary=append(command,'div','ps-z-tabs');
  primary.dataset.group='config-topics';
  primary.setAttribute('role','group');primary.setAttribute('aria-label','Anwesenheit, Licht, Musik und Klima');
  const directControls=append(command,'div','ps-z-tabs');
  directControls.setAttribute('role','group');directControls.setAttribute('aria-label','Geräte und bestehende Verwaltung');
  // Explicit local switch helpers retain their HA identity. A switch is
  // never treated as a master for the zone or for matching names.
  const switches=view.groups.light.filter(e=>e.row.domain==='input_boolean');
  // Borrow the actual module card while open. A member must have only one
  // direct control and one focus/receipt destination in the zone workspace.
  function quickStrip(){
    if(pilotActive||!actions?.openQuick)return;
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
  if(!pilotActive&&zone.aggregates?.size){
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
  const moduleHeading=append(detail,'h3','ps-z-options-title','Weitere Ansichten');
  moduleHeading.id='ps-modules-title';
  const options=append(detail,'div','ps-z-tabs');
  if(pilotActive){moduleHeading.hidden=true;options.hidden=true;options.inert=true;}
  options.setAttribute('role','group');options.setAttribute('aria-labelledby',moduleHeading.id);
  options.dataset.group='modules';
  const buttons=new Map(),topicCards=new Map();
  const names=zoneModuleNames(!!ref,switches.length>0);
  const topics=new Map([['presence','Anwesenheit'],['light','Licht'],['mood','Musik'],['climate','Klima']]);
  const primaryLabels=new Map([['switches','Schalthelfer'],['more','Geräte'],['rules','Automationen'],['manage','Verwalten']]);
  const counts={more:devices.length,rules:view.rules.length,switches:switches.length};
  const defaultTab=()=>{
    const saved=storage.get(key);
    return buttons.has(saved)?saved:view.groups.light.length?'light':view.rules.length?'rules':'presence';
  };
  for(const id of new Set([...topics.keys(),...primaryLabels.keys(),...Object.keys(names)])){
    if(!names[id])continue;
    const label=topics.get(id)??primaryLabels.get(id)??names[id];
    const b=make(topics.has(id)?primary:primaryLabels.has(id)?directControls:options,label,()=>draw(id,true));
    if(topics.has(id)){
      b.dataset.configTopic=id;
      b.textContent='';
      const title=append(b,'span','ps-topic-title',label);
      deviceSymbol?.(title,icon[id]);
      const rows=Array.from({length:3},()=>append(b,'span','ps-topic-reading'));
      topicCards.set(id,{button:b,rows});
    }
    if(['lux','time'].includes(id))b.dataset.configAlias='light';
    if(id==='switches')b.dataset.configAlias='presence';
    if(Object.hasOwn(counts,id)){
      b.dataset.count=String(counts[id]);
      append(b,'span','ps-z-quantity',String(counts[id]));
    }
    if(id==='rules')b.title='Zugeordnete Automationen und Verbindungen prüfen';
    if(id==='manage')b.title='Zuordnungen, Sammelsensoren und Helfer verwalten';
    b.dataset.module=id;buttons.set(id,b);
    b.setAttribute('aria-controls','ps-module-body');
    if(!topics.has(id))deviceSymbol?.(b,icon[id]);
  }
  const timerBinding=topicTimer(zone,view,zones);
  let captionTick,airDetail;
  function paintTopics(){
    const timer=timerSummary(zone,view,timerBinding);
    const air=airSummary(zone);
    if(airDetail&&airDetail.textContent!==air.detail)airDetail.textContent=air.detail;
    const summaries=topicSummaries(zone,view,house,timer.text,air.caption);
    for(const [id,{button,rows}] of topicCards){
      const values=summaries.get(id);
      button.setAttribute('aria-label',[topics.get(id),...values].filter(Boolean).join(' · '));
      rows.forEach((row,i)=>{
        const value=values[i]??'';
        row.hidden=!value;
        if(row.textContent!==value)row.textContent=value;
      });
    }
    // Only the next visible timer change or native comparison expiry.
    // No polling, no progression to "free" and no detached refresh.
    const tick=Math.min(timer.refreshIn||Infinity,air.refreshIn||Infinity);
    if(captionTick!==undefined)doc.defaultView.clearTimeout?.(captionTick);
    captionTick=Number.isFinite(tick)?doc.defaultView?.setTimeout?.(()=>{
      if(current()&&primary.isConnected)paintTopics();
    },tick):undefined;
  }
  paintTopics();
  const plan=modulePlan(zone,view);
  const moduleConflicts=new Set(),reviewedLightTargets=new Map();
  for(const rule of plan.lightRules){
    const recipe=rule.program.recipe;
    if(!rule.managed||!recipe||!['light.turn_on','light.turn_off'].includes(recipe.action))continue;
    const target=plan.lights.find(e=>e.row.entity_id===recipe.target)?.row;
    if(!target)continue;
    if(!reviewedLightTargets.has(target))reviewedLightTargets.set(target,lightTargetReview(zone,view,target,zones));
    const review=reviewedLightTargets.get(target);
    if(review?.competing||review?.opposing)moduleConflicts.add(rule.program);
  }
  if(!pilotActive)edit?.onModules?.(plan.lights,view.moduleRoutes,moduleConflicts);
  const reuseHints=new Map();
  for(const kind of ['presence','lux','temperature','humidity','climate','presence_helper','timer','duration','duration_seconds','threshold','brightness']){
    const status=reuseStatus(zone,view,kind);
    for(const c of [...status.existing,...status.candidates]){
      if(c.basis===undefined)continue; // No approved census in an older view.
      const rename=c===status.recommended&&c.suggestedName&&c.rank>=2&&!c.shared;
      if(c.direct&&c.local&&!rename)continue;
      reuseHints.set(c.entity_id,{...c,rename:rename?c.suggestedName:null});
    }
  }
  const openTags=new Set([...(zone.hints??[]),...(zone.helperHints??[]),...reuseHints.values()].map(h=>h.entity_id)).size;
  // A partial house-wide read is not evidence of a missing local rule.
  // A jump into the existing review is navigation only. Never request a
  // second snapshot implicitly or discard a mounted management form here.
  let labelReport,reviewButton,tagJump;
  if(openTags||zone.hintsIncomplete||zone.anchorReview){
    const title=openTags?'Zuordnung prüfen · '+openTags:'Labelprüfung im Haus offen';
    const jump=make(directControls,title,()=>{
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
      const b=make(directControls,'Zonenabschluss ansehen',origin=>show(end,origin));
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
  panel.id='ps-module-body';panel.setAttribute('role','region');panel.setAttribute('aria-labelledby','ps-module-heading');
  if(pilotActive)roomPilot=mountRoomPilot({panel,zone,view,devices,current,visit,format,project:z=>{
    if(!roomPilotReady(z,preferences))return null;
    const p=roomProjection(z);
    return p?.role_confirmation==='native-dashboard'?p:null;
  }});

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
          const relation=scene.callers?.includes(rule)?' · Ruft Szene auf':scene.listeners?.includes(rule)?' · Kann auf Szene reagieren':'';
          make(group,'Regel mit Szenenbezug · '+(alsoDirect?'auch direkt · ':'')+captionFor(rule)+relation,b=>show(rule,b));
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
    buch:'Automatikbesitz',impulsbuch:'Impulsbuch für den gestuften Nachlauf',
    tageslicht_schaetzer:'Tageslichtschätzung · kein physischer Lux-Sensor',tageslicht_kandidat:'Tageslicht-Abschaltkandidat',
    basisnachlauf:'Basis des Nachlaufmakros',adaptives_maximum:'Maximum-Parameter des Nachlaufmakros'};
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
    // The existing exact rule-run read optionally exposes bounded timer
    // argument evidence. Unassigned hints and single-light reads stay unchanged.
    const timerDetails=!!rule&&!light&&rule.refs?.some(r=>r.domain==='timer');
    const body={ref,mode:'rule-run',zone_id,label_id,member_id,entity_id,revision,...(timerDetails?{timer_details:true}:{})};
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
  const retainedHints=new Set(),ruleHintObservers=new Set();
  const ruleHintLabel=hint=>hint.entity_id+(retainedHints.has(hint.entity_id)?
    ' · Bewusst belassen · Erneut prüfen':' · Zonenlabel prüfen');
  function addHintTarget(role,id,target){
    if(!hintTargets.has(role))hintTargets.set(role,new Map());
    hintTargets.get(role).set(id,target);
  }
  // Resolve at click time. A decision may have changed since the plan was
  // drawn. Once everything is retained the first entry still offers review.
  function adaptiveBindings(rule){
    const p=rule.program;
    if(!p.adaptiveParameters?.length||!rule.revision||p.startRevision!==rule.revision||
       !zone.programs.includes(p)||p.row!==rule.row||rule.row.snapshot_id!==zone.scope.snapshot_id||
       p.graph&&(p.graph.rule_id!==rule.id||p.graph.rule_revision!==rule.revision||
       !['zone_id','revision','snapshot_id'].every(k=>p.graph.scope?.[k]===zone.scope[k])))return [];
    return p.adaptiveParameters.filter(({row,timer})=>row.snapshot_id===zone.scope.snapshot_id&&
      timer.snapshot_id===zone.scope.snapshot_id&&zone.input.deviceContent.entity_metadata.includes(row)&&
      zone.input.deviceContent.entity_metadata.includes(timer));
  }

  function lightContext(rule){
    const p=rule.program,c=p.lightBindings;
    if(!c||!zone.programs.includes(p)||p.row!==rule.row||rule.row.snapshot_id!==zone.scope.snapshot_id||
       rule.revision!==p.startRevision||p.graph?.rule_revision!==rule.revision||
       p.graph?.rule_id!==rule.id||!['zone_id','revision','snapshot_id'].every(k=>p.graph.scope?.[k]===zone.scope[k]))return null;
    return c;
  }
  function contextValue(item){
    if(!item)return null;
    const {row}=item;
    if(row.snapshot_id!==zone.scope.snapshot_id||!zone.input.deviceContent.entity_metadata.includes(row))return null;
    return zone.input.scopeAliasInput.preparation.registry_member_links.find(l=>
      l.member_id===row.member_id&&l.entity_id===row.entity_id)?.stock_member??null;
  }
  // A present-day comparison is not the condition verdict in a trace.
  // Units and valid reports must agree before a numeric relation is shown.
  function contextNumber(item){
    const value=contextValue(item);
    return item&&known(value?.state)&&value.unit===item.unit&&Number.isFinite(value.numeric)?value.numeric:null;
  }
  function comparisonObservation(comp){
    if(comp.source.unit!==comp.goal.unit)return 'Aktueller Vergleich offen: Einheiten gehen nicht zusammen.';
    const actual=contextNumber(comp.source),target=contextNumber(comp.goal);
    if(actual===null||target===null)return 'Aktueller Vergleich offen: Mess- oder Zielwert fehlt.';
    const meets=comp.direction==='below'?actual<target:actual>target;
    if(comp.origin==='trigger')return 'Wert liegt aktuell '+(actual===target?'genau an der Schwelle':actual<target?'unter der Schwelle':'über der Schwelle')+'; ein Schwellendurchgang ist damit nicht belegt.';
    return 'Aktueller Zahlenvergleich '+(meets?'erfüllt':'nicht erfüllt')+'; tatsächliche Zweigauswertung offen (letzte HA-Meldungen, kein Laufbeleg).';
  }
  function contextReport(item){
    const value=contextValue(item);
    if(!item)return 'Zuordnung offen';
    if(!value||!known(value.state))return value?format(value):'Unbekannt';
    if(Number.isFinite(value.numeric))return value.unit!==item.unit?
      format(value)+' · Einheit der Regelzuordnung prüfen':value.numeric+' '+(item.unit??'Einheit fehlt');
    return format(value);
  }
  function comparisonHeading(comp){
    const effect=comp.effect==='light.turn_on'?'Einschaltgrenze':comp.effect==='light.turn_off'?'Ausschaltgrenze':'Startanfrage · Wirkung nicht belegt';
    return (comp.kind==='lux_gate'?'Lux-Schaltschwelle':'Prozent-Messvergleich · keine Dimmleistung')+' · '+effect;
  }
  function comparisonValues(comp){
    return name(comp.source.row)+' · HA-Meldung '+contextReport(comp.source)+
      (comp.direction==='below'?' · Konfiguration: < ':' · Konfiguration: > ')+name(comp.goal.row)+' · Ziel '+contextReport(comp.goal)+
      ' · '+(comp.origin==='trigger'?'Schwellendurchgang · Auslöser':'Bedingung')+' · Kein Laufbeleg · '+comparisonObservation(comp)+
      (comp.editable?'':comp.effect==='request'?' · Nur Originalregel; keine direkte Schaltwirkung belegt.':
        ' · Einheit prüfen; Ziel nur lesend; keine Umdeutung.');
  }
  const planLabels={main:'Leuchtenzustand',raw:'Innenmessung',ref:'Raumreferenz',goal:'Zieldeckung',
    outside:'Außenbezug',estimate:'Tageslichtschätzung',candidate:'Abschaltkandidat',
    latch:'Merkschalter (Latch)',presence:'Präsenz',allowed:'Freigabe',hae:'HAE-Helfer',
    manual:'Manuelle Sperre',owned_flag:'Automatikbesitz',enable:'Dimmfreigabe'};
  const planNumbers=new Set(['raw','ref','goal','outside','estimate']);
  function lightPlanStatus(rule,plan){
    const {roles,others,otherTotal}=plan,notes=[];
    const state=key=>contextValue(roles[key])?.state;
    const valid=(key,item)=>{
      if(!planNumbers.has(key))return ['on','off'].includes(contextValue(item)?.state);
      const n=contextNumber(item);
      return n!==null&&n>=0&&(key!=='ref'||n>0)&&(key!=='goal'||n<=100);
    };
    const samples=others.map(contextValue),active=samples.filter(v=>v?.state==='on').length;
    if(rule.state==='off')notes.push('Regel deaktiviert laut HA (beim Einlesen).');
    else if(rule.state!=='on')notes.push('Regelstatus offen.');
    // The neutral declaration proves roles, not the implementation of the
    // external HA macro. Do not equate any reported flag with a taken branch.
    if(active)notes.push('Möglicher Pausenhinweis · Weitere Lichtquellen melden EIN ('+active+' von '+otherTotal+
        '). Ob der Tageslichtanteil trennbar ist, bleibt offen; kein Sensorfehler nachgewiesen.');
    if(others.length!==otherTotal||samples.some(v=>!['on','off'].includes(v?.state)))
      notes.push('Nebenleuchten nicht vollständig zugeordnet oder gemeldet · Zuordnung prüfen.');
    if(state('enable')==='off')notes.push('Möglicher Pausenhinweis · Dimmfreigabe AUS gemeldet.');
    if(state('manual')==='on')notes.push('Möglicher Pausenhinweis · Manuelle Sperre EIN gemeldet.');
    // Other declared helpers are reported, not evaluated as macro branches.
    if(state('presence')==='off')notes.push('Präsenz AUS gemeldet.');
    if(state('allowed')==='off')notes.push('Freigabe AUS gemeldet.');
    if(state('hae')==='off')notes.push('HAE-Helfer AUS gemeldet.');
    if(state('owned_flag')==='off')notes.push('Automatikbesitz AUS gemeldet.');
    if(!roles.estimate)notes.push('Tageslichtschätzung nicht lokal zugeordnet · Bestehenden Labelhinweis und HA-Quelle prüfen.');
    else if(!valid('estimate',roles.estimate))
      notes.push(contextNumber(roles.estimate)!==null?
        'Tageslichtschätzung unplausibel · Gemeldeter Luxwert unter null; Quelle prüfen.':
        'Tageslichtschätzung fehlt · Native Verfügbarkeit, Messfrische und Quellen prüfen; kein Defekt nachgewiesen.');
    const unknown=Object.entries(roles).filter(([key,item])=>key!=='estimate'&&!valid(key,item))
      .map(([key,item])=>planLabels[key]+' ('+(!item?'Zuordnung offen':
        planNumbers.has(key)&&contextNumber(item)!==null?'Wert außerhalb des vorgesehenen Bereichs':'Meldung offen')+')');
    if(unknown.length)notes.push('Weitere Eingänge offen: '+unknown.join(', ')+'.');
    if(!notes.length)notes.push('Konfigurierte Eingänge gemeldet.');
    notes.push('Tatsächlicher Regelschritt und Wirkung bleiben offen · keine Makroauswertung.');
    return notes.join(' ');
  }
  function lightPlanReadings(plan){
    const {roles}=plan,report=contextReport;
    const main=contextValue(roles.main);
    // An extinguished light can retain a previous HA brightness attribute.
    // Only the reported current ON state qualifies a current dim reading.
    const dim=main?.state==='on'&&Number.isFinite(main.brightnessPct)?
      main.brightnessPct+' %':main?.state==='off'?'kein aktueller Dimmwert (AUS gemeldet)':'Unbekannt';
    return [
      'Innenmessung '+report(roles.raw),'Raumreferenz '+report(roles.ref),'Zieldeckung '+report(roles.goal),
      'Außenbezug '+report(roles.outside),'Tageslichtschätzung '+report(roles.estimate),
      'Abschaltkandidat '+report(roles.candidate),
      'Hauptleuchte '+(main?.state==='on'?'EIN gemeldet':main?.state==='off'?'AUS gemeldet':main?format(main):'Zuordnung offen'),
      'Leuchten-Dimmwert '+dim
    ].join(' · ');
  }
  function showLightContext(box,rule){
    const c=lightContext(rule);
    if(!c)return;
    const line=append(box,'div','ps-z-meta');
    line.dataset.lightContext=rule.id;
    const report=contextReport;
    function bind(parent,read,id){
      const el=append(parent,'small','ps-z-meta',read());el.dataset.liveCaption=id??'';
      liveLabels.set(el,()=>{el.textContent=read();});
    }
    for(const comp of c.comparisons){
      append(line,'strong','',comparisonHeading(comp));
      bind(line,()=>comparisonValues(comp));
    }
    if(c.plan){
      const {roles}=c.plan;
      append(line,'strong','','Deklarierte dynamische Zielwertregelung · HA führt aus');
      bind(line,()=>lightPlanReadings(c.plan));
      bind(line,()=>['Dimmfreigabe '+report(roles.enable),'Manuelle Sperre '+report(roles.manual),
        'Präsenz '+report(roles.presence),'Freigabe '+report(roles.allowed),'HAE-Helfer '+report(roles.hae),
        'Automatikbesitz '+report(roles.owned_flag)].join(' · '));
      bind(line,()=>lightPlanStatus(rule,c.plan));
      append(line,'small','ps-z-meta','Schätzung, gemessene Innenlux, konfigurierte Raumreferenz, Zieldeckung und aktueller Leuchten-Dimmwert sind unterschiedliche Größen. Das tatsächliche Lux-Soll und der berechnete Regelschritt bleiben ohne Makro-/Laufnachweis offen. Kein nachgebauter Regler.');
    }
  }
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
      if(zone.hints?.some(h=>h.entity_id===id))for(const listener of ruleHintObservers)listener();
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
    for(const [id,c] of reuseHints){
      if(filter&&filter.entity_id!==id&&!c.rules.some(r=>r.entity_id===filter.entity_id))continue;
      if(!bySource.has(id))bySource.set(id,new Map());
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
        const candidate=reuseHints.get(id);
        if(candidate){
          addHintTarget('reuse',id,li);
          append(li,'strong','',candidate.name===id?id:candidate.name+' · '+id);
          append(li,'small','ps-z-meta',candidate.reason+' · '+(candidate.shared?
            'Mehrere Zonenbezüge · keine Änderung vorgeschlagen':candidate.reported?'Meldung im Bestand':'Meldung offen'));
          if(candidate.rules.length)append(li,'small','ps-z-meta',
            'Konfigurierte Regeln: '+candidate.rules.map(r=>r.entity_id).join(', ')+'. Kein Laufbeleg.');
          if(candidate.sources?.length)append(li,'small','ps-z-meta','Native Quellen: '+candidate.sources.map(r=>r.entity_id).join(', '));
        }
        const review=hintReview(li,id);
        if(candidate){
          if(!candidate.direct)append(review,'small','ps-z-meta',
            candidate.shared||!candidate.roleCertain?'Zonenlabel-Zuordnung offen, bitte nur bewusst prüfen.':
            'Separater Vorschlag: natives Label „'+zone.title+'“ prüfen. Andere Zonenbezüge bleiben bestehen.');
          if(candidate.rename)append(review,'small','ps-z-meta',
            'Optionale separate Benennung: '+candidate.rename+' · Entitäts-ID bleibt '+id+'.');
          if(zone.brainLabelTargets?.length&&!candidate.direct)append(review,'small','ps-z-meta',
            'Betroffene mögliche Label-Aktionen: '+[...new Set(zone.brainLabelTargets.map(r=>r.automation))].join(', ')+' · Empfängermenge nicht geprüft.');
        }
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
  const roleHint=role=>role==='reuse'?[role,'Vorhandene Quellen',new Set(reuseHints.keys())]:[role,helperLabels[role],new Set((zone.helperHints??[]).filter(h=>h.role===role).map(h=>h.entity_id))];
  const luxHint=roleHint('lux'),suggestedLux=luxHint[2].size;
  function hintCaption([role,title,ids],withUnit=false){
    const kept=[...ids].filter(id=>retainedHints.has(id)).length;
    const unit=!kept&&withUnit&&role==='rule'?(ids.size===1?' Regel':' Regeln'):'';
    return title+hintSuffix(ids.size,kept)+unit;
  }
  const gates=['erlauben','sperre'].map(roleHint);
  const moduleHints={
    light:[ruleHint,roleHint('buch'),roleHint('tageslicht_schaetzer'),roleHint('tageslicht_kandidat'),...gates],
    switches:gates,
    presence:[ruleHint,roleHint('nachlauf'),roleHint('maximalnachlauf'),roleHint('basisnachlauf'),roleHint('adaptives_maximum'),roleHint('impulsbuch'),...gates],
    lux:[luxHint,roleHint('lux_grenze_entitaet'),roleHint('tageslicht_schaetzer'),roleHint('tageslicht_kandidat')]
  };
  const hintOrigins=new Map();
  // Navigation to the existing native-label review, not a new rule or
  // a direct call to Home Assistant. The snapshot owns the exact receipt.
  function openExistingRuleHint(hint,origin){
    if(!current()||!origin?.isConnected||origin.disabled||!zone.hints?.includes(hint)||
       hint.zone_id!==zone.scope.zone_id||hint.label_id!==zone.scope.tag||
       zone.hints.some(other=>other!==hint&&(other.entity_id===hint.entity_id||other.member_id===hint.member_id)))return false;
    if(panel.querySelector('[data-dirty-helper="true"]')||edit?.canLeave?.()===false){
      if(!origin.nextElementSibling?.classList?.contains('ps-helper-busy'))
        append(origin.parentElement,'small','ps-helper-busy','Offenen Entwurf zuerst abschließen.');
      return false;
    }
    const from=preferences.section,module=panel.dataset.active;
    if(module!=='rules'||ruleFilter)draw('rules',true);
    else if(from!=='rules')section('rules');
    const card=hintTargets.get('rule')?.get(hint.entity_id);
    if(!card?.isConnected)return false;
    card.querySelector('[data-rule-hint-return]')?.remove();
    const back=make(card,from==='brain'?'Zurück zum Brain':'Zurück zur Konfiguration',button=>{
      if(!current())return;
      if(from==='brain')section('brain');
      else if(module!=='rules')draw(module,true);
      const local=hintOrigins.get('rule:'+hint.entity_id);
      const target=from==='brain'||origin.dataset.brainRuleHint?origin:local??origin;
      if(target?.isConnected)visit(target);
      if(button.isConnected)button.remove();
    },'ps-hint-back');
    back.dataset.ruleHintReturn='';
    return visit(card);
  }
  function showModuleHints(id,parent=panel){
    const candidates=moduleHints[id]?.filter(([,,ids])=>ids.size);
    if(!candidates?.length)return;
    const notice=append(parent,'div','ps-module-hints');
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
    if(candidates.includes(ruleHint)){
      const detail=append(notice,'details','ps-helper-set');
      append(detail,'summary','','Bestehende Regeln einzeln prüfen');
      for(const hint of zone.hints??[]){
        const b=make(detail,ruleHintLabel(hint),origin=>openExistingRuleHint(hint,origin));
        b.dataset.existingRuleHint=hint.entity_id;
        hintOrigins.set('rule:'+hint.entity_id,b);
      }
    }
    return candidates.some(hasOpen);
  }
  let planView,planOrigin;
  function planShortcut(id,parent=panel){
    planOrigin=make(parent,'Modulplan ansehen',()=>{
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
  // The target selector and the full 'Warum?' card use this same
  // already-qualified warning. Unknown or partial paths stay unclaimed.
  const competingLightCaption='Mehrere Regeln für dieselbe Funktion. Aktivierung und Zeitfenster einzeln prüfen.';
  function opposingLightCaption(review){
    if(!review?.opposing)return null;
    const [a,b]=review.opposing;
    return 'Möglicher Gegenbefehl · '+captionFor(a.row)+' / '+captionFor(b.row)+
      ' · Gleicher Präsenzwechsel, überlappende Zeiten und gegensätzliche Lichtbefehle. Priorität in HA prüfen.';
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
    const opposition=opposingLightCaption(review);
    if(opposition)append(box,'div','ps-z-meta',opposition);
    else if(review.checkOff){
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
      if(review.competing)info(competingLightCaption);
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
    moduleHelpers('plan',box);
    if(reloadZone&&ref)make(bar,'Quellen & Helfer verwalten',()=>draw('manage',true));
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
  // The projected trigger indices and action step belong to the same
  // native revision. These captions explain configuration, not execution.
  const stepNumber=id=>Number(id.slice(1))+1;
  const binaryCaption=s=>s==='on'?'Ein':'Aus';
  function triggerCaption(t){
    const title='Auslöser '+stepNumber(t.node)+(t.position?' (HA-Auslöser '+t.position+')':'');
    if(t.operation!=='state')return title+' · '+stepCaption(t.operation);
    const {from,to}=t.transition??{};
    return title+' · '+(from&&to?binaryCaption(from)+' → '+binaryCaption(to):
      to?'Zielzustand '+binaryCaption(to)+' (Ausgang offen)':from?'Ausgangszustand '+binaryCaption(from)+' (Ziel offen)':'Zustandswechsel · Richtung offen');
  }
  const actionCaption=route=>'Schritt '+stepNumber(route.node)+' · '+stepCaption(route.operation)+
    (route.branch?' · '+route.branch:'');
  // One set of mounted reports per visible module, fed by the existing
  // accepted stock rows. No independent read, polling or draft owner.
  function configReport(box,rows,read){
    const line=append(box,'div','ps-z-meta');
    const update=()=>{if(current()&&line.isConnected){const text=read();if(line.textContent!==text)line.textContent=text;}};
    for(const row of new Set(rows)){
      if(!routeReports.has(row.member_id))routeReports.set(row.member_id,new Set());
      routeReports.get(row.member_id).add(update);
    }
    update();
    return line;
  }
  function configReading(row,value,expected=null){
    if(row===zone.input.scopeAliasInput.presenceAnchor.alias){
      const record=zone.input.scopeAliasInput.presenceAnchor.record;
      value=record?.entity?.entity_id===row.entity_id&&record.snapshot_id===zone.scope.snapshot_id?record.entity:null;
    }
    if(value?.state==='unavailable')return 'Nicht verfügbar';
    if(!known(value?.state))return 'Unbekannt';
    if(row.domain==='timer')return timerReport(view,row,value,format);
    if(expected&&value.unit!==expected)return 'Einheit offen';
    if(Number.isFinite(value.numeric)&&value.unit)return value.numeric+' '+value.unit;
    if(expected)return 'Wert offen';
    if(value.state==='on')return 'Ein'+(row.domain==='light'&&value.brightnessPct!=null?' · Dimmwert '+value.brightnessPct+' %':'');
    return value.state==='off'?'Aus':format(value);
  }
  function moduleSettings(r,route){
    if(route.program!==r.program||!view.moduleRoutes.includes(route)||
       brainLineRule(zone,view.rules,zone.scope,r.id,r.revision)!==r)return [];
    const {graph,parameters}=r.program;
    const result=[];
    for(const field of route.parameters){
      if(!parameters.includes(field)||!Object.hasOwn(helperRoles,field.role))continue;
      const [unit,min,max]=helperRoles[field.role],node=graph.nodes.find(n=>n.node_id===field.node);
      if(field.unit!==unit||!node)continue;
      const expected=field.role==='duration'?route.triggerSteps.find(t=>t.node===field.node)?.sources:
        field.role==='threshold'&&route.conditionSteps.includes(field.node)?route.gateRows:
        field.role==='brightness'&&route.node===field.node&&route.operation==='light.turn_on'?route.targets:null;
      const source=expected?.find(row=>row.entity_id===field.entity);
      const ids=node.member_ids??(node.member_id?[node.member_id]:[]);
      if(!source||!ids.includes(source.member_id)||node.kind!==({duration:'trigger',threshold:'condition',brightness:'action'})[field.role])continue;
      if(Object.hasOwn(field,'helper')){
        const refs=stepLinks(zone,r,field.node);
        const helper=refs.find(row=>row.domain==='input_number'&&row.entity_id===field.helper);
        if(!helper||ids.length!==2||!ids.includes(helper.member_id)||helper===source||
           !view.helpers.has(helper)||r.samples.get(helper)!==view.helpers.get(helper)||Object.hasOwn(field,'value'))continue;
        result.push({field,source,helper});
      }else if(ids.length===1&&Number.isSafeInteger(field.value)&&field.value>=min&&field.value<=max)
        result.push({field,source,helper:null});
    }
    return result;
  }
  function editableModuleRoute(r,route){
    const p=r.program,recipe=p.recipe;
    if(!recipe||!edit?.canEdit?.(p)||!r.managed||r.state!=='on'||r.partial||route.partial||
       route.from!=='presence'||route.to!=='light'||route.sources.length!==1||route.targets.length!==1||
       route.triggerSteps.length!==1||route.operation!==recipe.action||route.targets[0].entity_id!==recipe.target||
       route.sources[0].entity_id!==(recipe.presence_source??zone.scope.anchor)||
       brainLineRule(zone,view.rules,zone.scope,r.id,r.revision)!==r)return false;
    const i=p.graph.nodes.findIndex(n=>n.node_id===route.triggerSteps[0].node);
    if(p.moduleSteps[i]?.change!==recipe.when)return false;
    // The existing standard-EIN shortcut already opens this same editor.
    if(recipe.when==='entered'&&!recipe.presence_source&&recipe.action==='light.turn_on')return false;
    const chosen=ruleHelperChoices(zone);
    return Object.entries(recipe.helpers??{}).every(([role,id])=>chosen[role]?.has(id));
  }
  function moduleConfiguration(line,r,route,helpers,jump){
    if(route.to!=='light'&&!(route.from==='presence'&&['helper','timer'].includes(route.to)))return;
    const settings=append(line,'div','ps-z-meta');settings.dataset.moduleConfig='';
    append(settings,'strong','','Zugeordnete Konfiguration · Istmeldungen');
    const reading=(role,row,value,expected)=>configReport(settings,[row],()=>role+' · '+row.entity_id+' · '+configReading(row,value,expected));
    const sample=row=>r.samples.get(row);
    for(const row of route.sources)reading(route.from==='presence'?'Präsenzquelle':'Auslöserquelle',row,sample(row));
    for(const row of route.targets)reading('Zielmeldung',row,sample(row));
    for(const row of route.gateRows){
      if(row.domain==='sensor'&&row.device_class==='illuminance')reading('Helligkeitsmessung',row,sample(row),'lx');
      else reading('Bedingung · Meldung',row,sample(row));
    }
    for(const {field,helper} of moduleSettings(r,route)){
      const title=field.role==='brightness'?'Dimmvorgabe':field.role==='duration'&&field.when==='left'?'Nachlauf · Dauer':field.title;
      if(!helper){append(settings,'div','ps-z-meta',title+' · '+field.value+' '+field.unit+' fest · Schritt '+stepNumber(field.node));continue;}
      configReport(settings,[helper],()=>title+' · '+helper.entity_id+' · '+configReading(helper,sample(helper),field.unit)+' · Schritt '+stepNumber(field.node));
      const b=make(settings,'Zugeordneten Helfer prüfen · '+title,origin=>{
        if(!moduleSettings(r,route).some(b=>b.field===field&&b.helper===helper))return;
        const existing=helpers.get(helper);
        if(!existing?.isConnected)return;
        existing.open=true;jump(origin,existing.querySelector('summary'));
      });
      b.dataset.moduleHelper=helper.entity_id;
      b.setAttribute('aria-label',b.textContent+' · '+helper.entity_id+' · Schritt '+stepNumber(field.node));
    }
    if(editableModuleRoute(r,route)){
      const b=make(settings,'Bestehende Regel mit diesen Einstellungen prüfen',origin=>{
        if(editableModuleRoute(r,route))edit.open(r.program,origin);
      });
      b.dataset.moduleEditRule=r.id;
    }
    append(settings,'small','ps-z-meta','Istmeldungen sind keine Laufbelege. Der vorhandene Helferentwurf oder Regeleditor prüft Änderungen separat.');
  }
  function endExcerpt(parent,r){
    const summary=configuredEndExcerpt(zone,view.rules,r);
    if(!summary)return;
    const box=append(parent,'div','ps-z-meta');
    box.dataset.configuredEndExcerpt=r.id;
    append(box,'strong','','Timer und Abschalten · Konfigurationsausschnitt');
    append(box,'div','','Auslöser sind Alternativen, keine Abfolge.');
    for(const entry of summary.sources)append(box,'div','','Auslöser '+entry.position+
      (entry.haPosition?' (HA-Auslöser '+entry.haPosition+')':'')+' · '+entry.text);
    for(const entry of summary.helpers)append(box,'div','','Schritt '+entry.position+
      ' · Abschaltbefehl vorgesehen · Lokaler Boolean-Helfer '+entry.entity);
    append(box,'div','',(summary.open.length?'Nicht ausgewertet: '+summary.open.join(', ')+'. ':'')+
      'Kein Beleg für protokollierten Befehl oder beobachteten Zustandswechsel. Wirkung und vollständiger Weg offen.');
  }
  // One local rule can cover several modules. Link the mounted path directly:
  // opening a managed rule through goRule would open its editor instead.
  function moduleRow(paths,r,path,summary,roles,state,helpers){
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
    endExcerpt(entry,r);
    if(assigned.length){
      append(entry,'strong','','Zugeordnete Blueprint-Eingänge');
      const inputs=append(entry,'ul');
      for(const {role,row} of assigned){
        const line=append(inputs,'li','',helperLabels[role]+' · '+row.entity_id);
        if(['input_number','timer','input_boolean','sensor'].includes(row.domain)&&r.samples.has(row)){
          configReport(line,[row],()=> 'Istmeldung · '+configReading(row,r.samples.get(row))+' · Zweig offen');
          const b=make(line,'Gebundenen Eingang prüfen',origin=>{
            if(!blueprintBindings(r).some(input=>input.role===role&&input.row===row))return;
            const existing=helpers.get(row);
            if(existing?.isConnected){existing.open=true;jump(origin,existing.querySelector('summary'));}
            else show(row,origin);
          });
          b.dataset.moduleBlueprintInput=row.entity_id;
          b.setAttribute('aria-label',b.textContent+' · '+row.entity_id);
        }
      }
    }
    for(const route of routes){
      const {from,to,gates,sources,targets,gateRows}=route;
      const line=append(entry,'div','ps-z-meta');
      line.dataset.moduleActionStep=route.node;
      append(line,'strong','',[from,...gates,to].map(k=>facets[k]).join(' → ')+' · '+actionCaption(route));
      const ids=rows=>rows.map(r=>r.entity_id).join(', ');
      const target=route.mediaVia==='controller'?'Zentrale Steuerung · '+route.mediaIntent:ids(targets);
      append(line,'div','',' · '+ids(sources)+' → '+target);
      if(route.triggerSteps.length>1)append(line,'small','','Alternative Auslöser');
      for(const t of route.triggerSteps)append(line,'div','',triggerCaption(t)+' · '+ids(t.sources));
      if(gateRows.length)append(line,'span','',' · Bedingungen: '+ids(gateRows));
      if(route.conditionSteps.length)append(line,'span','',' · Bedingungsschritte: '+route.conditionSteps.map(stepNumber).join(', '));
      if(route.controllerRows?.length)append(line,'span','',' · Eingänge: '+ids(route.controllerRows));
      moduleConfiguration(line,r,route,helpers,(origin,target)=>jump(origin,target));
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
        append(line,'span','','Schritt '+stepNumber(node.node_id)+' · '+(branch?branch+' · ':''));
        const caption=append(line,'span');
        caption.textContent=stepCaption(node.label);
        trackCaption(caption,node);
      }
    }
    let wasOpen,origin;
    const jump=(button,target=summary)=>{
      if(!path.isConnected)return;
      if(back.hidden)wasOpen=!!path.open;
      origin=button;
      path.open=true;back.hidden=false;visit(target);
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
        // Show each actual writer step and reader trigger once. A shared
        // entity proves a configuration handover, not that any branch ran.
        const incoming=paths.transitions.get(junction.reader)??[];
        const outgoing=paths.transitions.get(junction.writer)??[];
        const writing=new Map(outgoing.filter(route=>route.targets.includes(junction.member)).map(route=>[route.node,actionCaption(route)]));
        const triggers=new Map();
        for(const route of incoming)for(const t of route.triggerSteps)
          if(t.sources.includes(junction.member))triggers.set(t.node,triggerCaption(t));
        if(writing.size&&triggers.size)append(entry,'small','ps-z-meta','Schreibt: '+[...writing.values()].join('; ')+
          ' · Liest: '+[...triggers.values()].join('; ')+' · Nur Konfigurationsbezug.');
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
        createdReturn:!rule&&proposal?created=>{
          // Preserve the module of origin, not the old snapshot. The receipt
          // is consumed only after a new successful live-view join.
          preferences.module=from;
          preferences.section=links.has(from)?from:'detail';
          return {helperReturn:{zone_id:zone.scope.zone_id,tag:zone.scope.tag,
            anchor:zone.scope.anchor,module:from,kind:created.kind,
            member_id:created.member_id,entity_id:created.entity_id}};
        }:null,
        backLabel:rule?'Zurück zum Regelpfad':'Zurück zu '+names[from],
        back:()=>{
          draw(from,true,filter);
          if(rule&&!helperOrigins.has(token))draw('rules',true);
          const origin=helperOrigins.get(token);
          if(!origin?.button.isConnected)return;
          if(origin.path)origin.path.open=true;
          for(let el=origin.button;el&&el!==panel;el=el.parentElement)if(el.tagName==='DETAILS'||el.tag==='details')el.open=true;
          visit(origin.button);
        }
      });
    });
    helperOrigins.set(token,{button,path});
  }
  // One review over the admitted members, exact rule routes and the existing
  // helper proposals. Role requirements are product design, not new HA facts.
  const setupRoles={
    presence:[['presence','Anwesenheitsquellen',true],['anchor','Zonenpräsenz',true],
      ['presence_helper','Präsenzhelfer',false],['timer','Timer',false],['adaptive_basis','Dynamischer Basisnachlauf',false],
      ['adaptive_max','Dynamisches Nachlauflimit',false],['duration','Feste Auslöserverzögerung / Nachlauf in Minuten',false]],
    light:[['light','Lichtziele',true],['light_path','Ein-/Aus-Regelpfade',true],
      ['lux','Helligkeitssensor (lx)',false],['threshold','Lux-Schaltgrenze (lx)',false],
      ['brightness','Dimmvorgabe (%)',false],['illumination','Raumausleuchtung · Innen-/Außenbezug und Sollwert',false],
      ['time','Zeitfenster oder Sonnenstand',false],['duration','Nachlauf in Minuten',false]],
    lux:[['lux','Helligkeitssensor (lx)',true],['threshold','Lux-Schaltgrenze (lx)',false],
      ['light_path','Lichtregelpfade',false],['brightness','Dimmvorgabe (%)',false],['illumination','Raumausleuchtung · Innen-/Außenbezug und Sollwert',false]],
    time:[['time','Zeitfenster oder Sonnenstand',true]],
    switches:[['switches','Schalter und Schalthelfer',true],['presence_helper','Präsenzhelfer',false]],
    mood:[['media','Mediengeräte',false],['soundcloud','Musikregelpfade',false],
      ['music_gate','Präsenzstart-Freigabe',false],['duration_seconds','Musiknachlauf in Sekunden',false],
      ['timer','Timer',false],['scene','Szenen',false]],
    climate:[['temperature','Raumtemperatur',false],['humidity','Luftfeuchte',false],['climate','Klimageräte',false]]
  };
  const setupOrder=Object.keys(setupRoles);
  const reuseKinds=new Set(['presence','presence_helper','timer','duration','duration_seconds','lux',
    'threshold','brightness','temperature','humidity']);
  const setupOrigins=new Map();
  const setupReturns=new Map();
  const setupCards=new Map();
  const setupMember=(row,rule)=>row&&row.snapshot_id===zone.scope.snapshot_id&&
    (row===zone.input.scopeAliasInput.presenceAnchor.alias||zone.input.deviceContent.entity_metadata.includes(row))&&
    (!rule||brainLineRule(zone,view.rules,zone.scope,rule.id,rule.revision)===rule&&
      (rule.refs.includes(row)||row===zone.input.scopeAliasInput.presenceAnchor.alias&&rule.anchor));
  function setupEvidence(){
    const bound=new Map(),routeRoles=new Map(),fixed=new Map(),add=(role,row,rule)=>{
      if(!setupMember(row,rule))return;
      if(!bound.has(role))bound.set(role,new Map());
      const entries=bound.get(role);
      if(!entries.has(row))entries.set(row,new Set());
      if(rule)entries.get(row).add(rule);
    },link=(kind,r)=>{
      if(!routeRoles.has(kind))routeRoles.set(kind,new Set());routeRoles.get(kind).add(r);
    };
    for(const route of view.moduleRoutes){
      const r=view.rules.find(r=>r.program===route.program);
      if(!r||brainLineRule(zone,view.rules,zone.scope,r.id,r.revision)!==r)continue;
      if(route.to==='light'){
        link('light_path',r);for(const row of route.targets)add('light',row,r);
      }
      if(route.to==='soundcloud')link('soundcloud',r);
      if(route.gates.includes('time'))link('time',r);
      for(const row of route.gateRows)if(row.domain==='sensor'&&row.device_class==='illuminance')add('lux',row,r);
      for(const row of route.sources){
        if(route.from==='presence'&&row.domain==='binary_sensor')add('presence',row,r);
      }
      for(const row of route.targets){
        if(row.domain==='timer')add('timer',row,r);
        // Writing a toggle from a motion sensor does not establish that
        // toggle as the native zone anchor. Keep rule references available
        // through the original rule paths, not as confirmed helper bindings.
      }
      for(const {field,helper} of moduleSettings(r,route)){
        if(helper)add(field.role,helper,r);
        else{if(!fixed.has(field.role))fixed.set(field.role,new Map());fixed.get(field.role).set(r.id+'|'+field.node,{rule:r,field});}
      }
    }
    for(const r of view.rules){
      if(brainLineRule(zone,view.rules,zone.scope,r.id,r.revision)!==r)continue;
      for(const {role,row} of blueprintBindings(r)){
        if(role==='lux')add('lux',row,r);
        if(role==='lux_grenze_entitaet')add('threshold',row,r);
        if(role==='nachlauf'&&row.domain==='timer')add('timer',row,r);
        if(role==='maximalnachlauf'&&row.domain==='input_number')add('adaptive_max',row,r);
      }
      const lighting=lightContext(r);
      if(lighting?.plan)link('illumination',r);
      for(const comp of lighting?.comparisons??[])if(comp.kind==='lux_gate'){
        add('lux',comp.source.row,r);if(comp.editable)add('threshold',comp.goal.row,r);
      }
      for(const p of adaptiveBindings(r))add(p.role==='basisnachlauf'?'adaptive_basis':'adaptive_max',p.row,r);
    }
    for(const [gate,entries] of soundCloudInputs(zone,view))for(const {rule,source,afterrun} of entries){
      add('music_gate',gate,rule);if(source.domain==='binary_sensor')add('presence',source,rule);
      if(afterrun){add('duration_seconds',afterrun.helper,rule);add('timer',afterrun.timer,rule);}
      link('soundcloud',rule);
    }
    return {bound,routeRoles,fixed};
  }
  function setupBack(destination,origin,id,token){
    if(!destination?.isConnected)return;
    if(!setupReturns.has(destination))setupReturns.set(destination,make(destination,'Zurück zur Modulkonfiguration',b=>{
      const saved=b.setupOrigin;if(!current()||!saved)return;
      if(panel.dataset.active!==(saved.id==='plan'?'rules':saved.id))draw(saved.id==='plan'?'rules':saved.id,true);
      if(saved.id==='plan'&&planView)planView.box.open=true;
      const target=setupOrigins.get(saved.token);
      if(target?.isConnected){for(let el=target;el&&el!==panel;el=el.parentElement)if(el.tagName==='DETAILS'||el.tag==='details')el.open=true;visit(target);}
      b.hidden=true;
    },'ps-hint-back'));
    const back=setupReturns.get(destination);back.setupOrigin={id,token};back.hidden=false;
    for(let el=destination;el&&el!==panel;el=el.parentElement)if(el.tagName==='DETAILS'||el.tag==='details')el.open=true;
    visit(back);
  }
  function setupButton(parent,label,id,token,open){
    const button=make(parent,label,b=>{if(current()&&b.isConnected)open(b);});
    setupOrigins.set(token,button);return button;
  }
  function reviewReuse(parent,candidate,id,kind,label,surface=''){
    const token=surface+'reuse:'+candidate.member_id;
    const b=setupButton(parent,label,id,token,origin=>{
      const status=reuseStatus(zone,view,kind);
      const fresh=[...(status.existing??[]),...(status.candidates??[])].find(c=>c.member_id===candidate.member_id&&c.entity_id===candidate.entity_id);
      if(!fresh)return;
      if(fresh.row&&setupMember(fresh.row)&&!(surface.startsWith('climate-')&&!fresh.direct&&reuseHints.has(fresh.entity_id))){show(fresh.row,origin);return;}
      if(panel.dataset.active!=='manage'&&!(panel.dataset.active==='rules'&&!ruleFilter))draw('manage',true);
      const target=hintTargets.get('reuse')?.get(fresh.entity_id);
      if(target)setupBack(target,origin,id,token);
      else if(labelReport)setupBack(labelReport,origin,id,token);
    });
    b.dataset.moduleReuse=candidate.entity_id;
    b.setAttribute('aria-label',label+' · '+candidate.entity_id);
  }
  // Every participating tab links to the same existing automation and
  // editor. A rule branch is not a request to create a parallel automation.
  function unifiedRuleReview(parent,id){
    if(!['presence','light','lux','time','mood','plan'].includes(id))return;
    const records=plan.lightRules.filter(r=>brainLineRule(zone,view.rules,zone.scope,r.id,r.revision)===r);
    if(!records.length)return;
    const box=append(parent,'details','ps-helper-set');box.dataset.unifiedLightRules='';
    append(box,'summary','','Gemeinsame Lichtregel-Konfiguration · '+records.length);
    append(box,'small','ps-z-meta','Die Module sind Schritte derselben HA-Regel: Quelle, Bedingungen und Aktion. Vorhandene EIN-/AUS- und Sonderregeln bleiben eigenständig. Keine neue Regel je Einstellung.');
    box.open=id==='light';
    for(const r of records){
      const p=r.program,revision=r.revision,rows=view.moduleRoutes.filter(route=>route.program===p&&route.to==='light');
      const entry=append(box,'details','ps-entity-information');entry.dataset.unifiedRule=r.id;entry.dataset.unifiedRevision=revision;
      append(entry,'summary','',name(r.row)+' · '+r.id+' · '+(r.state==='on'?'Aktiviert':r.state==='off'?'Deaktiviert':'Status offen'));
      const identity=append(entry,'small','ps-z-meta','Regel-ID '+r.id+' · Revision '+revision);identity.title=revision;
      entry.open=records.length===1;
      for(const route of rows){
        append(entry,'strong','',actionCaption(route)+(route.partial?' · Ausschnitt':''));
        for(const t of route.triggerSteps)append(entry,'small','ps-z-meta',triggerCaption(t)+' · '+t.sources.map(row=>row.entity_id).join(', '));
        append(entry,'small','ps-z-meta','Lichtaktion · '+route.targets.map(row=>row.entity_id).join(', '));
        append(entry,'small','ps-z-meta',route.gates.length?'Bedingungen in diesem Zweig · '+route.gates.map(g=>facets[g]??g).join(', '):
          route.partial?'Bedingungen nicht vollständig belegt':'Keine zusätzliche Bedingung im belegten Zweig');
        for(const {field,helper} of moduleSettings(r,route)){
          const caption=(field.role==='brightness'?'Dimmvorgabe (%)':field.role==='threshold'?'Luxgrenze (lx)':field.title)+' · Schritt '+stepNumber(field.node)+' · ';
          if(helper)configReport(entry,[helper],()=>caption+helper.entity_id+' · '+configReading(helper,r.samples.get(helper),field.unit));
          else append(entry,'small','ps-z-meta',caption+field.value+' '+field.unit+' fest');
        }
      }
      if(!rows.length)append(entry,'small','ps-z-meta','Bezug zur Leuchte vorhanden; konkrete Zweige sind offen. Nur Originalregel prüfen.');
      if(p.recipe?.music_script)append(entry,'small','ps-z-meta','Gekoppeltes Zusatzskript · '+p.recipe.music_script+
        ' · gemeinsame Auslösewartezeit, Lux- und Zeitbedingungen; kein unabhängiger Präsenzmusikstart.');
      const media=view.moduleRoutes.filter(path=>path.program===p&&['soundcloud','media_player'].includes(path.to));
      for(const path of media){
        const shared=rows.some(light=>path.conditionSteps.some(n=>light.conditionSteps.includes(n)));
        const label=path.partial?'Musikpfad nur ausschnittsweise belegt':shared?
          'Musikpfad · gemeinsame belegte Bedingungen mit Licht':'Musikpfad · keine gemeinsame Bedingung im belegten Ausschnitt';
        append(entry,'small','ps-z-meta',label+' · '+(path.gates.length?path.gates.map(g=>facets[g]??g).join(', '):'keine zusätzliche belegte Bedingung')+
          ' · Skriptinterne Abhängigkeiten und beobachtete Wirkung separat prüfen.');
      }
      append(entry,'small','ps-z-meta','Lichtfarbe / weitere Aktionen: Nur soweit im Original nachgewiesen. Nicht unterstützte Konfiguration bleibt unangetastet.');
      const ready=()=>{
        const recipe=p.recipe;
        if(brainLineRule(zone,view.rules,zone.scope,r.id,revision)!==r||r.state!=='on'||!r.managed||r.partial||!recipe||!edit?.canEdit?.(p)||
          rows.length!==1||rows[0].partial||rows[0].from!=='presence'||rows[0].sources.length!==1||rows[0].triggerSteps.length!==1||
          rows[0].targets.length!==1||rows[0].targets[0].entity_id!==recipe.target||rows[0].operation!==recipe.action||
          rows[0].sources[0].entity_id!==(recipe.presence_source??zone.scope.anchor))return false;
        const start=p.graph.nodes.findIndex(n=>n.node_id===rows[0].triggerSteps[0].node);
        if(p.moduleSteps[start]?.change!==recipe.when)return false;
        const targetReview=lightTargetReview(zone,view,rows[0].targets[0],zones);
        return !!targetReview&&!targetReview.competing&&!targetReview.opposing;
      };
      if(ready()){
        const b=make(entry,'Zusammenhängenden Entwurf öffnen',origin=>{
          if(ready())edit.openModule?.(p,origin,id);
        });
        b.dataset.unifiedRuleEdit=r.id;b.dataset.unifiedRevision=revision;
      }else append(entry,'small','ps-z-meta','Kein gemeinsamer Änderungsentwurf freigegeben: Bestands-/Sonderregel, deaktivierter oder unklarer Pfad, mögliche Mehrfachsteuerung oder fehlende Editierbarkeit. Vorhandene Definition nicht ersetzen.');
      make(entry,'Originalregel / Regelpfad ansehen',b=>{
        if(brainLineRule(zone,view.rules,zone.scope,r.id,revision)===r)goRule(r.id,b);
      });
    }
  }
  const localReturns=new WeakMap();
  function localSetup(origin,target){
    if(!current()||!origin?.isConnected||!target?.isConnected)return false;
    let record=localReturns.get(target);
    if(!record){
      record={};
      const back=make(target,'Zurück zur Lichtkonfiguration',b=>{
        if(!current()||!record.origin?.isConnected||!target.isConnected)return;
        target.open=record.wasOpen;b.hidden=true;visit(record.origin);
      },'ps-hint-back');
      back.dataset.localSetupBack='';
      record.back=back;localReturns.set(target,record);
    }
    record.wasOpen=target.open;record.origin=origin;record.back.hidden=false;
    target.open=true;
    visit(target.querySelector('summary'));return true;
  }
  function timeProfile(parent,id){
    const model=zone.timeDraft,houseMode=id==='plan';
    if(!ref||!model||!['presence','light','mood','climate','plan'].includes(id))return;
    if(!model.zones.has(zone.scope.zone_id))model.zones.set(zone.scope.zone_id,{modules:new Map()});
    const local=model.zones.get(zone.scope.zone_id);
    if(!local.modules.has(id))local.modules.set(id,{mode:'inherit',base:'house'});
    const phases=['morgen','vormittag','mittag','nachmittag','tag','abend','nacht'];
    const phaseName=p=>p[0].toUpperCase()+p.slice(1);
    const originNames={house:'Hausvorgabe',zone:'Zonenabweichung',module:'Modulausnahme'};
    const labelSource=key=>{const r=model.sources.get(key);return r?r.name+' · '+r.entity_id:'Quelle nicht mehr im Abruf';};
    const usable=(r,kind)=>r.kind===kind&&(kind==='tod'?typeof r.after==='string'&&typeof r.before==='string':typeof r.value==='string');
    const box=append(parent,'details','ps-helper-set ps-time-profile');
    box.dataset.timeProfile=id;
    const headline=append(box,'summary','',houseMode?'Tageszeiten · Hausvorgabe':'Gemeinsamer Zeitbezug · Entwurf');
    append(box,'small','ps-z-meta','HA bleibt die einzige Uhr. Eine übergreifende Hauszuordnung ist noch nicht bestätigt. Diese Auswahl gilt nur im Entwurf dieses Abrufs, nicht in laufenden Regeln.'+
      (id==='light'?' Nur in einer unterstützten eigenen Licht-Einschaltregel lässt sich die Verschiebung eines ausgewählten Zeithelferpaares separat übernehmen und bestätigen.':''));
    const controller={box,refresh(){output.replaceChildren();say.textContent='Entwurf in diesem Abruf · bitte Vorschau neu prüfen.';render();}};
    if(!houseMode){
      const jump=make(box,'Hauseinstellungen → Zeit & Sonne',origin=>{
        const generation=model.revision;
        showHouseSettings('time',origin,()=>{
          if(generation!==model.revision){output.replaceChildren();say.textContent='Gemeinsame Hausvorgabe im Entwurf geändert · neu prüfen.';render();}
        });
      });
      jump.dataset.timeHouseJump='';
    }
    const evidence=append(box,'details','ps-helper-set');evidence.hidden=houseMode;
    append(evidence,'summary','','Zeitpfade vorhandener Originalregeln · '+zone.timeRules.length);
    append(evidence,'small','ps-z-meta','Zeitpfade aus dem letzten Abruf, bei dieser Vorschau nicht erneut gelesen. Kein Beleg für aktuelle Ausführung oder gemeinsame Hausgrenzen.');
    for(const r of zone.timeRules){
      const rule=append(evidence,'details','ps-entity-information');
      append(rule,'summary','',r.rule_id+' · Stand beim Abruf'+(r.partial?' · teilweise geprüft':''));
      for(const path of r.paths){
        if(!path||!['time-condition','time-trigger','tod-condition','tod-trigger','solar'].includes(path.kind)||typeof path.path!=='string')continue;
        let caption=path.kind==='solar'?'Sonnenstand · keine feste Uhrgrenze':path.kind==='time-condition'?'Zeitbedingung':path.kind==='time-trigger'?'Uhrzeit-Auslöser':
          (path.kind==='tod-condition'?'Zeit-Sensor-Bedingung':'Zeit-Sensor-Auslöser')+' · '+String(path.entity_id??'')+' · '+String(path.state??'');
        if(path.kind==='time-trigger')caption+=' · '+(Array.isArray(path.times)?path.times.map(v=>String(v.clock??v.entity_id??'offen')).join(', '):'nicht vollständig geprüft');
        if(path.kind==='solar'){
          const solarNames={sunrise:'Aufgang',sunset:'Untergang'};
          if(path.solar_kind==='condition'&&path.solar_bounds)for(const edge of ['after','before']){
            const value=path.solar_bounds[edge],event=solarNames[value?.event];
            if(event)caption+=' · '+(edge==='after'?'nach ':'vor ')+event+(typeof value.offset==='string'?' '+value.offset:'')+' (eigener nativer Bezug)';
          }
          if(path.solar_kind==='trigger'&&solarNames[path.solar_event])
            caption+=' · Auslöser '+solarNames[path.solar_event]+(typeof path.solar_offset==='string'?' '+path.solar_offset:'')+' (eigener nativer Bezug)';
          if(!path.solar_kind&&typeof path.native_trigger==='string')caption+=' · '+path.native_trigger+' (nicht vollständig geprüft)';
        }
        if(path.for_present)caption+=' · zusätzliche Dauer';
        if(Number.isInteger(path.clock_offset_minutes)&&path.clock_offset_minutes&&Math.abs(path.clock_offset_minutes)<=720)
          caption+=' · Gespeichert: '+(path.clock_offset_minutes>0?'+':'')+path.clock_offset_minutes+' min für dieses Zeitfenster';
        if(path.weekdays_restricted)caption+=' · Wochentage beachten';
        if(Array.isArray(path.logic)&&path.logic.length){
          const names={not:'NICHT',or:'ODER',and:'UND'};
          const ancestry=path.logic.map(r=>names[r?.operator]).filter(Boolean);
          if(ancestry.length)caption+=' · Originalzweig '+ancestry.join(' → ')+' (keine Auswertung)';
        }
        const bounds=path.bounds;
        if(bounds&&typeof bounds==='object')for(const [key,title] of [['after','ab'],['before','bis']]){
          const v=bounds[key];if(v)caption+=' · '+title+' '+String(v.clock??v.entity_id??'offen');
        }
        append(rule,'div','ps-z-meta',caption+' · Pfad '+path.path);
      }
    }
    const content=append(box,'div','ps-time-form');
    const say=append(box,'div','ps-z-meta');say.setAttribute('role','status');
    const output=append(box,'div','ps-time-results');
    if(!model.sources.size&&id!=='climate'){append(content,'p','','Kein geprüfter nativer Zeitkandidat im Abruf. Vorhandene Regelpfade bleiben nutzbar.');controller.refresh=()=>{};return controller;}
    let requestNo=0,comparison={zone_id:zone.scope.zone_id,module:'plan'};
    const thermal=id==='climate'?{target:'',targets:{},manual:{after:'',before:'',temperature:''},protection:{after:'',before:''},limits:null}:null;
    const heatEntries=()=>view.groups.climate.filter(e=>e.value?.state==='heat'&&climateIntent(e));
    const selectedHeat=()=>thermal&&heatEntries().find(e=>e.row.member_id===thermal.target);
    if(thermal)for(const e of view.groups.climate.filter(e=>e.row.domain==='climate')){
      if(!routeReports.has(e.row.member_id))routeReports.set(e.row.member_id,new Set());
      routeReports.get(e.row.member_id).add(()=>{
        if(!current()||!box.isConnected||e.row.member_id!==thermal.target)return;
        thermal.limits=null;requestNo++;output.replaceChildren();say.textContent='Thermostat hat eine neue Meldung. Native Zielwerte neu prüfen.';
      });
    }
    const change=()=>{model.revision++;requestNo++;output.replaceChildren();say.textContent='Entwurf geändert · noch nicht geprüft.';};
    function select(parent,label,options,value=''){
      const l=append(parent,'label','',label),el=append(l,'select');
      for(const [key,text] of options){const o=append(el,'option','',text);o.value=key;}
      el.value=value;return el;
    }
    function field(parent,label,type,value=''){
      const l=append(parent,'label','',label),el=append(l,'input');el.type=type;el.value=String(value);return el;
    }
    function thermalEditor(mod){
      if(!thermal)return;
      const part=append(mod,'section','ps-time-part');part.dataset.climateTimeDraft='';
      append(part,'strong','','Solltemperatur · Einzelthermostat und Tagesprofil');
      append(part,'small','ps-z-meta','Nur Entwurf. Keine neue Heizungsregel, keine Änderung der HA-Zeithelfer. Der Raumwert wird dem Thermostat nicht vorgegeben.');
      const candidates=heatEntries();
      const pick=select(part,'Heizkörper ausdrücklich auswählen',[['','Bitte Einzelthermostat auswählen'],...candidates.map(e=>[e.row.member_id,name(e.row)+' · '+e.row.entity_id])],thermal.target);
      pick.dataset.climateTimeTarget='';
      pick.onchange=()=>{thermal.target=pick.value;thermal.targets={};thermal.manual={after:'',before:'',temperature:''};thermal.protection={after:'',before:''};thermal.limits=null;change();render();};
      const entry=selectedHeat();
      if(!entry){append(part,'small','ps-z-meta',candidates.length?'Kein Zeitprofilziel gewählt.':'Kein Einzelthermostat im Heizmodus mit gemeldetem Sollwert. Originalkarte verwenden.');return;}
      const unit=entry.climateTarget.unit;
      append(part,'div','ps-z-meta','Gemeldeter Geräte-Sollwert beim Abruf: '+entry.climateTarget.target+' '+unit+' · eigener Messort.');
      make(part,'Thermostat und bisherigen Verlauf öffnen',b=>{if(current()&&b.isConnected&&selectedHeat()===entry)show(entry.row,b);});
      const limitations=append(part,'small','ps-z-meta');limitations.dataset.climateTimeLimits='';
      const limitsText=c=>c?'Nativer Zielbereich '+c.min+'–'+c.max+' '+c.unit+' · '+c.step+' '+c.unit+' Schritt'+(c.step_source==='ha_ui'?' · HA-Bedienkonvention, keine Hardwarepräzision':'')+'.':'Grenzen und Schritt werden mit der Vorschau am aktuellen Einzelgerät geprüft; zunächst ohne vorgegebenen Wert.';
      limitations.textContent=limitsText(thermal.limits);
      const numeric=(host,label,value,update)=>{
        const el=field(host,label,'number',value);el.step='any';el.dataset.climateTimeNumber='';
        if(thermal.limits){el.min=String(thermal.limits.min);el.max=String(thermal.limits.max);el.step=String(thermal.limits.step);}
        el.oninput=()=>{update(el.value);change();};return el;
      };
      part.applyLimits=c=>{thermal.limits=c;limitations.textContent=limitsText(c);for(const n of part.querySelectorAll('[data-climate-time-number]')){n.min=String(c.min);n.max=String(c.max);n.step=String(c.step);}};
      for(const p of Object.keys(thermal.targets))if(!model.house.has(p))delete thermal.targets[p];
      for(const p of model.house.keys())numeric(part,phaseName(p)+' · Soll ('+unit+')',thermal.targets[p]??'',v=>thermal.targets[p]=v).dataset.climateTimePhase=p;
      if(!model.house.size)append(part,'small','ps-z-meta','Ohne Hausphase sind nur Geräte-Bestandsabgleich und native Grenzen prüfbar. Für ein Profil zuerst Zeitquellen verknüpfen.');
      append(part,'small','ps-z-meta','Leeres Feld bedeutet kein Sollwert. Überlappende Phasen erhalten keine automatische Priorität.');
      for(const [key,title,explain] of [
          ['manual','Hypothetische manuelle Übersteuerung','Nur Beispiel: frei gewählter Sollwert bis zum angegebenen absoluten Ende. Kein echter Handbetrieb erkannt, keine automatische Rückkehr oder zweite Steuerung.'],
          ['protection','Absoluter Schutzzeitraum','In diesem Beispiel keine Profilaktion, auch wenn ein verschobenes Fenster passt. Vorhandene native Sperren bleiben unabhängig und werden nicht verschoben.']]){
        const draft=thermal[key],sub=append(part,'details','ps-helper-set');sub.dataset.climateTimeWindow=key;
        append(sub,'summary','',title);append(sub,'small','ps-z-meta',explain);
        for(const [edge,caption] of [['after','Ab'],['before','Bis (ausschließlich)']]){
          const inp=field(sub,caption+' · HA-Ortszeit','time',draft[edge]);inp.dataset.climateTimeEdge=edge;
          inp.oninput=()=>{draft[edge]=inp.value;change();};
        }
        if(key==='manual')numeric(sub,'Manuelles Beispiel · Soll ('+unit+')',draft.temperature,v=>draft.temperature=v).dataset.climateTimeManual='';
      }
    }
    function thermalInput(){
      const entry=selectedHeat();
      if(!thermal?.target)return null;
      if(!entry)throw Error('target_changed');
      const values=Object.fromEntries(Object.entries(thermal.targets).filter(([p,v])=>model.house.has(p)&&v!=='').map(([p,v])=>[p,Number(v)]));
      const data={member_id:entry.row.member_id,entity_id:entry.row.entity_id,unit:entry.climateTarget.unit,targets:values};
      for(const key of ['manual','protection']){
        const w=thermal[key];if(Object.values(w).some(v=>v!=='')){
          if(Object.values(w).some(v=>v==='')||w.after===w.before||!/^([01]\d|2[0-3]):[0-5]\d$/.test(w.after)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(w.before))throw Error('invalid_temperature');
          data[key]={after:w.after,before:w.before,...(key==='manual'?{temperature:Number(w.temperature)}:{})};
        }
      }
      if(!Object.values(values).every(Number.isFinite)||data.manual&&!Number.isFinite(data.manual.temperature))throw Error('invalid_temperature');
      return data;
    }
    function showThermal(raw,requested,effective){
      const entry=selectedHeat(),p=checkedTemperatureProfile(raw,requested,entry?.climateTarget.target,effective);
      if(!p)throw Error('invalid_response');
      content.querySelector('[data-climate-time-draft]')?.applyLimits?.(p.control);
      const out=append(output,'section','ps-time-part');out.dataset.climateTimeResult='';
      append(out,'strong','',effective.length?'Sollverlauf · 24-h-Entwurfsvergleich, nicht gemessene Temperatur':'Einzelthermostat · Bestandsprüfung ohne Zeitprofil');
      const clock=n=>n===86400?'24:00':String(Math.floor(n/3600)).padStart(2,'0')+':'+String(Math.floor(n/60)%60).padStart(2,'0')+(n%60?':'+String(n%60).padStart(2,'0'):'');
      const fmt=new Intl.NumberFormat('de-DE',{maximumFractionDigits:6,useGrouping:false});
      const val=n=>n===null?'offen':fmt.format(n)+' '+p.control.unit;
      append(out,'small','ps-z-meta','Aktueller Geräte-Sollwert beim Abruf '+val(p.control.target)+'. Keine Vorhersage des Istwerts und keine gemessene Laufdauer. Bei Sommer-/Winterzeit können reale Stunden fehlen oder doppelt auftreten.');
      const series=p.timeline.filter(s=>s.hypothetical_target!==null),values=series.map(s=>s.hypothetical_target);
      if(values.length&&doc.createElementNS){
        const makeSvg=(parent,tag,attrs,text)=>{const e=doc.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(text)e.textContent=text;parent.appendChild(e);return e;};
        const graph=makeSvg(out,'svg',{viewBox:'0 0 360 152',width:'100%',role:'img','aria-label':'Hypothetischer Sollwert und manuelles Beispiel; Lücken bedeuten keine eindeutige Vorgabe','data-climate-time-graph':''});
        const lo=Math.min(...values)-p.control.step,hi=Math.max(...values)+p.control.step;
        // The narrow module is nested in an Ingress iframe. Keep at least
        // 11 CSS px after viewBox scaling, with fewer time ticks on mobile;
        // the complete interval table below always retains every boundary.
        const scale=graph.getScreenCTM?.()?.a;
        const font=Math.max(15,Math.min(24,Math.ceil(11/(Number.isFinite(scale)&&scale>0?scale:0.65))));
        const labels=[lo,hi].map(v=>fmt.format(Math.round(v*100)/100));
        const left=Math.max(54,Math.min(146,Math.ceil(Math.max(...labels.map(t=>t.length))*font*0.62+10)));
        const right=346,x=n=>left+(right-left)*n/86400,y=n=>116-92*(n-lo)/(hi-lo);
        makeSvg(graph,'path',{d:'M '+left+' 24 V 116 H '+right,stroke:'currentColor',opacity:.45,fill:'none'});
        const ticks=graph.clientWidth<390?[[0,'0'],[43200,'12'],[86400,'24']]:[[0,'0'],[21600,'6'],[43200,'12'],[64800,'18'],[86400,'24']];
        for(const [n,t] of ticks)makeSvg(graph,'text',{x:x(n),y:141,fill:'currentColor','text-anchor':'middle','font-size':font,'data-climate-time-tick':'hour'},t);
        for(const [i,v] of [lo,hi].entries())makeSvg(graph,'text',{x:left-5,y:y(v)+font*0.3,fill:'currentColor','text-anchor':'end','font-size':font,'data-climate-time-tick':'target'},labels[i]);
        for(const r of series){const yv=y(r.hypothetical_target);makeSvg(graph,'path',{d:'M '+x(r.start_second)+' '+yv+' H '+x(r.end_second),stroke:'currentColor','stroke-width':3,fill:'none',...(r.manual_target!==null?{'stroke-dasharray':'5 3'}:{})});}
        append(out,'small','ps-z-meta','Durchgezogen: Phasen-Sollwert · gestrichelt: manuelles Beispiel · Lücke: keine Profilvorgabe.');
      }
      const baseText={overlap:'Zeitkonflikt · keine automatische Priorität',gap:'Keine Phase',unset:'Kein Sollwert für diese Phase',target:'Phasen-Soll '};
      for(const r of effective.length?p.timeline:[]){
        const line=append(out,'div','ps-time-item');append(append(line,'div'),'strong','',clock(r.start_second)+' bis '+clock(r.end_second)+' · '+(r.phases.map(phaseName).join(' / ')||'keine Phase'));
        append(line,'div','ps-z-meta',baseText[r.base_status]+(r.base_status==='target'?val(r.profile_target):'')+
          (r.manual_target!==null?' · hypothetische Handübersteuerung '+val(r.manual_target):'')+
          (r.protected?' · absoluter Schutz: keine Profilaktion':'')+' · Entwurfswert '+val(r.hypothetical_target));
      }
      for(const d of p.absolute_dst??[])append(out,'small','ps-z-meta','Zeitumstellung · '+(d.window==='manual'?'Handbeispiel':'Schutzzeit')+' '+(d.bound==='after'?'Beginn':'Ende')+' '+d.date+' · '+(d.kind==='repeated'?'mehrdeutig':'nicht vorhanden'));
      const ev=p.native_evidence,knownRules=Array.isArray(ev.direct)?ev.direct:[];
      append(out,'strong','','Bestandsabgleich · nur zuletzt geprüfte native Regeln');
      append(out,'p','',knownRules.length?'Vorhandene Sollwert-Befehle oder -Bezüge erkannt. Nicht parallel automatisieren.':'Kein direkter Sollwert-Befehl in den hier geprüften Originalen belegt. Das beweist keinen freien Thermostat.');
      for(const r of knownRules){
        if(!r||!/^automation\.[a-z0-9_]{1,192}$/.test(r.rule_id)||!zone.programs.some(v=>v.row.entity_id===r.rule_id&&v.startRevision===r.revision))continue;
        append(out,'div','ps-z-meta',r.rule_id+' · '+(r.status==='literal_time_command'?'wörtlicher Zeitbefehl (keine Wochenplan-Zusage)':'direkter Bezug / Original prüfen'));
        for(const x of r.commands??[])if(Number.isFinite(x.temperature))append(out,'small','ps-z-meta','Bei '+String(x.at?.clock??x.at?.entity_id??'offen')+(x.at?.value?' ('+x.at.value+')':'')+' · Sollwertparameter '+x.temperature+' in nativer Regeldefinition (Regeleinheit nicht geprüft).');
        if(r.guard)append(out,'small','ps-z-meta','Vorhandene Bedingung '+r.guard+' = Aus. Keine automatische Aufhebung angenommen.');
        const native=zone.programs.find(v=>v.row.entity_id===r.rule_id);if(native?.row)make(out,'Originalregel prüfen',b=>show(native.row,b));
      }
      if(ev.other_literal_count>0||ev.unresolved_target_count>0)append(out,'p','','Weitere wörtliche oder nicht eindeutig adressierte Sollwertaktionen gefunden. Konflikte nicht ausschließen.');
      append(out,'small','ps-z-meta','Bestandsabgleich nicht vollständig und in dieser Vorschau nicht nachgelesen; Geräteprogramme, Skripte und indirekte Ziele können konkurrieren. Nur hypothetische Werte, keine neue Regel und keine Freigabe.');
    }
    function render(focus){
      content.replaceChildren();
      const house=append(content,'section','ps-time-part');append(house,'strong','','Hausvorgabe · gemeinsamer Sitzungsentwurf');
      if(!model.house.size)append(house,'p','','Noch keine Phase ausgewählt.');
      if(houseMode){
      for(const [phase,spec] of model.house){
        const row=append(house,'div','ps-time-item');
        append(row,'div','ps-z-meta',phaseName(phase)+' · '+(spec.member_id?labelSource(spec.member_id):labelSource(spec.after.member_id)+' → '+labelSource(spec.before.member_id)));
        const prior=model.houseBounds.get(phase);
        const bounds=append(row,'details','ps-helper-set');append(bounds,'summary','',prior?'Hausgrenzen · Entwurfsabweichung':'Hausgrenzen abweichend prüfen');
        append(bounds,'small','ps-z-meta','Vorschau eines anderen Hausfensters. Native Zeitquelle bleibt unverändert.');
        if(prior)append(bounds,'div','ps-z-meta','Geplanter Hauswert · '+prior.after+' bis '+prior.before);
        const from=field(bounds,'Neue Hausgrenze ab (Entwurf)','time',prior?.after??''),
          to=field(bounds,'Neue Hausgrenze bis (Entwurf)','time',prior?.before??'');
        from.dataset.houseBound='after';to.dataset.houseBound='before';bounds.dataset.housePhase=phase;
        make(bounds,'Neue Hausgrenzen im Entwurf übernehmen',()=>{
          const valid=v=>/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
          if(!valid(from.value)||!valid(to.value)||from.value===to.value){say.textContent='Bitte zwei unterschiedliche gültige Uhrgrenzen wählen.';return;}
          model.houseBounds.set(phase,{after:from.value,before:to.value});change();render('time-phase');
        }).dataset.houseBoundApply='';
        if(prior)make(bounds,'Native Hausgrenzen wieder im Entwurf verwenden',()=>{
          model.houseBounds.delete(phase);change();render('time-phase');
        }).dataset.houseBoundReset='';
        make(row,'Entwurfszuordnung '+phaseName(phase)+' entfernen',()=>{model.house.delete(phase);model.houseBounds.delete(phase);change();render('time-phase');});
      }
      const phase=select(house,'Tagesphase',phases.map(p=>[p,phaseName(p)]),'morgen');phase.dataset.timeField='phase';phase.id='time-phase';
      const sourceKind=select(house,'Art der Quelle',[['tod','Gemeldetes Intervall'],['clock','Zwei native Zeithelfer']],'tod');sourceKind.dataset.timeField='sourceKind';
      const sources=(kind)=>[['','Bitte ausdrücklich auswählen'],...[...model.sources].filter(([,r])=>usable(r,kind)).map(([key,r])=>[key,labelSource(key)+' · '+(kind==='tod'?r.after+' → '+r.before:r.value)])];
      const tod=select(house,'Intervallquelle (beobachtet, keine bestätigte Wiederholung)',sources('tod'));tod.dataset.timeField='tod';
      const pair=append(house,'div','ps-time-pair'),start=select(pair,'Zeitquelle Beginn',sources('clock')),end=select(pair,'Zeitquelle Ende',sources('clock'));
      start.dataset.timeField='start';end.dataset.timeField='end';
      const toggle=()=>{tod.parentElement.hidden=sourceKind.value!=='tod';pair.hidden=sourceKind.value!=='clock';};
      sourceKind.onchange=toggle;toggle();
      const add=make(house,'Phase im Entwurf zuordnen',()=>{
        const key=phase.value,refFor=(v,kind)=>{const r=model.sources.get(v);return r&&usable(r,kind)?{member_id:r.member_id,revision:r.revision}:null;};
        let spec=null;
        if(sourceKind.value==='tod'){const r=refFor(tod.value,'tod');if(r)spec={phase:key,...r};}
        if(sourceKind.value==='clock'){const a=refFor(start.value,'clock'),b=refFor(end.value,'clock');if(a&&b&&a.member_id!==b.member_id)spec={phase:key,after:a,before:b};}
        if(!spec||!phases.includes(key)){say.textContent='Bitte passende native Quellen auswählen. Keine Zuordnung geändert.';return;}
        model.house.set(key,spec);model.houseBounds.delete(key);change();render('time-phase');
      });add.dataset.timeAssign='';
      const affected=append(content,'details','ps-helper-set');append(affected,'summary','','Welche Entwürfe folgen dieser Hausvorgabe? · '+zones.length+' Zonen');
      append(affected,'small','ps-z-meta','Hypothetische Wirkung einer Hausänderung: Alle unten genannten Entwürfe beziehen sich auf dieselbe Hausauswahl. Vorhandene HA-Regeln mit eigenen Zeiten sind nicht automatisch umgestellt.');
      for(const z of zones){
        const drafts=model.zones.get(z.scope.zone_id)?.modules;
        const line=append(affected,'div','ps-time-item');
        append(line,'strong','',z.title);
        const desc=['presence','light','mood','climate'].map(k=>{
          const x=drafts?.get(k);return names[k]+' · '+(x?.mode==='shift'?(x.minutes===null?'Verschiebung offen':(x.minutes>0?'+':'')+x.minutes+' min'):'Hausphase im Entwurf');
        });
        append(line,'small','ps-z-meta',desc.join(' / '));
      }
      }else{
        for(const [phase,spec] of model.house){
          const proposed=model.houseBounds.get(phase);
          append(house,'div','ps-z-meta',phaseName(phase)+' · '+(spec.member_id?labelSource(spec.member_id):labelSource(spec.after.member_id)+' → '+labelSource(spec.before.member_id))+
            (proposed?' · geplanter Hauswert '+proposed.after+' bis '+proposed.before:''));
        }
        append(house,'small','ps-z-meta','Änderungen an der Hausauswahl erfolgen zentral unter Haus → Tageszeiten.');
      }
      const zon=append(content,'section','ps-time-part');zon.hidden=true;
      const mod=append(content,'section','ps-time-part');append(mod,'strong','',houseMode?'Hauszeit-Vorschau · alle gewählten Phasen':names[id]+' · '+zone.title);
      if(!houseMode){
        const setting=local.modules.get(id);
        const mMode=select(mod,'Modulzeit',[['inherit','Hausvorgabe direkt übernehmen'],['shift','Alle Phasen relativ zum Haus verschieben']],setting.mode);
        mMode.id='time-module-mode';mMode.dataset.timeField='moduleMode';
        const offset=field(mod,'Verschiebung aller Hausphasen (Minuten)','number',setting.minutes??'');offset.min='-720';offset.max='720';offset.step='1';
        offset.parentElement.hidden=mMode.value!=='shift';offset.dataset.timeField='moduleShift';
        mMode.onchange=()=>{
          local.modules.set(id,mMode.value==='inherit'?{mode:'inherit',base:'house'}:{mode:'shift',base:'house',minutes:setting.minutes??null});change();render('time-module-mode');
        };
        offset.oninput=()=>{local.modules.set(id,{mode:'shift',base:'house',minutes:offset.value!==''?Number(offset.value):null});change();};
        const moduleReset=make(mod,'Modulentwurf zurück auf Hausvorgabe',()=>{local.modules.set(id,{mode:'inherit',base:'house'});change();render('time-module-mode');});moduleReset.dataset.timeReset='module';
        append(mod,'small','ps-z-meta','Keine Zonenverschiebung nötig. Die Verschiebung dieses Moduls verändert weder ein anderes Modul noch die zugrunde liegenden HA-Helfer.');
      }else{
        append(mod,'small','ps-z-meta','Vergleiche das Hausfenster oder alle verschobenen Phasen eines einzelnen Zonenmoduls. Keine laufende Regel wird zugewiesen.');
        const z=select(mod,'Lesekontext',zones.map(z=>[z.scope.zone_id,z.title]),comparison.zone_id);
        z.dataset.timeField='compareZone';
        const m=select(mod,'Auswirkungen vergleichen',[['plan','Hausvorgabe'],...['presence','light','mood','climate'].map(k=>[k,names[k]])],comparison.module);
        m.dataset.timeField='compareModule';
        z.onchange=()=>{comparison.zone_id=z.value;change();};
        m.onchange=()=>{comparison.module=m.value;change();};
      }
      thermalEditor(mod);
      const day=field(mod,'Beispieldatum für Zeitumstellung (optional)','date',local.sampleDate??'');
      day.dataset.timeField='date';day.onchange=()=>{local.sampleDate=day.value;change();};
      const preview=make(mod,'Zeitfenster unverbindlich prüfen',b=>check(b));preview.dataset.timePreview='';
      if(focus){const el=content.querySelector('#'+focus);if(el?.isConnected)el.focus();}
    }
    async function check(button){
      if(!model.house.size&&!selectedHeat()){say.textContent='Bitte zunächst mindestens eine Hausphase mit nativem Bezug auswählen.';return;}
      const compareZone=houseMode?zones.find(z=>z.scope.zone_id===comparison.zone_id):zone;
      const compareModule=houseMode?comparison.module:id;
      if(!compareZone||!['plan','presence','light','mood','climate'].includes(compareModule))return;
      const policy=houseMode?(model.zones.get(compareZone.scope.zone_id)?.modules.get(compareModule)??{mode:'inherit',base:'house'}):local.modules.get(id);
      const draft={phases:[...model.house.values()],zone:{mode:'inherit'},module:policy,...(model.houseBounds.size?{house_bounds:Object.fromEntries(model.houseBounds)}:{}),...(local.sampleDate?{sample_date:local.sampleDate}:{})};
      if(draft.module.mode==='shift'&&(!Number.isInteger(draft.module.minutes)||Math.abs(draft.module.minutes)>720)){
        say.textContent='Zeitentwurf unvollständig oder ungültig. Bitte Eingaben prüfen.';return;
      }
      const token=++requestNo,revision=model.revision;
      const body={mode:'time-policy',ref,zone_id:compareZone.scope.zone_id,label_id:compareZone.scope.tag,module:compareModule,draft:JSON.parse(JSON.stringify(draft))};
      if(thermal){try{const p=thermalInput();if(p)body.temperature_profile=p;}
        catch{say.textContent='Einzelziel, Temperatur oder absolute Beispielzeiten bitte prüfen.';return;}}
      if(!model.house.size&&(draft.module.mode!=='inherit'||body.temperature_profile?.manual||body.temperature_profile?.protection)){say.textContent='Ohne Hausphase nur Bestandsprüfung mit direktem Hausbezug und ohne Beispielzeiten möglich.';return;}
      const live=()=>current()&&box.isConnected&&button.isConnected&&requestNo===token&&model.revision===revision;
      output.replaceChildren();say.textContent='Native Zeitquellen und Entwurf werden geprüft …';button.disabled=true;
      try{
        const result=await serviceRequest('zone-services',body,AbortSignal.timeout(30000));
        if(!live())return;
        if(result?.module!==compareModule||result.zone_id!==body.zone_id||result.label_id!==body.label_id||result.write_supported!==false)throw Error('invalid_response');
        if(result.status!=='time_policy'||result.mode!=='draft'||result.configured_inheritance!==false||!Array.isArray(result.effective)){
          say.textContent=result.reason==='source_changed'?'Zeitquelle seit dem Abruf geändert oder nicht mehr eindeutig. Zonen aktualisieren und neu prüfen.':'Entwurf nicht prüfbar. Vorhandene HA-Regeln unverändert.';return;
        }
        say.textContent='Vorschau geprüft · nicht gespeichert · keine laufende Regelung.';
        const show=(label,items)=>{
          const part=append(output,'section','ps-time-part');append(part,'strong','',label);
          if(!Array.isArray(items)||!items.length){append(part,'p','','Kein Zeitfenster im Entwurf.');return;}
          for(const row of items){
            if(!phases.includes(row.phase)||!/^\d\d:\d\d:\d\d$/.test(row.after??'')||!/^\d\d:\d\d:\d\d$/.test(row.before??''))continue;
            append(part,'div','ps-z-meta',phaseName(row.phase)+' · '+row.after+' bis '+row.before+(row.origin?' · '+(originNames[row.origin]??'Herkunft offen'):'')+
              (Number.isInteger(row.shift_minutes)&&row.shift_minutes!==0?' · '+(row.shift_minutes>0?'+':'')+row.shift_minutes+' min relativ '+(row.base==='house'?'zum Haus':'zur Zone'):'')+
              (row.house_proposed||row.proposed?' · vorgeschlagene Hausgrenzen':'')+(row.exception_applied?' · begrenzender Entwurf':''));
            if(Array.isArray(row.source_refs))for(const source of row.source_refs)append(part,'small','ps-z-meta',labelSource(source)+(row.basis==='reported-interval'?' · gemeldetes Intervall':' · nativer Zeitbezug'));
          }
        };
        if(body.temperature_profile)showThermal(result.temperature_profile,body.temperature_profile,result.effective);
        else if(result.temperature_profile)throw Error('invalid_response');
        if(result.native_house)show('Native Hausquellen · bisheriger Stand',result.native_house);show('Hausentwurf',result.house);show('Wirksame Fenster laut Entwurf (nicht live)',result.effective);
        const issues=result.issues;
        if(issues&&typeof issues==='object'){
          for(const issue of issues.overlap??[])append(output,'p','','Überlappung: '+issue.phases.join(' + ')+' · '+issue.seconds+' Sekunden. Keine automatische Priorität.');
          if(issues.gap_seconds>0)append(output,'p','','Nicht abgedeckte Zeit: '+issues.gap_seconds+' Sekunden im geprüften Nominaltag.');
          if(issues.empty?.length)append(output,'p','','Ohne wirksames Fenster: '+issues.empty.join(', '));
          for(const item of issues.dst??[])append(output,'p','','Zeitumstellung · '+item.phase+' · '+item.bound+' · '+item.date+' · '+(item.kind==='repeated'?'mehrdeutig':'nicht vorhanden'));
        }
        if(result.timezone)append(output,'small','ps-z-meta','HA-Zeitzone · '+result.timezone+' · nur für das geprüfte Datum.');
        append(output,'small','ps-z-meta','Diese Fenster sind nur im Entwurf wirksam. Die Originalregeln und ihre Sonderbedingungen wurden nicht umgestellt.');
      }catch{if(live())say.textContent='Zeitvorschau nicht verfügbar. HA-Zeitregeln unverändert.';}
      finally{if(button.isConnected)button.disabled=false;}
    }
    render();return controller;
  }
  function lightTargetSelection(parent){
    if(!plan.lights.length)return;
    const shared=row=>zones.some(z=>z!==zone&&z.input.deviceContent.entity_metadata.some(r=>
      r.domain==='light'&&r.member_id===row.member_id&&r.entity_id===row.entity_id));
    const lamps=plan.lights,leaves=lamps.filter(e=>zone.lightKinds?.get(e.row.member_id)==='leaf'&&!shared(e.row));
    const identity=row=>({entity_id:row.entity_id,member_id:row.member_id});
    const refsFor=target=>{
      if(shared(target))return null;
      const rows=zone.lightKinds?.get(target.member_id)==='leaf'?[target]:zone.lightSets?.get(target)?.members;
      if(!Array.isArray(rows)||rows.some(shared))return null;
      return selectedLightRefs(zone,target.entity_id,rows.map(identity));
    };
    const exactDirection=(route,when)=>{
      const anchor=zone.input.scopeAliasInput.presenceAnchor.alias;
      return route.from==='presence'&&!route.partial&&route.sources.length===1&&route.sources[0]===anchor&&
        route.triggerSteps.length===1&&route.triggerSteps[0].sources.length===1&&route.triggerSteps[0].sources[0]===anchor&&
        route.triggerSteps[0].transition?.from===(when==='entered'?'off':'on')&&
        route.triggerSteps[0].transition?.to===(when==='entered'?'on':'off')&&route.targets.length===1;
    };
    const action=when=>when==='entered'?'light.turn_on':'light.turn_off';
    const routesFor=when=>view.moduleRoutes.filter(r=>r.to==='light'&&r.operation===action(when));
    // Preserve independent proposed sets. The actual configured paths below
    // are always read from the same rule graph; multiple or partial paths do
    // not justify a single prefilled selection.
    const baselines=new Map();
    for(const when of ['entered','left']){
      const routes=routesFor(when);
      if(routes.length===1&&exactDirection(routes[0],when))baselines.set(when,refsFor(routes[0].targets[0]));
      else baselines.set(when,null);
    }
    if(!zone.lightTargetSelection)zone.lightTargetSelection=new Map([...baselines].map(([when,refs])=>[when,new Set((refs??[]).map(r=>r.member_id))]));
    const selections=zone.lightTargetSelection;
    const box=append(parent,'details','ps-helper-set');box.dataset.lightTargetSelection='';
    append(box,'summary','','Lichtziele EIN und AUS getrennt prüfen');
    append(box,'small','ps-z-meta','Die Auswahl ist eine Prüfauswahl der Einzellicht-Entitäten. Eine bestehende Gruppe wird nur bei exakt gleichem belegtem Zielumfang angeboten. Kein Schaltbefehl und keine automatische Gruppe/Regel.');
    if(!leaves.length)append(box,'small','ps-z-meta','Keine eindeutig einzelnen lokalen Lichtziele. Gruppen, virtuelle und geteilte Ziele nur im Bestand prüfen.');
    function relatedTargets(chosen){
      const ids=new Set(chosen.map(r=>r.member_id));
      return lamps.filter(({row})=>{
        if(ids.has(row.member_id))return true;
        const set=zone.lightSets?.get(row);
        if(Array.isArray(set?.members))return set.members.some(r=>ids.has(r.member_id));
        // Unknown/virtual groups can hide overlaps. A known unrelated
        // physical leaf does not become an invisible competing target.
        return zone.lightKinds?.get(row.member_id)!=='leaf';
      });
    }
    for(const when of ['entered','left']){
      const key=when==='entered'?'EIN':'AUS',part=append(box,'details','ps-entity-information');
      part.dataset.lightTargetDirection=when;
      const heading=append(part,'summary','',key+' · '+(when==='entered'?'Präsenz beginnt':'Präsenz endet'));
      const routes=routesFor(when);
      const existing=append(part,'details','ps-helper-set');
      existing.dataset.lightExistingDirection=when;
      append(existing,'summary','','Belegte bisherige Regelziele · '+routes.length+' Pfade');
      if(!routes.length)append(existing,'small','ps-z-meta','Kein entsprechender direkter Pfad im vorliegenden Regelgraph belegt. Weitere Regeln sind möglich.');
      for(const path of routes){
        const r=brainLineRule(zone,view.rules,zone.scope,path.program.row.entity_id,path.program.startRevision);
        if(!r||r.program!==path.program)continue;
        append(existing,'small','ps-z-meta',r.id+' · '+path.targets.map(row=>row.entity_id).join(', ')+
          ' · '+(exactDirection(path,when)?'Belegter Zonenankerpfad':'Andere Quelle, Mehrfachaktion oder unvollständiger Pfad')+' · Kein Laufbeleg');
      }
      const selected=selections.get(when),inputs=new Map(),outputs=new Map();
      for(const {row,value} of leaves){
        const label=append(part,'label','ps-lux-choice');
        const input=append(label,'input');input.type='checkbox';input.dataset.lightTargetChoice=row.member_id;
        const caption=append(label,'span','',captionFor(row));
        const status=append(caption,'small','ps-z-meta');
        inputs.set(row.member_id,input);outputs.set(row.member_id,{value,status});
        input.checked=selected.has(row.member_id);
        input.onchange=()=>{
          if(!current()||!input.isConnected)return;
          if(input.checked)selected.add(row.member_id);else selected.delete(row.member_id);
          render();
        };
      }
      const clear=make(part,'Nur '+key+'-Auswahl leeren',()=>{selected.clear();render();});clear.dataset.lightTargetClear=when;
      const reset=make(part,'Nur '+key+'-Entwurf auf belegten Bestand zurücksetzen',()=>{
        selected.clear();for(const r of baselines.get(when)??[])selected.add(r.member_id);render();
      });reset.dataset.lightTargetReset=when;
      const note=append(part,'p','ps-z-meta');
      note.setAttribute('role','status');
      const output=append(part,'div','ps-group-hints');output.dataset.lightTargetResults=when;
      // Only a complete, current, owned standard anchor rule is a possible
      // source for an explicit target-only revision. Keep both identities.
      function replacements(target,refs){
        if(!edit?.canRetarget||!edit?.openRetarget||!refs)return [];
        const eligible=[];
        for(const path of routes){
          if(!exactDirection(path,when))continue;
          const rule=brainLineRule(zone,view.rules,zone.scope,path.program.row.entity_id,path.program.startRevision);
          const old=path.targets[0],prior=rule?.program?.recipe;
          if(!rule||rule.program!==path.program||rule.state!=='on'||!rule.managed||rule.partial||
             !prior||prior.target!==old.entity_id||prior.target===target.entity_id||
             prior.when!==when||prior.action!==action(when)||
             ['presence_source','recipe_version','color_temperature'].some(k=>Object.hasOwn(prior,k)))continue;
          const lookup=lightTargetReview(zone,view,old,zones),oldRefs=refsFor(old);
          if(!lookup||lookup.incomplete||lookup.shared||lookup.opposing||lookup.competing||lookup.tags.length||
             lookup.scenes.length||!oldRefs||eligible.some(e=>e.rule===rule))continue;
          const choice={target:target.entity_id,targetMember:target.member_id,when,refs,replace:{...identity(old),light_targets:oldRefs}};
          if(edit.canRetarget(rule.program,choice))eligible.push({rule,choice});
        }
        return eligible;
      }
      let renderedKey=null;
      function render(){
        if(!current()||!part.isConnected)return;
        for(const [id,input] of inputs){
          const {value,status}=outputs.get(id),known=binary(value.state);
          input.checked=selected.has(id);input.disabled=!known&&!input.checked;
          status.textContent=known?'Gemeldet · '+(known==='on'?'Ein':'Aus'):'Zustand offen · nicht neu auswählen';
        }
        const chosen=leaves.filter(e=>selected.has(e.row.member_id)).map(e=>identity(e.row));
        heading.textContent=key+' · '+chosen.length+' Einzelziele im Entwurf';
        note.textContent=chosen.length?'Nur '+key+' · '+chosen.length+' ausgewählt · Die andere Auswahl und native Regeln bleiben unverändert.':
          'Keine '+key+'-Auswahl im Entwurf. Keine bestehende Regel wird entfernt.';
        const chosenIds=new Set(chosen.map(r=>r.member_id));
        const matches=chosen.length?lamps.map(({row})=>row).filter(row=>{
          const set=zone.lightSets?.get(row);
          return !shared(row)&&(chosenIds.has(row.member_id)||set?.total===chosen.length&&
            set.members?.every(r=>chosenIds.has(r.member_id)))&&!!selectedLightRefs(zone,row.entity_id,chosen);
        }):[];
        const oldCandidates=matches.length===1?replacements(matches[0],selectedLightRefs(zone,matches[0].entity_id,chosen)):[];
        const nextKey=JSON.stringify([chosen.map(r=>r.member_id),matches.map(r=>r.member_id),
          oldCandidates.map(({rule,choice})=>[rule.id,rule.revision,choice.replace])]);
        if(renderedKey===nextKey)return;
        renderedKey=nextKey;
        output.replaceChildren();
        clear.hidden=!chosen.length;
        if(!chosen.length)return;
        if(!matches.length){
          append(output,'small','ps-z-meta','Keine exakt belegte, aktuell verfügbare native Zielmenge. Prüfe einzelne Lichtmeldungen und Originalgruppen; kein Ersetzen oder Erweitern.');
          return;
        }
        const affected=relatedTargets(chosen);
        for(const row of matches){
          const slot=append(output,'details','ps-helper-set');slot.dataset.lightTargetMatch=row.entity_id;
          append(slot,'summary','',captionFor(row)+' · '+(zone.platforms.get(row.member_id)==='group'?'exakte native Gruppe':'Einzellicht'));
          const lookup=lightTargetReview(zone,view,row,zones);
          const opposition=opposingLightCaption(lookup);
          // Explain the existing restriction at this precise target, not
          // at every member of a group or unknown possible overlap.
          if(opposition)append(slot,'small','ps-z-meta',opposition).dataset.lightTargetOpposition=row.entity_id;
          if(lookup?.competing)append(slot,'small','ps-z-meta',competingLightCaption).dataset.lightTargetCompeting=row.entity_id;
          const related=new Map();
          let safeNew=true;
          for(const {row:other} of affected){
            const r=lightTargetReview(zone,view,other,zones);
            if(!r||r.incomplete||r.shared||r.opposing||r.competing||r.tags.length||r.scenes.length)safeNew=false;
            for(const link of r?.related??[]){
              related.set(link.rule,link.purpose);
              // A fully identified opposite-direction rule on the native
              // anchor is not an implicit conflict with this draft.
              const opposite=when==='entered'?'left':'entered';
              const allowed=view.moduleRoutes.filter(p=>p.program===link.rule.program&&p.operation===action(opposite)&&
                p.targets.includes(other)&&exactDirection(p,opposite));
              if(allowed.length!==1||!refsFor(other)||!link.purpose)safeNew=false;
            }
          }
          for(const [r,purpose] of related){
            append(slot,'small','ps-z-meta',r.id+' · '+(purpose??'Regelbezug offen')+' · Konfiguration');
            const token='light-targets:'+when+':'+row.member_id+':'+r.id;
            const b=setupButton(slot,'Vorhandenen Regelpfad prüfen · '+name(r.row),'light',token,origin=>{
              if(brainLineRule(zone,view.rules,zone.scope,r.id,r.revision)!==r)return;
              draw('rules',true);
              const target=setupCards.get(r)?.get(null);
              if(target?.isConnected)setupBack(target,origin,'light',token);else goRule(r.id,origin);
            });
            b.dataset.lightTargetRule=r.id;
          }
          const owned=(lookup?.related??[]).map(l=>l.rule).filter(r=>r.managed&&
            r.program.recipe?.target===row.entity_id&&r.program.recipe.when===when&&
            r.program.recipe.action===action(when)&&brainLineRule(zone,view.rules,zone.scope,r.id,r.revision)===r&&edit?.canEdit?.(r.program));
          const ready=()=>current()&&slot.isConnected&&selectedLightRefs(zone,row.entity_id,
            leaves.filter(e=>selected.has(e.row.member_id)).map(e=>identity(e.row)));
          if(edit?.openTargetSet&&owned.length===1&&!lookup.competing&&!lookup.opposing){
            make(slot,'Eigene '+key+'-Regel anpassen',origin=>{
              const fresh=ready();
              if(fresh&&edit.canEdit(owned[0].program)&&!edit.openTargetSet(owned[0].program,origin,{target:row.entity_id,when,refs:fresh}))
                note.textContent='Vorhandenen offenen Regelentwurf zuerst prüfen oder verwerfen.';
            }).dataset.lightTargetEdit=owned[0].id;
          }else if(edit?.openTargetSet&&safeNew&&['on','off'].includes(view.presence)&&matches.length===1){
            make(slot,'Neuen '+key+'-Entwurf für dieses Ziel prüfen',origin=>{
              const fresh=ready();
              if(fresh&&!edit.openTargetSet(null,origin,{target:row.entity_id,when,refs:fresh}))
                note.textContent='Vorhandenen offenen Regelentwurf zuerst prüfen oder verwerfen.';
            }).dataset.lightTargetDraft=row.entity_id;
            for(const {rule,choice} of oldCandidates){
              const from=choice.replace.entity_id;
              const b=make(slot,'Nur Ziel ersetzen · '+rule.id+' · '+from+' → '+row.entity_id,origin=>{
                const fresh=ready();
                const currentChoice=fresh&&replacements(row,fresh).find(candidate=>candidate.rule===rule&&
                  JSON.stringify(candidate.choice)===JSON.stringify(choice));
                if(!currentChoice){note.textContent='Bisheriges oder neues Lichtziel oder Regelbindung geändert. Auswahl erneut prüfen.';return;}
                if(!edit.openRetarget(rule.program,origin,currentChoice.choice))
                  note.textContent='Vorhandenen offenen Regelentwurf zuerst prüfen oder verwerfen.';
              });
              b.dataset.lightTargetReplace=rule.id;
            }
            if(oldCandidates.length)append(slot,'small','ps-z-meta','Ziel ersetzen ändert ausschließlich die bewusst ausgewählte eigene Regel. Neuen Entwurf nur wählen, wenn eine weitere Regel gewünscht ist.');
          }else append(slot,'small','ps-z-meta','Kein eindeutiger neuer Standardentwurf. Vorhandene Regeln, gleichwertige Gruppen und Sonderpfade zuerst prüfen.');
          append(slot,'small','ps-z-meta','Die neue Vorschau prüft diese genaue Mitgliedsmenge in HA erneut. Ein abweichendes Ziel wird nicht übernommen.');
        }
      }
      for(const {row} of lamps){
        if(!routeReports.has(row.member_id))routeReports.set(row.member_id,new Set());
        routeReports.get(row.member_id).add(render);
      }
      render();
    }
  }
  function presenceDiagnostics(parent){
    const initial=presenceAttention(zone,view),card=append(parent,'details','ps-helper-set');card.open=presenceReturn;
    card.dataset.presenceDiagnostic=zone.scope.zone_id;
    const heading=append(card,'summary','','Präsenzmeldung & Quellen');
    presenceDiagnostic=heading;
    if(presenceReturn)make(card,'Zurück zum Präsenzhinweis im Haus',overview,'ps-hint-back').dataset.presenceIssueReturn='';
    const anchor=zone.input.scopeAliasInput.presenceAnchor.alias;
    const source=append(card,'p','ps-z-meta');
    const context=append(card,'p','ps-z-meta');context.setAttribute('role','status');
    const render=()=>{
      const r=presenceAttention(zone,view);
      source.textContent='Nativer HA-Anker · '+zone.scope.anchor+' · '+presenceStateText(r.native);
      context.textContent=signalText(r.state)+' · '+(r.state==='on'?'Der native Anker meldet Ein.':
        r.inputOpen?'Teilquellen sind offen oder widersprüchlich. Keine Entwarnung aus einer Aus-Meldung.':
        r.state==='off'?'Der native Anker meldet Aus.':'Keine bestätigte Anwesenheitsmeldung.');
    };
    const subscribe=(mid,update)=>{
      if(!routeReports.has(mid))routeReports.set(mid,new Set());
      routeReports.get(mid).add(update);
    };
    if(anchor)subscribe(anchor.member_id,render);
    if(initial.group){
      append(card,'small','ps-z-meta',initial.complete?
        'Belegte Teilquellen dieses Ankers beim Abruf. Die tatsächliche UND-/ODER-Logik, Timer und weitere Bedingungen werden hier nicht geraten.':
        'Native Gruppenquellen nicht vollständig belegt. Keine Ersatzquelle angenommen.');
      for(const row of initial.sources){
        const line=append(card,'div','ps-time-part');line.dataset.presenceIssueSource=row.ref.entity_id;
        const text=append(line,'small','ps-z-meta');
        const update=()=>{
          const fresh=presenceAttention(zone,view).sources.find(r=>r.ref.member_id===row.ref.member_id);
          text.textContent=row.ref.entity_id+' · '+presenceStateText(fresh?.state);
          render();
        };
        subscribe(row.ref.member_id,update);update();
        if(row.row)make(line,'Melder in der Zone ansehen',origin=>show(row.row,origin));
      }
    }
    const ids=new Set([anchor?.member_id,...initial.sources.map(r=>r.ref.member_id)]);
    const related=view.rules.filter(r=>brainLineRule(zone,view.rules,zone.scope,r.id,r.revision)===r&&
      (r.anchor||r.refs.some(row=>ids.has(row.member_id))||view.moduleRoutes.some(p=>p.program===r.program&&p.sources.some(row=>ids.has(row.member_id)))));
    const list=append(card,'details','ps-helper-set');list.open=presenceReturn;
    append(list,'summary','','Belegte Regelbezüge · '+related.length);
    if(!related.length)append(list,'small','ps-z-meta','Kein lokaler Regelbezug belegt; weitere Regeln und Vorlagen können existieren.');
    for(const r of related){
      const line=append(list,'div','ps-time-part');
      const status=append(line,'small','ps-z-meta');
      const link=zone.input.scopeAliasInput.preparation.registry_member_links.find(l=>l.member_id===r.member&&l.entity_id===r.id);
      const update=()=>{status.textContent=r.id+' · '+(link?.stock_member.state==='off'?'Automation deaktiviert (HA meldet Aus)':
        link?.stock_member.state==='on'?'Automation aktiviert':presenceStateText(link?.stock_member.state))+' · Konfiguration, kein Laufbeleg';};
      subscribe(r.member,update);update();
      const token='presence-diagnostic:'+r.id;
      setupButton(line,'Regelpfad prüfen · '+name(r.row),'presence',token,origin=>{
        if(brainLineRule(zone,view.rules,zone.scope,r.id,r.revision)!==r)return;
        draw('rules',true);
        const destination=setupCards.get(r)?.get(null);
        if(destination?.isConnected)setupBack(destination,origin,'presence',token);else goRule(r.id,origin);
      });
    }
    render();
  }
  function presenceSourceDraft(parent){
    const review=reuseStatus(zone,view,'presence'),refs=review.anchor?.sources??null;
    const all=[...review.existing,...review.candidates];
    const eligible=all.filter(r=>r.roleCertain&&r.rank>=2&&!r.group&&!r.shared&&/^binary_sensor\.[a-z0-9_]+$/.test(r.entity_id));
    if(!eligible.length&&!refs?.length&&!zone.referenceRole)return;
    const anchorKeys=new Set((refs??[]).map(r=>r.member_id+'|'+r.entity_id));
    const baseline=new Set(eligible.filter(r=>anchorKeys.has(r.member_id+'|'+r.entity_id)).map(r=>r.member_id));
    if(!zone.presenceSourceSelection)zone.presenceSourceSelection={selected:new Set(baseline)};
    const model=zone.presenceSourceSelection;
    const box=append(parent,'details','ps-helper-set ps-presence-sources');box.dataset.presenceSourceDraft='';
    const summary=append(box,'summary','','Anwesenheitsmelder gemeinsam wählen · Entwurf');
    append(box,'small','ps-z-meta','Nur geprüfte, geeignete Eingangsentitäten der Zone. Auswahl und bestehende HA-Ankerzuordnung sind unabhängig. Es wird keine Gruppe oder Regel erstellt oder geändert.');
    if(review.anchor?.alias){
      const anchor=review.anchor.alias;
      configReport(box,[anchor],()=> 'Vorhandener Zonenanker · '+anchor.entity_id+' · '+signalText(anchorState(zone)));
      if(Array.isArray(refs))append(box,'small','ps-z-meta','Native Ankerquellen beim Abruf · '+refs.map(r=>r.entity_id).join(', '));
    }
    if(zone.referenceRole){
      const choice=zone.referenceRole,form=append(box,'div','ps-time-part');
      append(form,'strong','','Anwesenheitsreferenz separat prüfen');
      const select=append(append(form,'label','','Referenz im Entwurf'),'select');select.dataset.presenceReference='';
      append(select,'option','','Native Referenz im Entwurf verwenden').value='';
      for(const row of choice.candidates)append(select,'option','',(row.name??row.entity_id)+' · '+row.entity_id).value=row.member_id;
      select.value=choice.selection;
      const clear=referenceDraftCheck(form,'zone-presence',()=>choice.candidates.find(r=>r.member_id===choice.selection));
      select.onchange=()=>{choice.selection=select.value;clear?.();};
      make(form,'Nur Referenzentwurf zurücksetzen',()=>{choice.selection='';select.value='';clear?.();});
      append(form,'small','ps-z-meta','Der native Anwesenheitsanker bleibt unverändert. Eine andere Referenz erfordert später die Prüfung der Anker-/Teilzonenlogik.');
    }
    const inputs=[];
    for(const r of eligible){
      const label=append(box,'label','ps-lux-choice'),input=append(label,'input');
      input.type='checkbox';input.checked=model.selected.has(r.member_id);input.dataset.presenceSourceChoice=r.member_id;
      const text=append(label,'span','',(r.name??r.entity_id)+' · '+r.entity_id);
      append(text,'small','ps-z-meta',(baseline.has(r.member_id)?'Belegte bisherige Ankerquelle · ':'')+r.reason+(r.reported?'':' · beim Einlesen keine Meldung'));
      input.onchange=()=>{if(current()&&input.isConnected){if(input.checked)model.selected.add(r.member_id);else model.selected.delete(r.member_id);update();}};
      inputs.push([input,r]);
    }
    if(!refs||baseline.size!==refs.length||!review.complete)
      append(box,'p','ps-z-meta','Nicht alle bisherigen Quellen sind als eindeutige Einzelmelder belegt. Keine automatische Löschung, Verknüpfung oder Neuanlage.');
    const out=append(box,'div','ps-z-meta');out.setAttribute('role','status');
    const reviewBox=append(box,'div','ps-group-hints');let pendingReview=0,check;
    const reviewNote=append(reviewBox,'small','ps-z-meta','Auswirkungen am bestehenden Anker unverbindlich prüfen. Keine Regel oder Gruppe wird geändert.');
    reviewNote.setAttribute('aria-live','polite');
    const reviewOutput=append(reviewBox,'div','ps-group-hints');reviewOutput.dataset.presenceAnchorReview='';
    const reference=zone.referenceRole;
    const refOf=r=>({entity_id:r.entity_id,member_id:r.member_id,revision:r.revision});
    const sameRef=(a,b)=>a&&b&&['entity_id','member_id','revision'].every(k=>a[k]===b[k]);
    const invalidate=(reason='Noch nicht geprüft · keine HA-Änderung.')=>{
      pendingReview++;
      reviewOutput.replaceChildren();
      reviewNote.textContent=reason;
      if(check?.isConnected)check.disabled=!ref||!refsForSelection();
    };
    const refsForSelection=()=>{
      if(!reference)return null;
      const selected=eligible.filter(r=>model.selected.has(r.member_id)).map(c=>
        reference.candidates.filter(r=>r.member_id===c.member_id&&r.entity_id===c.entity_id));
      return selected.every(r=>r.length===1)?selected.map(([r])=>refOf(r)):null;
    };
    check=make(reviewBox,'Auswirkungen am bestehenden Anker prüfen',async button=>{
      const selected=refsForSelection();
      if(!ref||!reference||!selected||selected.length>128)return;
      const anchor=refOf(reference.configured),generation=++pendingReview;
      reviewOutput.replaceChildren();reviewNote.textContent='Aktuelle Ankeridentität, Quellen und Regelbezüge werden eingelesen …';
      button.disabled=true;
      const live=()=>current()&&button.isConnected&&generation===pendingReview;
      try{
        const result=await serviceRequest('zone-services',{mode:'presence-source-review',zone_id:zone.scope.zone_id,label_id:zone.scope.tag,
          ref,anchor,selection:selected},AbortSignal.timeout(30000));
        if(!live())return;
        if(result?.status!=='presence_source_review'||result.mode!=='draft'||result.effect!=='none'||result.write_supported!==false||
           result.all_consumers_proven!==false||result.configured_group_operator!==null||result.zone_id!==zone.scope.zone_id||
           result.label_id!==zone.scope.tag||!sameRef(result.anchor,anchor)||!Array.isArray(result.selection)||
           !['literal-read','changed','unavailable'].includes(result.consumer_status)||
           typeof result.native_group!=='boolean'||result.selection.length!==selected.length||
           !selected.every(item=>result.selection.filter(r=>sameRef(r,item)).length===1))throw Error('invalid_response');
        // The server discloses only already admitted other-zone identities.
        // Match them to this opened snapshot and the same exact native member
        // before displaying their friendly zone names, never arbitrary labels.
        const otherZone=(ref,row)=>{
          if(!ref||Object.keys(ref).length!==2||typeof ref.zone_id!=='string'||typeof ref.label_id!=='string')return null;
          const matches=zones.filter(z=>z!==zone&&z.scope.zone_id===ref.zone_id&&z.scope.tag===ref.label_id&&
            z.input.deviceContent.entity_metadata.some(e=>e.member_id===row.member_id&&e.entity_id===row.entity_id));
          return matches.length===1?matches[0]:null;
        };
        const validShared=r=>typeof r.shared==='boolean'&&Array.isArray(r.other_zones)&&r.other_zones.length<=128&&
          (r.shared||!r.other_zones.length)&&r.other_zones.every(ref=>otherZone(ref,r))&&
          new Set(r.other_zones.map(ref=>ref.zone_id)).size===r.other_zones.length;
        const validRow=r=>r&&/^binary_sensor\.[a-z0-9_]{1,192}$/.test(r.entity_id)&&/^registry:[a-f0-9]{32}$/.test(r.member_id)&&
          /^[a-f0-9]{64}$/.test(r.revision)&&['on','off',null].includes(r.state)&&typeof r.local==='boolean'&&validShared(r);
        if(!validRow(result.anchor)||!result.selection.every(validRow))throw Error('invalid_response');
        const original=result.existing;
        if(original!==null&&(!Array.isArray(original)||original.length>128||!original.every(validRow)||
          !Array.isArray(refs)||refs.length!==original.length||
          !refs.every(item=>original.filter(r=>r.entity_id===item.entity_id&&r.member_id===item.member_id).length===1)))throw Error('invalid_response');
        if(original===null&&result.native_group&&Array.isArray(refs))throw Error('invalid_response');
        const caption=value=>value==='on'?'Ein':value==='off'?'Aus':'Meldung offen';
        const zoneRows=xs=>xs.map(r=>r.entity_id+' · '+caption(r.state)+(r.local?'':' · Zonenbindung prüfen')+
          (r.other_zones.length?' · Mehreren Zonen zugeordnet · auch '+r.other_zones.map(ref=>otherZone(ref,r).title).join(', '):
            r.shared?' · Weitere Zonenbezüge prüfen':''));
        const list=(title,rows)=>{
          const part=append(reviewOutput,'div','ps-time-part');append(part,'strong','',title);
          if(rows===null)append(part,'small','ps-z-meta','Nicht vollständig aus dem vorhandenen Anker ableitbar.');
          else if(!rows.length)append(part,'small','ps-z-meta','Keine Quelle.');
          else for(const row of zoneRows(rows))append(part,'small','ps-z-meta',row);
        };
        reviewNote.textContent='Quellenvergleich beim Prüfen · keine HA-Änderung. Native Ankerlogik bleibt bestehen.';
        append(reviewOutput,'strong','','Zonenanker · '+anchor.entity_id+' · Aktuell '+signalText(result.anchor.state));
        list('Native Ankerquellen bisher',original);
        list('Gewählte Quellen im Entwurf',result.selection);
        if(original!==null){
          const added=result.selection.filter(r=>!original.some(a=>a.member_id===r.member_id));
          const omitted=original.filter(r=>!result.selection.some(a=>a.member_id===r.member_id));
          append(reviewOutput,'p','ps-z-meta','Im Entwurf zusätzlich: '+(added.map(r=>r.entity_id).join(', ')||'keine')+
            ' · Nicht gewählt: '+(omitted.map(r=>r.entity_id).join(', ')||'keine')+' · Nicht übernommen.');
          const possible=rows=>!rows?.length||rows.some(r=>r.state===null||!r.local)?null:
            {any:rows.some(r=>r.state==='on')?'on':'off',all:rows.every(r=>r.state==='on')?'on':'off'};
          const expected={existing:possible(original),selection:possible(result.selection)};
          if(result.examples&&['existing','selection'].every(k=>{
            const item=result.examples[k],value=expected[k];
            return value===null?item===null:item?.any===value.any&&item?.all===value.all;
          })){
            const effect=append(reviewOutput,'div','ps-time-part');append(effect,'strong','','Nur Rechenbeispiele bei denselben Meldungen');
            for(const [key,title] of [['existing','Bisher'],['selection','Entwurf']]){
              const item=expected[key];
              append(effect,'small','ps-z-meta',title+' · '+(item?'Wenn ODER: '+caption(item.any)+' · Wenn UND: '+caption(item.all):'Nicht berechenbar (fehlende Meldung oder Zuordnung).'));
            }
            append(effect,'small','ps-z-meta','Die tatsächliche Gruppeneinstellung und Nachlaufwirkung sind damit nicht belegt. Keine Prognose und kein Laufbeleg.');
          }
        }
        else append(reviewOutput,'small','ps-z-meta','Diese Ankerdefinition ist hier nicht als vollständiger nativer Gruppenbestand belegt. Timer, Input-Boolean oder Vorlagen in der Originalkonfiguration prüfen.');
        if(result.consumer_status==='literal-read'&&Array.isArray(result.consumers)&&result.consumers.length<=64){
          const consumers=append(reviewOutput,'div','ps-time-part');append(consumers,'strong','','Wörtliche Bezüge in den eingelesenen Regeln');
          const allowed=new Set([anchor.entity_id,...result.selection.map(r=>r.entity_id),...(original??[]).map(r=>r.entity_id)]);
          let count=0;
          for(const row of result.consumers){
            const r=brainLineRule(zone,view.rules,zone.scope,row?.entity_id,row?.revision);
            if(!r||!Array.isArray(row.references)||!row.references.length||row.references.some(eid=>!allowed.has(eid)))continue;
            count++;
            append(consumers,'small','ps-z-meta',r.id+' · '+row.references.join(', ')+' · Konfiguration, keine nachgewiesene Wirkung');
            const local=new Set(r.refs.map(e=>e.entity_id));
            const helpers=Array.isArray(row.helpers)?row.helpers.filter(id=>local.has(id)&&/^(?:timer|input_number|input_boolean)\.[a-z0-9_]{1,192}$/.test(id)):[];
            if(helpers.length)append(consumers,'small','ps-z-meta','Weitere genannte Helfer · '+helpers.join(', '));
            const open=make(consumers,'Regelpfad prüfen · '+name(r.row),origin=>{
              if(brainLineRule(zone,view.rules,zone.scope,r.id,r.revision)!==r)return;
              draw('rules',true);
              const target=setupCards.get(r)?.get(null);
              if(target?.isConnected)setupBack(target,origin,'presence','presence-anchor-review');else goRule(r.id,origin);
            });
            open.dataset.presenceAnchorRule=r.id;
          }
          if(!count)append(consumers,'small','ps-z-meta','Kein wörtlicher lokaler Regelbezug belegt; das schließt andere Verbraucher nicht aus.');
          if(Number.isSafeInteger(result.external_count)&&result.external_count>0)
            append(consumers,'small','ps-z-meta','Mindestens '+result.external_count+' weitere nicht lokal angezeigte Regelbezüge.');
        }else append(reviewOutput,'small','ps-z-meta',result.consumer_status==='changed'?
          'Regelstand seit dem Einlesen geändert · Zonen aktualisieren und neu prüfen.':
          'Regelbezüge konnten nicht vollständig eingelesen werden.');
        append(reviewOutput,'p','ps-z-meta','Indirekte Verbraucher, Vorlagen und Sonderwege können fehlen. Keine freigegebene Änderung am Anker, Helfer oder an Regeln.');
      }catch{if(live()){
        reviewOutput.replaceChildren();
        reviewNote.textContent='Quellenvergleich nicht bestätigt. Auswahl im Entwurf bleibt; Bestand neu einlesen und erneut prüfen.';
      }}
      finally{if(live())button.disabled=!ref||!refsForSelection();}
    });
    check.dataset.presenceAnchorCheck='';
    setupOrigins.set('presence-anchor-review',check);
    for(const mid of new Set([review.anchor?.alias?.member_id,...eligible.filter(c=>c.local).map(c=>c.member_id)].filter(Boolean))){
      if(!routeReports.has(mid))routeReports.set(mid,new Set());
      routeReports.get(mid).add(()=>{
        if(reviewOutput.isConnected)invalidate('Quellmeldung seit der Prüfung geändert · erneut prüfen.');
      });
    }
    const selectedLinks=append(box,'div','ps-group-hints');selectedLinks.dataset.presenceSourceLinks='';
    const details=new Map();
    const evidence=c=>{
      const found=new Map();
      for(const path of c.rules){
        const rule=brainLineRule(zone,view.rules,zone.scope,path.entity_id,path.revision);
        if(rule)found.set(rule,{relation:path.relation,routes:[]});
      }
      // A local graph can prove a more precise action chain. For a non-local
      // proposed source only the admitted rule reference survives, never a
      // synthetic trigger node or a guessed helper.
      if(c.row&&setupMember(c.row))for(const route of view.moduleRoutes){
        if(route.from!=='presence'||!route.sources.includes(c.row)||
           !route.triggerSteps.some(t=>t.sources.includes(c.row)))continue;
        const rule=brainLineRule(zone,view.rules,zone.scope,route.program.row.entity_id,route.program.startRevision);
        if(!rule||rule.program!==route.program)continue;
        if(!found.has(rule))found.set(rule,{relation:'trigger',routes:[]});
        found.get(rule).relation='trigger';found.get(rule).routes.push(route);
      }
      return found;
    };
    function sourceCard(c){
      const line=append(selectedLinks,'details','ps-helper-set');line.dataset.presenceSourceDetail=c.entity_id;
      const sourceName=c.name??c.entity_id;
      const title=eligible.some(r=>r!==c&&(r.name??r.entity_id)===sourceName)&&sourceName!==c.entity_id?sourceName+' ('+c.entity_id+')':sourceName;
      append(line,'summary','',title+' · '+(baseline.has(c.member_id)?'Ankerquelle':'Prüfauswahl'));
      append(line,'small','ps-z-meta',c.entity_id+' · '+c.reason);
      if(c.local&&setupMember(c.row))configReport(line,[c.row],()=>{
        const value=[...view.groups.presence,...view.groups.more].find(r=>r.row===c.row)?.value??c.value;
        return 'Einzelmeldung · '+configReading(c.row,value);
      });
      else append(line,'small','ps-z-meta',c.reported?'Beim Abruf gemeldet · keine direkte lokale Meldung':'Meldung beim Abruf offen');
      reviewReuse(line,c,'presence','presence',c.direct?'Quelle prüfen':'Zuordnung der Quelle prüfen','presence-selected:');
      const linked=evidence(c);
      if(!linked.size)append(line,'small','ps-z-meta','Keine weitere eindeutige Regelverknüpfung im Abruf belegt. Keine neue Regel vorgeschlagen.');
      for(const [rule,{relation,routes}] of linked){
        const part=append(line,'div','ps-z-meta');part.dataset.presenceSourceRule=rule.id;
        part.dataset.ruleRevision=rule.revision;
        append(part,'strong','',rule.id+' · '+(relation==='trigger'?'Auslöser':'Regelbezug, kein Auslösebeleg'));
        append(part,'small','ps-z-meta',(rule.state==='on'?'Aktiviert':rule.state==='off'?'Deaktiviert':'Status offen')+
          ' · '+(rule.partial?'Ausschnitt beim Abruf':'Konfiguration beim Abruf')+' · Kein Laufbeleg');
        const go=(helper=null)=>{
          const token='presence-selected:'+c.member_id+':'+rule.id+(helper?':'+helper.member_id:'');
          const b=setupButton(part,helper?'Gebundenen Wert prüfen · '+name(helper):'Regelpfad prüfen · '+name(rule.row),'presence',token,origin=>{
            if(!model.selected.has(c.member_id)||
               brainLineRule(zone,view.rules,zone.scope,rule.id,rule.revision)!==rule)return;
            if(helper&&!evidence(c).get(rule)?.routes.some(route=>!route.partial&&moduleSettings(rule,route).some(b=>b.helper===helper&&b.source===c.row)))return;
            draw('rules',true);
            const target=setupCards.get(rule)?.get(helper)??setupCards.get(rule)?.get(null);
            if(target?.isConnected)setupBack(target,origin,'presence',token);else goRule(rule.id,origin);
          });
          b.dataset.presenceSourcePath=rule.id;b.dataset.presenceSourceMember=c.member_id;
          if(helper)b.dataset.presenceSourceHelper=helper.entity_id;
          b.setAttribute('aria-label',b.textContent+' · '+c.entity_id+' · '+rule.id);
        };
        go();
        const targets=new Set(),parameters=new Set();
        for(const route of routes){
          if(route.partial)continue;
          for(const row of route.targets)if(['input_boolean','timer'].includes(row.domain)&&setupMember(row,rule)){
            if(!targets.has(row)){
              targets.add(row);
              const operations=[...new Set(routes.filter(r=>!r.partial&&r.targets.includes(row)).map(r=>stepCaption(r.operation)))];
              configReport(part,[row],()=> (row.domain==='timer'?'Timeraktion':'Schalthelferaktion')+' · '+row.entity_id+
                ' · '+operations.join(' / ')+' · Zielmeldung '+configReading(row,rule.samples.get(row)));
              const button=make(part,'Helfer öffnen · '+name(row),origin=>{
                if(model.selected.has(c.member_id)&&evidence(c).get(rule)?.routes.some(r=>
                   !r.partial&&r.targets.includes(row)))show(row,origin);
              });
              button.dataset.presenceSourceTarget=row.entity_id;
            }
          }
          for(const {helper,source} of moduleSettings(rule,route)){
            if(helper&&source===c.row&&!parameters.has(helper)){parameters.add(helper);go(helper);}
          }
        }
        if(!routes.length||!targets.size&&!parameters.size)
          append(part,'small','ps-z-meta','Keine direkte Helferbindung aus dieser Quelle belegt. Originalregel prüfen.');
      }
      details.set(c.member_id,line);
      return line;
    }
    function update(){
      let count=0,added=0,notSelected=0;
      for(const c of eligible){
        const chosen=model.selected.has(c.member_id);
        if(chosen){count++;if(!baseline.has(c.member_id))added++;}
        else if(baseline.has(c.member_id))notSelected++;
        if(chosen||details.has(c.member_id)){
          const line=details.get(c.member_id)??sourceCard(c);
          line.hidden=!chosen;
        }
      }
      summary.textContent='Anwesenheitsmelder gemeinsam wählen · '+count+' im Entwurf';
      out.textContent=count+' Melder im Entwurf'+(added?' · '+added+' zusätzlich':'')+(notSelected?' · '+notSelected+' bisherige abgewählt':'')+
        ' · Native Referenz und Regeln unverändert.';
      selectedLinks.hidden=!count;
      invalidate(!ref||!refsForSelection()?'Nicht alle ausgewählten Referenzen sind für den erneuten Ankervergleich belegt. Bestand oder Zuordnung prüfen.':undefined);
      check.disabled=!ref||!refsForSelection();
    }
    make(box,'Nur Anwesenheits-Entwurf zurücksetzen',()=>{model.selected=new Set(baseline);inputs.forEach(([input,r])=>{input.checked=model.selected.has(r.member_id);});update();});
    update();
  }
  // Selected targets are this view's deliberate review only. Existing
  // zone labels, area reference and actual rule authority are independent.
  let climateSelection=null;
  function climateAssignment(parent){
    const candidates=reuseStatus(zone,view,'climate');
    const targets=[...candidates.existing,...candidates.candidates];
    if(!targets.length)return;
    const valid=new Map(targets.map(t=>[t.member_id,t]));
    if(climateSelection===null)climateSelection=new Set(targets.filter(t=>t.local).map(t=>t.member_id));
    climateSelection=new Set([...climateSelection].filter(mid=>valid.has(mid)));
    const box=append(parent,'details','ps-helper-set');box.dataset.climateAssignment='';
    append(box,'summary','','Thermostate & Messorte auswählen · '+targets.length);
    append(box,'small','ps-z-meta','Der native Eingang zur externen Regeltemperatur muss am Thermostat belegt sein. Eine Auswahl von Messorten ändert keine geräteinterne Regelung.');
    append(box,'p','ps-z-meta','Mehrere Stellziele sind möglich. Markierung ist nur der aktuelle Prüfauswahl-Entwurf. Bestehende Zonenlabels, native Regelzuordnungen und der HA-Raumwert bleiben unverändert.');
    const picks=append(box,'div','ps-z-tools');
    const output=append(box,'div','ps-group-hints');
    const render=()=>{
      output.replaceChildren();
      const scoped=targets.filter(t=>climateSelection.has(t.member_id));
      append(output,'strong','',scoped.length+' Stellziele ausgewählt · Entwurf');
      const sourceSets=['temperature','humidity'].map(kind=>{
        const state=reuseStatus(zone,view,kind);
        return [kind,[...state.existing,...state.candidates]];
      });
      for(const t of scoped){
        const group=append(output,'details','ps-entity-information');group.dataset.climateSelected=t.entity_id;group.open=true;
        append(group,'summary','',(t.name??t.entity_id)+' ('+t.entity_id+')');
        const badge=t.local?(t.direct?'Direktes HA-Zonenlabel':'Zonenmitglied · direktes Label prüfen')+' · Regelbezug separat prüfen':
          'Vorschlag · Zonenlabel bestätigen, keine neue Automatisierung';
        append(group,'small','ps-z-meta',badge);
        reviewReuse(group,t,'climate','climate',t.direct?'Thermostat öffnen':'Zuordnung des Thermostats prüfen','climate-device:');
        for(const [kind,sources] of sourceSets){
          const related=sources.filter(c=>c.thermostatPeer?.member_id===t.member_id&&
            c.thermostatPeer?.entity_id===t.entity_id&&c.thermostatPeer?.climateDeviceId===t.climateDeviceId);
          const title=kind==='temperature'?'Temperatur am Thermostat':'Feuchte am Thermostat';
          if(!related.length){append(group,'small','ps-z-meta',title+' · eigene Quelle nicht belegt');continue;}
          for(const row of related){
            const entry=append(group,'div','ps-z-meta');entry.dataset.thermostatSource=row.entity_id;
            append(entry,'strong','',title+' · '+(row.name??row.entity_id));
            append(entry,'small','ps-z-meta',row.entity_id+' · gleicher nativer Gerätebezug · '+
              (row.reported?'Messung gemeldet':'Messung offen')+(row.shared?' · mögliche Mehrfachnutzung':'')+
              (row.direct?' · direktes Zonenlabel':row.local?' · Zonenmitglied, direktes Label prüfen':' · Zonenlabel prüfen')+
              ' · Messort, kein Stellziel und keine automatische Raumreferenz');
            reviewReuse(entry,row,'climate',kind,row.direct?'Messquelle prüfen':'Übernahme dieser Quelle prüfen','climate-peer:'+t.member_id+':');
          }
        }
      }
      if(!scoped.length)append(output,'small','ps-z-meta','Kein Ziel für diese Prüfung gewählt. Keine bestehende Zuordnung wird entfernt.');
    };
    for(const t of targets){
      const label=append(picks,'label','ps-z-meta'),check=append(label,'input');check.type='checkbox';
      check.checked=climateSelection.has(t.member_id);check.value=t.member_id;
      check.setAttribute('aria-label',(t.name??t.entity_id)+' · '+t.entity_id+' · zur Prüfung wählen');
      append(label,'span','',(t.name??t.entity_id)+' ('+t.entity_id+') · '+(t.local?'Zone':'Vorschlag'));
      check.onchange=()=>{
        if(!current()||!check.isConnected)return;
        if(check.checked)climateSelection.add(t.member_id);else climateSelection.delete(t.member_id);
        render();
      };
    }
    render();
  }
  const climateReferenceSelection=new Map();
  function firstClimateReference(parent,kind){
    const model=zone.climateReference,role=model?.roles.get(kind);
    if(!ref||!reloadZone||!role||role.status!=='unbound')return;
    const title=kind==='temperature'?'Zonentemperatur':'Zonenluftfeuchte';
    const area=house?.zones.find(z=>z.zone_id===zone.scope.zone_id&&z.revision===zone.scope.revision)?.area_measurements;
    const bound=area?.bindings[kind==='temperature'?'temperature':'relative_humidity'];
    // Read the same scope as the zone header, rather than inferring a free
    // role because the climate card currently has no usable reading.
    if(house?.snapshot_id!==zone.scope.snapshot_id||area?.area_id!==model.area_id||
       !['zone_id','revision','snapshot_id'].every(k=>area.scope?.[k]===zone.scope[k])||
       bound?.configuration_status!=='not_configured'||bound.reason!=='AREA_FIELD_NULL')return;
    const box=append(parent,'details','ps-helper-set');box.dataset.firstClimateReference=kind;
    append(box,'summary','',title+' · Freie HA-Referenz erstmalig zuordnen');
    append(box,'p','ps-z-meta','Wähle eine bereits vorhandene Messstelle oder eine vollständig belegte native Sammelentität aus diesem HA-Bereich. Kein neuer Mittelwertsensor, keine Änderung der Quellenliste und kein Thermostatregelbefehl.');
    if(!role.candidates.length){
      append(box,'p','ps-z-meta','Keine belegte geeignete Messquelle für die freie Referenz. Vorhandene Geräte einzeln prüfen; nichts automatisch anlegen.');
      return;
    }
    const chooser=append(append(append(box,'div','ps-z-tools'),'label','ps-z-meta',title+' · Vorhandene Messquelle wählen'),'select');
    chooser.dataset.climateFirstChoice=kind;
    append(chooser,'option','','Bitte Messquelle auswählen').value='';
    for(const c of role.candidates)
      append(chooser,'option','',captionFor(c.row)+' · '+(c.kind==='group'?'Native Gruppe':'Einzelmessstelle')).value=c.member_id;
    chooser.value=climateReferenceSelection.get(kind)??'';
    const candidate=()=>role.candidates.find(c=>c.member_id===chooser.value);
    const selectionInfo=append(box,'div','ps-time-part');
    const say=append(box,'p','ps-z-meta');say.setAttribute('role','status');
    let serial=0,pending=null,busy=false,locked=false,mayReload=false;
    const rowReport=(row,unit)=>{
      if(!zone.input.deviceContent.entity_metadata.includes(row)||row.snapshot_id!==zone.scope.snapshot_id)return null;
      const link=zone.input.scopeAliasInput.preparation.registry_member_links.find(l=>l.member_id===row.member_id&&l.entity_id===row.entity_id);
      const value=link?.stock_member,record=zone.input.scopeAliasInput.native_observations.records.find(r=>r.member_id===row.member_id)?.record;
      const stamp=Date.parse(record?.reported_at??'');
      const now=Date.now();
      if(record?.snapshot_id!==zone.scope.snapshot_id||record?.entity?.entity_id!==row.entity_id||
         !Number.isFinite(stamp)||stamp>now||now-stamp>10800000||value?.unit!==unit||
         !Number.isFinite(value.numeric)||value.numeric<(unit==='°C'?-273.15:unit==='°F'?-459.67:0)||
         unit==='%'&&value.numeric>100||!known(value.state))return null;
      return value.numeric+' '+unit;
    };
    const eligible=c=>!!c&&!!rowReport(c.row,c.unit)&&c.sources.every(row=>!!rowReport(row,c.unit));
    const active=(token,key)=>current()&&box.isConnected&&panel.dataset.active==='climate'&&serial===token&&candidate()?.member_id===key;
    const same=(a,b)=>a&&b&&Object.keys(a).length===Object.keys(b).length&&Object.keys(b).every(k=>
      typeof b[k]==='object'&&b[k]!==null?same(a[k],b[k]):a[k]===b[k]);
    const preview=make(box,'Erstzuordnung in HA prüfen',async b=>{
      const c=candidate(),token=++serial;if(!eligible(c)||busy||locked)return;
      pending=null;confirm.hidden=true;busy=true;b.disabled=true;
      const selection={ref,zone_id:zone.scope.zone_id,label_id:zone.scope.tag,area_id:model.area_id,role:kind,
        selection:{entity_id:c.entity_id,member_id:c.member_id,revision:c.revision}};
      const action={action:'reference.bind_zone_climate',target:{entity_id:c.entity_id},data:{}};
      say.textContent='Aktuelle freie Referenzrolle, Messquelle und native Bindung werden geprüft …';
      try{
        const result=await serviceRequest('preview',{climate_reference:selection,action},AbortSignal.timeout(30000));
        if(!active(token,c.member_id))return;
        if(!eligible(c)||result?.status!=='preview'||typeof result.ticket!=='string'||!result.ticket||
           result.other_consumers_unknown!==true||!same(result.climate_reference,selection)||!same(result.action,action)){
          say.textContent='Erstzuordnung nicht bestätigt. Keine HA-Änderung.';return;
        }
        pending={ticket:result.ticket,action,selection,key:c.member_id,token,until:Date.now()+45000};
        say.textContent='Nur die bisher freie HA-Bereichsreferenz „'+title+'“ auf '+c.entity_id+' setzen. Keine Änderung der anderen Referenz, der Quellen, der Regeln oder Thermostatwerte. Weitere Verbraucher der HA-Bereichsreferenz sind nicht vollständig auflösbar.';
        confirm.hidden=false;confirm.disabled=false;
      }catch{if(active(token,c.member_id))say.textContent='Erstzuordnung nicht möglich. Freie Referenz und Messquelle in Home Assistant prüfen.';}
      finally{busy=false;if(b.isConnected)b.disabled=locked||!eligible(candidate());}
    });preview.dataset.firstClimatePreview=kind;
    const confirm=make(box,'Genau diese freie HA-Referenz zuordnen',async b=>{
      const p=pending;if(!p||busy||locked||!active(p.token,p.key))return;
      if(Date.now()>=p.until||!eligible(candidate())){changed();say.textContent='Vorschau abgelaufen oder Quellenmeldung offen. Bitte erneut prüfen.';return;}
      pending=null;busy=locked=true;chooser.disabled=preview.disabled=b.disabled=cancel.disabled=true;
      say.textContent='Bestätigte Zuordnung wird einmal an Home Assistant übergeben …';
      try{
        const result=await serviceRequest('execute',{ticket:p.ticket,action:p.action},AbortSignal.timeout(55000));
        if(!active(p.token,p.key))return;
        const saved={area_id:model.area_id,role:kind,entity_id:p.selection.selection.entity_id,member_id:p.key};
        if(result?.status==='completed'&&result.rule_definition_changed===false&&same(result.reference_saved,saved)){
          say.textContent='Native Referenz gespeichert und zurückgelesen. Regel- und Thermostatwirkung nicht geprüft. Aktualisierung läuft …';
          await reloadZone();return;
        }
        say.textContent='Zuordnung nicht eindeutig bestätigt. Neu einlesen und Original prüfen. Kein automatischer Neuversuch.';
      }catch{if(active(p.token,p.key))say.textContent='Antwort unklar. Neu einlesen und Original prüfen. Kein erneuter Zuordnungsauftrag.';}
      finally{busy=false;mayReload=true;if(reload.isConnected)reload.hidden=false;}
    });confirm.dataset.firstClimateConfirm=kind;confirm.hidden=true;
    const changed=()=>{
      if(locked)return;
      serial++;pending=null;confirm.hidden=true;preview.disabled=busy||!eligible(candidate());
      say.textContent='Die bisher freie native Rolle nur nach ausdrücklicher Prüfung zuordnen. Vorhandene Referenzen bleiben unverändert.';
      report();
    };
    const cancel=make(box,'Entwurf abbrechen',()=>{
      if(locked)return;chooser.value='';climateReferenceSelection.delete(kind);changed();
    });
    const reload=make(box,'Zone neu einlesen',()=>{if(mayReload&&!busy)reloadZone();});reload.hidden=true;
    chooser.onchange=()=>{climateReferenceSelection.set(kind,chooser.value);changed();};
    const originText=o=>o==='direct'?'Direktes HA-Zonenlabel':o==='device'?'Über eindeutiges HA-Gerätelabel zugeordnet':'Zonenbindung belegt · Labelherkunft hier nicht separat ausgewiesen';
    function report(){
      const c=candidate();selectionInfo.replaceChildren();
      if(!c){append(selectionInfo,'div','ps-z-meta','Keine Messquelle ausgewählt.');return;}
      append(append(selectionInfo,'div'),'strong','',c.entity_id+' · '+(c.kind==='group'?'Native Sammelentität':'Einzelmessstelle'));
      append(selectionInfo,'div','ps-z-meta',originText(c.origin));
      append(selectionInfo,'div','ps-z-meta','Gemeldeter Wert · '+(rowReport(c.row,c.unit)??'Nicht verfügbar oder veraltet'));
      if(c.kind==='group'){
        for(const row of c.sources)append(selectionInfo,'div','ps-z-meta',row.entity_id+' · '+(rowReport(row,c.unit)??'Meldung offen')+' · '+originText(c.sourceOrigins.get(row.member_id)));
        append(selectionInfo,'div','ps-z-meta',c.sources.filter(r=>rowReport(r,c.unit)).length+' von '+c.sources.length+' belegten Quellen gemeldet (höchstens 3 h alt). Originalberechnung bleibt unverändert.');
      }
      if(!eligible(c))append(selectionInfo,'div','ps-z-meta','Aktuelle Meldung oder Gruppenabdeckung offen. Keine Erstzuordnung.');
    }
    const repaint=()=>{
      if(!current()||!box.isConnected)return;
      report();if(locked)return;
      if(!eligible(candidate())&&pending){
        serial++;pending=null;confirm.hidden=true;say.textContent='Quellenmeldung seit der Vorschau offen. Neu prüfen.';
      }
      preview.disabled=busy||!eligible(candidate());
    };
    for(const row of new Set(role.candidates.flatMap(c=>[c.row,...c.sources]))){
      if(!routeReports.has(row.member_id))routeReports.set(row.member_id,new Set());
      routeReports.get(row.member_id).add(repaint);
    }
    changed();
  }
  const climateAlternativeSelection=new Map(),climateAlternativeReviews=new Map();
  function climateAlternativePreview(parent,kind){
    const comparison=zone.climateAlternatives?.get(kind);
    const native=climateReferences(zone,view,house).get(kind),title=kind==='temperature'?'Zonentemperatur':'Zonenluftfeuchte';
    if(!comparison||native?.row!==comparison.configured.row)return;
    const declaration=zone.input.scopeAliasInput.areaMeasurements?.declaration;
    const field=kind==='temperature'?'temperature_entity_id':'humidity_entity_id';
    if(declaration?.area_id!==comparison.area_id||declaration?.[field]!==comparison.configured.entity_id||
       !['zone_id','revision','snapshot_id'].every(k=>declaration.scope?.[k]===zone.scope[k]))return;
    const box=append(parent,'details','ps-helper-set');box.dataset.climateAlternative=kind;
    append(box,'summary','',title+' · Alternative Messstelle vergleichen');
    append(box,'p','ps-z-meta','Nur Entwurf: Die konfigurierte native HA-Bereichsreferenz bleibt unverändert. Quellzuordnung beim Einlesen belegt. Keine Speicherung, keine automatische Umstellung.');
    const chooser=append(append(append(box,'div','ps-z-tools'),'label','ps-z-meta','Alternative Einzelmessstelle wählen'),'select');
    chooser.dataset.climateAlternativeChoice=kind;
    append(chooser,'option','','Keine Alternative gewählt').value='';
    for(const c of comparison.candidates)append(chooser,'option','',captionFor(c.row)+' · '+c.entity_id).value=c.member_id;
    chooser.value=climateAlternativeSelection.get(kind)??'';
    const chosen=()=>comparison.candidates.find(c=>c.member_id===chooser.value);
    const readings=append(box,'div','ps-time-part');readings.dataset.climateAlternativeReadings=kind;
    readings.setAttribute('aria-live','polite');
    const displayName=(r)=>captionFor(r.row)+(r.row.device_label?' · '+r.row.device_label:'')+' ('+r.entity_id+')';
    const origin=r=>{
      const labels=zone.brainMembers.get(r.row)?.brainLabels;
      return labels?.entity?.some(item=>item.id===zone.scope.tag)?'Direktes HA-Zonenlabel':
        labels?.device?.some(item=>item.id===zone.scope.tag)?'Über HA-Gerätelabel zugeordnet':'Zonenbindung beim Einlesen belegt';
    };
    const status=(r)=>{
      const link=zone.input.scopeAliasInput.preparation.registry_member_links.find(l=>l.member_id===r.member_id&&l.entity_id===r.entity_id);
      const record=zone.input.scopeAliasInput.native_observations.records.find(o=>o.member_id===r.member_id)?.record;
      const value=link?.stock_member,stamp=Date.parse(record?.reported_at??''),at=Date.now();
      if(record?.snapshot_id!==zone.scope.snapshot_id||record?.entity?.entity_id!==r.entity_id||
        !Number.isFinite(stamp)||stamp>at||at-stamp>10800000||value?.unit!==r.unit||!known(value?.state)||
        !Number.isFinite(value?.numeric)||value.numeric<(r.unit==='°C'?-273.15:r.unit==='°F'?-459.67:0)||
        r.unit==='%'&&value.numeric>100)return {valid:false,text:'HA-Meldung fehlt, ist veraltet oder nicht eindeutig.'};
      return {valid:true,text:new Intl.NumberFormat('de-DE',{maximumFractionDigits:2}).format(value.numeric)+' '+r.unit+
        ' · HA-Meldung '+new Date(stamp).toLocaleString('de-DE',{hour:'2-digit',minute:'2-digit',second:'2-digit',day:'2-digit',month:'2-digit',year:'numeric'})};
    };
    const effect=append(box,'div','ps-z-meta');effect.dataset.climateAlternativeEffect=kind;
    function paint(){
      if(!current()||!box.isConnected)return;
      const alternative=chosen(),old=comparison.configured,oldValue=status(old);
      readings.replaceChildren();
      append(readings,'strong','','Konfigurierte HA-Referenz · '+displayName(old));
      append(readings,'div','ps-z-meta',oldValue.text+' · '+origin(old));
      if(old.kind==='group')append(readings,'div','ps-z-meta','Native Sammelreferenz, heutige belegte Quellen: '+old.source_ids.join(', ')+'. Berechnungsart bleibt unverändert.');
      if(!alternative){effect.textContent='Wähle eine lokale Einzelmessstelle. Hauskachel und Verlauf verwenden weiterhin die konfigurierte Referenz.';return;}
      const next=status(alternative);
      append(readings,'strong','','Entwurf · '+displayName(alternative));
      append(readings,'div','ps-z-meta',next.text+' · '+origin(alternative));
      const membership=memberTools.climateReferenceMembership(zone,alternative.row);
      const caption=memberTools.climateReferenceMembershipText(membership);
      if(caption){
        const note=append(readings,'div','ps-z-meta',caption+' · Stand beim Einlesen. Keine Bewertung der Unabhängigkeit oder Messgüte.');
        note.dataset.climateAlternativeMembership=membership;
      }
      effect.textContent='Nur falls später bewusst die HA-Bereichsreferenz geändert würde: Haus- und Zonenwert würden auf diese einzelne Messstelle zeigen. '+
        (old.kind==='group'?'Der bisherige Sammelquellenvergleich wäre nicht mehr der Verlauf der neuen Referenz. Die alte Sammelentität und ihre Aufzeichnungen blieben erhalten. ':
          'Der Verlauf der anderen Einzelmessstelle bliebe separat; keine rückdatierte oder verschmolzene Kurve. ')+
        'Der vorhandene Luftvergleich nutzt seine eigenen Messquellen, Thermostat-Ist und Soll die eigenen Gerätewerte. Weitere native Verbraucher und deren Wirkung sind nicht vollständig aufgelöst. '+
        (oldValue.valid&&next.valid?'Getrennte HA-Meldungen, keine gesicherte zeitgleiche physische Messung.':'Aktuelle Vergleichswerte offen; keine Wirkung oder Differenz ableiten.');
    }
    const rowActions=tools(box);
    make(rowActions,'Konfigurierte Messstelle öffnen',b=>show(comparison.configured.row,b));
    const altButton=make(rowActions,'Gewählte Messstelle öffnen',b=>{
      const c=chosen();if(c&&current())show(c.row,b);
    });
    // The existing hypothetical field consequences above are not duplicated.
    // On explicit request, add only reference-specific configured evidence
    // from the already admitted local graph; never perform a further read.
    const impact=append(box,'div','ps-time-part');impact.dataset.climateAlternativeReview=kind;impact.hidden=true;
    const clearReview=()=>{impact.replaceChildren();impact.hidden=true;climateAlternativeReviews.delete(kind);};
    const renderReview=()=>{
      if(!current()||!box.isConnected)return;
      const c=chosen(),review=climateReferenceChangeReview(zone,view,kind,c);
      clearReview();impact.hidden=false;
      append(impact,'strong','','Lokale Regelbezüge zum geplanten Referenzwechsel');
      if(!review){append(impact,'div','ps-z-meta','Gültige Auswahl oder Konfigurationsstand fehlt. Kein Änderungsvergleich.');return;}
      climateAlternativeReviews.set(kind,c.member_id);
      append(impact,'div','ps-z-meta',review.checked+' von '+review.total+' hier sichtbaren Automationen mit beibehaltener Regelrevision; '+
        review.partial+' davon ohne vollständigen Pfad. '+(review.total-review.checked)+' sichtbare Regeln ohne bestätigten Revisionsbezug. Nur beim Einlesen belegter Ausschnitt, kein erneuter Abruf.');
      if(!review.found.length)append(impact,'div','ps-z-meta','Kein wörtlicher Bezug zu diesen beiden Sensoren im sichtbaren Ausschnitt belegt. Andere Verbraucher bleiben offen.');
      for(const {rule,matches} of review.found.slice(0,12)){
        const part=append(impact,'div','ps-time-part');
        append(part,'strong','',name(rule.row)+' ('+rule.id+')');
        append(part,'div','ps-z-meta',(rule.state==='on'?'Aktiviert':rule.state==='off'?'Deaktiviert':'Status offen')+
          (rule.partial?' · Ausschnitt':'')+' · Konfiguration, kein Laufbeleg');
        for(const m of matches.slice(0,6)){
          append(part,'div','ps-z-meta',m.side+' · '+m.entity_id+' · '+
            (m.step===null?'Wörtlicher Konfigurationsbezug, genaue Stelle offen':
              'Schritt '+m.step+' · '+(m.kind==='trigger'?'Auslöser':m.kind==='condition'?'Bedingung':'Aktion')+' · '+stepCaption(m.operation)+
              (m.direct?' · Direkter Entity-ID-Bezug':' · Bezug genannt, genauer Wirkzusammenhang offen')));
        }
        if(matches.length>6)append(part,'div','ps-z-meta','Weitere '+(matches.length-6)+' sichtbare Fundstellen in dieser Regel.');
        const token='climate-alternative-review:'+kind+':'+c.member_id+':'+rule.id;
        const button=setupButton(part,'Regelpfad ansehen · '+name(rule.row),'climate',token,origin=>{
          if(chosen()!==c||brainLineRule(zone,view.rules,zone.scope,rule.id,rule.revision)!==rule)return;
          draw('rules',true);
          const target=setupCards.get(rule)?.get(null);
          if(target?.isConnected)setupBack(target,origin,'climate',token);else goRule(rule.id,origin);
        });
        button.dataset.climateAlternativeRule=rule.id;
      }
      if(review.found.length>12)append(impact,'div','ps-z-meta','Weitere '+(review.found.length-12)+' sichtbare Regelbezüge nicht einzeln aufgeführt.');
      append(impact,'div','ps-z-meta','Direkte Entity-ID-Bezüge bleiben bei einer bloßen Bereichsreferenzänderung dieselben. '+
        'Vorlagen, indirekte Bereichsauswahl, Verzweigungen und Skript-/Szenenaufrufe können anders wirken.');
      append(impact,'div','ps-z-meta',review.opaque+' geprüfte Regeln mit offenen/indirekten Pfaden; '+
        review.scripts+' lokale Skripte und '+review.scenes+' Szenen als Inventar sichtbar, nicht als vollständig aufgelöste Verbraucher geprüft. '+
        'Weitere Zonen, Vorlagen und Integrationen nicht vollständig erfasst. Keine Speicherfreigabe.');
    };
    const reviewButton=make(rowActions,'Regelbezüge im eingelesenen Bestand prüfen',renderReview);
    reviewButton.dataset.climateAlternativeReviewButton=kind;
    const refresh=()=>{
      if(!current()||!box.isConnected)return;
      altButton.disabled=reviewButton.disabled=!chosen();paint();
    };
    chooser.onchange=()=>{
      if(!current()||!box.isConnected)return;
      climateAlternativeSelection.set(kind,chooser.value);clearReview();refresh();
    };
    for(const row of new Set([comparison.configured.row,...comparison.candidates.map(c=>c.row)])){
      if(!routeReports.has(row.member_id))routeReports.set(row.member_id,new Set());
      routeReports.get(row.member_id).add(refresh);
    }
    make(rowActions,'Entwurf zurücksetzen',()=>{if(current()){chooser.value='';climateAlternativeSelection.delete(kind);clearReview();refresh();}});
    refresh();
    // Returning from a local rule reopens the explicitly requested review
    // of the very same selection in this mounted snapshot, not a new read.
    if(chosen()&&climateAlternativeReviews.get(kind)===chosen().member_id)renderReview();
  }
  const climateMeasurementSelection=new Map();
  function climateMeasurementPreview(parent,kind){
    const nativeRef=climateReferences(zone,view,house).get(kind),title=kind==='temperature'?'Zonentemperatur':'Zonenluftfeuchte';
    const local=()=>reuseStatus(zone,view,kind).existing.filter(c=>c.row&&
      !c.group&&!['group','min_max','template','integration','utility_meter','derivative','filter','statistics','trend','average'].includes(zone.platforms.get(c.member_id)));
    const candidates=local();
    const props=append(parent,'details','ps-helper-set');props.dataset.climateMeasurementPreview=kind;
    append(props,'summary','',title+' · Messstellenentwurf');
    append(props,'small','ps-z-meta',nativeRef?'Bestehende HA-Referenz: '+nativeRef.row.entity_id+'. Ihre tatsächlichen Quellen bleiben unverändert.':'Native Bereichsreferenz nicht belegt.');
    append(props,'small','ps-z-meta','Manueller Vergleich tatsächlich gemeldeter Einzelmessstellen, keine bestätigte Quellliste der HA-Referenz. Keine Kopplung an eine Heizungsregel.');
    if(!climateMeasurementSelection.has(kind))climateMeasurementSelection.set(kind,new Set(nativeRef&&candidates.some(c=>c.row===nativeRef.row)?[nativeRef.row.member_id]:[]));
    const selected=climateMeasurementSelection.get(kind);
    const picks=append(props,'div','ps-z-tools');
    const read=()=>{
      const candidates=local(),requested=candidates.filter(c=>selected.has(c.member_id));
      if(!requested.length)return 'Keine Vergleichsmessstelle gewählt.';
      const stamp=Date.now()*1000;
      const readings=requested.map(c=>{
        const metric=zone.liveReports.get(c.member_id),v=c.value;
        const min=v?.unit==='°C'?-273.15:v?.unit==='°F'?-459.67:0;
        const fresh=metric?.row===c.row&&Number.isFinite(metric.stamp)&&stamp>=metric.stamp&&stamp-metric.stamp<=10800000000;
        const valid=fresh&&Number.isFinite(v?.numeric)&&v.numeric>=min&&
          (kind==='humidity'?v.unit==='%'&&v.numeric<=100:['°C','°F'].includes(v.unit));
        return {device:c.row.device_id,valid,unit:v?.unit,value:v?.numeric};
      });
      const values=readings.filter(v=>v.valid),coverage=values.length+'/'+requested.length+' Messstellen · Meldungen höchstens 3 h alt';
      if(!values.length)return 'Kein Mittelwert belegt · '+coverage;
      if(new Set(values.map(v=>v.unit)).size!==1)return 'Verschiedene Einheiten · Kein gemeinsamer Mittelwert · '+coverage;
      if(new Set(values.map(v=>v.device).filter(Boolean)).size!==values.filter(v=>v.device).length)return 'Mehrere Messungen desselben Geräts gewählt · unabhängige Messorte prüfen · '+coverage;
      const sum=values.reduce((n,v)=>n+v.value/values.length,0);
      if(!Number.isFinite(sum))return 'Kein Mittelwert belegt · '+coverage;
      return 'Vergleichsmittel '+new Intl.NumberFormat('de-DE',{maximumFractionDigits:2}).format(sum)+' '+values[0].unit+' · '+coverage+' · keine zeitgleiche oder fortgeschriebene Messung';
    };
    const note=configReport(props,candidates.map(c=>c.row),read);note.dataset.climateMeasurementMean='';
    for(const c of candidates){
      const label=append(picks,'label','ps-z-meta'),check=append(label,'input');check.type='checkbox';
      check.checked=selected.has(c.member_id);check.value=c.member_id;
      check.setAttribute('aria-label',(c.name??c.entity_id)+' · '+c.entity_id+' · Messstelle wählen');
      const membership=memberTools.climateReferenceMembership(zone,c.row);
      const caption=memberTools.climateReferenceMembershipText(membership);
      const source=append(label,'span','',(c.name??c.entity_id)+' ('+c.entity_id+')'+(c.thermostatPeer?' · Thermostatmessort':'')+
        (caption?' · '+caption:''));
      if(caption)source.dataset.climateMeasurementMembership=membership;
      check.onchange=()=>{
        if(!current()||!check.isConnected)return;
        if(check.checked)selected.add(c.member_id);else selected.delete(c.member_id);
        note.textContent=read();
      };
    }
    if(!candidates.length)append(props,'small','ps-z-meta','Keine passende lokale Einzelmessstelle verfügbar; bekannte Quellen im bestehenden Zuordnungsvorschlag prüfen.');
    const aggregate=zone.climateHistory?.get(kind);
    // This graph belongs to the confirmed native area reference, never to
    // the free comparison checkboxes above. Only an explicit click reads
    // the Recorder. A new measurement/zone scope must not inherit it.
    if(!ref||!aggregate||nativeRef?.row!==aggregate.row)return;
    const declaration=zone.input.scopeAliasInput.areaMeasurements?.declaration;
    const field=kind==='temperature'?'temperature_entity_id':'humidity_entity_id';
    const context={zone_id:zone.scope.zone_id,label_id:zone.scope.tag,area_id:declaration?.area_id,role:kind};
    if(declaration?.[field]!==aggregate.entity_id||context.area_id!==aggregate.area_id)return;
    const history=append(props,'div','ps-lux-history');history.dataset.climateHistory=kind;
    append(history,'strong','','Konfigurierte HA-Zonenreferenz · Quellenverlauf');
    append(history,'small','ps-z-meta',aggregate.entity_id+' · '+aggregate.source_ids.length+' heute belegte Gruppenmitglieder: '+aggregate.source_ids.join(', ')+
      '. Unabhängig vom freien Messstellenentwurf; die ursprüngliche HA-Aufzeichnung bleibt getrennt.');
    const output=append(history,'div');
    const live=()=>current()&&props.isConnected&&props.open&&panel.dataset.active==='climate'&&
      zone.climateHistory?.get(kind)===aggregate&&
      climateReferences(zone,view,house).get(kind)?.row===aggregate.row&&
      zone.input.scopeAliasInput.areaMeasurements?.declaration===declaration&&
      declaration[field]===aggregate.entity_id&&declaration.area_id===context.area_id&&
      ['zone_id','revision','snapshot_id'].every(k=>declaration.scope?.[k]===zone.scope[k]);
    const mount=()=>memberTools.mountHistoryComparison(output,aggregate,ref,live,context);
    if(mount())make(history,'Quellenvergleich '+(kind==='temperature'?'Temperatur':'Luftfeuchte')+' zurücksetzen',()=>{
      if(!live())return;
      output.replaceChildren();
      const mounted=mount(),opener=mounted?.querySelector('button');
      if(opener?.isConnected)visit(opener);
    }).dataset.zoneComparisonReset=kind;
  }
  function moduleHelpers(id,parent=panel,compact=null){
    const ids=id==='plan'?setupOrder:[id];
    if(!ids.every(key=>Object.hasOwn(setupRoles,key)))return;
    const area=ids.includes('climate')?climateReferences(zone,view,house):new Map();
    const targets=id==='climate'?view.groups.climate.filter(climateIntent):[];
    const offered=moduleProposals(zone,view,id);
    const allOffers=new Map(offered.map(p=>[JSON.stringify([p.kind,p.unit]),p]));
    const matched=new Set(),shown=new Set(),recommendedRows=new Set(),reviewed=new Set(),{bound,routeRoles,fixed}=setupEvidence();
    const section=append(parent,id==='plan'?'details':'section','ps-module-hints ps-group-hints');
    section.dataset.moduleSetup=id;
    // The top strip is a review entry, never a new switch, editor or
    // declaration of readiness. Only the existing role matrix owns the
    // proposal, and its complete reason remains immediately available.
    const cues=[];
    let missingLux=false,labelsOpen=false;
    const updateCompact=()=>{
      if(!compact)return;
      const missing=id==='climate'&&[...climateReferences(zone,view,house).values()].find(v=>!v.available);
      const best=missing?{short:missing.text,reason:'Messwert der eingerichteten HA-Quelle prüfen.'}:missingLux?{rank:0,short:'Luxmessung offen',reason:'Konfigurierte Helligkeitsbedingung · Die native Bedingung nicht überspringen.'}:
        labelsOpen?{rank:1,short:'Zuordnung prüfen',reason:'Offene Label- oder Regelzuordnung.'}:
        cues.slice().sort((a,b)=>a.rank-b.rank)[0]??{short:'Bestand prüfen',reason:'Vollständige Konfiguration und belegte Verbindungen prüfen.'};
      const value='Einrichtung · '+best.short;
      if(compact.textContent!==value)compact.textContent=value;
      compact.title=value+' · '+best.reason;
    };
    // Report live source loss on the entry itself, not just in collapsed
    // details. Other warnings retain their full original text inside.
    if(compact)compact.dataset.setupSummary=id;
    append(section,id==='plan'?'summary':'strong','',id==='plan'?'Modulkonfiguration · Vorhandenes zuerst':'Vorhandenes zuerst');
    if(id==='climate'){
      if(targets.length){
        const title=targets.length===1?'1 Einzelziel':targets.length+' Einzelziele';
        append(section,'small','ps-z-meta',title+' beim Einlesen · Ist und Soll gehören zum jeweiligen Gerät. Der Heizmodus allein belegt keinen Heizvorgang.');
        cues.push({rank:2,short:title,reason:'Sollwerte einzeln in Home Assistant prüfen.'});
      }else if(area.size)cues.push({rank:2,short:'Messquellen',reason:'HA-Bereichswerte und Sensoren prüfen.'});
      for(const row of Array.from(area.values(),v=>v.row)){
        if(!routeReports.has(row.member_id))routeReports.set(row.member_id,new Set());
        routeReports.get(row.member_id).add(updateCompact);
      }
    }
    if(id==='climate'){climateAssignment(section);for(const kind of ['temperature','humidity']){firstClimateReference(section,kind);climateAlternativePreview(section,kind);climateMeasurementPreview(section,kind);}}
    if(id==='presence'){
      const fixed=zone.programs.filter(p=>p.fixedTimerPath&&p.startRevision===p.fixedTimerPath.path.revision);
      if(fixed.length){
        const paths=append(section,'details','ps-helper-set');paths.dataset.fixedTimerPaths='';
        append(paths,'summary','','Nativer Festtimer · konfigurierter Teilpfad');
        append(paths,'small','ps-z-meta','Ein lokaler Binäreingang und ein nativer Timer. Der Teilpfad ist weder ein vollständiger Anwesenheitsanker noch ein Nachweis tatsächlicher Laufzeit oder alleiniger Timersteuerung.');
        for(const p of fixed){
          const {source,timer,path}=p.fixedTimerPath;
          if(!setupMember(source)||!setupMember(timer)||!setupMember(p.row))continue;
          const line=append(paths,'div','ps-helper-set');line.dataset.fixedTimerRule=p.row.member_id;
          append(line,'strong','',name(source)+' → '+name(timer));
          append(line,'div','ps-z-meta','Konfigurierter Zustandsauslöser Ein → Timer abbrechen · Aus → Timer starten ohne explizites Dauerargument.');
          const duration=path.idle_duration_seconds;
          const currentText=()=>{
            if(path.timer_state==='idle'&&Number.isSafeInteger(duration)&&duration>0)
              return 'HA meldet im Ruhezustand bei Abruf den nativen Zeitwert: '+duration+' s ('+(duration/60).toLocaleString('de-DE',{maximumFractionDigits:2})+' min).';
            return path.timer_state==='active'?'Timer beim Abruf aktiv · feste Grunddauer offen.':
              path.timer_state==='paused'?'Timer beim Abruf pausiert · feste Grunddauer offen.':'Native feste Grunddauer beim Abruf nicht eindeutig belegt.';
          };
          const note=append(line,'div','ps-z-meta',currentText());
          note.setAttribute('aria-live','polite');
          const actionsRow=tools(line),rule=view.rules.filter(r=>r.program===p);
          if(rule.length===1)make(actionsRow,'Regelpfad ansehen',b=>goRule(rule[0].id,b));
          make(actionsRow,'Binäreingang öffnen',b=>show(source,b));
          make(actionsRow,'Timer öffnen',b=>show(timer,b));
          make(actionsRow,'Festtimerpfad erneut prüfen',async b=>{
            b.disabled=true;note.textContent='Aktuellen lokalen Festtimerpfad prüfen …';
            try{
              const response=await serviceRequest('zone-services',{mode:'fixed-timer-review',ref,
                zone_id:zone.scope.zone_id,label_id:zone.scope.tag,member_id:p.row.member_id,
                entity_id:p.row.entity_id,revision:path.revision},AbortSignal.timeout(30000));
              if(!current()||!b.isConnected)return;
              if(!fixedTimerReviewMatches(response,path))throw Error('invalid_response');
              note.textContent='Teilpfad erneut bestätigt. '+currentText()+' Keine Änderung.';
            }catch(_){
              if(current()&&b.isConnected)note.textContent='Teilpfad oder Zeitwert derzeit nicht erneut belegt. Bitte Zone aktualisieren.';
            }finally{if(current()&&b.isConnected)b.disabled=false;}
          });
          append(line,'div','ps-z-meta','Die bei Ruhe gemeldete Dauer wird nicht einem historischen Startbefehl oder einer aktiven Deadline zugeschrieben.');
        }
      }
    }
    if(['presence','light'].includes(id)){
      const models=(insights?.timings??[]).filter(m=>m.zone_id===zone.scope.zone_id&&
        (id==='presence'||m.stages.length===2));
      if(models.length){
        const paths=append(section,'details','ps-helper-set');paths.dataset.moduleTiming=id;
        append(paths,'summary','','Meldepausen & Nachlauf · Varianten vergleichen');
        append(paths,'small','ps-z-meta','Gleiche belegte Zeitkette in beiden Modulen. Erst der ausdrückliche Vergleich liest die Recorder-Fenster. Feste und gegebenenfalls tagesphasenbezogene Entwürfe bleiben ohne Regeländerung.');
        for(const m of models){
          const stage=m.stages[id==='light'?1:0];
          const target=zone.input.deviceContent.entity_metadata.find(row=>row.member_id===m.members.at(-1));
          if(!stage||!target||!setupMember(target))continue;
          const title=m.stages.length===1?'Präsenz-Haltezeit':'Präsenz + Lichtnachlauf · '+name(target);
          const b=make(paths,title,origin=>insights.openTiming(stage.rule_id,stage.parameter.member_id,origin,
            destination=>current()&&visit(destination),m.members));
          b.dataset.timingChain=m.members.join('|');
        }
      }
    }
    const explanation=doc.createElement('details');explanation.className='ps-helper-set ps-module-explanation';
    append(explanation,'summary','','Was bedeutet diese Einrichtung?');
    append(explanation,'small','ps-z-meta','Bedarf gilt, wenn du das Modul nutzt. Vorhandenes, Vorschläge und gemeldete Werte ändern keine HA-Zuordnung. Nach einer Änderung Regeln und Verknüpfungen separat prüfen.');
    if(id==='presence'||id==='plan')append(explanation,'small','ps-z-meta','Melder → Zonenpräsenz → optionale Verbraucher. Ein zusätzlicher Schalthelfer ist nicht bei jedem Anker nötig. Helligkeit und Tageszeit können einzelne Zweige oder die gesamte Regel sperren; maßgeblich sind die belegten Originalpfade.');
    if(id==='light'||id==='lux'){
      append(explanation,'small','ps-z-meta','Grundfunktion: Anwesenheit → Licht ist auch ohne Helligkeitssensor möglich. Nur die Erweiterung Helligkeitsabhängigkeit benötigt eine passende Luxmessung.');
      append(explanation,'small','ps-z-meta','Raumhelligkeit in lx, Einschaltgrenze in lx und Dimmvorgabe in % sind getrennt. Dynamische Raumausleuchtung benötigt zusätzlich einen belegten Ist-/Soll-Vergleich; nicht aus der Luxgrenze ableiten. Musik ist nur ohne gemeinsame Sperren als eigener belegter Zweig darstellbar. Bei parallelem Zusatzskript in der Standard-Lichtregel gelten deren gemeinsame Bedingungen auch für das Skript.');
      const configured=[...(bound.get('lux')?.keys()??[])];
      const luxRows=view.groups.lux.filter(({row})=>row.domain==='sensor'&&row.device_class==='illuminance');
      configReport(section,[...configured,...luxRows.map(e=>e.row)],()=>{
        const valid=value=>value?.unit==='lx'&&known(value.state)&&Number.isFinite(value.numeric)&&value.numeric>=0;
        const missing=configured.filter(row=>!valid(luxRows.find(e=>e.row===row)?.value));
        missingLux=missing.length>0;updateCompact();
        if(missing.length)return 'Konfigurierte Helligkeitsbedingung · Messung derzeit offen: '+missing.map(r=>r.entity_id).join(', ')+'. Die vorhandene Bedingung nicht überspringen; native Regel entscheidet.';
        if(configured.length)return 'Helligkeitsbedingung · Native Eingänge gemeldet. Ob eine Bedingung erfüllt ist oder ein Schritt lief, bleibt getrennt.';
        if(luxRows.some(e=>valid(e.value)))return 'Optionale Helligkeitserweiterung · Lokale Luxmessung vorhanden. Regelzuordnung separat prüfen.';
        return luxRows.length?'Optionale Helligkeitserweiterung · Luxmessung derzeit nicht verfügbar. Grundfunktion ohne Lux bleibt davon getrennt.':
          'Optionale Helligkeitserweiterung · Kein lokaler Luxsensor belegt. Vorhandene Quellen im Helligkeitsmodul prüfen; Grundfunktion ohne Lux möglich.';
      }).dataset.setupLuxRequirement='';
      configReport(explanation,plan.lights.map(e=>e.row),()=>{
        const available=plan.lights.filter(e=>e.value.state==='on'&&Number.isInteger(e.value.brightnessPct)&&e.value.brightnessPct>=0&&e.value.brightnessPct<=100);
        return 'Dimmvorgabe (%) · Nur bei passend dimmbarem Ziel und begründetem Sollwert. '+(available.length?
          available.length+' Lichtziele melden einen aktuellen Dimmwert.':'Aktuell kein gemeldeter Dimmwert.')+' Ausgeschaltete oder nicht gemeldete Geräte dadurch nicht als undimmbar einstufen.';
      }).dataset.setupDimRequirement='';
      for(const rule of view.rules){
        const context=lightContext(rule);
        if(!context)continue;
        for(const comp of context.comparisons)configReport(section,[comp.source.row,comp.goal.row],
          ()=>name(rule.row)+' · '+comparisonHeading(comp)+' · '+comparisonValues(comp))
          .dataset.setupLightComparison=rule.id;
        const configured=context.plan;
        if(!configured)continue;
        const sources=[...Object.values(configured.roles),...configured.others].filter(Boolean).map(item=>item.row);
        configReport(section,sources,()=>name(rule.row)+' · Dynamische Regelung · '+lightPlanStatus(rule,configured))
          .dataset.setupDynamicStatus=rule.id;
        configReport(section,sources,()=>lightPlanReadings(configured)+' · Lux-Soll und berechneter Regelschritt bleiben offen; Zieldeckung ist kein Dimmwert.')
          .dataset.setupDynamicValues=rule.id;
      }
    }
    if(id==='mood')append(explanation,'small','ps-z-meta','Unabhängige Präsenzmusik benötigt einen eigenen belegten Musikpfad. Das parallele Zusatzskript einer Standard-Lichtregel ist an deren Wartezeit und Bedingungen gekoppelt. Freigabe, Nachlauf und Playerzustand sind unterschiedliche Fakten.');
    function rowAction(box,row,role,rules){
      if(!setupMember(row))return;
      const token='member:'+row.member_id;
      const uses=new Set([...rules].map(r=>r.id));
      if(shown.has(row.member_id)){
        append(box,'small','ps-z-meta','Gemeinsame Quelle · '+row.entity_id+' · bereits in dieser Übersicht');return;
      }
      shown.add(row.member_id);
      const value=zone.input.scopeAliasInput.preparation.registry_member_links.find(l=>l.member_id===row.member_id&&l.entity_id===row.entity_id)?.stock_member;
      configReport(box,[row],()=>captionFor(row)+' · '+configReading(row,value)+
        (uses.size?' · '+uses.size+(uses.size===1?' Regelbezug':' Regelbezüge')+(role==='presence_helper'?' · Helferrolle prüfen':''):' · Regelverknüpfung offen'));
      if(row===zone.input.scopeAliasInput.presenceAnchor.alias||recommendedRows.has(row.member_id))return;
      // Preserve the single existing draft owner. Shared helpers get exactly
      // one review link in this setup view, not per role or rule branch.
      const r=rules.find(rule=>view.helpers.has(row)&&setupMember(row,rule));
      setupButton(box,r?'Änderung prüfen · '+name(row):'Vorhandene Quelle prüfen · '+name(row),id,token,origin=>{
        if(!setupMember(row,r))return;
        if(!r){show(row,origin);return;}
        if(panel.dataset.active!=='rules'||ruleFilter)draw('rules',true);
        const target=setupCards.get(r)?.get(row);
        if(target?.isConnected)setupBack(target,origin,id,token);
        else goRule(r.id,origin);
      }).dataset.moduleSetupMember=row.member_id;
    }
    function offerAction(box,proposal){
      const {kind,unit,caption}=proposal,key=JSON.stringify([kind,unit]);
      if(matched.has(key))return;matched.add(key);
      append(box,'small','ps-z-meta','Anlegen prüfen · Auswahl und Vorschau; bereits vorhandene Regeln werden nicht ersetzt.');
      if(ref&&reloadZone)fromModule(box,id==='plan'&&kind!=='scene'&&kind!=='presence_helper'?'Sammelsensor · '+caption:caption,kind,
        id==='plan'?JSON.stringify(['plan',kind,unit]):key,{proposal,path:id==='plan'?parent:undefined});
    }
    const grouped=kind=>kind==='light'?plan.lights:kind==='scene'?plan.scenes:kind==='media'?view.groups.mood.filter(e=>e.row.domain==='media_player'):
      kind==='switches'?switches:kind==='climate'?view.groups.climate.filter(e=>e.row.domain!=='sensor'):[];
    const roleTargets=new Map();
    const shortcuts=id==='light'?append(section,'div','ps-z-tools ps-config-local'):null;
    if(shortcuts){
      for(const [role,label] of [['lux','Helligkeitserweiterung prüfen'],['illumination','Dynamische Regelung prüfen'],['time','Tageszeit prüfen']]){
        const b=make(shortcuts,label,origin=>localSetup(origin,roleTargets.get(role)));
        b.dataset.configAspect=role;
      }
    }
    for(const key of ids){
      const container=id==='plan'?append(section,'details','ps-helper-set'):section;
      if(id==='plan')append(container,'summary','',names[key]);
      // A recommended source comes before subordinate workflow roles. Never
      // pre-bind one of two equal candidates, nor turn a local source into a
      // new HA helper implicitly.
      for(const [kind,title,required] of setupRoles[key]){
        const role=append(container,'details','ps-entity-information');
        role.dataset.setupRole=kind;
        if(id===key)roleTargets.set(kind,role);
        const climateRef=area.get(kind);
        const evidence=reuseKinds.has(kind)?reuseStatus(zone,view,kind):null;
        // A declared reference remains the first choice even during an
        // outage. Keep alternatives available for deliberate review.
        const review=climateRef&&evidence?{...evidence,recommended:null,ties:[],
          candidates:(evidence.candidates??[]).filter(c=>c.member_id!==climateRef.row.member_id)}:evidence;
        const bindings=bound.get(kind)??new Map(),links=new Set(routeRoles.get(kind)??[]),values=fixed.get(kind)??new Map();
        const rows=new Map(bindings);
        if(climateRef){
          for(const rule of bindings.get(climateRef.row)??[])links.add(rule);
          if(!rows.has(climateRef.row))rows.set(climateRef.row,new Set());
        }
        for(const candidate of review?.existing??[])if(candidate.row&&setupMember(candidate.row)&&!rows.has(candidate.row)&&
          !(kind==='duration'&&(bound.get('adaptive_basis')?.has(candidate.row)||bound.get('adaptive_max')?.has(candidate.row))))rows.set(candidate.row,new Set());
        for(const {row} of grouped(kind))if(setupMember(row)&&!rows.has(row))rows.set(row,new Set());
        const anchor=kind==='anchor'&&zone.input.scopeAliasInput.presenceAnchor.alias;
        const offered=[...allOffers.values()].filter(p=>p.kind===kind);
        const has=rows.size||links.size||anchor||values.size;
        const state=climateRef?'HA-Bereichsreferenz':has?values.size&&!rows.size&&!links.size?'Änderung prüfen · feste Werte':
          review&&rows.size&&!bindings.size?'Vorhandene Kandidaten · Rolle prüfen':'Vorhanden':review?.candidates?.length?'Übernehmen prüfen':offered.length?'Anlegen prüfen':
          review?.complete&&!review.uncertain?.length?'Keine geeignete Quelle belegt':'Unklar – Bestand prüfen';
        if(compact){
          // Do not elevate a Boolean-shaped candidate into a proven
          // presence role. Strong suggestions belong to the full review.
          const c=review?.recommended;
          const short={presence:'Melder prüfen',anchor:'Zonenpräsenz prüfen',light:'Lichtziele prüfen',light_path:'Lichtregel prüfen',
            lux:'Luxquelle prüfen',threshold:'Luxgrenze prüfen',time:'Zeitfenster prüfen',media:'Player prüfen',soundcloud:'Musikregel prüfen',
            temperature:'Temperatur prüfen',switches:'Schalter prüfen',climate:'Raumklima prüfen'}[kind];
          if(short){
            const proven=kind==='presence'&&c&&(review?.anchor?.sources??[]).some(ref=>ref.member_id===c.member_id&&ref.entity_id===c.entity_id);
            const label=proven?(c.row?.label??c.name??c.entity_id):null;
            const gap=!has&&!review?.candidates?.length;
            const caption=label?'Ankerquelle · '+label:review?.ties?.length?'Auswahl klären':
              gap?short.replace(' prüfen',' offen'):c&&!has?short.replace(' prüfen',' zuordnen'):short;
            cues.push({rank:required&&!has?2:review?.ties?.length?3:c&&!has?4:required?5:6,
              short:caption,reason:title+' · '+state+(proven?' · Native Ankerquelle':'')});
          }
        }
        const positiveSource=id==='presence'&&kind==='presence'&&!!review?.recommended;
        const heading=append(role,'summary','',positiveSource?title+' · Empfehlung prüfen':title+' · '+(required?'Benötigt im Standardaufbau':'Optional')+' · '+state);
        role.open=key==='presence'&&(kind==='presence'||kind==='anchor'||
          id==='presence'&&kind==='presence_helper'&&(offered.length||review?.recommended||review?.ties?.length))||
          key===id&&kind===setupRoles[key][0][0];
        if(climateRef){
          const row=climateRef.row;
          const source=()=>climateReferences(zone,view,house).get(kind);
          configReport(role,[row],()=>{
            const next=source();
            return next?.row===row?'HA-Bereich · '+captionFor(row)+' → '+next.text:'Zuordnung offen';
          }).dataset.climateReference=kind;
          setupButton(role,'Messquelle öffnen',id,'area:'+row.member_id,b=>{
            if(setupMember(row)&&source()?.row===row)show(row,b);
          }).setAttribute('aria-label','Messquelle öffnen · '+title+' · '+row.entity_id);
          rows.delete(row);
        }
        if(review?.recommended){
          const c=review.recommended;
          append(role,'strong','','Vorschlag · '+(c.name??c.row?.label??c.entity_id));
          append(role,'div','ps-z-meta',c.entity_id+' · '+c.reason);
          if(!reviewed.has(c.member_id)){
            reviewed.add(c.member_id);if(c.row&&['presence','lux','temperature','humidity'].includes(kind))recommendedRows.add(c.member_id);
            if(!c.row||recommendedRows.has(c.member_id))reviewReuse(role,c,id,kind,c.row?'Übernehmen prüfen · vorhandene Quelle':'Übernehmen · Zuordnung prüfen');
          }
          if(c.row)append(role,'small','ps-z-meta','Bereits Zonenmitglied. Prüfe den tatsächlichen Regelbezug separat.');
          if(positiveSource)append(role,'small','ps-z-meta',(required?'Benötigt im Standardaufbau':'Optional')+' · '+state);
        }else if(review?.ties?.length){
          append(role,'strong','','Gleichrangige Quellen · Bitte auswählen');
          for(const c of review.ties){
            append(role,'div','ps-z-meta',(c.name??c.row?.label??c.entity_id)+' · '+c.entity_id+' · '+c.reason);
            if(!reviewed.has(c.member_id)){reviewed.add(c.member_id);if(c.row&&['presence','lux','temperature','humidity'].includes(kind))recommendedRows.add(c.member_id);if(!c.row||recommendedRows.has(c.member_id))reviewReuse(role,c,id,kind,'Auswählen · Quelle prüfen');}
          }
        }
        if(anchor){
          configReport(role,[anchor],()=>anchor.entity_id+' · '+signalText(anchorState(zone))+' · Bestehender Zonenanker');
          const sources=reuseStatus(zone,view,'presence')?.anchor?.sources;
          if(Array.isArray(sources))for(const ref of sources)append(role,'small','ps-z-meta','Native Ankerquelle · '+ref.entity_id);
          else append(role,'small','ps-z-meta','Anker-Eingänge nicht vollständig belegt. Zonenanker bleibt unverändert.');
        }
        if(rows.size){
          const rest=append(role,'details','ps-helper-set');
          append(rest,'summary','','Vorhandene Zonenmitglieder · '+rows.size);
          for(const [row,rules] of rows)rowAction(rest,row,kind,[...rules]);
        }
        for(const {rule:r,field} of values.values()){
          append(role,'small','ps-z-meta',r.id+' · '+field.value+' '+field.unit+' fest · Schritt '+stepNumber(field.node)+' · Kein gebundener Zahlenhelfer');
          links.add(r);
        }
        if(links.size)for(const r of links){
          append(role,'small','ps-z-meta',r.id+' · '+(r.state==='on'?'Aktiviert':r.state==='off'?'Deaktiviert':'Status offen')+' · Konfiguration, kein Laufbeleg');
          const token='route:'+kind+':'+r.id;
          setupButton(role,'Regelpfad prüfen · '+name(r.row),id,token,b=>{
            if(brainLineRule(zone,view.rules,zone.scope,r.id,r.revision)!==r)return;
            if(panel.dataset.active!=='rules'||ruleFilter)draw('rules',true);
            const target=setupCards.get(r)?.get(null);
            if(target?.isConnected)setupBack(target,b,id,token);else goRule(r.id,b);
          });
        }
        const excluded=new Set([review?.recommended?.member_id,...(review?.ties??[]).map(c=>c.member_id)]);
        const candidates=(review?.candidates??[]).filter(c=>!excluded.has(c.member_id));
        if(candidates.length){
          const list=append(role,'details','ps-helper-set');append(list,'summary','','Weitere vorhandene Kandidaten · '+candidates.length);
          for(const c of candidates){append(list,'div','ps-z-meta',(c.name??c.entity_id)+' · '+c.entity_id+' · '+c.reason);if(!reviewed.has(c.member_id)){reviewed.add(c.member_id);reviewReuse(list,c,id,kind,'Zuordnung prüfen');}}
        }
        for(const proposal of offered){
          offerAction(role,proposal);if(kind==='presence'||kind==='presence_helper')append(role,'small','ps-z-meta','Weitere echte Melder im vorhandenen Mehrfachwahl-Editor ausdrücklich auswählen. Eine neue Quelle oder ein Helfer ist noch keine Regelbindung.');
        }
        // Missing/unsupported role must not create another rule or helper.
        if(!has&&!offered.length&&!review?.candidates?.length)append(role,'small','ps-z-meta','Kein sicherer automatischer Anlegevorschlag. Bestehende Regeln, Geräte und Originalkarten bleiben zugänglich.');
      }
    }
    section.append(explanation);
    unifiedRuleReview(section,id);
    // Legacy manual scene handoff stays in the same editor. Positive local
    // drafts do not prove the absence of another HA scene.
    for(const p of offered)if(!matched.has(JSON.stringify([p.kind,p.unit])))offerAction(section,p);
    if(ref&&reloadZone){
      if(id==='plan'||id==='mood')if(plan.lights.length&&!offered.some(p=>p.kind==='scene'))
        fromModule(section,'Lichtszene vorbereiten','scene','manual-scene',{path:id==='plan'?parent:undefined});
      if(id!=='plan')fromModule(section,'Sammelsensoren & Helfer',['presence','lux'].includes(id)?id:null,'helpers');
    }
    updateCompact();
    return open=>{labelsOpen=!!open;updateCompact();};
  }
  if(!pilotActive&&ref&&reloadZone)edit?.onHelpers?.(helpersOpen);
  function helperEditor(parent,row,rule,surface='rule'){
    const value=view.helpers.get(row),limit=zone.limits?.get(row);
    const details=append(parent,'details','ps-helper');
    details.dataset.ruleHelperId=row.entity_id;
    details.dataset.ruleHelperRevision=rule.revision??'';
    details.dataset.ruleHelperSurface=surface;
    const summary=append(details,'summary','',name(row)+' · '+helperCaption(view,row,format));
    if(surface==='rule'){if(!setupCards.has(rule))setupCards.set(rule,new Map());setupCards.get(rule).set(row,details);}
    const roles=(rule.program.parameters??[]).filter(p=>p.helper===row.entity_id).map(p=>p.title);
    for(const input of blueprintBindings(rule))if(input.row===row)roles.push(helperLabels[input.role]);
    for(const input of adaptiveBindings(rule))if(input.row===row&&input.editable)roles.push(helperLabels[input.role]);
    const light=lightContext(rule);
    if(light?.comparisons.some(c=>c.editable&&c.goal.row===row))roles.push('Licht-Messziel der konfigurierten Schwelle');
    if(light?.plan?.roles.ref?.row===row)roles.push('Lux-Referenz des dynamischen Plans');
    if(light?.plan?.roles.goal?.row===row)roles.push('Zieldeckung des dynamischen Plans');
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
    const impacts=[];
    const memberships=zones.filter(z=>z.input.deviceContent.entity_metadata.some(r=>r.member_id===row.member_id&&r.entity_id===row.entity_id));
    for(const z of memberships){
      const same=z.input.deviceContent.entity_metadata.find(r=>r.member_id===row.member_id&&r.entity_id===row.entity_id);
      for(const r of facts.get(z).rules)if(r.refs.includes(same))impacts.push({zone:z,rule:r});
    }
    const ruleCount=new Set(impacts.map(({rule:r})=>r.row.member_id+'|'+r.id)).size;
    const impactCaption='Gelesene Bezüge · '+ruleCount+(ruleCount===1?' Regel':' Regeln')+' · '+memberships.length+
      (memberships.length===1?' Zone':' Zonen')+' · Weitere Bezüge möglich.';
    if(row.domain==='input_number'){
      const impact=append(details,'details','ps-helper-set');impact.dataset.helperImpact='';append(impact,'summary','',impactCaption);
      for(const {zone:z,rule:r} of impacts)append(impact,'small','ps-z-meta',z.title+' · '+r.id+' · '+(r.state==='on'?'Aktiviert':r.state==='off'?'Deaktiviert':'Status offen'));
      append(impact,'small','ps-z-meta','Der Zahlenhelfer kann weitere Regeln beeinflussen. Ein Bezug allein belegt weder Rolle noch Lauf oder Gerätewirkung.');
    }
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
    const uncertainRole=rule.program.moduleSteps?.some(step=>step.originalOnly&&step.ids.includes(row.member_id));
    if(uncertainRole)append(details,'small','ps-z-meta','Messvergleich im nativen Regelschritt · Fachliche Rolle nicht eindeutig. Nur Originalkarte prüfen.');
    const lightUnitReview=uncertainRole||light?.comparisons.some(c=>c.goal.row===row&&!c.editable);
    if(limit&&value&&actions?.openEntity&&!lightUnitReview){
      // Reopening during an outage can recover only the snapshot's original
      // unit and limits. A subsequent reading cannot introduce a new range.
      const unit=zone.liveReports?.get(row.member_id)?.unit??value.unit;
      const label=append(details,'label','ps-z-adjust','Entwurf · Wert in '+(unit??'HA')+' · '+limit.min+' bis '+limit.max);
      const n=append(label,'input');n.type='number';n.min=String(limit.min);n.max=String(limit.max);n.step=String(limit.step);
      n.required=true;
      const notice=append(details,'small','ps-z-meta');
      notice.setAttribute('role','status');
      const simulation=append(details,'div');simulation.dataset.helperSimulation='';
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
      let compare,timing;
      function updateComparison(){
        const timingReady=actual!==null&&insights?.timings?.some(m=>m.stages.some(s=>s.rule_id===rule.id&&s.parameter.member_id===row.member_id&&s.parameter.minutes===actual));
        if(timingReady&&!timing){
          timing=make(details,'Varianten mit Meldepausen vergleichen',origin=>{
            insights.openTiming(rule.id,row.member_id,origin,destination=>current()&&visit(destination));
          });
        }
        if(timing)timing.hidden=!timingReady;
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
        const checked=version,desired=n.valueAsNumber,before=actual;
        const bound=()=>current()&&details.isConnected&&rule.revision===rule.program.startRevision&&
          zone.programs.includes(rule.program)&&rule.refs.includes(row)&&view.helpers.get(row)===value;
        const {zone_id,tag,anchor}=zone.scope;
        actions.openEntity(row,()=>bound()&&version===checked&&canCheck(),b,'input_number.set_value',{value:desired},
          {name:name(row),state:value.state,title:'Helfer '+before+' → '+desired+' '+(unit??'')+' · '+impactCaption+' Gerätewirkung offen.',
            bound,helper:{ref,zone_id,tag,anchor,rule_id:rule.id,revision:rule.revision,member_id:row.member_id,entity_id:row.entity_id,
              before,desired,unit:unit??null,min:limit.min,max:limit.max,step:limit.step,surface}});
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
        const helpers=new Map();
        if(assigned.length){
          moduleRow(paths,r,box,summary,roles,state,helpers);
          for(const {role,row} of assigned)if(!view.helpers.has(row))
            make(box,helperLabels[role]+' · '+row.entity_id,b=>show(row,b));
        }
        for(const row of helperRows)helpers.set(row,helperEditor(box,row,r));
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
    const helpers=new Map();
    moduleRow(paths,r,box,summary,roles,state,helpers);
    if(count){
      const parts=append(box,'div','ps-review-settings');
      for(const field of review.fixed)
        append(parts,'span','',field.title+' · '+field.value+' '+field.unit+' fest');
      for(const field of review.bound)
        append(parts,'span','',field.title+' · Helfer '+field.helper);
      append(box,'p','ps-z-meta','Vorschlag für diese Präsenz-Licht-Regel · Prüfe unten, welche festen Werte du über Zonenhelfer einstellen möchtest. Vorhandene Bindungen bleiben bestehen.');
    }
    append(box,'small','ps-z-meta','Konfigurierter Regelpfad · '+r.id+(r.partial?' · '+(r.program.excerpt||'Ausschnitt'):''));
    endExcerpt(box,r);
    const flow=append(box,'ol','ps-flow-items');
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
      if(!setupCards.has(r))setupCards.set(r,new Map());setupCards.get(r).set(null,line);
      const text=r.state==='on'?'Aktiviert':r.state==='off'?'Deaktiviert':'Status offen';
      append(line,'small','ps-z-kind',(r.managed?'PilotSuite':'Home Assistant')+' · '+text);
      make(line,name(r.row),b=>goRule(r.id,b),'ps-z-name');
      const roles=(r.program.moduleRoles??[]).map(k=>facets[k]).filter(Boolean).join(' · ');
      if(roles)append(line,'small','ps-z-meta','Regelbezüge · '+roles);
      for(const scene of viaScenes??[])if(scene.rules.includes(r.row))
        append(line,'small','ps-z-meta','Direkt und über Szene · '+captionFor(scene.row));
      const stamp=append(line,'strong','ps-z-live');badges.set(r,{line,stamp});
      ruleSuggestions(line,r);
      showLightContext(line,r);
      rulePath(line,r,paths,roles,text);
      const bound=new Map(blueprintBindings(r).map(({role,row})=>[row,helperLabels[role]]));
      const adaptive=adaptiveBindings(r);
      if(adaptive.length){
        append(line,'small','ps-z-meta','Konfigurierte Makroargumente zum Nachlauf · Wirksame Dauer und laufende Frist bestimmt HA.');
        for(const {role,row,unit,timer,editable} of adaptive){
          if(editable&&r.refs.includes(row)&&zone.limits?.has(row)&&actions?.openEntity){
            bound.set(row,helperLabels[role]);
            continue;
          }
          // No editor or control is added for an uncertain or legacy unit.
          // Read the same stock member as the existing inventory card.
          const link=zone.input.scopeAliasInput.preparation.registry_member_links.find(l=>
            l.member_id===row.member_id&&l.entity_id===row.entity_id);
          if(!link)continue;
          const note=append(line,'small','ps-z-meta');note.dataset.adaptiveRole=role;
          const update=()=>{
            const value=link.stock_member;
            const report=known(value.state)&&Number.isFinite(value.numeric)&&(value.unit??null)===unit?
              value.numeric+' '+(unit??'Einheit fehlt'):format(value);
            note.textContent=helperLabels[role]+' · '+name(row)+' · Gemeldet · '+report+
              ' · '+timer.entity_id+' · Nur lesen · '+(unit==='min'?'Istwert oder Bedienbereich prüfen.':
              'Native Einheit '+(unit??'fehlt')+' prüfen. Keine Umdeutung.');
          };
          update();note.dataset.liveCaption=row.member_id;liveLabels.set(note,update);
        }
      }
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
      refresh:created=>reloadZone(carry?.(created)??entry?.createdReturn?.(created)),visit,initialKind,entry}):null;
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
      visit(id==='house'?houseTitle:id==='settings'?settingsTitle:id==='detail'?title:panel.querySelector('h3')??title);
    },'ps-skip-content');
    menu=make(nav,'Menü',()=>setMenu(menu.getAttribute('aria-expanded')!=='true'),'ps-menu-toggle');
    const pages=append(nav,'div','ps-main-links');
    pages.id='ps-main-links';menu.setAttribute('aria-controls',pages.id);
    function setMenu(expand){menu.setAttribute('aria-expanded',String(expand));nav.dataset.expanded=String(expand);}
    setMenu(false);
    const jump=(id,label,fn)=>{
      const b=make(pages,label,origin=>{setMenu(false);fn(origin);});
      b.dataset.page=id;
      if(!['house','settings','brain','dashboards'].includes(id))b.setAttribute('aria-describedby','ps-zone-context');
      if(id!=='settings')deviceSymbol?.(b,id==='mood'?'scene':icon[id]);links.set(id,b);
    };
    jump('house','Alle Zonen',()=>{section('house');visit(houseTitle);});
    jump('settings','Hauseinstellungen',()=>showHouseSettings(settingsTab));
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
    // Keep devices intact and retain the original card/HA handoff.
    const sections=zoneDeviceSections(group,devices);
    if(id==='climate'){
      const rank=entry=>climateIntent(entry)?0:entry.row.domain==='sensor'?2:1;
      for(const {entries} of sections)entries.sort((a,b)=>rank(a)-rank(b));
      sections.sort((a,b)=>rank(a.entries[0])-rank(b.entries[0]));
    }
    for(const {group:device,entries} of sections){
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
  function showMusicPreview(part,rule,source,gate){
    const m=rule.program.musicPreview;
    if(!m||m.controllerIds.length!==2||!m.controllerIds.includes(source.member_id)||!m.controllerIds.includes(gate.member_id)){
      append(part,'p','ps-z-meta','Musikwahl aus dem nativen Katalog oder Zielzuordnung derzeit nicht eindeutig lesbar.');return;
    }
    const box=append(part,'details','ps-entity-information');box.dataset.musicPreview=rule.id;
    append(box,'summary','','Musik beim Präsenzstart · native Auswahl & Vorschau');
    const catalog=m.catalog,choices=new Map(catalog.choices.map(c=>[c.key,c]));
    append(box,'small','ps-z-meta','Natives Planangebot für den im Regelaufruf benannten Raum, keine bestätigte Regelwirkung. Katalog und Planmeldung beim Einlesen höchstens 24 Stunden alt; kein Live-Wiedergabenachweis.');
    const captions=new Map([['arm','Bereitstellen'],['blocked','Blockiert'],['favorite','Favorit vorgesehen'],
      ['keep','Bestehende Wiedergabe beibehalten'],['join','Gruppe beitreten'],['detach_idle','Ohne Wiedergabe aus Gruppe lösen'],
      ['release','Freigeben'],['detach','Aus Gruppe lösen'],['unknown','Ablauf offen']]);
    for(const [intent,caption] of [['ein','Startplan'],['aus','Abgangsplan']]){
      const p=m.plans[intent],favorite=choices.get(p.favorite),coord=p.coordinator;
      append(box,'p','ps-z-meta',caption+' beim Abruf · '+captions.get(p.operation)+
        (favorite?' · Katalogtreffer: '+favorite.title+' (Haushalt offen)':p.favoriteOpen?' · Favorit nicht anzeigbar':'')+
        (coord?' · Koordinator laut Plan '+captionFor(coord):p.coordinatorOpen?' · Koordinator außerhalb der lokalen Zuordnung':'')+'. Kein Laufnachweis.');
    }
    const paths=view.moduleRoutes.filter(r=>r.program===rule.program&&r.mediaVia==='controller'&&
      r.mediaIntent==='ein'&&r.from==='presence'&&r.sources.includes(source)&&r.controllerRows.includes(gate));
    if(paths.length){
      for(const path of paths){
        const steps=path.conditionSteps.map(id=>rule.program.graph.nodes.find(n=>n.node_id===id)).filter(Boolean);
        const time=steps.filter(n=>rule.program.moduleSteps[Number(n.node_id.slice(1))]?.clock).map(n=>n.label);
        append(box,'p','ps-z-meta','Wann · '+(path.branch?path.branch+' · ':'')+
          (time.length?time.join(' · '):'Keine eindeutige Zeitbedingung in diesem Pfad')+
          (path.partial?' · Ausschnitt, weitere Bedingungen möglich.':'.'));
      }
    }else{
      // A partial graph can expose literal clocks immediately before a
      // configured start without proving the full trigger path. Follow only
      // a unique chain of condition nodes on that same branch; no sibling/join.
      const p=rule.program;
      for(const [i,step] of p.moduleSteps.entries()){
        if(step.mediaIntent!=='ein'||!step.controllerIds.includes(source.member_id)||!step.controllerIds.includes(gate.member_id))continue;
        let at=i;const clocks=[];
        while(at>0){
          const incoming=p.graph.edges.filter(e=>e.to_node_id==='n'+at);
          if(incoming.length!==1)break;
          const before=Number(incoming[0].from_node_id.slice(1)),other=p.moduleSteps[before];
          if(!Number.isSafeInteger(before)||before>=at||other?.kind!=='condition'||other.branch!==step.branch)break;
          if(other.clock)clocks.unshift(p.graph.nodes[before].label);
          at=before;
        }
        if(clocks.length)append(box,'p','ps-z-meta','Wann · Zeitbedingung im sichtbaren Startzweig · '+clocks.join(' · ')+'. Vollständiger Auslöserpfad offen.');
      }
      append(box,'p','ps-z-meta','Wann · Präsenzstart ist vorgesehen; der aufgelöste Zeit-/Bedingungspfad bleibt offen.');
    }
    const nativeTime=zone.timeRules?.find(r=>r.rule_id===rule.id&&r.revision===rule.program.startRevision);
    if(nativeTime?.paths?.some(p=>p.weekdays_restricted||p.kind==='time-trigger')){
      append(box,'p','ps-z-meta','Vorhandene feste Auslöser und Wochentage bleiben beim Hauszeit-Versatz unverändert. Ruhezeit gilt am tatsächlichen lokalen HA-Tag; dieser Vergleich wertet sie nicht aus.');
    }
    append(box,'p','ps-z-meta','Der native Controller entscheidet über Gruppen, Favoritenpriorität und weiteres Verhalten. Katalog und lokale Player sind getrennte Quellen. Gemeinsamer Sonos-Haushalt nicht belegt. Hier keine Änderung von Helfern, Regeln oder Musik.');
    const titleCounts=new Map();
    for(const c of catalog.choices)titleCounts.set(c.title,(titleCounts.get(c.title)??0)+1);
    const titleIndex=new Map();
    const favorite=append(append(box,'label','','Musikvorschau · HA-Favorit'),'select');
    favorite.dataset.musicFavorite='';
    append(favorite,'option','','Favorit wählen').value='';
    for(const c of catalog.choices){
      const n=(titleIndex.get(c.title)??0)+1;titleIndex.set(c.title,n);
      append(favorite,'option','',c.title+((titleCounts.get(c.title)??0)>1?' · Variante '+n:'')).value=c.key;
    }
    if(catalog.omitted)append(box,'small','ps-z-meta',catalog.omitted+' native Einträge ohne geeigneten Anzeigenamen nicht angeboten.');
    const target=append(append(box,'label','','Möglicher lokaler Player'),'select');target.dataset.musicTarget='';
    append(target,'option','','Zonengerät wählen').value='';
    const rows=new Map(m.players.map(row=>[row.member_id,row]));
    for(const row of m.players){
      const shared=sharedZoneText(row,index);
      append(target,'option','',captionFor(row)+(shared?' · '+shared:'')).value=row.member_id;
    }
    target.disabled=!m.players.length;
    if(!m.players.length)append(box,'small','ps-z-meta','Kein lokaler SoundCloud-Player als Kandidat lesbar. Haushaltsbindung offen.');
    const note=append(box,'p','ps-z-meta','Keine Auswahl gespeichert.');note.dataset.musicDraft='';note.setAttribute('role','status');
    const clear=()=>{favorite.value=target.value='';note.textContent='Keine Auswahl gespeichert.';};
    favorite.value=target.value='';
    const update=()=>{
      if(!current()||!box.isConnected||brainLineRule(zone,view.rules,zone.scope,rule.id,rule.revision)!==rule||
         rule.program.musicPreview!==m){clear();return;}
      const c=choices.get(favorite.value),row=rows.get(target.value);
      if(!c||!row){note.textContent='Favorit und Zonengerät für die Vorschau wählen.';return;}
      const entry=view.groups.mood.find(x=>x.row===row),group=entry?.speaker?.()?.group;
      note.textContent='Entwurf · Katalogfavorit '+c.title+' · möglicher Player '+captionFor(row)+
        (group?(group.members.length>1?' · gemeldete Playergruppe ('+group.members.length+')':' · gemeldet einzeln'):' · Gruppenzuordnung offen')+
        (!known(entry?.value?.state)?' · Gerätestatus offen':'')+
        '. Katalog-/Player-Haushalt nicht belegt. Weitere Bedingungen und Prioritäten gelten. Regelziel nicht bestätigt. Keine Änderung gespeichert.';
    };
    const verification=append(box,'p','ps-z-meta');verification.setAttribute('role','status');
    verification.dataset.musicVerified='';
    let requestNo=0;
    const invalidate=()=>{requestNo++;verification.textContent='';};
    const change=()=>{invalidate();update();};
    favorite.onchange=target.onchange=change;
    if(ref)make(box,'Katalog und Gerät getrennt abgleichen',async b=>{
      const c=choices.get(favorite.value),row=rows.get(target.value);
      if(!c||!row||!current()||!b.isConnected)return;
      const token=++requestNo;
      const data={mode:'music-choice',ref,zone_id:zone.scope.zone_id,label_id:zone.scope.tag,
        rule:rule.id,member_id:rule.row.member_id,revision:rule.program.startRevision,
        catalog:catalog.revision,binding:m.binding,favorite:c.key,player:row.member_id};
      const alive=()=>current()&&b.isConnected&&token===requestNo&&favorite.value===data.favorite&&target.value===data.player;
      b.disabled=true;verification.textContent='Regel, Katalog und lokale Player-Identität werden getrennt erneut gelesen …';
      try{
        const reply=await serviceRequest('zone-services',data,AbortSignal.timeout(30000));
        if(!alive())return;
        if(!reply||reply.status!=='music_choice'||reply.effect!=='none'||reply.write_supported!==false||
           reply.native_binding!=='unresolved'||reply.player_household_binding!=='unresolved'||['zone_id','label_id','rule','revision','binding','catalog','favorite','player'].some(k=>reply[k]!==data[k])){
          verification.textContent='Auswahl nicht erneut bestätigt. Bitte Bestand neu einlesen. Keine Änderung.';return;
        }
        const selected=choices.get(reply.plan?.favorite);
        verification.textContent='Katalog und lokales Gerät getrennt erneut gefunden · Katalog-/Player-Haushalt nicht belegt. '+
          'Beim Abruf ausgewiesener Startplan: '+(captions.get(reply.plan?.operation)??'offen')+
          (selected?' · Katalogtreffer: '+selected.title:'')+
          '. Zuordnung zum nativen Favoritenhelfer weiterhin offen; Gruppenangabe aus ursprünglichem Abruf. Keine Änderung gespeichert.';
      }catch{if(alive())verification.textContent='Auswahl nicht erneut bestätigt. Bitte Bestand neu einlesen. Keine Änderung.';}
      finally{if(b.isConnected)b.disabled=false;}
    }).dataset.musicCheck='';
    make(box,'Vorschau verwerfen',()=>{invalidate();clear();});
    if(ref){
      const native=append(box,'details','ps-entity-information');native.dataset.musicNativeHelpers='';
      append(native,'summary','','Dauerhafte Vorauswahl in HA prüfen');
      append(native,'p','ps-z-meta','Der Original-Helfer wird unter deinem eigenen HA-Benutzer geöffnet. Die App startet keine Musik und speichert keinen Wert. Prüfe danach sowohl die Auswahl als auch den gemeldeten nativen Speicher.');
      const result=append(native,'div');result.dataset.musicHelpersResult='';result.setAttribute('role','status');
      let nativeJob=0;
      const base=()=>({mode:'music-helpers',ref,zone_id:zone.scope.zone_id,label_id:zone.scope.tag,
        rule:rule.id,member_id:rule.row.member_id,revision:rule.program.startRevision,binding:m.binding,catalog:catalog.revision});
      const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
      const label=v=>{
        if(v.kind==='favorite'){
          const choice=choices.get(v.favorite);
          if(!choice)return 'Favorit nicht anzeigbar';
          const matches=catalog.choices.filter(x=>x.title===choice.title);
          return choice.title+(matches.length>1?' · Variante '+(matches.findIndex(x=>x.key===choice.key)+1):'');
        }
        return {inherit:'Zentrale Vorauswahl',unset:'Bitte auswählen',empty:'Leer gemeldet',not_saved:'Kein eigener Speicherwert',unknown:'Offen',missing_catalog:'Favorit nicht anzeigbar oder nicht mehr vorhanden'}[v.kind]??'Offen';
      };
      const validRef=v=>v&&['favorite','inherit','unset','empty','not_saved','unknown','missing_catalog'].includes(v.kind)&&
        (v.kind==='favorite'?choices.has(v.favorite):v.favorite===null);
      make(native,'Helfer und Speicher erneut lesen',async button=>{
        const job=++nativeJob,data=base(),live=()=>current()&&native.isConnected&&button.isConnected&&job===nativeJob;
        button.disabled=true;result.replaceChildren();
        const status=append(result,'p','ps-z-meta','Native Speicherautomation und Favoriten-Helfer werden geprüft …');
        try{
          const reply=await serviceRequest('zone-services',data,AbortSignal.timeout(30000));
          if(!live())return;
          if(reply?.status!=='music_helpers'||reply.mapping!=='unresolved'||reply.native_user_required!==true||
             reply.write_supported!==false||reply.zone_id!==data.zone_id||reply.label_id!==data.label_id||
             reply.catalog!==data.catalog||reply.binding!==data.binding||!hex(reply.review)||
             !Array.isArray(reply.candidates)||reply.candidates.length<2||reply.candidates.length>24||
             new Set(reply.candidates.map(c=>c.member_id)).size!==reply.candidates.length||
             new Set(reply.candidates.map(c=>c.entity_id)).size!==reply.candidates.length||
             reply.candidates.filter(c=>c.option_role==='default-option').length!==1||
             reply.candidates.some(c=>!c||typeof c.entity_id!=='string'||!/^input_select\.[a-z0-9_]{1,192}$/.test(c.entity_id)||
               typeof c.member_id!=='string'||!/^registry:[a-f0-9]{32}$/.test(c.member_id)||
               !['inherit-option','default-option'].includes(c.option_role)||typeof c.zone_label!=='boolean'||typeof c.agrees!=='boolean'||
               !validRef(c.current)||!validRef(c.remembered))){
            status.textContent='Aktuelle native Speicherbindung nicht eindeutig lesbar. Keine Änderung.';return;
          }
          // A saver key matching the literal controller room is a possible
          // source, not a loaded macro binding or a preselected write target.
          const hint=reply.room_candidate??null;
          const preferred=hint&&reply.candidates.find(c=>c.member_id===hint.member_id);
          if(hint!==null&&(!hint||typeof hint!=='object'||Array.isArray(hint)||Object.keys(hint).length!==2||
             hint.reason!=='native_saver_key_matches_controller_room'||preferred?.option_role!=='inherit-option')){
            status.textContent='Aktuelle native Speicherbindung nicht eindeutig lesbar. Keine Änderung.';return;
          }
          status.textContent='Native Speicherautomation für diese Helfer erkannt. Dynamische Controller-Raumzuordnung weiterhin offen; keine automatische Übernahme.';
          const gap=append(result,'div','ps-z-meta');
          gap.dataset.musicControllerGap='unproven';
          append(gap,'strong','','Fehlende native Bindungsbelege');
          append(gap,'div','','Controller-Nutzung nicht belegt: Die aktuell geladene Skript- oder Vorlagenlogik, die genau diesen gespeicherten Schlüssel für die Regel liest, ist nicht nachgewiesen. Ein passender Raumschlüssel, übereinstimmende Speicherwerte oder ein gemeldeter Startplan ersetzen den Leseweg nicht.');
          append(gap,'div','','Sonos-Haushaltsbindung separat nicht belegt: Der Katalog ist keinem Player-Haushalt sicher zugeordnet.');
          if(preferred)append(result,'small','ps-z-meta','Vorauswahl, gespeicherter Wert, Startplan und aktuelle Wiedergabe am Player sind getrennte Aussagen.');
          const sorted=reply.candidates.slice().sort((a,b)=>
            Number(b.option_role==='default-option')-Number(a.option_role==='default-option')||
            Number(b===preferred)-Number(a===preferred)||
            Number(b.zone_label)-Number(a.zone_label)||a.entity_id.localeCompare(b.entity_id));
          const remaining=preferred?sorted.filter(c=>c!==preferred&&c.option_role!=='default-option'):[];
          let other=null;
          for(const row of sorted){
            if(remaining.includes(row)&&!other){
              other=append(result,'details','ps-entity-information');
              append(other,'summary','','Weitere native Auswahlhelfer · '+remaining.length);
            }
            const part=append(remaining.includes(row)?other:result,'section','ps-z-wires');
            if(row===preferred)part.dataset.musicRoomCandidate=row.member_id;
            append(part,'strong','',row.option_role==='default-option'?'Zentrale Vorauswahl · mehrere Räume können davon abhängen':
                row===preferred?'Vermutlicher eigener Zonenwert':
                  row.zone_label?'Vorauswahl mit Zonenlabel · native Zuordnung prüfen':'Vorauswahl ohne belegte Zonenbindung');
            if(row===preferred)append(part,'small','ps-z-meta','Speicherkennung passt zur Raumkennung der Regel. Controller-Nutzung und ausschließliche Zonenbindung offen.');
            append(part,'div','ps-z-meta',row.entity_id);
            append(part,'div','','Auswahl · '+label(row.current)+' · Speicher gemeldet · '+label(row.remembered));
            append(part,'small','ps-z-meta',row.agrees?'Werte beim Abruf übereinstimmend; kein Neustart-Nachweis.':
              row.remembered.kind==='not_saved'&&row.current.kind==='inherit'?'Kein eigener Speicherwert bei zentraler Vorauswahl; keine Abweichung nachgewiesen.':
              row.remembered.kind==='favorite'&&row.current.kind==='inherit'?'Eigener Favorit weiterhin im Speicher; tatsächliche Vererbung bleibt offen.':
              'Auswahl und Speicher stimmen nicht nachweislich überein.');
            const launch=make(part,'Diesen Original-Helfer öffnen',async b=>{
              if(!live()||!b.isConnected)return;
              b.focus?.({preventScroll:true});
              const selection={ref,entity_id:row.entity_id,member_id:row.member_id,
                  music_helper:{...data,review:reply.review}};
              const opened=await memberTools.inlineOriginal(doc,selection,()=>live()&&b.isConnected,b);
              if(live())status.textContent=opened?'Native HA-Karte geöffnet. Nach eigener Änderung beide Werte erneut lesen.':
                'Original-Helfer jetzt nicht bestätigt. Bitte Bestand neu lesen. Keine Änderung.';
            });
            launch.dataset.musicNativeOriginal=row.member_id;
            launch.dataset.originalLaunch='';
          }
        }catch{if(live())status.textContent='Native Speicherbindung derzeit nicht erneut prüfbar. Keine Änderung.';}
        finally{if(button.isConnected)button.disabled=false;}
      }).dataset.musicHelperReview='';
    }
  }
  function showSoundCloud(parent=panel){
    const inputs=soundCloudInputs(zone,view);
    const box=append(parent,'section','ps-module-hints');
    box.dataset.soundcloudInputs='';
    append(box,'strong','','SoundCloud · Präsenzstart & Nachlauf');
    append(box,'p','ps-z-meta','Freigabe für einen Start durch die Präsenzregel, kein Wiedergabestatus. Weitere Bedingungen, Gruppenzuordnung und tatsächliche Wirkung bleiben getrennt.');
    if(!inputs.size){
      append(box,'small','ps-z-meta','Keine eindeutige lokale Präsenzstart-Freigabe in den vorliegenden Steuerungsbezügen.');
      return;
    }
    const report=(parent,row,caption)=>{
      const label=append(parent,'p','ps-z-meta');label.dataset.liveCaption=row.member_id;
      const sync=()=>{label.textContent=caption();};liveLabels.set(label,sync);sync();return label;
    };
    const seenHelpers=new Set();
    for(const [gate,entries] of inputs){
      const section=append(box,'section','ps-z-rule');section.dataset.soundcloudGate=gate.member_id;
      append(section,'strong','','Präsenzstart-Freigabe · '+captionFor(gate));
      const shared=sharedZoneText(gate,index);
      if(shared)append(section,'small','ps-z-meta',shared);
      const sample=entries[0].rule.samples.get(gate);
      const currentGate=()=>entries.every(entry=>entry.rule.samples.get(gate)===sample)?binary(sample?.state):null;
      const state=append(section,'p','ps-z-meta');state.dataset.liveCaption=gate.member_id;
      const bar=tools(section),change=actions?.openEntity&&make(bar,'Freigabe prüfen',b=>{
        const before=currentGate();
        if(!before||!current()||!b.isConnected)return;
        const wanted=before==='on'?'off':'on';
        const ready=()=>current()&&b.isConnected&&currentGate()===before;
        actions.openEntity(gate,ready,b,'input_boolean.turn_'+wanted,{},
          {name:name(gate),state:before,title:'Präsenzstart-Freigabe '+(wanted==='on'?'einschalten':'ausschalten')+
            ' · Kann laufende Regeln und andere Zonen betreffen'});
      });
      const sync=()=>{
        const value=currentGate();
        state.textContent='Gemeldete Freigabe · '+(value==='on'?'Ein':value==='off'?'Aus':'Offen');
        if(change){change.textContent='Freigabe '+(value==='on'?'ausschalten':value==='off'?'einschalten':'prüfen');change.disabled=!value;}
      };
      liveLabels.set(state,sync);sync();
      make(bar,'Zur Freigabe-Helferkarte',b=>show(gate,b));
      for(const {rule,source,afterrun} of entries){
        const part=append(section,'div','ps-z-wires');part.dataset.soundcloudRule=rule.id;
        make(part,captionFor(rule.row)+' · '+(rule.state==='on'?'Beim Abruf aktiviert':rule.state==='off'?'Beim Abruf deaktiviert':'Regelstatus offen'),b=>goRule(rule.id,b));
        report(part,source,()=>{
          const alias=zone.input.scopeAliasInput.presenceAnchor?.alias;
          const sample=source===alias?anchorState(zone):binary(rule.samples.get(source)?.state);
          return 'Präsenzquelle · '+(source===alias?'Zonenpräsenz · '+source.entity_id:captionFor(source))+' · '+signalText(sample);
        });
        if(source!==zone.input.scopeAliasInput.presenceAnchor?.alias)make(part,'Zur Präsenzquelle',b=>show(source,b));
        showMusicPreview(part,rule,source,gate);
        if(!afterrun){append(part,'small','ps-z-meta','Nachlauf-Zuordnung offen.');continue;}
        const {helper,timer,fallback}=afterrun;
        report(part,helper,()=>{
          const v=view.helpers.get(helper),n=v?.numeric;
          const valid=known(v?.state)&&Number.isSafeInteger(n)&&n>=0&&n<=86400;
          return 'Nachlauf-Soll bei passender Abgangsmeldung · '+(valid?n+' s'+(n===0?' · Expliziter Nullzweig statt regulärem Timerstart':''):'Wert offen')+
            ' · '+captionFor(helper)+'. Vorlage: Ersatzwert '+fallback+' s, kein gemessener Ablauf.'+
            (valid&&v.unit&&v.unit!=='s'?' HA meldet Einheit '+v.unit+'; Regel verwendet den Zahlenwert in Sekunden.':'');
        });
        const timerValue=view.helpers.get(timer);
        report(part,timer,()=>'Nachlauftimer · '+captionFor(timer)+' · '+(known(timerValue?.state)?timerReport(view,timer,timerValue,format):'Status offen'));
        append(part,'small','ps-z-meta','Konfigurierter Zweig; weitere Bedingungen, Wiedereintritt und Gerätewirkung können den Ablauf ändern.');
        for(const row of [helper,timer]){
          const shared=sharedZoneText(row,index);if(shared)append(part,'small','ps-z-meta',captionFor(row)+' · '+shared);
        }
        if(!seenHelpers.has(helper)){
          seenHelpers.add(helper);helperEditor(part,helper,rule,'soundcloud');
        }else append(part,'small','ps-z-meta','Gemeinsamer Nachlauf-Helfer · siehe oben.');
        make(part,'Zur Nachlauftimer-Karte',b=>show(timer,b));
      }
    }
  }
  function openSetup(id,role=null,origin=null){
    const from=panel.dataset.active;
    draw(id,true);
    const setup=panel.querySelector('[data-module-setup-entry="'+id+'"]');
    if(!setup)return;
    setup.open=true;
    const detail=role==='color'?setup.querySelector('[data-config-color]'):role?setup.querySelector('[data-setup-role="'+role+'"]'):null;
    if(from!==id&&origin){
      const token=origin.dataset.configParent;
      const back=make(detail??setup,'Zurück zu '+names[from],()=>{
        if(!current())return;
        draw(from,true);
        const old=panel.querySelector('[data-config-parent="'+token+'"]');
        if(old?.isConnected)visit(old);
      },'ps-hint-back');back.dataset.configAliasBack='';
    }
    if(detail)detail.open=true;
    visit((detail??setup).querySelector('summary'));
  }
  function draw(id,move=false,connection=null,initialKind=null,carry=null,entry=null){
    if(roomPilotEnabled(zone,preferences)){
      // Every legacy module entry, setup deep-link or return path inside
      // the active pilot resolves to a passive aggregate module. Only the
      // explicit room navigation may select an area-scoped module.
      if(move)section('detail');
      if(roomPilot){roomPilot.showOverall(id,move);preferences.module=panel.dataset.active;}
      else {panel.replaceChildren();append(panel,'p','ps-z-meta','Raum-Pilot · Zuordnung offen. Keine Konfiguration.');}
      return;
    }
    closeRun?.();
    closeRulePath();
    linkedActivity=updateWhy=null;
    groupReadings.clear();
    routeReports.clear();
    presenceModule=airDetail=presenceDiagnostic=null;
    helperOrigins.clear();setupOrigins.clear();setupReturns.clear();setupCards.clear();
    planView=planOrigin=null;
    labelReport=reviewButton=null;
    ruleFilter=connection;
    const filter=connection?.entry.row;
    if(!buttons.has(id)&&id!=='learn'&&!(ref&&id==='dashboards'))id=defaultTab();
    if(move){quick?.(false);section(links.has(id)?id:'detail');}
    preferences.module=id;
    for(const [k,b] of buttons)b.setAttribute('aria-pressed',String(k===id));
    moodPanel?.place();
    badges.clear();hintTargets.clear();hintOrigins.clear();connectionOrigins.clear();panel.replaceChildren();
    const h=append(panel,'h3','',(id==='learn'?'Lernen & Styx':id==='dashboards'?'Weitere HA-Ansichten':names[id])+(filter?' · '+name(filter):''));
    panel.dataset.active=id;
    const helperReturn=draft?.helperReturn;
    if(helperReturn?.module===id&&['zone_id','tag','anchor'].every(k=>helperReturn[k]===zone.scope[k])){
      const receiptRows=zone.input.deviceContent.entity_metadata.filter(r=>r.entity_id===helperReturn.entity_id);
      const receipt=receiptRows.length===1&&receiptRows[0].snapshot_id===zone.scope.snapshot_id&&
        helperReturn.member_id===receiptRows[0].member_id?receiptRows[0]:null;
      const note=append(panel,'div','ps-module-hints');
      // Older group receipts may not contain the new registry identity.
      // Never promote an unqualified new row from a name alone.
      append(note,'strong','',receipt?'Helfer im neuen Zonenbestand bestätigt':'Anlage gemeldet · neuer Zonenbestand noch nicht eindeutig bestätigt');
      append(note,'small','ps-z-meta','Vorhandene Regeln und die tatsächliche Zonenpräsenz bleiben unverändert.');
      if(receipt){
        append(note,'p','ps-z-meta',receipt.entity_id);
        make(tools(note),'Zum neu angelegten Helfer',b=>show(receipt,b));
      }
    }

    h.id='ps-module-heading';
    const scope=append(panel,'span','ps-module-context',id==='dashboards'?'Home Assistant':zone.title);
    scope.title=scope.textContent;h.setAttribute('aria-describedby','ps-module-context');
    scope.id='ps-module-context';
    if(topicCards.has(id)){
      make(panel,'Zu Modulkacheln',()=>visit(topicCards.get(id).button),'ps-topic-return').dataset.topicReturn=id;
    }
    if(id==='presence')presenceDiagnostics(panel);
    let setup=null,reportLabels=null;
    if(Object.hasOwn(setupRoles,id)){
      setup=append(panel,'details','ps-control-set ps-module-setup');
      setup.dataset.moduleSetupEntry=id;
      const summary=append(setup,'summary','','Einrichtung · Bestand prüfen');
      if(['lux','time','switches'].includes(id)){
        const owner=id==='switches'?'presence':'light',role=id==='lux'?'lux':id==='time'?'time':'presence_helper';
        const parentEntry=make(setup,owner==='light'?'Im Lichtmodul einrichten':'Im Anwesenheitsmodul prüfen',origin=>openSetup(owner,role,origin));
        parentEntry.dataset.configParent=id;
      }
      if(['presence','light','mood','climate'].includes(id)){
        const temporal=timeProfile(setup,id);
        if(!temporal)make(setup,'Hauseinstellungen → Zeit & Sonne',origin=>showHouseSettings('time',origin)).dataset.timeHouseJump='';
        make(setup,'Hauseinstellungen → Wetter & Außenwerte',origin=>showHouseSettings('weather',origin)).dataset.weatherHouseJump='';
      }
      if(id==='light')lightTargetSelection(setup);
      if(id==='presence')presenceSourceDraft(setup);
      reportLabels=moduleHelpers(id,setup,summary);
      planShortcut(id,setup);
    }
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
      if(id==='presence')presenceModule=append(panel,'p','ps-presence-anchor',signalText(presenceAttention(zone,view).state)+' · '+zone.scope.anchor);
      if(id==='climate'){
        const air=append(panel,'details','ps-helper-set');
        air.dataset.airComparison='';
        append(air,'summary','','Luftvergleich · Feuchte innen und außen');
        airDetail=append(air,'p','ps-z-meta','');
        paintTopics();
      }
      const configuration=setup??panel;
      reportLabels?.(showModuleHints(id,configuration));
      if(id==='light'&&plan.lights.length&&moodPanel?.placeColor){
        const color=append(configuration,'details','ps-helper-set');
        color.dataset.configColor='';
        append(color,'summary','','Lichtfarbe & Stimmung · Vorschau');
        moodPanel.placeColor(color);
        const local=configuration.querySelector('.ps-config-local');
        if(local){
          const b=make(local,'Lichtfarbe & Stimmung',origin=>localSetup(origin,color));
          b.dataset.configAspect='color';
        }
      }
      if(id==='mood'&&plan.musicRules.length){
        const player=group.some(x=>x.row.domain==='media_player');
        append(configuration,'p','ps-z-meta','SoundCloud · In '+plan.musicRules.length+(plan.musicRules.length===1?' Automation vorgesehen.':' Automationen vorgesehen.')+
          (player?' Die aktuelle Wiedergabe steht beim Player.':' Keine lokale Wiedergabemeldung.'));
        if(plan.musicRules.some(r=>r.program.moduleSteps?.some(step=>step.mediaIntent==='ein'))){
          append(configuration,'small','ps-z-meta','Zentrale Steuerung und Freigabe prüfen, bevor du ein weiteres Musikskript einplanst.');
          showSoundCloud(configuration);
        }
      }
      if(id==='mood'&&plan.lights.length&&ref&&reloadZone){
        if(!plan.scenes.length&&!zone.incomplete)append(configuration,'small','ps-z-meta','Keine Szene direkt zugeordnet. Prüfe vorhandene Szenen und Labels oder erstelle eine Vorlage aus den Lichtwerten.');
      }
      if(id==='mood'&&edit&&plan.lights.length&&view.groups.more.some(e=>e.row.domain==='script'))
        make(configuration,'Licht mit Skript planen',b=>edit.open(null,b,plan.lights.length===1?plan.lights[0].row.entity_id:null));
      if(id==='mood'&&moodPanel){
        if(moodPanel.placeMusic)moodPanel.placeMusic(configuration);
        else moodPanel.place(configuration);
        if(plan.lights.length&&moodPanel.placeColor){
          const colorLink=make(configuration,'Lichtfarbe im Lichtmodul ansehen',origin=>openSetup('light','color',origin));
          colorLink.dataset.configParent='mood';
        }
        append(configuration,'small','ps-z-meta','Deine Auswahl gilt für diese Zonenansicht bis zur nächsten Aktualisierung.');
      }else if(id==='mood'&&group.some(x=>x.row.domain==='media_player'))
        make(configuration,'Stimmung auswählen',()=>open('ps-profile','fieldset select'));
      if(edit&&['presence','lux'].includes(id))make(configuration,'Präsenz- und Lichtregel planen',b=>edit.open(null,b));
      if(!group.length)append(panel,'p','ps-z-meta',({presence:'Keine weiteren Melder oder Timer zugeordnet.',lux:'Kein Helligkeitssensor zugeordnet.',mood:'Keine Szene und kein Player zugeordnet.'})[id]??'Keine passenden Geräte zugeordnet.');
      const collections=moduleCollections(zone,id,group);
      if(collections)compactList(id,collections);
      else deviceList(append(panel,'div','ps-z-list'),id,group);
      const related=collections?append(panel,'div','ps-related-slot'):null;
      if(id!=='more'){
        const members=new Set(group.map(x=>x.row));
        const affected=view.rules.filter(r=>id==='presence'&&(r.anchor||r.program.moduleRoles?.includes('presence'))||
          id==='mood'&&plan.moodRules.includes(r)||
          ['light','lux'].includes(id)&&!!lightContext(r)||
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
  timeHome=timeProfile(timeSetting,'plan');
  if(!timeHome)append(timeSetting,'p','','Keine freigegebenen Zeitquellen im aktuellen Abruf. Vorhandene native Zeitpfade bleiben in den Modulen einsehbar.');
  section(preferences.section??'house');
  draw(pilotActive?(preferences.module??'overview'):preferences.module);
  draft=null;
  if(quick&&preferences.quickZone===key&&preferences.section!=='house')quick(true);
  else preferences.quickZone=null;
  const refresh=(starts,currentRuns=new Map())=>{runs=currentRuns;recent.clear();for(const [id,v] of starts)recent.set(id,v);paint();};
  refresh.readings=changes=>{
    if(!current()||!changes.size)return;
    updateWhy?.();
    let totals=false;
    for(const [z,{tile,presenceLabel,lampCount,luxLabel,roomLabel,groupStates,updatePresence}] of allCards){
      for(const report of groupStates)if(changes.has(report.member))report.update();
      const item=facts.get(z);
      const anchor=z.input.scopeAliasInput.presenceAnchor;
      const anchorChanged=anchor?.alias?.entity_id===z.scope.anchor&&changes.has(anchor.alias.member_id);
      const partChanged=z.reuseReview?.anchorSources?.some(r=>changes.has(r.member_id));
      if(anchorChanged||partChanged){
        // Keep native occupancy for the original rule/Brain paths. The
        // house's quality warning also checks known partial source reports.
        if(anchorChanged)item.presence=anchorState(z);
        const report=updatePresence();
        if(z===zone){
          if(fallbackPresence&&anchorChanged){
            fallbackPresence.dataset.presence=item.presence??'unknown';
            fallbackPresence.textContent=z.title+' · '+signalText(item.presence);
          }
          if(presenceField){
            presenceField.dataset.presence=report.state??'unknown';
            presenceField.textContent=signalText(report.state);
            deviceSymbol?.(presenceField,icon.presence);
          }
          if(presenceModule)presenceModule.textContent=signalText(report.state)+' · '+z.scope.anchor;
        }
        totals=true;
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
    paintTopics();
    roomPilot?.refresh();
    if(lightJump&&view.groups.light.some(e=>changes.has(e.row.member_id)))
      lightJump.hidden=!view.groups.light.some(quickIntent);
    const helpersChanged=[...changes.keys()].some(id=>zone.liveReports?.get(id)?.row.domain==='input_number');
    const timerChanged=[...changes.keys()].some(id=>zone.liveReports?.get(id)?.row.domain==='timer');
    const soundChanged=view.groups.mood.some(({row})=>row.domain==='media_player'&&changes.has(row.member_id));
    const inputChanged=[...changes.keys()].some(id=>['binary_sensor','input_boolean'].includes(zone.liveReports?.get(id)?.row.domain))||
      changes.has(zone.input.scopeAliasInput.presenceAnchor?.alias?.member_id);
    const lightContextChange=view.rules.some(r=>{const c=lightContext(r);return c&&[
      ...c.comparisons.flatMap(x=>[x.source,x.goal]),
      ...Object.values(c.plan?.roles??{}),...(c.plan?.others??[])
    ].some(x=>x&&changes.has(x.row.member_id));});
    if(helpersChanged||timerChanged||soundChanged||inputChanged||lightContextChange||view.groups.lux.some(({row})=>changes.has(row.member_id))){
      for(const parent of brainPath?[panel,brainPath.line]:[panel]){
        for(const el of parent.querySelectorAll('[data-live-caption]')){
          if(el.dataset.liveCaption?changes.has(el.dataset.liveCaption):helpersChanged||lightContextChange)liveLabels.get(el)?.();
        }
      }
    }
    const changedGroups=new Set();
    for(const id of changes.keys()){
      quickLive.get(id)?.();
      for(const report of routeReports.get(id)??[])report();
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
    if(roomPilotEnabled(zone,preferences))return [];
    const rule=view.rules.find(r=>r.id===id&&r.revision===revision);
    const graph=rule?.program?.graph;
    if(!current()||!graph)return [];
    const used=new Set(graph.nodes.flatMap(node=>stepLinks(zone,rule,node.node_id)));
    return rule.refs.filter(row=>used.has(row)&&view.helpers.has(row));
  };
  refresh.helpers=(id,revision)=>boundHelpers(id,revision).map(row=>({row,label:name(row)}));
  refresh.healthPanel=healthPanel;
  refresh.refreshHealth=refreshHealth;
  refresh.refreshRoomCoverage=()=>roomPilot?.refresh();
  refresh.brainHealth=brainHealth;
  refresh.watchHealth=listener=>{healthObservers.add(listener);return ()=>healthObservers.delete(listener);};
  refresh.ruleHintLabel=hint=>zone.hints?.includes(hint)?ruleHintLabel(hint):null;
  refresh.watchRuleHints=listener=>{
    ruleHintObservers.add(listener);
    return ()=>ruleHintObservers.delete(listener);
  };
  refresh.openExistingRuleHint=(...args)=>{
    if(!roomPilotEnabled(zone,preferences))return openExistingRuleHint(...args);
    if(!roomPilot)return false;
    section('detail');roomPilot.showOverall('rules',true);return true;
  };
  refresh.closeRulePath=closeRulePath;
  refresh.openRulePath=(id,revision,origin,edgeId=null)=>{
    if(roomPilotEnabled(zone,preferences))return false;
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
    if(roomPilotEnabled(zone,preferences))return;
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
  refresh.roomPilotActive=()=>roomPilotEnabled(zone,preferences);
  refresh.openRoomModule=(scope,id,origin)=>{
    if(!current()||!roomPilot||!origin?.isConnected||origin.ownerDocument!==doc||!roomPilot.qualify(scope))return false;
    const backSection=preferences.section;
    section('detail');
    return roomPilot.openScoped(scope,id,origin,()=>{
      if(!current()||!origin.isConnected)return false;
      section(backSection);return visit(origin);
    });
  };
  refresh.dock=dock;
  refresh.classic=openDetail;
  refresh.overview=overview;
  refresh.openHousePresence=openHousePresence;
  return refresh;
}
