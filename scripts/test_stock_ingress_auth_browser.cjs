const assert=require('node:assert/strict'), {webkit}=require(process.env.PLAYWRIGHT||'playwright');
const {once}=require('node:events');
const {spawn}=require('node:child_process'), readline=require('node:readline'), fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'), python=process.env.HA_PROTOCOL_PYTHON;
const menuOnly=process.env.PILOTSUITE_AUTH_MENU_ONLY==='1';
const sharedHistoryOnly=process.env.PILOTSUITE_TEST_SHARED_DISPLAY_HISTORY==='1';

function inspectStockSelectedAtlasFrame(figure){
 const doc=figure.ownerDocument,host=figure.getRootNode().host,witness=doc.stockCameraOwnerWitness,
  panel=figure.closest('.brain-panel'),seq=host?.seq,canvases=[...figure.querySelectorAll('canvas.brain-anatomy-underlay')],
  status=panel?.querySelectorAll('.brain-mini-anatomy-status');
 if(!witness||witness.host!==host||witness.doc!==doc||!host?.isConnected||host.ha?.user?.id!==witness.actor||host.ha?.user?.is_admin!==true||doc.hidden||doc.visibilityState==='hidden'||
    host.ha?.connection!==witness.connection||witness.connection?.connected!==true||
    (witness.connection.socket??null)!==witness.socket||witness.socket&&witness.socket.readyState!==1||
    !Number.isSafeInteger(seq)||host.nativeView!=='brain'||host.offline!==false||host.closest('[hidden]')||
    !panel?.isConnected||panel.hidden||panel.closest('[hidden]')||panel.dataset.brainLevel!=='zone'||!figure.isConnected||figure.hidden||figure.dataset.anatomyMini!=='true'||
    figure.dataset.anatomyUnderlay!=='true'||canvases.length!==1||status?.length!==1||status[0].hidden||
    !/^Dieselbe anatomische Zone(?: · (?:gemeinsame PilotSuite-Zuordnung|aktuelle Zonenliste \(nicht gespeichert\)))? · Zugeordnete Entitäten auf diesem Modellsegment \(symbolisch, keine physischen Geräteorte\); Gruppen und Regelstruktur schematisch\./.test(status[0].textContent))return null;
 const canvas=canvases[0],style=doc.defaultView.getComputedStyle(canvas),box=canvas.getBoundingClientRect(),
  crumb=panel.querySelectorAll('.native-brain-crumbs [aria-current="location"] .brain-overview-swatch[data-zone-key]');
 const panelStyle=doc.defaultView.getComputedStyle(panel),panelBox=panel.getBoundingClientRect();
 if(crumb.length!==1||panelStyle.display==='none'||panelStyle.visibility!=='visible'||!(panelBox.width>0&&panelBox.height>0)||canvas.hidden||!canvas.isConnected||style.display==='none'||style.visibility!=='visible'||
    !(box.width>0&&box.height>0&&canvas.width>0&&canvas.height>0))return null;
 const selected=crumb[0].dataset.zoneKey;
 const current=()=>{try{const location=host.workspaceLocation();return host.seq===seq&&host.nativeView==='brain'&&host.offline===false&&
   host.ha?.user?.id===witness.actor&&host.ha?.user?.is_admin===true&&host.ha?.connection===witness.connection&&
   witness.connection.connected===true&&(witness.connection.socket??null)===witness.socket&&
   (!witness.socket||witness.socket.readyState===1)&&!doc.hidden&&doc.visibilityState!=='hidden'&&
   host.isConnected&&!host.closest('[hidden]')&&panel.isConnected&&!panel.hidden&&!panel.closest('[hidden]')&&
   figure.isConnected&&!figure.hidden&&figure.dataset.anatomyUnderlay==='true'&&figure.dataset.anatomyMini==='true'&&
   location?.anchor===selected&&location.room===null&&host.anchor===selected&&host.seq===seq;}catch{return false;}};
 if(!current())return null;
 // The already populated renderer has a current linked program and bound
 // buffers. Observe its existing values, without creating or changing a draw.
 const gl=canvas.getContext('webgl'),program=gl?.getParameter(gl.CURRENT_PROGRAM);
 if(!program||gl.isContextLost()||!gl.getProgramParameter(program,gl.LINK_STATUS)||
    !gl.getParameter(gl.ARRAY_BUFFER_BINDING)||!gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING))return null;
 const uniform=name=>{const location=gl.getUniformLocation(program,name);return location?gl.getUniform(program,location):null;};
 const vector=(name,length)=>{const value=uniform(name);return value?.length===length?[...value]:null;};
 const rotation=vector('rotation',4),lens=vector('lens',3),pan=vector('pan',2),
  center=vector('modelCenter',3),scale=uniform('modelScale');
 if(!rotation||!lens||!pan||!center||![...rotation,...lens,...pan,...center,scale].every(Number.isFinite)||scale<=0)return null;
 const svg=figure.querySelector('.brain-drawing'),viewBox=svg?.getAttribute('viewBox')?.split(' ').map(Number);
 if(viewBox?.length!==4||!viewBox.every(Number.isFinite)||viewBox[0]!==0||viewBox[1]!==0||viewBox[2]<=0||viewBox[3]<=0||
    lens[0]<Math.fround(3.2)||lens[0]>8||Math.abs(Math.hypot(rotation[0],rotation[1])-1)>1e-6||Math.abs(Math.hypot(rotation[2],rotation[3])-1)>1e-6)return null;
 const focal=1.15*Math.max(viewBox[2],viewBox[3]);
 if(lens[1]!==Math.fround(2*focal/viewBox[2])||lens[2]!==Math.fround(2*focal/viewBox[3]))return null;
 const buttons=[...figure.querySelectorAll('.native-brain-markers > button[data-brain-key]')],
  markers=buttons.map(el=>[el.dataset.brainKey,el.dataset.nodeType]),
  geometry=[...figure.querySelectorAll('.brain-objects circle')].map(circle=>[circle.getAttribute('r'),circle.parentNode.getAttribute('transform')]),
  layer=figure.querySelector('.brain-objects'),groups=[...layer?.children??[]],used=new Set(),keyed=[];
 if(!buttons.length||groups.length!==buttons.length||geometry.length!==buttons.length)return null;
 const pixel=value=>typeof value==='string'&&/^-?(?:\d+(?:\.\d*)?|\.\d+)px$/.test(value)?Number.parseFloat(value):NaN;
 for(const [index,button] of buttons.entries()){
  const z=button.style.zIndex;if(!/^[1-9]\d*$/.test(z)||Number(z)>groups.length||used.has(z))return null;used.add(z);
  const group=groups[Number(z)-1],circle=group?.children?.[0],raw=geometry[Number(z)-1];
  if(group?.localName!=='g'||group.parentNode!==layer||group.children.length!==1||circle?.localName!=='circle'||
     circle.parentNode!==group||circle.getAttribute('r')!==raw[0]||group.getAttribute('transform')!==raw[1])return null;
  const point=/^translate\((-?[\d.eE+-]+) (-?[\d.eE+-]+)\)$/.exec(raw[1])?.slice(1).map(Number),
   x=pixel(button.style.left),y=pixel(button.style.top);
  // Only CSS serialization of the HTML position can round; raw SVG
  // geometry stays exact. A swapped key/position never matches its circle.
  if(!point||![...point,x,y].every(Number.isFinite)||Math.abs(x-point[0])>.01||Math.abs(y-point[1])>.01)return null;
  keyed.push([...markers[index],...raw]);
 }
 const frame={anchor:selected,hue:crumb[0].querySelector('circle')?.getAttribute('fill'),markers,geometry,keyed,
  pose:{rotation,lens,pan},center,scale,vertexBytes:gl.getBufferParameter(gl.ARRAY_BUFFER,gl.BUFFER_SIZE),
  indexBytes:gl.getBufferParameter(gl.ELEMENT_ARRAY_BUFFER,gl.BUFFER_SIZE)};
 return current()&&canvases[0]===figure.querySelector('canvas.brain-anatomy-underlay')&&canvas.isConnected&&!canvas.hidden?frame:null;
}
function assertStockSelectedAtlasFrame(frame,expected){
 assert(frame,'exact current verified selected anatomical surface is ready');
 assert.equal(frame.anchor,expected.anchor);assert.equal(frame.hue,expected.hue);
 assert.equal(frame.vertexBytes,expected.vertexBytes);assert.equal(frame.indexBytes,expected.indexBytes);
 assert.deepEqual(frame.center,expected.center);assert.equal(frame.scale,expected.scale);
 assert(frame.markers.length>0&&frame.markers.every(([key,kind])=>typeof key==='string'&&key&&typeof kind==='string'&&kind));
 assert.equal(new Set(frame.markers.map(([key])=>key)).size,frame.markers.length);
 assert.equal(frame.geometry.length,frame.markers.length,'one raw geometry row per actual marker');
 assert.equal(frame.keyed.length,frame.markers.length);
 assert.deepEqual(frame.keyed.map(row=>row.slice(0,2)),frame.markers,'exact marker identity in keyed geometry');
 assert.deepEqual(frame.keyed.map(row=>JSON.stringify(row.slice(2))).sort(),frame.geometry.map(row=>JSON.stringify(row)).sort(),'every keyed raw row belongs to the exact rendered frame');
 assert(frame.geometry.every(([radius,pos])=>typeof radius==='string'&&Number(radius)>0&&Number.isFinite(Number(radius))&&
   typeof pos==='string'&&/^translate\((-?[\d.eE+-]+) (-?[\d.eE+-]+)\)$/.exec(pos)?.slice(1).every(value=>Number.isFinite(Number(value)))));
 return frame;
}
// The anatomical slot and prior arbitrary camera pose are deliberately real.
// A selected marker can be present in the exact graph yet physically hidden
// by the renderer's reachability/occlusion rule. Use only its ordinary yaw
// controls to reveal it (the same bounded policy as the genuine Mini fixture).
async function revealStockTemperatureMarker({marker,markerState,initial,readFrame,turn,settle,counts,report=()=>{}}){
 const key='sensor.native_brain_temperature';
 assert.equal(initial.markers.filter(row=>row[0]===key&&row[1]==='input').length,1,'exact configured temperature marker missing from selected geometry');
 const baseline=counts();
 const current=async()=>{
  const frame=await readFrame();
  assert.deepEqual(frame.markers,initial.markers,'temperature reveal keeps the actual selected marker roster');
  assert.equal(await marker.count(),1,'exact selected temperature marker missing or duplicated');
  const state=await markerState();
  assert(state&&typeof state.hidden==='boolean'&&typeof state.ready==='boolean','exact physical marker and selected owner are current');
  assert.equal(await marker.isVisible(),!state.hidden,'only the renderer’s deliberate hidden flag admits yaw');
  assert(state.hidden||state.ready,'visible marker is genuinely interactive');
  assert.deepEqual(counts(),baseline,'ordinary camera reveal sends no scoped read, history, action or new socket');
  return {frame,hidden:state.hidden};
 };
 let shown=await current(),turns=0;
 report(shown.hidden?'initial-renderer-hidden':'initial-visible',0);
 for(;turns<24&&shown.hidden;turns++){
  await turn();await settle();
  const next=await current();
  assert.notDeepEqual(next.frame.pose.rotation,shown.frame.pose.rotation,'ordinary yaw activation changes the actual selected camera');
  shown=next;
 }
 report(shown.hidden?'still-hidden':'visible',turns);
 assert.equal(shown.hidden,false,'exact temperature marker remains unreachable after one bounded yaw sweep');
 assert.deepEqual(counts(),baseline,'no new traffic while revealing the exact marker');
 return shown.frame;
}
function start(script,args,find){
 const isCore=script==='disposable_ha_fixture.py'||script==='menu_return_core_fixture.py';
 const fixturePath=path.join(root,'scripts',script);
 const child=spawn(isCore?python:(process.env.PYTHON||'python3'),[fixturePath,...args],
  {cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const lines=readline.createInterface({input:child.stdout});
 const ready=new Promise((ok,fail)=>{const t=setTimeout(()=>fail(Error(script+' startup timeout')),150000);child.once('exit',()=>{clearTimeout(t);fail(Error(script+' exited'));});lines.on('line',l=>{const data=find(l);if(data){clearTimeout(t);ok(data)}});});
 function ask(request,key){
  return new Promise((ok,fail)=>{
   const stop=()=>{clearTimeout(timeout);lines.off('line',receive);};
   const receive=line=>{
    if(!line.startsWith('PILOTSUITE_PROTOCOL:'))return;
    const reply=JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length));
    if(Object.hasOwn(reply,key)){stop();ok(reply);}
   };
   const timeout=setTimeout(()=>{stop();fail(Error('No isolated fixture receipt: '+key));},10000);
   lines.on('line',receive);child.stdin.write(JSON.stringify(request)+'\n');
  });
 }
 return {child,ready,ask};
}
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
(async()=>{
 const coreScript=menuOnly?'menu_return_core_fixture.py':'disposable_ha_fixture.py';
 const coreArgs=menuOnly?[process.env.PILOTSUITE_TEST_COMPANION_CHECKOUT||root]:sharedHistoryOnly?['--native-browser','--native-sidebar','--native-zone-history']:['--native-browser'];
 const fixture=start(coreScript,coreArgs,l=>l.startsWith('PILOTSUITE_PROTOCOL:')&&JSON.parse(l.slice('PILOTSUITE_PROTOCOL:'.length)));
 const dataStorage=fs.mkdtempSync('/tmp/ps-popup-fixture-');
 const actualApp=start('stock_entry_browser_fixture.py',[dataStorage,'empty'],l=>l.startsWith('{"workspace"')&&JSON.parse(l));
 let browser;
 try {
  const [data,app]=await Promise.all([fixture.ready,actualApp.ready]);
  const origin='http://127.0.0.1:'+data.port,appURL=new URL(app.workspace),ingress=appURL.pathname;
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const context=await browser.newContext({hasTouch:true,viewport:{width:393,height:852}});
  const sceneRequests=[];
  const scopedReadAudit=[];
  // Diagnostic-only normalized fixture traffic. Never retain auth/proof
  // values or raw messages. A real request is pending until its matching
  // existing server result is actually observed on that physical socket.
  const scopedTrace=[],scopedPending=new Map(),traceEpoch=performance.now(),registryEventAudit=[],browserMutationAudit=[];
  let tracePhase='ordinary',traceSocket=0,traceSequence=0;
  const traceTime=()=>Math.round(performance.now()-traceEpoch);
  const phase=name=>{tracePhase=name;scopedTrace.push({phase:name,ms:traceTime(),event:'phase'});};
  const quiet=async name=>{
   const deadline=performance.now()+8000;let last=scopedTrace.length,stable=0;
   while(performance.now()<deadline){
    await new Promise(resolve=>setTimeout(resolve,100));
    if(!scopedPending.size&&scopedTrace.length===last){if(++stable===3){phase(name);return;}}
    else{stable=0;last=scopedTrace.length;}
   }
   throw Error('bounded existing scoped read warmup did not settle: '+name);
  };
  const deviceWrites=[];
  // Scoped House assertions observe existing traffic only, with no raw payload retention.
  let houseCueWire=null,houseCueHttp=null,houseCueLastTraffic=performance.now();
  context.on('request',()=>{houseCueLastTraffic=performance.now();if(houseCueHttp!==null)houseCueHttp++;});
  let holdConfig=false,heldConfig=0,failHistory=false,historyCalls=0,failBrainRead=null,failedBrainReads=0,failZoneEvidence=null;
  let failZoneEditorRead=false,failEditorTopology=false,zoneEditorReads=0,holdHistory=false,heldHistory=null;
  const historyRequests=[];
  await context.routeWebSocket(url=>url.host===new URL(origin).host&&url.pathname==='/api/websocket',socket=>{
   const server=socket.connectToServer(),socketNumber=++traceSocket,registrySubscriptions=new Map();
   socket.onMessage(message=>{
    const request=typeof message==='string'?JSON.parse(message):null;
    if(request?.type!=='ping'){houseCueLastTraffic=performance.now();if(houseCueWire!==null)houseCueWire++;}
    if(request?.type==='subscribe_events'&&request.event_type==='entity_registry_updated'&&Number.isSafeInteger(request.id))registrySubscriptions.set(request.id,false);
    if(request?.type==='call_service'||request?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
       /^pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants|automation_yaml|native_zone_buttons|managed_scene_device_setup|managed_scene_device_grant|managed_scene_automation_link)$/.test(request?.type??''))browserMutationAudit.push(request.type);
    let scopedEntry=null;
    if(request?.type==='history/history_during_period'||/^pilotsuite_single_action\/(?:workspace|brain_topology|brain_runs|brain_overview_active_paths|brain_motion_routes|zone_activity)$/.test(request?.type??'')){
      scopedReadAudit.push({type:request.type,anchor:request.anchor??null});
      const safeID=id=>typeof id==='string'&&/^(?:sensor|binary_sensor|automation)\.[a-z0-9_]{1,128}$/.test(id);
      scopedEntry={event:'request',phase:tracePhase,sequence:++traceSequence,ms:traceTime(),socket:socketNumber,id:Number.isSafeInteger(request.id)?request.id:null,type:request.type,
       anchor:safeID(request.anchor)?request.anchor:null,fieldCount:Object.keys(request).length,fields:Object.keys(request).filter(key=>/^[a-z_]{1,64}$/.test(key)).sort(),
       entityCount:Array.isArray(request.entity_ids)?request.entity_ids.length:null,entities:Array.isArray(request.entity_ids)?request.entity_ids.filter(safeID).slice(0,8):[],
       recorderFlagsExact:request.type==='history/history_during_period'&&['include_start_time_state','significant_changes_only','minimal_response','no_attributes'].every(key=>request[key]===false),
       historySources:request.include_history_sources===true,
       historyHours:request.type==='history/history_during_period'?([6,24].includes((Date.parse(request.end_time)-Date.parse(request.start_time))/3600000)?(Date.parse(request.end_time)-Date.parse(request.start_time))/3600000:null):null};
      scopedTrace.push(scopedEntry);
    }
    if(['call_service','pilotsuite_single_action/preview','pilotsuite_single_action/confirm'].includes(request?.type))
      deviceWrites.push(request.type);
    if(holdConfig&&request?.type==='get_config'){heldConfig++;return;}
    const anchoredWorkspace=request?.type==='pilotsuite_single_action/workspace'&&!!request.anchor;
    // The Brain now reads device scope and rule parameters together; keep its
    // injected error disjoint from the zone editor's parameter-only request.
    const brainZoneRead=anchoredWorkspace&&request.include_device_scope===true&&
      request.include_rule_parameters===true&&!request.include_history_sources;
    if(anchoredWorkspace&&request.include_rule_parameters&&!request.include_device_scope){
     zoneEditorReads++;
     if(failZoneEditorRead){
      failZoneEditorRead=false;
      socket.send(JSON.stringify({id:request.id,type:'result',success:false,error:{code:'unknown_error',message:'Fixture zonal settings read failed'}}));
      return;
     }
    }
    if(request?.type==='pilotsuite_single_action/scene_existing')sceneRequests.push(request);
    if(failZoneEvidence&&request?.type==='pilotsuite_single_action/brain_runs'&&request.anchor===failZoneEvidence){
     failZoneEvidence=null;
     socket.send(JSON.stringify({id:request.id,type:'result',success:false,error:{code:'unknown_error',message:'Fixture evidence fetch failed'}}));
     return;
    }
    if(failEditorTopology&&request?.type==='pilotsuite_single_action/brain_topology'){
     failEditorTopology=false;
     socket.send(JSON.stringify({id:request.id,type:'result',success:false,error:{code:'unknown_error',message:'Fixture rule structure read failed'}}));
     return;
    }
    if(failBrainRead&&request&&(
     failBrainRead==='overview'&&request.type==='pilotsuite_single_action/workspace'&&!request.anchor||
     failBrainRead==='zone'&&brainZoneRead&&request.anchor==='binary_sensor.native_presence_0'||
     failBrainRead==='topology'&&request.type==='pilotsuite_single_action/brain_topology')){
     failBrainRead=null;failedBrainReads++;
     socket.send(JSON.stringify({id:request.id,type:'result',success:false,error:{code:'unknown_error',message:'Fixture read failure'}}));
     return;
    }
    if(request?.type==='history/history_during_period'){
     historyCalls++;historyRequests.push(request);
     if(holdHistory){
      holdHistory=false;
      heldHistory=()=>socket.send(JSON.stringify({id:request.id,type:'result',success:true,
       result:{[request.entity_ids[0]]:[{lu:Date.parse(request.start_time)/1000+60,s:'999',a:{unit_of_measurement:'°C'}}]}}));
      return;
     }
     if(failHistory){
      failHistory=false;
      socket.send(JSON.stringify({id:request.id,type:'result',success:false,error:{code:'unknown_error',message:'Fixture Recorder unavailable'}}));
      return;
     }
    }
    if(scopedEntry&&scopedEntry.id!==null)scopedPending.set(socketNumber+':'+scopedEntry.id,scopedEntry);
    server.send(message);
   });
   server.onMessage(message=>{
    // Observe actual singleton/coalesced result IDs without changing or
    // retaining any response body. Forward the original frame exactly once.
    try{
     const decoded=typeof message==='string'?JSON.parse(message):Buffer.isBuffer(message)?JSON.parse(message.toString('utf8')):null;
     for(const row of Array.isArray(decoded)?decoded:[decoded]){
      if(row?.type==='result'&&Number.isSafeInteger(row.id)){
       const key=socketNumber+':'+row.id,entry=scopedPending.get(key);
       if(entry){scopedPending.delete(key);scopedTrace.push({event:'result',phase:tracePhase,sequence:entry.sequence,ms:traceTime(),socket:socketNumber,id:row.id,success:row.success===true});}
       if(registrySubscriptions.has(row.id))registrySubscriptions.set(row.id,row.success===true);
      }
      if(row?.type==='event'&&registrySubscriptions.get(row.id)===true&&row.event?.event_type==='entity_registry_updated'&&
        row.event?.data?.action==='update'&&typeof row.event.data.entity_id==='string'&&/^automation\.[a-z0-9_]{1,128}$/.test(row.event.data.entity_id))
       registryEventAudit.push({socket:socketNumber,phase:tracePhase,ms:traceTime(),entity:row.event.data.entity_id,action:'update'});
     }
    }catch{scopedTrace.push({event:'unclassified-result-frame',phase:tracePhase,ms:traceTime()});}
    socket.send(message);
   });
  });
  await context.route(origin+'/pilot-release-test',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><title>Supervisor test frame</title><iframe title="PilotSuite" src="${ingress}" style="width:100%;height:100vh"></iframe>`}));
  await context.route(origin+ingress+'**',async route=>{
   const req=new URL(route.request().url()),res=await fetch(appURL.origin+req.pathname+req.search,{redirect:'manual'});
   const headers=Object.fromEntries(res.headers);delete headers['content-encoding'];delete headers['content-length'];
   return route.fulfill({status:res.status,headers,body:Buffer.from(await res.arrayBuffer())});
  });
  const primary=await context.newPage();await primary.goto(origin+'/pilot-release-test');
  const appFrame=primary.frameLocator('iframe[title="PilotSuite"]');
  const close=appFrame.locator('#app-release-notice[open] #app-release-close');
  if(!process.env.PILOTSUITE_AUTH_MENU_EXPECT_BASELINE){
    await appFrame.getByRole('button',{name:'Nativen Einstieg prüfen (keine Anmeldung)',exact:true}).waitFor();
    if(await close.count())await close.click();
  }
  await appFrame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).waitFor();
  if(await close.count())await close.click();
  if(!menuOnly&&!sharedHistoryOnly){
  // The old App browser/migration link was intentionally removed. The
  // secure embedded login and diagnostic must remain in this App document.
  const fallback=appFrame.getByRole('link',{name:'Diese PilotSuite im Browser öffnen',exact:true});
  const connectCard=appFrame.locator('.ps-native-connect');
  await connectCard.getByRole('heading',{name:'Home Assistant nicht verbunden',exact:true}).waitFor();
  assert.equal(await fallback.count(),0);
  assert.equal(await connectCard.getByRole('link').count(),0,'no migration or browser-launch link');
  await connectCard.getByRole('button',{name:'Nativen Einstieg prüfen (keine Anmeldung)',exact:true}).waitFor();
  await primary.setViewportSize({width:320,height:780});
  assert.equal(await connectCard.evaluate(el=>{
    const button=el.querySelector('button.ps-native-connect-action').getBoundingClientRect(),diagnostic=el.querySelector('button.ps-native-connect-diagnostic').getBoundingClientRect();
    const width=el.ownerDocument.defaultView.innerWidth;
    return button.height>=44&&diagnostic.height>=44&&button.left>=0&&button.right<=width&&diagnostic.left>=0&&diagnostic.right<=width&&button.bottom<=diagnostic.top;
  }),true);
  await primary.setViewportSize({width:393,height:852});
  const parentLocation=primary.url();
  await connectCard.evaluate(el=>{el.ownerDocument.defaultView.stockIngressFixtureDocument=el.ownerDocument;});
  // Independently exercise the supported direct, top-level browser URL.
  // This is explicit fixture navigation to the already-known test ingress,
  // not a page or native-panel redirect initiated by the product.
  const directUrl=new URL(ingress,origin);directUrl.hash='ps-native-zones';
  assert.equal(directUrl.origin,origin);assert.equal(directUrl.pathname,ingress);assert.equal(directUrl.search,'');
  assert.equal(context.pages().length,1);
  const fullApp=await context.newPage();await fullApp.goto(directUrl.href);
  assert.equal(primary.url(),parentLocation);
  assert.equal(await connectCard.evaluate(el=>el.ownerDocument.defaultView.stockIngressFixtureDocument===el.ownerDocument),true);
  await fullApp.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).waitFor();
  assert.equal(await fullApp.evaluate(()=>self===top&&!window.opener),true);
  assert.equal(await fullApp.getByRole('link',{name:'Diese PilotSuite im Browser öffnen',exact:true}).count(),0);
  const closeFull=fullApp.locator('#app-release-notice[open] #app-release-close');
  if(await closeFull.count())await closeFull.click();
  await fullApp.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).click();
  await fullApp.waitForURL(u=>u.pathname==='/auth/authorize');
  await fullApp.locator('input[name="username"]').fill(data.browser.username);
  await fullApp.locator('input[name="password"]').fill(data.browser.password);
  await fullApp.locator('input[name="password"]').press('Enter');
  await fullApp.getByRole('button',{name:/^native presence 0/}).first().waitFor({timeout:20000});
  assert.equal(new URL(fullApp.url()).hash,'#ps-native-zones');
  assert.equal(new URL(fullApp.url()).search,'');
  const restoreRoom=fullApp.getByRole('heading',{name:'Fixture Subroom One',exact:true});
  await fixture.ask({operation:'native_window_overview',value:'on'},'native_window_overview');
  const savedWindows=fullApp.getByRole('button',{name:'Nur offene Fenster',exact:true});
  await savedWindows.press('Enter');
  await fullApp.getByText('1 Zone mit offenen Fenstern',{exact:true}).waitFor();
  await fullApp.getByRole('searchbox',{name:'Habitus-Zonen suchen',exact:true}).fill('Fixture Subroom One');
  await fullApp.getByRole('button',{name:'Teilraum öffnen: Fixture Subroom One',exact:true}).press('Enter');
  await restoreRoom.waitFor();
  const originalRoom=await fullApp.evaluate(()=>history.state.psNativeZone);
  assert.deepEqual(originalRoom,{anchor:'binary_sensor.native_presence_0',room:'native_zone_00-first'});
  await fullApp.reload();
  await fullApp.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).click();
  const nextPassword=fullApp.locator('input[name="password"]');
  await nextPassword.or(restoreRoom).first().waitFor({timeout:20000});
  if(await nextPassword.isVisible()){
    await fullApp.locator('input[name="username"]').fill(data.browser.username);
    await nextPassword.fill(data.browser.password);
    await nextPassword.press('Enter');
  }
  await restoreRoom.waitFor({timeout:20000});
  assert.deepEqual(await fullApp.evaluate(()=>history.state.psNativeZone),originalRoom);
  assert.equal(new URL(fullApp.url()).search,'');
  assert.equal(new URL(fullApp.url()).hash,'#ps-native-zones');
  console.log('PASS supported same-tab reauthentication returns to the exact authorized subroom');
  await fullApp.getByRole('button',{name:'Alle Zonen',exact:true}).click();
  assert.equal(await savedWindows.getAttribute('aria-pressed'),'true');
  await fullApp.getByText('1 Zone mit offenen Fenstern',{exact:true}).waitFor();
  const resetFilters=fullApp.getByRole('button',{name:'Filter zurücksetzen',exact:true});
  const savedOverviewSearch=fullApp.getByRole('searchbox',{name:'Habitus-Zonen suchen',exact:true});
  await savedOverviewSearch.fill('presence');
  await resetFilters.press('Enter');
  assert.equal(await savedWindows.getAttribute('aria-pressed'),'false');
  assert.equal(await savedOverviewSearch.inputValue(),'presence');
  assert.equal(await savedOverviewSearch.evaluate(el=>el.getRootNode().activeElement===el),true);
  await resetFilters.waitFor({state:'hidden'});
  await fixture.ask({operation:'native_window_overview',value:'off'},'native_window_overview');
  console.log('PASS same-tab overview filter selection survives a reload and clears without removing the search');
  await fullApp.close();
  assert.equal(context.pages().length,1);assert.equal(primary.url(),parentLocation);
  assert.equal(await connectCard.evaluate(el=>el.ownerDocument.defaultView.stockIngressFixtureDocument===el.ownerDocument),true);
  const invalidReturn=await context.newPage();
  await invalidReturn.goto(origin+ingress+'?code=rejected&state=not-an-issued-state');
  await invalidReturn.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).waitFor();
  assert.equal(new URL(invalidReturn.url()).search,'');
  assert.equal(await invalidReturn.evaluate(()=>!!history.state?.psNativeZone),false);
  await invalidReturn.close();
  }
  const [login]=await Promise.all([primary.waitForEvent('popup'),appFrame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).click()]);
  await login.waitForURL(u=>u.pathname==='/auth/authorize');
  assert.equal(await login.evaluate(()=>self===top),true);
  assert.equal(new URL(login.url()).searchParams.get('code_challenge_method'),'S256');
  await login.locator('input[name="username"]').fill(data.browser.username);
  await login.locator('input[name="password"]').fill(data.browser.password);
  await login.locator('input[name="password"]').press('Enter');
  const zone=appFrame.getByRole('button',{name:/^native presence 0/}).first();
  await zone.waitFor({timeout:20000});
  if(sharedHistoryOnly){
   const ids=['sensor.native_zone_00_temperatur','sensor.native_zone_00_luftfeuchtigkeit','sensor.native_zone_00_helligkeit','sensor.native_zone_00_raumausleuchtung'],co2='sensor.native_fixture_co2';
   for(const width of [320,1280]){
    await primary.setViewportSize({width,height:900});const begin=historyRequests.length;
    await zone.click();await appFrame.getByRole('heading',{name:'native presence 0',exact:true}).waitFor();
    const grid=appFrame.locator('.metric-grid[aria-label="Zusammengefasste Zonenwerte"]');
    await grid.scrollIntoViewIfNeeded();
    for(const kind of ['temperature','humidity','illuminance','coverage']){
     const card=grid.locator(`[data-ps-metric-kind="${kind}"]`);await card.scrollIntoViewIfNeeded();
     await card.locator('.ps-inline-history-plot svg .brain-native-history-curve').waitFor({state:'attached',timeout:30000});
     assert.equal((await card.locator('svg .brain-native-history-curve').getAttribute('d')).match(/M/g).length,2);
    }
    const reading=appFrame.locator(`.ps-workspace-sensors [data-ps-sensor-reading="${co2}"]`);await reading.scrollIntoViewIfNeeded();
    const tile=appFrame.locator('.ps-workspace-sensors dl>div').filter({has:appFrame.locator(`[data-ps-sensor-reading="${co2}"]`)});
    await tile.locator('.ps-sensor-compact-history svg .brain-native-history-curve').waitFor({state:'attached',timeout:30000});
    assert.equal((await tile.locator('svg .brain-native-history-curve').getAttribute('d')).match(/M/g).length,2);
    const reads=historyRequests.slice(begin);for(const id of [...ids,co2])assert.equal(reads.flatMap(req=>req.entity_ids).filter(entity=>entity===id).length,1,id+' read once');
    assert(reads.every(req=>req.entity_ids.length<=8&&Date.parse(req.end_time)-Date.parse(req.start_time)===21600000));assert.deepEqual(deviceWrites,[]);
    assert.equal(context.pages().length,1);console.log(`App ${width}: genuine shared temperature and common-label CO2 automatic scoped Recorder charts, one read per exact entity and gap preservation`);
    await appFrame.getByRole('button',{name:'Alle Zonen',exact:true}).click();await zone.waitFor();
   }
   return;
  }
  if(menuOnly){
   const menu=appFrame.getByRole('button',{name:'Menü öffnen',exact:true});
   const appSettings=appFrame.getByText('Einstellungen',{exact:true}).filter({visible:true});
   await zone.evaluate(node=>{node.ownerDocument.defaultView.menuDocumentMarker='same-workspace';});
   await menu.click();
   await appSettings.click();
   await appFrame.getByRole('link',{name:'PilotSuite & Verbindung',exact:true}).click();
   await assertSeparateAppConnection(appFrame.locator('#ps-connection-settings'));
   await menu.click();
   await appFrame.getByRole('navigation',{name:'Arbeitsbereiche',exact:true}).getByText('Habitus-Zonen',{exact:true}).click();
   await appFrame.getByRole('link',{name:'Zonenübersicht',exact:true}).click();
   await zone.waitFor();
   const witness=await zone.evaluate(node=>{
    const doc=node.ownerDocument,panel=doc.querySelector('ps-zone-action'),connection=panel?.ha?.connection,actor=panel?.ha?.user?.id;
    doc.menuReturnWitness={panel,connection,actor};
    return !!panel&&panel.isConnected&&connection?.connected===true&&typeof actor==='string'&&actor.length>0;
   });
   assert.equal(witness,true);
   const retained=()=>zone.evaluate(node=>{
    const doc=node.ownerDocument,prior=doc.menuReturnWitness,panel=doc.querySelector('ps-zone-action');
    return !!prior&&prior.panel===panel&&panel.isConnected&&prior.connection===panel.ha?.connection&&
     prior.connection.connected===true&&prior.actor===panel.ha?.user?.id;
   });
   const beforeDiagnose=await zone.evaluate(node=>node.ownerDocument.location.hash);
   const pagesBefore=context.pages().length;
   await menu.click();
   const diag=appFrame.getByRole('link',{name:'Diagnose',exact:true});
   if(!await diag.isVisible())await appSettings.click();
   await diag.click();
   if(process.env.PILOTSUITE_AUTH_MENU_EXPECT_BASELINE==='1'){
    await appFrame.getByRole('heading',{name:'Versionen & Speicherpunkte'}).waitFor();
    await appFrame.getByRole('link',{name:'Zurück zum System'}).click();
    if(await legacyDisclosure.count())await legacyDisclosure.click();
    await appFrame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).waitFor();
    console.log('REPRO Alpha124 full-document Diagnose → return loses the authenticated App workspace');
    return;
   }
   const utility=appFrame.locator('main > section.ps-app-utility-in-flow[aria-label="Diagnose"]');
   const inner=utility.frameLocator('iframe[title="Diagnose"]');
   await inner.getByRole('heading',{name:'Versionen & Speicherpunkte'}).waitFor();
   assert.equal(await inner.getByRole('link',{name:'Zurück zum System',exact:true}).isVisible(),false);
   const back=utility.getByRole('button',{name:'Zurück zu PilotSuite',exact:true});
   await back.waitFor();assert.equal(await back.count(),1);
   await back.click();
   await utility.waitFor({state:'hidden'});
   await zone.waitFor();
   assert.equal(await zone.evaluate(node=>node.ownerDocument.location.hash),beforeDiagnose);
   assert.equal(await retained(),true);
   assert.equal(context.pages().length,pagesBefore);
   assert.equal(await zone.evaluate(node=>node.ownerDocument.defaultView.menuDocumentMarker),'same-workspace');
   assert.equal(await appFrame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).count(),0);
   await menu.click();
   const styxMenu=appFrame.locator('details.ps-sidebar-styx');
   if(!await styxMenu.evaluate(el=>el.open))await styxMenu.locator('summary').click();
   await styxMenu.getByRole('link',{name:'Chat',exact:true}).click();
   await appFrame.frameLocator('dialog[open] iframe[title="Styx"]').getByRole('link',{name:'Zu den Habituszonen'}).waitFor();
   await primary.evaluate(()=>history.back());
   await appFrame.locator('dialog[open]').waitFor({state:'hidden'});
   await zone.waitFor();
   assert.equal(await zone.evaluate(node=>node.ownerDocument.defaultView.menuDocumentMarker),'same-workspace');
   assert.deepEqual(deviceWrites,[]);
   console.log('PASS actual Core authentication: native menu, Diagnose return and Styx browser Back retain the same App document');
   return;
  }

  const zoneWindow=zone.locator('.ps-zone-window-status');
  const anyOpenWindow=appFrame.locator('ul.ps-zone-list .ps-zone-window-status:visible');
  await zoneWindow.waitFor({state:'attached'});
  assert.equal(await anyOpenWindow.count(),0,'unassigned open contact does not create an overview status');
  const setOverviewWindow=async value=>await fixture.ask(
    {operation:'native_window_overview',value},'native_window_overview');
  await setOverviewWindow('on');
  await zoneWindow.getByText('Fenster offen',{exact:true}).waitFor();
  assert.equal(await anyOpenWindow.count(),1);
  await setOverviewWindow('restored');
  await zoneWindow.waitFor({state:'hidden'});
  await setOverviewWindow('on');
  await zoneWindow.waitFor({state:'visible'});
  const windowFilter=appFrame.getByRole('button',{name:'Nur offene Fenster',exact:true});
  const windowBadge=windowFilter.locator('.ps-zone-filter-count');
  await windowBadge.filter({hasText:/^1$/}).waitFor();
  assert.equal(await windowFilter.getAttribute('aria-description'),'1 Zone hat offene Fenster');
  await primary.setViewportSize({width:320,height:780});
  assert.equal(await windowFilter.evaluate(el=>{
    const row=el.parentElement.getBoundingClientRect(),box=el.getBoundingClientRect(),first=el.parentElement.firstElementChild.getBoundingClientRect();
    return box.height>=44&&box.top>=first.bottom&&Math.abs(box.left-row.left)<=1&&Math.abs(box.right-row.right)<=1;
  }),true);
  await windowFilter.press('Enter');
  await appFrame.getByText('1 Zone mit offenen Fenstern',{exact:true}).waitFor();
  assert.equal(await appFrame.locator('ul.ps-zone-list>li:not([hidden])').count(),1);
  await zone.focus();
  await setOverviewWindow('off');
  await zoneWindow.waitFor({state:'hidden'});
  await appFrame.getByText('Keine passende Zone mit offenen Fenstern.',{exact:true}).waitFor();
  await windowBadge.waitFor({state:'hidden'});
  assert.equal(await windowFilter.getAttribute('aria-description'),null);
  assert.equal(await windowFilter.evaluate(el=>el.getRootNode().activeElement===el),true);
  await windowFilter.press('Enter');
  assert.equal(await appFrame.locator('ul.ps-zone-list>li:not([hidden])').count(),13);
  console.log('PASS window filter stays current when a contact closes and preserves keyboard focus');
  const overviewClimate=zone.locator('.ps-zone-climate-summary');
  const overviewTemperature=overviewClimate.locator('[data-ps-sensor-reading="sensor.native_zone_00_temperatur"]');
  await overviewTemperature.getByText('20,5 °C',{exact:true}).waitFor();
  assert.equal(await overviewClimate.locator('[data-ps-sensor-reading="sensor.native_zone_00_partroom_temperature"]').count(),0);
  const setOverviewTemperature=async value=>await fixture.ask(
    {operation:'native_workspace_reading',scope:'zone',value},'native_workspace_reading');
  await setOverviewTemperature('valid');
  await overviewTemperature.getByText('21,4 °C',{exact:true}).waitFor();
  await setOverviewTemperature('unit_mismatch');
  await overviewTemperature.waitFor({state:'hidden'});
  await setOverviewTemperature('baseline');
  await overviewTemperature.getByText('20,5 °C',{exact:true}).waitFor();
  const overviewHumidity=overviewClimate.locator('[data-ps-sensor-reading="sensor.native_zone_00_luftfeuchtigkeit"]');
  await overviewHumidity.getByText('48 %',{exact:true}).waitFor();
  await fixture.ask({operation:'native_workspace_reading',scope:'humidity',value:'humid'},'native_workspace_reading');
  await overviewHumidity.getByText('53 %',{exact:true}).waitFor();
  await primary.setViewportSize({width:320,height:780});
  const climateLayout=await overviewClimate.evaluate(el=>{
    const nodes=[...el.querySelectorAll('.ps-zone-climate-item')],boxes=nodes.map(n=>n.getBoundingClientRect());
    return {boxes:boxes.map(box=>({left:box.left,right:box.right,top:box.top})),width:el.ownerDocument.defaultView.innerWidth,
      weights:[...el.querySelectorAll('[data-ps-sensor-reading]')].map(n=>Number(getComputedStyle(n).fontWeight))};
  });
  const [outside,inside]=climateLayout.boxes;
  assert.ok(outside&&inside&&outside.right<=inside.left+1&&inside.right<=climateLayout.width+1&&
    Math.abs(outside.top-inside.top)<=1&&climateLayout.weights.every(weight=>weight>=650),JSON.stringify(climateLayout));
  console.log('PASS overview shows exact dashboard reference temperature and humidity with readable mobile hierarchy');
  const overviewMedia=zone.locator('.ps-zone-media-status');
  const mediaInOverview=appFrame.locator('ul.ps-zone-list .ps-zone-media-status:visible');
  await overviewMedia.getByText('Wiedergabe gemeldet',{exact:true}).waitFor();
  assert.equal(await mediaInOverview.count(),1,'only an explicitly assigned speaker appears; no switch needs to be on');
  const setPeer=async value=>assert.equal((await fixture.ask(
    {operation:'native_media_overview_peer',value},'native_media_overview_peer')).calls,0);
  await setPeer('playing');
  assert.equal(await mediaInOverview.count(),1,'unassigned playing speaker is not inferred from its name');
  assert.equal(await appFrame.getByText('Nicht zugeordnet',{exact:false}).count(),0);
  await setPeer('idle');
  const setOverviewMedia=async value=>assert.equal((await fixture.ask(
    {operation:'native_media_observation',value},'native_media_observation')).calls,0);
  await setOverviewMedia('playing');
  await overviewMedia.getByText('Wiedergabe gemeldet · Isolierter Titel',{exact:true}).waitFor();
  await setOverviewMedia('paused');
  await overviewMedia.waitFor({state:'hidden'});
  await setOverviewMedia('assumed');
  assert.equal(await overviewMedia.isVisible(),false);
  await setOverviewMedia('plain');
  await overviewMedia.getByText('Wiedergabe gemeldet',{exact:true}).waitFor();
  assert.equal(await mediaInOverview.count(),1);
  const musicFilter=appFrame.getByRole('button',{name:'Nur Zonen mit Wiedergabe',exact:true});
  const musicBadge=musicFilter.locator('.ps-zone-filter-count');
  await musicBadge.filter({hasText:/^1$/}).waitFor();
  assert.equal(await musicFilter.getAttribute('aria-description'),'1 Zone meldet Wiedergabe');
  await primary.setViewportSize({width:320,height:780});
  const filterGroup=appFrame.locator('.ps-zone-filter-chips');
  assert.equal(await filterGroup.evaluate(el=>{
    const a=el.children[0].getBoundingClientRect(),b=el.children[1].getBoundingClientRect();
    const status=el.parentElement.querySelector('[role=status]').getBoundingClientRect();
    return a.height>=44&&b.height>=44&&a.right<=b.left&&b.right<=el.ownerDocument.defaultView.innerWidth&&status.bottom<=a.top;
  }),true,'narrow phone: side-by-side filter chips are touch-sized and clear of the count');
  await musicFilter.press('Enter');
  await appFrame.getByText('1 Zone mit gemeldeter Wiedergabe',{exact:true}).waitFor();
  assert.equal(await appFrame.locator('ul.ps-zone-list>li:not([hidden])').count(),1);
  await zone.focus();
  await setOverviewMedia('paused');
  await appFrame.getByText('Keine passende Zone mit gemeldeter Wiedergabe.',{exact:true}).waitFor();
  await musicBadge.waitFor({state:'hidden'});
  assert.equal(await musicFilter.getAttribute('aria-description'),null);
  assert.equal(await musicFilter.evaluate(el=>el.getRootNode().activeElement===el),true);
  await setOverviewMedia('plain');
  await appFrame.getByText('1 Zone mit gemeldeter Wiedergabe',{exact:true}).waitFor();
  await musicFilter.press('Enter');
  assert.equal(await appFrame.locator('ul.ps-zone-list>li:not([hidden])').count(),13);
  console.log('PASS counts reflect only actual explicitly assigned zone states, hide when none, and preserve focus');
  const zoneSearch=appFrame.getByRole('searchbox',{name:'Habitus-Zonen suchen',exact:true});
  const visibleZoneCards=appFrame.locator('ul.ps-zone-list>li:not([hidden])');
  assert.equal(await visibleZoneCards.count(),13);
  const zoneListHistory=await primary.evaluate(()=>history.length);
  const zoneListHash=await appFrame.locator('html').evaluate(el=>el.ownerDocument.location.hash);
  await primary.setViewportSize({width:320,height:780});
  await zoneSearch.fill('  NÁTIVE   12  ');
  await appFrame.getByText('1 von 13 Zonen',{exact:true}).waitFor();
  assert.equal(await visibleZoneCards.count(),1);
  const filteredZone=visibleZoneCards.locator('.ps-zone-open').filter({hasText:/native presence 12/});
  await filteredZone.waitFor();
  const clearZones=appFrame.getByRole('button',{name:'Suche leeren',exact:true});
  for(const control of [zoneSearch,clearZones])assert.equal(await control.evaluate(el=>{
   const box=el.getBoundingClientRect();
   return box.width>0&&box.height>=44&&box.left>=0&&box.right<=el.ownerDocument.defaultView.innerWidth;
  }),true,'search controls fit a narrow phone and retain touch-sized targets');
  assert.equal(await primary.evaluate(()=>history.length),zoneListHistory);
  assert.equal(await appFrame.locator('html').evaluate(el=>el.ownerDocument.location.hash),zoneListHash);
  await zoneSearch.fill('keine bestätigte fixture zone');
  await appFrame.getByText('Keine passende Habitus-Zone.',{exact:true}).waitFor();
  assert.equal(await visibleZoneCards.count(),0);
  await clearZones.click();
  await zone.waitFor();
  assert.equal(await visibleZoneCards.count(),13);
  assert.equal(await zoneSearch.evaluate(el=>el.getRootNode().activeElement===el),true);
  await zoneSearch.fill('Fixture Subroom One');
  const roomResult=appFrame.getByRole('button',{name:'Teilraum öffnen: Fixture Subroom One',exact:true});
  await roomResult.waitFor();
  assert.equal(await visibleZoneCards.count(),1);
  await visibleZoneCards.first().locator('.ps-zone-search-rooms-label').getByText('Teilräume',{exact:true}).waitFor();
  assert.equal(await roomResult.evaluate(el=>{
    const rect=el.getBoundingClientRect();return rect.height>=44&&rect.left>=0&&rect.right<=el.ownerDocument.defaultView.innerWidth;
  }),true);
  await roomResult.press('Enter');
  await appFrame.getByRole('heading',{name:'Fixture Subroom One',exact:true}).waitFor();
  await appFrame.getByRole('button',{name:'Alle Zonen',exact:true}).press('Enter');
  await zoneSearch.waitFor();
  assert.equal(await zoneSearch.inputValue(),'Fixture Subroom One');
  await clearZones.click();
  assert.equal(await visibleZoneCards.count(),13);
  console.log('PASS overview search opens an assigned subroom directly and preserves the query on return');
  await zoneSearch.fill('native 12 ZZ Fixture Leuchte 7');
  assert.equal(await appFrame.getByRole('button',{name:/Lichtkarte öffnen: ZZ Fixture Leuchte 7/}).count(),0);
  await zoneSearch.fill('LÉUCHTE 7');
  const globalLight=appFrame.getByRole('button',{name:'Lichtkarte öffnen: ZZ Fixture Leuchte 7 · native presence 0',exact:true});
  await globalLight.waitFor();
  assert.equal(await visibleZoneCards.count(),1);
  assert.equal(await globalLight.evaluate(el=>{
    const rect=el.getBoundingClientRect();return rect.height>=44&&rect.left>=0&&rect.right<=el.ownerDocument.defaultView.innerWidth;
  }),true);
  await globalLight.press('Enter');
  const globalLightCard=appFrame.locator('ps-zone-action[data-ps-device-card]').filter({
    has:appFrame.getByRole('heading',{name:'ZZ Fixture Leuchte 7',exact:true})});
  await globalLightCard.waitFor();
  assert.equal(await globalLightCard.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal((await fixture.ask({operation:'native_light_audit'},'native_light_calls')).native_light_calls,0);
  await appFrame.getByRole('button',{name:'Alle Zonen',exact:true}).press('Enter');
  assert.equal(await zoneSearch.inputValue(),'LÉUCHTE 7');
  await clearZones.click();
  console.log('PASS overview finds an assigned light across zones and opens its card without sending a command');
  await zoneSearch.fill('Fixture Relay Search');
  assert.equal(await visibleZoneCards.count(),0,'ordinary switches are not presented as outlets');
  await zoneSearch.fill('Fixture Socket Search');
  const globalOutlet=appFrame.getByRole('button',{name:'Steckdosenkarte öffnen: ZZ Fixture Socket Search · native presence 1',exact:true});
  await globalOutlet.waitFor();
  assert.equal(await visibleZoneCards.count(),1);
  const beforeOutletOpen=deviceWrites.length;
  await globalOutlet.press('Enter');
  const globalOutletCard=appFrame.locator('ps-zone-action[data-ps-device-card]').filter({
    has:appFrame.getByRole('heading',{name:'ZZ Fixture Socket Search',exact:true})});
  await globalOutletCard.waitFor();
  assert.equal(await globalOutletCard.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal(deviceWrites.length,beforeOutletOpen,'opening a device from search is read-only');
  await appFrame.getByRole('button',{name:'Alle Zonen',exact:true}).press('Enter');
  assert.equal(await zoneSearch.inputValue(),'Fixture Socket Search');
  await clearZones.click();
  console.log('PASS overview opens the correctly assigned outlet; an ordinary switch is not an outlet search result');
  await zoneSearch.fill('Fixture subroom temperature');
  assert.equal(await appFrame.locator('.ps-zone-search-devices[data-search-device-kind="history"]:visible').count(),0);
  await zoneSearch.fill('Fixture zone temperature');
  const globalHistory=appFrame.getByRole('button',{name:'Verlauf öffnen: Fixture zone temperature · native presence 0',exact:true});
  await globalHistory.waitFor();
  assert.equal(await visibleZoneCards.count(),1);
  const oldHistoryCount=historyCalls;
  await globalHistory.press('Enter');
  await appFrame.getByRole('heading',{name:'Fixture zone temperature',exact:true}).waitFor();
  const zoneHistory=appFrame.getByRole('region',{name:'Aufgezeichneter Verlauf',exact:true});
  await zoneHistory.getByText(/^(Verlauf geladen\.|Keine Messwerte mit passender Einheit aufgezeichnet\.)$/).waitFor();
  assert.equal(historyCalls,oldHistoryCount+1);
  assert.deepEqual(historyRequests.at(-1).entity_ids,['sensor.native_zone_00_temperatur']);
  await primary.evaluate(()=>history.back());
  assert.equal(await zoneSearch.inputValue(),'Fixture zone temperature');
  await clearZones.click();
  console.log('PASS overview opens Recorder history of the exact explicit zone sensor and retains the search on Back');
  await zoneSearch.fill('Native Room Scene Fixture');
  assert.equal(await appFrame.locator('.ps-zone-search-devices[data-search-device-kind="scene"]:visible').count(),0);
  await zoneSearch.fill('native 0 Native Scene Fixture');
  const globalScene=appFrame.getByRole('button',{name:'Szenenkarte öffnen: Native Scene Fixture · native presence 0',exact:true});
  await globalScene.waitFor();
  assert.equal(await visibleZoneCards.count(),1);
  const sceneCountBeforeJump=sceneRequests.length, beforeSceneJump=deviceWrites.length;
  await globalScene.press('Enter');
  const globalSceneCard=appFrame.locator('section[data-ps-scene-order]').filter({
    has:appFrame.getByRole('heading',{name:'Native Scene Fixture',exact:true})});
  await globalSceneCard.waitFor();
  assert.equal(await globalSceneCard.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal(deviceWrites.length,beforeSceneJump);
  assert.equal(sceneRequests.length,sceneCountBeforeJump);
  assert.equal(await globalSceneCard.getByRole('button',{name:/Jetzt starten/}).count(),0);
  await appFrame.getByRole('button',{name:'Alle Zonen',exact:true}).press('Enter');
  assert.equal(await zoneSearch.inputValue(),'native 0 Native Scene Fixture');
  await clearZones.click();
  console.log('PASS overview opens the correctly scoped scene card without preview or activation');
  await zoneSearch.fill('Fixture Thermostat');
  const globalThermostat=appFrame.getByRole('button',{name:'Thermostatkarte öffnen: Fixture Thermostat · native presence 0',exact:true});
  await globalThermostat.waitFor();
  assert.equal(await visibleZoneCards.count(),1);
  await globalThermostat.press('Enter');
  const globalClimate=appFrame.locator('article[data-ps-climate-card]').filter({
    has:appFrame.getByRole('heading',{name:'Fixture Thermostat',exact:true})});
  await globalClimate.waitFor();
  assert.equal(await globalClimate.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.deepEqual(await globalClimate.locator('dt:visible').allTextContents(),['Ist','Soll']);
  assert.equal(await globalClimate.getByText('Gemeldeter Sollbereich',{exact:true}).isVisible(),false);
  assert.deepEqual(await globalClimate.locator('dd:visible').allTextContents(),['19 °C','20 °C']);
  assert.deepEqual((await fixture.ask({operation:'native_thermostat_observation',value:'read_only'},'native_thermostat_observation')).calls,[]);
  await appFrame.getByRole('button',{name:'Alle Zonen',exact:true}).press('Enter');
  assert.equal(await zoneSearch.inputValue(),'Fixture Thermostat');
  await clearZones.click();
  console.log('PASS overview opens the exact assigned thermostat card without editing its setpoint');
  await zoneSearch.fill('Native Vacuum Fixture');
  const globalVacuum=appFrame.getByRole('button',{name:'Saugerkarte öffnen: Native Vacuum Fixture · native presence 0',exact:true});
  await globalVacuum.waitFor();
  assert.equal(await visibleZoneCards.count(),1);
  await globalVacuum.press('Enter');
  const globalVacuumCard=appFrame.locator('section[data-ps-vacuum-card]').filter({
    has:appFrame.getByRole('heading',{name:'Native Vacuum Fixture',exact:true})});
  await globalVacuumCard.waitFor();
  assert.equal(await globalVacuumCard.evaluate(el=>el.getRootNode().activeElement===el),true);
  await globalVacuumCard.getByText('An der Ladestation',{exact:true}).waitFor();
  assert.deepEqual(await fixture.ask({operation:'native_vacuum_audit'},'native_vacuum_submissions'),
    {native_vacuum_submissions:[],state:'docked'});
  await appFrame.getByRole('button',{name:'Alle Zonen',exact:true}).press('Enter');
  assert.equal(await zoneSearch.inputValue(),'Native Vacuum Fixture');
  await clearZones.click();
  console.log('PASS overview opens the assigned cleaning robot card without starting a command');
  const zoneFavorite=appFrame.getByRole('button',{name:'Favorit: native presence 12',exact:true});
  assert.equal(await zoneFavorite.evaluate(el=>{
    const r=el.getBoundingClientRect();return r.width>=44&&r.height>=44&&r.right<=el.ownerDocument.defaultView.innerWidth;
  }),true);
  await zoneFavorite.press('Enter');
  assert.equal(await zoneFavorite.getAttribute('aria-pressed'),'true');
  assert.equal(await zoneFavorite.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.match(await visibleZoneCards.first().locator('.ps-zone-open').textContent(),/native presence 12/);
  assert.equal(await visibleZoneCards.count(),13);
  assert.equal(await appFrame.locator('html').evaluate(el=>el.ownerDocument.location.hash),zoneListHash);
  await primary.setViewportSize({width:393,height:852});
  const zoneEvidence=appFrame.locator('details.ps-zone-runs');
  const openEvidence=async()=>{
   await zoneEvidence.locator(':scope > summary').waitFor();
   assert.equal(await zoneEvidence.evaluate(el=>el.open),true,'modern zone evidence is automatically opened on entry');
  };
  // The initial automatic shared Mini-Brain/evidence request must fail for
  // the newly selected exact zone, not a previous zone or a manual toggle.
  failZoneEvidence='binary_sensor.native_presence_1';
  await appFrame.getByRole('button',{name:/^native presence 1(?:\s|$)/}).click();
  await openEvidence();
  await zoneEvidence.getByText('Regelspuren für diese Zone konnten nicht abgerufen werden.',{exact:true}).waitFor();
  assert.equal(failZoneEvidence,null,'initial exact zone read consumed the injected failure');
  assert.equal(await zoneEvidence.locator('.ps-run-check time').count(),0,'a failed read has no successful timestamp');
  await zoneEvidence.getByRole('button',{name:'Regelspuren aktualisieren',exact:true}).press('Enter');
  await zoneEvidence.getByText('Keine bestätigte Regelspur in den letzten 15 Minuten.',{exact:true}).waitFor();
  assert.equal(await zoneEvidence.getByRole('button',{name:'Regelspuren aktualisieren',exact:true})
    .evaluate(el=>el.getRootNode().activeElement===el),true);
  const checkedAt=zoneEvidence.locator('.ps-run-check time[datetime]');
  await checkedAt.waitFor();
  const checkedIso=await checkedAt.getAttribute('datetime');
  assert.ok(Math.abs(Date.now()-Date.parse(checkedIso))<30000);
  await zoneEvidence.getByText(/0 Spuren angezeigt/).waitFor();
  await appFrame.getByRole('button',{name:'Alle Zonen',exact:true}).click();
  await zone.waitFor();
  assert.equal(await zoneFavorite.getAttribute('aria-pressed'),'true','favorite survives leaving and returning to overview');
  assert.match(await visibleZoneCards.first().locator('.ps-zone-open').textContent(),/native presence 12/);
  await zoneFavorite.press('Enter');
  assert.equal(await zoneFavorite.getAttribute('aria-pressed'),'false');
  assert.doesNotMatch(await visibleZoneCards.first().locator('.ps-zone-open').textContent(),/native presence 12/);

  const marker=appFrame.locator('ul.ps-zone-list [data-ps-presence-anchor="binary_sensor.native_presence_0"]');
  async function presence(value,expected,node){
   fixture.child.stdin.write(JSON.stringify({operation:'native_workspace_presence',value})+'\n');
   await node.filter({hasText:new RegExp('^'+expected+'$')}).waitFor({state:'attached'});
  }
  assert.equal(await marker.textContent(),'Anwesend');
  const presenceSymbol=()=>marker.evaluate(el=>getComputedStyle(el,'::before').borderStyle);
  assert.equal(await presenceSymbol(),'solid','confirmed presence has a solid indicator');
  await presence('off','Nicht anwesend',marker);
  assert.equal(await presenceSymbol(),'solid','confirmed absence uses a solid empty outline');
  await presence('unknown','Anwesenheit unbekannt',marker);
  assert.equal(await presenceSymbol(),'dashed','unknown is visually distinct from confirmed absence without relying on color');
  assert.equal(await marker.evaluate(el=>getComputedStyle(el).outlineStyle),'dashed');
  await presence('off','Nicht anwesend',marker);
  await presence('restored','Anwesenheit unbekannt',marker);
  await presence('on','Anwesend',marker);
  const occupiedFilter=appFrame.getByRole('button',{name:'Nur anwesende Zonen',exact:true});
  await occupiedFilter.click();
  await zoneSearch.fill('native 0');
  await visibleZoneCards.locator('.ps-zone-open').filter({hasText:/native presence 0/}).focus();
  await presence('unknown','Anwesenheit unbekannt',marker);
  assert.equal(await zone.isVisible(),false);
  assert.equal(await occupiedFilter.evaluate(el=>el.getRootNode().activeElement===el),true);
  await appFrame.getByText(/1 mit unbekannter Anwesenheit/).waitFor();
  await presence('on','Anwesend',marker);
  assert.equal(await zone.isVisible(),true);
  assert.equal(await appFrame.locator('html').evaluate(el=>el.ownerDocument.location.hash),zoneListHash);
  await occupiedFilter.click();
  await clearZones.click();
  assert.equal(await visibleZoneCards.count(),13);
  await zone.click();
  const zoneDevice=appFrame.getByRole('heading',{name:/native light 0/});
  await zoneDevice.waitFor();
  const zoneReading=appFrame.locator('dd[data-ps-sensor-reading="sensor.native_zone_00_temperatur"]');
  const reading=async(scope,value,node,expected)=>{
   await fixture.ask({operation:'native_workspace_reading',scope,value},'native_workspace_reading');
   await node.filter({hasText:expected}).waitFor();
  };
  await zoneReading.filter({hasText:/^20,5 °C$/}).waitFor();
  const sensors=appFrame.locator('.ps-workspace-sensors');
  // Nested per-sensor report timestamps have their own disclosure; only
  // the existing enclosing sensor roster summary is the target here.
  const sensorSummary=sensors.locator(':scope > summary').filter({hasText:/^Weitere Sensorwerte$/});
  await sensorSummary.waitFor();assert.equal(await sensorSummary.count(),1);
  assert.equal(await sensors.evaluate(el=>el.open),true,'sensor values and visible histories open automatically');
  const searchSensors=sensors.getByRole('searchbox',{name:'Sensorwerte suchen',exact:true});
  await searchSensors.waitFor();
  await primary.setViewportSize({width:320,height:852});
  await searchSensors.fill('ubersicht 6');
  await sensors.getByRole('status').filter({hasText:/^1 von /}).waitFor();
  const sensorRows=sensors.locator('dl>div:visible');
  assert.equal(await sensorRows.count(),1);
  assert.match(await sensorRows.first().textContent(),/Übersicht Fixture 6/);
  assert.equal(await sensorRows.first().evaluate(el=>el.getBoundingClientRect().right<=el.ownerDocument.defaultView.innerWidth),true);
  await searchSensors.fill('not a matching sensor');
  await sensors.getByRole('status').filter({hasText:'Keine passenden Sensorwerte.'}).waitFor();
  assert.equal(await sensorRows.count(),0);
  await sensors.getByRole('button',{name:'Suche leeren',exact:true}).click();
  assert.ok(await sensorRows.count()>6);
  assert.equal(await searchSensors.evaluate(el=>el.getRootNode().activeElement===el),true);
  await sensorSummary.click();
  assert.equal(await sensors.evaluate(el=>el.open),false,'the user can deliberately collapse the sensor list');
  await primary.setViewportSize({width:393,height:852});
  const brainLink=appFrame.getByRole('button',{name:'Diese Zone im Brain',exact:true});
  await brainLink.focus();
  for(const [value,expected] of [
   ['unavailable',/^Nicht verfügbar$/],['restored',/^Nicht bestätigt$/],
   ['assumed',/^Nicht bestätigt$/],['unit_mismatch',/^Einheit geändert$/],['valid',/^21,4 °C$/]
  ])await reading('zone',value,zoneReading,expected);
  assert.equal(await brainLink.evaluate(el=>el.getRootNode().activeElement===el),true);
  const current=key=>appFrame.locator(key==='zones'
   ?'#ps-main-navigation .ps-sidebar-zones a[href="#ps-native-zones"]'
   :`#ps-main-navigation a[href="#ps-native-${key}"]`).getAttribute('aria-current');
  const appHash=()=>appFrame.locator('html').evaluate(el=>el.ownerDocument.location.hash);
  const zoneSidebar=appFrame.locator('#ps-main-navigation .ps-sidebar-zones');
  const currentZoneButtons=zoneSidebar.locator('button[data-zone-anchor][aria-current]');
  const checkZoneNavigation=async(anchor='binary_sensor.native_presence_0')=>{
   assert.equal(await appFrame.locator('#ps-main-navigation .ps-sidebar-zone-editor a[href="#ps-native-zones"][aria-current]').count(),0,'Editor fallback is never another current zone entry');
   if(anchor===null){
    await zoneSidebar.locator('a[href="#ps-native-zones"][aria-current="page"]').waitFor({state:'attached'});
    assert.equal(await currentZoneButtons.count(),0,'overview is the only selected zone entry');
    return;
   }
   await zoneSidebar.locator('button[data-zone-anchor="'+anchor+'"][aria-current="location"]').waitFor({state:'attached'});
   assert.equal(await current('zones'),null,'overview must not also be current in a selected zone');
   assert.equal(await currentZoneButtons.count(),1,'exactly one zone entry is current');
   assert.equal(await currentZoneButtons.first().getAttribute('data-zone-anchor'),anchor);
  };
  await checkZoneNavigation();
  failZoneEditorRead=true;
  await appFrame.getByRole('button',{name:'Automationen und Szenen dieser Zone',exact:true}).click();
  await appFrame.getByText(/^Diese Zone konnte nicht geladen werden/).waitFor();
  await appFrame.getByRole('button',{name:'Zur Zone',exact:true}).waitFor();
  const ruleRetryReads=zoneEditorReads;
  const ruleRetryHistory=await primary.evaluate(()=>history.length);
  await appFrame.getByRole('button',{name:'Erneut versuchen',exact:true}).click();
  assert.equal(await primary.evaluate(()=>history.length),ruleRetryHistory);

  await appFrame.getByRole('heading',{name:'Automationseditor · native presence 0',exact:false}).waitFor();
  assert.equal(await current('rules'),'page');
  assert.equal(await appHash(),'#ps-native-rules');
  const editorNav=appFrame.getByRole('navigation',{name:'Zonen-Navigation: native presence 0',exact:true});
  await editorNav.getByRole('button',{name:'Zur Zone',exact:true}).waitFor();
  assert.equal(zoneEditorReads,ruleRetryReads+1);
  await editorNav.getByRole('button',{name:'Andere Zone wählen',exact:true}).waitFor();
  await editorNav.getByRole('button',{name:'Andere Zone wählen',exact:true}).click();
  const zonePicker=appFrame.getByRole('searchbox',{name:'Habitus-Zonen suchen',exact:true});
  await zonePicker.waitFor();
  assert.equal(await zonePicker.inputValue(),'');
  assert.equal(await appFrame.getByRole('button',{name:'Nur anwesende Zonen',exact:true}).count(),0);
  await zonePicker.fill('native 12');
  await visibleZoneCards.getByRole('button',{name:/^native presence 12/}).press('Enter');
  const otherRules=appFrame.getByRole('navigation',{name:'Zonen-Navigation: native presence 12',exact:true});
  await otherRules.waitFor();
  const emptyRuleNotice=appFrame.locator('.ps-editor-notice[data-notice=empty]').filter({
    hasText:'Keine bestätigten Automationen'});
  await emptyRuleNotice.waitFor();
  await primary.setViewportSize({width:320,height:852});
  assert.equal(await emptyRuleNotice.evaluate(el=>el.scrollWidth<=el.clientWidth&&
    el.getBoundingClientRect().right<=el.ownerDocument.defaultView.innerWidth),true);
  assert.equal(await appFrame.getByRole('button',{name:'Regelstruktur erneut laden',exact:true}).count(),0);
  await primary.setViewportSize({width:393,height:852});
  assert.equal(await appFrame.getByRole('navigation',{name:'In dieser Ansicht springen',exact:true}).count(),0);
  await otherRules.getByRole('button',{name:'Andere Zone wählen',exact:true}).click();
  await zonePicker.waitFor();
  assert.equal(await zonePicker.inputValue(),'');
  failEditorTopology=true;
  await visibleZoneCards.getByRole('button',{name:/^native presence 0/}).press('Enter');
  await editorNav.waitFor();
  const failedStructure=appFrame.locator('.ps-editor-notice[data-notice=unavailable]');
  await failedStructure.getByText('Abruf fehlgeschlagen',{exact:true}).waitFor();
  assert.equal(await appFrame.getByRole('heading',{name:'Native Scene Fixture',exact:true}).count(),1);
  const scenePin=appFrame.getByRole('button',{name:'Szenenfavorit: Native Room Scene Fixture',exact:true});
  await primary.setViewportSize({width:320,height:852});
  assert.equal(await scenePin.evaluate(el=>{
    const rect=el.getBoundingClientRect(),card=el.closest('section'),title=card.querySelector('h3').getBoundingClientRect();
    const action=card.querySelector('.ps-scene-submit').getBoundingClientRect();
    return rect.width>=44&&rect.height>=44&&rect.left>=title.right&&rect.right<=el.ownerDocument.defaultView.innerWidth&&action.top>=rect.bottom;
  }),true);
  await scenePin.press('Enter');
  assert.equal(await scenePin.getAttribute('aria-pressed'),'true');
  assert.equal(await scenePin.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal(sceneRequests.length,0,'marking a favorite does not dispatch a scene');
  await failedStructure.getByRole('button',{name:'Regelstruktur erneut laden',exact:true}).press('Enter');
  await failedStructure.waitFor({state:'hidden'});
  assert.equal(await scenePin.getAttribute('aria-pressed'),'true','favorite survives rebuilding the authorized scene group');
  assert.equal(await scenePin.evaluate(el=>el.closest('section').dataset.psScenePinned),'true');
  assert.equal(await appFrame.getByRole('button',{name:'Szenenfavorit: Native Scene Fixture',exact:true}).count(),0);
  console.log('PASS favorite scenes persist in their authorized group without activating anything');
  const editorJumps=appFrame.getByRole('navigation',{name:'In dieser Ansicht springen',exact:true});
  await primary.setViewportSize({width:320,height:852});
  const editorJumpHash=await appHash();
  for(const [name,heading] of [['Zu den Regeln','Automationseditor · native presence 0'],['Zu den Szenen','Szenen']]){
    const jump=editorJumps.getByRole('button',{name,exact:true});
    assert.equal(await jump.evaluate(el=>{const box=el.getBoundingClientRect();
      return box.height>=44&&box.right<=el.ownerDocument.defaultView.innerWidth;}),true);
    await jump.press('Enter');
    assert.equal(await appFrame.getByRole('heading',{name:heading,exact:true}).evaluate(el=>el.getRootNode().activeElement===el),true);
    assert.equal(await appHash(),editorJumpHash);
  }
  await primary.setViewportSize({width:393,height:852});
  const roomScenes=appFrame.getByRole('region',{name:'Teilraum: Fixture Subroom One',exact:true});
  await roomScenes.getByRole('heading',{name:'Native Room Scene Fixture',exact:true}).waitFor();
  const zoneScenes=appFrame.getByRole('region',{name:'Weitere Szenen der Zone',exact:true});
  await zoneScenes.getByRole('heading',{name:'Native Scene Fixture',exact:true}).waitFor();
  assert.equal(await zoneScenes.getByRole('heading',{name:'Native Room Scene Fixture',exact:true}).count(),0);
  assert.equal(await appFrame.getByRole('heading',{name:'Native Other Scene Fixture',exact:true}).count(),0);
  const sceneStart=roomScenes.getByRole('button',{name:'Szene starten: Native Room Scene Fixture',exact:true});
  await primary.setViewportSize({width:320,height:852});
  assert.equal(await sceneStart.evaluate(el=>{const box=el.getBoundingClientRect();
    return box.height>=44&&box.right<=el.ownerDocument.defaultView.innerWidth;}),true);
  await sceneStart.focus();
  await sceneStart.press('Enter');
  await roomScenes.getByText('Szenenaufruf übergeben. Gerätewirkung nicht bestätigt.',{exact:true}).waitFor();
  assert.equal(await roomScenes.getByRole('group',{name:'Szenenvorschau',exact:true}).count(),0);
  assert.equal(await sceneStart.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.deepEqual(sceneRequests.map(row=>row.execute),[true],'one deliberate action and no preview request');
  await primary.setViewportSize({width:393,height:852});
  const yamlCard=appFrame.locator('.zone-rule-card').filter({has:appFrame.getByRole('heading',{name:'Fixture Editable YAML',exact:true})});
  const yamlExpand=yamlCard.locator('.zone-yaml-mode summary');
  const yamlDraft=yamlCard.getByRole('textbox',{name:/YAML der Originalregel/});
  await yamlExpand.click();
  await yamlDraft.waitFor();
  const originalYaml=await yamlDraft.inputValue();
  const checkYaml=yamlCard.getByRole('button',{name:'YAML prüfen',exact:true});
  const saveYaml=yamlCard.getByRole('button',{name:'Geprüfte Regel speichern',exact:true});
  const blockReturn=yamlCard.getByRole('button',{name:'Zurück zur aktualisierten Blockansicht',exact:true});
  const harmlessEdit='description: Verified fixture editor round trip\n'+originalYaml.replace(/^description:[^\n]*\n/m,'');
  assert.notEqual(harmlessEdit,originalYaml);
  await yamlDraft.fill(harmlessEdit);
  const ruleEnabled=yamlCard.locator('.ps-rule-enabled');
  await ruleEnabled.filter({hasText:/^In HA eingeschaltet$/}).waitFor();
  assert.match(await ruleEnabled.getAttribute('title'),/keine Aussage über einen Regellauf/);
  const configuredStyle=await ruleEnabled.evaluate(el=>getComputedStyle(el).backgroundColor);
  await yamlDraft.focus();
  for(const [value,status] of [['off','In HA ausgeschaltet'],['restored','HA-Status unbekannt'],
    ['unavailable','HA-Status unbekannt'],['on','In HA eingeschaltet']]){
    await fixture.ask({operation:'native_editor_rule_observation',value},'native_editor_rule_observation');
    await ruleEnabled.filter({hasText:new RegExp('^'+status+'$')}).waitFor();
    assert.equal(await ruleEnabled.evaluate(el=>getComputedStyle(el).backgroundColor),configuredStyle,
      'a configured on/off value does not use a colored run-evidence highlight');
    assert.equal(await ruleEnabled.evaluate(el=>getComputedStyle(el).borderStyle),
      status==='HA-Status unbekannt'?'dashed':'solid');
    assert.equal(await yamlDraft.inputValue(),harmlessEdit);
    assert.equal(await yamlDraft.evaluate(el=>el.getRootNode().activeElement===el),true);
  }
  await checkYaml.click();
  await saveYaml.click();
  await yamlCard.getByText('Originalregel gespeichert, zurückgelesen und neu geladen.',{exact:true}).waitFor();
  await blockReturn.waitFor();
  const savedYaml=await yamlDraft.inputValue();
  assert.match(savedYaml,/Verified fixture editor round trip/);
  const reopenedDraft=savedYaml.replace('Verified fixture editor round trip','Next draft not saved');
  await yamlDraft.fill(reopenedDraft);
  await blockReturn.waitFor({state:'hidden'});
  await yamlExpand.click();
  await yamlDraft.waitFor({state:'hidden'});
  await yamlCard.getByText(/Ungespeicherter YAML-Entwurf/).waitFor();
  assert.equal(await blockReturn.count(),0);
  const abandon=editorNav.getByRole('region',{name:'Ungespeicherte Änderungen',exact:true});
  const keepDraft=abandon.getByRole('button',{name:'Im Editor bleiben',exact:true});
  const discardAndLeave=abandon.getByRole('button',{name:'Entwürfe verwerfen und weiter',exact:true});
  const leaveZone=editorNav.getByRole('button',{name:'Zur Zone',exact:true});
  const chooseZone=editorNav.getByRole('button',{name:'Andere Zone wählen',exact:true});
  await leaveZone.click();
  await abandon.getByText(/Beim Verlassen gehen ungespeicherte YAML-Entwürfe verloren/).waitFor();
  assert.equal(await appHash(),'#ps-native-rules');
  assert.equal(await keepDraft.evaluate(el=>el.getRootNode().activeElement===el),true);
  await keepDraft.press('Escape');
  await abandon.waitFor({state:'hidden'});
  assert.equal(await leaveZone.evaluate(el=>el.getRootNode().activeElement===el),true);
  await chooseZone.click();
  await keepDraft.click();
  await abandon.waitFor({state:'hidden'});
  assert.equal(await chooseZone.evaluate(el=>el.getRootNode().activeElement===el),true);
  const viewRuleInBrain=yamlCard.getByRole('button',{name:'Regel im Brain ansehen',exact:true});
  await viewRuleInBrain.click();
  await keepDraft.waitFor();
  assert.equal(await appHash(),'#ps-native-rules','the direct Brain jump must not discard a YAML draft');
  await keepDraft.press('Escape');
  assert.equal(await viewRuleInBrain.evaluate(el=>el.getRootNode().activeElement===el),true);
  const draftFilter=appFrame.getByRole('searchbox',{name:'Automationen dieser Zone filtern'});
  const resetDraftFilter=appFrame.getByRole('button',{name:'Automationsfilter zurücksetzen',exact:true});
  await draftFilter.fill('kein passender regelname');
  await appFrame.getByText('Keine passende Automation. Ein ungespeicherter Entwurf bleibt sichtbar. Szenen werden nicht gefiltert.',{exact:true}).waitFor();
  const outsideDraft=yamlCard.getByText('Ungespeicherter Entwurf · außerhalb des Filters',{exact:true});
  await outsideDraft.waitFor();
  await primary.setViewportSize({width:320,height:780});
  assert.equal(await outsideDraft.evaluate(el=>el.getBoundingClientRect().right<=el.ownerDocument.defaultView.innerWidth),true);
  await primary.setViewportSize({width:393,height:852});
  await yamlCard.waitFor();
  assert.equal(await appFrame.locator('.zone-rule-card:not([hidden])').count(),1);
  await zoneScenes.getByText('Native Scene Fixture',{exact:true}).first().waitFor();
  await yamlExpand.click();
  assert.equal(await yamlDraft.inputValue(),reopenedDraft);
  await yamlDraft.fill(savedYaml);
  await yamlCard.waitFor({state:'hidden'});
  assert.equal(await draftFilter.evaluate(el=>el.getRootNode().activeElement===el),true);
  await resetDraftFilter.click();
  assert.equal(await draftFilter.inputValue(),'');
  assert.equal(await draftFilter.evaluate(el=>el.getRootNode().activeElement===el),true);
  await blockReturn.waitFor();
  await blockReturn.click();
  await appFrame.getByRole('list',{name:'Ablauf: Fixture Editable YAML',exact:true}).waitFor();
  await yamlExpand.click();
  await yamlDraft.fill(reopenedDraft);
  await chooseZone.click();
  await discardAndLeave.click();
  await zonePicker.waitFor();
  await visibleZoneCards.getByRole('button',{name:/^native presence 0/}).press('Enter');
  await editorNav.waitFor();
  await yamlExpand.click();
  await yamlDraft.waitFor();
  assert.equal(await yamlDraft.inputValue(),savedYaml,'discard only leaves the client-side draft; the actual rule is unchanged');
  await yamlExpand.click();
  await yamlDraft.waitFor({state:'hidden'});
  const sharedRule=appFrame.locator('.zone-rule-card').filter({has:appFrame.getByRole('heading',{name:'Fixture Shared Rule 1',exact:true})});
  const sharedSummary=sharedRule.getByText('Fixture Dashboard Lux',{exact:true});
  await sharedSummary.click();
  const luxDraft=sharedRule.getByRole('spinbutton',{name:/Wert für Fixture Dashboard Lux in lx/});
  await luxDraft.waitFor();
  assert.equal(await luxDraft.inputValue(),'45');
  await sharedRule.getByText(/Betroffene Regeln: Fixture Shared Rule 1, Fixture Shared Rule 2/).waitFor();
  await sharedRule.getByText(/Betroffene Habitus-Zonen: native presence 0, native presence 1/).waitFor();
  const peerImpact=value=>fixture.ask({operation:'dashboard_threshold_peer',value},'dashboard_threshold_peer');
  await luxDraft.fill('55');
  assert.equal(Number((await peerImpact('removed')).threshold),45);
  await sharedRule.getByRole('button',{name:'Änderung prüfen',exact:true}).click();
  await sharedRule.getByText(/betroffene Regeln haben sich geändert. Nichts gespeichert/).waitFor();
  assert.equal(await sharedRule.getByRole('button',{name:'Wert speichern',exact:true}).count(),0);
  assert.equal(Number((await peerImpact('restored')).threshold),45);
  const reloadLux=sharedRule.getByRole('button',{name:'Helfer neu lesen',exact:true});
  await reloadLux.click();
  await luxDraft.waitFor();
  assert.equal(await luxDraft.inputValue(),'45');
  await luxDraft.fill('55');
  await sharedRule.getByRole('button',{name:'Änderung prüfen',exact:true}).click();
  await sharedRule.getByText(/45 → 55 lx · Fixture Shared Rule 1, Fixture Shared Rule 2/).waitFor();
  await sharedRule.getByRole('button',{name:'Wert speichern',exact:true}).click();
  const luxSaved=sharedRule.getByText(/Gespeichert und aus Home Assistant bestätigt: 55 lx/);
  const reviewLux=sharedRule.getByRole('button',{name:'Änderung prüfen',exact:true});
  const saveLux=sharedRule.getByRole('button',{name:'Wert speichern',exact:true});
  await luxSaved.waitFor();
  await reloadLux.click();
  await luxDraft.waitFor();
  assert.equal(await luxDraft.inputValue(),'55','refresh reads back the new value rather than the old draft');
  await luxSaved.waitFor();
  await luxDraft.fill('57');await reviewLux.click();
  await sharedRule.getByText(/55 → 57 lx.*Fixture Shared Rule/).waitFor();
  await saveLux.evaluate(button=>{
   const clock=button.ownerDocument.defaultView.Date;
   const now=clock.now;
   try{clock.now=()=>now()+15000;button.click();}finally{clock.now=now;}
  });
  await sharedRule.getByText(/Vorschau abgelaufen/).waitFor();
  assert.equal(await saveLux.count(),0,'expired browser confirmation cannot send a write');
  await reloadLux.click();
  await luxDraft.waitFor();
  assert.equal(await luxDraft.inputValue(),'55','expired proposal did not change Home Assistant');
  await luxDraft.fill('57');await reviewLux.click();await saveLux.click();
  await sharedRule.getByText(/Gespeichert und aus Home Assistant bestätigt: 57 lx/).waitFor();
  const filter=appFrame.getByRole('searchbox',{name:'Automationen dieser Zone filtern'});
  await filter.waitFor();
  const sceneName=appFrame.getByText('Native Scene Fixture',{exact:true}).first();
  const ruleVisible=name=>appFrame.getByRole('heading',{name,exact:true});
  await filter.fill('zustand native brain probe');
  await ruleVisible('Pilot Native Brain Fixture').waitFor();
  assert.equal(await appFrame.locator('.zone-rule-card:not([hidden])').count(),1);
  await filter.fill('fixture editable yaml');
  await ruleVisible('Fixture Editable YAML').waitFor();
  assert.equal(await appFrame.locator('.zone-rule-card:not([hidden])').count(),1);
  await filter.fill('kein passender regelname');
  await appFrame.getByText('Keine passende Automation. Szenen werden nicht gefiltert.',{exact:true}).waitFor();
  await sceneName.waitFor();
  const resetRuleFilter=appFrame.getByRole('button',{name:'Automationsfilter zurücksetzen',exact:true});
  await primary.setViewportSize({width:320,height:780});
  assert.equal(await resetRuleFilter.evaluate(el=>{
   const box=el.getBoundingClientRect();
   return box.width>0&&box.height>=44&&box.left>=0&&box.right<=el.ownerDocument.defaultView.innerWidth;
  }),true);
  await resetRuleFilter.click();
  assert.equal(await filter.inputValue(),'');
  await primary.setViewportSize({width:393,height:852});
  await ruleVisible('Pilot Native Brain Fixture').waitFor();
  assert.ok(await appFrame.locator('.zone-rule-card:not([hidden])').count()>4);
  await primary.evaluate(()=>history.back());
  await zoneDevice.waitFor();
  await checkZoneNavigation();
  await openEvidence();
  const firstEvidence=zoneEvidence.locator('.ps-run-list li').first();
  await firstEvidence.locator('dt').first().waitFor();
  assert.deepEqual((await firstEvidence.locator('dt').allTextContents()).slice(0,2),['Sensor','Regel']);
  await firstEvidence.getByText('Native Brain Probe',{exact:true}).waitFor();
  await firstEvidence.getByText('Pilot Native Brain Fixture',{exact:true}).waitFor();
  await firstEvidence.getByText('Gerätebefehl und Wirkung nicht belegt.',{exact:true}).waitFor();
  await zoneEvidence.locator('li time[datetime]').first().waitFor();
  await zoneEvidence.locator('.ps-run-check time[datetime]').waitFor();
  const evidenceList=zoneEvidence.locator('.ps-run-list');
  assert.equal(await evidenceList.evaluate(node=>!!node.closest('[role=status]')),false);
  for(const width of [320,393]){
    await primary.setViewportSize({width,height:852});
    assert.equal(await evidenceList.getByRole('button').first().evaluate(button=>{
      const r=button.getBoundingClientRect();return r.height>=44&&r.right<=button.ownerDocument.defaultView.innerWidth;
    }),true);
  }
  const jumpToRule=()=>zoneEvidence.getByRole('button',{name:/Regelschritt im Brain ansehen · Pilot Native Brain Fixture/}).first().click();
  const ruleBinding=async value=>assert.equal((await fixture.ask(
   {operation:'native_brain_rule_binding',value},'native_brain_rule_binding')).native_brain_rule_binding,value);
  // Registry invalidation now retires the rendered historical row before
  // any stale click can start a drill. Test that specific same-view guard
  // and separately the actual server exclusion, without faking a receipt.
  const selectedPanel=appFrame.locator('ps-zone-action').first();
  const oldJump=await firstEvidence.getByRole('button',{name:'Regelschritt im Brain ansehen · Pilot Native Brain Fixture',exact:true}).elementHandle();
  assert(oldJump);const hostPath=primary.url(),hostHistory=await primary.evaluate(()=>history.length);
  const owner=await selectedPanel.evaluate(node=>{
   const w=node.ownerDocument.defaultView,h=node.ha,anchor=node.anchor;
   const rules=Object.values(h.states??{}).filter(row=>row.entity_id?.startsWith('automation.')&&row.attributes?.friendly_name==='Pilot Native Brain Fixture');
   if(!h.user?.id||h.user.is_admin!==true||h.connection?.connected!==true||anchor!=='binary_sensor.native_presence_0'||rules.length!==1)throw Error('wrong actual selected owner or rule');
   w.staleRunFixtureOwner={node,doc:node.ownerDocument,connection:h.connection,actor:h.user.id,seq:node.seq,anchor};
   return {anchor,rule:rules[0].entity_id,path:w.location.pathname,hash:w.location.hash,seq:node.seq};
  });
  const sameOwner=()=>selectedPanel.evaluate((node,expected)=>{
   const h=node.ha,w=node.ownerDocument.defaultView,p=w.staleRunFixtureOwner;
   return p?.node===node&&p.doc===node.ownerDocument&&p.connection===h.connection&&p.actor===h.user.id&&h.connection.connected===true&&h.user.is_admin===true&&node.seq===expected.seq&&node.anchor===expected.anchor&&w.location.pathname===expected.path&&w.location.hash===expected.hash;
  },owner);
  const priorWrites=deviceWrites.length,priorScenes=sceneRequests.length;
  phase('warmup-before-removal');
  try{
  await quiet('warmup-settled');phase('actual-registry-removal');
  await ruleBinding('removed');
  await zoneEvidence.getByText('Regelspuren nicht aktuell.',{exact:true}).waitFor();
  await zoneEvidence.locator('.ps-run-list').waitFor({state:'detached'});
  assert.equal(await oldJump.evaluate(node=>node.isConnected),false);
  assert.equal(await sameOwner(),true);
  await quiet('removal-settled');
  const priorReads=scopedReadAudit.length;
  phase('detached-old-click');await oldJump.evaluate(node=>node.click());
  assert.equal(scopedReadAudit.length,priorReads,'detached historical button cannot read or drill');
  await quiet('detached-click-settled');
  assert.equal(scopedReadAudit.length,priorReads,'detached historical button cannot schedule a later read');
  assert.equal(deviceWrites.length,priorWrites);assert.equal(sceneRequests.length,priorScenes);
  assert.equal(primary.url(),hostPath);assert.equal(await primary.evaluate(()=>history.length),hostHistory);
  assert.equal(await sameOwner(),true);
  assert.equal(await appFrame.locator('.brain-panel[data-brain-level=rule]').count(),0);
  assert.equal(await appFrame.locator('.brain-drawing .brain-verified-live').count(),0);
  // Independent deliberate fixture-only read, never triggered by the stale
  // click. Current stock actor/socket and existing read-only command only.
  phase('separate-deliberate-server-read');
  const excluded=await selectedPanel.evaluate(async(node,{anchor,rule})=>{
   const proof=await node.ha.callWS({type:'pilotsuite_single_action/brain_runs',anchor});
   if(!Array.isArray(proof?.runs)||!Array.isArray(proof?.active_paths))throw Error('missing current stock run response');
   return !proof.runs.some(row=>row.rule===rule)&&!proof.active_paths.some(row=>row.rule===rule);
  },owner);
  assert.equal(excluded,true,'actual current historical and active proof exclude removed rule');
  await quiet('separate-deliberate-server-read-settled');
  assert.deepEqual(scopedReadAudit.slice(priorReads),[{type:'pilotsuite_single_action/brain_runs',anchor:owner.anchor}]);
  assert.equal(deviceWrites.length,priorWrites);assert.equal(sceneRequests.length,priorScenes);
  const beforeRestoreReads=scopedReadAudit.length;
  phase('actual-registry-restoration');await ruleBinding('restored');
  assert.equal(await sameOwner(),true);assert.equal(await oldJump.evaluate(node=>node.isConnected),false);
  await zoneEvidence.getByText('Regelspuren nicht aktuell.',{exact:true}).waitFor();
  assert.equal(await zoneEvidence.locator('.ps-run-list').count(),0);
  await quiet('restoration-settled');
  assert.equal(scopedReadAudit.length,beforeRestoreReads,'registry restore alone cannot replay the retired read');
  assert.equal(deviceWrites.length,priorWrites);assert.equal(sceneRequests.length,priorScenes);
  }finally{
   const first=scopedTrace.findIndex(row=>row.phase==='warmup-before-removal');
   const start=Math.max(0,first<0?scopedTrace.length-40:first-40);
   console.log('Scoped historical fixture diagnostic',JSON.stringify({trace:scopedTrace.slice(start).slice(-160),pending:[...scopedPending.values()].slice(0,16).map(row=>({sequence:row.sequence,socket:row.socket,id:row.id,type:row.type,phase:row.phase}))}));
   phase('post-historical-diagnostic');
  }
  await selectedPanel.evaluate(node=>{delete node.ownerDocument.defaultView.staleRunFixtureOwner;});
  // Deliberately reread the existing zone; restoration is not a new grant.
  await appFrame.getByRole('button',{name:'Alle Zonen',exact:true}).click();await zone.waitFor();await zone.click();
  await zoneDevice.waitFor();await checkZoneNavigation();await openEvidence();
  await jumpToRule();
  console.log('PASS actual stale historical row withdrawn on registry removal; detached original inert, separate backend exclusion, restore stays retired, deliberate fresh zone drill');
  await appFrame.locator('.brain-historical-selection').getByText(/Historischer Regelschritt: Native Brain Probe/).waitFor();
  await appFrame.locator('.brain-panel[data-brain-level=rule] [data-brain-key="branch:action/9"]').waitFor({state:'attached'});
  await appFrame.locator('.brain-drawing .brain-verified-edge').first().waitFor({state:'visible'});
  assert.equal(await appFrame.locator('.brain-drawing .brain-verified-live').count(),0);
  const proofList=appFrame.locator('.brain-index').filter({hasText:'Regelschritte und Ziele als Liste'});
  await proofList.locator('summary').waitFor();
  if(!await proofList.evaluate(el=>el.open))await proofList.locator('summary').click();
  await proofList.locator('[data-brain-list-step="branch:action/9"]').getByText('Früher bestätigt',{exact:true}).waitFor();
  assert.equal(await proofList.locator('.brain-step-proof:not([hidden])').count(),1);
  assert.equal(await current('brain'),'page');
  await primary.evaluate(()=>history.back());
  await zoneDevice.waitFor();
  await checkZoneNavigation();

  const zonePresence=appFrame.locator('.ps-zone-presence-first .ps-zone-presence[data-ps-presence-anchor="binary_sensor.native_presence_0"]');
  await zonePresence.waitFor();
  assert.equal(await zonePresence.count(),1,'one selected-zone presence badge before the Mini-Brain');
  const zoneSummary=appFrame.getByRole('region',{name:'Auf einen Blick',exact:true});
  await zoneSummary.getByRole('heading',{name:'Auf einen Blick',exact:true}).waitFor();
  await zoneSummary.locator('.metric-grid').waitFor();
  await primary.setViewportSize({width:320,height:820});
  assert.equal(await zonePresence.evaluate(el=>{const rect=el.getBoundingClientRect();return rect.left>=0&&rect.right<=el.ownerDocument.defaultView.innerWidth;}),true);
  assert.equal(await zoneSummary.evaluate(el=>[...el.querySelectorAll('.metric-grid>div')].every(tile=>{
    const rect=tile.getBoundingClientRect();return rect.left>=0&&rect.right<=el.ownerDocument.defaultView.innerWidth;
  })),true);
  await primary.setViewportSize({width:393,height:852});
  await presence('off','Nicht anwesend',zonePresence);
  await presence('on','Anwesend',zonePresence);
  const roomSection=appFrame.getByRole('region',{name:'Teilräume',exact:true});
  await roomSection.waitFor();
  const locationNav=appFrame.getByRole('navigation',{name:'Navigation in dieser Zone',exact:true});
  await locationNav.getByRole('group',{name:'Ansichten dieser Zone',exact:true}).waitFor();
  const locationButtons=locationNav.getByRole('button');
  assert.equal(await locationButtons.count(),4);
  const roomChoices=roomSection.getByRole('button');
  assert.equal(await roomChoices.count(),2);
  assert.equal(await roomChoices.nth(0).locator('strong').textContent(),'Fixture Subroom One');
  assert.equal(await roomChoices.nth(1).locator('strong').textContent(),'Fixture Subroom Two');
  for(const width of [320,393]){
   await primary.setViewportSize({width,height:852});
   assert.equal(await locationButtons.evaluateAll(nodes=>nodes.every(el=>{
    const rect=el.getBoundingClientRect();
    return rect.height>=44&&rect.left>=0&&rect.right<=el.ownerDocument.defaultView.innerWidth;
   })),true,'navigation has compact touch-sized targets without horizontal overflow');
   assert.equal(await roomChoices.evaluateAll(nodes=>nodes.every(el=>{
    const rect=el.getBoundingClientRect();
    return rect.height>=44&&rect.left>=0&&rect.right<=el.ownerDocument.defaultView.innerWidth;
   })),true,'subroom choices stay readable and touch-sized on narrow layouts');
  }
  const roomButton=roomSection.getByRole('button',{name:'Fixture Subroom One',exact:true});
  const roomHeading=appFrame.getByRole('heading',{name:'Fixture Subroom One',exact:true});
  const hasFocus=element=>element.evaluate(el=>el.getRootNode().activeElement===el);
  await roomButton.focus();
  await roomButton.press('Enter');
  await roomHeading.waitFor();
  assert.equal(await hasFocus(roomHeading),true,'keyboard selection puts focus at the new location title');
  assert.equal(await roomSection.count(),0,'no duplicate list of sibling rooms inside the selected subroom');
  const partNav=appFrame.getByRole('navigation',{name:'Navigation im Teilraum',exact:true});
  assert.equal(await partNav.getByRole('button').count(),2);
  assert.equal(await partNav.getByRole('button',{name:'Diese Zone im Brain',exact:true}).count(),0);
  assert.equal(await partNav.getByRole('group',{name:'Ansichten dieser Zone',exact:true}).count(),0);
  assert.equal(await zoneReading.count(),0,'the parent reading does not masquerade as a subroom sensor');
  const roomReading=appFrame.locator('dd[data-ps-sensor-reading="sensor.native_zone_00_partroom_temperature"]');
  assert.equal(await appFrame.locator('.ps-workspace-sensors').getByRole('searchbox').count(),0);
  assert.equal(await appFrame.locator('.ps-workspace-sensors').getByText(/Übersicht Fixture/).count(),0);
  const assertRoomReading=async(expected,{dedup=false}={})=>{
   await roomReading.filter({hasText:expected}).waitFor({state:'attached'});
   const row=appFrame.locator('[data-history-available]').filter({has:roomReading});
   if(dedup)await roomReading.waitFor({state:'hidden'});
   if(await roomReading.isVisible())return;
   const label=row.locator('[data-ps-history-end-label]').filter({hasText:expected});
   await label.waitFor();
   assert.equal(await roomReading.evaluate(el=>{
    const sample=el.getRootNode().host.ha.states[el.dataset.psSensorReading],
      endpoint=el.closest('[data-history-available]').querySelector('[data-ps-history-end-point]');
    return !!endpoint&&Number(endpoint.dataset.value)===Number(sample.state)&&sample.attributes.unit_of_measurement==='°C'&&
      Math.abs(Date.parse(sample.last_updated)-Number(endpoint.dataset.time)*1000)<1;
   }),true,'hidden duplicate has the exact current HA value, timestamp and unit in the visible Recorder balloon');
  };
  await assertRoomReading(/^19,5 °C$/,{dedup:true});
  for(const [sample,expected] of [
    ['room_zero',/^0 °C$/],['room_negative',/^-0,125 °C$/],
  ])await reading('room',sample,roomReading,expected);
  const roomLink=appFrame.getByRole('button',{name:'Verlauf: Fixture subroom temperature',exact:true});
  await primary.setViewportSize({width:320,height:820});
  assert.equal(await roomLink.evaluate(el=>{
    const row=el.closest('[data-history-available]'),label=row.querySelector('dt'),value=row.querySelector('dd');
    const chart=row.querySelector('.ps-sensor-compact-history'),details=row.querySelector('.ps-native-entity-details'),svg=el.querySelector('svg'),box=node=>node.getBoundingClientRect();
    const width=el.ownerDocument.defaultView.innerWidth, fits=node=>{if(!node)return false;const b=box(node);return b.left>=0&&b.right<=width&&b.width>0&&b.height>0;};
    const name=box(label),reading=box(value),control=box(el),plot=chart&&box(chart),original=details&&box(details),drawing=svg&&box(svg);
    return chart&&details&&svg&&chart.contains(el)&&el.contains(svg)&&[row,label,value,details,el,chart,svg].every(fits)&&control.height>=44&&original.height>=44&&
      name.right<=reading.left&&Math.abs(name.top-reading.top)<2&&original.top>=Math.max(name.bottom,reading.bottom)-.5&&control.top>=original.bottom-.5&&
      plot.left<=control.left+.5&&plot.right>=control.right-.5&&plot.top<=control.top+.5&&plot.bottom>=control.bottom-.5&&
      drawing.left>=control.left-.5&&drawing.right<=control.right+.5&&drawing.top>=control.top-.5&&drawing.bottom<=control.bottom+.5;
  }),true,'at 320px the current value stays beside the sensor name; original details and clickable history plot stack within bounds below');
  await primary.setViewportSize({width:393,height:852});
  for(const [sample,expected] of [
    ['room_invalid',/^Nicht bestätigt$/],['unit_mismatch',/^Einheit geändert$/],
  ])await reading('room',sample,roomReading,expected);
  await roomLink.getByText('Verlauf nicht bestätigt',{exact:true}).waitFor();
  assert.equal(await roomLink.locator('svg').count(),0,'unit change removes the original plot rather than offering stale history');
  for(const colorScheme of ['light','dark']){
    await primary.emulateMedia({colorScheme});
    assert.equal(await roomReading.evaluate(el=>el.getBoundingClientRect().right<=el.ownerDocument.defaultView.innerWidth),true);
  }
  await primary.emulateMedia({colorScheme:'light'});
  await reading('room','room_new',roomReading,/^19,8 °C$/);
  assert.equal(await hasFocus(roomHeading),true,'live sensor data does not move focus');
  assert.equal(await zoneEvidence.count(),0,'no zone-wide activity is labeled as a subroom run');
  await appFrame.getByText('Teilraum von native presence 0 · Anwesenheit der Gesamtzone',{exact:true}).waitFor();
  await roomLink.press('Enter');
  const roomSensorTitle=appFrame.getByRole('heading',{name:'Fixture subroom temperature',exact:true});
  await roomSensorTitle.waitFor();
  assert.equal(await hasFocus(roomSensorTitle),true);
  assert.equal(await appHash(),'#ps-native-brain');
  await appFrame.locator('.brain-sensor-current').getByText('19,8 °C',{exact:true}).waitFor();
  const partHistory=appFrame.getByRole('region',{name:'Aufgezeichneter Verlauf',exact:true});
  await partHistory.getByRole('img',{name:/Fixture subroom temperature · Verlauf/}).waitFor();
  assert.deepEqual(historyRequests.at(-1).entity_ids,['sensor.native_zone_00_partroom_temperature']);
  await primary.evaluate(()=>history.back());
  await roomHeading.waitFor();
  assert.equal(await hasFocus(roomHeading),true,'Back returns to the originating subroom after a direct history jump');
  assert.equal(await appHash(),'#ps-native-zones');
  await assertRoomReading(/^19,8 °C$/);
  await primary.evaluate(()=>history.forward());
  await roomSensorTitle.waitFor();
  assert.equal(await hasFocus(roomSensorTitle),true,'Forward restores the exact sensor title');
  await partHistory.getByRole('img',{name:/Fixture subroom temperature · Verlauf/}).waitFor();
  assert.deepEqual(historyRequests.at(-1).entity_ids,['sensor.native_zone_00_partroom_temperature']);
  assert.ok(!(await appFrame.locator('body').evaluate(el=>el.ownerDocument.location.href)).includes('partroom_temperature'));
  await primary.evaluate(()=>history.back());
  await roomHeading.waitFor();
  await reading('room','unit_mismatch',roomReading,/^Einheit geändert$/);
  const historyBeforeInvalid=historyCalls;
  await primary.evaluate(()=>history.forward());
  await appFrame.getByText('Dieser Sensor ist hier nicht mehr eindeutig zugeordnet oder lesbar.',{exact:true}).waitFor();
  assert.equal(await roomSensorTitle.count(),0);
  assert.equal(historyCalls,historyBeforeInvalid,'Forward must not read Recorder after the unit no longer matches');
  await fixture.ask({operation:'native_workspace_reading',scope:'room',value:'room_new'},'native_workspace_reading');
  await primary.evaluate(()=>history.back());
  await roomHeading.waitFor();
  await assertRoomReading(/^19,8 °C$/);
  const roomQuick=appFrame.getByRole('region',{name:'Aktionen im Teilraum'});
  await roomQuick.getByRole('button',{name:'Akzentlicht ein',exact:true}).waitFor();
  const favoriteScenes=appFrame.getByRole('region',{name:'Szenenfavoriten',exact:true});
  await favoriteScenes.getByRole('button',{name:'Szene starten: Native Room Scene Fixture',exact:true}).waitFor();
  assert.equal(await appFrame.getByRole('button',{name:'Szene starten: Native Room Scene Fixture',exact:true}).count(),1);
  const oldSceneRequests=sceneRequests.length;
  await favoriteScenes.getByRole('button',{name:'Szenenfavorit: Native Room Scene Fixture',exact:true}).press('Enter');
  await favoriteScenes.waitFor({state:'hidden'});
  await appFrame.getByRole('region',{name:'Szenen',exact:true}).getByRole('button',{name:'Szene starten: Native Room Scene Fixture',exact:true}).waitFor();
  assert.equal(sceneRequests.length,oldSceneRequests,'moving a favorite never starts it');
  console.log('PASS favorite scenes appear once near the top and move back without command dispatch');
  assert.equal(await roomQuick.getByRole('button',{name:'Zone ein',exact:true}).count(),0);
  assert.equal(await appFrame.getByRole('region',{name:'Zonenende',exact:true}).count(),0);
  assert.equal(await appFrame.getByRole('region',{name:'Wiedergabe',exact:true}).count(),0);
  assert.equal(await appFrame.getByRole('navigation',{name:'Bereiche dieses Teilraums'}).count(),0,
    'small subrooms need no extra navigation and do not inherit zone actions');

  assert.equal(await appHash(),'#ps-native-zones');
  await primary.evaluate(()=>history.back());
  await zoneReading.waitFor();
  const wholeHeading=appFrame.getByRole('heading',{name:'native presence 0',exact:true});
  await wholeHeading.waitFor();
  assert.equal(await hasFocus(wholeHeading),true,'Browser Back focuses the restored whole-zone title');
  assert.equal(await roomHeading.count(),0);
  assert.equal(await roomQuick.count(),0,'Back restores whole-zone controls');
  await primary.evaluate(()=>history.forward());
  await roomHeading.waitFor();
  assert.equal(await hasFocus(roomHeading),true,'Browser Forward focuses the restored subroom title');
  await assertRoomReading(/^19,8 °C$/);
  assert.equal(await zoneReading.count(),0,'Forward restores only the authorized subroom');
  const parentLink=appFrame.getByRole('button',{name:'Zur ganzen Zone: native presence 0',exact:true});
  await parentLink.waitFor();
  await primary.setViewportSize({width:320,height:852});
  assert.equal(await parentLink.evaluate(el=>{const box=el.getBoundingClientRect();
   return box.height>=44&&box.right<=el.ownerDocument.defaultView.innerWidth;}),true);
  await parentLink.press('Enter');
  await primary.setViewportSize({width:393,height:852});
  await zoneDevice.waitFor();
  const lightSection=appFrame.getByRole('region',{name:'Licht',exact:true});
  const lightFinder=lightSection.locator('.ps-device-finder');
  const mountedLights=lightSection.locator('ps-zone-action[data-ps-device-card]');
  const wantedLamp=mountedLights.filter({has:appFrame.getByRole('heading',{name:'ZZ Fixture Leuchte 7',exact:true})});
  assert.equal(await mountedLights.count(),6);
  assert.equal(await wantedLamp.count(),0,'search target is beyond the initially rendered batch');
  await primary.setViewportSize({width:320,height:820});
  await lightFinder.getByText('Gerät finden',{exact:true}).click();
  const lightSearch=lightFinder.getByRole('searchbox',{name:'Gerät suchen · Licht',exact:true});
  await lightSearch.fill('LÉUCHTE 7');
  const chooseLamp=lightFinder.getByRole('button',{name:'ZZ Fixture Leuchte 7',exact:true});
  await chooseLamp.waitFor();
  await lightFinder.getByText('1 Gerät gefunden.',{exact:true}).waitFor();
  assert.equal(await mountedLights.count(),6,'typing never loads the previously unrendered device');
  const inventoryState=async value=>assert.equal((await fixture.ask(
    {operation:'native_inventory_observation',value},'native_inventory_observation')).calls,0);
  await chooseLamp.focus();
  await inventoryState('unavailable');
  const inactiveMatch=lightFinder.getByRole('button',{name:/ZZ Fixture Leuchte 7.*Nicht erreichbar/});
  await inactiveMatch.waitFor();
  assert.equal(await inactiveMatch.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal(await mountedLights.count(),6,'status does not mount a card, issue a call, or take focus');
  await inventoryState('unknown');
  await lightFinder.getByRole('button',{name:/ZZ Fixture Leuchte 7.*Status unbekannt/}).waitFor();
  await inventoryState('off');
  await chooseLamp.waitFor();
  assert.equal(await chooseLamp.evaluate(el=>{const box=el.getBoundingClientRect();return box.height>=44&&box.left>=0&&box.right<=el.ownerDocument.defaultView.innerWidth;}),true);
  await chooseLamp.click();
  await wantedLamp.waitFor();
  assert.equal(await wantedLamp.evaluate(el=>el.getRootNode().activeElement===el),true);
  await chooseLamp.click();
  assert.equal(await wantedLamp.count(),1,'choosing a listed device twice reuses its existing card');
  assert.equal((await fixture.ask({operation:'native_light_audit'},'native_light_calls')).native_light_calls,0);
  assert.equal(await appHash(),'#ps-native-zones');
  await lightFinder.getByText('Gerät finden',{exact:true}).click();
  await appFrame.getByRole('button',{name:'Alle Zonen',exact:true}).click();
  await zone.waitFor();
  await zone.click();
  await lightSearch.waitFor();
  assert.equal(await lightSearch.inputValue(),'LÉUCHTE 7','returning to the same zone restores its device search');
  await chooseLamp.waitFor();
  assert.equal(await wantedLamp.count(),0,'restoring a query does not load or activate a device');
  const resetFinder=lightFinder.getByRole('button',{name:'Suche zurücksetzen',exact:true});
  assert.equal(await resetFinder.evaluate(el=>{const box=el.getBoundingClientRect();return box.height>=44&&box.left>=0&&box.right<=el.ownerDocument.defaultView.innerWidth;}),true);
  await resetFinder.press('Enter');
  assert.equal(await lightSearch.inputValue(),'');
  assert.equal(await lightSearch.evaluate(el=>el.getRootNode().activeElement===el),true);
  await chooseLamp.waitFor({state:'hidden'});
  await lightFinder.getByText('Tippe einen Gerätenamen, um direkt zur Karte zu springen.',{exact:true}).waitFor();
  await lightSearch.fill('Leuchte');
  await lightSearch.press('Enter');
  assert.equal(await wantedLamp.count(),0,'ambiguous Enter does not open a device');
  const firstDeviceMatch=lightFinder.locator('li button').first();
  await lightSearch.press('ArrowDown');
  assert.equal(await firstDeviceMatch.evaluate(el=>el.getRootNode().activeElement===el),true);
  await firstDeviceMatch.press('Escape');
  assert.equal(await lightSearch.evaluate(el=>el.getRootNode().activeElement===el),true);
  await lightSearch.fill('LÉUCHTE 7');
  await lightFinder.getByText('Mit Enter zur Karte',{exact:true}).waitFor();
  await lightSearch.press('Enter');
  await wantedLamp.waitFor();
  assert.equal(await wantedLamp.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal((await fixture.ask({operation:'native_light_audit'},'native_light_calls')).native_light_calls,0);
  console.log('PASS keyboard opens one exact device result, handles ambiguity, and never sends a device command');
  await lightFinder.getByText('Gerät finden',{exact:true}).click();
  const namesBeforeMore=await mountedLights.evaluateAll(cards=>cards.map(card=>card.getAttribute('aria-label')));
  const moreLights=lightSection.getByRole('button',{name:/^Weitere Geräte anzeigen/});
  await moreLights.focus();
  await moreLights.press('Enter');
  await moreLights.waitFor({state:'hidden'});
  const added=await mountedLights.evaluateAll((cards,before)=>cards.filter(card=>!before.includes(card.getAttribute('aria-label')))
   .map(card=>({name:card.getAttribute('aria-label'),focused:card.getRootNode().activeElement===card})),namesBeforeMore);
  assert.ok(added.length>0&&added.every(card=>card.name),'revealed cards are named');
  assert.equal(added[0].focused,true,'the now-hidden load button does not strand focus');
  const firstRevealed=lightSection.getByRole('group',{name:added[0].name,exact:true});
  assert.equal(await firstRevealed.count(),1);
  assert.equal((await fixture.ask({operation:'native_light_audit'},'native_light_calls')).native_light_calls,0);
  await primary.setViewportSize({width:393,height:852});
  const music=appFrame.locator('[data-ps-soundcloud]');
  await music.getByText('Sonos spielt',{exact:true}).waitFor();
  const groupStatus=music.locator('.ps-media-group');
  const groupDetails=music.locator('.ps-media-group-details');
  const groupSummary=groupDetails.getByText('Wiedergabedetails',{exact:true});
  const switchStatus=music.getByText(/Gemeinsamer SoundCloud-Schalter · kann Wiedergabe in anderen Zonen beeinflussen · Schalterstatus: Aus$/);
  await groupSummary.waitFor();
  assert.equal(await groupDetails.evaluate(el=>el.open),false,'switch and group details start collapsed');
  assert.equal(await switchStatus.isVisible(),false,'the switch is not confused with live playback');
  assert.equal(await music.locator('.ps-media-observation').isVisible(),false,'unreported source is not filler');
  const observeMedia=async value=>assert.equal((await fixture.ask(
   {operation:'native_media_observation',value},'native_media_observation')).calls,0);
  await observeMedia('playing');
  const speakerHeading=()=>music.getByRole('heading',{name:'Fixture Sonos Büro',exact:true});
  const genericSpeaker=()=>music.getByRole('heading',{name:'Sonos',exact:true});
  await speakerHeading().waitFor();
  const mediaDetails=music.locator('.ps-media-observation');
  await mediaDetails.getByText('Isolierter Titel · Fixture',{exact:true}).waitFor();
  await mediaDetails.getByText('Quelle: Test-Radio',{exact:true}).waitFor();
  for(const [width,height] of [[320,820],[393,852]]){
   await primary.setViewportSize({width,height});
   assert.equal(await music.evaluate(el=>{
    const box=el.getBoundingClientRect();
    const meta=el.querySelector('.ps-media-observation'), action=el.querySelector('button');
    return box.left>=0&&box.right<=el.ownerDocument.defaultView.innerWidth&&el.scrollWidth<=el.clientWidth+1&&
     meta.getBoundingClientRect().bottom<=action.getBoundingClientRect().top&&
     action.getBoundingClientRect().height>=44;
   }),true,'track and reachable main action fit both narrow mobile layouts');
  }
  assert.doesNotMatch(await music.textContent(),/example.invalid/);
  await observeMedia('paused');
  await music.getByText('Sonos pausiert',{exact:true}).waitFor();
  await speakerHeading().waitFor();
  await mediaDetails.waitFor({state:'hidden'});
  assert.doesNotMatch(await music.textContent(),/Falsche Restquelle|Isolierter Titel/);
  await observeMedia('off');
  await music.getByText('Sonos ist aus',{exact:true}).waitFor();
  await mediaDetails.waitFor({state:'hidden'});
  await observeMedia('assumed');
  await music.getByText('Wiedergabe unbekannt',{exact:true}).waitFor();
  await genericSpeaker().waitFor();
  assert.doesNotMatch(await music.textContent(),/Unbestätigter Lautsprecher/);
  await observeMedia('playing');
  await speakerHeading().waitFor();
  await observeMedia('unavailable');
  await music.getByText('Sonos nicht erreichbar',{exact:true}).waitFor();
  await genericSpeaker().waitFor();
  assert.doesNotMatch(await music.textContent(),/Alter Lautsprechername/);
  await mediaDetails.waitFor({state:'hidden'});
  await observeMedia('no_source');
  await mediaDetails.getByText('<b>Nur Text</b>',{exact:true}).waitFor();
  assert.equal(await mediaDetails.locator('b').count(),0);
  await genericSpeaker().waitFor();
  assert.doesNotMatch(await music.textContent(),/x-sonosapi|media_player\./);
  await observeMedia('playing');
  await groupSummary.click();
  await switchStatus.waitFor();
  await groupStatus.filter({hasText:/^Sonos-Gruppe nicht bestätigt$/}).waitFor();
  for(const [sample,result] of [
   ['solo','Einzelner Lautsprecher'],['partial','Sonos-Gruppe nicht bestätigt'],
   ['linked','2 Lautsprecher in einer Sonos-Gruppe'],['conflict','Sonos-Gruppe nicht bestätigt'],
   ['unknown','Sonos-Gruppe nicht bestätigt'],['linked','2 Lautsprecher in einer Sonos-Gruppe'],
  ]){
   assert.equal((await fixture.ask({operation:'native_media_group',value:sample},'native_media_group')).calls,0);
   await groupStatus.filter({hasText:new RegExp('^'+result+'$')}).waitFor();
   assert.equal(await groupDetails.evaluate(el=>el.open),true,'live group changes do not close the details');
   if(sample==='linked'){
    await groupDetails.getByText('Fixture Sonos Büro · Gruppenkoordinator',{exact:true}).waitFor();
    await groupDetails.getByText('Fixture Sonos Bad',{exact:true}).waitFor();
    assert.doesNotMatch(await groupDetails.textContent(),/media_player\./);
   }else{
    assert.equal(await groupDetails.locator('li').count(),0,'unconfirmed group never retains old names');
   }
  }
  const soundcloud=music.getByRole('button',{name:'SoundCloud starten',exact:true});
  const confirmMusic=music.getByRole('button',{name:'SoundCloud starten bestätigen',exact:true});
  const mediaPreview=async()=>{
   await soundcloud.click();await confirmMusic.waitFor();
   await music.getByText(/Sonos spielt bereits.*Gemeinsamer SoundCloud-Schalter · kann Wiedergabe in anderen Zonen beeinflussen.*Weitere Lautsprecher/).waitFor();
  };
  await mediaPreview();
  const cancelMusic=music.getByRole('button',{name:'Abbrechen',exact:true});
  assert.equal(await cancelMusic.evaluate(el=>el.getRootNode().activeElement===el),true);
  await cancelMusic.press('Escape');
  await music.getByText('Nicht ausgeführt.',{exact:true}).waitFor();
  assert.equal(await soundcloud.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal(await confirmMusic.count(),0);
  await mediaPreview();
  assert.equal((await fixture.ask({operation:'native_media_group',value:'solo'},'native_media_group')).calls,0);
  await groupStatus.filter({hasText:/^Einzelner Lautsprecher$/}).waitFor();
  await confirmMusic.click();
  await music.getByText(/Zustand oder Zuordnung hat sich geändert. Nicht ausgeführt/).waitFor();
  assert.equal((await fixture.ask({operation:'native_media_group',value:'linked'},'native_media_group')).calls,0);
  await groupStatus.filter({hasText:/^2 Lautsprecher in einer Sonos-Gruppe$/}).waitFor();
  await mediaPreview();
  await observeMedia('paused');
  await music.getByText('Sonos pausiert',{exact:true}).waitFor();
  await confirmMusic.click();
  await music.getByText(/Zustand oder Zuordnung hat sich geändert. Nicht ausgeführt/).waitFor();
  await observeMedia('playing');
  assert.equal((await fixture.ask({operation:'native_media_group',value:'linked'},'native_media_group')).calls,0);
  const quick=appFrame.getByRole('region',{name:'Schnellaktionen',exact:true});
  const startZone=quick.getByRole('button',{name:'Zone ein',exact:true});
  await startZone.waitFor();
  assert.equal(await locationNav.getByRole('button',{name:'Zone ein',exact:true}).count(),0);
  const cancelZone=quick.getByRole('button',{name:'Abbrechen',exact:true});
  const confirmZone=quick.getByRole('button',{name:'Zone ein bestätigen',exact:true});
  await startZone.focus();await startZone.press('Enter');
  await cancelZone.waitFor();
  assert.equal(await cancelZone.evaluate(el=>el.getRootNode().activeElement===el),true);
  await cancelZone.press('Escape');
  await quick.getByText('Nicht ausgeführt.',{exact:true}).waitFor();
  assert.equal(await startZone.evaluate(el=>el.getRootNode().activeElement===el),true);
  await startZone.press('Enter');
  await confirmZone.waitFor();
  const otherFocus=locationNav.getByRole('button',{name:'Diese Zone im Brain',exact:true});
  await otherFocus.focus();
  await quick.getByText('Vorschau abgelaufen.',{exact:true}).waitFor({timeout:15000});
  assert.equal(await otherFocus.evaluate(el=>el.getRootNode().activeElement===el),true,
   'zone expiration does not refocus over a different control');
  assert.equal(await confirmZone.count(),0);
  assert.deepEqual((await fixture.ask({operation:'native_zone_button_audit'},'buttons')).buttons,[]);
  assert.equal((await fixture.ask({operation:'native_media_group',value:'linked'},'native_media_group')).calls,0);
  for(const colorScheme of ['light','dark']){
   await primary.emulateMedia({colorScheme});
   const paint=button=>button.evaluate(el=>getComputedStyle(el).backgroundColor);
   assert.notEqual(await paint(locationNav.getByRole('button',{name:'Diese Zone im Brain',exact:true})),await paint(startZone),
    'navigation and zone actions remain visually distinct in both themes');
  }
  await primary.emulateMedia({colorScheme:'light'});
  await appFrame.getByRole('region',{name:'Wiedergabe',exact:true}).getByText('Sonos spielt',{exact:true}).waitFor();
  const end=appFrame.getByRole('region',{name:'Zonenende',exact:true});
  await end.waitFor();
  const ordered=await appFrame.locator('ps-zone-action').first().evaluate(panel=>
    Array.from(panel.shadowRoot.querySelectorAll('[data-ps-section]:not([hidden])'),el=>el.dataset.psSection));
  assert.ok(ordered.indexOf('quick')<ordered.indexOf('light')&&ordered.indexOf('light')<ordered.indexOf('end'));
  const jumps=appFrame.getByRole('navigation',{name:'Bereiche dieser Zone'});
  await jumps.waitFor();
  await jumps.getByRole('button',{name:'Raumklima',exact:true}).waitFor();
  await jumps.getByRole('button',{name:'Reinigung',exact:true}).waitFor();
  const climate=appFrame.getByRole('region',{name:'Raumklima',exact:true});
  await climate.getByText('Modus: Heizen · Betrieb: Wartet',{exact:true}).waitFor();
  const climateOpen=climate.getByRole('button',{name:'Solltemperatur ändern',exact:true});
  await climateOpen.click();
  const draft=climate.getByRole('spinbutton',{name:/Solltemperatur/});
  await draft.waitFor();
  assert.equal(await climate.locator('hui-tile-card').count(),0,'single setpoint never duplicates the thermostat card');
  assert.equal(await climate.getByRole('heading',{name:'Fixture Thermostat',exact:true}).count(),1);
  assert.equal(await draft.evaluate(el=>el.getRootNode().activeElement===el),true);
  for(const width of [320,393]){
   await primary.setViewportSize({width,height:852});
   assert.ok(await climate.locator('.ps-climate-editor').evaluate(el=>el.scrollWidth<=el.clientWidth+1),
     'inline thermostat editor fits a narrow mobile viewport');
  }
  await draft.fill('22');
  const observeClimate=value=>fixture.ask({operation:'native_thermostat_observation',value},'native_thermostat_observation');
  assert.deepEqual((await observeClimate('running')).calls,[]);
  await climate.getByText('Modus: Heizen · Betrieb: Heizt',{exact:true}).waitFor();
  assert.equal(await draft.inputValue(),'22');
  assert.deepEqual((await observeClimate('changed')).calls,[]);
  await climate.getByText('Modus: Heizen · Betrieb: Wartet',{exact:true}).waitFor();
  assert.equal(await draft.inputValue(),'22');
  await climate.getByRole('button',{name:'Solltemperatur übernehmen',exact:true}).click();
  await climate.getByText(/Sollwert oder Modus wurde inzwischen geändert/).waitFor();
  assert.deepEqual((await observeClimate('audit')).calls,[]);
  await climate.getByText(/Schritt 0,5/).waitFor();
  assert.equal(await draft.isDisabled(),true);
  const reread=climate.getByRole('button',{name:'Aktuellen Sollwert laden',exact:true});
  await reread.focus();
  await reread.press('Enter');
  await climate.getByText(/Aktueller Sollwert geladen/).waitFor();
  assert.equal(await draft.inputValue(),'21','read-back replaces, but does not replay, the old draft');
  assert.equal(await draft.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.deepEqual((await observeClimate('audit')).calls,[]);
  await draft.fill('22.5');
  await climate.getByRole('button',{name:'Solltemperatur übernehmen',exact:true}).click();
  await climate.getByText('Solltemperatur: 22,5 °C.',{exact:true}).waitFor();
  assert.equal(await draft.inputValue(),'22.5');
  assert.equal(await draft.isDisabled(),false,'automatic readback leaves the same editor usable');
  await climate.locator('dl').getByText('22,5 °C',{exact:true}).waitFor();
  assert.deepEqual((await observeClimate('audit')).calls,[22.5]);
  await climate.getByRole('button',{name:'Temperatureinstellung schließen',exact:true}).click();
  await climate.locator('article').first().evaluate(el=>{
   const win=el.ownerDocument.defaultView;
   win.loadCardHelpers=async()=>({createCardElement:async config=>{
    const tile=el.ownerDocument.createElement('hui-tile-card');
    tile.dataset.fixtureFeature=config.features[0].type;
    return tile;
   }});
  });
  assert.deepEqual((await observeClimate('range')).calls,[22.5]);
  await climate.locator('dl').getByText('18 °C – 24 °C',{exact:true}).waitFor();
  await climateOpen.click();
  const nativeRange=climate.locator('hui-tile-card');
  await nativeRange.waitFor({state:'attached'});
  assert.equal(await nativeRange.getAttribute('data-fixture-feature'),'target-temperature');
  assert.equal(await draft.count(),0,'range-only state keeps the native HA control, not a single setpoint');
  assert.deepEqual((await observeClimate('audit')).calls,[22.5]);
  await climate.getByRole('button',{name:'Temperatureinstellung schließen',exact:true}).click();
  assert.deepEqual((await observeClimate('reset')).calls,[22.5]);
  await climate.locator('article').first().evaluate(el=>{delete el.ownerDocument.defaultView.loadCardHelpers;});

  const oldHistory=await primary.evaluate(()=>history.length);
  const oldRecorderCalls=historyCalls;
  const sensorJump=jumps.getByRole('button',{name:'Sensorwerte',exact:true});
  await sensorJump.press('Enter');
  const currentSensorList=appFrame.locator('details.ps-workspace-sensors');
  assert.equal(await currentSensorList.evaluate(el=>el.open),true);
  const currentSensorSummary=currentSensorList.locator(':scope > summary').filter({hasText:/^Weitere Sensorwerte$/});
  assert.equal(await currentSensorSummary.count(),1);
  assert.equal(await currentSensorSummary.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal(await primary.evaluate(()=>history.length),oldHistory,'sensor jump stays in the exact zone');
  // The detail jump may bring automatically hydrated, confirmed sensor
  // histories into view. It must not request the bulk/no-unit/foreign
  // inventory or an unbounded interval from Recorder.
  // The fixture directly assigns dashboard lux _0 to native zone 0 (and
  // _1 to zone 1). Confirm the exact admitted current card before including
  // this one visible-history candidate; never broaden to its foreign peer.
  const localDashboardLux='sensor.fixture_dashboard_lux_0',foreignDashboardLux='sensor.fixture_dashboard_lux_1';
  const luxIdentity=await currentSensorList.evaluate((detail,{entity,foreign})=>{
   const panel=detail.getRootNode().host,h=panel?.ha,states=h?.states;
   const reading=detail.querySelectorAll(`[data-ps-sensor-reading="${entity}"]`),chart=detail.querySelectorAll(`[data-ps-sensor-compact="${entity}"]`);
   const card=reading.length===1?reading[0].closest('dl>div'):null,sample=states&&Object.hasOwn(states,entity)?states[entity]:null,attrs=sample?.attributes;
   return {scope:panel?.isConnected===true&&panel.ownerDocument===detail.ownerDocument&&panel.anchor==='binary_sensor.native_presence_0'&&(panel.room??null)===null&&h?.connection?.connected===true,
    readings:reading.length,charts:chart.length,sameCard:!!card&&chart.length===1&&card.contains(chart[0]),
    visible:!!card&&chart.length===1&&card.isConnected&&chart[0].isConnected&&detail.open===true&&!card.closest('[hidden]')&&!chart[0].closest('[hidden]')&&
     card.getClientRects().length>0&&chart[0].getClientRects().length>0&&getComputedStyle(chart[0]).visibility==='visible',
    sample:sample?.entity_id===entity&&Object.hasOwn(sample,'entity_id')&&Object.hasOwn(sample,'attributes')&&typeof sample.state==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(sample.state.trim())&&Number.isFinite(Number(sample.state))&&attrs?.unit_of_measurement==='lx'&&attrs?.device_class==='illuminance'&&Object.hasOwn(attrs,'unit_of_measurement')&&Object.hasOwn(attrs,'device_class')&&
     ['restored','assumed_state'].every(key=>!(key in attrs)||Object.hasOwn(attrs,key)&&attrs[key]===false),
    foreign:panel.shadowRoot.querySelectorAll(`[data-ps-sensor-reading="${foreign}"],[data-ps-sensor-compact="${foreign}"]`).length};
  },{entity:localDashboardLux,foreign:foreignDashboardLux});
  assert.deepEqual(luxIdentity,{scope:true,readings:1,charts:1,sameCard:true,visible:true,sample:true,foreign:0});
  const allowedAutoHistory=new Set(['sensor.native_zone_00_temperatur','sensor.native_zone_00_luftfeuchtigkeit',
   'sensor.native_zone_00_partroom_temperature','sensor.native_brain_temperature','sensor.protocol_native_lux',localDashboardLux]);
  const assertAutoHistory=()=>{
   const reads=historyRequests.slice(oldRecorderCalls),entities=reads.flatMap(read=>read.entity_ids);
   assert.equal(new Set(entities).size,entities.length,'visible automatic histories are not fetched twice within the same zone view');
   for(const read of reads){
    assert.ok(Array.isArray(read.entity_ids)&&read.entity_ids.length>=1&&read.entity_ids.length<=8);
    assert.equal(new Set(read.entity_ids).size,read.entity_ids.length);
    assert.ok(read.entity_ids.every(id=>allowedAutoHistory.has(id)),JSON.stringify(read.entity_ids));
    assert.equal(Date.parse(read.end_time)-Date.parse(read.start_time),6*3600000);
    assert.equal(read.include_start_time_state,false);assert.equal(read.significant_changes_only,false);
    assert.equal(read.minimal_response,false);assert.equal(read.no_attributes,false);
   }
  };
  assertAutoHistory();
  const returnToJumps=appFrame.getByRole('button',{name:'Zur Bereichsauswahl',exact:true});
  assert.equal(await returnToJumps.count(),1);
  assert.equal(await currentSensorList.evaluate(el=>el.nextElementSibling?.textContent),'Zur Bereichsauswahl');
  await returnToJumps.press('Enter');
  assert.equal(await sensorJump.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal(await returnToJumps.count(),0,'return button is removed once focus returns to its source');
  assert.equal(await primary.evaluate(()=>history.length),oldHistory,'return does not create a navigation entry');
  const runJump=jumps.getByRole('button',{name:'Regelspuren',exact:true});
  assert.equal(await zoneEvidence.evaluate(el=>el.open),true,'modern zone automatically opens evidence');
  await zoneEvidence.locator(':scope > summary').click();
  assert.equal(await zoneEvidence.evaluate(el=>el.open),false,'the user can deliberately collapse evidence');
  await runJump.press('Enter');
  assert.equal(await zoneEvidence.evaluate(el=>el.open),true);
  assert.equal(await zoneEvidence.locator(':scope > summary').evaluate(el=>el.getRootNode().activeElement===el),true);
  await zoneEvidence.locator('.ps-run-check time').waitFor();
  assertAutoHistory();
  await returnToJumps.press('Enter');
  assert.equal(await runJump.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal(await primary.evaluate(()=>history.length),oldHistory,'reading evidence does not leave the zone');
  await jumps.getByRole('button',{name:'Wiedergabe',exact:true}).click();
  const playback=appFrame.getByRole('heading',{name:'Wiedergabe',exact:true});
  assert.equal(await playback.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.ok(await playback.evaluate(el=>el.getBoundingClientRect().top<el.ownerDocument.defaultView.innerHeight));
  assert.equal(await appHash(),'#ps-native-zones');
  assert.equal(await primary.evaluate(()=>history.length),oldHistory);
  await jumps.getByRole('button',{name:'Licht',exact:true}).click();
  assert.equal(await appFrame.getByRole('heading',{name:'Licht',exact:true})
   .evaluate(el=>el.getRootNode().activeElement===el),true);

  failBrainRead='overview';
  await appFrame.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
  await appFrame.getByText('Die Zonenübersicht konnte nicht geladen werden.',{exact:true}).waitFor();
  const brainHeading=appFrame.locator('#ps-view-title');
  assert.equal(await brainHeading.textContent(),'3D-Brain');
  assert.equal(await brainHeading.evaluate(el=>el.ownerDocument.activeElement===el),true);
  assert.equal(await appFrame.locator('.brain-panel').count(),0,'no stale map on overview error');
  assert.equal(failedBrainReads,1);
  await appFrame.getByRole('button',{name:'Zonenübersicht neu lesen',exact:true}).click();
  await appFrame.getByRole('button',{name:'Zone bedienen',exact:true}).waitFor();
  await appFrame.getByRole('region',{name:'Zonenkarte: native presence 0',exact:true}).waitFor();
  assert.equal(await appFrame.getByRole('heading',{name:'3D-Brain',exact:true}).count(),1,
   'the integrated Brain has one visible page heading');
  await appFrame.getByText('Zonen erkunden und bestätigte Regelwege nachvollziehen.',{exact:true}).waitFor();
  assert.equal(await current('brain'),'page');
  assert.equal(await appHash(),'#ps-native-brain');
  await appFrame.getByRole('button',{name:'Gesamtübersicht',exact:true}).click();
  await appFrame.getByRole('region',{name:'Karte aller Habituszonen',exact:true}).waitFor();
  const mapPin=appFrame.locator('.native-brain-markers button[data-brain-key="binary_sensor.native_presence_0"]');
  const mapList=appFrame.locator('.native-brain-list[data-scope=overview]');
  const mapCard=mapList.locator('li').filter({has:appFrame.getByRole('button',{name:'In native presence 0 zoomen',exact:true})});
  const mapStatus=mapCard.locator('.brain-overview-presence');
  await mapStatus.filter({hasText:/^Anwesend$/}).waitFor();
  assert.equal(await mapPin.getAttribute('data-zone-presence'),'on');
  await presence('off','Nicht anwesend',mapStatus);
  assert.equal(await mapPin.getAttribute('data-zone-presence'),'off');
  await presence('unknown','Anwesenheit unbekannt',mapStatus);
  assert.equal(await mapPin.getAttribute('data-zone-presence'),'unknown');
  await presence('on','Anwesend',mapStatus);
  const scopeGeometry=(objects=appFrame.locator('.brain-objects'))=>objects.evaluate(root=>
   [...root.querySelectorAll('circle')].map(circle=>[circle.getAttribute('r'),circle.parentNode.getAttribute('transform')]));
  const turnCamera=()=>appFrame.getByRole('button',{name:'Links drehen',exact:true}).click();
  const zoomCamera=()=>appFrame.getByRole('button',{name:'Heranzoomen',exact:true}).click();
  const cameraBar=appFrame.getByRole('group',{name:'Kartenansicht bedienen',exact:true});
  await cameraBar.getByRole('group',{name:'Drehen',exact:true}).waitFor();
  await cameraBar.getByRole('group',{name:'Zoom',exact:true}).waitFor();
  const settleBrainSize=()=>appFrame.locator('.brain-figure').evaluate(el=>new Promise(resolve=>{
    const win=el.ownerDocument.defaultView;win.requestAnimationFrame(()=>win.requestAnimationFrame(resolve));
  }));
  // A Full overview first lays out the symbolic points, then redraws the
  // same saved camera with the asynchronous current anatomical assignment.
  // Compare only the actual complete settled surface, not a transient layout.
  const settledOverviewGeometry=async()=>{
    const figure=appFrame.locator('.brain-panel[data-brain-level="overview"] .brain-figure[data-anatomy-underlay="true"][data-anatomy-anchored][data-anatomy-fully-bound]:has(canvas.brain-anatomy-underlay:not([hidden]))');
    await figure.waitFor({state:'visible',timeout:30000});
    const canvas=figure.locator('canvas.brain-anatomy-underlay:not([hidden])');
    await canvas.waitFor({state:'visible',timeout:30000});
    assert.equal(await canvas.count(),1,'one current complete overview surface');
    await settleBrainSize();
    const geometry=await scopeGeometry(figure.locator('.brain-objects'));
    assert.equal(geometry.length,13,'complete overview marker geometry');
    return geometry;
  };
  const initialOverview=await settledOverviewGeometry();
  // Bind the genuine selected volume to the exact already admitted overview
  // color, rather than expecting the incident's random fixture registry slot.
  const atlasRoot=path.join(root,'pilotsuite/pilotsuite/web/app-panel');
  const hashAsset=raw=>require('node:crypto').createHash('sha256').update(raw).digest('hex');
  const manifestRaw=fs.readFileSync(path.join(atlasRoot,'brain-volume-r48-v1-manifest.json'));
  assert.equal(hashAsset(manifestRaw),'e0e3b8991b80c711c8542e8c59aac8bdb49e0fbce0cbcd9fb29487fea0092a20');
  const manifest=JSON.parse(manifestRaw),paletteRaw=fs.readFileSync(path.join(atlasRoot,'brain-anatomy-segments-v1.json'));
  assert.equal(hashAsset(paletteRaw),manifest.sourceAssetPins['brain-anatomy-segments-v1.json']);
  const palette=JSON.parse(paletteRaw).slice(0,13).map((row,slot)=>{assert.equal(row.id,slot);return row.color.toLowerCase();});
  const cameraAnchor='binary_sensor.native_presence_0',swatch=mapCard.locator('.brain-overview-swatch[data-zone-key="'+cameraAnchor+'"] circle');
  assert.equal(await swatch.count(),1);
  const hue=(await swatch.getAttribute('fill')).toLowerCase(),slot=palette.indexOf(hue);
  assert(slot>=0&&palette.lastIndexOf(hue)===slot,'selected zone has one actually assigned canonical anatomical color');
  const asset='brain-volume-r48-v1-slot-'+slot,files=manifest.views['slot-'+slot].files,
   vertex=fs.readFileSync(path.join(atlasRoot,asset+'.vertices.bin'));
  assert.equal(vertex.length,files[asset+'.vertices.bin'].bytes);
  assert.equal(hashAsset(vertex),files[asset+'.vertices.bin'].sha256);
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<vertex.length;i+=24)for(let k=0;k<3;k++){
   const v=vertex.readFloatLE(i+k*4);lo[k]=Math.min(lo[k],v);hi[k]=Math.max(hi[k],v);
  }
  const expectedSelectedAtlas={anchor:cameraAnchor,hue,center:hi.map((n,k)=>Math.fround((n+lo[k])/2)),
   scale:Math.fround(Math.min(1.6,1.8/Math.max(...hi.map((n,k)=>n-lo[k])))),
   vertexBytes:vertex.length,indexBytes:files[asset+'.indices.bin'].bytes};
  assert(await appFrame.locator('ps-zone-action').first().evaluate(host=>{
   const doc=host.ownerDocument,actor=host.ha?.user?.id,connection=host.ha?.connection;
   if(!host.isConnected||!actor||host.ha?.user?.is_admin!==true||connection?.connected!==true)return false;
   doc.stockCameraOwnerWitness={host,doc,actor,connection,socket:connection.socket??null};return true;
  }));
  const settledSelectedFrame=async()=>{
   const zone=appFrame.getByRole('region',{name:'Zonenkarte: native presence 0',exact:true});
   const figure=zone.locator('.brain-figure[data-anatomy-mini="true"][data-anatomy-underlay="true"]:has(canvas.brain-anatomy-underlay:not([hidden]))');
   await figure.waitFor({state:'visible',timeout:30000});
   await zone.locator('.brain-mini-anatomy-status').filter({hasText:/^Dieselbe anatomische Zone.*Zugeordnete Entitäten auf diesem Modellsegment/}).waitFor({state:'visible',timeout:30000});
   await settleBrainSize();
   return assertStockSelectedAtlasFrame(await figure.evaluate(inspectStockSelectedAtlasFrame),expectedSelectedAtlas);
  };
  const sameSelectedCamera=(frame,bookmark)=>{
   assert.deepEqual(frame.markers,bookmark.markers,'same exact selected marker identities');
   assert.deepEqual(frame.keyed,bookmark.keyed,'same exact raw geometry for each selected marker');
   assert.deepEqual(frame.pose,bookmark.pose,'same current selected renderer camera uniforms');
  };
  const tilt=cameraBar.getByRole('group',{name:'Neigen',exact:true});
  assert.equal(await tilt.getByRole('button').count(),2);
  for(const width of [1280,320,393]){
    await primary.setViewportSize({width,height:852});
    await settleBrainSize();
    const metrics=await cameraBar.getByRole('button').evaluateAll(elements=>elements.map(el=>{
      const {x,y,width,height}=el.getBoundingClientRect();
      return {key:el.dataset.camera,x,y,width,height,viewport:el.ownerDocument.defaultView.innerWidth};
    }));
    assert.deepEqual(metrics.map(m=>m.key),['ArrowLeft','ArrowRight','-','+','reset','ArrowUp','ArrowDown']);
    assert.ok(metrics.every(m=>m.height>=44&&m.width>=44&&m.x>=0&&m.x+m.width<=m.viewport),JSON.stringify(metrics));
    assert.ok(metrics.slice(0,5).every(m=>Math.abs(m.y-metrics[0].y)<1),'all five original camera actions stay on one row');
    const [up,down]=metrics.slice(5);
    assert.ok(Math.abs(up.y-down.y)<1&&up.x+up.width<=down.x,'tilt controls wrap as one pair');
    assert.ok(metrics.every((a,i)=>metrics.slice(i+1).every(b=>a.x+a.width<=b.x||b.x+b.width<=a.x||
      a.y+a.height<=b.y||b.y+b.height<=a.y)),'camera targets never overlap');
    const beforeTilt=await scopeGeometry(),input=width===1280?'click':'tap';
    await tilt.getByRole('button',{name:'Nach oben neigen',exact:true})[input]();
    assert.notDeepEqual(await scopeGeometry(),beforeTilt,'one activation tilts the camera');
    await tilt.getByRole('button',{name:'Nach unten neigen',exact:true})[input]();
    assert.deepEqual(await scopeGeometry(),beforeTilt,'opposite tilt restores the view');
  }
  const rotate=cameraBar.getByRole('button',{name:'Links drehen',exact:true});
  await rotate.focus();await rotate.press('Enter');
  const rotated=await scopeGeometry();
  assert.notDeepEqual(rotated,initialOverview,'keyboard activates the rotation button');
  await cameraBar.getByRole('button',{name:'Heranzoomen',exact:true}).tap();
  assert.notDeepEqual(await scopeGeometry(),rotated,'the touch zoom button still changes the camera');
  const overviewBookmark=await settledOverviewGeometry();
  assert.notDeepEqual(overviewBookmark,initialOverview,'overview zoom and rotation move the marks');
  const brainSearch=appFrame.locator('.brain-zone-search');
  const findBrainZone=brainSearch.getByRole('searchbox',{name:'Brain durchsuchen',exact:true});
  await primary.setViewportSize({width:320,height:852});
  await settleBrainSize();
  const narrowBookmark=await scopeGeometry();
  await findBrainZone.fill('native 0');
  // Modern overview search includes confirmed device/entity hints as well
  // as zones. Its status counts all candidates, while the map list still
  // filters only zone names and must not change markers or geometry.
  await brainSearch.getByRole('status').filter({hasText:/^[1-9]\d* Treffer(?: · erste [1-9]\d* sichtbar)?$/}).waitFor();
  for(const id of [0,10])await brainSearch.getByRole('button',{name:`Im Brain finden: native presence ${id} · native presence ${id} · binary_sensor.native_presence_${id}`,exact:true}).waitFor();
  assert.equal(await mapList.locator('li:visible').count(),2);
  assert.equal(await mapCard.isVisible(),true);
  assert.equal(await appFrame.locator('.native-brain-markers button').count(),13,'filter leaves all map markers available');
  assert.deepEqual(await scopeGeometry(),narrowBookmark,'filter preserves camera');
  await presence('off','Nicht anwesend',mapStatus);
  await presence('on','Anwesend',mapStatus);
  assert.equal(await findBrainZone.evaluate(el=>el.getRootNode().activeElement===el),true);
  await findBrainZone.fill('not a matching map zone');
  await brainSearch.getByRole('status').filter({hasText:'Keine passenden Treffer im geladenen Bereich.'}).waitFor();
  assert.equal(await brainSearch.locator('.brain-search-results button').count(),0);
  assert.equal(await mapList.locator('li:visible').count(),0);
  await appFrame.locator('.brain-zone-search').getByRole('button',{name:'Suche leeren',exact:true}).click();
  assert.equal(await mapList.locator('li:visible').count(),13);
  assert.deepEqual(await scopeGeometry(),narrowBookmark);
  await primary.setViewportSize({width:393,height:852});
  await settleBrainSize();
  failBrainRead='zone';
  await mapCard.getByRole('button',{name:'In native presence 0 zoomen',exact:true}).click();
  await appFrame.getByText('Die Zone konnte nicht geladen werden. Es werden keine alten Zonendaten angezeigt.',{exact:true}).waitFor({timeout:8000}).catch(async error=>{
    const snapshot=await appFrame.locator('ps-zone-action').first().evaluate(panel=>({
      headings:[...panel.shadowRoot.querySelectorAll('h1,h2')].map(el=>el.textContent),
      note:panel.shadowRoot.querySelector('.brain-historical-selection')?.textContent,
      level:panel.shadowRoot.querySelector('.brain-panel')?.dataset.brainLevel,
    }));
    throw new Error('Zonen-Fehlerprobe: '+JSON.stringify({snapshot,failedBrainReads,failBrainRead}),{cause:error});
  });
  assert.equal(await appFrame.getByRole('button',{name:'Zone bedienen',exact:true}).count(),0);
  assert.equal(failedBrainReads,2);
  assert.deepEqual(await scopeGeometry(),overviewBookmark);
  failBrainRead='topology';
  const retryBrain=appFrame.getByRole('button',{name:'Zone im Brain neu lesen',exact:true});
  await retryBrain.click();
  await appFrame.getByText('Regelstruktur konnte nicht geladen werden. Die Sensoren dieser Zone bleiben sichtbar.',{exact:true}).waitFor();
  assert.equal(await appFrame.locator('.brain-drawing .brain-verified-live').count(),0);
  assert.equal(failedBrainReads,3);
  await retryBrain.click();
  await retryBrain.waitFor({state:'hidden'});
  await appFrame.getByRole('button',{name:'Zone bedienen',exact:true}).waitFor();
  // The actual successful retry must rebind the previously confirmed full
  // assignment; a merely visible symbolic grid is not a selected atlas.
  await settledSelectedFrame();
  const stage=appFrame.locator('.brain-figure');
  await stage.focus();
  const panel=appFrame.locator('.brain-panel');
  const legend=appFrame.getByRole('region',{name:'Legende der Karte'});
  const expectedLegend=[
    ['configured','Nur konfiguriert','.brain-configured-edge'],
    ['association','Konfigurierter Bedingungs- oder Helferbezug · keine Ausführung bestätigt','.brain-rule-association'],
    ['pulse','Sensorwert geändert','.brain-live-input-pulse'],
    ['verified-history','Historisch belegter Regelweg','.brain-verified-history'],
    ['verified','Neu bestätigter Regelweg','.brain-verified-edge.brain-verified-live,.brain-verified-live .brain-verified-edge'],
    ['active-path','Pfad läuft','.brain-running-path'],
    ['overview-current','Umrandeter Zonenpunkt · belegter aktueller Pfad','[data-overview-current-path]'],
    ['timer','Nachlauf aktiv','.brain-timer-active'],
    ['target','Ziel aus Regelspur','.brain-resolved-target'],
    ['manual','Manueller Modus · Licht an','.brain-manual-path'],
  ];
  const legendRows=legend.locator('.brain-legend-list > li');
  const legendToggle=legend.getByText('Was bedeutet das?',{exact:true});
  const legendNote=legend.getByText(/Ein aktiver Nachlauf ist/);
  const checkVisibleLegend=async()=>assert.deepEqual(...await legend.evaluate((node,kinds)=>{
    const drawing=node.parentElement.querySelector('.brain-drawing');
    const actual=[...node.querySelectorAll('.brain-legend-list > li:not([hidden])')].map(li=>li.dataset.legendKind);
    const expected=kinds.filter(([, ,selector])=>[...drawing.querySelectorAll(selector)].some(shape=>shape.localName!=='path'||!!shape.getAttribute('d')?.trim())).map(([kind])=>kind);
    return [actual,expected];
  },expectedLegend),'collapsed legend contains only types drawn in this view');
  await checkVisibleLegend();
  await legendToggle.press('Enter');
  await legendNote.waitFor();
  const selectedZoneLegend=expectedLegend.filter(([kind])=>kind!=='overview-current');
  for(const [kind,label] of expectedLegend){
    const row=legend.locator('.brain-legend-'+kind);
    assert.equal(await row.textContent(),label);
    if(kind==='overview-current')assert.equal(await row.isVisible(),false,'the overview outline is never presented as a selected-zone path');
    else await legend.getByText(label,{exact:true}).waitFor();
  }
  assert.equal(await legendRows.count(),expectedLegend.length,'only the expected semantic legend kinds');
  assert.deepEqual(await legendRows.evaluateAll(rows=>rows.map(row=>row.dataset.legendKind)),expectedLegend.map(([kind])=>kind),'exact ordered semantic legend identities without duplicates');
  assert.equal(await legend.locator('.brain-legend-list > li:visible').count(),selectedZoneLegend.length);
  for(const colorScheme of ['light','dark']){
    await primary.emulateMedia({colorScheme});
    assert.equal(await legend.evaluate(node=>node.scrollWidth<=node.clientWidth),true);
    const patterns=await legend.locator('.brain-legend-list > li:visible .brain-legend-sample').evaluateAll(nodes=>nodes.map(node=>{
     const sample=getComputedStyle(node,'::before');
     return [sample.backgroundImage,sample.backgroundColor,sample.borderRadius].join('|');
    }));
    assert.equal(new Set(patterns).size,selectedZoneLegend.length,'map symbols remain visually distinct in '+colorScheme);
  }
  await primary.emulateMedia({colorScheme:'light'});
  await legendToggle.press('Enter');
  await legendNote.waitFor({state:'hidden'});
  for(const width of [320,393]){
    await primary.setViewportSize({width,height:852});
    await settleBrainSize();
    const geometryBeforeHelp=await scopeGeometry();
    await checkVisibleLegend();
    assert.equal(await legendNote.isVisible(),false);
    assert.equal(await legendToggle.evaluate(el=>{const box=el.getBoundingClientRect();
      return box.height>=44&&box.right<=el.ownerDocument.defaultView.innerWidth;}),true);
    await legendToggle.press('Enter');
    await legendNote.waitFor();
    assert.equal(await legendRows.evaluateAll(rows=>rows.filter(row=>row.getClientRects().length).length),selectedZoneLegend.length);
    assert.deepEqual(await scopeGeometry(),geometryBeforeHelp);
    await legendToggle.press('Enter');
    await legendNote.waitFor({state:'hidden'});
    await checkVisibleLegend();
    assert.deepEqual(await scopeGeometry(),geometryBeforeHelp);
  }
  await stage.focus();
  const prePagingGeometry=await scopeGeometry();
  const sensorsPager=appFrame.getByRole('navigation',{name:'Sensoren blättern',exact:true});
  const rulesPager=appFrame.getByRole('navigation',{name:'Automationen blättern',exact:true});
  await sensorsPager.getByText('Sensoren 1–6 von', {exact:false}).waitFor();
  await rulesPager.getByText('Automationen 1–4 von', {exact:false}).waitFor();
  const nextSensors=sensorsPager.getByRole('button',{name:'Weitere Sensoren',exact:true});
  await nextSensors.focus();await nextSensors.press('Enter');
  await sensorsPager.getByText('Sensoren 7–', {exact:false}).waitFor();
  await rulesPager.getByText('Automationen 1–4 von', {exact:false}).waitFor();
  const previousSensors=sensorsPager.getByRole('button',{name:'Vorige Sensoren',exact:true});
  const keptDirection=await nextSensors.isEnabled()?nextSensors:previousSensors;
  assert.equal(await keptDirection.evaluate(el=>el.getRootNode().activeElement===el),true);
  await previousSensors.press('Enter');
  await sensorsPager.getByText('Sensoren 1–6 von', {exact:false}).waitFor();
  assert.equal(await nextSensors.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.deepEqual(await scopeGeometry(),prePagingGeometry,'same-zone paging preserves camera and restores the original page');
  await stage.focus();
  const radius=()=>stage.locator('.brain-objects circle').first().getAttribute('r');
  let former=await radius();
  for(let n=0;n<4;n++){
    await stage.dispatchEvent('wheel',{deltaY:-25,deltaMode:0,bubbles:true,cancelable:true});
    const currentRadius=await radius();
    assert.ok(Number(currentRadius)>Number(former),'wheel zoom changes the geometry in small steps');
    assert.equal(await panel.getAttribute('data-brain-level'),'zone');
    former=currentRadius;
  }
  await appFrame.getByRole('button',{name:'Ansicht zurücksetzen',exact:true}).click();
  const pinch=await stage.evaluate(stage=>{
    // Synthetic PointerEvents use the real handlers; there are no physical
    // fingers registered with the UA, so capture is stubbed for this test.
    const realCapture=stage.setPointerCapture;
    stage.setPointerCapture=()=>{};
    const radius=()=>Number(stage.querySelector('.brain-objects circle').getAttribute('r'));
    const level=()=>stage.closest('.brain-panel').dataset.brainLevel;
    const touch=(type,id,x)=>stage.dispatchEvent(new PointerEvent(type,{
      pointerId:id,pointerType:'touch',clientX:x,clientY:120,button:0,bubbles:true,cancelable:true
    }));
    try{
      touch('pointerdown',31,95);touch('pointerdown',32,200);
      const points=[[radius(),level()]];
      for(const x of [215,230,245,230,215]){
        touch('pointermove',32,x);points.push([radius(),level()]);
      }
      touch('pointerup',31,95);touch('pointerup',32,215);
      return points;
    }finally{stage.setPointerCapture=realCapture;}
  });
  assert.ok(pinch.every(([,level])=>level==='zone'),'pinch across the old threshold does not switch level');
  assert.ok(pinch[0][0]<pinch[1][0]&&pinch[1][0]<pinch[2][0]&&pinch[2][0]<pinch[3][0]
    &&pinch[3][0]>pinch[4][0]&&pinch[4][0]>pinch[5][0],'pinch zooms both ways in small steps');


  await turnCamera();
  const selectedBeforeReveal=await settledSelectedFrame();
  const revealFigure=await stage.elementHandle();assert(revealFigure);
  const temperatureKey=panel.locator('.native-brain-markers button[data-brain-key="sensor.native_brain_temperature"]');
  assert.equal(await temperatureKey.count(),1,'exact selected temperature marker missing or duplicated');
  const revealMarker=await temperatureKey.elementHandle();assert(revealMarker);
  const revealSeq=await revealFigure.evaluate(figure=>figure.getRootNode().host?.seq);
  assert(Number.isSafeInteger(revealSeq));
  const revealHash=await appHash();
  await quiet('temperature-marker-reveal-start');
  const zoneBookmarkFrame=await revealStockTemperatureMarker({
   marker:temperatureKey,initial:selectedBeforeReveal,
   markerState:()=>temperatureKey.evaluate((el,{original,figure,seq,anchor})=>{
    const host=figure.getRootNode().host,doc=figure.ownerDocument,witness=doc.stockCameraOwnerWitness;
    if(el!==original||!el.isConnected||!figure.isConnected||!figure.contains(el)||el.ownerDocument!==doc||el.dataset.brainKey!=='sensor.native_brain_temperature'||
       el.dataset.nodeType!=='input'||host!==witness?.host||host.anchor!==anchor||host.seq!==seq||host.nativeView!=='brain'||host.room!==null||
       host.ha?.user?.id!==witness.actor||host.ha?.user?.is_admin!==true||host.ha?.connection!==witness.connection||witness.connection?.connected!==true||
       (witness.connection.socket??null)!==witness.socket||witness.socket&&witness.socket.readyState!==1||doc.hidden)return null;
    const style=doc.defaultView.getComputedStyle(el),box=el.getBoundingClientRect();
    return {hidden:el.hidden,ready:!el.hidden&&!el.disabled&&el.tabIndex>=0&&el.getAttribute('aria-hidden')!=='true'&&
     style.display!=='none'&&style.visibility==='visible'&&box.width>0&&box.height>0};
   },{original:revealMarker,figure:revealFigure,seq:revealSeq,anchor:cameraAnchor}),
   readFrame:async()=>assertStockSelectedAtlasFrame(await revealFigure.evaluate(inspectStockSelectedAtlasFrame),expectedSelectedAtlas),
   turn:()=>cameraBar.getByRole('button',{name:'Rechts drehen',exact:true}).click({timeout:2500}),
   settle:settleBrainSize,
   counts:()=>[scopedReadAudit.length,historyCalls,deviceWrites.length,sceneRequests.length,browserMutationAudit.length,traceSocket],
   report:(state,turns)=>console.log('Stock selected temperature marker',JSON.stringify({state,turns})),
  }),zoneBookmark=zoneBookmarkFrame.geometry;
  assert.equal(await appHash(),revealHash,'ordinary yaw keeps the exact selected route');
  const tempMarker=temperatureKey.and(panel.locator('.native-brain-markers').getByRole('button',{name:/Native Brain Temperature/}));
  assert.equal(await tempMarker.count(),1,'exact visible temperature pin retains its accessible name');
  await tempMarker.focus();
  assert.equal(await tempMarker.evaluate(el=>el.getRootNode().activeElement===el),true);
  const quickHistory=panel.getByRole('tooltip');
  await quickHistory.getByRole('img',{name:'Native Brain Temperature · Verlauf der letzten 6 Stunden',exact:true}).waitFor();
  await quickHistory.locator('.brain-sensor-current').getByText('18,75 °C',{exact:true}).waitFor();
  assert.equal(await quickHistory.getByRole('status').count(),0,'passive hover must not announce changes');
  assert.equal(await panel.getAttribute('data-brain-level'),'zone');
  assert.deepEqual(await scopeGeometry(),zoneBookmark,'quick history does not reposition the map');
  await tempMarker.press('Escape');
  await quickHistory.waitFor({state:'hidden'});
  // Trusted Enter now deliberately focuses the exact sensor. The passive
  // hover above must remain stationary; pinned period changes preserve the
  // new camera and Escape restores the original zone bookmark.
  await quiet('passive-history-settled');
  const beforePinReads=scopedReadAudit.length,beforePinWrites=deviceWrites.length,beforePinScenes=sceneRequests.length;
  const beforePinHash=await appHash(),pinTraceStart=scopedTrace.length;
  const pinEntity='sensor.native_brain_temperature',pinAnchor='binary_sensor.native_presence_0';
  const passive= [...scopedTrace].reverse().find(row=>row.event==='request'&&row.type==='history/history_during_period'&&row.entities.length===1&&row.entities[0]===pinEntity&&row.historyHours===6);
  assert(passive,'prior genuine passive sensor history on the current App socket');
  const pinPanel=appFrame.locator('ps-zone-action').first();
  const pinOwner=await pinPanel.evaluate(node=>{
   const w=node.ownerDocument.defaultView,h=node.ha;
   if(!h?.user?.id||h.connection?.connected!==true)throw Error('wrong genuine App actor/socket');
   w.pinChartFixtureOwner={node,doc:node.ownerDocument,actor:h.user.id,connection:h.connection,seq:node.seq};
   return true;
  });assert(pinOwner);
  const samePinOwner=()=>pinPanel.evaluate(node=>{const p=node.ownerDocument.defaultView.pinChartFixtureOwner,h=node.ha;return p?.node===node&&p.doc===node.ownerDocument&&p.actor===h.user.id&&p.connection===h.connection&&h.connection.connected===true&&p.seq===node.seq;});
  phase('pinned-chart-6');
  try{
  await tempMarker.press('Enter');
  const pinnedHistory=panel.getByRole('region',{name:'Verlauf: Native Brain Temperature',exact:true});
  await pinnedHistory.waitFor();
  const quickRange=pinnedHistory.getByRole('combobox',{name:'Zeitraum',exact:true});
  await quickRange.waitFor();
  assert.equal(await quickRange.inputValue(),'6');
  assert.equal(await quickRange.evaluate(el=>el.getRootNode().activeElement===el),true);
  await panel.locator('.brain-figure:not([data-brain-flight])').waitFor({state:'attached'});
  assert.equal(await stage.getAttribute('data-brain-flight'),null);
  const pinnedBookmark=await scopeGeometry();
  assert.notDeepEqual(pinnedBookmark,zoneBookmark,'trusted sensor pin deliberately changes the camera');
  assert.equal(await panel.getAttribute('data-brain-level'),'zone');assert.equal(await appHash(),beforePinHash);
  // Wait for the actual initial pinned chart, not only its selector, before
  // changing periods. Each complete chart must retain its scope pre/post.
  await pinnedHistory.getByRole('img',{name:'Native Brain Temperature · Verlauf der letzten 6 Stunden',exact:true}).waitFor();
  await quiet('pinned-chart-6-settled');assert.equal(await samePinOwner(),true);
  phase('pinned-chart-24');
  await quickRange.dispatchEvent('pointerdown',{button:0,pointerId:51,pointerType:'touch'});
  await quickRange.dispatchEvent('pointerup',{button:0,pointerId:51,pointerType:'touch'});
  assert.equal(await quickRange.evaluate(el=>el.getRootNode().activeElement===el),true);
  await quickRange.selectOption('24');
  await pinnedHistory.getByRole('img',{name:'Native Brain Temperature · Verlauf der letzten 24 Stunden',exact:true}).waitFor();
  assert.equal(await pinnedHistory.getByRole('status').count(),1,'only pinned history announces load status');
  assert.equal(await pinnedHistory.locator('.brain-sensor-current').getAttribute('role'),null);
  assert.equal(await panel.getAttribute('data-brain-level'),'zone');
  assert.deepEqual(await scopeGeometry(),pinnedBookmark,'changing the pinned history period does not reposition the newly focused map');
  await quiet('pinned-chart-24-settled');assert.equal(await samePinOwner(),true);
  phase('pinned-chart-escape');await quickRange.press('Escape');
  await pinnedHistory.waitFor({state:'hidden'});
  assert.equal(await stage.getAttribute('data-brain-flight'),null);
  assert.deepEqual(await scopeGeometry(),zoneBookmark,'Escape restores the exact original pre-focus zone bookmark');
  assert.equal(await tempMarker.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal(await panel.getAttribute('data-brain-level'),'zone');assert.equal(await appHash(),beforePinHash);
  assert.equal(deviceWrites.length,beforePinWrites);assert.equal(sceneRequests.length,beforePinScenes);
  await quiet('pinned-chart-escape-settled');assert.equal(await samePinOwner(),true);
  const addedPinReads=scopedReadAudit.slice(beforePinReads),pinTrace=scopedTrace.slice(pinTraceStart);
  const requests=pinTrace.filter(row=>row.event==='request'),results=pinTrace.filter(row=>row.event==='result');
  // Exact existing `showBrainSensorDetail`: scope-before, exact Recorder
  // request, scope-after, for each selected period. No other workspace
  // mode, sensor, route, or extra map request is allowed.
  const scopeFields=['anchor','id','include_history_sources','type'];
  const historyFields=['end_time','entity_ids','id','include_start_time_state','minimal_response','no_attributes','significant_changes_only','start_time','type'];
  assert.equal(requests.length,6);assert.equal(results.length,6);
  assert.deepEqual(addedPinReads, [6,24].flatMap(()=>[{type:'pilotsuite_single_action/workspace',anchor:pinAnchor},{type:'history/history_during_period',anchor:null},{type:'pilotsuite_single_action/workspace',anchor:pinAnchor}]));
  for(const [index,hours] of [6,24].entries()){
   const [pre,history,post]=requests.slice(index*3,index*3+3),phaseName='pinned-chart-'+hours;
   for(const row of [pre,post]){assert.equal(row.type,'pilotsuite_single_action/workspace');assert.equal(row.anchor,pinAnchor);assert.equal(row.historySources,true);assert.deepEqual(row.fields,scopeFields);assert.equal(row.fieldCount,scopeFields.length);assert.equal(row.entityCount,null);assert.deepEqual(row.entities,[]);}
   assert.equal(history.type,'history/history_during_period');assert.equal(history.anchor,null);assert.equal(history.entityCount,1);assert.deepEqual(history.entities,[pinEntity]);assert.equal(history.historyHours,hours);assert.deepEqual(history.fields,historyFields);assert.equal(history.fieldCount,historyFields.length);assert.equal(history.recorderFlagsExact,true);
   for(const row of [pre,history,post]){
    assert.equal(row.phase,phaseName);assert.equal(row.socket,passive.socket);
    const matching=results.filter(answer=>answer.sequence===row.sequence&&answer.id===row.id&&answer.socket===row.socket&&answer.success===true);assert.equal(matching.length,1);
    assert(pinTrace.indexOf(row)<pinTrace.indexOf(matching[0]));
   }
   assert(pinTrace.indexOf(results.find(row=>row.sequence===pre.sequence))<pinTrace.indexOf(history));
   assert(pinTrace.indexOf(results.find(row=>row.sequence===history.sequence))<pinTrace.indexOf(post));
  }
  }finally{
   console.log('Pinned chart fixture diagnostic',JSON.stringify({trace:scopedTrace.slice(pinTraceStart).slice(-80),pending:[...scopedPending.values()].slice(0,16).map(row=>({sequence:row.sequence,socket:row.socket,id:row.id,type:row.type,phase:row.phase}))}));
   await pinPanel.evaluate(node=>{delete node.ownerDocument.defaultView.pinChartFixtureOwner;});
   phase('post-pinned-chart');
  }
  console.log('PASS pinned quick history changes 6/24 hours on the same Brain map and restores focus; exact scope-before/Recorder/scope-after for each period');
  await appFrame.getByText('Sensoren und Regeln als Liste',{exact:true}).click();
  const historyCallsBefore=historyCalls;
  failHistory=true;
  await appFrame.locator('.native-brain-list li').filter({
    has:appFrame.getByRole('button',{name:/Eingang · Native Brain Temperature/}),
  }).getByRole('button',{name:'Verlauf: Native Brain Temperature',exact:true}).click();
  const currentSensor=appFrame.locator('.brain-sensor-current');
  await currentSensor.getByText('18,75 °C',{exact:true}).waitFor();
  await appFrame.getByRole('heading',{name:'Sensorverlauf',exact:true}).waitFor();
  const historyRegion=appFrame.getByRole('region',{name:'Aufgezeichneter Verlauf',exact:true});
  await historyRegion.getByText('Der aufgezeichnete Verlauf konnte gerade nicht geladen werden.',{exact:true}).waitFor();
  const retryHistory=historyRegion.getByRole('button',{name:'Verlauf erneut laden',exact:true});
  await retryHistory.waitFor();
  assert.equal(historyCalls,historyCallsBefore+1,'Recorder error does not retry by itself');
  await retryHistory.click();
  const chart=appFrame.getByRole('img',{name:/Native Brain Temperature · Verlauf der letzten 24 Stunden/});
  await chart.waitFor();
  assert.equal(historyCalls,historyCallsBefore+2,'explicit retry reads the same Recorder series once');
  assert.equal(await retryHistory.count(),0);
  await currentSensor.getByText('18,75 °C',{exact:true}).waitFor();
  const recorded=historyRegion.locator('.brain-history-last');
  await recorded.getByText('18,75 °C',{exact:true}).waitFor();
  assert.ok(Number.isFinite(Date.parse(await recorded.locator('time').getAttribute('datetime'))));
  const visibleRange=historyRegion.locator('p.brain-history-summary'),description=chart.locator('desc');
  await visibleRange.waitFor();assert.match(await visibleRange.textContent(),/Aufgezeichnete Spanne: 17,25 °C bis 18,75 °C/);
  assert.equal(await visibleRange.count(),1);assert.equal(await description.count(),1);
  assert.match(await description.textContent(),/Aufgezeichnete Spanne: 17,25 °C bis 18,75 °C/);assert.equal(await description.isVisible(),false);
  const scaleInfo=await chart.evaluate(el=>{
   const ticks=[...el.querySelectorAll('[data-axis-time]')];
   return {times:ticks.map(mark=>Date.parse(mark.dataset.axisTime)),labels:ticks.map(mark=>mark.textContent),
    boxes:ticks.map(mark=>{const box=mark.getBoundingClientRect();return [box.left,box.right];}),
    bounds:[el.getBoundingClientRect().left,el.getBoundingClientRect().right],desc:el.querySelector('desc').textContent};
  });
  assert.equal(scaleInfo.times.length,3);
  assert.ok(Math.abs((scaleInfo.times[2]-scaleInfo.times[0])-86400000)<=1000);
  assert.ok(Math.abs((scaleInfo.times[1]-scaleInfo.times[0])-43200000)<=1000);
  assert.ok(scaleInfo.labels.every(label=>/\d{2}\.\d{2}.*\d{2}:\d{2}/.test(label)));
  assert.match(scaleInfo.desc,/Ortszeit/);
  assert.ok(scaleInfo.boxes.every(([left,right],i)=>left>=scaleInfo.bounds[0]-1&&right<=scaleInfo.bounds[1]+1&&
   (i===0||left>scaleInfo.boxes[i-1][1])));
  const historyCurve=chart.locator('.brain-native-history-curve'),historyPath=await historyCurve.getAttribute('d');
  assert.equal((historyPath.match(/M/g)||[]).length,2,'native Recorder unavailable event breaks the line');
  const denseChart=await chart.evaluate(async el=>{
   const {drawNativeSensorHistory}=await import('/pilotsuite-single-action/brain-v7.js');
   const detached=el.ownerDocument.createElement('div'),rows=Array.from({length:9000},(_,i)=>({
    lu:i,s:i===4100?'unavailable':i===110?'9':i===8500?'42':'20',a:{unit_of_measurement:'°C'},
   }));
   drawNativeSensorHistory(detached,rows,{name:'Instrumentierter Test',unit:'°C'},0,9000);
   const dense={count:detached.querySelectorAll('circle').length,
    gaps:(detached.querySelector('path').getAttribute('d').match(/M/g)||[]).length,
    caption:detached.querySelector('.brain-history-summary').textContent};
   drawNativeSensorHistory(detached,[0,8,18].map(lu=>({lu,s:'21',a:{unit_of_measurement:'°C'}})),
    {name:'Konstante Testwerte',unit:'°C'},0,20);
   return {...dense,constantScale:detached.querySelectorAll('[data-axis-value]').length,
    constantYs:[...detached.querySelectorAll('circle')].map(dot=>dot.getAttribute('cy')),
    constantCaption:detached.querySelector('.brain-history-summary').textContent};
  });
  assert.ok(denseChart.count<=256);
  assert.equal(denseChart.gaps,2);
  assert.match(denseChart.caption,/Spanne: 9 °C bis 42 °C.*Verdichtet: .*von 8999/);
  assert.equal(denseChart.constantScale,1);
  assert.equal(new Set(denseChart.constantYs).size,1);
  assert.match(denseChart.constantCaption,/Aufgezeichneter Wert: 21 °C/);
  await chart.evaluate(el=>el.setAttribute('data-test-kept','yes'));
  for(const [sample,label,hasTime] of [
   ['unavailable','Nicht verfügbar',false],
   ['restored','Nicht bestätigt',false],['valid','19,75 °C',true],
  ]){
   await fixture.ask({operation:'native_brain_sensor_observation',value:sample},'native_brain_sensor_observation');
   await currentSensor.getByText(label,{exact:true}).waitFor();
   assert.equal(await currentSensor.locator('time[datetime]').count(),Number(hasTime));
   assert.equal(await chart.getAttribute('data-test-kept'),'yes');
   assert.equal(await historyCurve.getAttribute('d'),historyPath);
   assert.equal(await recorded.locator('strong').textContent(),'18,75 °C','a live update must not rewrite the last point in the displayed series');
  }
  const period=historyRegion.getByRole('combobox',{name:'Zeitraum',exact:true});
  await period.selectOption('6');
  const shortChart=historyRegion.getByRole('img',{name:'Native Brain Temperature · Verlauf der letzten 6 Stunden',exact:true});
  await shortChart.waitFor();
  const columns=await shortChart.locator('[data-axis-time]').evaluateAll(nodes=>nodes.map(el=>Date.parse(el.dataset.axisTime)));
  assert.equal(columns[2]-columns[0],6*3600000);
  assert.equal(Date.parse(historyRequests.at(-1).end_time)-Date.parse(historyRequests.at(-1).start_time),6*3600000);
  assert.equal(await chart.count(),0);
  await period.selectOption('24');
  await chart.waitFor();
  holdHistory=true;
  const beforeHold=historyCalls;
  await period.selectOption('6');
  await historyRegion.getByText('Aufzeichnungen der letzten 6 Stunden werden gelesen …',{exact:true}).waitFor();
  assert.equal(await chart.count(),0,'old chart is not passed off as the newly selected range');
  for(let i=0;i<100&&!heldHistory;i++)await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal(historyCalls,beforeHold+1);
  assert.equal(typeof heldHistory,'function');
  await period.selectOption('24');
  await historyRegion.getByText('Aufzeichnungen der letzten 24 Stunden werden gelesen …',{exact:true}).waitFor();
  await historyRegion.evaluate(el=>new Promise(resolve=>el.ownerDocument.defaultView.requestAnimationFrame(()=>
   el.ownerDocument.defaultView.requestAnimationFrame(resolve))));
  assert.equal(historyCalls,beforeHold+1,'the latest request waits for the held Recorder response on the same connection');
  assert.equal(await chart.count(),0);assert.equal(await shortChart.count(),0);
  heldHistory();heldHistory=null;
  await chart.waitFor();
  assert.equal(historyCalls,beforeHold+2,'exactly one new 24-hour Recorder request follows the settled stale request');
  assert.equal(Date.parse(historyRequests.at(-1).end_time)-Date.parse(historyRequests.at(-1).start_time),24*3600000);
  assert.equal(await chart.count(),1,'late six-hour response cannot replace the selected 24-hour chart');
  assert.equal(await shortChart.count(),0);
  assert.doesNotMatch(await historyRegion.textContent(),/999/,'discarded old response never becomes the current chart');
  await currentSensor.getByText('19,75 °C',{exact:true}).waitFor();
  const beforeUnitChange=historyCalls;
  await fixture.ask({operation:'native_brain_sensor_observation',value:'unit_mismatch'},'native_brain_sensor_observation');
  await currentSensor.getByText('Einheit geändert',{exact:true}).waitFor();
  assert.equal(await currentSensor.locator('time[datetime]').count(),0);
  await historyRegion.getByText('Sensorzuordnung oder Einheit und Sitzung nicht mehr bestätigt.',{exact:true}).waitFor();
  assert.equal(await chart.count(),0,'unit change invalidates the previously authorized recorded chart');
  assert.equal(await period.isDisabled(),true);
  await fixture.ask({operation:'native_brain_sensor_observation',value:'valid'},'native_brain_sensor_observation');
  await currentSensor.getByText('19,75 °C',{exact:true}).waitFor();
  assert.equal(await chart.count(),0,'restoring live value alone does not reopen a revoked history view');
  assert.equal(historyCalls,beforeUnitChange,'no history read on unit change or recovery');
  await appFrame.getByRole('button',{name:'native presence 0',exact:true}).click();
  // Sensor history retires the selected renderer. Compare the same bound
  // physical atlas after its existing asynchronous rebind, as for rule return.
  const returnedSensorZoneFrame=await settledSelectedFrame();sameSelectedCamera(returnedSensorZoneFrame,zoneBookmarkFrame);
  assert.deepEqual(returnedSensorZoneFrame.geometry,zoneBookmark);
  assert.equal(await chart.count(),0);

  const status=appFrame.getByRole('region',{name:'Aktive Timer dieser Zone'});
  const timerEdge=appFrame.locator('path.brain-timer-active');
  assert.equal(await status.count(),0);
  assert.equal(await appFrame.locator('[data-brain-key="automation.zzz_pilot_night_timer_fixture"]').count(),0,
    'the test rule is not on the first rule page');
  const setTestTimer=value=>fixture.ask({operation:'native_brain_test_timer',value},'native_brain_test_timer');
  await setTestTimer('active_without_time');
  await status.getByText('Endzeit nicht gemeldet',{exact:false}).waitFor();
  await setTestTimer('active_invalid_time');
  assert.equal(await status.locator('time').count(),0);
  const started=await setTestTimer('active');
  assert.equal(started.native_brain_test_timer,'active');
  const endTime=iso=>status.locator('time[datetime="'+new Date(iso).toISOString()+'"]');
  await endTime(started.finishes_at).waitFor();
  const timerGroup=status.locator('.brain-active-timer');
  assert.equal(await timerGroup.count(),1,'one Home Assistant timer appears only once');
  assert.equal(await timerGroup.locator('time').count(),1,'shared rules have the same finish time');
  await timerGroup.getByText('Gemeinsam genutzt: in 2 Regeln konfiguriert.',{exact:true}).waitFor();
  const sharedTimerJump=timerGroup.getByRole('button',{name:/Zu ZZZ Pilot Shared Timer Fixture/});
  await sharedTimerJump.waitFor();
  const timerJump=status.getByRole('button',{name:/Zu ZZZ Pilot Night Timer Fixture/});
  await timerJump.focus();
  const extended=await setTestTimer('extended');
  assert.ok(Date.parse(extended.finishes_at)>Date.parse(started.finishes_at));
  await endTime(extended.finishes_at).waitFor();
  assert.equal(await timerJump.evaluate(el=>el.getRootNode().activeElement===el),true);
  await timerJump.click();
  await appFrame.locator('.brain-panel[data-brain-level="rule"]').waitFor();
  await timerEdge.first().waitFor({state:'visible'});
  assert.notEqual(await timerEdge.first().evaluate(el=>getComputedStyle(el).strokeDasharray),'none');
  assert.equal(await appFrame.locator('.brain-drawing .brain-verified-live').count(),0,
    'an active timer never masquerades as a verified live run');
  await appFrame.locator('.native-brain-crumbs [aria-current=location]').getByText('ZZZ Pilot Night Timer Fixture',{exact:true}).waitFor();
  await sharedTimerJump.click();
  await appFrame.locator('.native-brain-crumbs [aria-current=location]').getByText('ZZZ Pilot Shared Timer Fixture',{exact:true}).waitFor();
  assert.equal(await timerGroup.count(),1);
  assert.equal(await appFrame.locator('.brain-drawing .brain-verified-live').count(),0);
  const paused=await setTestTimer('paused');
  assert.equal(paused.native_brain_test_timer,'paused');
  await timerEdge.first().waitFor({state:'detached'});
  await status.waitFor({state:'hidden'});
  const resumed=await setTestTimer('active');
  await endTime(resumed.finishes_at).waitFor();
  await timerEdge.first().waitFor({state:'visible'});
  await sharedTimerJump.focus();
  await setTestTimer('idle');
  await timerEdge.first().waitFor({state:'detached'});
  await status.waitFor({state:'hidden'});
  await appFrame.locator('.brain-timer-feedback').filter({hasText:'Nachlauf nicht mehr aktiv.'}).waitFor();
  assert.equal(await hasFocus(appFrame.locator('.brain-index summary')),true,'expired shared shortcut restores focus in the native shadow root');
  await turnCamera();await zoomCamera();
  await appFrame.getByRole('button',{name:'native presence 0',exact:true}).click();
  const returnedZoneFrame=await settledSelectedFrame();sameSelectedCamera(returnedZoneFrame,zoneBookmarkFrame);
  assert.deepEqual(returnedZoneFrame.geometry,zoneBookmark,'returning from a rule restores zone geometry');
  assert.equal(await stage.evaluate(el=>el.getRootNode().activeElement===el),true);
  await appFrame.getByRole('button',{name:'Gesamtübersicht',exact:true}).click();
  assert.deepEqual(await settledOverviewGeometry(),overviewBookmark,'returning restores overview orientation and zoom');
  await mapCard.getByRole('button',{name:'In native presence 0 zoomen',exact:true}).click();
  await appFrame.getByRole('button',{name:'Zone bedienen',exact:true}).waitFor();
  const reopenedZoneFrame=await settledSelectedFrame();sameSelectedCamera(reopenedZoneFrame,zoneBookmarkFrame);
  assert.deepEqual(reopenedZoneFrame.geometry,zoneBookmark,'reopening the same zone keeps its separate view');
  const newRun=appFrame.getByRole('button',{name:'Zum neu bestätigten Regelschritt',exact:true});
  const resumedEvidence=appFrame.getByRole('button',{name:'Live beobachten',exact:true});
  await resumedEvidence.waitFor();
  assert.equal(await resumedEvidence.getAttribute('aria-pressed'),'false','reopening a zone must not resume recurring trace reads');
  await resumedEvidence.click();
  await appFrame.locator('.brain-route-caption').getByText(/Letzter bestätigter Lauf:/).waitFor();
  const verifiedLane=appFrame.locator('.brain-panel[data-brain-level="zone"] .brain-verified-lane');
  await verifiedLane.getByRole('heading',{name:'Letzte belegte Läufe',exact:true}).waitFor();
  await verifiedLane.getByText(/Native Brain Probe → Pilot Native Brain Fixture → Regelschritt/).waitFor();
  assert.doesNotMatch(await verifiedLane.innerText(),/Neu bestätigt/);

  await fixture.ask({operation:'native_brain_sensor_observation',value:'next'},'native_brain_sensor_observation');
  await stage.locator('.brain-live-input-pulse').first().waitFor({state:'visible'});
  assert.equal(await stage.locator('.brain-verified-live').count(),0);
  assert.equal(await newRun.count(),0,'state changes are not evidence of rule execution');
  await fixture.ask({operation:'native_brain_trigger'},'native_brain_trigger');
  assert.equal(await newRun.count(),0,'an unrelated trigger does not itself schedule an App trace read');
  // App live observation is event-driven: a fresh scoped timer marker prompts
  // a trace read, but the timer is not evidence that the traced rule ran.
  const wakeObservedTrace=async()=>{
    await setTestTimer('idle');
    await status.waitFor({state:'hidden'});
    const fresh=await setTestTimer('active');
    await endTime(fresh.finishes_at).waitFor();
  };
  await wakeObservedTrace();
  await newRun.waitFor({timeout:15000});
  await verifiedLane.getByText(/Neu bestätigt.*Native Brain Probe → Pilot Native Brain Fixture → Regelschritt 10/).waitFor();

  await newRun.click();
  const liveRule=appFrame.locator('.brain-panel[data-brain-level="rule"]');
  await liveRule.locator('[data-brain-key="branch:action/9"]').waitFor({state:'attached'});
  await liveRule.getByRole('heading',{name:'Regelkarte: Pilot Native Brain Fixture',exact:true}).waitFor();
  await liveRule.locator('path.brain-verified-edge.brain-verified-live').first().waitFor({state:'visible'});
  const liveStep=liveRule.locator('[data-brain-list-step="branch:action/9"]');
  await liveStep.getByText('Neu bestätigt',{exact:true}).waitFor({state:'attached'});
  const routeCaption=appFrame.locator('.brain-route-caption');
  await routeCaption.getByText(/Neu bestätigter Regelschritt:.*Wirkung nicht belegt/).waitFor();
  // The actual App registry watcher retires this selected drill. A timer
  // event alone must not resurrect its current rule/edges or schedule a
  // reread from the retired selected scope. The historical negative and
  // current older/restored receipts are tested after deliberate fresh reads.
  const livePanel=appFrame.locator('ps-zone-action').first();
  const retryScope=appFrame.getByRole('button',{name:'Zone im Brain neu lesen',exact:true});
  const readCurrentRuns=appFrame.getByRole('button',{name:'Regelspuren lesen',exact:true});
  const selectedAnchor='binary_sensor.native_presence_0',timerEntity='timer.native_brain_fixture';
  const liveOwner=await livePanel.evaluate((node,{rule,timerEntity})=>{
   const w=node.ownerDocument.defaultView,h=node.ha;
   if(!h?.user?.id||h.user.is_admin!==true||h.connection?.connected!==true||!h.states[rule]||h.states[timerEntity]?.state!=='active')throw Error('wrong actual selected live proof');
   w.liveRevokeFixtureOwner={node,doc:node.ownerDocument,actor:h.user.id,connection:h.connection,seq:node.seq};
   return true;
  },{rule:owner.rule,timerEntity});assert(liveOwner);
  const sameLiveOwner=()=>livePanel.evaluate(node=>{const p=node.ownerDocument.defaultView.liveRevokeFixtureOwner,h=node.ha;return p?.node===node&&p.doc===node.ownerDocument&&p.actor===h.user.id&&p.connection===h.connection&&h.connection.connected===true&&h.user.is_admin===true&&p.seq===node.seq;});
  const mode=async()=>({level:await panel.getAttribute('data-brain-level'),retry:await retryScope.isVisible(),ruleCards:await liveRule.count(),liveEdges:await stage.locator('.brain-verified-live:visible').count(),timerVisible:await status.isVisible(),jumpVisible:await newRun.isVisible(),watch:await resumedEvidence.getAttribute('aria-pressed')});
  const waitRegistry=async before=>{
   const deadline=performance.now()+8000;
   while(!registryEventAudit.slice(before).some(row=>row.socket===passive.socket&&row.entity===owner.rule)&&performance.now()<deadline)await new Promise(resolve=>setTimeout(resolve,100));
   const matches=registryEventAudit.slice(before).filter(row=>row.socket===passive.socket&&row.entity===owner.rule);
   assert(matches.length>=1,'real observed exact stock registry event on original authenticated App socket');
  };
  const waitTimer=async (state,finishes=null)=>{
   const deadline=performance.now()+8000;
   const current=()=>livePanel.evaluate((node,{timerEntity,state,finishes})=>{
    const sample=node.ha.states[timerEntity];return sample?.state===state&&(!finishes||Date.parse(sample.attributes?.finishes_at)===Date.parse(finishes));
   },{timerEntity,state,finishes});
   while(!await current()&&performance.now()<deadline)await new Promise(resolve=>setTimeout(resolve,100));
   assert(await current(),'actual original App socket has received exact inert stock Timer State');
  };
  await quiet('live-revoke-ordinary-settled');
  const liveTraceStart=scopedTrace.length,liveEventStart=registryEventAudit.length,beforeMutation=browserMutationAudit.length;
  const modeReceipts=[{phase:'before-removal',...await mode()}];
  try{
   phase('live-rule-remove');await ruleBinding('removed');await waitRegistry(liveEventStart);
   await retryScope.waitFor();await status.waitFor({state:'hidden'});
   modeReceipts.push({phase:'after-removal',...await mode()});
   assert.equal(await sameLiveOwner(),true);assert.equal(await stage.locator('.brain-verified-live:visible').count(),0);
   assert.equal(await newRun.isVisible(),false);assert.equal(browserMutationAudit.length,beforeMutation);
   await quiet('live-withdrawal-settled');
   const beforeWake=scopedReadAudit.length;
   phase('retired-scope-timer-stimulus');await setTestTimer('idle');await waitTimer('idle');
   const retiredTimer=await setTestTimer('active');await waitTimer('active',retiredTimer.finishes_at);
   // Existing App event scan may schedule a read up to 1250ms from its
   // last request. Observe past that actual documented bound, then require
   // matching results settled. Never treat a shortened window as proof.
   await new Promise(resolve=>setTimeout(resolve,1500));await quiet('retired-scope-timer-settled');
   modeReceipts.push({phase:'after-retired-timer',...await mode()});
   assert.equal(await sameLiveOwner(),true);assert.equal(await status.isVisible(),false);
   assert.equal(await endTime(retiredTimer.finishes_at).count(),0);
   assert.equal(await stage.locator('.brain-verified-live:visible').count(),0);assert.equal(await newRun.isVisible(),false);
   assert.equal(scopedReadAudit.length,beforeWake,'retired selected scope must not schedule a new scoped read from its stale timer marker');
   assert.equal(browserMutationAudit.length,beforeMutation);
   // Deliberate current-scope read only after withdrawal was proven. The
   // earlier run is historical, not a new execution; ordinary current
   // backend response excludes the removed exact rule and any active path.
   phase('explicit-fresh-removed-scope');await retryScope.click();
   await panel.locator('[data-brain-level="zone"]').or(panel.locator('.brain-figure')).first().waitFor({state:'attached'});
   await appFrame.getByRole('heading',{name:'Zonenkarte: native presence 0',exact:true}).waitFor();
   await retryScope.waitFor({state:'hidden'});
   if(await resumedEvidence.getAttribute('aria-pressed')==='true')await resumedEvidence.click();
   await readCurrentRuns.click();await routeCaption.getByText(/Letzter bestätigter Lauf: Earlier Input Sensor/).waitFor({timeout:15000});
   assert.equal(await newRun.count(),0,'an older exposed trace is not a new live run');
   assert.equal(await stage.locator('.brain-verified-live').count(),0);
   const excluded=await livePanel.evaluate(async(node,{anchor,rule})=>{const proof=await node.ha.callWS({type:'pilotsuite_single_action/brain_runs',anchor});return Array.isArray(proof?.runs)&&Array.isArray(proof?.active_paths)&&!proof.runs.some(row=>row.rule===rule)&&!proof.active_paths.some(row=>row.rule===rule);},{anchor:selectedAnchor,rule:owner.rule});
   assert.equal(excluded,true);await quiet('removed-current-read-settled');
   const beforeRestore=registryEventAudit.length,beforeRestoreRead=scopedReadAudit.length;
   phase('live-rule-restore');await ruleBinding('restored');await waitRegistry(beforeRestore);
   await retryScope.waitFor();await status.waitFor({state:'hidden'});await quiet('restored-withdrawal-settled');
   modeReceipts.push({phase:'after-restore',...await mode()});
   assert.equal(await sameLiveOwner(),true);assert.equal(await newRun.isVisible(),false);
   assert.equal(await stage.locator('.brain-verified-live:visible').count(),0);
   assert.equal(scopedReadAudit.length,beforeRestoreRead,'restoration alone cannot reread the retired selected scope');
   phase('explicit-fresh-restored-scope');await retryScope.click();
   await appFrame.getByRole('heading',{name:'Zonenkarte: native presence 0',exact:true}).waitFor();await retryScope.waitFor({state:'hidden'});
   if(await resumedEvidence.getAttribute('aria-pressed')==='true')await resumedEvidence.click();
   await readCurrentRuns.click();await routeCaption.getByText(/Letzter bestätigter Lauf: Native Brain Probe/).waitFor({timeout:15000});
   assert.equal(await newRun.count(),0,'restoring an already seen trace is not a new live run');
   assert.equal(await stage.locator('.brain-verified-live').count(),0);
   assert.equal(browserMutationAudit.length,beforeMutation);
  }finally{
   modeReceipts.push({phase:'terminal-observation',...await mode()});
   console.log('Selected live registry fixture diagnostic',JSON.stringify({modes:modeReceipts,events:registryEventAudit.slice(liveEventStart).slice(-16),trace:scopedTrace.slice(liveTraceStart).slice(-100),pending:[...scopedPending.values()].slice(0,16).map(row=>({sequence:row.sequence,socket:row.socket,id:row.id,type:row.type,phase:row.phase}))}));
   phase('post-live-registry-diagnostic');
  }
  await livePanel.evaluate(node=>{delete node.ownerDocument.defaultView.liveRevokeFixtureOwner;});
  assert.equal(await current('brain'),'page');
  await appFrame.getByRole('button',{name:'native presence 0',exact:true}).click();
  const related=appFrame.getByRole('region',{name:'Konfigurierte Zielzonen'});
  await related.getByText('Ausgehende, konfigurierte Regelziele dieser Zone. Keine Aussage über Rückrichtung, Laufspur oder Geräteaktion.',{exact:true}).waitFor();
  const targetGroup=related.locator('details.brain-target-group[data-brain-target-zone="binary_sensor.native_presence_1"]');
  await targetGroup.locator('summary').waitFor();
  assert.equal(await targetGroup.evaluate(el=>el.open),false,'configured target disclosure starts collapsed');
  const targetActions=deviceWrites.length;
  await targetGroup.locator('summary').click();
  await targetGroup.getByRole('button',{name:'Zielzone native presence 1 öffnen',exact:true}).click();
  assert.equal(deviceWrites.length,targetActions,'viewing a grouped target never sends a device command');
  const crumbs=appFrame.getByRole('navigation',{name:'Brain-Zoomstufe'});
  await crumbs.getByRole('button',{name:'native presence 1',exact:true}).waitFor();
  await appFrame.getByRole('button',{name:'Zone bedienen',exact:true}).click();
  await appFrame.getByRole('heading',{name:/native light 1$/}).waitFor();
  const neighbor=appFrame.locator('ps-zone-action').filter({has:appFrame.getByRole('heading',{name:/native light 1$/})}).last();
  await neighbor.getByText('Nur lesen.',{exact:true}).waitFor();
  assert.equal(await neighbor.getByRole('button',{name:'Einschalten',exact:true}).count(),0);
  await music.getByText('Sonos spielt',{exact:true}).waitFor();
  await speakerHeading().waitFor();
  await mediaDetails.getByText('Isolierter Titel · Fixture',{exact:true}).waitFor();
  await mediaDetails.getByText('Quelle: Test-Radio',{exact:true}).waitFor();
  assert.equal(await groupDetails.evaluate(el=>el.open),false,'details are private to the opened card');
  await groupSummary.click();
  await switchStatus.waitFor();
  await groupStatus.filter({hasText:/^2 Lautsprecher in einer Sonos-Gruppe$/}).waitFor();

  await appFrame.getByRole('button',{name:'Alle Zonen',exact:true}).click();
  await zone.waitFor();await zone.click();
  await appFrame.getByRole('heading',{name:/native light 0/}).waitFor();

  const permitted=appFrame.locator('ps-zone-action').filter({has:appFrame.getByRole('heading',{name:/native light 0$/})}).last();
  const turnOn=permitted.getByRole('button',{name:'Einschalten',exact:true});
  await turnOn.waitFor();
  const turnOff=permitted.getByRole('button',{name:'Ausschalten',exact:true});
  assert.equal(await turnOff.count(),0);
  const refreshDevice=permitted.getByRole('button',{name:'Zustand neu lesen',exact:true});
  assert.equal(await turnOn.getAttribute('data-primary'),'true');
  assert.equal(await refreshDevice.count(),0);
  for(const colorScheme of ['light','dark']){
   await primary.emulateMedia({colorScheme});
   assert.ok(await turnOn.evaluate(el=>el.getBoundingClientRect().height>=44));
  }
  await primary.emulateMedia({colorScheme:'light'});
  const observation=value=>fixture.ask({operation:'native_light_observation',value},'native_light_observation');
  const badge=permitted.locator('.device-state');
  // Existing real owning House route, already-admitted State feed and the same
  // disposable light. No extra browser read, action or second owner.
  const housePanel=appFrame.locator('ps-zone-action').first();
  const houseCard=id=>appFrame.locator('ul.ps-zone-list>li').filter({has:appFrame.locator('[data-ps-presence-anchor="'+id+'"]')});
  const houseCue=id=>houseCard(id).locator('.ps-zone-light-status');
  const ownerAnchor=data.native[0].anchor,ownerLight=data.native[0].light,foreignAnchor=data.native[1].anchor,foreignLight=data.native[1].light;
  const ownerMarker=houseCard(ownerAnchor).locator('[data-ps-presence-anchor="'+ownerAnchor+'"]');
  const checkHouseState=async(entity,state,flag=null)=>{
   const delivered=await housePanel.evaluate(async(el,{entity,state,flag})=>{
    const deadline=performance.now()+5000;
    while(performance.now()<deadline){
     const sample=el.ha?.states?.[entity],attributes=sample?.attributes;
     if(sample?.entity_id===entity&&sample.state===state&&attributes&&typeof attributes==='object'&&!Array.isArray(attributes)&&
        ['restored','assumed_state'].every(key=>key===flag?Object.hasOwn(attributes,key)&&attributes[key]===true:
         !(key in attributes)||Object.hasOwn(attributes,key)&&attributes[key]===false))return true;
     await new Promise(resolve=>setTimeout(resolve,25));
    }
    return false;
   },{entity,state,flag});
   assert.equal(delivered,true,'exact existing House State delivery');
  };
  const checkHouseCue=async(id,on)=>{
   const cue=houseCue(id);
   await cue.waitFor({state:'attached'});
   assert.equal(await cue.count(),1);
   if(on)await cue.filter({hasText:/^Licht an gemeldet$/}).waitFor({state:'visible'});
   else{await cue.waitFor({state:'hidden'});assert.equal(await cue.textContent(),'');}
  };
  const housePresence=async(value,label)=>{
   assert.equal((await fixture.ask({operation:'native_workspace_presence',value},'native_workspace_presence')).native_workspace_presence,value);
   await ownerMarker.filter({hasText:new RegExp('^'+label+'$')}).waitFor();
  };
  const settleHouseTraffic=async()=>{
   const deadline=performance.now()+8000;
   while(performance.now()<deadline){
    if(!scopedPending.size&&performance.now()-houseCueLastTraffic>=300)return;
    await new Promise(resolve=>setTimeout(resolve,25));
   }
   assert.fail('existing House traffic did not settle');
  };
  const houseCueWindow=async exercise=>{
   await zone.waitFor();await houseCue(ownerAnchor).waitFor({state:'attached'});
   // Normal House read/watch mounting precedes this passive measurement.
   // Observe quiescence without changing the existing stock diagnostic phase.
   await settleHouseTraffic();
   const witness=await housePanel.evaluateHandle(el=>({el,doc:el.ownerDocument,actor:el.ha?.user?.id,connection:el.ha?.connection,seq:el.seq}));
   const current=()=>housePanel.evaluate((el,w)=>el===w.el&&el.isConnected&&el.ownerDocument===w.doc&&!w.doc.hidden&&
    !!w.actor&&el.ha?.user?.id===w.actor&&el.ha?.user?.is_admin===true&&el.ha?.connection===w.connection&&w.connection?.connected===true&&
    el.dataset.pilotAppShell==='true'&&el.ha?.panelContract?.mode==='native'&&el.ha?.panelContract?.legacy!==true&&el.ha?.panelContract?.borrowedOriginalOnly!==true&&
    el.seq===w.seq&&!el.anchor&&!el.nativeView,witness);
   const before=[traceSocket,deviceWrites.length,browserMutationAudit.length,scopedReadAudit.length,context.pages().length];
   try{
    assert.equal(await current(),true);
    houseCueWire=0;houseCueHttp=0;
    await exercise();
    await settleHouseTraffic();
    assert.equal(await current(),true);
    assert.deepEqual([traceSocket,deviceWrites.length,browserMutationAudit.length,scopedReadAudit.length,context.pages().length],before);
    assert.equal(houseCueWire,0,'passive House cue/filter does not issue a WS request (except ping)');
    assert.equal(houseCueHttp,0,'passive House cue/filter does not issue HTTP');
   }finally{houseCueWire=null;houseCueHttp=null;await witness.dispose();}
  };
  for(const [value,status] of [['restored','Status unbekannt'],['assumed','Status unbekannt'],
    ['unavailable','Nicht erreichbar'],['removed','Status unbekannt']]){
    assert.equal((await observation(value)).calls,0);
    await badge.filter({hasText:new RegExp('^'+status+'$')}).waitFor();
    assert.equal(await turnOn.count(),0,'untrusted device state never offers an old action');
    assert.equal((await observation('off')).calls,0);
    await badge.filter({hasText:/^Aus$/}).waitFor();
    await turnOn.waitFor();
  }
  // This device was already offline before opening the zone. It still belongs
  // in the read-only inventory; no button or service call may fire until recovery.
  await observation('unavailable');
  const currentZoneName=await wholeHeading.textContent();
  await appFrame.getByRole('button',{name:'Alle Zonen',exact:true}).click();
  await checkZoneNavigation(null);
  await houseCueWindow(async()=>{
   await housePresence('off','Nicht anwesend');
   await checkHouseState(ownerLight,'unavailable');await checkHouseCue(ownerAnchor,false);
   for(const flag of ['restored','assumed']){
    assert.equal((await observation(flag)).calls,0);
    await checkHouseState(ownerLight,'on',flag==='restored'?'restored':'assumed_state');
    await checkHouseCue(ownerAnchor,false);
   }
   assert.equal((await observation('unavailable')).calls,0);
   await checkHouseState(ownerLight,'unavailable');await checkHouseCue(ownerAnchor,false);
   assert.equal((await fixture.ask({operation:'native_inventory_observation',value:'unknown'},'native_inventory_observation')).calls,0);
   await checkHouseState('light.native_inventory_light_7','unknown');await checkHouseCue(ownerAnchor,false);
   assert.equal((await fixture.ask({operation:'native_inventory_observation',value:'off'},'native_inventory_observation')).calls,0);
   await checkHouseState('light.native_inventory_light_7','off');
   assert.equal(await occupiedFilter.getAttribute('aria-pressed'),'false');
   assert.equal(await zoneSearch.inputValue(),'');
   await occupiedFilter.press('Enter');
   await zoneSearch.fill('LÉUCHTE 7');
   const hiddenMatch=appFrame.locator('.ps-zone-search').getByRole('status').filter({hasText:/Passende Gerätekarten sind durch Filter ausgeblendet\. Filter zurücksetzen\./});
   await hiddenMatch.waitFor();assert.equal(await visibleZoneCards.count(),0);
   const reset=appFrame.getByRole('button',{name:'Filter zurücksetzen',exact:true});await reset.press('Enter');
   assert.equal(await zoneSearch.inputValue(),'LÉUCHTE 7');
   assert.equal(await zoneSearch.evaluate(el=>el.getRootNode().activeElement===el),true);
   assert.equal(await occupiedFilter.getAttribute('aria-pressed'),'false');
   await hiddenMatch.waitFor({state:'hidden'});await globalLight.waitFor();
   assert.equal(await globalLight.count(),1);assert.equal(await visibleZoneCards.count(),1);
   await clearZones.click();assert.equal(await zoneSearch.inputValue(),'');
   await housePresence('on','Anwesend');await zone.waitFor();
  });
  await appFrame.getByRole('button',{name:new RegExp(currentZoneName)}).first().click();
  await badge.filter({hasText:/^Nicht erreichbar$/}).waitFor();
  assert.equal(await turnOn.count(),0,'already-offline device stays visible but cannot be controlled');
  assert.equal((await observation('off')).calls,0);
  await turnOn.waitFor();
  await turnOn.click();
  await permitted.locator('button[data-device-command="turn_off"][data-primary="true"]').waitFor();
  assert.equal(await turnOn.count(),0);
  assert.deepEqual(await fixture.ask({operation:'native_light_audit'},'native_light_calls'),
    {native_light_calls:1,matching_readback:true});
  await checkZoneNavigation();
  assert.equal(await appHash(),'#ps-native-zones');
  assert.equal(new URL(primary.url()).pathname,'/pilot-release-test');
  assert.equal(context.pages().length,1,'authorization window closes after the one-time callback');
  assert.equal(await appFrame.locator('a[href="/pilotsuite-zone"]').count(),0);
  const luxAudit=await fixture.ask({operation:'dashboard_threshold_audit'},'threshold_audit');
  assert.deepEqual([Number(luxAudit.value),luxAudit.before,luxAudit.after],[57,[],['dashboard-lux-0','dashboard-lux-1']]);
  const settingsFromZone=appFrame.getByRole('button',{name:'Einstellungen dieser Zone',exact:true});
  failZoneEditorRead=true;
  await settingsFromZone.click();
  await appFrame.getByText(/^Diese Zone konnte nicht geladen werden/).waitFor();
  await appFrame.getByRole('button',{name:'Zur Zone',exact:true}).waitFor();
  assert.equal((await fixture.ask({operation:'native_workspace_presence',value:'unknown'},'native_workspace_presence')).native_workspace_presence,'unknown');
  const settingsRetryReads=zoneEditorReads;
  const settingsRetryHistory=await primary.evaluate(()=>history.length);
  await appFrame.getByRole('button',{name:'Erneut versuchen',exact:true}).click();
  assert.equal(await primary.evaluate(()=>history.length),settingsRetryHistory);

  const settingsNav=appFrame.getByRole('navigation',{name:'Zonen-Navigation: native presence 0',exact:true});
  const settingsReturn=settingsNav.getByRole('button',{name:'Zur Zone',exact:true});
  await settingsReturn.waitFor();
  assert.equal(zoneEditorReads,settingsRetryReads+1);
  const lightSettings=appFrame.getByRole('region',{name:'Lichtautomatik · native presence 0',exact:true});
  await lightSettings.getByText('Anwesenheit nicht bestätigt. Die Licht-Einstellungen bleiben vorläufig gesperrt.',{exact:true}).waitFor();
  assert.equal(await lightSettings.getByText(/kein aktuell bestätigter Helfer/).count(),0);
  assert.equal(await lightSettings.locator('ps-zone-action,[data-ps-light-preference]').count(),0);
  assert.equal((await fixture.ask({operation:'native_workspace_presence',value:'on'},'native_workspace_presence')).native_workspace_presence,'on');
  await lightSettings.getByRole('button',{name:'Licht-Einstellungen neu lesen',exact:true}).press('Enter');
  await lightSettings.locator('[data-ps-light-preference="dynamic"]').getByText('Aus',{exact:true}).waitFor();
  assert.equal(zoneEditorReads,settingsRetryReads+2);
  assert.equal(await primary.evaluate(()=>history.length),settingsRetryHistory);
  assert.equal(await hasFocus(lightSettings.getByRole('heading')),true);
  assert.equal((await fixture.ask({operation:'native_light_audit'},'native_light_calls')).native_light_calls,1);
  await settingsNav.getByRole('button',{name:'Andere Zone einstellen',exact:true}).click();
  await zonePicker.waitFor();
  await zonePicker.fill('native 12');
  await visibleZoneCards.getByRole('button',{name:/^native presence 12/}).press('Enter');
  await appFrame.getByRole('navigation',{name:'Zonen-Navigation: native presence 12',exact:true})
    .getByRole('button',{name:'Andere Zone einstellen',exact:true}).click();
  await zonePicker.waitFor();
  assert.equal(await zonePicker.inputValue(),'');
  await visibleZoneCards.getByRole('button',{name:/^native presence 0/}).press('Enter');
  await settingsReturn.waitFor();
  assert.equal(await appHash(),'#ps-native-settings');
  assert.equal(await current('settings'),'page','the selected Settings view is the current primary route');
  assert.equal(await current('zones'),null);
  assert.equal(await currentZoneButtons.count(),0,'a Settings context does not select a zone navigation item');
  const preference=role=>appFrame.locator(`[data-ps-light-preference="${role}"]`);
  await preference('dynamic').getByText('Aus',{exact:true}).waitFor();
  await preference('mood').getByText('Aus',{exact:true}).waitFor();
  for(const [sample,label] of [['on','Ein'],['unknown','Nicht bestätigt'],['on','Ein'],
   ['restored','Nicht bestätigt'],['off','Aus'],['assumed','Nicht bestätigt'],['off','Aus']]){
   await fixture.ask({operation:'native_mood_observation',value:sample},'native_mood_observation');
   await preference('mood').getByText(label,{exact:true}).waitFor();
   assert.equal(await preference('dynamic').locator('span').textContent(),'Aus');
  }
  const mood=appFrame.locator('details').filter({has:appFrame.getByText('Stimmungslicht öffnen',{exact:true})});
  const moodSummary=mood.locator('summary');
  const moodControl=mood.locator('ps-zone-action');
  for(let n=0;n<2;n++){
   await moodSummary.click();await moodControl.waitFor();
   assert.equal(await moodControl.count(),1);
   await moodSummary.click();await moodControl.waitFor({state:'detached'});
  }
  await appFrame.getByRole('button',{name:'Dynamische Lichtregelung im Automationseditor öffnen',exact:true}).click();
  const lightHelper=appFrame.locator('.zone-rule-card').filter({has:appFrame.getByRole('heading',{name:'Fixture Toggle Rule',exact:true})});
  const lightHelperControl=lightHelper.getByRole('combobox',{name:/Zustand für Fixture Dashboard Toggle/});
  await lightHelperControl.waitFor();
  assert.equal(await lightHelperControl.inputValue(),'0','opening settings must not change the helper');
  assert.equal(await appHash(),'#ps-native-rules');
  await primary.evaluate(()=>history.back());
  await settingsReturn.waitFor();
  assert.equal(await appHash(),'#ps-native-settings');
  await settingsReturn.press('Enter');
  const returnHeading=appFrame.getByRole('heading',{name:'native presence 0',exact:true});
  await returnHeading.waitFor();
  assert.equal(await returnHeading.evaluate(el=>el.getRootNode().activeElement===el),true);
  await zoneDevice.waitFor();await checkZoneNavigation();
  const vacuum=appFrame.locator('section[data-ps-vacuum-card]').filter({
   has:appFrame.getByRole('heading',{name:'Native Vacuum Fixture',exact:true})});
  await vacuum.getByText('An der Ladestation',{exact:true}).waitFor();
  const vacuumAudit=()=>fixture.ask({operation:'native_vacuum_audit'},'native_vacuum_submissions');
  const staleVacuum=await appFrame.locator('ps-zone-action').first().evaluate(async el=>{
   const anchor='binary_sensor.native_presence_0';
   const data=await el.call('workspace',{anchor});
   const fixture=data.vacuums.find(item=>item.entity==='vacuum.native_vacuum_fixture');
   try{
    await el.call('vacuum',{anchor,entity:fixture.entity,revision:fixture.revision,action:'return_to_base',expected_state:'idle'});
    return null;
   }catch(error){return error.code;}
  });
  assert.equal(staleVacuum,'changed');
  assert.deepEqual(await vacuumAudit(),{native_vacuum_submissions:[],state:'docked'});
  await vacuum.getByRole('button',{name:'Zur Ladestation',exact:true}).click();
  await vacuum.getByText('An der Ladestation',{exact:true}).waitFor();
  await vacuum.getByRole('button',{name:'Jetzt bestätigen',exact:true}).click();
  await vacuum.getByText('Fährt zur Ladestation',{exact:true}).waitFor();
  await vacuum.getByRole('button',{name:'Zur Ladestation',exact:true}).waitFor();
  assert.equal(await vacuum.getByRole('button',{name:'Gerätestatus neu lesen',exact:true}).count(),0);
  assert.deepEqual(await vacuumAudit(),{native_vacuum_submissions:['return_to_base'],state:'returning'});
  holdConfig=true;
  const connectionPanel=appFrame.locator('ps-zone-action').first();
  const noResponse=await connectionPanel.evaluate(async el=>{
   try{await el.ha.callWS({type:'get_config'});return null;}
   catch(error){return {code:error.code,message:error.message};}
  });
  assert.equal(heldConfig,1,'no hidden re-dispatch on unanswered read');
  assert.equal(noResponse?.code,'timeout');
  assert.match(noResponse.message,/Keine rechtzeitige Antwort/);
  holdConfig=false;
  assert.match(await connectionPanel.evaluate(async el=>(await el.ha.callWS({type:'get_config'})).version),/^2026\.12\./);
  await appFrame.getByRole('button',{name:'Alle Zonen',exact:true}).click();
  await zone.waitFor();
  // Same natural return after the sole existing admitted light action/readback.
  // Its current ON is foreign to the other confirmed OFF-light zone.
  await houseCueWindow(async()=>{
   await checkHouseState(ownerLight,'on');await checkHouseCue(ownerAnchor,true);
   await checkHouseState(foreignLight,'off');await houseCard(foreignAnchor).waitFor();await checkHouseCue(foreignAnchor,false);
   await housePresence('off','Nicht anwesend');
   await checkHouseState(ownerLight,'on');await checkHouseCue(ownerAnchor,true);await checkHouseCue(foreignAnchor,false);
   await housePresence('on','Anwesend');await checkHouseCue(ownerAnchor,true);
  });
  assert.deepEqual(await fixture.ask({operation:'native_light_audit'},'native_light_calls'),
    {native_light_calls:1,matching_readback:true});
  await zone.click();
  await appFrame.getByRole('button',{name:'Automationen und Szenen dieser Zone',exact:true}).click();
  await filter.fill('fixture editable yaml');
  await viewRuleInBrain.click();
  await appFrame.getByText('Regelkonfiguration. Laufende Pfade erscheinen separat.',{exact:true}).waitFor();
  const liveEvidence=appFrame.getByRole('button',{name:'Live beobachten',exact:true});
  await liveEvidence.waitFor();
  assert.equal(await liveEvidence.getAttribute('aria-pressed'),'false','rule navigation does not start repeated evidence reads');
  await liveEvidence.click();
  await appFrame.locator('button[aria-pressed="true"]').filter({hasText:'Live beobachten'}).waitFor();
  await appFrame.locator('.brain-active-path-message').getByText('Derzeit kein laufender Pfad belegt.',{exact:true}).waitFor();
  await appFrame.getByRole('heading',{name:'Regelkarte: Fixture Editable YAML',exact:true}).waitFor();
  assert.equal(await appHash(),'#ps-native-brain');
  assert.equal(await appFrame.getByText('Neu bestätigt',{exact:true}).count(),0);
  assert.equal(await appFrame.getByText('Früher bestätigt',{exact:true}).count(),0);
  await primary.setViewportSize({width:320,height:820});
  await appFrame.getByRole('button',{name:'Zurück zum Automationseditor',exact:true}).press('Enter');
  const returnedRuleHeading=yamlCard.getByRole('heading',{name:'Fixture Editable YAML',exact:true});
  await returnedRuleHeading.waitFor();
  assert.equal(await returnedRuleHeading.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal(await filter.inputValue(),'fixture editable yaml');
  await resetRuleFilter.click();
  assert.equal(await filter.inputValue(),'');
  assert.equal(await appHash(),'#ps-native-rules');
  await primary.setViewportSize({width:393,height:852});
  await appFrame.getByRole('heading',{name:'Automationseditor · native presence 0',exact:true}).waitFor();
  assert.equal(await appHash(),'#ps-native-rules');
  const ruleChain=yamlCard.locator('.zone-rule-chain');
  const measureChain=()=>ruleChain.evaluate(chain=>{
   const cells=[...chain.children];
   const clipped=cells.flatMap(cell=>{
    const value=cell.querySelector('ul li'), original=value.textContent;
    value.textContent='fixture_technischer_geraetename_'.repeat(7);
    try{
     const range=value.ownerDocument.createRange();
     range.selectNodeContents(value);
     const bounds=cell.getBoundingClientRect();
     const fragments=[...range.getClientRects()];
     return fragments.some(fragment=>fragment.right>bounds.right+1||fragment.left<bounds.left-1)
      ?[cell.className]:[];
    }finally{value.textContent=original;}
   });
   const arrows=cells.slice(1).map((cell,index)=>{
    const style=getComputedStyle(cell,'::before'), box=cell.getBoundingClientRect();
    const length=value=>Number.parseFloat(value)||0;
    const arrowBottom=style.top==='auto'?box.bottom-length(style.bottom):box.top+length(style.top)+length(style.height);
    return {glyph:style.content, inGap:arrowBottom<=box.top+1&&
     arrowBottom-length(style.height)>=cells[index].getBoundingClientRect().bottom-1};
   });
   return {clipped, labels:cells.map(cell=>cell.querySelector('strong').textContent),
    arrows, background:getComputedStyle(cells[0]).backgroundColor};
  });
  const narrowBackgrounds=new Set();
  for(const colorScheme of ['light','dark']){
   await primary.emulateMedia({colorScheme});
   for(const width of [320,393]){
    await primary.setViewportSize({width,height:852});
    const layout=await measureChain();
    narrowBackgrounds.add(layout.background);
    assert.deepEqual(layout.clipped,[],`long names fit all rule cards at ${width}px / ${colorScheme}`);
    assert.deepEqual(layout.labels,['Auslöser','Regel','Direkte Ziele']);
    assert.ok(layout.arrows.every(arrow=>/↓/.test(arrow.glyph)&&arrow.inGap),'arrows remain in the gap between stages');
    const action=await viewRuleInBrain.boundingBox();
    assert.ok(action&&action.height>=44&&action.x>=0&&action.x+action.width<=width+1,'Brain navigation tap target stays inside the viewport');
   }
  }
  assert.equal(narrowBackgrounds.size,2,'rule stages follow light and dark palettes');
  await primary.emulateMedia({colorScheme:'light'});
  await primary.setViewportSize({width:393,height:852});
  console.log('PASS long rule stage values and navigation fit 320px and 393px in light and dark');
  // Test rendering loss, not an HA read or permissions failure.
  await viewRuleInBrain.click();
  const brainPanel=appFrame.locator('.brain-panel');
  const ruleMap=appFrame.getByRole('heading',{name:'Regelkarte: Fixture Editable YAML',exact:true});
  await ruleMap.waitFor();
  const notice3D=brainPanel.getByRole('status').filter({hasText:'3D-Karte nicht verfügbar.'});
  const assertListFallback=async()=>{
   await notice3D.waitFor();
   assert.equal(await brainPanel.isVisible(),true,'a failed map does not conceal the Brain panel');
   assert.equal(await brainPanel.locator('.brain-figure').isVisible(),false);
   assert.equal(await cameraBar.isVisible(),false,'map-only controls stay hidden');
   assert.equal(await brainPanel.locator('.brain-index').evaluate(el=>el.open),true);
  };
  const renderButton=cameraBar.getByRole('button',{name:'Links drehen',exact:true});
  const focusedBeforeFailure=await renderButton.evaluate(button=>{
   button.focus();
   const focused=button.getRootNode().activeElement===button;
   const svg=button.closest('.brain-panel').querySelector('.brain-drawing'), original=svg.setAttribute;
   svg.setAttribute=function(name,value){
    if(name==='viewBox')throw Error('Isolated map render failure');
    return original.call(this,name,value);
   };
   button.click(); // draw synchronously, before a competing ResizeObserver callback
   return focused;
  });
  assert.equal(focusedBeforeFailure,true);
  await assertListFallback();
  assert.equal(await hasFocus(brainPanel.locator('.brain-index summary')),true,'focus moves from the failed camera control');
  await brainPanel.getByRole('button',{name:'Gesamtübersicht',exact:true}).click();
  await assertListFallback();
  await presence('off','Nicht anwesend',mapStatus);
  await assertListFallback();
  await presence('on','Anwesend',mapStatus);
  await mapCard.getByRole('button',{name:'In native presence 0 zoomen',exact:true}).click();
  await brainPanel.getByRole('heading',{name:'Zonenkarte: native presence 0',exact:true}).waitFor();
  await assertListFallback();
  const fallbackSensor=brainPanel.locator('.native-brain-list li').filter({
    has:appFrame.getByRole('button',{name:/Eingang · Native Brain Temperature/}),
  }).getByRole('button',{name:'Verlauf: Native Brain Temperature',exact:true});
  await fallbackSensor.focus();
  assert.equal(await hasFocus(fallbackSensor),true);
  await fallbackSensor.press('Enter');
  await brainPanel.getByRole('heading',{name:'Sensorverlauf',exact:true}).waitFor();
  await appFrame.getByRole('button',{name:'Zurück zum Automationseditor',exact:true}).click();
  await yamlCard.evaluate(card=>{
   const win=card.ownerDocument.defaultView;
   const prototype=win.CSSStyleSheet.prototype, original=prototype.replaceSync;
   prototype.replaceSync=function(text){
    if(text.startsWith('.brain-figure{')){
     prototype.replaceSync=original;
     throw Error('Isolated Brain stylesheet setup failure');
    }
    return original.call(this,text);
   };
  });
  await viewRuleInBrain.click();
  await ruleMap.waitFor();
  await assertListFallback();
  await appFrame.getByRole('button',{name:'Zurück zum Automationseditor',exact:true}).click();
  console.log('PASS 3D rendering and setup failures preserve list navigation, live presence and sensor access');
  // The authenticated Ingress App owns this UI module, not the Companion.
  // Intercept the App's exact module URL before the broader Ingress fixture route.
  let blockedUI=0;
  await context.route(origin+ingress+'assets/app-panel/zone-v27.js',route=>{
   blockedUI++;
   return route.fulfill({status:503,contentType:'text/javascript',body:''});
  });
  const failurePage=await context.newPage();
  await failurePage.goto(origin+'/pilot-release-test');
  const failureFrame=failurePage.frameLocator('iframe[title="PilotSuite"]');
  const failureConnect=failureFrame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});
  const failureNotice=failureFrame.locator('#app-release-notice[open] #app-release-close');
  if(await failureNotice.count())await failureNotice.click();
  await failureConnect.waitFor();
  const [failureLogin]=await Promise.all([failurePage.waitForEvent('popup'),failureConnect.click()]);
  await failureLogin.waitForURL(u=>u.pathname==='/auth/authorize');
  await failureLogin.locator('input[name="username"]').fill(data.browser.username);
  await failureLogin.locator('input[name="password"]').fill(data.browser.password);
  await failureLogin.locator('input[name="password"]').press('Enter');
  await failureFrame.getByRole('status').filter({hasText:'Home Assistant ist verbunden. Die PilotSuite-Ansicht konnte nicht geladen werden.'}).waitFor();
  await failureFrame.getByRole('button',{name:'PilotSuite neu laden',exact:true}).waitFor();
  assert.equal(await failureConnect.count(),0,'module error does not send the user back to log in');
  assert.equal(blockedUI,1,'no repeat of the failed module request');
  await failurePage.close();
  console.log('PASS actual isolated Core + stock App inside a same-origin Supervisor-like iframe: top-level PKCE, callback closes, unanswered read expires with no retry, mobile zone search, scoped device finder, grouped subroom choices and distinct navigation, authorized zone with live presence, browser Back and Forward retain the subroom scope and keyboard focus, scoped actions, zonal lighting settings, scoped helper re-edits and expiry, separate Sonos playback and verified participant names, a live Brain overview, dated zone evidence, a localized Recorder timeline with missing data gaps and independent live value, an off-page shared active timer with one end and two links, a configured target zone, continuous simulated pinch and authorized inert light and vacuum fixture commands inside the original frame.');
 } finally {
  await browser?.close();
  await Promise.all([fixture.child,actualApp.child].map(async child=>{
   if(child.exitCode!==null||child.signalCode!==null)return;
   const exited=once(child,'exit');child.stdin.end();
   const kill=setTimeout(()=>child.kill('SIGKILL'),15000);
   try{await exited;}finally{clearTimeout(kill);}
  }));
  fs.rmSync(dataStorage,{recursive:true,force:true});
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
