/** Pure normalization: the caller independently authorizes an exact scope before and after the read. */
const WINDOW_MS=7200000;
const MAX_ROWS=1500;
const MAX_TOTAL=6000;
const MAX_DISPLAY=160;
const ANCHOR=/^binary_sensor\.[a-z0-9_]{1,128}$/;
const LIGHT=/^light\.[a-z0-9_]{1,128}$/;
const ISO_ZONE=/(?:Z|[+-]\d\d:\d\d)$/;
const stateOf=row=>{
  const value=row?.s??row?.state;
  return value==='on'||value==='off'?value:null;
};

export function normalizeLegacyZoneHistory(raw,{anchor,lights,names,start,end,includeEntity=false}={}){
  return normalizeZoneHistory(raw,{anchor,lights,names,start,end,includeEntity});
}

// The internal exact-microsecond path accepts only the already validated
// private samples of the selected stock projector. Legacy input remains ms.
function normalizeZoneHistory(raw,{anchor,lights,names,start,end,includeEntity=false}={},exactMicros=false){
  if(typeof anchor!=='string'||!ANCHOR.test(anchor)||!Array.isArray(lights)||lights.length>32||
    lights.some(id=>typeof id!=='string'||!LIGHT.test(id))||new Set(lights).size!==lights.length||
    !Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end>8.64e15||end-start!==WINDOW_MS||
    !raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const first=exactMicros?start*1000:start,last=exactMicros?end*1000:end;
  if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last))return null;
  const ids=new Set([anchor,...lights]);
  if(Object.keys(raw).some(id=>!ids.has(id)))return null;
  const events=[];
  let gaps=0,total=0;
  for(const id of ids){
    const rows=Object.hasOwn(raw,id)?raw[id]:null;
    if(rows===null){++gaps;continue;}
    if(!Array.isArray(rows)||rows.length>MAX_ROWS||(total+=rows.length)>MAX_TOTAL)return null;
    if(!rows.length){++gaps;continue;}
    const points=[];
    for(const row of rows){
      const rawStamp=row?.lu??row?.last_updated;
      const at=exactMicros?rawStamp:typeof rawStamp==='number'?Math.round(rawStamp*1000):
        typeof rawStamp==='string'&&ISO_ZONE.test(rawStamp)?Date.parse(rawStamp):NaN;
      // The record cannot be ordered. Do not bridge over it: omit this series.
      if(!Number.isSafeInteger(at)||at<first||(exactMicros?at>=last:at>last)||(row?.ei!==undefined&&row.ei!==id)||(row?.entity_id!==undefined&&row.entity_id!==id)){
        points.length=0;break;
      }
      points.push({at,state:stateOf(row)});
    }
    if(!points.length){++gaps;continue;}
    points.sort((a,b)=>a.at-b.at);
    const name=names&&Object.hasOwn(names,id)&&typeof names[id]==='string'&&names[id].trim()&&names[id].length<=128?
      names[id]:id===anchor?'Zonenpräsenz':id;
    let previous=null;
    for(let i=0;i<points.length;){
      const {at,state}=points[i++];
      let consistent=state!==null;
      while(i<points.length&&points[i].at===at){
        if(points[i++].state!==state)consistent=false;
      }
      if(!consistent){++gaps;previous=null;continue;}
      // First point (including after a gap) is only a baseline, never a transition.
      if(previous!==null&&previous!==state){
        const label=id===anchor?(state==='on'?'Anwesend':'Nicht anwesend'):(state==='on'?'Ein':'Aus');
        const iso=new Date(exactMicros?Math.floor(at/1000):at).toISOString();
        const stamp=exactMicros?iso.slice(0,-1)+String(at%1000).padStart(3,'0')+'Z':iso;
        events.push({time:at,at:stamp,label:name+' · '+label,kind:'Beobachtet',
          ...(includeEntity&&id!==anchor?{entity:id}:{})});
      }
      previous=state;
    }
  }
  events.sort((a,b)=>b.time-a.time||a.label.localeCompare(b.label,'de'));
  return {zone:anchor,timeline:events.slice(0,MAX_DISPLAY).map(({time,...row})=>row),
    actions:[],gaps,truncated:events.length>MAX_DISPLAY};
}

// Full, one-entity Recorder history only. Attributes outside these few fields
// neither leave this projection nor become application evidence.
export function normalizeLegacyDimHistory(raw,{entity,start,end}={}){
  if(typeof entity!=='string'||!LIGHT.test(entity)||!raw||typeof raw!=='object'||Array.isArray(raw)||
     Object.keys(raw).some(id=>id!==entity)||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||
     start<0||end>8.64e15||end-start!==WINDOW_MS)return null;
  const samples=Object.hasOwn(raw,entity)?raw[entity]:[];
  if(!Array.isArray(samples)||samples.length>MAX_ROWS)return null;
  const points=[];
  let previousStamp=-1;
  for(const sample of samples){
    const stamp=sample?.lu??sample?.last_updated;
    const at=typeof stamp==='number'?Math.round(stamp*1000):
      typeof stamp==='string'&&ISO_ZONE.test(stamp)?Date.parse(stamp):NaN;
    if(!Number.isSafeInteger(at)||at<start||at>end||at<previousStamp||
       (sample?.ei!==undefined&&sample.ei!==entity)||(sample?.entity_id!==undefined&&sample.entity_id!==entity))return null;
    previousStamp=at;
    const value=sample.s??sample.state,attrs=sample.a??sample.attributes;
    const trusted=attrs&&typeof attrs==='object'&&!Array.isArray(attrs)&&!attrs.restored&&!attrs.assumed_state&&
      !Object.hasOwn(attrs,'entity_id');
    const brightness=trusted&&value==='on'&&Number.isInteger(attrs.brightness)&&attrs.brightness>=1&&attrs.brightness<=255?
      attrs.brightness:null;
    points.push({at,value:trusted&&value==='off'?'off':brightness===null?'unknown':'on',brightness});
  }
  let gaps=0,last=null;const changes=[];
  for(let i=0;i<points.length;){
    const {at,value,brightness}=points[i++];let known=value!=='unknown';
    while(i<points.length&&points[i].at===at){
      const other=points[i++];if(other.value!==value||other.brightness!==brightness)known=false;
    }
    if(!known){gaps++;last=null;continue;}
    if(value==='off'){last=null;continue;}
    if(last!==null&&last!==brightness)changes.push({at:new Date(at).toISOString(),before:last,after:brightness});
    last=brightness;
  }
  return {entity,changes:changes.slice(-80).reverse(),gaps,truncated:changes.length>80};
}

// Positive co-observations only: do not infer missing switches, causes, or
// continuity beyond the available Recorder samples.
export function normalizeLegacyHabitusHistory(raw,{anchor,entity,start,end}={}){
  if(typeof anchor!=='string'||!ANCHOR.test(anchor)||typeof entity!=='string'||!LIGHT.test(entity)||
     !raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(id=>id!==anchor&&id!==entity)||
     !Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end>8.64e15||end-start!==WINDOW_MS)return null;
  let gaps=0;
  function points(id){
    const sample=Object.hasOwn(raw,id)?raw[id]:[];
    if(!Array.isArray(sample)||sample.length>MAX_ROWS)return null;
    const result=[];
    let last=-1;
    for(const row of sample){
      const updated=row?.lu??row?.last_updated;
      const at=typeof updated==='number'?Math.round(updated*1000):
        typeof updated==='string'&&ISO_ZONE.test(updated)?Date.parse(updated):NaN;
      if(!Number.isSafeInteger(at)||at<start||at>end||at<last||(row.ei!==undefined&&row.ei!==id)||
         (row.entity_id!==undefined&&row.entity_id!==id))return null;
      last=at;
      const attrs=row.a??row.attributes,value=row.s??row.state;
      const allowed=attrs&&typeof attrs==='object'&&!Array.isArray(attrs)&&!attrs.restored&&!attrs.assumed_state&&
        !Object.hasOwn(attrs,'entity_id')&&(id!==anchor||['occupancy','presence'].includes(attrs.device_class));
      const changed=row.lc??row.last_changed??updated;
      const since=typeof changed==='number'?Math.round(changed*1000):
        typeof changed==='string'&&ISO_ZONE.test(changed)?Date.parse(changed):NaN;
      const state=allowed&&Number.isSafeInteger(since)&&since<=at&&['on','off'].includes(value)?value:null;
      const previous=result.at(-1);
      if(previous?.at===at){
        if(previous.state!==state||previous.since!==since)previous.state=null;
      }else result.push({at,since,state});
    }
    gaps+=result.filter(row=>row.state===null).length;
    return result;
  }
  const presence=points(anchor),lights=points(entity);
  if(!presence||!lights)return null;
  const windows=[],switches=[];
  let previous=null,window=null;
  for(const entry of presence){
    if(entry.state!=='on'&&window){window.until=entry.at;window=null;}
    if(entry.state==='on'&&previous==='off'&&entry.since===entry.at){
      window={at:entry.at,until:Infinity};windows.push(window);
    }
    previous=entry.state;
  }
  let baseline=null;
  for(const entry of lights){
    if(entry.state==='off'){if(baseline===null)baseline=entry.at;continue;}
    if(entry.state==='on'&&baseline!==null&&entry.since===entry.at)
      switches.push({at:entry.at,baseline});
    baseline=null;
  }
  let index=0,paired=0;
  for(const {at,until} of windows){
    while(index<switches.length&&switches[index].at<=at)index++;
    for(;index<switches.length;index++){
      const light=switches[index];
      if(light.at>=until||light.at-at>120000)break;
      if(light.baseline<=at){paired++;index++;break;}
    }
  }
  return {entity,paired,gaps};
}

/* Selected Main-App learning readout only. The caller must independently
 * admit the exact current HA actor, identity and committed relevant roles
 * before/after this pure projection. No transport, persistence or action. */
const SELECTED_LEARNING_WINDOW=21600000;
const SELECTED_LEARNING_CLASSES=new Set(['motion','occupancy','presence']);
const SELECTED_LEARNING_MAX_SOURCES=48,SELECTED_LEARNING_MAX_ROWS=1500,SELECTED_LEARNING_MAX_TOTAL=25000,SELECTED_LEARNING_MAX_OBSERVATIONS=5000;
function learningOwn(row,key){
 const d=Object.getOwnPropertyDescriptor(row,key);
 if(!d){if(key in row)throw Error('inherited observation field');return undefined;}
 if(!d.enumerable||!Object.hasOwn(d,'value'))throw Error('non-data observation field');
 return d.value;
}
function learningRecord(row,max,keys=null){
 if(!row||typeof row!=='object'||Array.isArray(row))return false;
 const proto=Object.getPrototypeOf(row);
 if(proto!==null&&Object.getPrototypeOf(proto)!==null)return false;
 const own=Reflect.ownKeys(row);
 return own.length<=max&&own.every(key=>typeof key==='string'&&(!keys||keys.includes(key))&&(
  Object.getOwnPropertyDescriptor(row,key)?.enumerable===true&&Object.hasOwn(Object.getOwnPropertyDescriptor(row,key),'value')));
}
function learningArray(rows,max){
 return Array.isArray(rows)&&rows.length<=max&&Reflect.ownKeys(rows).length===rows.length+1&&
  Array.from({length:rows.length},(_,i)=>learningOwn(rows,String(i))).every(row=>row!==undefined);
}
function learningScope(scope){
 if(!Object.isFrozen(scope)||!learningRecord(scope,2,['anchor','sources']))return null;
 const anchor=learningOwn(scope,'anchor'),sources=learningOwn(scope,'sources');
 if(typeof anchor!=='string'||!ANCHOR.test(anchor)||!Object.isFrozen(sources)||!learningArray(sources,SELECTED_LEARNING_MAX_SOURCES)||!sources.length)return null;
 const used=new Set();
 for(let i=0;i<sources.length;i++){
  const row=learningOwn(sources,String(i));
  if(!Object.isFrozen(row)||!learningRecord(row,4,['id','role','deviceClass','decision']))return null;
  const id=learningOwn(row,'id'),kind=learningOwn(row,'deviceClass');
  if(typeof id!=='string'||!/^binary_sensor\.[a-z0-9_]{1,192}$/.test(id)||used.has(id)||
     learningOwn(row,'role')!=='presence'||learningOwn(row,'decision')!=='relevant'||!SELECTED_LEARNING_CLASSES.has(kind)||
     id===anchor&&kind==='motion')return null;
  used.add(id);
 }
 return {anchor,sources:Array.from({length:sources.length},(_,i)=>learningOwn(sources,String(i))),ids:used};
}
function learningMicros(value,compact=false){
 if(typeof value==='number'){
  if(!Number.isFinite(value)||value<0)return null;
  const us=Math.round(value*1e6);
  if(Number.isSafeInteger(us)&&us/1e6===value)return us;
  // Stock Recorder lu/lc retain State's original binary64 clock. Only the
  // witnessed contemporary epoch bin is qualified for a non-grid receipt:
  // 2^30 <= seconds < 2^31 (ULP 2^-22 seconds). Removing whole seconds
  // before scaling gives an exact fractional product, not a second rounding
  // of the large epoch. A true half-microsecond is deliberately unresolved.
  if(!compact||value<2**30||value>=2**31)return null;
  const seconds=Math.floor(value),fraction=(value-seconds)*1e6;
  if(fraction-Math.floor(fraction)===0.5)return null;
  const nearest=seconds*1e6+Math.round(fraction),canonical=nearest/1e6;
  if(!Number.isSafeInteger(nearest)||Math.abs(value-canonical)>2*2**-22||
     (nearest-1)/1e6===canonical||(nearest+1)/1e6===canonical)return null;
  return nearest;
 }
 if(typeof value!=='string'||value.length>40)return null;
 // HA compressed Recorder uses epoch seconds; full HA timestamps are UTC.
 // Keep six fractional digits instead of silently merging distinct events.
 const m=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?(?:Z|\+00:00)$/.exec(value);
 if(!m)return null;
 const ms=Date.parse(m[1]+'Z');
 if(!Number.isSafeInteger(ms)||ms<0||new Date(ms).toISOString().slice(0,19)!==m[1])return null;
 const us=ms*1000+Number((m[2]??'').padEnd(6,'0'));return Number.isSafeInteger(us)?us:null;
}
function learningCapture(value){
 return Number.isSafeInteger(value)&&value>=0&&Number.isSafeInteger(value*1000)?value*1000:null;
}
// Keep raw clock witnesses private until the fold. A distinct reported
// binary64 instant that quantizes to the same microsecond is not a duplicate.
function learningWire(value,compact){return compact&&typeof value==='number'?value:null;}
function learningSameWire(a,b,at){
 return a===b||((a===null||a===at/1e6)&&(b===null||b===at/1e6));
}
function learningOrdered(sample,last,from,to){
 if(sample.at>to||last&&sample.at<last.at)return false;
 // Do not turn a non-grid clock value into an exact boundary/baseline.
 if(sample.wire!==null&&sample.wire!==sample.at/1e6&&(sample.at===from||sample.at===to))return false;
 return !last||sample.at!==last.at||sample.wire===null||last.wire===null||sample.wire>=last.wire;
}
function learningPoint(row,source,fullOnly=false){
 const short=Object.hasOwn(row??{},'s'),full=Object.hasOwn(row??{},'state');
 const shortKeys=['ei','s','a','lu','lc','lr','c'],fullKeys=['entity_id','state','attributes','last_updated','last_changed','last_reported','context'];
 if(short===full||fullOnly&&!full||!learningRecord(row,8,short?shortKeys:fullKeys))throw Error('malformed observation record');
 const identity=short?'ei':'entity_id';
 if((fullOnly||Object.hasOwn(row,identity))&&learningOwn(row,identity)!==source.id)throw Error('foreign observation record');
 const updated=short?'lu':'last_updated',change=short?'lc':'last_changed';
 const updatedValue=learningOwn(row,updated),at=learningMicros(updatedValue,short),wire=learningWire(updatedValue,short);
 if(at===null)throw Error('invalid observation timestamp');
 const changedValue=Object.hasOwn(row,change)?learningOwn(row,change):short?updatedValue:null;
 const changed=learningMicros(changedValue,short),changedWire=learningWire(changedValue,short);
 const value=learningOwn(row,short?'s':'state'),attrs=learningOwn(row,short?'a':'attributes');
 const clockValid=changed!==null&&changed<=at&&(changed!==at||learningSameWire(wire,changedWire,at));
 const valid=clockValid&&['on','off'].includes(value)&&learningRecord(attrs,128)&&
  learningOwn(attrs,'device_class')===source.deviceClass&&
  ['restored','assumed_state'].every(key=>!(key in attrs)||learningOwn(attrs,key)===false)&&
  ['entity_id','entity_ids','group','is_group','group_members'].every(key=>!(key in attrs));
 return {at,wire,changedWire,clockValid,point:valid?{state:value,changed}:null};
}
function learningScopeMap(raw,selected){
 return learningRecord(raw,SELECTED_LEARNING_MAX_SOURCES)&&Reflect.ownKeys(raw).every(id=>selected.ids.has(id));
}
function learningEqual(a,b){
 return a.point!==null&&b.point!==null&&a.point.state===b.point.state&&a.point.changed===b.point.changed&&
  learningSameWire(a.wire,b.wire,a.at)&&learningSameWire(a.changedWire,b.changedWire,a.point.changed);
}
function learningContinuous(previous,row){
 const prior=previous.point,point=row.point;
 return point.state===prior.state?point.changed===prior.changed&&learningSameWire(previous.changedWire,row.changedWire,point.changed):
  point.changed===row.at;
}
function learningResult(anchor,source,from,to,rows,observations){
 observations.sort((a,b)=>a.at_us-b.at_us||(a.entity<b.entity?-1:a.entity>b.entity?1:0));
 const result={schema:'pilotsuite-selected-zone-observation/1',anchor,source,window_start_us:from,window_end_us:to,
  historicalIdentity:source==='ha-recorder-at-read'?'not-established':'not-applicable',fullCoverage:false,persisted:false,gaps:rows.some(row=>row.gaps>0),sources:rows,observations};
 if(source==='ha-recorder-at-read'){
  // Same five-minute zone-wide positive episode boundary as activity-v1.
  // This is a count of reported observed rises, never a presence duration.
  const episodes=[];for(const row of observations)if(!episodes.length||row.at_us-episodes.at(-1)>=300000000)episodes.push(row.at_us);
  result.episodes=Object.freeze(episodes);
 }
 Object.freeze(rows);rows.forEach(Object.freeze);Object.freeze(observations);observations.forEach(Object.freeze);
 return Object.freeze(result);
}
// Local receipt provenance only: the caller keeps the same exact current
// owner/scope across the explicit read. No cache of HA payloads, transport,
// learning state, feedback persistence or permission is created.
const selectedHistoryReceipts=new WeakMap();
export function projectSelectedStockZoneHistory(raw,scope,start,end){
 try{
  const selected=learningScope(scope),from=learningCapture(start),to=learningCapture(end);
  if(!selected||from===null||to===null||end-start!==SELECTED_LEARNING_WINDOW||!learningScopeMap(raw,selected))return null;
  let total=0;const observations=[],sources=[];
  for(const source of selected.sources){
   const series=Object.hasOwn(raw,source.id)?learningOwn(raw,source.id):[];
   if(!learningArray(series,SELECTED_LEARNING_MAX_ROWS)||(total+=series.length)>SELECTED_LEARNING_MAX_TOTAL)return null;
   const points=[];let last=null,observed=0,gaps=0,activations=0,prior=null;
   for(let i=0;i<series.length;i++){
    const sample=learningPoint(learningOwn(series,String(i)),source);
    if(!learningOrdered(sample,last,from,to))return null;last=sample;
    // Do not turn an out-of-window start-state or interval endpoint into
    // an activation. The first valid in-window record is only a baseline.
    if(sample.at<from||sample.at>=to)continue;
    const before=points.at(-1);
    if(before?.at===sample.at){if(!learningEqual(before,sample))before.point=null;}
    else points.push(sample);
   }
   for(const row of points){
    const p=row.point;
    if(!p){gaps++;prior=null;continue;}observed++;
    if(prior&&!learningContinuous(prior,row)){
     gaps++;prior=null;continue;
    }
    if(prior?.point.state==='off'&&p.state==='on'&&row.at>from){
     if(observations.length>=SELECTED_LEARNING_MAX_OBSERVATIONS)return null;
     observations.push({entity:source.id,at_us:row.at});activations++;
    }
    prior=row;
   }
   if(!observed||points[0]?.at!==from||!points[0]?.point)gaps++;
   sources.push({entity:source.id,deviceClass:source.deviceClass,records:points.length,usable:observed,
    activations,gaps,status:!points.length?'not-recorded':!observed?'unknown':'observed'});
  }
  const result=learningResult(selected.anchor,'ha-recorder-at-read',from,to,sources,observations);
  selectedHistoryReceipts.set(result,scope);return result;
 }catch{return null;}
}

// A bounded invitation to review existing rules, never a learned pattern or
// recommendation to alter a rule. The actual owner must revalidate the same
// admitted scope/actor (including local relevance revision) before using it.
export function reviewSelectedStockZoneObservation(observation,scope,current){
 const same=()=>selectedHistoryReceipts.has(observation)&&selectedHistoryReceipts.get(observation)===scope;
 if(!observation||!same())return null;
 try{
  if(typeof current!=='function'||current()!==true||!same()){selectedHistoryReceipts.delete(observation);return null;}
  // The actual selected Engine route admits relevant motion only. Mixed
  // occupancy/presence or sampled live state cannot be re-labelled as this
  // motion observation. Two reported positive episodes are enough to invite
  // a manual review, not evidence of recurring occupancy or a rule defect.
  if(observation.episodes.length<2||observation.sources.some(row=>row.deviceClass!=='motion'))return null;
  const sources=Object.freeze(observation.sources.filter(row=>row.activations>0).map(row=>
   Object.freeze({entity:row.entity,activations:row.activations})));
  const result=Object.freeze({status:'at_read_review',next_analysis:'review_existing_zone_rules',
   executable:false,learned:false,source:observation.source,anchor:observation.anchor,
   observed_activations:observation.observations.length,observed_episodes:observation.episodes.length,
   sources,gaps:observation.gaps,fullCoverage:false,historicalIdentity:'not-established',persisted:false});
  if(current()===true&&same())return result;
 }catch{}
 // An observed withdrawal during this receipt cannot be revived by later
 // restoration. A separately authorized fresh observation remains possible.
 selectedHistoryReceipts.delete(observation);return null;
}

const learningSamples=new WeakSet();
// A local value receipt avoids retaining mutable Home Assistant State rows.
// This is a pure selected input copy, not a transport or owner capability.
// The same exact immutable scope must stay current in the caller.
export function captureSelectedStockZoneSample(states,scope,at){
 try{
  const selected=learningScope(scope),cut=learningCapture(at);
  if(!selected||cut===null||!learningScopeMap(states,selected))return null;
  const rows=selected.sources.map(source=>{
   if(!Object.hasOwn(states,source.id))return Object.freeze({reported:false,point:null});
   const row=learningPoint(learningOwn(states,source.id),source,true);
   const point=row.point&&row.at<=cut?Object.freeze({...row.point,at:row.at}):null;
   return Object.freeze({reported:true,point});
  });
  const result=Object.freeze({at_us:cut,scope,rows:Object.freeze(rows)});
  learningSamples.add(result);return result;
 }catch{return null;}
}
export function projectSelectedStockZoneSamples(previous,next,scope){
 try{
  const selected=learningScope(scope);
  if(!selected||!learningSamples.has(previous)||!learningSamples.has(next)||previous.scope!==scope||next.scope!==scope||
     next.at_us<=previous.at_us)return null;
  const from=previous.at_us,to=next.at_us,sources=[],observations=[];
  for(const [i,source] of selected.sources.entries()){
   const before=previous.rows[i],after=next.rows[i],a=before.point,b=after.point;let gaps=0,activations=0;
   if(!a||!b||b.at<a.at)gaps++;
   else if(a.state===b.state){if(a.changed!==b.changed)gaps++;}
   else if(b.changed<=from||b.changed<=a.changed)gaps++;
   else if(a.state==='off'&&b.state==='on'){
    observations.push({entity:source.id,at_us:b.changed});activations++;
   }
   sources.push({entity:source.id,deviceClass:source.deviceClass,records:Number(before.reported)+Number(after.reported),usable:Number(!!a)+Number(!!b),
    activations,gaps,status:a&&b?'sampled':'unknown'});
  }
  // No episode or continuity inference across independent local samples.
  return learningResult(selected.anchor,'ha-current-state-samples',from,to,sources,observations);
 }catch{return null;}
}

/* Selected Main-App sensor chart: reported Recorder points, not a current
 * State substitute, statistics, interpolation or historical identity proof.
 * The owning App must establish the exact current selected sensor separately. */
const SELECTED_SENSOR_ID=/^sensor\.[a-z0-9_]{1,192}$/;
const SELECTED_SENSOR_NUMERIC=new Set([
 'absolute_humidity','apparent_power','aqi','area','atmospheric_pressure','battery','blood_glucose_concentration',
 'carbon_monoxide','carbon_dioxide','conductivity','current','data_rate','data_size','distance','duration','energy',
 'energy_distance','energy_storage','frequency','gas','humidity','illuminance','irradiance','moisture','monetary',
 'nitrogen_dioxide','nitrogen_monoxide','nitrous_oxide','ozone','ph','pm1','pm25','pm4','pm10','power','power_factor',
 'precipitation','precipitation_intensity','pressure','radon','reactive_energy','reactive_power','signal_strength',
 'sound_pressure','speed','sulphur_dioxide','temperature','temperature_delta','volatile_organic_compounds',
 'volatile_organic_compounds_parts','voltage','volume','volume_flow_rate','volume_storage','water','weight','wind_direction','wind_speed'
]);
// The existing presentation types recognize these exact unit families; never
// convert between them. Other numeric classes use the actual reported unit.
const SELECTED_SENSOR_UNITS=Object.freeze({
 temperature:['°C','°F','K'],temperature_delta:['°C','°F','K'],humidity:['%'],battery:['%'],moisture:['%'],
 illuminance:['lx','lux'],power:['mW','W','kW','MW','GW','TW'],energy:['J','kJ','MJ','GJ','mWh','Wh','kWh','MWh','GWh','TWh','cal','kcal','Mcal','Gcal','thm'],
 carbon_dioxide:['ppm'],aqi:[null],ph:[null],power_factor:['%',null]
});
export function isSelectedStockNumericSensorScope(scope){
 try{
  if(!Object.isFrozen(scope)||!learningRecord(scope,3,['entity','unit','deviceClass'])||Reflect.ownKeys(scope).length!==3)return false;
  const entity=learningOwn(scope,'entity'),unit=learningOwn(scope,'unit'),kind=learningOwn(scope,'deviceClass');
  if(typeof entity!=='string'||entity.trim()!==entity||!SELECTED_SENSOR_ID.test(entity)||kind!==null&&!SELECTED_SENSOR_NUMERIC.has(kind))return false;
  if(unit!==null&&(typeof unit!=='string'||!unit||unit.length>32||unit.trim()!==unit||
    /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\uD800-\uDFFF<>]/u.test(unit)))return false;
  return Object.hasOwn(SELECTED_SENSOR_UNITS,kind)?SELECTED_SENSOR_UNITS[kind].includes(unit):
    unit!==null||kind===null;
 }catch{return false;}
}
function selectedSensorDecimal(value){
 if(typeof value!=='string'||value.length>96)return null;
 const match=/^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/i.exec(value);
 if(!match||match[0]!==value)return null;
 const fraction=match[3]??match[4]??'';
 let digits=((match[2]??'')+fraction).replace(/^0+/,'');
 const number=Number(value);
 if(!Number.isFinite(number)||number===0&&digits)return null;
 if(!digits)return {key:'0',value:0,text:value};
 // Two distinct reported decimals can round to the same JS Number. Never
 // turn a conflicting duplicate into an apparently unique measurement.
 const exponent=Number(match[5]??0)-fraction.length;
 if(!Number.isSafeInteger(exponent))return null;
 const trimmed=digits.replace(/0+$/,'');
 const shift=exponent+digits.length-trimmed.length;
 if(!Number.isSafeInteger(shift))return null;
 return {key:(match[1]==='-'?'-':'')+trimmed+'e'+shift,value:number,text:value};
}
// Compare the canonical decimal keys only at a physical class boundary.
// Number rounding must not admit a reading just beyond that same bound.
function selectedSensorDecimalCompare(left,right){
 const parts=key=>{if(key==='0')return [0,'',0];const [digits,shift]=key.replace(/^-/,'').split('e');
  return [key.startsWith('-')?-1:1,digits,digits.length+Number(shift)];};
 const [ls,ld,lm]=parts(left),[rs,rd,rm]=parts(right);
 if(ls!==rs)return ls-rs;if(!ls)return 0;
 if(lm!==rm)return ls*Math.sign(lm-rm);
 const length=Math.max(ld.length,rd.length),a=ld.padEnd(length,'0'),b=rd.padEnd(length,'0');
 return ls*(a===b?0:a<b?-1:1);
}
function selectedSensorPlausible(point,scope){
 if(!point)return false;
 const kind=scope.deviceClass,unit=scope.unit;
 const min=kind==='temperature'?unit==='°C'?'-27315e-2':unit==='°F'?'-45967e-2':'0':
  kind==='illuminance'||kind==='humidity'?'0':null;
 return (min===null||selectedSensorDecimalCompare(point.key,min)>=0)&&
  (kind!=='humidity'||selectedSensorDecimalCompare(point.key,'1e2')<=0);
}
function selectedSensorMicros(value,compact=false){return typeof value==='string'&&value.trim()!==value?null:learningMicros(value,compact);}
function selectedSensorPoint(row,scope){
 const short=Object.hasOwn(row??{},'s'),full=Object.hasOwn(row??{},'state');
 const shortKeys=['ei','s','a','lu','lc','lr','c'],fullKeys=['entity_id','state','attributes','last_updated','last_changed','last_reported','context'];
 if(short===full||!learningRecord(row,8,short?shortKeys:fullKeys))throw Error('malformed sensor report');
 const identity=short?'ei':'entity_id';
 if(identity in row&&learningOwn(row,identity)!==scope.entity)throw Error('foreign sensor report');
 const updated=learningOwn(row,short?'lu':'last_updated'),at=selectedSensorMicros(updated,short),wire=learningWire(updated,short);
 // The shared renderer uses epoch seconds; do not merge two genuine
 // ISO-microsecond timestamps when its numeric representation cannot fit.
 if(at===null||learningMicros(at/1e6)!==at)throw Error('invalid sensor timestamp');
 const change=short?'lc':'last_changed',changedValue=change in row?learningOwn(row,change):updated;
 const changed=selectedSensorMicros(changedValue,short),changedWire=learningWire(changedValue,short);
 const attrs=learningOwn(row,short?'a':'attributes'),value=learningOwn(row,short?'s':'state');
 const field=key=>key in attrs?learningOwn(attrs,key):null;
 const valid=changed!==null&&changed<=at&&(changed!==at||learningSameWire(wire,changedWire,at))&&learningRecord(attrs,128)&&
  field('unit_of_measurement')===scope.unit&&field('device_class')===scope.deviceClass&&
  ['restored','assumed_state'].every(key=>!(key in attrs)||learningOwn(attrs,key)===false)&&
  ['entity_id','entity_ids','group','is_group','group_members'].every(key=>!(key in attrs));
 const point=valid?selectedSensorDecimal(value):null;
 return {at,wire,point:selectedSensorPlausible(point,scope)?point:null};
}
export function projectSelectedStockSensorHistory(raw,scope,start,end){
 try{
  const from=learningCapture(start),to=learningCapture(end);
  if(!isSelectedStockNumericSensorScope(scope)||from===null||to===null||end-start!==WINDOW_MS||
     !learningRecord(raw,1)||Reflect.ownKeys(raw).some(key=>key!==scope.entity))return null;
  const series=Object.hasOwn(raw,scope.entity)?learningOwn(raw,scope.entity):[];
  if(!learningArray(series,MAX_ROWS))return null;
  const points=[];let prior=null;
  for(let i=0;i<series.length;i++){
   const sample=selectedSensorPoint(learningOwn(series,String(i)),scope);
   if(!learningOrdered(sample,prior,from,to))return null;prior=sample;
   // No start-state carry, fabricated initial point or extrapolated endpoint.
   if(sample.at<from)continue;
   const before=points.at(-1);
   if(before?.at===sample.at){
    if(before.point===null||sample.point===null||before.point.key!==sample.point.key||!learningSameWire(before.wire,sample.wire,sample.at))before.point=null;
   }else points.push(sample);
  }
  let gaps=0,lastRecorded=null,latestReported=null;
  const rows=points.map(({at,point})=>{
   if(point)lastRecorded=Object.freeze({at_us:at,value:point.value});else gaps++;
   latestReported=Object.freeze({at_us:at,status:point?'recorded':'gap'});
   return Object.freeze({lu:at/1e6,s:point?.text??'unknown',a:Object.freeze(point?{unit_of_measurement:scope.unit}:{})});
  });
  return Object.freeze({schema:'pilotsuite-selected-sensor-history/1',source:'ha-recorder-at-read',entity:scope.entity,
   unit:scope.unit,deviceClass:scope.deviceClass,window_start_us:from,window_end_us:to,
   historicalIdentity:'not-established',fullCoverage:false,status:!rows.length?'not-recorded':lastRecorded?'recorded':'unknown',
   gaps,rows:Object.freeze(rows),lastRecorded,latestReported});
 }catch{return null;}
}

// Current direct owner supplies a closed, already admitted zone cohort.
// Reuse the strict observation row/time parser and the existing observed
// timeline normalizer; no action identity, transport or causal join.
export function projectSelectedStockZoneTimeline(raw,scope,start,end){
 try{
  if(!Object.isFrozen(scope)||!learningRecord(scope,4,['anchor','anchorClass','lights','names']))return null;
  const {anchor,anchorClass,lights,names}=scope,from=learningCapture(start),to=learningCapture(end);
  if(!ANCHOR.test(typeof anchor==='string'?anchor:'')||!['occupancy','presence'].includes(anchorClass)||
     !Object.isFrozen(lights)||!learningArray(lights,32)||lights.some(id=>typeof id!=='string'||!LIGHT.test(id))||
     new Set(lights).size!==lights.length||from===null||to===null||end-start!==WINDOW_MS)return null;
  const ids=[anchor,...lights],allowed=new Set(ids);
  if(!Object.isFrozen(names)||!learningRecord(names,33)||Reflect.ownKeys(names).length!==ids.length||
     ids.some(id=>typeof learningOwn(names,id)!=='string'||!names[id].trim()||names[id].length>128)||
     !learningRecord(raw,33)||Reflect.ownKeys(raw).some(id=>!allowed.has(id)))return null;
  const normalized=Object.create(null);let total=0,missingStart=0;
  for(const id of ids){
   const series=Object.hasOwn(raw,id)?learningOwn(raw,id):[];
   if(!learningArray(series,MAX_ROWS)||(total+=series.length)>MAX_TOTAL)return null;
   const points=[];let last=null,prior=null;
   for(const row of series){
    // A light has no binary_sensor device class. Unknown, restored or
    // wrapper/group records are gaps, not an observed switch.
    const sample=learningPoint(row,{id,deviceClass:id===anchor?anchorClass:undefined});
    if(!learningOrdered(sample,last,from,to))return null;last=sample;
    if(sample.at<from||sample.at>=to)continue;
    const edge=points.at(-1);
    if(edge?.at===sample.at){if(!learningEqual(edge,sample))edge.point=null;}
    else points.push(sample);
   }
   if(points.length&&(points[0].at!==from||!points[0].point))missingStart++;
   normalized[id]=points.map(row=>{
    let point=row.point;
    if(prior&&point&&!learningContinuous(prior,row))point=null;
    prior=point?row:null;
    return {lu:row.at,s:point?.state??'unknown'};
   });
  }
  const result=normalizeZoneHistory(normalized,{anchor,lights,names,start,end,includeEntity:true},true);
  if(!result||result.actions.length)return null;
  return Object.freeze({...result,timeline:Object.freeze(result.timeline.map(Object.freeze)),actions:Object.freeze([]),
   gaps:result.gaps+missingStart,historicalIdentity:'not-established',fullCoverage:false});
 }catch{return null;}
}

// Pure direct App afterrun comparison prerequisite. The future caller must
// separately bind a deliberate read to one exact owning actor, chosen rule,
// current helper/grid and selected anchor before/after the Recorder call.
// This function admits only that anchor's supplied two-hour response, not a
// timer trace, loaded-rule proof, current access grant or household action.
export function projectSelectedStockAfterrunGaps(raw,scope,start,end,basis,candidate){
 try{
  if(!Object.isFrozen(scope)||!learningRecord(scope,2,['anchor','anchorClass'])||Reflect.ownKeys(scope).length!==2||
     !Object.isFrozen(basis)||!learningRecord(basis,4,['helper','minutes','grid','reported'])||Reflect.ownKeys(basis).length!==4)return null;
  const anchor=learningOwn(scope,'anchor'),anchorClass=learningOwn(scope,'anchorClass'),
   helper=learningOwn(basis,'helper'),minutes=learningOwn(basis,'minutes'),rawGrid=learningOwn(basis,'grid'),
   reported=learningOwn(basis,'reported'),from=learningCapture(start),to=learningCapture(end);
  if(typeof anchor!=='string'||!ANCHOR.test(anchor)||!['occupancy','presence'].includes(anchorClass)||
     typeof helper!=='string'||!/^input_number\.[a-z0-9_]{1,128}$/.test(helper)||
     from===null||to===null||end-start!==WINDOW_MS||typeof reported!=='string'||
     !Object.isFrozen(rawGrid)||!learningArray(rawGrid,3)||rawGrid.length!==3||!learningRecord(raw,1,[anchor]))return null;
  const grid=Array.from({length:3},(_,i)=>learningOwn(rawGrid,String(i)));
  if(!grid.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=999999))return null;
  const reportTime=learningMicros(reported),[low,high,step]=grid;
  if(reportTime===null||reportTime>to||high<=low||step<=0||step>high-low)return null;
  const eligible=n=>Number.isSafeInteger(n)&&n>=Math.max(5,low)&&n<=Math.min(30,high)&&(n-low)%step===0;
  if(!eligible(minutes)||!eligible(candidate))return null;
  // Reuse the stock Recorder's strict timestamp and row parser. Only the
  // selected Series may be supplied. Full rows must identify that entity;
  // stock compressed rows can omit the ID because of the closed Series.
  const series=Object.hasOwn(raw,anchor)?learningOwn(raw,anchor):[];
  if(!learningArray(series,MAX_ROWS))return null;
  const points=[];let last=null;
  for(let i=0;i<series.length;i++){
   const row=learningOwn(series,String(i)),sample=learningPoint(row,{id:anchor,deviceClass:anchorClass},Object.hasOwn(row??{},'state'));
   if(!sample.clockValid||!learningOrdered(sample,last,from,to))return null;
   last=sample;
   const edge=points.at(-1);
   if(edge?.at===sample.at){if(!learningEqual(edge,sample))edge.point=null;}
   else points.push(sample);
  }
  // Match the native observed-only fold, not timer replay. A prior on→off
  // change inside the window and a later off→on change are both required.
  // Same-state updates with a changed clock and conflicting/unknown samples
  // break continuity, and no open or cross-boundary interval is counted.
  let prior=null,left=null,gaps=0,seeded=false;const durations=[];
  for(const row of points){
   if(row.at<=from){prior=row.point?row:null;left=null;seeded=!!prior;continue;}
   if(row.at>=to)break;
   if(!row.point){gaps++;prior=null;left=null;continue;}
   if(prior&&!learningContinuous(prior,row)){gaps++;prior=row;left=null;continue;}
   if(prior?.point.state===row.point.state){prior=row;continue;}
   if(row.point.state==='off')left=prior?.point.state==='on'?row.point.changed:null;
   else if(prior?.point.state==='off'&&left!==null){
    const duration=row.point.changed-left;
    if(duration>0)durations.push(duration);else gaps++;
    left=null;
   }
   prior=row;
  }
  const variant=n=>({minutes:n,eligible:eligible(n),covered:eligible(n)&&durations.length?
    durations.reduce((count,micros)=>count+Number(micros<=n*60000000),0):null});
  // Existing observed-gap UI schema; explicitly no historical or loaded
  // identity/complete coverage. No raw history, entity ID or effect score.
  return Object.freeze({schema:'pilotsuite/afterrun-observed-gaps/1',source:'ha_recorder',
   start:new Date(start).toISOString(),end:new Date(end).toISOString(),observed:durations.length,gaps,initial_sample:seeded,
   baseline:minutes,grid:Object.freeze([...grid]),variants:Object.freeze([-2,-1,0,1,2].map(offset=>Object.freeze({offset,...variant(minutes+offset)}))),
   selected:Object.freeze(variant(candidate)),historicalIdentity:'not-established',fullCoverage:false,loadedRule:'not-established'});
 }catch{return null;}
}
