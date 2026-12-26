'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
class Node{
 constructor(tag,classes='',text=''){Object.assign(this,{tag,classes,textContent:text,children:[],dataset:{},attrs:{},parent:null,open:false,hidden:false,disabled:false});}
 get isConnected(){return this.tag==='host'||!!this.parent?.isConnected;}
 append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
 replaceChildren(...nodes){for(const node of this.children)node.parent=null;this.children=[];this.append(...nodes);}
 setAttribute(k,v){this.attrs[k]=v;}
 querySelectorAll(selector){const all=walk(this).slice(1);if(selector==='[data-brain-inventory-entity]')return all.filter(n=>n.dataset.brainInventoryEntity);throw Error('unexpected '+selector);}
 querySelector(selector){if(selector==='button:not([disabled])')return walk(this).slice(1).find(n=>n.tag==='button'&&!n.disabled)??null;throw Error('unexpected '+selector);}
 focus(opts){this.focused=opts;}
 scrollIntoView(opts){this.scrolled=opts;}
}
const walk=node=>[node,...node.children.flatMap(walk)],rows=node=>walk(node).filter(row=>row.dataset.brainInventoryEntity),files=['../../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/web/app-panel/brain-v7.js'];
for(const file of files){
 const source=fs.readFileSync(path.resolve(__dirname,file),'utf8'),start=source.indexOf('  function inventoryNameCollisions(rows){'),end=source.indexOf('  // The backend verifies the loaded Timer',start),nameStart=source.indexOf('  const inventoryName=id=>'),nameEnd=source.indexOf('\n',nameStart),locateStart=source.indexOf('  function locateSearchResult(target){'),locateEnd=source.indexOf('  function refreshSearch(',locateStart);assert([start,end,nameStart,nameEnd,locateStart,locateEnd].every(n=>n>=0));
 const groupsStart=source.indexOf('const BRAIN_COVERAGE_GROUPS='),groupsEnd=source.indexOf('const BRAIN_COVERAGE_SCHEMA=',groupsStart),categoryStart=source.indexOf('const coverageGroup='),categoryEnd=source.indexOf('const coverageCompare=',categoryStart);
 assert([groupsStart,groupsEnd,categoryStart,categoryEnd].every(n=>n>=0));
 const build=({dense=false,buttonId=null,allowed=true,entities=null,devicePartial=false}={})=>{
  const ids=entities??Array.from({length:145},(_,i)=>'sensor.fixture_'+String(i).padStart(3,'0')),controls=new Node('host'),scopedConcrete=new Set(ids),scopedNames=new Map(ids.map(id=>[id,id])),scopedStandaloneInventory=new Map(),inventoryCoverage={deviceScopeIncomplete:devicePartial},inventoryIds=()=>new Set(scopedConcrete),rules=[],sensors=[],zone={key:'binary_sensor.fixture'},inventoryValues=new Map(),elem=(...args)=>new Node(...args),button=(slot,text,onclick)=>{const node=elem('button','',text);slot.append(node);node.onclick=onclick;return node;};
  const coverage=dense?{groups:[{ids}],loadedRuleIds:[]}:null,searchSelection={hidden:true,textContent:''},searchInput={value:'fixture'},calls={read:0,action:0,map:0,draw:0},candidate=id=>({zone:zone.key,zoneName:'Fixture',kind:'entity',id,label:id});
  const context={controls,scopedConcrete,scopedNames,scopedStandaloneInventory,inventoryCoverage,inventoryIds,rules,sensors,lights:[],zone,inventoryValues,elem,button,coverage,whole:false,memberName:id=>id,selected:null,selectedDevice:null,selectedSensor:null,denseScopeCurrent:()=>allowed,selectionScopeCurrent:anchor=>allowed&&anchor===zone.key,onSensorDetail:null,onOriginalEntity:()=>calls.action++,canEntityDetails:id=>id===buttonId,onEntityDetails:()=>calls.action++,canOpenOriginalEntity:()=>false,latestStates:null,embedded:false,view:new Node('host'),denseMode:null,scene:null,searchGeneration:0,searchInput,searchSelection,refreshSearch:()=>{},cancelSearchFlight:()=>{},clearSearchSelection:()=>{},drawLevel:()=>calls.draw++,showZone:()=>calls.read++,onDrill:()=>calls.read++,currentSearchCandidates:()=>ids.map(candidate),scopedDevices:[],scopedSearchRuleBindings:[],regions:{querySelectorAll:()=>[]},stage:{hidden:false},focusMapOrList:()=>calls.map++};
  // The old product returns no focus callback and falls through to the generic map message.
  vm.createContext(context);vm.runInContext(`${source.slice(groupsStart,groupsEnd)}\n${source.slice(categoryStart,categoryEnd)}\n${source.slice(nameStart,nameEnd)}\n${source.slice(start,end)}\n${source.slice(locateStart,locateEnd)}\nvar focusInventorySearch=mountCompleteInventory(whole,coverage);`,context);
  return {ids,controls,context,calls,searchSelection,locate:id=>vm.runInContext('locateSearchResult(target)',Object.assign(context,{target:candidate(id)})),setAllowed:value=>{allowed=value;}};
 };
 test(file+' deliberate topic shortcut goes to exact existing inventory page and heading, not entity action or camera',()=>{
  const entities=[...Array.from({length:145},(_,i)=>'sensor.fixture_'+String(i).padStart(3,'0')),'media_player.fixture','remote.fixture','climate.fixture'];
  for(const dense of [false,true]){
   const b=build({dense,entities}),topic=key=>walk(b.controls).find(row=>row.dataset.brainInventoryTopic===key),group=key=>walk(b.controls).find(row=>row.dataset.brainInventoryGroup===key),media=topic('media');
   assert(media?.isConnected);assert.equal(media.textContent,'Medien: 2');assert.equal(topic('sensors').textContent,'Sensoren: 145');assert.equal(topic('climate').textContent,'Klima: 1');assert.equal(topic('cameras'),undefined);assert.equal(rows(b.controls).length,128);assert.equal(group('media'),undefined);
   media.onclick({isTrusted:true});assert.equal(rows(b.controls).length,20);const heading=group('media').children[0];assert.equal(heading.textContent,'Medien');assert.equal(heading.tabIndex,-1);assert.deepEqual(JSON.parse(JSON.stringify(heading.focused)),{preventScroll:true});assert.deepEqual(JSON.parse(JSON.stringify(heading.scrolled)),{block:'nearest'});assert.deepEqual(rows(group('media')).map(row=>row.dataset.brainInventoryEntity),['media_player.fixture','remote.fixture']);
   topic('sensors').onclick({isTrusted:true});assert.equal(rows(b.controls).length,128);assert.equal(group('media'),undefined);assert(group('sensors').children[0].focused);
   b.setAllowed(false);media.onclick({isTrusted:true});assert.equal(rows(b.controls).length,128);assert.equal(group('media'),undefined);
   b.setAllowed(true);b.controls.replaceChildren();media.onclick({isTrusted:true});assert.equal(rows(b.controls).length,0);assert.deepEqual(b.calls,{read:0,action:0,map:0,draw:0});
  }
 });
 test(file+' ordinary and Mini device-scope incompleteness discloses only actual admitted rows, even empty; dense existing note unchanged',()=>{
  const note=b=>walk(b.controls).filter(row=>row.classes==='brain-inventory-coverage'&&row.textContent.includes('Gerätezuordnung'));
  const complete=build({entities:['light.a']});assert.equal(note(complete).length,0);assert.equal(rows(complete.controls).length,1);
  const partial=build({entities:['light.a'],devicePartial:true});assert.equal(note(partial).length,1);assert.equal(rows(partial.controls).length,1);assert.match(note(partial)[0].textContent,/möglicherweise unvollständig/);
  const empty=build({entities:[],devicePartial:true});assert.equal(note(empty).length,1);assert.equal(rows(empty.controls).length,0);assert(walk(empty.controls).some(row=>row.textContent==='Keine bestätigten Entitäten.'));assert(!walk(empty.controls).some(row=>row.textContent.includes('1–0')));assert(!walk(empty.controls).some(row=>row.dataset.brainInventoryTopic));
  const dense=build({entities:['light.a'],dense:true,devicePartial:true});assert.equal(note(dense).length,0);assert.equal(rows(dense.controls).length,1);for(const b of [complete,partial,empty,dense])assert.deepEqual(b.calls,{read:0,action:0,map:0,draw:0});
 });
 test(file+' actual complete inventory shares explicit topic labels and does not bury admitted domains in Other',()=>{
  const entities=['sensor.x','light.x','input_boolean.x','media_player.x','remote.x','climate.x','fan.x','vacuum.x','camera.x','cover.x','scene.x','script.x','unknown.x'];
  const b=build({entities}),groups=walk(b.controls).filter(row=>row.dataset.brainInventoryGroup);
  assert.deepEqual(groups.map(row=>[row.dataset.brainInventoryGroup,row.children[0].textContent,rows(row).map(n=>n.dataset.brainInventoryEntity)]),[
   ['sensors','Sensoren',['sensor.x']],['lights','Leuchten und Schalter',['light.x']],['helpers','Helfer',['input_boolean.x']],
   ['media','Medien',['media_player.x','remote.x']],['climate','Klima',['climate.x']],['ventilation','Lüftung',['fan.x']],['cleaning','Reinigung',['vacuum.x']],
   ['cameras','Kameras',['camera.x']],['covers','Beschattung',['cover.x']],['scenes','Szenen',['scene.x']],['services','Dienste und Skripte',['script.x']],['other','Weitere Entitäten',['unknown.x']],
  ]);
  assert.equal(rows(b.controls).length,entities.length);assert.equal(new Set(rows(b.controls).map(n=>n.dataset.brainInventoryEntity)).size,entities.length);
  const counts=walk(b.controls).find(n=>n.classes==='brain-inventory-counts');assert(counts.textContent.includes('Medien: 2'));assert(!counts.textContent.includes('Automationen: 0'));assert.equal(b.calls.read+b.calls.action,0);
 });
 test(file+' off-map admitted exact search focuses inventory on existing/current later page without activation',()=>{
  for(const dense of [false,true])for(const active of [false,true]){
   const id='sensor.fixture_144',f=build({dense,buttonId:active?id:null});assert.equal(rows(f.controls).length,128);f.locate(id);assert.equal(rows(f.controls).length,17);const exact=rows(f.controls).filter(row=>row.dataset.brainInventoryEntity===id);assert.equal(exact.length,1);const focused=active?exact[0].querySelector('button:not([disabled])'):exact[0];assert.deepEqual(JSON.parse(JSON.stringify(focused.focused)),{preventScroll:true});assert.deepEqual(JSON.parse(JSON.stringify(focused.scrolled)),{block:'nearest'});if(!active)assert.equal(focused.tabIndex,-1);assert.equal(f.searchSelection.textContent,id+' · in der Entitätenliste gefunden.');assert.equal(f.searchSelection.hidden,false);assert.deepEqual(f.calls,{read:0,action:0,map:0,draw:1});
   f.locate('sensor.fixture_001');assert.equal(rows(f.controls).length,128);assert(rows(f.controls).find(row=>row.dataset.brainInventoryEntity==='sensor.fixture_001').focused);assert.deepEqual(f.calls,{read:0,action:0,map:0,draw:2});
  }
 });
 test(file+' unknown, revoked, changed zone and detached inventory never focus or page',()=>{
  for(const mode of ['foreign','revoked','changed','detached','selected']){
   const f=build(),id='sensor.fixture_144';if(mode==='revoked')f.setAllowed(false);if(mode==='changed')f.context.zone={key:'binary_sensor.other'};if(mode==='detached')f.controls.replaceChildren();if(mode==='selected')f.context.selectedDevice={id:'other'};
   const callback=f.context.focusInventorySearch;assert.equal(typeof callback,'function');assert.equal(callback(mode==='foreign'?'sensor.foreign':id),false);assert.equal(rows(f.controls).length,mode==='detached'?0:128);assert(!walk(f.controls).some(row=>row.focused));assert.equal(f.calls.read,0);assert.equal(f.calls.action,0);
  }
 });
}
