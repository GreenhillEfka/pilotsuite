// Actual App server over synthetic Supervisor and precise legacy Home Assistant mocks.
const assert=require('node:assert/strict');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process');
const readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-stock-brain-app-fixture-'));
const proc=spawn(process.env.PYTHON||'python',['scripts/stock_entry_browser_fixture.py',tmp,'empty'],
 {cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
// Read only the existing page's displayed status receipt; never fetch a new one.
async function assertSeparateAppConnection(section){
 await section.getByText('Diese PilotSuite-Ansicht (HA-Sitzung): verbunden',{exact:true}).waitFor();
 const background=section.getByText(/^PilotSuite-Hintergrunddienst \(zuletzt gemeldet\): /u);
 await background.waitFor();assert.equal(await background.count(),1);
 const result=await background.evaluate(node=>{
  const receipt=typeof dashboardStatus==='undefined'?null:dashboardStatus,ha=receipt?.home_assistant,stamp=ha?.last_refresh_at;
  const dated=typeof stamp==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(stamp)&&Number.isFinite(Date.parse(stamp));
  const usable=receipt?.ready===true&&ha?.connected===true&&ha.event_stream_connected===true&&ha.snapshot_fresh===true&&dated;
  const text=node.textContent;
  return {usable,dated:!!dated,connected:ha?.connected===true,stream:ha?.event_stream_connected===true,fresh:ha?.snapshot_fresh===true,
   confirmed:text.includes('geprüfter Bestand:'),historical:text.includes('(nicht aktuell)'),never:text.includes('noch kein bestätigter Bestand verfügbar'),
   reason:usable?'ready':ha?.connected!==true?'connection':ha.event_stream_connected!==true?'stream':ha.snapshot_fresh!==true?'snapshot':'readiness',
   cause:text.includes('HA-Verbindung derzeit nicht bestätigt')?'connection':text.includes('HA-Ereignisstrom derzeit nicht bestätigt')?'stream':
    text.includes('HA-Bestandsdaten nicht aktuell')?'snapshot':text.includes('HA-Bereitschaft nicht bestätigt')?'readiness':
    text.includes('geprüfter Bestand:')?'ready':'unexpected'};
 });
 assert.equal(result.confirmed,result.usable);
 assert.equal(result.historical,!result.usable&&result.dated);
 assert.equal(result.never,!result.dated);
 assert.equal(result.cause,result.reason);
 await section.getByText('Die Bestandsmeldung des Hintergrunddienstes meldet diese Ansicht nicht an und bestätigt keine gemeinsame Sitzung.',{exact:true}).waitFor();
}
function cameraResponseEvidence(response,request,frame){
 try{
  const status=response.status(),headers=response.headers(),resource=request.resourceType();
  return {status:status===0?'zero':status===200?'ok200':status===206?'partial206':status===404?'not-found404':'other',
   statusTextEmpty:response.statusText()==='',headersMapEmpty:!!headers&&typeof headers==='object'&&!Array.isArray(headers)&&Object.keys(headers).length===0,
   serviceWorkerFalse:response.fromServiceWorker()===false,requestSame:response.request()===request,urlSame:response.url()===request.url(),
   frameSame:response.frame()===frame,resource:['media','other','fetch','xhr','image','document'].includes(resource)?resource:'other-type',serverAddress:'not-read',headersArray:'not-read'};
 }catch{return null;}
}
function cameraBounded(action,ms){
 return new Promise(resolve=>{
  let settled=false;const finish=value=>{if(settled)return;settled=true;clearTimeout(timer);resolve(value);};
  const timer=setTimeout(()=>finish({ok:false,reason:'timeout'}),ms);
  Promise.resolve().then(action).then(value=>finish({ok:true,value}),()=>finish({ok:false,reason:'failed'}));
 });
}
async function cameraReadServerAddress(receipt){
 // Exact completed, never-routed observation only. The public Playwright
 // accessor reads the existing response's terminal metadata, not a URL.
 if(receipt.routeCount!==0||receipt.responseCount!==1||receipt.terminalCount!==1||receipt.terminal!=='finished'||
    !receipt.responseEvidence||!receipt.responseReference||receipt.responseReference.request()!==receipt.request)return;
 if(!receipt.terminalProbe)receipt.terminalProbe=(async()=>{
  const [addr,headers]=await Promise.all([cameraBounded(()=>receipt.responseReference.serverAddr(),750),
   cameraBounded(()=>receipt.responseReference.headersArray(),750)]);
  receipt.responseEvidence.serverAddress=!addr.ok?addr.reason:addr.value===null?'null':addr.value&&typeof addr.value==='object'?'present':'unknown';
  receipt.responseEvidence.headersArray=!headers.ok?headers.reason:Array.isArray(headers.value)?(headers.value.length===0?'empty':'nonempty'):'unknown';
 })();
 await receipt.terminalProbe;
}
async function closeCameraOwned(value,events,close,stillOpen=()=>true){
 if(!value)return 'not-created';
 if(events()!==0||!stillOpen())return 'already-closed';
 const result=await cameraBounded(close,10000);
 return !result.ok?result.reason:events()===1?'closed':'unconfirmed';
}
async function finishCameraOrigin(proc,terminal,inputFault){
 let eof=false;
 try{
  if(proc.exitCode===null&&proc.signalCode===null&&!proc.stdin.destroyed&&!proc.stdin.writableEnded){proc.stdin.end();eof=true;}
 }catch{}
 const ended=await cameraBounded(()=>terminal,10000),value=ended.ok?ended.value:null;
 return {eof,inputFault:inputFault(),closed:ended.ok,child:Number.isSafeInteger(value?.code)&&value.code>=0&&value.code<=255?value.code:null,
  signal:value?.signal===null?'none':typeof value?.signal==='string'?'other':'unknown',terminal:ended.ok?'closed':ended.reason};
}
const CAMERA_EPOCH_PATHS=Object.freeze(Array.from({length:6},(_,i)=>'/api/hls/'+String(i+1).repeat(64)+'/master_playlist.m3u8'));
const CAMERA_EPOCH_COUNTERS=['arm','fence','release','before','authorized','after','held','released_hold','forbidden','forward_attempts','write_faults','early_terminal','faults'];
const CAMERA_EPOCH_KEYS=['epoch','phase',...CAMERA_EPOCH_COUNTERS,'held_at_fence','open_at_fence','transport'];
const CAMERA_EPOCH_GLOBAL=['faults','before','late','foreign','invalid','forbidden','forward_attempts','write_faults'];
function cameraEpochAuditLine(receipt,line){
 if(line.includes('camera_media_audit')||line.includes('camera_hold_audit')){receipt.count=Math.min(2,receipt.count+1);receipt.value=null;return;}
 if(!line.includes('camera_epoch_audit'))return;
 receipt.count=Math.min(2,receipt.count+1);receipt.value=null;
 try{
  const parsed=JSON.parse(line),value=parsed?.camera_epoch_audit;
  if(receipt.count!==1||JSON.stringify(parsed)!==line||Object.keys(parsed).length!==1||
     !value||typeof value!=='object'||Array.isArray(value)||JSON.stringify(Object.keys(value))!==JSON.stringify(['epochs',...CAMERA_EPOCH_GLOBAL])||
     !Array.isArray(value.epochs)||value.epochs.length>6||
     !CAMERA_EPOCH_GLOBAL.every(k=>Number.isSafeInteger(value[k])&&value[k]>=0&&value[k]<=2))return;
  if(!value.epochs.every((row,i)=>row&&typeof row==='object'&&!Array.isArray(row)&&
     JSON.stringify(Object.keys(row))===JSON.stringify(CAMERA_EPOCH_KEYS)&&row.epoch===i+1&&
     ['before','armed','fenced','released','cleanup'].includes(row.phase)&&
     CAMERA_EPOCH_COUNTERS.every(k=>Number.isSafeInteger(row[k])&&row[k]>=0&&row[k]<=2)&&
     typeof row.held_at_fence==='boolean'&&typeof row.open_at_fence==='boolean'&&
     ['none','already-closing','aborted','unconfirmed'].includes(row.transport)))return;
  receipt.value=value;
 }catch{}
}
function cameraEpochAuditOK(receipt,bridge){
 const value=receipt.value;
 return receipt.count===1&&value&&value.epochs.length===6&&bridge.ordinal===6&&bridge.phase==='released'&&
  bridge.held===1&&bridge.completed===6&&bridge.faults===0&&CAMERA_EPOCH_GLOBAL.every(k=>value[k]===0)&&
  value.epochs.every((r,i)=>r.epoch===i+1&&r.phase==='released'&&r.arm===1&&r.fence===1&&r.release===1&&
   r.before===0&&r.authorized===1&&r.after===0&&r.held===1&&r.released_hold===1&&r.forbidden===0&&r.forward_attempts===0&&
   r.write_faults===0&&r.early_terminal===0&&r.faults===0&&r.held_at_fence===true&&r.open_at_fence===true&&
   ['already-closing','aborted'].includes(r.transport));
}
// Only the six already-authored deliberate live gestures may arm a gateway
// epoch. Exact physical arrival/ACK events are independent of browser rows.
function cameraEpochBridge(write,browserEpoch,notify){
 let phase='before',ordinal=0,held=0,faults=0,completed=0,pending=null;
 const fault=()=>{faults=Math.min(2,faults+1);if(pending){const p=pending;pending=null;p.done(false);}notify();};
 const event=line=>{
  if(line.includes('camera_hold_event')){fault();return;}
  if(!line.includes('camera_epoch_event'))return;
  const match=/^\{"camera_epoch_event":\{"epoch":([0-6]),"event":"(armed|held|fenced|released|fault)"\}\}$/.exec(line);
  if(!match||match[2]==='fault'){fault();return;}
  const number=Number(match[1]),kind=match[2],view=browserEpoch();
  if(number<1||view?.ordinal!==number){fault();return;}
  if(kind==='held'){
   if(pending||ordinal!==number||phase!=='armed'||view.phase!=='authorized'||held!==0){fault();return;}
   held=1;notify();return;
  }
  if(!pending||pending.ordinal!==number||pending.wanted!==kind||
    view.phase!==({armed:'arming',fenced:'retiring',released:'retired'})[kind]){fault();return;}
  const p=pending;pending=null;phase=kind;
  if(kind==='armed'){ordinal=number;held=0;}
  if(kind==='released')completed=number;
  p.done(true);notify();
 };
 const command=async(action,number)=>{
  const view=browserEpoch();
  const next=action==='arm'&&number===ordinal+1&&number===completed+1&&
    (phase==='before'||phase==='released')&&view?.phase==='arming'?'armed':
   action==='fence'&&number===ordinal&&phase==='armed'&&held===1&&view?.phase==='retiring'?'fenced':
   action==='release'&&number===ordinal&&phase==='fenced'&&held===1&&view?.phase==='retired'?'released':null;
  if(!Number.isSafeInteger(number)||number<1||number>6||view?.ordinal!==number||!next||pending||faults){fault();return false;}
  let done;const promise=new Promise(resolve=>{done=resolve;});const own={ordinal:number,wanted:next,done};pending=own;
  try{write(action+String(number)+'\n');}catch{fault();return false;}
  const result=await cameraBounded(()=>promise,600);
  if(!result.ok||result.value!==true||pending===own){if(pending===own)pending=null;fault();return false;}
  return faults===0&&ordinal===number&&phase===next;
 };
 return {event,command,fault,get phase(){return phase;},get ordinal(){return ordinal;},get held(){return held;},
  get completed(){return completed;},get faults(){return faults;}};
}
function cameraSyntheticResponse(receipt){
 // Exact native-media inspector notification. An empty response is not a
 // no-network proof: only a separately admitted physical gateway hold qualifies.
 const proof=receipt.responseEvidence;
 return receipt.routeCount===0&&receipt.routePhase===null&&receipt.responseCount===1&&!!proof&&
   proof.status==='zero'&&proof.statusTextEmpty===true&&proof.headersMapEmpty===true&&
   proof.serviceWorkerFalse===true&&proof.requestSame===true&&proof.urlSame===true&&proof.frameSame===true&&proof.resource==='other';
}
function cameraEpochRows(rows,epoch,closed=false){
 assert(Array.isArray(rows)&&rows.length<=2&&new Set(rows.map(r=>r.request)).size===rows.length,'exact epoch browser row bound');
 let synthetic=0,ready=true;
 for(const r of rows){
  assert(r.epoch===epoch.ordinal&&r.kind==='epoch-playlist'&&r.method==='GET'&&r.bodyAbsent===true&&r.frame===epoch.frame&&
   r.phase==='authorized'&&r.routeCount===0&&r.routePhase===null&&
   r.request.url()===epoch.url&&r.request.method()==='GET'&&r.request.postData()===null&&r.request.frame()===epoch.frame&&
   r.request.redirectedFrom()===null&&r.request.redirectedTo()===null&&
   (r.terminalCount===0||r.terminalCount===1),'exact un-intercepted epoch browser row');
  if(r.responseCount===1){
   assert(++synthetic===1&&cameraSyntheticResponse(r),'exact empty native notification, not transport proof');
   assert(r.responseReference?.request()===r.request,'exact same response object');
   assert(r.terminalCount===0&&r.terminal===null&&r.terminalPhase===null||
    r.terminalCount===1&&r.terminal==='finished'&&r.terminalPhase==='authorized','exact notification terminal');
   const p=r.responseEvidence;
   if(r.terminalCount===0||p.serverAddress==='not-read'||p.headersArray==='not-read')ready=false;
   else assert(p.serverAddress==='null'&&p.headersArray==='empty','no real response metadata');
  }else{
   assert(r.responseCount===0&&r.responseReference===null&&r.responseEvidence===null,'no response');
   assert(r.terminalCount===0&&r.terminal===null&&r.terminalPhase===null||
    r.terminalCount===1&&r.terminal==='cancelled'&&
    ['authorized','retiring','retired'].includes(r.terminalPhase),'exact cancellation or pending');
   if(closed&&r.terminalCount===0)ready=false;
  }
 }
 return ready;
}
function cameraEpochHold(lifecycle,gateway,epoch){
 const {started,boundary,socket,frame,ordinal}=epoch;
 const current=()=>lifecycle.epoch===epoch&&lifecycle.streams===ordinal&&lifecycle.phase==='authorized'&&
  epoch.started===started&&epoch.boundary===boundary&&epoch.socket===socket&&epoch.frame===frame&&epoch.current()&&
  gateway.ordinal===ordinal&&gateway.phase==='armed'&&gateway.faults===0;
 if(lifecycle.notify!==null||epoch.hold!==undefined||epoch.held!==undefined||!frame||!socket||
    !Number.isFinite(started)||!Number.isSafeInteger(boundary)||boundary<0||boundary!==lifecycle.requests.length||
    lifecycle.requests.some(r=>r.epoch===ordinal)||!current()||gateway.held!==0)return null;
 const initial=performance.now()-started;
 if(!Number.isFinite(initial)||initial<0||initial>=600)return null;
 let resolve,timer,done=false;
 const promise=new Promise(done=>{resolve=done;});
 const finish=(ok,at=null)=>{
  if(done)return;done=true;clearTimeout(timer);
  if(lifecycle.notify!==observe){resolve({ok:false,at:null});return;}
  lifecycle.notify=null;
  const proof=ok?{ok:true,at,epoch,started,boundary,frame,socket}:{ok:false,at:null};
  if(ok)epoch.held=proof;
  resolve(proof);
 };
 function observe(){
  if(done)return;
  const at=performance.now(),age=at-started;
  if(!current()||!Number.isFinite(age)||age<0||age>=600){finish(false);return;}
  if(gateway.held===1){finish(true,at);return;}
  if(gateway.held!==0)finish(false);
 }
 try{
  lifecycle.notify=observe;
  timer=setTimeout(()=>finish(false),Math.max(0,Math.floor(600-initial)));
 }catch{
  if(lifecycle.notify===observe)lifecycle.notify=null;
  resolve({ok:false,at:null});return null;
 }
 return promise;
}
function cameraEpochSeal(lifecycle,gateway,epoch,held){
 const {started,boundary,ordinal,frame,socket}=epoch;
 assert(held?.ok===true&&held===epoch.held&&held.epoch===epoch&&held.started===started&&
  Number.isFinite(held.at)&&Number.isFinite(started)&&held.at>=started&&held.at-started<600&&
  held.boundary===boundary&&held.frame===frame&&held.socket===socket&&lifecycle.notify===null&&
  lifecycle.epoch===epoch&&lifecycle.streams===ordinal&&lifecycle.phase==='authorized'&&epoch.current()&&
  gateway.ordinal===ordinal&&gateway.phase==='armed'&&gateway.held===1&&gateway.faults===0&&
  Number.isSafeInteger(boundary)&&boundary>=0&&boundary<=lifecycle.requests.length,'exact independent physical epoch hold current');
 assert(!lifecycle.requests.slice(0,boundary).some(r=>r.epoch===ordinal),'no pregrant media');
 const rows=lifecycle.requests.slice(boundary);
 assert(cameraEpochRows(rows,epoch),'passive browser rows not ready at physical epoch seal');
 const age=performance.now()-started;
 assert(Number.isFinite(age)&&age>=0&&age<600,'physical epoch seal deadline');
 // All retained rows are bound to their exact Request identities before
 // the fence. No new row is accepted from this or any earlier URL.
 epoch.rows=rows;epoch.boundRequests=rows.map(r=>r.request);lifecycle.phase='retiring';
 return rows;
}
function cameraEpochLifetime(lifecycle,gateway,epoch,closed=false){
 const rows=lifecycle.requests.filter(r=>r.epoch===epoch.ordinal);
 assert(epoch.rows&&rows.length===epoch.rows.length&&rows.every((r,i)=>r===epoch.rows[i]&&r.request===epoch.boundRequests[i]),
  'exact old epoch browser request identities');
 const ready=cameraEpochRows(rows,epoch,closed);
 assert(gateway.faults===0,'no gateway fault throughout all epochs');
 return ready;
}
function cameraEpochTerminal(lifecycle,gateway,epoch,releaseStarted){
 // Both release ACK and same Request terminal consume the original 600ms
 // release bound; do not start a second wait or accept a later observation.
 const check=()=>cameraEpochLifetime(lifecycle,gateway,epoch,true);
 const age=()=>performance.now()-releaseStarted;
 if(lifecycle.notify!==null||lifecycle.epoch!==epoch||lifecycle.phase!=='retired'||gateway.ordinal!==epoch.ordinal||
    gateway.faults!==0||gateway.phase!=='released'||!Number.isFinite(age())||age()<0||age()>=600)return Promise.resolve(false);
 if(check())return Promise.resolve(true);
 return new Promise(resolve=>{
  let timer,done=false;
  const finish=value=>{
   if(done)return;done=true;clearTimeout(timer);
   if(lifecycle.notify!==observe){resolve(false);return;}
   lifecycle.notify=null;resolve(value);
  };
  function observe(){
   try{
    if(lifecycle.epoch!==epoch||lifecycle.phase!=='retired'||gateway.faults!==0||
       gateway.phase!=='released'||gateway.ordinal!==epoch.ordinal||!Number.isFinite(age())||age()<0||age()>=600){finish(false);return;}
    if(check())finish(true);
   }catch{finish(false);}
  }
  try{lifecycle.notify=observe;timer=setTimeout(()=>finish(false),Math.max(0,Math.floor(600-age())));}
  catch{finish(false);}
 });
}
function cameraEpochView({binding,scope,detail,marker,video,still,stage,path,actor,anchor,mini}){
 const owner=binding?.panel,ha=owner?.ha,root=mini?scope:owner?.shadowRoot;
 const current=owner?.isConnected===true&&owner.ownerDocument===document&&binding.doc===document&&
  !document.hidden&&document.visibilityState==='visible'&&ha===binding.ha&&ha?.connection===binding.connection&&
  binding.connection?.connected===true&&ha?.user?.id===actor&&binding.actor===actor&&ha.user.is_admin===true&&
  ha.panelContract?.mode==='native'&&ha.panelContract.legacy!==true&&owner.offline!==true&&
  binding.anchor===anchor&&owner.anchor===anchor&&binding.room===null&&owner.room===null&&
  binding.nativeView===(mini?null:'brain')&&owner.nativeView===binding.nativeView&&Number.isSafeInteger(binding.seq)&&owner.seq===binding.seq&&
  (mini?owner.shadowRoot?.querySelector('[data-ps-mini-brain]')===scope&&scope?.isConnected===true&&scope.open===true&&scope.ownerDocument===document:
   scope===owner&&owner.brainNavigationReceipt===binding.navigation&&binding.navigation?.anchor===anchor&&owner.workspaceLocation?.().anchor===anchor)&&
  root?.querySelectorAll('.brain-deep-camera').length===1&&root.querySelector('.brain-deep-camera')===detail&&detail?.isConnected===true&&
  still?.ownerDocument===document&&still.isConnected===true&&detail.contains(still)&&still.tagName==='IMG'&&still.naturalWidth===32&&still.naturalHeight===24;
 if(!current)return false;
 const markers=root.querySelectorAll('.native-brain-markers button[data-brain-key="camera.fixture_camera"]');
 if(markers.length!==1||markers[0]!==marker||!marker.isConnected)return false;
 if(stage==='preview')return detail.querySelectorAll('video').length===0;
 if(stage!=='live')return false;
 const videos=detail.querySelectorAll('video');
 return videos.length===1&&videos[0]===video&&video?.ownerDocument===document&&video.tagName==='VIDEO'&&
  video.isConnected===true&&video.getAttribute('src')===path;
}
function cameraEpochBusiness(rows,expected,anchor,entity){
 return rows.length===expected.length&&rows.every((r,i)=>r.type==='pilotsuite_single_action/zone_camera_'+expected[i]&&
  r.anchor===anchor&&r.entity===entity&&(expected[i]!=='stream'||r.revision==='fixture-camera-revision'));
}
function cameraEpochSnapshotReady(receipt,permit){
 const r=receipt;
 return r&&r===permit.row&&r.kind==='camera-snapshot'&&r.epoch===0&&r.permit===permit&&r.method==='GET'&&r.bodyAbsent===true&&
  r.frame===permit.frame&&r.request.url()===permit.url&&r.request.method()==='GET'&&r.request.postData()===null&&r.request.frame()===permit.frame&&
  r.request.redirectedFrom()===null&&r.request.redirectedTo()===null&&r.phase===permit.phase&&r.routeCount===1&&r.routePhase===r.phase&&
  r.responseCount===1&&r.responseReference?.request()===r.request&&r.terminalCount===1&&r.terminal==='finished'&&r.terminalPhase===r.phase;
}
function cameraEpochObservedRequest(lifecycle,gateway,request,origin,snapshotPath){
 const url=new URL(request.url()),frame=(()=>{try{return request.frame();}catch{return null;}})();
 const validOrigin=url.origin===origin&&!url.search&&!url.hash&&!url.username&&!url.password;
 const ordinal=CAMERA_EPOCH_PATHS.indexOf(url.pathname)+1,permit=lifecycle.snapshotIntent,epoch=lifecycle.epoch;
 const snapshot=url.pathname===snapshotPath;
 const phase=lifecycle.phase;
 const common=validOrigin&&request.method()==='GET'&&request.postData()===null&&request.redirectedFrom()===null&&request.redirectedTo()===null&&
  lifecycle.requests.length<40&&!lifecycle.requests.some(r=>r.request===request);
 const admitted=common&&(snapshot?permit&&permit.current()&&permit.phase===phase&&permit.frame===frame&&permit.url===url.href&&!permit.row:
  ordinal>0&&epoch?.ordinal===ordinal&&phase==='authorized'&&epoch.current()&&epoch.frame===frame&&epoch.url===url.href&&
   lifecycle.requests.filter(r=>r.epoch===ordinal).length<2);
 if(!admitted){gateway.fault();return null;}
 const row={request,kind:snapshot?'camera-snapshot':'epoch-playlist',epoch:snapshot?0:ordinal,permit:snapshot?permit:null,
  method:'GET',bodyAbsent:true,frame,phase,routePhase:null,routeCount:0,responseCount:0,responseReference:null,
  responseEvidence:null,terminalCount:0,terminal:null,terminalPhase:null};
 lifecycle.requests.push(row);if(snapshot)permit.row=row;
 lifecycle.notify?.();return row;
}
// Called by the exact actor-bound synthetic WS reply, only after the actual
// deliberate gesture set its one prospective grant and its still read settled.
function cameraEpochGrant(lifecycle,gateway,{row,socket,frame,actor,current,send,origin,anchor,entity}){
 const ordinal=lifecycle.streams+1,intent=lifecycle.intent;
 const deny=()=>{gateway.fault();send(undefined,{code:'unavailable',message:'fixture epoch not admitted'});};
 if(!intent||intent.ordinal!==ordinal||ordinal>6||lifecycle.phase!=='idle'||lifecycle.epoch!==null||
    lifecycle.completed.length!==ordinal-1||lifecycle.notify!==null||gateway.completed!==ordinal-1||
    intent.socket!==socket||intent.frame!==frame||intent.actor!==actor||!current()||!intent.current()||
    intent.permit!==lifecycle.snapshotIntent||!cameraEpochSnapshotReady(intent.permit.row,intent.permit)||
    row.anchor!==anchor||row.entity!==entity||row.revision!=='fixture-camera-revision'||
    lifecycle.requests.some(r=>r.epoch===ordinal)){deny();return;}
 lifecycle.intent=null;lifecycle.streams=ordinal;
 const path=CAMERA_EPOCH_PATHS[ordinal-1],epoch={ordinal,path,url:origin+path,socket,frame,actor,current:()=>current()&&intent.current()};
 lifecycle.epoch=epoch;lifecycle.phase='arming';
 const boundary=lifecycle.requests.length;
 void gateway.command('arm',ordinal).then(armed=>{
  if(!armed||lifecycle.epoch!==epoch||lifecycle.streams!==ordinal||lifecycle.phase!=='arming'||!epoch.current()||
     lifecycle.requests.length!==boundary||gateway.held!==0||gateway.faults!==0){deny();return;}
  epoch.boundary=boundary;epoch.started=performance.now();lifecycle.phase='authorized';
  const hold=cameraEpochHold(lifecycle,gateway,epoch);
  if(!hold){deny();return;}
  epoch.hold=hold;
  send({anchor,entity,revision:row.revision,authorized:true,path});
 }).catch(()=>{gateway.fault();});
}
(async()=>{
 let browser,timer;
 const cameraCase=['mini','full'].includes(process.env.PILOTSUITE_TEST_CAMERA_SEMANTIC);
 const cameraEpochReceipt={count:0,value:null};
 let cameraContext=null,cameraContextEvents=0,cameraBrowserEvents=0,cameraInputFault=false,cameraFailed=false,cameraSuccessLine=null,cameraProbe=null,cameraSnapshot=null;
 let cameraLifecycleRef=null,cameraSuccessMode=null,cameraSuccessRows=null;
 let cameraFailureStage='before-epochs',cameraFailureFirst=null,cameraFailureCounters=null;
 const cameraGateway=cameraCase?cameraEpochBridge(line=>{
  if(proc.stdin.destroyed||proc.stdin.writableEnded)throw Error('camera gateway input unavailable');
  proc.stdin.write(line);
 },()=>({ordinal:cameraLifecycleRef?.epoch?.ordinal??0,phase:cameraLifecycleRef?.phase??'idle'}),()=>cameraLifecycleRef?.notify?.()):null;
 // Freeze failure-time categories synchronously, before any probe or
 // cleanup await can complete an earlier pending Request or its metadata.
 const captureCameraFailure=()=>{
  if(cameraFailureFirst!==null)return;
  let rows=null,counterDeltas=null;
  try{if(cameraSnapshot)rows=JSON.parse(JSON.stringify(cameraSnapshot()));}catch{}
  try{if(cameraFailureCounters)counterDeltas=cameraFailureCounters();}catch{}
  cameraFailureFirst={stage:cameraFailureStage,phase:cameraLifecycleRef?.phase??null,epoch:cameraLifecycleRef?.epoch?.ordinal??0,
   gateway:{phase:cameraGateway?.phase??null,ordinal:cameraGateway?.ordinal??0,held:cameraGateway?.held??0,faults:cameraGateway?.faults??0},rows,counterDeltas};
 };
 let cameraContextClose=null,cameraBrowserClose=null,cameraOriginClose=null;
 const cameraChildTerminal=cameraCase?new Promise(resolve=>proc.once('close',(code,signal)=>resolve({code,signal}))):null;
 if(cameraCase)proc.stdin.on('error',()=>{cameraInputFault=true;});
 const closeCameraContext=()=>cameraContextClose??=closeCameraOwned(cameraContext,()=>cameraContextEvents,()=>cameraContext.close());
 const closeCameraBrowser=()=>cameraBrowserClose??=closeCameraOwned(browser,()=>cameraBrowserEvents,()=>browser.close(),()=>browser.isConnected());
 const closeCameraOrigin=()=>cameraOriginClose??=finishCameraOrigin(proc,cameraChildTerminal,()=>cameraInputFault);
 try{
  const lines=readline.createInterface({input:proc.stdout});
  if(cameraCase)lines.on('line',line=>{
   cameraEpochAuditLine(cameraEpochReceipt,line);cameraGateway.event(line);
  });
  const data=await new Promise((ok,fail)=>{
   timer=setTimeout(()=>fail(Error('Disposable fixture timeout')),15000);
   proc.once('exit',code=>fail(Error('Disposable fixture exited '+code)));
   lines.on('line',line=>{if(line.startsWith('{"workspace"')){clearTimeout(timer);ok(JSON.parse(line));}});
  });
  const app=new URL(data.workspace),anchor='binary_sensor.office_anchor',light='light.fixture',
   inherited='light.inherited',group='light.group',high='light.high';
  const sceneEditorHandoff=process.env.PILOTSUITE_EXPECT_SCENE_EDITOR_HANDOFF==='1';
  const labelsHandoff=process.env.PILOTSUITE_EXPECT_LABEL_HANDOFF==='1';
  const labelsDenied=process.env.PILOTSUITE_EXPECT_LABEL_PERMISSION_DENIED==='1';
  const routeStream=process.env.PILOTSUITE_EXPECT_APP_ROUTE_STREAM==='1';
  let delaySettings=false,releaseSettings;
  const editorMode=process.env.PILOTSUITE_EDITOR_TEST_MODE;
  const navigationContract=process.env.PILOTSUITE_TEST_EDITOR_NAVIGATION==='1';
  const selectedEditorContextOnly=process.env.PILOTSUITE_TEST_EDITOR_CONTEXT_ONLY==='1';
  if(selectedEditorContextOnly)assert(navigationContract&&editorMode==='native','selected editor context fixture requires modern native editor mode');
  const labelListTest=process.env.PILOTSUITE_TEST_EDITOR_LABEL_LIST==='1';
  let labelListDenied=false;
  const labelCreateTest=process.env.PILOTSUITE_TEST_EDITOR_LABEL_CREATE==='1';
  let addedLabel=null,addedZoneMember=false;
  const newZoneMember='light.new_zone_member';
  const connectionMode=process.env.PILOTSUITE_EXPECT_CONNECTION_MODE;
  const versionMode=process.env.PILOTSUITE_TEST_VERSION_ATTESTATION;
  const expectedBuild=require('../pilotsuite/pilotsuite/web/workspace-model.js').nativeBuild;
  const sameIdMismatch=versionMode==='version-only'||versionMode==='protocol-only';
  const modernVersion=sameIdMismatch||['modern','different','modern-no-build'].includes(versionMode);
  const appStoreOriginal=process.env.PILOTSUITE_TEST_APP_UPDATE_ORIGINAL==='1';
  const updateFixture='update.fixture_renamed',updateStamp='2026-12-23T09:00:00.123456+00:00',updateContext='fixture-context';
  const registrySearchMode=process.env.PILOTSUITE_TEST_BRAIN_REGISTRY_SEARCH;
  const brainStyxMode=process.env.PILOTSUITE_TEST_BRAIN_STYX;
  const aiLocalMode=process.env.PILOTSUITE_TEST_AI_LOCAL_STATUS==='1';
  const sensorBinary=process.env.PILOTSUITE_TEST_BINARY_TIMELINE;
  const sensorSemantic=process.env.PILOTSUITE_TEST_BRAIN_SEMANTIC_SENSOR;
  const sensorPinned=!!sensorBinary||!!sensorSemantic||process.env.PILOTSUITE_TEST_BRAIN_PINNED_CLOSE==='1';
  const reportClockApp=process.env.PILOTSUITE_TEST_SENSOR_REPORT_TIMES_APP==='1';
  const sensorOriginal=reportClockApp||sensorPinned||process.env.PILOTSUITE_TEST_MODERN_BRAIN_SENSOR_ORIGINAL==='1';
  const mediaOriginal=process.env.PILOTSUITE_TEST_MODERN_BRAIN_MEDIA_ORIGINAL==='1';
  const multiDevice=mediaOriginal&&process.env.PILOTSUITE_TEST_MODERN_BRAIN_MULTI_DEVICE==='1';
  const mediaDialog=mediaOriginal&&process.env.PILOTSUITE_TEST_BRAIN_MEDIA_DIALOG==='1';
  const climateOriginal=process.env.PILOTSUITE_TEST_MODERN_BRAIN_CLIMATE_ORIGINAL==='1';
  const climateDialog=climateOriginal&&process.env.PILOTSUITE_TEST_CLIMATE_DIALOG;
  let climateSetpoint=21,climateAccepted=0;
  const vacuumOriginal=process.env.PILOTSUITE_TEST_MODERN_BRAIN_VACUUM_ORIGINAL==='1';
  const vacuumDialog=vacuumOriginal&&process.env.PILOTSUITE_TEST_VACUUM_DIALOG;
  const coverRead=process.env.PILOTSUITE_TEST_COVER_READ==='1',coverEntity='cover.fixture_shade';
  const luxCondition=process.env.PILOTSUITE_TEST_BRAIN_LUX_CONDITION==='1',luxHelper='input_number.fixture_lux_bound',luxSensor='sensor.fixture_lux_bound',luxRule='automation.fixture_lux_condition';
  let luxRevision='a'.repeat(64);
  const percentTrigger=process.env.PILOTSUITE_TEST_BRAIN_PERCENT_SOURCE==='1',percentHelper='input_number.fixture_target_percent',percentRule='automation.fixture_percent_source';
  let percentRevision='a'.repeat(64);
  const manualMode=process.env.PILOTSUITE_TEST_MANUAL_HELPER==='1',manualHelper='input_boolean.fixture_manual';
  let manualScope='exact',manualDenied=false;const manualRevision='a'.repeat(64);
  const fanDialog=process.env.PILOTSUITE_TEST_FAN_DIALOG;
  let fanDenied=false,fanAccepted=0,fanPrepared=null,fanAllowed=['turn_on','turn_off'];
  let vacuumActions=['start','pause'],vacuumAccepted=0;
  const cameraZone=process.env.PILOTSUITE_TEST_ZONE_CAMERA_STILL==='1';
  const cameraSemantic=process.env.PILOTSUITE_TEST_CAMERA_SEMANTIC;
  const cameraOriginal=cameraZone||!!cameraSemantic||process.env.PILOTSUITE_TEST_MODERN_BRAIN_CAMERA_ORIGINAL==='1';
  const cameraMini=cameraOriginal&&process.env.PILOTSUITE_TEST_CAMERA_MINI==='1';
  const originalEntity=fanDialog?'fan.fixture_fan':cameraOriginal?'camera.fixture_camera':vacuumOriginal?'vacuum.fixture_cleaner':climateOriginal?'climate.fixture_thermostat':mediaOriginal?'media_player.fixture_speaker':sensorBinary?'binary_sensor.fixture_motion':sensorOriginal?'sensor.fixture_temperature':light;
  const existingObservation=process.env.PILOTSUITE_TEST_EXISTING_OBSERVATION_STATUS==='1';let observationHold=false,observationAnswer=null,observationMissing=false;
  const modernBrainOriginal=existingObservation||manualMode||percentTrigger||luxCondition||coverRead||!!fanDialog||cameraOriginal||vacuumOriginal||climateOriginal||mediaOriginal||sensorOriginal||process.env.PILOTSUITE_TEST_MODERN_BRAIN_ORIGINAL==='1';
  const powerReadings=process.env.PILOTSUITE_TEST_BRAIN_POWER_READINGS;
  const anatomyShared=process.env.PILOTSUITE_TEST_BRAIN_SHARED_ANATOMY==='1';
  const anatomyBound=anatomyShared||process.env.PILOTSUITE_TEST_BRAIN_ANATOMY_BOUND==='1';
  const visualOffice='registry:'+'b'.repeat(32),visualOther='registry:'+'a'.repeat(32),visualNew='registry:'+'c'.repeat(32);
  const instance='d'.repeat(64);let boundRoster=null,scopedInstance=instance;
  const sharedAssignments=[[visualOther,0],[visualOffice,1]];
  const sharedProjection=(scope,ids)=>({schema:'pilotsuite/anatomy-shared/1',scope,status:'ready',revision:'e'.repeat(64),
   record:{schema:1,meshRevision:'hra-exterior-v1.3-z13-quadric-v1',assignments:sharedAssignments.filter(row=>ids.includes(row[0]))}});

  const observedHistory=process.env.PILOTSUITE_TEST_HABITUS_OBSERVED==='1';
  const mediaCommon=process.env.PILOTSUITE_TEST_MEDIA_COMMON==='1';let mediaCommonDenied=false;
  const zoneMedia=mediaCommon?'modern':process.env.PILOTSUITE_TEST_ZONE_MEDIA;const zoneTv='media_player.fixture_tv',zoneReceiver='media_player.fixture_receiver';let zoneMediaRevoked=false;
  const miniControl=process.env.PILOTSUITE_TEST_MINI_CONTROL;let miniRevoked=false,miniHoldInspect=false,miniReleaseInspect=null;
  const brainDevices=!!miniControl||process.env.PILOTSUITE_TEST_LEGACY_BRAIN_DEVICES==='1';
  const brainControl=brainDevices||process.env.PILOTSUITE_TEST_LEGACY_BRAIN_CONTROL==='1';
  const ruleConfig=process.env.PILOTSUITE_TEST_RULE_CONFIG_SHORTCUT==='1';
  const startupPaths=process.env.PILOTSUITE_TEST_BRAIN_STARTUP_PATHS;
  const miniPaths=process.env.PILOTSUITE_TEST_MINI_ACTIVE_PATHS==='1';let miniPathDelayed=false;
  const pathCue=miniPaths||!!startupPaths||process.env.PILOTSUITE_TEST_BRAIN_ACTIVE_PATH_CUE==='1';
  const presenceNames=process.env.PILOTSUITE_TEST_ZONE_PRESENCE_NAMES==='1';
  const officeName=presenceNames?'Laborbüro ·\u00a0ZONENPRÄSENZ ·\u00a0':'Laborbüro';
  const pathTransport=process.env.PILOTSUITE_EXPECT_BRAIN_PATH_TRANSPORT==='1';
  const brainForward=process.env.PILOTSUITE_TEST_BRAIN_FORWARD_ZONE==='1';
  let releaseStartup;
  const idleTimer='timer.fixture_idle',idleRule='automation.fixture_idle';
  const timerId='timer.fixture_path',expires=new Date(Date.now()+90000).toISOString(),
    reports=new Date().toISOString();

  const socketId='switch.fixture_outlet';
  const realCommands=new Set(['pilotsuite_single_action/preview','pilotsuite_single_action/parameter',
   'pilotsuite_single_action/confirm','call_service']);
  const sceneMode=process.env.PILOTSUITE_TEST_ZONE_SCENES;
  const ruleSceneSections=process.env.PILOTSUITE_TEST_RULE_SCENE_SECTIONS==='1';
  const passiveScene=sceneMode==='legacy-passive';let passiveDenied=false,holdPassiveArea=false,releasePassiveArea=null;
  const brainSceneSearch=process.env.PILOTSUITE_TEST_BRAIN_SCENE_SEARCH==='1';let brainSceneRevoked=false;
  const nativeScene='scene.fixture_native',dashboardScene='scene.fixture_dashboard';
  const nativeRevision='a'.repeat(64),dashboardRevision='b'.repeat(64),sceneProof='fixture-scene-proof';
  const sceneRows=[{entity:nativeScene,name:'Gespeicherte Testszene',revision:nativeRevision,targets:1},
   {entity:dashboardScene,name:'Dashboard-Testszene',revision:dashboardRevision,from_dashboard:true,view:'fixture-office'}];
  const swaggerMode=process.env.PILOTSUITE_TEST_SWAGGER_HANDOFF;
  const motionPair=process.env.PILOTSUITE_EXPECT_LEGACY_MOTION_PAIR==='1';
  const kitchen='binary_sensor.fixture_kitchen',motionA='binary_sensor.fixture_motion_a',motionB='binary_sensor.fixture_motion_b';
  let delayMotion=false,releaseMotion,sharedMotion=false;
  const miniTop=process.env.PILOTSUITE_TEST_ZONE_MINI_TOP;
  const inlineHistory=process.env.PILOTSUITE_TEST_INLINE_ZONE_HISTORY;
  const temp='sensor.fixture_temperature_inline',humidity='sensor.fixture_humidity_inline',lux='sensor.fixture_lux_inline',coverage='sensor.fixture_coverage_inline';
  const genericPower='sensor.generic_power',genericEnergy='sensor.generic_energy',genericCo2='sensor.generic_co2';
  const subroomInline=inlineHistory==='subroom',genericInline=inlineHistory==='generic'||subroomInline;
  const inlineRows=genericInline?[{entity:genericPower,name:'Leistung Test',kind:'power',value:12.5,unit:'W'},
    {entity:genericEnergy,name:'Energie Test',kind:'energy',value:1.234,unit:'kWh'},
    {entity:genericCo2,name:'CO2 Test',kind:'carbon_dioxide',value:500,unit:'ppm'},
    {entity:'binary_sensor.generic_motion',name:'Bewegung Test',kind:'motion',value:'on',unit:subroomInline?null:'%'},
    {entity:'sensor.generic_unknown',name:'Unbekannt Test',kind:'power',value:'unknown',unit:'W'}]:
    [{entity:temp,name:'Temperatur Test',kind:'temperature',value:21.5,unit:'°C'},
    {entity:humidity,name:'Feuchte Test',kind:'humidity',value:50,unit:'%'},
    {entity:lux,name:'Helligkeit Test',kind:'illuminance',value:23,unit:'lx'},
    {entity:coverage,name:'Ausleuchtung Test',kind:'coverage',value:42,unit:'%'}];
  const sparseInline=inlineHistory==='sparse';
  if(sparseInline)inlineRows.splice(1);
  let inlineProofReads=0,roomRevoked=false,revokeOnRead=false;
  const inlineRooms=()=>subroomInline?[{path:'room-one',name:'Teilraum Eins',entities:roomRevoked?[]:[genericPower,genericEnergy]},{path:'room-two',name:'Teilraum Zwei',entities:[genericCo2,'binary_sensor.generic_motion']}]:[];

  const sceneCapture=process.env.PILOTSUITE_EXPECT_LEGACY_SCENE_CAPTURE==='1';
  const timeline=process.env.PILOTSUITE_EXPECT_LEGACY_TIMELINE==='1';
  const partialTimeline=timeline&&process.env.PILOTSUITE_EXPECT_LEGACY_TIMELINE_PARTIAL==='1';
  const recordedHabitus=process.env.PILOTSUITE_EXPECT_LEGACY_HABITUS_HISTORY==='1';
  let delayHabitus=false,releaseHabitus,habitusHistoryUnknown=false;
  const dimHistory=process.env.PILOTSUITE_EXPECT_LEGACY_DIM_HISTORY==='1';
  let delayDim=false,releaseDim;
  const timelineOriginal=process.env.PILOTSUITE_EXPECT_LEGACY_TIMELINE_ORIGINAL==='1';
  const afterrun=process.env.PILOTSUITE_EXPECT_LEGACY_RETURN_GAPS==='1';
  const ruleEditor=process.env.PILOTSUITE_EXPECT_ORIGINAL_RULE_EDITOR;
  let editorProof='allow',editorScope='own',releaseEditorProof;
  const capRange=process.env.PILOTSUITE_EXPECT_MODERN_CAP_RANGE==='1';
  let capReply='valid';
  const modernCap=process.env.PILOTSUITE_EXPECT_MODERN_AFTERRUN_CAP==='1';
  const helper='input_number.minutes_fixture',rule='automation.afterrun_fixture';
  const helperContext='synthetic-helper-context',stamp='2026-01-01T12:00:00.000Z';
  const state=(entity_id,value,attributes={})=>({entity_id,state:value,attributes});
  const stored={
   [anchor]:state(anchor,'off',{device_class:'occupancy',friendly_name:officeName}),
   [light]:state(light,'off',{friendly_name:'Testlicht',brightness:88}),
   [inherited]:state(inherited,'off',{friendly_name:'Nicht direkt'}),
   [group]:state(group,'off',{friendly_name:'Gruppenlicht',entity_id:[light]}),
  };
  if(ruleEditor||ruleSceneSections)stored[rule]=state(rule,'on',{id:'fixture-rule',friendly_name:'Nachlaufregel'});
  if(cameraOriginal)stored[originalEntity]=state(originalEntity,'idle',{friendly_name:'Testkamera'});
  if(appStoreOriginal)stored[updateFixture]={...state(updateFixture,'on',{installed_version:'0.1.0-alpha.135',latest_version:'0.1.0-alpha.999',supported_features:29,in_progress:false}),last_updated:updateStamp,context:{id:updateContext}};
  const cameraWatch=cameraZone||cameraSemantic?{scope_watch:{schema:'pilotsuite/camera-watch/1',entity_ids:[anchor,originalEntity],
   registry_ids:['anchor-id','camera-id'],area_ids:['office-area'],device_ids:['camera-device'],label_ids:['habitus_zone','office']}}:{};

  if(manualMode)stored[manualHelper]={...state(manualHelper,'off',{friendly_name:'Manueller Modus'}),last_updated:stamp,last_changed:stamp,context:{id:'fixture-manual'}};
  if(percentTrigger)stored[percentHelper]=state(percentHelper,'40',{friendly_name:'Zielwert Arbeitszimmer',unit_of_measurement:'%',editable:true,min:0,max:100,step:5});
  if(luxCondition){stored[luxHelper]=state(luxHelper,'25',{friendly_name:'Original-Lux-Grenze',unit_of_measurement:'lx',min:0,max:100,step:5});stored[luxSensor]=state(luxSensor,'10',{friendly_name:'Luxsensor',device_class:'illuminance',unit_of_measurement:'lx'});}
  if(coverRead)stored[coverEntity]=state(coverEntity,'open',{friendly_name:'Testbeschattung',device_class:'shade',current_position:40,supported_features:15});
  if(fanDialog)stored[originalEntity]={...state(originalEntity,'off',{friendly_name:'Testlüfter',supported_features:48,percentage:0}),context:{id:'fan-initial'},last_updated:stamp,last_changed:stamp};
  if(vacuumOriginal)stored[originalEntity]={...state(originalEntity,'docked',{friendly_name:'Teststaubsauger',...(vacuumDialog?{supported_features:7}:{})}),last_changed:stamp};
  if(climateOriginal)stored[originalEntity]=state(originalEntity,'heat',{friendly_name:'Testthermostat',supported_features:1,...(climateDialog?{min_temp:10,max_temp:30,temperature:21,current_temperature:20}:{})});
  if(mediaOriginal)stored[originalEntity]={...state(originalEntity,'playing',{friendly_name:'Testlautsprecher',
    ...(mediaDialog?{media_title:'Testtitel',source:'Radio',volume_level:.25}:{})}),last_updated:stamp};
  if(sensorOriginal)stored[originalEntity]=sensorBinary?state(originalEntity,'on',{friendly_name:'Testbewegung',device_class:'motion'}):state(originalEntity,'21.5',{friendly_name:'Testtemperatur',device_class:'temperature',unit_of_measurement:'°C'});
  const unreviewedBinary='binary_sensor.fixture_unreviewed_door';
  if(sensorBinary)stored[unreviewedBinary]=state(unreviewedBinary,'on',{friendly_name:'Nicht geprüfte Tür',device_class:'door'});
  const sensorRows=()=>sensorBinary?[{entity:originalEntity,name:'Testbewegung',state:'on',unit:null},
    {entity:unreviewedBinary,name:'Nicht geprüfte Tür',state:'on',unit:null}]:[{entity:originalEntity,name:'Testtemperatur',state:'21.5',unit:'°C'}];
  if(afterrun||modernCap){
   stored[anchor].state='on';
   stored[helper]={...state(helper,modernCap?'12':'10',{friendly_name:modernCap?'Nachlauf Obergrenze':'Nachlauf Basis',unit_of_measurement:'min',min:5,max:30,step:1}),
    context:{id:helperContext},last_updated:stamp};
   stored[rule]=state(rule,'on',{id:'fixture-rule',friendly_name:'Nachlaufregel'});
  }
  if(sceneMode||brainSceneSearch){
   if(sceneMode==='modern-live')stored[light].attributes.supported_color_modes=['onoff'];
   if(sceneMode==='modern-draft')stored[light].attributes.supported_color_modes=['brightness'];
   stored[nativeScene]=state(nativeScene,'unknown',{friendly_name:'Gespeicherte Testszene'});
   stored[dashboardScene]=state(dashboardScene,'unknown',{friendly_name:'Dashboard-Testszene'});
   stored['scene.foreign']=state('scene.foreign','unknown',{friendly_name:'Fremde Testszene'});
  }
  if(pathCue){
   // The scoped topology below already admits these exact automation IDs.
   // Their current enabled interval must strictly predate the timer report.
   // No configuration, role or membership is granted by a State sample.
   const enabledAt=new Date(Date.parse(reports)-60000).toISOString();
   stored[rule]={...state(rule,'on',{friendly_name:'Nachlaufregel'}),last_changed:enabledAt,last_updated:enabledAt};
   if(startupPaths)stored[idleRule]={...state(idleRule,'on',{friendly_name:'Nur aktivierte Regel'}),last_changed:enabledAt,last_updated:enabledAt};
   stored[timerId]={...state(timerId,'active',{finishes_at:expires}),last_updated:reports,context:{id:'timer-path-context'}};
   if(startupPaths)stored[idleTimer]={...state(idleTimer,'idle',{finishes_at:expires}),last_updated:reports,context:{id:'idle-context'}};
   stored[light]={...state(light,'on',{friendly_name:'Testlicht'}),last_updated:reports,context:{id:'light-path-context'}};
  }
  const entry=(id,entity_id,labels,platform='protocol_test')=>({id,entity_id,labels,platform});
  const registry={
   [anchor]:entry('anchor-entry',anchor,['habitus_zone','office']),
   [light]:entry('light-entry',light,['office','lighting']),
   [inherited]:entry('inherited-entry',inherited,['lighting']),
   [group]:entry('group-entry',group,['office'],'group'),
  };
  if(motionPair){
   stored[kitchen]=state(kitchen,'off',{device_class:'occupancy',friendly_name:'Laborküche'});
   stored[motionA]=state(motionA,'off',{device_class:'motion',friendly_name:'Bewegung Büro'});
   stored[motionB]=state(motionB,'off',{device_class:'motion',friendly_name:'Bewegung Küche'});
   Object.assign(registry,{
    [kitchen]:entry('kitchen-entry',kitchen,['habitus_zone','kitchen']),
    [motionA]:entry('motion-a-entry',motionA,['office']),
    [motionB]:entry('motion-b-entry',motionB,['kitchen']),
   });
  }
  if(inlineHistory){
   for(const row of inlineRows){stored[row.entity]=state(row.entity,String(row.value),{friendly_name:row.name,device_class:row.kind==='coverage'?undefined:row.kind,unit_of_measurement:row.unit});registry[row.entity]=entry(row.entity+'-entry',row.entity,['office']);}
  }
  if(miniTop||existingObservation){
   stored[kitchen]=state(kitchen,'off',{device_class:'occupancy',friendly_name:'Laborküche'});
   registry[kitchen]=entry('kitchen-entry',kitchen,['habitus_zone','kitchen']);
  }
  const passiveLights=passiveScene?Array.from({length:6},(_,i)=>'light.passive_'+i):[];
  if(passiveScene){
   registry[anchor].area_id='office-area';registry[anchor].labels.push('lighting');
   for(const [i,id] of passiveLights.entries()){stored[id]=state(id,i===4?'unavailable':'on',{friendly_name:'Passiv '+i,brightness:128,...(i===3?{restored:true}:{})});registry[id]=entry('passive-'+i,id,['office',...(i===5?['bath']:[])]);}
  }
  if(sceneCapture){
   stored[high]=state(high,'on',{friendly_name:'Arbeitslicht',brightness:179});
   registry[high]=entry('high-entry',high,['office']);
  }
  if(partialTimeline){
   stored[high]=state(high,'unknown',{friendly_name:'Nicht erreichbare Leuchte'});
   registry[high]=entry('high-entry',high,['office']);
  }
  let lightPrepared=null,commandNumber=0,originalRevoked=false;
  let holdSensorDetail=false,releaseSensorDetail=null;
  const controlIds=brainDevices?[light,socketId]:[light];
  const controlRevision=id=>id===light?'fixture-light-revision':'fixture-socket-revision';
  if(brainControl){
   if(brainDevices){
    stored[socketId]=state(socketId,'on',{friendly_name:'Teststeckdose',device_class:'outlet'});
    stored[light].attributes.supported_color_modes=['brightness'];
   }
   for(const id of controlIds)if(!pathCue||id!==light)Object.assign(stored[id],{context:{id:'fixture-baseline-'+id},last_updated:'2026-01-03T10:00:00+00:00'});
   stored['light.foreign']=state('light.foreign','off',{friendly_name:'Nicht zugeordnet'});
  }
  if(powerReadings){
   stored[socketId]=state(socketId,'on',{friendly_name:'Teststeckdose',device_class:'outlet'});
   const put=(id,value,device_class,unit,flags={})=>stored[id]=state(id,value,{friendly_name:id,device_class,unit_of_measurement:unit,...flags});
   put('sensor.power_now','12.5','power','W');
   put('sensor.energy_total','24.7','energy','kWh',{state_class:'total_increasing'});
   put('sensor.bad_unit','5','energy','W',{state_class:'total'});
   put('sensor.unavailable','unavailable','power','W');
   put('sensor.foreign_watts','900','power','W');
  }
  if(zoneMedia){stored[zoneTv]={...state(zoneTv,'playing',{friendly_name:'Fixture TV',device_class:'tv',source:'HDMI 1',source_list:['HDMI 1','Streaming'],volume_level:.25,supported_features:mediaCommon?4:1024,...(mediaCommon?{media_title:'Fixture Titel',source_list:['HDMI 1','Streaming','HDMI 3 · '+('Langer bestätigter Quellenname '.repeat(3)).trim()]}:{})}),last_updated:stamp};
   stored[zoneReceiver]=mediaCommon?{...state(zoneReceiver,'playing',{friendly_name:'Test Sonos',media_title:'Sonos Titel',source:'Radio',volume_level:.4}),last_updated:stamp}:
    {...state(zoneReceiver,'off',{friendly_name:'Andere Medienentität',device_class:'tv'}),last_updated:stamp};}
  const fixtureLights=sceneCapture||partialTimeline?[light,inherited,group,high]:[light,inherited,group,...passiveLights];
  const fixtureMembers=manualMode?[...fixtureLights,manualHelper]:percentTrigger?[...fixtureLights,percentHelper]:luxCondition?[...fixtureLights,luxHelper]:fanDialog?[...fixtureLights,originalEntity]:zoneMedia?[...fixtureLights,zoneTv,zoneReceiver]:brainDevices||powerReadings?[...fixtureLights,socketId]:fixtureLights;
  const exactScope=[anchor,...[...fixtureLights].sort()];
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  if(cameraCase)browser.on('disconnected',()=>{cameraBrowserEvents=Math.min(2,cameraBrowserEvents+1);});
  const width=Number(process.env.PILOTSUITE_EDITOR_TEST_WIDTH||process.env.PILOTSUITE_LEGACY_HABITUS_VIEWPORT||320);
  const context=await browser.newContext({hasTouch:width<800,viewport:{width,height:900},...(versionMode?{serviceWorkers:'block'}:{})});
  if(cameraCase){cameraContext=context;context.on('close',()=>{cameraContextEvents=Math.min(2,cameraContextEvents+1);});}
  const styxBrainNetwork=[];
  if(brainStyxMode){
   await context.route(new URL('api/v1/chat/settings',app).href,route=>{
    styxBrainNetwork.push('settings:'+route.request().method());
    return route.fulfill({json:{primary:null,fallback:null,revision:'fixture',default_local_model:'fixture:1',
      providers:{ollama_local:{status:'ready',models:['fixture:1']},ollama_cloud:{status:'not_configured',models:[]},openai:{status:'not_configured',models:[]}},recommendations:[]}});
   });
   for(const resource of ['api/v1/chat','api/v1/chat/models','api/v1/chat/connections','api/v1/chat/hermes-models'])
    await context.route(new URL(resource,app).href,route=>{styxBrainNetwork.push(resource+':'+route.request().method());return route.abort();});
  }

  // Automatic zone history is a different read from sensor charts, dimming,
  // motion or afterrun analysis: exact 2h, anchor + direct lights, compact payload.
  const zoneTimelineRead=row=>row.type==='history/history_during_period'&&row.minimal_response===true&&row.no_attributes===true&&
    row.include_start_time_state===false&&row.significant_changes_only===false&&Date.parse(row.end_time)-Date.parse(row.start_time)===7200000;
  const otherHistoryRead=row=>row.type==='history/history_during_period'&&!zoneTimelineRead(row);
  const calls=[],subscriptions=new Map(),nativeSwaggerVisits=[],brainOriginalVisits=[];
  const pathDiagnostic=pathTransport&&process.env.PS_PATH_TRANSPORT_DIAGNOSTIC==='1';
  const pathDiagnosticStart=process.hrtime.bigint();let pathPhase='before-connect';
  const pathMark=phase=>{pathPhase=phase;if(pathDiagnostic)console.log('pathTransport phase '+JSON.stringify({phase,ms:Number((process.hrtime.bigint()-pathDiagnosticStart)/1000000n)}));};
  const cameraRequests=[];let cameraRevokeAfterSnapshot=false,holdCameraAccess=false,releaseCameraAccess=null,cameraInvalidNext=false;
   // All six actual semantic grants have distinct physical paths; logical
   // same-path lifecycle remains in the unchanged official camera-detail suites.
   const cameraLifecycle=cameraSemantic?{streams:0,phase:'idle',epoch:null,intent:null,snapshotIntent:null,completed:[],requests:[],notify:null}:null;
   cameraLifecycleRef=cameraLifecycle;
  if(cameraOriginal){
   context.on('request',request=>{
    const url=new URL(request.url());
    if(!/camera_proxy|\/api\/hls\//.test(url.pathname))return;
    cameraRequests.push(request.url());
     if(cameraLifecycle)cameraEpochObservedRequest(cameraLifecycle,cameraGateway,request,app.origin,'/api/camera_proxy/'+originalEntity);
    });
    if(cameraLifecycle){
     const media=request=>/camera_proxy|\/api\/hls\//.test(new URL(request.url()).pathname);
     const receiptFor=request=>cameraLifecycle.requests.find(r=>r.request===request);
     const eligible=r=>r?.kind==='camera-snapshot'?cameraLifecycle.snapshotIntent===r.permit&&cameraLifecycle.phase===r.phase:
       r?.kind==='epoch-playlist'&&cameraLifecycle.epoch?.ordinal===r.epoch&&['authorized','retiring','retired'].includes(cameraLifecycle.phase);
     context.on('response',response=>{
      const request=response.request();if(!media(request))return;
      const r=receiptFor(request);
      if(!eligible(r)||r.responseCount!==0||r.terminalCount!==0||r.epoch!==0&&cameraLifecycle.phase!=='authorized'){
       cameraGateway.fault();return;
      }
      r.responseCount=1;r.responseReference=response;r.responseEvidence=cameraResponseEvidence(response,r.request,r.frame);
      cameraLifecycle.notify?.();
     });
     const terminal=(request,kind)=>{
      if(!media(request))return;
      const r=receiptFor(request);
      if(!eligible(r)||r.terminalCount!==0){cameraGateway.fault();return;}
      r.terminalCount=1;r.terminal=kind;r.terminalPhase=cameraLifecycle.phase;
      if(r.epoch>0&&kind==='finished'&&r.terminalPhase==='authorized'&&cameraSyntheticResponse(r))
       void cameraReadServerAddress(r).then(()=>cameraLifecycle.notify?.(),()=>{cameraGateway.fault();});
      cameraLifecycle.notify?.();
     };
     context.on('requestfinished',request=>terminal(request,'finished'));
     context.on('requestfailed',request=>terminal(request,
       ['Load request cancelled','cancelled'].includes(request.failure()?.errorText)?'cancelled':'other-failure'));
    }
    await context.route(app.origin+'/api/camera_proxy/'+originalEntity,route=>{
     if(cameraLifecycle){
      const permit=cameraLifecycle.snapshotIntent,request=route.request(),receipt=cameraLifecycle.requests.find(r=>r.request===request);
      assert(permit&&receipt===permit.row&&receipt.kind==='camera-snapshot'&&receipt.permit===permit&&receipt.epoch===0&&
       permit.current()&&permit.phase===cameraLifecycle.phase&&receipt.routeCount===0&&receipt.routePhase===null,
       'exact already observed deliberate snapshot before local fixture response');
      receipt.routeCount=1;receipt.routePhase=cameraLifecycle.phase;cameraLifecycle.notify?.();
     }
     assert.equal(route.request().method(),'GET');assert.equal(route.request().headers().authorization,'Bearer isolated-fixture-access');
    assert.equal(new URL(route.request().url()).search,'');
    if(cameraRevokeAfterSnapshot){cameraRevokeAfterSnapshot=false;originalRevoked=true;}
    const broken=cameraInvalidNext;cameraInvalidNext=false;return route.fulfill({contentType:'image/png',headers:{date:'Sat, 01 Jan 2000 00:00:00 GMT',age:'86400'},body:broken?Buffer.from([1,2,3]):Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAJElEQVR4nGMQ2bKTpohh1IJRC0YtGLVg1IJRC0YtGLVgaFgAAPG2gz2WlWA3AAAAAElFTkSuQmCC','base64')});
   });
    // Non-semantic camera cases retain their original browser-only route.
    // The four semantic cases admit no Playwright HLS route or generated GET.
    if(!cameraLifecycle)await context.route(app.origin+'/api/hls/'+'a'.repeat(64)+'/master_playlist.m3u8',async route=>{
     await new Promise(resolve=>setTimeout(resolve,2000));await route.abort().catch(()=>{});
    });
   await context.addInitScript(()=>{
    const canPlay=HTMLMediaElement.prototype.canPlayType;
    HTMLMediaElement.prototype.canPlayType=function(type){return type==='application/vnd.apple.mpegurl'?'maybe':canPlay.call(this,type);};
    HTMLMediaElement.prototype.play=function(){return Promise.resolve();};
   });
  }
  if(brainDevices||modernBrainOriginal)await context.route(url=>url.origin===app.origin&&url.pathname==='/'&&url.searchParams.has('more-info-entity-id'),route=>{
   brainOriginalVisits.push({method:route.request().method(),url:route.request().url()});
   return route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset=utf-8><h1>Isoliertes Originalgerät</h1>'});
  });
  if(swaggerMode)await context.route(url=>url.origin===app.origin&&url.pathname==='/pilotsuite-swagger',route=>{
   nativeSwaggerVisits.push({method:route.request().method(),url:route.request().url()});
   return route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset=utf-8><h1>Isolierte native Lichtprüfung</h1>'});
  });
  const capScope={anchor,rule,helper,path:'action/0/choose/6/sequence/0'};
 let capProofPending=false,releaseCapProof,capOriginalScope={...capScope,maximum:11};
 let releaseLateCap=null;
  const gapHistory=process.env.PILOTSUITE_EXPECT_LEGACY_GAP_HISTORY==='1';
  let delayGapHistory=false,releaseGapHistory;
  let active;
  const recoveryTest=process.env.PILOTSUITE_TEST_NATIVE_RECOVERY;let recoveryActor='fixture-actor',recoveryAuthInvalid=false,recoveryRefreshWait=null;
  const refreshRequests=[];let socketCount=0;
  const reloadAuth=process.env.PILOTSUITE_EXPECT_AUTH_RELOAD==='1';
  const rulesAuth=process.env.PILOTSUITE_EXPECT_RULES_AUTH_RETURN==='1';
  let authOutcome='code',authorizeRequests=0,tokenExchanges=0;
  if(!versionMode)await context.route(app.origin+'/auth/authorize?**',route=>{
   const request=new URL(route.request().url()),callback=new URL(request.searchParams.get('redirect_uri'));
   authorizeRequests++;callback.searchParams.set('state',request.searchParams.get('state'));
   callback.searchParams.set(authOutcome,authOutcome==='code'?'isolated-fixture-code':'access_denied');
   return route.fulfill({contentType:'text/html',body:`<meta http-equiv="refresh" content="0;url=${callback.href.replaceAll('&','&amp;')}">`});
  });
  if(!versionMode)await context.route(app.origin+'/auth/token',async route=>{
   const params=new URLSearchParams(route.request().postData()??'');
   if(params.get('grant_type')==='refresh_token'){
    assert(recoveryTest);assert.equal(params.get('client_id'),app.origin+app.pathname);assert.equal(params.get('refresh_token'),'isolated-fixture-refresh');
    refreshRequests.push('own-fixture-grant');
    if(recoveryTest==='denied')return route.fulfill({status:403,json:{error:'access_denied'}});
    if(recoveryTest==='route')await new Promise(resolve=>{recoveryRefreshWait=resolve;});
    return route.fulfill({json:{access_token:'isolated-fixture-new-access',expires_in:60}}).catch(()=>{});
   }
   tokenExchanges++;return route.fulfill({json:{access_token:'isolated-fixture-access',expires_in:60,...(recoveryTest?{refresh_token:'isolated-fixture-refresh'}:{})}});
  });
  if(!versionMode)await context.routeWebSocket(app.origin.replace('http','ws')+'/api/websocket',socket=>{
   active=socket;socketCount++;socket.send(JSON.stringify({type:'auth_required'}));
   socket.onMessage(msg=>{
    const row=JSON.parse(msg);calls.push(row);
    if(pathDiagnostic&&['pilotsuite_single_action/workspace','pilotsuite_single_action/brain_topology','pilotsuite_single_action/brain_runs'].includes(row.type))
     console.log('pathTransport wire '+JSON.stringify({phase:pathPhase,ms:Number((process.hrtime.bigint()-pathDiagnosticStart)/1000000n),type:row.type,id:Number.isSafeInteger(row.id)?row.id:null,anchor:row.anchor===anchor?anchor:row.anchor==null?null:'other'}));
    if(row.type==='auth'){socket.send(JSON.stringify({type:recoveryAuthInvalid?'auth_invalid':'auth_ok'}));return;}
    const send=(result,error)=>socket.send(JSON.stringify({id:row.id,type:'result',success:!error,result,error}));
    if(row.type==='auth/current_user')send({id:recoveryActor,is_admin:!labelsDenied});
    else if(recoveryTest&&row.type==='pilotsuite_single_action/confirm'&&row.proof==='synthetic-never-apply')return;
    else if(row.type==='subscribe_events'){subscriptions.set(row.event_type,row.id);send(null);}
    else if(row.type==='unsubscribe_events'){
     for(const [type,id] of subscriptions)if(id===row.subscription)subscriptions.delete(type);
     send(null);
    }
    else if(row.type==='get_config')send({time_zone:'Europe/Berlin',...(climateDialog?{unit_system:{temperature:'°C'}}:{})});
    else if(row.type==='get_states')send(Object.values(stored));
    else if((cameraZone||cameraSemantic)&&holdCameraAccess&&row.type==='pilotsuite_single_action/zone_camera_access'){
     assert.equal(row.anchor,anchor);assert.equal(row.entity,originalEntity);holdCameraAccess=false;
     releaseCameraAccess=()=>send({anchor,entity:originalEntity,authorized:true,revision:'fixture-camera-revision',canStream:true,...cameraWatch});
    }
    else if(cameraOriginal&&['pilotsuite_single_action/zone_camera_access','pilotsuite_single_action/zone_camera_stream'].includes(row.type)){
     assert.equal(row.anchor,anchor);assert.equal(row.entity,originalEntity);
     if(originalRevoked){send(undefined,{code:'unavailable',message:'fixture denied'});return;}
     if(row.type.endsWith('/zone_camera_stream')){
      assert.equal(row.revision,'fixture-camera-revision');
      if(cameraLifecycle){
       const frame=host.mainFrame(),actor=recoveryActor;
       const current=()=>active===socket&&recoveryActor===actor&&host.mainFrame()===frame&&!originalRevoked&&
        tokenExchanges===1&&authorizeRequests===1&&socketCount===1&&context.pages().length===1;
       cameraEpochGrant(cameraLifecycle,cameraGateway,{row,socket,frame,actor,current,send,origin:app.origin,anchor,entity:originalEntity});
       return;
      }
      send({anchor,entity:originalEntity,revision:row.revision,authorized:true,path:'/api/hls/'+'a'.repeat(64)+'/master_playlist.m3u8'});
     }
     else send({anchor,entity:originalEntity,revision:'fixture-camera-revision',authorized:true,canStream:true,...cameraWatch});
    }
    else if(row.type==='config/entity_registry/get_entries')send(Object.fromEntries(row.entity_ids.map(id=>[id,registry[id]])));
    else if(passiveScene&&row.type==='config/area_registry/list'){
     const reply=()=>send([{area_id:'office-area',labels:['office']},{area_id:'bath-area',labels:['bath']}]);
     if(passiveDenied)send(undefined,{code:'unauthorized',message:'fixture denied'});else if(holdPassiveArea){holdPassiveArea=false;releasePassiveArea=reply;}else reply();
    }
    else if(passiveScene&&row.type==='config/label_registry/list')send(['office','bath','habitus_zone','lighting'].map(label_id=>({label_id})));
    else if(row.type==='config/label_registry/list'&&labelListTest){
     if(labelListDenied)send(undefined,{code:'unauthorized',message:'fixture denied'});
     else send([{label_id:'office',name:'Arbeitsbereich'},{label_id:'terrace',name:'Terrasse'},{label_id:'living',name:'Wohnzimmer'},...(addedLabel?[addedLabel]:[])]);
    }
    else if(row.type==='config/label_registry/create'&&labelCreateTest){
     assert.equal(row.name,'Testlabel aus PilotSuite');
     assert.equal(addedLabel,null);
     addedLabel={label_id:'new_test',name:row.name};send(addedLabel);
    }
    else if(row.type==='pilotsuite_single_action/workspace_diagnostics'&&appStoreOriginal)
     send({core_version:'2026.12.3',integration_version:'0.1.10',native_entry:true,runtime_attested:true,native_protocol:3,
      app_store_entry:{source:'ha_update_entity',state:'available',entity_id:updateFixture,installed_version:'0.1.0-alpha.135',latest_version:'0.1.0-alpha.999'},
      app_store_original:{schema:'pilotsuite/native-store-original/1',entity:updateFixture,registry_id:'a'.repeat(32),installed_version:'0.1.0-alpha.135',latest_version:'0.1.0-alpha.999',features:29,reported:updateStamp,context:updateContext}});
    else if(row.type==='pilotsuite_single_action/workspace_diagnostics'&&sameIdMismatch)
     send({core_version:'2026.12.3',integration_version:versionMode==='version-only'?'0.1.10':expectedBuild.version,
      native_entry:true,runtime_attested:true,native_protocol:versionMode==='protocol-only'?2:expectedBuild.protocol,
      native_backend_build:expectedBuild.backend});
    else if(row.type==='pilotsuite_single_action/workspace_diagnostics'&&modernVersion)
     send({core_version:'2026.12.3',integration_version:expectedBuild.version,native_entry:true,runtime_attested:true,native_protocol:3,
      ...(versionMode==='modern-no-build'?{}:{native_backend_build:versionMode==='modern'?expectedBuild.backend:'f'.repeat(64)})});
    else if(row.type==='pilotsuite_single_action/workspace_diagnostics'&&versionMode==='unknown')
     send(undefined,{code:'unauthorized',message:'fixture denied'});
    else if(row.type==='pilotsuite_single_action/workspace_diagnostics'&&swaggerMode==='denied')
     send(undefined,{code:'unauthorized',message:'not permitted'});
    else if(row.type==='pilotsuite_single_action/workspace_diagnostics'&&swaggerMode&&swaggerMode!=='legacy')
     send({core_version:'fixture',integration_version:'fixture',native_entry:true,
      swagger:swaggerMode!=='no-panel',light_http:swaggerMode!=='no-http'});
    else if(row.type==='pilotsuite_single_action/workspace_diagnostics'&&(aiLocalMode||brainStyxMode==='modern'||registrySearchMode==='modern'||miniPaths||observedHistory||modernCap||modernBrainOriginal||ruleEditor==='modern'||pathTransport||startupPaths||miniTop==='modern'||powerReadings==='modern'||anatomyBound||miniControl==='modern'||zoneMedia==='modern'))
     send({core_version:'2026.12.2',integration_version:'fixture-modern',native_entry:true});
    else if(row.type==='pilotsuite_single_action/workspace_diagnostics'&&
     (editorMode?.startsWith('native')||sceneMode?.startsWith('modern')))
     send({core_version:'fixture',integration_version:'fixture',native_entry:editorMode!=='native-no-entry'});
    else if(aiLocalMode&&row.type==='pilotsuite_single_action/ai_task_catalogue'){
     assert.deepEqual(Object.keys(row).filter(k=>!['type','id'].includes(k)),[]);
     send({status:'catalogue',execution_available:false,persistence_available:false,candidates:[],local_profiles:[
      {capability:'generate_data',status:'not_enabled'},{capability:'generate_image',status:'provider_missing'},{capability:'evaluate',status:'not_enabled'}]});
    }
    else if(row.type==='pilotsuite_single_action/workspace'&&editorMode==='stock')
     send(undefined,{code:'unknown_command',message:'not installed in fixture'});
    else if((brainStyxMode==='legacy'||registrySearchMode==='legacy'||(brainControl&&!miniControl&&!pathTransport)||miniControl==='legacy'||miniTop==='legacy'||powerReadings==='legacy'||zoneMedia==='legacy')&&row.type==='pilotsuite_single_action/workspace'&&
     ['include_device_scope','include_zone_membership_review'].some(key=>Object.hasOwn(row,key)))
     send(undefined,{code:'invalid_format',message:'Unsupported in legacy companion'});
    else if(registrySearchMode&&row.type==='pilotsuite_single_action/workspace'&&row.include_brain_search===true){
     assert.equal(registrySearchMode,'modern');assert.equal(row.anchor,undefined);
     send({brain_search:{partial:false,scopes:[{anchor,members:[{entity:light,name:'Testlicht'}],rules:[],devices:[]}]}});
    }
    else if(inlineHistory&&row.type==='pilotsuite_single_action/workspace'&&row.include_history_sources===true){
     assert.equal(row.anchor,anchor);inlineProofReads++;
     send({subrooms:inlineRooms(),history_sources:inlineHistory==='revoked'&&inlineProofReads>1?[]:inlineRows.filter(item=>inlineHistory!=='unproven-lux'||item.entity!==lux)});
    }
    else if(sensorPinned&&row.type==='pilotsuite_single_action/workspace'&&row.include_history_sources===true){
     assert.equal(row.anchor,anchor);
     send({history_sources:originalRevoked?[]:sensorRows()});
    }
    else if(motionPair&&row.type==='pilotsuite_single_action/workspace'&&row.include_history_sources===true){
     assert([anchor,kitchen].includes(row.anchor));
     const entity=row.anchor===anchor||sharedMotion?motionA:motionB;
     send({zone:row.anchor===anchor?'Laborbüro':'Laborküche',presence:'off',
      history_sources:[{entity,name:stored[entity].attributes.friendly_name,state:'off',unit:null}]});
    }
    else if(delaySettings&&row.type==='pilotsuite_single_action/workspace'&&row.anchor===anchor&&
            row.include_rule_parameters===true){
     delaySettings=false;releaseSettings=()=>send({zone:'Verspätete Einstellungen',presence:'off',members:[],sensors:{items:[]}});
    }
    else if(row.type==='pilotsuite_single_action/zone_activity'&&observedHistory){
     assert.equal(row.anchor,anchor);const at='2026-01-01T10:00:00Z';
     send({zone:anchor,revision:at,timeline:[],actions:[],habitus_observed:{schema:'pilotsuite/habitus-observed-recorder/1',source:'ha_recorder',
       start:'2026-01-01T08:00:00Z',end:at,light_entities:2,series_with_known_gaps:1,presence_starts:3,light_ons:4,
       starts_with_near_light_on:2,near_light_ons:3,coverage_confirmed:false,origin:'unknown'}});
    }
    else if(existingObservation&&row.type==='pilotsuite_single_action/manual_light_observation'){
     assert.equal(row.operation,'read');assert([anchor,kitchen].includes(row.anchor));
     const answer=()=>observationMissing||row.anchor===kitchen?send(undefined,{code:'unavailable',message:'fixture no observation'}):
      send({status:'observing',positive_count:3,attested_arrival_count:2,complete_coverage:false,arrival_draft_readiness:{minimum_distinct_completed_arrivals:3,targets:[{entity:light,attested_completed_arrivals:3,ready_for_review:true}]}});
     if(observationHold){observationHold=false;observationAnswer=answer;}else answer();
    }
    else if(existingObservation&&row.type==='pilotsuite_single_action/workspace'&&row.anchor===kitchen){
     send({zone:'Laborküche',anchor:kitchen,presence:'off',members:[],sensors:{items:[],truncated:false},manual_light_observation:true});
    }
    else if(navigationContract&&row.type==='pilotsuite_single_action/workspace'&&row.anchor===kitchen){
     send({zone:'Laborküche Zonenpräsenz',anchor:kitchen,presence:'off',members:[],sensors:{items:[],truncated:false},
      zone_membership_review:{schema:'pilotsuite/zone-membership-review/1',anchor:kitchen,candidates:[],suggestions:[]}});
    }
    else if(sensorSemantic&&holdSensorDetail&&row.type==='pilotsuite_single_action/workspace'&&row.anchor===anchor&&!row.include_history_sources){
     holdSensorDetail=false;releaseSensorDetail=()=>send({zone:officeName,anchor,presence:stored[anchor].state,
      members:[],sensors:{items:[{entity:originalEntity,name:'Testtemperatur',state:'21.5',unit:'°C'}],truncated:false}});
    }
    else if(row.type==='pilotsuite_single_action/workspace')send(row.anchor===anchor?{
     zone:officeName,...((brainControl&&!pathTransport)?{}:{anchor}),...(anatomyBound?{visual_id:visualOffice,visual_instance_id:scopedInstance,...(anatomyShared?{visual_slot_mapping:sharedProjection(scopedInstance,[visualOffice])}:{})}:{}),presence:stored[anchor].state,subrooms:inlineRooms(),scenes:brainSceneSearch?(brainSceneRevoked?[]:sceneRows):sceneMode?sceneRows:[],thermostats:climateOriginal&&!originalRevoked?[{entity:originalEntity,name:'Testthermostat',revision:'a'.repeat(64)}]:[],vacuums:vacuumOriginal&&!originalRevoked?[{entity:originalEntity,name:'Teststaubsauger',state:stored[originalEntity].state,revision:'a'.repeat(64),actions:vacuumDialog?[...vacuumActions]:[]}]:[],
     ...(existingObservation?{manual_light_observation:true}:{}),
     members:fixtureMembers.filter(entity=>!originalRevoked||entity!==(fanDialog?originalEntity:light))
      .map(entity=>({entity,name:stored[entity].attributes.friendly_name})),
     ...(zoneMedia==='modern'&&row.include_device_scope===true?{device_scope:mediaCommon?{
      players:[zoneTv,zoneReceiver],devices:[{id:'fixture-tv',name:'Fixture TV',entities:[zoneTv]},{id:'fixture-sonos',name:'Test Sonos',entities:[zoneReceiver]}],
      media_capabilities:mediaCommonDenied?{}:{[zoneTv]:{pause:true,play:true,volume:true,source:true,turn_off:true,
        remote:{authorized:true,anchor,player:zoneTv,entity:'remote.fixture_tv',registry_id:'a'.repeat(32),keys:['home','back']}},[zoneReceiver]:{pause:true,play:true,volume:true}}
     }:{players:[zoneTv],media_capabilities:{[zoneTv]:{pause:true,play:true,volume_up:true,volume_down:true,source:true,turn_off:true}}}}:{}),
     ...(mediaOriginal&&row.include_device_scope===true?{device_scope:{players:originalRevoked?[]:[originalEntity],
      devices:[{id:'fixture-speaker',name:'Testlautsprecher',entities:multiDevice?[originalEntity,light]:[originalEntity]}],
      ...(mediaDialog?{media_capabilities:{[originalEntity]:{pause:true,play:true,volume:true},'media_player.foreign':{pause:true}}}:{})}}:{}),
     ...(fanDialog&&row.include_device_scope===true?{device_scope:{devices:[]}}:{}),
     ...(manualMode?(()=>{const mapping={helper:manualScope==='foreign'?'input_boolean.foreign':manualHelper,targets:[light],control:{revision:manualRevision,value:stored[manualHelper].state,reported:stored[manualHelper].last_updated}};
        return {manual_lighting:mapping,...(row.include_device_scope===true?{device_scope:{manual_lighting:mapping,devices:[]}}:{})};})():{}),
     ...(coverRead?{covers:[{entity:coverEntity,name:'Testbeschattung',kind:'shade',state:stored[coverEntity].state,position:stored[coverEntity].attributes.current_position,revision:'a'.repeat(64),original:true}],
       ...(row.include_device_scope===true?{device_scope:{devices:[{id:'shade-device',name:'Testbeschattung',entities:[coverEntity,'cover.foreign']}]}}:{})}:{}),
     ...(climateOriginal&&row.include_device_scope===true?{device_scope:{devices:[{id:'fixture-thermostat',name:'Testthermostat',entities:[originalEntity]}]}}:{}),
     ...(vacuumOriginal&&row.include_device_scope===true?{device_scope:{devices:[{id:'fixture-cleaner',name:'Teststaubsauger',entities:[originalEntity]}]}}:{}),
     ...(miniControl==='modern'&&row.include_device_scope===true?{device_scope:{devices:[
      {id:'mini-light',name:'Mini Licht',entities:[light]}, {id:'mini-outlet',name:'Mini Steckdose',entities:[socketId]},
      {id:'mini-foreign',name:'Mini Fremd',entities:['light.foreign']}
     ]}}:{}),
     ...(powerReadings==='modern'&&row.include_device_scope===true?{device_scope:{devices:[
      {id:'fixture-power',name:'Teststeckdose',entities:[socketId,'sensor.power_now','sensor.energy_total','sensor.bad_unit','sensor.unavailable']},
      {id:'fixture-foreign',name:'Fremdgerät',entities:['sensor.foreign_watts']}
     ]}}:{}),
     ...(cameraOriginal&&row.include_device_scope===true?{device_scope:{cameras:originalRevoked?[]:[originalEntity],
      devices:[{id:'fixture-camera',name:'Testkamera',entities:[originalEntity]}]}}:{}),
     ...(inlineHistory&&!genericInline?{readings:inlineRows,readings_origin:'existing_zone_summary'}:{}),
     sensors:{items:inlineHistory?inlineRows.map(item=>({...item,state:String(item.value)})):sensorOriginal&&!originalRevoked?sensorRows():[],truncated:false},
     ...(reportClockApp?{visual_id:'registry:'+'a'.repeat(32),label_membership:{truncated:false,items:[{entity:originalEntity,relation:'assignment',label_ids:['office']}]},
       sensor_report_times:{schema:'pilotsuite/zone-sensor-report-times/1',basis:'ha_state_machine_timestamps_only',anchor,owner_registry_id:'a'.repeat(32),evaluated_at:'2026-12-24T05:10:04.123456+00:00',
       coverage:'complete_authorized_roster',truncated:false,items:[{entity:originalEntity,registry_id:'b'.repeat(32),state_status:'reported',time_status:'observed',
       last_changed:'2026-12-24T05:10:01.123456+00:00',last_updated:'2026-12-24T05:10:02.123456+00:00',last_reported:'2026-12-24T05:10:03.123456+00:00'}]}}:{}),
     rule_parameters:percentTrigger?[{entity:percentHelper,rule:percentRule,name:'Zielwert Arbeitszimmer',rule_name:'Zielwert geändert',kind:'percent_trigger',percent:Number(stored[percentHelper].state),unit:'%',config_revision:percentRevision,binding_revision:'b'.repeat(64)}]:luxCondition?[{entity:luxHelper,rule:luxRule,name:'Original-Lux-Grenze',rule_name:'Licht bei Dunkelheit',kind:'lux_condition',lx:Number(stored[luxHelper].state),unit:'lx',condition_scope:'global',condition_index:0,condition_sensor:luxSensor,condition_bound:'below',config_revision:luxRevision,binding_revision:'b'.repeat(64)}]:afterrun?[{entity:helper,rule,name:'Nachlauf Basis',rule_name:'Nachlaufregel'}]:[],
     ...(modernCap?{afterrun_cap_locations:true}:{}),
     ...(editorMode?.startsWith('native')&&row.include_zone_membership_review===true?{
      zone_membership_review:{schema:'pilotsuite/zone-membership-review/1',
       anchor:editorMode==='native-mismatch'?'binary_sensor.other':anchor,
       candidates:[{entity:light,name:'Testlicht',labels:[{id:'office',name:'Arbeitsbereich'},...(labelsHandoff?[{id:'terrace',name:'Terrasse'}]:[])]},
        {entity:newZoneMember,name:'Neue Zone Lampe',labels:addedZoneMember?[{id:'office',name:'Arbeitsbereich'}]:[]}],suggestions:[]},
      label_membership:{truncated:false,items:[{entity:light,label_ids:['office']},...(addedZoneMember?[{entity:newZoneMember,label_ids:['office']}]:[])]},
     }:{}),
    }:(anatomyBound?{zones:boundRoster??[{anchor,name:officeName,state:stored[anchor].state,visual_id:visualOffice}],visual_instance_id:instance,...(anatomyShared?{visual_slot_mapping:sharedProjection(instance,(boundRoster??[{visual_id:visualOffice}]).map(row=>row.visual_id))}:{})}:{zones:[{anchor,name:officeName,state:stored[anchor].state,...(brainSceneSearch?{search_scenes:sceneRows}: {})},...(miniTop||navigationContract||existingObservation?[{anchor:kitchen,name:navigationContract?'Laborküche Zonenpräsenz':'Laborküche',state:'off'}]:[]),...(motionPair?[{anchor:kitchen,name:presenceNames?'Außenbereich •\u202fZonenPräsenz\u2003':'Laborküche',state:'off'},...Array.from({length:11},(_,i)=>({anchor:'binary_sensor.fixture_zone_'+i,name:(presenceNames&&['Badbereich\tzoNENpräsenz •','Zonenpräsenz Archiv．','Zonenpräsenz'][i])||'Weiterer langer Habitus-Funktionsbereich '+i,state:'off'}))]:[])]}));
    else if(manualMode&&row.type==='pilotsuite_single_action/inspect'&&row.entity===manualHelper){assert.equal(row.anchor,anchor);send({entity:manualHelper,name:'Manueller Modus',zone:'Laborbüro',value:stored[manualHelper].state,revision:manualRevision,reported:stored[manualHelper].last_updated,context:'fixture-manual',actions:manualDenied?[]:['turn_on','turn_off']});}
    else if(manualMode&&row.type==='pilotsuite_single_action/preview'&&row.entity===manualHelper){assert.equal(row.anchor,anchor);assert.equal(row.action,'turn_on');assert.equal(row.revision,manualRevision);assert.equal(row.reported,stored[manualHelper].last_updated);assert(!manualDenied);send({proof:'fixture-manual-preview-only'});}
    else if(percentTrigger&&row.type==='pilotsuite_single_action/inspect'&&row.entity===percentHelper){assert.equal(row.anchor,anchor);send({entity:percentHelper,name:'Zielwert Arbeitszimmer',zone:'Laborbüro',value:stored[percentHelper].state,unit:'%',parameter:'set_percent',bounds:[0,100,5],revision:'b'.repeat(64)});}
    else if(luxCondition&&row.type==='pilotsuite_single_action/inspect'&&row.entity===luxHelper){assert.equal(row.anchor,anchor);send({entity:luxHelper,name:'Original-Lux-Grenze',zone:'Laborbüro',value:stored[luxHelper].state,unit:'lx',parameter:'set_lux',bounds:[0,100,5],revision:'b'.repeat(64)});}
    else if(fanDialog&&row.type==='pilotsuite_single_action/inspect'&&row.entity===originalEntity){
     assert.equal(row.anchor,anchor);const sample=stored[originalEntity];
     if(originalRevoked){send(undefined,{code:'unavailable',message:'fixture scope lost'});return;}
     send({revision:'fixture-fan-revision',entity:originalEntity,value:sample.state,context:sample.context.id,reported:sample.last_updated,
      action:sample.state==='off'?'turn_on':'turn_off',actions:fanDenied?[]:fanAllowed,name:'Testlüfter',zone:'Laborbüro',
      ...(fanAllowed.includes('set_percentage')?{parameter:'set_brightness',bounds:[1,100,1],brightness:100}:{} )});
    }
    else if(fanDialog&&row.type==='pilotsuite_single_action/preview'&&row.entity===originalEntity){
     assert.equal(row.anchor,anchor);assert.equal(row.revision,'fixture-fan-revision');assert.equal(row.reported,stored[originalEntity].last_updated);
     assert(fanAllowed.includes(row.action)&&['turn_on','turn_off'].includes(row.action));
     if(originalRevoked||fanDenied){send(undefined,{code:'refused',message:'fixture scope lost'});return;}
     fanPrepared={...row,proof:'fan-proof-'+calls.filter(r=>r.type==='pilotsuite_single_action/preview').length};send({proof:fanPrepared.proof});
    }
    else if(fanDialog&&row.type==='pilotsuite_single_action/confirm'&&row.proof?.startsWith('fan-proof-')){
     assert.equal(row.proof,fanPrepared?.proof);
     const prior=fanPrepared;fanPrepared=null;
     if(fanDenied||originalRevoked||prior.reported!==stored[originalEntity].last_updated){send(undefined,{code:'refused',message:'fixture grant revoked'});return;}
     const context='fan-fixture-'+(++fanAccepted),old_state=stored[originalEntity],new_state={...old_state,state:prior.action==='turn_on'?'on':'off',context:{id:context},
      last_updated:'2026-01-01T12:01:00.000Z',last_changed:'2026-01-01T12:01:00.000Z',attributes:{...old_state.attributes,percentage:55}};
     stored[originalEntity]=new_state;send({status:'submitted',context});socket.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:originalEntity,old_state,new_state}}}));
    }
    else if(vacuumDialog&&row.type==='pilotsuite_single_action/vacuum'){
     assert.equal(row.anchor,anchor);assert.equal(row.entity,originalEntity);assert.equal(row.revision,'a'.repeat(64));
     assert(vacuumActions.includes(row.action));
     if(originalRevoked||stored[originalEntity].state!==row.expected_state)send(undefined,{code:'changed',message:'fixture scope lost'});
     else{
      vacuumAccepted++;send({status:'submitted'});
      const old_state=stored[originalEntity],new_state={...old_state,state:row.action==='start'?'cleaning':'paused',last_changed:'2026-01-01T12:01:00.000Z'};
      stored[originalEntity]=new_state;socket.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:originalEntity,old_state,new_state}}}));
     }
    }
    else if(climateDialog&&row.type==='pilotsuite_single_action/temperature'){
     assert.equal(row.anchor,anchor);assert.equal(row.entity,originalEntity);assert.equal(row.revision,'a'.repeat(64));
     if(originalRevoked){send(undefined,{code:'changed',message:'fixture scope lost'});}
     else if(!Object.hasOwn(row,'temperature'))send({min:10,max:30,value:climateSetpoint,observed:'fixture-'+climateSetpoint,step:.5,unit:'°C',mode:'heat'});
     else if(row.observed!=='fixture-'+climateSetpoint)send(undefined,{code:'changed',message:'fixture setpoint changed'});
     else {assert(row.temperature>=10&&row.temperature<=30);
      if(Object.hasOwn(row,'step_direction'))assert.equal(row.temperature,climateSetpoint+row.step_direction*.5);
      climateSetpoint=row.temperature;climateAccepted++;send({status:'submitted'});
      const old_state=stored[originalEntity],new_state={...old_state,attributes:{...old_state.attributes,temperature:climateSetpoint}};
      stored[originalEntity]=new_state;socket.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:originalEntity,old_state,new_state}}}));
     }
    }
    else if(row.type==='pilotsuite_single_action/inspect'&&afterrun&&row.entity===helper&&row.anchor===anchor)
     send({entity:helper,value:'10',unit:'min',parameter:'set_minutes',rule_parameter:{entity:rule},
      revision:'synthetic-minutes-revision',registry_id:'synthetic-registry-id',context:helperContext,reported:stamp,
      bounds:[5,30,1],actions:[],name:'Nachlauf Basis',zone:'Laborbüro'});
    else if(editorMode==='native'&&row.type==='pilotsuite_single_action/zone_label_membership'){
     assert.equal(row.anchor,anchor);
     if(row.entity===newZoneMember){
      const exact={anchor,entity:newZoneMember,label:'office',present:addedZoneMember,revision:addedZoneMember?'fixture-added':'fixture-new'};
      if(row.action==='inspect')send(exact);
      else if(row.action==='preview'){assert.equal(row.present,true);assert.equal(row.revision,'fixture-new');send({...exact,desired:true,preview:'fixture-new-proof'});}
      else if(row.action==='save'){assert.equal(row.present,true);assert.equal(row.revision,'fixture-new');assert.equal(row.preview,'fixture-new-proof');assert(!addedZoneMember);addedZoneMember=true;send({...exact,present:true,revision:'fixture-added'});}
      else throw Error('unexpected membership');
      return;
     }
     assert.equal(row.entity,light);
     const exact={anchor,entity:light,label:'Arbeitsbereich',present:true,revision:'fixture-zone-label-revision'};
     if(row.action==='inspect')send(exact);
     else if(row.action==='preview'){
      assert.equal(row.present,false);assert.equal(row.revision,exact.revision);
      send({...exact,desired:false,preview:'fixture-zone-label-proof'});
     }else throw Error('Mock verifies preview/cancel only; no save');
    }
    else if(brainControl&&row.type==='pilotsuite_single_action/inspect'&&controlIds.includes(row.entity)){
     assert.equal(row.anchor,anchor);
     const id=row.entity,sample=stored[id],dimmable=brainDevices&&id===light&&sample.state==='on';
     const response={revision:controlRevision(id),entity:id,value:sample.state,context:sample.context.id,
      reported:sample.last_updated,action:sample.state==='off'?'turn_on':'turn_off',actions:['turn_on','turn_off'],
      ...(dimmable?{brightness:sample.attributes.brightness,parameter:'set_brightness',bounds:[1,100,1]}:{}),
      name:sample.attributes.friendly_name,zone:'Laborbüro',registry_id:'registry-'+id};
     if(miniHoldInspect&&id===light){miniHoldInspect=false;miniReleaseInspect=()=>send(response);}else send(response);
    }
    else if(miniControl&&miniRevoked&&row.type==='pilotsuite_single_action/preview'){send(undefined,{code:'refused',message:'fixture membership revoked'});}
    else if(brainControl&&['pilotsuite_single_action/preview','pilotsuite_single_action/parameter'].includes(row.type)){
     assert.equal(row.anchor,anchor);assert(controlIds.includes(row.entity));
     assert.equal(row.revision,controlRevision(row.entity));assert.equal(row.reported,stored[row.entity].last_updated);
     if(row.type.endsWith('/parameter')){
      assert(brainDevices);assert.equal(row.entity,light);assert.equal(row.action,'set_brightness');
      assert.equal(row.amount,miniControl?60:100);assert.equal(row.undo,false);
     }else assert.equal(row.action,row.entity===light?'turn_on':'turn_off');
     assert.equal(lightPrepared,null);
     lightPrepared={...row,proof:'fixture-one-use-proof-'+(commandNumber+1)};send({proof:lightPrepared.proof});
    }
    else if(brainControl&&row.type==='pilotsuite_single_action/confirm'){
     assert.equal(row.proof,lightPrepared?.proof);
     const {entity,action,amount}=lightPrepared;
     lightPrepared=null;commandNumber++;
     const context='fixture-command-'+commandNumber;
     const old_state=stored[entity],new_state={...old_state,
      state:action==='turn_off'?'off':'on',context:{id:context},
      last_updated:'2026-01-03T10:00:0'+commandNumber+'+00:00',
      attributes:{...old_state.attributes,...(amount===undefined?{}:{brightness:Math.round(amount*255/100)})}};
     stored[entity]=new_state;send({status:'submitted',context,...(amount===undefined?{}:{amount})});
     socket.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',
      event:{data:{entity_id:entity,old_state,new_state}}}));
    }
    else if(row.type==='pilotsuite_single_action/afterrun_cap_locations'&&modernCap){
     assert.equal(row.anchor,anchor); if(capProofPending)releaseCapProof=()=>send({anchor,locations:[capOriginalScope]});
     else send({anchor,locations:[capOriginalScope]});
    }
    else if(row.type==='pilotsuite_single_action/afterrun_cap_comparison'&&modernCap){
     assert.deepEqual(Object.keys(row).filter(key=>!['id','type'].includes(key)).sort(),Object.keys(capScope).sort());
     for(const [key,value] of Object.entries(capScope))assert.equal(row[key],value);
     const cap=Number(stored[helper].state);
     const reply={...capScope,status:'indicative_preview',execution_available:false,comparison:{
      status:'indicative_preview',basis:'recorder_indicative',suggested_minutes:null,execution_available:false,
      score_policy:'short_return_80_unoccupied_hold_20_v1',baseline:5,maximum:cap,cases:12,returns:10,
      variants:[-2,-1,0,1,2].filter(offset=>!capRange||capReply==='invalid'||(cap+offset>=5&&cap+offset<=stored[helper].attributes.max)).map(offset=>({minutes:cap+offset,score:86-offset/20,covered_returns:8,
       missed_returns:2,mean_unoccupied_seconds:180+offset*20})),
     }};
     if(cap===12||capReply==='delay')releaseLateCap=()=>send(reply);else send(reply);
    }
    else if(sceneMode==='legacy'&&row.type==='pilotsuite_single_action/scene_preview'){
     assert.equal(row.anchor,anchor);assert.equal(row.entity,nativeScene);assert.equal(row.revision,nativeRevision);
     send({proof:sceneProof,name:'Gespeicherte Testszene',targets:1});
    }
    else if(sceneMode==='legacy'&&row.type==='pilotsuite_single_action/confirm'){
     assert.equal(row.proof,sceneProof);send({status:'submitted',context:'fixture-scene-request'});
    }
    else if(sceneMode==='legacy'&&row.type==='pilotsuite_single_action/scene_existing'){
     assert.equal(row.anchor,anchor);assert.equal(row.entity,dashboardScene);assert.equal(row.revision,dashboardRevision);
     assert.equal(row.execute,true);assert.equal(row.view,'fixture-office');send({status:'submitted'});
    }
    else if(sceneMode?.startsWith('modern')&&row.type==='pilotsuite_single_action/scene_capture_preview'){
     assert.equal(row.anchor,anchor);
     send({anchor,rows:[{entity:light,name:'Testlicht',state:{state:'off'}}],excluded:0,writable:true,
      managed_save:{schema:'pilotsuite/managed-scene-save/1',authorized:true,anchor,
       actor:sceneMode==='modern'?'fixture-actor':'other-actor'},
      ...(sceneMode==='modern-live'?{scene_live_test:{schema:'pilotsuite/scene-live-test/1',authorized:true,anchor,actor:'fixture-actor'}}:{})});
    }
    else if(sceneMode==='modern-live'&&row.type==='pilotsuite_single_action/scene_live_prepare'){
     assert.equal(row.anchor,anchor);assert.deepEqual(row.desired,[{entity:light,state:'on'}]);assert.equal(stored[light].state,'off');
     send({status:'ready',anchor,entity:light,from:'off',to:'on',receipt:'r'.repeat(32),fingerprint:'a'.repeat(64),seconds:10});
    }
    else if(sceneMode==='modern-live'&&row.type==='pilotsuite_single_action/scene_live_confirm'){
     assert.equal(row.anchor,anchor);assert.deepEqual(row.desired,[{entity:light,state:'on'}]);assert.equal(row.receipt,'r'.repeat(32));assert.equal(row.fingerprint,'a'.repeat(64));assert.equal(row.confirmed,true);
     stored[light].state='on';send({status:'observed',entity:light,undo:'u'.repeat(32),seconds:60});
    }
    else if(sceneMode==='modern-live'&&row.type==='pilotsuite_single_action/scene_live_undo'){
     assert.equal(row.anchor,anchor);assert.equal(row.receipt,'u'.repeat(32));assert.equal(row.confirmed,true);assert.equal(stored[light].state,'on');
     stored[light].state='off';send({status:'restored'});
    }
    else if(sceneMode==='modern-draft'&&row.type==='pilotsuite_single_action/scene_difference'){
     assert.equal(row.anchor,anchor);assert.equal(row.entity,nativeScene);assert.equal(row.revision,nativeRevision);
     send({entity:nativeScene,revision:nativeRevision,rows:[{entity:light,name:'Testlicht',status:'changed',
      current:{state:'off'},target:{state:'on',brightness:120}}]});
    }
    else if(sceneMode==='modern'&&row.type==='pilotsuite_single_action/managed_scene_prepare'){
     assert.equal(row.anchor,anchor);assert.equal(row.name,'Lichtszene');assert.deepEqual(row.selected,[light]);
     send({anchor,name:row.name,selected:row.selected,status:'ready',receipt:'a'.repeat(32),
      rows:[{entity:light,state:{state:'off'}}]});
    }
    else if(zoneTimelineRead(row)){
     assert.equal(row.entity_ids[0],anchor);assert.equal(new Set(row.entity_ids).size,row.entity_ids.length);
     assert(row.entity_ids.slice(1).every(id=>fixtureLights.includes(id)&&registry[id]?.labels.includes('office')&&
       registry[id]?.platform!=='group'&&!['unknown','unavailable'].includes(stored[id]?.state)));
     const first=Date.parse(row.start_time)/1000+60;
     send({[anchor]:[{s:'off',lu:first},{s:'on',lu:first+20}],
      ...(row.entity_ids.includes(light)?{[light]:[{s:'off',lu:first},{s:'on',lu:first+25}]}:{})});
    }
    else if(genericInline&&row.type==='history/history_during_period'){
     assert(row.entity_ids.length>=1&&row.entity_ids.length<=8);
     assert([21600000,86400000].includes(Date.parse(row.end_time)-Date.parse(row.start_time)));
     const at=Date.parse(row.start_time)/1000+120,response={};
     for(const id of row.entity_ids){const entry=inlineRows.find(value=>value.entity===id);assert([genericPower,genericEnergy,genericCo2,...(subroomInline?['binary_sensor.generic_motion']:['sensor.generic_unknown'])].includes(id));
      if(id==='binary_sensor.generic_motion'){response[id]=[{s:'on',lu:at,a:{device_class:'motion'}},{s:'off',lu:at+10,a:{device_class:'motion'}},{s:'unavailable',lu:at+20,a:{device_class:'motion'}}];continue;}
      response[id]=[{s:'0',lu:at,a:{unit_of_measurement:entry.unit}},{s:'unknown',lu:at+10,a:{unit_of_measurement:entry.unit}},
      {s:'99',lu:at+20,a:{unit_of_measurement:'wrong'}},{s:'1.5',lu:at+30,a:{unit_of_measurement:entry.unit}}];}
     if(subroomInline&&revokeOnRead){roomRevoked=true;revokeOnRead=false;}
     send(response);
    }
    else if(inlineHistory&&row.type==='history/history_during_period'){
     const detailRead=!sparseInline&&row.entity_ids.length===1;
     assert.deepEqual(row.entity_ids,sparseInline?[temp]:detailRead?[lux]:inlineHistory==='unproven-lux'?[temp,humidity,coverage]:[temp,humidity,lux,coverage]);
     assert.equal(Date.parse(row.end_time)-Date.parse(row.start_time),detailRead?86400000:21600000);
     assert.equal(row.include_start_time_state,false);assert.equal(row.no_attributes,false);
     const at=Date.parse(row.start_time)/1000+120;
     const response={[temp]:[{s:'20.5',lu:at,a:{unit_of_measurement:'°C'}},{s:'unknown',lu:at+60,a:{unit_of_measurement:'°C'}},{s:'21.5',lu:at+420,a:{unit_of_measurement:'°C'}}],
      [humidity]:[{s:'unavailable',lu:at,a:{unit_of_measurement:'%'}},{s:'50',lu:at+100,a:{unit_of_measurement:'°C'}}],
      [lux]:[{s:'20',lu:at,a:{unit_of_measurement:'lx'}},{s:'23',lu:at+100,a:{unit_of_measurement:'lx'}},{s:'unknown',lu:at+200,a:{unit_of_measurement:'lx'}},{s:'25',lu:at+300,a:{unit_of_measurement:'lux'}}],
      [coverage]:[{s:'40',lu:at,a:{unit_of_measurement:'%'}},{s:'42',lu:at+100,a:{unit_of_measurement:'%'}}]};
     // The actual Recorder WebSocket returns only authorized requested entities.
     // Inject a foreign key only in the deliberate negative response case.
     send(inlineHistory==='ready-foreign'&&detailRead?response:
      Object.fromEntries(row.entity_ids.map(entity=>[entity,response[entity]])));
    }
    else if(sensorPinned&&row.type==='history/history_during_period'){
     assert.deepEqual(row.entity_ids,[originalEntity]);
     const at=Date.parse(row.start_time)/1000+120;
     send({[originalEntity]:sensorBinary?[{s:'on',lu:at,a:{device_class:'motion'}},{s:'off',lu:at+30,a:{device_class:'motion'}},
      {s:'unavailable',lu:at+60,a:{device_class:'motion'}},{s:'on',lu:at+90,a:{device_class:'door'}},
      {s:'on',lu:at+120,a:{device_class:'motion'}}]:[{s:'20.5',lu:at,a:{unit_of_measurement:'°C'}},{s:'21.5',lu:at+420,a:{unit_of_measurement:'°C'}}]});
    }
    else if(row.type==='history/history_during_period'&&motionPair){
     assert.deepEqual(row.entity_ids,[motionA,motionB]);
     assert.equal(Date.parse(row.end_time)-Date.parse(row.start_time),7200000);
     assert.equal(row.include_start_time_state,false);assert.equal(row.minimal_response,false);
     assert.equal(row.no_attributes,false);assert.equal(row.significant_changes_only,false);
     const first=Date.parse(row.start_time)/1000+60;
     const sample=(s,offset,a={})=>({s,lu:first+offset,a:{device_class:'motion',...a}});
     const result={
      [motionA]:[sample('off',0),sample('on',10),sample('off',30),sample('on',65),sample('off',70),sample('on',90)],
      [motionB]:[sample('off',1),sample('on',20),sample('off',25),sample('on',60),sample('off',70),sample('on',95,{restored:true})]};
     if(delayMotion)releaseMotion=()=>send(result);else send(result);
    }
    else if(row.type==='history/history_during_period'&&gapHistory){
     assert.deepEqual(row.entity_ids,[anchor]);
     assert.equal(Date.parse(row.end_time)-Date.parse(row.start_time),7200000);
     assert.equal(row.include_start_time_state,false);assert.equal(row.minimal_response,false);
     assert.equal(row.no_attributes,false);assert.equal(row.significant_changes_only,false);
     const first=Date.parse(row.start_time)/1000+60;
     // Exact full compressed Recorder row: lc is omitted when equal to lu.
     const sample=(s,offset,attrs={},changed=offset)=>({s,lu:first+offset,
      ...(changed===offset?{}:{lc:first+changed}),a:{device_class:'occupancy',...attrs}});
     // Attribute-only OFF repeats keep last_changed; a later last_changed
     // on the same OFF text interrupts comparison (not proof of a missed switch).
     // Unknown, restored and the final open tail retain their old exclusions.
     const result={[anchor]:[sample('off',0),sample('on',20),sample('off',30),sample('off',40,{},30),sample('on',540),
      sample('off',550),sample('off',570,{},560),sample('on',580),
      sample('off',600),sample('unknown',601),sample('on',620),sample('off',630),
      sample('on',650,{restored:true}),sample('off',700),sample('on',710),sample('off',800),sample('off',810,{},800),sample('on',1490),sample('off',1500)]};
     if(delayGapHistory)releaseGapHistory=()=>send(result);else send(result);
    }
    else if(row.type==='history/history_during_period'&&recordedHabitus&&row.no_attributes===false){
     assert.deepEqual(row.entity_ids,[anchor,light]);
     assert.equal(Date.parse(row.end_time)-Date.parse(row.start_time),7200000);
     assert.equal(row.include_start_time_state,false);assert.equal(row.minimal_response,false);
     assert.equal(row.significant_changes_only,false);
     const first=Date.parse(row.start_time)/1000+60;
     const sample=(s,offset,a={})=>({s,lu:first+offset,a});
     const presence=(s,offset)=>sample(s,offset,{device_class:'occupancy'});
     const result={
      [anchor]:[presence('off',1),presence('on',10),presence('off',80),presence('on',90),presence('unknown',100),presence('off',110)],
      [light]:[sample('off',2),sample('on',30),sample('off',80),sample('on',110)]};
     if(delayHabitus)releaseHabitus=()=>send(result);else send(habitusHistoryUnknown?{[anchor]:[presence('unknown',1)],[light]:[]}:result);
    }
    else if(row.type==='history/history_during_period'&&dimHistory&&row.no_attributes===false){
     assert.deepEqual(row.entity_ids,[light]);
     assert.equal(Date.parse(row.end_time)-Date.parse(row.start_time),7200000);
     assert.equal(row.include_start_time_state,false);assert.equal(row.minimal_response,false);
     assert.equal(row.significant_changes_only,false);
     const first=Date.parse(row.start_time)/1000+60;
     const sample=(s,offset,a={})=>({s,lu:first+offset,a});
     const rows=[sample('off',0),sample('on',20,{brightness:64}),sample('on',30,{brightness:179}),
      sample('off',540),sample('on',600,{brightness:20}),sample('unavailable',601),
      sample('on',620,{brightness:160}),sample('on',630,{brightness:80,restored:true}),
      sample('on',640,{brightness:50}),sample('on',650,{brightness:51,entity_id:['light.foreign']})];
     if(delayDim)releaseDim=()=>send({[light]:rows});else send({[light]:rows});
    }
    else if(row.type==='pilotsuite_single_action/brain_runs'){
     const dated={input:anchor,rule,timer:timerId,light,finishes_at:expires,timer_updated:reports,timer_context:'timer-path-context',
      light_updated:reports,light_context:'light-path-context'};
     const completed={status:'confirmed_run',input:anchor,rule:idleRule,action_path:'action/0',started:reports,
      action_dispatch:'unconfirmed',effect:'unconfirmed',resolved_targets:[light]};
     const respond=()=>send(pathCue?{runs:startupPaths?[completed]:[],active_paths:startupPaths?
      [...(startupPaths==='idle'?[]:[dated]),{...dated,rule:idleRule,timer:idleTimer,timer_context:'idle-context'}]:[dated]}:{runs:[]});
     if(startupPaths==='stale'&&calls.filter(req=>req.type===row.type).length===2||miniPathDelayed)releaseStartup=respond;else respond();
    }
    else if(row.type==='pilotsuite_single_action/zone_media_command'&&zoneMedia){
     assert.equal(row.anchor,anchor);assert.equal(row.entity,zoneTv);assert.equal(row.revision,mediaCommon?stored[zoneTv].last_updated:stamp);
     if(zoneMediaRevoked)send(undefined,{code:'unavailable',message:'fixture revoked'});else send({submitted:true});
    }
    else if(row.type==='pilotsuite_single_action/zone_media_command'&&mediaDialog){
     assert.equal(row.anchor,anchor);assert.equal(row.entity,originalEntity);assert.equal(row.kind,'pause');assert.equal(row.revision,stamp);
     send({submitted:true});
    }
    else if(row.type==='pilotsuite_single_action/brain_topology'&&ruleSceneSections){assert.equal(row.anchor,anchor);send({rules:[{entity:rule,editor_id:'fixture-rule',name:'Fixture Rule',sources:[{entity:anchor,kind:'state'}],targets:[light],steps:[{path:'action/0',targets:[light]}]}]});}
    else if(row.type==='pilotsuite_single_action/brain_topology'&&percentTrigger){assert.equal(row.anchor,anchor);send({rules:[{entity:percentRule,name:'Zielwert geändert',sources:[{entity:percentHelper,kind:'state'}],targets:[light],steps:[{path:'action/0',targets:[light]}]}]});}
    else if(row.type==='pilotsuite_single_action/brain_topology'&&luxCondition){assert.equal(row.anchor,anchor);send({rules:[{entity:luxRule,name:'Licht bei Dunkelheit',sources:[{entity:anchor,kind:'state'}],targets:[light],steps:[{path:'action/0',targets:[light]}],conditions:[{scope:'global',items:[{kind:'numeric_state',entities:[luxSensor],below:luxHelper}]}]}]});}
    else if(row.type==='pilotsuite_single_action/brain_topology'&&ruleEditor){
     assert.equal(row.anchor,anchor);
     send({rules:[{entity:editorScope==='foreign'?'automation.foreign':rule,editor_id:'fixture-rule',
      name:'Nachlaufregel',sources:[],targets:[],steps:[]}]});
    }
    else if(row.type==='pilotsuite_single_action/automation_yaml'&&ruleSceneSections){assert.equal(row.operation,'read');assert.equal(row.anchor,anchor);assert.equal(row.entity,rule);send({yaml:'alias: Fixture Rule\n',revision:'fixture'});}
    else if(row.type==='pilotsuite_single_action/automation_yaml'&&ruleEditor){
     assert.equal(row.operation,'read');assert.equal(row.entity,rule);assert.equal(row.anchor,anchor);
     const proof=()=>send({yaml:'private-synthetic-config',revision:'valid-fixture-revision'});
     if(editorProof==='delay')releaseEditorProof=proof;
     else if(editorProof==='deny')send(undefined,{code:'unauthorized',message:'not allowed'});
     else proof();
    }
    else if(row.type==='pilotsuite_single_action/brain_topology')send({rules:pathCue?
      [{entity:rule,name:'Nachlaufregel',sources:[{entity:anchor,kind:'state'}],targets:[timerId,light],timer_targets:[timerId],
       steps:[{path:'action/0',targets:[timerId,light]}]},
       ...(startupPaths?[{entity:idleRule,name:'Nur aktivierte Regel',sources:[{entity:anchor,kind:'state'}],
        targets:[idleTimer,light],timer_targets:[idleTimer],steps:[{path:'action/0',targets:[idleTimer,light]}]}]:[])]:ruleConfig?
      [{entity:rule,name:'Nachlaufregel',sources:[{entity:anchor,kind:'state'}],targets:[light],
       steps:[{path:'action/0',targets:[light]}],
       conditions:[{scope:'global',items:[{kind:'state',entities:[anchor],state:'on'}]}]}]:modernCap?
      [{entity:rule,name:'Nachlaufregel',sources:[],targets:[],steps:[]}]:anatomyBound&&row.anchor===anchor?
      [{entity:rule,name:'Fixture Anatomie-Regel',sources:[{entity:anchor,kind:'state'}],targets:[light],steps:[{path:'action/0',targets:[light]}]}]:[]});
    else send(undefined,{code:'unknown_command',message:'not installed in fixture'});
   });
  });
  const host=await context.newPage();host.setDefaultTimeout(10000);
  // Version-only cases use a closed, phase-scoped GET inventory. The old
  // auth/token/WS mocks above are not installed for these tests.
  const versionAppVersion=versionMode?fs.readFileSync(path.join(root,'VERSION'),'utf8').replace(/\r?\n$/,''):null;
  const bootstrapNames=['styles.css','workspace.css','rooms.css','workspace-model.js','selections.js','release-header.js',
   'app.js','learning-entry.js','light-dependencies.js','rooms.js','native-habitus-layout.js','workspace.js'];
  const maintenanceNames=['styles.css','workspace.css','maintenance.css','workspace-model.js','appearance.js','maintenance.js'];
  const versionRule=(label,location,frame,navigation=false,documentBody=null)=>({label,url:new URL(location,app).href,frame,navigation,documentBody});
  const maintenanceDocument=()=>versionRule('maintenance','maintenance','child',true);
  const maintenanceAssets=()=>maintenanceNames.map(name=>versionRule('asset:'+name,'assets/'+name,'child'));
  const initialMaintenanceReads=()=>[versionRule('maintenance-initial','api/v1/maintenance','child'),versionRule('zones-initial','api/v1/zones','child')];
  async function versionTransport(ctx,top,table,initial){
   let phase=initial,sockets=0;
   const denied=[],counts=new Map(),children=new Map();
   const rules=new Map(Object.entries(table).map(([name,entries])=>[name,new Map(entries.map(row=>[row.url,row]))]));
   assert([...rules].every(([name,rows])=>rows.size===table[name].length));
   await ctx.routeWebSocket(()=>true,socket=>{sockets++;socket.close();});
   await ctx.route('**/*',route=>{
    const req=route.request(),u=new URL(req.url()),row=rules.get(phase)?.get(u.href);
    // Keep diagnostics categorical; never persist query values, tokens or body.
    const reject=reason=>{denied.push({phase,reason});return route.abort();};
    try{
     if(u.origin!==app.origin||req.method()!=='GET'||req.postDataBuffer()?.length||req.redirectedFrom())return reject('origin-method-body-or-redirect');
     if(!row)return reject('unlisted-url');
     const f=req.frame();
     if(req.isNavigationRequest()!==row.navigation||f.page()!==top)return reject('document-boundary');
     if(row.frame==='main'&&f!==top.mainFrame())return reject('main-frame');
     if(row.frame==='child'){
      if(f.parentFrame()!==top.mainFrame())return reject('child-frame');
      if(!children.has(phase)&&row.navigation)children.set(phase,f);
      if(children.get(phase)!==f)return reject('child-identity');
     }
     const key=phase+'|'+row.label;
     if(counts.has(key))return reject('duplicate-request');
     counts.set(key,1);
     if(row.documentBody!==null)return route.fulfill({contentType:'text/html; charset=utf-8',body:row.documentBody});
     return route.continue();
    }catch{return reject('request-classification');}
   });
   const clean=()=>{assert.equal(sockets,0,'no WebSocket attempt');assert.deepEqual(denied,[],'no unlisted HTTP attempt');assert.equal(ctx.pages().length,1);};
   return {
    move(next){assert(rules.has(next));clean();phase=next;},
    exact(name,labels){assert(rules.has(name));clean();for(const label of labels)assert.equal(counts.get(name+'|'+label),1,name+' '+label+' exactly once');},
    clean,
    receipt(){clean();return {initialMaintenanceGET:[counts.get('diagnose|maintenance-initial')??0,counts.get('diagnose|zones-initial')??0],
     directUpdatesGET:[counts.get('updates|maintenance-initial')??0,counts.get('updates|zones-initial')??0],
     syntheticComparatorGET:[counts.get('historical|maintenance-initial')??0,counts.get('historical|zones-initial')??0],forbiddenHTTP:denied.length,websocketAttempts:sockets};}
   };
  }
  const versionNet=versionMode?await versionTransport(context,host,{
   startup:[versionRule('workspace',app.href,'main',true),...bootstrapNames.map(name=>versionRule('asset:'+name,'assets/'+name+'?v='+versionAppVersion,'main'))],
   config:[],diagnose:[maintenanceDocument(),...maintenanceAssets(),...initialMaintenanceReads()],configReturn:[],
   updates:[maintenanceDocument(),...maintenanceAssets()],done:[]
  },'startup'):null;
  const embeddedSwagger=swaggerMode==='modern'&&process.env.PILOTSUITE_TEST_SWAGGER_EMBEDDED==='1';
  const framePath='/test-pilotsuite-app-host';
  if(embeddedSwagger)await context.route(app.origin+framePath,route=>route.fulfill({contentType:'text/html',body:
   String.raw`<!doctype html><iframe title="PilotSuite Test" style="border:0;width:100%;height:100vh" src="${app.pathname}"></iframe>
   <script>addEventListener('message',function(event){
    if(event.source!==document.querySelector('iframe').contentWindow||event.origin!==location.origin)return;
    const data=event.data;
    if(data?.type!=='home-assistant/navigate'||!/^\/pilotsuite-swagger(?:\?ps-return=[a-f0-9]{32})?$/.test(data.path))return;
    if(Object.keys(data).sort().join(',')!=='path,type')return;
    location.assign(data.path);
   });</script>`}));
  let page=host;
  if(anatomyBound)await page.addInitScript(()=>{
   window.anatomyDraws=[];
   const draw=WebGLRenderingContext.prototype.drawElements,uniform=WebGLRenderingContext.prototype.uniform3f;
   WebGLRenderingContext.prototype.uniform3f=function(location,...values){
    if(values.every(x=>x>=0&&x<=1))this.lastTint=values;
    return uniform.call(this,location,...values);
   };
   WebGLRenderingContext.prototype.drawElements=function(mode,count,type,offset){
    window.anatomyDraws.push({count,offset,tint:this.lastTint});return draw.call(this,mode,count,type,offset);
   };
  });
  if(embeddedSwagger){
   await host.goto(app.origin+framePath);
   const child=await host.locator('iframe[title="PilotSuite Test"]').elementHandle();
   page=await child.contentFrame();assert(page);
  }else await page.goto(app.href);
  const close=page.locator('#app-release-notice[open] #app-release-close');
  const connect=page.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});
  if(versionMode){
   // The canonical Ingress route now uses the owning stock HA session; there
   // is no historical OAuth login entry on this App document. This fixture
   // intentionally has no owning HA parent and must not manufacture one.
   const expectedAppVersion=versionAppVersion;
   assert.match(expectedAppVersion,/^0\.1\.0-alpha\.[1-9]\d*$/);
   assert.equal(page.viewportSize().width,Number(process.env.PILOTSUITE_LEGACY_HABITUS_VIEWPORT));
   await page.waitForFunction(v=>document.getElementById('app-installed-version')?.textContent===v,expectedAppVersion);
   if(await close.count())await close.click();
   const unavailable=page.locator('#ps-native-workspace');
   await unavailable.getByText('Die bestehende Home-Assistant-Sitzung oder der aktuelle Zonenbestand konnte nicht bestätigt werden. Es wird keine zweite Anmeldung geöffnet.',{exact:true}).waitFor();
   assert.equal(await connect.count(),0);assert.equal(await page.locator('ps-zone-action').count(),0);
   assert.deepEqual(await page.evaluate(()=>({hash:location.hash,state:history.state})),{hash:'#ps-native-zones',state:{psNativeZone:{anchor:null,room:null}}});
   versionNet.exact('startup',['workspace',...bootstrapNames.map(name=>'asset:'+name)]);
   versionNet.move('config');
   await unavailable.getByRole('link',{name:'PilotSuite & Verbindung',exact:true}).press('Enter');
   await page.getByRole('region',{name:'Einstellungen in PilotSuite'}).waitFor();
   const configURL=page.url(),menu=page.locator('.ps-menu-toggle'),sidebar=page.locator('#ps-sidebar');
   assert.equal(new URL(configURL).hash,'#ps-config');
   const menuOpen=async()=>{if(!await sidebar.isVisible()&&await menu.isVisible())await menu.click();};
   const unknownMarketplace='Nicht geprüft: Zuständigkeit, installierte und angebotene Paketversion, ausstehender Neustart und Veröffentlichung.';
   const expectText=async(locator,value)=>{await locator.filter({hasText:value}).waitFor();assert.equal(await locator.innerText(),value);};
   const appEvidence=async child=>{
    await expectText(child.locator('#maintenance-version'),expectedAppVersion);
    assert.equal(await child.locator('#maintenance-native-marketplace').innerText(),unknownMarketplace);
    assert.match(await child.locator('#maintenance-version-note').innerText(),/Status lesen und App-Update allein erfordern keinen Core-Neustart/);
    const updateLink=child.locator('#native-install');await expectText(updateLink,'Installierte Apps in Home Assistant öffnen');
    assert.equal(await updateLink.getAttribute('href'),'/config/apps/installed');assert.equal(await updateLink.getAttribute('target'),'_top');
    const button=child.locator('#maintenance-app-update');
    assert.equal(await button.evaluate(el=>el.hidden&&el.onclick===null),true);assert.equal(await button.isVisible(),false);
    if(versionMode==='unknown'){
     assert.equal(await child.locator('#maintenance-store-installed').innerText(),'Nicht bestätigt');
     assert.equal(await child.locator('#maintenance-store-latest').innerText(),'Nicht bestätigt');
    }else{
     assert.equal(await child.locator('#maintenance-store-installed').innerText(),'0.1.0-alpha.135');
     assert.equal(await child.locator('#maintenance-store-latest').innerText(),'0.1.0-alpha.999');
     assert.match(await child.locator('#update-message').innerText(),/Laufzeit und Store-Meldung weichen/);
    }
   };
   const nativeUnknown=async child=>{
    await expectText(child.locator('#maintenance-native-version'),'Native Anbindung nicht bestätigt');
    assert.equal(await child.locator('#maintenance-native-protocol').innerText(),'Nicht bestätigt');
    assert.equal(await child.locator('#maintenance-native-build').innerText(),'Nativer Backend-Build nicht bestätigt · Frontend nicht geprüft');
    assert.equal(await child.locator('#maintenance-native-build').getAttribute('title'),'');
   };
   await menuOpen();versionNet.move('diagnose');await sidebar.getByRole('link',{name:'Diagnose',exact:true}).press('Enter');
   const diagnose=page.getByRole('region',{name:'Diagnose',exact:true}),diagnosticChild=diagnose.frameLocator('iframe');
   await appEvidence(diagnosticChild);await nativeUnknown(diagnosticChild);
   versionNet.exact('diagnose',['maintenance','maintenance-initial','zones-initial']);
   versionNet.move('configReturn');
   const configLink=diagnosticChild.getByRole('link',{name:'PilotSuite & Verbindung öffnen',exact:true});
   assert.equal(await configLink.getAttribute('target'),null);await configLink.press('Enter');
   await diagnose.waitFor({state:'hidden'});assert.equal(page.url(),configURL);
   await page.locator('#ps-connection-settings').getByText('Diese PilotSuite-Ansicht (HA-Sitzung): nicht verbunden',{exact:true}).waitFor();
   await menuOpen();const settings=sidebar.locator('details.ps-sidebar-settings');
   if(!await settings.evaluate(el=>el.open))await settings.locator('summary').press('Enter');
   versionNet.move('updates');await settings.getByRole('link',{name:'Version und Update',exact:true}).press('Enter');
   const direct=page.getByRole('region',{name:'Diagnose · Version und Update',exact:true}),directChild=direct.frameLocator('iframe');
   // This is the actual new direct route, not a native attestation page. Its
   // ownerless presentation may report packaged version but not a Store row.
   await expectText(directChild.locator('#maintenance-version'),expectedAppVersion);
   assert.equal(await directChild.locator('body').evaluate(el=>el.ownerDocument.location.hash),'#maintenance-updates');
   assert.equal(await directChild.locator('#maintenance-store-installed').innerText(),'Nicht bestätigt');
   assert.equal(await directChild.locator('#maintenance-store-latest').innerText(),'Nicht bestätigt');
   assert.equal(await directChild.locator('#maintenance-native-version,#maintenance-native-protocol,#maintenance-native-build,#maintenance-native-marketplace,#maintenance-app-update').count(),0);
   const official=directChild.locator('#native-install');await expectText(official,'Installierte Apps in Home Assistant öffnen');
   assert.equal(await official.getAttribute('href'),'/config/apps/installed');assert.equal(await official.getAttribute('target'),'_top');
   versionNet.exact('updates',['maintenance']);versionNet.move('done');
   await direct.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).press('Enter');
   await direct.waitFor({state:'hidden'});assert.equal(page.url(),configURL);
   assert.equal(await connect.count(),0);assert.equal(await page.locator('ps-zone-action').count(),0);
   assert.equal(authorizeRequests,0);assert.equal(tokenExchanges,0);assert.equal(socketCount,0);assert.deepEqual(calls,[]);
   assert.equal(context.pages().length,1);

   // Historical comparator only: the exact former diagnostic/overview
   // responses feed the real candidate capability classifier. This local
   // contract is never delivered to the contemporary App page/facade.
   const model=require('../pilotsuite/pilotsuite/web/workspace-model.js'),probes=[];
   assert.equal(expectedBuild.protocol,3,'preserve the exact released historical protocol-3 oracle');
   const contract=await model.panelCapability(request=>{
    assert.deepEqual(Object.keys(request),['type']);probes.push(request.type);
    if(request.type==='pilotsuite_single_action/workspace')return {zones:[{anchor,name:'Laborbüro'}]};
    assert.equal(request.type,'pilotsuite_single_action/workspace_diagnostics');
    if(versionMode==='unknown')throw Object.assign(Error('fixture denied'),{code:'unauthorized'});
    if(versionMode==='legacy')throw Object.assign(Error('not installed in fixture'),{code:'unknown_command'});
    assert(modernVersion);
    return {core_version:'2026.12.3',integration_version:versionMode==='version-only'?'0.1.10':expectedBuild.version,
     native_entry:true,runtime_attested:true,native_protocol:versionMode==='protocol-only'?2:3,
     ...(versionMode==='modern-no-build'?{}:{native_backend_build:sameIdMismatch||versionMode==='modern'?expectedBuild.backend:'f'.repeat(64)})};
   });
   const expectedProbes=['pilotsuite_single_action/workspace','pilotsuite_single_action/workspace_diagnostics'].sort();
   assert.deepEqual([...probes].sort(),expectedProbes);
   assert.equal(contract.mode,versionMode==='unknown'?'unavailable':'native');assert.equal(contract.legacy,versionMode==='legacy');
   const nativeVersion=versionMode==='version-only'?'0.1.10':expectedBuild.version,nativeProtocol=versionMode==='protocol-only'?2:3;
   const actualBuild=versionMode==='modern-no-build'?null:sameIdMismatch||versionMode==='modern'?expectedBuild.backend:versionMode==='different'?'f'.repeat(64):null;
   if(modernVersion)assert.deepEqual(contract.nativeStatus,{version:nativeVersion,protocol:nativeProtocol,...(actualBuild?{backendBuild:actualBuild}:{})});
   else assert.equal(contract.nativeStatus,undefined);

   // The historical child renders the real candidate maintenance page. The
   // test-only parent has no App workspace, credentials, or native facade
   // admission: one exact source projection operates on this comparator frame.
   const compareContext=await browser.newContext({viewport:{width,height:900},hasTouch:width<800,serviceWorkers:'block'});
   try{
    const compare=await compareContext.newPage();compare.setDefaultTimeout(10000);
    const compareURL=new URL('/ps-historical-version-fixture',app),maintenanceURL=new URL('maintenance',app);
    const historicalDocument=`<!doctype html><meta charset="utf-8"><iframe id="historic-version-fixture" title="Isolated historical comparator" data-ps-maintenance-panel="true" style="width:100%;height:100vh;border:0" src="${maintenanceURL.href}"></iframe>`;
    const compareNet=await versionTransport(compareContext,compare,{
     historical:[versionRule('synthetic-comparator',compareURL.href,'main',true,historicalDocument),maintenanceDocument(),...maintenanceAssets(),...initialMaintenanceReads()],
     withdrawn:[]
    },'historical');
    await compare.goto(compareURL.href);
    const historical=compare.frameLocator('#historic-version-fixture');await appEvidence(historical);
    compareNet.exact('historical',['synthetic-comparator','maintenance','maintenance-initial','zones-initial']);
    await compare.addScriptTag({path:path.join(root,'pilotsuite/pilotsuite/web/workspace-model.js')});
    const parentSource=fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/web/workspace.js'),'utf8');
    const marker=' function updateMaintenanceAttestation(){',next=' function readDirectLegacyPanelNotice(';
    const a=parentSource.indexOf(marker),b=parentSource.indexOf(next,a);assert(a>=0&&b>a&&parentSource.indexOf(marker,a+1)===-1);
    const projection=parentSource.slice(a,b);
    await compare.evaluate(({projection,contract})=>{
     const frame=document.getElementById('historic-version-fixture');
     // Exact historical projection in a test-only lexical scope. Never set
     // the current App's nativeFacade or create a login/transport.
     const project=new Function('frame','M','contract','connected',`const appUtility={route:'maintenance',frame};const nativeFacade={connection:{connected},panelContract:contract};${projection};updateMaintenanceAttestation();`);
     const M=window.PilotSuiteWorkspaceModel;
     project(frame,M,contract,true);
     window.withdrawSyntheticHistoricalComparator=()=>project(frame,M,contract,false);
    },{projection,contract});
    if(modernVersion){
     if(versionMode==='version-only')assert.notEqual(expectedBuild.version,'0.1.10');
     if(versionMode==='protocol-only')assert.notEqual(expectedBuild.protocol,2);
     await expectText(historical.locator('#maintenance-native-version'),versionMode==='version-only'?'Geladen 0.1.10 · Diese App erwartet '+expectedBuild.version:expectedBuild.version+' · native Laufzeit bestätigt');
     assert.equal(await historical.locator('#maintenance-native-protocol').innerText(),String(nativeProtocol));
     const build=historical.locator('#maintenance-native-build');
     const label=sameIdMismatch?'Backend-ID stimmt überein · Native Version oder Protokoll weicht ab · Frontend nicht geprüft':versionMode==='modern'?'Nativer Backend-Build entspricht der App-Erwartung · Frontend nicht geprüft':versionMode==='different'?'Nativer Backend-Build weicht ab · Alter nicht belegt': 'Nativer Backend-Build nicht bestätigt · Frontend nicht geprüft';
     assert.equal(await build.innerText(),label+(actualBuild?' · '+actualBuild.slice(0,12):''));
     assert.equal(await build.getAttribute('title'),actualBuild?'Backend: '+actualBuild+' · Erwartet: '+expectedBuild.backend+' · Frontend nicht geprüft':'');
    }else if(versionMode==='legacy'){
     await expectText(historical.locator('#maintenance-native-version'),'Native Anbindung erkannt · Laufzeitversion nicht bestätigt');
     assert.equal(await historical.locator('#maintenance-native-protocol').innerText(),'Nicht bestätigt');
     assert.equal(await historical.locator('#maintenance-native-build').innerText(),'Nativer Backend-Build nicht bestätigt · Frontend nicht geprüft');
     assert.equal(await historical.locator('#maintenance-native-build').getAttribute('title'),'');
    }else await nativeUnknown(historical);
    await appEvidence(historical);
    // Only the historical lexical projection is withdrawn: this is not a
    // real WebSocket disconnect, nor a real native installation attestation.
    compareNet.move('withdrawn');
    await compare.evaluate(()=>window.withdrawSyntheticHistoricalComparator());await nativeUnknown(historical);
    await appEvidence(historical);assert.deepEqual([...probes].sort(),expectedProbes);compareNet.clean();
    const compareReceipt=compareNet.receipt();assert.deepEqual(compareReceipt.syntheticComparatorGET,[1,1]);
    console.log('HISTORICAL_VERSION_SYNTHETIC_PROJECTION '+JSON.stringify({...compareReceipt,probes:probes.length,syntheticWithdrawal:true,realDisconnect:false}));
   }finally{await compareContext.close();}
   assert.equal(authorizeRequests,0);assert.equal(tokenExchanges,0);assert.equal(socketCount,0);assert.deepEqual(calls,[]);
   assert(!calls.some(row=>realCommands.has(row.type)));assert.equal(context.pages().length,1);
   const appReceipt=versionNet.receipt();
   assert.deepEqual(appReceipt.initialMaintenanceGET,[1,1]);assert.deepEqual(appReceipt.directUpdatesGET,[0,0]);
   console.log('DIRECT_VERSION_HTTP '+JSON.stringify(appReceipt));
   console.log(width+': actual direct ownerless App and isolated historical '+versionMode+' attribution/synthetic withdrawal; exact 2 synthetic probes, no real native login/read/write/disconnect');return;
  }
  await connect.waitFor();if(await close.count())await close.click();
  const nativeLabels=page.locator('.ps-sidebar-zone-editor').locator('a').filter({hasText:'Labels verwalten'});
  const nativeSceneLink=page.locator('section[aria-label="Szenen in Home Assistant"]').locator('a');
  if(sceneEditorHandoff){
   assert.equal(await nativeSceneLink.getAttribute('href'),null);
   assert.equal(await nativeSceneLink.isVisible(),false);
  }
  if(labelsHandoff){
   assert.equal(await nativeLabels.getAttribute('href'),null);
   assert.equal(await nativeLabels.isVisible(),false);
  }
  pathMark('connect-click');
  await connect.click();
  if(labelsDenied){
   await page.getByText('PilotSuite-Zonen sind in diesem Ingress-Panel nur für Administrierende zugänglich.',{exact:true}).waitFor();
   assert.equal(await nativeLabels.getAttribute('href'),null);
   assert.equal(await nativeLabels.isVisible(),false);
   if(sceneEditorHandoff){
    await page.evaluate(()=>{location.hash='#ps-native-rules';});
    await page.locator('#ps-view-title').getByText('Automationen & Szenen',{exact:true}).waitFor();
    assert.equal(await nativeSceneLink.getAttribute('href'),null);
    assert.equal(await nativeSceneLink.isVisible(),false);
   }
   assert(!calls.some(row=>row.type.startsWith('config/')||row.type.startsWith('pilotsuite_single_action/')));
   console.log(width+': unconfirmed non-admin cannot open PilotSuite native label handoff; no registry query');
   return;
  }
  const panel=page.locator('ps-zone-action').first();
  if(reportClockApp){
   await panel.getByRole('button',{name:/Laborbüro/}).first().click();
   await panel.locator('[data-ps-sensor-reading="sensor.fixture_temperature"]').waitFor();
   assert.equal(await panel.evaluate(el=>Object.hasOwn(el.ha,'entities')),false,'fixture must retain the actual App facade shape');
   assert.equal(await panel.locator('[data-ps-sensor-report-times]').count(),0);
   assert(calls.some(row=>row.type==='pilotsuite_single_action/workspace'&&row.anchor===anchor));
   assert(!calls.some(row=>row.type.includes('sensor_report_times')||realCommands.has(row.type)));
   console.log(width+': actual App server/facade with valid sensor sidecar but absent registry map safely hides Meldeuhr; no extra read or action');return;
  }
  if(appStoreOriginal){
   await panel.waitFor();await panel.evaluate(el=>el.showNativeSettings(null,{section:'diagnostics'}));
   const section=panel.getByRole('region',{name:'Version und Sicherungen'});await section.getByText('Status gelesen.',{exact:true}).waitFor();
   await section.getByText('0.1.0-alpha.135',{exact:true}).waitFor();assert.equal(await section.getByText('Nicht geprüft: Zuständigkeit, installierte und angebotene Paketversion, ausstehender Neustart und Veröffentlichung.',{exact:true}).count(),1);assert.equal(await section.getByRole('button',{name:'Original-App-Updatekarte öffnen'}).count(),0);
   const menu=page.locator('.ps-menu-toggle'),sidebar=page.locator('#ps-sidebar');if(!await sidebar.isVisible()&&await menu.isVisible())await menu.click();
   await sidebar.getByRole('link',{name:'Diagnose',exact:true}).press('Enter');
   const dialog=page.getByRole('region',{name:'Diagnose',exact:true}),child=dialog.frameLocator('iframe'),link=child.locator('#native-install');await link.waitFor();
   await link.getByText('Installierte Apps in Home Assistant öffnen',{exact:true}).waitFor();assert.equal(await link.getAttribute('href'),'/config/apps/installed');assert.equal(await link.getAttribute('target'),'_top');
   assert.equal(await child.locator('#maintenance-native-marketplace').innerText(),'Nicht geprüft: Zuständigkeit, installierte und angebotene Paketversion, ausstehender Neustart und Veröffentlichung.');
   assert.equal(await child.getByRole('button',{name:'Original-App-Updatekarte öffnen'}).count(),0);assert.equal(context.pages().length,1);assert(!calls.some(row=>realCommands.has(row.type)));
   console.log(width+': actual App positively supplied diagnostic marker still never exposes native update card; official same-tab path, no writes');return;
  }
  if(aiLocalMode){
   await page.waitForFunction(()=>document.querySelector('ps-zone-action')?.ha?.panelContract?.legacy===false);
   await page.evaluate(()=>location.hash='#ps-native-settings');
   const catalogue=panel.getByRole('region',{name:'Styx · AI Task'}),read=catalogue.getByRole('button',{name:'AI-Task-Anbieter lesen'});
   await read.waitFor();assert.equal(calls.filter(r=>r.type.endsWith('/ai_task_catalogue')).length,0);
   await read.click();await catalogue.getByText('Lokale PilotSuite-KI-Aufgaben',{exact:true}).waitFor();
   await catalogue.getByText('Bewerten: Noch nicht freigegeben',{exact:true}).waitFor();
   await catalogue.getByText('Bilder erzeugen: Keine eigene geprüfte Bildentität',{exact:true}).waitFor();
   assert.equal(calls.filter(r=>r.type.endsWith('/ai_task_catalogue')).length,1);
   assert.equal(calls.filter(r=>r.type==='auth').length,1);assert.equal(context.pages().length,1);
   assert(!calls.some(r=>realCommands.has(r.type)||r.type.startsWith('ai_task/')));
   console.log(width+': actual App global AI status, local capabilities distinct and gated, no provider/action/default');return;
  }
  if(brainStyxMode){
   const zone=panel.getByRole('button',{name:/Laborbüro/}).first();await zone.waitFor();await zone.click();
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   if(brainStyxMode==='legacy')await page.waitForFunction(()=>document.querySelector('ps-zone-action')?.ha?.panelContract?.legacy===true);
   await page.evaluate(()=>location.hash='#ps-native-brain');
   await panel.getByRole('button',{name:'In Laborbüro zoomen',exact:true}).click();
   await panel.getByRole('heading',{name:'Zonenkarte: Laborbüro',exact:true}).waitFor();
   const search=panel.locator('.brain-zone-search'),searchInput=search.getByRole('searchbox');
   await searchInput.fill('Testlicht');await search.getByRole('button',{name:'Im Brain finden: Testlicht · Laborbüro · '+light,exact:true}).filter({hasText:'Entität'}).click();
   const marker=panel.locator('[data-brain-search-hit][data-brain-key="'+light+'"]');await marker.waitFor({state:'attached'});
   await panel.locator('.brain-figure[data-brain-flight]').waitFor({state:'detached'});
   const position=await marker.evaluate(el=>[el.style.left,el.style.top]);
   await searchInput.fill('Privater Suchtext');await search.getByRole('button',{name:'Styx im Brain öffnen',exact:true}).click();
   const assistant=panel.getByRole('region',{name:'Styx im Brain',exact:true}),local=assistant.getByRole('textbox',{name:'Frage zur Zone'});
   assert.equal(await local.inputValue(),'');await assistant.getByRole('button',{name:'Suchtext als lokale Frage übernehmen'}).click();assert.equal(await local.inputValue(),'Privater Suchtext');
   await searchInput.fill('Testlicht');await search.getByRole('button',{name:'Im Brain finden: Testlicht · Laborbüro · '+light,exact:true}).filter({hasText:'Entität'}).click();await marker.waitFor({state:'attached'});
   await panel.locator('.brain-figure[data-brain-flight]').waitFor({state:'detached'});
   const free=assistant.getByRole('button',{name:'Freien Styx-Chat öffnen',exact:true});await free.click();
   const modal=page.getByRole('dialog',{name:'Styx',exact:true}),frame=modal.frameLocator('iframe[title="Styx"]');
   const prompt=frame.getByRole('textbox',{name:'Deine Nachricht',exact:true}),check=frame.getByRole('button',{name:'Textanbieter prüfen',exact:true});
   await check.waitFor();assert.equal(await prompt.inputValue(),'');assert.equal(await context.pages().length,1);
   const sendButton=frame.getByRole('button',{name:'Senden',exact:true});assert(await sendButton.isDisabled());
   await prompt.fill('Nur ein lokaler Testentwurf');assert(await sendButton.isDisabled());
   assert.deepEqual(styxBrainNetwork,[]);await frame.getByRole('link',{name:'Styx-Einstellungen',exact:true}).click();
   await frame.getByRole('heading',{name:'Styx-Einstellungen',exact:true}).waitFor();assert.deepEqual(styxBrainNetwork,[]);
   await frame.getByRole('link',{name:'Zurück zum Chat',exact:true}).click();await check.waitFor();assert.deepEqual(styxBrainNetwork,[]);
   await check.click();await frame.getByText('Bereit für deine Nachricht.',{exact:true}).waitFor();
   assert.deepEqual(styxBrainNetwork,['settings:GET']);assert.equal(await prompt.inputValue(),'Nur ein lokaler Testentwurf');
   await modal.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).click();await modal.waitFor({state:'hidden'});
   await marker.waitFor({state:'attached'});assert.deepEqual(await marker.evaluate(el=>[el.style.left,el.style.top]),position);
   assert.equal(await local.inputValue(),'Privater Suchtext');assert.equal(await free.evaluate(el=>el.getRootNode().activeElement===el),true);
   assert.equal(calls.filter(row=>row.type==='auth').length,1);assert(!calls.some(row=>realCommands.has(row.type)||/styx_text|dialog/.test(row.type)));
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   console.log(width+': actual App Brain same-session Styx '+brainStyxMode+', local draft explicit, modal no automatic model catalogue, one deliberate read and no message, map/return focus preserved');return;
  }
  if(registrySearchMode){
   const zone=panel.getByRole('button',{name:/Laborbüro/}).first();await zone.waitFor();await zone.click();
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   if(registrySearchMode==='legacy')await page.waitForFunction(()=>document.querySelector('ps-zone-action')?.ha?.panelContract?.legacy===true);
   await page.evaluate(()=>location.hash='#ps-native-brain');
   const search=panel.locator('.brain-zone-search'),searchInput=search.getByRole('searchbox'),index=search.getByRole('button',{name:'Alle zugeordneten Zonen durchsuchen'});
   await searchInput.waitFor();
   if(brainSceneSearch){
    const card=panel.getByRole('region',{name:'Ausgewählte Szene',exact:true});
    await searchInput.fill('Gespeicherte Testszene');
    await search.getByRole('button',{name:'Im Brain finden: Gespeicherte Testszene · Laborbüro · '+nativeScene,exact:true}).click();
    await card.getByRole('heading',{name:'Gespeicherte Testszene',exact:true}).waitFor();
    await card.getByRole('button',{name:'Szenenvorschau öffnen: Gespeicherte Testszene',exact:true}).waitFor();
    assert.equal(await card.locator('details[open]').count(),0);
    await card.getByRole('button',{name:'Zurück zur Zonenkarte',exact:true}).click();await card.waitFor({state:'hidden'});
    await searchInput.fill('Dashboard-Testszene');
    await search.getByRole('button',{name:'Im Brain finden: Dashboard-Testszene · Laborbüro · '+dashboardScene,exact:true}).click();
    await card.getByRole('button',{name:'Szene starten: Dashboard-Testszene',exact:true}).waitFor();
    await panel.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Gesamtübersicht'}).click();await card.waitFor({state:'hidden'});
    brainSceneRevoked=true;await searchInput.fill('Gespeicherte Testszene');
    await search.getByRole('button',{name:'Im Brain finden: Gespeicherte Testszene · Laborbüro · '+nativeScene,exact:true}).click();
    await search.getByText('Zuordnung nicht mehr bestätigt. Kein Punkt ausgewählt.',{exact:true}).waitFor();
    assert.equal(await card.isVisible(),false);assert(!calls.some(row=>realCommands.has(row.type)||/scene_(?:preview|existing|difference|live|capture)/.test(row.type)));
    assert.equal(context.pages().length,1);assert.equal(calls.filter(row=>row.type==='auth').length,1);
    console.log(width+': actual App Brain scene search uses original cards passively, denies revoked selection, one session and no scene operations');return;
   }
   await searchInput.fill('Laborbuero');
   await search.getByRole('button',{name:'Im Brain finden: Laborbüro · Laborbüro · '+anchor,exact:true}).waitFor();
   await searchInput.fill('Testlicht');
   const reads=()=>calls.filter(row=>row.type==='pilotsuite_single_action/workspace'&&row.include_brain_search===true);
   assert.equal(reads().length,0);
   if(registrySearchMode==='legacy'){assert.equal(await index.isVisible(),false);}
   else{
    await index.click();await search.getByText('Zuordnungsindex gelesen. Treffer sind vorläufig.',{exact:true}).waitFor();
    assert.equal(reads().length,1);await search.getByRole('button',{name:'Im Brain finden: Testlicht · Laborbüro · '+light,exact:true}).click();
    await panel.locator('[data-brain-search-hit][data-brain-key="'+light+'"]').waitFor({state:'attached'});
    assert.equal(reads().length,1);
   }
   assert(!calls.some(row=>realCommands.has(row.type)));
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   console.log(width+': actual App Ingress registry search '+registrySearchMode+', explicit one-shot or no unsupported read');return;
  }
  if(recoveryTest){
   const zone=panel.getByRole('button',{name:/Laborbüro/}).first();await zone.waitFor();await zone.click();
   const heading=panel.getByRole('heading',{name:'Laborbüro',exact:true}).first();await heading.waitFor();
   const selected=await page.evaluate(()=>history.state?.psNativeZone);assert.equal(selected?.anchor,anchor);
   const count=()=>calls.filter(row=>row.type==='auth').length;
   const waitCount=async n=>{for(let i=0;count()<n&&i<100;i++)await new Promise(r=>setTimeout(r,25));assert.equal(count(),n);};
   const visibility=hidden=>page.evaluate(hidden=>{
    Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
    Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>hidden?'hidden':'visible'});
    document.dispatchEvent(new Event('visibilitychange'));
   },hidden);
   await page.clock.install();assert.equal(count(),1);assert.equal(authorizeRequests,1);assert.equal(tokenExchanges,1);
   if(recoveryTest==='positive'){
    await panel.evaluate(el=>{document.fixtureOldConnection=el.ha.connection;document.fixturePending=el.ha.callWS({type:'pilotsuite_single_action/confirm',proof:'synthetic-never-apply'}).then(()=>false,()=>true);});
    for(let i=0;!calls.some(r=>r.proof==='synthetic-never-apply')&&i<50;i++)await new Promise(r=>setTimeout(r,10));
    assert.equal(calls.filter(r=>r.proof==='synthetic-never-apply').length,1);
    await active.close({code:1012,reason:'synthetic private server text'});await waitCount(2);await heading.waitFor();
    assert.equal(await page.evaluate(()=>document.fixturePending),true);assert.equal(calls.filter(r=>r.proof==='synthetic-never-apply').length,1);
    assert(await panel.evaluate(el=>el.ha.connection!==document.fixtureOldConnection&&el.ha.connection.connected));
    assert.equal(authorizeRequests,1);assert.equal(tokenExchanges,1);assert.equal(refreshRequests.length,0);
    assert.deepEqual(await page.evaluate(()=>history.state?.psNativeZone),selected);
    await page.clock.fastForward(65000);await visibility(true);
    await active.close({code:1012});await page.clock.fastForward(1000);
    assert.equal(socketCount,2);assert.equal(refreshRequests.length,0);
    await visibility(false);await waitCount(3);await heading.waitFor();
    assert.equal(refreshRequests.length,1);assert.equal(tokenExchanges,1);assert.equal(authorizeRequests,1);
    assert.deepEqual(await page.evaluate(()=>history.state?.psNativeZone),selected);
    assert.equal(await connect.count(),0);assert.equal(await page.getByText('synthetic private server text',{exact:false}).count(),0);
    // Third transient close within five minutes must not produce an endless retry loop.
    await active.close({code:1012});await connect.waitFor();assert.equal(count(),3);assert.equal(refreshRequests.length,1);
    assert.equal(calls.filter(r=>r.proof==='synthetic-never-apply').length,1);
   }else{
    if(recoveryTest==='mismatch')recoveryActor='fixture-other-actor';
    if(recoveryTest==='invalid')recoveryAuthInvalid=true;
    if(recoveryTest==='denied'||recoveryTest==='route')await page.clock.fastForward(65000);
    const before=calls.length;await active.close({code:1012});
    if(recoveryTest==='route'){
     for(let i=0;!recoveryRefreshWait&&i<100;i++)await new Promise(r=>setTimeout(r,10));assert.ok(recoveryRefreshWait);
     await page.evaluate(()=>{location.hash='#ps-native-rules';});await connect.waitFor();recoveryRefreshWait();
     assert.equal(new URL(page.url()).hash,'#ps-native-rules');
    }else await connect.waitFor();
    assert.equal(authorizeRequests,1);assert.equal(tokenExchanges,1);
    if(recoveryTest==='mismatch'){assert.equal(count(),2);assert(calls.slice(before).some(row=>row.type==='auth/current_user'));}
    if(recoveryTest==='invalid')assert.equal(count(),2);
    if(recoveryTest==='denied'||recoveryTest==='route'){assert.equal(count(),1);assert.equal(refreshRequests.length,1);}
    else assert.equal(refreshRequests.length,0);
    assert(!calls.slice(before).some(row=>row.type==='subscribe_events'||row.type==='get_states'||row.type==='call_service'));
   }
   assert.equal(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('isolated-fixture-refresh')||JSON.stringify([localStorage,sessionStorage]).includes('isolated-fixture-access')||JSON.stringify([localStorage,sessionStorage]).includes('isolated-fixture-new-access')),false);
   assert(!calls.some(row=>row.type==='call_service'));console.log(width+': actual App OAuth reconnect '+recoveryTest+' same grant only, no stored tokens or pending request replay');return;
  }
  if(ruleEditor){
   const zone=panel.getByRole('button',{name:/Laborbüro/}).first();
   await zone.waitFor();await zone.click();
   await panel.getByRole('button',{name:'Automationen und Szenen dieser Zone',exact:true}).click();
   await panel.getByRole('heading',{name:'Nachlaufregel',exact:true}).waitFor();
   const button=panel.getByRole('button',{name:'Original im HA-Automationseditor öffnen',exact:true});
   const proofCalls=()=>calls.filter(row=>row.type.endsWith('/automation_yaml'));
   assert.equal(proofCalls().length,0);
   if(ruleEditor==='legacy'){
    assert.equal(await button.count(),0);return;
   }
   const before=await page.evaluate(()=>JSON.stringify(history.state));
   let visits=0;
   await context.route(new URL('/config/automation/edit/fixture-rule',app.origin).href,route=>{
    assert.equal(route.request().method(),'GET');assert.equal(route.request().headers().referer,undefined);visits++;
    return route.fulfill({contentType:'text/html',body:'<!doctype html><h1>Isolierter HA-Editor</h1>'});
   });
   const blocked=panel.getByText('Diese Originalregel ist nicht mehr eindeutig bestätigt.',{exact:true});
   editorScope='foreign';await button.click();await blocked.waitFor();
   assert.equal(visits,0);assert.equal(proofCalls().length,0);
   editorScope='own';editorProof='deny';await button.click();await blocked.waitFor();
   assert.equal(visits,0);assert.equal(proofCalls().length,1);
   editorProof='delay';await button.click();
   const until=Date.now()+2500;
   while(!releaseEditorProof&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,10));
   assert.ok(releaseEditorProof);
   const old_state=stored[rule],new_state={...old_state,attributes:{...old_state.attributes,id:'foreign-replacement'}};
   const report=(a,b)=>{stored[rule]=b;active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',
    event:{data:{entity_id:rule,old_state:a,new_state:b}}}));};
   report(old_state,new_state);
   await panel.evaluate((el,id)=>new Promise((resolve,reject)=>{
    const deadline=Date.now()+2500;
    const poll=()=>el.ha.states[id]?.attributes?.id==='foreign-replacement'?resolve():
     Date.now()>deadline?reject(Error('mock sample not received')):setTimeout(poll,10);
    poll();
   }),rule);
   releaseEditorProof();await blocked.waitFor();assert.equal(visits,0);
   report(new_state,old_state);editorProof='allow';
   await panel.evaluate((el,id)=>new Promise((resolve,reject)=>{
    const deadline=Date.now()+2500;
    const poll=()=>el.ha.states[id]?.attributes?.id==='fixture-rule'?resolve():
     Date.now()>deadline?reject(Error('mock sample not received')):setTimeout(poll,10);
    poll();
   }),rule);
   const target=context.waitForEvent('page',p=>p!==page);
   await button.click();const editor=await target;
   await editor.getByRole('heading',{name:'Isolierter HA-Editor'}).waitFor();
   assert.equal(await editor.evaluate(()=>window.opener),null);
   await editor.close();
   assert.equal(visits,1);assert.equal(proofCalls().length,3);
   assert.equal(await page.evaluate(()=>JSON.stringify(history.state)),before);
   assert.equal(await panel.getByText('private-synthetic-config',{exact:false}).count(),0);
   assert.equal(calls.filter(row=>row.type==='auth').length,1);
   assert(!calls.some(row=>realCommands.has(row.type)));
   console.log(width+': actual App modern original editor route; stale, wrong scope and denial fail closed; no writes');
   return;
  }
  if(process.env.PILOTSUITE_TEST_MAINTENANCE_RETURN==='1'){
   const menu=page.locator('.ps-menu-toggle'),areas=page.locator('#ps-sidebar').getByRole('navigation',{name:'Arbeitsbereiche',exact:true});
   const zone=panel.getByRole('button',{name:/Laborbüro/}).first();
   await zone.click();
   const zoneHeading=panel.getByRole('heading',{name:'Laborbüro',exact:true}).first();
   await zoneHeading.waitFor();
   const before=await page.evaluate(()=>location.hash);
   if(!await areas.isVisible()&&await menu.isVisible())await menu.click();
   const launch=areas.getByRole('link',{name:'Diagnose',exact:true});
   await launch.press('Enter');
   const utility=page.getByRole('region',{name:'Diagnose',exact:true});
   const frame=utility.frameLocator('iframe');
   const contents=frame.getByRole('navigation',{name:'Auf dieser Diagnoseseite',exact:true});
   await contents.waitFor();
   assert.equal(await frame.getByRole('complementary',{name:'PilotSuite Wartung'}).count(),0);
   assert.equal(await frame.getByRole('link',{name:/Bestand.*Ordnung|Zurück zum System|Cockpit/}).count(),0);
   for(const [name,id] of [['Überblick','overview'],['Updates','updates'],['Sicherungen','backups'],['Helfer','helpers'],['Recovery','recovery']])
    assert.equal(await contents.getByRole('link',{name,exact:true}).getAttribute('href'),'#maintenance-'+id);
   await contents.getByRole('link',{name:'Sicherungen',exact:true}).press('Enter');
   assert.match(await frame.locator('body').evaluate(el=>el.ownerDocument.location.hash),/#maintenance-backups$/);
   const contextLink=frame.getByRole('link',{name:'Globale Funktionsauswahl in PilotSuite',exact:true});
   assert.equal(await contextLink.getAttribute('target'),null);
   assert.equal(await contextLink.getAttribute('href'),'./#ps-config');
   assert.ok(await contents.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   await utility.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).press('Enter');
   await utility.waitFor({state:'hidden'});await zoneHeading.waitFor();
   assert.equal(await page.evaluate(()=>location.hash),before);
   const returnFocus=width<800?menu:launch;
   assert.ok(await returnFocus.evaluate(el=>el.getRootNode().activeElement===el));
   assert.equal(calls.filter(row=>row.type==='auth').length,1);
   assert.deepEqual(calls.filter(row=>realCommands.has(row.type)),[]);
   console.log(width+': actual App diagnosis has only one return, local section navigation, and exact prior zone/focus');
   return;
  }
  if(connectionMode){
   const menu=page.locator('.ps-menu-toggle'),settings=page.locator('details.ps-sidebar-settings');
   const expected={
    'native':'Neuere PilotSuite-Anbindung erkannt.',
    'legacy':'Ältere PilotSuite-Anbindung erkannt.',
    'stock':'Home Assistant ohne erkannte PilotSuite-Anbindung.',
    'unavailable':'Die PilotSuite-Anbindung konnte nicht bestätigt werden.',
   }[connectionMode];
   if(connectionMode==='stock')await page.getByRole('button',{name:'Bestand aus Home Assistant lesen',exact:true}).waitFor();
   else if(connectionMode==='unavailable')await page.getByText('Home Assistant ist verbunden. Die PilotSuite-Anbindung konnte nicht bestätigt werden. Keine Steuerung verfügbar.',{exact:true}).waitFor();
   else await panel.getByRole('button',{name:/Laborbüro/}).first().waitFor();
   const probesBefore=calls.filter(row=>row.type.startsWith('pilotsuite_single_action/')).length;
   if(!await settings.isVisible()&&await menu.isVisible())await menu.click();
   assert.equal(await settings.count(),1);
   assert.equal(await settings.evaluate(el=>el.parentElement.matches('nav.ps-nav')),true);
   assert.equal(await page.getByText('Einrichtung und System',{exact:true}).count(),0);
   const help=page.getByRole('navigation',{name:'Wiki und API',exact:true});
   assert.equal(await help.getByRole('link',{name:'Dokumentation',exact:true}).getAttribute('href'),'dokumentation');
   assert.equal(await help.getByRole('link',{name:'Swagger',exact:true}).getAttribute('href'),'swagger');
   if(!await settings.evaluate(el=>el.open))await settings.locator('summary').press('Enter');
   assert.equal(await settings.getByRole('link',{name:'Diagnose',exact:true}).count(),0);
   const diagnose=page.locator('nav.ps-nav > a[href="maintenance"]');
   assert.equal(await diagnose.count(),1);
   assert.equal(await diagnose.innerText(),'Diagnose');
   assert.equal(await diagnose.isVisible(),true);
   await settings.getByRole('link',{name:'PilotSuite & Verbindung',exact:true}).press('Enter');
   const status=page.locator('#ps-connection-settings');
   await assertSeparateAppConnection(status);
   await status.getByText(expected,{exact:false}).waitFor();
   assert.equal(await status.getByRole('button',{name:/verbinden|installieren/i}).count(),0);
   assert.equal(calls.filter(row=>row.type.startsWith('pilotsuite_single_action/')).length,probesBefore);
   assert.equal(calls.filter(row=>row.type==='auth').length,1);
   if(process.env.PILOTSUITE_TEST_SETTINGS_SECTIONS==='1'){
    const hub=page.getByRole('region',{name:'Einstellungen in PilotSuite'});
    assert.equal(await hub.getByRole('link',{name:'Diagnose',exact:true}).count(),0);
    for(const [name,target] of [['PilotSuite & Updates','updates'],['Sicherungen','backups']]){
     const entry=hub.getByRole('link',{name,exact:true});
     await entry.press('Enter');
     const title=target==='updates'?'Diagnose · Version und Update':'Diagnose · Sicherungen';
     const modal=page.getByRole('region',{name:title,exact:true}),child=modal.frameLocator('iframe');
     assert.equal(await modal.locator('h2').textContent(),title);assert.equal(await modal.locator('iframe').getAttribute('title'),title);
     await child.getByRole('navigation',{name:'Auf dieser Diagnoseseite',exact:true}).waitFor();
     assert.equal(await child.locator('body').evaluate(el=>el.ownerDocument.location.hash),'#maintenance-'+target);
     assert.equal(await page.evaluate(()=>location.hash),'#ps-config');
     await modal.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).press('Enter');
     await modal.waitFor({state:'hidden'});await hub.waitFor();
     assert.ok(await entry.evaluate(el=>el.ownerDocument.activeElement===el));
    }
    assert.equal(calls.filter(row=>row.type.startsWith('pilotsuite_single_action/')).length,probesBefore);
    assert.equal(calls.filter(row=>row.type==='auth').length,1);
   }
   console.log(width+': App settings capability status '+connectionMode+' reuses established state');
   return;
  }
  if(process.env.PILOTSUITE_EXPECT_RULE_CAMERA==='1'){
   const zone=panel.getByRole('button',{name:/Laborbüro/}).first();
   await zone.click();
   await panel.getByRole('button',{name:'Automationen und Szenen dieser Zone',exact:true}).click();
   await panel.getByRole('button',{name:'Regel im Brain ansehen',exact:true}).click();
   const title=panel.getByText('Regelkarte: Nachlaufregel',{exact:true});
   const stage=panel.locator('.brain-figure');
   await title.waitFor();
   const geometry=()=>stage.locator('.brain-objects').evaluate(root=>[...root.querySelectorAll('path,g[transform],circle')]
      .map(row=>row.getAttribute('d')??row.getAttribute('transform')??row.getAttribute('r')));
   const mapNodes=await stage.locator('.brain-region').evaluateAll(nodes=>nodes.map(el=>({key:el.dataset.brainKey,kind:el.dataset.nodeType,hidden:el.hidden})));
   assert(mapNodes.some(row=>row.kind==='input')&&mapNodes.some(row=>row.kind==='rule')&&mapNodes.some(row=>row.kind==='branch')&&mapNodes.some(row=>row.kind==='output'),JSON.stringify(mapNodes));
   if(ruleConfig)assert(mapNodes.some(row=>row.kind==='condition')&&await stage.locator('.brain-rule-association').count()>0);
   assert(mapNodes.every(row=>!row.hidden),JSON.stringify(mapNodes));
   assert.equal(await stage.locator('.brain-rule-node-caption').count(),mapNodes.length);
   const before=await geometry();
   const zoomOut=panel.getByRole('button',{name:'Herauszoomen',exact:true});
   await zoomOut.click();
   assert(await title.isVisible(),'camera minus must not leave the selected rule');
   assert.notDeepEqual(await geometry(),before);
   const scoped=await geometry();
   await panel.getByRole('button',{name:'Heranzoomen',exact:true}).click();
   assert.notDeepEqual(await geometry(),scoped);
   await stage.focus();
   await stage.press('-');await title.waitFor();
   const keyZoom=await geometry();await stage.press('+');
   assert.notDeepEqual(await geometry(),keyZoom);
   const wheel=(dy)=>stage.evaluate((el,dy)=>el.dispatchEvent(new WheelEvent('wheel',{deltaY:dy,ctrlKey:true,bubbles:true,cancelable:true})),dy);
   const pinchBefore=await geometry();assert.equal(await wheel(200),false);
   assert.notDeepEqual(await geometry(),pinchBefore);assert(await title.isVisible());
   const pinchAfter=await geometry();assert.equal(await wheel(-200),false);assert.notDeepEqual(await geometry(),pinchAfter);
   await panel.getByRole('button',{name:'Auslöser, Bedingungen und Ziele',exact:true}).click();
   await panel.getByRole('region',{name:'Konfigurierte Bedingungen',exact:true}).waitFor();
   await panel.getByRole('button',{name:'Zur Regelkarte',exact:true}).click();
   await panel.getByRole('button',{name:'Zurück zum Automationseditor',exact:true}).click();
   await panel.getByRole('heading',{name:'Nachlaufregel',exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>history.state?.psNativeRules?.anchor),anchor);
   assert.equal(calls.filter(row=>row.type==='auth').length,1);
   assert(!calls.some(row=>realCommands.has(row.type)||row.type.endsWith('/brain_runs')));
   console.log(width+': actual App rule editor→same rule, remains selected while zooming by button/key/wheel, flowchart controls and exact editor return');
   return;
  }
  if(routeStream){
   const menu=page.locator('.ps-menu-toggle'),brain=page.locator('a[href="#ps-native-brain"]');
   const sceneLink=page.getByRole('link',{name:'HA-Szeneneditor öffnen (neuer Tab)',exact:true});
   const appTitle=page.locator('#ps-view-title');
   const zone=panel.getByRole('button',{name:/Laborbüro/}).first();
   await zone.waitFor();await zone.click();
   const rules=panel.getByRole('button',{name:'Automationen und Szenen dieser Zone',exact:true});
   await rules.click();
   await panel.getByRole('heading',{name:'Automationseditor · Laborbüro',exact:true}).waitFor();
   assert.equal(new URL(page.url()).hash,'#ps-native-rules');
   await sceneLink.waitFor({timeout:2500});
   await panel.getByRole('button',{name:'Regel im Brain ansehen',exact:true}).first().click();
   await appTitle.getByText('3D-Brain',{exact:true}).waitFor();
   assert.equal(await sceneLink.count(),0,'rules-only handoff cannot remain on the Brain after internal jump');
   await page.evaluate(()=>history.go(-2));
   const settings=panel.getByRole('button',{name:'Einstellungen dieser Zone',exact:true});
   delaySettings=true;await settings.click();
   const until=Date.now()+2500;
   while(!releaseSettings&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,10));
   assert.ok(releaseSettings);
   if(!await brain.isVisible()&&await menu.isVisible())await menu.click();
   await brain.click();
   const elementBefore=await panel.evaluate(el=>(el.routeStreamMarker='same',el.routeStreamMarker));
   const old_state=stored[anchor],new_state={...old_state,state:'on'};
   stored[anchor]=new_state;
   active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:anchor,old_state,new_state}}}));
   releaseSettings();
   await appTitle.getByText('3D-Brain',{exact:true}).waitFor();
   await panel.getByRole('button',{name:'In Laborbüro zoomen',exact:true}).waitFor();
   await panel.evaluate((el,id)=>new Promise((resolve,reject)=>{
    const deadline=Date.now()+2500;
    const check=()=>el.ha.states[id]?.state==='on'?resolve():Date.now()>deadline?reject(Error('mock sample not received')):setTimeout(check,10);
    check();
   }),anchor);
   assert.equal(await panel.evaluate(el=>el.routeStreamMarker),elementBefore);
   assert.equal(await panel.getByText('Verspätete Einstellungen',{exact:false}).count(),0);
   assert.equal(await sceneLink.count(),0);
   assert.equal(new URL(page.url()).hash,'#ps-native-brain');
   assert.equal(calls.filter(row=>row.type==='auth').length,1);
   assert.deepEqual([...subscriptions.keys()],['state_changed']);
   assert(!calls.some(row=>row.type==='call_service'||row.type.endsWith('/confirm')));
   console.log(width+': actual App internal Rules→Brain and rapid Settings→Brain under live state stream; no stale route UI/response, no extra connection');
   return;
  }
  if(sceneEditorHandoff){
   if(editorMode==='stock')await page.getByRole('button',{name:'Bestand aus Home Assistant lesen',exact:true}).waitFor();
   else{
    const zone=panel.getByRole('button',{name:/Laborbüro/}).first();
    await zone.waitFor();await zone.click();
    await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   }
   const menu=page.locator('.ps-menu-toggle'),rules=page.locator('a[href="#ps-native-rules"]');
   assert.equal(await nativeSceneLink.isVisible(),false);
   if(!await rules.isVisible()&&await menu.isVisible())await menu.click();
   await rules.click();
   await nativeSceneLink.waitFor();
   assert.equal(new URL(page.url()).hash,'#ps-native-rules');
   if(editorMode!=='stock'){
    const selected=panel.getByRole('heading',{name:'Automationseditor · Laborbüro',exact:true});
    await selected.waitFor();
    assert.equal(await page.evaluate(()=>history.state?.psNativeRules?.anchor),anchor);
   }
   const before=await page.evaluate(()=>JSON.stringify(history.state));
   const target=new URL('/config/scene/dashboard',app.origin);
   let nativeVisits=0;
   await context.route(target.href,route=>{
    assert.equal(route.request().method(),'GET');assert.equal(route.request().headers().referer,undefined);
    nativeVisits++;return route.fulfill({contentType:'text/html',body:'<!doctype html><h1>Isolierter HA-Szeneneditor</h1>'});
   });
   assert.equal(await nativeSceneLink.getAttribute('target'),'_blank');
   assert.equal(await nativeSceneLink.getAttribute('rel'),'noopener noreferrer');
   const newTab=context.waitForEvent('page');await nativeSceneLink.focus();await nativeSceneLink.press('Enter');
   const popup=await newTab;await popup.waitForURL(target.href);
   assert.equal(await popup.evaluate(()=>window.opener),null);
   await popup.close();
   assert.equal(nativeVisits,1);
   assert.ok(await nativeSceneLink.evaluate(el=>document.activeElement===el));
   assert.equal(await page.evaluate(()=>JSON.stringify(history.state)),before);
   assert.equal(calls.filter(row=>row.type==='auth').length,1);
   assert(!calls.some(row=>row.type==='call_service'||row.type.endsWith('/confirm')||row.type.includes('scene_')));
   console.log(width+': '+editorMode+' native Scene editor handoff is GET only, no context data or action, same App zone and session');
   return;
  }
  if(presenceNames){
   const menu=page.locator('.ps-menu-toggle'),group=page.locator('.ps-sidebar-zones');
   const expected=['Laborbüro','Außenbereich','Badbereich','Zonenpräsenz Archiv','Zonenpräsenz'];
   const overview=panel.getByRole('list',{name:'Habitus-Zonen',exact:true});
   await overview.waitFor();
   if(!await group.isVisible()&&await menu.isVisible())await menu.click();
   await group.locator('summary').press('Enter');
   const list=group.getByRole('list',{name:'Direkt zur Habitus-Zone',exact:true});
   await list.getByRole('button').first().waitFor();
   assert.deepEqual((await list.getByRole('button').allTextContents()).slice(0,5),expected);
   assert(await list.getByRole('button').evaluateAll(nodes=>nodes.every(el=>
     ['::before','::after'].every(pseudo=>['none','normal'].includes(getComputedStyle(el,pseudo).content))&&getComputedStyle(el.closest('li')).listStyleType==='none')),'no dot or marker added by CSS');
   assert.deepEqual((await overview.locator('li button > strong').allTextContents()).slice(0,5),expected);
   const office=list.getByRole('button',{name:'Laborbüro',exact:true});
   assert.equal(await office.getAttribute('data-zone-anchor'),anchor);
   await office.press('Enter');
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   const switcher=panel.locator('.zone-menu');
   await switcher.locator('summary').press('Enter');
   assert.deepEqual((await switcher.getByRole('button').allTextContents()).slice(0,4),expected.slice(1));
   assert.equal(await panel.evaluate((el,anchor)=>el.ha.states[anchor].attributes.friendly_name,anchor),officeName);
   assert.deepEqual(calls.filter(row=>realCommands.has(row.type)),[]);
   console.log(width+': actual App preserves source/IDs and renders plain exact navigation names in sidebar, overview and switcher');
   return;
  }
  if(motionPair){
   await panel.getByRole('button',{name:/Laborbüro/}).first().waitFor();
   const menu=page.locator('.ps-menu-toggle'),brain=page.locator('a[href="#ps-native-brain"]');
   if(!await brain.isVisible()&&await menu.isVisible())await menu.click();
   await brain.click();
   if(process.env.PILOTSUITE_TEST_ZONE_SIDEBAR_SELECTION==='1'){
    const group=page.locator('.ps-sidebar-zones');
    const showMenu=async()=>{if(!await group.isVisible()&&await menu.isVisible())await menu.click();};
    await showMenu();await group.getByText('Habitus-Zonen',{exact:true}).press('Enter');
    const list=group.getByRole('list',{name:'Direkt zur Habitus-Zone',exact:true});
    const overview=group.getByRole('link',{name:'Zonenübersicht',exact:true});
    assert.equal(await list.getByRole('link').count(),0);
    const office=list.getByRole('button',{name:'Laborbüro',exact:true});
    await office.press('Enter');
    await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
    await showMenu();
    assert.equal(await list.getByRole('button').count(),13);
    assert.deepEqual(await group.locator('[aria-current]').allTextContents(),['Laborbüro']);
    assert.equal(await office.getAttribute('aria-current'),'location');
    await overview.press('Enter');
    await panel.getByRole('button',{name:/Laborbüro/}).first().waitFor();
    await showMenu();
    assert.deepEqual(await group.locator('[aria-current]').allTextContents(),['Zonenübersicht']);
    assert.equal(await overview.getAttribute('aria-current'),'page');
    await page.goBack();
    await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
    assert.deepEqual(await group.locator('[aria-current]').allTextContents(),['Laborbüro']);
    assert.equal(await calls.filter(row=>row.type==='auth').length,1);
    assert.deepEqual(calls.filter(row=>realCommands.has(row.type)),[]);
    console.log(width+': actual App sidebar highlights only the exact current zone or the separate overview');
    return;
   }
   const toggle=panel.getByText('Wegkarte · Beobachtete Sensorfolgen',{exact:true});
   await toggle.waitFor();
   assert.equal(await panel.locator('.brain-overview-zone').count(),13);
   assert(await toggle.evaluate(el=>Boolean(el.compareDocumentPosition(el.getRootNode().querySelector('.brain-index'))&
    Node.DOCUMENT_POSITION_FOLLOWING)),'Wegkarte must be reachable before the 13-zone name list');
   assert(await toggle.evaluate(el=>Boolean(el.getRootNode().querySelector('.brain-figure').compareDocumentPosition(el)&
    Node.DOCUMENT_POSITION_FOLLOWING)),'Wegkarte belongs beneath the existing map');
   const history=()=>calls.filter(otherHistoryRead);
   await toggle.click();
   const first=panel.getByRole('combobox',{name:'Erste Zone',exact:true});
   const second=panel.getByRole('combobox',{name:'Zweite Zone',exact:true});
   const compare=panel.getByRole('button',{name:'Vergleich lesen',exact:true});
   const directions=panel.getByRole('list',{name:'Beobachtete Folgen je Richtung',exact:true});
   await first.selectOption(anchor);await second.selectOption(anchor);
   assert.equal(await compare.isDisabled(),true);
   await second.selectOption(kitchen);assert.equal(history().length,0);
   await compare.click();
   await directions.waitFor();
   const historical=panel.locator('.stock-motion-history-map');
   await historical.getByText('Historischer Vergleich · keine Live-Pfade',{exact:true}).waitFor();
   assert.deepEqual(await historical.locator('.stock-motion-map-names strong').allTextContents(),['Laborbüro','Laborküche']);
   assert.deepEqual(await historical.locator('[data-motion-direction] b').allTextContents(),['1','1']);
   assert.deepEqual(await historical.locator('[data-motion-direction] svg path:nth-child(2)').evaluateAll(rows=>rows.map(el=>el.getAttribute('d'))),
    ['M 89 2 L 96 7 L 89 12','M 11 2 L 4 7 L 11 12']);
   assert.ok(await historical.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().width<=el.ownerDocument.defaultView.innerWidth));

   assert(await directions.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&[...el.children].every(row=>row.scrollWidth<=row.clientWidth+1)));
   assert.equal(await directions.getByRole('img',{name:'gefolgt von'}).count(),2);
   await panel.getByText(/keine Live-Aktivität, Wege von Personen oder Regelverbindungen/).waitFor();
   assert.equal(await panel.locator('.brain-running-path,.brain-verified-edge').count(),0);
   assert.deepEqual(await directions.getByRole('listitem').allTextContents(),[
    'Laborbüro→Laborküche1 beobachtete Folge','Laborküche→Laborbüro1 beobachtete Folge']);
   await panel.getByText(/Datenlücken vorhanden.*Vollständige Abdeckung/).waitFor();
   assert.equal(history().length,1);
   const scopedReads=calls.filter(row=>row.type==='config/entity_registry/get_entries');
   assert.deepEqual(scopedReads.map(row=>row.entity_ids),[[anchor,kitchen,motionA,motionB],[anchor,kitchen,motionA,motionB]]);
   sharedMotion=true;await compare.click();
   await panel.getByText(/Kein auswertbarer Vergleich/).waitFor();
   assert.equal(history().length,1,'shared sensor does not authorize history read');
   sharedMotion=false;delayMotion=true;await compare.click();
   const until=Date.now()+2500;
   while(!releaseMotion&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,10));
   assert.ok(releaseMotion);registry[motionB].id='changed-motion-id';releaseMotion();
   await panel.getByText(/Kein auswertbarer Vergleich/).waitFor();
   assert.equal(await directions.isVisible(),false);
   assert.equal(await historical.isVisible(),false);
   assert.equal(history().length,2);
   assert.deepEqual([...subscriptions.keys()],['state_changed']);
   assert(!calls.some(row=>row.type==='call_service'||row.type.endsWith('/confirm')||row.type.endsWith('/brain_motion_routes')));
   console.log(width+': actual App old mocked HA; independently counted A→B/B→A, restored sample excluded, shared/stale sources refused, no additional subscription/write');
   return;
  }
  if(rulesAuth){
   await panel.getByRole('button',{name:/Laborbüro/}).first().waitFor();
   const menu=page.locator('.ps-menu-toggle'),rules=page.locator('a[href="#ps-native-rules"]');
   if(!await rules.isVisible()&&await menu.isVisible())await menu.click();
   await rules.click();
   await panel.getByRole('button',{name:/Laborbüro/}).first().click();
   const regulator=panel.getByText('Nachlauf Basis',{exact:true}).first();
   await regulator.waitFor();
   const selected=await page.evaluate(()=>history.state?.psNativeRules);
   assert.deepEqual(selected,{anchor});
   await page.reload();await connect.waitFor();if(await close.count())await close.click();
   assert.equal(authorizeRequests,1);
   assert.deepEqual(await page.evaluate(()=>history.state?.psNativeRules),selected);
   authOutcome='error';await connect.click();
   await page.getByText('Home-Assistant-Anmeldung nicht bestätigt.',{exact:true}).waitFor();
   assert.equal(new URL(page.url()).hash,'#ps-native-rules');
   assert.deepEqual(await page.evaluate(()=>history.state?.psNativeRules),selected);
   assert.equal(tokenExchanges,1);
   const before=calls.length;
   authOutcome='code';await connect.click();
   await regulator.waitFor();
   assert.equal(new URL(page.url()).hash,'#ps-native-rules');
   assert.deepEqual(await page.evaluate(()=>history.state?.psNativeRules),selected);
   assert(calls.slice(before).some(row=>row.type==='pilotsuite_single_action/workspace'&&row.anchor===anchor&&row.include_rule_parameters===true));
   assert.equal(tokenExchanges,2);assert.equal(authorizeRequests,3);
   assert(!calls.some(row=>row.type==='call_service'||row.type.endsWith('/confirm')));
   console.log(width+': actual App, selected scoped rules return after standard reload, denied login and manual retry (same zone, new normal session, no write)');
   return;
  }
  if(reloadAuth){
   const zone=panel.getByRole('button',{name:/Laborbüro/}).first();
   await zone.waitFor();await zone.click();
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   const selected=await page.evaluate(()=>history.state?.psNativeZone);
   assert.equal(selected?.anchor,anchor);
   assert.equal(authorizeRequests,1);assert.equal(tokenExchanges,1);
   await page.reload();await connect.waitFor();if(await close.count())await close.click();
   assert.equal(authorizeRequests,1,'no automatic OAuth navigation on reload');
   assert.deepEqual(await page.evaluate(()=>history.state?.psNativeZone),selected);
   authOutcome='error';await connect.click();
   await page.getByText('Home-Assistant-Anmeldung nicht bestätigt.',{exact:true}).waitFor();
   await connect.waitFor();
   assert.equal(new URL(page.url()).search,'');assert.equal(new URL(page.url()).hash,'#ps-native-zones');
   assert.deepEqual(await page.evaluate(()=>history.state?.psNativeZone),selected);
   assert.equal(await page.evaluate(()=>sessionStorage.getItem('pilotsuite.ingress.oauth.v1')),null);
   assert.equal(authorizeRequests,2);assert.equal(tokenExchanges,1,'denial must not exchange any token');
   authOutcome='code';await connect.click();
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   assert.deepEqual(await page.evaluate(()=>history.state?.psNativeZone),selected);
   assert.equal(authorizeRequests,3);assert.equal(tokenExchanges,2);
   assert.equal(calls.filter(row=>row.type==='auth').length,2);
   assert.equal(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('isolated-fixture-access')),false);
   console.log(width+': actual App, ordinary same-tab reload + correlated OAuth denial preserves exact route, then explicit retry; no automatic auth, no stored token');
   return;
  }
  if(process.env.PILOTSUITE_EXPECT_HIDDEN_NATIVE_RENDER==='1'){
   const zone=panel.getByRole('button',{name:/Laborbüro/}).first();
   await zone.waitFor();await zone.click();
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   const selected=await page.evaluate(()=>history.state?.psNativeZone);
   assert.equal(selected?.anchor,anchor);
   await panel.evaluate((el,id)=>{
    const original=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'hass').set;
    const counters=window.psDeliveryProbe={states:[],pause:0,hidden:false};
    Object.defineProperty(el,'hass',{configurable:true,set(facade){
     counters.states.push(facade.states[id]?.state);original.call(this,facade);
    }});
    const oldPause=el.pauseBrainActivity;
    el.pauseBrainActivity=()=>{counters.pause++;oldPause?.();};
   },anchor);
   const report=async(value)=>{
    const old_state=stored[anchor],new_state={...old_state,state:value};
    stored[anchor]=new_state;
    active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:anchor,old_state,new_state}}}));
    await panel.evaluate((el,[id,value])=>new Promise((resolve,reject)=>{
     const deadline=Date.now()+2500;
     const check=()=>el.ha.states[id]?.state===value?resolve():Date.now()>deadline?reject(Error('mock sample not received')):setTimeout(check,10);
     check();
    }),[anchor,value]);
   };
   const deliveries=()=>page.evaluate(()=>window.psDeliveryProbe.states);
   await report('off');assert.deepEqual(await deliveries(),['off']);
   const menu=page.locator('.ps-menu-toggle');
   if(await menu.getAttribute('aria-expanded')==='false')await menu.click();
   const wiki=page.getByRole('navigation',{name:'Wiki und API',exact:true}).getByRole('link',{name:'Dokumentation',exact:true});
   const returnTarget=width<800?menu:wiki;
   await wiki.click();
   const modal=page.getByRole('dialog',{name:'Dokumentation',exact:true});await modal.waitFor();
   let reads=calls.length;
   for(const value of ['on','off','on','off','on'])await report(value);
   assert.deepEqual(await deliveries(),['off']);
   assert.equal(calls.length,reads,'covered state changes must not cause network requests');
   await modal.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).click();
   await modal.waitFor({state:'hidden'});
   assert.deepEqual(await deliveries(),['off','on']);
   assert(await returnTarget.evaluate(el=>document.activeElement===el));
   assert.deepEqual(await page.evaluate(()=>history.state?.psNativeZone),selected);
   const visibility=hidden=>page.evaluate(value=>{
    const counters=window.psDeliveryProbe;
    if(!Object.hasOwn(document,'hidden'))Object.defineProperty(document,'hidden',{configurable:true,get:()=>counters.hidden});
    counters.hidden=value;document.dispatchEvent(new Event('visibilitychange'));
   },hidden);
   await visibility(true);reads=calls.length;
   for(const value of ['off','on','off'])await report(value);
   assert.deepEqual(await deliveries(),['off','on']);
   assert.equal(calls.length,reads);
   await visibility(false);assert.deepEqual(await deliveries(),['off','on','off']);
   await visibility(false);assert.deepEqual(await deliveries(),['off','on','off']);
   await report('on');assert.deepEqual(await deliveries(),['off','on','off','on']);
   assert.equal(await page.evaluate(()=>window.psDeliveryProbe.pause),1,'utility paused without automatic resume');
   assert.equal(calls.filter(row=>row.type==='auth').length,1);
   assert.deepEqual([...subscriptions.keys()],['state_changed']);
   assert(!calls.some(row=>row.type==='call_service'||row.type.endsWith('/confirm')));
   console.log(width+': actual App, Wiki coverage + simulated document visibility suppress hidden renderer fan-out, one fresh update on return, same route/focus/session and no extra network');
   return;
  }
  if(swaggerMode&&process.env.PILOTSUITE_EXPECT_WIKI_SWAGGER_ROUTE==='1'){
   const zone=panel.getByRole('button',{name:/Laborbüro/}).first();
   await zone.waitFor();await zone.click();
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   const selected=await page.evaluate(()=>history.state?.psNativeZone);
   const menu=page.locator('.ps-menu-toggle');
   if(await menu.getAttribute('aria-expanded')==='false')await menu.click();
   const launch=page.getByRole('navigation',{name:'Wiki und API',exact:true}).getByRole('link',{name:'Dokumentation',exact:true});
   const returnTarget=width<800?menu:launch;
   const wiki=page.getByRole('dialog',{name:'Dokumentation',exact:true});
   const swagger=page.getByRole('dialog',{name:'Swagger',exact:true});
   await launch.click();await wiki.waitFor();
   await wiki.frameLocator('iframe').getByRole('link',{name:'Swagger UI öffnen',exact:true}).click();
   await swagger.waitFor({timeout:3000});
   assert.equal(await wiki.count(),0);
   const native=swagger.getByRole('button',{name:'Native Lichtprüfung öffnen',exact:true});
   assert.equal(await native.count(),swaggerMode==='modern'?1:0);
   if(swaggerMode==='legacy')await swagger.getByText('Die native Lichtprüfung ist für diese Verbindung nicht bestätigt.',{exact:false}).waitFor();
   await swagger.frameLocator('iframe').getByRole('link',{name:'Zur Projekt-Dokumentation',exact:true}).click();
   await wiki.waitFor();
   assert.equal(await swagger.count(),0);
   assert.equal(await wiki.getByRole('button',{name:'Native Lichtprüfung öffnen',exact:true}).count(),0);
   await wiki.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).click();
   await wiki.waitFor({state:'hidden'});
   assert(await returnTarget.evaluate(el=>document.activeElement===el));
   assert.deepEqual(await page.evaluate(()=>history.state?.psNativeZone),selected);
   assert.deepEqual(nativeSwaggerVisits,[]);
   assert.equal(calls.filter(row=>row.type==='auth').length,1);
   assert(!calls.some(row=>row.type==='call_service'||row.type.endsWith('/confirm')));
   console.log(width+': '+swaggerMode+' Wiki↔Swagger own capability headings and same-zone, same-session return; no native action or navigation');
   return;
  }
  if(swaggerMode){
   if(swaggerMode==='denied')
    await page.getByText('Home Assistant ist verbunden. Die PilotSuite-Anbindung konnte nicht bestätigt werden. Keine Steuerung verfügbar.',{exact:true}).waitFor();
   else {
    const zone=panel.getByRole('button',{name:/Laborbüro/}).first();await zone.waitFor();
    if(swaggerMode==='modern'){await zone.click();await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();}
   }
   const menu=page.locator('.ps-menu-toggle');
   if(await menu.getAttribute('aria-expanded')==='false')await menu.click();
   const launch=page.getByRole('navigation',{name:'Wiki und API',exact:true}).getByRole('link',{name:'Swagger',exact:true});
   const returnTarget=width<800?menu:launch;
   await page.evaluate(()=>window.psSwaggerHandoffMarker='same-app-session');
   await launch.click();
   const modal=page.getByRole('dialog',{name:'Swagger',exact:true});
   await modal.waitFor();
   await modal.frameLocator('iframe').getByRole('button',{name:'API-Referenz',exact:true}).waitFor();
   const handoff=modal.getByRole('button',{name:'Native Lichtprüfung öffnen',exact:true});
   assert.deepEqual(nativeSwaggerVisits,[]);
   if(swaggerMode==='modern'){
    await handoff.waitFor();
    const pages=context.pages().length;
    const originBefore=await page.evaluate(()=>location.origin);
    const authBefore=calls.filter(row=>row.type==='auth').length;
    await handoff.click();
    await host.getByRole('heading',{name:'Isolierte native Lichtprüfung',exact:true}).waitFor();
    assert.equal(context.pages().length,pages);
    const target=new URL(host.url());
    assert.equal(target.origin,originBefore);
    assert.equal(target.pathname,'/pilotsuite-swagger');assert.match(target.search,/^\?ps-return=[a-f0-9]{32}$/);
    assert.deepEqual(nativeSwaggerVisits,[{method:'GET',url:host.url()}]);
    const returnRecord=await host.evaluate(()=>JSON.parse(sessionStorage.getItem('ps-native-utility-return')));
    assert.equal(returnRecord.token,target.searchParams.get('ps-return'));
    assert.equal(returnRecord.location.anchor,anchor);assert.equal(returnRecord.location.view,'zones');
    assert.deepEqual(Object.keys(returnRecord.location).sort(),['actor','anchor','room','view']);
    assert.equal(calls.filter(row=>row.type==='auth').length,authBefore);
    await host.goBack();
    if(embeddedSwagger)assert.equal(new URL(host.url()).pathname,framePath);
    else assert.match(new URL(host.url()).pathname,/^\/api\/hassio_ingress\//);
    assert.equal(context.pages().length,pages);
    console.log(width+': same-page native Swagger, scoped opaque return, Browser Back, no extra session or action');
    assert(!calls.some(row=>row.type==='call_service'||row.type.endsWith('/confirm')));
    return;
   }else{
    assert.equal(await handoff.count(),0);
    await modal.getByText('Die native Lichtprüfung ist für diese Verbindung nicht bestätigt.',{exact:false}).waitFor();
   }
   await modal.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).click();
   await modal.waitFor({state:'hidden'});
   assert(await returnTarget.evaluate(el=>document.activeElement===el));
   assert.equal(await page.evaluate(()=>window.psSwaggerHandoffMarker),'same-app-session');
   assert.equal(calls.filter(row=>row.type==='auth').length,1);
   assert(!calls.some(row=>row.type==='call_service'||row.type.endsWith('/confirm')));
   console.log(width+': '+swaggerMode+' Swagger handoff, static reference and same App return verified');
   return;
  }
  if(editorMode){
   const menu=page.locator('.ps-menu-toggle');
   const branch=page.locator('.ps-sidebar-zone-editor');
   const openBranch=async()=>{
    if(await menu.getAttribute('aria-expanded')==='false')await menu.click();
    if(await branch.getAttribute('open')===null)await branch.locator('summary').click();
   };
   if(editorMode==='stock'){
    const inventory=page.getByRole('button',{name:'Bestand aus Home Assistant lesen'});
    await inventory.waitFor();
    await openBranch();
    await branch.getByRole('link',{name:'Zonenbestand lesen',exact:true}).click();
    await inventory.waitFor();
    assert.equal(page.url(),app.href+'#ps-native-zones');
   }else{
    const zone=panel.getByRole('button',{name:/Laborbüro/}).first();
    await zone.waitFor();await zone.click();
    await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
    if(selectedEditorContextOnly){
     const settings=page.locator('.ps-sidebar-settings');
     if(await menu.getAttribute('aria-expanded')==='false')await menu.click();
     if(!await settings.evaluate(el=>el.open))await settings.locator('summary').click();
     await settings.getByRole('link',{name:'Habitus-Engine',exact:true}).click();
     await panel.getByRole('heading',{name:'Habitus-Engine',exact:true}).waitFor();
     const kitchenCard=panel.getByRole('list',{name:'Habitus-Zonen',exact:true}).getByRole('button',{name:/^Laborküche(?:\s|$)/});
     await kitchenCard.waitFor();assert.equal(await kitchenCard.count(),1);await kitchenCard.click();
     await panel.getByText('Zone: Laborküche Zonenpräsenz · Entitäten, Tags und vorhandene Lichtautomatik.',{exact:true}).waitFor();
     assert.deepEqual(await panel.evaluate(el=>({workspace:el.workspaceLocation().anchor,settings:el.navigationLocation('settings').anchor,app:el.dataset.pilotAppShell==='true',legacy:el.ha.panelContract.legacy})),{workspace:anchor,settings:kitchen,app:true,legacy:false});
     await panel.evaluate(el=>{window.editorContextWitness={document,panel:el,actor:el.ha.user.id,connection:el.ha.connection};});
     const same=()=>panel.evaluate(el=>{const w=window.editorContextWitness;return w.document===document&&w.panel===el&&w.actor===el.ha.user.id&&w.connection===el.ha.connection&&el.ha.connection.connected===true;});
     const baseline=calls.length,auth=calls.filter(row=>row.type==='auth').length,pages=context.pages().length;
     await openBranch();await branch.getByRole('link',{name:'Labels verwalten',exact:true}).click();
     const labelHeading=panel.getByRole('heading',{name:'Labels verwalten',exact:true});await labelHeading.waitFor();
     assert(await labelHeading.evaluate(el=>el===el.getRootNode().activeElement));
     assert.deepEqual(await page.evaluate(()=>history.state?.psNativeEditor),{anchor:kitchen,section:'labels'});
     assert.equal(await panel.evaluate(el=>el.zoneEditorAnchor),kitchen);
     assert.equal(calls.slice(baseline).filter(row=>row.type==='pilotsuite_single_action/workspace').length,0);
     await openBranch();await branch.getByRole('link',{name:'Geräte verwalten',exact:true}).click();
     await panel.getByRole('heading',{name:'Geräte verwalten',exact:true}).waitFor();
     assert.deepEqual(await page.evaluate(()=>history.state?.psNativeEditor),{anchor:kitchen});
     assert.equal(await panel.evaluate(el=>el.zoneEditorAnchor),kitchen);
     assert.equal(calls.slice(baseline).filter(row=>row.type==='pilotsuite_single_action/workspace').length,0);
     await panel.getByRole('button',{name:'Geräte und Entitäten öffnen',exact:true}).click();
     await panel.getByRole('region',{name:'Entitäten und Zonen-Tags',exact:true}).waitFor();
     const reads=calls.slice(baseline).filter(row=>row.type==='pilotsuite_single_action/workspace');
     assert.equal(reads.length,1);assert.equal(reads[0].anchor,kitchen);
     await page.goBack();await labelHeading.waitFor();
     assert.deepEqual(await page.evaluate(()=>history.state?.psNativeEditor),{anchor:kitchen,section:'labels'});
     assert(await labelHeading.evaluate(el=>el===el.getRootNode().activeElement));
     assert.equal(calls.slice(baseline).filter(row=>row.type==='pilotsuite_single_action/workspace').length,1);
     await page.goForward();await panel.getByRole('heading',{name:'Geräte verwalten',exact:true}).waitFor();
     assert.deepEqual(await page.evaluate(()=>history.state?.psNativeEditor),{anchor:kitchen});
     assert.equal(await panel.getByRole('region',{name:'Entitäten und Zonen-Tags',exact:true}).count(),0);
     assert.equal(calls.slice(baseline).filter(row=>row.type==='pilotsuite_single_action/workspace').length,1);
     assert(await same());assert.equal(context.pages().length,pages);assert.equal(calls.filter(row=>row.type==='auth').length,auth);
     assert.deepEqual(calls.filter(row=>realCommands.has(row.type)||row.type.endsWith('/zone_label_membership')),[]);
     console.log(width+': actual outer App Settings B with workspace A → Labels B → Geräte B explicit single read; history Back/Forward B, same actor/connection/document, zero action or tab');
     return;
    }
    await openBranch();
    if(editorMode==='native-no-entry'){
     const entry=branch.getByRole('link',{name:'Habitus-Zonen öffnen (Editor nicht verfügbar)',exact:true});
     assert.equal(await entry.getAttribute('href'),'#ps-native-zones');
     assert.equal(await entry.getAttribute('target'),null);
     assert.equal(await branch.getByRole('link',{name:'Labels verwalten',exact:true}).count(),0);
     assert.equal(await branch.getByRole('link',{name:'Geräte verwalten',exact:true}).count(),0);
     const zones=page.locator('#ps-main-navigation .ps-sidebar-zones');
     const fallback=branch.locator('a[href="#ps-native-zones"]');
     const overview=zones.locator('a[href="#ps-native-zones"]');
     assert.equal(await overview.textContent(),'Zonenübersicht');
     assert.equal(await fallback.getAttribute('aria-current'),null,'fallback is not the selected zone page');
     assert.equal(await overview.getAttribute('aria-current'),null);
     await zones.locator('summary').waitFor();if(!await zones.evaluate(el=>el.open))await zones.locator('summary').click();
     await zones.locator('button[data-zone-anchor="'+anchor+'"][aria-current="location"]').waitFor({state:'attached'});
     await overview.click();await zone.waitFor();assert.equal(await overview.getAttribute('aria-current'),'page');
     assert.equal(await fallback.getAttribute('aria-current'),null,'fallback never becomes a second current page');
     assert.equal(await zones.locator('button[aria-current]').count(),0);
     await zone.click();await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
     assert.equal(await overview.getAttribute('aria-current'),null);assert.equal(await fallback.getAttribute('aria-current'),null);
    }else{
     const editorEntry=branch.getByRole('link',{name:labelListTest||navigationContract?'Labels verwalten':'Geräte verwalten',exact:true});
     if(labelListTest){assert.equal(await editorEntry.getAttribute('href'),'#ps-native-editor');assert.equal(await editorEntry.getAttribute('target'),null);}
     await editorEntry.click();
     await page.getByRole('heading',{name:labelListTest||navigationContract?'Labelverwaltung':'Geräte verwalten',exact:true}).first().waitFor();
     assert.equal(await page.evaluate(()=>history.state?.psNativeEditor?.anchor),anchor);
     if(navigationContract){
      const labelHeading=panel.getByRole('heading',{name:'Labels verwalten',exact:true});await labelHeading.waitFor();
      assert(await labelHeading.evaluate(el=>el===el.getRootNode().activeElement));
      assert.equal(await page.evaluate(()=>history.state?.psNativeEditor?.section),'labels');
      await openBranch();const devices=branch.getByRole('link',{name:'Geräte verwalten',exact:true});await devices.click();
      await panel.getByRole('heading',{name:'Geräte verwalten',exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>history.state?.psNativeEditor?.section),undefined);
      await page.goBack();await labelHeading.waitFor();assert(await labelHeading.evaluate(el=>el===el.getRootNode().activeElement));
      await page.goForward();await panel.getByRole('heading',{name:'Geräte verwalten',exact:true}).waitFor();
      await panel.getByRole('button',{name:'Andere Zone auswählen',exact:true}).click();
      await panel.getByRole('button',{name:'Laborküche',exact:true}).click();
      await panel.getByText('Zone: Laborküche',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>history.state?.psNativeEditor?.anchor),kitchen);
      assert.equal(await panel.getByText('Zone: Laborküche Zonenpräsenz',{exact:true}).count(),0);
      await openBranch();await branch.getByRole('link',{name:'Labels verwalten',exact:true}).click();
      await labelHeading.waitFor();assert(await labelHeading.evaluate(el=>el===el.getRootNode().activeElement));
      assert.equal(await page.evaluate(()=>history.state?.psNativeEditor?.anchor),kitchen);
      await page.goBack();await panel.getByRole('heading',{name:'Geräte verwalten',exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>history.state?.psNativeEditor?.anchor),kitchen);
      await page.goBack();await panel.getByRole('heading',{name:'Geräte verwalten',exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>history.state?.psNativeEditor?.anchor),anchor);
      const sidebar=page.locator('#ps-sidebar'),areas=sidebar.getByRole('navigation',{name:'Arbeitsbereiche',exact:true});
      const openMenu=async()=>{if(await menu.getAttribute('aria-expanded')==='false')await menu.click();};
      await openMenu();const order=await areas.locator(':scope > *').evaluateAll(nodes=>nodes.map(n=>(n.querySelector('summary')??n).textContent));
      assert.deepEqual(order.slice(0,3),['Habitus-Zonen','3D-Brain','Zonen-Editor']);
      const settings=areas.locator('.ps-sidebar-settings');if(!await settings.evaluate(el=>el.open))await settings.locator('summary').click();
      const engine=settings.getByRole('link',{name:'Habitus-Engine',exact:true});await engine.click();
      const engineHeading=panel.getByRole('heading',{name:'Habitus-Engine',exact:true});await engineHeading.waitFor();
      assert(await engineHeading.evaluate(el=>el===el.getRootNode().activeElement));
      assert.equal(await page.evaluate(()=>history.state?.psNativeSettings?.section),'habitus');
      await openMenu();assert.equal(await engine.getAttribute('aria-current'),'page');
      const diagnosis=areas.getByRole('link',{name:'Diagnose',exact:true});assert.equal(await diagnosis.evaluate(el=>el.parentElement===el.closest('nav')),true);
      await diagnosis.click();let dialog=page.getByRole('region',{name:'Diagnose',exact:true});await dialog.waitFor();
      assert.equal(await page.locator('dialog.ps-app-utility').count(),0);assert(await dialog.evaluate(el=>el.parentElement.localName==='main'));
      await dialog.frameLocator('iframe').locator('#maintenance-updates').waitFor();await dialog.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).click();await dialog.waitFor({state:'hidden'});
      const previousSettings=await page.evaluate(()=>history.state?.psNativeSettings);
      await openMenu();await diagnosis.click();dialog=page.getByRole('region',{name:'Diagnose',exact:true});await dialog.waitFor();
      const maintenanceFrame=dialog.frameLocator('iframe');const maintenanceNav=maintenanceFrame.getByRole('navigation',{name:'Auf dieser Diagnoseseite',exact:true});
      await maintenanceNav.getByRole('link',{name:'Helfer',exact:true}).press('Enter');
      const internalConfig=maintenanceFrame.getByRole('link',{name:'Globale Funktionsauswahl in PilotSuite',exact:true});await internalConfig.waitFor();
      assert.equal(await internalConfig.getAttribute('target'),null);assert.equal(await internalConfig.getAttribute('href'),'./#ps-config');
      const nativeReads=()=>calls.filter(row=>row.type.startsWith('pilotsuite_single_action/')||row.type.startsWith('config/'));
      const beforeInternal=nativeReads().length;
      await internalConfig.press('Enter');await dialog.waitFor({state:'hidden'});
      await page.getByRole('region',{name:'Einstellungen in PilotSuite'}).waitFor();
      assert.equal(await page.evaluate(()=>location.hash),'#ps-config');assert.equal(context.pages().length,1);
      assert.equal(nativeReads().length,beforeInternal,'opening existing internal config does not issue another HA query');
      await page.goBack();await engineHeading.waitFor();
      assert.deepEqual(await page.evaluate(()=>history.state?.psNativeSettings),previousSettings);
      assert.deepEqual(nativeReads().slice(beforeInternal).map(row=>[row.type,row.anchor??null]),[['pilotsuite_single_action/workspace',null]],'Back performs only the existing passive settings refresh');
      await openMenu();if(!await settings.evaluate(el=>el.open))await settings.locator('summary').click();
      await settings.getByRole('link',{name:'Version und Update',exact:true}).click();dialog=page.getByRole('region',{name:'Diagnose · Version und Update',exact:true});await dialog.waitFor();
      await dialog.frameLocator('iframe').locator('#maintenance-updates').waitFor();assert.match(await dialog.locator('iframe').getAttribute('src'),/#maintenance-updates$/);
      await dialog.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).click();await dialog.waitFor({state:'hidden'});
      await openMenu();const wiki=sidebar.getByRole('navigation',{name:'Wiki und API',exact:true});
      await wiki.getByRole('link',{name:'Änderungsverlauf',exact:true}).click();const docs=page.getByRole('dialog',{name:'Dokumentation',exact:true});await docs.waitFor();
      assert.match(await docs.locator('iframe').getAttribute('src'),/#aenderungsverlauf$/);
      const change=docs.frameLocator('iframe').locator('#aenderungsverlauf');await change.locator('summary').click();
      assert.equal(await change.locator('pre').textContent(),fs.readFileSync(path.join(root,'pilotsuite/CHANGELOG.md'),'utf8'));
      await docs.getByRole('button',{name:'Zurück zu PilotSuite',exact:true}).click();await docs.waitFor({state:'hidden'});
      assert.equal(context.pages().length,1);assert.equal(tokenExchanges,1);assert(!calls.some(row=>realCommands.has(row.type)||row.type.endsWith('/zone_label_membership')||row.type.startsWith('config/label_registry/')));
      console.log(width+': actual App devices/labels history and focus, global Habitus settings, separate Diagnose/Update and complete same-panel Wiki; one login/tab, no writes');return;
     }
     if(labelListTest){
      const heading=panel.getByRole('heading',{name:'Labels verwalten',exact:true});
      await heading.waitFor();assert.ok(await heading.evaluate(el=>el.getRootNode().activeElement===el));
      assert.equal(await panel.getByRole('heading',{name:'Geräte und Entitäten',exact:true}).count(),0);
      assert.equal(context.pages().length,1);
      const button=panel.getByRole('button',{name:'Vorhandene HA-Labels lesen',exact:true});
      const result=panel.getByRole('list',{name:'Vorhandene HA-Labels',exact:true});
      const fallback=panel.getByRole('link',{name:'Tags in Home Assistant verwalten',exact:true});
      assert.equal(calls.filter(row=>row.type==='config/label_registry/list').length,0);
      await button.click();await panel.getByText('3 HA-Labels gefunden.',{exact:true}).waitFor();
      const search=panel.getByRole('searchbox',{name:'HA-Labels suchen',exact:true});
      await search.fill('terrace');assert.deepEqual(await result.getByRole('listitem').allTextContents(),['Terrasse · terrace']);
      assert.equal(calls.filter(row=>row.type==='config/label_registry/list').length,1);
      await openBranch();await nativeLabels.click();
      assert.ok(await heading.evaluate(el=>el.getRootNode().activeElement===el));
      assert.equal(await search.inputValue(),'terrace');assert.equal(context.pages().length,1);
      if(labelCreateTest){
       const create=panel.getByRole('button',{name:'Label anlegen',exact:true});
       const name=panel.getByRole('textbox',{name:'Labelname',exact:true});
       const save=panel.getByRole('button',{name:'Label speichern',exact:true});
       await create.click();await name.fill('Nicht speichern');await panel.getByRole('button',{name:'Abbrechen',exact:true}).click();
       assert.equal(calls.filter(row=>row.type==='config/label_registry/create').length,0);
       await create.click();await name.fill('Testlabel aus PilotSuite');await save.click();
       await panel.getByText('HA-Label angelegt: Testlabel aus PilotSuite · new_test',{exact:true}).waitFor();
       assert.equal(calls.filter(row=>row.type==='config/label_registry/create').length,1);
       assert.equal(calls.filter(row=>row.type==='config/label_registry/list').length,2);
       assert.equal(await result.getByText('Testlabel aus PilotSuite · new_test',{exact:true}).count(),1);
       assert.equal(context.pages().length,1);assert.equal(calls.filter(row=>row.type==='auth').length,1);
       assert(!calls.some(row=>realCommands.has(row.type)||row.type.includes('zone_label_membership')||row.type.startsWith('config/label_registry/')&&!['config/label_registry/create','config/label_registry/list'].includes(row.type)));
       console.log(width+': '+editorMode+' App explicit native label create + readback, cancellation writes zero, no new tab');return;
      }
      labelListDenied=true;await button.click();
      await panel.getByText('HA-Labels hier nicht verfügbar. Das Home-Assistant-Register bleibt erreichbar.',{exact:true}).waitFor();
      assert.equal(await result.getByRole('listitem').count(),0);
      assert.equal(await fallback.getAttribute('href'),'/config/labels');
      assert.equal(await page.evaluate(()=>history.state?.psNativeEditor?.anchor),anchor);
      assert.equal(calls.filter(row=>row.type==='config/label_registry/list').length,2);
      assert(!calls.some(row=>realCommands.has(row.type)||row.type.includes('zone_label_membership')||row.type.startsWith('config/label_registry/')&&row.type!=='config/label_registry/list'));
      assert.equal(calls.filter(row=>row.type==='auth').length,1);
      console.log(width+': '+editorMode+' App in-panel registry list, search and denied fallback, no write');
      return;
     }
     const before=calls.length;
     await panel.getByRole('button',{name:'Geräte und Entitäten öffnen',exact:true}).click();
     await panel.getByText('Zone: Laborbüro',{exact:true}).waitFor();
     assert(calls.slice(before).some(row=>row.type==='pilotsuite_single_action/workspace'&&row.anchor===anchor&&
      (editorMode.startsWith('native')?row.include_zone_membership_review===true:!row.include_zone_membership_review)));
     if(process.env.PILOTSUITE_EXPECT_EDITOR_SOCKET_DIAGNOSTIC==='1'){
      await panel.evaluate(el=>{el.ownerDocument.fixtureEditorConnection=el.ha.connection;});
      await page.clock.install();
      const visibility=hidden=>page.evaluate(hidden=>{
       Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
       Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>hidden?'hidden':'visible'});
       document.dispatchEvent(new Event('visibilitychange'));
      },hidden);
      await page.clock.fastForward(300000);
      await visibility(true);await page.clock.fastForward(240000);
      await visibility(false);await page.clock.fastForward(60000);
      assert.equal(calls.filter(row=>row.type==='auth').length,1);
      assert.equal(authorizeRequests,1);assert.equal(tokenExchanges,1);
      assert.equal(await connect.count(),0);
      assert(await panel.evaluate(el=>el.ownerDocument.fixtureEditorConnection===el.ha.connection&&el.ha.connection.connected));
      // One ordinary scoped read times out without closing the healthy socket.
      delaySettings=true;
      await panel.evaluate((el,anchor)=>{
       el.ownerDocument.fixtureEditorRead=el.ha.callWS({type:'pilotsuite_single_action/workspace',
        anchor,include_rule_parameters:true}).then(()=>null,err=>err.code);
      },anchor);
      for(let i=0;!releaseSettings&&i<50;i++)await new Promise(resolve=>setTimeout(resolve,10));
      assert.ok(releaseSettings);
      await page.clock.fastForward(46000);
      assert.equal(await page.evaluate(()=>document.fixtureEditorRead),'timeout');
      assert.equal(await connect.count(),0);
      assert(await panel.evaluate(el=>el.ha.connection.connected));
      // A real socket close, unlike inactivity or a single read timeout, is
      // visible as a diagnostic. Never render a reason supplied by the peer.
      await active.close({code:1012,reason:'synthetic private server text'});
      await connect.waitFor();
      await page.getByText('Home-Assistant-Verbindung konnte nicht wiederhergestellt werden. Bitte neu verbinden.',{exact:true}).waitFor();
      await page.getByText('Verbindungsdetails',{exact:true}).click();
      await page.getByText('WebSocket meldet einen Dienstneustart (1012).',{exact:true}).waitFor();
      assert.equal(await page.getByText('synthetic private server text',{exact:false}).count(),0);
      assert.equal(await page.evaluate(()=>history.state?.psNativeEditor?.anchor),anchor);
      assert.equal(authorizeRequests,1);assert.equal(tokenExchanges,1);
      assert(!calls.some(row=>realCommands.has(row.type)||row.type.endsWith('/zone_label_membership')));
      console.log(width+': actual App 10m idle/background, scoped read timeout stays connected, real disconnect locally classified without peer reason');
      return;
     }
     const inspect=panel.getByRole('button',{name:'Native Tag-Zuordnung prüfen',exact:true});
     assert.equal(await panel.getByRole('link',{name:'Tags in Home Assistant verwalten',exact:true}).count(),0,'device view keeps registry administration separate');
     if(labelsHandoff&&editorMode==='native'){
      const filters=panel.getByRole('combobox',{name:'Nach vorhandenem HA-Tag filtern',exact:true});
      const shared=panel.getByRole('button',{name:'Testlicht · light.fixture',exact:true});
      await panel.getByRole('combobox',{name:'Zuordnung zur Zone'}).selectOption('');
      await filters.selectOption('office');await shared.waitFor();
      await filters.selectOption('terrace');await shared.waitFor();
      assert.equal(await shared.count(),1);
      const target=new URL('/config/labels',app.origin).href;
      let visits=0;
      await context.route(target,route=>{
       assert.equal(route.request().method(),'GET');visits++;
       return route.fulfill({contentType:'text/html',body:'<!doctype html><h1>Isoliertes HA-Labelregister</h1>'});
      });
      const openOne=async link=>{
       assert.equal(await link.getAttribute('target'),'_blank');
       assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
       const newTab=context.waitForEvent('page');await link.focus();await link.press('Enter');
       const popup=await newTab;await popup.waitForURL(target);
       assert.equal(await popup.evaluate(()=>window.opener),null);
       await popup.close();
       assert.ok(await link.evaluate(el=>el.getRootNode().activeElement===el));
       assert.equal(await page.evaluate(()=>history.state?.psNativeEditor?.anchor),anchor);
      };
      await openBranch();assert.equal(await nativeLabels.getAttribute('target'),null);
      await nativeLabels.click();
      const labelsHeading=panel.getByRole('heading',{name:'Labels verwalten',exact:true});
      assert.ok(await labelsHeading.evaluate(el=>el.getRootNode().activeElement===el));
      assert.equal(await panel.getByRole('heading',{name:'Geräte und Entitäten',exact:true}).count(),0);
      await openOne(panel.getByRole('link',{name:'Tags in Home Assistant verwalten',exact:true}));
      assert.equal(visits,1);
      assert.equal(calls.filter(row=>row.type==='auth').length,1);
      assert(!calls.some(row=>row.type==='call_service'||row.type.includes('zone_label_membership')));
      console.log(width+': native label register handoff preserves selected editor and same session; shared member selectable under both original tags; no writes');
      return;
     }
     if(editorMode==='native'){
      assert.equal(calls.filter(row=>row.type==='pilotsuite_single_action/zone_label_membership').length,0);
      await panel.getByRole('combobox',{name:'Zuordnung zur Zone'}).selectOption('');
      await panel.getByRole('searchbox',{name:'Name oder Entitäts-ID',exact:true}).fill('Testlicht');
      await panel.getByRole('button',{name:'Testlicht · light.fixture',exact:true}).click();
      await inspect.click();
      await panel.getByRole('button',{name:'Entfernen vorbereiten',exact:true}).click();
      await panel.getByText('Vorschau: light.fixture · direkten Tag Arbeitsbereich entfernen.',{exact:false}).waitFor();
      await panel.getByRole('button',{name:'Abbrechen',exact:true}).click();
      assert.deepEqual(calls.filter(row=>row.type==='pilotsuite_single_action/zone_label_membership').map(row=>row.action),['inspect','preview']);
      await panel.getByRole('combobox',{name:'Zuordnung zur Zone'}).selectOption('new');
      await panel.getByRole('searchbox',{name:'Name oder Entitäts-ID',exact:true}).fill('Neue Zone Lampe');
      await panel.getByRole('button',{name:'Neue Zone Lampe · light.new_zone_member',exact:true}).click();
      await inspect.click();await panel.getByRole('button',{name:'Hinzufügen vorbereiten',exact:true}).click();
      await panel.getByText('Vorschau: light.new_zone_member · direkten Tag office hinzufügen.',{exact:false}).waitFor();
      const beforeSave=calls.length;
      await panel.getByRole('button',{name:'Tag-Änderung in Home Assistant speichern',exact:true}).click();
      await panel.getByText('Native Tag-Zuordnung bestätigt. Mitgliederliste neu gelesen.',{exact:true}).waitFor();
      assert.deepEqual(calls.slice(beforeSave).filter(row=>row.type.startsWith('pilotsuite_single_action/')).map(row=>[row.type,row.anchor,row.action]),[
       ['pilotsuite_single_action/zone_label_membership',anchor,'save'],['pilotsuite_single_action/workspace',anchor,undefined]]);
      await panel.getByRole('combobox',{name:'Zuordnung zur Zone'}).selectOption('existing');
      await panel.getByRole('searchbox',{name:'Name oder Entitäts-ID',exact:true}).fill('Neue Zone Lampe');
      await panel.getByRole('button',{name:'Neue Zone Lampe · light.new_zone_member',exact:true}).waitFor();
     }else{
      assert.equal(await inspect.count(),0);
      await panel.getByRole('button',{name:'Originalentität prüfen',exact:true}).waitFor();
     }
     await page.evaluate(()=>history.back());
     await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
     assert.equal(await page.evaluate(()=>history.state?.psNativeZone?.anchor),anchor);
     assert.equal(calls.filter(row=>row.type==='auth').length,1);
    }
   }
   assert(!calls.some(row=>row.type==='call_service'||
    (row.type.includes('zone_label_membership')&&(editorMode!=='native'||row.action==='save'&&row.entity!==newZoneMember))));
   console.log(width+': '+editorMode+' zone-editor menu capability and existing navigation verified');
   return;
  }
  const zone=panel.getByRole('button',{name:/Laborbüro/}).first();
  await zone.waitFor();
  if(subroomInline)await panel.evaluate((el,a)=>el.openView('zones',{anchor:a,room:'room-one'}),anchor);else await zone.click();
  // Wait for the selected zone's automatic read to settle before measuring
  // deliberate sensor/scene/Mini operations in this fixture.
  if(!subroomInline&&await panel.evaluate(el=>el.ha?.panelContract?.legacy===true)){
   await panel.getByText('Beobachteter Zonenverlauf',{exact:true}).waitFor();
   await panel.getByText(/Vollständigkeit des Verlaufs ist nicht bestätigt\.|Der Zonenverlauf ist gerade nicht verfügbar\./).waitFor();
  }
  if(miniPaths){
   const mini=panel.locator('[data-ps-mini-brain]'),disclosure=mini.locator('summary').first();
   const reads=()=>calls.filter(row=>row.type==='pilotsuite_single_action/brain_runs');
   assert.equal(reads().length,0);await disclosure.click();
   await mini.getByRole('heading',{name:'Zonenkarte: Laborbüro',exact:true}).waitFor();
   const trace=mini.getByRole('button',{name:'Aktive Regelspuren lesen',exact:true}),cue=mini.locator('.brain-active-path-cue');
   await trace.waitFor();assert.equal(reads().length,0);await cue.waitFor({state:'hidden'});
   await trace.click();await cue.getByText('1 belegter, laufender Pfad · Zur Pfadliste',{exact:true}).waitFor();
   assert.equal(reads().length,1);assert.equal(reads()[0].anchor,anchor);
   const row=mini.locator('.brain-active-path-row');await row.getByText('Nachlaufregel',{exact:true}).waitFor();
   const old_state=stored[light],new_state={...old_state,state:'off',context:{id:'different-marker'}};
   stored[light]=new_state;active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:light,old_state,new_state}}}));
   await cue.waitFor({state:'hidden'});assert.equal(reads().length,1);
   miniPathDelayed=true;await trace.click();
   for(let i=0;!releaseStartup&&i<50;i++)await new Promise(r=>setTimeout(r,10));assert.ok(releaseStartup);
   await disclosure.click();releaseStartup();await mini.locator('.brain-panel').waitFor({state:'detached'});
   assert.equal(reads().length,2);assert(!calls.some(row=>realCommands.has(row.type)||row.type==='call_service'));
   console.log(width+': actual App Mini deliberate scoped active-path read, context withdrawal and late reply cleared, no polling or actions');return;
  }
  if(existingObservation){
   const area=panel.locator('[data-ps-section="manual-light-observation"]'),read=area.getByRole('button',{name:'Beobachtung prüfen'});
   const requests=()=>calls.filter(row=>row.type.endsWith('/manual_light_observation'));
   await area.getByText('Bisher in dieser Beobachtung bestätigt: 3 manuelle Einschaltungen.').waitFor();await area.getByText(/Diagnose: 2 belegte Ankünfte/).waitFor();
   assert.deepEqual(requests().map(row=>[row.anchor,row.operation]),[[anchor,'read']]);
   await panel.evaluate(el=>el.hass={...el.ha,states:{...el.ha.states}});assert.equal(requests().length,1);
   observationHold=true;await read.click();for(let i=0;!observationAnswer&&i<100;i++)await new Promise(r=>setTimeout(r,10));assert.ok(observationAnswer);
   await panel.evaluate((el,k)=>el.openView('zones',{anchor:k}),kitchen);await panel.getByRole('heading',{name:'Laborküche',exact:true}).first().waitFor();
   assert.equal(requests().length,2);observationAnswer();observationAnswer=null;
   await area.getByText('Keine laufende Beobachtung bestätigt.',{exact:true}).waitFor();assert.equal(requests().length,3);assert.equal(requests()[2].anchor,kitchen);assert.equal(await area.getByText(/Bisher in dieser Beobachtung/).count(),0);
   await panel.evaluate((el,a)=>el.openView('zones',{anchor:a}),anchor);await area.getByText('Bisher in dieser Beobachtung bestätigt: 3 manuelle Einschaltungen.').waitFor();assert.equal(requests().length,4);
   observationMissing=true;await read.click();await area.getByText('Keine laufende Beobachtung bestätigt.',{exact:true}).waitFor();assert.equal(requests().length,5);
   observationMissing=false;observationHold=true;await read.click();for(let i=0;!observationAnswer&&i<100;i++)await new Promise(r=>setTimeout(r,10));assert.ok(observationAnswer);
   await panel.evaluate(el=>{el.hass={...el.ha,user:{...el.ha.user,is_admin:false}};});observationAnswer();observationAnswer=null;
   await area.getByText('Beobachtungsstatus nicht aktuell.',{exact:true}).waitFor();assert.equal(await area.getByText(/Bisher in dieser Beobachtung/).count(),0);assert(await read.isDisabled());
   assert.deepEqual(requests().map(row=>row.operation),Array(6).fill('read'));assert(!calls.some(row=>realCommands.has(row.type)));
   console.log(width+': actual App selected-zone automatic existing observation read, absent/denied/rapid switch/revoke stale denied, no write');return;
  }
  if(observedHistory){
   const history=panel.getByText('Ereigniszeitleiste und Schaltaktionen',{exact:true});
   const reads=()=>calls.filter(row=>row.type==='pilotsuite_single_action/zone_activity');
   await history.waitFor();assert.equal(await history.evaluate(el=>el.parentElement.open),true);
   await panel.getByRole('heading',{name:'Habitus · Historische Beobachtung'}).waitFor();
   await panel.getByText('3 beobachtete Anwesenheitsbeginne · 4 beobachtete Licht-Einschaltungen.',{exact:true}).waitFor();
   await panel.getByText('Vollständigkeit und Ursprung nicht bestätigt.',{exact:false}).waitFor();
   assert.equal(reads().length,1);assert.equal(reads()[0].anchor,anchor);
   assert(!calls.some(row=>realCommands.has(row.type)||row.type==='call_service'));
   await history.click();assert.equal(await panel.getByRole('heading',{name:'Habitus · Historische Beobachtung'}).count(),0);
   assert.equal(reads().length,1);console.log(width+': actual App automatic historical Habitus aggregate via one exact existing scope read; no actions');return;
  }
  if(mediaCommon){
   const commands=()=>calls.filter(row=>row.type==='pilotsuite_single_action/zone_media_command');
   const scopeReads=()=>calls.filter(row=>row.type==='pilotsuite_single_action/workspace'&&row.include_device_scope).length;
   let title='Fixture Titel';
   for(const [index,mode] of ['zone','mini','full'].entries()){
    let scope=panel,card;
    if(mode==='zone'){
     card=panel.locator('[data-ps-zone-media-card="'+zoneTv+'"]');
     await card.getByRole('button',{name:'Pause'}).waitFor();
     const sonos=panel.locator('[data-ps-zone-media-card="'+zoneReceiver+'"]');
     await sonos.getByText('Wiedergabe · Sonos Titel · Quelle: Radio',{exact:true}).waitFor();await sonos.getByRole('button',{name:'Pause'}).waitFor();
     assert.equal(scopeReads(),1);
    }else{
     if(mode==='mini'){scope=panel.locator('[data-ps-mini-brain]');if(!await scope.evaluate(el=>el.open))await scope.locator('summary').first().click();}
     else{await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();}
     const pin=scope.locator('.native-brain-markers button[data-brain-key="device:fixture-tv"]');await pin.waitFor();
     const before=scopeReads(),beforeCommands=commands().length;
     await pin.press('+');card=scope.locator('.brain-deep-media');await card.getByRole('button',{name:'Pause'}).waitFor();
     assert.equal(scopeReads(),before);assert.equal(commands().length,beforeCommands);assert.equal(await card.count(),1);
    }
    await card.getByText('Wiedergabe · '+title+' · Quelle: HDMI 1',{exact:true}).waitFor();
    assert.equal(await card.getByRole('slider',{name:/Lautstärke/}).inputValue(),'25');
    assert.equal(await card.getByRole('group',{name:'Fernbedienung'}).getByRole('button',{name:'Home',exact:true}).count(),1);
    const source=card.getByRole('combobox',{name:'Quelle',exact:true});await source.focus();
    assert(await source.evaluate(el=>{
     const box=el.getBoundingClientRect(),card=el.closest('.ps-media-detail').getBoundingClientRect();
     return el.getRootNode().activeElement===el&&box.height>=44&&box.width<=305&&box.right<=card.right+1&&box.right<=innerWidth+1;
    }),'exact packaged source chooser remains in one card despite long names');
    const before=commands().length,stale=await card.getByRole('button',{name:'Pause'}).elementHandle();
    title='Fixture Titel '+index;
    const old_state=stored[zoneTv],new_state={...old_state,last_updated:'2026-01-03T10:00:0'+(index+1)+'+00:00',attributes:{...old_state.attributes,media_title:title}};
    stored[zoneTv]=new_state;active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:zoneTv,old_state,new_state}}}));
    await card.getByText('Wiedergabe · '+title+' · Quelle: HDMI 1',{exact:true}).waitFor();
    await stale.evaluate(el=>el.click());assert.equal(commands().length,before);
    await card.getByRole('button',{name:'Pause'}).click();await card.getByText('Befehl gesendet.',{exact:true}).waitFor();
    assert.equal(commands().length,before+1);
    if(mode!=='zone'){
     const staleBack=await card.getByRole('button',{name:'Pause'}).elementHandle();
     await scope.locator('.native-brain-crumbs').getByRole('button',{name:'Laborbüro',exact:true}).click();
     assert.equal(await scope.locator('.brain-deep-media').count(),0);await staleBack.evaluate(el=>el.click());assert.equal(commands().length,before+1);
     const sonosPin=scope.locator('.native-brain-markers button[data-brain-key="device:fixture-sonos"]');await sonosPin.press('+');
     const sonos=scope.locator('.brain-deep-media');await sonos.getByText('Wiedergabe · Sonos Titel · Quelle: Radio',{exact:true}).waitFor();await sonos.getByRole('button',{name:'Pause'}).waitFor();
     assert.equal(commands().length,before+1);assert.equal(await sonos.count(),1);
     await scope.locator('.native-brain-crumbs').getByRole('button',{name:'Laborbüro',exact:true}).click();
    }
    console.log(width+': actual App '+mode+' identical Fire TV/Sonos detail, one explicit scoped pause, stale/close no command');
   }
   mediaCommonDenied=true;
   await panel.getByRole('button',{name:'Zone bedienen',exact:true}).click();
   await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
   const pin=panel.locator('.native-brain-markers button[data-brain-key="device:fixture-tv"]');await pin.press('+');
   const denied=panel.locator('.brain-deep-media');await denied.getByText('Wiedergabe · '+title+' · Quelle: HDMI 1',{exact:true}).waitFor();
   assert.equal(await denied.getByRole('button',{name:'Pause'}).count(),0);assert.equal(await denied.getByRole('group',{name:'Mediensteuerung'}).count(),0);
   assert.equal(commands().length,3);assert(!calls.some(row=>realCommands.has(row.type)));assert.equal(context.pages().length,1);return;
  }
  if(zoneMedia){
   const tv=panel.locator('[data-ps-zone-media-card="'+zoneTv+'"]'),other=panel.locator('[data-ps-zone-media-card="'+zoneReceiver+'"]');
   await tv.getByText('Wiedergabe · Quelle: HDMI 1',{exact:true}).waitFor();await other.getByText('Aus',{exact:true}).waitFor();
   const commands=()=>calls.filter(row=>row.type==='pilotsuite_single_action/zone_media_command');
   assert.deepEqual(commands(),[]);assert.equal(await other.getByRole('group',{name:'Mediensteuerung',exact:true}).count(),0);
   const local=tv.getByRole('button',{name:'Details in PilotSuite: Fixture TV',exact:true});
   assert.equal(await local.isEnabled(),true);assert.equal(context.pages().length,1);
   const beforeLocal=calls.length;await local.click();
   const modal=panel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true});await modal.waitFor();
   const card=modal.locator('.ps-media-detail');await card.getByText('Wiedergabe · Quelle: HDMI 1',{exact:true}).waitFor();
   assert.equal(context.pages().length,1);assert.deepEqual(commands(),[]);
   assert.equal(calls.slice(beforeLocal).filter(row=>row.type==='pilotsuite_single_action/workspace'&&row.anchor===anchor).length,1);
   if(zoneMedia==='legacy')assert.equal(await card.getByRole('group',{name:'Mediensteuerung',exact:true}).count(),0);
   else {
    assert.equal(await card.getByRole('button',{name:'Pause',exact:true}).count(),1);
    assert(await card.getByRole('button',{name:'Lauter',exact:true}).isEnabled());
    assert(await card.getByRole('button',{name:'Leiser',exact:true}).isEnabled());
    assert.equal(await card.getByRole('slider',{name:/Lautstärke/}).count(),0);
   }
   await modal.getByRole('button',{name:'Details schließen',exact:true}).click();assert.equal(await modal.count(),0);
   assert(await local.evaluate(el=>el.getRootNode().activeElement===el));
   if(zoneMedia==='legacy'){assert.equal(await tv.getByRole('group',{name:'Mediensteuerung',exact:true}).count(),0);}
   else{
    const apply=tv.getByRole('button',{name:'Quelle übernehmen'});assert(await apply.isDisabled());
    await panel.locator('[data-ps-mini-brain]').getByRole('heading',{name:'Zonenkarte: Laborbüro',exact:true}).waitFor();
    const scoped=calls.filter(row=>row.type==='pilotsuite_single_action/workspace'&&row.anchor===anchor&&row.include_device_scope===true);
    assert.equal(scoped.length,2,'one automatic projection and one explicit details check');
    const source=tv.getByRole('combobox',{name:'Quelle'}),beforePassive=calls.length;
    await source.focus();await source.selectOption('Streaming');
    const old_state=stored[zoneTv],new_state={...old_state,attributes:{...old_state.attributes,media_title:'Nächster Titel'}};
    stored[zoneTv]=new_state;
    active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:zoneTv,old_state,new_state}}}));
    await tv.getByText('Wiedergabe · Nächster Titel · Quelle: HDMI 1',{exact:true}).waitFor();
    assert.equal(await source.inputValue(),'Streaming');assert(await source.evaluate(el=>el.getRootNode().activeElement===el));
    assert.deepEqual(commands(),[]);assert.equal(calls.length,beforePassive);
    await apply.click();await tv.getByText('Befehl gesendet.').waitFor();
    assert.deepEqual(commands().map(({entity,kind,source})=>({entity,kind,source})),[{entity:zoneTv,kind:'source',source:'Streaming'}]);
    await tv.getByRole('button',{name:'Pause'}).click();await tv.getByText('Befehl gesendet.').waitFor();assert.equal(commands().length,2);
    await tv.getByRole('button',{name:'Lauter',exact:true}).click();await tv.getByText('Befehl gesendet.').waitFor();
    await tv.getByRole('button',{name:'Leiser',exact:true}).click();await tv.getByText('Befehl gesendet.').waitFor();
    assert.deepEqual(commands().slice(-2).map(row=>[row.kind,row.entity,row.value]),[['volume_up',zoneTv,undefined],['volume_down',zoneTv,undefined]]);
    zoneMediaRevoked=true;await tv.getByRole('button',{name:'Ausschalten'}).click();await tv.getByText('Befehl ohne Bestätigung. Zustand bitte prüfen.').waitFor();assert.equal(commands().length,5);
   }
   assert.equal(calls.filter(row=>row.type==='call_service').length,0);
   console.log(width+': actual App zone '+zoneMedia+' media card truthful scope; no action on open/selection');return;
  }
  if(miniControl){
   await page.evaluate(()=>{window.originalEvents=[];document.addEventListener('hass-more-info',event=>originalEvents.push(event.detail.entityId));});
   if(miniControl==='modern'){
    await panel.locator('[data-ps-device-card][data-ps-device-kind=light]').first().waitFor();
    await panel.locator('[data-ps-device-card][data-ps-device-kind=outlet]').first().waitFor();
   }
   const regular=panel.locator('[data-ps-device-card][data-ps-device-kind=light]').first();
   const regularDetails=regular.getByRole('button',{name:/Entitätsdetails:/});await regularDetails.waitFor();
   const beforeRegular=calls.length;await regularDetails.click();
   const regularModal=panel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true});await regularModal.waitFor();
   await regularModal.getByText(light,{exact:true}).waitFor();assert.equal(context.pages().length,1);
   assert.equal(calls.slice(beforeRegular).filter(row=>row.type==='pilotsuite_single_action/workspace'&&row.anchor===anchor).length,1);
   await regularModal.getByRole('button',{name:'Details schließen',exact:true}).click();
   assert(await regularDetails.evaluate(el=>el.getRootNode().activeElement===el));
   if(miniControl==='modern'){
    const priorWrites=calls.filter(row=>realCommands.has(row.type)).length;miniHoldInspect=true;await regularDetails.click();await regularModal.waitFor();
    const deadline=Date.now()+2500;while(!miniReleaseInspect&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,10));assert(miniReleaseInspect,'direct inspect started during opening');
    await regularModal.getByRole('button',{name:'Details schließen',exact:true}).click();miniReleaseInspect();miniReleaseInspect=null;
    await regularModal.waitFor({state:'detached'});assert.equal(calls.filter(row=>realCommands.has(row.type)).length,priorWrites);assert.equal(await regularModal.locator('ps-zone-action').count(),0);
   }
   const mini=panel.locator('[data-ps-mini-brain]');if(!await mini.evaluate(el=>el.open))await mini.locator('summary').first().click();
   await mini.getByRole('heading',{name:'Zonenkarte: Laborbüro',exact:true}).waitFor();
   const count=()=>calls.filter(row=>row.type==='pilotsuite_single_action/confirm').length;
   assert.equal(count(),0);assert(!calls.some(row=>realCommands.has(row.type)));
   if(miniControl==='legacy'){
    assert.equal(await mini.locator('.brain-device-controls').count(),0);
    assert.equal(await mini.getByText('Mini Licht',{exact:true}).count(),0);
    console.log(width+': older App Mini without device_scope stays read-only; no commands');return;
   }
   const list=mini.locator('.brain-zone-device-index');await list.locator('summary').first().click();
   for(const [name,entity,action] of [['Mini Licht',light,'Einschalten'],['Mini Steckdose',socketId,'Ausschalten']]){
    const device=list.locator('.brain-scoped-device').filter({hasText:name});
    await device.locator('summary').click();await device.getByRole('button',{name:'Gerät im Brain öffnen',exact:true}).click();
    const card=mini.locator('.brain-device-controls ps-zone-action');
    const button=card.getByRole('button',{name:action,exact:true});await button.waitFor();
    const before=count();assert.equal(calls.filter(row=>row.type==='pilotsuite_single_action/preview').length,entity===socketId?1:0);
    assert.equal(await card.count(),1);
    assert.equal(await card.getAttribute('data-ps-device-kind'),entity===socketId?'outlet':'light');
    const beforeOriginal=calls.length;
    const marker=mini.locator('[data-brain-key="'+entity+'"]');await marker.click();
    const modal=panel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true});await modal.waitFor();
    await modal.getByText(entity,{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>originalEvents),[]);
    assert.equal(calls.slice(beforeOriginal).filter(row=>row.type==='pilotsuite_single_action/workspace'&&row.anchor===anchor).length,1);assert.equal(context.pages().length,1);
    assert.equal(count(),before);assert.equal(await modal.getByRole('button',{name:'Gerätesteuerung anzeigen',exact:true}).count(),0);
    const modalCard=modal.locator('ps-zone-action');const modalAction=modalCard.getByRole('button',{name:action,exact:true});await modalAction.waitFor();
    assert.equal(count(),before);assert.deepEqual(calls.slice(beforeOriginal).filter(row=>realCommands.has(row.type)),[]);
    assert.equal(calls.slice(beforeOriginal).filter(row=>row.type==='pilotsuite_single_action/inspect'&&row.entity===entity&&row.anchor===anchor).length,1);await modalAction.click();
    await modalCard.getByRole('button',{name:action==='Einschalten'?'Ausschalten':'Einschalten',exact:true}).waitFor();
    assert.equal(count(),before+1);assert.equal(calls.filter(row=>row.type==='pilotsuite_single_action/preview').at(-1).entity,entity);
    if(entity===light){
      const dim=modalCard.getByRole('slider',{name:'Helligkeit',exact:true});await dim.waitFor();
      const beforeDim=calls.length;await dim.evaluate(input=>{input.value='60';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));});
      await modalCard.locator('[aria-label="Gerätezustand: Ein · 60 %"]').waitFor();
      assert.deepEqual(calls.slice(beforeDim).filter(row=>realCommands.has(row.type)).map(row=>row.type),['pilotsuite_single_action/parameter','pilotsuite_single_action/confirm']);
      assert.equal(stored[light].attributes.brightness,153);assert.equal(count(),before+2);
    }
    if(entity===socketId){
      miniRevoked=true;const denied=modalCard.getByRole('button',{name:'Einschalten',exact:true});await denied.click();
      await modalCard.getByText('Schalten derzeit nicht möglich.',{exact:false}).waitFor();assert.equal(count(),before+1);
    }
    await modal.getByRole('button',{name:'Details schließen',exact:true}).click();
    assert(await marker.evaluate(el=>el.getRootNode().activeElement===el));
    await mini.locator('.native-brain-crumbs').getByRole('button',{name:'Laborbüro',exact:true}).click();
    await mini.getByRole('heading',{name:'Zonenkarte: Laborbüro',exact:true}).waitFor();
   }
   assert.equal(count(),3);assert.equal(calls.filter(row=>row.type==='call_service').length,0);
   assert.equal(calls.filter(row=>row.type==='pilotsuite_single_action/preview').length,3);
   console.log(width+': modern App Mini direct authorized controls, exact 60% dim request and state153, revoked rejected, no command on open or stale close, no direct service');return;
  }
  if(subroomInline){
   const sensors=panel.locator('.ps-workspace-sensors'),chart=id=>sensors.locator('[data-ps-sensor-compact="'+id+'"]');
   await sensors.waitFor();await chart(genericPower).scrollIntoViewIfNeeded();await chart(genericPower).locator('svg').waitFor();
   await chart(genericEnergy).scrollIntoViewIfNeeded();await chart(genericEnergy).locator('svg').waitFor();
   assert.equal(await chart(genericCo2).count(),0);
   const history=()=>calls.filter(otherHistoryRead),before=history().length;
   assert.deepEqual(history().flatMap(row=>row.entity_ids).sort(),[genericEnergy,genericPower].sort());
   revokeOnRead=true;
   await panel.evaluate((el,a)=>el.openView('zones',{anchor:a,room:'room-one'}),anchor);
   await chart(genericPower).scrollIntoViewIfNeeded();await chart(genericPower).getByText('Verlauf nicht bestätigt',{exact:true}).waitFor();
   assert.equal(await chart(genericPower).locator('svg').count(),0);assert.equal(history().length,before+1);
   // Keep the first room revoked during navigation. Restoring it before the
   // asynchronous browser click creates a legitimate new old-room read race.
   await chart(genericEnergy).scrollIntoViewIfNeeded();
   await chart(genericEnergy).getByText('Verlauf nicht bestätigt',{exact:true}).waitFor();
   assert.equal(await chart(genericEnergy).locator('svg').count(),0);
   assert.equal(history().length,before+1,'revocation must fence the queued sibling sensor too');
   await panel.evaluate((el,a)=>el.openView('zones',{anchor:a,room:'room-two'}),anchor);
   await chart(genericCo2).scrollIntoViewIfNeeded();await chart(genericCo2).locator('svg').waitFor();
   assert.equal(await chart(genericPower).count(),0);assert.equal(await chart(genericEnergy).count(),0);
   const motion=chart('binary_sensor.generic_motion');await motion.scrollIntoViewIfNeeded();await motion.locator('[data-ps-binary-timeline]').waitFor();
   assert.deepEqual(await motion.locator('circle[data-state]').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('data-state'))),['on','off','unknown']);
   assert.equal(await motion.locator('path').count(),0);
   assert.deepEqual(history().slice(before+1).flatMap(row=>row.entity_ids).sort(),[genericCo2,'binary_sensor.generic_motion'].sort());
   assert(!calls.some(row=>realCommands.has(row.type)));
   console.log(width+': actual App subroom inline history, exact room roster postcheck, switch and zero commands');return;
  }
  if(inlineHistory==='generic'){
   const sensors=panel.locator('.ps-workspace-sensors');await sensors.waitFor();assert.equal(await sensors.evaluate(el=>el.open),true);
   const count=()=>calls.filter(otherHistoryRead).length;
   assert.equal(await sensors.getByRole('button',{name:/Kurzverlauf:/}).count(),0);
   const compact=id=>sensors.locator('[data-ps-sensor-compact="'+id+'"]');
   for(const row of inlineRows)assert.equal(await sensors.locator('dt').filter({hasText:row.name}).locator('.ps-entity-glyph').getAttribute('data-ps-entity-glyph'),row.kind==='motion'?'presence':row.kind);
   for(const id of [genericPower,genericEnergy,genericCo2,'sensor.generic_unknown']){
    await compact(id).scrollIntoViewIfNeeded();await compact(id).locator('svg').waitFor();
    assert.equal(await compact(id).locator('circle').count(),2);
    assert.equal((await compact(id).locator('path').getAttribute('d')).match(/M/g).length,2);
    assert.equal(await compact(id).evaluate(el=>el.getBoundingClientRect().right<=innerWidth),true);
   }
   const history=calls.filter(otherHistoryRead),before=count();
   assert.deepEqual(history.flatMap(row=>row.entity_ids).sort(),[genericPower,genericEnergy,genericCo2,'sensor.generic_unknown'].sort());
   assert(history.every(row=>row.entity_ids.length<=8));assert.equal(inlineProofReads,before*2);
   await sensors.getByRole('button',{name:'Verlauf: CO2 Test',exact:true}).click();
   await panel.getByRole('heading',{name:'Sensorverlauf',exact:true}).waitFor();
   const historyRegion=panel.getByRole('region',{name:'Aufgezeichneter Verlauf',exact:true});
   const visibleRange=historyRegion.locator('p.brain-history-summary'),description=historyRegion.locator('svg desc');
   await visibleRange.waitFor();assert.match(await visibleRange.textContent(),/Aufgezeichnete Spanne: 0 ppm bis 1,5 ppm/);
   assert.equal(await visibleRange.count(),1);assert.equal(await description.count(),1);
   assert.match(await description.textContent(),/Aufgezeichnete Spanne: 0 ppm bis 1,5 ppm/);assert.equal(await description.isVisible(),false);
   assert.equal(count(),before+1);assert.equal(inlineProofReads,(before+1)*2);
   assert(!calls.some(row=>realCommands.has(row.type)));
   console.log(width+': actual App automatic visible W/kWh/ppm compact batches and Brain detail, no duplicate/commands');return;
  }
  if(sparseInline){
   const grid=panel.locator('.ps-zone-summary .metric-grid'),tile=grid.locator(':scope > div');
   const plot=tile.locator('svg');
   await tile.scrollIntoViewIfNeeded();await plot.waitFor();
   assert.equal(await tile.count(),1);
   assert.equal(await tile.locator('[data-ps-sensor-reading]').textContent(),'21,5 °C');
   const paths=await plot.locator('path').getAttribute('d');
   assert.equal((paths.match(/M/g)||[]).length,2);assert.equal((paths.match(/L/g)||[]).length,0);
   assert.equal(await plot.locator('circle').count(),2);
   const labels=await plot.locator('text').evaluateAll(nodes=>nodes.map(el=>el.textContent));
   assert.deepEqual(labels.slice(0,2),['21,5','20,5']);assert(labels.slice(2,-1).every(label=>/^\d{2}:\d{2}$/.test(label)));
   assert.equal(labels.at(-1),'21,5 °C');
   const last=plot.locator('[data-ps-history-end-point]');assert.equal(await last.getAttribute('data-value'),'21.5');
   assert.equal(await plot.locator('[data-ps-history-end-balloon]').count(),1);
   assert.equal(await plot.evaluate(svg=>{
    const badge=svg.querySelector('[data-ps-history-end-balloon]').getBBox(),text=svg.querySelector('[data-ps-history-end-label]').getBBox();
    return text.x>=badge.x&&text.x+text.width<=badge.x+badge.width+.5&&badge.x+badge.width<=240&&badge.y>=0&&badge.y+badge.height<=65;
   }),true);
   const readback=calls.filter(otherHistoryRead);
   assert.equal(readback.length,1);assert.deepEqual(readback[0].entity_ids,[temp]);
   const historyIndex=calls.indexOf(readback[0]),proof=req=>req.type==='pilotsuite_single_action/workspace'&&req.anchor===anchor&&req.include_history_sources===true;
   assert(calls.slice(0,historyIndex).some(proof)&&calls.slice(historyIndex+1).some(proof),'exact scoped proof before and after the single Recorder read');
   const geometry=await grid.evaluate(el=>{
    const card=el.firstElementChild,plot=card.querySelector('svg'),bounds=node=>node.getBoundingClientRect();
    const [frame,tile,chart]=[el,card,plot].map(bounds);
    return {viewport:innerWidth,grid:frame.width,card:tile.width,chart:chart.width,chartHeight:chart.height,right:chart.right};
   });
   if(process.env.PILOTSUITE_SCREENSHOTS)await grid.screenshot({path:require('node:path').join(process.env.PILOTSUITE_SCREENSHOTS,`sparse-chart-${width}.png`)});
   console.log(width+': sparse automatic temperature chart '+JSON.stringify(geometry));
   assert(geometry.card<=305&&geometry.chart<=305&&geometry.right<=width&&geometry.chartHeight>=60,'compact card and readable plot stay bounded');
   assert(!calls.some(row=>realCommands.has(row.type)));return;
  }
  if(inlineHistory){
   const tiles=panel.locator('.metric-grid .ps-inline-history');
   await tiles.first().scrollIntoViewIfNeeded();
   assert.equal(await tiles.count(),4);
   const luxChart=panel.getByRole('button',{name:'Verlauf: Helligkeit Test',exact:true});
   assert.equal(await panel.locator('[data-ps-sensor-reading="'+lux+'"]').first().textContent(),'23 lx');
   const coverageChart=panel.getByRole('button',{name:'Verlauf: Ausleuchtung Test',exact:true});
   if(inlineHistory==='revoked'){
    await tiles.first().getByText('Verlauf nicht bestätigt',{exact:true}).waitFor();
    assert.equal(await tiles.locator('svg').count(),0);
   }else{
    await tiles.first().locator('svg').waitFor();
    await tiles.nth(1).getByText('Keine passenden Messwerte',{exact:true}).waitFor();
    await coverageChart.locator('svg').waitFor();
    assert.equal(await coverageChart.locator('[data-ps-history-end-point]').getAttribute('data-value'),'42');
    if(inlineHistory==='unproven-lux'){await luxChart.getByText('Verlauf nicht bestätigt',{exact:true}).waitFor();assert.equal(await luxChart.locator('svg').count(),0);}
    else{await luxChart.locator('svg').waitFor();assert.equal(await luxChart.locator('circle').count(),2);}
    const path=await tiles.first().locator('path').getAttribute('d');assert.equal((path.match(/M/g)||[]).length,2);assert.equal((path.match(/L/g)||[]).length,0);
    assert.equal(await tiles.first().locator('circle').count(),2);
    assert.equal(await tiles.first().getAttribute('aria-label'),'Verlauf: Temperatur Test');
    assert.equal(await tiles.first().evaluate(el=>el.getBoundingClientRect().right<=innerWidth&&el.getBoundingClientRect().height>=44),true);
   }
   assert(!calls.some(row=>realCommands.has(row.type)));
   if(['ready','ready-foreign'].includes(inlineHistory)){
    const ledger=()=>calls.filter(row=>otherHistoryRead(row)||row.include_history_sources===true);
    const sequence=rows=>rows.map(row=>{
     if(otherHistoryRead(row))return 'recorder';
     assert.equal(row.type,'pilotsuite_single_action/workspace');
     assert.equal(row.anchor,anchor);
     assert.equal(row.include_history_sources,true);
     return 'scope';
    });
    const readback=()=>calls.filter(otherHistoryRead);
    const initial=ledger(),initialSequence=sequence(initial);
    // When entering the wide screen the initial visibility batch can leave
    // the viewport while its scope request is pending. This may leave one
    // leading preflight, but must never add a second Recorder request.
    assert.deepEqual(initialSequence.slice(-3),['scope','recorder','scope']);
    assert(initialSequence.length===3||(width===1280&&initialSequence.length===4&&initialSequence[0]==='scope'),
     'only one canceled, read-free viewport preflight may precede the exact inline batch');
    assert.equal(readback().length,1);
    assert.deepEqual(readback()[0].entity_ids,[temp,humidity,lux,coverage]);
    assert.equal(inlineProofReads,initialSequence.length-1);
    await luxChart.click();
    await panel.getByRole('heading',{name:'Sensorverlauf',exact:true}).waitFor();
    const history=panel.getByRole('region',{name:'Aufgezeichneter Verlauf',exact:true});
    const rejected=inlineHistory==='ready-foreign';
    if(rejected){
     await history.getByText('Der aufgezeichnete Verlauf konnte gerade nicht geladen werden.',{exact:true}).waitFor();
     assert.equal(await history.locator('svg').count(),0);
    }else{
     const chart=history.getByRole('img',{name:'Helligkeit Test · Verlauf der letzten 24 Stunden',exact:true});
     await chart.waitFor();
     assert.equal(await chart.locator('circle').count(),2,'unavailable and unconfirmed historical units are not measured values');
     await history.getByText('23 lx',{exact:true}).waitFor();
    }
    assert.equal(readback().length,2,'only deliberate detail opens a second Recorder read');
    assert.deepEqual(readback()[1].entity_ids,[lux]);
    assert.deepEqual(sequence(ledger().slice(initial.length)),rejected?['scope','recorder']:['scope','recorder','scope']);
    assert.equal(inlineProofReads,initialSequence.length-1+(rejected?1:2));
    assert(!calls.some(row=>realCommands.has(row.type)));
   }else{
    assert.equal(inlineProofReads,2);
    const reads=calls.filter(otherHistoryRead);
    if(inlineHistory==='revoked'){
     // A canceled visibility preflight can lose its scope before any Recorder read.
     assert(reads.length<=1);
     if(reads.length)assert.deepEqual(reads[0].entity_ids,[temp,humidity,lux,coverage]);
     assert.equal(await tiles.locator('svg').count(),0);
    }else assert.equal(reads.length,1);
   }
   console.log(width+': inline summary history '+inlineHistory+' 6h single bounded read; exact scope recheck, no actions');return;
  }
  if(miniTop){
   const mini=panel.locator('[data-ps-mini-brain]'),summary=mini.getByText('Mini-Brain für diese Zone',{exact:true});
   await summary.waitFor();
   assert.equal(await mini.count(),1);
   assert.equal(await mini.evaluate(el=>el.previousElementSibling?.matches('nav.ps-location-nav')),true);
   assert.equal(await mini.evaluate(el=>el.open),true,'ordinary navigation displays the Mini immediately');
   await mini.getByRole('heading',{name:'Zonenkarte: Laborbüro',exact:true}).waitFor();
   const before=calls.length;
   if(miniTop!=='modern'){
     assert.equal(calls.filter(row=>row.type==='pilotsuite_single_action/brain_topology').length,0,'legacy default does not fetch topology');
     await mini.getByRole('button',{name:'Regelstruktur und Gerätegruppen laden',exact:true}).click();
     await mini.getByText(/Zonenstruktur und aktuelle Entitäten/).waitFor();
   }
   assert.equal(await mini.locator('.brain-panel').count(),1);
   assert.equal(await mini.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Gesamtübersicht'}).count(),0);
   assert.equal(await mini.getByRole('button',{name:'Laborküche',exact:true}).count(),0);
   const callsHere=(miniTop==='modern'?calls.filter(row=>row.anchor&&row.type==='pilotsuite_single_action/brain_topology'):calls.slice(before).filter(row=>['pilotsuite_single_action/workspace','pilotsuite_single_action/brain_topology'].includes(row.type)));
   assert(callsHere.length>=(miniTop==='modern'?1:2)&&callsHere.every(row=>row.anchor===anchor));
   assert.equal(callsHere.filter(row=>row.type.endsWith('/brain_topology')).length,1);
   const legend=mini.getByRole('region',{name:'Legende der Karte',exact:true});
   const beforeLegend=calls.length;
   assert.equal(await legend.locator('.brain-legend-active-path').isVisible(),false);
   assert.equal(await legend.locator('.brain-legend-manual').isVisible(),false);
   await legend.locator('summary').press('Enter');
   await legend.getByText('Historisch belegter Regelweg',{exact:true}).waitFor();
   assert.equal(await legend.locator('.brain-legend-list > li:visible').count(),8);
   await legend.locator('summary').press('Enter');
   await legend.locator('.brain-legend-active-path').waitFor({state:'hidden'});
   assert.equal(calls.length,beforeLegend,'Mini legend requires no Home Assistant calls');
   assert(!calls.some(row=>realCommands.has(row.type)));
   await summary.click();await mini.locator('.brain-panel').waitFor({state:'detached'});
   assert(!calls.some(row=>otherHistoryRead(row)));
   assert(calls.filter(row=>row.type==='pilotsuite_single_action/brain_runs').length<=(miniTop==='modern'?1:0));
   console.log(width+': '+miniTop+' App default scoped Mini-Brain first content, no unrelated zone or action');
   return;
  }
  if(modernCap){
   const menu=page.locator('.ps-menu-toggle');
   const editor=page.locator('a[href="#ps-native-rules"]');
   if(!await editor.isVisible()&&await menu.isVisible())await menu.click();
   await editor.click();
   const cap=panel.locator('[data-ps-nearby-cap]');
   const unknown=cap.getByText('Aktuelle Obergrenze nicht bestätigt.',{exact:true});
   const comparisons=()=>calls.filter(row=>row.type==='pilotsuite_single_action/afterrun_cap_comparison').length;
   await unknown.waitFor();
   assert.equal(comparisons(),0,'stale initial discovery must not produce an automatic read');
   assert.equal(await cap.getByRole('table').count(),0);
   const report=async(value,unit='min',restored=false,max=30)=>{
    const old_state=stored[helper],new_state={...old_state,state:String(value),
     attributes:{...old_state.attributes,unit_of_measurement:unit,restored,max}};
    stored[helper]=new_state;
    active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:helper,old_state,new_state}}}));
    await panel.evaluate((el,[entity,wanted,u,r,mx])=>new Promise((resolve,reject)=>{
     const deadline=Date.now()+2500;
     const check=()=>{const current=el.ha.states[entity];
      if(current?.state===wanted&&current.attributes.unit_of_measurement===u&&current.attributes.restored===r&&current.attributes.max===mx)resolve();
      else if(Date.now()>deadline)reject(Error('mock sample not received'));else setTimeout(check,10);};
     check();
    }),[helper,String(value),unit,restored,max]);
   };
   await report(11);
   await cap.getByText('Nur Vorschau. Die Automation bleibt unverändert.',{exact:true}).waitFor();
   assert.equal(comparisons(),1);
   const variants=cap.getByRole('table').locator('tbody th');
   assert.deepEqual(await variants.allTextContents(),['9 Min. (−2)','10 Min. (−1)','11 Min. (aktuell)','12 Min. (+1)','13 Min. (+2)']);
   await cap.getByText('Keine Empfehlung aus dieser Recorder-Vorschau.',{exact:true}).waitFor();
   const explanation=cap.getByText(/Ein höherer Index ist im Modell günstiger.*Stromverbrauch und Lichtschaltungen wurden damit nicht gemessen/);
   await explanation.waitFor();
   assert.ok(await explanation.evaluate(el=>Boolean(el.compareDocumentPosition(el.parentElement.querySelector('table'))&
    Node.DOCUMENT_POSITION_FOLLOWING)));
   assert.ok(await cap.getByRole('table').evaluate(el=>el.getBoundingClientRect().width<=el.parentElement.clientWidth+1));

   if(capRange){
    const read=cap.getByRole('button',{name:'Vorschau neu berechnen',exact:true});
    const rangeChanged=cap.getByText('Der zulässige Bereich hat sich geändert. Vorschau bei Bedarf neu berechnen.',{exact:true});
    await report(11,'min',false,11);
    await rangeChanged.waitFor();assert.equal(await variants.count(),0);assert.equal(comparisons(),1);
    capReply='invalid';await read.click();
    await cap.getByText('Für diesen Regelschritt ist noch kein belegter Vergleich verfügbar.',{exact:true}).waitFor();
    assert.equal(await variants.count(),0);
    capReply='valid';await read.click();
    await cap.getByText('Nur Vorschau. Die Automation bleibt unverändert.',{exact:true}).waitFor();
    assert.deepEqual(await variants.allTextContents(),['9 Min. (−2)','10 Min. (−1)','11 Min. (aktuell)']);
    capReply='delay';await read.click();
    const until=Date.now()+2500;
    while(!releaseLateCap&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,10));
    assert.ok(releaseLateCap);await report(11,'min',false,12);
    await rangeChanged.waitFor();releaseLateCap();assert.equal(comparisons(),4);assert.equal(await variants.count(),0);
    capReply='valid';await report(5,'min',false,12);
    await cap.getByText('Nur Vorschau. Die Automation bleibt unverändert.',{exact:true}).waitFor();
    assert.deepEqual(await variants.allTextContents(),['5 Min. (aktuell)','6 Min. (+1)','7 Min. (+2)']);
    assert.ok(!calls.some(row=>/trace\/|history\/|call_service|parameter$|preview$|confirm$/.test(row.type)));
    console.log(width+': actual App modern min/max variants, same-value range invalidation; no automatic reads on range-only change and no writes');
    return;
   }
   const original=cap.getByRole('button',{name:'Aktuellen Helfer in Home Assistant öffnen',exact:true});
   const target=new URL('/',app.origin);
   target.searchParams.set('more-info-entity-id',helper);target.searchParams.set('more-info-view','info');
   let originalOpens=0;
   await context.route(target.href,route=>{
    originalOpens++;return route.fulfill({contentType:'text/html',body:'<!doctype html><p>Disposable native helper target</p>'});
   });
   const newTab=context.waitForEvent('page');
   await original.focus();await original.press('Enter');
   await cap.getByText('Original in einem neuen Tab geöffnet.',{exact:true}).waitFor();
   const opened=await newTab;await opened.waitForURL(target.href);
   assert.equal(await opened.evaluate(()=>window.opener),null);
   await opened.close();
   assert.ok(await original.evaluate(button=>button.getRootNode().activeElement===button));
   capOriginalScope={...capScope,maximum:11,helper:'input_number.foreign'};
   await original.press('Enter');
   await cap.getByText('Aktueller Helfer nicht bestätigt.',{exact:true}).waitFor();
   assert.equal(originalOpens,1,'foreign helper must never open');
   capOriginalScope={...capScope,maximum:11};capProofPending=true;
   await original.press('Enter');
   const originalDeadline=Date.now()+2500;
   while(!releaseCapProof&&Date.now()<originalDeadline)await new Promise(resolve=>setTimeout(resolve,10));
   assert.ok(releaseCapProof);
   await report(660,'s');releaseCapProof();capProofPending=false;
   await unknown.waitFor();
   assert.equal(originalOpens,1,'unit drift during helper proof must never open');
   assert.equal(await original.isDisabled(),true);
   await report(11);
   await cap.getByText('Nur Vorschau. Die Automation bleibt unverändert.',{exact:true}).waitFor();

   await report(12);
   await cap.getByText('Vergleich wird gelesen …',{exact:true}).waitFor();
   const delivery=Date.now()+2500;
   while(!releaseLateCap&&Date.now()<delivery)await new Promise(resolve=>setTimeout(resolve,10));
   assert.ok(releaseLateCap);
   await report(720,'s');
   await unknown.waitFor();releaseLateCap();
   assert.equal(await cap.getByRole('table').count(),0);
   assert.equal(comparisons(),3,'seconds must not trigger comparison');
   await report(11,'min',true);
   assert.equal(comparisons(),3,'restored state must not trigger comparison');
   assert.equal(await cap.getByRole('table').count(),0,'late response must not reappear after invalid current state');
   assert.equal(await cap.getByRole('button',{name:'Vorschau neu berechnen',exact:true}).isDisabled(),true);
   assert.ok(!calls.some(row=>/trace\/|history\/|call_service|parameter$|preview$|confirm$/.test(row.type)));
   console.log(width+': actual unified App modern mocked protocol, automatic scoped 9–13 min cap preview, stale/unit/restored results fail closed, no writes');
   return;
  }
  if(afterrun){
   assert.equal(await panel.locator('[data-ps-nearby-cap]').count(),0,'legacy cannot pretend to offer the modeled cap index');
   const menu=page.locator('.ps-menu-toggle');
   const editor=page.locator('a[href="#ps-native-rules"]');
   if(!await editor.isVisible()&&await menu.isVisible())await menu.click();
   await editor.click();
   await panel.getByText('Nachlauf Basis',{exact:true}).first().click();
   const local=panel.getByRole('region',{name:'Rückkehrsignale zum Basiswert'});
   await local.getByRole('button',{name:'Rückkehrsignale beobachten',exact:true}).waitFor();
   assert.deepEqual([...subscriptions.keys()],['state_changed']);
   if(gapHistory){
    const recorded=local.getByRole('region',{name:'Aufgezeichnete Rückkehrsignale'});
    const read=recorded.getByRole('button',{name:'Letzte 2 Stunden vergleichen',exact:true});
    const history=()=>calls.filter(otherHistoryRead);
    assert.equal(history().length,0);
    await read.click();
    await recorded.getByText('Geschlossene aufgezeichnete Intervalle: 2. Erkannte Unterbrechungen wurden ausgeschlossen.',{exact:true}).waitFor();
    assert.equal(history().length,1);
    assert.deepEqual((await recorded.locator('[data-ps-gap-measurement]').allTextContents()).map(text=>text.slice(text.lastIndexOf(' · ')+3)),
     ['0 von 2 innerhalb','1 von 2 innerhalb','1 von 2 innerhalb','1 von 2 innerhalb','2 von 2 innerhalb']);
    assert.deepEqual(await recorded.locator('[data-ps-gap-delta]').allTextContents(),[
     '1 beobachteter Abstand weniger innerhalb der Schwelle als beim Basiswert','Gleich viele wie beim Basiswert',
     'Gleich viele wie beim Basiswert','1 beobachteter Abstand mehr innerhalb der Schwelle als beim Basiswert']);
    delayGapHistory=true;
    await read.click();
    const until=Date.now()+2500;
    while(!releaseGapHistory&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,10));
    assert.ok(releaseGapHistory);
    registry[anchor].id='changed-anchor-entry';releaseGapHistory();
    await recorded.getByText('Kein belastbarer Vergleich für diesen Regler verfügbar.',{exact:true}).waitFor();
    assert.equal(await recorded.getByRole('listitem').count(),0);
    assert.equal(history().length,2);
    assert.deepEqual([...subscriptions.keys()],['state_changed']);
    assert.ok(!calls.some(row=>/trace\/|call_service|parameter$|preview$|confirm$/.test(row.type)));
    console.log(width+': actual App old mocked HA; explicit 2h anchor-only historical return comparison, preserved attributes-only and excluded changed-last_changed/unknown/restored/open intervals and identity drift, no new subscriptions or writes');
    return;
   }
   await page.clock.install();
   await local.getByRole('combobox').selectOption('15');
   await local.getByRole('button',{name:'Rückkehrsignale beobachten',exact:true}).click();
   await local.getByText('Rückkehrsignale werden 15 Minuten beobachtet.').waitFor();
   assert.equal(subscriptions.size,5);
   const emit=async(value)=>{
    const old_state=stored[anchor],new_state=state(anchor,value,old_state.attributes);
    stored[anchor]=new_state;
    active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:anchor,old_state,new_state}}}));
    await panel.evaluate((el,[entity,wanted])=>new Promise((resolve,reject)=>{
     const start=Date.now();
     const check=()=>el.ha.states[entity]?.state===wanted?resolve():Date.now()-start>2000?reject(Error('mock sample not received')):setTimeout(check,10);
     check();
    }),[anchor,value]);
   };
   await page.clock.fastForward(1000);await emit('off');
   await page.clock.fastForward(510000);await emit('on');
   await page.clock.fastForward(401000);
   await local.getByText('Vollständig beobachtete Rückkehrsignale: 1.').waitFor();
   assert.deepEqual((await local.locator('[data-ps-gap-measurement]').allTextContents()).map(text=>text.slice(text.lastIndexOf(' · ')+3)),
    ['0 von 1 innerhalb','1 von 1 innerhalb','1 von 1 innerhalb','1 von 1 innerhalb','1 von 1 innerhalb']);
   assert.deepEqual(await local.locator('[data-ps-gap-delta]').allTextContents(),[
    '1 beobachteter Abstand weniger innerhalb der Schwelle als beim Basiswert','Gleich viele wie beim Basiswert',
    'Gleich viele wie beim Basiswert','Gleich viele wie beim Basiswert']);
   assert.deepEqual([...subscriptions.keys()],['state_changed']);
   await local.getByRole('button',{name:'Rückkehrsignale beobachten',exact:true}).click();
   await local.getByText('Rückkehrsignale werden 15 Minuten beobachtet.').waitFor();
   const oldHelper=stored[helper],newHelper={...oldHelper,attributes:{...oldHelper.attributes,unit_of_measurement:'s'}};
   stored[helper]=newHelper;
   active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:helper,old_state:oldHelper,new_state:newHelper}}}));
   const ack=Date.now()+2500;
   while(subscriptions.size>1&&Date.now()<ack)await new Promise(resolve=>setTimeout(resolve,10));
   assert.deepEqual([...subscriptions.keys()],['state_changed']);
   await page.clock.fastForward(900000);
   await local.getByText('Beobachtung unvollständig oder Zuordnung geändert.',{exact:true}).waitFor();
   assert.equal(await local.getByRole('listitem').count(),0);
   const initialHistory=calls.filter(zoneTimelineRead);
   assert.equal(initialHistory.length,1,JSON.stringify(calls.filter(row=>row.type.includes('history/'))));
   assert.deepEqual(initialHistory[0].entity_ids,sceneCapture?[anchor,light,high]:[anchor,light]);
   assert.ok(!calls.some(row=>otherHistoryRead(row)||/trace\/|call_service|parameter$|preview$|confirm$/.test(row.type)));
   console.log('PASS actual App WebKit legacy protocol mock: one closed return gap; 8/9/10/11/12 min compare without additional Recorder reads, score, or writes');
   return;
  }
  if(powerReadings){
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
   await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
   await panel.getByRole('button',{name:'Geräte im Brain auswählen',exact:true}).click();
   const device=panel.locator('.brain-scoped-device').filter({hasText:'Teststeckdose'});
   const measure=device.locator('.brain-device-energy');
   assert.equal(await measure.count(),powerReadings==='modern'?1:0);
   if(powerReadings==='modern'){
    await measure.waitFor();
    assert.match(await measure.textContent(),/12,5 W.*24,7 kWh/);
    assert.doesNotMatch(await measure.textContent(),/900|bad_unit|unavailable/);
    assert.deepEqual(await measure.locator('[data-energy-kind]').evaluateAll(rows=>rows.map(row=>[row.dataset.energyKind,row.querySelector('.brain-energy-value').textContent])),[['power','12,5 W'],['energy','24,7 kWh']]);
    assert(await measure.locator('[data-energy-kind]').evaluateAll(rows=>rows.length===2&&rows[1].getBoundingClientRect().top>rows[0].getBoundingClientRect().top&&rows.every(row=>row.scrollWidth<=row.clientWidth)));

   }
   const before=calls.length;
   await device.locator('summary').click();
   await device.getByRole('button',{name:'Gerät im Brain öffnen',exact:true}).click();
   await panel.getByText('Gerätekarte: Teststeckdose',{exact:true}).waitFor();
   const detailMeasure=panel.locator('.brain-device-energy');
   assert.equal(await detailMeasure.count(),powerReadings==='modern'?1:0);
   if(powerReadings==='modern'){
    assert.match(await detailMeasure.textContent(),/12,5 W.*24,7 kWh/);
    for(const id of ['sensor.power_now','sensor.energy_total']){
     const old_state=stored[id],new_state={...old_state,state:'unavailable'};
     stored[id]=new_state;
     active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:id,old_state,new_state}}}));
    }
    await detailMeasure.waitFor({state:'hidden'});assert.equal(await detailMeasure.textContent(),'');
   }
   assert(!calls.slice(before).some(row=>row.type.includes('workspace')||row.type.startsWith('config/')||realCommands.has(row.type)));
   assert(!calls.some(row=>realCommands.has(row.type)));
   console.log(width+': '+powerReadings+' App exact device energy display from existing state, unavailable hidden, no extra data query or commands');
   return;
  }
  if(anatomyShared){
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   const mini=panel.locator('[data-ps-mini-brain]');
   await mini.getByText('Zonenfarbe aus bestätigter gemeinsamer PilotSuite-Zuordnung · Symbolische Karte; keine räumliche Atlaszuordnung.',{exact:true}).waitFor();
   assert.equal(await mini.locator('.brain-overview-swatch[data-zone-key="'+anchor+'"] circle').getAttribute('fill'),'#24b6a6');
   const recordKey='pilotsuite.brain-anatomy-slots.v1:fixture-actor:'+instance;
   const local=()=>page.evaluate(k=>localStorage.getItem(k),recordKey);
   assert.equal(await mini.locator('canvas.brain-anatomy-underlay,[data-anatomy-underlay],[data-anatomy-anchored],[data-anatomy-fully-bound]').count(),0,'partial shared Mini must stay symbolic');
   assert.equal(await local(),null,'shared Mini never creates the browser record');
   const conflicting=JSON.stringify({schema:1,meshRevision:'hra-exterior-v1.3-z13-quadric-v1',assignments:[[visualOffice,8]]});
   await page.evaluate(({key,value})=>localStorage.setItem(key,value),{key:recordKey,value:conflicting});
   boundRoster=[{anchor:'binary_sensor.other_zone',name:'Andere Zone',state:'off',visual_id:visualOther},
     {anchor,name:'Laborbüro',state:'off',visual_id:visualOffice},
     {anchor:'binary_sensor.new_zone',name:'Neue Zone',state:'off',visual_id:visualNew}];
   await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
   await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
   await panel.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Gesamtübersicht',exact:true}).click();
   await panel.getByText('Karte aller Habituszonen',{exact:true}).waitFor();
   const before=calls.length,toggle=panel.getByRole('checkbox',{name:'Anatomische Kontur (neutrale Vorschau)',exact:true});
   await panel.getByText('Zonenfarben aus bestätigter gemeinsamer PilotSuite-Zuordnung · Symbolische Karte; keine räumliche Atlaszuordnung.',{exact:true}).waitFor();
   assert.equal(await toggle.isChecked(),false,'partial shared overview cannot admit the anatomical contour');
   assert.equal(await panel.locator('[data-zone-volume="'+anchor+'"]').getAttribute('fill'),'#24b6a6');
   const hues=await panel.locator('.brain-overview-zone .brain-overview-swatch[data-zone-key] circle').evaluateAll(rows=>rows.map(el=>[el.parentNode.dataset.zoneKey,el.getAttribute('fill')]).sort());
   assert.deepEqual(hues,[[anchor,'#24b6a6'],['binary_sensor.other_zone','#66b0f3'],['binary_sensor.new_zone','#8291a8']].sort());
   assert.equal(await local(),conflicting);assert.equal(calls.length,before);
   assert.equal(await panel.locator('canvas.brain-anatomy-underlay,[data-anatomy-underlay],[data-anatomy-anchored],[data-anatomy-fully-bound]').count(),0,'partial shared overview must stay symbolic');
   console.log(width+': actual App preserves exact shared symbolic Full/Mini hues, unassigned neutral, no atlas or browser assignment or extra read; dormant fixture only');return;
  }
  if(anatomyBound){
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   const recordKey='pilotsuite.brain-anatomy-slots.v1:fixture-actor:'+instance;
   const record=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),recordKey);
   assert.equal(await record(),null,'initial zone never assigns slots');
   boundRoster=[{anchor,name:'Laborbüro',state:'off',visual_id:visualOffice,search_lights:[{entity:light,name:'Testlicht'}]},
    {anchor:'binary_sensor.other_zone',name:'Andere Zone',state:'off',visual_id:visualOther}];
   const overview=async()=>{
    await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
    await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
    await panel.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Gesamtübersicht',exact:true}).click();
    await panel.getByText('Karte aller Habituszonen',{exact:true}).waitFor();
   };
   await overview();
   const toggle=panel.getByRole('checkbox',{name:'Anatomische Kontur (neutrale Vorschau)',exact:true});
   const stage=panel.locator('.brain-figure'),canvas=stage.locator('canvas.brain-anatomy-underlay');
   await stage.waitFor();
   const primary=await stage.evaluate(el=>{const r=el.getBoundingClientRect();return {w:r.width,h:r.height,left:r.left,right:r.right,layout:el.closest('.brain-panel').dataset.brainLayout};});
   assert.equal(primary.layout,'primary');
   assert(primary.w>=(width===1280?900:230)&&primary.h>=(width===1280?500:390),JSON.stringify(primary));
   assert(primary.left>=0&&primary.right<=width);
   const before=calls.length;assert.equal(await toggle.isChecked(),true);
   await panel.getByText(/Anatomische Zonenfarben aus bestätigter Browser-Zuordnung/).waitFor();
   assert(await canvas.isVisible());assert.equal(calls.length,before);
   const first=await record();assert.deepEqual(first.assignments,[[visualOther,0],[visualOffice,1]]);
   const full=(await page.evaluate(()=>window.anatomyDraws)).slice(-14);
   assert.equal(full.length,14);
   assert.deepEqual(full[1].tint,[0x24/255,0xb6/255,0xa6/255]);
   const hull=stage.locator('[data-zone-volume="'+anchor+'"]');
   assert.equal(await hull.getAttribute('fill'),'#24b6a6');
   const swatch=panel.locator('.brain-overview-swatch[data-zone-key="'+anchor+'"] circle');
   assert.equal(await swatch.getAttribute('fill'),'#24b6a6');
   const zoneBack=async()=>{
    const search=panel.locator('.brain-zone-search');
    if(boundRoster.find(row=>row.anchor===anchor).search_lights){
      const initial=calls.length;
      await search.getByRole('searchbox').fill('testlicht');
      const cross=search.getByRole('button',{name:'Im Brain finden: Testlicht · Laborbüro · '+light,exact:true});
      await cross.click();await panel.getByText(/Zonenkarte: Laborbüro/).waitFor();
      await panel.locator('[data-brain-search-hit][data-brain-key="'+light+'"]').waitFor({state:'attached'});
      await panel.locator('.brain-figure[data-brain-flight]').waitFor({state:'detached'});
      assert.equal(calls.length,initial+2,'overview hint enters only the selected exact zone');
    }else{
      await panel.getByRole('button',{name:/In Laborbüro.* zoomen/}).click();
      await panel.getByText(/Zonenkarte: Laborbüro/).waitFor();
    }
    const beforeSearch=calls.length;
    await search.getByRole('searchbox',{name:'Brain durchsuchen'}).fill('testlicht');
    const hit=search.getByRole('button',{name:'Im Brain finden: Testlicht · '+(boundRoster.find(row=>row.anchor===anchor).name)+' · '+light,exact:true});
    await hit.waitFor();
    if(width===320)await hit.tap();else await hit.press('Enter');
    const marker=panel.locator('[data-brain-search-hit][data-brain-key="'+light+'"]');
    await marker.waitFor({state:'attached'});
    const flying=panel.locator('.brain-figure[data-brain-flight]');
    await flying.waitFor();await flying.waitFor({state:'detached'});
    const delta=await marker.evaluate(el=>{const box=el.closest('.brain-figure').getBoundingClientRect();return Math.hypot(parseFloat(el.style.left)-box.width/2,parseFloat(el.style.top)-box.height/2);});
    assert(delta<3,'exact selected search marker centered: '+delta);
    assert.equal(calls.length,beforeSearch,'search selection does not read or actuate');
    await search.getByRole('searchbox').fill('nicht vorhanden 123');
    assert.equal(await search.locator('.brain-search-results button').count(),0);
    await search.getByRole('searchbox').press('Escape');
    await panel.getByRole('button',{name:'Zone bedienen',exact:true}).click();
    await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   };
   await page.evaluate(()=>window.anatomyDraws=[]);
   const beforeMini=calls.length;
   await zoneBack();
   const mini=panel.locator('[data-ps-mini-brain]');
   await mini.getByText(/Dieselbe anatomische Zone/).waitFor();
   assert.equal(await mini.evaluate(el=>el.open),true);
   const miniSize=await mini.locator('.brain-figure').evaluate(el=>({h:el.getBoundingClientRect().height,layout:el.closest('.brain-panel').dataset.brainLayout,host:el.getRootNode().host.hasAttribute('data-ps-brain-workspace')}));
   assert.equal(miniSize.layout,'mini');assert.equal(miniSize.host,false);
   assert(miniSize.h>=240&&miniSize.h<primary.h);
   assert.equal(await mini.locator('canvas.brain-anatomy-underlay').count(),1);
   const miniDraw=(await page.evaluate(()=>window.anatomyDraws)).at(-1);
   assert.deepEqual(miniDraw,full[1],'Mini uses the same slot index range and color');
   assert.equal(await mini.locator('.brain-overview-swatch[data-zone-key="'+anchor+'"] circle').getAttribute('fill'),'#24b6a6');
   assert.deepEqual(await record(),first);
   assert.deepEqual(calls.slice(beforeMini).filter(row=>row.type==='pilotsuite_single_action/brain_topology').map(row=>row.anchor),[anchor,anchor],'one exact full-zone and one Mini topology read');
   assert.deepEqual(calls.slice(beforeMini).filter(row=>row.type==='pilotsuite_single_action/workspace'&&row.include_device_scope).map(row=>row.anchor),[anchor,anchor],'one exact full-zone and one Mini scoped device read');
   assert.equal(await mini.getByRole('button',{name:'Regelstruktur und Gerätegruppen laden'}).isVisible(),false);
   const zoneCrumb=mini.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Laborbüro',exact:true});
   const surface=mini.locator('canvas.brain-anatomy-underlay'),localBefore=calls.length;
   await surface.evaluate(el=>el.dataset.fixtureIdentity='original');await zoneCrumb.click();
   assert.equal(await surface.getAttribute('data-fixture-identity'),'original');
   const index=mini.locator('details.brain-index');if(!await index.evaluate(el=>el.open))await index.locator('summary').click();
   await index.getByRole('button',{name:/Automation · Fixture Anatomie-Regel/}).click();
   await mini.locator('.brain-panel[data-brain-level="rule"]').waitFor();await surface.waitFor({state:'detached'});
   await zoneCrumb.click();await mini.getByText(/Dieselbe anatomische Zone/).waitFor();
   assert.equal(await mini.locator('.brain-overview-swatch[data-zone-key="'+anchor+'"] circle').getAttribute('fill'),'#24b6a6');
   assert.equal(await surface.count(),1);assert.equal(calls.length,localBefore,'current crumb and rule return must not reread HA');
   await mini.locator(':scope > summary').click();
   await mini.locator('.brain-panel').waitFor({state:'detached'});
   const beforeReopen=calls.length;
   await mini.locator(':scope > summary').click();
   await mini.getByText(/Dieselbe anatomische Zone/).waitFor();
   assert.deepEqual(calls.slice(beforeReopen).map(row=>[row.type,row.anchor]).sort(),[['pilotsuite_single_action/brain_topology',anchor],['pilotsuite_single_action/workspace',anchor]]);
   await mini.locator(':scope > summary').click();
   await mini.locator('.brain-panel').waitFor({state:'detached'});
   // Reorder/rename/remove then extend only the authoritative full roster.
   boundRoster=[{anchor:'binary_sensor.new_zone',name:'Neue Zone',state:'off',visual_id:visualNew},
    {anchor,name:'Laborbüro neu',state:'off',visual_id:visualOffice}];
   await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
   await panel.getByText('Zonenkarte: Laborbüro neu',{exact:true}).waitFor();
   await panel.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Gesamtübersicht',exact:true}).click();
   assert.equal(await toggle.isChecked(),true);await panel.getByText(/Anatomische Zonenfarben aus bestätigter Browser-Zuordnung/).waitFor();
   const next=await record();assert.deepEqual(next.assignments,[[visualOther,0],[visualOffice,1],[visualNew,2]]);
   assert.equal(await panel.locator('.brain-overview-swatch[data-zone-key="'+anchor+'"] circle').getAttribute('fill'),'#24b6a6');
   await zoneBack();
   // Scoped response from a different installation must not reuse or create a record.
   await mini.getByText(/Dieselbe anatomische Zone/).waitFor();
   await mini.locator(':scope > summary').click();
   await mini.locator('.brain-panel').waitFor({state:'detached'});
   scopedInstance='e'.repeat(64);
   const beforeMismatch=calls.length;
   await mini.locator(':scope > summary').click();
   await mini.getByText(/Zonenstruktur und aktuelle Entitäten/).waitFor();
   await mini.getByText(/Neutrale Gesamtkontur · Segmentzuordnung nicht bestätigt/).waitFor();
   assert.equal(await mini.locator('canvas').count(),1);
   assert.deepEqual(calls.slice(beforeMismatch).map(row=>[row.type,row.anchor]).sort(),[['pilotsuite_single_action/brain_topology',anchor],['pilotsuite_single_action/workspace',anchor]]);
   assert.deepEqual(await record(),next);
   assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('pilotsuite.brain-anatomy-slots.v1:')).length),1);
   assert(!calls.some(row=>realCommands.has(row.type)));
   assert.equal(calls.filter(row=>row.type==='auth').length,1);
   console.log(width+': actual App full and Mini identical verified anatomical slot, stable rename/reorder/tombstone, mismatch neutral, no added HA calls');
   return;
  }
  if(process.env.PILOTSUITE_TEST_BRAIN_ANATOMY==='1'){
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
   await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
   await panel.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Gesamtübersicht',exact:true}).click();
   await panel.getByText('Karte aller Habituszonen',{exact:true}).waitFor();
   const toggle=panel.getByRole('checkbox',{name:'Anatomische Kontur (neutrale Vorschau)',exact:true});
   const stage=panel.locator('.brain-figure'),canvas=stage.locator('canvas.brain-anatomy-underlay');
   const before=calls.length;
   assert.equal(await toggle.isChecked(),true);
   await panel.getByText('Neutrale Anatomie · Zonenpositionen weiterhin symbolisch. HRA, Kristen Browne/Heidi Schlehlein (2023), CC BY 4.0 · DOI 10.48539/HBM929.XKCL.339.',{exact:true}).waitFor();
   assert.equal(await stage.getAttribute('data-anatomy-underlay'),'true');
   assert(await canvas.isVisible());
   assert.equal(calls.length,before,'anatomy consumes only packaged static files, not HA');
   await panel.getByRole('button',{name:'In Laborbüro zoomen',exact:true}).click();
   await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
   assert.equal(await canvas.count(),0);assert.equal(await toggle.isVisible(),false);
   assert.equal(calls.filter(row=>row.type==='auth').length,1);
   assert(!calls.some(row=>realCommands.has(row.type)));
   console.log(width+': actual App local anatomical underlay, existing zone return, no HA calls from default anatomy');
   return;
  }
  if(manualMode){
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   const card=panel.locator('[data-ps-manual-helper="'+manualHelper+'"]');await card.getByText('Aus',{exact:true}).waitFor();const open=card.getByRole('button',{name:'Manuellen Helfer öffnen',exact:true});
   manualScope='foreign';await open.click();await card.getByText('Zuordnung oder Zustand nicht mehr bestätigt. Öffne die Zone erneut.',{exact:true}).waitFor();assert.equal(await card.locator('ps-zone-action').count(),0);
   manualScope='exact';manualDenied=true;await open.click();await card.getByText('Nur Zustandsanzeige. Keine passende Freigabe bestätigt.',{exact:true}).waitFor();assert.equal(await card.locator('ps-zone-action').count(),0);
   manualDenied=false;await open.click();const on=card.getByRole('button',{name:'Einschalten prüfen',exact:true});await on.waitFor();await on.click();await card.getByRole('button',{name:'Jetzt bestätigen',exact:true}).waitFor();await card.getByRole('button',{name:'Abbrechen',exact:true}).click();await card.getByRole('button',{name:'Helfer schließen'}).click();
   const mini=panel.locator('[data-ps-mini-brain]');if(!await mini.evaluate(el=>el.open))await mini.locator('summary').first().click();
   await mini.locator('[data-brain-key="'+manualHelper+'"]').click();await mini.getByRole('button',{name:'Einschalten prüfen',exact:true}).waitFor();await mini.getByRole('button',{name:'Helfer schließen'}).click();
   await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
   await panel.locator('[data-brain-key="'+manualHelper+'"]').click();await panel.getByRole('button',{name:'Einschalten prüfen',exact:true}).waitFor();await panel.getByRole('button',{name:'Helfer schließen'}).click();
   assert.equal(calls.filter(row=>row.type==='auth').length,1);assert.equal(calls.filter(row=>row.type==='pilotsuite_single_action/preview'&&row.entity===manualHelper).length,1);
   assert(!calls.some(row=>row.type==='pilotsuite_single_action/confirm'||row.type==='call_service'||row.type==='pilotsuite_single_action/change'));
   console.log(width+': actual App scoped manual helper Zone/Mini/Full, foreign/grant denial, explicit preview cancelled, no movement');await context.close();return;
  }
  if(percentTrigger){
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   const mini=panel.locator('[data-ps-mini-brain]');if(!await mini.evaluate(el=>el.open))await mini.locator('summary').first().click();
   await mini.locator('[data-brain-key="'+percentRule+'"]').click();
   const pin=panel.locator('[data-brain-key="'+percentHelper+'"][data-node-type="helper"]');await pin.waitFor();assert.match(await pin.getAttribute('title'),/Ausleuchtungsziel.*40 %/);
   assert.equal(await panel.locator('[data-brain-key="'+percentHelper+'"]').count(),1);
   percentRevision='c'.repeat(64);await pin.click();await panel.getByText('Zuordnung des Original-Helfers nicht mehr bestätigt.',{exact:true}).waitFor();
   percentRevision='a'.repeat(64);await pin.click();const editor=panel.getByRole('spinbutton',{name:/Ausleuchtungsziel/});await editor.waitFor();assert.equal(await editor.inputValue(),'40');
   await panel.getByRole('button',{name:'Zurück zur Habitus-Zone',exact:true}).click();await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
   const beforeSearch=calls.filter(row=>row.type==='pilotsuite_single_action/inspect').length;
   const search=panel.locator('.brain-zone-search');await search.getByRole('searchbox').fill('Zielwert Arbeitszimmer');
   await search.getByRole('button',{name:'Im Brain finden: Zielwert Arbeitszimmer · Laborbüro · '+percentHelper,exact:true}).click();
   await pin.waitFor();assert.notEqual(await pin.getAttribute('data-brain-search-hit'),null);
   assert.equal(calls.filter(row=>row.type==='pilotsuite_single_action/inspect').length,beforeSearch);
   await pin.click();await editor.waitFor();assert.equal(await editor.inputValue(),'40');
   await panel.getByRole('button',{name:'Zurück zur Regel im Brain',exact:true}).click();await pin.waitFor();assert(await pin.evaluate(el=>el.getRootNode().activeElement===el));
   assert.equal(calls.filter(row=>row.type==='auth').length,1);assert(!calls.some(row=>realCommands.has(row.type)));
   console.log(width+': actual App percent *state trigger* Mini/Full → existing scoped editor, revised config refused, same-session return, no writes');await context.close();return;
  }
  if(luxCondition){
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   const mini=panel.locator('[data-ps-mini-brain]');if(!await mini.evaluate(el=>el.open))await mini.locator('summary').first().click();
   await mini.locator('[data-brain-key="'+luxRule+'"]').click();
   const helperPin=panel.locator('[data-brain-key="helper:'+luxHelper+'"]');await helperPin.waitFor();assert.match(await helperPin.getAttribute('title'),/25 lx/);
   luxRevision='c'.repeat(64);await helperPin.click();await panel.getByText('Zuordnung des Original-Helfers nicht mehr bestätigt.',{exact:true}).waitFor();
   assert.equal(await panel.locator('[data-ps-brain-workspace]').count(),0);luxRevision='a'.repeat(64);
   await helperPin.click();const editor=panel.getByRole('spinbutton',{name:/Vorhandene Lux-Grenze/});await editor.waitFor();assert.equal(await editor.inputValue(),'25');
   await panel.getByRole('button',{name:'Zurück zur Habitus-Zone',exact:true}).click();await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
   const beforeSearch=calls.filter(row=>row.type==='pilotsuite_single_action/inspect').length;
   const search=panel.locator('.brain-zone-search');await search.getByRole('searchbox').fill('Original-Lux-Grenze');
   await search.getByRole('button',{name:'Im Brain finden: Original-Lux-Grenze · Laborbüro · '+luxHelper,exact:true}).click();
   await helperPin.waitFor();assert.notEqual(await helperPin.getAttribute('data-brain-search-hit'),null);
   assert.equal(calls.filter(row=>row.type==='pilotsuite_single_action/inspect').length,beforeSearch);
   await helperPin.click();await editor.waitFor();assert.equal(await editor.inputValue(),'25');
   await panel.getByRole('button',{name:'Zurück zur Regel im Brain',exact:true}).click();await helperPin.waitFor();
   assert(await helperPin.evaluate(el=>el.getRootNode().activeElement===el));
   assert.equal(calls.filter(row=>row.type==='auth').length,1);assert(!calls.some(row=>realCommands.has(row.type)));
   console.log(width+': actual App global Lux condition exact Mini/Full → existing scoped editor, revised config refused, same-session return, no writes');await context.close();return;
  }
  if(coverRead){
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   const card=panel.locator('[data-ps-cover-card="'+coverEntity+'"]');await card.getByText('Offen · 40 %',{exact:true}).waitFor();
   await card.getByText('Nur Zustandsanzeige',{exact:true}).waitFor();assert.equal(await card.getByRole('button').count(),0);
   const tabs=context.pages().length;
   const mini=panel.locator('[data-ps-mini-brain]');if(!await mini.evaluate(el=>el.open))await mini.locator('summary').first().click();
   const cards=mini.locator('.brain-zone-device-index');await cards.waitFor();if(!await cards.evaluate(el=>el.open))await cards.locator('summary').first().click();
   const device=mini.locator('.brain-scoped-device').filter({hasText:'Testbeschattung'});await device.waitFor();if(!await device.evaluate(el=>el.open))await device.locator('summary').click();
   await device.getByRole('button',{name:'Gerät im Brain öffnen',exact:true}).click();
   await mini.locator('[data-brain-cover="'+coverEntity+'"]').getByText('Offen · 40 %').waitFor();
   await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
   await panel.getByRole('button',{name:'Geräte im Brain auswählen',exact:true}).click();
   const fullDevice=panel.locator('.brain-scoped-device').filter({hasText:'Testbeschattung'});await fullDevice.locator('summary').click();
   await fullDevice.getByRole('button',{name:'Gerät im Brain öffnen',exact:true}).click();
   const report=panel.locator('[data-brain-cover="'+coverEntity+'"]');await report.getByText('Offen · 40 %').waitFor();
   const old_state=stored[coverEntity],new_state={...old_state,state:'closing',attributes:{...old_state.attributes,current_position:25}};stored[coverEntity]=new_state;
   active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:coverEntity,old_state,new_state}}}));
   await report.getByText('Schließt · 25 %').waitFor();
   assert.equal(await panel.locator('[data-brain-key="cover.foreign"]').count(),0);assert.equal(context.pages().length,tabs);
   assert.equal(calls.filter(row=>row.type==='auth').length,1);assert(!calls.some(row=>realCommands.has(row.type)||row.type.includes('cover_command')));
   console.log(width+': actual App cover read-only Zone/Mini/Full with live reported position, no movement/new tab');await context.close();return;
  }
  if(fanDialog){
   assert(['full','mini','zone'].includes(fanDialog));
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();let local;
   if(fanDialog==='zone'){
    const zoneCard=panel.locator('ps-zone-action[data-ps-device-kind="fan"]');await zoneCard.getByRole('button',{name:'Einschalten prüfen',exact:true}).waitFor();
    await zoneCard.getByText('Lüfter',{exact:true}).waitFor();assert.equal(await zoneCard.locator('.ps-entity-glyph').getAttribute('data-ps-entity-glyph'),'fan');local=zoneCard.getByRole('button',{name:'Entitätsdetails: Testlüfter',exact:true});
   }else if(fanDialog==='mini'){
    const mini=panel.locator('[data-ps-mini-brain]');if(!await mini.evaluate(el=>el.open))await mini.locator('summary').first().click();
    const cards=mini.locator('.brain-zone-device-index');await cards.waitFor();if(!await cards.evaluate(el=>el.open))await cards.locator('summary').first().click();
    const card=mini.locator('.brain-scoped-device').filter({hasText:'Testlüfter'});await card.waitFor();if(!await card.evaluate(el=>el.open))await card.locator('summary').click();
    assert.equal(await mini.locator('.brain-region[data-brain-key="device:'+originalEntity+'"]').getAttribute('data-node-glyph'),'fan');
    local=card.getByRole('button',{name:'Details in PilotSuite: Testlüfter',exact:true});
   }else{
    await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
    await panel.getByRole('button',{name:'Geräte im Brain auswählen',exact:true}).click();
    assert.equal(await panel.locator('.brain-region[data-brain-key="device:'+originalEntity+'"]').getAttribute('data-node-glyph'),'fan');
    const card=panel.locator('.brain-scoped-device').filter({hasText:'Testlüfter'});await card.locator('summary').click();
    await card.getByRole('button',{name:'Gerät im Brain öffnen',exact:true}).click();
    local=panel.locator('.brain-map-actions').getByRole('button',{name:'Details in PilotSuite: Testlüfter',exact:true});
   }
   await local.waitFor();const before=calls.length,tabCount=context.pages().length;
   const previews=()=>calls.filter(row=>row.type==='pilotsuite_single_action/preview'&&row.entity===originalEntity),confirms=()=>calls.filter(row=>row.type==='pilotsuite_single_action/confirm'&&row.proof?.startsWith('fan-proof-'));
   await local.click();const dialog=panel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true});await dialog.waitFor();
   assert.equal(previews().length,0);assert.equal(confirms().length,0);assert.equal(context.pages().length,tabCount);
   assert.equal(calls.slice(before).filter(row=>row.type==='pilotsuite_single_action/workspace'&&row.anchor===anchor).length,1);
   assert.equal(await dialog.getByRole('button',{name:'Gerätesteuerung anzeigen',exact:true}).count(),0);
   const card=dialog.locator('ps-zone-action[data-ps-device-kind="fan"]'),on=card.getByRole('button',{name:'Einschalten prüfen',exact:true}),off=card.getByRole('button',{name:'Ausschalten prüfen',exact:true});
   await on.waitFor();assert.equal(previews().length,0);assert.equal(await off.count(),0);assert.equal(await card.getByRole('slider').count(),0);
   await on.click();const confirm=card.getByRole('button',{name:'Jetzt bestätigen',exact:true});await confirm.waitFor();
   assert.equal(previews().length,1);assert.equal(confirms().length,0);await confirm.click();
   await card.getByText('Ein · 55 % Drehzahl',{exact:true}).waitFor();await off.waitFor();assert.equal(fanAccepted,1);assert.equal(confirms().length,1);
   // A changed reported sample invalidates a prepared fan action before send.
   await off.click();await confirm.waitFor();const stale=await confirm.elementHandle();
   const old_state=stored[originalEntity],new_state={...old_state,last_updated:'2026-01-01T12:02:00.000Z',attributes:{...old_state.attributes,percentage:60}};
   stored[originalEntity]=new_state;active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:originalEntity,old_state,new_state}}}));
   await card.evaluate((el,id)=>new Promise((resolve,reject)=>{const end=Date.now()+2500;const poll=()=>el.ha.states[id]?.attributes?.percentage===60?resolve():Date.now()>end?reject(Error('new fan sample missing')):setTimeout(poll,10);poll();}),originalEntity);
   await stale.evaluate(el=>el.click());await card.getByText(/Zuordnung, Zustand oder Freigabe geändert/).waitFor();assert.equal(confirms().length,1);
   await card.getByRole('button',{name:'Zustand neu lesen',exact:true}).click();await card.getByText('Ein · 60 % Drehzahl',{exact:true}).waitFor();await off.waitFor();await off.click();await confirm.waitFor();assert.equal(previews().length,3);
   fanDenied=true;await confirm.click();await card.getByText(/Abgelehnt oder veraltet/).waitFor();assert.equal(fanAccepted,1);assert.equal(confirms().length,2);
   await card.getByRole('button',{name:'Zustand neu lesen',exact:true}).click();await card.getByText('Nur lesen.',{exact:true}).waitFor();assert.equal(await off.count(),0);
   await dialog.getByRole('button',{name:'Details schließen',exact:true}).click();await local.waitFor();
   assert(await local.evaluate(el=>el.getRootNode().activeElement===el),'return focuses current exact device opener even after card redraw');
   originalRevoked=true;await local.click();
   await panel.getByText('Diese Entität ist in der aktuellen Zone nicht bestätigt.',{exact:true}).waitFor();assert.equal(await dialog.count(),0);
   originalRevoked=false;fanDenied=false;fanAllowed=['set_percentage'];await local.click();await dialog.waitFor();
   assert.equal(await dialog.getByRole('button',{name:'Gerätesteuerung anzeigen',exact:true}).count(),0);await card.getByText('Nur lesen.',{exact:true}).waitFor();
   assert.equal(await card.getByRole('slider').count(),0);assert.equal(await off.count(),0);assert.equal(await on.count(),0);assert.equal(confirms().length,2);
   assert.equal(context.pages().length,tabCount);assert.equal(tokenExchanges,1);
   assert(!calls.some(row=>row.type==='call_service'||row.type==='pilotsuite_single_action/parameter'));
   console.log(width+': actual App '+fanDialog+' fan scoped inspect/preview/confirm, read-only reported speed, stale/denied/unsupported withheld, same tab');await context.close();return;
  }
  if(vacuumDialog){
   assert(['full','mini','zone'].includes(vacuumDialog));
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();let local;
   if(vacuumDialog==='zone')local=panel.locator('[data-ps-vacuum-card]').getByRole('button',{name:'Details in PilotSuite: Teststaubsauger',exact:true});
   else if(vacuumDialog==='mini'){
    const mini=panel.locator('[data-ps-mini-brain]');if(!await mini.evaluate(el=>el.open))await mini.locator('summary').first().click();
    const cards=mini.locator('.brain-zone-device-index');await cards.waitFor();if(!await cards.evaluate(el=>el.open))await cards.locator('summary').first().click();
    const card=mini.locator('.brain-scoped-device').filter({hasText:'Teststaubsauger'});await card.waitFor();if(!await card.evaluate(el=>el.open))await card.locator('summary').click();
    local=card.getByRole('button',{name:'Details in PilotSuite: Teststaubsauger',exact:true});
   }else{
    await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
    await panel.getByRole('button',{name:'Geräte im Brain auswählen',exact:true}).click();
    const card=panel.locator('.brain-scoped-device').filter({hasText:'Teststaubsauger'});await card.locator('summary').click();
    await card.getByRole('button',{name:'Gerät im Brain öffnen',exact:true}).click();
    local=panel.locator('.brain-map-actions').getByRole('button',{name:'Details in PilotSuite: Teststaubsauger',exact:true});
   }
   await local.waitFor();const before=calls.length,tabCount=context.pages().length;
   const writes=()=>calls.filter(row=>row.type==='pilotsuite_single_action/vacuum');
   await local.click();const dialog=panel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true});await dialog.waitFor();
   const card=dialog.locator('[data-ps-vacuum-card]'),start=card.getByRole('button',{name:'Reinigung starten',exact:true}),pause=card.getByRole('button',{name:'Pausieren',exact:true});
   await start.waitFor();assert.equal(writes().length,0);assert.equal(context.pages().length,tabCount);
   assert.equal(calls.slice(before).filter(row=>row.type==='pilotsuite_single_action/workspace'&&row.anchor===anchor).length,1);
   assert.equal(await card.getByRole('button',{name:'Zur Ladestation',exact:true}).count(),0,'unsupported action is not created');
   await start.click();const confirm=card.getByRole('button',{name:'Jetzt bestätigen',exact:true});await confirm.waitFor();assert.equal(writes().length,0);
   await confirm.click();await card.getByText('Reinigt',{exact:true}).waitFor();await pause.waitFor();
   assert.equal(writes().length,1);assert.equal(vacuumAccepted,1);assert.equal(writes()[0].expected_state,'docked');assert.equal(writes()[0].action,'start');
   // Capability changes on the state stream cancel the pending confirmation.
   await pause.click();await confirm.waitFor();const stale=await confirm.elementHandle();
   const old_state=stored[originalEntity],changed={...old_state,attributes:{...old_state.attributes,supported_features:5}};
   const report=(old_state,new_state)=>{stored[originalEntity]=new_state;active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:originalEntity,old_state,new_state}}}));};
   report(old_state,changed);await card.getByText('Gerätestatus geändert. Auftrag nicht ausgeführt.',{exact:true}).waitFor();
   assert.equal(await pause.count(),0);assert.equal(await confirm.count(),0);await stale.evaluate(el=>el.click());assert.equal(writes().length,1);
   report(changed,old_state);
   await panel.evaluate((el,id)=>new Promise((resolve,reject)=>{const end=Date.now()+2500;const poll=()=>el.ha.states[id]?.attributes?.supported_features===7?resolve():Date.now()>end?reject(Error('restored features missing')):setTimeout(poll,10);poll();}),originalEntity);
   assert.equal(await pause.count(),0,'capability recovery cannot resurrect the previously invalidated card');
   await dialog.getByRole('button',{name:'Details schließen',exact:true}).click();
   await panel.evaluate((el,id)=>new Promise((resolve,reject)=>{const end=Date.now()+2500;const poll=()=>el.ha.states[id]?.attributes?.supported_features===7?resolve():Date.now()>end?reject(Error('restored features missing')):setTimeout(poll,10);poll();}),originalEntity);
   await local.click();await dialog.waitFor();await pause.waitFor();await pause.click();await confirm.waitFor();
   originalRevoked=true;await confirm.click();await card.getByText('Status oder Zuordnung hat sich geändert. Es wurde nichts ausgeführt.',{exact:true}).waitFor();
   assert.equal(writes().length,2);assert.equal(writes()[1].expected_state,'cleaning');assert.equal(vacuumAccepted,1);assert.equal(await pause.count(),0);
   await dialog.getByRole('button',{name:'Details schließen',exact:true}).click();await local.click();
   await panel.getByText('Diese Entität ist in der aktuellen Zone nicht bestätigt.',{exact:true}).waitFor();assert.equal(await dialog.count(),0);
   // A valid shared/showable state is not itself a control grant. Missing or
   // unknown native actions remain read-only, even if the device node remains.
   originalRevoked=false;vacuumActions=[];await local.click();await dialog.waitFor();
   assert.match(await dialog.textContent(),/Nur lesen: Direkte Steuerung ist für diese Ansicht nicht bestätigt\./);assert.equal(await card.count(),0);
   await dialog.getByRole('button',{name:'Details schließen',exact:true}).click();vacuumActions=['start','turn_on'];await local.click();await dialog.waitFor();
   assert.match(await dialog.textContent(),/Nur lesen: Direkte Steuerung ist für diese Ansicht nicht bestätigt\./);assert.equal(await card.count(),0);
   await dialog.getByRole('button',{name:'Details schließen',exact:true}).click();
   assert.equal(writes().length,2);assert.equal(vacuumAccepted,1);assert.equal(context.pages().length,tabCount);assert.equal(tokenExchanges,1);
   assert(!calls.some(row=>realCommands.has(row.type)));
   console.log(width+': actual App '+vacuumDialog+' shared vacuum detail; exact enabled native action, capability stale cancelled, denied/unknown actions read-only, same tab');await context.close();return;
  }
  if(climateDialog){
   assert(['full','mini','zone'].includes(climateDialog));
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   let local;
   if(climateDialog==='zone')local=panel.locator('[data-ps-climate-card]').getByRole('button',{name:'Details in PilotSuite: Testthermostat',exact:true});
   else if(climateDialog==='mini'){
    const mini=panel.locator('[data-ps-mini-brain]');if(!await mini.evaluate(el=>el.open))await mini.locator('summary').first().click();
    const cards=mini.locator('.brain-zone-device-index');await cards.waitFor();if(!await cards.evaluate(el=>el.open))await cards.locator('summary').first().click();
    const card=mini.locator('.brain-scoped-device').filter({hasText:'Testthermostat'});await card.waitFor();if(!await card.evaluate(el=>el.open))await card.locator('summary').click();
    local=card.getByRole('button',{name:'Details in PilotSuite: Testthermostat',exact:true});
   }else{
    await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
    await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
    await panel.getByRole('button',{name:'Geräte im Brain auswählen',exact:true}).click();
    const card=panel.locator('.brain-scoped-device').filter({hasText:'Testthermostat'});await card.locator('summary').click();
    await card.getByRole('button',{name:'Gerät im Brain öffnen',exact:true}).click();
    local=panel.locator('.brain-map-actions').getByRole('button',{name:'Details in PilotSuite: Testthermostat',exact:true});
   }
   await local.waitFor();const before=calls.length,tabCount=context.pages().length;
   const temps=()=>calls.filter(row=>row.type==='pilotsuite_single_action/temperature'),writes=()=>temps().filter(row=>Object.hasOwn(row,'temperature'));
   await local.click();const dialog=panel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true});await dialog.waitFor();
   const card=dialog.locator('[data-ps-climate-card]'),open=card.getByRole('button',{name:'Solltemperatur ändern',exact:true});
   await open.waitFor();assert.equal(temps().length,0);assert.equal(context.pages().length,tabCount);
   assert.equal(calls.slice(before).filter(row=>row.type==='pilotsuite_single_action/workspace'&&row.anchor===anchor).length,1);
   const plus=card.getByRole('button',{name:'Solltemperatur erhöhen',exact:true}),minus=card.getByRole('button',{name:'Solltemperatur senken',exact:true});
   await plus.waitFor();assert.equal(await plus.isEnabled(),true);
   // One requested step cannot be inferred from a changed live value.
   climateSetpoint=22;await plus.click();await card.getByText('Solltemperatur nicht bestätigt. Kein Auftrag wiederholt.',{exact:true}).waitFor();
   assert.equal(writes().length,0);climateSetpoint=21;
   await plus.click();await card.getByText('Solltemperatur: 21,5 °C.',{exact:true}).waitFor();
   assert.equal(writes().length,1);assert.equal(writes()[0].temperature,21.5);assert.equal(writes()[0].step_direction,1);assert.equal(writes()[0].observed,'fixture-21');
   await minus.click();await card.getByText('Solltemperatur: 21 °C.',{exact:true}).waitFor();
   assert.equal(writes().length,2);assert.equal(writes()[1].temperature,21);assert.equal(writes()[1].step_direction,-1);assert.equal(writes()[1].observed,'fixture-21.5');
   const priorReads=temps().length;await open.click();const input=card.getByRole('spinbutton',{name:/Solltemperatur/}),submit=card.getByRole('button',{name:'Solltemperatur übernehmen',exact:true});
   await input.waitFor();assert.equal(await input.inputValue(),'21');assert.equal(temps().length,priorReads+1);assert.equal(writes().length,2);
   await input.fill('22');await submit.click();await card.getByText(/Solltemperatur: 22/).waitFor();
   assert.equal(climateAccepted,3);assert.equal(writes().length,3);assert.equal(writes()[2].observed,'fixture-21');assert.equal(writes()[2].temperature,22);
   // Native endpoint detects a changed setpoint. Never apply the stale draft.
   climateSetpoint=23;await input.fill('24');await submit.click();
   await card.getByText('Sollwert oder Modus wurde inzwischen geändert. Dein Entwurf wurde nicht übernommen.',{exact:true}).waitFor();
   assert.equal(climateAccepted,3);assert.equal(writes().length,4);
   await card.getByRole('button',{name:'Aktuellen Sollwert laden',exact:true}).click();await card.getByText('Aktueller Sollwert geladen. Der alte Entwurf wurde verworfen.',{exact:true}).waitFor();
   assert.equal(await input.inputValue(),'23');
   const staleButton=await submit.elementHandle();const old_state=stored[originalEntity],new_state={...old_state,attributes:{...old_state.attributes,restored:true}};
   stored[originalEntity]=new_state;active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:originalEntity,old_state,new_state}}}));
   await open.waitFor();assert.equal(await open.isDisabled(),true);assert.equal(await submit.count(),0);
   await staleButton.evaluate(el=>el.click());assert.equal(writes().length,4,'stale detached control sends nothing');
   await dialog.getByRole('button',{name:'Details schließen',exact:true}).click();assert.equal(await dialog.count(),0);
   stored[originalEntity]=old_state;active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:originalEntity,old_state:new_state,new_state:old_state}}}));
   await local.waitFor();originalRevoked=true;await local.click();await panel.getByText('Diese Entität ist in der aktuellen Zone nicht bestätigt.',{exact:true}).waitFor();
   assert.equal(await dialog.count(),0);assert.equal(writes().length,4);assert.equal(climateAccepted,3);assert.equal(context.pages().length,tabCount);
   // A restored/available display does not invent an unsupported range editor.
   originalRevoked=false;const range={...old_state,attributes:{...old_state.attributes,supported_features:2,target_temp_low:18,target_temp_high:25}};delete range.attributes.temperature;
   stored[originalEntity]=range;active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:originalEntity,old_state,new_state:range}}}));
   await panel.evaluate((el,id)=>new Promise((resolve,reject)=>{const end=Date.now()+2500;const poll=()=>el.ha.states[id]?.attributes?.supported_features===2?resolve():Date.now()>end?reject(Error('range sample missing')):setTimeout(poll,10);poll();}),originalEntity);
   const beforeRange=temps().length;await local.click();await dialog.waitFor();
   assert.match(await dialog.textContent(),/Nur lesen: Direkte Steuerung ist für diese Ansicht nicht bestätigt\./);
   assert.equal(await dialog.locator('[data-ps-climate-card]').count(),0);assert.equal(temps().length,beforeRange);
   await dialog.getByRole('button',{name:'Details schließen',exact:true}).click();
   assert.equal(tokenExchanges,1);assert(!calls.some(row=>realCommands.has(row.type)));
   console.log(width+': actual App '+climateDialog+' shared thermostat detail; exact deliberate native setpoint, stale rejected, restored/denied no control, same tab');await context.close();return;
  }
  if(cameraZone){
   const card=panel.locator('[data-ps-zone-camera-card="'+originalEntity+'"]'),still=card.locator('img');
   await card.waitFor();await card.scrollIntoViewIfNeeded();await still.waitFor();
   assert.deepEqual(await still.evaluate(img=>[img.naturalWidth,img.naturalHeight]),[32,24]);
   const receipt=card.locator('.ps-camera-detail [role=status]');assert.match(await receipt.textContent(),/Abruf im Browser: .*Aufnahmezeit unbekannt/);assert(!/2000/.test(await receipt.textContent()));const shown=await receipt.textContent();
   const snapshots=()=>cameraRequests.filter(url=>url.includes('/camera_proxy/')).length;
   const accesses=()=>calls.filter(row=>row.type.endsWith('/zone_camera_access')).length;
   assert.equal(snapshots(),1);assert.equal(accesses(),3);
   assert.equal(calls.filter(row=>row.type.endsWith('/workspace')&&row.include_device_scope).length,1);
   const src=await still.getAttribute('src');await card.getByRole('button',{name:'Standbild vergrößern'}).click();assert.equal(await still.getAttribute('src'),src);
   await card.getByRole('button',{name:'Standbild verkleinern'}).click();assert.equal(snapshots(),1);assert.equal(accesses(),3);assert.equal(await receipt.textContent(),shown);
   const emit=(type,data)=>{const id=subscriptions.get(type);assert.ok(id);active.send(JSON.stringify({id,type:'event',event:{data}}));};
   emit('entity_registry_updated',{action:'update',entity_id:'camera.foreign',changes:{labels:['elsewhere']}});await page.waitForTimeout(100);assert.equal(await still.count(),1);
   emit('entity_registry_updated',{action:'update',entity_id:originalEntity,changes:{name:'Renamed'}});
   emit('area_registry_updated',{action:'update',area_id:'elsewhere',changes:{name:'Old area name'}});await page.waitForTimeout(100);
   assert.equal(await still.count(),1);assert.equal(await still.getAttribute('src'),src);assert.equal(snapshots(),1);assert.equal(accesses(),3);
   originalRevoked=true;emit('entity_registry_updated',{action:'update',entity_id:originalEntity,changes:{labels:['office']}});await still.waitFor({state:'detached'});
   await card.getByRole('button',{name:'Standbild anzeigen'}).click();await card.getByText('Standbild nicht verfügbar.',{exact:true}).waitFor();assert.equal(snapshots(),1);
   originalRevoked=false;holdCameraAccess=true;await card.getByRole('button',{name:'Standbild anzeigen'}).click();
   for(let i=0;!releaseCameraAccess&&i<100;i++)await new Promise(r=>setTimeout(r,10));assert.ok(releaseCameraAccess);
   await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});releaseCameraAccess();
   await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});await page.waitForTimeout(150);assert.equal(snapshots(),1);assert.equal(await still.count(),0);
   // The Mini scope is removed when hidden, so the surrounding layout may shift.
   // Re-enter the actual camera card viewport before an explicit request; the
   // IntersectionObserver gate must not be bypassed by the fixture.
   await card.scrollIntoViewIfNeeded();
   cameraInvalidNext=true;await card.getByRole('button',{name:'Standbild anzeigen'}).click();
   await card.getByText('Standbild nicht verfügbar.',{exact:true}).waitFor();assert.equal(snapshots(),2);
   assert.equal(await still.count(),0);assert.equal(await card.locator('.ps-camera-detail').count(),0);
   await card.getByRole('button',{name:'Standbild anzeigen'}).click();await still.waitFor();assert.equal(snapshots(),3);
   assert.deepEqual(await still.evaluate(img=>[img.naturalWidth,img.naturalHeight]),[32,24]);
   // An unknown notice is not independent dependency evidence: fail closed.
   // HA registry update events expose old values; an unrelated prior
   // label/area cannot disprove a newly competing owner. The old picture
   // must retire, with no background validation/snapshot or automatic retry.
   const uncertainty=[
    ['entity_registry_updated',{action:'update',entity_id:'binary_sensor.foreign',changes:{labels:['elsewhere']}}],
    ['entity_registry_updated',{action:'update',entity_id:'sensor.renamed',old_entity_id:'binary_sensor.foreign',changes:{entity_id:'binary_sensor.foreign'}}],
    ['entity_registry_updated',{action:'update',entity_id:'binary_sensor.foreign',changes:{disabled_by:'user'}}],
    ['area_registry_updated',{action:'update',area_id:'elsewhere',changes:{labels:['elsewhere']}}],
    ['entity_registry_updated',{action:'create',entity_id:'binary_sensor.foreign'}],
    ['area_registry_updated',{action:'create',area_id:'elsewhere'}],
    ['entity_registry_updated',{action:'update',registry_id:'foreign-registry',changes:{name:'Old name'}}],
    ['entity_registry_updated',{action:'update',old_entity_id:'camera.foreign',changes:{name:'Old name'}}],
    ['entity_registry_updated',{action:'update'}],
   ];
   for(const [type,notice] of uncertainty){
    const before={access:accesses(),snapshots:snapshots()};emit(type,notice);await still.waitFor({state:'detached'});
    assert.deepEqual({access:accesses(),snapshots:snapshots()},before);
    await card.getByRole('button',{name:'Standbild anzeigen'}).click();await still.waitFor();assert.equal(snapshots(),before.snapshots+1);
    assert.equal(accesses(),before.access+3,'exact fresh current camera authorization only');
   }
   await panel.evaluate(el=>{el.hass={...el.ha,user:{...el.ha.user,is_admin:false}};});assert.equal(await still.count(),0);
   await page.waitForTimeout(100);assert.equal(subscriptions.has('entity_registry_updated'),false);
   assert(!calls.some(row=>realCommands.has(row.type)||row.type.endsWith('/zone_camera_stream')));assert.equal(context.pages().length,1);assert.deepEqual(brainOriginalVisits,[]);
   console.log(width+': actual App selected-zone automatic still, one shared device projection, expand reuses same image, denied/late/hidden/role clear, no stream');return;
  }
   if(cameraSemantic){
    assert(['mini','full'].includes(cameraSemantic));let scope=panel;
    if(cameraSemantic==='mini'){scope=panel.locator('[data-ps-mini-brain]');if(!await scope.evaluate(el=>el.open))await scope.locator('summary').first().click();}
    else{
     await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
     await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
    }
    const mini=cameraSemantic==='mini';
    assert(page===host&&[320,1280].includes(width),'exact owning camera semantic surface');
    const frame=host.mainFrame(),socket=active,actor=recoveryActor;
    assert(socket&&actor&&tokenExchanges===1&&authorizeRequests===1&&socketCount===1);
    const ownerCurrent=()=>active===socket&&recoveryActor===actor&&socketCount===1&&tokenExchanges===1&&authorizeRequests===1&&
     host.mainFrame()===frame&&context.pages().length===1;
    const ownerLive=()=>ownerCurrent()&&!originalRevoked;
    const device=scope.locator('.native-brain-markers button[data-brain-key="device:fixture-camera"]');
    const detail=scope.locator('.brain-deep-camera'),still=detail.getByRole('img',{name:'Standbild der Kamera',exact:true}),video=detail.locator('video');
    const pin=scope.locator('.native-brain-markers button[data-brain-key="'+originalEntity+'"]');
    const stream=()=>calls.filter(row=>row.type.endsWith('/zone_camera_stream')).length;
    const projections=()=>calls.filter(row=>row.type.endsWith('/workspace')&&row.include_device_scope).length;
    const topologies=()=>calls.filter(row=>row.type.endsWith('/brain_topology')).length;
    const cameraAccesses=()=>calls.filter(row=>row.type.endsWith('/zone_camera_access')).length;
    const business=()=>calls.filter(row=>!['subscribe_events','unsubscribe_events','ping'].includes(row.type));
    const cameraBeforeNotice=()=>({projection:projections(),topology:topologies(),access:cameraAccesses(),stream:stream(),requests:cameraRequests.length,business:business().length});
    const snapshotCount=()=>cameraLifecycle.requests.filter(r=>r.kind==='camera-snapshot').length;
    const sameBusiness=(before,expected,extraRequests)=>{
     const accesses=expected.filter(x=>x==='access').length,streams=expected.filter(x=>x==='stream').length;
     const after=cameraBeforeNotice();
     assert(cameraEpochBusiness(business().slice(before.business),expected,anchor,originalEntity),'exact camera access/stream scope and order');
     assert.deepEqual(after,{...before,access:before.access+accesses,stream:before.stream+streams,requests:before.requests+extraRequests,
      business:before.business+expected.length},'exact camera budget; no additional business, projection or topology');
    };
    const safeRow=({kind,method,bodyAbsent,frame:rowFrame,phase,routePhase,routeCount,responseCount,responseEvidence,terminalCount,terminal,terminalPhase,request})=>({
     kind,method:method==='GET'?'GET':'other-method',bodyAbsent,mainFrame:rowFrame===frame,phase,routePhase,routeCount,responseCount,terminalCount,terminal,terminalPhase,
     noRedirect:request.redirectedFrom()===null&&request.redirectedTo()===null,responseEvidence});
    cameraSnapshot=()=>{
     const ordinal=cameraLifecycle.epoch?.ordinal??0,rows=ordinal?cameraLifecycle.requests.filter(r=>r.epoch===ordinal):[];
     return {epoch:ordinal,count:Math.min(3,rows.length),complete:rows.length<=2,rows:rows.length<=2?rows.map(safeRow):[]};
    };
    cameraProbe=async()=>{
     const ordinal=cameraLifecycle.epoch?.ordinal??0,rows=ordinal?cameraLifecycle.requests.filter(r=>r.epoch===ordinal):[];
     if(rows.length<=2)await Promise.all(rows.map(cameraReadServerAddress));
    };
    function snapshotPermit(){
     assert(ownerLive()&&cameraLifecycle.snapshotIntent===null&&['idle','retiring'].includes(cameraLifecycle.phase),'exact deliberate still intent');
     const permit={frame,url:app.origin+'/api/camera_proxy/'+originalEntity,phase:cameraLifecycle.phase,current:ownerLive,row:null};
     cameraLifecycle.snapshotIntent=permit;return permit;
    }
    function finishSnapshot(permit){
     assert(cameraLifecycle.snapshotIntent===permit&&cameraEpochSnapshotReady(permit.row,permit)&&cameraGateway.faults===0,'exact one local still response');
     cameraLifecycle.snapshotIntent=null;
    }
    async function preview(action){
     const before=cameraBeforeNotice(),snapshots=snapshotCount(),permit=snapshotPermit();
     await action();await still.waitFor();
     assert.equal(await video.count(),0);
     assert.deepEqual(await still.evaluate(img=>[img.naturalWidth,img.naturalHeight]),[32,24]);
     finishSnapshot(permit);assert.equal(snapshotCount(),snapshots+1);
     sameBusiness(before,['access','access','access'],1);
     return await still.elementHandle();
    }
    async function bindingNow(){
     const binding=await panel.evaluateHandle(el=>({panel:el,doc:el.ownerDocument,ha:el.ha,connection:el.ha?.connection,actor:el.ha?.user?.id,
      anchor:el.anchor,room:el.room,nativeView:el.nativeView,seq:el.seq,navigation:el.brainNavigationReceipt}));
     const scopeHandle=await scope.elementHandle();
     assert(binding&&scopeHandle);return {binding,scopeHandle};
    }
    async function witness(stage,base,handles,path){
     assert(ownerLive(),'same current actor/socket/frame before physical observation');
     assert(await host.evaluate(cameraEpochView,{binding:base.binding,scope:base.scopeHandle,mini,actor,anchor,stage,path,...handles}),
      'exact current owner and physical camera view');
     assert(ownerLive(),'same current actor/socket/frame after physical observation');
    }
    async function oldVideosRetired(extra=null){
     const handles=cameraLifecycle.completed.map(epoch=>epoch.video);if(extra)handles.push(extra);
     assert(ownerCurrent()&&new Set(handles).size===handles.length);
     assert(await host.evaluate(videos=>videos.every(old=>old?.ownerDocument===document&&old.tagName==='VIDEO'&&
      old.isConnected===false&&old.getAttribute('src')===null),handles),'all exact old camera videos remain detached without source');
     assert(ownerCurrent());
    }
    // Admission and cutoff are bound to each original gesture. A native
    // physical GET is required every time; no arbitrary route or fallback.
    async function liveEpoch(ordinal,action,repeat=false){
     cameraFailureStage='epoch-admission';
     const before=cameraBeforeNotice(),snapshots=snapshotCount();
     assert(ownerLive()&&stream()===ordinal-1&&cameraLifecycle.streams===ordinal-1&&cameraLifecycle.completed.length===ordinal-1&&
      cameraLifecycle.phase==='idle'&&cameraLifecycle.epoch===null&&cameraLifecycle.intent===null&&cameraGateway.faults===0&&
      cameraGateway.completed===ordinal-1);
     await oldVideosRetired();const base=await bindingNow(),previewDetail=await detail.elementHandle(),
      previewPin=await pin.elementHandle(),previewStill=await still.elementHandle();
     assert(previewDetail&&previewPin&&previewStill);
     await witness('preview',base,{detail:previewDetail,marker:previewPin,still:previewStill});
     assert.deepEqual(cameraBeforeNotice(),before,'passive owner and old-video probes do not absorb any traffic');
     assert.equal(snapshotCount(),snapshots);
     const permit=snapshotPermit(),intent={ordinal,socket,frame,actor,current:ownerLive,permit};
     cameraLifecycle.intent=intent;
     cameraFailureCounters=()=>{
      const current=cameraBeforeNotice();
      return Object.fromEntries(['projection','topology','access','stream','requests','business'].map(key=>{
       const delta=current[key]-before[key];return [key,Number.isSafeInteger(delta)?Math.min(20,Math.max(-20,delta)):null];
      }));
     };
     cameraFailureStage='epoch-grant';
     await action();await video.waitFor({state:'attached'});
     const epoch=cameraLifecycle.epoch;
     assert(epoch?.ordinal===ordinal&&epoch.socket===socket&&epoch.frame===frame&&epoch.actor===actor&&epoch.hold&&
      cameraLifecycle.streams===ordinal&&stream()===ordinal&&cameraLifecycle.intent===null&&cameraLifecycle.phase==='authorized');
     const liveDetail=await detail.elementHandle(),livePin=await pin.elementHandle(),oldVideo=await video.elementHandle(),liveStill=await still.elementHandle();
     assert(liveDetail&&livePin&&oldVideo&&liveStill);
     const handles={detail:liveDetail,marker:livePin,video:oldVideo,still:liveStill};
     if(repeat){await livePin.press('+');assert.equal(stream(),ordinal);}
     cameraFailureStage='epoch-hold';
     const held=await epoch.hold;
     assert(held?.ok===true&&held===epoch.held,'exact physical gateway hold not observed before original deadline');
     cameraFailureStage='epoch-current';
     await witness('live',base,handles,epoch.path);await oldVideosRetired();
     assert.equal(snapshotCount(),snapshots+1);finishSnapshot(permit);
     sameBusiness(before,['access','access','access','stream'],1+cameraLifecycle.requests.filter(r=>r.epoch===ordinal).length);
     cameraFailureStage='epoch-seal';
     const bound=cameraEpochSeal(cameraLifecycle,cameraGateway,epoch,held);
     assert(cameraEpochLifetime(cameraLifecycle,cameraGateway,epoch)&&cameraGateway.held===1);
     cameraFailureStage='epoch-fence';
     assert.equal(await cameraGateway.command('fence',ordinal),true,'exact held/open producer fence ACK before deliberate retirement');
     await witness('live',base,handles,epoch.path);await oldVideosRetired();
     assert(cameraEpochLifetime(cameraLifecycle,cameraGateway,epoch)&&cameraGateway.phase==='fenced'&&cameraGateway.held===1);
     sameBusiness(before,['access','access','access','stream'],1+bound.length);
     assert.equal(snapshotCount(),snapshots+1);
     epoch.video=oldVideo;epoch.still=liveStill;epoch.base=base;epoch.handles=handles;
     return epoch;
    }
    async function releaseEpoch(epoch,postCheck){
     cameraFailureStage='epoch-retirement';
     assert(cameraLifecycle.epoch===epoch&&cameraLifecycle.phase==='retiring'&&cameraGateway.phase==='fenced'&&cameraGateway.held===1);
     const before=cameraBeforeNotice();
     await oldVideosRetired(epoch.video);await postCheck();
     assert.deepEqual(cameraBeforeNotice(),before,'retired proof does not absorb new traffic');
     assert(cameraEpochLifetime(cameraLifecycle,cameraGateway,epoch));
     cameraLifecycle.phase='retired';
     cameraFailureStage='epoch-release';
     const releaseStarted=performance.now();
     assert.equal(await cameraGateway.command('release',epoch.ordinal),true,'release only the exact old transport after actual old video retirement');
     cameraFailureStage='epoch-terminal';
     assert.equal(await cameraEpochTerminal(cameraLifecycle,cameraGateway,epoch,releaseStarted),true,'same sealed browser Request terminals within the existing release bound');
     await oldVideosRetired(epoch.video);await postCheck();
     assert.deepEqual(cameraBeforeNotice(),before,'no new traffic after release');
     assert(cameraEpochLifetime(cameraLifecycle,cameraGateway,epoch,true)&&cameraGateway.phase==='released'&&cameraGateway.completed===epoch.ordinal);
     cameraLifecycle.completed.push(epoch);cameraLifecycle.epoch=null;cameraLifecycle.phase='idle';
     assert(cameraLifecycle.completed.every(old=>cameraEpochLifetime(cameraLifecycle,cameraGateway,old,true)));
    }
    const emit=(type,data)=>{const id=subscriptions.get(type);assert.ok(id,'expected live camera registry watch');active.send(JSON.stringify({id,type:'event',event:{data}}));};
    const retry=scope.getByRole('button',{name:mini?'Zonenstruktur neu lesen':'Zone im Brain neu lesen',exact:true});
    const retiredScope=async(before,old=null)=>{
     await retry.waitFor();
     if(!mini)await scope.getByText('Zonenzuordnung nicht mehr bestätigt',{exact:true}).waitFor();
     assert.equal(await detail.count(),0);assert.equal(await device.count(),0);assert.equal(await pin.count(),0);
     if(old)assert.equal(await old.getAttribute('src'),null);
     assert.deepEqual(cameraBeforeNotice(),before,'retired selected projection never starts a camera/structure/business read');
    };
    const readScope=async()=>{
     const before=cameraBeforeNotice();
     assert(cameraLifecycle.phase==='idle'&&cameraLifecycle.epoch===null&&cameraGateway.faults===0);
     await oldVideosRetired();assert.deepEqual(cameraBeforeNotice(),before);
     await retry.click();await device.waitFor();
     assert.deepEqual(cameraBeforeNotice(),{...before,projection:before.projection+1,topology:before.topology+1,business:before.business+2},'one deliberate fresh device and topology projection, no camera read before selection');
     assert.deepEqual(business().slice(before.business).map(row=>[row.type,row.anchor]).sort(),[
      ['pilotsuite_single_action/brain_topology',anchor],['pilotsuite_single_action/workspace',anchor]]);
    };
    const reopenScope=async()=>{await readScope();await preview(()=>device.press('+'));};
    const returnToStill=async(epoch,action)=>{
     const before=cameraBeforeNotice(),oldStill=epoch.still;
     const newStill=await preview(action);assert(newStill);
     const newDetail=await detail.elementHandle(),newPin=await pin.elementHandle();
     const post=async()=>{
      await witness('preview',epoch.base,{detail:newDetail,marker:newPin,still:newStill});
      assert(await host.evaluate(({old,fresh})=>old?.ownerDocument===document&&!old.isConnected&&old!==fresh&&fresh?.isConnected===true,{old:oldStill,fresh:newStill}),
       'distinct new still, old still physically retired');
      sameBusiness(before,['access','access','access'],1);
     };
     await releaseEpoch(epoch,post);
    };
    await device.waitFor();await device.hover();assert.equal(cameraRequests.length,0);
    await preview(()=>device.press('+'));assert.equal(stream(),0);
    assert.match(await detail.locator('.ps-camera-detail [role=status]').textContent(),/Abruf im Browser: .*Aufnahmezeit unbekannt/);
    const first=await liveEpoch(1,()=>pin.press('+'),true);
    const beforeNotice=cameraBeforeNotice();
    // The duplicate '+' used the exact still-current old video and URL.
    // These notices retire the enclosing selected registry proof unchanged.
    emit('entity_registry_updated',{action:'update',entity_id:'camera.foreign',changes:{labels:['elsewhere']}});
    emit('area_registry_updated',{action:'update',area_id:'elsewhere',changes:{labels:['office']}});
    emit('entity_registry_updated',{action:'update',entity_id:originalEntity,changes:{name:'Renamed'}});
    await page.waitForTimeout(100);
    await retiredScope(beforeNotice,first.video);
    await releaseEpoch(first,()=>retiredScope(beforeNotice,first.video));
    await reopenScope();
    const second=await liveEpoch(2,()=>pin.press('+'));
    await returnToStill(second,()=>pin.press('-'));

    // Original focused trackpad gestures, with an exact third video handle.
    const resetBefore=cameraBeforeNotice();
    await scope.locator('.brain-camera [data-camera="reset"]').click();
    assert.deepEqual(cameraBeforeNotice(),resetBefore,'camera reset has no live or business read');
    const third=await liveEpoch(3,()=>pin.evaluate(el=>{el.focus();for(let i=0;i<5;i++)el.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey:true,deltaY:-50}));}));
    await returnToStill(third,()=>pin.evaluate(el=>{for(let i=0;i<5;i++)el.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey:true,deltaY:50}));}));
    assert.equal(stream(),3);

    // Original pending authorization retirement: no fourth grant, no still,
    // no physical token or snapshot permit for the held late reply.
    const heldStart=cameraBeforeNotice();
    holdCameraAccess=true;await pin.press('+');
    for(let i=0;!releaseCameraAccess&&i<100;i++)await new Promise(r=>setTimeout(r,10));assert.ok(releaseCameraAccess);
    sameBusiness(heldStart,['access'],0);
    const heldBefore=cameraBeforeNotice();emit('area_registry_updated',{action:'update',area_id:'office-area',changes:{labels:['office']}});
    await retiredScope(heldBefore);
    releaseCameraAccess();await page.waitForTimeout(150);
    assert.equal(stream(),3);assert.equal(await video.count(),0);
    assert.equal(subscriptions.has('entity_registry_updated'),false);
    await retiredScope(heldBefore);assert(cameraLifecycle.epoch===null&&cameraGateway.completed===3&&cameraGateway.faults===0);
    await reopenScope();

    const fourth=await liveEpoch(4,()=>pin.press('+'));
    const revokedBefore=cameraBeforeNotice();originalRevoked=true;
    emit('entity_registry_updated',{action:'update',entity_id:originalEntity,changes:{labels:['office']}});
    await video.waitFor({state:'detached'});assert.equal(await fourth.video.getAttribute('src'),null);assert.equal(await detail.locator('img').count(),0);
    await page.waitForTimeout(100);assert.equal(subscriptions.has('entity_registry_updated'),false);
    await retiredScope(revokedBefore,fourth.video);
    await releaseEpoch(fourth,()=>retiredScope(revokedBefore,fourth.video));originalRevoked=false;await reopenScope();

    const fifth=await liveEpoch(5,()=>pin.press('+'));
    const hiddenBefore=cameraBeforeNotice();
    await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
    assert.equal(await detail.locator('video,img').count(),0);
    await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
    await retiredScope(hiddenBefore,fifth.video);
    await releaseEpoch(fifth,()=>retiredScope(hiddenBefore,fifth.video));await readScope();

    // Original denied preview/retry and explicit re-open, no fake sixth grant.
    const deniedBefore=cameraBeforeNotice();originalRevoked=true;await device.press('+');
    await detail.getByText('Kameradetail derzeit nicht verfügbar.',{exact:true}).waitFor();
    await pin.press('+');assert.equal(stream(),5);assert.equal(await detail.locator('img,video').count(),0);
    sameBusiness(deniedBefore,['access'],0);
    originalRevoked=false;await preview(()=>detail.getByRole('button',{name:'Standbild erneut öffnen',exact:true}).click());
    const sixth=await liveEpoch(6,()=>pin.press('+'));
    const roleBefore=cameraBeforeNotice();
    await panel.evaluate(el=>{el.hass={...el.ha,user:{...el.ha.user,is_admin:false}};});
    const roleRetired=async()=>{
     assert.equal(await panel.locator('.ps-camera-detail video,.ps-camera-detail img').count(),0);
     assert.equal(await sixth.video.getAttribute('src'),null);assert.equal(stream(),6);
     assert.equal(await panel.evaluate(el=>el.ha?.user?.is_admin),false);
     assert.deepEqual(cameraBeforeNotice(),roleBefore,'role withdrawal never starts another read');
    };
    await roleRetired();await releaseEpoch(sixth,roleRetired);
    assert.equal(context.pages().length,1);assert.deepEqual(brainOriginalVisits,[]);assert(!calls.some(row=>realCommands.has(row.type)));
    assert.equal(snapshotCount(),13,'exact existing deliberate still budget over all six grants');
    const final=cameraBeforeNotice();
    await oldVideosRetired();assert.deepEqual(cameraBeforeNotice(),final);
    cameraFailureStage='epoch-final-lifetime';
    // Seal logical Request identities through cleanup and the independent
    // producer terminal audit (reported only after origin natural EOF).
    assert.equal(await closeCameraContext(),'closed','exact camera context closure');
    assert(cameraLifecycle.completed.length===6&&cameraLifecycle.streams===6&&cameraLifecycle.epoch===null&&
     cameraLifecycle.snapshotIntent===null&&cameraLifecycle.intent===null&&cameraLifecycle.notify===null&&
     cameraLifecycle.completed.every(old=>cameraEpochLifetime(cameraLifecycle,cameraGateway,old,true)));
    assert.deepEqual(cameraBeforeNotice(),final);assert(!calls.some(row=>realCommands.has(row.type)));
    cameraSuccessRows=cameraLifecycle.completed.map(epoch=>({epoch:epoch.ordinal,rows:epoch.rows.map(safeRow)}));
    cameraSuccessMode='six-native-held';
    cameraSuccessLine=width+': actual App '+cameraSemantic+' semantic camera zoom, retired selected projection, deliberate exact fresh read, late/revoked/role release; six isolated physical epochs held without response or forward';return;
   }
  if(cameraMini){
   const mini=panel.locator('[data-ps-mini-brain]');if(!await mini.evaluate(el=>el.open))await mini.locator('summary').first().click();
   await mini.getByRole('heading',{name:'Zonenkarte: Laborbüro',exact:true}).waitFor();
   const devices=mini.locator('.brain-zone-device-index');if(!await devices.evaluate(el=>el.open))await devices.locator('summary').first().click();
   const card=mini.locator('.brain-scoped-device').filter({hasText:'Testkamera'});await card.waitFor();if(!await card.evaluate(el=>el.open))await card.locator('summary').click();
   assert.equal(cameraRequests.length,0);assert(!calls.some(row=>/zone_camera_/.test(row.type)));
   await card.getByRole('button',{name:'Kamera in PilotSuite ansehen: Testkamera',exact:true}).click();
   const detail=mini.locator('.brain-deep-camera');await detail.getByRole('img',{name:'Standbild der Kamera',exact:true}).waitFor();
   assert.equal(calls.filter(row=>row.type.endsWith('/zone_camera_stream')).length,0);
   await detail.getByRole('button',{name:'In Kamera zoomen · Livebild',exact:true}).click();
   await detail.locator('video').waitFor({state:'attached'});assert.equal(calls.filter(row=>row.type.endsWith('/zone_camera_stream')).length,1);
   await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
   assert.equal(await detail.locator('video,img').count(),0);
   const beforeVisible=cameraRequests.length;
   await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
   assert.equal(await detail.count(),0,'hidden Mini must discard its old scoped graph');
   const priorReads=calls.filter(row=>row.type.endsWith('/workspace')&&row.include_device_scope).length;
   await mini.getByRole('button',{name:'Zonenstruktur neu lesen',exact:true}).click();
   await devices.waitFor();if(!await devices.evaluate(el=>el.open))await devices.locator('summary').first().click();
   await card.waitFor();if(!await card.evaluate(el=>el.open))await card.locator('summary').click();
   assert.equal(calls.filter(row=>row.type.endsWith('/workspace')&&row.include_device_scope).length,priorReads+1);
   assert.equal(await detail.locator('video,img').count(),0);assert.equal(cameraRequests.length,beforeVisible);
   await card.getByRole('button',{name:'Kamera in PilotSuite ansehen: Testkamera',exact:true}).click();
   await detail.getByRole('img',{name:'Standbild der Kamera',exact:true}).waitFor();
   await detail.getByRole('button',{name:'In Kamera zoomen · Livebild',exact:true}).click();
   await detail.locator('video').waitFor({state:'attached'});assert.equal(calls.filter(row=>row.type.endsWith('/zone_camera_stream')).length,2);
   await mini.locator('summary').first().click();await page.waitForFunction(()=>!document.querySelector('ps-zone-action')?.shadowRoot.querySelector('[data-ps-mini-brain]')?.querySelector('video'));
   assert.equal(await mini.locator('.ps-camera-detail img,.ps-camera-detail video').count(),0);
   assert.equal(context.pages().length,1);assert.deepEqual(brainOriginalVisits,[]);assert(!calls.some(row=>realCommands.has(row.type)));
   console.log(width+': actual App Mini camera still, deliberate local HLS setup, closing segment disposes media, no popup/command');await context.close();return;
  }
  if(sensorBinary){
   assert(['mini','full'].includes(sensorBinary));
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   const requests=()=>calls.filter(otherHistoryRead),check=async chart=>{
    await chart.waitFor();
    assert.deepEqual(await chart.locator('circle[data-state]').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('data-state'))),['on','off','unknown','unknown','on']);
    assert.equal(await chart.locator('path').count(),0);assert.ok(await chart.evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
   };
   const compact=panel.locator('[data-ps-sensor-compact="'+originalEntity+'"]');
   await compact.scrollIntoViewIfNeeded();await check(compact.locator('[data-ps-binary-timeline]'));assert.equal(requests().length,1);
   assert.equal(await panel.locator('[data-ps-sensor-compact="'+unreviewedBinary+'"]').count(),0);
   let scope=panel;
   if(sensorBinary==='full'){
    await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
    await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
   }else{
    scope=panel.locator('[data-ps-mini-brain]');if(!await scope.evaluate(el=>el.open))await scope.locator('summary').first().click();
   }
   const pin=scope.locator('.native-brain-markers button[data-brain-key="'+originalEntity+'"]');
   await pin.waitFor();const before=requests().length;await pin.press('+');
   const region=scope.getByRole('region',{name:'Verlauf: Testbewegung',exact:true});
   await check(region.locator('[data-ps-binary-timeline]'));assert.equal(requests().length,before+1);
   await pin.press('+');await page.waitForTimeout(500);assert.equal(requests().length,before+1);
   const detail=region.getByRole('button',{name:'Entitätsdetails: Testbewegung'});
   await detail.click();const dialog=panel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true});
   await dialog.getByText(originalEntity,{exact:true}).waitFor();assert.equal(requests().length,before+1);
   await dialog.getByRole('button',{name:'Details schließen',exact:true}).click();assert.ok(await detail.evaluate(el=>el.getRootNode().activeElement===el));
   await pin.press('-');await region.waitFor({state:'hidden'});
   originalRevoked=true;await pin.press('+');
   await region.getByText('Der aufgezeichnete Verlauf ist für diese Sensorzuordnung nicht bestätigt.',{exact:true}).waitFor();
   assert.equal(requests().length,before+1);assert.equal(await region.locator('svg').count(),0);
   await pin.press('-');originalRevoked=false;await pin.press('+');await check(region.locator('[data-ps-binary-timeline]'));
   const old_state=stored[originalEntity],new_state={...old_state,attributes:{...old_state.attributes,device_class:'door'}};
   stored[originalEntity]=new_state;active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:originalEntity,old_state,new_state}}}));
   await region.waitFor({state:'hidden'});assert.equal(await region.locator('svg').count(),0);
   assert.equal(requests().length,before+2);assert(requests().every(row=>row.entity_ids.length===1&&row.entity_ids[0]===originalEntity));
   assert(!calls.some(row=>realCommands.has(row.type)));assert.equal(context.pages().length,1);
   console.log(width+': actual App '+sensorBinary+' binary timeline observed on/off/unknown, same scope, one read per detail, stale/revoke closed');return;
  }
  if(sensorSemantic){
   assert(['mini','full'].includes(sensorSemantic));
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   let scope=panel;
   if(sensorSemantic==='full'){
    await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
    await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
   }else{
    scope=panel.locator('[data-ps-mini-brain]');
    if(!await scope.evaluate(el=>el.open))await scope.locator('summary').first().click();
   }
   const pin=scope.locator('.native-brain-markers button[data-brain-key="'+originalEntity+'"]');
   await pin.waitFor();
   const requests=()=>calls.filter(otherHistoryRead),before=requests().length;
   await pin.press('+');
   const region=scope.getByRole('region',{name:'Verlauf: Testtemperatur',exact:true});
   const image=region.getByRole('img',{name:'Testtemperatur · Verlauf der letzten 6 Stunden',exact:true});
   await image.waitFor();
   assert.equal(requests().length,before+1);
   assert.deepEqual(requests().at(-1).entity_ids,[originalEntity]);
   assert.equal(await image.locator('circle').count(),2);
   const detailButton=region.getByRole('button',{name:'Entitätsdetails: Testtemperatur',exact:true});
   const staleButton=await detailButton.elementHandle();
   const scopeReads=()=>calls.filter(row=>row.type==='pilotsuite_single_action/workspace'&&row.anchor===anchor).length;
   const beforeDetails=scopeReads(),tabs=context.pages().length;
   await detailButton.press('Enter');
   const dialog=panel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true});
   await dialog.getByText(originalEntity,{exact:true}).waitFor();
   await dialog.getByText('Aktueller Home-Assistant-Zustand: 21.5 °C',{exact:true}).waitFor();
   assert.equal(scopeReads(),beforeDetails+1,'only the existing fresh scoped membership read');
   assert.equal(requests().length,before+1);
   assert.equal(await region.locator('circle').count(),2);
   assert.equal(context.pages().length,tabs);
   await dialog.getByRole('button',{name:'Details schließen',exact:true}).click();
   await dialog.waitFor({state:'hidden'});
   assert.ok(await detailButton.evaluate(el=>el.getRootNode().activeElement===el));
   assert.equal(await region.locator('circle').count(),2);
   assert.equal(requests().length,before+1);
   originalRevoked=true;await detailButton.click();
   await panel.getByText('Diese Entität ist in der aktuellen Zone nicht bestätigt.',{exact:true}).waitFor();
   assert.equal(await dialog.count(),0);assert.equal(requests().length,before+1);
   originalRevoked=false;
   await pin.press('+');await page.waitForTimeout(500);
   assert.equal(requests().length,before+1);
   await pin.press('-');await region.waitFor({state:'hidden'});
   assert.equal(await scope.locator('.brain-quick-history svg').count(),0);
   const beforeStale=scopeReads();await staleButton.evaluate(el=>el.click());assert.equal(scopeReads(),beforeStale);
   assert.equal(await dialog.count(),0);
   await page.waitForTimeout(500);assert.equal(requests().length,before+1);
   // Deliberate trackpad gesture on the same focused sensor. Neither a
   // plain hover nor unrelated state maps request the other entities.
   await scope.locator('.brain-camera [data-camera="reset"]').click();
   await pin.evaluate(el=>{
    el.focus();
    for(let i=0;i<5;i++)el.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey:true,deltaY:-50}));
   });
   await image.waitFor();assert.equal(requests().length,before+2);
   holdSensorDetail=true;await detailButton.click();
   for(let i=0;!releaseSensorDetail&&i<100;i++)await new Promise(r=>setTimeout(r,10));
   assert.ok(releaseSensorDetail,'exact scoped entity check held');
   await pin.evaluate(el=>{for(let i=0;i<5;i++)el.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey:true,deltaY:50}));});
   await region.waitFor({state:'hidden'});assert.equal(await scope.locator('.brain-quick-history svg').count(),0);
   releaseSensorDetail();await page.waitForTimeout(500);
   assert.equal(await dialog.count(),0,'late membership response after zoom-out cannot open entity dialog');
   assert.equal(requests().length,before+2);assert.equal(context.pages().length,1);
   originalRevoked=true;await pin.press('+');
   await region.getByText('Der aufgezeichnete Verlauf ist für diese Sensorzuordnung nicht bestätigt.',{exact:true}).waitFor();
   assert.equal(await region.locator('svg').count(),0);assert.equal(requests().length,before+2);
   await pin.press('-');await region.waitFor({state:'hidden'});
   assert.ok(!calls.some(row=>realCommands.has(row.type)));
   console.log(width+': actual App '+sensorSemantic+' semantic sensor chart and same-tab scoped entity detail; focus return and stale/revoked/late denial; no duplicate history or commands');return;
  }
  if(modernBrainOriginal){
   assert.equal(await panel.evaluate(el=>el.ha.panelContract.legacy),false);
   await panel.getByRole('heading',{name:'Laborbüro',exact:true}).first().waitFor();
   await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
   await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
   if(sensorPinned){
    const pin=panel.locator('.native-brain-markers button[data-brain-key="'+originalEntity+'"]');
    const stage=panel.locator('.brain-figure');
    const shape=()=>stage.locator('.brain-objects g[transform]').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('transform')));
    const beforeShape=await shape();
    await (width<800?pin.tap():pin.press('Enter'));
    const pinned=panel.getByRole('region',{name:'Verlauf: Testtemperatur',exact:true});
    await pinned.getByRole('img',{name:'Testtemperatur · Verlauf der letzten 6 Stunden',exact:true}).waitFor();
    const grow=pinned.getByRole('button',{name:'Verlauf vergrößern',exact:true});
    const beforeGrow=calls.length;
    await grow.click();
    const shrink=pinned.getByRole('button',{name:'Verlauf verkleinern',exact:true});
    assert.equal(await shrink.getAttribute('aria-pressed'),'true');
    assert.equal(await pinned.evaluate(el=>el.hasAttribute('data-expanded')&&el.getBoundingClientRect().right<=innerWidth),true);
    assert.deepEqual(await shape(),beforeShape);
    assert.equal(calls.length,beforeGrow,'enlarging existing chart does not read');
    await shrink.click();
    assert.equal(await grow.getAttribute('aria-pressed'),'false');
    assert.equal(await pinned.evaluate(el=>el.hasAttribute('data-expanded')),false);
    assert.equal(calls.length,beforeGrow,'shrinking existing chart does not read');
    const close=pinned.getByRole('button',{name:'Verlauf schließen',exact:true});
    assert.ok((await close.boundingBox()).height>=44);
    const beforeClose=calls.length;
    await (width<800?close.tap():close.press('Enter'));
    await pinned.waitFor({state:'hidden'});
    assert(await pin.evaluate(el=>el.getRootNode().activeElement===el));
    assert.deepEqual(await shape(),beforeShape);
    await page.waitForTimeout(500);
    assert.equal(calls.length,beforeClose,'closing does not fetch again via restored pin focus');
    assert.ok(!calls.some(row=>realCommands.has(row.type)));
    console.log(width+': actual App enlarges/shrinks/closes pinned sensor history on same map with focus and no new read');
    return;
   }
   if(cameraOriginal||mediaOriginal){
    const pin=panel.locator('.brain-region[data-brain-key="'+(cameraOriginal?'device:fixture-camera':originalEntity)+'"]');
    assert.equal(await pin.getAttribute('data-node-glyph'),cameraOriginal?'camera':'media');
    assert.ok((await pin.evaluate(el=>getComputedStyle(el,':after').content)).includes(cameraOriginal?'📷':'🔊'));
    assert(!calls.some(row=>realCommands.has(row.type)||/camera_access|camera_proxy|stream|zone_media_command/.test(row.type)));
   }
   const deviceName=cameraOriginal?'Testkamera':vacuumOriginal?'Teststaubsauger':climateOriginal?'Testthermostat':mediaOriginal?'Testlautsprecher':null;
   const original=cameraOriginal?panel.locator('.brain-camera-original').getByRole('button',{name:'Kamera in Home Assistant öffnen: Testkamera',exact:true}):
    multiDevice?panel.locator('.native-brain-list').getByRole('button',{name:/^Original in Home Assistant öffnen \(neuer Tab\): .*Testlautsprecher$/}):
    deviceName?panel.locator('.brain-map-actions').getByRole('button',{name:'Original in Home Assistant öffnen (neuer Tab): '+deviceName,exact:true}):
    panel.locator('.native-brain-list').getByRole('button',{name:sensorOriginal?/^Original in Home Assistant öffnen \(neuer Tab\): .*Testtemperatur$/:/^Original in Home Assistant öffnen \(neuer Tab\): .*Testlicht$/});
   if(deviceName){
    await panel.getByRole('button',{name:'Geräte im Brain auswählen',exact:true}).click();
    await panel.locator('.brain-scoped-device summary').filter({hasText:deviceName}).click();
    if(!cameraOriginal){
     const card=panel.locator('.brain-scoped-device').filter({hasText:deviceName});
     await card.getByRole('button',{name:'Gerät im Brain öffnen',exact:true}).click();
     if(multiDevice){
      const list=panel.locator('.brain-index'),summary=list.locator('summary');
      const shortcut=panel.getByRole('button',{name:'2 Originalentitäten anzeigen',exact:true});
      await shortcut.waitFor();
      assert.equal(await panel.locator('.brain-device-original').count(),0);
      assert.ok((await shortcut.boundingBox()).height>=44);
      const before=calls.length;
      await shortcut.press('Enter');
      assert.ok(await summary.evaluate(el=>el.getRootNode().activeElement===el));
      await list.getByRole('button',{name:/^Original in Home Assistant öffnen \(neuer Tab\): .*Testlicht$/}).waitFor();
      assert.equal(calls.length,before,'opening the existing list needs no additional read');
      assert.deepEqual(brainOriginalVisits,[]);
     }else{
      await original.waitFor();
      assert.equal(await panel.locator('.native-brain-list').getByRole('button',{name:new RegExp('^Original in Home Assistant öffnen \\(neuer Tab\\): .*'+deviceName+'$')}).count(),0);
      assert.ok((await original.boundingBox()).height>=44);
     }
    }
   }else if(!await original.isVisible())await panel.locator('.brain-index summary').click();
   if(cameraOriginal){
    const card=panel.locator('.brain-scoped-device').filter({hasText:deviceName});
    const preview=card.getByRole('button',{name:'Kamera in PilotSuite ansehen: Testkamera',exact:true});
    await preview.waitFor();await preview.hover();assert.deepEqual(cameraRequests,[]);
    const read=()=>calls.filter(row=>row.type==='pilotsuite_single_action/zone_camera_access').length;
    const stream=()=>calls.filter(row=>row.type==='pilotsuite_single_action/zone_camera_stream').length;
    const images=()=>cameraRequests.filter(url=>url.includes('/api/camera_proxy/')).length;
    const tabs=context.pages().length;assert.equal(read(),0);assert.equal(stream(),0);
    assert.equal(await panel.evaluate((el,args)=>el.ha.openBrainOriginal({...args,isCurrent:()=>true}),{anchor,entity:originalEntity}),'unavailable');
    assert.equal(context.pages().length,tabs);assert.equal(read(),0);
    await preview.click();
    const detail=panel.locator('.brain-deep-camera');await detail.getByRole('img',{name:'Standbild der Kamera',exact:true}).waitFor();
    assert.equal(images(),1);assert.equal(stream(),0);assert.equal(read(),3);assert.equal(await detail.locator('video').count(),0);
    assert.equal(context.pages().length,tabs);assert.deepEqual(brainOriginalVisits,[]);
    const live=detail.getByRole('button',{name:'In Kamera zoomen · Livebild',exact:true});await live.waitFor();
    await live.click();await detail.getByRole('button',{name:'Zurück zum Standbild',exact:true}).waitFor();
    await detail.locator('video').waitFor({state:'attached'});
    assert.equal(stream(),1);assert.equal(images(),2);
    const source=await detail.locator('video').getAttribute('src');assert.equal(source,'/api/hls/'+'a'.repeat(64)+'/master_playlist.m3u8');
    await detail.getByRole('button',{name:'Zurück zum Standbild',exact:true}).click();
    assert.equal(await detail.locator('video').count(),0);
    await detail.getByRole('img',{name:'Standbild der Kamera',exact:true}).waitFor();assert.equal(images(),3);
    await panel.locator('.native-brain-crumbs').getByRole('button',{name:'Laborbüro',exact:true}).click();
    assert.equal(await panel.locator('.ps-camera-detail img,.ps-camera-detail video').count(),0);
    assert.equal(stream(),1);
    originalRevoked=true;
    await panel.getByRole('button',{name:'Geräte im Brain auswählen',exact:true}).click();
    const revokedCard=panel.locator('.brain-scoped-device').filter({hasText:deviceName});if(!await revokedCard.evaluate(el=>el.open))await revokedCard.locator('summary').click();
    await revokedCard.getByRole('button',{name:'Kamera in PilotSuite ansehen: Testkamera',exact:true}).click();
    await panel.getByText('Kameradetail derzeit nicht verfügbar.',{exact:true}).waitFor();
    assert.equal(await panel.locator('.ps-camera-detail img,.ps-camera-detail video').count(),0);assert.equal(images(),3);assert.equal(stream(),1);
    originalRevoked=false;cameraRevokeAfterSnapshot=true;
    await panel.getByRole('button',{name:'Standbild erneut öffnen',exact:true}).click();
    await panel.getByText('Kein Kamerabild verfügbar.',{exact:true}).waitFor();
    assert.equal(images(),4);assert.equal(stream(),1);assert.equal(await panel.locator('.ps-camera-detail img,.ps-camera-detail video').count(),0);
    assert.equal(await panel.getByRole('button',{name:'In Kamera zoomen · Livebild',exact:true}).isVisible(),false);
    originalRevoked=false;
    await page.evaluate(()=>{HTMLMediaElement.prototype.canPlayType=function(){return '';};});
    await panel.getByRole('button',{name:'Standbild erneut öffnen',exact:true}).click();
    await panel.getByText('Livebild in diesem Browser nicht verfügbar. Standbild bleibt nutzbar.',{exact:true}).waitFor();
    assert.equal(images(),5);assert.equal(stream(),1);assert.equal(await panel.locator('.ps-camera-detail img').count(),1);
    assert.equal(await panel.getByRole('button',{name:'In Kamera zoomen · Livebild',exact:true}).isVisible(),false);
    assert.equal(context.pages().length,tabs);assert.deepEqual(brainOriginalVisits,[]);
    assert(!calls.some(row=>realCommands.has(row.type)));
    assert.equal(tokenExchanges,1);
    console.log(width+': actual App local snapshot, deliberate scoped HLS setup, return/exit disposal, denied camera stays closed, no new tab or household command');
    await context.close();return;
   }
   assert.deepEqual(brainOriginalVisits,[]);
   if(!cameraOriginal){
    const detailsHost=multiDevice||!deviceName?panel.locator('.native-brain-list'):panel.locator('.brain-map-actions');
    const exactName=stored[originalEntity].attributes.friendly_name;
    const local=detailsHost.getByRole('button',{name:'Details in PilotSuite: '+exactName,exact:true});
    await local.waitFor();
    assert.ok((await local.boundingBox()).height>=44);
    const openTabs=context.pages().length,beforeDetails=calls.length;
    await local.click();
    const dialog=panel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true});
    await dialog.waitFor();
    await dialog.getByText(originalEntity,{exact:true}).waitFor();
    await dialog.getByText('Aktueller Home-Assistant-Zustand: '+stored[originalEntity].state+
     (stored[originalEntity].attributes.unit_of_measurement?' '+stored[originalEntity].attributes.unit_of_measurement:''),{exact:true}).waitFor();
    assert.ok((await dialog.boundingBox()).width<=width);
    assert.equal(context.pages().length,openTabs);
    assert.equal(calls.slice(beforeDetails).filter(row=>row.type==='pilotsuite_single_action/workspace'&&row.anchor===anchor).length,1);
    assert.equal(await dialog.getByRole('button',{name:'Gerätesteuerung anzeigen',exact:true}).count(),0);
    if(originalEntity===light)await dialog.locator('ps-zone-action[data-ps-device-kind=light]').waitFor();
    assert.deepEqual(calls.filter(row=>realCommands.has(row.type)||row.type==='pilotsuite_single_action/zone_media_command'),[]);
    if(mediaDialog){
     const card=dialog.locator('.ps-media-detail');await card.getByText('Wiedergabe · Testtitel · Quelle: Radio',{exact:true}).waitFor();
     assert.equal(await card.getByRole('slider',{name:'Lautstärke',exact:false}).inputValue(),'25');
     assert.equal(await card.getByRole('button',{name:'Pause',exact:true}).count(),1);
     assert.equal(calls.filter(row=>row.type==='pilotsuite_single_action/zone_media_command').length,0);
     assert.equal(context.pages().length,openTabs);
     assert.equal(calls.slice(beforeDetails).filter(row=>row.type==='pilotsuite_single_action/workspace'&&row.anchor===anchor).length,1);
     await card.getByRole('button',{name:'Pause',exact:true}).click();
     await dialog.getByText('Befehl gesendet.',{exact:true}).waitFor();
     assert.equal(calls.filter(row=>row.type==='pilotsuite_single_action/zone_media_command').length,1);
     const old_state=stored[originalEntity],new_state={...old_state,state:'paused',last_updated:'2026-01-01T12:01:00.000Z',
       attributes:{...old_state.attributes,volume_level:.39}};
     stored[originalEntity]=new_state;
     active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:originalEntity,old_state,new_state}}}));
     await card.getByText('Pausiert · Testtitel · Quelle: Radio',{exact:true}).waitFor();
     assert.equal(await card.getByRole('slider',{name:'Lautstärke',exact:false}).inputValue(),'39');
     assert.equal(await card.getByRole('button',{name:'Wiedergabe',exact:true}).count(),1);
     const unavailable={...new_state,state:'unavailable',last_updated:'2026-01-01T12:02:00.000Z'};
     stored[originalEntity]=unavailable;
     active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:originalEntity,old_state:new_state,new_state:unavailable}}}));
     await card.getByText('Medienstatus nicht verfügbar.',{exact:true}).waitFor();
     assert.equal(await card.getByRole('slider').count(),0);
    }
    await dialog.getByRole('button',{name:'Details schließen',exact:true}).click();
    assert.equal(await dialog.count(),0);
    assert(await local.evaluate(el=>el.getRootNode().activeElement===el));
    originalRevoked=true;await local.click();
    await panel.getByText('Diese Entität ist in der aktuellen Zone nicht bestätigt.',{exact:true}).waitFor();
    assert.equal(await dialog.count(),0);
    assert.equal(context.pages().length,openTabs);
    originalRevoked=false;
    if(mediaDialog){
     // The first exact projection is now simultaneously the media-card proof;
     // revoked scope was verified above and no second redundant read is needed.

     assert.equal(calls.filter(row=>row.type==='pilotsuite_single_action/zone_media_command').length,1);
     assert.equal(await dialog.count(),0);assert.equal(context.pages().length,openTabs);
     assert(!calls.some(row=>realCommands.has(row.type)||/camera_access|camera_proxy|stream/.test(row.type)));
     console.log(width+': same-panel verified media card, live state, exact explicit fixture command, no popup or open command, revoked membership denied');
     await context.close();return;
    }
    if(process.env.PILOTSUITE_TEST_MODERN_BRAIN_DETAILS_ONLY==='1'){
     console.log(width+': actual App same-panel verified entity snapshot, no popup or writes, exact focus return, revoked membership denied');
     await context.close();return;
    }
   }
   const pending=page.waitForEvent('popup');await original.click();
   const popup=await pending;
   await popup.getByRole('heading',{name:'Isoliertes Originalgerät',exact:true}).waitFor({timeout:8000});
   assert.deepEqual(brainOriginalVisits,[{method:'GET',url:app.origin+'/?more-info-entity-id='+originalEntity+'&more-info-view=info'}]);
   await popup.close();
   assert(await original.evaluate(el=>el.getRootNode().activeElement===el));
   originalRevoked=true;
   await original.click();
   await panel.getByText('Dieses Original ist in der aktuellen Zone nicht bestätigt.',{exact:true}).waitFor();
   assert.equal(brainOriginalVisits.length,1);
   assert.deepEqual(calls.filter(row=>realCommands.has(row.type)||row.type==='pilotsuite_single_action/zone_media_command'),[]);
   await panel.getByText(deviceName?'Gerätekarte: '+deviceName:'Zonenkarte: Laborbüro',{exact:true}).waitFor();
   console.log(width+': actual modern App opens exact same-origin Brain original, retains zone/focus, denies revoked scope, no commands');
   if(cameraOriginal){
    assert(!calls.some(row=>/camera_access|camera_proxy|stream/.test(row.type)));
    assert.deepEqual(cameraRequests,[]);
   }
   await context.close();
   return;
  }
  if(startupPaths){
   const reads=()=>calls.filter(row=>row.type==='pilotsuite_single_action/brain_runs');
   assert.equal(await panel.evaluate(el=>el.ha.panelContract.legacy),false);
   const heading=panel.getByRole('heading',{name:'Laborbüro',exact:true}).first();
   await heading.waitFor();
   const initialMini=panel.locator('[data-ps-mini-brain]');
   await initialMini.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
   const initialCue=initialMini.locator('.brain-active-path-cue');
   if(startupPaths!=='idle'){
    await initialCue.getByText('1 belegter, laufender Pfad · Zur Pfadliste',{exact:true}).waitFor();
    assert.equal(await initialMini.locator('.brain-active-path-row').count(),1);
    assert.equal(await initialMini.locator('.brain-active-path-list').getByText(/Nur aktivierte Regel/).count(),0);
   }else{
    await initialMini.getByText('Kein aktueller Live-Stand verfügbar.',{exact:true}).waitFor();
    assert.equal(await initialCue.isVisible(),false);
    assert.equal(await initialMini.locator('.brain-active-path-row').count(),0);
   }
   assert.deepEqual(reads().map(row=>row.anchor),[anchor]);
   await page.clock.install();
   await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
   await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
   const full=panel.locator('.brain-panel[data-brain-layout="primary"]');
   const cue=full.locator('.brain-active-path-cue'),map=full.locator('.brain-figure');
   if(startupPaths==='stale'){
    for(let i=0;!releaseStartup&&i<50;i++)await new Promise(r=>setTimeout(r,10));
    assert.ok(releaseStartup);
    await panel.getByRole('button',{name:'Zone bedienen',exact:true}).click();
    await heading.waitFor();
    releaseStartup();
    await page.clock.runFor(2000);
    assert.equal(await cue.count(),0);
   }else if(startupPaths==='idle'){
    await panel.getByText('Kein aktueller Live-Stand verfügbar.',{exact:true}).waitFor();
    assert.equal(await map.getAttribute('data-active-light-paths'),null);
    assert.equal(await cue.isVisible(),false);
   }else{
    await cue.getByText('1 belegter, laufender Pfad · Zur Pfadliste',{exact:true}).waitFor();
    await panel.getByText('Aktive Pfade beim Öffnen geprüft',{exact:true}).waitFor();
    assert.equal(await panel.locator('.brain-active-path-list').getByText(/Nur aktivierte Regel/).count(),0);
    await page.clock.runFor(16000);
    await panel.getByText('Momentaufnahme abgelaufen · Regelspuren lesen',{exact:true}).waitFor();
    assert.equal(await cue.isVisible(),false);
   }
   assert.deepEqual(reads().map(row=>row.anchor),startupPaths==='stale'?[anchor,anchor,anchor]:[anchor,anchor]);
   assert.equal(await full.getByText(/Neu bestätigt:|Letzter bestätigter Lauf:/).count(),0);
   assert.deepEqual(calls.filter(row=>realCommands.has(row.type)),[]);
   // The reviewed shared registry hub is required for scope withdrawal in
   // the selected Mini/Full view. Replay physical IDs, not just the fixture's
   // per-event Map (which would conceal overlapping duplicate subscriptions).
   const registeredEvents=['area_registry_updated','device_registry_updated','entity_registry_updated','label_registry_updated','state_changed'];
   const checkSubscriptions=expected=>{
    console.log(width+': raw startup subscription operations '+JSON.stringify(calls.filter(row=>['subscribe_events','unsubscribe_events'].includes(row.type)).map(row=>row.type==='subscribe_events'?['subscribe',row.id,row.event_type]:['unsubscribe',row.id,row.subscription])));
    const activeById=new Map(),trace=[];
    for(const row of calls){
     if(row.type==='subscribe_events'){
      trace.push(['subscribe',row.id,row.event_type]);
      assert(registeredEvents.includes(row.event_type),'unexpected event subscription');
      assert(!activeById.has(row.id),'reused active subscription ID');
      assert(![...activeById.values()].includes(row.event_type),'overlapping subscription '+row.event_type);
      activeById.set(row.id,row.event_type);
     }else if(row.type==='unsubscribe_events'){
      trace.push(['unsubscribe',row.subscription,activeById.get(row.subscription)]);
      assert(activeById.has(row.subscription),'unknown unsubscribe');activeById.delete(row.subscription);
     }
    }
    console.log(width+': startup subscription trace '+JSON.stringify(trace));
    assert.deepEqual([...activeById.values()].sort(),expected);
    assert.deepEqual([...subscriptions.keys()].sort(),expected);
    assert.equal(calls.filter(row=>row.type==='subscribe_events'&&row.event_type==='state_changed').length,1);
   };
   checkSubscriptions(registeredEvents);
   const beforeLeave=reads().length;
   await page.evaluate(()=>location.hash='#ps-native-settings');
   await panel.getByRole('heading',{name:'Einstellungen',exact:true}).first().waitFor();
   await page.clock.runFor(250);
   checkSubscriptions(['state_changed']);
   assert.equal(reads().length,beforeLeave);
   assert.equal(calls.filter(row=>row.type==='auth').length,1);
   assert.equal(context.pages().length,1);
   assert.deepEqual(calls.filter(row=>realCommands.has(row.type)),[]);
   console.log(width+': actual App selected-zone automatic shared Mini plus Full startup with '+startupPaths+'; one shared registry watch, retired on leave; no untargeted reads or writes');
   return;
  }
  if(brainControl){
   const heading=panel.getByRole('heading',{name:'Laborbüro',exact:true}).first();
   await heading.waitFor();
   pathMark('selected-zone-heading-before-full-click');
   if(pathCue&&pathTransport){
    const mini=panel.locator('[data-ps-mini-brain]');
    assert.equal(await panel.evaluate(el=>el.ha?.panelContract?.legacy),false,'modern contract before Mini receipt');
    await mini.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
    await mini.locator('.brain-active-path-cue').getByText('1 belegter, laufender Pfad · Zur Pfadliste',{exact:true}).waitFor();
    assert.deepEqual(calls.filter(row=>row.type==='pilotsuite_single_action/brain_runs').map(row=>row.anchor),[anchor],'exactly one settled automatic Mini snapshot before Full click');
    pathMark('mini-startup-one-settled');
   }
   await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
   pathMark('full-click-returned');
   await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
   pathMark('full-zone-heading');
   if(brainDevices){
    const pin=id=>panel.locator('.brain-region[data-brain-key="'+id+'"]');
    const glyph=async(id,kind,icon)=>{
     assert.equal(await pin(id).getAttribute('data-node-glyph'),kind);
     assert.ok((await pin(id).evaluate(el=>getComputedStyle(el,':after').content)).includes(icon));
    };
    await glyph(light,'light','💡');await glyph('device:'+socketId,'outlet','🔌');
    // For this bounded, confirmed zone the whole map is the default. CI
    // also adds a fourth light; the outlet must still be immediately visible.
    const map=panel.locator('.brain-figure'),next=panel.getByRole('button',{name:'Weitere Geräte',exact:true});
    const previous=panel.getByRole('button',{name:'Vorige Geräte',exact:true});
    assert.equal(await map.getAttribute('data-brain-complete-map'),'');
    assert.equal(await pin(socketId).count(),1);
    await glyph(socketId,'outlet','🔌');
    assert.equal(await pin(socketId).getAttribute('data-switch-state'),'on');
    assert.equal(await next.count(),0);
    assert.equal(await previous.count(),0);
    // The existing compact option remains a real, distinct paged view.
    if(sceneCapture){
     await panel.getByRole('button',{name:'Kompakten Ausschnitt anzeigen',exact:true}).click();
     assert.equal(await map.getAttribute('data-brain-complete-map'),null);
     assert.equal(await pin(socketId).count(),0);
     await next.click();
     await glyph(socketId,'outlet','🔌');
     assert.equal(await pin(socketId).getAttribute('data-switch-state'),'on');
     await previous.click();await glyph(light,'light','💡');
     await panel.getByRole('button',{name:'Alle zugeordneten Kartenpunkte anzeigen',exact:true}).click();
     assert.equal(await map.getAttribute('data-brain-complete-map'),'');
     assert.equal(await pin(socketId).count(),1);
     await glyph(socketId,'outlet','🔌');await glyph(light,'light','💡');
     assert.equal(await next.count(),0);assert.equal(await previous.count(),0);
    }
    assert.deepEqual(calls.filter(row=>realCommands.has(row.type)),[]);
   }
   if(process.env.PILOTSUITE_TEST_SEMANTIC_WHEEL==='1'){
    const stage=panel.locator('.brain-figure'),crumbs=panel.getByRole('navigation',{name:'Brain-Zoomstufe'});
    const overview=crumbs.getByRole('button',{name:'Gesamtübersicht',exact:true});
    const zoneTitle=panel.getByText('Zonenkarte: Laborbüro',{exact:true});
    const deviceTitle=panel.getByText('Gerätekarte: Testlicht',{exact:true});
    const overviewTitle=panel.getByText('Karte aller Habituszonen',{exact:true});
    const geometry=()=>stage.locator('.brain-objects').evaluate(root=>[...root.querySelectorAll('path.brain-cortex,g[transform],circle[r]')]
      .map(row=>row.getAttribute('d')??row.getAttribute('transform')??row.getAttribute('r')));
    const wheel=(target,dy)=>target.evaluate((el,dy)=>el.dispatchEvent(new WheelEvent('wheel',{
     deltaY:dy,ctrlKey:true,bubbles:true,cancelable:true
    })),dy);
    await overview.press('Enter');await overviewTitle.waitFor();
    await stage.focus();
    const beforeBlank=calls.length,blankGeometry=await geometry();
    for(let i=0;i<5;i++)assert.equal(await wheel(stage,-18),false);
    assert.notDeepEqual(await geometry(),blankGeometry);
    await overviewTitle.waitFor();
    assert.equal(calls.length,beforeBlank,'empty-map wheel never selects a zone');
    await panel.getByRole('button',{name:'Ansicht zurücksetzen',exact:true}).click();
    const zonePin=stage.locator('[data-brain-key="'+anchor+'"]');
    const reset=panel.getByRole('button',{name:'Ansicht zurücksetzen',exact:true});
    const gesture=(target,type,scale)=>target.evaluate((el,{type,scale})=>{
     const event=new Event(type,{bubbles:true,cancelable:true});
     Object.defineProperty(event,'scale',{value:scale});
     return el.dispatchEvent(event);
    },{type,scale});
    const initial=await geometry(),beforeRapid=calls.length;
    await zonePin.focus();
    for(let i=0;i<8;i++){
     assert.equal(await wheel(zonePin,-14),false);
     assert.equal(await wheel(zonePin,14),false);
    }
    await overviewTitle.waitFor();
    assert.equal(calls.length,beforeRapid);
    assert(await zonePin.evaluate(el=>el.getRootNode().activeElement===el));
    const normalize=arr=>arr.map(x=>typeof x==='string'?x.replace(/-?\d+(?:\.\d+)?/g,m=>Number(m).toFixed(5)):x);
    assert.deepEqual(normalize(await geometry()),normalize(initial));
    assert.equal(await gesture(zonePin,'gesturestart',1),false);
    await reset.focus();
    assert.equal(await gesture(zonePin,'gesturechange',1.14),true);
    assert.equal(await gesture(reset,'gestureend',1.14),true,'camera control is outside the stage');
    assert(await reset.evaluate(el=>el.getRootNode().activeElement===el));
    assert.equal(await wheel(zonePin,-12),true,'wheel over zone ignores zoom when focus is on separate control');
    await zonePin.focus();
    await stage.focus();
    assert.equal(await wheel(stage,-12),false);
    assert.notDeepEqual(normalize(await geometry()),normalize(initial),'next pinch must still update camera after the gesture ended outside the map');
    await overviewTitle.waitFor();
    assert.equal(calls.length,beforeRapid);
    await reset.click();
    await zonePin.focus();
    assert.equal(await wheel(zonePin,-12),false);
    await overviewTitle.waitFor();
    assert.equal(await wheel(zonePin,-12),false);
    await zoneTitle.waitFor();
    assert(calls.some(row=>row.type==='pilotsuite_single_action/brain_topology'&&row.anchor===anchor));
    // Keep an ordinary lamp focused while zooming; this must not open original
    // HA details or invoke the lamp. The dedicated device marker is allowed.
    const lightPin=stage.locator('[data-brain-key="'+light+'"]');
    if(await lightPin.isVisible()){
     await panel.getByRole('button',{name:'Ansicht zurücksetzen',exact:true}).click();
     await lightPin.focus();
     for(let i=0;i<4;i++)assert.equal(await wheel(lightPin,-18),false);
     await zoneTitle.waitFor();
    }
    await panel.getByRole('button',{name:'Ansicht zurücksetzen',exact:true}).click();
    const device=stage.locator('[data-node-type="device"][data-brain-key="device:'+light+'"]');
    await device.focus();
    const beforeDevice=calls.length;
    if(width>=800){
     const gesture=(target,type,scale)=>target.evaluate((el,{type,scale})=>{
      const event=new Event(type,{bubbles:true,cancelable:true});
      Object.defineProperty(event,'scale',{value:scale});
      return el.dispatchEvent(event);
     },{type,scale});
     assert.equal(await gesture(device,'gesturestart',1),false);
     assert.equal(await gesture(device,'gesturechange',1.155),false);
     await zoneTitle.waitFor();
     assert.equal(await gesture(device,'gesturechange',1.335),false);
     await deviceTitle.waitFor();
     assert.equal(await gesture(stage,'gestureend',1.335),false);
    }else{
     assert.equal(await wheel(device,-12),false);
     await zoneTitle.waitFor();
     assert.equal(await wheel(device,-12),false);
     await deviceTitle.waitFor();
    }
    await panel.getByRole('button',{name:'Einschalten',exact:true}).waitFor();
    const deviceGeometry=await geometry();
    await stage.focus();
    for(let i=0;i<6&&await deviceTitle.isVisible();i++)assert.equal(await wheel(stage,12),false);
    await zoneTitle.waitFor();
    for(let i=0;i<10&&await zoneTitle.isVisible();i++)assert.equal(await wheel(stage,12),false);
    await overviewTitle.waitFor();
    assert.notDeepEqual(await geometry(),deviceGeometry);
    assert(calls.slice(beforeDevice).every(row=>['pilotsuite_single_action/inspect'].includes(row.type)));
    assert.deepEqual(calls.filter(row=>realCommands.has(row.type)||row.type==='pilotsuite_single_action/brain_runs'),[]);
    assert.deepEqual(brainOriginalVisits,[]);
    console.log(width+': actual App zooms deliberate focused zone and device, pinches back twice, no accidental reads on empty map or actions');
    return;
   }
   if(brainForward){
    const sameZone=panel.getByText('Zonenkarte: Laborbüro',{exact:true});
    const origin=await page.evaluate(()=>location.hash);
    assert.equal(origin,'#ps-native-brain');
    await page.goBack();
    await heading.waitFor();
    assert.equal(await page.evaluate(()=>location.hash),'#ps-native-zones');
    await page.goForward();
    await sameZone.waitFor();
    assert.equal(await page.evaluate(()=>history.state?.psNativeSensor?.anchor),anchor);
    assert.equal(calls.filter(row=>row.type==='auth').length,1);
    assert.ok(!calls.some(row=>realCommands.has(row.type)||row.type==='pilotsuite_single_action/brain_runs'));
    console.log(width+': actual App Brain Browser Back/Forward restores exact zone without trace or command');
    return;
   }
   if(pathCue&&pathTransport){
    assert.equal(await panel.evaluate(el=>el.ha?.panelContract?.legacy),false,'pathTransport fixture must use the modern native contract');
    const live=panel.getByRole('button',{name:'Live beobachten',exact:true});
    const scans=()=>calls.filter(row=>row.type==='pilotsuite_single_action/brain_runs');
    const exactScans=n=>assert.deepEqual(scans().map(row=>row.anchor),Array(n).fill(anchor));
    const full=panel.locator('.brain-panel[data-brain-layout="primary"]');
    await full.locator('.brain-active-path-cue').getByText('1 belegter, laufender Pfad · Zur Pfadliste',{exact:true}).waitFor();
    await full.getByText('Aktive Pfade beim Öffnen geprüft',{exact:true}).waitFor();
    exactScans(2);
    pathMark('full-startup-two-settled');
    let awaitSocket=0;
    while(!active&&awaitSocket++<50)await new Promise(resolve=>setTimeout(resolve,10));
    assert.ok(active);
    await page.clock.install();
    const report=async(entity,new_state)=>{
      const old_state=stored[entity];stored[entity]=new_state;
      active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:entity,old_state,new_state}}}));
      await panel.evaluate((el,[id,context])=>new Promise((resolve,reject)=>{
        const until=Date.now()+2500;
        const check=()=>el.ha.states[id]?.context?.id===context?resolve():
          Date.now()>until?reject(Error('mock sample not received')):setTimeout(check,10);
        check();
      }),[entity,new_state.context.id]);
    };
    pathMark('before-explicit-live');
    exactScans(2);
    await page.clock.runFor(4500);exactScans(2);
    pathMark('passive-still-two');
    pathMark('explicit-live-click');
    await live.click();
    await panel.getByText('Keine bestätigte Regelspur in den letzten 15 Minuten.',{exact:true}).waitFor();
    exactScans(3);
    await report(anchor,{...stored[anchor],state:'on',context:{id:'raw-presence'}});
    await page.clock.runFor(4500);exactScans(3);
    await report(timerId,{...stored[timerId],context:{id:'next-timer'}});
    await page.clock.runFor(1500);
    for(let i=0;scans().length<4&&i<50;i++)await new Promise(resolve=>setTimeout(resolve,10));
    exactScans(4);
    await report(timerId,{...stored[timerId]});
    await page.clock.runFor(4500);exactScans(4);
    const menu=page.locator('.ps-menu-toggle'),wiki=page.getByRole('navigation',{name:'Wiki und API',exact:true}).getByRole('link',{name:'Dokumentation',exact:true});
    if(!await wiki.isVisible()&&await menu.isVisible())await menu.click();
    await wiki.click();await page.getByRole('dialog',{name:'Dokumentation',exact:true}).waitFor();
    await report(timerId,{...stored[timerId],context:{id:'hidden-timer'}});
    await page.clock.runFor(4500);exactScans(4);
    assert.equal(calls.filter(row=>row.type==='auth').length,1);
    assert.deepEqual([...subscriptions.keys()],['state_changed']);
    assert(!calls.some(row=>realCommands.has(row.type)));
    await active.close();
    await page.clock.runFor(4500);exactScans(4);
    console.log(width+': actual App modern timer-only trace wake: exact Mini+Full startup 2, passive 2, explicit Live 3, no raw sensor/duplicate/utility/disconnect reads, exactly one scoped timer refresh 4');
    return;
   }
   if(pathCue){
    const map=panel.locator('.brain-figure'),cue=panel.locator('.brain-active-path-cue');
    await cue.waitFor({state:'hidden'});
    const reads=()=>calls.filter(row=>row.type==='pilotsuite_single_action/brain_runs').length;
    assert.equal(reads(),0);
    await panel.getByRole('button',{name:'Regelspuren lesen',exact:true}).click();
    await cue.getByText('1 belegter, laufender Pfad · Zur Pfadliste',{exact:true}).waitFor();
    assert(await cue.evaluate(el=>Boolean(el.compareDocumentPosition(el.getRootNode().querySelector('.brain-figure'))&
      Node.DOCUMENT_POSITION_FOLLOWING)));
    const geometry=await map.locator('svg').getAttribute('viewBox');
    await cue.press('Enter');
    const heading=panel.getByRole('heading',{name:'Belegte, laufende Pfade',exact:true});
    assert(await heading.evaluate(el=>el.getRootNode().activeElement===el));
    assert.equal(reads(),1);
    const old_state=stored[light],new_state={...old_state,state:'off',context:{id:'different-marker'}};
    stored[light]=new_state;
    active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',
      event:{data:{entity_id:light,old_state,new_state}}}));
    await cue.waitFor({state:'hidden'});
    assert.equal(await map.locator('svg').getAttribute('viewBox'),geometry);
    assert.equal(reads(),1);
    assert.deepEqual(calls.filter(row=>realCommands.has(row.type)),[]);
    console.log(width+': actual App path cue exposes only accepted evidence and disappears without polling after state invalidation');
    return;
   }
   if(ruleConfig){
    await panel.getByRole('button',{name:'Regeln dieser Zone anzeigen',exact:true}).click();
    await panel.locator('button[data-brain-configured-rule="'+rule+'"]').press('Enter');
    await panel.getByText('Regelkarte: Nachlaufregel',{exact:true}).waitFor();
    const shortcut=panel.getByRole('button',{name:'Auslöser, Bedingungen und Ziele',exact:true});
    const conditions=panel.getByRole('region',{name:'Konfigurierte Bedingungen',exact:true});
    const targets=conditions.locator('.brain-configured-targets');
    assert.equal(await targets.evaluate(el=>el.open),false);
    const before=calls.length;
    await shortcut.press('Enter');
    assert.equal(await targets.evaluate(el=>el.open),true);
    assert.equal(await conditions.evaluate(el=>el.getRootNode().activeElement===el),true);
    await conditions.getByText('Konfigurierte Auslöser',{exact:true}).waitFor();
    await conditions.getByText(/Zustand.*Ein/).waitFor();
    await targets.getByText('Schritt 1 · Testlicht',{exact:true}).waitFor();
    await targets.getByText(/keine bestätigten Geräteaktionen/).waitFor();
    assert.equal(await panel.locator('.brain-verified-edge,.brain-running-path').count(),0);
    assert.equal(calls.length,before);
    assert.ok(!calls.some(row=>realCommands.has(row.type)||row.type==='pilotsuite_single_action/brain_runs'));
    await conditions.getByRole('button',{name:'Zur Regelkarte',exact:true}).click();
    assert(await shortcut.evaluate(el=>el.getRootNode().activeElement===el));
    console.log(width+': actual App rule shortcut reveals triggers, guards and targets, without a trace or command');
    return;
   }
   const legend=panel.getByRole('region',{name:'Legende der Karte',exact:true});
   // Legacy fixture does not establish a native manual-helper mapping.
   assert.equal(await legend.locator('.brain-legend-manual').isVisible(),false);
   const beforeLegend=calls.length;
   await legend.locator('summary').click();
   await legend.getByText('Manueller Modus · Licht an',{exact:true}).waitFor();
   await legend.getByText(/weder eine Person noch die Ursache des Einschaltens/).waitFor();
   assert.equal(calls.length,beforeLegend,'legend examples read no Home Assistant data');
   await legend.locator('summary').click();
   assert.deepEqual(calls.filter(row=>realCommands.has(row.type)),[]);
   await panel.getByRole('button',{name:'Geräte im Brain auswählen',exact:true}).click();
   assert.equal(await panel.locator('.brain-scoped-device').filter({hasText:'Nicht zugeordnet'}).count(),0);
   const lightChoice=panel.locator('.brain-scoped-device').filter({hasText:'Testlicht'});
   await lightChoice.locator('summary').click();
   await lightChoice.getByRole('button',{name:'Gerät im Brain öffnen',exact:true}).click();
   await panel.getByText('Gerätekarte: Testlicht',{exact:true}).waitFor();
   const region=panel.getByRole('region',{name:'Gerätesteuerung im Brain',exact:true});
   const turnOn=region.getByRole('button',{name:'Einschalten',exact:true});
   await turnOn.waitFor();
   assert.equal(await region.locator('ps-zone-action').first().getAttribute('data-ps-device-kind'),'light');
   const controlJump=panel.getByRole('button',{name:'Zur Gerätesteuerung',exact:true});
   const stateReports=panel.getByRole('list',{name:'Von Home Assistant gemeldeter Gerätezustand',exact:true});
   await stateReports.getByText('Aus',{exact:true}).waitFor();
   assert.equal(await stateReports.getByRole('listitem').count(),1);
   assert(await stateReports.evaluate(el=>Boolean(el.compareDocumentPosition(el.getRootNode().querySelector('.brain-figure'))&
    Node.DOCUMENT_POSITION_FOLLOWING)));
   assert(await controlJump.evaluate(el=>Boolean(el.compareDocumentPosition(el.getRootNode().querySelector('.brain-figure'))&
    Node.DOCUMENT_POSITION_FOLLOWING)));
   const beforeControlJump=calls.length;
   const beforeControlCamera=await panel.locator('.brain-drawing').getAttribute('viewBox');
   await controlJump.press('Enter');
   const controlHeading=region.getByRole('heading',{name:'Gerätesteuerung im Brain',exact:true});
   assert(await controlHeading.evaluate(el=>el.getRootNode().activeElement===el));
   assert.equal(await panel.locator('.brain-drawing').getAttribute('viewBox'),beforeControlCamera);
   assert.equal(calls.length,beforeControlJump,'navigation to controls does not query or switch');
   assert(calls.some(row=>row.type==='pilotsuite_single_action/inspect'&&row.anchor===anchor&&row.entity===light));
   assert.deepEqual(calls.filter(row=>realCommands.has(row.type)),[]);
   await turnOn.click();
   await region.getByRole('button',{name:'Ausschalten',exact:true}).waitFor();
   const badge=region.locator('.device-state');
   await badge.waitFor();
   assert.equal(await badge.getAttribute('aria-label'),'Gerätezustand: Ein · 35 %');
   await stateReports.getByText('Ein · 35 %',{exact:true}).waitFor();
   assert.deepEqual(calls.filter(row=>realCommands.has(row.type)).map(row=>row.type),
    ['pilotsuite_single_action/preview','pilotsuite_single_action/confirm']);
   assert(calls.slice(calls.findIndex(row=>row.type==='pilotsuite_single_action/confirm')+1)
    .some(row=>row.type==='pilotsuite_single_action/inspect'&&row.anchor===anchor&&row.entity===light));
   if(brainDevices){
    const original=panel.locator('.brain-map-actions').getByRole('button',{name:'Original in Home Assistant öffnen (neuer Tab): Testlicht',exact:true});
    const originalRequest=page.waitForEvent('popup');await original.click();
    const popup=await originalRequest;
    await popup.getByRole('heading',{name:'Isoliertes Originalgerät',exact:true}).waitFor({timeout:8000});
    assert.deepEqual(brainOriginalVisits,[{method:'GET',url:app.origin+'/?more-info-entity-id=light.fixture&more-info-view=info'}]);
    assert.deepEqual(calls.filter(row=>realCommands.has(row.type)).map(row=>row.type),
     ['pilotsuite_single_action/preview','pilotsuite_single_action/confirm']);
    await popup.close();
    assert(await original.evaluate(el=>el.getRootNode().activeElement===el));
    originalRevoked=true;
    await original.click();
    await panel.getByText('Dieses Original ist in der aktuellen Zone nicht bestätigt.',{exact:true}).waitFor();
    assert.equal(brainOriginalVisits.length,1);
    originalRevoked=false;
    const dim=region.getByRole('slider',{name:'Helligkeit',exact:true});
    await dim.waitFor();
    assert.deepEqual(await dim.evaluate(el=>[el.min,el.max,el.step,el.value]),['1','100','1','35']);
    const beforeDim=calls.length;
    await dim.press('End');
    await region.locator('[aria-label="Gerätezustand: Ein · 100 %"]').waitFor();
    assert.deepEqual(calls.slice(beforeDim).filter(row=>realCommands.has(row.type)).map(row=>row.type),
     ['pilotsuite_single_action/parameter','pilotsuite_single_action/confirm']);
    assert(calls.slice(beforeDim).some(row=>row.type==='pilotsuite_single_action/inspect'&&row.entity===light));
   }
   if(!brainDevices){
    const old_state=stored[light],new_state={...old_state,state:'unavailable'};
    stored[light]=new_state;
    const beforeUnknown=calls.filter(row=>realCommands.has(row.type)).length;
    active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',
      event:{data:{entity_id:light,old_state,new_state}}}));
    await stateReports.getByText('Nicht verfügbar',{exact:true}).waitFor();
    assert.equal(await stateReports.getByText(/35 %/).count(),0);
    assert.equal(calls.filter(row=>realCommands.has(row.type)).length,beforeUnknown);
   }
   const backToBrainZone=panel.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Laborbüro',exact:true});
   await backToBrainZone.click();
   await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
   if(brainDevices){
    await panel.getByRole('button',{name:'Geräte im Brain auswählen',exact:true}).click();
    const outlet=panel.locator('.brain-scoped-device').filter({hasText:'Teststeckdose'});
    const beforeSocket=calls.length;
    await outlet.locator('summary').click();
    await outlet.getByRole('button',{name:'Gerät im Brain öffnen',exact:true}).click();
    await panel.getByText('Gerätekarte: Teststeckdose',{exact:true}).waitFor();
    const socketMarker=panel.locator('.brain-region[data-brain-key="'+socketId+'"]');
    assert.equal(await socketMarker.getAttribute('data-node-glyph'),'outlet');
    const power=region.getByRole('button',{name:'Ausschalten',exact:true});
    await power.waitFor();
    assert.equal(await region.getByRole('slider',{name:'Helligkeit',exact:true}).count(),0);
    assert.deepEqual(calls.slice(beforeSocket).filter(row=>realCommands.has(row.type)),[]);
    await power.click();
    await region.getByRole('button',{name:'Einschalten',exact:true}).waitFor();
    await region.locator('[aria-label="Gerätezustand: Aus"]').waitFor();
    assert.equal(await socketMarker.getAttribute('data-switch-state'),'off');
    assert.equal(await socketMarker.getAttribute('data-node-glyph'),'outlet');
    assert.deepEqual(calls.slice(beforeSocket).filter(row=>realCommands.has(row.type)).map(row=>row.type),
     ['pilotsuite_single_action/preview','pilotsuite_single_action/confirm']);
    assert(calls.slice(beforeSocket).some(row=>row.type==='pilotsuite_single_action/inspect'&&row.entity===socketId));
    const socketOriginal=panel.locator('.brain-map-actions').getByRole('button',{name:'Original in Home Assistant öffnen (neuer Tab): Teststeckdose',exact:true});
    const socketRequest=page.waitForEvent('popup');await socketOriginal.click();
    const socketTab=await socketRequest;
    await socketTab.getByRole('heading',{name:'Isoliertes Originalgerät',exact:true}).waitFor({timeout:8000});
    assert.deepEqual(brainOriginalVisits.at(-1),{method:'GET',url:app.origin+'/?more-info-entity-id=switch.fixture_outlet&more-info-view=info'});
    assert.equal(brainOriginalVisits.length,2);
    await socketTab.close();
    await backToBrainZone.click();
   }
   const beforeSwatches=calls.length;
   await panel.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Gesamtübersicht',exact:true}).click();
   const zoneList=panel.locator('.native-brain-list');
   const name=zoneList.locator('.brain-overview-name').filter({hasText:'Laborbüro'});
   await name.waitFor();
   assert.equal(await name.textContent(),'Laborbüro');
   const swatch=name.locator('.brain-overview-swatch');
   const volume=panel.locator('.brain-zone-hull[data-zone-volume="'+anchor+'"]');
   assert.equal(await swatch.locator('circle').getAttribute('fill'),await volume.getAttribute('fill'));
   assert.equal(await swatch.getAttribute('aria-hidden'),'true');
   assert.equal(calls.length,beforeSwatches,'mapping the color to the name needs no HA request');
   const overviewFill=await swatch.locator('circle').getAttribute('fill');
   await zoneList.getByRole('button',{name:'In Laborbüro zoomen',exact:true}).press('Enter');
   await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
   const zoneCrumb=panel.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Laborbüro',exact:true});
   const crumbSwatch=zoneCrumb.locator('svg');
   assert.equal(await crumbSwatch.locator('circle').getAttribute('fill'),overviewFill);
   assert.equal(await crumbSwatch.getAttribute('aria-hidden'),'true');
   assert.equal(await zoneCrumb.getAttribute('aria-current'),'location');
   assert.equal(await panel.locator('.brain-running-path').count(),0,'zone swatch is not a running path');
   await panel.getByRole('button',{name:'Zone bedienen',exact:true}).click();
   await heading.waitFor();
   assert.equal(calls.filter(row=>row.type==='auth').length,1);
   assert.equal(await connect.count(),0);
   assert.equal(calls.filter(row=>realCommands.has(row.type)).length,brainDevices?6:2);
   console.log(width+': actual App legacy Brain scopes controls, reported states and same-zone/session return'+
    (brainDevices?' including dim, direct switch and verified original':''));

   return;
  }
  if(ruleSceneSections){
   const sidebar=page.locator('#ps-sidebar'),showMenu=async()=>{if(!await sidebar.isVisible())await page.locator('.ps-menu-toggle').click();};
   const rules=sidebar.locator('a[href="#ps-native-rules"]'),scenes=sidebar.locator('a[href="#ps-native-scenes"]');
   const before=calls.filter(row=>realCommands.has(row.type)).length;
   await showMenu();await rules.click();await page.waitForURL('**/#ps-native-rules');
   await panel.getByRole('heading',{name:'Automationseditor · Laborbüro',exact:true}).waitFor();
   await panel.getByRole('heading',{name:'Fixture Rule',exact:true}).waitFor();
   assert.equal(await panel.getByRole('button',{name:'Szenenvorschau öffnen: Gespeicherte Testszene',exact:true}).count(),0);
   assert.equal(await rules.getAttribute('aria-current'),'page');
   const yaml=panel.getByText('Erweitert: YAML',{exact:true});await yaml.click();
   const field=panel.getByRole('textbox',{name:'YAML der Originalregel: Fixture Rule'});await field.fill('alias: Entwurf\n');
   await showMenu();await scenes.click();
   const guard=panel.getByRole('region',{name:'Ungespeicherte Änderungen',exact:true});
   await guard.getByRole('button',{name:'Im Editor bleiben'}).click();assert.equal(await field.inputValue(),'alias: Entwurf\n');
   await showMenu();await scenes.click();await guard.getByRole('button',{name:'Entwürfe verwerfen und weiter'}).click();
   await page.waitForURL('**/#ps-native-scenes');
   await panel.getByRole('button',{name:'Szenenvorschau öffnen: Gespeicherte Testszene',exact:true}).waitFor();
   assert.equal(await panel.getByRole('heading',{name:'Fixture Rule',exact:true}).count(),0);
   assert.equal(await panel.getByRole('heading',{name:'Automationseditor · Laborbüro',exact:true}).count(),0);
   assert.equal(await scenes.getAttribute('aria-current'),'page');
   assert.equal(await page.locator('#ps-view-title').textContent(),'Szenen');
   await page.goBack();await page.waitForURL('**/#ps-native-rules');await panel.getByRole('heading',{name:'Fixture Rule',exact:true}).waitFor();
   assert.equal(await rules.getAttribute('aria-current'),'page');assert.equal(await page.locator('#ps-view-title').textContent(),'Automationen');
   await page.goForward();await page.waitForURL('**/#ps-native-scenes');await panel.getByRole('button',{name:'Szenenvorschau öffnen: Gespeicherte Testszene',exact:true}).waitFor();
   assert.equal(await scenes.getAttribute('aria-current'),'page');
   assert.equal(calls.filter(row=>realCommands.has(row.type)).length,before);assert.equal(context.pages().length,1);
   console.log(width+': actual App distinct rules and scenes routes, exact selected zone and Back/Forward, no commands');return;
  }
  if(sceneMode){
   const onlySceneOps=()=>calls.filter(row=>/scene_|\/confirm$|call_service/.test(row.type));
   const section=panel.getByRole('region',{name:'Szenen',exact:true});
   const jump=panel.getByRole('navigation',{name:'Bereiche dieser Zone'}).getByRole('button',{name:'Szenen',exact:true});
   await jump.click();
   const heading=section.getByRole('heading',{name:'Szenen',exact:true});
   assert(await heading.evaluate(el=>el.getRootNode().activeElement===el));
   const saved=section.getByRole('button',{name:'Szenenvorschau öffnen: Gespeicherte Testszene',exact:true});
   const dashboard=section.getByRole('button',{name:'Szene starten: Dashboard-Testszene',exact:true});
   await saved.waitFor();await dashboard.waitFor();
   assert.equal(await section.getByText('Fremde Testszene',{exact:true}).count(),0);
   const disclosure=section.getByText('So gefällt’s mir · Szenenvorschau',{exact:true});
   assert.deepEqual(onlySceneOps(),[]);
   await disclosure.click();
   if(passiveScene){
    const read=section.getByRole('button',{name:'Aktuelle Lichtzustände anzeigen',exact:true});
    const status=section.getByText(/Aktuelle Lichtzustände · 8 Leuchten, 2 nicht eindeutig verfügbar/);
    await read.click();await status.waitFor();
    await section.getByText('Passiv 0 · Ein · 50 %',{exact:true}).waitFor();
    await section.getByText('Passiv 3 · Zustand nicht bestätigt',{exact:true}).waitFor();
    await section.getByText('Passiv 4 · Nicht verfügbar',{exact:true}).waitFor();
    await section.getByText('Passiv 5 · Ein · 50 % · Mehreren Zonen zugeordnet',{exact:true}).waitFor();
    await section.getByText('Gruppenlicht · Aus · Gruppe / abgeleitet',{exact:true}).waitFor();
    assert.equal(await section.getByRole('button',{name:'Mit aktuellem Licht vergleichen'}).count(),0);
    assert.deepEqual(onlySceneOps(),[]);
    const failure=section.getByText('Keine eindeutig bestätigte Szenenvorschau verfügbar.',{exact:true});
    registry[anchor].labels.push('bath');await read.click();await failure.waitFor();registry[anchor].labels.pop();
    registry[anchor].labels.push('unknown-label');await read.click();await failure.waitFor();registry[anchor].labels.pop();
    passiveDenied=true;await read.click();await failure.waitFor();passiveDenied=false;
    holdPassiveArea=true;await read.click();for(let i=0;i<50&&!releasePassiveArea;i++)await page.waitForTimeout(100);
    assert(releasePassiveArea);await disclosure.click();releasePassiveArea();await page.waitForTimeout(300);
    assert.equal(await status.count(),0);assert.deepEqual(onlySceneOps(),[]);
    console.log(width+': actual legacy App passive 8 light states, unavailable/restored/shared/group, foreign/unknown/denied scope, late response discarded, zero commands');return;
   }
   if(sceneMode==='legacy'){
    assert.deepEqual(onlySceneOps(),[]);
    await section.getByText('Hier zeigt PilotSuite nur die aktuellen Zustände direkt zugeordneter Leuchten. In dieser Ansicht lässt sich keine neue Szene speichern. Nichts wird geschaltet.',{exact:true}).waitFor();
    assert.equal(await section.getByText(/Dieser Companion/).count(),0);
    await section.getByRole('button',{name:'Aktuelle Lichtzustände anzeigen',exact:true}).click();
    await section.getByText('Testlicht · Aus',{exact:true}).waitFor();
    assert.equal(await section.getByRole('button',{name:'Szene speichern',exact:true}).count(),0);
    assert.deepEqual(onlySceneOps(),[]);
    await saved.click();
    await section.getByText('Gespeicherte Testszene: 1 Leuchten. Noch nicht gestartet.',{exact:true}).waitFor();
    assert.deepEqual(onlySceneOps().map(row=>row.type),['pilotsuite_single_action/scene_preview']);
    await section.getByRole('button',{name:'Jetzt starten',exact:true}).click();
    await section.getByText('Szenenaufruf übergeben. Gerätewirkung nicht bestätigt.',{exact:true}).waitFor();
    await dashboard.click();
    await section.getByText('Szenenaufruf übergeben. Gerätewirkung nicht bestätigt.',{exact:true}).last().waitFor();
    assert.deepEqual(onlySceneOps().map(row=>row.type),['pilotsuite_single_action/scene_preview',
     'pilotsuite_single_action/confirm','pilotsuite_single_action/scene_existing']);
   }else{
    await section.getByRole('checkbox',{name:'Testlicht · Aus',exact:true}).waitFor();
    assert.deepEqual(onlySceneOps().map(row=>row.type),['pilotsuite_single_action/scene_capture_preview']);
    assert.equal(await section.getByRole('button',{name:'Szene speichern',exact:true}).count(),0);
    if(sceneMode==='modern-draft'){
     const draft=section.locator('[data-ps-scene-draft]').first();
     await draft.locator('summary').click();
     await draft.getByRole('combobox',{name:'Sollzustand: Testlicht'}).selectOption('on');
     await draft.getByRole('checkbox',{name:'Helligkeit vorgeben: Testlicht'}).check();
     await draft.getByRole('slider',{name:'Sollhelligkeit: Testlicht'}).fill('128');
     assert.deepEqual(onlySceneOps().map(row=>row.type),['pilotsuite_single_action/scene_capture_preview']);
     await draft.getByRole('button',{name:'Entwurf mit aktuellem Licht vergleichen'}).click();
     await draft.getByText('Testlicht: Aus → Ein · 50 % · Ändert sich',{exact:true}).waitFor();
     assert.equal(await draft.getByRole('button',{name:/Szene speichern|Jetzt starten|Live-Test/}).count(),0);
     assert.equal(await draft.evaluate(el=>el.getBoundingClientRect().right<=innerWidth),true);
     const box=section.locator('section.ps-device-frame').filter({hasText:'Gespeicherte Testszene'});
     await box.getByText('Aktueller Soll-Ist-Abgleich',{exact:true}).click();
     const copy=box.locator('[data-ps-scene-draft]');
     await copy.locator('summary').click();
     await copy.getByRole('combobox',{name:'Sollzustand: Testlicht'}).selectOption('off');
     await copy.getByRole('button',{name:'Entwurf mit aktuellem Licht vergleichen'}).click();
     await copy.getByText('Testlicht: Aus → Aus · Unverändert',{exact:true}).waitFor();
     assert.deepEqual(onlySceneOps().map(row=>row.type),[
       'pilotsuite_single_action/scene_capture_preview','pilotsuite_single_action/scene_capture_preview',
       'pilotsuite_single_action/scene_difference','pilotsuite_single_action/scene_difference']);
     assert(!calls.some(row=>realCommands.has(row.type)));
    }else if(sceneMode==='modern-live'){
     const draft=section.locator('[data-ps-scene-draft]').first();await draft.locator('summary').click();
     await draft.getByRole('combobox',{name:'Sollzustand: Testlicht'}).selectOption('on');
     const review=draft.getByRole('button',{name:'Live-Test prüfen'}),confirm=draft.getByRole('button',{name:'Live-Test bestätigen · Licht einschalten'}),undo=draft.getByRole('button',{name:'Rückgängig bestätigen · Licht ausschalten'});
     assert.equal(onlySceneOps().length,1);await review.click();await confirm.waitFor();assert.equal(stored[light].state,'off');
     await confirm.click();await undo.waitFor();assert.equal(stored[light].state,'on');
     await undo.click();await draft.getByText('Vorheriger Zustand bestätigt: Aus. Keine Szene geändert.').waitFor();assert.equal(stored[light].state,'off');
     assert.deepEqual(onlySceneOps().map(row=>row.type),['pilotsuite_single_action/scene_capture_preview','pilotsuite_single_action/scene_live_prepare','pilotsuite_single_action/scene_live_confirm','pilotsuite_single_action/scene_live_undo']);
     assert.equal(await draft.evaluate(el=>el.getBoundingClientRect().right<=innerWidth),true);
    }else if(sceneMode==='modern'){
     await section.getByRole('button',{name:'Auswahl prüfen',exact:true}).click();
     await section.getByRole('button',{name:'Szene speichern',exact:true}).waitFor();
     assert.deepEqual(onlySceneOps().map(row=>row.type),['pilotsuite_single_action/scene_capture_preview',
      'pilotsuite_single_action/managed_scene_prepare']);
    }else{
     assert.equal(await section.getByRole('button',{name:'Auswahl prüfen',exact:true}).count(),0);
    }
    await disclosure.click();
    assert.equal(await section.getByRole('button',{name:'Szene speichern',exact:true}).count(),0);
    assert(!onlySceneOps().some(row=>row.type.endsWith('confirm')&&!(sceneMode==='modern-live'&&row.type.endsWith('/scene_live_confirm'))));
   }
   await panel.getByRole('button',{name:'Zur Bereichsauswahl',exact:true}).click();
   assert(await jump.evaluate(el=>el===el.getRootNode().activeElement));
   assert.equal(calls.filter(row=>row.type==='auth').length,1);
   console.log(width+': '+sceneMode+' scoped scenes and preview in one section; only explicit native actions');
   return;
  }
  const prepare=panel.getByRole('button',{name:'Zugeordnete Leuchten prüfen',exact:true});
  await prepare.waitFor();
  const autoScopeReads=calls.filter(row=>row.type.startsWith('config/'));
  assert.deepEqual(autoScopeReads.map(row=>row.entity_ids),[exactScope,exactScope]);
  assert.equal(calls.filter(zoneTimelineRead).length,1);
  assert.deepEqual([...subscriptions.keys()],['state_changed']);
  if(sceneCapture){
   const disclosure=panel.getByText('So gefällt’s mir · Szenenvorschau',{exact:true});
   await disclosure.click();
   assert.equal(calls.filter(row=>row.type.startsWith('config/')).length,autoScopeReads.length);
   await panel.getByRole('button',{name:'Aktuelle Lichtzustände anzeigen',exact:true}).click();
   await panel.getByText('Momentaufnahme · 2 Leuchten. Keine Szene gespeichert.',{exact:true}).waitFor();
   await panel.getByText('Testlicht · Aus',{exact:true}).waitFor();
   await panel.getByText('Arbeitslicht · Ein · 70 %',{exact:true}).waitFor();
   assert.deepEqual(calls.filter(row=>row.type.startsWith('config/')).slice(autoScopeReads.length).map(row=>row.entity_ids),[exactScope,exactScope]);
   if(process.env.PILOTSUITE_EXPECT_LEGACY_SCENE_COMPARE==='1'){
    const compare=panel.getByRole('button',{name:'Mit aktuellem Licht vergleichen',exact:true});
    const rows=panel.getByRole('list',{name:'Momentaufnahme und aktuelle Lichtzustände',exact:true});
    const report=async(entity,value,attrs)=>{
     const old_state=stored[entity],new_state={...old_state,state:value,attributes:{...old_state.attributes,...attrs}};
     stored[entity]=new_state;
     active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:entity,old_state,new_state}}}));
     await panel.evaluate((el,[id,value,brightness])=>new Promise((resolve,reject)=>{
      const deadline=Date.now()+2500;
      const check=()=>el.ha.states[id]?.state===value&&el.ha.states[id].attributes.brightness===brightness?resolve():
       Date.now()>deadline?reject(Error('mock sample not received')):setTimeout(check,10);
      check();
     }),[entity,value,new_state.attributes.brightness]);
    };
    const beforeCompare=calls.length;
    await report(high,'on',{brightness:64});
    assert.equal(calls.length,beforeCompare);
    await compare.click();
    await panel.getByText('Vergleich mit der Momentaufnahme. Keine gespeicherte Szene; nichts geschaltet.',{exact:true}).waitFor();
    assert.deepEqual(calls.slice(beforeCompare).filter(row=>row.type.startsWith('config/')).map(row=>row.entity_ids),[exactScope,exactScope]);
    assert.match(await rows.innerText(),/Arbeitslicht · Ein · 70,2\s*% → Ein · 25,1\s*% · Geändert/);
    assert.match(await rows.innerText(),/Testlicht · Aus → Aus · Unverändert/);
    registry[high].id='changed-entry';
    await compare.click();
    await panel.getByText('Vergleich oder aktuelle Zuordnung nicht bestätigt.',{exact:true}).waitFor();
    assert.equal(await rows.getByRole('listitem').count(),0);
    assert(!calls.some(row=>row.type==='call_service'||row.type.endsWith('/confirm')||row.type.endsWith('/scene_capture_preview')));
    await disclosure.click();
    assert.equal(await compare.isVisible(),false);
    console.log(width+': actual App old mocked HA; explicit current snapshot comparison (off unchanged, dim delta), exact scope replaced refuses, no save or switch');
    return;
   }
   await disclosure.click();
   assert.deepEqual([...subscriptions.keys()],['state_changed']);
   console.log('PASS actual App WebKit legacy protocol mock: explicit OFF and ON 70% preview; inherited/group not offered, no save or activation');
  }
  if(timeline){
   const deco=panel.getByText('Beobachteter Zonenverlauf',{exact:true});
   assert.equal(await deco.evaluate(el=>el.parentElement.open),true);
   await panel.getByText(sceneCapture||partialTimeline?/Aufgezeichnete Zustandswechsel.*Datenlücken erkannt/:/Aufgezeichnete Zustandswechsel\. Vollständigkeit des Verlaufs ist nicht bestätigt/).waitFor();
   await panel.getByText('Testlicht · Ein',{exact:false}).waitFor();
   await panel.getByText('Laborbüro · Anwesend',{exact:false}).waitFor();
   const history=calls.filter(zoneTimelineRead);
   assert.equal(history.length,1);
   assert.deepEqual(history[0].entity_ids,sceneCapture?[anchor,light,high]:[anchor,light]);
   assert.equal(Date.parse(history[0].end_time)-Date.parse(history[0].start_time),7200000);
   assert.equal(await panel.getByRole('button',{name:/Rückgängig/}).count(),0);
   if(partialTimeline){
    await panel.getByText(/1 derzeit nicht verfügbare Leuchte ausgelassen/).waitFor();
    assert(!calls.some(row=>row.type==='history/history_during_period'&&row.entity_ids.includes(high)));
    assert(!calls.some(row=>realCommands.has(row.type)));
    console.log(width+': unknown direct light excluded from bounded history with explicit gap; remaining scope visible, no actions');
    return;
   }
   if(recordedHabitus){
    const block=panel.getByRole('region',{name:'Aufgezeichnete Dimmänderungen',exact:true});
    const picker=block.getByRole('combobox',{name:'Leuchte wählen',exact:true});
    const compare=block.getByRole('button',{name:'Präsenz und Lichteinschaltung vergleichen',exact:true});
    const requests=()=>calls.filter(request=>request.type==='history/history_during_period'&&request.no_attributes===false);
    assert.deepEqual(await picker.locator('option').allTextContents(),['Bitte eine Leuchte wählen','Testlicht']);
    assert.equal(await compare.isDisabled(),true);
    await picker.selectOption(light);
    assert.equal(requests().length,0);
    await compare.focus();await compare.press('Enter');
    await block.getByText('Aufgezeichnete Präsenzstarts mit nachfolgender Einschaltung: 1. Datenlücken erkannt.',{exact:true}).waitFor();
    assert(await compare.evaluate(el=>el.getRootNode().activeElement===el),'comparison restores keyboard focus');
    assert(await block.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.equal(requests().length,1);
    assert.equal(await block.getByRole('listitem').count(),0);
    if(process.env.PILOTSUITE_EXPECT_HABITUS_REFRESH==='1'){
     const refresh=panel.getByRole('button',{name:'Zonenverlauf aktualisieren',exact:true});
     await refresh.click();
     await block.waitFor();
     assert.equal(await picker.inputValue(),light,'explicit zone timeline refresh preserves exact same light');
     assert.equal(requests().length,1,'timeline refresh does not automatically re-run comparison');
     assert.equal(await block.getByText(/Aufgezeichnete Präsenzstarts/).count(),0);
     habitusHistoryUnknown=true;await compare.click();
     await block.getByText('Keine auswertbare zeitliche Folge belegt. Datenlücken erkannt.',{exact:true}).waitFor();
     assert.equal(requests().length,2);
     registry[light].id='changed-entry';
     await refresh.click();await block.waitFor();
     assert.equal(await picker.inputValue(),'','changed registry identity is never re-selected');
     assert.equal(await compare.isDisabled(),true);
     assert.equal(requests().length,2);
     assert.equal(calls.filter(row=>row.type==='auth').length,1);
     assert(!calls.some(row=>realCommands.has(row.type)));
     console.log(width+': actual App selected exact light survives an explicit timeline refresh only while same registry identity, unknown stays uncounted');
     return;
    }
    delayHabitus=true;
    await compare.click();
    const timeout=Date.now()+2500;
    while(!releaseHabitus&&Date.now()<timeout)await new Promise(resolve=>setTimeout(resolve,10));
    assert.ok(releaseHabitus);
    await picker.focus();
    registry[light].labels=['unrelated'];releaseHabitus();
    await block.getByText('Aufzeichnungen oder aktuelle Zuordnung nicht bestätigt.',{exact:true}).waitFor();
    assert(await picker.evaluate(el=>el.getRootNode().activeElement===el),'late comparison leaves new control focused');
    assert.equal(await block.getByText(/Aufgezeichnete Präsenzstarts/).count(),0);
    assert.equal(requests().length,2);
    assert.deepEqual([...subscriptions.keys()],['state_changed']);
    assert(!calls.some(row=>row.type==='call_service'||row.type.endsWith('/confirm')));
    console.log(width+': actual App old mocked HA; one positive 120s temporal association, unknown gap excluded, exact selection and mid-request scope revalidated, no extra subscription or write');
    return;
   }
   if(dimHistory){
    const block=panel.getByRole('region',{name:'Aufgezeichnete Dimmänderungen',exact:true});
    const picker=block.getByRole('combobox',{name:'Leuchte wählen',exact:true});
    const inspect=block.getByRole('button',{name:'Dimmänderungen prüfen',exact:true});
    const requests=()=>calls.filter(request=>request.type==='history/history_during_period'&&request.no_attributes===false);
    assert.deepEqual(await picker.locator('option').allTextContents(),['Bitte eine Leuchte wählen','Testlicht']);
    assert.equal(await inspect.isDisabled(),true);
    await picker.evaluate(el=>el.add(new Option('Foreign','light.foreign')));
    await picker.selectOption('light.foreign');
    assert.equal(await inspect.isDisabled(),true);assert.equal(requests().length,0);
    await picker.selectOption(light);
    assert.equal(requests().length,0,'selecting does not read history');
    await inspect.focus();await inspect.press('Enter');
    await block.getByText('Aufgezeichnete Dimmänderungen. Datenlücken erkannt.',{exact:true}).waitFor();
    assert(await inspect.evaluate(el=>el.getRootNode().activeElement===el),'dimming history restores keyboard focus');
    assert(await block.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.equal(await block.getByRole('listitem').count(),1);
    assert.match(await block.getByRole('listitem').innerText(),/25,1\s*% → 70,2\s*%/);
    const original=registry[light].id;
    registry[light].id='changed-entry';
    await inspect.click();
    await block.getByText('Dimmverlauf oder aktuelle Zuordnung nicht bestätigt.',{exact:true}).waitFor();
    assert.equal(requests().length,1,'already stale identity must not query history');
    assert.equal(await block.getByRole('listitem').count(),0);
    registry[light].id=original;delayDim=true;
    await inspect.click();
    const timeout=Date.now()+2500;
    while(!releaseDim&&Date.now()<timeout)await new Promise(resolve=>setTimeout(resolve,10));
    assert.ok(releaseDim);
    registry[light].labels=['unrelated'];releaseDim();
    await block.getByText('Dimmverlauf oder aktuelle Zuordnung nicht bestätigt.',{exact:true}).waitFor();
    assert.equal(await block.getByRole('listitem').count(),0);
    assert.equal(requests().length,2);
    assert.deepEqual([...subscriptions.keys()],['state_changed']);
    assert(!calls.some(row=>row.type==='call_service'||row.type.endsWith('/confirm')));
    console.log(width+': actual App old mocked HA; one closed brightness update, missing data excluded, foreign and stale assignment refused, no additional subscription or write');
    return;
   }
   if(timelineOriginal){
    const target=new URL('/',app.origin);
    target.searchParams.set('more-info-entity-id',light);target.searchParams.set('more-info-view','info');
    let originalOpens=0;
    await context.route(target.href,route=>{
     originalOpens++;return route.fulfill({contentType:'text/html',body:'<!doctype html><p>Disposable native target</p>'});
    });
    const row=panel.getByRole('listitem').filter({hasText:'Testlicht · Ein'});
    const original=row.getByRole('button',{name:'Aktuelles Original in Home Assistant öffnen',exact:true});
    assert.equal(await panel.getByRole('button',{name:'Aktuelles Original in Home Assistant öffnen',exact:true}).count(),1);
    await original.focus();
    const beforeOriginal=calls.length;
    const openedPage=context.waitForEvent('page');
    await original.press('Enter');
    await row.getByText('Original in einem neuen Tab geöffnet.',{exact:true}).waitFor();
    assert.equal(originalOpens,1);
    assert.deepEqual(calls.slice(beforeOriginal).filter(request=>request.type==='config/entity_registry/get_entries')
      .map(request=>request.entity_ids),[[anchor,light]]);
    const opened=await openedPage;
    await opened.waitForURL(target.href);
    assert.equal(opened.url(),target.href);
    assert.equal(await opened.evaluate(()=>window.opener),null);
    await opened.close();
    assert.ok(await original.evaluate(button=>button.getRootNode().activeElement===button));
    const prior=registry[light].id;registry[light].id='replacement-registry-entry';
    await original.press('Enter');
    await row.getByText('Aktuelle Zuordnung nicht bestätigt.',{exact:true}).waitFor();
    assert.equal(originalOpens,1);
    registry[light].id=prior;
    assert.equal(await page.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).count(),0);
    console.log('PASS observed light Original: exact same-origin target, same session and focus; replaced registry ID blocks navigation; no Undo or command');
   }
   await deco.click();
   console.log('PASS actual App WebKit legacy protocol mock: one automatic two-hour scoped Recorder read and visible observed-only rows with gaps, no Undo');
  }
  await page.clock.install();
  const priorReads=calls.filter(row=>row.type.startsWith('config/')).length;
  await prepare.click();
  await panel.getByText((sceneCapture?'2':'1')+' direkt zugeordnete Leuchten bestätigt.').waitFor();
  assert.deepEqual(calls.filter(row=>row.type.startsWith('config/')).slice(priorReads).map(row=>row.entity_ids),[exactScope]);
  assert.deepEqual([...subscriptions.keys()],['state_changed']);
  const start=panel.getByRole('button',{name:'Beobachtung starten',exact:true});
  await start.click();
  await panel.getByText('Beobachtung läuft · gewählte Dauer ab Start: 5 Minuten.',{exact:true}).waitFor();
  await panel.getByRole('button',{name:'Beobachtung abbrechen',exact:true}).waitFor();
  assert.deepEqual([...subscriptions.keys()].sort(),['area_registry_updated','device_registry_updated','entity_registry_updated','label_registry_updated','state_changed']);
  const inject=async(id,value)=>{
   const old_state=stored[id],new_state=state(id,value,old_state.attributes);
   stored[id]=new_state;
   active.send(JSON.stringify({id:subscriptions.get('state_changed'),type:'event',event:{data:{entity_id:id,old_state,new_state}}}));
   await panel.evaluate((el,[entity,wanted])=>new Promise((resolve,reject)=>{
    const start=Date.now();
    const check=()=>el.ha.states[entity]?.state===wanted?resolve():Date.now()-start>2000?reject(Error('mock sample not received')):setTimeout(check,10);
    check();
   }),[id,value]);
  };
  await inject(anchor,'on');await page.clock.fastForward(1100);await inject(light,'on');
  await page.clock.fastForward(300000);
  await panel.getByText(/Beobachtung abgeschlossen.*Anwesenheitsbeginn: 1.*Gemeldete Licht-Einschaltungen insgesamt: 1.*Vollständige 120-Sekunden-Fenster: 1.*Davon mit beobachteter Einschaltung: 1.*Davon ohne beobachtete Einschaltung \(Gegenbeispiele\): 0.*Nicht vollständig beobachtete Fenster \(unklar\): 0/).waitFor();
  assert.deepEqual([...subscriptions.keys()],['state_changed']);
  await start.click();
  await panel.getByText('Beobachtung läuft · gewählte Dauer ab Start: 5 Minuten.',{exact:true}).waitFor();
  await panel.getByRole('button',{name:'Beobachtung abbrechen',exact:true}).waitFor();
  const invalidation=subscriptions.get('entity_registry_updated');
  assert.equal(typeof invalidation,'number');
  // Use an opaque notice: any membership metadata change discards this run.
  active.send(JSON.stringify({id:invalidation,type:'event',event:{data:{unused:'not retained'}}}));
  const acknowledged=Date.now()+2500;
  while(subscriptions.size>1&&Date.now()<acknowledged)await new Promise(resolve=>setTimeout(resolve,10));
  assert.deepEqual([...subscriptions.keys()],['state_changed']);
  await page.clock.fastForward(300000);
  await panel.getByText('Keine vollständige Beobachtung verfügbar.').waitFor();
  assert.deepEqual([...subscriptions.keys()],['state_changed']);
  assert.equal(calls.filter(row=>row.type==='subscribe_events'&&row.event_type==='state_changed').length,1);
  assert.ok(calls.filter(row=>row.type.startsWith('config/')).every(row=>row.type==='config/entity_registry/get_entries'&&row.entity_ids.every(id=>exactScope.includes(id))));
  assert.ok(!calls.some(row=>/call_service|preview|confirm/.test(row.type)));
  await context.close();
  console.log('PASS actual App WebKit legacy protocol mock: explicit scoped prepare, one state stream, exact completed aggregate then registry-invalidated run, 4 subscriptions cleaned up, no writes');
 }catch(error){if(cameraCase){cameraFailed=true;captureCameraFailure();}throw error;}
 finally{
  clearTimeout(timer);
  if(!cameraCase){await browser?.close();proc.kill();fs.rmSync(tmp,{recursive:true,force:true});}
  else{
   let failedRows=null,terminalRows=null;
   if(cameraFailed&&cameraProbe){await cameraBounded(cameraProbe,1000);try{failedRows=cameraSnapshot();}catch{}}
   const contextClosure=await closeCameraContext(),browserClosure=await closeCameraBrowser(),origin=await closeCameraOrigin();
   const disconnected=browser?.isConnected()===false;
   const exactOrigin=origin.eof===true&&origin.inputFault===false&&origin.closed===true&&origin.child===0&&origin.signal==='none'&&
    cameraSuccessMode==='six-native-held'&&cameraEpochAuditOK(cameraEpochReceipt,cameraGateway);
   const clean=contextClosure==='closed'&&cameraContextEvents===1&&browserClosure==='closed'&&cameraBrowserEvents===1&&disconnected&&exactOrigin;
   if(cameraFailed||!clean||!cameraSuccessLine){
    if(cameraSnapshot)try{terminalRows=cameraSnapshot();}catch{}
    // No raw response/body, URL, credentials, or error text. A RED with
    // uncertain cleanup retains its private temporary fixture.
    console.log('CAMERA_TERMINAL_DIAGNOSTIC '+JSON.stringify({failed:cameraFailed,contextClosure,browserClosure,disconnected,
     origin,gateway:{phase:cameraGateway.phase,ordinal:cameraGateway.ordinal,held:cameraGateway.held,faults:cameraGateway.faults,
      auditCount:cameraEpochReceipt.count,audit:cameraEpochReceipt.value},
     branch:cameraSuccessMode,firstFailure:cameraFailureFirst,failedRows,terminalRows}));
    if(!cameraFailed)throw Error('camera terminal cleanup or origin audit not confirmed');
   }else{
    fs.rmSync(tmp,{recursive:true,force:true});
    console.log('CAMERA_TERMINAL_PROOF '+JSON.stringify({branch:cameraSuccessMode,origin,gatewayAudit:cameraEpochReceipt.value,epochs:cameraSuccessRows}));
    console.log(cameraSuccessLine);
   }
  }
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
