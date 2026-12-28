'use strict';
// Ingress has one direct owner. Exercise the actual route, selection completion,
// stock attestation and History handlers with only local DOM and transport.
const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const M=require('../pilotsuite/pilotsuite/web/workspace-model.js');
const inventory=import('data:text/javascript;base64,'+fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/stock-habitus-inventory.js')).toString('base64'));
const app=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/app.js'),'utf8');
const part=(from,to='\n',source=src)=>{const a=source.indexOf(from),b=source.indexOf(to,a+from.length);assert(a>=0&&b>a,from);return source.slice(a,b);};
const startup=part(' const returningFromBrain=', ' if(returningFromBrain)requestAnimationFrame');
const legacyLoad=part('const directStockMain =','\n',app)+'\n'+part('async function load({background','async function refresh(',app);
const product=[
 part(' const dirty='),part(' const productEvidence=',' const nativeRoutes='),part(' const nativeRoutes='),part(' const nativeBase='),
 part(' function clearStockView(',' function loadNativeZoneSidebar('),part(' const exactZone='),
 part(' const zoneHistory=',' // Navigation only: restored data'),
 part(' const borrowedSlug=',' async function nativeAvailability('),
 part(' function appStockUnavailable(',' const topbar='),
 part(' function markNativeRoute('," for(const id of ['zone-new'"),part(' const oldSelection=renderSelection;'),
 'loadDirectStockInventory=()=>inventory;'
].join('\n');
const turn=()=>new Promise(resolve=>setImmediate(resolve)),zones='#ps-native-zones',settings='#ps-config';
function context(initial=settings){
 const origin='https://ha.example.invalid',pathname='/api/hassio_ingress/fixture/',slug='0d79c5e8_pilotsuite';
 const location={origin,pathname,hash:initial},entries=[{hash:initial,state:null}],writes=[],wire=[],requests=[],watches=[],notices=[];
 let cursor=0;
 const set=(state,hash,push)=>{writes.push([push?'push':'replace',hash]);if(push)entries.splice(++cursor);entries[cursor]={hash,state};location.hash=hash;};
 const history={get state(){return entries[cursor].state;},pushState:(s,_,h)=>set(s,h,true),replaceState:(s,_,h)=>set(s,h,false)};
 const window=new EventTarget(),document=new EventTarget(),parent=new EventTarget(),connection=new EventTarget();
 window.location=location;document.body={dataset:{}};document.querySelector=q=>q==='.topbar a[href="belege"]'?{}:null;
 const desc={component_name:'app',url_path:slug,config:{addon:slug},require_admin:true},user={id:'a'.repeat(32),is_admin:true};
 const root={isConnected:true,shadowRoot:{},hass:{connection,user,config:{version:'2026.12.3'},panels:{[slug]:desc},states:{}}};
 parent.document=Object.assign(new EventTarget(),{querySelector:()=>root});parent.location={origin,pathname:'/'+slug};
 parent.MutationObserver=class{observe(){}disconnect(){}};
 const panel={localName:'ha-panel-app',isConnected:true,panel:desc,shadowRoot:{querySelector:()=>window.frameElement}};
 window.top=window.parent=parent;window.frameElement={localName:'iframe',ownerDocument:parent.document,contentDocument:document,
  contentWindow:window,isConnected:true,getRootNode:()=>({host:panel})};
 Object.assign(connection,{connected:true,socket:{readyState:1},
  async sendMessagePromise(req){wire.push(req.type);return req.type==='auth/current_user'?user:[];},
  async subscribeMessage(_,msg){watches.push(msg.event_type);return async()=>{const i=watches.indexOf(msg.event_type);assert(i>=0);watches.splice(i,1);};}});
 function fetch(url,options){
  wire.push(url.href===origin+pathname+'api/v1/app-host-session'&&options.method==='POST'&&options.headers['X-PilotSuite-Expected-Actor']===user.id?'attest':url.href);
  return new Promise(resolve=>requests.push(ok=>resolve({ok,status:ok?200:403,headers:new Map([['content-type','application/json']]),json:async()=>({status:'available'})})));
 }
 function E(tag,textContent=''){
  return {tag,textContent,children:[],attrs:{},hidden:false,setAttribute(k,v){this.attrs[k]=v;},querySelectorAll:()=>[],
   focus(){document.activeElement=this;},contains(node){return this.children.includes(node);},
   append(...nodes){for(const n of nodes){n.parentNode=this;n.isConnected=true;this.children.push(n);}},
   remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(n=>n!==this);this.isConnected=false;this.parentNode=null;},
   replaceChildren(...nodes){for(const n of this.children)n.remove();this.append(...nodes);}};
 }
 const nativeHost=E('main'),section=E('section'),prefs=M.preferences(initial===settings?{view:'config'}:null);
 nativeHost.hidden=true;section.hidden=prefs.view!=='config';
 const s={M,inventory,window,document,location,history,fetch,EventTarget,Event,AbortController,URL,URLSearchParams,setTimeout,clearTimeout,view:prefs.view,
  operatorPreview:false,inventoryRequested:false,prefs,names:{config:'Einstellungen'},
  nativeHost,nativeFacade:null,nativePanel:null,nativeConnecting:null,nativeOpenSerial:0,stockView:null,nativeRulesSection:null,appRulesChooser:null,
  busy:false,plan:null,zoneFormOpen:false,selectionBusy:false,selectionDraft:null,lightEditing:false,audioEditing:false,contextEditing:false,
  E,B:(label,click)=>Object.assign(E('button',label),{click}),A:label=>E('a',label),$:E,
  title:E(),subtitle:E(),context:E(),cockpit:E(),setup:E(),docs:E(),sidebar:E(),nav:E(),connectionSection:section,connectionZonesLink:null,
  zoneEditorMenuLink:null,zoneLabelsMenuLink:null,styxNav:null,smallScreen:{matches:false},say:t=>{if(t)notices.push(t);},
  renderSelection(){},renderDocument(){},basis:()=>true,renderZoneReads(){},render(){},savePrefs(){},cancelNativeRecovery(){},
  clearGraphReturn(){},updateSceneEditorHandoff(){},updateConnectionSettings(){},readHabitusInventory(){wire.push('cockpit');}};
 vm.runInNewContext(product,s);
 const click=hash=>{const a={hash,getAttribute:()=>hash},e=new Event('click',{cancelable:true});
  Object.defineProperty(e,'target',{value:{closest:q=>q==='a'?a:null}});document.dispatchEvent(e);assert(e.defaultPrevented);};
 const step=dir=>{const previous=location.hash,row=entries[cursor+=dir];assert(row);location.hash=row.hash;
  window.dispatchEvent(Object.assign(new Event('popstate'),{state:row.state}));if(previous!==location.hash)window.dispatchEvent(new Event('hashchange'));};
 const hashes=()=>entries.map(row=>row.hash);
 const neutral=()=>{assert.equal(s.view,'native-zones');assert.equal(location.hash,zones);assert.equal(s.nativeFacade,null);
  assert.equal(s.stockView,null);assert.equal(nativeHost.hidden,false);assert.equal(s.cockpit.hidden,true);
  assert(nativeHost.children.some(n=>n.attrs.role==='status'&&/konnte nicht bestätigt.*keine zweite Anmeldung/.test(n.textContent)));
  const buttons=nativeHost.children.filter(n=>n.tag==='button');assert.equal(buttons.length,1);
  assert.equal(buttons[0].textContent,'Bestehende HA-Sitzung erneut prüfen');return buttons[0];};
 return {s,wire,requests,watches,notices,writes,click,hashes,step,neutral};
}
test('1 direct startup excludes the passive legacy load and cannot replay on selection completion',async()=>{
 const {s,wire,writes,requests,neutral}=context('');
 await vm.runInNewContext(legacyLoad+'\nload()',s);assert.deepEqual(wire,[]);
 assert(vm.runInNewContext(startup,s));assert.deepEqual(wire,['attest']);
 const loading=s.nativeHost.children[0];assert.match(loading.textContent,/werden geprüft/);
 s.renderSelection();s.renderSelection();assert.equal(s.nativeHost.children[0],loading);assert.deepEqual(writes,[['replace',zones]]);
 requests[0](false);await turn();neutral();assert.deepEqual(wire,['attest']);
});
test('2 an unsaved edit survives selection completion and blocks deliberate departure',async()=>{
 const {s,click,wire,notices,writes}=context();s.selectionBusy=true;const draft=s.selectionDraft={dirty:true};
 click(zones);s.selectionBusy=false;s.renderSelection();click(zones);
 assert.equal(s.view,'config');assert.equal(s.selectionDraft,draft);assert(draft.dirty);
 assert.equal(notices.length,2);assert.match(notices[1],/speichern oder abbrechen/);assert.deepEqual(writes,[]);assert.deepEqual(wire,[]);
});
test('3 retired direct request cannot revive after leaving and returning',async()=>{
 const {s,click,wire,requests,neutral,hashes}=context();click(zones);click(settings);click(zones);
 const current=neutral();requests[0](true);await turn();assert.equal(neutral(),current);
 assert.deepEqual(wire,['attest']);assert.deepEqual(hashes(),[settings,zones,settings,zones]);
});
test('4 denied direct owner stays neutral until one deliberate retry with fresh proof',async()=>{
 const {s,requests,wire,watches,neutral,hashes}=context(zones);
 assert(vm.runInNewContext(startup,s));requests[0](false);await turn();
 const old=neutral();s.renderSelection();await turn();assert.deepEqual(wire,['attest']);
 old.click();old.click();assert.equal(requests.length,2);requests[1](true);await turn();
 assert.deepEqual(wire.slice(0,3),['attest','attest','auth/current_user']);
 assert.deepEqual(wire.slice(3).sort(),['config/area_registry/list','config/entity_registry/list','config/label_registry/list']);
 assert.deepEqual([...watches].sort(),['area_registry_updated','device_registry_updated','entity_registry_updated','label_registry_updated']);
 const owner=s.nativeFacade;assert.equal(s.cockpit.hidden,true);assert.equal(owner.panelContract.appDirect,true);assert.equal(owner.readDirectStockSetup().status,'missing_root_label');
 assert.equal(s.stockView.route,'native-zones');assert(s.nativeHost.contains(s.stockView.section));
 assert.match(s.stockView.section.children[0].textContent,/habitus_zone/);
 old.click();await turn();assert.equal(requests.length,2);assert.equal(s.nativeFacade,owner);assert.deepEqual(hashes(),[zones]);
 owner.retireDirectStock();await turn();assert.deepEqual(watches,[]);
});
test('5 edit arriving during passive read cancels navigation even after clearing the edit',async()=>{
 const {s,click,wire,writes,requests,neutral,notices}=context();s.selectionBusy=true;click(zones);
 assert.match(notices[0],/speichern oder abbrechen/);assert.deepEqual(wire,[]);
 s.selectionDraft={dirty:true};s.renderSelection();s.selectionDraft.dirty=false;s.selectionBusy=false;s.renderSelection();
 assert.equal(s.view,'config');assert.deepEqual(wire,[]);assert.deepEqual(writes,[]);
 click(zones);assert.deepEqual(wire,['attest']);assert.deepEqual(writes,[['push',zones]]);
 requests[0](false);await turn();neutral();
});
test('6 direct click pushes once and preserves Settings through Back and Forward',async()=>{
 const {s,click,step,requests,neutral,hashes,wire,writes,watches}=context();click(zones);requests[0](true);await turn();
 const owner=s.nativeFacade,before=[...wire];assert.equal(owner.panelContract.mode,'stock-setup');assert(owner.connection.connected);
 assert.equal(s.view,'native-zones');assert.equal(s.location.hash,zones);assert.deepEqual(writes,[['push',zones]]);
 step(-1);await turn();assert.equal(s.view,'config');assert.equal(s.location.hash,settings);assert(!owner.connection.connected);assert.deepEqual(watches,[]);
 step(1);await turn();neutral();assert.deepEqual(hashes(),[settings,zones]);assert.deepEqual(writes,[['push',zones]]);assert.deepEqual(wire,before);
});
test('7 external legacy cockpit hash normalizes only its own entry to direct zones',async()=>{
 const {s,requests,neutral,hashes,wire,writes}=context();s.history.pushState(null,'','#ps-cockpit');s.window.dispatchEvent(new Event('hashchange'));
 assert.deepEqual(writes,[['push','#ps-cockpit'],['replace',zones]]);requests[0](false);await turn();neutral();
 assert.deepEqual(hashes(),[settings,zones]);assert.deepEqual(wire,['attest']);
});
test('8 delayed denial preserves the pushed direct entry and never replaces preceding Settings',async()=>{
 const {s,click,step,requests,neutral,hashes,wire,writes}=context();click(zones);
 assert.equal(s.view,'native-zones');assert.deepEqual(hashes(),[settings,zones]);assert.match(s.nativeHost.children[0].textContent,/werden geprüft/);
 requests[0](false);await turn();const previous=neutral();assert.deepEqual(writes,[['push',zones]]);
 step(-1);previous.click();assert.equal(s.view,'config');step(1);await turn();assert.notEqual(neutral(),previous);
 assert.deepEqual(writes,[['push',zones]]);assert.deepEqual(hashes(),[settings,zones]);assert.deepEqual(wire,['attest']);
});
test('9 dirty navigation preserves the original view and history with zero owner or inventory reads',()=>{
 for(const hash of [zones,'#ps-cockpit']){
  const {s,click,wire,hashes,writes,notices}=context();s.selectionDraft={dirty:true};click(hash);
  assert.equal(s.view,'config');assert.equal(s.location.hash,settings);assert.deepEqual(hashes(),[settings]);assert.deepEqual(writes,[]);
  assert.match(notices[0],/speichern oder abbrechen/);assert.deepEqual(wire,[]);
 }
});
