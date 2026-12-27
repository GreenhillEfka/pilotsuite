'use strict';
// Exact release-header presentation with inert DOM+transport only; no HA/browser.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{test}=require('node:test');
const raw=fs.readFileSync(path.resolve(__dirname,'../../pilotsuite/pilotsuite/web/release-header.js'),'utf8');
const M=require('../pilotsuite/web/workspace-model.js');
const running='0.1.0-alpha.144',latest='0.1.0-alpha.145',previous='0.1.0-alpha.143';
const unknown='HA-Store: Stand nicht bekannt';
const store=(fields={})=>({source:'ha_update_entity',entity_id:'update.pilotsuite',state:'current',installed_version:running,latest_version:running,...fields});
const canonical=(fields={},row=store())=>({state:'unknown',installed_version:running,latest_version:null,source:'home_assistant_apps',
 install_mode:'native_home_assistant_confirmation',app_path:'/config/apps/installed',install_available:false,store_entry:row,...fields});
function setup(){
 const values=new Map(),reads=[];
 const node=id=>{if(!values.has(id))values.set(id,{textContent:'',attributes:new Set(),addEventListener(){},toggleAttribute(key,enabled){if(enabled)this.attributes.add(key);else this.attributes.delete(key);}});return values.get(id);};
 const doc={getElementById:node,body:{hasAttribute(){return true;}},visibilityState:'visible'},win={PilotSuiteWorkspaceModel:M};
 let resolve;const pending=new Promise(r=>resolve=r);
 const fetch=(url,options)=>{reads.push([url,options]);return pending;};
 new Function('document','window','fetch','AbortSignal','location',raw)(doc,win,fetch,{timeout:x=>x},{pathname:'/'});
 const put=(status,version=running)=>win.PilotSuiteRenderReleaseStatus(status===null?null:{version,app_update:status});
 return {put,node,reads,resolve:response=>resolve(response),value:()=>node('app-update-status').textContent,
  emphasis:()=>node('app-update-status').attributes.has('data-available')};
}
const tick=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
test('existing independent canonical HA Store row is visible but never attests running package or grants update',async()=>{
 const f=setup();f.resolve({ok:true,json:async()=>({version:running,update:canonical(),release_history:[]})});await tick();
 assert.equal(f.node('app-installed-version').textContent,running);assert.equal(f.value(),'HA-Store: '+running+' aktuell gemeldet');assert(!f.emphasis());
 const pairs=[
  [store({state:'available',latest_version:latest}),'HA-Store meldet Angebot: '+latest],
  [store({state:'current',installed_version:previous,latest_version:previous}),'HA-Store: installiert '+previous+' · Abgleich nötig'],
  [store({state:'available',installed_version:previous,latest_version:latest}),'HA-Store: installiert '+previous+' · Abgleich nötig'],
  [store({state:'installing',latest_version:latest}),'HA-Store meldet laufende Installation'],
  [store({state:'skipped',latest_version:latest}),'HA-Store meldet übersprungenes Angebot: '+latest],
 ];
 for(const [row,expected] of pairs){f.put(canonical({},row));assert.equal(f.value(),expected);assert(!f.emphasis());}
 assert.equal(f.reads.length,1);assert.deepEqual(f.reads[0],['api/v1/maintenance?view=release',{cache:'no-store',redirect:'error',signal:5000}]);
});
test('unknown, contradictory or stale reports remain unknown; no equality by version strings alone',async()=>{
 const f=setup(),bad=[
  null,{...canonical(),state:'available',latest_version:latest,install_available:false},
  {...canonical(),state:'current'}, {...canonical(),source:'other'},{...canonical(),installed_version:previous},{...canonical(),latest_version:latest},
  {...canonical(),install_available:true},{...canonical(),install_mode:'other'},canonical({},null),
  canonical({},store({source:'different'})),canonical({},store({entity_id:'sensor.fake'})),
  canonical({},store({entity_id:{toString:null}})),canonical({},store({entity_id:1})),
  canonical({},store({state:'unknown'})),canonical({},store({state:'current',latest_version:latest})),
  canonical({},store({state:'available'})),canonical({},store({state:'skipped'})),
  canonical({},store({installed_version:'<fake>'})),canonical({},store({latest_version:''})),
 ];
 for(const row of bad){f.put(canonical());assert.notEqual(f.value(),unknown);f.put(row);assert.equal(f.value(),unknown);assert(!f.emphasis());}
 f.put(canonical(),'bad version text');assert.equal(f.value(),unknown);assert(!f.emphasis());
 f.resolve({ok:true,json:async()=>({version:running,update:canonical(),release_history:[]})});await tick();
 assert.equal(f.node('app-installed-version').textContent,running);assert.equal(f.value(),unknown,'late notes result cannot restore withdrawn dashboard Store report');
 assert.equal(f.reads.length,1);
});
test('existing qualified direct runtime status and availability remain separate',async()=>{
 const f=setup();
 for(const [state,text] of [['current','Laut Home Assistant aktuell'],['installing','Installation läuft in Home Assistant'],
  ['skipped','Update in Home Assistant übersprungen'],['version_mismatch','Versionsabgleich erforderlich']]){
  f.put({state});assert.equal(f.value(),text);assert(!f.emphasis());
 }
 f.put({state:'available',latest_version:latest});assert.equal(f.value(),'Update verfügbar: '+latest);assert(f.emphasis());
 f.put({state:'available',latest_version:running});assert.equal(f.value(),unknown);assert(!f.emphasis());
 f.put(null);assert.equal(f.value(),unknown);assert(!f.emphasis());
 f.resolve({ok:false});await tick();assert.equal(f.value(),unknown);assert.equal(f.reads.length,1);
});

for(const to of [previous,'unrecognized-build'])test('reported '+to+' is not a newer update emphasis',async()=>{
 const f=setup();
 f.put(canonical({},store({state:'available',latest_version:to})));
 const canonicalLabel=f.value(),canonicalEmphasis=f.emphasis();
 f.put({state:'available',latest_version:to});
 const directLabel=f.value(),directEmphasis=f.emphasis();
 assert.deepEqual({canonicalLabel,canonicalEmphasis,directLabel,directEmphasis},{canonicalLabel:'HA-Store meldet abweichendes Angebot: '+to,canonicalEmphasis:false,directLabel:'HA-Store meldet abweichendes Angebot: '+to,directEmphasis:false});
 f.resolve({ok:false});await tick();assert.equal(f.reads.length,1);
});
test('recognized Store offer alpha143 to alpha144 keeps the prior display',async()=>{
 const f=setup();
 f.put(canonical({installed_version:previous},store({state:'available',installed_version:previous,latest_version:running})),previous);
 assert.equal(f.value(),'HA-Store meldet Angebot: '+running);assert(!f.emphasis());
 f.put({state:'available',latest_version:running},previous);assert.equal(f.value(),'Update verfügbar: '+running);assert(f.emphasis());
 f.resolve({ok:false});await tick();assert.equal(f.reads.length,1);
});

function directHeader({payload={version:running,release_history:[{version:running,running:true,notes:'- <i>Nur Pakettext</i>'}]},preview=false,storage=new Map()}={}){
 const values=new Map(),reads=[];
 const node=id=>{if(!values.has(id))values.set(id,{textContent:'',attributes:new Set(),children:[],hidden:false,addEventListener(){},toggleAttribute(key,enabled){if(enabled)this.attributes.add(key);else this.attributes.delete(key);},setAttribute(key){this.attributes.add(key);},append(...rows){this.children.push(...rows);},contains(){return false;},close(){this.attributes.delete('open');},focus(){}});return values.get(id);};
 const doc={getElementById:node,querySelector:selector=>selector==='.topbar a[href="belege"]'?{}:null,body:{dataset:preview?{psOperatorPreview:'true'}:{},hasAttribute:()=>preview},visibilityState:'visible',createElement:()=>({textContent:''})};
 node('app-installed-version').textContent=running;
 node('app-release-package').textContent=typeof payload==='string'?payload:JSON.stringify(payload);
 const session={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)},win={PilotSuiteWorkspaceModel:M,localStorage:session,sessionStorage:session};
 const fetch=(url)=>{reads.push(url);return Promise.resolve({ok:false});};
 new Function('document','window','fetch','AbortSignal','location',raw)(doc,win,fetch,{timeout:x=>x},{pathname:'/api/hassio_ingress/disposable/'});
 return {node,reads,win,storage};
}
test('direct main package notes from served local HTML only, cannot consume a privileged dashboard Store report',async()=>{
 const f=directHeader();await tick();
 assert.equal(f.node('app-installed-version').textContent,running);assert.equal(f.node('app-update-status').textContent,unknown);assert.deepEqual(f.reads,[]);
 assert(f.node('app-release-notice').attributes.has('open'));assert.equal(f.node('app-release-notes').children[0].textContent,'<i>Nur Pakettext</i>');
 f.win.PilotSuiteRenderReleaseStatus({version:running,app_update:canonical()});assert.equal(f.node('app-update-status').textContent,unknown);
 assert(!f.node('app-update-status').attributes.has('data-available'));
 const second=directHeader({storage:f.storage});assert(!second.node('app-release-notice').attributes.has('open'));assert.deepEqual(second.reads,[]);
});
test('direct local package metadata mismatch/malformed stays neutral with exact served version and no reads; preview retains legacy path',async()=>{
 for(const payload of ['{broken',{version:latest,release_history:[{version:latest,running:true,notes:'- wrong'}]},{version:running,release_history:[],update:canonical()}]){
  const f=directHeader({payload});await tick();assert.deepEqual(f.reads,[]);assert.equal(f.node('app-installed-version').textContent,running);assert.equal(f.node('app-update-status').textContent,unknown);assert(!f.node('app-release-notice').attributes.has('open'));
 }
 const preview=directHeader({preview:true});await tick();assert.deepEqual(preview.reads,['api/v1/maintenance?view=release']);
});
const vm=require('node:vm');
const appSource=fs.readFileSync(path.resolve(__dirname,'../../pilotsuite/pilotsuite/web/app.js'),'utf8');
const workspaceSource=fs.readFileSync(path.resolve(__dirname,'../../pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const slice=(source,first,last)=>{const a=source.indexOf(first),b=source.indexOf(last,a+first.length);assert(a>=0&&b>a);return source.slice(a,b);};
function shellStartup(pathname){
 const requests=[],refreshes=[],button={},box={window:{location:{pathname},PilotSuiteRefreshDirectStock:event=>refreshes.push(event)},document:{body:{dataset:{psFoundation:'true'}},querySelector:()=>({})},
  byId:()=>button,structureOnly:true,backgroundLoading:false,statusRefreshPending:false,statusRequest:0,dashboardStatus:null,
  AbortSignal:{timeout:x=>x},json:async(path,options)=>{requests.push([path,options]);throw Error('legacy read not admitted');},rememberDashboardStatus(){},};
 const decl=appSource.match(/^const directStockMain = .*;$/m)?.[0]??'const directStockMain=false;';
 const source=decl+'\n'+slice(appSource,'async function refreshFoundationStatus(','function renderStatus(')+slice(appSource,'async function load(','let selectionInitialized');
 vm.runInNewContext(source,box);return {box,requests,refreshes,button};
}
test('direct main initial/load/passive status and refresh cannot call legacy service; explicit trusted stock refresh only',async()=>{
 const f=shellStartup('/api/hassio_ingress/disposable/');
 await f.box.load();await f.box.load({background:true});await f.box.refreshFoundationStatus();
 await f.box.refresh({isTrusted:false,currentTarget:f.button});await f.box.refresh({isTrusted:true,currentTarget:{}});
 assert.deepEqual(f.requests,[]);assert.deepEqual(f.refreshes,[]);
 const event={isTrusted:true,currentTarget:f.button};await f.box.refresh(event);assert.deepEqual(f.refreshes,[event]);assert.deepEqual(f.requests,[]);
 assert.match(appSource,/if \(!directStockMain\) setInterval\(/);
 const root=shellStartup('/');await assert.rejects(root.box.load(),/legacy read not admitted/);assert.equal(root.requests[0][0],'api/v1/status');
});
test('direct connection display uses current exact stock publication not cached service state',()=>{
 const box={nativeFacade:null};const fn=vm.runInNewContext(slice(workspaceSource,' function mainStockConnectionSummary(',' function updateConnectionSettings(')+';mainStockConnectionSummary',box);
 assert.match(fn().background,/derzeit nicht bestätigt/);
 let current=true;box.nativeFacade={panelContract:{appDirect:true},readDirectStockPublication:()=>({status:'current',current:()=>current,zones:[{},{}],completeRoster:false})};
 assert.match(fn().session,/verbunden$/);assert.match(fn().background,/2 lesbare Habitus-Zonen · Bestand nicht vollständig bestätigt/);
 current=false;assert.match(fn().session,/nicht verbunden/);assert.match(fn().background,/derzeit nicht bestätigt/);
});
test('direct main trusted refresh retires previous stock scope and preserves exact current navigation, no automatic fallback',()=>{
 const button={},events=[],location={anchor:'binary_sensor.fixture'},box={ingressNative:true,window:{},$:()=>button,document:{hidden:false},appUtility:null,dirty:()=>false,nativeRoutes:{'native-zones':'zones'},view:'native-zones',
  nativeLocation:()=>location,retireDirectOriginal:()=>events.push('original'),retireAppStockOwner:value=>events.push(['retire',value]),appStockDenied:true,
  openAppDirectStockView:(...args)=>events.push(args),say:()=>events.push('notice')};
 vm.runInNewContext(slice(workspaceSource,' if(ingressNative)window.PilotSuiteRefreshDirectStock=',' if(!operatorPreview)window.PilotSuiteRenderConnection='),box);
 const refresh=box.window.PilotSuiteRefreshDirectStock;
 assert.equal(refresh({isTrusted:false,currentTarget:button}),false);assert.equal(refresh({isTrusted:true,currentTarget:{}}),false);assert.deepEqual(events,[]);
 assert.equal(refresh({isTrusted:true,currentTarget:button}),true);assert.equal(box.appStockDenied,false);assert.deepEqual(events,['original',['retire',false],['native-zones',location]]);
});
