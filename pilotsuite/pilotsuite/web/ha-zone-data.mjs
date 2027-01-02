// Read-only handoff. Use one server-supplied, user-scoped Home Assistant snapshot.
// Registry data outside the declared group and arbitrary state attributes
// are deliberately dropped before the presentation is given any input.
import {cardLabels,climateReferenceMembership,climateReferenceMembershipText} from './ha-member.mjs';
import {mediaOptions,colorChannels,isDerivedOrigin} from './ha-profile.mjs';
import {prepareStockScopeAliases} from './stock-scope-aliases.mjs';
import {validMatterMap} from './ha-network-map.mjs';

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
// Only the already-admitted native leaf report may qualify a colour mode.
export function lightColorReport(info,state){
  const modes=info?.modes,bounds=info?.kelvin;
  if(!['on','off'].includes(state)||!Array.isArray(modes)||!modes.length||modes.length>6||
     new Set(modes).size!==modes.length||!modes.every(v=>v==='color_temp'||Object.hasOwn(colorChannels,v))||
     typeof info.effect_active!=='boolean'||Object.keys(info).some(k=>!['modes','kelvin','effect_active','current'].includes(k)))return null;
  if(modes.includes('color_temp')!==Array.isArray(bounds)||bounds&&(!Array.isArray(bounds)||bounds.length!==2||
     !bounds.every(n=>Number.isSafeInteger(n)&&n>=1&&n<=20000)||bounds[0]>bounds[1]))return null;
  const current=info.current;
  if(state==='off'&&(current||info.effect_active)||info.effect_active&&current)return null;
  if(current){
    const {mode,value}=current;
    if(Object.keys(current).length!==2||!modes.includes(mode)||
       (mode==='color_temp'?(!Number.isSafeInteger(value)||value<bounds[0]||value>bounds[1]):
        (!Array.isArray(value)||value.length!==colorChannels[mode].length||!value.every((n,i)=>Number.isFinite(n)&&n>=0&&n<=colorChannels[mode][i]&&
          (['hs','xy'].includes(mode)||Number.isSafeInteger(n))))))return null;
  }
  return {modes:modes.slice().sort(),...(bounds?{kelvin:bounds.slice()}:{}),effect_active:info.effect_active,
    ...(current?{current:{mode:current.mode,value:Array.isArray(current.value)?current.value.slice():current.value}}:{})};
}
function weatherReference(value){
  if(value?.status!=='observed'||value.basis!=='explicit_native_house_weather_reference'||
    !/^weather\.[a-z0-9_]{1,192}$/.test(value.entity_id)||!/^registry:[a-f0-9]{32}$/.test(value.member_id)||
    readingStamp(value.observed_at)===null||!['clear-night','cloudy','exceptional','fog','hail','lightning','lightning-rainy','partlycloudy','pouring','rainy','snowy','snowy-rainy','sunny','windy','windy-variant'].includes(value.condition))return null;
  return {entity_id:value.entity_id,member_id:value.member_id,condition:value.condition,observed_at:value.observed_at};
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

// Display-only native deadline; no independent timer management.
function setTimerFact(facts,row,state,attributes){
  if(!facts)return;
  if(state==='paused'||state==='idle'){
    facts.set(row,{state});
    return;
  }
  const end=state==='active'&&timerEnd(attributes?.finishes_at);
  const deadline=end?Date.parse(attributes.finishes_at):NaN;
  if(Number.isFinite(deadline))facts.set(row,{deadline});
  else facts.delete(row);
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
  for(const key of ['title','artist','playlist']){
    const v=raw[key];
    if(text(v)&&v.length<=160&&!/[\x00-\x1f\x7f-\x9f]|:\/\/|^(?:x-rincon|spotify|data|file):/i.test(v))info[key]=v;
  }
  const sourceCaption=v=>text(v)&&v.length<=160&&v.trim()===v&&
    !/[\x00-\x1f\x7f-\x9f/\\]|^(?:x-rincon[^:]*|spotify|data|file|https?|smb|ftp|media-source):/i.test(v);
  if(info.playlist&&!sourceCaption(info.playlist))delete info.playlist;
  if(Array.isArray(raw.sources)&&raw.sources.length>0&&raw.sources.length<=64&&
     raw.sources.every(sourceCaption)&&new Set(raw.sources).size===raw.sources.length){
    info.sources=raw.sources.slice();info.sourcesLimited=raw.sources_limited===true;
  }
  if(raw.transport_blocked===true)info.transportBlocked=true;
  if(typeof raw.previous==='boolean'&&typeof raw.next==='boolean'){
    info.previous=!info.transportBlocked&&raw.previous;info.next=!info.transportBlocked&&raw.next;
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
    if(info.playlist)parts.push('Playlist '+info.playlist);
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
export function validKelvinRecipe(c,version=null){
  if(!c||typeof c!=='object'||Array.isArray(c)||
     !['min_kelvin','max_kelvin'].every(k=>Number.isSafeInteger(c[k]))||
     c.min_kelvin<1||c.min_kelvin>c.max_kelvin||c.max_kelvin>20000||
     typeof c.manual_guard!=='string'||!/^input_boolean\.[a-z0-9_]{1,192}$/.test(c.manual_guard))return false;
  if((version===null||version===2)&&Object.keys(c).length===4&&
     Number.isSafeInteger(c.kelvin)&&c.min_kelvin<=c.kelvin&&c.kelvin<=c.max_kelvin)return true;
  return (version===null||version===3)&&Object.keys(c).length===7&&c.time_basis==='ha_local_clock'&&
    Number.isSafeInteger(c.night_kelvin)&&Number.isSafeInteger(c.day_kelvin)&&
    1<=c.night_kelvin&&c.night_kelvin<=c.day_kelvin&&c.day_kelvin<=20000&&
    Array.isArray(c.anchors)&&c.anchors.length===4&&c.anchors.every((m,i)=>
      Number.isSafeInteger(m)&&m>=0&&m<1440&&(i===0||m>c.anchors[i-1]));
}
// Explicit example time ONLY. Exact integer smoothstep and half-up
// rounding, same bounded formula as HA's native V3 template.
export function kelvinAtClock(c,m){
  if(!validKelvinRecipe(c,3)||!Number.isSafeInteger(m)||m<0||m>=1440)return null;
  const [a,b,d,e]=c.anchors,span=m<b?b-a:m<=d?1:e-d;
  const x=m<b?Math.max(0,Math.min(span,m-a)):m<=d?1:Math.max(0,Math.min(span,e-m));
  const den=span*span*span,num=x*x*(3*span-2*x);
  const k=Math.floor((2*(c.night_kelvin*den+(c.day_kelvin-c.night_kelvin)*num)+den)/(2*den));
  return Math.max(c.min_kelvin,Math.min(c.max_kelvin,k));
}
// House clocks are not zone members. Join only owner evidence for the
// identical zone, rule revision, condition index and current source revisions.
function linkedClock(scope,eid,detail,draft,rules){
  if(!detail?.managed||detail.partial!==false||!draft||!Array.isArray(rules)||!Array.isArray(detail.steps))return null;
  const index=detail.steps.findIndex(s=>s?.clock_link===true);
  if(index<2)return null;
  const hit=rules.filter(r=>r?.zone_id===scope.zone_id&&r.label_id===scope.tag&&r.status==='snapshot'&&
    r.rule_id===eid&&r.revision===detail.revision&&r.partial===false&&Array.isArray(r.paths));
  if(hit.length!==1)return null;
  const paths=hit[0].paths,path=paths.find(p=>p?.path==='conditions/'+(index-1));
  const absolute=detail.steps[index+1]?.label==='time'?detail.steps[index+1]:null;
  if(paths.length!==(absolute?2:1)||paths[0]!==path)return null;
  if(absolute){
    const fixed=paths[1];
    if(![2,3].includes(detail.recipe_version)||fixed?.kind!=='time-condition'||fixed.logic||
       fixed.weekdays_restricted!==false||fixed.path!=='conditions/'+index||Object.hasOwn(fixed,'clock_offset_minutes')||
       ['after','before'].some(k=>fixed.bounds?.[k]?.clock!==absolute[k]))return null;
  }
  if(path?.kind!=='time-condition'||path.weekdays_restricted!==false||path.logic||
     path.path!=='conditions/'+(index-1))return null;
  const pair={};
  for(const key of ['after','before']){
    const b=path.bounds?.[key],s=draft.sources.get(b?.member_id);
    if(!s||s.kind!=='clock'||s.entity_id!==b.entity_id||s.revision!==b.revision||
       !/^(?:[01]\d|2[0-3]):[0-5]\d:00$/.test(s.value))return null;
    pair[key]=s.entity_id;
  }
  if(pair.after===pair.before)return null;
  const gate=detail.steps[index],offset=path.clock_offset_minutes;
  if(Object.hasOwn(path,'clock_offset_minutes')!==Object.hasOwn(gate,'clock_offset_minutes')||
     (offset!==undefined&&(!Number.isInteger(offset)||!offset||Math.abs(offset)>720||gate.clock_offset_minutes!==offset)))return null;
  return offset===undefined?pair:{...pair,time_offset_minutes:offset};
}

export function managedRecipe(detail,anchor,groups=[],clockPair=null){
  if(detail?.managed!==true||detail.partial!==false||!Array.isArray(detail.steps)||!Array.isArray(detail.edges))return null;
  if(detail.steps.some(s=>s?.clock_guard||s?.clock_link)){
    const steps=detail.steps,i=steps.findIndex(s=>s?.clock_guard===true),guard=steps[i],gate=steps[i+1],offset=clockPair?.time_offset_minutes;
    const shifted=offset!==undefined;
    if(shifted&&(!Number.isInteger(offset)||!offset||Math.abs(offset)>720||gate?.clock_offset_minutes!==offset)||
       !shifted&&Object.hasOwn(gate??{},'clock_offset_minutes'))return null;
    if(!clockPair||![1,2].includes(i)||detail.edges.length!==steps.length-1||
       !detail.edges.every((e,n)=>Array.isArray(e)&&e.length===2&&e[0]===n&&e[1]===n+1)||
       guard?.clock_guard!==true||guard.label!=='template'||gate?.clock_link!==true||gate.label!==(shifted?'template':'time')||
       ![guard,gate].every(s=>s.kind==='condition'&&s.entity===null&&Array.isArray(s.references)&&
         !s.references.length&&Object.keys(s).length===(shifted&&s===gate?6:5))||
       steps.some((s,n)=>n!==i&&n!==i+1&&(s.clock_guard||s.clock_link)))return null;
    const reduced=[...steps.slice(0,i),...steps.slice(i+2)];
    const base=managedRecipe({...detail,steps:reduced,edges:reduced.slice(1).map((_,n)=>[n,n+1])},anchor,groups);
    return base?.when==='entered'&&base.action==='light.turn_on'&&!base.music_script&&(!base.time_window||[2,3].includes(base.recipe_version))?
      {...base,time_helpers:{after:clockPair.after,before:clockPair.before},
       ...(shifted?{time_offset_minutes:offset}:{})}:null;
  }
  if(Object.hasOwn(detail,'recipe_version')||Object.hasOwn(detail,'color_temperature')){
    const c=detail.color_temperature,steps=detail.steps,guard=steps.at(-2),action=steps.at(-1);
    // Exact server-recognized linear V2 declaration (never discard an
    // unknown action/condition to make a simpler recipe editable).
    const version=detail.recipe_version;
    if(![2,3].includes(version)||!validKelvinRecipe(c,version)||steps.length<3||steps.length>5||
       detail.edges.length!==steps.length-1||!detail.edges.every((e,i)=>Array.isArray(e)&&e.length===2&&e[0]===i&&e[1]===i+1)||
       guard?.kind!=='condition'||guard.label!=='template'||guard.color_guard!==true||guard.entity!==null||guard.branch||
       !Array.isArray(guard.references)||guard.references.length!==2||
       !guard.references.includes(c.manual_guard)||!guard.references.includes(action?.entity)||
       Object.keys(guard).some(k=>!['kind','label','entity','references','color_guard'].includes(k))||
       action?.label!=='light.turn_on'||action.branch||
       (version===2?(action.kelvin!==c.kelvin||Object.hasOwn(action,'color_clock')):
         (action.color_clock!==true||Object.hasOwn(action,'kelvin')))||
       Object.keys(action).some(k=>!['kind','label','entity','references','helper','kelvin','color_clock'].includes(k))||
       steps.slice(0,-2).some(s=>Object.hasOwn(s,'color_guard')||Object.hasOwn(s,'kelvin')||Object.hasOwn(s,'color_clock')))return null;
    const {kelvin,color_clock,...withoutColor}=action;
    const core=[...steps.slice(0,-2),withoutColor];
    const {recipe_version,color_temperature,...legacy}=detail;
    const recipe=managedRecipe({...legacy,steps:core,edges:core.slice(1).map((_,i)=>[i,i+1])},anchor,groups);
    if(!recipe||recipe.when!=='entered'||recipe.action!=='light.turn_on'||recipe.music_script)return null;
    return {...recipe,recipe_version:version,color_temperature:version===3?{...c,anchors:c.anchors.slice()}:{...c}};
  }
  if(detail.steps.some(s=>Object.hasOwn(s,'kelvin')||Object.hasOwn(s,'color_guard')||Object.hasOwn(s,'color_clock')))return null;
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

// Configured macro arguments are not a graph step or timer effect. Only
// canonical native minutes can reuse the existing number-helper editor.
function adaptiveParameters(scope,detail,local,links){
  const d=detail?.adaptive_afterrun;
  if(!d||Object.keys(d).length!==5||d.zone_id!==scope.zone_id||d.label_id!==scope.tag||
     d.revision!==detail.revision||detail.managed!==false||!/^[a-f0-9]{64}$/.test(d.revision)||
     !Array.isArray(d.parameters)||!d.parameters.length||d.parameters.length>2)return [];
  const timer=local.get(d.timer?.entity_id),timerLink=links.get(timer?.entity_id);
  if(!timer||timer.domain!=='timer'||timer.device_id!==null||timer.snapshot_id!==scope.snapshot_id||
     Object.keys(d.timer).length!==2||timer.member_id!==d.timer.member_id||timerLink?.member_id!==timer.member_id)return [];
  const result=[],seenRoles=new Set(),seenMembers=new Set();
  for(const entry of d.parameters){
    const {role,entity_id,member_id,unit}=entry??{};
    const row=local.get(entity_id),link=links.get(entity_id);
    if(!row||row.domain!=='input_number'||row.device_id!==null||row.snapshot_id!==scope.snapshot_id||
       !['basisnachlauf','adaptives_maximum'].includes(role)||Object.keys(entry).length!==4||
       !/^registry:[a-f0-9]{32}$/.test(member_id)||row.member_id!==member_id||link?.member_id!==member_id||
       seenRoles.has(role)||seenMembers.has(member_id)||
       unit!==null&&(typeof unit!=='string'||unit.length>64||!unit.trim()||unit!==unit.trim()||
         /[\u0000-\u001f\u007f-\u009f]/.test(unit)))return [];
    const value=link.stock_member;
    const known=!['unknown','unavailable',undefined,null].includes(value.state);
    if(known&&(value.unit??null)!==unit)return [];
    seenRoles.add(role);seenMembers.add(member_id);
    result.push({role,row,unit,timer,editable:known&&Number.isFinite(value.numeric)&&value.numeric>=0&&unit==='min'&&value.unit==='min'});
  }
  return result;
}


// A native fixed timer branch is a configured sub-path, not a zone
// presence anchor, a timing model, an authority to edit, or a graph edge.
export function fixedTimerBinding(scope,detail,local,links){
  const d=detail?.fixed_timer_path;
  const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
  const keys=['zone_id','label_id','revision','source','timer','branches','timer_state',
    'idle_duration_seconds','status','all_writers_proven','write_supported'];
  if(!scope||!exact(d,keys)||d.zone_id!==scope.zone_id||d.label_id!==scope.tag||
     detail.managed!==false||d.revision!==detail.revision||!/^[a-f0-9]{64}$/.test(d.revision)||
     d.status!=='configured_partial'||d.all_writers_proven!==false||d.write_supported!==false||
     !exact(d.branches,['on','off'])||d.branches.on!=='timer.cancel'||d.branches.off!=='timer.start'||
     !['idle','active','paused','unknown','unavailable'].includes(d.timer_state)||
     d.idle_duration_seconds!==null&&
       (d.timer_state!=='idle'||!Number.isSafeInteger(d.idle_duration_seconds)||
        d.idle_duration_seconds<=0||d.idle_duration_seconds>2147483647))return null;
  const resolve=(entry,domain)=>{
    if(!exact(entry,['entity_id','member_id'])||!/^registry:[a-f0-9]{32}$/.test(entry.member_id))return null;
    const row=local.get(entry.entity_id),link=links.get(entry.entity_id);
    if(!row||row.domain!==domain||row.snapshot_id!==scope.snapshot_id||
       row.member_id!==entry.member_id||link?.member_id!==row.member_id||link.entity_id!==row.entity_id||
       link.registry_row?.id!==entry.member_id.slice(9)||
       row.entity_id!==entry.entity_id||!link.stock_member)return null;
    return {row,value:link.stock_member};
  };
  const source=resolve(d.source,'binary_sensor'),timer=resolve(d.timer,'timer');
  // No motion/occupancy class is inferred for a generic native binary input.
  if(!source||!timer||typeof source.row.device_id!=='string'||!source.row.device_id||
     timer.row.device_id!==null||!['on','off'].includes(source.value.state)||
     timer.value.state!==d.timer_state||source.row.member_id===timer.row.member_id)return null;
  return {source:source.row,timer:timer.row,path:d};
}

// Configuration references are independent of measured values and execution.
// Native light plans do not grant new members or replay a script.
function lightBindings(scope,detail,local,links){
  const c=detail?.light_context;
  if(!c||Object.keys(c).length!==5||c.zone_id!==scope.zone_id||c.label_id!==scope.tag||
     detail.managed!==false||c.revision!==detail.revision||!/^[a-f0-9]{64}$/.test(c.revision)||
     !Array.isArray(c.comparisons)||c.comparisons.length>24)return null;
  const resolve=(entry,domain)=>{
    if(!entry||Object.keys(entry).length!==3||!/^registry:[a-f0-9]{32}$/.test(entry.member_id))return null;
    const row=local.get(entry.entity_id),link=links.get(entry.entity_id);
    if(!row||row.domain!==domain||row.snapshot_id!==scope.snapshot_id||row.member_id!==entry.member_id||
       link?.member_id!==row.member_id||entry.unit!==null&&(typeof entry.unit!=="string"||
       !entry.unit.trim()||entry.unit!==entry.unit.trim()||entry.unit.length>64||/[\u0000-\u001f\u007f-\u009f]/.test(entry.unit)))return null;
    const value=link.stock_member;
    if(value.state&&!["unknown","unavailable"].includes(value.state)&&(value.unit??null)!==entry.unit)return null;
    return {row,unit:entry.unit};
  };
  const comparisons=[],seen=new Set();
  for(const item of c.comparisons){
    const src=resolve(item?.source,'sensor'),goal=resolve(item?.goal,'input_number');
    const key=[item?.kind,src?.row.member_id,goal?.row.member_id,item?.direction,item?.origin,item?.effect].join('|');
    if(!src||!goal||Object.keys(item).length!==7||seen.has(key)||
       !['light.turn_on','light.turn_off','request'].includes(item.effect)||
       !['below','above'].includes(item.direction)||!['condition','trigger'].includes(item.origin)||
       item.same_unit!==(src.unit===goal.unit)||
       !(item.kind==='lux_gate'&&src.unit==='lx'&&src.row.device_class==='illuminance'||
         item.kind==='percent_gate'&&src.unit==='%'&&src.row.device_class==null))return null;
    seen.add(key);
    comparisons.push({kind:item.kind,source:src,goal,direction:item.direction,origin:item.origin,effect:item.effect,
                      editable:item.effect!=='request'&&item.same_unit&&['lx','%'].includes(goal.unit)});
  }
  let plan=null;
  if(c.plan!==null){
    const raw=c.plan;
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
    const roles=raw.roles;
    const domains={main:'light',raw:'sensor',outside:'sensor',estimate:'sensor',candidate:'binary_sensor',
      latch:'input_boolean',presence:'binary_sensor',allowed:'input_boolean',hae:'input_boolean',
      manual:'input_boolean',owned_flag:'input_boolean',enable:'input_boolean',ref:'input_number',goal:'input_number'};
    if(raw.kind!=='declared_feedback'||Object.keys(raw).length!==4||!roles||
       Object.keys(roles).length!==Object.keys(domains).length||!Object.keys(domains).every(k=>Object.hasOwn(roles,k))||
       !Number.isSafeInteger(raw.other_total)||raw.other_total<1||raw.other_total>32||
       !Array.isArray(raw.others)||raw.others.length>raw.other_total)return null;
    const resolved={},used=new Set();
    for(const [role,domain] of Object.entries(domains)){
      if(roles[role]===null){resolved[role]=null;continue;}
      const item=resolve(roles[role],domain);
      if(!item||used.has(item.row.member_id)||
         ['raw','outside','estimate'].includes(role)&&(item.unit!=='lx'||item.row.device_class!=='illuminance'))return null;
      used.add(item.row.member_id);resolved[role]=item;
    }
    const others=[];
    for(const item of raw.others){
      const o=resolve(item,'light');
      if(!o||used.has(o.row.member_id))return null;
      used.add(o.row.member_id);others.push(o);
    }
    if(!resolved.main||!resolved.raw||resolved.ref?.unit!=='lx'||resolved.goal?.unit!=='%')return null;
    plan={kind:raw.kind,roles:resolved,others,otherTotal:raw.other_total};
  }
  return comparisons.length||plan?{comparisons,plan}:null;
}

function checkedMusicCatalog(raw){
  const key=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==3||!key(raw.revision)||
     !Number.isSafeInteger(raw.omitted)||raw.omitted<0||!Array.isArray(raw.choices)||!raw.choices.length||
     raw.choices.length+raw.omitted>160)return null;
  const seen=new Set(),choices=[];
  for(const item of raw.choices){
    if(!item||Object.keys(item).length!==2||!key(item.key)||seen.has(item.key)||!text(item.title)||item.title.length>160||
       !/^[\p{L}\p{N}\p{M}_ .,:;!?+&()\[\]'\u2019\u2013\u2014-]+$/u.test(item.title)||
       /^(?:https?|file|data|spotify|x-rincon[^:]*|media-source|smb|ftp):/i.test(item.title)||
       !/[\p{L}\p{N}]/u.test(item.title))return null;
    seen.add(item.key);choices.push(Object.freeze({key:item.key,title:item.title}));
  }
  return Object.freeze({revision:raw.revision,omitted:raw.omitted,choices:Object.freeze(choices)});
}
function nativeMusicPreview(detail,catalog,local,steps){
  const m=detail?.music_preview;
  if(!catalog||!m||typeof m!=='object'||Object.keys(m).length!==4||m.catalog!==catalog.revision||typeof m.binding!=='string'||!/^[a-f0-9]{64}$/.test(m.binding)||
     !m.plans||Object.keys(m.plans).length!==2||!Array.isArray(m.players)||m.players.length>32||
     new Set(m.players).size!==m.players.length)return null;
  const starts=steps.filter(s=>s.mediaIntent==='ein');
  if(!starts.length||starts.some(s=>s.controllerIds?.length!==2||
       [...s.controllerIds].sort().join('|')!==[...starts[0].controllerIds].sort().join('|')))return null;
  const byId=new Map([...local.values()].map(row=>[row.member_id,row]));
  const players=m.players.map(id=>byId.get(id));
  if(players.some(row=>row?.domain!=='media_player'))return null;
  const options=new Set(catalog.choices.map(c=>c.key)),plans={};
  const operations=new Set(['arm','blocked','favorite','keep','join','detach_idle','release','detach','unknown']);
  for(const intent of ['ein','aus']){
    const p=m.plans[intent];
    if(!p||Object.keys(p).length!==5||!operations.has(p.operation)||
       !(p.favorite===null||options.has(p.favorite))||typeof p.favorite_open!=='boolean'||
       typeof p.coordinator_open!=='boolean'||p.favorite_open&&p.favorite!==null||
       !(p.coordinator===null||typeof p.coordinator==='string'&&/^registry:[a-f0-9]{32}$/.test(p.coordinator))||
       p.coordinator_open&&p.coordinator!==null)return null;
    const coord=p.coordinator===null?null:byId.get(p.coordinator);
    if(coord&&coord.domain!=='media_player')return null;
    plans[intent]={operation:p.operation,favorite:p.favorite,favoriteOpen:p.favorite_open,
      coordinator:coord??null,coordinatorOpen:p.coordinator_open||p.coordinator!==null&&!coord};
  }
  return {catalog,players,plans,binding:m.binding,controllerIds:starts[0].controllerIds.slice()};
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

// Only the same local controller input pair and typed timer/helper steps
// can carry the server's literal zero/timeout metadata. No template evaluation.
function soundcloudAfterrun(detail,scope,local,refs,anchor,steps){
  const b=detail?.soundcloud_afterrun;
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==5||
     !['presence','gate','timer','helper','fallback_seconds'].every(k=>Object.hasOwn(b,k))||
     !Number.isSafeInteger(b.fallback_seconds)||b.fallback_seconds<0||b.fallback_seconds>86400)return null;
  const source=b.presence===scope.anchor?anchor:local.get(b.presence),gate=local.get(b.gate),
    timer=local.get(b.timer),helper=local.get(b.helper);
  if(!source||source!==anchor&&(source.domain!=='binary_sensor'||!refs.has(b.presence))||
     gate?.domain!=='input_boolean'||timer?.domain!=='timer'||helper?.domain!=='input_number'||
     ![b.gate,b.timer,b.helper].every(id=>refs.has(id)))return null;
  const starts=steps.filter(step=>step.mediaIntent==='ein');
  if(!starts.length||starts.some(step=>step.controllerIds?.length!==2||
       !step.controllerIds.includes(source.member_id)||!step.controllerIds.includes(gate.member_id))||
     !steps.some(step=>step.mediaIntent==='aus')||
     !steps.some(step=>step.kind==='action'&&step.operation==='timer.start'&&step.primary===timer.member_id)||
     !steps.some(step=>step.kind==='trigger'&&step.operation==='timer.finished'&&step.primary===timer.member_id)||
     !steps.some(step=>step.kind==='condition'&&step.operation==='numeric_state'&&step.primary===helper.member_id))return null;
  return {source,gate,timer,helper,fallback:b.fallback_seconds};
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
function nativePrograms(scope,input,programs,aggregates,unreportedLux,liveReports,musicCatalog,timeDraft,timeRules){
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
    const clockPair=linkedClock(scope,native_id,detail,timeDraft,timeRules);
    let partial=false,graph=null,anchor=false,blueprintRoles=[],adaptive=[],lighting=null,excerpt='';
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
          const caption=step.clock_link===true&&clockPair?'HA-Zeithelfer · ab '+clockPair.after+' · vor '+clockPair.before+
            (clockPair.time_offset_minutes?' · '+(clockPair.time_offset_minutes>0?'+':'')+clockPair.time_offset_minutes+' Min. HA-Ortszeit':''):timeCaption(step);
          if((step.clock_link||step.clock_guard)&&!clockPair)partial=true;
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
          if(step.clock_guard)label='Zeithelfer · gültige, unterschiedliche Grenzen erforderlich';
          if(detail.managed===true&&[2,3].includes(detail.recipe_version)&&validKelvinRecipe(detail.color_temperature,detail.recipe_version)){
            if(step.color_guard===true)label='Farb-/Handschutz · Licht aus, Handsperre frei, native Fähigkeiten gültig';
            if(detail.recipe_version===2&&step.kelvin===detail.color_temperature.kelvin)label+=' · '+step.kelvin+' K beim Einschalten';
            if(detail.recipe_version===3&&step.color_clock===true)label+=' · Tagesweiß '+detail.color_temperature.night_kelvin+'–'+
              detail.color_temperature.day_kelvin+' K nach HA-Ortszeit beim Einschalten';
          }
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
          let branchPath=null;
          if(Array.isArray(step.branch)&&step.branch.length>0&&step.branch.length<=7&&
             Array.from(step.branch).every(s=>text(s)&&/^(Wenn|Dann|Sonst|(?:Variante|Parallel) ([1-9]|[12][0-9]|3[0-2]))$/.test(s))){
            const path=branchPath=step.branch.join(' › ');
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
          // A display-only transition is distinct from the existing managed
          // presence change. It must not change rule matching or draft logic.
          const binaryState=v=>v===null||v==='on'||v==='off';
          const wireTransition=Object.hasOwn(step,'state_transition')?step.state_transition:
            {from:step.from??null,to:step.to??null};
          const transition=step.kind==='trigger'&&step.label==='state'&&wireTransition&&
            Object.keys(wireTransition).length===2&&binaryState(wireTransition.from)&&binaryState(wireTransition.to)&&
            wireTransition.from!==wireTransition.to&&members.some(m=>m.entity_id===scope.anchor||
              ['binary_sensor','input_boolean','switch'].includes(m.domain))?
            {from:wireTransition.from,to:wireTransition.to}:null;
          moduleSteps.push({operation:step.label,kind:step.kind,soundcloud,ids:ids.slice(),
            ...(transition?{transition}:{}),...(branchPath?{branch:branchPath}:{}),
            ...(Number.isSafeInteger(step.trigger_position)&&step.trigger_position>i+1?{triggerPosition:step.trigger_position}:{}),
            ...(change?{change}:{}),
            ...(caption&&step.label==='time'&&!step.clock_link?{window:[step.after,step.before]}:{}),
            primary,clock:!!caption,arm:Array.isArray(step.branch)?step.branch.at(-1):null,
            ...(step.original_only===true&&step.label==='numeric_state'&&detail.managed===false?{originalOnly:true}:{}),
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
    if(kind==='automation'&&graph&&graph.rule_revision===detail.revision){
      lighting=lightBindings(scope,detail,local,links);
      if(lighting){
        // Native goal helpers reuse existing rule input/editor navigation.
        // Measurement and diagnostic bindings never become causal edges.
        for(const entry of lighting.comparisons)if(entry.editable)refs.add(entry.goal.row.entity_id);
        if(lighting.plan){
          for(const role of ['ref','goal','main'])refs.add(lighting.plan.roles[role].row.entity_id);
        }
        roles.add('light');
      }
    }
    if(kind==='automation'&&roles.has('presence')){
      adaptive=adaptiveParameters(scope,detail,local,links);
      // The exact canonical helper is a configured rule input, not a causal
      // edge. Legacy/unknown units remain read-only metadata in this module.
      for(const binding of adaptive)if(binding.editable)refs.add(binding.row.entity_id);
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
    const mediaAfterrun=graph&&soundcloudAfterrun(detail,scope,local,refs,
      input.scopeAliasInput.presenceAnchor.alias,moduleSteps);
    const musicPreview=graph&&nativeMusicPreview(detail,musicCatalog,local,moduleSteps);
    const fixedTimerPath=kind==='automation'&&state==='on'?fixedTimerBinding(scope,detail,local,links):null;
    items.push({row,partial,graph,parameters,moduleSteps,blueprintRoles,adaptiveParameters:adaptive,lightBindings:lighting,...(fixedTimerPath?{fixedTimerPath}:{}),...(mediaAfterrun?{mediaAfterrun}:{}),...(musicPreview?{musicPreview}:{}),...(excerpt?{excerpt}:{}),...(directLight?{directLight}:{}),moduleRoles:[...roles],revision:graph?.rule_revision??null,
      startRevision:kind==='automation'&&/^[a-f0-9]{64}$/.test(detail?.revision)?detail.revision:null,
      recipe:graph&&!partial?managedRecipe(detail,scope.anchor,[...aggregates].filter(([,v])=>v.kind==='presence').map(([r])=>r.entity_id),clockPair):null,managed:kind==='automation'&&!!graph&&detail.managed===true,hasGraph:!!graph,anchor,references:[...refs].map(eid=>local.get(eid))});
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
        if(!roles.has(role))roles.set(role,{sources:new Set(),nodes:new Set(),triggers:new Map()});
        const binding=roles.get(role);
        binding.sources.add(r);
        binding.nodes.add(trigger.node.node_id);
        if(!binding.triggers.has(trigger))binding.triggers.set(trigger,new Set());
        binding.triggers.get(trigger).add(r);
      }
      const conditions=[...step.conditions];
      for(const [from,{sources,nodes,triggers}] of roles){
        nodes.add(node.node_id);
        for(const c of conditions)nodes.add(c.node.node_id);
        links.push({program,from,to,sources:[...sources],targets,node:node.node_id,
          // Reuse the already restricted trigger set and common preceding
          // conditions. Sibling alternatives never inherit another's sources.
          operation,branch:step.branch??null,
          triggerSteps:[...triggers].map(([t,rows])=>({node:t.node.node_id,operation:t.operation,
            sources:[...rows],transition:t.transition??null,...(t.triggerPosition?{position:t.triggerPosition}:{})})),
          conditionSteps:conditions.map(c=>c.node.node_id),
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
  const membership=climateReferenceMembershipText(climateReferenceMembership(zone,row));
  return {brainLabels,brainTime:metricStamp(time)===null?null:time,...(membership?{brainClimateMembership:membership}:{})};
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

// Resolve the selection against the very same admitted native light set.
// Unknown, virtual and group entities cannot masquerade as single leaves.
// The stored HA rule still names one exact target (leaf or native group).
export function selectedLightRefs(zone,target,selection){
  if(zone?.incomplete!==false||!Array.isArray(selection)||!selection.length||selection.length>255)return null;
  const {scope,input}=zone,rows=input.deviceContent.entity_metadata;
  const links=input.scopeAliasInput.preparation.registry_member_links;
  const get=id=>{
    const candidates=rows.filter(r=>r.entity_id===id&&r.domain==='light'&&r.snapshot_id===scope.snapshot_id);
    if(candidates.length!==1)return null;
    const row=candidates[0],exact=links.filter(l=>l.entity_id===id&&l.member_id===row.member_id);
    return exact.length===1&&/^registry:[a-f0-9]{32}$/.test(row.member_id)&&
      exact[0].registry_row?.id===row.member_id.slice(9)&&['on','off'].includes(exact[0].stock_member?.state)?row:null;
  };
  const expected=new Map();
  for(const item of selection){
    if(!item||Object.keys(item).length!==2||typeof item.entity_id!=='string'||expected.has(item.member_id))return null;
    const row=get(item.entity_id);
    if(!row||row.member_id!==item.member_id||zone.lightKinds?.get(row.member_id)!=='leaf')return null;
    expected.set(row.member_id,row);
  }
  const root=get(target);
  if(!root)return null;
  if(zone.lightKinds.get(root.member_id)==='leaf'){
    if(expected.size!==1||!expected.has(root.member_id))return null;
  }else if(zone.platforms.get(root.member_id)==='group'){
    const set=zone.lightSets?.get(root);
    if(!set?.entries?.includes(root)||!Array.isArray(set.members)||set.total!==expected.size||
       set.members.length!==expected.size||new Set(set.members).size!==set.members.length||
       set.members.some(row=>expected.get(row.member_id)!==row))return null;
  }else return null;
  return [...expected.values()].map(({entity_id,member_id})=>({entity_id,member_id})).sort((a,b)=>a.entity_id<b.entity_id?-1:a.entity_id>b.entity_id?1:0);
}

const reuseKinds=new Map([['presence','binary_sensor'],['lux','sensor'],['temperature','sensor'],
  ['humidity','sensor'],['climate','climate'],['presence_helper','input_boolean'],['timer','timer'],
  ['duration','input_number'],['duration_seconds','input_number'],['threshold','input_number'],['brightness','input_number']]);
function checkedReuse(scope,entries,anchor,registry,rows,programs){
  const empty={complete:false,candidates:[],anchorSources:null};
  if(!Array.isArray(entries))return empty;
  const records=entries.filter(r=>r?.zone_id===scope.zone_id||r?.label_id===scope.tag);
  if(records.length!==1)return empty;
  const record=records[0];
  if(record.zone_id!==scope.zone_id||record.label_id!==scope.tag||typeof record.complete!=='boolean'||
    !Array.isArray(record.candidates)||record.candidates.length>256)return empty;
  const byId=new Map(rows.map(row=>[row.entity_id,row])),byMember=new Map(rows.map(row=>[row.member_id,row]));
  const knownRules=new Map(programs.map(p=>[p.row.entity_id,p.revision!==null&&p.revision!==p.startRevision?null:p.startRevision]));
  const registryIds=new Map([...registry.values()].map(e=>[e.id,e.entity_id]));
  const seen=new Set(),members=new Set(),result=[];
  const id=(e,m)=>typeof e==='string'&&/^[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}$/.test(e)&&
    typeof m==='string'&&/^registry:[a-f0-9]{32}$/.test(m);
  const local=(ref,kind)=>{
    if(!Array.isArray(ref)||ref.length<1||ref.length>128)return null;
    const ids=new Set(),out=[];
    for(const r of ref){
      const row=byId.get(r?.entity_id);
      if(!row||row===anchor||ids.has(row)||row.member_id!==r.member_id||row.domain!==reuseKinds.get(kind)||
        !(kind==='presence'?['presence','occupancy','motion'].includes(row.device_class):
          row.device_class===(kind==='lux'?'illuminance':kind)))return null;
      ids.add(row);
      out.push({member_id:row.member_id,entity_id:row.entity_id});
    }
    return out;
  };
  for(const item of record.candidates){
    if(!item||item.zone_id!==scope.zone_id||item.label_id!==scope.tag||
      !id(item.entity_id,item.member_id)||seen.has(item.entity_id)||members.has(item.member_id)||
      item.entity_id===anchor.entity_id||item.member_id===anchor.member_id||
      domain(item.entity_id)!==reuseKinds.get(item.kind)||
      !['trigger','member','rule','area','device'].includes(item.basis)||
      !['group','shared','direct','roleCertain','reported','local'].every(k=>typeof item[k]==='boolean')||
      typeof item.name!=='string'||!item.name.trim()||item.name.length>192||
      /[\u0000-\u001f\u007f-\u009f]/.test(item.name)||!Array.isArray(item.rules)||item.rules.length>256)return empty;
    const row=byId.get(item.entity_id),same=byMember.get(item.member_id),native=registry.get(item.entity_id);
    if((row!==undefined)!==item.local||row!==same||native&&item.member_id!=='registry:'+native.id||
      item.direct&&!item.local||item.basis==='member'&&!item.local||
      registryIds.has(item.member_id.slice(9))&&registryIds.get(item.member_id.slice(9))!==item.entity_id)return empty;
    if(item.suggestedName!==null&&(typeof item.suggestedName!=='string'||item.suggestedName.length>192||
      !item.suggestedName.startsWith('PilotSuite · ')||/[\u0000-\u001f\u007f-\u009f]/.test(item.suggestedName)||
      !item.roleCertain||item.shared))return empty;
    const relations=new Set();
    for(const rule of item.rules){
      if(!rule||!/^automation\.[a-z0-9_]{1,192}$/.test(rule.entity_id)||
        typeof rule.revision!=='string'||!/^[a-f0-9]{64}$/.test(rule.revision)||
        knownRules.get(rule.entity_id)!==rule.revision||relations.has(rule.entity_id)||
        !['trigger','reference'].includes(rule.relation))return empty;
      relations.add(rule.entity_id);
    }
    if(item.basis==='trigger'&&!item.rules.some(r=>r.relation==='trigger')||
      item.basis==='rule'&&!item.rules.length)return empty;
    const sources=item.sources===null?null:local(item.sources,item.kind);
    if(item.sources!==null&&(!item.group||!sources))return empty;
    seen.add(item.entity_id);members.add(item.member_id);
    result.push({...item,sources});
  }
  // The census carries only registry-proven same-device relations. Match
  // both candidate identities inside the same zone and preserve uncertainty.
  const selected=new Map(result.filter(r=>r.kind==='climate'&&r.roleCertain).map(r=>[r.member_id,r]));
  const deviceId=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
  for(const item of result){
    if(item.climateDeviceId!==undefined&&(item.kind!=='climate'||!deviceId(item.climateDeviceId)||
       item.local&&byId.get(item.entity_id)?.device_id!==item.climateDeviceId))delete item.climateDeviceId;
  }
  for(const item of result){
    const p=item.thermostatPeer,thermo=selected.get(p?.member_id);
    if(p!==undefined&&(!['temperature','humidity'].includes(item.kind)||!item.roleCertain||
        !thermo||!deviceId(p.climateDeviceId)||p.entity_id!==thermo.entity_id||
        p.climateDeviceId!==thermo.climateDeviceId||
        item.local&&byId.get(item.entity_id)?.device_id!==p.climateDeviceId))delete item.thermostatPeer;
  }
  const sources=record.anchorSources===null?null:local(record.anchorSources,'presence');
  if(record.anchorSources!==null&&!sources)return empty;
  return {complete:record.complete,candidates:result,anchorSources:sources};
}
// One shared, snapshot-bound UI draft, not a second clock or a persistent policy.
// Owner-only bounded house source projection; freshness is display validity,
// not a computed weather/solar state or another clock.
export function houseContextReport(dto){
  const validStamp=v=>typeof v==='string'&&typeof readingStamp(v)==='number';
  if(dto?.schema!==1||!validStamp(dto.read_at)||!dto.sources||typeof dto.sources!=='object')return null;
  const roles=['sun','weather','lux','lux_mean','rain','temperature','humidity'];
  const statuses=['unbound','ambiguous','unavailable','stale','invalid','observed'];
  const sources={};
  for(const key of roles){
    const row=dto.sources[key],basis=key==='sun'?'native_sun':'native_label';
    const invalid=()=>({status:'invalid',basis});
    if(!row||row.basis!==basis||!statuses.includes(row.status)){sources[key]=invalid();continue;}
    if(row.status!=='observed'){sources[key]={status:row.status,basis};continue;}
    const v=row.values;
    if(!v||typeof v!=='object'||!validStamp(row.observed_at)||!validStamp(row.expires_at)||
       Date.parse(row.expires_at)<Date.parse(row.observed_at)||
       (key==='sun'?row.entity_id!=='sun.sun':key==='weather'?!/^weather\.[a-z0-9_]{1,192}$/.test(row.entity_id):
        !/^sensor\.[a-z0-9_]{1,192}$/.test(row.entity_id))){sources[key]=invalid();continue;}
    const values={};
    if(key==='sun'){
      if(!['above_horizon','below_horizon'].includes(v.horizon)){sources[key]=invalid();continue;}
      values.horizon=v.horizon;
      for(const field of ['next_rising','next_setting','next_dawn','next_dusk'])if(validStamp(v[field]))values[field]=v[field];
      for(const field of ['elevation','azimuth'])if(Number.isFinite(v[field]))values[field]=v[field];
    }else if(key==='weather'){
      if(!['clear-night','cloudy','exceptional','fog','hail','lightning','lightning-rainy','partlycloudy','pouring','rainy','snowy','snowy-rainy','sunny','windy','windy-variant'].includes(v.condition)){sources[key]=invalid();continue;}
      values.condition=v.condition;
      if(Number.isFinite(v.cloud_coverage)&&v.cloud_coverage>=0&&v.cloud_coverage<=100)values.cloud_coverage=v.cloud_coverage;
    }else{
      const units={lux:['lx'],lux_mean:['lx'],rain:['mm'],temperature:['°C','°F'],humidity:['%']};
      if(!Number.isFinite(v.value)||!units[key].includes(v.unit)||(['lux','lux_mean','rain','humidity'].includes(key)&&v.value<0)||
         key==='humidity'&&v.value>100){sources[key]=invalid();continue;}
      values.value=v.value;values.unit=v.unit;
      if(key==='lux_mean'&&Number.isFinite(v.age_coverage_ratio)&&v.age_coverage_ratio>=0&&v.age_coverage_ratio<=1)
        values.age_coverage_ratio=v.age_coverage_ratio;
    }
    sources[key]={status:'observed',basis,entity_id:row.entity_id,observed_at:row.observed_at,expires_at:row.expires_at,values};
  }
  const rows=Array.isArray(dto.lux_candidates)?dto.lux_candidates:[];
  let complete=dto.lux_candidates_complete===true&&rows.length<=192;
  const candidates=[],ids=new Set(),members=new Set(),validEntity=id=>typeof id==='string'&&/^[a-z_]+\.[a-z0-9_]{1,192}$/.test(id);
  for(const row of rows.slice(0,192)){
    if(!row||!/^sensor\.[a-z0-9_]{1,192}$/.test(row.entity_id)||!/^registry:[a-f0-9]{32}$/.test(row.member_id)||
      !/^[a-f0-9]{64}$/.test(row.revision)||typeof row.name!=='string'||row.name.length>160||
      !['sensor','aggregate','statistics','derived'].includes(row.kind)||![null,'lux','lux_mean'].includes(row.role)||
      ids.has(row.entity_id)||members.has(row.member_id)){complete=false;continue;}
    ids.add(row.entity_id);members.add(row.member_id);
    const status=statuses.includes(row.status)?row.status:'invalid';
    const value=status==='observed'&&validStamp(row.observed_at)&&validStamp(row.expires_at)&&
      Number.isFinite(row.values?.value)&&row.values.value>=0&&row.values.unit==='lx'?row.values.value:null;
    const source_ids=Array.isArray(row.source_ids)?[...new Set(row.source_ids.filter(validEntity))]:[];
    const consumers=Array.isArray(row.consumers)?row.consumers.filter(r=>r&&validEntity(r.entity_id)&&/^[a-f0-9]{64}$/.test(r.revision)):[];
    candidates.push({entity_id:row.entity_id,member_id:row.member_id,revision:row.revision,name:row.name,kind:row.kind,role:row.role,
      status:status==='observed'&&value===null?'invalid':status,value,expires_at:row.expires_at,
      source_ids,sources_complete:row.sources_complete===true&&source_ids.length===row.source_ids?.length,
      consumers,consumers_complete:false,firstBindingEligible:row.first_binding_eligible===true,record:structuredClone(row)});
  }
  const refs=candidates.filter(r=>r.role==='lux'),ref=refs.length===1?refs[0]:null;
  const sourcesBound=ref?.kind==='sensor'?[ref.entity_id]:ref?.sources_complete?ref.source_ids:null;
  const baseline=new Set(candidates.filter(r=>r.kind==='sensor'&&sourcesBound?.includes(r.entity_id)).map(r=>r.member_id));
  const baselineKnown=sourcesBound!==null&&sourcesBound!==undefined&&sourcesBound.length===baseline.size;
  if(!baselineKnown)baseline.clear();
  return {read_at:dto.read_at,sources,luxCandidates:candidates,luxCandidatesComplete:complete,
    luxSelection:{reference:ref?.member_id??'',originalReference:ref?.member_id??'',
      meanReference:candidates.filter(r=>r.role==='lux_mean').length===1?candidates.find(r=>r.role==='lux_mean').member_id:'',
      originalMeanReference:candidates.filter(r=>r.role==='lux_mean').length===1?candidates.find(r=>r.role==='lux_mean').member_id:'',
      sources:new Set(baseline),baseline,baselineKnown}};
}
// Snapshot evidence only: bind the admitted native status, not a sensor
// name, an area average or an independently chosen outside measurement.
function zoneAirReport(rows,scope,metadata,registry,states,context){
  if(!context||!Array.isArray(rows)||rows.length>128||
     ['temperature','humidity'].some(k=>!['unbound','observed'].includes(context.sources[k]?.status)))return null;
  const matches=rows.filter(r=>r?.zone_id===scope.zone_id||r?.label_id===scope.tag);
  if(matches.length!==1)return null;
  const r=matches[0];
  if(r.zone_id!==scope.zone_id||r.label_id!==scope.tag||!['trockener','feuchter'].includes(r.effect)||
     !Number.isFinite(r.difference_pp)||Math.abs(r.difference_pp)>100||r.difference_pp===0||
     (r.effect==='trockener')!==(r.difference_pp>0))return null;
  const member=metadata.find(m=>m.member_id===r.member_id&&m.domain==='sensor');
  if(!member||registry.get(member.entity_id)?.value_origin!=='template')return null;
  const state=states.get(member.entity_id);
  if(state?.state!=='Außenluft wäre '+r.effect||state.attributes?.restored||state.attributes?.assumed_state)return null;
  const times=[r.source_at,r.observed_at,context.read_at,r.expires_at,state.last_reported??state.last_updated];
  if(times.some(t=>readingStamp(t)===null))return null;
  const [source,observed,read,expiry,stamp]=times.map(Date.parse);
  if(stamp!==observed||source>observed||observed>read||read>=expiry||
     expiry>observed+300000||expiry>source+10800000)return null;
  let latest=null,spanUs=null;
  const hasLatest=Object.hasOwn(r,'latest_source_at'),hasSpan=Object.hasOwn(r,'source_span_us');
  if(hasLatest||hasSpan){
    if(!hasLatest||!hasSpan||readingStamp(r.latest_source_at)===null||
       !Number.isSafeInteger(r.source_span_us)||r.source_span_us<0||r.source_span_us>10800000000)return null;
    latest=Date.parse(r.latest_source_at);spanUs=r.source_span_us;
    // Publication truncates timestamps to milliseconds. The exact native
    // duration can differ from their difference by <1 ms, NOT a data-quality tolerance.
    if(latest<source||latest>observed||Math.abs(spanUs-(latest-source)*1000)>=1000)return null;
  }
  // Old snapshots can retain the native statement, never pretend a missing
  // span is zero or that a fresh model implies simultaneous measurements.
  return {effect:r.effect,pp:Math.abs(r.difference_pp),source,latest,spanUs,observed,read,expiry};
}

function zoneReferenceRole(rows,scope){
  if(!Array.isArray(rows))return null;
  const matches=rows.filter(r=>r?.zone_id===scope.zone_id&&r.label_id===scope.tag&&r.role==='zone-presence');
  if(matches.length!==1)return null;
  const item=matches[0],valid=r=>r&&/^binary_sensor\.[a-z0-9_]{1,192}$/.test(r.entity_id)&&
    /^registry:[a-f0-9]{32}$/.test(r.member_id)&&/^[a-f0-9]{64}$/.test(r.revision)&&r.retired!==true;
  if(!valid(item.configured_reference)||item.configured_reference.entity_id!==scope.anchor||item.configured_reference.member_id!=='registry:'+scope.zone_id.slice(8)||!Array.isArray(item.candidates))return null;
  const candidates=item.candidates.filter(valid);
  if(new Set(candidates.map(r=>r.member_id)).size!==candidates.length||new Set(candidates.map(r=>r.entity_id)).size!==candidates.length)return null;
  return {configured:item.configured_reference,candidates,complete:item.complete===true&&candidates.length===item.candidates.length,
    selection:item.configured_reference.member_id};
}
export function timePolicyDraft(sources){
  if(!Array.isArray(sources)||sources.length>96)return null;
  const valid=sources.filter(r=>r&&/^registry:[a-f0-9]{32}$/.test(r.member_id)&&/^[a-f0-9]{64}$/.test(r.revision)&&
    (r.kind==='tod'&&/^binary_sensor\.[a-z0-9_]{1,192}$/.test(r.entity_id)||r.kind==='clock'&&/^input_datetime\.[a-z0-9_]{1,192}$/.test(r.entity_id))&&
    typeof r.name==='string'&&r.name.length<=160);
  if(new Set(valid.map(r=>r.member_id)).size!==valid.length||new Set(valid.map(r=>r.entity_id)).size!==valid.length)return null;
  const admitted=new Map(valid.map(r=>[r.member_id,{...r}]));
  return {sources:admitted,house:new Map(),houseBounds:new Map(),zones:new Map(),revision:0};
}

// Owner-projected admission is deliberately independent of a device's
// temperature/humidity reading. Only an explicitly null native Area field
// and exact local registry candidate can acquire a first reference ticket.
function zoneClimateReferences(raw,scope,area,metadata,reporters,platforms,brainMembers){
  if(!Array.isArray(raw)||!area)return null;
  const matches=raw.filter(r=>r?.zone_id===scope.zone_id&&r.label_id===scope.tag);
  if(matches.length!==1||matches[0].area_id!==area.area_id)return null;
  const model=matches[0],local=new Map(metadata.map(r=>[r.entity_id,r]));
  const sameArea=new Map(reporters.map(r=>[r.entity_id,r]));
  const roles=new Map(),fields={temperature:'temperature_entity_id',humidity:'humidity_entity_id'};
  const ref=(eid,kind)=>{
    const row=local.get(eid),native=sameArea.get(eid);
    return row?.domain==='sensor'&&row.snapshot_id===scope.snapshot_id&&row.device_class===kind&&
      native?.member_id===row.member_id&&native.registry_id===row.member_id.slice(9)&&native.area_id===area.area_id?row:null;
  };
  // The effective member labels cannot distinguish a direct from a device
  // label. Reuse the separately proven original registry label projection.
  const sourceOrigin=row=>{
    const labels=brainMembers.get(row)?.brainLabels;
    if(labels?.entity?.some(item=>item.id===scope.tag))return 'direct';
    if(Array.isArray(labels?.entity)&&row.device_id&&labels.device?.some(item=>item.id===scope.tag))return 'device';
    return null;
  };
  for(const [role,field] of Object.entries(fields)){
    const info=model[role],free=Object.hasOwn(area,field)&&area[field]===null;
    if(!info||!['unbound','configured','unknown'].includes(info.status)||
       !Array.isArray(info.candidates)||info.candidates.length>256)return null;
    if(info.status!=='unbound'){
      // An existing (including unavailable or unresolved) native reference
      // is never a replacement candidate. Unknown is never a free field.
      if(info.candidates.length)return null;
      roles.set(role,{status:info.status,candidates:[]});continue;
    }
    if(!free)return null;
    const ids=new Set(),mids=new Set(),candidates=[];
    for(const c of info.candidates){
      if(!c||!/^sensor\.[a-z0-9_]{1,192}$/.test(c.entity_id)||!/^registry:[a-f0-9]{32}$/.test(c.member_id)||
         !/^[a-f0-9]{64}$/.test(c.revision)||!['sensor','group'].includes(c.kind)||
         !(role==='temperature'?['°C','°F'].includes(c.unit):c.unit==='%')||
         !Array.isArray(c.source_ids)||c.source_ids.length>128||new Set(c.source_ids).size!==c.source_ids.length||
         ids.has(c.entity_id)||mids.has(c.member_id))return null;
      const row=ref(c.entity_id,role);
      if(!row||row.member_id!==c.member_id)return null;
      const sources=c.source_ids.map(eid=>ref(eid,role));
      if(c.kind==='group'){
        if(platforms.get(row.member_id)!=='group'||sources.length<2||sources.some(r=>!r||r===row))return null;
      }else if(sources.length||platforms.get(row.member_id)==='group')return null;
      ids.add(c.entity_id);mids.add(c.member_id);
      candidates.push({...c,row,sources,origin:sourceOrigin(row),sourceOrigins:new Map(sources.map(r=>[r.member_id,sourceOrigin(r)]))});
    }
    roles.set(role,{status:info.status,candidates});
  }
  return {area_id:area.area_id,roles};
}
// A native area reference and its explicitly admitted current group
// membership own this comparison. It is not the free checkbox draft, a
// reconstructed historical roster, or a new connection to a thermostat.
function zoneClimateHistory(raw,scope,area,metadata,reporters,platforms,stateIndex){
  const result=new Map(),fields={temperature:'temperature_entity_id',humidity:'humidity_entity_id'};
  if(!Array.isArray(raw)||!area)return result;
  const matches=raw.filter(c=>c?.zone_id===scope.zone_id||c?.label_id===scope.tag);
  if(matches.some(c=>c.zone_id!==scope.zone_id||c.label_id!==scope.tag||
     c.area_id!==area.area_id||!Object.hasOwn(fields,c.role)))return result;
  const ref=(eid,kind,unit)=>{
    const rows=metadata.filter(row=>row.entity_id===eid);
    const row=rows.length===1?rows[0]:null;
    const native=reporters.filter(r=>r.entity_id===eid||r.member_id===row?.member_id);
    const sample=stateIndex.get(eid),attrs=sample?.attributes;
    return row?.domain==='sensor'&&row.snapshot_id===scope.snapshot_id&&row.device_class===kind&&
      /^registry:[a-f0-9]{32}$/.test(row.member_id)&&
      metadata.filter(r=>r.member_id===row.member_id).length===1&&native.length===1&&
      native[0].entity_id===eid&&native[0].member_id===row.member_id&&
      native[0].registry_id===row.member_id.slice(9)&&native[0].area_id===area.area_id&&
      native[0].snapshot_id===scope.snapshot_id&&native[0].domain==='sensor'&&native[0].device_class===kind&&
      attrs?.unit_of_measurement===unit&&
      ['restored','assumed_state'].every(k=>!Object.hasOwn(attrs,k)||attrs[k]===false)?row:null;
  };
  const id=eid=>typeof eid==='string'&&/^sensor\.[a-z0-9_]{1,192}$/.test(eid);
  for(const [role,field] of Object.entries(fields)){
    const candidates=matches.filter(c=>c.role===role);
    if(candidates.length!==1)continue;
    const c=candidates[0];
    if(Object.keys(c).length!==11||!id(c.entity_id)||area[field]!==c.entity_id||
       !/^registry:[a-f0-9]{32}$/.test(c.member_id)||!/^[a-f0-9]{64}$/.test(c.revision)||
       c.kind!=='aggregate'||c.sources_complete!==true||
       !(role==='temperature'?['°C','°F'].includes(c.unit):c.unit==='%')||
       !Array.isArray(c.source_ids)||c.source_ids.length<2||c.source_ids.length>8||
       c.source_ids.includes(c.entity_id)||!c.source_ids.every((eid,i)=>id(eid)&&(!i||c.source_ids[i-1]<eid)))continue;
    const row=ref(c.entity_id,role,c.unit),sources=c.source_ids.map(eid=>ref(eid,role,c.unit));
    if(!row||row.member_id!==c.member_id||!['group','min_max'].includes(platforms.get(row.member_id))||
       sources.some(r=>!r||r===row||isDerivedOrigin(platforms.get(r.member_id)))||
       new Set(sources.map(r=>r.member_id)).size!==sources.length)continue;
    result.set(role,Object.freeze({...c,row,sources:Object.freeze(sources),source_ids:Object.freeze([...c.source_ids])}));
  }
  return result;
}
// A read-only native reference alternative: independent of first binding,
// free group-mean drafts and history. Rebind every row to the owner scope.
export function zoneClimateAlternatives(raw,scope,area,metadata,reporters,platforms,stateIndex,historyRows){
  const result=new Map(),fields={temperature:'temperature_entity_id',humidity:'humidity_entity_id'};
  if(!Array.isArray(raw)||!area)return result;
  const matches=raw.filter(c=>c?.zone_id===scope.zone_id||c?.label_id===scope.tag);
  if(matches.some(c=>c.zone_id!==scope.zone_id||c.label_id!==scope.tag||
     c.area_id!==area.area_id||!Object.hasOwn(fields,c.role)))return result;
  const exact=(obj,keys)=>obj&&typeof obj==='object'&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
  const eid=x=>typeof x==='string'&&/^sensor\.[a-z0-9_]{1,192}$/.test(x);
  const mid=x=>typeof x==='string'&&/^registry:[a-f0-9]{32}$/.test(x);
  const ref=(id,kind,unit)=>{
    const rows=metadata.filter(row=>row.entity_id===id);
    const row=rows.length===1?rows[0]:null;
    const native=reporters.filter(r=>r.entity_id===id||r.member_id===row?.member_id);
    const attrs=stateIndex.get(id)?.attributes;
    return row?.domain==='sensor'&&row.snapshot_id===scope.snapshot_id&&row.device_class===kind&&mid(row.member_id)&&
      metadata.filter(r=>r.member_id===row.member_id).length===1&&native.length===1&&
      native[0].entity_id===id&&native[0].member_id===row.member_id&&native[0].registry_id===row.member_id.slice(9)&&
      native[0].area_id===area.area_id&&native[0].snapshot_id===scope.snapshot_id&&native[0].domain==='sensor'&&
      native[0].device_class===kind&&attrs?.unit_of_measurement===unit&&
      ['restored','assumed_state'].every(k=>!Object.hasOwn(attrs,k)||attrs[k]===false)?row:null;
  };
  const entry=(item,role,allowGroup)=>{
    if(!exact(item,['entity_id','member_id','revision','kind','unit','source_ids'])||!eid(item.entity_id)||!mid(item.member_id)||
      !/^[a-f0-9]{64}$/.test(item.revision)||!(role==='temperature'?['°C','°F'].includes(item.unit):item.unit==='%')||
      !Array.isArray(item.source_ids)||item.source_ids.length>8||!item.source_ids.every((id,i)=>eid(id)&&(!i||item.source_ids[i-1]<id)))return null;
    const row=ref(item.entity_id,role,item.unit);
    if(!row||row.member_id!==item.member_id)return null;
    const attrs=stateIndex.get(item.entity_id)?.attributes;
    const leaf=r=>r?.device_id&&!isDerivedOrigin(platforms.get(r.member_id))&&
      !['group_entities','group_members','source_entity_id','members','entity_id'].some(k=>Object.hasOwn(stateIndex.get(r.entity_id)?.attributes??{},k))&&
      ['is_group','is_hue_group'].every(k=>!Object.hasOwn(stateIndex.get(r.entity_id)?.attributes??{},k)||stateIndex.get(r.entity_id).attributes[k]===false);
    const sources=item.source_ids.map(id=>ref(id,role,item.unit));
    if(item.kind==='sensor'){
      if(sources.length||!leaf(row))return null;
    }else if(!allowGroup||item.kind!=='group'||!['group','min_max'].includes(platforms.get(row.member_id))||
      sources.length<2||sources.some(r=>!r||r===row||!leaf(r))||
      (Array.isArray(attrs?.entity_id)&&[...attrs.entity_id].sort().join('\0')!==item.source_ids.join('\0')))return null;
    return Object.freeze({...item,row,sources:Object.freeze(sources),source_ids:Object.freeze([...item.source_ids])});
  };
  for(const [role,field] of Object.entries(fields)){
    const found=matches.filter(c=>c.role===role);
    if(found.length!==1)continue;
    const c=found[0];
    if(!exact(c,['zone_id','label_id','area_id','role','configured_reference','candidates','effect','consumer_status','write_supported'])||
      c.effect!=='draft-only'||c.consumer_status!=='unknown'||c.write_supported!==false||
      !Array.isArray(c.candidates)||c.candidates.length<1||c.candidates.length>257)continue;
    const configured=entry(c.configured_reference,role,true),choices=c.candidates.map(item=>entry(item,role,false));
    if(!configured||area[field]!==configured.entity_id||
      choices.some(x=>!x||x.member_id===configured.member_id||x.unit!==configured.unit||
        configured.kind==='sensor'&&x.row.device_id===configured.row.device_id)||
      new Set(choices.map(x=>x.member_id)).size!==choices.length||new Set(choices.map(x=>x.entity_id)).size!==choices.length)continue;
    if(configured.kind==='group'){
      // Cross-check the separate existing native group/Recorder proof;
      // do not present a forged or changed source list on the alternative.
      const native=historyRows?.get(role);
      if(!native||native.row!==configured.row||native.unit!==configured.unit||
         native.source_ids.join('\0')!==configured.source_ids.join('\0'))continue;
    }
    result.set(role,Object.freeze({configured,candidates:Object.freeze(choices),area_id:area.area_id}));
  }
  return result;
}
// Health is a bounded server-supplied snapshot projection, not a local
// scanner. The UI binds its opaque handles to the same admitted membership
// as the zone cards. No new member, rule relation or physical cause.
const healthKinds=new Map([['report_unavailable','reported_unavailable'],['report_unknown','report_unknown'],['report_conflict','report_conflict']]);
const healthMember=/^registry:[a-f0-9]{32}$/;
const healthId=/^health:[a-f0-9]{32}$/;
const healthRelevance=new Map([['inventory_only',0],['configured_path',1],['configured_reference',2]]);
const healthCount=v=>Number.isSafeInteger(v)&&v>=0&&v<=20000;
const healthShape=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
function healthTally(r,zone=false){
  const keys=['counts','device_count','incident_count','functional_notice_count','inventory_notice_count','detail_count','detail_truncated'];
  if(!healthShape(r,zone?['zone_id',...keys]:keys)||
     !healthShape(r.counts,['total','reported','unavailable','unknown','conflict'])||
     !Object.values(r.counts).every(healthCount)||
     !['device_count','incident_count','functional_notice_count','inventory_notice_count','detail_count'].every(k=>healthCount(r[k]))||
     r.counts.total!==r.counts.reported+r.counts.unavailable+r.counts.unknown+r.counts.conflict||
     r.functional_notice_count+r.inventory_notice_count!==r.incident_count||r.detail_count>r.incident_count||
     r.detail_truncated!==(r.detail_count<r.incident_count)||r.detail_count>64||
     r.incident_count>r.counts.total||r.device_count>r.counts.total)return null;
  return Object.freeze({...r,counts:Object.freeze({...r.counts})});
}
const healthTime=t=>t===null||typeof t==='string'&&readingStamp(t)!==null;
const healthInvalid=()=>({scope_valid:false,stream_valid:false,as_of:null,summary:null,zones:new Map(),scopeMap:new Map(),incidents:[],
  incident_total:0,truncated:false,omitted:0,stale:new Set(),retired:false});
export function checkedHealth(raw,zones){
  if(raw===undefined)return null; // Non-owner and older snapshots do not offer Health.
  const empty=healthInvalid();
  if(!healthShape(raw,['schema','scope_valid','stream_valid','as_of','summary','zones','incidents','incident_total','truncated'])||
     raw.schema!==1||typeof raw.scope_valid!=='boolean'||typeof raw.stream_valid!=='boolean'||
     !healthTime(raw.as_of)||!healthCount(raw.incident_total)||typeof raw.truncated!=='boolean'||
     !Array.isArray(raw.zones)||!Array.isArray(raw.incidents)||raw.incidents.length>64)return empty;
  if(!raw.scope_valid)return empty;
  const summary=healthTally(raw.summary);
  if(!summary||summary.incident_count!==raw.incident_total||raw.incidents.length!==summary.detail_count||
     raw.truncated!==summary.detail_truncated||
     (raw.stream_valid&&raw.as_of===null)||(!raw.stream_valid&&(raw.incident_total||raw.incidents.length)))return empty;
  const byZone=new Map(zones.map(z=>[z.scope.zone_id,z])),byMember=new Map();
  for(const z of zones){
    const members=[...z.input.deviceContent.entity_metadata];
    const a=z.input.scopeAliasInput.presenceAnchor;
    if(a?.alias?.entity_id===z.scope.anchor&&a.scope?.snapshot_id===z.scope.snapshot_id)
      members.push({...a.alias,snapshot_id:z.scope.snapshot_id,domain:'binary_sensor',device_id:z.anchorReport?.device_id??null,label:a.alias.entity_id});
    for(const row of members){
      if(row.snapshot_id!==z.scope.snapshot_id||!healthMember.test(row.member_id??''))continue;
      if(!byMember.has(row.member_id))byMember.set(row.member_id,new Map());
      const indexed=byMember.get(row.member_id);
      indexed.set(z.scope.zone_id,indexed.has(z.scope.zone_id)?null:row);
    }
  }
  const tally=new Map();
  for(const item of raw.zones){
    const row=healthTally(item,true);
    if(!row||!byZone.has(row.zone_id)||tally.has(row.zone_id)||!raw.stream_valid&&row.incident_count)return empty;
    tally.set(row.zone_id,row);
  }
  const duplicates=new Map(),members=new Map();
  for(const i of raw.incidents){
    if(i&&typeof i.incident_id==='string')duplicates.set(i.incident_id,(duplicates.get(i.incident_id)??0)+1);
    if(i&&typeof i.member_id==='string')members.set(i.member_id,(members.get(i.member_id)??0)+1);
  }
  const incidents=[];
  for(const i of raw.incidents){
    if(!healthShape(i,['incident_id','member_id','zone_ids','kind','sample_at','sample_basis','intent','expectation','evidence','stages','status','relevance','zone_relevance'])||
       !healthId.test(i.incident_id??'')||!healthMember.test(i.member_id??'')||
       duplicates.get(i.incident_id)!==1||members.get(i.member_id)!==1||
       healthKinds.get(i.kind)!==i.status||i.intent!=='unknown'||i.expectation!=='none'||i.evidence!=='ha_report'||
       !Array.isArray(i.stages)||i.stages.length||!healthTime(i.sample_at)||
       !['ha_last_reported','ha_last_updated','unknown'].includes(i.sample_basis)||
       (i.sample_at===null)!==(i.sample_basis==='unknown')||
       !Array.isArray(i.zone_ids)||!i.zone_ids.length||i.zone_ids.length>256||new Set(i.zone_ids).size!==i.zone_ids.length||
       i.zone_ids.some(id=>!tally.has(id))||!healthShape(i.zone_relevance,i.zone_ids)||
       !healthRelevance.has(i.relevance)||i.zone_ids.some(id=>!healthRelevance.has(i.zone_relevance[id]))||
       healthRelevance.get(i.relevance)!==Math.max(...i.zone_ids.map(id=>healthRelevance.get(i.zone_relevance[id]))))continue;
    const rows=byMember.get(i.member_id);
    if(!rows||rows.size!==i.zone_ids.length||i.zone_ids.some(z=>!rows.get(z)))continue;
    const first=rows.get(i.zone_ids[0]);
    if(i.zone_ids.some(z=>rows.get(z).entity_id!==first.entity_id||rows.get(z).device_id!==first.device_id))continue;
    incidents.push(Object.freeze({...i,zone_ids:Object.freeze([...i.zone_ids]),
      zone_relevance:Object.freeze({...i.zone_relevance}),stages:Object.freeze([]),
      bindings:Object.freeze(i.zone_ids.map(id=>Object.freeze({zone:byZone.get(id),row:rows.get(id)})))}));
  }
  // The detail cap may omit notices, never imply more links/categories
  // than the server's own house- and zone-scoped counts.
  const fits=(r,list,zone=null)=>{
    const relevant=list.filter(i=>(zone?i.zone_relevance[zone]:i.relevance)!=='inventory_only').length;
    return list.length<=r.detail_count&&relevant<=r.functional_notice_count&&
      list.length-relevant<=r.inventory_notice_count&&
      (r.detail_truncated||list.length<r.detail_count||relevant===r.functional_notice_count);
  };
  if(!fits(summary,incidents)||[...tally.values()].some(z=>!fits(z,incidents.filter(i=>i.zone_ids.includes(z.zone_id)),z.zone_id)))return empty;
  return {...empty,scope_valid:true,stream_valid:raw.stream_valid,as_of:raw.as_of,summary,zones:tally,scopeMap:byZone,
    incidents:Object.freeze(incidents),incident_total:raw.incident_total,truncated:raw.truncated,
    omitted:raw.incidents.length-incidents.length};
}
// Never create/resolve an incident from a later state message. Preserve the
// original observation as older evidence; only a normal server snapshot can
// provide a new Health projection.
export function ageHealth(health,changes=null,retire=false){
  if(!health)return false;
  let changed=false;
  if(retire&&!health.retired){health.retired=true;changed=true;}
  for(const incident of health.incidents)if(changes?.has?.(incident.member_id)&&!health.stale.has(incident.incident_id)){
    health.stale.add(incident.incident_id);changed=true;
  }
  return changed;
}

// A non-streamed snapshot change can include an unavailable measurement
// without a direct state delta. Retire only the current claim of room
// measurement coverage, without guessing which sensor or reading changed.
// The flag belongs to this one snapshot's zone objects and is sticky.
export function ageRoomCoverage(zones,retire=false){
  if(retire!==true||!Array.isArray(zones))return false;
  let changed=false;
  for(const z of zones){
    if(z&&(z.roomCandidate===true||z.roomPilot===true||z.roomDashboard)&&z.roomMeasurementRetired!==true){
      z.roomMeasurementRetired=true;changed=true;
    }
  }
  return changed;
}

// Matter inventory belongs to this one admitted Health snapshot. No new
// scope, identities, graph or diagnostic model. Both projections must agree.
export function checkedHealthMatter(raw,health){
  if(!health?.scope_valid||!validMatterMap(raw)||raw.as_of!==health.as_of||
     raw.stream_valid!==health.stream_valid||
     raw.zones.length!==health.zones.size||raw.zones.length!==health.scopeMap.size)return null;
  const subset=(candidate,whole)=>!!whole&&candidate.device_count<=whole.device_count&&
    Object.keys(candidate.counts).every(k=>candidate.counts[k]<=whole.counts[k]);
  if(!subset(raw.inventory,health.summary)||raw.zones.some(z=>!health.scopeMap.has(z.zone_id)||
      !subset(z,health.zones.get(z.zone_id))))return null;
  const frozenCounts=r=>Object.freeze({...r,counts:Object.freeze({...r.counts})});
  return Object.freeze({...raw,inventory:frozenCounts(raw.inventory),
    zones:Object.freeze(raw.zones.map(frozenCounts)),map:Object.freeze({...raw.map})});
}
// The single intentional Dashboard read is bound by the caller to its
// already mounted owner snapshot. This admits display roles, never helpers
// for a write. Any stale or incomplete response is handled in the pilot.
export function acceptDashboardRoomStructure(zone,result,ref){
  const scope=zone?.scope;
  if(zone?.roomCandidate!==true||!text(ref)||result?.status!=='zone-services'||result.mode!=='room-structure'||
     result.ref!==ref||result.zone_id!==scope?.zone_id||result.label_id!==scope?.tag||
     result.room_pilot_active!==true||result.effect!=='none'||result.write_supported!==false)return false;
  const panel=result.room_structure;
  zone.roomDashboard=null;
  if(!panel||panel.zone_id!==scope.zone_id||panel.label_id!==scope.tag||
     !Array.isArray(panel.rooms)||!panel.rooms.length||panel.rooms.length>128||typeof panel.complete!=='boolean')return false;
  const ids=new Map(zone.input.deviceContent.entity_metadata.map(row=>[row.member_id,row]));
  const areas=new Set(),orders=new Set(),routes=new Set();
  const validRoute=x=>typeof x==='string'&&/^\/[a-z0-9_-]{1,128}\/[a-z0-9_-]{1,128}$/.test(x);
  for(const r of panel.rooms){
    if(!r||!text(r.area_id)||!text(r.name)||!zone.discovery_areas.includes(r.area_id)||
       areas.has(r.area_id)||!Number.isSafeInteger(r.order)||r.order<0||orders.has(r.order)||
       !['internal-roundtrip','external-view','external-unchecked'].includes(r.route_proof))return false;
    if(r.route_proof==='internal-roundtrip'&&(!validRoute(r.route)||!validRoute(r.back_path)||r.route===r.back_path||
          r.route.split('/')[1]!==r.back_path.split('/')[1])||
       r.route_proof==='external-view'&&(!validRoute(r.route)||r.back_path!==null)||
       r.route_proof==='external-unchecked'&&(r.route!==null||r.back_path!==null))return false;
    if(r.route!==null){
      if(routes.has(r.route))return false;
      routes.add(r.route);
    }
    areas.add(r.area_id);orders.add(r.order);
    const matches=(ref,domain,cls=null)=>{
      const row=ids.get(ref?.member_id);
      return row&&row.snapshot_id===scope.snapshot_id&&row.entity_id===ref.entity_id&&row.domain===domain&&
        zone.parts.get(row)===r.area_id&&(cls===null||row.device_class===cls);
    };
    if(r.presence!==null&&(!matches(r.presence,'binary_sensor')||!['occupancy','presence'].includes(ids.get(r.presence.member_id).device_class)))return false;
    const types={timer:['timer',null],helper:['input_boolean',null],temperature:['sensor','temperature'],
      humidity:['sensor','humidity'],lux:['sensor','illuminance']};
    if(!r.references||Object.keys(r.references).length!==5)return false;
    for(const [role,[domain,cls]] of Object.entries(types)){
      const list=r.references[role];
      if(!Array.isArray(list)||list.length>128||new Set(list.map(x=>x?.member_id)).size!==list.length||
         list.some(x=>!matches(x,domain,cls)))return false;
    }
    const measurement=r.native_measurements;
    if(!measurement||Object.keys(measurement).length!==2)return false;
    for(const kind of ['temperature','humidity']){
      const m=measurement[kind];
      if(!m||Object.keys(m).length!==2||m.reference!==null&&!matches(m.reference,'sensor',kind))return false;
      const ss=m.sources;
      if(ss!==null&&(!m.reference||!Array.isArray(ss)||ss.length<2||ss.length>128||
         new Set(ss.map(x=>x?.member_id)).size!==ss.length||ss.some(x=>x.member_id===m.reference.member_id||!matches(x,'sensor',kind))))return false;
    }
  }
  zone.roomDashboard={scope:{zone_id:scope.zone_id,label_id:scope.tag,revision:scope.revision,snapshot_id:scope.snapshot_id},
    ref,panel:structuredClone(panel)};
  return true;
}

// A room projection never widens the HA member set or introduces a command.
// All live values below are read from the exact already mounted zone members.
export function roomProjection(zone){
  const seed=zone?.roomSeed;
  const scope=zone?.scope;
  if(seed?.schema!==1||seed.zone_id!==scope?.zone_id||seed.label_id!==scope?.tag||
     !Array.isArray(seed.rooms)||seed.rooms.length>128||!Array.isArray(seed.other_areas)||
     seed.other_areas.length+seed.rooms.length>128||!seed.rooms.length&&!seed.other_areas.length||
     !Array.isArray(seed.shared_member_ids)||!Array.isArray(seed.unassigned_member_ids))return null;
  const rows=zone.input?.deviceContent?.entity_metadata??[];
  const byId=new Map(rows.map(r=>[r.member_id,r]));
  const links=new Map(zone.input.scopeAliasInput.preparation.registry_member_links.map(l=>[l.member_id,l]));
  const ids=new Set(),places=new Set(),scopeBase={zone_id:scope.zone_id,label_id:scope.tag,
    snapshot_id:scope.snapshot_id,revision:scope.revision};
  const known=id=>byId.get(id)?.snapshot_id===scope.snapshot_id;
  const value=id=>{
    const row=byId.get(id),link=links.get(id);
    return known(id)&&link?.entity_id===row.entity_id?link.stock_member:null;
  };
  function add(idsHere){
    if(!Array.isArray(idsHere)||idsHere.some(id=>!known(id)||ids.has(id)))return false;
    for(const id of idsHere)ids.add(id);
    return new Set(idsHere).size===idsHere.length;
  }
  function binary(id){
    const s=value(id)?.state;
    return ['on','off'].includes(s)?s:'unknown';
  }
  const memberRef=(r,local,domain,kind=null)=>{
    const row=byId.get(r?.member_id);
    return row&&local.has(row.member_id)&&row.entity_id===r.entity_id&&row.domain===domain&&
      (kind===null||row.device_class===kind)?row:null;
  };
  const blank=()=>({status:'open',member_id:null,entity_id:null,unit:null,value:null,coverage:null,source_ids:null});
  const metric=(descriptor,local,kind)=>{
    if(!descriptor)return blank();
    const row=memberRef(descriptor,local,'sensor',kind);
    if(!row)return blank();
    const opts=kind==='temperature'?['°C','°F']:kind==='humidity'?['%']:['lx'];
    const valid=s=>s&&opts.includes(s.unit)&&Number.isFinite(s.numeric)&&
      s.numeric>=(s.unit==='°C'?-273.15:s.unit==='°F'?-459.67:0)&&
      (s.unit!=='%'||s.numeric<=100)&&!['unknown','unavailable'].includes(s.state);
    const v=value(row.member_id);
    let coverage=null;
    const source=descriptor.source_ids;
    if(Array.isArray(source)&&source.length>=2&&source.length<=128&&new Set(source).size===source.length&&
        source.every(id=>id!==row.member_id&&local.has(id)&&byId.get(id)?.domain==='sensor'&&
          byId.get(id)?.device_class===kind))
      coverage={reported:source.filter(id=>valid(value(id))&&value(id).unit===v?.unit).length,total:source.length};
    return {status:valid(v)?'reported':'open',member_id:row.member_id,entity_id:row.entity_id,
      value:valid(v)?v.numeric:null,unit:valid(v)?v.unit:null,coverage,source_ids:coverage?source.slice():null};
  };
  const records=[];
  const dashboard=zone.roomDashboard??null;
  if(dashboard&&(!Object.keys(scopeBase).every(k=>dashboard.scope?.[k]===scopeBase[k])||
    !Array.isArray(dashboard.panel?.rooms)))return null;
  const confirmed=dashboard?null:zone.roomRoleSelection??null;
  if(confirmed!==null&&(!zone.roomCandidate||
       Object.keys(confirmed).length!==5||!Object.keys(scopeBase).every(k=>confirmed[k]===scopeBase[k])||
       !Array.isArray(confirmed.area_ids)||!confirmed.area_ids.length||new Set(confirmed.area_ids).size!==confirmed.area_ids.length||
       !confirmed.area_ids.every(id=>typeof id==='string')))return null;
  const offered=[...seed.rooms.map(record=>({record,qualified:true})),...seed.other_areas.map(record=>({record,qualified:false}))];
  for(const {record,qualified} of offered){
    const {area_id,name,member_ids}=record??{};
    if(!text(area_id)||!text(name)||!zone.discovery_areas.includes(area_id)||places.has(area_id)||
       !add(member_ids)||!Array.isArray(record.programs)||!Array.isArray(record.observed_program_refs)||
       !qualified&&(record.role!=='unconfirmed'||typeof record.possible_room!=='boolean'))return null;
    places.add(area_id);
    const local=new Set(member_ids);
    for(const id of local){
      const row=byId.get(id);
      // A native automation's area is its storage location, not its effect
      // scope. Its read-only role arrives below with its exact rule revision.
      if(row.domain!=='automation'&&zone.parts.get(row)!==area_id)return null;
    }
    const programs=record.programs.filter(p=>{
      const row=memberRef(p,local,'automation');
      return row&&['local','special'].includes(p.kind)&&/^[a-f0-9]{64}$/.test(p.revision)&&
        zone.programs.some(native=>native.row===row&&native.startRevision===p.revision&&
          (native.revision===null||native.revision===native.startRevision));
    });
    let presence={state:'unknown',member_id:null,source_ids:[],timer_id:null,coverage:'open'};
    const binding=record.presence;
    if(binding&&local.has(binding.member_id)&&byId.get(binding.member_id)?.domain==='input_boolean'&&
       local.has(binding.timer_id)&&byId.get(binding.timer_id)?.domain==='timer'&&Array.isArray(binding.source_ids)&&
       binding.source_ids.length>0&&new Set(binding.source_ids).size===binding.source_ids.length&&binding.source_ids.every(id=>
         local.has(id)&&byId.get(id)?.domain==='binary_sensor'&&['motion','occupancy','presence'].includes(byId.get(id)?.device_class))&&
       Array.isArray(binding.rule_ids)&&binding.rule_ids.length===3&&new Set(binding.rule_ids).size===3&&
       binding.rule_ids.every(id=>programs.some(p=>p.member_id===id)&&binary(id)==='on')){
      const report=binary(binding.member_id),source=binding.source_ids.map(binary);
      const timer=value(binding.timer_id)?.state;
      const positive=source.includes('on'),clear=source.every(s=>s==='off');
      // A reported boolean is a native result, but inconsistent or missing
      // required inputs do not establish local freedom. A running timer is
      // not a second local delay and is never started by this projection.
      const state=report==='on'&&(positive||clear&&timer==='active')?'on':
        report==='off'&&clear&&timer==='idle'?'off':'unknown';
      presence={state,member_id:binding.member_id,source_ids:binding.source_ids.slice(),
        timer_id:binding.timer_id,coverage:state!=='unknown'?'reported':'open'};
    }
    const observed=record.observed_program_refs.filter(p=>{
      if(p.kind!=='partial'||!/^[a-f0-9]{64}$/.test(p.revision))return false;
      const row=byId.get(p.member_id);
      if(!row||row.entity_id!==p.entity_id||row.domain!=='automation'||!known(p.member_id)||
         !zone.programs.some(n=>n.row===row&&n.startRevision===p.revision&&(n.revision===null||n.revision===n.startRevision)))return false;
      return [['input_member_ids','binary_sensor'],['helper_member_ids','input_boolean'],['timer_member_ids','timer'],['light_member_ids','light']].every(([key,domain])=>
        Array.isArray(p[key])&&p[key].length>0&&new Set(p[key]).size===p[key].length&&
        p[key].every(id=>local.has(id)&&byId.get(id)?.domain===domain));
    });
    const data={scope:{...scopeBase,area_id},name,member_ids:member_ids.slice(),presence,
      temperature:metric(record.temperature,local,'temperature'),humidity:metric(record.humidity,local,'humidity'),
      lux:metric(record.lux,local,'illuminance'),
      programs:programs.map(p=>({...p})),observed_program_refs:observed.map(p=>({...p})),
      possible_room:qualified||record.possible_room===true,
      role:qualified?'qualified':'unconfirmed'};
    records.push(data);
  }
  if(!add(seed.shared_member_ids)||!add(seed.unassigned_member_ids)||ids.size!==rows.length)return null;
  const dashboardByArea=new Map((dashboard?.panel.rooms??[]).map(r=>[r.area_id,r]));
  const selected=new Set(dashboard?dashboardByArea.keys():confirmed?.area_ids??[]);
  if(confirmed&&!Array.from(selected).every(a=>places.has(a)))return null;
  // A dashboard can explicitly establish a room whose only reporter is
  // currently unavailable. Keep its menu slot with unknown values.
  if(dashboard)for(const d of dashboard.panel.rooms){
    if(places.has(d.area_id))continue;
    if(!zone.discovery_areas.includes(d.area_id)||d.presence!==null||Object.values(d.references).some(list=>list.length))return null;
    records.push({scope:{...scopeBase,area_id:d.area_id},name:d.name,member_ids:[],
      presence:{state:'unknown',member_id:null,source_ids:[],timer_id:null,coverage:'open'},
      temperature:blank(),humidity:blank(),lux:blank(),programs:[],observed_program_refs:[],possible_room:true,role:'unconfirmed'});
  }
  const rooms=[],other_areas=[];
  for(const record of records){
    const isRoom=dashboard||confirmed?selected.has(record.scope.area_id):record.role==='qualified';
    if(isRoom&&dashboard){
      const d=dashboardByArea.get(record.scope.area_id),local=new Set(record.member_ids);
      // The Dashboard's native presence reference is a reported state, not
      // an assertion about the actual bool/Timer algorithm or effects.
      const native=memberRef(d.presence,local,'binary_sensor');
      const state=native?binary(native.member_id):'unknown';
      const presence={state,member_id:native?.member_id??null,source_ids:[],timer_id:null,
        coverage:state==='unknown'?'open':'reported',native_reference:!!native};
      // The selected native Area measurement is an independent current
      // proof. An old cached number must not survive role/UID/Area drift.
      const retain=(kind)=>{
        const measured=d.native_measurements[kind],value=record[kind],ref=measured.reference;
        if(!ref||value.member_id!==ref.member_id||value.entity_id!==ref.entity_id)return blank();
        const ss=measured.sources?.map(r=>r.member_id);
        return (Array.isArray(ss)&&Array.isArray(value.source_ids)&&ss.length===value.source_ids.length&&
          ss.every(id=>value.source_ids.includes(id)))?value:{...value,coverage:null,source_ids:null};
      };
      let lux=blank();
      const prior=record.lux;
      if(prior.member_id!==null&&d.references.lux.some(r=>r.member_id===prior.member_id&&r.entity_id===prior.entity_id))
        lux={...prior,coverage:null,source_ids:null};
      else if(prior.member_id===null&&d.references.lux.length===1)
        lux=metric({...d.references.lux[0],source_ids:null},local,'illuminance');
      rooms.push({...record,name:d.name,role:'dashboard',presence,lux,temperature:retain('temperature'),humidity:retain('humidity'),order:d.order,
        dashboard:{route:d.route,back_path:d.back_path,route_proof:d.route_proof,references:d.references}});
    }else if(isRoom)rooms.push(confirmed?{...record,role:'confirmed-display'}:record);
    else other_areas.push({...record,role:'unconfirmed'});
  }
  if(dashboard)rooms.sort((a,b)=>a.order-b.order);
  const scopeComplete=dashboard?dashboard.panel.complete===true&&seed.inventory_complete!==false:
    confirmed?seed.inventory_complete===true:seed.complete===true;
  const roleCoverageKnown=dashboard?dashboard.panel.complete===true:!!confirmed||!other_areas.some(a=>a.possible_room);
  const metricCoverageOpen=!roleCoverageKnown||seed.inventory_complete===false;
  const states=rooms.map(r=>r.presence.state);
  const localState=states.includes('on')?'on':scopeComplete&&states.length>0&&states.every(s=>s==='off')?'off':'unknown';
  const native=zone.input.scopeAliasInput.presenceAnchor;
  const nv=native?.record?.snapshot_id===scope.snapshot_id&&native.record.entity?.entity_id===scope.anchor?
    native.record.entity.state:null;
  const native_state=['on','off'].includes(nv)?nv:'unknown';
  function metricSummary(kind){
    const reported=rooms.filter(r=>r[kind].status==='reported');
    const units=new Set(reported.map(r=>r[kind].unit));
    const representatives=new Set(reported.map(r=>r[kind].member_id));
    const meanAllowed=reported.length>0&&units.size===1&&representatives.size===reported.length;
    const mean=meanAllowed?reported.reduce((n,r)=>n+r[kind].value,0)/reported.length:null;
    return {reported:reported.length,total:rooms.length,unit:meanAllowed?reported[0][kind].unit:null,
      value:mean,coverage_open:metricCoverageOpen,status:meanAllowed&&Number.isFinite(mean)?
      reported.length===rooms.length&&roleCoverageKnown?'reported':'partial':'open'};
  }
  const retired=zone.roomMeasurementRetired===true;
  const unverified=()=>({reported:null,total:rooms.length,unit:null,value:null,coverage_open:true,status:'open'});
  const temperature=retired?unverified():metricSummary('temperature');
  const humidity=retired?unverified():metricSummary('humidity');
  if(retired)for(const r of rooms)for(const kind of ['temperature','humidity','lux']){
    r[kind]={...r[kind],coverage:null,stale:true};
  }
  const lights={on:0,off:0,unknown:0,unclassified:0};
  for(const row of rows.filter(r=>r.domain==='light')){
    const kind=zone.lightKinds?.get(row.member_id);
    if(kind==='leaf')lights[binary(row.member_id)]++;
    else if(kind!=='group'&&kind!=='virtual')lights.unclassified++;
  }
  return {schema:1,scope:scopeBase,rooms,other_areas,shared_member_ids:seed.shared_member_ids.slice(),
    unassigned_member_ids:seed.unassigned_member_ids.slice(),complete:scopeComplete,...(retired?{metrics_current:false}:{}),role_confirmation:dashboard?'native-dashboard':confirmed?'explicit-display':'none',
    summary:{presence:{state:native_state,native_state,comparison_state:localState,
      mismatch:native_state!=='unknown'&&localState!=='unknown'&&native_state!==localState},
      temperature,humidity,lights}};
}

export function prepareHaZones({labels,entities,areas,devices,states,programs,music_catalog,brain_label_targets,brain_label_targets_limited,automation_hints,helper_hints,hints_incomplete,hint_limits,hint_diagnostics,anchor_review_available,sensor_groups,light_sets,zone_ends,reuse_review,house_weather,time_sources,native_time_rules,house_context,reference_roles,zone_climate_references,zone_climate_history,zone_climate_alternatives,zone_air,health:healthProjection,matter_map:matterProjection,room_projection:roomSeeds,room_pilot_candidates:roomCandidates,room_pilot_zones:roomPilotZones,discovery_areas:relations,incomplete=false},snapshot_id,marker='habitus_zone'){
  if(!text(snapshot_id)||!text(marker))throw new Error('HA_CONTEXT_MISSING');
  const hintLimits=typeof hints_incomplete==='boolean'?checkedHintLimits(hint_limits,hints_incomplete,anchor_review_available===true):null;
  const anchorReview=anchor_review_available===true&&!!hintLimits&&!hintLimits.extended&&!hintLimits.count&&
    (hintLimits.config_reads>0||hintLimits.source_reads===0)&&hintLimits.config_reads+hintLimits.source_reads<256;
  const hintDiagnostics=hints_incomplete===true?checkedDiagnostics(hint_diagnostics,hintLimits):null;
  const labelIndex=index(labels,'label_id'),stateIndex=index(states,'entity_id');
  const musicCatalog=checkedMusicCatalog(music_catalog);
  const areaIndex=index(areas,'area_id'),deviceIndex=index(devices,'id');
  const registry=index(entities,'entity_id'),validId=id=>typeof id==='string'&&/^[0-9a-f]{32}$/.test(id);
  index(entities.filter(e=>validId(e.id)),'id');
  const visible=e=>validId(e.id)&&e.disabled_by===null&&e.hidden_by===null&&
    stateIndex.has(e.entity_id)&&Array.isArray(e.labels)&&e.labels.every(text)&&
    new Set(e.labels).size===e.labels.length;
  const areaOf=e=>e.area_id??deviceIndex.get(e.device_id)?.area_id;
  const klass=e=>stateIndex.get(e.entity_id)?.attributes?.device_class??e.device_class??e.original_device_class;
  const candidates=[],zones=[],timeDraft=timePolicyDraft(time_sources),houseContext=houseContextReport(house_context);
  if(!labelIndex.has(marker))return {zones,reason:'marker_missing',excluded:0};
  const anchors=entities.filter(e=>domain(e.entity_id)==='binary_sensor'&&Array.isArray(e.labels)&&e.labels.includes(marker));
  for(const a of anchors){
    const tags=a.labels.filter(id=>id!==marker);
    if(!visible(a)||!['occupancy','presence'].includes(klass(a))||tags.length!==1||
       !labelIndex.has(tags[0])||anchors.filter(b=>b.labels.includes(tags[0])).length!==1)continue;
    candidates.push([a,tags[0]]);
  }
  // The admitted zone candidates share one immutable registry snapshot.
  // Classify each row once, retaining original entity order and the exact
  // explicit label membership (including intentionally shared members).
  // This index is local to this preparation, never reused for live reports.
  const rowsByTag=new Map(candidates.map(([,tag])=>[tag,[]]));
  if(rowsByTag.size)for(const e of entities){
    if(!visible(e)||!domains.has(domain(e.entity_id))||e.labels.includes(marker))continue;
    for(const tag of e.labels)rowsByTag.get(tag)?.push(e);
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
    const rows=rowsByTag.get(tag);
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
    const records=[],entity_metadata=[],reporter_metadata=[],cardReadings=new Map(),timerFacts=new Map(),platforms=new Map(),lightKinds=new Map(),nativeCategories=new Map(),sounds=new Map(),climateTargets=new Map(),climateHistoryUnits=new Map(),lightColors=new Map();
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
      if(['diagnostic','config'].includes(e.entity_category))nativeCategories.set(member_id,e.entity_category);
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
      if(row.domain==='timer'){
        setIdleMinutes(idleMinutes,row,stock_member.state,s.attributes);
        if(timer)setTimerFact(timerFacts,row,stock_member.state,s.attributes);
      }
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
      if(row.domain==='light'){
        const kind=['leaf','group','virtual','unknown'].includes(e.light_kind)?e.light_kind:'unknown';
        lightKinds.set(member_id,e.value_origin==='group'?'group':kind);
      }
      if(domain(entity_id)==='media_player')sounds.set(member_id,mediaOptions(stock_member.state,s.attributes));
      if(row.domain==='light'&&e.value_origin!=='group'&&e.platform!=='group'&&record){
        const color=lightColorReport(s.attributes?.color_info,stock_member.state);
        if(color)lightColors.set(row,color);
      }
      // Only a native single target can open the corresponding HA service.
      // This snapshot supplies neither climate feature flags nor min/max/step.
      // Never estimate bounds or turn a dual target into one temperature.
      if(row.domain==='climate'&&record&&['°C','°F'].includes(s.attributes?.temperature_unit)&&
        (!Object.hasOwn(s.attributes,'unit_of_measurement')||s.attributes.unit_of_measurement===s.attributes.temperature_unit)&&
        ['current_temperature','temperature','target_temp_low','target_temp_high'].some(k=>Number.isFinite(s.attributes[k])))
        climateHistoryUnits.set(member_id,s.attributes.temperature_unit);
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
    const native=nativePrograms(scope,input,programs,aggregates,unreportedLux,liveReports,musicCatalog,timeDraft,native_time_rules);
    const helperHints=helperTagHints(scope,entity_metadata,hints,native,helper_hints);
    const brainLabelTargets=localLabelTargets(scope,native,brain_label_targets);
    const ends=Array.isArray(zone_ends)?zone_ends.filter(r=>r?.zone_id===zone_id||r?.label_id===tag):[];
    const end=ends.length===1?ends[0]:null;
    const endScript=end?.zone_id===zone_id&&end.label_id===tag?
      entity_metadata.find(row=>row.domain==='script'&&row.entity_id===end.entity_id&&row.member_id===end.member_id&&
        registry.get(row.entity_id)?.labels.length===1)??null:null;
    const climateHistory=zoneClimateHistory(zone_climate_history,scope,area,entity_metadata,reporter_metadata,platforms,stateIndex);
    const seeds=Array.isArray(roomSeeds)?roomSeeds.filter(s=>s?.zone_id===zone_id||s?.label_id===tag):[];
    const roomSeed=seeds.length===1&&seeds[0].zone_id===zone_id&&seeds[0].label_id===tag?seeds[0]:null;
    const roomCandidate=Array.isArray(roomCandidates)&&roomCandidates.some(pair=>pair?.zone_id===zone_id&&pair?.label_id===tag);
    const roomPilot=Array.isArray(roomPilotZones)&&roomPilotZones.length===1&&roomPilotZones.some(pair=>pair?.zone_id===zone_id&&pair?.label_id===tag);
    zones.push({name,scope,input,roomCandidate,roomPilot,roomSeed,liveReports,brainMembers,anchorReport,endScript,incomplete,deviceLinks,parts,limits,idleMinutes,aggregates,cardReadings,timerFacts,mediaInfo:new Map(),platforms,lightKinds,nativeCategories,sounds,climateTargets,climateHistoryUnits,lightColors,unreportedLux,discovery_areas,
      lightSets:lightSets(scope,entity_metadata,platforms,light_sets),
      reuseReview:checkedReuse(scope,reuse_review,presenceAnchor.alias,registry,entity_metadata,native),
      hints,helperHints,brainLabelTargets,brainLabelTargetsLimited:brain_label_targets_limited===true,
      hintsIncomplete:hints_incomplete===true,hintLimits,hintDiagnostics,anchorReview,programs:native,
      air:zoneAirReport(zone_air,scope,entity_metadata,registry,stateIndex,houseContext),
      timeDraft,houseContext,referenceRole:zoneReferenceRole(reference_roles,scope),
      climateReference:zoneClimateReferences(zone_climate_references,scope,area,entity_metadata,reporter_metadata,platforms,brainMembers),
      climateAlternatives:zoneClimateAlternatives(zone_climate_alternatives,scope,area,entity_metadata,reporter_metadata,platforms,stateIndex,climateHistory),
      climateHistory,timeRules:Array.isArray(native_time_rules)?native_time_rules.filter(r=>r?.zone_id===zone_id&&r.label_id===tag&&r.status==='snapshot'&&
        /^[a-f0-9]{64}$/.test(r.revision)&&typeof r.rule_id==='string'&&Array.isArray(r.paths)&&
        native.some(p=>p.row.entity_id===r.rule_id&&p.startRevision===r.revision)):[]});
  }
  refreshPlayerCards(zones);
  for(const z of zones)z.title=zones.some(other=>other!==z&&other.name===z.name)?z.name+' · '+z.scope.tag:z.name;
  const health=checkedHealth(healthProjection,zones);
  if(health&&matterProjection!==undefined)health.matterMap=checkedHealthMatter(matterProjection,health);
  return {zones,reason:zones.length?null:'no_matching_zones',incomplete,excluded:anchors.length-zones.length,houseWeather:weatherReference(house_weather),health};
}

// Preserve HA's microseconds. Two state changes within the same millisecond
// must not compare equal, including an off/on edge on a shared light.
function readingStamp(s){
  if(typeof s!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(s))return null;
  const t=Date.parse(s),fraction=s.match(/\.(\d+)/)?.[1]??'';
  const stamp=t*1000+Number(fraction.padEnd(6,'0').slice(3));
  return Number.isSafeInteger(stamp)?stamp:null;
}

// Current HA effect evidence is a separate, optional read projection. A
// rule definition/start or ON-state alone never creates a proof. Rebind the
// server's source and target to the exact original members and graph of
// this mounted snapshot. current_at must name the latest accepted target
// reading, not only the original observed transition.
const effectStates=new Map([['input_boolean.turn_on','on'],['light.turn_on','on'],
  ['switch.turn_on','on'],['media_player.play_media','playing'],['media_player.media_play','playing']]);
const effectKeys=['zone_id','label_id','entity_id','revision','source_member_id','target_member_id',
  'operation','source_at','observed_at','current_at','state'];
const effectCursor=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const effectMember=s=>typeof s==='string'&&/^registry:[a-f0-9]{32}$/.test(s);
export function verifiedActiveEffects(zones,rows,events){
  const proven=new Map();
  // gap is historical. A post-reconnect scope may accept only new
  // witnesses explicitly bound to its own coherent snapshot epoch.
  const currentEpoch=events?.gap===true&&effectCursor(events.effect_epoch)&&events.effect_epoch===events.structure;
  const continuous=events?.gap===false&&events.effect_epoch===undefined;
  if(!Array.isArray(rows)||rows.length>4096||events?.connected!==true||(!continuous&&!currentEpoch)||
     !['signal','structure','revision','snapshot_revision'].every(k=>effectCursor(events[k])))return proven;
  const byZone=new Map(zones.map(z=>[z.scope.zone_id,z]));
  const keys=new Map(),targetClaims=new Map();
  for(const item of rows){
    if(!item||typeof item!=='object'||Array.isArray(item)||!effectMember(item.target_member_id))continue;
    const destKey=JSON.stringify([item.zone_id,item.target_member_id]);
    keys.set(destKey,(keys.get(destKey)??0)+1);
    // One original target observation cannot attest conflicting native
    // causes. Identical proof on eligible shared zones is allowed.
    const signature=JSON.stringify(effectKeys.slice(2).map(k=>item[k]));
    const prior=targetClaims.get(item.target_member_id);
    targetClaims.set(item.target_member_id,prior===undefined?signature:prior===signature?prior:null);
  }
  function liveMember(zone,id){
    const b=zone.liveReports.get(id);
    if(!b||b.row.member_id!==id||b.row.snapshot_id!==zone.scope.snapshot_id||
       b.link.member_id!==id||b.link.entity_id!==b.row.entity_id||
       id!=='registry:'+b.link.registry_row?.id||b.link.stock_member.id!==b.row.entity_id||
       b.report.member_id!==id||b.report.record.snapshot_id!==zone.scope.snapshot_id||
       b.report.record.entity?.entity_id!==b.row.entity_id||
       b.report.record.entity.state!==b.link.stock_member.state||
       zone.deviceLinks.get(b.link)?.row!==b.row||!Number.isSafeInteger(b.stamp))return null;
    return {row:b.row,stamp:b.stamp,state:b.link.stock_member.state};
  }
  for(const item of rows){
    if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).length!==effectKeys.length||
       !effectKeys.every(k=>Object.hasOwn(item,k)&&typeof item[k]==='string')||
       !effectMember(item.source_member_id)||!effectMember(item.target_member_id)||
       item.source_member_id===item.target_member_id||!effectCursor(item.revision)||
       !effectStates.has(item.operation)||effectStates.get(item.operation)!==item.state||
       keys.get(JSON.stringify([item.zone_id,item.target_member_id]))!==1||
       targetClaims.get(item.target_member_id)===null)continue;
    const z=byZone.get(item.zone_id);
    if(!z||z.scope.tag!==item.label_id)continue;
    const programs=z.programs.filter(p=>p.row.entity_id===item.entity_id&&p.row.domain==='automation');
    const p=programs[0];
    if(programs.length!==1||!p.hasGraph||p.partial!==false||
       p.row.snapshot_id!==z.scope.snapshot_id||p.revision!==item.revision||
       p.graph.rule_id!==item.entity_id||p.graph.rule_revision!==item.revision)continue;
    const steps=p.moduleSteps,trigger=steps?.[0];
    if(!Array.isArray(steps)||steps.length<2||steps.length>16||
       p.graph.nodes?.length!==steps.length||p.graph.edges?.length!==steps.length-1||
       !p.graph.edges.every((edge,i)=>edge.from_node_id===p.graph.nodes[i]?.node_id&&
         edge.to_node_id===p.graph.nodes[i+1]?.node_id))continue;
    if(!trigger||trigger.kind!=='trigger'||trigger.operation!=='state'||trigger.arm||
       trigger.primary!==item.source_member_id||trigger.ids.length!==1||
       trigger.ids[0]!==item.source_member_id)continue;
    const matches=steps.filter(step=>step.kind==='action'&&!step.arm&&step.operation===item.operation&&
       step.primary===item.target_member_id&&step.ids.length===1&&step.ids[0]===item.target_member_id);
    if(matches.length!==1)continue;
    let source=liveMember(z,item.source_member_id);
    // A native zone presence anchor is a report-only source. Its proof
    // may support an existing target spoke but never adds a drawable node.
    if(!source){
      const a=z.anchorReport;
      if(a?.member_id===item.source_member_id&&a.alias===currentAnchor(z)&&
         a.source===z.input.scopeAliasInput.presenceAnchor&&a.source.record===a.report&&
         a.report.snapshot_id===z.scope.snapshot_id&&a.report.entity?.entity_id===z.scope.anchor&&
         Number.isSafeInteger(a.stamp))
        source={row:{member_id:a.member_id,entity_id:a.alias.entity_id,domain:'binary_sensor'},
          stamp:a.stamp,state:a.report.entity.state};
    }
    const target=liveMember(z,item.target_member_id);
    const began=readingStamp(item.source_at),observed=readingStamp(item.observed_at),current=readingStamp(item.current_at);
    if(!source||!target||!['binary_sensor','input_boolean'].includes(source.row.domain)||
       !p.references.includes(target.row)||
       target.row.domain!==item.operation.split('.')[0]||z.platforms.get(item.target_member_id)==='group'||
       // Mirror the existing native E13 gate for explicitly known grouped
       // or virtual lights. Unknown legacy kind is not a new leaf assertion.
       ['group','virtual'].includes(z.lightKinds.get(item.target_member_id))||
       target.state!==item.state||!['on','off'].includes(source.state)||
       source.row.domain==='input_boolean'&&source.state!=='on'||
       began===null||observed===null||current===null||began>observed||observed>current||
       source.stamp<began||target.stamp!==current)continue;
    const held=proven.get(p)??[];
    held.push(Object.freeze({program:p,target:target.row,source_member_id:item.source_member_id,
      key:JSON.stringify(effectKeys.map(k=>item[k])),
      // One presentation of the existing verified witness, not a second
      // proof test or native event exposure. Source and confirmation times
      // are supplied; intermediate start/service timestamps are not.
      evidence:Object.freeze({key:targetClaims.get(item.target_member_id),
        source_entity_id:source.row.entity_id,source_at:item.source_at,
        operation:item.operation,state:item.state,observed_at:item.observed_at,current_at:item.current_at})}));
    proven.set(p,held);
  }
  return proven;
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
        // A live report cannot add a new colour capability or reintroduce a
        // previous target after a mismatch. A fresh snapshot resolves it.
        const before=zone.lightColors?.get(row);
        if(before){
          const after=lightColorReport(s.attributes.color_info,next.state);
          if(after&&JSON.stringify([before.modes,before.kelvin])===JSON.stringify([after.modes,after.kelvin]))zone.lightColors.set(row,after);
          else zone.lightColors.delete(row);
        }
      }else if(row.domain==='input_number'){
        if(known){
          const range=zone.limits.get(row);
          if(!range||next.unit!==unit||!Number.isFinite(next.numeric)||
            ['min','max','step'].some(key=>range[key]!==s.attributes[key])||
            next.numeric<range.min||next.numeric>range.max)continue;
        }
      }else if(row.domain==='timer'){
        setIdleMinutes(zone.idleMinutes,row,next.state,s.attributes);
        setTimerFact(zone.timerFacts,row,next.state,s.attributes);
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
    events:result.events,eligible:result.eligible,starts:result.starts,running:result.running,timing_models:result.timing_models,active_effects:result.active_effects};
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
const adaptiveHintRoles=new Set(['basisnachlauf','adaptives_maximum']);
const lightHintRoles=new Set(['tageslicht_schaetzer','tageslicht_kandidat']);
const hintDomains=new Map([...blueprintDomains,['buch','input_text'],['impulsbuch','input_text'],
  ...[...adaptiveHintRoles].map(role=>[role,'input_number']),['tageslicht_schaetzer','sensor'],['tageslicht_kandidat','binary_sensor']]);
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
    if(lightHintRoles.has(item.role)){
      const matches=programs.filter(p=>p.row.entity_id===item.automation&&p.row.snapshot_id===scope.snapshot_id&&
        p.lightBindings?.plan&&p.startRevision===item.revision);
      if(matches.length!==1||!/^[a-f0-9]{64}$/.test(item.revision)||Object.keys(item).length!==5)continue;
    }
    if(adaptiveHintRoles.has(item.role)){
      const matches=programs.filter(p=>p.row.entity_id===item.automation&&p.row.snapshot_id===scope.snapshot_id&&
        p.moduleRoles.includes('presence')&&p.startRevision===item.revision);
      if(matches.length!==1||!/^([a-f0-9]{64})$/.test(item.revision)||Object.keys(item).length!==5)continue;
    }
    const key=item.automation+'|'+item.role;
    result.set(key,result.has(key)?null:item);
  }
  return [...result.values()].filter(Boolean);
}
