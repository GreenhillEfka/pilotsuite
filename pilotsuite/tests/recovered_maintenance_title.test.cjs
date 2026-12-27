'use strict';
// Newly reconstructed actual App utility open/close in isolation. No stock or target runtime claim.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/web/workspace.js'),'utf8');
const start=src.indexOf(' function closeAppUtility('),end=src.indexOf(' const toggle=',start);
const pref=src.indexOf(' const appUtilityRoutes='),prefEnd=src.indexOf(' function closeChatLocalStyx(',pref);
assert(start>=0&&end>start&&pref>=0&&prefEnd>pref);
const directStart=src.indexOf(' const directStockRuleRoute='),directEnd=src.indexOf(' function retireAppStockOwner(',directStart);
const legacyStart=src.indexOf(' function settingsReturnOwner('),legacyEnd=src.indexOf(' function enableDirectAppOverview(',legacyStart);
assert(directStart>=0&&directEnd>directStart&&legacyStart>=0&&legacyEnd>legacyStart);
const code=src.slice(directStart,directEnd)+src.slice(legacyStart,legacyEnd)+src.slice(pref,prefEnd)+src.slice(start,end);
function fixture({borrowed=false,direct=false}={}){
 const attrs=new Map(),notes=[],pushes=[],events=[],classes=new Set(),mainChildren=[];
 const E=(tag,text='',cls='')=>({tag,textContent:text,className:cls,dataset:{},children:[],attrs:new Map(),isConnected:true,append(...x){this.children.push(...x)},remove(){this.isConnected=false},setAttribute(k,v){this.attrs.set(k,v)},getAttribute(k){return this.attrs.get(k)??null},removeAttribute(k){this.attrs.delete(k)},addEventListener(){},focus(){events.push(this.tag+':'+this.textContent)},showModal(){}});
 const B=(text,handler)=>Object.assign(E('button',text),{handler});
 const links=[['maintenance','Diagnose'],['maintenance#maintenance-updates','Version und Update'],['maintenance#maintenance-backups','Sicherungen'],['#ps-config','Einstellungen']].map(([href,name])=>{const a=E('a',name);a.setAttribute('href',href);return a;});links.at(-1).setAttribute('aria-current','page');
 const location={origin:'https://fixture.invalid',pathname:'/existing/',href:'https://fixture.invalid/existing/#ps-config'};
 const history={state:{existing:'unchanged'},pushState(state,title,url){this.state=state;pushes.push([state,url])},back(){events.push('back')}};
 const main={classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)},append:n=>mainChildren.push(n)},sidebar={querySelectorAll:()=>links};
 const stub=()=>{},listeners=()=>({addEventListener(){},removeEventListener(){}});
 const owner={actor:'owner',doc:{},socket:{},frame:{},conn:listeners(),parent:listeners(),parentDoc:listeners()},pick={anchor:'binary_sensor.fixture',room:null};let currentOwner=owner;
 const retirements=[];
 const env={E,B,location,history,main,sidebar,document:{body:E('body'),...listeners()},window:listeners(),localUtilities:true,ingressNative:direct,appStockAttempt:null,appStockSettingsReturn:direct?owner:null,appStockStarted:direct,appStockDenied:false,borrowedSettingsReturn:direct?null:owner,nativeBase:location.origin+location.pathname,nativePanel:borrowed?{navigationLocation:()=>pick}:null,nativeFacade:borrowed?{connection:{connected:true},panelContract:{mode:'native',borrowedOriginalOnly:true}}:null,view:borrowed?'native-zones':'config',nativeRoutes:{'native-zones':'zones'},borrowedReadRoutes:new Set(['native-zones','native-brain','native-styx']),borrowedHost:()=>currentOwner,directStockHost:()=>currentOwner,borrowedAttempted:true,authReturnLocation:(_route,p)=>p,nativeLocation:()=>pick,nativeConnecting:null,cancelNativeRecovery:stub,clearStockView:stub,retireDirectOriginal:stub,retireBorrowedFacade:(...args)=>retirements.push(args),updateSwaggerHandoff:stub,updateMaintenanceAttestation:stub,closeChatLocalStyx:stub,returnFromChatLocalStyx:()=>false,syncNativeRender:stub,openNativeView:(route,location)=>events.push(['reopen',route,location]),openNativeSwagger:stub,navigate:stub,dirty:()=>false,URL};
 if(direct){
  // This fixture now exercises the exact existing direct Updates marker
  // as well as the earlier navigation-only witness; the legacy utility
  // tests keep their original inert DOM.
  const doc=env.document,physical=node=>{
   node.ownerDocument=doc;
   const append=node.append?.bind(node);node.append=(...children)=>{append?.(...children);for(const child of children)child.parentNode=node;};
   node.contains=target=>node===target||node.children?.some(child=>child.contains?.(target))===true;
   return node;
  };
  physical(doc.body);doc.body.parentNode=doc;
  main.ownerDocument=doc;main.parentNode=doc.body;main.isConnected=true;
  main.contains=target=>main===target||mainChildren.some(child=>child.contains?.(target));
  main.append=node=>{node.parentNode=main;mainChildren.push(node);};
  env.E=(...args)=>physical(E(...args));env.B=(text,handler)=>Object.assign(env.E('button',text),{handler});
  env.window.MutationObserver=class{observe(){}disconnect(){}takeRecords(){return [];}};
 }
 const f=new Function(...Object.keys(env),'let appUtility=null,appRulesChooser=null;const oldRetire=retireBorrowedFacade;retireBorrowedFacade=(...args)=>{oldRetire(...args);nativeFacade=null;nativePanel=null;};'+code+';return {open:openAppUtility,close:closeAppUtility,back:returnFromAppUtility,current:()=>appUtility,attempted:()=>borrowedAttempted,setView:v=>view=v};')(...Object.values(env));
 return {env,f,events,pushes,links,location,history,classes,mainChildren,pick,retirements,owner,replaceOwner:()=>{currentOwner={...owner,socket:{}};}};
}
for(const [section,label,href] of [['#maintenance-updates','Diagnose · Version und Update','maintenance#maintenance-updates'],['#maintenance-backups','Diagnose · Sicherungen','maintenance#maintenance-backups'],['','Diagnose','maintenance'],['#unrecognized','Diagnose','maintenance']]){
 test('actual embedded maintenance '+(section||'generic')+' exact outer/iframe title and previous return',()=>{
  const x=fixture(),opener=x.links.find(a=>a.getAttribute('href')===href);assert(x.f.open('maintenance',opener,{section}));
  const current=x.f.current(),recognized=section==='#maintenance-updates'||section==='#maintenance-backups';
  assert.equal(current.maintenanceOwnerBasis?.actor,section==='#maintenance-updates'?'owner':undefined);
  // Test actual heading, region and iframe together, same existing section/path.
  assert.deepEqual([current.label.tag,current.label.textContent,current.dialog.getAttribute('aria-label'),current.frame.title],['h2',label,label,label]);
  assert.equal(current.frame.src,new URL(href,x.location.origin+x.location.pathname).href);
  assert.deepEqual(x.pushes,[[{existing:'unchanged',psAppUtility:'maintenance',...(recognized?{psAppUtilitySection:section}:{})},x.location.href]]);
  assert(x.classes.has('ps-maintenance-in-flow'));assert.equal(x.mainChildren.length,1);assert.equal(x.links.filter(a=>a.getAttribute('aria-current')==='page')[0],opener);
  x.f.back();assert.equal(x.events.at(-1),'back');x.f.close();assert.equal(x.f.current(),null);assert(!x.classes.has('ps-maintenance-in-flow'));assert.equal(x.links.at(-1).getAttribute('aria-current'),'page');assert.equal(x.events.at(-1),'a:'+opener.textContent);
 });
}
test('ordinary Wiki route retains independent title and identical navigation contract',()=>{
 const x=fixture();assert(x.f.open('dokumentation',x.links[0],{section:'#aenderungsverlauf'}));const c=x.f.current();assert.deepEqual([c.label.textContent,c.dialog.getAttribute('aria-label'),c.frame.title],['Dokumentation','Dokumentation','Dokumentation']);assert.equal(c.frame.src,'https://fixture.invalid/existing/dokumentation#aenderungsverlauf');assert(!x.classes.has('ps-maintenance-in-flow'));
});

test('owning diagnosis same-document deliberate Back restores exact prior location via fresh same owner only',()=>{const x=fixture({borrowed:true});assert(x.f.open('maintenance',x.links[0]));assert.equal(x.events.filter(v=>Array.isArray(v)).length,0);x.f.close();assert.deepEqual(x.events.filter(v=>Array.isArray(v)),[['reopen','native-zones',x.pick]]);assert.equal(x.f.attempted(),false);assert.equal(x.f.current(),null);});
test('owning diagnosis Back with changed socket or route, and switching utility, never revives prior scope',()=>{for(const scenario of ['socket','route','switching']){const x=fixture({borrowed:true});assert(x.f.open('maintenance',x.links[0]));if(scenario==='socket')x.replaceOwner();if(scenario==='route')x.f.setView('native-brain');x.f.close({switching:scenario==='switching'});assert.equal(x.events.filter(v=>Array.isArray(v)).length,0);assert.equal(x.f.attempted(),true);}});
test('same-owner successive maintenance sections retain one safe return, no reentry until final Close',()=>{const x=fixture({borrowed:true});assert(x.f.open('maintenance',x.links[0]));assert(x.f.open('maintenance',x.links[1],{section:'#maintenance-updates'}));assert.equal(x.events.filter(v=>Array.isArray(v)).length,0);x.f.close();assert.deepEqual(x.events.filter(v=>Array.isArray(v)),[['reopen','native-zones',x.pick]]);});

function zoneMenu(width,overviewOnly=false,actualPanel=false){
 const {env,pushes,events,classes,links,history,location}=fixture();
 const extract=(from,to)=>{const i=src.indexOf(from),j=src.indexOf(to,i);assert(i>=0&&j>i,from);return src.slice(i,j);};
 const {E:plain,B:plainButton,sidebar}=env,keys={},visits=[],a='binary_sensor.first',b='binary_sensor.second';
 // Current single physical menu control. Reparent and focus loss reflect
 // the real DOM, including the same node serving as the utility opener.
 const controls=[];
 const physical=node=>{
  const originalFocus=node.focus,classes=new Set();let hidden=!!node.hidden;
  node.children??=[];node.parentElement??=null;
  node.classList={toggle(key,yes){if(yes)classes.add(key);else classes.delete(key);},contains:key=>classes.has(key)};
  node.contains=child=>child===node||node.children.some(item=>item.contains?.(child));
  const move=(child,first)=>{
   if(child.parentElement){child.parentElement.children=child.parentElement.children.filter(item=>item!==child);if(child.contains?.(env.document.activeElement))env.document.activeElement=env.document.body;}
   child.parentElement=node;if(first)node.children.unshift(child);else node.children.push(child);
  };
  node.prepend=child=>move(child,true);node.append=(...children)=>children.forEach(child=>move(child,false));
  Object.defineProperty(node,'hidden',{get:()=>hidden,set(value){hidden=!!value;if(hidden&&node.contains(env.document.activeElement))env.document.activeElement=env.document.body;}});
  node.focus=()=>{for(let p=node;p;p=p.parentElement)assert(!p.hidden,'cannot focus hidden control');env.document.activeElement=node;originalFocus?.call(node);};
  return node;
 };
 const E=(...args)=>physical(plain(...args));env.E=E;
 env.B=(text,handler)=>{const node=physical(plainButton(text,handler));if(text==='Menü öffnen'||text==='Menü schließen')controls.push(node);return node;};
 physical(sidebar);const topbar=E('header');env.topbar=topbar;
 env.document.body=physical(env.document.body);env.document.activeElement=env.document.body;
 env.document.body.append(sidebar,topbar);
 const items=[a,b].map(zoneAnchor=>Object.assign(E('button'),{dataset:{zoneAnchor}}));
 const overview=E('a','Zonenübersicht');overview.hash='#ps-native-zones';links.at(-1).removeAttribute('aria-current');links.push(overview);
 const zone=overviewOnly?{anchor:null,room:null}:{anchor:a,room:'office'},initial=overviewOnly?null:{psNativeZone:zone};
 let selected=zone,blocked=false;
 location.hash=overview.hash;location.href=env.nativeBase+location.hash;history.state=initial;
 const listen=(kind,fn)=>{keys[kind]=fn;};sidebar.addEventListener=listen;
 const nativePanel={isConnected:true,workspaceLocation:()=>selected,selectWorkspaceLocation:id=>visits.push(['direct',id])};
 Object.assign(env,{nativePanel,nativeFacade:{connection:{connected:true},panelContract:{mode:'native'}},
  view:'native-zones',ingressNative:true,canonical:true,smallScreen:{matches:width===320},window:{addEventListener:listen},
  dirty:()=>blocked,say:()=>{},zoneNavOverview:overview,zoneNavList:{querySelectorAll:()=>items},zoneNavRows:new Set([a,b]),
  zoneEditorMenuLink:null,stockView:null,borrowedSettingsReturn:null,appStockSettingsReturn:null,appStockStarted:false,appStockDenied:false,borrowedPending:false,context:{},setup:{},docs:{},cockpit:{},connectionSection:null,
  title:E('h2'),subtitle:E('p'),nativeHost:{hidden:false,contains:n=>n===nativePanel},updateSceneEditorHandoff(){},route:hash=>hash.slice(4),
  openNativeView(route,pick){visits.push([route,pick]);selected=pick;}});
 nativePanel.ha=env.nativeFacade;env.zoneNavFacade=env.nativeFacade;
 if(actualPanel){
  const zoneSource=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/web/app-panel/zone-v27.js'),'utf8');
  const actual=(from,to)=>{const a=zoneSource.indexOf(from),b=zoneSource.indexOf(to,a);assert(a>=0&&b>a);return new Function('return function '+zoneSource.slice(a+2,b))();};
  const selectPhysical=actual('  selectWorkspaceLocation(','  mountWorkspaceLocationNav('),openPhysical=actual('  openView(','  mountNativeEditorHabitusDraft(');
  // Only render-entry boundary inert. Exact real select/openView methods
  // must not be invoked at all on a retired panel.
  Object.assign(nativePanel,{anchor:selected.anchor,room:selected.room,nativeView:null,embedded:false,rememberNativeZoneHistory(){},dispatchEvent(){},
    showWorkspace(){selected={anchor:this.anchor,room:this.room};visits.push(this.__boundary==='direct'?['direct',this.anchor]:['native-zones',selected]);},
    selectWorkspaceLocation(id){this.__boundary='direct';return selectPhysical.call(this,id);}});
  env.openNativeView=(route,pick)=>{nativePanel.__boundary='navigate';return openPhysical.call(nativePanel,'zones',pick);};
 }
 delete env.navigate;delete env.nativeLocation;
 const run=new Function(...Object.keys(env),'let appUtility=null,appRulesChooser=null;'+code+
  extract(' function markNativeZoneSidebar(',' function updateNativeZoneSidebar(')+
  extract(' function jumpNativeSidebarZone(',' let connectionStatusNode')+
  extract(' const zoneHistory=',' // Navigation only: restored data')+
  extract(" const toggle=B('Menü öffnen'"," sidebar.append(nav)")+
  extract("  sidebar.addEventListener('keydown'","  window.addEventListener('pageshow'")+
  extract(' function markNativeRoute(',' function route(hash)')+
  extract(" window.addEventListener('popstate',event=>{"," window.addEventListener('hashchange'")+
  'markNativeZoneSidebar();setMenu(!smallScreen.matches);return {open:(route,section)=>openAppUtility(route,toggle,{section}),jump:id=>jumpNativeSidebarZone(nativeFacade,id,[...zoneNavList.querySelectorAll("button")].find(item=>item.dataset.zoneAnchor===id)),mark:markNativeZoneSidebar,menu:setMenu,toggle,seedChooser:value=>{appRulesChooser=value;},chooser:()=>appRulesChooser};');
 const api=run(...Object.values(env));
 const menuState=open=>{
  assert.equal(controls.length,1,'one physical current menu control');assert.equal(controls[0],api.toggle);
  assert.equal(api.toggle.parentElement,open?sidebar:topbar);assert.equal((open?sidebar:topbar).children[0],api.toggle);
  assert.equal((open?topbar:sidebar).children.includes(api.toggle),false,'not a duplicate control');
  assert.equal(api.toggle.getAttribute('aria-expanded'),String(open));assert.equal(api.toggle.classList.contains('ps-menu-close'),open);
  assert.equal(api.toggle.textContent,open?'Menü schließen':'Menü öffnen');assert.equal(sidebar.hidden,!open);
  assert.equal(env.document.body.classList.contains('ps-sidebar-collapsed'),!open);return api.toggle;
 };
 menuState(width!==320);
 return {...api,a,b,initial,env,pushes,events,visits,sidebar,classes,keys,menuState,block:v=>blocked=v,
  pop(state){history.state=state;keys.popstate({state});},
  active:()=>[...links,...items].filter(n=>n.getAttribute('aria-current')).map(n=>n.dataset.zoneAnchor||n.textContent)};
}
test('only in-flow maintenance suspends the active zone, including later roster refreshes',()=>{
 const x=zoneMenu(320);assert.deepEqual(x.active(),[x.a]);
 x.open('maintenance','#maintenance-updates');assert.deepEqual(x.active(),['Version und Update']);
 x.mark();assert.deepEqual(x.active(),['Version und Update']);
 x.pop(x.initial);assert.deepEqual(x.active(),[x.a]);assert.deepEqual(x.visits,[]);
 x.open('dokumentation');x.mark();assert.deepEqual(x.active(),[x.a]);
});
for(const width of [320,1280])test('diagnostics to another sidebar zone and Back '+width,()=>{
 const x=zoneMenu(width),target={anchor:x.b,room:null};
 const opener=x.menuState(width!==320),chooser={};
 x.seedChooser(chooser);x.open('maintenance');assert.equal(x.chooser(),null,'existing utility invalidates chooser');
 x.menu(true);assert.equal(x.menuState(true),opener);x.block(true);x.jump(x.b);
 assert.deepEqual(x.visits,[]);assert.equal(x.pushes.length,1);assert(!x.sidebar.hidden);
 x.block(false);x.keys.keydown({key:'Escape',preventDefault(){}});assert.equal(x.events.at(-1),'button:Menü öffnen');
 assert.equal(x.menuState(false),opener);assert.equal(x.env.document.activeElement,opener);
 x.menu(true);assert.equal(x.menuState(true),opener);x.jump(x.b);
 assert(!x.classes.has('ps-maintenance-in-flow'));assert.equal(x.events.at(-1),'h2:Habituszonen');assert.deepEqual(x.active(),[x.b]);assert.equal(x.sidebar.hidden,width===320);
 assert.equal(x.menuState(width!==320),opener);assert.equal(x.env.document.activeElement,x.env.title);
 assert.deepEqual(x.visits,[['native-zones',target]]);assert.equal(x.pushes.length,2);
 assert.deepEqual(x.pushes[1],[{psNativeZone:target},'#ps-native-zones']);
 x.seedChooser(chooser);x.pop(x.pushes[0][0]);assert.equal(x.chooser(),null);assert.deepEqual(x.active(),['Diagnose']);assert.equal(x.visits.length,1);
 x.pop(x.initial);assert.deepEqual(x.active(),[x.a]);assert.equal(x.events.at(-1),width===320?'button:Menü öffnen':'button:Menü schließen');
 assert.equal(x.menuState(width!==320),opener);assert.equal(x.env.document.activeElement,opener);
 assert.deepEqual(x.visits,[['native-zones',target],['native-zones',x.initial.psNativeZone]]);assert.equal(x.pushes.length,2);
 x.pop(x.pushes[0][0]);x.pop(x.pushes[1][0]);assert.deepEqual(x.active(),[x.b]);
 assert.equal(x.visits.length,3);assert.equal(x.pushes.length,2);
 x.jump(x.a);assert.deepEqual(x.visits.at(-1),['direct',x.a]);
});
test('return to the original overview after a direct jump from Diagnose',()=>{
 const x=zoneMenu(320,true);x.open('maintenance');x.mark();assert.deepEqual(x.active(),['Diagnose']);
 x.jump(x.b);x.pop(x.pushes[0][0]);x.pop(x.initial);
 assert.deepEqual(x.active(),['Zonenübersicht']);assert.equal(x.visits.length,2);assert.equal(x.pushes.length,2);
});
test('leaving diagnostics cannot resume a stale or blocked panel',()=>{
 for(const block of [x=>x.block(true),x=>x.env.nativeFacade.connection.connected=false,x=>x.env.nativePanel.ha={}]){
  const x=zoneMenu(320);x.open('maintenance');block(x);
  x.pop({psNativeZone:{anchor:x.b,room:null}});assert.deepEqual(x.visits,[]);assert.equal(x.pushes.length,1);
 }
});

// Source regression: the retained panel can become offline while the outer
// facade still reports connected. No navigation, history, focus or menu
// change may escape the in-flow utility in this state.
for(const [loss,mutate] of [
 ['offline',x=>{x.env.nativePanel.offline=true;}],
 ['foreign facade',x=>{x.env.nativePanel.ha={};}],
 ['hidden host',x=>{x.env.nativeHost.hidden=true;}],
 ['moved panel',x=>{x.env.nativeHost.contains=()=>false;}],
 ['borrowed contract',x=>{x.env.nativeFacade.panelContract.borrowedOriginalOnly=true;}],
 ['non-native contract',x=>{x.env.nativeFacade.panelContract.mode='stock';}]
])test('retired Native panel cannot leave Diagnose through new in-flow jump: '+loss,()=>{
 const x=zoneMenu(320,false,true);x.open('maintenance');x.menu(true);mutate(x);
 const before=x.events.slice();x.jump(x.b);
 assert.deepEqual(x.visits,[]);assert.equal(x.pushes.length,1);assert(x.classes.has('ps-maintenance-in-flow'));
 assert.deepEqual(x.active(),['Diagnose']);assert.deepEqual(x.events,before);x.menuState(true);
});
test('same retained exact active Native panel still performs one real zone render entry',()=>{
 const x=zoneMenu(1280,false,true);x.open('maintenance');x.menu(true);x.jump(x.b);
 assert.deepEqual(x.visits,[['native-zones',{anchor:x.b,room:null}]]);assert.equal(x.pushes.length,2);
 assert.deepEqual(x.active(),[x.b]);assert(!x.classes.has('ps-maintenance-in-flow'));x.menuState(true);
});

test('direct Settings Update detour carries only the exact direct navigation witness, never old native Store basis',()=>{
 const x=fixture({direct:true}),opener=x.links[1];assert(x.f.open('maintenance',opener,{section:'#maintenance-updates'}));
 assert.equal(x.f.current().maintenanceOwnerBasis,null);assert.equal(x.retirements.length,1);assert.deepEqual(x.retirements[0],[null,x.owner]);
 assert.equal(typeof x.f.current().directSettingsCleanup,'function');
 const frame=x.f.current().frame,child=new EventTarget();Object.assign(child,{URL:frame.src,hidden:false,visibilityState:'visible',defaultView:new EventTarget()});child.defaultView.frameElement=frame;
 frame.contentDocument=child;frame.contentWindow=child.defaultView;
 assert(Object.hasOwn(frame,'psDirectUpdatesCurrent'));assert.equal(frame.psDirectUpdatesCurrent(child),true);
 x.f.close();assert.equal(x.f.current(),null);assert.equal(frame.psDirectUpdatesCurrent(child),false);
});
