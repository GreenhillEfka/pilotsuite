'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone_media_detail.js'],['App mirror','../pilotsuite/web/app-panel/zone-media-detail-v1.js']])test(surface+' actual media artwork uses a bounded contained frame',async()=>{
 const {mountZoneMediaDetail}=await import('data:text/javascript;base64,'+fs.readFileSync(path.join(__dirname,file)).toString('base64'));
 class N{
  constructor(tag){this.tag=tag;this.childNodes=[];this.dataset={};this.attrs={};this.style={};this.disabled=false;this.textContent='';this.ownerDocument=doc;}
  append(...items){this.childNodes.push(...items);for(const n of items)if(typeof n==='object')n.parentNode=this;}
  prepend(n){this.childNodes.unshift(n);n.parentNode=this;}
  insertBefore(n,b){const i=this.childNodes.indexOf(b);if(i<0)this.append(n);else{this.childNodes.splice(i,0,n);n.parentNode=this;}}
  remove(){if(this.parentNode)this.parentNode.childNodes=this.parentNode.childNodes.filter(n=>n!==this);this.parentNode=null;}
  setAttribute(k,v){this.attrs[k]=String(v);}
  getRootNode(){return doc;}
  contains(n){return this===n||this.childNodes.some(c=>typeof c==='object'&&c.contains(n));}
  focus(){}
  all(){return [this,...this.childNodes.flatMap(n=>typeof n==='object'?n.all():[])];}
  querySelectorAll(){return this.all().filter(n=>n.dataset.mediaControl);}
 }
 const doc={createElement:t=>new N(t),activeElement:null},host=new N('main'),sent=[],entity='media_player.demo',anchor='binary_sensor.demo';
 const detail=mountZoneMediaDetail(host,{anchor,entity,onAction:async a=>{sent.push(a);return {submitted:true};}});
 const data={anchor,entity,readable:true,name:'Player',revision:'r0',state:{entity_id:entity,state:'playing',attributes:{media_title:'Same title',entity_picture:'/api/media_player_proxy/media_player.demo?cache=wide'}},capabilities:{pause:true}};
 detail.update(data);const image=()=>host.all().find(n=>n.tag==='img'),first=image();
 assert(first);assert.equal(first.width,108);assert.equal(first.height,108);assert.equal(first.alt,'Albumcover');
 assert.equal(first.referrerPolicy,'no-referrer');assert.equal(first.loading,'lazy');
 assert.equal(first.style.objectFit,'contain','intrinsic artwork must not be stretched to the frame');
 assert.equal(first.style.maxInlineSize,'100%','frame must remain in narrow card width');
 for(let i=1;i<=20;i++){detail.update({...data,revision:'r'+i});assert.equal(image(),first);}
 detail.update({...data,state:{...data.state,attributes:{...data.state.attributes,entity_picture:'/api/media_player_proxy/media_player.demo?cache=tall'}}});
 assert.notEqual(image(),first);assert.equal(sent.length,0);
 detail.update({...data,readable:false});assert.equal(image(),undefined);
 detail.destroy();assert.equal(host.childNodes.length,0);
});
