'use strict';
// Actual extracted route/fallback and existing selection completion callback.
// Fake transient/dirty environment only, no browser/HA authority.
const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const start=src.indexOf(' function enableDirectAppOverview('),end=src.indexOf(' function directOriginalButton(',start),open=src.indexOf(' async function openNativeView('),finish=src.indexOf(' const topbar=',open),wrapper=src.match(/^ const oldSelection=renderSelection;.*$/m)?.[0],navStart=src.indexOf(' function navigate(next,'),navEnd=src.indexOf(' function route(',navStart),dirty=src.match(/^ const dirty=.*$/m)?.[0];assert(start>0&&end>start&&open>end&&finish>open&&wrapper&&navStart>finish&&navEnd>navStart&&dirty);
const routeStart=src.indexOf(' const borrowedReadRoutes='),routeEnd=src.indexOf('\n',routeStart);assert(routeStart>0&&routeEnd>routeStart);
const context=()=>{
 const events=[],nativeHost={hidden:false,replaceChildren(...args){events.push('replace');this.children=args;},append(){}};const node=()=>({hidden:false,textContent:'',focus(){},querySelectorAll:()=>[]});
 const sandbox={events,nativeHost,view:'native-zones',nativeOpenSerial:1,nativeFacade:null,nativeConnecting:null,nativePanel:null,stockView:null,ingressNative:true,borrowedAttempted:true,borrowedNativeConfirmed:false,borrowedNativeGuardExpected:false,borrowedSettingsReturn:null,settingsReturnOwner:()=>null,borrowedHost:()=>null,directAppOverview:false,pendingDirectOverview:null,borrowedGeneration:1,appUtility:null,zoneNavOverview:null,zoneNavStatus:null,zoneNavList:null,zoneEditorMenuLink:null,
  busy:false,plan:null,zoneFormOpen:false,selectionBusy:true,selectionDraft:null,lightEditing:false,audioEditing:false,contextEditing:false,
  document:{hidden:false},nativeRoutes:{'native-zones':'zones'},M:{primaryView:x=>x},operatorPreview:false,canonical:true,productEvidence:true,inventoryRequested:false,prefs:{},names:{cockpit:'Habituszonen'},title:node(),subtitle:node(),context:node(),cockpit:node(),setup:node(),docs:node(),connectionSection:null,connectionZonesLink:null,borrowedPending:null,sidebar:node(),history:{replaceState(){}},$:()=>node(),
  retireBorrowedFacade(){sandbox.borrowedGeneration++;},retireDirectOriginal(){},cancelNativeRecovery(){},updateSceneEditorHandoff(){},clearGraphReturn(){},savePrefs(){},render(){},readHabitusInventory(){events.push('inventory');},
  E:(tag,text)=>({tag,text,setAttribute(){}}),B:(text,fn)=>({text,fn,isConnected:true}),A:(text,target)=>({text,target}),say:text=>events.push(['notice',text]),renderSelection:()=>events.push('selection'),renderDocument(){},basis:()=>true,window:{},renderZoneReads(){},borrowedAppFrame:()=>true,nativeLocation:()=>null,clearStockView(){},updateConnectionSettings(){},beginBorrowedHost(){throw Error('must not begin again');}};
 return sandbox;
};
function install(s){vm.runInNewContext(src.slice(routeStart,routeEnd)+'\n'+dirty+'\n'+src.slice(navStart,navEnd)+'\nconst realNavigate=navigate;navigate=function(next,options){const before=dirty();const result=realNavigate(next,options);events.push(["navigate",next,before]);return result;};\n'+src.slice(start,end)+'\n'+wrapper,s);}
test('current actual fallback blocked by passive startup selection read resumes on existing completion',()=>{
 const s=context();install(s);vm.runInNewContext('openDirectAppOverview()',s);assert.equal(s.view,'native-zones');assert.deepEqual(JSON.parse(JSON.stringify(s.events.filter(e=>Array.isArray(e)&&e[0]==='navigate'))),[['navigate','cockpit',true]]);
 s.selectionBusy=false;vm.runInNewContext('renderSelection()',s);assert.equal(s.view,'cockpit');assert.deepEqual(JSON.parse(JSON.stringify(s.events.filter(e=>Array.isArray(e)&&e[0]==='navigate'))),[['navigate','cockpit',true],['navigate','cockpit',false]]);
 vm.runInNewContext('renderSelection()',s);assert.equal(s.events.filter(e=>Array.isArray(e)&&e[0]==='navigate').length,2,'no repeated transition');
});
test('real unsaved edit never silently leaves even after transient selection completion',()=>{
 const s=context();s.selectionDraft={dirty:true};install(s);vm.runInNewContext('openDirectAppOverview()',s);s.selectionBusy=false;vm.runInNewContext('renderSelection()',s);assert.equal(s.view,'native-zones');assert.equal(s.events.filter(e=>Array.isArray(e)&&e[0]==='navigate').length,1);assert(s.nativeHost.children?.some(n=>n?.text?.includes('App-Zonenübersicht')),'not endless loading; deliberate recovery');
});
test('retired route cannot revive delayed fallback after leave and return',()=>{
 const s=context();install(s);vm.runInNewContext('openDirectAppOverview()',s);s.view='native-brain';s.nativeOpenSerial++;s.view='native-zones';s.nativeOpenSerial++;s.selectionBusy=false;vm.runInNewContext('renderSelection()',s);assert.equal(s.view,'native-zones');assert.equal(s.events.filter(e=>Array.isArray(e)&&e[0]==='navigate').length,1);
});
test('actual openNativeView sees current exact null borrowed result and proceeds once to fallback when no dirty state',async()=>{
 const s=context();s.selectionBusy=false;s.nativeConnecting=Promise.resolve(null);install(s);const value=vm.runInNewContext(src.slice(open,finish)+"\nopenNativeView('native-zones')",s);await value;await new Promise(ok=>setImmediate(ok));assert.equal(s.view,'cockpit');assert.equal(s.events.filter(e=>Array.isArray(e)&&e[0]==='navigate').length,1);
});

test('real unsaved edit appearing while passive initial read held cancels pending automatic transition',()=>{const s=context();install(s);vm.runInNewContext('openDirectAppOverview()',s);s.selectionDraft={dirty:true};vm.runInNewContext('renderSelection()',s);s.selectionDraft.dirty=false;s.selectionBusy=false;vm.runInNewContext('renderSelection()',s);assert.equal(s.view,'native-zones');assert.equal(s.events.filter(e=>Array.isArray(e)&&e[0]==='navigate').length,1);});

function historyFixture(){
 const s=context();s.selectionBusy=false;s.view='config';s.directAppOverview=true;s.nativeHost.hidden=true;
 const entries=[{hash:'#ps-config',state:null}];let cursor=0;
 const set=(state,hash,push)=>{if(push){entries.splice(cursor+1);entries.push({hash,state});cursor++;}else entries[cursor]={hash,state};s.location.hash=hash;};
 s.location={hash:'#ps-config'};s.history={replaceState:(state,_title,hash)=>set(state,hash,false),pushState:(state,_title,hash)=>set(state,hash,true)};
 s.document.addEventListener=(type,fn)=>{if(type==='click')s.clickListener=fn;};s.window.addEventListener=(type,fn)=>{if(type==='hashchange')s.hashListener=fn;};
 s.M.views=['cockpit','config','documentation'];s.names.config='Einstellungen';s.names.documentation='Dokumentation';s.nativeRulesSection=null;
 s.zoneHistory=(view,restore)=>view==='native-zones'?{psNativeZone:restore??null}:null;s.markNativeZoneSidebar=()=>{};s.sidebar.contains=()=>false;s.zoneLabelsMenuLink=null;s.smallScreen={matches:false};s.nav={contains:()=>false};s.styxNav=null;s.exactZone=x=>x;
 const mark=src.indexOf(' function markNativeRoute('),routes=src.indexOf(' function route(',navEnd),clickEnd=src.indexOf(' function keepRuleHistoryDraft(',routes),hashStart=src.indexOf(" window.addEventListener('hashchange'"),hashEnd=src.indexOf(" for(const id of ['zone-new'",hashStart);assert(mark>0&&routes>mark&&clickEnd>routes&&hashStart>clickEnd&&hashEnd>hashStart);
 install(s);vm.runInNewContext(src.slice(mark,navStart)+'\n'+src.slice(open,finish)+'\n'+src.slice(routes,clickEnd)+'\nfunction keepRuleHistoryDraft(){}\n'+src.slice(hashStart,hashEnd),s);
 const click=hash=>{const a={hash,getAttribute:()=>hash};s.clickListener({target:{closest:query=>query==='a'?a:null},preventDefault(){},stopImmediatePropagation(){}});};
 const step=dir=>{cursor+=dir;s.location.hash=entries[cursor].hash;s.hashListener();};
 return {s,entries,click,step};
}
test('effective cockpit fallback click pushes once and preserves previous Settings entry, Back and Forward',()=>{
 const {s,entries,click,step}=historyFixture();click('#ps-native-zones');
 assert.equal(s.view,'cockpit');assert.equal(s.location.hash,'#ps-cockpit');assert.deepEqual(entries.map(row=>row.hash),['#ps-config','#ps-cockpit']);
 step(-1);assert.equal(s.view,'config');assert.equal(s.location.hash,'#ps-config');
 step(1);assert.equal(s.view,'cockpit');assert.equal(s.location.hash,'#ps-cockpit');assert.equal(entries.length,2);
});
test('effective cockpit fallback from external hash change normalizes requested unsupported native hash',()=>{
 const {s,entries}=historyFixture();s.history.pushState(null,'','#ps-native-zones');s.hashListener();
 assert.equal(s.view,'cockpit');assert.equal(s.location.hash,'#ps-cockpit');assert.deepEqual(entries.map(row=>row.hash),['#ps-config','#ps-cockpit']);
});
test('asynchronous fallback replaces only the already-pushed native request, never preceding entry',async()=>{
 const {s,entries,click,step}=historyFixture();let resolve;s.nativeConnecting=new Promise(ok=>{resolve=ok;});
 click('#ps-native-zones');assert.equal(s.view,'native-zones');assert.deepEqual(entries.map(row=>row.hash),['#ps-config','#ps-native-zones']);
 resolve(null);await new Promise(ok=>setImmediate(ok));
 assert.equal(s.view,'cockpit');assert.equal(s.location.hash,'#ps-cockpit');assert.deepEqual(entries.map(row=>row.hash),['#ps-config','#ps-cockpit']);
 step(-1);assert.equal(s.view,'config');step(1);assert.equal(s.view,'cockpit');
});
test('dirty navigation preserves original view and history, no fallback read',()=>{
 const {s,entries,click}=historyFixture();s.selectionDraft={dirty:true};click('#ps-native-zones');
 assert.equal(s.view,'config');assert.equal(s.location.hash,'#ps-config');assert.deepEqual(entries.map(row=>row.hash),['#ps-config']);assert(!s.events.includes('inventory'));
});
