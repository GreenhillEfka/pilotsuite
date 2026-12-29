/**
 * Prepare one existing Stock selected-zone projection for the common HostV1.
 *
 * The caller supplies the actual Stock current projection and its explicitly
 * matched native anchor/tag, stable domain scope, member aliases and existing
 * role/reference declarations. This module has no producer access, route
 * change, registry, role inference, state normalization or formatter of its own.
 * It does not claim that the external scope or stable alias came from an
 * authenticated source; those facts are absent from Stock's ordinary DTO.
 */
import {stockReportValueCorresponds} from './stock-report-value-correspondence.mjs';

const VERSION='pilotsuite.passive-stock-zone-input/1';
const freeze=Object.freeze;
const own=(x,k)=>Object.hasOwn(x,k);
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(x));
class Hold extends Error{
  constructor(reason){super(reason);this.reason=reason;}
}
const deny=reason=>{throw new Hold(reason);};
function record(x,fields,reason){
  if(!plain(x)||Object.keys(x).length!==fields.length||fields.some(k=>!own(x,k)))deny(reason);
  for(const key of fields)read(x,key,reason);
  return x;
}
function read(x,key,reason){
  const d=Object.getOwnPropertyDescriptor(x,key);
  if(!d)return undefined;
  if(!Object.hasOwn(d,'value')||!d.enumerable)deny(reason);
  return d.value;
}
function list(x,reason){
  if(!Array.isArray(x)||Array.from({length:x.length},(_,i)=>i).some(i=>!own(x,i)))deny(reason);
  for(let i=0;i<x.length;i++)read(x,String(i),reason);
  return x;
}
function id(x,reason){
  if(typeof x!=='string'||x.length===0||x.trim()!==x)deny(reason);
  return x;
}
function revision(x,reason){
  if(Number.isSafeInteger(x)&&x>=0)return x;
  return id(x,reason);
}
function ids(x,reason){
  const values=list(x,reason).map(v=>id(v,reason));
  if(new Set(values).size!==values.length)deny(reason);
  return values;
}
function sameSet(a,b){return a.length===b.length&&a.every(v=>b.includes(v));}
function scalar(x,kind,reason){
  if(x===undefined||x===null)return x;
  if(kind==='number'?(typeof x!=='number'||!Number.isFinite(x)):typeof x!=='string')deny(reason);
  return x;
}
function hold(reason){
  return freeze({schema:VERSION,status:'hold',reason,scope:null,definition:null,snapshot:null,
    stock_zone:null,stock_member_links:freeze([])});
}

function selection(stock,scope){
  if(!plain(stock)||read(stock,'status','STOCK_NOT_CURRENT')!=='current')deny('STOCK_NOT_CURRENT');
  const selected=read(stock,'selected','INVALID_STOCK_SELECTION');
  if(selected===undefined||selected===null)deny('NO_CURRENT_SELECTION');
  if(!plain(selected))deny('INVALID_STOCK_SELECTION');
  if(read(selected,'anchor','INVALID_STOCK_SELECTION')!==scope.anchor||
      read(selected,'tag','INVALID_STOCK_SELECTION')!==scope.tag)deny('STOCK_SELECTION_SCOPE_MISMATCH');
  const anchors=[],zones=list(read(stock,'zones','INVALID_STOCK_ZONES'),'INVALID_STOCK_ZONES');
  for(const z of zones){
    if(!plain(z))deny('INVALID_STOCK_ZONES');
    const anchor=id(read(z,'id','INVALID_STOCK_ZONES'),'INVALID_STOCK_ZONES');
    const tag=id(read(z,'tag','INVALID_STOCK_ZONES'),'INVALID_STOCK_ZONES');
    if(anchor===scope.anchor)anchors.push({z,tag});
  }
  if(anchors.length!==1||anchors[0].tag!==scope.tag)deny('STOCK_ZONE_SCOPE_NOT_UNIQUE');
  return {zone:anchors[0].z,selected};
}

// The optional native observations are already supplied by the same caller.
// This links only exact selected local stable aliases and snapshot context;
// it does not obtain, normalize, or qualify another source of State.
function suppliedObservations(input,scope,aliases){
  const reason='STOCK_NATIVE_OBSERVATION_MISMATCH';
  const envelope=record(input,['scope','records'],reason);
  const declared=record(envelope.scope,['anchor','tag','zone_id','revision','snapshot_id'],reason);
  if(!Object.keys(scope).every(key=>Object.is(declared[key],scope[key])))deny(reason);
  const result=new Map();
  for(const entry of list(envelope.records,reason)){
    const row=record(entry,['member_id','record'],reason);
    const raw=row.record;
    if(!plain(raw))deny(reason);
    const allowed=['snapshot_id','entity','numeric','brightnessPct','source_id','reported_at'];
    if(Reflect.ownKeys(raw).some(key=>!allowed.includes(key)))deny(reason);
    record(raw,['snapshot_id','entity',...allowed.slice(2).filter(key=>own(raw,key))],reason);
    const member_id=id(row.member_id,reason),entity=raw.entity;
    if(raw.snapshot_id!==scope.snapshot_id||!plain(entity)||!own(entity,'state'))deny(reason);
    const entity_id=id(read(entity,'entity_id',reason),reason);
    if(aliases.get(entity_id)!==member_id||result.has(entity_id))deny(reason);
    const attributes=read(entity,'attributes',reason);
    if(own(entity,'attributes')&&!plain(attributes))deny(reason);
    const values={state:read(entity,'state',reason),
      unit:attributes?read(attributes,'unit_of_measurement',reason)??null:null,
      numeric:read(raw,'numeric',reason)??null,
      brightnessPct:read(raw,'brightnessPct',reason)??null};
    const provenance={};
    for(const key of ['source_id','reported_at'])if(own(raw,key)){
      const value=read(raw,key,reason);
      provenance[key]=value===null?null:id(value,reason);
    }
    result.set(entity_id,{values,provenance});
  }
  return result;
}

function prepare(input){
  const required=['stock_projection','scope','member_aliases','module_ids','assignments'];
  const x=record(input,plain(input)&&own(input,'native_observations')?[...required,'native_observations']:required,'INVALID_CALLER_INPUT');
  const rawScope=record(x.scope,['anchor','tag','zone_id','revision','snapshot_id'],'INVALID_EXPLICIT_SCOPE');
  const scope=freeze({anchor:id(rawScope.anchor,'INVALID_EXPLICIT_SCOPE'),tag:id(rawScope.tag,'INVALID_EXPLICIT_SCOPE'),
    zone_id:id(rawScope.zone_id,'INVALID_EXPLICIT_SCOPE'),revision:revision(rawScope.revision,'INVALID_EXPLICIT_SCOPE'),
    snapshot_id:id(rawScope.snapshot_id,'INVALID_EXPLICIT_SCOPE')});
  const {zone,selected}=selection(x.stock_projection,scope);
  const stockMembers=new Map();
  for(const row of list(read(zone,'members','INVALID_STOCK_MEMBERS'),'INVALID_STOCK_MEMBERS')){
    if(!plain(row))deny('INVALID_STOCK_MEMBERS');
    const entity=id(read(row,'id','INVALID_STOCK_MEMBERS'),'INVALID_STOCK_MEMBERS');
    if(stockMembers.has(entity))deny('DUPLICATE_STOCK_MEMBER');
    stockMembers.set(entity,row);
  }
  const selectedMember=read(selected,'member','INVALID_STOCK_SELECTION');
  if(selectedMember!==undefined&&selectedMember!==null){
    // Stock's actual selected member is returned from the selected zone's
    // own list. Require that original relationship, not matching names.
    if(!plain(selectedMember)||stockMembers.get(read(selectedMember,'id','INVALID_STOCK_SELECTION'))!==selectedMember)
      deny('STOCK_SELECTED_MEMBER_MISMATCH');
  }

  const aliases=new Map(),memberIds=new Set(),memberships=[],stock_member_links=[];
  for(const value of list(x.member_aliases,'INVALID_EXPLICIT_MEMBER_ALIAS')){
    const a=record(value,['member_id','entity_id','basis'],'INVALID_EXPLICIT_MEMBER_ALIAS');
    const member_id=id(a.member_id,'INVALID_EXPLICIT_MEMBER_ALIAS');
    const entity_id=id(a.entity_id,'INVALID_EXPLICIT_MEMBER_ALIAS');
    if(!stockMembers.has(entity_id)||aliases.has(entity_id)||memberIds.has(member_id))
      deny('MEMBER_ALIAS_NOT_UNIQUE_OR_LOCAL');
    const basis=list(a.basis,'INVALID_EXPLICIT_MEMBERSHIP_BASIS');
    // This Stock boundary is specifically the existing direct-label member
    // roster. Require the caller's explicit direct basis; never widen it to
    // effective membership or infer a new membership from another zone.
    if(basis.length!==1||basis[0]!=='direct')deny('INVALID_EXPLICIT_MEMBERSHIP_BASIS');
    aliases.set(entity_id,member_id);
    memberIds.add(member_id);
    memberships.push(freeze({member_id,entity_id,basis:freeze(['direct'])}));
    stock_member_links.push(freeze({member_id,entity_id,stock_member:stockMembers.get(entity_id)}));
  }
  if(aliases.size!==stockMembers.size)deny('MEMBER_ALIAS_COVERAGE_INCOMPLETE');

  const module_ids=ids(x.module_ids,'INVALID_EXPLICIT_MODULES');
  const assignmentKeys=new Set(),referenceDeclarations=new Map(),assignments=[];
  for(const raw of list(x.assignments,'INVALID_EXPLICIT_ASSIGNMENT')){
    const a=record(raw,['module_id','role','reference_id','member_ids','report_member_id'],'INVALID_EXPLICIT_ASSIGNMENT');
    if(a.role==='presence'){
      if(a.module_id!==null)deny('INVALID_EXPLICIT_ASSIGNMENT');
    }else if(!['light','lux'].includes(a.role)||!module_ids.includes(a.module_id)){
      deny('INVALID_EXPLICIT_ASSIGNMENT');
    }
    const reference_id=id(a.reference_id,'INVALID_EXPLICIT_ASSIGNMENT');
    const member_ids=ids(a.member_ids,'INVALID_EXPLICIT_ASSIGNMENT');
    const report_member_id=a.report_member_id===null?null:id(a.report_member_id,'INVALID_EXPLICIT_ASSIGNMENT');
    if(member_ids.some(m=>!memberIds.has(m))||(report_member_id!==null&&!memberIds.has(report_member_id)))
      deny('ASSIGNMENT_MEMBER_NOT_LOCAL');
    const key=JSON.stringify([a.module_id,a.role,reference_id]);
    if(assignmentKeys.has(key))deny('DUPLICATE_EXPLICIT_ASSIGNMENT');
    assignmentKeys.add(key);
    const previous=referenceDeclarations.get(reference_id);
    if(previous&&(!sameSet(previous.member_ids,member_ids)||previous.report_member_id!==report_member_id))
      deny('CONFLICTING_EXPLICIT_REFERENCE');
    const row=freeze({module_id:a.module_id,role:a.role,reference_id,member_ids:freeze(member_ids),report_member_id});
    if(!previous)referenceDeclarations.set(reference_id,row);
    assignments.push(row);
  }

  const observations=own(x,'native_observations')?suppliedObservations(x.native_observations,scope,aliases):new Map();
  const records=[];
  for(const {entity_id,stock_member} of stock_member_links){
    const native=observations.get(entity_id);
    // Only the publicly declared ordinary Stock value fields are read.
    // Unknown names, labels, presence badges, motion eligibility, device
    // descriptors, UI details or other zones never choose a role or report.
    const state=scalar(read(stock_member,'state','INVALID_STOCK_REPORT'),'text','INVALID_STOCK_REPORT');
    if(state===undefined){
      if(native)deny('STOCK_NATIVE_OBSERVATION_MISMATCH');
      continue; // no report supplied; do not manufacture one.
    }
    const unit=scalar(read(stock_member,'unit','INVALID_STOCK_REPORT'),'text','INVALID_STOCK_REPORT');
    const numeric=scalar(read(stock_member,'numeric','INVALID_STOCK_REPORT'),'number','INVALID_STOCK_REPORT');
    const brightnessPct=scalar(read(stock_member,'brightnessPct','INVALID_STOCK_REPORT'),'number','INVALID_STOCK_REPORT');
    const entity={entity_id,state};
    if(unit!==undefined)entity.attributes=freeze({unit_of_measurement:unit});
    const report={snapshot_id:scope.snapshot_id,entity:freeze(entity)};
    if(numeric!==undefined)report.numeric=numeric;
    if(brightnessPct!==undefined)report.brightnessPct=brightnessPct;
    // The existing value-correspondence predicate treats missing optional
    // values as null, preserves zero and requires exact reported State. Keep
    // the original Stock report fields unchanged; only an explicitly linked,
    // exactly corresponding native report may add supplied source/time.
    if(native){
      if(!stockReportValueCorresponds(stock_member,native.values))deny('STOCK_NATIVE_OBSERVATION_MISMATCH');
      Object.assign(report,native.provenance);
    }
    records.push(freeze(report));
  }

  const definition=freeze({zone_id:scope.zone_id,revision:scope.revision,
    memberships:freeze(memberships),module_ids:freeze(module_ids),assignments:freeze(assignments)});
  const snapshot=freeze({snapshot_id:scope.snapshot_id,records:freeze(records)});
  // Original Stock objects are retained by reference for the existing caller
  // formatter. No mutation, new rendering or copying of opaque extra fields.
  return freeze({schema:VERSION,status:'prepared',reason:null,scope,definition,snapshot,
    stock_zone:zone,stock_member_links:freeze(stock_member_links)});
}

/**
 * Prepare only the current explicitly selected Stock zone. The caller must
 * bind the external common zone/revision/snapshot and stable aliases; the
 * native anchor and tag are not the durable role/zone identity. Every
 * current direct member needs an exact original entity alias. Empty module
 * and assignment lists explicitly mean no declarations supplied.
 * Optional native_observations:{scope,records:[{member_id,record}]} carries
 * already provided, exact same-snapshot native-like records for an explicitly
 * selected subset of existing direct members. The record's entity_id must
 * match its retained alias and all ordinary Stock report values must agree.
 * Only its own supplied source_id/reported_at may be added, never values from
 * other native attributes or source/time invented from the context.
 *
 * The unchanged Host/W02 consumes the prepared definition and snapshot once
 * and owns normalized report/role projection. Held input returns nothing
 * partial, and never authorizes or attempts any refresh or change.
 */
export function prepareStockZoneHostInput(input){
  try{return prepare(input);}
  catch(error){
    if(error instanceof Hold)return hold(error.reason);
    throw error;
  }
}
