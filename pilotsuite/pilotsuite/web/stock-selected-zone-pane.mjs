/**
 * Selected Stock zone rendering through the existing common read-only path.
 * Scope, aliases, report rows, rule/parameter companions and the placement
 * slot are all explicit caller inputs. No source acquisition or inference.
 */
import {prepareStockZoneHostInput} from './stock-zone-host-input.mjs';
import {projectNativeZoneSnapshot} from './native-zone-snapshot.mjs';
import {composeProjectedZoneModuleView} from './zone-module-composition.mjs';
import {composeAppReadView} from './app-read-view.mjs';
import {assembleSelectedZonePane} from './selected-zone-pane-assembly.mjs';
import {stockReportValueCorresponds} from './stock-report-value-correspondence.mjs';
import {renderSelectedHistory} from './zone-device-inventory-visual.mjs';
import {prepareSelectedZoneDeviceContent} from './selected-zone-device-content.mjs';
import {projectNativeHelperMetadata} from './native-helper-metadata.mjs';
import {appendNativeHelperMetadataToModuleCard} from './native-helper-module-card.mjs';
import {appendSelectedModuleTemplateOffers} from './module-template-offer-card.mjs';

const SCHEMA='pilotsuite.passive-selected-stock-zone-pane/1';
const ALIAS_SCHEMA='pilotsuite.passive-stock-scope-aliases/1';
const ALIAS_FIELDS=['schema','status','reason','scope','member_aliases','stock_projection',
  'stock_zone','zone_label','anchor_registry_row','registry_member_links'];
const SCOPE_FIELDS=['anchor','tag','zone_id','revision','snapshot_id'];
const APP_REQUEST_FIELDS=['historyRequests','templateRequests','nativeInventoryRequests','styxSelection','profile_selections'];
const LIMIT='Nur die ausdrücklich vorgelegte ausgewählte Zone und gegebenenfalls weitere vorliegende Ansichten. Keine vollständige Hausabdeckung, kein Aufruf einer Aktion.';
const own=(o,k)=>Object.hasOwn(o,k);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(v));
const id=v=>typeof v==='string'&&v.length>0&&v.trim()===v;
const list=v=>Array.isArray(v)&&Array.from({length:v.length},(_,i)=>i).every(i=>own(v,i));
const fail=message=>{throw new TypeError(message);};
function record(v,required,optional=[]){
  if(!plain(v)||required.some(key=>!own(v,key))||
    Reflect.ownKeys(v).some(key=>!required.includes(key)&&!optional.includes(key)))
    fail('Expected explicit selected Stock pane declarations.');
  return v;
}
// Keep the existing App call's identity/zone ownership in this caller. The
// optional request envelope is only literal already supplied values for the
// exact supported App fields. App owns each request's domain/scope semantics.
function suppliedAppRequests(input){
  const field=Object.getOwnPropertyDescriptor(input,'appRequests');
  if(!field)return {};
  if(!field.enumerable||!own(field,'value'))fail('Expected explicit App request envelope.');
  const envelope=record(field.value,[],APP_REQUEST_FIELDS),out={};
  for(const key of APP_REQUEST_FIELDS)if(own(envelope,key)){
    const item=Object.getOwnPropertyDescriptor(envelope,key);
    if(!item.enumerable||!own(item,'value'))fail('Expected explicitly supplied App request fields.');
    out[key]=item.value;
  }
  return out;
}
const held=(reason,devicesRequested=false,helpersRequested=false)=>Object.freeze({schema:SCHEMA,status:'hold',reason,coverage:null,
  appView:null,assembly:null,statement_limit:LIMIT,
  ...(devicesRequested?{device_content_status:null}:{}),
  ...(helpersRequested?{helper_metadata_status:null}:{})});

function suppliedAliasPreparation(value){
  const p=record(value,ALIAS_FIELDS);
  if(p.schema!==ALIAS_SCHEMA||!list(p.member_aliases)||!list(p.registry_member_links))
    fail('Expected the existing explicit Stock scope-alias result.');
  if(p.status==='hold'){
    if(!id(p.reason)||p.member_aliases.length!==0||p.registry_member_links.length!==0||
      [p.scope,p.stock_projection,p.stock_zone,p.zone_label,p.anchor_registry_row].some(v=>v!==null))
      fail('Expected a complete neutral Stock scope-alias hold.');
  }else if(p.status!=='prepared'||p.reason!==null||
    ![p.scope,p.stock_projection,p.stock_zone,p.zone_label,p.anchor_registry_row].every(plain))
    fail('Expected an existing prepared Stock scope-alias result.');
  return p;
}

// Compare retained caller-supplied links to the actual existing Stock
// preparation. No native registry search, new alias policy or state/role
// qualification. The original alias producer owns registry identity.
function retainedAliasLinksMatch(alias,prepared){
  if(alias.stock_zone!==prepared.stock_zone||
    !SCOPE_FIELDS.every(key=>Object.is(alias.scope[key],prepared.scope[key]))||
    alias.zone_label.label_id!==prepared.scope.tag||
    alias.anchor_registry_row.entity_id!==prepared.scope.anchor||
    alias.registry_member_links.length!==prepared.stock_member_links.length)return false;
  const stockLinks=new Map(prepared.stock_member_links.map(link=>[link.member_id,link]));
  const seen=new Set(),registryRows=new Set();
  for(const link of alias.registry_member_links){
    if(!plain(link)||Reflect.ownKeys(link).length!==4||
      !['member_id','entity_id','registry_row','stock_member'].every(key=>own(link,key))||
      !plain(link.registry_row)||link.registry_row.entity_id!==link.entity_id||
      seen.has(link.member_id)||registryRows.has(link.registry_row))return false;
    const retained=stockLinks.get(link.member_id);
    if(!retained||retained.entity_id!==link.entity_id||retained.stock_member!==link.stock_member)
      return false;
    seen.add(link.member_id);registryRows.add(link.registry_row);
  }
  return seen.size===stockLinks.size;
}

const MODULE_SCOPE_FIELDS=['zone_id','revision','snapshot_id','module_id'];
const HELPER_REQUEST_FIELDS=['scope','module_role','references','nativeSnapshot'];
const HELPER_ROLES=['presence','light','lux'];
const exactKeys=(value,keys)=>plain(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(key=>own(value,key));
const sameModuleScope=(given,actual)=>exactKeys(given,MODULE_SCOPE_FIELDS)&&
  MODULE_SCOPE_FIELDS.every(key=>given[key]===actual[key]);
const helperStatus=(status,entries=[])=>Object.freeze({status,entries:Object.freeze(entries)});

// Only the actual current selected detached card and its existing Graph/Param
// projections are eligible. Multiple claims on one card stay neutral; no
// request can establish a module, helper link, own unit or native report.
function appendRequestedHelperMetadata(document,view,prepared,requests){
  if(!list(requests))return helperStatus('held');
  if(requests.length===0)return helperStatus('empty');
  const matched=requests.map(request=>plain(request)&&
    view.moduleViews.find(module=>sameModuleScope(request.scope,module.scope))||null);
  const claims=new Map();
  for(const module of matched)if(module!==null)claims.set(module,(claims.get(module)||0)+1);
  const entries=requests.map((request,index)=>{
    const module=matched[index];
    const heldEntry=()=>Object.freeze({index,status:'held'});
    if(module===null||claims.get(module)!==1||!exactKeys(request,HELPER_REQUEST_FIELDS)||
      !HELPER_ROLES.includes(request.module_role)||module.ruleProjection===null)
      return heldEntry();
    const parameterProjection=module.parameterProjections[request.module_role];
    if(parameterProjection===null)return heldEntry();
    let attachment;
    try{
      attachment=projectNativeHelperMetadata({scope:module.scope,zoneProjection:view.projection,
        membershipAliases:prepared.definition.memberships,
        ruleProjection:module.ruleProjection,parameterProjection,
        references:request.references,nativeSnapshot:request.nativeSnapshot});
    }catch(error){
      if(error instanceof TypeError)return heldEntry();
      throw error;
    }
    const adjunct=appendNativeHelperMetadataToModuleCard(document,view,module,attachment);
    return Object.freeze({index,status:adjunct===null?'held':'included'});
  });
  const included=entries.filter(entry=>entry.status==='included').length;
  return helperStatus(included===entries.length?'included':included?'partial':'held',entries);
}

// Device history is opt-in presentation of one existing App history entry,
// not another query/projector. Keep its original entry and result objects.
// Only the explicit original request identity and selected local membership
// may bind it; current State and recorded source/unit remain distinct.
const HISTORY_CONTEXT_FIELDS=['scope','member_id','reference_id','source_id','unit','time_basis'];
const HISTORY_WINDOW_FIELDS=['start_us','end_us'];
const HISTORY_REPORT_FIELDS=['id','snapshot_id','state','numeric','unit','brightnessPct','source_id','reported_at'];
const HISTORY_REQUEST_FIELDS=['request_id','context','window','coverage','samples','carry_in'];
const dataOnly=(value,keys)=>plain(value)&&Reflect.ownKeys(value).length===keys.length&&
  keys.every(key=>{
    const d=Object.getOwnPropertyDescriptor(value,key);
    return d?.enumerable&&own(d,'value');
  });
const literalEqual=(a,b,keys)=>dataOnly(a,keys)&&dataOnly(b,keys)&&
  keys.every(key=>Object.is(a[key],b[key]));
const dataField=(value,key)=>{
  if(!plain(value))return undefined;
  const d=Object.getOwnPropertyDescriptor(value,key);
  return d?.enumerable&&own(d,'value')?d.value:undefined;
};
const actualHistoryScope=(a,b,selected)=>literalEqual(a,b,MODULE_SCOPE_FIELDS)&&
  ['zone_id','revision','snapshot_id'].every(key=>Object.is(a[key],selected[key]));
function ownDataList(value){
  if(!Array.isArray(value))return null;
  const rows=[];
  for(let i=0;i<value.length;i++){
    const item=Object.getOwnPropertyDescriptor(value,String(i));
    if(!item?.enumerable||!own(item,'value'))return null;
    rows.push(item.value);
  }
  return rows;
}
function verifiedDeviceHistoryBindings(value,appRequests,appView,scope,view,projection){
  const claims=ownDataList(value),suppliedRequests=ownDataList(appRequests.historyRequests);
  if(claims===null||claims.length===0||suppliedRequests===null||
    appView.historyProjections?.status!=='provided'||!list(appView.historyProjections.entries)||
    appView.snapshot_id!==scope.snapshot_id||!list(appView.zoneViews)||
    appView.zoneViews.filter(candidate=>candidate===view).length!==1||view.projection!==projection)
    return [];
  const bound=[],memberIds=new Set(),requestIds=new Set();
  for(const claim of claims){
    if(!dataOnly(claim,['member_id','request_id'])||!id(claim.member_id)||!id(claim.request_id)||
      memberIds.has(claim.member_id)||requestIds.has(claim.request_id))return [];
    memberIds.add(claim.member_id);requestIds.add(claim.request_id);
    const requests=suppliedRequests.filter(req=>dataField(req,'request_id')===claim.request_id);
    const entries=appView.historyProjections.entries.filter(entry=>dataField(entry,'request_id')===claim.request_id);
    if(requests.length!==1||entries.length!==1||!dataOnly(requests[0],HISTORY_REQUEST_FIELDS)||
      !dataOnly(entries[0],['request_id','scope','result']))return [];
    const req=requests[0],entry=entries[0],result=entry.result;
    if(!dataOnly(req.context,HISTORY_CONTEXT_FIELDS)||!plain(result)||
      result.schema!=='pilotsuite.passive-measurement-history/1'||
      !dataOnly(result.context,HISTORY_CONTEXT_FIELDS)||
      !actualHistoryScope(req.context.scope,entry.scope,scope)||
      !actualHistoryScope(req.context.scope,result.context.scope,scope)||
      view.moduleViews.filter(module=>actualHistoryScope(module.scope,entry.scope,scope)).length!==1||
      req.context.member_id!==claim.member_id||
      !HISTORY_CONTEXT_FIELDS.filter(key=>key!=='scope').every(key=>Object.is(req.context[key],result.context[key]))||
      !literalEqual(req.window,result.window,HISTORY_WINDOW_FIELDS)||
      projection.memberships.filter(member=>member.id===claim.member_id).length!==1||
      !dataOnly(result.current_report,['status','same_unit','report']))return [];
    const reports=projection.members.filter(member=>member.id===claim.member_id),reported=result.current_report.report;
    // History retains a copy of the exact normalized current report. Compare
    // literal fields (including true zero/signed zero) or explicit absence;
    // do not compare Recorder source/unit with current State provenance.
    if(reports.length>1||(reports.length===0?reported!==null:
        !literalEqual(reported,reports[0],HISTORY_REPORT_FIELDS)))return [];
    bound.push(Object.freeze({member_id:claim.member_id,request_id:claim.request_id,entry}));
  }
  return Object.freeze(bound);
}

/**
 * composeSelectedStockZonePane(document,
 *   {stockInput? | scopeAliasInput:{preparation,module_ids,assignments,native_observations?},
 *    companions,layout:{surface,slot_id},otherZoneViews?,deviceContent?,helperMetadata?,
 *    appRequests?:{historyRequests?,templateRequests?,nativeInventoryRequests?,styxSelection?,profile_selections?}},
 *   {plan,stockSnapshotText})
 *
 * Stock preparation/Host/composer/App aggregation all use existing functions.
 * The same exact selected projection and view flow onward; another W02
 * snapshot is never produced. The formatter receives the original explicitly
 * linked Stock member, not the normalized view DTO or a reconstructed row.
 * Other optional zone views are already composed caller-supplied references
 * for the same snapshot; App validates their scopes and identities once.
 * Optional explicit appRequests forwards only the existing five App request
 * fields, retaining the supplied values by reference, and never overriding
 * the actual selected snapshot or composed zoneViews. App owns all inner
 * request validation, including optional document/profile context. No new
 * acquisition, selection or request is inferred from this Stock view.
 * Coverage always denotes a supplied subset, never a complete House.
 * An explicit deviceContent:{entity_metadata?,historyBindings?} requests the existing settings
 * devices slot in addition to the distinct caller-selected content slot.
 * historyBindings?:[{member_id,request_id}] explicitly opts an ordinary local
 * device into one already composed App history result. Invalid or ambiguous
 * linkage adds no optional chart and does not suppress the ordinary devices.
 * Its exact existing companion uses the same prepared Stock and W02 result
 * once. A held optional section is not replaced with fictional content.
 * Manual stockInput remains supported. Alternatively accept the caller's
 * actual already supplied ScopeAlias preparation, preserving its original
 * stock_projection, scope and member_aliases references. The caller still
 * explicitly supplies module_ids and assignments. Either Stock input path
 * may explicitly pass native_observations:{scope,records} to the same
 * existing StockHostInput; that input owns exact member/value correspondence
 * and carries only already supplied source/time. Only that alias path may
 * explicitly provide presenceAnchor:{scope,anchor_registry_row,alias,record?}
 * for the exact selected original native root anchor. The optional alias is
 * null or its separately declared report-only {member_id,entity_id}; the
 * raw record is exactly the caller's supplied native report, or null/absent.
 * No ordinary membership, role, report identity or timestamp is inferred.
 * No registry query or alias producer is invoked here. Optional helperMetadata is an explicit array of
 * {scope,module_role,references,nativeSnapshot} for distinct actual current
 * cards. It adds only the existing passive native helper adjunct on that
 * original detached card. No inferred helper or unit, no extra projector for
 * zone/rule/parameter state. The caller alone owns mounting and navigation.
 */
export function composeSelectedStockZonePane(document,input,options){
  return composeStock(document,input,options,false);
}

// The selected device is already mounted. Use the same Stock and App owners
// through the checked binding, without assembling another device list or pane.
export function composeSelectedStockHistory(document,input,options){
  return composeStock(document,input,options,true);
}
function composeStock(document,input,options,historyOnly){
  if(!document||typeof document.createElement!=='function')
    fail('Expected existing injected document.');
  const x=record(input,['companions','layout'],['stockInput','scopeAliasInput','otherZoneViews','deviceContent','helperMetadata','appRequests']);
  const appRequests=suppliedAppRequests(x);
  const hasManual=own(x,'stockInput'),hasAlias=own(x,'scopeAliasInput');
  if(hasManual===hasAlias)fail('Expected exactly one explicit Stock input source.');
  const layout=record(x.layout,['surface','slot_id']);
  if(!['zone','settings'].includes(layout.surface)||!id(layout.slot_id))
    fail('Expected one explicit existing selected zone slot.');
  const o=record(options,['plan','stockSnapshotText']);
  if(typeof o.plan!=='function'||typeof o.stockSnapshotText!=='function')
    fail('Expected existing layout plan and Stock formatter.');
  const otherZoneViews=own(x,'otherZoneViews')?x.otherZoneViews:[];
  if(!list(otherZoneViews))fail('Expected explicitly supplied already composed zone views.');
  const devicesRequested=own(x,'deviceContent'),helpersRequested=own(x,'helperMetadata');
  const deviceInput=devicesRequested?record(x.deviceContent,[],['entity_metadata','historyBindings']):null;
  if(devicesRequested&&(layout.surface!=='settings'||layout.slot_id==='devices'))
    fail('The optional devices section requires its distinct existing settings slot.');

  let stockInput=x.stockInput,alias=null,anchorRequested=false,anchorInput=null;
  if(hasAlias){
    const fromAlias=record(x.scopeAliasInput,['preparation','module_ids','assignments'],['presenceAnchor','native_observations','areaMeasurements']);
    alias=suppliedAliasPreparation(fromAlias.preparation);
    if(alias.status==='hold')return held(alias.reason,devicesRequested,helpersRequested);
    anchorRequested=own(fromAlias,'presenceAnchor');
    if(anchorRequested)anchorInput=fromAlias.presenceAnchor;
    // Envelope only: these are the exact original caller-supplied objects.
    stockInput={stock_projection:alias.stock_projection,scope:alias.scope,
      member_aliases:alias.member_aliases,module_ids:fromAlias.module_ids,assignments:fromAlias.assignments,
      ...(own(fromAlias,'native_observations')?{native_observations:fromAlias.native_observations}:{})};
  }
  const prepared=prepareStockZoneHostInput(stockInput);
  if(prepared.status==='hold')return held(prepared.reason,devicesRequested,helpersRequested);
  if(alias!==null&&!retainedAliasLinksMatch(alias,prepared))
    return held('STOCK_SCOPE_ALIAS_LINK_MISMATCH',devicesRequested,helpersRequested);
  let definition=prepared.definition,snapshot=prepared.snapshot;
  if(anchorRequested){
    const anchor=record(anchorInput,['scope','anchor_registry_row','alias'],['record']);
    const anchorScope=record(anchor.scope,SCOPE_FIELDS);
    // Link only the explicitly supplied separate native anchor context to the
    // exact selected caller-retained registry row and already prepared scope.
    // No new registry acquisition or lookup, no alternative report member.
    if(!SCOPE_FIELDS.every(key=>Object.is(anchorScope[key],prepared.scope[key]))||
      anchor.anchor_registry_row!==alias.anchor_registry_row||
      !id(alias.anchor_registry_row.id)||
      alias.anchor_registry_row.entity_id!==prepared.scope.anchor)
      return held('STOCK_PRESENCE_ANCHOR_CONTEXT_MISMATCH',devicesRequested,helpersRequested);
    if(anchor.alias!==null){
      const reportAlias=record(anchor.alias,['member_id','entity_id']);
      if(!id(reportAlias.member_id)||reportAlias.entity_id!==prepared.scope.anchor||
        (/^registry:[0-9a-f]{32}$/.test(reportAlias.member_id)&&
          reportAlias.member_id!=='registry:'+alias.anchor_registry_row.id))
        return held('STOCK_PRESENCE_ANCHOR_CONTEXT_MISMATCH',devicesRequested,helpersRequested);
    }
    // The existing Host/W02 owns report-only alias, native record identity,
    // collision, snapshot and canonical report semantics. Preserve the exact
    // original ordinary arrays and caller-supplied separate observation.
    definition={...definition,presence_anchor_alias:anchor.alias};
    if(own(anchor,'record'))snapshot={...snapshot,presence_anchor_record:anchor.record};
  }
  if(hasAlias&&own(x.scopeAliasInput,'areaMeasurements')){
    const area=record(x.scopeAliasInput.areaMeasurements,['declaration','reporter_metadata']);
    // W02 retains validation of scope, local alias, Area, class and unit.
    definition={...definition,area_measurements:area.declaration};
    snapshot={...snapshot,area_measurement_reporter_metadata:area.reporter_metadata};
  }
  const projection=projectNativeZoneSnapshot(definition,snapshot);
  // Exact original Stock object bridge solely for the existing injected
  // formatter. W02/renderer retain all role and report qualification.
  const actualMembers=new Set(projection.members);
  const stockLinks=new Map(prepared.stock_member_links.map(link=>[link.member_id,link.stock_member]));
  const reportsById=new Map(projection.members.map(member=>[member.id,member]));
  // Only the already qualified known bindings used by the existing renderer
  // invoke the formatter. Check their exact designated reports before any DOM
  // or formatter work; do not recalculate status or borrow another member.
  const bindings=[projection.presence,...projection.modules.flatMap(module=>
    [module.roles.light,module.roles.lux])];
  for(const binding of bindings){
    if(binding.status==='known'&&!stockReportValueCorresponds(
      stockLinks.get(binding.report_member_id),reportsById.get(binding.report_member_id)))
      return held('STOCK_FORMATTER_REPORT_MISMATCH',devicesRequested,helpersRequested);
  }
  const view=composeProjectedZoneModuleView(document,projection,x.companions,{
    stockSnapshotText(member){
      if(!actualMembers.has(member)||!stockLinks.has(member.id))
        fail('Missing original explicitly linked Stock member for this report.');
      const original=stockLinks.get(member.id);
      if(!stockReportValueCorresponds(original,member))
        fail('Original Stock formatter report changed.');
      return o.stockSnapshotText(original);
    }
  });

  const helperMetadataStatus=helpersRequested?
    appendRequestedHelperMetadata(document,view,prepared,x.helperMetadata):null;

  // Preserve the actual view reference and explicitly supplied other views.
  // The existing App owns shared snapshot/member/role/identity and all actual
  // optional request consistency. One call, same actual composed zone views.
  const appView=composeAppReadView({snapshot_id:projection.snapshot_id,zoneViews:[view,...otherZoneViews],...appRequests});
  const scope={zone_id:projection.zone_id,revision:projection.revision,snapshot_id:projection.snapshot_id};
  const historyField=deviceInput&&Object.getOwnPropertyDescriptor(deviceInput,'historyBindings');
  const historyBindings=historyField?.enumerable&&own(historyField,'value')?
    verifiedDeviceHistoryBindings(historyField.value,appRequests,appView,scope,view,projection):[];
  if(historyOnly){
    if(historyBindings.length!==1)return null;
    const [binding]=historyBindings,{styxContext}=appView;
    const known=styxContext.result?.history_knowledge;
    if(known?.status!=='provided'||known.member_id!==binding.member_id||known.request_id!==binding.request_id)return null;
    const figure=renderSelectedHistory(document,scope,reportsById.get(binding.member_id),binding);
    return figure?{member_id:binding.member_id,figure,styxContext}:null;
  }
  appendSelectedModuleTemplateOffers(document,appView,view);
  const declarations=[{role:layout.slot_id,kind:'content',scope,content:view.element}];
  let devices=null;
  if(devicesRequested){
    devices=prepareSelectedZoneDeviceContent(document,{scope,stock_preparation:prepared,
      zone_projection:projection,houseState:appView.houseState,
      ...(own(deviceInput,'entity_metadata')?{entity_metadata:deviceInput.entity_metadata}:{}),
      ...(historyBindings.length?{historyBindings}:{})},
      {stockSnapshotText:o.stockSnapshotText});
    if(devices!==null)declarations.push(devices);
  }
  const assembly=assembleSelectedZonePane(document,appView,
    {surface:layout.surface,scope,declarations},{plan:o.plan});
  const deviceIncluded=devices!==null&&assembly.preview.placements.some(slot=>
    slot.id==='devices'&&slot.content===devices.content);
  return Object.freeze({schema:SCHEMA,status:'assembled',reason:null,
    coverage:otherZoneViews.length?'supplied_zone_subset':'selected_zone_only',
    appView,assembly,statement_limit:LIMIT,
    ...(devicesRequested?{device_content_status:deviceIncluded?'included':'held'}:{}),
    ...(helpersRequested?{helper_metadata_status:helperMetadataStatus}:{})});
}
