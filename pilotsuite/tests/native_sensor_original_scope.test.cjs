'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['packaged mirror in native context','../pilotsuite/web/app-panel/zone-v27.js']])test(surface+' ordinary sensor Details retains exact current native membership witness',()=>{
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
 const opens=[];const make=()=>{const button=Object.assign(new EventTarget(),{isConnected:true});button.addEventListener('hass-more-info',event=>opens.push(event.detail.entityId));bind.call(panel,row,anchor,null,button);return button;};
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
