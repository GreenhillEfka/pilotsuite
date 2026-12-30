/**
 * Prepare identity only for the existing selected Stock-zone Host handoff.
 * Every registry row, direct label and caller declaration is already supplied.
 * This module performs no collection, state admission, role inference, storage,
 * navigation or action. StockZoneHostInput remains the state/role input adapter.
 */
const VERSION='pilotsuite.passive-stock-scope-aliases/1';
const freeze=Object.freeze;
const own=(x,k)=>Object.hasOwn(x,k);
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(x));
class Hold extends Error{
  constructor(reason){super(reason);this.reason=reason;}
}
const deny=reason=>{throw new Hold(reason);};
function read(x,key,reason){
  const d=Object.getOwnPropertyDescriptor(x,key);
  if(!d)return undefined;
  if(!own(d,'value')||!d.enumerable)deny(reason);
  return d.value;
}
function exact(x,keys,reason){
  if(!plain(x)||Object.keys(x).length!==keys.length||keys.some(k=>!own(x,k)))deny(reason);
  for(const k of keys)read(x,k,reason);
  return x;
}
function list(x,reason){
  if(!Array.isArray(x)||Array.from({length:x.length},(_,i)=>i).some(i=>!own(x,i)))deny(reason);
  for(let i=0;i<x.length;i++)read(x,String(i),reason);
  return x;
}
function id(x,reason){
  if(typeof x!=='string'||!x.length||x.trim()!==x)deny(reason);
  return x;
}
function revision(x,reason){
  if(Number.isSafeInteger(x)&&x>=0)return x;
  return id(x,reason);
}
const isRegistryId=x=>typeof x==='string'&&/^[0-9a-f]{32}$/.test(x);
function rawRegistryId(x,reason){
  if(!isRegistryId(x))deny(reason);
  return x;
}
function hold(reason){
  return freeze({schema:VERSION,status:'hold',reason,scope:null,member_aliases:freeze([]),
    stock_projection:null,stock_zone:null,zone_label:null,anchor_registry_row:null,
    registry_member_links:freeze([])});
}

function selection(stock,scope){
  if(!plain(stock)||read(stock,'status','STOCK_NOT_CURRENT')!=='current')deny('STOCK_NOT_CURRENT');
  const selected=read(stock,'selected','INVALID_STOCK_SELECTION');
  if(!plain(selected)||read(selected,'anchor','INVALID_STOCK_SELECTION')!==scope.anchor||
      read(selected,'tag','INVALID_STOCK_SELECTION')!==scope.tag)deny('STOCK_SELECTION_MISMATCH');
  const zones=list(read(stock,'zones','INVALID_STOCK_ZONES'),'INVALID_STOCK_ZONES');
  const matches=[];
  for(const z of zones){
    if(!plain(z))deny('INVALID_STOCK_ZONES');
    const anchor=id(read(z,'id','INVALID_STOCK_ZONES'),'INVALID_STOCK_ZONES');
    if(anchor===scope.anchor)matches.push(z);
  }
  if(matches.length!==1||read(matches[0],'tag','INVALID_STOCK_ZONES')!==scope.tag)deny('STOCK_ZONE_NOT_UNIQUE');
  const zone=matches[0],members=new Map();
  for(const m of list(read(zone,'members','INVALID_STOCK_MEMBER_IDS'),'INVALID_STOCK_MEMBER_IDS')){
    if(!plain(m))deny('INVALID_STOCK_MEMBER_IDS');
    const entity=id(read(m,'id','INVALID_STOCK_MEMBER_IDS'),'INVALID_STOCK_MEMBER_IDS');
    if(members.has(entity))deny('DUPLICATE_STOCK_MEMBER');
    members.set(entity,m);
  }
  const picked=read(selected,'member','INVALID_STOCK_SELECTION');
  if(picked!==undefined&&picked!==null&&(!plain(picked)||
    members.get(read(picked,'id','INVALID_STOCK_SELECTION'))!==picked))
    deny('STOCK_SELECTED_MEMBER_MISMATCH');
  return {zone,members};
}

function labelIdentity(labels,mappings,scope){
  // label_id is the native tag. The separately declared domain zone_id is
  // not obtained from a label title, entity id, area id or the tag spelling.
  const byZone=new Map(),byLabel=new Map();
  for(const x of list(mappings,'INVALID_ZONE_LABEL_DECLARATIONS')){
    const m=exact(x,['zone_id','label_id'],'INVALID_ZONE_LABEL_DECLARATIONS');
    const z=id(m.zone_id,'INVALID_ZONE_LABEL_DECLARATIONS'),l=id(m.label_id,'INVALID_ZONE_LABEL_DECLARATIONS');
    if(byZone.has(z)||byLabel.has(l))deny('DUPLICATE_ZONE_LABEL_DECLARATION');
    byZone.set(z,l);byLabel.set(l,z);
  }
  if(byZone.get(scope.zone_id)!==scope.tag||byLabel.get(scope.tag)!==scope.zone_id)
    deny('ZONE_LABEL_DECLARATION_MISSING_OR_MISMATCH');
  const matches=[];
  for(const row of list(labels,'INVALID_NATIVE_LABEL_ROWS')){
    if(!plain(row))deny('INVALID_NATIVE_LABEL_ROWS');
    const l=id(read(row,'label_id','INVALID_NATIVE_LABEL_ROWS'),'INVALID_NATIVE_LABEL_ROWS');
    if(l===scope.tag)matches.push(row);
  }
  if(matches.length!==1)deny('NATIVE_LABEL_NOT_UNIQUE');
  return matches[0];
}

function registryIndex(rows){
  const byEntity=new Map(),byNativeId=new Map();
  for(const row of list(rows,'INVALID_NATIVE_ENTITY_ROWS')){
    if(!plain(row))deny('INVALID_NATIVE_ENTITY_ROWS');
    const entity=id(read(row,'entity_id','INVALID_NATIVE_ENTITY_ROWS'),'INVALID_NATIVE_ENTITY_ROWS');
    if(byEntity.has(entity))deny('DUPLICATE_NATIVE_ENTITY_ID');
    byEntity.set(entity,row);
    const raw=read(row,'id','INVALID_NATIVE_ENTITY_ROWS');
    // Count actual stable IDs across the passed roster. An unrelated record
    // without such an ID is not a candidate or evidence for a new identity.
    if(isRegistryId(raw)){
      if(byNativeId.has(raw))deny('DUPLICATE_STABLE_NATIVE_ID');
      byNativeId.set(raw,row);
    }
  }
  return {byEntity,byNativeId};
}
function selectedRegistryRow(index,entity,tag){
  const row=index.byEntity.get(entity);
  if(!row)deny('NATIVE_ROW_MISSING');
  const stable=rawRegistryId(read(row,'id','STABLE_NATIVE_ID_MISSING'),'STABLE_NATIVE_ID_MISSING');
  if(index.byNativeId.get(stable)!==row)deny('NATIVE_ID_NOT_UNIQUE');
  // Explicit native nulls are the ordinary admitted enabled/visible record
  // shape. Missing flags are unknown; this does not establish access rights.
  if(read(row,'disabled_by','NATIVE_ROW_FLAGS_NOT_ADMITTED')!==null||
      read(row,'hidden_by','NATIVE_ROW_FLAGS_NOT_ADMITTED')!==null)deny('NATIVE_ROW_FLAGS_NOT_ADMITTED');
  const labels=list(read(row,'labels','DIRECT_NATIVE_LABEL_MISSING'),'DIRECT_NATIVE_LABEL_MISSING')
    .map(v=>id(v,'INVALID_DIRECT_NATIVE_LABEL'));
  if(new Set(labels).size!==labels.length)deny('DUPLICATE_DIRECT_NATIVE_LABEL');
  if(!labels.includes(tag))deny('DIRECT_NATIVE_LABEL_MISSING');
  return {row,stable};
}

function aliasIndex(value){
  const x=exact(value,['fallback','persisted'],'INVALID_ALIAS_DECLARATIONS');
  if(x.fallback!==null&&x.fallback!=='registry:<id>')deny('UNDECLARED_ALIAS_CONVENTION');
  const byRegistryId=new Map(),byMemberId=new Map();
  for(const raw of list(x.persisted,'INVALID_PERSISTED_MEMBER_IDS')){
    const p=exact(raw,['registry_id','member_id'],'INVALID_PERSISTED_MEMBER_IDS');
    const native=rawRegistryId(p.registry_id,'INVALID_PERSISTED_MEMBER_IDS');
    const member=id(p.member_id,'INVALID_PERSISTED_MEMBER_IDS');
    // The existing registry:<id> namespace is meaningful, not a free alias.
    // A prior arbitrary member ID is retained, but a conflicting explicit
    // canonical ID is held rather than reassigned to a different native row.
    if(/^registry:[0-9a-f]{32}$/.test(member)&&member!=='registry:'+native)
      deny('PERSISTED_MEMBER_ID_COLLISION');
    if(byRegistryId.has(native)||byMemberId.has(member))deny('DUPLICATE_PERSISTED_MEMBER_ID');
    byRegistryId.set(native,member);byMemberId.set(member,native);
  }
  return {fallback:x.fallback,byRegistryId,byMemberId};
}
function memberId(index,stable){
  if(index.byRegistryId.has(stable))return index.byRegistryId.get(stable);
  if(index.fallback!=='registry:<id>')deny('MEMBER_ALIAS_NOT_DECLARED');
  // Only the explicit, agreed existing visual identity convention may
  // supply a missing alias. An already declared ID is never overwritten.
  const member='registry:'+stable;
  if(index.byMemberId.has(member)&&index.byMemberId.get(member)!==stable)
    deny('PERSISTED_MEMBER_ID_COLLISION');
  return member;
}

function prepare(input){
  const x=exact(input,['stock_projection','stock_snapshot_id','scope','registry','zone_mappings','alias_policy'],'INVALID_CALLER_INPUT');
  const declared=exact(x.scope,['anchor','tag','zone_id','revision','snapshot_id'],'INVALID_SCOPE');
  const scope=freeze({anchor:id(declared.anchor,'INVALID_SCOPE'),tag:id(declared.tag,'INVALID_SCOPE'),
    zone_id:id(declared.zone_id,'INVALID_SCOPE'),revision:revision(declared.revision,'INVALID_SCOPE'),
    snapshot_id:id(declared.snapshot_id,'INVALID_SCOPE')});
  const reg=exact(x.registry,['snapshot_id','labels','entities'],'INVALID_REGISTRY_INPUT');
  if(id(x.stock_snapshot_id,'MISSING_STOCK_SNAPSHOT_TOKEN')!==scope.snapshot_id||
      id(reg.snapshot_id,'MISSING_REGISTRY_SNAPSHOT_TOKEN')!==scope.snapshot_id)
    deny('SNAPSHOT_TOKEN_MISMATCH');
  const {zone,members}=selection(x.stock_projection,scope);
  const zone_label=labelIdentity(reg.labels,x.zone_mappings,scope);
  const ri=registryIndex(reg.entities);
  const anchor_registry_row=selectedRegistryRow(ri,scope.anchor,scope.tag).row;
  const ai=aliasIndex(x.alias_policy);
  const result=[],links=[],used=new Set();
  for(const [entity_id,stock_member] of members){
    const {row,stable}=selectedRegistryRow(ri,entity_id,scope.tag);
    const member_id=memberId(ai,stable);
    if(used.has(member_id))deny('MEMBER_ALIAS_COLLISION');
    used.add(member_id);
    result.push(freeze({member_id,entity_id,basis:freeze(['direct'])}));
    links.push(freeze({member_id,entity_id,registry_row:row,stock_member}));
  }
  return freeze({schema:VERSION,status:'prepared',reason:null,scope,member_aliases:freeze(result),
    stock_projection:x.stock_projection,stock_zone:zone,zone_label,anchor_registry_row,
    registry_member_links:freeze(links)});
}

/**
 * Explicit caller tokens identify the same supplied observation and registry
 * context; they are not generated here, nor proof of actual freshness. The
 * caller must establish the genuine source context and one-to-one mapping.
 * Pass output.scope + output.member_aliases + original stock_projection to
 * the existing StockZoneHostInput, with independently declared module IDs and
 * role assignments. None of those role declarations are made in this seam.
 */
export function prepareStockScopeAliases(input){
  try{return prepare(input);}
  catch(error){
    if(error instanceof Hold)return hold(error.reason);
    throw error;
  }
}
