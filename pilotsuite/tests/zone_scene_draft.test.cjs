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

function sceneDocument(){
 return {createElement(tag){return {tag,attrs:{},style:{},dataset:{},children:[],events:{},isConnected:true,
  removeAttribute(k){delete this.attrs[k]},toggleAttribute(k,on){if(on)this.attrs[k]='';else this.removeAttribute(k)},
  append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes},
  addEventListener(type,handler){this.events[type]=handler},setAttribute(k,v){this.attrs[k]=v}}}};
}
function captureFixture(draw,rows,managed){
 const doc=sceneDocument(),host=doc.createElement('section'),changes=[];host.ownerDocument=doc;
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
 const mount=vm.runInNewContext(source.replaceAll('export function','function')+'\n;mountZoneSceneDraft',{clearTimeout});
 for(const copy of [false,true])test(file+' local draft marker follows effective '+(copy?'copy':'snapshot')+' changes only',async()=>{
  const doc=sceneDocument(),host=doc.createElement('div'),calls=[];host.ownerDocument=doc;
  const target={state:'on',brightness:120},current={state:'on',brightness:89};
  const initialRows=copy?[{entity:a,name:'A',status:'changed',current,target}]:[light(a,'A',{state:'off'})];
  const liveStates={[a]:{entity_id:a,state:'off',attributes:{supported_color_modes:['brightness']}}};
  let handlers,finish;
  const forbidden=()=>assert.fail('local editing must not read or prepare');
  const save=copy?{mountStatus(_host,h){handlers=h;return {close(){}}},read:forbidden,prepare:forbidden,
   submit(){calls.push('submit');return new Promise(resolve=>{finish=resolve;});}}:null;
  mount(host,{initialRows,liveStates,copy,save,isCurrent:()=>true,readCurrent:forbidden});
  const details=host.children[0],form=details.children.find(x=>x.tag==='fieldset');
  details.open=true;
  const fields=form.children[1].children.filter(x=>x.tag==='label').map(x=>x.children[0]);
  const [include,state,set,level]=fields,reset=details.children.find(x=>x.textContent==='Entwurf zurücksetzen');
  const check=value=>assert.equal(Object.hasOwn(details.attrs,'data-ps-scene-dirty'),value);
  check(false);include.checked=false;form.events.change();check(true);
  include.checked=true;form.events.change();check(false);
  if(copy){
   level.value='119';form.events.input();check(true);level.value='120';form.events.input();check(false);
   set.checked=false;form.events.change();check(true);set.checked=true;form.events.change();check(false);
   const name=details.children.find(x=>x.tag==='label').children[0],start=name.value;
   name.value=' '+start+' ';name.events.input();check(false);
   name.value='Abend';name.events.input();check(true);
   details.open=false;details.events.toggle();check(true);details.open=true;
   reset.onclick();check(false);assert.equal(name.value,start);
   state.value='off';form.events.change();check(true);assert.deepEqual(calls,[]);
   const sent=handlers.submit({});check(true);finish({status:'storage_unconfirmed'});await sent;
   reset.onclick();check(true);assert.deepEqual(calls,['submit']);
  }else{
   state.value='on';form.events.change();check(true);
   set.checked=true;level.value='99';form.events.input();
   state.value='off';form.events.change();check(false);
   include.checked=false;form.events.change();reset.onclick();check(false);assert(include.checked);
   assert.deepEqual(calls,[]);
  }
 });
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

function directDraftFixture(){
 let live=true,readCount=0,owner=true;
 const frozen=value=>{if(value&&typeof value==='object'){for(const child of Object.values(value))frozen(child);Object.freeze(value);}return value;};
 const rows=frozen([
  {entity:'light.a',name:'Decke',state:{state:'off'}},
  {entity:'light.b',name:'Decke',state:{state:'on',color_mode:'color_temp',brightness:155,color_temp_kelvin:4100}},
  {entity:'light.omitted',name:'Nicht übernehmen',state:{state:'on',color_mode:'hs',brightness:89,hs_color:[30,65]}}
 ]);
 const capture=frozen({status:'captured-at-read',rows,scopeCurrent:()=>{readCount++;return live;}});
 const selected=(...ids)=>frozen(ids);
 const current=()=>owner;
 return {rows,capture,selected,current,frozen,reads:()=>readCount,retire:()=>{live=false;},owner:value=>{owner=value;}};
}
function directDraftDOM(){
 const doc={};
 function node(tag){
  return {tag,attrs:{},style:{},children:[],events:{},ownerDocument:doc,isConnected:true,parentNode:null,
   append(...values){for(const x of values){if(x&&typeof x==='object'){x.parentNode=this;}this.children.push(x);}},
   replaceChildren(...values){for(const x of this.children){if(x&&typeof x==='object'&&x.parentNode===this)x.parentNode=null;}this.children=[];this.append(...values);},
   addEventListener(type,handler){this.events[type]=handler;},setAttribute(k,v){this.attrs[k]=v;},
   getClientRects(){return this.isConnected&&!this.hidden?[{width:24,height:16}]:[];},
   focus(){this.focused=(this.focused??0)+1;},select(){this.selected=(this.selected??0)+1;}
  };
 }
 doc.createElement=node;
 return {doc,host:node('section'),node};
}
function directDraftUI(draw,f,view){
 const dom=directDraftDOM();dom.doc.defaultView=view;
 const api=draw(dom.host,f.capture,{directCurrent:f.current});
 const form=dom.host.children.find(n=>n.tag==='fieldset'),draft=dom.host.children.find(n=>n.tag==='details'),
  output=draft?.children.find(n=>n.tag==='textarea'),copy=draft?.children.find(n=>n.tag==='button'),
  title=draft?.children.find(n=>n.tag==='label').children[0],
  fields=form?.children.filter(n=>n.tag==='p').map(n=>n.children[0].children[0]);
 const click=overrides=>copy.onclick({isTrusted:true,type:'click',currentTarget:copy,eventPhase:2,composedPath:()=>[copy,draft,dom.host],...overrides});
 return {...dom,api,form,draft,output,copy,title,fields,click,
  choose(i,value=true){fields[i].checked=value;form.events.change();},
  open(value=true){draft.open=value;draft.events.toggle();},
  nativeCopy(){let denied=false;output.events.copy({preventDefault(){denied=true;}});return denied;}};
}
for(const file of ['custom_components/pilotsuite_single_action/zone_scene_capture_view.js',
 'pilotsuite/pilotsuite/web/app-panel/zone-scene-capture-v1.js','pilotsuite/pilotsuite/web/app-panel/zone_scene_capture_view.js']){
 const source=fs.readFileSync(path.join(__dirname,'../..',file),'utf8');
 const api=vm.runInNewContext(source.replaceAll('export function','function')+
  '\n;({prepareDirectStockSceneDraft:typeof prepareDirectStockSceneDraft==="function"?prepareDirectStockSceneDraft:null,drawZoneSceneCapture})',{});
 test(file+' direct snapshot reports tiny positive brightness without rounding to zero or changing raw YAML',()=>{
  const f=directDraftFixture(),rows=f.frozen([
   {entity:'light.low_one',name:'Roh 1',state:{state:'on',color_mode:'brightness',brightness:1}},
   {entity:'light.low_two',name:'Roh 2',state:{state:'on',color_mode:'brightness',brightness:2}},
   {entity:'light.boundary',name:'Roh 3',state:{state:'on',color_mode:'brightness',brightness:3}},
   {entity:'light.normal',name:'Normal',state:{state:'on',color_mode:'brightness',brightness:89}},
   {entity:'light.full',name:'Voll',state:{state:'on',color_mode:'brightness',brightness:255}},
   {entity:'light.off',name:'Aus',state:{state:'off'}},
   {entity:'light.simple',name:'Schalter',state:{state:'on',color_mode:'onoff'}}
  ]),before=JSON.stringify(rows);
  const capture=f.frozen({...f.capture,rows}),ui=directDraftUI(api.drawZoneSceneCapture,{...f,capture});
  const captions=ui.form.children.filter(n=>n.tag==='p').map(n=>n.children[0].children.slice(1).join('').trim());
  assert.deepEqual(captions,['Roh 1 · Ein · <1 %','Roh 2 · Ein · <1 %','Roh 3 · Ein · 1 %',
   'Normal · Ein · 35 %','Voll · Ein · 100 %','Aus · Aus','Schalter · Ein']);
  ui.open();assert.equal(ui.output.value,'');
  for(let i=0;i<rows.length;i++)ui.choose(i);
  const expected={name:'Lichtszene',entities:Object.fromEntries(rows.map(row=>[row.entity,row.state])),
   metadata:Object.fromEntries(rows.map(row=>[row.entity,{entity_only:true}]))};
  assert.deepEqual(JSON.parse(ui.output.value),expected);
  assert.equal(JSON.stringify(rows),before);
  ui.click();assert.equal(ui.output.selected,1);assert.deepEqual(JSON.parse(ui.output.value),expected);
 });
 test(file+' direct read-only draft preserves exact chosen states and entity-only flags, never an id',()=>{
  const f=directDraftFixture(),before=JSON.stringify(f.rows),make=api.prepareDirectStockSceneDraft;
  assert.equal(typeof make,'function');
  const draft=make(f.capture,f.selected(b,a),' Abend: "ruhig" ',f.current);
  assert.deepEqual(JSON.parse(draft),{name:'Abend: "ruhig"',entities:{[a]:{state:'off'},[b]:{state:'on',color_mode:'color_temp',brightness:155,color_temp_kelvin:4100}},
   metadata:{[a]:{entity_only:true},[b]:{entity_only:true}}});
  assert.equal(f.reads(),2);
  assert.deepEqual(JSON.parse(make(f.capture,f.selected('light.omitted'),'Bühne',f.current)).entities['light.omitted'],
   {state:'on',color_mode:'hs',brightness:89,hs_color:[30,65]});
  assert.equal(JSON.stringify(f.rows),before);
  f.retire();assert.equal(make(f.capture,f.selected(a),'N',f.current),null);
 });
 test(file+' direct draft rejects malformed captured rows and selection without invoking accessors or losing off',()=>{
  const f=directDraftFixture(),make=api.prepareDirectStockSceneDraft,ask=(cap=f.capture,ids=f.selected(a),name='N')=>make(cap,ids,name,f.current);
  assert.equal(typeof make,'function');
  const withRows=(rows,more={})=>f.frozen({...f.capture,rows,...more});
  const altered=(state)=>withRows([{...f.rows[0],state},f.rows[1]]);
  assert.equal(ask(withRows([f.rows[0],f.rows[0]])),null);
  for(const state of [{state:'off',brightness:1},{state:'unknown'},{state:'on',effect:'party'},
   {state:'on',color_mode:'color_temp'},{state:'on',brightness:256},{state:'on',color_mode:'hs',hs_color:[361,65]},
   {state:'on',color_mode:'rgbw',rgbw_color:[0,1,2]}, {state:'on',device_id:'x'}])assert.equal(ask(altered(state)),null);
  const sparse=[];sparse.length=2;sparse[1]=a;
  for(const picked of [f.selected(),f.selected(a,a),f.selected('switch.foreign'),f.selected('light.foreign'),Object.freeze(sparse),[a]])assert.equal(ask(f.capture,picked),null);
  assert.equal(ask(withRows(f.rows,{status:'limit-exceeded'})),null);
  assert.equal(ask(withRows(Array.from({length:129},(_,i)=>({...f.rows[0],entity:'light.x'+i})))),null);
  for(const title of ['', ' ', '\u0000bad','x'.repeat(121)])assert.equal(ask(f.capture,f.selected(a),title),null);
  let getters=0;const bad=Object.freeze(Object.defineProperty({},'state',{get(){getters++;return 'on';},enumerable:true}));
  const row=Object.freeze({...f.rows[0],state:bad}),capture=Object.freeze({...f.capture,rows:Object.freeze([row])});
  assert.equal(ask(capture),null);assert.equal(getters,0);
  const cap=Object.freeze(Object.defineProperty({status:'captured-at-read',rows:f.rows},'scopeCurrent',{get(){getters++;return f.current;},enumerable:true}));
  assert.equal(ask(cap),null);assert.equal(getters,0);
  assert.deepEqual(JSON.parse(ask()).entities,{[a]:{state:'off'}});
  const dom=directDraftDOM(),trap=new Proxy(f.rows[0],{ownKeys(){throw Error('invalid capture');}});
  const invalid=Object.freeze({...f.capture,rows:Object.freeze([trap])});
  assert.equal(api.drawZoneSceneCapture(dom.host,invalid,{directCurrent:f.current}),null);
  assert.equal(dom.host.children.length,1);
  assert.equal(api.drawZoneSceneCapture(dom.host,f.capture,{directCurrent:f.current,selectionChanged(){assert.fail('never managed');}}),null);
 });
 test(file+' direct chooser requires explicit choices and exposes manual copy only; withdrawn owner cannot revive old text',()=>{
  const f=directDraftFixture(),ui=directDraftUI(api.drawZoneSceneCapture,f);
  assert.equal(typeof ui.api?.sync,'function');assert.equal(ui.fields.length,3);assert(ui.fields.every(field=>!field.checked));
  ui.open();assert.equal(ui.output.value,'');assert.equal(ui.copy.disabled,true);
  ui.choose(0);ui.choose(1);
  assert.deepEqual(JSON.parse(ui.output.value).entities,{[a]:{state:'off'},[b]:{state:'on',color_mode:'color_temp',brightness:155,color_temp_kelvin:4100}});
  ui.choose(1,false);assert.deepEqual(JSON.parse(ui.output.value).metadata,{[a]:{entity_only:true}});
  ui.title.value='  ';ui.title.events.input();assert.equal(ui.output.value,'');ui.title.value='Abend';ui.title.events.input();
  assert.equal(JSON.parse(ui.output.value).name,'Abend');assert.equal(ui.copy.disabled,false);
  ui.click({isTrusted:false});ui.click({currentTarget:ui.title});ui.click({composedPath:()=>[ui.title]});assert.equal(ui.output.selected,undefined);
  ui.click();assert.equal(ui.output.selected,1);assert.equal(ui.output.focused,1);assert.equal(ui.nativeCopy(),false);
  ui.open(false);assert.equal(ui.output.value,'');assert.equal(ui.copy.disabled,true);ui.open(true);assert(ui.output.value);
  f.owner(false);assert.equal(ui.nativeCopy(),true);assert.equal(ui.output.value,'');assert(ui.fields.every(field=>field.disabled));
  f.owner(true);ui.api.sync();ui.click();assert.equal(ui.output.value,'');assert.equal(ui.output.selected,1);
  ui.api.destroy();assert.equal(ui.host.children.length,0);
 });
 test(file+' direct chooser denies observed physical row/textarea transplant and does not clear unrelated replacement',()=>{
  for(const move of ['row','textarea','host','focus']){
   const f=directDraftFixture(),ui=directDraftUI(api.drawZoneSceneCapture,f),foreign=ui.node('div');
   assert.equal(typeof ui.api?.sync,'function');
   ui.open();ui.choose(0);assert(ui.output.value);
   if(move==='row')foreign.append(ui.fields[1]);
   if(move==='textarea')foreign.append(ui.output);
   if(move==='host')ui.host.isConnected=false;
   if(move==='focus'){ui.output.focus=()=>{f.owner(false);};ui.click();assert.equal(ui.output.selected,undefined);}
   assert.equal(ui.nativeCopy(),true);assert.equal(ui.output.value,'');assert.equal(ui.copy.disabled,true);
   const replacement=ui.node('p');ui.host.replaceChildren(replacement);ui.api.destroy();
   assert.deepEqual(ui.host.children,[replacement]);
  }
 });

 test(file+' direct chooser owns local dirty state while collapsed; only exact reset clears it and withdrawal wins',()=>{
  const f=directDraftFixture(),ui=directDraftUI(api.drawZoneSceneCapture,f);
  const reset=ui.host.children.find(node=>node.tag==='button'&&node.textContent==='Entwurf zurücksetzen');
  const clickReset=overrides=>reset.onclick({isTrusted:true,type:'click',currentTarget:reset,eventPhase:2,composedPath:()=>[reset,ui.host],...overrides});
  assert.equal(typeof ui.api.hasUnsavedChanges,'function');assert(reset&&reset.disabled);assert.equal(ui.api.hasUnsavedChanges(),false);
  ui.title.value=' ';ui.title.events.input();assert.equal(ui.api.hasUnsavedChanges(),true);assert(!reset.disabled);
  ui.title.value='Lichtszene';ui.title.events.input();assert.equal(ui.api.hasUnsavedChanges(),false);
  ui.open();ui.choose(1);const draft=ui.output.value;assert(draft&&ui.api.hasUnsavedChanges());
  ui.open(false);assert.equal(ui.output.value,'');assert(ui.api.hasUnsavedChanges());ui.open();assert.equal(ui.output.value,draft);
  for(const event of [{isTrusted:false},{currentTarget:ui.title},{eventPhase:1},{composedPath:()=>[ui.title]}])clickReset(event);
  assert(ui.api.hasUnsavedChanges());assert.equal(ui.output.value,draft);
  clickReset();assert.equal(ui.api.hasUnsavedChanges(),false);assert(reset.disabled);assert.equal(ui.output.value,'');assert.equal(ui.title.value,'Lichtszene');assert(ui.fields.every(x=>!x.checked));
  ui.choose(1);ui.title.value='Andere Szene';ui.title.events.input();assert(ui.api.hasUnsavedChanges());
  f.owner(false);assert.equal(ui.api.hasUnsavedChanges(),false);assert(reset.disabled&&ui.fields.every(x=>!x.checked&&x.disabled));assert.equal(ui.output.value,'');assert.equal(ui.title.value,'Lichtszene');
  f.owner(true);clickReset();assert.equal(ui.api.hasUnsavedChanges(),false);assert(reset.disabled);
 });

 test(file+' direct chooser reset retires the pending local clipboard draft before grant resolves',async()=>{
  const {ui,nav,writes,status}=copyFixture();
  let finish;nav.permissions.query=()=>new Promise(resolve=>{finish=resolve;});
  const pending=ui.click();await new Promise(resolve=>setImmediate(resolve));assert.equal(typeof finish,'function');
  const reset=ui.host.children.find(node=>node.tag==='button'&&node.textContent==='Entwurf zurücksetzen');
  reset.onclick({isTrusted:true,type:'click',currentTarget:reset,eventPhase:2,composedPath:()=>[reset,ui.host]});
  assert.equal(ui.api.hasUnsavedChanges(),false);assert.equal(ui.output.value,'');
  finish({state:'granted'});await pending;
  assert.deepEqual(writes,[]);assert.doesNotMatch(status.textContent,/kopiert|manuell kopieren/);
 });

 test(file+' direct chooser reset must have positive finite physical area; hidden and zero draft stay intact',()=>{
  function run(kind){
   const f=directDraftFixture(),ui=directDraftUI(api.drawZoneSceneCapture,f);
   ui.open();ui.choose(1);const draft=ui.output.value;
   const reset=ui.host.children.find(node=>node.tag==='button'&&node.textContent==='Entwurf zurücksetzen');
   assert(reset&&!reset.disabled&&ui.api.hasUnsavedChanges()&&draft);
   reset.checkVisibility=()=>true;
   reset.getClientRects=()=>kind==='empty'?[]:kind==='zero'?[{width:0,height:0}]:
    kind==='width-zero'?[{width:0,height:30}]:kind==='height-zero'?[{width:20,height:0}]:
    kind==='nonfinite'?[{width:Infinity,height:30}]:[{width:20,height:30}];
   if(kind==='hidden')reset.hidden=true;
   if(kind==='missing')delete reset.getClientRects;
   reset.onclick({isTrusted:true,type:'click',currentTarget:reset,eventPhase:2,composedPath:()=>[reset,ui.host]});
   return {kind,retained:ui.output.value===draft,dirty:ui.api.hasUnsavedChanges(),selected:ui.fields.filter(x=>x.checked).length,disabled:reset.disabled};
  }
  const rows=['visible','hidden','empty','zero','width-zero','height-zero','nonfinite','missing'].map(run);
  assert.deepEqual(rows,[{kind:'visible',retained:false,dirty:false,selected:0,disabled:true},
   ...rows.slice(1).map(({kind})=>({kind,retained:true,dirty:true,selected:1,disabled:false}))]);
 });
 function copyFixture(){
  const f=directDraftFixture(),writes=[],checks=[],nav={userActivation:{isActive:true},
   permissions:{async query(p){checks.push(plain(p));return {state:'granted'};}},
   clipboard:{async writeText(value){writes.push(value);}}};
  const ui=directDraftUI(api.drawZoneSceneCapture,f,{navigator:nav,isSecureContext:true,Promise});
  const status=ui.host.children.find(n=>n.attrs.role==='status');
  ui.open();ui.choose(1);
  return {f,ui,nav,writes,checks,status};
 }
 test(file+' direct YAML copy requires a current deliberate click and real promise success',async()=>{
  const {ui,nav,writes,checks,status}=copyFixture(),text=ui.output.value;
  let finish;nav.clipboard.writeText=value=>{writes.push(value);return new Promise(resolve=>{finish=resolve;});};
  for(const event of [{isTrusted:false},{eventPhase:1},{currentTarget:ui.title},{composedPath:()=>[ui.title]}])await ui.click(event);
  ui.choose(1,false);await ui.click();ui.choose(1);assert.deepEqual([checks,writes],[[],[]]);
  assert.equal(ui.copy.textContent,'YAML kopieren');
  ui.output.value='foreign';const pending=ui.click();await new Promise(resolve=>setImmediate(resolve));
  await ui.click();assert.deepEqual(checks,[{name:'clipboard-write'}]);assert.deepEqual(writes,[text]);
  assert.deepEqual(JSON.parse(text).entities,{[b]:{state:'on',color_mode:'color_temp',brightness:155,color_temp_kelvin:4100}});
  assert.doesNotMatch(status.textContent,/kopiert/);finish();await pending;
  assert.match(status.textContent,/YAML kopiert\./);assert.equal(ui.output.selected,undefined);
  ui.choose(0);assert.doesNotMatch(status.textContent,/kopiert/);
 });
 test(file+' direct YAML copy falls back to guarded manual selection without requesting permission',async()=>{
  for(const mode of ['unsupported','prompt','denied','expired','rejected','no-promise']){
   const {ui,nav,writes,status}=copyFixture();
   nav.permissions.query=async()=>{
    if(mode==='unsupported')throw Error();
    if(mode==='expired')nav.userActivation.isActive=false;
    return {state:['denied','prompt'].includes(mode)?mode:'granted'};
   };
   nav.clipboard.writeText=value=>{writes.push(value);if(mode==='rejected')return Promise.reject(Error());};
   await ui.click();assert.deepEqual(writes,['rejected','no-promise'].includes(mode)?[ui.output.value]:[],mode);
   assert.equal(ui.output.selected,1);assert.equal(ui.output.focused,1);assert.match(status.textContent,/manuell kopieren/);
   assert.doesNotMatch(status.textContent,/kopiert/);assert.equal(ui.nativeCopy(),false);
  }
 });
 test(file+' direct YAML copy drops late permission, success and denial on owner, node or selection loss',async()=>{
  for(const phase of ['permission','success','denial'])for(const lost of ['owner','receipt','physical','hidden','choice','name','closed','destroy']){
   const {f,ui,nav,writes,status}=copyFixture();
   let finish;const held=new Promise(resolve=>{finish=resolve;});
   if(phase==='permission')nav.permissions.query=()=>held;
   else nav.clipboard.writeText=value=>{writes.push(value);return held.then(()=>{if(phase==='denial')throw Error();});};
   const pending=ui.click();await new Promise(resolve=>setImmediate(resolve));
   assert.equal(writes.length,phase==='permission'?0:1);
   if(lost==='owner')f.owner(false);
   if(lost==='receipt')f.retire();
   if(lost==='physical')ui.node('div').append(ui.copy);
   if(lost==='hidden')ui.doc.hidden=true;
   if(lost==='choice'){ui.choose(0);ui.choose(0,false);}
   if(lost==='name')ui.title.value='Andere Szene';
   if(lost==='closed')ui.open(false);
   if(lost==='destroy')ui.api.destroy();
   const before=[status.textContent,ui.output.value,ui.output.focused,ui.output.selected,writes.length];
   finish({state:'granted'});await pending;
   assert.deepEqual([status.textContent,ui.output.value,ui.output.focused,ui.output.selected,writes.length],before,phase+lost);
  }
 });
}
