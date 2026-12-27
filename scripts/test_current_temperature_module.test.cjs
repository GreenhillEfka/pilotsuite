'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),crypto=require('node:crypto');
const source=fs.readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8');
const expectedPath='assets/legacy-zone-history.js',base=source.slice(source.indexOf('const observationAssetPath='),source.indexOf('const observationExpectedPin='));
const oldAssets=vm.runInNewContext(source.slice(source.indexOf('const assets=new Set('),source.indexOf('const watches='))+';assets');
const oldMini=vm.runInNewContext(source.slice(source.indexOf('const currentMiniPinSource='),source.indexOf('// M6 read-only House overview:'))+';currentMiniModules');
const helperStart=source.indexOf('function currentTemperatureHistoryOffer('),helperEnd=source.indexOf('function currentMiniRoot(',helperStart);
const gate=helperStart<0?null:vm.runInNewContext(base+source.slice(helperStart,helperEnd)+';({currentTemperatureHistoryOffer,currentTemperatureHistoryBody,currentTemperatureRegistry})',{require});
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
 const basis={currentMiniStock:true,dailyClimate:false,dailyVacuum:false,effectMode:null,dailyFan:false,oneLight:false,rulesCurrent:false,editorCase:null};
 const positive=[{dailyClimate:true},{dailyVacuum:true},{effectMode:'light'},{dailyFan:true},{oneLight:true},{rulesCurrent:true},...Object.values(cases).map(editorCase=>({editorCase}))];
 const mode=change=>vm.runInNewContext(expression,{...basis,...change});
 for(const row of positive){
  assert.equal(!!mode(row),true,'exact intended current fixture must admit the selected Temperature module');
  assert.equal(!!mode({...row,currentMiniStock:false}),false,'historical/unstamped mode remains closed');
  const enabled=!!mode(row);assert(gate.currentTemperatureHistoryOffer({...good,enabled}));
  for(const denial of [{sameFrame:false},{ownerCurrent:false},{cardCurrent:false},{count:1},{stage:'stock-main-rules'},{path:'api/history'}])
   assert.equal(gate.currentTemperatureHistoryOffer({...good,enabled,...denial}),null);
 }
 for(const row of [{},{effectMode:'switch'},{rulesScenes:true},{houseShared:true},{observationMode:'--zone-observation'},{zoneLabelMode:'--zone-label-original'}])
  assert.equal(!!mode(row),false,'unrelated fixture mode receives no extra module permission');
});
