/**
 * Passive, zone-scoped native scenes/automations and explicit scripts inventory.
 *
 * Only explicitly supplied native snapshot records, explicit existing zone
 * associations and optional exact matching RuleFlow references are projected.
 * This module obtains no records, evaluates no rule, performs no navigation,
 * creates no action and does not infer activity, membership or effect.
 */
import { resolveNativeAnchorOccupancy, resolveAreaMeasurementReferences } from './zone-role-reference.mjs';

const VERSION='pilotsuite.passive-zone-native-inventory/1';
const LIMIT='Nur ausdrücklich übergebene native Szenen, Automationen und Zonenzuordnungen. Gemeldeter Zustand, explizite Aktivierungseinstellung und zugeordneter Laufbeleg sind getrennte Angaben. Eine gemeldete letzte Szenenaktivierung ist kein aktueller Zustand oder Wirkungsnachweis. Ein Original-Ziel ist nur eine gelieferte Referenz.';
// The legacy limit and result shape stay exact unless a script association
// was explicitly supplied for this selected zone.
const SCRIPT_LIMIT='Nur ausdrücklich übergebene native Szenen, Automationen, Skripte und Zonenzuordnungen. Gemeldeter Zustand, explizite Aktivierungseinstellung und zugeordneter Laufbeleg sind getrennte Angaben. Eine gemeldete letzte Szenenaktivierung ist kein aktueller Zustand oder Wirkungsnachweis. Ein Original-Ziel ist nur eine gelieferte Referenz. Für Skripte wird keine Binnenstruktur oder Ausführung eines Teilpfades angenommen.';
const KINDS=new Set(['scene','automation','script']);
const freeze=Object.freeze;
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
function optionalId(value,where){return value===null?null:id(value,where);}
function revision(value,where){
  if(Number.isSafeInteger(value)&&value>=0)return value;
  return id(value,where);
}
function nativeRevision(value,where){return value===null?null:revision(value,where);}
function literal(value,where){
  if(value!==null&&typeof value!=='string')fail(where,'expected supplied text or null');
  return value;
}
function kind(value,where){
  if(!KINDS.has(value))fail(where,'undeclared native record kind');
  return value;
}
function zoneScope(value,where){
  const s=record(value,['zone_id','revision','snapshot_id'],where);
  return freeze({zone_id:id(s.zone_id,where+'.zone_id'),revision:revision(s.revision,where+'.revision'),
    snapshot_id:id(s.snapshot_id,where+'.snapshot_id')});
}
function moduleScope(value,where){
  const s=record(value,['zone_id','revision','snapshot_id','module_id'],where);
  return freeze({zone_id:id(s.zone_id,where+'.zone_id'),revision:revision(s.revision,where+'.revision'),
    snapshot_id:id(s.snapshot_id,where+'.snapshot_id'),module_id:id(s.module_id,where+'.module_id')});
}
function sameZone(a,b){
  return a.zone_id===b.zone_id&&a.revision===b.revision&&a.snapshot_id===b.snapshot_id;
}
function sameModule(a,b){return sameZone(a,b)&&a.module_id===b.module_id;}
function nativeKey(kindValue,native_id){return JSON.stringify([kindValue,native_id]);}

function moduleIds(projection,scope){
  const keys=['zone_id','revision','snapshot_id','memberships','members','references','presence','modules'];
  if(projection&&Object.hasOwn(projection,'presence_anchor_report'))keys.push('presence_anchor_report');
  if(projection&&Object.hasOwn(projection,'area_measurements'))keys.push('area_measurements');
  const p=record(projection,keys,'zone_projection');
  if(id(p.zone_id,'zone.zone_id')!==scope.zone_id||
      revision(p.revision,'zone.revision')!==scope.revision||
      id(p.snapshot_id,'zone.snapshot_id')!==scope.snapshot_id)
    fail('zone_projection','zone, revision or snapshot differs from requested inventory scope');
  // The explicitly separate native zone report does not change scene or
  // automation association, selected modules, or graph references.
  if(Object.hasOwn(p,'presence_anchor_report'))resolveNativeAnchorOccupancy(p);
  resolveAreaMeasurementReferences(p);
  const ids=new Set();
  for(const [i,row] of list(p.modules,'zone_projection.modules').entries()){
    const m=record(row,['module_id','roles'],'zone_projection.modules['+i+']');
    const key=id(m.module_id,'zone_projection.module_id');
    if(ids.has(key))fail('zone_projection.modules','duplicate module identity');
    ids.add(key);
  }
  // Association is its own explicitly supplied native-inventory relation.
  // Never infer scene/automation membership from other W02 roles or members.
  return ids;
}
function nativeRecord(value,snapshot,where){
  if(!value||typeof value!=='object'||!Object.hasOwn(value,'kind'))
    fail(where,'native kind must be explicitly supplied');
  const type=kind(value.kind,where+'.kind');
  const keys=['snapshot_id','kind','native_id','native_revision','label','aliases','reported_state','original_target'];
  if(type==='automation')keys.push('enabled');
  else if(type==='scene')keys.push('last_activation_at');
  // Script reports use only the shared explicit descriptor. No inferred
  // enabled flag, scene timestamp, internal steps or rule-flow relation.
  const n=record(value,keys,where);
  if(id(n.snapshot_id,where+'.snapshot_id')!==snapshot)fail(where,'native record snapshot differs');
  const aliases=list(n.aliases,where+'.aliases').map((alias,i)=>{
    if(typeof alias!=='string'||alias.trim().length===0)fail(where+'.aliases['+i+']','expected supplied nonblank alias');
    return alias; // labels and aliases are descriptive text, not join keys
  });
  const result={snapshot_id:snapshot,kind:type,native_id:id(n.native_id,where+'.native_id'),
    native_revision:nativeRevision(n.native_revision,where+'.native_revision'),
    label:literal(n.label,where+'.label'),aliases:freeze(aliases),
    reported_state:literal(n.reported_state,where+'.reported_state'),
    original_target:optionalId(n.original_target,where+'.original_target')};
  if(type==='automation'){
    if(n.enabled!==null&&typeof n.enabled!=='boolean')fail(where,'enabled must be supplied boolean or null');
    result.enabled=n.enabled;
  }else if(type==='scene'){
    // Opaque already supplied reported activation time; do not parse State,
    // compare it to now or promote it to a scene active flag.
    result.last_activation_at=optionalId(n.last_activation_at,where+'.last_activation_at');
  }
  return freeze(result);
}
function association(value,scope,where){
  const a=record(value,['scope','kind','native_id'],where);
  const ownScope=zoneScope(a.scope,where+'.scope');
  if(ownScope.snapshot_id!==scope.snapshot_id)fail(where,'association belongs to another snapshot');
  if(ownScope.zone_id===scope.zone_id&&!sameZone(ownScope,scope))
    fail(where,'stale same-zone association revision');
  return freeze({scope:ownScope,kind:kind(a.kind,where+'.kind'),native_id:id(a.native_id,where+'.native_id')});
}
function stateStatus(state){
  if(state===null)return 'not_supplied';
  if(state===''||state==='unknown')return 'unknown';
  if(state==='unavailable')return 'unavailable';
  return 'supplied';
}
// One existing pure classifier also qualifies displayed script reports.
export {stateStatus as nativeReportedStateStatus};
function linkRules(raws,scope,modules,selected,natives){
  const links=new Map(),moduleGraphs=new Map(),identities=new Set();
  for(const [i,raw] of list(raws,'rule_links').entries()){
    const where='rule_links['+i+']';
    const x=record(raw,['scope','native_id','native_revision','graphProjection'],where);
    const s=moduleScope(x.scope,where+'.scope');
    if(!sameZone(s,scope)||!modules.has(s.module_id))fail(where,'foreign graph module scope');
    const native_id=id(x.native_id,where+'.native_id');
    const native_revision=revision(x.native_revision,where+'.native_revision');
    const key=nativeKey('automation',native_id);
    const n=natives.get(key);
    if(!selected.has(key)||!n)fail(where,'no associated native automation record for graph link');
    if(n.native_revision===null||n.native_revision!==native_revision)
      fail(where,'native automation revision is not the explicitly linked revision');
    const graph=x.graphProjection;
    if(!graph||graph.schema!=='pilotsuite.passive-rule-flow/1'||
        !sameModule(moduleScope(graph.scope,where+'.graphProjection.scope'),s))
      fail(where,'graph does not belong to exact declared module scope');
    if(moduleGraphs.has(s.module_id)&&moduleGraphs.get(s.module_id)!==graph)
      fail(where,'competing graph objects for one module scope');
    moduleGraphs.set(s.module_id,graph);
    // Existing RuleFlow rule_id is the native rule identity supplied by its
    // caller. The linking caller must match that exact automation ID and
    // typed revision explicitly; no alias, title or inferred mapping.
    const matching=list(graph.rules,where+'.graphProjection.rules')
      .filter(row=>row&&row.rule_id===native_id);
    if(matching.length!==1||matching[0].rule_revision!==native_revision)
      fail(where,'no unique exact matching native rule revision in supplied graph');
    const pair=JSON.stringify([native_id,s.module_id]);
    if(identities.has(pair))fail(where,'duplicate explicit rule link for automation and module');
    identities.add(pair);
    if(!links.has(key))links.set(key,[]);
    links.get(key).push(freeze({
      scope:s,native_id,native_revision,
      // Preserve actual existing objects. Consumers use only this explicitly
      // indicated rule, not other rules found in the same graph.
      graphProjection:graph,rule:matching[0]
    }));
  }
  return links;
}

/**
 * Input {zone_projection, scope:{zone_id,revision,snapshot_id}, records,
 * associations, rule_links}. Records may be an explicit broader snapshot list.
 * Foreign same-snapshot associations are omitted; a stale selected-zone
 * association or mixed snapshot is invalid. No otherwise supplied record is
 * treated as belonging to this zone without the explicit relation.
 */
export function projectZoneNativeInventory(input){
  const x=record(input,['zone_projection','scope','records','associations','rule_links'],'inventory');
  const scope=zoneScope(x.scope,'scope');
  const modules=moduleIds(x.zone_projection,scope);
  const natives=new Map(),selected=new Map(),allAssociations=new Set();
  for(const [i,raw] of list(x.records,'records').entries()){
    const n=nativeRecord(raw,scope.snapshot_id,'records['+i+']');
    const key=nativeKey(n.kind,n.native_id);
    if(natives.has(key))fail('records['+i+']','duplicate native record identity');
    natives.set(key,n);
  }
  for(const [i,raw] of list(x.associations,'associations').entries()){
    const a=association(raw,scope,'associations['+i+']');
    const key=nativeKey(a.kind,a.native_id);
    const uniqueKey=JSON.stringify([a.scope.zone_id,a.kind,a.native_id]);
    if(allAssociations.has(uniqueKey))fail('associations['+i+']','duplicate explicit native zone association');
    allAssociations.add(uniqueKey);
    if(a.scope.zone_id===scope.zone_id)selected.set(key,a);
  }
  const graphLinks=linkRules(x.rule_links,scope,modules,selected,natives);
  const scenes=[],automations=[],scripts=[],unresolved_associations=[];
  const associations=Array.from(selected.entries()).sort(([,a],[,b])=>byId(a.kind,b.kind)||byId(a.native_id,b.native_id));
  const scriptsDeclared=associations.some(([,a])=>a.kind==='script');
  for(const [key,a] of associations){
    const native=natives.get(key);
    if(!native){
      // A declared association without metadata is a real missing input,
      // not a fabricated native descriptor, alias, rule, state or target.
      unresolved_associations.push(freeze({association:a,status:'unknown',reason:'native_record_not_supplied'}));
      continue;
    }
    const base={native,association:a,reported_state_status:stateStatus(native.reported_state)};
    if(native.kind==='scene'){
      scenes.push(freeze({...base,last_activation_status:native.last_activation_at===null?'not_supplied':'supplied'}));
    }else if(native.kind==='automation'){
      const links=graphLinks.get(key)||[];
      automations.push(freeze({...base,enabled_status:native.enabled===null?'not_supplied':'supplied',
        reported_on_off:['on','off'].includes(native.reported_state)?native.reported_state:null,
        rule_links:freeze(links.sort((a,b)=>byId(a.scope.module_id,b.scope.module_id)))}));
    }else{
      scripts.push(freeze(base));
    }
  }
  // Freeze only new containers, not the pre-existing RuleFlow objects.
  return freeze({schema:VERSION,scope,scenes:freeze(scenes),automations:freeze(automations),
    ...(scriptsDeclared?{scripts:freeze(scripts)}:{}),
    unresolved_associations:freeze(unresolved_associations),statement_limit:scriptsDeclared?SCRIPT_LIMIT:LIMIT});
}
