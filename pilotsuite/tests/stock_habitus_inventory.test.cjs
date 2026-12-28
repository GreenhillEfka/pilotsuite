const assert=require('node:assert/strict'), {readFileSync}=require('node:fs'), path=require('node:path');
const test=require('node:test');
const displayLayout=require('../pilotsuite/web/native-habitus-layout.js');
const code=readFileSync(path.join(__dirname,'../pilotsuite/web/stock-habitus-inventory.js'),'utf8');
const lib=import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
function fixture(){
 const sensor=(entity_id,labels,extra={})=>({entity_id,labels,...extra});
 const state=(entity_id,attributes={},value='on')=>({entity_id,state:value,attributes});
 return {labels:['habitus_zone','kitchen','office'].map(label_id=>({label_id})),
  areas:[{area_id:'a',labels:['kitchen']},{area_id:'b',labels:['office']}],
  entities:[sensor('binary_sensor.kitchen',['habitus_zone','kitchen'],{area_id:'a'}),
   sensor('binary_sensor.office',['habitus_zone','office'],{area_id:'b'}),
   sensor('sensor.shared',['office','kitchen']),sensor('light.unread',['office']),
   sensor('light.area_only',[],{area_id:'a'}),sensor('sensor.hidden',['kitchen'],{hidden_by:'user'})],
  states:[state('binary_sensor.kitchen',{device_class:'presence'}),state('binary_sensor.office',{device_class:'occupancy'},'off'),
   state('sensor.shared',{unit_of_measurement:'lx',private_secret:'never'},'19'),state('light.area_only'),state('sensor.hidden')]};
}
test('direct label and unique zone area, readable shared associations, no private fields',async()=>{
 const {projectStockHabitusInventory:project}=await lib;
 const input=fixture();input.selected={anchor:'binary_sensor.office',entity:'sensor.shared'};
 const result=project(input);
 assert.equal(result.status,'current');
 assert.deepEqual(result.zones.map(z=>z.members.map(x=>x.id)),[['sensor.shared'],['sensor.shared']]);
 assert.equal(result.selected.member.state,'19');
 assert.doesNotMatch(JSON.stringify(result),/private_secret|unread|area_only|hidden/);
 input.selected={anchor:'binary_sensor.office',entity:'light.unread'};
 assert.equal(project(input).selected,null);
});
test('ambiguous and unreadable anchors do not merge',async()=>{
 const {projectStockHabitusInventory:project}=await lib;
 const input=fixture();
 input.entities.push({entity_id:'binary_sensor.duplicated',labels:['habitus_zone','kitchen'],area_id:'a'});
 assert.deepEqual(project(input).zones.map(z=>z.id),['binary_sensor.office']);
 input.areas.push({area_id:'conflict',labels:['office']});
 assert.deepEqual(project(input).zones,[]);
 input.labels.pop();input.labels.shift();
 assert.equal(project(input).status,'label_missing');
});
test('reads only three stock registries, using current session states and rejecting late route',async()=>{
 const {readStockHabitusInventory:read}=await lib,input=fixture(),calls=[];
 const byType={'config/entity_registry/list':'entities','config/label_registry/list':'labels','config/area_registry/list':'areas'};
 let active=true;
 const facade={states:input.states,async callWS(request){calls.push(request.type);return input[byType[request.type]];}};
 const value=await read(facade,()=>active);
 assert.equal(value.zones.length,2);
 assert.deepEqual(calls.sort(),Object.keys(byType).sort());
 const pending=read(facade,()=>active);active=false;
 assert.equal((await pending).status,'unavailable');
});

test('original URL is fixed same-origin and rechecks exact current membership',async()=>{
 const {resolveStockOriginal:original}=await lib,input=fixture(),calls=[];
 const byType={'config/entity_registry/list':'entities','config/label_registry/list':'labels','config/area_registry/list':'areas'};
 let active=true;
 const facade={states:input.states,async callWS(request){calls.push(request.type);return input[byType[request.type]];}};
 const resolve=(id='sensor.shared',origin='https://ha.example')=>original(facade,()=>active,'binary_sensor.office',id,origin);
 assert.equal(await resolve(),'https://ha.example/?more-info-entity-id=sensor.shared');
 assert.equal(await resolve('https://outside.example'),null);
 assert.equal(await resolve('sensor.shared','https://ha.example/ingress'),null);
 input.entities.find(row=>row.entity_id==='sensor.shared').labels=['kitchen'];
 assert.equal(await resolve(),null,'a reassigned entity has no original link');
 const pending=resolve();active=false;
 assert.equal(await pending,null);
 assert.ok(calls.every(type=>Object.hasOwn(byType,type)));
});

test('one light, exactly two hours, gaps retained, revocation after history fails closed',async()=>{
 const {readStockLightHistory:read}=await lib,input=fixture(),calls=[],now=Date.parse('2026-12-22T14:00:00Z');
 input.entities.push({entity_id:'light.fixture',labels:['office']});
 input.states.push({entity_id:'light.fixture',state:'on'});
 const byType={'config/entity_registry/list':'entities','config/label_registry/list':'labels','config/area_registry/list':'areas'};
 let revoke=false;
 const facade={states:input.states,async callWS(request){
  calls.push(request);
  if(Object.hasOwn(byType,request.type))return input[byType[request.type]];
  if(revoke)input.entities.find(row=>row.entity_id==='light.fixture').labels=[];
  return {'light.fixture':[{lu:now/1000-1,s:'on'},{lu:now/1000-60,s:'unavailable'},{lu:now/1000-120,s:'off'}],
   'light.foreign':[{lu:now/1000-2,s:'on'}]};
 }};
 const run=()=>read(facade,()=>true,'binary_sensor.office','light.fixture',now);
 assert.deepEqual((await run()).map(row=>row.state),['off',null,'on']);
 const history=calls.filter(row=>row.type==='history/history_during_period');
 assert.equal(history.length,1);assert.deepEqual(history[0].entity_ids,['light.fixture']);
 assert.equal(Date.parse(history[0].end_time)-Date.parse(history[0].start_time),7200000);
 assert.equal(history[0].no_attributes,true);
 revoke=true;assert.equal(await run(),null);
 const count=calls.length;
 assert.equal(await read(facade,()=>true,'binary_sensor.office','sensor.shared',now),null);
 assert.equal(calls.length,count);
});

test('stock shown intensity distinguishes HA minimum, off and unknown',async()=>{
 const {projectStockHabitusInventory:project,stockSnapshotText:text}=await lib,f=fixture(),id='light.low';
 f.entities.push({entity_id:id,labels:['office']});
 const sample={entity_id:id,state:'on',attributes:{}};f.states.push(sample);
 for(const [state,brightness,want] of [['on',1,'Ein · <1 %'],['on',2,'Ein · <1 %'],['on',3,'Ein · 1 %'],['on',255,'Ein · 100 %'],
   ['off',1,'Aus'],['unknown',1,'Unbekannt'],['unavailable',1,'Unbekannt'],['on',0,'Ein'],['on',undefined,'Ein']]){
  sample.state=state;sample.attributes.brightness=brightness;
  assert.equal(text(project(f).zones.find(z=>z.tag==='office').members.find(m=>m.id===id)),want);
 }
});

test('snapshots distinguish explicit off, valid on intensity, and exact numeric sensor unit',async()=>{
 const {projectStockHabitusInventory:project,stockSnapshotText:text}=await lib,input=fixture();
 input.entities.push({entity_id:'light.fixture',labels:['office']});
 const light={entity_id:'light.fixture',state:'on',attributes:{brightness:128}};
 input.states.push(light);
 const member=id=>project(input).zones.find(z=>z.tag==='office').members.find(m=>m.id===id);
 assert.equal(text(member('sensor.shared')),'19 lx');
 assert.equal(text(member('light.fixture')),'Ein · 50 %');
 light.state='off';assert.equal(text(member('light.fixture')),'Aus');
 light.state='on';light.attributes.brightness='128';assert.equal(text(member('light.fixture')),'Ein');
 light.attributes.restored=true;assert.equal(text(member('light.fixture')),'Unbekannt');
});
test('numeric history retains decimal raw strings and observed gaps with no historic unit',async()=>{
 const {readStockSensorHistory:read}=await lib,input=fixture(),calls=[],now=Date.parse('2026-12-22T14:00:00Z');
 const byType={'config/entity_registry/list':'entities','config/label_registry/list':'labels','config/area_registry/list':'areas'};
 let active=true,mode='';
 const facade={states:input.states,async callWS(request){
  calls.push(request);
  if(byType[request.type])return input[byType[request.type]];
  if(mode==='scope')input.entities.find(r=>r.entity_id==='sensor.shared').labels=['kitchen'];
  if(mode==='session')active=false;
  return {'sensor.shared':[{lu:now/1000-1,s:'21.50',a:{unit_of_measurement:'private'}},
   {lu:now/1000-8,s:'unavailable'},{lu:now/1000-19,s:'-1.10e1'},
   {lu:now/1000-9000,s:'ancient'},{lu:now/1000-10,s:'0x10'}],
   'sensor.foreign':[{lu:now/1000-2,s:'334'}]};
 }};
 const run=()=>read(facade,()=>active,'binary_sensor.office','sensor.shared',now);
 assert.deepEqual(await run(),[{at:now-19000,value:'-1.10e1'},{at:now-10000,value:null},
   {at:now-8000,value:null},{at:now-1000,value:'21.50'}]);
 const history=calls.filter(r=>!byType[r.type]);
 assert.equal(history.length,1);assert.deepEqual(history[0].entity_ids,['sensor.shared']);
 assert.equal(Date.parse(history[0].end_time)-Date.parse(history[0].start_time),7200000);
 assert.equal(history[0].no_attributes,true);
 mode='session';assert.equal(await run(),null);
 active=true;mode='scope';assert.equal(await run(),null);
 const n=calls.filter(r=>!byType[r.type]).length;
 assert.equal(await run(),null);assert.equal(calls.filter(r=>!byType[r.type]).length,n);
});

test('visual identity is an optional presentation key from the exact readable registry row',async()=>{
 const {projectStockHabitusInventory:project,readStockHabitusInventory:read}=await lib,input=fixture();
 const a='a'.repeat(32),b='b'.repeat(32),secret='c'.repeat(32);
 input.entities[0].id=a;input.entities[1].id=b;input.entities[3].id=secret; // unavailable state, never exposed
 input.selected={anchor:'binary_sensor.office'};
 const result=project(input),office=result.zones.find(row=>row.id===input.selected.anchor);
 assert.equal(office.visual_id,'registry:'+b);assert.equal(result.selected.visual_id,office.visual_id);
 assert(!JSON.stringify(result).includes(secret));
 input.entities[1].entity_id='binary_sensor.renamed';input.entities[1].name='Neuer Name';input.states[1].entity_id=input.entities[1].entity_id;
 input.selected={anchor:input.entities[1].entity_id};
 assert.equal(project(input).selected.visual_id,office.visual_id);
 input.entities.push({entity_id:'sensor.duplicate',id:b,labels:[]});
 assert.equal(Object.hasOwn(project(input).selected,'visual_id'),false);
 input.entities.pop();input.entities[1].id='invalid';
 assert.equal(Object.hasOwn(project(input).selected,'visual_id'),false);
 delete input.entities[1].id;
 assert.equal(Object.hasOwn(project(input).selected,'visual_id'),false);
 input.entities[1].id=b;const calls=[],byType={'config/entity_registry/list':'entities','config/label_registry/list':'labels','config/area_registry/list':'areas'};
 const facade={states:input.states,async callWS(request){calls.push(request.type);return input[byType[request.type]];}};
 assert.equal((await read(facade,()=>true,input.selected)).selected.visual_id,office.visual_id);
 assert.deepEqual(calls.sort(),Object.keys(byType).sort());
});


function directFixture(){
 const input=fixture();input.entities[0].id='a'.repeat(32);input.entities[1].id='b'.repeat(32);
 const states=()=>Object.fromEntries(input.states.map(row=>[row.entity_id,row]));
 const byType={'config/entity_registry/list':'entities','config/label_registry/list':'labels','config/area_registry/list':'areas'},calls=[];
 const facade={async callWS(request){calls.push(request.type);assert.deepEqual(Object.keys(request),['type']);return input[byType[request.type]];}};
 return {input,states,facade,calls,byType};
}
test('direct stock publication exact copied registry, actual current State and complete declared roster',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project}=await lib,f=directFixture();
 const source=await capture(f.facade,()=>true),first=project(source,f.states());
 assert.deepEqual(f.calls.sort(),Object.keys(f.byType).sort());
 assert.equal(first.status,'current');assert.equal(first.completeRoster,true);assert.equal(first.zones.length,2);
 assert(Object.isFrozen(first)&&Object.isFrozen(first.zones)&&first.zones.every(z=>Object.isFrozen(z)&&Object.isFrozen(z.members)&&z.members.every(Object.isFrozen)));
 assert.deepEqual(first.zones.map(z=>z.members.map(x=>x.id)),[['sensor.shared'],['sensor.shared']]);
 assert.doesNotMatch(JSON.stringify(first),/private_secret|unread|area_only|hidden/);
 f.input.entities[0].labels.length=0; // copied read-time registry, current watch owned outside projector
 f.input.states[0].state='unknown';const changed=project(source,f.states());assert.equal(changed.completeRoster,true);
 assert.equal(changed.zones.find(z=>z.id==='binary_sensor.kitchen').presence,'unknown');
 assert.equal(first.zones.find(z=>z.id==='binary_sensor.kitchen').presence,'on');
 assert.equal(f.calls.length,3);assert.equal(project({},f.states()),null);
});
test('direct thermostat passive measurements require same known stock unit; mode activity and member remain current',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,projectStockHabitusInventory:legacy}=await lib;
 const f=directFixture(),id='climate.direct_thermostat',anchor='binary_sensor.office';
 f.input.entities.push({entity_id:id,platform:'z_wave_js',labels:['office']});
 const sample={entity_id:id,state:'heat',attributes:{}};f.input.states.push(sample);
 const source=await capture(f.facade,()=>true),activity={label:'Gemeldete Aktivität',value:'Wartet'};
 const set=(unit,attrs,state='heat')=>{
  sample.state=state;sample.attributes=attrs;const result=project(source,f.states(),unit);
  assert(result.completeRoster);const member=result.zones.find(z=>z.id===anchor).members.find(m=>m.id===id);
  assert(member&&Object.isFrozen(member)&&Object.isFrozen(member.passiveDevice));
  assert.equal(member.passiveDevice.stateLabel,({heat:'Modus: Heizen',heat_cool:'Modus: Heizen/Kühlen',off:'Modus: Aus'})[state]);
  return member.passiveDevice.details;
 };
 const measured={current_temperature:21.5,temperature:22,hvac_action:'idle'};
 const c=[activity,{label:'Isttemperatur',value:'21.5 °C'},{label:'Solltemperatur',value:'22 °C'}];
 assert.deepEqual(set('°C',measured),c);
 assert.deepEqual(set('°C',{...measured,unit_of_measurement:'°C'}),c);
 assert.deepEqual(set('°F',{current_temperature:70,temperature:72,hvac_action:'heating',unit_of_measurement:'°F'}),
  [{label:'Gemeldete Aktivität',value:'Heizt'},{label:'Isttemperatur',value:'70 °F'},{label:'Solltemperatur',value:'72 °F'}]);
 assert.deepEqual(set('°F',{current_temperature:70,temperature:72,hvac_action:'idle'}),
  [activity,{label:'Isttemperatur',value:'70 °F'},{label:'Solltemperatur',value:'72 °F'}]);
 const cases=[
  ['°C',{unit_of_measurement:'°F'}],['°F',{unit_of_measurement:'°C'}],
  ['°C',{unit_of_measurement:null}],['°C',{unit_of_measurement:undefined}],
  ['°C',{unit_of_measurement:{unit:'°C'}}],['°C',{unit_of_measurement:''}],
  [undefined,{}],[null,{unit_of_measurement:'°C'}],['K',{unit_of_measurement:'K'}],['invalid',{}]
 ];
 for(const [unit,extra] of cases)assert.deepEqual(set(unit,{...measured,...extra}),[activity],JSON.stringify([unit,extra]));
 const range={hvac_action:'heating',current_temperature:20,target_temp_low:21,target_temp_high:24};
 assert.deepEqual(set('°C',range,'heat_cool'),[{label:'Gemeldete Aktivität',value:'Heizt'},{label:'Isttemperatur',value:'20 °C'},{label:'Sollbereich',value:'21 bis 24 °C'}]);
 assert.deepEqual(set('°C',{...range,unit_of_measurement:'°F'},'heat_cool'),[{label:'Gemeldete Aktivität',value:'Heizt'}]);
 assert.deepEqual(set('°C',{...measured,hvac_action:'off'},'off'),[{label:'Gemeldete Aktivität',value:'Aus'},{label:'Isttemperatur',value:'21.5 °C'}]);
 assert.deepEqual(set('°C',{...measured,hvac_action:'off',unit_of_measurement:'°F'},'off'),[{label:'Gemeldete Aktivität',value:'Aus'}]);
 assert.deepEqual(set('°C',{current_temperature:21.5,temperature:22,unit_of_measurement:'°F'}),[]);
 assert.deepEqual(set('°C',measured),c); // fresh stock State restores measured rows
 // The preexisting legacy projector stays byte-semantically unchanged:
 // preserve its historically supplied explicit units and lack of fallback.
 sample.attributes={...measured,unit_of_measurement:'°F'};sample.state='heat';
 const legacyRows=unit=>legacy({...f.input,temperatureUnit:unit}).zones.find(z=>z.id===anchor).members.find(m=>m.id===id).passiveDevice.details;
 assert.deepEqual(legacyRows('°C'),[activity,{label:'Isttemperatur',value:'21.5 °F'},{label:'Solltemperatur',value:'22 °F'}]);
 delete sample.attributes.unit_of_measurement;
 assert.deepEqual(legacyRows(undefined),[activity,{label:'Isttemperatur',value:'21.5'},{label:'Solltemperatur',value:'22'}]);
 assert.equal(f.calls.length,3);assert.deepEqual(f.calls.sort(),Object.keys(f.byType).sort());
});
test('direct stock completeRoster denies missing/hidden/ambiguous/malformed roots, permits valid empty',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project}=await lib;
 for(const mutate of [
  f=>f.input.states.shift(),f=>f.input.entities[0].hidden_by='user',f=>f.input.entities.push({entity_id:'binary_sensor.competing',id:'f'.repeat(32),area_id:'a',labels:['habitus_zone','kitchen'],hidden_by:'user'}),
  f=>f.input.entities[0].id=f.input.entities[1].id,f=>delete f.input.entities[0].id,f=>delete f.input.entities[3].labels,
  f=>f.input.entities.push({entity_id:'light.wrong_root',labels:['habitus_zone','kitchen']}),
  f=>f.input.entities.push({entity_id:'malformed',labels:[]}),f=>f.input.entities.push({...f.input.entities[0]})
 ]){
  const f=directFixture();mutate(f);const source=await capture(f.facade,()=>true);
  assert(source);assert.notEqual(project(source,f.states())?.completeRoster,true);
 }
 const empty=directFixture();empty.input.entities=[];empty.input.states=[];
 const zero=project(await capture(empty.facade,()=>true),empty.states());
 assert.deepEqual(zero,{status:'current',zones:[],completeRoster:true});
 const missing=directFixture();missing.input.labels=missing.input.labels.slice(1);
 assert.equal(project(await capture(missing.facade,()=>true),missing.states()),null);
});
test('direct stock registry malformed own fields, sparse, overlimit, and late receipt fail closed',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project}=await lib;
 for(const mutate of [
  f=>delete f.input.entities[0],f=>{f.input.entities[0]=Object.create({entity_id:'binary_sensor.fake',labels:['habitus_zone','office']});},
  f=>{Object.defineProperty(f.input.entities[0],'labels',{enumerable:true,get(){assert.fail('never invoke stock accessor');}});},
  f=>f.input.entities=Array.from({length:8193},()=>({entity_id:'sensor.x',labels:[]}))
 ]){
  const f=directFixture();mutate(f);assert.equal(await capture(f.facade,()=>true),null);
 }
 const f=directFixture();let current=true;const pending=capture(f.facade,()=>current);current=false;assert.equal(await pending,null);
 const valid=directFixture(),source=await capture(valid.facade,()=>true),states=valid.states();
 Object.defineProperty(states,'binary_sensor.kitchen',{enumerable:true,get(){assert.fail('never invoke State accessor');}});
 assert.equal(project(source,states).completeRoster,false);
});


test('direct stock mount uses selected current publication with no registry reread, live state and neutral retirement',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,mountDirectStockHabitusInventory:mount}=await lib,f=directFixture(),source=await capture(f.facade,()=>true);
 let owner=true,listener=null,retire=null,stopped=0,reads=0;
 const current=()=>owner,pub=()=>Object.freeze({...project(source,f.states()),current});
 class N{constructor(tag){this.tagName=tag;this.children=[];this.style={};this._text='';this.open=false;this.ownerDocument=doc;}get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}set textContent(value){this._text=String(value);this.children=[];}append(...rows){this.children.push(...rows);}replaceChildren(...rows){this._text='';this.children=rows;}setAttribute(){}contains(node){return this===node||this.children.some(child=>child.contains(node));}}
 const doc={createElement:tag=>new N(tag)},host=new N('main');
 const facade={panelContract:{appDirect:true},readDirectStockPublication(){reads++;return pub();},watchDirectStockPublication(fn,off){listener=fn;retire=off;return{stop(){stopped++;}}},callWS(){assert.fail('no second stock registry or custom read');}};
 const dispose=mount(host,{facade,active:()=>true,selectedAnchor:'binary_sensor.office'}),content=host.children[1],zone=content.children[0];
 assert.equal(reads,1);assert.equal(content.children.length,1);assert(zone.open);
 assert.match(zone.children[0].textContent,/office.*Nicht anwesend/i);const card=zone.children[1].children[0].children[0];assert.match(card.children[1].textContent,/19 lx/);
 f.input.states[1].state='on';f.input.states[2].state='24';listener(pub());
 assert.equal(content.children[0],zone);assert.match(zone.children[0].textContent,/Anwesend/);assert.match(card.children[1].textContent,/24 lx/);
 assert.equal(f.calls.length,3);owner=false;retire();assert.equal(content.children.length,0);listener(pub());assert.equal(content.children.length,0);
 dispose();assert.equal(stopped,1);assert.equal(host.children.length,0);
});


test('direct stock selected member action seam uses the actual inventory module and no HA transport',async t=>{
 const {bindDirectStockMemberActions:bind}=await lib;
class Node {
 constructor(doc,name){this.ownerDocument=doc;this.localName=name;this.parentNode=null;this.children=[];this.hidden=false;this.open=false;this.disabled=false;this._text='';this.attrs={};this.style={};this.events=new Map();this.visible=true;}
 get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
 set textContent(value){for(const node of [...this.children])node.remove();this._text=String(value);}
 get isConnected(){return !!this.parentNode?.isConnected;}
 getRootNode(){let n=this;while(n.parentNode)n=n.parentNode;return n;}
 contains(n){for(let p=n;p;p=p.parentNode)if(p===this)return true;return false;}
 append(...nodes){for(const node of nodes){node.remove();node.parentNode=this;this.children.push(node);}}
 replaceChildren(...nodes){for(const node of [...this.children])node.remove();this._text='';this.append(...nodes);}
 focus(){if(this.isConnected&&!this.disabled)this.ownerDocument.activeElement=this;}
 remove(){if(!this.parentNode)return;const p=this.parentNode;this.ownerDocument.miniObserveRemoval?.(this,p);this.parentNode=null;p.children=p.children.filter(n=>n!==this);}
 setAttribute(k,v){this.attrs[k]=v;}
 addEventListener(k,f){this.events.set(k,f);}
 removeEventListener(k,f){if(this.events.get(k)===f)this.events.delete(k);}
 getBoundingClientRect(){const yes=this.visible&&!this.hidden;return this.rect??{width:yes?100:0,height:yes?20:0,top:0,left:0,right:yes?100:0,bottom:yes?20:0};}
 closest(){for(let n=this;n&&n instanceof Node;n=n.parentNode)if(n.hidden||n.attrs['aria-hidden']==='true')return n;return null;}
}
const id='light.fixture',anchor='binary_sensor.fixture',name='Fixture',tag='zone';
const doc=()=>{const d={isConnected:true,children:[],hidden:false,visibilityState:'visible',createElement:n=>new Node(d,n)};d.defaultView={HTMLElement:Node,innerWidth:320,innerHeight:800,getComputedStyle:n=>({display:n.visible?'block':'none',visibility:'visible'})};return d;}
const freeze=(p)=>Object.freeze(p);
function fixture({closed=false,callbacks=true,controlResult=null,pending=false}={}){
 const d=doc(),outer=new Node(d,'section');outer.parentNode=d;d.children.push(outer);
 const owner=new Node(d,'ul'),li=new Node(d,'li'),card=new Node(d,'details');outer.append(owner);owner.append(li);li.append(card);card.open=!closed;
 let alive=true,authorized=true,onRead=null;
 const member=freeze({id,name,state:'off'}),zone=freeze({id:anchor,tag,visual_id:'registry:'+'a'.repeat(32),members:freeze([member])});
 const life=()=>alive;
 const make=(z=zone)=>freeze({status:'current',completeRoster:true,zones:freeze([z]),current:life});
 const p=make();let latest=p;
 const calls=[],opens=[],deferred=[],nodes=[];
 const facade={panelContract:{mode:'stock',appDirect:true},readDirectStockPublication:()=>{onRead?.();return latest}};
 if(callbacks){facade.mountDirectStockControl=args=>{calls.push(args);const n=controlResult?controlResult(d):new Node(d,'div');nodes.push(n);return n;};facade.openDirectStockOriginal=args=>{opens.push(args);return pending?new Promise(resolve=>deferred.push(resolve)):Promise.resolve('opened');};}
 const api=bind(owner,card,{facade,publication:p,anchor,member,active:()=>authorized});
 return {d,outer,owner,li,card,member,zone,p,facade,api,calls,opens,deferred,nodes,make,latest:x=>{latest=x},loss:()=>{alive=false},restore:()=>{alive=true},authorization:x=>{authorized=x},duringRead:f=>{onRead=f;},button:()=>card.children.find(n=>n.localName==='button')};
}

 await t.test('No callbacks leaves existing read-only member body unchanged',()=>{const f=fixture({callbacks:false});assert.equal(f.api,null);assert.equal(f.card.children.length,0);});
 await t.test('Closed current card no implicit mount/action; deliberate open one mount and one exact Original',async()=>{const f=fixture({closed:true});assert(f.api);assert.equal(f.calls.length,0);assert.equal(f.button().disabled,true);f.card.open=true;assert.equal(f.api.sync(),true);assert.equal(f.calls.length,1);const c=f.calls[0];assert.deepEqual([c.anchor,c.entity,c.name],[anchor,id,name]);assert(c.isCurrent());f.api.sync();assert.equal(f.calls.length,1);assert.equal(f.opens.length,0);await f.button().onclick({isTrusted:true,currentTarget:f.button()});assert.equal(f.opens.length,1);assert.deepEqual([f.opens[0].anchor,f.opens[0].entity,f.opens[0].opener],[anchor,id,f.button()]);assert.equal(f.opens[0].event.currentTarget,f.button());assert.equal(f.opens[0].event.isTrusted,true);assert.equal(f.button().disabled,false);assert.equal(f.button().attrs['aria-busy'],'true');assert(f.opens[0].isCurrent());await f.button().onclick({isTrusted:true,currentTarget:f.button()});assert.equal(f.opens.length,1);f.button().focus();assert.equal(f.d.activeElement,f.button());f.opens[0].onSettled();assert.equal(f.button().attrs['aria-busy'],'false');assert.equal(f.opens[0].isCurrent(),false);});
 await t.test('Observed collapse stops old control before new deliberate open',()=>{const f=fixture();const old=f.calls[0];f.card.open=false;assert.equal(old.isCurrent(),false);assert.equal(f.nodes[0].isConnected,false);f.card.open=true;f.api.sync();assert.equal(f.calls.length,2);assert.equal(old.isCurrent(),false);assert.equal(f.calls[1].isCurrent(),true);});
 await t.test('Current publication same owned membership state update keeps same binding',()=>{const f=fixture();const member=freeze({...f.member,state:'on'}),zone=freeze({...f.zone,members:freeze([member])});f.latest(f.make(zone));assert(f.api.sync());assert.equal(f.calls.length,1);assert(f.calls[0].isCurrent());});
 for(const type of ['duplicate','missing','tag','visual','name','incomplete','accessor','sparse','extra','lease']){
  await t.test('Changed/malformed publication '+type+' retires old card',()=>{const f=fixture();let q;const z=f.zone;
   if(type==='duplicate')q=f.make(freeze({...z,members:freeze([f.member,f.member])}));
   if(type==='missing')q=f.make(freeze({...z,members:freeze([])}));
   if(type==='tag')q=f.make(freeze({...z,tag:'other'}));
   if(type==='visual')q=f.make(freeze({...z,visual_id:'registry:'+'b'.repeat(32)}));
   if(type==='name')q=f.make(freeze({...z,members:freeze([freeze({...f.member,name:'other'})])}));
   if(type==='incomplete')q=freeze({...f.p,completeRoster:false});
   if(type==='accessor'){const a=Object.defineProperty([f.member],'0',{get(){throw Error('must not execute');},enumerable:true});q=f.make(freeze({...z,members:a}));}
   if(type==='sparse'){const a=new Array(1);q=f.make(freeze({...z,members:a}));}
   if(type==='extra'){const a=[f.member];a.extra=1;q=f.make(freeze({...z,members:a}));}
   if(type==='lease')q=freeze({...f.p,current:()=>true});
   const old=f.calls[0],click=f.button().onclick;f.latest(q);assert.equal(old.isCurrent(),false);f.latest(f.p);assert.equal(old.isCurrent(),false);assert.equal(f.api.sync(),false);assert.equal(f.card.children.length,0);assert.equal(f.opens.length,0);});
 }
 await t.test('Observed parent/card transplant cannot revive',()=>{const f=fixture(),old=f.calls[0],other=new Node(f.d,'li');f.owner.append(other);other.append(f.card);assert.equal(old.isCurrent(),false);f.li.append(f.card);assert.equal(old.isCurrent(),false);});
 await t.test('Observed owner list transplanted cannot revive',()=>{const f=fixture(),old=f.calls[0],foreign=new Node(f.d,'section');foreign.parentNode=f.d;foreign.append(f.owner);assert.equal(old.isCurrent(),false);f.outer.append(f.owner);assert.equal(old.isCurrent(),false);});
 await t.test('Observed hidden document/role-current loss sticky',()=>{for(const kind of ['doc','owner','publication']){const f=fixture(),old=f.calls[0];if(kind==='doc')f.d.hidden=true;else if(kind==='owner')f.authorization(false);else f.loss();assert.equal(old.isCurrent(),false);f.d.hidden=false;f.authorization(true);f.restore();assert.equal(old.isCurrent(),false);}});
 await t.test('Current callback rechecks local route after a synchronous publication read',()=>{const f=fixture(),old=f.calls[0];f.duringRead(()=>f.authorization(false));assert.equal(old.isCurrent(),false);f.duringRead(null);f.authorization(true);assert.equal(old.isCurrent(),false);});
 await t.test('Unavailable control mount recovers only on fresh changed current State',()=>{let tries=0;const f=fixture({controlResult:d=>++tries===1?null:new Node(d,'div')});const old=f.calls[0];assert.equal(old.isCurrent(),false);f.api.sync();assert.equal(f.calls.length,1);const member=freeze({...f.member,state:'on'}),zone=freeze({...f.zone,members:freeze([member])});f.latest(f.make(zone));f.api.sync();assert.equal(f.calls.length,2);assert.equal(old.isCurrent(),false);assert.equal(f.calls[1].isCurrent(),true);f.api.sync();assert.equal(f.calls.length,2);});
 await t.test('Callback replacement retires without invoking replacement',()=>{const f=fixture(),old=f.calls[0];f.facade.mountDirectStockControl=()=>{throw Error('should not execute');};assert.equal(old.isCurrent(),false);});
 await t.test('Returned already connected or foreign document control never adopted',()=>{for(const connected of [true,false]){const other=doc(),n=new Node(other,'div');if(connected)n.parentNode=other;const f=fixture({controlResult:()=>n});assert.equal(f.calls.length,1);assert.equal(f.calls[0].isCurrent(),false);assert.equal(n.parentNode,connected?other:null);}});
 await t.test('Control physically moved after mount retires same token on observed check',()=>{const f=fixture(),old=f.calls[0],n=f.nodes[0],slot=n.parentNode;f.owner.append(n);assert.equal(old.isCurrent(),false);slot.append(n);assert.equal(old.isCurrent(),false);});
 await t.test('Old pending Original cannot clear fresh operation after observed collapse/reopen',async()=>{const f=fixture({pending:true}),button=f.button(),first=button.onclick({isTrusted:true,currentTarget:button});assert.equal(f.opens.length,1);const old=f.opens[0];f.card.open=false;assert.equal(old.isCurrent(),false);f.card.open=true;f.api.sync();const fresh=button.onclick({isTrusted:true,currentTarget:button});assert.equal(f.opens.length,2);const now=f.opens[1];assert(now.isCurrent());f.deferred[0]('opened');await first;assert(now.isCurrent());assert.equal(button.attrs['aria-busy'],'true');old.onSettled();assert(now.isCurrent());f.deferred[1]('opened');await fresh;assert(!button.disabled);assert(now.isCurrent());now.onSettled();assert.equal(button.attrs['aria-busy'],'false');assert.equal(now.isCurrent(),false);});
 await t.test('Untrusted or different button cannot invoke Original',async()=>{const f=fixture(),button=f.button();await button.onclick();await button.onclick({isTrusted:false,currentTarget:button});await button.onclick({isTrusted:true,currentTarget:new Node(f.d,'button')});assert.equal(f.opens.length,0);});
 await t.test('Detached or retired Original retained handler cannot invoke owning callback',async()=>{const f=fixture(),button=f.button(),handler=button.onclick;f.api.stop();await handler({isTrusted:true,currentTarget:button});assert.equal(f.opens.length,0);assert.equal(f.calls[0].isCurrent(),false);});
 await t.test('Owner may settle before opened acknowledgement without reviving or clearing a fresh token',async()=>{const f=fixture({pending:true}),button=f.button(),one=button.onclick({isTrusted:true,currentTarget:button});const old=f.opens[0];old.onSettled();assert.equal(old.isCurrent(),false);const two=button.onclick({isTrusted:true,currentTarget:button});assert.equal(f.opens.length,2);const fresh=f.opens[1];f.deferred[0]('opened');await one;assert(fresh.isCurrent());f.deferred[1]('uncertain');await two;assert.equal(fresh.isCurrent(),false);assert.equal(button.attrs['aria-busy'],'false');});
 for(const answer of ['unavailable','uncertain'])await t.test('Exact owner may settle before '+answer+' without suppressing the latest current notice',async()=>{
  const f=fixture({pending:true}),button=f.button(),pending=button.onclick({isTrusted:true,currentTarget:button}),op=f.opens[0];op.onSettled();assert.equal(op.isCurrent(),false);assert.equal(button.attrs['aria-busy'],'false');
  f.deferred[0](answer);await pending;const status=f.card.children.find(n=>n.attrs.role==='status');assert.equal(status.hidden,false);assert.equal(status.textContent,answer==='uncertain'?'Home-Assistant-Originaldialog nicht bestätigt. Kein weiterer Dialog geöffnet.':'Home-Assistant-Originaldialog nicht verfügbar.');assert.equal(op.isCurrent(),false);assert.equal(button.disabled,false);
 });
 await t.test('Settled old denial cannot overwrite a newer operation or a collapsed and reopened card',async()=>{
  for(const reopen of [false,true]){const f=fixture({pending:true}),button=f.button(),pending=button.onclick({isTrusted:true,currentTarget:button}),op=f.opens[0],status=f.card.children.find(n=>n.attrs.role==='status');op.onSettled();
   let fresh=null;if(reopen){f.card.open=false;f.api.sync();f.card.open=true;f.api.sync();}else fresh=button.onclick({isTrusted:true,currentTarget:button});
   f.deferred[0]('uncertain');await pending;assert.equal(status.hidden,true);assert.equal(status.textContent,'');assert.equal(op.isCurrent(),false);
   if(fresh){assert(f.opens[1].isCurrent());assert.equal(button.attrs['aria-busy'],'true');op.onSettled();assert(f.opens[1].isCurrent());f.deferred[1]('unavailable');await fresh;assert.equal(status.hidden,false);assert.match(status.textContent,/nicht verfügbar/);}
  }
 });
 await t.test('Unconfirmed Original ends only its own operation and displays neutral status',async()=>{const f=fixture({pending:true}),button=f.button(),one=button.onclick({isTrusted:true,currentTarget:button});f.deferred[0]('unavailable');await one;assert.equal(f.opens[0].isCurrent(),false);assert.equal(button.attrs['aria-busy'],'false');assert.match(f.card.children.find(n=>n.attrs.role==='status').textContent,/nicht verfügbar/);});

 const directMount=async selection=>{
  const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,mountDirectStockHabitusInventory:mount}=await lib;
  const f=directFixture();f.input.entities.push({entity_id:id,labels:['office']});f.input.states.push({entity_id:id,state:'off',attributes:{}});
  const source=await capture(f.facade,()=>true),d=doc(),outer=new Node(d,'section'),host=new Node(d,'main');
  outer.parentNode=d;d.children.push(outer);outer.append(host);
  let live=true,active=true,watched=0,stopped=0,draw=null,retire=null,reads=0,leaseChecks=0,retireDuringRead=false;
  const current=()=>{leaseChecks++;return live;},pub=()=>freeze({...project(source,f.states()),current}),controls=[],originals=[],nodes=[];
  const facade={panelContract:{appDirect:true,mode:'stock'},readDirectStockPublication(){reads++;if(retireDuringRead){live=false;retire();return null;}return pub();},
   watchDirectStockPublication(onChange,onRetire){watched++;draw=onChange;retire=onRetire;return{stop(){stopped++;}};},
   mountDirectStockControl(args){controls.push(args);const n=new Node(d,'div');nodes.push(n);return n;},
   openDirectStockOriginal(args){originals.push(args);return Promise.resolve('opened');},
   callWS(){assert.fail('selected direct stock presentation does not issue a request');}};
  const dispose=mount(host,{facade,active:()=>active,selectedAnchor:selection});
  const content=host.children[1],zone=content.children.find(row=>row.children[0].textContent.toLowerCase().includes('office')),
   card=zone.children[1].children.find(li=>li.children[0].children.some(c=>c.localName==='code'&&c.textContent===id)).children[0];
  return {f,d,outer,host,content,zone,card,controls,originals,nodes,pub,draw:()=>draw(pub()),revoke:()=>{live=false;retire();},deactivate:()=>{active=false;},retireOnRead:()=>{retireDuringRead=true;},dispose,
   counts:()=>({reads,leaseChecks,watched,stopped,wire:f.calls.length}),open:()=>{card.open=true;card.events.get('toggle')?.();},close:()=>{card.open=false;card.events.get('toggle')?.();},
   button:()=>card.children.find(c=>c.localName==='button')};
 };
 await t.test('Actual selected inventory card owns one existing delivery, explicit open and trusted Original through modal close',async()=>{
  const f=await directMount('binary_sensor.office');assert.equal(f.controls.length,0);assert.equal(f.originals.length,0);assert.equal(f.counts().watched,1);assert.equal(f.counts().wire,3);
  assert(f.button());assert.equal(f.button().disabled,true);const card=f.card;f.open();assert.equal(f.controls.length,1);assert.equal(f.controls[0].entity,id);assert(f.controls[0].isCurrent());assert.equal(f.controls[0].anchor,'binary_sensor.office');
  f.f.input.states.find(s=>s.entity_id===id).state='on';f.draw();assert.equal(f.content.children[0],f.zone);assert.equal(f.zone.children[1].children.find(li=>li.children[0]===card)?.children[0],card);assert.equal(f.controls.length,1);assert(f.nodes[0].isConnected);assert(f.controls[0].isCurrent());assert.match(card.children[1].textContent,/Ein/);
  const event={isTrusted:true,currentTarget:f.button()};await f.button().onclick(event);assert.equal(f.originals.length,1);const op=f.originals[0];assert.equal(op.event,event);assert.equal(op.opener,f.button());assert(op.isCurrent());assert.equal(f.button().attrs['aria-busy'],'true');
  await f.button().onclick(event);assert.equal(f.originals.length,1);f.button().focus();assert.equal(f.d.activeElement,f.button());op.onSettled();assert.equal(op.isCurrent(),false);assert.equal(f.button().attrs['aria-busy'],'false');
  f.close();assert.equal(f.controls[0].isCurrent(),false);assert(!f.nodes[0].isConnected);f.open();assert.equal(f.controls.length,2);assert(f.controls[1].isCurrent());
  f.revoke();assert.equal(f.content.children.length,0);assert.equal(f.controls[1].isCurrent(),false);f.draw();assert.equal(f.content.children.length,0);
  f.dispose();assert.equal(f.counts().stopped,1);assert.equal(f.counts().watched,1);assert.equal(f.counts().wire,3);
 });
 await t.test('Actual overview inventory remains passive even with owning callbacks and an open member card',async()=>{
  const f=await directMount(null);assert.equal(f.button(),undefined);f.zone.open=true;f.open();f.draw();assert.deepEqual(f.controls,[]);assert.deepEqual(f.originals,[]);assert.equal(f.counts().reads,1);assert.equal(f.counts().wire,3);f.dispose();assert.equal(f.counts().stopped,1);
 });
 await t.test('Actual closed selected cards do no per-member full projection until deliberate open',async()=>{
  const f=await directMount('binary_sensor.office');assert.equal(f.zone.children[1].children.length,2);assert.equal(f.counts().reads,1);assert.equal(f.counts().leaseChecks,1);
  for(const value of ['21','22','23']){f.f.input.states.find(s=>s.entity_id==='sensor.shared').state=value;f.draw();}
  assert.equal(f.counts().reads,1);assert.equal(f.counts().leaseChecks,4);assert.equal(f.controls.length,0);assert(f.button().disabled);
  f.open();assert.equal(f.controls.length,1);assert(f.controls[0].isCurrent());assert(f.counts().reads>1);assert(f.counts().leaseChecks>4);
  const original=f.controls[0];f.close();const before=f.counts();assert.equal(original.isCurrent(),false);
  f.draw();f.draw();assert.equal(f.counts().reads,before.reads);assert.equal(f.counts().leaseChecks,before.leaseChecks+2);assert.equal(f.counts().wire,3);
  f.revoke();assert.equal(f.content.children.length,0);f.dispose();assert.equal(f.counts().stopped,1);
 });
 await t.test('Actual owner retirement during local refresh cannot leave a partial selected card or throw',async()=>{
  const f=await directMount('binary_sensor.office');f.open();const old=f.controls[0];f.retireOnRead();f.draw();assert.equal(f.content.children.length,0);assert.equal(old.isCurrent(),false);assert.equal(f.controls.length,1);f.dispose();assert.equal(f.counts().stopped,1);assert.equal(f.counts().wire,3);
 });
 await t.test('Actual selected route card transplantation and disposed route retire exact retained callbacks',async()=>{
  const f=await directMount('binary_sensor.office');f.open();const old=f.controls[0],button=f.button(),retained=button.onclick,li=f.card.parentNode,list=li.parentNode;
  f.zone.append(li);assert.equal(old.isCurrent(),false);list.append(li);assert.equal(old.isCurrent(),false);await retained({isTrusted:true,currentTarget:button});assert.equal(f.originals.length,0);
  f.dispose();assert.equal(f.counts().stopped,1);assert.equal(f.counts().wire,3);
  const g=await directMount('binary_sensor.office');g.open();const old2=g.controls[0],original=g.button(),retained2=original.onclick;await retained2({isTrusted:true,currentTarget:original});assert(g.originals[0].isCurrent());
  g.dispose();assert.equal(old2.isCurrent(),false);assert.equal(g.originals[0].isCurrent(),false);g.originals[0].onSettled();await retained2({isTrusted:true,currentTarget:original});assert.equal(g.originals.length,1);assert.equal(g.counts().stopped,1);assert.equal(g.counts().wire,3);
 });

 const groupPlan=(ids,mode='valid')=>{
  const groups=[];
  for(const [device,list] of [['a'.repeat(32),['light.fixture','switch.fixture','sensor.shared','switch.kitchen']],['b'.repeat(32),['sensor.aux','sensor.aux2']]]){
   const entities=list.filter(id=>ids.includes(id));if(entities.length>1)groups.push({id:device,name:'Tisch',entities});
  }
  const picked=new Set(groups.flatMap(g=>g.entities));
  const plan={devices:groups,ungrouped:ids.filter(id=>!picked.has(id))};
  if(mode==='moved'&&groups.length)groups[0].id='c'.repeat(32);
  if(mode==='renamed'&&groups.length)groups[0].name='Anderer Tisch';
  return plan;
 };
 const groupedFixture=async(selection='binary_sensor.office',options={})=>{
  const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,mountDirectStockHabitusInventory:mount,directStockDeviceLayout:validate}=await lib;
  const f=directFixture();const add=(entity,labels,state,attributes={})=>{f.input.entities.push({entity_id:entity,labels});f.input.states.push({entity_id:entity,state,attributes});};
  add('light.fixture',['office'],'off');add('switch.fixture',['office'],'on');add('sensor.aux',['office'],'12',{unit_of_measurement:'°C'});add('sensor.aux2',['office'],'37',{unit_of_measurement:'%'});add('sensor.free',['office'],'19',{unit_of_measurement:'°C',friendly_name:'Z sensor'});add('switch.kitchen',['kitchen'],'off');
  if(options.windows){
   const contact={device_class:'window'};
   add('binary_sensor.nord',['office'],'on',contact);
   add('binary_sensor.sued',['kitchen'],'off',{...contact});
   add('binary_sensor.shared_window',['office','kitchen'],'on',{...contact});
   add('binary_sensor.door',['kitchen'],'on',{friendly_name:'Fenster',device_class:'door'});
   add('binary_sensor.wrapper',['kitchen'],'on',{...contact,entity_id:['binary_sensor.nord']});
   add('sensor.window',['kitchen'],'on',{...contact});
   add('binary_sensor.foreign',[],'on',{...contact});
   add('binary_sensor.hidden',['kitchen'],'on',{...contact});f.input.entities.at(-1).hidden_by='user';
  }
  if(options.house)add('switch.house_shared',['office','kitchen'],'unknown',{device_class:'outlet'});
  if(options.sharedMedia){add('media_player.sonos_move',['office','kitchen'],'playing',{friendly_name:'Sonos Move',volume_level:.2});
   add('switch.soundcloud',['office','kitchen'],'on',{friendly_name:'SoundCloud',device_class:'switch'});
   add('media_player.fire_tv',['office'],'playing',{friendly_name:'Fire TV'});}
  if(options.homonyms){
   f.input.states.find(s=>s.entity_id==='light.fixture').attributes.friendly_name='Decke';
   add('light.east',['office'],'on',{friendly_name:options.peerName??'Decke'});
   if(options.reserve)add('light.natural',['office'],'off',{friendly_name:options.reserve});
  }
  if(options.cameras){add('camera.one',['office'],'idle',{supported_features:2});add('camera.two',['office'],'idle',{supported_features:2});add('camera.kitchen',['kitchen'],'idle',{supported_features:2});
   if(options.cameraShared)add('camera.shared',['office','kitchen'],'idle',{supported_features:2});}
  f.input.states.find(s=>s.entity_id==='sensor.shared').state='0';
  if(options.summary){f.input.states.find(s=>s.entity_id==='sensor.shared').attributes.device_class='illuminance';
   const temperature=f.input.states.find(s=>s.entity_id==='sensor.free');temperature.state='18.75';temperature.attributes.device_class='temperature';f.input.states.find(s=>s.entity_id==='light.fixture').state='on';}
  const source=await capture(f.facade,()=>true),d=doc(),outer=new Node(d,'section'),host=new Node(d,'main');
  if(options.width)d.defaultView.innerWidth=options.width;
  d.defaultView.PilotSuiteWorkspaceModel=require('../pilotsuite/web/workspace-model.js');
  if(options.displayLabels!==false)d.defaultView.PilotSuiteNativeHabitusLayout=displayLayout;
  outer.parentNode=d;d.children.push(outer);outer.append(host);
  if(options.mini){
   const observers=[];
   d.defaultView.MutationObserver=class{
    constructor(callback){this.callback=callback;this.targets=new Set();this.records=[];observers.push(this);}
    observe(target,options){assert.deepEqual(options,{childList:true});this.targets.add(target);}
    takeRecords(){return this.records.splice(0);}
    disconnect(){this.targets.clear();this.records=[];}
   };
   // Pending exact childList records. The async import continuation must
   // takeRecords even if mutation delivery has not run yet.
   d.miniObserveRemoval=(node,parent)=>{for(const observer of observers)if(observer.targets.has(parent))
    observer.records.push({type:'childList',target:parent,removedNodes:[node]});};
  }
  const cameraCalls=[],cameraOrder=[],cameraObservers=[];
  if(options.cameras&&options.observer!==false)d.defaultView.IntersectionObserver=class{
   constructor(callback,options){this.callback=callback;this.options=options;this.nodes=[];this.stopped=false;cameraObservers.push(this);}
   observe(node){this.nodes.push(node);}
   disconnect(){this.stopped=true;}
  };
  let live=true,active=true,mode=options.mode??'valid',complete=options.complete??true,watched=0,stopped=0,reads=0,checks=0,draw=null,retire=null;
  const current=()=>{checks++;options.houseLeaseHook?.(checks);return live;},controls=[],originals=[],nodes=[];
  let houseWitness=null;
  const pub=()=>{
   const base=project(source,f.states()),zones=base.zones.map(zone=>{
    const row={...zone};
    if(options.sharedMedia&&zone.id==='binary_sensor.kitchen'&&options.sharedOutside?.()===false)
     row.members=freeze(row.members.filter(member=>!['media_player.sonos_move','switch.soundcloud'].includes(member.id)));
    if(mode!=='absent'){
     const plan=groupPlan(row.members.map(m=>m.id),mode);
     if(options.miniPair&&zone.id==='binary_sensor.office'){
      plan.devices[0].entities=plan.devices[0].entities.filter(id=>id!=='switch.fixture');
      plan.devices[1].entities.push('switch.fixture');
     }
     if(mode==='duplicate'&&plan.devices.length)plan.devices.push({...plan.devices[0]});
     if(mode==='overlap'&&plan.devices.length)plan.ungrouped.push(plan.devices[0].entities[0]);
     if(mode==='missing'&&plan.devices.length)plan.devices[0].entities.pop();
     if(mode==='foreign'&&plan.devices.length)plan.devices[0].entities[0]='sensor.foreign';
     if(mode==='getter')Object.defineProperty(row,'devicePlan',{enumerable:true,get(){assert.fail('never invoke owner-plan getter');}});
     else if(mode==='arraygetter'&&plan.devices.length){Object.defineProperty(plan.devices[0].entities,'0',{enumerable:true,get(){assert.fail('never invoke group member getter');}});row.devicePlan=plan;}
     else if(mode==='arrayextra'&&plan.devices.length){plan.devices.extra=true;row.devicePlan=plan;}
     else if(mode==='badname'&&plan.devices.length){plan.devices[0].name='Tisch\u202e';row.devicePlan=plan;}
     else row.devicePlan=plan;
    }
    return freeze(row);
   });
   if(options.house&&complete&&base.completeRoster&&!houseWitness){
    const controls=[
     {entity:'light.fixture',group:1},{entity:'switch.fixture',group:2},
     {entity:'switch.kitchen',group:2},{entity:'switch.house_shared',group:null}].map(freeze);
    houseWitness=freeze({controls:freeze(controls),omittedByZone:freeze([
     freeze({anchor:'binary_sensor.office',count:1}),freeze({anchor:'binary_sensor.kitchen',count:0})]),omittedUnion:1});
   }
   const extra=options.house&&complete&&base.completeRoster?{houseWitness:options.houseMode==='bad'?freeze({...houseWitness,omittedUnion:2}):houseWitness}:{};
   return freeze({...base,zones:freeze(zones),completeRoster:complete&&base.completeRoster,current,...extra});
  };
  const facade={panelContract:{appDirect:true,mode:'stock'},readDirectStockPublication(){reads++;return pub();},
   watchDirectStockPublication(fn,off){watched++;draw=fn;retire=off;return{stop(){stopped++;}};},
   mountDirectStockControl(args){controls.push(args);const n=new Node(d,'div');nodes.push(n);return n;},
   openDirectStockOriginal(args){originals.push(args);return Promise.resolve('opened');},
   callWS(){assert.fail('grouped presentation does not issue a request');}};
  if(options.cameras&&options.cameraCallback!==false)facade.mountDirectStockCamera=args=>{
   const node=new Node(d,'section'),call={args,node,activations:0,disposals:0,syncs:0,localMedia:false};cameraCalls.push(call);cameraOrder.push('mount:'+args.entity);
   assert.equal(node.isConnected,false);
   const result={node,activate(){
    call.activations++;cameraOrder.push('activate:'+args.entity);assert.equal(node.isConnected,true);assert(args.isCurrent());
    if(options.cameraMode==='activation-false')return false;
    call.localMedia=true;return true;
   },dispose(){
    call.disposals++;cameraOrder.push('dispose:'+args.entity);assert.equal(args.isCurrent(),false);call.connectedAtDispose=node.isConnected;call.localMedia=false;options.afterDispose?.();
    return options.cameraMode!=='dispose-false';
   },sync(){call.syncs++;return args.isCurrent();}};
   if(options.cameraMode==='getter'){Object.defineProperty(result,'activate',{enumerable:true,get(){assert.fail('never invoke camera lifecycle getter');}});}
   if(options.cameraMode==='connected')outer.append(node);
   return freeze(result);
  };
  const dispose=mount(host,{facade,active:()=>active,selectedAnchor:selection,onSelect:options.onSelect,onHouseReview:options.onHouseReview,...(options.mini?{mini:options.mini}:{})}),content=host.children[1];
  const zone=which=>content.children.find(row=>row.children[0].textContent.toLowerCase().includes(which));
  const allNodes=node=>[node,...node.children.flatMap(allNodes)];
  const members=node=>allNodes(node).filter(c=>c.localName==='details'&&c.children.some(n=>n.localName==='code'));
  const memberId=card=>card.children.find(n=>n.localName==='code').textContent;
  const card=(which,entity)=>members(zone(which)).find(n=>memberId(n)===entity);
  const groups=which=>zone(which).children[1].children.filter(n=>n.attrs['data-ps-stock-device-group']==='true');
  const open=(which,entity)=>{const c=card(which,entity);c.open=true;c.events.get('toggle')?.();return c;};
  const button=c=>c.children.find(n=>n.localName==='button');
  return {f,d,host,outer,content,zone,groups,members,memberId,card,open,button,pub,validate,controls,originals,nodes,dispose,cameraCalls,cameraOrder,cameraObservers,facade,
   cameraVisible:(...cards)=>{for(const observer of cameraObservers)if(!observer.stopped)observer.callback(cards.map(target=>({target,isIntersecting:true,intersectionRatio:1})));},
   cameraReport:(target,isIntersecting,intersectionRatio)=>{for(const observer of cameraObservers)if(!observer.stopped)observer.callback([{target,isIntersecting,intersectionRatio}]);},
   draw:()=>{const publication=pub();draw(publication);return publication;},setMode:x=>{mode=x;},complete:x=>{complete=x;},revoke:()=>{live=false;retire();},deactivate:()=>{active=false;},
   counts:()=>({reads,checks,watched,stopped,wire:f.calls.length})};
 };
 const findStockTools=f=>{
  const tools=f.content.children.find(n=>n.attrs['data-ps-stock-search']==='true');
  assert(tools,'current direct inventory search is mounted');
  const [label,...controls]=tools.children,input=label.children[0],count=controls.pop(),reset=controls.pop();
  assert.equal(input.type,'search');assert.equal(count.attrs['aria-live'],'polite');
  const type=value=>{input.value=value;input.oninput();};
  return {input,type,count,reset,presence:controls[0],windows:controls[1]};
 };
 const searchClick=button=>button.onclick({isTrusted:true,currentTarget:button});
 for(const width of [320,1280])await t.test('Stock window filter uses only current on reports from uniquely assigned contacts at '+width,async()=>{
  const f=await groupedFixture(null,{windows:true,width,onSelect(){assert.fail('filter must not navigate');}});
  const {input,type,count,reset,presence,windows}=findStockTools(f),office=f.zone('office'),kitchen=f.zone('kitchen');
  const contact=f.f.input.states.find(row=>row.entity_id==='binary_sensor.nord'),coverage=office.children[0].children[1];
  assert.equal(windows?.textContent,'Nur offene Fenster');assert.equal(windows.attrs['aria-pressed'],'false');
  const before=f.counts();searchClick(windows);assert.equal(windows.attrs['aria-pressed'],'true');
  assert(!office.hidden&&kitchen.hidden);assert.equal(count.textContent,'1 von 2 Zonen · 8 von 15 Karten');
  assert(coverage.children.some(n=>n.textContent==='Fenster offen gemeldet'));
  type('tisch');assert(!office.hidden&&kitchen.hidden);searchClick(presence);assert(office.hidden&&kitchen.hidden);
  searchClick(presence);type('');assert.deepEqual(f.counts(),before);
  office.open=true;f.button(office).focus();contact.state='off';f.draw();
  assert(office.hidden&&kitchen.hidden);assert.equal(f.d.activeElement,input);
  assert.equal(count.textContent,'0 von 2 Zonen · 0 von 15 Karten');
  for(const [state,attributes] of [['unknown',{}],['unavailable',{}],['open',{}],['on',{restored:true}],
    ['on',{assumed_state:true}],['on',{device_class:'opening'}],['on',{device_class:undefined}]]){
   contact.state=state;contact.attributes={device_class:'window',...attributes};f.draw();
   assert(office.hidden&&kitchen.hidden);assert.match(count.textContent,/In 1 von 2 Zonen fehlen eindeutige Fenstermeldungen/);
   assert(!coverage.children.some(n=>n.textContent==='Fenster offen gemeldet'));
  }
  contact.attributes={device_class:'window',restored:false,assumed_state:false};f.draw();
  assert(!office.hidden&&kitchen.hidden);assert.equal(f.d.activeElement,input);
  searchClick(reset);assert.equal(windows.attrs['aria-pressed'],'false');assert(!office.hidden&&!kitchen.hidden);
  assert.equal(count.textContent,'2 von 2 Zonen · 15 von 15 Karten');
  assert.equal(f.counts().wire,3);assert.equal(f.counts().watched,1);assert.equal(f.counts().reads,before.reads);
  assert.equal(f.controls.length+f.originals.length,0);
  f.revoke();searchClick(windows);assert(!windows.isConnected);assert.equal(f.content.children.length,0);f.dispose();
 });
 await t.test('Stock window filter explains missing sources or incomplete membership without claiming closure',async()=>{
  for(const options of [{},{windows:true,complete:false}]){
   const f=await groupedFixture(null,options),{windows,count,reset}=findStockTools(f);assert(windows);
   const before=f.counts();searchClick(windows);
   assert(f.zone('office').hidden&&f.zone('kitchen').hidden);
   assert.match(count.textContent,/In 2 von 2 Zonen fehlen eindeutige Fenstermeldungen/);
   assert.doesNotMatch(count.textContent,/geschlossen/i);searchClick(reset);
   assert(!f.zone('office').hidden&&!f.zone('kitchen').hidden);assert.deepEqual(f.counts(),before);f.dispose();
  }
 });
 for(const width of [320,1280])await t.test('Stock finder current grouped names, exact roster, presence and zero-hit focus at '+width,async()=>{
  const selected=[],f=await groupedFixture(null,{onSelect:id=>selected.push(id),width});
  const {input,type,count,reset,presence}=findStockTools(f),office=f.zone('office'),kitchen=f.zone('kitchen');
  const light=f.card('office','light.fixture'),aux=f.card('office','sensor.aux'),before=f.counts();
  type('  OfFícE   TÍSCH light.fixture  ');
  assert.equal(count.textContent,'1 von 2 Zonen · 1 von 8 Karten');assert(!office.hidden&&kitchen.hidden);
  assert(!light.parentNode.hidden&&aux.parentNode.hidden&&aux.parentNode.parentNode.parentNode.hidden);
  assert.equal(f.card('office','light.fixture'),light);
  type('sensor.hidden');assert.equal(count.textContent,'0 von 2 Zonen · 0 von 8 Karten');assert(office.hidden&&kitchen.hidden);
  type('sensor.shared');assert.equal(count.textContent,'2 von 2 Zonen · 2 von 8 Karten');
  searchClick(presence);assert(!kitchen.hidden&&office.hidden);assert.equal(presence.attrs['aria-pressed'],'true');
  assert.deepEqual(f.counts(),before);kitchen.open=true;f.button(kitchen).focus();
  f.f.input.states.find(s=>s.entity_id==='binary_sensor.kitchen').state='unknown';f.draw();
  assert.equal(count.textContent,'0 von 2 Zonen · 0 von 8 Karten');assert.equal(f.d.activeElement,input);
  searchClick(reset);assert.equal(input.value,'');assert.equal(presence.attrs['aria-pressed'],'false');
  assert.equal(count.textContent,'2 von 2 Zonen · 8 von 8 Karten');assert(!office.hidden&&!kitchen.hidden&&!aux.parentNode.hidden);
  assert.equal(f.d.activeElement,input);assert.deepEqual(selected,[]);assert.equal(f.controls.length+f.originals.length,0);
  assert.equal(f.counts().wire,3);assert.equal(f.counts().watched,1);
  f.revoke();const other=new Node(f.d,'button');f.outer.append(other);other.focus();searchClick(reset);
  assert.equal(f.d.activeElement,other);assert(!input.isConnected);f.dispose();
 });
 await t.test('Stock finder exact zone transfer, same grouped Original opener and context, no read on search',async()=>{
  const {mountDirectStockHabitusInventory:mount}=await lib,anchor='binary_sensor.office';
  let choice=null;
  const f=await groupedFixture(null,{homonyms:true,onSelect:id=>{choice=id;f.dispose();}});
  const overview=findStockTools(f),query='office Tisch decke',zone=f.zone('office');
  overview.type(query);zone.open=true;searchClick(f.button(zone));assert.equal(choice,anchor);
  const again=selectedAnchor=>mount(f.host,{facade:f.facade,selectedAnchor,onSelect(){}});
  const dispose=again(choice),content=f.host.children[1],finder=findStockTools({content});
  assert.equal(finder.input.value,query);assert.equal(finder.count.textContent,'1 von 7 Karten · Geöffnete Karten bleiben sichtbar.');
  const rows=f.members(content),card=rows.find(n=>f.memberId(n)==='light.fixture'),peer=rows.find(n=>f.memberId(n)==='light.east');
  assert.equal(peer.parentNode.attrs['data-ps-stock-miss'],'true');assert.equal(f.controls.length+f.originals.length,0);
  const before=f.counts();finder.type('decke');assert.equal(finder.count.textContent,'2 von 7 Karten · Geöffnete Karten bleiben sichtbar.');
  finder.type(query);assert.deepEqual(f.counts(),before);
  card.open=true;card.events.get('toggle')();const original=f.button(card);original.focus();await searchClick(original);
  assert.equal(f.originals.length,1);assert.equal(f.originals[0].entity,'light.fixture');assert(f.originals[0].isCurrent());
  f.draw();f.originals[0].onSettled();assert.equal(f.button(card),original);assert.equal(f.d.activeElement,original);
  assert.equal(finder.input.value,query);assert.equal(f.counts().wire,3);
  searchClick(finder.reset);assert.equal(f.d.activeElement,finder.input);assert.equal(finder.input.value,'');
  assert.equal(finder.count.textContent,'7 von 7 Karten');assert.equal(f.controls.length,1);dispose();
  const back=again(null);assert.equal(findStockTools({content:f.host.children[1]}).input.value,query);back();
  const other=await groupedFixture(null,{onSelect(){}});assert.equal(findStockTools(other).input.value,'');other.dispose();
 });
 for(const mode of ['detached','reparented'])await t.test('Stock finder stale '+mode+' host cannot overwrite the same lease while the outer section stays active',async()=>{
  const {mountDirectStockHabitusInventory:mount}=await lib,f=await groupedFixture(null);
  const {input,type,reset,count}=findStockTools(f),prior=input.oninput,foreign=new Node(f.d,'section');
  type('office');const before=f.counts(),caption=count.textContent;
  f.outer.append(foreign);foreign.focus();f.host.remove();if(mode==='reparented')foreign.append(f.host);
  assert(f.outer.isConnected);assert.equal(input.isConnected,mode==='reparented');
  input.value='kitchen';prior();
  f.outer.append(f.host);assert(input.isConnected);
  searchClick(reset);input.value='kitchen';prior();assert.deepEqual(f.counts(),before);
  const active=f.d.activeElement,previous=count.textContent;f.dispose();
  const stop=mount(f.host,{facade:f.facade}),restored=findStockTools({content:f.host.children[1]});
  assert.equal(restored.input.value,'office');assert.equal(previous,caption);assert.equal(active,foreign);
  assert.equal(f.counts().wire,3);assert.equal(f.controls.length+f.originals.length,0);stop();
 });
 await t.test('Stock finder filters only zone entries, preserving House totals and scoped filter reset',async()=>{
  const f=await groupedFixture(null,{house:true}),panel=f.content.children[0],before=panel.textContent;
  assert.equal(panel.attrs['data-ps-stock-house-overview'],'true');
  const tools=findStockTools(f),counts=f.counts();tools.type('office');searchClick(tools.presence);
  assert(f.zone('office').hidden&&f.zone('kitchen').hidden);
  assert.equal(panel.textContent,before);assert(!panel.hidden);assert.deepEqual(f.counts(),counts);
  searchClick(tools.reset);assert(!f.zone('office').hidden&&!f.zone('kitchen').hidden);
  assert.equal(f.d.activeElement,tools.input);assert.deepEqual(f.counts(),counts);f.dispose();
 });
 await t.test('Stock finder reflow never auto-opens a camera, explicit selection keeps its existing lifecycle',async()=>{
  const f=await groupedFixture('binary_sensor.office',{cameras:true}),{type,reset}=findStockTools(f);
  const card=f.card('office','camera.one');type('camera.one');f.cameraVisible(card);
  assert.equal(f.cameraCalls.length,0);assert(!card.open);
  searchClick(reset);f.cameraVisible(card);assert.equal(f.cameraCalls.length,0);
  f.open('office','camera.one');assert.equal(f.cameraCalls.length,1);assert(f.cameraCalls[0].args.isCurrent());
  assert.equal(f.counts().wire,3);f.dispose();assert.equal(f.cameraCalls[0].disposals,1);
 });
 await t.test('Stock finder follows current display names, never searches live values or transfers to another zone',async()=>{
  const f=await groupedFixture(null,{onSelect:()=>f.dispose(),homonyms:true,peerName:'Straße'});
  const {type,count}=findStockTools(f),zone=f.zone('office');
  type('strasse');assert.equal(count.textContent,'1 von 2 Zonen · 1 von 9 Karten');
  f.f.input.states.find(s=>s.entity_id==='light.east').attributes.friendly_name='Flur';f.draw();
  assert(zone.hidden);type('37');assert(zone.hidden);type('flur');assert(!zone.hidden);
  zone.open=true;searchClick(f.button(zone));
  const {mountDirectStockHabitusInventory:mount}=await lib;
  const stop=mount(f.host,{facade:f.facade,selectedAnchor:'binary_sensor.kitchen'});
  assert(!f.host.children[1].children.some(n=>n.hidden));assert.equal(f.originals.length+f.controls.length,0);stop();
 });
 const miniFixture=async(selection='binary_sensor.office',{complete=true,miniPair=false,takeReturnPose=null,cameras=false,cameraShared=false,houseLeaseHook=null}={})=>{
  const mounts=[],opens=[],updates=[],disposals=[];let loads=0,resolveLoad;
  const module={mountDirectStockMini(node,options){
   const record={node,options};mounts.push(record);
   const inner=node.ownerDocument.createElement('div');node.replaceChildren(inner);
   assert.equal(node.isConnected,true);assert.equal(options.active(),true);
   return Object.freeze({update(publication){updates.push(publication);return options.active()===true;},
    dispose(){disposals.push(record);assert.equal(options.active(),false);node.replaceChildren();}});
  }};
  const mini=Object.freeze({takeReturnPose,load(){loads++;return new Promise(resolve=>{resolveLoad=resolve;});},
   openFull(request,publication,isCurrent){assert.equal(isCurrent(),true);opens.push({request,publication});return true;}});
  const f=await groupedFixture(selection,{mini,complete,miniPair,cameras,cameraShared,houseLeaseHook});return {...f,mounts,opens,updates,disposals,loads:()=>loads,
   resolve:async()=>{resolveLoad?.(module);await new Promise(ok=>setImmediate(ok));}};
 };
 await t.test('Full return uses only the live Mini publication and is inert after retirement',async()=>{
  let seen=null;
  const f=await miniFixture(undefined,{takeReturnPose:(p,current)=>{assert(current());seen=p;return 'present';}});
  const latest=f.draw();await f.resolve();
  const take=f.mounts[0].options.takeReturnPose;
  assert.equal(take(),'present');assert.equal(seen,latest);seen=null;
  f.dispose();assert.equal(take(),null);assert.equal(seen,null);assert.equal(f.counts().wire,3);
 });
 await t.test('Selected Mini is one existing local renderer below device cards, gets exact latest frozen delivery and no extra HA read/watch',async()=>{
  const f=await miniFixture(),zone=f.zone('office'),list=zone.children[1],card=f.card('office','light.fixture'),before=f.counts();
  assert.equal(f.loads(),1);assert.equal(f.mounts.length,0);
  const latest=f.draw();assert(Object.isFrozen(latest));await f.resolve();
  assert.equal(f.mounts.length,1);const {node,options}=f.mounts[0];assert.equal(node.parentNode,zone);
  assert(zone.children.indexOf(node)>zone.children.indexOf(list));assert.equal(options.selectedAnchor,'binary_sensor.office');
  assert.equal(options.facade,f.facade);assert.equal(f.updates.length,1);assert.equal(f.updates[0],latest);
  const next=f.draw();assert.equal(f.updates.at(-1),next);assert.equal(f.loads(),1);assert.equal(f.mounts.length,1);
  assert.equal(options.onFocusDevices('binary_sensor.kitchen'),false);assert.equal(options.onFocusDevices('binary_sensor.office'),true);
  assert.equal(f.d.activeElement,list);assert.equal(f.card('office','light.fixture'),card);
  assert.equal(f.counts().reads,before.reads);assert.equal(f.counts().watched,1);assert.equal(f.counts().wire,3);
  assert.equal(options.onOpenFull(Object.freeze({anchor:'binary_sensor.kitchen',pose:null})),false);
  assert.equal(options.onOpenFull(Object.freeze({anchor:'binary_sensor.office',pose:Object.freeze({yaw:0,pitch:0,distance:5,panX:0,panY:0})})),true);
  assert.equal(f.opens.length,1);assert.equal(f.opens[0].publication,next);assert.deepEqual(f.opens[0].request,{anchor:'binary_sensor.office',pose:{yaw:0,pitch:0,distance:5,panX:0,panY:0}});
  assert.equal(options.onOpenFull(Object.freeze({anchor:'binary_sensor.office',pose:null})),false);
  const detail=f.open('office','light.fixture'),original=f.button(detail);await original.onclick({isTrusted:true,currentTarget:original});
  assert.equal(f.originals.length,1);assert.equal(f.originals[0].entity,'light.fixture');f.originals[0].onSettled();
  f.dispose();assert.equal(f.disposals.length,1);assert.equal(options.active(),false);assert.equal(f.counts().stopped,1);
 });
 await t.test('Mini sensor selection opens and focuses only its existing zone card without reading history or invoking Original',async()=>{
  const f=await miniFixture();await f.resolve();
  const {onFocusDevices:focus}=f.mounts[0].options,a='binary_sensor.office',id='sensor.aux';
  const card=f.card('office',id),other=f.card('office','sensor.aux2'),original=f.button(card),before=f.counts();
  assert.equal(focus('binary_sensor.kitchen',id),false);assert.equal(focus(a,'sensor.foreign'),false);assert.equal(focus(a,'light.fixture'),false);
  assert.equal(focus(a,id),true);assert.equal(card.open,true);assert.equal(f.d.activeElement,card.children[0]);assert(!other.open);
  assert.equal(f.counts().reads,before.reads);card.events.get('toggle')();
  assert.equal(f.button(card),original);assert(!original.disabled);assert.equal(f.originals.length,0);
  assert.equal(f.counts().wire,before.wire);assert.equal(f.counts().watched,1);assert.equal(f.opens.length,0);
  f.revoke();assert.equal(focus(a,id),false);f.dispose();
 });
 for(const width of [320,1280])for(const id of ['light.fixture','switch.fixture'])
 await t.test('Mini control selection focuses exactly its existing grouped card '+id+' at '+width,async()=>{
  const a='binary_sensor.office',f=await miniFixture(a,{miniPair:true});f.d.defaultView.innerWidth=width;await f.resolve();
  const focus=f.mounts[0].options.onFocusDevices,card=f.card('office',id),original=f.button(card),before=f.counts();
  const [left,right]=f.groups('office');assert(left.contains(f.card('office','light.fixture'))&&right.contains(f.card('office','switch.fixture')));
  const live=()=>true;
  assert(!focus(a,id));assert(!focus(a,id,()=>false));assert(!focus('binary_sensor.kitchen',id,live));assert(!focus(a,'switch.kitchen',live));
  card.hidden=true;assert(!focus(a,id,live));card.hidden=false;
  assert(!card.open);assert.equal(focus(a,id,live),true);assert.equal(f.d.activeElement,card.children[0]);
  assert.deepEqual(f.members(f.zone('office')).filter(c=>c.open).map(f.memberId),[id]);
  assert.equal(f.counts().reads,before.reads);assert.equal(f.controls.length,0);
  card.events.get('toggle')();assert.deepEqual(f.controls.map(row=>row.entity),[id]);assert(f.controls[0].isCurrent());
  assert.equal(f.button(card),original);assert(!original.disabled);assert.equal(f.originals.length,0);assert.equal(f.opens.length,0);
  assert.equal(f.counts().wire,before.wire);assert.equal(f.counts().watched,1);
  f.revoke();assert(!focus(a,id,live));f.dispose();
 });
 for(const width of [320,1280])await t.test('Mini camera opens only its existing Zone card; existing visible still lifecycle at '+width,async()=>{
  const a='binary_sensor.office',f=await miniFixture(a,{miniPair:true,cameras:true,cameraShared:true});f.d.defaultView.innerWidth=width;await f.resolve();
  const focus=f.mounts[0].options.onFocusDevices,card=f.card('office','camera.one'),shared=f.card('office','camera.shared'),peer=f.card('office','camera.two'),before=f.counts(),current=()=>true;
  assert(card&&shared&&peer);assert(!focus('binary_sensor.kitchen','camera.one',current));assert(!focus(a,'camera.kitchen',current));
  assert(!focus(a,'camera.shared',current));assert(!focus(a,'camera.one'));assert(!focus(a,'camera.one',()=>false));
  card.hidden=true;assert(!focus(a,'camera.one',current));card.hidden=false;
  assert(!card.open&&!peer.open&&!shared.open);assert.equal(focus(a,'camera.one',current),true);
  assert(card.open&&!peer.open&&!shared.open);assert.equal(f.d.activeElement,card.children[0]);
  assert.equal(f.cameraCalls.length+f.controls.length+f.originals.length,0);
  card.events.get('toggle')?.();assert.equal(f.cameraCalls.length,0);f.cameraVisible(card);
  assert.equal(f.cameraCalls.length,1);const c=f.cameraCalls[0];assert.equal(c.args.entity,'camera.one');assert(c.args.isCurrent());
  const original=f.button(card);assert(original);await original.onclick({isTrusted:true,currentTarget:original});
  assert.equal(f.originals.length,1);assert.equal(f.originals[0].entity,'camera.one');f.originals[0].onSettled();
  card.open=false;card.events.get('toggle')?.();assert.equal(c.disposals,1);assert.equal(c.args.isCurrent(),false);
  assert.equal(f.controls.length,0);assert.equal(f.counts().wire,before.wire);assert.equal(f.counts().watched,before.watched);
  const old=peer.parentNode,foreign=new Node(f.d,'section');f.outer.append(foreign);foreign.append(peer);
  assert.equal(focus(a,'camera.two',current),false);old.append(peer);assert.equal(focus(a,'camera.two',current),false);assert.equal(f.cameraCalls.length,1);f.dispose();
 });
 for(const width of [320,1280])for(const mode of ['callback-move','callback-aba','lease-move','lease-aba'])
 await t.test('Mini camera title displacement retires the exact navigation at '+width+' '+mode,async()=>{
  let leaseHook=null;
  const a='binary_sensor.office',f=await miniFixture(a,{miniPair:true,cameras:true,houseLeaseHook:()=>leaseHook?.()});
  f.d.defaultView.innerWidth=width;await f.resolve();
  const focus=f.mounts[0].options.onFocusDevices,card=f.card('office','camera.one'),title=card.children[0],foreign=new Node(f.d,'section');
  f.outer.append(foreign);foreign.focus();
  const move=()=>{leaseHook=null;foreign.append(title);if(mode.endsWith('aba'))card.append(title);return true;};
  if(mode.startsWith('lease'))leaseHook=move;
  assert.equal(focus(a,'camera.one',mode.startsWith('callback')?move:()=>true),false);
  assert(!card.open&&f.d.activeElement===foreign);assert.equal(f.cameraCalls.length+f.controls.length+f.originals.length,0);
  if(title.parentNode!==card)card.append(title);
  assert.equal(focus(a,'camera.one',()=>true),false);assert(!card.open&&f.d.activeElement===foreign);
  assert.equal(f.counts().wire,3);assert.equal(f.counts().watched,1);f.dispose();
 });
 await t.test('Passive overview and incomplete roster never load or mount a hidden Mini',async()=>{
  for(const [selection,complete] of [[null,true],['binary_sensor.office',false],['binary_sensor.foreign',true]]){
   const f=await miniFixture(selection,{complete});assert.equal(f.loads(),0);if(f.counts().watched)f.draw();await f.resolve();assert.equal(f.mounts.length,0);f.dispose();
  }
 });
 await t.test('Mini late module on disposed A then B is not an implicit A rearm; new A may mount once',async()=>{
  const a=await miniFixture('binary_sensor.office');assert.equal(a.loads(),1);a.dispose();await a.resolve();assert.equal(a.mounts.length,0);
  const b=await miniFixture('binary_sensor.kitchen');await b.resolve();assert.equal(b.mounts.length,1);assert.equal(b.mounts[0].options.selectedAnchor,'binary_sensor.kitchen');
  b.dispose();assert.equal(b.disposals.length,1);
  const again=await miniFixture('binary_sensor.office');await again.resolve();assert.equal(again.mounts.length,1);assert.equal(again.mounts[0].options.selectedAnchor,'binary_sensor.office');again.dispose();
 });
 await t.test('Mini observed withdrawal and physical transplant are sticky, never obsolete navigation or mount',async()=>{
  for(const kind of ['revoke','deactivate','transplant','partial','pending']){
   const f=await miniFixture(),zone=f.zone('office');
   if(kind==='pending'){f.revoke();await f.resolve();assert.equal(f.mounts.length,0);f.dispose();continue;}
   await f.resolve();const m=f.mounts[0],parent=m.node.parentNode,foreign=f.d.createElement('section');f.outer.append(foreign);
   if(kind==='revoke')f.revoke();if(kind==='deactivate'){f.deactivate();f.draw();}
   if(kind==='transplant'){foreign.append(m.node);f.draw();}if(kind==='partial'){f.complete(false);f.draw();}
   assert.equal(m.options.active(),false,kind);assert.equal(f.disposals.length,1,kind);
   if(kind==='transplant')parent.append(m.node);if(kind==='partial')f.complete(true);
   f.draw();assert.equal(m.options.onOpenFull(Object.freeze({anchor:'binary_sensor.office',pose:null})),false,kind);
   assert.equal(m.options.onFocusDevices('binary_sensor.office'),false,kind);
   assert.equal(f.loads(),1);assert.equal(f.mounts.length,1);assert.equal(f.opens.length,0);f.dispose();assert.equal(f.disposals.length,1);
  }
 });
 await t.test('Mini pending import must not mount a physically removed and reinserted original placeholder',async()=>{
  const f=await miniFixture(),zone=f.zone('office'),placeholder=zone.children.find(n=>n.attrs['data-ps-stock-selected-mini']==='true');
  assert(placeholder);assert.equal(f.loads(),1);assert.equal(f.mounts.length,0);
  const foreign=f.d.createElement('section');f.outer.append(foreign);foreign.append(placeholder);
  assert.equal(placeholder.parentNode,foreign);zone.append(placeholder);assert.equal(placeholder.parentNode,zone);
  await f.resolve();const mounted=f.mounts.length;f.dispose();assert.equal(mounted,0,'old physical Mini custody must not be reminted by late module');
 });

 await t.test('Collision suffixes reserve a real name, including equivalent Unicode',()=>{
  const {zoneNavigationLabels}=require('../pilotsuite/web/workspace-model.js');
  const labels=zoneNavigationLabels(['Büro','Bu\u0308ro','Büro (binary_sensor.z0)'].map((name,i)=>({name,id:'binary_sensor.z'+i})));
  assert.equal(labels.get('binary_sensor.z2'),'Büro (binary_sensor.z0)');assert.equal(new Set(labels.values()).size,3);
 });
 await t.test('Only deliberate current Zone öffnen can hand off a passive group',async()=>{
  const calls=[],onSelect=id=>calls.push(id);
  const f=await groupedFixture(null,{onSelect}),zone=f.zone('office'),open=f.button(zone);
  assert(open);assert.equal(open.textContent,'Zone öffnen');
  const click=(currentTarget=open,isTrusted=true)=>open.onclick({currentTarget,isTrusted});
  click();zone.open=true;f.open('office','light.fixture');f.draw();
  click(open,false);click(zone);f.d.hidden=true;click();f.d.hidden=false;
  assert.deepEqual(calls,[]);assert.deepEqual(f.controls,[]);assert.deepEqual(f.originals,[]);
  click();assert.deepEqual(calls,['binary_sensor.office']);assert.equal(f.counts().reads,1);assert.equal(f.counts().wire,3);
  f.deactivate();click();f.dispose();click();assert.equal(calls.length,1);
  const g=await groupedFixture(null,{onSelect}),other=g.zone('kitchen'),old=g.button(other);
  other.open=true;g.revoke();old.onclick({currentTarget:old,isTrusted:true});assert.equal(calls.length,1);g.dispose();
  const selected=await groupedFixture('binary_sensor.office',{onSelect});
  assert.equal(selected.button(selected.zone('office')),undefined);selected.dispose();
 });
 await t.test('Both overview and selected zone label use the whole current roster on name collision and recovery',async()=>{
  for(const anchor of [null,'binary_sensor.office']){
   const f=await groupedFixture(anchor,{onSelect(){}}),zone=f.zone('office'),title=zone.children[0].children[0],button=f.button(zone);
   const rename=(id,name)=>{f.f.input.states.find(s=>s.entity_id==='binary_sensor.'+id).attributes.friendly_name=name;};
   rename('office','Büro Zonenpräsenz');rename('kitchen','Büro');f.draw();
   assert.equal(title.textContent,'Büro (binary_sensor.office) · Nicht anwesend');
   if(anchor===null){
    assert.equal(f.zone('kitchen').children[0].children[0].textContent,'Büro (binary_sensor.kitchen) · Anwesend');
    assert.equal(button.attrs['aria-label'],'Zone öffnen: Büro (binary_sensor.office)');zone.open=true;button.focus();
   }
   rename('kitchen','Küche');f.draw();assert.equal(title.textContent,'Büro · Nicht anwesend');
   if(button){assert.equal(button.attrs['aria-label'],'Zone öffnen: Büro');assert.equal(f.d.activeElement,button);}
   f.dispose();
  }
 });
 await t.test('Initial selected physical device groups have exact coverage, separate homonyms, Lux zero and one entity action',async()=>{
  const f=await groupedFixture(),zone=f.zone('office'),groups=f.groups('office');
  assert.equal(groups.length,2);assert.notEqual(groups[0],groups[1]);assert.deepEqual(groups.map(g=>g.children[0].textContent),['Tisch','Tisch']);
  assert.deepEqual(f.members(groups[0]).map(f.memberId),['light.fixture','switch.fixture','sensor.shared']);
  assert.deepEqual(f.members(groups[1]).map(f.memberId),['sensor.aux','sensor.aux2']);
  const ids=f.members(zone).map(f.memberId);assert.equal(ids.length,6);assert.equal(new Set(ids).size,6);
  assert.match(f.card('office','sensor.shared').children[1].textContent,/0 lx/);assert.equal(f.counts().reads,1);assert.equal(f.counts().checks,1);assert.equal(f.controls.length,0);
  const card=f.open('office','light.fixture'),opener=f.button(card);assert.equal(f.controls.length,1);assert.equal(f.controls[0].anchor,'binary_sensor.office');assert.equal(f.controls[0].entity,'light.fixture');assert(f.controls[0].isCurrent());
  await opener.onclick({isTrusted:true,currentTarget:opener});assert.equal(f.originals.length,1);assert.equal(f.originals[0].entity,'light.fixture');assert(f.originals[0].isCurrent());opener.focus();f.originals[0].onSettled();
  f.f.input.states.find(s=>s.entity_id==='light.fixture').state='on';f.f.input.states.find(s=>s.entity_id==='sensor.shared').state='34';
  // A real State name change can change projector ordering without changing
  // membership. Existing physical cards, the grouped list and focus remain.
  f.f.input.states.find(s=>s.entity_id==='sensor.free').attributes.friendly_name='A sensor';f.draw();
  assert.equal(f.zone('office'),zone);assert.deepEqual(f.groups('office'),groups);assert.equal(f.card('office','light.fixture'),card);assert.equal(f.button(card),opener);assert.equal(f.d.activeElement,opener);assert.equal(f.controls.length,1);assert(f.controls[0].isCurrent());assert.match(card.children[1].textContent,/Ein/);assert.match(f.card('office','sensor.shared').children[1].textContent,/34 lx/);
  assert.equal(f.counts().watched,1);assert.equal(f.counts().wire,3);f.dispose();assert.equal(f.counts().stopped,1);
 });
 await t.test('Overview groups and intentional shared members remain per zone, passive and never duplicate an action',async()=>{
  const f=await groupedFixture(null);assert.equal(f.groups('office').length,2);assert.equal(f.groups('kitchen').length,1);
  const a=f.card('office','sensor.shared'),b=f.card('kitchen','sensor.shared');assert.notEqual(a,b);assert.match(a.children[1].textContent,/0 lx/);assert.match(b.children[1].textContent,/0 lx/);
  for(const which of ['office','kitchen']){const cards=f.members(f.zone(which));assert.equal(new Set(cards.map(f.memberId)).size,cards.length);f.zone(which).open=true;for(const card of cards){card.open=true;card.events.get('toggle')?.();assert.equal(f.button(card),undefined);}}
  f.draw();assert.deepEqual(f.controls,[]);assert.deepEqual(f.originals,[]);assert.equal(f.counts().reads,1);assert.equal(f.counts().watched,1);assert.equal(f.counts().wire,3);f.dispose();
 });
 await t.test('Initial missing, malformed or incomplete owner plan falls back to original per-entity ungrouped cards',async()=>{
  for(const mode of ['absent','duplicate','overlap','missing','foreign','getter','arraygetter','arrayextra','badname']){
   const f=await groupedFixture('binary_sensor.office',{mode});assert.equal(f.groups('office').length,0,mode);assert.equal(f.zone('office').children[1].children.length,6,mode);
   assert.match(f.card('office','sensor.shared').children[1].textContent,/0 lx/);f.open('office','light.fixture');assert.equal(f.controls.length,1);assert(f.controls[0].isCurrent());assert.equal(f.counts().wire,3);f.dispose();
  }
  const f=await groupedFixture('binary_sensor.office',{complete:false});assert.equal(f.groups('office').length,0);const c=f.open('office','light.fixture');assert.equal(f.button(c),undefined);assert.equal(f.controls.length,0);assert.match(f.card('office','sensor.shared').children[1].textContent,/0 lx/);f.dispose();
 });
 await t.test('Changed actual device partition observed by retained callback or delivery cannot rebind the same cards',async()=>{
  for(const mode of ['moved','renamed','missing']){
   const f=await groupedFixture(),card=f.open('office','light.fixture'),old=f.controls[0],opener=f.button(card),handler=opener.onclick;
   f.setMode(mode);if(mode==='moved')assert.equal(old.isCurrent(),false);else f.draw();assert.equal(f.content.children.length,0);assert.equal(old.isCurrent(),false);assert(!f.nodes[0].isConnected);
   await handler({isTrusted:true,currentTarget:opener});assert.equal(f.originals.length,0);f.setMode('valid');f.draw();assert.equal(f.content.children.length,0);assert.equal(f.controls.length,1);assert.equal(f.counts().wire,3);f.dispose();
  }
  const good=await groupedFixture();assert.equal(good.groups('office').length,2);good.open('office','light.fixture');assert(good.controls[0].isCurrent());good.dispose();
 });
 await t.test('Grouped DOM wrapper and member transplant retire exact retained controls; owned card removal never touches foreign sibling',async()=>{
  for(const mode of ['group','list','member']){
   const f=await groupedFixture(),card=f.open('office','light.fixture'),old=f.controls[0],group=f.groups('office')[0],inner=group.children[1],li=card.parentNode,sentinel=new Node(f.d,'p'),foreign=new Node(f.d,'section');f.outer.append(foreign);foreign.append(sentinel,mode==='group'?group:mode==='list'?inner:li);
   assert.equal(old.isCurrent(),false);f.draw();assert.equal(f.content.children.length,0);assert.equal(sentinel.parentNode,foreign);assert(!card.isConnected);assert.equal(f.controls.length,1);f.dispose();
  }
 });
 await t.test('A retained grouped control or Original cannot pass while its admitted sibling has moved or detached, before the next delivery',async()=>{
  for(const movement of ['foreign','detached'])for(const first of ['control','original']){
   const f=await groupedFixture(),target=f.open('office','light.fixture'),old=f.controls[0],opener=f.button(target),retained=opener.onclick,
    sibling=f.card('office','switch.fixture').parentNode,foreign=new Node(f.d,'section'),sentinel=new Node(f.d,'p');f.outer.append(foreign);foreign.append(sentinel);
   if(movement==='foreign')foreign.append(sibling);else sibling.remove();
   if(first==='control')assert.equal(old.isCurrent(),false);
   else await retained({isTrusted:true,currentTarget:opener});
   assert.equal(f.originals.length,0);assert.equal(f.content.children.length,0);assert.equal(old.isCurrent(),false);assert(!f.nodes[0].isConnected);assert.equal(sentinel.parentNode,foreign);
   await retained({isTrusted:true,currentTarget:opener});f.draw();assert.equal(f.originals.length,0);assert.equal(f.controls.length,1);assert.equal(f.content.children.length,0);f.dispose();
  }
 });
 await t.test('Grouping plan exact own dense records and zero/full coverage, no namesake or malformed plan inference',async()=>{
  const f=await groupedFixture(),p=f.pub(),zone=p.zones.find(z=>z.id==='binary_sensor.office'),v=f.validate;
  assert(v(zone,true));assert.equal(v(zone,false),null);
  const ids=zone.members.map(m=>m.id),plan=groupPlan(ids);
  for(const edit of [
   q=>{q.devices[0].id='not-an-id';},q=>{q.devices[0].entities=[q.devices[0].entities[0]];},q=>{q.devices[0].entities.push(q.devices[0].entities[0]);},
   q=>{q.devices[0].entities.push('sensor.foreign');},q=>{q.ungrouped.push(q.devices[0].entities[0]);},q=>{q.ungrouped=[];},
   q=>{q.devices[0].extra=true;},q=>{q.extra=true;},q=>{delete q.devices[0];},q=>{q.devices[0].name=' ';},
   q=>{q.devices[0]=Object.create(q.devices[0]);},q=>{q.devices[0]=Object.assign(new Map(),q.devices[0]);},q=>{q.devices[0].entities.extra=true;},q=>{q.devices[0].name='Tisch\u202e';}
  ]){const q=groupPlan(ids);edit(q);assert.equal(v({...zone,devicePlan:q},true),null);}
  assert.deepEqual(v({members:[],devicePlan:{devices:[],ungrouped:[]}},true),{devices:[],ungrouped:[]});f.dispose();
 });

 await t.test('Typed physical readings agree in zone summary and detail, keeping Original on an invalid sample',async()=>{
  const f=await groupedFixture('binary_sensor.office',{summary:true}),coverage=f.zone('office').children[0].children.find(n=>n.className==='ps-habitus-coverage');
  for(const [id,label,cases] of [
   ['sensor.shared','Helligkeit',[['0','lx'],['0.001','lx'],['1e-400','lx',false],['-1e-400','lx',false],
    ['0e-400','lx'],['1e-300','lx'],['-1e-300','lx',false],['-1','lx',false],['5','%',false],['unknown','lx',false],['abc','lx',false]]],
   ['sensor.free','Temperatur',[['0','°C'],['-0.001','°C'],['-273.15','°C'],['-459.67','°F'],['0','K'],['-273.16','°C',false],['-460','°F',false],['-1','K',false],['12','lx',false]]]
  ]){
   const sensor=f.f.input.states.find(s=>s.entity_id===id),card=f.open('office',id),original=f.button(card);
   for(const [state,unit,valid=true] of cases){
    sensor.state=state;sensor.attributes.unit_of_measurement=unit;f.draw();
    const shown=valid?state+' '+unit:'Unbekannt';
    assert(coverage.children.some(n=>n.textContent===label+': '+shown),state+unit);
    assert.equal(card.children[1].textContent,'Aktuell gemeldet: '+shown);assert.equal(f.button(card),original);
   }
   assert(!original.disabled);await original.onclick({isTrusted:true,currentTarget:original});
   assert.equal(f.originals.at(-1).entity,id);f.originals.at(-1).onSettled();
  }
  assert.equal(f.originals.length,2);assert.equal(f.counts().wire,3);f.dispose();
 });
 await t.test('Visible collapsed direct zone summary has actual 0 lx, measured temperature and confirmed light status, refreshed without card replacement',async()=>{
  const f=await groupedFixture(null,{summary:true}),zone=f.zone('office'),title=zone.children[0],coverage=title.children.find(n=>n.className==='ps-habitus-coverage');
  assert(coverage);assert.equal(coverage.attrs['data-ps-stock-zone-summary'],'true');assert.equal(title.children.find(n=>n.attrs['data-ps-stock-zone-title']==='true').textContent,'binary_sensor.office · Nicht anwesend');assert.equal(zone.open,false);assert.equal(coverage.hidden,false);assert.equal(coverage.style.display,'');assert.deepEqual(coverage.children.map(n=>n.textContent),['Helligkeit: 0 lx','Temperatur: 18.75 °C','Lesbare Lichter: Ein gemeldet']);assert.match(title.textContent,/0 lx/);
  const a=f.card('office','sensor.shared'),b=f.card('office','sensor.free'),groups=f.groups('office');
  assert.equal(a.open,false);assert.equal(b.open,false);assert.equal(f.counts().reads,1);assert.deepEqual(f.controls,[]);assert.deepEqual(f.originals,[]);
  f.f.input.states.find(s=>s.entity_id==='sensor.shared').state='34';f.f.input.states.find(s=>s.entity_id==='sensor.free').state='unavailable';f.f.input.states.find(s=>s.entity_id==='light.fixture').state='off';f.draw();
  assert.equal(f.zone('office'),zone);assert.equal(title.children.find(n=>n.className==='ps-habitus-coverage'),coverage);assert.deepEqual(f.groups('office'),groups);assert.equal(f.card('office','sensor.shared'),a);assert.equal(f.card('office','sensor.free'),b);
  assert.deepEqual(coverage.children.map(n=>n.textContent),['Helligkeit: 34 lx','Temperatur: Unbekannt','Lesbare Lichter: Aus gemeldet']);assert.equal(f.counts().reads,1);assert.equal(f.counts().watched,1);assert.equal(f.counts().wire,3);assert.deepEqual(f.controls,[]);f.dispose();
 });
 await t.test('Direct House overview renders deduped current registered control-group and omitted reports without extra owner read or action',async()=>{
  const options={house:true,onSelect(){}},f=await groupedFixture(null,options),before=f.counts(),office=f.zone('office'),
   panel=f.content.children.find(n=>n.attrs['data-ps-stock-house-overview']==='true'),
   line=zone=>zone.children[0].children.find(n=>n.attrs['data-ps-stock-house-zone']==='true');
  assert(panel&&panel.isConnected);assert.equal(f.content.children.filter(n=>n.attrs['data-ps-stock-house-overview']==='true').length,1);
  assert.deepEqual(panel.children.map(n=>n.localName),['h2','p','p','p','p','p']);
  assert.equal(panel.children[1].textContent,'Präsenzsignale der sichtbaren Zonen: 1 aktiv · 1 inaktiv · 0 unbekannt.');assert.match(panel.children[2].textContent,/Schaltpunkte: 1 Ein · 2 Aus · 1 Unbekannt · 1 gemeinsam zugeordnet \(einmal gezählt\)/);
  assert.match(panel.children[3].textContent,/1 mit Ein-Meldung · 1 nur mit Aus-Meldungen · 0 unklar\. 1 Schaltpunkt ohne bestätigte Gerätezuordnung/);
  assert.match(panel.children[4].textContent,/Nicht gelesene direkt registrierte Schaltpunkte: 1/);
  assert.match(panel.children[5].textContent,/Kein Nachweis, dass das Haus leer oder ausgeschaltet ist; keine Szenenausführung geprüft/);
  const a=line(office),b=line(f.zone('kitchen'));assert(a&&b&&a!==b);
  assert.match(a.textContent,/Schaltpunkte: 1 Ein · 1 Aus · 1 Unbekannt · Nicht gelesen: 1/);
  assert.match(b.textContent,/Schaltpunkte: 0 Ein · 1 Aus · 1 Unbekannt/);
  assert(!panel.textContent.includes('light.unread')&&!panel.textContent.includes('switch.house_shared'));
  const opener=f.button(office);opener.focus();
  f.f.input.states.find(s=>s.entity_id==='switch.fixture').state='off';f.draw();
  assert.equal(f.zone('office'),office);assert.equal(line(office),a);assert.equal(line(f.zone('kitchen')),b);assert.equal(f.d.activeElement,opener);
  assert.equal(f.content.children[0],panel);assert.match(panel.children[2].textContent,/0 Ein · 3 Aus · 1 Unbekannt/);
  assert.match(panel.children[3].textContent,/0 mit Ein-Meldung · 2 nur mit Aus-Meldungen · 0 unklar/);
  assert.match(panel.children[5].textContent,/Kein Nachweis/);
  assert.equal(f.counts().reads,before.reads);assert.equal(before.reads,1);assert.equal(f.counts().wire,3);assert.equal(f.counts().watched,1);
  assert.equal(f.controls.length,0);assert.equal(f.originals.length,0);f.dispose();
  assert(!panel.isConnected&&!a.isConnected&&!b.isConnected);
 });
 await t.test('Direct House overview distinguishes partial and unavailable witness, never adds selected Mini content or a whole-house off claim',async()=>{
  const options={house:true},f=await groupedFixture(null,options),panel=f.content.children[0],zone=f.zone('office'),
   line=zone.children[0].children.find(n=>n.attrs['data-ps-stock-house-zone']==='true');
  assert(panel.attrs['data-ps-stock-house-overview']==='true'&&line);
  options.houseMode='bad';f.draw();assert.equal(panel.children[1].textContent,'Hausübersicht aktuell nicht verfügbar.');
  assert.equal(panel.children[2].textContent,'');assert.equal(line.textContent,'');assert(line.hidden);
  options.houseMode='valid';f.draw();assert.match(panel.children[2].textContent,/Schaltpunkte/);assert(!line.hidden);
  assert.equal(f.counts().reads,1);assert.equal(f.counts().wire,3);f.dispose();
  const partial=await groupedFixture(null,{house:true,complete:false}),partialPanel=partial.content.children[0];
  assert.match(partialPanel.children[4].textContent,/Zonenbestand nicht vollständig bestätigt.*Umfang.*nicht bestimmbar/);
  assert.match(partialPanel.children[3].textContent,/Keine bestätigte HA-Gerätegruppierung/);assert.match(partialPanel.children[5].textContent,/Kein Nachweis/);
  partial.dispose();
  const selected=await groupedFixture('binary_sensor.office',{house:true});
  assert.equal(selected.content.children.filter(n=>n.attrs['data-ps-stock-house-overview']==='true').length,0);
  assert(!selected.zone('office').children[0].children.some(n=>n.attrs['data-ps-stock-house-zone']==='true'));
  assert.equal(selected.counts().reads,1);assert.equal(selected.counts().wire,3);selected.dispose();
 });
 await t.test('Direct House overview exact observed physical move/hidden owner or synchronous retirement clears owned reports, not the existing zone cards',async()=>{
  for(const mode of ['panel-moved','line-moved','host-moved','ancestor-hidden','hidden','lease-loss']){
   const options={house:true,onSelect(){}},f=await groupedFixture(null,options),panel=f.content.children[0],zone=f.zone('office'),
    line=zone.children[0].children.find(n=>n.attrs['data-ps-stock-house-zone']==='true'),foreign=new Node(f.d,'section');
   f.outer.append(foreign);assert(panel.isConnected&&line.isConnected);
   if(mode==='panel-moved')foreign.append(panel);
   if(mode==='line-moved')foreign.append(line);
   if(mode==='host-moved')foreign.append(f.host);
   if(mode==='ancestor-hidden')f.outer.hidden=true;
   if(mode==='hidden')panel.hidden=true;
   if(mode==='lease-loss'){const trigger=f.counts().checks+2;options.houseLeaseHook=n=>{if(n===trigger)f.revoke();};}
   f.draw();assert(!panel.isConnected&&!line.isConnected);assert.equal(line.textContent,'');assert.equal(panel.textContent,'');
   if(mode==='lease-loss')assert.equal(f.content.children.length,0);
   else{assert.equal(f.zone('office'),zone);assert(f.button(zone).isConnected);}
   options.houseLeaseHook=null;panel.hidden=false;f.outer.hidden=false;foreign.append(panel);zone.children[0].append(line);f.draw();
   assert.equal(panel.textContent,'');assert.equal(line.textContent,'');assert.equal(f.counts().wire,3);assert.equal(f.counts().reads,1);
   f.dispose();
  }
 });
 await t.test('Direct House overview observed own status removal clears retained visible reports before owner early-return',async()=>{
  const f=await groupedFixture(null,{house:true}),panel=f.content.children[0],zone=f.zone('office'),
   line=zone.children[0].children.find(n=>n.attrs['data-ps-stock-house-zone']==='true'),status=f.host.children[0];
  assert(panel.isConnected&&line.isConnected&&status.isConnected);status.remove();f.draw();
  const after={panelAttached:panel.isConnected,lineAttached:line.isConnected,panelText:panel.textContent.length,lineText:line.textContent.length,reads:f.counts().reads,wire:f.counts().wire};
  console.log('HOUSE_STATUS_REMOVAL='+JSON.stringify(after));f.dispose();
  assert.deepEqual(after,{panelAttached:false,lineAttached:false,panelText:0,lineText:0,reads:1,wire:3});
 });
 await t.test('Direct House departure review navigates only current reported-On zones including absent and partial, never actuates',async()=>{
  for(const width of [320,1280]){
   const calls=[],options={house:true,onSelect(){assert.fail('ordinary fallback not a house receipt');},onHouseReview:(id,custody)=>{
    assert(custody.isCurrent());assert(Object.isFrozen(custody));calls.push(id);
   }},f=await groupedFixture(null,options);f.d.defaultView.innerWidth=width;
   const panel=f.content.children[0],nav=panel.children.find(n=>n.attrs['data-ps-stock-house-review']==='true');assert(nav);
   const button=id=>nav.children[3].children.flatMap(n=>n.children).find(n=>n.attrs['data-ps-stock-house-review-zone']===id);
   const a=button('binary_sensor.office'),b=button('binary_sensor.kitchen');assert(a&&b);
   for(const node of [a,b])node.getClientRects=()=>node.hidden?[]:[node.getBoundingClientRect()];
   const click=(target,extra={})=>{const path=[];for(let n=target;n;n=n.parentNode)path.push(n);
    return target.onclick({isTrusted:true,type:'click',currentTarget:target,eventPhase:2,composedPath:()=>path,...extra});};
   assert.equal(f.zone('office').children[0].children[0].textContent.includes('Nicht anwesend'),true);
   assert.match(a.textContent,/Zone prüfen: .* · 1 Ein gemeldet/);assert(!a.hidden&&!a.disabled);assert(b.hidden&&b.disabled);
   assert.match(nav.children[1].textContent,/Es wird nichts geschaltet/);
   for(const event of [{isTrusted:false},{type:'wheel'},{eventPhase:0},{composedPath:()=>[a]},{currentTarget:b}])click(a,event);
   click(b);assert.deepEqual(calls,[]);
   a.focus();click(a);assert.deepEqual(calls,['binary_sensor.office']);
   f.f.input.states.find(s=>s.entity_id==='switch.fixture').state='off';f.draw();
   assert(a.hidden&&a.disabled);assert.equal(f.d.activeElement,nav.children[0]);click(a);assert.equal(calls.length,1);
   f.f.input.states.find(s=>s.entity_id==='switch.house_shared').state='on';f.draw();
   assert.equal(button('binary_sensor.office'),a);assert(!a.hidden&&!b.hidden);
   assert.match(panel.children[2].textContent,/1 Ein.*1 gemeinsam zugeordnet \(einmal gezählt\)/);
   click(b);assert.deepEqual(calls,['binary_sensor.office','binary_sensor.kitchen']);
   options.houseMode='bad';f.draw();assert(a.hidden&&b.hidden);click(a);assert.equal(calls.length,2);
   options.houseMode='valid';f.draw();assert(!a.hidden&&!b.hidden);
   const foreign=f.d.createElement('div'),row=a.parentNode;f.outer.append(foreign);foreign.append(a);f.draw();row.append(a);click(a);
   assert.equal(calls.length,2);assert(!nav.isConnected&&a.disabled&&a.hidden);
   assert.equal(f.counts().reads,1);assert.equal(f.counts().wire,3);assert.equal(f.counts().watched,1);assert.equal(f.controls.length,0);assert.equal(f.originals.length,0);f.dispose();
  }
  const calls=[],p=await groupedFixture(null,{house:true,complete:false,onHouseReview:id=>calls.push(id)});
  const panel=p.content.children[0],nav=panel.children.find(n=>n.attrs['data-ps-stock-house-review']==='true');
  assert.match(panel.children[4].textContent,/Zonenbestand nicht vollständig bestätigt.*Umfang.*nicht bestimmbar/);
  const a=nav.children[3].children.flatMap(n=>n.children).find(n=>n.attrs['data-ps-stock-house-review-zone']==='binary_sensor.office');
  a.getClientRects=()=>[{width:20,height:20}];assert(!a.disabled&&!a.hidden);
  const path=[];for(let n=a;n;n=n.parentNode)path.push(n);a.onclick({isTrusted:true,type:'click',currentTarget:a,eventPhase:2,composedPath:()=>path});
  assert.deepEqual(calls,['binary_sensor.office']);assert.match(panel.children[5].textContent,/Kein Nachweis/);p.dispose();
 });
 await t.test('Direct admitted sensor class is only the exact existing State metadata; legacy projection stays unchanged',async()=>{
  const f=await groupedFixture(null,{summary:true}),{projectStockHabitusInventory:legacy}=await lib;
  const old=legacy(f.f.input),oldLux=old.zones.find(z=>z.tag==='office').members.find(m=>m.id==='sensor.shared');assert(!Object.hasOwn(oldLux,'deviceClass'));
  const current=f.pub(),zone=current.zones.find(z=>z.tag==='office'),lux=zone.members.find(m=>m.id==='sensor.shared'),temperature=zone.members.find(m=>m.id==='sensor.free');
  assert.equal(lux.deviceClass,'illuminance');assert.equal(lux.numeric,'0');assert.equal(temperature.deviceClass,'temperature');assert(Object.isFrozen(lux));assert(!Object.hasOwn(zone.members.find(m=>m.id==='light.fixture'),'deviceClass'));
  const oldCard=f.card('office','sensor.shared'),coverage=f.zone('office').children[0].children.find(n=>n.className==='ps-habitus-coverage');
  delete f.f.input.states.find(s=>s.entity_id==='sensor.shared').attributes.device_class;f.draw();assert.equal(f.card('office','sensor.shared'),oldCard);assert.match(oldCard.children[1].textContent,/0 lx/);assert(!coverage.children.some(n=>n.textContent.startsWith('Helligkeit:')));f.dispose();
 });
 await t.test('Multiple admitted sensor classes are neutral, not a chosen available value or aggregation',async()=>{
  const f=await groupedFixture(null,{summary:true}),coverage=f.zone('office').children[0].children.find(n=>n.className==='ps-habitus-coverage'),aux=f.f.input.states.find(s=>s.entity_id==='sensor.aux');
  aux.attributes.device_class='temperature';f.draw();assert(coverage.children.some(n=>n.textContent==='Temperatur: Nicht eindeutig'));assert(!coverage.textContent.includes('18.75 °C'));assert(!coverage.textContent.includes('12 °C'));
  aux.state='unavailable';f.draw();assert(coverage.children.some(n=>n.textContent==='Temperatur: Nicht eindeutig'));
  const lux=f.f.input.states.find(s=>s.entity_id==='sensor.shared');for(const mode of ['unavailable','negative','wrong-unit','restored','assumed']){
   lux.state='0';lux.attributes.unit_of_measurement='lx';delete lux.attributes.restored;delete lux.attributes.assumed_state;
   if(mode==='unavailable')lux.state='unavailable';if(mode==='negative')lux.state='-1';if(mode==='wrong-unit')lux.attributes.unit_of_measurement='%';if(mode==='restored')lux.attributes.restored=true;if(mode==='assumed')lux.attributes.assumed_state=true;
   f.draw();assert(coverage.children.some(n=>n.textContent==='Helligkeit: Unbekannt'),mode);assert(!coverage.children.some(n=>n.textContent==='Helligkeit: 0 lx'),mode);
  }
  lux.state='0';lux.attributes.unit_of_measurement='lx';delete lux.attributes.assumed_state;f.draw();assert(coverage.children.some(n=>n.textContent==='Helligkeit: 0 lx'));assert.equal(f.counts().wire,3);f.dispose();
 });
 await t.test('Complete declared zones do not make an unreadable directly labeled light a known off light',async()=>{
  const f=await groupedFixture(null,{summary:true}),p=f.pub(),zone=p.zones.find(z=>z.id==='binary_sensor.office'),coverage=f.zone('office').children[0].children.find(n=>n.className==='ps-habitus-coverage');
  assert.equal(p.completeRoster,true);assert(f.f.input.entities.some(row=>row.entity_id==='light.unread'&&row.labels.includes('office')));assert(!f.f.input.states.some(row=>row.entity_id==='light.unread'));assert(!zone.members.some(m=>m.id==='light.unread'));
  f.f.input.states.find(s=>s.entity_id==='light.fixture').state='off';f.draw();
  assert(coverage.children.some(n=>n.textContent==='Lesbare Lichter: Aus gemeldet'));assert(!coverage.children.some(n=>n.textContent==='Licht: Aus gemeldet'));assert.equal(f.counts().reads,1);assert.equal(f.counts().wire,3);f.dispose();
 });
 await t.test('Light summary is current State wording only; unknown/partial cannot become all-off or room brightness',async()=>{
  const {directStockZoneSummary:summary}=await lib,member=(id,state)=>({id,state,brightnessPct:54});
  const light=(states,complete=true)=>summary({members:states.map((state,i)=>member('light.fixture'+i,state))},complete);
  assert.deepEqual(light(['off','on','unknown']),['Lesbare Lichter: Ein gemeldet']);assert.deepEqual(light(['off','off']),['Lesbare Lichter: Aus gemeldet']);assert.deepEqual(light(['off','unknown']),['Lesbare Lichter: Unbekannt']);assert.deepEqual(light(['off'],false),['Lesbare Lichter: Unbekannt']);assert.deepEqual(light(['on'],false),['Lesbare Lichter: Ein gemeldet']);assert.deepEqual(light([]),[]);
  let getters=0;const bad={id:'sensor.fixture',state:'0',numeric:'0',unit:'lx'};Object.defineProperty(bad,'deviceClass',{enumerable:true,get(){getters++;return 'illuminance';}});
  assert.deepEqual(summary({members:[bad]},true),[]);assert.equal(getters,0);
  const bad2={id:'sensor.fixture',state:'0',numeric:'0',unit:'lx',deviceClass:{toString(){assert.fail('never coerce class');}}};assert.deepEqual(summary({members:[bad2]},true),[]);
  const reading={id:'sensor.fixture',deviceClass:'illuminance',state:'0',numeric:'0',unit:'lx'};assert.deepEqual(summary({members:[reading]},false),['Helligkeit: Unbekannt']);assert.deepEqual(summary({members:[{...reading,numeric:'34'}]},true),['Helligkeit: Unbekannt']);
 });
 for(const selection of [null,'binary_sensor.office']){
  await t.test('Two closed lights swap reports without a rename or extra read in '+(selection?'selected zone':'overview'),async()=>{
   const f=await groupedFixture(selection,{homonyms:true,peerName:'Stehlampe'}),zone=f.zone('office');
   if(!selection)zone.open=true;
   const ids=['light.fixture','light.east'],cards=ids.map(id=>f.card('office',id)),buttons=cards.map(f.button);
   const lamps=ids.map(id=>f.f.input.states.find(s=>s.entity_id===id)),before=f.counts();
   const summaries=cards.map(c=>c.children[0]),labels=['Decke','Stehlampe'];
   summaries[0].focus();
   const check=expected=>{
    for(const [i,card] of cards.entries()){
     assert.equal(f.card('office',ids[i]),card);assert(!card.open);assert.equal(card.children[0],summaries[i]);
     assert.equal(summaries[i].textContent,labels[i]);assert.equal(summaries[i].attrs['aria-description'],expected[i]);
     const [detail,state]=card.parentNode.children;
     assert.equal(detail,card);assert.equal(state.attrs['data-ps-stock-light-state'],'true');assert(!state.hidden);
     assert.equal(state.textContent,expected[i]);assert.equal(card.children[1].textContent,'Aktuell gemeldet: '+expected[i]);
     assert.equal(f.button(card),buttons[i]);
     if(selection){assert(buttons[i].disabled);assert.equal(buttons[i].attrs['aria-label'],'Original in Home Assistant öffnen: '+labels[i]);}
     else assert.equal(buttons[i],undefined);
    }
    assert.equal(f.d.activeElement,summaries[0]);assert.equal(f.counts().reads,before.reads);assert.equal(f.counts().wire,3);
    assert.equal(f.counts().watched,1);assert.equal(f.controls.length,0);assert.equal(f.originals.length,0);
   };
   check(['Aus','Ein']);const title=zone.children[0].textContent;
   lamps[0].state='on';lamps[1].state='off';f.draw();assert.equal(zone.children[0].textContent,title);check(['Ein','Aus']);
   lamps[0].state='unknown';lamps[1].state='unavailable';f.draw();check(['Unbekannt','Unbekannt']);
   lamps[0].state='on';lamps[0].attributes.brightness=1;lamps[1].state='off';f.draw();check(['Ein · <1 %','Aus']);
   assert.equal(f.card('office','switch.fixture').parentNode.children.length,1);
   f.revoke();assert.equal(f.content.children.length,0);f.dispose();
  });
 }

 await t.test('Direct selected shared media and switch membership is visible without moving the card or its Original',async()=>{
  let outside=true;const f=await groupedFixture('binary_sensor.office',{sharedMedia:true,sharedOutside:()=>outside});
  const shared=['media_player.sonos_move','switch.soundcloud'],ordinary='media_player.fire_tv';
  const cards=shared.map(id=>f.card('office',id)),summaries=cards.map(card=>card.children[0]),buttons=cards.map(f.button);
  const badge=card=>card.parentNode.children.find(node=>node.attrs['data-ps-stock-shared-membership']==='true');
  const notes=cards.map(badge);for(const note of notes){assert(note&&!note.hidden);assert.equal(note.textContent,'In mehreren Zonen genutzt');}
  assert.equal(badge(f.card('office',ordinary)),undefined);assert.equal(badge(f.card('office','switch.fixture')),undefined);
  assert.deepEqual(summaries.map(n=>n.textContent),['Sonos Move','SoundCloud']);
  summaries[0].focus();const count=f.counts();f.draw();
  assert.equal(f.counts().reads,count.reads);assert.equal(f.d.activeElement,summaries[0]);
  assert.deepEqual(cards.map(badge),notes);assert.deepEqual(cards.map(f.button),buttons);
  assert.equal(f.controls.length,0);assert.equal(f.originals.length,0);
  for(const id of shared)f.open('office',id);
  const control=f.controls[0],opener=buttons[0];opener.focus();
  f.f.input.states.find(row=>row.entity_id===shared[0]).state='paused';f.draw();
  assert.equal(f.d.activeElement,opener);assert.deepEqual(cards.map(badge),notes);
  assert.equal(f.controls[0],control);assert(control.isCurrent());
  // A fresh admitted publication may change only the other zone's membership.
  outside=false;f.draw();assert.deepEqual(cards.map(badge),[undefined,undefined]);
  for(const note of notes){assert.equal(note.textContent,'');assert(!note.isConnected);}
  assert.deepEqual(cards.map(f.button),buttons);assert.equal(f.d.activeElement,opener);
  outside=true;f.draw();const fresh=cards.map(badge);assert(fresh.every(Boolean));
  assert(fresh.every((note,i)=>note!==notes[i]));assert.deepEqual(cards.map(f.button),buttons);
  assert.equal(f.controls.length,2);assert.equal(f.originals.length,0);assert.equal(f.counts().wire,3);assert.equal(f.counts().watched,1);
  f.revoke();for(const note of fresh){assert.equal(note.textContent,'');assert(!note.isConnected);}
  assert.equal(control.isCurrent(),false);f.dispose();
  const partial=await groupedFixture('binary_sensor.office',{sharedMedia:true,complete:false});
  assert.equal(badge(partial.card('office',shared[0])),undefined);assert.equal(badge(partial.card('office',shared[1])),undefined);
  assert.equal(partial.controls.length,0);assert.equal(partial.originals.length,0);partial.dispose();
 });
 await t.test('independent selected shared membership moved badge clears exact old owned text on observation',async()=>{
  const results=[];
  for(const kind of ['draw','retire']){
   const f=await groupedFixture('binary_sensor.office',{sharedMedia:true});
   const card=f.card('office','media_player.sonos_move'),note=card.parentNode.children.find(n=>n.attrs['data-ps-stock-shared-membership']==='true');
   const foreign=f.d.createElement('section');f.outer.append(foreign);assert(note&&note.isConnected);
   foreign.append(note);
   if(kind==='draw')f.draw();else f.revoke();
   results.push({kind,text:note.textContent,connected:note.isConnected});
   f.dispose();
  }
  console.log('I_MOVED_SHARED_NOTE='+JSON.stringify(results));
  assert.deepEqual(results,[{kind:'draw',text:'',connected:false},{kind:'retire',text:'',connected:false}]);
 });

 await t.test('Selected shared badge move retires only that exact passive note, no replacement or control change',async()=>{
  const f=await groupedFixture('binary_sensor.office',{sharedMedia:true}),card=f.open('office','media_player.sonos_move');
  const note=card.parentNode.children.find(n=>n.attrs['data-ps-stock-shared-membership']==='true'),button=f.button(card),control=f.controls[0];
  const foreign=f.d.createElement('section'),sentinel=f.d.createElement('p');sentinel.textContent='foreign';f.outer.append(foreign);foreign.append(sentinel,note);
  button.focus();f.draw();f.draw();
  assert.equal(note.textContent,'');assert(!note.isConnected);assert.deepEqual(foreign.children,[sentinel]);assert.equal(sentinel.textContent,'foreign');
  assert(!card.parentNode.children.some(n=>n.attrs['data-ps-stock-shared-membership']==='true'));
  assert.equal(f.button(card),button);assert.equal(f.d.activeElement,button);assert(control.isCurrent());
  assert.equal(f.controls.length,1);assert.equal(f.originals.length,0);assert.equal(f.counts().wire,3);f.dispose();
 });
 await t.test('Direct humidity current overview and exact sensor detail agree; no extra wire, Original retained',async()=>{
  const f=await groupedFixture('binary_sensor.office',{summary:true}),{invalidStockReading:invalid,projectStockHabitusInventory:legacy}=await lib;
  const coverage=f.zone('office').children[0].children.find(n=>n.className==='ps-habitus-coverage');
  const humidity=f.f.input.states.find(s=>s.entity_id==='sensor.aux2'),card=f.open('office','sensor.aux2'),original=f.button(card);
  humidity.attributes.device_class='humidity';
  const cases=[['45.5','%'],['0','%'],['100','%'],['1e-300','%'],['0e-400','%'],
   ['120','%',false],['-1','%',false],['100.001','%',false],['-1e-400','%',false],['1e-400','%',false],['10','lx',false],['unknown','%',false],['unavailable','%',false],['NaN','%',false]];
  const observed=[];
  for(const [raw,unit,valid=true] of cases){
   humidity.state=raw;humidity.attributes.unit_of_measurement=unit;f.draw();
   const shown=valid?raw+' '+unit:'Unbekannt',member=f.pub().zones.find(z=>z.id==='binary_sensor.office').members.find(m=>m.id==='sensor.aux2');
   observed.push({raw,unit,detail:card.children[1].textContent,overview:coverage.children.filter(n=>n.textContent.startsWith('Luftfeuchte:')).map(n=>n.textContent),class:member.deviceClass??null});
   assert.equal(invalid({deviceClass:'humidity',state:member.state,numeric:member.numeric,unit:member.unit}),!valid);
   assert.equal(f.button(card),original);
  }
  assert.deepEqual(observed,cases.map(([raw,unit,valid=true])=>({raw,unit,detail:'Aktuell gemeldet: '+(valid?raw+' '+unit:'Unbekannt'),overview:['Luftfeuchte: '+(valid?raw+' '+unit:'Unbekannt')],class:'humidity'})));
  humidity.state='45.5';humidity.attributes.unit_of_measurement='%';
  for(const property of ['restored','assumed_state']){
   humidity.attributes[property]=true;f.draw();assert.equal(card.children[1].textContent,'Aktuell gemeldet: Unbekannt');
   assert(coverage.children.some(n=>n.textContent==='Luftfeuchte: Unbekannt'));delete humidity.attributes[property];
  }
  f.draw();assert.equal(card.children[1].textContent,'Aktuell gemeldet: 45.5 %');
  assert(!Object.hasOwn(legacy(f.f.input).zones.find(z=>z.tag==='office').members.find(m=>m.id==='sensor.aux2'),'deviceClass'));
  assert.equal(f.card('office','sensor.aux2'),card);assert.equal(f.button(card),original);assert(!original.disabled);
  await original.onclick({isTrusted:true,currentTarget:original});assert.equal(f.originals.at(-1).entity,'sensor.aux2');f.originals.at(-1).onSettled();
  assert.equal(f.originals.length,1);assert.equal(f.counts().wire,3);f.dispose();
 });
 await t.test('Direct humidity singleton only; multiple, partial and untyped remain neutral, not a reference aggregate',async()=>{
  const f=await groupedFixture(null,{summary:true}),{directStockZoneSummary:summary,invalidStockReading:invalid,readDirectStockStyxMeasurement:ask}=await lib;
  const primary=f.f.input.states.find(s=>s.entity_id==='sensor.aux2'),other=f.f.input.states.find(s=>s.entity_id==='sensor.aux');
  const zone=()=>f.pub().zones.find(z=>z.id==='binary_sensor.office'),line=complete=>summary(zone(),complete).filter(s=>s.startsWith('Luftfeuchte:'));
  primary.state='42';primary.attributes.device_class='humidity';f.draw();
  assert.deepEqual(line(true),['Luftfeuchte: 42 %']);assert.deepEqual(line(false),['Luftfeuchte: Unbekannt']);
  const reply=ask(f.pub(),'binary_sensor.office','humidity',()=>true,()=>f.pub());
  assert.equal(reply.code,'measurement');assert.match(reply.answer,/Luftfeuchtigkeit 42 %.*Beim Lesen/);
  other.state='55';other.attributes.unit_of_measurement='%';other.attributes.device_class='humidity';f.draw();assert.deepEqual(line(true),['Luftfeuchte: Nicht eindeutig']);
  other.state='unavailable';f.draw();assert.deepEqual(line(true),['Luftfeuchte: Nicht eindeutig']);
  delete other.attributes.device_class;f.draw();assert.deepEqual(line(true),['Luftfeuchte: 42 %']);
  delete primary.attributes.device_class;f.draw();assert.deepEqual(line(true),[]);
  assert.equal(invalid({deviceClass:'humidity',state:'120',numeric:'120',unit:'%'}),true);
  assert.equal(invalid({deviceClass:'humidity',state:'42',numeric:'43',unit:'%'}),true);
  assert.equal(invalid({deviceClass:'humidity',state:'42',numeric:'42',unit:'%'}),false);
  assert.equal(ask(f.pub(),'binary_sensor.office','humidity',()=>true,()=>f.pub()).code,'measurement_unavailable');
  assert.equal(f.counts().wire,3);f.dispose();
 });


 await t.test('Independent humidity exact reported decimal upper bound not rounded into plausible range',async()=>{
  const f=await groupedFixture('binary_sensor.office',{summary:true}),{invalidStockReading:invalid}=await lib;
  const humidity=f.f.input.states.find(s=>s.entity_id==='sensor.aux2'),card=f.open('office','sensor.aux2'),original=f.button(card);
  const coverage=f.zone('office').children[0].children.find(n=>n.className==='ps-habitus-coverage');
  humidity.attributes.device_class='humidity';humidity.attributes.unit_of_measurement='%';
  const cases=[['100.0',true],['1e2',true],['99.999999999999999',true],
   ['100.000000000000001',false],['1.00000000000000001e2',false]];
  const observed=[];
  for(const [raw,valid] of cases){
   humidity.state=raw;f.draw();
   const member=f.pub().zones.find(z=>z.id==='binary_sensor.office').members.find(m=>m.id==='sensor.aux2');
   observed.push({raw,valid,invalid:invalid(member),detail:card.children[1].textContent,
     overview:coverage.children.filter(n=>n.textContent.startsWith('Luftfeuchte:')).map(n=>n.textContent)});
   assert.equal(f.button(card),original);
  }
  assert.equal(f.counts().wire,3);f.dispose();console.log('HUMIDITY_UPPER_BOUND='+JSON.stringify(observed));
  assert.deepEqual(observed,cases.map(([raw,valid])=>({raw,valid,invalid:!valid,detail:'Aktuell gemeldet: '+(valid?raw+' %':'Unbekannt'),overview:['Luftfeuchte: '+(valid?raw+' %':'Unbekannt')]})));
 });

 await t.test('Humidity exact boundary keeps equivalent decimal and exponent spellings, including immediately below 100',async()=>{
  const {invalidStockReading:invalid}=await lib;
  const cases=[
   ['+000100.0000',true],['100.',true],['.1e3',true],['0000.010000000000000000e4',true],
   ['99.9999999999999999',true],['9.99999999999999999e1',true],['0.00999999999999999999e4',true],
   ['+000100.000000000000001',false],['0001.00000000000000001e+002',false],
   ['0.0100000000000000001e4',false],['1000000000000000001e-16',false],
   ['-0.00000000000000001',false],['0',true],['100.001',false],['-1e-400',false],['1e-400',false]
  ];
  for(const [raw,valid] of cases)assert.equal(invalid({deviceClass:'humidity',state:raw,numeric:raw,unit:'%'}),!valid,raw);
 });

 await t.test('Original name starts with the visible action and identifies the exact namesake without a new read',async()=>{
  const f=await groupedFixture('binary_sensor.office',{homonyms:true}),before=f.counts();
  for(const entity of ['light.fixture','light.east']){
   const card=f.card('office',entity),button=f.button(card),label=card.children[0].textContent;
   assert.equal(button.textContent,'Original in Home Assistant öffnen');
   assert.equal(label,'Decke ('+entity+')');assert.equal(button.attrs['aria-label'],button.textContent+': '+label);
  }
  f.draw();assert.equal(f.counts().reads,before.reads);assert.equal(f.counts().wire,3);
  assert.equal(f.controls.length,0);assert.equal(f.originals.length,0);f.dispose();
 });
 await t.test('Renamed open member explains retirement locally without reviving the old action or touching its grouped peer',async()=>{
  const f=await groupedFixture('binary_sensor.office',{homonyms:true,peerName:'Wand'});
  const card=f.open('office','light.fixture'),peer=f.open('office','switch.fixture'),button=f.button(card),other=f.button(peer);
  const click=button.onclick,old=f.controls[0],status=card.children.find(n=>n.attrs.role==='status');
  assert.equal(card.parentNode.parentNode,peer.parentNode.parentNode);assert(status.hidden&&old.isCurrent());other.focus();
  const row=f.f.input.states.find(s=>s.entity_id==='light.fixture'),before=f.counts();
  row.attributes.friendly_name='Stehlampe';f.draw();
  assert.equal(f.counts().reads,before.reads+2);assert.equal(f.card('office','light.fixture'),card);
  assert.equal(card.children[0].textContent,'Stehlampe');assert.equal(card.children[1].textContent,'Aktuell gemeldet: Aus');
  assert.equal(f.button(card),undefined);assert.equal(f.nodes[0].isConnected,false);assert.equal(old.isCurrent(),false);
  assert(status.isConnected&&!status.hidden);assert.equal(status.textContent,'Bedienung und Original nicht mehr bestätigt. Zone über die Zonenübersicht erneut öffnen.');
  const reads=f.counts().reads;card.open=false;card.events.get('toggle')?.();f.open('office','light.fixture');
  row.attributes.friendly_name='Decke';f.draw();await click({isTrusted:true,currentTarget:button});
  assert.equal(f.counts().reads,reads+1);assert.equal(f.controls.length,2);assert.equal(f.originals.length,0);
  assert.equal(f.button(card),undefined);assert(status.isConnected&&!status.hidden);assert.equal(old.isCurrent(),false);
  assert.equal(f.button(peer),other);assert.equal(f.d.activeElement,other);assert(f.controls[1].isCurrent());
  await other.onclick({isTrusted:true,currentTarget:other});assert.deepEqual(f.originals.map(o=>o.entity),['switch.fixture']);
  f.originals[0].onSettled();assert.equal(f.counts().wire,3);assert.equal(f.counts().watched,1);
  f.revoke();assert.equal(status.isConnected,false);assert.equal(f.content.children.length,0);f.dispose();
 });

 await t.test('Camera name retirement notice belongs only to the same current local owner after disposal',async()=>{
  for(const kind of ['ordinary','lost-active','lost-lease']){
   let f;f=await groupedFixture('binary_sensor.office',{cameras:true,afterDispose(){if(kind==='lost-active')f.deactivate();if(kind==='lost-lease')f.revoke();}});
   const card=f.card('office','camera.one');f.cameraVisible(card);f.open('office','camera.one');
   assert.equal(f.cameraCalls.length,1);const call=f.cameraCalls[0];assert(call.args.isCurrent());
   const button=f.button(card),oldClick=button.onclick,notice=card.children.find(n=>n.attrs.role==='status');
   f.f.input.states.find(x=>x.entity_id==='camera.one').attributes.friendly_name='Renamed camera';f.draw();
   await oldClick({isTrusted:true,currentTarget:button});
   assert.equal(call.args.isCurrent(),false);assert.equal(call.disposals,1);assert.equal(button.isConnected,false);
   assert.equal(notice.isConnected&&!notice.hidden,kind==='ordinary',kind);assert.equal(f.originals.length,0);assert.equal(f.counts().wire,3);
   f.dispose();
  }
 });

 await t.test('Same-name current lights get distinct visible and Original accessible labels without changing technical owner identity',async()=>{
  const f=await groupedFixture('binary_sensor.office',{homonyms:true}),a=f.card('office','light.fixture'),b=f.card('office','light.east'),unique=f.card('office','switch.fixture');
  const labelA=a.children[0].textContent,labelB=b.children[0].textContent;
  assert.notEqual(labelA,labelB);assert(labelA.includes('Decke')&&labelA.includes('light.fixture'));assert(labelB.includes('Decke')&&labelB.includes('light.east'));
  assert.equal(unique.children[0].textContent,'switch.fixture');
  f.open('office','light.fixture');f.open('office','light.east');const oa=f.button(a),ob=f.button(b);
  assert.notEqual(oa,ob);assert.equal(oa.attrs['aria-label'],'Original in Home Assistant öffnen: '+labelA);assert.equal(ob.attrs['aria-label'],'Original in Home Assistant öffnen: '+labelB);
  assert.deepEqual(f.controls.map(c=>[c.entity,c.name]),[['light.fixture','Decke'],['light.east','Decke']]);
  oa.focus();f.draw();assert.equal(f.card('office','light.fixture'),a);assert.equal(f.button(a),oa);assert.equal(f.d.activeElement,oa);
  await oa.onclick({isTrusted:true,currentTarget:oa});assert.equal(f.originals[0].entity,'light.fixture');assert.equal(f.originals[0].opener,oa);f.originals[0].onSettled();
  await ob.onclick({isTrusted:true,currentTarget:ob});assert.equal(f.originals[1].entity,'light.east');assert.equal(f.originals[1].opener,ob);f.originals[1].onSettled();
  const reserve=labelA;f.dispose();
  const g=await groupedFixture('binary_sensor.office',{homonyms:true,reserve}),natural=g.card('office','light.natural'),first=g.card('office','light.fixture'),second=g.card('office','light.east');
  assert.equal(natural.children[0].textContent,reserve);assert.notEqual(first.children[0].textContent,reserve);assert.notEqual(first.children[0].textContent,second.children[0].textContent);g.dispose();
  assert.equal(f.counts().wire,3);assert.equal(f.counts().watched,1);
 });
 await t.test('Current peer-only name collision updates existing accessible label without replacing focused exact current owner',async()=>{
  const f=await groupedFixture('binary_sensor.office',{homonyms:true,peerName:'Wand'}),a=f.open('office','light.fixture'),b=f.open('office','light.east'),oa=f.button(a),old=f.controls[0],peer=f.controls[1];
  assert.equal(a.children[0].textContent,'Decke');assert.equal(oa.attrs['aria-label'],'Original in Home Assistant öffnen: Decke');oa.focus();
  f.f.input.states.find(s=>s.entity_id==='light.east').attributes.friendly_name='Decke';f.draw();
  assert.equal(f.card('office','light.fixture'),a);assert.equal(f.card('office','light.east'),b);assert.equal(f.button(a),oa);assert.equal(f.d.activeElement,oa);
  assert(a.children[0].textContent.includes('light.fixture'));assert.equal(oa.attrs['aria-label'],'Original in Home Assistant öffnen: '+a.children[0].textContent);assert(old.isCurrent());assert.equal(peer.isCurrent(),false);
  assert.equal(f.controls.length,2);await oa.onclick({isTrusted:true,currentTarget:oa});assert.equal(f.originals.length,1);assert.equal(f.originals[0].entity,'light.fixture');f.originals[0].onSettled();
  assert.equal(f.counts().wire,3);assert.equal(f.counts().watched,1);f.dispose();
 });

 await t.test('Missing or replaced presentation helper never changes technical member authority or invokes foreign captions',async()=>{
  const f=await groupedFixture('binary_sensor.office',{homonyms:true,displayLabels:false}),a=f.open('office','light.fixture'),oa=f.button(a);
  assert.equal(a.children[0].textContent,'Decke');assert.equal(oa.attrs['aria-label'],'Original in Home Assistant öffnen: Decke');assert(f.controls[0].isCurrent());f.dispose();
  const g=await groupedFixture('binary_sensor.office',{homonyms:true}),card=g.open('office','light.fixture'),button=g.button(card),current=g.controls[0];button.focus();
  g.d.defaultView.PilotSuiteNativeHabitusLayout=freeze({memberLabels(){assert.fail('never invoke replaced presentation helper');}});g.draw();
  assert.equal(g.card('office','light.fixture'),card);assert.equal(g.button(card),button);assert.equal(g.d.activeElement,button);assert.equal(card.children[0].textContent,'Decke');
  assert.equal(button.attrs['aria-label'],'Original in Home Assistant öffnen: Decke');assert(current.isCurrent());assert.equal(g.counts().wire,3);g.dispose();
 });

 await t.test('Direct camera overview is passive, selected visible still adopts only one camera lifecycle',async()=>{
  const house=await groupedFixture(null,{cameras:true});
  assert.equal(house.cameraObservers.length,0);house.zone('office').open=true;house.open('office','camera.one');assert.equal(house.cameraCalls.length,0);house.draw();assert.equal(house.counts().wire,3);house.dispose();
  const f=await groupedFixture('binary_sensor.office',{cameras:true}),one=f.card('office','camera.one'),two=f.card('office','camera.two');
  assert.equal(f.cameraCalls.length,0);assert.equal(f.cameraObservers.length,1);assert.deepEqual(f.cameraObservers[0].options,{threshold:[0,.01]});assert.deepEqual(new Set(f.cameraObservers[0].nodes),new Set([one,two]));assert.equal(one.open,false);
  f.cameraVisible(one,two);assert.equal(one.open,true);assert.equal(two.open,false);assert.equal(f.cameraCalls.length,1);
  const c=f.cameraCalls[0];assert.deepEqual([c.args.anchor,c.args.entity],[ 'binary_sensor.office','camera.one']);assert.equal(c.activations,1);assert.equal(c.disposals,0);assert(c.args.isCurrent());assert(c.node.isConnected);assert.deepEqual(f.controls,[]);assert.deepEqual(f.originals,[]);
  f.draw();f.cameraVisible(two);assert.equal(f.cameraCalls.length,1);assert(c.syncs>0);assert.equal(c.activations,1);assert.equal(f.counts().wire,3);assert.equal(f.counts().watched,1);
  f.dispose();assert.equal(c.disposals,1);assert.equal(c.connectedAtDispose,true);assert.equal(c.localMedia,false);assert(!c.node.isConnected);assert.equal(c.args.isCurrent(),false);assert.equal(f.cameraObservers[0].stopped,true);
 });
 await t.test('New deliberate camera open retires previous exact camera before adopting next, no auto reopen',async()=>{
  const f=await groupedFixture('binary_sensor.office',{cameras:true}),one=f.card('office','camera.one'),two=f.card('office','camera.two');
  f.cameraVisible(one,two);const a=f.cameraCalls[0];f.open('office','camera.two');assert.equal(f.cameraCalls.length,2);const b=f.cameraCalls[1];
  assert.deepEqual(f.cameraOrder,['mount:camera.one','activate:camera.one','dispose:camera.one','mount:camera.two','activate:camera.two']);
  assert.equal(one.open,false);assert.equal(a.connectedAtDispose,true);assert.equal(a.disposals,1);assert(!a.node.isConnected);assert.equal(a.args.isCurrent(),false);assert(b.args.isCurrent());
  two.open=false;two.events.get('toggle')?.();assert.equal(b.disposals,1);assert.equal(b.connectedAtDispose,true);assert(!b.node.isConnected);f.cameraVisible(one,two);f.draw();assert.equal(f.cameraCalls.length,2);
  f.open('office','camera.one');assert.equal(f.cameraCalls.length,3);assert.equal(f.cameraCalls[2].activations,1);assert.equal(a.args.isCurrent(),false);f.dispose();
  // A deliberate open before the first visibility notification also spends
  // the single optional auto-preview, so closing it cannot auto-reopen.
  const g=await groupedFixture('binary_sensor.office',{cameras:true}),first=g.open('office','camera.one'),second=g.card('office','camera.two');
  assert.equal(g.cameraCalls.length,0);g.cameraVisible(first);assert.equal(g.cameraCalls.length,1);
  first.open=false;first.events.get('toggle')?.();g.cameraVisible(second);assert.equal(g.cameraCalls.length,1);assert.equal(second.open,false);g.dispose();
 });
 await t.test('Exact current camera visibility and physical mount must precede activation and retire on observation',async()=>{
  for(const kind of ['offscreen','hidden','collapsed']){
   const f=await groupedFixture('binary_sensor.office',{cameras:true}),card=f.card('office','camera.one');
   if(kind==='offscreen')card.rect={width:100,height:20,top:900,bottom:920,left:0,right:100};
   if(kind==='hidden')card.hidden=true;
   if(kind==='collapsed')f.zone('office').open=false;
   f.cameraVisible(card);f.open('office','camera.one');assert.equal(f.cameraCalls.length,0,kind);assert.deepEqual(f.controls,[]);f.dispose();
  }
  for(const kind of ['offscreen','hidden','collapsed','moved-camera','moved-sibling','rights']){
   const f=await groupedFixture('binary_sensor.office',{cameras:true}),card=f.card('office','camera.one');f.cameraVisible(card);f.open('office','camera.one');const c=f.cameraCalls[0];
   assert(c.args.isCurrent());const foreign=new Node(f.d,'section'),sentinel=new Node(f.d,'p');f.outer.append(foreign);foreign.append(sentinel);
   if(kind==='offscreen'){card.rect={width:100,height:20,top:900,bottom:920,left:0,right:100};f.cameraVisible(card);}
   if(kind==='hidden'){card.hidden=true;f.draw();}
   if(kind==='collapsed'){f.zone('office').open=false;f.cameraVisible(card);}
   if(kind==='moved-camera'){foreign.append(c.node);assert.equal(c.args.isCurrent(),false);}
   if(kind==='moved-sibling'){foreign.append(f.card('office','switch.fixture').parentNode);assert.equal(c.args.isCurrent(),false);}
   if(kind==='rights')f.revoke();
   assert.equal(c.disposals,1,kind);assert.equal(c.localMedia,false);assert(!c.node.isConnected);assert.equal(c.args.isCurrent(),false);assert.equal(sentinel.parentNode,foreign);f.dispose();assert.equal(c.disposals,1);
  }
 });
 await t.test('Malformed, already-connected or failed camera lifecycle never begins unauthorized media or generic control',async()=>{
  for(const mode of ['getter','connected','activation-false']){
   const f=await groupedFixture('binary_sensor.office',{cameras:true,cameraMode:mode,observer:false}),card=f.open('office','camera.one'),c=f.cameraCalls[0];
   assert(c);assert.equal(c.activations,mode==='activation-false'?1:0);assert.equal(c.localMedia,false);assert.equal(c.args.isCurrent(),false);assert.deepEqual(f.controls,[]);
   assert.equal(c.disposals,mode==='activation-false'?1:0);
   if(mode==='connected')assert.equal(c.node.parentNode,f.outer); // not adopted; foreign mounted node not removed by binder
   else assert(!c.node.isConnected);
   f.draw();assert.equal(f.cameraCalls.length,1);assert(f.button(card));f.dispose();
  }
  const f=await groupedFixture('binary_sensor.office',{cameras:true,cameraCallback:false});
  const card=f.open('office','camera.one');assert.equal(f.cameraCalls.length,0);assert.equal(f.controls.length,0);assert(f.button(card));f.dispose();
 });
 await t.test('Unconfirmed camera disposal poisons only local camera lane; ordinary controls and Original remain',async()=>{
  const f=await groupedFixture('binary_sensor.office',{cameras:true,cameraMode:'dispose-false',observer:false}),one=f.open('office','camera.one'),a=f.cameraCalls[0];
  f.open('office','camera.two');assert.equal(a.disposals,1);assert.equal(f.cameraCalls.length,1);assert.equal(a.args.isCurrent(),false);assert(!a.node.isConnected);assert.equal(one.open,false);
  const light=f.open('office','light.fixture');assert.equal(f.controls.length,1);assert(f.controls[0].isCurrent());assert(f.button(light));
  await f.button(f.card('office','camera.two')).onclick({isTrusted:true,currentTarget:f.button(f.card('office','camera.two'))});assert.equal(f.originals.length,1);f.dispose();
 });

 await t.test('Existing observer clipping threshold proves actual visibility before any automatic or manual camera mount',async()=>{
  const f=await groupedFixture('binary_sensor.office',{cameras:true}),one=f.card('office','camera.one'),two=f.card('office','camera.two');
  // Positive rectangle in viewport is not a visible clip witness.
  for(const ratio of [0,.005,NaN,2]){f.cameraReport(one,true,ratio);assert.equal(one.open,false);assert.equal(f.cameraCalls.length,0);}
  f.open('office','camera.one');assert.equal(f.cameraCalls.length,0);
  f.cameraReport(one,false,1);f.cameraReport(one,true,.009);assert.equal(f.cameraCalls.length,0);
  f.cameraReport(one,true,.01);assert.equal(f.cameraCalls.length,1);const c=f.cameraCalls[0];assert.equal(c.activations,1);assert(c.args.isCurrent());
  f.cameraReport(one,true,.005);assert.equal(c.disposals,1);assert.equal(c.args.isCurrent(),false);assert(!c.node.isConnected);assert.equal(c.connectedAtDispose,true);
  f.cameraReport(one,true,1);f.cameraVisible(two);assert.equal(f.cameraCalls.length,1);assert.equal(two.open,false);f.dispose();
 });

});

async function localStyxStockFixture(mutate=()=>{}){
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,readDirectStockStyxMeasurement:ask}=await lib,f=directFixture();
 const add=(id,labels,state,attributes)=>{f.input.entities.push({entity_id:id,labels});f.input.states.push({entity_id:id,state,attributes});};
 add('sensor.room_temperature',['office'],'18.75',{device_class:'temperature',unit_of_measurement:'°C',friendly_name:'Gleich'});
 add('sensor.room_lux',['office'],'0',{device_class:'illuminance',unit_of_measurement:'lx',friendly_name:'Gleich'});
 mutate(f,add);
 const source=await capture(f.facade,()=>true);let alive=true,active=true,reads=0;
 const current=()=>alive,scope=()=>active;
 const publication=()=>Object.freeze({...project(source,f.states()),current});
 const reader=()=>{reads++;return publication();};
 return {f,ask,publication,reader,scope,current,get reads(){return reads;},retire:()=>{alive=false;},leave:()=>{active=false;}};
}
test('direct local Styx typed exact selected current temperature, Lux zero and presence signals, no added HA request',async()=>{
 const v=await localStyxStockFixture(),anchor='binary_sensor.office',p=v.publication();
 assert.equal(p.completeRoster,true);
 const answer=(kind,a=anchor)=>v.ask(p,a,kind,v.scope,v.reader);
 let r=answer('temperature');assert.equal(r.code,'measurement');assert.match(r.answer,/18,75 °C.*Beim Lesen/);
 assert.equal(answer('illuminance').code,'measurement');assert.match(answer('illuminance').answer,/0 lx/);
 assert.match(answer('presence').answer,/inaktiv.*kein sicherer Nachweis über Personen/);
 assert.match(answer('presence','binary_sensor.kitchen').answer,/aktiv.*kein sicherer Nachweis über Personen/);
 const sample=v.f.input.states.find(x=>x.entity_id==='sensor.room_temperature');sample.state='20.5';
 r=answer('temperature');assert.match(r.answer,/20,5 °C/);assert(!r.answer.includes('18,75'));
 assert.deepEqual(Object.keys(r).sort(),['answer','choices','code']);assert.deepEqual(r.choices,[]);assert(Object.isFrozen(r));assert.match(r.answer,/Kein Geräteauftrag\.$/);
 assert(!r.answer.includes('sensor.room_temperature'));assert.equal(v.reads,12);assert.equal(v.f.calls.length,3);
});
test('direct local Styx humidity uses the identical admitted singleton report including exact decimal bounds and zero, no new HA request',async()=>{
 const a='binary_sensor.office',v=await localStyxStockFixture((f,add)=>add('sensor.room_humidity',['office'],'42.5',{device_class:'humidity',unit_of_measurement:'%'}));
 const sample=v.f.input.states.find(x=>x.entity_id==='sensor.room_humidity'),ask=()=>v.ask(v.publication(),a,'humidity',v.scope,v.reader);
 for(const value of ['42.5','0','100','99.9999999999999999']){
  sample.state=value;const reply=ask();assert.equal(reply.code,'measurement');assert(reply.answer.includes('Luftfeuchtigkeit '+value.replace('.',',')+' %'));assert.match(reply.answer,/Kein Geräteauftrag\.$/);assert.deepEqual(reply.choices,[]);
 }
 for(const value of ['100.000000000000001','-1','unknown','unavailable']){
  sample.state=value;const reply=ask();assert.equal(reply.code,'measurement_unavailable');assert.doesNotMatch(reply.answer,/Luftfeuchtigkeit .* %/);
 }
 sample.state='42.5';
 for(const key of ['restored','assumed_state']){sample.attributes[key]=true;assert.equal(ask().code,'measurement_unavailable');delete sample.attributes[key];}
 for(const [kind,unit] of [['moisture','%'],['absolute_humidity','g/m³'],['humidity','g/m³']]){
  sample.attributes.device_class=kind;sample.attributes.unit_of_measurement=unit;assert.equal(ask().code,'measurement_unavailable');
 }
 sample.attributes.device_class='humidity';sample.attributes.unit_of_measurement='%';assert.equal(ask().code,'measurement');
 assert.equal(v.reads,28);assert.equal(v.f.calls.length,3);
});
test('direct local Styx humidity rejects shared or multiple sensors, partial and stale owner without guessing',async()=>{
 const a='binary_sensor.office';
 for(const mode of ['shared','multiple']){
  const v=await localStyxStockFixture((f,add)=>{add('sensor.h',['office',...(mode==='shared'?['kitchen']:[])],'42',{device_class:'humidity',unit_of_measurement:'%'});
   if(mode==='multiple')add('sensor.h2',['office'],'unknown',{device_class:'humidity',unit_of_measurement:'%'});});
  const reply=v.ask(v.publication(),a,'humidity',v.scope,v.reader);assert.equal(reply.code,'ambiguous');assert.doesNotMatch(reply.answer,/42 %/);assert.equal(v.f.calls.length,3);
 }
 const v=await localStyxStockFixture((f,add)=>add('sensor.h',['office'],'42',{device_class:'humidity',unit_of_measurement:'%'})),p=v.publication();
 assert.equal(v.ask({...p,completeRoster:false},a,'humidity',v.scope,v.reader).code,'read_denied');
 assert.equal(v.ask(p,'binary_sensor.foreign','humidity',v.scope,v.reader).code,'read_denied');assert.equal(v.reads,0);
 const reply=v.ask(p,a,'humidity',v.scope,()=>{v.retire();return v.publication();});assert.equal(reply.code,'read_denied');assert.equal(v.f.calls.length,3);
});
test('direct local Styx retains all prior report semantics and never turns ambiguous or unreliable present state into a measurement',async()=>{
 const anchor='binary_sensor.office';
 for(const mode of ['shared','multiple','unknown','restored','assumed','wrong-unit','negative','missing-class','invalid-temperature']){
  const v=await localStyxStockFixture((f,add)=>{
   const row=f.input.entities.find(x=>x.entity_id==='sensor.room_lux'),state=f.input.states.find(x=>x.entity_id==='sensor.room_lux');
   if(mode==='shared')row.labels.push('kitchen');
   if(mode==='multiple')add('sensor.other_lux',['office'],'unavailable',{device_class:'illuminance',unit_of_measurement:'lx'});
   if(mode==='unknown')state.state='unknown';
   if(mode==='restored')state.attributes.restored=true;
   if(mode==='assumed')state.attributes.assumed_state=true;
   if(mode==='wrong-unit')state.attributes.unit_of_measurement='%';
   if(mode==='negative')state.state='-1';
   if(mode==='missing-class')delete state.attributes.device_class;
   if(mode==='invalid-temperature')f.input.states.find(x=>x.entity_id==='sensor.room_temperature').state='-300';
  });
  const result=v.ask(v.publication(),anchor,mode==='invalid-temperature'?'temperature':'illuminance',v.scope,v.reader);
  assert.equal(result.code,mode==='shared'||mode==='multiple'?'ambiguous':'measurement_unavailable',mode);
  assert(!/0 lx|-1 lx|-300 °C/.test(result.answer),mode);assert.equal(v.f.calls.length,3);
 }
 const v=await localStyxStockFixture(f=>{f.input.states.find(x=>x.entity_id==='binary_sensor.office').state='unknown';});
 const r=v.ask(v.publication(),anchor,'presence',v.scope,v.reader);assert.equal(r.code,'measurement_unavailable');assert.doesNotMatch(r.answer,/inaktiv|aktiv/);
});
test('direct local Styx denies partial, unknown anchor, unsupported type and stale selected scope without extra query',async()=>{
 const a='binary_sensor.office',v=await localStyxStockFixture(),p=v.publication();
 assert.equal(v.ask(p,null,'temperature',v.scope,v.reader).code,'unknown');assert.equal(v.ask(p,a,'set_temperature',v.scope,v.reader).code,'type');
 assert.equal(v.ask(p,'binary_sensor.foreign','temperature',v.scope,v.reader).code,'read_denied');
 assert.equal(v.ask({...p,completeRoster:false},a,'temperature',v.scope,v.reader).code,'read_denied');assert.equal(v.reads,0);
 for(const mode of ['foreign-lease','anchor','tag','visual','candidate','shared','partial','dup-zone','dup-member','accessor']){
  let reads=0,getters=0;
  const newer=()=>{
   reads++;
   if(mode==='foreign-lease')return {...p,current:()=>true};
   if(mode==='partial')return {...p,completeRoster:false};
   if(mode==='dup-zone')return {...p,zones:[...p.zones,p.zones[0]]};
   const zones=p.zones.map(z=>{
    if(mode==='shared'&&z.id!==a)return {...z,members:[...z.members,p.zones.find(k=>k.id===a).members.find(m=>m.id==='sensor.room_temperature')]};
    if(z.id!==a)return z;
    if(mode==='anchor')return {...z,id:'binary_sensor.other'};
    if(mode==='tag')return {...z,tag:'other'};
    if(mode==='visual')return {...z,visual_id:'registry:'+'f'.repeat(32)};
    if(mode==='dup-member')return {...z,members:[...z.members,z.members[0]]};
    return {...z,members:z.members.map(m=>{
     if(m.id!=='sensor.room_temperature')return m;
     if(mode==='accessor'){const copy={...m};Object.defineProperty(copy,'deviceClass',{enumerable:true,get(){getters++;return 'temperature';}});return copy;}
     return {...m,id:'sensor.other_temperature'};
    })};
   });return {...p,zones};
  };
  assert.equal(v.ask(p,a,'temperature',v.scope,newer).code,'read_denied',mode);assert.equal(reads,1);assert.equal(getters,0);
 }
 assert.equal(v.f.calls.length,3);
});
test('direct local Styx current publication and actual owner check bracket both local no-I/O reads; changed value is not a current answer',async()=>{
 const a='binary_sensor.office';
 for(const mode of ['retired-before','left-before','retired-held','left-held','retired-last','changed-live-value','throw']){
  const v=await localStyxStockFixture(),p=v.publication();let calls=0;
  if(mode==='retired-before')v.retire();if(mode==='left-before')v.leave();
  const result=v.ask(p,a,'temperature',v.scope,()=>{
   calls++;
   if(mode==='retired-held')v.retire();if(mode==='left-held')v.leave();if(mode==='retired-last'&&calls===2)v.retire();
   if(mode==='changed-live-value'&&calls===2)v.f.input.states.find(x=>x.entity_id==='sensor.room_temperature').state='22';
   if(mode==='throw')throw Error('unadmitted');
   return v.publication();
  });
  assert.equal(result.code,mode==='changed-live-value'?'measurement_unavailable':'read_denied',mode);
  assert.doesNotMatch(result.answer,/18,75 °C|22 °C/);assert.equal(calls,mode.endsWith('before')?0:['retired-last','changed-live-value'].includes(mode)?2:1,mode);assert.equal(v.f.calls.length,3);
 }
});

function directMotionIdentityFixture(){
 const f=directFixture(),anchor='binary_sensor.kitchen',entity='binary_sensor.motion_one',
  peer='binary_sensor.motion_two',uid='opaque:zwave_js/145.0 [motion]';
 let serial=1;
 const registry=(row,platform='demo',unique_id)=>({
  ...row,id:row.id??(serial++).toString(16).padStart(32,'0'),
  platform,hidden_by:row.hidden_by??null,disabled_by:row.disabled_by??null,
  ...(unique_id===undefined?{}:{unique_id})});
 f.input.entities=f.input.entities.map(row=>registry(row,'demo',
  row.entity_id.startsWith('binary_sensor.')?'root/'+row.entity_id:undefined));
 const motion=registry({entity_id:entity,labels:['kitchen'],name:'Gleicher Name'},'zwave_js',uid),
  other=registry({entity_id:peer,labels:['office'],name:'Gleicher Name'},'zwave_js','other/opaque');
 f.input.entities.push(motion,other);
 const state={entity_id:entity,state:'on',attributes:{device_class:'motion'}},
  peerState={entity_id:peer,state:'off',attributes:{device_class:'motion'}};
 f.input.states.push(state,peerState);
 return {f,anchor,entity,peer,uid,motion,other,state,registry,identity:{entity_id:entity,platform:'zwave_js',unique_id:uid}};
}
test('direct selected motion identity is a private exact same-Registry match, never a public uid or history grant',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,readDirectStockMotionIdentity:read}=await lib;
 const v=directMotionIdentityFixture(),{f,anchor,entity,uid,identity}=v;
 const source=await capture(f.facade,()=>true),states=f.states();
 assert.equal(source.entities.find(row=>row.entity_id===entity).unique_id,uid);
 const visible=project(source,states);
 assert.equal(visible.completeRoster,true);
 assert.equal(visible.zones.find(z=>z.id===anchor).members.find(m=>m.id===entity).motionEligible,true);
 assert(!JSON.stringify(visible).includes(uid));
 const proof=read(source,anchor,entity,()=>true,()=>states);
 assert(proof&&Object.isFrozen(proof)&&proof.current());
 assert.equal(proof.anchor,anchor);assert.equal(proof.tag,'kitchen');assert.equal(proof.entity_id,entity);
 assert.equal(proof.registry_id,v.motion.id);assert.equal(proof.platform,'zwave_js');
 assert.equal(proof.unique_id,undefined);assert(!JSON.stringify(proof).includes(uid));
 assert(proof.matchesIdentity(identity));
 for(const candidate of [{...identity,unique_id:'other/opaque'},{...identity,platform:'hue'},
  {...identity,entity_id:v.peer},{...identity,extra:true},Object.create(identity)]){
   assert.equal(proof.matchesIdentity(candidate),false);
 }
 assert(proof.current()&&proof.matchesIdentity(identity));
 assert.deepEqual(f.calls.sort(),Object.keys(f.byType).sort());
});
test('private motion uid is an own opaque bounded field; original rule and scene uid policy and public projection unchanged',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,readDirectStockMotionIdentity:read}=await lib;
 const v=directMotionIdentityFixture(),{f,registry,uid,entity}=v;
 const rule=registry({entity_id:'automation.test_rule',labels:['kitchen']},'automation','RULE_1'),
  scene=registry({entity_id:'scene.test_scene',labels:['kitchen']},'homeassistant','SCENE-2'),
  invalid=registry({entity_id:'automation.invalid_uid',labels:['kitchen']},'automation','unsafe:/opaque'),
  sensor=registry({entity_id:'sensor.private_uid',labels:['kitchen']},'demo','not-a-motion-private-id');
 f.input.entities.push(rule,scene,invalid,sensor);
 const source=await capture(f.facade,()=>true);
 const copied=id=>source.entities.find(r=>r.entity_id===id);
 assert.equal(copied(entity).unique_id,uid);
 assert.equal(copied(rule.entity_id).unique_id,'RULE_1');
 assert.equal(copied(scene.entity_id).unique_id,'SCENE-2');
 assert.equal(copied(invalid.entity_id).unique_id,undefined);
 assert.equal(copied(sensor.entity_id).unique_id,undefined);
 assert.doesNotMatch(JSON.stringify(project(source,f.states())),/RULE_1|SCENE-2|opaque:zwave_js|not-a-motion-private-id/);
 for(const change of [
  m=>delete m.unique_id,m=>{m.unique_id=' '.repeat(5);},m=>{m.unique_id='x'.repeat(513);},
  m=>{m.unique_id='bad\u0000id';},
  m=>{delete m.unique_id;Object.setPrototypeOf(m,{unique_id:uid});},
  m=>{delete m.unique_id;Object.defineProperty(m,'unique_id',{enumerable:true,get(){assert.fail('never invoke uid accessor');}});}
 ]){
  const n=directMotionIdentityFixture();change(n.motion);
  const scope=await capture(n.f.facade,()=>true),stateMap=n.f.states();
  assert(scope);assert.equal(read(scope,n.anchor,n.entity,()=>true,()=>stateMap),null);
  assert.equal(n.f.calls.length,3);
 }
 assert.equal(f.calls.length,3);
});
test('motion identity rejects collisions across the complete original registered roster, not just displayed motion rows',async()=>{
 const {readDirectStockRegistrySnapshot:capture,readDirectStockMotionIdentity:read}=await lib;
 for(const change of [
  v=>v.f.input.entities.push({...v.motion,id:'e'.repeat(32),labels:['office']}),
  v=>{v.other.id=v.motion.id;v.other.hidden_by='user';},
  v=>{v.other.unique_id=v.uid;v.other.hidden_by='user';},
  v=>{delete v.other.unique_id;},
  v=>{delete v.motion.platform;},
  v=>{v.f.input.entities.find(r=>r.entity_id==='sensor.shared').id=v.motion.id;},
  v=>{delete v.f.input.entities.find(r=>r.entity_id==='sensor.shared').id;}
 ]){
  const v=directMotionIdentityFixture();change(v);
  const source=await capture(v.f.facade,()=>true),states=v.f.states();assert(source);
  assert.equal(read(source,v.anchor,v.entity,()=>true,()=>states),null);
  assert.equal(v.f.calls.length,3);
 }
});
test('motion identity requires exact own on/off motion State and one directly admitted current zone',async()=>{
 const {readDirectStockRegistrySnapshot:capture,readDirectStockMotionIdentity:read}=await lib;
 for(const change of [
  v=>{v.state.state='unavailable';},v=>{v.state.attributes.device_class='occupancy';},
  v=>{v.state.attributes.restored=true;},v=>{v.state.attributes.assumed_state=true;},
  v=>{v.state.attributes=Object.create({device_class:'motion'});},
  v=>{v.state.entity_id=v.peer;},v=>{v.motion.hidden_by='user';},
  v=>{v.motion.disabled_by='user';},v=>{v.motion.labels.push('office');},
  v=>{v.motion.labels=[];},v=>{v.f.input.states.shift();}
 ]){
  const v=directMotionIdentityFixture();change(v);
  const scope=await capture(v.f.facade,()=>true),states=v.f.states();assert(scope);
  assert.equal(read(scope,v.anchor,v.entity,()=>true,()=>states),null);
  assert.equal(v.f.calls.length,3);
 }
 const v=directMotionIdentityFixture();v.state.state='off';
 const scope=await capture(v.f.facade,()=>true),states=v.f.states();
 assert(read(scope,v.anchor,v.entity,()=>true,()=>states)?.matchesIdentity(v.identity));
 assert.equal(read(scope,'binary_sensor.office',v.entity,()=>true,()=>states),null);
 assert.equal(read(scope,v.anchor,v.peer,()=>true,()=>states),null);
 assert.equal(v.f.calls.length,3);
});
test('private motion read brackets the same current owner and State map; observed loss retires exact receipt',async()=>{
 const {readDirectStockRegistrySnapshot:capture,readDirectStockMotionIdentity:read}=await lib,v=directMotionIdentityFixture();
 const source=await capture(v.f.facade,()=>true);
 let states=v.f.states(),active=true,reads=0;
 const current=()=>active,stateMap=()=>{reads++;return states;};
 assert.equal(read({...source},v.anchor,v.entity,current,stateMap),null);
 assert.equal(read(source,v.anchor,v.entity,()=>false,stateMap),null);assert.equal(reads,0);
 let during=0;
 assert.equal(read(source,v.anchor,v.entity,current,()=>{if(++during===2)active=false;return states;}),null);
 active=true;let changing=0;
 assert.equal(read(source,v.anchor,v.entity,current,()=>++changing===1?states:{...states}),null);
 const proof=read(source,v.anchor,v.entity,current,stateMap);
 assert(proof?.matchesIdentity(v.identity));assert(proof.current());
 states={...states,[v.entity]:{...states[v.entity],state:'off'}};
 assert(proof.current()&&proof.matchesIdentity(v.identity));
 const healthy=states;
 states={...states,[v.entity]:{...states[v.entity],attributes:{device_class:'occupancy'}}};
 assert.equal(proof.current(),false);states=healthy;
 assert.equal(proof.current(),false);assert.equal(proof.matchesIdentity(v.identity),false);
 const fresh=read(source,v.anchor,v.entity,current,stateMap);assert(fresh?.matchesIdentity(v.identity));
 active=false;assert.equal(fresh.matchesIdentity(v.identity),false);active=true;
 assert.equal(fresh.current(),false);
 assert.equal(v.f.calls.length,3);
});

test('direct effect registry identity retained only privately from existing full list; hidden/foreign/invalid rows not public',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project}=await lib,f=directFixture();
 const uid='opaque current effect/1',rows=[
  {entity_id:'timer.effect_test',platform:'timer',labels:['kitchen'],unique_id:uid},
  {entity_id:'light.effect_test',platform:'demo',labels:['kitchen'],unique_id:'opaque current effect/2'},
  {entity_id:'switch.effect_test',platform:'demo',labels:['office'],unique_id:'opaque current effect/3'},
  {entity_id:'light.effect_hidden',platform:'demo',labels:['foreign'],unique_id:'opaque current effect/2',hidden_by:'user'},
  {entity_id:'sensor.effect_other',platform:'demo',labels:['kitchen'],unique_id:'not effect private'},
  {entity_id:'timer.effect_invalid',platform:'timer',labels:['kitchen'],unique_id:'x'.repeat(193)},
  {entity_id:'switch.effect_invalid',platform:'demo',labels:['kitchen'],unique_id:'bad\u0000id'},
  {entity_id:'light.effect_blank',platform:'demo',labels:['kitchen'],unique_id:'   '}
 ].map((r,i)=>({id:(i+50).toString(16).padStart(32,'0'),hidden_by:null,disabled_by:null,...r}));
 const accessor={id:'f'.repeat(32),entity_id:'light.effect_getter',platform:'demo',labels:['foreign']};
 Object.defineProperty(accessor,'unique_id',{enumerable:true,get(){assert.fail('never invoke uid getter');}});rows.push(accessor);
 const inherited=Object.create({unique_id:'inherited effect uid'});Object.assign(inherited,{id:'e'.repeat(32),entity_id:'light.effect_inherited',platform:'demo',labels:['foreign']});rows.push(inherited);
 f.input.labels.push({label_id:'foreign'});f.input.entities.push(...rows);for(const r of rows.slice(0,3))f.input.states.push({entity_id:r.entity_id,state:r.entity_id.startsWith('timer.')?'active':'on',attributes:{}});
 const source=await capture(f.facade,()=>true),copy=id=>source.entities.find(r=>r.entity_id===id);
 assert(source);
 for(const r of rows.slice(0,4))assert.equal(copy(r.entity_id).unique_id,r.unique_id);
 for(const r of rows.slice(4))assert.equal(copy(r.entity_id).unique_id,undefined);
 const publication=project(source,f.states());assert(publication&&publication.completeRoster);
 assert.doesNotMatch(JSON.stringify(publication),/opaque current effect|not effect private|unique_id|inherited effect uid/);
 assert.equal(f.calls.length,3);assert.deepEqual(f.calls.sort(),Object.keys(f.byType).sort());
});

function directMotionBatchFixture(count=2){
 const v=directMotionIdentityFixture(),{f}=v;
 const requests=[{anchor:v.anchor,entity:v.entity},{anchor:'binary_sensor.office',entity:v.peer}];
 for(let i=2;i<count;i++){
  const entity='binary_sensor.motion_batch_'+i,tag=i%2?'office':'kitchen';
  f.input.entities.push(v.registry({entity_id:entity,labels:[tag],name:'Gleicher Name'},'zwave_js','batch/opaque '+i));
  f.input.states.push({entity_id:entity,state:i%2?'on':'off',attributes:{device_class:'motion'}});
  requests.push({anchor:'binary_sensor.'+tag,entity});
 }
 const pairs=()=>Object.freeze(requests.map(row=>Object.freeze({...row})));
 const compact=()=>Object.fromEntries(f.input.entities.map(row=>{
  // Stock compact frontend may omit integration-private ID and uid.
  const {id,unique_id,...rest}=row;return [row.entity_id,{...rest,labels:[...rest.labels]}];
 }));
 const candidates=()=>Object.freeze(requests.map(({entity})=>{
  const row=f.input.entities.find(r=>r.entity_id===entity);
  return Object.freeze({entity_id:entity,platform:row.platform,unique_id:row.unique_id});
 }));
 return {...v,requests,pairs,compact,candidates};
}
const directMotionOwnerRoster=publication=>JSON.stringify(publication.zones.map(zone=>[zone.id,zone.tag,zone.visual_id??null,zone.members.map(row=>row.id).sort()]).sort((a,b)=>a[0].localeCompare(b[0])));
function directMotionMaps(states,entities){return Object.freeze({states,entities});}

test('direct motion batch uses one existing stock projection per observed 48-leaf validation, no per-entity projection or UID output',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,readDirectStockMotionIdentity:single,readDirectStockMotionBatch:batch}=await lib;
 const v=directMotionBatchFixture(48),source=await capture(v.f.facade,()=>true),actual=v.f.states(),compact=v.compact(),pairs=v.pairs();
 const expected=directMotionOwnerRoster(project(source,actual));
 let full=0,local=0;
 const states=new Proxy(actual,{getOwnPropertyDescriptor(target,key){if(key==='sensor.shared')full++;return Reflect.getOwnPropertyDescriptor(target,key);}});
 const singles=pairs.map(({anchor,entity})=>single(source,anchor,entity,()=>true,()=>states));
 assert(singles.every(Boolean));assert.equal(full,48);
 full=0;assert(singles.every((proof,i)=>proof.matchesIdentity(v.candidates()[i])));assert.equal(full,96);
 full=0;
 const maps=()=>{local++;return directMotionMaps(states,compact);};
 const result=batch(source,pairs,()=>true,maps,expected);
 assert(result&&Object.isFrozen(result)&&Object.isFrozen(result.rows));assert.equal(result.rows.length,48);assert.equal(full,1);assert.equal(local,2);
 assert(result.matchesIdentities(v.candidates()));assert.equal(full,2);
 assert(result.current());assert.equal(full,3);
 assert.deepEqual(result.rows.map(row=>row.entity_id),pairs.map(pair=>pair.entity));
 for(const row of result.rows){assert(Object.isFrozen(row));assert.equal(Object.hasOwn(row,'unique_id'),false);}
 assert.doesNotMatch(JSON.stringify(result),/opaque:zwave_js|batch\/opaque|other\/opaque/);
 const wrong=Object.freeze(v.candidates().map((row,i)=>i===0?Object.freeze({...row,unique_id:'wrong'}):row));
 assert.equal(result.matchesIdentities(wrong),false);assert.equal(full,4);assert(result.current());assert.equal(full,5);
 assert.deepEqual(v.f.calls.sort(),Object.keys(v.f.byType).sort());
});

test('direct motion batch rejects nonexact selection, copied/partial/foreign roster and overflow without new registry reads',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,readDirectStockMotionBatch:batch}=await lib;
 const v=directMotionBatchFixture(),source=await capture(v.f.facade,()=>true),states=v.f.states(),compact=v.compact();
 const expected=directMotionOwnerRoster(project(source,states)),pairs=v.pairs();
 let reads=0;const maps=()=>{reads++;return directMotionMaps(states,compact);};
 const cases=[pairs.slice(),Object.freeze([pairs[0]]),Object.freeze([pairs[0],pairs[0]]),
  Object.freeze([Object.freeze({...pairs[0],tag:'kitchen'}),pairs[1]]),
  Object.freeze([Object.freeze({anchor:pairs[0].anchor,entity:pairs[0].anchor}),pairs[1]]),
  Object.freeze([Object.freeze({anchor:pairs[0].anchor,entity:'binary_sensor.office'}),pairs[1]]),
  Object.freeze([pairs[0],Object.freeze({...pairs[1],anchor:pairs[0].anchor})]),
  Object.freeze([Object.freeze({anchor:'binary_sensor.foreign',entity:pairs[0].entity}),pairs[1]]),
  Object.freeze([Object.freeze({...pairs[0],entity:'binary_sensor.foreign'}),pairs[1]]),
  Object.freeze([Object.freeze(Object.create(pairs[0])),pairs[1]]),
  Object.freeze(Array.from({length:49},(_,i)=>Object.freeze({anchor:i%2?'binary_sensor.office':v.anchor,entity:'binary_sensor.x'+i}))),
  Object.freeze([Object.freeze({get anchor(){assert.fail('never invoke scope accessor');},entity:pairs[0].entity}),pairs[1]])];
 for(const p of cases)assert.equal(batch(source,p,()=>true,maps,expected),null);
 assert.equal(batch({...source},pairs,()=>true,maps,expected),null);
 assert.equal(batch(source,pairs,()=>false,maps,expected),null);
 assert.equal(batch(source,pairs,()=>true,maps,expected+' '),null);
 const partial={...states};delete partial['binary_sensor.office'];
 assert.equal(batch(source,pairs,()=>true,()=>directMotionMaps(partial,compact),expected),null);
 assert.equal(batch(source,pairs,()=>true,()=>({states,entities:compact}),expected),null);
 assert.equal(v.f.calls.length,3);
});

test('direct motion batch denies original and current compact collisions, optional contradicting IDs, malformed UID and wrapper State',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,readDirectStockMotionBatch:batch}=await lib;
 for(const change of [
  v=>{v.other.unique_id=v.uid;v.other.hidden_by='user';},
  v=>{v.other.id=v.motion.id;v.other.hidden_by='user';},
  v=>{v.motion.unique_id='bad\ud800';},v=>{v.other.unique_id='bad\udc00';},
  v=>{v.motion.labels.push('office');},v=>{v.state.attributes.entity_id=[v.peer];},
  v=>{v.state.attributes.restored=null;},v=>{v.state.attributes.device_class='occupancy';}
 ]){
  const v=directMotionBatchFixture();change(v);
  const source=await capture(v.f.facade,()=>true),states=v.f.states(),compact=v.compact();
  const pub=project(source,states);assert(pub);
  assert.equal(batch(source,v.pairs(),()=>true,()=>directMotionMaps(states,compact),directMotionOwnerRoster(pub)),null);
  assert.equal(v.f.calls.length,3);
 }
 const v=directMotionBatchFixture(),source=await capture(v.f.facade,()=>true),states=v.f.states(),expected=directMotionOwnerRoster(project(source,states));
 for(const change of [
  c=>{c[v.entity].id='f'.repeat(32);},c=>{c[v.entity].unique_id='wrong';},
  c=>{c[v.entity].registry_id='f'.repeat(32);},c=>{c[v.entity].unique_id=undefined;},
  c=>{Object.setPrototypeOf(c[v.entity],{unique_id:v.uid});},
  c=>{Object.defineProperty(c[v.entity],'unique_id',{enumerable:true,get(){assert.fail('never invoke compact uid getter');}});},
  c=>{c[v.entity].labels=['office'];},c=>{c[v.entity].hidden_by='user';},
  c=>{c[v.anchor].platform='foreign';},c=>{delete c[v.peer];},
  c=>{c['binary_sensor.foreign']={entity_id:'binary_sensor.foreign',platform:'zwave_js',unique_id:v.uid,hidden_by:'user',labels:[]};},
  c=>{c['sensor.foreign']={entity_id:'sensor.foreign',id:v.motion.id,labels:[]};}
 ]){
  const compact=v.compact();change(compact);
  assert.equal(batch(source,v.pairs(),()=>true,()=>directMotionMaps(states,compact),expected),null);
 }
 const good=v.compact();good[v.entity].id=v.motion.id;good[v.entity].unique_id=v.uid;
 assert(batch(source,v.pairs(),()=>true,()=>directMotionMaps(states,good),expected)?.matchesIdentities(v.candidates()));
 assert.equal(v.f.calls.length,3);
});

test('direct motion batch allows ordinary current State replacement and on/off, retires all exact leaves on observed loss and never revives',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,readDirectStockMotionBatch:batch}=await lib;
 const v=directMotionBatchFixture();v.motion.unique_id='opaque unicode \u{1f642}';
 const source=await capture(v.f.facade,()=>true);let states=v.f.states(),compact=v.compact(),active=true;
 const expected=directMotionOwnerRoster(project(source,states)),pairs=v.pairs();
 const maps=()=>directMotionMaps(states,compact),current=()=>active;
 const mint=()=>batch(source,pairs,current,maps,expected);
 let receipt=mint();assert(receipt?.matchesIdentities(v.candidates()));
 states={...states,[v.entity]:{...states[v.entity],state:'off'}};
 assert(receipt.current()&&receipt.matchesIdentities(v.candidates()));
 const healthy=states;
 states={...states,[v.peer]:{...states[v.peer],attributes:{device_class:'occupancy'}}};
 assert.equal(receipt.current(),false);states=healthy;assert.equal(receipt.current(),false);assert.equal(receipt.matchesIdentities(v.candidates()),false);
 receipt=mint();assert(receipt?.current());
 compact[v.entity].unique_id='changed';
 assert.equal(receipt.current(),false);delete compact[v.entity].unique_id;assert.equal(receipt.current(),false);
 receipt=mint();assert(receipt?.current());const original=compact[v.peer];compact[v.peer]={...original};
 assert.equal(receipt.current(),false);compact[v.peer]=original;assert.equal(receipt.current(),false);
 receipt=mint();assert(receipt?.current());active=false;assert.equal(receipt.matchesIdentities(v.candidates()),false);active=true;
 assert.equal(receipt.current(),false);assert(mint()?.current());assert.equal(v.f.calls.length,3);
});

test('direct motion batch brackets exact raw map refs and leaf identity after one projection, observed owner loss sticky',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,readDirectStockMotionBatch:batch}=await lib;
 const v=directMotionBatchFixture(),source=await capture(v.f.facade,()=>true),states=v.f.states(),entities=v.compact(),pairs=v.pairs();
 const expected=directMotionOwnerRoster(project(source,states));
 let reads=0,active=true;
 assert.equal(batch(source,pairs,()=>active,()=>directMotionMaps(++reads===1?states:{...states},entities),expected),null);
 reads=0;
 assert.equal(batch(source,pairs,()=>active,()=>directMotionMaps(states,++reads===1?entities:{...entities}),expected),null);
 reads=0;
 assert.equal(batch(source,pairs,()=>active,()=>{if(++reads===2)active=false;return directMotionMaps(states,entities);},expected),null);
 active=true;reads=0;
 const result=batch(source,pairs,()=>active,()=>{if(++reads===4)entities[v.peer].unique_id='contradiction';return directMotionMaps(states,entities);},expected);
 assert(result);
 assert.equal(result.current(),false);delete entities[v.peer].unique_id;
 assert.equal(result.current(),false);
 assert.equal(v.f.calls.length,3);
});

test('direct motion batch accepts the actual stock compact hidden own undefined and retires observed hidden changes',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,readDirectStockMotionBatch:batch}=await lib;
 const v=directMotionBatchFixture(),source=await capture(v.f.facade,()=>true),states=v.f.states(),compact=v.compact();
 // Stock Core omits hb for visible registry rows; the HA frontend
 // connection-mixin produces the enumerable own field hidden: entity.hb.
 for(const row of Object.values(compact)){const entity={};row.hidden=entity.hb;}
 assert(Object.hasOwn(compact[v.entity],'hidden')&&compact[v.entity].hidden===undefined);
 const expected=directMotionOwnerRoster(project(source,states)),pairs=v.pairs();
 const mint=()=>batch(source,pairs,()=>true,()=>directMotionMaps(states,compact),expected);
 let proof=mint();assert(proof?.matchesIdentities(v.candidates()));
 compact[v.entity].hidden=true;assert.equal(proof.current(),false);
 compact[v.entity].hidden=undefined;assert.equal(proof.current(),false);
 proof=mint();assert(proof?.current());
 compact[v.entity].hidden_by='user';assert.equal(proof.matchesIdentities(v.candidates()),false);
 compact[v.entity].hidden_by=null;assert.equal(proof.current(),false);
 for(const field of ['id','registry_id','unique_id','disabled','hidden_by','disabled_by']){
  const original=Object.getOwnPropertyDescriptor(compact[v.entity],field);
  Object.defineProperty(compact[v.entity],field,{enumerable:true,configurable:true,writable:true,value:undefined});
  assert.equal(mint(),null,field);
  if(original)Object.defineProperty(compact[v.entity],field,original);else delete compact[v.entity][field];
 }
 const row=compact[v.entity];delete row.hidden;Object.setPrototypeOf(row,{hidden:undefined});
 assert.equal(mint(),null);Object.setPrototypeOf(row,Object.prototype);
 Object.defineProperty(row,'hidden',{enumerable:true,configurable:true,get(){assert.fail('never invoke compact hidden accessor');}});
 assert.equal(mint(),null);delete row.hidden;row.hidden=undefined;
 assert(mint()?.current());assert.equal(v.f.calls.length,3);
});

test('independent direct motion batch admits actual stock compact own hidden undefined and never revives observed hidden',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,readDirectStockMotionBatch:batch}=await lib;
 const v=directMotionBatchFixture(),source=await capture(v.f.facade,()=>true),states=v.f.states(),pairs=v.pairs();
 // Core .12.3 _as_display_dict supplies hb only when actually hidden.
 // HA frontend 20261125.5/.7 connection-mixin materializes hidden: entity.hb
 // as an own enumerable data field even for a visible stock compact entry.
 const compact=Object.fromEntries(v.f.input.entities.filter(row=>!row.disabled_by).map(row=>[row.entity_id,{
  entity_id:row.entity_id,device_id:row.device_id??undefined,area_id:row.area_id??undefined,next_name_part:undefined,
  labels:[...row.labels],translation_key:undefined,platform:row.platform,entity_category:undefined,
  has_entity_name:undefined,name:row.name,icon:undefined,hidden:row.hidden_by?true:undefined,display_precision:undefined
 }]));
 const expected=directMotionOwnerRoster(project(source,states)),maps=()=>directMotionMaps(states,compact);
 for(const id of [v.anchor,'binary_sensor.office',v.entity,v.peer]){
  assert(Object.hasOwn(compact[id],'hidden')&&compact[id].hidden===undefined);
 }
 const receipt=batch(source,pairs,()=>true,maps,expected);
 assert(receipt?.matchesIdentities(v.candidates()),'actual visible compact stock shape must admit');
 compact[v.entity].hidden=true;assert.equal(receipt.current(),false);
 compact[v.entity].hidden=undefined;assert.equal(receipt.current(),false);
 assert.equal(receipt.matchesIdentities(v.candidates()),false);
 assert(batch(source,pairs,()=>true,maps,expected)?.current(),'fresh exact visible scope may admit');
 assert.equal(v.f.calls.length,3);
});

test('direct selected zone end only recognizes one exact existing role-tagged stock script',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project}=await lib;
 const script='script.office_end',role='pilotsuite_zone_end',owner='binary_sensor.office';
 const fixtureEnd=()=>{
  const f=directFixture();f.input.labels.push({label_id:role});
  f.input.entities.push({entity_id:script,id:'c'.repeat(32),platform:'script',labels:['office',role],area_id:null,device_id:null,entity_category:null,hidden_by:null,disabled_by:null});
  f.input.states.push({entity_id:script,state:'off',attributes:{friendly_name:'Z Original'}});return f;
 };
 const run=async(mutate=()=>{})=>{const f=fixtureEnd();mutate(f,f.input.entities.at(-1),f.input.states.at(-1));const source=await capture(f.facade,()=>true),pub=project(source,f.states());assert.equal(f.calls.length,3);return pub;};
 const valid=await run();assert.equal(valid.zones.find(z=>z.id===owner).endScript,script);
 assert.deepEqual(valid.zones.filter(z=>z.endScript).map(z=>z.id),[owner]);
 assert(Object.isFrozen(valid.zones.find(z=>z.id===owner)));assert.doesNotMatch(JSON.stringify(valid),/entity_category|unique_id|pilotsuite_zone_end/);
 const negatives=[
  (f,row)=>row.labels=['office'],
  (f,row)=>row.labels.push('kitchen'),
  (f,row)=>row.labels.push('other_area'),
  (f,row)=>row.platform='fixture',
  (f,row)=>row.device_id='d'.repeat(32),
  (f,row)=>row.area_id='a',
  (f,row)=>row.entity_category='diagnostic',
  (f,row)=>delete row.entity_category,
  (f,row)=>row.hidden_by='user',
  (f,row)=>row.disabled_by='user',
  (f,row)=>row.id=f.input.entities[0].id,
  (f,row,state)=>state.state='unknown',
  (f,row,state)=>state.attributes.restored=true,
  (f,row,state)=>state.attributes.assumed_state=true,
  f=>f.input.states.pop(),
  (f,row)=>f.input.entities.push({...row,entity_id:'script.duplicate',id:'d'.repeat(32),hidden_by:'user'}),
  (f,row)=>f.input.entities.push({...row,entity_id:'script.duplicate',id:'d'.repeat(32),disabled_by:'user'}),
  (f,row)=>f.input.entities.push({...row,entity_id:'script.duplicate',id:'d'.repeat(32)}),
  (f,row)=>f.input.entities.push({...row,entity_id:'switch.other',id:'d'.repeat(32),platform:'fixture'}),
  f=>f.input.entities[0].hidden_by='user',
  (f,row)=>row.labels.push('habitus_zone'),
 ];
 for(const mutate of negatives){
  const value=await run((f,row,state)=>{f.input.labels.push({label_id:'other_area'});f.input.areas.push({area_id:'c',labels:['other_area']});mutate(f,row,state);});
  assert.equal(value?.zones?.some(z=>z.endScript),false,mutate.toString());
 }
 // Role annotation never nominates another zone or a script based on name.
 assert.equal((await run((f,row)=>row.labels=['kitchen',role])).zones.find(z=>z.id===owner).endScript,undefined);
 const running=await run((f,row,state)=>state.state='on');assert.equal(running.zones.find(z=>z.id===owner).endScript,script);
});
test('direct zone end is a prominent existing selected card with one stock Original and no run or stale role reentry',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,mountDirectStockHabitusInventory:mount}=await lib;
 const f=directFixture(),anchor='binary_sensor.office',entity='script.office_end',role='pilotsuite_zone_end';
 f.input.labels.push({label_id:role});
 f.input.entities.push({entity_id:entity,id:'c'.repeat(32),platform:'script',labels:['office',role],area_id:null,device_id:null,entity_category:null,hidden_by:null,disabled_by:null});
 const state={entity_id:entity,state:'off',attributes:{friendly_name:'Z Original'}};f.input.states.push(state);
 const source=await capture(f.facade,()=>true);
 let doc;class N{
  constructor(tag){this.ownerDocument=doc;this.localName=tag;this.children=[];this.parentNode=null;this.attrs={};this.style={};this.events=new Map();this._text='';this.open=false;this.hidden=false;this.disabled=false;}
  set textContent(value){for(const node of [...this.children])node.remove();this._text=String(value);}
  get textContent(){return this._text+this.children.map(n=>n.textContent).join('');}
  get isConnected(){return !!this.parentNode?.isConnected;}
  getRootNode(){let n=this;while(n.parentNode)n=n.parentNode;return n;}
  append(...nodes){for(const node of nodes){node.remove();node.parentNode=this;this.children.push(node);}}
  replaceChildren(...nodes){this.textContent='';this.append(...nodes);}
  remove(){if(!this.parentNode)return;const p=this.parentNode;this.parentNode=null;p.children=p.children.filter(n=>n!==this);}
  contains(node){for(let n=node;n;n=n.parentNode)if(n===this)return true;return false;}
  setAttribute(k,v){this.attrs[k]=v;}
  getAttribute(k){return this.attrs[k]??null;}
  addEventListener(k,v){this.events.set(k,v);}
  removeEventListener(k,v){if(this.events.get(k)===v)this.events.delete(k);}
  getBoundingClientRect(){const yes=this.isConnected&&!this.hidden;return{width:yes?100:0,height:yes?20:0,top:0,left:0,right:yes?100:0,bottom:yes?20:0};}
  closest(){for(let n=this;n instanceof N;n=n.parentNode)if(n.hidden||n.attrs['aria-hidden']==='true')return n;return null;}
  focus(){if(this.isConnected&&!this.disabled)doc.activeElement=this;}
 }
 doc={isConnected:true,children:[],hidden:false,visibilityState:'visible',createElement:t=>new N(t)};
 doc.defaultView={HTMLElement:N,getComputedStyle:()=>({display:'block',visibility:'visible'})};
 const outer=new N('section'),host=new N('main');outer.parentNode=doc;outer.append(host);
 let live=true,draw,retire,watched=0;const originals=[],controls=[],current=()=>live,pub=()=>Object.freeze({...project(source,f.states()),current});
 const facade={panelContract:{mode:'stock',appDirect:true},readDirectStockPublication:pub,watchDirectStockPublication(fn,off){watched++;draw=fn;retire=off;return{stop(){}};},
  mountDirectStockControl(args){controls.push(args);return null;},
  openDirectStockOriginal(args){originals.push(args);return Promise.resolve('opened');},
  callWS(){assert.fail('no App query or script run');}};
 const dispose=mount(host,{facade,active:()=>true,selectedAnchor:anchor});
 const item=host.children[1].children[0],list=item.children[1],card=list.children[0].children[0],button=card.children.find(n=>n.localName==='button');
 assert.equal(watched,1);assert.equal(f.calls.length,3);
 assert.match(card.children[0].textContent,/Zone beenden.*Z Original/);assert.equal(card.open,true);assert.match(card.children[1].textContent,/Öffnen startet/);
 assert.equal(controls.filter(x=>x.entity===entity).length,0,'role-only card must not offer a generic run control');
 assert.equal(button.disabled,false);assert.equal(originals.length,0);
 await button.onclick({isTrusted:false,currentTarget:button});assert.equal(originals.length,0);
 await button.onclick({isTrusted:true,currentTarget:button});assert.equal(originals.length,1);const op=originals[0];assert.equal(op.anchor,anchor);assert.equal(op.entity,entity);assert(op.isCurrent());
 await button.onclick({isTrusted:true,currentTarget:button});assert.equal(originals.length,1);
 op.onSettled();assert.equal(op.isCurrent(),false);button.focus();assert.equal(doc.activeElement,button);
 // Actual fresh projected State loss before the next delivery: stale retained
 // button must not open even before draw. Observed loss remains sticky.
 const retained=button.onclick;state.state='unknown';await retained({isTrusted:true,currentTarget:button});assert.equal(originals.length,1);
 state.state='off';draw(pub());assert.match(card.children[0].textContent,/Zone beenden.*nicht mehr bestätigt/);
 await retained({isTrusted:true,currentTarget:button});assert.equal(originals.length,1);
 assert.equal(f.calls.length,3);assert.equal(watched,1);
 live=false;retire();dispose();
 live=true;const stopOverview=mount(host,{facade,active:()=>true,selectedAnchor:null});assert.doesNotMatch(host.textContent,/Zone beenden/);assert.equal(originals.length,1);stopOverview();
});

test('direct setup is only genuine validated registry evidence, not a zone publication or synthetic source',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,classifyDirectStockZoneSetup:setup}=await lib;
 const mk=(mode,change=()=>{})=>{
  const data={labels:[{label_id:'fixture'},...(mode==='missing_root_label'?[]:[{label_id:'habitus_zone'}])],
   areas:[{area_id:'fixture_area',labels:['fixture']}],
   entities:[{entity_id:'binary_sensor.fixture',id:'a'.repeat(32),labels:mode==='available'?['fixture','habitus_zone']:['fixture'],area_id:'fixture_area'},
    {entity_id:'light.fixture',id:'b'.repeat(32),labels:['fixture']}]};
  change(data);return {data,states:{'binary_sensor.fixture':{entity_id:'binary_sensor.fixture',state:'on',attributes:{device_class:'occupancy'}},
   'light.fixture':{entity_id:'light.fixture',state:'off',attributes:{}}}};
 };
 const prove=async({data,states})=>({source:await capture({callWS:async({type})=>data[{'config/label_registry/list':'labels','config/area_registry/list':'areas','config/entity_registry/list':'entities'}[type]]},()=>true),states});
 for(const mode of ['missing_root_label','no_zone','available']){
  const {source,states}=await prove(mk(mode));assert(source);assert.equal(setup(source,states),mode);assert.equal(setup({...source},states),null);
  const projected=project(source,states);
  if(mode==='missing_root_label')assert.equal(projected,null);
  else if(mode==='no_zone')assert.deepEqual(projected,{status:'current',zones:[],completeRoster:true});
  else assert(projected.completeRoster&&projected.zones.length===1);
 }
 for(const change of [d=>d.labels.push({...d.labels[0]}),d=>d.areas.push({...d.areas[0]}),d=>d.entities.push({...d.entities[0]}),
  d=>d.entities[1].id=d.entities[0].id,d=>delete d.entities[0].id,d=>d.entities[0].labels.push('habitus_zone'),
  d=>d.areas[0].labels.push('habitus_zone'),d=>d.entities[1].labels.push('fixture'),d=>delete d.areas[0].labels]){
  const {source,states}=await prove(mk('missing_root_label',change));assert.equal(setup(source,states),null);
 }
 const {source}=await prove(mk('no_zone'));assert.equal(setup(source,null),null);
});


test('direct selected relevance batch exact one-zone complete cohort without relaxing multi-zone Recorder',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,readDirectStockMotionBatch:motion,readDirectStockZoneRelevanceBatch:relevance}=await lib;
 const v=directMotionBatchFixture(95),source=await capture(v.f.facade,()=>true),actual=v.f.states(),compact=v.compact();
 const pairs=Object.freeze(v.pairs().filter(row=>row.anchor===v.anchor));assert.equal(pairs.length,48);
 const expected=directMotionOwnerRoster(project(source,actual));
 let full=0,local=0;
 const states=new Proxy(actual,{getOwnPropertyDescriptor(target,key){if(key==='sensor.shared')full++;return Reflect.getOwnPropertyDescriptor(target,key);}});
 const maps=()=>{local++;return directMotionMaps(states,compact);};
 assert.equal(motion(source,pairs,()=>true,maps,expected),null);assert.equal(local,0);
 const proof=relevance(source,v.anchor,pairs,()=>true,maps,expected);assert(proof);
 assert.equal(proof.rows.length,48);assert.equal(full,1);assert.equal(local,2);
 assert.doesNotMatch(JSON.stringify(proof),/unique_id|batch\/opaque/);
 assert(proof.matchesIdentities(Object.freeze(v.candidates().filter(row=>pairs.some(pair=>pair.entity===row.entity_id)))));
 assert.equal(full,2);
 assert.equal(relevance(source,v.anchor,Object.freeze(pairs.slice(0,47)),()=>true,maps,expected),null);
 assert.equal(relevance(source,'binary_sensor.office',pairs,()=>true,maps,expected),null);
 assert.equal(relevance(source,v.anchor,v.pairs(),()=>true,maps,expected),null);
 assert.deepEqual(v.f.calls.sort(),Object.keys(v.f.byType).sort());
});
test('direct selected relevance batch one current motion, optional compact identity sticky and no late cohort expansion',async()=>{
 const {readDirectStockRegistrySnapshot:capture,projectDirectStockHabitus:project,readDirectStockZoneRelevanceBatch:relevance}=await lib;
 const v=directMotionBatchFixture(4),source=await capture(v.f.facade,()=>true),states=v.f.states(),compact=v.compact();
 const candidates=v.pairs().filter(row=>row.anchor===v.anchor);
 const later=candidates[1].entity;states[later]={...states[later],state:'unknown'};
 const expected=directMotionOwnerRoster(project(source,states)),pairs=Object.freeze([candidates[0]]);
 const maps=()=>directMotionMaps(states,compact),read=()=>relevance(source,v.anchor,pairs,()=>true,maps,expected);
 const value=read();assert(value);assert.equal(value.rows.length,1);assert(value.current());
 compact[v.entity].unique_id='foreign';assert(!value.current());delete compact[v.entity].unique_id;assert(!value.current());
 const fresh=read();assert(fresh);states[later]={...states[later],state:'on'};
 assert(!fresh.current());states[later]={...states[later],state:'unknown'};assert(!fresh.current());
 const next=read();assert(next);compact[v.entity].hidden=true;assert(!next.current());compact[v.entity].hidden=undefined;assert(!next.current());
 assert.equal(relevance(source,v.anchor,Object.freeze([]),()=>true,maps,expected),null);
 const large=directMotionBatchFixture(97),largeSource=await capture(large.f.facade,()=>true),largeStates=large.f.states(),largeCompact=large.compact();
 const largePairs=Object.freeze(large.pairs().filter(row=>row.anchor===large.anchor));assert.equal(largePairs.length,49);
 assert.equal(relevance(largeSource,large.anchor,largePairs,()=>true,()=>directMotionMaps(largeStates,largeCompact),directMotionOwnerRoster(project(largeSource,largeStates))),null);
});


test('direct house pure at-read projection: contradictory or withdrawn scope denied, partial and empty never all-off',async()=>{
 const {readDirectStockHouseSummary:summary}=await lib;
 const freeze=x=>{if(x&&typeof x==='object'){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;};
 let alive=true,active=true,reads=0;const lease=()=>alive;
 const zone=(id,presence,members)=>({id:'binary_sensor.'+id,tag:id,visual_id:'registry:'+id.repeat(32),presence,members});
 const a=zone('a','on',[{id:'switch.fixture',state:'off'}]),b=zone('b','off',[{id:'switch.fixture',state:'off'}]);
 const publication=freeze({status:'current',completeRoster:true,current:lease,zones:[a,b]});
 const current=(value=publication)=>summary(publication,()=>active,()=>{reads++;return value;});
 const result=current();
 assert(result&&Object.isFrozen(result));assert.equal(result.union.controls.total,1);assert.equal(result.union.controls.shared,1);
 assert.equal(result.union.controls.off,1);assert.equal(result.union.controls.unmapped,1);assert.equal(result.union.omitted,null);
 assert.equal(result.union.incomplete,true);assert.equal(result.wholeHouseComplete,false);
 for(const malformed of [
  {...publication,zones:[a,{...b,members:[{id:'switch.fixture',state:'on'}]}]},
  {...publication,zones:[a,a]}, {...publication,zones:[a,{...b,tag:'a'}]},
  {...publication,zones:[a,{...b,visual_id:a.visual_id}]},
  {...publication,zones:[a,{...b,members:[...b.members,...b.members]}]},
  {...publication,zones:[{...a,presence:'unavailable'},b]},
  {...publication,zones:[{...a,members:[{id:'switch.fixture',state:42}]},b]},
  {...publication,zones:[a,{...b,id:'binary_sensor.other'}]}, {...publication,current:()=>true},
  {...publication,houseWitness:{controls:[],omittedUnion:0,omittedByZone:[]}}
 ])assert.equal(current(freeze(malformed)),null);
 const empty=freeze({status:'current',completeRoster:true,current:lease,zones:[]}),s=summary(empty,()=>true,()=>empty);
 assert(s);assert.equal(s.union.controls.total,0);assert.equal(s.union.incomplete,true);assert.equal(s.wholeHouseComplete,false);
 const partial=freeze({...publication,completeRoster:false}),p=summary(partial,()=>true,()=>partial);
 assert(p);assert.equal(p.rootRosterComplete,false);assert.equal(p.union.controls.off,1);assert.equal(p.union.incomplete,true);assert.equal(p.wholeHouseComplete,false);
 active=false;const before=reads;assert.equal(current(),null);assert.equal(reads,before);
 active=true;alive=false;assert.equal(current(),null);assert.equal(reads,before);
});
test('direct house pure optional grouping witness is exact frozen aligned and omitted count bounded, no group token escapes counts',async()=>{
 const {readDirectStockHouseSummary:summary}=await lib,freeze=x=>{if(x&&typeof x==='object'){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;};
 const lease=()=>true,anchor='binary_sensor.house',members=[{id:'light.a',state:'off'},{id:'switch.b',state:'unknown'},{id:'switch.c',state:'on'}],
  controls=[{entity:'light.a',group:1},{entity:'switch.b',group:1},{entity:'switch.c',group:2}],
  byZone=[{anchor,count:1}],witness={controls,omittedByZone:byZone,omittedUnion:1},
  publication=freeze({status:'current',completeRoster:true,current:lease,zones:[{id:anchor,tag:'house',visual_id:'registry:'+'a'.repeat(32),presence:'unknown',members}],houseWitness:witness});
 const call=p=>summary(p,()=>true,()=>p);
 const r=call(publication);assert(r);
 assert.deepEqual(r.union.registeredGroups,{total:2,withReportedOn:1,withOnlyReportedOff:0,withUnknownWithoutOn:1});
 assert(!/light\.a|switch\.b|switch\.c|"group":/.test(JSON.stringify(r)));assert.equal(r.union.omitted,1);
 for(const bad of [{...witness,controls:controls.slice(1)},{...witness,controls:[controls[0],controls[0],controls[2]]},
  {...witness,controls:[controls[0],controls[1],{...controls[2],group:3}]},{...witness,controls:[controls[0],controls[1],{...controls[2],group:'other'}]},
  {...witness,omittedUnion:0},{...witness,omittedUnion:2},{...witness,omittedByZone:[{anchor,count:8193}]},{...witness,omittedByZone:[{anchor:'binary_sensor.foreign',count:1}]}
 ])assert.equal(call(freeze({...publication,houseWitness:bad})),null);
 let getter=0;const malformed={...witness};Object.defineProperty(malformed,'controls',{enumerable:true,get(){getter++;return controls;}});Object.freeze(malformed);
 assert.equal(call(Object.freeze({...publication,houseWitness:malformed})),null);assert.equal(getter,0);
 assert.equal(summary(publication,()=>true,()=>freeze({...publication,houseWitness:{...witness}})),null,'no substituted witness on same lease');
});


test('direct shared membership projector only accepts a complete immutable distinct admitted roster',async()=>{
 const {directStockSharedMediaSwitchIds:shared}=await lib;
 const ids=['media_player.sonos_move','switch.soundcloud','light.shared'],a='binary_sensor.office',b='binary_sensor.kitchen';
 const member=id=>Object.freeze({id});
 const zone=(id,tag,items=ids)=>Object.freeze({id,tag,members:Object.freeze(items.map(member))});
 const first=zone(a,'office'),second=zone(b,'kitchen');
 const publication=(zones,complete=true)=>Object.freeze({status:'current',completeRoster:complete,current:()=>true,zones:Object.freeze(zones)});
 assert.deepEqual(shared(publication([first,second])),ids.slice(0,2));
 assert.deepEqual(shared(publication([first,second],false)),[]);
 assert.deepEqual(shared(publication([first,zone(a,'kitchen')])),[]);
 assert.deepEqual(shared(publication([first,zone(b,'office')])),[]);
 assert.deepEqual(shared(publication([first,zone(b,'kitchen',[ids[0],ids[0]])])),[]);
 assert.deepEqual(shared(publication([first,zone(b,'kitchen',[])])),[]);
 let getters=0;const malformed=Object.freeze({id:b,tag:'kitchen',get members(){getters++;return second.members;}});
 assert.deepEqual(shared(publication([first,malformed])),[]);assert.equal(getters,0);
});
