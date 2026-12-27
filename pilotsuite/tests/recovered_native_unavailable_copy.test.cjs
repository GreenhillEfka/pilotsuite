'use strict';
// Exact blocked App route and existing utility delegate, inert DOM only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{test}=require('node:test');
const raw=fs.readFileSync(path.resolve(__dirname,'../../pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const clip=(first,last,start=0)=>{const a=raw.indexOf(first,start),b=raw.indexOf(last,a);assert(a>=start&&b>a);return raw.slice(a,b);};
// The old Native-only blocked body remains useful historical regression
// coverage. Current canonical Ingress dispatches to the direct App first;
// do not substitute the historical body for that current entry point.
const entry=clip(' async function openNativeView(', '  if(!nativeFacade&&!nativeConnecting&&borrowedAppFrame()');
const directDispatch='  if(ingressNative)return openAppDirectStockView(next,locationHint);\n';
assert.equal(entry.split(directDispatch).length,2);
const [legacySignature,legacyBody]=entry.split(directDispatch);
const blocked=legacySignature+legacyBody;
const directCompatibility=clip(' const directStockCoreVersion=', ' const borrowedReadRoutes=');
const compatibilityCopy='Derzeit zugelassene direkte Kombination: Home Assistant Core 2026.12.3 · Supervisor 2026.12.4. Vollständige HAOS-/Ingress-Abnahme noch offen. Andere Versionen erst nach Kompatibilitätsprüfung; die Versionsangabe allein bestätigt keine Sitzung.';
const direct=clip(' function appStockUnavailable(', ' async function showStockView(');
const delegation=clip(" document.addEventListener('click',event=>{", " function keepRuleHistoryDraft()");
const unconfirmed='Die native PilotSuite-Anbindung für diese Ansicht ist derzeit nicht bestätigt. Ob die Home-Assistant-Sitzung oder die Integration die Ursache ist, lässt sich hier nicht feststellen.';
const connected='Beim Aufruf war die Home-Assistant-Sitzung bestätigt. Diese Funktion ist über diese Anbindung hier nicht verfügbar.';
const descendants=node=>[node,...node.children.flatMap(descendants)];
function fixture({target='native-brain',directAppOverview=false,borrowedNativeConfirmed=false,borrowedNativeGuardExpected=false,facade=null,localUtilities=true,borrowedAttempted=true,frame=true}={}){
 const E=(tag,text='',classes='')=>({tag,textContent:text,className:classes,children:[],dataset:{},attrs:{},hidden:false,isConnected:true,parentElement:null,
  append(...children){for(const c of children){c.parentElement=this;this.children.push(c);}},replaceChildren(...children){this.children=[];this.append(...children);},
  setAttribute(k,v){this.attrs[k]=v;},getAttribute(k){return k==='href'?this.href??null:this.attrs[k]??null;},closest(s){return s==='.ps-settings-intro'&&this.insideConfig?this:null;}});
 const A=(text,target)=>Object.assign(E('a',text),{href:'#ps-'+target});
 const link=(text,href)=>Object.assign(E('a',text),{href});
 const host=E('section'),audit={retire:0,otherwise:0};
 const init=new Function('E','A','link','nativeHost','audit','localUtilities','input','let nativeFacade=input.facade,nativeConnecting=null,nativeOpenSerial=0,appRulesChooser=null;'+
  'const stockView=null,view=input.target,ingressNative=true,borrowedReadRoutes=new Set(["native-zones","native-brain"]),borrowedAppFrame=()=>input.frame;'+
  'const nativeLocation=()=>null,retireBorrowedFacade=()=>{audit.retire++;nativeFacade=null;};const {directAppOverview,borrowedNativeConfirmed,borrowedNativeGuardExpected,borrowedAttempted}=input;'+
  blocked+'audit.otherwise++;}\nreturn openNativeView');
 const open=init(E,A,link,host,audit,localUtilities,{target,directAppOverview,borrowedNativeConfirmed,borrowedNativeGuardExpected,facade,borrowedAttempted,frame});
 return {host,audit,E,A,link,async open(){await open(target);},links(){return descendants(host).filter(n=>n.tag==='a');},notes(){return descendants(host).filter(n=>n.attrs.role==='status');}};
}
test('exact unconfirmed fallback keeps cause unknown, no new auth, preserves original zone return',async()=>{
 for(const [options,zone] of [
  [{},'#ps-native-zones'],[{directAppOverview:true},'#ps-cockpit'],
  [{directAppOverview:true,borrowedNativeConfirmed:true},'#ps-native-zones'],
  [{directAppOverview:true,borrowedNativeGuardExpected:true},'#ps-native-zones'],
  [{localUtilities:false},'#ps-native-zones'],
 ]){
  const f=fixture(options);await f.open();assert.deepEqual(f.audit,{retire:0,otherwise:0});
  assert.equal(f.notes().length,1);assert.equal(f.notes()[0].textContent,unconfirmed);
  assert.equal(f.notes()[0].dataset.psNativeUnavailable,'');
  assert.equal(descendants(f.host).filter(n=>n.tag==='button').length,0);
  assert.deepEqual(f.links().map(n=>[n.textContent,n.href]),[['Zu den Habitus-Zonen',zone],['PilotSuite & Verbindung','#ps-config'],
   ...(options.localUtilities===false?[]:[['Version und Update','maintenance#maintenance-updates']])]);
 }
});
test('confirmed borrowed session but unsupported route is different; disconnected session cannot inherit connected text',async()=>{
 const live={panelContract:{borrowedOriginalOnly:true},connection:{connected:true}};
 const f=fixture({target:'native-editor',facade:live});await f.open();assert.equal(f.notes()[0].textContent,connected);assert.equal(f.audit.retire,0);
 const stale=fixture({target:'native-editor',facade:{...live,connection:{connected:false}}});await stale.open();assert.equal(stale.notes()[0].textContent,unconfirmed);assert.equal(stale.audit.retire,1);
 const allowed=fixture({target:'native-brain',facade:live});await allowed.open();assert.equal(allowed.audit.otherwise,1);assert.equal(allowed.notes().length,0);
});
function dispatchFallback(f,a,{dirty=false,hidden=false,view='native-brain',localUtilities=true,sidebar=false,serial=1,modified=false,trusted=false}={}){
  f.host.hidden=hidden;const audit={prevent:0,stop:0,utility:[],menu:0,notice:[],navigation:[],history:[]};
  let handler=null;const document={addEventListener(type,fn){assert.equal(type,'click');handler=fn;}};
  const event={target:{closest:q=>q==='a'?a:null},currentTarget:document,isTrusted:trusted,ctrlKey:modified,preventDefault(){audit.prevent++;},stopImmediatePropagation(){audit.stop++;}};
  const run=new Function('document','sidebar','nav','view','nativeHost','settingsMaintenanceLinks','appUtilityRoutes','localUtilities','dirty','say','smallScreen','setMenu','openAppUtility','toggle','nativeRoutes','nativeOpenSerial',
   'route','navigate','zoneNavOverview','connectionZonesLink','location','history','nativePanel','nativeFacade','operatorPreview','readBrief',delegation);
  run(document,{contains:()=>sidebar},{contains:()=>false},view,f.host,new Map([['maintenance#maintenance-updates','#maintenance-updates']]),{maintenance:'Diagnose'},localUtilities,()=>dirty,t=>audit.notice.push(t),{matches:false},()=>audit.menu++,(...args)=>audit.utility.push(args),{}, {'native-brain':'brain','native-editor':'editor','native-zones':'zones'},serial,
   hash=>String(hash??a.href).slice(4),next=>{audit.navigation.push(next);return true;},null,null,{hash:'#ps-'+view},{pushState(...args){audit.history.push(args);},replaceState(...args){audit.history.push(args);}},null,null,false,()=>{throw Error('unexpected brief');});
  assert.equal(typeof handler,'function');handler(event);return audit;
 }
test('only exact current fallback Version und Update anchor uses existing local utility handler with same opener and dirty guard',async()=>{
 const f=fixture();await f.open();const update=f.links().find(n=>n.textContent==='Version und Update'),setting=f.links().find(n=>n.textContent==='PilotSuite & Verbindung');
 assert(update&&setting);const actions=update.parentElement;
 assert.equal(actions.parentElement,f.host);assert.equal(actions.dataset.psNativeUnavailableActions,'native-brain');assert.equal(actions.dataset.psNativeUnavailableSerial,'1');assert.equal(update.dataset.psNativeUnavailableUpdate,'true');
 const click=(a,opts)=>dispatchFallback(f,a,opts);
 const current=click(update);assert.deepEqual(current.utility,[['maintenance',update,{section:'#maintenance-updates',directMenuIntent:false}]]);assert.equal(current.prevent,1);assert.equal(current.stop,1);assert.equal(current.menu,0);
 // Even a trusted fallback click is not an explicit sidebar owner/return grant.
 assert.deepEqual(click(update,{trusted:true}).utility,[['maintenance',update,{section:'#maintenance-updates',directMenuIntent:false}]]);
 const unsaved=click(update,{dirty:true});assert.equal(unsaved.utility.length,0);assert.equal(unsaved.notice.length,1);assert.equal(unsaved.prevent,1);
 const foreign={...update,parentElement:null};const retired={...update,isConnected:false};const wrongHref={...update,href:'maintenance#maintenance-backups'};
 for(const [a,opts] of [[foreign,{}],[retired,{}],[wrongHref,{}],[update,{hidden:true}],[update,{view:'config'}],[update,{view:'native-zones'}],[update,{view:'native-editor'}],[update,{serial:2}],[update,{localUtilities:false}],[update,{modified:true}]]){
  const denied=click(a,opts);assert.equal(denied.utility.length,0);assert.equal(denied.prevent,1);assert.equal(denied.stop,1);assert.equal(denied.menu,0);
 }
 const configRoute=click(setting);assert.equal(configRoute.utility.length,0);assert.deepEqual(configRoute.navigation,['config']);
 f.host.hidden=false;
 const config=Object.assign(f.link('Version und Update','maintenance#maintenance-updates'),{insideConfig:true});
 assert.deepEqual(click(config,{view:'config',trusted:true}).utility,[['maintenance',config,{section:'#maintenance-updates',directMenuIntent:false}]]);
 const sidebarUpdate=f.link('Version und Update','maintenance#maintenance-updates');
 assert.deepEqual(click(sidebarUpdate,{sidebar:true}).utility,[['maintenance',sidebarUpdate,{section:'#maintenance-updates',directMenuIntent:false}]]);
 assert.deepEqual(click(sidebarUpdate,{sidebar:true,trusted:true}).utility,[['maintenance',sidebarUpdate,{section:'#maintenance-updates',directMenuIntent:true,directUpdatesIntent:true}]]);
});
test('whole document callback rejects exact marked update anchor changed to a generic hash before navigation',async()=>{
 const f=fixture();await f.open();const update=f.links().find(n=>n.textContent==='Version und Update');
 update.href='#ps-config';update.hash='#ps-config';const denied=dispatchFallback(f,update);
 assert.equal(denied.prevent,1);assert.equal(denied.stop,1);assert.deepEqual(denied.navigation,[],'marked hash must never enter generic route');assert.deepEqual(denied.history,[]);assert.deepEqual(denied.utility,[]);
});
test('whole document callback denies a copied marked anchor even under the same current fallback parent',async()=>{
 const f=fixture();await f.open();const update=f.links().find(n=>n.textContent==='Version und Update'),actions=update.parentElement;
 const copied={...update,parentElement:actions};const denied=dispatchFallback(f,copied);
 assert.equal(denied.prevent,1);assert.equal(denied.stop,1);assert.deepEqual(denied.utility,[],'foreign marked anchor cannot become utility opener');assert.deepEqual(denied.navigation,[]);
 assert.deepEqual(dispatchFallback(f,update).utility,[['maintenance',update,{section:'#maintenance-updates',directMenuIntent:false}]]);
});


// Current canonical direct entry, exact real methods above. The only inert
// boundary is the owner attempt, which fails (no HA query/auth or facade).
// Retain the historical Native fallback assertions as a separate unit.
test('current Ingress direct unavailable uses neutral same-App retry, not historical Native fallback',async()=>{
 const audit={attempts:0,legacy:0},target='native-brain',doc={hidden:false};
 const E=(tag,text='')=>({tag,textContent:text,attrs:{},children:[],isConnected:true,hidden:false,
  setAttribute(k,v){this.attrs[k]=v;},append(...nodes){this.children.push(...nodes);},
  replaceChildren(...nodes){for(const node of this.children)node.isConnected=false;this.children=nodes;},
  contains(node){return this.children.includes(node);}});
 const B=(text,invoke)=>Object.assign(E('button',text),{invoke});
 const A=(text,destination)=>Object.assign(E('a',text),{href:'#ps-'+destination});
 const host=E('section'),forbidden=()=>assert.fail('unexpected legacy/auth or successful owner read');
 // Direct attempt denial is provided only at the actual owner-admission
 // boundary. All rendered notes, retry guards and direct dispatch are real.
 const env={E,B,A,nativeHost:host,document:doc,audit,view:target,ingressNative:true,nativeRoutes:{'native-brain':'brain'},
  nativeFacade:null,nativePanel:null,appUtility:null,nativeOpenSerial:0,appRulesChooser:null,
  stockView:null,nativeLocation:()=>null,loadDirectStockInventory:forbidden,
  ownDirectStockHost:async()=>{audit.attempts++;return null;},
  clearNativeZoneSidebar(){},updateConnectionSettings(){},borrowedAppFrame:forbidden};
 // The exact clear and retire method boundaries are independent of Native.
 const clear=clip(' function clearStockView(', ' let zoneNav,');
 const retire=clip(' function retireAppStockOwner(', '\n async function nativeAvailability(');
 // Read the exact owner state and its local helpers, not a second hand
 // initialized fixture state that could omit newly introduced custody.
 const state=clip(' let appStockAttempt=', '\n function loadDirectStockInventory(');
 const run=new Function(...Object.keys(env),directCompatibility+state+'\nappStockDenied=true;\n'+clear+retire+direct+entry+'audit.legacy++;}\nreturn {open:openNativeView,setView:v=>view=v,serial:()=>nativeOpenSerial};')(...Object.values(env));
 const note=()=>host.children.find(n=>n.attrs.role==='status');
 const button=()=>host.children.find(n=>n.tag==='button');
 const config=()=>host.children.find(n=>n.tag==='a');
 const assertCompatibility=()=>{
  assert.deepEqual(host.children.map(n=>n.tag),['p','p','button','a']);
  assert.equal(host.children[1].textContent,compatibilityCopy);
  assert.equal(host.children.filter(n=>n.attrs.role==='status').length,1);
  assert.equal(host.children[1].attrs.role,undefined);
 };
 await run.open(target);assert.equal(audit.attempts,0);assert.equal(audit.legacy,0);
 assert.equal(note().textContent,'Die bestehende Home-Assistant-Sitzung oder der aktuelle Zonenbestand konnte nicht bestätigt werden. Es wird keine zweite Anmeldung geöffnet.');
 assert.equal(button().textContent,'Bestehende HA-Sitzung erneut prüfen');
 assert.deepEqual([config().textContent,config().href],['PilotSuite & Verbindung','#ps-config']);
 assertCompatibility();assert.equal(host.children.length,4);assert.equal(host.psNativeUnavailableUpdateLink,null);
 let prior=button(),serial=run.serial();
 host.hidden=true;prior.invoke();host.hidden=false;doc.hidden=true;prior.invoke();doc.hidden=false;
 run.setView('native-zones');prior.invoke();run.setView(target);
 assert.equal(audit.attempts,0);assert.equal(run.serial(),serial);
 await run.open(target);assert.equal(prior.isConnected,false);prior.invoke();assert.equal(audit.attempts,0);
 const fresh=button();fresh.invoke();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(audit.attempts,1);assert.equal(audit.legacy,0);
 assert.equal(note().textContent,'Die bestehende Home-Assistant-Sitzung oder der aktuelle Zonenbestand konnte nicht bestätigt werden. Es wird keine zweite Anmeldung geöffnet.');
 assertCompatibility();assert.equal(host.psNativeUnavailableUpdateLink,null);
 fresh.invoke();assert.equal(audit.attempts,1);
});
