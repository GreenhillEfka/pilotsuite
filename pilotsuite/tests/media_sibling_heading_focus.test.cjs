'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');

for(const [surface,dir,media,zone,brain] of [
 ['Native','../../custom_components/pilotsuite_single_action','zone_media_detail.js','zone.js','native_brain.js'],
 ['App','../pilotsuite/web/app-panel','zone-media-detail-v1.js','zone-v27.js','brain-v7.js']
])for(const [route,file] of [['Zone',zone],['Brain',brain]])test(surface+' '+route+' media sibling heading through readback',async()=>{
 const read=f=>fs.readFileSync(path.join(__dirname,dir,f));
 const {mountZoneMediaDetail,scopedMediaSiblingGroups,mountMediaSiblingSummary}=await import('data:text/javascript;base64,'+read(media).toString('base64'));
 // Model removal losing focus. The tab check below covers DOM order only.
 const doc={activeElement:null,createElement:tag=>new N(tag)};
 let focuses=0;
 class N{
  constructor(tag){Object.assign(this,{tag,ownerDocument:doc,childNodes:[],dataset:{},style:{}});}
  getRootNode(){return doc;}
  get isConnected(){return this.tag==='main'||!!this.parentNode?.isConnected;}
  contains(n){return this===n||this.childNodes.some(c=>c instanceof N&&c.contains(n));}
  remove(){
   if(this.contains(doc.activeElement))doc.activeElement=null;
   if(this.parentNode)this.parentNode.childNodes=this.parentNode.childNodes.filter(c=>c!==this);
   this.parentNode=null;
  }
  insertBefore(n,b){if(n instanceof N){n.remove();n.parentNode=this;}
   this.childNodes.splice(b?this.childNodes.indexOf(b):this.childNodes.length,0,n);}
  append(...nodes){for(const n of nodes)this.insertBefore(n,null);}
  prepend(n){this.insertBefore(n,this.childNodes[0]);}
  setAttribute(k,v){this[k]=v;}
  scrollIntoView(){}
  focus(){focuses++;if(this.isConnected)doc.activeElement=this;}
  all(){return [this,...this.childNodes.flatMap(c=>c instanceof N?c.all():[])];}
  querySelector(s){assert.equal(s,'.ps-media-detail h3');return this.all().find(n=>n.tag==='h3'&&n.parentNode.className==='ps-media-detail');}
  querySelectorAll(s){assert.equal(s,'[data-media-control]');return this.all().filter(n=>n.dataset.mediaControl);}
 }
 const host=new N('main'),anchor='binary_sensor.demo',device='a'.repeat(32),ids=['media_player.a','media_player.b'];
 const entities=Object.fromEntries(ids.map(entity_id=>[entity_id,{entity_id,device_id:device,labels:['demo']}]));
 const scope={members:ids.map(entity=>({entity,name:'TV'})),device_scope:{players:ids,devices:[{id:device,entities:ids}],standalone:[]},
  label_membership:{truncated:false,items:ids.map(entity=>({entity,relation:'service_zone',label_ids:['demo']}))}};
 const [group]=scopedMediaSiblingGroups(scope,ids,entities),sent=[];
 const cards=scope.members.map(row=>{
  const slot=new N('section');host.append(slot);
  return {slot,row,view:mountZoneMediaDetail(slot,{anchor,entity:row.entity,onAction:r=>sent.push(r)})};
 });
 let live=true;
 const current=()=>live,deepMedia=new Map(cards.map(c=>[c.row.entity,{child:c.slot}]));
 const matches=[...read(file).toString().matchAll(/\.mountMediaSiblingSummary\([\s\S]*?focusOriginal:(entity=>\{[\s\S]*?\n\s*\})\}\);/g)];
 assert.equal(matches.length,1);
 const focusOriginal=Function('cards','entities','current','deepMedia','valid','return '+matches[0][1])
  .call({ha:{entities}},cards,entities,current,deepMedia,current);
 const report=(i,title,extra={})=>cards[i].view.update({anchor,entity:ids[i],name:'TV',readable:true,revision:title,
  state:{entity_id:ids[i],state:'playing',attributes:{media_title:title,volume_level:0,supported_features:5}},
  capabilities:{pause:true,volume:true},...extra});
 report(0,'one');report(1,'two');
 mountMediaSiblingSummary(host,{group,entities,current,focusOriginal});
 const jump=host.all().find(n=>n.dataset.mediaSibling===ids[1]).all().find(n=>n.tag==='button');
 const target=cards[1].slot,heading=()=>target.querySelector('.ps-media-detail h3');
 const go=()=>{jump.focus();jump.onclick();assert.ok(doc.activeElement===heading());return heading();};
 const h=go(),count=focuses;
 report(0,'other');assert.ok(doc.activeElement===h);
 report(1,'next');
 assert.ok(doc.activeElement===h&&h===heading()&&h.isConnected,'title refresh removed the jump target');
 assert.equal(focuses,count);assert.equal(h.tabIndex,-1);
 assert.ok(target.all().some(n=>n.textContent==='Wiedergabe · next'));
 const controls=()=>target.all().filter(n=>['button','input','select'].includes(n.tag)&&!n.disabled);
 assert.deepEqual(controls().map(n=>n.dataset.mediaControl),['pause','volume']);
 assert.ok(target.all().indexOf(h)<target.all().indexOf(controls()[0]));
 for(const key of ['pause','volume']){
  controls().find(n=>n.dataset.mediaControl===key).focus();report(1,'update '+key);
  assert.ok(doc.activeElement===controls().find(n=>n.dataset.mediaControl===key));
 }
 jump.focus();report(1,'foreign');assert.ok(doc.activeElement===jump);
 for(const bad of [{readable:false},{anchor:'other'},{entity:ids[0]},{state:{entity_id:ids[0],state:'playing',attributes:{}}}]){
  const old=go(),before=focuses;
  report(1,'denied',bad);assert.ok(!old.isConnected);assert.equal(controls().length,0);
  report(1,'later');assert.equal(focuses,before);assert.equal(doc.activeElement,null);
 }
 const detached=go(),prior=focuses;
 target.remove();report(1,'detached');assert.ok(!detached.isConnected);
 assert.equal(focuses,prior);assert.equal(doc.activeElement,null);host.append(target);
 const last=go();live=false;cards[1].view.destroy();assert.ok(!last.isConnected);
 const replacement=mountZoneMediaDetail(target,{anchor,entity:ids[1]});
 const before=focuses;report(1,'late');jump.onclick();
 assert.equal(focuses,before);assert.equal(doc.activeElement,null);assert.deepEqual(sent,[]);
 replacement.destroy();
});
