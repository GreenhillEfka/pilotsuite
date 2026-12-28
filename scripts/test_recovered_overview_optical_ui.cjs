const fs=require('node:fs'),assert=require('node:assert/strict');
const paths=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'];
function node(){return {dataset:{},attrs:{},children:[],hidden:false,textContent:'',append(...v){this.children.push(...v);},prepend(v){this.children.unshift(v);},setAttribute(k,v){this.attrs[k]=String(v);},get childElementCount(){return this.children.filter(x=>typeof x==='object').length;}};}
const document={createElement:()=>node()};const glyph=()=>node(),noop=()=>{};
for(const path of paths){
 const src=fs.readFileSync(path,'utf8');const a=src.indexOf('  workspaceSensorSample('),b=src.indexOf('  workspaceSearchKey(',a);const methods=new Function('psSetEntityGlyph','psEntityGlyph','return ({'+src.slice(a,b).replace(/\n  }\n  mountWorkspaceReading/,'\n  },\n  mountWorkspaceReading')+'})')(noop,noop);
 const start=src.indexOf('      card.append(title,presence,arrow);',src.indexOf('  workspaceZoneCards(')),end=src.indexOf('      card.onclick=',start);const build=new Function('row','overview','overviewOptical','opticalItems','document','psZoneGlyph','card','title','presence','arrow','windowObservation','metricObservation',src.slice(start,end));
 const A='binary_sensor.a',L='sensor.lux',C='sensor.coverage',T='sensor.temp',H='sensor.humidity',row={anchor:A,players:['media_player.fixture'],windows:['binary_sensor.window'],climate_summary:[{entity:T,kind:'temperature',unit:'°C'},{entity:H,kind:'humidity',unit:'%',reading_origin:'unique_assigned_climate'}],light_summary:[{entity:L,kind:'illuminance',unit:'lx',reading_origin:'unique_assigned_light'},{entity:C,kind:'coverage',unit:'%'}]};
 const values={[L]:{entity_id:L,state:'0',attributes:{device_class:'illuminance',unit_of_measurement:'lx'}},[C]:{entity_id:C,state:'55',attributes:{unit_of_measurement:'%'}},[T]:{entity_id:T,state:'21.5',attributes:{device_class:'temperature',unit_of_measurement:'°C'}},[H]:{entity_id:H,state:'53',attributes:{device_class:'humidity',unit_of_measurement:'%'}}};
 const make=(borrowed=false,receipt=null)=>{const card=node(),opticalItems=new Set(),windowObservation=borrowed?null:{current:()=>true,nodes:[]},panel={...methods,ha:{states:borrowed?{}:values,panelContract:{borrowedOriginalOnly:borrowed}}};build.call(panel,row,true,receipt,opticalItems,document,glyph,card,node(),node(),node(),windowObservation,borrowed?null:{current:()=>true,nodes:[]});if(windowObservation){assert.equal(windowObservation.nodes.length,1);assert.equal(windowObservation.nodes[0],card.children.find(n=>n.className==='ps-zone-window-status'));}const metrics=card.children.find(n=>n.className==='ps-zone-climate-summary');return {card,opticalItems,parts:metrics?.children.map(i=>({caption:i.children[0].textContent,label:i.children[0],value:i.children[2].textContent,i,node:i.children[2]}))??[],order:card.children.slice(3).map(n=>n.className)};};
 let m=make();assert.deepEqual(m.parts.map(x=>[x.caption,x.value]),[['Lux · Messquelle','0 lx'],['Temperatur','21,5 °C'],['Luftfeuchte · Messquelle','53 %'],['Ausleuchtung · Referenz','55 %']]);assert.deepEqual(m.order,['ps-zone-climate-summary','ps-zone-media-status','ps-zone-window-status']);assert.match(m.parts[3].i.title,/kein Sollwert/);assert.equal(m.parts[2].i.title,H);assert.equal(m.parts[0].label.title,'Helligkeit (Lux) · Messquelle · '+L);assert.equal(m.parts[0].label.attrs['aria-label'],m.parts[0].label.title);assert.equal(m.parts[2].label.title,'Luftfeuchtigkeit · Messquelle · '+H);assert.equal(m.parts[3].label.title,'Raumausleuchtung · Referenz · '+C+' · Messwert, kein Sollwert');
 m=make(true);assert.deepEqual(m.parts.map(x=>x.caption),[]);
 let current=true;const receipt={current:()=>current,sample:(a,d)=>a===A?values[d.entity]:null};m=make(true,receipt);assert.equal(m.opticalItems.size,4);assert.deepEqual(m.parts.slice(0,3).map(x=>x.value),['0 lx','21,5 °C','53 %']);assert.equal(m.parts[2].caption,'Luftfeuchte · Messquelle');assert.equal(m.parts[0].value,'0 lx');const luxNode=m.parts[0].node;values[L]={...values[L],state:'42'};luxNode.syncReading();assert.equal(luxNode.textContent,'42 lx');assert.equal(m.parts[0].i.children[2],luxNode);
 values[L]={...values[L],state:'unavailable'};luxNode.syncReading();assert.equal(luxNode.textContent,'Nicht verfügbar');values[L]={...values[L],state:'unknown'};luxNode.syncReading();assert.equal(luxNode.textContent,'Unbekannt (HA)');values[L]={...values[L],state:'1',attributes:{...values[L].attributes,assumed_state:0}};luxNode.syncReading();assert.equal(luxNode.textContent,'Nicht bestätigt');
 values[T]={...values[T],state:'unknown'};m.parts[1].node.syncReading();assert.equal(m.parts[1].node.textContent,'Unbekannt (HA)');assert.equal(m.parts[1].i.hidden,false);values[H]={...values[H],state:'unavailable'};m.parts[2].node.syncReading();assert.equal(m.parts[2].node.textContent,'Nicht verfügbar');assert.equal(m.parts[2].i.hidden,false);// The current Lux-first order and existing optical rows stay stable.
 values[L]={entity_id:L,state:'0',attributes:{device_class:'illuminance',unit_of_measurement:'lx'}};
 const native=make(),visible=()=>native.parts.filter(p=>!p.i.hidden).map(p=>p.node.textContent);
 const part=(view,id)=>{const matches=view.parts.filter(p=>p.node.dataset.psSensorReading===id);assert.equal(matches.length,1);return matches[0];};
 assert.deepEqual(native.parts.map(p=>p.node.dataset.psSensorReading),[L,T,H,C]);
 assert.deepEqual(visible(),['0 lx','Unbekannt (HA)','Nicht verfügbar','55 %']);
 const sync=(id,state)=>{values[id]={...values[id],state};part(native,id).node.syncReading(values);};
 sync(T,'21.5');sync(H,'0');assert.deepEqual(visible(),['0 lx','21,5 °C','0 %','55 %']);
 sync(T,'unavailable');assert.deepEqual(visible(),['0 lx','Nicht verfügbar','0 %','55 %']);
 sync(H,'unknown');assert.deepEqual(visible(),['0 lx','Nicht verfügbar','Unbekannt (HA)','55 %']);
 const temp=values[T],attrs=temp.attributes;
 for(const bad of [undefined,{...temp,entity_id:H},{...temp,state:'bad'},...[
   {restored:true},{assumed_state:true},{unit_of_measurement:'°F'},{device_class:'humidity'}
 ].map(extra=>({...temp,attributes:{...attrs,...extra}}))]){
   values[T]=bad;part(native,T).node.syncReading(values);assert.equal(part(native,T).i.hidden,true);
 }
 values[T]=temp;sync(T,'20');sync(H,'53');assert.deepEqual(visible(),['0 lx','20 °C','53 %','55 %']);
 for(const id of [T,H,L,C]){
   const saved=values[id],attrs=saved.attributes;
   for(const state of ['unavailable','unknown']){
     const report={...saved,state};
     for(const bad of [{restored:true},{assumed_state:true},{restored:0},{device_class:'pressure'},{unit_of_measurement:'ppm'}]){
       values[id]={...report,attributes:{...attrs,...bad}};
       for(const view of [native,m]){
         const value=part(view,id);value.node.syncReading(values);
         assert.equal(value.node.textContent,'Nicht bestätigt',id+' '+state+' '+JSON.stringify(bad));
         assert.equal(value.i.hidden,view===native&&(id===T||id===H));
       }
     }
   }
   values[id]=saved;
   for(const view of [native,m])part(view,id).node.syncReading(values);
 }
 assert.deepEqual(visible(),['0 lx','20 °C','53 %','55 %']);
 const climate=row.climate_summary;delete row.climate_summary;
 assert.deepEqual(make().parts.map(p=>p.value),['0 lx','55 %']);row.climate_summary=climate;
 console.log('PASS',path,'native typed climate outage, recovery, invalid samples and absent references; Lux-first preserved');
 current=false;m=make(true,receipt);assert.equal(m.opticalItems.size,0);assert.equal(m.parts.length,0);console.log('PASS',path,'actual unified renderer 10 cases');
}

for(const path of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){const src=fs.readFileSync(path,'utf8'),a=src.indexOf('          const observed=observation?.basis===\'workspace_reference_readings_only\''),b=src.indexOf('          reportTimes?.append(card,row,{reference:true});',a);assert(a>0&&b>a);const build=new Function('observation','row','readings','document','card',src.slice(a,b));const doc={createElement:()=>({className:'',textContent:''})};const make=(row,readings=[row],observation=null)=>{const card={children:[],append(x){this.children.push(x)}};build(observation,row,readings,doc,card);return card.children.map(x=>x.textContent);};const t={entity:'sensor.temp',name:'Actual room source',kind:'temperature',unit:'°C',value:-5.5,reading_origin:'unique_assigned_climate'};assert.deepEqual(make(t),['Messquelle: Actual room source']);assert.deepEqual(make({...t,reading_origin:undefined}),[]);assert.deepEqual(make(t,[t,{...t,entity:'sensor.other'}]),[]);const h={...t,entity:'sensor.humidity',kind:'humidity',unit:'%',value:0};assert.deepEqual(make(h),['Messquelle: Actual room source']);const l={...t,entity:'sensor.lux',kind:'illuminance',unit:'lx',value:42,reading_origin:'unique_assigned_light'};assert.deepEqual(make(l,[l],{basis:'workspace_reference_readings_only',illuminance:{status:'observed',entity:l.entity,unit:l.unit,value:l.value}}),['Messquelle: Actual room source']);console.log('PASS',path,'selected climate source 5 cases');}
