/**
 * Passive companion for metadata of explicitly linked existing native helpers.
 * The caller supplies the same admitted W02 zone, original Host aliases,
 * existing Graph/Parameter projections and native snapshot. No acquisition,
 * parser, role discovery, timer calculation, validation of a proposed setting,
 * or execution. The original configured binding and canonical reported State
 * remain separate. Only the named native metadata fields may be added.
 */
const VERSION='pilotsuite.passive-native-helper-metadata/1';
const SCOPE=['zone_id','revision','snapshot_id','module_id'];
const ROLE=['presence','light','lux'];
const id=v=>typeof v==='string'&&v.length>0&&v.trim()===v;
const rev=v=>id(v)||(Number.isSafeInteger(v)&&v>=0);
const own=(o,k)=>Object.hasOwn(o,k);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(v));
const exact=(v,k)=>plain(v)&&Object.keys(v).length===k.length&&k.every(x=>own(v,x));
const rows=v=>Array.isArray(v)&&Array.from({length:v.length},(_,i)=>i).every(i=>own(v,i));
const scopeOk=v=>exact(v,SCOPE)&&id(v.zone_id)&&rev(v.revision)&&id(v.snapshot_id)&&id(v.module_id);
const sameScope=(a,b)=>scopeOk(a)&&scopeOk(b)&&SCOPE.every(k=>a[k]===b[k]);
const freeze=Object.freeze;
const fail=where=>{throw new TypeError(where);};
const sameSet=(a,b)=>rows(a)&&rows(b)&&a.length===b.length&&
  new Set(a).size===a.length&&new Set(b).size===b.length&&a.every(x=>b.includes(x));
const basisOk=b=>rows(b)&&b.every(x=>x==='direct'||x==='effective')&&new Set(b).size===b.length;

function index(items,key,where){
  if(!rows(items))fail(where);
  const out=new Map();
  for(const item of items){
    if(!plain(item)||!id(item[key])||out.has(item[key]))fail(where);
    out.set(item[key],item);
  }
  return out;
}
function currentMembers(zone,aliases,scope){
  if(!plain(zone)||!SCOPE.slice(0,3).every(k=>zone[k]===scope[k])||
      !rows(zone.modules)||zone.modules.filter(m=>m?.module_id===scope.module_id).length!==1)
    fail('Expected the same existing W02 zone/module scope.');
  const memberships=index(zone.memberships,'id','Inconsistent existing W02 membership identity.');
  const members=index(zone.members,'id','Inconsistent existing W02 report identity.');
  for(const [member_id,report] of members)
    if(!memberships.has(member_id)||report.snapshot_id!==scope.snapshot_id)
      fail('Inconsistent existing W02 member report snapshot.');
  const byAlias=index(aliases,'entity_id','Duplicate or invalid original Host entity alias.');
  if(byAlias.size!==memberships.size)fail('Expected the complete original Host aliases.');
  const ids=new Set();
  for(const alias of byAlias.values()){
    const m=memberships.get(alias.member_id);
    if(!exact(alias,['member_id','entity_id','basis'])||!id(alias.member_id)||ids.has(alias.member_id)||
      !m||!basisOk(alias.basis)||!sameSet(alias.basis,m.basis))
      fail('Original Host alias does not match the same W02 membership.');
    ids.add(alias.member_id);
  }
  return {byAlias,members};
}
function linkedDeclarations(graph,parameters,declarations,scope,aliases){
  if(!plain(graph)||graph.schema!=='pilotsuite.passive-rule-flow/1'||!sameScope(graph.scope,scope)||
      !plain(parameters)||!sameScope(parameters.scope,scope)||!ROLE.includes(parameters.module_role)||
      !rows(parameters.bindings)||!rows(declarations))fail('Expected matched existing Graph and Parameter projections.');
  const rules=index(graph.rules,'rule_id','Conflicting graph rule identity.');
  const ruleBindings=new Map(),helperBindings=new Map();
  for(const b of parameters.bindings){
    if(!plain(b)||!['rule','helper'].includes(b.binding_kind)||!rows(b.parameters))
      fail('Invalid existing projected binding.');
    const rule=b.binding_kind==='rule',key=rule?'rule_id':'helper_id',map=rule?ruleBindings:helperBindings;
    if(!id(b[key])||map.has(b[key])||(rule&&!rev(b.rule_revision)))fail('Conflicting projected binding identity.');
    map.set(b[key],b);
  }
  const links=[],helpers=new Map(),used=new Set();
  for(const d of declarations){
    if(!exact(d,['rule_id','rule_revision','reference_parameter_id','helper_id','helper_kind','own_unit'])||
      !id(d.rule_id)||!rev(d.rule_revision)||!id(d.reference_parameter_id)||!id(d.helper_id)||
      !['input_number','timer'].includes(d.helper_kind)||!d.helper_id.startsWith(d.helper_kind+'.')||
      d.helper_id.length<=d.helper_kind.length+1||
      !(d.own_unit===null||id(d.own_unit))||(d.helper_kind==='timer'&&d.own_unit!==null))
      fail('Expected one explicit native helper link and own-unit declaration.');
    const r=rules.get(d.rule_id),rb=ruleBindings.get(d.rule_id),hb=helperBindings.get(d.helper_id),
      alias=aliases.get(d.helper_id);
    const fields=rb?.parameters.filter(p=>p?.parameter_id===d.reference_parameter_id);
    const field=fields?.length===1?fields[0]:null;
    if(!r||!rb||r.rule_revision!==d.rule_revision||rb.rule_revision!==d.rule_revision||
      !hb||!alias||field===null||field.kind!=='reference'||field.status!=='konfiguriert'||field.value!==d.helper_id)
      fail('Helper link lacks one exact existing rule revision, configured reference, helper binding or alias.');
    const key=JSON.stringify([d.rule_id,d.reference_parameter_id]);
    if(used.has(key))fail('Duplicate explicit rule helper link.');
    used.add(key);
    const previous=helpers.get(d.helper_id);
    if(previous&&(previous.helper_kind!==d.helper_kind||previous.own_unit!==d.own_unit))
      fail('Conflicting declarations of the same native helper.');
    if(!previous)helpers.set(d.helper_id,{helper_id:d.helper_id,helper_kind:d.helper_kind,
      own_unit:d.own_unit,member_id:alias.member_id,configured_binding:hb});
    links.push(freeze({rule_id:d.rule_id,rule_revision:d.rule_revision,
      reference_parameter_id:d.reference_parameter_id,helper_id:d.helper_id,configured_reference:field}));
  }
  return {links,helpers};
}
function rawReports(snapshot,scope){
  if(snapshot===null)return {status:'not_supplied',byId:new Map()};
  if(!exact(snapshot,['snapshot_id','records'])||!id(snapshot.snapshot_id)||!rows(snapshot.records))
    fail('Expected the existing native snapshot envelope or null.');
  if(snapshot.snapshot_id!==scope.snapshot_id)return {status:'scope_mismatch',byId:new Map()};
  const byId=new Map();
  for(const row of snapshot.records){
    if(!plain(row)||!plain(row.entity)||!id(row.entity.entity_id))
      fail('Invalid supplied native report identity.');
    const key=row.entity.entity_id;
    if(!byId.has(key))byId.set(key,[]);
    byId.get(key).push(row);
  }
  return {status:'supplied',byId};
}
const missing=(helper,status,reason)=>freeze({...helper,report_status:status,reason,report:null,native_metadata:null});

function literalAttribute(attrs,name){
  if(!own(attrs,name)||attrs[name]===null)return freeze({status:'not_supplied',value:null});
  return id(attrs[name])?freeze({status:'supplied',value:attrs[name]}):freeze({status:'invalid',value:null});
}
function boundMetadata(attrs,own_unit){
  const keys=['min','max','step'];
  if(!keys.some(k=>own(attrs,k)&&attrs[k]!==null))
    return freeze({status:'not_supplied',own_unit,values:null});
  if(own_unit===null)return freeze({status:'own_unit_not_declared',own_unit:null,values:null});
  // Literally supplied native own-unit metadata only, not a local admissibility
  // check of the configured or reported value. No unit conversion/default.
  const values=Object.fromEntries(keys.map(k=>[k,own(attrs,k)?attrs[k]:null]));
  if(keys.some(k=>values[k]!==null&&(typeof values[k]!=='number'||!Number.isFinite(values[k]))))
    return freeze({status:'invalid',own_unit,values:null});
  if(values.min!==null&&values.max!==null&&values.min>values.max)
    return freeze({status:'conflicting',own_unit,values:null});
  return freeze({status:'supplied',own_unit,values:freeze(values)});
}
function reportHelper(helper,reports,members,scope){
  if(reports.status==='scope_mismatch')return missing(helper,'conflicting','NATIVE_SNAPSHOT_MISMATCH');
  const canonical=members.get(helper.member_id),matches=reports.byId.get(helper.helper_id)??[];
  if(reports.status==='not_supplied')return missing(helper,'not_supplied','NO_NATIVE_SNAPSHOT_SUPPLIED');
  if(matches.length>1)return missing(helper,'conflicting','DUPLICATE_NATIVE_REPORT');
  if(!matches.length&&!canonical)return missing(helper,'not_supplied','NO_REPORT_SUPPLIED');
  if(matches.length!==1||!canonical)return missing(helper,'conflicting','NATIVE_W02_REPORT_MISMATCH');
  const raw=matches[0],entity=raw.entity,attrs=own(entity,'attributes')?entity.attributes:{};
  // This is a conservative equality check, not another numeric parser or
  // admission algorithm. W02 supplies the canonical state and admitted number.
  // Never borrow raw attributes from a different report/snapshot.
  if(raw.snapshot_id!==scope.snapshot_id||!plain(attrs)||!own(entity,'state')||
    entity.state!==canonical.state||
    (own(attrs,'unit_of_measurement')?attrs.unit_of_measurement:null)!==canonical.unit||
    !Object.is(own(raw,'numeric')?raw.numeric:null,canonical.numeric)||
    (own(raw,'source_id')?raw.source_id:null)!==canonical.source_id||
    (own(raw,'reported_at')?raw.reported_at:null)!==canonical.reported_at)
    return missing(helper,'conflicting','NATIVE_W02_REPORT_MISMATCH');
  const state=canonical.state;
  const report_status=state===null||state===''||state==='unknown'?'unknown':
    state==='unavailable'?'unavailable':'supplied';
  const native_metadata=helper.helper_kind==='input_number'
    ?freeze({kind:'input_number',bounds:boundMetadata(attrs,helper.own_unit)})
    :freeze({kind:'timer',reported_duration:literalAttribute(attrs,'duration'),
      reported_remaining:literalAttribute(attrs,'remaining')});
  return freeze({...helper,report_status,reason:'MATCHED_SUPPLIED_REPORT',report:canonical,native_metadata});
}

/**
 * Input is the original caller's explicit current context. References are
 * declarations, not inferred links between Graph nodes and parameters:
 * {scope,zoneProjection,membershipAliases,ruleProjection,parameterProjection,
 *   references:[{rule_id,rule_revision,reference_parameter_id,helper_id,
 *     helper_kind:'input_number'|'timer',own_unit:string|null}],nativeSnapshot}
 * own_unit is an explicit declaration of the native helper bounds' own unit;
 * it is not the possibly converted unit on the reported State. Timer own_unit
 * is always null. This caller must qualify the native source of own-unit
 * bounds; this adapter does not prove acquisition provenance.
 */
export function projectNativeHelperMetadata(input){
  if(!exact(input,['scope','zoneProjection','membershipAliases','ruleProjection','parameterProjection',
      'references','nativeSnapshot'])||!scopeOk(input.scope))fail('Expected explicit native helper companion input.');
  const scope=input.scope;
  const {byAlias,members}=currentMembers(input.zoneProjection,input.membershipAliases,scope);
  const {links,helpers}=linkedDeclarations(input.ruleProjection,input.parameterProjection,input.references,scope,byAlias);
  const reports=rawReports(input.nativeSnapshot,scope);
  return freeze({schema:VERSION,scope:freeze({...scope}),module_role:input.parameterProjection.module_role,
    links:freeze(links),helpers:freeze([...helpers.values()].map(helper=>reportHelper(helper,reports,members,scope))),
    statement_limit:'Deklarierte Konfiguration und gemeldeter Zustand bleiben getrennt. Native Attributwerte sind keine lokale Prüfung oder Vorgabe; Timer-Dauer und ausdrücklich gemeldete Restdauer sind keine abgeleiteten Laufbelege oder berechnete Restzeit.'});
}
