'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

for(const [surface,file] of [
 ['Native','../../custom_components/pilotsuite_single_action/zone.js'],
 ['App','../pilotsuite/web/app-panel/zone-v27.js']
]){
 const text=fs.readFileSync(path.join(__dirname,file),'utf8');
 const start=text.indexOf('    const showResult=value=>{',text.indexOf('  beginSceneAftercheckFlow('));
 const end=text.indexOf('\n    const flow={clear,sync,current,',start);
 assert(start>=0&&end>start,'exact existing aftercheck renderer');
 const renderer=text.slice(start,end);
 const cases=[
  ['observed all known','observed',['reached_currently_target','reached_then_changed'],true],
  ['unknown mixed','unknown',['reached_currently_target','unknown'],true],
  ['unknown all','unknown',['unknown','unknown'],true],
  ['observed contradicts row','observed',['reached_currently_target','unknown'],false],
  ['unknown contradicts both known rows','unknown',['reached_currently_target','reached_then_changed'],false],
 ];
 for(const [name,status,values,accepted] of cases)test(surface+' '+name,()=>{
  const node=()=>({children:[],textContent:'',append(...items){this.children.push(...items);}});
  const output={children:['previous neutral status'],replaceChildren(...items){this.children=items;}};
  const scope={entity:'scene.fixture',revision:'a'.repeat(64)},id='b'.repeat(32);
  const a='light.first',b='light.second';
  const value={...scope,rows:[{entity:a,name:'Fixture first'},{entity:b,name:'Fixture second'}],
   aftercheck:{aftercheck_id:id,coverage:'original_onoff_leaves_only',status,
    rows:[{entity:a,status:values[0]},{entity:b,status:values[1]}]}};
  const show=vm.runInNewContext(renderer+'\nshowResult',{scope,id,row:{targets:2},doc:{createElement:node},output});
  assert.equal(show(value),accepted,'aggregate status must agree with exact leaf evidence');
  if(!accepted)assert.deepEqual(output.children,['previous neutral status'],'contradictory result must not mount positive evidence');
  else{
   assert.equal(output.children.length,2);
   assert.match(output.children[0].textContent,/kein Nachweis der physischen Gerätewirkung/);
   assert.equal(output.children[1].children.length,2);
   for(let i=0;i<2;i++)assert.match(output.children[1].children[i].textContent,
     values[i]==='unknown'?/Nicht belegt/:/Ziel .*beobachtet|Ziel .*erreicht/);
  }
 });
}
