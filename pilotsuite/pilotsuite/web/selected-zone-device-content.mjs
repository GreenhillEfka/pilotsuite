/**
 * Prepare one explicit detached Devices content declaration for the existing
 * selected-zone settings pane. Use the already prepared native Stock input
 * and its actual common W02 projection; never run Host/W02 again.
 */
import {resolveAreaMeasurementReferences} from './zone-role-reference.mjs';
import { projectZoneDeviceInventory } from './zone-device-inventory.mjs';
import { renderZoneDeviceInventory } from './zone-device-inventory-visual.mjs';
import { stockReportValueCorresponds } from './stock-report-value-correspondence.mjs';

const SCOPE=['zone_id','revision','snapshot_id'];
const freeze=Object.freeze;
const own=(x,k)=>Object.hasOwn(x,k);
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(x));
const id=x=>typeof x==='string'&&x.length>0&&x.trim()===x;
const revision=x=>id(x)||Number.isSafeInteger(x)&&x>=0;
const arr=x=>Array.isArray(x)&&Array.from({length:x.length},(_,i)=>i).every(i=>own(x,i));
const exact=(x,keys,optional=[])=>plain(x)&&keys.every(k=>own(x,k))&&
  Object.keys(x).every(k=>keys.includes(k)||optional.includes(k));
const scopeOK=x=>exact(x,SCOPE)&&id(x.zone_id)&&revision(x.revision)&&id(x.snapshot_id);
const sameScope=(a,b)=>a&&b&&SCOPE.every(k=>a[k]===b[k]);
const uniqueIds=x=>arr(x)&&x.every(id)&&new Set(x).size===x.length;
const sameIdSet=(a,b)=>uniqueIds(a)&&uniqueIds(b)&&a.length===b.length&&a.every(k=>b.includes(k));
const field=(x,k)=>own(x,k)?x[k]:undefined;
const requiredRecord=(r,k)=>plain(r)&&k.every(x=>own(r,x));
class Mismatch extends Error{}
const requireMatch=value=>{if(!value)throw new Mismatch('Mismatched explicit selected-zone device context.');};

function checkStock(preparation,scope){
  requireMatch(exact(preparation,['schema','status','reason','scope','definition','snapshot',
    'stock_zone','stock_member_links'])&&preparation.schema==='pilotsuite.passive-stock-zone-input/1'&&
    preparation.status==='prepared'&&preparation.reason===null);
  const p=preparation,def=p.definition,snapshot=p.snapshot,stock=p.stock_zone;
  requireMatch(exact(p.scope,['anchor','tag',...SCOPE])&&id(p.scope.anchor)&&id(p.scope.tag)&&
    sameScope(p.scope,scope)&&exact(def,['zone_id','revision','memberships','module_ids','assignments'])&&
    def.zone_id===scope.zone_id&&def.revision===scope.revision&&
    exact(snapshot,['snapshot_id','records'])&&snapshot.snapshot_id===scope.snapshot_id&&
    plain(stock)&&stock.id===p.scope.anchor&&stock.tag===p.scope.tag&&arr(stock.members)&&
    arr(p.stock_member_links)&&arr(def.memberships)&&arr(snapshot.records));

  const memberships=new Map(),nativeIds=new Set(),links=new Map(),stockRows=new Set(stock.members),records=new Map();
  requireMatch(stockRows.size===stock.members.length);
  for(const a of def.memberships){
    requireMatch(exact(a,['member_id','entity_id','basis'])&&id(a.member_id)&&id(a.entity_id)&&
      !memberships.has(a.member_id)&&!nativeIds.has(a.entity_id)&&sameIdSet(a.basis,['direct']));
    memberships.set(a.member_id,a);nativeIds.add(a.entity_id);
  }
  for(const link of p.stock_member_links){
    requireMatch(exact(link,['member_id','entity_id','stock_member'])&&memberships.has(link.member_id)&&
      memberships.get(link.member_id).entity_id===link.entity_id&&!links.has(link.member_id)&&
      stockRows.has(link.stock_member)&&plain(link.stock_member)&&link.stock_member.id===link.entity_id);
    links.set(link.member_id,link.stock_member);
  }
  requireMatch(links.size===memberships.size&&new Set(links.values()).size===stockRows.size&&
    links.size===stockRows.size);
  for(const r of snapshot.records){
    requireMatch(exact(r,['snapshot_id','entity'],['numeric','brightnessPct','source_id','reported_at'])&&r.snapshot_id===scope.snapshot_id&&
      exact(r.entity,['entity_id','state'],['attributes'])&&nativeIds.has(r.entity.entity_id)&&
      !records.has(r.entity.entity_id)&&(r.entity.state===null||typeof r.entity.state==='string'));
    if(own(r.entity,'attributes'))requireMatch(exact(r.entity.attributes,['unit_of_measurement']));
    for(const key of ['source_id','reported_at'])if(own(r,key))requireMatch(r[key]===null||id(r[key]));
    records.set(r.entity.entity_id,r);
  }
  // Check that the retained original formatter object still matches the
  // already prepared ordinary values. Do not read opaque Stock device data.
  for(const [member_id,member] of links){
    const original=memberships.get(member_id),r=records.get(original.entity_id);
    const state=field(member,'state');
    if(state===undefined)requireMatch(r===undefined);
    else{
      requireMatch(r!==undefined&&Object.is(r.entity.state,state)&&
        Object.is(r.entity.attributes?.unit_of_measurement,field(member,'unit'))&&
        Object.is(field(r,'numeric'),field(member,'numeric'))&&
        Object.is(field(r,'brightnessPct'),field(member,'brightnessPct')));
    }
  }
  return {memberships,links,records};
}

function checkDeclaredRoles(def,zone){
  requireMatch(uniqueIds(def.module_ids)&&arr(def.assignments)&&arr(zone.modules)&&
    arr(zone.references)&&plain(zone.presence));
  const moduleMap=new Map(),referenceMap=new Map(),assignmentsByRole=new Map();
  for(const m of zone.modules){
    requireMatch(plain(m)&&id(m.module_id)&&!moduleMap.has(m.module_id)&&plain(m.roles)&&
      plain(m.roles.presence)&&plain(m.roles.light)&&plain(m.roles.lux));
    moduleMap.set(m.module_id,m);
  }
  requireMatch(sameIdSet(def.module_ids,Array.from(moduleMap.keys())));
  for(const r of zone.references){
    requireMatch(plain(r)&&id(r.reference_id)&&!referenceMap.has(r.reference_id)&&uniqueIds(r.member_ids));
    referenceMap.set(r.reference_id,r);
  }
  const used=new Set();
  for(const a of def.assignments){
    requireMatch(exact(a,['module_id','role','reference_id','member_ids','report_member_id'])&&
      (a.role==='presence'?a.module_id===null:['light','lux'].includes(a.role)&&moduleMap.has(a.module_id)));
    const ref=referenceMap.get(a.reference_id);
    requireMatch(ref&&sameIdSet(a.member_ids,ref.member_ids)&&a.report_member_id===ref.report_member_id);
    used.add(a.reference_id);
    const key=JSON.stringify([a.module_id,a.role]);
    const current=assignmentsByRole.get(key)??[];
    requireMatch(!current.includes(a.reference_id));
    current.push(a.reference_id);assignmentsByRole.set(key,current);
  }
  if(own(zone,'area_measurements')){
    let area;
    try{area=resolveAreaMeasurementReferences(zone);}
    catch(error){if(error instanceof TypeError)throw new Mismatch();throw error;}
    for(const binding of Object.values(area.bindings))
      if(binding.configuration_status==='configured')used.add(binding.reference_id);
  }
  requireMatch(used.size===referenceMap.size);
  function binding(module_id,role,actual){
    requireMatch(plain(actual)&&actual.role===role&&
      sameIdSet(assignmentsByRole.get(JSON.stringify([module_id,role]))??[],actual.reference_ids));
  }
  binding(null,'presence',zone.presence);
  for(const m of moduleMap.values()){
    binding(null,'presence',m.roles.presence);
    binding(m.module_id,'light',m.roles.light);binding(m.module_id,'lux',m.roles.lux);
  }
  // Only the explicit declaration IDs are compared here. The unchanged W02
  // and inventory/visual producers own report and role status semantics.
}

function checkReports(zone,scope,stock){
  requireMatch(arr(zone.members));
  const seen=new Set(),reports=new Map();
  for(const r of zone.members){
    requireMatch(requiredRecord(r,['id','snapshot_id','state','numeric','unit','brightnessPct','source_id','reported_at'])&&
      stock.memberships.has(r.id)&&!seen.has(r.id)&&r.snapshot_id===scope.snapshot_id);
    const prior=stock.records.get(stock.memberships.get(r.id).entity_id);
    requireMatch(prior&&Object.is(r.state,prior.entity.state)&&
      Object.is(r.source_id,field(prior,'source_id')??null)&&
      Object.is(r.reported_at,field(prior,'reported_at')??null));
    seen.add(r.id);reports.set(r.id,r);
  }
  requireMatch(seen.size===stock.records.size);
  return reports;
}

/**
 * Input: {scope:{zone_id,revision,snapshot_id}, stock_preparation,
 *         zone_projection:<actual Host/W02 result of stock_preparation>,
 *         entity_metadata?:<explicit local Native metadata list>,
 *         historyBindings?:<already explicitly verified actual App entry bindings>,
 *         houseState?:<exact existing App House membership projection>}
 * options: {stockSnapshotText:<existing caller's passive Stock formatter>}
 *
 * Return exact one content declaration for the existing 'devices' role, or
 * null on held/inconsistent local input. No guessed Native metadata, routes,
 * commands, element mounting, fetching or re-projection. The caller must
 * still supply a genuine preparation/projection with actual common provenance.
 */
export function prepareSelectedZoneDeviceContent(document,input,options){
  if(!document||typeof document.createElement!=='function'||
      !exact(input,['scope','stock_preparation','zone_projection'],['entity_metadata','historyBindings','houseState'])||
      !scopeOK(input.scope)||!exact(options,['stockSnapshotText'])||typeof options.stockSnapshotText!=='function')
    return null;
  let inventory,stock,reports;
  try{
    stock=checkStock(input.stock_preparation,input.scope);
    const zone=input.zone_projection;
    requireMatch(plain(zone)&&sameScope(zone,input.scope));
    const def=input.stock_preparation.definition;
    checkDeclaredRoles(def,zone);
    reports=checkReports(zone,input.scope,stock);
    const metadata=own(input,'entity_metadata')?input.entity_metadata:[];
    try{
      inventory=projectZoneDeviceInventory({zone_projection:zone,scope:input.scope,
        membership_aliases:def.memberships,entity_metadata:metadata});
    }catch(error){
      if(error instanceof TypeError)return null;
      throw error;
    }
    // The existing visual invokes the formatter only for supplied reports.
    // In that case the original Stock formatter input must describe exactly
    // the same ordinary normalized values. A difference is held, not fixed
    // by a second normalization or by formatting a substitute object.
    for(const row of inventory.rows){
      requireMatch(row.report===(reports.get(row.member_id)??null));
      if(row.report_status!=='supplied')continue;
      const member=stock.links.get(row.member_id),r=row.report;
      requireMatch(stockReportValueCorresponds(member,r));
    }
  }catch(error){
    if(error instanceof Mismatch)return null;
    throw error;
  }

  // No default formatter, no reinterpretation of a W02 report. The genuine
  // report ID maps only to its already explicitly matched original Stock row.
  // Optional entries were bound by the selected App caller. Preserve the
  // actual list/entry references; the existing renderer owns presentation.
  const history=Object.getOwnPropertyDescriptor(input,'historyBindings');
  const historyBindings=history?.enumerable&&own(history,'value')&&arr(history.value)&&history.value.length?
    history.value:null;
  const content=renderZoneDeviceInventory(document,inventory,input.scope,{
    stockSnapshotText(report){
      requireMatch(reports.get(report.id)===report&&stock.links.has(report.id));
      return options.stockSnapshotText(stock.links.get(report.id));
    },...(historyBindings===null?{}:{historyBindings}),
    ...(own(input,'houseState')?{houseState:input.houseState}:{})
  });
  if(content.getAttribute('data-inventory-status')!=='supplied'||content.parentNode!==null)return null;
  return freeze({role:'devices',kind:'content',
    scope:freeze({zone_id:input.scope.zone_id,revision:input.scope.revision,snapshot_id:input.scope.snapshot_id}),content});
}
