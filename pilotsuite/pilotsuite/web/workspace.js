/* One structural workspace, using the existing zone editor, stores and metadata plans. */
(() => {
 'use strict';
 const M=window.PilotSuiteWorkspaceModel,$=id=>document.getElementById(id),main=document.querySelector('main');
 const operatorPreview=document.body.dataset.psOperatorPreview==='true';
 const E=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e;};
 const B=(text,fn)=>{const b=E('button',text);b.type='button';b.addEventListener('click',fn);return b;};
 const A=(text,view)=>{const a=E('a',text);a.href='#ps-'+view;return a;};
 let prefs=M.preferences(null);try{prefs=M.preferences(JSON.parse(localStorage.getItem('pilotsuite.workspace.v1')||'null'));}catch{}
 let view=prefs.view,busy=false,plan=null,planZone=null,verification=null,verificationZone=null,docKey='',cardKey='';
 let detailRead=null,noticeZone;
 const names={cockpit:'Habituszonen',config:'Zone bearbeiten',documentation:'Zonendokumentation'};
 const dirty=()=>busy||!!plan||zoneFormOpen||selectionBusy||!!selectionDraft?.dirty||lightEditing||audioEditing;
 let lightEditing=false,audioEditing=false;
 const notice=E('p','','ps-notice');notice.id='ps-notice';notice.setAttribute('role','status');notice.hidden=true;
 function say(message){notice.textContent=message;notice.hidden=!message;}
 function savePrefs(){try{localStorage.setItem('pilotsuite.workspace.v1',JSON.stringify(prefs));}catch{say('Darstellung gilt nur für diese Sitzung.');}}
 function appearance(){const auto=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.psTheme=prefs.theme==='auto'?auto:prefs.theme;document.documentElement.dataset.psDensity=prefs.density;document.documentElement.dataset.psIds=String(prefs.ids);}
 const sidebar=E('aside','','ps-sidebar');sidebar.setAttribute('aria-label','PilotSuite Navigation');
 const brand=E('div','','ps-brand');brand.append(E('strong','PilotSuite'),E('small','Beyond Smart Home'));sidebar.append(brand);
 const nav=E('nav','','ps-nav');nav.id='ps-main-navigation';nav.setAttribute('aria-label','Arbeitsbereiche');
 const productEvidence=!operatorPreview&&document.querySelector('.topbar a[href="belege"]');
 const canonical=!!productEvidence;
 // Product utilities are local presentation routes, not native HA authentication.
 const localUtilities=canonical&&location.pathname.endsWith('/');
 // Native Home Assistant authorization for stock Supervisor Ingress only.
 // Never reuse frontend token storage or expose credentials to the app backend.
 const ingressNative=canonical&&/^\/api\/hassio_ingress\/[A-Za-z0-9_-]+\/$/.test(location.pathname);
 const nativeRoutes={ 'native-zones':'zones','native-rules':'rules','native-scenes':'rules','native-brain':'brain','native-settings':'settings','native-editor':'editor','native-styx':'styx' };
 const nativeAuthKey='pilotsuite.ingress.oauth.v1';
 let nativePanel,nativeConnecting,nativeAuthError,nativeFacade,nativeHost;
 let nativeSession=null,nativeRecovery=null; // Own OAuth grant, current document only. Never persisted or sent to the App server.
 const nativeSocketClosers=new WeakMap();
 let nativeCloseDetail=null; // Local to the current document; never log peer text or credentials.
 let stockView=null,nativeOpenSerial=0,appUtility=null;
 let deferredNativeRender=null;
 function syncNativeRender(facade,{defer=false}={}){
  if(!facade||facade!==nativeFacade||!facade.connection.connected||facade.panelContract.mode!=='native')return;
  if(defer)deferredNativeRender=facade;
  if(deferredNativeRender!==facade||document.hidden||appUtility||nativeHost?.hidden||!nativePanel?.isConnected)return;
  deferredNativeRender=null;
  nativePanel.hass=facade;
 }
 async function openVerifiedOriginal(entity,current,verify,editorId=null){
  if(!current())return 'unavailable';
  let tab;
  try{tab=window.open('about:blank','_blank');if(tab)tab.opener=null;}
  catch{try{tab?.close();}catch{}tab=null;}
  if(!tab)return 'blocked';
  try{
   const meta=tab.document.createElement('meta');meta.name='referrer';meta.content='no-referrer';
   tab.document.head.append(meta);tab.document.body.textContent='Aktuelle Zuordnung in Home Assistant wird geprüft …';
   if(!await verify()||!current()||tab.closed){
    if(!tab.closed)tab.close();
    return 'unavailable';
   }
   const target=new URL(editorId===null?'/':'/config/automation/edit/'+encodeURIComponent(editorId),location.origin);
   if(editorId===null){target.searchParams.set('more-info-entity-id',entity);target.searchParams.set('more-info-view','info');}
   const link=tab.document.createElement('a');link.href=target.href;link.rel='noopener noreferrer';
   link.referrerPolicy='no-referrer';tab.document.body.append(link);link.click();
   return 'opened';
  }catch{if(!tab.closed)tab.close();return 'unavailable';}
 }
 function clearStockView(){
  const current=stockView;stockView=null;current?.dispose?.();
  current?.section.remove();
 }
 let zoneNav,zoneNavOverview,zoneNavList,zoneNavStatus,zoneNavPending,zoneNavFacade;
 let zoneNavRows=new Map();
 function markNativeZoneSidebar(){
  if(!zoneNavList)return;
  const anchor=view==='native-zones'?nativePanel?.workspaceLocation?.()?.anchor:null;
  if(view==='native-zones'&&zoneNavOverview){
   if(anchor)zoneNavOverview.removeAttribute('aria-current');
   else zoneNavOverview.setAttribute('aria-current','page');
  }
  for(const item of zoneNavList.querySelectorAll('button')){
   if(item.dataset.zoneAnchor===anchor)item.setAttribute('aria-current','location');
   else item.removeAttribute('aria-current');
  }
 }
 function updateNativeZoneSidebar(facade,rows){
  if(!zoneNavList||facade!==nativeFacade||!facade?.connection?.connected)return;
  const clean=new Map();
  for(const row of Array.isArray(rows)?rows.slice(0,128):[]){
   if(typeof row?.anchor==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(row.anchor)&&
       typeof row.name==='string'&&row.name.trim()&&!clean.has(row.anchor)){
    const name=M.zoneNavigationName(M.zoneNavigationName(row.name).slice(0,120));if(name)clean.set(row.anchor,name);
   }
  }
  const changed=zoneNavFacade!==facade||JSON.stringify([...clean])!==JSON.stringify([...zoneNavRows]);
  zoneNavFacade=facade;zoneNavRows=clean;
  zoneNavStatus.textContent=clean.size?'':'Keine bestätigten Habitus-Zonen.';
  if(changed){
   zoneNavList.replaceChildren();
   for(const [anchor,name] of clean){
    // Legacy workspace names may come from the zone's presence helper.
    const label=name;
    const row=E('li'),item=B(label,()=>jumpNativeSidebarZone(facade,anchor));
    item.dataset.zoneAnchor=anchor;row.append(item);zoneNavList.append(row);
   }
  }
  markNativeZoneSidebar();
 }
 function clearNativeZoneSidebar(){
  zoneNavPending=null;zoneNavFacade=null;zoneNavRows.clear();
  zoneNavList?.replaceChildren();
  if(zoneNavStatus)zoneNavStatus.textContent='Mit Home Assistant verbinden, um die Zonen zu lesen.';
 }
 function loadNativeZoneSidebar(){
  const facade=nativeFacade;
  if(!zoneNav?.open||!facade?.connection?.connected||zoneNavFacade===facade||zoneNavPending===facade)return;
  if(facade.panelContract.mode!=='native'){
   zoneNavStatus.textContent=facade.panelContract.mode==='stock'?'Nur lesen: Bestand in der Zonenansicht ausdrücklich laden.':
    facade.panelContract.mode==='pending'?'PilotSuite-Anbindung wird geprüft …':'PilotSuite-Anbindung nicht bestätigt.';
   return;
  }
  if(Array.isArray(facade.panelContract.initialZones)){
   const rows=facade.panelContract.initialZones;facade.panelContract.initialZones=null;
   updateNativeZoneSidebar(facade,rows);return;
  }
  zoneNavPending=facade;zoneNavStatus.textContent='Habitus-Zonen werden gelesen …';
  void facade.callWS({type:'pilotsuite_single_action/workspace'}).then(data=>{
   if(zoneNavPending===facade)updateNativeZoneSidebar(facade,data?.zones);
  },()=>{
   if(zoneNavPending===facade&&nativeFacade===facade)zoneNavStatus.textContent='Zonen konnten nicht gelesen werden. Menü erneut öffnen.';
  }).finally(()=>{if(zoneNavPending===facade)zoneNavPending=null;});
 }
 function jumpNativeSidebarZone(facade,anchor){
  if(facade!==nativeFacade||!facade?.connection?.connected||!nativePanel?.isConnected||!zoneNavRows.has(anchor))return;
  if(dirty()){say('Offene Änderungen zuerst speichern oder abbrechen.');return;}
  if(view==='native-zones')nativePanel.selectWorkspaceLocation(anchor);
  else{
   if(!navigate('native-zones',{focus:true,hash:false,nativeZone:{anchor,room:null}}))return;
   history.pushState(zoneHistory('native-zones',{anchor,room:null}),'','#ps-native-zones');
  }
  markNativeZoneSidebar();
  if(smallScreen.matches)setMenu(false);
 }

 let connectionStatusNode, connectionHintNode, backgroundStatusNode, connectionSection, zoneEditorMenuLink, zoneLabelsMenuLink;
 const exactZone=anchor=>typeof anchor==='string'&&/^binary_sensor[.][a-z0-9_]{1,128}$/.test(anchor)?anchor:null;
 const appScopedEditor=()=>nativeFacade?.connection?.connected===true&&
  nativeFacade.panelContract.mode==='native'&&nativeFacade.panelContract.borrowedOriginalOnly!==true&&
  (nativeFacade.panelContract.legacy===true||nativeFacade.panelContract.nativeEntry===true);
 const nativeLabelAdminAvailable=()=>nativeFacade?.connection?.connected===true&&nativeFacade.user?.is_admin===true;
 let sceneEditorHandoff,sceneEditorLink,nativeRulesSection=null;
 const sceneEditorHandoffAvailable=()=>((view==='native-rules'&&nativeRulesSection!=='rules')||view==='native-scenes')&&!nativeHost?.hidden&&nativeLabelAdminAvailable()&&
  (nativeFacade.panelContract.mode==='stock'||
   nativeFacade.panelContract.mode==='native'&&nativeFacade.panelContract.legacy===true);
 function updateSceneEditorHandoff(){
  if(!sceneEditorHandoff)return;
  const available=sceneEditorHandoffAvailable();
  sceneEditorHandoff.hidden=!available;
  if(available)sceneEditorLink.href='/config/scene/dashboard';
  else sceneEditorLink.removeAttribute('href');
 }
 function updateZoneEditorMenu(){
  if(zoneLabelsMenuLink){
   const inPanel=nativeLabelAdminAvailable()&&appScopedEditor();
   zoneLabelsMenuLink.hidden=!inPanel;
   zoneLabelsMenuLink.removeAttribute('target');zoneLabelsMenuLink.removeAttribute('rel');
   zoneLabelsMenuLink.title='Labels im PilotSuite-Zonen-Editor öffnen.';
   if(inPanel)zoneLabelsMenuLink.href='#ps-native-editor';
   else zoneLabelsMenuLink.removeAttribute('href');
  }
  if(!zoneEditorMenuLink)return;
  const mode=nativeFacade?.connection?.connected===true?nativeFacade.panelContract.mode:null;
  zoneEditorMenuLink.removeAttribute('target');zoneEditorMenuLink.removeAttribute('rel');
  if(appScopedEditor()){
   zoneEditorMenuLink.textContent='Geräte verwalten';
   zoneEditorMenuLink.href='#ps-native-editor';
  }else if(mode==='native'){
   zoneEditorMenuLink.removeAttribute('aria-current');
   zoneEditorMenuLink.textContent='Habitus-Zonen öffnen (Editor nicht verfügbar)';
   zoneEditorMenuLink.href='#ps-native-zones';
  }else{
   zoneEditorMenuLink.removeAttribute('aria-current');
   zoneEditorMenuLink.textContent=mode==='stock'?'Zonenbestand lesen':'Habitus-Zonen öffnen';
   zoneEditorMenuLink.href=directAppOverview?'#ps-cockpit':'#ps-native-zones';
  }
 }
 function updateMaintenanceAttestation(){
  const frame=appUtility?.route==='maintenance'?appUtility.frame:null;
  if(!frame)return;
  const contract=nativeFacade?.connection?.connected===true?nativeFacade.panelContract:null;
  const status=contract?.mode==='native'&&contract.legacy!==true?contract.nativeStatus:null;
  frame.dataset.psNativeState=status?'confirmed':contract?.mode==='native'?'legacy':'unknown';
  if(status){frame.dataset.psNativeVersion=status.version;frame.dataset.psNativeProtocol=String(status.protocol);}
  else{delete frame.dataset.psNativeVersion;delete frame.dataset.psNativeProtocol;}
  frame.dataset.psNativeBuildState=typeof M.nativeBuildDiagnosis==='function'?M.nativeBuildDiagnosis(status):'unknown';
  if(status?.backendBuild&&/^[a-f0-9]{64}$/.test(status.backendBuild))frame.dataset.psNativeBuild=status.backendBuild;
  else delete frame.dataset.psNativeBuild;
  if(typeof M.nativeBuild?.backend==='string'&&/^[a-f0-9]{64}$/.test(M.nativeBuild.backend))frame.dataset.psExpectedNativeBuild=M.nativeBuild.backend;
  else delete frame.dataset.psExpectedNativeBuild;
  // Same-origin presentation only. No credentials, scope or request dispatch.
  try{frame.contentDocument?.dispatchEvent(new Event('ps-native-attestation'));}catch{}
 }
 function updateConnectionSettings(){
  updateZoneEditorMenu();updateSwaggerHandoff();updateSceneEditorHandoff();updateMaintenanceAttestation();
  if(!connectionStatusNode)return;
  const connected=nativeFacade?.connection?.connected===true;
  const summary=M.appConnectionSummary(connected,dashboardStatus);
  connectionStatusNode.textContent=summary.session;
  if(backgroundStatusNode.textContent!==summary.background)backgroundStatusNode.textContent=summary.background;
  const access=connected?nativeFacade.panelContract:null;
  if(!access){
   connectionHintNode.textContent='Zum Anzeigen und Bedienen deiner Zonen mit Home Assistant verbinden.';
  }else if(access.mode==='native'){
   connectionHintNode.textContent=access.borrowedOriginalOnly===true?'Bestehende Home-Assistant-Sitzung: Zonen lesen und HA-Originaldialoge öffnen. Weitere PilotSuite-Funktionen sind hier noch nicht bestätigt.':access.legacy===true
    ?'Ältere PilotSuite-Anbindung erkannt. Verfügbare Funktionen und Bedienelemente hängen von dieser Anbindung und den Rechten deines Home-Assistant-Kontos ab.'
    :'Neuere PilotSuite-Anbindung erkannt. Verfügbare Bedienelemente hängen von der jeweiligen Funktion und den Rechten deines Home-Assistant-Kontos ab.';
  }else if(access.mode==='stock'){
   connectionHintNode.textContent='Home Assistant ohne erkannte PilotSuite-Anbindung. Der Bestand bleibt lesbar; Steuerung in PilotSuite ist nicht verfügbar.';
  }else{
   connectionHintNode.textContent=access.mode==='pending'?'Die PilotSuite-Anbindung wird geprüft …':
    'Die PilotSuite-Anbindung konnte nicht bestätigt werden. Keine Steuerung verfügbar.';
  }
 }
 const nativeBase=location.origin+location.pathname;
 const oauthClient=nativeBase;
 function randomUrl(n){
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
 }
 const popupStatePrefix='pilot-'; // Only the authorization code crosses the same-origin window boundary.
 let nativeAuthWindow=null,nativeAuthInFlight=false,nativePopupAttempt=null;
 const nativeBootstrapTypes=new Set(['auth/current_user','subscribe_events','get_config','get_states']);
 const nativeBootstrapTimeout=12000,nativeRequestTimeout=45000;
 const transientNativeClose=new Set([1001,1006,1012,1013]);
 function validNativeToken(value){return typeof value==='string'&&value.length>0&&value.length<=16384;}
 function readNativeToken(reply){
  if(!validNativeToken(reply?.access_token)||!Number.isFinite(reply.expires_in)||reply.expires_in<=0||reply.expires_in>86400)
   throw Error('Home-Assistant-Sitzung nicht bestätigt.');
  return {access:reply.access_token,expires:Date.now()+reply.expires_in*1000,
   refresh:validNativeToken(reply.refresh_token)?reply.refresh_token:null};
 }
 function forgetNativeSession(){
  if(nativeSession){nativeSession.access=null;nativeSession.refresh=null;nativeSession=null;}
 }
 function cancelNativeRecovery(){
  const recovery=nativeRecovery;nativeRecovery=null;
  if(recovery){recovery.controller.abort();if(nativeConnecting===recovery.pending)nativeConnecting=null;forgetNativeSession();}
 }
 async function nativeTokenRequest(params,signal){
  const controller=new AbortController(),cancel=()=>controller.abort();
  signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
  const timer=setTimeout(cancel,nativeBootstrapTimeout);
  try{
   const reply=await fetch('/auth/token',{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
    signal:controller.signal,body:new URLSearchParams(params)});
   if(!reply.ok)throw Error('Home-Assistant-Anmeldung nicht bestätigt.');
   return readNativeToken(await reply.json());
  }catch{throw Error('Home-Assistant-Sitzung nicht bestätigt. Bitte neu verbinden.');}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
 }
 async function exchangeNativeAuth(code,verifier,signal){
  if(signal?.aborted)throw Error('Home-Assistant-Anmeldung beendet.');
  cancelNativeRecovery();forgetNativeSession();
  const own=await nativeTokenRequest({grant_type:'authorization_code',code,client_id:oauthClient,code_verifier:verifier},signal);
  try{
   if(signal?.aborted)throw Error('Home-Assistant-Anmeldung beendet.');
   const facade=await nativeSocket(own.access,{signal});
   if(signal?.aborted||!facade.connection.connected){
    nativeSocketClosers.get(facade)?.();throw Error('Home-Assistant-Sitzung nicht bestätigt.');
   }
   nativeSession={...own,origin:location.origin,client:oauthClient,actor:facade.user.id,attempts:[]};return facade;
  }finally{own.access=null;own.refresh=null;}
 }
 function nativeRecoveryCurrent(recovery){
  return recovery===nativeRecovery&&nativeSession===recovery.session&&!recovery.controller.signal.aborted&&
   view===recovery.route&&!appUtility&&location.origin===recovery.session.origin&&oauthClient===recovery.session.client;
 }
 function continueNativeRecovery(){
  const recovery=nativeRecovery;
  if(!recovery||recovery.pending||document.hidden||!nativeRecoveryCurrent(recovery))return;
  const session=recovery.session,signal=recovery.controller.signal;
  recovery.pending=(async()=>{
   try{
    // Only the app's own, still valid access grant is reused. Refresh is
    // performed once only when its known expiry requires it, never on a denial.
    if(session.expires<=Date.now()+5000){
     if(!session.refresh)throw Error('Sitzung abgelaufen.');
     const fresh=await nativeTokenRequest({grant_type:'refresh_token',client_id:session.client,refresh_token:session.refresh},signal);
     if(!nativeRecoveryCurrent(recovery)||document.hidden)throw Error('Sitzung geändert.');
     session.access=fresh.access;session.expires=fresh.expires;if(fresh.refresh)session.refresh=fresh.refresh;
     fresh.access=null;fresh.refresh=null;
    }
    if(!nativeRecoveryCurrent(recovery)||document.hidden||!validNativeToken(session.access))throw Error('Sitzung geändert.');
    const facade=await nativeSocket(session.access,{expectedActor:session.actor,signal});
    if(!nativeRecoveryCurrent(recovery)||document.hidden||!facade.connection.connected){nativeSocketClosers.get(facade)?.();throw Error('Sitzung geändert.');}
    nativeRecovery=null;nativeAuthError=null;nativeCloseDetail=null;return facade;
   }catch{
    if(nativeRecovery===recovery){nativeRecovery=null;recovery.controller.abort();forgetNativeSession();nativeAuthError='Home-Assistant-Verbindung konnte nicht wiederhergestellt werden. Bitte neu verbinden.';}
    return null;
   }
  })();
  nativeConnecting=recovery.pending;
  if(Object.hasOwn(nativeRoutes,view))void openNativeView(view,recovery.location);
 }
 function beginNativeRecovery(code){
  const session=nativeSession;
  if(!session||!transientNativeClose.has(code)||!Object.hasOwn(nativeRoutes,view)||appUtility||
     session.origin!==location.origin||session.client!==oauthClient){forgetNativeSession();return false;}
  const now=Date.now();session.attempts=session.attempts.filter(at=>now-at<300000);
  if(session.attempts.length>=2){forgetNativeSession();return false;}
  session.attempts.push(now);
  nativeRecovery={session,route:view,location:authReturnLocation(view,nativeLocation(view)),controller:new AbortController(),pending:null};
  nativeAuthError='Home-Assistant-Verbindung getrennt. Bestehende Sitzung wird erneut geprüft.';
  // A backgrounded WebView waits until visible rather than starting a loop.
  if(document.hidden)nativeHost?.replaceChildren(E('p','Home-Assistant-Verbindung wird bei Rückkehr geprüft …'));
  else continueNativeRecovery();return true;
 }

 function popupAuthorization(popup,state,authorize,signal){
  return new Promise((resolve,reject)=>{
   let poll,timer,settled=false;
   const finish=(error,code)=>{
    if(settled)return;settled=true;
    window.removeEventListener('message',onMessage);signal?.removeEventListener('abort',cancel);clearInterval(poll);clearTimeout(timer);
    try{if(!popup.closed)popup.close();}catch{}
    if(error)reject(error);else resolve(code);
   };
   const cancel=()=>finish(Error('Home-Assistant-Anmeldung beendet.'));
   const onMessage=event=>{
    if(event.source!==popup||event.origin!==location.origin||event.data?.type!=='pilotsuite-auth-code'||event.data.state!==state)return;
    const code=event.data.code;
    if(typeof code!=='string'||!code||code.length>4096)finish(Error('Home-Assistant-Anmeldung nicht bestätigt.'));
    else finish(null,code);
   };
   if(signal?.aborted){cancel();return;}
   window.addEventListener('message',onMessage);signal?.addEventListener('abort',cancel,{once:true});
   poll=setInterval(()=>{if(popup.closed)finish(Error('Anmeldefenster geschlossen. Bitte neu verbinden.'));},500);
   timer=setTimeout(()=>finish(Error('Anmeldung abgelaufen. Bitte neu verbinden.')),600000);
   try{popup.location.assign(authorize.href);}catch{finish(Error('Home-Assistant-Anmeldefenster nicht erreichbar.'));}
  });
 }
 // Pagehide is terminal for this originating popup attempt, including a
 // suspended/restored document. In-document navigation remains unchanged.
 function cancelNativePopupAuth(){
  const attempt=nativePopupAttempt;if(!attempt)return;
  nativePopupAttempt=null;nativeAuthWindow=null;nativeAuthInFlight=false;
  attempt.controller.abort();
  try{if(!attempt.popup.closed)attempt.popup.close();}catch{}
 }
 // The marked Home Assistant iOS WebView sends new-window requests to
 // its browser handler and returns no popup to the originating document.
 // A UA marker only suppresses this unsupported UX; it grants no access.
 function companionClientMarked(){
  const ua=globalThis.navigator?.userAgent;
  return typeof ua==='string'&&ua.includes('Home Assistant/')&&ua.includes(' Mobile/HomeAssistant, like Safari');
 }
 function companionEmbeddedPopupUnavailable(){return window.top!==window&&companionClientMarked();}
 function ordinaryStandaloneNativeAuth(){
  return ingressNative&&globalThis.isSecureContext===true&&!!globalThis.crypto?.subtle&&
   !companionClientMarked()&&!borrowedAppFrame()&&(window.top===window||canNativeSessionHandoff());
 }
 const companionPopupNotice='Die Home-Assistant-iOS-App leitet neue Fenster aus dieser Ansicht heraus. Wir öffnen kein weiteres Fenster und wechseln nicht automatisch. Nutze die PilotSuite-Zonenübersicht. Falls diese nicht verfügbar ist, öffne Home Assistant bewusst im normalen Browser über HTTPS und rufe dort dieselbe PilotSuite-App auf.';
 async function startNativeAuth(){
  if(companionEmbeddedPopupUnavailable())throw Error(companionPopupNotice);
  if(!ingressNative||globalThis.isSecureContext!==true||!crypto.subtle)throw Error('Für die sichere Home-Assistant-Anmeldung ist HTTPS erforderlich.');
  if(borrowedAppFrame()||(window.top!==window&&!canNativeSessionHandoff()))throw Error('Für diese App-Ansicht wird kein zusätzliches Anmeldefenster geöffnet. Nutze die PilotSuite-Zonenübersicht.');
  if(nativeAuthInFlight){if(nativeAuthWindow&&!nativeAuthWindow.closed)nativeAuthWindow.focus();return;}
  const embedded=window.top!==window;
  // Home Assistant's authorize screen needs the query string of a top-level window.
  // Reserve a fresh window in the click event, before the asynchronous SHA-256 step.
  const popup=embedded?window.open('about:blank','_blank','popup'):null;
  if(embedded&&!popup)throw Error('Bitte erlaube das Anmeldefenster für Home Assistant und versuche es erneut. Falls das in der Home-Assistant-App nicht möglich ist, öffne Home Assistant im normalen Browser über HTTPS und rufe dort PilotSuite auf.');
  const attempt=popup?{popup,controller:new AbortController()}:null;
  nativeAuthInFlight=true;if(attempt){nativeAuthWindow=popup;nativePopupAttempt=attempt;}
  const current=()=>!attempt||nativePopupAttempt===attempt&&!attempt.controller.signal.aborted;
  try{
   const state=(popup?popupStatePrefix:'')+randomUrl(24),verifier=randomUrl(32);
   const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
   if(!current())return;
   const challenge=btoa(String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
   const url=new URL('/auth/authorize',location.origin);
   url.search=new URLSearchParams({response_type:'code',client_id:oauthClient,redirect_uri:nativeBase,state,code_challenge:challenge,code_challenge_method:'S256'});
   if(!popup){
    sessionStorage.setItem(nativeAuthKey,JSON.stringify({state,verifier,returnTo:view,base:nativeBase,expiry:Date.now()+600000,
      returnLocation:authReturnLocation(view,nativeLocation(view))}));
    location.assign(url.href);
    return;
   }
   const signal=attempt.controller.signal,code=await popupAuthorization(popup,state,url,signal);
   if(!current())return;
   const facade=await exchangeNativeAuth(code,verifier,signal);
   if(!current()){nativeSocketClosers.get(facade)?.();return;}
   nativeFacade=facade;nativeAuthError=null;nativeCloseDetail=null;updateConnectionSettings();
   if(Object.hasOwn(nativeRoutes,view))await openNativeView(view);
  }catch(error){if(current())throw error;}
  finally{
   if(!attempt||nativePopupAttempt===attempt){nativePopupAttempt=null;nativeAuthInFlight=false;nativeAuthWindow=null;}
   if(popup)try{if(!popup.closed)popup.close();}catch{}
  }
 }
 async function resumeNativeAuth(){
  if(!ingressNative)return null;
  const query=new URLSearchParams(location.search);
  if(!query.has('code')&&!query.has('error'))return null;
  const state=query.get('state'),code=query.get('code');
  if(state?.startsWith(popupStatePrefix)){
   history.replaceState(null,'',location.pathname);
   if(window.top!==window||!window.opener)throw Error('Bitte starte die Anmeldung aus der PilotSuite.');
   // Only the originating app accepts this one-use code; both origin and window are checked there.
   window.opener.postMessage({type:'pilotsuite-auth-code',state,code},location.origin);
   return null;
  }
  let draft;
  try{draft=JSON.parse(sessionStorage.getItem(nativeAuthKey)||'null');}catch{draft=null;}
  finally{try{sessionStorage.removeItem(nativeAuthKey);}catch{}}
  const correlated=draft?.base===nativeBase&&Object.hasOwn(nativeRoutes,draft.returnTo)&&
   Number.isFinite(draft.expiry)&&draft.expiry>=Date.now()&&typeof draft.state==='string'&&!!draft.state&&state===draft.state;
  const returned=correlated?draft.returnTo:null;
  // A correlated rejection restores only navigation (never credentials or access).
  // The pending verifier above is consumed on both outcomes; retry remains explicit.
  const picked=returned?authReturnLocation(returned,draft.returnLocation):null;
  const historyLocation=picked?(returned==='native-zones'?{psNativeZone:picked}:
   returned==='native-editor'?{psNativeEditor:picked}:
   returned==='native-settings'?{psNativeSettings:picked}:
   ['native-rules','native-scenes'].includes(returned)?{psNativeRules:picked}:{psNativeSensor:picked}):null;
  history.replaceState(historyLocation,'',location.pathname+(returned?'#ps-'+returned:''));
  if(!correlated||query.has('error')||typeof code!=='string'||!code||code.length>4096)
   throw Error('Home-Assistant-Anmeldung nicht bestätigt.');
  return await exchangeNativeAuth(code,draft.verifier);
 }
 // One physical registry event set per current authenticated App socket.
 // Consumer callbacks retain their existing filters; the Brain consumer
 // receives only an invalidation, never registry event contents.
 function createSharedRegistryWatch(start,isCurrent){
  let hub=null;
  const stopHub=value=>{
   if(!value||value.stopped)return;
   value.stopped=true;if(hub===value)hub=null;value.listeners.clear();value.settle(false);
   try{value.physical?.stop();}catch{}
  };
  const join=invalidate=>{
   if(typeof invalidate!=='function'||!isCurrent())return {ready:Promise.resolve(false),current:()=>false,stop(){}};
   let value=hub,fresh=!value;
   if(fresh){let settle;const ready=new Promise(resolve=>{settle=resolve;});
    value={listeners:new Set(),physical:null,ready,settle,stopped:false,confirmed:false};hub=value;}
   const listener={invalidate};value.listeners.add(listener);let stopped=false;
   if(fresh){
    try{
     const physical=start((type,data)=>{
      if(hub!==value||value.stopped)return;
      if(!isCurrent()){stopHub(value);return;}
      for(const row of [...value.listeners])if(value.listeners.has(row))try{row.invalidate(type,data);}catch{}
     });
     value.physical=physical;
     // A consumer can synchronously withdraw while a physical watch starts.
     if(value.stopped)try{physical?.stop();}catch{}
     void Promise.resolve(physical?.ready).then(ok=>{
      if(ok!==true||hub!==value||value.stopped||!isCurrent()){stopHub(value);return;}value.confirmed=true;value.settle(true);
     },()=>stopHub(value));
    }catch{stopHub(value);}
   }
   const current=()=>{
    if(stopped||hub!==value||value.stopped||!value.listeners.has(listener))return false;
    if(!isCurrent()){stopHub(value);return false;}
    return value.confirmed;
   };
   return {ready:value.ready.then(ok=>ok&&current()),current,stop(){
    if(stopped)return;stopped=true;value.listeners.delete(listener);if(!value.listeners.size)stopHub(value);
   }};
  };
  return {join,stop:()=>stopHub(hub)};
 }
 async function nativeSocket(access,{expectedActor=null,signal}={}){
  if(signal?.aborted)throw Error('Home-Assistant-Sitzung nicht bestätigt.');
  const conn=new EventTarget();conn.connected=false;
  const socket=new WebSocket(location.origin.replace(/^http/,'ws')+'/api/websocket');
  let serial=0,subscribeId=null,authReady,authFailed,facade,authorizationRejected=false;
  const pending=new Map(),buffer=[],registryHooks=new Map();
  const registryAuthorityCurrent=()=>conn.connected&&!!facade&&facade===nativeFacade&&typeof facade.user?.id==='string'&&facade.user.id===registryActor&&facade.user.is_admin===true;
  const registryWatch=createSharedRegistryWatch(invalidate=>watchRegistryTypes(['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated'],invalidate),registryAuthorityCurrent);
  let registryActor=null,registryDrain=null;
  let historyStreamComplete=true,habitusSession=null,habitusFactory=null;
  const complete=new Promise((ok,no)=>{authReady=ok;authFailed=no;});
  const abort=()=>socket.close();signal?.addEventListener('abort',abort,{once:true});
  const authDeadline=setTimeout(()=>{authFailed(Error('Home-Assistant-Verbindung nicht bestätigt.'));socket.close();},8000);
  socket.onclose=event=>{
   clearTimeout(authDeadline);signal?.removeEventListener('abort',abort);access=null;conn.connected=false;authFailed(Error('Home-Assistant-Verbindung getrennt.'));
   for(const slot of pending.values()){clearTimeout(slot.timer);slot.reject(Error('Verbindung getrennt. Kein Neuversuch.'));}
   pending.clear();registryWatch.stop();registryHooks.clear();habitusSession?.cancel();conn.dispatchEvent(new Event('disconnected'));
   if(facade&&facade===nativeFacade){
    const code=event?.code;
    if(facade===nativeFacade)nativeCloseDetail=code===1006?'WebSocket unerwartet getrennt (1006). Der Browser kennt den Grund nicht.':
     code===1000?'WebSocket normal geschlossen (1000).':
     code===1001?'WebSocket-Endpunkt nicht mehr verfügbar (1001).':
     code===1012?'WebSocket meldet einen Dienstneustart (1012).':
     'Der WebSocket dieser Ansicht wurde geschlossen. Eine abgelaufene Anmeldung ist damit nicht bestätigt.';
    if(deferredNativeRender===facade)deferredNativeRender=null;clearStockView();clearNativeZoneSidebar();nativeFacade=null;nativePanel=null;nativeConnecting=null;updateConnectionSettings();
    nativeAuthError='Home-Assistant-Verbindung getrennt. Bitte neu verbinden.';
    if(authorizationRejected)forgetNativeSession();
    if(!beginNativeRecovery(code)&&Object.hasOwn(nativeRoutes,view))void openNativeView(view);
   }
  };
  socket.onmessage=event=>{
   let m;try{m=JSON.parse(event.data);}catch{return;}
   if(m.type==='auth_required'&&access){socket.send(JSON.stringify({type:'auth',access_token:access}));access=null;return;}
   if(m.type==='auth_invalid'){authorizationRejected=true;socket.close();return;}
   if(m.type==='auth_ok'){clearTimeout(authDeadline);conn.connected=true;authReady();return;}
   if(m.type==='result'&&pending.has(m.id)){const slot=pending.get(m.id);pending.delete(m.id);clearTimeout(slot.timer);if(m.success)slot.resolve(m.result);else slot.reject(Object.assign(Error(m.error?.message||'Home Assistant hat den Auftrag abgelehnt.'),{code:m.error?.code}));return;}
   if(m.type==='event'&&registryHooks.has(m.id)){
    // Generic watchers invalidate on any notice; a scoped camera watcher
    // examines only the exact dependency identifiers in this one event.
    registryHooks.get(m.id).invalidate(m.event?.data);return;
   }
   if(m.type==='event'&&m.id===subscribeId){
    const row=m.event?.data;
    if(typeof row?.entity_id!=='string'){historyStreamComplete=false;habitusSession?.cancel();return;}
    if(!facade){if(buffer.length<4000)buffer.push(row);else historyStreamComplete=false;return;}
    habitusSession?.stateChanged(row);
    facade.states={...facade.states};if(row.new_state)facade.states[row.entity_id]=row.new_state;else delete facade.states[row.entity_id];
    syncNativeRender(facade,{defer:true});
    if(facade.panelContract.mode==='stock')conn.dispatchEvent(new CustomEvent('stock-state-available',{detail:row.entity_id}));
   }
  };
  function call(message,registryHook=null){
   if(!conn.connected)return Promise.reject(Error('Keine bestätigte Home-Assistant-Verbindung.'));
   const id=++serial;
   if(message.type==='subscribe_events'&&message.event_type==='state_changed')subscribeId=id;
   if(registryHook)registryHooks.set(id,registryHook);
   return new Promise((resolve,reject)=>{
    // Only the overview aggregate owns a bounded physical single-flight lease
    // in the panel. Its 15s presentation expiry is not a transport cancellation.
    // Retain this exact pending socket ID until actual result or disconnect.
    const aggregate=message.type==='pilotsuite_single_action/brain_overview_active_paths'&&!registryHook;
    const timer=aggregate?null:setTimeout(()=>{
     pending.delete(id);
     if(registryHooks.delete(id)&&conn.connected)void call({type:'unsubscribe_events',subscription:id}).catch(()=>{});
     reject(Object.assign(Error('Keine rechtzeitige Antwort von Home Assistant. Kein automatischer Neuversuch.'),{code:'timeout'}));
    },registryHook||nativeBootstrapTypes.has(message.type)?nativeBootstrapTimeout:nativeRequestTimeout);
    pending.set(id,{resolve:registryHook?()=>resolve(id):resolve,reject:error=>{
     clearTimeout(timer);registryHooks.delete(id);reject(error);
    },timer});
    try{socket.send(JSON.stringify({...message,id}));}
    catch(error){clearTimeout(timer);pending.delete(id);registryHooks.delete(id);reject(error);}
   });
  }
  function watchHabitusRegistry(invalidate){return registryWatch.join(invalidate);}
  function watchRegistryTypes(types,invalidate){
   // A stopped logical owner must not overlap a replacement physical set.
   // A prior subscribe may already be registered in HA while its ACK is late.
   // Fence every generation on its predecessor's exact removal receipts.
   const prior=registryDrain;let settleDrain,settleReady;
   registryDrain=new Promise(resolve=>{settleDrain=resolve;});
   const ready=new Promise(resolve=>{settleReady=resolve;});
   const ids=new Set(),removals=[];let stopped=false,settled=false,finished=false,certain=true;
   const remove=id=>{
    const active=registryHooks.delete(id);
    if(!active||!conn.connected){certain=false;return;}
    removals.push(call({type:'unsubscribe_events',subscription:id}).then(()=>true,()=>false));
   };
   const finish=()=>{
    if(!stopped||!settled||finished)return;
    finished=true;
    void Promise.all(removals).then(results=>settleDrain(certain&&results.every(ok=>ok===true)));
   };
   const stop=()=>{
    if(stopped)return;
    stopped=true;settleReady(false);for(const id of ids)remove(id);ids.clear();finish();
   };
   const start=priorCleared=>{
    if(priorCleared!==true||!conn.connected){certain=false;settled=true;stop();finish();return false;}
    if(stopped||!registryAuthorityCurrent()){settled=true;stop();finish();return false;}
    return Promise.all(types.map(event_type=>call({type:'subscribe_events',event_type},{invalidate:data=>{
     if(!stopped)invalidate(event_type,data);
    }}).then(id=>{if(stopped)remove(id);else ids.add(id);return true;},error=>{
     // A definite stock rejection created no subscription. Timeout or an
     // unexpected/unknown transport result cannot prove physical cleanup.
     if(!conn.connected||!['unauthorized','invalid_format'].includes(error?.code))certain=false;
     stop();return false;
    }))).then(results=>{settled=true;finish();settleReady(!stopped&&results.every(ok=>ok===true));});
   };
   void Promise.resolve(prior?prior.then(start):start(true));
   return {ready,stop};
  }
  function watchHistoricalPinScope({anchor,rule,nonce},invalidate){
   return watchFixedNotice({type:'pilotsuite_single_action/historical_pin_watch',anchor,rule,nonce},invalidate);
  }
  function watchSceneAftercheckScope({anchor,entity,revision,aftercheck_id},invalidate){
   return watchFixedNotice({type:'pilotsuite_single_action/scene_aftercheck_watch',anchor,entity,revision,aftercheck_id},invalidate);
  }
  function watchFixedNotice(message,invalidate){
   let stopped=false,subscription=null;
   const remove=id=>{if(registryHooks.delete(id)&&conn.connected)void call({type:'unsubscribe_events',subscription:id}).catch(()=>{});};
   const stop=()=>{if(stopped)return;stopped=true;if(subscription!==null)remove(subscription);};
   const ready=call(message,{invalidate:()=>{
    if(!stopped){stop();invalidate();}
   }}).then(id=>{subscription=id;if(stopped){remove(id);return false;}return true;},()=>{stop();return false;});
   return {ready,stop};
  }
  try{
   await complete;
   const user=await call({type:'auth/current_user'});
   if(user?.is_admin!==true)throw Error('PilotSuite-Zonen sind in diesem Ingress-Panel nur für Administrierende zugänglich.');
   if(typeof user.id!=='string'||!user.id||expectedActor!==null&&user.id!==expectedActor||signal?.aborted)throw Error('Home-Assistant-Sitzung nicht bestätigt.');
   registryActor=user.id;
   await call({type:'subscribe_events',event_type:'state_changed'});
   const [config,items]=await Promise.all([call({type:'get_config'}),call({type:'get_states'})]);
   // 0.1.7 rejects two newer optional workspace fields. Only a format
   // rejection of this exact read permits one reduced-schema retry; denied,
   // timed-out and action calls are never retried or rewritten.
   const panelContract={legacy:false,nativeEntry:false,nativeLightSwagger:false,mode:'pending',initialZones:null,discovery:null};
   const workspaceRead=message=>message?.type==='pilotsuite_single_action/workspace'&&
    ['include_device_scope','include_zone_membership_review'].some(field=>Object.hasOwn(message,field));
   const legacyRead=message=>{
    const {include_device_scope,include_zone_membership_review,...supported}=message;
    return supported;
   };
   const callWS=async message=>{
    if(!workspaceRead(message))return call(message);
    if(panelContract.legacy)return call(legacyRead(message));
    try{return await call(message);}
    catch(error){
     if(error?.code!=='invalid_format'||!conn.connected)throw error;
     const result=await call(legacyRead(message));
     if(result&&typeof result==='object'){panelContract.legacy=true;updateConnectionSettings();}
     return result;
    }
   };
   const validHabitus=()=>facade===nativeFacade&&conn.connected&&historyStreamComplete&&
    panelContract.mode==='native'&&panelContract.legacy===true&&!(document.hidden||appUtility);
   const getHabitusSession=async()=>{
    if(!validHabitus())return null;
    if(!habitusFactory)habitusFactory=import(new URL('assets/legacy-habitus-session.js',nativeBase).href).then(module=>{
     if(!validHabitus())return null;
     habitusSession=module.createLegacyHabitusSession({callWS,getState:id=>facade.states[id],
      isCurrent:validHabitus,watchRegistry:watchHabitusRegistry});
     return habitusSession;
    }).catch(()=>null);
    const session=await habitusFactory;
    if(!session)habitusFactory=null;
    return validHabitus()?session:null;
   };
   const brainEntityScope=({anchor,entity,isCurrent,helperIdentity,deviceIdentity}={},expectedView='native-brain')=>{
     const deviceOriginal=deviceIdentity!==undefined;
     if(deviceOriginal&&(expectedView!=='native-brain'||panelContract.legacy===true||!deviceIdentity||helperIdentity!==undefined||
       !/^(light|switch|fan|sensor|binary_sensor)[.][a-z0-9_]{1,128}$/.test(entity??'')||
       !['registry_id','owner_registry_id','device_id'].every(key=>typeof deviceIdentity[key]==='string'&&/^[a-f0-9]{32}$/.test(deviceIdentity[key]))||
       typeof deviceIdentity.label_id!=='string'||!/^[a-z0-9_]{1,128}$/.test(deviceIdentity.label_id)))return null;
     const helper=/^(input_boolean|input_number)[.][a-z0-9_]{1,128}$/.test(entity??'');
     if(helper&&(expectedView!=='native-brain'||panelContract.legacy===true||!helperIdentity||
       typeof helperIdentity.registry_id!=='string'||!/^[a-f0-9]{32}$/.test(helperIdentity.registry_id)||
       typeof helperIdentity.owner_registry_id!=='string'||!/^[a-f0-9]{32}$/.test(helperIdentity.owner_registry_id)||
       typeof helperIdentity.label_id!=='string'||!/^[a-z0-9_]{1,128}$/.test(helperIdentity.label_id)))return null;
     const sensor=/^(sensor|binary_sensor)[.][a-z0-9_]{1,128}$/.test(entity??'');
     const media=/^media_player[.][a-z0-9_]{1,128}$/.test(entity??'');
     const climate=/^climate[.][a-z0-9_]{1,128}$/.test(entity??'');
     const vacuum=/^vacuum[.][a-z0-9_]{1,128}$/.test(entity??'');
     const camera=/^camera[.][a-z0-9_]{1,128}$/.test(entity??'');
     const fan=/^fan[.][a-z0-9_]{1,128}$/.test(entity??'');
     if(!exactZone(anchor)||typeof entity!=='string'||(!/^(light|switch)[.][a-z0-9_]{1,128}$/.test(entity)&&
      (!(sensor||media||climate||vacuum||camera||fan||helper)||(panelContract.legacy===true&&!media))))
      return null;
     const current=()=>facade===nativeFacade&&conn.connected&&panelContract.mode==='native'&&
      historyStreamComplete&&view===expectedView&&!appUtility&&!document.hidden&&isCurrent?.()===true&&facade.states?.[entity]?.entity_id===entity&&
      (!helper||nativePanel?.isConnected&&nativePanel.ha===facade&&nativePanel.brainHelperStateCurrent(entity))&&
      (!deviceOriginal||panelContract.legacy!==true&&nativePanel?.isConnected&&nativePanel.ha===facade&&nativePanel.brainDeviceOriginalStateCurrent(entity));
     const verify=async(withCard=false)=>{
      const request={type:'pilotsuite_single_action/workspace',anchor,...((media||camera||helper||deviceOriginal)&&panelContract.legacy!==true?{include_device_scope:true}:{})};
      // A deliberately requested exact device Original must never fall back to
      // the legacy reduced workspace schema or to a second verification read.
      const data=await (deviceOriginal?call(request):callWS(request));
      if(!current()||typeof data?.zone!=='string'||!data.zone.trim())return false;
      if(deviceOriginal){
       const admitted=nativePanel.brainDeviceOriginalIdentity(data,anchor,deviceIdentity.device_id,entity);
       return !withCard&&!!admitted&&['registry_id','owner_registry_id','device_id','label_id'].every(key=>admitted[key]===deviceIdentity[key]);
      }
      if(helper){
       const admitted=nativePanel.brainDirectHelperIdentity(data,anchor,entity);
       return !withCard&&admitted?.registry_id===helperIdentity.registry_id&&admitted.label_id===helperIdentity.label_id&&admitted.owner_registry_id===helperIdentity.owner_registry_id;
      }
      if(media){
       if(panelContract.legacy===true){
        const matched=Array.isArray(data.members)&&data.members.filter(row=>row?.entity===entity).length===1;
        return matched&&(withCard?{anchor,entity,capabilities:{}}:true);
       }
       const match=Array.isArray(data.device_scope?.players)&&data.device_scope.players.filter(id=>id===entity).length===1;
       if(!match||!withCard)return match;
       const caps=data.device_scope.media_capabilities;
       return {anchor,entity,capabilities:caps&&Object.hasOwn(caps,entity)?caps[entity]:{}};
      }
      if(climate){
       const rows=panelContract.legacy!==true&&Array.isArray(data.thermostats)?data.thermostats.filter(row=>row?.entity===entity):[];
       if(rows.length!==1)return false;
       if(!withCard)return true;
       // Exact native inventory supplies the same revision used by the
       // ordinary Zone thermostat editor. A readable state alone never grants it.
       const revision=rows[0].revision;
       return {anchor,entity,...(typeof revision==='string'&&/^[a-f0-9]{64}$/.test(revision)?{climate:{entity,revision}}:{})};
      }
      if(camera)return panelContract.legacy!==true&&Array.isArray(data.device_scope?.cameras)&&
       data.device_scope.cameras.filter(id=>id===entity).length===1;
      if(vacuum){
       const rows=panelContract.legacy!==true&&Array.isArray(data.vacuums)?data.vacuums.filter(row=>row?.entity===entity):[];
       if(rows.length!==1)return false;
       if(!withCard)return true;
       const {revision,actions}=rows[0];
       // The current native inventory, not device location or shared service
       // membership, supplies an exact set of already authorized commands.
       const valid=typeof revision==='string'&&/^[a-f0-9]{64}$/.test(revision)&&Array.isArray(actions)&&
        actions.length<=3&&new Set(actions).size===actions.length&&actions.every(action=>['start','pause','return_to_base'].includes(action));
       return {anchor,entity,...(valid?{vacuum:{entity,revision,actions:[...actions]}}:{})};
      }
      const rows=sensor&&data?.sensors?.truncated===false?data.sensors.items:sensor?null:data?.members;
      return Array.isArray(rows)&&rows.filter(row=>row?.entity===entity).length===1;
     };
     return {current,verify};
   };
   // The app already owns this short-lived OAuth grant for its same-origin
   // HA WebSocket. Use it for exactly one scoped camera JPEG/PNG/WebP/AVIF
   // read, never expose it to component code, a URL, storage or another origin.
   const readScopedCameraSnapshot=async({anchor,entity,revision,signal,isCurrent,verifyAccess}={})=>{
    const session=nativeSession,expectedView=view;
    if(!['native-brain','native-zones'].includes(expectedView)||!exactZone(anchor)||
       !/^camera[.][a-z0-9_]{1,128}$/.test(entity??'')||typeof revision!=='string'||!revision||revision.length>200||
       !signal||typeof isCurrent!=='function')return null;
    const scope=brainEntityScope({anchor,entity,isCurrent},expectedView);
    const current=()=>scope?.current()===true&&panelContract.legacy!==true&&facade.user?.is_admin===true&&
     nativeSession===session&&session?.actor===facade.user.id&&session.origin===location.origin&&session.client===oauthClient&&
     session.expires>Date.now()&&validNativeToken(session.access)&&!signal.aborted;
    const attest=async()=>{
     if(!current())return false;
     const reply=await callWS({type:'pilotsuite_single_action/zone_camera_access',anchor,entity});
     return current()&&reply?.anchor===anchor&&reply.entity===entity&&reply.authorized===true&&reply.revision===revision&&
      (verifyAccess===undefined||typeof verifyAccess==='function'&&verifyAccess(reply)===true);
    };
    if(!current())return null;
    const controller=new AbortController(),cancel=()=>controller.abort();
    const timer=setTimeout(cancel,10000);signal.addEventListener('abort',cancel,{once:true});conn.addEventListener('disconnected',cancel,{once:true});
    let reader;
    try{
     if(!await attest()||controller.signal.aborted)return null;
     const response=await fetch('/api/camera_proxy/'+entity,{method:'GET',credentials:'omit',cache:'no-store',redirect:'error',
      referrerPolicy:'no-referrer',signal:controller.signal,headers:{Authorization:'Bearer '+session.access}});
     const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
     const length=response.headers.get('content-length'),limit=8000000;
     if(!response.ok||!current()||!['image/jpeg','image/png','image/webp','image/avif'].includes(type)||
        length!==null&&(!/^\d+$/.test(length)||Number(length)>limit)||!response.body)return null;
     reader=response.body.getReader();const chunks=[];let total=0;
     while(true){
      const part=await reader.read();if(part.done)break;
      if(!current()||controller.signal.aborted||!(part.value instanceof Uint8Array)||((total+=part.value.byteLength)>limit))return null;
      chunks.push(part.value);
     }
     const receivedAt=Date.now();
     if(!total||controller.signal.aborted||!await attest()||!current())return null;
     return {anchor,entity,revision,authorized:true,blob:new Blob(chunks,{type}),receivedAt};
    }catch{return null;}
    finally{cancel();try{await reader?.cancel();}catch{}clearTimeout(timer);signal.removeEventListener('abort',cancel);conn.removeEventListener('disconnected',cancel);}
   };
   // Closed internal view families share the existing authenticated registry
   // event hub. Only an invalidation crosses to the respective panel feature.
   const watchNativeViewRegistry=(allowedViews,invalidate)=>{
    const expectedView=view,current=()=>facade===nativeFacade&&conn.connected&&facade.user?.id===registryActor&&facade.user?.is_admin===true&&
     panelContract.mode==='native'&&panelContract.legacy!==true&&allowedViews.includes(expectedView)&&
     view===expectedView&&!document.hidden&&!appUtility;
    if(!current()||typeof invalidate!=='function')return null;
    let watch,stopped=false;
    const stop=()=>{if(stopped)return;stopped=true;watch?.stop();};
    watch=watchHabitusRegistry(()=>{if(!stopped){if(current())invalidate();else stop();}});
    if(stopped)watch.stop();
    const live=()=>{
     if(stopped)return false;
     if(!current()){stop();return false;}
     return watch?.current?.()===true;
    };
    return {ready:watch.ready.then(ok=>ok&&!stopped&&current()),current:live,stop};
   };
   facade={connection:conn,user,config,states:Object.fromEntries(items.map(row=>[row.entity_id,row])),callWS,panelContract,
    readScopedCameraSnapshot,
    watchCameraRegistry:invalidate=>facade===nativeFacade&&conn.connected&&panelContract.mode==='native'&&
     panelContract.legacy!==true&&!document.hidden&&!appUtility?watchHabitusRegistry(invalidate):null,
    watchNativeBrainScope:invalidate=>watchNativeViewRegistry(['native-brain','native-zones'],invalidate),
    watchNativeRuleScope:invalidate=>watchNativeViewRegistry(['native-rules'],invalidate),
    watchDepartureScope:invalidate=>watchNativeViewRegistry(['native-zones','native-scenes','native-rules'],invalidate),
    watchHistoricalPin:({anchor,rule,nonce}={},invalidate)=>facade===nativeFacade&&conn.connected&&user.is_admin===true&&panelContract.mode==='native'&&
     panelContract.legacy!==true&&!document.hidden&&!appUtility&&typeof invalidate==='function'&&
     /^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??'')&&/^automation\.[a-z0-9_]{1,128}$/.test(rule??'')&&/^[a-f0-9]{32}$/.test(nonce??'')?
     watchHistoricalPinScope({anchor,rule,nonce},invalidate):null,
    watchSceneAftercheck:(reference,invalidate)=>{
     if(!reference||typeof reference!=='object'||Array.isArray(reference)||
        Object.keys(reference).length!==4||!['anchor','entity','revision','aftercheck_id'].every(key=>Object.hasOwn(reference,key)))return null;
     const {anchor,entity,revision,aftercheck_id}=reference;
     return facade===nativeFacade&&conn.connected&&user.is_admin===true&&panelContract.mode==='native'&&
      panelContract.legacy!==true&&!document.hidden&&!appUtility&&typeof invalidate==='function'&&
      typeof anchor==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor)&&typeof entity==='string'&&/^scene\.[a-z0-9_]{1,128}$/.test(entity)&&
      typeof revision==='string'&&/^[a-f0-9]{64}$/.test(revision)&&typeof aftercheck_id==='string'&&/^[a-f0-9]{32}$/.test(aftercheck_id)?
      watchSceneAftercheckScope({anchor,entity,revision,aftercheck_id},invalidate):null;
    },
    watchStockBrainScope:invalidate=>facade===nativeFacade&&conn.connected&&panelContract.mode==='stock'&&
     !document.hidden&&!appUtility?watchHabitusRegistry(invalidate):null,
    prepareLegacyHabitusObservation:async request=>(await getHabitusSession())?.prepare(request)??null,
    beginLegacyHabitusObservation:async request=>(await getHabitusSession())?.begin(request)??null,
    beginLegacyReturnGapObservation:async request=>(await getHabitusSession())?.beginGaps(request)??null,
    readLegacyReturnGapHistory:async request=>(await getHabitusSession())?.historyGaps(request)??null,
    captureLegacyScene:async request=>(await getHabitusSession())?.capture(request)??null,
    readLegacyZoneActivity:async request=>(await getHabitusSession())?.history(request)??null,
    readLegacyDimHistory:async request=>(await getHabitusSession())?.dimHistory(request)??null,
    readLegacyHabitusHistory:async request=>(await getHabitusSession())?.habitusHistory(request)??null,
    mountLegacyMotionComparison:async (host,{zones,active}={})=>{
     if(!host?.isConnected||!validHabitus()||active?.()!==true)return null;
     const {mountStockMotionComparison,readLegacyMotionComparison}=await import(new URL('assets/stock-brain-motion.js',nativeBase).href);
     if(!host.isConnected||!validHabitus()||active()!==true)return null;
     return mountStockMotionComparison(host,{zones,active:()=>validHabitus()&&active(),
      read:async(a,b,current)=>{
       if(!Array.isArray(zones)||!zones.some(zone=>zone.id===a)||!zones.some(zone=>zone.id===b))return null;
       const session=await getHabitusSession();
       if(!session||!current())return null;
       return readLegacyMotionComparison(callWS,(a,b,isCurrent)=>session.motionSources({a,b,isCurrent}),current,a,b);
      }});
    },
    openLegacyTimelineOriginal:({anchor,entity,registry,isCurrent}={})=>{
     const current=()=>validHabitus()&&isCurrent?.()===true;
     if(!/^light[.][a-z0-9_]{1,128}$/.test(entity??''))return 'unavailable';
     return openVerifiedOriginal(entity,current,async()=>{
      const session=await getHabitusSession();
      return session&&current()&&await session.original({anchor,entity,registry,isCurrent:current});
     });
    },
    openBrainOriginal:request=>{
     if(/^(camera|input_boolean|input_number)[.]/.test(request?.entity??''))return Promise.resolve('unavailable');
     const scope=brainEntityScope(request);
     return scope?openVerifiedOriginal(request.entity,scope.current,scope.verify):Promise.resolve('unavailable');
    },
    verifyBrainDetails:async request=>{
     const scope=brainEntityScope(request);
     if(!scope?.current())return false;
     const card=request?.mediaCard===true&&/^media_player[.]/.test(request.entity)||request?.climateCard===true&&/^climate[.]/.test(request.entity)||request?.vacuumCard===true&&/^vacuum[.]/.test(request.entity);
     const verified=await scope.verify(card);
     return scope.current()&&(card?verified:!!verified);
    },
    verifyZoneDetails:async request=>{
     const scope=brainEntityScope(request,'native-zones');
     if(!scope?.current())return false;
     const card=request?.mediaCard===true&&/^media_player[.]/.test(request.entity)||request?.climateCard===true&&/^climate[.]/.test(request.entity)||request?.vacuumCard===true&&/^vacuum[.]/.test(request.entity);
     const verified=await scope.verify(card);
     return scope.current()&&(card?verified:!!verified);
    },
    openModernRuleEditor:({anchor,entity,id,isCurrent}={})=>{
     if(!exactZone(anchor)||typeof entity!=='string'||!/^automation[.][a-z0-9_]{1,128}$/.test(entity)||
        typeof id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(id)||id.toLowerCase()==='new')return 'unavailable';
     const basis=facade.states?.[entity],actor=facade.user?.id;
     const current=()=>facade===nativeFacade&&conn.connected&&historyStreamComplete&&
      !!actor&&actor===facade.user?.id&&facade.user?.is_admin===true&&panelContract.mode==='native'&&
      panelContract.legacy!==true&&view==='native-rules'&&!appUtility&&!document.hidden&&isCurrent?.()===true&&
      basis?.entity_id===entity&&['off','on'].includes(basis.state)&&basis.attributes?.id===id&&
      !basis.attributes?.restored&&!basis.attributes?.assumed_state&&facade.states?.[entity]===basis;
     return openVerifiedOriginal(entity,current,async()=>{
      const scoped=await callWS({type:'pilotsuite_single_action/brain_topology',anchor});
      if(!current()||!Array.isArray(scoped?.rules)||scoped.rules.length>64)return false;
      const matches=scoped.rules.filter(row=>row?.entity===entity||row?.editor_id===id);
      if(matches.length!==1||matches[0].entity!==entity||matches[0].editor_id!==id)return false;
      const proof=await callWS({type:'pilotsuite_single_action/automation_yaml',anchor,entity,operation:'read'});
      return current()&&typeof proof?.yaml==='string'&&proof.yaml.length>0&&typeof proof?.revision==='string'&&proof.revision.length>0;
     },id);
    },
    openModernCapOriginal:({entity,isCurrent,verify}={})=>{
     const current=()=>facade===nativeFacade&&conn.connected&&panelContract.mode==='native'&&
      panelContract.legacy!==true&&view==='native-rules'&&!appUtility&&!document.hidden&&isCurrent?.()===true;
     if(!/^input_number[.][a-z0-9_]{1,128}$/.test(entity??'')||typeof verify!=='function')return 'unavailable';
     return openVerifiedOriginal(entity,current,verify);
    },
    cancelLegacyHabitusObservation:()=>habitusSession?.cancel()};
   nativeSocketClosers.set(facade,()=>socket.close());
   for(const row of buffer){if(row.new_state)facade.states[row.entity_id]=row.new_state;else delete facade.states[row.entity_id];}
   return facade;
  }catch(error){socket.close();throw error;}
  finally{signal?.removeEventListener('abort',abort);}
 }
 const zoneHistory=(next,location=nativePanel?.navigationLocation?.(nativeRoutes[next])??nativePanel?.workspaceLocation?.())=>
  next==='native-zones'&&location?{psNativeZone:location}:
  next==='native-editor'&&location?{psNativeEditor:{anchor:exactZone(location.anchor),...(location.section==='labels'?{section:'labels'}:{})}}:
  next==='native-settings'&&location?{psNativeSettings:{anchor:exactZone(location.anchor),...(location.section==='habitus'?{section:'habitus'}:{})}}:
  ['native-rules','native-scenes'].includes(next)&&location?{psNativeRules:{anchor:exactZone(location.anchor),
    ...(['rules','scenes'].includes(location.section)?{section:location.section}:{})}}:null;
 const nativeLocation=next=>next==='native-zones'?history.state?.psNativeZone??null:
  next==='native-brain'?history.state?.psNativeSensor??null:
  next==='native-editor'?history.state?.psNativeEditor??null:
  next==='native-settings'?history.state?.psNativeSettings??null:
  next==='native-scenes'?{anchor:exactZone(history.state?.psNativeRules?.anchor),section:'scenes'}:
  next==='native-rules'?history.state?.psNativeRules??null:null;
 // Navigation only: restored data still goes through the normal scoped HA reads.
 function authReturnLocation(view,pick){
  const anchor=exactZone(pick?.anchor);
  if(view==='native-editor'&&pick)return {anchor,...(pick.section==='labels'?{section:'labels'}:{})};
  if(view==='native-settings'&&pick)return {anchor,...(pick.section==='habitus'?{section:'habitus'}:{})};
  if(view==='native-scenes')return {anchor,section:'scenes'};
  if(view==='native-rules'&&pick)return {anchor,...(pick.section==='rules'?{section:'rules'}:{})};
  if(!anchor)return null;
  const room=typeof pick.room==='string'&&/^[a-z0-9][a-z0-9_-]{0,95}$/.test(pick.room)?pick.room:null;
  if(view==='native-zones')return {anchor,room};
  if(view!=='native-brain')return null;
  if(typeof pick.rule==='string'&&/^automation\.[a-z0-9_]{1,128}$/.test(pick.rule))return {anchor,rule:pick.rule};
  if(typeof pick.entity==='string'&&/^(sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(pick.entity)&&
     (pick.unit===null||pick.entity.startsWith('sensor.')&&typeof pick.unit==='string'&&pick.unit===pick.unit.trim()&&
      /^[-+\p{L}\p{N}\p{Sc}°%‰·/^. *_]{1,16}$/u.test(pick.unit)))return {anchor,room,entity:pick.entity,unit:pick.unit};
  return pick.rule==null&&pick.entity==null?{anchor}:null;
 }
 // The native availability probe is diagnostic only. It never authenticates
 // this App, transfers a host session, or navigates the owning HA window.
 function canNativeSessionHandoff(){
  try{return ingressNative&&window.parent!==window&&window.parent===window.top&&window.parent.location.origin===location.origin;}
  catch{return false;}
 }
 // Borrowed owning-host session: deliberately only the Zone read and exact
 // HA-owned original dialog slice. The parent owns all transport and auth.
 const borrowedSlug='0d79c5e8_pilotsuite';
 let borrowedAttempted=false,borrowedGeneration=0,borrowedPending=null;
 let directAppOverview=false,directInventoryGeneration=0,directOriginalOperation=null,pendingDirectOverview=null;
 function borrowedAppFrame(){
  try{return ingressNative&&window.parent!==window&&window.parent===window.top&&window.parent.location.origin===location.origin&&window.parent.location.pathname==='/'+borrowedSlug;}catch{return false;}
 }
 function retireBorrowedFacade(){
  borrowedGeneration++;pendingDirectOverview=null;const pending=borrowedPending;borrowedPending=null;
  if(pending){pending.retire?.();if(nativeConnecting===pending.promise)nativeConnecting=null;}
  if(nativeFacade?.panelContract?.borrowedOriginalOnly!==true)return;
  nativeFacade.retireBorrowed();nativeFacade=null;nativePanel=null;clearNativeZoneSidebar();updateConnectionSettings();
 }
 function beginBorrowedHost(){
  borrowedAttempted=true;const generation=++borrowedGeneration,attempt={generation,retire:null,promise:null};borrowedPending=attempt;
  const active=()=>borrowedGeneration===generation&&view==='native-zones'&&!nativeHost.hidden&&!appUtility;
  attempt.promise=borrowNativeHost(active,retire=>{attempt.retire=retire;if(!active())retire();});nativeConnecting=attempt.promise;
  // Only this exact owner clears pending bookkeeping; installed scope keeps
  // the generation until explicit departure, pagehide or connection loss.
  void attempt.promise.finally(()=>{if(borrowedPending===attempt)borrowedPending=null;});
 }
 function borrowedHost(){
  try{
   if(!ingressNative||window.parent===window||window.parent!==window.top||document.hidden)return null;
   const parent=window.parent,doc=document,source=window.frameElement,panel=source?.getRootNode()?.host;
   if(parent.location.origin!==location.origin||parent.location.pathname!=='/'+borrowedSlug||parent.document.hidden)return null;
   const root=parent.document.querySelector('home-assistant'),hass=root?.hass,conn=hass?.connection,socket=conn?.socket;
   const exact=d=>d?.component_name==='app'&&d.url_path===borrowedSlug&&d.config?.addon===borrowedSlug&&d.require_admin===true;
   if(source?.localName!=='iframe'||!source.isConnected||source.ownerDocument!==parent.document||source.contentDocument!==doc||source.contentWindow!==window||
      panel?.localName!=='ha-panel-app'||!panel.isConnected||panel.shadowRoot?.querySelector('iframe')!==source||
      !exact(panel.panel)||!Object.hasOwn(hass?.panels??{},borrowedSlug)||!exact(hass.panels[borrowedSlug])||
      !root?.isConnected||!root.shadowRoot||conn?.connected!==true||socket?.readyState!==1||typeof conn.sendMessagePromise!=='function'||
      hass.user?.is_admin!==true||typeof hass.user.id!=='string'||!/^[a-f0-9]{32}$/.test(hass.user.id)||
      !['2026.12.2','2026.12.3'].includes(hass.config?.version))return null;
   return {parent,doc,parentDoc:parent.document,source,panel,root,conn,socket,send:conn.sendMessagePromise,
    actor:hass.user.id,version:hass.config.version,origin:location.origin,path:location.pathname};
  }catch{return null;}
 }
 async function attestOwningActor(basis,current,send,signal){
  if(!current()||signal?.aborted)return false;
  try{
   const response=await fetch(new URL('api/v1/app-host-session',nativeBase),{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'X-PilotSuite-Expected-Actor':basis.actor},signal});
   if(!current()||signal?.aborted||!response.ok||response.status!==200||!/^application\/json(?:;|$)/i.test(response.headers.get('content-type')??''))return false;
   const value=await response.json();if(!current()||signal?.aborted||!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==1||!Object.hasOwn(value,'status')||value.status!=='available')return false;
   const user=await send({type:'auth/current_user'});return current()&&!signal?.aborted&&user?.id===basis.actor&&user.is_admin===true;
  }catch{return false;}
 }
 function retireDirectOriginal(operation=directOriginalOperation){
  if(!operation||directOriginalOperation!==operation)return;
  directOriginalOperation=null;operation.controller.abort();operation.hostCleanup?.();operation.cleanup?.();
  if(operation.button.isConnected)operation.button.disabled=false;
 }
 function enableDirectAppOverview(){
  directAppOverview=true;
  if(zoneNavOverview)zoneNavOverview.href='#ps-cockpit';
  if(zoneNavStatus)zoneNavStatus.textContent='Direkter Home-Assistant-Bestand über diese App.';
  if(zoneNavList)zoneNavList.replaceChildren();
  if(zoneEditorMenuLink&&!appScopedEditor())zoneEditorMenuLink.href='#ps-cockpit';
 }
 function directOverviewCurrent(ticket){
  return !!ticket&&ticket.serial===nativeOpenSerial&&ticket.generation===borrowedGeneration&&view==='native-zones'&&
   !nativeHost.hidden&&!document.hidden&&!appUtility&&!nativeFacade&&!nativeConnecting;
 }
 function passiveSelectionBusy(){
  // Only the existing selection read may postpone initial fallback. Never
  // bypass navigate/dirty or turn an unsaved edit into automatic navigation.
  return selectionBusy===true&&!busy&&!plan&&!zoneFormOpen&&!selectionDraft?.dirty&&!lightEditing&&!audioEditing&&!contextEditing;
 }
 function resumeDirectAppOverview(){
  const ticket=pendingDirectOverview;if(!ticket)return;
  if(!directOverviewCurrent(ticket)){pendingDirectOverview=null;return;}
  const blocked=()=>{pendingDirectOverview=null;if(ticket.note?.isConnected)ticket.note.textContent='Offene Änderungen zuerst speichern oder abbrechen. Danach die App-Zonenübersicht öffnen.';};
  if(selectionBusy){if(!passiveSelectionBusy())blocked();return;}
  pendingDirectOverview=null; // clear before navigate can render selection again
  if(!dirty())openDirectAppOverview();else blocked();
 }
 function openDirectAppOverview({hash=true}={}){
  pendingDirectOverview=null;enableDirectAppOverview();
  const ticket={serial:nativeOpenSerial,generation:borrowedGeneration};
  if(navigate('cockpit',{focus:false,hash}))return;
  if(!directOverviewCurrent(ticket))return;
  const passive=passiveSelectionBusy();
  if(passive)pendingDirectOverview=ticket;
  const note=E('p',passive?'Die vorhandenen App-Daten werden vorbereitet.':'Offene Änderungen zuerst speichern oder abbrechen. Danach die App-Zonenübersicht öffnen.');note.setAttribute('role','status');ticket.note=note;
  const retry=B('Zur App-Zonenübersicht',()=>{if(retry.isConnected&&directOverviewCurrent(ticket))openDirectAppOverview();});
  nativeHost.replaceChildren(note,retry);
 }
 function directOriginalButton(entity,name){
  if(!directAppOverview||!borrowedAppFrame()||typeof entity!=='string'||!/^[a-z_]+\.[a-z0-9_]{1,248}$/.test(entity))return null;
  const generation=directInventoryGeneration,host=E('div'),status=E('p','','ps-muted');status.setAttribute('role','status');status.hidden=true;
  const report=text=>{if(status.isConnected){status.textContent=text;status.hidden=!text;}};
  const button=B('Original in Home Assistant',()=>void open());button.setAttribute('aria-label','Home-Assistant-Original: '+(typeof name==='string'&&name.trim()?name.slice(0,160):entity));host.append(button,status);
  async function open(){
   if(directOriginalOperation||!button.isConnected||!button.getClientRects().length||view!=='cockpit'||generation!==directInventoryGeneration||!directAppOverview)return;
   const basis=borrowedHost();if(!basis){report('Home-Assistant-Originaldialog hier nicht verfügbar.');return;}
   const controller=new AbortController(),operation={origin:button,button,controller};directOriginalOperation=operation;button.disabled=true;
   const current=()=>{
    const next=borrowedHost();
    return directOriginalOperation===operation&&!controller.signal.aborted&&view==='cockpit'&&!appUtility&&directAppOverview&&generation===directInventoryGeneration&&button.isConnected&&button.getClientRects().length>0&&
     !!next&&Object.keys(basis).every(k=>next[k]===basis[k])&&Object.hasOwn(next.root.hass.states??{},entity)&&next.root.hass.states[entity]?.entity_id===entity;
   };
   const resolveHost=()=>current()?{parent:basis.parent,source:basis.source,panel:basis.panel,root:basis.root,path:basis.parent.location.pathname,url:basis.parent.location.href,connection:basis.conn}:null;
   const retire=()=>retireDirectOriginal(operation),visibility=()=>{if(!current())retire();};
   const timer=setTimeout(()=>controller.abort(),7000);
   basis.conn.addEventListener('disconnected',retire);basis.conn.addEventListener('ready',retire);document.addEventListener('visibilitychange',visibility);basis.parentDoc.addEventListener('visibilitychange',visibility);basis.parent.addEventListener('pagehide',retire);
   operation.cleanup=()=>{clearTimeout(timer);basis.conn.removeEventListener('disconnected',retire);basis.conn.removeEventListener('ready',retire);document.removeEventListener('visibilitychange',visibility);basis.parentDoc.removeEventListener('visibilitychange',visibility);basis.parent.removeEventListener('pagehide',retire);};
   try{
    report('Home-Assistant-Entität wird geprüft …');
    const send=request=>{if(!current()||request?.type!=='auth/current_user'||Object.keys(request).length!==1)throw Error('Sitzung nicht bestätigt');return Reflect.apply(basis.send,basis.conn,[request]);};
    if(!await attestOwningActor(basis,current,send,controller.signal)||!current()){report('Home-Assistant-Originaldialog nicht bestätigt.');retire();return;}
    await loadAppNativePanel();if(!current()){retire();return;}clearTimeout(timer);
    const helper=customElements.get('ps-zone-action')?.openAppOwnedOriginalHost;
    if(typeof helper!=='function'){report('Home-Assistant-Originaldialog nicht verfügbar.');retire();return;}
    const result=await helper({view:window,entity,operation,current,resolveHost,onClosed:()=>retire(),
     onRetired:opened=>{if(directOriginalOperation===operation){report(opened?'':'Home-Assistant-Originaldialog nicht bestätigt. Kein weiterer Dialog geöffnet.');retire();}}});
    if(!current()){retire();return;}
    if(result==='opened'){report('');return;}
    report('Home-Assistant-Originaldialog nicht bestätigt. Kein weiterer Dialog geöffnet.');retire();
   }catch{if(current())report('Home-Assistant-Originaldialog nicht bestätigt.');retire();}
  }
  return host;
 }
 async function borrowNativeHost(active,registerRetire=()=>{}){
  const basis=borrowedHost();if(!basis)return null;
  const local=new EventTarget(),cleanup=[],roster=new Map();let retired=false,facade=null,initial=null,selected=null,allowed=new Set();
  const retire=()=>{if(retired)return;retired=true;roster.clear();allowed.clear();initial=null;selected=null;for(const stop of cleanup.splice(0))try{stop();}catch{}local.dispatchEvent(new Event('disconnected'));};
  const current=()=>{
   if(retired)return false;
   const host=borrowedHost();
   if(!active()||!host||Object.keys(basis).some(k=>host[k]!==basis[k])){retire();return false;}
   return true;
  };
  Object.defineProperty(local,'connected',{get:current});registerRetire(retire);if(!current())return null;
  const listen=(target,type,fn)=>{target.addEventListener(type,fn);cleanup.push(()=>target.removeEventListener(type,fn));};
  const invalidate=()=>{if(!current())retire();};
  try{
   listen(basis.conn,'disconnected',retire);listen(basis.conn,'ready',retire);
   listen(window,'pagehide',retire);listen(document,'visibilitychange',invalidate);
   listen(basis.parent,'pagehide',retire);listen(basis.parentDoc,'visibilitychange',invalidate);
   // Observe only owning path detachment, not unrelated HA card changes.
   const observer=new basis.parent.MutationObserver(invalidate),nodes=new Set([basis.panel.shadowRoot,basis.root.parentNode]);
   for(let node=basis.panel;node;node=node.parentNode??node.host)if(node.parentNode)nodes.add(node.parentNode);
   for(const node of nodes)if(node)observer.observe(node,{childList:true});cleanup.push(()=>observer.disconnect());
  }catch{retire();return null;}
  const keys=(v,n)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===n.length&&n.every(k=>Object.hasOwn(v,k));
  const send=async request=>{
   if(!current())throw Error('Home-Assistant-Sitzung nicht mehr bestätigt.');
   // No generic host calls, no direct writes, no token or host socket closure.
   const valid=keys(request,['type'])&&['auth/current_user','pilotsuite_single_action/workspace_diagnostics','pilotsuite_single_action/workspace'].includes(request.type)||
    keys(request,['type','anchor'])&&request.type==='pilotsuite_single_action/workspace'&&roster.has(request.anchor);
   if(!valid)throw Error('Diese Funktion ist in der bestehenden Sitzung noch nicht verfügbar.');
   const answer=await Reflect.apply(basis.send,basis.conn,[request]);
   if(!current())throw Error('Home-Assistant-Sitzung nicht mehr bestätigt.');
   if(request.type==='pilotsuite_single_action/workspace_diagnostics'&&answer?.core_version!==basis.version)throw Error('Home-Assistant-Version nicht bestätigt.');
   if(request.type==='pilotsuite_single_action/workspace'&&!Object.hasOwn(request,'anchor'))initial=answer;
   return answer;
  };
  async function freshActor(){
   if(!current())return false;
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),7000);const abort=()=>controller.abort();cleanup.push(abort);
   try{return await attestOwningActor(basis,current,send,controller.signal);}
   finally{clearTimeout(timer);const index=cleanup.indexOf(abort);if(index>=0)cleanup.splice(index,1);}
  }
  const updateRoster=data=>{
   if(!Array.isArray(data?.zones)||data.zones.length>128)return false;
   const next=new Map();for(const row of data.zones){if(!exactZone(row?.anchor)||next.has(row.anchor)||typeof row.name!=='string'||!row.name.trim()||row.name.length>512)return false;next.set(row.anchor,row.name);}
   roster.clear();for(const [id,name] of next)roster.set(id,name);return true;
  };
  const selectedData=async anchor=>{
   const panel=nativePanel,seq=panel?.seq;
   const selectedCurrent=()=>current()&&roster.has(anchor)&&nativePanel===panel&&panel?.anchor===anchor&&panel.seq===seq;
   if(!selectedCurrent())throw Error('Zone nicht bestätigt.');
   selected=null;allowed.clear();
   if(!await freshActor()){retire();throw Error('Home-Assistant-Sitzung nicht bestätigt.');}
   if(!selectedCurrent())throw Error('Zone nicht bestätigt.');
   const data=await send({type:'pilotsuite_single_action/workspace',anchor});
   if(!selectedCurrent()||data?.zone!==roster.get(anchor)||!['on','off','unknown'].includes(data.presence))throw Error('Zone nicht bestätigt.');
   const ids=new Set([anchor]);for(const rows of [data.members,data.sensors?.items,data.readings,data.thermostats,data.vacuums,data.covers,data.scenes,data.dry_scenes])if(Array.isArray(rows))for(const row of rows)if(typeof row?.entity==='string'&&/^[a-z_]+\.[a-z0-9_]{1,248}$/.test(row.entity))ids.add(row.entity);
   if(ids.size>1024)throw Error('Zonenbestand nicht bestätigt.');
   selected=anchor;allowed=ids;return data;
  };
  try{
   if(!await freshActor()){retire();return null;}
   const cap=await M.panelCapability(send);
   if(!current()||cap.mode!=='native'||cap.legacy!==false||M.nativeBuildDiagnosis(cap.nativeStatus)!=='expected'||!updateRoster(initial)){retire();return null;}
   const callWS=async request=>{
    if(!current())throw Error('Home-Assistant-Sitzung nicht mehr bestätigt.');
    if(keys(request,['type','anchor'])&&request.type==='pilotsuite_single_action/workspace')return selectedData(request.anchor);
    if(keys(request,['type'])&&request.type==='pilotsuite_single_action/workspace'){
     if(initial){const data=initial;initial=null;selected=null;allowed.clear();return data;}
     if(!await freshActor()||!current()){retire();throw Error('Home-Assistant-Sitzung nicht bestätigt.');}
     const data=await send(request);initial=null;if(!updateRoster(data))throw Error('Zonenbestand nicht bestätigt.');selected=null;allowed.clear();return data;
    }
    throw Error('Diese Funktion ist in der bestehenden Sitzung noch nicht verfügbar.');
   };
   const states=()=>{
    if(!current())return {};
    const source=basis.root.hass.states,rows={};
    for(const id of new Set([...roster.keys(),...allowed]))if(Object.hasOwn(source??{},id)&&source[id]?.entity_id===id)rows[id]=source[id];
    return rows;
   };
   const verifyZoneDetails=async({anchor,entity,isCurrent}={})=>{
    // Opening HA's own card is passive. The exact already-displayed entity
    // must still exist in the authenticated owning host, but no new native
    // workspace/label permission is invented for this stock HA action.
    const valid=()=>current()&&selected===anchor&&nativePanel?.anchor===anchor&&allowed.has(entity)&&isCurrent?.()===true&&
     typeof entity==='string'&&/^[a-z_]+\.[a-z0-9_]{1,248}$/.test(entity)&&Object.hasOwn(states(),entity);
    if(!valid())return false;
    if(!await freshActor()){retire();return false;}
    return valid()?{anchor,entity}:false;
   };
   facade={connection:local,user:Object.freeze({id:basis.actor,is_admin:true}),config:{version:basis.version},get states(){return states();},callWS,verifyZoneDetails,
    panelContract:{mode:'native',legacy:false,nativeEntry:cap.nativeEntry===true,nativeLightSwagger:false,nativeStatus:cap.nativeStatus,initialZones:cap.rows,borrowedOriginalOnly:true},retireBorrowed:retire};
   return facade;
  }catch{retire();return null;}
 }
 async function nativeAvailability(signal){
  const response=await fetch(new URL('api/v1/native-session-handoff',nativeBase),{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'X-PilotSuite-Session-Handoff':'1'},signal});
  const result=response.ok?await response.json():null;
  return result?.status==='available';
 }
 function mountNativeSessionHandoff(card,active){
  if(!canNativeSessionHandoff())return;
  const status=E('p','','ps-native-connect-hint');status.setAttribute('role','status');
  const diagnostic=B('Nativen Einstieg prüfen (keine Anmeldung)',()=>void check());
  let pending=false;
  async function check(){
   const current=()=>active()&&diagnostic.isConnected&&!document.hidden&&canNativeSessionHandoff()&&!nativeAuthInFlight&&!nativeFacade;
   if(pending||!current())return;
   pending=true;diagnostic.disabled=true;
   status.textContent='Verfügbarkeit prüfen (keine Anmeldung und kein Ansichtswechsel) …';
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),7000);
   try{
    if(!await nativeAvailability(controller.signal))throw Error('unavailable');
    if(!current()||controller.signal.aborted)return;
    status.textContent='Nativer PilotSuite-Einstieg bestätigt. Diese App ist dadurch nicht verbunden. Die Prüfung meldet dich nicht an.';
   }catch{
    if(current())status.textContent='Kein kompatibler nativer PilotSuite-Einstieg bestätigt. Du bleibst in dieser PilotSuite-App. Die Prüfung meldet dich nicht an. Prüfe bei Bedarf die PilotSuite-Integration unter Einstellungen → Geräte & Dienste.';
   }finally{clearTimeout(timer);pending=false;if(diagnostic.isConnected)diagnostic.disabled=false;}
  }
  diagnostic.className='ps-native-connect-diagnostic';card.append(diagnostic,status);
 }
 async function requirePanelCapability(facade){
  const c=facade.panelContract;
  if(c.mode!=='pending')return;
  if(!c.discovery)c.discovery=M.panelCapability(facade.callWS).then(result=>{
   if(facade!==nativeFacade||!facade.connection.connected)return;
   c.mode=result.mode;c.legacy=result.legacy;c.nativeEntry=result.nativeEntry===true;c.nativeLightSwagger=result.nativeLightSwagger===true;c.initialZones=result.rows;c.nativeStatus=result.nativeStatus??null;
   updateConnectionSettings();loadNativeZoneSidebar();
  });
  await c.discovery;
 }
 async function showStockView(next,facade,active){
  clearStockView();nativeHost.replaceChildren();
  const section=E('section','','panel ps-stock-inventory'+(next==='native-brain'?' ps-stock-brain-workspace':''));
  section.append(E('h3','Home Assistant · Nur lesen'));
  const current={section,dispose:null,route:next};stockView=current;nativeHost.append(section);
  const stillActive=()=>stockView===current&&active()&&section.isConnected&&
   facade===nativeFacade&&facade.panelContract.mode==='stock'&&facade.connection.connected&&!appUtility&&!document.hidden;
  if(next!=='native-zones'&&next!=='native-brain'){
   section.append(E('p',next==='native-styx'?'Die lokale Styx-Zonenauskunft benötigt die PilotSuite-Anbindung. Sie sendet hier nichts an ein Modell.':
    'Diese Funktion benötigt die PilotSuite-Anbindung. Ohne sie sind Einstellungen, Regeln und Schaltaktionen hier nicht verfügbar.'),
    A('Lesbaren Zonenbestand öffnen','native-zones'));
   return;
  }
  const brain=next==='native-brain';
  section.append(E('p',brain?'Symbolische Habitus-Zonen aus direkten Zuordnungen. Keine belegten Regelverbindungen oder Steuerungen.':
   'Nur direkt zugeordnete Entitäten aus der bestehenden Home-Assistant-Sitzung. Keine Steuerung.'));
  const host=E('div');section.append(host);
  try{
   const asset=brain?'assets/stock-brain.js':'assets/stock-habitus-inventory.js';
   const module=await import(new URL(asset,nativeBase).href);
   if(!stillActive())return;
   const mount=brain?module.mountStockBrain:module.mountStockHabitusInventory;
   current.dispose=mount(host,{facade,active:stillActive});
  }catch{
   if(stillActive())host.append(E('p','Der lesbare Zonenbestand konnte nicht geladen werden.'));
  }
 }
 const loadAppNativePanel=()=>import(new URL('assets/app-panel/zone-v27.js', nativeBase).href);
 function createAppNativePanel({localStyx=false}={}){
  const panel=document.createElement('ps-zone-action');
  panel.dataset.pilotAppShell='true';
  if(localStyx)panel.dataset.pilotLocalStyx='true';
  const style=new CSSStyleSheet();style.replaceSync('.shell-nav,.shell-toggle,.shell-close{display:none!important}.shell-body{grid-template-columns:1fr!important}');
  panel.shadowRoot.adoptedStyleSheets=[...panel.shadowRoot.adoptedStyleSheets,style];
  return panel;
 }
 function openEditorUnavailable(){
  nativePanel=null;clearStockView();
  const notice=E('p','Der PilotSuite-Zonen-Editor ist mit dieser Anbindung nicht verfügbar.');
  notice.setAttribute('role','status');
  nativeHost.replaceChildren(notice,A('Zur Zonenübersicht','native-zones'));
 }
 function openAppPanelView(next,locationHint){
  if(next==='native-scenes')return nativePanel.openView('rules',{...locationHint,section:'scenes'});
  if(next!=='native-editor')return nativePanel.openView(nativeRoutes[next],locationHint);
  if(!appScopedEditor())return openEditorUnavailable();
  const anchor=locationHint&&Object.hasOwn(locationHint,'anchor')?exactZone(locationHint.anchor):
   exactZone(nativePanel.navigationLocation?.('editor')?.anchor)??exactZone(nativePanel.workspaceLocation()?.anchor);
  const focusLabels=locationHint?.section==='labels';
  if(focusLabels&&nativePanel.navigationLocation?.('editor')?.anchor===anchor&&nativePanel.focusNativeLabelAdministration())return;
  nativePanel.showNativeZoneEditor(anchor,{focusLabels});
 }
 async function openNativeView(next,locationHint=nativeLocation(next),{hash=true}={}){
  if(stockView&&nativeFacade?.panelContract.mode==='stock'&&stockView.route===next)return;
  const serial=++nativeOpenSerial;
  const active=()=>serial===nativeOpenSerial&&view===next&&!nativeHost.hidden;
  if(nativeFacade?.panelContract?.borrowedOriginalOnly===true&&!nativeFacade.connection.connected)retireBorrowedFacade();
  if(next!=='native-zones'&&((!nativeFacade&&!nativeConnecting&&ingressNative)||nativeFacade?.panelContract?.borrowedOriginalOnly===true)){
   nativeHost.replaceChildren(E('p','Diese PilotSuite-Funktion ist über die bestehende Home-Assistant-Sitzung noch nicht bestätigt.'),A('Zu den Habitus-Zonen',directAppOverview?'cockpit':'native-zones'));return;
  }
  if(!nativeFacade&&!nativeConnecting&&borrowedAppFrame()&&next==='native-zones'&&!borrowedAttempted){
   beginBorrowedHost();
  }
  if(!nativeFacade&&!nativeConnecting&&ingressNative&&next==='native-zones'&&(borrowedAppFrame()?directAppOverview||borrowedAttempted:!ordinaryStandaloneNativeAuth())){openDirectAppOverview({hash});return;}
  if(nativePanel&&nativeFacade?.panelContract.mode==='native'){openAppPanelView(next,locationHint);syncNativeRender(nativeFacade);markNativeZoneSidebar();return;}
  clearStockView();nativeHost.replaceChildren();
  if(!nativeConnecting&&!nativeFacade){
   const secure=globalThis.isSecureContext===true&&!!globalThis.crypto?.subtle;
   const companionPopup=companionEmbeddedPopupUnavailable();
   const card=E('section','','panel ps-native-connect');
   const heading=E('h3','Home Assistant nicht verbunden');
   card.append(heading,E('p',borrowedAppFrame()?
    'Die bestehende Home-Assistant-Sitzung konnte nicht bestätigt werden. Es wird kein zweites Anmeldefenster geöffnet.':companionPopup?
    companionPopupNotice+' Die Verfügbarkeitsprüfung allein meldet diese App nicht an.':secure?
    'Melde dich in Home Assistant an, um freigegebene Zonen, Geräte und Automatisierungen in dieser PilotSuite-App zu nutzen. Die Verfügbarkeitsprüfung allein meldet diese App nicht an.':
    'Diese PilotSuite-App kann hier nicht sicher angemeldet werden. Öffne Home Assistant mit einer vertrauenswürdigen HTTPS-Adresse im normalen Browser. Die Verfügbarkeitsprüfung allein meldet diese App nicht an.',
    'ps-native-connect-hint'));
   if(nativeAuthError){
    const error=E('p',nativeAuthError,'ps-native-connect-error');
    error.setAttribute('role','alert');card.append(error);
   }
   if(nativeCloseDetail){
    const details=E('details');details.append(E('summary','Verbindungsdetails'),E('p',nativeCloseDetail));
    card.append(details);
   }
   if(borrowedAppFrame()){
    const retry=B('Bestehende HA-Sitzung erneut prüfen',()=>{if(active()){borrowedAttempted=false;void openNativeView(next);}});
    retry.className='ps-native-connect-action';card.append(retry);
   }else if(secure&&!companionPopup){
    // One ordinary App login; existing PKCE owns its own authenticated session.
    if(window.parent!==window)card.append(E('p','Die Anmeldung öffnet einmal das Home-Assistant-Anmeldefenster und kehrt in diese App zurück.','ps-native-connect-hint'));
    const connect=B('Mit Home Assistant verbinden',()=>void startNativeAuth().catch(error=>{nativeAuthError=error.message;if(active())openNativeView(next);}));
    connect.className='ps-native-connect-action';card.append(connect);
   }
   if(!borrowedAppFrame())mountNativeSessionHandoff(card,active);
   nativeHost.append(card);
   return;
  }
  const loading=E('p',nativeFacade?'PilotSuite-Ansicht wird geladen …':'Home-Assistant-Verbindung wird geprüft …');
  loading.setAttribute('role','status');nativeHost.append(loading);
  let facade;
  try{
   const pending=nativeConnecting;facade=nativeFacade||await pending;if(!active())return;
   if(pending&&nativeConnecting!==pending&&nativeFacade!==facade)return;
   if(!facade?.connection?.connected){if(nativeFacade===facade)nativeFacade=null;nativeConnecting=null;updateConnectionSettings();openNativeView(next);return;}
   nativeFacade=facade;nativeConnecting=null;updateConnectionSettings();
   await requirePanelCapability(facade);
   if(!active()||nativeFacade!==facade||!facade.connection.connected)return;
  }catch(error){
   if(!active())return;
   nativeConnecting=null;nativeAuthError=error.message;openNativeView(next);return;
  }
  if(next==='native-editor'&&!appScopedEditor()){openEditorUnavailable();return;}
  if(facade.panelContract.mode==='stock'){await showStockView(next,facade,active);return;}
  if(facade.panelContract.mode!=='native'){
   const note=E('p','Home Assistant ist verbunden. Die PilotSuite-Anbindung konnte nicht bestätigt werden. Keine Steuerung verfügbar.');
   note.setAttribute('role','status');
   const retry=B('PilotSuite-Anbindung erneut prüfen',()=>{
    if(!active()||nativeFacade!==facade||!facade.connection.connected)return;
    const c=facade.panelContract;c.mode='pending';c.discovery=null;c.nativeStatus=null;updateConnectionSettings();
    void openNativeView(next,locationHint);
   });
   nativeHost.replaceChildren(note,retry);return;
  }
  loading.textContent='PilotSuite-Ansicht wird geladen …';
  try{
   await loadAppNativePanel();if(!active()||nativeFacade!==facade)return;
   nativePanel=createAppNativePanel();
   nativePanel.addEventListener('ps-native-workspace-view',event=>{
    if(event.currentTarget!==nativePanel||nativeHost.hidden)return;
    const destination=nativePanel.navigationLocation?.(event.detail)??null;
    const target=event.detail==='rules'&&destination?.section==='scenes'?'native-scenes':'native-'+event.detail;
    if(target===view||!Object.hasOwn(nativeRoutes,target))return;
    markNativeRoute(target,destination);updateSceneEditorHandoff();
    if(location.hash!=='#ps-'+target){
     // A zone-only jump has no sensor/rule detail, but Back/Forward must
     // still restore that same scoped zone rather than the Brain overview.
     const brain=target==='native-brain'?
       authReturnLocation(target,nativePanel.brainHistoryRequest??nativePanel.brainResume):null;
     history.pushState(brain?{psNativeSensor:brain}:zoneHistory(target),'','#ps-'+target);
    }
    if(target==='native-brain')title.focus();
   });
   nativePanel.addEventListener('ps-native-brain-styx-chat',event=>{
    const opener=event.detail?.opener;
    if(event.currentTarget!==nativePanel||view!=='native-brain'||nativeHost.hidden||appUtility||
       nativeFacade!==facade||!facade.connection.connected||!opener?.isConnected||opener.getRootNode()!==nativePanel.shadowRoot)return;
    // Same modal/chat instance as the main menu; no search text, scope,
    // provider, credentials or command passed from Brain.
    openAppUtility('chat',opener,{section:'brain-chat'});
   });
   nativePanel.addEventListener('ps-native-zone-menu',event=>{
    if(event.currentTarget===nativePanel&&!nativeHost.hidden)updateNativeZoneSidebar(facade,event.detail);
   });
   nativePanel.addEventListener('ps-native-rules-location',event=>{
    if(event.currentTarget!==nativePanel||nativeHost.hidden||!['native-rules','native-scenes'].includes(view))return;
    const target=event.detail?.section==='scenes'?'native-scenes':'native-rules';
    markNativeRoute(target,event.detail);updateSceneEditorHandoff();
    if(location.hash!=='#ps-'+target)history.pushState(zoneHistory(target,event.detail),'','#ps-'+target);
    else history.replaceState(zoneHistory(target,event.detail),'',location.href);
   });
   nativePanel.addEventListener('ps-native-editor-location',event=>{
    if(event.currentTarget!==nativePanel||nativeHost.hidden||view!=='native-editor')return;
    history.replaceState(zoneHistory(view,event.detail.before),'',location.href);
    history.pushState(zoneHistory(view,event.detail.after),'',location.href);
    markNativeRoute(view,event.detail.after);
   });
   nativePanel.addEventListener('ps-native-workspace-location',event=>{
    if(event.currentTarget!==nativePanel||nativeHost.hidden||view!=='native-zones')return;
    history.replaceState(zoneHistory(view,event.detail.before),'',location.href);
    history.pushState(zoneHistory(view,event.detail.after),'',location.href);
    markNativeZoneSidebar();
   });
   nativeHost.replaceChildren(nativePanel);deferredNativeRender=null;nativePanel.hass=facade;
   if(facade.panelContract.borrowedOriginalOnly!==true||locationHint?.anchor)openAppPanelView(next,locationHint);
   markNativeZoneSidebar();
  }catch{
   if(!active()||nativeFacade!==facade)return;
   nativePanel=null;
   const notice=E('p','Home Assistant ist verbunden. Die PilotSuite-Ansicht konnte nicht geladen werden.');
   notice.setAttribute('role','status');
   nativeHost.replaceChildren(notice,B('PilotSuite neu laden',()=>location.reload()));
  }
 }

 const topbar=document.querySelector('.topbar');
 const smallScreen=matchMedia('(max-width:800px)');
 const link=(text,href)=>{const a=E('a',text);a.href=href;return a;};
 const appUtilityRoutes=Object.freeze({maintenance:'Diagnose',dokumentation:'Dokumentation',swagger:'Swagger',chat:'Styx'});
 const localStyxHash='#ps-native-styx';
 const settingsMaintenanceLinks=new Map([
  ['maintenance#maintenance-updates','#maintenance-updates'],
  ['maintenance#maintenance-backups','#maintenance-backups'],
 ]);
 function closeChatLocalStyx({focus=true}={}){
  const current=appUtility,local=current?.localStyx;
  if(!local)return false;
  current.localStyx=null;local.section.remove();
  current.frame.hidden=false;current.label.textContent='Styx';current.back.textContent='Zurück zu PilotSuite';
  if(focus){
   if(local.opener?.isConnected){current.frame.contentWindow?.focus();local.opener.focus();}
   else current.back.focus();
  }
  return true;
 }
 function returnFromChatLocalStyx(){
  if(!appUtility?.localStyx)return false;
  if(history.state?.psChatLocalStyx===true)history.back();
  else closeChatLocalStyx();
  return true;
 }
 function openChatLocalStyx(opener,{push=true}={}){
  const current=appUtility;
  if(current?.route!=='chat'||current.localStyx)return false;
  const section=E('section','','ps-app-chat-local');
  const notice=E('p','Lokale Zonenauskunft wird geöffnet …');notice.setAttribute('role','status');
  section.append(notice);
  const local={section,opener};current.localStyx=local;
  if(opener)current.localStyxOpener=opener;
  current.frame.hidden=true;current.label.textContent='Styx · Zonenauskunft';
  current.back.textContent='Zurück zum Chat';current.dialog.append(section);current.back.focus();
  if(push)history.pushState({...history.state,psChatLocalStyx:true},'',location.href);
  const facade=nativeFacade;
  if(!facade?.connection?.connected||facade.panelContract.mode!=='native'){
   notice.textContent=facade?.panelContract.mode==='stock'?'Die lokale Zonenauskunft benötigt die PilotSuite-Anbindung. Es wurde nichts gesendet.':
    'Für die lokale Zonenauskunft zuerst im PilotSuite-Menü mit Home Assistant verbinden und danach erneut öffnen. Es wurde nichts gesendet.';
   return true;
  }
  void loadAppNativePanel().then(()=>{
   if(appUtility!==current||current.localStyx!==local||nativeFacade!==facade||
      !facade.connection.connected||facade.panelContract.mode!=='native')return;
   const panel=createAppNativePanel({localStyx:true});
   section.replaceChildren(panel);panel.hass=facade;
  }).catch(()=>{
   if(appUtility===current&&current.localStyx===local)notice.textContent='Die lokale Zonenauskunft ist nicht verfügbar. Es wurde nichts gesendet.';
  });
  return true;
 }
 const nativeSwaggerAvailable=()=>{
  const facade=nativeFacade;
  return facade?.connection?.connected===true&&facade.user?.is_admin===true&&
    facade.panelContract?.mode==='native'&&facade.panelContract.legacy===false&&
    facade.panelContract.nativeLightSwagger===true;
 };
 function swaggerHostAvailable(){
  return window.top===window||canNativeSessionHandoff();
 }
 function openNativeSwagger(){
  if(!appUtility?.swagger||!nativeSwaggerAvailable()||!swaggerHostAvailable())return;
  const route='/pilotsuite-swagger';
  let destination=route;
  const pick=view==='native-zones'?authReturnLocation(view,nativeLocation(view)):null;
  const actor=nativeFacade?.user?.id;
  if(pick&&typeof actor==='string'&&actor){
   try{
    // Match the native panel's one-use return contract. Only passive zone
    // location, never credentials, open drafts or a pending light action.
    const token=Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
    sessionStorage.setItem('ps-native-utility-return',JSON.stringify({token,created:Date.now(),location:{view:'zones',...pick,actor}}));
    destination=route+'?ps-return='+token;
   }catch{/* Same tab, with the native overview as a conservative return. */}
  }
  if(window.top===window)location.assign(destination);
  else{
   appUtility.swagger.note.textContent='Home Assistant soll die Lichtprüfung im selben Fenster öffnen. Falls die Ansicht nicht wechselt, öffne Swagger im nativen PilotSuite-Menü.';
   window.parent.postMessage({type:'home-assistant/navigate',path:destination},location.origin);
  }
 }
 function updateSwaggerHandoff(){
  const handoff=appUtility?.swagger;
  if(!handoff)return;
  const enabled=nativeSwaggerAvailable()&&swaggerHostAvailable();
  handoff.open.hidden=!enabled;
  const note=enabled?
   'Die native Lichtprüfung öffnet im selben Fenster. Dort bleiben Vorschau und Bestätigung getrennt. „Zurück zu PilotSuite“ führt zur nativen Ansicht.':
   'Die native Lichtprüfung ist für diese Verbindung nicht bestätigt. Unten bleibt die API-Referenz mit Lesetests verfügbar.';
  if(handoff.note.textContent!==note)handoff.note.textContent=note;
 }
 function closeAppUtility({switching=false}={}){
  const current=appUtility;if(!current)return;
  closeChatLocalStyx({focus:false});
  appUtility=null;current.dialog.close?.();current.dialog.remove();
  if(current.inFlow){
   main.classList.remove('ps-maintenance-in-flow');
   for(const [link,currentPage] of current.navigation){
    if(currentPage===null)link.removeAttribute('aria-current');else link.setAttribute('aria-current',currentPage);
   }
  }
  if(switching)return;
  syncNativeRender(nativeFacade);
  if(current.opener?.isConnected)current.opener.focus();
  if(nativeFacade?.panelContract.mode==='stock'&&Object.hasOwn(nativeRoutes,view))void openNativeView(view);
 }
 function returnFromAppUtility(){
  if(!appUtility||returnFromChatLocalStyx())return;
  if(history.state?.psAppUtility===appUtility.route)history.back();
  else closeAppUtility();
 }
 function openAppUtility(route,opener,{push=true,section=''}={}){
  if(!localUtilities||!Object.hasOwn(appUtilityRoutes,route)||appUtility&&!appUtility.inFlow)return false;
  const target=new URL(route,nativeBase);
  if(target.origin!==location.origin||target.pathname!==location.pathname+route)return false;
  const maintenanceSection=route==='maintenance'&&[...settingsMaintenanceLinks.values()].includes(section)?section:'';
  const wikiSection=route==='dokumentation'&&section==='#aenderungsverlauf'?section:'';
  const brainChat=route==='chat'&&section==='brain-chat';
  const utilitySection=brainChat?'brain-chat':maintenanceSection||wikiSection;
  if(appUtility){
   if(route===appUtility.route&&utilitySection===appUtility.section){appUtility.back.focus();return true;}
   closeAppUtility({switching:true});
  }
  if(maintenanceSection||wikiSection)target.hash=maintenanceSection||wikiSection;
  else if(brainChat)target.hash='#styx-brain-draft';
  cancelNativeRecovery();nativePanel?.sceneAftercheckFlow?.clear();nativePanel?.ruleOperationProof?.clear();nativePanel?.pendingRuleFeedback?.clear();nativePanel?.ruleBlueprints?.clear();nativePanel?.pauseBrainActivity?.();nativeFacade?.cancelLegacyHabitusObservation?.();clearStockView();
  const inFlow=route==='maintenance';
  const dialog=E(inFlow?'section':'dialog','',inFlow?'ps-app-utility ps-app-utility-in-flow':'ps-app-utility'),header=E('header','','ps-app-utility-bar');
  const label=E(inFlow?'h2':'strong',appUtilityRoutes[route]),back=B('Zurück zu PilotSuite',returnFromAppUtility);
  const frame=E('iframe','','ps-app-utility-frame');
  if(route==='maintenance')frame.dataset.psMaintenancePanel='true';
  dialog.setAttribute('aria-label',appUtilityRoutes[route]);frame.title=appUtilityRoutes[route];
  header.append(label,back);dialog.append(header);
  let swagger=null;
  if(route==='swagger'){
   const section=E('section','','ps-app-swagger-native');
   section.setAttribute('aria-label','Native Lichtprüfung');
   const note=E('p'),open=B('Native Lichtprüfung öffnen',openNativeSwagger);
   note.setAttribute('role','status');
   section.append(note,open);dialog.append(section);swagger={note,open};
  }
  dialog.append(frame);
  const navigation=inFlow?[...sidebar.querySelectorAll('a')].map(link=>[link,link.getAttribute('aria-current')]):[];
  nativePanel?.withdrawScheduleWindows?.();nativePanel?.withdrawSensorReportTimes?.();nativePanel?.withdrawSensorHealth?.();nativePanel?.withdrawHousePresence?.();nativePanel?.withdrawDepartureScope?.();
  appUtility={route,section:utilitySection,dialog,opener,frame,label,back,inFlow,navigation,localStyx:null,localStyxOpener:null,swagger};
  retireDirectOriginal();retireBorrowedFacade();
  if(inFlow){
   for(const [link] of navigation){
    if(link.getAttribute('href')===route+maintenanceSection)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
   }
  }
  updateSwaggerHandoff();updateMaintenanceAttestation();
  if(push){const {psAppUtilitySection,psChatLocalStyx,...previous}=history.state??{};history.pushState({...previous,psAppUtility:route,...(utilitySection?{psAppUtilitySection:utilitySection}:{})},'',location.href);}
  dialog.addEventListener('cancel',event=>{event.preventDefault();returnFromAppUtility();});
  frame.addEventListener('load',()=>{
   if(appUtility?.dialog!==dialog)return;
   try{
    const child=frame.contentDocument;if(!child)return;
    const here=new URL(child.URL);
    if(here.origin===location.origin&&here.pathname===location.pathname){returnFromAppUtility();return;}
    if(here.origin!==location.origin||!here.pathname.startsWith(location.pathname))return;
    if(route==='dokumentation'&&here.pathname===target.pathname&&here.hash==='#aenderungsverlauf'){
     const historySection=child.getElementById('aenderungsverlauf');
     const details=historySection?.querySelector('details');
     if(details)details.open=true;
    }
    child.addEventListener('click',event=>{
     const link=event.target.closest('a[href]');
     if(!link||link.target||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
     const dest=new URL(link.href);
     // A Wiki contents jump is local to the already-open document. A child
     // hash navigation would create a joint session-history entry, causing
     // the modal's single Back action to traverse the iframe instead of close.
     if(route==='dokumentation'&&here.pathname===target.pathname&&dest.origin===here.origin&&
        dest.pathname===here.pathname&&dest.search===here.search&&/^#[a-z][a-z0-9-]*$/.test(dest.hash)){
      const section=child.getElementById(dest.hash.slice(1));
      if(section){event.preventDefault();section.tabIndex=-1;section.focus({preventScroll:true});section.scrollIntoView({block:'start'});return;}
     }
     const peer=route==='dokumentation'?'swagger':route==='swagger'?'dokumentation':null;
     if(peer&&here.pathname===target.pathname&&dest.href===new URL(peer,nativeBase).href){
      // These two internal pages share the App's modal. Update the modal route
      // along with its document so the native capability stays on Swagger only.
      event.preventDefault();
      const opener=appUtility.opener;
      closeAppUtility({switching:true});
      if(openAppUtility(peer,opener,{push:false})){
       const {psAppUtilitySection,...saved}=history.state??{};history.replaceState({...saved,psAppUtility:peer},'',location.href);
      }
      return;
     }
     if(route==='chat'&&here.pathname===target.pathname&&link.dataset.psStyxLocal==='true'&&
        dest.origin===location.origin&&dest.pathname===location.pathname&&!dest.search&&dest.hash===localStyxHash){
      event.preventDefault();openChatLocalStyx(link);return;
     }
     if(route==='maintenance'&&here.pathname===target.pathname&&link.dataset.psMaintenanceConfig==='true'&&
        dest.origin===location.origin&&dest.pathname===location.pathname&&!dest.search&&dest.hash==='#ps-config'){
      event.preventDefault();
      if(dirty())return;
      // Replace the open utility history entry with the selected internal
      // Settings view. Back still returns to the preceding exact App route.
      closeAppUtility({switching:true});
      if(navigate('config',{focus:true,hash:false}))history.replaceState(null,'','#ps-config');
      return;
     }
     if(dest.origin===location.origin&&dest.pathname===location.pathname&&!dest.search){
      event.preventDefault();returnFromAppUtility();
     }
    },true);
   }catch{/* Same-origin boundary and existing navigation behavior remain intact. */}
  });
  frame.src=target.href;
  if(inFlow){main.classList.add('ps-maintenance-in-flow');main.append(dialog);}
  else{document.body.append(dialog);dialog.showModal();}
  back.focus();
  return true;
 }

 const toggle=B('Menü öffnen',()=>{
  const opening=toggle.getAttribute('aria-expanded')!=='true';
  setMenu(opening);
  // The sidebar precedes this toggle in the DOM. Move focus inside so
  // a keyboard user's next Tab reaches the navigation, not page content.
  if(opening&&canonical)close.focus();
 });
 toggle.className='ps-menu-toggle';toggle.setAttribute('aria-controls','ps-sidebar');
 const close=B('Menü schließen',()=>setMenu(false,{focus:true}));
 close.className='ps-menu-close';
 sidebar.id='ps-sidebar';
 function setMenu(open,{focus=false}={}){
  if(!canonical)return;
  sidebar.hidden=!open;document.body.classList.toggle('ps-sidebar-collapsed',!open);
  toggle.setAttribute('aria-expanded',String(open));toggle.textContent=open?'Menü schließen':'Menü öffnen';
  if(focus)toggle.focus();
 }
 sidebar.append(nav);
 let styxNav=null;
 if(canonical){
  document.body.classList.add('ps-sidebar-navigation');
  topbar.prepend(toggle);sidebar.prepend(close);
  const styx=document.querySelector('[data-ps-primary-styx]')??link('Styx','chat');
  styx.classList.remove('mode');
  if(ingressNative){
   zoneNav=E('details','','ps-sidebar-branch ps-sidebar-zones');
   zoneNavList=E('ul');zoneNavList.setAttribute('aria-label','Direkt zur Habitus-Zone');
   zoneNavStatus=E('p','Mit Home Assistant verbinden, um die Zonen zu lesen.');zoneNavStatus.setAttribute('role','status');
   zoneNavOverview=A('Zonenübersicht','native-zones');
   zoneNav.append(E('summary','Habitus-Zonen'),zoneNavOverview,zoneNavStatus,zoneNavList);
   zoneNav.addEventListener('toggle',loadNativeZoneSidebar);
   const zoneEditor=E('details','','ps-sidebar-branch ps-sidebar-zone-editor');
   zoneEditorMenuLink=A('Habitus-Zonen öffnen','native-zones');
   zoneLabelsMenuLink=E('a','Labels verwalten');zoneLabelsMenuLink.hidden=true;
   zoneLabelsMenuLink.title='Labels im PilotSuite-Zonen-Editor öffnen.';
   zoneLabelsMenuLink.addEventListener('click',event=>{if(!nativeLabelAdminAvailable())event.preventDefault();});
   zoneEditor.append(E('summary','Zonen-Editor'),zoneEditorMenuLink,zoneLabelsMenuLink);
   nav.append(zoneNav,A('3D-Brain','native-brain'),zoneEditor);
  }else nav.append(A('Habituszonen','cockpit'),link('3D-Brain','brain'));
  if(ingressNative)nav.append(A('Automationen','native-rules'),A('Szenen','native-scenes'));
  else nav.append(A('Zonendokumentation','documentation'));
  if(ingressNative){
   styxNav=E('details','','ps-sidebar-branch ps-sidebar-styx');
   styx.textContent='Chat';
   styxNav.append(E('summary','Styx'),styx,A('Zonenauskunft','native-styx'));
   nav.append(styxNav);
  }else nav.append(styx);
  const settingsNav=E('details','','ps-sidebar-branch ps-sidebar-settings');
  settingsNav.append(E('summary','Einstellungen'),A('PilotSuite & Verbindung','config'));
  if(ingressNative)settingsNav.append(A('Habitus-Engine','native-settings'));
  settingsNav.append(link('Version und Update','maintenance#maintenance-updates'));
  const helpNav=E('nav','','ps-sidebar-sections');
  helpNav.setAttribute('aria-label','Wiki und API');
  helpNav.append(E('small','Wiki und API'),link('Dokumentation','dokumentation'),link('Änderungsverlauf','dokumentation#aenderungsverlauf'),link('Swagger','swagger'));
  sidebar.append(helpNav);
  nav.append(settingsNav,link('Diagnose','maintenance'));
  productEvidence.remove();
  setMenu(!smallScreen.matches);
  smallScreen.addEventListener('change',()=>setMenu(!smallScreen.matches));
  sidebar.addEventListener('keydown',event=>{
   if(event.key==='Escape'){event.preventDefault();setMenu(false,{focus:true});}
  });
  window.addEventListener('pageshow',event=>{
   if(event.persisted&&smallScreen.matches)setMenu(false);
  });
 }else for(const id of ['cockpit','config'])nav.append(A(names[id],id));
 const foot=E('div','','ps-sidebar-foot'),theme=E('select');theme.setAttribute('aria-label','Farbschema');
 for(const [id,title] of [['auto','Systemdarstellung'],['light','Hell'],['dark','Dunkel']])theme.append(new Option(title,id));
 theme.value=prefs.theme;theme.addEventListener('change',()=>{prefs.theme=theme.value;appearance();savePrefs();});
 if(canonical)foot.append(theme);
 else foot.append(theme,link('Sicherung & Wiederherstellung','maintenance'));
 sidebar.append(foot);
 document.body.insertBefore(sidebar,topbar);
 $('refresh').textContent='Bestand aktualisieren';document.querySelector('.topbar').append($('refresh'));
 document.querySelector('.topbar .mode').textContent='Zonen · Zuordnungen · Dokumentation';
 document.querySelector('footer').textContent='PilotSuite · Habituszonen nachvollziehbar aufbauen.';
 const heading=E('div','','ps-page-heading'),title=E('h2');title.id='ps-view-title';title.tabIndex=-1;
 const subtitle=E('p','Bereiche und Tags zu einer klaren Zonenstruktur verbinden.','ps-muted');heading.append(title,subtitle);
 for(const child of [...main.children])child.hidden=true;
 main.prepend(heading,notice);heading.hidden=false;
 const context=$('zone-overview');context.hidden=false;
 nativeHost=E('section','','panel');nativeHost.id='ps-native-workspace';nativeHost.hidden=true;nativeHost.setAttribute('aria-label','Native Habitus-Bedienung');main.append(nativeHost);
 if(ingressNative){
  sceneEditorHandoff=E('section','','panel');sceneEditorHandoff.id='ps-native-scene-handoff';sceneEditorHandoff.hidden=true;
  sceneEditorHandoff.setAttribute('aria-label','Szenen in Home Assistant');
  sceneEditorLink=E('a','HA-Szeneneditor öffnen (neuer Tab)');
  sceneEditorLink.target='_blank';sceneEditorLink.rel='noopener noreferrer';
  sceneEditorLink.addEventListener('click',event=>{if(!sceneEditorHandoffAvailable())event.preventDefault();});
  sceneEditorHandoff.append(E('h2','Szenen in Home Assistant'),
   E('p','Dauerhafte Szenen bearbeitest du in Home Assistant. PilotSuite speichert oder startet hier keine Szene und übergibt keine Momentaufnahme.'),sceneEditorLink);
  main.append(sceneEditorHandoff);
 }

 for(const id of ['zone-toggle','zone-counts','zone-summary','zone-state-message'])$(id).hidden=true;
 $('zone-edit').textContent='Struktur bearbeiten';
 const cockpit=E('section','','panel');cockpit.id='ps-cockpit';
 const connection=E('p','','ps-muted');connection.id='ps-connection';
 if(!operatorPreview)connection.setAttribute('role','status');
 const incident=$('ps-latest-incident');if(incident){cockpit.append(incident);incident.hidden=false;}
 const search=E('input');search.type='search';search.id='ps-zone-search';search.placeholder='Name oder Bereich';
 const searchLabel=E('label','Zone finden');searchLabel.append(search);
 const cards=E('div','','ps-zone-grid');cards.id='ps-zone-grid';cockpit.append(connection,searchLabel);
 const inventoryButton=B(productEvidence?'HA-Zonen erneut lesen':'Gesamten Habitus-Bestand lesen',readHabitusInventory);
 const inventoryPanel=E('section','','ps-habitus-inventory');inventoryPanel.id='ps-habitus-inventory';inventoryPanel.hidden=true;
 inventoryButton.setAttribute('aria-controls',inventoryPanel.id);
 const inventoryStatus=E('p');inventoryStatus.setAttribute('role','status');
 const inventoryBody=E('div');inventoryPanel.append(E('h3',productEvidence?'In Home Assistant erkannte Habituszonen':'Hirnkarte · Habitus-Bestand'),inventoryStatus,inventoryBody,renderHabitusGuidance());
 let inventoryPending=false,inventoryRequested=false,inventoryDetailOpen=false,ruleRead=null,setupSourceNote=null;
 function placeNativeModules(parent,surface,modules){
  const slots=modules.filter(([,node])=>node).map(([role,node,kind='content'])=>({role,node,kind}));
  const planner=window.PilotSuiteNativeHabitusLayout;
  for(const entry of planner?.plan(surface,slots)??slots.map(slot=>({id:slot.role}))){
   const node=slots.find(slot=>slot.role===entry.id).node;
   node.dataset.psNativeModule=entry.id;
   if(entry.collapsed&&node.tagName==='DETAILS')node.open=false;
   parent.append(node);
  }
 }
 let graphReturn=null,inspectorDetails=null;
 const chatPath=document.querySelector('.topbar a[href="chat"]')?.getAttribute('href');
 const runInspectorAvailable=document.body.dataset.psRunInspector==='true';
 if(productEvidence){
  const atlas=E('div');atlas.append(inventoryButton,inventoryPanel);
  placeNativeModules(cockpit,'overview',[['hero',connection],['atlas',atlas],['notices',incident]]);
 }else if(!operatorPreview)cockpit.append(inventoryButton,inventoryPanel);
 if(productEvidence)cockpit.append(E('h3','Gespeicherte PilotSuite-Profile'));
 cockpit.append(cards);context.after(cockpit);
 async function readHabitusInventory(){
  if(inventoryPending)return;
  retireDirectOriginal();directInventoryGeneration++;
  ruleRead?.abort();
  ruleRead=null;
  inventoryRequested=true;inventoryPending=true;inventoryButton.setAttribute('aria-disabled','true');inventoryPanel.hidden=false;
  const lastRoom=inventoryBody.querySelector('.ps-rooms')?.dataset.chosen;
  const previousDetails=inventoryBody.querySelector('[data-ps-inventory-secondary]');
  if(previousDetails)inventoryDetailOpen=previousDetails.open;
  inventoryBody.replaceChildren();inventoryStatus.textContent='Habitus-Bestand wird gelesen …';
  if(setupSourceNote)setupSourceNote.textContent='Vorhandene Habitus-Zonen werden gelesen …';
  const requested=new URLSearchParams(location.search),anchor=requested.get('habitus_zone');
  const single=productEvidence&&requested.get('habitus_view')==='zone';
  let back=null;
  if(single){
   const url=new URL(location.href);
   for(const key of ['habitus_view','habitus_zone','habitus_entity'])url.searchParams.delete(key);
   url.hash='ps-cockpit';back=E('a','Alle Habituszonen');back.href=url.href;
   inventoryBody.append(back);
  }
  try {
   const data=await json('api/v1/habitus-inventory',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
   if(data.source_status==='label_missing'){
    inventoryStatus.textContent='Habitus-Quelllabel fehlt. Die Zahl der Zonen ist unbekannt.';
    if(setupSourceNote)setupSourceNote.textContent='Erkannte Zonen: unbekannt. Die Zuordnungen bleiben unverändert.';
    return;
   }
   const snapshot=data.source_status==='lab_snapshot';
   if((!snapshot&&data.source_status!=='current')||data.total!==data.items.length)throw Error('Unvollständiger Bestand');
   inventoryStatus.textContent=`${data.total} Habituszonen`;
   if(setupSourceNote)setupSourceNote.textContent=snapshot?'Nur Laborbeispiel. Keine Hausdaten übernommen.':
    `Erkannte Habitus-Zonen: ${data.total}. Quelle: Home Assistant. Bestehende Zuordnungen werden nicht überschrieben.`;
   if(snapshot)inventoryBody.append(E('p',`Labor-Snapshot · pseudonymisierte HA-Struktur · gelesen: ${formatTime(data.observed_at)}. Kein Live-Zugriff auf den Haushalt.`, 'ps-warning'),
    E('p','Stichzeitpunkt statt Live-Bestand. Die Projektion erfasst Anker und ausgewähltes Registry-Inventar; fehlende Objekte sind kein Beleg für deren Abwesenheit. Keine gespeicherten Rollen, Beobachtungen oder historischen Läufe.', 'ps-muted'));
   const nativeReadings=data.native_readings===true;
   const rooms=productEvidence&&nativeReadings&&!single&&window.PilotSuiteRooms;
   if(rooms)inventoryBody.append(rooms.render(data,habitusLink,lastRoom,directAppOverview&&data.source_status==='current'&&borrowedAppFrame()?directOriginalButton:null));
   if(nativeReadings){const usable=data.items.filter(row=>row.covered_area_ids?.length).length;
    inventoryBody.append(E('p',`${usable} nativ zugeordnet · ${data.total-usable} nicht eindeutig bestätigt.`, 'ps-muted'));}
   if(!nativeReadings)inventoryBody.append(E('p',`${data.counts.bound} gebunden · ${data.counts.open} offen · ${data.counts.ambiguous} mehrdeutig · ${data.counts.unreadable} nicht prüfbar.`));
   inventoryBody.append(
    E('p',snapshot?'Quellmarker: habitus_zone. HA-Bereiche und Etagen sind keine Habituszonen.':`Quelle: Home Assistant · Label habitus_zone · Gelesen: ${formatTime(data.observed_at)}. HA-Bereiche und Etagen sind keine Habituszonen.`,'ps-muted'),
    E('p',nativeReadings?'Zustände vom Zeitpunkt der HA-Abfrage. Verlauf und ausgeführte Regeln benötigen eigene Belege.':'Die Karte zeigt geprüfte Struktur, keinen laufenden Zustand. Regeln und Beobachtungen benötigen eigene Belege.','ps-muted'));
   const native=single?renderNativeInventory(data.native_objects.filter(row=>row.zone_links.some(edge=>edge.anchor_id===anchor))
    .map(row=>({...row,zone_links:row.zone_links.filter(edge=>edge.anchor_id===anchor)})),data.items.filter(row=>row.anchor_id===anchor),snapshot)
    :renderNativeInventory(data.native_objects,data.items,snapshot);
   if(data.native_objects_status==='limit_exceeded')inventoryBody.append(E('p','Automationen, Szenen und Skripte: Bestand zu groß für diese Ansicht.','ps-warning'));
   const groups=new Map(), attentionTargets=new Map();
   const secondary=rooms?E('details'):null;
   if(secondary){
    secondary.dataset.psInventorySecondary='true';
    secondary.append(E('summary','Bestand und Diagnose'));
    secondary.open=Boolean(anchor)||inventoryDetailOpen;
    inventoryBody.append(secondary);
   }
   const statusHost=secondary||inventoryBody;
   if(productEvidence&&nativeReadings&&!single)statusHost.append(E('h4','Statusliste · Alle Zonen'));
   for(const row of data.items){if(single&&row.anchor_id!==anchor)continue;const key=row.floor_id||'';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
   for(const [floor,rows] of [...groups].sort(([a],[b])=>a.localeCompare(b))){
    const group=E('section','','ps-habitus-floor'),nodes=E('div','',productEvidence&&nativeReadings?'ps-habitus-nodes ps-habitus-status-list':'ps-habitus-nodes');
    group.append(E('h4',floor?`Etage ${floor}`:'Etage nicht zugeordnet'),nodes);
    for(const row of rows){
     const entities=new Map();
     const branch=renderHabitusBranch(row,native.byZone.get(row.anchor_id)||[],nativeReadings,data,entities,!single&&!rooms);
     attentionTargets.set(row.anchor_id,attentionTargets.has(row.anchor_id)?null:{row,branch,entities});
     nodes.append(branch);
    }
    if(!single)statusHost.append(group);
   }
   if(productEvidence&&nativeReadings&&!single){
    const attention=renderHabitusAttention(data.attention,attentionTargets);
    if(attention)inventoryBody.append(attention);
   }
   if(!single&&data.native_objects_status!=='limit_exceeded')statusHost.append(native.panel);
   if(productEvidence&&nativeReadings&&anchor){
    const target=attentionTargets.get(anchor),entity=requested.get('habitus_entity');
    const detail=entity&&target?.entities.get(entity)?.detail;
    if(target?.row.native_anchor_valid&&target.row.area_labels.some(tag=>tag.status==='confirmed')&&(!entity||detail)){
     if(single){
      const heading=E('h4',`Einzelzone · ${target.row.name}`);
      inventoryBody.append(heading);
      const attention=renderHabitusAttention(data.attention,attentionTargets,{anchor});
      if(attention)inventoryBody.append(attention);
      inventoryBody.append(target.branch);
      if(data.native_objects_status!=='limit_exceeded'){
       native.panel.firstElementChild.textContent=`Rohbestand · ${native.panel.firstElementChild.textContent}`;
       inventoryBody.append(native.panel);
      }
     }
     target.branch.open=true;
     if(detail)detail.open=true;
    }else inventoryStatus.textContent+=' · Verlinkte Zone oder Entität nicht bestätigt.';
   }else if(single)inventoryStatus.textContent+=' · Verlinkte Zone nicht bestätigt.';
  } catch(error) {inventoryBody.replaceChildren(...(back?[back]:[]));inventoryStatus.textContent=error.sourceStatus==='limit_exceeded'?'HA-Bestand zu groß für diese Ansicht. Es wird keine unvollständige Zonenliste angezeigt.':error.sourceStatus==='lab_snapshot_unavailable'?'Labor-Snapshot nicht lesbar. Die Zahl der Zonen ist unbekannt.':'HA-Bestand nicht lesbar. Die Zahl der Zonen ist unbekannt.';
   if(setupSourceNote)setupSourceNote.textContent='Erkannte Zonen: unbekannt. Home Assistant hat keinen vollständigen Bestand geliefert.';
  }
  finally {inventoryPending=false;inventoryButton.removeAttribute('aria-disabled');}
 }
 function renderHabitusAttention(attention,targets,{anchor}={}){
  if(!attention)return null;
  const section=E('section');
  if(attention.status==='limit_exceeded'){
   section.append(E('h4','Was braucht Aufmerksamkeit?'),E('p','Hinweise sind für diesen Bestand nicht vollständig verfügbar.','ps-warning'));
   return section;
  }
  if(attention.status!=='current'||!Array.isArray(attention.items))return null;
  const labels={state_missing:'Kein Zustand gemeldet',state_unknown:'Zustand unbekannt',state_unavailable:'Nicht verfügbar',
   measurement_stale:'Messwert veraltet',binding_missing:'Zuordnung fehlt',binding_ambiguous:'Zuordnung mehrdeutig',identity_replaced:'In HA ersetzt'};
  const list=E('ul','','ps-habitus-edges'),jumps=new Map();
  for(const hint of attention.items){
   if(!hint||!Object.hasOwn(labels,hint.reason))continue;
   if(anchor!==undefined&&hint.anchor_id!==anchor)continue;
   const zone=targets.get(hint.anchor_id),destination=hint.destination;
   const sameZone=zone?.row.native_anchor_valid&&zone.row.reason!=='saved_anchor_identity_mismatch'&&destination?.anchor_id===hint.anchor_id;
   const entity=sameZone&&destination.entity_id===hint.entity_id&&zone.entities.get(destination.entity_id);
   const node=entity?.detail||(sameZone&&destination.entity_id===undefined&&zone.branch);
   const text=[zone?.row.name||hint.anchor_id,entity?.name||hint.entity_id,labels[hint.reason]].filter(Boolean).join(' · ');
   const item=E('li');
   if(node){
    if(!jumps.has(node))jumps.set(node,graphDestination(node,'Zurück zum Hinweis',{atEnd:node===zone.branch}));
    const link=B(text,()=>{
     const secondary=zone.branch.closest('[data-ps-inventory-secondary]');
     if(secondary)secondary.open=true;
     zone.branch.open=true;jumps.get(node)(link);
    });item.append(link);
   }else item.append(E('span',text));
   list.append(item);
  }
  if(!list.childElementCount)return null;
  section.append(E('h4','Was braucht Aufmerksamkeit?'),list);return section;
 }
 function renderHabitusGuidance(){
  const section=E('section'),result=E('div');
  result.setAttribute('aria-live','polite');
  const read=B('Hilfe zum Lesen der Hirnkarte',async()=>{
   if(read.getAttribute('aria-busy')==='true')return;
   read.setAttribute('aria-busy','true');result.textContent='Lesehilfe wird geladen …';
   try {
    const guidance=await json('api/v1/habitus-guidance',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
    const status={disabled:'Wissensatlas nicht aktiviert.',unavailable:'Atlas-Auszug nicht verfügbar.',invalid:'Atlas-Auszug nicht verifiziert.',live_unavailable:'Wissensatlas derzeit nicht erreichbar.',live_invalid:'Wissensatlas-Antwort nicht verifiziert.'};
    const atlasSource={atlas_snapshot:'Redaktioneller Wissensatlas-Auszug',atlas_live:'Redaktioneller Wissensatlas · Direktabruf'}[guidance.source];
    const origin=atlasSource&&guidance.atlas_status==='verified'
      ? `${atlasSource} · ${guidance.revision} · ${guidance.reference}`
      : `Lokale Hilfe · ${status[guidance.atlas_status]}`;
    result.replaceChildren(E('p',origin,'ps-muted'),E('p',guidance.text));
   } catch {result.textContent='Lesehilfe konnte nicht geladen werden. Die Bestandsansicht bleibt verfügbar.';}
   finally {read.removeAttribute('aria-busy');}
  });
  section.append(read,result);return section;
 }
 function graphTimeline(row,automation){
  const params=new URLSearchParams({zone:row.zone_id,revision:String(row.revision)});
  if(automation)params.set('automation',automation);
  else params.set('timeline','30m');
  const link=E('a','Zeitleiste in Styx öffnen','ps-habitus-jump');link.href=chatPath+'?'+params+'#brain-map';
  return link;
 }
 async function openGraphDocumentation(row,origin,automation){
  if(dirty())return say('Offene Änderungen zuerst speichern oder abbrechen.');
  await loadSelection(row.zone_id);
  if(view!=='cockpit'||!origin.isConnected)return;
  if(!basis()||structureData.zone_id!==row.zone_id||structureData.revision!==row.revision){
   return say('Zonenbasis nicht mehr bestätigt. Habitus-Bestand erneut lesen.');
  }
  if(!navigate('documentation',{focus:!automation}))return;
  graphReturn={origin,zone:row.zone_id,revision:row.revision};graphBack.hidden=false;
  if(automation&&inspectorDetails){
   window.PilotSuiteOrganization.selectAutomation(automation);
   inspectorDetails.open=true;
   inspectorDetails.querySelector('#org-load').focus();
  }else if(!runInspectorAvailable)void readZoneEvidence();
 }
 async function openGraphEditor(row,origin){
  if(dirty())return say('Offene Änderungen zuerst speichern oder abbrechen.');
  await loadSelection(row.zone_id);
  if(view!=='cockpit'||!origin.isConnected||dirty())return;
  // The graph pin can be newer than the local tab list; the editor then checks both fresh reads.
  if(structureData?.zone_id!==row.zone_id||structureData.revision!==row.revision||!structureData.profile){
   return say('Zonenbasis nicht mehr bestätigt. Habitus-Bestand erneut lesen.');
  }
  if(navigate('config',{focus:true}))await openZoneEditor(true,{source:{anchor_id:row.anchor_id,zone_id:row.zone_id,revision:row.revision}});
 }
 window.PilotSuiteInvalidateHabitusInventory=()=>{inventoryRequested=false;};
 const graphTypes={automation:'Automation',scene:'Szene',script:'Skript',helper:'Helfer',sensor:'Sensor',entity:'Entität'};
 const graphLabelStates={confirmed:'eindeutig',missing:'fehlt in HA',ambiguous:'mehrdeutig',other:'kein Habitus-Zonenlabel',unresolved:'Mitgliedschaft nicht bestätigt'};
 const graphSavedEdgeLabels={confirmed_role:'Öffentliche Ankerrolle',confirmed_member:'Gespeichertes Mitglied',configured_reference:'Konfigurierter HA-Verweis, kein Nachweis eines Regelziels',organization_role:'Gespeicherte Funktionsrolle'};
 function addSavedGraphEdge(node,edge){
  const role=edge.kind==='configured_reference'?linkNames[edge.role]:edge.role;
  node.append(E('p',`${graphSavedEdgeLabels[edge.kind]}${role?' · '+role:''}`),E('small',edge.kind==='organization_role'?'Quelle: gespeicherte Funktionsrolle + HA-Registry':'Quelle: gespeicherte Struktur + HA-Registry'));
 }
 function renderNativeInventory(objects,zones,snapshot){
  const panel=E('details','','ps-habitus-branch'), list=E('ul','','ps-habitus-edges');
  panel.append(E('summary',`${objects.length} Automationen, Szenen und Skripte im HA-Bestand`),
   E('p','Mitgliedschaft erfordert eine eindeutige stabile Registry-Identität und ein direktes Objektlabel mit eindeutigem Habitus-Zonenlabel. Standort, Gerätelabels und gespeicherte Verweise bleiben getrennt. HA-„Verwandt“, Regelziele und Ausführungen werden hier nicht ausgewertet.','ps-muted'),list);
  const statuses={member:'Direkt zugeordnet',unassigned:'Nicht direkt zugeordnet',ambiguous:'Zuordnung mehrdeutig oder Label fehlt',registry_missing:'Keine Entitätsregistry-Zuordnung lesbar',identity_missing:'Stabile Registry-Identität fehlt',identity_ambiguous:'Stabile Registry-Identität ist mehrdeutig'};
  const byZone=new Map(), zoneById=new Map(zones.map(row=>[row.anchor_id,row])), savedByTarget=new Map();
  for(const row of zones)for(const edge of row.edges){
   if(!savedByTarget.has(edge.target))savedByTarget.set(edge.target,[]);
   savedByTarget.get(edge.target).push({...edge,anchor_id:row.anchor_id});
  }
  for(const row of objects){
   const item=E('li'),node=E('details','','ps-habitus-object');node.dataset.target=row.entity_id;
   const title=`${graphTypes[row.object_type]} · ${row.entity_id}`, summary=E('summary',`${title} · ${statuses[row.status]}`);
   let origin=null;
   const back=B('Zurück zur Zone',()=>{origin?.focus();back.hidden=true;origin=null;});back.hidden=true;
   node.append(summary,back);
   if(row.name!==row.entity_id)node.append(E('p',row.name));
   if(row.disabled)node.append(E('p','In der HA-Registry deaktiviert.'));
   if(!snapshot&&!row.disabled){const original=directOriginalButton(row.entity_id,row.name);if(original)node.append(original);}
   if(row.reading_status)node.append(E('p',`HA-Regelzustand: ${inventoryReading(row.reading,row.reading_status)} · kein Laufbeleg`));
   if(row.area_id)node.append(E('p',`HA-Bereich: ${row.area_name||row.area_id}${row.area_inherited?' (über Gerät)':''}.`,'ps-muted'));
   for(const [tags,source] of [[row.entity_labels,'Direktes Entitätslabel · HA-Entitätsregistry'],[row.device_labels,'Direktes Gerätelabel · HA-Geräteregistry']]){
    for(const tag of tags)node.append(E('small',`${source}: ${tag.name} (${tag.label_id}) · ${graphLabelStates[tag.status]}.`));
   }
   const relations=new Map();
   for(const edge of [...row.zone_links,...(savedByTarget.get(row.entity_id)||[])]){
    if(!relations.has(edge.anchor_id))relations.set(edge.anchor_id,[]);
    relations.get(edge.anchor_id).push(edge);
   }
   for(const [id,edges] of relations){
    const zone=zoneById.get(id), group=E('section');
    group.append(E('h5',`${zone.name} · ${id}`));
    for(const edge of edges){
     if(edge.kind==='native_membership')group.append(E('p',`Direkte Mitgliedschaft am Objekt · ${edge.label_id} · HA-Entitäts- und Bereichsregistry`));
     else if(edge.kind==='unresolved_label_context')group.append(E('p',`Direktes Objektlabel, Zonenbezug nicht bestätigt · ${edge.label_id} · HA-Entitätsregistry`));
     else if(edge.kind==='device_label_inheritance')group.append(E('p',`Gerätelabel, geerbter Kontext · ${edge.label_id} · HA-Geräteregistry`));
     else if(edge.kind==='area_location')group.append(E('p',edge.source==='ha_device_registry'?'Bereichslage über Gerät · HA-Geräteregistry':'Nur Bereichslage · HA-Entitätsregistry'));
     else addSavedGraphEdge(group,edge);
    }
    const hasRunRole=edges.some(edge=>edge.kind==='organization_role');
    if(!snapshot&&runInspectorAvailable&&row.object_type==='automation'&&hasRunRole){
     const jumps=E('div','','ps-habitus-links');
     if(inspectorDetails){const inspect=B('Im Bestandsinspektor öffnen',()=>openGraphDocumentation(zone,inspect,row.entity_id));jumps.append(inspect);}
     if(chatPath)jumps.append(graphTimeline(zone,row.entity_id));
     if(jumps.childElementCount)group.append(jumps);
     else group.append(E('p','Kein Laufzugang in diesem Profil verfügbar.','ps-muted'));
    }else if(row.object_type==='automation'&&!hasRunRole){
     group.append(E('p','Für diese Zone fehlt die bestätigte Funktionsrolle der Automation. Das Objektlabel allein bindet keinen Lauf.','ps-muted'));
    }
    node.append(group);
    if(productEvidence&&!snapshot&&!row.disabled&&zone.native_anchor_valid&&zone.area_labels.some(tag=>tag.status==='confirmed')&&
      zone.physical_inventory.status==='current'&&['automation','script'].includes(row.object_type)&&
      edges.some(edge=>['native_membership','area_location','device_label_inheritance'].includes(edge.kind))){
     group.append(renderRuleRelationships(id,row.entity_id));
    }
    const jump=B(title,()=>{origin=jump;back.hidden=false;panel.open=true;node.open=true;summary.focus();});
    const kinds=new Set(edges.map(edge=>edge.kind));
    const context=kinds.has('native_membership')?'Direkte Mitgliedschaft':kinds.has('unresolved_label_context')?'Objektlabel (Zonenbezug nicht bestätigt)':kinds.has('device_label_inheritance')?'Gerätelabel-Kontext':kinds.has('area_location')?'Bereichslage (keine Mitgliedschaft)':'Gespeicherter Bezug';
    const link=E('li');if(kinds.has('native_membership'))link.dataset.haMembership='confirmed';
    link.append(jump,E('small',context,'ps-muted'));
    if(!byZone.has(id))byZone.set(id,[]);
    byZone.get(id).push(link);
   }
   node.append(E('p','Kein Lauf- oder Beobachtungsbeleg aus der Bestandslesung.','ps-muted'));
   if(row.object_type==='automation'&&snapshot)node.append(E('p','Historische Trigger-/Signalidentität und Regel-/Profilrevision sind hier nicht belegt. Der Labor-Snapshot bietet weder Laufzugang noch eine Erklärung für einen konkreten Lauf.','ps-muted'));
   else if(row.object_type==='automation'&&!runInspectorAvailable)node.append(E('p',
    'Laufbeleg in dieser App nicht verfügbar. Es fehlt ein freigegebener, an Zone und ausgewählten Lauf gebundener Lesezugang. Ob die Automation gelaufen ist, bleibt offen.','ps-muted'));
   item.append(node);list.append(item);
  }
  return {panel,byZone};
 }
 function graphDestination(node,backLabel,{atEnd=false}={}){
  let origin;
  const summary=node.firstElementChild;
  const back=B(backLabel,()=>{
   (origin?.getClientRects().length?origin:summary).focus();
   back.hidden=true;origin=null;
  });
  back.hidden=true;node.insertBefore(back,atEnd?null:summary.nextSibling);
  return (from)=>{origin=from;back.hidden=false;node.open=true;summary.focus();};
 }
 function renderZoneOverview(entries){
  const active=entry=>entry.reading?.state&&!['unknown','unavailable'].includes(entry.reading.state);
  const sensors=entries.filter(entry=>entry.id.startsWith('sensor.'));
  const number=new Intl.NumberFormat('de-DE',{maximumFractionDigits:4});
  const format=(value,unit)=>value!=null&&value!==''&&Number.isFinite(Number(value))?`${number.format(Number(value))} ${unit}`:null;
  const cards=[];
  function add(label,entry,value){if(entry&&active(entry)&&value!=null)cards.push([label,value,entry.name]);}
  for(const [label,kind,units] of [['Temperatur','temperature',['°C','°F']],['Luftfeuchte','humidity',['%']],
   ['Aktuelle Leistung','power',['W']]]){
   const matches=sensors.filter(entry=>entry.reading?.device_class===kind);
   if(matches.length!==1)continue;
   const entry=matches[0],r=entry.reading;
   if(units.includes(r.unit))add(label,entry,format(r.state,r.unit));
  }
  const climates=entries.filter(entry=>entry.id.startsWith('climate.'));
  if(climates.length===1){const entry=climates[0],r=entry.reading;
   if(r?.temperature_unit){add('Heizung · Soll',entry,format(r.temperature,r.temperature_unit));
    add('Heizung · Ist',entry,format(r.current_temperature,r.temperature_unit));}}
  if(!cards.length)return null;
  const region=E('section','','ps-zone-state');region.setAttribute('aria-label','Zonenübersicht');
  const dl=E('dl','','ps-zone-state-grid');
  for(const [label,value,source] of cards){const card=E('div');const dd=E('dd');dd.append(E('strong',value),E('small',source,'ps-muted'));
   card.append(E('dt',label),dd);dl.append(card);}
  region.append(E('h4','Zonenübersicht'),dl);return region;
 }
 function projectedState(reading){
  if(!reading?.state)return '';
  const names={on:'Ein',off:'Aus',unavailable:'Offline',unknown:'Unklar',playing:'Wiedergabe',paused:'Pausiert'};
  if(Object.hasOwn(names,reading.state))return names[reading.state];
  return reading.unit?`${reading.state} ${reading.unit}`:reading.state;
 }
 function inventoryReading(reading,status,domain){
  const labels={unknown:'Unbekannt',unavailable:'Nicht verfügbar',missing:'Keine Meldung',unsupported:'Zustand nicht unterstützt'};
  const timer={active:'Läuft',paused:'Pausiert',idle:'Inaktiv'};
  return labels[status]||(domain==='timer'&&timer[reading?.state])||projectedState(reading)||'Nicht belegt';
 }
 function habitusLink(label,anchor,entity,single=false){
  const url=new URL(location.href);url.searchParams.set('habitus_zone',anchor);
  if(entity)url.searchParams.set('habitus_entity',entity);else url.searchParams.delete('habitus_entity');
  if(single)url.searchParams.set('habitus_view','zone');
  url.hash='ps-cockpit';const link=E('a',label);link.href=url.href;return link;
 }
 function renderRuleRelationships(anchor,id){
  const result=E('div');result.setAttribute('role','status');
  const button=B('Regelbeziehungen lesen',async()=>{
   if(ruleRead){result.textContent='Ein Regelabruf läuft bereits. Danach erneut versuchen.';return;}
   const request=new AbortController();ruleRead=request;
   button.setAttribute('aria-disabled','true');result.textContent='Regeldefinition wird gelesen …';
   try {
    const query=new URLSearchParams({zone:anchor,rule:id});
    const report=await json(`api/v1/habitus-rule-graph?${query}`,{cache:'no-store',redirect:'error',signal:AbortSignal.any([request.signal,AbortSignal.timeout(32000)])});
    if(request.signal.aborted||!result.isConnected)return;
    if(report.status!=='current'||report.zone!==anchor||report.rule!==id||!Array.isArray(report.steps))throw Error('Ungültiger Beleg');
    result.replaceChildren(E('p','Struktur einer HA-Regel · kein Nachweis einer Ausführung.'));
    if(!report.steps.length)result.append(E('p','Keine Schritte in der gelesenen Definition belegt.'));
    const steps=E('ol','','ps-habitus-edges'),sections={trigger:'Auslöser',condition:'Bedingung / Schutz',action:'Aktion'};
    const roles={trigger:'Auslöser',condition:'Bedingung / Schutz',target:'Ziel',parameter:'Parameter'};
    const resolutions={registered:'Registriert',missing:'Fehlt',unregistered:'Nicht registriert',identity_missing:'Identität offen',ambiguous:'Mehrdeutig',disabled:'Deaktiviert',unverified:'Nicht bestätigt',dynamic:'Dynamisch · nicht aufgelöst',unresolved:'Nicht aufgelöst',literal:'Fester Wert'};
    const availability={available:'Aktiviert',unavailable:'Deaktiviert',unknown:'Aktivierung offen'};
    for(const step of report.steps){
     const item=E('li');item.append(E('strong',`${sections[step.section]} · ${step.path} · ${availability[step.availability]}`));
     if(step.service)item.append(E('small',step.service));
     const refs=E('ul');for(const ref of step.references){
      refs.append(E('li',[roles[ref.role],ref.helper?'Helper':ref.kind,ref.id||ref.slot,resolutions[ref.resolution]||'Nicht aufgelöst',ref.form==='template_literal'?'Template-Verweis · nicht ausgewertet':null].filter(Boolean).join(' · ')));
     }
     if(refs.childElementCount)item.append(refs);steps.append(item);
    }
    if(steps.childElementCount)result.append(steps);
    if(report.limitations?.length)result.append(E('p','Grenzen: '+report.limitations.join(', '),'ps-muted'));
   } catch(error) {
    if(!request.signal.aborted&&result.isConnected)result.textContent=error.status===404?'Regelzuordnung nicht bestätigt (404).':error.status===409?'Regel oder Zuordnung hat sich beim Lesen geändert (409).':'Regeldefinition nicht verfügbar. Kein aktueller Beleg.';
   } finally {if(ruleRead===request)ruleRead=null;button.removeAttribute('aria-disabled');}
  });
  const host=E('div');host.append(button,result);return host;
 }
 function renderPhysicalInventory({status,devices,entities},savedTargets,liveOriginals=false){
  if(status!=='current')return E('p','HA-Inventar nicht vollständig anzeigbar: Größenlimit überschritten. Geräte- und Entitätenzahl bleiben offen.','ps-muted');
  const inventory=E('details','','ps-habitus-physical');
  inventory.append(E('summary',`HA-Inventar · ${devices.length} Geräte · ${entities.length} Entitäten`),
   E('p','Direkte HA-Zuordnungen gelten ohne PilotSuite-Profil. Geerbte Gerätelabels und Bereichslage bleiben als solche sichtbar; daraus folgt keine Funktionsrolle.','ps-muted'));
  const sources={ha_device_registry:'HA-Geräteregistry',ha_entity_registry:'HA-Entitätsregistry'};
  const kinds={area_location:'Nur HA-Bereichslage',label_context:'Direktes Label, Zonenbezug nicht bestätigt',inherited_label_context:'Geerbtes Gerätelabel · keine direkte Entitätszuordnung',native_membership:'Direkte HA-Zuordnung',unresolved_label_context:'Direktes Label, Registry-Identität offen',device_part:'Geräteteil · keine eigene Zonenmitgliedschaft'};
  const render=()=>{
  if(!inventory.open)return;
  inventory.removeEventListener('toggle',render);
  const byDevice=new Map(), deviceNodes=new Map(), jumpRows=new Map();
  for(const [title,type,rows] of [['Geräte','Gerät',devices],['Entitäten','Entität',entities]]){
   if(!rows.length)continue;
   const group=E('section'),list=E('ul','','ps-habitus-edges');
   const direct=[];
   if(type==='Entität'){
    const count=E('small','','ps-muted');count.setAttribute('role','status');
    const filter=B('Nur Entitäten ohne bestätigte Direktzuordnung',()=>{
     const active=filter.getAttribute('aria-pressed')!=='true';
     filter.setAttribute('aria-pressed',String(active));
     for(const item of direct){
      item.hidden=active;
      const jumpRow=jumpRows.get(item);
      if(jumpRow)jumpRow.hidden=active;
     }
     count.textContent=active?`${rows.length-direct.length} von ${rows.length} Entitäten · Keine automatische Zuordnung.`:`Alle ${rows.length} Entitäten`;
    });
    filter.setAttribute('aria-pressed','false');
    group.append(E('h5',title),filter,count,list);
   }else group.append(E('h5',title),list);
   inventory.append(group);
   for(const entry of rows){
    const item=E('li'),node=E('details','','ps-habitus-object');
    const name=entry.name===entry.id?entry.id:`${entry.name} · ${entry.id}`;
    node.append(E('summary',`${type} · ${name}`));item.append(node);
    if(type==='Gerät'){
     node.dataset.registryDevice=entry.id;deviceNodes.set(entry.id,node);
     const model=entry.model_basis;
     node.append(E('small',model?.source==='ha_device_registry'
       ? `Modellangaben · HA-Geräteregistry: ${[model.manufacturer,model.model,model.model_id&&'Modell-ID '+model.model_id].filter(Boolean).join(' · ')}`
       : 'Keine Modellangabe aus dieser Quelle.', 'ps-muted'),
      E('small','Kein passendes Herstellerhandbuch verifiziert.','ps-muted'),
      E('small','Eine Hausregel oder ein beobachteter Lauf ist daraus nicht ableitbar.','ps-muted'));
    }else{
     node.dataset.registryEntity=entry.id;
     if(liveOriginals&&!entry.disabled){const original=directOriginalButton(entry.id,entry.name);if(original)node.append(original);}
     if(entry.relations.some(edge=>edge.kind==='native_membership'))direct.push(item);
     if(entry.device_id){
      node.append(E('small',`Gerätebezug · HA-Entitätsregistry: ${entry.device_id}`));
      if(deviceNodes.has(entry.device_id)){
       const state=entry.device_part_reading_status?` · ${inventoryReading(entry.device_part_reading,entry.device_part_reading_status)}`:'';
       const go=graphDestination(node,'Zurück zum Gerät'),jump=B(`${type} · ${name}${state}`,()=>go(jump));
       if(!byDevice.has(entry.device_id))byDevice.set(entry.device_id,[]);
       byDevice.get(entry.device_id).push({jump,targetRow:item});
      }
     }
     const saved=savedTargets.get(entry.id);
     if(saved){const jump=B('Gespeicherten Bezug öffnen',()=>saved(jump));node.append(jump);}
    }
    if(entry.disabled)node.append(E('small','In der HA-Registry deaktiviert.'));
    if(entry.device_part_reading_status)node.append(E('small',`Gemeldet am Geräteteil: ${inventoryReading(entry.device_part_reading,entry.device_part_reading_status)}`));
    for(const edge of entry.relations)node.append(E('small',`${kinds[edge.kind]} · ${sources[edge.source]}${edge.label_id?' · '+edge.label_id:''}`));
    if(entry.direct_labels.length)item.append(E('small',`Direkte Labels: ${entry.direct_labels.map(tag=>tag.name===tag.id?tag.id:`${tag.name} (${tag.id})`).join(', ')}`));
    list.append(item);
   }
  }
  for(const [id,jumps] of byDevice){
   const list=E('ul','','ps-habitus-edges');
   for(const {jump,targetRow} of jumps){const item=E('li');jumpRows.set(targetRow,item);item.append(jump,E('small','Gerätebezug · HA-Entitätsregistry'));list.append(item);}
   deviceNodes.get(id).append(list);
  }
  };
  inventory.addEventListener('toggle',render);
  return inventory;
 }
 function renderHabitusBranch(row,nativeLinks,nativeReadings,inventory,attentionEntities,showZoneEntry=false){
  const states={bound:'Anker gebunden',open:'Bindung offen',ambiguous:'Mehrdeutig',unreadable:'Nicht prüfbar'};
  const reasons={duplicate_registry_identity:'Registry-Identität ist mehrfach vorhanden.',invalid_anchor_role_or_identity:'Anker ist deaktiviert, nicht typisiert oder ohne stabile Identität.',multiple_anchor_or_saved_claims:'Anker oder gespeicherte Zonen beanspruchen dieselbe Bindung.',saved_zone_label_not_confirmed:'Keine bestätigte gespeicherte Zuordnung zu einem Ankerlabel.',multiple_saved_anchors:'Mehrere gespeicherte Ankerrollen.',saved_anchor_role_missing:'Gespeicherte Ankerrolle fehlt.',saved_anchor_identity_mismatch:'Gespeicherte und aktuelle Registry-Identität stimmen nicht überein.',saved_label_and_anchor_confirmed:'Gespeichertes Zonenlabel und Ankeridentität passen. Keine Aussage zur Vollständigkeit der übrigen Struktur.'};
  reasons.snapshot_saved_bindings_not_read='Gespeicherte PilotSuite-Bindungen wurden im Snapshot nicht gelesen.';
  const branch=E('details','','ps-habitus-branch');branch.dataset.anchorId=row.anchor_id;
  const nativeConfirmed=row.native_anchor_valid&&row.area_labels.some(tag=>tag.status==='confirmed');
  const state=productEvidence?(nativeReadings&&nativeConfirmed?'Aus Home Assistant zugeordnet':
   {bound:'Lokal verbunden',open:'Lokal nicht bestätigt',ambiguous:'Lokale Bindung mehrdeutig',unreadable:'Lokale Bindung nicht prüfbar'}[row.status]):states[row.status];
  const summary=E('summary',`${row.name} · ${state}`);
  if(productEvidence){const direct=nativeLinks.filter(link=>link.dataset.haMembership==='confirmed').length;
   if(direct)summary.append(E('small',` · ${direct} direkte HA-${direct===1?'Zuordnung':'Zuordnungen'}`,'ps-muted'));}
  if(productEvidence&&nativeReadings){
   summary.classList.add('ps-habitus-status-row');
   if(nativeConfirmed&&row.anchor_reading_status){
    const state=inventoryReading(row.anchor_reading,row.anchor_reading_status);
    const anchor=E('span',` · HA-Präsenzanker: ${state}`,'ps-muted');
    anchor.title=`${row.anchor_id} · gemeldeter Zustand, keine PilotSuite-Auswertung`;
    summary.append(anchor);
   }
   const counts=E('span','','ps-habitus-coverage');counts.setAttribute('aria-label','Direkt zugeordnete Mitglieder');
   for(const [key,label] of [['devices','Geräte'],['entities','Entitäten'],['automations','Automationen'],['scripts','Skripte']]){
    const count=nativeConfirmed?row.member_coverage?.[key]:null;
    const cell=E('span',`${label}: ${Number.isSafeInteger(count)?count:'Offen'}`);cell.dataset.coverage=key;counts.append(cell);
   }
   summary.append(counts);
  }
  if(showZoneEntry&&productEvidence&&nativeReadings&&nativeConfirmed){
   const entry=habitusLink('Zone öffnen',row.anchor_id,null,true);
   entry.classList.add('ps-native-zone-link');
   summary.append(entry);
  }
  branch.append(summary,E('p',`${row.area_name||(row.area_id?`HA-Bereich ${row.area_id}`:'HA-Bereich nicht zugeordnet')} · ${row.anchor_id}`,'ps-muted'));
  if(!productEvidence||!nativeReadings||!nativeConfirmed)branch.append(E('p',reasons[row.reason]));
  const fromHA=productEvidence&&nativeReadings&&row.physical_inventory.status==='current';
  const directlyAssigned=fromHA?row.physical_inventory.entities.filter(entry=>entry.relations.some(edge=>edge.kind==='native_membership')):[];
  if(fromHA&&nativeConfirmed){
   const readings=E('span','','ps-habitus-coverage');
   for(const [label,kind] of [['Temperatur','temperature'],['Feuchte','humidity'],['Helligkeit','illuminance'],['Leistung','power']]){
    const sources=directlyAssigned.filter(entry=>entry.id.startsWith('sensor.')&&entry.reading?.device_class===kind);
    const value=sources.length===1?inventoryReading(sources[0].reading,sources[0].reading_status):sources.length?'Mehrdeutig':'Keine belegte Quelle';
    readings.append(E('span',`${label}: ${value}`));
   }
   summary.append(readings);
  }
  if(fromHA){const overview=renderZoneOverview(directlyAssigned);if(overview)branch.insertBefore(overview,summary.nextSibling);}
  if(productEvidence&&nativeReadings&&nativeConfirmed&&row.covered_subareas?.length){
   const section=E('section'), list=E('ul');section.setAttribute('aria-label','Bestätigte HA-Teilbereiche');
   for(const area of row.covered_subareas)list.append(E('li',area.name));
   section.append(E('h4','Bestätigte HA-Teilbereiche'),list);branch.append(section);
  }
  if(fromHA&&row.light_tile){
   const light=E('section');light.setAttribute('aria-label','Licht');light.append(E('h4','Licht'));
   const lux=row.light_tile.metrics?.illuminance;
   if(lux?.status==='current'&&Number.isFinite(lux.value))light.append(E('p',`${new Intl.NumberFormat('de-DE',{maximumFractionDigits:6}).format(lux.value)} lx`));
   else if(lux?.status==='unavailable'||lux?.status==='unknown')light.append(E('p',`Helligkeitsquelle: ${lux.status==='unavailable'?'Offline':'Unklar'}`));
   if(directlyAssigned.some(entry=>entry.id.startsWith('light.')))light.append(E('p','Keine exakte Lichtzahl belegt.','ps-muted'));
   if(light.childElementCount>1)branch.append(light);
  }
  const lightDependencies=productEvidence&&nativeReadings&&(row.light_configuration||fromHA&&nativeConfirmed)&&window.PilotSuiteLightDependencies?.render(row);
  if(lightDependencies)branch.append(lightDependencies);
  if(productEvidence&&nativeReadings&&inventory.source_status==='current'){
   const favorite=$('ps-zone-sonos-favorite')?.content.firstElementChild.cloneNode(true);
   if(favorite){
    const values=fromHA&&nativeConfirmed&&row.sonos_favorite;
    for(const field of favorite.querySelectorAll('[data-ps-favorite]')){
     const value=values?.[field.dataset.psFavorite];
     if(typeof value==='string'&&value.length<=512)field.textContent=value;
    }
    placeNativeModules(branch,'zone',[['media',favorite,values?'content':'unavailable']]);
   }
  }
  if(productEvidence&&window.PilotSuiteLearningEntry){
   const host=E('div');window.PilotSuiteLearningEntry.mount(host,row,inventory);
   if(host.childElementCount)branch.append(host);
  }
  if(productEvidence){
   if(row.reason==='duplicate_registry_identity'||row.area_labels.some(tag=>tag.status==='ambiguous'))branch.append(E('p','Native Zuordnung mehrdeutig.','ps-warning'));
   else if(!row.native_anchor_valid)branch.append(E('p','HA-Anker nicht verifizierbar.','ps-warning'));
   else if(nativeReadings&&!nativeConfirmed)branch.append(E('p','Kein eindeutiges natives Zonenlabel bestätigt.','ps-muted'));
   branch.append(E('p','Die nachgewiesenen HA-Zuordnungen sind hier direkt lesbar. Ein fehlendes lokales Profil ändert sie nicht.','ps-muted'));

   const links=E('div','','ps-habitus-links');
   const scope=row.status==='bound'&&row.zone_id&&Number.isSafeInteger(row.revision)
    ? '?'+new URLSearchParams({zone_id:row.zone_id,zone_revision:String(row.revision)}) : '';
   if(fromHA&&nativeConfirmed)links.append(habitusLink('Direktlink zur Zone',row.anchor_id));
   for(const [label,path] of [['Laufinspektor','laufinspektor'],['Styx','styx']]){
    const link=E('a',label,'ps-habitus-jump');link.href=path+scope;links.append(link);
   }
   branch.append(links,E('p',scope?'Der HA-Bestand belegt keinen Lauf. Laufbelege werden getrennt geprüft.':'Kein freigegebener Laufbeleg verbunden.','ps-muted'));
   if(nativeConfirmed&&!scope)branch.append(E('p','Die HA-Zuordnung bestätigt die Zone, aber keinen ausgeführten Lauf.','ps-muted'));
  }
  if(row.area_label_status==='no_label')branch.append(E('p','Kein direktes Label am HA-Bereich.','ps-muted'));
  else if(row.area_label_status==='no_area')branch.append(E('p','HA-Bereich fehlt; Zonenlabel nicht ableitbar.','ps-muted'));
  else for(const tag of row.area_labels)branch.append(E('p',`Direktes Bereichslabel · HA-Bereichsregistry: ${tag.name} (${tag.label_id}) · ${graphLabelStates[tag.status]}.${tag.description?' '+tag.description:''}`));
  const savedTargets=new Map(),physicalIds=new Set(row.physical_inventory.entities.map(entry=>entry.id));
  if(productEvidence&&row.physical_inventory.status==='current'){
   const detailMembers=new Set(nativeConfirmed?directlyAssigned:[]);
   const confirmed=new Set(row.area_labels.filter(tag=>tag.status==='confirmed').map(tag=>tag.label_id));
   const directlyTagged=[...row.physical_inventory.devices,...row.physical_inventory.entities].filter(entry=>
    entry.relations.some(edge=>edge.kind==='native_membership'||(!fromHA&&edge.kind==='label_context'&&confirmed.has(edge.label_id))));
   const isMedia=entry=>entry.id.startsWith('media_player.');
   for(const [title,entries] of [['Geräte und Entitäten mit direktem Zonenlabel',directlyTagged.filter(entry=>!isMedia(entry))],['Medien',directlyTagged.filter(isMedia)]]){
    if(!entries.length)continue;
    const list=E('ul','','ps-habitus-edges');
    for(const entry of entries){const li=E('li');li.append(E('span',entry.name===entry.id?entry.id:`${entry.name} · ${entry.id}`));
     const value=projectedState(entry.reading);if(value)li.append(E('small',value,'ps-muted'));
     if(!entry.disabled&&detailMembers.has(entry)){
      // A confirmed read relationship is not an action binding or a grant.
      const detail=E('details','','ps-habitus-object');
      detail.append(E('summary',`Entitätsdetail: ${entry.name}`),E('p',`Gemeldet: ${value||'Nicht belegt'}`),
       E('p',`Quelle: Home Assistant · Lesestand: ${formatTime(inventory.observed_at)} · Keine Live-Anzeige`,'ps-muted'));
      if(entry.reading_status)detail.append(E('p',`Lesebefund: ${inventoryReading(entry.reading,entry.reading_status,entry.id.split('.')[0])} · direkte HA-Zuordnung`,'ps-muted'));
      const original=inventory.source_status==='current'?directOriginalButton(entry.id,entry.name):null;
      if(original)detail.append(original);
      else if(window.PilotSuiteRooms&&/^(light|switch|fan|media_player)\./.test(entry.id)){
       const link=window.PilotSuiteRooms.control(row,entry);
       detail.append(link||E('p','Schalten nicht verfügbar. '+window.PilotSuiteRooms.reason(entry)+'. „HA-Zonen erneut lesen“ aktualisiert den Stand und sendet keinen Schaltauftrag.'));
      }
      detail.append(habitusLink('Direktlink zur Entität',row.anchor_id,entry.id));
      attentionEntities.set(entry.id,attentionEntities.has(entry.id)?null:{detail,name:entry.name});
      li.append(detail);
     }
     list.append(li);}
    branch.append(E('h5',title),list);
   }
   branch.append(E('p','Ein Zonenlabel belegt keine Funktionsrolle. Bereichslage und geerbte Labels stehen getrennt im HA-Inventar.','ps-muted'));
  }
  branch.append(renderPhysicalInventory(row.physical_inventory,savedTargets,inventory.source_status==='current'));
  if(row.status==='bound'&&row.zone_id){
   const links=E('div','','ps-habitus-links');
   const doc=B('Zur Zonendokumentation',()=>openGraphDocumentation(row,doc));links.append(doc);
   if(productEvidence&&fromHA&&nativeConfirmed&&Number.isSafeInteger(row.revision)){
    const edit=B('Lokale Zuordnungen prüfen und bearbeiten',()=>openGraphEditor(row,edit));links.append(edit);
    // Keep the existing zone-specific configuration owner and move its actual controls.
    placeNativeModules(branch,'zone',[['settings',links,'link']]);
   }
   if(chatPath)links.append(graphTimeline(row));
   else if(!productEvidence)links.append(E('small','Styx ist in diesem Profil nicht geöffnet.','ps-muted'));
   const edges=E('ul','','ps-habitus-edges');
   const objects=new Map();
   for(const edge of row.edges){
    if(['automation','scene','script'].includes(edge.object_type))continue;
    if(!objects.has(edge.target))objects.set(edge.target,[]);objects.get(edge.target).push(edge);
   }
   for(const [target,relations] of objects){
    const li=E('li'),node=E('details','','ps-habitus-object');node.dataset.target=target;
    const type=relations[0].object_type;
    node.append(E('summary',`${graphTypes[type]} · ${target}`));
    if(physicalIds.has(target))savedTargets.set(target,graphDestination(node,'Zurück zum HA-Inventar'));
    for(const edge of relations)addSavedGraphEdge(node,edge);
    node.append(E('p','Kein Lauf- oder Beobachtungsbeleg aus der Bestandslesung.','ps-muted'));
    li.append(node);edges.append(li);
   }
   if(!links.dataset.psNativeModule)branch.append(links);
   branch.append(E('h5','Geräte, Rollen und zugeordnete Objekte'),edges);
  }
  // Reuse the registry-backed entries from the existing documentation. Move, do not copy.
  const documented=fromHA&&nativeConfirmed&&inventory.native_objects_status!=='limit_exceeded'
   ?nativeLinks.filter(link=>link.dataset.haMembership==='confirmed'):[];
  if(documented.length){
   const section=E('details','','ps-habitus-object');section.dataset.psInlineZoneDoc='true';
   const list=E('ul','','ps-habitus-edges');list.append(...documented);
   section.append(E('summary','Zonendoku · Automationen, Szenen und Skripte'),
    E('p','Quelle: Home Assistant · direkt zugeordnet. Die Zuordnung belegt keinen ausgeführten Lauf.','ps-muted'),list);
   branch.append(section);
  }
  const contextLinks=nativeLinks.filter(link=>!documented.includes(link));
  if(contextLinks.length){const links=E('ul','','ps-habitus-edges');links.append(...contextLinks);branch.append(E('h5',documented.length?'Weitere Objektbezüge':'Automationen, Szenen und Skripte'),links);}
  if(productEvidence&&nativeConfirmed&&row.status==='open'&&row.reason==='saved_zone_label_not_confirmed'){
   const info=E('p','');info.setAttribute('role','status');
   let review=null;
   const enroll=B('Lokales Profil aus HA-Zone vorbereiten',async()=>{
    enroll.disabled=true;
    try {
     const response=await fetch('api/v1/habitus-native-profile',{method:'POST',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json','X-PilotSuite-Intent':'native-profile'},
      body:JSON.stringify(review?{anchor:row.anchor_id,review}:{anchor:row.anchor_id})});
     if(!response.ok)throw Error();
     const saved=await response.json();
     if(!enroll.isConnected)return;
     if(saved.status==='review'&&typeof saved.review==='string'){
      review=saved.review;enroll.textContent='Dieses lokale Profil speichern';
      info.textContent=saved.name+' · '+saved.areas+' bestätigte Bereiche. Nur Anker und Zonenbindung, kein Lernen und keine HA-Änderung.';
     }else if(saved.status==='enrolled'&&saved.home_changes===false){
      info.textContent='Lokales Profil gespeichert. HA-Zuordnungen und Lernfreigaben unverändert.';
      enroll.hidden=true;await readHabitusInventory();
     }else throw Error();
    }catch{review=null;info.textContent='Zonenbindung nicht bestätigt. Bitte HA-Stand neu lesen.';enroll.textContent='Lokales Profil aus HA-Zone vorbereiten';}
    finally{enroll.disabled=false;}
   });
   branch.append(enroll,info);
  }
  const reconciliation=row.membership_reconciliation;
  if(productEvidence&&reconciliation){
   const section=E('details','','ps-habitus-object');
   section.append(E('summary','Zuordnungsabgleich · aktueller HA-Bestand'));
   section.append(E('p','Bestandsabgleich, kein Nachweis für eine bestimmte App-Version oder einen ausgeführten Lauf.','ps-muted'));
   if(!reconciliation.types)section.append(E('p','Zuordnungsabdeckung unbekannt: keine eindeutige oder vollständige Quelle.'));
   else {
    const list=E('ul','','ps-habitus-edges');
    const names={helper:'Helfer',automation:'Automationen',script:'Skripte',scene:'Szenen'};
    for(const [kind,c] of Object.entries(reconciliation.types)){
     const compare=c.saved_without_native_confirmation===null?'Lokale Zuordnungen nicht sicher gebunden.':
      `${c.saved_without_native_confirmation} lokal ohne bestätigte HA-Zuordnung; ${c.native_without_saved_reference} in HA ohne lokalen Verweis.`;
     list.append(E('li',`${names[kind]}: ${c.assigned} bestätigt, ${c.disabled} als deaktiviert erkannt, ${c.unresolved} ungeklärt. ${compare}`));
    }
    section.append(list);
   }
   branch.append(section);
  }
  if(row.unconfirmed_saved_references)branch.append(E('p',`${row.unconfirmed_saved_references} gespeicherte Verweise nicht bestätigt.`,'ps-warning'));
  const settings=branch.querySelector('[data-ps-native-module="settings"]');
  if(settings)(branch.querySelector(':scope > [aria-label="Zonenübersicht"]')||summary).after(settings);
  return branch;
 }
 const setup=$('zone-setup');setup.querySelector('h2').textContent='Bereiche, Mitglieder und Tags';
 for(const child of [...setup.children])if(child.id!=='zone-editor'&&child.tagName!=='H2')child.hidden=true;
 $('zone-editor').open=true;$('zone-editor').querySelector('summary').textContent='Zonenstruktur';
 const editorHint=$('zone-editor').querySelector('p');editorHint.textContent='Mitgliedschaft und Darstellungsrollen gemeinsam speichern. Der HA-Labelabgleich folgt mit einer konkreten Vorschau.';
 const runtimeHint=$('zone-fields').querySelector(':scope > p:not(#zone-local-profile-origin)');if(runtimeHint)runtimeHint.textContent='Bestehende Auswertungseinstellungen bleiben erhalten. Neue Zonen starten ohne Auswertung.';
 $('zone-profile').closest('details').hidden=true;
 const configIntro=E('p','„Struktur bearbeiten“ öffnet die gespeicherten Zuordnungen. Neue Zone über „+ Neue Zone“.','ps-muted');setup.prepend(configIntro);
 if(canonical){
  const settingsIntro=E('section','','ps-settings-intro');settingsIntro.setAttribute('aria-label','Einstellungen in PilotSuite');
  const links=E('ul');
  const engine=E('li');
  const engineDetails=E('details');engineDetails.append(E('summary','Habitus-Engine'));
  const runtimeResult=E('div');runtimeResult.setAttribute('role','status');
  const runtimeRead=B('Lernstatus prüfen',async()=>{
   runtimeRead.disabled=true;runtimeResult.textContent='Lernstatus wird gelesen …';
   try{
    const {habitus}=await json('api/v1/status',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
    const runtime=habitus?.learning_runtime;
    const labels={not_projected:'Lernstatus noch nicht ermittelt.',disconnected:'Live-Erfassung nicht bereit: Verbindung oder aktueller Zustand fehlt.',no_profiles:'Keine lokalen Lernprofile vorhanden.',not_enabled:'Lernen in keinem aktiven lokalen Profil eingeschaltet.',no_source:'Keine gültige Präsenzquelle für die aktivierten Lernprofile.',collecting:'Live-Erfassung für gültige Präsenzquellen bereit.'};
    if(!runtime||!Object.hasOwn(labels,runtime.status))throw Error();
    runtimeResult.replaceChildren(E('p',labels[runtime.status]));
    const p=runtime.profiles;
    if(p&&['total','enabled','learning_enabled','with_source','partial_source'].every(k=>Number.isSafeInteger(p[k])&&p[k]>=0)){
     runtimeResult.append(E('p',`Letzter lokaler Stand: ${p.total} Profile, ${p.enabled} aktiv, ${p.learning_enabled} mit Lernen, ${p.with_source} mit gültiger Quelle.`,'ps-muted'));
     if(p.partial_source>0)runtimeResult.append(E('p',`${p.partial_source} Lernprofile mit nur teilweise gültigen Quellen.`,'ps-warning'));
    }
    runtimeResult.append(E('p','Bereitschaft ist kein Beleg für gespeicherte Beobachtungen oder Vorschläge.','ps-muted'));
    runtimeResult.append(E('p',habitus.recorder_review_configured===false?'Historische Lichtauswertung: Recorder-Quelle noch nicht angebunden.':habitus.recorder_review_configured===true?'Historische Lichtauswertung: Quelle konfiguriert; Befunde separat lesen.':'Historische Lichtauswertung: Quellenstatus nicht verfügbar.','ps-muted'));
   }catch{runtimeResult.textContent='Lernstatus derzeit nicht verfügbar.';}
   finally{runtimeRead.disabled=false;}
  });
  const engineResult=E('div'),engineStatus=E('p','','ps-muted');
  engineStatus.setAttribute('role','status');
  const reviewEngine=B('Lokale Lichtbefunde lesen',async()=>{
   reviewEngine.disabled=true;engineResult.replaceChildren();engineStatus.textContent='Befunde werden gelesen …';
   try{
    const report=await json('api/v1/habitus-light-review',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
    if(report?.status==='unresolved_rule_scope'){
     engineStatus.textContent='Die Regelziele sind nicht eindeutig belegt. Kein Vorschlag.';return;
    }
    if(report?.status!=='evaluated'||!report.lights||typeof report.lights!=='object'||Array.isArray(report.lights))throw Error();
    const rows=Object.entries(report.lights).filter(([id,row])=>/^light\.[a-z0-9_]+$/.test(id)&&row&&
      ['manual','no_action','automation','ambiguous'].every(key=>Array.isArray(row[key]))).slice(0,128);
    engineStatus.textContent=rows.length?'Lokale Befunde · Keine Automation geändert.':'Keine auswertbaren Lichtbefunde vorhanden.';
    const list=E('ul');
    for(const [id,row] of rows){
     const item=E('li');item.append(E('strong',id),E('p',row.recommend===true?'Vorschlag zur Prüfung':'Kein Vorschlag'));
     if(Number.isSafeInteger(row.qualified_observations)&&row.qualified_observations>=0)item.append(E('p',`Unabhängig abgedeckte Beobachtungen: ${row.qualified_observations}. Nicht belegte Abdeckung liefert keinen Gegenbeweis.`, 'ps-muted'));
     for(const [key,caption] of [['manual','Manuell ergänzt'],['no_action','Nicht ergänzt'],['automation','Andere Automation'],['ambiguous','Unklar']]){
      const dates=row[key].filter(stamp=>typeof stamp==='string'&&stamp.length<=40&&/^\d{4}-\d{2}-\d{2}T/.test(stamp)&&Number.isFinite(Date.parse(stamp)));
      item.append(E('p',caption+': '+dates.length+(dates.length?' · '+dates.slice(-3).map(stamp=>new Date(stamp).toLocaleString('de-DE')).join(' · '):''),'ps-muted'));
     }
     list.append(item);
    }
    engineResult.append(list);
   }catch{engineStatus.textContent='Lichtbefunde derzeit nicht verfügbar. Es wurde nichts geändert.';}
   finally{reviewEngine.disabled=false;}
  });
  engineDetails.append(E('p','Lokale Lernprofile und historische Lichtbefunde sind getrennte Quellen.','ps-muted'),runtimeRead,runtimeResult,E('p','Ergänzte Lampen und Gegenbeispiele ansehen. Diese Ansicht ist rein lesend.','ps-muted'),reviewEngine,engineStatus,engineResult);
  engine.append(engineDetails);
  links.append(engine);
  for(const [label,href,help] of [
   ['Styx','chat#styx-settings','Lokale oder externe Textanbieter, Modelle und bestehende Online-Zugänge in Styx verwalten.'],
   ['PilotSuite & Updates','maintenance#maintenance-updates','Installierte und verfügbare Version prüfen. Updates erfolgen über Home Assistant.'],
   ['Sicherungen','maintenance#maintenance-backups','Lokale Konfigurations-Speicherpunkte von nativen Home-Assistant-Sicherungen unterscheiden.'],
   ['Diagnose','maintenance','Status und vorhandene Verbindungen prüfen, ohne Schlüssel anzuzeigen.'],
  ]){
   if(ingressNative&&href==='maintenance')continue; // Already in the main Settings menu.
   const item=E('li');item.append(link(label,href),E('p',help,'ps-muted'));links.append(item);
  }
  if(ingressNative){
   const profiles=E('li');
   profiles.append(A('Gespeicherte PilotSuite-Profile','cockpit'),E('p','Eigene Profile und ihre gespeicherten Zuordnungen verwalten. Die Habituszonen zur täglichen Bedienung bleiben im Hauptmenü.','ps-muted'));
   links.append(profiles);
   const section=E('section','','panel ps-access-summary');
   connectionSection=section;section.id='ps-connection-settings';section.hidden=true;
   connectionStatusNode=E('p','','ps-muted');connectionStatusNode.setAttribute('role','status');
   connectionHintNode=E('p','','ps-muted');
   backgroundStatusNode=E('p','','ps-muted');backgroundStatusNode.setAttribute('role','status');
   section.append(E('h3','Verbindung und Freigaben'),connectionStatusNode,connectionHintNode,backgroundStatusNode,
    E('p','Die Bestandsmeldung des Hintergrunddienstes meldet diese Ansicht nicht an und bestätigt keine gemeinsame Sitzung.','ps-muted'),
    A('Habituszonen öffnen','native-zones'));
   const sidebarGuide=E('details');
   sidebarGuide.append(E('summary','Zwei PilotSuite-Einträge?'),
    E('p','Die PilotSuite-App ist der gemeinsame Bedienweg. Die zusätzliche Integration liefert derzeit noch technische Funktionen im Hintergrund. Bis der vollständige Wechsel geprüft ist, bleibt der vorhandene Eintrag unverändert.'),
    E('p','Bis dahin lass deine Seitenleiste unverändert. PilotSuite blendet nichts aus und deinstalliert nichts.','ps-muted'));
   section.append(sidebarGuide);
   main.append(section);updateConnectionSettings();
  }
  settingsIntro.append(E('h3','Zonen und Dienste'),
   E('p','Wähle oben eine Habituszone und öffne „Struktur bearbeiten“, um ihre Bereiche, Mitglieder und Tags anzupassen.'));
  setupSourceNote=E('p','Vorhandene Zonen werden aus Home Assistant gelesen.','ps-muted');
  settingsIntro.append(setupSourceNote,links);
  setup.prepend(settingsIntro);
 }
 const docs=E('section','','panel');docs.id='ps-structure-documentation';
 if(canonical){
  const contextualEvidence=[...topbar.querySelectorAll('details')].find(row=>row.querySelector('a[href="laufinspektor"]'));
  if(contextualEvidence){contextualEvidence.querySelector('summary').textContent='Zugehörige Laufbelege und Quellen';docs.append(contextualEvidence);}
 }

 const graphBack=B('Zurück zur Hirnkarte',()=>{
  const origin=graphReturn?.origin;
  if(navigate('cockpit',{focus:true})&&origin?.isConnected)origin.focus();
 });graphBack.hidden=true;docs.append(graphBack);
 const docBody=E('div');docBody.id='ps-structure-body';const actions=E('div','','selection-tools');
 const zoneEvidence=E('section','','ps-zone-evidence'),evidenceResult=E('div'),evidenceLinks=E('div','','ps-habitus-links');
 zoneEvidence.id='ps-zone-evidence';
 const evidenceTitle=E('h3','Letzter relevanter Zonenbefund');evidenceTitle.id='ps-zone-evidence-title';
 zoneEvidence.setAttribute('aria-labelledby',evidenceTitle.id);
 const evidenceRead=B('Zonenbelege lesen',readZoneEvidence);
 const evidenceStatus=E('p','','ps-muted');evidenceStatus.setAttribute('role','status');
 zoneEvidence.append(evidenceTitle,evidenceRead,evidenceStatus,evidenceResult,evidenceLinks);
 let zoneEvidenceReadback=null,evidenceContextKey='';
 const brief=E('section'),briefResult=E('div');brief.id='ps-zone-daily-brief';
 const briefTitle=E('h3','Alltagsbrief');briefTitle.id='ps-zone-daily-brief-title';
 brief.setAttribute('aria-labelledby',briefTitle.id);briefResult.setAttribute('aria-live','polite');
 const briefRead=B('Alltagsbrief lesen',activateBrief);
 brief.append(briefTitle,briefResult,briefRead);
 let briefReadback=null,briefRebinding=false;
 const observationWrites=new Set();
 const presence=E('section'),presenceResult=E('div');presence.id='ps-zone-presence';
 const presenceTitle=E('h3','Präsenzbewertung');presenceTitle.id='ps-zone-presence-title';
 const presenceRead=B('Präsenzbewertung lesen',readPresence);
 presence.setAttribute('aria-labelledby',presenceTitle.id);presenceResult.setAttribute('aria-live','polite');
 presence.append(presenceTitle,E('p','Momentaufnahme der Zonenauswertung. Keine Live-Anzeige und kein Nachweis, dass jemand gegangen ist.','ps-muted'),presenceResult,presenceRead);
 const lightPanel=E('section'),lightEditor=E('div'),lightStatus=E('p');
 const lightOpen=B('Lichtgrenzen und Schutz bearbeiten',openLight);
 lightPanel.append(E('h3','Lichtvergleich'),E('p','Lokale Grenzwerte und Vorrang. Home Assistant bleibt für die Steuerung zuständig.','ps-muted'),lightOpen,lightStatus,lightEditor);
 lightStatus.setAttribute('role','status');
 const audioPanel=E('section'),audioStatus=E('p'),audioEditor=E('div');
 audioPanel.id='ps-zone-audio';audioStatus.setAttribute('role','status');
 const audioOpen=B('Audio-Modul öffnen',openAudio);
 audioPanel.append(E('h3','Audio / SoundCloud'),E('p','Schutz lokal dokumentieren. Home Assistant bleibt allein für die Ausführung zuständig.','ps-muted'),audioOpen,audioStatus,audioEditor);
 let presenceReadback=null;
 const verify=B('Mit Home Assistant prüfen',verifyNow);verify.id='ps-structure-verify';
 const sync=B('Labeländerungen vorbereiten',preview);sync.id='ps-structure-sync';
 const download=B('Dokumentation herunterladen',exportDocumentation);download.id='ps-structure-export';
 actions.append(verify,sync);if(!operatorPreview)actions.append(download);const plans=E('div');plans.id='ps-structure-plan';
 if(!operatorPreview){cockpit.prepend(E('p','Alltagsbrief: Zone öffnen, um verfügbare Belege für diese Zone zu lesen. Kein Live-Gerätestatus.','ps-muted'));docs.append(zoneEvidence,brief,presence,lightPanel,audioPanel);}
 docs.append(docBody,actions,plans);setup.after(docs);
 if(window.PilotSuiteOrganization){
  const inspector=E('details');inspector.append(E('summary','Bestandsinspektor (synthetisches Labor)'));
  const panel=E('section');inspector.append(panel);docs.append(inspector);
  inspectorDetails=inspector;
  window.PilotSuiteOrganization.mountReadOnly(panel);
 }
 $('edit-status').hidden=true;$('error').hidden=true;
 const explanation={structure_not_saved:'Noch keine Zonenstruktur gespeichert.',label_not_bound:'Neues Zonenlabel noch nicht angelegt.',label_missing:'Verbundenes HA-Label fehlt.',no_members:'Noch keine Mitglieder gespeichert.',role_labels_ambiguous:'Benötigte Rollenlabels fehlen oder sind mehrdeutig.',areas_missing:'Gespeicherte Bereiche fehlen in Home Assistant.',extra_ha_members:'Das HA-Label umfasst weitere Entitäten. Mitglieder erneut einlesen und bewusst übernehmen oder im HA-Bestand klären.',ha_link_unresolved:'Eine gespeicherte Licht- oder Sound-Verknüpfung ist nicht mehr eindeutig erreichbar.',renamed:'Entität umbenannt; gespeicherte Identität bewusst klären.',disabled:'Entität deaktiviert.',identity_unresolved:'Identität fehlt oder ist mehrdeutig.',membership_missing:'Zonenlabel fehlt an Entität und Gerät.',roles_differ:'HA-Rollen weichen von der gespeicherten Struktur ab.'};
 explanation.shared_roles_conflict='Gespeicherte Rollen widersprechen einer weiteren Zone. Die gemeinsame Zuordnung zuerst klären.';
 const linkNames={light_group:'Gemeinsame Lichtgruppe',light_automation:'Freigabe der HA-Lichtautomatik',illuminance_source:'Zugeordneter Lux-Messpunkt',mood_scene:'Bewusst zugeordnete Stimmungsszene',shutdown_script:'Manuelle Zonenabschaltung',sound_player:'Sound-Cloud-Player',sound_presence:'Präsenzfreigabe für Sound-Cloud',sound_cloud_switch:'Sound-Cloud-Zonenschalter',sound_favorite:'Favoriten-Vorauswahl',sound_daytime_volume:'Tageszeit-Lautstärke'};
 function zone(){return zoneDefinitions.find(z=>z.zone_id===selectionZone);}
 function basis(){return detailRead?.state!=='missing'&&structureData?.zone_id===selectionZone&&structureData.revision===zone()?.revision;}
 const haSnapshotReady=()=>dashboardStatus?.ready===true;
 function readDocumentDetail(){
  // The isolated operator profile exposes only its /structure projection.
  if(operatorPreview||view!=='documentation'||!selectionZone){detailRead=null;return;}
  const zoneId=selectionZone,revision=zone()?.revision;
  const sourceReady=haSnapshotReady();
  const key=JSON.stringify([zoneId,revision,contextGeneration,sourceReady]);
  if(detailRead?.key===key)return;
  const read={key,state:'loading',items:new Map()};detailRead=read;
  json(`api/v1/zones/${encodeURIComponent(zoneId)}`,{cache:'no-store',signal:AbortSignal.timeout(10000)}).then(detail=>{
   const assignment=detail?.entity_assignment;
   if(detail?.zone_id!==zoneId||detail.revision!==revision||
      assignment?.basis!=='cached_home_assistant_snapshot'||!Array.isArray(assignment.items)){
    read.state='unconfirmed';return;
   }
   read.state='loaded';
   if(sourceReady&&assignment.source==='saved_selection')read.items=new Map(assignment.items.map(item=>[item.saved_entity_id,item]));
  }).catch(error=>{read.state=error.status===404?'missing':'unconfirmed';}).finally(()=>{
   if(detailRead!==read)return;
   renderDocument();
   if(read.state==='missing'){renderZoneReads();window.PilotSuiteOrganization?.invalidate();}
  });
 }
 function memberState(identity,item,verified){
  // Membership comes from structure; registry reads can disagree even at the same zone revision.
  if(!identity||!['bound','renamed'].includes(identity.status))return 'Zustand nicht bestätigt';
  if(!item||item.status!==identity.status||item.entity_id!==identity.entity_id)return 'Zustand nicht bestätigt';
  if(verified&&(verified.status!==identity.status||verified.resolved_entity_id!==identity.entity_id))return 'Zustand nicht bestätigt';
  if(item.state==='unavailable')return 'Nicht verfügbar';
  if(item.state==='unknown')return 'Unbekannt (von HA gemeldet)';
  if(item.state==null||item.state==='')return 'Kein Zustand gemeldet';
  const value=item.state==='off'?'Aus (off)':item.state==='on'?'Ein (on)':displayNumber(item.state);
  return `${value}${item.unit?' '+item.unit:''}`;
 }
 function documentationReadBasis(){return !operatorPreview&&view==='documentation'&&!dirty()&&basis();}
 let audioZone,audioNeedsRead;
 function renderAudio(){
  if(audioZone!==selectionZone){audioZone=selectionZone;audioStatus.textContent='';}
  if(audioNeedsRead?.zone===selectionZone&&basis()&&structureData.revision>=audioNeedsRead.revision)audioNeedsRead=null;
  audioOpen.disabled=!documentationReadBasis()||audioNeedsRead?.zone===selectionZone;
 }
 async function openAudio(){
  if(!documentationReadBasis())return;
  const zid=selectionZone,revision=structureData.revision,path=`api/v1/zones/${encodeURIComponent(zid)}/audio`;
  audioEditing=true;audioStatus.textContent='Audio-Stand wird gelesen …';renderZoneReads();
  let saving=false,previewing=false;
  const close=()=>{if(saving||previewing)return;audioEditing=false;audioEditor.replaceChildren();renderZoneReads();(audioOpen.disabled?$('refresh'):audioOpen).focus();};
  try{
   const data=await json(path);
   if(data.schema!=='pilotsuite-zone-audio-v1'||data.zone_id!==zid||data.revision!==revision||!basis()||selectionZone!==zid)throw Error('Zonenstand geändert; bitte erneut lesen.');
   if(!data.player)throw Error('Zuerst in der Zonenstruktur einen eindeutig gebundenen Player zuordnen.');
   audioStatus.textContent=`Lokaler Audio-Stand · Revision ${revision}.`;
   const form=E('form'),status=E('p','','ps-warning'),dialog=E('dialog');
   status.setAttribute('role','status');dialog.setAttribute('aria-label','Audio-Vorschau');
   const setLabel=(text,input)=>{const label=E('label',text);input.setAttribute('aria-label',text);label.append(input);return label;};
   const spec=data.spec||data.defaults;
   const hold=E('input');hold.type='number';hold.required=true;hold.min='30';hold.max='86400';hold.value=spec.manual_hold_seconds;
   const protect=E('input');protect.type='checkbox';protect.checked=spec.announcement_protection;
   const signal=E('fieldset');signal.append(E('legend','Handwunsch und Ansageschutz'),setLabel('Handwunsch-Pause (s)',hold),setLabel('Ansageschutz vormerken',protect));
   form.append(signal,E('p',`Vorgesehener gemeinsamer HA-Ausführungsweg → ${data.player} → separate Player-Rückmeldung. Die Controllerlogik ist hier nicht verifiziert.`),
    E('p','Diese Einstellungen bleiben ein lokaler PilotSuite-Stand. Sie ändern weder Lautstärke noch Wiedergabe oder native Regeln.','ps-muted'),status);
   if(data.spec&&!data.binding_confirmed)form.append(E('p','Gespeicherter Stand gehört zur früheren Player-Zuordnung; neu prüfen.','ps-warning'));
   const yes=value=>value?'Ja':'Nein';
   async function preview(next,restore,trigger){
    if(previewing||saving)return;previewing=true;trigger.setAttribute('aria-disabled','true');
    const payload={revision,basis:data.basis,...(restore?{restore:true}:{spec:next})};
    status.textContent='';
    let reviewed;
    try{
     reviewed=await json(path+'/preview',{method:'POST',body:JSON.stringify(payload)});
     if(reviewed.zone_id!==zid||reviewed.revision!==revision||typeof reviewed.confirmation!=='string')throw Error('Audio-Vorschau konnte nicht bestätigt werden.');
    }catch(error){status.textContent=error.message;return;}
    finally{previewing=false;trigger.removeAttribute('aria-disabled');}
    const back=B('Zurück zum Audio-Entwurf',()=>dialog.close());
    const confirm=B(restore?'Vorherigen Audio-Stand wiederherstellen':'Audio lokal speichern',async()=>{
     if(saving)return;saving=true;back.disabled=confirm.disabled=true;
     try{
      const saved=await json(path,{method:'PUT',body:JSON.stringify({...payload,confirmation:reviewed.confirmation})});
      if(saved.zone_id!==zid||!Number.isInteger(saved.revision)||saved.revision<revision)throw Error('Speicherung nicht bestätigt. Stand neu lesen, nicht blind wiederholen.');
      audioNeedsRead={zone:zid,revision:saved.revision};
      dialog.close();audioEditor.replaceChildren();
      const message=`Audio ${restore?'zurückgesetzt':'gespeichert'} · Revision ${saved.revision}.`;
      try{await reloadZones(zid);audioStatus.textContent=!audioNeedsRead&&selectionZone===zid?message:message+' Zonenstand bitte neu laden.';}
      catch{audioStatus.textContent=message+' Zonenstand bitte neu laden.';}
     }catch(error){dialog.close();status.textContent=error.message;}
     finally{saving=false;confirm.disabled=back.disabled=false;if(!form.isConnected)close();}
    });
    const before=reviewed.before||data.defaults,after=reviewed.after;
    const changes=after?[E('p',`Handwunsch-Pause: ${before.manual_hold_seconds} s → ${after.manual_hold_seconds} s`),
      E('p',`Ansageschutz: ${yes(before.announcement_protection)} → ${yes(after.announcement_protection)}`)]:[E('p','Vorher war kein lokaler Audio-Stand gespeichert.')];
    dialog.replaceChildren(E('h4',`Audio-Vorschau · Basisrevision ${revision}`),...changes,E('p','Nur lokal speichern. Keine Aktion in Home Assistant.'),back,confirm);
    dialog.addEventListener('close',()=>{if(trigger.isConnected)trigger.focus();},{once:true});
    dialog.showModal();back.focus();
   }
   dialog.addEventListener('cancel',e=>{if(saving)e.preventDefault();});
   const check=B('Audio-Vorschau prüfen',()=>{if(form.reportValidity())preview({manual_hold_seconds:hold.valueAsNumber,announcement_protection:protect.checked},false,check);});
   form.addEventListener('submit',e=>{e.preventDefault();check.click();});
   form.append(check,B('Audio-Entwurf schließen',close));
   if(data.can_restore){const undo=B('Vorherigen Audio-Stand prüfen',()=>preview(data.previous,true,undo));form.append(undo);}
   audioEditor.append(form,dialog);
   if(data.lab_diagnosis)mountAudioDiagnosis(path,zid);
   else audioEditor.append(E('p','Für diese Zone ist keine prüfbare SoundCloud-Laufquelle freigegeben. Kein Player-Urteil.','ps-muted'));
   hold.focus();
  }catch(error){audioStatus.textContent=error.message;close();}
 }
 function mountAudioDiagnosis(path,zid){
  const area=E('section'),choices=E('div'),result=E('div'),status=E('p');status.setAttribute('role','status');
  let pending=false;
  const read=B('SoundCloud-Labordiagnose lesen',()=>load());
  const load=async(window,trigger=read)=>{
   if(pending)return;pending=true;trigger.setAttribute('aria-disabled','true');
   result.replaceChildren();status.textContent='Laborbelege werden gelesen …';
   if(!window)choices.replaceChildren();
   try{
    const data=await json(`${path}/diagnosis${window?'?window='+encodeURIComponent(window):''}`);
    if(data.schema!=='pilotsuite-zone-audio-diagnosis-v1'||data.zone_id!==zid||data.source!=='synthetic_soundcloud'||(window&&data.window!==window))throw Error('Laborbeleg passt nicht zur Auswahl.');
    status.textContent=`Archivierter Laborstand · ${data.captured_at}`;
    if(!window){for(const item of data.windows){const button=B(`Laborlauf ab ${item.start}`,()=>load(item.id,button));choices.append(button);}}
    else{
     const c=data.call,r=data.report;
     result.append(E('p',`Lauf ${data.run_id} · historische Zonenrevision ${data.historical_zone_revision} · Regelrevision ${data.rule_revision}`,'ps-muted'),
      E('h5','Protokollierter Auftrag'),E('p',`${c.service} → ${c.player} · ${c.at} · Beleg ${c.id} · Quelle ${c.source_revision}`),
      E('h5','Player-Rückmeldung'),E('p',r?`${r.state} · ${r.at} · Beleg ${r.id} · Quelle ${r.source_revision}`:'Keine Player-Rückmeldung in diesem Laborlauf.'),E('p',data.limit));
    }
   }catch(error){status.textContent=error.message;}
   finally{pending=false;trigger.removeAttribute('aria-disabled');}
  };
  area.append(E('h4','SoundCloud · Labordiagnose'),read,choices,status,result);audioEditor.append(area);
 }
 const lightNumbers=[['minimum_pct','Dimmer-Untergrenze (%)',0,100,'%'],['maximum_pct','Dimmer-Obergrenze (%)',0,100,'%'],
  ['manual_hold_seconds','Pause nach Lichtänderung (s)',30,86400,'s'],['max_age_seconds','Höchstes Lux-Meldealter (s)',30,86400,'s'],
  ['stable_seconds','Messband stabil für (s)',1,3600,'s'],['minimum_interval','Abstand zwischen Vorschlägen (s)',1,3600,'s'],
  ['deadband','Mindestabweichung (Prozentpunkte)',1,100,'Prozentpunkte'],['maximum_step','Größter Schritt (Prozentpunkte)',1,100,'Prozentpunkte']];
 const lightModes={compare:'Vergleichen',paused:'Pausiert',not_configured:'Noch kein Lichtvergleich'};
 let lightZone;
 function renderLight(){
  if(lightZone!==selectionZone){lightZone=selectionZone;lightStatus.textContent='';}
  lightOpen.disabled=!documentationReadBasis();
 }
 async function openLight(){
  if(!documentationReadBasis())return;
  const zid=selectionZone,revision=structureData.revision;
  const path=`api/v1/zones/${encodeURIComponent(zid)}/`;
  lightEditing=true;lightStatus.textContent='Lichtstand wird gelesen …';renderZoneReads();
  let saving=false;
  const close=()=>{if(saving)return;lightEditing=false;lightEditor.replaceChildren();renderZoneReads();lightOpen.focus();};
  try{
   const data=await json(path+'presence');
   if(data.schema!=='pilotsuite-zone-presence-v2'||data.zone_id!==zid||data.revision!==revision||zid!==selectionZone||structureData?.revision!==revision)throw Error('Zonenstand geändert; bitte erneut lesen.');
   const {lighting:l}=data, spec=l.spec;
   if(!l.presence_configured&&!Object.hasOwn(l,'previous'))throw Error('Zuerst eine PilotSuite-Zonenpräsenz konfigurieren. Eine vorhandene HA-Regel wird hier nicht übernommen.');
   lightStatus.textContent=`Lichtstand · Revision ${revision} · ${lightModes[l.mode]}.`;
   const form=E('form'),error=E('p','','ps-warning'),grid=E('div','','ps-zone-form-grid');error.setAttribute('role','status');
   const label=(t,input,parent=form)=>{const node=E('label',t);input.setAttribute('aria-label',t);node.append(input);parent.append(node);return input;};
   const select=(text,items,value)=>{const input=E('select');for(const [v,t] of items){const o=E('option',t);o.value=v;input.append(o);}input.value=value;return label(text,input);};
   const choices=(text,ids,selected)=>{
    const group=E('fieldset'),list=E('div','','ps-zone-data-choices');group.append(E('legend',text),list);form.append(group);
    return [...new Set([...ids,...selected])].map(id=>{const input=E('input');input.type='checkbox';input.value=id;input.checked=selected.includes(id);return label(id+(ids.includes(id)?'':' · nicht bestätigt'),input,list);});
   };
   const lights=choices('Beobachtete Leuchten',l.candidates.lights,spec.lights);
   const manual=choices('Sperrquellen: an oder unklar hält den Vergleich an',l.candidates.manual,spec.manual_entities);
   const sources=[...new Set([...l.candidates.daylight,...(spec.daylight_source?[spec.daylight_source]:[])])];
   const daylight=select('Tageslichtquelle (lx)',[['','Keine'],...sources.map(id=>[id,id+(l.candidates.daylight.includes(id)?'':' · nicht bestätigt')])],spec.daylight_source||'');
   const origin=select('Messgrundlage',[['unconfirmed','Herkunft ungeklärt'],['outdoor','Bestätigtes Außenlicht ohne Eigenlicht']],l.basis_confirmed?spec.daylight_provenance:'unconfirmed');
   daylight.addEventListener('change',()=>{origin.value='unconfirmed';});
   const mode=select('Betrieb',[['compare','Vergleichen'],['paused','Pausiert']],l.mode==='paused'?'paused':'compare');
   const off=E('input');off.type='checkbox';off.checked=spec.off_when_vacant;label('Bei bestätigter freier Zone Ausschalten vorschlagen',off);
   const fields=lightNumbers.map(([key,text,min,max])=>{const el=E('input');el.type='number';el.min=min;el.max=max;el.required=true;el.value=spec[key];return [key,label(text,el,grid)];});
   form.append(grid,E('p','Manuelle Bedienung hat Vorrang. Ohne bestätigte Messgrundlage ist kein Lux-Vorschlag möglich. 0 % ist ein expliziter Dimmer-Grenzwert, keine Luxmessung und kein Schaltbefehl.','ps-muted'),error);
   const dialog=E('dialog');dialog.setAttribute('aria-label','Lichtvorschau');
   const describe=(before,after)=>{
    const rows=E('ul');
    const add=(title,a,b)=>{if(a!==b)rows.append(E('li',`${title}: ${a} → ${b}`));};
    add('Betrieb',lightModes[before.mode],lightModes[after?.mode||'not_configured']);
    if(after){
     for(const [key,title,,,unit] of lightNumbers)add(title,`${before.spec[key]} ${unit}`,`${after.spec[key]} ${unit}`);
     for(const [key,title] of [['lights','Leuchten'],['manual_entities','Sperrquellen']])add(title,before.spec[key].join(', ')||'Keine',after.spec[key].join(', ')||'Keine');
     add('Tageslichtquelle',before.spec.daylight_source||'Keine',after.spec.daylight_source||'Keine');
     add('Außenlicht bestätigt',before.spec.daylight_provenance==='outdoor'?'Ja':'Nein',after.spec.daylight_provenance==='outdoor'?'Ja':'Nein');
     add('Abschaltvorschlag',before.spec.off_when_vacant?'Ja':'Nein',after.spec.off_when_vacant?'Ja':'Nein');
    }
    if(!rows.childElementCount)rows.append(E('li','Keine Wertänderung.'));
    return rows;
   };
   const preview=(proposed,restore,trigger)=>{
    const back=B('Zurück zum Entwurf',()=>dialog.close());
    const confirm=B(restore?'Vorherigen Lichtstand wiederherstellen':'Lichtvergleich lokal speichern',async()=>{
     if(saving)return;saving=true;confirm.disabled=back.disabled=true;
     try{
      const next=await json(path+'lighting',{method:'PUT',body:JSON.stringify(restore?{revision,restore:true}:{revision,...proposed,review_basis:l.review_basis})});
      if(next.zone_id!==zid||!Number.isInteger(next.revision)||next.revision<revision)throw Error('Speicherung nicht bestätigt. Stand neu lesen, nicht blind wiederholen.');
      dialog.close();lightEditor.replaceChildren();
      const saved=`Lichtvergleich ${restore?'zurückgesetzt':'gespeichert'} · Revision ${next.revision}.`;
      try{await reloadZones(zid);}catch{lightStatus.textContent=saved+' Zonenstand bitte neu laden.';return;}
      lightStatus.textContent=basis()&&selectionZone===zid?saved:saved+' Zonenstand bitte neu laden.';
     }catch(e){dialog.close();error.textContent=e.message;}
     finally{saving=false;confirm.disabled=back.disabled=false;if(!lightEditor.contains(form))close();}
    });
    dialog.replaceChildren(E('h4',`Lichtvorschau · Basisrevision ${revision}`),describe(l,proposed),
     E('p','Manuelle Bedienung hat Vorrang. Keine Aktion in Home Assistant.'),back,confirm);
    dialog.addEventListener('close',()=>{if(trigger.isConnected)trigger.focus();},{once:true});
    dialog.showModal();back.focus();
   };
   dialog.addEventListener('cancel',e=>{if(saving)e.preventDefault();});
   const check=B('Lichtvorschau prüfen',()=>{
    error.textContent='';if(!form.reportValidity())return;
    const selected=inputs=>inputs.filter(el=>el.checked).map(el=>el.value).sort();
    const next={...spec,...Object.fromEntries(fields.map(([key,el])=>[key,el.valueAsNumber])),
     lights:selected(lights),manual_entities:selected(manual),daylight_source:daylight.value||null,daylight_provenance:origin.value,off_when_vacant:off.checked};
    if(next.minimum_pct>next.maximum_pct){error.textContent='Minimum darf Maximum nicht überschreiten';return;}
    if(!next.lights.length){error.textContent='Mindestens eine relevante Leuchte wählen';return;}
    if(!next.daylight_source&&next.daylight_provenance==='outdoor'){error.textContent='Erst eine Außenlichtquelle auswählen';return;}
    preview({mode:mode.value,spec:next},false,check);
   });
   form.addEventListener('submit',e=>{e.preventDefault();check.click();});
   form.append(check,B('Entwurf schließen',close));
   if(Object.hasOwn(l,'previous')){
    const restore=B('Vorherigen Lichtstand prüfen',()=>preview(l.previous,true,restore));form.append(restore);
   }
   lightEditor.append(form,dialog);mode.focus();
  }catch(e){lightStatus.textContent=e.message;close();}
 }
 function presenceText(c){
  if(!c)return 'Unklar · keine aktuelle Bewertung verfügbar';
  if(c.state==='unknown')return c.reason==='required_source_unknown'?'Unklar · Quelle oder direkte Raumabdeckung nicht bestätigt':'Unklar · keine hinreichende Präsenzgrundlage';
  if(c.valid!==true)return 'Unklar · keine aktuelle Bewertung verfügbar';
  if(c.state==='occupied')return c.reason==='continuous_presence'?'Belegt · gültige Dauerquelle':'Belegt · Aktivität in der Zonenauswertung';
  if(c.state==='grace')return c.reason==='clear_stabilizing'?'Freimeldung wird noch geprüft':'Nachlauf';
  if(c.state==='vacant')return 'Sensorisch frei nach Nachlauf · kein bestätigter Abgang';
  return 'Unklar · keine aktuelle Bewertung verfügbar';
 }
 function renderPresence(){
  if(operatorPreview)return;
  const ready=documentationReadBasis();
  if(!ready||(presenceReadback&&(presenceReadback.zone!==selectionZone||presenceReadback.generation!==contextGeneration||presenceReadback.revision!==structureData.revision)))presenceReadback=null;
  const read=presenceReadback;
  presenceRead.disabled=!ready;
  if(read?.pending)presenceRead.setAttribute('aria-disabled','true');else presenceRead.removeAttribute('aria-disabled');
  if(read?.rendered)return;
  const current=read?.data?.current;
  const message=!ready?'Zonenbasis nicht bestätigt. Präsenzbewertung noch nicht lesbar.':
   read?.pending?'Präsenzbewertung wird gelesen …':read?.failed?'Präsenzbewertung nicht verfügbar. Erneut lesen.':
   read?.data?presenceText(current):'Noch keine Präsenzbewertung für diese Zonenauswahl gelesen.';
  if(!read?.data){if(presenceResult.textContent!==message)presenceResult.textContent=message;return;}
  presenceResult.replaceChildren(E('p',message));
  const existing=read.data.existing;
  if(existing?.configured){
   for(const [role,label] of [['owner','HA-Raumstatus'],['sensor','HA-Präsenzsensor'],['timer','HA-Nachlauftimer']]){
    const source=existing[role];if(!source)continue;
    const value=existing.fresh&&source.available?inventoryReading({state:source.state},'reported',role==='timer'?'timer':null):'Nicht aktuell belegt';
    presenceResult.append(E('p',`${label}: ${value}${source.entity_id?' · '+source.entity_id:''}`,'ps-muted'));
    if(role==='timer'&&existing.fresh&&source.available&&source.state==='active'&&
       Number.isInteger(source.remaining_seconds)&&source.remaining_seconds>=0){
     presenceResult.append(E('p',`Restzeit des HA-Timers beim Abruf: ${source.remaining_seconds} s · kein konfigurierter Nachlaufwert.`, 'ps-muted'));
    }
   }
   const comparison={same:'Stimmt überein',different:'Weicht ab',unassessable:'Nicht bewertbar'};
   const reference=existing.comparison_reference;
   if(reference==='sensor'||reference==='owner')presenceResult.append(E('p',`Vergleich mit ${reference==='sensor'?'HA-Präsenzsensor':'HA-Raumstatus'}: ${comparison[existing.fresh?existing.comparison:'unassessable']||comparison.unassessable}.`,'ps-muted'));
  }
  const why=current?.valid===true&&current.explanation;
  presenceResult.append(E('p',why?`Auswertungsgrund: ${why}`:'Kein belastbarer Auswertungsgrund verfügbar.'));
  if(why&&current.reason==='continuous_presence'){
   for(const source of current.sources.filter(s=>s.kind==='continuous'&&s.usable&&s.active)){
    presenceResult.append(E('p',`Dauerquelle: ${source.entity_id}`,'ps-muted'));
   }
  }
  const motion=read.data.last_motion;
  if(motion){
   const row=E('p','Letzte belegte Bewegung (laufende Auswertung): '),time=E('time',motion.observed_at);
   time.dateTime=motion.observed_at;
   row.append(time,` · ${motion.entity_id}`);presenceResult.append(row);
  }else presenceResult.append(E('p','Keine belegte Bewegung in dieser Auswertungssitzung verfügbar.','ps-muted'));
  if(current?.state==='grace'&&current.valid===true&&current.reason!=='clear_stabilizing'&&Number.isInteger(current.remaining_seconds)&&current.remaining_seconds>=0){
   presenceResult.append(E('p',`Restzeit bei der Auswertung: ${current.remaining_seconds} s.`,'ps-muted'));
  }
  if(Number.isFinite(current?.observed_at)){
   const time=new Date(current.observed_at*1000);
   if(Number.isFinite(time.getTime()))presenceResult.append(E('p',`Bewertet am ${time.toLocaleString('de-DE',{timeZone:'UTC'})} UTC · Revision ${read.revision}.`,'ps-muted'));
  }
  read.rendered=true;
 }
 async function readPresence(){
  if(!documentationReadBasis()||presenceReadback?.pending)return;
  const zid=selectionZone,revision=structureData.revision;
  const read=presenceReadback={zone:zid,revision,generation:contextGeneration,pending:true};renderPresence();
  try{
   const data=await json(`api/v1/zones/${encodeURIComponent(zid)}/presence`);
   if(data?.schema!=='pilotsuite-zone-presence-v2'||data.zone_id!==zid||data.revision!==revision)throw new Error('Zonenbasis geändert');
   read.data=data;
  }catch{read.failed=true;}
  finally{if(presenceReadback===read){read.pending=false;renderPresence();}}
 }
 function canRebindBrief(){return !operatorPreview&&view==='documentation'&&!dirty()&&!!zone()&&!basis();}
 function renderZoneReads(){renderZoneEvidence();renderBrief();renderPresence();renderLight();renderAudio();}
 function evidenceTime(at,age){
  const time=E('time',at);time.dateTime=at;
  const row=E('p');row.append(time,` · Alter beim Lesen: ${displayNumber(age)} s`);return row;
 }
 function renderEvidenceLinks(ready,event){
  const key=ready?JSON.stringify([selectionZone,structureData.revision,event?.automation]):'';
  if(key===evidenceContextKey)return;
  evidenceContextKey=key;evidenceLinks.replaceChildren();if(!ready)return;
  const zone=selectionZone,revision=structureData.revision;
  if(chatPath){
   const styx=E('a','Styx öffnen','ps-habitus-jump');
   const params=new URLSearchParams({zone,revision:String(revision)});
   if(event?.automation)params.set('automation',event.automation);
   styx.href=chatPath+'?'+params+'#brain-map';
   const history=graphTimeline({zone_id:zone,revision});history.textContent='Verlauf öffnen';
   evidenceLinks.append(styx,history);
  }else if(productEvidence){
   const styx=E('a','Styx öffnen','ps-habitus-jump');styx.href='styx?'+new URLSearchParams({zone_id:zone,zone_revision:String(revision)});evidenceLinks.append(styx);
   evidenceLinks.append(E('small','Kein gebundener Verlauf für dieses Profil verbunden.','ps-muted'));
  }
  if(inspectorDetails){
   evidenceLinks.append(B('Inspektor öffnen',()=>{
    if(!documentationReadBasis()||selectionZone!==zone||structureData.revision!==revision)return;
    const org=window.PilotSuiteOrganization;org.selectAutomation(event?.automation||null);org.context(zone,revision);
    inspectorDetails.open=true;inspectorDetails.querySelector('#org-load').focus();
   }));
  }else if(productEvidence){
   const link=E('a','Inspektor öffnen','ps-habitus-jump');link.href='laufinspektor?'+new URLSearchParams({zone_id:zone,zone_revision:String(revision)});evidenceLinks.append(link);
  }
 }
 function renderZoneEvidence(){
  if(operatorPreview)return;
  const ready=view==='documentation'&&basis(),read=zoneEvidenceReadback;
  if(read&&(!ready||read.zone!==selectionZone||read.revision!==structureData.revision||read.generation!==contextGeneration||
      (read.nativeReady&&!haSnapshotReady()&&read.data?.basis==='process_snapshot'))){
   const sameScope=ready&&read.zone===selectionZone&&read.revision===structureData.revision&&read.generation===contextGeneration;
   if(sameScope&&evidenceResult.contains(document.activeElement))evidenceRead.focus({preventScroll:true});
   zoneEvidenceReadback=sameScope?{zone:read.zone,revision:read.revision,generation:read.generation,failed:true}:null;
   evidenceResult.replaceChildren();
  }
  const current=zoneEvidenceReadback;
  evidenceRead.disabled=!ready;
  if(current?.pending)evidenceRead.setAttribute('aria-disabled','true');else evidenceRead.removeAttribute('aria-disabled');
  const message=!ready?'Zonenrevision nicht bestätigt.':current?.pending?'Zonenbelege werden gelesen …':
   current?.failed?'Beleglücke: Quelle oder Zonenrevision nicht bestätigt. Kein automatischer Neuversuch.':
   !current?'Noch kein Befund für diese Zonenrevision gelesen.':'';
  if(evidenceStatus.textContent!==message)evidenceStatus.textContent=message;
  const data=current?.data,event=data?.event;
  renderEvidenceLinks(ready,event);
  if(!data||current.rendered)return;
  current.rendered=true;
  evidenceResult.replaceChildren();
  if(event){
   evidenceResult.append(E('p',event.text),evidenceTime(event.at,event.age_seconds));
   const cite=E('details');cite.append(E('summary','Fundstelle öffnen'),E('p',event.source));
   if(data.basis==='process_snapshot')cite.append(E('p','Laufende Auswertung · kein Recorder-Verlauf.'));
   else {
    cite.append(E('p','Synthetisch · keine Aussage über den Haushalt oder die physische Wirkung.'));
    for(const row of event.evidence)cite.append(E('p',`${row.source} · ${row.timestamp} · ${row.text}`));
    if(!event.trace_confirmed)cite.append(E('p','Keine eindeutig gebundene Regelspur · Ursache offen.'));
   }
   evidenceResult.append(cite);
  }else evidenceResult.append(E('p','Beleglücke: Kein relevantes, gebundenes Ereignis verfügbar. Eine Gerätemeldung ersetzt keine Regelspur.'));
  const optical=data.optical;
  if(optical){
   const measurement=optical.measurement;
   const section=E('section');section.append(E('h4','Licht · Messung und Ziel'),
    E('p',`Messgröße: ${optical.quantity==='illumination'?'Ausleuchtung':'Beleuchtungsstärke'} · Einheit: ${optical.unit}`),
    E('p',optical.target_status==='open'?'Ziel: noch offen · Ziel noch festlegen.':
     `Ziel: ${displayNumber(optical.target)} ${optical.unit} ausdrücklich bestätigt.`),
    E('p',optical.reference==='missing'?'Referenz: kein qualifizierter E0/E100-Bezug.':'Referenz: für native Lux-Messung nicht erforderlich.'),
    E('p',optical.calibration==='draft'?'Kalibrierstatus: E0/E100-Entwurf · keine laufende Regel.':'Kalibrierstatus: nicht bestätigt.'));
   if(measurement)section.append(E('p',`Rohmessung: ${displayNumber(measurement.value)} lx · ${measurement.source}`),
    evidenceTime(measurement.at,measurement.age_seconds));
   else section.append(E('p','Rohmessung: Quelle, Messzeit oder Frische nicht bestätigt.'));
   if(optical.assessment==='zero_percent')section.append(E('p','Kein Zielquotient und keine zusätzliche Lichtanforderung aus dem Nullziel.'));
   if(optical.assessment==='reference_missing')section.append(E('p','Nicht berechenbar: positives Prozentziel ohne qualifizierte Referenz.'));
   if(optical.quotient!==null)section.append(E('p',`Messwert / Luxziel: ${displayNumber(optical.quotient*100)} %.`));
   section.append(E('p',`${optical.own_light===true?'Eigenlicht im Gesamtwert möglich':optical.own_light===false?'Kein Eigenlicht im Messkontext belegt':'Eigenlichtanteil nicht unabhängig belegt'} · ein erreichtes Ziel ist allein kein Abschaltgrund.`));
   evidenceResult.append(section);
  }else evidenceResult.append(E('p','Lichtmessung: kein gebundener Messpunkt belegt.'));
  if(data.change){
   const change=data.change,state=value=>value==='on'?'Ein':'Aus';
   const readback=E('section');readback.append(E('h4','Wechsel und Rückmeldung · synthetisch'),
    E('p','Vorschau: '+state(change.preview)),E('p',`Angeforderter Wechsel: ${state(change.requested)} · ${change.requested_at}`),
    E('p',`Bestätigter Zustand: ${change.confirmed?state(change.confirmed.value):'nicht bestätigt'}`));
   if(change.confirmed)readback.append(E('p',change.confirmed.source),evidenceTime(change.confirmed.at,change.confirmed.age_seconds));
   else readback.append(E('p','Keine gültige Rückmeldung für diese Anforderung. Kein automatischer Neuversuch.'));
   evidenceResult.append(readback);
  }
 }
 async function readZoneEvidence(){
  if(!documentationReadBasis()||zoneEvidenceReadback?.pending)return;
  const zone=selectionZone,revision=structureData.revision,generation=contextGeneration;
  const read=zoneEvidenceReadback={zone,revision,generation,pending:true,nativeReady:haSnapshotReady()};
  evidenceResult.replaceChildren();renderZoneEvidence();
  try{
   const data=await json(`api/v1/zones/${encodeURIComponent(zone)}/zone-evidence?zone_revision=${revision}`,
    {cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
   if(data?.schema!=='pilotsuite-zone-evidence-v1'||data.zone_id!==zone||data.revision!==revision)throw Error('Zonenbasis geändert');
   read.data=data;
  }catch{read.failed=true;}
  finally{if(zoneEvidenceReadback===read){read.pending=false;renderZoneEvidence();}}
 }
 function renderBrief(){
  if(operatorPreview)return;
  const ready=documentationReadBasis();
  if(!ready||(briefReadback&&(briefReadback.generation!==contextGeneration||briefReadback.revision!==structureData.revision)))briefReadback=null;
  const needsBasis=briefRebinding||!!zone()&&!basis();
  const pending=briefRebinding||briefReadback?.pending===true||observationWrites.has(selectionZone);
  const label=needsBasis?'Zonenbasis erneut lesen':'Alltagsbrief lesen';
  if(briefRead.textContent!==label)briefRead.textContent=label;
  briefRead.disabled=!briefRebinding&&!ready&&!canRebindBrief();
  // A pending read must not drop the focused retry button out of the tab order.
  if(pending)briefRead.setAttribute('aria-disabled','true');else briefRead.removeAttribute('aria-disabled');
  const b=briefReadback?.data;
  if(!b){
   const message=briefRebinding||(needsBasis&&selectionBusy)?'Zonenbasis wird gelesen …':
    needsBasis?'Zonenbasis nicht bestätigt. Ohne sie kann der Alltagsbrief nicht gelesen werden.':
    briefReadback?.pending?'Belege für diese Zone werden gelesen …':briefReadback?.failed?'Alltagsbrief nicht verfügbar. Erneut lesen.':'Noch kein Alltagsbrief für diese Zonenauswahl gelesen.';
   if(briefResult.textContent!==message)briefResult.textContent=message;
   return;
  }
  if(briefResult.dataset.rendered===String(briefReadback.id)&&briefResult.childElementCount)return;
  briefResult.dataset.rendered=String(briefReadback.id);
  const c=b.candidate;
  briefResult.replaceChildren(c?E('p',`${c.statistics.activation_count} Aktivierungen an ${c.statistics.distinct_day_count} Tagen · aufbewahrter Musterbeleg.`, 'ps-muted'):
      E('p',b.withheld_reasons[0]||'Kein hinreichend belegtes Muster.', 'ps-muted'));
  if(c){
   const date=seconds=>new Date(seconds*1000).toLocaleDateString('de-DE',{timeZone:c.statistics.timezone});
   briefResult.append(E('p',`Quelle: ${c.source_ids.join(', ')} · Zeitraum: ${date(c.temporal.start)}–${date(c.temporal.end)}.`, 'ps-muted'));
   briefResult.append(E('p',`Früher: ${c.temporal.training_events} · später erneut: ${c.temporal.later_events} Aktivierungen.`, 'ps-muted'),
    E('p',c.preference==='accepted'?'Rückmeldung: als passend markiert. Keine Freigabe.':'Rückmeldung: noch nicht bewertet. Das ist weder Zustimmung noch Ablehnung.','ps-muted'));
  }
  for(const caution of b.cautions)briefResult.append(E('p',caution,'ps-muted'));
  const read=briefReadback;
  const draftPanel=E('section');
  const current=()=>briefReadback===read&&documentationReadBasis()&&
    contextGeneration===read.generation&&structureData.revision===read.revision;
  const documentMatches=d=>d?.schema==='pilotsuite-observation-draft-v1'&&
    d.zone_id===b.zone_id&&d.zone_revision===read.revision&&Number.isSafeInteger(d.revision)&&d.revision>=0;
  let draft=b.observation_draft,mutating=false,blocked=false;
  const textState=v=>v==='on'?'an':'aus';
  const focusStatus=(message, cls='ps-muted')=>{
   const p=E('p',message,cls);p.tabIndex=-1;draftPanel.replaceChildren(p);p.focus();
  };
  function controls(message){
   draftPanel.replaceChildren();
   if(!documentMatches(draft))return;
   if(message)focusStatus(message);
   if(draft.draft){
    const saved=draft.draft;
    draftPanel.append(E('p',`Lokal gespeichert · Revision ${draft.revision} · Soll: ${textState(saved.expected)} · Meldung: ${textState(saved.reported)}.`, 'ps-muted'),
      E('p',`Archivierter synthetischer Fall ${saved.selected_at}. Keine aktuelle Prüfung, keine Ursache oder Freigabe.`, 'ps-muted'),
      B('Beobachtungsentwurf zurücknehmen',()=>change('DELETE',{draft_revision:draft.revision})));
   }else if(!message&&(draft.revision>0||b.passive?.cases?.some(c=>c.draft_pin))){
    draftPanel.append(E('p',`Kein lokaler Beobachtungsentwurf · Revision ${draft.revision}.`, 'ps-muted'));
   }
  }
  async function change(method,payload){
   if(!current()||mutating||blocked||observationWrites.has(b.zone_id))return;
   mutating=true;
   observationWrites.add(b.zone_id);
   renderBrief();
   focusStatus('Lokaler Entwurf wird geprüft …');
   try{
    const result=await json(`api/v1/zones/${encodeURIComponent(b.zone_id)}/observation-draft`,
      {method,headers:{'X-PilotSuite-Chat':'1'},body:JSON.stringify(payload)});
    if(!current())return;
    if(!documentMatches(result))throw new Error('Zonenbasis geändert');
    draft=b.observation_draft=result;
    controls(method==='DELETE'?`Zurückgenommen · Revision ${draft.revision}.`:'Beobachtungsentwurf lokal gespeichert.');
   }catch{
    if(current()){
     blocked=true;
     focusStatus('Änderung nicht bestätigt. Alltagsbrief erneut lesen; nicht blind wiederholen.','ps-warning');
    }
   }finally{
    mutating=false;
    observationWrites.delete(b.zone_id);
    if(current())renderBrief();
    else if(selectionZone===b.zone_id&&documentationReadBasis())void readBrief();
   }
  }
  function selectCase(item,origin){
   if(!current()||mutating||blocked||!documentMatches(draft))return;
   if(draft.draft){draftPanel.querySelector('button')?.focus();return;}
   const title=E('h4','Vorschau: Beobachtungsentwurf');title.tabIndex=-1;
   draftPanel.replaceChildren(title,
    E('p',`${item.selected_at} · Soll: ${textState(item.expected)} · Meldung: ${textState(item.reported)}.`),
    E('p','Nur lokaler Entwurf aus einem synthetischen Fall: keine Ursache, keine Freigabe, keine HA-Aktion.','ps-muted'),
    B('Beobachtungsentwurf lokal speichern',()=>change('PUT',{draft_revision:draft.revision,zone_revision:read.revision,case_pin:item.draft_pin})),
    B('Vorschau verwerfen',()=>{controls();origin.focus();}));
   title.focus();
  }
  renderPassive(b.passive,selectCase);
  briefResult.append(draftPanel);
  controls();
 }
 function renderPassive(passive,selectCase){
  if(passive?.status!=='sampled'){
   const message=passive?.status==='source_interrupted'?'Belegquelle beim Lesen unterbrochen. Für dieses Fenster gibt es keinen bestätigten Soll/Ist-Befund.':
    passive?.status==='unbounded'?'Kein eindeutig begrenztes Belegfenster.':'Keine prüfbare Quelle für einen Soll/Ist-Vergleich.';
   briefResult.append(E('p',message,'ps-muted'));
   return;
  }
  const {catalogued,assessable,deviations}=passive.coverage;
  briefResult.append(E('p',`Lokales Belegfenster vom ${passive.day_utc} (UTC) · nur katalogisierte Fälle.`),
   E('p',`${assessable} von ${catalogued} beurteilbar · ${assessable?`${deviations} ${deviations===1?'Abweichung':'Abweichungen'} unter ${assessable} beurteilbaren Fällen`:'keine Abweichungsquote ohne beurteilbaren Fall'}.`));
  const rows=E('ul');
  const utc=new Intl.DateTimeFormat('de-DE',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'UTC'});
  const time=value=>utc.format(new Date(value))+' UTC';
  const state=value=>value==='on'?'an':'aus';
  for(const item of passive.cases){
   const row=E('li');
   const title=item.status==='deviation'?'Abweichung belegt':item.status==='matched'?'Meldung stimmt mit Soll überein':
    ({report_open:'Rückmeldung fehlt oder ist nicht eindeutig',report_stale:'Rückmeldung liegt außerhalb des Prüffensters',
      manual_priority:'Handvorrang – nicht beurteilbar',trace_open:'Regelspur fehlt oder ist nicht eindeutig',
      expectation_open:'Sollwert nicht eindeutig belegt',window_pending:'Prüffenster noch offen'})[item.reason]||'Quelle nicht prüfbar';
   row.append(E('strong',title));
   if(item.source_refs){
    row.append(E('p',`${item.target} · Soll: ${state(item.expected)} · Meldung: ${state(item.reported)} · ${time(item.reported_at)}`),
     E('p',`Quellen: Regelspur ${item.source_refs.trace} · Soll ${item.source_refs.expectation} · Meldung ${item.source_refs.report}.`, 'ps-muted'));
   }else{
    row.append(E('p',`Laufzeit: ${time(item.selected_at)} · kein Urteil zum Soll/Ist-Vergleich.`, 'ps-muted'));
    if(item.available_refs?.length)row.append(E('p',`Vorhandene Quellen: ${item.available_refs.join(' · ')}.`, 'ps-muted'));
   }
   if(item.status==='deviation'){
    const counter=item.counterexample, refs=counter?.source_refs;
    if(counter?.status==='matched'&&Number.isFinite(Date.parse(counter.reported_at))&&
       ['trigger','trace','expectation','report'].every(key=>typeof refs?.[key]==='string'&&refs[key])){
     row.append(E('p',`Gegenbeleg im selben Belegfenster: Die Meldung eines anderen Laufs stimmt mit dem Soll überein · ${time(counter.reported_at)}.`),
      E('p',`Quellen zum Gegenbeleg: Auslöser ${refs.trigger} · Regelspur ${refs.trace} · Soll ${refs.expectation} · Meldung ${refs.report}.`,'ps-muted'));
    }else if(counter?.status==='not_observed')row.append(E('p','Kein Gegenbeleg in dieser Stichprobe.','ps-muted'));
   }
   if(item.status==='deviation'&&typeof item.draft_pin==='string'&&/^[0-9a-f]{64}$/.test(item.draft_pin)){
    const choose=B('Als Beobachtungsentwurf prüfen',()=>selectCase(item,choose));
    row.append(choose);
   }
   rows.append(row);
  }
  briefResult.append(rows,E('p','Keine Aussage zur physischen Wirkung. Menschliches Feedback wird hier nicht erhoben.', 'ps-muted'));
 }
 let briefReadId=0;
 async function activateBrief(){
  if(briefRebinding||observationWrites.has(selectionZone))return;
  if(!canRebindBrief())return readBrief();
  const zid=selectionZone;
  briefRebinding=true;
  try{await loadSelection(zid);}
  finally{briefRebinding=false;renderZoneReads();}
  if(zid===selectionZone)await readBrief();
 }
 async function readBrief(){
  if(!documentationReadBasis()||briefReadback?.pending||observationWrites.has(selectionZone))return;
  const zid=selectionZone,revision=structureData.revision,generation=contextGeneration;
  const read=briefReadback={id:++briefReadId,generation,revision,pending:true};renderBrief();
  try{
   const data=await json(`api/v1/zones/${encodeURIComponent(zid)}/daily-brief`);
   if(data.schema!=='pilotsuite-daily-brief-v1'||data.zone_id!==zid||data.revision!==revision)throw new Error('Zonenbasis geändert');
   read.data=data;
  }catch{read.failed=true;}
  finally{if(briefReadback===read){read.pending=false;renderBrief();}}
 }
 if(!operatorPreview)window.PilotSuiteLoadZoneBrief=readBrief;
 function currentVerification(){return basis()&&verificationZone===selectionZone&&verification?.revision===structureData.revision?verification:null;}
 function busyControls(){for(const button of [verify,sync,download])button.disabled=dirty()||!basis();sync.disabled||=!structureData?.profile;for(const button of plans.querySelectorAll('button'))button.disabled=busy;}
 function renderCards(){
  const q=search.value.trim().toLocaleLowerCase('de'),data=zoneDefinitions.filter(z=>[z.name,...z.area_ids].join(' ').toLocaleLowerCase('de').includes(q));
  const key=JSON.stringify([data,selectionZone,zoneStructures,zoneAreaNames]);if(key===cardKey)return;cardKey=key;
  const focused=document.activeElement?.dataset?.psZone;cards.replaceChildren();
  for(const z of data){const saved=zoneStructures[z.zone_id],card=E('article','','ps-zone-card');card.append(E('h3',z.name),E('p',`${z.area_ids.length} Bereiche · ${saved?.saved?saved.member_count+' gespeicherte Mitglieder':'Mitgliedschaft noch offen'}`,'ps-muted'),E('p',z.area_ids.map(id=>zoneAreaNames[id]||id).join(' · ')||'Bereiche noch offen'),E('p',saved?.saved?(saved.label_id?'Label verbunden · HA-Abgleich in der Dokumentation':`Label „${saved.label_name}“ noch anzulegen`):'Struktur noch nicht eingerichtet','ps-muted'));
   if(!operatorPreview&&saved?.ha_link_kinds?.length)card.append(E('p',`${saved.ha_link_kinds.includes('light_group')?'Licht verknüpft':'Licht offen'} · ${saved.ha_link_kinds.includes('sound_player')?'Sound-Cloud verknüpft':'Sound-Cloud ohne Player'}`,'ps-muted'));
   const open=B('Zone öffnen',()=>navigate('documentation',{focus:true,openZone:z.zone_id}));open.dataset.psZone=z.zone_id;card.append(open);cards.append(card);}
  if(!data.length)cards.append(E('p',zoneDefinitions.length?'Keine passende Zone.':productEvidence?'Noch kein lokales PilotSuite-Profil gespeichert.':'Noch keine Zone. Mit „+ Neue Zone“ beginnen.'));
  if(focused)[...cards.querySelectorAll('button')].find(b=>b.dataset.psZone===focused)?.focus({preventScroll:true});
 }
 let observationNote,memberObservations=[];
 function renderMemberObservations(v){
  if(!observationNote)return;
  const confirmedSource=haSnapshotReady()&&v?.state!=='unconfirmed';
  const observations=confirmedSource?detailRead?.items:null;
  const note=!confirmedSource?'Aktuelle HA-Zustände nicht bestätigt. Die gespeicherten Zuordnungen bleiben sichtbar.':
   detailRead?.state==='loading'?'HA-Zustände werden gelesen …':
   detailRead?.state==='loaded'?'HA-Zustände aus dem letzten verfügbaren Bestand; keine Live-Prüfung.':
   'HA-Zustände für diesen Zonenstand nicht bestätigt. Bestand aktualisieren.';
  if(observationNote.textContent!==note)observationNote.textContent=note;
  for(const [state,eid,identity,check] of memberObservations){
   const value='HA-Zustand: '+memberState(identity,observations?.get(eid),check);
   if(state.textContent!==value)state.textContent=value;
  }
 }
 function renderDocument(){
  if(noticeZone!==selectionZone){noticeZone=selectionZone;say('');}
  if(!plan)readDocumentDetail();
  busyControls();if(plan)return;
  const missing=detailRead?.state==='missing',z=zone(),v=currentVerification();
  // HA readiness and cached observations do not change the document structure.
  // Keep the disclosure controls mounted so passive reads do not reset open state or focus.
  const key=JSON.stringify([view,selectionZone,selectionBusy,structureData,z,v,zoneAreaNames,missing]);
  if(key===docKey){renderMemberObservations(v);return;}docKey=key;
  observationNote=null;memberObservations=[];
  $('zone-heading').hidden=view==='cockpit'||(view==='documentation'&&missing);
  if(view==='documentation')text('active-zone-name',z?.name||'Keine Habituszone ausgewählt');
  actions.hidden=missing;
  if(missing){docBody.replaceChildren(E('h2','Habituszone nicht gefunden'),E('p','Diese Zone ist nicht mehr verfügbar. Wähle eine Zone in der Übersicht.'),A('Zur Zonenübersicht','cockpit'));return;}
  docBody.replaceChildren(E('h2',z?.name||'Zonendokumentation'));
  if(selectionBusy){docBody.append(E('p','Zonenstruktur wird geladen …','ps-muted'));return;}
  if(!basis()){
   const matchingZone=structureData?.zone_id===selectionZone;
   docBody.append(E('p',operatorPreview||!zone()||matchingZone?'Gespeicherter Zonenstand noch nicht bestätigt. Bestand aktualisieren.':'Gespeicherter Zonenstand noch nicht bestätigt. Zonenbasis beim Alltagsbrief erneut lesen.','ps-warning'));return;
  }
  const p=structureData.profile;
  const status=E('p',v?({synchronized:'Struktur stimmt mit Home Assistant überein',different:'Abweichungen in der Struktur',unconfigured:'Struktur noch nicht eingerichtet',unconfirmed:'HA-Prüfung nicht bestätigt'}[v.state]||'Prüfung offen'):'HA-Abgleich noch offen','ps-structure-status');status.id='ps-structure-status';docBody.append(status);
  if(v?.checked_at)docBody.append(E('p','Prüfstand: '+new Date(v.checked_at).toLocaleString('de-DE')+' · Revision '+structureData.revision+'. Eine spätere HA-Änderung erfordert eine neue Prüfung.','ps-muted'));
  docBody.append(E('p','Bereiche: '+(v?.areas?.map(a=>a.name||a.area_id).join(', ')||z.area_ids.map(id=>zoneAreaNames[id]||id).join(', ')||'Noch keine')),
   E('p','Zonenlabel: '+(v?.label_name||p?.label_name||p?.label_id||'Noch nicht verbunden')));
  const entries=Object.entries(p?.members||{});
  if(p)docBody.append(E('p','Mitglieder: '+entries.length));
  if(p&&!entries.length)docBody.append(E('p','Keine Mitglieder zugeordnet.','ps-muted'));
  if(!p)docBody.append(E('p','Struktur noch nicht eingerichtet. Unter „Struktur bearbeiten“ ein Zonenlabel einlesen oder ein neues planen.','ps-muted'));
  const links=E('section','','ps-zone-links');
  if(operatorPreview){
   const previewLink=E('a','Zur geprüften Bestandsvorschau');previewLink.href=document.querySelector('a.ps-inventory-preview').getAttribute('href');
   links.append(E('h3','Zuordnungen im Labor'),E('p','Gespeicherte Verweise sind keine bestätigten Steuerungen. Die Bestandsvorschau zeigt eindeutige Zuordnungen und offene Konflikte getrennt.','ps-muted'),previewLink);
  }else{
   links.append(E('h3','Vorhandene Steuerungen'));
   for(const [kind,name] of Object.entries(linkNames)){
    const saved=p?.ha_links?.[kind],check=v?.ha_links?.[kind];
    const gap=check?.status==='measurement_basis_unconfirmed'?'Lux-Messgrundlage nicht bestätigt':check?.status;
    links.append(E('p',`${name}: ${saved?.entity_id||'Nicht verknüpft'}${check&&check.status!=='bound'?' · Zuordnung prüfen: '+gap:''}`,saved&&check&&check.status!=='bound'?'ps-warning':'ps-muted'));
   }
   links.append(E('p','Licht und Sound-Cloud bleiben Home-Assistant-Funktionen. PilotSuite dokumentiert hier ihre Zuordnung; manuelle Bedienung hat Vorrang und nur die bestehende Sound-Cloud verwaltet ihre eigenen Teilnehmer. Diese Prüfung schaltet keine Geräte.','ps-muted'));
   if(p)links.append(B('Licht und Audio konfigurieren',async()=>{
    if(!basis()||dirty()||!navigate('config'))return;
    await openZoneEditor(true);
    if(!$('zone-form').hidden)$('zone-ha-links').focus();
   }));
   const lightTerms=E('details');
   lightTerms.append(E('summary','Lichtwerte und Nullziel verstehen'),
    E('p','Ausleuchtung, Lux am Messpunkt und Dimmerwert sind verschiedene Größen.'),
    E('p','0 % als bestätigtes Ziel ist nicht dasselbe wie ein fehlender Zielwert.'),
    E('p','Eine eingeschaltete Lampe kann das gemessene Licht selbst erhöhen. Der Messwert allein belegt kein ausreichendes Tageslicht. Hier wird kein Ist- oder Zielwert der Zone bestätigt.','ps-muted'));
   links.append(lightTerms);
  }
  docBody.append(links);
  for(const issue of v?.issues||[])docBody.append(E('p',explanation[issue]||issue,'ps-warning'));
  if(v?.extra_members?.length)docBody.append(E('p','Zusätzlich in HA: '+v.extra_members.join(', '),'ps-warning'));
  if(v?.missing_areas?.length)docBody.append(E('p','Fehlende Bereiche: '+v.missing_areas.join(', '),'ps-warning'));
  if(entries.length){
   docBody.append(E('h3','Zugeordnete Entitäten'),E('p','Quelle der Zuordnung: gespeicherte Mitglieder aus dem Zonen-Editor.','ps-muted'));
   observationNote=E('p','','ps-muted');docBody.append(observationNote);
  }
  const members=E('div','','ps-structure-members');
  for(const [eid,member] of entries){
   const identity=structureData.member_identities.find(r=>r.saved_entity_id===eid),check=v?.members?.find(r=>r.entity_id===eid),row=E('article','','ps-structure-member');
   row.append(E('strong',identity?.name||eid),E('code',eid),E('p',member.roles.join(' · ')||'Noch keine Darstellungsrolle','ps-muted'));
   if(check)row.append(E('small',check.membership_source==='device'?'Zonenlabel vom Gerät':check.membership_source==='entity'?'Zonenlabel an der Entität':'Labelmitgliedschaft nicht bestätigt'));
   if(check?.device_roles?.length)row.append(E('small','Rollen vom Gerät geerbt: '+check.device_roles.join(', ')));
   const gaps=new Set([...(check?.issues||[]),...(identity&&identity.status!=='bound'?[identity.status]:[])]);
   for(const issue of gaps)row.append(E('p',explanation[issue]||issue,'ps-warning'));
   const state=E('p','','ps-muted');memberObservations.push([state,eid,identity,check]);row.append(state);members.append(row);
  }docBody.append(members);
  renderMemberObservations(v);
  const receipts=E('details');receipts.append(E('summary','Gespeicherte Änderungsbelege'));
  for(const item of structureData.plans||[])receipts.append(B(`${new Date(item.created_at*1000).toLocaleString('de-DE')} · ${item.state}`,()=>openPlan(item.id)));
  if(!structureData.plans?.length)receipts.append(E('p','Noch kein HA-Änderungsplan gespeichert.'));docBody.append(receipts);
  const guide=E('details');guide.append(E('summary','Bereiche, Tags und Rollen verstehen'),E('p','HA-Bereiche beschreiben den physischen Ort. Ein Zonenlabel verbindet Entitäten und Geräte zu einer logischen Zone. Habitus-Rollen bestimmen ihre Darstellung. Mehrere Zonen können Mitglieder teilen; Rollenlabels gelten global.'),E('p','Dieser Prüfstand bestätigt die Struktur. Präsenzverhalten und Geräte-Steuerung werden später separat abgenommen.'));docBody.append(guide);
 }
 function renderConnection(){
  const ha=dashboardStatus?.home_assistant;
  const summary=ingressNative?M.appConnectionSummary(nativeFacade?.connection?.connected===true,dashboardStatus):null;
  if(summary&&backgroundStatusNode&&backgroundStatusNode.textContent!==summary.background)backgroundStatusNode.textContent=summary.background;
  const message=operatorPreview?(ha?.connected?'Mit Home Assistant verbunden · letzter Bestand '+formatTime(ha.last_refresh_at):'HA-Verbindung derzeit nicht bestätigt'):
   summary?.background??M.connectionSummary(dashboardStatus);
  if(connection.textContent!==message)connection.textContent=message;
 }
 function render(){
  if(graphReturn&&(graphReturn.zone!==selectionZone||!basis()||graphReturn.revision!==structureData.revision))clearGraphReturn();
  renderCards();renderDocument();renderZoneReads();
  if(basis())window.PilotSuiteOrganization?.context(selectionZone,structureData.revision);else window.PilotSuiteOrganization?.invalidate();
  renderConnection();
 }
 function clearGraphReturn(){
  if(!graphReturn)return;
  graphReturn=null;graphBack.hidden=true;
  if(inspectorDetails){window.PilotSuiteOrganization.selectAutomation(null);inspectorDetails.open=false;}
 }
 async function run(fn){
  if(busy)return;
  busy=true;busyControls();renderZoneReads();
  try{await fn();}catch(e){say(e.message);}
  finally{busy=false;busyControls();renderZoneReads();}
 }
 async function verifyNow(){if(dirty()||!basis())return;await run(async()=>{
  verification=null;docKey='';renderDocument();const zid=selectionZone;
  try{const result=await json(`api/v1/zones/${encodeURIComponent(zid)}/structure?verify=1`);
   if(zid!==selectionZone)return;structureData=result;verification={...result.verification,revision:result.revision};verificationZone=zid;say('HA-Struktur frisch gelesen.');
  }catch(e){verification={state:'unconfirmed',revision:structureData?.revision};verificationZone=zid;throw e;}
  finally{docKey='';renderDocument();}
 });}
 async function preview(){if(dirty()||!basis())return;await run(async()=>{
  const zid=selectionZone;plan=await json(`api/v1/zones/${encodeURIComponent(zid)}/structure/preview`,{method:'POST',body:JSON.stringify({revision:structureData.revision})});planZone=zid;renderPlan();
 });}
 async function openPlan(id){if(dirty())return;await run(async()=>{plan=await json(`api/v1/zones/${encodeURIComponent(selectionZone)}/organization/plans/${encodeURIComponent(id)}`);planZone=selectionZone;renderPlan();});}
 function planPath(p){return p.kind==='structure_labels'||p.kind==='ontology'?'ontology':'organization/plans';}
 function renderPlan(){
  plans.replaceChildren(E('h3','Konkreter HA-Änderungsplan'));if(!plan)return;
  if(plan.state==='unchanged')plans.append(E('p',plan.message+' Für die vollständige Mitgliedschaft anschließend „Mit Home Assistant prüfen“ verwenden.'));
  else {
   plans.append(E('p','Namen, technische Kennungen und physische Bereiche bleiben erhalten. Geändert werden ausschließlich die aufgeführten Labels.'));
   const labels=plan.details?.label_names||{};
   for(const op of plan.operations||[]){if(op.effect==='create_zone_label'){plans.append(E('p','Zonenlabel anlegen: '+op.name));continue;}
    const old=op.before?.labels||[],next=op.after?.labels||[];plans.append(E('strong',op.entity_id),E('p','Hinzufügen: '+(next.filter(x=>!old.includes(x)).map(x=>labels[x]||x).join(', ')||'keine')+' · Entfernen: '+(old.filter(x=>!next.includes(x)).map(x=>labels[x]||x).join(', ')||'keine')));}
   for(const limit of plan.details?.limits||[])plans.append(E('p',limit,'ps-muted'));
   plans.append(E('p','Planstatus: '+plan.state));
   if(['draft','preview'].includes(plan.state))plans.append(B('Genau diese Labels abgleichen',()=>run(async()=>{
    let result;try{result=await json(`api/v1/zones/${encodeURIComponent(planZone)}/${planPath(plan)}/${encodeURIComponent(plan.id)}/apply`,{method:'POST',body:JSON.stringify({sha256:plan.sha256,confirm:true})});}
    catch(error){plan={...plan,state:'Antwort offen – gespeicherten Planstatus lesen'};verification=null;renderPlan();throw error;}
    plan=result;verification=null;renderPlan();say(result.state==='verified'?'Labeländerung bestätigt. Plan schließen und Struktur frisch prüfen.':'Ergebnis nicht vollständig bestätigt. Gespeicherten Beleg prüfen; nicht blind wiederholen.');
   })));
   if(plan.state==='verified')plans.append(B('Rücknahme vorbereiten',()=>run(async()=>{
    const current=await json(`api/v1/zones/${encodeURIComponent(planZone)}/structure`);
    plan=await json(`api/v1/zones/${encodeURIComponent(planZone)}/${planPath(plan)}/${encodeURIComponent(plan.id)}/restore-preview`,{method:'POST',body:JSON.stringify({revision:current.revision})});renderPlan();
   })));
   plans.append(B('Gespeicherten Planstatus lesen',()=>run(async()=>{plan=await json(`api/v1/zones/${encodeURIComponent(planZone)}/organization/plans/${encodeURIComponent(plan.id)}`);renderPlan();})));
  }
  plans.append(B('Plan schließen',()=>run(async()=>{plan=null;plans.replaceChildren();await reloadZones(selectionZone);docKey='';render();})));
 }
 function exportDocumentation(){if(!basis()||dirty())return;
  const doc={format:'pilotsuite-zone-documentation',zone:zone(),structure:structureData.profile,identities:structureData.member_identities,verification:currentVerification(),plans:structureData.plans||[],exported_at:new Date().toISOString()};
  const url=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:'application/json'})),a=E('a');a.href=url;a.download='pilotsuite-zone-'+selectionZone+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 function markNativeRoute(next,locationHint=nativeLocation(next)){
  retireDirectOriginal();if(next!=='native-zones')retireBorrowedFacade();
  if(view==='native-zones'&&next!==view){nativePanel?.withdrawScheduleWindows?.();nativePanel?.withdrawSensorReportTimes?.();nativePanel?.withdrawSensorHealth?.();nativePanel?.withdrawHousePresence?.();}
  if(['native-zones','native-scenes','native-rules'].includes(view)&&next!==view)nativePanel?.withdrawDepartureScope?.();
  const labels=next==='native-editor'&&locationHint?.section==='labels';
  nativeRulesSection=next==='native-scenes'?'scenes':next==='native-rules'&&locationHint?.section==='rules'?'rules':null;
  view=next;title.textContent=next==='native-scenes'?'Szenen':next==='native-rules'?(nativeRulesSection==='rules'?'Automationen':'Automationen & Szenen'):next==='native-brain'?'3D-Brain':next==='native-settings'?(locationHint?.section==='habitus'?'Habitus-Engine':'Zoneneinstellungen'):next==='native-editor'?(labels?'Labelverwaltung':'Geräte verwalten'):next==='native-styx'?'Styx · Zonenauskunft':'Habituszonen';
  subtitle.textContent={
   'native-rules':nativeRulesSection==='rules'?'Vorhandene Regeln und Helfer pro Zone.':'Vorhandene Regeln, Helfer und Szenen pro Zone.',
   'native-scenes':'Vorhandene Szenen und Vorschauen pro Zone.',
   'native-brain':'Zonen erkunden und bestätigte Regelwege nachvollziehen.',
   'native-settings':'Vorhandene Einstellungen pro Zone prüfen und ändern.',
   'native-editor':labels?'Vorhandene Home-Assistant-Labels prüfen und bearbeiten.':'Zonenmitglieder prüfen und ihre Originale in Home Assistant öffnen.',
   'native-zones':'Geräte, Messwerte und Aktionen deiner Habituszonen.',
   'native-styx':'Lokale Auskunft über freigegebene Zonen. Kein Modell, keine Schaltung.',
  }[next];
  for(const a of sidebar.querySelectorAll('a')){
   // The unavailable Editor shortcut deliberately points to the same zone
   // page, but it is not that page's primary navigation entry.
   const editorFallback=a===zoneEditorMenuLink&&a.hash==='#ps-native-zones';
   if(!editorFallback&&a.hash==='#ps-'+next&&(next!=='native-editor'||(a===zoneLabelsMenuLink?labels:!labels)))a.setAttribute('aria-current','page');
   else a.removeAttribute('aria-current');
  }
  if(next==='native-styx'&&styxNav)styxNav.open=true;
  markNativeZoneSidebar();
 }
 function navigate(next,{focus=false,hash=true,openZone,restoreNative=false,nativeZone=null}={}){
  if(ingressNative&&Object.hasOwn(nativeRoutes,next)){
   if(next!==view&&dirty()){say('Offene Änderungen zuerst speichern oder abbrechen.');return false;}
   if(appUtility?.inFlow)closeAppUtility({switching:true});
   if(next!==view){cancelNativeRecovery();nativeFacade?.cancelLegacyHabitusObservation?.();}
   const restore=nativeZone??(restoreNative?nativeLocation(next):null);
   markNativeRoute(next,restore);
   context.hidden=cockpit.hidden=setup.hidden=docs.hidden=true;nativeHost.hidden=false;if(connectionSection)connectionSection.hidden=true;
   updateSceneEditorHandoff();
   if(hash)history.replaceState(next==='native-brain'&&restore?{psNativeSensor:restore}:zoneHistory(next,restore),'','#ps-'+next);
   if(focus)title.focus();void openNativeView(next,restore,{hash});markNativeZoneSidebar();return true;
  }
  next=M.primaryView(next);if(operatorPreview&&next==='config')next='cockpit';
  if((next!==view||openZone)&&dirty()){say('Offene Änderungen zuerst speichern oder abbrechen.');return false;}
  if(appUtility?.inFlow)closeAppUtility({switching:true});
  if(next==='cockpit'&&ingressNative&&!nativeFacade)enableDirectAppOverview();
  if(next!=='cockpit')retireDirectOriginal();
  retireBorrowedFacade();cancelNativeRecovery();nativePanel?.sceneAftercheckFlow?.clear();nativePanel?.ruleOperationProof?.clear();nativePanel?.pendingRuleFeedback?.clear();nativePanel?.ruleBlueprints?.clear();nativePanel?.pauseBrainActivity?.();nativeFacade?.cancelLegacyHabitusObservation?.();clearStockView();
  nativePanel?.withdrawScheduleWindows?.();nativePanel?.withdrawSensorReportTimes?.();nativePanel?.withdrawSensorHealth?.();nativePanel?.withdrawHousePresence?.();nativePanel?.withdrawDepartureScope?.();nativeHost.hidden=true;updateSceneEditorHandoff();context.hidden=false;subtitle.textContent='Bereiche und Tags zu einer klaren Zonenstruktur verbinden.';if(connectionSection)connectionSection.hidden=next!=='config';if(next==='config')updateConnectionSettings();
  if(next!==view)say('');if(next!=='documentation')clearGraphReturn();view=next;prefs.view=view;savePrefs();title.textContent=canonical&&view==='config'?'Einstellungen':names[view];cockpit.hidden=view!=='cockpit';setup.hidden=view!=='config';docs.hidden=view!=='documentation';
  $('zone-tabs').hidden=view==='cockpit';$('zone-heading').hidden=view==='cockpit';
  for(const a of sidebar.querySelectorAll('a')){if(a.hash==='#ps-'+view)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
  if(hash)history.replaceState(null,'','#ps-'+view);if(focus)title.focus();
  if(openZone){
   clearGraphReturn();
   const pending=loadSelection(openZone),generation=contextGeneration;
   void pending.then(()=>{
    if(view!=='documentation'||selectionZone!==openZone||contextGeneration!==generation)return;
    // Historical runs stay explicit as in PS-021; the stock view only reads its process snapshot.
    if(!runInspectorAvailable)void readZoneEvidence();
    void readBrief();
   });
  }
  render();
  if(productEvidence&&view==='cockpit'&&!inventoryRequested)void readHabitusInventory();
  return true;
 }
 function route(hash){const next=hash.slice(4);return hash.startsWith('#ps-')&&(M.views.includes(next)||ingressNative&&Object.hasOwn(nativeRoutes,next))?next:(ingressNative?'native-zones':'cockpit');}
 document.addEventListener('click',event=>{
  if(event.target.closest('#org-run-result a[data-org-evidence-jump]'))return; // Inline evidence, not workspace navigation.
  const a=event.target.closest('a');if(a?.getAttribute('href')?.startsWith('#')){
   event.preventDefault();event.stopImmediatePropagation();const next=route(a.hash);
   const opensDocumentation=next==='documentation'&&view!==next&&nav.contains(a);
   if(a===zoneNavOverview&&dirty()){say('Offene Änderungen zuerst speichern oder abbrechen.');return;}
   const editorLocation=next==='native-editor'&&['native-editor','native-settings','native-rules','native-scenes'].includes(view)?
    nativePanel?.navigationLocation?.(nativeRoutes[view]):null;
   const editorAnchor=next==='native-editor'?(editorLocation&&Object.hasOwn(editorLocation,'anchor')?editorLocation.anchor:
    view==='native-editor'?null:nativePanel?.workspaceLocation?.()?.anchor):null;
   const destination=a===zoneNavOverview?{anchor:null,room:null}:
    next==='native-editor'?{anchor:exactZone(editorAnchor),...(a===zoneLabelsMenuLink?{section:'labels'}:{})}:
    next==='native-settings'?{anchor:null,section:'habitus'}:
    ['native-rules','native-scenes'].includes(next)?{
      anchor:exactZone(['native-rules','native-scenes'].includes(view)?nativePanel?.navigationLocation?.('rules')?.anchor:nativePanel?.workspaceLocation?.()?.anchor),
      section:next==='native-scenes'?'scenes':'rules'}:null;
   const enter=()=>{
    if(navigate(next,{focus:true,hash:false,nativeZone:destination})){
     history.pushState(view===next?zoneHistory(next,destination??undefined):null,'','#ps-'+view);
     if(sidebar.contains(a)&&smallScreen.matches)setMenu(false);
     if(opensDocumentation&&!operatorPreview)readBrief();
    }
   };
   if(view==='native-rules'&&next==='native-settings'&&sidebar.contains(a)&&nativePanel&&nativeFacade?.panelContract?.mode==='native'){
    // The outer Habitus link reuses the already mounted rule editor's leave
    // decision, not a second draft store or another authenticated route.
    const panel=nativePanel,facade=nativeFacade,connection=facade.connection,actor=facade.user?.id,admin=facade.user?.is_admin,
      sequence=panel.seq,scope=panel.historyScopeGeneration??0,anchor=panel.rulesAnchor,section=panel.nativeSection,
      guard=panel.nativeZoneJumpLeave,hash=location.hash;
    const current=()=>a.isConnected&&panel.isConnected&&nativeHost.contains(panel)&&!nativeHost.hidden&&
      nativePanel===panel&&nativeFacade===facade&&panel.ha===facade&&facade.panelContract?.mode==='native'&&
      !!actor&&facade.user?.id===actor&&facade.user?.is_admin===admin&&facade.connection===connection&&connection?.connected===true&&
      view==='native-rules'&&location.hash===hash&&panel.nativeView==='rules'&&panel.offline!==true&&panel.seq===sequence&&
      (panel.historyScopeGeneration??0)===scope&&panel.rulesAnchor===anchor&&panel.nativeSection===section&&panel.nativeZoneJumpLeave===guard;
    if(!current())return;
    let entered=false;
    const leave=()=>{if(!entered&&current()){entered=true;enter();}};
    if(guard){const narrow=smallScreen.matches;if(narrow)setMenu(false);guard(narrow?toggle:a,leave);}
    else if(!panel.shadowRoot.querySelector('[data-rule-saving],[data-rule-draft]'))leave();
   }else if(view==='native-rules'&&nativePanel?.nativeZoneJumpLeave&&['native-rules','native-scenes'].includes(next)){
    const narrow=sidebar.contains(a)&&smallScreen.matches;if(narrow)setMenu(false);
    nativePanel.nativeZoneJumpLeave(narrow?toggle:a,enter);
   }else enter();
   return;
  }
  const href=a?.getAttribute('href'),sidebarUtility=a&&sidebar.contains(a),maintenanceSection=
   sidebarUtility||view==='config'&&a?.closest('.ps-settings-intro')?settingsMaintenanceLinks.get(href):null;
  const wikiSection=sidebarUtility&&href==='dokumentation#aenderungsverlauf'?'#aenderungsverlauf':null;
  const section=maintenanceSection??wikiSection;
  const utility=maintenanceSection?'maintenance':wikiSection?'dokumentation':sidebarUtility?href:null;
  if(localUtilities&&Object.hasOwn(appUtilityRoutes,utility)&&
     !event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){
   event.preventDefault();event.stopImmediatePropagation();
   if(dirty()){say('Offene Änderungen zuerst speichern oder abbrechen.');return;}
   if(sidebarUtility&&smallScreen.matches)setMenu(false);
   openAppUtility(utility,sidebarUtility&&smallScreen.matches?toggle:a,{section});
   return;
  }
  if(dirty()&&event.target.closest('#zone-new,#zone-edit,#zone-tabs button,#refresh,#ps-sidebar a,a[href="maintenance"]')){event.preventDefault();event.stopImmediatePropagation();say('Offene Änderungen zuerst speichern oder abbrechen.');}
 },true);
 function keepRuleHistoryDraft(){
  if(view==='native-rules')for(const card of nativePanel?.shadowRoot?.querySelectorAll('[data-rule-draft]')??[])card.keepNativeHistoryDraft?.();
 }
 window.addEventListener('popstate',event=>{
  // A utility shares its underlying workspace hash. Restoring it after a
  // different normal sidebar route must also restore that underlying view.
  const destination=route(location.hash);
  if(event.state?.psAppUtility&&view!==destination){
   if(dirty()){say('Offene Änderungen zuerst speichern oder abbrechen.');history.replaceState(null,'','#ps-'+view);return;}
   keepRuleHistoryDraft();
   if(appUtility)closeAppUtility({switching:true});
   if(!navigate(destination,{hash:false,restoreNative:true})){history.replaceState(null,'','#ps-'+view);return;}
  }
  if(appUtility&&(event.state?.psAppUtility!==appUtility.route||appUtility.inFlow&&(event.state?.psAppUtilitySection??'')!==appUtility.section)){
   const returningToUtility=!!event.state?.psAppUtility;closeAppUtility({switching:returningToUtility});
   if(!returningToUtility)return;
  }
  if(appUtility?.inFlow)return;
  if(appUtility?.route==='chat'){
   if(event.state?.psChatLocalStyx===true){openChatLocalStyx(appUtility.localStyxOpener,{push:false});return;}
   if(closeChatLocalStyx())return;
  }
  if(event.state?.psAppUtility&&openAppUtility(event.state.psAppUtility,toggle,{push:false,section:event.state.psAppUtilitySection})){
   if(event.state?.psAppUtility==='chat'&&event.state.psChatLocalStyx===true)openChatLocalStyx(null,{push:false});
   return;
  }
  if(ingressNative&&view==='native-zones'&&location.hash==='#ps-native-zones'&&event.state?.psNativeZone)
   void openNativeView(view,event.state.psNativeZone);
  else if(ingressNative&&view==='native-brain'&&location.hash==='#ps-native-brain')
   void openNativeView(view,event.state?.psNativeSensor??null);
  else if(ingressNative&&['native-editor','native-rules','native-scenes','native-settings'].includes(view)&&location.hash==='#ps-'+view){
   keepRuleHistoryDraft();
   const restored=nativeLocation(view);markNativeRoute(view,restored);void openNativeView(view,restored);
  }
 });
 window.addEventListener('hashchange',()=>{
  const next=route(location.hash);
  // popstate restored the matching utility before this hashchange. Navigating
  // again would close Diagnose and lose the utility's history entry.
  if(appUtility&&view===next&&history.state?.psAppUtility===appUtility.route)return;
  keepRuleHistoryDraft();
  if(!navigate(next,{hash:false,restoreNative:true}))history.replaceState(null,'','#ps-'+view);
  else if(location.hash!=='#ps-'+view)history.replaceState(zoneHistory(view),'','#ps-'+view);
 });
 for(const id of ['zone-new','zone-edit'])$(id).addEventListener('click',event=>{if(!navigate('config')){event.preventDefault();event.stopImmediatePropagation();}},true);
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){nativeFacade?.cancelLegacyHabitusObservation?.();if(nativeRecovery?.pending){cancelNativeRecovery();if(Object.hasOwn(nativeRoutes,view))void openNativeView(view);}}
  else{continueNativeRecovery();syncNativeRender(nativeFacade);}
  if(nativeFacade?.panelContract.mode!=='stock'||!Object.hasOwn(nativeRoutes,view))return;
  if(document.hidden)clearStockView();
  else if(!appUtility)void openNativeView(view);
 });
 window.addEventListener('pagehide',()=>{retireDirectOriginal();retireBorrowedFacade();cancelNativePopupAuth();cancelNativeRecovery();forgetNativeSession();});
 window.addEventListener('beforeunload',event=>{if(dirty()){event.preventDefault();event.returnValue='';}});
 search.addEventListener('input',()=>{cardKey='';renderCards();});matchMedia('(prefers-color-scheme: dark)').addEventListener('change',appearance);
 $('refresh').addEventListener('click',()=>{detailRead=null;},true);
 const oldSelection=renderSelection;renderSelection=function(){oldSelection();renderDocument();if(!basis())window.PilotSuiteOrganization?.invalidate();renderZoneReads();resumeDirectAppOverview();};
 const oldZone=renderZoneView;renderZoneView=function(){oldZone();render();};
 const oldStatus=renderStatus;renderStatus=function(...args){oldStatus(...args);render();};
 const oldLoad=load;load=function(...args){return busy||plan||zoneFormOpen||lightEditing||audioEditing?Promise.resolve():oldLoad(...args);};
 const errors=new MutationObserver(()=>{if(!$('error').hidden){window.PilotSuiteOrganization?.invalidate();verification=null;docKey='';say($('error').textContent);render();}});errors.observe($('error'),{attributes:true,attributeFilter:['hidden']});
 window.PilotSuiteWorkspaceBusy=()=>busy||!!plan||lightEditing||audioEditing;
 if(!operatorPreview)window.PilotSuiteRenderConnection=()=>{renderConnection();renderDocument();renderZoneEvidence();};
 appearance();document.body.classList.add('ps-workspace-ready');
 const returningFromBrain=canonical&&location.hash==='#logic-visualization';
 if(ingressNative&&(new URLSearchParams(location.search).has('code')||new URLSearchParams(location.search).has('error'))){
  nativeConnecting=resumeNativeAuth().catch(error=>{nativeAuthError=error.message;return null;});
 }
 navigate(route(location.hash||'#ps-'+(ingressNative?'native-zones':operatorPreview?'cockpit':prefs.view)),{focus:returningFromBrain,restoreNative:true});
 if(returningFromBrain)requestAnimationFrame(()=>{if(document.activeElement===document.body)title.focus({preventScroll:true});});

})();
