'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'../..');
function node(tag){return {tag,children:[],dataset:{},attrs:{},hidden:false,value:'',events:{},classList:{add(){}},append(...nodes){for(const child of nodes){if(child.parent){assert(child.tag==='button'||child.tag==='span'&&child.className==='ps-sensor-history-link'&&!child.onclick,'only existing history-link move allowed');child.parent.children.splice(child.parent.children.indexOf(child),1);}child.parent=this;this.children.push(child);}},replaceChildren(...nodes){for(const child of this.children)child.parent=null;this.children=[];this.append(...nodes);},prepend(child){assert(!child.parent);child.parent=this;this.children.unshift(child);},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,f){this.events[k]=f},focus(){this.focused=true},isConnected:true};}
const walk=n=>[n,...n.children.flatMap(walk)];
for(const [surface,file] of [['Native','custom_components/pilotsuite_single_action/zone.js'],['App mirror','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']])test(surface+' actual sensor gallery groups one card per admitted source, preserves reports, history and search',()=>{
 const src=fs.readFileSync(path.join(repo,file),'utf8'),start=src.indexOf('  mountWorkspaceSensors('),end=src.indexOf('\n  // Mini may read an existing exact preference',start),gs=src.indexOf('function psZoneGlyph(){'),ge=src.indexOf('\n}',gs)+2;assert(start>=0&&end>start&&gs>=0&&ge>gs);
 const doc={createElement:node},helper=src.slice(src.indexOf('function psWorkspaceDeviceCollisionRows('),ge),render=new Function('document',helper+';return ({'+src.slice(start,end)+'}).mountWorkspaceSensors')(doc);
 const definitions=[['sensor.power','Strom','power','W'],['sensor.temp','Raumtemperatur','temperature','°C'],['binary_sensor.motion','Bewegung','motion',null],['sensor.co2','CO2','carbon_dioxide','ppm'],['binary_sensor.smoke','Rauch','smoke',null],['sensor.lux','Helligkeit','illuminance','lx'],['sensor.water','Wasser','water','L'],['sensor.unknown','Unbekannte Klasse','__proto__',null],['sensor.foreign','Fremde Identität','temperature','°C'],['sensor.restored','Restore','humidity','%'],['binary_sensor.window','Fenster','window',null],['sensor.inherited','Inherit','temperature','°C'],['sensor.flow','Durchfluss','volume_flow_rate','L/min']];
 const rows=definitions.map(([entity,name,kind,unit])=>({entity,name,unit,state:entity.startsWith('binary_sensor.')?'off':'3'})),states=Object.fromEntries(definitions.map(([entity,name,kind,unit])=>[entity,{entity_id:entity,state:'3',attributes:{device_class:kind,unit_of_measurement:unit}}]));
 states['sensor.foreign'].entity_id='sensor.other';states['sensor.restored'].attributes.restored=true;states['sensor.inherited'].attributes=Object.create({device_class:'temperature'});
 const smoke=rows.find(row=>row.entity==='binary_sensor.smoke'),power=rows[0],temp=rows[1],registered=[],reportCards=[],events=[],root=node('root');
 const ha={connection:{connected:true},user:{id:'actor'},states,panelContract:{borrowedOriginalOnly:true},verifyZoneDetails(){throw Error('not deliberate')}};
 let gallery,reportWithdrawal;const reportTimes={observationsAllowed:true,current:()=>true,binaryRows:r=>{assert.equal(r,rows);return new Map([[smoke.entity,{kind:'smoke',state:'off'}]]);},observationGroups:()=>new Map(),onBinaryWithdraw:fn=>reportWithdrawal=fn,append:(item,row)=>reportCards.push([item,row])};
 const hydrator={attachZoneCursor:n=>{gallery=n},connectGallery:(details,n)=>{assert.equal(n,gallery)},register:item=>registered.push(item),viewChanged:()=>events.push('view'),schedule:()=>events.push('schedule')};
 const ctx={seq:1,ha,anchor:'binary_sensor.zone',room:null,dataset:{pilotAppShell:'true'},shadowRoot:root,brainOriginalAuthority:()=>()=>true,
  workspaceSensorSample:(map,e)=>Object.hasOwn(map,e)&&map[e].entity_id===e?map[e]:null,workspaceSearchKey:v=>String(v).toLowerCase(),
  mountWorkspaceReading(value,row){value.dataset.psSensorReading=row.entity;value.textContent=row.state;},workspaceHistoryButton(a,r,row){return row===temp||row===power?node('button'):null},historyDescriptor:row=>row,
  workspaceHistoryHydrator:()=>hydrator,inlineHistoryHydrator:hydrator,openAppEntityDetails(){throw Error('no automatic original action')}};
 render.call(ctx,rows,{anchor:ctx.anchor,room:null,additional:false,truncated:false,reportTimes,historySkip:new Set([power.entity])});
 const all=walk(root),groups=all.filter(n=>Object.hasOwn(n.dataset,'psSensorTopic'));assert.deepEqual(groups.map(n=>[n.dataset.psSensorTopic,n.children[0].textContent,n.children[1].children.map(card=>card.children[1].dataset.psSensorReading)]),[
 ['comfort','Raumklima und Licht (2)',['sensor.temp','sensor.lux']],['air','Luft und Umwelt (1)',['sensor.co2']],['energy','Energie (1)',['sensor.power']],['water','Wasser (1)',['sensor.water']],['presence','Präsenz und Bewegung (1)',['binary_sensor.motion']],['contacts','Öffnungen (1)',['binary_sensor.window']],['alerts','Meldungen (1)',['binary_sensor.smoke']],['other','Weitere Sensorwerte (5)',['sensor.unknown','sensor.foreign','sensor.restored','sensor.inherited','sensor.flow']]]);
 assert.equal(all.filter(n=>n.attrs['aria-label']?.startsWith('Home-Assistant-Details:')).length,rows.length);
 assert.deepEqual(reportCards.map(x=>x[1]),rows);assert.equal(new Set(reportCards.map(x=>x[0])).size,rows.length);assert.equal(registered.length,1);assert.equal(registered[0].row,temp);assert.equal(registered[0].target,reportCards[1][0]);assert.equal(gallery,groups[0].parent);
 const note=all.find(n=>n.dataset.psBinaryObservation==='smoke');assert(note);assert.equal(note.hidden,false);reportWithdrawal(smoke.entity);assert.equal(note.hidden,true);
 const input=all.find(n=>n.type==='search'),clear=all.find(n=>n.textContent==='Suche leeren'),count=all.find(n=>n.attrs.role==='status'&&n.tag==='p');assert(input&&clear&&count);input.value='Raumtemperatur';input.events.input();assert.equal(count.textContent,'1 von 13 Sensorwerten');assert.deepEqual(groups.filter(n=>!n.hidden).map(n=>n.dataset.psSensorTopic),['comfort']);assert.equal(groups[0].children[0].textContent,'Raumklima und Licht (1)');assert.equal(groups[0].children[1].children[1].hidden,true);clear.onclick();assert.equal(count.textContent,'13 von 13 Sensorwerten');assert.equal(groups.filter(n=>!n.hidden).length,8);assert.equal(groups[0].children[0].textContent,'Raumklima und Licht (2)');assert.equal(input.focused,true);
});

for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 const src=fs.readFileSync(path.join(repo,file),'utf8'),doc={createElement:node,addEventListener(){},removeEventListener(){}};
 let Panel;require('node:vm').runInNewContext(src,{document:doc,HTMLElement:class{},customElements:{get(){},define(_,p){Panel=p}}});
 for(const reserve of [false,true])for(const mode of ['native','app','borrowed'])test(file+' '+mode+
  (reserve?' reserves real sensor names before adding IDs':' distinguishes admitted sensor names without changing Original or history targets'),()=>{
  const anchor='binary_sensor.zone',borrowed=mode==='borrowed',opened=[],history=[],root=node('root');
  const ids=['sensor.co2_nord','sensor.co2_sued',reserve?'sensor.co2_extra':'sensor.'+'a'.repeat(160),'sensor.eins','sensor.zwei','sensor.drei','sensor.vier'];
  const originals=['CO₂','CO₂','CO₂ (sensor.co2_nord)',' CO₂  (sensor.co2_nord) #2 ','CO₂ (sensor.co2_nord) #3','CO₂ (sensor.co2_nord) #5','Quelle'];
  const rows=ids.map((entity,i)=>Object.freeze({entity,name:reserve?originals[i]:i<3?'CO₂':'Wert '+i,state:'620',unit:'ppm'}));
  const states=Object.fromEntries(ids.map(entity=>[entity,{entity_id:entity,state:'620',attributes:{device_class:'carbon_dioxide',unit_of_measurement:'ppm'}}]));
  const ha={user:{id:'actor'},connection:{connected:true},states,panelContract:{borrowedOriginalOnly:borrowed},
   verifyZoneDetails:assert.fail,readBorrowedHistory:assert.fail};
  const ctx=Object.assign(Object.create(Panel.prototype),{ha,anchor,seq:1,room:null,ownerDocument:doc,shadowRoot:root,
   dataset:mode==='native'?{}:{pilotAppShell:'true'},borrowedReadMount:{anchor,seq:1,current:()=>true},brainOriginalAuthority:()=>()=>true,
   workspaceHistoryHydrator:()=>null,call:assert.fail,openNativeEntity:(id,origin)=>opened.push([id,origin]),
   openAppEntityDetails:({entity,origin,originalOnly})=>{assert.equal(originalOnly,borrowed);opened.push([entity,origin]);},
   showNativeBrain:(a,_,target)=>{assert.equal(a,anchor);history.push(target.entity);}});
  ctx.mountWorkspaceSensors([...rows,{...rows[3]}],{anchor,room:null,additional:false,truncated:false});
  const all=walk(root),group=all.find(n=>n.dataset.psSensorTopic==='air'),cards=group.children[1].children;
  const north='CO₂ ('+ids[0]+')'+(reserve?' #4':'');
  assert.equal(cards[0].children[0].textContent,north);
  assert.equal(group.children[0].textContent,'Luft und Umwelt (7)');assert.deepEqual(opened,[]);assert.deepEqual(history,[]);
  const input=all.find(n=>n.type==='search');input.value='co2_sued';input.events.input();
  assert.deepEqual(cards.filter(c=>!c.hidden),[cards[1]]);all.find(n=>n.textContent==='Suche leeren').onclick();assert(input.focused);
  if(reserve){input.value=north;input.events.input();assert.deepEqual(cards.filter(c=>!c.hidden),[cards[0]]);
   all.find(n=>n.textContent==='Suche leeren').onclick();assert(input.focused);}
  for(const [i,card] of cards.entries()){
   const name=i===0?north:i<(reserve?2:3)?'CO₂ ('+ids[i]+')':rows[i].name,items=walk(card),button=items.find(n=>n.className==='ps-native-entity-details');
   assert.equal(card.children[0].textContent,name);assert.equal(card.children[1].textContent,'620 ppm');
   assert.equal(button.attrs['aria-label'],(mode==='app'?'Details in PilotSuite: ':'Home-Assistant-Details: ')+name);
   button.onclick();assert.equal(opened[i][0],ids[i]);assert.equal(opened[i][1],button);
   if(i===2&&!reserve)continue;
   const link=items.find(n=>n.className==='ps-sensor-history-link');
   assert.equal(link.attrs['aria-label'],'Verlauf: '+name);
   assert.equal(items.find(n=>n.dataset.psSensorCompact===ids[i]).attrs['aria-label'],'Letzte sechs Stunden · '+name);
   if(borrowed)assert.equal(link.onclick,undefined);else{link.onclick();assert.equal(history.at(-1),ids[i]);}
  }
 });
}
