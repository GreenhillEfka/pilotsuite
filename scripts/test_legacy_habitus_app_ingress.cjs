// Actual App server over synthetic Supervisor and precise legacy Home Assistant mocks.
const assert=require('node:assert/strict');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process');
const readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync('/tmp/ps-stock-brain-app-fixture-');
const proc=spawn(process.env.PYTHON||'python',['scripts/stock_entry_browser_fixture.py',tmp,'empty'],
 {cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
(async()=>{
 let browser,timer;
 try{
  const lines=readline.createInterface({input:proc.stdout});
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
  const connectionMode=process.env.PILOTSUITE_EXPECT_CONNECTION_MODE;
  const sensorPinned=process.env.PILOTSUITE_TEST_BRAIN_PINNED_CLOSE==='1';
  const sensorOriginal=sensorPinned||process.env.PILOTSUITE_TEST_MODERN_BRAIN_SENSOR_ORIGINAL==='1';
  const mediaOriginal=process.env.PILOTSUITE_TEST_MODERN_BRAIN_MEDIA_ORIGINAL==='1';
  const multiDevice=mediaOriginal&&process.env.PILOTSUITE_TEST_MODERN_BRAIN_MULTI_DEVICE==='1';
  const climateOriginal=process.env.PILOTSUITE_TEST_MODERN_BRAIN_CLIMATE_ORIGINAL==='1';
  const vacuumOriginal=process.env.PILOTSUITE_TEST_MODERN_BRAIN_VACUUM_ORIGINAL==='1';
  const cameraOriginal=process.env.PILOTSUITE_TEST_MODERN_BRAIN_CAMERA_ORIGINAL==='1';
  const originalEntity=cameraOriginal?'camera.fixture_camera':vacuumOriginal?'vacuum.fixture_cleaner':climateOriginal?'climate.fixture_thermostat':mediaOriginal?'media_player.fixture_speaker':sensorOriginal?'sensor.fixture_temperature':light;
  const modernBrainOriginal=cameraOriginal||vacuumOriginal||climateOriginal||mediaOriginal||sensorOriginal||process.env.PILOTSUITE_TEST_MODERN_BRAIN_ORIGINAL==='1';
  const brainDevices=process.env.PILOTSUITE_TEST_LEGACY_BRAIN_DEVICES==='1';
  const brainControl=brainDevices||process.env.PILOTSUITE_TEST_LEGACY_BRAIN_CONTROL==='1';
  const ruleConfig=process.env.PILOTSUITE_TEST_RULE_CONFIG_SHORTCUT==='1';
  const pathCue=process.env.PILOTSUITE_TEST_BRAIN_ACTIVE_PATH_CUE==='1';
  const pathTransport=process.env.PILOTSUITE_EXPECT_BRAIN_PATH_TRANSPORT==='1';
  const brainForward=process.env.PILOTSUITE_TEST_BRAIN_FORWARD_ZONE==='1';
  const timerId='timer.fixture_path',expires=new Date(Date.now()+90000).toISOString(),
    reports=new Date().toISOString();

  const socketId='switch.fixture_outlet';
  const realCommands=new Set(['pilotsuite_single_action/preview','pilotsuite_single_action/parameter',
   'pilotsuite_single_action/confirm','call_service']);
  const sceneMode=process.env.PILOTSUITE_TEST_ZONE_SCENES;
  const nativeScene='scene.fixture_native',dashboardScene='scene.fixture_dashboard';
  const nativeRevision='a'.repeat(64),dashboardRevision='b'.repeat(64),sceneProof='fixture-scene-proof';
  const sceneRows=[{entity:nativeScene,name:'Gespeicherte Testszene',revision:nativeRevision,targets:1},
   {entity:dashboardScene,name:'Dashboard-Testszene',revision:dashboardRevision,from_dashboard:true,view:'fixture-office'}];
  const swaggerMode=process.env.PILOTSUITE_TEST_SWAGGER_HANDOFF;
  const motionPair=process.env.PILOTSUITE_EXPECT_LEGACY_MOTION_PAIR==='1';
  const kitchen='binary_sensor.fixture_kitchen',motionA='binary_sensor.fixture_motion_a',motionB='binary_sensor.fixture_motion_b';
  let delayMotion=false,releaseMotion,sharedMotion=false;
  const sceneCapture=process.env.PILOTSUITE_EXPECT_LEGACY_SCENE_CAPTURE==='1';
  const timeline=process.env.PILOTSUITE_EXPECT_LEGACY_TIMELINE==='1';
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
   [anchor]:state(anchor,'off',{device_class:'occupancy',friendly_name:'Laborbüro'}),
   [light]:state(light,'off',{friendly_name:'Testlicht',brightness:88}),
   [inherited]:state(inherited,'off',{friendly_name:'Nicht direkt'}),
   [group]:state(group,'off',{friendly_name:'Gruppenlicht',entity_id:[light]}),
  };
  if(ruleEditor)stored[rule]=state(rule,'on',{id:'fixture-rule',friendly_name:'Nachlaufregel'});
  if(cameraOriginal)stored[originalEntity]=state(originalEntity,'idle',{friendly_name:'Testkamera'});
  if(vacuumOriginal)stored[originalEntity]=state(originalEntity,'docked',{friendly_name:'Teststaubsauger'});
  if(climateOriginal)stored[originalEntity]=state(originalEntity,'heat',{friendly_name:'Testthermostat',supported_features:1});
  if(mediaOriginal)stored[originalEntity]=state(originalEntity,'playing',{friendly_name:'Testlautsprecher'});
  if(sensorOriginal)stored[originalEntity]=state(originalEntity,'21.5',{friendly_name:'Testtemperatur',device_class:'temperature',unit_of_measurement:'°C'});
  if(afterrun||modernCap){
   stored[anchor].state='on';
   stored[helper]={...state(helper,modernCap?'12':'10',{friendly_name:modernCap?'Nachlauf Obergrenze':'Nachlauf Basis',unit_of_measurement:'min',min:5,max:30,step:1}),
    context:{id:helperContext},last_updated:stamp};
   stored[rule]=state(rule,'on',{id:'fixture-rule',friendly_name:'Nachlaufregel'});
  }
  if(sceneMode){
   stored[nativeScene]=state(nativeScene,'unknown',{friendly_name:'Gespeicherte Testszene'});
   stored[dashboardScene]=state(dashboardScene,'unknown',{friendly_name:'Dashboard-Testszene'});
   stored['scene.foreign']=state('scene.foreign','unknown',{friendly_name:'Fremde Testszene'});
  }
  if(pathCue){
   stored[timerId]={...state(timerId,'active',{finishes_at:expires}),last_updated:reports,context:{id:'timer-path-context'}};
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
  if(sceneCapture){
   stored[high]=state(high,'on',{friendly_name:'Arbeitslicht',brightness:179});
   registry[high]=entry('high-entry',high,['office']);
  }
  let lightPrepared=null,commandNumber=0,originalRevoked=false;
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
  const fixtureLights=sceneCapture?[light,inherited,group,high]:[light,inherited,group];
  const fixtureMembers=brainDevices?[...fixtureLights,socketId]:fixtureLights;
  const exactScope=[anchor,...[...fixtureLights].sort()];
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const width=Number(process.env.PILOTSUITE_EDITOR_TEST_WIDTH||process.env.PILOTSUITE_LEGACY_HABITUS_VIEWPORT||320);
  const context=await browser.newContext({hasTouch:width<800,viewport:{width,height:900}});
  const calls=[],subscriptions=new Map(),nativeSwaggerVisits=[],brainOriginalVisits=[];
  const cameraRequests=[];
  if(cameraOriginal)context.on('request',request=>{if(/camera_proxy|camera_access|\/stream\//.test(new URL(request.url()).pathname))cameraRequests.push(request.url());});
  if(brainDevices||modernBrainOriginal)await context.route(url=>url.origin===app.origin&&url.pathname==='/'&&url.searchParams.has('more-info-entity-id'),route=>{
   brainOriginalVisits.push({method:route.request().method(),url:route.request().url()});
   return route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset=utf-8><h1>Isoliertes Originalgerät</h1>'});
  });
  if(swaggerMode)await context.route(app.origin+'/pilotsuite-swagger',route=>{
   nativeSwaggerVisits.push({method:route.request().method(),url:route.request().url()});
   return route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset=utf-8><h1>Isolierte native Lichtprüfung</h1>'});
  });
  const capScope={anchor,rule,helper,path:'action/0/choose/6/sequence/0'};
 let capProofPending=false,releaseCapProof,capOriginalScope={...capScope,maximum:11};
 let releaseLateCap=null;
  const gapHistory=process.env.PILOTSUITE_EXPECT_LEGACY_GAP_HISTORY==='1';
  let delayGapHistory=false,releaseGapHistory;
  let active;
  const reloadAuth=process.env.PILOTSUITE_EXPECT_AUTH_RELOAD==='1';
  const rulesAuth=process.env.PILOTSUITE_EXPECT_RULES_AUTH_RETURN==='1';
  let authOutcome='code',authorizeRequests=0,tokenExchanges=0;
  await context.route(app.origin+'/auth/authorize?**',route=>{
   const request=new URL(route.request().url()),callback=new URL(request.searchParams.get('redirect_uri'));
   authorizeRequests++;callback.searchParams.set('state',request.searchParams.get('state'));
   callback.searchParams.set(authOutcome,authOutcome==='code'?'isolated-fixture-code':'access_denied');
   return route.fulfill({contentType:'text/html',body:`<meta http-equiv="refresh" content="0;url=${callback.href.replaceAll('&','&amp;')}">`});
  });
  await context.route(app.origin+'/auth/token',route=>{
   tokenExchanges++;return route.fulfill({json:{access_token:'isolated-fixture-access',expires_in:60}});
  });
  await context.routeWebSocket(app.origin.replace('http','ws')+'/api/websocket',socket=>{
   active=socket;socket.send(JSON.stringify({type:'auth_required'}));
   socket.onMessage(msg=>{
    const row=JSON.parse(msg);calls.push(row);
    if(row.type==='auth'){socket.send(JSON.stringify({type:'auth_ok'}));return;}
    const send=(result,error)=>socket.send(JSON.stringify({id:row.id,type:'result',success:!error,result,error}));
    if(row.type==='auth/current_user')send({id:'fixture-actor',is_admin:!labelsDenied});
    else if(row.type==='subscribe_events'){subscriptions.set(row.event_type,row.id);send(null);}
    else if(row.type==='unsubscribe_events'){
     for(const [type,id] of subscriptions)if(id===row.subscription)subscriptions.delete(type);
     send(null);
    }
    else if(row.type==='get_config')send({time_zone:'Europe/Berlin'});
    else if(row.type==='get_states')send(Object.values(stored));
    else if(row.type==='config/entity_registry/get_entries')send(Object.fromEntries(row.entity_ids.map(id=>[id,registry[id]])));
    else if(row.type==='pilotsuite_single_action/workspace_diagnostics'&&swaggerMode==='denied')
     send(undefined,{code:'unauthorized',message:'not permitted'});
    else if(row.type==='pilotsuite_single_action/workspace_diagnostics'&&swaggerMode&&swaggerMode!=='legacy')
     send({core_version:'fixture',integration_version:'fixture',native_entry:true,
      swagger:swaggerMode!=='no-panel',light_http:swaggerMode!=='no-http'});
    else if(row.type==='pilotsuite_single_action/workspace_diagnostics'&&(modernCap||modernBrainOriginal||ruleEditor==='modern'||pathTransport))
     send({core_version:'2026.12.2',integration_version:'fixture-modern',native_entry:true});
    else if(row.type==='pilotsuite_single_action/workspace_diagnostics'&&
     (editorMode?.startsWith('native')||sceneMode?.startsWith('modern')))
     send({core_version:'fixture',integration_version:'fixture',native_entry:editorMode!=='native-no-entry'});
    else if(row.type==='pilotsuite_single_action/workspace'&&editorMode==='stock')
     send(undefined,{code:'unknown_command',message:'not installed in fixture'});
    else if(brainControl&&row.type==='pilotsuite_single_action/workspace'&&
     ['include_device_scope','include_zone_membership_review'].some(key=>Object.hasOwn(row,key)))
     send(undefined,{code:'invalid_format',message:'Unsupported in legacy companion'});
    else if(sensorPinned&&row.type==='pilotsuite_single_action/workspace'&&row.include_history_sources===true){
     assert.equal(row.anchor,anchor);
     send({history_sources:[{entity:originalEntity,name:'Testtemperatur',state:'21.5',unit:'°C'}]});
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
    else if(row.type==='pilotsuite_single_action/workspace')send(row.anchor===anchor?{
     zone:'Laborbüro',...(brainControl?{}:{anchor}),presence:stored[anchor].state,subrooms:[],scenes:sceneMode?sceneRows:[],thermostats:climateOriginal&&!originalRevoked?[{entity:originalEntity,name:'Testthermostat',revision:'a'.repeat(64)}]:[],vacuums:vacuumOriginal&&!originalRevoked?[{entity:originalEntity,name:'Teststaubsauger',state:'docked',revision:'a'.repeat(64),actions:[]}]:[],
     members:fixtureMembers.filter(entity=>!originalRevoked||entity!==light)
      .map(entity=>({entity,name:stored[entity].attributes.friendly_name})),
     ...(mediaOriginal&&row.include_device_scope===true?{device_scope:{players:originalRevoked?[]:[originalEntity],
      devices:[{id:'fixture-speaker',name:'Testlautsprecher',entities:multiDevice?[originalEntity,light]:[originalEntity]}]}}:{}),
     ...(climateOriginal&&row.include_device_scope===true?{device_scope:{devices:[{id:'fixture-thermostat',name:'Testthermostat',entities:[originalEntity]}]}}:{}),
     ...(vacuumOriginal&&row.include_device_scope===true?{device_scope:{devices:[{id:'fixture-cleaner',name:'Teststaubsauger',entities:[originalEntity]}]}}:{}),
     ...(cameraOriginal&&row.include_device_scope===true?{device_scope:{cameras:originalRevoked?[]:[originalEntity],
      devices:[{id:'fixture-camera',name:'Testkamera',entities:[originalEntity]}]}}:{}),
     sensors:{items:sensorOriginal&&!originalRevoked?[{entity:originalEntity,name:'Testtemperatur',state:'21.5',unit:'°C'}]:[],truncated:false},
     rule_parameters:afterrun?[{entity:helper,rule,name:'Nachlauf Basis',rule_name:'Nachlaufregel'}]:[],
     ...(modernCap?{afterrun_cap_locations:true}:{}),
     ...(editorMode?.startsWith('native')&&row.include_zone_membership_review===true?{
      zone_membership_review:{schema:'pilotsuite/zone-membership-review/1',
       anchor:editorMode==='native-mismatch'?'binary_sensor.other':anchor,
       candidates:[{entity:light,name:'Testlicht',labels:[{id:'office',name:'Arbeitsbereich'},...(labelsHandoff?[{id:'terrace',name:'Terrasse'}]:[])]}],suggestions:[]},
     }:{}),
    }:{zones:[{anchor,name:'Laborbüro',state:stored[anchor].state},...(motionPair?[{anchor:kitchen,name:'Laborküche',state:'off'},...Array.from({length:11},(_,i)=>({anchor:'binary_sensor.fixture_zone_'+i,name:'Weiterer langer Habitus-Funktionsbereich '+i,state:'off'}))]:[])]});
    else if(row.type==='pilotsuite_single_action/inspect'&&afterrun&&row.entity===helper&&row.anchor===anchor)
     send({entity:helper,value:'10',unit:'min',parameter:'set_minutes',rule_parameter:{entity:rule},
      revision:'synthetic-minutes-revision',registry_id:'synthetic-registry-id',context:helperContext,reported:stamp,
      bounds:[5,30,1],actions:[],name:'Nachlauf Basis',zone:'Laborbüro'});
    else if(editorMode==='native'&&row.type==='pilotsuite_single_action/zone_label_membership'){
     assert.equal(row.anchor,anchor);assert.equal(row.entity,light);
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
     send({revision:controlRevision(id),entity:id,value:sample.state,context:sample.context.id,
      reported:sample.last_updated,action:sample.state==='off'?'turn_on':'turn_off',actions:['turn_on','turn_off'],
      ...(dimmable?{brightness:sample.attributes.brightness,parameter:'set_brightness',bounds:[1,100,1]}:{}),
      name:sample.attributes.friendly_name,zone:'Laborbüro',registry_id:'registry-'+id});
    }
    else if(brainControl&&['pilotsuite_single_action/preview','pilotsuite_single_action/parameter'].includes(row.type)){
     assert.equal(row.anchor,anchor);assert(controlIds.includes(row.entity));
     assert.equal(row.revision,controlRevision(row.entity));assert.equal(row.reported,stored[row.entity].last_updated);
     if(row.type.endsWith('/parameter')){
      assert(brainDevices);assert.equal(row.entity,light);assert.equal(row.action,'set_brightness');
      assert.equal(row.amount,100);assert.equal(row.undo,false);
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
       actor:sceneMode==='modern'?'fixture-actor':'other-actor'}});
    }
    else if(sceneMode==='modern'&&row.type==='pilotsuite_single_action/managed_scene_prepare'){
     assert.equal(row.anchor,anchor);assert.equal(row.name,'Lichtszene');assert.deepEqual(row.selected,[light]);
     send({anchor,name:row.name,selected:row.selected,status:'ready',receipt:'a'.repeat(32),
      rows:[{entity:light,state:{state:'off'}}]});
    }
    else if(sensorPinned&&row.type==='history/history_during_period'){
     assert.deepEqual(row.entity_ids,[originalEntity]);
     const at=Date.parse(row.start_time)/1000+120;
     send({[originalEntity]:[{s:'20.5',lu:at,a:{unit_of_measurement:'°C'}},{s:'21.5',lu:at+420,a:{unit_of_measurement:'°C'}}]});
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
     const sample=(s,offset,attrs={})=>({s,lu:first+offset,a:{device_class:'occupancy',...attrs}});
     const result={[anchor]:[sample('off',0),sample('on',20),sample('off',30),sample('on',540),
      sample('off',600),sample('unknown',601),sample('on',620),sample('off',630),
      sample('on',650,{restored:true}),sample('off',700),sample('on',710),sample('off',800),sample('on',1490),sample('off',1500)]};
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
    else if(row.type==='history/history_during_period'&&timeline){
     const first=Date.parse(row.start_time)/1000+60;
     send({[anchor]:[{s:'off',lu:first},{s:'on',lu:first+20}],
      [light]:[{s:'off',lu:first},{s:'on',lu:first+25}]});
    }
    else if(row.type==='pilotsuite_single_action/brain_runs')send(pathCue?{runs:[],active_paths:[{
      input:anchor,rule,timer:timerId,light,finishes_at:expires,timer_updated:reports,timer_context:'timer-path-context',
      light_updated:reports,light_context:'light-path-context',
    }]}:{runs:[]});
    else if(row.type==='pilotsuite_single_action/brain_topology'&&ruleEditor){
     assert.equal(row.anchor,anchor);
     send({rules:[{entity:editorScope==='foreign'?'automation.foreign':rule,editor_id:'fixture-rule',
      name:'Nachlaufregel',sources:[],targets:[],steps:[]}]});
    }
    else if(row.type==='pilotsuite_single_action/automation_yaml'&&ruleEditor){
     assert.equal(row.operation,'read');assert.equal(row.entity,rule);assert.equal(row.anchor,anchor);
     const proof=()=>send({yaml:'private-synthetic-config',revision:'valid-fixture-revision'});
     if(editorProof==='delay')releaseEditorProof=proof;
     else if(editorProof==='deny')send(undefined,{code:'unauthorized',message:'not allowed'});
     else proof();
    }
    else if(row.type==='pilotsuite_single_action/brain_topology')send({rules:pathCue?
      [{entity:rule,name:'Nachlaufregel',sources:[{entity:anchor,kind:'state'}],targets:[timerId,light],timer_targets:[timerId],
       steps:[{path:'action/0',targets:[timerId,light]}]}]:ruleConfig?
      [{entity:rule,name:'Nachlaufregel',sources:[{entity:anchor,kind:'state'}],targets:[light],
       steps:[{path:'action/0',targets:[light]}],
       conditions:[{scope:'global',items:[{kind:'state',entities:[anchor],state:'on'}]}]}]:modernCap?
      [{entity:rule,name:'Nachlaufregel',sources:[],targets:[],steps:[]}]:[]});
    else send(undefined,{code:'unknown_command',message:'not installed in fixture'});
   });
  });
  const page=await context.newPage();page.setDefaultTimeout(10000);
  await page.goto(app.href);
  const close=page.locator('#app-release-notice[open] #app-release-close');
  const connect=page.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});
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
   const menu=page.locator('.ps-menu-toggle'),settings=page.locator('.ps-sidebar-settings');
   const zone=panel.getByRole('button',{name:/Laborbüro/}).first();
   await zone.click();
   const zoneHeading=panel.getByRole('heading',{name:'Laborbüro',exact:true}).first();
   await zoneHeading.waitFor();
   const before=await page.evaluate(()=>location.hash);
   if(!await settings.isVisible()&&await menu.isVisible())await menu.click();
   await settings.locator('summary').press('Enter');
   const launch=settings.getByRole('link',{name:'Diagnose',exact:true});
   await launch.press('Enter');
   const utility=page.getByRole('dialog',{name:'Diagnose',exact:true});
   const frame=utility.frameLocator('iframe');
   const contents=frame.getByRole('navigation',{name:'Auf dieser Diagnoseseite',exact:true});
   await contents.waitFor();
   assert.equal(await frame.getByRole('complementary',{name:'PilotSuite Wartung'}).count(),0);
   assert.equal(await frame.getByRole('link',{name:/Bestand.*Ordnung|Zurück zum System|Cockpit/}).count(),0);
   for(const [name,id] of [['Überblick','overview'],['Updates','updates'],['Sicherungen','backups'],['Helfer','helpers'],['Recovery','recovery']])
    assert.equal(await contents.getByRole('link',{name,exact:true}).getAttribute('href'),'#maintenance-'+id);
   await contents.getByRole('link',{name:'Sicherungen',exact:true}).press('Enter');
   assert.match(await frame.locator('body').evaluate(el=>el.ownerDocument.location.hash),/#maintenance-backups$/);
   const contextLink=frame.getByRole('link',{name:'Globale Funktionsauswahl (neuer Tab)',exact:true});
   assert.equal(await contextLink.getAttribute('target'),'_blank');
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
   assert.equal(await settings.getByRole('link',{name:'Diagnose',exact:true}).getAttribute('href'),'maintenance');
   await settings.getByRole('link',{name:'PilotSuite & Verbindung',exact:true}).press('Enter');
   const status=page.locator('#ps-connection-settings');
   await status.getByText('Home Assistant verbunden',{exact:true}).waitFor();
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
     const modal=page.getByRole('dialog',{name:'Diagnose',exact:true}),child=modal.frameLocator('iframe');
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
   const history=()=>calls.filter(row=>row.type==='history/history_during_period');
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
   const native=swagger.getByRole('link',{name:'Native Lichtprüfung öffnen (neuer Tab)',exact:true});
   assert.equal(await native.count(),swaggerMode==='modern'?1:0);
   if(swaggerMode==='legacy')await swagger.getByText('Die native Lichtprüfung ist für diese Verbindung nicht bestätigt.',{exact:false}).waitFor();
   await swagger.frameLocator('iframe').getByRole('link',{name:'Zur Projekt-Dokumentation',exact:true}).click();
   await wiki.waitFor();
   assert.equal(await swagger.count(),0);
   assert.equal(await wiki.getByRole('link',{name:'Native Lichtprüfung öffnen (neuer Tab)',exact:true}).count(),0);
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
   else await panel.getByRole('button',{name:/Laborbüro/}).first().waitFor();
   const menu=page.locator('.ps-menu-toggle');
   if(await menu.getAttribute('aria-expanded')==='false')await menu.click();
   const launch=page.getByRole('navigation',{name:'Wiki und API',exact:true}).getByRole('link',{name:'Swagger',exact:true});
   const returnTarget=width<800?menu:launch;
   await page.evaluate(()=>window.psSwaggerHandoffMarker='same-app-session');
   await launch.click();
   const modal=page.getByRole('dialog',{name:'Swagger',exact:true});
   await modal.waitFor();
   await modal.frameLocator('iframe').getByRole('button',{name:'API-Referenz',exact:true}).waitFor();
   const handoff=modal.getByRole('link',{name:'Native Lichtprüfung öffnen (neuer Tab)',exact:true});
   assert.deepEqual(nativeSwaggerVisits,[]);
   if(swaggerMode==='modern'){
    await handoff.waitFor();
    assert.equal(await handoff.getAttribute('href'),'/pilotsuite-swagger');
    assert.equal(await handoff.getAttribute('rel'),'noopener noreferrer');
    const opened=page.waitForEvent('popup');await handoff.click();
    const popup=await opened;
    popup.setDefaultTimeout(7500);
    await popup.getByRole('heading',{name:'Isolierte native Lichtprüfung',exact:true}).waitFor();
    assert.deepEqual(nativeSwaggerVisits,[{method:'GET',url:app.origin+'/pilotsuite-swagger'}]);
    await modal.waitFor();await popup.close();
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
    await openBranch();
    if(editorMode==='native-no-entry'){
     const entry=branch.getByRole('link',{name:'Entitäten in Home Assistant öffnen (neuer Tab)',exact:true});
     assert.equal(await entry.getAttribute('href'),'/config/entities');
     assert.equal(await entry.getAttribute('target'),'_blank');
     assert.equal(await branch.getByRole('link',{name:'Geräte verwalten',exact:true}).count(),0);
    }else{
     await branch.getByRole('link',{name:'Geräte verwalten',exact:true}).click();
     await page.getByRole('heading',{name:'Zonen-Editor',exact:true}).first().waitFor();
     assert.equal(await page.evaluate(()=>history.state?.psNativeEditor?.anchor),anchor);
     const before=calls.length;
     await panel.getByRole('button',{name:'Geräte und Entitäten öffnen',exact:true}).click();
     await panel.getByText('Zone: Laborbüro',{exact:true}).waitFor();
     assert(calls.slice(before).some(row=>row.type==='pilotsuite_single_action/workspace'&&row.anchor===anchor&&
      (editorMode.startsWith('native')?row.include_zone_membership_review===true:!row.include_zone_membership_review)));
     const inspect=panel.getByRole('button',{name:'Native Tag-Zuordnung prüfen',exact:true});
     assert.equal(await panel.getByRole('link',{name:'Tags in Home Assistant verwalten',exact:true}).getAttribute('href'),'/config/labels');
     if(labelsHandoff&&editorMode==='native'){
      const filters=panel.getByRole('combobox',{name:'Nach vorhandenem HA-Tag filtern',exact:true});
      const shared=panel.getByRole('button',{name:'Testlicht · light.fixture',exact:true});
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
      await openOne(panel.getByRole('link',{name:'Tags in Home Assistant verwalten',exact:true}));
      await openBranch();await openOne(nativeLabels);
      assert.equal(visits,2);
      assert.equal(calls.filter(row=>row.type==='auth').length,1);
      assert(!calls.some(row=>row.type==='call_service'||row.type.includes('zone_label_membership')));
      console.log(width+': native label register handoff preserves selected editor and same session; shared member selectable under both original tags; no writes');
      return;
     }
     if(editorMode==='native'){
      assert.equal(calls.filter(row=>row.type==='pilotsuite_single_action/zone_label_membership').length,0);
      await panel.getByRole('searchbox',{name:'Name oder Entitäts-ID',exact:true}).fill('Testlicht');
      await panel.getByRole('button',{name:'Testlicht · light.fixture',exact:true}).click();
      await inspect.click();
      await panel.getByRole('button',{name:'Entfernen vorbereiten',exact:true}).click();
      await panel.getByText('Vorschau: light.fixture · direkten Tag Arbeitsbereich entfernen.',{exact:false}).waitFor();
      await panel.getByRole('button',{name:'Abbrechen',exact:true}).click();
      assert.deepEqual(calls.filter(row=>row.type==='pilotsuite_single_action/zone_label_membership').map(row=>row.action),['inspect','preview']);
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
    (row.type.includes('zone_label_membership')&&(editorMode!=='native'||row.action==='save'))));
   console.log(width+': '+editorMode+' zone-editor menu capability and existing navigation verified');
   return;
  }
  const zone=panel.getByRole('button',{name:/Laborbüro/}).first();
  await zone.waitFor();await zone.click();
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
    const history=()=>calls.filter(row=>row.type==='history/history_during_period');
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
    console.log(width+': actual App old mocked HA; explicit 2h anchor-only historical return comparison, excluded unknown/restored/open intervals and identity drift, no new subscriptions or writes');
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
   assert.ok(!calls.some(row=>/trace\/|history\/|call_service|parameter$|preview$|confirm$/.test(row.type)));
   console.log('PASS actual App WebKit legacy protocol mock: one closed return gap; 8/9/10/11/12 min compare without Recorder, score, or writes');
   return;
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
    console.log(width+': actual App closes pinned sensor history on the same map with focus and no new read');
    return;
   }
   const deviceName=cameraOriginal?'Testkamera':vacuumOriginal?'Teststaubsauger':climateOriginal?'Testthermostat':mediaOriginal?'Testlautsprecher':null;
   const original=cameraOriginal?panel.locator('.brain-camera-original').getByRole('button',{name:'Kamera in Home Assistant öffnen: Testkamera',exact:true}):
    multiDevice?panel.locator('.native-brain-list').getByRole('button',{name:/Testlautsprecher: in Home Assistant öffnen$/}):
    deviceName?panel.locator('.brain-map-actions').getByRole('button',{name:deviceName+': in Home Assistant öffnen',exact:true}):
    panel.locator('.native-brain-list').getByRole('button',{name:sensorOriginal?/Testtemperatur: in Home Assistant öffnen/:/Testlicht: in Home Assistant öffnen/});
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
      await list.getByRole('button',{name:/Testlicht: in Home Assistant öffnen$/}).waitFor();
      assert.equal(calls.length,before,'opening the existing list needs no additional read');
      assert.deepEqual(brainOriginalVisits,[]);
     }else{
      await original.waitFor();
      assert.equal(await panel.locator('.native-brain-list').getByRole('button',{name:new RegExp(deviceName+': in Home Assistant öffnen')}).count(),0);
      assert.ok((await original.boundingBox()).height>=44);
     }
    }
   }else if(!await original.isVisible())await panel.locator('.brain-index summary').click();
   if(cameraOriginal){
    const card=panel.locator('.brain-scoped-device').filter({hasText:deviceName});
    await card.getByRole('button',{name:'Kamera in Home Assistant öffnen: Testkamera',exact:true}).hover();
    await card.getByRole('button',{name:'Gerät im Brain öffnen',exact:true}).click();
    await panel.locator('.brain-camera-original').getByText('Die HA-Ansicht kann Livebild starten.',{exact:true}).waitFor();
    assert.equal(await original.getAttribute('aria-description'),'Die HA-Ansicht kann Livebild starten.');
    await original.hover();await original.focus();
    await page.waitForTimeout(150);
    assert.deepEqual(cameraRequests,[]);
    assert(!calls.some(row=>/camera_access|camera_proxy|stream/.test(row.type)));
   }
   assert.deepEqual(brainOriginalVisits,[]);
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
  if(brainControl){
   const heading=panel.getByRole('heading',{name:'Laborbüro',exact:true}).first();
   await heading.waitFor();
   await panel.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
   await panel.getByText('Zonenkarte: Laborbüro',{exact:true}).waitFor();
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
    const live=panel.getByRole('button',{name:'Live beobachten',exact:true});
    const scans=()=>calls.filter(row=>row.type==='pilotsuite_single_action/brain_runs');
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
    assert.equal(scans().length,0);
    await live.click();
    await panel.getByText('Keine bestätigte Regelspur in den letzten 15 Minuten.',{exact:true}).waitFor();
    assert.equal(scans().length,1);
    await report(anchor,{...stored[anchor],state:'on',context:{id:'raw-presence'}});
    await page.clock.runFor(4500);assert.equal(scans().length,1);
    await report(timerId,{...stored[timerId],context:{id:'next-timer'}});
    await page.clock.runFor(1500);
    for(let i=0;scans().length<2&&i<50;i++)await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(scans().length,2);
    assert.deepEqual(scans().map(row=>row.anchor),[anchor,anchor]);
    await report(timerId,{...stored[timerId]});
    await page.clock.runFor(4500);assert.equal(scans().length,2);
    const menu=page.locator('.ps-menu-toggle'),wiki=page.getByRole('navigation',{name:'Wiki und API',exact:true}).getByRole('link',{name:'Dokumentation',exact:true});
    if(!await wiki.isVisible()&&await menu.isVisible())await menu.click();
    await wiki.click();await page.getByRole('dialog',{name:'Dokumentation',exact:true}).waitFor();
    await report(timerId,{...stored[timerId],context:{id:'hidden-timer'}});
    await page.clock.runFor(4500);assert.equal(scans().length,2);
    assert.equal(calls.filter(row=>row.type==='auth').length,1);
    assert.deepEqual([...subscriptions.keys()],['state_changed']);
    assert(!calls.some(row=>realCommands.has(row.type)));
    await active.close();
    await page.clock.runFor(4500);assert.equal(scans().length,2);
    console.log(width+': actual App modern timer-only trace wake: baseline once, no raw sensor/duplicate/utility/disconnect reads, exactly one scoped timer refresh');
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
   await legend.getByText('Manueller Modus · Licht an',{exact:true}).waitFor();
   await legend.locator('summary').click();
   await legend.getByText(/weder eine Person noch die Ursache des Einschaltens/).waitFor();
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
    const original=panel.locator('.brain-map-actions').getByRole('button',{name:'Testlicht: in Home Assistant öffnen',exact:true});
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
    const power=region.getByRole('button',{name:'Ausschalten',exact:true});
    await power.waitFor();
    assert.equal(await region.getByRole('slider',{name:'Helligkeit',exact:true}).count(),0);
    assert.deepEqual(calls.slice(beforeSocket).filter(row=>realCommands.has(row.type)),[]);
    await power.click();
    await region.getByRole('button',{name:'Einschalten',exact:true}).waitFor();
    await region.locator('[aria-label="Gerätezustand: Aus"]').waitFor();
    assert.deepEqual(calls.slice(beforeSocket).filter(row=>realCommands.has(row.type)).map(row=>row.type),
     ['pilotsuite_single_action/preview','pilotsuite_single_action/confirm']);
    assert(calls.slice(beforeSocket).some(row=>row.type==='pilotsuite_single_action/inspect'&&row.entity===socketId));
    const socketOriginal=panel.locator('.brain-map-actions').getByRole('button',{name:'Teststeckdose: in Home Assistant öffnen',exact:true});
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
   assert.equal(await name.textContent(),'1 · Laborbüro');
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
   if(sceneMode==='legacy'){
    assert.deepEqual(onlySceneOps(),[]);
    await section.getByText(/Dieser Companion kann hier keine neue Szene speichern/).waitFor();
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
    if(sceneMode==='modern'){
     await section.getByRole('button',{name:'Auswahl prüfen',exact:true}).click();
     await section.getByRole('button',{name:'Szene speichern',exact:true}).waitFor();
     assert.deepEqual(onlySceneOps().map(row=>row.type),['pilotsuite_single_action/scene_capture_preview',
      'pilotsuite_single_action/managed_scene_prepare']);
    }else{
     assert.equal(await section.getByRole('button',{name:'Auswahl prüfen',exact:true}).count(),0);
    }
    await disclosure.click();
    assert.equal(await section.getByRole('button',{name:'Szene speichern',exact:true}).count(),0);
    assert(!onlySceneOps().some(row=>row.type.endsWith('confirm')));
   }
   await panel.getByRole('button',{name:'Zur Bereichsauswahl',exact:true}).click();
   assert(await jump.evaluate(el=>el===el.getRootNode().activeElement));
   assert.equal(calls.filter(row=>row.type==='auth').length,1);
   console.log(width+': '+sceneMode+' scoped scenes and preview in one section; only explicit native actions');
   return;
  }
  const prepare=panel.getByRole('button',{name:'Zugeordnete Leuchten prüfen',exact:true});
  await prepare.waitFor();
  assert.equal(calls.filter(row=>row.type.startsWith('config/')).length,0);
  assert.deepEqual([...subscriptions.keys()],['state_changed']);
  if(sceneCapture){
   const disclosure=panel.getByText('So gefällt’s mir · Szenenvorschau',{exact:true});
   await disclosure.click();
   assert.equal(calls.filter(row=>row.type.startsWith('config/')).length,0);
   await panel.getByRole('button',{name:'Aktuelle Lichtzustände anzeigen',exact:true}).click();
   await panel.getByText('Momentaufnahme · 2 Leuchten. Keine Szene gespeichert.',{exact:true}).waitFor();
   await panel.getByText('Testlicht · Aus',{exact:true}).waitFor();
   await panel.getByText('Arbeitslicht · Ein · 70 %',{exact:true}).waitFor();
   assert.deepEqual(calls.filter(row=>row.type.startsWith('config/')).map(row=>row.entity_ids),[exactScope,exactScope]);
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
   const before=calls.length;
   await deco.click();
   assert.equal(calls.slice(before).filter(row=>row.type.startsWith('history/')).length,0);
   await panel.getByRole('button',{name:'Zonenverlauf lesen',exact:true}).click();
   await panel.getByText(sceneCapture?/Aufgezeichnete Zustandswechsel.*Datenlücken erkannt/:/Aufgezeichnete Zustandswechsel/).waitFor();
   await panel.getByText('Testlicht · Ein',{exact:false}).waitFor();
   await panel.getByText('Laborbüro · Anwesend',{exact:false}).waitFor();
   const history=calls.slice(before).filter(row=>row.type.startsWith('history/'));
   assert.equal(history.length,1);
   assert.deepEqual(history[0].entity_ids,sceneCapture?[anchor,light,high]:[anchor,light]);
   assert.equal(Date.parse(history[0].end_time)-Date.parse(history[0].start_time),7200000);
   assert.equal(await panel.getByRole('button',{name:/Rückgängig/}).count(),0);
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
     const refresh=panel.getByRole('button',{name:'Zonenverlauf lesen',exact:true});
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
   console.log('PASS actual App WebKit legacy protocol mock: one explicit two-hour scoped Recorder read and visible observed-only rows with gaps, no Undo');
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
 }finally{clearTimeout(timer);await browser?.close();proc.kill();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});
