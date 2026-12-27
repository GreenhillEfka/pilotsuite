'use strict';
// Exact shell callbacks and inert DOM/visibility witnesses: not a browser,
// physical Tab-order/zoom test, route, Home Assistant read or action.
const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.resolve(__dirname,p),'utf8');
const native=read('../../custom_components/pilotsuite_single_action/zone.js'),app=read('../pilotsuite/web/app-panel/zone-v27.js');
const workspace=read('../pilotsuite/web/workspace.js'),markup=read('../pilotsuite/web/index.html'),css=read('../pilotsuite/web/styles.css');
const block=(source,start,end)=>{
 const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
 assert(a>=0&&b>a,'missing exact '+start);return source.slice(a,b);
};
function dom(){
 const doc={hidden:false,activeElement:null,hasDialog:false,querySelector(q){if(q==='home-assistant')return this.stockRoot??null;assert.equal(q,'dialog[open]');return this.hasDialog?{}:null;}};
 doc.defaultView=Object.assign(new EventTarget(),{location:{pathname:'/pilotsuite-zone',search:''},getComputedStyle:n=>n.style});
 const root={activeElement:null,host:null,children:[],full:[],hasDialog:false,
  querySelector(q){if(q==='dialog[open]')return this.hasDialog?{}:null;
   assert.equal(q,'[data-ps-workspace-content-heading],.brain-panel[data-brain-layout="primary"]');return this.children.find(x=>x.marked)||this.full[0]||null;},
  querySelectorAll(q){assert.equal(q,'.brain-panel[data-brain-layout="primary"] > h2#ps-brain-map-heading');return this.full;}};
 function node(parent=null,scope=doc,props={}){
  return {isConnected:true,ownerDocument:doc,parentElement:parent,parentNode:parent??scope,
   style:{display:'block',visibility:'visible',opacity:'1',contentVisibility:'visible'},textContent:'Aktuelle Arbeitsfläche',width:100,height:20,
   marked:false,hidden:false,inert:false,ariaHidden:false,focused:0,scrolled:0,tabIndex:0,
   matches(q){if(q==='h1[data-ps-workspace-content-heading]')return this.marked;assert.equal(q,'[hidden],[inert],[aria-hidden=true]');return this.hidden||this.inert||this.ariaHidden;},
   getRootNode:()=>scope,getBoundingClientRect(){return {width:this.width,height:this.height};},
   focus(options){assert.deepEqual(options,{preventScroll:true});this.focused++;if(!this.rejectFocus)scope.activeElement=this;},
   scrollIntoView(options){assert.deepEqual(options,{block:'start',inline:'nearest'});this.scrolled++;},...props};
 }
 const body=node();doc.body=body;const main=node(body),host=node(main),panel=node(host,doc,{workspace:true,dataset:{},embedded:null,dialog:false,nativeView:null,nativeSection:null,shadowRoot:root});root.host=panel;
 const heading=node(null,root,{marked:true}),mini=node(null,root),full=node(null,root),skip=node(null,root);
 root.children=[skip,heading];root.activeElement=skip;
 const wrapper=node(main),top=node(wrapper),outer=node(body),utility=node(main),utilityHeader=node(utility),utilityTitle=node(utilityHeader,doc,{tagName:'H2'});doc.activeElement=outer;
 return {doc,root,node,main,host,panel,heading,mini,full,skip,wrapper,top,outer,utility,utilityHeader,utilityTitle};
}
const originalAPI=source=>{
 const open=block(source,'async function openAppOwnedOriginalHost(','// New volume geometry');
 const check=source.includes('  static appOwnedOriginalHostFocusPending(view)')?
    block(source,'  static appOwnedOriginalHostFocusPending(view)','\n').trim().replace(/^static /,'function '):
    'function appOwnedOriginalHostFocusPending(){return false;}';
 return new Function(open+'\n'+check+'\nreturn {open:openAppOwnedOriginalHost,pending:appOwnedOriginalHostFocusPending};')();
};
const nativeAPI=(source,original)=>{
 const start=source.includes('  workspaceContentRouteCurrent(){')?'  workspaceContentRouteCurrent(){':'  currentWorkspaceContentHeading(){';
 const cls=new Function('return class {\n'+block(source,start,'  draw(title,text,{shellHeading=')+'\n}')();
 cls.appOwnedOriginalHostFocusPending=original.pending;return cls;
};
function mountNative(source){const f=dom(),original=originalAPI(source);Object.setPrototypeOf(f.panel,nativeAPI(source,original).prototype);return {...f,original};}
for(const [surface,source] of [['Native',native],['App panel',app]]){
 test(surface+' first local skip is limited to the top Native shell, before ordinary navigation',()=>{
  const draw=block(source,'  draw(title,text,{shellHeading=','  async call(op,data,timeoutMs=');
  const local=block(draw,"    if(this.workspace&&!this.embedded&&!this.dialog&&this.dataset.pilotAppShell!=='true'&&!shellHeading","    if(!this.embedded&&!this.dialog){");
  assert.match(local,/add\('button','Zum aktuellen Inhalt'\);skip.type='button'/);assert.match(local,/skip.onclick=\(\)=>this.focusWorkspaceContent\(skip\)/);
  assert.equal((draw.match(/Zum aktuellen Inhalt/g)||[]).length,1);
  assert(draw.indexOf("add('button','Zum aktuellen Inhalt')")<draw.indexOf("add('nav','')"));
  assert(draw.indexOf("add('button','Zum aktuellen Inhalt')")<draw.indexOf("const dashboard=root?add('a'"));
  assert.deepEqual([...draw.slice(0,draw.indexOf("add('button','Zum aktuellen Inhalt')")).matchAll(/add\('([^']+)'/g)].map(m=>m[1]).filter(kind=>kind!=='style'),[]);
  assert.match(draw,/const heading=add\('h1',title\);\s*if\(this.workspace&&!this.embedded&&!this.dialog\)heading.dataset.psWorkspaceContentHeading=''/);
  assert.match(local,/min-height:0[^}]*clip-path:inset\(50%\)/);
  assert.match(local,/\.ps-workspace-content-skip:focus\{[^}]*min-height:44px[^}]*clip-path:none[^}]*overflow-wrap:anywhere/);
  assert.doesNotMatch(local,/visibility:hidden|display:none|\.focus\(|location|history|callWS|fetch\(/);
 });
 test(surface+' exact current selected heading including primary Brain, never a Mini heading',()=>{
  const f=mountNative(source);assert.equal(f.panel.currentWorkspaceContentHeading(),f.heading);
  f.root.full=[f.full]; // unrelated embedded marker is not a Full route target
  assert.equal(f.panel.currentWorkspaceContentHeading(),f.heading);
  f.panel.nativeView='brain';assert.equal(f.panel.currentWorkspaceContentHeading(),f.full);
  f.full.hidden=true;assert.equal(f.panel.currentWorkspaceContentHeading(),null);
  f.full.hidden=false;f.root.full.push(f.mini);assert.equal(f.panel.currentWorkspaceContentHeading(),null);
  f.root.full=[];assert.equal(f.panel.currentWorkspaceContentHeading(),f.heading);
  f.root.children.push(f.node(null,f.root,{marked:true}));assert.equal(f.panel.currentWorkspaceContentHeading(),null);
 });
 test(surface+' rejects hidden, detached, inactive and modal headings across composed root',()=>{
  const cases=[
   f=>f.heading.isConnected=false,f=>f.heading.ownerDocument={},f=>f.heading.width=0,f=>f.heading.height=NaN,
   f=>f.heading.textContent=' ',f=>f.heading.hidden=true,f=>f.heading.inert=true,f=>f.heading.ariaHidden=true,
   f=>f.heading.style.visibility='hidden',f=>f.heading.style.display='none',f=>f.heading.style.opacity='0',
   f=>f.host.hidden=true,f=>f.host.inert=true,f=>f.host.style.opacity='0',f=>f.doc.hidden=true,
   f=>f.panel.isConnected=false,f=>f.panel.workspace=false,f=>f.panel.embedded={},f=>f.panel.dialog=true,
   f=>f.panel.nativeOriginalPresentation={},f=>f.root.hasDialog=true
  ];
  for(const deny of cases){const f=mountNative(source);deny(f);assert.equal(f.panel.currentWorkspaceContentHeading(),null,deny.toString());}
 });
 test(surface+' deliberate current physical skip focuses and scrolls, stale or failed focus does not',()=>{
  const f=mountNative(source);
  assert.equal(f.heading.focused,0);assert.equal(f.heading.scrolled,0);
  assert.equal(f.panel.focusWorkspaceContent(f.skip),true);assert.equal(f.root.activeElement,f.heading);assert.equal(f.heading.tabIndex,-1);assert.equal(f.heading.scrolled,1);
  for(const deny of [f=>f.skip.isConnected=false,f=>f.skip.parentNode={},f=>f.root.activeElement=f.heading,f=>f.heading.rejectFocus=true,f=>f.root.hasDialog=true]){
   const g=mountNative(source);deny(g);assert.equal(g.panel.focusWorkspaceContent(g.skip),false,deny.toString());assert.equal(g.heading.scrolled,0);
  }
  assert.doesNotMatch(block(source,'  currentWorkspaceContentHeading(){','  draw(title,text,{shellHeading='),/\b(?:fetch|navigate|callWS|dispatchEvent|pushState|replaceState|setTimeout)\b/);
 });
}
function mountApp(){
 const f=dom(),original=originalAPI(app),code=block(workspace,' function currentWorkspaceContentHeading(){'," const contentSkip=document.querySelector('body > button.skip-link');");
 const setup=new Function('document','main','title','heading','nativeRoutes','contentSkip','host','panel','customElements',`
  let appUtility=null,nativeHost=null,nativePanel=null,view='cockpit';
  ${code}
  return {target:currentWorkspaceContentHeading,focus:focusCurrentWorkspaceContent,
   view:v=>{view=v;},utility:v=>{appUtility=v;},native:()=>{nativeHost=host;nativePanel=panel;}};`);
 const api=setup(f.doc,f.main,f.top,f.wrapper,{'native-zones':'zones','native-brain':'brain','native-rules':'rules','native-scenes':'rules'},f.outer,f.host,f.panel,{get:name=>{assert.equal(name,'ps-zone-action');return {appOwnedOriginalHostFocusPending:original.pending};}});
 f.panel.currentWorkspaceContentHeading=()=>f.heading;
 return {...f,api,original};
}
test('App first entry reuses the old static link slot without anchor/history and binds only after ready',()=>{
 assert(/<body>\s*<button class="skip-link" type="button" hidden>Zum aktuellen Inhalt<\/button>\s*<header/.test(markup),'first body entry must be the hidden-until-ready skip button');
 assert.equal((markup.match(/class="skip-link"/g)||[]).length,1);
 assert.match(css,/\.skip-link\{[^}]*min-height:0[^}]*clip-path:inset\(50%\)/);
 assert.match(css,/\.skip-link:focus\{[^}]*min-height:44px[^}]*clip-path:none[^}]*overflow-wrap:anywhere/);
 assert.match(css,/\.skip-link\[hidden\]\{display:none!important\}/);
 assert.doesNotMatch(block(css,'.skip-link{','.edit-status'),/visibility:hidden/);
 assert.match(workspace,/appearance\(\);document.body.classList.add\('ps-workspace-ready'\);\s*if\(contentSkip\)\{contentSkip.addEventListener\('click',focusCurrentWorkspaceContent\);contentSkip.hidden=false;\}/);
 assert.doesNotMatch(block(workspace,' function currentWorkspaceContentHeading(){'," const contentSkip=document.querySelector('body > button.skip-link');"),/\b(?:fetch|navigate|callWS|dispatchEvent|pushState|replaceState|setTimeout)\b/);
});
test('App resolves live current panel or visible shell heading, including explicit loading and rules section',()=>{
 const f=mountApp();assert.equal(f.api.target(),f.top);
 f.api.native();f.api.view('native-zones');assert.equal(f.api.target(),f.heading);
 f.panel.nativeView='brain';f.api.view('native-brain');f.panel.currentWorkspaceContentHeading=()=>f.full;assert.equal(f.api.target(),f.full);
 f.panel.currentWorkspaceContentHeading=()=>f.top;assert.equal(f.api.target(),null,'a different root is not the current native heading');
 f.panel.currentWorkspaceContentHeading=()=>null;assert.equal(f.api.target(),null,'a hidden or ambiguous existing heading cannot fall back');
 f.root.children=[];assert.equal(f.api.target(),f.top,'visible current title during loading without any mounted heading');
 f.panel.nativeView='rules';f.panel.nativeSection='scenes';f.api.view('native-rules');assert.equal(f.api.target(),null);
 f.api.view('native-scenes');assert.equal(f.api.target(),f.top);
 f.panel.nativeSection=null;assert.equal(f.api.target(),null);
 f.host.hidden=true;f.api.view('cockpit');assert.equal(f.api.target(),f.top);
});
test('App preserves dialogs and exact visible in-flow Version/Diagnose heading',()=>{
 const f=mountApp();f.api.utility({inFlow:true,dialog:f.utility,label:f.utilityTitle});assert.equal(f.api.target(),f.utilityTitle);
 assert.equal(f.api.focus(),true);assert.equal(f.doc.activeElement,f.utilityTitle);assert.equal(f.utilityTitle.scrolled,1);
 for(const deny of [
  f=>f.api.utility({inFlow:false,dialog:f.utility,label:f.utilityTitle}),
  f=>{f.api.utility({inFlow:true,dialog:f.utility,label:f.utilityTitle});f.utility.parentElement=null;},
  f=>{f.api.utility({inFlow:true,dialog:f.utility,label:f.utilityTitle});f.utilityTitle.hidden=true;},
  f=>{f.api.utility({inFlow:true,dialog:f.utility,label:f.utilityTitle});f.utilityTitle.parentElement=f.wrapper;},
  f=>f.doc.hasDialog=true,
  f=>{f.api.native();f.api.view('native-zones');f.root.hasDialog=true;},
  f=>{f.api.native();f.api.view('native-zones');f.panel.nativeOriginalPresentation={};}
 ]){const g=mountApp();deny(g);assert.equal(g.api.focus(),false,deny.toString());assert.equal(g.top.focused,0);}
});
test('App deliberate current skip, nested focus, no hidden target or fallback on failed focus',()=>{
 const f=mountApp();f.api.native();f.api.view('native-zones');assert.equal(f.api.focus(),true);
 assert.equal(f.root.activeElement,f.heading);assert.equal(f.heading.scrolled,1);assert.equal(f.heading.tabIndex,-1);
 for(const deny of [f=>f.outer.isConnected=false,f=>f.outer.parentElement=f.main,f=>f.top.parentElement=f.main,f=>f.doc.activeElement=f.top,f=>f.doc.hidden=true,f=>f.top.isConnected=false,
  f=>f.top.height=0,f=>f.top.textContent='',f=>f.main.style.visibility='hidden',f=>f.main.ariaHidden=true,f=>f.top.rejectFocus=true]){
   const g=mountApp();deny(g);assert.equal(g.api.focus(),false,deny.toString());assert.equal(g.top.scrolled,0);
 }
});

 // The actual shared helper is executed against inert host objects only.
 // It does not get a real HA host, browser, network or any user state.
function fakeOriginal(f,{throws=false}={}){
 const view=f.doc.defaultView,parent=new EventTarget(),source=new EventTarget(),panel={};
 parent.document={};parent.location={href:'https://fixture.invalid/app',pathname:'/app'};parent.history={state:null};
 parent.CustomEvent=class extends Event{constructor(type,options){super(type,options);this.detail=options.detail;}};
 let open=false,current=true,dispatched=0;
 const entity='switch.fixture',connection={socket:{}};
 const modal={_entityId:entity,shadowRoot:{querySelector(q){assert.equal(q,'ha-adaptive-dialog[open]');return open?{}:null;}}};
 const root={hass:{user:{id:'actor'},connection},shadowRoot:{querySelector(q){assert.equal(q,'ha-more-info-dialog');return modal;}}};
 source.dispatchEvent=event=>{assert.equal(event.type,'hass-more-info');assert.equal(event.detail.entityId,entity);dispatched++;if(throws)throw Error('fixture dispatch');open=true;return true;};
 const host={parent,source,panel,root,path:'/app',url:parent.location.href,connection};
 const operation={origin:f.outer??f.skip},resolveHost=()=>host;
 const options={view,entity,operation,current:()=>current,resolveHost,onClosed:()=>{},onRetired:()=>{}};
 return {operation,options,call:()=>f.original.open(options),second:()=>f.original.open({...options,operation:{}}),retire:()=>operation.hostCleanup?.(),
   invalidate:()=>{current=false;},dispatched:()=>dispatched,view};
}
for(const [surface,source] of [['Native',native],['App panel',app]]){
 test(surface+' CSS content-visibility hidden ancestor cannot receive focus, auto remains scrollable',()=>{
  const f=mountNative(source);f.host.style.contentVisibility='hidden';assert.equal(f.panel.focusWorkspaceContent(f.skip),false);
  f.host.style.contentVisibility='auto';assert.equal(f.panel.focusWorkspaceContent(f.skip),true);
 });
 test(surface+' actual live external App Original flight excludes the exact heading until own cleanup',async()=>{
  const f=mountNative(source);f.panel.dataset.pilotAppShell='true';const h=fakeOriginal(f);
  try{
   assert.equal(await h.call(),'opened');assert.equal(h.dispatched(),1);
   assert.equal(f.panel.focusWorkspaceContent(f.skip),false);
   assert.equal(f.original.pending(h.view),true);
   assert.equal(await h.second(),'unavailable','existing open stock modal is not replaced');
   assert.equal(f.original.pending(h.view),true);
  }finally{h.retire();}
  assert.equal(f.original.pending(h.view),false);
  assert.equal(typeof h.operation.hostCleanup,'function','the old idempotent cleanup API stays intact');
  f.root.activeElement=f.skip;assert.equal(f.panel.focusWorkspaceContent(f.skip),true);
 });
}
test('native retained wrapper at non-PilotSuite URL cannot focus, current route and query/neutral heading can',()=>{
 const f=mountNative(native);f.doc.defaultView.location.pathname='/config';
 assert.equal(f.panel.focusWorkspaceContent(f.skip),false);
 f.doc.defaultView.location.pathname='/pilotsuite-zone/';f.doc.defaultView.location.search='?zone=binary_sensor.fixture';f.heading.textContent='Verbindung nicht bestätigt';
 assert.equal(f.panel.focusWorkspaceContent(f.skip),true);
});
test('native actual stock more-info modal open prevents content jump even without a presentation flight',()=>{
 const f=mountNative(native);let modal=true;
 f.doc.stockRoot={shadowRoot:{querySelector(q){assert.equal(q,'ha-more-info-dialog');return {shadowRoot:{querySelector(q){assert.equal(q,'ha-adaptive-dialog[open]');return modal?{}:null;}}};}}};
 assert.equal(f.panel.focusWorkspaceContent(f.skip),false);modal=false;assert.equal(f.panel.focusWorkspaceContent(f.skip),true);
});
test('App CSS content-visibility hidden ancestor is not a painted heading; auto remains eligible',()=>{
 const f=mountApp();f.main.style.contentVisibility='hidden';assert.equal(f.api.focus(),false);
 f.main.style.contentVisibility='auto';assert.equal(f.api.focus(),true);
});
for(const surface of ['native-panel','direct-cockpit','version-in-flow']){
 test('App '+surface+' shared actual host Original lifetime prevents background focus',async()=>{
  const f=mountApp(),h=fakeOriginal(f);
  if(surface==='native-panel'){f.api.native();f.api.view('native-zones');}
  if(surface==='version-in-flow')f.api.utility({inFlow:true,dialog:f.utility,label:f.utilityTitle});
  try{assert.equal(await h.call(),'opened');assert.equal(f.api.focus(),false);assert.equal(f.original.pending(h.view),true);}
  finally{h.retire();}
  assert.equal(f.original.pending(h.view),false);assert.equal(f.api.focus(),true);
 });
}
test('exact shared flight cleanup is idempotent, cannot clear a successor, no marker on failed or pre-dispatch path',async()=>{
 const f=mountApp(),old=fakeOriginal(f);
 assert.equal(f.original.pending(old.view),false);
 try{assert.equal(await old.call(),'opened');assert.equal(f.original.pending(old.view),true);}
 finally{old.retire();}
 const next=fakeOriginal(f);
 try{assert.equal(await next.call(),'opened');old.retire();assert.equal(f.original.pending(next.view),true);}
 finally{next.retire();}
 assert.equal(f.original.pending(next.view),false);
 const unavailable=fakeOriginal(f);unavailable.invalidate();assert.equal(await unavailable.call(),'unavailable');assert.equal(unavailable.dispatched(),0);assert.equal(f.original.pending(unavailable.view),false);
 const bad=fakeOriginal(f,{throws:true});assert.equal(await bad.call(),'uncertain');assert.equal(bad.dispatched(),1);assert.equal(f.original.pending(bad.view),false);
 assert.equal(f.api.focus(),true);
});
