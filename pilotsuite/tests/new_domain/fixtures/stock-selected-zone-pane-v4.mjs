/**
 * Selected Stock zone rendering through the existing common read-only path.
 * Scope, aliases, report rows, rule/parameter companions and the placement
 * slot are all explicit caller inputs. No source acquisition or inference.
 */
import {prepareStockZoneHostInput} from '../../../pilotsuite/web/stock-zone-host-input.mjs';
import {projectNativeZoneSnapshot} from '../../../pilotsuite/web/native-zone-snapshot.mjs';
import {composeProjectedZoneModuleView} from '../../../pilotsuite/web/zone-module-composition.mjs';
import {composeAppReadView} from '../../../pilotsuite/web/app-read-view.mjs';
import {assembleSelectedZonePane} from '../../../pilotsuite/web/selected-zone-pane-assembly.mjs';
import {stockReportValueCorresponds} from '../../../pilotsuite/web/stock-report-value-correspondence.mjs';
import {prepareSelectedZoneDeviceContent} from '../../../pilotsuite/web/selected-zone-device-content.mjs';

const SCHEMA='pilotsuite.passive-selected-stock-zone-pane/1';
const ALIAS_SCHEMA='pilotsuite.passive-stock-scope-aliases/1';
const ALIAS_FIELDS=['schema','status','reason','scope','member_aliases','stock_projection',
  'stock_zone','zone_label','anchor_registry_row','registry_member_links'];
const SCOPE_FIELDS=['anchor','tag','zone_id','revision','snapshot_id'];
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
const held=(reason,devicesRequested=false)=>Object.freeze({schema:SCHEMA,status:'hold',reason,coverage:null,
  appView:null,assembly:null,statement_limit:LIMIT,
  ...(devicesRequested?{device_content_status:null}:{})});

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

/**
 * composeSelectedStockZonePane(document,
 *   {stockInput? | scopeAliasInput:{preparation,module_ids,assignments},
 *    companions,layout:{surface,slot_id},otherZoneViews?,deviceContent?},
 *   {plan,stockSnapshotText})
 *
 * Stock preparation/Host/composer/App aggregation all use existing functions.
 * The same exact selected projection and view flow onward; another W02
 * snapshot is never produced. The formatter receives the original explicitly
 * linked Stock member, not the normalized view DTO or a reconstructed row.
 * Other optional zone views are already composed caller-supplied references
 * for the same snapshot; App validates their scopes and identities once.
 * Coverage always denotes a supplied subset, never a complete House.
 * An explicit deviceContent:{entity_metadata?} requests the existing settings
 * devices slot in addition to the distinct caller-selected content slot.
 * Its exact existing companion uses the same prepared Stock and W02 result
 * once. A held optional section is not replaced with fictional content.
 * Manual stockInput remains supported. Alternatively accept the caller's
 * actual already supplied ScopeAlias preparation, preserving its original
 * stock_projection, scope and member_aliases references. The caller still
 * explicitly supplies module_ids and assignments. The root anchor remains
 * outside any new member or role inference; no registry query or alias
 * producer is invoked here. The caller alone owns mounting and navigation.
 */
export function composeSelectedStockZonePane(document,input,options){
  if(!document||typeof document.createElement!=='function')
    fail('Expected existing injected document.');
  const x=record(input,['companions','layout'],['stockInput','scopeAliasInput','otherZoneViews','deviceContent']);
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
  const devicesRequested=own(x,'deviceContent');
  const deviceInput=devicesRequested?record(x.deviceContent,[],['entity_metadata']):null;
  if(devicesRequested&&(layout.surface!=='settings'||layout.slot_id==='devices'))
    fail('The optional devices section requires its distinct existing settings slot.');

  let stockInput=x.stockInput,alias=null;
  if(hasAlias){
    const fromAlias=record(x.scopeAliasInput,['preparation','module_ids','assignments']);
    alias=suppliedAliasPreparation(fromAlias.preparation);
    if(alias.status==='hold')return held(alias.reason,devicesRequested);
    // Envelope only: these are the exact original caller-supplied objects.
    stockInput={stock_projection:alias.stock_projection,scope:alias.scope,
      member_aliases:alias.member_aliases,module_ids:fromAlias.module_ids,assignments:fromAlias.assignments};
  }
  const prepared=prepareStockZoneHostInput(stockInput);
  if(prepared.status==='hold')return held(prepared.reason,devicesRequested);
  if(alias!==null&&!retainedAliasLinksMatch(alias,prepared))
    return held('STOCK_SCOPE_ALIAS_LINK_MISMATCH',devicesRequested);
  const projection=projectNativeZoneSnapshot(prepared.definition,prepared.snapshot);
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
      return held('STOCK_FORMATTER_REPORT_MISMATCH',devicesRequested);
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

  // Preserve the actual view reference and explicitly supplied other views.
  // AppV2 owns the shared snapshot/member/role/identity consistency rules.
  const appView=composeAppReadView({snapshot_id:projection.snapshot_id,zoneViews:[view,...otherZoneViews]});
  const scope={zone_id:projection.zone_id,revision:projection.revision,snapshot_id:projection.snapshot_id};
  const declarations=[{role:layout.slot_id,kind:'content',scope,content:view.element}];
  let devices=null;
  if(devicesRequested){
    devices=prepareSelectedZoneDeviceContent(document,{scope,stock_preparation:prepared,
      zone_projection:projection,...(own(deviceInput,'entity_metadata')?{entity_metadata:deviceInput.entity_metadata}:{})},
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
    ...(devicesRequested?{device_content_status:deviceIncluded?'included':'held'}:{})});
}
