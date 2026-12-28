/* Explicit, read-only adapter for the legacy native workspace and one current HA state stream. */
import {startLegacyHabitusObservation} from './legacy-habitus-observer.js';

const anchorId=id=>typeof id==='string'&&/^binary_sensor[.][a-z0-9_]{1,128}$/.test(id);
const lightId=id=>typeof id==='string'&&/^light[.][a-z0-9_]{1,128}$/.test(id);
const same=(a,b)=>a.length===b.length&&a.every((id,i)=>id===b[i]);
const ordinary=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const safeState=(id,state)=>state?.entity_id===id&&['off','on'].includes(state.state)&&
  !state.attributes?.restored&&!state.attributes?.assumed_state&&!Object.hasOwn(state.attributes??{},'entity_id');
const row=(entry,id)=>ordinary(entry)&&entry.entity_id===id&&typeof entry.id==='string'&&!!entry.id&&
  !entry.disabled_by&&!entry.hidden_by&&typeof entry.platform==='string'&&!!entry.platform&&
  Array.isArray(entry.labels)&&entry.labels.every(tag=>typeof tag==='string'&&!!tag);
const TARGETS=32;
const durations=new Set([5*60000,15*60000,30*60000]);

export async function inspectLegacyHabitusScope({anchor,callWS,getState,isCurrent,allowEmpty=false,onlyLight=null,omitUnavailableHistory=false}={}){
  if(!anchorId(anchor)||!isCurrent?.())return null;
  try{
    const workspace=await callWS({type:'pilotsuite_single_action/workspace',anchor});
    if(!isCurrent()||typeof workspace?.zone!=='string'||!workspace.zone.trim()||!Array.isArray(workspace.members)||
       workspace.members.length>128||!['off','on'].includes(workspace.presence))return null;
    const all=workspace.members.map(item=>item?.entity).filter(lightId).sort();
    if(onlyLight!==null&&(!lightId(onlyLight)||all.filter(id=>id===onlyLight).length!==1))return null;
    const ids=onlyLight===null?all:[onlyLight];
    if((!ids.length&&!allowEmpty)||ids.length>TARGETS||new Set(ids).size!==ids.length)return null;
    const expected=[anchor,...ids];
    const entries=await callWS({type:'config/entity_registry/get_entries',entity_ids:expected});
    if(!isCurrent()||!ordinary(entries)||!Object.keys(entries).every(id=>expected.includes(id)))return null;
    const home=entries[anchor],presence=getState(anchor);
    if(!row(home,anchor)||!safeState(anchor,presence)||!['occupancy','presence'].includes(presence.attributes?.device_class)||
       home.labels.length!==2||!home.labels.includes('habitus_zone'))return null;
    // The successful native anchored workspace proves a unique matching area
    // and zone label. Require the anchor's only other label to identify it.
    const tag=home.labels.find(label=>label!=='habitus_zone');
    if(!tag)return null;
    const direct=[],identities=[home.id],omitted=[],seen=new Set(identities),baseline=new Map([[anchor,presence.state]]);
    for(const id of ids){
      const entry=entries[id],state=getState(id);
      // A missing catalog entry is a coverage gap, not a removable obstacle.
      if(!ordinary(entry)||entry.entity_id!==id||!Array.isArray(entry.labels))return null;
      if(!entry.labels.includes(tag))continue; // inherited membership, not direct
      if(['group','switch_as_x','template'].includes(entry.platform)||Object.hasOwn(state?.attributes??{},'entity_id'))continue;
      if(!row(entry,id)||entry.labels.includes('habitus_zone')||seen.has(entry.id))return null;
      seen.add(entry.id);
      // A current unknown/unavailable light cannot provide a reliable baseline.
      // Only the read-only timeline may omit an otherwise verified member; the
      // exact identity of each omission is checked again. It is not queried or
      // offered for details, scenes, observation, or any device action.
      if(omitUnavailableHistory&&state?.entity_id===id&&['unknown','unavailable'].includes(state.state)){
        omitted.push(id,entry.id);continue;
      }
      if(!safeState(id,state))return null;
      direct.push(id);identities.push(entry.id);baseline.set(id,state.state);
    }
    return direct.length||allowEmpty?{direct,identities,tag,baseline,...(omitUnavailableHistory?{omitted}:{})}:null;
  }catch{return null;}
}

// Passive display only, deliberately separate from the finite observation and
// strict scene capture/compare proof. No permissions or restorable scene follow.
export async function readLegacyLightDisplay({anchor,callWS,getState,isCurrent}={}){
  if(!anchorId(anchor)||isCurrent?.()!==true)return null;
  const read=async()=>{
    const workspace=await callWS({type:'pilotsuite_single_action/workspace',anchor});
    if(!isCurrent()||typeof workspace?.zone!=='string'||!workspace.zone.trim()||
       (workspace.anchor!==undefined&&workspace.anchor!==anchor)||!Array.isArray(workspace.members)||workspace.members.length>128)return null;
    const all=workspace.members.map(item=>item?.entity).filter(lightId).sort();
    if(!all.length||new Set(all).size!==all.length)return null;
    const ids=all.slice(0,TARGETS);
    const expected=[anchor,...ids];
    const entries=await callWS({type:'config/entity_registry/get_entries',entity_ids:expected});
    if(!isCurrent()||!ordinary(entries)||!Object.keys(entries).every(id=>expected.includes(id)))return null;
    const home=entries[anchor],presence=getState(anchor);
    if(!row(home,anchor)||!home.labels.includes('habitus_zone')||presence?.entity_id!==anchor||
       !['presence','occupancy'].includes(presence.attributes?.device_class)||presence.attributes?.restored||presence.attributes?.assumed_state)return null;
    const areas=await callWS({type:'config/area_registry/list'});
    if(!isCurrent()||!Array.isArray(areas)||areas.length>1024||areas.some(area=>typeof area?.area_id!=='string'||!area.area_id||
       !Array.isArray(area.labels)||area.labels.some(tag=>typeof tag!=='string'||!tag)))return null;
    if(new Set(areas.map(area=>area.area_id)).size!==areas.length)return null;
    const labels=await callWS({type:'config/label_registry/list'});
    if(!isCurrent()||!Array.isArray(labels)||labels.length>2048||labels.some(label=>typeof label?.label_id!=='string'||!label.label_id))return null;
    const known=new Set(labels.map(label=>label.label_id));if(known.size!==labels.length||!home.labels.every(tag=>known.has(tag)))return null;
    const owners=new Map();
    for(const area of areas)for(const tag of new Set(area.labels)){
      if(tag==='habitus_zone')continue;
      if(!known.has(tag))return null;
      const matches=owners.get(tag)??[];matches.push(area.area_id);owners.set(tag,matches);
    }
    const candidates=home.labels.filter(tag=>tag!=='habitus_zone'&&owners.has(tag));
    if(candidates.length!==1)return null;
    const tag=candidates[0],matching=owners.get(tag);
    if(matching.length!==1||typeof home.area_id!=='string'||home.area_id!==matching[0])return null;
    const direct=[],identities=[anchor,home.id,tag,home.area_id,...all,':'],seen=new Set([home.id]);
    for(const id of ids){
      const entry=entries[id];
      if(!row(entry,id)||seen.has(entry.id)||entry.labels.includes('habitus_zone')||!entry.labels.every(label=>known.has(label)))return null;
      seen.add(entry.id);
      if(!entry.labels.includes(tag))continue; // inherited context, not a direct assignment
      const other=entry.labels.filter(label=>label!==tag&&owners.has(label));
      const ambiguous=other.some(label=>owners.get(label).length!==1),shared=other.length>0&&!ambiguous;
      const aggregate=['group','switch_as_x','template'].includes(entry.platform);
      direct.push({id,ambiguous,aggregate,shared});identities.push(id,entry.id,entry.platform,...[...entry.labels].sort(),':');
    }
    return {direct,identities,truncated:all.length>TARGETS};
  };
  try{
    const first=await read();if(!first||!isCurrent())return null;
    const before=new Map(first.direct.map(({id})=>[id,getState(id)]));
    const latest=await read();if(!latest||!isCurrent()||!same(first.identities,latest.identities)||
       JSON.stringify(first.direct)!==JSON.stringify(latest.direct))return null;
    const rows=[];
    for(const {id,ambiguous,aggregate,shared} of latest.direct){
      const state=getState(id);if(state!==before.get(id))return null;
      if(ambiguous){rows.push({entity:id,availability:'ambiguous'});continue;}
      if(!state||state.entity_id!==id){rows.push({entity:id,availability:'unavailable'});continue;}
      if(state.attributes?.restored||state.attributes?.assumed_state){rows.push({entity:id,availability:'unconfirmed'});continue;}
      if(!['on','off'].includes(state.state)){rows.push({entity:id,availability:'unavailable'});continue;}
      const item={entity:id,state:state.state,availability:aggregate||Object.hasOwn(state.attributes??{},'entity_id')?'aggregate':shared?'shared':'current'};
      if(state.state==='on'&&Number.isInteger(state.attributes?.brightness)&&state.attributes.brightness>=1&&state.attributes.brightness<=255)item.brightness=state.attributes.brightness;
      rows.push(item);
    }
    return rows.length?Object.freeze({rows:Object.freeze(rows.map(Object.freeze)),displayOnly:true,truncated:latest.truncated}):null;
  }catch{return null;}
}

function sameScope(a,b){
  return !!a&&!!b&&a.tag===b.tag&&same(a.identities,b.identities)&&same(a.direct,b.direct)&&
    same(a.omitted??[],b.omitted??[]);
}

export async function captureLegacySceneSnapshot({anchor,callWS,getState,isCurrent,includeScope=false}={}){
  const first=await inspectLegacyHabitusScope({anchor,callWS,getState,isCurrent});
  if(!isCurrent?.()||!first||first.direct.length>5)return null;
  const before=new Map();
  for(const id of first.direct){
    const state=getState(id);
    if(!safeState(id,state)||state.state!==first.baseline.get(id))return null;
    before.set(id,state);
  }
  const check=await inspectLegacyHabitusScope({anchor,callWS,getState,isCurrent});
  if(!isCurrent()||!sameScope(first,check))return null;
  const snapshot=[];
  for(const [entity,initial] of before){
    const fresh=getState(entity);
    // App's existing stream replaces the individual state object on every update.
    // Even a quick off→on→off or amplitude-only change invalidates this snapshot.
    if(fresh!==initial||!safeState(entity,fresh)||fresh.state!==check.baseline.get(entity))return null;
    const row={entity,state:fresh.state};
    if(fresh.state==='on'&&Object.hasOwn(fresh.attributes??{},'brightness')){
      const brightness=fresh.attributes.brightness;
      if(!Number.isInteger(brightness)||brightness<1||brightness>255)return null;
      row.brightness=brightness;
    }
    snapshot.push(Object.freeze(row));
  }
  const rows=Object.freeze(snapshot);
  if(!includeScope)return rows;
  // Retain only selected identities and the displayed scene snapshot in memory.
  const scope=Object.freeze({direct:Object.freeze([...check.direct]),
    identities:Object.freeze([...check.identities]),tag:check.tag});
  return Object.freeze({rows,scope});
}

export function compareLegacySceneSnapshots(initial,current){
  if(!initial?.scope||!current?.scope||!sameScope(initial.scope,current.scope)||
     !Array.isArray(initial.rows)||!Array.isArray(current.rows)||initial.rows.length!==current.rows.length)return null;
  const rows=[];
  for(let i=0;i<initial.rows.length;i++){
    const before=initial.rows[i],after=current.rows[i];
    if(before.entity!==after.entity||!['on','off'].includes(before.state)||!['on','off'].includes(after.state))return null;
    const kind=before.state!==after.state?'different':before.state==='off'?'same':
      before.brightness===undefined||after.brightness===undefined?'unknown':
       before.brightness===after.brightness?'same':'different';
    rows.push(Object.freeze({entity:before.entity,kind,before,after}));
  }
  return Object.freeze(rows);
}

export async function readLegacyZoneActivity({anchor,callWS,getState,isCurrent,normalize,wall=Date.now}={}){
  if(typeof normalize!=='function'||!isCurrent?.())return null;
  try{
    const first=await inspectLegacyHabitusScope({anchor,callWS,getState,isCurrent,allowEmpty:true,omitUnavailableHistory:true});
    if(!isCurrent()||!first)return null;
    const end=wall(),start=end-7200000;
    if(!Number.isSafeInteger(end)||start<0||end>8.64e15)return null;
    const ids=[anchor,...first.direct];
    const raw=await callWS({type:'history/history_during_period',
      start_time:new Date(start).toISOString(),end_time:new Date(end).toISOString(),entity_ids:ids,
      include_start_time_state:false,minimal_response:true,no_attributes:true,significant_changes_only:false});
    if(!isCurrent())return null;
    const latest=await inspectLegacyHabitusScope({anchor,callWS,getState,isCurrent,allowEmpty:true,omitUnavailableHistory:true});
    if(!isCurrent()||!sameScope(first,latest))return null;
    const names=Object.fromEntries(ids.flatMap(id=>{
      const name=getState(id)?.attributes?.friendly_name;
      return typeof name==='string'&&name.trim()&&name.length<=128?[[id,name]]:[];
    }));
    const result=normalize(raw,{anchor,lights:first.direct,names,start,end,includeEntity:true});
    if(!Array.isArray(result?.timeline))return null;
    const identities=new Map(latest.direct.map((id,i)=>[id,latest.identities[i+1]]));
    const timeline=result.timeline.map(({entity,...row})=>identities.has(entity)
      ?{...row,original:{entity,registry:identities.get(entity)}}:row);
    const dimLights=latest.direct.map(entity=>({entity,registry:identities.get(entity),name:names[entity]??entity}));
    const omitted=first.omitted.length/2;
    return {...result,timeline,dimLights,...(omitted?{omitted,gaps:result.gaps+omitted}:{})};
  }catch{return null;}
}

export async function resolveLegacyTimelineOriginal({anchor,entity,registry,callWS,getState,isCurrent}={}){
  if(!lightId(entity)||typeof registry!=='string'||!registry||registry.length>128||!isCurrent?.())return false;
  const fresh=await inspectLegacyHabitusScope({anchor,callWS,getState,isCurrent,onlyLight:entity});
  if(!fresh||!isCurrent())return false;
  const i=fresh.direct.indexOf(entity);
  return i>=0&&fresh.identities[i+1]===registry&&safeState(entity,getState(entity));
}

const helperId=id=>typeof id==='string'&&/^input_number[.][a-z0-9_]{1,128}$/.test(id);
const ruleId=id=>typeof id==='string'&&/^automation[.][a-z0-9_]{1,128}$/.test(id);
export function legacyMinuteGrid(current,bounds){
  if(!Array.isArray(bounds)||bounds.length!==3||!bounds.every(Number.isSafeInteger)||!Number.isSafeInteger(current))return null;
  const [min,max,step]=bounds;
  const fits=value=>value>=min&&value<=max&&(value-min)%step===0;
  if(min<0||max>120||step<1||step>max-min||current<1||!fits(current))return null;
  return [-2,-1,0,1,2].map(offset=>({offset,minutes:current+offset,eligible:fits(current+offset)}));
}

export function createReturnGapObservation({initial,deadline,grid}){
  let state=initial,left=null,observed=0,last=null,dropped=false;
  const counts=grid.map(()=>0);
  return {
    cancel(){dropped=true;left=null;observed=0;counts.fill(0);},
    read({before,after,at}){
      if(dropped||!Number.isSafeInteger(at)||at>=deadline||(last!==null&&at<last)||
         !['on','off'].includes(after)||state!==before){this.cancel();return false;}
      last=at;
      if(before===after)return true;
      state=after;
      if(after==='off'){left=at;return true;}
      if(left!==null){
        const gap=at-left;left=null;
        if(!gap||++observed>4096){this.cancel();return false;}
        grid.forEach(({eligible,minutes},i)=>{if(eligible&&gap<=minutes*60000)counts[i]++;});
      }
      return true;
    },
    finish(at){
      if(dropped||at<deadline)return null;
      const result=Object.freeze({observed,variants:Object.freeze(grid.map((row,i)=>
        Object.freeze({...row,covered:observed&&row.eligible?counts[i]:null})))});
      this.cancel();
      return result;
    },
  };
}

// Direct normalized input has no authority of its own. A future stock
// owner must verify the compact wire, exact anchor/helper and current scope
// before supplying these integer microsecond rows. The legacy wire parser
// and its historical defaults remain unchanged.
const OBSERVED_GAP_CONTRACT='pilotsuite/afterrun-observed-gaps/1';
function gapOwnRecord(value,allowed,required=allowed){
  if(!ordinary(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))return null;
  const keys=Reflect.ownKeys(value),out=Object.create(null);
  if(keys.some(key=>!allowed.includes(key))||required.some(key=>!Object.hasOwn(value,key)))return null;
  for(const key of keys){
    const d=Object.getOwnPropertyDescriptor(value,key);
    if(!d?.enumerable||!Object.hasOwn(d,'value'))return null;
    out[key]=d.value;
  }
  return out;
}
function gapOwnArray(value,max){
  if(!Array.isArray(value)||value.length>max||Reflect.ownKeys(value).length!==value.length+1)return null;
  const out=[];
  for(let i=0;i<value.length;i++){
    const d=Object.getOwnPropertyDescriptor(value,String(i));
    if(!d?.enumerable||!Object.hasOwn(d,'value'))return null;
    out.push(d.value);
  }
  return out;
}
const gapMicrosecond=value=>Number.isSafeInteger(value)&&value>=0;
function directGapInput(raw,options){
  try{
    const o=gapOwnRecord(options,['contract','anchor','start_us','end_us','baseline','grid','candidate']);
    if(!o||o.contract!==OBSERVED_GAP_CONTRACT||
       !anchorId(o.anchor)||!gapMicrosecond(o.start_us)||!gapMicrosecond(o.end_us)||
       o.end_us-o.start_us!==7200000000)return null;
    const limits=gapOwnArray(o.grid,3);
    if(!limits||limits.length!==3||!limits.every(Number.isSafeInteger))return null;
    const [min,max,step]=limits;
    const eligible=n=>Number.isSafeInteger(n)&&step>0&&n>=Math.max(5,min)&&n<=Math.min(30,max)&&
      Number.isSafeInteger(n-min)&&(n-min)%step===0;
    if(!eligible(o.baseline)||!eligible(o.candidate))return null;
    const closed=gapOwnRecord(raw,[o.anchor],[]);
    if(!closed)return null;
    const samples=Object.hasOwn(closed,o.anchor)?gapOwnArray(closed[o.anchor],1500):[];
    if(!samples)return null;
    const grid=[-2,-1,0,1,2].map(offset=>({offset,minutes:o.baseline+offset,eligible:eligible(o.baseline+offset)}));
    grid.push({minutes:o.candidate,eligible:true});
    return {anchor:o.anchor,start:o.start_us,end:o.end_us,grid,limits,baseline:o.baseline,samples};
  }catch{return null;}
}
function directGapPoint(sample,anchor){
  try{
    const row=gapOwnRecord(sample,['entity_id','state','last_updated_us','last_changed_us','attributes']);
    if(!row||row.entity_id!==anchor||!gapMicrosecond(row.last_updated_us)||!gapMicrosecond(row.last_changed_us)||
       row.last_changed_us>row.last_updated_us||
       !(row.state===null||typeof row.state==='string'&&row.state.length<=96))return null;
    const attrs=row.attributes===null?null:gapOwnRecord(row.attributes,['device_class','restored','assumed_state'],[]);
    if(!attrs&&row.attributes!==null||attrs&&(
       Object.hasOwn(attrs,'device_class')&&!(attrs.device_class===null||typeof attrs.device_class==='string'&&attrs.device_class.length<=64)||
       ['restored','assumed_state'].some(key=>Object.hasOwn(attrs,key)&&typeof attrs[key]!=='boolean')))return null;
    const state=attrs&&!attrs.restored&&!attrs.assumed_state&&['occupancy','presence'].includes(attrs.device_class)&&
      ['on','off'].includes(row.state)?row.state:null;
    return {updatedAt:row.last_updated_us,changedAt:row.last_changed_us,state};
  }catch{return null;}
}
function gapUtc(us){
  const fraction=us%1000000,date=new Date((us-fraction)/1000).toISOString().slice(0,19);
  return date+(fraction?'.'+String(fraction).padStart(6,'0'):'')+'+00:00';
}

// Compare timestamps of closed Recorder observations, not the underlying timer,
// historical helper configuration, or continuity across unrecorded interruptions.
export function compareRecordedReturnGaps(raw,options={}){
  const strict=options&&Object.getOwnPropertyDescriptor(Object(options),'contract')?.value===OBSERVED_GAP_CONTRACT;
  const direct=strict?directGapInput(raw,options):null;
  if(strict&&!direct)return null;
  let anchor,start,end,grid,samples;
  if(direct)({anchor,start,end,grid,samples}=direct);
  else{
    ({anchor,start,end,grid}=options);
    if(!anchorId(anchor)||!ordinary(raw)||Object.keys(raw).some(key=>key!==anchor)||
       !Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end-start!==7200000||
       !Array.isArray(grid)||grid.length!==5)return null;
    samples=Object.hasOwn(raw,anchor)?raw[anchor]:[];
    if(!Array.isArray(samples)||samples.length>1500)return null;
  }
  const points=[];
  let previousStamp=-1;
  for(const sample of samples){
    if(direct){
      const point=directGapPoint(sample,anchor);
      if(!point||point.updatedAt>end||point.updatedAt<previousStamp)return null;
      previousStamp=point.updatedAt;points.push(point);continue;
    }
    if(!ordinary(sample)||(sample.entity_id!==undefined&&sample.entity_id!==anchor)||
       (sample.ei!==undefined&&sample.ei!==anchor))return null;
    const updated=sample.lu??sample.last_updated;
    const updatedAt=typeof updated==='number'?Math.round(updated*1000):
      typeof updated==='string'&&/(?:Z|[+-]\d\d:\d\d)$/.test(updated)?Date.parse(updated):NaN;
    if(!Number.isSafeInteger(updatedAt)||updatedAt<start||updatedAt>end||updatedAt<previousStamp)return null;
    previousStamp=updatedAt;
    const attr=sample.a??sample.attributes,value=sample.s??sample.state;
    const changed=sample.lc??sample.last_changed??updated;
    const changedAt=typeof changed==='number'?Math.round(changed*1000):
      typeof changed==='string'&&/(?:Z|[+-]\d\d:\d\d)$/.test(changed)?Date.parse(changed):NaN;
    if(!Number.isSafeInteger(changedAt)||changedAt>updatedAt)return null;
    const state=ordinary(attr)&&!attr.restored&&!attr.assumed_state&&
      ['occupancy','presence'].includes(attr.device_class)&&['on','off'].includes(value)?value:null;
    points.push({updatedAt,changedAt,state});
  }
  let observed=0,gaps=0,previous=null,previousChanged=null,left=null,initialSample=false;
  const minute=direct?60000000:60000;
  const counts=grid.map(()=>0);
  for(let i=0;i<points.length;){
    const point=points[i++];
    let unambiguous=point.state!==null;
    while(i<points.length&&points[i].updatedAt===point.updatedAt){
      const other=points[i++];if(other.state!==point.state||other.changedAt!==point.changedAt)unambiguous=false;
    }
    const {state,changedAt,updatedAt}=point;
    if(direct&&updatedAt<=start){
      previous=unambiguous?state:null;previousChanged=unambiguous?changedAt:null;
      initialSample=unambiguous;left=null;continue;
    }
    if(direct&&updatedAt>=end)break;
    if(!unambiguous){gaps++;previous=null;previousChanged=null;left=null;continue;}
    if(previous===state){
      // A new last_changed on the same recorded state is a missing state
      // transition, not an attributes-only update. Do not bridge that gap.
      if(changedAt!==previousChanged){gaps++;left=null;previousChanged=changedAt;}
      continue;
    }
    if(previous!==null&&changedAt!==updatedAt){gaps++;previous=state;previousChanged=changedAt;left=null;continue;}
    if(state==='off')left=previous==='on'?changedAt:null;
    else if(previous==='off'&&left!==null){
      const gap=changedAt-left;left=null;
      if(gap>0){
        observed++;grid.forEach(({eligible,minutes},i)=>{if(eligible&&gap<=minutes*minute)counts[i]++;});
      }else if(direct)gaps++;
    }
    previous=state;previousChanged=changedAt;
  }
  const variants=Object.freeze(grid.map((row,i)=>
    Object.freeze({...row,covered:observed&&row.eligible?counts[i]:null})));
  if(!direct)return Object.freeze({observed,gaps,variants});
  return Object.freeze({schema:OBSERVED_GAP_CONTRACT,source:'ha_recorder',start:gapUtc(start),end:gapUtc(end),
    observed,gaps,initial_sample:initialSample,baseline:direct.baseline,grid:Object.freeze(direct.limits),
    variants:Object.freeze(variants.slice(0,5)),selected:variants[5]});
}

async function inspectReturnGapBasis({anchor,rule,helper,current,callWS,getState}){
  if(!anchorId(anchor)||!ruleId(rule)||!helperId(helper)||!current())return null;
  const workspace=await callWS({type:'pilotsuite_single_action/workspace',anchor,include_rule_parameters:true});
  if(!current()||typeof workspace?.zone!=='string'||!Array.isArray(workspace.rule_parameters)||
     workspace.rule_parameters.length>128||!['off','on'].includes(workspace.presence))return null;
  const sameRule=workspace.rule_parameters.filter(row=>row?.rule===rule);
  if(sameRule.length!==1||sameRule[0].entity!==helper||sameRule[0].kind!=null||sameRule[0].step_paths!=null||
     workspace.rule_parameters.filter(row=>row?.entity===helper).length!==1)return null;
  const proof=await callWS({type:'pilotsuite_single_action/inspect',anchor,entity:helper});
  if(!current()||proof?.entity!==helper||proof.unit!=='min'||proof.parameter!=='set_minutes'||
     proof.rule_parameter?.entity!==rule||typeof proof.revision!=='string'||!proof.revision||
     typeof proof.reported!=='string'||!Number.isFinite(Date.parse(proof.reported))||
     typeof proof.context!=='string'||!proof.context||typeof proof.registry_id!=='string'||!proof.registry_id)return null;
  const timerBase=getState(helper),ruleState=getState(rule),presence=getState(anchor);
  const number=Number(proof.value),grid=legacyMinuteGrid(number,proof.bounds);
  if(!grid||!grid.some(row=>row.offset!==0&&row.eligible)||typeof proof.value!=='string'||!/^\d+(?:[.]0+)?$/.test(proof.value)||
     timerBase?.entity_id!==helper||Number(timerBase.state)!==number||timerBase.attributes?.unit_of_measurement!=='min'||
     timerBase.attributes?.restored||timerBase.attributes?.assumed_state||
     timerBase.context?.id!==proof.context||Date.parse(timerBase.last_updated)!==Date.parse(proof.reported)||
     !same(proof.bounds,['min','max','step'].map(key=>Number(timerBase.attributes?.[key])))||
     ruleState?.entity_id!==rule||ruleState.state!=='on'||ruleState.attributes?.restored||ruleState.attributes?.assumed_state||
     !safeState(anchor,presence)||!['occupancy','presence'].includes(presence.attributes?.device_class))return null;
  return {proof:[proof.revision,proof.registry_id,proof.reported,proof.context,proof.value,...proof.bounds],grid,presence:presence.state};
}

export function createLegacyHabitusSession({callWS,getState,isCurrent,watchRegistry,now=()=>Math.floor(performance.now())}){
  let pending=null;
  function cancel(){
    const active=pending;pending=null;
    active?.observer?.cancel();active?.gaps?.cancel();active?.watch?.stop();
  }
  async function prepare({anchor,isCurrent:ui}={}){
    const passes=()=>isCurrent()&&ui?.()===true;
    const scope=await inspectLegacyHabitusScope({anchor,callWS,getState,isCurrent:passes});
    return passes()&&scope?Object.freeze([...scope.direct]):null;
  }
  async function begin({anchor,ids,durationMs,isCurrent:ui}={}){
    if(pending||!isCurrent()||ui?.()!==true||!anchorId(anchor)||!durations.has(durationMs)||
       !Array.isArray(ids)||!ids.length||ids.length>TARGETS||!ids.every(lightId)||new Set(ids).size!==ids.length)return null;
    const candidate={anchor,ids:new Set([anchor,...ids]),observer:null,watch:null,token:{},finishRequested:false};
    pending=candidate;
    const alive=()=>pending===candidate&&isCurrent()&&ui?.()===true;
    candidate.alive=alive;
    const stop=()=>{if(pending===candidate)cancel();};
    try{
      candidate.watch=watchRegistry(stop);
      if(!candidate.watch||await candidate.watch.ready!==true||!alive()){stop();return null;}
      const scope=await inspectLegacyHabitusScope({anchor,callWS,getState,isCurrent:alive});
      if(!alive()||!scope||!same(scope.direct,[...ids].sort())){stop();return null;}
      candidate.witness=new Map(scope.baseline);
      candidate.started=now();
      candidate.deadline=candidate.started+durationMs;
      candidate.observer=startLegacyHabitusObservation({optedIn:true,anchor,lights:scope.direct,scopeToken:candidate.token,
       baseline:scope.baseline,now:candidate.started,durationMs});
      if(!candidate.observer){stop();return null;}
      return Object.freeze({cancel:stop,finish:async()=>{
        if(!alive()||candidate.finishRequested){stop();return null;}
        candidate.finishRequested=true;
        const finishTime=now();
        if(finishTime<candidate.deadline){stop();return null;}
        const newest=await inspectLegacyHabitusScope({anchor,callWS,getState,isCurrent:alive});
        if(!alive()||!newest||newest.tag!==scope.tag||!same(newest.identities,scope.identities)||!same(newest.direct,scope.direct)||
           [...candidate.witness].some(([id,value])=>newest.baseline.get(id)!==value)){
          stop();return null;
        }
        const result=candidate.observer.finish(now(),candidate.token);
        stop();return result;
      }});
    }catch{stop();return null;}
  }
  async function capture({anchor,isCurrent:ui}={}){
    const passes=()=>isCurrent()&&ui?.()===true;
    const snapshot=current=>captureLegacySceneSnapshot({anchor,callWS,getState,isCurrent:current,includeScope:true});
    const initial=await snapshot(passes);
    if(!passes())return null;
    if(!initial)return readLegacyLightDisplay({anchor,callWS,getState,isCurrent:passes});
    return Object.freeze({rows:initial.rows,compare:async()=>{
      if(!passes())return null;
      const latest=await snapshot(passes);
      return passes()?compareLegacySceneSnapshots(initial,latest):null;
    }});
  }

  async function beginGaps({anchor,rule,helper,durationMs,isCurrent:ui}={}){
    if(pending||!isCurrent()||ui?.()!==true||!anchorId(anchor)||!ruleId(rule)||!helperId(helper)||!durations.has(durationMs))return null;
    const candidate={anchor,helper,rule,ids:new Set([anchor,helper,rule]),gaps:null,watch:null,finishRequested:false};
    pending=candidate;
    const alive=()=>pending===candidate&&isCurrent()&&ui?.()===true;
    candidate.alive=alive;
    const stop=()=>{if(pending===candidate)cancel();};
    const read=()=>inspectReturnGapBasis({anchor,rule,helper,current:alive,callWS,getState});
    try{
      candidate.watch=watchRegistry(stop);
      if(!candidate.watch||await candidate.watch.ready!==true||!alive()){stop();return null;}
      const basis=await read();
      if(!alive()||!basis){stop();return null;}
      candidate.deadline=now()+durationMs;
      candidate.gaps=createReturnGapObservation({initial:basis.presence,deadline:candidate.deadline,grid:basis.grid});
      return Object.freeze({cancel:stop,finish:async()=>{
        if(!alive()||candidate.finishRequested){stop();return null;}
        candidate.finishRequested=true;
        if(now()<candidate.deadline){stop();return null;}
        try{
          const newest=await read();
          if(!alive()||!newest||!same(basis.proof,newest.proof)){stop();return null;}
          const result=candidate.gaps.finish(now());stop();return result;
        }catch{stop();return null;}
      }});
    }catch{stop();return null;}
  }
  async function historyGaps({anchor,rule,helper,isCurrent:ui}={}){
    const current=()=>isCurrent()&&ui?.()===true;
    if(!current())return null;
    const read=()=>inspectReturnGapBasis({anchor,rule,helper,current,callWS,getState});
    const exactAnchor=async()=>{
      const entries=await callWS({type:'config/entity_registry/get_entries',entity_ids:[anchor]});
      if(!current()||!ordinary(entries)||Object.keys(entries).length!==1)return null;
      const entry=entries[anchor];
      if(!row(entry,anchor)||entry.labels.length!==2||!entry.labels.includes('habitus_zone'))return null;
      return [entry.id,entry.platform,...[...entry.labels].sort()];
    };
    try{
      const first=await read();
      if(!first||!current())return null;
      const helperSample=getState(helper);
      const original=await exactAnchor();
      if(!original||!current())return null;
      const end=Date.now(),start=end-7200000;
      const raw=await callWS({type:'history/history_during_period',
        start_time:new Date(start).toISOString(),end_time:new Date(end).toISOString(),entity_ids:[anchor],
        include_start_time_state:false,minimal_response:false,no_attributes:false,significant_changes_only:false});
      if(!current())return null;
      const latest=await read();
      if(!latest||!same(first.proof,latest.proof)||!current())return null;
      const identity=await exactAnchor();
      if(!identity||!same(original,identity)||!current()||getState(helper)!==helperSample||getState(rule)?.state!=='on')return null;
      return compareRecordedReturnGaps(raw,{anchor,start,end,grid:first.grid});
    }catch{return null;}
  }

  async function history({anchor,isCurrent:ui}={}){
    const passes=()=>isCurrent()&&ui?.()===true;
    if(!passes())return null;
    try{
      const {normalizeLegacyZoneHistory:normalize}=await import('./legacy-zone-history.js');
      return await readLegacyZoneActivity({anchor,callWS,getState,isCurrent:passes,normalize});
    }catch{return null;}
  }
  async function detailHistory({anchor,entity,registry,isCurrent:ui}={},association=false){
    const current=()=>isCurrent()&&ui?.()===true;
    if(!anchorId(anchor)||!lightId(entity)||typeof registry!=='string'||!registry||registry.length>128||!current())return null;
    const scope=()=>inspectLegacyHabitusScope({anchor,callWS,getState,isCurrent:current,onlyLight:entity});
    try{
      const first=await scope();
      if(!first||!current()||first.direct[0]!==entity||first.identities[1]!==registry)return null;
      const end=Date.now(),start=end-7200000;
      const raw=await callWS({type:'history/history_during_period',
        start_time:new Date(start).toISOString(),end_time:new Date(end).toISOString(),entity_ids:association?[anchor,entity]:[entity],
        include_start_time_state:false,minimal_response:false,no_attributes:false,significant_changes_only:false});
      if(!current())return null;
      const history=await import('./legacy-zone-history.js');
      const normalize=association?history.normalizeLegacyHabitusHistory:history.normalizeLegacyDimHistory;
      const latest=await scope();
      if(!current()||!sameScope(first,latest)||!safeState(entity,getState(entity)))return null;
      return normalize(raw,{anchor,entity,start,end});
    }catch{return null;}
  }
  const dimHistory=request=>detailHistory(request);
  const habitusHistory=request=>detailHistory(request,true);

  async function motionSources({a,b,isCurrent:ui}={}){
    const current=()=>isCurrent()&&ui?.()===true;
    if(!anchorId(a)||!anchorId(b)||a===b||!current())return null;
    const source=async anchor=>{
      const data=await callWS({type:'pilotsuite_single_action/workspace',anchor,include_history_sources:true});
      if(!current()||typeof data?.zone!=='string'||!data.zone.trim()||!Array.isArray(data.history_sources)||
         data.history_sources.length>512||!['on','off'].includes(data.presence))return null;
      const candidates=data.history_sources.map(item=>item?.entity).filter(anchorId);
      if(new Set(candidates).size!==candidates.length||candidates.includes(anchor))return null;
      const motions=candidates.filter(id=>getState(id)?.attributes?.device_class==='motion');
      if(motions.length!==1||!safeState(motions[0],getState(motions[0])))return null;
      return motions[0];
    };
    try{
      const [x,y]=await Promise.all([source(a),source(b)]);
      if(!current()||!x||!y||new Set([a,b,x,y]).size!==4)return null;
      const ids=[a,b,x,y];
      const entries=await callWS({type:'config/entity_registry/get_entries',entity_ids:ids});
      if(!current()||!ordinary(entries)||Object.keys(entries).length!==ids.length||
         ids.some(id=>!row(entries[id],id)||!safeState(id,getState(id)))||
         new Set(ids.map(id=>entries[id].id)).size!==ids.length||
         ![x,y].every(id=>getState(id)?.attributes?.device_class==='motion'&&
           !['group','switch_as_x','template'].includes(entries[id].platform)))return null;
      const anchorTag=id=>entries[id].labels.length===2&&entries[id].labels.includes('habitus_zone')?
        entries[id].labels.find(label=>label!=='habitus_zone'):null;
      const first=anchorTag(a),second=anchorTag(b);
      if(!first||!second||first===second||!entries[x].labels.includes(first)||entries[x].labels.includes(second)||
         !entries[y].labels.includes(second)||entries[y].labels.includes(first)||
         [x,y].some(id=>entries[id].labels.includes('habitus_zone')))return null;
      return {a:x,b:y,identity:JSON.stringify(ids.map(id=>[id,entries[id].id,entries[id].platform,...[...entries[id].labels].sort()]))};
    }catch{return null;}
  }

  function original({anchor,entity,registry,isCurrent:ui}={}){
    const passes=()=>isCurrent()&&ui?.()===true;
    return resolveLegacyTimelineOriginal({anchor,entity,registry,callWS,getState,isCurrent:passes});
  }
  function stateChanged(event){
    const active=pending;
    if(!active||!active.ids.has(event?.entity_id)||(!active.observer&&!active.gaps))return;
    if(!active.alive()){cancel();return;}
    const received=now();
    if(received>=active.deadline)return;
    const id=event.entity_id,before=event.old_state,after=event.new_state;
    if(active.gaps){
      if(id===active.helper){cancel();return;} // a changed value/report invalidates the original basis
      if(id===active.rule){
        if(!before||!after||before.state!=='on'||after.state!=='on'||before.attributes?.id!==after.attributes?.id||
           after.attributes?.restored||after.attributes?.assumed_state)cancel();
        return;
      }
      if(!safeState(id,before)||!safeState(id,after)||!active.gaps.read({before:before.state,after:after.state,at:received}))cancel();
      return;
    }
    if(!safeState(id,before)||!safeState(id,after)||active.witness.get(id)!==before.state){cancel();return;}
    active.witness.set(id,after.state);
    active.observer.observe({entity:id,before:before.state,after:after.state},received,active.token);
  }
  return Object.freeze({prepare,begin,beginGaps,historyGaps,capture,history,dimHistory,habitusHistory,motionSources,original,cancel,stateChanged});
}
