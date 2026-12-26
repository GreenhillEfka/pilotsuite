'use strict';
// Actual card helper, inert button and two recording dialog adapters. No HA or browser.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const anchor='binary_sensor.zone',states={climate:'heat',vacuum:'docked',media_player:'playing'};
const text={native:'Details in Home Assistant',app:'Details in PilotSuite',unverified:'Originaldialog im App-Zugang nicht verfügbar'};
const document={createElement:tag=>({
 tag,isConnected:true,disabled:false,attrs:new Map(),setAttribute(k,v){this.attrs.set(k,v);},getAttribute(k){return this.attrs.get(k)??null;},
 click(){if(!this.disabled)this.onclick();},after(node){assert.equal(node.getAttribute('role'),'status');}
})};
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 const src=fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8');
 const start=src.indexOf('  nativeCardEntityDetails('),end=src.indexOf('  workspaceSensorSample(',start);
 assert(start>=0&&end>start);
 const create=new Function('document','return ({'+src.slice(start,end)+'}).nativeCardEntityDetails;')(document);
 for(const [mode,action] of Object.entries(text))for(const [domain,state] of Object.entries(states)){
  const entity=domain+'.fixture';
  function fixture(){
   const opened=[],ha={user:{id:'actor'},connection:{connected:true},states:{[entity]:{entity_id:entity,state,attributes:{}}},callWS:assert.fail,callService:assert.fail};
   if(mode==='app')ha.verifyZoneDetails=assert.fail;
   const host={anchor,ha,dataset:{pilotAppShell:String(mode!=='native')},
    openNativeEntity(id,origin){opened.push(['native',id,origin]);},
    openAppEntityDetails(req){assert.equal(req.anchor,anchor);assert(req.current());assert.equal(typeof req.verify,'function');opened.push(['app',req.entity,req.origin]);}
   };
   const button=create.call(host,entity,'Fixture',()=>true);
   assert.equal(button.tag,'button');assert.equal(button.type,'button');assert.equal(button.hidden,true);
   return {button,ha,opened};
  }
  test(file+' '+mode+' '+domain+' visible action starts the accessible name before and after rename',()=>{
   const {button,ha,opened}=fixture();
   const label=name=>{assert.equal(button.textContent,action);assert.equal(button.getAttribute('aria-label'),action+': '+name);};
   label('Fixture');
   assert.equal(button.getAttribute('aria-description'),mode==='app'?'Integrierte PilotSuite-Details ohne neuen Tab':null);
   button.syncDetail(ha.states);label('Fixture');
   button.syncDetail(ha.states,'Raum 2');label('Raum 2');
   assert.equal(button.hidden,false);assert.equal(button.disabled,mode==='unverified');assert.equal(opened.length,0);
  });
  test(file+' '+mode+' '+domain+' rename retains exact target and existing denial',()=>{
   const {button,ha,opened}=fixture();
   button.syncDetail(ha.states,'Raum 2');button.click();
   const expected=mode==='unverified'?0:1;
   assert.equal(opened.length,expected);
   if(expected){assert.equal(opened[0][0],mode);assert.equal(opened[0][1],entity);assert.equal(opened[0][2],button);}
   ha.states[entity].state='unavailable';button.click();button.syncDetail(ha.states);assert(button.hidden);
   ha.states[entity].state=state;button.syncDetail(ha.states);assert(!button.hidden);
   ha.user.id='other';button.click();button.syncDetail(ha.states);assert(button.hidden);assert.equal(opened.length,expected);
  });
 }
}
