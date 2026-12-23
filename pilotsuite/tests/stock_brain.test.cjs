const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/stock-brain.js'),'utf8');
const inventory=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/stock-habitus-inventory.js'),'utf8');
const helper=inventory.match(/export function zoneNavigationName\(name\)\{[^\n]*\n[^\n]+\n\}/)[0];
const lib=import('data:text/javascript;base64,'+Buffer.from(helper+'\n'+src.replace(/^import .*;$/gm,'')).toString('base64'));
test('stock map caps visible markers, preserves full scope list and projects no causal edges',async()=>{
 const {stockBrainNodes}=await lib;
 const zones=Array.from({length:35},(_,i)=>({id:'binary_sensor.zone_'+i,name:i===0?'Zone 0\u00a0ZONENPRÄSENZ\u00a0':'Zone '+i,presence:'on',
  members:Array.from({length:36},(_,j)=>({id:'light.member_'+i+'_'+j,name:'Licht '+j,state:'off',private:'excluded'}))}));
 const root=stockBrainNodes(zones);
 assert.equal(root.markers.length,30);
 assert.equal(root.all.length,35);
 assert.equal(root.all[0].name,'Zone 0');
 assert.equal(root.all[0].id,'binary_sensor.zone_0');
 assert.equal(zones[0].name,'Zone 0\u00a0ZONENPRÄSENZ\u00a0');
 const zone=stockBrainNodes(zones,'binary_sensor.zone_34');
 assert.equal(zone.markers.length,30);
 assert.equal(zone.all.length,36);
 assert.ok(zone.all.every(row=>row.id.startsWith('light.member_34_')));
 assert.doesNotMatch(JSON.stringify(zone),/private|edge|cause/);
 assert.equal(stockBrainNodes(zones,'binary_sensor.invalid').scope,'missing');
});
