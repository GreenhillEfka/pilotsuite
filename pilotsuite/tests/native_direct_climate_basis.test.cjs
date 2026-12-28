'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['App','../pilotsuite/web/app-panel/zone-v27.js']]){
function climatePanel(){
 let Panel;
 class N{constructor(tag){this.localName=tag;this.children=[];this.isConnected=true;this.dataset={};this.attrs={};this.textContent='';}attachShadow(){this.shadowRoot=new N('shadow')}append(...x){this.children.push(...x)}prepend(...x){this.children.unshift(...x)}replaceChildren(...x){this.children=x}setAttribute(k,v){this.attrs[k]=String(v)}getAttribute(k){return this.attrs[k]??null}contains(node){return this===node||this.children.some(c=>c?.contains?.(node))}addEventListener(){}removeEventListener(){}focus(){}}
 const doc={hidden:false,visibilityState:'visible',createElement:t=>new N(t),addEventListener(){},removeEventListener(){}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,file),'utf8'),{HTMLElement:N,document:doc,window:{},customElements:{get(){},define(_,element){Panel=element;}}});
 const p=new Panel(),entity='climate.test',row={entity,name:'Fixture',revision:'r1'},anchor='binary_sensor.demo',conn={connected:true,addEventListener(){},removeEventListener(){}};
 p.anchor=anchor;p.seq=1;p.ownerDocument=doc;p.ha={user:{id:'fixture',is_admin:true},config:{unit_system:{temperature:'°C'}},connection:conn,states:{},...(surface==='App'?{panelContract:{legacy:false,mode:'native'}}:{})};
 return {p,entity,row,anchor};
}
test(surface+' explicit thermostat outage blocks editor entry, recovery and cold entry keep the same button',async()=>{
 const {p,entity,row,anchor}=climatePanel(),calls=[];
 if(surface==='App')p.dataset.pilotAppShell='true';
 p.call=async(op,scope)=>{calls.push({op,...scope});return op==='workspace'?{thermostats:[row]}:{min:5,max:30,value:21,observed:'fixture'};};
 const card=p.mountThermostat(anchor,row,1,p.shadowRoot,{configOnlyCurrent:()=>true});
 const slot=card.children.find(n=>n.localName==='div'),entry=slot.children[0],open=entry.children.find(n=>n.textContent==='Solltemperatur ändern');
 const original=card.children.find(n=>n.className==='ps-device-original-detail');
 const set=state=>{p.ha.states=state?{[entity]:{entity_id:entity,state,attributes:{supported_features:1,min_temp:5,max_temp:30,temperature:21}}}:{};card.syncState(p.ha.states);};
 let focus=0;open.focus=()=>focus++;
 assert.ok(!open.disabled);assert.deepEqual(calls,[]);
 set('heat');assert.ok(!open.disabled);
 for(const state of ['unavailable','unknown']){
  set(state);assert.equal(open.disabled,true,state);assert.equal(original.hidden,surface==='App');
  await open.onclick();assert.deepEqual(calls,[]);
  set('heat');assert.equal(open.disabled,false);assert.ok(slot.contains(open));assert.equal(focus,0);
 }
 const pending=open.onclick();set('unavailable');await pending;
 assert.deepEqual(calls,[{op:'workspace',anchor}]);assert.equal(open.disabled,true);assert.ok(slot.contains(open));
 for(const state of ['heat',null]){
  calls.length=0;set(state);assert.equal(open.disabled,false);assert.deepEqual(calls,[]);
  await open.onclick();
  assert.deepEqual(calls,[{op:'workspace',anchor},{op:'temperature',anchor,entity,revision:row.revision}]);
  const form=slot.children[0];assert.equal(form.className,'ps-climate-editor');
  form.children[2].children[1].onclick();assert.equal(slot.children[0],entry);assert.ok(slot.contains(open));
 }
 assert.equal(focus,2);
});

for(const outage of ['unavailable','unknown'])test(surface+' retires a pending editor across '+outage+' and recovery',async()=>{
 const {p,entity,row,anchor}=climatePanel(),calls=[],focused=[];
 if(surface==='App')p.dataset.pilotAppShell='true';
 const create=p.ownerDocument.createElement;
 p.ownerDocument.createElement=tag=>{const node=create(tag);if(tag==='input')node.focus=()=>focused.push(node.value);return node;};
 let reached,release;
 const started=new Promise(r=>reached=r),held=new Promise(r=>release=r);
 p.call=async(op,scope)=>{
  calls.push({op,...scope});
  if(op==='workspace')return {thermostats:[row]};
  const value=p.ha.states[entity].attributes.temperature;
  if(value===21){reached();await held;}
  return {min:5,max:30,value,observed:'fixture-'+value};
 };
 const card=p.mountThermostat(anchor,row,1,p.shadowRoot);
 const slot=card.children.find(n=>n.localName==='div'),entry=slot.children[0],open=entry.children.find(n=>n.textContent==='Solltemperatur ändern');
 const set=(state,temperature)=>{p.ha.states={[entity]:{entity_id:entity,state,attributes:{supported_features:1,min_temp:5,max_temp:30,temperature}}};card.syncState(p.ha.states);};
 const reads=[{op:'workspace',anchor},{op:'temperature',anchor,entity,revision:row.revision}];
 set('heat',21);const pending=open.onclick();
 await Promise.race([started,pending.then(()=>assert.fail('temperature read missing'))]);
 set(outage);assert.equal(open.disabled,true);set('heat',23);release();await pending;
 assert.deepEqual(focused,[]);assert.equal(slot.children[0],entry);assert.equal(open.disabled,false);assert.deepEqual(calls,reads);
 await open.onclick();assert.deepEqual(focused,[23]);assert.deepEqual(calls,[...reads,...reads]);
 const form=slot.children[0];assert.equal(form.className,'ps-climate-editor');
 set(outage);assert.equal(slot.children[0],form);assert.deepEqual(focused,[23]);assert.deepEqual(calls,[...reads,...reads]);
});

test(surface+' stale direct setpoint block retires only after a different valid current basis',async()=>{
 const {p,entity,row,anchor}=climatePanel();
 let current=21,card,calls=[],hold=false,rejectWrite=null,writeStarted=null,scopeCurrent=true;
 const set=(value,state='heat')=>{current=value;p.ha.states={[entity]:{entity_id:entity,state,attributes:{supported_features:1,min_temp:5,max_temp:30,temperature:value,target_temp_step:.5}}};card?.syncState(p.ha.states)};
 set(21);p.call=async(op,scope)=>{assert.equal(op,'temperature');assert.equal(scope.anchor,anchor);assert.equal(scope.entity,entity);assert.equal(scope.revision,row.revision);calls.push({op,scope});if(Object.hasOwn(scope,'temperature')){assert.equal(scope.observed,'fixture-'+current);assert.equal(scope.temperature,current+scope.step_direction*.5);if(hold)return new Promise((ok,fail)=>{rejectWrite=fail;writeStarted();});set(scope.temperature);return {status:'submitted'};}return {min:5,max:30,value:current,unit:'°C',step:.5,mode:'heat',observed:'fixture-'+current};};
 card=p.mountThermostat(anchor,row,1,p.shadowRoot,{showOriginal:false,scopeCurrent:()=>scopeCurrent});const slot=card.children.find(n=>n.localName==='div');const plus=slot.children[0].children.find(n=>n.attrs['aria-label']==='Solltemperatur erhöhen'),minus=slot.children[0].children.find(n=>n.attrs['aria-label']==='Solltemperatur senken');const writes=()=>calls.filter(c=>Object.hasOwn(c.scope,'temperature'));
 assert.equal(plus.disabled,false);await plus.onclick();assert.equal(current,21.5);assert.equal(calls.length,3);assert.equal(writes().length,1);assert.equal(plus.disabled,false);
 const status=slot.children[0].children.find(n=>n.attrs.role==='status');assert.equal(status.textContent,'Solltemperatur: 21,5 °C.');
 set(21);assert.equal(status.textContent,'','new HA setpoint must retire prior success');assert.equal(plus.disabled,false,'observed different valid basis must retire previous block before legitimate external return');assert.equal(calls.length,3,'no automatic operation');
 hold=true;const started=new Promise(resolve=>{writeStarted=resolve});const pending=plus.onclick();await Promise.race([started,pending.then(()=>assert.fail('write returned before held callback'))]);assert.equal(typeof rejectWrite,'function');assert.equal(plus.disabled,true);set(21.5);set(21);assert.equal(plus.disabled,true);rejectWrite(Error('uncertain fixture delivery'));await pending;hold=false;assert.equal(calls.length,5);assert.equal(writes().length,2);assert.equal(plus.disabled,true);assert.equal(minus.disabled,true);
 set(21);await plus.onclick();assert.equal(calls.length,5,'ambiguous same basis must not repeat');set(21,'unavailable');set(21);assert.equal(plus.disabled,true,'unavailable is not new valid basis');
 p.ha.user={id:'foreign',is_admin:true};set(21.5);set(21);p.ha.user={id:'fixture',is_admin:true};card.syncState(p.ha.states);assert.equal(plus.disabled,true,'foreign actor cannot retire block');scopeCurrent=false;set(21.5);set(21);scopeCurrent=true;card.syncState(p.ha.states);assert.equal(plus.disabled,true,'invalid scope cannot retire block');
 set(21.5);assert.equal(plus.disabled,false);set(21);assert.equal(plus.disabled,false);assert.equal(calls.length,5,'state changes never dispatch');await plus.onclick();assert.equal(calls.length,8);assert.equal(writes().length,3);assert.equal(current,21.5);assert.equal(writes().at(-1).scope.step_direction,1);assert.equal(writes().at(-1).scope.observed,'fixture-21');assert.equal(plus.disabled,false);
 p.call=async(op,scope)=>{assert.equal(op,'temperature');calls.push({op,scope});if(Object.hasOwn(scope,'temperature')){assert.equal(scope.observed,'fixture-'+current);current=scope.temperature;return {status:'submitted'};}return {min:5,max:30,value:current,unit:'°C',step:.5,mode:'heat',observed:'fixture-'+current};}; const count=calls.length;await plus.onclick();assert.equal(current,22);assert.equal(status.textContent,'Neuer Sollwert aus Home Assistant gelesen. Anzeige wartet auf aktuellen Zustand.');assert.equal(writes().length,4);assert.equal(calls.length,count+3);set(22);assert.equal(status.textContent,'Solltemperatur: 22 °C.');set(21.5);assert.equal(status.textContent,'');assert.equal(calls.length,count+3);await plus.onclick();assert.equal(current,22);set(23);assert.equal(status.textContent,'');set(22);assert.equal(status.textContent,'');assert.equal(writes().length,5);
});

test(surface+' a changed setpoint during the first read ends busy feedback without a write',async()=>{
 for(const change of ['increase','decrease','unavailable','mode','unit','withdrawn']){
  const {p,entity,row,anchor}=climatePanel(),calls=[];
  if(surface==='App')p.dataset.pilotAppShell='true';
  const sample=(temperature,state='heat')=>({[entity]:{entity_id:entity,state,attributes:{
   supported_features:1,min_temp:5,max_temp:30,temperature,target_temp_step:.5}}});
  p.ha.states=sample(21);
  p.call=async(op,scope)=>{
   calls.push({op,scope});
   return {min:5,max:30,value:21,unit:'°C',step:.5,mode:'heat',observed:'fixture-21'};
  };
  const card=p.mountThermostat(anchor,row,1,p.shadowRoot);
  const actions=card.children.find(n=>n.localName==='div').children[0].children;
  const plus=actions.find(n=>n.attrs['aria-label']==='Solltemperatur erhöhen');
  const minus=actions.find(n=>n.attrs['aria-label']==='Solltemperatur senken');
  const status=actions.find(n=>n.attrs.role==='status');
  const pending=(change==='decrease'?minus:plus).onclick();
  assert.equal(status.textContent,'Solltemperatur wird geprüft …');
  assert.ok(plus.disabled&&minus.disabled);
  if(change==='unit')p.ha.config.unit_system.temperature='°F';
  if(change==='withdrawn')p.anchor='binary_sensor.other';
  p.ha.states=change==='mode'?sample(21,'cool'):sample(22,change==='unavailable'?'unavailable':'heat');
  card.syncState(p.ha.states);
  await pending;
  const expected=change==='withdrawn'?'Zuordnung oder Verbindung geändert. Kein Auftrag wiederholt.':
   ['mode','unit','unavailable'].includes(change)?'Solltemperatur nicht bestätigt. Kein Auftrag gesendet.':
   'Sollwert inzwischen geändert. Kein Auftrag gesendet.';
  assert.equal(status.textContent,expected,change);
  if(['increase','decrease'].includes(change)){
   assert.equal(card.children.find(n=>n.localName==='dl').children[1].children[1].textContent,'22 °C');
   assert.equal(plus.disabled,false);assert.equal(minus.disabled,false);
   p.ha.states=sample(23);card.syncState(p.ha.states);
   assert.notEqual(status.textContent,'Solltemperatur wird geprüft …');
  }
  assert.equal(calls.length,1);assert.equal(calls[0].op,'temperature');
  assert.deepEqual({...calls[0].scope},{anchor,entity,revision:row.revision});
 }
});

test(surface+' a new setpoint in a different mode is not comparable during the held read',async()=>{
 const {p,entity,row,anchor}=climatePanel(),calls=[];
 if(surface==='App')p.dataset.pilotAppShell='true';
 const sample=(state,temperature)=>({[entity]:{entity_id:entity,state,attributes:{
  supported_features:1,min_temp:5,max_temp:30,temperature,target_temp_step:.5}}});
 p.ha.states=sample('heat',21);
 let release;
 const held=new Promise(resolve=>{release=resolve;});
 p.call=(op,scope)=>{calls.push({op,...scope});return held;};
 const card=p.mountThermostat(anchor,row,1,p.shadowRoot);
 const actions=card.children.find(n=>n.localName==='div').children[0].children;
 const plus=actions.find(n=>n.attrs['aria-label']==='Solltemperatur erhöhen');
 const status=actions.find(n=>n.attrs.role==='status');
 const pending=plus.onclick();
 assert.equal(status.textContent,'Solltemperatur wird geprüft …');
 assert.equal(calls.length,1);
 p.ha.states=sample('cool',22);card.syncState(p.ha.states);
 release({min:5,max:30,value:21,unit:'°C',step:.5,mode:'heat',observed:'fixture-21'});
 await pending;
 assert.deepEqual(calls,[{op:'temperature',anchor,entity,revision:row.revision}]);
 assert.equal(plus.disabled,false);
 assert.equal(status.textContent,'Solltemperatur nicht bestätigt. Kein Auftrag gesendet.');
});
}
