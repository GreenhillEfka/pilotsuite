// Strict synthetic fixture failure receipt. Never emits exception messages,
// stack text, URLs, credentials, IDs, state, or arbitrary context values.
'use strict';
const path=require('node:path'),fs=require('node:fs');
const STAGES=new Set(["audit","direct-app-cockpit","direct-auth-module-failure","direct-auth-module-return","direct-styx-chooser","direct-styx-selected","existing-recorder-route","journey-back-brain","journey-back-rules","journey-brain","journey-close","journey-crosslink-back-scenes","journey-crosslink-back-zone","journey-crosslink-scenes","journey-crosslink-select","journey-crosslink-zone","journey-original","journey-original-repeat","journey-rules","journey-rules-crosslink-back-rules","journey-rules-crosslink-back-zone","journey-rules-crosslink-rules","journey-rules-crosslink-zone","journey-scenes","journey-select","m5-current","m5-natural-end","m5-reported-context","m5-rule","m5-trace","m5-trigger","m5-zone","observation","one-stock-owner-login","original-stock-entity-primary","outer","setup","stock-main-","stock-main-audit","stock-main-brain-initial-b","stock-main-brain-original","stock-main-brain-overview","stock-main-brain-return-overview","stock-main-brain-zone-a","stock-main-cleanup","stock-main-climate-original","stock-main-climate-plus","stock-main-current-mini","stock-main-editor-close","stock-main-editor-open","stock-main-editor-original","stock-main-editor-return","stock-main-fan-availability","stock-main-fan-original","stock-main-fan-speed","stock-main-light","stock-main-mini-a","stock-main-mini-b-after-a","stock-main-mini-before-initial-b","stock-main-mini-full-a","stock-main-mini-return-a","stock-main-original","stock-main-return","stock-main-selection","stock-main-vacuum-preflight","stock-main-vacuum-core-start","stock-main-vacuum-core-receive","stock-main-vacuum-core-receipt","stock-main-vacuum-app-start","stock-main-vacuum-app-receive","stock-main-vacuum-browser-launch","stock-main-vacuum-original","stock-main-vacuum-return","stock-main-vacuum-start","stock-main-zone-label-close","stock-main-zone-label-editor","stock-main-zone-label-original","stock-main-zone-label-return","stock-main-zone-label-save","stock-main-zone-label-settings","stock-main-zones","stock-sidebar"]);
const SUBSTEPS=new Set(["detail-owner","focus-before-frame","focus-frame","focus-identity","focus-reset","hit-choice","member-click","member-focus","member-heading","member-reveal","member-values","member-visible","open-zone-a","partial-no-anatomy","selected-draw","selected-fit","selected-frame","selected-identity","selected-reset","selected-wheel","zone-heading","zone-history","zone-history-depth","zone-level","zone-no-path","zone-owner"]);
const CLASSES=new Set(['Error','AssertionError','TimeoutError','TypeError','ReferenceError','RangeError','SyntaxError','AbortError','AggregateError','EvalError','URIError']);
const PHASES=new Set(['body','cleanup','outer']);
const FRAME_REASONS=new Set(['frame-record','draw-count','canvas-lifetime','stage-roster','paintability','dimensions','frame-size','frame-retired','pose-or-final-frame','exception']);
const POSE_REASONS=new Set(['probe-fault','pose-record','pose-basis','pose-stage','pose-scope','pose-level','pose-revision','pose-value','would-read','exception','unavailable']);
const HTTP_REASONS=new Set(['status','maintenance','attestation','asset','ingress','stock-api','other']);
const MINI_SUBSTEPS=new Set(['zone-click','selected-details','owner-check','mini-host-visible','mini-host-owner','mini-panel-visible','mini-open-button','mini-focus-button','mini-canvas-visible','mini-scroll','mini-frame','mini-fit/tint','mini-asset-audit','selection-light-open','selection-temperature-open','selection-temperature-invite','selection-temperature-audit']);
const MINI_KINDS=new Set(['slots-module','module','metadata','overview-vertices','overview-indices','overview-ranges','sensor-history-module','other']);
const MINI_REASONS=new Set(['request','frame','retired','scope','count','body-pin','body-custody']);
const MINI_PHASES=new Set(['mini','full-overview','full-zone','observation-return-mini','selection']);
function miniDenial(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==5||!MINI_KINDS.has(value.kind)||!MINI_REASONS.has(value.reason)||value.phase!==null&&!MINI_PHASES.has(value.phase)||value.count!==null&&(!Number.isSafeInteger(value.count)||value.count<0||value.count>1000)||value.limit!==null&&![1,2].includes(value.limit))return null;
 // New selection diagnostics are a closed pair for the exact local
 // sensor-history module. Never reinterpret other Mini/full asset failures.
 if((value.kind==='sensor-history-module')!==(value.phase==='selection'))return null;
 if(value.kind==='sensor-history-module'&&(value.limit!==1||value.count!==null&&![0,1].includes(value.count)))return null;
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
function receipt(stage,error,phase,context={},root=__dirname){
 const allowed=(set,v)=>typeof v==='string'&&set.has(v)?v:null;
 const name=allowed(CLASSES,error?.name)??'OtherError';
 const category=Object.hasOwn(MESSAGE_CATEGORIES,error?.message)?MESSAGE_CATEGORIES[error.message]:name==='AssertionError'?'ASSERTION':name==='TimeoutError'?'TIMEOUT':'PROGRAM_ERROR';
 return {version:1,stage:allowed(STAGES,stage)??'unknown',phase:allowed(PHASES,phase)??'outer',error: name,category,
  location:knownLocation(error?.stack,root),substep:allowed(SUBSTEPS,context.substep),frameReason:allowed(FRAME_REASONS,context.frameReason),
  poseReason:allowed(POSE_REASONS,context.poseReason),httpReason:allowed(HTTP_REASONS,context.httpReason),miniSubstep:allowed(MINI_SUBSTEPS,context.miniSubstep),miniDenial:miniDenial(context.miniDenial)};
}
module.exports={receipt,knownLocation,STAGES,SUBSTEPS,CLASSES,PHASES,FRAME_REASONS,POSE_REASONS,HTTP_REASONS,MESSAGE_CATEGORIES,FILES,MINI_SUBSTEPS,MINI_KINDS,MINI_REASONS,MINI_PHASES};
