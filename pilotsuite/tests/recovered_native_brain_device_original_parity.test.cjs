'use strict';
// Actual extracted shared card factory, two actual Brain adapter call sites
// and actual explicit Original-button render. Synthetic DOM only; no HA,
// browser, network or service. Keep existing list/media/camera paths distinct.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const repo=path.resolve(__dirname,'../..'),anchor='binary_sensor.fixture',light='light.fixture',outlet='switch.fixture',foreign='light.foreign';
const files=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'];
const rows=[{entity:light,name:'Fixture Lamp'},{entity:outlet,name:'Fixture Outlet'}];
function cut(s,a,b,start=0){const i=s.indexOf(a,start),j=s.indexOf(b,i+a.length);assert(i>=start&&j>i,a);return s.slice(i,j);}
function actual(s,{app=false,manual=null}={}){
 const display=cut(s,'function workspaceMemberPresentation(','// Read-only at-render caption');
 const nativeIds=cut(s,'function nativeOriginalEntities(','// A sent Recorder request');
 const factory=cut(s,'  createWorkspaceDeviceControl(anchor,row,current,','  // Identical local binding for Zone, Full and Mini;');
 const original=cut(s,'  openNativeEntity(entity,origin=this,','  observeNativeOriginalPresentation(');
 const contract=cut(s,'  brainFullSelectionContractCurrent(){','  workspaceHistoryHydrator(');
 const miniStart=s.indexOf('  mountNativeMiniBrain('),miniGuard=cut(s,'        const miniControlCurrent=','        const mediaAdmin=',miniStart);
 const miniCall=cut(s,'          createDeviceControl:(id,row)=>','          memberName:',miniStart);
 const fullStart=s.indexOf('  async showNativeBrain('),fullCall=cut(s,'        createDeviceControl:(anchor,row)=>{','        canEntityDetails,onEntityDetails:openEntityDetails,',fullStart);
 const draw=cut(s,"      if(this.embedded.openDetails){const details=add('button','Entitätsdetails');","      const note=add('p',text);",s.indexOf('  draw('));
 const workspace=cut(s,'  async showWorkspace(','  sceneFavorites('),zoneCall=cut(workspace,'        const controlFor=','        const single=');
 assert.match(zoneCall,/createWorkspaceDeviceControl\(anchor,row,guard,\{requireState:false,openDetails:true,/);
 let scopeLive=true,selectionLive=true,roleLive=true;const events=[],appOriginal=[];
 const states={[light]:{entity_id:light,state:'off',attributes:{}},[outlet]:{entity_id:outlet,state:'on',attributes:{device_class:'outlet'}},[foreign]:{entity_id:foreign,state:'on',attributes:{}}};
 const scope={zone:'Fixture',members:rows,device_scope:{devices:[{id:'a'.repeat(32),entities:[light,outlet]}],manual_lighting:{helper:manual}}};
 const doc={createElement(tag){return {tag,dataset:{},isConnected:true,attrs:{},setAttribute(name,value){this.attrs[name]=value;},syncBorrowedOriginalAvailability(){},shadowRoot:{querySelector(){return null;}}};}};
 class Event{constructor(type,options){this.type=type;Object.assign(this,options);}}
 const Factory=new Function('document','CustomEvent',`${display}\n${nativeIds}\nclass CardOwner{${factory}\n${original}\n${contract}\n};return {CardOwner,nativeOriginalEntities};`)(doc,Event);
 const ctx=Object.assign(new Factory.CardOwner(),{dataset:app?{pilotAppShell:'true'}:{},ha:{states,panelContract:{mode:'native',legacy:false,borrowedOriginalOnly:false}},offline:false,
  workspaceRetirementObserved:()=>false,nativeRetirementScopeCurrent:()=>roleLive,verifyZoneDetails(){},openAppEntityDetails(args){appOriginal.push(args);}});
 ctx.ha.verifyZoneDetails=()=>{throw Error('no new App verification should run');};
 const current=()=>scopeLive&&roleLive;
 const mini=new Function('scope','current','anchor','appBrain','nativeOriginalEntities',`${miniGuard}\nreturn ({${miniCall}}).createDeviceControl;`).call(ctx,scope,current,anchor,app,Factory.nativeOriginalEntities);
 const selectedScope={anchor,entities:Factory.nativeOriginalEntities(scope),manual,projection:scope,current};
 const ticket={selectionCurrent:()=>selectionLive};const validOriginal=value=>value===selectedScope&&current();
 const full=new Function('inAppShell','originalScope','nativeOriginalScope','originalDrill','validOriginal',`return ({${fullCall}}).createDeviceControl;`).call(ctx,app,app?selectedScope:null,app?null:selectedScope,ticket,validOriginal);
 function render(card,title){if(!card)return [];const buttons=[];const add=(tag,label)=>{const item={tag,label,isConnected:true,disabled:false,attrs:{},setAttribute(name,value){this.attrs[name]=value;},dispatchEvent(event){events.push({origin:this,event});}};buttons.push(item);return item;};
  new Function('title','add',draw).call(card,title,add);return buttons;}
 const zone=row=>ctx.createWorkspaceDeviceControl(anchor,row,current,{requireState:false,openDetails:true,guardParent:true});
 return {ctx,zone,mini,full,events,appOriginal,render,retireScope(){scopeLive=false;},retireSelection(){selectionLive=false;},retireRole(){roleLive=false;}};
}
for(const file of files){const s=fs.readFileSync(path.join(repo,file),'utf8');
 test(file+' Mini/Full Native exact same light + outlet row each show existing direct Original, passive mount, one explicit event',()=>{
  const f=actual(s);for(const row of rows){
   const passiveStart=f.events.length,cards=[f.zone(row),f.mini(anchor,row),f.full(anchor,row)];assert.equal(f.events.length,passiveStart,'mount is passive');
   for(const card of cards){assert.equal(card.tag,'ps-zone-action');assert.equal(card.embedded.anchor,anchor);assert.equal(card.embedded.entity,row.entity);assert.equal(card.hass,f.ctx.ha);assert.equal(card.embedded.scopeCurrent(),true);}
   for(const card of cards){const before=f.events.length,buttons=f.render(card,row.name);assert.equal(buttons.length,1,'same direct Original button');const [button]=buttons;assert.equal(button.label,'Entitätsdetails');assert.equal(button.attrs['aria-label'],'Entitätsdetails: '+row.name);
    assert.equal(f.events.length,before,'render is passive');button.onclick();assert.equal(f.events.length,before+1,'exactly one stock modal dispatch');assert.equal(f.events.at(-1).origin,button);assert.equal(f.events.at(-1).event.type,'hass-more-info');assert.deepEqual(f.events.at(-1).event.detail,{entityId:row.entity});assert.equal(f.events.at(-1).event.bubbles,true);assert.equal(f.events.at(-1).event.composed,true);
    button.disabled=true;button.onclick();assert.equal(f.events.length,before+1);button.disabled=false;button.isConnected=false;button.onclick();assert.equal(f.events.length,before+1);}
  }assert.deepEqual(f.appOriginal,[]);
 });
 test(file+' no new Original admission for App/foreign/manual or retired exact parent/Full selection',()=>{
  const app=actual(s,{app:true});for(const row of rows){assert(app.mini(anchor,row));assert(app.full(anchor,row));assert.equal(app.render(app.mini(anchor,row),row.name).length,0);assert.equal(app.render(app.full(anchor,row),row.name).length,0);}assert.deepEqual(app.events,[]);assert.deepEqual(app.appOriginal,[]);
  const manual=actual(s,{manual:light});assert.equal(manual.render(manual.mini(anchor,rows[0]),rows[0].name).length,0);assert.equal(manual.render(manual.full(anchor,rows[0]),rows[0].name).length,0);assert.deepEqual(manual.events,[]);
  const f=actual(s);assert.equal(f.mini(anchor,{entity:foreign,name:'Foreign'}),null);assert.equal(f.full(anchor,{entity:foreign,name:'Foreign'}),null);assert.equal(f.mini('binary_sensor.foreign',rows[0]),null);assert.equal(f.full('binary_sensor.foreign',rows[0]),null);
  const mini=f.render(f.mini(anchor,rows[0]),rows[0].name)[0],full=f.render(f.full(anchor,rows[0]),rows[0].name)[0];assert(mini&&full,'direct Original must exist before testing retired scope');f.retireSelection();full.onclick();assert.equal(f.events.length,0);f.retireScope();mini.onclick();assert.equal(f.events.length,0);assert.equal(f.mini(anchor,rows[0]),null);assert.equal(f.full(anchor,rows[0]),null);
 });
 test(file+' Borrowed Mini remains passive, Borrowed Full Original-only; existing mixed list/geometry handlers unchanged by adapter option',()=>{
  const start=s.indexOf('  mountBorrowedMini('),end=s.indexOf('\n  }',start);assert(end>start);const mini=s.slice(start,end);
  assert.match(mini,/passiveConfiguredAssociations:true/);assert.match(mini,/canOpenOriginalEntity:\(\)=>false,canEntityDetails:\(\)=>false/);assert.match(mini,/embeddedZoneControlTarget:/);assert.doesNotMatch(mini,/createDeviceControl:|onMediaAction:|cameraAdapter:/);
  const full=cut(s,'  async showBorrowedBrain(','  async showNativeBrain(');assert.match(full,/stockOriginalOnly:true/);assert.match(full,/originalOnly:true,verify:req=>ha\.verifyBorrowedBrainOriginal\(req\)/);assert.doesNotMatch(full,/createDeviceControl:/);
  const brain=fs.readFileSync(path.join(repo,'custom_components/pilotsuite_single_action/native_brain.js'),'utf8');const nav=cut(brain,'  function focusDeepArrival(','  function showRule(');assert.match(nav,/if\(current\(\)\)scene.flyTo/);assert.doesNotMatch(nav,/\.click\(|brainZoom|callWS|confirm\(/);
  const camera=cut(brain,'  function showDeepCamera(','  let deepMediaSiblings=');assert.match(camera,/void show\(false\);/);assert.match(camera,/if\(!valid\(\)\|\|!available\(\)\|\|live.hidden\|\|entry.liveIntent\|\|!picture.querySelector\('img'\)\)return false/);
  const list=cut(brain,'    const deviceOriginal=!embedded&&selectedDevice','    if(!embedded&&!mapFailed');assert.match(list,/Originalentitäten anzeigen/);assert.match(list,/index.open=true/);
 });
}
