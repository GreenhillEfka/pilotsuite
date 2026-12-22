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
  if(typeof anchor!=='string'||!ANCHOR.test(anchor)||!Array.isArray(lights)||lights.length>32||
    lights.some(id=>typeof id!=='string'||!LIGHT.test(id))||new Set(lights).size!==lights.length||
    !Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end>8.64e15||end-start!==WINDOW_MS||
    !raw||typeof raw!=='object'||Array.isArray(raw))return null;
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
      const at=typeof rawStamp==='number'?Math.round(rawStamp*1000):
        typeof rawStamp==='string'&&ISO_ZONE.test(rawStamp)?Date.parse(rawStamp):NaN;
      // The record cannot be ordered. Do not bridge over it: omit this series.
      if(!Number.isSafeInteger(at)||at<start||at>end||(row?.ei!==undefined&&row.ei!==id)||(row?.entity_id!==undefined&&row.entity_id!==id)){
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
        events.push({time:at,at:new Date(at).toISOString(),label:name+' · '+label,kind:'Beobachtet',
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
