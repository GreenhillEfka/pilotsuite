'use strict';
// Opt-in authored renderer layout lifecycle. Never import or contact HA, start
// an actual stock timer, fake DOM/time/input, force-close or retry a browser.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path'),{once}=require('node:events'),{createHash}=require('node:crypto');
const {assertActiveMarkerFrame,RULES}=require('./brain_active_marker_layout_assert.cjs');
// CI installs exactly this package and its own WebKit revision. Layout-only
// never selects a caller-provided module, browser path or alternative engine.
function pinnedCIWebKit(webkit){const actual=require('playwright').webkit;assert.equal(require('playwright/package.json').version,'1.62.1');assert.equal(webkit,actual);return actual;}
const PATHS=Object.freeze(['/','/native_brain.js','/brain-scene-v5.js']);
const CASES=Object.freeze([[1280,'two'],[320,'two'],[1280,'remaining'],[320,'remaining']].map(Object.freeze));
const own=(x,keys)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const finite=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1000000;
const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=4096;
const exact=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((v,i)=>v===b[i]);
const box=b=>own(b,['left','top','right','bottom','width','height'])&&Object.values(b).every(finite);
const clip=c=>own(c,['valid','stage','x','y','box','radii'])&&c.valid===true&&[c.stage,c.x,c.y].every(x=>typeof x==='boolean')&&box(c.box)&&Array.isArray(c.radii)&&c.radii.length===4&&c.radii.every(r=>Array.isArray(r)&&r.length===2&&r.every(x=>finite(x)&&x>=0));
const clips=a=>Array.isArray(a)&&a.length>0&&a.length<=64&&a.every(clip);
const rowKeys=['key','samePhysical','name','captionText','accessible','markerVisible','markerAriaHidden','captionDirect','labelDirect','captionAriaHidden','captionVisible','labelVisible','badgeCount','badgeText','badgeAriaHidden','badgeDirect','badgeVisible','hit','caption','label','badge','clips'];
function frameShape(f,width,active){
 if(!own(f,['width','height','stageVisible','stage','stageClip','rows','numbers'])||f.width!==width||f.height!==780||f.stageVisible!==true||!box(f.stage)||!clip(f.stageClip)||!Array.isArray(f.rows)||f.rows.length!==2||!exact(f.numbers,active==='two'?['1','2']:['2']))return false;
 for(const [i,r] of f.rows.entries()){
  const wanted=RULES[i],badge=active==='two'||i===1;
  if(!own(r,rowKeys)||r.key!==wanted.key||r.name!==wanted.name||r.captionText!==wanted.name||!['samePhysical','accessible','markerVisible','captionDirect','labelDirect','captionAriaHidden','captionVisible','labelVisible'].every(k=>r[k]===true)||r.markerAriaHidden!==false||!['hit','caption','label'].every(k=>box(r[k]))||!own(r.clips,['hit','caption','label','badge'])||!['hit','caption','label'].every(k=>clips(r.clips[k])))return false;
  if(badge){if(r.badgeCount!==1||r.badgeText!==wanted.number||r.badgeAriaHidden!==true||r.badgeDirect!==true||r.badgeVisible!==true||!box(r.badge)||!clips(r.clips.badge))return false;}
  else if(r.badgeCount!==0||r.badgeText!==null||r.badgeAriaHidden!==false||r.badgeDirect!==false||r.badgeVisible!==false||r.badge!==null||r.clips.badge!==null)return false;
 }
 try{return assertActiveMarkerFrame(f,width,active)===true;}catch{return false;}
}
function resizeShape(v,expectedWidth){return own(v,['width','height','stageWidth','viewBoxWidth'])&&v.width===expectedWidth&&v.height===780&&finite(v.stageWidth)&&v.stageWidth>0&&finite(v.viewBoxWidth)&&v.viewBoxWidth>0&&Math.abs(v.stageWidth-v.viewBoxWidth)<1;}
function frameRecordOK(r,index){
 const c=CASES[index];if(!c)return false;const [width,active]=c,prev=index===0?320:CASES[index-1][0],expected=active==='two'?['automation.r0','automation.r1']:['automation.r1'];
 return own(r,['width','active','exactVisibleMarkers','activeBadges','fullAccessibleNames','adjacentCaptionsDisjoint','resize','frame','reduced','normal'])&&r.width===width&&r.active===active&&r.exactVisibleMarkers===2&&r.activeBadges===expected.length&&r.fullAccessibleNames===true&&r.adjacentCaptionsDisjoint===true&&
  own(r.resize,['before','after'])&&resizeShape(r.resize.before,prev)&&resizeShape(r.resize.after,width)&&Math.abs(r.resize.before.stageWidth-r.resize.after.stageWidth)>1&&Math.abs(r.resize.before.viewBoxWidth-r.resize.after.viewBoxWidth)>1&&frameShape(r.frame,width,active)&&Math.abs(r.resize.after.stageWidth-r.frame.stage.width)<.5&&
  own(r.reduced,['matches','pulses','outline'])&&r.reduced.matches===true&&exact(r.reduced.pulses,[])&&r.reduced.outline===true&&own(r.normal,['matches','pulses','keyframes'])&&r.normal.matches===false&&exact(r.normal.pulses,expected)&&r.normal.keyframes===true;
}
const inventory=()=>Object.fromEntries(PATHS.map(k=>[k,0]));
const exactInventory=x=>own(x,PATHS)&&PATHS.every(k=>x[k]===1);
const transport=()=>({routes:inventory(),serverRequests:inventory(),serverFinished:inventory(),responses:inventory(),requestFinished:inventory(),bodyReceipts:Object.fromEntries(PATHS.map(p=>[p,null])),bodyPending:0,routePending:0,routeSettled:0,denied:0,routeErrors:0,serverDenied:0,serverErrors:0,requestFailed:0,responseFaults:0,pageErrors:0,pageCrashes:0,popups:0,wsBlocked:0,wsObserved:0,serviceWorkers:0});
const faultKeys=['denied','routeErrors','serverDenied','serverErrors','requestFailed','responseFaults','pageErrors','pageCrashes','popups','wsBlocked','wsObserved','serviceWorkers'];
const inventoryKeys=['routes','serverRequests','serverFinished','responses','requestFinished'];
const increment=(x,k)=>{x[k]=Math.min(4096,x[k]+1);};
function transportOK(x,assets){return own(x,[...inventoryKeys,'bodyReceipts','bodyPending','routePending','routeSettled',...faultKeys])&&inventoryKeys.every(k=>exactInventory(x[k]))&&assetsOK(assets)&&assetsOK(x.bodyReceipts)&&PATHS.every(p=>x.bodyReceipts[p].bytes===assets[p].bytes&&x.bodyReceipts[p].sha256===assets[p].sha256)&&x.bodyPending===0&&x.routePending===0&&x.routeSettled===3&&faultKeys.every(k=>x[k]===0);}
// Exact frame, method, raw URL, no body/query/userinfo. Frame access may throw:
// the actual preforward handler below catches and aborts, never forwards.
function browserRequestPath(req,page,origin){
 const raw=req.url(),u=new URL(raw);const p=u.pathname;
 return req.method()==='GET'&&req.frame()===page.mainFrame()&&req.postDataBuffer()===null&&PATHS.includes(p)&&u.origin===origin&&raw===origin+p&&!u.search&&!u.hash&&!u.username&&!u.password?p:null;
}
function serverRequestPath(req,host){
 const p=req.url,h=req.headers,raw=req.rawHeaders;
 return req.method==='GET'&&PATHS.includes(p)&&typeof host==='string'&&h?.host===host&&Array.isArray(raw)&&raw.filter((v,i)=>i%2===0&&typeof v==='string'&&v.toLowerCase()==='host').length===1&&h['transfer-encoding']===undefined&&(h['content-length']===undefined||h['content-length']==='0')?p:null;
}
function createRouteHandler(book,page,origin){return async route=>{
 increment(book,'routePending');try{
  let allowed=null;try{allowed=browserRequestPath(route.request(),page,origin);}catch{increment(book,'routeErrors');}
  if(allowed===null||book.routes[allowed]!==0){increment(book,'denied');try{await route.abort();}catch{increment(book,'routeErrors');}return;}
  increment(book.routes,allowed);try{await route.continue();}catch{increment(book,'routeErrors');increment(book,'denied');try{await route.abort();}catch{/* Already failed, no forward retry. */}}
 }finally{book.routePending=Math.max(0,book.routePending-1);increment(book,'routeSettled');}
};}
function createServerHandler(book,host,bytes,pending){return (req,res)=>{
 try{
  const p=serverRequestPath(req,host());if(p===null||book.routes[p]!==1||book.serverRequests[p]!==0){increment(book,'serverDenied');res.writeHead(400).end();return;}
  increment(book.serverRequests,p);pending.add(res);let finished=false;
  res.once('finish',()=>{finished=true;pending.delete(res);if(res.statusCode===200)increment(book.serverFinished,p);else increment(book,'serverErrors');});
  res.once('close',()=>{pending.delete(res);if(!finished)increment(book,'serverErrors');});res.once('error',()=>{increment(book,'serverErrors');});
  req.once('aborted',()=>increment(book,'serverErrors'));req.once('error',()=>increment(book,'serverErrors'));
  const data=bytes[p];res.writeHead(200,{'content-type':p==='/'?'text/html':'text/javascript','content-length':data.length,'cache-control':'no-store'});res.end(data);
 }catch{increment(book,'serverErrors');try{res.end();}catch{/* Retain error, do not pretend success. */}}
};}
async function observeResponse(book,page,origin,response,assets){let admitted=false;try{const p=browserRequestPath(response.request(),page,origin);if(p===null||response.status()!==200||response.fromServiceWorker()!==false||book.responses[p]!==0){increment(book,'responseFaults');return;}increment(book.responses,p);admitted=true;increment(book,'bodyPending');
 // Existing response bytes from the browser, never a new HTTP request.
 const b=await response.body();if(!Buffer.isBuffer(b)||b.length!==assets[p].bytes){increment(book,'responseFaults');return;}const digest=createHash('sha256').update(b).digest('hex');if(digest!==assets[p].sha256){increment(book,'responseFaults');return;}book.bodyReceipts[p]={bytes:b.length,sha256:digest};
 }catch{increment(book,'responseFaults');}finally{if(admitted)book.bodyPending=Math.max(0,book.bodyPending-1);}}
function observeFinished(book,page,origin,req){try{const p=browserRequestPath(req,page,origin);if(p===null||book.requestFinished[p]!==0){increment(book,'responseFaults');return;}increment(book.requestFinished,p);}catch{increment(book,'responseFaults');}}
async function closeContext(context){if(!context)return false;let onePage=false,closeEvents=0,listener=false;try{onePage=context.pages().length===1;context.once('close',()=>closeEvents++);listener=true;}catch{}try{await context.close();return onePage&&listener&&closeEvents===1&&context.pages().length===0;}catch{return false;}}
async function closeBrowser(browser){if(!browser)return false;let wasConnected=false;try{wasConnected=browser.isConnected()===true;}catch{}try{await browser.close();return wasConnected&&browser.isConnected()===false;}catch{return false;}}
async function closeServer(server,track){
 if(!server)return {closed:false,listening:null,connections:null,sockets:track.sockets.size,pending:track.pending.size,closeEvents:track.closeEvents};
 let callback=false,connections=null,wasListening=false,nowListening=null,noAddress=false;
 try{wasListening=server.listening===true;}catch{}
 try{await new Promise((ok,no)=>server.close(error=>{if(error){no(error);return;}callback=true;ok();}));connections=await new Promise((ok,no)=>server.getConnections((error,n)=>error?no(error):ok(n)));}catch{}
 try{nowListening=typeof server.listening==='boolean'?server.listening:null;noAddress=server.address()===null;}catch{}
 return {closed:wasListening&&callback&&track.closeEvents===1&&nowListening===false&&noAddress&&connections===0&&track.sockets.size===0&&track.pending.size===0,listening:nowListening,connections:count(connections)?connections:null,sockets:Math.min(4096,track.sockets.size),pending:Math.min(4096,track.pending.size),closeEvents:Math.min(4096,track.closeEvents)};
}
async function finishOwned(context,browser,server,track){
 let contextClosed=false,browserClosed=false,serverResult=null;
 try{contextClosed=await closeContext(context);}catch{}
 try{browserClosed=await closeBrowser(browser);}catch{}
 try{serverResult=await closeServer(server,track);}catch{}
 return {contextClosed,browserClosed,server:serverResult};
}
const statusOK=x=>own(x,['drills','phase','current','twoMapViewRestored','oneMapViewRestored'])&&x.drills===1&&x.phase===2&&x.current===true&&x.twoMapViewRestored===true&&x.oneMapViewRestored===true;
const serverClosedOK=x=>own(x,['closed','listening','connections','sockets','pending','closeEvents'])&&x.closed===true&&x.listening===false&&x.connections===0&&x.sockets===0&&x.pending===0&&x.closeEvents===1;
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const assetsOK=x=>own(x,PATHS)&&PATHS.every(k=>own(x[k],['bytes','sha256'])&&Number.isSafeInteger(x[k].bytes)&&x[k].bytes>0&&x[k].bytes<=2*1024*1024&&sha(x[k].sha256));
function receiptPass(x){return own(x,['schema','surface','status','stage','frames','layout','assets','transport','contextClosed','browserClosed','server','error'])&&x.schema==='pilotsuite/authored-active-marker-layout/1'&&['native','packaged-app'].includes(x.surface)&&x.status==='PASS_LAYOUT_ONLY'&&x.stage==='done'&&x.error===null&&Array.isArray(x.frames)&&x.frames.length===4&&x.frames.every(frameRecordOK)&&statusOK(x.layout)&&assetsOK(x.assets)&&transportOK(x.transport,x.assets)&&x.contextClosed===true&&x.browserClosed===true&&serverClosedOK(x.server);}
const boundedReceipt=x=>Buffer.byteLength(JSON.stringify(x),'utf8')<=65536;
function fixedError(error){return error?.name==='AssertionError'?'assertion':error?.name==='TimeoutError'?'timeout':'other';}
// RED-only categorical failure location. The existing PASS/cleanup receipt
// and every layout assertion stay unchanged; never echo a thrown message.
const FRAME_STEPS=Object.freeze(['frame-geometry','frame-reduced','frame-normal','frame-keyframes','frame-receipt']);
const LAYOUT_STEPS=Object.freeze(['initial-page','initial-drill','initial-map','initial-owner','initial-roster','initial-viewport','initial-identity','initial-proof','publish','two-roster',...FRAME_STEPS,'two-return','retire-first','remaining-roster','remaining-return','final-owner','final-receipt']);
const ASSERTION_CODES=Object.freeze({
 'exact authored viewport':'viewport','exact fixture path state':'path-state',
 'actual stage client/rounded clip, not whole stage viewport':'stage-clip',
 'exact two authored rule observations':'row-roster','exact current badge roster':'badge-roster',
 'exact physical rule marker and full accessible name':'marker-identity',
 'visual-only direct caption and real label':'caption-identity',
 'actual visible hit within viewport and every ancestor clip':'hit-clip',
 'actual visible caption within viewport and every ancestor clip':'caption-clip',
 'actual visible label within viewport and every ancestor clip':'label-clip',
 'preserve 44px marker hit target':'hit-size','label within caption (ellipsis allowed)':'label-bounds',
 'exact visual-only badge':'badge-identity','badge real bounds and ancestor clips':'badge-clip',
 'distinct badge/label do not overlap':'badge-label-overlap','retired rule cannot retain the badge':'stale-badge',
 'adjacent visible authored rule captions do not overlap':'adjacent-caption-overlap',
 'actual authored rule handle':'initial-handle','full original accessible name before active badge':'initial-name',
 'same named rule before active badge':'initial-identity','same measured stage after resize':'resize-frame',
 'exact bounded actual frame':'frame-receipt'
});
function layoutFailureDiagnostic(step,accepted,error){
 const phase=LAYOUT_STEPS.includes(step)?step:'unmarked';
 const frames=Number.isSafeInteger(accepted)&&accepted>=0&&accepted<=CASES.length?accepted:null;
 const c=FRAME_STEPS.includes(phase)&&frames!==null?CASES[frames]:null;
 let assertion=null;try{if(error?.name==='AssertionError')assertion=typeof error.message==='string'&&Object.hasOwn(ASSERTION_CODES,error.message)?ASSERTION_CODES[error.message]:'unclassified';}catch{assertion='unclassified';}
 return {schema:'pilotsuite/authored-active-marker-layout-failure/1',phase,acceptedFrames:frames,frame:c?{width:c[0],active:c[1]}:null,assertion};
}
const passText=surface=>'PASS '+(surface==='packaged-app'?'packaged App renderer':'Native renderer')+' actual browser layout of separate authored synthetic two/one receipts: 320/1280, same two physical accessible markers, client/ancestor/rounded clips, adjacent captions and badge/label nonoverlap; no stock HA or timer qualification';
async function runAuthoredLayoutOnly({webkit,surface,source,files,html,exercise}){
 const book=transport(),track={sockets:new Set(),pending:new Set(),closeEvents:0},bodyTasks=new Set();let server,browser,context,page,host=null,stage='preload',error=null,layout=null,assets=null,layoutStep='unmarked',layoutFailure=null;const frames=[];
 const markLayout=step=>{layoutStep=LAYOUT_STEPS.includes(step)?step:'unmarked';};
 const acceptFrame=row=>{assert(frameRecordOK(row,frames.length)&&Buffer.byteLength(JSON.stringify([...frames,row]))<60000,'exact bounded actual frame');frames.push(row);};
 try{
  const ciWebKit=pinnedCIWebKit(webkit);assert(['native','packaged-app'].includes(surface));const expectedSource=path.resolve(__dirname,surface==='native'?'../custom_components/pilotsuite_single_action':'../pilotsuite/pilotsuite/web/app-panel');assert.equal(source,expectedSource);const expectedFiles={'/native_brain.js':surface==='native'?'native_brain.js':'brain-v7.js','/brain-scene-v5.js':surface==='native'?'shared_brain_scene.js':'brain-scene-v5.js'};assert.deepEqual(files,expectedFiles);
  // Preload exact two JS modules and authored HTML; read no arbitrary server path.
  const bytes={'/':Buffer.from(html,'utf8')};for(const p of PATHS.slice(1))bytes[p]=await fs.readFile(path.join(source,files[p]));
  const measuredAssets=Object.fromEntries(PATHS.map(p=>[p,{bytes:bytes[p].length,sha256:createHash('sha256').update(bytes[p]).digest('hex')} ]));assert(assetsOK(measuredAssets));assets=measuredAssets;
  stage='server-listen';server=http.createServer(createServerHandler(book,()=>host,bytes,track.pending));
  server.on('connection',socket=>{track.sockets.add(socket);socket.once('close',()=>track.sockets.delete(socket));socket.once('error',()=>increment(book,'serverErrors'));});
  server.on('error',()=>increment(book,'serverErrors'));server.on('clientError',(_error,socket)=>{increment(book,'serverErrors');socket.destroy();});server.on('close',()=>track.closeEvents++);
  const listening=once(server,'listening');server.listen(0,'127.0.0.1');await listening;const address=server.address();assert(address&&address.address==='127.0.0.1'&&Number.isSafeInteger(address.port)&&address.port>0);host='127.0.0.1:'+address.port;const origin='http://'+host;
  stage='browser-launch';browser=await ciWebKit.launch({timeout:15000});
  stage='context-open';context=await browser.newContext({viewport:{width:320,height:780},serviceWorkers:'block',reducedMotion:'no-preference'});page=await context.newPage();page.setDefaultTimeout(3000);
  context.on('page',other=>{if(other!==page)increment(book,'popups');});context.on('serviceworker',()=>increment(book,'serviceWorkers'));context.on('requestfailed',()=>increment(book,'requestFailed'));context.on('response',r=>{const task=observeResponse(book,page,origin,r,assets);bodyTasks.add(task);void task.then(()=>bodyTasks.delete(task),()=>{bodyTasks.delete(task);increment(book,'responseFaults');});});context.on('requestfinished',r=>observeFinished(book,page,origin,r));page.on('pageerror',()=>increment(book,'pageErrors'));page.on('crash',()=>increment(book,'pageCrashes'));page.on('websocket',()=>increment(book,'wsObserved'));
  stage='route-install';await context.route('**/*',createRouteHandler(book,page,origin));await context.routeWebSocket(()=>true,socket=>{increment(book,'wsBlocked');try{void socket.close({code:1008,reason:'authored fixture'}).catch(()=>increment(book,'routeErrors'));}catch{increment(book,'routeErrors');}});
  stage='layout';const measuredLayout=await exercise(page,origin,acceptFrame,markLayout);markLayout('final-receipt');assert(statusOK(measuredLayout));layout=measuredLayout;await Promise.all([...bodyTasks]);assert(frames.length===4&&context.pages().length===1&&page.frames().length===1&&context.serviceWorkers().length===0&&transportOK(book,assets));
 }catch(e){error=fixedError(e);if(stage==='layout')layoutFailure=layoutFailureDiagnostic(layoutStep,frames.length,e);}
 // Independently attempt EVERY owned cleanup, including earlier failures. No
 // PASS before the final actual cleanup and transport observations agree.
 const observedStage=stage,closed=await finishOwned(context,browser,server,track);await Promise.all([...bodyTasks]);
 const row={schema:'pilotsuite/authored-active-marker-layout/1',surface:['native','packaged-app'].includes(surface)?surface:null,status:'PASS_LAYOUT_ONLY',stage:'done',frames,layout,assets,transport:book,...closed,error};
 const passed=receiptPass(row)&&boundedReceipt(row);
 if(!passed){row.status='RED';row.stage=error?observedStage:'cleanup';row.error=error??'cleanup';}
 // Exact categorical receipt is bounded and contains no URL/header/body/error text.
 if(!boundedReceipt(row)){row.status='RED';row.stage='receipt';row.error='overflow';row.frames=[];}
 console.log('ATLAS_MARKER_LAYOUT_CLEANUP '+JSON.stringify(row));if(!passed&&layoutFailure)console.log('ATLAS_MARKER_LAYOUT_FAILURE '+JSON.stringify(layoutFailure));if(passed)console.log(passText(surface));return passed;
}
module.exports={browserRequestPath,serverRequestPath,createRouteHandler,createServerHandler,observeResponse,observeFinished,transport,transportOK,frameRecordOK,closeContext,closeBrowser,closeServer,finishOwned,receiptPass,boundedReceipt,runAuthoredLayoutOnly,passText,pinnedCIWebKit,layoutFailureDiagnostic};
