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

const SCHEMA='pilotsuite.passive-selected-stock-zone-pane/1';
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
const held=reason=>Object.freeze({schema:SCHEMA,status:'hold',reason,coverage:null,
  appView:null,assembly:null,statement_limit:LIMIT});

/**
 * composeSelectedStockZonePane(document,
 *   {stockInput,companions,layout:{surface,slot_id},otherZoneViews?},
 *   {plan,stockSnapshotText})
 *
 * Stock preparation/Host/composer/App aggregation all use existing functions.
 * The same exact selected projection and view flow onward; another W02
 * snapshot is never produced. The formatter receives the original explicitly
 * linked Stock member, not the normalized view DTO or a reconstructed row.
 * Other optional zone views are already composed caller-supplied references
 * for the same snapshot; App validates their scopes and identities once.
 * Coverage always denotes a supplied subset, never a complete House.
 * The caller alone owns actual mounting, selection lifecycle and navigation.
 */
export function composeSelectedStockZonePane(document,input,options){
  if(!document||typeof document.createElement!=='function')
    fail('Expected existing injected document.');
  const x=record(input,['stockInput','companions','layout'],['otherZoneViews']);
  const layout=record(x.layout,['surface','slot_id']);
  if(!['zone','settings'].includes(layout.surface)||!id(layout.slot_id))
    fail('Expected one explicit existing selected zone slot.');
  const o=record(options,['plan','stockSnapshotText']);
  if(typeof o.plan!=='function'||typeof o.stockSnapshotText!=='function')
    fail('Expected existing layout plan and Stock formatter.');
  const otherZoneViews=own(x,'otherZoneViews')?x.otherZoneViews:[];
  if(!list(otherZoneViews))fail('Expected explicitly supplied already composed zone views.');

  const prepared=prepareStockZoneHostInput(x.stockInput);
  if(prepared.status==='hold')return held(prepared.reason);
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
      return held('STOCK_FORMATTER_REPORT_MISMATCH');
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
  const assembly=assembleSelectedZonePane(document,appView,
    {surface:layout.surface,scope,declarations},{plan:o.plan});
  return Object.freeze({schema:SCHEMA,status:'assembled',reason:null,
    coverage:otherZoneViews.length?'supplied_zone_subset':'selected_zone_only',
    appView,assembly,statement_limit:LIMIT});
}
