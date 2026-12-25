'use strict';
// Exercise the real primary zone renderer; the DOM and original factory are fixtures.
const {test}=require('node:test');
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const rooms=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/rooms.js'),'utf8'),src=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/workspace.js'),'utf8');
class N {
  constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.attrs={};this.className='';this.textContent='';this.open=false;this.classList={add:()=>{}};}
  append(...rows){this.children.push(...rows);} replaceChildren(...rows){this.children=rows;}
  setAttribute(k,v){this.attrs[k]=v;} removeAttribute(k){delete this.attrs[k];} focus(){} scrollIntoView(){}
}
const walk=n=>[n,...n.children.flatMap(walk)],cls=(n,s)=>walk(n).filter(x=>x.className.split(' ').includes(s));
const relation=(kind='native_membership')=>[{kind}];
const row=(id,extra={})=>({id,name:id,relations:relation(),area_id:'area',disabled:false,reading:{state:'on'},reading_status:'reported',native_review:true,...extra});
const ids=['light.lamp','media_player.tv','climate.heat','input_number.helper','sensor.temp','switch.part'];
const entities=[...ids.map(id=>row(id,id==='switch.part'?{relations:relation('device_part')}:{})),row('sensor.registry',{reading_status:'missing',reading:null}),row('switch.disabled',{disabled:true}),row('sensor.foreign',{relations:[{kind:'area_location'}]}),row('binary_sensor.anchor')];
const z={name:'Room',anchor_id:'binary_sensor.anchor',native_anchor_valid:true,covered_area_ids:['area'],status:'bound',area_labels:[{status:'confirmed'}],area_id:'area',physical_inventory:{status:'current',devices:[row('device-only')],entities}};
const data={source_status:'current',observed_at:'2026-01-01',items:[z]};
test('actual primary selected zone exposes exact visible original actions once; old renderer unchanged',()=>{
  const window={},document={createElement:tag=>new N(tag)};vm.runInNewContext(rooms,{window,document});const calls=[];
  const cb=(id,name)=>{calls.push([id,name]);if(id==='sensor.registry')return null;const el=new N('button');el.attrs['aria-label']='Home-Assistant-Original: '+name;return el;};
  const make=callback=>{const host=window.PilotSuiteRooms.render(data,()=>new N('a'),null,callback);cls(host,'ps-room-tile')[0].onclick();return host;};
  const direct=make(cb);assert.equal(cls(direct,'ps-room-inventory')[0].open,true,'primary inventory visible');
  assert.deepEqual(calls.map(r=>r[0]).sort(),[...ids,'sensor.registry'].sort(),'exact entity callback only');
  for(const id of ids){const n=cls(direct,'ps-room-item').find(n=>n.dataset.member===id);assert.equal(walk(n).filter(x=>x.attrs['aria-label']==='Home-Assistant-Original: '+id).length,1);assert.equal(cls(n,'ps-room-control-status').length,0);}
  assert.equal(walk(direct).filter(n=>n.attrs['aria-label']?.startsWith('Home-Assistant-Original:')).length,ids.length);
  const prior=make(null);assert.equal(cls(prior,'ps-room-inventory')[0].open,false);assert.equal(walk(prior).filter(n=>n.attrs['aria-label']?.startsWith('Home-Assistant-Original:')).length,0);
});
test('actual primary render call only provides original factory in current exact owning App',()=>{
 const line=src.match(/^\s*if\(rooms\)inventoryBody\.append\(rooms\.render\(data,habitusLink,lastRoom,.*$/m)?.[0];assert(line);
 for(const [direct,current,owner,wanted] of [[true,true,true,true],[true,true,false,false],[true,false,true,false],[false,true,true,false],[false,true,false,false]]){
  const original=()=>{},seen=[],data={source_status:current?'current':'unavailable'},habitusLink=()=>{},lastRoom='binary_sensor.anchor';
  const rooms={render(...args){seen.push(args);return {};}};const inventoryBody={append(){}};
  vm.runInNewContext(line,{rooms,inventoryBody,data,habitusLink,lastRoom,directAppOverview:direct,borrowedAppFrame:()=>owner,directOriginalButton:original});
  assert.equal(seen.length,1);assert.equal(seen[0][0],data);assert.equal(seen[0][1],habitusLink);assert.equal(seen[0][2],lastRoom);
  assert.equal(seen[0][3],wanted?original:null,'no original factory for unowned, stale or non-direct view');
 }
});
