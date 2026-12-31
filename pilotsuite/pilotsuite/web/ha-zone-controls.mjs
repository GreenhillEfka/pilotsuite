// A view over the same admitted rows used by the device cards and Brain.
// No registry requests, inferred membership or independent state cache.
import {catalogMatch,communicationDesk} from './ha-profile.mjs';
import {homeKitModule} from './ha-member.mjs';
import {standardReview,zoneDeviceGroups} from './ha-zone-data.mjs';
import {exchange} from './ha-actions.mjs';
import {bindZoneHelpers,moduleProposals,zoneSections} from './ha-zone-helpers.mjs';
import {ruleHelperChoices,helperAvailability} from './ha-rules.mjs';

export function sharedZoneText(row,index){
  const [kind,titles]=catalogMatch(row.entity_id,{member:row.member_id},index);
  return kind==='shared'?'Mehrere Zonen · '+titles:'';
}
const binary=s=>s==='on'||s==='off'?s:null;
const known=s=>typeof s==='string'&&s!==''&&!['unknown','unavailable'].includes(s);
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
  const moodRules=view.rules.filter(r=>r.refs.some(m=>['scene','media_player','script'].includes(m.domain)));
  // A local planning entry point is not evidence that no other HA rule exists.
  const gap=lights.length>0&&zone.incomplete===false&&!zone.hintsIncomplete&&
    !view.rules.length&&!zone.hints?.length&&!zone.helperHints?.length;
  const role=id=>view.rules.filter(r=>r.program?.moduleRoles?.includes(id));
  const reviews=new Map();
  for(const rule of lightRules){
    const review=standardReview(zone,rule.program);
    if(review&&review.rule_id===rule.id&&review.rule_revision===rule.revision)reviews.set(rule,review);
  }
  return {lights,scenes,lightRules,moodRules,gap,reviews,timeRules:role('time'),musicRules:role('soundcloud')};
}
export function zoneFacts(zone){
  const {scope,input}=zone,{presenceAnchor,preparation}=input.scopeAliasInput;
  const anchor=presenceAnchor?.record;
  const presence=anchor?.snapshot_id===scope.snapshot_id&&anchor.entity.entity_id===scope.anchor?
    binary(anchor.entity.state):null;
  const source=new Map(preparation.registry_member_links.map(link=>[link.member_id,link]));
  const lights={on:0,off:0,unknown:0},groups=groupsOf(),rules=[],local=new Map();
  for(const row of input.deviceContent.entity_metadata){
    const link=source.get(row.member_id);
    if(row.snapshot_id!==scope.snapshot_id||link?.entity_id!==row.entity_id)continue;
    const value=link.stock_member;
    const entry={row,value,options:zone.sounds?.get(row.member_id)};
    local.set(row,entry);
    if(row.domain==='automation')continue;
    if(row.domain==='light')lights[binary(value.state)??'unknown']++;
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
    rules.push({id:p.row.entity_id,member:p.row.member_id,row:p.row,state:binary(entry.value.state),
      revision:p.revision??p.startRevision??null,partial:p.partial,refs:p.references.filter(r=>local.has(r)&&r!==p.row),
      managed:p.managed,program:p,anchor:p.anchor===true});
  }
  // With more than one sensor there is no implicit choice of room reference.
  const value=groups.lux.length===1?groups.lux[0].value:null;
  const lux=value?.unit==='lx'&&Number.isFinite(value.numeric)&&value.numeric>=0?value.state+' lx':null;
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
  return {presence,lights,lux,groups,rules,helpers,timerReadings:zone.cardReadings};
}

// Only an exact reference in this zone's current definition is a rule helper.
// A report neither defines the configured parameter nor proves that the rule ran.
export function helperCaption(facts,row,format){
  const value=facts.helpers.get(row);
  if(!value)return '';
  const timer=row.domain==='timer';
  const state=timer&&known(value.state)?(facts.timerReadings?.get(row)??format(value)):format(value);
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
  // Respect both the duration contract (whole minutes) and HA's grid relative to min.
  const variants=[-2,-1,1,2].map(delta=>{
    const n=minutes+delta,steps=(n-min)/step,nearest=Math.round(steps);
    const inRange=n>=0&&n<=1440&&n>=min&&n<=max;
    const valid=inRange&&Number.isSafeInteger(nearest)&&Math.abs(steps-nearest)<=Number.EPSILON*Math.max(1,steps)*4;
    return {delta,minutes:n,valid,inRange};
  });
  return {minutes,bindings,variants};
}

// Match the exact local presence trigger and the selected light's action.
// An ambiguous binding stays ambiguous even if only one helper has a report.
export function lightAfterrun(zone,view,light){
  if(!view||!light?.id||light.zone!==zone.scope.zone_id)return null;
  const {lights,reviews}=modulePlan(zone,view);
  const target=lights.find(({row})=>row.member_id===light.id)?.row;
  if(!target)return null;
  let match=null;
  for(const [rule,review] of reviews){
    const {graph,recipe}=rule.program;
    const action=graph.nodes.at(-1);
    const field=review.bound.find(f=>f.role==='duration');
    if(!field||field.entity!==zone.scope.anchor||(recipe?.when??field.when)!=='left'||
       action.kind!=='action'||action.member_id!==light.id||!rule.refs.includes(target)||
       (recipe&&recipe.target!==target.entity_id))continue;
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

export function quickIntent({row,value,options}){
  const d=row.domain,state=value.state;
  if(d==='scene'&&state!=null&&state!=='unavailable')return {title:'Szene aktivieren',action:'scene.turn_on'};
  if(!known(state))return null;
  if(['light','input_boolean','switch','fan'].includes(d)&&binary(state)){
    return state==='on'?{title:'Ausschalten',action:d+'.turn_off'}:{title:'Einschalten',action:d+'.turn_on'};
  }
  if(d==='media_player'&&['media_pause','media_play'].includes(options?.transport))
    return {title:options.transport==='media_pause'?'Pause':'Fortsetzen',action:'media_player.'+options.transport};
  return null;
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
export function houseSummary(zones,facts){
  let present=0,unknown=0;
  const lights=new Map(),reports=new Map(),contradictions=new Set();
  for(const z of zones){
    const value=facts.get(z);
    if(value.presence==='on')present++;
    else if(value.presence!=='off')unknown++;
    for(const {row,value:sample} of value.groups.light){
      if(row.domain!=='light')continue;
      const state=binary(sample.state),id=row.member_id;
      if(state!==null){
        if(reports.has(id)&&reports.get(id)!==state)contradictions.add(id);
        reports.set(id,state);
      }
      lights.set(id,!lights.has(id)||lights.get(id)===state?state:null);
    }
  }
  return {present,unknown,...(contradictions.size?{conflicts:contradictions.size}:{}),lights:[...lights.values()].filter(s=>s==='on').length,
    missing:[...lights.values()].filter(s=>s===null).length};
}
export function roomSummary(zone,house){
  const area=house?.zones.find(z=>z.zone_id===zone.scope.zone_id&&z.revision===zone.scope.revision)?.area_measurements;
  if(!area||house.snapshot_id!==zone.scope.snapshot_id)return [];
  const values=[];
  for(const [type,unit] of [['temperature','°C'],['relative_humidity','%']]){
    const b=area.bindings[type];
    if(b?.configuration_status!=='configured')continue;
    const {status,value}=house.members.find(m=>m.id===b.report_member_id)?.report??{};
    if(b.report_status==='reported'&&status==='consistent_supplied'&&value?.snapshot_id===house.snapshot_id&&
       value.id===b.report_member_id&&(value.unit===unit||type==='temperature'&&value.unit==='°F'))
      values.push(value.state+' '+value.unit);
    else values.push(type==='temperature'?'Temperatur offen':'Feuchte offen');
  }
  return values;
}
const stepTitles=new Map([['state','Zustand'],['numeric_state','Zahlenwert'],['time','Uhrzeit'],
  ['delay','Wartezeit'],['wait_template','Auf Bedingung warten'],['wait_for_trigger','Auf Auslöser warten'],
  ['light.turn_on','Licht einschalten'],['light.turn_off','Licht ausschalten'],['timer.start','Timer starten'],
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

export function showZoneControls({deviceSymbol,house,host,chooser,zones,zone,facts,selected,labels,index,visit,current,showMember,
  goZone,goBrain,goRule,edit,actions,format,preferences,brain,firstMember,devices=[],grouped,openOriginal,moodPanel,ref,reviewLabels,draft,refresh:reloadZone,serviceRequest=exchange}){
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
  const name=row=>labels.get(row.member_id)??row.label;
  const recent=new Map();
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
    for(const [rule,{line,stamp}] of badges){
      const ts=ruleSignal(rule,recent);
      line.dataset.started=String(!!ts);
      const run=running(rule);
      line.dataset.running=String(!!run);
      stamp.hidden=!ts&&!run;
      stamp.textContent=[ts&&'HA-Start um '+time(ts),run?.text,(ts||run)&&'Wirkung offen'].filter(Boolean).join(' · ');
    }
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
      (zones.length===1?' Zone':' Zonen')+' belegt · '+stats.lights+(stats.lights===1?' Licht an':' Lichter an');
    uncertain.hidden=!stats.unknown&&!stats.missing;
    uncertain.textContent=[stats.unknown?'Präsenz offen in '+stats.unknown+(stats.unknown===1?' Zone':' Zonen'):'',
      stats.missing?'Lichtzustand offen bei '+stats.missing:''].filter(Boolean).join(' · ');
    conflict.hidden=!stats.conflicts;
    conflict.textContent=stats.conflicts?'Widersprüchliche Lichtmeldungen bei '+stats.conflicts+
      (stats.conflicts===1?' Licht':' Lichtern'):'';
  }
  showTotals(stats);
  const top=append(host,'div','ps-zone-heading');
  const back=make(top,'‹ Alle Habituszonen · '+zones.length,overview,'ps-z-back');
  back.setAttribute('aria-controls','ps-zone-grid');
  const live=make(top,'',()=>{if(view.rules.some(r=>ruleSignal(r,recent)||running(r)))draw('rules',true);else overview();},'ps-z-live');
  live.hidden=true;
  // Keep the WebGL context, labels, hit testing and event markers together.
  // The full view and overview borrow the same stage, never a second renderer.
  const stage=brain?.querySelector?.('.ps-cortex'),sibling=stage?.nextSibling;
  const map=append(host,'div','ps-zone-map');
  map.hidden=true;
  const guide=append(map,'p','ps-map-guide','Region wählen, um Geräte und Module zu öffnen. Gold zeigt einen HA-Start, Blau eine laufende Automation.');
  const grid=append(host,'div','ps-z-grid');grid.id='ps-zone-grid';
  function fullBrain(){
    if(['zone','member','device'].includes(brain.dataset.level))brain.querySelector('[data-brain-home]')?.click();
  }
  function moveStage(overview){
    if(!stage)return;
    if(overview&&brain.isConnected&&brain.dataset.brainHeld===undefined){
      fullBrain();
      if(brain.dataset.brainHeld!==undefined)return;
      map.hidden=false;map.insertBefore(stage,guide);brain.dataset.overview='true';
    }else if(stage.parentElement===map){
      brain.insertBefore(stage,sibling?.parentElement===brain?sibling:null);
      delete brain.dataset.overview;map.hidden=true;
    }
  }
  for(const z of zones){
    const item=facts.get(z),{presence,lights,lux,rules}=item;
    const tile=make(grid,'',()=>{
      // Opening the current zone preserves the mounted module and its draft.
      if(z===zone)return openDetail();
      preferences.section='detail';preferences.module=null;
      goZone(z.scope.zone_id);
    },'ps-z-tile');
    tile.dataset.presence=presence??'unknown';tile.dataset.zone=z.scope.zone_id;
    if(z===zone)tile.setAttribute('aria-current','true');
    append(tile,'strong','',z.title);
    append(tile,'span','ps-z-presence',signalText(presence));
    const count=z===zone?devices.length:(grouped?.get(z)??zoneDeviceGroups(z).groups).length;
    const lampCount=append(tile,'span','ps-z-light-count',(lights.on||lights.off||lights.unknown?'Licht · ':'')+lightsText(lights));
    append(tile,'span','ps-z-inventory',count+(count===1?' Gerät':' Geräte')+' · '+
      rules.length+(rules.length===1?' Automation':' Automationen'));
    if(lux||item.groups.lux.length)append(tile,'small','',lux??'Lux prüfen');
    const room=roomSummary(z,house);
    if(room.length)append(tile,'small','',room.join(' · '));
    const badge=append(tile,'span','ps-z-live');badge.hidden=true;
    allCards.set(z,{tile,badge,lampCount});
  }
  // The workspace owns exactly one set of zone controls. Keep the same
  // nodes (including unsent input and focus targets) when the 3D view opens.
  const place=host.parentElement,next=host.nextSibling;
  function dock(open){
    moveStage(false);
    if(open){
      if(!current()||!selected||!brain?.isConnected||brain.dataset.brainHeld!==undefined)return;
      const slot=brain.querySelector('.ps-brain-3d__legend');
      if(!slot||brain.contains(host))return;
      section('brain');
      slot.before(host);
    }else if(place&&host.parentElement!==place){
      place.insertBefore(host,next?.parentElement===place?next:null);
    }
  }
  const links=new Map();
  function section(id){
    const atHome=id==='house';
    if(atHome){quick?.(false);dock(false);}
    moveStage(atHome);
    preferences.section=id;
    home.hidden=grid.hidden=!atHome;
    top.hidden=detail.hidden=back.hidden=atHome;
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
    dock(false);
    section('detail');
    visit(title);
  }
  function overview(){
    section('house');
    visit(allCards.get(zone).tile);
  }
  const detail=append(host,'section','ps-zone-detail');
  detail.addEventListener?.('ps-reveal-detail',()=>{
    if(current()&&detail.hidden)section('detail');
  });
  const caption=append(detail,'div','ps-zone-heading');
  const title=append(caption,'h2','',zone.title);title.id='ps-zone-title';
  detail.setAttribute('aria-labelledby',title.id);
  make(caption,selected?'Im Brain öffnen':'Brain einrichten',enterBrain,'ps-z-brain');
  const readings=append(detail,'div','ps-zone-readings');
  readings.setAttribute('aria-label','Aktuelle Meldungen');readings.setAttribute('role','group');
  let lightField;
  for(const [kind,text] of [['presence',signalText(view.presence)],['light',lightsText(view.lights)],
    ['lux',view.lux],...roomSummary(zone,house).map(value=>['climate',value])]){
    if(!text)continue;
    const field=append(readings,'span','ps-reading',text);
    field.dataset.signal=kind;
    if(kind==='light')lightField=field;
    if(kind==='presence')field.dataset.presence=view.presence;
    deviceSymbol?.(field,icon[kind]);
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
      if(row.domain==='light')quickLive.set(row.member_id,()=>{note.textContent=' · '+format(value);});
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
  if(selected&&brain){
    const dock=append(detail,'section','ps-zone-segment');
    dock.hidden=true;dock.setAttribute('aria-label','Brain · '+zone.title);
  }
  if(zone.aggregates?.size){
    const summary=append(detail,'div','ps-z-actions ps-z-aggregate');
    append(summary,'strong','','HA-Sammelwerte');
    const names={lux:'Helligkeit',humidity:'Luftfeuchte',temperature:'Temperatur',presence:'Präsenz'};
    for(const {row,value} of Object.values(view.groups).flat()){
      const a=zone.aggregates.get(row);
      if(!a)continue;
      const reading=format(value),partial=a.reported<a.total;
      const label=names[a.kind]+' · '+reading+' · '+a.reported+'/'+a.total+' Quellen'+(partial?' · Lücke':'');
      const b=make(summary,label,origin=>show(row,origin));
      b.title=name(row)+' · '+row.entity_id;
      b.setAttribute('aria-label',label+' · '+name(row)+' · '+row.entity_id);
      b.dataset.aggregate=a.kind;
    }
  }
  const moduleHeading=append(detail,'h3','ps-z-options-title','Weitere Module');
  moduleHeading.id='ps-modules-title';
  const options=append(detail,'div','ps-z-tabs');
  options.setAttribute('role','group');options.setAttribute('aria-labelledby',moduleHeading.id);
  options.dataset.group='modules';
  const buttons=new Map();
  const names={light:'Licht & Schalter',presence:'Anwesenheit',lux:'Helligkeit',time:'Tageszeit',mood:'Stimmung & Musik',climate:'Raumklima',rules:'Verbindungen',more:'Geräte',manage:'Verwalten'};
  if(ref){
    names.homekit='HomeKit';
    names.communication='Nachrichten & Sprache';
  }
  if(switches.length)names.switches='Schalthelfer';
  const primaryLabels=new Map([['light','Licht & Schalter'],['switches','Schalthelfer'],['more','Geräte'],
    ['rules','Automationen'],['manage','Verwalten']]);
  const counts={more:devices.length,rules:view.rules.length,switches:switches.length};
  const defaultTab=()=>storage.get(key)??(view.groups.light.length?'light':view.rules.length?'rules':'presence');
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
  const plan=modulePlan(zone,view),openTags=(zone.hints?.length??0)+(zone.helperHints?.length??0);
  if(openTags)make(primary,'Zuordnung prüfen · '+openTags,()=>draw('rules',true),'ps-tag-open');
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
  function control(box,entry){
    const {row,value}=entry;
    const card=append(box,'article','ps-z-item');
    card.dataset.directMember=row.member_id;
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
    const detailInfo=append(card,'details','ps-entity-information');
    append(detailInfo,'summary','','Entitätsdetails');
    append(detailInfo,'small','ps-z-meta',row.entity_id+(row.device_label?' · '+row.device_label:''));
    if(row.aliases?.length)append(detailInfo,'small','ps-z-meta','Auch bekannt als '+row.aliases.join(' · '));
    if(zone.aggregates?.has(row)){
      const coverage=zone.aggregates.get(row);
      append(detailInfo,'small','ps-z-meta',coverage.reported+' von '+coverage.total+' Quellen mit Messung');
    }
    const state=row.domain==='scene'?'HA-Szene':
      row.domain==='timer'&&!known(value.state)?format(value):zone.cardReadings?.get(row)??format(value);
    const readingLabel=append(card,'span','ps-z-value',state);
    const bar=tools(card),intent=quickIntent(entry);
    const direct=(origin,intent,data={})=>actions.openQuick(row,current,origin,intent.action,data,
      {name:name(row),title:intent.title,state:value.state});
    let toggle=null,slider=null;
    const updateSwitch=()=>{
      const next=quickIntent(entry);
      if(!actions?.openQuick)return;
      if(next&&!toggle){
        toggle=make(bar,next.title,b=>{
          const latest=quickIntent(entry);
          if(latest&&latest.title===b.textContent)direct(b,latest);
        },'ps-z-primary');
        toggle.dataset.directPart='switch';
      }
      if(toggle){
        toggle.hidden=!next;
        if(next)toggle.textContent=next.title;
      }
    };
    if(intent)updateSwitch();
    make(bar,'Gerätekarte',b=>show(row,b)).dataset.cardOrigin='zone';
    if(openOriginal)make(bar,'Original in HA',()=>openOriginal(row.member_id));
    slider=attachDimmer(card,row,value,actions,current,name(row));
    if(row.domain==='light'||row.domain==='input_number')cardsLive.set(card,()=>{
      readingLabel.textContent=format(value);
      if(row.domain!=='light')return;
      card.dataset.power=binary(value.state)??'unknown';
      updateSwitch();
      if(!slider?.isConnected)slider=attachDimmer(card,row,value,actions,current,name(row));
    });
    if(edit&&['light','scene','script'].includes(row.domain))
      make(bar,'Regel entwerfen',b=>edit.open(null,b,row.entity_id));
    if(row.domain==='media_player'&&entry.options?.level!=null&&actions?.openQuick){
      const l=append(card,'label','ps-z-adjust');
      const text=append(l,'span','','Lautstärke · '+Math.round(entry.options.level*100)+' %');
      const v=append(l,'input');v.type='range';v.min='0';v.max='100';v.value=String(Math.round(entry.options.level*100));
      v.oninput=()=>{text.textContent='Wunsch · '+v.value+' %';};
      make(card,'Lautstärke einstellen',b=>direct(b,{action:'media_player.volume_set',title:'Lautstärke auf '+v.value+' % setzen'},{volume_level:Number(v.value)/100})).dataset.directPart='volume';
    }
    const links=view.rules.filter(r=>r.refs.includes(row));
    if(links.length){
      const origin=make(bar,'Verbindungen · '+links.length,()=>{
        draw('rules',true,{entry,from:preferences.module,quickOpen:preferences.quickZone===key});
      });
      connectionOrigins.set(row,origin);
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
  }
  const link=(box,caption,path)=>{
    const a=append(box,'a','ps-handoff',caption);
    a.setAttribute('href',path);a.setAttribute('target','_blank');
    a.setAttribute('rel','noopener noreferrer');a.setAttribute('referrerpolicy','no-referrer');
    a.setAttribute('aria-label',caption+' (neuer Tab)');
  };
  function labelLink(box,id){
    if(typeof id==='string'&&/^(?:automation|binary_sensor|sensor|input_number|light|timer)\.[a-z0-9_]{1,192}$/.test(id))
      link(box,'Label in HA prüfen · '+id,'/config/entities?more-info-entity-id='+encodeURIComponent(id)+'&more-info-view=settings');
  }
  const hintTargets=new Map();
  function tagSuggestions(filter){
    const limits=zone.hintLimits;
    if(zone.hintsIncomplete||limits?.extended){
      const message=[limits?.extended?(zone.hintsIncomplete?'Vertiefte Labelprüfung unvollständig.':'Vertiefte Labelprüfung abgeschlossen.'):'Hausweite Labelprüfung unvollständig.'];
      if(limits){
        if(limits.count)message.push('Abrufgrenze erreicht.');
        if(limits.time)message.push('Zeitgrenze erreicht.');
        if(limits.read)message.push('Einige Daten waren nicht auswertbar.');
        message.push('Abrufe für Regelkonfigurationen ('+limits.config_reads+') und gespeicherte Definitionen ('+limits.source_reads+').');
      }
      if(openTags)message.push('Angezeigte Vorschläge bleiben gültig.');
      if(zone.hintsIncomplete)message.push('Weitere Zuordnungen sind möglich.');
      const note=append(panel,'p','ps-z-item',message.join(' '));
      note.dataset.labelReport='';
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
      if(limits?.time&&!limits.count&&!limits.extended&&limits.config_reads+limits.source_reads<256&&typeof reviewLabels==='function'){
        const bar=tools(panel);
        make(bar,'Labelprüfung vertiefen',b=>{
          if(b.disabled)return;
          b.disabled=true;
          reviewLabels();
        });
        append(bar,'small','ps-z-meta','Liest die Zonen neu ein und prüft Regeln bis zu 25 Sekunden. Ändert keine Labels.');
      }
    }
    const visible=new Set();
    for(const hint of zone.hints??[]){
      const refs=[...hint.motion,...hint.lights];
      if(filter&&!refs.some(ref=>ref.member_id===filter.member_id))continue;
      visible.add(hint.entity_id);
      const card=append(panel,'article','ps-z-item ps-tag-hint');
      if(!hintTargets.has('rule'))hintTargets.set('rule',card);
      append(card,'strong','','Bestehende Regel kennzeichnen?');
      append(card,'span','',hint.entity_id+' · '+(hint.state==='on'?'Aktiviert':'Deaktiviert'));
      labelLink(card,hint.entity_id);
      append(card,'p','','Die Regel nennt diese Zone, einen Melder und Licht. Prüfe in Home Assistant das fehlende Label „'+zone.title+'“ ('+zone.scope.tag+').');
      append(card,'small','ps-z-meta',refs.map(r=>labels.get(r.member_id)??r.entity_id).join(' · '));
      append(card,'small','ps-z-meta','Nur Vorschlag. Es wurde keine Regel angelegt und kein Label geändert.');
    }
    const roles={nachlauf:'Nachlauftimer',lux_grenze_entitaet:'Luxgrenze',lux:'Helligkeitssensor'};
    const byRule=new Map();
    for(const hint of zone.helperHints??[]){
      if(filter&&!visible.has(hint.automation)&&!view.rules.some(r=>r.id===hint.automation&&r.refs.includes(filter)))continue;
      if(!byRule.has(hint.automation))byRule.set(hint.automation,[]);
      byRule.get(hint.automation).push(hint);
    }
    for(const [id,hints] of byRule){
      const card=append(panel,'article','ps-z-item ps-helper-hint');
      append(card,'strong','','Vorhandene Quellen kennzeichnen?');
      append(card,'p','','Die Automation '+id+' nennt diese noch nicht zugeordneten Entitäten.');
      const list=append(card,'ul');
      for(const h of hints){
        const li=append(list,'li','',roles[h.role]+' · '+h.entity_id);
        if(!hintTargets.has(h.role))hintTargets.set(h.role,li);
        labelLink(li,h.entity_id);
      }
      append(card,'small','ps-z-meta','Prüfe in HA bei der jeweiligen Entität das Label „'+zone.title+'“. Anschließend Zonen aktualisieren. Die genannten Quellen bestehen bereits.');
    }
  }
  // The existing snapshot already qualifies these label suggestions. A
  // referenced timer can occur in two rules but needs only one zone label.
  const hintCount=role=>new Set((zone.helperHints??[]).filter(h=>h.role===role).map(h=>h.entity_id)).size;
  const hintedRules=zone.hints?.length??0;
  const suggestedLux=hintCount('lux');
  const ruleHint=['rule','Präsenz und Licht',hintedRules];
  const moduleHints={
    light:[ruleHint],
    presence:[ruleHint,['nachlauf','Nachlauftimer',hintCount('nachlauf')]],
    lux:[['lux','Helligkeitssensor',suggestedLux],['lux_grenze_entitaet','Luxgrenze',hintCount('lux_grenze_entitaet')]]
  };
  const hintOrigins=new Map();
  function showModuleHints(id){
    const candidates=moduleHints[id]?.filter(([,,n])=>n);
    if(!candidates?.length)return;
    const notice=append(panel,'div','ps-module-hints');
    append(notice,'strong','','Zonenlabel prüfen');
    for(const [role,title,count] of candidates){
      const caption=title+' · '+count+(role==='rule'?(count===1?' Regel':' Regeln'):'');
      const origin=make(notice,caption,()=>{
        draw('rules',true);
        const target=hintTargets.get(role);
        if(!target?.isConnected)return;
        make(target,'Zurück zu '+names[id],()=>{
          draw(id,true);
          const button=hintOrigins.get(role);
          if(button?.isConnected)visit(button);
        },'ps-hint-back');
        visit(target);
      });
      origin.setAttribute('aria-label','Zonenlabel prüfen · '+caption);
      hintOrigins.set(role,origin);
    }
  }
  function moduleLinks(){
    const box=append(panel,'details','ps-z-item ps-module-plan');
    append(box,'summary','','Module verbinden · '+plan.lightRules.length+(plan.lightRules.length===1?' Regel':' Regeln')+' mit Lichtbezug');
    append(box,'small','ps-z-meta',zone.title+' · Bezüge je Automation. Bedingungen und Ziele können zu verschiedenen Zweigen gehören.');
    const paths=append(box,'div');
    append(box,'strong','','Planung für die Zone');
    const steps=append(box,'ol');
    const groups=[...(zone.aggregates?.values()??[])].filter(x=>x.kind==='presence');
    append(steps,'li','','Anwesenheit · '+zone.scope.anchor+(groups.length?' · '+groups.length+' Sammelsensor(en)':''));
    const lightSource=view.groups.lux.length?'Helligkeit · '+view.groups.lux.length+' Messstellen · Luxgrenze optional':
      suggestedLux?'Helligkeitssensor noch nicht zugeordnet · Label prüfen':'Kein Helligkeitssensor zugeordnet.';
    append(steps,'li','',lightSource);
    append(steps,'li','','Tageszeit · optionales Zeitfenster nach der Wartezeit');
    append(steps,'li','','Licht · '+plan.lights.length+' Ziele · '+plan.scenes.length+' Szenen · '+plan.moodRules.length+' Regeln mit Medien-, Skript- oder Szenenbezug');
    const bar=tools(box);
    if(plan.timeRules.length)make(bar,'Tageszeit · '+plan.timeRules.length,()=>draw('time',true));
    if(plan.musicRules.length)make(bar,'SoundCloud · '+plan.musicRules.length,()=>draw('mood',true));
    if(openTags)append(box,'p','','Zuerst die vorgeschlagenen Zuordnungen prüfen. Vorhandene Quellen weiterverwenden.');
    else if(plan.gap&&edit){
      append(box,'p','','Keine direkt verknüpfte Regel. Prüfe vor dem Anlegen auch weitere HA-Regeln für das Ziel.');
      make(bar,'Lichtregel bei Präsenz vorbereiten',b=>edit.open(null,b,plan.lights.length===1?plan.lights[0].row.entity_id:null));
    }else if(view.rules.length)append(box,'p','','Prüfe zuerst die vorhandenen Regeln und ihre Helfer. Auch deaktivierte Regeln bleiben erhalten.');
    if(reloadZone&&ref){
      make(bar,'Quellen & Helfer verwalten',()=>draw('manage',true));
      if(plan.lights.length)make(bar,'Lichtszene vorbereiten',()=>helpersOpen('scene'));
    }
    return paths;
  }
  // One local rule can cover several modules. Link the mounted path directly:
  // opening a managed rule through goRule would open its editor instead.
  function moduleRow(paths,r,path,summary,roles,state){
    const {graph,parameters,startRevision}=r.program;
    if(!paths||!roles||startRevision!==r.revision||r.row.snapshot_id!==zone.scope.snapshot_id||
       !['zone_id','revision','snapshot_id'].every(k=>graph.scope?.[k]===zone.scope[k]))return;
    const entry=append(paths,'details','ps-helper-set');
    entry.dataset.moduleRule=r.id;entry.dataset.moduleRevision=r.revision;
    append(entry,'summary','',name(r.row)+' · '+roles);
    append(entry,'small','ps-z-meta',r.id+' · '+state+(r.partial?' · Ausschnitt':''));
    // Reuse the qualified captions, including explicit helper bindings and
    // missing reports. A role or a matching unit alone supplies no parameter.
    const fields=new Set(parameters.map(p=>p.node));
    const steps=graph.nodes.filter(n=>n.kind==='condition'||fields.has(n.node_id));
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
    let wasOpen;
    const jump=make(tools(entry),'Zum Regelpfad',()=>{
      if(!path.isConnected)return;
      if(back.hidden)wasOpen=!!path.open;
      path.open=true;back.hidden=false;visit(summary);
    });
    const back=make(path,'Zurück zu „Module verbinden“',()=>{
      if(visit(jump)){back.hidden=true;path.open=wasOpen;}
    });
    back.hidden=true;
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
      helpersOpen(kind,null,{
        proposal,rule:rule?{id:rule.id,value:fixed.length===1?fixed[0].value:null}:null,
        backLabel:rule?'Zurück zum Regelpfad':'Zurück zu '+names[from],
        back:()=>{
          draw(from,true,filter);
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
    append(details,'small','ps-z-meta',roles.length?'Konfiguriert · '+roles.join(', ')+' über '+row.entity_id:row.entity_id);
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
    const minutes=zone.idleMinutes?.get(row);
    const scope=rule.program.graph?.scope;
    if(row.domain==='timer'&&value?.state==='idle'&&Number.isSafeInteger(minutes)&&minutes>0&&
       row.snapshot_id===zone.scope.snapshot_id&&rule.refs.includes(row)&&rule.program.references.includes(row)&&
       ['zone_id','revision','snapshot_id'].every(k=>scope?.[k]===zone.scope[k])){
      append(details,'strong','','Gemeldete Timer-Dauer im Ruhezustand · '+minutes+' min');
      const variants=[-2,-1,1,2].filter(d=>minutes+d>0).map(d=>
        (d<0?'−':'+')+Math.abs(d)+' min → '+(minutes+d)+' min');
      append(details,'p','ps-z-meta','Entwurfsvergleich · '+variants.join(' · '));
      append(details,'small','ps-z-meta','Nur zum Vergleich. Start und tatsächliche Laufdauer bleiben offen. Es wird nichts geändert.');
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
      function simulate(example){
        simulation.replaceChildren();
        if(!example?.bindings.some(binding=>binding.rule===rule))return;
        append(simulation,'strong','','Vorabsimulation · Ist '+example.minutes+' min · Schrittweite '+limit.step+' min');
        const affected=append(simulation,'ul','ps-z-meta');
        for(const {rule,when,entity} of example.bindings){
          const role=when==='left'?'Nachlauf ab Freimeldung':when==='entered'?'Dauer ab Belegtmeldung':'Auslöserdauer · Richtung offen';
          const status=rule.state==='on'?'aktiviert':rule.state==='off'?'deaktiviert':'Status offen';
          append(affected,'li','',name(rule.row)+' · '+rule.id+' · '+role+' · '+entity+' · '+status);
        }
        append(simulation,'p','ps-z-meta','Nur Entwurf. Die Meldung müsste beim nächsten passenden Wechsel entsprechend kürzer oder länger anhalten. Lauf und Gerätewirkung bleiben offen.');
        const bar=tools(simulation);
        for(const v of example.variants){
          const sign=v.delta<0?'−':'+';
          const caption=sign+Math.abs(v.delta)+' min → '+(v.valid?v.minutes+' min':v.inRange?'Schrittweite passt nicht':'außerhalb des Bereichs');
          const adjust=make(bar,caption,()=>{
            if(!v.valid||example.minutes!==actual)return;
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
        simulate(actual===null||unit!=='min'?null:helperScenario(zone,view,row,
          choices.duration.get(row.entity_id)?.value===actual?choices:undefined));
      };
      update(value);
    }
    make(details,'Zur Helferkarte',b=>show(row,b));
    if(openOriginal)make(details,'Original in HA',()=>openOriginal(row.member_id));
    return details;
  }
  function rulePath(line,r,paths,roles,state){
    const {graph,parameters}=r.program;
    const helperRows=r.refs.filter(row=>view.helpers.has(row));
    if(!graph){
      if(r.program.hasGraph===false&&r.program.startRevision&&helperRows.length){
        const box=append(line,'details','ps-path');
        append(box,'summary','',helperRows.length+' Helfer · Regelpfad nicht verfügbar');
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
    append(box,'small','ps-z-meta','Konfigurierter Regelpfad · '+r.id+(r.partial?' · Ausschnitt':''));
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
        const target=connectionOrigins.get(filter);
        if(target?.isConnected)visit(target);
      });
      make(bar,'Alle Regeln',()=>draw('rules',true));
    }
    const list=filter?view.rules.filter(r=>r.refs.includes(filter)):view.rules;
    if(!list.length&&!zone.hintsIncomplete)append(panel,'p','',filter?'Kein eindeutig verknüpfter Regelpfad für diese Entität.':
      openTags?'Die vorgeschlagenen Zuordnungen sind noch offen.':zone.incomplete?'Regelbestand unvollständig.':'Keine Automation in dieser Zone zugeordnet.');
    renderRules(list,paths,origin?.entry.scenes);
  }
  function renderRules(list,paths,viaScenes){
    for(const r of list){
      const line=append(panel,'article','ps-z-rule');line.dataset.rule=r.id;line.dataset.state=r.state??'unknown';
      const text=r.state==='on'?'Aktiviert':r.state==='off'?'Deaktiviert':'Status offen';
      append(line,'small','ps-z-kind',(r.managed?'PilotSuite':'Home Assistant')+' · '+text);
      make(line,name(r.row),b=>goRule(r.id,b),'ps-z-name');
      const facets={presence:'Präsenz',timer:'Timer',time:'Tageszeit',lux:'Helligkeit',light:'Licht',scene:'Szene',script:'Skript',media_player:'Medien',soundcloud:'SoundCloud'};
      const roles=(r.program.moduleRoles??[]).map(k=>facets[k]).filter(Boolean).join(' · ');
      if(roles)append(line,'small','ps-z-meta','Regelbezüge · '+roles);
      for(const scene of viaScenes??[])if(scene.rules.includes(r.row))
        append(line,'small','ps-z-meta','Direkt und über Szene · '+captionFor(scene.row));
      const stamp=append(line,'strong','ps-z-live');badges.set(r,{line,stamp});
      rulePath(line,r,paths,roles,text);
      const links=append(line,'div','ps-z-wires');
      if(r.anchor)append(links,'span','','Zonenpräsenz');
      for(const row of r.refs){
        const sensor=view.groups.lux.find(entry=>entry.row===row)?.value;
        const caption=helperCaption(view,row,format)||(sensor?.unit==='lx'&&
          Number.isFinite(sensor.numeric)&&sensor.numeric>=0?'Gemeldet · '+format(sensor):'');
        const wire=make(links,name(row)+(caption?' · '+caption:''),b=>show(row,b));
        if(row.domain==='input_number'&&view.helpers.has(row)){
          wire.dataset.liveCaption='';
          liveLabels.set(wire,()=>{wire.textContent=name(row)+' · '+helperCaption(view,row,format);});
        }
      }
      if(!r.refs.length&&!r.anchor)append(links,'span','','Keine eindeutigen lokalen Bezüge');
      if(r.partial)append(line,'small','','Bezüge unvollständig');
      const bar=tools(line);
      make(bar,r.managed&&edit?.canEdit(r.program)?'Anpassen und simulieren':r.program.hasGraph?'Regelpfad ansehen':r.refs.length?'Regelbezüge ansehen':'Eintrag ansehen',b=>goRule(r.id,b));
    }
  }
  function manage(initialKind,carry,entry){
    if(draft)edit?.offerDraft?.(panel,draft);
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
    for(const [id,title] of [['ps-profile','Anheftungen & Stimmung'],['ps-rules','Eigene Regeln'],['brain-options','Brain anordnen'],['ps-insights','Auswertung'],['ps-styx','Styx']]){
      const target=doc.getElementById(id);
      if(target&&!target.hidden)make(bar,title,()=>open(id));
    }
    return helper;
  }
  // These are current zone links, independent of GPU picks and the 3D intent channel.
  if(brain){
    const routes=append(brain,'div','ps-brain-fallback ps-z-actions');
    make(routes,'Zur Zonenübersicht',overview);
    if(firstMember)make(routes,'Zu den Geräten',b=>showMember(firstMember,b));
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
      enter.title='Zone öffnen · '+zone.title;
      enter.setAttribute('aria-label',enter.title);
    }
    jump('brain','Brain',b=>{
      if(!selected||!brain?.isConnected||brain.dataset.brainHeld!==undefined)return enterBrain(b);
      fullBrain();
      section('brain');
      visit(brain.querySelector('canvas')??brain);
    });
    links.get('brain').dataset.brainEntry='';
    const context=append(pages,'span','ps-nav-context',zone.title);
    context.id='ps-zone-context';context.title=zone.title;
    jump('rules','Automationen',()=>draw('rules',true));
    jump('mood','Szenen',()=>draw('mood',true));
    jump('learn','Lernen & Styx',()=>draw('learn',true));
    if(ref){
      jump('communication','Nachrichten & Sprache',()=>draw('communication',true));
      append(pages,'span','ps-nav-caption','Home Assistant');
      jump('dashboards','Weitere HA-Ansichten',()=>draw('dashboards',true));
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
  function draw(id,move=false,connection=null,initialKind=null,carry=null,entry=null){
    helperOrigins.clear();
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
    let editor;
    if(['homekit','communication','dashboards'].includes(id))servicePanel(id,panel,move);
    else if(id==='manage')editor=manage(initialKind,carry,entry);
    else if(id==='rules')rulesView(connection);
    else if(id==='time'){
      append(panel,'p','ps-z-meta','Zeitfenster verwenden die Ortszeit von Home Assistant. Sie gelten im jeweiligen Regelzweig.');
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
      if(id==='presence')append(panel,'p','',signalText(view.presence)+' · '+zone.scope.anchor);
      showModuleHints(id);
      if(ref&&reloadZone&&['presence','lux','light','climate','mood'].includes(id))
        moduleHelpers(id);
      if(id==='mood'&&plan.musicRules.length)
        append(panel,'p','ps-z-meta','SoundCloud · In '+plan.musicRules.length+(plan.musicRules.length===1?' Automation vorgesehen.':' Automationen vorgesehen.')+' Die aktuelle Wiedergabe steht beim Player.');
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
      const list=append(panel,'div','ps-z-list');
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
          }else for(const row of entries)control(list,row);
          continue;
        }
        const wrapper=append(list,'details','ps-zone-device');
        wrapper.dataset.zoneDevice=device.device_id;
        wrapper.open=id!=='more';
        const header=append(wrapper,'summary');
        append(header,'strong','',device.label).title=device.device_id;
        append(header,'small','ps-z-meta',entries.length===1?'1 Entität':entries.length+' Entitäten');
        if(selected&&brain&&!brain.hasAttribute('data-brain-held'))
          make(wrapper,'Gerät im Brain',origin=>goBrain(origin,device.device_id));
        for(const row of entries)control(wrapper,row);
      }
      if(id!=='more'){
        const members=new Set(group.map(x=>x.row));
        const affected=view.rules.filter(r=>id==='presence'&&(r.anchor||r.program.moduleRoles?.includes('presence'))||
          id==='mood'&&(plan.moodRules.includes(r)||plan.musicRules.includes(r))||r.refs.some(row=>members.has(row)));
        if(affected.length){
          append(panel,'h4','','Zugehörige Automationen · '+affected.length);
          renderRules(affected);
        }
      }
    }
    paint();if(move)visit(h);
    if(move&&(initialKind||entry))editor?.focus();
  }
  section(preferences.section??'house');
  draw(preferences.module);
  draft=null;
  if(quick&&preferences.quickZone===key&&preferences.section!=='house')quick(true);
  else preferences.quickZone=null;
  const refresh=(starts,currentRuns=new Map())=>{runs=currentRuns;recent.clear();for(const [id,v] of starts)recent.set(id,v);paint();};
  refresh.readings=changes=>{
    if(!current()||!changes.size)return;
    let lamps=false;
    for(const [z,{lampCount}] of allCards){
      const item=facts.get(z),counts={on:0,off:0,unknown:0};
      if(!item.groups.light.some(({row})=>row.domain==='light'&&changes.has(row.member_id)))continue;
      for(const {row,value} of item.groups.light)if(row.domain==='light')counts[binary(value.state)??'unknown']++;
      Object.assign(item.lights,counts);
      lampCount.textContent='Licht · '+lightsText(counts);
      lamps=true;
      if(z===zone&&lightField){
        lightField.textContent=lightsText(counts);
        deviceSymbol?.(lightField,icon.light);
      }
    }
    if(lamps)showTotals(houseSummary(zones,facts));
    if([...changes.keys()].some(id=>zone.liveReports?.get(id)?.row.domain==='input_number'))
      for(const el of panel.querySelectorAll('[data-live-caption]'))liveLabels.get(el)?.();
    for(const id of changes.keys())quickLive.get(id)?.();
    for(const card of host.querySelectorAll('[data-direct-member]'))
      if(changes.has(card.dataset.directMember))cardsLive.get(card)?.();
  };
  refresh.dock=dock;
  refresh.classic=openDetail;
  refresh.openRegion=id=>{
    if(!current()||map.hidden||preferences.section!=='house')return false;
    const match=zones.find(z=>z.scope.zone_id===id);
    if(!match)return false;
    allCards.get(match).tile.click();
    return true;
  };
  return refresh;
}
