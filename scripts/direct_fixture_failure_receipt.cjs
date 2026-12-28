// Strict synthetic fixture failure receipt. Never emits exception messages,
// stack text, URLs, credentials, IDs, state, or arbitrary context values.
'use strict';
const path=require('node:path'),fs=require('node:fs');
const STAGES=new Set(["afterrun-compare","afterrun-configured","audit","stock-main-role-revoke","stock-media-zone","stock-main-media-action","stock-main-media-original","stock-main-media-return","direct-app-cockpit","direct-auth-module-failure","direct-auth-module-return","direct-styx-chooser","direct-styx-selected","existing-recorder-route","journey-back-brain","journey-back-rules","journey-brain","journey-close","journey-condition-back-zone","journey-condition-close","journey-condition-list","journey-condition-original","journey-condition-read","journey-crosslink-back-scenes","journey-crosslink-back-zone","journey-crosslink-scenes","journey-crosslink-select","journey-crosslink-zone","journey-original","journey-original-repeat","journey-rules","journey-rules-crosslink-back-rules","journey-rules-crosslink-back-zone","journey-rules-crosslink-rules","journey-rules-crosslink-zone","journey-scenes","journey-select","m5-current","m5-natural-end","m5-reported-context","m5-rule","m5-trace","m5-trigger","m5-zone","observation","observation-app-audit","observation-core-audit","one-stock-owner-login","original-stock-entity-primary","outer","setup","stock-main-","stock-main-audit","stock-main-brain-initial-b","stock-main-brain-original","stock-main-brain-overview","stock-main-brain-return-overview","stock-main-brain-zone-a","stock-main-cleanup","stock-main-climate-original","stock-main-climate-plus","stock-main-current-mini","stock-main-editor-close","stock-main-editor-open","stock-main-editor-original","stock-main-editor-return","stock-main-fan-availability","stock-main-fan-original","stock-main-fan-speed","stock-main-light","stock-main-mini-a","stock-main-mini-b-after-a","stock-main-mini-before-initial-b","stock-main-mini-full-a","stock-main-mini-return-a","stock-main-original","stock-main-return","stock-main-rules","stock-main-scenes","stock-main-selection","stock-main-vacuum-preflight","stock-main-vacuum-core-start","stock-main-vacuum-core-receive","stock-main-vacuum-core-receipt","stock-main-vacuum-app-start","stock-main-vacuum-app-receive","stock-main-vacuum-browser-launch","stock-main-vacuum-original","stock-main-vacuum-return","stock-main-vacuum-start","stock-main-zone-label-close","stock-main-zone-label-editor","stock-main-zone-label-original","stock-main-zone-label-return","stock-main-zone-label-save","stock-main-zone-label-settings","stock-main-zones","stock-sidebar"]);
// Only these eight real synthetic Hue stages. Their labels are descriptive
// failure telemetry, never route or device authority. Mode/width are internal
// fixture context and are not emitted.
const HUE_STAGES_BY_MODE=Object.freeze({
 '--scene-hue-activate':Object.freeze(['scene-hue-config','scene-hue-start','scene-hue-return-rules']),
 '--scene-hue-aftercheck':Object.freeze(['scene-hue-config','scene-hue-start','scene-hue-aftercheck','scene-hue-return-rules']),
 '--scene-hue-aftercheck-stale':Object.freeze(['scene-hue-config','scene-hue-start','scene-hue-aftercheck','scene-hue-aftercheck-stale-return']),
 '--scene-hue-aftercheck-malformed':Object.freeze(['scene-hue-config','scene-hue-start','scene-hue-aftercheck','scene-hue-return-rules']),
 '--scene-hue-aftercheck-revoked':Object.freeze(['scene-hue-config','scene-hue-start','scene-hue-aftercheck']),
 '--hue-original-device':Object.freeze(['stock-main-hue-device-original','stock-main-hue-device-page','stock-main-hue-device-return'])
});
const HUE_STAGES=new Set(Object.values(HUE_STAGES_BY_MODE).flat());
for(const stage of HUE_STAGES)STAGES.add(stage);
// Local Playwright console events from the exact selected synthetic trace
// gesture. The ticket is a private ephemeral fixture correlation tag; never
// return or print it. Only a fixed last-observed label can reach telemetry.
const M5_OBSERVER_PREFIX='PSQA_M5_OBSERVER_V3:';
const M5_OBSERVER_EVENTS=new Set(['m5-trace-observer-capture-only','m5-trace-observer-pending','m5-trace-observer-historical-only',
 'm5-trace-observer-unconfirmed','m5-trace-observer-effect-present','m5-trace-observer-effect-retired',
 'm5-trace-observer-surface-retired','m5-trace-observer-other','m5-trace-observer-setup-failed',
 'm5-trace-observer-capture-failed','m5-trace-observer-overflow']);
const M5_OBSERVER_SUBSTEPS=new Set([...M5_OBSERVER_EVENTS,'m5-trace-observer-none','m5-trace-observer-invalid']);
function m5ObserverLedger(ticket){
 if(typeof ticket!=='string'||!/^[a-f0-9]{32}$/.test(ticket))throw Error('Invalid synthetic trace correlation');
 const prefix=M5_OBSERVER_PREFIX+ticket+':';
 let count=0,last='m5-trace-observer-none',terminal=false,invalid=false;
 const reject=()=>{invalid=true;last='m5-trace-observer-invalid';return false;};
 return Object.freeze({accept(text){
  // Stock/browser console message text is untrusted. Do not copy it, and
  // unrelated messages (including a different ticket) cannot become proof.
  if(typeof text!=='string'||!text.startsWith(prefix))return false;
  if(invalid)return false;
  if(text.length>160)return reject();
  const match=/^([1-9]):(m5-trace-observer-[a-z-]+)$/.exec(text.slice(prefix.length));
  if(!match||terminal||Number(match[1])!==count+1||!M5_OBSERVER_EVENTS.has(match[2])||
    (Number(match[1])===9)!==(match[2]==='m5-trace-observer-overflow')||match[2]===last||
    (count===0?!['m5-trace-observer-capture-only','m5-trace-observer-setup-failed','m5-trace-observer-capture-failed'].includes(match[2]):
     ['m5-trace-observer-capture-only','m5-trace-observer-setup-failed'].includes(match[2])))return reject();
  count++;last=match[2];terminal=['m5-trace-observer-setup-failed','m5-trace-observer-capture-failed','m5-trace-observer-overflow'].includes(last);
  return true;
 },outcome:()=>last});
}
// Separate one-shot, fixture-local browser phase observations. Neither
// stock command consumption nor browser resource timing proves that the
// selected read promise or dynamic import settled. Never emit raw IDs/URLs.
const M5_BROWSER_PHASE_PREFIX='PSQA_M5_PHASE_V1:';
const M5_PENDING_PHASE_SUBSTEPS=new Set(['m5-trace-browser-client-unobserved','m5-trace-browser-client-retired',
 'm5-trace-browser-command-present-at-read','m5-trace-browser-consumed-resource-unobserved',
 'm5-trace-browser-consumed-resource-observed','m5-trace-browser-pending-button-enabled','m5-trace-browser-phase-invalid']);
function m5BrowserPhaseLedger(ticket){
 if(typeof ticket!=='string'||!/^[a-f0-9]{32}$/.test(ticket))throw Error('Invalid synthetic trace phase correlation');
 const prefix=M5_BROWSER_PHASE_PREFIX+ticket+':';
 let client='unobserved',resource='unobserved',button='unobserved',invalid=false,count=0;
 const reject=()=>{invalid=true;return false;};
 return Object.freeze({accept(text){
  if(typeof text!=='string'||!text.startsWith(prefix)||invalid)return false;
  if(text.length>100||count>=6)return reject();
  const event=text.slice(prefix.length);
  if(event==='client-armed'&&client==='unobserved')client='armed';
  else if(['client-unavailable','client-retired','client-present','client-consumed'].includes(event)&&
   (client==='armed'||client==='unobserved'&&event==='client-unavailable'))client=event.slice(7);
  else if(['resource-observed','resource-unavailable'].includes(event)&&resource==='unobserved')resource=event.slice(9);
  else if(event==='button-disabled'&&button==='unobserved')button='disabled';
  else if(event==='button-enabled'&&(button==='unobserved'||button==='disabled'))button='enabled';
  else return reject();
  count++;return true;
 },outcome:()=>Object.freeze({client,resource,button,invalid})});
}
function m5PendingPhaseSubstep(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==4||
  !['client','resource','button','invalid'].every(k=>Object.hasOwn(value,k))||
  !['unobserved','armed','unavailable','retired','present','consumed'].includes(value.client)||
  !['unobserved','observed','unavailable'].includes(value.resource)||
  !['unobserved','disabled','enabled'].includes(value.button)||typeof value.invalid!=='boolean'||value.invalid)
  return 'm5-trace-browser-phase-invalid';
 if(value.button==='enabled')return 'm5-trace-browser-pending-button-enabled';
 if(value.client==='retired')return 'm5-trace-browser-client-retired';
 if(value.client==='present')return 'm5-trace-browser-command-present-at-read';
 if(value.client==='consumed')return value.resource==='observed'?'m5-trace-browser-consumed-resource-observed':'m5-trace-browser-consumed-resource-unobserved';
 return 'm5-trace-browser-client-unobserved';
}
const M5_TRACE_SUBSTEPS=new Set(["m5-trace-denied","m5-trace-owner-proof","m5-trace-wire-missing","m5-trace-reply-missing","m5-trace-module-missing","m5-trace-module-pending","m5-trace-probe-unavailable","m5-trace-probe-input","m5-trace-probe-setup","m5-trace-probe-evaluation","m5-trace-probe-timeout","m5-trace-probe-shape","m5-trace-probe-capture","m5-trace-probe-classifier","m5-trace-surface-retired","m5-trace-effect-retired","m5-trace-effect-present","m5-trace-historical-only","m5-trace-unconfirmed","m5-trace-pending","m5-trace-other",...M5_OBSERVER_SUBSTEPS,...M5_PENDING_PHASE_SUBSTEPS]);
// Finite first actual denial in the stock rule/scene Original test. The
// closed categories do not grant any request or waive the denied[] assertion.
// V9 both failed Originals witnessed frame-other. Separate only closed
// stock bootstrap command classes and packet relation from that old bucket.
// These exact command names are already recognized by the fixture or pinned
// stock frontend; none are admitted here, no raw argument is reflected.
const EDITOR_ORIGINAL_BOOTSTRAP_KINDS=Object.freeze({
 'supported_features':'supported-features','get_config':'get-config','get_services':'get-services','get_states':'get-states','get_panels':'get-panels',
 'frontend/get_themes':'frontend-themes','frontend/get_user_data':'frontend-user-data','frontend/get_system_data':'frontend-system-data',
 'frontend/subscribe_user_data':'frontend-user-subscribe','frontend/subscribe_system_data':'frontend-system-subscribe',
 'persistent_notification/subscribe':'notification-subscribe','repairs/list_issues':'repairs-list',
 'config/entity_registry/list':'entity-list','config/entity_registry/list_for_display':'entity-list-display','config/device_registry/list':'device-list',
 'config/area_registry/list':'area-list','config/floor_registry/list':'floor-list','config/label_registry/list':'label-list',
 'supervisor/ingress/info':'ingress-info','supervisor/ingress/session':'ingress-session','supervisor/ingress/validate_session':'ingress-validate','supervisor/api':'supervisor-api'
});
// Closed translation category tokens from stock frontend20261125.7 data/translation.ts.
const EDITOR_ORIGINAL_TRANSLATION_KINDS=Object.freeze({'title':'title','state':'state','entity':'entity','entity_component':'entity-component','exceptions':'exceptions','config':'config','config_subentries':'config-subentries','config_panel':'config-panel','options':'options','device_automation':'device-automation','mfa_setup':'mfa-setup','system_health':'system-health','application_credentials':'application-credentials','issues':'issues','preview_features':'preview-features','selector':'selector','services':'services','triggers':'triggers','conditions':'conditions','integration_category':'integration-category'});
const EDITOR_ORIGINAL_FRAME_KINDS=new Set(['registry-repeat-id','registry-repeat','registry-selected','registry-other','actor','history','recorder','trace','related','subscription','service','ping','other',
 ...Object.values(EDITOR_ORIGINAL_BOOTSTRAP_KINDS),...Object.values(EDITOR_ORIGINAL_TRANSLATION_KINDS).map(x=>'translations-'+x),'translations-other',
 'batch','packet-invalid','type-invalid','other-id-invalid','other-id-duplicate','other-selected-entity','other-foreign-entity','other-entity-shape','other-selected-entities','other-foreign-entities','other-entities-shape','other-no-entity']);
const EDITOR_ORIGINAL_SUBSTEPS=new Set([...Array.from(EDITOR_ORIGINAL_FRAME_KINDS,k=>'editor-original-frame-'+k),
 'editor-original-result','editor-original-owner','editor-original-socket','editor-original-actor-response','editor-original-actor-failed','editor-original-http','editor-original-asset','editor-original-other']);
function editorOriginalFrameKind({command,exactRegistry,priorOriginal,duplicate,packet,selectedEntity}={}){
 if(command==='config/entity_registry/get')return exactRegistry===true?(duplicate===true?'registry-repeat-id':priorOriginal===true?'registry-repeat':'registry-selected'):'registry-other';
 if(command==='auth/current_user'||command==='auth')return 'actor';
 if(['history/stream','history/history_during_period'].includes(command))return 'history';
 if(['recorder/info','recorder/get_statistics_metadata','recorder/statistics_during_period'].includes(command))return 'recorder';
 if(['trace/list','trace/get','automation/config'].includes(command))return 'trace';
 if(command==='search/related')return 'related';
 if(['subscribe_events','subscribe_entities','unsubscribe_events'].includes(command))return 'subscription';
 if(command==='call_service')return 'service';
 if(command==='ping')return 'ping';
 const value=key=>packet&&typeof packet==='object'&&!Array.isArray(packet)?Object.getOwnPropertyDescriptor(packet,key)?.value:undefined;
 if(command==='frontend/get_translations'){
  const category=value('category');return 'translations-'+(typeof category==='string'&&Object.hasOwn(EDITOR_ORIGINAL_TRANSLATION_KINDS,category)?EDITOR_ORIGINAL_TRANSLATION_KINDS[category]:'other');
 }
 if(typeof command==='string'&&Object.hasOwn(EDITOR_ORIGINAL_BOOTSTRAP_KINDS,command))return EDITOR_ORIGINAL_BOOTSTRAP_KINDS[command];
 // Unknown request shape: no type string, IDs, entity names or raw payload
 // cross the receipt boundary. A selected entity relation is only equality.
 if(packet===undefined)return 'other';
 if(Array.isArray(packet))return 'batch';
 if(!packet||typeof packet!=='object')return 'packet-invalid';
 if(typeof command!=='string'||!command)return 'type-invalid';
 const id=value('id');if(!Number.isSafeInteger(id)||id<=0)return 'other-id-invalid';
 if(duplicate===true)return 'other-id-duplicate';
 if(Object.hasOwn(packet,'entity_id')){
  const entity=value('entity_id');return typeof entity!=='string'||!entity?'other-entity-shape':typeof selectedEntity==='string'&&entity===selectedEntity?'other-selected-entity':'other-foreign-entity';
 }
 if(Object.hasOwn(packet,'entity_ids')){
  const entities=value('entity_ids');if(!Array.isArray(entities)||entities.length!==1||typeof Object.getOwnPropertyDescriptor(entities,'0')?.value!=='string')return 'other-entities-shape';
  return typeof selectedEntity==='string'&&Object.getOwnPropertyDescriptor(entities,'0')?.value===selectedEntity?'other-selected-entities':'other-foreign-entities';
 }
 return 'other-no-entity';
}
function editorOriginalDenialSubstep(first,frameKind,httpReason){
 if(first==='frame')return 'editor-original-frame-'+(EDITOR_ORIGINAL_FRAME_KINDS.has(frameKind)?frameKind:'other');
 if(first==='result'||first==='owner'||first==='socket')return 'editor-original-'+first;
 if(first==='actor response')return 'editor-original-actor-response';
 if(first==='actor failed')return 'editor-original-actor-failed';
 if(httpReason==='asset'||['upstream','rules failed','current Mini asset terminal','current Mini retired body','current Mini asset body'].includes(first))return 'editor-original-asset';
 if(HTTP_REASONS.has(httpReason)||['origin','outside','http','document','proxy','fulfill'].includes(first))return 'editor-original-http';
 return 'editor-original-other';
}
// B configured-rule Original: only the first actual denied packet, or the
// individual terms of the exact old wait. No packet/state/ID is emitted.
// A post-timeout snapshot is diagnostic only, never a PASS.
const CONDITION_ORIGINAL_TERMS=Object.freeze(['host','modal','modal-entity','entry-entity','entry-registry','entry-unique','state-id','state-current','state-last-triggered','actor','admin']);
const CONDITION_ORIGINAL_SUBSTEPS=new Set([...Array.from(EDITOR_ORIGINAL_SUBSTEPS,k=>k.replace(/^editor-original-/,'condition-original-')),
 ...CONDITION_ORIGINAL_TERMS.map(k=>'condition-original-'+k),'condition-original-proof','condition-original-wire-missing','condition-original-reply-missing',
 'condition-original-probe-unavailable','condition-original-probe-shape','condition-original-settled-after-timeout']);
function conditionOriginalSubstep({first=null,frameKind=null,httpReason=null,proof,wires,replies,snapshot}={}){
 if(first!==null)return editorOriginalDenialSubstep(first,frameKind,httpReason).replace(/^editor-original-/,'condition-original-');
 if(typeof proof!=='boolean'||![wires,replies].every(x=>Number.isSafeInteger(x)&&x>=0&&x<=3)||replies>wires)return 'condition-original-probe-shape';
 if(!proof)return 'condition-original-proof';
 if(wires!==3)return 'condition-original-wire-missing';
 if(replies!==3)return 'condition-original-reply-missing';
 if(snapshot===null)return 'condition-original-probe-unavailable';
 if(!snapshot||typeof snapshot!=='object'||Array.isArray(snapshot)||Object.keys(snapshot).length!==CONDITION_ORIGINAL_TERMS.length||
  !CONDITION_ORIGINAL_TERMS.every(k=>typeof Object.getOwnPropertyDescriptor(snapshot,k)?.value==='boolean'))return 'condition-original-probe-shape';
 const firstFailed=CONDITION_ORIGINAL_TERMS.find(k=>Object.getOwnPropertyDescriptor(snapshot,k).value===false);
 return firstFailed?'condition-original-'+firstFailed:'condition-original-settled-after-timeout';
}
const AFTERRUN_PRECLICK_SUBSTEPS=new Set(['afterrun-preclick-unavailable','afterrun-preclick-not-current','afterrun-preclick-not-visible',
 'afterrun-preclick-disabled','afterrun-preclick-offscreen','afterrun-preclick-other-hit','afterrun-preclick-hit-target']);
const AFTERRUN_SUBSTEPS=new Set([...AFTERRUN_PRECLICK_SUBSTEPS,'afterrun-click-returned','afterrun-action-wire-observed','afterrun-action-reply-observed',
 'afterrun-report-await','afterrun-report-denied','afterrun-report-owner-unconfirmed','afterrun-report-wire-not-observed',
 'afterrun-report-reply-not-observed','afterrun-report-reply-observed','afterrun-report-visible']);
function afterrunFailureSubstep(substep,{denied,owner,wires,replies}={}){
 if(!AFTERRUN_SUBSTEPS.has(substep))return null;
 if(![denied,owner].every(v=>typeof v==='boolean')||![2,3].includes(wires)||![2,3].includes(replies)||replies>wires)return substep;
 // A genuine wire/reply can be observed before Playwright's click promise
 // returns. This does not imply a rendered report or successful terminal.
 if(AFTERRUN_PRECLICK_SUBSTEPS.has(substep)&&wires===3)return replies===3?'afterrun-action-reply-observed':'afterrun-action-wire-observed';
 if(substep!=='afterrun-report-await')return substep;
 return denied?'afterrun-report-denied':!owner?'afterrun-report-owner-unconfirmed':wires!==3?'afterrun-report-wire-not-observed':
  replies!==3?'afterrun-report-reply-not-observed':'afterrun-report-reply-observed';
}
// Label Original Settings: failure-only transport/DOM classification. No
// command, registry data, identifier or private DOM values cross the receipt.
const LABEL_SETTINGS_TERMS=Object.freeze(['owner','modal','picker','value-keep','context-labels','chip-attached','chip-identity','chip-visible']);
const LABEL_SETTINGS_KINDS=Object.freeze(['list','watch']);
const LABEL_SETTINGS_STATES=Object.freeze(['missing','captured','forwarded','acknowledged','delivered']);
// The first actually rejected packet may have preceded Settings. Reuse the
// existing finite stock frame kinds, adding only closed label list/watch
// shape/count/duplicate diagnostics. Nothing here changes admission.
const LABEL_SETTINGS_FRAME_PHASES=Object.freeze(['original','settings']);
const LABEL_SETTINGS_FRAME_KINDS=new Set([...EDITOR_ORIGINAL_FRAME_KINDS,
 ...LABEL_SETTINGS_KINDS.flatMap(k=>['malformed','duplicate-id','count','denied'].map(v=>k+'-'+v))]);
const LABEL_SETTINGS_FRAME_SUBSTEPS=new Set(LABEL_SETTINGS_FRAME_PHASES.flatMap(p=>[...LABEL_SETTINGS_FRAME_KINDS].map(k=>'label-settings-'+p+'-frame-'+k)));
function labelSettingsFirstFrameWitness({phase,labelKind=null,exactLabel=false,duplicate=false,priorCount=0,frameKind=null}={}){
 if(!LABEL_SETTINGS_FRAME_PHASES.includes(phase)||!(labelKind===null||LABEL_SETTINGS_KINDS.includes(labelKind))||
  typeof exactLabel!=='boolean'||typeof duplicate!=='boolean'||!Number.isSafeInteger(priorCount)||priorCount<0||priorCount>16)return null;
 if(labelKind===null){if(exactLabel||priorCount!==0||!EDITOR_ORIGINAL_FRAME_KINDS.has(frameKind))return null;}
 else {if(frameKind!==null)return null;frameKind=labelKind+'-'+(!exactLabel?'malformed':duplicate?'duplicate-id':priorCount?'count':'denied');}
 return 'label-settings-'+phase+'-frame-'+frameKind;
}
const LABEL_SETTINGS_SUBSTEPS=new Set([...LABEL_SETTINGS_FRAME_SUBSTEPS,
 ...LABEL_SETTINGS_TERMS.map(k=>'label-settings-'+k),
 ...LABEL_SETTINGS_KINDS.flatMap(k=>['frame','owner','result'].map(v=>'label-settings-'+k+'-denied-'+v)),
 ...LABEL_SETTINGS_KINDS.flatMap(k=>LABEL_SETTINGS_STATES.slice(0,-1).map(v=>'label-settings-'+k+'-'+v)),
 ...['frame','owner','result','socket','other'].map(k=>'label-settings-denied-'+k),
 'label-settings-proof','label-settings-probe-unavailable','label-settings-probe-shape','label-settings-settled-after-timeout']);
function labelSettingsSubstep({first=null,contextDenial=null,frameWitness=null,proof,list,watch,snapshot}={}){
 const fail='label-settings-probe-shape';
 if(typeof proof!=='boolean'||![list,watch].every(v=>LABEL_SETTINGS_STATES.includes(v)))return fail;
 if(contextDenial!==null){
  if(typeof contextDenial!=='string'||!LABEL_SETTINGS_KINDS.some(k=>['frame','owner','result'].some(v=>contextDenial===k+'-'+v))||
   first!==contextDenial.split('-')[1])return fail;
  if(frameWitness!==null&&(first!=='frame'||!LABEL_SETTINGS_FRAME_SUBSTEPS.has(frameWitness)||
   !frameWitness.startsWith('label-settings-settings-frame-'+contextDenial.split('-')[0]+'-')))return fail;
  return frameWitness??'label-settings-'+contextDenial.replace('-','-denied-');
 }
 if(frameWitness!==null)return first==='frame'&&LABEL_SETTINGS_FRAME_SUBSTEPS.has(frameWitness)?frameWitness:fail;
 if(first!==null)return 'label-settings-denied-'+(['frame','owner','result','socket'].includes(first)?first:'other');
 if(!proof)return 'label-settings-proof';
 if(list!=='delivered')return 'label-settings-list-'+list;
 if(watch!=='delivered')return 'label-settings-watch-'+watch;
 if(snapshot===null)return 'label-settings-probe-unavailable';
 if(!snapshot||typeof snapshot!=='object'||Array.isArray(snapshot)||Object.keys(snapshot).length!==LABEL_SETTINGS_TERMS.length||
  !LABEL_SETTINGS_TERMS.every(k=>typeof Object.getOwnPropertyDescriptor(snapshot,k)?.value==='boolean'))return fail;
 const firstFailed=LABEL_SETTINGS_TERMS.find(k=>Object.getOwnPropertyDescriptor(snapshot,k).value===false);
 return firstFailed?'label-settings-'+firstFailed:'label-settings-settled-after-timeout';
}
const SUBSTEPS=new Set(["detail-owner","focus-before-frame","focus-frame","focus-identity","focus-reset","hit-choice","member-click","member-focus","member-heading","member-reveal","member-values","member-visible","open-zone-a","partial-no-anatomy","selected-draw","selected-fit","selected-frame","selected-identity","selected-reset","selected-wheel","zone-heading","zone-history","zone-history-depth","zone-level","zone-no-path","zone-owner",...M5_TRACE_SUBSTEPS,...EDITOR_ORIGINAL_SUBSTEPS,...CONDITION_ORIGINAL_SUBSTEPS,...AFTERRUN_SUBSTEPS,...LABEL_SETTINGS_SUBSTEPS]);
const CLASSES=new Set(['Error','AssertionError','TimeoutError','TypeError','ReferenceError','RangeError','SyntaxError','AbortError','AggregateError','EvalError','URIError']);
const PHASES=new Set(['body','cleanup','outer']);
const FRAME_REASONS=new Set(['frame-record','draw-count','canvas-lifetime','stage-roster','paintability','dimensions','frame-size','frame-retired','pose-or-final-frame','exception']);
const POSE_REASONS=new Set(['probe-fault','pose-record','pose-basis','pose-stage','pose-scope','pose-level','pose-revision','pose-value','would-read','exception','unavailable']);
const HTTP_REASONS=new Set(['status','maintenance','attestation','asset','ingress','stock-api','other']);
const MINI_SUBSTEPS=new Set(['zone-click','selected-details','owner-check','mini-host-visible','mini-host-owner','mini-panel-visible','mini-open-button','mini-focus-button','mini-canvas-visible','mini-scroll','mini-frame','mini-fit/tint','mini-asset-audit','selection-light-open','selection-temperature-open','selection-temperature-invite','selection-temperature-audit']);
const MINI_KINDS=new Set(['slots-module','module','metadata','overview-vertices','overview-indices','overview-ranges','sensor-history-module','other']);
const MINI_REASONS=new Set(['request','frame','retired','scope','count','body-pin','body-custody']);
const MINI_PHASES=new Set(['mini','full-overview','full-zone','observation-return-mini','selection','device-return-mini']);
function miniDenial(value,hueDeviceBody=false){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==5||!MINI_KINDS.has(value.kind)||!MINI_REASONS.has(value.reason)||value.phase!==null&&!MINI_PHASES.has(value.phase)||value.count!==null&&(!Number.isSafeInteger(value.count)||value.count<0||value.count>1000)||value.limit!==null&&![1,2].includes(value.limit))return null;
 // New selection diagnostics are a closed pair for the exact local
 // sensor-history module. Never reinterpret other Mini/full asset failures.
 if((value.kind==='sensor-history-module')!==(value.phase==='selection'))return null;
 if(value.kind==='sensor-history-module'&&(value.limit!==1||value.count!==null&&![0,1].includes(value.count)))return null;
 // Device return is a completely separate physical Mini phase, with the
 // same exact immutable asset limits as the original Mini. No scene-mode,
 // other stage, cleanup, unknown kind or unbounded count can emit it.
 if(value.phase==='device-return-mini'){
  const limit=value.kind==='slots-module'||value.kind==='metadata'?2:
   ['module','overview-vertices','overview-indices','overview-ranges'].includes(value.kind)?1:null;
  if(hueDeviceBody!==true||limit===null||value.limit!==limit||
   !['retired','scope','count','body-pin','body-custody'].includes(value.reason)||
   !Number.isSafeInteger(value.count)||value.count<0||value.count>limit||
   value.reason==='count'&&value.count!==limit||value.reason==='scope'&&value.count===limit||
   ['body-pin','body-custody'].includes(value.reason)&&value.count===0)return null;
 }
 return {kind:value.kind,reason:value.reason,phase:value.phase,count:value.count,limit:value.limit};
}
const FILES=Object.freeze({'test_app_direct_stock_cockpit_browser.cjs':'COCKPIT','app_direct_brain_fixture_helpers.cjs':'BRAIN'});
const MESSAGE_CATEGORIES=Object.freeze({'fixture receipt timed out':'CHILD_RECEIPT_TIMEOUT','fixture exited':'CHILD_EXIT','Close deadline':'CLEANUP_TIMEOUT','Retired owner':'OWNER_RETIRED','Retired host':'OWNER_RETIRED','Gesture retired':'GESTURE_RETIRED','Retired effect gesture':'GESTURE_RETIRED','Retired observation gesture':'GESTURE_RETIRED','Journey Original owner retired':'OWNER_RETIRED','Climate stock action owner retired':'OWNER_RETIRED','Vacuum stock action owner retired':'OWNER_RETIRED'});
function knownLocation(stack,root=__dirname){
 if(typeof stack!=='string'||stack.length>65536)return null;
 // Skip first message line and accept only exact fixture file paths in stack frames.
 for(const row of stack.split('\n').slice(1)){
  const match=/^\s*at (?:[^\n]*? \()?([^():\r\n]+):(\d{1,5}):(\d{1,4})\)?\s*$/.exec(row);
  if(!match)continue;
  const file=match[1],line=Number(match[2]),column=Number(match[3]);
  for(const [name,id] of Object.entries(FILES)){
   if(file!==path.join(root,name))continue;
   try{const source=fs.readFileSync(path.join(root,name),'utf8').split('\n');if(line<1||line>source.length||column<1||column>source[line-1].length+1)continue;}
   catch{continue;}
   return {file:id,line,column};
  }
 }
 return null;
}
// Only finite observations of the failed synthetic M5 fixture. A note
// absent at timeout is not proof that the product never rendered it.
function m5TraceSubstep({denied,ownerProof,wires,replies,moduleRequested,moduleTerminal,dom,probe}={}){
 const legacy=probe===undefined,unavailable='m5-trace-probe-unavailable',shape=legacy?unavailable:'m5-trace-probe-shape';
 if(![denied,ownerProof,moduleRequested,moduleTerminal].every(v=>typeof v==='boolean')||
    ![wires,replies].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=3)||replies>wires||moduleTerminal&&!moduleRequested)return legacy?unavailable:'m5-trace-probe-input';
 if(denied)return 'm5-trace-denied';
 if(!ownerProof)return 'm5-trace-owner-proof';
 if(wires!==3)return 'm5-trace-wire-missing';
 if(replies!==3)return 'm5-trace-reply-missing';
 if(!moduleRequested)return 'm5-trace-module-missing';
 if(!moduleTerminal)return 'm5-trace-module-pending';
 // The sampled DOM belongs to the existing five-second note wait. Never
 // infer a transport failure or absence of an effect from a failed probe.
 if(!legacy&&probe!=='sampled')return ['setup','evaluation','timeout','capture','classifier'].includes(probe)?'m5-trace-probe-'+probe:shape;
 const keys=['current','noteSeen','notePresent','noteVisible','historical','unconfirmed','pending'];
 if(!dom||Object.keys(dom).length!==keys.length||keys.some(k=>!Object.hasOwn(dom,k)||typeof dom[k]!=='boolean'))return shape;
 if(dom.noteVisible&&(!dom.current||!dom.notePresent)||dom.notePresent&&!dom.noteSeen)return shape;
 if(dom.noteSeen&&!dom.notePresent)return 'm5-trace-effect-retired';
 if(!dom.current)return 'm5-trace-surface-retired';
 if(dom.notePresent)return 'm5-trace-effect-present';
 if(dom.historical)return 'm5-trace-historical-only';
 if(dom.unconfirmed)return 'm5-trace-unconfirmed';
 if(dom.pending)return 'm5-trace-pending';
 return 'm5-trace-other';
}
// The prior transport checks remain independent and take precedence over
// any asynchronous local observation. An event is evidence only at its read
// moment, never a proof of presence/absence at the final wait deadline.
function m5TraceObserverSubstep({observation,browserPhase,...scope}={}){
 const first=m5TraceSubstep({...scope,dom:null,probe:'timeout'});
 if(first!=='m5-trace-probe-timeout')return first;
 if(!M5_OBSERVER_SUBSTEPS.has(observation))return 'm5-trace-observer-invalid';
 return observation==='m5-trace-observer-pending'&&browserPhase!==undefined?m5PendingPhaseSubstep(browserPhase):observation;
}
function receipt(stage,error,phase,context={},root=__dirname){
 const allowed=(set,v)=>typeof v==='string'&&set.has(v)?v:null;
 const name=allowed(CLASSES,error?.name)??'OtherError';
 const substep=allowed(SUBSTEPS,context.substep),m5Body=stage==='m5-trace'&&phase==='body',editorOriginalBody=stage==='stock-main-editor-original'&&phase==='body',conditionOriginalBody=stage==='journey-condition-original'&&phase==='body',afterrunBody=stage==='afterrun-compare'&&phase==='body',labelSettingsBody=stage==='stock-main-zone-label-settings'&&phase==='body'&&name==='TimeoutError';
 const hueBody=phase==='body'&&[320,1280].includes(context.hueWidth)&&typeof context.hueMode==='string'&&Object.hasOwn(HUE_STAGES_BY_MODE,context.hueMode)&&HUE_STAGES_BY_MODE[context.hueMode].includes(stage);
 const hueDeviceBody=hueBody&&context.hueMode==='--hue-original-device'&&stage==='stock-main-hue-device-return';
 const category=Object.hasOwn(MESSAGE_CATEGORIES,error?.message)?MESSAGE_CATEGORIES[error.message]:name==='AssertionError'?'ASSERTION':name==='TimeoutError'?'TIMEOUT':'PROGRAM_ERROR';
 return {version:1,stage:HUE_STAGES.has(stage)?(hueBody?stage:'unknown'):(allowed(STAGES,stage)??'unknown'),phase:allowed(PHASES,phase)??'outer',error: name,category,
  location:knownLocation(error?.stack,root),substep:(M5_TRACE_SUBSTEPS.has(substep)&&!m5Body||EDITOR_ORIGINAL_SUBSTEPS.has(substep)&&!editorOriginalBody||CONDITION_ORIGINAL_SUBSTEPS.has(substep)&&!conditionOriginalBody||AFTERRUN_SUBSTEPS.has(substep)&&!afterrunBody||LABEL_SETTINGS_SUBSTEPS.has(substep)&&!labelSettingsBody)?null:substep,frameReason:allowed(FRAME_REASONS,context.frameReason),
  poseReason:allowed(POSE_REASONS,context.poseReason),httpReason:allowed(HTTP_REASONS,context.httpReason),miniSubstep:allowed(MINI_SUBSTEPS,context.miniSubstep),miniDenial:miniDenial(context.miniDenial,hueDeviceBody)};
}
module.exports={receipt,knownLocation,labelSettingsSubstep,labelSettingsFirstFrameWitness,LABEL_SETTINGS_FRAME_SUBSTEPS,LABEL_SETTINGS_SUBSTEPS,LABEL_SETTINGS_TERMS,afterrunFailureSubstep,AFTERRUN_PRECLICK_SUBSTEPS,AFTERRUN_SUBSTEPS,conditionOriginalSubstep,CONDITION_ORIGINAL_TERMS,CONDITION_ORIGINAL_SUBSTEPS,m5TraceSubstep,m5TraceObserverSubstep,m5ObserverLedger,M5_OBSERVER_SUBSTEPS,m5BrowserPhaseLedger,M5_PENDING_PHASE_SUBSTEPS,editorOriginalFrameKind,editorOriginalDenialSubstep,EDITOR_ORIGINAL_SUBSTEPS,EDITOR_ORIGINAL_FRAME_KINDS,EDITOR_ORIGINAL_BOOTSTRAP_KINDS,EDITOR_ORIGINAL_TRANSLATION_KINDS,STAGES,SUBSTEPS,M5_TRACE_SUBSTEPS,CLASSES,PHASES,FRAME_REASONS,POSE_REASONS,HTTP_REASONS,MESSAGE_CATEGORIES,FILES,MINI_SUBSTEPS,MINI_KINDS,MINI_REASONS,MINI_PHASES,HUE_STAGES,HUE_STAGES_BY_MODE};
