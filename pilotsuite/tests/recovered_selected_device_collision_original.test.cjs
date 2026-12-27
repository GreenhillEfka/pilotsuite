'use strict';
// Exact selected-zone group, Finder and inline Original callbacks from both
// mirrors. Inert local DOM only: no HA/browser/network or command execution.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'../..'),anchor='binary_sensor.local';
const files=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'];
const rows=[{entity:'light.first',name:'Lampe'},...Array.from({length:5},(_,i)=>({entity:'light.n'+i,name:'Einzeln '+i})),{entity:'light.second',name:'Lampe'},{entity:'light.third',name:'Einzig'}];
function span(s,a,b,start=0){const i=s.indexOf(a,start),j=s.indexOf(b,i+a.length);assert(i>=start&&j>i,a);return s.slice(i,j);}
function fixture(raw,{app=false,duplicate=true,grouped=false,secondaryPair=false}={}){
 let root;const make=tag=>new Node(tag),events=[],appEvents=[],rendered=new Map(),created=new Map();
 class Node{
  constructor(tag){this.tag=tag;this.children=[];this.parent=null;this.dataset={};this.attrs={};this.events={};this.hidden=false;this.open=false;this.value='';this.textContent='';}
  get isConnected(){return this===root||!!this.parent?.isConnected;}
  append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
  prepend(node){node.parent=this;this.children.unshift(node);}
  insertBefore(node,before){const i=this.children.indexOf(before);assert(i>=0);node.parent=this;this.children.splice(i,0,node);}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}
  getRootNode(){return root;}
  replaceChildren(...nodes){for(const n of this.children)n.parent=null;this.children=[];this.append(...nodes);}
  setAttribute(k,v){this.attrs[k]=String(v);}
  addEventListener(k,fn){this.events[k]=fn;}
  contains(n){return this===n||this.children.some(c=>c.contains(n));}
  get firstElementChild(){return this.children[0]??null;}
  querySelector(sel){return this.children.find(n=>sel[0]==='.'?n.className===sel.slice(1):n.tag===sel)??null;}
  focus(){root.activeElement=this;}
  scrollIntoView(){}
  click(){this.onclick?.();}
  dispatchEvent(e){events.push({origin:this,event:e});}
 }
 root=make('shadow');root.activeElement=null;
 const members=secondaryPair?rows.map(r=>r.entity==='light.first'?{...r,name:'Hauptlampe'}:r.entity==='light.third'?{...r,name:'Lampe'}:r):duplicate?rows:rows.map(r=>r.entity==='light.second'?{...r,name:'Andere Lampe'}:r);
 const helper=span(raw,'function psCompactDeviceLayout(','function psZoneGlyph()');
 const cardSync=raw.includes('  syncWorkspaceDeviceCollisionName(')?span(raw,'  syncWorkspaceDeviceCollisionName(','  deviceObservation('):'';
 const factorySrc=span(raw,'  createWorkspaceDeviceControl(anchor,row,current,','  // Identical local binding for Zone, Full and Mini;');
 const originalSrc=span(raw,'  openNativeEntity(entity,origin=this,','  observeNativeOriginalPresentation(');
 const displaySrc=span(raw,'function workspaceMemberPresentation(','// Read-only at-render caption');
 const finderSrc=span(raw,'  mountWorkspaceDeviceFinder(','  historyDescriptor(');
 const searchKey=span(raw,'  workspaceSearchKey(','  workspaceFavorites(');
 const inlineStart=raw.includes('this.workspaceInlineTitle=title;title=this.embedded.collisionName??title;')?'      this.workspaceInlineTitle=title;':'      add(\'h2\',title);';
 const inlineSrc=span(raw,inlineStart,"      const note=add('p',text);",raw.indexOf('  draw('));
 const render=(card,title,prior='Nur lesen.')=>{
  card.shadowRoot.replaceChildren();
  const add=(tag,label)=>{const item=make(tag);item.textContent=label;card.shadowRoot.append(item);return item;};
  new Function('title','add',inlineSrc).call(card,title,add);
  const note=add('p',prior);note.className='device-note';note.hidden=!prior;note.setAttribute('role','status');
  const view={heading:card.shadowRoot.querySelector('h2'),details:card.shadowRoot.querySelector('.ps-device-original-detail'),note};
  rendered.set(card,view);return view;
 };
 const Sync=cardSync?new Function('return ({'+cardSync+'}).syncWorkspaceDeviceCollisionName')():null;
 const document={createElement(tag){
  const n=make(tag);
  if(tag==='ps-zone-action'){
   n.shadowRoot=make('shadow');n.shadowRoot.parent=n;n.syncBorrowedOriginalAvailability=()=>{};
   if(Sync)n.syncWorkspaceDeviceCollisionName=Sync;
   Object.defineProperty(n,'hass',{set(ha){this.ha=ha;this.scope={anchor:this.embedded.anchor,entity:this.embedded.entity};created.set(this.scope.entity,this);render(this,'HA '+this.embedded.name);}});
  }return n;
 }};
 class Event{constructor(type,options){this.type=type;Object.assign(this,options);}}
 const methods=new Function('document','CustomEvent',displaySrc+'\n'+helper+'\nreturn ({'+factorySrc+','+originalSrc+','+finderSrc+','+searchKey+'});')(document,Event);
 const states=Object.fromEntries(members.map(r=>[r.entity,{entity_id:r.entity,state:'off',attributes:{}}]));
 const sections=new Map(),ctx={...methods,ha:{states,user:{id:'actor',is_admin:true},connection:{connected:true},panelContract:{mode:'native',legacy:false,borrowedOriginalOnly:false},verifyZoneDetails(){throw Error('must not call verify');}},dataset:app?{pilotAppShell:'true'}:{},offline:false,isConnected:true,seq:1,anchor,room:null,nativeView:null,shadowRoot:root,
  workspaceRetirementObserved:()=>false,nativeRetirementScopeCurrent:()=>true,deviceObservation:()=>({current:true,text:''}),workspaceShortcutIdentity:(_d,_a,r)=>({registry_id:'registry:'+r.entity}),
  openAppEntityDetails(args){appEvents.push(args);},call(){throw Error('no query');},workspaceSection(){throw Error('no fallback section');}};
 const section=(caption,kind)=>{const el=make('section'),heading=make('h2'),body=make('body');el.append(heading,body);root.append(el);sections.set(kind,{section:el,body});return {section:el,body};};
 const current=()=>true,receipts={get:()=>receipt,listen:()=>{}};
 let live=true,groupLive=true;const receipt={current:()=>live};
 const nativeAdmitted=new Map(members.map(r=>[r.entity,r]));
 const groupEntities=secondaryPair?['light.first','light.second','light.third']:['light.first','light.second'];
 const compact=grouped?new Function('admitted','groups',helper+'return psCompactDeviceLayout(admitted,groups)')(nativeAdmitted,[{id:'a'.repeat(32),entities:groupEntities,current:()=>groupLive}]):{primary:new Map(),secondary:new Set()};
 const groupedOwner=grouped?new Map(groupEntities.slice(1).map(entity=>[entity,groupEntities[0]])):new Map();
 const start=raw.indexOf('  async showWorkspace('),loop=span(raw,'      const groups=','      const vacuums=',start);
 const env={data:{members},shown:new Set(compact.secondary),inRoom:current,document,primarySection:section,room:null,anchor,seq:1,device:null,shared:{},miniOriginalAuthority:current,shortcuts:receipts,
  compact,nativeAdmitted,groupedOwner,scopeActor:'actor',scopeConnection:ctx.ha.connection,nativeGroupProjection:null,nativeGroupOrdinaryCurrent:current,ctx,controlRow(){throw Error('no fallback');}};
 new Function(...Object.keys(env),helper+'return (function(){let openedDevice=false;'+loop+'}).call(ctx)')(...Object.values(env));
 const finder=sections.get('light').section.querySelector('details');finder.open=true;
 const input=finder.children.find(n=>n.tag==='label').querySelector('input'),results=finder.children.at(-1),pins=finder.children[1],reset=pins.children.at(-1);
 const search=value=>{input.value=value;input.events.input();};
 const toggleGroup=open=>{
  const details=sections.get('light').body.children[0].querySelector('details');
  assert.equal(details.className,'ps-compact-device-secondary');details.open=open;details.events.toggle();return details;
 };
 return {ctx,root,states,created,rendered,events,appEvents,finder,input,results,pins,reset,search,render,toggleGroup,revoke(){live=false;finder.syncShortcutScope();},retireGroup(){groupLive=false;sections.get('light').body.children[0].syncDeviceGroup();}};
}
for(const file of files){
 const raw=fs.readFileSync(path.join(repo,file),'utf8');
 test(file+' actual queued same-name Finder and mounted card preserve exact labels, unique HA name unchanged',()=>{
  const f=fixture(raw);f.search('Lampe');const names=f.results.children.map(li=>li.children[0].children[0].textContent);
  assert.deepEqual(names,['Lampe (light.first)','Lampe (light.second)']);
  const first=f.created.get('light.first'),unique=f.created.get('light.n0');
  assert.equal(first.attrs['aria-label'],names[0]);assert.equal(f.rendered.get(first).heading.textContent,names[0]);
  assert.equal(f.rendered.get(first).details.attrs['aria-label'],'Entitätsdetails: '+names[0]);
  assert.equal(unique.attrs['aria-label'],'Einzeln 0');assert.equal(f.rendered.get(unique).heading.textContent,'HA Einzeln 0');
  f.results.children[1].children[0].click();const second=f.created.get('light.second');assert.equal(f.root.activeElement,second);
  assert.equal(second.attrs['aria-label'],names[1]);assert.equal(f.rendered.get(second).heading.textContent,names[1]);assert.equal(f.rendered.get(second).details.attrs['aria-label'],'Entitätsdetails: '+names[1]);
  const next=f.render(second,'Neu aus HA');assert.equal(next.heading.textContent,names[1]);assert.equal(next.details.attrs['aria-label'],'Entitätsdetails: '+names[1]);assert.equal(second.embedded.name,'Lampe');assert.equal(second.scope.entity,'light.second');assert.equal(f.events.length,0);
  const distinct=fixture(raw,{duplicate:false});assert.equal(distinct.created.get('light.first').attrs['aria-label'],'Lampe');assert.equal(distinct.rendered.get(distinct.created.get('light.first')).heading.textContent,'HA Lampe');
 });
 test(file+' actual compact secondary withdrawal removes obsolete collision from surviving primary without remount',()=>{
  const f=fixture(raw,{grouped:true});f.search('Lampe');const first=f.created.get('light.first'),names=f.results.children.map(li=>li.children[0].children[0].textContent);
  assert.deepEqual(names,['Lampe (light.first)','Lampe (light.second)']);assert.equal(first.attrs['aria-label'],names[0]);
  f.results.children[1].children[0].click();const second=f.created.get('light.second');assert(second.isConnected);assert.equal(second.attrs['aria-label'],names[1]);
  f.retireGroup();assert(!second.isConnected);assert(f.created.get('light.first')===first&&first.isConnected);
  assert.equal(first.attrs['aria-label'],'Lampe');assert.equal(f.rendered.get(first).heading.textContent,'HA Lampe');assert.equal(f.rendered.get(first).details.attrs['aria-label'],'Entitätsdetails: HA Lampe');
  assert.deepEqual(f.results.children.map(li=>li.children[0].children[0].textContent),['Lampe']);assert.equal(f.events.length,0);
 });
 test(file+' existing Native Original missing current State shows local status, no action and no focus movement',()=>{
  const f=fixture(raw),card=f.created.get('light.first'),v=f.rendered.get(card);
  v.details.focus();delete f.states['light.first'];v.details.click();v.details.click();
  assert.equal(v.note.textContent,'Nur lesen. Originaldialog derzeit nicht verfügbar.');assert.equal(v.note.hidden,false);assert.equal(f.root.activeElement,v.details);assert.equal(f.events.length,0);
  f.states['light.first']={entity_id:'light.first',state:'off',attributes:{}};v.details.click();
  assert.equal(f.events.length,1);assert.deepEqual(f.events[0].event.detail,{entityId:'light.first'});assert.equal(v.note.textContent,'Nur lesen.');
  f.ctx.offline=true;delete f.states['light.first'];v.details.click();assert.equal(f.events.length,1);assert.equal(v.note.textContent,'Nur lesen.');
  const app=fixture(raw,{app:true}),appView=app.rendered.get(app.created.get('light.first'));appView.details.click();assert.equal(app.appEvents.length,1);assert.equal(appView.note.textContent,'Nur lesen.');assert.equal(app.events.length,0);
 });
 test(file+' same mounted Finder reset focus returns on receipt withdrawal, not from stale view or unrelated focus',()=>{
  const f=fixture(raw);f.search('Lampe');f.results.children[0].children[1].click();assert.equal(f.reset.hidden,false);f.reset.focus();f.revoke();
  assert.equal(f.reset.hidden,true);assert(f.root.activeElement===f.input,'same mounted search regains focus');
  const old=fixture(raw);old.search('Lampe');old.results.children[0].children[1].click();old.reset.focus();old.ctx.anchor='binary_sensor.other';old.revoke();
  assert.equal(old.reset.hidden,true);assert(old.root.activeElement!==old.input,'stale search must not gain focus');
  const outside=fixture(raw);outside.search('Lampe');outside.results.children[0].children[1].click();const card=outside.created.get('light.first');card.focus();outside.revoke();assert(outside.root.activeElement===card,'unrelated focused card remains focused');
 });
}

// Two deferred, identically named secondary cards in an actual current shell;
// use the real toggle listener, never a Finder click or synthetic query.
for(const file of files){
 const raw=fs.readFileSync(path.join(repo,file),'utf8');
 const same=(f,details,focus)=>{
  const controls=['light.second','light.third'].map(id=>f.created.get(id));
  assert.deepEqual(details.children[1].children,controls);assert.equal(details.open,true);
  for(const [index,card] of controls.entries()){
   const id=['light.second','light.third'][index],label='Lampe ('+id+')',rendered=f.rendered.get(card);
   assert.equal(card.isConnected,true);assert.equal(card.scope.entity,id);assert.equal(card.embedded.name,'Lampe');
   assert.equal(card.attrs['aria-label'],label);assert.equal(rendered.heading.textContent,label);
   assert.equal(rendered.details.attrs['aria-label'],'Entitätsdetails: '+label);
  }
  assert.equal(f.root.activeElement,focus);assert.equal(f.events.length,0);assert.equal(f.appEvents.length,0);
  assert.equal(f.created.get('light.first').attrs['aria-label'],'Hauptlampe');
  return controls;
 };
 test(file+' actual direct compact disclosure labels both same-name secondary cards without Finder or focus change',()=>{
  const f=fixture(raw,{grouped:true,secondaryPair:true}),focus=f.rendered.get(f.created.get('light.first')).details;focus.focus();
  assert.equal(f.created.has('light.second'),false);assert.equal(f.created.has('light.third'),false);
  same(f,f.toggleGroup(true),focus);
 });
 test(file+' actual compact close and reopen mounts new exact labeled secondary controls, not stale ones',()=>{
  const f=fixture(raw,{grouped:true,secondaryPair:true}),focus=f.rendered.get(f.created.get('light.first')).details;focus.focus();
  const details=f.toggleGroup(true),old=['light.second','light.third'].map(id=>f.created.get(id));
  assert.deepEqual(details.children[1].children,old);
  assert.equal(f.toggleGroup(false),details);assert.equal(details.children[1].children.length,0);assert(old.every(card=>!card.isConnected));
  const reopened=f.toggleGroup(true);assert.equal(reopened,details);
  const next=same(f,reopened,focus);assert(next.every((card,i)=>card!==old[i]&&!old[i].isConnected));
 });
 test(file+' retired compact group cannot remount either secondary or move unrelated focus',()=>{
  const f=fixture(raw,{grouped:true,secondaryPair:true}),focus=f.rendered.get(f.created.get('light.first')).details;focus.focus();
  const details=f.toggleGroup(true),old=['light.second','light.third'].map(id=>f.created.get(id));
  f.toggleGroup(false);f.retireGroup();f.toggleGroup(true);
  assert.equal(details.open,false);assert.equal(details.hidden,true);assert.equal(details.children[1].children.length,0);
  assert.deepEqual(['light.second','light.third'].map(id=>f.created.get(id)),old);assert(old.every(card=>!card.isConnected));
  assert.equal(f.root.activeElement,focus);assert.equal(f.events.length,0);assert.equal(f.appEvents.length,0);
 });
}
