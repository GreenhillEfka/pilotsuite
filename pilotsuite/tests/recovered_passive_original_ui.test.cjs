'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const files=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'],repo=path.resolve(__dirname,'../..');
const anchor='binary_sensor.fixture',entity='media_player.portable',member='media_player.already';
const settle=()=>new Promise(ok=>setImmediate(ok));
class N{constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.attrs={};this.isConnected=true;}append(...rows){for(const row of rows){if(typeof row==='object'){row.parent=this;this.children.push(row);}}}remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);for(const row of [...this.children])row.remove();}setAttribute(k,v){this.attrs[k]=v;}after(node){this.parent?.append(node);}}
for(const file of files){
 const src=fs.readFileSync(path.join(repo,file),'utf8'),start=src.indexOf('  async showBorrowedWorkspace('),end=src.indexOf('  async showWorkspace(',start),open=src.indexOf('  openAppEntityDetails('),stop=src.indexOf('  nativeCardEntityDetails(',open);assert([start,end,open,stop].every(x=>x>=0));
 function fixture({mode='valid',held=false,members=[{entity:member,name:'Member'}],membership=undefined,passiveRows=undefined,vacuums=undefined,covers=undefined,presence=undefined}={}){
  const events=[],reads=[],actions=[],calls=[],detailFlags=[],doc=Object.assign(new EventTarget(),{hidden:false,createElement:tag=>new N(tag)}),shadowRoot=new N('shadow'),connection={connected:true},data={zone:'Fixture',presence,members,vacuums,covers,label_membership:membership,readings:[],sensors:{items:[],truncated:false}};
  const C=new Function('document','return class{'+src.slice(start,end)+src.slice(open,stop)+'}')(doc);
  let onRetire,release;const gate=new Promise(ok=>release=ok),ha={connection,user:{id:'actor',is_admin:true},states:{},panelContract:{borrowedOriginalOnly:true,legacy:false},
   registerBorrowedBinarySnapshot({onReady,onRetire:retire}){onRetire=retire;onReady(null);return true;},borrowedPassiveOriginals(args){assert.deepEqual(args,{anchor,seq:1,data});return passiveRows??[{entity,name:'Portable',relation:'shared_service'},{entity:member,name:'Member',relation:'assignment'}];},
   async verifyBorrowedPassiveOriginal(req){calls.push(['private',req.entity]);assert.equal(req.anchor,anchor);assert(req.isCurrent());if(held)await gate;return mode==='wrong'?{anchor,entity:'media_player.foreign'}:mode==='denied'?false:{anchor,entity:req.entity};},verifyZoneDetails(){calls.push('generic');throw Error('generic verify forbidden');}};
  const ctx=Object.assign(new C(),{ha,seq:0,isConnected:true,offline:false,anchor,dataset:{pilotAppShell:'true'},ownerDocument:doc,shadowRoot,setNativeWorkspaceView(){},draw(){},workspaceZoneMenuName:n=>n,mountWorkspaceLocationNav(){},async call(type,req){reads.push([type,req]);return data;},
   workspaceSection(name,kind){const section=new N('section'),body=new N('div');section.kind=kind;section.append(body);shadowRoot.append(section);return {section,body};},
   createWorkspaceDeviceControl(a,row,_current,opts){assert.equal(a,anchor);actions.push(row.entity);detailFlags.push([row.entity,opts.openDetails]);return new N('card');},
   closeAppEntityDetails(){this.appEntityDialog?.cleanup?.();this.appEntityDialog=null;},async openAppOwnedOriginal({entity,current}){assert(current());events.push(['stockOriginal',entity]);return 'opened';}});
  const walk=n=>[n,...n.children.flatMap(walk)];const find=()=>walk(shadowRoot).filter(n=>n.tag==='button');
  return {ctx,ha,events,reads,actions,calls,detailFlags,find,release,retire:()=>onRetire()};
 }
 test(file+' actual selected renderer passive original one separate metadata button, no duplicate, exact dedicated method, sticky retire',async()=>{
  const f=fixture();await f.ctx.showBorrowedWorkspace();assert.deepEqual(f.reads,[['workspace',{anchor}]]);assert.deepEqual(f.actions,[member]);assert.equal(f.ctx.shadowRoot.children.filter(n=>n.kind==='media').length,1);assert.equal(f.ha.states[entity],undefined);
  const buttons=f.find();assert.equal(buttons.length,1);const button=buttons[0];assert.match(button.textContent,/Portable/);assert.equal(button.attrs['aria-label'],'Home-Assistant-Original: Portable');button.onclick();await settle();assert.deepEqual(f.calls,[['private',entity]]);assert.deepEqual(f.events,[['stockOriginal',entity]]);
  f.retire();assert.equal(button.isConnected,false);button.onclick();await settle();assert.deepEqual(f.calls,[['private',entity]]);assert.deepEqual(f.events,[['stockOriginal',entity]]);
 });
 test(file+' actual dedicated passive original denies wrong receipt, held retire and generic callback bypass',async()=>{
  for(const mode of ['wrong','denied']){const f=fixture({mode});await f.ctx.showBorrowedWorkspace();f.find()[0].onclick();await settle();assert.deepEqual(f.calls,[['private',entity]]);assert.deepEqual(f.events,[]);}
  const held=fixture({held:true});await held.ctx.showBorrowedWorkspace();held.find()[0].onclick();held.retire();held.release();await settle();assert.deepEqual(held.events,[]);
  const bypass=fixture();await bypass.ctx.showBorrowedWorkspace();const origin=bypass.find()[0];let forged=0;delete bypass.ha.verifyBorrowedPassiveOriginal;
  bypass.ctx.openAppEntityDetails({anchor,entity,origin,current:()=>true,originalOnly:true,passiveOriginal:true,verify:async()=>{forged++;return {anchor,entity};}});await settle();assert.equal(forged,0);assert.deepEqual(bypass.events,[]);
  bypass.ctx.openAppEntityDetails({anchor,entity,origin,current:()=>true,originalOnly:true,verify:async()=>{forged++;return {anchor,entity};}});await settle();assert.equal(forged,1);assert.deepEqual(bypass.events,[]);
 });
 test(file+' actual selected label-only camera/script/notify assignment metadata is current, duplicate-free, no new State or action grant',async()=>{
  const item=(entity,relation='assignment',label_ids=['zone'])=>({entity,relation,label_ids}),members=[{entity:member,name:'Member'},{entity:'camera.already',name:'Already'}],membership={truncated:false,items:[item('camera.front','shared_assignment'),item('camera.already'),item('script.good'),item('notify.phone'),item('media_player.shared','shared_service')]};
  const f=fixture({members,membership});await f.ctx.showBorrowedWorkspace();
  const walk=n=>[n,...n.children.flatMap(walk)],nodes=()=>walk(f.ctx.shadowRoot).filter(n=>n.className==='ps-borrowed-label-only');
  assert.deepEqual(f.reads,[['workspace',{anchor}]]);assert.deepEqual(f.actions,[member,'camera.already']);assert.equal(f.find().length,1);assert.equal(f.ctx.shadowRoot.children.filter(n=>n.kind==='camera').length,1);assert.equal(f.ctx.shadowRoot.children.filter(n=>n.kind==='services').length,1);
  assert.deepEqual(nodes().map(n=>n.children[1].children.map(li=>li.textContent)),[['camera.front · In mehreren Zonen genutzt'],['notify.phone','script.good']]);assert(nodes().every(n=>n.children[0].textContent==='Über HA-Labels zugeordnet · nur Zuordnung, keine Gerätebedienung hier.'));
  assert.deepEqual(f.calls,[]);assert.deepEqual(f.events,[]);const old=nodes();f.retire();assert.equal(nodes().length,0);assert(old.every(n=>!n.isConnected));assert.equal(f.ctx.shadowRoot.children.filter(n=>n.kind==='camera').length,1);assert.equal(f.ctx.shadowRoot.children.filter(n=>n.kind==='services').length,0);
  for(const bad of [{...membership,truncated:true},{...membership,items:[...membership.items,membership.items[0]]},{items:[item('camera.front','shared_service')],truncated:false},{items:[item('camera.front','assignment',[])],truncated:false},{items:[Object.defineProperty({},'entity',{enumerable:true,get(){throw Error('must not inspect')}})],truncated:false}]){
   const x=fixture({members,membership:bad});await x.ctx.showBorrowedWorkspace();assert.equal(walk(x.ctx.shadowRoot).filter(n=>n.className==='ps-borrowed-label-only').length,0);assert.deepEqual(x.calls,[]);assert.deepEqual(x.reads,[['workspace',{anchor}]]);
  }
 });

 test(file+' passive vacuum shares one cleaning group with the typed card, only a deliberate exact Original opens',async()=>{
  const id='vacuum.shared',direct='vacuum.direct',vacuums=[{entity:direct,name:'Direct'}];
  for(const relation of ['shared_service','service_zone']){
   const options={members:[],vacuums,passiveRows:[{entity:id,name:'Robot',relation},{entity:direct,name:'Direct',relation:'service_zone'}]};
   const f=fixture(options);await f.ctx.showBorrowedWorkspace();
   assert.deepEqual(f.actions,[direct]);assert.deepEqual(f.events,[]);assert.deepEqual(f.calls,[]);
   const sections=f.ctx.shadowRoot.children.filter(n=>n.kind==='vacuum');
   assert.equal(sections.length,1);assert.equal(f.find().length,1);
   const button=f.find()[0];assert.equal(button.parent.parent.parent,sections[0]);
   assert.equal(button.attrs['aria-label'],'Home-Assistant-Original: Robot');
   button.onclick();button.onclick();await settle();
   assert.deepEqual(f.calls,[['private',id]]);assert.deepEqual(f.events,[['stockOriginal',id]]);
   const held=fixture({...options,held:true});await held.ctx.showBorrowedWorkspace();
   held.find()[0].onclick();held.retire();held.release();await settle();
   assert.deepEqual(held.events,[]);
   const wrong=fixture({...options,mode:'wrong',vacuums:[]});await wrong.ctx.showBorrowedWorkspace();
   wrong.find()[0].onclick();await settle();assert.deepEqual(wrong.events,[]);assert.deepEqual(wrong.actions,[]);
  }
 });
 test(file+' actual selected shared switch passive Original only, same group, no generic State',async()=>{
 const id='switch.soundcloud',other='switch.direct',members=[{entity:other,name:'Direct'}],passiveRows=[{entity:id,name:'SoundCloud',relation:'shared_assignment'},{entity:other,name:'Direct',relation:'assignment'}];
 const f=fixture({members,passiveRows});await f.ctx.showBorrowedWorkspace();assert.deepEqual(f.reads,[['workspace',{anchor}]]);assert.deepEqual(f.actions,[other]);assert.equal(f.ctx.shadowRoot.children.filter(n=>n.kind==='switch').length,1);assert.equal(f.ha.states[id],undefined);
 const buttons=f.find();assert.equal(buttons.length,1);const b=buttons[0];assert.equal(b.attrs['aria-label'],'Home-Assistant-Original: SoundCloud');b.onclick();await settle();assert.deepEqual(f.calls,[['private',id]]);assert.deepEqual(f.events,[['stockOriginal',id]]);
 f.retire();assert.equal(b.isConnected,false);b.onclick();await settle();assert.deepEqual(f.calls,[['private',id]]);
 });
 test(file+' actual selected cover Original button only explicit eligibility',async()=>{const id='cover.fixture';for(const flag of [false,null,undefined,true]){const row={entity:id,name:'Cover'};if(flag!==undefined)row.original=flag;const f=fixture({members:[],covers:[row]});await f.ctx.showBorrowedWorkspace();assert.deepEqual(f.detailFlags,[[id,flag===true]]);assert.deepEqual(f.reads,[['workspace',{anchor}]]);assert.deepEqual(f.calls,[]);}});
 test(file+' actual selected ordinary direct switch Original once, supported outlet deduplicated and unknown anchor still passive',async()=>{
   const id='switch.direct_original',outlet='switch.outlet';
   for(const presence of ['on','unknown']){
     const members=presence==='on'?[{entity:outlet,name:'Outlet'}]:[];
     const passiveRows=[{entity:id,name:'Direct Original',relation:'assignment'},...members.map(r=>({...r,relation:'assignment'}))];
     const f=fixture({members,passiveRows,presence});await f.ctx.showBorrowedWorkspace();
     assert.deepEqual(f.reads,[['workspace',{anchor}]]);assert.deepEqual(f.actions,members.map(r=>r.entity));
     assert.equal(f.ctx.shadowRoot.children.filter(n=>n.kind==='switch').length,1);const buttons=f.find();assert.equal(buttons.length,1);assert.equal(buttons[0].attrs['aria-label'],'Home-Assistant-Original: Direct Original');assert.deepEqual(f.calls,[]);
     buttons[0].onclick();await settle();assert.deepEqual(f.calls,[['private',id]]);assert.deepEqual(f.events,[['stockOriginal',id]]);
     f.retire();assert.equal(buttons[0].isConnected,false);buttons[0].onclick();await settle();assert.deepEqual(f.calls,[['private',id]]);
   }
 });
 test(file+' exact passive service keeps one Original and identifies shared use only when confirmed',async()=>{
  for(const id of ['media_player.move','vacuum.mobile'])for(const relation of ['shared_service','service_zone']){
   const name=id.startsWith('media_player.')?'Sonos Move':'Mobil',shared=relation==='shared_service';
   const options={members:[],passiveRows:[{entity:id,name,relation}]};
   const f=fixture(options);await f.ctx.showBorrowedWorkspace();
   assert.equal(f.find().length,1);const [button]=f.find();
   assert.equal(button.attrs['aria-label'],'Home-Assistant-Original: '+name);
   assert.equal(button.attrs['aria-description'],shared?'In mehreren Zonen genutzt':undefined);
   assert.equal(button.textContent,name+(shared?' · In mehreren Zonen genutzt':'')+' · Original öffnen');
   assert.deepEqual(f.actions,[]);assert.deepEqual(f.calls,[]);assert.deepEqual(f.events,[]);
   button.onclick();button.onclick();await settle();
   assert.deepEqual(f.calls,[['private',id]]);assert.deepEqual(f.events,[['stockOriginal',id]]);
   f.retire();assert(!button.isConnected);button.onclick();await settle();assert.equal(f.events.length,1);
   const held=fixture({...options,held:true});await held.ctx.showBorrowedWorkspace();
   held.find()[0].onclick();held.retire();held.release();await settle();assert.deepEqual(held.events,[]);
   const missing=fixture({members:[],passiveRows:[]});await missing.ctx.showBorrowedWorkspace();
   assert.deepEqual(missing.find(),[]);assert.deepEqual(missing.actions,[]);
  }
 });
}