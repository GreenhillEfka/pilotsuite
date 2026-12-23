'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {test}=require('node:test'),assert=require('node:assert/strict');
const src=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/native_brain.js'),'utf8');
const {brainSearchKey,brainSearchCandidates,brainOverviewSearchCandidates,brainStockSearchCandidates,resolveBrainSearch,brainScopedSceneRows,brainSearchRuleBindings}=vm.runInNewContext(src.replace(/^import .*\n/,'').replaceAll('export function','function')+'\n;({brainSearchKey,brainSearchCandidates,brainOverviewSearchCandidates,brainStockSearchCandidates,resolveBrainSearch,brainScopedSceneRows,brainSearchRuleBindings})',{});
const office='binary_sensor.office',bath='binary_sensor.bath',outside='binary_sensor.outside',foreign='binary_sensor.foreign';
const zones=[{anchor:office,name:'Arbeitszimmer'},{anchor:bath,name:'Bäder'},{anchor:outside,name:'Außenbereich'}];
const scope={anchor:office,rules:[{entity:'automation.office_light',name:'Licht bei Präsenz',targets:['light.unassigned']}],
 members:[{entity:'light.desk',name:'Schreibtischlampe'},{entity:'light.same_name',name:'Lampe'}],
 sensors:[{entity:'sensor.temp',name:'Temperatur'}],players:['media_player.move'],cameras:['camera.door'],
 devices:[{id:'dev-1',name:'Steckdose',entities:['switch.plug','sensor.watts']}],
 entityNames:[{entity:'switch.plug',name:'Steckdose Relais'},{entity:'sensor.watts',name:'Leistung'},
  {entity:'media_player.move',name:'Sonos Move'},{entity:'camera.door',name:'Türkamera'},
  {entity:'camera.foreign',name:'Fremdkamera'},{entity:'sensor.foreign',name:'Fremdsensor'},
  {entity:'light.unassigned',name:'Fremdlicht'}]};
const other={anchor:bath,members:[{entity:'light.bath',name:'Lampe'}],
 players:['media_player.move'],entityNames:[{entity:'media_player.move',name:'Sonos Move'}]};
const ids=r=>Array.from(r.items,row=>[row.zone,row.kind,row.id]);
test('German exact and multiword search only current authorized rows, no automation target invention',()=>{
 const rows=brainSearchCandidates(zones,[scope]);
 assert.equal(brainSearchKey('AUẞENBEREICH'),'aussenbereich');
 assert.equal(resolveBrainSearch(rows,'').total,0);
 assert.deepEqual(ids(resolveBrainSearch(rows,'aussenbereich')),[[outside,'zone',outside]]);
 assert.deepEqual(ids(resolveBrainSearch(rows,'sensor.temp')),[[office,'entity','sensor.temp']]);
 assert.deepEqual(ids(resolveBrainSearch(rows,'präsenz licht')),[[office,'rule','automation.office_light']]);
 assert.deepEqual(ids(resolveBrainSearch(rows,'steckdose relais')),[[office,'entity','switch.plug']]);
 assert.deepEqual(ids(resolveBrainSearch(rows,'arbeitszimmer sonos')),[[office,'entity','media_player.move']]);
 assert.deepEqual(ids(resolveBrainSearch(rows,'turkamera')),[[office,'entity','camera.door']]);
 for(const query of ['fremd','unassigned','foreign'])assert.equal(resolveBrainSearch(rows,query).total,0);
 assert.deepEqual(ids(resolveBrainSearch(brainSearchCandidates(zones,[]),'temperatur')),[]);
});
test('equal names and real multi-zone memberships stay distinct, deterministic across input reorder',()=>{
 const a=brainSearchCandidates(zones,[scope,other]),b=brainSearchCandidates([...zones].reverse(),[other,scope]);
 const move=resolveBrainSearch(a,'sonos move');
 assert.equal(move.total,2);assert.deepEqual(ids(move),[[office,'entity','media_player.move'],[bath,'entity','media_player.move']]);
 const lamps=resolveBrainSearch(a,'lampe');
 assert.deepEqual(ids(lamps).slice(0,2),[[office,'entity','light.same_name'],[bath,'entity','light.bath']]);
 assert.deepEqual(ids(lamps),ids(resolveBrainSearch(b,'lampe')));
 assert.deepEqual(ids(resolveBrainSearch(b,'bader lampe')),[[bath,'entity','light.bath']]);
});
test('duplicate projections dedupe exact identities, conflicts omitted, unmatched scopes excluded; no mutations',()=>{
 const unknown={anchor:foreign,members:[{entity:'light.foreign',name:'Fremdlicht'}]};
 const duplicate={...scope,members:[...scope.members,{entity:'light.desk',name:'Schreibtischlampe'}]};
 const original=JSON.stringify([zones,duplicate,unknown]);
 const rows=brainSearchCandidates(zones,[duplicate,unknown]);
 assert.equal(resolveBrainSearch(rows,'schreibtischlampe').total,1);
 assert.equal(resolveBrainSearch(rows,'fremdlicht').total,0);
 assert.equal(JSON.stringify([zones,duplicate,unknown]),original);
 const conflicting={...scope,members:[...scope.members,{entity:'light.desk',name:'Verwechslungsname'}]};
 assert.equal(resolveBrainSearch(brainSearchCandidates(zones,[conflicting]),'light.desk').total,0);
 assert.equal(resolveBrainSearch(brainSearchCandidates([...zones,{anchor:office,name:'Falscher Raum'}],[scope]),'arbeitszimmer').total,0);
});
test('bounded result list never picks one ambiguous winner, reports actual result count',()=>{
 const rows=brainSearchCandidates(zones,[{anchor:office,members:Array.from({length:60},(_,i)=>({entity:'light.same_'+i,name:'Testlampe'}))}]);
 const found=resolveBrainSearch(rows,'testlampe');
 assert.equal(found.total,60);assert.equal(found.items.length,32);
 assert.equal(new Set(found.items.map(row=>row.id)).size,32);
});

test('ordinary overview search exposes only bounded exact projected cards, never values or other state',()=>{
 const rows=[{anchor:office,name:'Arbeitszimmer',players:['media_player.move','light.foreign'],
  windows:['binary_sensor.window','sensor.foreign'],search_lights:[{entity:'light.desk',name:'Schreibtischlampe',state:'on'},
    {entity:'switch.foreign',name:'Fremdlicht'}],search_history:[{entity:'sensor.temp',name:'Temperatur',value:21.5}],
  states:{'light.unassigned':{name:'Fremdlicht'}}},
  {anchor:bath,name:'Bäder',players:['media_player.move']}];
 const reads=[];
 const result=brainOverviewSearchCandidates(rows,id=>{reads.push(id);return {'media_player.move':'Sonos Move','binary_sensor.window':'Fenster'}[id]||id;});
 assert.deepEqual(reads,['media_player.move','binary_sensor.window','media_player.move']);
 assert.deepEqual(ids(resolveBrainSearch(result,'sonos move')),[[office,'entity','media_player.move'],[bath,'entity','media_player.move']]);
 assert.deepEqual(ids(resolveBrainSearch(result,'fenster')),[[office,'entity','binary_sensor.window']]);
 assert.deepEqual(ids(resolveBrainSearch(result,'schreibtischlampe')),[[office,'entity','light.desk']]);
 assert.equal(resolveBrainSearch(result,'fremd').total,0);
 assert.equal(resolveBrainSearch(result,'21.5').total,0);
 assert(result.every(row=>Object.keys(row).sort().join(',')==='id,kind,label,zone,zoneName'));
});
test('stock adapter requires current direct-label inventory, retains deliberate shared memberships and drops other fields',()=>{
 const inventory={status:'current',zones:[{id:office,name:'Arbeitszimmer',members:[{id:'media_player.move',name:'Sonos Move',state:'playing',privateDetail:'never index'}]},
  {id:bath,name:'Bäder',members:[{id:'media_player.move',name:'Sonos Move'},{id:'light.bath',name:'Lampe'}]}]};
 const rows=brainStockSearchCandidates(inventory);
 assert.equal(resolveBrainSearch(rows,'sonos move').total,2);
 assert.equal(resolveBrainSearch(rows,'never index').total,0);
 assert.deepEqual(ids(resolveBrainSearch(rows,'bader lampe')),[[bath,'entity','light.bath']]);
 assert.equal(brainStockSearchCandidates({...inventory,status:'unavailable'}).length,0);
 assert.equal(brainStockSearchCandidates({status:'current',zones:[{id:office,name:'Arbeitszimmer',members:Array(2049).fill({id:'light.duplicate',name:'Test'})}]}).length,0);
});

test('German keyboard spellings support mixed terms and preserve exact identity precedence',()=>{
 const typed=brainSearchCandidates(zones,[{anchor:office,members:[{entity:'sensor.turkamera',name:'Türkamera'},
  {entity:'sensor.tuerkamera',name:'Tuerkamera'},{entity:'sensor.grusse',name:'Grüße aus Küche'}]},
  {anchor:bath,members:[{entity:'sensor.turkamera',name:'Türkamera'}]}]);
 assert.deepEqual(ids(resolveBrainSearch(typed,'sensor.tuerkamera'))[0],[office,'entity','sensor.tuerkamera']);
 assert.deepEqual(ids(resolveBrainSearch(typed,'tuerkamera')),[[office,'entity','sensor.tuerkamera'],[office,'entity','sensor.turkamera'],[bath,'entity','sensor.turkamera']]);
 assert.deepEqual(ids(resolveBrainSearch(typed,'baeder tuerkamera')),[[bath,'entity','sensor.turkamera']]);
 assert.deepEqual(ids(resolveBrainSearch(typed,'gruesse Küche')),[[office,'entity','sensor.grusse']]);
 assert.deepEqual(ids(resolveBrainSearch(typed,'gruße kueche')),[[office,'entity','sensor.grusse']]);
 assert.deepEqual(ids(resolveBrainSearch(typed,'baeder')),[[bath,'zone',bath],[bath,'entity','sensor.turkamera']]);
});

test('current scene search requires one exact workspace card, never an ambiguous dashboard view',()=>{
 const a={entity:'scene.fixture',name:'Abendstimmung',revision:'a'.repeat(64),targets:1};
 const b={entity:'scene.dashboard',name:'Original',revision:'b'.repeat(64),from_dashboard:true,view:'room-one'};
 assert.deepEqual(Array.from(brainScopedSceneRows([a,b])),[a,b]);
 assert.deepEqual(Array.from(brainScopedSceneRows([a,{...a,from_dashboard:true,view:'room-one'},b])),[b]);
 assert.deepEqual(Array.from(brainScopedSceneRows([{...a,revision:null},{...b,view:'bad/view'}])),[]);
 assert.deepEqual(Array.from(brainScopedSceneRows(Array(129).fill(a))),[]);
});

test('helper discovery is restricted to the same attested rule and exact supported step',()=>{
 const path='action/0/choose/0/sequence/0',helper='input_number.minutes',rule='automation.timer';
 const a={entity:rule,name:'Nachlaufregel',steps:[{path}]};
 const p={entity:helper,rule,kind:'afterrun_minutes',minutes:10,name:'Original',step_paths:[path]};
 assert.deepEqual(Array.from(brainSearchRuleBindings([a],[p]),row=>[row.rule,row.helper,row.path,row.kind]),[[rule,helper,path,'afterrun_minutes']]);
 assert.equal(brainSearchRuleBindings([a],[{...p,step_paths:['action/0']}]).length,0);
 assert.equal(brainSearchRuleBindings([a,a],[p]).length,0);
 assert.equal(brainSearchRuleBindings([a],[p,p]).length,0);
 const b={...a,entity:'automation.other'};
 // Keep both exact bindings internally; the chooser must not pick a rule.
 assert.equal(brainSearchRuleBindings([a,b],[p,{...p,rule:b.entity}]).length,2);
});
