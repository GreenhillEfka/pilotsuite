'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const repo=path.resolve(__dirname,'../..'),anchor='binary_sensor.fixture',entity='light.fixture';
class Node{constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.attrs={};this.isConnected=true;this.disabled=false;}append(...rows){for(const row of rows){row.parent=this;this.children.push(row);}}after(node){this.parent?.append(node);}setAttribute(k,v){this.attrs[k]=v;}remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}}
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 const raw=fs.readFileSync(path.join(repo,file),'utf8'),cut=(a,b)=>{const i=raw.indexOf(a),j=raw.indexOf(b,i+1);assert(i>=0&&j>i);return raw.slice(i,j);};
 const renderer=cut('  async showBorrowedWorkspace(','  async showWorkspace('),method=raw.includes('  syncBorrowedOriginalAvailability(')?cut('  syncBorrowedOriginalAvailability(','  syncBorrowedMediaNote('):'';
 async function fixture(mode){
  const doc={hidden:false,createElement:n=>new Node(n)},root=new Node('root'),reads=[],clicked=[],recovery=[];let card,retire;
  const data={zone:'Fixture',members:[{entity,name:'Lamp'}],sensors:{items:[],truncated:false}};
  const ha={connection:{connected:true},user:{id:'actor'},panelContract:{borrowedOriginalOnly:true},states:{},registerBorrowedBinarySnapshot({onReady,onRetire}){if(mode==='unsupported')return false;retire=onRetire;onReady(null);return true;}};
  if(mode==='absent')delete ha.registerBorrowedBinarySnapshot;
  const C=new Function('document','return class{'+renderer+method+'}')(doc);
  const ctx=Object.assign(new C(),{ha,seq:0,isConnected:true,offline:false,anchor,ownerDocument:doc,shadowRoot:root,setNativeWorkspaceView(view){this.nativeView=view==='zones'?null:view;},draw(){},workspaceZoneMenuName:n=>n,mountWorkspaceLocationNav(){const nav=new Node('nav');nav.className='ps-location-nav';root.append(nav);},async call(type,req){reads.push([type,req]);return data;},
   workspaceSection(name,kind){const section=new Node('section'),body=new Node('div');section.kind=kind;section.append(body);root.append(section);return {section,body};},
   createWorkspaceDeviceControl(a,row,current,options){assert.equal(a,anchor);assert.equal(row.entity,entity);assert.equal(options.openDetails,true);const bt=new Node('button');bt.textContent='Entitätsdetails';bt.onclick=()=>{if(current())clicked.push(row.entity);};card=Object.assign(new Node('card'),{ha,scope:{anchor:a,entity:row.entity},embedded:{anchor:a,entity:row.entity,inline:true,scopeCurrent:current,openDetails:bt.onclick},shadowRoot:{querySelector:s=>s==='.ps-device-original-detail'?bt:null},current,button:bt,syncBorrowedOriginalAvailability:C.prototype.syncBorrowedOriginalAvailability});return card;},
   showWorkspace(options){recovery.push(options);this.seq++;}});
  root.querySelector=s=>s==='.ps-location-nav'?root.children.find(n=>n.className==='ps-location-nav'):null;
  await ctx.showBorrowedWorkspace();return {ctx,card,root,reads,clicked,recovery,retire:()=>retire?.(),buttons:()=>root.children.filter(n=>n.tag==='button'),notes:()=>root.children.filter(n=>n.attrs.role==='status')};
 }
 test(file+' actual bound selected lease retirement disables direct Original and gives one deliberate same-zone recovery, no revival or auto read',async()=>{
  const f=await fixture('bound');assert.equal(f.card.current(),true);assert.equal(f.card.button.disabled,false);f.card.button.onclick();assert.deepEqual(f.clicked,[entity]);
  f.retire();assert.equal(f.card.current(),false);assert.equal(f.card.button.disabled,true);assert.match(f.card.button.title,/erneut lesen/i);f.card.button.onclick();assert.deepEqual(f.clicked,[entity]);assert.deepEqual(f.reads,[['workspace',{anchor}]]);
  assert.equal(f.notes().length,1);assert.match(f.notes()[0].textContent,/Zonenzuordnung/);const retry=f.buttons().find(n=>n.textContent==='Zone erneut lesen');assert(retry&&retry.isConnected&&!retry.disabled);f.retire();assert.equal(f.notes().length,1);f.card.syncBorrowedOriginalAvailability();assert.equal(f.card.button.disabled,true);
  retry.onclick();retry.onclick();assert.deepEqual(f.recovery,[{focus:true}]);assert.equal(f.ctx.anchor,anchor);assert.deepEqual(f.reads,[['workspace',{anchor}]]);assert.equal(f.card.current(),false);
 });
 test(file+' no established watch means unchanged existing passive Original fallback; navigation retirement cannot offer recovery on another scope',async()=>{
  for(const mode of ['unsupported','absent']){const f=await fixture(mode);assert.equal(f.card.current(),true);assert.equal(f.card.button.disabled,false);f.card.button.onclick();assert.deepEqual(f.clicked,[entity]);assert.equal(f.buttons().length,0);assert.equal(f.notes().length,0);assert.deepEqual(f.reads,[['workspace',{anchor}]]);}
  const stale=await fixture('bound');stale.ctx.seq++;stale.retire();assert.equal(stale.card.current(),false);assert.equal(stale.buttons().length,0);assert.equal(stale.notes().length,0);assert.deepEqual(stale.recovery,[]);
 });
 test(file+' same sequence and actor is insufficient when the existing selected route changed',async()=>{
  const stale=await fixture('bound');assert.equal(stale.ctx.nativeView,null);stale.ctx.nativeView='brain';assert.equal(stale.card.current(),false);stale.card.button.onclick();assert.deepEqual(stale.clicked,[]);stale.retire();assert.equal(stale.buttons().length,0);assert.equal(stale.notes().length,0);
  const held=await fixture('bound');held.retire();const retry=held.buttons().find(n=>n.textContent==='Zone erneut lesen');assert(retry);held.ctx.nativeView='rules';retry.onclick();assert.deepEqual(held.recovery,[]);assert.equal(retry.disabled,false);assert.equal(held.card.current(),false);
 });
 test(file+' redraw of a retired borrowed Original cannot make the same old card active again',()=>{
  assert(method,'real guarded original sync helper');const C=new Function('return class{'+method+'}')();const button=new Node('button'),card={borrowedSelectedOriginalRetired:true,ha:{panelContract:{borrowedOriginalOnly:true}},scope:{anchor,entity},embedded:{anchor,entity,inline:true,scopeCurrent:()=>false},shadowRoot:{querySelector:s=>s==='.ps-device-original-detail'?button:null}};C.prototype.syncBorrowedOriginalAvailability.call(card);assert.equal(button.disabled,true);const old=new Node('button');C.prototype.syncBorrowedOriginalAvailability.call({...card,borrowedSelectedOriginalRetired:false,shadowRoot:{querySelector:()=>old}});assert.equal(old.disabled,false);
  assert.match(raw,/details\.onclick=\(\)=>\{if\(details\.isConnected&&!details\.disabled\)this\.embedded\.openDetails\(details\);\};this\.syncBorrowedOriginalAvailability\(\);/);
 });
}
