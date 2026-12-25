'use strict';
// Actual App disconnected-card + auth/popup and diagnostic closures, isolated
// presentation/transport stub only; not a physical Companion or HA login.
const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {webcrypto}=require('node:crypto'),{TextEncoder}=require('node:util');
const source=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/web/workspace.js'),'utf8');
const range=(start,end)=>{const a=source.indexOf(start),b=source.indexOf(end,a);assert(a>=0&&b>a);return source.slice(a,b);};
const popup=range(' function popupAuthorization(', ' async function resumeNativeAuth('),
 exchange=range(' async function exchangeNativeAuth(', ' function nativeRecoveryCurrent('),
 lifecycle=source.match(/^ window\.addEventListener\('pagehide'.*$/m)[0],
 authState=source.match(/^ let nativeAuthWindow=.*$/m)[0],
 diagnostic=range(' function canNativeSessionHandoff(', ' async function requirePanelCapability('),
 disconnected=range(' async function openNativeView(', "  const loading=E('p',nativeFacade?");
const base='https://ha.fixture/api/hassio_ingress/disposable/',origin='https://ha.fixture';
const marker='Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Home Assistant/2026.12.1 (io.robbie.HomeAssistant; build:20261201; iOS 26.0.0) Mobile/HomeAssistant, like Safari';
const safari='Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1';
const walk=node=>[node,...node.children.flatMap(walk)];
function fixture(userAgent,{embedded=true,secure=true,block=false,holdCallback=false,holdToken=false,holdSocket=false,holdDigest=false}={}){
 const audit={popups:0,assign:[],exchange:[],messages:[],fetch:[],thenClose:0,focus:0,storage:[],socket:0,socketClose:0,forgotten:0},listeners=new Map();let release=null,releaseToken=null,releaseSocket=null,releaseDigest=null,lastPopup=null;
 const milestones=new Map();
 const notify=(kind,count)=>milestones.get(kind+':'+count)?.();
 const waitFor=async(kind,count)=>{const current=()=>kind==='assign'?audit.assign.length:kind==='token'?audit.exchange.length:audit.socket;const key=kind+':'+count;assert(current()<=count,'Fixture milestone overshot: '+key);if(current()<count)await new Promise((resolve,reject)=>{const deadline=setTimeout(()=>{milestones.delete(key);reject(new Error('Fixture milestone timed out: '+key));},10000);milestones.set(key,()=>{clearTimeout(deadline);milestones.delete(key);resolve();});});assert.equal(current(),count,'Fixture milestone exact: '+key);};
 const create=(tag,text='',classes='')=>({tag,textContent:text,className:classes,children:[],dataset:{},attrs:{},hidden:false,isConnected:true,
  append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},setAttribute(k,v){this.attrs[k]=v;}});
 const host=create('div');
 const location={origin,pathname:'/api/hassio_ingress/disposable/',assign:url=>audit.assign.push(url)};
 const parent={location:{origin},postMessage:(...args)=>audit.messages.push(args)};
 const window={location,parent,top:parent,addEventListener:(type,fn)=>listeners.set(type,fn),removeEventListener:(type,fn)=>{if(listeners.get(type)===fn)listeners.delete(type);}};
 if(!embedded)window.parent=window.top=window;
 window.open=(url,target,features)=>{
  audit.popups++;assert.deepEqual([url,target,features],['about:blank','_blank','popup']);
  if(block)return null;
  const opened={closed:false,focus(){audit.focus++;},close(){this.closed=true;audit.thenClose++;},location:{assign(url){
   audit.assign.push(url);const parsed=new URL(url),state=parsed.searchParams.get('state');
   const deliver=()=>listeners.get('message')?.({source:opened,origin,data:{type:'pilotsuite-auth-code',state,code:'fixture-code'}});if(holdCallback)release=deliver;else queueMicrotask(deliver);notify('assign',audit.assign.length);
  }}};
  lastPopup=opened;return opened;
 };
 const crypto=holdDigest?{getRandomValues:webcrypto.getRandomValues.bind(webcrypto),subtle:{digest:(...args)=>new Promise(resolve=>releaseDigest=()=>resolve(webcrypto.subtle.digest(...args)))}}:webcrypto;
 const env={window,location,navigator:{userAgent},crypto,TextEncoder,URL,URLSearchParams,btoa:raw=>Buffer.from(raw,'binary').toString('base64'),
  console,isSecureContext:secure,document:{hidden:false},AbortController,setTimeout,clearTimeout,setInterval,clearInterval,
  sessionStorage:{setItem:(key,value)=>audit.storage.push([key,JSON.parse(value)])},
  host,audit,token:async(params,signal)=>{audit.exchange.push({code:params.code,verifier:params.code_verifier,signal});if(holdToken)await new Promise(resolve=>{releaseToken=resolve;notify('token',audit.exchange.length);});return {access:'fixture-access',refresh:'fixture-refresh',expires:Date.now()+1000};},
  socket:async(access,{signal}={})=>{audit.socket++;if(holdSocket)await new Promise(resolve=>{releaseSocket=resolve;notify('socket',audit.socket);});return {connection:{connected:true},user:{id:'fixture'}};},
  E:create,B:(label,action)=>Object.assign(create('button',label),{onclick:action}),
  fetch:async(url,request)=>{audit.fetch.push({path:new URL(url).pathname,method:request.method,marker:request.headers['X-PilotSuite-Session-Handoff']});return {ok:true,json:async()=>({status:'available'})};}};
 const evaluate=vm.runInNewContext(`(env)=>{const {window,location,navigator,crypto,TextEncoder,URL,URLSearchParams,btoa,document,sessionStorage,host,audit,E,B,fetch,token,socket}=env;
 const ingressNative=true,nativeBase=location.origin+location.pathname,oauthClient=nativeBase,popupStatePrefix='pilot-',nativeAuthKey='fixture';
 ${authState}
 let nativeSession=null,nativeFacade=null,nativeConnecting=null,nativeAuthError=null,nativeCloseDetail=null,nativeOpenSerial=0;
 const nativePanel=null,stockView=null,nativeHost=host,view='native-zones',nativeRoutes={'native-zones':'zones'},nativeLocation=()=>null,authReturnLocation=()=>null;
 const clearStockView=()=>{},updateConnectionSettings=()=>{},randomUrl=n=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/=/g,'').replace(/\\+/g,'-').replace(/\\//g,'_');
 const cancelNativeRecovery=()=>{},forgetNativeSession=()=>{nativeSession=null;audit.forgotten++;};
 const nativeTokenRequest=token,nativeSocket=socket,nativeSocketClosers={get:()=>()=>{audit.socketClose++;}};
 ${exchange}${popup}${diagnostic}${disconnected}\n }\n ${lifecycle}\n return {startNativeAuth,openNativeView,hasSession:()=>!!nativeSession,hasFacade:()=>!!nativeFacade};}`,env);
 return {audit,host,waitFor,api:evaluate(env),pagehide:()=>listeners.get('pagehide')(),release:()=>release?.(),releaseToken:()=>releaseToken?.(),releaseSocket:()=>releaseSocket?.(),releaseDigest:()=>releaseDigest?.(),closePopup:()=>{lastPopup.closed=true;},popupClosed:()=>lastPopup?.closed===true};
}
test('marked Companion embedded: no popup/auth/navigation; diagnostic retained and explicit choice',async()=>{
 const {api,audit,host}=fixture(marker);
 await api.openNativeView('native-zones');
 const elements=walk(host),labels=elements.map(e=>e.textContent);
 assert.equal(elements.filter(e=>e.tag==='button'&&e.textContent==='Mit Home Assistant verbinden').length,0);
 assert(labels.some(label=>label.includes('iOS')&&label.includes('kein weiteres Fenster')));
 assert(labels.some(label=>label.includes('selbst')&&label.includes('nativen PilotSuite-Einstieg')));
 assert.equal(elements.filter(e=>e.tag==='a').length,0);
 await assert.rejects(api.startNativeAuth());
 assert.equal(audit.popups,0);assert.deepEqual(audit.assign,[]);assert.deepEqual(audit.exchange,[]);assert.deepEqual(audit.storage,[]);assert.deepEqual(audit.messages,[]);assert.deepEqual(audit.fetch,[]);
 const probe=elements.find(e=>e.tag==='button'&&e.textContent==='Nativen Einstieg prüfen (keine Anmeldung)');assert(probe);
 probe.onclick();await new Promise(setImmediate);assert.deepEqual(audit.fetch,[{path:'/api/hassio_ingress/disposable/api/v1/native-session-handoff',method:'POST',marker:'1'}]);
 assert(labels.some(label=>label.includes('Die Verfügbarkeitsprüfung allein meldet diese App nicht an')));
 assert.equal(audit.popups,0);assert.deepEqual(audit.assign,[]);assert.deepEqual(audit.exchange,[]);assert.deepEqual(audit.messages,[]);
});
test('marked Companion actual login handler avoids even rejected external-window request',async()=>{
 const {api,audit}=fixture(marker,{block:true});
 await assert.rejects(api.startNativeAuth());
 assert.equal(audit.popups,0);assert.deepEqual(audit.assign,[]);assert.deepEqual(audit.exchange,[]);assert.deepEqual(audit.messages,[]);assert.deepEqual(audit.fetch,[]);
});
test('unmarked blocked popup preserves existing single attempt and no auth',async()=>{
 const {api,audit}=fixture(safari,{block:true});
 await assert.rejects(api.startNativeAuth(),/Bitte erlaube das Anmeldefenster/);
 assert.equal(audit.popups,1);assert.deepEqual(audit.assign,[]);assert.deepEqual(audit.exchange,[]);assert.deepEqual(audit.messages,[]);
});
for(const [name,userAgent] of [['ordinary iPhone Safari',safari],['unmarked partial lookalike',safari+' Home Assistant/2026.12.1']]){
 test(name+' retains ordinary exact popup PKCE',async()=>{
  const {api,audit,host}=fixture(userAgent);
  await api.openNativeView('native-zones');assert(walk(host).some(e=>e.tag==='button'&&e.textContent==='Mit Home Assistant verbinden'));
  await api.startNativeAuth();assert.equal(audit.popups,1);assert.equal(audit.assign.length,1);assert.equal(audit.exchange.length,1);
  const url=new URL(audit.assign[0]);assert.equal(url.origin,origin);assert.equal(url.pathname,'/auth/authorize');
  assert.equal(url.searchParams.get('client_id'),base);assert.equal(url.searchParams.get('redirect_uri'),base);
  assert.equal(url.searchParams.get('code_challenge_method'),'S256');assert(url.searchParams.get('state').startsWith('pilot-'));
  assert.equal(url.searchParams.get('response_type'),'code');assert.equal(audit.exchange[0].code,'fixture-code');
  const hash=await webcrypto.subtle.digest('SHA-256',new TextEncoder().encode(audit.exchange[0].verifier));
  assert.equal(Buffer.from(hash).toString('base64url'),url.searchParams.get('code_challenge'));
  assert.equal(audit.thenClose,1);assert.deepEqual(audit.storage,[]);assert.deepEqual(audit.messages,[]);assert.deepEqual(audit.fetch,[]);
 });
}
test('top-level known marker does not change existing in-place PKCE route',async()=>{
 const {api,audit,host}=fixture(marker,{embedded:false});
 await api.openNativeView('native-zones');assert(walk(host).some(e=>e.tag==='button'&&e.textContent==='Mit Home Assistant verbinden'));
 await api.startNativeAuth();assert.equal(audit.popups,0);assert.equal(audit.assign.length,1);assert.equal(audit.storage.length,1);assert.deepEqual(audit.exchange,[]);
 const url=new URL(audit.assign[0]),draft=audit.storage[0][1];assert.equal(url.pathname,'/auth/authorize');
 assert.equal(url.searchParams.get('state'),draft.state);assert(!draft.state.startsWith('pilot-'));assert.equal(draft.base,base);
 assert.equal(url.searchParams.get('redirect_uri'),base);assert.deepEqual(audit.messages,[]);
});

function retire(f){f.pagehide();f.releaseDigest();f.releaseToken();f.releaseSocket();}
test('terminal pagehide retires pending exact opener callback and releases popup',async()=>{
 const f=fixture(safari,{holdCallback:true}),attempt=f.api.startNativeAuth().then(()=>true,()=>false);
 try{
  await f.waitFor('assign',1);f.pagehide();f.release();await attempt;
  assert.equal(f.audit.popups,1);assert.equal(f.popupClosed(),true);assert.equal(f.audit.exchange.length,0);
  assert.equal(f.audit.socket,0);assert.equal(f.api.hasSession(),false);assert.equal(f.api.hasFacade(),false);
 }finally{retire(f);}
});
test('terminal pagehide before digest completion cannot navigate reserved popup',async()=>{
 const f=fixture(safari,{holdDigest:true}),attempt=f.api.startNativeAuth().then(()=>true,()=>false);
 try{
  assert.equal(f.audit.popups,1);f.pagehide();f.releaseDigest();await attempt;
  assert.equal(f.popupClosed(),true);assert.equal(f.audit.assign.length,0);assert.equal(f.audit.exchange.length,0);assert.equal(f.api.hasSession(),false);
 }finally{retire(f);}
});
test('terminal pagehide during token exchange retires pending result before socket',async()=>{
 const f=fixture(safari,{holdToken:true}),attempt=f.api.startNativeAuth().then(()=>true,()=>false);
 try{
  await f.waitFor('token',1);f.pagehide();f.releaseToken();await attempt;
  assert.equal(f.audit.exchange.length,1);assert.equal(f.audit.exchange[0].signal?.aborted,true);assert.equal(f.audit.socket,0);assert.equal(f.api.hasSession(),false);assert.equal(f.api.hasFacade(),false);
 }finally{retire(f);}
});
test('terminal pagehide during socket bootstrap discards late synthetic connection',async()=>{
 const f=fixture(safari,{holdSocket:true}),attempt=f.api.startNativeAuth().then(()=>true,()=>false);
 try{
  await f.waitFor('socket',1);f.pagehide();f.releaseSocket();await attempt;
  assert.equal(f.audit.exchange.length,1);assert.equal(f.audit.exchange[0].signal?.aborted,true);assert.equal(f.audit.socket,1);assert.equal(f.audit.socketClose,1);assert.equal(f.api.hasSession(),false);assert.equal(f.api.hasFacade(),false);
 }finally{retire(f);}
});
test('ordinary user closed popup remains retryable with explicit new window',async()=>{
 const f=fixture(safari,{holdCallback:true}),first=f.api.startNativeAuth().then(()=>true,()=>false);
 try{
  await f.waitFor('assign',1);f.closePopup();assert.equal(await first,false);assert.equal(f.audit.exchange.length,0);
  const retry=f.api.startNativeAuth().then(()=>true,()=>false);
  await f.waitFor('assign',2);f.release();assert.equal(await retry,true);
  assert.equal(f.audit.popups,2);assert.equal(f.audit.exchange.length,1);assert(f.api.hasSession());assert(f.api.hasFacade());
 }finally{retire(f);}
});
