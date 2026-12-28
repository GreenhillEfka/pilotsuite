'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),crypto=require('node:crypto');
const source=fs.readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8');
const expectedPath='assets/legacy-zone-history.js',base=source.slice(source.indexOf('const observationAssetPath='),source.indexOf('const observationExpectedPin='));
const oldAssets=vm.runInNewContext(source.slice(source.indexOf('const assets=new Set('),source.indexOf('const watches='))+';assets');
const oldMini=vm.runInNewContext(source.slice(source.indexOf('const currentMiniPinSource='),source.indexOf('// M6 read-only House overview:'))+';currentMiniModules');
const helperStart=source.indexOf('function currentTemperatureHistoryOffer('),helperEnd=source.indexOf('function currentMiniRoot(',helperStart);
const gate=helperStart<0?null:vm.runInNewContext(base+source.slice(helperStart,helperEnd)+';({currentTemperatureHistoryOffer,currentTemperatureHistoryBody,currentTemperatureRegistry,additionalCurrentTemperatureHistoryMode:typeof additionalCurrentTemperatureHistoryMode==="function"?additionalCurrentTemperatureHistoryMode:null})',{require});
const good={enabled:true,path:expectedPath,stage:'stock-main-selection',method:'GET',sameFrame:true,hasBody:false,redirected:false,count:0,ownerCurrent:true,cardCurrent:true};
test('current selected actual Temperature card local history-module import has one scoped exact route, old generic route rejects it',()=>{
 assert(!oldAssets.has(expectedPath)&&!oldMini.has(expectedPath),'keep generic historical and Mini rosters closed');
 const value=gate?.currentTemperatureHistoryOffer(good)??null;
 assert(value,'SOURCE RED: exact local module after genuine temperature card mount fell through proxy denial');
 const raw=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/legacy-zone-history.js'));
 assert.deepEqual(JSON.parse(JSON.stringify(value)),{bytes:38793,sha256:'a8cbb924e765d53f21e6bc9efdfabe152f138db387c4b1f83212140f80aacb8e'});
 assert.equal(raw.length,value.bytes);assert.equal(crypto.createHash('sha256').update(raw).digest('hex'),value.sha256);
 assert(gate.currentTemperatureHistoryBody(value,raw,200));
 assert(!gate.currentTemperatureHistoryBody(value,raw.subarray(1),200));assert(!gate.currentTemperatureHistoryBody(value,raw,503));
 const changed=Buffer.from(raw);changed[0]^=1;assert(!gate.currentTemperatureHistoryBody(value,changed,200));
 assert(source.includes("currentTemperatureHistoryOffer({enabled:singletonTemperatureHistoryMode")&&source.includes('temperatureHistoryReceipt.delivery=delivery'));
});
test('temperature local asset gate rejects other module, body, retry, frame, route and retired card/actor',()=>{
 assert(gate,'selected fixture gate is required');
 for(const row of [{enabled:false},{path:expectedPath+'?other'},{path:'assets/app-panel/brain-v7.js'},{path:'api/history'},{stage:'stock-main-current-mini'},{stage:'stock-main-zones'},{stage:'stock-main-climate-plus'},{method:'POST'},{method:'HEAD'},{sameFrame:false},{hasBody:true},{redirected:true},{count:1},{count:2},{count:-1},{ownerCurrent:false},{cardCurrent:false}])assert.equal(gate.currentTemperatureHistoryOffer({...good,...row}),null,JSON.stringify(row));
});
test('temperature registry witness admits only one exact current synthetic enrolled member',()=>{
 assert(gate,'selected fixture gate is required');const data={temperature:'sensor.direct_fixture_temperature',area:'fixture-area'};
 const row={entity_id:data.temperature,id:'a'.repeat(32),unique_id:'direct_fixture_temperature',platform:'protocol_test',area_id:data.area,hidden_by:null,disabled_by:null,labels:['direct_fixture_zone']};
 assert(gate.currentTemperatureRegistry([row],data));
 for(const bad of [{...row,id:'foreign'},{...row,unique_id:'wrong'},{...row,platform:'other'},{...row,area_id:'elsewhere'},{...row,hidden_by:'user'},{...row,disabled_by:'user'},{...row,labels:['foreign']}])assert.equal(gate.currentTemperatureRegistry([bad],data),null);
 assert.equal(gate.currentTemperatureRegistry([row,{...row,entity_id:'sensor.other'}],data),null);assert.equal(gate.currentTemperatureRegistry([row,row],data),null);
});

test('current Fan/Light, rule/scene invitations and four exact Original modes reuse only the selected Temperature asset witness',()=>{
 const pattern=/^const singletonTemperatureHistoryMode=(.+);$/m,expression=source.match(pattern)?.[1];assert(expression);
 const start=source.indexOf('const editorCases=Object.freeze('),end=source.indexOf('const editorRoute=',start);
 assert(start>=0&&end>start);
 const cases=vm.runInNewContext(source.slice(start,end)+';editorCases');
 assert.deepEqual(Object.keys(cases),['--rule-original','--scene-original','--rule-original-editor','--scene-original-editor']);
 const basis={currentMiniStock:true,hueScene:false,dailyClimate:false,dailyVacuum:false,effectMode:null,dailyFan:false,oneLight:false,rulesCurrent:false,editorCase:null,singletonTemperatureHistoryAdditional:false};
 const positive=[{dailyClimate:true},{dailyVacuum:true},{effectMode:'light'},{dailyFan:true},{oneLight:true},{rulesCurrent:true},...Object.values(cases).map(editorCase=>({editorCase}))];
 const mode=change=>vm.runInNewContext(expression,{...basis,...change});
 for(const row of positive){
  assert.equal(!!mode(row),true,'exact intended current fixture must admit the selected Temperature module');
  assert.equal(!!mode({...row,currentMiniStock:false}),false,'historical/unstamped mode remains closed');
  const enabled=!!mode(row);assert(gate.currentTemperatureHistoryOffer({...good,enabled}));
  for(const denial of [{sameFrame:false},{ownerCurrent:false},{cardCurrent:false},{count:1},{stage:'stock-main-rules'},{path:'api/history'}])
   assert.equal(gate.currentTemperatureHistoryOffer({...good,enabled,...denial}),null);
 }
 for(const row of [{},{hueScene:true,rulesCurrent:true},{hueScene:true,singletonTemperatureHistoryAdditional:true},{hueScene:true,rulesCurrent:true,singletonTemperatureHistoryAdditional:true},{effectMode:'switch'},{rulesScenes:true},{houseShared:true},{observationMode:'--zone-observation'},{zoneLabelMode:'--zone-label-original'}])
  assert.equal(!!mode(row),false,'unrelated fixture mode receives no extra module permission');
});

test('four exact current singleton and switch-effect modes reuse the same single local Temperature module witness',()=>{
 const expression=source.match(/^const singletonTemperatureHistoryMode=(.+);$/m)?.[1];assert(expression);
 const basis={currentMiniStock:true,hueScene:false,dailyClimate:false,dailyVacuum:false,effectMode:null,dailyFan:false,oneLight:false,rulesCurrent:false,editorCase:null};
 const extra=(args,width)=>gate.additionalCurrentTemperatureHistoryMode?.(args,width)??false;
 const mode=(args,width,change={})=>!!vm.runInNewContext(expression,{...basis,...change,singletonTemperatureHistoryAdditional:extra(args,width)});
 for(const width of [320,1280])for(const args of [['--main-app','--current-mini-stock'],['--main-app','--brain-effect-switch','--current-mini-stock']]){
  const effectMode=args.length===3?'switch':null;
  assert(mode(args,width,{effectMode}),'SOURCE RED: exact current fixture opens Temperature but local module witness is disabled');
  assert.equal(extra(args,width),true);assert.equal(mode(args,width,{effectMode,currentMiniStock:false}),false);
  assert(gate.currentTemperatureHistoryOffer({...good,enabled:mode(args,width,{effectMode})}));
  for(const denial of [{sameFrame:false},{ownerCurrent:false},{cardCurrent:false},{count:1},{method:'POST'},{method:'HEAD'},{stage:'stock-main-rules'},{path:'api/history'},{path:expectedPath+'?other'},{hasBody:true},{redirected:true}])
   assert.equal(gate.currentTemperatureHistoryOffer({...good,enabled:mode(args,width,{effectMode}),...denial}),null);
 }
 const malformed=[
  [],['--current-mini-stock'],['--main-app'],['--main-app','--brain-effect-switch'],
  ['--current-mini-stock','--main-app'],['--main-app','--current-mini-stock','--brain-effect-switch'],
  ['--main-app','--current-mini-stock','--foreign'],['--main-app','--brain-effect-switch','--current-mini-stock','--foreign'],
  ['--main-app','--brain-effect-switch','--brain-effect-switch','--current-mini-stock'],
  ['--main-app','--current-mini-stock','--current-mini-stock'],
  ['--main-app','--direct-role-revocation','--current-mini-stock'],
  ['--main-app','--daily-media-zone-pause','--current-mini-stock'],['--main-app','--daily-media-brain-play','--current-mini-stock'],
  ['--main-app','--zone-observation','--current-mini-stock'],
  ['--main-app','--direct-afterrun-compare','--current-mini-stock'],['--main-app','--brain-effect-light','--current-mini-stock']
 ];
 for(const args of malformed)for(const width of [320,1280])assert.equal(extra(args,width),false);
 for(const width of [0,319,321,1279,1281,'320',true,null,undefined,NaN])assert.equal(extra(['--main-app','--current-mini-stock'],width),false);
 assert.equal(extra(null,320),false);assert.equal(extra('--main-app --current-mini-stock',1280),false);
 assert(source.includes('const singletonTemperatureHistoryAdditional=additionalCurrentTemperatureHistoryMode(process.argv.slice(2),width);'));
 // The already approved light-effect witness is unchanged; neither role nor media
 // enters the additional path or gains any extra query or service permission.
 assert(mode(['--main-app','--brain-effect-light','--current-mini-stock'],320,{effectMode:'light'}));
 assert(!mode(['--main-app','--direct-role-revocation','--current-mini-stock'],320,{roleRevocation:true}));
 assert(!mode(['--main-app','--daily-media-brain-play','--current-mini-stock'],1280,{dailyMedia:true}));
});

test('two exact stock label Settings modes at 1280 reuse only the existing selected Temperature local-module witness',()=>{
 const expression=source.match(/^const singletonTemperatureHistoryMode=(.+);$/m)?.[1];assert(expression);
 const basis={currentMiniStock:true,hueScene:false,dailyClimate:false,dailyVacuum:false,effectMode:null,dailyFan:false,oneLight:false,rulesCurrent:false,editorCase:null};
 const extra=(args,width)=>gate.additionalCurrentTemperatureHistoryMode?.(args,width)??false;
 const mode=(args,width,change={})=>!!vm.runInNewContext(expression,{...basis,...change,singletonTemperatureHistoryAdditional:extra(args,width)});
 for(const label of ['--zone-label-original','--zone-label-save']){
  const args=['--main-app',label,'--current-mini-stock'];
  assert(mode(args,1280,{zoneLabelMode:label}),'SOURCE RED: exact stock label fixture opens Temperature but local module witness is disabled');
  assert.equal(extra(args,1280),true);
  assert(!mode(args,320,{zoneLabelMode:label}));
  assert(!mode(args,1280,{zoneLabelMode:label,currentMiniStock:false}));
  assert(gate.currentTemperatureHistoryOffer({...good,enabled:mode(args,1280,{zoneLabelMode:label})}));
  for(const denial of [{sameFrame:false},{ownerCurrent:false},{cardCurrent:false},{count:1},{count:2},{method:'POST'},{method:'HEAD'},{stage:'stock-main-zone-label-settings'},{stage:'stock-main-zone-label-save'},{path:'api/history'},{path:'assets/app-panel/zone-v27.js'},{path:expectedPath+'?other'},{hasBody:true},{redirected:true}])
   assert.equal(gate.currentTemperatureHistoryOffer({...good,enabled:mode(args,1280,{zoneLabelMode:label}),...denial}),null);
  for(const wrong of [
   [],[label,'--current-mini-stock'],['--main-app',label],['--main-app','--current-mini-stock',label],
   [label,'--main-app','--current-mini-stock'],['--main-app',label,'--current-mini-stock','--foreign'],
   ['--main-app',label,label,'--current-mini-stock'],['--main-app',label,'--current-mini-stock','--current-mini-stock'],
   ['--main-app',label==='--zone-label-original'?'--zone-label-save':'--zone-label-original',label,'--current-mini-stock'],
   ['--main-app','--zone-label-foreign','--current-mini-stock'],['--main-app','--zone-label','--current-mini-stock'],
   ['--main-app','--direct-role-revocation','--current-mini-stock'],['--main-app','--zone-observation','--current-mini-stock']
  ])assert.equal(extra(wrong,1280),false);
  for(const unsupported of [320,0,1279,1281,'1280',true,null,undefined,NaN])assert.equal(extra(args,unsupported),false);
 }
 // The actual opt-in/width check, local selected-card step, strict existing
 // registry write accounting and no Recorder click remain in the real driver.
 assert(source.includes("const zoneLabelModes=Object.freeze(['--zone-label-original','--zone-label-save']);"));
 assert(source.includes('if(zoneLabelMode)assert(mainApp&&!oneLight&&!rulesScenes&&!brainMode&&!m5&&width===1280);'));
 assert(source.includes('if(singletonTemperatureHistoryMode&&id===data.temperature){'));
 assert(source.includes('assert(!writes.length&&!custom.length); // The Recorder invitation was never clicked.'));
 const audit=source.match(/assert\.deepEqual\(\[denied,writes,custom,customResults\],\[\[\],(zoneLabelSave\?\['config\/entity_registry\/update'\]:actionService\|\|hueScene\?\['call_service'\]:\[\]),\[\],\[\]\]\);/)?.[1];assert(audit);
 for(const [zoneLabelSave,actionService,hueScene,expected] of [[true,false,false,['config/entity_registry/update']],[false,true,false,['call_service']],[false,false,true,['call_service']],[false,false,false,[]]])
  assert.deepEqual(JSON.parse(JSON.stringify(vm.runInNewContext(audit,{zoneLabelSave,actionService,hueScene}))),expected);
 assert(source.includes("labelWrite=r.id;kind='save';"));
});

test('current label Original and Save navigate the one genuine closed Zonen-Editor branch before the unchanged stock Original',async()=>{
 const begin=source.indexOf('async function openCurrentZoneLabelEditorBranch('),end=source.indexOf('function houseMixedOrderWitness(',begin);
 assert(begin>=0&&end>begin,'SOURCE RED: the exact editor link is inside a closed details, not the opened Habitus-Zonen branch');
 const open=vm.runInNewContext(source.slice(begin,end)+';openCurrentZoneLabelEditorBranch',{assert});
 // Inert DOM/locator event model only; actual WebKit remains independently required.
 function scenario(fault){
  let listener=null,disposed=false,stopped=false,clicks=0,checks=0,linkWaits=0;
  const doc={querySelector:q=>q==='#ps-sidebar #ps-main-navigation'?nav:null},nav={isConnected:true,ownerDocument:doc};
  const linkNode={isConnected:true,ownerDocument:doc,textContent:'Geräte und Labels verwalten',matches:q=>q==='a[href="#ps-native-editor"]'};
  const details={isConnected:true,ownerDocument:doc,parentElement:nav,open:false,classList:{contains:x=>x==='ps-sidebar-zone-editor'},
   children:[],querySelector:q=>q===':scope > summary'?summaryNode:null,querySelectorAll:q=>q===':scope > a[href="#ps-native-editor"]'?[linkNode]:[]};
  const summaryNode={isConnected:true,ownerDocument:doc,parentElement:details,textContent:'Zonen-Editor',matches:()=>false,getClientRects:()=>[{}],
   addEventListener:(type,fn,capture)=>{assert(type==='click'&&capture===true&&!listener);listener=fn;},
   removeEventListener:(type,fn,capture)=>{assert(type==='click'&&capture===true&&listener===fn);listener=null;stopped=true;}};
  linkNode.parentElement=details;details.children=[summaryNode,linkNode];
  const branch={count:async()=>fault==='duplicate-branch'?2:1},summary={count:async()=>1,innerText:async()=>summaryNode.textContent,waitFor:async()=>{},
   evaluateHandle:async fn=>{const g=fn(summaryNode);return {evaluate:async cb=>cb(g),dispose:async()=>{disposed=true;},g};}};
  const link={count:async()=>1,isVisible:async()=>details.open,innerText:async()=>linkNode.textContent,
   waitFor:async({state})=>{assert.equal(state,'visible');assert(details.open,'closed link would time out');linkWaits++;},
   evaluate:async(fn,witness)=>fn(fault==='replace-link'?{...linkNode}:linkNode,witness.g)};
  const current=async()=>{checks++;if(fault==='before-owner'&&checks===1||fault==='after-owner'&&checks===2)throw Error('retired owner/route/ledger');};
  const operate=async target=>{assert.equal(target,summary);clicks++;if(fault==='reparent-summary')summaryNode.parentElement=nav;
   listener({isTrusted:fault!=='untrusted',type:'click',button:0,currentTarget:summaryNode,defaultPrevented:false,composedPath:()=>[summaryNode,details,nav]});
   if(fault!=='no-open')details.open=true;};
  return {args:{branch,summary,link,operate,current},state:()=>({disposed,stopped,clicks,checks,linkWaits,open:details.open})};
 }
 const good=scenario(null);await open(good.args);assert.deepEqual(good.state(),{disposed:true,stopped:true,clicks:1,checks:2,linkWaits:1,open:true});
 for(const fault of ['duplicate-branch','before-owner','after-owner','reparent-summary','untrusted','no-open','replace-link']){
  const model=scenario(fault);await assert.rejects(open(model.args));assert(model.state().clicks<=1);
  if(fault!=='duplicate-branch')assert(model.state().disposed&&model.state().stopped);
 }
 const from=source.indexOf('   if(zoneLabelMode){\n    const modal='),to=source.indexOf("     stage='stock-main-zone-label-editor';await operate(editorLink);",from);
 const routeBlock=source.slice(from,to);
 for(const literal of [
  "const editorBranch=sidebar.locator('#ps-main-navigation > details.ps-sidebar-zone-editor');",
  "const editorSummary=editorBranch.locator(':scope > summary'),editorLink=editorBranch.locator(':scope > a[href=\"#ps-native-editor\"]');",
  'await openCurrentZoneLabelEditorBranch({branch:editorBranch,summary:editorSummary,link:editorLink,operate,current:async()=>{',
  'appFrame===editorFrame&&await currentOwner()&&await physical(editorFrame)&&proofReady()&&proofNumber===1',
  'assert.deepEqual(await route(),beforeRoute);assert.deepEqual(readLedger(),beforeLedger);',
  "assert(labelPhase==='app'&&!labelOps.size&&!labelResults.size&&labelWrite===null&&!serviceID&&!contextID&&!readID);"
 ])assert(routeBlock.includes(literal),literal);
 assert.equal((source.match(/await openCurrentZoneLabelEditorBranch\(/g)||[]).length,1);
});
