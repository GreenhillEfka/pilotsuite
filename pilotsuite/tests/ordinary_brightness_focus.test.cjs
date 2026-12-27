'use strict';
// Exact Native/App ordinary-device renderer methods, inert DOM/HA boundaries.
// Source behavior only: no browser or actual service invocation.
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict'),{test}=require('node:test');
const sources=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'].map(file=>fs.readFileSync(path.join(__dirname,'../..',file),'utf8'));
const get=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i);return s.slice(i,j);};
const hold=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
function fixture(source,{inline=true}={}){
 const root={activeElement:null,children:[],append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);connect(node);}},querySelector(selector){
  if(selector==='[data-device-undo]')return null;
  if(selector==='.device-state:not([hidden]),.device-note:not([hidden])')
   return this.children.find(x=>['device-state','device-note'].includes(x.className)&&!x.hidden)||null;
  if(selector==='p[role="status"]:not([hidden])')return this.children.find(x=>x.tag==='p'&&x.getAttribute('role')==='status'&&!x.hidden)||null;
  throw Error('unexpected selector '+selector);
 }};
 const focusLog=[];function move(node){
  const before=root.activeElement;if(before===node)return;
  root.activeElement=node;if(before)before.fire('focusout');if(node)focusLog.push(node);
 }
 const connect=node=>{node.isConnected=true;for(const c of node.children)connect(c);};
 class Node {
  constructor(tag){this.tag=tag;this.children=[];this.parent=null;this.isConnected=false;this.hidden=false;this._disabled=false;this.valid=true;this.listeners=new Map();this.attrs={};this.dataset={};}
  append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n);if(this.isConnected)connect(n);}}
  addEventListener(name,fn){if(!this.listeners.has(name))this.listeners.set(name,new Set());this.listeners.get(name).add(fn);}
  removeEventListener(name,fn){this.listeners.get(name)?.delete(fn);}
  fire(name){for(const fn of [...(this.listeners.get(name)||[])])fn();}
  focus(){if(this.isConnected&&!this.disabled&&!this.closest('[hidden]'))move(this);}
  set disabled(v){this._disabled=v;if(v&&root.activeElement===this)move(null);}
  get disabled(){return this._disabled;}
  setAttribute(k,v){this.attrs[k]=String(v);}
  getAttribute(k){return this.attrs[k]??null;}
  get valueAsNumber(){return Number(this.value);}
  checkValidity(){return this.valid;}
  closest(s){assert.equal(s,'[hidden]');for(let n=this;n&&n!==root;n=n.parent)if(n.hidden)return n;return null;}
 }
 function reset(){const disconnect=node=>{node.isConnected=false;for(const c of node.children)disconnect(c);};
  for(const node of root.children)disconnect(node);
  if(root.activeElement?.isConnected===false)move(null);
  root.children=[];
 }
 const document={createElement:tag=>new Node(tag),hidden:false,visibilityState:'visible'};
 const Card=new Function('document','return class Card{'+
  get(source,'  focusOrdinaryStatus(','  // Local presentation only;')+
  get(source,'  async read(receipt,prior,preservedFeedback,returnFocus=false){','  failure(text)')+
  get(source,'  async ordinary(d,returnFocus=false){','  async previewLightUndo(')+'}')(document);
 const card=new Card(),scope={anchor:'binary_sensor.room',entity:'light.local'},connection={connected:true},user={id:'actor',is_admin:true};
 const calls=[];let parent=true,mode='range',pending=null,inspection=null,command=null;
 const reported={entity:'light.local',name:'Leuchte',zone:'Raum',value:'on',brightness:128,actions:['turn_off'],parameter:'set_brightness',bounds:[0,100,1],revision:'r',reported:'at-read'};
 const proof={proof:'proof'},receipt={status:'submitted',context:'context',amount:51};
 Object.assign(card,{shadowRoot:root,scope,isConnected:true,offline:false,seq:0,historyScopeGeneration:4,ownerDocument:document,
  embedded:inline?{inline:true,name:'Leuchte',scopeCurrent:()=>parent}:null,ha:{user,connection,panelContract:{legacy:false,borrowedOriginalOnly:false}},
  deviceObservation:()=>({current:true}),ordinaryDevice:()=>true,
  draw(title,text){reset();this.deviceTile=null;const note=new Node('p');note.className=inline?'device-note':'';note.textContent=text;note.setAttribute('role','status');root.append(note);
   return (caption,fn)=>{const b=new Node('button');b.textContent=caption;root.append(b);b.onclick=()=>{if(b.isConnected&&!b.disabled){const focused=root.activeElement===b;b.disabled=true;fn(focused);}};return b;};},
  mountDeviceTile(entity,feedback,observation,needsRead=false){const note=root.children[0];note.hidden=!note.textContent;const badge=new Node('span');badge.className='device-state';root.append(badge);root.children.pop();root.children.unshift(badge);
   this.deviceTile={blocked:needsRead||mode==='blocked'};if(this.deviceTile.blocked)for(const n of root.children)if(n.className==='dim-level')n.hidden=true;},
  async inspectOrdinary(s,seq,r,p){calls.push(['inspect',s]);if(inspection)await inspection.promise;
   return {...reported,...(r?{context:r.context,brightness:Math.round(r.amount*255/100)}:{}),...(mode==='missing'?{parameter:null}:{})};},
  async call(op,data){calls.push([op,data]);if(op==='parameter'||op==='preview'){if(command)await command.promise;return proof;}
   assert.equal(op,'confirm');assert.deepEqual(data,{proof:'proof'});return receipt;}
 });
 const original=card.ordinary;card.ordinary=function(...args){pending=original.apply(this,args);return pending;};
 const range=()=>root.children.find(n=>n.className==='dim-level')?.children.find(n=>n.tag==='input');
 const active=()=>root.activeElement;
 return {card,calls,range,active,focusLog,init:async()=>{await card.read();calls.length=0;},step(focused=true){const input=range();assert(input);if(focused)input.focus();input.value=51;input.fire('input');assert.equal(input.parent.children[0].textContent,'51 %');input.fire('change');return input;},
  pending:()=>pending,holdCommand(){command=hold();return command;},holdInspect(){inspection=hold();return inspection;},
  revoke(){parent=false;},changeMode(m){mode=m;},moveOutside(){move(new Node('external'));},moveBack(n){n.focus();},
  async tick(){await Promise.resolve();await Promise.resolve();await Promise.resolve();},reset,
  };
}
for(const [i,source] of sources.entries()){
 const surface=i?'App mirror':'Native';
 test(surface+' focused brightness range survives one authorized command and separate readback',async()=>{
  for(const inline of [true,false]){
   const f=fixture(source,{inline});await f.init();const proof=f.holdCommand(),read=f.holdInspect(),old=f.step();
   assert.equal(old.type,'range');assert.equal(old.getAttribute('aria-label'),'Helligkeit');assert.equal(old.min,0);assert.equal(old.max,100);assert.equal(old.step,1);
   assert.equal(old.disabled,true);assert.notEqual(f.active(),null,'focused action transfers to existing pending status');
   assert.deepEqual(f.calls.map(x=>x[0]),['parameter']);assert.deepEqual(f.calls[0][1],{anchor:'binary_sensor.room',entity:'light.local',action:'set_brightness',revision:'r',reported:'at-read',amount:51,undo:false});
   old.fire('change');assert.equal(f.calls.length,1);proof.resolve();await f.tick();
   assert.deepEqual(f.calls.map(x=>x[0]),['parameter','confirm','inspect']);assert.notEqual(f.active(),null,'readback has one guarded status');
   read.resolve();await f.pending();const fresh=f.range();assert(fresh&&fresh!==old&&fresh.isConnected&&!fresh.disabled);
   assert.equal(f.active(),fresh,'restore valid new native range, not detached source or status');
   assert.equal(fresh.getAttribute('aria-label'),'Helligkeit');assert.equal(fresh.value,51);assert.equal(f.calls.length,3);
  }
 });
 test(surface+' moved focus stays moved through held command and held readback, including focus departure and return',async()=>{
  for(const phase of ['command','read'])for(const back of [false,true]){
   const f=fixture(source);await f.init();const proof=f.holdCommand(),read=f.holdInspect();f.step();
   if(phase==='read'){proof.resolve();await f.tick();}
   const status=f.active();assert(status,'pending status is physically focused');f.moveOutside();if(back&&status)f.moveBack(status);
   if(phase==='command'){proof.resolve();await f.tick();}
   const before=f.focusLog.length;read.resolve();await f.pending();
   assert.notEqual(f.active(),f.range(),'never rearm after a focus departure');
   assert.equal(f.focusLog.length,before,'delayed readback must not steal focus');
   assert.deepEqual(f.calls.map(x=>x[0]),['parameter','confirm','inspect']);
  }
 });
 test(surface+' no keyboard focus restoration after authority or zone loss',async()=>{
  for(const loss of ['scope','actor','connection','generation','role','legacy','hidden','disconnect','parent']){
   const f=fixture(source);await f.init();const proof=f.holdCommand(),read=f.holdInspect();f.step();proof.resolve();await f.tick();assert(f.active(),'readback status is physically focused');
   const c=f.card;
   if(loss==='scope')c.scope={...c.scope,anchor:'binary_sensor.other'};
   if(loss==='actor')c.ha.user={...c.ha.user,id:'other'};
   if(loss==='connection')c.ha.connection={connected:true};
   if(loss==='generation')c.historyScopeGeneration++;
   if(loss==='role')c.ha.user.is_admin=false;
   if(loss==='legacy')c.ha.panelContract.legacy=true;
   if(loss==='hidden')c.ownerDocument.hidden=true;
   if(loss==='disconnect')c.offline=true;
   if(loss==='parent')f.revoke();
   const before=f.focusLog.length;read.resolve();await f.pending();
   assert.equal(f.focusLog.length,before,'retired focus lease: '+loss);assert.deepEqual(f.calls.map(x=>x[0]),['parameter','confirm','inspect']);
  }
 });
 test(surface+' unavailable range uses existing status only when focus still owned',async()=>{
  for(const unavailable of ['missing','blocked']){
   const f=fixture(source);await f.init();const read=f.holdInspect();f.step();await f.tick();
   f.changeMode(unavailable);read.resolve();await f.pending();
   assert.equal(f.active()?.className,'device-state');assert.equal(f.calls.length,3);
  }
 });
 test(surface+' failed proof or readback does not resend a setting or lose an owned safe focus',async()=>{
  {
   const f=fixture(source);await f.init();const proof=f.holdCommand();f.step();assert(f.active());
   proof.reject(Error('refused'));await f.pending();
   assert.equal(f.active(),f.range());assert.deepEqual(f.calls.map(x=>x[0]),['parameter','inspect']);
  }
  {
   const f=fixture(source);await f.init();const read=f.holdInspect();f.step();await f.tick();
   read.reject(Error('unavailable'));await f.pending();
   assert.equal(f.active()?.className,'device-state');assert.equal(f.range(),undefined);
   assert.deepEqual(f.calls.map(x=>x[0]),['parameter','confirm','inspect']);
  }
 });
 test(surface+' changed actor, role epoch or connection while proof held does not reacquire range or status',async()=>{
  for(const kind of ['actor','generation','connection','mode']){
   const f=fixture(source);await f.init();const proof=f.holdCommand(),read=f.holdInspect();f.step();assert(f.active());
   if(kind==='actor')f.card.ha.user.id='other';
   if(kind==='generation')f.card.historyScopeGeneration++;
   if(kind==='connection')f.card.ha.connection={connected:true};
   if(kind==='mode')f.card.ha.panelContract.mode='stock';
   // This source fixture observes presentation, not server permission. Existing
   // branch still owns command/read admission; no additional request is added.
   const before=f.focusLog.length;proof.resolve();await f.tick();read.resolve();await f.pending();
   assert.equal(f.focusLog.length,before,'no authority-changed delayed focus: '+kind);
   assert(f.calls.length<=3);
  }
 });
 test(surface+' unfocused, invalid, unchanged and duplicate old input never cause extra control or focus',async()=>{
  const f=fixture(source);await f.init();const input=f.range();input.fire('change');assert.equal(f.calls.length,0);
  input.value=51;input.valid=false;input.fire('change');assert.equal(f.calls.length,0);input.valid=true;
  const old=f.step(false);await f.pending();assert.equal(f.active(),null);assert.deepEqual(f.calls.map(x=>x[0]),['parameter','confirm','inspect']);
  old.fire('change');assert.equal(f.calls.length,3);
 });
 test(surface+' captured parent retirement before held proof confirmation still denies command',async()=>{
  const f=fixture(source);await f.init();const proof=f.holdCommand();f.step();f.revoke();proof.resolve();await f.pending();
  assert.deepEqual(f.calls.map(x=>x[0]),['parameter']);
 });
 test(surface+' independent actual socket and owner document identity cannot carry stale range focus',async()=>{
  const faults=[];for(const phase of ['command','read'])for(const kind of ['socket','document','socket-closed','socket-removed','socket-added','socket-unreadable']){
   const f=fixture(source);if(kind!=='socket-added')f.card.ha.connection.socket={readyState:1};await f.init();
   const proof=f.holdCommand(),read=f.holdInspect();f.step();assert(f.active());
   if(phase==='read'){proof.resolve();await f.tick();}
   const captured=f.card.ha.connection;
   if(kind==='socket'){captured.socket={readyState:1};assert.equal(f.card.ha.connection,captured);}
   if(kind==='document'){f.card.ownerDocument={hidden:false,visibilityState:'visible'};}
   if(kind==='socket-closed')captured.socket.readyState=3;
   if(kind==='socket-removed')delete captured.socket;
   if(kind==='socket-added')captured.socket={readyState:1};
   if(kind==='socket-unreadable')Object.defineProperty(captured,'socket',{get(){throw Error('unreadable');}});
   const prior=f.focusLog.length;
   if(phase==='command'){proof.resolve();await f.tick();}
   read.resolve();await f.pending();
   if(f.focusLog.length!==prior)faults.push({kind,phase,extraFocus:f.focusLog.length-prior});
   assert.deepEqual(f.calls.map(x=>x[0]),['parameter','confirm','inspect']);
  }assert.deepEqual(faults,[]);
 });
 test(surface+' same exposed open socket or absent facade remains usable; invalid initial socket only retires focus',async()=>{
  const faults=[];
  for(const kind of ['same-open','absent','closed','unreadable','nonobservable','null']){
   const f=fixture(source),c=f.card.ha.connection;
   if(kind==='same-open')c.socket={readyState:1};
   if(kind==='closed')c.socket={readyState:3};
   if(kind==='unreadable')Object.defineProperty(c,'socket',{get(){throw Error('unreadable');}});
   if(kind==='nonobservable')c.socket={};
   if(kind==='null')c.socket=null;
   await f.init();f.step();await f.pending();
   const expected=['same-open','absent'].includes(kind)?f.range():null;
   if(f.active()!==expected)faults.push(kind);
   assert.deepEqual(f.calls.map(x=>x[0]),['parameter','confirm','inspect']);
  }assert.deepEqual(faults,[]);
 });
 test(surface+' existing toggle retains guarded pending/final status focus, not a range',async()=>{
  const f=fixture(source);await f.init();const button=f.card.shadowRoot.children.find(x=>x.tag==='button');
  assert(button);button.focus();button.onclick();await f.pending();
  assert.equal(f.active()?.className,'device-state');assert.deepEqual(f.calls.map(x=>x[0]),['preview','confirm','inspect']);
 });
}
