'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone_media_detail.js'],['App','../pilotsuite/web/app-panel/zone-media-detail-v1.js']])test(surface+' actual media detail status without confirmed command',async()=>{
 const {mountZoneMediaDetail}=await import('data:text/javascript;base64,'+fs.readFileSync(path.join(__dirname,file)).toString('base64'));
 class N{
  constructor(tag){this.tag=tag;this.childNodes=[];this.dataset={};this.attrs={};this.disabled=false;this.textContent='';this.ownerDocument=doc;}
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
 const doc={createElement:t=>new N(t),activeElement:null};
 const note='Für den aktuellen Zustand sind keine direkten Medienbefehle bestätigt.',sent=[];
 let finish;const host=new N('main'),detail=mountZoneMediaDetail(host,{anchor:'work',entity:'media_player.test',onAction:a=>{sent.push(a);return new Promise(ok=>{finish=ok;});}});
 const root=host.childNodes[0],update=(status,attrs,capabilities,revision='r2')=>detail.update({anchor:'work',entity:'media_player.test',readable:true,name:'Player',revision,state:{entity_id:'media_player.test',state:status,attributes:attrs},capabilities});
 const notices=()=>root.all().filter(n=>n.textContent===note),controls=()=>root.all().filter(n=>['button','input','select'].includes(n.tag)&&!n.disabled),slider=()=>root.all().find(n=>n.tag==='input');
 const missing=[];
 for(const [name,state,attrs,caps,rev,label] of [
 ['PLAY only while playing','playing',{media_title:'Aktueller Titel'},{play:true},'r2','Wiedergabe · Aktueller Titel'],
 ['volume unknown','paused',{}, {volume:true},'r2','Pausiert'],
 ['off step-only','off',{supported_features:1024},{volume_up:true,volume_down:true},'r2','Aus'],
 ['invalid singleton','playing',{group_members:['media_player.test','media_player.peer']},{sonos_group_singleton:true,pause:true},'r2','Wiedergabe'],
 ['no revision','playing',{}, {pause:true},'','Wiedergabe']]){
  update(state,attrs,caps,rev);assert(root.all().some(n=>n.textContent===label));assert.equal(controls().length,0,name);assert.equal(slider(),undefined,name);if(notices().length!==1)missing.push(name);assert.equal(sent.length,0);
 }
 // The selected entity may have a confirmed server capability but a malformed
 // current State cannot display a status or enable any direct control.
 const exactState={entity_id:'media_player.test',state:'playing',attributes:{media_title:'Aktueller Titel'}};
 const malformed=[
  ['wrong identity',{...exactState,entity_id:'media_player.foreign'}],
  ['inherited identity',Object.assign(Object.create({entity_id:'media_player.test'}),{state:'playing',attributes:{}})],
  ['inherited state',Object.assign(Object.create({state:'playing'}),{entity_id:'media_player.test',attributes:{}})],
  ['inherited attributes',Object.assign(Object.create({attributes:{}}),{entity_id:'media_player.test',state:'playing'})],
  ['array State',Object.assign([],exactState)],['array attributes',{...exactState,attributes:[]}],
  ['string attributes',{...exactState,attributes:'x'}],['missing attributes',{entity_id:'media_player.test',state:'playing'}],
  ['malformed restored',{...exactState,attributes:{restored:0}}],['malformed assumed',{...exactState,attributes:{assumed_state:null}}],
  ['inherited flag',{...exactState,attributes:Object.create({restored:false})}],
  ['restored',{...exactState,attributes:{restored:true}}],['assumed',{...exactState,attributes:{assumed_state:true}}]
 ];
 const updateRaw=state=>detail.update({anchor:'work',entity:'media_player.test',readable:true,name:'Player',revision:'r2',state,capabilities:{pause:true}});
 const invalid=[];
 for(const [name,state] of malformed){
  updateRaw(exactState);const prior=controls().find(n=>n.textContent==='Pause');assert(prior);
  updateRaw(state);if(controls().length!==0||!root.all().some(n=>n.textContent==='Medienstatus nicht verfügbar.'))invalid.push(name);
  prior.onclick();assert.equal(sent.length,0,'old control retired '+name);
 }
 updateRaw({...exactState,attributes:{media_title:'Aktueller Titel',restored:false,assumed_state:false}});
 assert(root.all().some(n=>n.textContent==='Wiedergabe · Aktueller Titel'));assert.equal(controls().length,1);assert.equal(sent.length,0);
 assert.deepEqual(invalid,[],'only exact current State may display direct controls');
 update('playing',{volume_level:0},{pause:true,volume:true});assert.equal(notices().length,0);assert.equal(slider().value,'0');assert.equal(controls().length,2);
 const pause=controls().find(n=>n.textContent==='Pause');pause.onclick();assert.equal(sent.length,1);assert.equal(notices().length,0);assert.equal(controls().find(n=>n.textContent==='Pause').attrs['aria-disabled'],'true');
 controls().find(n=>n.textContent==='Pause').onclick();assert.equal(sent.length,1);finish({submitted:true});await Promise.resolve();await Promise.resolve();
 update('playing',{}, {universal_read_only:true,pause:true});assert.equal(notices().length,0);assert.equal(controls().length,0);assert(root.all().some(n=>n.textContent.includes('Universal-Medienplayer')));
 update('unavailable',{}, {pause:true});assert.equal(notices().length,0);assert.equal(controls().length,0);
 update('playing',{supported_features:4096},{stop:true});
 const stop=controls().find(n=>n.textContent==='Stoppen (HA-Funktion)');
 assert(stop,'exact advertised HA STOP');assert.equal(notices().length,0);
 stop.onclick();assert.deepEqual(sent[1],{anchor:'work',entity:'media_player.test',revision:'r2',kind:'stop'});
 assert.equal(host.childNodes[1].textContent,'Befehl wird geprüft …');finish({submitted:true});await Promise.resolve();await Promise.resolve();
 assert.equal(host.childNodes[1].textContent,'Befehl gesendet.');
 for(const [state,attrs,caps] of [
 ['playing',{supported_features:1},{stop:true}],['playing',{supported_features:4096},{}],
 ['off',{supported_features:4096},{stop:true}],['idle',{supported_features:4096},{stop:true}],
 ['playing',{supported_features:4096,assumed_state:true},{stop:true}],
 ['playing',{supported_features:4096,restored:true},{stop:true}],
 ['playing',{supported_features:4096,group_members:['media_player.test','media_player.peer']},{stop:true}],
 ['playing',{supported_features:4096},{stop:true,sonos_group_singleton:true}],
 ['playing',{supported_features:4096},{stop:true,universal_read_only:true}]]) {
  update(state,attrs,caps);assert(!controls().some(n=>n.dataset.mediaControl==='stop'));stop.onclick();assert.equal(sent.length,2);
 }
 detail.destroy();assert.equal(sent.length,2);assert.equal(host.childNodes.length,0);assert.deepEqual(missing,[]);
});
