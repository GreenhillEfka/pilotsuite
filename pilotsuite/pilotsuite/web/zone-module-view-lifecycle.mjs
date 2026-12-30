/**
 * Selection-aware local lifecycle for one existing module detail pane.
 * The existing caller owns selection and the issuance of fresh generations.
 * It never changes selection in response to a background delivery.
 */
import {mountZoneModulePane,requireDetachedPaneElement,replaceDetachedPaneElement} from "./zone-module-pane-mount.mjs";
import {composeSelectedStockZonePane} from "./stock-selected-zone-pane.mjs";

const contextKeys = ["view_id","zone_id","revision","snapshot_id","module_id"];
const plain = value => value !== null && typeof value === "object" &&
  !Array.isArray(value) && [Object.prototype,null].includes(Object.getPrototypeOf(value));
const id = value => typeof value === "string" && value.length > 0 && value.trim() === value;
const revision = value => id(value) || Number.isSafeInteger(value) && value >= 0;
const generation = value => Number.isSafeInteger(value) && value >= 0;
const fail = code => {throw new TypeError(code);};
function data(record, key) {
  const d=Object.getOwnPropertyDescriptor(record,key);
  if(!d?.enumerable || !Object.hasOwn(d,"value")) fail("EXPECTED_DECLARED_DATA_FIELD");
  return d.value;
}
function exact(record, keys) {
  if(!plain(record) || Reflect.ownKeys(record).length!==keys.length) return false;
  return keys.every(key=>{
    const d=Object.getOwnPropertyDescriptor(record,key);
    return d?.enumerable && Object.hasOwn(d,"value");
  });
}
function contextOf(value) {
  if(value===null) return null;
  if(!exact(value,contextKeys) || !id(value.view_id) || !id(value.zone_id) ||
      !revision(value.revision) || !id(value.snapshot_id) || !id(value.module_id)) {
    fail("INVALID_SELECTION_CONTEXT");
  }
  return Object.freeze(Object.fromEntries(contextKeys.map(key=>[key,value[key]])));
}
const sameContext = (a,b) => a===null || b===null ? a===b :
  contextKeys.every(key=>a[key]===b[key]);

// Verify only the identities relevant to the already declared selection.
// The actual Host, domain projectors and mount still validate their own inputs.
function requireMatchingInput(input, expected) {
  if(!plain(input)) fail("INVALID_CURRENT_MOUNT_INPUT");
  const definition=data(input,"definition"), snapshot=data(input,"snapshot");
  if(!plain(definition) || !plain(snapshot)) fail("INVALID_CURRENT_MOUNT_INPUT");
  if(data(definition,"zone_id")!==expected.zone_id ||
      data(definition,"revision")!==expected.revision ||
      data(snapshot,"snapshot_id")!==expected.snapshot_id) {
    fail("CURRENT_MOUNT_IDENTITY_MISMATCH");
  }
  const modules=data(definition,"module_ids");
  if(!Array.isArray(modules)) fail("INVALID_CURRENT_MOUNT_INPUT");
  let declared=0;
  for(let i=0;i<modules.length;i++){
    if(data(modules,i)===expected.module_id) declared++;
  }
  if(declared!==1) fail("CURRENT_MODULE_NOT_DECLARED_ONCE");
}

// Keep one state machine for the original module pane and the selected Stock
// pane. Only their actual explicit context and synchronous mount differ.
function exactOptional(record, required, optional) {
  if(!plain(record)) return false;
  const keys=Reflect.ownKeys(record);
  return required.every(key=>keys.includes(key)) &&
    keys.every(key=>(required.includes(key)||optional.includes(key)) &&
      Object.getOwnPropertyDescriptor(record,key)?.enumerable &&
      Object.hasOwn(Object.getOwnPropertyDescriptor(record,key),"value"));
}
function selectionLifecycle({targetView,readContext,same,perform,deliveryOptional=[],
    interruptOnReentrant=false,onRelease=null}) {
  let currentGeneration=null,selected=null,mounted=false,delivering=false;
  let interrupted=false,released=false;

  const response=(status,issued,outcome)=>{
    const record={status,generation:issued};
    if(status==="mounted") record.result=outcome.result;
    if(status==="held"){
      record.reason=outcome.reason;
      if(Object.hasOwn(outcome,"result")) record.result=outcome.result;
    }
    return Object.freeze(record);
  };
  const requireIdle=()=>{
    if(delivering){
      if(interruptOnReentrant) interrupted=true;
      fail("VIEW_DELIVERY_IN_PROGRESS");
    }
  };
  const requireLive=()=>{if(released)fail("VIEW_LIFECYCLE_RELEASED");};

  function select(selection) {
    requireIdle();
    requireLive();
    if(!exact(selection,["generation","context"]) || !generation(selection.generation)) {
      fail("INVALID_SELECTION_ENVELOPE");
    }
    const issued=selection.generation;
    if(currentGeneration!==null && issued<currentGeneration) return response("ignored-stale",issued);
    const context=readContext(selection.context);
    if(issued===currentGeneration){
      if(!same(selected,context)) fail("GENERATION_CONTEXT_CONFLICT");
      return response("unchanged",issued);
    }
    currentGeneration=issued;selected=context;mounted=false;
    // The caller owns navigation and deciding if/when its pane is removed.
    // Leaving or changing selection never clears or focuses an existing pane.
    return response(context!==null&&context.view_id===targetView?"selected":"inactive",issued);
  }

  function deliver(delivery) {
    requireIdle();
    requireLive();
    if(!exactOptional(delivery,["generation","context","input"],deliveryOptional) ||
        !generation(delivery.generation)) fail("INVALID_DELIVERY_ENVELOPE");
    const issued=delivery.generation;
    if(currentGeneration===null || issued!==currentGeneration) return response("ignored-stale",issued);
    if(selected===null || selected.view_id!==targetView) return response("ignored-inactive",issued);
    const context=readContext(delivery.context);
    if(!same(selected,context)) return response("ignored-context",issued);
    if(mounted) return response("ignored-duplicate",issued);

    delivering=true;interrupted=false;
    const current=()=>!released&&currentGeneration===issued&&same(selected,context);
    const proceed=()=>current()&&!interrupted;
    try {
      const outcome=perform(delivery.input,selected,{delivery,current,proceed});
      if(outcome.status==="held") return response("held",issued,outcome);
      mounted=true;
      return response("mounted",issued,outcome);
    } finally {
      delivering=false;
    }
  }

  function release(){
    requireIdle();
    if(released)return Object.freeze({status:"already-released"});
    released=true;
    onRelease();
    return Object.freeze({status:"released"});
  }
  return Object.freeze(onRelease===null?{select,deliver}:{select,deliver,release});
}

/**
 * The caller supplies one existing pane, its local view ID and its existing
 * value formatter. The original module-detail API and exception/selection
 * behavior are retained. The generic state machine is not a second renderer.
 */
export function createZoneModuleViewLifecycle(existingPane, options) {
  if(!exact(options,["view_id","stockSnapshotText"]) || !id(options.view_id) ||
      typeof options.stockSnapshotText!=="function") fail("INVALID_LIFECYCLE_OPTIONS");
  const targetView=options.view_id;
  const mountOptions=Object.freeze({stockSnapshotText:options.stockSnapshotText});
  return selectionLifecycle({targetView,readContext:contextOf,same:sameContext,
    perform(input,selected){
      requireMatchingInput(input,selected);
      return {status:"mounted",result:mountZoneModulePane(existingPane,input,mountOptions)};
    }});
}

const stockScopeKeys=["anchor","tag","zone_id","revision","snapshot_id"];
const stockContextKeys=["view_id",...stockScopeKeys,"surface","slot_id"];
function stockScopeOf(value){
  return exact(value,stockScopeKeys)&&id(value.anchor)&&id(value.tag)&&
    id(value.zone_id)&&revision(value.revision)&&id(value.snapshot_id);
}
function stockContextOf(value){
  if(value===null)return null;
  if(!exact(value,stockContextKeys)||!id(value.view_id)||!id(value.anchor)||
      !id(value.tag)||!id(value.zone_id)||!revision(value.revision)||
      !id(value.snapshot_id)||!["zone","settings"].includes(value.surface)||
      !id(value.slot_id))fail("INVALID_SELECTED_STOCK_CONTEXT");
  return Object.freeze(Object.fromEntries(stockContextKeys.map(key=>[key,value[key]])));
}
const sameStockContext=(a,b)=>a===null||b===null?a===b:
  stockContextKeys.every(key=>Object.is(a[key],b[key]));
const held=(reason,result)=>({status:"held",reason,
  ...(result===undefined?{}:{result})});

// Only check declared current selection, layout and original Stock context.
// The existing V8 vertical still owns every actual alias/role/report/companion
// qualification. No alternate selection or native report is established here.
function selectedInputReason(input,context){
  if(input===null||input===undefined)return "SELECTED_STOCK_INPUT_NOT_SUPPLIED";
  if(!exactOptional(input,["companions","layout"],
      ["stockInput","scopeAliasInput","otherZoneViews","deviceContent","helperMetadata","appRequests"]))
    return "SELECTED_STOCK_INPUT_INVALID";
  const manual=Object.hasOwn(input,"stockInput"),alias=Object.hasOwn(input,"scopeAliasInput");
  if(manual===alias)return "SELECTED_STOCK_INPUT_INVALID";
  const layout=input.layout;
  if(!exact(layout,["surface","slot_id"])||layout.surface!==context.surface||
      layout.slot_id!==context.slot_id)return "SELECTED_STOCK_CONTEXT_MISMATCH";
  try{
    let prepared;
    if(manual){
      prepared=input.stockInput;
      if(!exactOptional(prepared,["stock_projection","scope","member_aliases","module_ids","assignments"],
          ["native_observations"]))return "SELECTED_STOCK_INPUT_INVALID";
    }else{
      const wrapper=input.scopeAliasInput;
      if(!exactOptional(wrapper,["preparation","module_ids","assignments"],
          ["presenceAnchor","native_observations","areaMeasurements"]))return "SELECTED_STOCK_INPUT_INVALID";
      prepared=wrapper.preparation;
      if(!plain(prepared)||data(prepared,"schema")!=="pilotsuite.passive-stock-scope-aliases/1")
        return "SELECTED_STOCK_INPUT_INVALID";
      const status=data(prepared,"status");
      if(status==="hold")return "SELECTED_STOCK_PREPARATION_HELD";
      if(status!=="prepared")return "SELECTED_STOCK_INPUT_INVALID";
    }
    const scope=data(prepared,"scope"),stock=data(prepared,"stock_projection");
    if(!stockScopeOf(scope)||!stockScopeKeys.every(key=>Object.is(scope[key],context[key])))
      return "SELECTED_STOCK_CONTEXT_MISMATCH";
    if(!plain(stock)||data(stock,"status")!=="current")return "SELECTED_STOCK_NOT_CURRENT";
    const selection=data(stock,"selected");
    if(!plain(selection)||data(selection,"anchor")!==context.anchor||
        data(selection,"tag")!==context.tag)return "SELECTED_STOCK_CONTEXT_MISMATCH";
  }catch(error){
    if(error instanceof TypeError)return "SELECTED_STOCK_INPUT_INVALID";
    throw error;
  }
  return null;
}

const selectedPaneLeases=new WeakMap();
const paneNode=value=>value!==null&&typeof value==="object"&&
  (value.nodeType===1||value.nodeType===11)&&typeof value.contains==="function";
function ownsPane(owner,pane,document){
  return paneNode(owner)&&paneNode(pane)&&owner.ownerDocument===document&&
    pane.ownerDocument===document&&owner.isConnected===true&&pane.isConnected===true&&
    (owner===pane||owner.contains(pane))&&typeof pane.replaceChildren==="function"&&
    pane.childNodes!==null&&pane.childNodes!==undefined;
}
function focusInside(pane,document){
  if(!("activeElement" in document))return null;
  const root=typeof pane.getRootNode==="function"?pane.getRootNode():null;
  const active=[document.activeElement,root?.activeElement];
  return active.some(node=>node!==null&&node!==undefined&&node!==pane&&pane.contains(node));
}
function validReturnTarget(target,pane,document){
  return target!==null&&typeof target==="object"&&target.nodeType===1&&
    target.ownerDocument===document&&target.isConnected===true&&
    (target===pane||!pane.contains(target))&&typeof target.focus==="function";
}
function focusOnTarget(target,document){
  const root=typeof target.getRootNode==="function"?target.getRootNode():null;
  return document.activeElement===target||root?.activeElement===target;
}
function checkSelectedAssembly(result,context){
  const preview=result?.assembly?.preview;
  if(result?.schema!=="pilotsuite.passive-selected-stock-zone-pane/1"||
      result.status!=="assembled"||preview?.surface!==context.surface||
      !plain(preview?.scope)||!["zone_id","revision","snapshot_id"].every(key=>
        Object.is(preview.scope[key],context[key]))||
      !Array.isArray(preview.placements)||preview.placements.filter(slot=>
        slot.id===context.slot_id&&slot.kind==="content"&&slot.content===preview.view?.element).length!==1)
    fail("SELECTED_STOCK_ASSEMBLY_SCOPE_MISMATCH");
}

/**
 * Existing same-document presentation owner and its existing selected pane.
 * The caller issues explicit {generation,context} and delivers the original
 * V8 input under that exact current context; no delivery establishes
 * selection. One idle-release lease prevents two live selected controllers
 * targeting the same pane. Release does not clear/focus the view.
 *
 * A focused old descendant is never removed implicitly. An optional explicit
 * connected same-document focusReturnTarget outside replaced content may be
 * used only if such a descendant actually has focus after detached composition.
 * No global query, guessed focus, data acquisition or new navigation.
 */
export function createSelectedStockPaneLifecycle(owner,existingPane,options){
  if(!exact(options,["view_id","plan","stockSnapshotText"])||!id(options.view_id)||
      typeof options.plan!=="function"||typeof options.stockSnapshotText!=="function")
    fail("INVALID_SELECTED_STOCK_LIFECYCLE_OPTIONS");
  const document=existingPane?.ownerDocument;
  if(!document||typeof document.createElement!=="function"||
      !ownsPane(owner,existingPane,document))fail("INVALID_SELECTED_STOCK_PANE_OWNER");
  if(selectedPaneLeases.has(existingPane))fail("SELECTED_STOCK_PANE_ALREADY_OWNED");
  const token=Object.freeze({});
  selectedPaneLeases.set(existingPane,token);
  const ownPane=()=>selectedPaneLeases.get(existingPane)===token&&ownsPane(owner,existingPane,document);
  const mountOptions=Object.freeze({plan:options.plan,stockSnapshotText:options.stockSnapshotText});
  return selectionLifecycle({targetView:options.view_id,readContext:stockContextOf,
    same:sameStockContext,deliveryOptional:["focusReturnTarget"],interruptOnReentrant:true,
    onRelease(){if(selectedPaneLeases.get(existingPane)===token)selectedPaneLeases.delete(existingPane);},
    perform(input,selected,{delivery,current,proceed}){
      if(!proceed()||!ownPane())return held("SELECTED_STOCK_OWNER_OR_CONTEXT_CHANGED");
      const reason=selectedInputReason(input,selected);
      if(reason!==null)return held(reason);
      const target=Object.hasOwn(delivery,"focusReturnTarget")?delivery.focusReturnTarget:null;
      if(target!==null&&!validReturnTarget(target,existingPane,document))
        return held("SELECTED_STOCK_FOCUS_TARGET_INVALID");
      const initiallyFocused=focusInside(existingPane,document);
      if(initiallyFocused===null||initiallyFocused&&target===null)
        return held("SELECTED_STOCK_FOCUS_HELD");

      // Only the existing complete detached vertical composes Stock/Host,
      // W02/Graph/parameters/learning/App/Devices/helpers and native layout.
      const result=composeSelectedStockZonePane(document,input,mountOptions);
      if(!proceed()||!ownPane())return held("SELECTED_STOCK_OWNER_OR_CONTEXT_CHANGED");
      if(result?.status==="hold")return held(result.reason,result);
      checkSelectedAssembly(result,selected);
      const element=result.assembly.element;
      requireDetachedPaneElement(existingPane,document,element);

      const focused=focusInside(existingPane,document);
      if(focused===null)return held("SELECTED_STOCK_FOCUS_HELD");
      if(focused){
        if(!validReturnTarget(target,existingPane,document))
          return held("SELECTED_STOCK_FOCUS_HELD");
        target.focus({preventScroll:true});
        if(!proceed()||!ownPane())return held("SELECTED_STOCK_OWNER_OR_CONTEXT_CHANGED");
        if(!focusOnTarget(target,document)||focusInside(existingPane,document)!==false)
          return held("SELECTED_STOCK_FOCUS_HELD");
      }
      if(!proceed()||!ownPane())return held("SELECTED_STOCK_OWNER_OR_CONTEXT_CHANGED");
      // One normal DOM operation, after complete detached assembly. As with
      // the original mount, faulty caller-provided DOM methods are errors,
      // not a promise of arbitrary rollback or another rendering pass.
      replaceDetachedPaneElement(existingPane,document,element);
      if(!current()||!ownPane()||existingPane.childNodes.length!==1||
          existingPane.childNodes[0]!==element||element.parentNode!==existingPane)
        fail("SELECTED_STOCK_PANE_COMMIT_INVALID");
      return {status:"mounted",result};
    }});
}
