'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {test}=require('node:test'),assert=require('node:assert/strict');
const src=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone_scene_capture_view.js'),'utf8');
const {sceneDraftRows,sceneDraftState,compareSceneDraft}=vm.runInNewContext(src.replaceAll('export function','function')+'\n;({sceneDraftRows,sceneDraftState,compareSceneDraft})',{});
const a='light.a',b='light.b',plain=v=>JSON.parse(JSON.stringify(v));
test('draft accepts exact verified light rows and explicit brightness, no group/capability guesses',()=>{
 const rows=[{entity:a,name:'Licht A',state:{state:'off'}},{entity:b,name:'Licht B',state:{state:'on',brightness:89,color_mode:'brightness'}}];
 const live={[a]:{entity_id:a,state:'off',attributes:{supported_color_modes:['brightness']}}};
 const before=JSON.stringify(rows);
 const draft=sceneDraftRows(rows,live);
 assert.deepEqual(plain(draft.map(row=>[row.entity,row.current,row.target,row.canDim])),[[a,{state:'off'},{state:'off'},true],[b,{state:'on',brightness:89},{state:'on',brightness:89},true]]);
 assert.equal(sceneDraftRows(rows,{} )[0].canDim,false);
 assert.equal(sceneDraftRows(rows,{[a]:{...live[a],attributes:{...live[a].attributes,entity_id:['light.foreign']}}})[0].canDim,false);
 assert.equal(sceneDraftRows(rows,{[a]:{...live[a],attributes:{...live[a].attributes,restored:true}}})[0].canDim,false);
 assert.equal(sceneDraftRows([...rows,rows[0]],live),null);
 assert.equal(sceneDraftRows([...rows,{entity:'switch.foreign',name:'Fremd',state:{state:'on'}}],live),null);
 assert.equal(sceneDraftState({state:'off',brightness:90}),null);
 assert.equal(sceneDraftState({state:'on',brightness:256}),null);
 assert.equal(JSON.stringify(rows),before);
});
test('copy is a local state/dim-only draft of an exact known current and target; dry differences never infer missing values',()=>{
 const original=[{entity:a,name:'Licht',status:'changed',current:{state:'off'},target:{state:'on',brightness:120,color_mode:'brightness'}}];
 const rows=sceneDraftRows(original,{},true);
 assert.deepEqual(plain(rows[0].target),{state:'on',brightness:120});
 rows[0].target.brightness=200;
 assert.equal(original[0].target.brightness,120);
 assert.equal(sceneDraftRows([{...original[0],current:null}],{},true),null);
 assert.equal(sceneDraftRows([{...original[0],target:{}}],{},true),null);
 assert.equal(compareSceneDraft({state:'off'},{state:'on',brightness:120}),'changed');
 assert.equal(compareSceneDraft({state:'on',brightness:120},{state:'on',brightness:120}),'unchanged');
 assert.equal(compareSceneDraft({state:'on'},{state:'on',brightness:120}),'unknown');
 assert.equal(compareSceneDraft({state:'on',brightness:80},{state:'on'}),'unchanged');
 assert.equal(compareSceneDraft(null,{state:'off'}),'unknown');
});

function captureFixture(draw,rows,managed){
 const doc={createElement(tag){return {tag,attrs:{},style:{},children:[],events:{},
  append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes},
  addEventListener(type,handler){this.events[type]=handler},setAttribute(k,v){this.attrs[k]=v}}}};
 const host=doc.createElement('section'),changes=[];host.ownerDocument=doc;
 draw(host,{rows},managed?{selectionChanged:value=>changes.push(plain(value))}:{});
 const form=host.children.find(n=>n.tag==='fieldset');
 const output=host.children.find(n=>n.tag==='details').children.find(n=>n.tag==='textarea');
 const labels=form.children.filter(n=>n.tag==='p').map(n=>n.children[0]);
 const inputs=labels.map(label=>label.children[0]);
 const captions=labels.map((label,i)=>{
  assert.equal(label.tag,'label');assert.equal(inputs[i].type,'checkbox');
  assert.equal(inputs[i].checked,true);
  const caption=label.children.slice(1).join('').trim();
  // An enclosing label supplies the checkbox name unless explicitly overridden.
  assert.equal(inputs[i].attrs['aria-label']??caption,caption);
  assert.equal(inputs[i].attrs['aria-labelledby'],undefined);
  return caption;
 });
 return {labels,captions,changes,exported:()=>JSON.parse(output.value),
  uncheck(i){inputs[i].checked=false;form.events.change()}};
}

for(const file of ['custom_components/pilotsuite_single_action/zone_scene_capture_view.js',
 'pilotsuite/pilotsuite/web/app-panel/zone-scene-capture-v1.js','pilotsuite/pilotsuite/web/app-panel/zone_scene_capture_view.js']){
 const source=fs.readFileSync(path.join(__dirname,'../..',file),'utf8');
 const draw=vm.runInNewContext(source.replaceAll('export function','function')+'\n;drawZoneSceneCapture',{});
 const light=(entity,name,state={state:'off'})=>({entity,name,state});
 for(const managed of [false,true])test(file+' snapshot names and original selection in '+(managed?'managed':'export')+' mode',()=>{
  const dim={state:'on',brightness:89,color_mode:'brightness'};
  const rows=[light(a,'Decke'),light(b,'Decke'),light('light.tisch','Tisch',dim),
   light(a,'Tisch'),light('switch.foreign','Tisch'),light('light.stale','Tisch',{state:'unknown'})];
  const before=JSON.stringify(rows),ui=captureFixture(draw,rows,managed);
  assert.deepEqual(ui.exported(),{name:'Lichtszene',entities:{[a]:{state:'off'},[b]:{state:'off'},'light.tisch':dim}});
  ui.uncheck(1);
  assert.deepEqual(ui.exported(),{name:'Lichtszene',entities:{[a]:{state:'off'},'light.tisch':dim}});
  assert.deepEqual(ui.changes,managed?[{name:'Lichtszene',selected:[a,b,'light.tisch']},
   {name:'Lichtszene',selected:[a,'light.tisch']}]:[]);
  assert.equal(JSON.stringify(rows),before);
  assert.deepEqual(ui.captions,['Decke (light.a) · Aus','Decke (light.b) · Aus','Tisch · Ein · 35 %']);
 });
 test(file+' snapshot uses Brain name equivalence and wraps full IDs only for admitted collisions',()=>{
  const id='light.'+'x'.repeat(128);
  const rows=[light(id,'Büro Nord'),light(b,'Bu\u0308ro   Nord',{state:'on'}),light(a,'Süd')];
  while(rows.length<128)rows.push(rows[2]);
  rows.push(light('light.beyond_limit','Süd'));
  const ui=captureFixture(draw,rows,false);
  assert.deepEqual(ui.captions.map(s=>s.normalize('NFC').replace(/\s+/gu,' ')),
   ['Büro Nord ('+id+') · Aus','Büro Nord (light.b) · Ein','Süd · Aus']);
  for(const label of ui.labels.slice(0,2))assert.equal(label.style.overflowWrap,'anywhere');
  assert.deepEqual(Object.keys(ui.exported().entities),[id,b,a]);
 });
}
