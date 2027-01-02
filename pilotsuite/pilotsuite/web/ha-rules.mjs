// The only saved schedule lives in Home Assistant. Input changes discard the preview.
import {exchange} from './ha-actions.mjs';
import {helperRoles,validKelvinRecipe,kelvinAtClock,selectedLightRefs} from './ha-zone-data.mjs';

export function ruleChoices(zone){
  const targets=[],sensors=[];
  const members=zone.input.scopeAliasInput.preparation.registry_member_links;
  for(const row of zone.input.deviceContent.entity_metadata){
    const {entity_id:eid,label,domain}=row;
    const name=label===eid?eid:label+' · '+eid;
    if(domain==='scene')targets.push({name:'Szene prüfen · '+name,target:eid,action:'scene.turn_on'});
    if(domain==='script'){
      const role=row===zone.endScript?'Zonenabschluss':'Skript starten';
      targets.push({name:role+' · '+name,target:eid,action:'script.turn_on'});
    }
    if(domain==='light')for(const [verb,id] of [['Licht an','turn_on'],['Licht aus','turn_off']])
      targets.push({name:verb+' · '+name,target:eid,action:'light.'+id});
    if(domain==='sensor'&&row.device_class==='illuminance'){
      const source=members.find(m=>m.entity_id===eid)?.stock_member;
      if(source?.unit==='lx')sensors.push({name,eid});
      else if(['unknown','unavailable'].includes(source?.state)&&zone.unreportedLux?.has(eid))
        sensors.push({name:name+' · Messwert fehlt',eid});
    }
  }
  return {targets,sensors};
}

// A matching unit offers a choice, never a binding. Unknown reports do not prove absence.
export function helperAvailability(zone,role,rule=null,choices=ruleHelperChoices(zone)){
  if(!Object.hasOwn(helperRoles,role))return 'uncertain';
  const scope=zone.scope;
  if(rule){
    const p=rule.program;
    if(!zone.programs.includes(p)||p.row!==rule.row||rule.row.snapshot_id!==scope.snapshot_id||
       !p.graph||p.graph.rule_revision!==rule.revision||p.graph.rule_id!==rule.id)return 'uncertain';
    if(p.parameters.some(field=>field.role===role&&field.helper))return 'bound';
    if(rule.partial||!p.parameters.some(field=>field.role===role))return 'uncertain';
  }
  if(choices[role].size)return 'present';
  const unresolved={duration:['nachlauf','maximalnachlauf'],threshold:['lux_grenze_entitaet']};
  if(zone.incomplete||zone.hintsIncomplete||
     zone.helperHints?.some(h=>unresolved[role]?.includes(h.role)))return 'uncertain';
  const rows=zone.input.deviceContent.entity_metadata;
  const links=zone.input.scopeAliasInput.preparation.registry_member_links;
  for(const row of rows){
    if(row.domain!=='input_number')continue;
    const link=links.find(r=>r.member_id===row.member_id&&r.entity_id===row.entity_id);
    const v=link?.stock_member;
    if(!v?.unit||v.unit===helperRoles[role][0])return 'uncertain';
  }
  return 'offer';
}


export function ruleHelperChoices(zone){
  const options={duration:new Map(),threshold:new Map(),brightness:new Map()};
  const links=zone.input.scopeAliasInput.preparation.registry_member_links;
  const rows=zone.input.deviceContent.entity_metadata;
  for(const row of rows){
    if(row.domain!=='input_number'||row.snapshot_id!==zone.scope.snapshot_id||
       !/^input_number\.[a-z0-9_]+$/.test(row.entity_id)||!row.member_id)continue;
    const matches=links.filter(link=>link.entity_id===row.entity_id&&link.member_id===row.member_id);
    const v=matches.length===1?matches[0].stock_member:null;
    if(!Number.isSafeInteger(v?.numeric)||typeof v.state!=='string'||!v.state.trim()||
       Number(v.state)!==v.numeric)continue;
    for(const [role,[unit,min,max]] of Object.entries(helperRoles)){
      if(v.unit!==unit||v.numeric<min||v.numeric>max)continue;
      options[role].set(row.entity_id,{value:v.numeric,
        text:row.label+' · '+v.numeric+' '+unit+' · '+row.entity_id});
    }
  }
  return options;
}

function presenceGroups(zone){
  const links=zone.input.scopeAliasInput.preparation.registry_member_links;
  return [...(zone.aggregates??[])].filter(([r,a])=>r.domain==='binary_sensor'&&r.snapshot_id===zone.scope.snapshot_id&&
    a.kind==='presence'&&a.total>=2&&a.reported===a.total&&zone.input.deviceContent.entity_metadata.includes(r)&&
    links.some(l=>l.member_id===r.member_id&&l.entity_id===r.entity_id&&['on','off'].includes(l.stock_member?.state)))
    .map(([r])=>r);
}
// Exact current leaf capability and explicit, separately selectable native
// lock. Capability from a group or a missing current report grants nothing.
function colorCapability(zone,eid){
  const row=draftMember(zone,eid),c=zone.lightColors?.get(row);
  return row?.domain==='light'&&row.device_id&&c?.effect_active===false&&c.modes.includes('color_temp')&&
    Array.isArray(c.kelvin)&&c.kelvin.length===2&&c.kelvin.every(Number.isSafeInteger)&&
    1<=c.kelvin[0]&&c.kelvin[0]<=c.kelvin[1]&&c.kelvin[1]<=20000?c:null;
}
function guardCandidate(zone,eid){
  if(typeof eid!=='string'||!eid.startsWith('input_boolean.'))return false;
  const row=draftMember(zone,eid);
  if(!row||row.domain!=='input_boolean'||row.device_id!=null)return false;
  const links=zone.input.scopeAliasInput.preparation.registry_member_links.filter(l=>l.member_id===row.member_id&&l.entity_id===eid);
  return links.length===1&&links[0].stock_member?.state==='off';
}
function colorEligible(zone,target,c,version=null){
  if(!validKelvinRecipe(c,version))return false;
  const cap=colorCapability(zone,target);
  return !!cap&&cap.kelvin[0]===c.min_kelvin&&cap.kelvin[1]===c.max_kelvin&&guardCandidate(zone,c.manual_guard);
}
const clockValue=s=>typeof s==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);
const minuteOfClock=s=>clockValue(s)?Number(s.slice(0,2))*60+Number(s.slice(3)):NaN;
const clockOfMinute=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
function clockColorText(c){
  return c.night_kelvin+'–'+c.day_kelvin+' K · '+c.anchors.map(clockOfMinute).join(' / ')+' · HA-Ortszeit beim Einschalten';
}
// A V3 preview must carry the exact declared native action, not an
// arbitrary template string that happens to say "Tagesweiß". This is an
// exact comparison only, not a browser execution engine.
function clockTemplateForPreview(c){
  if(!validKelvinRecipe(c,3))return null;
  return '{% set anchors = ['+c.anchors.join(', ')+'] %}'+
    '{% set night = '+c.night_kelvin+' %}{% set day = '+c.day_kelvin+' %}'+
    '{% set lo = '+c.min_kelvin+' %}{% set hi = '+c.max_kelvin+' %}'+
    '{% set t = now() %}{% set m = t.hour * 60 + t.minute %}'+
    '{% if m < anchors[1] %}{% set span = anchors[1] - anchors[0] %}'+
    '{% set x = [0, [span, m - anchors[0]] | min] | max %}'+
    '{% elif m <= anchors[2] %}{% set span = 1 %}{% set x = 1 %}'+
    '{% else %}{% set span = anchors[3] - anchors[2] %}'+
    '{% set x = [0, [span, anchors[3] - m] | min] | max %}{% endif %}'+
    '{% set den = span * span * span %}{% set num = x * x * (3 * span - 2 * x) %}'+
    '{% set k = (2 * (night * den + (day - night) * num) + den) // (2 * den) %}'+
    '{{ [lo, [hi, k] | min] | max | int }}';
}
function clockValues(zone,pair){
  const sources=zone.timeDraft?.sources;
  if(!pair||Array.isArray(pair)||Object.keys(pair).length!==2||!sources)return null;
  const values={};
  for(const k of ['after','before']){
    const rows=[...sources.values()].filter(r=>r.entity_id===pair[k]&&r.kind==='clock');
    if(rows.length!==1||!/^input_datetime\.[a-z0-9_]{1,192}$/.test(pair[k])||
       !/^(?:[01]\d|2[0-3]):[0-5]\d:00$/.test(rows[0].value))return null;
    values[k]=rows[0].value.slice(0,5);
  }
  return values.after===values.before?null:values;
}
const validClockShift=n=>Number.isSafeInteger(n)&&Math.abs(n)<=720;
function effectiveClock(values,offset=0){
  if(!values||!validClockShift(offset))return null;
  return Object.fromEntries(Object.entries(values).map(([k,v])=>[k,clockOfMinute((minuteOfClock(v)+offset+1440)%1440)]));
}
function clockGuardKey(pair,step){
  if(step?.condition!=='template'||Object.keys(step).length!==2||!pair)return null;
  const key=/^\{# PilotSuite Uhrzeit ([a-f0-9]{64}) #\}/.exec(step.value_template??'')?.[1];
  if(!key)return null;
  const expected='{# PilotSuite Uhrzeit '+key+' #}'+
    "{% set a = '"+pair.after+"' %}{% set b = '"+pair.before+"' %}"+
    "{% set clock = '^(?:[01][0-9]|2[0-3]):[0-5][0-9]:00$' %}"+
    '{{ states(a) is match(clock) and states(b) is match(clock) and states(a) != states(b)'+
    " and state_attr(a, 'has_time') is true and state_attr(b, 'has_time') is true"+
    " and state_attr(a, 'has_date') is false and state_attr(b, 'has_date') is false"+
    " and not state_attr(a, 'restored') and not state_attr(b, 'restored')"+
    " and not state_attr(a, 'assumed_state') and not state_attr(b, 'assumed_state') }}";
  return step.value_template===expected?key:null;
}
function colorGuardForPreview(target,c){
  if(!/^light\.[a-z0-9_]{1,192}$/.test(target)||!validKelvinRecipe(c))return null;
  return "{% set lamp = '"+target+"' %}{% set lock = '"+c.manual_guard+
    "' %}{% set lo = "+c.min_kelvin+" %}{% set hi = "+c.max_kelvin+
    " %}{% set modes = state_attr(lamp, 'supported_color_modes') %}"+
    "{{ is_state(lamp, 'off') and is_state(lock, 'off') "+
    "and not state_attr(lamp, 'restored') and not state_attr(lamp, 'assumed_state') "+
    "and not state_attr(lock, 'restored') and not state_attr(lock, 'assumed_state') "+
    "and state_attr(lamp, 'entity_id') is none and state_attr(lamp, 'effect') in (none, 'off') "+
    "and modes is sequence and modes is not string and modes is not mapping and 'color_temp' in modes "+
    "and state_attr(lamp, 'min_color_temp_kelvin') == lo and state_attr(lamp, 'max_color_temp_kelvin') == hi }}";
}
function shiftTemplateForPreview(pair,offset,step,expectedKey=null){
  const key=/^\{# PilotSuite Modulzeit ([a-f0-9]{64}) /.exec(step?.value_template??'')?.[1];
  if(!key||expectedKey&&key!==expectedKey||!validClockShift(offset)||!offset||!pair)return null;
  const a=pair.after,b=pair.before;
  return '{# PilotSuite Modulzeit '+key+' '+offset+' '+a+' '+b+' #}'+
    "{% set a = '"+a+"' %}{% set b = '"+b+"' %}"+
    '{% set u = states(a) %}{% set v = states(b) %}'+
    "{% set clock = '^(?:[01][0-9]|2[0-3]):[0-5][0-9]:00$' %}"+
    '{% if u is match(clock) and v is match(clock) and u != v'+
    " and state_attr(a, 'has_time') is true and state_attr(b, 'has_time') is true"+
    " and state_attr(a, 'has_date') is false and state_attr(b, 'has_date') is false"+
    " and not state_attr(a, 'restored') and not state_attr(b, 'restored')"+
    " and not state_attr(a, 'assumed_state') and not state_attr(b, 'assumed_state') %}"+
    '{% set start = (u[:2] | int * 60 + u[3:5] | int + ('+offset+')) % 1440 %}'+
    '{% set end = (v[:2] | int * 60 + v[3:5] | int + ('+offset+')) % 1440 %}'+
    '{% set t = now() %}{% set m = t.hour * 60 + t.minute %}'+
    '{{ (m - start) % 1440 < (end - start) % 1440 }}{% else %}{{ false }}{% endif %}';
}
// Only these native, unrestricted house-pair drafts can become one own
// light-rule window. Never omit an absolute restriction, a proposed house
// bound, an already shifted zone layer or a future unknown filter.
export function clockRuleOffers(zone){
  const model=zone.timeDraft,offers=[];
  if(!model||!(model.zones instanceof Map)||!(model.house instanceof Map)||
     !(model.houseBounds instanceof Map)||!(model.sources instanceof Map))return offers;
  const local=model.zones.get(zone.scope.zone_id);
  if(Object.hasOwn(model,'exception')||local&&(Object.hasOwn(local,'exception')||!(local.modules instanceof Map)))return offers;
  const policy=local?.modules.get('light');
  const shift=policy?.mode==='shift'?policy.minutes:0;
  if(policy&&(!['inherit','shift'].includes(policy.mode)||(policy.base??'house')!=='house'||
      Object.keys(policy).some(k=>!['mode','base',...(policy.mode==='shift'?['minutes']:[])].includes(k)))||
     !validClockShift(shift))return offers;
  for(const [phase,spec] of model.house){
    const ref=r=>r&&Object.keys(r).length===2&&typeof r.member_id==='string'&&
      /^[a-f0-9]{64}$/.test(r.revision);
    if(!spec||spec.phase!==phase||!ref(spec.after)||!ref(spec.before)||model.houseBounds.has(phase)||
       Object.keys(spec).length!==3)continue;
    const a=model.sources.get(spec.after.member_id),b=model.sources.get(spec.before.member_id);
    if(!a||!b||a.kind!=='clock'||b.kind!=='clock'||a.member_id!==spec.after.member_id||
       b.member_id!==spec.before.member_id||a.revision!==spec.after.revision||b.revision!==spec.before.revision)continue;
    const pair={after:a.entity_id,before:b.entity_id};
    if(clockValues(zone,pair))offers.push([pair,phase,shift]);
  }
  return offers;
}
// Only an example from the two currently reported windows. HA still checks
// the two independent conditions; a future helper update can change this overlap.
export function clockIntersection(a,b){
  const pieces=w=>{
    if(!clockValue(w?.after)||!clockValue(w?.before)||w.after===w.before)return null;
    const start=minuteOfClock(w.after),end=minuteOfClock(w.before);
    return start<end?[[start,end]]:[[0,end],[start,1440]];
  };
  const x=pieces(a),y=pieces(b);
  if(!x||!y)return null;
  const overlaps=[];
  for(const [a0,a1] of x)for(const [b0,b1] of y){
    const from=Math.max(a0,b0),until=Math.min(a1,b1);
    if(from<until)overlaps.push([from,until]);
  }
  // Merge through midnight only if both pieces actually touch it.
  overlaps.sort((p,q)=>p[0]-q[0]);
  if(overlaps.length>1&&overlaps[0][0]===0&&overlaps.at(-1)[1]===1440){
    const first=overlaps.shift(),last=overlaps.pop();
    overlaps.push([last[0],first[1]]);
  }
  return overlaps.map(([start,end])=>({after:clockOfMinute(start%1440),before:clockOfMinute(end%1440)}));
}
const freezeClock='fixed_from_linked_pair';
const freezeNotice='Spätere Änderungen und Ausfälle der Zeithelfer wirken nicht mehr auf diese Regel. Die Helfer selbst bleiben unverändert.';
function clockText(zone,r){
  if(!r.time_helpers)return r.time_window?'HA-Ortszeit · ab '+r.time_window.after+' bis vor '+r.time_window.before+
    (r.freeze_time_helpers?' · Feste Zeiten ohne Vererbung. '+freezeNotice:''):'';
  const w=clockValues(zone,r.time_helpers);
  if(!w)return 'Zeithelfer nicht mehr eindeutig';
  const offset=r.time_offset_minutes??0,effective=effectiveClock(w,offset);
  if(!effective)return 'Zeitversatz ungültig';
  const joint=r.time_window?clockIntersection(effective,r.time_window):null;
  return 'HA-Zeithelfer · ab '+r.time_helpers.after+' ('+w.after+') bis vor '+r.time_helpers.before+' ('+w.before+
    ')'+(offset?' · '+(offset>0?'+':'')+offset+' Min. → ab '+effective.after+' bis vor '+effective.before+
      ' HA-Ortszeit. Bei Sommerzeit entfällt die übersprungene Stunde; bei Winterzeit gilt die lokale Stunde zweimal.':'')+
    ' · Werte beim Abruf. Spätere Änderungen dieser beiden Helfer gelten beim nächsten Prüfen der Bedingung.'+
    (r.time_window?' Zusätzlich fester Zeitrahmen: ab '+r.time_window.after+' bis vor '+r.time_window.before+' HA-Ortszeit, ohne Versatz. '+
      (joint?.length?'Gemeinsames Zeitfenster beim Abruf: '+joint.map(w=>w.after+' bis vor '+w.before).join(' / ')+'.':
        'Derzeit kein gemeinsames Zeitfenster.'):'');
}
const intendedDirection=when=>when==='entered'?'light.turn_on':when==='left'?'light.turn_off':null;
// Both native roots and all distinct leaves must remain the same admitted
// identities. Neither a changed group nor an equal/overlapping member set
// becomes a target-only revision.
function replacementRefs(zone,target,selection,old){
  if(!old||Object.keys(old).length!==3||!Array.isArray(old.light_targets)||
     typeof old.entity_id!=='string'||old.entity_id===target)return null;
  const root=draftMember(zone,old.entity_id),next=draftMember(zone,target);
  if(!root||root.domain!=='light'||root.member_id!==old.member_id||!next||next.domain!=='light'||root.member_id===next.member_id)return null;
  const before=selectedLightRefs(zone,old.entity_id,old.light_targets),after=selectedLightRefs(zone,target,selection);
  if(!before||!after||before.some(a=>after.some(b=>a.member_id===b.member_id||a.entity_id===b.entity_id))||
     [...before,...after].some(r=>draftMember(zone,r.entity_id)?.member_id!==r.member_id))return null;
  return {entity_id:root.entity_id,member_id:root.member_id,light_targets:before};
}
const retargetRecipe=r=>!!r&&r.action===intendedDirection(r.when)&&
  typeof r.target==='string'&&r.target.startsWith('light.')&&
  Object.keys(r).every(k=>['when','minutes','lux','below','target','action','helpers','time_window','time_helpers','time_offset_minutes','music_script'].includes(k));
export function ruleInput(zone,ref,selection){
  const {targets,sensors}=ruleChoices(zone);
  const target=targets.find(t=>t.target===selection.target&&t.action===selection.action);
  const {when,lux}=selection;
  let {minutes,below}=selection;
  const helpers={};
  if(Object.hasOwn(selection,'helpers')){
    const picked=selection.helpers,options=ruleHelperChoices(zone);
    if(!picked||Array.isArray(picked)||typeof picked!=='object'||!Object.keys(picked).length)throw Error('invalid');
    for(const [role,eid] of Object.entries(picked)){
      if(!Object.hasOwn(options,role)||!options[role].has(eid)||role==='threshold'&&!lux||
         role==='brightness'&&target?.action!=='light.turn_on')throw Error('invalid');
      if(role==='duration')minutes=options[role].get(eid).value;
      if(role==='threshold')below=options[role].get(eid).value;
      helpers[role]=eid;
    }
  }
  if(!target||!['entered','left'].includes(when)||!Number.isInteger(minutes)||minutes<0||minutes>1440||
    (lux!==null&&(!sensors.some(s=>s.eid===lux)||!Number.isInteger(below)||below<1||below>200000)))throw Error('invalid');
  const opts={};
  if(Object.hasOwn(selection,'light_targets')){
    if(intendedDirection(when)!==target.action)throw Error('invalid');
    const chosen=selectedLightRefs(zone,target.target,selection.light_targets);
    if(!chosen)throw Error('expired');
    opts.light_targets=chosen;
  }
  if(Object.hasOwn(selection,'replace_light_target')){
    const prior=selection.edit;
    if(!opts.light_targets||!prior||Object.keys(prior).length!==2||
       !/^automation\.[a-z0-9_]+$/.test(prior.entity_id??'')||!/^([a-f0-9]{64})$/.test(prior.revision??'')||
       ['presence_source','freeze_time_helpers','recipe_version','color_temperature','color_temp_kelvin'].some(k=>Object.hasOwn(selection,k)))throw Error('expired');
    const old=replacementRefs(zone,target.target,opts.light_targets,selection.replace_light_target);
    if(!old)throw Error('expired');
    opts.replace_light_target=old;
  }
  if(Object.hasOwn(selection,'time_helpers')){
    // Reject rather than discard another (especially absolute) condition
    // that a future module draft or an older resumed edit offers alongside the pair.
    const supported=['name','target','action','when','minutes','lux','below','helpers','presence_source',
      'time_helpers','time_offset_minutes','time_window','recipe_version','color_temperature','ref','zone_id','label_id','edit','light_targets','replace_light_target'];
    if(when!=='entered'||target.action!=='light.turn_on'||!clockValues(zone,selection.time_helpers)||
       Object.keys(selection).some(k=>!supported.includes(k)))throw Error('invalid_clock');
    opts.time_helpers={...selection.time_helpers};
  }
  if(Object.hasOwn(selection,'time_offset_minutes')){
    if(!opts.time_helpers||!validClockShift(selection.time_offset_minutes))throw Error('invalid_clock');
    opts.time_offset_minutes=selection.time_offset_minutes;
  }
  if(Object.hasOwn(selection,'time_window')){
    const w=selection.time_window;
    if(!w||Object.keys(w).length!==2||!clockValue(w.after)||!clockValue(w.before)||w.after===w.before)throw Error('invalid');
    opts.time_window={after:w.after,before:w.before};
  }
  if(opts.time_helpers&&opts.time_window&&!Object.hasOwn(selection,'color_temperature'))throw Error('invalid_clock');
  if(Object.hasOwn(selection,'freeze_time_helpers')){
    const prior=clockValues(zone,selection.freeze_time_helpers);
    if(!prior||when!=='entered'||target.action!=='light.turn_on'||
       ['after','before'].some(k=>opts.time_window?.[k]!==prior[k])||
       ['time_helpers','recipe_version','color_temperature','music_script'].some(k=>Object.hasOwn(selection,k)))throw Error('invalid_clock');
    opts.freeze_time_helpers={...selection.freeze_time_helpers};
  }
  if(Object.hasOwn(selection,'music_script')){
    const s=selection.music_script;
    if(when!=='entered'||target.action!=='light.turn_on'||!targets.some(t=>t.target===s&&t.action==='script.turn_on'))throw Error('invalid');
    opts.music_script=s;
  }
  if(Object.hasOwn(selection,'presence_source')){
    if(!presenceGroups(zone).some(row=>row.entity_id===selection.presence_source))throw Error('invalid');
    opts.presence_source=selection.presence_source;
  }
  if(Object.hasOwn(selection,'color_temp_kelvin'))throw Error('invalid_color');
  if(Object.hasOwn(selection,'recipe_version')||Object.hasOwn(selection,'color_temperature')){
    const c=selection.color_temperature;
    const version=selection.recipe_version;
    if(![2,3].includes(version)||when!=='entered'||target.action!=='light.turn_on'||opts.music_script||
       (opts.time_helpers&&opts.light_targets&&(opts.light_targets.length!==1||opts.light_targets[0].entity_id!==target.target))||
       !colorEligible(zone,target.target,c,version))throw Error('invalid_color');
    opts.recipe_version=version;opts.color_temperature=version===3?{...c,anchors:c.anchors.slice()}:{...c};
  }
  return {...opts,zone_id:zone.scope.zone_id,label_id:zone.scope.tag,ref,when,minutes,
    target:target.target,action:target.action,lux,below:lux===null?null:below,
    ...(Object.keys(helpers).length?{helpers}:{})};
}

function ruleHint(zone,{when,action,minutes,presence_source,target,music_script}){
  const end=zone.endScript;
  if(end&&zone.input.deviceContent.entity_metadata.includes(end)){
    if(music_script===end.entity_id)
      return ' Achtung, der Zonenabschluss läuft laut Entwurf parallel zum Licht. Er kann das Licht wieder ausschalten. Skript in HA prüfen.';
    if(action==='script.turn_on'&&target===end.entity_id)
      return ' Ziel ist der Zonenabschluss. Prüfe vor der Übernahme, welche Geräte das Skript betrifft.';
  }
  if(action==='script.turn_on'||music_script)
    return ' Das Skript kann auch andere Zonen steuern. Prüfe seine Ziele und Folgeaktionen vor der Übernahme in Home Assistant.';
  if(when!=='left'||action!=='light.turn_off'||minutes<=0)return '';
  const source=presence_source?'die Sammelpräsenz '+presence_source:'der Zonenanker '+zone.scope.anchor;
  return ' Erneutes Einschalten des Lichts unterbricht den Nachlauf nicht. Meldet '+source+
    ' weiter keine Präsenz und sind alle Bedingungen erfüllt, kann die Regel das Licht trotzdem ausschalten.';
}

// Use the sample's local clock at condition evaluation, after the trigger delay.
export function ruleWalk(zone,fields,sample){
  const stages=['pending','pending','pending','pending'];
  const stop=(index,status,mode='unknown')=>{stages[index]=mode;return {status,stages};};
  try{fields=ruleInput(zone,null,fields);}catch{return stop(0,'unknown');}
  const windows=[effectiveClock(clockValues(zone,fields.time_helpers),fields.time_offset_minutes??0),fields.time_window].filter(Boolean);
  if(windows.length)stages.push('pending');
  if(!['entered','left','unchanged'].includes(sample?.transition))return stop(0,'unknown');
  if(sample.transition!==fields.when)return stop(0,'different','stop');
  stages[0]='ok';
  if(!Number.isFinite(sample.elapsed)||sample.elapsed<0)return stop(1,'unknown');
  if(sample.elapsed<fields.minutes)return stop(1,'waiting','wait');
  stages[1]='ok';
  if(fields.lux!==null){
    if(!Number.isFinite(sample.light)||sample.light<0)return stop(2,'unknown');
    if(sample.light>=fields.below)return stop(2,'blocked','stop');
  }
  stages[2]=fields.lux===null?'skipped':'ok';
  if(windows.length){
    const t=sample.time;
    if(!clockValue(t))return stop(3,'unknown');
    if(!windows.every(({after,before})=>after<before?t>=after&&t<before:t>=after||t<before))return stop(3,'outside','stop');
    stages[3]='ok';
  }
  if([2,3].includes(fields.recipe_version))return stop(stages.length-1,'color_guarded','unknown');
  return stop(stages.length-1,'would_run','example');
}

export function simulateRule(zone,fields,sample){
  return ruleWalk(zone,fields,sample).status;
}

// Current HA runs are separate from start events, enabled state and outcomes.
export function windowRuns(programs,rows,elapsed){
  const runs=new Map(),seen=new Set();
  if(!Array.isArray(rows)||!Number.isFinite(elapsed)||elapsed<0||elapsed>=35000)return runs;
  const local=new Map(programs.filter(p=>p.row.domain==='automation'&&(p.hasGraph||p.startRevision))
    .map(p=>[p.row.entity_id,p.revision??p.startRevision]));
  for(const item of rows){
    const id=item?.entity_id;
    if(seen.has(id)){runs.delete(id);continue;}
    seen.add(id);
    if(!local.has(id)||typeof item?.revision!=='string'||!/^[a-f0-9]{64}$/.test(item.revision)||
       local.get(id)!==item.revision||!Number.isSafeInteger(item.current)||item.current<=0)continue;
    runs.set(id,{revision:item.revision,current:item.current,remaining:35000-elapsed,
      text:'Laufend laut HA · '+item.current+(item.current===1?' Lauf':' Läufe · ggf. inklusive Warteschlange')});
  }
  return runs;
}

export function windowStarts(programs,rows,elapsed){
  const starts=new Map(),seen=new Set();
  if(!Array.isArray(rows)||!Number.isFinite(elapsed)||elapsed<0)return starts;
  const local=new Map(programs.filter(p=>p.row.domain==='automation'&&(p.hasGraph||p.startRevision))
    .map(p=>[p.row.entity_id,p.revision??p.startRevision]));
  for(const item of rows){
    const id=item?.entity_id;
    if(seen.has(id)){starts.delete(id);continue;}
    seen.add(id);
    if(!local.has(id)||!/^([a-f0-9]{64})$/.test(item.revision)||local.get(id)!==item.revision||
       !Number.isSafeInteger(item.started_ms)||item.started_ms<=0||!Number.isFinite(new Date(item.started_ms).getTime())||
       !Number.isSafeInteger(item.age_ms)||item.age_ms<0||item.age_ms+elapsed>=20000)continue;
    starts.set(id,{remaining:20000-item.age_ms-elapsed,started:item.started_ms,revision:item.revision});
  }
  return starts;
}
// A single in-document return from the helper editor. Labels and option
// indexes cannot identify a device or a rule across the snapshot refresh.
function draftMember(zone,id){
  const rows=zone.input.deviceContent.entity_metadata.filter(row=>row.entity_id===id);
  const links=zone.input.scopeAliasInput.preparation.registry_member_links.filter(link=>link.entity_id===id);
  const row=rows[0],link=links[0];
  if(rows.length!==1||links.length!==1||row.snapshot_id!==zone.scope.snapshot_id||
     !/^registry:[a-f0-9]{32}$/.test(row.member_id)||row.member_id!==link.member_id||
     row.member_id!=='registry:'+link.registry_row?.id||link.registry_row.entity_id!==id||
     !link.registry_row.labels?.includes(zone.scope.tag))return null;
  return row;
}
function draftKey(zone,view,data){
  if(Object.hasOwn(data,'replace_light_target'))return null; // No helper handoff/resume may downgrade a locked replacement.
  const {zone_id,tag,anchor}=zone.scope;
  const root=zone.input.scopeAliasInput.preparation.anchor_registry_row;
  if(!/^[a-f0-9]{64}$/.test(view.draft_scope)||!root||root.entity_id!==anchor||
     zone_id!=='ha-zone-'+root.id||!root.labels?.includes(tag))return null;
  const members=[data.target,data.lux,data.presence_source,data.music_script,data.edit?.entity_id,data.color_temperature?.manual_guard,
    ...Object.values(data.helpers??{}),...(Array.isArray(data.light_targets)?data.light_targets.map(r=>r.entity_id):[])].filter(Boolean).map(id=>draftMember(zone,id));
  if(!members.every(Boolean))return null;
  if(data.light_targets&&!selectedLightRefs(zone,data.target,data.light_targets))return null;
  const pair=data.time_helpers??data.freeze_time_helpers;
  const clocks=pair?Object.values(pair).map(id=>
    [...(zone.timeDraft?.sources.values()??[])].find(s=>s.entity_id===id)?.revision):[];
  if(!clocks.every(Boolean))return null;
  return JSON.stringify([view.draft_scope,zone_id,tag,anchor,members.map(r=>[r.member_id,r.device_id]),clocks]);
}

export function bindRules(doc,zone,view,current,actions,visit,refresh,ask=exchange,labels){
  const panel=doc.getElementById?.('ps-rules');
  if(!panel)return;
  panel.open=false;panel.hidden=false;panel.textContent='';
  const el=(parent,tag,text='')=>{
    const n=doc.createElement(tag);n.textContent=text;parent.append(n);return n;
  };
  const button=(parent,text,fn)=>{
    const b=el(parent,'button',text);b.type='button';b.onclick=fn;return b;
  };
  const rules=zone.programs.filter(p=>p.row.domain==='automation');
  const owned=rules.filter(p=>p.managed),prior=rules.filter(p=>!p.managed);
  const ruleName=row=>labels?.get(row.member_id)??row.label;
  el(panel,'summary','Eigene Regeln · '+zone.title+' · '+owned.length);
  const list=el(panel,'div');list.className='ps-tools';
  for(const item of owned){
    const {row}=item;
    button(list,ruleName(row),()=>{if(current())visit(row);});
    const live=zone.input.scopeAliasInput.preparation.registry_member_links.find(r=>r.member_id===row.member_id)?.stock_member;
    if(actions&&['on','off'].includes(live?.state)){
      const on=live.state==='on';
      button(list,(on?'Deaktivieren':'Aktivieren')+' prüfen · '+ruleName(row),
        e=>{if(current())actions.openEntity(row,current,e.currentTarget,on?'automation.turn_off':'automation.turn_on');});
    }
  }
  if(prior.length){
    const old=el(panel,'details');
    el(old,'summary','Altbestand und extern geänderte Regeln · '+prior.length);
    const links=el(old,'div');links.className='ps-tools';
    for(const {row} of prior)button(links,row.label+' · '+row.entity_id,()=>{if(current())visit(row);});
  }
  const title=el(panel,'h2','Neue HA-Automation');title.tabIndex=-1;
  const {targets,sensors}=ruleChoices(zone);
  if(!targets.length){el(panel,'p','Diese Zone hat kein direkt zugeordnetes Licht, Skript oder Szenenziel.');return;}
  const fields=el(panel,'fieldset');
  const group=text=>{
    const box=el(fields,'fieldset');el(box,'legend',text);return box;
  };
  const presence=group('Präsenz & Dauer'),conditions=group('Helligkeit & Zeit'),effect=group('Aktion & Medien');
  const select=(parent,name,rows)=>{
    const c=el(el(parent,'label',name),'select');
    for(const [key,title] of rows)el(c,'option',title).value=key;
    return c;
  };
  const number=(parent,name,min,max,value)=>{
    const c=el(el(parent,'label',name),'input');c.type='number';c.min=min;c.max=max;c.value=value;return c;
  };
  const when=select(presence,'Auslöser',[['entered','Präsenz beginnt · Aus → Ein'],['left','Präsenz endet · Ein → Aus']]);
  const groups=presenceGroups(zone);
  const trigger=groups.length?select(presence,'Präsenzquelle',[
    ['','Zonenanker · '+zone.scope.anchor],...groups.map(r=>[r.entity_id,'Sammelsensor · '+r.label+' · '+r.entity_id])]):null;
  if(!trigger)el(presence,'small',zone.scope.anchor);
  const minutes=number(presence,'Zustand bleibt bestehen (Minuten, 0 für sofort)',0,1440,0);
  const target=select(effect,'Ziel und Aktion',[['','Bitte auswählen'],...targets.map((x,i)=>[String(i),x.name])]);
  // The legacy UI and draft stay byte-for-byte unchanged where no eligible
  // light exists. A V2 edit is never offered if its existing requirements fail.
  let colorBox=null,colorMode=null,kelvin=null,guard=null,colorInfo=null,clockBox=null,night=null,day=null,anchors=[],exampleTime=null,exampleColor=null;
  if(targets.some(t=>t.action==='light.turn_on'&&colorCapability(zone,t.target))){
    colorBox=el(effect,'fieldset');el(colorBox,'legend','Farbtemperatur beim Einschalten');
    colorMode=select(colorBox,'Farbvorwahl',[['','Ohne Farbvorwahl'],['2','Festes Weiß (Kelvin)'],['3','Tagesverlauf (HA-Ortszeit)']]);
    colorMode.dataset.ruleColorMode='';
    kelvin=number(colorBox,'Gewünschte Farbtemperatur (K)',1,20000,'');kelvin.dataset.ruleKelvin='';
    clockBox=el(colorBox,'fieldset');el(clockBox,'legend','Tagesweiß · beim tatsächlichen Einschalten');
    night=number(clockBox,'Morgen/Abend (K)',1,20000,2700);night.dataset.ruleNightKelvin='';
    day=number(clockBox,'Tagesweiß (K)',1,20000,4200);day.dataset.ruleDayKelvin='';
    for(const [caption,value] of [['Morgenübergang beginnt','06:00'],['Tagesweiß erreicht','10:00'],['Wärmer werden ab','16:00'],['Abendweiß erreicht','21:00']]){
      const i=el(el(clockBox,'label',caption+' · HA-Ortszeit'),'input');i.type='time';i.step=60;i.value=value;
      i.dataset.ruleColorAnchor=String(anchors.length);anchors.push(i);
    }
    exampleTime=el(el(clockBox,'label','Beispielzeit (frei wählbar, nicht aktuelle HA-Uhr)'),'input');
    exampleTime.type='time';exampleTime.step=60;exampleTime.value='08:00';exampleTime.dataset.ruleColorExample='';
    exampleColor=el(clockBox,'output');exampleColor.dataset.ruleColorExampleValue='';exampleColor.setAttribute('aria-live','polite');
    el(clockBox,'small','Vier zunehmende Zeitpunkte innerhalb eines HA-Tages. Die Automatik bestimmt erst beim vorgesehenen Einschalten die Farbe nach tatsächlicher HA-Ortszeit; ein verschobenes Einschaltfenster verschiebt diese Farbkurve nicht. Keine Zeitautomation. Gewünschte Endwerte werden je Lampe auf echte Grenzen begrenzt.');
    guard=select(colorBox,'Vorhandene Handsperre · Ein verhindert das Einschalten',[
      ['','Handsperre auswählen'],...zone.input.deviceContent.entity_metadata.filter(r=>r.domain==='input_boolean'&&r.device_id==null&&draftMember(zone,r.entity_id))
        .map(r=>[r.entity_id,r.label+' · '+r.entity_id])]);guard.dataset.ruleManualGuard='';
    colorInfo=el(colorBox,'p');colorInfo.setAttribute('aria-live','polite');
    el(colorBox,'small','Nur für diese einzelne ohnehin eingeschaltete Leuchte. Bei Licht bereits an, Handsperre ein/unklar oder ungültiger Fähigkeit wird der ganze automatische Lichtzweig ausgelassen. Kein Nachführen, kein zusätzlicher Befehl. Wähle den tatsächlich zuständigen Handsperrschalter; seine Verwendung wird nicht aus einem Namen erkannt.');
  }
  function clockChoice(cap){
    return {min_kelvin:cap?.kelvin[0],max_kelvin:cap?.kelvin[1],manual_guard:guard?.value,
      night_kelvin:night?.valueAsNumber,day_kelvin:day?.valueAsNumber,anchors:anchors.map(i=>minuteOfClock(i.value)),time_basis:'ha_local_clock'};
  }
  const lux=select(conditions,'Helligkeit',[['','Ohne Lux-Bedingung'],...sensors.map(s=>[s.eid,s.name])]);
  const below=number(conditions,'Nur unter diesem Luxwert',1,200000,30);below.parentElement.hidden=true;
  let choices=ruleHelperChoices(zone);
  const controls={};
  const sections={duration:presence,threshold:conditions,brightness:effect};
  function addPicker(role,options){
    const caption=helperRoles[role][3]+' · Quelle';
    const fallback=role==='brightness'?'Ohne Helligkeitsvorgabe':'Fester Wert';
    const pick=select(sections[role],caption,[['',fallback],...Array.from(options,([id,o])=>[id,o.text])]);
    pick.dataset.ruleHelper=role;
    controls[role]=pick;
  }
  for(const [role,options] of Object.entries(choices))if(options.size)addPicker(role,options);
  if(Object.keys(controls).length)
    el(fields,'small','Ein verknüpfter Zahlenhelfer liefert den Wert bei der Ausführung in Home Assistant. Die Simulation nutzt die aktuelle Meldung.');
  function clock(parent,label){
    const c=el(el(parent,'label',label),'input');c.type='time';c.step=60;c.value='';return c;
  }
  const after=clock(conditions,'Tageszeit · ab (optional)'),before=clock(conditions,'Bis (ausschließlich)');
  const fixedText='HA-Ortszeit nach der Wartezeit. Für den ganzen Tag beide Felder leer lassen. Über Mitternacht z. B. 22:00 bis 06:00.';
  const fixedClockNote=el(conditions,'small',fixedText);
  let pair=null,pairBox=null,pairNote=null,offsetField=null;
  const pairChoices=new Map();
  if([...zone.timeDraft?.sources.values()??[]].filter(s=>s.kind==='clock').length>=2){
    pairBox=el(conditions,'div');
    pair=select(pairBox,'Zeitbezug',[['','Feste Uhrzeiten oder ganztägig']]);pair.dataset.ruleClockPair='';
    pair.onchange=()=>{
      if(saving||!current())return;
      const chosen=pairChoices.get(pair.value);
      offsetField.value=chosen&&pair.value===clockKey(editing?.recipe?.time_helpers)?editing?.recipe?.time_offset_minutes??0:
        clockOffers().find(([p])=>clockKey(p)===clockKey(chosen))?.[2]??0;
    };
    button(pairBox,'Zeithelfer aus dem Hausentwurf anzeigen',()=>{
      if(saving||!current())return;
      const n=offsetField.valueAsNumber;
      updateClockPairs(pairChoices.get(pair.value),pair.value===freezeClock,n);invalidate();
    });
    offsetField=number(pairBox,'Versatz dieser Lichtregel (Minuten)',-720,720,0);
    offsetField.dataset.ruleClockOffset='';
    button(pairBox,'Licht-Modulversatz aus Entwurf übernehmen',()=>{
      if(saving||!current()||!pairChoices.has(pair.value))return;
      const selected=clockOffers().find(([p])=>clockKey(p)===pair.value);
      if(!selected)return;
      offsetField.value=selected[2];dirty=true;invalidate();
    }).dataset.ruleClockShiftFromDraft='';
    pairNote=el(pairBox,'small');
  }
  const clockKey=p=>p?p.after+'|'+p.before:'';
  const clockOffers=()=>clockRuleOffers(zone);
  function updateClockPairs(retain,freeze=false,previousOffset=0){
    if(!pair)return;
    const previous=clockKey(retain),saved=editing?.recipe?.time_helpers;
    pairChoices.clear();pair.textContent='';
    if(!saved)el(pair,'option','Feste Uhrzeiten oder ganztägig').value='';
    const add=(p,label)=>{
      const key=clockKey(p),w=clockValues(zone,p);
      if(!w||pairChoices.has(key))return;
      pairChoices.set(key,p);
      el(pair,'option',label+' · '+w.after+' bis '+w.before+' · '+p.after+' → '+p.before).value=key;
    };
    if(saved)add(saved,'Jetzt in HA verknüpft');
    if(retain)add(retain,'Im Regelentwurf gewählte Zeithelfer');
    for(const [clocks,phase,shift] of clockOffers())add(clocks,'Hausentwurf · '+phase+
      (shift?' ('+(shift>0?'+':'')+shift+' Min. Lichtentwurf)':''));
    const linked=clockValues(zone,saved);
    if(linked&&!editing?.recipe?.time_offset_minutes&&!editing?.recipe?.recipe_version)
      el(pair,'option','Als feste Zeiten übernehmen · '+linked.after+' bis '+linked.before+' · Vererbung beenden').value=freezeClock;
    pair.value=freeze&&linked&&!editing?.recipe?.time_offset_minutes&&!editing?.recipe?.recipe_version?freezeClock:previous;
    offsetField.value=validClockShift(previousOffset)?previousOffset:'';
  }
  const scripts=targets.filter(t=>t.action==='script.turn_on');
  const music=scripts.length?select(effect,'Parallel zum Einschalten des Lichts',[
    ['','Kein zusätzliches Skript'],...scripts.map(t=>[t.target,t.name])]):null;
  const scriptInfo=el(effect,'small','Gekoppeltes Zusatzskript: Beide Aktionen werden nach derselben Auslösewartezeit und denselben Lux-/Zeitbedingungen parallel angefordert. Für unabhängige Präsenzmusik einen eigenen belegten Musikpfad im Bestand prüfen oder ein ausdrücklich ausgewähltes Skript als eigenes Regelziel konfigurieren. Skriptinterne Bedingungen separat prüfen.');
  const musicContext=el(effect,'small');
  const describe=(r,role,fallback='')=>{
    const id=r.helpers?.[role],option=choices[role].get(id);
    return id?option?.text??id+' · Wert offen':fallback;
  };
  let requestHelper=null;
  const offers=el(fields,'div');offers.className='ps-z-actions';
  const hints=[];
  const caption=el(offers,'small','Nach der Helferanlage lädt die Zone neu. Nur ein vollständiger, eindeutig zugeordneter Entwurf kann hier fortgesetzt werden.');
  function updateOffers(){
    let shown=0;
    for(const {hint,role} of hints){
      hint.hidden=!!targetGuard?.replace||!requestHelper||role==='threshold'&&!lux.value||
        role==='brightness'&&targets[target.value]?.action!=='light.turn_on';
      if(!hint.hidden)shown++;
    }
    caption.hidden=offers.hidden=shown===0;
  }
  const existing=el(panel,'div');existing.className='ps-rule-existing';
  const byMember=new Map(zone.input.scopeAliasInput.preparation.registry_member_links.map(link=>[link.member_id,link.stock_member]));
  // The zone view already qualifies the reverse scene memberships. Never
  // expand an indirect reference into another target or synthetic graph edge.
  let localLamps=[],controllers=[],moduleBlocked=new Set();
  const existingEditButtons=new Map();
  function onModules(entries,routes=[],blocked=new Set()){
    localLamps=entries;
    moduleBlocked=blocked;
    for(const [item,b] of existingEditButtons){
      b.disabled=moduleBlocked.has(item);b.title=b.disabled?'Mögliche Mehrfachsteuerung: zuerst die vorhandenen Regelpfade prüfen.':'';
    }
    // This is a reference for comparison, never a new executable target.
    // A controller call with HA parameters is not a bare script.turn_on.
    controllers=[...new Set(routes.filter(r=>r.to==='soundcloud'&&r.mediaVia==='controller').map(r=>r.program))];
    compareTarget();
  }
  function compareTarget(){
    existing.textContent='';existing.hidden=true;
    musicContext.textContent='';musicContext.hidden=true;
    const selected=targets[target.value]?.target;
    if(!selected)return;
    const parallel=music&&!music.parentElement.hidden&&scripts.some(s=>s.target===music.value)?music.value:null;
    if(when.value==='entered'&&targets[target.value]?.action==='light.turn_on'&&controllers.length){
      musicContext.hidden=false;
      const references=controllers.map(r=>{
        const state=byMember.get(r.row.member_id)?.state;
        return r.row.entity_id+' ('+(state==='on'?'aktiviert':state==='off'?'deaktiviert':'Status offen')+')';
      });
      musicContext.textContent='Zentrale SoundCloud-Steuerung in dieser Zone: '+references.join(', ')+
        '. Bestehende Automationen bleiben getrennt.'+(parallel?' Zusätzlichen Skriptstart auf Doppelsteuerung prüfen.':
          ' Kein zusätzliches Musikskript im Entwurf.');
    }
    const lightRef=parallel?' · Licht '+selected:'';
    const scenes=localLamps.find(e=>e.row.entity_id===selected)?.scenes??[];
    const related=[];
    for(const rule of rules){
      if(rule===editing)continue;
      const main=rule.references?.some(r=>r.entity_id===selected);
      const extra=parallel&&rule.references?.some(r=>r.entity_id===parallel);
      const via=scenes.filter(s=>s.rules.includes(rule.row)&&rule.references.includes(s.row))
        .map(s=>s.row.entity_id+(s.partial?' (Ausschnitt)':''));
      if(!main&&!extra&&!via.length)continue;
      const state=byMember.get(rule.row.member_id)?.state;
      related.push((rule.managed?'PilotSuite':'HA-Bestand')+' · '+rule.row.entity_id+' · '+
        (state==='on'?'aktiviert':state==='off'?'deaktiviert':'Status offen')+
        (main?lightRef:'')+(via.length?' · '+(main?'auch ':'')+'über Szene · '+via.join(', '):'')+
        (extra?' · Paralleles Skript '+parallel:''));
    }
    for(const hint of zone.hints??[])if(hint.lights.some(r=>r.entity_id===selected))
      related.push('Zonenzuordnung prüfen · '+hint.entity_id+' · '+(hint.state==='on'?'aktiviert':'deaktiviert')+lightRef);
    const partial=zone.hintsIncomplete||zone.anchorReview||zone.incomplete||rules.some(r=>r.partial)||
      zone.programs.some(p=>p.row.domain==='scene'&&p.partial);
    if(!related.length&&!partial)return;
    existing.hidden=false;
    if(related.length){
      el(existing,'strong',parallel?'Vorhandene Bezüge im Entwurf':'Vorhandene Bezüge zu '+selected);
      const list=el(existing,'ul');
      for(const text of related)el(list,'li',text);
      el(existing,'small','Prüfe zuerst die vorhandenen Regelpfade und Helfer. Der Bezug allein belegt keine Schaltung.');
    }
    if(partial)el(existing,'small',zone.anchorReview?
      'Vergleich unvollständig. Die vertiefte Labelprüfung unter Verwalten kann weitere Zonenbezüge zeigen.':
      'Vergleich unvollständig. Weitere Regeln oder Szenen sind möglich.');
  }
  const note=el(panel,'p');note.setAttribute('role','status');
  const pre=el(panel,'pre');
  const confirmed=el(panel,'label');
  const consent=el(confirmed,'span');
  const accept=el(confirmed,'input');accept.type='checkbox';
  const notice=doc.getElementById('ps-rule-receipt');
  const bar=el(panel,'div');bar.className='ps-tools';
  let ticket=null,seq=0,saving=false;
  const check=button(bar,'Regel prüfen',review),save=button(bar,'In HA anlegen und aktivieren',create);
  let editing=null,editingBase=null,source=null,dirty=false,targetGuard=null;
  const session=el(panel,'div');session.className='ps-rule-sim';
  const head=el(session,'div');head.className='ps-tools';
  const back=button(head,'Zurück zur Auswahl',()=>{
    if(!current()||!source?.isConnected)return;
    source.focus();source.scrollIntoView({block:'center'});
  });
  const reset=button(head,'Neuer Entwurf',()=>open(null,null));
  back.hidden=reset.hidden=true;
  const intro=el(session,'p');
  const changeReview=el(session,'details');
  if(changeReview.dataset)changeReview.dataset.ruleChangeReview='';
  const changeTitle=el(changeReview,'summary','Gemeinsamer Änderungsüberblick');
  const changeRows=el(changeReview,'div');
  changeReview.open=true;
  const sim=el(session,'details');
  el(sim,'summary','Simulation · ohne Schalten');
  el(sim,'p','Wähle ein Beispiel für die ausgewählte Zone. Es wird keine Meldung erzeugt und nichts gespeichert.');
  const sample=el(sim,'fieldset');
  const transition=el(el(sample,'label','Beispiel für Präsenz'),'select');
  for(const [key,text] of [['entered','Aus → Ein'],['left','Ein → Aus'],['unchanged','Unverändert'],['unknown','Unbekannt']]){
    el(transition,'option',text).value=key;
  }
  const elapsed=number(sample,'Dauer des Zustands in Minuten',0,1440,0);
  const reading=number(sample,'Helligkeit im Beispiel (lx)',0,10000000,'');reading.step='any';
  const sampleTime=clock(sample,'Beispiel · HA-Ortszeit bei Prüfung');
  const trail=el(sim,'ol');trail.className='ps-rule-walk';trail.hidden=true;
  let projection=null;
  function clearWalk(){
    trail.hidden=true;trail.textContent='';
    verdict.textContent='';
    if(verdict.dataset)delete verdict.dataset.outcome;
    projection?.(null);
  }
  const verdict=el(sim,'output');verdict.setAttribute('aria-live','polite');
  const simulate=button(sim,'Beispiel durchspielen',()=>{
    if(saving||!current())return;
    invalidate();
    let data;
    try{data=input();}catch{verdict.textContent='Wähle zuerst ein gültiges Ziel und prüfe die Eingaben.';return;}
    const {status:result,stages}=ruleWalk(zone,data,{transition:transition.value,elapsed:elapsed.valueAsNumber,light:reading.valueAsNumber,time:sampleTime.value});
    const states={stop:'Stopp',ok:'Erfüllt',skipped:'Ohne Bedingung',wait:'Wartet',unknown:'Angabe fehlt',
      example:'Würde anfordern',pending:'Nicht erreicht'};
    const labels=[data.when==='entered'?'Präsenz beginnt':'Präsenz endet',
      data.minutes?data.minutes+' Min. am Stück':'Sofort',data.lux?'Unter '+data.below+' lx':'Helligkeit',
      targets[target.value].name];
    if(data.presence_source)labels[0]+=' · '+data.presence_source;
    if(data.music_script)labels[3]+=' · gekoppelt parallel '+data.music_script;
    if(data.time_window||data.time_helpers)labels.splice(3,0,clockText(zone,data));
    for(const [role,index] of [['duration',1],['threshold',2],['brightness',labels.length-1]]){
      if(data.helpers?.[role])labels[index]+=' · '+describe(data,role);
    }
    for(const [index,stage] of stages.entries()){
      const row=el(trail,'li');
      row.dataset.step=stage;
      el(row,'strong',labels[index]);el(row,'span',states[stage]);
    }
    trail.hidden=false;
    const message={color_guarded:'Farbtemperatur nur bei nativer Freigabe und Licht aus; diese Hand-/Fähigkeitsbedingung wird im Beispiel nicht ausgeführt.', unknown:'Nicht beurteilbar. Eine Angabe fehlt oder ist unklar.',
      different:'Kein passender Wechsel der Präsenz.',
      waiting:'Noch '+(data.minutes-elapsed.valueAsNumber)+' Min. bis zur Prüfung der Bedingungen.',
      blocked:'Die Helligkeit muss unter '+data.below+' lx liegen. Gleichheit reicht nicht.',
      outside:'Die Beispielzeit liegt außerhalb des eingestellten Zeitfensters.',
      would_run:data.music_script?'Licht und Skript würden parallel angefordert. Die Wirkung bleibt offen.':
        'Der Ablauf würde die Aktion anfordern. Die Gerätewirkung bleibt offen.'};
    if(verdict.dataset)verdict.dataset.outcome=result;
    if(editing)projection?.({item:editing,data,result,message:message[result]});
    verdict.textContent='Simulation · '+zone.title+' · '+targets[target.value].name+' — '+message[result]+
      (data.music_script?' Gekoppelte Licht-/Skriptanforderung: gemeinsame Auslösewartezeit und Bedingungen; bei Sperre wird auch das Skript nicht gestartet.':'')+
      ' Keine Aktion ausgeführt. Aktivierung und laufende Automationen sind im Beispiel nicht berücksichtigt.'+ruleHint(zone,data);
  });
  simulate.className='ps-simulate';
  sample.oninput=sample.onchange=clearWalk;
  if(panel.insertBefore)panel.insertBefore(session,note);
  function canEdit(item){
    const r=item?.recipe;
    return !!r&&owned.includes(item)&&!moduleBlocked.has(item)&&targets.some(t=>t.target===r.target&&t.action===r.action)&&
      (!r.lux||sensors.some(s=>s.eid===r.lux))&&
      (!r.presence_source||groups.some(g=>g.entity_id===r.presence_source))&&
      (!r.music_script||scripts.some(s=>s.target===r.music_script))&&
      (!r.time_helpers||pair&&clockValues(zone,r.time_helpers))&&
      (r.recipe_version==null&&!Object.hasOwn(r,'color_temperature')||
        [2,3].includes(r.recipe_version)&&colorEligible(zone,r.target,r.color_temperature,r.recipe_version))&&
      Object.entries(r.helpers??{}).every(([role,eid])=>choices[role]?.has(eid));
  }
  const selections=new Map();
  function showOption(pick,key){
    if(!pick)return;
    const previous=selections.get(pick);
    if(previous?.key!==key){
      const values=previous?.values??new Map();
      if(previous?.key)values.set(previous.key,pick.value);
      if(!key)pick.value='';
      else if(previous?.key||values.has(key))pick.value=values.get(key)??'';
      selections.set(pick,{key,values});
    }
    pick.parentElement.hidden=!key;
  }
  let returnButton=null,returnHint=null;
  function binding(item){
    const row=item?.row;
    if(!item||!zone.programs.includes(item)||!row||row.snapshot_id!==zone.scope.snapshot_id||
      !zone.input.deviceContent.entity_metadata.includes(row)||!/^automation\.[a-z0-9_]+$/.test(row.entity_id)||
      !/^[a-f0-9]{64}$/.test(item.revision??'')||!item.recipe||
      item.startRevision!=null&&item.startRevision!==item.revision||
      item.graph&&(item.graph.rule_id!==row.entity_id||item.graph.rule_revision!==item.revision||
        !['zone_id','revision','snapshot_id'].every(k=>item.graph.scope?.[k]===zone.scope[k])))return null;
    return {row,id:row.entity_id,member:row.member_id,revision:item.revision,recipe:JSON.stringify(item.recipe)};
  }
  function editingBound(){
    if(!editing)return true;
    const now=binding(editing);
    return !moduleBlocked.has(editing)&&!!now&&!!editingBase&&['row','id','member','revision','recipe'].every(k=>now[k]===editingBase[k]);
  }
  function showChanges(){
    changeRows.textContent='';
    changeTitle.textContent=editing?'Gemeinsamer Änderungsüberblick · '+editingBase?.id:'Gemeinsamer Entwurf · eine HA-Automation';
    if(editing)el(changeRows,'small','Originalrevision · '+editingBase?.revision);
    if(targetGuard?.replace){
      const before=targetGuard.replace;
      el(changeRows,'p','Nur Zielwechsel · '+before.entity_id+' → '+targetGuard.target);
      el(changeRows,'p','Bisherige Einzelziele · '+before.light_targets.map(r=>r.entity_id).join(', ')+
        ' · Neue Einzelziele · '+targetGuard.refs.map(r=>r.entity_id).join(', '));
      el(changeRows,'small','Dieselbe eigene Automation. Auslöser, Aktion, Helfer, Zeit- und Helligkeitsbedingungen sowie ein gekoppeltes Skript (falls vorhanden) bleiben unverändert. Keine Gruppenzusammensetzung ändern.');
    }
    if(targetGuard){
      el(changeRows,'p','Gewählte '+(targetGuard.when==='entered'?'EIN-':'AUS-')+'Einzelziele · '+targetGuard.refs.map(r=>r.entity_id).join(', ')+
        ' · Ziel, Auslösewechsel und Aktion sind in diesem Entwurf gebunden. Zur anderen Auswahl ins Lichtmodul zurück.');
    }
    let next;
    try{next=input();}catch{
      el(changeRows,'p',editing&&!editingBound()?'Die ursprüngliche Regelrevision ist nicht mehr aktuell. Änderungen können nicht bestätigt werden.':'Entwurf noch unvollständig. Vorhandene Regel bleibt unverändert.');
      return;
    }
    function descriptions(r){
      const helper=(key,fixed)=>r.helpers?.[key]?'Helfer '+r.helpers[key]:fixed;
      return [
        ['Präsenzquelle und Wechsel',(r.presence_source??zone.scope.anchor)+' · '+(r.when==='entered'?'Beginn':'Ende')],
        ['Dauer / Nachlauf',helper('duration',r.minutes+' min fest')],
        ['Licht / Aktion',r.action+' · '+r.target],
        ['Optionale Lux-Bedingung',r.lux?r.lux+' · unter '+helper('threshold',r.below+' lx fest'):'nicht verwendet'],
        ['Optionale Tageszeit',clockText(zone,r)||'nicht verwendet'],
        ['Optionale Dimmvorgabe (%)',helper('brightness','nicht verwendet')],
        ['Lichtfarbe',[2,3].includes(r.recipe_version)?
          (r.recipe_version===2?r.color_temperature.kelvin+' K':clockColorText(r.color_temperature))+
          ' · Handsperre '+r.color_temperature.manual_guard+' · Rezept '+r.recipe_version:
          'nicht Bestandteil dieses Standardentwurfs · Originaldefinition unverändert'],
        ['Zusätzliches Skript',r.music_script?r.music_script+' · gekoppelt an dieselbe Auslösewartezeit, Lux- und Zeitbedingungen':'nicht verwendet']
      ];
    }
    const previous=editingBase?descriptions(JSON.parse(editingBase.recipe)):null;
    const list=el(changeRows,'ul');
    for(const [i,[name,value]] of descriptions(next).entries()){
      const line=el(list,'li');el(line,'strong',name);
      const old=previous?.[i][1];
      el(line,'small',old===undefined?'Entwurf · '+value:old===value?'Unverändert · '+value:'Änderung · '+old+' → '+value);
    }
    el(changeRows,'p','Alle Einstellungen gehören zu dieser Regel. Nicht geänderte Felder bleiben erhalten. Nur die vorhandene Vorschau und deine Bestätigung dürfen eine Änderung in HA speichern.');
  }
  function open(item,origin,preset=null,resumed=null,lockedTargets=null,replaceTarget=null){
    if(saving||!current()||item&&(!canEdit(item)||!binding(item)))return false;
    const r=resumed??item?.recipe;
    const candidate=lockedTargets??resumed?.light_targets;
    const checked=candidate&&selectedLightRefs(zone,r?.target,candidate);
    if(candidate&&(!checked||intendedDirection(r.when)!==r.action))return false;
    if(replaceTarget&&(!item||!retargetRecipe(item.recipe)||item.recipe.target!==replaceTarget.entity_id||
       !replacementRefs(zone,r?.target,checked,replaceTarget)))return false;
    if(resumed&&Object.hasOwn(resumed,'replace_light_target'))return false;
    const nextGuard=checked?{target:r.target,when:r.when,action:r.action,source:r.presence_source??'',refs:checked,
      ...(replaceTarget?{replace:replaceTarget,newMember:draftMember(zone,r.target)?.member_id}:{})}:null;
    if(item&&editing===item&&dirty){
      if(!editingBound()||((nextGuard||targetGuard?.replace)&&JSON.stringify(nextGuard)!==JSON.stringify(targetGuard)))return false;
      source=origin;panel.open=true;title.focus?.();title.scrollIntoView?.({block:'start'});return true;
    }
    const idx=targets.findIndex(t=>t.target===(r?.target??preset)&&(!r||t.action===r.action));
    if(dirty&&!(doc.defaultView?.confirm?.('Den ungespeicherten Entwurf verwerfen?')))return false;
    editing=item;editingBase=item?binding(item):null;source=origin;targetGuard=nextGuard;
    selections.clear();
    panel.open=true;dirty=!!resumed;fields.disabled=!!replaceTarget;
    title.textContent=replaceTarget?'Nur Lichtziel ersetzen · '+ruleName(item.row):item?'Regel anpassen · '+ruleName(item.row):'Neue HA-Automation';
    intro.textContent=replaceTarget?'Ändere ausschließlich das Ziel dieser bestehenden eigenen Regel. Alle anderen Einstellungen sind nur lesbar; zur Auswahl zurückkehren, wenn ein anderes Ziel gewünscht ist.':item?'Diese eigene Regel behält Zone, Wechsel und Ziel. Dauer, Helligkeit und Lichtaktion kannst du ändern.':
      'Lege den Wechsel, die Wartezeit und das Ziel fest. Die Helligkeitsgrenze ist optional.';
    back.hidden=!origin;reset.hidden=!item;
    when.value=transition.value=r?.when??'entered';when.disabled=!!item||!!targetGuard;
    if(trigger){trigger.value=r?.presence_source??'';trigger.disabled=!!item||!!targetGuard;}
    if(music)music.value=r?.music_script??'';
    if(colorMode){
      colorMode.value=[2,3].includes(r?.recipe_version)?String(r.recipe_version):'';
      // A loaded colour rule can explicitly select another colour recipe,
      // but never degrade to an ordinary rule through an omitted field.
      for(const opt of colorMode.children)if(opt.value==='')opt.disabled=[2,3].includes(item?.recipe?.recipe_version);
      kelvin.value=r?.color_temperature?.kelvin??'';
      guard.value=r?.color_temperature?.manual_guard??'';
      night.value=r?.color_temperature?.night_kelvin??2700;
      day.value=r?.color_temperature?.day_kelvin??4200;
      anchors.forEach((i,n)=>i.value=clockOfMinute(r?.color_temperature?.anchors?.[n]??[360,600,960,1260][n]));
    }
    updateClockPairs(r?.time_helpers,!!r?.freeze_time_helpers,r?.time_offset_minutes??0);
    after.value=r?.time_window?.after??'';before.value=r?.time_window?.before??'';sampleTime.value='';
    for(const [role,pick] of Object.entries(controls))pick.value=r?.helpers?.[role]??'';
    minutes.value=elapsed.value=choices.duration.get(r?.helpers?.duration)?.value??r?.minutes??0;
    target.value=idx<0?'':String(idx);target.disabled=!!targetGuard;
    for(const opt of target.children)opt.disabled=!!item&&targets[opt.value]?.target!==r.target;
    lux.value=r?.lux??'';below.value=choices.threshold.get(r?.helpers?.threshold)?.value??r?.below??30;reading.value='';
    sim.open=true;invalidate();title.focus?.();title.scrollIntoView?.({block:'start'});
    return true;
  }
  function openTargetSet(item,origin,choice){
    if(!choice||item&&(item.recipe?.target!==choice.target||item.recipe.when!==choice.when||
      item.recipe.action!==intendedDirection(choice.when)))return false;
    const action=intendedDirection(choice.when);
    if(!action)return false;
    return item?open(item,origin,null,null,choice.refs):
      open(null,origin,null,{when:choice.when,target:choice.target,action,minutes:'',lux:null,below:null},choice.refs);
  }
  function canRetarget(item,choice){
    const old=item?.recipe;
    if(!choice||!retargetRecipe(old)||!canEdit(item)||!binding(item)||
       old.target!==choice.replace?.entity_id||old.when!==choice.when||old.action!==intendedDirection(choice.when)||
       byMember.get(item.row.member_id)?.state!=='on'||
       draftMember(zone,choice.target)?.member_id!==choice.targetMember)return false;
    const ref=replacementRefs(zone,choice.target,choice.refs,choice.replace);
    if(!ref)return false;
    try{
      ruleInput(zone,view.layout_ref,{...old,target:choice.target,light_targets:choice.refs,
        replace_light_target:ref,edit:{entity_id:item.row.entity_id,revision:item.revision}});
      return true;
    }catch{return false;}
  }
  function openRetarget(item,origin,choice){
    if(!canRetarget(item,choice))return false;
    const ref=replacementRefs(zone,choice.target,choice.refs,choice.replace);
    return open(item,origin,null,{...item.recipe,target:choice.target},choice.refs,ref);
  }
  function openModule(item,origin,module){
    if(!open(item,origin))return false;
    const section={presence:when,light:target,lux,time:pair?.value?pair:after,mood:music}[module];
    section?.focus?.({preventScroll:true});
    return true;
  }
  for(const item of owned)if(canEdit(item))
    existingEditButtons.set(item,button(list,'Anpassen und simulieren · '+ruleName(item.row),e=>open(item,e.currentTarget)));
  // Read only from the accepted local bindings. Keep the actual select and
  // option objects so an unavailable helper never becomes a fixed value.
  const helperIds=new Map(zone.input.deviceContent.entity_metadata
    .filter(row=>row.domain==='input_number'&&row.snapshot_id===zone.scope.snapshot_id)
    .map(row=>[row.member_id,row.entity_id]));
  function readings(changes){
    if(!current()||!panel.isConnected)return;
    if(targetGuard&&!saving&&changes.size&&(!selectedLightRefs(zone,targetGuard.target,targetGuard.refs)||
       targetGuard.replace&&(!replacementRefs(zone,targetGuard.target,targetGuard.refs,targetGuard.replace)||
         draftMember(zone,targetGuard.target)?.member_id!==targetGuard.newMember||
         byMember.get(editing?.row.member_id)?.state!=='on'))){
      invalidate();note.textContent='Ein bisheriges oder gewähltes Lichtziel ist nicht mehr vollständig belegt. Zur Auswahl zurückkehren und erneut prüfen.';
    }
    // Keep an invalidated colour preference visible; never turn a stale
    // choice into a colourless draft after a live capability/lock change.
    if(['2','3'].includes(colorMode?.value)&&[...changes.keys()].some(id=>zone.input.deviceContent.entity_metadata.some(r=>
       r.member_id===id&&[targets[target.value]?.target,guard.value].includes(r.entity_id)))&&!saving){
      invalidate();note.textContent='Farbziel oder Handsperre neu gemeldet. Bitte die Regel erneut prüfen.';
    }
    if(!helperIds.size)return;
    const changed=new Set();
    for(const member of changes.keys())if(helperIds.has(member))changed.add(helperIds.get(member));
    if(!changed.size)return;
    const next=ruleHelperChoices(zone);
    // A fresh timestamp alone does not invalidate a matching simulation.
    for(const id of changed)if(Object.keys(next).every(role=>
      choices[role].get(id)?.value===next[role].get(id)?.value))changed.delete(id);
    if(!changed.size)return;
    choices=next;
    let affected=false;
    for(const [role,options] of Object.entries(choices)){
      if(!controls[role]&&options.size){
        addPicker(role,options);
        if(role==='threshold')showOption(controls[role],lux.value||null);
        if(role==='brightness')showOption(controls[role],
          targets[target.value]?.action==='light.turn_on'?targets[target.value].target:null);
      }
      const pick=controls[role];
      if(!pick)continue;
      if((!pick.parentElement.hidden&&changed.has(pick.value))||
         changed.has(editing?.recipe?.helpers?.[role]))affected=true;
      for(const id of changed){
        const choice=options.get(id);
        let option=Array.from(pick.children).find(o=>o.value===id);
        if(!option&&!choice)continue;
        if(!option){option=el(pick,'option');option.value=id;}
        option.textContent=choice?.text??id+' · Wert offen';
        option.disabled=!choice;
      }
    }
    if(!affected||saving)return;
    invalidate();
    note.textContent='Helfermeldung geändert. Der Entwurf bleibt erhalten. Bitte die Regel erneut prüfen.';
  }
  function invalidate(){
    if(saving)return;
    ++seq;ticket=null;accept.checked=false;confirmed.hidden=save.hidden=true;
    clearWalk();reading.parentElement.hidden=!lux.value;
    sampleTime.parentElement.hidden=!pair?.value&&!after.value&&!before.value;
    if(sampleTime.parentElement.hidden)sampleTime.value='';
    const light=targets[target.value]?.action==='light.turn_on'?targets[target.value].target:null;
    const parallel=when.value==='entered'?light:null;
    const wantsColor=['2','3'].includes(colorMode?.value);
    const combined=pairChoices.has(pair?.value)&&wantsColor;
    if(pair){
      pairBox.hidden=!pair.value&&!parallel;
      fixedClockNote.hidden=after.parentElement.hidden=before.parentElement.hidden=!!pair.value&&!combined;
      fixedClockNote.textContent=combined?
        'Zusätzlicher fester Zeitrahmen (optional): Beide Bedingungen müssen passen. Diese absoluten Grenzen und die Farbkurve werden nicht mit dem Zeitversatz verschoben. Vorhandener fester Rahmen bleibt erhalten.':fixedText;
      const fixed=combined&&!!editing?.recipe?.time_window;
      after.disabled=before.disabled=fixed;
      for(const opt of pair.children)if(opt.value===freezeClock)opt.disabled=wantsColor;
      offsetField.parentElement.hidden=!pairChoices.has(pair.value);
      const shiftFromDraft=pairBox.querySelector('[data-rule-clock-shift-from-draft]');
      if(shiftFromDraft)shiftFromDraft.hidden=!pairChoices.has(pair.value)||!clockOffers().some(([p])=>clockKey(p)===pair.value);
      pairNote.textContent=pair.value===freezeClock?
        'Nur diese Regel auf feste Zeiten umstellen. '+freezeNotice+' Andere Anpassungen separat speichern.':
        pair.value?(validClockShift(offsetField.valueAsNumber)?clockText(zone,{time_helpers:pairChoices.get(pair.value),time_offset_minutes:offsetField.valueAsNumber,
          ...(combined&&clockValue(after.value)&&clockValue(before.value)&&after.value!==before.value?
            {time_window:{after:after.value,before:before.value}}:{})}):
          'Bitte einen ganzen Minutenwert zwischen −720 und +720 eingeben.')+
        ' Nur dieses Zeitfenster dieser Lichtregel, nicht alle Hausphasen. Beide Zeitgrenzen verschieben sich gleich. Keine neue Uhr, keine Helferänderung. Keine gekoppelte Musik.'+
        (combined?' Farbe nach tatsächlicher HA-Ortszeit und Handsperre, fester Zeitrahmen unverändert.':'')+
        (editing?.recipe?.time_offset_minutes?' Zurück zur direkten Bindung: ausdrücklich 0 Min. speichern.'+
          (editing?.recipe?.recipe_version?' Farb-/Handschutz und fester Zeitrahmen bleiben erhalten.':' Danach können feste Zeiten übernommen werden.'):'')+
        (editing?.recipe?.recipe_version?' Feste Zeiten ohne Helferbindung sind in kombinierter Regel hier noch nicht als Wechsel freigegeben.':''):
        'Unter Haus → Zeit & Sonne zwei native Zeithelfer einer Phase zuordnen. Nur ohne vorgeschobene Hausgrenzen; verschobene Zeit-Sensor-Intervalle bleiben Vorschau.';
    }
    const cap=light&&colorCapability(zone,light);
    if(colorBox){
      colorBox.hidden=!wantsColor&&!cap;
      guard.parentElement.hidden=!wantsColor;
      kelvin.parentElement.hidden=colorMode.value!=='2';
      clockBox.hidden=colorMode.value!=='3';
      if(cap){kelvin.min=cap.kelvin[0];kelvin.max=cap.kelvin[1];}
      colorInfo.textContent=!cap?'Farbtemperatur oder Ziel nicht bestätigt. Kein Speichern als farblose Regel.':
        'Native Grenzen '+cap.kelvin.join('–')+' K. '+(wantsColor&&!guardCandidate(zone,guard.value)?
          'Eindeutige frei gemeldete Handsperre auswählen.':'');
      if(colorMode.value==='3'){
        const result=cap?kelvinAtClock(clockChoice(cap),minuteOfClock(exampleTime.value)):null;
        exampleColor.textContent=result===null?'Keine gültige Zeit-/Farbvorwahl. Vier zunehmende Zeitanker und eine Handsperre angeben.':
          'Vorwahl um '+exampleTime.value+' · '+result+' K für dieses Ziel. Nur Beispiel, kein Einschalten.';
      }
    }
    scriptInfo.hidden=!music||!parallel||controllers.length>0;
    showOption(music,parallel);
    showOption(controls.threshold,lux.value||null);
    showOption(controls.brightness,light);
    // A close event from the previous details pane may arrive after mounting.
    if(returnButton&&(dirty||editing||panel.open))returnHint.hidden=returnButton.hidden=true;
    minutes.parentElement.hidden=!!controls.duration?.value;
    below.parentElement.hidden=!lux.value||!!controls.threshold?.value;
    pre.setAttribute('style','');pre.textContent=note.textContent='';save.disabled=true;updateOffers();compareTarget();showChanges();
  }
  invalidate();fields.oninput=fields.onchange=()=>{dirty=true;invalidate();};
  accept.onchange=()=>{save.disabled=!ticket||!accept.checked;};
  const valid=n=>n===seq&&current()&&panel.open&&save.isConnected;
  panel.ontoggle=()=>{if(!panel.open)invalidate();};
  function input(){
    if(!editingBound())throw Error('expired');
    if(targetGuard&&(targetGuard.target!==targets[target.value]?.target||
       targetGuard.action!==targets[target.value]?.action||targetGuard.when!==when.value||
       targetGuard.source!==(trigger?.value??'')||!selectedLightRefs(zone,targetGuard.target,targetGuard.refs)))throw Error('expired');
    if(targetGuard?.replace){
      // Read the immutable captured recipe rather than disabled form fields.
      // Keep native helper IDs (their current readings are preview values).
      const old=editingBase&&JSON.parse(editingBase.recipe);
      if(!editing||!retargetRecipe(old)||old.target!==targetGuard.replace.entity_id||
         byMember.get(editing.row.member_id)?.state!=='on'||draftMember(zone,targetGuard.target)?.member_id!==targetGuard.newMember||
         !replacementRefs(zone,targetGuard.target,targetGuard.refs,targetGuard.replace))throw Error('expired');
      const edit={entity_id:editingBase.id,revision:editingBase.revision};
      return {...ruleInput(zone,view.layout_ref,{...old,target:targetGuard.target,edit,
        light_targets:targetGuard.refs,replace_light_target:targetGuard.replace}),edit};
    }
    const helpers=Object.fromEntries(Object.entries(controls).filter(([,pick])=>!pick.parentElement.hidden&&pick.value)
      .map(([role,pick])=>[role,pick.value]));
    const wantsColor=['2','3'].includes(colorMode?.value),version=Number(colorMode?.value);
    const cap=colorCapability(zone,targets[target.value]?.target);
    if((wantsColor&&!cap)||([2,3].includes(editing?.recipe?.recipe_version)&&!wantsColor))throw Error('invalid_color');
    const color=wantsColor?{recipe_version:version,color_temperature:version===2?{kelvin:kelvin.valueAsNumber,
      min_kelvin:cap.kelvin[0],max_kelvin:cap.kelvin[1],manual_guard:guard.value}:clockChoice(cap)}:{};
    if(editing?.recipe?.time_helpers&&!pair?.value)throw Error('invalid_clock');
    const freeze=pair?.value===freezeClock,prior=editing?.recipe?.time_helpers;
    const shifted=editing?.recipe?.time_offset_minutes??0,
      offset=pairChoices.has(pair?.value)?offsetField.valueAsNumber:0;
    if(!validClockShift(offset)||shifted&&(freeze||clockKey(prior)!==pair?.value)||
       freeze&&(!clockValues(zone,prior)||wantsColor))throw Error('invalid_clock');
    const absolute=after.value||before.value?{after:after.value,before:before.value}:null;
    const oldAbsolute=editing?.recipe?.time_window;
    if(pairChoices.has(pair?.value)&&oldAbsolute&&editing?.recipe?.recipe_version&&
       (!wantsColor||['after','before'].some(k=>absolute?.[k]!==oldAbsolute[k])))throw Error('fixed_time_shift');
    if(editing&&!prior&&offset)throw Error('fixed_time_shift');
    if(editing&&prior&&offset!==shifted&&clockKey(prior)!==pair?.value)throw Error('invalid_clock');
    if(!freeze&&pair?.value&&pair.value!==clockKey(editing?.recipe?.time_helpers)&&
       !clockOffers().some(([clocks])=>clockKey(clocks)===pair.value))throw Error('expired');
    const fields=ruleInput(zone,view.layout_ref,{...targets[target.value],...color,when:when.value,
      minutes:minutes.valueAsNumber,lux:lux.value||null,below:below.valueAsNumber,
      ...(trigger?.value?{presence_source:trigger.value}:{}),
      ...(music&&!music.parentElement.hidden&&music.value?{music_script:music.value}:{}),
      ...(freeze?{freeze_time_helpers:prior,time_window:clockValues(zone,prior)}:
         pair?.value?{time_helpers:pairChoices.get(pair.value),...(offset||shifted?{time_offset_minutes:offset}:{}),
           ...(wantsColor&&absolute?{time_window:absolute}:{})}:absolute?{time_window:absolute}:{}),
      ...(targetGuard?{light_targets:targetGuard.refs}:{}),
      ...(Object.keys(helpers).length?{helpers}:{})});
    if(editing)fields.edit={entity_id:editingBase.id,revision:editingBase.revision};
    return fields;
  }
  function failure(error){
    const cause=error.message;
    return cause==='room_pilot_read_only'?'Lesender Raum-Pilot aktiv. Zonen-Konfiguration nicht freigegeben. Pilot bewusst beenden und neu auswählen.':
      cause==='owner_required'?'Nur das HA-Eigentümerkonto kann Regeln anlegen.':
      cause==='unlisted'?'HA meldet die gewählte Aktion nicht mehr. Prüfe das Ziel und die Aktion.':
      cause==='rule_target_review_required'?'Ein möglicher bestehender Lichtpfad lässt sich nicht vollständig prüfen. Prüfe die vorhandene Regel und ihre Zweige in Home Assistant. Keine Übernahme oder Neuanlage.':
      cause==='rule_area_unresolved'?'Mehrere Teilräume erkannt. Neue Lichtregel erst nach eindeutiger Raumzuordnung möglich. Bestehende Regeln und manuelle Bedienung bleiben erhalten.':
      cause==='rule_target_conflict'?'Eine aktive Regel kann diese Lichtziele beim selben Anwesenheitswechsel gleich- oder gegenläufig schalten. Prüfe den vorhandenen Regelpfad zur Wiederverwendung. Keine zusätzliche Steuerung.':
      cause==='rule_options_review_required'?(targetGuard?.replace?'Beim reinen Zielwechsel müssen alle übrigen bestätigten Regeln und Optionen unverändert bleiben. Neue Einstellungen getrennt an der Originalregel prüfen. Keine Übernahme.':'Die Auswahl darf vorhandene Musik-, Uhrzeit- oder Helferverknüpfungen nicht nebenbei entfernen. Prüfe die vorhandene Regel und ihre übrigen Optionen getrennt.'):
      cause==='scene_target_review_required'?'Mitglieder, native Szenendefinition oder Gruppenzuordnung sind nicht vollständig in dieser Zone belegt. Bitte zuerst die Original-Szene bzw. Gruppe in HA prüfen. Kein neuer Regelentwurf.':
      ['rule_unavailable','read_unavailable'].includes(cause)?'HA konnte den aktuellen Stand nicht liefern. Prüfe die Regel erneut.':
      cause==='expired'?'Die Vorschau ist abgelaufen oder nicht mehr aktuell. Prüfe die Regel erneut.':
      cause==='rule_receipt_mismatch'?'Der frühere lokale Beleg passt nicht zu diesem Entwurf. Prüfe die Automationen in HA. Es wird nichts überschrieben.':
      cause==='rule_exists'?'Diese Kombination aus Zone, Auslöser und Ziel ist bereits vergeben. Prüfe den vorhandenen Pfad in HA; nicht erneut anlegen.':
      cause==='invalid_request'&&pair?.value===freezeClock?'Erst die aktuellen Zeiten übernehmen. Andere Änderungen danach getrennt prüfen.':
      cause==='selection_expired'&&targetGuard?'Lichtzielauswahl oder Regelbindung geändert. Die Zone neu laden und die Einzellichter erneut prüfen.':
      cause==='selection_expired'&&pair?.value?'Zeithelfer oder Regelbindung geändert. Die Zone neu laden und beide Quellen prüfen.':
      cause==='fixed_time_shift'?'Feste Uhrzeiten werden nicht direkt verschoben. Zusätzliche feste Grenzen einer Farbregel bleiben erhalten. Nur ein bereits gebundenes Paar dieser Regel kann separat verschoben werden.':
      cause==='invalid_clock'?'Zwei gültige, unterschiedliche Zeithelfer für eine einfache Licht-Einschaltregel auswählen. Kein paralleles Skript; Farbvorwahl nur mit eindeutigem einzelnem Lichtziel und Handsperre.':
      cause==='invalid_color'?'Farbziel, Kelvin-Grenzen, Zeitanker, freie Handsperre und Lichtzweig prüfen. Es wird keine farblose Regel gespeichert.':
      cause==='invalid'?'Prüfe Ziel, Minuten, Lux und das Zeitfenster. Beide Uhrzeiten angeben oder beide leer lassen.':
      'Die Regel konnte nicht bestätigt werden. Aktualisiere die Zone und prüfe das Ziel.';
  }
  async function review(){
    if(saving||!current())return;
    invalidate();
    const n=seq;
    try{
      const data=input();
      if(data.helpers?.threshold){
        const lux=zone.input.scopeAliasInput.preparation.registry_member_links.find(l=>l.entity_id===data.lux)?.stock_member;
        if(lux?.unit!=='lx'||!Number.isFinite(lux.numeric)||lux.numeric<0){
          note.textContent='Für die verknüpfte Luxgrenze fehlt der aktuelle Messwert. Aktualisiere die Zone. Ein hypothetisches Beispiel ist weiterhin möglich.';
          return;
        }
      }
      note.textContent='Zuordnung wird geprüft …';
      const reply=await ask('rule-preview',data,AbortSignal.timeout(35000));
      if(!valid(n)||JSON.stringify(input())!==JSON.stringify(data))return;
      if(reply.status!=='rule_preview'||!reply.ticket)throw Error('invalid');
      if(reply.editing!==data.edit?.entity_id)throw Error('expired');
      if(data.replace_light_target){
        const old=reply.replace_light_target;
        const checked=replacementRefs(zone,data.target,reply.light_targets,old);
        // No legacy or partial echo, no recreation; this is the same rule.
        const actions=reply.definition?.actions,command=actions?.[0];
        const action=data.music_script?command?.parallel?.[0]?.sequence?.[0]:command;
        if(!checked||JSON.stringify(checked)!==JSON.stringify(data.replace_light_target)||
           reply.recreate!==false||!Array.isArray(actions)||actions.length!==1||
           action?.action!==data.action||action.target?.entity_id!==data.target||
           (data.music_script&&(!Array.isArray(command.parallel)||command.parallel.length!==2||
             command.parallel.some(b=>!Array.isArray(b?.sequence)||b.sequence.length!==1)||
             command.parallel[1].sequence[0]?.action!=='script.turn_on'||
             command.parallel[1].sequence[0]?.target?.entity_id!==data.music_script)))throw Error('expired');
      }else if(Object.hasOwn(reply,'replace_light_target'))throw Error('expired');
      if(data.freeze_time_helpers){
        const window=data.time_window,conditions=reply.definition?.conditions,final=conditions?.at?.(-1);
        if(!data.edit||reply.editing!==data.edit.entity_id||reply.recreate!==false||reply.time_helpers||
           Object.hasOwn(reply,'time_offset_minutes')||Object.hasOwn(reply,'effective_time_values')||
           !Array.isArray(conditions)||conditions.length!==(data.lux?2:1)||final?.condition!=='time'||
           Object.keys(final).length!==3||['after','before'].some(k=>reply.freeze_time_helpers?.[k]!==data.freeze_time_helpers[k]||
             final[k]!==window[k]+':00'||reply.time_values?.[k]!==window[k]))throw Error('expired');
      }else if(reply.freeze_time_helpers)throw Error('expired');
      else if(data.time_helpers){
        const w=clockValues(zone,data.time_helpers),conditions=reply.definition?.conditions;
        const i=data.lux?1:0,combined=[2,3].includes(data.recipe_version);
        const offset=data.time_offset_minutes??0,effective=effectiveClock(w,offset),gate=conditions?.[i+1];
        const key=clockGuardKey(data.time_helpers,conditions?.[i]);
        if(!effective||!Array.isArray(conditions)||!key||
           conditions.length!==i+2+Number(!!data.time_window)+Number(combined)||
           ['after','before'].some(k=>reply.time_helpers?.[k]!==data.time_helpers[k]||reply.time_values?.[k]!==w[k]))throw Error('expired');
        if(data.time_window){
          const fixed=conditions[i+2];
          if(!combined||fixed?.condition!=='time'||Object.keys(fixed).length!==3||
             ['after','before'].some(k=>fixed[k]!==data.time_window[k]+':00'))throw Error('expired');
        }
        if(combined){
          const guard=conditions.at(-1),expected=colorGuardForPreview(data.target,data.color_temperature);
          if(!expected||guard?.condition!=='template'||Object.keys(guard).length!==2||guard.value_template!==expected)
            throw Error('expired');
        }
        if(Object.hasOwn(data,'time_offset_minutes')){
          if(reply.time_offset_minutes!==offset||['after','before'].some(k=>reply.effective_time_values?.[k]!==effective[k]))throw Error('expired');
        }else if(Object.hasOwn(reply,'time_offset_minutes')||Object.hasOwn(reply,'effective_time_values'))throw Error('expired');
        if(offset){
          if(gate?.condition!=='template'||Object.keys(gate).length!==2||
             gate.value_template!==shiftTemplateForPreview(data.time_helpers,offset,gate,key))throw Error('expired');
        }else if(gate?.condition!=='time'||Object.keys(gate).length!==3||['after','before'].some(k=>gate[k]!==data.time_helpers[k]))throw Error('expired');
      }else if(reply.time_helpers||reply.time_values||Object.hasOwn(reply,'time_offset_minutes')||
                Object.hasOwn(reply,'effective_time_values'))throw Error('expired');
      if([2,3].includes(data.recipe_version)){
        const version=data.recipe_version,c=reply.color_temperature,action=reply.definition?.actions?.[0];
        if(reply.recipe_version!==version||!validKelvinRecipe(c,version)||
           !Object.entries(data.color_temperature).every(([k,v])=>JSON.stringify(c[k])===JSON.stringify(v))||
           reply.definition?.actions?.length!==1||action?.action!=='light.turn_on'||
           action?.target?.entity_id!==data.target||
           action?.data?.color_temp_kelvin!==(version===2?c.kelvin:clockTemplateForPreview(c)))
          throw Error('invalid_color');
      }else if(Object.hasOwn(reply,'recipe_version')||Object.hasOwn(reply,'color_temperature'))throw Error('invalid_color');
      if(Object.entries(data.helpers??{}).some(([role,id])=>
        reply.helper_values?.[role]!==choices[role].get(id)?.value))throw Error('expired');
      if(data.light_targets){
        const confirmed=Array.isArray(reply.light_targets)?selectedLightRefs(zone,data.target,reply.light_targets):null;
        const expected=data.light_targets.map(r=>r.entity_id);
        if(!confirmed||JSON.stringify(confirmed)!==JSON.stringify(data.light_targets)||
           reply.target_review&&(reply.target_review.kind!=='group'||JSON.stringify(reply.target_review.members)!==JSON.stringify(expected))||
           !reply.target_review&&(expected.length!==1||expected[0]!==data.target))throw Error('expired');
      }else if(reply.light_targets)throw Error('expired');
      const recreate=reply.recreate===true;
      ticket={id:reply.ticket,data:JSON.stringify(data),recreate};
      consent.textContent=recreate?
        'Ich habe HA geprüft und möchte diese frühere Regel erneut anlegen und aktivieren.':
        data.time_offset_minutes?'Ich möchte diese Lichtregel mit '+data.time_offset_minutes+' Minuten Versatz anlegen. Beim Abruf wirksam: ab '+
          reply.effective_time_values.after+' bis vor '+reply.effective_time_values.before+' Uhr. Bestehende Ruhezeiten und konkurrierende Regeln habe ich geprüft.':
        'Ich habe das Ziel und mögliche Überschneidungen mit bestehenden Regeln geprüft.';
      save.textContent=recreate?'In HA erneut anlegen und aktivieren':'In HA anlegen und aktivieren';
      note.textContent=(recreate?'Diese Regel wurde bereits gespeichert. HA meldet sie nicht mehr. Prüfe vor der Neuanlage, ob sie unter anderem Namen vorhanden ist. ':'')+
        'Vorschau · '+reply.legacy_count+' bestehende Zonenregeln. Andere Automationen können dasselbe Ziel steuern. '+
        'HA legt diese Regel aktiv an und vergibt das Zonenlabel. Der Auslöser gilt erst beim nächsten Wechsel. '+
        'Laufende Wartezeiten können bei Neustart oder Neuladen verloren gehen.';
      const parameters=r=>describe(r,'duration',r.minutes+' Min.')+' · '+
        (r.lux?r.lux+' < '+describe(r,'threshold',r.below+' lx'):'ohne Luxgrenze')+
        (r.helpers?.brightness?'\nHelligkeit · '+describe(r,'brightness'):'')+
        (r.time_window||r.time_helpers?'\n'+clockText(zone,r):'')+
        (r.music_script?'\nGekoppelt parallel · script.turn_on · '+r.music_script+' · dieselbe Auslösewartezeit und Lux-/Zeitbedingungen':'')+
        ([2,3].includes(r.recipe_version)?'\nRezept '+r.recipe_version+' · '+
          (r.recipe_version===2?r.color_temperature.kelvin+' K':clockColorText(r.color_temperature))+
          ' im selben Einschaltbefehl · Handsperre '+r.color_temperature.manual_guard+
          ' nur Aus · Licht muss Aus sein · geprüfte native Grenzen '+r.color_temperature.min_kelvin+'–'+r.color_temperature.max_kelvin+' K'+
          (r.time_helpers?' · Zeitfenster/absoluter Schutz und Farbkurve getrennt; keine Verschiebung der Farbtemperaturkurve.':''):'');
      pre.textContent=reply.definition.alias+'\n'+(data.presence_source??zone.scope.anchor)+' · '+when.selectedOptions[0].textContent+
        '\n'+parameters(data)+'\n→ '+data.action+' · '+data.target+'\nZonenlabel · '+data.label_id;
      if(reply.target_review){
        pre.textContent+='\nBekannte lokale Ziele ('+reply.target_review.kind+') · '+
          (Array.isArray(reply.target_review.members)?reply.target_review.members.join(' · '):'unbekannt')+
          '\nGespeicherte Zielzuordnung geprüft. Zustand, Helligkeit, Farbe und Folgeaktionen können abweichen; keine vollständige Wirkungsprüfung.';
        if(reply.target_review.kind==='scene')pre.textContent+=' Original-Szene vor Übernahme prüfen.';
      }
      if(editing){
        const old=editing.recipe;
        pre.textContent='Bisher · '+parameters(old)+' · '+old.action+'\nEntwurf · '+pre.textContent;
        consent.textContent=data.replace_light_target?
          'Ich möchte nur das Lichtziel dieser eigenen Regel ändern: '+data.replace_light_target.entity_id+' → '+data.target+
          '. Andere Optionen und native Gruppen bleiben unverändert; die bisherigen und neuen Einzelziele habe ich geprüft.':
          data.freeze_time_helpers?
          'Ich möchte nur für diese Regel die Zeitvererbung beenden: ab '+data.time_window.after+' bis vor '+data.time_window.before+
          ' Uhr fest, auch wenn ein Helfer später ausfällt. Die Helfer selbst bleiben unverändert.':
          Object.hasOwn(data,'time_offset_minutes')&&data.time_offset_minutes!==(old.time_offset_minutes??0)?
          'Ich möchte nur den Zeitversatz dieser eigenen Lichtregel auf '+data.time_offset_minutes+
            ' Minuten ändern (beim Abruf: ab '+reply.effective_time_values.after+' bis vor '+reply.effective_time_values.before+
            ' Uhr). Die Zeithelfer und anderen Regeln bleiben unverändert; mögliche Überschneidungen mit Ruhezeiten habe ich geprüft.':
          'Ich möchte nur diese eigene Regel in Home Assistant ändern.';
        save.textContent=data.replace_light_target?'Nur Lichtziel in HA ersetzen':data.freeze_time_helpers?'Feste Zeiten in HA speichern':'Änderung in HA speichern';
        note.textContent='Änderung an '+editing.row.entity_id+'. Nicht gleichzeitig in HA bearbeiten. Beim Neuladen können Wartezeiten enden.';
      }
      if(data.light_targets)pre.textContent+='\nAuswahl geprüft · '+data.light_targets.map(r=>r.entity_id).join(' · ');
      if(data.replace_light_target){
        pre.textContent+='\nBisheriges Ziel · '+data.replace_light_target.entity_id+' · '+data.replace_light_target.light_targets.map(r=>r.entity_id).join(' · ')+
          '\nNeues Ziel · '+data.target+' · '+data.light_targets.map(r=>r.entity_id).join(' · ')+
          '\nNur Zielwechsel. Dieselbe Regel; alle anderen Optionen und Gruppen unverändert.';
        pre.setAttribute('style','max-height:none');
      }
      if(data.time_helpers&&[2,3].includes(data.recipe_version)){
        // Unlike a simple preview, both guards and the independent color parameters
        // must be readable in page flow before the confirmation (no nested 14rem scroller).
        pre.setAttribute('style','max-height:none');
        consent.textContent+=' Beide Zeitbedingungen (wenn ein fester Rahmen gesetzt ist) und die Farbvorwahl mit Handsperre habe ich geprüft.';
        note.textContent+=' Zeitfenster, fester Zeitrahmen (falls gesetzt) und Farb-/Handschutz müssen gemeinsam passen. Farbkurve weiterhin nach echter HA-Ortszeit. Ein Einschaltbefehl, keine zweite Regel.';
      }
      note.textContent+=' Die geladenen HA-Automationsrevisionen werden bei der Bestätigung erneut geprüft; keine Garantie, dass andere Regeln konfliktfrei sind.'+ruleHint(zone,data);
      save.hidden=confirmed.hidden=false;
    }catch(error){if(valid(n))note.textContent=failure(error);}
  }
  async function create(){
    if(saving||!valid(seq)||!accept.checked||!ticket)return;
    try{if(ticket.data!==JSON.stringify(input())){invalidate();return;}}catch(error){invalidate();note.textContent=failure(error);return;}
    const request={ticket:ticket.id};
    if(ticket.recreate)request.recreate=true;
    if(editing)request.edit=true;
    ticket=null;saving=save.disabled=fields.disabled=check.disabled=accept.disabled=true;
    note.textContent=editing?'HA verarbeitet die Änderung …':'HA verarbeitet die neue Automation …';
    const uncertain=editing?'Änderung nicht bestätigt; eine neue oder alte Steuerung kann bereits aktiv sein. Bitte zuerst die gespeicherte Regel in HA prüfen. Keine Wiederholung.':'Anlage oder Zuordnung unklar; der gespeicherte Pfad kann bereits aktiv sein. Prüfe zuerst die Automationen in HA. Keine Wiederholung.';
    let result;
    try{
      result=await ask('rule-create',request,AbortSignal.timeout(65000));
    }catch(error){
      if(!current()||!save.isConnected)return;
      // Only explicit refusals before the HA write allow another manual preview.
      if(['rule_exists','rule_receipt_mismatch','selection_expired','owner_required','expired',
          'unlisted','rule_unavailable','read_unavailable','invalid_request','admin_required','room_pilot_read_only','rule_area_unresolved','rule_target_conflict','rule_target_review_required','rule_options_review_required','scene_target_review_required'].includes(error.message)){
        saving=check.disabled=accept.disabled=false;fields.disabled=!!targetGuard?.replace;
        invalidate();
        note.textContent=failure(error);
      }else note.textContent=uncertain;
      return;
    }
    if(!current()||!save.isConnected)return;
    if(editing&&result?.status==='rule_updated'&&result.entity_id===editing.row.entity_id){
      notice.textContent='HA hat die geänderte Definition bestätigt · '+result.entity_id+'. Prüfe den aktuellen Zustand.';
      refresh();return;
    }
    if(!editing&&result?.status==='rule_created'){
      notice.textContent='In Home Assistant angelegt und der Zone zugeordnet · '+result.entity_id+
        '. Prüfe den gemeldeten Schalterstand in „Eigene Regeln“.';
      refresh();return;
    }
    note.textContent=result?.status==='rule_saved_unverified'?
      'Speicherung in HA gemeldet, Regelbindung oder Zielprüfung nicht bestätigt. Der Pfad kann bereits aktiv sein. Bitte Originalregel und Ziele prüfen. Nicht erneut anlegen · '+result.rule_id:uncertain;
  }
  // Shared one-refresh receipt. Neither a success message nor a matching
  // display name can substitute for the new registry member in the next view.
  function createdReturn(role,context){
    const n=seq;
    return created=>{
      if(!current()||saving||n!==seq||created?.status!=='helper_created'||created.kind!==role||
         !/^input_number\.[a-z0-9_]+$/.test(created.entity_id)||!/^registry:[a-f0-9]{32}$/.test(created.member_id)||
         zone.input.deviceContent.entity_metadata.some(r=>r.entity_id===created.entity_id||r.member_id===created.member_id))return;
      return {...context,role,id:created.entity_id,member:created.member_id};
    };
  }
  function returnedHelper({role,id,member}){
    const helper=draftMember(zone,id),limits=zone.limits?.get(helper);
    const [,min,max]=helperRoles[role]??[];
    if(choices[role]?.has(id)&&helper?.member_id===member&&
       limits?.min===min&&limits?.max===max&&limits?.step===1)return helper;
  }
  // A fixed step is not an editable draft. Re-read its exact revision,
  // parameter and local registry identities before showing either shortcut.
  function fixedContext(rule,role){
    const item=rule?.program;
    if(!item||!rules.includes(item)||!rule.revision||rule.revision!==item.revision||
       !['offer','present'].includes(helperAvailability(zone,role,rule,choices)))return;
    const entries=item.parameters.filter(p=>p.role===role);
    const field=entries[0];
    if(entries.length!==1||field.helper||!Number.isSafeInteger(field.value))return;
    const key=draftKey(zone,view,{edit:{entity_id:rule.id}});
    if(key)return {key:JSON.stringify([key,rule.id,rule.revision,field.node,field.entity,field.value]),field};
  }
  function fixedHandoff(rule,role){
    if(!current()||helperAvailability(zone,role,rule,choices)!=='offer')return;
    const origin=fixedContext(rule,role);
    if(origin)return createdReturn(role,{fixed:rule.id,key:origin.key});
  }
  function fixedReturn(receipt,localRules){
    if(!current()||!receipt?.fixed)return;
    const matches=localRules.filter(r=>r.id===receipt.fixed);
    if(matches.length!==1)return;
    const rule=matches[0],context=fixedContext(rule,receipt.role);
    if(!context||receipt.key!==context.key)return;
    const helper=returnedHelper(receipt);
    if(helper&&!rule.refs.includes(helper))return {rule,helper,field:context.field};
  }
  function handoff(role){
    if(targetGuard?.replace)return;
    let data;
    try{data=input();}catch{return;}
    const key=draftKey(zone,view,data);
    if(!key)return;
    delete data.ref;
    return createdReturn(role,{data,key});
  }
  function offerDraft(host,draft){
    if(!draft||returnButton||Object.hasOwn(draft.data??{},'replace_light_target'))return;
    const {key,data,role,id}=draft;
    const matches=data.edit?owned.filter(p=>p.row.entity_id===data.edit.entity_id):[];
    const item=matches[0]??null;
    const ready=()=>{
      if(!current()||dirty||editing||saving||panel.open||!key||key!==draftKey(zone,view,data)||
         !returnedHelper(draft)||
         (data.edit&&(matches.length!==1||!canEdit(item)||!item.revision||item.revision!==data.edit.revision)))return false;
      try{ruleInput(zone,null,data);return true;}catch{return false;}
    };
    if(!ready())return;
    returnButton=button(host,'Entwurf fortsetzen',()=>{
      if(returnButton.hidden||!returnButton.isConnected||!ready())return;
      if(open(item,null,null,data)){
        note.textContent='Entwurf wieder geöffnet. Prüfe die Werte und wähle den neuen Helfer bei Bedarf selbst aus.';
        controls[role].focus?.();
      }
    });
    returnHint=el(host,'small','Helfer angelegt · '+id+' · Noch nicht mit dem Entwurf verknüpft.');
    returnHint.className='ps-rule-return-hint';
  }
  function onHelpers(fn){
    if(requestHelper||typeof fn!=='function')return;
    requestHelper=fn;
    for(const [role,[unit,,,title]] of Object.entries(helperRoles)){
      if(helperAvailability(zone,role,null,choices)!=='offer')continue;
      const hint=button(offers,title+' als Helfer vorbereiten',()=>{
        if(!requestHelper||saving||!current()||targetGuard?.replace)return;
        invalidate();requestHelper(role,handoff(role));
      });
      hint.title='Kein passender Zahlenhelfer mit Einheit '+unit+' für diese Zone gemeldet';
      hints.push({hint,role});
    }
    updateOffers();
  }
  return {open,openModule,openTargetSet,openRetarget,canRetarget,canEdit,readings,offerDraft,fixedHandoff,fixedReturn,canLeave:()=>!saving&&(!dirty||doc.defaultView?.confirm?.('Den ungespeicherten Regelentwurf beim Zonenwechsel verwerfen?')===true),onSimulation:fn=>{projection=fn;},onHelpers,onModules};
}
