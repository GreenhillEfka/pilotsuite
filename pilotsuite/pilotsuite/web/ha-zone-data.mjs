// Read-only handoff. Use one server-supplied, user-scoped Home Assistant snapshot.
// Registry data outside the declared group and arbitrary state attributes
// are deliberately dropped before the presentation is given any input.
import {cardLabels} from './ha-member.mjs';
import {mediaOptions} from './ha-profile.mjs';
import {prepareStockScopeAliases} from './stock-scope-aliases.mjs';

const text=x=>typeof x==='string' && x.trim()===x && x.length>0;
const domains=new Set(['binary_sensor','sensor','light','switch','media_player','climate',
  'fan','cover','input_boolean','input_number','number','select','input_select',
  'timer','automation','scene','script','camera','humidifier','vacuum']);
const domain=eid=>eid.split('.')[0];
const liveBinary=new Set(['switch','fan','input_boolean','binary_sensor','script']);
const liveMedia=new Set(['on','off','idle','playing','paused','buffering','standby']);
function index(rows,key){
  const found=new Map();
  if(!Array.isArray(rows))throw new Error('HA_LIST_MISSING');
  for(const row of rows){
    if(!text(row?.[key])||found.has(row[key]))throw new Error('HA_IDENTITY_UNCLEAR');
    found.set(row[key],row);
  }
  return found;
}
function reading(s){
  const a=s.attributes;
  if(!text(s.state)||!a||typeof a!=='object'||Array.isArray(a)||
    ['restored','assumed_state'].some(k=>Object.hasOwn(a,k)&&a[k]!==false))return {};
  const out={state:s.state};
  if(['unknown','unavailable'].includes(s.state))return out;
  if(text(a.unit_of_measurement))out.unit=a.unit_of_measurement;
  if(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s.state)){
    const n=Number(s.state);
    if(Number.isFinite(n)&&(n!==0||!/[1-9]/.test(s.state.split(/[eE]/)[0])))out.numeric=n;
  }
  if(s.entity_id.startsWith('light.')&&s.state==='on'&&Number.isInteger(a.brightness)&&
    a.brightness>=0&&a.brightness<=255)
    out.brightnessPct=a.brightness===0?0:Math.max(1,Math.round(a.brightness*100/255));
  return out;
}
// Card-only text from this member's own validated state. Keep the strict
// snapshot, analysis and history contracts free of playback and climate data.
const modes={heat:'Heizen',cool:'Kühlen',heat_cool:'Heizen/Kühlen',auto:'Automatik',dry:'Entfeuchten',fan_only:'Lüften'};
const activities={heating:'Heizt',cooling:'Kühlt',drying:'Entfeuchtet',fan:'Lüftet',
  defrosting:'Taut ab',preheating:'Heizt vor',idle:'Wartet',off:'Aus'};
const playback={playing:'Wiedergabe',paused:'Pausiert',buffering:'Lädt'};
const decimal=new Intl.NumberFormat('de-DE',{maximumSignificantDigits:15});
// HA publishes idle after both expiry and cancellation. The last transition
// is a timer fact only. Keep an active deadline in HA's supplied offset.
function timerEnd(end){
  const match=typeof end==='string'&&/^(\d{4})-(\d\d)-(\d\d)T((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?)(Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.exec(end);
  if(!match)return null;
  const [,year,month,day,time,offset]=match;
  const date=new Date(end.slice(0,10)+'T00:00:00Z');
  if(year==='0000'||!Number.isFinite(date.getTime())||date.getUTCDate()!==Number(day))return null;
  return {year,month,day,time,offset};
}

function timerReading(state,{remaining,finishes_at:end,last_transition:transition}){
  if(state==='active'){
    const status='Aktiv gemeldet',deadline=timerEnd(end);
    if(!deadline)return status;
    const {year,month,day,time,offset}=deadline;
    const zone=offset==='Z'||offset==='+00:00'?'UTC':'UTC'+offset;
    return status+' · Geplantes Ende '+day+'.'+month+'.'+year+' '+time+' '+zone;
  }
  if(state==='paused')return end==null&&typeof remaining==='string'&&/^\d{1,11}:[0-5]\d:[0-5]\d$/.test(remaining)?
    'Pausiert · Restzeit '+remaining:'Pausiert';
  if(state==='idle'){
    if(end==null&&remaining==null){
      if(transition==='finished')return 'Inaktiv · Zuletzt beendet';
      if(transition==='cancelled')return 'Inaktiv · Zuletzt abgebrochen';
    }
    return 'Inaktiv';
  }
  return 'Timerstatus unklar';
}

// Match the source-name contract for both initial attributes and live reports.
const sourceName=value=>text(value)&&/^[\p{L}\p{N}_ &()'+–’-]{1,160}$/u.test(value)&&/[\p{L}\p{N}]/u.test(value);

function setIdleMinutes(minutesByRow,row,state,attrs){
  minutesByRow.delete(row);
  if(state!=='idle'||attrs?.remaining!=null||attrs?.finishes_at!=null)return;
  const parts=typeof attrs?.duration==='string'&&/^(\d{1,11}):([0-5]\d):00$/.exec(attrs.duration);
  const minutes=parts&&Number(parts[1])*60+Number(parts[2]);
  if(minutes>0)minutesByRow.set(row,minutes);
}

function acceptsTimer(s){
  const fields={active:['finishes_at'],paused:['remaining'],idle:['duration','last_transition'],
    unknown:[],unavailable:[]};
  const a=s.attributes;
  if(Object.keys(s).length!==6||metricStamp(s.last_updated)===null||!Object.hasOwn(fields,s.state)||
    !Object.keys(a).every(k=>fields[s.state].includes(k)))return false;
  if('duration' in a&&!(typeof a.duration==='string'&&/^\d{1,11}:[0-5]\d:00$/.test(a.duration)))return false;
  if('last_transition' in a&&!['finished','cancelled'].includes(a.last_transition))return false;
  if('remaining' in a&&!(typeof a.remaining==='string'&&/^\d{1,11}:[0-5]\d:[0-5]\d$/.test(a.remaining)))return false;
  return !('finishes_at' in a)||timerEnd(a.finishes_at)!==null;
}

function cardReading(kind,state,a){
  if(kind==='timer'&&state&&!['unknown','unavailable'].includes(state))return timerReading(state,a);
  if(kind==='media_player'&&Object.hasOwn(playback,state)){
    const parts=[playback[state]];
    for(const [key,title] of [['media_title','Titel'],['source','Quelle'],['sound_mode','Klangmodus']]){
      const value=a[key];
      if(key==='source'&&!sourceName(value))continue;
      if(typeof value==='string'&&value.trim()&&value.length<=160&&!/[\x00-\x1f\x7f]/.test(value))
        parts.push(title+' '+value.trim());
    }
    const level=a.volume_level;
    if(Number.isFinite(level)&&level>=0&&level<=1)
      parts.push('Lautstärke '+decimal.format(level*100)+' %');
    if(typeof a.is_volume_muted==='boolean')parts.push(a.is_volume_muted?'Stummgeschaltet':'Stummschaltung aus');
    return parts.join(' · ');
  }
  if(kind==='climate'&&Object.hasOwn(modes,state)){
    const parts=['Modus '+modes[state]],unit=a.temperature_unit;
    if(typeof a.hvac_action==='string'&&Object.hasOwn(activities,a.hvac_action))
      parts.push('Aktivität '+activities[a.hvac_action]);
    if((unit==='°C'||unit==='°F')&&(!Object.hasOwn(a,'unit_of_measurement')||a.unit_of_measurement===unit)){
      const valid=t=>Number.isFinite(t)&&t>=(unit==='°C'?-273.15:-459.67);
      const {current_temperature:actual,temperature:target,target_temp_low:low,target_temp_high:high}=a;
      if(valid(actual))parts.push('Ist '+decimal.format(actual)+' '+unit);
      if(low!=null||high!=null){
        if(valid(low)&&valid(high)&&low<=high)parts.push('Soll '+decimal.format(low)+'–'+decimal.format(high)+' '+unit);
      }else if(valid(target))parts.push('Soll '+decimal.format(target)+' '+unit);
    }
    return parts.join(' · ');
  }
}

// Sensor metadata belongs to the native binding even when there is no value.
// Do not attach that unit to an unknown observation or convert between units.
function validMetric(kind,unit,sample){
  const n=sample.numeric,missing=['unknown','unavailable'].includes(sample.state);
  if(!missing&&(!Number.isFinite(n)||sample.unit!==unit))return false;
  if(kind==='temperature')return unit==='°C'?missing||n>=-273.15:unit==='°F'&&(missing||n>=-459.67);
  if(kind==='humidity')return unit==='%'&&(missing||n>=0&&n<=100);
  return kind==='illuminance'&&unit==='lx'&&(missing||n>=0);
}
function metricStamp(value){
  const stamp=readingStamp(value);
  // Date.parse silently rolls 30 February or 24:00 into a different day.
  if(stamp===null||value.startsWith('0000-')||value.slice(11,13)==='24')return null;
  if(value.slice(8,10)<='28')return stamp;
  const day=value.slice(0,10);
  return new Date(day+'T00:00:00Z').toISOString().startsWith(day)?stamp:null;
}
function metricBinding(e,s,device,value,preparation){
  const {device_class:kind,unit_of_measurement:unit}=s.attributes;
  const name=s.attributes.friendly_name;
  if((e.device_id!=null&&(!device||e.device_id.length>192))||Object.hasOwn(s.attributes,'entity_id')||
     (name!=null&&(typeof name!=='string'||name.length>256))||
     [e.platform,e.value_origin].some(p=>p==='group'||p==='min_max')||
     [e.device_class,e.original_device_class].some(c=>c!=null&&c!==kind)||
     !validMetric(kind,unit,value))return null;
  const updated=metricStamp(s.last_updated),reported=Object.hasOwn(s,'last_reported')?metricStamp(s.last_reported):updated;
  if(updated===null||reported===null)return null;
  return {metric:kind,unit,stamp:Math.max(updated,reported),preparation};
}

// Keep these facts out of transport controls, history and the strict member
// shape. A player reports only its own track, never that of its coordinator.
function playerReport(s){
  const raw=s.media_info;
  if(!Object.hasOwn(playback,s.state)||!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const info={};
  if(sourceName(raw.source))info.source=raw.source;
  for(const key of ['title','artist']){
    const v=raw[key];
    if(text(v)&&v.length<=160&&!/[\x00-\x1f\x7f-\x9f]|:\/\/|^(?:x-rincon|spotify|data|file):/i.test(v))info[key]=v;
  }
  if(typeof raw.previous==='boolean'&&typeof raw.next==='boolean'){
    info.previous=raw.previous;info.next=raw.next;
  }
  if(Object.hasOwn(raw,'members')){
    const ids=raw.members;
    const v=raw.volume_level;
    if(Number.isFinite(v)&&v>=0&&v<=1)info.volume_level=v;
    info.members=Array.isArray(ids)&&ids.length>0&&ids.length<=32&&new Set(ids).size===ids.length&&
      ids.every(m=>typeof m==='string'&&/^registry:[a-f0-9]{32}$/.test(m))?ids.slice():null;
  }
  return Object.keys(info).length?info:null;
}

function refreshPlayerCards(zones){
  const players=new Map(),claims=new Map(),reports=[];
  for(const zone of zones){
    for(const [id,binding] of zone.liveReports??[]){
      const {row,player}=binding;
      if(row.domain!=='media_player')continue;
      zone.mediaInfo.delete(id);
      if(!player||row.snapshot_id!==zone.scope.snapshot_id||row.member_id!==id||
         zone.deviceLinks.get(binding.link)?.row!==row)continue;
      const {members,...info}=player;
      // The server issues a members field only for Sonos. Keep that restriction
      // across a missing group report, never the last group or track.
      if(members!==undefined)binding.speaker=true;
      const prior=players.get(id);
      if(!players.has(id))players.set(id,{members,row});
      else if(prior&&(prior.row.entity_id!==row.entity_id||prior.row.device_id!==row.device_id||
              JSON.stringify(prior.members)!==JSON.stringify(members)))players.set(id,null);
      reports.push({zone,binding,id,members,info});
      for(const target of members??[]){
        if(!claims.has(target))claims.set(target,new Set());
        claims.get(target).add(id);
      }
    }
  }
  for(const {zone,binding,id,members,info} of reports){
    const ids=new Set(members);
    // All listed, admitted speakers must agree. A third player claiming a
    // conflicting group invalidates that relationship, even on another tab.
    const agreed=ids.has(id)&&members.every(m=>{
      const other=players.get(m)?.members;
      return other?.length===members.length&&other[0]===members[0]&&other.every(x=>ids.has(x))&&
        claims.get(m)?.size===members.length;
    });
    info.group=agreed?{members:members.slice(),coordinator:members[0]}:null;
    zone.mediaInfo.set(id,info);
    const parts=[binding.summary];
    if(info.artist)parts.push('Künstler '+info.artist);
    if(info.previous||info.next)parts.push('Unterstützt '+[info.previous&&'Zurück',info.next&&'Weiter'].filter(Boolean).join(' und '));
    if(agreed){
      const coordinator=players.get(members[0]).row;
      const groupRows=members.map(m=>players.get(m).row);
      const describe=r=>groupRows.some(o=>o!==r&&r.label===o.label)?r.label+' ('+r.entity_id+')':r.label;
      parts.push(members.length===1?'Einzeln gemeldet':'Gruppe '+members.length+' · Koordinator '+describe(coordinator)+
        ' · Mit '+groupRows.slice(1).map(describe).join(', '));
    }else if(members!==undefined)parts.push('Gruppe offen');
    zone.cardReadings.set(binding.row,parts.join(' · '));
  }
}

function observation(snapshot_id,row,s,values){
  const {state,unit,numeric,brightnessPct}=values;
  if(state===undefined)return null;
  const reported=s.last_reported??s.last_updated;
  return {snapshot_id,entity:{entity_id:row.entity_id,state,
    ...(unit===undefined?{}:{attributes:{unit_of_measurement:unit}})},
    ...(numeric===undefined?{}:{numeric}),...(brightnessPct===undefined?{}:{brightnessPct}),
    ...(text(reported)&&Number.isFinite(Date.parse(reported))?{reported_at:reported}:{})};
}

// An explicit, direct HA label is the sole inventory association. A configured
// reference never admits an extra member. All three views reuse the same graph.
// Only the editor's exact supported definition can be brought back as inputs.
// Keep HA's IDs and references. Translated titles are never parsed.
export function managedRecipe(detail,anchor,groups=[]){
  if(detail?.managed!==true||detail.partial!==false||!Array.isArray(detail.steps)||!Array.isArray(detail.edges))return null;
  const steps=detail.steps.slice(),trigger=steps[0],option={};
  if(trigger?.entity!==anchor){
    if(!groups.includes(trigger?.entity))return null;
    option.presence_source=trigger.entity;
  }
  const pos=steps[1]?.label==='numeric_state'?2:1,clock=steps[pos]?.label==='time'?steps[pos]:null;
  const fork=pos+(clock?1:0),parallel=steps[fork]?.label==='parallel';
  if(!clock&&!parallel)return simpleRecipe(detail,trigger?.entity,option);
  const empty=s=>s?.entity===null&&Array.isArray(s.references)&&!s.references.length&&!s.branch&&!Object.hasOwn(s,'helper');
  if(steps.length!==fork+(parallel?3:1)||detail.edges.length!==steps.length-1||
     !detail.edges.every((e,i)=>Array.isArray(e)&&e.length===2&&e[0]===(parallel&&i===fork+1?fork:i)&&e[1]===i+1))return null;
  if(clock){
    if(!empty(clock)||clock.kind!=='condition'||clock.after===clock.before||
       ![clock.after,clock.before].every(s=>typeof s==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d:00$/.test(s)))return null;
    option.time_window={after:clock.after.slice(0,5),before:clock.before.slice(0,5)};
  }
  let light=steps[fork];
  if(parallel){
    const script=steps[fork+2],branch=(s,i)=>s?.kind==='action'&&Array.isArray(s.branch)&&s.branch.length===1&&s.branch[0]==='Parallel '+i;
    if(!empty(steps[fork])||steps[fork].kind!=='action'||trigger?.to!=='on'||
       !branch(steps[fork+1],1)||steps[fork+1].label!=='light.turn_on'||!branch(script,2)||
       script.label!=='script.turn_on'||!/^script\.[a-z0-9_]+$/.test(script.entity)||Object.hasOwn(script,'helper')||
       !Array.isArray(script.references)||script.references.length!==1||script.references[0]!==script.entity)return null;
    option.music_script=script.entity;
    light={...steps[fork+1],branch:undefined};
  }
  const core=[...steps.slice(0,pos),light];
  return simpleRecipe({...detail,steps:core,edges:detail.edges.slice(0,pos)},trigger?.entity,option);
}

function simpleRecipe(detail,anchor,option){
  if(detail?.managed!==true||detail.partial!==false||!Array.isArray(detail.steps)||
     ![2,3].includes(detail.steps.length)||!Array.isArray(detail.edges)||
     detail.edges.length!==detail.steps.length-1||
     !detail.edges.every((pair,i)=>Array.isArray(pair)&&pair.length===2&&pair[0]===i&&pair[1]===i+1)||
     !detail.steps.every(s=>{
       if(!text(s?.entity)||!Array.isArray(s.references)||s.branch)return false;
       if(!Object.hasOwn(s,'helper'))return s.references.length===1&&s.references[0]===s.entity;
       return text(s.helper)&&/^input_number\.[a-z0-9_]+$/.test(s.helper)&&s.helper!==s.entity&&
         s.references.length===2&&s.references.includes(s.entity)&&s.references.includes(s.helper);
     }))return null;
  const trigger=detail.steps[0],condition=detail.steps.length===3?detail.steps[1]:null,action=detail.steps.at(-1);
  const when=trigger.from==='off'&&trigger.to==='on'?'entered':trigger.from==='on'&&trigger.to==='off'?'left':null;
  if(!when||trigger.kind!=='trigger'||trigger.label!=='state'||trigger.entity!==anchor||
    (trigger.helper?Object.hasOwn(trigger,'minutes'):
      !Number.isInteger(trigger.minutes)||trigger.minutes<0||trigger.minutes>1440)||
    (condition&&(condition.kind!=='condition'||condition.label!=='numeric_state'||
       (condition.helper?Object.hasOwn(condition,'below'):
         !Number.isInteger(condition.below)||condition.below<1||condition.below>200000)))||
    action.kind!=='action'||(action.helper&&action.label!=='light.turn_on')||
    !['light.turn_on','light.turn_off','scene.turn_on','script.turn_on'].includes(action.label)||
    domain(action.label)!==domain(action.entity))return null;
  const helpers={};
  if(trigger.helper)helpers.duration=trigger.helper;
  if(condition?.helper)helpers.threshold=condition.helper;
  if(action.helper)helpers.brightness=action.helper;
  if(new Set(Object.values(helpers)).size!==Object.keys(helpers).length)return null;
  return {...option,when,minutes:trigger.minutes??null,lux:condition?.entity??null,below:condition?.below??null,
    target:action.entity,action:action.label,...(Object.keys(helpers).length?{helpers}:{})};
}

export const helperRoles={duration:['min',0,1440,'Dauer'],threshold:['lx',1,200000,'Luxgrenze'],brightness:['%',1,100,'Helligkeit']};

// Do not infer settings from names, other rooms or a helper's current value.
function parameter(step,node,managed,anchor,local,links,aggregates,unreportedLux){
  const entity=step.entity,member=local.get(entity),primary=links.get(entity)?.stock_member;
  if(!step.references.includes(entity))return null;
  let role;
  if(step.kind==='trigger'&&step.label==='state'&&(entity===anchor||aggregates.get(member)?.kind==='presence'||
     member?.domain==='binary_sensor'&&['occupancy','presence','motion'].includes(member.device_class)))role='duration';
  else if(step.kind==='condition'&&step.label==='numeric_state'&&member?.domain==='sensor'&&
     member.device_class==='illuminance'&&(primary?.unit==='lx'||unreportedLux.has(entity)))role='threshold';
  else if(step.kind==='action'&&step.label==='light.turn_on'&&member?.domain==='light')role='brightness';
  if(!role||!managed&&step.declared?.role!==role)return null;
  const [unit,min,max,title]=helperRoles[role];
  const base={node,entity,role,title,unit};
  if(role==='threshold'&&unreportedLux.has(entity))base.sourceState=primary.state;
  const helper=managed?step.helper:step.declared.helper;
  const value=managed?(role==='duration'?step.minutes:role==='threshold'?step.below:undefined):step.declared.value;
  if(helper!==undefined){
    if(value!==undefined||step.references.length!==2||!step.references.includes(helper)||
      local.get(helper)?.domain!=='input_number'||!/^input_number\.[a-z0-9_]+$/.test(helper))return null;
    return {...base,helper};
  }
  if(step.references.length!==1||!Number.isSafeInteger(value)||value<min||value>max)return null;
  return {...base,value};
}

// Compare settings of this exact native rule only. A fixed parameter can be
// reviewed, but neither a replacement nor a helper is implied by its value.
export function standardReview(zone,program){
  const {scope,input,programs}=zone??{};
  const {row,graph,revision,parameters,references}=program??{};
  if(!scope||zone.incomplete||!program?.directLight||program.partial!==false||row?.domain!=='automation'||
     !graph||row.snapshot_id!==scope.snapshot_id||graph.rule_id!==row.entity_id||
     !/^[a-f0-9]{64}$/.test(revision)||program.startRevision!==revision||graph.rule_revision!==revision||
     !['zone_id','revision','snapshot_id'].every(k=>graph.scope?.[k]===scope[k])||
     !programs?.includes(program)||programs.filter(p=>p.row.entity_id===row.entity_id).length!==1||
     !input?.companions?.ruleInputs?.[0]?.rules?.includes(graph)||
     !Array.isArray(parameters)||!parameters.length||parameters.length>3)return null;
  const records=input.appRequests?.nativeInventoryRequests?.[0]?.records;
  const native=records?.filter(r=>r.native_id===row.entity_id);
  if(native?.length!==1||native[0].kind!=='automation'||native[0].native_revision!==revision)return null;
  const {nodes,edges}=graph;
  if(!Array.isArray(nodes)||!Array.isArray(edges)||edges.length!==nodes.length-1||
     nodes.some((n,i)=>n?.node_id!=='n'+i)||
     edges.some((e,i)=>e?.from_node_id!==nodes[i].node_id||e.to_node_id!==nodes[i+1].node_id))return null;
  const rows=input.deviceContent.entity_metadata;
  if(!rows.includes(row)||!Array.isArray(references)||
     references.some(r=>r.snapshot_id!==scope.snapshot_id||!rows.includes(r)))return null;
  const local=new Map(references.map(r=>[r.entity_id,r]));
  if(program.anchor)local.set(scope.anchor,input.scopeAliasInput.presenceAnchor.alias);
  const fixed=[],bound=[],roles=new Set(),helpers=new Set();
  for(const field of parameters){
    if(!field||!Object.hasOwn(helperRoles,field.role)||roles.has(field.role))return null;
    const {role,entity,helper,value}=field,[unit,min,max]=helperRoles[role];
    const node=nodes.find(n=>n.node_id===field.node),member=local.get(entity);
    if(!member||field.unit!==unit||node?.kind!==({duration:'trigger',threshold:'condition',brightness:'action'})[role]||
       node!==({duration:nodes[0],threshold:nodes[1],brightness:nodes.at(-1)})[role])return null;
    roles.add(role);
    if(Object.hasOwn(field,'helper')){
      const target=local.get(helper),ids=node.member_ids;
      if(Object.hasOwn(field,'value')||target?.domain!=='input_number'||target===member||helpers.has(helper)||
         !Array.isArray(ids)||ids.length!==2||!ids.includes(member.member_id)||!ids.includes(target.member_id))return null;
      helpers.add(helper);
      bound.push({...field});
    }else{
      if(!Number.isSafeInteger(value)||value<min||value>max||node.member_ids||node.member_id!==member.member_id)return null;
      fixed.push({...field});
    }
  }
  return {rule_id:graph.rule_id,rule_revision:revision,fixed,bound};
}

// One vocabulary on both sides of the HA label boundary. A role on a
// labelled helper needs the same input in the loaded, revision-bound rule.
const blueprintDomains=new Map([['nachlauf','timer'],['lux','sensor'],['lux_grenze_entitaet','input_number'],
  ['erlauben','input_boolean'],['sperre','input_boolean'],['maximalnachlauf','input_number']]);
function confirmedRoles(entries,inputs,refs,local,links){
  if(!Array.isArray(entries)||entries.length>blueprintDomains.size)return [];
  const result=[];
  for(const entry of entries){
    const {role,entity_id:id}=entry??{};
    const row=local.get(id),link=links.get(id);
    if(!row||!link||!refs.has(id)||blueprintDomains.get(role)!==row.domain||
       link.member_id!==row.member_id||inputs.indexOf(id)!==inputs.lastIndexOf(id)||
       entries.filter(other=>other?.role===role||other?.entity_id===id).length!==1)continue;
    const {unit}=link.stock_member;
    if(role==='lux'&&row.device_class!=='illuminance')continue;
    const expected=role==='lux'||role==='lux_grenze_entitaet'?'lx':role==='maximalnachlauf'?'min':undefined;
    if(unit!==expected)continue;
    result.push({role,row});
  }
  return result;
}

// A global controller can be identified by the server, but it is not
// a local speaker. Keep its input selectors separate from action targets.
function controllerIntent(step,scope,local){
  if(step.kind!=='action'||step.label!=='script'||step.entity!==null||
     step.media_source!=='SoundCloud'||step.media_via!=='controller'||
     !['ein','aus'].includes(step.media_intent))return null;
  const refs=step.references;
  if(!refs.length&&step.media_intent==='aus')return 'aus';
  if(refs.length!==2||!refs.some(id=>id===scope.anchor||local.get(id)?.domain==='binary_sensor')||
     !refs.some(id=>local.get(id)?.domain==='input_boolean'))return null;
  return step.media_intent;
}

// Calendar and solar checks are configuration, not an evaluation against
// the browser clock. Never display one valid half of an unresolved window.
function timeCaption(step){
  if(step.kind!=='condition'||step.references.length||step.entity!=null)return null;
  const solar=step.label==='sun',horizon=['sun.is_up','sun.is_set'].includes(step.label);
  if(!solar&&!horizon&&step.label!=='time')return null;
  const parts=[];
  for(const key of ['after','before']){
    const offset=key+'_offset';
    if(Object.hasOwn(step,offset)&&(!solar||!Object.hasOwn(step,key)))return null;
    if(!Object.hasOwn(step,key))continue;
    const bound=step[key];
    if(horizon||typeof bound!=='string')return null;
    if(solar){
      if(!['sunrise','sunset'].includes(bound))return null;
      let label=(key==='after'?'Nach ':'Vor ')+(bound==='sunrise'?'Sonnenaufgang':'Sonnenuntergang');
      if(Object.hasOwn(step,offset)){
        const delta=step[offset];
        if(typeof delta!=='string'||!/^[-+]?(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(delta))return null;
        label+=(delta.startsWith('-')?' −':' +')+delta.slice(-8);
      }
      parts.push(label);
    }else{
      if(!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(bound))return null;
      parts.push((key==='after'?'Ab ':'Vor ')+bound);
    }
  }
  if(horizon)return 'HA-Sonnenstand · Sonne '+(step.label==='sun.is_up'?'über':'unter')+' Horizont';
  return parts.length?(solar?'HA-Sonnenstand · ':'HA-Ortszeit · ')+parts.join(' · '):null;
}

const ruleStepLimit=192; // Per rule, as in ha_gateway.configured_flow.
function nativePrograms(scope,input,programs,aggregates,unreportedLux,liveReports){
  const {zone_id,revision,snapshot_id}=scope;
  const zone={zone_id,revision,snapshot_id},module_id='Automationen';
  const moduleScope={...zone,module_id};
  const rows=input.deviceContent.entity_metadata;
  const local=new Map(rows.map(x=>[x.entity_id,x]));
  const links=new Map(input.scopeAliasInput.preparation.registry_member_links.map(x=>[x.entity_id,x]));
  const records=[],associations=[],rule_links=[],rules=[],items=[];
  for(const row of rows){
    const {entity_id:native_id,domain:kind,label}=row;
    if(!['scene','automation','script'].includes(kind))continue;
    const {stock_member}=links.get(native_id);
    const state=stock_member.state??null;
    const detail=programs?.[native_id],refs=new Set(),parameters=[],roles=new Set(),moduleSteps=[];
    let partial=false,graph=null,anchor=false,blueprintRoles=[],excerpt='';
    const native={snapshot_id,kind,native_id,native_revision:null,label,aliases:[],
      reported_state:state,original_target:null};
    // Keep the same local script record for remounts. It has no rule graph.
    if(kind==='script'&&liveReports.has(row.member_id))liveReports.get(row.member_id).script=native;
    if(kind==='scene'){
      native.last_activation_at=typeof state==='string'&&/^\d{4}-\d\d-\d\dT/.test(state)&&
        Number.isFinite(Date.parse(state))?state:null;
      const listed=detail?.members;
      partial=!Array.isArray(listed)||detail.partial!==false;
      for(const eid of Array.isArray(listed)?listed:[]){
        if(local.has(eid))refs.add(eid);else partial=true;
      }
    }
    if(kind==='automation'){
      native.enabled=state==='on'?true:state==='off'?false:null;
      partial=true;
      const revisionKnown=/^[a-f0-9]{64}$/.test(detail?.revision);
      const inputs=detail?.blueprint_inputs;
      if(revisionKnown&&detail.managed!==true&&Array.isArray(inputs)&&inputs.length<=384){
        for(const eid of inputs){
          if(typeof eid!=='string'||!/^(binary_sensor|sensor|light|timer|input_number|input_boolean)\.[a-z0-9_]{1,192}$/.test(eid))continue;
          if(eid===scope.anchor){anchor=true;roles.add('presence');}
          else if(local.has(eid)){
            refs.add(eid);
            const m=local.get(eid);
            if(m.domain==='timer'||m.domain==='light')roles.add(m.domain);
            if(m.domain==='sensor'&&m.device_class==='illuminance')roles.add('lux');
            if(m.domain==='binary_sensor'&&['motion','occupancy','presence'].includes(m.device_class))roles.add('presence');
          }
        }
        blueprintRoles=confirmedRoles(detail.blueprint_roles,inputs,refs,local,links);
      }
      if(revisionKnown&&Array.isArray(detail.steps)&&
         detail.steps.length>0&&detail.steps.length<=ruleStepLimit&&Array.isArray(detail.edges)&&
         detail.steps.every(s=>['trigger','condition','action'].includes(s?.kind)&&text(s.label)&&Array.isArray(s.references))&&
         detail.edges.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(i=>Number.isSafeInteger(i)&&i>=0&&i<detail.steps.length))){
        partial=detail.partial!==false;
        const stepBranches=new Map();
        const nodes=detail.steps.map((step,i)=>{
          // Use only literal references for this step. The zone anchor is a
          // report-only alias, never a device, marker or module assignment.
          const members=[],intent=controllerIntent(step,scope,local);
          const indirect=step.kind==='action'&&(step.label==='script'||Object.hasOwn(step,'media_via'));
          if(indirect)partial=true;
          // Keep the admitted script visible, but do not turn an input into a player target.
          if(intent&&local.get(step.controller_entity)?.domain==='script')refs.add(step.controller_entity);
          for(const eid of new Set(indirect&&!intent?[]:step.references)){
            const member=local.get(eid);
            if(member){refs.add(eid);members.push(member);}
            else if(eid===scope.anchor){
              anchor=true;
              members.push({...input.scopeAliasInput.presenceAnchor.alias,label:'Zonenpräsenz'});
            }
            else partial=true;
          }
          // Module facets only describe references in this very graph. They
          // do not impose an execution order or create another automation.
          if(step.kind==='trigger'&&(step.entity===scope.anchor||members.some(m=>
              aggregates.get(m)?.kind==='presence'||m.domain==='binary_sensor'&&
              ['motion','occupancy','presence'].includes(m.device_class))))roles.add('presence');
          const caption=timeCaption(step);
          const timed=!!caption||step.kind==='condition'&&step.label==='time';
          if(timed)roles.add('time');
          for(const m of members){
            if(m.domain==='sensor'&&m.device_class==='illuminance')roles.add('lux');
            if(m.domain==='timer')roles.add('timer');
            if(step.kind==='action'&&['light','scene','script','media_player'].includes(m.domain)&&
                step.label.startsWith(m.domain+'.'))roles.add(m.domain);
          }
          const names=members.map(m=>m.label.normalize('NFC').trim().toLowerCase());
          const distinguish=new Set(names).size!==names.length;
          const ids=[];
          const wait=step.kind==='action'&&(step.label==='delay'||step.label==='wait_template');
          let dynamic=null;
          const control=step.kind==='action'&&step.entity==null&&!step.references.length&&
            ['parallel','if','choose'].includes(step.label);
          let label=caption??(control?({parallel:'Parallel',if:'Wenn-Abfrage',choose:'Auswahl'})[step.label]:step.label);
          // The same qualified indices supply the caption and the module links.
          // A configured alternative never says which trigger actually fired.
          const selector=step.kind==='condition'&&step.label==='trigger';
          const selected=selector&&!step.references.length&&Array.isArray(step.trigger_nodes)&&
            step.trigger_nodes.length<=i&&new Set(step.trigger_nodes).size===step.trigger_nodes.length&&
            step.trigger_nodes.every(n=>Number.isSafeInteger(n)&&n>=0&&n<i&&detail.steps[n].kind==='trigger')
            ?step.trigger_nodes.map(n=>'n'+n):[];
          if(selector){
            label='Auslöser prüfen · '+(selected.length?
              'Schritt '+step.trigger_nodes.map(n=>n+1).join(' oder '):'Zuordnung offen');
            if(!selected.length)partial=true;
          }
          // Event sources can have no entity at all. Retain the source type
          // only: no broker topic, payload, device or inferred operator.
          if(step.kind==='trigger'&&step.entity===null&&!step.references.length){
            if(step.label==='mqtt')label='MQTT-Nachricht';
            if(step.label==='event')label='HA-Ereignis';
          }
          if(step.kind==='trigger'&&Number.isSafeInteger(step.trigger_position)&&step.trigger_position>i+1)
            label+=' · HA-Auslöser '+step.trigger_position;
          // Label the configured call, keeping its native operation, target and
          // execution evidence separate. Parallel branches keep their prefix.
          if(!indirect&&step.kind==='action'&&members.length===step.references.length&&
             members.length&&members.every(m=>m.domain==='script')){
            if(step.label==='script.turn_on')label='Skript im Hintergrund starten';
            else if(members.length===1&&step.label===step.entity&&step.entity===step.references[0]&&
                    !['script.turn_off','script.toggle','script.reload'].includes(step.label))
              label='Skript aufrufen und warten';
          }
          const soundcloud=!indirect&&step.kind==='action'&&step.media_source==='SoundCloud'&&
            ['media_player.select_source','media_player.play_media'].includes(step.label)&&
            step.references.length===1&&step.references[0]===step.entity&&local.get(step.entity)?.domain==='media_player';
          if(soundcloud){label+=' · SoundCloud vorgesehen';roles.add('soundcloud');}
          if(intent){label='SoundCloud · Steuerung vorgesehen · '+intent;roles.add('soundcloud');}
          if((timed||wait||step.label==='parallel')&&step.references.length&&!members.length)label+=' · Bezug unklar';
          if(detail.managed===true&&step.references.length===1&&step.references[0]===step.entity){
            const member=local.get(step.entity);
            if(step.kind==='trigger'&&step.label==='state'&&(step.entity===scope.anchor||aggregates.get(member)?.kind==='presence')&&
               Number.isSafeInteger(step.minutes)&&step.minutes>=0&&step.minutes<=1440&&
               ((step.from==='on'&&step.to==='off')||(step.from==='off'&&step.to==='on')))
              label=(step.to==='on'?'Aus → Ein':'Ein → Aus')+' · '+
                (step.minutes===0?'ohne Wartezeit':step.minutes+' Min. anhaltend');
          }
          const field=parameter(step,'n'+i,detail.managed===true,scope.anchor,local,links,aggregates,unreportedLux);
          if(field){
            // Preserve explicit configuration across missing readings. Keep a
            // constant display-only and do not unlock helper edits on this path.
            if(detail.managed===false&&field.role==='duration'&&field.helper){
              const direction=step.from==='on'&&step.to==='off'?'left':
                step.from==='off'&&step.to==='on'?'entered':null;
              if(direction){
                field.when=direction;
                label=direction==='left'?'Ein → Aus':'Aus → Ein';
              }
            }
            if(!field.sourceState||field.helper)parameters.push(field);
            if(field.sourceState&&field.helper)partial=true;
            if(field.helper){
              const value=links.get(field.helper)?.stock_member;
              const reading=value?.unit===field.unit&&Number.isFinite(value.numeric)?
                value.numeric+' '+field.unit:'Wert offen';
              label+=' · '+field.title+' über '+field.helper+' · gemeldet ';
              dynamic={reading,field,start:label.length};
              label+=reading;
            }else if(!detail.managed)label+=' · '+field.title+' '+field.value+' '+field.unit;
            else if(field.role==='threshold')label='Helligkeit unter '+field.value+' lx';
            if(field.sourceState)label+=field.sourceState==='unavailable'?' · Luxmessung nicht verfügbar':' · Luxmessung unbekannt';
          }else if(step.helper||step.declared?.helper)partial=true;
          if(Array.isArray(step.branch)&&step.branch.length>0&&step.branch.length<=7&&
             Array.from(step.branch).every(s=>text(s)&&/^(Wenn|Dann|Sonst|(?:Variante|Parallel) ([1-9]|[12][0-9]|3[0-2]))$/.test(s))){
            const path=step.branch.join(' › ');
            // A text-only step keeps its literal kind, with the branch on its incoming edge.
            if((intent||control||(timed||wait||selector)&&!step.references.length)&&detail.edges.some(pair=>pair[1]===i))
              stepBranches.set(i,path);
            else{
              const prefix=path+' · ';
              if(dynamic)dynamic.start+=prefix.length;
              label=prefix+label;
            }
          }
          for(const member of indirect?[]:members){
            const name=distinguish?member.label+' ('+member.entity_id+')':member.label;
            const next=label+(ids.length?', ':' · ')+name;
            // Keep the existing RuleFlow text/array bounds without dropping
            // the entire zone if a single configured group is very large.
            if(next.length>4096||ids.length>=1024){partial=true;break;}
            label=next;
            ids.push(member.member_id);
          }
          const node={node_id:'n'+i,kind:step.kind,label,member_id:ids.length===1?ids[0]:null,
            ...(ids.length>1?{member_ids:ids}:{})};
          // Retain the typed operation behind the translated caption. This is
          // presentation metadata, not another graph, editor or execution path.
          const primary=step.entity==null?null:members.find(m=>m.entity_id===step.entity)?.member_id??false;
          const tests=step.label==='if'&&Array.isArray(step.if_tests)&&step.if_tests.length<detail.steps.length-i&&
            step.if_tests.every((n,j)=>n===i+j+1&&detail.steps[n]?.kind==='condition')?step.if_tests.slice():[];
          const presenceSource=step.entity===scope.anchor||aggregates.get(local.get(step.entity))?.kind==='presence';
          const change=step.kind==='trigger'&&step.label==='state'&&presenceSource?
            step.from==='off'&&step.to==='on'?'entered':step.from==='on'&&step.to==='off'?'left':null:null;
          moduleSteps.push({operation:step.label,kind:step.kind,soundcloud,ids:ids.slice(),
            ...(change?{change}:{}),
            ...(caption&&step.label==='time'?{window:[step.after,step.before]}:{}),
            primary,clock:!!caption,arm:Array.isArray(step.branch)?step.branch.at(-1):null,
            ...(intent?{mediaIntent:intent,controllerIds:members.map(m=>m.member_id)}:{}),
            ...(step.label==='if'?{tests}:{}),...(selector?{selected}:{})});
          if(dynamic){
            // Only the measured part changes. Neither aliases nor other
            // numbers in a branch are ever searched for or substituted.
            const {reading,field,start}=dynamic;
            const binding=liveReports.get(local.get(field.helper)?.member_id);
            if(binding){
              const before=label.slice(0,start),after=label.slice(start+reading.length);
              (binding.captions??=[]).push({rule:native_id,revision:detail.revision,node,
                update(value){
                  const text=value.unit===field.unit&&Number.isFinite(value.numeric)?
                    value.numeric+' '+field.unit:'Wert offen';
                  node.label=before+text+after;
                }});
            }
          }
          return node;
        });
        const edges=detail.edges.map(([a,b],i)=>({edge_id:'e'+i,from_node_id:'n'+a,to_node_id:'n'+b,label:stepBranches.get(b)??null}));
        native.native_revision=detail.revision;
        if(partial){
          // A partial graph can fit completely within the step budget.
          const truncated=detail.partial===true&&detail.step_limit_hit===true&&nodes.length===ruleStepLimit;
          const split=detail.steps.some(s=>s.kind==='action'&&(s.label==='if'||s.label==='choose'));
          excerpt='Ausschnitt'+(truncated?' · auf '+ruleStepLimit+' Schritte gekürzt':split?' · Verzweigungen separat':'');
        }
        graph={scope:moduleScope,rule_id:native_id,rule_revision:detail.revision,
          label:label+(excerpt?' · '+excerpt:'')+(native.enabled===false?' · Deaktiviert':''),nodes,edges};
        rules.push(graph);
        rule_links.push({scope:moduleScope,native_id,native_revision:detail.revision});
      }
    }
    records.push(native);
    associations.push({scope:zone,kind,native_id});
    // Retain this distinction before the literal HA step types become captions.
    // Unknown branches, extra targets and missing lux declarations stay out.
    const directLight=!!graph&&!partial&&roles.has('presence')&&roles.has('light')&&detail.steps.every((s,i,steps)=>{
      if(s.branch)return false;
      if(i===0)return s.kind==='trigger'&&s.label==='state'&&s.references.includes(s.entity);
      if(i===steps.length-1)return s.kind==='action'&&['light.turn_on','light.turn_off'].includes(s.label)&&
        local.get(s.entity)?.domain==='light'&&s.references.includes(s.entity);
      if(s.kind!=='condition')return false;
      if(s.label==='time')return i===steps.length-2&&!s.references.length&&!!(s.after||s.before);
      return i===1&&s.label==='numeric_state'&&parameters.some(p=>p.role==='threshold'&&p.node==='n1');
    });
    items.push({row,partial,graph,parameters,moduleSteps,blueprintRoles,...(excerpt?{excerpt}:{}),...(directLight?{directLight}:{}),moduleRoles:[...roles],revision:graph?.rule_revision??null,
      startRevision:kind==='automation'&&/^[a-f0-9]{64}$/.test(detail?.revision)?detail.revision:null,
      recipe:graph&&!partial?managedRecipe(detail,scope.anchor,[...aggregates].filter(([,v])=>v.kind==='presence').map(([r])=>r.entity_id)):null,managed:kind==='automation'&&!!graph&&detail.managed===true,hasGraph:!!graph,anchor,references:[...refs].map(eid=>local.get(eid))});
  }
  if(records.length)input.appRequests={nativeInventoryRequests:[
    {request_id:'inventory:'+zone_id,scope:zone,records,associations,rule_links}]};
  if(rules.length){
    input.appRequests.styxSelection={scope:moduleScope};
    input.scopeAliasInput.module_ids.push(module_id);
    input.companions.ruleInputs=[{scope:moduleScope,rules,evidence:[],coverage:null,proposals:[]}];
    // Lights and illuminance sensors are declared individually by HA; no
    // "master" is guessed when the configuration names multiple candidates.
    const referenced=new Set(items.filter(x=>x.hasGraph).flatMap(x=>x.references));
    for(const member of referenced){
      const role=member.domain==='light'?'light':member.domain==='sensor'&&
        member.device_class==='illuminance'&&links.get(member.entity_id).stock_member.unit==='lx'?'lux':null;
      if(!role)continue;
      input.scopeAliasInput.assignments.push({module_id,role,reference_id:member.member_id,
        member_ids:[member.member_id],report_member_id:member.member_id});
    }
  }
  return items;
}

// Use the original local rows as join keys. A matching title, an untyped
// blueprint input or a scene member is never an inferred action target.
export function zoneModuleLinks(zone){
  const {scope,input,programs}=zone??{},inventory=input?.appRequests?.nativeInventoryRequests?.[0];
  const rules=input?.companions?.ruleInputs?.[0]?.rules;
  if(!scope||!Array.isArray(programs)||!Array.isArray(rules)||!Array.isArray(inventory?.records))return [];
  const {anchor,groups,singles}=zoneDeviceGroups(zone);
  if(!anchor)return [];
  const local=new Set([...singles,...groups.flatMap(g=>g.members)]);
  const byId=new Map([[anchor.member_id,anchor],...[...local].map(m=>[m.member_id,m])]);
  if(byId.size!==local.size+1)return [];
  const indexUnique=(rows,id)=>{
    const out=new Map();
    for(const row of rows){
      const key=id(row);
      out.set(key,out.has(key)?null:row);
    }
    return out;
  };
  const natives=indexUnique(inventory.records,r=>r.native_id),items=indexUnique(programs,p=>p.row.entity_id);
  const graphs=indexUnique(rules,g=>g.rule_id),links=[];
  for(const [id,program] of items){
    const graph=graphs.get(id),native=natives.get(id);
    if(!program||!local.has(program.row)||program.row.domain!=='automation'||!graph||program.graph!==graph||
       !/^[a-f0-9]{64}$/.test(program.revision)||program.revision!==program.startRevision||
       program.revision!==graph.rule_revision||native?.kind!=='automation'||native.native_revision!==program.revision||
       native.snapshot_id!==scope.snapshot_id||!['zone_id','revision','snapshot_id'].every(k=>graph.scope?.[k]===scope[k])||
       !Array.isArray(program.moduleSteps)||program.moduleSteps.length!==graph.nodes.length||
       !program.references.every(row=>local.has(row)))continue;
    const refs=new Set(program.references);
    if(program.anchor)refs.add(anchor);
    const predecessors=new Map(),bound=graph.nodes.map((node,i)=>{
      const step=program.moduleSteps[i],ids=node.member_ids??(node.member_id?[node.member_id]:[]);
      if(node.node_id!=='n'+i||step?.kind!==node.kind||!Array.isArray(ids)||ids.length!==step.ids.length||
         ids.some((id,j)=>id!==step.ids[j]||!refs.has(byId.get(id))))return null;
      predecessors.set(node.node_id,[]);
      return {...step,node,rows:ids.map(id=>byId.get(id))};
    });
    if(bound.includes(null))continue;
    // The HA projection emits a forward DAG. A cycle or unknown node is not
    // evidence of a path. Never join sibling actions in array order.
    const order=new Map(bound.map((s,i)=>[s.node.node_id,i]));
    for(const {from_node_id:a,to_node_id:b} of graph.edges){
      if(!(order.get(a)<order.get(b))){predecessors.clear();break;}
      predecessors.get(b).push(bound[order.get(a)]);
    }
    if(!predecessors.size)continue;
    for(const step of bound){
      const {node,operation,rows,kind,soundcloud,primary}=step;
      const before=predecessors.get(node.node_id);
      step.triggers=new Set(before.flatMap(s=>[...s.triggers]));
      // Only gates shared by *all* incoming paths survive a join.
      step.conditions=new Set([...(before[0]?.conditions??[])].filter(c=>before.every(s=>s.conditions.has(c))));
      // HA's if keeps condition and both arms separate in the graph. Use
      // the exact condition chain for Dann only. Sonst inverts a pure
      // trigger selector, never an unknown or compound state condition.
      if(before.length===1&&before[0].tests){
        const fork=before[0],tests=fork.tests.map(i=>bound[i]);
        const valid=tests.length&&tests.every((c,i)=>{
          const prev=predecessors.get(c.node.node_id);
          return c.arm==='Wenn'&&prev.length===1&&prev[0]===(i?tests[i-1]:fork)&&
            (!c.selected||c.selected.length);
        });
        if(!valid)step.triggers.clear();
        else if(step.arm==='Dann'){
          step.triggers=new Set(tests.at(-1).triggers);
          step.conditions=new Set(tests.at(-1).conditions);
        }else if(step.arm==='Sonst'&&tests.every(c=>c.selected)){
          for(const t of tests.at(-1).triggers)step.triggers.delete(t);
        }
      }
      if(step.selected){
        step.triggers=new Set([...step.triggers].filter(t=>step.selected.includes(t.node.node_id)));
        continue;
      }
      if(primary!=null&&!rows.some(r=>r.member_id===primary))continue;
      if(kind==='trigger'){
        if(['state','numeric_state','timer.finished','switch.turned_on','switch.turned_off'].includes(operation))
          step.triggers.add(step);
        continue;
      }
      if(kind==='condition'){
        if(step.clock)step.gate='time';
        else if(operation==='numeric_state'&&rows.some(r=>r.domain==='sensor'&&r.device_class==='illuminance'))
          step.gate='lux';
        else if(['state','switch.is_on','switch.is_off'].includes(operation)&&
          rows.some(r=>['input_boolean','switch'].includes(r.domain)))step.gate='helper';
        else if((operation==='state'||operation.startsWith('media_player.is_'))&&
          rows.some(r=>r.domain==='media_player'))step.gate='media_player';
        if(step.gate)step.conditions.add(step);
        continue;
      }
      const targets=rows.filter(r=>['light','input_boolean','switch','media_player','script','scene','timer'].includes(r.domain)&&
        (operation.startsWith(r.domain+'.')||['homeassistant.turn_on','homeassistant.turn_off','homeassistant.toggle'].includes(operation)));
      const inputs=step.controllerIds?.map(id=>byId.get(id));
      if(inputs){
        if(rows.length||operation!=='script'||inputs.some(r=>!refs.has(r)))continue;
      }else if(!targets.length||targets.some(r=>r.domain!==targets[0].domain))continue;
      const to=soundcloud||inputs?'soundcloud':['input_boolean','switch'].includes(targets[0].domain)?'helper':targets[0].domain;
      const roles=new Map();
      for(const trigger of step.triggers)for(const r of trigger.rows){
        if(r.domain==='input_number'||trigger.primary&&trigger.primary!==r.member_id)continue;
        const role=r===anchor||zone.aggregates?.get(r)?.kind==='presence'||r.domain==='binary_sensor'&&
          ['motion','occupancy','presence'].includes(r.device_class)?'presence':
          ['binary_sensor','sensor'].includes(r.domain)?'sensor':
          ['input_boolean','switch'].includes(r.domain)?'helper':r.domain==='timer'?'timer':null;
        if(!role)continue;
        if(!roles.has(role))roles.set(role,{sources:new Set(),nodes:new Set()});
        roles.get(role).sources.add(r);
        roles.get(role).nodes.add(trigger.node.node_id);
      }
      const conditions=[...step.conditions];
      for(const [from,{sources,nodes}] of roles){
        nodes.add(node.node_id);
        for(const c of conditions)nodes.add(c.node.node_id);
        links.push({program,from,to,sources:[...sources],targets,node:node.node_id,
          ...(inputs?{mediaVia:'controller',mediaIntent:step.mediaIntent,controllerRows:inputs}:{}),
          gates:[...new Set(conditions.map(c=>c.gate))],
          gateRows:[...new Set(conditions.flatMap(c=>c.rows.filter(r=>r.domain!=='input_number')))],
          parameters:program.parameters.filter(p=>nodes.has(p.node)),
          partial:program.partial,enabled:native.enabled});
      }
    }
  }
  // A helper written in one automation and referenced as the literal trigger
  // of another is a configuration connection, never proof the other ran.
  const writers=new Map(),readers=new Map();
  function remember(map,rows,program){
    for(const row of rows){
      if(!map.has(row))map.set(row,new Set());
      map.get(row).add(program);
    }
  }
  for(const {sources,targets,program} of links){
    remember(writers,targets,program);remember(readers,sources,program);
  }
  const others=(map,rows,p)=>[...new Set(rows.flatMap(r=>[...(map.get(r)??[])]))].filter(q=>q!==p);
  for(const link of links){
    link.previous=others(writers,link.sources,link.program);
    link.next=others(readers,link.targets,link.program);
  }
  return links;
}


// One shared read budget covers the house. It cannot establish a zone's rule count.
function checkedHintLimits(report,incomplete,available){
  if(!report||typeof report!=='object'||Array.isArray(report))return null;
  if(!['count','time','read'].every(k=>Object.hasOwn(report,k)&&typeof report[k]==='boolean')||
     !['config_reads','source_reads'].every(k=>Object.hasOwn(report,k)&&Number.isSafeInteger(report[k])&&report[k]>=0))return null;
  const {count,time,read,config_reads,source_reads}=report;
  const extended=Object.hasOwn(report,'extended');
  if(extended&&report.extended!==true)return null;
  const total=config_reads+source_reads;
  if(total>256||(count&&total!==256)||incomplete!==(count||time||read)||(!incomplete&&!extended&&!available))return null;
  return Object.freeze({count,time,read,config_reads,source_reads,...(extended?{extended:true}:{})});
}

// These are house-wide read diagnostics. They never establish a zone link
// and cannot make an incomplete lookup eligible for a rule suggestion.
function checkedDiagnostics(data,limits){
  if(!limits||!data||typeof data!=='object'||Array.isArray(data))return null;
  const {issues,skipped_time,skipped_budget}=data;
  if(![skipped_time,skipped_budget].every(n=>Number.isSafeInteger(n)&&n>=0)||
     (skipped_time&&!limits.time)||
     !Array.isArray(issues)||(issues.length&&!limits.read))return null;
  const reasons=new Map([['identity','Regel-ID unklar'],['config','Konfiguration nicht verfügbar'],
    ['references','Bezüge nicht auswertbar'],['blueprint','Blueprint nicht auswertbar'],
    ['source_timeout','Zeitüberschreitung beim Lesen der gespeicherten Definition'],
    ['source_format','Antwort zur gespeicherten Definition nicht lesbar'],
    ['source','Definition über die HA-Oberfläche nicht lesbar']]);
  const rows=new Map();
  for(const issue of issues){
    const id=issue?.entity_id;
    if(typeof id!=='string'||!/^automation\.[a-z0-9_]{1,192}$/.test(id)||
       rows.has(id)||!reasons.has(issue.reason))return null;
    rows.set(id,reasons.get(issue.reason));
  }
  const sourceNote=issues.some(issue=>issue.reason==='source')
    ?'Eine nicht lesbare Definition kann etwa aus einem YAML-Paket stammen. Der Hinweis belegt weder eine fehlende Regel noch einen fehlerhaften Blueprint.'
    :'';
  const timeouts=issues.filter(issue=>issue.reason==='source_timeout').length;
  const sourceTimedOut=limits.source_reads>0&&timeouts>0;
  return {rows,skipped_time,skipped_budget,sourceNote,sourceTimedOut,
    sourceTimeouts:timeouts<=limits.source_reads?timeouts:0};
}

// The effective registry labels may include inherited tags. Only the explicit
// lists supplied for this display can establish a direct tag (or its absence).
function directLabels(source){
  const list=source?.brain_labels;
  if(!Array.isArray(list)||list.length>64||source.disabled_by!=null||source.hidden_by!=null)return null;
  const labels=[],seen=new Set();
  for(const item of list){
    const {label_id:id,name}=item??{};
    if(!text(id)||!/^[A-Za-z0-9_-]{1,128}$/.test(id)||seen.has(id)||Object.keys(item).length!==2||
       !text(name)||[...name].length>160||/[\p{C}\p{Z}]/u.test(name.replaceAll(' ','')))return null;
    seen.add(id);
    labels.push({id,name});
  }
  return labels;
}

// A shared child can be admitted to more zones than its hub. Resolve names
// against this zone's devices only; never use a name to establish a link.
function viaNames(rows,devices){
  const ids=new Set(rows.map(row=>row.device_id).filter(id=>devices.has(id)));
  const names=new Map(),counts=new Map(),result=new Map();
  if(![...ids].some(id=>devices.get(id).via_device_id!=null))return result;
  const fold=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
  for(const id of ids){
    const device=devices.get(id),name=device.name_by_user??device.name;
    if(!text(name)||name===id||[...name].length>160||/[\p{C}\p{Z}]/u.test(name.replaceAll(' ','')))continue;
    names.set(id,name);
    const key=fold(name);
    counts.set(key,(counts.get(key)??0)+1);
  }
  const resolved=new Map();
  for(const id of ids){
    const parent=devices.get(id).via_device_id,name=names.get(parent);
    if(!name||counts.get(fold(name))!==1)continue;
    const path=[];
    let cursor=id;
    while(ids.has(cursor)&&!resolved.has(cursor)){
      const device=devices.get(cursor);
      resolved.set(cursor,false);
      if(device.hidden_by!=null||device.disabled_by!=null||!/^[A-Za-z0-9_-]{1,128}$/.test(cursor))break;
      path.push(cursor);
      cursor=device.via_device_id;
    }
    if(cursor==null||resolved.get(cursor)){
      for(const key of path)resolved.set(key,true);
      result.set(id,name);
    }
  }
  return result;
}

// Join by the actual local metadata row. The existing observation wrapper
// tracks accepted updates, including a later report of exactly the same value.
export function brainMemberInfo(zone,row){
  const entry=zone?.brainMembers?.get(row),binding=entry&&zone.deviceLinks.get(entry.link);
  if(!entry||binding?.row!==row||binding.device_id!==row.device_id||
     entry.link.member_id!==row.member_id||entry.link.entity_id!==row.entity_id||
     row.snapshot_id!==zone.scope.snapshot_id||!sameScope(zone.scope,zone.input.scopeAliasInput.preparation.scope))
    return {brainLabels:{entity:null,device:null,directZone:null},brainTime:null};
  const {brainLabels,report}=entry,record=report?.record;
  const time=report?.member_id===row.member_id&&record?.snapshot_id===row.snapshot_id&&
    record.entity?.entity_id===row.entity_id?record.reported_at:null;
  return {brainLabels,brainTime:metricStamp(time)===null?null:time};
}

// A literal HA action on this zone label is a configuration fact only.
// A program can have a known revision even without a drawable graph.
function localLabelTargets(scope,programs,entries){
  if(!Array.isArray(entries)||!entries.length||entries.length>256)return [];
  const revisions=new Map();
  for(const {row,startRevision,revision} of programs){
    if(row.domain!=='automation'||row.snapshot_id!==scope.snapshot_id)continue;
    revisions.set(row.entity_id,revision!==null&&revision!==startRevision?null:startRevision);
  }
  const result=[],seen=new Set();
  for(const item of entries){
    const {automation,revision,label_id,service}=item??{};
    if(label_id!==scope.tag||!/^[A-Za-z0-9_-]{1,128}$/.test(label_id)||
       !text(automation)||!/^automation\.[a-z0-9_]{1,192}$/.test(automation)||
       !text(revision)||!/^[a-f0-9]{64}$/.test(revision)||revisions.get(automation)!==revision||
       !text(service)||!/^[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}$/.test(service)||Object.keys(item).length!==4)continue;
    const key=automation+'|'+service;
    if(seen.has(key))continue;
    seen.add(key);
    result.push({automation,revision,label_id,service});
  }
  return result;
}

// Equivalence is computed at read time, per zone, by HA inventory ID.
// Never derive group membership from a matching count, name or current state.
function lightSets(scope,rows,platforms,sets){
  const groups=new Map(rows.filter(r=>r.domain==='light'&&r.snapshot_id===scope.snapshot_id&&
    platforms.get(r.member_id)==='group').map(r=>[r.member_id,r]));
  const comparison=new Map();
  if(!Array.isArray(sets)||!groups.size)return comparison;
  const local=new Map(rows.filter(r=>r.domain==='light'&&r.snapshot_id===scope.snapshot_id&&
    !groups.has(r.member_id)).map(r=>[r.member_id,r]));
  const seen=new Set();
  for(const item of sets){
    if(item?.zone_id!==scope.zone_id||item.label_id!==scope.tag)continue;
    if(!Number.isSafeInteger(item.total)||item.total<1||item.total>255||
       !Array.isArray(item.groups)||!item.groups.length||item.groups.length>groups.size)return new Map();
    const entries=[];
    for(const id of item.groups){
      if(seen.has(id)||!groups.has(id))return new Map();
      seen.add(id);
      entries.push(groups.get(id));
    }
    const record={total:item.total,entries};
    // Old snapshots can compare groups but cannot resolve a set of lights.
    if(item.members!==undefined){
      const ids=item.members;
      if(!Array.isArray(ids)||ids.length!==item.total||new Set(ids).size!==ids.length||
        ids.some(id=>!local.has(id)))return new Map();
      record.members=ids.map(id=>local.get(id));
    }
    for(const row of entries)comparison.set(row,record);
  }
  return comparison;
}

export function prepareHaZones({labels,entities,areas,devices,states,programs,brain_label_targets,brain_label_targets_limited,automation_hints,helper_hints,hints_incomplete,hint_limits,hint_diagnostics,anchor_review_available,sensor_groups,light_sets,zone_ends,discovery_areas:relations,incomplete=false},snapshot_id,marker='habitus_zone'){
  if(!text(snapshot_id)||!text(marker))throw new Error('HA_CONTEXT_MISSING');
  const hintLimits=typeof hints_incomplete==='boolean'?checkedHintLimits(hint_limits,hints_incomplete,anchor_review_available===true):null;
  const anchorReview=anchor_review_available===true&&!!hintLimits&&!hintLimits.extended&&!hintLimits.count&&
    (hintLimits.config_reads>0||hintLimits.source_reads===0)&&hintLimits.config_reads+hintLimits.source_reads<256;
  const hintDiagnostics=hints_incomplete===true?checkedDiagnostics(hint_diagnostics,hintLimits):null;
  const labelIndex=index(labels,'label_id'),stateIndex=index(states,'entity_id');
  const areaIndex=index(areas,'area_id'),deviceIndex=index(devices,'id');
  const registry=index(entities,'entity_id'),validId=id=>typeof id==='string'&&/^[0-9a-f]{32}$/.test(id);
  index(entities.filter(e=>validId(e.id)),'id');
  const visible=e=>validId(e.id)&&e.disabled_by===null&&e.hidden_by===null&&
    stateIndex.has(e.entity_id)&&Array.isArray(e.labels)&&e.labels.every(text)&&
    new Set(e.labels).size===e.labels.length;
  const areaOf=e=>e.area_id??deviceIndex.get(e.device_id)?.area_id;
  const klass=e=>stateIndex.get(e.entity_id)?.attributes?.device_class??e.device_class??e.original_device_class;
  const candidates=[],zones=[];
  if(!labelIndex.has(marker))return {zones,reason:'marker_missing',excluded:0};
  const anchors=entities.filter(e=>domain(e.entity_id)==='binary_sensor'&&Array.isArray(e.labels)&&e.labels.includes(marker));
  for(const a of anchors){
    const tags=a.labels.filter(id=>id!==marker);
    if(!visible(a)||!['occupancy','presence'].includes(klass(a))||tags.length!==1||
       !labelIndex.has(tags[0])||anchors.filter(b=>b.labels.includes(tags[0])).length!==1)continue;
    candidates.push([a,tags[0]]);
  }
  const labelLists=new Map();
  const labelsFor=source=>{
    if(!labelLists.has(source))labelLists.set(source,directLabels(source));
    return labelLists.get(source);
  };
  for(const [a,tag] of candidates){
    const label=labelIndex.get(tag),anchor=a.entity_id,name=text(label.name)?label.name:tag;
    const zone_id='ha-zone-'+a.id,revision=snapshot_id;
    const scope={anchor,tag,zone_id,revision,snapshot_id};
    const rows=entities.filter(e=>visible(e)&&domains.has(domain(e.entity_id))&&
      e.labels.includes(tag)&&!e.labels.includes(marker));
    const safe=e=>({entity_id:e.entity_id,id:e.id,labels:[tag],disabled_by:null,hidden_by:null});
    const members=rows.map(e=>{
      const s=stateIndex.get(e.entity_id),sample=reading(s);
      // A restored binary sensor or output has no current state to show or
      // act on. Keep only its stamped neutral position for the next strictly
      // newer live event; do not promote it to a control or automation run.
      if(!sample.state&&(['binary_sensor','light','fan'].includes(domain(e.entity_id))||
         domain(e.entity_id)==='timer'&&e.value_origin==='timer')&&readingStamp(s.last_updated)!==null){
        const flags=['restored','assumed_state'].map(k=>s.attributes&&Object.hasOwn(s.attributes,k)?s.attributes[k]:false);
        if(flags.includes(true)&&flags.every(v=>typeof v==='boolean'))sample.state='unknown';
      }
      return {id:e.entity_id,...sample};
    });
    const stock_zone={id:anchor,tag,name,members};
    const preparation=prepareStockScopeAliases({scope,stock_snapshot_id:snapshot_id,
      stock_projection:{status:'current',zones:[stock_zone],selected:{anchor,tag}},
      registry:{snapshot_id,labels:[{label_id:tag}],entities:[a,...rows].map(safe)},
      zone_mappings:[{zone_id,label_id:tag}],alias_policy:{fallback:'registry:<id>',persisted:[]}});
    if(preparation.status!=='prepared')throw new Error('HA_ALIAS_UNRESOLVED');
    const presenceAnchor={scope,anchor_registry_row:preparation.anchor_registry_row,
      alias:{member_id:'registry:'+a.id,entity_id:anchor}};
    const state=stateIndex.get(anchor),report=observation(snapshot_id,a,state,reading(state));
    if(report)presenceAnchor.record=report;
    // The presence anchor has no stock member, control or device card.
    // Bind only its existing, separately scoped native observation.
    const anchorReport=report&&(a.device_id==null||deviceIndex.has(a.device_id))?
      {member_id:presenceAnchor.alias.member_id,device_id:a.device_id??null,source:presenceAnchor,
       alias:presenceAnchor.alias,report,stamp:readingStamp(state.last_updated)}:null;
    const liveReports=new Map(),brainMembers=new Map(),via=viaNames(rows,deviceIndex);
    const records=[],entity_metadata=[],reporter_metadata=[],cardReadings=new Map(),platforms=new Map(),sounds=new Map(),climateTargets=new Map();
    const area=areaIndex.get(areaOf(a));
    // Keep confirmed configuration metadata separate from measured values.
    const unreportedLux=new Set(),deviceLinks=new Map(),limits=new Map(),idleMinutes=new Map();
    for(const link of preparation.registry_member_links){
      const {entity_id,member_id,stock_member}=link;
      const e=registry.get(entity_id),s=stateIndex.get(entity_id),device=deviceIndex.get(e.device_id);
      const record=observation(snapshot_id,e,s,stock_member);
      if(record)records.push({member_id,record});
      const device_class=text(klass(e))?klass(e):null;
      if(domain(entity_id)==='sensor'&&device_class==='illuminance'&&
         ['unknown','unavailable'].includes(stock_member.state)&&s.attributes?.unit_of_measurement==='lx')
        unreportedLux.add(entity_id);
      const aliases=Array.isArray(e.aliases)?[...new Set(e.aliases.filter(v=>text(v)&&v.length<=180&&
        !/[\u0000-\u001f\u007f-\u009f]/.test(v)))].slice(0,16):[];
      const deviceLabel=[device?.name_by_user,device?.name].find(text)??null;
      const label=[s.attributes?.friendly_name,e.name,e.original_name,...aliases,deviceLabel]
        .find(v=>text(v)&&v!==entity_id&&!/[\u0000-\u001f\u007f-\u009f]/.test(v))??entity_id;
      entity_metadata.push({snapshot_id,member_id,entity_id,domain:domain(entity_id),device_class,
        device_id:device?.id??null,device_label:deviceLabel,label,aliases,original_target:null});
      const row=entity_metadata.at(-1);
      const entity=labelsFor(e);
      brainMembers.set(row,{link,brainLabels:{entity,device:labelsFor(device),
        directZone:entity?.some(item=>item.id===tag)??null,
        ...(via.has(row.device_id)?{viaName:via.get(row.device_id)}:{})},report:record?records.at(-1):null});
      deviceLinks.set(link,{row,device_id:row.device_id,label:row.device_label});
      if(row.domain==='input_number'&&Number.isFinite(stock_member.numeric)){
        const {min,max,step}=s.attributes??{};
        if([min,max,step].every(Number.isFinite)&&min<max&&step>0&&stock_member.numeric>=min&&stock_member.numeric<=max)
          limits.set(row,{min,max,step});
      }
      const timer=row.domain==='timer'&&e.value_origin==='timer'&&!stock_member.unit;
      if(row.domain==='timer')setIdleMinutes(idleMinutes,row,stock_member.state,s.attributes);
      if(row.domain==='sensor'&&record){
        const binding=metricBinding(e,s,device,stock_member,preparation);
        if(binding)liveReports.set(member_id,{link,row,report:records.at(-1),recordAt:records.length-1,...binding});
      }else if((timer||row.domain==='light'||row.domain==='input_number'||row.domain==='media_player'||liveBinary.has(row.domain))&&record){
        liveReports.set(member_id,{link,row,report:records.at(-1),unit:stock_member.unit,
          ...(timer?{timer:true,preparation,recordAt:records.length-1}:{}),
          ...(row.domain==='media_player'?{features:s.attributes.supported_features}:{}),
          stamp:readingStamp(s.last_updated)});
      }
      const player=row.domain==='media_player'&&record?playerReport(s):null;
      const card=cardReading(domain(entity_id),stock_member.state,player?{
        ...s.attributes,media_title:player.title,source:player.source??s.attributes.source
      }:s.attributes);
      if(domain(entity_id)==='sensor'||['binary_sensor','light'].includes(domain(entity_id))&&e.value_origin==='group')platforms.set(member_id,e.value_origin);
      if(domain(entity_id)==='media_player')sounds.set(member_id,mediaOptions(stock_member.state,s.attributes));
      // Only a native single target can open the corresponding HA service.
      // This snapshot supplies neither climate feature flags nor min/max/step.
      // Never estimate bounds or turn a dual target into one temperature.
      if(row.domain==='climate'&&['heat','cool','auto'].includes(stock_member.state)&&
         ['°C','°F'].includes(s.attributes.temperature_unit)&&
         (!Object.hasOwn(s.attributes,'unit_of_measurement')||s.attributes.unit_of_measurement===s.attributes.temperature_unit)&&
         Number.isFinite(s.attributes.temperature)&&s.attributes.temperature>=(s.attributes.temperature_unit==='°C'?-273.15:-459.67)&&
         s.attributes.target_temp_low==null&&s.attributes.target_temp_high==null)
        climateTargets.set(member_id,{target:s.attributes.temperature,unit:s.attributes.temperature_unit});
      if(card)cardReadings.set(row,card);
      if(card&&row.domain==='media_player'&&liveReports.has(member_id)){
        const binding=liveReports.get(member_id);
        binding.player=player;
        binding.summary=card;
      }
      if(area&&areaOf(e)===area.area_id&&domain(entity_id)==='sensor')
        reporter_metadata.push({snapshot_id,member_id,entity_id,registry_id:e.id,
          area_id:area.area_id,domain:'sensor',device_class});
    }
    const scopeAliasInput={preparation,module_ids:[],assignments:[],presenceAnchor,native_observations:{scope,records}};
    if(area){
      const declaration={scope:{zone_id,revision,snapshot_id},area_id:area.area_id};
      for(const field of ['temperature_entity_id','humidity_entity_id']){
        if(Object.hasOwn(area,field)&&(area[field]===null||rows.some(e=>e.entity_id===area[field])))
          declaration[field]=area[field];
      }
      scopeAliasInput.areaMeasurements={declaration,reporter_metadata};
    }
    const input={layout:{surface:'settings',slot_id:'hero'},scopeAliasInput,companions:{},deviceContent:{entity_metadata}};
    const discovery_areas=Array.isArray(relations)?relations.filter(a=>text(a?.area_id)&&a.label_id===tag).map(a=>a.area_id):[];
    // Only the explicit area label establishes a subarea. The row stays local.
    if(a.value_origin==='group')platforms.set(presenceAnchor.alias.member_id,'group');
    const parts=new Map(),partIds=new Set(discovery_areas);
    for(const row of entity_metadata){
      const id=areaOf(registry.get(row.entity_id));
      if(partIds.has(id)&&areaIndex.has(id))parts.set(row,id);
    }
    // The value always comes from HA. The counts only qualify its source coverage.
    const aggregates=new Map(),reports=new Map();
    for(const entry of Array.isArray(sensor_groups)?sensor_groups:[]){
      if(entry?.zone_id!==zone_id||entry.label_id!==tag)continue;
      reports.set(entry.member_id,reports.has(entry.member_id)?null:entry);
    }
    for(const row of entity_metadata){
      const report=reports.get(row.member_id);
      if(!report||platforms.get(row.member_id)!=='group')continue;
      const {kind,total,reported}=report;
      if(!Number.isSafeInteger(total)||total<2||total>128||
        !Number.isSafeInteger(reported)||reported<0||reported>total)continue;
      if(kind==='presence'&&row.domain==='binary_sensor'||
        row.domain==='sensor'&&['lux','temperature','humidity'].includes(kind)&&
        row.device_class===(kind==='lux'?'illuminance':kind))
        aggregates.set(row,{kind,total,reported});
    }
    // A suggested label is not a member, a rule path or an executable action.
    const hints=tagHints(scope,entity_metadata,automation_hints,presenceAnchor.alias);
    const native=nativePrograms(scope,input,programs,aggregates,unreportedLux,liveReports);
    const helperHints=helperTagHints(scope,entity_metadata,hints,native,helper_hints);
    const brainLabelTargets=localLabelTargets(scope,native,brain_label_targets);
    const ends=Array.isArray(zone_ends)?zone_ends.filter(r=>r?.zone_id===zone_id||r?.label_id===tag):[];
    const end=ends.length===1?ends[0]:null;
    const endScript=end?.zone_id===zone_id&&end.label_id===tag?
      entity_metadata.find(row=>row.domain==='script'&&row.entity_id===end.entity_id&&row.member_id===end.member_id&&
        registry.get(row.entity_id)?.labels.length===1)??null:null;
    zones.push({name,scope,input,liveReports,brainMembers,anchorReport,endScript,incomplete,deviceLinks,parts,limits,idleMinutes,aggregates,cardReadings,mediaInfo:new Map(),platforms,sounds,climateTargets,unreportedLux,discovery_areas,
      lightSets:lightSets(scope,entity_metadata,platforms,light_sets),
      hints,helperHints,brainLabelTargets,brainLabelTargetsLimited:brain_label_targets_limited===true,
      hintsIncomplete:hints_incomplete===true,hintLimits,hintDiagnostics,anchorReview,programs:native});
  }
  refreshPlayerCards(zones);
  for(const z of zones)z.title=zones.some(other=>other!==z&&other.name===z.name)?z.name+' · '+z.scope.tag:z.name;
  return {zones,reason:zones.length?null:'no_matching_zones',incomplete,excluded:anchors.length-zones.length};
}

// Preserve HA's microseconds. Two state changes within the same millisecond
// must not compare equal, including an off/on edge on a shared light.
function readingStamp(s){
  if(typeof s!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(s))return null;
  const t=Date.parse(s),fraction=s.match(/\.(\d+)/)?.[1]??'';
  const stamp=t*1000+Number(fraction.padEnd(6,'0').slice(3));
  return Number.isSafeInteger(stamp)?stamp:null;
}

// Revalidation can include live rows already delivered to this document.
// Key the exact wire observation by its accepted record, not a rounded
// percentage or an entity name. Retired views leave no persistent history.
const acceptedLive=new WeakMap();

function boundMetric(zone,id,binding){
  const {metric,unit,preparation,link,row,report,recordAt}=binding;
  const input=zone.input?.scopeAliasInput,observation=report.record;
  return !!metric&&row.domain==='sensor'&&row.device_class===metric&&
    input?.preparation===preparation&&sameScope(zone.scope,preparation.scope)&&
    input.native_observations?.records?.[recordAt]===report&&report.member_id===id&&
    link.member_id===id&&id==='registry:'+link.registry_row.id&&row.member_id===id&&
    row.snapshot_id===zone.scope.snapshot_id&&zone.deviceLinks.get(link)?.row===row&&
    row.device_id===zone.deviceLinks.get(link).device_id&&row.entity_id===link.entity_id&&
    link.stock_member.id===row.entity_id&&validMetric(metric,unit,link.stock_member)&&
    observation?.snapshot_id===zone.scope.snapshot_id&&observation.entity?.entity_id===row.entity_id&&
    observation.entity.state===link.stock_member.state&&observation.numeric===link.stock_member.numeric;
}

// A freshly opened panel must keep its snapshot projection until an accepted
// measurement, including an explicit unknown, supersedes that exact record.
export function liveMetric(zone,memberId){
  const binding=zone?.liveReports?.get(memberId);
  return binding?.metric&&acceptedLive.has(binding.report.record)&&boundMetric(zone,memberId,binding)?binding:null;
}

// The existing scoped snapshot owns membership and controls. Only update
// observations on those same objects. No new member or range from an event.
export function acceptReadings(zones,samples,repeats=null){
  const changed=new Map();
  if(!Array.isArray(samples)||!samples.length)return changed;
  const unique=new Map();
  for(const sample of samples){
    const key=sample?.member_id;
    if(typeof key==='string')unique.set(key,unique.has(key)?null:sample);
  }
  let mediaChanged=false;
  for(const [id,s] of unique){
    const stamp=readingStamp(s?.last_updated);
    if(stamp===null||typeof s.entity_id!=='string'||!s.attributes||typeof s.attributes!=='object'||Array.isArray(s.attributes))continue;
    const next=reading(s);
    if(!next.state)continue;
    const known=!['unknown','unavailable'].includes(next.state);
    for(const zone of zones){
      const anchor=zone.anchorReport;
      if(anchor?.member_id===id){
        const {source,alias,report}=anchor;
        if(anchor.stamp===null||stamp<anchor.stamp||s.device_id!==anchor.device_id||
           zone.input.scopeAliasInput.presenceAnchor!==source||source.record!==report||
           currentAnchor(zone)!==alias||alias.member_id!==id||alias.entity_id!==s.entity_id||
           report.snapshot_id!==zone.scope.snapshot_id||report.entity?.entity_id!==s.entity_id||
           Object.keys(s.attributes).length||(known&&!['on','off'].includes(next.state)))continue;
        if(stamp===anchor.stamp){
          if(repeats&&acceptedLive.get(report)===JSON.stringify(s))repeats.add(id);
          continue;
        }
        source.record=anchor.report=observation(zone.scope.snapshot_id,alias,{last_updated:s.last_updated},next);
        acceptedLive.set(anchor.report,JSON.stringify(s));
        anchor.stamp=stamp;
        changed.set(id,next);
        continue;
      }
      const binding=zone.liveReports?.get(id);
      if(!binding||binding.stamp===null||stamp<binding.stamp)continue;
      const {link,row,report,unit}=binding;
      if(row.member_id!==id||row.entity_id!==s.entity_id||row.device_id!==s.device_id||
         row.snapshot_id!==zone.scope.snapshot_id||zone.deviceLinks.get(link)?.row!==row||
         link.stock_member.id!==s.entity_id||report.member_id!==id)continue;
      if(row.domain==='sensor'){
        const {metric}=binding;
        if(!boundMetric(zone,id,binding)||s.attributes.device_class!==metric||
           s.attributes.unit_of_measurement!==unit||Object.keys(s.attributes).length!==2||
           Object.keys(s).length!==6||metricStamp(s.last_updated)===null||!validMetric(metric,unit,next))continue;
      }
      if(row.domain==='timer'&&(!binding.timer||!acceptsTimer(s)||
         zone.input.scopeAliasInput?.preparation!==binding.preparation||!sameScope(zone.scope,binding.preparation.scope)||
         zone.input.scopeAliasInput.native_observations?.records?.[binding.recordAt]!==report||
         link.member_id!==id||link.entity_id!==row.entity_id||id!=='registry:'+link.registry_row?.id||
         report.record?.snapshot_id!==zone.scope.snapshot_id||report.record.entity?.entity_id!==row.entity_id))continue;
      if(stamp===binding.stamp){
        if(repeats&&acceptedLive.get(report.record)===JSON.stringify(s))repeats.add(id);
        continue;
      }
      if(row.domain==='sensor'){
        if(binding.metric==='illuminance'){
          if(known)zone.unreportedLux.delete(s.entity_id);
          else zone.unreportedLux.add(s.entity_id);
        }
      }else if(row.domain==='light'){
        if(known&&!['on','off'].includes(next.state))continue;
        if(next.state==='on'&&s.attributes.brightness!=null&&next.brightnessPct==null)continue;
      }else if(row.domain==='input_number'){
        if(known){
          const range=zone.limits.get(row);
          if(!range||next.unit!==unit||!Number.isFinite(next.numeric)||
            ['min','max','step'].some(key=>range[key]!==s.attributes[key])||
            next.numeric<range.min||next.numeric>range.max)continue;
        }
      }else if(row.domain==='timer'){
        setIdleMinutes(zone.idleMinutes,row,next.state,s.attributes);
        const label=cardReading('timer',next.state,s.attributes);
        if(label)zone.cardReadings.set(row,label);
        else zone.cardReadings.delete(row);
      }else if(row.domain==='media_player'||liveBinary.has(row.domain)){
        // State-only channel. A newer report, even playing → playing, cannot
        // confirm a track, source or volume from the preceding snapshot.
        if(Object.keys(s.attributes).length)continue;
        if(row.domain==='media_player'){
          if(known&&!liveMedia.has(next.state))continue;
          binding.player=playerReport(s);
          mediaChanged=true;
          const title=binding.summary=cardReading(row.domain,next.state,{
            media_title:binding.player?.title,source:binding.player?.source,volume_level:binding.player?.volume_level
          });
          if(title)zone.cardReadings.set(row,title);
          else zone.cardReadings.delete(row);
          const options=zone.sounds.get(id);
          for(const k of Object.keys(options))delete options[k];
          Object.assign(options,mediaOptions(next.state,{supported_features:binding.features,volume_level:binding.player?.volume_level}));
        }else if(known&&!['on','off'].includes(next.state))continue;
      }else continue;
      const value=link.stock_member;
      for(const k of ['state','brightnessPct','unit','numeric'])delete value[k];
      Object.assign(value,next);
      report.record=observation(zone.scope.snapshot_id,row,s,value);
      if(binding.script)binding.script.reported_state=value.state;
      acceptedLive.set(report.record,JSON.stringify(s));
      for(const caption of binding.captions??[])caption.update(value);
      binding.stamp=stamp;
      changed.set(id,next);
    }
  }
  if(mediaChanged)refreshPlayerCards(zones);
  return changed;
}

const sameScope=(left,right)=>right&&['anchor','tag','zone_id','revision','snapshot_id'].every(k=>left?.[k]===right[k]);
function currentAnchor(zone){
  const {scope,input}=zone??{};
  const {preparation:p,presenceAnchor:a}=input?.scopeAliasInput??{};
  if(!scope||p?.status!=='prepared'||!sameScope(scope,p.scope))return null;
  const anchor=p.anchor_registry_row;
  return anchor&&a?.anchor_registry_row===anchor&&sameScope(a.scope,p.scope)&&anchor.entity_id===scope.anchor&&
    a.alias?.entity_id===scope.anchor&&a.alias.member_id==='registry:'+anchor.id?a.alias:null;
}

// A projection is immutable. Only the exact record accepted by this zone's
// live binding can supersede its original occupancy. A reported unknown must
// also supersede an earlier on/off value.
export function anchorReading(zone,memberId,initial){
  const anchor=zone.anchorReport;
  if(!anchor||!acceptedLive.has(anchor.report))return initial;
  const {alias,source,report}=anchor;
  if(!alias||currentAnchor(zone)!==alias||alias.member_id!==memberId||anchor.member_id!==memberId||
     zone.input.scopeAliasInput.presenceAnchor!==source||source.record!==report||
     report.snapshot_id!==zone.scope.snapshot_id||report.entity?.entity_id!==zone.scope.anchor)return null;
  return report.entity.state;
}

// Only group original rows from this zone's current registry join. Keep the
// existing entity objects so controls and card readings retain their keys.
export function zoneDeviceGroups(zone){
  const result={anchor:currentAnchor(zone),groups:[],singles:[]};
  const {scope,input,deviceLinks}=zone??{};
  const {preparation:p}=input?.scopeAliasInput??{};
  if(!scope||p?.status!=='prepared'||!sameScope(scope,p.scope))return result;
  const rows=input.deviceContent?.entity_metadata;
  if(!Array.isArray(rows)||!Array.isArray(p.registry_member_links)||!(deviceLinks instanceof Map))return result;
  const current=new Set(rows),groups=new Map();
  for(const link of p.registry_member_links){
    const binding=deviceLinks.get(link),row=binding?.row;
    if(!row||!current.has(row)||row.member_id!==link.member_id||row.entity_id!==link.entity_id||
       row.snapshot_id!==scope.snapshot_id||row.entity_id===scope.anchor)continue;
    const {device_id,label}=binding;
    if(!device_id||row.device_id!==device_id){
      result.singles.push(row);
      continue;
    }
    if(!groups.has(device_id))groups.set(device_id,{device_id,label:label??null,members:[]});
    groups.get(device_id).members.push(row);
  }
  result.groups=[...groups.values()];
  for(const group of result.groups){
    if(!group.label)group.label=group.members.find(row=>row.label!==row.entity_id)?.label??group.device_id;
  }
  // Resolve identical native device names from this zone's existing reports.
  // Only the presentation changes. All handlers continue to use the full ID.
  const fold=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
  const titles=result.groups.map(group=>{
    const {device_id,label}=group;
    if(!/^[0-9a-f]{32}$/i.test(device_id))return {label,entity_id:device_id};
    const important=new Set(['light','switch','media_player','climate','cover','fan']);
    const first=group.members.slice().sort((a,b)=>
      Number(important.has(b.domain))-Number(important.has(a.domain))||
      (a.entity_id<b.entity_id?-1:1))[0];
    let hint=first.label===first.entity_id?'':first.label.trim();
    if(hint.startsWith(label+' '))hint=hint.slice(label.length).trim();
    if(!hint||fold(hint)===fold(label)||hint.length>48)hint='…'+device_id.slice(-6);
    return {label,entity_id:hint,device_id};
  });
  // If even the secondary name is shared, use a short discriminator. The
  // existing label allocator reserves real names, including short suffixes.
  const counts=new Map(),key=t=>JSON.stringify([fold(t.label),fold(t.entity_id)]);
  for(const t of titles)counts.set(key(t),(counts.get(key(t))??0)+1);
  for(const t of titles)if(t.device_id&&counts.get(key(t))>1)t.entity_id='…'+t.device_id.slice(-6);
  const names=cardLabels(titles.slice().sort((a,b)=>
    (a.device_id??a.entity_id)<(b.device_id??b.entity_id)?-1:1));
  result.groups.forEach((g,i)=>{g.label=names.get(titles[i])??g.label;});
  return result;
}

// An expired request cannot replace a newer snapshot after a zone/account change.
export async function collectHaZones(request,current,snapshot_id){
  if(current()!==true)throw new Error('HA_CONTEXT_EXPIRED');
  const result=await request('./snapshot');
  if(current()!==true)throw new Error('HA_CONTEXT_EXPIRED');
  if(result?.status!=='supplied'||!text(result.marker))throw new Error('HA_CONTEXT_MISSING');
  const view=prepareHaZones(result.rows,snapshot_id,result.marker);
  return {...view,draft_scope:result.draft_scope,styx_route:result.styx_route,view_keys:result.view_keys,slots:result.slots,layout_ref:result.layout_ref,layout_reserved:result.layout_reserved,
    layout_overflow:result.layout_overflow,layout_unavailable:result.layout_unavailable===true,
    events:result.events,eligible:result.eligible,starts:result.starts,running:result.running};
}

export function tagHints(scope,members,items,anchor){
  if(!Array.isArray(items))return [];
  const byId=new Map(members.map(m=>[m.entity_id,m]));
  const matches=(a,kind)=>Array.isArray(a)&&a.length>0&&a.every(ref=>{
    const row=byId.get(ref?.entity_id);
    return row?.domain===kind&&row.snapshot_id===scope.snapshot_id&&row.member_id===ref.member_id;
  });
  const result=new Map();
  for(const item of items){
    if(item?.zone_id!==scope.zone_id||item.label_id!==scope.tag||
       !/^automation\.[a-z0-9_]+$/.test(item.entity_id)||byId.has(item.entity_id)||
       !/^registry:[a-f0-9]{32}$/.test(item.member_id)||!/^[a-f0-9]{64}$/.test(item.revision)||
       !['on','off'].includes(item.state)||!matches(item.lights,'light'))continue;
    if(item.kind==='anchor_light'){
      // A zone anchor does not belong to the list of ordinary devices.
      // Accept only this exact zone's alias and its single literal target.
      const source=item.motion?.[0];
      if(!anchor||anchor.entity_id!==scope.anchor||anchor.member_id!=='registry:'+scope.zone_id.slice(8)||
         !Array.isArray(item.motion)||item.motion.length!==1||item.lights.length!==1||
         source?.entity_id!==anchor.entity_id||source.member_id!==anchor.member_id||
         item.member_id===source.member_id||members.some(row=>row.member_id===item.member_id)||
         !(item.when==='entered'&&item.operation==='light.turn_on'||
           item.when==='left'&&item.operation==='light.turn_off'))continue;
    }else if(Object.hasOwn(item,'kind')||!matches(item.motion,'binary_sensor'))continue;
    result.set(item.entity_id,result.has(item.entity_id)?null:item);
  }
  return [...result.values()].filter(Boolean);
}

// Metadata only. Keep text helpers out of confirmedRoles and live members.
const hintDomains=new Map([...blueprintDomains,['buch','input_text'],['impulsbuch','input_text']]);
export function helperTagHints(scope,members,hints,programs,entries){
  if(!Array.isArray(entries))return [];
  const rules=new Set(hints.map(h=>h.entity_id));
  for(const p of programs)if(p.row.domain==='automation'&&p.row.snapshot_id===scope.snapshot_id&&
    /^[a-f0-9]{64}$/.test(p.startRevision))rules.add(p.row.entity_id);
  const local=new Set(members.map(r=>r.entity_id)),result=new Map();
  for(const item of entries){
    if(item?.zone!==scope.zone_id||!rules.has(item.automation)||!hintDomains.has(item.role)||
      typeof item.entity_id!=='string'||!/^[a-z_]+\.[a-z0-9_]{1,192}$/.test(item.entity_id)||
      domain(item.entity_id)!==hintDomains.get(item.role)||local.has(item.entity_id))continue;
    if(hintDomains.get(item.role)==='input_text'&&Object.keys(item).length!==4)continue;
    const key=item.automation+'|'+item.role;
    result.set(key,result.has(key)?null:item);
  }
  return [...result.values()].filter(Boolean);
}
