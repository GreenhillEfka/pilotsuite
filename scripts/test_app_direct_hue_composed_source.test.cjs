'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8');
const aftercheck=require('./app_direct_hue_aftercheck_fixture_helpers.cjs'),device=require('./app_direct_hue_original_device_contract.cjs');
// Actual source expression matrix, closed isolated modes only. No HA or browser.
const a=source.indexOf('const hueCheckFixture='),b=source.indexOf('const rule=',a);
assert(a>=0&&b>a);
const guards=source.split('\n').filter(l=>l.startsWith('if(hueScene)assert.deepEqual(')||l.startsWith('if(hueDevice)assert.deepEqual(')||l.startsWith("if(process.argv.slice(2).some(s=>s.startsWith('--scene-hue-')"));
assert.equal(guards.length,3);
const tempStart=source.indexOf('function additionalCurrentTemperatureHistoryMode('),tempEnd=source.indexOf('function currentTemperatureHistoryBody(',tempStart);
assert(tempStart>=0&&tempEnd>tempStart);
const additionalCurrentTemperatureHistoryMode=new Function(source.slice(tempStart,tempEnd)+';return additionalCurrentTemperatureHistoryMode;')();
const common={mainApp:true,currentMiniStock:true,width:1280,additionalCurrentTemperatureHistoryMode,dailyFan:false,dailyClimate:false,dailyVacuum:false,editorCase:null,effectMode:null,
 afterrunMode:false,roleRevocation:false,houseShared:false,observationMode:null,zoneBJourney:false,zoneBCrosslinks:false,zoneBOriginalRepeat:false,
 zoneBConditionOriginal:false,journeyConditionMode:'--zone-b-condition-original',zoneLabelMode:null,m5:null,brainMode:null,miniMode:false,editorMode:null,
 editorExact:(v,ks)=>v&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k))};
const read=(argv,change={})=>{const scope={...common,...change,process:{argv:['node','runner',...argv]},require,assert};return new Function(...Object.keys(scope),source.slice(a,b)+'\n'+guards.join('\n')+'\n;return {hueScene,hueDevice,hueCheckMode,rulesCurrent,actionService,singletonTemperatureHistoryAdditional,singletonTemperatureHistoryMode,opt,hueCommand,hueReply,hueHTTP};')(...Object.values(scope));};
const current=(flag)=>['--main-app',flag,'--current-mini-stock'];
const plain=v=>JSON.parse(JSON.stringify(v));
test('all six new Hue scenarios exact and exclusive; no generic device service or Temperature module admission',()=>{
 for(const mode of ['--scene-hue-activate',...aftercheck.modes,'--hue-original-device']){
  const v=read(current(mode));assert.equal(v.hueDevice,mode==='--hue-original-device');assert.equal(v.hueScene,!v.hueDevice);
  assert.equal(v.rulesCurrent,!v.hueDevice);assert.equal(v.hueCheckMode,aftercheck.modes.includes(mode)?mode:null);
  assert(!v.actionService&&!v.singletonTemperatureHistoryMode);assert.deepEqual(plain(v.opt),['--main-app',mode]);
  for(const args of [[mode],['--main-app',mode],current(mode).concat('--daily-fan'),current(mode).concat('--hue-original-device'),['--main-app','--current-mini-stock',mode]])assert.throws(()=>read(args));
 }
 for(const bad of ['--scene-hue-new','--hue-original-device-invalid'])assert.throws(()=>read(current(bad)));
});
test('existing direct 21-mode routes and authority selection remain exact outside Hue',()=>{
 const rows=[
  ['--daily-climate',{dailyClimate:true},true,true],['--daily-vacuum',{dailyVacuum:true},true,true],['--daily-fan',{dailyFan:true},true,true],
  ['--light-on',{},true,true],['--daily-media-zone-play',{},true,false],['--daily-media-brain-pause',{},true,false],
  ['--direct-role-revocation',{roleRevocation:true},false,false],['--direct-afterrun-compare',{afterrunMode:true},false,false],
  ['--house-shared-switches',{houseShared:true},false,false],['--rules-scenes-current',{},false,true],
  ...['--zone-observation','--zone-observation-stale','--zone-observation-no-profile'].map(mode=>[mode,{observationMode:mode},false,false]),
  ...['--rule-original','--scene-original','--rule-original-editor','--scene-original-editor'].map(mode=>[mode,{editorMode:mode,editorCase:{}},false,true]),
  // Reviewed TEMP successor now admits the exact switch mode's one local module, never a service.
  ['--brain-effect-light',{m5:{},effectMode:'light'},false,true],['--brain-effect-switch',{m5:{},effectMode:'switch'},false,true],
  ['--zone-b-condition-original',{zoneBJourney:true,zoneBConditionOriginal:true},false,false],
  ['--zone-b-crosslinks',{zoneBJourney:true,zoneBCrosslinks:true},false,false]
 ];
 for(const [mode,opts,action,temp] of rows){
  const v=read(current(mode),opts);assert(!v.hueScene&&!v.hueDevice&&v.hueCheckMode===null,mode);
  assert.equal(v.actionService,action,mode);assert.equal(v.singletonTemperatureHistoryMode,temp,mode);assert.deepEqual(plain(v.opt),['--main-app',mode]);
  if(!mode.startsWith('--daily-media'))assert(!read(current(mode),{...opts,currentMiniStock:false}).singletonTemperatureHistoryMode,mode);
 }
});
test('merged six exact Temperature witnesses and six Hue modes remain mutually exclusive across both widths',()=>{
 for(const width of [320,1280]){
  const singleton=['--main-app','--current-mini-stock'];
  const rows=[[singleton,{width},true], [current('--brain-effect-switch'),{width,effectMode:'switch',m5:{}},true],
   ...['--zone-label-original','--zone-label-save'].map(zoneLabelMode=>[current(zoneLabelMode),{width,zoneLabelMode},width===1280])];
  for(const [args,opts,admitted] of rows){
   const v=read(args,opts);assert(!v.hueScene&&!v.hueDevice&&!v.actionService);
   assert.equal(v.singletonTemperatureHistoryAdditional,admitted);assert.equal(v.singletonTemperatureHistoryMode,admitted);
   assert(!read(args,{...opts,currentMiniStock:false}).singletonTemperatureHistoryMode);
   for(const hueMode of ['--scene-hue-activate',...aftercheck.modes,'--hue-original-device']){
    assert.throws(()=>read([...args,hueMode],opts));
    assert.throws(()=>read([...current(hueMode),...(args.length===3?[args[1]]:['--current-mini-stock'])],{width}));
   }
  }
  for(const mode of ['--scene-hue-activate',...aftercheck.modes,'--hue-original-device']){
   const v=read(current(mode),{width});assert(!v.singletonTemperatureHistoryAdditional&&!v.singletonTemperatureHistoryMode&&!v.actionService);
  }
 }
});
test('actual Hue command and response stay exact one selected scene and same actor; config GET only',()=>{
 const {hueCommand,hueReply,hueHTTP}=read(current('--scene-hue-activate'));
 const scene='scene.route_manual_arrival_fixture',actor='a'.repeat(32),ctx='01KDN19AQ50Q1SJPVZCX0QTX4A',main={};
 const q={id:99,type:'call_service',domain:'scene',service:'turn_on',service_data:{entity_id:scene},return_response:false},r={id:99,type:'result',success:true,result:{context:{id:ctx,user_id:actor,parent_id:null}}};
 assert(hueCommand(q,JSON.stringify(q),scene,true));assert(hueReply(r,99,actor));
 for(const bad of [{...q,id:0},{...q,type:'send_command'},{...q,domain:'light'},{...q,service:'turn_off'},{...q,service_data:{entity_id:'scene.peer'}},{...q,return_response:true},{...q,extra:1}])assert(!hueCommand(bad,JSON.stringify(bad),scene,true));
 assert(!hueCommand(q,JSON.stringify(q),scene,false));assert(!hueCommand(q,JSON.stringify(q)+' ',scene,true));
 for(const bad of [{...r,id:98},{...r,success:false},{...r,result:{context:{...r.result.context,user_id:'foreign'}}},{...r,result:{context:{...r.result.context,parent_id:ctx}}}])assert(!hueReply(bad,99,actor));
 const route=new URL('http://127.0.0.1/api/config/scene/config/fixture_manual_route_arrival');
 assert(hueHTTP(route,'GET',main,main,0,null,'Bearer inert','inert',true));
 for(const args of [[new URL(route+'?x=1'),'GET',main,main,0,null,'Bearer inert','inert',true],[route,'POST',main,main,0,null,'Bearer inert','inert',true],[route,'GET',{},main,0,null,'Bearer inert','inert',true],[route,'GET',main,main,1,null,'Bearer inert','inert',true],[route,'GET',main,main,0,{},'Bearer inert','inert',true],[route,'GET',main,main,0,null,'Bearer foreign','inert',true],[route,'GET',main,main,0,null,'Bearer inert','inert',false]])assert(!hueHTTP(...args));
});
test('actual passive device ledger admits only selected native reads, old cleanup and fresh-context cleanup',()=>{
 const {TARGET,PEER}=device,seed={[TARGET]:{registry:'a'.repeat(32),device:'b'.repeat(32),uid:'00000000-0000-4000-8000-000000000011',configEntry:'fixture-entry'},
 [PEER]:{registry:'c'.repeat(32),device:'d'.repeat(32),uid:'00000000-0000-4000-8000-000000000012',configEntry:'fixture-entry'}};
 const anchor='binary_sensor.anchor',ordinary='light.ordinary',temperature='sensor.temperature',area='fixture-area',old=new Set([1,2,3,4]);
 const row=id=>({entity_id:id,id:seed[id].registry,unique_id:seed[id].uid,device_id:seed[id].device,config_entry_id:'fixture-entry',platform:'hue',translation_key:'hue_light',hidden_by:null,disabled_by:null,area_id:id===TARGET?area:null,labels:id===TARGET?['direct_fixture_zone']:[]});
 assert(device.seedOK(seed));
 const events=[
  [{type:'config_entries/get'},[{entry_id:'fixture-entry',domain:'hue',state:'loaded'}]],
  [{type:'manifest/list'},[{domain:'hue'}]],
  [{type:'search/related',item_type:'device',item_id:seed[TARGET].device},{entity:[TARGET],area:[area],config_entry:['fixture-entry'],integration:['hue']}],
  [{type:'config/device_registry/list_linked_devices',device_id:seed[TARGET].device},{linked_devices:[]}],
  [{type:'config/entity_registry/list'},[...([anchor,ordinary,temperature].map(entity_id=>({entity_id}))),row(TARGET),row(PEER)]],
  [{type:'config/label_registry/list'},[{label_id:'direct_fixture_zone'},{label_id:'habitus_zone'}]],
  [{type:'subscribe_events',event_type:'entity_registry_updated'},null],
  [{type:'subscribe_events',event_type:'label_registry_updated'},null]];
 const ledger=device.makeNativeDeviceLedger(seed,area,anchor,ordinary,temperature,old),seen=new Set();let serial=99;
 const answer=(id,result)=>({id,type:'result',success:true,result});
 for(const [packet,result] of events){
  const r={id:++serial,...packet};
  for(const bad of [{...r,id:0},{...r,extra:1},{...r,type:'call_service'},{...r,type:'config/entity_registry/update'}])assert.equal(ledger.permit(bad,JSON.stringify(bad),'outside',seen,true),null);
  for(const phase of ['app','returning','returned'])assert.equal(ledger.permit(r,JSON.stringify(r),phase,seen,true),null);
  assert.equal(ledger.permit(r,JSON.stringify(r),'outside',seen,false),null);
  assert(ledger.permit(r,JSON.stringify(r),'outside',seen,true));assert.equal(ledger.incoming(answer(r.id,result),'returning'),false);
  assert(!ledger.incoming({...answer(r.id,result),success:false},'outside'));assert(ledger.incoming(answer(r.id,result),'outside'));
  assert.equal(ledger.permit(r,JSON.stringify(r),'outside',seen,true),null);assert(!ledger.incoming(answer(r.id,result),'outside'));
 }
 for(const subscription of old){const r={id:++serial,type:'unsubscribe_events',subscription};assert.equal(ledger.permit(r,JSON.stringify(r),'outside',seen,true),'old-off');assert(ledger.incoming(answer(r.id,null),'outside'));}
 assert(ledger.outsideReady()&&!ledger.complete());
 for(const subscription of ledger.contextWatches.keys()){const r={id:++serial,type:'unsubscribe_events',subscription};assert.equal(ledger.permit(r,JSON.stringify(r),'returning',seen,true),'context-off');assert(ledger.incoming(answer(r.id,null),'returning'));}
 assert(ledger.complete());assert.equal(ledger.wires.size,14);assert.equal(ledger.acks.size,14);assert.equal(ledger.oldOffs.size,4);assert.equal(ledger.contextOffs.size,2);
});
