'use strict';
// Exact selected workspace renderer and its real passive media projection;
// use the already-mounted local delivery, never a new workspace/service read.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const repo=path.resolve(__dirname,'../..'),anchor='binary_sensor.fixture',media='media_player.fixture';
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 const source=fs.readFileSync(path.join(repo,file),'utf8'),cut=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+1);assert(i>=0&&j>i);return source.slice(i,j).trim();};
 const node=tag=>({tag,children:[],dataset:{},attrs:{},classList:{add(){}},isConnected:true,append(...x){this.children.push(...x)},setAttribute(k,v){this.attrs[k]=v},remove(){this.isConnected=false;}});
 const doc={hidden:false,createElement:node},projection=cut('function borrowedPassiveDeviceKind(','function singleTargetClimate('),methodNames=[['  async showBorrowedWorkspace(','  async showWorkspace('],['  syncWorkspacePresence(){','  workspacePresence('],['  workspacePresence(','  brainDirectHelperIdentity(']];
 if(source.includes('  syncBorrowedMediaNote('))methodNames.push(['  syncBorrowedMediaNote(','  async read(']);
 const methods=new Function('document',projection+';return ({'+methodNames.map(([a,b])=>cut(a,b)).join(',')+',status:borrowedPassiveDeviceStatus})')(doc);
 async function fixture(report){
  const root=node('root'),all=n=>[n,...n.children.flatMap(all)],state=(value,title)=>({entity_id:media,state:value,attributes:{media_title:title,source:'HDMI'}});
  root.querySelectorAll=selector=>selector==='[data-ps-presence-anchor]'?all(root).filter(n=>n.isConnected&&n.dataset.psPresenceAnchor):[];root.querySelector=()=>null;
  const counts={reads:0,feed:0,stops:0,hassUpdates:0,children:0,noteWrites:0};let change,end,live=true,targetCurrent=true,card,stockNote;
  const scope={current:id=>live&&id===anchor,watchState(fn){counts.feed++;change=fn;return {stop(){counts.stops++;}};}},receipt={...scope,borrowed:true,dispose(){}};
  const data={zone:'Fixture',presence:'on',members:[{entity:media,name:'TV'}],sensors:{items:[],truncated:false}};
  const ha={connection:{connected:true},user:{id:'actor'},panelContract:{borrowedOriginalOnly:true},states:{[anchor]:{entity_id:anchor,state:'on',attributes:{device_class:'occupancy'}},[media]:state('playing','Vorher')},borrowedMediaNoteWitness(args){assert.deepEqual(args,{anchor,seq:1,entity:media});return ()=>targetCurrent;},mountBorrowedStockControl(args){stockNote=args.onMediaState;return null;},registerBorrowedBinarySnapshot(args){end=args.onRetire;if(args.data!==undefined&&!report)return false;args.onReady(report?receipt:null,scope);return true;}};
  const panel={...methods,ha,seq:0,anchor,isConnected:true,offline:false,ownerDocument:doc,shadowRoot:root,setNativeWorkspaceView(){},draw(){},workspaceZoneMenuName:v=>v,mountWorkspaceLocationNav(){},async call(type,req){assert.deepEqual([type,req],['workspace',{anchor}]);counts.reads++;return data;},workspaceSection(name,kind){const section=node(kind),body=node('body');section.append(body);root.append(section);return {section,body};},
   createWorkspaceDeviceControl(a,row,current){assert.equal(a,anchor);assert.equal(row.entity,media);counts.children++;const note=node('p'),focus=node('button');let label='HA-Zustand beim Abruf: '+methods.status(media,ha.states);Object.defineProperty(note,'textContent',{get(){return label;},set(v){counts.noteWrites++;label=v;}});
    card={...node('original'),ha,scope:{anchor,entity:media},embedded:{anchor,entity:media,inline:true,scopeCurrent:current},offline:false,note,focus,shadowRoot:{activeElement:focus,querySelector:s=>s==='.device-note'?note:null},syncBorrowedMediaNote:methods.syncBorrowedMediaNote};return card;},
   mountWorkspaceReportTimes(){return {finish(){},dispose(){}};}};
  Object.defineProperty(panel,'hass',{set(){counts.hassUpdates++;panel.syncWorkspacePresence();}});
  await methods.showBorrowedWorkspace.call(panel);return {ha,state,panel,card,counts,change:()=>change?.(),target(value){targetCurrent=value;},stock(value){stockNote?.(value);},retire(){live=false;end?.();}};
 }
 for(const report of [false,true])test(file+' shared '+(report?'report':'zero-sensor')+' live media note retires stale title and preserves exact focused card',async()=>{
  const f=await fixture(report),{card}=f;assert.equal(card.note.textContent,'HA-Zustand beim Abruf: Wiedergabe · Titel: Vorher · Quelle: HDMI');assert.equal(f.counts.feed,1);
  f.ha.states[media]=f.state('standby','Vorher');assert.equal(f.change(),true);assert.equal(card.note.textContent,'HA-Zustand: Standby');
  f.ha.states[media]=f.state('playing','Nachher');assert.equal(f.change(),true);assert.equal(card.note.textContent,'HA-Zustand: Wiedergabe · Titel: Nachher · Quelle: HDMI');
  const writes=f.counts.noteWrites;assert.equal(f.change(),true);assert.equal(f.counts.noteWrites,writes,'unchanged state must not mutate the note');
  f.retire();assert.equal(card.note.textContent,'HA-Zustand: Nicht verfügbar');assert.equal(f.change(),false);assert.equal(card.shadowRoot.activeElement,card.focus);assert.equal(f.counts.children,1);assert.equal(f.counts.reads,1);assert.equal(f.counts.stops,1);
  assert.equal(f.counts.hassUpdates,report?3:0);
 });
 for(const report of [false,true])test(file+' exact media row retirement and direct callback are sticky before parent delivery',async()=>{
  for(const direct of [false,true]){
   const f=await fixture(report),{card}=f;f.change();assert.match(card.note.textContent,/Vorher/);
   f.ha.states[media]=f.state('playing','Foreign');if(direct)f.stock(false);else f.target(false);f.change();
   assert.equal(card.note.textContent,'HA-Zustand: Nicht verfügbar');
   f.target(true);f.ha.states[media]=f.state('playing','Restored');f.stock(true);f.change();
   assert.equal(card.note.textContent,'HA-Zustand: Nicht verfügbar');assert.equal(card.shadowRoot.activeElement,card.focus);f.retire();
  }
 });
}
