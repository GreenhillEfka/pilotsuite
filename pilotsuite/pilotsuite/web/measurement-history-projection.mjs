/**
 * Passive measurement history projection for one explicitly identified W02
 * zone/module/member context. Recorded samples and coverage are provided by
 * the caller; this module neither reads a source nor qualifies observation
 * coverage, resolves sensors, estimates intermediate values or interprets a
 * measured change as a device effect.
 */
import { resolveNativeAnchorOccupancy, resolveAreaMeasurementReferences } from './zone-role-reference.mjs';

const VERSION='pilotsuite.passive-measurement-history/1';
const STATUSES=new Set(['recorded','unknown','unavailable','missing']);
const COVERAGE=new Set(['covered','unknown','unavailable']);
const MEMBER_KEYS=['id','snapshot_id','state','numeric','unit','brightnessPct','source_id','reported_at'];
const LIMIT='Nur übergebene tatsächliche Messpunkte im gewählten Zeitraum. Eine vorherige Meldung und der aktuelle gemeldete Wert sind getrennte Angaben. Nicht belegte Abdeckung und fehlende Werte werden als Lücken dargestellt; keine Zwischenwerte, Hochrechnung oder Verbrauchsberechnung.';
const byId=(a,b)=>a<b?-1:a>b?1:0;
const fail=(where,reason)=>{throw new TypeError(where+': '+reason);};

function record(value,keys,where){
  if(!value||typeof value!=='object'||Array.isArray(value)||
      ![Object.prototype,null].includes(Object.getPrototypeOf(value))||
      Object.keys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)))
    fail(where,'unexpected or missing record fields');
  return value;
}
function list(value,where){
  if(!Array.isArray(value)||Array.from(value).some((_,i)=>!Object.hasOwn(value,i)))
    fail(where,'expected a complete explicit array');
  return value;
}
function id(value,where){
  if(typeof value!=='string'||value.length===0||value.trim()!==value)
    fail(where,'expected an existing exact identifier');
  return value;
}
function optId(value,where){return value===null?null:id(value,where);}
function revision(value,where){
  if(Number.isSafeInteger(value)&&value>=0)return value;
  return id(value,where);
}
function tick(value,where){
  if(!Number.isSafeInteger(value)||value<0) fail(where,'expected nonnegative safe integer epoch microseconds');
  return value;
}
function deepFreeze(value){
  if(value!==null&&typeof value==='object'){
    for(const child of Object.values(value))deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
function scopeOf(value,where){
  const x=record(value,['zone_id','revision','snapshot_id','module_id'],where);
  return {zone_id:id(x.zone_id,where+'.zone_id'),revision:revision(x.revision,where+'.revision'),
    snapshot_id:id(x.snapshot_id,where+'.snapshot_id'),module_id:id(x.module_id,where+'.module_id')};
}
function contextOf(value,where){
  const x=record(value,['scope','member_id','reference_id','source_id','unit','time_basis'],where);
  if(x.time_basis!=='unix_epoch_us')fail(where,'expected explicitly normalized epoch microseconds');
  return {scope:scopeOf(x.scope,where+'.scope'),member_id:id(x.member_id,where+'.member_id'),
    reference_id:optId(x.reference_id,where+'.reference_id'),source_id:id(x.source_id,where+'.source_id'),
    unit:id(x.unit,where+'.unit'),time_basis:x.time_basis};
}
function exactContext(value,expected,where){
  const actual=contextOf(value,where);
  if(Object.keys(expected.scope).some(k=>actual.scope[k]!==expected.scope[k])||
     ['member_id','reference_id','source_id','unit','time_basis'].some(k=>actual[k]!==expected[k]))
    fail(where,'history context differs from explicitly declared binding');
}
function uniqueRows(rows,key,where){
  const index=new Map();
  for(const [i,row] of list(rows,where).entries()){
    if(!row||typeof row!=='object'||Array.isArray(row)||!Object.hasOwn(row,key))
      fail(where+'['+i+']','invalid projected identity record');
    const k=id(row[key],where+'['+i+'].'+key);
    if(index.has(k))fail(where+'['+i+']','duplicate projected identity');
    index.set(k,row);
  }
  return index;
}
function uniqueIds(value,where){
  const ids=list(value,where).map(x=>id(x,where));
  if(new Set(ids).size!==ids.length)fail(where,'duplicate declared identity');
  return ids;
}
function currentMember(value,scope,where){
  const m=record(value,MEMBER_KEYS,where);
  if(m.snapshot_id!==scope.snapshot_id)fail(where,'mixed current observation snapshot');
  if(m.state!==null&&typeof m.state!=='string')fail(where,'invalid reported State text');
  const num=m.numeric;
  if(num!==null&&(typeof num!=='number'||!Number.isFinite(num)))fail(where,'invalid declared normalized number');
  const brightness=m.brightnessPct;
  if(brightness!==null&&(typeof brightness!=='number'||!Number.isFinite(brightness)||
      brightness<0||brightness>100||(m.state!=='on'&&m.state!=='off')))
    fail(where,'invalid declared brightness');
  if(num!==null&&(m.state===null||m.state===''||m.state==='unknown'||m.state==='unavailable'))
    fail(where,'missing current State cannot carry a normalized value');
  // Copy supplied normalized W02 fields. Never derive numeric from State.
  return {id:id(m.id,where+'.id'),snapshot_id:scope.snapshot_id,state:m.state,numeric:num,
    unit:optId(m.unit,where+'.unit'),brightnessPct:brightness,
    source_id:optId(m.source_id,where+'.source_id'),reported_at:optId(m.reported_at,where+'.reported_at')};
}
function bind(zone,context){
  const keys=['zone_id','revision','snapshot_id','memberships','members','references','presence','modules'];
  const anchorDeclared=!!(zone&&typeof zone==='object'&&Object.hasOwn(zone,'presence_anchor_report'));
  if(anchorDeclared)keys.push('presence_anchor_report');
  if(zone&&Object.hasOwn(zone,'area_measurements'))keys.push('area_measurements');
  const z=record(zone,keys,'zone');
  const s=context.scope;
  if(id(z.zone_id,'zone.zone_id')!==s.zone_id||revision(z.revision,'zone.revision')!==s.revision||
      id(z.snapshot_id,'zone.snapshot_id')!==s.snapshot_id)
    fail('zone','zone, revision or snapshot does not match explicit scope');
  const memberships=uniqueRows(z.memberships,'id','zone.memberships');
  for(const m of memberships.values()){
    const row=record(m,['id','basis'],'zone.membership');
    const basis=list(row.basis,'zone.membership.basis');
    if(basis.some(b=>b!=='direct'&&b!=='effective')||new Set(basis).size!==basis.length)
      fail('zone.membership','invalid supplied membership basis');
  }
  // Qualify only the exact optional common root field. Its occupancy is not
  // a measurement, ordinary member, selected reference or history source.
  if(anchorDeclared)resolveNativeAnchorOccupancy(z);
  // Room-wide Area references aren't implicit module history bindings.
  // Preserve the existing explicitly selected member/module history semantics.
  resolveAreaMeasurementReferences(z);
  if(!memberships.has(context.member_id))fail('context','member outside declared zone membership');
  const modules=uniqueRows(z.modules,'module_id','zone.modules');
  const selected=modules.get(s.module_id);
  if(!selected)fail('context','undeclared module');
  const module=record(selected,['module_id','roles'],'zone.module');
  const roles=record(module.roles,['presence','light','lux'],'zone.module.roles');
  const refs=uniqueRows(z.references,'reference_id','zone.references');
  if(context.reference_id!==null){
    const ref=refs.get(context.reference_id);
    if(!ref)fail('context','undeclared reference');
    const r=record(ref,['reference_id','member_ids','report_member_id'],'zone.reference');
    const sourceMembers=uniqueIds(r.member_ids,'zone.reference.member_ids');
    const report=optId(r.report_member_id,'zone.reference.report_member_id');
    if(sourceMembers.some(mid=>!memberships.has(mid))||(report!==null&&!memberships.has(report)))
      fail('context','declared reference is outside zone membership');
    if(!sourceMembers.includes(context.member_id)&&report!==context.member_id)
      fail('context','member outside explicitly requested reference');
    // Require the explicit reference to be a selected binding of this
    // module. Never resolve ambiguous or absent candidates by name.
    let declared=false;
    for(const role of ['presence','light','lux']){
      const b=record(roles[role],['role','status','reason','reference_ids','reference_id','report_member_id'],'zone.module.role');
      if(b.role!==role) fail('zone.module.role','inconsistent role identity');
      if((b.status==='known'||b.status==='unavailable')&&b.reference_id===context.reference_id){
        if(!Array.isArray(b.reference_ids)||b.reference_ids.length!==1||
            b.reference_ids[0]!==context.reference_id||b.report_member_id!==report)
          fail('context','inconsistent selected reference descriptor');
        declared=true;
      }
    }
    if(!declared)fail('context','no selected module binding for requested reference');
  }
  const observations=uniqueRows(z.members,'id','zone.members');
  let selectedReport=null;
  for(const [mid,row] of observations){
    if(!memberships.has(mid))fail('zone.members','observation outside declared zone membership');
    const out=currentMember(row,s,'zone.member');
    if(mid===context.member_id)selectedReport=out;
  }
  return {kind:context.reference_id===null?'declared_zone_member':'declared_module_reference',report:selectedReport};
}
export function currentReport(report,unit){
  if(report===null)return {status:'not_supplied',same_unit:null,report:null};
  const same_unit=report.unit===null?null:report.unit===unit;
  let status='non_numeric';
  if(report.state===null||report.state===''||report.state==='unknown')status='unknown';
  else if(report.state==='unavailable')status='unavailable';
  else if(report.numeric!==null)status=same_unit===true?'reported_numeric':'unit_mismatch';
  return {status,same_unit,report};
}
function interval(value,where){
  const start_us=tick(value.start_us,where+'.start_us'),end_us=tick(value.end_us,where+'.end_us');
  if(start_us>=end_us)fail(where,'expected a positive time span');
  return {start_us,end_us};
}
function coverageSpans(raws,ctx,win){
  const spans=list(raws,'coverage').map((raw,i)=>{
    const where='coverage['+i+']';
    const c=record(raw,['context','start_us','end_us','status'],where);
    exactContext(c.context,ctx,where+'.context');
    const span=interval(c,where);
    if(span.start_us<win.start_us||span.end_us>win.end_us||!COVERAGE.has(c.status))
      fail(where,'coverage outside window or unknown declaration');
    return {...span,status:c.status};
  }).sort((a,b)=>a.start_us-b.start_us||a.end_us-b.end_us);
  const out=[];
  let boundary=win.start_us;
  for(const span of spans){
    if(span.start_us<boundary)fail('coverage','overlapping coverage declarations');
    if(span.start_us>boundary)out.push({start_us:boundary,end_us:span.start_us,status:'not_declared'});
    out.push(span);
    boundary=span.end_us;
  }
  if(boundary<win.end_us)out.push({start_us:boundary,end_us:win.end_us,status:'not_declared'});
  return out;
}
function coveredRuns(spans){
  const runs=[];
  for(const span of spans){
    if(span.status!=='covered')continue;
    const prev=runs[runs.length-1];
    if(prev&&prev.end_us===span.start_us)prev.end_us=span.end_us;
    else runs.push({start_us:span.start_us,end_us:span.end_us});
  }
  return runs;
}
function fullyCovered(a,b,runs){
  if(a===b)return true; // agreeing simultaneous recorded points; no elapsed span
  let lo=0,hi=runs.length;
  while(lo<hi){
    const mid=Math.floor((lo+hi)/2);
    if(runs[mid].start_us<=a)lo=mid+1; else hi=mid;
  }
  return lo>0 && runs[lo-1].end_us>=b;
}
function sample(raw,ctx,where){
  const s=record(raw,['context','sample_id','timestamp_us','status','value','unit'],where);
  exactContext(s.context,ctx,where+'.context');
  const sample_id=id(s.sample_id,where+'.sample_id'),timestamp_us=tick(s.timestamp_us,where+'.timestamp_us');
  if(!STATUSES.has(s.status))fail(where,'unknown supplied sample status');
  const unit=optId(s.unit,where+'.unit');
  if(s.status==='recorded'){
    if(typeof s.value!=='number'||!Number.isFinite(s.value)||unit!==ctx.unit)
      fail(where,'recorded sample requires finite supplied value and exact unit');
  }else if(s.value!==null||(unit!==null&&unit!==ctx.unit)){
    fail(where,'gap record requires null value and matching or absent unit');
  }
  return {sample_id,timestamp_us,status:s.status,value:s.value,unit};
}
function samePayload(a,b){
  return Object.is(a.timestamp_us,b.timestamp_us)&&a.status===b.status&&Object.is(a.value,b.value)&&a.unit===b.unit;
}
function samplesOf(value,ctx,win,carry){
  const ids=new Map(),times=new Map();
  for(const [i,raw] of list(value,'samples').entries()){
    const where='samples['+i+']';
    const s=sample(raw,ctx,where);
    if(s.timestamp_us<win.start_us||s.timestamp_us>win.end_us)
      fail(where,'record outside inclusive requested measurement window');
    if(carry&&s.sample_id===carry.sample_id)fail(where,'carry-in reuses an in-window sample identity');
    const existing=ids.get(s.sample_id);
    if(existing){
      if(!samePayload(existing,s))fail(where,'conflicting duplicate sample identity');
      continue; // all validated fields (matched context included) are identical
    }
    const atTime=times.get(s.timestamp_us);
    if(atTime&&!samePayload(atTime,s))fail(where,'contradictory samples at the same exact timestamp');
    ids.set(s.sample_id,s);
    if(!atTime)times.set(s.timestamp_us,s);
  }
  return Array.from(ids.values()).sort((a,b)=>a.timestamp_us-b.timestamp_us||byId(a.sample_id,b.sample_id));
}
function plot(samples,spans){
  const points=[],gaps=[],segments=[],runs=coveredRuns(spans);
  let previous=null,segment=null;
  for(const s of samples){
    if(s.status!=='recorded'){
      gaps.push({sample_id:s.sample_id,timestamp_us:s.timestamp_us,status:s.status,unit:s.unit});
      previous=null;segment=null;
      continue;
    }
    const point={sample_id:s.sample_id,timestamp_us:s.timestamp_us,value:s.value,unit:s.unit};
    const idx=points.length;
    points.push(point);
    if(segment===null||!fullyCovered(previous.timestamp_us,s.timestamp_us,runs)){
      segment={point_indices:[]};
      segments.push(segment);
    }
    segment.point_indices.push(idx);
    previous=point;
  }
  let last_recorded_point=null;
  if(points.length){
    const last=points[points.length-1];
    const sample_ids=[];
    for(let i=points.length-1;i>=0&&points[i].timestamp_us===last.timestamp_us;i--)
      sample_ids.push(points[i].sample_id);
    last_recorded_point={timestamp_us:last.timestamp_us,value:last.value,unit:last.unit,
      sample_ids:sample_ids.reverse()};
  }
  return {points,segments,gaps,last_recorded_point};
}

/**
 * Input includes actual W02 zone DTO, explicit history context and window,
 * declared coverage time spans, recorded samples and optional prior context.
 * Actual point boundaries are inclusive [start,end]; this does not change
 * any W08 event-window convention. Coverage spans denote interpoint
 * continuity, not sample generation. Uncovered intervals stay gaps.
 */
export function projectMeasurementHistory(input){
  const x=record(input,['zone','context','window','coverage','samples','carry_in'],'history');
  const ctx=contextOf(x.context,'context');
  const bound=bind(x.zone,ctx);
  const win=interval(record(x.window,['start_us','end_us'],'window'),'window');
  const spans=coverageSpans(x.coverage,ctx,win);
  const carry=x.carry_in===null?null:sample(x.carry_in,ctx,'carry_in');
  if(carry&&carry.timestamp_us>=win.start_us)
    fail('carry_in','carry-in must be strictly before inclusive requested window');
  const samples=samplesOf(x.samples,ctx,win,carry);
  return deepFreeze({schema:VERSION,context:ctx,binding:bound.kind,window:win,
    coverage:spans,carry_in:carry,...plot(samples,spans),current_report:currentReport(bound.report,ctx.unit),
    statement_limit:LIMIT});
}

// A read-only second view on the same Recorder responses. This compares the
// currently selected homogeneous sources, not a reconstruction of past group
// membership or the original HA aggregation algorithm.
export function projectSourceComparison(reply, candidate){
  const validId=x=>typeof x==='string'&&/^sensor\.[a-z0-9_]{1,192}$/.test(x);
  const keys=['entity_id','member_id','revision'];
  const unit=reply?.unit;
  // A future verified producer can use identical temperature or relative
  // humidity units. Never convert or silently combine different dimensions.
  const range=unit==='lx'?[0,1e100]:unit==='°C'?[-273.15,1e6]:unit==='°F'?[-459.67,1e6]:unit==='%'?[0,100]:null;
  const {start_us,end_us}=reply?.window??{};
  if(!range||reply?.status!=='history_comparison'||reply.basis!=='today_sources'||
     candidate?.kind!=='aggregate'||candidate.sources_complete!==true||
     !validId(candidate.entity_id)||!/^registry:[a-f0-9]{32}$/.test(candidate.member_id)||
     !/^[a-f0-9]{64}$/.test(candidate.revision)||
     keys.some(k=>reply.aggregate?.[k]!==candidate[k])||
     !Number.isSafeInteger(start_us)||start_us<0||!Number.isSafeInteger(end_us)||end_us-start_us!==7200000000||
     !Array.isArray(candidate.source_ids)||candidate.source_ids.length<2||candidate.source_ids.length>8||
     candidate.source_ids.includes(candidate.entity_id)||!candidate.source_ids.every(validId)||
     new Set(candidate.source_ids).size!==candidate.source_ids.length||
     !Array.isArray(reply.sources)||reply.sources.length!==candidate.source_ids.length||
     reply.native?.entity_id!==candidate.entity_id)throw new Error('history_unavailable');
  const step=300000000,count=24,maxSpread=120000000;
  function checked(row){
    if(!row||!validId(row.entity_id)||typeof row.name!=='string'||row.name.length<1||row.name.length>192||
       !Array.isArray(row.samples)||row.samples.length>1500)throw new Error('history_unavailable');
    const points=[];
    for(const s of row.samples){
      if(!s||!Number.isSafeInteger(s.timestamp_us)||s.timestamp_us<start_us||s.timestamp_us>end_us||
         points.length&&points.at(-1).timestamp_us>=s.timestamp_us||
         !['recorded','missing','unknown','unavailable'].includes(s.status)||
         (s.status==='recorded'?s.unit!==unit||!Number.isFinite(s.value)||s.value<range[0]||s.value>range[1]:s.value!==null||s.unit!==null))
        throw new Error('history_unavailable');
      points.push({timestamp_us:s.timestamp_us,value:s.value,status:s.status});
    }
    return {entity_id:row.entity_id,name:row.name,points};
  }
  const sources=reply.sources.map(checked);
  if(new Set(sources.map(r=>r.entity_id)).size!==sources.length||sources.some(r=>!candidate.source_ids.includes(r.entity_id)))
    throw new Error('history_unavailable');
  sources.sort((a,b)=>a.entity_id.localeCompare(b.entity_id));
  const native=checked(reply.native);
  const bins=Array.from({length:count},(_,i)=>({start_us:start_us+i*step,end_us:start_us+(i+1)*step,values:[],gaps:0}));
  for(const source of sources){
    const events=Array.from({length:count},()=>[]);
    for(const p of source.points)events[Math.min(count-1,Math.floor((p.timestamp_us-start_us)/step))].push(p);
    for(const [i,bin] of bins.entries()){
      const list=events[i],last=list.at(-1);
      const gap=list.some(p=>p.status!=='recorded');
      if(gap)bin.gaps++;
      // The last actual sample per source in this window. A later unknown
      // invalidates the earlier numeric value; nothing is carried forward.
      bin.values.push({entity_id:source.entity_id,name:source.name,
        value:last?.status==='recorded'?last.value:null,timestamp_us:last?.timestamp_us??null,
        status:last?.status??'missing',gap});
    }
  }
  for(const bin of bins){
    const observed=bin.values.filter(v=>v.status==='recorded');
    bin.count=observed.length;
    const spread=observed.length?Math.max(...observed.map(v=>v.timestamp_us))-Math.min(...observed.map(v=>v.timestamp_us)):null;
    bin.spread_us=spread;
    // Full band only when all selected sources have a measured value within
    // this bin, no explicit gaps, and reports are at most two minutes apart.
    bin.comparable=observed.length===sources.length&&!bin.gaps&&spread<=maxSpread;
    bin.mean=bin.comparable?observed.reduce((n,r)=>n+r.value/sources.length,0):null;
    bin.min=bin.comparable?Math.min(...observed.map(v=>v.value)):null;
    bin.max=bin.comparable?Math.max(...observed.map(v=>v.value)):null;
  }
  return deepFreeze({unit,window:{start_us,end_us},expected:sources.length,bins,native,max_spread_us:maxSpread});
}

// Separate native attributes of ONE selected thermostat. No estimate from
// its mode, room sensor or any other thermostat is permitted.
export function projectThermostatHistory(reply,member){
  const unit=member?.unit,{start_us,end_us}=reply?.window??{};
  if(!member||reply?.status!=='history_climate'||reply.entity_id!==member.entity_id||
     !['°C','°F'].includes(unit)||reply.unit!==unit||!Number.isSafeInteger(start_us)||start_us<0||
     !Number.isSafeInteger(end_us)||end_us-start_us!==7200000000||!Array.isArray(reply.samples)||reply.samples.length>1500)
    throw new Error('history_unavailable');
  const keys=['actual','target','target_low','target_high'],points=[];
  for(const p of reply.samples){
    if(!p||!Number.isSafeInteger(p.timestamp_us)||p.timestamp_us<start_us||p.timestamp_us>end_us||
       points.length&&points.at(-1).timestamp_us>=p.timestamp_us||!STATUSES.has(p.status)||
       keys.some(k=>p[k]!==null&&(!Number.isFinite(p[k])||p[k]<(unit==='°C'?-273.15:-459.67)||p[k]>1e6))||
       (p.status==='recorded'?(!['heat','cool','auto','off','dry','fan_only','heat_cool'].includes(p.mode)||keys.every(k=>p[k]===null)):
         (p.mode!==null||keys.some(k=>p[k]!==null)))||
       (p.target_low===null)!==(p.target_high===null)||
       (p.target_low!==null&&(p.target!==null||p.target_low>p.target_high)))throw new Error('history_unavailable');
    points.push({timestamp_us:p.timestamp_us,status:p.status,mode:p.mode,actual:p.actual,target:p.target,target_low:p.target_low,target_high:p.target_high});
  }
  return deepFreeze({entity_id:reply.entity_id,window:{start_us,end_us},unit,points});
}
