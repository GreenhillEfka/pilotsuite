'use strict';
// Exact extracted selected owning panel and existing badge renderer. No transport.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const repo=path.resolve(__dirname,'../..'),anchor='binary_sensor.fixture',other='binary_sensor.other';
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 const source=fs.readFileSync(path.join(repo,file),'utf8'),cut=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+1);assert(i>=0&&j>i);return source.slice(i,j).trim();};
 const node=tag=>({tag,children:[],dataset:{},attrs:{},classList:{add(){}},isConnected:true,append(...x){this.children.push(...x)},setAttribute(k,v){this.attrs[k]=v},remove(){this.isConnected=false;}});
 const doc={hidden:false,createElement:node},methods=new Function('document','return ({'+[cut('  async showBorrowedWorkspace(','  async showWorkspace('),cut('  syncWorkspacePresence(){','  workspacePresence('),cut('  workspacePresence(','  brainDirectHelperIdentity(')].join(',')+'})')(doc);
 async function fixture({report=false,section=null,deny=false}={}){
  const root=node('root'),all=n=>[n,...n.children.flatMap(all)],state=(id,value,attributes={device_class:'occupancy'})=>({entity_id:id,state:value,attributes});
  root.querySelectorAll=selector=>selector==='[data-ps-presence-anchor]'?all(root).filter(n=>n.isConnected&&n.dataset.psPresenceAnchor):[];root.querySelector=()=>null;
  const counts={reads:0,feed:0,stops:0,reports:0,hassUpdates:0};let change,end,live=true;
  const scope={current:id=>live&&id===anchor,watchState(fn){counts.feed++;change=fn;return {stop(){counts.stops++;}};}};
  const receipt={...scope,borrowed:true,dispose(){}};
  const data={zone:'Fixture',presence:'off',members:[{entity:'light.local',name:'Licht'}],sensors:{items:[],truncated:false}};
  const ha={connection:{connected:true},user:{id:'actor'},states:{[anchor]:state(anchor,'on'),[other]:state(other,'off')},registerBorrowedBinarySnapshot(args){if(deny)return false;end=args.onRetire;if(args.data!==undefined&&!report)return false;args.onReady(report?receipt:null,section?null:scope);return true;}};
  const panel={...methods,ha,seq:0,anchor,isConnected:true,offline:false,ownerDocument:doc,shadowRoot:root,setNativeWorkspaceView(v,a,o){this.nativeView=v;this.nativeSection=o.section;this.rulesAnchor=a;},draw(){},workspaceZoneMenuName:v=>v,mountWorkspaceLocationNav(){},async call(type,req){assert.deepEqual([type,req],['workspace',{anchor}]);counts.reads++;return data;},workspaceSection(name,kind){const section=node(kind),body=node('body');section.append(body);root.append(section);return {section,body};},createWorkspaceDeviceControl(){return node('original');},mountWorkspaceReportTimes(){counts.reports++;return {finish(){},dispose(){}};}};
  Object.defineProperty(panel,'hass',{set(){counts.hassUpdates++;panel.syncWorkspacePresence();}});
  await methods.showBorrowedWorkspace.call(panel,{section});
  return {root,counts,ha,panel,scope,state,badge:()=>root.querySelectorAll('[data-ps-presence-anchor]')[0],change:()=>change?.(),owner(value){live=value;panel.syncWorkspacePresence();},retire(){live=false;end?.();}};
 }
 test(file+' selected sparse zero-sensor presence is live, single admitted anchor, explicit unknown and sticky retirement',async()=>{
  const f=await fixture(),badge=f.badge();assert(badge);assert.equal(badge.dataset.psPresenceAnchor,anchor);assert.equal(badge.attrs.role,'status');assert.equal(badge.dataset.state,'on');assert.equal(f.counts.reports,0);assert.equal(f.counts.feed,1);assert.equal(f.counts.reads,1);
  assert(f.root.children.indexOf(f.root.children.find(n=>n.children.includes(badge)))<f.root.children.findIndex(n=>n.tag==='light'));
  for(const [sample,expected] of [[f.state(anchor,'off'),'off'],[f.state(anchor,'unknown'),'unknown'],[f.state(other,'on'),'unknown'],[f.state(anchor,'on',{device_class:'occupancy',restored:0}),'unknown'],[f.state(anchor,'on',{device_class:'presence',assumed_state:true}),'unknown'],[f.state(anchor,'on',Object.assign(Object.create({restored:false}),{device_class:'occupancy'})),'unknown'],[f.state(anchor,'on',{device_class:'door'}),'unknown'],[f.state(anchor,'on',{}),'unknown'],[f.state(anchor,'on',Object.create({device_class:'occupancy'})),'unknown'],[f.state(anchor,'on'),'on']]){
   f.ha.states[anchor]=sample;assert.equal(f.change(),true);assert.equal(badge.dataset.state,expected);
  }
  f.retire();assert.equal(badge.dataset.state,'unknown');assert.equal(f.counts.stops,1);assert.equal(f.counts.hassUpdates,0);assert.equal(f.change(),false);f.ha.states[anchor]=f.state(anchor,'on');f.panel.syncWorkspacePresence();assert.equal(badge.dataset.state,'unknown');assert.equal(f.counts.reads,1);
 });
 test(file+' report feed reused once; scoped routes and denied admission do not mount selected presence',async()=>{
  const f=await fixture({report:true});assert(f.badge());assert.equal(f.counts.feed,1);assert.equal(f.counts.reports,1);assert.equal(f.counts.reads,1);assert.equal(f.change(),true);assert.equal(f.counts.hassUpdates,1);
  // Report owner proof ABA is not an ordinary changing or missing State.
  f.ha.states[anchor]=f.state(anchor,'unknown');assert.equal(f.change(),true);assert.equal(f.badge().dataset.state,'unknown');
  f.ha.states[anchor]=f.state(anchor,'on');assert.equal(f.change(),true);assert.equal(f.badge().dataset.state,'on');
  f.owner(false);assert.equal(f.badge().dataset.state,'unknown');f.owner(true);assert.equal(f.badge().dataset.state,'unknown');
  for(const section of ['scenes','rules']){const scoped=await fixture({section});assert.equal(scoped.badge(),undefined);assert.equal(scoped.counts.feed,0);}
  const denied=await fixture({deny:true});assert.equal(denied.badge(),undefined);assert.equal(denied.counts.feed,0);
 });
}
