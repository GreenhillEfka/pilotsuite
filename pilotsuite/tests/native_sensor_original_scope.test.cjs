'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['packaged mirror in native context','../pilotsuite/web/app-panel/zone-v27.js']]){
function fixture(){
 const source=fs.readFileSync(path.join(__dirname,file),'utf8'),start=source.indexOf('mountWorkspaceSensors(rows,');
 const handlerStart=source.indexOf('const actor=this.ha.user?.id,connection=this.ha.connection,seq=this.seq;',start),handlerEnd=source.indexOf('action.append(details)',handlerStart);
 assert(start>=0&&handlerStart>start&&handlerEnd>handlerStart,'actual ordinary sensor detail handler');
 const doc={hidden:false,visibilityState:'visible'};let Panel;
 class Host extends EventTarget{
  constructor(){super();this.dataset={};this.ownerDocument=doc;this.isConnected=true;}
  attachShadow(){this.shadowRoot=new EventTarget();}
 }
 const context=vm.createContext({HTMLElement:Host,document:doc,window:{},customElements:{get(){},define(_,element){Panel=element;}},CustomEvent});
 vm.runInContext(source,context);const bind=vm.runInContext('(function(row,anchor,room,details){const nativeDetails=[];'+source.slice(handlerStart,handlerEnd)+'})',context);
 const panel=new Panel(),anchor='binary_sensor.demo',entity='sensor.fixture',row={entity,name:'Fixture',unit:'°C',state:'21.5'};
 const sample={entity_id:entity,state:'21.5',attributes:{unit_of_measurement:'°C'}},states={[entity]:sample},connection={connected:true},originalRegistry={[entity]:{entity_id:entity,labels:['zone']}};
 panel.anchor=anchor;panel.room=null;panel.seq=1;panel.offline=false;panel.ha={user:{id:'fixture',is_admin:false},connection,states,entities:originalRegistry};
 const opens=[];const make=()=>{const button=Object.assign(new EventTarget(),{isConnected:true,disabled:false,textContent:'Details',
  attrs:{'aria-label':'Home-Assistant-Details: Fixture (sensor.fixture)'},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];},
  getAttribute(k){return this.attrs[k];},focus(){assert.fail('unexpected focus transfer');}});button.addEventListener('hass-more-info',event=>opens.push(event.detail.entityId));bind.call(panel,row,anchor,null,button);return button;};
 return {panel,entity,opens,make,states,sample,connection,originalRegistry,doc};
}
test(surface+' ordinary sensor Details retains exact current native membership witness',()=>{
 const {panel,entity,opens,make,sample,connection,originalRegistry,doc}=fixture();
 const old=make();old.onclick();assert.deepEqual(opens,[entity],'actual current native original dispatch');
 // Model the stock registry update that can leave a focused ordinary card
 // mounted, keeping the very same readable raw HA State and actor/socket.
 panel.ha={...panel.ha,entities:{[entity]:{entity_id:entity,labels:['other_zone']}}};panel.nativeZoneMenuRegistry=1;
 assert.equal(panel.ha.states[entity],sample);assert.equal(old.isConnected,true);old.onclick();const afterMove=opens.length;
 panel.ha={...panel.ha,entities:originalRegistry};panel.nativeZoneMenuRegistry=2;old.onclick();const afterRestore=opens.length;
 // A deliberate fresh selected-zone read rebinds the admitted row.
 old.isConnected=false;panel.seq++;const fresh=make();old.onclick();fresh.onclick();
 assert.deepEqual({afterMove,afterRestore,opens},{afterMove:1,afterRestore:1,opens:[entity,entity]},'no stale original dispatch even when raw state and restored registry remain visible; only current fresh roster opens');
 // Other observed withdrawals can return to the same apparent identity;
 // the gallery sync must still retire this specific old admitted row.
 for(const cause of ['registry unavailable','visibility','connection']){
  const button=make(),before=opens.length;
  if(cause==='registry unavailable'){
   panel.ha={...panel.ha,entities:undefined};button.syncNativeSensorOriginalScope();panel.ha={...panel.ha,entities:originalRegistry};
  }else if(cause==='visibility'){
   doc.hidden=true;doc.visibilityState='hidden';button.syncNativeSensorOriginalScope();doc.hidden=false;doc.visibilityState='visible';
  }else{connection.connected=false;button.syncNativeSensorOriginalScope();connection.connected=true;}
  assert.equal(button.disabled,true,'observed '+cause+' retires exact mounted action');button.onclick();assert.equal(opens.length,before);
  panel.seq++;const current=make();current.onclick();assert.equal(opens.length,before+1,'fresh exact row remains reachable after '+cause);
 }
});
test(surface+' no sensor State disables Original until exact recovery within the same authority',()=>{
 const {panel,entity,make,opens,sample,states}=fixture();
 delete states[entity];const button=make(),sync=()=>button.syncNativeSensorOriginalScope();
 const unavailable='Original derzeit nicht verfügbar';
 sync();assert.equal(button.textContent,unavailable);assert.equal(button.disabled,true);
 assert.equal(button.attrs['aria-label'],unavailable+' · Home-Assistant-Details: Fixture (sensor.fixture)');button.onclick();assert.deepEqual(opens,[]);
 for(const unit of ['lx','°C'])for(const state of ['0','unknown','unavailable']){
  const valid={entity_id:entity,state,attributes:{unit_of_measurement:unit}},before=opens.length;
  states[entity]=valid;sync();assert.equal(button.disabled,false);assert.equal(button.textContent,'Details');
  assert.equal(button.attrs['aria-label'],'Home-Assistant-Details: Fixture (sensor.fixture)');assert.notEqual(button.attrs['aria-disabled'],'true');
  assert.equal(opens.length,before);button.onclick();assert.deepEqual(opens.slice(before),[entity]);
  panel.shadowRoot.activeElement=button;delete states[entity];sync();
  assert.equal(button.disabled,false);assert.equal(button.attrs['aria-disabled'],'true');assert.equal(button.textContent,unavailable);
  button.onclick();assert.equal(opens.length,before+1);panel.shadowRoot.activeElement=null;
 }
 const before=opens.length;
 for(const bad of [Object.create({[entity]:sample}),{[entity]:{state:'0'}},{[entity]:{...sample,entity_id:'sensor.other'}},
  {[entity]:Object.create(sample)},{[entity]:{get entity_id(){throw Error('accessor');}}}]){
  panel.ha.states=states;states[entity]=sample;sync();panel.ha.states=bad;button.onclick();
  assert.equal(button.disabled,true);assert.equal(button.textContent,unavailable);assert.equal(opens.length,before);
 }
 panel.ha.states={};sync();panel.ha.user.id='other';sync();panel.ha.user.id='fixture';panel.ha.states=states;sync();
 assert.equal(button.disabled,true);button.onclick();assert.equal(opens.length,before);
});

test(surface+' focused missing sensor click observes a current registry retirement before restoration',()=>{
 const {panel,entity,make,opens,sample,states,originalRegistry}=fixture();
 const button=make();button.onclick();assert.deepEqual(opens,[entity]);
 panel.shadowRoot.activeElement=button;delete states[entity];button.syncNativeSensorOriginalScope();
 assert.equal(button.disabled,false);assert.equal(button.attrs['aria-disabled'],'true');
 panel.ha.entities={[entity]:{entity_id:entity,labels:['other_zone']}};
 button.onclick();assert.deepEqual(opens,[entity]);
 panel.ha.entities=originalRegistry;states[entity]=sample;button.syncNativeSensorOriginalScope();
 button.onclick();assert.equal(opens.length,1,'known registry loss at focused click must not rearm');
});
test(surface+' focused missing sensor click observes changed role before same-role restoration',()=>{
 const {panel,entity,make,opens,sample,states}=fixture();
 const button=make();button.onclick();assert.deepEqual(opens,[entity]);
 panel.shadowRoot.activeElement=button;delete states[entity];button.syncNativeSensorOriginalScope();
 assert.equal(button.disabled,false);assert.equal(button.attrs['aria-disabled'],'true');
 panel.ha.user.is_admin=true;
 button.onclick();assert.deepEqual(opens,[entity]);
 panel.ha.user.is_admin=false;states[entity]=sample;button.syncNativeSensorOriginalScope();
 button.onclick();assert.equal(opens.length,1,'known role loss at focused click must not rearm');
});

for(const cause of ['actor','connection','anchor'])test(surface+' focused missing sensor click observes '+cause+' retirement before restoration',()=>{
  const {panel,entity,make,opens,sample,states,connection}=fixture();
  const button=make();button.onclick();assert.deepEqual(opens,[entity]);
  panel.shadowRoot.activeElement=button;delete states[entity];button.syncNativeSensorOriginalScope();
  assert.equal(button.disabled,false);assert.equal(button.attrs['aria-disabled'],'true');
  if(cause==='actor')panel.ha.user.id='other';
  else if(cause==='connection')connection.connected=false;
  else panel.anchor='binary_sensor.other';
  button.onclick();assert.deepEqual(opens,[entity],cause+' currently denied');
  panel.ha.user.id='fixture';connection.connected=true;panel.anchor='binary_sensor.demo';
  states[entity]=sample;button.syncNativeSensorOriginalScope();button.onclick();
  assert.equal(opens.length,1,cause+' observed loss cannot revive original');
});
}
