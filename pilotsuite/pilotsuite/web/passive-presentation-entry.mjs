/**
 * Ordinary passive entry for one explicitly supplied PilotSuite DOM root.
 * The existing caller owns presentation input and selection/generation.
 * No acquisition, persistence, route, action, or substitute data source.
 */
import {renderHouseOverview} from './house-overview-renderer.mjs';
import {projectBrainScene} from './brain-scene-bridge.mjs';
import {renderBrainScene3D} from './brain-scene-renderer.mjs';
import {createSelectedStockPaneLifecycle} from './zone-module-view-lifecycle.mjs';
import {requireDetachedPaneElement,replaceDetachedPaneElement} from './zone-module-pane-mount.mjs';

const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(value));
const own=(record,key)=>Object.hasOwn(record,key);
const field=(record,key)=>{
  const descriptor=Object.getOwnPropertyDescriptor(record,key);
  return descriptor?.enumerable&&own(descriptor,'value');
};
function record(value,required,optional=[]){
  return plain(value)&&required.every(key=>field(value,key))&&
    Reflect.ownKeys(value).every(key=>(required.includes(key)||optional.includes(key))&&field(value,key));
}
const fail=message=>{throw new TypeError(message);};
const freeze=Object.freeze;
const count=(rows,predicate)=>rows.filter(predicate).length;
function create(document,tag,classes,text){
  const element=document.createElement(tag);
  element.className=classes;
  if(text!==undefined)element.textContent=text;
  return element;
}
const notice=(document,text)=>create(document,'p','ps-app-notice',text);
function focusedWithin(pane,document){
  if(!('activeElement' in document))return true;
  const localRoot=typeof pane.getRootNode==='function'?pane.getRootNode():null;
  return [document.activeElement,localRoot?.activeElement].some(node=>
    node!==null&&node!==undefined&&pane.contains(node));
}

/**
 * Mount once in a connected, explicitly owned, empty root. The static start
 * may call this without data. Later a legitimate existing caller explicitly
 * binds its existing plan and passive formatter, supplies its actual already
 * composed App view, and forwards existing selection/delivery objects.
 * A selected delivery reuses the actual App result of the existing lifecycle.
 * An explicitly mapped Brain scene can use the one semantic design renderer.
 * Selection intent is a notification to the existing owner, never a new
 * selection, position, physical location or original-device route.
 */
export function mountPilotSuitePresentation(existingRoot){
  const document=existingRoot?.ownerDocument;
  if(!document||typeof document.createElement!=='function'||existingRoot.nodeType!==1||
      existingRoot.isConnected!==true||typeof existingRoot.contains!=='function'||
      typeof existingRoot.append!=='function'||existingRoot.childNodes?.length!==0)
    fail('Eine verbundene, ausdrücklich vorgesehene leere PilotSuite-Oberfläche ist erforderlich.');

  const element=create(document,'div','ps-passive-app ps-presentation-root');
  const header=create(document,'header','ps-app-header');
  header.append(create(document,'h1','','PilotSuite'));
  const status=create(document,'p','ps-app-notice ps-presentation-root__status','Keine aktuellen Daten bereitgestellt.');
  status.setAttribute('role','status');
  header.append(status);
  const shell=create(document,'div','ps-app-shell');
  const house=create(document,'section','ps-app-primary ps-presentation-root__house');
  house.setAttribute('aria-label','Hausübersicht');
  house.append(notice(document,'Hausübersicht: Daten nicht bereitgestellt.'));
  const selected=create(document,'section','ps-app-detail ps-presentation-root__selected');
  selected.setAttribute('aria-label','Ausgewählte Zone');
  selected.append(notice(document,'Keine Zone ausgewählt.'));
  const brain=create(document,'section','ps-presentation-root__brain');
  brain.setAttribute('aria-label','Brain');
  brain.append(notice(document,'Brain: Szenenbezüge nicht bereitgestellt; keine 3D-Darstellung angeschlossen.'));
  shell.append(house,selected,brain);element.append(header,shell);
  existingRoot.append(element);

  let lifecycle=null,writer=null,released=false,activeSelection=false,delivering=false,refreshing=false,hasMountedDetail=false;
  // Only the exact latest presented App object reference (not a cache or
  // separately calculated domain state). It prevents a House-only update
  // from introducing a different App context while a zone owns the view.
  let currentApp=null,formatZone=id=>id,formatMember=null,formatHouseMember=null,formatHouseEntity=null;
  // Only mounted presentation resources and the exact existing selected
  // scope. No additional App projection, selection owner or device state.
  let currentBrain=null,mountedScope=null,requestBrainSelection=null,reducedMotion=false,notifying=false;
  function invalidateBrainIntent(){if(currentBrain!==null)currentBrain.eligible=false;}
  function notifyBrainIntent(candidate,intent){
    if(released||!owns()||refreshing||delivering||notifying||requestBrainSelection===null||
        currentBrain!==candidate||!candidate.eligible||currentApp!==candidate.appView||
        candidate.renderer.status!=='rendered'||candidate.renderer.element.parentNode!==brain||
        brain.childNodes.length!==1||brain.childNodes[0]!==candidate.renderer.element)return;
    const member=intent?.kind==='member';
    if(!(member||intent?.kind==='zone')||
        !record(intent,['kind','scope','shape_id',...(member?['member_id']:[])]))return;
    // The existing renderer supplies the actual scene scope object. Do not
    // manufacture a scope or resolve membership by display name or location.
    const zone=candidate.renderer.scene.zones.find(z=>z.scope===intent.scope&&
      z.geometry_status==='supplied'&&z.geometry.shape_id===intent.shape_id);
    if(!zone||(member&&!zone.placements.some(p=>p.member_id===intent.member_id&&
      p.position_status==='supplied'&&p.position!==null)))return;
    notifying=true;
    try{requestBrainSelection(intent);}finally{notifying=false;}
  }
  function owns(){
    return existingRoot.isConnected===true&&element.parentNode===existingRoot&&
      existingRoot.childNodes.length===1&&existingRoot.childNodes[0]===element&&
      header.parentNode===element&&status.parentNode===header&&shell.parentNode===element&&
      house.parentNode===shell&&selected.parentNode===shell&&brain.parentNode===shell&&
      element.isConnected===true&&house.ownerDocument===document&&selected.ownerDocument===document&&
      brain.ownerDocument===document&&typeof house.replaceChildren==='function'&&
      typeof brain.replaceChildren==='function';
  }
  function live(){if(released||!owns())fail('PilotSuite-Anzeige hat keinen aktiven vorgesehenen DOM-Bezug.');}
  function ready(){live();return lifecycle!==null;}
  function busy(){if(delivering||refreshing)fail('PilotSuite-Anzeige wird bereits aktualisiert.');}
  const held=reason=>freeze({status:'held',reason});
  const waiting=()=>held('PRESENTATION_INPUT_NOT_BOUND');
  function bindPresentationInputs(options){
    live();busy();
    if(lifecycle!==null)fail('Der vorhandene Auswahl-Lebenszyklus ist bereits gebunden.');
    if(!record(options,['view_id','plan','stockSnapshotText'],
       ['requestBrainSelection','reducedMotion','formatZone','formatMember','formatHouseMember','formatHouseEntity'])||
       typeof options.plan!=='function'||typeof options.stockSnapshotText!=='function'||
       (own(options,'requestBrainSelection')&&typeof options.requestBrainSelection!=='function')||
       (own(options,'formatMember')&&typeof options.formatMember!=='function')||
       (own(options,'formatHouseMember')&&typeof options.formatHouseMember!=='function')||
       (own(options,'formatHouseEntity')&&(!own(options,'formatHouseMember')||typeof options.formatHouseEntity!=='function'))||
       (own(options,'formatZone')&&typeof options.formatZone!=='function')||
       (own(options,'reducedMotion')&&typeof options.reducedMotion!=='boolean'))
      fail('Vorhandener Ansichtsbezug, Layoutplan und Meldewert-Formatter sind erforderlich.');
    // One existing owner and existing pane. This call does not select/fetch.
    lifecycle=createSelectedStockPaneLifecycle(element,selected,{
      view_id:options.view_id,plan:options.plan,stockSnapshotText:options.stockSnapshotText});
    writer=options.stockSnapshotText;
    if(own(options,"formatZone"))formatZone=options.formatZone;
    if(own(options,'formatMember'))formatMember=options.formatMember;
    if(own(options,'formatHouseMember'))formatHouseMember=options.formatHouseMember;
    if(own(options,'formatHouseEntity'))formatHouseEntity=options.formatHouseEntity;
    requestBrainSelection=own(options,'requestBrainSelection')?options.requestBrainSelection:null;
    reducedMotion=own(options,'reducedMotion')?options.reducedMotion:false;
    status.textContent='Anzeige vorbereitet; aktuelle Daten noch nicht bereitgestellt.';
    return freeze({status:'bound'});
  }

  function overviewElements(appView,brainLayout){
    let h,scene=null,b,brainCandidate=null,brainRenderAttempted=false,house_status='not_supplied',brain_status='not_supplied';
    if(appView===null){
      h=notice(document,'Hausübersicht: Daten nicht bereitgestellt.');
      b=notice(document,'Brain: Szenenbezüge nicht bereitgestellt; keine 3D-Darstellung angeschlossen.');
    }else{
      try{
        h=renderHouseOverview(document,appView,{stockSnapshotText:writer,formatZone,
          ...(formatHouseMember?{formatHouseMember}:{}),...(formatHouseEntity?{formatHouseEntity}:{})});
        house_status='presented';
      }catch{
        // Never present a stale old overview as the current snapshot.
        h=notice(document,'Hausübersicht: bereitgestellte Daten konnten nicht dargestellt werden.');
        house_status='held';
      }
      try{
        scene=projectBrainScene(appView,brainLayout);
        const geometries=count(scene.zones,zone=>zone.geometry_status==='supplied');
        const placements=scene.zones.reduce((sum,zone)=>sum+count(zone.placements,member=>member.position_status==='supplied'),0);
        b=notice(document,'Brain: '+scene.zones.length+' bereitgestellte Zonen, '+scene.members.length+
          ' eindeutige Mitglieder, '+geometries+' Geometrieangaben, '+placements+
          ' Positionsangaben. Keine 3D-Darstellung angeschlossen.');
        brain_status='projected';
      }catch{
        b=notice(document,'Brain: bereitgestellte Szenenbezüge konnten nicht zugeordnet werden; keine 3D-Darstellung angeschlossen.');
        brain_status='held';scene=null;
      }
      if(scene!==null&&(document.documentElement?.dataset?.brainAtlas==='anatomy-v1'||scene.zones.some(zone=>zone.geometry_status!=='not_supplied'))){
        brainRenderAttempted=true;
        try{
          const candidate={appView,renderer:null,eligible:false};
          const renderer=renderBrainScene3D(document,scene,{
            selectedScope:mountedScope,
            onIntent:requestBrainSelection===null?null:intent=>notifyBrainIntent(candidate,intent),
            reducedMotion,formatZone,formatMember});
          candidate.renderer=renderer;brainCandidate=candidate;
          b=renderer.element;
        }catch{
          // A rendering failure does not invalidate the actual scene facts.
          b=notice(document,'Brain: Szenenbezüge bereitgestellt; räumliche Designansicht konnte nicht dargestellt werden.');
        }
      }
    }
    return {h,b,scene,house_status,brain_status,brainCandidate,brainRenderAttempted};
  }
  // A deliberately inactive selection does not remove its prior detail.
  // Retain that explicit presentation fact across a later overview update.
  function overviewStatus(text){
    status.textContent=text+(!activeSelection&&hasMountedDetail?
      ' Detailansicht: bisheriger Stand, keine aktuelle Zonenauswahl.':'');
  }
  function focusHeld(appView){
    overviewStatus('Haus-/Brain-Ansicht: bisheriger Stand. Aktualisierung wartet, solange ein bisheriges Element fokussiert ist.');
    return freeze({status:'held',reason:'OVERVIEW_FOCUS_HELD',appView,
      house_status:'previous_focus_held',brain_status:'previous_focus_held',brainScene:null});
  }
  function presentPair(appView,brainLayout){
    // Avoid removing the currently focused old overview/Brain element or
    // carrying its snapshot forward as though it were current.
    // Any new presentation attempt invalidates intent from the old scene,
    // even if focus requires that its old DOM stay visible.
    invalidateBrainIntent();
    if(focusedWithin(house,document)||focusedWithin(brain,document))return focusHeld(appView);
    refreshing=true;
    let data;
    try{
      data=overviewElements(appView,brainLayout);
      live();
      if(focusedWithin(house,document)||focusedWithin(brain,document))return focusHeld(appView);
      if(data.house_status==='held'&&data.brain_status==='held'){
        overviewStatus('Keine neue Haus-/Brain-Ansicht darstellbar. Bisherige Anzeige bleibt erhalten.');
        return freeze({status:'held',reason:'OVERVIEW_NOT_PRESENTABLE',appView,
          house_status:'held',brain_status:'held',brainScene:null});
      }
      requireDetachedPaneElement(house,document,data.h);
      requireDetachedPaneElement(brain,document,data.b);
      replaceDetachedPaneElement(house,document,data.h);
      replaceDetachedPaneElement(brain,document,data.b);
      const oldBrain=currentBrain;
      currentBrain=data.brainCandidate;
      if(currentBrain!==null)currentBrain.eligible=true;
      oldBrain?.renderer.dispose();
      const visual=currentBrain===null?(data.brainRenderAttempted?'held':null):currentBrain.renderer.status;
      const full=data.house_status==='presented'&&data.brain_status==='projected'&&visual!=='held';
      overviewStatus(full&&document.documentElement?.dataset?.brainAtlas==='anatomy-v1'?
        'Wähle eine Region im Brain oder öffne unten die Geräte und Regeln der Zone.':
        appView===null?'Keine aktuellen Daten bereitgestellt.':
        full?(visual===null?'Bereitgestellte Ansicht dargestellt; keine tatsächliche 3D-Darstellung.':
          'Bereitgestellte Ansicht dargestellt; Status der räumlichen Designansicht siehe Brain.'):
          'Bereitgestellte Ansicht nur teilweise darstellbar. Fehlende Angaben bleiben erkennbar.');
      const any=data.house_status==='presented'||data.brain_status==='projected';
      return freeze({status:full?'presented':appView===null?'not_supplied':any?'partial':'held',
        appView,house_status:data.house_status,brain_status:data.brain_status,brainScene:data.scene,
        ...(visual===null?{}:{brain_render_status:visual})});
    }finally{
      try{
        if(data?.brainCandidate&&data.brainCandidate!==currentBrain)data.brainCandidate.renderer.dispose();
      }finally{refreshing=false;}
    }
  }
  function presentOverview(input){
    if(!ready())return waiting();
    busy();
    if(!record(input,['appView'],['brainLayout']))fail('Eine ausdrücklich bereitgestellte App-Ansicht ist erforderlich.');
    if(activeSelection&&(currentApp===null||input.appView!==currentApp))return held('SELECTED_VIEW_OWNS_APP_CONTEXT');
    const outcome=presentPair(input.appView,own(input,'brainLayout')?input.brainLayout:null);
    // Initial/inactive explicit presentation can set its current context.
    // Keep an invalid or focus-held candidate from being a new valid input.
    if(outcome.status==='presented'||outcome.status==='partial'||outcome.status==='not_supplied')
      currentApp=input.appView;
    return outcome;
  }
  function select(selection){
    if(!ready())return waiting();
    if(refreshing)fail('PilotSuite-Anzeige wird bereits aktualisiert.');
    // Reentrant selection during a selected delivery is checked by the
    // existing lifecycle, including its original interruption semantics.
    const outcome=lifecycle.select(selection);
    if(outcome.status==='selected'){
      invalidateBrainIntent();activeSelection=true;currentApp=null;mountedScope=null;
      status.textContent='Auswahl wartet auf passende aktuelle Daten; bisherige Anzeige bleibt erhalten.';
    }else if(outcome.status==='inactive'){
      invalidateBrainIntent();activeSelection=false;currentApp=null;mountedScope=null;
      status.textContent='Keine aktuelle Zonenauswahl; etwaige Detailansicht zeigt den bisherigen Stand.';
    }
    return outcome;
  }
  function deliver(input){
    if(!ready())return waiting();
    if(refreshing)fail('PilotSuite-Anzeige wird bereits aktualisiert.');
    if(!record(input,['delivery'],['brainLayout']))fail('Eine ausdrücklich bereitgestellte Auswahl-Lieferung ist erforderlich.');
    // Let the already existing lifecycle handle/interrupt a reentrant delivery.
    if(delivering)return lifecycle.deliver(input.delivery);
    delivering=true;
    try{
      const outcome=lifecycle.deliver(input.delivery);
      if(outcome.status!=='mounted'){
        if(outcome.status==='held')status.textContent='Auswahl-Lieferung nicht übernommen; bisherige Anzeige bleibt erhalten.';
        return outcome;
      }
      // Only the actual returned App object, never a reconstructed parallel
      // projection or an independently chosen zone. One existing compose.
      hasMountedDetail=true;
      currentApp=outcome.result.appView;
      mountedScope=outcome.result.assembly.preview.scope;
      const presentation=presentPair(currentApp,own(input,'brainLayout')?input.brainLayout:null);
      return freeze({...outcome,presentation});
    }finally{delivering=false;}
  }
  function release(){
    live();busy();
    const outcome=lifecycle?.release()??freeze({status:'released'});
    released=true;invalidateBrainIntent();
    currentBrain?.renderer.dispose();currentBrain=null;mountedScope=null;
    status.textContent='Anzeige nicht mehr an einen aktiven Auswahl-Lebenszyklus gebunden; bisheriger Stand.';
    // The existing caller owns removal or replacement. Never clear or focus.
    return outcome;
  }
  return freeze({element,bindPresentationInputs,presentOverview,select,deliver,release});
}
