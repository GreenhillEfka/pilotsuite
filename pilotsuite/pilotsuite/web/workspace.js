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
  if(zoneNavStatus)zoneNavStatus.textContent='Habitus-Zonen werden beim Öffnen der Zonenübersicht geprüft.';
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

 let connectionStatusNode, connectionHintNode, backgroundStatusNode, connectionSection, connectionZonesLink, zoneEditorMenuLink, zoneLabelsMenuLink;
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
   zoneEditorMenuLink.href=directAppOverview&&!borrowedNativeConfirmed&&!borrowedNativeGuardExpected?'#ps-cockpit':'#ps-native-zones';
  }
 }
 function updateMaintenanceAttestation(){
  const frame=appUtility?.route==='maintenance'?appUtility.frame:null;
  if(!frame)return;
  const contract=nativeFacade?.connection?.connected===true?nativeFacade.panelContract:null;
  const status=appUtility.maintenanceOwnerBasis?appUtility.maintenanceStatus:
   contract?.mode==='native'&&contract.legacy!==true?contract.nativeStatus:null;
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
   connectionHintNode.textContent=access.borrowedOriginalOnly===true?'Bestehende Home-Assistant-Sitzung: Habituszonen, 3D-Brain, lokale Styx-Zonenauskunft und Habitus-Engine. Direktbedienung dort, wo sie verfügbar ist; weitere Gerätefunktionen im Home-Assistant-Originaldialog.':access.legacy===true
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
   // 0.1.7 rejects newer optional workspace fields. Only a format
   // rejection of this exact read permits one reduced-schema retry; denied,
   // timed-out and action calls are never retried or rewritten.
   const panelContract={legacy:false,nativeEntry:false,nativeLightSwagger:false,mode:'pending',initialZones:null,discovery:null};
   const workspaceRead=message=>message?.type==='pilotsuite_single_action/workspace'&&
    ['include_device_scope','include_zone_membership_review'].some(field=>Object.hasOwn(message,field));
   const legacyRead=message=>{
    const {include_device_scope,include_zone_membership_review,include_existing_timers,...supported}=message;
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
 // Borrowed owning-host session: only the typed scoped reads and exact
 // HA-owned original dialog slice. The parent owns all transport and auth.
 const borrowedSlug='0d79c5e8_pilotsuite';
 const borrowedReadRoutes=new Set(['native-zones','native-brain','native-styx','native-settings','native-rules','native-scenes']);
 const borrowedRegistryLanes=new WeakMap(),borrowedRecorderFlights=new WeakMap(),borrowedDialogFlights=new WeakMap(),borrowedBrainActivityFlights=new WeakMap(),borrowedSceneReadFlights=new WeakMap(),borrowedMiniFlights=new WeakMap();
 function createBorrowedRegistryLane(){
  const types=['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated'];let active=null,queued=null,poisoned=false;
  const pump=()=>{if(active||!queued)return;const ticket=queued;queued=null;if(poisoned||!ticket.valid()){ticket.stop();return;}active=ticket;ticket.begin();};
  const join=(subscribe,isCurrent,onRetire)=>{
   let settled,stopped=false,confirmed=false,timer=null,pending=0,removing=0;const handles=new Set();const ready=new Promise(resolve=>settled=resolve);
   const valid=()=>{try{return !stopped&&isCurrent()===true;}catch{return false;}};
   const finish=()=>{if(active===ticket&&stopped&&pending===0&&removing===0&&!handles.size){active=null;pump();}};
   const remove=entry=>{if(!handles.delete(entry))return;removing++;try{const unsubscribe=entry.unsubscribe;const result=unsubscribe();if(!result||typeof result.then!=='function')throw Error('unsubscribe not attested');Promise.resolve(result).then(()=>{removing--;finish();},()=>{poisoned=true;removing--;finish();});}catch{poisoned=true;removing--;finish();}};
   const stop=()=>{if(stopped)return;stopped=true;clearTimeout(timer);settled(false);if(queued===ticket)queued=null;try{onRetire();}catch{}for(const entry of [...handles])remove(entry);finish();};
   const fail=err=>{if(!['unauthorized','invalid_format'].includes(err?.code))poisoned=true;pending--;stop();finish();};
   const ticket={valid,stop,begin(){if(!valid()){stop();return;}pending=types.length;for(const event_type of types){try{if(!valid()){pending--;stop();continue;}const ack=subscribe(()=>{if(!stopped)stop();},{type:'subscribe_events',event_type},{resubscribe:false,preCheck:valid});if(!ack||typeof ack.then!=='function')throw Error('subscribe ACK not attested');Promise.resolve(ack).then(fn=>{pending--;if(typeof fn!=='function'){poisoned=true;stop();finish();return;}const entry={unsubscribe:fn};handles.add(entry);if(stopped)remove(entry);else if(!valid())stop();else if(pending===0){confirmed=true;clearTimeout(timer);settled(true);}finish();},fail);}catch(err){fail(err);}}finish();}};
   timer=setTimeout(stop,2500);if(queued)queued.stop();queued=ticket;pump();
   return {ready,current:()=>{if(!valid()){stop();return false;}return confirmed&&!stopped;},stop};
  };
  return {join};
 }
 let borrowedAttempted=false,borrowedGeneration=0,borrowedPending=null;
 // Navigation-only witness for a deliberate settings detour. The actual
 // owning facade, selected ticket and every read/action scope still retire.
 let borrowedSettingsReturn=null;
 // Presentation preference only: an owning native view already confirmed
 // in this App document should not silently turn into the inventory view
 // after a failed explicit return. Never an authorization or retry marker.
 let borrowedNativeConfirmed=false,borrowedNativeGuardExpected=false;
 // A source retirement guard was observed in this exact App document.
 // Presentation-only: a missing/denied watch is not a switch to the cockpit.
 function expectBorrowedRetirementGuard(){
  if(borrowedNativeGuardExpected)return;
  borrowedNativeGuardExpected=true;pendingDirectOverview=null;
  if(zoneNavOverview)zoneNavOverview.href='#ps-native-zones';
  if(zoneNavStatus)zoneNavStatus.textContent='Habitus-Zonen werden beim Öffnen der Zonenübersicht geprüft.';
 }
 let directAppOverview=false,directInventoryGeneration=0,directOriginalOperation=null,pendingDirectOverview=null;
 function borrowedAppFrame(){
  try{return ingressNative&&window.parent!==window&&window.parent===window.top&&window.parent.location.origin===location.origin&&window.parent.location.pathname==='/'+borrowedSlug;}catch{return false;}
 }
 function retireBorrowedFacade(settingsReturn=null){
  borrowedSettingsReturn=settingsReturn;
  borrowedGeneration++;pendingDirectOverview=null;const pending=borrowedPending;borrowedPending=null;
  if(pending){pending.retire?.();if(nativeConnecting===pending.promise)nativeConnecting=null;}
  if(nativeFacade?.panelContract?.borrowedOriginalOnly!==true)return;
  nativeFacade.retireBorrowed();nativeFacade=null;nativePanel=null;clearNativeZoneSidebar();updateConnectionSettings();
 }
 function beginBorrowedHost(initialOptical=false){
  borrowedAttempted=true;const generation=++borrowedGeneration,attempt={generation,retire:null,promise:null,bornView:view,facade:null};borrowedPending=attempt;
  const active=()=>borrowedGeneration===generation&&borrowedReadRoutes.has(view)&&!nativeHost.hidden&&!appUtility&&(view===attempt.bornView||!!attempt.facade&&nativeFacade===attempt.facade);
  attempt.promise=borrowNativeHost(active,retire=>{attempt.retire=retire;if(!active())retire();},initialOptical).then(facade=>{attempt.facade=facade;return facade;});nativeConnecting=attempt.promise;
  // Only this exact owner clears pending bookkeeping; installed scope keeps
  // the generation until explicit departure, pagehide or connection loss.
  void attempt.promise.finally(()=>{if(borrowedPending===attempt)borrowedPending=null;});
 }
 function borrowedHost(observeRetirementGuard=false,prior=null,comparison=null){
  try{
   // An interrupted report may compare its pinned owner despite visibility
   // loss. This path never returns a host or observes the retirement watch.
   const compareOnly=comparison!==null;
   if(!ingressNative||window.parent===window||window.parent!==window.top||document.hidden&&!compareOnly)return null;
   const parent=window.parent,doc=document,source=window.frameElement,panel=source?.getRootNode()?.host;
   if(parent.location.origin!==location.origin||parent.location.pathname!=='/'+borrowedSlug||parent.document.hidden&&!compareOnly)return null;
   const root=parent.document.querySelector('home-assistant'),hass=root?.hass,conn=hass?.connection,socket=conn?.socket;
   const exact=d=>d?.component_name==='app'&&d.url_path===borrowedSlug&&d.config?.addon===borrowedSlug&&d.require_admin===true;
   // This is a denial for the actual native retirement transition, not a
   // requirement that ordinary App installations expose a native route.
   const retired=hass?.panels?.['pilotsuite-zone'],guardConfig=retired?.config,retiredCustom=guardConfig?._panel_custom;
   const retiredMarker=retired?.component_name==='custom'&&retired.url_path==='pilotsuite-zone'&&guardConfig?.pilotsuite_workspace_retired===true&&
      retiredCustom?.name==='ps-native-workspace-retired'&&retiredCustom.module_url==='/pilotsuite-single-action/workspace-retired-v1.js';
   if(source?.localName!=='iframe'||!source.isConnected||source.ownerDocument!==parent.document||source.contentDocument!==doc||source.contentWindow!==window||
      panel?.localName!=='ha-panel-app'||!panel.isConnected||panel.shadowRoot?.querySelector('iframe')!==source||
      !exact(panel.panel)||!Object.hasOwn(hass?.panels??{},borrowedSlug)||!exact(hass.panels[borrowedSlug])||
      !root?.isConnected||!root.shadowRoot||conn?.connected!==true||socket?.readyState!==1||typeof conn.sendMessagePromise!=='function'||
      hass.user?.is_admin!==true||typeof hass.user.id!=='string'||!/^[a-f0-9]{32}$/.test(hass.user.id)||
      !['2026.12.2','2026.12.3'].includes(hass.config?.version))return null;
   // Own raw watch flag presence is denial-only even for malformed or mixed
   // versions/descriptors. Only borrowing observes this presentation latch;
   // an ordinary direct cockpit keeps its existing stock-session checks.
   const basis={parent,doc,parentDoc:parent.document,source,panel,root,conn,socket,send:conn.sendMessagePromise,
    actor:hass.user.id,version:hass.config.version,origin:location.origin,path:location.pathname};
   if(compareOnly)return !retiredMarker&&Object.keys(basis).every(key=>basis[key]===comparison.suspendedReport?.[key]);
   if(observeRetirementGuard&&(!prior||Object.keys(prior).every(key=>basis[key]===prior[key]))&&
      (retiredMarker||guardConfig&&typeof guardConfig==='object'&&Object.hasOwn(guardConfig,'pilotsuite_workspace_retirement_watch')))expectBorrowedRetirementGuard();
   return retiredMarker?null:basis;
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
 function settingsReturnOwner(next){
  if(next!=='config')return null;
  if(view==='config'){
   const saved=borrowedSettingsReturn,owner=saved&&borrowedHost();
   return owner&&Object.keys(saved).every(key=>owner[key]===saved[key])?saved:null;
  }
  if(view!=='native-zones'||nativeFacade?.panelContract?.borrowedOriginalOnly!==true||
     nativeFacade.panelContract.mode!=='native'||nativeFacade.connection?.connected!==true)return null;
  const owner=borrowedHost();
  return owner&&nativeFacade.user?.id===owner.actor?Object.freeze(owner):null;
 }
 function enableDirectAppOverview(){
  directAppOverview=true;
  if(zoneNavOverview&&!borrowedNativeConfirmed&&!borrowedNativeGuardExpected)zoneNavOverview.href='#ps-cockpit';
  if(zoneNavStatus)zoneNavStatus.textContent=borrowedNativeConfirmed||borrowedNativeGuardExpected?'Habitus-Zonen werden beim Öffnen der Zonenübersicht geprüft.':'Direkter Home-Assistant-Bestand über diese App.';
  if(zoneNavList)zoneNavList.replaceChildren();
  if(zoneEditorMenuLink&&!appScopedEditor())zoneEditorMenuLink.href=borrowedNativeConfirmed||borrowedNativeGuardExpected?'#ps-native-zones':'#ps-cockpit';
 }
 // A failed borrow can switch the primary menu to the App inventory.
 // Restore that link only after a new, exact native owning facade has
 // actually been confirmed; an attempted/denied retry changes nothing.
 function restoreBorrowedNativeOverview(facade){
  if(!facade||facade!==nativeFacade||facade.panelContract?.borrowedOriginalOnly!==true||
     facade.panelContract.mode!=='native'||facade.panelContract.legacy!==false||
     M.nativeBuildDiagnosis(facade.panelContract.nativeStatus)!=='expected'||facade.connection?.connected!==true)return;
  borrowedNativeConfirmed=true;
  if(!directAppOverview)return;
  directAppOverview=false;
  if(zoneNavOverview)zoneNavOverview.href='#ps-native-zones';
  if(zoneNavStatus)zoneNavStatus.textContent='Habitus-Zonen werden beim Öffnen der Zonenübersicht geprüft.';
 }
 function directOverviewCurrent(ticket){
  return !borrowedNativeGuardExpected&&!!ticket&&ticket.serial===nativeOpenSerial&&ticket.generation===borrowedGeneration&&view==='native-zones'&&
   !nativeHost.hidden&&!document.hidden&&!appUtility&&!nativeFacade&&!nativeConnecting;
 }
 function passiveSelectionBusy(){
  // Only the existing selection read may postpone initial fallback. Never
  // bypass navigate/dirty or turn an unsaved edit into automatic navigation.
  return selectionBusy===true&&!busy&&!plan&&!zoneFormOpen&&!selectionDraft?.dirty&&!lightEditing&&!audioEditing&&!contextEditing;
 }
 // State belonging only to the passive configuration navigation helpers.
 let pendingConfigNavigation=null,settingsConfigLink=null;
 const configWaitMessage='Zonenbestand wird gelesen. Einstellungen werden danach geöffnet.';
 function cancelPendingConfigNavigation(){
  if(!pendingConfigNavigation)return;
  pendingConfigNavigation=null;
  if(notice.textContent===configWaitMessage)say('');
 }
 function passiveConfigRead(){
  // selectionBusy alone also describes native writes and local edits.
  return selectionReadActive===true&&passiveSelectionBusy()&&!zoneToggleBusy&&!zoneSaving&&
    !nativeFacade&&!nativeConnecting&&!nativeRecovery&&!nativeSession&&!borrowedPending;
 }
 function queueConfigNavigation(event,a,next,enter){
  if(event.isTrusted===true&&a===settingsConfigLink&&next==='config'&&view!==next&&!Object.hasOwn(nativeRoutes,view)&&passiveConfigRead()&&!appUtility){
   // Retain exactly one deliberate config-link action while the current
   // GET completes. No other navigation, write or draft guard is relaxed.
   const from=view,hash=location.hash,generation=contextGeneration,zone=selectionZone,focused=document.activeElement,
     serial=nativeOpenSerial,borrowed=borrowedGeneration;
   const current=()=>a===settingsConfigLink&&a.isConnected&&!a.hidden&&!sidebar.hidden&&sidebar.contains(a)&&a.hash==='#ps-config'&&
     view===from&&location.hash===hash&&contextGeneration===generation&&selectionZone===zone&&
     document.activeElement===focused&&!document.hidden&&!appUtility&&serial===nativeOpenSerial&&borrowed===borrowedGeneration&&
     !nativeFacade&&!nativeConnecting&&!nativeRecovery&&!nativeSession&&!borrowedPending;
   pendingConfigNavigation={current,enter};
   say(configWaitMessage);return true;
  }
  return false;
 }
 function resumePendingConfigNavigation(){
  const pending=pendingConfigNavigation;
  if(!pending)return;
  if(!pending.current()||(selectionBusy&&!passiveConfigRead())){
   cancelPendingConfigNavigation();return;
  }
  if(selectionBusy)return;
  cancelPendingConfigNavigation(); // consume once before navigate can render
  if(!selectionReadSucceeded){
   say('Zonenbestand konnte nicht vollständig gelesen werden. Bitte Einstellungen erneut öffnen.');
   return;
  }
  if(!dirty()&&!contextEditing&&!zoneToggleBusy&&!zoneSaving)pending.enter();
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
  if(borrowedNativeGuardExpected)return;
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
 // Stock shortcuts use only the already admitted current owning HA State.
 // No general service dispatcher or new token/transport is exposed.
 // One local, no-IO signal for already-admitted selected stock State.
 // Stock HA owns the only subscription. Consumers see no parent State map.
 function createBorrowedStateDelivery(current,sample){
  const listeners=new Set();let timer=null,last=null,stopped=false;
  const stopTimer=()=>{if(timer!==null){clearInterval(timer);timer=null;}last=null;};
  const remove=entry=>{if(!listeners.delete(entry))return;try{entry.onRetire();}catch{}if(!listeners.size)stopTimer();};
  const stop=()=>{if(stopped)return;stopped=true;stopTimer();for(const entry of [...listeners])remove(entry);};
  const tick=()=>{
   if(stopped)return;let next;
   try{if(!current()){stop();return;}next=sample();if(!(next instanceof Map)){stop();return;}}catch{stop();return;}
   const changed=!last||next.size!==last.size||[...next].some(([id,row])=>!last.has(id)||last.get(id)!==row);last=next;
   for(const entry of [...listeners]){
    if(!listeners.has(entry))continue;
    try{if(!current()){stop();return;}if(entry.isCurrent()!==true){remove(entry);continue;}entry.dirty=entry.dirty||changed;if((entry.dirty||entry.probe)&&entry.onChange()!==false)entry.dirty=false;}catch{remove(entry);}
   }
  };
  const join=(isCurrent,onChange,onRetire,probe=false)=>{
   try{if(stopped||!current()||typeof isCurrent!=='function'||typeof onChange!=='function'||typeof onRetire!=='function')return null;}catch{return null;}
   const entry={isCurrent,onChange,onRetire,dirty:true,probe:probe===true};listeners.add(entry);if(timer===null)timer=setInterval(tick,1000);
   return {stop:()=>remove(entry)};
  };
  return {join,stop};
 }
 function directStockRegistry(hass,entity){
  const row=Object.hasOwn(hass?.entities??{},entity)?hass.entities[entity]:null;
  return row&&row.entity_id===entity&&typeof row.platform==='string'&&row.platform&&!row.hidden&&!row.hidden_by&&!row.disabled&&!row.disabled_by&&!row.entity_category&&!['group','template','mqtt_template','switch_as_x','universal'].includes(row.platform)?row:null;
 }
 // A live display witness is stricter than a state name or an entity id.
 const mediaNoteRegistryMarker=row=>JSON.stringify([row.entity_id,row.id,row.registry_id,row.device_id,row.area_id,row.platform,row.disabled_by,row.hidden_by,row.disabled,row.hidden,row.entity_category,Array.isArray(row.labels)?[...row.labels].sort():null]);
 function directStockSample(hass,entity){
  const row=directStockRegistry(hass,entity),sample=Object.hasOwn(hass?.states??{},entity)?hass.states[entity]:null,a=sample?.attributes;
  if(!row||!sample||typeof sample!=='object'||Array.isArray(sample)||!Object.hasOwn(sample,'entity_id')||sample.entity_id!==entity||!Object.hasOwn(sample,'state')||!Object.hasOwn(sample,'attributes')||!a||typeof a!=='object'||Array.isArray(a)||('entity_id' in a)||['restored','assumed_state'].some(k=>k in a&&(!Object.hasOwn(a,k)||a[k]!==false)))return null;
  return {row,sample,a};
 }
 function directLightBasis(hass,entity){
  if(typeof entity!=='string'||!/^light[.][a-z0-9_]{1,128}$/.test(entity))return null;
  const p=directStockSample(hass,entity);if(!p||!['on','off'].includes(p.sample.state))return null;
  const modes=p.a.supported_color_modes,brightness=p.sample.state==='on'&&Object.hasOwn(p.a,'supported_color_modes')&&Array.isArray(modes)&&modes.every(mode=>typeof mode==='string')&&modes.some(mode=>['brightness','color_temp','hs','xy','rgb','rgbw','rgbww','white'].includes(mode))&&Number.isInteger(p.a.brightness)&&p.a.brightness>=0&&p.a.brightness<=255?p.a.brightness:null;
  return {sample:p.sample,row:p.row,key:JSON.stringify([p.row.platform,p.sample.state,brightness]),toggle:p.sample.state==='on'?'off':'on',brightness};
 }
 function directLightCommand(b,entity,kind,value){if(!b||b.sample.entity_id!==entity)return null;if((kind==='on'||kind==='off')&&b.toggle===kind&&value===undefined)return {service:'turn_'+kind,data:{entity_id:entity}};if(kind==='dim'&&b.brightness!==null&&Number.isInteger(value)&&value>=1&&value<=100)return {service:'turn_on',data:{entity_id:entity,brightness:Math.max(1,Math.round(value*255/100))}};return null;}
 // HA SwitchDeviceClass on both reviewed Core pins reports only ordinary
 // switch or outlet. Same explicit stock ToggleEntity command, no inferred
 // class or new authority; include the class in the stale-click witness.
 function directSwitchBasis(hass,entity){if(!/^switch[.][a-z0-9_]{1,128}$/.test(entity))return null;const p=directStockSample(hass,entity);if(!p||!['on','off'].includes(p.sample.state)||!Object.hasOwn(p.a,'device_class')||!['outlet','switch'].includes(p.a.device_class))return null;return {sample:p.sample,row:p.row,key:JSON.stringify([p.row.platform,p.sample.state,p.a.device_class]),toggle:p.sample.state==='on'?'off':'on'};}
 function directSwitchCommand(b,entity,kind,value){return b&&b.sample.entity_id===entity&&b.toggle===kind&&['on','off'].includes(kind)&&value===undefined?{service:'turn_'+kind,data:{entity_id:entity}}:null;}
 // HA FanEntityFeature TURN_ON=32 and TURN_OFF=16 on both supported pins.
 function directFanBasis(hass,entity){if(!/^fan[.][a-z0-9_]{1,128}$/.test(entity))return null;const p=directStockSample(hass,entity);if(!p||!['on','off'].includes(p.sample.state)||!Object.hasOwn(p.a,'supported_features'))return null;const mask=p.a.supported_features,toggle=p.sample.state==='on'?'off':'on';if(!Number.isSafeInteger(mask)||mask<0||mask>0x7fffffff||!(mask&(toggle==='on'?32:16)))return null;return {sample:p.sample,row:p.row,key:JSON.stringify([p.row.platform,p.sample.state,mask]),toggle};}
 function directClimateBasis(hass,entity){if(!/^climate[.][a-z0-9_]{1,128}$/.test(entity))return null;const p=directStockSample(hass,entity);if(!p||!['off','heat','cool','heat_cool','auto','dry','fan_only'].includes(p.sample.state))return null;const a=p.a,units=hass.config?.unit_system,unit=units&&typeof units==='object'&&!Array.isArray(units)&&Object.hasOwn(units,'temperature')?units.temperature:null,mask=a.supported_features,min=a.min_temp,max=a.max_temp,value=a.temperature;if(!['°C','°F'].includes(unit)||!Number.isSafeInteger(mask)||mask<0||mask>0x7fffffff||!(mask&1)||(mask&2)||![min,max,value].every(Number.isFinite)||min<(unit==='°C'?-273.15:-459.67)||min>=max||value<min||value>max)return null;const step=Object.hasOwn(a,'target_temp_step')?a.target_temp_step:unit==='°F'?1:.5;if(!Number.isFinite(step)||step<=0||step>max-min)return null;return {sample:p.sample,row:p.row,key:JSON.stringify([p.row.platform,p.sample.state,mask,unit,min,max,value,step]),min,max,value,unit,step};}
 function directClimateCommand(b,entity,kind,value){if(!b||b.sample.entity_id!==entity||!['plus','minus'].includes(kind)||value!==undefined)return null;const requested=Number(Math.min(b.max,Math.max(b.min,b.value+(kind==='plus'?1:-1)*b.step)).toFixed(12));return requested!==b.value?{service:'set_temperature',data:{entity_id:entity,temperature:requested}}:null;}
 function directAndroidMediaRow(hass,entity,row){if(!['androidtv','androidtv_remote'].includes(row.platform))return null;for(const id of Object.keys(hass.entities??{})){if(id===entity||!id.startsWith('media_player.')||hass.entities[id]?.entity_id!==id||!Object.hasOwn(hass.states??{},id))continue;const members=hass.states[id]?.attributes?.group_members;if(Array.isArray(members)&&members.includes(entity))return null;}return row;}
 function directSonosSingleton(hass,entity,row,a){
  if(row.platform!=='sonos')return true;
  if(!Object.hasOwn(a,'group_members')||!Array.isArray(a.group_members)||a.group_members.length!==1||a.group_members[0]!==entity)return false;
  for(const id of Object.keys(hass.entities??{})){if(id===entity||!id.startsWith('media_player.')||hass.entities[id]?.entity_id!==id||hass.entities[id]?.platform!=='sonos'||!Object.hasOwn(hass.states??{},id))continue;const peer=hass.states[id],members=peer?.attributes?.group_members;if(peer?.entity_id===id&&Array.isArray(members)&&members.includes(entity))return false;}return true;
 }
 // Same stock entity-specific image path as the existing media detail.
 // Only the already-admitted owning card may mount this browser URL; no
 // arbitrary proxy, auth token transfer, logging or provider request.
 function owningMediaArtwork(entity,picture){
  if(typeof entity!=='string'||!/^media_player\.[a-z0-9_]{1,248}$/.test(entity)||typeof picture!=='string'||picture.length>1800||!/^[^#\\\s]+$/.test(picture))return null;
  if(picture.split('?')[0]!=='/api/media_player_proxy/'+entity)return null;
  const url=new URL(picture,'https://home-assistant.invalid'),seen=new Set();
  for(const [key,value] of url.searchParams){if(seen.has(key)||!['token','cache'].includes(key)||!/^[a-zA-Z0-9_.-]{1,512}$/.test(value))return null;seen.add(key);}
  return url.pathname+url.search;
 }
 function directMediaBasis(hass,entity){
  if(typeof entity!=='string'||!/^media_player[.][a-z0-9_]{1,248}$/.test(entity))return null;const p=directStockSample(hass,entity);if(!p)return null;const {sample,row,a}=p,mask=a.supported_features;
  if(!['playing','paused','idle','buffering','on'].includes(sample.state)||!Number.isSafeInteger(mask)||mask<0||mask>0x7fffffff||('group_members' in a&&(!Object.hasOwn(a,'group_members')||a.group_members!=null&&(!Array.isArray(a.group_members)||a.group_members.length!==1||a.group_members[0]!==entity))))return null;
  const standalone=directSonosSingleton(hass,entity,row,a),directional=(mask&(4096|1024))!==0?directAndroidMediaRow(hass,entity,row):null,stopRow=sample.state==='playing'&&(mask&4096)!==0&&directional?.platform==='androidtv'?directional:null,stepRow=(mask&1024)!==0?directional:null;
  let sourceChoices=null,source=null,sourceKey=null;
  if(standalone&&(mask&2048)!==0){const reported=Object.getOwnPropertyDescriptor(a,'source'),list=Object.getOwnPropertyDescriptor(a,'source_list');if(reported&&Object.hasOwn(reported,'value')&&typeof reported.value==='string'&&reported.value.trim()&&reported.value.length<=120&&!/[\x00-\x1f\x7f]/.test(reported.value)&&list&&Object.hasOwn(list,'value')&&Array.isArray(list.value)&&list.value.length>=1&&list.value.length<=64&&Reflect.ownKeys(list.value).length===list.value.length+1){const choices=[];let valid=true;for(let i=0;i<list.value.length;i++){const item=Object.getOwnPropertyDescriptor(list.value,String(i));if(!item||!Object.hasOwn(item,'value')||item.enumerable!==true||typeof item.value!=='string'||!item.value.trim()||item.value.length>120||/[\x00-\x1f\x7f]/.test(item.value)||choices.includes(item.value)){valid=false;break;}choices.push(item.value);}if(valid&&choices.includes(reported.value)){source=reported.value;sourceChoices=Object.freeze(choices);sourceKey=JSON.stringify([row.platform,source,choices]);}}}
  const playback=standalone?(sample.state==='playing'&&(mask&1)!==0?'pause':['paused','idle','on'].includes(sample.state)&&(mask&16384)!==0?'play':null):null,volume=(mask&4)!==0&&Object.hasOwn(a,'volume_level')&&Number.isFinite(a.volume_level)&&a.volume_level>=0&&a.volume_level<=1?a.volume_level:null;
  return {sample,row,key:JSON.stringify([row.platform,sample.state,mask,a.group_members==null?null:entity,playback,volume]),playback,volume,stopRow,stepRow,source,sourceChoices,sourceKey};
 }
 function directMediaCommand(b,entity,kind,value){if(!b||b.sample.entity_id!==entity)return null;if((kind==='pause'||kind==='play')&&b.playback===kind&&value===undefined)return {service:kind==='pause'?'media_pause':'media_play',data:{entity_id:entity}};if(kind==='stop'&&b.stopRow&&value===undefined)return {service:'media_stop',data:{entity_id:entity}};if((kind==='volume_up'||kind==='volume_down')&&b.stepRow&&value===undefined)return {service:kind,data:{entity_id:entity}};if(kind==='volume'&&b.volume!==null&&Number.isInteger(value)&&value>=0&&value<=100)return {service:'volume_set',data:{entity_id:entity,volume_level:value/100}};if(kind==='source'&&b.sourceChoices&&typeof value==='string'&&value!==b.source&&b.sourceChoices.includes(value))return {service:'select_source',data:{entity_id:entity,source:value}};return null;}
 // Only the existing native vacuum command (not generic HA service access).
 const vacuumFeatures=Object.freeze({start:8192,pause:4,return_to_base:16});
 function directVacuumProof(row,anchor){const own=(o,k)=>{const d=o&&typeof o==='object'&&Object.getOwnPropertyDescriptor(o,k);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;};const entity=own(row,'entity'),revision=own(row,'revision'),actions=own(row,'actions');if(typeof entity!=='string'||!/^vacuum[.][a-z0-9_]{1,128}$/.test(entity)||typeof revision!=='string'||!/^[a-f0-9]{64}$/.test(revision)||!Array.isArray(actions)||actions.length<1||actions.length>3||Reflect.ownKeys(actions).length!==actions.length+1)return null;const admitted=[];for(let i=0;i<actions.length;i++){const action=own(actions,String(i));if(typeof action!=='string'||!Object.hasOwn(vacuumFeatures,action)||admitted.includes(action))return null;admitted.push(action);}return Object.freeze({anchor,entity,revision,actions:Object.freeze(admitted)});}
 function directVacuumBasis(hass,entity,proof){if(!proof||proof.entity!==entity)return null;const p=directStockSample(hass,entity);if(!p||!Object.hasOwn(p.a,'supported_features'))return null;const state=p.sample.state,mask=p.a.supported_features;if(!['docked','idle','cleaning','paused','returning','error'].includes(state)||!Number.isSafeInteger(mask)||mask<0||mask>0x7fffffff)return null;const actions=proof.actions.filter(action=>(mask&vacuumFeatures[action])!==0&&(action==='start'?['docked','idle','paused'].includes(state):action==='pause'?state==='cleaning':['idle','cleaning','paused','error'].includes(state)));return actions.length?{sample:p.sample,row:p.row,key:JSON.stringify([p.row.platform,state,mask,proof.revision,actions]),actions,proof}:null;}
 function directVacuumCommand(basis,entity,kind,value){if(!basis||basis.sample.entity_id!==entity||value!==undefined||!basis.actions.includes(kind))return null;return {native:{type:'pilotsuite_single_action/vacuum',anchor:basis.proof.anchor,entity,revision:basis.proof.revision,action:kind,expected_state:basis.sample.state}};}
 // Existing dashboard scene activation is a distinct typed native endpoint.
 // Ordinary/dry/mixed scene preview and proof are never substituted.
 function directDashboardSceneProof(row,anchor){const fields=['entity','name','revision','from_dashboard','view'],own=(o,k)=>{const d=o&&typeof o==='object'&&Object.getOwnPropertyDescriptor(o,k);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;};if(!row||typeof row!=='object'||Array.isArray(row)||Reflect.ownKeys(row).length!==fields.length||fields.some(k=>!Object.hasOwn(row,k)))return null;const entity=own(row,'entity'),name=own(row,'name'),revision=own(row,'revision'),view=own(row,'view');if(own(row,'from_dashboard')!==true||typeof entity!=='string'||!/^scene[.][a-z0-9_]{1,128}$/.test(entity)||typeof name!=='string'||!name.trim()||name.length>160||typeof revision!=='string'||!/^[a-f0-9]{64}$/.test(revision)||typeof view!=='string'||!/^[a-z0-9][a-z0-9_-]{0,95}$/.test(view))return null;return Object.freeze({anchor,entity,revision,view});}
 function directDashboardSceneBasis(hass,entity,proof){if(!proof||proof.entity!==entity)return null;const row=directStockRegistry(hass,entity),sample=Object.hasOwn(hass?.states??{},entity)?hass.states[entity]:null,a=sample?.attributes;if(!row||!sample||typeof sample!=='object'||Array.isArray(sample)||!['entity_id','state','attributes'].every(k=>Object.hasOwn(sample,k))||sample.entity_id!==entity||typeof sample.state!=='string'||!sample.state.trim()||sample.state.length>160||sample.state==='unavailable'||!a||typeof a!=='object'||Array.isArray(a)||['restored','assumed_state'].some(k=>k in a&&(!Object.hasOwn(a,k)||a[k]!==false)))return null;return {sample,row,key:JSON.stringify([row.platform,sample.state,proof.revision,proof.view]),proof};}
 function directDashboardSceneCommand(basis,entity,kind,value){if(!basis||basis.sample.entity_id!==entity||kind!=='start'||value!==undefined)return null;return {native:{type:'pilotsuite_single_action/scene_existing',anchor:basis.proof.anchor,entity,revision:basis.proof.revision,view:basis.proof.view,execute:true}};}
 // One physical service flight survives local timeout/retirement. Each
 // immutable sample fences only its exact command family, not unrelated media.
 let owningStockPhysicalFlight=null;
 const owningStockSentSamples=new WeakMap();
 function owningStockShortcuts(entity,name,born,scopeCurrent,domain,joinDelivery,nativeProof=null,revalidateWorkspace=null,onMediaState=null){
  if(!['light','switch','climate','media_player','fan','vacuum','scene'].includes(domain)||typeof entity!=='string'||!entity.startsWith(domain+'.'))return null;
  const typed=domain==='vacuum'||domain==='scene';
  const read=()=>domain==='media_player'?directMediaBasis(born.root.hass,entity):domain==='light'?directLightBasis(born.root.hass,entity):domain==='switch'?directSwitchBasis(born.root.hass,entity):domain==='fan'?directFanBasis(born.root.hass,entity):domain==='vacuum'?directVacuumBasis(born.root.hass,entity,nativeProof):domain==='scene'?directDashboardSceneBasis(born.root.hass,entity,nativeProof):directClimateBasis(born.root.hass,entity);
  const command=(basis,kind,value)=>domain==='media_player'?directMediaCommand(basis,entity,kind,value):domain==='light'?directLightCommand(basis,entity,kind,value):['switch','fan'].includes(domain)?directSwitchCommand(basis,entity,kind,value):domain==='vacuum'?directVacuumCommand(basis,entity,kind,value):domain==='scene'?directDashboardSceneCommand(basis,entity,kind,value):directClimateCommand(basis,entity,kind,value);
  const same=(a,b,kind)=>{if(!a||!b||a.sample!==b.sample||a.row!==b.row||a.key!==b.key)return false;if(domain!=='media_player')return true;if(kind==='source')return a.sourceKey===b.sourceKey;if(kind==='stop')return a.stopRow===b.stopRow;if(kind==='volume_up'||kind==='volume_down')return a.stepRow===b.stepRow;return true;};
  const initial=read();if(!scopeCurrent()||typeof (typed?born.send:born.root.hass.callService)!=='function'||!initial||domain==='media_player'&&!initial.playback&&!initial.stopRow&&!initial.stepRow&&initial.volume===null&&!initial.sourceChoices)return null;
  const host=E('div','','ps-direct-media-controls'),controls=E('div'),status=E('p','','ps-muted');status.setAttribute('role','status');status.hidden=true;host.append(controls,status);
  const artworkPane=domain==='media_player'?E('div','','ps-owning-media-artwork'):null;
  if(artworkPane){artworkPane.setAttribute('data-ps-owning-media-presentation','');artworkPane.hidden=true;host.append(artworkPane);}
  host.setAttribute('role','group');host.setAttribute('aria-label',({light:'Lichtsteuerung',switch:'Schaltersteuerung',climate:'Temperatursteuerung',media_player:'Mediensteuerung',fan:'Lüftungssteuerung',vacuum:'Reinigungssteuerung',scene:'Szenensteuerung'})[domain]+': '+name);
  const scope=()=>{const next=borrowedHost();return !controlsRetired&&scopeCurrent()&&host.isConnected&&host.getClientRects().length>0&&!!next&&Object.keys(born).every(k=>next[k]===born[k]);};
  let nodes=[],rendered=null,controlsRetired=false,artwork=null,artworkKey=null;
  let climateControls=null,lightToggle=null,lightRange=null,lightRangeInvalid=false,stableGesture=null;
  const clearArtwork=()=>{if(artwork)artwork.onerror=null;artwork=null;artworkKey=null;if(artworkPane){artworkPane.replaceChildren();artworkPane.hidden=true;}};
  const syncArtwork=b=>{
   if(!artworkPane)return;
   if(!scope()||!b||!['playing','paused','buffering'].includes(b.sample.state)){if(!artworkPane.hidden)clearArtwork();return;}
   const attrs=b.sample.attributes,own=key=>{const d=Object.getOwnPropertyDescriptor(attrs,key);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;};
   const text=key=>{const value=own(key);return typeof value==='string'&&value.length<=160&&!/[\x00-\x1f\x7f]/.test(value)?value.trim():'';};
   const picture=owningMediaArtwork(entity,own('entity_picture')),key=picture?JSON.stringify([picture,text('media_title'),text('source')]):'missing';
   if(artworkKey===key)return;
   clearArtwork();artworkKey=key;artworkPane.hidden=false;
   const missing=()=>artworkPane.replaceChildren(E('span','Albumcover nicht verfügbar','ps-owning-media-artwork-missing'));
   if(!picture){missing();return;}
   const image=E('img');image.alt='Albumcover';image.referrerPolicy='no-referrer';image.loading='lazy';image.width=108;image.height=108;
   image.onerror=()=>{if(artwork!==image||artworkKey!==key)return;if(!scope()){clearArtwork();return;}image.onerror=null;artwork=null;missing();};
   artwork=image;artworkPane.append(image);if(!scope()){clearArtwork();return;}const url=new URL(picture,born.origin);if(url.origin!==born.origin){clearArtwork();return;}image.src=url.href;
  };
  const report=text=>{if(status.isConnected){status.textContent=text;status.hidden=!text;}};
  const stableNode=node=>climateControls?nodes.includes(node):node===lightToggle;
  function stablePending(pending){
   if(!climateControls&&!lightToggle)return;for(const node of nodes)if(stableNode(node)){if(pending)node.setAttribute('aria-disabled','true');else node.removeAttribute('aria-disabled');}
  }
  const observeStableGesture=b=>{if(stableGesture&&!same(b,stableGesture.basis,stableGesture.kind))stableGesture={...stableGesture,basis:null};};
  function stableButton(caption,kindFor,label){
   const node=B(caption,()=>{const press=stableGesture?.node===node?stableGesture:{basis:rendered,kind:kindFor(rendered)};stableGesture=null;void submit(press.kind,undefined,press.basis,node);});node.setAttribute('aria-label',label+': '+name);
   // Focus alone is not activation. Bind the real held press to its exact
   // displayed sample AND direction; do not turn an old on click into off.
   const capture=()=>{stableGesture={node,kind:kindFor(rendered),basis:node.disabled||directOriginalOperation||owningStockPhysicalFlight?null:rendered};};
   node.addEventListener('pointerdown',event=>{if(event.button===0&&event.isPrimary!==false)capture();});
   node.addEventListener('keydown',event=>{if(!['Enter',' '].includes(event.key))return;if(event.repeat){event.preventDefault();return;}capture();});
   const cancel=()=>{if(stableGesture?.node===node)stableGesture={...stableGesture,basis:null};};node.addEventListener('pointercancel',cancel);node.addEventListener('blur',cancel);
   return node;
  }
  function drawClimate(b){
   observeStableGesture(b);rendered=b;
   if(!climateControls){
    const minus=stableButton('−',()=> 'minus','Solltemperatur senken'),target=E('span'),plus=stableButton('+',()=> 'plus','Solltemperatur erhöhen');
    climateControls={minus,target,plus};nodes=[minus,plus];controls.append(minus,target,plus);
   }
   const {minus,target,plus}=climateControls;stablePending(false);
   const text=b?'Soll '+String(b.value).replace('.',',')+' '+b.unit:'Sollwert nicht verfügbar';if(target.textContent!==text)target.textContent=text;
   minus.disabled=!command(b,'minus');plus.disabled=!command(b,'plus');
  }
  const percent=(caption,min,value,kind)=>{const label=E('label',caption+' '),slider=E('input'),out=E('span');slider.type='range';slider.min=String(min);slider.max='100';slider.step='1';slider.value=String(value);slider.setAttribute('aria-label',caption+': '+name);const show=()=>{const v=slider.valueAsNumber;if(Number.isInteger(v)&&v>=min&&v<=100){out.textContent=v+' %';slider.setAttribute('aria-valuetext',v+' %');}};show();slider.addEventListener('input',show);slider.addEventListener('change',()=>{show();void submit(kind,slider.valueAsNumber,domain==='light'&&kind==='dim'&&lightRangeInvalid?null:rendered,slider);});label.append(slider,out);nodes.push(slider);controls.append(label);return label;};
  function drawLight(b){
   observeStableGesture(b);rendered=b;
   if(!lightToggle){lightToggle=stableButton('',sample=>sample?.toggle,'Licht');controls.append(lightToggle);}
   stablePending(false);if(lightRange){for(const node of nodes)if(node!==lightToggle)node.disabled=true;lightRange.remove();}lightRange=null;lightRangeInvalid=false;nodes=[lightToggle];
   const caption=b?(b.toggle==='on'?'Einschalten':'Ausschalten'):'Lichtzustand nicht verfügbar';if(lightToggle.textContent!==caption)lightToggle.textContent=caption;
   lightToggle.setAttribute('aria-label',(b?'Licht '+(b.toggle==='on'?'einschalten':'ausschalten'):caption)+': '+name);lightToggle.disabled=!b||!command(b,b.toggle);
   if(b&&b.brightness!==null)lightRange=percent('Helligkeit',1,Math.max(1,Math.round(b.brightness*100/255)),'dim');
  }
  function draw(){
   const b=read();if(domain==='climate'){drawClimate(b);return;}if(domain==='light'){drawLight(b);return;}
   controls.replaceChildren();nodes=[];rendered=b;if(!b)return;
   const button=(caption,kind,label=caption)=>{const node=B(caption,()=>void submit(kind,undefined,rendered,node));node.setAttribute('aria-label',label+': '+name);node.disabled=!command(b,kind);nodes.push(node);controls.append(node);return node;};
   if(['switch','fan'].includes(domain)){button(b.toggle==='on'?'Einschalten':'Ausschalten',b.toggle,({switch:'Schalter ',fan:'Lüftung '})[domain]+(b.toggle==='on'?'einschalten':'ausschalten'));}
   else if(domain==='scene')button('Szene starten','start');
   else if(domain==='vacuum'){const captions={start:'Reinigung starten',pause:'Pausieren',return_to_base:'Zur Ladestation'};for(const action of b.actions)button(captions[action],action);}
   else{if(b.playback)button(b.playback==='pause'?'Pause':'Wiedergabe',b.playback);if(b.stopRow)button('Stoppen (HA-Funktion)','stop');if(b.volume!==null)percent('Lautstärke',0,Math.round(b.volume*100),'volume');if(b.stepRow){button('Leiser','volume_down');button('Lauter','volume_up');}if(b.sourceChoices){const label=E('label','Quelle '),select=E('select');select.setAttribute('aria-label','Quelle: '+name);for(const source of b.sourceChoices){const option=E('option',source);option.value=source;select.append(option);}select.value=b.source;select.disabled=b.sourceChoices.length<2;select.addEventListener('change',()=>void submit('source',select.value,rendered,select));label.append(select);nodes.push(select);controls.append(label);}}
  }
  const sameDisplay=(a,b)=>!a&&!b||!!a&&!!b&&a.row===b.row&&a.key===b.key&&(domain!=='media_player'||a.sourceKey===b.sourceKey&&a.stopRow===b.stopRow&&a.stepRow===b.stepRow);
  function refreshControls(){
   if(!scope())return true;
   // The existing selected delivery owns artwork as well as direct controls.
   // Passive artwork never rebuilds controls or waits on an unrelated gesture.
   const media=domain==='media_player'?read():null;if(domain==='media_player'){syncArtwork(media);if(typeof onMediaState==='function')try{onMediaState(true);}catch{}}
   const stable=domain==='climate'||domain==='light'?read():null;if(domain==='climate'||domain==='light')observeStableGesture(stable);
   const focused=controls.getRootNode?.()?.activeElement??document.activeElement;
   const focusedRange=domain==='light'&&lightRange&&focused&&controls.contains(focused)&&focused!==lightToggle;
   // A valid range may retain its local focused edit, but an observed changed
   // exact sample cannot be rebound even if the old State later reappears.
   if(focusedRange&&!same(stable,rendered,'dim'))lightRangeInvalid=true;
   if(directOriginalOperation||owningStockPhysicalFlight)return false;
   if(domain==='climate'){if(sameDisplay(rendered,stable))rendered=stable;else drawClimate(stable);return true;}
   if(domain==='light'){
    // Preserve the existing valid range edit; unavailable/withdrawn dim
    // capability is not an edit and must retire the old slider immediately.
    if(focusedRange&&stable&&stable.brightness!==null)return false;
    if(lightRangeInvalid||!sameDisplay(rendered,stable))drawLight(stable);else rendered=stable;return true;
   }
   if(focused&&controls.contains(focused))return false;
   const next=domain==='media_player'?media:read();if(sameDisplay(rendered,next)){rendered=next;return true;}draw();return true;
  }
  function retireControls(){if(controlsRetired)return;controlsRetired=true;clearArtwork();if(climateControls||lightToggle){stableGesture=null;rendered=null;stablePending(false);if(climateControls)climateControls.target.textContent='Sollwert nicht mehr bestätigt';else{lightToggle.textContent='Lichtzustand nicht mehr bestätigt';lightToggle.setAttribute('aria-label',lightToggle.textContent+': '+name);}}if(domain==='media_player'&&typeof onMediaState==='function')try{onMediaState(false);}catch{}const operation=directOriginalOperation;if(operation&&nodes.includes(operation.button))retireDirectOriginal(operation);for(const node of nodes)node.disabled=true;if(lightRange){lightRange.remove();lightRange=null;}}
  async function submit(kind,value,displayed,origin){
   if(!origin||!nodes.includes(origin)||!origin.isConnected||origin.disabled||directOriginalOperation||owningStockPhysicalFlight||!scope())return;
   const basis=read(),request=command(basis,kind,value),callService=typed?born.send:born.root.hass.callService;
   if(!same(basis,displayed,kind)||!request||typeof callService!=='function'){draw();report('Gerätezustand geändert. Bitte erneut prüfen.');return;}
   const family=domain==='media_player'?(kind==='pause'||kind==='play'?'playback':kind==='volume_up'||kind==='volume_down'?'step':kind):domain;
   if(owningStockSentSamples.get(basis.sample)?.has(family)){report('Noch kein neuer Gerätezustand. Kein weiterer Befehl gesendet.');return;}
   const controller=new AbortController(),operation={origin,button:origin,controller};directOriginalOperation=operation;const pendingNodes=nodes.slice();stablePending(true);for(const n of pendingNodes)if(!stableNode(n))n.disabled=true;
   const current=()=>directOriginalOperation===operation&&!controller.signal.aborted&&scope()&&(typed?born.conn.sendMessagePromise===callService:born.root.hass.callService===callService);
   const before=()=>current()&&same(read(),basis,kind);
   const retire=()=>retireDirectOriginal(operation),visibility=()=>{if(!current())retire();};
   const timer=setTimeout(()=>controller.abort(),7000);born.conn.addEventListener('disconnected',retire);born.conn.addEventListener('ready',retire);document.addEventListener('visibilitychange',visibility);born.parentDoc.addEventListener('visibilitychange',visibility);born.parent.addEventListener('pagehide',retire);window.addEventListener('pagehide',retire);
   operation.cleanup=()=>{clearTimeout(timer);born.conn.removeEventListener('disconnected',retire);born.conn.removeEventListener('ready',retire);document.removeEventListener('visibilitychange',visibility);born.parentDoc.removeEventListener('visibilitychange',visibility);born.parent.removeEventListener('pagehide',retire);window.removeEventListener('pagehide',retire);};
   let sent=false;
   try{
    const send=request=>{if(!before()||request?.type!=='auth/current_user'||Object.keys(request).length!==1)throw Error('Sitzung nicht bestätigt');return Reflect.apply(born.send,born.conn,[request]);};
    report('Home-Assistant-Befehl wird geprüft …');
    if(!await attestOwningActor(born,before,send,controller.signal)||!before())throw Error('Sitzung nicht bestätigt');
    // Stock call_service is not governed by the PilotSuite backend. A config-entry
    // workspace requires its existing narrow native liveness read immediately
    // before deliberate untyped stock dispatch, even if marker replacement failed.
    if(!typed&&revalidateWorkspace&&(!await revalidateWorkspace(before,controller.signal)||!before()))throw Error('PilotSuite-Zonenfreigabe nicht bestätigt');
    const stopped=new Promise((_,reject)=>controller.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
    const flight={};owningStockPhysicalFlight=flight;let sentFamilies=owningStockSentSamples.get(basis.sample);if(!sentFamilies){sentFamilies=new Set();owningStockSentSamples.set(basis.sample,sentFamilies);}sentFamilies.add(family);sent=true;
    const release=()=>{if(owningStockPhysicalFlight===flight)owningStockPhysicalFlight=null;};
    let physical;try{physical=Promise.resolve(Reflect.apply(callService,typed?born.conn:born.root.hass,typed?[request.native]:[domain,request.service,request.data]));}
    catch(error){release();throw error;}
    void physical.then(release,release);
    const receipt=await Promise.race([physical,stopped]);
    if(typed&&receipt?.status!=='submitted')throw Error('Auftrag nicht bestätigt');
    if(current())report('Befehl an Home Assistant gesendet.');
   }catch{if(current())report(sent?'Auftrag unklar. Kein Befehl wiederholt.':'Gerätezustand oder Sitzung nicht bestätigt. Kein Auftrag gesendet.');}
   finally{const live=current();retire();if(live&&scope())draw();else{stablePending(false);for(const node of pendingNodes)if(node.isConnected)node.disabled=true;}}
  }
  draw();const delivery=joinDelivery?.(scope,refreshControls,retireControls);if(!delivery){retireControls();return null;}return host;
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
 function projectBorrowedRecorderRows(rows,unit,start,end){
  const out=[],own=(value,key)=>{const d=Object.getOwnPropertyDescriptor(value??{},key);return d?.enumerable&&Object.hasOwn(d,'value')?d.value:undefined;};
  if(!Array.isArray(rows)||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return out;
  for(let i=0;i<rows.length;i++){
   const row=own(rows,String(i));if(!row||typeof row!=='object'||Array.isArray(row))continue;
   const lu=own(row,'lu');if(!Number.isFinite(lu)||lu<start||lu>end)continue;
   const gap=()=>out.push({lu,s:'unknown',a:{}}),state=own(row,'s'),attrs=own(row,'a');
   if(typeof state!=='string'||state.length>96||!attrs||typeof attrs!=='object'||Array.isArray(attrs)){gap();continue;}
   if(['restored','assumed_state'].some(k=>k in attrs&&(!Object.hasOwn(attrs,k)||own(attrs,k)!==false))){gap();continue;}
   const observedUnit=own(attrs,'unit_of_measurement'),kind=own(attrs,'device_class');
   if(['unit_of_measurement','device_class'].some(k=>k in attrs&&!(Object.getOwnPropertyDescriptor(attrs,k)?.enumerable&&Object.hasOwn(Object.getOwnPropertyDescriptor(attrs,k),'value')))||'device_class' in attrs&&!(kind===null||kind===''||typeof kind==='string'&&/^[a-z0-9_]{1,64}$/.test(kind))){gap();continue;}
   const a={};
   if(unit===null){
    if(Object.hasOwn(attrs,'unit_of_measurement')&&observedUnit!==null||!['motion','occupancy','presence'].includes(kind)){gap();continue;}
    a.device_class=kind;if(Object.hasOwn(attrs,'unit_of_measurement'))a.unit_of_measurement=null;
    if(!['on','off','unknown','unavailable'].includes(state)){gap();continue;}
   }else{
    if(observedUnit!==unit||!Object.hasOwn(attrs,'unit_of_measurement')){gap();continue;}
    a.unit_of_measurement=unit;if(kind!==undefined)a.device_class=kind;
    if(!['unknown','unavailable'].includes(state)&&(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(state.trim())||!Number.isFinite(Number(state)))){gap();continue;}
   }
   for(const flag of ['restored','assumed_state'])if(Object.hasOwn(attrs,flag))a[flag]=false;
   out.push({lu,s:state,a});
  }
  return out;
 }
 function borrowedReportReceipt(admission,basis,active,joinState){
  const data=admission?.data,report=data?.sensor_report_times,registry=admission?.registry;
  if(!active()||!registry||typeof registry!=='object'||Array.isArray(registry)||basis.root.hass.entities!==registry||
     report?.schema!=='pilotsuite/zone-sensor-report-times/1'||report.anchor!==admission.anchor||report.truncated!==false||
     report.coverage!=='complete_authorized_roster'||!Array.isArray(report.items)||report.items.length>512||
     data.visual_id!=='registry:'+report.owner_registry_id||!Array.isArray(data.label_membership?.items)||data.label_membership.truncated!==false)return null;
  const tags=new Map();for(const m of data.label_membership.items){if(typeof m?.entity!=='string')return null;if(tags.has(m.entity)){tags.set(m.entity,null);continue;}tags.set(m.entity,m);}
  const rows=new Map(),climates=new Map();let tag=null,closed=false,taken=false,stateTaken=false,stateHandle=null,mounted=null;
  const valid=()=>!closed&&active()&&basis.root.hass.entities===registry;
  const stock=(entity,id,label,owner=false,strictLabel=false)=>{
    if(!valid()||!Object.hasOwn(registry,entity))return null;
    const r=registry[entity];if(!r||typeof r!=='object'||Array.isArray(r)||r.entity_id!==entity||r.disabled_by||r.hidden_by||r.disabled===true||r.hidden===true||
        id!==null&&['id','registry_id'].some(k=>Object.hasOwn(r,k)&&r[k]!==id)||
        Array.isArray(r.labels)&&(!r.labels.includes(label)||owner&&!r.labels.includes('habitus_zone'))||strictLabel&&!Array.isArray(r.labels))return null;
    return {row:r,marker:JSON.stringify([r.entity_id,r.id,r.registry_id,r.device_id,r.area_id,r.platform,r.disabled_by,r.hidden_by,r.disabled,r.hidden,Array.isArray(r.labels)?[...r.labels].sort():null])};
  };
  const membership=(entity,direct=false)=>{const m=tags.get(entity);return m&&(direct?m.relation==='assignment':['assignment','shared_assignment'].includes(m.relation))&&Array.isArray(m.label_ids)&&m.label_ids.length===1&&typeof m.label_ids[0]==='string'&&m.label_ids[0]&&m.label_ids[0]!=='habitus_zone'?m.label_ids[0]:null;};
  if(typeof report.owner_registry_id!=='string'||!/^[a-f0-9]{32}$/.test(report.owner_registry_id))return null;
  for(const p of report.items){
    const entity=p?.entity,id=p?.registry_id,member=membership(entity);
    if(typeof entity!=='string'||!/^(sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(entity)||entity===admission.anchor||!admission.allowed.has(entity)||rows.has(entity)||typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)||!member||tag!==null&&tag!==member)return null;
    tag=member;const witness=stock(entity,id,tag);if(!witness)return null;rows.set(entity,{id,tag,witness});
  }
  if(!tag)return null;
  const own=stock(admission.anchor,report.owner_registry_id,tag,true);if(!own)return null;
  rows.set(admission.anchor,{id:report.owner_registry_id,tag,witness:own});
  const window=data.window_climate_observation;
  if(window?.schema==='pilotsuite/window-climate-observation/1'&&window.anchor===admission.anchor&&Array.isArray(window.climate)&&window.climate.length<=32&&Array.isArray(data.thermostats)){
    for(const c of window.climate){const entity=c?.entity;if(typeof entity!=='string'||!/^climate\.[a-z0-9_]{1,128}$/.test(entity)||climates.has(entity)||!admission.allowed.has(entity)||membership(entity,true)!==tag||data.thermostats.filter(r=>r?.entity===entity).length!==1){climates.clear();break;}const witness=stock(entity,null,tag,false,true);if(!witness){climates.clear();break;}climates.set(entity,{witness,token:Object.freeze({})});}
  }
  const exact=(entity,entry,isOwner=false)=>{if(!entry)return false;const next=stock(entity,entry.id,entry.tag,isOwner);return !!next&&next.row===entry.witness.row&&next.marker===entry.witness.marker;};
  const dispose=()=>{if(closed)return;closed=true;const handle=stateHandle;stateHandle=null;handle?.stop();rows.clear();climates.clear();const notify=mounted;mounted=null;try{notify?.();}catch{}};
  return Object.freeze({kind:'app',feature:'report',borrowed:true,active:valid,current:entity=>exact(entity,rows.get(entity),entity===admission.anchor),
    registryRow(entity,id,label,owner=false){const entry=rows.get(entity);return !!entry&&entry.id===id&&entry.tag===label&&owner===(entity===admission.anchor)&&exact(entity,entry,owner);},
    climateWitness(entity,label){const entry=climates.get(entity);if(!entry||label!==tag)return null;const next=stock(entity,null,tag,false,true);return next&&next.row===entry.witness.row&&next.marker===entry.witness.marker?entry.token:null;},
    watchState(onChange,onRetire){if(stateTaken)return null;stateTaken=true;try{if(!valid()||typeof joinState!=='function')return null;const handle=joinState(onChange,onRetire);if(handle&&!closed){stateHandle=handle;return handle;}handle?.stop();return null;}catch{return null;}},
    take(callback){if(taken||!valid()||typeof callback!=='function')return false;taken=true;mounted=callback;return true;},dispose});
 }
 function borrowedPassiveOriginalRows(data,anchor,admitted,registry){
  const out=new Map(),own=(v,k)=>{const d=v&&Object.getOwnPropertyDescriptor(v,k);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;};
  const closed=(v,ks)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===ks.length&&ks.every(k=>{const d=Object.getOwnPropertyDescriptor(v,k);return d?.enumerable===true&&Object.hasOwn(d,'value');});
  const dense=(v,max)=>Array.isArray(v)&&v.length<=max&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>Object.getOwnPropertyDescriptor(v,String(i))).every(d=>d?.enumerable===true&&Object.hasOwn(d,'value'));
  const source=own(data,'original_inventory'),membership=own(data,'label_membership'),items=own(source,'items'),labels=own(membership,'items');
  if(!closed(source,['schema','anchor','items','truncated'])||own(source,'schema')!=='pilotsuite/workspace-originals/1'||own(source,'anchor')!==anchor||own(source,'truncated')!==false||!dense(items,512)||
     !closed(membership,['items','truncated'])||own(membership,'truncated')!==false||!dense(labels,512)||!registry||typeof registry!=='object'||Array.isArray(registry))return out;
  const seen=new Set(),ids=new Set(),pending=[];
  for(const item of items){
   if(!closed(item,['entity','registry_id','name','relation']))return new Map();
   const entity=own(item,'entity'),id=own(item,'registry_id'),name=own(item,'name'),relation=own(item,'relation');
   if(typeof entity!=='string'||!/^(light|media_player|switch|vacuum)\.[a-z0-9_]{1,128}$/.test(entity)||typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)||seen.has(entity)||ids.has(id)||typeof name!=='string'||!name.trim()||name.length>160||/[\x00-\x1f\x7f]/.test(name)||
      !(entity.startsWith('light.')?['assignment','shared_assignment']:entity.startsWith('switch.')?['assignment','shared_assignment']:['service_zone','shared_service']).includes(relation))return new Map();
   seen.add(entity);ids.add(id);if(admitted.has(entity))continue;
   const matches=labels.filter(row=>own(row,'entity')===entity);if(matches.length!==1||!closed(matches[0],['entity','label_ids','relation'])||own(matches[0],'relation')!==relation)continue;
   const tags=own(matches[0],'label_ids');if(!dense(tags,1)||tags.length!==1||typeof tags[0]!=='string'||!tags[0]||tags[0].length>128||tags[0]==='habitus_zone')continue;
   const label=tags[0],stock=own(registry,entity),owner=own(registry,anchor),visual=own(data,'visual_id');
   if(typeof visual!=='string'||!/^registry:[a-f0-9]{32}$/.test(visual))continue;
   const ownerId=visual.slice(9);
   const stockMarker=(row,target=entity,registryId=id,ownerRow=false)=>{
    if(!row||typeof row!=='object'||Array.isArray(row)||own(row,'entity_id')!==target||
       ['disabled','disabled_by','hidden_by'].some(k=>k in row&&own(row,k)!==false&&own(row,k)!==null)||('hidden' in row&&(()=>{const d=Object.getOwnPropertyDescriptor(row,'hidden');return !d?.enumerable||!Object.hasOwn(d,'value')||![undefined,false,null].includes(d.value);})())||
       ['id','registry_id'].some(k=>Object.hasOwn(row,k)&&own(row,k)!==registryId))return null;
    const all=own(row,'labels');if(!dense(all,512)||!all.every(tag=>typeof tag==='string')||new Set(all).size!==all.length||!all.includes(label)||ownerRow&&!all.includes('habitus_zone'))return null;
    const platform=own(row,'platform');if(typeof platform!=='string'||!platform)return null;
    return JSON.stringify([target,platform,own(row,'device_id'),own(row,'area_id'),own(row,'id'),own(row,'registry_id'),[...all].sort()]);
   };
   const marker=stockMarker(stock),ownerMarker=stockMarker(owner,anchor,ownerId,true);if(marker===null||ownerMarker===null)continue;
   pending.push({entity,id,name,relation,stock,current:(r,o)=>r===stock&&stockMarker(r)===marker&&o===owner&&stockMarker(o,anchor,ownerId,true)===ownerMarker});
  }
  for(const row of pending)out.set(row.entity,Object.freeze(row));
  return out;
 }
 const borrowedOverviewSearchFields=Object.freeze({search_lights:'light',search_outlets:'switch',search_scenes:'scene',search_thermostats:'climate',search_vacuums:'vacuum',search_history:'sensor'});
 function borrowedOverviewOpticalReceipt(admission,basis,active,joinState,withdraw){
 const data=admission?.data,registry=admission?.registry,roster=admission?.roster;
 const own=(v,k)=>{const d=v&&Object.getOwnPropertyDescriptor(v,k);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;};
 const closedKeys=(v,n)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===n.length&&n.every(k=>{const d=Object.getOwnPropertyDescriptor(v,k);return d?.enumerable===true&&Object.hasOwn(d,'value');});
 const dense=(v,max)=>Array.isArray(v)&&v.length<=max&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>Object.getOwnPropertyDescriptor(v,String(i))).every(d=>d?.enumerable===true&&Object.hasOwn(d,'value'));
 let closed=false,taken=false,handle=null;const byDescriptor=new Map(),rows=new Map(),owners=new Map(),presenceOwners=new Map(),searchRows=new Map();
 const valid=()=>!closed&&active()&&basis.root.hass.entities===registry;
 if(!valid()||!registry||typeof registry!=='object'||Array.isArray(registry)||!(roster instanceof Map)||!dense(data?.zones,32)||data.zones.length!==roster.size)return null;
 const stock=(entity,id,label,owner=false)=>{
   const r=own(registry,entity);if(!r||typeof r!=='object'||Array.isArray(r)||own(r,'entity_id')!==entity||r.disabled_by||r.hidden_by||r.disabled===true||r.hidden===true||
      ['id','registry_id'].some(k=>Object.hasOwn(r,k)&&own(r,k)!==id))return null;
   const labels=own(r,'labels');if(Object.hasOwn(r,'labels')&&(!dense(labels,512)||labels.some(l=>typeof l!=='string')||label!==null&&!labels.includes(label)||owner&&!labels.includes('habitus_zone')))return null;
   return {row:r,marker:JSON.stringify([r.entity_id,r.id,r.registry_id,r.device_id,r.area_id,r.platform,r.disabled_by,r.hidden_by,r.disabled,r.hidden,labels?[...labels].sort():null])};
 };
 const idPattern=/^[a-f0-9]{32}$/,entityPattern=/^sensor\.[a-z0-9_]{1,128}$/;
 const anchors=new Set();
 for(const zone of data.zones){
   const anchor=own(zone,'anchor'),name=own(zone,'name'),groups=[];
   if(typeof anchor!=='string'||!roster.has(anchor)||roster.get(anchor)!==name||anchors.has(anchor))return null;anchors.add(anchor);
   for(const [field,allowedKinds] of [['light_summary',['illuminance','coverage']],['climate_summary',['temperature','humidity']]]){const descriptors=own(zone,field);if(descriptors===undefined){if(Object.hasOwn(zone,field))return null;continue;}if(!dense(descriptors,2)||!descriptors.length)return null;for(const d of descriptors)groups.push({d,allowedKinds});}
   if(!groups.length)continue;
   const visual=own(zone,'visual_id'),ownerId=typeof visual==='string'&&visual.startsWith('registry:')?visual.slice(9):null,kinds=new Set();
   if(!idPattern.test(ownerId??''))return null;
   for(const {d,allowedKinds} of groups){
     const optional=Object.hasOwn(d??{},'reading_origin'),keys=['entity','kind','unit','registry_id','label_id',...(optional?['reading_origin']:[])];
     if(!closedKeys(d,keys))return null;
     const entity=own(d,'entity'),kind=own(d,'kind'),unit=own(d,'unit'),id=own(d,'registry_id'),label=own(d,'label_id'),origin=own(d,'reading_origin');
     if(typeof entity!=='string'||!entityPattern.test(entity)||typeof id!=='string'||!idPattern.test(id)||typeof label!=='string'||!label||label.length>128||label==='habitus_zone'||kinds.has(kind)||
        !allowedKinds.includes(kind)||!(kind==='illuminance'&&['lx','lux'].includes(unit)||kind==='coverage'&&unit==='%'||kind==='temperature'&&['°C','°F'].includes(unit)||kind==='humidity'&&unit==='%')||optional&&origin!==(['temperature','humidity'].includes(kind)?'unique_assigned_climate':'unique_assigned_light'))return null;
     kinds.add(kind);const ow=stock(anchor,ownerId,label,true),w=stock(entity,id,label);if(!ow||!w)return null;
     const oldOwner=owners.get(anchor);if(oldOwner&&oldOwner.label!==label)return null;owners.set(anchor,{id:ownerId,label,w:ow});
     const old=rows.get(entity);if(old&&(old.kind!==kind||old.unit!==unit||old.id!==id||old.w.row!==w.row||old.w.marker!==w.marker))return null;
     rows.set(entity,{kind,unit,id,label,w});if(byDescriptor.has(d))return null;
     byDescriptor.set(d,{anchor,entity,kind,unit,id,label,origin,keys,w});
   }
 }
 // Search names are navigation metadata from the same authorized overview,
 // never a grant or substitute for the fresh selected-zone read.
 let deviceCount=0;
 const searchRoster=own(data,'zones');
 for(const [index,zone] of searchRoster.entries()){
   const anchor=own(zone,'anchor'),ownerName=own(zone,'name'),visual=own(zone,'visual_id'),ownerId=typeof visual==='string'&&visual.startsWith('registry:')?visual.slice(9):null;
   const ownerLabels=own(own(registry,anchor),'labels'),owner=idPattern.test(ownerId??'')&&dense(ownerLabels,512)&&new Set(ownerLabels).size===ownerLabels.length?stock(anchor,ownerId,null,true):null;
   if(!owner)continue;
   for(const [field,domain] of Object.entries(borrowedOverviewSearchFields)){
     const list=own(zone,field),history=field==='search_history',keys=['entity','name',...(history?['unit']:[])];
     if(!dense(list,history?2:64))continue;
     const seen=new Set(),pending=[];
     for(const d of list){
       const entity=own(d,'entity'),name=own(d,'name'),unit=own(d,'unit');
       if(!closedKeys(d,keys)||typeof entity!=='string'||!new RegExp('^'+domain+'[.][a-z0-9_]{1,128}$').test(entity)||seen.has(entity)||
          typeof name!=='string'||!name.trim()||name.length>160||/[\x00-\x1f\x7f]/.test(name)){pending.length=0;break;}
       seen.add(entity);
       const measure=history?[...byDescriptor].find(([,e])=>e.anchor===anchor&&e.entity===entity&&e.unit===unit&&['temperature','humidity'].includes(e.kind)&&!e.origin):null;
       if(history&&!measure)continue;
       const local=own(registry,entity),id=own(local,'id')??own(local,'registry_id'),w=stock(entity,id,null);
       if(!w)continue;
       pending.push([d,{zone,anchor,index,ownerName,ownerId,owner,field,list,keys,entity,name,unit,id,label:null,w,measure}]);
     }
     if(!history&&deviceCount+pending.length>384)continue;
     if(!history)deviceCount+=pending.length;
     for(const [d,e] of pending)if(!searchRows.has(d))searchRows.set(d,e);
   }
 }
 const presence=own(data,'presence_observation'),presenceKeys=['basis','status','visible_anchors','present','absent','unknown'];
 const presenceRoster=own(data,'zones');let admittedPresence=null;
 if(closedKeys(presence,presenceKeys)&&own(presence,'basis')==='authorized_workspace_presence_anchors_only'&&data.zones.length>0&&own(presence,'visible_anchors')===data.zones.length){
   const counts={on:0,off:0,unknown:0},seenVisuals=new Set();let good=true;
   for(const zone of data.zones){
     const anchor=own(zone,'anchor'),state=own(zone,'state'),visual=own(zone,'visual_id'),id=typeof visual==='string'&&visual.startsWith('registry:')?visual.slice(9):null;
     const localOwner=own(registry,anchor),localLabels=own(localOwner,'labels');
     const w=idPattern.test(id??'')&&dense(localLabels,512)&&new Set(localLabels).size===localLabels.length?stock(anchor,id,null,true):null;
     if(!w||!Object.hasOwn(counts,state)||seenVisuals.has(id)||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor)){good=false;break;}
     counts[state]++;seenVisuals.add(id);presenceOwners.set(anchor,{id,label:null,w,row:zone,state});
   }
   if(good&&own(presence,'present')===counts.on&&own(presence,'absent')===counts.off&&own(presence,'unknown')===counts.unknown&&own(presence,'status')===(counts.unknown===data.zones.length?'unknown':counts.unknown?'partial':'observed')){
     admittedPresence=Object.freeze(Object.fromEntries(presenceKeys.map(k=>[k,own(presence,k)])));
   }else presenceOwners.clear();
 }
 if(!byDescriptor.size&&!admittedPresence&&!searchRows.size)return null;
 const exact=(entity,entry,owner=false)=>{const next=stock(entity,entry.id,entry.label,owner);return !!next&&next.row===entry.w.row&&next.marker===entry.w.marker;};
 const sameDescriptor=(d,e)=>closedKeys(d,e.keys)&&['entity','kind','unit','registry_id','label_id','reading_origin'].every(k=>own(d,k)===e[({'registry_id':'id','label_id':'label','reading_origin':'origin'})[k]??k]);
 const canSearch=(anchor,d)=>{
   const e=searchRows.get(d);return !!e&&e.anchor===anchor&&valid()&&own(data,'zones')===searchRoster&&searchRoster.length===roster.size&&own(searchRoster,String(e.index))===e.zone&&
     own(e.zone,'anchor')===anchor&&own(e.zone,'name')===e.ownerName&&own(e.zone,'visual_id')==='registry:'+e.ownerId&&roster.get(anchor)===e.ownerName&&
     exact(anchor,{id:e.ownerId,label:null,w:e.owner},true)&&own(e.zone,e.field)===e.list&&e.list.filter(row=>row===d).length===1&&
     closedKeys(d,e.keys)&&['entity','name','unit'].every(k=>own(d,k)===e[k])&&exact(e.entity,e)&&(!e.measure||sameDescriptor(...e.measure));
 };
 const dispose=()=>{if(closed)return;closed=true;const stop=handle;handle=null;stop?.stop();byDescriptor.clear();rows.clear();owners.clear();presenceOwners.clear();searchRows.clear();};
 const retire=()=>{dispose();withdraw();};
 const presenceCurrent=()=>{
   if(!admittedPresence||!valid())return false;
   if(own(data,'presence_observation')!==presence||!closedKeys(presence,presenceKeys)||presenceKeys.some(k=>own(presence,k)!==admittedPresence[k])||own(data,'zones')!==presenceRoster||!dense(presenceRoster,32)||presenceRoster.length!==presenceOwners.size||
      [...presenceOwners].some(([anchor,e],i)=>own(presenceRoster,String(i))!==e.row||own(e.row,'anchor')!==anchor||own(e.row,'name')!==roster.get(anchor)||own(e.row,'state')!==e.state||own(e.row,'visual_id')!=='registry:'+e.id||!exact(anchor,e,true))){retire();return false;}
   return true;
 };
 const samplePresence=anchor=>{
   if(!presenceCurrent()||!presenceOwners.has(anchor))return null;
   const p=own(basis.root.hass.states,anchor),a=own(p,'attributes'),state=own(p,'state');
   if(!p||own(p,'entity_id')!==anchor||!['on','off','unknown','unavailable'].includes(state)||!a||typeof a!=='object'||Array.isArray(a)||
      !['presence','occupancy'].includes(own(a,'device_class'))||['restored','assumed_state'].some(k=>k in a&&own(a,k)!==false))return null;
   return {entity_id:anchor,state,attributes:{device_class:own(a,'device_class')}};
 };
 const stateRefs=()=>{
   if(!valid()||admittedPresence&&!presenceCurrent())return null;
   for(const [anchor,e] of owners)if(!exact(anchor,e,true)){retire();return null;}
   for(const [d,e] of byDescriptor)if(!sameDescriptor(d,e)||!exact(e.entity,e)){retire();return null;}
   for(const [d,e] of searchRows)if(!canSearch(e.anchor,d)){retire();return null;}
   const source=basis.root.hass.states,refs=new Map();
   for(const id of new Set([...rows.keys(),...presenceOwners.keys()]))refs.set(id,own(source,id));return refs;
 };
 const sample=(anchor,d)=>{
   const e=byDescriptor.get(d);if(!e||e.anchor!==anchor||!valid())return null;
   if(!sameDescriptor(d,e)||!exact(anchor,owners.get(anchor),true)||!exact(e.entity,e)){retire();return null;}const p=own(basis.root.hass.states,e.entity),a=own(p,'attributes'),state=own(p,'state');
   if(!p||own(p,'entity_id')!==e.entity||typeof state!=='string'||!a||typeof a!=='object'||Array.isArray(a)||['restored','assumed_state'].some(k=>k in a&&own(a,k)!==false)){retire();return null;}
   if(['device_class','unit_of_measurement'].some(k=>k in a&&!Object.hasOwn(a,k))){retire();return null;}
   const kind=own(a,'device_class'),unit=own(a,'unit_of_measurement'),unknown=['unknown','unavailable'].includes(state);
   if((!unknown||unit!==undefined)&&unit!==e.unit||
       e.kind==='coverage'&&('device_class' in a&&(!Object.hasOwn(a,'device_class')||kind!==null&&kind!==''))||
       e.kind!=='coverage'&&(!unknown||kind!==undefined)&&kind!==e.kind){retire();return null;}
   if(!unknown&&(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(state)||state.length>96||!Number.isFinite(Number(state))))return null;
   const attrs={};if(kind!==undefined)attrs.device_class=kind;if(unit!==undefined)attrs.unit_of_measurement=unit;
   return {entity_id:e.entity,state,attributes:attrs};
 };
 return Object.freeze({current:valid,canSearch,sample,presence:admittedPresence,presenceCurrent,samplePresence,watchState(onChange,onRetire){if(taken||!valid())return null;taken=true;const next=joinState(stateRefs,onChange,onRetire);if(!next||!valid()){next?.stop();return null;}handle=next;return next;},dispose});
}
 async function borrowNativeHost(active,registerRetire=()=>{},initialOptical=false){
  if(!active())return null;
  const basis=borrowedHost(true);if(!basis)return null;
  const stockSubscribe=basis.conn.subscribeMessage;
  const local=new EventTarget(),cleanup=[],roster=new Map();let retired=false,facade=null,initial=null,selected=null,allowed=new Set(),readScope=null,selectedEpoch=0,selectedWatchRequired=false,styxChoice=null,miniOverview=null,configEntryOwned=false;
  const withdraw=t=>{if(!t||readScope!==t)return;t.historyLaunch?.stop();readScope=null;selected=null;selectedWatchRequired=false;allowed.clear();t.delivery?.stop();const notify=t.onRetire;t.onRetire=null;try{notify?.();}catch{}t.watch?.stop();};
  const clearSelected=()=>{selectedEpoch++;styxChoice=null;withdraw(readScope);selected=null;selectedWatchRequired=false;allowed.clear();};
  const retire=()=>{if(retired)return;retired=true;clearSelected();roster.clear();initial=null;miniOverview=null;for(const stop of cleanup.splice(0))try{stop();}catch{}local.dispatchEvent(new Event('disconnected'));};
  const nativeDescriptor=ha=>{const panel=ha?.panels?.['pilotsuite-zone'],c=panel?.config,custom=c?._panel_custom;
   return panel?.component_name==='custom'&&panel.url_path==='pilotsuite-zone'&&c?.pilotsuite_workspace_retired!==true&&
    custom?.name==='ps-zone-action'&&custom.module_url==='/pilotsuite-single-action/zone-v27.js'&&custom.embed_iframe===false&&custom.trust_external===false?c:null;
  };
  const watchMarked=ha=>nativeDescriptor(ha)?.pilotsuite_workspace_retirement_watch===true;
  const expectedWatch=watchMarked(basis.root.hass);
  const current=()=>{
   if(retired)return false;
   if(!active()){retire();return false;}
   const host=borrowedHost(true,basis);
   if(!host||Object.keys(basis).some(k=>host[k]!==basis[k])||basis.conn.subscribeMessage!==stockSubscribe){retire();return false;}
   const marked=watchMarked(host.root.hass);
   if(borrowedNativeGuardExpected&&!expectedWatch||marked!==expectedWatch||(expectedWatch||configEntryOwned)&&nativeDescriptor(host.root.hass)?.pilotsuite_control_protocol!==M.nativeBuild.protocol){retire();return false;}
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
  const activityCurrent=t=>!!t&&t.ownerCurrent()&&t.watch?.current()===true&&(
   t.route==='brain'&&t.completed.size===2||t.route==='zones'&&t.routeView==='native-zones'&&t.miniActivity?.current()===true);
  const activityAccess=(t,args)=>activityCurrent(t)&&t.anchor===args.anchor&&t.seq===args.seq&&typeof args.isCurrent==='function'&&args.isCurrent()===true&&readScope===t&&
   (t.route==='brain'&&!Object.hasOwn(args,'mini')||t.route==='zones'&&args.mini===t.miniActivity?.client&&args.isCurrent===t.miniActivity.mountCurrent);

  const activityRequest=(t,request)=>activityCurrent(t)&&borrowedBrainActivityFlights.get(basis.socket)?.ticket===t&&borrowedBrainActivityFlights.get(basis.socket).expired===false&&
    keys(request,['type','anchor'])&&request.type==='pilotsuite_single_action/brain_runs'&&request.anchor===t.anchor;
  const send=async (request,ticket=null)=>{
   if(!current())throw Error('Home-Assistant-Sitzung nicht mehr bestätigt.');
   // No generic host calls, no direct writes, no token or host socket closure.
   const valid=keys(request,['type'])&&['auth/current_user','pilotsuite_single_action/workspace_diagnostics','pilotsuite_single_action/workspace'].includes(request.type)||
    keys(request,['type','anchor'])&&request.type==='pilotsuite_single_action/workspace'&&roster.has(request.anchor)||ticket!==null&&(scopeRequest(ticket,request)||activityRequest(ticket,request)||opticalRequest(ticket,request))&&ticket.watch?.current()===true;
   if(!valid)throw Error('Diese Funktion ist in der bestehenden Sitzung noch nicht verfügbar.');
   const answer=await Reflect.apply(basis.send,basis.conn,[{...request}]);
   if(!current())throw Error('Home-Assistant-Sitzung nicht mehr bestätigt.');
   if(request.type==='pilotsuite_single_action/workspace_diagnostics'){
    if(answer?.core_version!==basis.version)throw Error('Home-Assistant-Version nicht bestätigt.');
    if(answer.native_entry===true&&answer.native_retirement_guard===true&&answer.runtime_attested===true)expectBorrowedRetirementGuard();
   }
   if(!facade&&request.type==='pilotsuite_single_action/workspace'&&!Object.hasOwn(request,'anchor'))initial=answer;
   return answer;
  };
  async function freshActor(){
   if(!current())return false;
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),7000);const abort=()=>controller.abort();cleanup.push(abort);
   try{return await attestOwningActor(basis,current,send,controller.signal);}
   finally{clearTimeout(timer);const index=cleanup.indexOf(abort);if(index>=0)cleanup.splice(index,1);}
  }
  // Only the existing deterministic local HA dialog handler. No provider,
  // generic service, history request, token transport or extra subscription.
  const readBorrowedDialog=async request=>{
   const panel=nativePanel,seq=panel?.seq,epoch=selectedEpoch;
   const exact=()=>current()&&view==='native-styx'&&selectedEpoch===epoch&&nativePanel===panel&&panel?.isConnected===true&&panel.seq===seq&&panel.nativeView==='styx';
   const selection=Object.hasOwn(request??{},'selection'),expected=selection?['type','question','selection']:['type','question'];
   const own=(row,key)=>{const entry=Object.getOwnPropertyDescriptor(row,key);return entry?.enumerable===true&&Object.hasOwn(entry,'value')?entry.value:undefined;};
   if(!exact()||!keys(request,expected)||own(request,'type')!=='pilotsuite_single_action/dialog'||borrowedDialogFlights.has(basis.socket))throw Error('Zonenauskunft nicht bestätigt.');
   const question=own(request,'question'),token=selection?own(request,'selection'):null;
   if(typeof question!=='string'||!question.trim()||question!==question.trim()||question.length>2500||selection&&(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)||styxChoice?.epoch!==epoch||styxChoice?.panel!==panel||styxChoice?.seq!==seq||styxChoice?.question!==question||!styxChoice.tokens.has(token)))throw Error('Zonenauskunft nicht bestätigt.');
   styxChoice=null;const flight={};borrowedDialogFlights.set(basis.socket,flight);
   try{
    if(!await freshActor()){retire();throw Error('Home-Assistant-Sitzung nicht bestätigt.');}
    if(!exact())throw Error('Zonenauskunft nicht bestätigt.');
    const answer=await Reflect.apply(basis.send,basis.conn,[{type:'pilotsuite_single_action/dialog',question,...(selection?{selection:token}:{})}]);
    const result=exact()?projectNativeDialogReply(answer):null;
    if(!result||!exact())throw Error('Zonenauskunft nicht bestätigt.');
    if(result.choices.length)styxChoice={epoch,panel,seq,question,tokens:new Set(result.choices.map(row=>row.selection))};return result;
   }finally{if(borrowedDialogFlights.get(basis.socket)===flight)borrowedDialogFlights.delete(basis.socket);}
  };
  const updateRoster=data=>{
   if(!Array.isArray(data?.zones)||data.zones.length>128)return false;
   const next=new Map();for(const row of data.zones){if(!exactZone(row?.anchor)||next.has(row.anchor)||typeof row.name!=='string'||!row.name.trim()||row.name.length>512)return false;next.set(row.anchor,row.name);}
   roster.clear();for(const [id,name] of next)roster.set(id,name);miniOverview=miniOverviewProjection(data);return true;
  };
  const scopeRequest=(t,request)=>!!t&&t.ownerCurrent()&&request.anchor===t.anchor&&(
   t.route==='settings'&&(keys(request,['type','anchor'])||keys(request,['type','anchor','include_existing_timers'])&&request.include_existing_timers===true)&&request.type==='pilotsuite_single_action/workspace'||
   t.route==='brain'&&(keys(request,['type','anchor'])&&request.type==='pilotsuite_single_action/brain_topology'||
   keys(request,['type','anchor','include_device_scope','include_rule_parameters'])&&request.type==='pilotsuite_single_action/workspace'&&request.include_device_scope===true&&request.include_rule_parameters===true));
  const beginBorrowedReadScope=({route,anchor,seq,isCurrent,onRetire}={})=>{
   const panel=nativePanel;
   const routeCurrent=()=>route==='brain'?view==='native-brain'&&panel?.nativeView==='brain'&&panel.brainResume?.anchor===anchor:route==='settings'&&view==='native-settings'&&panel?.nativeView==='settings'&&panel.nativeSection==='habitus'&&panel.settingsAnchor===anchor;
   try{if(!routeCurrent()||!current()||!roster.has(anchor)||panel?.seq!==seq||typeof stockSubscribe!=='function'||typeof isCurrent!=='function'||isCurrent()!==true||onRetire!==undefined&&typeof onRetire!=='function')return null;}catch{return null;}
   clearSelected();initial=null;const epoch=selectedEpoch;
   let historyRegistry=null;if(route==='brain')try{historyRegistry=basis.root.hass.entities;}catch{}
   const t={route,anchor,panel,seq,watch:null,admission:null,onRetire:onRetire??null,sent:new Set(),completed:new Set(),actorReady:null,originals:null,...(route==='brain'?{historyRegistry,historyAdmission:null,historyLaunch:null,historyEvents:new WeakSet()}:{}),ownerCurrent:()=>{
    try{return current()&&readScope===t&&selectedEpoch===epoch&&routeCurrent()&&nativePanel===panel&&panel.seq===seq&&roster.has(anchor)&&isCurrent()===true;}catch{return false;}
   }};readScope=t;
   let lane=borrowedRegistryLanes.get(basis.socket);if(!lane){lane=createBorrowedRegistryLane();borrowedRegistryLanes.set(basis.socket,lane);}
   t.watch=lane.join((callback,message,options)=>Reflect.apply(stockSubscribe,basis.conn,[callback,message,options]),t.ownerCurrent,()=>withdraw(t));
   return {ready:t.watch.ready,current:()=>t.ownerCurrent()&&t.watch.current(),stop:()=>withdraw(t),...(route==='brain'?{prepareHistory:args=>prepareBrainHistory(t,args)}:{})};
  };
  // Only the typed topology receipt originates in the stock parent's JSON
  // realm. Copy its literal own data into this App realm before the existing
  // strict condition renderer sees it. Do not normalize accessors, custom
  // prototypes, missing array entries, symbols, hidden fields or invalid JSON.
  const copyBorrowedTopologyResult=value=>{
   const parentRecord=basis.parent.Object?.prototype,parentArray=basis.parent.Array?.prototype;
   if(!parentRecord||!parentArray)throw Error('Regelstruktur nicht bestätigt.');
   let budget=400000,textBudget=32*1024*1024;const active=new WeakSet();
   const invalid=()=>{throw Error('Regelstruktur nicht bestätigt.');};
   const text=v=>{if(v.length>65536||(textBudget-=v.length)<0)invalid();return v;};
   const data=(row,key)=>{const entry=Object.getOwnPropertyDescriptor(row,key);if(!entry||entry.enumerable!==true||!Object.hasOwn(entry,'value'))invalid();return entry.value;};
   const copy=(row,depth)=>{
    if(--budget<0||depth>24)invalid();
    if(row===null||typeof row==='boolean')return row;
    if(typeof row==='string')return text(row);
    if(typeof row==='number'&&Number.isFinite(row))return row;
    if(!row||typeof row!=='object'||active.has(row))invalid();
    const proto=Object.getPrototypeOf(row),own=Reflect.ownKeys(row);active.add(row);
    try{
     if(Array.isArray(row)){
      if(proto!==parentArray&&proto!==Array.prototype)invalid();
      const size=Object.getOwnPropertyDescriptor(row,'length');if(!size||!Object.hasOwn(size,'value')||size.enumerable!==false||!Number.isSafeInteger(size.value)||size.value<0||size.value>4096||own.length!==size.value+1)invalid();
      const next=[];for(let i=0;i<size.value;i++)next.push(copy(data(row,String(i)),depth+1));return next;
     }
     if(proto!==null&&proto!==parentRecord&&proto!==Object.prototype||own.length>4096)invalid();
     const next=proto===null?Object.create(null):{};
     for(const key of own){if(typeof key!=='string')invalid();text(key);Object.defineProperty(next,key,{value:copy(data(row,key),depth+1),enumerable:true,writable:true,configurable:true});}
     return next;
    }finally{active.delete(row);}
   };
   return copy(value,0);
  };
  // At-read visual provenance from the already fetched complete owning
  // overview. Keep only the exact registry-backed roster and optional
  // existing instance/shared mapping; no new query or preference write.
  const miniOverviewProjection=data=>{
   try{
    const own=(row,key)=>{const entry=row&&typeof row==='object'&&Object.getOwnPropertyDescriptor(row,key);if(!entry||entry.enumerable!==true||!Object.hasOwn(entry,'value'))throw Error('visual provenance');return entry.value;};
    const raw=own(data,'zones');if(!Array.isArray(raw)||!raw.length||raw.length>13)return null;
    const zones=copyBorrowedTopologyResult(raw).map(row=>({anchor:row?.anchor,name:row?.name,visual_id:row?.visual_id}));
    if(zones.some(row=>typeof row.anchor!=='string'||!/^binary_sensor\.[a-z0-9_]{1,160}$/.test(row.anchor)||roster.get(row.anchor)!==row.name||typeof row.visual_id!=='string'||!/^registry:[a-f0-9]{32}$/.test(row.visual_id))||zones.length!==roster.size||new Set(zones.map(row=>row.anchor)).size!==zones.length||new Set(zones.map(row=>row.visual_id)).size!==zones.length)return null;
    const result={zones};if(Object.hasOwn(data,'visual_instance_id')){const value=own(data,'visual_instance_id');if(typeof value!=='string'||!(/^[a-f0-9]{64}$/).test(value))return null;result.visual_instance_id=value;}
    if(Object.hasOwn(data,'visual_slot_mapping')){if(!Object.hasOwn(result,'visual_instance_id'))return null;result.visual_slot_mapping=copyBorrowedTopologyResult(own(data,'visual_slot_mapping'));}
    return result;
   }catch{return null;}
  };
  const brainCameraOriginalRows=(answer,anchor)=>{
   const out=new Map(),registry=basis.root.hass.entities;
   const own=(v,k)=>{const d=v&&Object.getOwnPropertyDescriptor(v,k);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;};
   const rows=own(own(answer,'device_scope'),'cameras'),visual=own(answer,'visual_id');
   const dense=(v,max)=>Array.isArray(v)&&v.length<=max&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>Object.getOwnPropertyDescriptor(v,String(i))).every(d=>d?.enumerable===true&&Object.hasOwn(d,'value'));
   if(!registry||typeof visual!=='string'||!/^registry:[a-f0-9]{32}$/.test(visual)||!dense(rows,16)||rows.some(id=>typeof id!=='string'||!/^camera[.][a-z0-9_]{1,128}$/.test(id))||new Set(rows).size!==rows.length)return out;
   const owner=own(registry,anchor),ownerId=visual.slice(9);
   const marker=(row,entity,id=null)=>{const labels=own(row,'labels');if(!row||own(row,'entity_id')!==entity||['disabled','hidden','disabled_by','hidden_by'].some(k=>{if(!(k in row))return false;const d=Object.getOwnPropertyDescriptor(row,k);return !d?.enumerable||!Object.hasOwn(d,'value')||d.value!==false&&d.value!==null&&!(k==='hidden'&&d.value===undefined);})||id!==null&&['id','registry_id'].some(k=>Object.hasOwn(row,k)&&own(row,k)!==id)||!dense(labels,512)||labels.some(l=>typeof l!=='string')||new Set(labels).size!==labels.length)return null;return JSON.stringify([entity,own(row,'platform'),own(row,'id'),own(row,'registry_id'),own(row,'area_id'),own(row,'device_id'),[...labels].sort()]);};
   const ownerMark=marker(owner,anchor,ownerId),ownerLabels=own(owner,'labels');if(ownerMark===null||!ownerLabels.includes('habitus_zone'))return out;
   for(const entity of rows){const row=directStockRegistry(basis.root.hass,entity),mark=marker(row,entity),labels=own(row,'labels');
    if(mark===null||labels.includes('habitus_zone')||labels.filter(tag=>tag!=='habitus_zone'&&ownerLabels.includes(tag)).length!==1)continue;
    out.set(entity,()=>{try{const hass=basis.root.hass,actual=directStockSample(hass,entity);return hass.entities===registry&&own(registry,anchor)===owner&&marker(owner,anchor,ownerId)===ownerMark&&actual?.row===row&&marker(row,entity)===mark&&typeof actual.sample.state==='string'&&!['unknown','unavailable'].includes(actual.sample.state);}catch{return false;}});
   }
   return out;
  };
   const borrowedHistorySampleOK=row=>{
      const source=basis.root.hass.states,sample=Object.hasOwn(source??{},row.entity)?source[row.entity]:null,a=sample?.attributes;
      if(!sample||sample.entity_id!==row.entity||!a||typeof a!=='object'||Array.isArray(a)||!Object.hasOwn(sample,'attributes')||['restored','assumed_state'].some(k=>k in a&&(!Object.hasOwn(a,k)||a[k]!==false)))return false;
      if(row.entity.startsWith('binary_sensor.'))return row.unit===null&&['on','off'].includes(sample.state)&&a.unit_of_measurement==null&&['motion','occupancy','presence'].includes(a.device_class);
      if(typeof row.unit!=='string'||typeof sample.state!=='string')return false;
      if(['unknown','unavailable'].includes(sample.state))return a.unit_of_measurement==null||a.unit_of_measurement===row.unit;
      return a.unit_of_measurement===row.unit&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(sample.state)&&Number.isFinite(Number(sample.state));
    };
   // Full Brain has no selected Zone admission. Its own observed workspace
   // and topology give a deny-only history roster, not a generic facade
   // grant. Copy only literal ID/unit and an exact registry row witness.
   const brainHistoryOwn=(v,k)=>{if(!v||typeof v!=='object')return undefined;const d=Object.getOwnPropertyDescriptor(v,k);if(!d){if(k in v)throw Error('history data');return undefined;}if(!d.enumerable||!Object.hasOwn(d,'value'))throw Error('history data');return d.value;};
   const brainHistoryRegistryWitness=(registry,entity)=>{
    try{
     const r=brainHistoryOwn(registry,entity);if(!r||Array.isArray(r)||brainHistoryOwn(r,'entity_id')!==entity)return null;
     const fields=['id','registry_id','device_id','area_id','platform','disabled_by','hidden_by','disabled','hidden'],values=fields.map(k=>brainHistoryOwn(r,k));
     if(values.slice(0,5).some(v=>v!=null&&typeof v!=='string')||values.slice(5).some(v=>v!=null&&v!==false))return null;
     const labels=brainHistoryOwn(r,'labels');let tags=null;
     if(labels!=null){
      if(!Array.isArray(labels)||labels.length>512||Reflect.ownKeys(labels).length!==labels.length+1)return null;
      tags=Array.from({length:labels.length},(_,i)=>brainHistoryOwn(labels,String(i)));
      if(tags.some(v=>typeof v!=='string')||new Set(tags).size!==tags.length)return null;
     }
     return {row:r,marker:JSON.stringify([entity,...values,tags?.sort()??null])};
    }catch{return null;}
   };
   const captureBrainHistoryAdmission=(t,answer,ids)=>{
    try{
     const registry=t.historyRegistry;if(t.route!=='brain'||!registry||basis.root.hass.entities!==registry)return null;
     const owner=brainHistoryRegistryWitness(registry,t.anchor);if(!owner)return null;
     const source=brainHistoryOwn(answer,'sensors'),rows=brainHistoryOwn(source,'items');
     if(brainHistoryOwn(source,'truncated')!==false||!Array.isArray(rows)||rows.length>512||Reflect.ownKeys(rows).length!==rows.length+1)return null;
     const seen=new Set(),items=[],proofs=new Map();
     for(let i=0;i<rows.length;i++){
      const row=brainHistoryOwn(rows,String(i)),entity=brainHistoryOwn(row,'entity'),unit=brainHistoryOwn(row,'unit');
      if(!row||Array.isArray(row)||typeof entity!=='string'||!/^(sensor|binary_sensor)\.[a-z0-9_]{1,248}$/.test(entity)||seen.has(entity)||
         !(unit===null||typeof unit==='string'&&unit.length<=16))return null;
      seen.add(entity);
      if(!/^sensor\.[a-z0-9_]{1,128}$/.test(entity)||typeof unit!=='string'||unit!==unit.trim()||!/^[-+\p{L}\p{N}\p{Sc}°%‰·/^. *_]{1,16}$/u.test(unit)||!ids.has(entity))continue;
      const stock=brainHistoryRegistryWitness(registry,entity);if(!stock)continue;
      const reading=Object.freeze({entity,unit});items.push(reading);proofs.set(entity,Object.freeze({...stock,reading}));
     }
     return Object.freeze({brain:true,registry,owner:Object.freeze(owner),allowed:new Set(proofs.keys()),data:Object.freeze({sensors:Object.freeze({truncated:false,items:Object.freeze(items)})}),proofs});
    }catch{return null;}
   };
   const brainHistoryTicketCurrent=t=>{
    try{return readScope===t&&t.route==='brain'&&t.ownerCurrent()&&t.watch?.current()===true&&t.panel.isConnected===true&&
      t.completed.size===2&&t.completed.has('pilotsuite_single_action/workspace')&&t.completed.has('pilotsuite_single_action/brain_topology')&&
      !!t.historyAdmission&&basis.root.hass.entities===t.historyAdmission.registry;}catch{return false;}
   };
   const brainHistorySampleCurrent=row=>{
    try{const sample=brainHistoryOwn(basis.root.hass.states,row.entity),a=brainHistoryOwn(sample,'attributes');
     return brainHistoryOwn(sample,'entity_id')===row.entity&&typeof brainHistoryOwn(sample,'state')==='string'&&
       !!a&&!Array.isArray(a)&&brainHistoryOwn(a,'unit_of_measurement')===row.unit&&
       ['restored','assumed_state'].every(k=>!(k in a)||brainHistoryOwn(a,k)===false)&&borrowedHistorySampleOK(row);
    }catch{return false;}
   };
   const prepareBrainHistory=(t,{entity,unit,origin,event}={})=>{
    try{
     if(!brainHistoryTicketCurrent(t))return null;
     const admission=t.historyAdmission,proof=admission.proofs.get(entity);
     if(!proof||proof.reading.unit!==unit||!brainHistorySampleCurrent(proof.reading))return null;
     const doc=t.panel.ownerDocument,root=t.panel.shadowRoot,win=doc?.defaultView,proto=win?.Event?.prototype;
     const visible=node=>node?.isConnected===true&&node.ownerDocument===doc&&node.getRootNode()===root&&!node.hidden&&!node.closest('[hidden],[aria-hidden="true"]')&&node.getClientRects().length>0;
     // Capture the real event on the existing local physical history button
     // synchronously, not a supplied true flag, restore or synthetic click.
     if(doc!==basis.doc||doc.hidden||doc.visibilityState==='hidden'||!root||!proto||!(origin instanceof win.HTMLButtonElement)||!visible(origin)||origin.disabled||
        origin.dataset.brainSensorHistoryLaunch!==entity||!(event instanceof win.Event)||event.isTrusted!==true||t.historyEvents.has(event)||
        Object.getOwnPropertyDescriptor(proto,'type')?.get?.call(event)!=='click'||
        Object.getOwnPropertyDescriptor(proto,'currentTarget')?.get?.call(event)!==origin||!proto.composedPath.call(event).includes(origin))return null;
     const view=origin.closest('.brain-panel'),details=view?.querySelectorAll('.brain-selection-detail'),detail=details?.[0];
     if(!visible(view)||!root.contains(view)||!view.contains(origin)||details.length!==1||detail.ownerDocument!==doc||detail.getRootNode()!==root||!view.contains(detail)||view.dataset.brainLevel==='sensor')return null;
     const stockCurrent=()=>{const next=brainHistoryRegistryWitness(admission.registry,entity),owner=brainHistoryRegistryWitness(admission.registry,t.anchor);
      return next?.row===proof.row&&next.marker===proof.marker&&owner?.row===admission.owner.row&&owner.marker===admission.owner.marker&&brainHistorySampleCurrent(proof.reading);};
     if(!stockCurrent())return null;
     t.historyEvents.add(event);t.historyLaunch?.stop();
     let retired=false,bound=false,spent=false,chart=null;
     const launch={stop(){if(retired)return;retired=true;if(t.historyLaunch===launch)t.historyLaunch=null;}};t.historyLaunch=launch;
     const base=()=>!retired&&t.historyLaunch===launch&&brainHistoryTicketCurrent(t)&&t.historyAdmission===admission&&
       !doc.hidden&&doc.visibilityState!=='hidden'&&visible(view)&&root.contains(view)&&stockCurrent();
     const physical=()=>bound&&view.dataset.brainLevel==='sensor'&&visible(detail)&&view.contains(detail)&&visible(chart)&&detail.contains(chart)&&
       detail.querySelectorAll('[data-ps-history-detail]').length===1&&detail.querySelectorAll('[data-ps-history-detail]')[0]===chart&&
       chart.parentElement?.localName==='section'&&chart.parentElement.getAttribute('aria-label')==='Aufgezeichneter Verlauf'&&chart.parentElement.parentElement===detail;
     const current=()=>{try{if(base()&&physical())return true;}catch{}launch.stop();return false;};
     // The existing click immediately replaces the old list and mounts a
     // new chart in the exact captured detail. An unused launch expires at
     // this event's microtask boundary; no event object is retained.
     void Promise.resolve().then(()=>{if(!bound)launch.stop();});
     return Object.freeze({mount({slot,chart:node,entity:id,unit:readingUnit}={}){
      if(bound||retired)return null;
      chart=node;
      try{if(!base()||slot!==detail||id!==entity||readingUnit!==unit||origin.isConnected!==false){launch.stop();return null;}bound=true;
       if(!current())return null;
       return Object.freeze({current,stop:launch.stop,read:async isCurrent=>{
        if(spent||typeof isCurrent!=='function'||!current())return null;spent=true;
        const active=()=>{try{if(current()&&isCurrent()===true)return true;}catch{}launch.stop();return false;};
        return readAdmittedHistory({anchor:t.anchor,rows:[proof.reading],admission,active});
       }});
      }catch{launch.stop();return null;}
     }});
    }catch{return null;}
   };
   // Both existing Zone and deliberate Full use this one physical Recorder
   // reader; only the private, already qualified admission differs.
   const readAdmittedHistory=async({anchor,rows,admission,active})=>{
    if(!active()||!Array.isArray(rows)||rows.length<1||rows.length>8||new Set(rows.map(r=>r?.entity)).size!==rows.length||rows.some(r=>!keys(r,['entity','unit'])||typeof r.entity!=='string'||!/^(sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(r.entity)||!(r.unit===null||typeof r.unit==='string'&&r.unit===r.unit.trim()&&/^[-+\p{L}\p{N}\p{Sc}°%‰·/^. *_]{1,16}$/u.test(r.unit))))return null;
    rows=rows.map(({entity,unit})=>Object.freeze({entity,unit}));
    const base=admission.data?.sensors;
    if(base?.truncated!==false||!Array.isArray(base.items)||base.items.length>512)return null;
    const registry=admission.registry,initial=new Map();
    const registryMarker=r=>JSON.stringify([r.entity_id,r.id,r.registry_id,r.device_id,r.area_id,r.platform,r.disabled_by,r.hidden_by,r.disabled,r.hidden,Array.isArray(r.labels)?[...r.labels].sort():null]);
    const rawRegistry=id=>{const r=Object.hasOwn(registry??{},id)?registry[id]:null;return r&&r.entity_id===id&&!r.disabled_by&&!r.hidden_by&&r.disabled!==true&&r.hidden!==true?r:null;};
    const sampleOK=borrowedHistorySampleOK;
    for(const row of rows){const matching=base.items.filter(r=>r?.entity===row.entity),reg=rawRegistry(row.entity);if(admission.allowed.has(row.entity)&&matching.length===1&&matching[0].unit===row.unit&&reg&&sampleOK(row))initial.set(row.entity,{row,reg,marker:registryMarker(reg)});}
    const currentRows=()=>[...initial.values()].filter(({row,reg,marker})=>{const now=rawRegistry(row.entity);return !!now&&now===reg&&registryMarker(now)===marker&&sampleOK(row);}).map(x=>x.row);
    if(!initial.size)return null;
    const scopeMap=value=>{
      let scope;
      if(admission.brain===true){try{scope=copyBorrowedTopologyResult(brainHistoryOwn(value,'display_history_sources'));}catch{return null;}}
      else scope=value?.display_history_sources;
      if(!keys(scope,['schema','anchor','items'])||scope.schema!=='pilotsuite/display-history-sources/1'||scope.anchor!==anchor||!Array.isArray(scope.items)||scope.items.length>512)return null;
      const out=new Map();for(const item of scope.items){if(!keys(item,['entity','unit'])||typeof item.entity!=='string'||!/^(sensor|binary_sensor)\.[a-z0-9_]{1,248}$/.test(item.entity)||out.has(item.entity)||!(item.unit===null||typeof item.unit==='string'&&item.unit.length<=16))return null;out.set(item.entity,item.unit);}return out;
    };
    const scopeRead=()=>Reflect.apply(basis.send,basis.conn,[{type:'pilotsuite_single_action/workspace',anchor,include_history_sources:true}]);
    while(active()){const old=borrowedRecorderFlights.get(basis.socket);if(!old)break;await old.done;}
    if(!active()||!currentRows().length)return null;
    let release;const flight={done:new Promise(resolve=>{release=resolve;})};borrowedRecorderFlights.set(basis.socket,flight);
    try{
      if(!await freshActor()){retire();return null;}if(!active())return null;
      const pre=scopeMap(await scopeRead());if(!active()||!pre)return null;
      const ids=currentRows().filter(row=>pre.has(row.entity)&&pre.get(row.entity)===row.unit).map(row=>row.entity);if(!ids.length)return null;
      const end=Math.floor(Date.now()/1000)+1,start=end-21600;
      const response=await Reflect.apply(basis.send,basis.conn,[{type:'history/history_during_period',entity_ids:ids,start_time:new Date(start*1000).toISOString(),end_time:new Date(end*1000).toISOString(),include_start_time_state:false,significant_changes_only:false,minimal_response:false,no_attributes:false}]);
      if(!active())return null;
      if(!response||Array.isArray(response)||typeof response!=='object')return null;const series=new Map();let sampleCount=0;for(const id of Reflect.ownKeys(response)){const d=Object.getOwnPropertyDescriptor(response,id);if(typeof id!=='string'||!ids.includes(id)||!d?.enumerable||!Object.hasOwn(d,'value')||!Array.isArray(d.value)||d.value.length>10000)return null;sampleCount+=d.value.length;if(sampleCount>20000)return null;series.set(id,d.value);}
      if(!await freshActor()){retire();return null;}if(!active())return null;
      const post=scopeMap(await scopeRead());if(!active()||!post)return null;
      const admitted=currentRows().filter(row=>ids.includes(row.entity)&&post.has(row.entity)&&post.get(row.entity)===row.unit).map(row=>row.entity);
      return admitted.length?{start,end,admitted,response:Object.fromEntries(admitted.map(id=>[id,projectBorrowedRecorderRows(series.get(id)??[],initial.get(id).row.unit,start,end)]))}:null;
    }catch{return null;}finally{if(borrowedRecorderFlights.get(basis.socket)===flight)borrowedRecorderFlights.delete(basis.socket);release();}
   };
  const readScoped=async request=>{
   const t=readScope;if(!scopeRequest(t,request)||t.watch?.current()!==true||t.sent.has(request.type))throw Error('Zonenlesung nicht bestätigt.');t.sent.add(request.type);
   try{
    if(!t.actorReady)t.actorReady=(async()=>t.ownerCurrent()&&await freshActor()&&t.ownerCurrent()&&t.watch.current())();
    if(!await t.actorReady||!scopeRequest(t,request)||!t.watch.current())throw Error('Zonenlesung nicht bestätigt.');
    let answer=await send(request,t);
    if(!scopeRequest(t,request)||!t.watch.current())throw Error('Zonenlesung nicht bestätigt.');
    if(request.type==='pilotsuite_single_action/brain_topology'){
     answer=copyBorrowedTopologyResult(answer);if(!scopeRequest(t,request)||!t.watch.current()||!Array.isArray(answer?.rules)||answer.rules.length>64)throw Error('Regelstruktur nicht bestätigt.');
     t.activityRules=answer.rules;t.completed.add(request.type);return answer;
    }
    if(t.route==='settings'){
     const own=(row,key)=>{const entry=row&&typeof row==='object'&&Object.getOwnPropertyDescriptor(row,key);return entry?.enumerable===true&&Object.hasOwn(entry,'value')?entry.value:undefined;};
     const zone=own(answer,'zone'),presence=own(answer,'presence'),members=own(answer,'members'),preferences=own(answer,'lighting_preferences');
     if(zone!==roster.get(t.anchor)||!['on','off','unknown'].includes(presence)||!Array.isArray(members)||members.length>1024)throw Error('Zoneneinstellungen nicht bestätigt.');
     const roles=['dynamic','mood'],ids=roles.map(role=>own(own(preferences,role),'entity')),states={dynamic:null,mood:null},counts=new Map();
     for(let i=0;i<members.length;i++){const id=own(own(members,String(i)),'entity');if(typeof id==='string')counts.set(id,(counts.get(id)??0)+1);}
     for(const [index,role] of roles.entries()){const id=ids[index],row=own(preferences,role),state=own(row,'state');
      if(typeof id!=='string'||!/^input_boolean\.[a-z0-9_]{1,128}$/.test(id)||ids.filter(value=>value===id).length!==1||!['on','off'].includes(state)||counts.get(id)!==1)continue;
      const stock=directStockSample(basis.root.hass,id);if(stock?.sample.state===state&&stock.row.platform==='input_boolean')states[role]=state;
     }
     let existing_timer_observation;
     if(request.include_existing_timers===true){
       const rawTimers=own(answer,'existing_timer_observation'),rawIdentities=own(answer,'existing_timer_identities');
       if(rawTimers!==undefined&&rawIdentities!==undefined){try{
         const reports=copyBorrowedTopologyResult(rawTimers),identities=activityTimerScope({device_scope:{passive_original_timers:rawTimers,passive_timer_identities:rawIdentities}},t.anchor);
         const emptyIdentity=reports.items?.length===0?copyBorrowedTopologyResult(rawIdentities):null;
         if(reports.truncated===false&&Array.isArray(reports.items)&&reports.items.length===identities.size&&
            (reports.items.length>0||keys(emptyIdentity,['schema','anchor','items','truncated'])&&emptyIdentity.schema==='pilotsuite/passive-timer-identities/1'&&emptyIdentity.anchor===t.anchor&&emptyIdentity.truncated===false&&Array.isArray(emptyIdentity.items)&&emptyIdentity.items.length===0)){
           const exact=(r,id)=>r&&['id','registry_id'].every(k=>!(k in r)||own(r,k)===id);
           const labels=r=>{const values=own(r,'labels');return Array.isArray(values)&&values.length<=512&&Reflect.ownKeys(values).length===values.length+1&&Array.from({length:values.length},(_,i)=>own(values,String(i))).every(x=>typeof x==='string')&&new Set(values).size===values.length?values:null;};
           const optional=(r,k,values)=>{if(!(k in r))return true;const d=Object.getOwnPropertyDescriptor(r,k);return d?.enumerable===true&&Object.hasOwn(d,'value')&&values.includes(d.value);};
           const passiveRow=(hass,id)=>{const r=own(hass.entities,id);return r&&typeof r==='object'&&!Array.isArray(r)&&own(r,'entity_id')===id&&typeof own(r,'platform')==='string'&&own(r,'platform')&&
             ['disabled','disabled_by','hidden_by'].every(k=>optional(r,k,[false,null]))&&optional(r,'hidden',[undefined,false,null])&&optional(r,'entity_category',[undefined,null])?r:null;};
           const good=reports.items.every(row=>{const proof=identities.get(row.entity),hass=basis.root.hass,timer=passiveRow(hass,row.entity),owner=passiveRow(hass,t.anchor);
             if(!proof||!timer||!owner||own(timer,'platform')!=='timer'||!exact(timer,proof.registry_id)||!exact(owner,proof.owner_registry_id)||
                own(timer,'area_id')!==proof.area_id||own(owner,'area_id')!==proof.area_id||!labels(timer)?.includes(proof.label_id)||labels(timer)?.includes('habitus_zone')||!labels(owner)?.includes(proof.label_id)||!labels(owner)?.includes('habitus_zone'))return false;
             const p=directStockSample(hass,row.entity);return p?.row===timer&&p.sample.state===row.state;
           });
           if(good&&keys(reports,['schema','anchor','items','truncated'])&&reports.schema==='pilotsuite/passive-original-timers/1'&&reports.anchor===t.anchor)
             existing_timer_observation=reports;
         }
       }catch{}}
     }
     if(!scopeRequest(t,request)||!t.watch.current())throw Error('Zoneneinstellungen nicht bestätigt.');t.completed.add(request.type);return {zone,presence,lighting_preferences:states,...(existing_timer_observation?{existing_timer_observation}:{})};
    }
    if(answer?.zone!==roster.get(t.anchor)||!['on','off','unknown'].includes(answer.presence))throw Error('Zonenlesung nicht bestätigt.');
    const ids=new Set([t.anchor]),originals=new Set();let count=0;
    const add=id=>{if(++count>4096)throw Error('Zonenlesung nicht bestätigt.');if(typeof id==='string'&&/^[a-z_]+\.[a-z0-9_]{1,248}$/.test(id)){ids.add(id);if(/^(light|switch|fan|climate|media_player|vacuum|cover|sensor|binary_sensor|input_number|input_boolean)\./.test(id))originals.add(id);}};
    for(const rows of [answer.members,answer.sensors?.items,answer.readings,answer.thermostats,answer.vacuums,answer.covers])if(Array.isArray(rows))for(const row of rows)add(row?.entity);
    for(const list of [answer.device_scope?.players,answer.device_scope?.cameras])if(Array.isArray(list))for(const id of list)add(id);
    if(ids.size>2048||!scopeRequest(t,request)||!t.watch.current())throw Error('Zonenlesung nicht bestätigt.');
    allowed=ids;t.originals=originals;t.cameraOriginals=brainCameraOriginalRows(answer,t.anchor);t.activityTimers=activityTimerScope(answer,t.anchor);t.historyAdmission=captureBrainHistoryAdmission(t,answer,ids);t.completed.add(request.type);return answer;
   }catch(error){withdraw(t);throw error;}
  };
  // The trace endpoint is private to the completed selected Brain ticket.
  // Never add timer/automation witnesses to the facade's ordinary State or
  // Original admission. Only a current, trace-backed path may expose these
  // minimal ephemeral facts to the existing renderer.
  const activityTimerKeys=['anchor','entity','registry_id','owner_registry_id','area_id','label_id'];
  const activityTimerIdentity=(row,anchor)=>keys(row,activityTimerKeys)&&activityTimerKeys.every(k=>typeof row[k]==='string')&&
    row.anchor===anchor&&/^timer\.[a-z0-9_]{1,128}$/.test(row.entity)&&/^[a-f0-9]{32}$/.test(row.registry_id)&&/^[a-f0-9]{32}$/.test(row.owner_registry_id)&&
    row.registry_id!==row.owner_registry_id&&/^[a-zA-Z0-9_-]{1,128}$/.test(row.area_id)&&/^[a-z0-9_]{1,128}$/.test(row.label_id);
  const activityTimerScope=(answer,anchor)=>{
    try{
      const descriptor=Object.getOwnPropertyDescriptor(answer,'device_scope');if(!descriptor||!Object.hasOwn(descriptor,'value'))return new Map();
      const scope=descriptor.value;if(!scope||typeof scope!=='object'||Array.isArray(scope))return new Map();
      const read=key=>{const desc=Object.getOwnPropertyDescriptor(scope,key);return desc&&Object.hasOwn(desc,'value')?copyBorrowedTopologyResult(desc.value):null;};
      const timers=read('passive_original_timers'),identities=read('passive_timer_identities');
      const envelope=(value,schema)=>keys(value,['schema','anchor','items','truncated'])&&value.schema===schema&&value.anchor===anchor&&typeof value.truncated==='boolean'&&Array.isArray(value.items)&&value.items.length<=32;
      if(!envelope(timers,'pilotsuite/passive-original-timers/1')||!envelope(identities,'pilotsuite/passive-timer-identities/1')||timers.truncated!==identities.truncated||timers.items.length!==identities.items.length)return new Map();
      const rows=new Map(),reports=new Set(),registry=new Set();let owner=null;
      for(const row of timers.items){if(!keys(row,['entity','name','state'])||typeof row.entity!=='string'||!/^timer\.[a-z0-9_]{1,128}$/.test(row.entity)||reports.has(row.entity)||typeof row.name!=='string'||!row.name.trim()||row.name.length>128||!['idle','active','paused'].includes(row.state))return new Map();reports.add(row.entity);}
      for(const row of identities.items){if(!activityTimerIdentity(row,anchor)||!reports.has(row.entity)||rows.has(row.entity)||registry.has(row.registry_id))return new Map();
       const common=JSON.stringify([row.owner_registry_id,row.area_id,row.label_id]);if(owner!==null&&owner!==common)return new Map();owner=common;rows.set(row.entity,row);registry.add(row.registry_id);}
      return rows;
    }catch{return new Map();}
  };
  const pathStamp=value=>{
    if(typeof value!=='string')return null;const m=value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(?:(\d{3})Z|(\d{6})\+00:00)|\+00:00)$/);
    if(!m)return null;const at=Date.parse(value);return Number.isFinite(at)&&new Date(at).toISOString().slice(0,19)===m[1]?{second:m[1],fraction:m[2]??m[3]??'000000',precision:m[2]?3:6}:null;
  };
  // The actual stock Timer rounds start to whole seconds and reports
  // finishes_at via datetime.isoformat(); this is not update precision.
  const pathDeadline=value=>{
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/.test(value))return false;
    const at=Date.parse(value);return Number.isFinite(at)&&new Date(at).toISOString().slice(0,19)===value.slice(0,19);
  };
  const samePathStamp=(a,b)=>{const expected=pathStamp(a),live=pathStamp(b);if(!expected||!live||expected.second!==live.second||expected.precision<live.precision)return false;return expected.fraction.slice(0,live.precision)===live.fraction;};
  const activityState=(source,id,state,reported=null,context=null)=>{
    const row=Object.hasOwn(source??{},id)?source[id]:null,a=row?.attributes,c=row?.context;
    if(!row||typeof row!=='object'||Array.isArray(row)||!['entity_id','state','attributes','last_updated','context'].every(k=>Object.hasOwn(row,k))||
       row.entity_id!==id||row.state!==state||!a||typeof a!=='object'||Array.isArray(a)||['restored','assumed_state'].some(k=>k in a&&(!Object.hasOwn(a,k)||a[k]!==false))||
       !c||typeof c!=='object'||Array.isArray(c)||!Object.hasOwn(c,'id')||typeof c.id!=='string'||!c.id||c.id.length>128||!pathStamp(row.last_updated)||
       (reported!==null&&(!samePathStamp(reported,row.last_updated)||c.id!==context)))return null;
    return row;
  };
  const activityRulePredatesTimer=(state,reported)=>{
    const rule=pathStamp(state?.last_changed),timer=pathStamp(reported);
    if(!rule||!timer)return false;
    if(rule.second!==timer.second)return rule.second<timer.second;
    const precision=Math.min(rule.precision,timer.precision);
    return rule.fraction.slice(0,precision)<timer.fraction.slice(0,precision);
  };
  const pathWitness=(t,row)=>{
    if(!row||typeof row!=='object'||Array.isArray(row))return null;
    const output=Object.hasOwn(row,'light')&&!Object.hasOwn(row,'switch')?'light':Object.hasOwn(row,'switch')&&!Object.hasOwn(row,'light')?'switch':null;
    const base=['input','rule','timer','finishes_at','timer_updated','timer_context','timer_identity',output,output+'_updated',output+'_context'];
    if(!output||!base.every(k=>Object.hasOwn(row,k))||Object.keys(row).some(k=>!base.includes(k)&&!['waiting','step_number','output_step'].includes(k))||
       typeof row.input!=='string'||!/^(binary_sensor|sensor)\.[a-z0-9_]{1,128}$/.test(row.input)||(!allowed.has(row.input)||t.miniActivity&&!t.miniActivity.entities.has(row.input))||
       typeof row.rule!=='string'||!/^automation\.[a-z0-9_]{1,128}$/.test(row.rule)||typeof row.timer!=='string'||
       typeof row[output]!=='string'||!new RegExp('^'+output+'\\.[a-z0-9_]{1,128}$').test(row[output])||(!allowed.has(row[output])||t.miniActivity&&!t.miniActivity.entities.has(row[output]))||
       typeof row.timer_context!=='string'||!row.timer_context||row.timer_context!==row[output+'_context']||
       !pathDeadline(row.finishes_at)||Date.parse(row.finishes_at)<=Date.now()||
       Object.hasOwn(row,'waiting')&&row.waiting!==true)return null;
    const identity=t.activityTimers?.get(row.timer);if(!identity||!activityTimerIdentity(row.timer_identity,t.anchor)||!activityTimerKeys.every(k=>identity[k]===row.timer_identity[k]))return null;
    const rules=(t.activityRules??[]).filter(rule=>rule?.entity===row.rule);if(rules.length!==1)return null;const rule=rules[0];
    if(!Array.isArray(rule.sources)||rule.sources.length>64||!rule.sources.some(source=>['state','numeric_state'].includes(source?.kind)&&source.entity===row.input)||
       !Array.isArray(rule.targets)||rule.targets.length>64||rule.targets.filter(id=>id===row[output]).length!==1||
       !Array.isArray(rule.timer_targets)||rule.timer_targets.length>64||rule.timer_targets.filter(id=>id===row.timer).length!==1)return null;
    if(Object.hasOwn(row,'output_step')||Object.hasOwn(row,'step_number')){
      if(!Number.isInteger(row.step_number)||row.step_number<1||row.step_number>5||typeof row.output_step!=='string'||
         !/^action\/(?:0\/(?:then|choose\/[0-7]\/sequence)\/)?[0-4]$/.test(row.output_step)||Number(row.output_step.at(-1))+1!==row.step_number||
         !Array.isArray(rule.steps)||rule.steps.filter(step=>step?.path===row.output_step&&Array.isArray(step.targets)&&step.targets.includes(row[output])).length!==1)return null;
    }
    const source=basis.root.hass.states,timer=activityState(source,row.timer,'active',row.timer_updated,row.timer_context),
      outputState=activityState(source,row[output],'on',row[output+'_updated'],row[output+'_context']),ruleState=activityState(source,row.rule,'on');
    return timer&&outputState&&ruleState&&activityRulePredatesTimer(ruleState,row.timer_updated)&&Object.hasOwn(timer.attributes,'finishes_at')&&timer.attributes.finishes_at===row.finishes_at?
      {row,refs:[[row.timer,timer],[row[output],outputState],[row.rule,ruleState]]}:null;
  };
  // The trace is an at-read run/step receipt, never current device effect.
  // Full selected scope only; normal facade State and Mini stay unchanged.
  const activityRunRows=(t,rows,now=Date.now())=>{
    if(t.route!=='brain'||!Array.isArray(rows)||rows.length>4)return null;
    const fields=['status','input','rule','action_path','started','action_dispatch','effect'];
    const result=[],seen=new Set();
    for(const row of rows){
      if(!keys(row,Object.hasOwn(row??{},'resolved_targets')?[...fields,'resolved_targets']:fields)||row.status!=='confirmed_run'||
         typeof row.input!=='string'||!/^(binary_sensor|sensor)\.[a-z0-9_]{1,128}$/.test(row.input)||!allowed.has(row.input)||
         typeof row.rule!=='string'||!/^automation\.[a-z0-9_]{1,128}$/.test(row.rule)||
         typeof row.action_path!=='string'||row.action_path.length>160||!/^action\/\d+(?:\/[a-z_0-9]+)*$/.test(row.action_path)||
         !pathStamp(row.started)||Date.parse(row.started)>now||Date.parse(row.started)<now-900000||
         row.action_dispatch!=='unconfirmed'||row.effect!=='unconfirmed')return null;
      const matches=(t.activityRules??[]).filter(rule=>rule?.entity===row.rule);
      if(matches.length!==1)return null;
      const rule=matches[0],steps=Array.isArray(rule.steps)?rule.steps.filter(step=>step?.path===row.action_path):[];
      if(!Array.isArray(rule.sources)||rule.sources.length>64||!rule.sources.some(source=>['state','numeric_state'].includes(source?.kind)&&source.entity===row.input)||
         !Array.isArray(rule.steps)||rule.steps.length>64||steps.length!==1)return null;
      const targets=Object.hasOwn(row,'resolved_targets')?row.resolved_targets:[];
      if(!Array.isArray(targets)||targets.length>8||new Set(targets).size!==targets.length||targets.some(id=>typeof id!=='string'||!/^(light|switch|climate|fan|cover|media_player|vacuum|scene)\.[a-z0-9_]{1,128}$/.test(id)))return null;
      const key=JSON.stringify([row.started,row.input,row.rule,row.action_path]);if(seen.has(key))return null;seen.add(key);
      // Do not widen the selected map or expose another zone's readable trace target.
      const resolved=targets.filter(id=>allowed.has(id)&&Array.isArray(steps[0].targets)&&steps[0].targets.includes(id));
      result.push({status:row.status,input:row.input,rule:row.rule,action_path:row.action_path,started:row.started,
        action_dispatch:row.action_dispatch,effect:row.effect,resolved_targets:resolved});
    }
    return result.sort((a,b)=>Date.parse(b.started)-Date.parse(a.started));
  };
  const activityMarker=row=>JSON.stringify([row.state,row.last_changed??null,row.last_updated,row.context?.id,row.attributes?.finishes_at??null,
    Object.hasOwn(row.attributes??{},'restored')?row.attributes.restored:null,Object.hasOwn(row.attributes??{},'assumed_state')?row.attributes.assumed_state:null]);
  const getBorrowedBrainActivity=(args={})=>{
    const t=readScope,p=t?.activity;try{
      if(!activityAccess(t,args))return null;
      if(!activityCurrent(t)||!p||performance.now()>=p.until||!p.paths.every(w=>Date.parse(w.row.finishes_at)>Date.now()&&
         pathWitness(t,w.row)&&w.refs.every(([id,ref,marker])=>basis.root.hass.states?.[id]===ref&&activityMarker(ref)===marker))){if(t.activity===p)t.activity=null;return null;}
      const states={};for(const w of p.paths)for(const [id,ref] of w.refs)states[id]={entity_id:id,state:ref.state,last_updated:ref.last_updated,context:{id:ref.context.id},...(id.startsWith('automation.')?{last_changed:ref.last_changed}:{}),attributes:id.startsWith('timer.')?{finishes_at:ref.attributes.finishes_at}:{}};
      return {paths:p.paths.map(w=>({...w.row,timer_identity:{...w.row.timer_identity}})),states,...(t.route==='brain'?{runs:p.runs?.map(row=>({...row,resolved_targets:[...row.resolved_targets]}))??null}:{})};
    }catch{if(t&&t.activity===p)t.activity=null;return null;}
  };
  // Markers only wake the exact trace reader; they never create a path.
  // One existing selected-state probe coalesces actual new timer contexts and
  // renews a still-current positive receipt before its bounded lease expires.
  const activityTimerMarkers=t=>{
    const markers=new Map(),source=basis.root.hass.states;
    for(const id of t.activityTimers?.keys()??[]){
      const row=activityState(source,id,'active');
      if(row&&Object.hasOwn(row.attributes,'finishes_at')&&pathDeadline(row.attributes.finishes_at)&&Date.parse(row.attributes.finishes_at)>Date.now())
        markers.set(id,JSON.stringify([row.context.id,row.attributes.finishes_at]));
    }
    return markers;
  };
  // Existing local probe only. A newer last_triggered marker wakes the same
  // selected trace read; it is not itself a run receipt or causality proof.
  const activityRuleMarkers=t=>{
    const markers=new Map(),source=basis.root.hass.states,rows=t.activityRules??[];
    if(t.route!=='brain'||!Array.isArray(rows)||rows.length>64)return markers;
    for(const rule of rows){
      const id=rule?.entity;
      if(typeof id!=='string'||!/^automation\.[a-z0-9_]{1,128}$/.test(id)||rows.filter(other=>other?.entity===id).length!==1||
         !Array.isArray(rule.sources)||!rule.sources.some(row=>['state','numeric_state'].includes(row?.kind)&&allowed.has(row.entity))||
         !Array.isArray(rule.steps)||!rule.steps.length)continue;
      const state=activityState(source,id,'on');if(!state||!Object.hasOwn(state.attributes,'last_triggered'))continue;
      const at=state.attributes.last_triggered;
      const raw=state.attributes.current,count=Object.hasOwn(state.attributes,'current')&&Number.isInteger(raw)&&raw>=0?raw:null;
      if(at===null||pathStamp(at)&&Date.parse(at)<=Date.now())markers.set(id,JSON.stringify([at,count]));
    }
    return markers;
  };
  const activityWake=(t,args)=>{
    const ruleMarkers=activityRuleMarkers(t);
    if(!t.ruleMarkers){t.ruleMarkers=ruleMarkers;t.pendingRuleMarkers=new Map();}
    const markerTime=value=>{const [stamp]=JSON.parse(value);return stamp===null?-Infinity:Date.parse(stamp);};
    if(!t.ruleHighWater)t.ruleHighWater=new Map([...t.ruleMarkers].map(([id,value])=>[id,markerTime(value)]));
    if(!t.ruleAwaitingCompletion)t.ruleAwaitingCompletion=new Map();
    for(const [id,value] of ruleMarkers){
      const time=markerTime(value),[,count]=JSON.parse(value),prior=t.ruleHighWater.get(id),previous=t.ruleMarkers.get(id);
      if(Number.isFinite(time)&&previous!==undefined&&prior!==undefined&&time>prior){
        // Core sets last_triggered at start; the sanitized run reader accepts
        // only a finished trace. When an exact stock run count is positive,
        // wait for its observed return to zero rather than poll for completion.
        if(count>0)t.ruleAwaitingCompletion.set(id,time);
        else{t.ruleAwaitingCompletion.delete(id);t.pendingRuleMarkers.set(id,value);}
      }else if(Number.isFinite(time)&&time===prior&&t.ruleAwaitingCompletion.get(id)===time&&previous!==undefined&&
        markerTime(previous)===time&&JSON.parse(previous)[1]>0&&count===0){
        t.ruleAwaitingCompletion.delete(id);t.pendingRuleMarkers.set(id,value);
      }
      t.ruleHighWater.set(id,Math.max(prior??-Infinity,time));
    }
    for(const [id,time] of t.ruleAwaitingCompletion)if(!ruleMarkers.has(id)||markerTime(ruleMarkers.get(id))!==time||
      JSON.parse(ruleMarkers.get(id))[1]===null)t.ruleAwaitingCompletion.delete(id);
    for(const [id,value] of t.pendingRuleMarkers)if(ruleMarkers.get(id)!==value)t.pendingRuleMarkers.delete(id);
    t.ruleMarkers=ruleMarkers;
    const markers=activityTimerMarkers(t);
    if(!t.timerMarkers){t.timerMarkers=markers;t.pendingTimerMarkers=new Map();}
    for(const [id,value] of markers)if(t.timerMarkers.get(id)!==value)t.pendingTimerMarkers.set(id,value);
    for(const [id,value] of t.pendingTimerMarkers)if(markers.get(id)!==value)t.pendingTimerMarkers.delete(id);
    t.timerMarkers=markers;
    const proof=getBorrowedBrainActivity(args),receipt=t.activity;
    if(borrowedBrainActivityFlights.has(basis.socket)||performance.now()<(t.activityNextAt??0))return null;
    if(!t.activityInitialAttempted)return 'initial';
    if(t.pendingTimerMarkers.size)return 'timer';
    if(t.pendingRuleMarkers.size)return 'rule';
    if(proof?.paths.length&&receipt&&!receipt.renewAttempted&&receipt.until-performance.now()<=3000&&
       proof.paths.some(row=>Date.parse(row.finishes_at)-Date.now()>3000))return 'renew';
    return null;
  };
  const readBorrowedBrainActivity=async(args={})=>{
    const t=readScope;let valid;const reason=args.reason??'manual';try{
      valid=()=>activityAccess(t,args);
      if(!['initial','timer','rule','renew','manual'].includes(reason)||!valid()||borrowedBrainActivityFlights.has(basis.socket)||performance.now()<(t.activityNextAt??0))return null;
      if(reason!=='manual'&&activityWake(t,args)!==reason)return null;
    }catch{return null;}
    const preceding=(reason==='renew'||reason==='timer'||reason==='rule')&&getBorrowedBrainActivity(args)?t.activity:null,
      wakeMarkers=reason==='timer'?new Map(t.pendingTimerMarkers):null,
      wakeRules=['initial','rule','timer'].includes(reason)?new Map(t.pendingRuleMarkers??[]):null;
    if(reason==='renew'&&preceding)preceding.renewAttempted=true;
    if(wakeMarkers)for(const id of wakeMarkers.keys())t.pendingTimerMarkers.delete(id);
    if(wakeRules)for(const id of wakeRules.keys())t.pendingRuleMarkers.delete(id);
    t.activityInitialAttempted=true;
    const flight={ticket:t,expired:false};borrowedBrainActivityFlights.set(basis.socket,flight);
    if(!preceding)t.activity=null;t.activityNextAt=performance.now()+1500;
    const currentFlight=()=>!flight.expired&&borrowedBrainActivityFlights.get(basis.socket)===flight&&valid();
    const wakeCurrent=()=>{
      if(reason==='renew')return t.activity===preceding&&!!getBorrowedBrainActivity(args);
      if(wakeMarkers){const markers=activityTimerMarkers(t);if(![...wakeMarkers].every(([id,value])=>markers.get(id)===value))return false;}
      if(wakeRules){const markers=activityRuleMarkers(t);if(![...wakeRules].every(([id,value])=>markers.get(id)===value))return false;}
      return true;
    };
    let timeout;
    const physical=(async()=>{try{
      if(!await freshActor()||!currentFlight()||!wakeCurrent())return null;
      const result=copyBorrowedTopologyResult(await send({type:'pilotsuite_single_action/brain_runs',anchor:t.anchor},t));if(!currentFlight()||!wakeCurrent()||!keys(result,['runs','active_paths'])||!Array.isArray(result.runs)||result.runs.length>4||!Array.isArray(result.active_paths)||result.active_paths.length>64)return null;
      const paths=[],seen=new Set();for(const row of result.active_paths){const w=pathWitness(t,row);if(!w)return null;const key=JSON.stringify([row.timer,row.light??row.switch]);if(seen.has(key))return null;seen.add(key);w.refs=w.refs.map(([id,ref])=>[id,ref,activityMarker(ref)]);paths.push(w);}
      if(!currentFlight()||!wakeCurrent())return null;
      t.activity={paths,runs:activityRunRows(t,result.runs),until:performance.now()+15000,renewAttempted:false};
      for(const row of paths.map(w=>w.row))if(t.pendingTimerMarkers?.get(row.timer)===JSON.stringify([row.timer_context,row.finishes_at]))t.pendingTimerMarkers.delete(row.timer);
      return getBorrowedBrainActivity(args);
    }catch{return null;}finally{if(borrowedBrainActivityFlights.get(basis.socket)===flight)borrowedBrainActivityFlights.delete(basis.socket);}})();
    try{return await Promise.race([physical,new Promise(resolve=>{timeout=setTimeout(()=>{flight.expired=true;resolve(null);},12000);})]);}finally{clearTimeout(timeout);}
  };
  const watchBorrowedBrainActivity=(args={})=>{
    const {onChange,onRetire}=args,t=readScope;const valid=()=>activityAccess(t,args);
    try{
      if(!valid()||t.activityDelivery||typeof onChange!=='function'||typeof onRetire!=='function')return null;
      if(!t.miniActivity&&!t.delivery)t.delivery=createBorrowedStateDelivery(()=>activityCurrent(t)&&readScope===t,()=>{
        const rows=new Map(),source=basis.root.hass.states;
        for(const id of allowed)rows.set(id,Object.hasOwn(source??{},id)&&source[id]?.entity_id===id?source[id]:undefined);
        for(const witness of t.activity?.paths??[])for(const [id] of witness.refs)rows.set(id,Object.hasOwn(source??{},id)&&source[id]?.entity_id===id?source[id]:undefined);
        return rows;
      });
      t.timerMarkers=activityTimerMarkers(t);t.pendingTimerMarkers=new Map();
      t.ruleMarkers=activityRuleMarkers(t);t.pendingRuleMarkers=new Map();
      const changed=()=>{const reason=activityWake(t,args);return onChange(reason);};
      let handle;const ended=()=>{if(t.activityDelivery!==handle)return;
        // The Full ticket remains one-shot; only a closed Mini render may
        // rejoin its still-current selected Zone delivery with fresh proof.
        if(t.miniActivity){t.activityDelivery=null;t.miniActivity.mountCurrent=null;t.activity=null;t.activityInitialAttempted=false;t.timerMarkers=null;t.pendingTimerMarkers=null;}
        onRetire();};
      handle=t.miniActivity?t.miniActivity.join(valid,changed,ended,true):t.delivery.join(valid,changed,ended,true);
      if(!handle)return null;t.activityDelivery=handle;return handle;
    }catch{return null;}
  };
  const brainOriginalCurrent=(t,anchor,entity)=>{try{if(!t||t.route!=='brain'||t.anchor!==anchor||!t.ownerCurrent()||t.watch?.current()!==true||t.completed.size!==2)return false;if(typeof entity==='string'&&entity.startsWith('camera.')){const proof=t.cameraOriginals?.get(entity);if(!proof)return false;if(!proof()){t.cameraOriginals.delete(entity);return false;}return true;}return t.originals?.has(entity)===true&&Object.hasOwn(basis.root.hass.states??{},entity)&&basis.root.hass.states[entity]?.entity_id===entity;}catch{return false;}};
  const canBorrowedBrainOriginal=({anchor,entity}={})=>brainOriginalCurrent(readScope,anchor,entity);
  const verifyBorrowedBrainOriginal=async({anchor,entity,isCurrent}={})=>{
   const t=readScope;
   const valid=()=>{try{return brainOriginalCurrent(t,anchor,entity)&&typeof isCurrent==='function'&&isCurrent()===true;}catch{return false;}};
   if(!valid())return false;if(!await freshActor()){retire();return false;}return valid()?{anchor,entity}:false;
  };
  const selectedRouteCurrent=(route,panel,anchor)=>view===route&&(route==='native-zones'?panel?.anchor===anchor:
   ['native-rules','native-scenes'].includes(route)&&panel?.isConnected===true&&panel.nativeView==='rules'&&panel.rulesAnchor===anchor&&panel.nativeSection===(route==='native-scenes'?'scenes':'rules'));
  const selectedZoneReadTicket=(anchor,seq,route='native-zones')=>{
   const t=readScope;if(!t)return null;if(!t.ownerCurrent()){withdraw(t);return null;}if(t.route!=='zones'||t.routeView!==route||t.anchor!==anchor||t.seq!==seq||t.watch?.current()!==true)return null;return t.admission;
  };
  const opticalRequest=(t,request)=>!!t&&t.route==='overview-zones'&&t.ownerCurrent()&&keys(request,['type','include_overview_light_summary'])&&request.type==='pilotsuite_single_action/workspace'&&request.include_overview_light_summary===true;
  const scopedOverviewFields=['light_summary','climate_summary',...Object.keys(borrowedOverviewSearchFields),'search_rooms','search_cards_partial'];
  const stripOptical=data=>Array.isArray(data?.zones)&&data.zones.some(r=>scopedOverviewFields.some(k=>Object.hasOwn(r??{},k)))?{...data,zones:data.zones.map(r=>Object.fromEntries(Object.entries(r).filter(([k])=>!scopedOverviewFields.includes(k))))}:data;
  const beginOptical=(panel,provisional=false)=>{
   const epoch=selectedEpoch;
   if(typeof stockSubscribe!=='function'||!current()||view!=='native-zones'||(provisional?nativePanel!=null:!panel||nativePanel!==panel||panel.anchor!=null))return null;
   const t={route:'overview-zones',anchor:null,panel,seq:panel?.seq,bound:!provisional,provisionalPanel:null,admission:null,onRetire:null,watch:null,ownerCurrent:()=>{
    if(!current()||view!=='native-zones'||selectedEpoch!==epoch||readScope!==t||basis.conn.subscribeMessage!==stockSubscribe)return false;
    if(t.bound)return nativePanel===t.panel&&t.panel?.anchor==null&&t.panel.seq===t.seq;
    if(nativePanel==null)return t.provisionalPanel===null;
    if(nativePanel.anchor!=null||t.provisionalPanel&&nativePanel!==t.provisionalPanel)return false;
    t.provisionalPanel=nativePanel;return true;
   }};
   readScope=t;let lane=borrowedRegistryLanes.get(basis.socket);if(!lane){lane=createBorrowedRegistryLane();borrowedRegistryLanes.set(basis.socket,lane);}
   t.watch=lane.join((callback,message,options)=>Reflect.apply(stockSubscribe,basis.conn,[callback,message,options]),t.ownerCurrent,()=>withdraw(t));return t;
  };
  const readOptical=async(t,plain,routeCurrent)=>{
   if(!t)return send(plain);
   if(!await t.watch.ready||!t.ownerCurrent()||!t.watch.current()){
    withdraw(t);if(!routeCurrent())throw Error('Zonenbestand nicht bestätigt.');return send(plain);
   }
   let data;try{data=await send({type:'pilotsuite_single_action/workspace',include_overview_light_summary:true},t);}catch(error){withdraw(t);throw error;}
   if(!routeCurrent())throw Error('Zonenbestand nicht bestätigt.');
   if(!t.ownerCurrent()||!t.watch.current()||!Array.isArray(data?.zones)||!data.zones.some(r=>['light_summary','climate_summary',...Object.keys(borrowedOverviewSearchFields)].some(field=>Array.isArray(r?.[field])&&r[field].length))&&Object.getOwnPropertyDescriptor(Object.getOwnPropertyDescriptor(data,'presence_observation')?.value??{},'basis')?.value!=='authorized_workspace_presence_anchors_only'){withdraw(t);return stripOptical(data);}
   t.admission={data,registry:basis.root.hass.entities,roster:null,spent:false};return data;
  };
  const bootstrapRead=async request=>{
   if(!initialOptical||view!=='native-zones'||nativePanel!=null||!keys(request,['type'])||request.type!=='pilotsuite_single_action/workspace')return send(request);
   const epoch=selectedEpoch,routeCurrent=()=>current()&&view==='native-zones'&&selectedEpoch===epoch&&nativePanel==null;
   const data=await readOptical(beginOptical(null,true),request,routeCurrent);initial=data;return data;
  };
  const registerBorrowedOverviewRead=({seq,data,isCurrent,onReady,onRetire}={})=>{
   const t=readScope,a=t?.admission;
   if(!t||t.route!=='overview-zones'||!t.bound||t.seq!==seq||!a||a.spent||a.data!==data||typeof isCurrent!=='function'||typeof onReady!=='function'||typeof onRetire!=='function')return false;
   let owns=false;const active=()=>readScope===t&&t.ownerCurrent()&&t.watch?.current()===true&&isCurrent()===true;
   try{if(!active())return false;
    const receipt=borrowedOverviewOpticalReceipt(a,basis,active,(sample,onChange,retire)=>{if(!active())return null;if(!t.delivery)t.delivery=createBorrowedStateDelivery(active,sample);return t.delivery.join(active,onChange,retire);},()=>withdraw(t));
    if(!receipt){withdraw(t);return false;}if(a.spent||!active()){receipt.dispose();return false;}a.spent=true;owns=true;t.onRetire=()=>{receipt.dispose();onRetire();};if(!active()){withdraw(t);return false;}onReady(Object.freeze({...receipt,dispose(){receipt.dispose();withdraw(t);}}));if(!active()){withdraw(t);return false;}return true;
   }catch{if(owns)withdraw(t);return false;}
  };
  const selectedData=async anchor=>{
   const panel=nativePanel,seq=panel?.seq,route=view;
   if(!current()||!roster.has(anchor)||!selectedRouteCurrent(route,panel,anchor)||route!=='native-zones'&&typeof stockSubscribe!=='function')return Promise.reject(Error('Zone nicht bestätigt.'));
   clearSelected();if(route!=='native-zones')initial=null;const epoch=selectedEpoch;
   const selectedCurrent=()=>current()&&selectedEpoch===epoch&&roster.has(anchor)&&nativePanel===panel&&panel.seq===seq&&selectedRouteCurrent(route,panel,anchor);
   let t=null;
   try{
    if(!await freshActor()){retire();throw Error('Home-Assistant-Sitzung nicht bestätigt.');}
    if(!selectedCurrent())throw Error('Zone nicht bestätigt.');
    const subscribe=stockSubscribe,registry=basis.root.hass.entities;
    if(typeof subscribe==='function'){
     t={route:'zones',routeView:route,anchor,panel,seq,admission:null,onRetire:null,watch:null,ownerCurrent:()=>selectedCurrent()&&readScope===t&&basis.conn.subscribeMessage===subscribe};readScope=t;
     let lane=borrowedRegistryLanes.get(basis.socket);if(!lane){lane=createBorrowedRegistryLane();borrowedRegistryLanes.set(basis.socket,lane);}
     t.watch=lane.join((callback,message,options)=>Reflect.apply(subscribe,basis.conn,[callback,message,options]),t.ownerCurrent,()=>withdraw(t));
     if(!await t.watch.ready||!t.ownerCurrent()||!t.watch.current())throw Error('Zonenbestand nicht bestätigt.');
    }
    const data=await send({type:'pilotsuite_single_action/workspace',anchor});
    if(!selectedCurrent()||t&&(!t.ownerCurrent()||!t.watch.current())||data?.zone!==roster.get(anchor)||!['on','off','unknown'].includes(data.presence))throw Error('Zone nicht bestätigt.');
    const ids=new Set([anchor]);for(const rows of [data.members,data.sensors?.items,data.readings,data.thermostats,data.vacuums,data.covers,data.scenes,data.dry_scenes])if(Array.isArray(rows))for(const row of rows)if(typeof row?.entity==='string'&&/^[a-z_]+\.[a-z0-9_]{1,248}$/.test(row.entity))ids.add(row.entity);
    if(ids.size>1024)throw Error('Zonenbestand nicht bestätigt.');
    selected=anchor;allowed=route==='native-zones'?ids:new Set([...ids].filter(id=>id===anchor||route==='native-scenes'&&/^(scene|light)\./.test(id)||route==='native-rules'&&/^(automation|input_boolean|input_number|input_select|input_text|input_datetime|timer|counter|schedule)\./.test(id)));selectedWatchRequired=!!t;
    if(t){const originals=new Map(),vacuumProofs=new Map(),sceneProofs=new Map(),sceneReadProofs=new Map();if(registry&&basis.root.hass.entities===registry){for(const [rows,domains] of [[data.members,['light','switch','media_player','fan']],[data.thermostats,['climate']]])if(Array.isArray(rows)&&rows.length<=128)for(const row of rows){const entity=row?.entity;if(typeof entity!=='string'||!domains.includes(entity.split('.')[0])||rows.filter(item=>item?.entity===entity).length!==1)continue;const entry=directStockRegistry(basis.root.hass,entity);if(entry)originals.set(entity,entry);}}
     if(registry&&basis.root.hass.entities===registry&&Array.isArray(data.vacuums)&&data.vacuums.length<=32)for(const row of data.vacuums){const proof=directVacuumProof(row,anchor);if(!proof||data.vacuums.filter(item=>item?.entity===proof.entity).length!==1)continue;const entry=directStockRegistry(basis.root.hass,proof.entity);if(entry){vacuumProofs.set(proof.entity,proof);originals.set(proof.entity,entry);}}
     if(registry&&basis.root.hass.entities===registry&&Array.isArray(data.scenes)&&data.scenes.length<=64)for(const row of data.scenes){const proof=directDashboardSceneProof(row,anchor);if(!proof||data.scenes.filter(item=>item?.entity===proof.entity).length!==1||Array.isArray(data.dry_scenes)&&data.dry_scenes.some(item=>item?.entity===proof.entity))continue;const entry=directStockRegistry(basis.root.hass,proof.entity);if(entry){sceneProofs.set(proof.entity,proof);originals.set(proof.entity,entry);}}
     if(registry&&basis.root.hass.entities===registry&&Array.isArray(data.scenes)&&data.scenes.length<=64)for(const row of data.scenes){const entity=row?.entity;if(typeof entity!=='string'||!/^scene[.][a-z0-9_]{1,128}$/.test(entity)||row.from_dashboard===true||row.dry_only===true||row.copy===true||typeof row.revision!=='string'||!/^[a-f0-9]{64}$/.test(row.revision)||!Number.isInteger(row.targets)||row.targets<1||row.targets>32||data.scenes.filter(item=>item?.entity===entity).length!==1||Array.isArray(data.dry_scenes)&&data.dry_scenes.some(item=>item?.entity===entity))continue;const entry=directStockRegistry(basis.root.hass,entity);if(entry?.platform==='homeassistant')sceneReadProofs.set(entity,Object.freeze({entity,name:row.name,revision:row.revision,targets:row.targets,entry}));}
     const mediaNotes=new Map();if(route==='native-zones')for(const [entity,entry] of originals)if(entity.startsWith('media_player.')&&allowed.has(entity))mediaNotes.set(entity,{entry,marker:mediaNoteRegistryMarker(entry),withdrawn:false});
     t.admission={data,anchor,seq,allowed,spent:false,registry,originals,mediaNotes,vacuumProofs,sceneProofs,sceneReadProofs,passiveOriginals:borrowedPassiveOriginalRows(data,anchor,ids,registry)};}
    return data;
   }catch(error){if(t)withdraw(t);throw error;}
  };
  // One private, deny-only notice on the existing owning stock socket. The
  // source's ACK witnesses admission of the presentation lease, not an
  // authorization grant or a fence for stock commands before notice delivery.
  const confirmRetirementWatch=()=>new Promise(resolve=>{
   let stopped=false,handle=null,timer;
   const remove=off=>{try{void Promise.resolve(off()).catch(()=>{});}catch{}};
   const stop=()=>{if(stopped)return;stopped=true;clearTimeout(timer);if(handle){const off=handle;handle=null;remove(off);}resolve(false);};
   cleanup.push(stop);
   const unavailable=()=>{if(!stopped)retire();};
   // The exact command emits only {revoked:true}; any other payload is also
   // denial, never a positive capability. A notice before ACK wins.
   const notice=()=>unavailable();
   const preCheck=()=>!stopped&&current();
   timer=setTimeout(unavailable,7000);
   try{
    if(typeof stockSubscribe!=='function'||!preCheck()){unavailable();return;}
    const ack=Reflect.apply(stockSubscribe,basis.conn,[notice,{type:'pilotsuite_single_action/native_workspace_retirement_watch'},{resubscribe:false,preCheck}]);
    if(!ack||typeof ack.then!=='function'){if(typeof ack==='function')remove(ack);unavailable();return;}
    void Promise.resolve(ack).then(off=>{
     if(typeof off!=='function'){unavailable();return;}
     if(!preCheck()){remove(off);unavailable();return;}
     handle=off;clearTimeout(timer);resolve(true);
    }).catch(unavailable);
   }catch{unavailable();}
  });
  try{
   if(!await freshActor()){retire();return null;}
   const cap=await M.panelCapability(bootstrapRead);
   configEntryOwned=cap.nativeEntry===true&&cap.nativeRetirementGuard===true;
   if(configEntryOwned)expectBorrowedRetirementGuard();
   if(!current()||configEntryOwned!==expectedWatch||cap.mode!=='native'||cap.legacy!==false||M.nativeBuildDiagnosis(cap.nativeStatus)!=='expected'||!updateRoster(initial)){retire();return null;}
   if(configEntryOwned&&(!await confirmRetirementWatch()||!current())){retire();return null;}
   // Denial only for a previously adopted config-entry workspace. No new
   // token, dispatcher or generic host request. A stock service is still
   // HA-owned: the last source liveness reply is not an atomic stock lease.
   const revalidateWorkspace=async(before,signal)=>{
    if(!configEntryOwned||!current()||before()!==true||signal?.aborted)return false;
    let abort;const stopped=new Promise((_,reject)=>{abort=()=>reject(Error('aborted'));signal.addEventListener('abort',abort,{once:true});});
    try{
     const reply=await Promise.race([send({type:'pilotsuite_single_action/workspace_diagnostics'}),stopped]);
     if(!current()||before()!==true||signal.aborted)return false;
     if(reply?.native_entry!==true||reply.native_retirement_guard!==true||reply.runtime_attested!==true||reply.core_version!==basis.version||M.nativeBuildDiagnosis({version:reply.integration_version,protocol:reply.native_protocol,backendBuild:reply.native_backend_build})!=='expected'){retire();return false;}
     return true;
    }catch{retire();return false;}finally{signal.removeEventListener('abort',abort);}
   };
   const callWS=async request=>{
    if(!current())throw Error('Home-Assistant-Sitzung nicht mehr bestätigt.');
    if(view==='native-styx')return readBorrowedDialog(request);
    if(['native-brain','native-settings'].includes(view)&&Object.hasOwn(request,'anchor'))return readScoped(request);
    if(['native-zones','native-rules','native-scenes'].includes(view)&&keys(request,['type','anchor'])&&request.type==='pilotsuite_single_action/workspace')return selectedData(request.anchor);
    if(keys(request,['type'])&&request.type==='pilotsuite_single_action/workspace'){
     const boot=readScope;if(initial&&boot?.route==='overview-zones'&&!boot.bound&&boot.admission?.data===initial&&view==='native-zones'&&nativePanel&&nativePanel.anchor==null&&boot.ownerCurrent()&&boot.watch?.current()===true){boot.bound=true;boot.panel=nativePanel;boot.seq=nativePanel.seq;boot.admission.roster=new Map(roster);const data=initial;initial=null;return data;}
     if(initial)initial=stripOptical(initial);clearSelected();const epoch=selectedEpoch;const panel=nativePanel,seq=panel?.seq;const route=view;const overviewCurrent=()=>current()&&borrowedReadRoutes.has(route)&&view===route&&selectedEpoch===epoch&&nativePanel===panel&&panel?.seq===seq;
     if(!overviewCurrent())throw Error('Zonenbestand nicht bestätigt.');if(initial){const data=initial;initial=null;return data;}
     if(!await freshActor()){retire();throw Error('Home-Assistant-Sitzung nicht bestätigt.');}
     if(!overviewCurrent())throw Error('Zonenbestand nicht bestätigt.');const t=route==='native-zones'&&panel?.anchor==null?beginOptical(panel):null;const data=t?await readOptical(t,request,overviewCurrent):await send(request);if(!overviewCurrent())throw Error('Zonenbestand nicht bestätigt.');initial=null;if(!updateRoster(data)){withdraw(t);throw Error('Zonenbestand nicht bestätigt.');}if(t?.admission&&readScope===t)t.admission.roster=new Map(roster);return data;
    }
    throw Error('Diese Funktion ist in der bestehenden Sitzung noch nicht verfügbar.');
   };
   const states=()=>{
    if(!current())return {};const t=readScope;if(t&&!t.ownerCurrent())withdraw(t);
    const source=basis.root.hass.states,rows={};
    for(const id of new Set([...roster.keys(),...allowed]))if(Object.hasOwn(source??{},id)&&source[id]?.entity_id===id)rows[id]=source[id];
    return rows;
   };
   const passiveOriginalCurrent=(admission,entry)=>{
    if(!admission||!entry||selectedZoneReadTicket(admission.anchor,admission.seq)!==admission||
       selected!==admission.anchor||
       admission.allowed.has(entry.entity)||admission.passiveOriginals.get(entry.entity)!==entry)return false;
    const source=basis.root.hass.states,entities=basis.root.hass.entities;if(entities!==admission.registry){admission.passiveOriginals.clear();return false;}
    const own=(v,k)=>{const d=v&&Object.getOwnPropertyDescriptor(v,k);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;};
    if(!entry.current(own(entities,entry.entity),own(entities,admission.anchor))){admission.passiveOriginals.delete(entry.entity);return false;}
    const sample=own(source,entry.entity);return !!sample&&typeof sample==='object'&&!Array.isArray(sample)&&own(sample,'entity_id')===entry.entity&&typeof own(sample,'state')==='string';
   };
   const borrowedPassiveOriginals=({anchor,seq,data}={})=>{
    const admission=selectedZoneReadTicket(anchor,seq);if(!admission||admission.data!==data)return [];
    return [...admission.passiveOriginals.values()].filter(entry=>passiveOriginalCurrent(admission,entry)).map(({entity,name,relation})=>Object.freeze({entity,name,relation}));
   };
   const verifyBorrowedPassiveOriginal=async({anchor,entity,isCurrent}={})=>{
    const admission=selectedZoneReadTicket(anchor,nativePanel?.seq),entry=admission?.passiveOriginals.get(entity);
    const valid=()=>{try{return typeof isCurrent==='function'&&isCurrent()===true&&passiveOriginalCurrent(admission,entry);}catch{return false;}};
    if(!valid())return false;
    if(!await freshActor()){retire();return false;}
    return valid()?{anchor,entity}:false;
   };
   const verifyZoneDetails=async({anchor,entity,isCurrent}={})=>{
    // Opening HA's own card is passive. The exact already-displayed entity
    // must still exist in the authenticated owning host, but no new native
    // workspace/label permission is invented for this stock HA action.
    const coverProof=()=>{if(typeof entity!=='string')return false;if(!entity.startsWith('cover.'))return true;const ticket=selectedZoneReadTicket(anchor,nativePanel?.seq),rows=ticket?.data?.covers;if(!Array.isArray(rows)||rows.length>32)return false;const matches=rows.filter(row=>row?.entity===entity);return matches.length===1&&Object.getOwnPropertyDescriptor(matches[0],'original')?.value===true;};
    const route=view;
    const valid=()=>current()&&selected===anchor&&selectedRouteCurrent(route,nativePanel,anchor)&&allowed.has(entity)&&(route==='native-zones'||route==='native-scenes'&&typeof entity==='string'&&entity.startsWith('scene.')||route==='native-rules'&&typeof entity==='string'&&/^(automation|input_boolean|input_number|input_select|input_text|input_datetime|timer|counter|schedule)\./.test(entity))&&(selectedWatchRequired?selectedZoneReadTicket(anchor,nativePanel?.seq,route)!==null:route==='native-zones'&&typeof basis.conn.subscribeMessage!=='function')&&coverProof()&&isCurrent?.()===true&&
     typeof entity==='string'&&/^[a-z_]+\.[a-z0-9_]{1,248}$/.test(entity)&&Object.hasOwn(states(),entity);
    if(!valid())return false;
    if(!await freshActor()){retire();return false;}
    return valid()?{anchor,entity}:false;
   };
   const registerBorrowedBinarySnapshot=({anchor,seq,data,isCurrent,onReady,onRetire}={})=>{
    const route=view,t=readScope,admission=selectedZoneReadTicket(anchor,seq,route);
    if(!['native-zones','native-rules','native-scenes'].includes(route)||route!=='native-zones'&&data!==undefined||!t||!admission||admission.spent||typeof isCurrent!=='function'||typeof onReady!=='function'||typeof onRetire!=='function')return false;
    let owns=false;try{if(isCurrent()!==true||data!==undefined&&data!==admission.data)return false;const active=()=>selectedZoneReadTicket(anchor,seq,route)===admission&&isCurrent()===true;const receipt=data===undefined?null:borrowedReportReceipt(admission,basis,active,(onChange,onRetire)=>joinBorrowedStateDelivery(t,active,onChange,onRetire));if(data!==undefined&&!receipt)return false;if(admission.spent||selectedZoneReadTicket(anchor,seq,route)!==admission){receipt?.dispose();return false;}admission.spent=true;owns=true;t.onRetire=()=>{receipt?.dispose();onRetire();};if(!active()){withdraw(t);return false;}
     // An admitted selected room without a sensor-report receipt still has
     // its own anchor in the existing State delivery. No report capability,
     // new transport, registry watch or separate polling lane is granted.
     let presence=null;
     if(!receipt&&route==='native-zones'){
      const registry=admission.registry,row=registry&&Object.hasOwn(registry,anchor)?registry[anchor]:null;
      const visual=admission.data.visual_id,ownerId=typeof visual==='string'&&/^registry:[a-f0-9]{32}$/.test(visual)?visual.slice(9):null;
      const sensors=admission.data.sensors,items=sensors?.items;
      const empty=()=>admission.data.sensors===sensors&&!!sensors&&Object.hasOwn(sensors,'truncated')&&sensors.truncated===false&&Object.hasOwn(sensors,'items')&&sensors.items===items&&Array.isArray(items)&&items.length===0&&Reflect.ownKeys(items).length===1;
      const marker=r=>JSON.stringify([r.entity_id,r.id,r.registry_id,r.device_id,r.area_id,r.platform,r.disabled_by,r.hidden_by,r.disabled,r.hidden,Array.isArray(r.labels)?[...r.labels].sort():null]);
      const initial=row?marker(row):null;let withdrawn=false,taken=false;
      const valid=()=>{try{if(!withdrawn&&active()&&empty()&&ownerId&&admission.data.visual_id===visual&&admission.allowed.has(anchor)&&basis.root.hass.entities===registry&&row&&Object.hasOwn(registry,anchor)&&registry[anchor]===row&&row.entity_id===anchor&&['id','registry_id'].every(key=>!Object.hasOwn(row,key)||row[key]===ownerId)&&(!Array.isArray(row.labels)||row.labels.includes('habitus_zone'))&&!row.disabled_by&&!row.hidden_by&&row.disabled!==true&&row.hidden!==true&&marker(row)===initial)return true;}catch{}withdrawn=true;return false;};
      presence=Object.freeze({current:entity=>entity===anchor&&valid(),watchState(onChange,onRetire){if(taken||!valid())return null;taken=true;return joinBorrowedStateDelivery(t,valid,onChange,onRetire);}});
     }
     onReady(receipt,presence);if(!active()){withdraw(t);return false;}return true;}catch{if(owns)withdraw(t);return false;}
   };
   const joinBorrowedStateDelivery=(t,isCurrent,onChange,onRetire,probe=false)=>{
    const admission=t&&readScope===t&&selectedZoneReadTicket(t.anchor,t.seq,t.routeView);if(!admission)return null;
    if(!t.delivery)t.delivery=createBorrowedStateDelivery(()=>readScope===t&&selectedZoneReadTicket(t.anchor,t.seq,t.routeView)===admission,()=>{
     const rows=new Map(),source=basis.root.hass.states;
     for(const id of admission.allowed)rows.set(id,Object.hasOwn(source??{},id)&&source[id]?.entity_id===id?source[id]:undefined);
     return rows;
    });
    return t.delivery.join(isCurrent,onChange,onRetire,probe);
   };
   // Mini uses the already current selected Zone ticket. Its exact
   // structural pair does not replace admission or grant State/Original/control.
   // Only its private completed mount may reuse the selected Brain trace lane;
   // registry watch and local delivery remain shared with selected cards.
   const beginBorrowedMini=({anchor,seq,data,isCurrent,onRetire}={})=>{
    const t=readScope,admission=selectedZoneReadTicket(anchor,seq),overview=miniOverview;
    try{if(!t||!admission||admission.data!==data||admission.spent!==true||admission.miniSpent||selected!==anchor||basis.root.hass.entities!==admission.registry||typeof isCurrent!=='function'||isCurrent()!==true||typeof onRetire!=='function'||borrowedMiniFlights.has(basis.socket))return null;}catch{return null;}
    const client={},flight={client,expired:false};let stopped=false,receipt=null,delivery=null;
    const live=()=>{try{return !stopped&&readScope===t&&selectedZoneReadTicket(anchor,seq)===admission&&admission.miniClient===client&&selected===anchor&&basis.root.hass.entities===admission.registry&&isCurrent()===true;}catch{return false;}};
    const active=()=>live()&&receipt!==null;
    const stop=()=>{if(stopped)return;stopped=true;receipt=null;if(admission.miniClient===client)admission.miniClient=null;if(t.miniActivity?.client===client){t.activityDelivery?.stop();t.miniActivity=null;t.activity=null;}const handle=delivery;try{handle?.stop();}catch{}delivery=null;try{onRetire();}catch{}};
    admission.miniSpent=true;admission.miniClient=client;borrowedMiniFlights.set(basis.socket,flight);
    const check=()=>!flight.expired&&borrowedMiniFlights.get(basis.socket)===flight&&live();
    const entity=id=>typeof id==='string'&&/^[a-z_]+\.[a-z0-9_]{1,248}$/.test(id),name=value=>typeof value==='string'&&!!value.trim()&&value.length<=512;
    const list=(value,max)=>Array.isArray(value)&&value.length<=max;
    const entityRows=(rows,max,pattern=null)=>list(rows,max)&&rows.every(row=>row&&entity(row.entity)&&(!pattern||pattern.test(row.entity))&&name(row.name));
    const idRows=(rows,max,pattern=null)=>list(rows,max)&&rows.every(id=>entity(id)&&(!pattern||pattern.test(id)));
    const project=(rawScope,rawGraph)=>{
     const scope=copyBorrowedTopologyResult(rawScope),graph=copyBorrowedTopologyResult(rawGraph),devices=scope?.device_scope;
     if(scope?.zone!==roster.get(anchor)||!['on','off','unknown'].includes(scope.presence)||!entityRows(scope.members,1024)||!entityRows(scope.sensors?.items,512,/^(sensor|binary_sensor)\./)||typeof scope.sensors.truncated!=='boolean'||
        !devices||!list(devices.devices,1024)||devices.devices.some(row=>typeof row?.id!=='string'||!row.id||row.id.length>160||!name(row.name)||!idRows(row.entities,1024))||!idRows(devices.players,16,/^media_player\./)||!idRows(devices.cameras,16,/^camera\./)||!idRows(devices.standalone??[],1024)||
        !list(graph?.rules,64)||graph.rules.some(rule=>typeof rule?.entity!=='string'||!/^automation\.[a-z0-9_]{1,128}$/.test(rule.entity)||!name(rule.name)||!list(rule.sources,64)||!list(rule.targets,64)||!list(rule.steps??[],64)||!list(rule.conditions??[],16)))return null;
     // Structural rows and the exact bounded passive timer proof used by
     // Full Brain only. No capability, command or raw stock State is copied.
     const result={zone:scope.zone,members:scope.members,sensors:scope.sensors,device_scope:{devices:devices.devices,players:devices.players,cameras:devices.cameras,standalone:devices.standalone??[]}};
     const activityTimers=activityTimerScope(scope,anchor);
     if(activityTimers.size){result.device_scope.passive_original_timers=devices.passive_original_timers;result.device_scope.passive_timer_identities=devices.passive_timer_identities;}
     for(const key of ['scenes','thermostats','vacuums','covers','rule_parameters'])if(list(scope[key],key==='rule_parameters'?32:128))result[key]=scope[key];
     for(const key of ['visual_id','visual_instance_id','visual_slot_mapping'])if(Object.hasOwn(scope,key))result[key]=scope[key];
     return {scope:result,graph:{rules:graph.rules},overview:overview&&miniOverview===overview?copyBorrowedTopologyResult(overview):null};
    };
    let timer;
    const physical=(async()=>{try{
     if(!await freshActor()){if(live())retire();return null;}if(!check())return null;
     const pair=await Promise.allSettled([
      Promise.resolve().then(()=>{if(!check())throw Error('Mini-Brain nicht bestätigt.');return Reflect.apply(basis.send,basis.conn,[{type:'pilotsuite_single_action/workspace',anchor,include_device_scope:true,include_rule_parameters:true}]);}),
      Promise.resolve().then(()=>{if(!check())throw Error('Mini-Brain nicht bestätigt.');return Reflect.apply(basis.send,basis.conn,[{type:'pilotsuite_single_action/brain_topology',anchor}]);})]);
     if(!check()||pair.some(row=>row.status!=='fulfilled'))return null;
     const result=project(pair[0].value,pair[1].value);if(!result||!check())return null;
     const timers=activityTimerScope(result.scope,anchor);
     if(timers.size){
      // A timer without an eligible configured source and output is not
      // reason to query traces on an automatically mounted Mini.
      const ids=new Set([anchor]);for(const rows of [result.scope.members,result.scope.sensors.items])for(const row of rows)if(admission.allowed.has(row.entity))ids.add(row.entity);
      const used=new Set();
      for(const rule of result.graph.rules)if(result.graph.rules.filter(row=>row.entity===rule.entity).length===1&&
        rule.sources.some(row=>['state','numeric_state'].includes(row?.kind)&&ids.has(row.entity)&&/^(sensor|binary_sensor)\./.test(row.entity)&&rule.sources.filter(other=>other?.entity===row.entity).length===1)&&
        rule.targets.some(id=>ids.has(id)&&/^(light|switch)\./.test(id)&&rule.targets.filter(other=>other===id).length===1)&&
        Array.isArray(rule.timer_targets)&&rule.timer_targets.length<=64)
        for(const timer of rule.timer_targets)if(timers.has(timer)&&rule.timer_targets.filter(id=>id===timer).length===1)used.add(timer);
      if(used.size){t.activityTimers=new Map([...timers].filter(([id])=>used.has(id)));t.activityRules=result.graph.rules;t.miniActivity={client,current:active,entities:ids,mountCurrent:null,join:(...args)=>joinBorrowedStateDelivery(t,...args)};}
     }
     receipt=result;return copyBorrowedTopologyResult(result);
    }catch{return null;}finally{if(borrowedMiniFlights.get(basis.socket)===flight)borrowedMiniFlights.delete(basis.socket);}})();
    const ready=Promise.race([physical,new Promise(resolve=>{timer=setTimeout(()=>{flight.expired=true;resolve(null);},12000);})]).then(result=>{clearTimeout(timer);if(!result||!active()){stop();return null;}return result;},()=>{clearTimeout(timer);stop();return null;});
    const activityAvailable=()=>active()&&t.miniActivity?.client===client;
    const activityArgs=args=>({...args,anchor,seq,mini:client});
    return {ready,current:active,stop,snapshot(){return active()?copyBorrowedTopologyResult(receipt):null;},activityAvailable,
      readActivity(args={}){return activityAvailable()&&t.activityDelivery?readBorrowedBrainActivity(activityArgs(args)):null;},
      getActivity(args={}){return activityAvailable()&&t.activityDelivery?getBorrowedBrainActivity(activityArgs(args)):null;},
      watchActivity(args={}){
       if(!activityAvailable()||t.activityDelivery||typeof args.isCurrent!=='function')return null;
       t.miniActivity.mountCurrent=args.isCurrent;const next=watchBorrowedBrainActivity(activityArgs(args));
       if(!next)t.miniActivity.mountCurrent=null;return next;
      },watchState(onChange){
     if(!active()||delivery||typeof onChange!=='function')return null;
     const local={stop:null};let joined=null;
     const release=()=>{if(delivery!==local)return;delivery=null;joined?.stop();};
     local.stop=release;delivery=local;
     joined=joinBorrowedStateDelivery(t,active,()=>delivery===local&&active()&&onChange()!==false,()=>{if(delivery===local){delivery=null;stop();}});
     if(!joined||!active()){release();stop();return null;}return local;
    }};
   };
   const readBorrowedHistory=async({anchor,seq,rows,isCurrent}={})=>{
    const admission=selectedZoneReadTicket(anchor,seq);
    const active=()=>{try{return !!admission&&selectedZoneReadTicket(anchor,seq)===admission&&selected===anchor&&typeof isCurrent==='function'&&isCurrent()===true&&basis.root.hass.entities===admission.registry;}catch{return false;}};
    return readAdmittedHistory({anchor,rows,admission,active});
   };
   const canOpenBorrowedBrainZone=({anchor,seq,isCurrent}={})=>{
    const ticket=selectedZoneReadTicket(anchor,seq);
    try{return !!ticket&&selected===anchor&&typeof isCurrent==='function'&&isCurrent()===true&&selectedZoneReadTicket(anchor,seq)===ticket&&selected===anchor;}catch{return false;}
   };
   const readBorrowedScene=async request=>{
    const kind=request?.kind,anchor=request?.anchor,seq=request?.seq,entity=request?.entity,isCurrent=request?.isCurrent,compareOnly=kind==='capture_compare',capture=kind==='capture'||compareOnly;
    if(!['capture','capture_compare','difference','preview','catalog'].includes(kind)||!keys(request,capture||kind==='catalog'?['kind','anchor','seq','isCurrent']:['kind','anchor','seq','isCurrent','entity'])||typeof isCurrent!=='function')return null;
    const route=view;if(!['native-zones','native-scenes'].includes(route))return null;
    const admission=selectedZoneReadTicket(anchor,seq,route),proof=['difference','preview'].includes(kind)?admission?.sceneReadProofs.get(entity):null;
    const exact=()=>{try{return !!admission&&selectedZoneReadTicket(anchor,seq,route)===admission&&selected===anchor&&basis.root.hass.entities===admission.registry&&isCurrent()===true&&(capture||kind==='catalog'&&admission.data.managed_scene_catalog===true||!!proof&&directStockRegistry(basis.root.hass,entity)===proof.entry&&basis.root.hass.states?.[entity]?.entity_id===entity);}catch{return false;}};
    if(!exact()||borrowedSceneReadFlights.has(basis.socket))return null;
    const sceneState=kind==='preview'?basis.root.hass.states?.[entity]:null,previewVersion=kind==='preview'?{}:null,previewStarted=performance.now();
    if(previewVersion){if(!sceneState||sceneState.state==='unavailable'||sceneState.attributes?.restored||sceneState.attributes?.assumed_state)return null;admission.sceneActivationVersion=previewVersion;}
    const previewCurrent=()=>!previewVersion||admission.sceneActivationVersion===previewVersion&&basis.root.hass.states?.[entity]===sceneState;
    const lights=new Set([...admission.originals.keys()].filter(id=>id.startsWith('light.'))),flight={};
    const own=(row,key)=>{const entry=row&&typeof row==='object'&&Object.getOwnPropertyDescriptor(row,key);return entry?.enumerable===true&&Object.hasOwn(entry,'value')?entry.value:undefined;};
    const leaf=id=>typeof id==='string'&&lights.has(id)&&directStockRegistry(basis.root.hass,id)===admission.originals.get(id)&&basis.root.hass.states?.[id]?.entity_id===id;
    const name=value=>typeof value==='string'&&value.trim()&&value.length<=160&&!/[\x00-\x1f\x7f]/.test(value);
    const state=value=>{if(keys(value,['state'])&&value.state==='off')return true;if(value?.state!=='on')return false;const mode=value.color_mode;if(mode==='onoff')return keys(value,['state','color_mode']);if(!Number.isInteger(value.brightness)||value.brightness<1||value.brightness>255)return false;const fields=['state','color_mode','brightness'];if(['brightness','white'].includes(mode))return keys(value,fields);if(mode==='color_temp')return keys(value,[...fields,'color_temp_kelvin'])&&Number.isInteger(value.color_temp_kelvin)&&value.color_temp_kelvin>=1&&value.color_temp_kelvin<=20000;const ranges={hs:['hs_color',[360,100]],xy:['xy_color',[1,1]],rgb:['rgb_color',[255,255,255]],rgbw:['rgbw_color',[255,255,255,255]],rgbww:['rgbww_color',[255,255,255,255,255]]};if(!Object.hasOwn(ranges,mode))return false;const [key,max]=ranges[mode],v=value[key];return keys(value,[...fields,key])&&Array.isArray(v)&&v.length===max.length&&v.every((n,i)=>Number.isFinite(n)&&n>=0&&n<=max[i]&&(['hs','xy'].includes(mode)||Number.isInteger(n)));};
    const status=(a,b)=>{if(a===null||!Object.keys(b).length)return 'unknown';if(a.state!==b.state)return 'changed';if(Object.keys(b).some(k=>!Object.hasOwn(a,k)))return 'unknown';return Object.keys(b).every(k=>JSON.stringify(a[k])===JSON.stringify(b[k]))?'unchanged':'changed';};
    const captureVersion=kind==='capture'?{}:null;if(captureVersion)admission.sceneCaptureVersion=captureVersion;
    borrowedSceneReadFlights.set(basis.socket,flight);
    try{
     if(!await freshActor()){retire();return null;}if(!exact()||!previewCurrent())return null;
     const payload=capture?{type:'pilotsuite_single_action/scene_capture_preview',anchor}:kind==='catalog'?{type:'pilotsuite_single_action/managed_scene_catalog',anchor}:{type:kind==='preview'?'pilotsuite_single_action/scene_preview':'pilotsuite_single_action/scene_difference',anchor,entity,revision:proof.revision};
     const answer=await Reflect.apply(basis.send,basis.conn,[payload]);if(!exact()||!previewCurrent())return null;
     if(kind==='catalog'){
      const payload=copyBorrowedTopologyResult(answer);if(!keys(payload,['schema','authorized','actor','anchor','status','rows'])||payload.schema!=='pilotsuite/managed-scene-catalog/1'||payload.authorized!==true||payload.actor!==basis.actor||payload.anchor!==anchor||payload.status!=='available'||!Array.isArray(payload.rows)||payload.rows.length>128)return null;
      const ids=new Set(),uids=new Set();for(const row of payload.rows){
       if(!keys(row,['zone','uid','entity','name'])||row.zone!==anchor||!/^pilotsuite_[a-f0-9]{32}$/.test(row.uid??'')||!/^scene[.][a-z0-9_]{1,248}$/.test(row.entity??'')||!name(row.name)||row.name.length>120||ids.has(row.entity)||uids.has(row.uid))return null;
       const entry=directStockRegistry(basis.root.hass,row.entity),sample=basis.root.hass.states?.[row.entity],attrs=sample?.attributes;
       if(entry?.platform!=='pilotsuite_single_action'||Object.hasOwn(entry,'unique_id')&&entry.unique_id!==row.uid||sample?.entity_id!==row.entity||typeof sample.state!=='string'||sample.state==='unavailable'||!attrs||typeof attrs!=='object'||Array.isArray(attrs)||['restored','assumed_state'].some(k=>k in attrs&&(!Object.hasOwn(attrs,k)||attrs[k]!==false)))return null;
       ids.add(row.entity);uids.add(row.uid);
      }
      return exact()?payload:null;
     }
     const comparison=kind==='preview'?own(answer,'comparison'):answer;
     const raw=own(comparison,'rows');if(!Array.isArray(raw)||raw.length>(capture?128:32))return null;
     const rows=copyBorrowedTopologyResult(raw),seen=new Set();
     if(capture){
      const excluded=own(answer,'excluded');if(own(answer,'anchor')!==anchor||!Number.isInteger(excluded)||excluded<0||excluded>128||rows.length+excluded>128)return null;
      for(const row of rows){if(!keys(row,['entity','name','state'])||!leaf(row.entity)||seen.has(row.entity)||!name(row.name)||!state(row.state))return null;seen.add(row.entity);}
      if(!exact())return null;
      const result={anchor,rows,excluded,writable:false};
      // Draft comparison uses the same scoped read but cannot rotate or
      // mint the independent immutable writable snapshot/client.
      if(compareOnly)return result;
      const capability=own(answer,'managed_save');
      let offered=null;try{offered=copyBorrowedTopologyResult(capability);}catch{}
      if(!rows.length||own(answer,'writable')!==true||!keys(offered,['schema','authorized','anchor','actor'])||offered.schema!=='pilotsuite/managed-scene-save/1'||offered.authorized!==true||offered.anchor!==anchor||offered.actor!==basis.actor)return result;
      // The enrollment capability authorizes no generic command. Only this
      // exact capture owns a native prepare receipt and one deliberate save.
      const captured=new Map(rows.map(row=>[row.entity,JSON.parse(JSON.stringify(row.state))]));
      const token=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{32}$/.test(value),uid=value=>typeof value==='string'&&/^pilotsuite_[a-f0-9]{32}$/.test(value);
      const sameState=(a,b)=>state(b)&&keys(b,Object.keys(a))&&Object.keys(a).every(k=>JSON.stringify(a[k])===JSON.stringify(b[k]));
      const closedAsk=(value,fields)=>{if(!value||typeof value!=='object'||Array.isArray(value)||Reflect.ownKeys(value).length!==fields.length)return null;const pairs=[];for(const field of fields){const d=Object.getOwnPropertyDescriptor(value,field);if(!d?.enumerable||!Object.hasOwn(d,'value'))return null;pairs.push([field,d.value]);}return Object.fromEntries(pairs);};
      const dense=values=>{if(!Array.isArray(values)||values.length<1||values.length>128||Reflect.ownKeys(values).length!==values.length+1)return null;const selected=[];for(let i=0;i<values.length;i++){const d=Object.getOwnPropertyDescriptor(values,String(i));if(!d?.enumerable||!Object.hasOwn(d,'value')||typeof d.value!=='string')return null;selected.push(d.value);}return selected;};
      const currentCapture=()=>exact()&&admission.sceneCaptureVersion===captureVersion;
      let prepared=null;
      const perform=async(type,fields,valid,project,beforeSend=()=>true)=>{
       if(!currentCapture()||!valid()||borrowedSceneReadFlights.has(basis.socket))return null;
       const operation={};borrowedSceneReadFlights.set(basis.socket,operation);
       try{if(!await freshActor()){retire();return null;}if(!currentCapture()||!valid()||!beforeSend())return null;
        const raw=await Reflect.apply(basis.send,basis.conn,[{type:'pilotsuite_single_action/'+type,anchor,...fields}]);
        if(!currentCapture()||!valid())return null;return project(copyBorrowedTopologyResult(raw));
       }catch{return null;}finally{if(borrowedSceneReadFlights.get(basis.socket)===operation)borrowedSceneReadFlights.delete(basis.socket);}
      };
      const selectedCurrent=ids=>ids.every(id=>captured.has(id)&&leaf(id));
      result.writable=true;result.managed=Object.freeze({
       async prepare(ask){
        ask=closedAsk(ask,['anchor','name','selected']);if(!ask||ask.anchor!==anchor||typeof ask.name!=='string'||!ask.name.trim()||ask.name.trim()!==ask.name||ask.name.length>120||/[\x00-\x1f\x7f]/.test(ask.name))return null;
        const chosen=dense(ask.selected),name=ask.name;if(!chosen||new Set(chosen).size!==chosen.length||!selectedCurrent(chosen)||!currentCapture()||borrowedSceneReadFlights.has(basis.socket))return null;
        prepared=null;const started=performance.now(),valid=()=>selectedCurrent(chosen);
        return perform('managed_scene_prepare',{name,selected:chosen},valid,response=>{
         if(!keys(response,['status','anchor','receipt','seconds','name','selected','rows'])||response.status!=='ready'||response.anchor!==anchor||!token(response.receipt)||response.seconds!==30||response.name!==name||!Array.isArray(response.selected)||response.selected.length!==chosen.length||!Array.isArray(response.rows)||response.rows.length!==chosen.length||!chosen.every((id,i)=>response.selected[i]===id&&keys(response.rows[i],['entity','state'])&&response.rows[i].entity===id&&sameState(captured.get(id),response.rows[i].state))||performance.now()>=started+30000)return null;
         prepared={receipt:response.receipt,selected:chosen,deadline:started+30000,spent:false,uid:null};
         return response;
        });
       },
       async submit(ask){
        const job=prepared;ask=closedAsk(ask,['anchor','receipt','confirmed']);if(!ask||ask.anchor!==anchor||ask.confirmed!==true||!job||ask.receipt!==job.receipt||job.spent||performance.now()>=job.deadline||!selectedCurrent(job.selected)||!currentCapture())return null;
        // Exact acknowledged review, but another scoped read owns the physical
        // flight. No write can have been sent: retire this local receipt and
        // require a new preview, not an unresolvable uncertain storage status.
        if(borrowedSceneReadFlights.has(basis.socket)){prepared=null;return {status:'unavailable'};}
        job.spent=true;const valid=()=>prepared===job&&selectedCurrent(job.selected);
        return perform('managed_scene_confirm',{receipt:job.receipt,confirmed:true},valid,response=>{
         if(!(keys(response,['status'])||keys(response,['status','sceneUid']))||!['stored_registration_pending','storage_unconfirmed','refresh_required','unavailable'].includes(response.status))return null;
         if(response.status==='stored_registration_pending'&&!uid(response.sceneUid)||response.sceneUid!=null&&!uid(response.sceneUid))return null;
         if(uid(response.sceneUid))job.uid=response.sceneUid;return response;
        },()=>performance.now()<job.deadline);
       },
       async read(ask){
        const job=prepared;ask=closedAsk(ask,['anchor','receipt','sceneUid']);if(!ask||ask.anchor!==anchor||!job||!job.spent||ask.receipt!==job.receipt||(ask.sceneUid??null)!==job.uid||!selectedCurrent(job.selected))return null;
        return perform('managed_scene_status',{receipt:job.receipt},()=>prepared===job&&selectedCurrent(job.selected),response=>{
         if(keys(response,['status'])&&response.status==='unavailable')return response;
         if(!['available','stored_registration_pending','storage_unconfirmed'].includes(response?.status)||!keys(response,response.status==='available'?['status','anchor','receipt','sceneUid','entity']:['status','anchor','receipt','sceneUid'])||response.anchor!==anchor||response.receipt!==job.receipt||!uid(response.sceneUid)||job.uid!==null&&job.uid!==response.sceneUid||response.status==='available'&&!/^scene[.][a-z0-9_]{1,248}$/.test(response.entity??''))return null;
         job.uid=response.sceneUid;return response;
        });
       }
      });
      return result;
     }
     if(own(comparison,'entity')!==entity||own(comparison,'revision')!==proof.revision||rows.length!==proof.targets)return null;
     for(const row of rows){if(!keys(row,['entity','name','status','current','target'])||!leaf(row.entity)||seen.has(row.entity)||!name(row.name)||!['unknown','changed','unchanged'].includes(row.status)||!(row.current===null||state(row.current))||!(keys(row.target,[])||state(row.target))||status(row.current,row.target)!==row.status)return null;seen.add(row.entity);}
     if(!exact())return null;
     const result={entity,revision:proof.revision,rows};if(kind!=='preview')return result;
     const secret=own(answer,'proof'),title=own(answer,'name'),deadline=previewStarted+10000;
     if(!previewCurrent()||typeof secret!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(secret)||!name(title)||title!==proof.name||own(answer,'targets')!==proof.targets||rows.some(row=>row.status==='unknown')||performance.now()>=deadline)return null;
     let spent=false;const activationLeaves=rows.map(row=>row.entity);
     const validPreview=()=>exact()&&previewCurrent()&&activationLeaves.every(leaf);
     const remaining=()=>!spent&&validPreview()?Math.max(0,Math.floor(deadline-performance.now())):0;
     result.activation=Object.freeze({remaining,async submit(confirmed){
      if(confirmed!==true||spent||remaining()<=0||borrowedSceneReadFlights.has(basis.socket))return null;
      spent=true;const operation={};borrowedSceneReadFlights.set(basis.socket,operation);
      try{if(!await freshActor()){retire();return null;}if(!validPreview()||performance.now()>=deadline)return null;
       const answer=await Reflect.apply(basis.send,basis.conn,[{type:'pilotsuite_single_action/confirm',proof:secret}]);
       if(!exact()||admission.sceneActivationVersion!==previewVersion||own(answer,'status')!=='submitted')return null;return {status:'submitted'};
      }catch{return null;}finally{if(borrowedSceneReadFlights.get(basis.socket)===operation)borrowedSceneReadFlights.delete(basis.socket);}
     }});return result;
    }catch{return null;}finally{if(borrowedSceneReadFlights.get(basis.socket)===flight)borrowedSceneReadFlights.delete(basis.socket);}
   };
   // Display-only currentness for an already admitted member. No State,
   // registry metadata, authority or new wire request is granted here.
   const borrowedMediaNoteWitness=({anchor,seq,entity}={})=>{
    const ticket=selectedZoneReadTicket(anchor,seq),proof=ticket?.mediaNotes.get(entity);
    if(!proof||proof.withdrawn)return null;
    const exact=()=>{try{const hass=basis.root.hass,entry=directStockRegistry(hass,entity);if(!proof.withdrawn&&selectedZoneReadTicket(anchor,seq)===ticket&&selected===anchor&&ticket.allowed.has(entity)&&hass.entities===ticket.registry&&entry===proof.entry&&mediaNoteRegistryMarker(entry)===proof.marker)return true;}catch{}proof.withdrawn=true;return false;};
    return exact()?exact:null;
   };
   // Display-only physical grouping of existing direct stock-card admissions.
   // No registry scan, new transport, control or secondary authority.
   const borrowedDeviceGroups=({anchor,seq,data}={})=>{
    const ticket=selectedZoneReadTicket(anchor,seq);
    if(!ticket||ticket.data!==data||selected!==anchor||!ticket.originals||ticket.originals.size>256||basis.root.hass.entities!==ticket.registry)return [];
    if(ticket.devicePresentationGroups)return ticket.devicePresentationGroups.filter(group=>group.current());
    const key=row=>{const d=Object.getOwnPropertyDescriptor(row??{},'device_id');return d?.enumerable===true&&Object.hasOwn(d,'value')&&typeof d.value==='string'&&/^[a-f0-9]{32}$/.test(d.value)?d.value:null;};
    const groups=new Map();
    for(const [entity,row] of ticket.originals){
     if(!/^(?:light|switch|climate|media_player|fan|vacuum)\.[a-z0-9_]{1,128}$/.test(entity)||!ticket.allowed.has(entity)||directStockRegistry(basis.root.hass,entity)!==row)continue;
     const id=key(row);if(!id)continue;const entries=groups.get(id)??[];entries.push({entity,row});groups.set(id,entries);
    }
    const result=[];
    for(const [id,entries] of groups){
     if(entries.length<2||entries.length>16)continue;
     let retired=false;
     const exact=()=>{try{if(!retired&&selectedZoneReadTicket(anchor,seq)===ticket&&selected===anchor&&basis.root.hass.entities===ticket.registry&&entries.every(({entity,row})=>ticket.allowed.has(entity)&&ticket.originals.get(entity)===row&&directStockRegistry(basis.root.hass,entity)===row&&key(row)===id))return true;}catch{}retired=true;return false;};
     if(exact())result.push(Object.freeze({id,entities:Object.freeze(entries.map(({entity})=>entity).sort()),current:exact}));
    }
    ticket.devicePresentationGroups=Object.freeze(result);return result.filter(group=>group.current());
   };
   const mountBorrowedStockControl=({anchor,entity,name,isCurrent,onMediaState}={})=>{
    const route=view;if(route!=='native-zones'&&(route!=='native-scenes'||typeof entity!=='string'||!entity.startsWith('scene.')))return null;
    const seq=nativePanel?.seq,t=readScope,ticket=selectedZoneReadTicket(anchor,seq,route);
    const valid=()=>!!ticket&&selectedZoneReadTicket(anchor,seq,route)===ticket&&selected===anchor&&basis.root.hass.entities===ticket.registry&&ticket.originals.has(entity)&&directStockRegistry(basis.root.hass,entity)===ticket.originals.get(entity)&&typeof isCurrent==='function'&&isCurrent()===true;
    return valid()?owningStockShortcuts(entity,typeof name==='string'&&name.trim()?name.slice(0,160):entity,basis,valid,entity.split('.')[0],(isCurrent,onChange,onRetire)=>joinBorrowedStateDelivery(t,isCurrent,onChange,onRetire,true),ticket.vacuumProofs?.get(entity)??ticket.sceneProofs?.get(entity)??null,configEntryOwned?revalidateWorkspace:null,entity.startsWith('media_player.')?onMediaState:null):null;
   };
   facade={beginBorrowedMini,readBorrowedScene,borrowedMediaNoteWitness,borrowedPassiveOriginals,verifyBorrowedPassiveOriginal,borrowedDeviceGroups,mountBorrowedStockControl,registerBorrowedOverviewRead,registerBorrowedBinarySnapshot,readBorrowedHistory,canOpenBorrowedBrainZone,readBorrowedBrainActivity,getBorrowedBrainActivity,watchBorrowedBrainActivity,beginBorrowedReadScope,withdrawBorrowedReadScope:clearSelected,canBorrowedBrainOriginal,verifyBorrowedBrainOriginal,connection:local,user:Object.freeze({id:basis.actor,is_admin:true}),config:Object.freeze({version:basis.version,get unit_system(){if(!current())return undefined;const units=basis.root.hass.config?.unit_system;if(!units||typeof units!=='object'||Array.isArray(units)||!Object.hasOwn(units,'temperature'))return undefined;const value=units.temperature;return Object.freeze({temperature:value==='°C'||value==='°F'?value:null});}}),get states(){return states();},callWS,verifyZoneDetails,
    panelContract:{mode:'native',legacy:false,nativeEntry:cap.nativeEntry===true,nativeLightSwagger:false,nativeStatus:cap.nativeStatus,initialZones:stripOptical({zones:cap.rows}).zones,borrowedOriginalOnly:true},retireBorrowed:retire};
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
 async function loadAppNativePanel(load=()=>import(new URL('assets/app-panel/zone-v27.js', nativeBase).href)){
  await load();
  const cls=customElements.get('ps-zone-action'),receipt=cls&&Object.getOwnPropertyDescriptor(cls,'loadedPackageIdentity')?.value,expected=M.nativeBuild;
  let loaded;try{loaded=typeof receipt==='function'?Reflect.apply(receipt,cls,[]):null;}catch{loaded=null;}
  const fields=['version','protocol','backend','frontend'];
  if(!loaded||typeof loaded!=='object'||!expected||Reflect.ownKeys(loaded).length!==fields.length||!fields.every(key=>Object.getOwnPropertyDescriptor(loaded,key)?.value===expected[key]))throw Object.assign(Error('PilotSuite-App-Paketkennung stimmt nicht überein.'),{code:'APP_PANEL_PACKAGE_MISMATCH'});
 }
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
  if(next==='native-rules'&&nativeFacade?.panelContract?.borrowedOriginalOnly===true)return nativePanel.openView('rules',{...locationHint,section:'rules'});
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
  if(next!=='native-zones'&&((!nativeFacade&&!nativeConnecting&&ingressNative&&(!borrowedReadRoutes.has(next)||!borrowedAppFrame()||borrowedAttempted))||nativeFacade?.panelContract?.borrowedOriginalOnly===true&&!borrowedReadRoutes.has(next))){
   nativeHost.replaceChildren(E('p','Diese PilotSuite-Funktion ist über die bestehende Home-Assistant-Sitzung noch nicht bestätigt.'),A('Zu den Habitus-Zonen',directAppOverview&&!borrowedNativeConfirmed&&!borrowedNativeGuardExpected?'cockpit':'native-zones'));return;
  }
  if(!nativeFacade&&!nativeConnecting&&borrowedAppFrame()&&borrowedReadRoutes.has(next)&&!borrowedAttempted){
   beginBorrowedHost(next==='native-zones'&&!locationHint?.anchor);
  }
  // An old owning document may temporarily lose its exact outer App route.
  // Its prior presentation preference cannot authorize a new borrow or turn
  // that retired document into a standalone OAuth login surface.
  const owningPresentation=borrowedAppFrame()||borrowedNativeConfirmed||borrowedNativeGuardExpected;
  if(!nativeFacade&&!nativeConnecting&&ingressNative&&next==='native-zones'&&(owningPresentation?!borrowedNativeConfirmed&&!borrowedNativeGuardExpected&&(directAppOverview||borrowedAttempted):!ordinaryStandaloneNativeAuth())){openDirectAppOverview({hash});return;}
  if(nativePanel&&nativeFacade?.panelContract.mode==='native'){openAppPanelView(next,locationHint);syncNativeRender(nativeFacade);markNativeZoneSidebar();return;}
  clearStockView();nativeHost.replaceChildren();
  if(!nativeConnecting&&!nativeFacade){
   const secure=globalThis.isSecureContext===true&&!!globalThis.crypto?.subtle;
   const companionPopup=companionEmbeddedPopupUnavailable();
   const card=E('section','','panel ps-native-connect');
   const heading=E('h3','Home Assistant nicht verbunden');
   card.append(heading,E('p',owningPresentation?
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
   if(owningPresentation){
    const retry=B('Bestehende HA-Sitzung erneut prüfen',()=>{if(active()){borrowedAttempted=false;void openNativeView(next);}});
    retry.className='ps-native-connect-action';card.append(retry);
   }else if(secure&&!companionPopup){
    // One ordinary App login; existing PKCE owns its own authenticated session.
    if(window.parent!==window)card.append(E('p','Die Anmeldung öffnet einmal das Home-Assistant-Anmeldefenster und kehrt in diese App zurück.','ps-native-connect-hint'));
    const connect=B('Mit Home Assistant verbinden',()=>void startNativeAuth().catch(error=>{nativeAuthError=error.message;if(active())openNativeView(next);}));
    connect.className='ps-native-connect-action';card.append(connect);
   }
   if(!owningPresentation)mountNativeSessionHandoff(card,active);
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
   nativeFacade=facade;nativeConnecting=null;restoreBorrowedNativeOverview(facade);updateConnectionSettings();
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
    const panel=nativePanel,actor=facade.user?.id,admin=facade.user?.is_admin,connection=facade.connection,scope=panel?.historyScopeGeneration??0;
    const current=()=>typeof event.detail==='string'&&event.currentTarget===panel&&panel?.isConnected&&nativePanel===panel&&
     nativeHost.contains(panel)&&!nativeHost.hidden&&!appUtility&&nativeFacade===facade&&panel.ha===facade&&facade.panelContract?.mode==='native'&&
     !!actor&&facade.user?.id===actor&&facade.user?.is_admin===admin&&facade.connection===connection&&connection?.connected===true&&
     (panel.historyScopeGeneration??0)===scope&&!panel.offline&&(panel.nativeView??'zones')===event.detail;
    if(!current())return;
    const destination=panel.navigationLocation?.(event.detail)??null;
    const target=event.detail==='rules'&&destination?.section==='scenes'?'native-scenes':'native-'+event.detail;
    if(target===view||!Object.hasOwn(nativeRoutes,target)||facade.panelContract?.borrowedOriginalOnly===true&&
       (admin!==true||!borrowedReadRoutes.has(target)))return;
    // Capture the exact navigation hint once, before retiring the old read
    // scope. History never borrows a later selection or confers read rights.
    const brain=target==='native-brain'?authReturnLocation(target,panel.brainHistoryRequest??panel.brainResume):null;
    const destinationState=brain?{psNativeSensor:brain}:zoneHistory(target,destination);
    if(!current())return;
    markNativeRoute(target,destination);updateSceneEditorHandoff();
    if(!current())return;
    if(location.hash!=='#ps-'+target)history.pushState(destinationState,'','#ps-'+target);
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
   nativePanel.addEventListener('ps-native-borrowed-rules-location',event=>{
    const panel=nativePanel,before=event.detail?.before,after=event.detail?.after,section=view==='native-scenes'?'scenes':view==='native-rules'?'rules':null;
    const valid=row=>row&&typeof row==='object'&&!Array.isArray(row)&&Reflect.ownKeys(row).length===2&&['anchor','section'].every(key=>{const d=Object.getOwnPropertyDescriptor(row,key);return d?.enumerable===true&&Object.hasOwn(d,'value');})&&row.section===section&&(row.anchor===null||exactZone(row.anchor)===row.anchor);
    if(!section||event.currentTarget!==panel||!panel?.isConnected||!nativeHost.contains(panel)||nativeHost.hidden||appUtility||nativeFacade!==facade||panel.ha!==facade||
       facade.panelContract?.borrowedOriginalOnly!==true||facade.connection?.connected!==true||facade.user?.is_admin!==true||typeof facade.user?.id!=='string'||!facade.user.id||panel.nativeView!=='rules'||panel.nativeSection!==section||location.hash!=='#ps-'+view||
       !valid(before)||!valid(after)||before.anchor!==panel.rulesAnchor||before.anchor===after.anchor)return;
    history.replaceState(zoneHistory(view,before),'',location.href);
    history.pushState(zoneHistory(view,after),'',location.href);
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
   nativePanel.addEventListener('ps-native-settings-location',event=>{
    const panel=nativePanel,detail=event.detail,before=detail?.before,after=detail?.after;
    if(event.currentTarget!==panel||!panel?.isConnected||!nativeHost.contains(panel)||nativeHost.hidden||appUtility||view!=='native-settings'||location.hash!=='#ps-native-settings'||
       nativeFacade!==facade||panel.ha!==facade||facade.panelContract?.borrowedOriginalOnly!==true||facade.connection?.connected!==true||panel.nativeView!=='settings'||panel.nativeSection!=='habitus')return;
    const valid=row=>row&&typeof row==='object'&&!Array.isArray(row)&&Object.keys(row).length===2&&Object.hasOwn(row,'anchor')&&Object.hasOwn(row,'section')&&row.section==='habitus'&&(row.anchor===null||exactZone(row.anchor)===row.anchor);
    if(!valid(before)||!valid(after)||before.anchor!==panel.settingsAnchor||before.anchor===after.anchor)return;
    history.replaceState(zoneHistory(view,before),'',location.href);
    history.pushState(zoneHistory(view,after),'',location.href);
   });
   nativePanel.addEventListener('ps-native-workspace-location',event=>{
    if(event.currentTarget!==nativePanel||nativeHost.hidden)return;
    if(view==='native-brain'){
     const panel=nativePanel,after=event.detail?.after,anchor=after?.anchor;
     // Same mounted actor/host, existing Brain route only. Keep the current
     // history destination as a navigation hint, never a selected read grant.
     if(!panel?.isConnected||!nativeHost.contains(panel)||appUtility||nativeFacade!==facade||panel.ha!==facade||
        !facade.user?.id||facade.connection?.connected!==true||panel.nativeView!=='brain'||location.hash!=='#ps-native-brain'||
        !after||after.room!==null||(anchor!==null&&exactZone(anchor)!==anchor)||panel.workspaceLocation?.()?.anchor!==anchor)return;
     const state={...history.state},prior=authReturnLocation(view,state.psNativeSensor);
     if(anchor===null)delete state.psNativeSensor;
     else state.psNativeSensor=prior?.anchor===anchor?prior:{anchor};
     history.replaceState(state,'',location.href);return;
    }
    if(view!=='native-zones')return;
    history.replaceState(zoneHistory(view,event.detail.before),'',location.href);
    history.pushState(zoneHistory(view,event.detail.after),'',location.href);
    markNativeZoneSidebar();
   });
   nativeHost.replaceChildren(nativePanel);deferredNativeRender=null;
   if(facade.panelContract.borrowedOriginalOnly===true&&next!=='native-zones')nativePanel.borrowedInitialViewPending=true;
   nativePanel.hass=facade;
   if(facade.panelContract.borrowedOriginalOnly!==true||next!=='native-zones'||locationHint?.anchor)openAppPanelView(next,locationHint);
   markNativeZoneSidebar();
  }catch(error){
   if(!active()||nativeFacade!==facade)return;
   nativePanel=null;
   const notice=E('p',error?.code==='APP_PANEL_PACKAGE_MISMATCH'?'Home Assistant ist verbunden. Die geladene PilotSuite-Oberfläche stammt nicht vollständig aus demselben App-Paket. PilotSuite im bestehenden Zugang neu laden.':'Home Assistant ist verbunden. Die PilotSuite-Ansicht konnte nicht geladen werden.');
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
 // Exact existing dialog receipt validation shared by both local presentations.
 function projectNativeDialogReply(answer){
  const keys=(v,n)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===n.length&&n.every(k=>Object.hasOwn(v,k));
  const own=(row,key)=>{const entry=Object.getOwnPropertyDescriptor(row,key);return entry?.enumerable===true&&Object.hasOwn(entry,'value')?entry.value:undefined;};
  if(!keys(answer,['code','answer','choices']))return null;
  const code=own(answer,'code'),text=own(answer,'answer'),rows=own(answer,'choices');
  if(!['ambiguous','capability','changed','device_state','many','measurement','measurement_unavailable','no_single','not_mapped','presence','read_denied','type','unavailable','unknown','unknown_state','unsupported'].includes(code)||typeof text!=='string'||!text.trim()||text.length>4096||!text.endsWith(' Kein Geräteauftrag.')||!Array.isArray(rows)||rows.length>10||Reflect.ownKeys(rows).length!==rows.length+1||rows.length&&code!=='ambiguous')return null;
  const choices=[],tokens=new Set(),names=new Set();for(let i=0;i<rows.length;i++){
   const row=own(rows,String(i));if(!keys(row,['name','selection']))return null;const name=own(row,'name'),value=own(row,'selection');
   if(typeof name!=='string'||!name.trim()||name.length>120||/[\x00-\x1f\x7f]/.test(name)||typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value)||tokens.has(value)||names.has(name))return null;tokens.add(value);names.add(name);choices.push({name,selection:value});
  }
  return {code,answer:text,choices};
 }
 async function readOwningStyxMeasurement(basis,question,current,signal){
  if(!basis||!current()||signal.aborted||typeof question!=='string'||question!==question.trim()||!M.localStyxMeasurementIntent(question)||borrowedDialogFlights.has(basis.socket))return null;
  // Share the physical dialog flight with the existing Zonenauskunft. The
  // view may retire without releasing a still-pending native read early.
  const flight={};borrowedDialogFlights.set(basis.socket,flight);
  const exact=()=>!signal.aborted&&current();
  try{
   // Keep the existing seven-second attestation budget, independently of
   // the outer display timeout. A held auth reply never permits a late read.
   const proofController=new AbortController(),abort=()=>proofController.abort();
   signal.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,7000);
   let proof=false;
   try{proof=await attestOwningActor(basis,()=>exact()&&!proofController.signal.aborted,packet=>Reflect.apply(basis.send,basis.conn,[packet]),proofController.signal);}
   finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
   if(proof!==true||proofController.signal.aborted||!exact())return null;
   const reply=await Reflect.apply(basis.send,basis.conn,[{type:'pilotsuite_single_action/dialog',question,measurement_only:true}]);
   if(!exact())return null;
   const result=projectNativeDialogReply(reply);
   // No selection token, device capability or generalized dialog bridge in
   // this measurement-only surface. The native handler is the final authority.
   return result&&['measurement','measurement_unavailable','ambiguous','unknown','read_denied','type'].includes(result.code)&&result.choices.length===0?result:null;
  }catch{return null;}
  finally{if(borrowedDialogFlights.get(basis.socket)===flight)borrowedDialogFlights.delete(basis.socket);}
 }
 function bindOwningStyxMeasurement(utility,child,target){
  const form=child.getElementById('chat-form'),input=child.getElementById('chat-prompt'),button=child.getElementById('chat-send'),display=child.getElementById('chat-dialog');
  if(!form||!input||!button||!display||child.body?.dataset.chatProduct!=='true')return;
  const listeners=new AbortController(),basis=utility.chatOwnerBasis;let operation=null;
  const exact=()=>{try{
   const owner=borrowedHost();
   return !listeners.signal.aborted&&!!owner&&!!basis&&Object.keys(basis).every(k=>owner[k]===basis[k])&&appUtility===utility&&utility.route==='chat'&&!utility.localStyx&&
    utility.dialog.isConnected&&utility.frame.isConnected&&!utility.frame.hidden&&utility.frame.contentDocument===child&&
    child.location.origin===target.origin&&child.location.pathname===target.pathname&&!child.location.search&&['','#chat-dialog'].includes(child.location.hash)&&
    child.visibilityState==='visible'&&!document.hidden&&!display.hidden;
  }catch{return false;}};
  const cancel=()=>{operation?.abort();operation=null;};
  const close=()=>{cancel();listeners.abort();};
  const leave=()=>{if(!exact())cancel();};
  const listen=(node,type,handler,options={})=>node.addEventListener(type,handler,{...options,signal:listeners.signal});
  listen(form,'submit',event=>{
   const question=input.value.trim();
   if(!M.localStyxMeasurementIntent(question)||!event.isTrusted||event.submitter!==button||event.target!==form||button.disabled||event.defaultPrevented||!exact()||operation||borrowedDialogFlights.has(basis.socket))return;
   if(Object.hasOwn(event,'psLocalStyxResult'))return;
   const controller=new AbortController();operation=controller;
   const current=()=>operation===controller&&exact();
   let timeout;const stopped=new Promise(resolve=>{
    controller.signal.addEventListener('abort',()=>resolve(null),{once:true});
    timeout=setTimeout(()=>controller.abort(),15000);
   });
   // The child consumes this result only for the same trusted form event.
   // No arbitrary callable, origin, provider URL, actor or token exposed.
   let resolve;const pending=new Promise(done=>{resolve=done;});
   const result=Promise.race([pending,stopped]).finally(()=>{
    clearTimeout(timeout);if(operation===controller)operation=null;
   });
   try{Object.defineProperty(event,'psLocalStyxResult',{value:result});}
   catch{controller.abort();resolve(null);return;}
   // Start only after the actual submitted event owns the result slot.
   void Promise.resolve().then(()=>readOwningStyxMeasurement(basis,question,current,controller.signal)).then(resolve,()=>resolve(null));
  },{capture:true});
  listen(child,'visibilitychange',leave);listen(document,'visibilitychange',leave);
  listen(child.defaultView,'hashchange',leave);listen(child.defaultView,'pagehide',close);
  listen(child,'click',()=>queueMicrotask(leave));
  utility.measurementCleanup=close;utility.measurementRetire=cancel;
 }
 function closeChatLocalStyx({focus=true}={}){
  const current=appUtility,local=current?.localStyx;
  if(!local)return false;
  current.localStyx=null;local.section.remove();
  current.frame.hidden=false;current.label.textContent='Styx';current.dialog.setAttribute('aria-label',current.label.textContent);current.back.textContent='Zurück zu PilotSuite';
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
  current.hermesRetire?.();current.measurementRetire?.();current.frame.hidden=true;current.label.textContent='Styx · Zonenauskunft';current.dialog.setAttribute('aria-label',current.label.textContent);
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
  current.hermesCleanup?.();current.measurementCleanup?.();current.maintenanceCleanup?.();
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
  const saved=current.borrowedReturn;
  if(saved&&saved.route===view&&borrowedReadRoutes.has(view)&&!nativeFacade&&!nativeConnecting){
   const owner=borrowedHost();if(owner&&Object.keys(saved.basis).every(key=>owner[key]===saved.basis[key])){borrowedAttempted=false;void openNativeView(view,saved.location);return;}
  }
  if(nativeFacade?.panelContract.mode==='stock'&&Object.hasOwn(nativeRoutes,view))void openNativeView(view);
 }
 function returnFromAppUtility(){
  if(!appUtility||returnFromChatLocalStyx())return;
  if(history.state?.psAppUtility===appUtility.route)history.back();
  else closeAppUtility();
 }
 // Native Hermes uses the single stock App configuration. The owning child
 // may request only a current status, an explicit fixed model catalogue, or
 // a deliberate prompt through the existing native human receipt boundary.
 function bindNativeHermesSettings(utility,child,target){
  if(child.body?.dataset.styxNativeHermes!=='app-config')return;
  const get=id=>child.getElementById('styx-hermes-native-'+id);
  const section=child.getElementById('styx-hermes-native'),status=get('status'),check=get('check'),catalogue=get('catalogue'),models=get('models'),
   message=get('message'),prompt=get('prompt'),consent=get('consent'),answer=get('answer');
  if(!section||![status,check,catalogue,models,message,prompt,consent,answer].every(Boolean))return;
  const listeners=new AbortController(),adopted=utility.chatOwnerBasis;
  const owner=()=>{const fresh=borrowedHost();return adopted&&fresh&&Object.keys(adopted).every(k=>fresh[k]===adopted[k])?fresh:null;};
  const modelPattern=/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,95}$/,receiptPattern=/^[a-f0-9]{64}$/;
  const validModel=model=>typeof model==='string'&&modelPattern.test(model)&&!model.includes('://')&&!/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(model);
  let flight=null,connectionInfo=null,catalogueEvidence=null,requireCatalogue=false;
  // Only for this owning utility document. Bound remembered denied aliases;
  // overflow requires an explicit matching catalogue for every fresh status.
  const rejectedModels=new Set();
  const rememberRejectedModel=()=>{
   const model=connectionInfo?.model;if(!model||rejectedModels.has(model))return;
   if(rejectedModels.size<64)rejectedModels.add(model);else requireCatalogue=true;
  };
  const exact=()=>{try{return !listeners.signal.aborted&&appUtility===utility&&utility.route==='chat'&&!utility.localStyx&&
   utility.frame.isConnected&&!utility.frame.hidden&&utility.frame.contentDocument===child&&child.location.origin===target.origin&&
   child.location.pathname===target.pathname&&child.location.hash==='#styx-settings'&&child.body?.dataset.styxNativeHermes==='app-config'&&
   location.protocol==='https:'&&child.visibilityState!=='hidden'&&!document.hidden&&!section.hidden;}catch{return false;}};
  const same=basis=>{const fresh=owner();return !!fresh&&!!basis&&Object.keys(basis).every(k=>fresh[k]===basis[k]);};
  const current=op=>flight===op&&exact()&&same(op.basis)&&!op.abort.signal.aborted;
  const send=(op,type,fields={})=>{if(!current(op))throw Error('unavailable');return Reflect.apply(op.basis.send,op.basis.conn,[{type:'pilotsuite_single_action/hermes_native_'+type,configuration:'app-options/1',...fields}]);};
  const withdraw=op=>{
   if(!op)return;const token=op.receipt;op.receipt=null;
   if(typeof token==='string'&&receiptPattern.test(token)&&same(op.basis))try{
    void Promise.resolve(Reflect.apply(op.basis.send,op.basis.conn,[{type:'pilotsuite_single_action/hermes_native_withdraw',configuration:'app-options/1',receipt:token}])).catch(()=>{});
   }catch{/* deny-only cleanup */}
  };
  const clear=()=>{prompt.value='';consent.checked=false;answer.textContent='';answer.hidden=true;models.replaceChildren();models.hidden=true;};
  const setBusy=value=>{check.disabled=catalogue.disabled=value;for(const node of message.elements)node.disabled=value;};
  const retire=()=>{const op=flight;flight=null;if(op){clearTimeout(op.timer);op.abort.abort();withdraw(op);}connectionInfo=null;catalogueEvidence=null;clear();catalogue.hidden=message.hidden=true;setBusy(false);};
  const leave=()=>{if(!exact())retire();};
  const close=()=>{retire();listeners.abort();};
  const listen=(node,event,handler)=>node.addEventListener(event,handler,{signal:listeners.signal});
  const isPlain=row=>row&&typeof row==='object'&&!Array.isArray(row);
  const keys=(row,expected)=>isPlain(row)&&row.configuration==='app-options/1'&&Object.keys(row).sort().join(',')===['configuration',...expected].sort().join(',');
  const readStatus=async op=>{
   // Explicit positive evidence can authorize only the next current Status,
   // never an unrelated or failed refresh followed by another bare Status.
   const evidence=catalogueEvidence;catalogueEvidence=null;
   connectionInfo=null;catalogue.hidden=message.hidden=true;clear();
   const data=await send(op,'status');
   if(!current(op))throw Error('unavailable');
   if(keys(data,['status','model'])&&data.status==='configured'&&validModel(data.model)){
    if((requireCatalogue||rejectedModels.has(data.model))&&!evidence?.has(data.model)){
     connectionInfo={basis:op.basis};catalogue.hidden=false;
     status.textContent='Die konfigurierte Modell-ID wurde von Hermes nicht gemeldet. Modellliste ausdrücklich erneut prüfen oder die Modell-ID in der PilotSuite-App-Konfiguration korrigieren.';
    }else{
     rejectedModels.delete(data.model);
     connectionInfo={basis:op.basis,model:data.model};catalogue.hidden=message.hidden=false;
     status.textContent='App-Konfiguration bestätigt: '+data.model+'. Erreichbarkeit und Modell erst ausdrücklich prüfen.';
    }
   }else if(keys(data,['status'])&&['manual_disabled','model_unselected'].includes(data.status)){
    connectionInfo={basis:op.basis};catalogue.hidden=false;
    status.textContent=data.status==='manual_disabled'?'Manuelle Hermes-Nachrichten in der PilotSuite-App-Konfiguration noch nicht freigegeben. Modellliste kann ausdrücklich geprüft werden.':'Exakte Modell-ID fehlt in der PilotSuite-App-Konfiguration. Modellliste ausdrücklich anzeigen.';
   }else if(keys(data,['status'])&&data.status==='not_configured')status.textContent='Hermes API-Passwort ausschließlich in der PilotSuite-App-Konfiguration eintragen.';
   else if(keys(data,['status'])&&data.status==='legacy_conflict')status.textContent='Ein früherer nativer Hermes-Eintrag ist noch vorhanden. In HA Geräte & Dienste ausdrücklich prüfen/entfernen, keine Zugangsdaten übertragen.';
   else status.textContent='Aktuelle Hermes-App-Konfiguration nicht bestätigt. Keine Modellanfrage.';
  };
  const readCatalogue=async op=>{
   catalogueEvidence=null;models.replaceChildren();models.hidden=true;
   const data=await send(op,'catalogue');if(!current(op))return;
   if(keys(data,['status','models'])&&data.status==='connected'&&Array.isArray(data.models)&&data.models.length>=1&&data.models.length<=64&&
      Reflect.ownKeys(data.models).length===data.models.length+1&&data.models.every(validModel)&&new Set(data.models).size===data.models.length){
    catalogueEvidence=new Set(data.models);
    const rows=data.models.map(model=>{const li=child.createElement('li');li.textContent=model;return li;});models.replaceChildren(...rows);models.hidden=false;
    if(connectionInfo?.model&&!catalogueEvidence.has(connectionInfo.model)){
     // The explicitly read catalogue disproves the previous selection.
     // Keep the reported aliases, but only a new current status can admit
     // a model after the operator corrects the App configuration.
     rememberRejectedModel();
     message.hidden=true;connectionInfo={basis:op.basis};
     status.textContent='Die konfigurierte Modell-ID wird von Hermes nicht gemeldet. Bitte exakte Modell-ID in der PilotSuite-App-Konfiguration korrigieren und Anschluss erneut anzeigen. Keine Nachricht gesendet.';
    }else status.textContent='Modellliste bestätigt. Exakte Modell-ID in der PilotSuite-App-Konfiguration auswählen/eintragen. Keine automatische Auswahl.';
   }else{
    // An exact no_models is a valid, empty catalogue, unlike a failed TLS,
    // authentication or unavailable request. Only the former proves absence.
    if(keys(data,['status'])&&data.status==='no_models')rememberRejectedModel();
    message.hidden=true;connectionInfo={basis:op.basis};
    const labels={no_models:'Keine Modell-ID gemeldet.',tls_untrusted:'Hermes HTTPS-Zertifikat nicht vertrauenswürdig.',auth_failed:'Hermes-Zugang nicht bestätigt.'};
    status.textContent=(keys(data,['status'])&&labels[data.status]||'Modellliste nicht bestätigt.')+' Kein Modell ausgewählt; keine Nachricht gesendet.';
   }
  };
  const run=async (event,fn)=>{
   event.preventDefault();if(!event.isTrusted||flight||!exact())return;
   const basis=owner();if(!basis){retire();status.textContent='Bestehende HA-Administrator-Sitzung nicht bestätigt.';return;}
   if(connectionInfo&&!same(connectionInfo.basis)){retire();if(fn!==readStatus){status.textContent='Home-Assistant-Sitzung geändert. Anschluss erneut anzeigen.';return;}}
   const op={basis,abort:new AbortController(),receipt:null,timer:null};flight=op;setBusy(true);
   const unconfirmed=()=>{status.textContent=fn===readStatus||fn===readCatalogue?'Hermes-Anschluss nicht bestätigt. Keine automatische Wiederholung.':'Nicht bestätigt. Eine bereits übergebene Hermes-Nachricht kann trotzdem Aktionen ausgelöst haben.';};
   op.timer=setTimeout(()=>{if(flight===op){retire();if(exact()&&same(basis))unconfirmed();}},45000);
   try{
    const deadline=setTimeout(()=>op.abort.abort(),7000);let admitted=false;
    try{admitted=await attestOwningActor(basis,()=>current(op),payload=>Reflect.apply(basis.send,basis.conn,[payload]),op.abort.signal);}
    finally{clearTimeout(deadline);}
    if(!admitted||!current(op))throw Error('unavailable');
    await fn(op);
   }catch{if(flight===op&&exact()&&same(basis))unconfirmed();}
   finally{clearTimeout(op.timer);withdraw(op);if(flight===op){flight=null;setBusy(false);}}
  };
  listen(check,'click',event=>void run(event,readStatus));
  listen(catalogue,'click',event=>{if(!catalogue.hidden&&connectionInfo)void run(event,readCatalogue);});
  listen(message,'submit',event=>{
   event.preventDefault();if(!event.isTrusted||flight||!exact()||message.hidden||!connectionInfo?.model||!message.reportValidity())return;
   if(!same(connectionInfo.basis)){retire();status.textContent='Home-Assistant-Sitzung geändert. Anschluss erneut anzeigen.';return;}
   const text=prompt.value,selected=connectionInfo.model,confirmed=consent.checked===true;
   prompt.value='';consent.checked=false;answer.hidden=true;answer.textContent='';
   if(!confirmed||!text.trim()||text.length>4000||new TextEncoder().encode(text).length>8192)return;
   void run(event,async op=>{
    const request_id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
    const values={model:selected,text,request_id,confirmed_agent:true};
    const prepared=await send(op,'prepare',values);
    if(keys(prepared,['status','receipt'])&&prepared.status==='prepared'&&typeof prepared.receipt==='string'&&receiptPattern.test(prepared.receipt))op.receipt=prepared.receipt;
    if(!current(op)||!op.receipt){withdraw(op);throw Error('unavailable');}
    const result=await send(op,'send',{...values,receipt:op.receipt});if(!current(op))return;
    if(keys(result,['status','provider','model','text','agent_side_effects_unknown'])&&result.status==='answered'&&
       result.provider==='hermes_agent'&&result.model===selected&&typeof result.text==='string'&&result.text.length<=4000&&result.agent_side_effects_unknown===true){
     answer.textContent=result.text;answer.hidden=false;status.textContent='Hermes-Antwort erhalten. Externe Wirkungen bleiben unbestätigt.';
    }else status.textContent='Hermes-Ergebnis nicht bestätigt. Keine Wiederholung; Hermes kann trotzdem gehandelt haben.';
   });
  });
  listen(child,'visibilitychange',leave);listen(document,'visibilitychange',leave);
  listen(child.defaultView,'hashchange',leave);listen(child.defaultView,'pagehide',close);
  listen(child,'click',()=>queueMicrotask(leave));
  utility.hermesCleanup=close;utility.hermesRetire=retire;
  if(location.protocol!=='https:')status.textContent='Der native Hermes-Anschluss benötigt eine HTTPS-Sitzung.';
  else if(adopted)check.hidden=false;
  else status.textContent='Aktueller geprüfter PilotSuite-Build fehlt. Kein Hermes-Anschluss.';
 }
 // The nested maintenance page reports only what it displayed. The owning HA
 // document retains the session, checks the exact Store proof, and opens HA UI.
 function bindMaintenanceUpdate(utility,child,target){
  const basis=utility.maintenanceOwnerBasis,frame=utility.frame,appPath=document.location?.pathname,get=id=>child.getElementById(id);
  const button=get('maintenance-app-update'),note=get('maintenance-app-update-status');
  if(!basis||!button||!note||utility.route!=='maintenance'||utility.section!=='#maintenance-updates')return;
  const listeners=new AbortController(),signal=listeners.signal;
  let active=null,observed=null,attempted=false;
  const samePage=()=>!signal.aborted&&appUtility===utility&&utility.maintenanceOwnerBasis===basis&&
   document.location?.pathname===appPath&&utility.route==='maintenance'&&utility.section==='#maintenance-updates'&&
   utility.dialog.isConnected&&utility.frame===frame&&frame.isConnected&&!frame.hidden&&frame.contentDocument===child&&
   child.location.href===target.href&&button.isConnected&&get('maintenance-app-update')===button&&get('maintenance-app-update-status')===note;
  const hidden=()=>child.visibilityState!=='visible'||document.hidden||basis.parentDoc.hidden;
  const sameOwner=owner=>!!owner&&Object.keys(basis).every(k=>owner[k]===basis[k]);
  const exact=()=>{
   try{return samePage()&&!hidden()&&sameOwner(borrowedHost());}catch{return false;}
  };
  // Display identity survives a demotion or socket swap only to clear the
  // obsolete offer. It never authorizes reading State or opening the dialog.
  const boundDisplay=()=>{
   try{
    const {parent,parentDoc,source,panel,root,actor}=basis;
    return samePage()&&basis.doc===document&&parent===window.parent&&parent===window.top&&parent.document===parentDoc&&
     parent.location.origin===basis.origin&&parent.location.pathname==='/'+borrowedSlug&&
     source===window.frameElement&&source.isConnected&&source.ownerDocument===parentDoc&&
     source.contentDocument===document&&source.contentWindow===window&&source.getRootNode()?.host===panel&&
     panel.isConnected&&panel.shadowRoot?.querySelector('iframe')===source&&
     parentDoc.querySelector('home-assistant')===root&&root.isConnected&&root.hass.user?.id===actor;
   }catch{return false;}
  };
  const suspendedOwner=()=>borrowedHost(false,null,{suspendedReport:basis})===true;
  const report=text=>{note.textContent=text;note.hidden=!text;};
  const unavailable='Originaldialog nicht bestätigt. Status neu lesen oder die installierten Apps in Home Assistant öffnen.';
  // Reconcile only the displayed offer. Losing INSTALL does not revoke a Store report.
  const sameTarget=p=>button.dataset.psStoreEntity===p.entity&&get('maintenance-version')?.textContent===p.installed_version&&
   get('maintenance-store-installed')?.textContent===p.installed_version&&
   get('maintenance-store-latest')?.textContent===p.latest_version;
  const sameReport=p=>exact()&&sameTarget(p);
  const stillReported=op=>{
   const p=op.shown,states=basis.root.hass.states,sample=Object.hasOwn(states??{},p.entity)?states[p.entity]:null;
   return !op.storeChanged&&reportedOffer(p,sample,sample?.attributes);
  };
  const offerNotice=reported=>{
   const card=get('maintenance-update-card'),message=get('update-message');
   if(!reported){
    get('maintenance-store-latest').textContent='Nicht bestätigt';
    if(card)card.textContent='Nicht bestätigt';
    if(message)message.textContent='Updateinformation derzeit nicht bestätigt.';
    return 'Bisheriges Angebot nicht mehr bestätigt. Bitte „Status neu lesen“ wählen.';
   }
   if(card)card.textContent='Beim letzten Abruf verfügbar';
   if(message)message.textContent='Beim letzten Abruf meldete Home Assistant eine neue Version.';
   return 'Das Angebot stammt vom letzten Abruf. '+unavailable;
  };
  const withdraw=(text='',terminal=false)=>{
   const old=active,op=observed;active=null;button.hidden=true;button.onclick=null;button.removeAttribute('aria-disabled');
   if(old){clearTimeout(old.timer);old.abort.abort();old.hostCleanup?.();}
   const lost=terminal||basis.conn.connected===false||basis.socket.readyState>1;
   const paused=lost||hidden(),authorized=!paused&&exact();
   const display=authorized||boundDisplay();
   const same=text&&op?.shown&&display&&sameTarget(op.shown);
   const keep=same&&!lost&&(authorized||paused&&suspendedOwner())&&stillReported(op);
   if(!keep||paused){observed=null;op?.delivery?.stop();}
   // Retain only displayed scalars while hidden. No monitor, action or proof survives.
   if(keep&&paused)observed={shown:op.shown};
   if(utility.maintenanceOwnerBasis===basis)utility.maintenanceStatus=null;
   // Attestation also dispatches into the child document. Never notify a replacement.
   if(!display||text&&op?.shown&&!same)return;
   updateMaintenanceAttestation();
   if(same)report(offerNotice(keep));
   else if(!text||!op?.shown)report(text);
  };
  // Compare only recognized PilotSuite release numbers, including numeric alpha revisions.
  const newer=(installed,latest)=>{
   const parts=value=>{
    const m=typeof value==='string'&&/^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(?:-(alpha|beta|rc)\.(0|[1-9]\d{0,8}))?$/.exec(value);
    return m?[+m[1],+m[2],+m[3],['alpha','beta','rc',undefined].indexOf(m[4]),Number(m[5]??0)]:null;
   };
   const a=parts(installed),b=parts(latest);if(!a||!b)return false;
   const i=a.findIndex((value,i)=>value!==b[i]);return i>=0&&b[i]>a[i];
  };
  // The compact HA display registry can omit both registry IDs. Hold the
  // exact container, row and target State from before the first async check.
  // An unrelated State update may replace the states map itself.
  const captureOffer=()=>{
   const id=button.dataset.psStoreEntity,hass=basis.root.hass,registry=hass.entities;
   if(!/^update\.[a-z0-9_]{1,128}$/.test(id??'')||!Object.hasOwn(registry??{},id)||!Object.hasOwn(hass.states??{},id))return null;
   const row=registry[id],sample=hass.states[id],attrs=sample?.attributes;
   if(!row||row.entity_id!==id||row.platform!=='hassio'||sample?.entity_id!==id||!attrs)return null;
   const marker=()=>JSON.stringify([row.entity_id,row.platform,row.id,row.registry_id,row.unique_id,row.device_id,row.area_id,
    row.hidden,row.hidden_by,row.disabled,row.disabled_by,row.entity_category,row.labels,sample.state,sample.context?.id,
    sample.last_updated,attrs.installed_version,attrs.latest_version,attrs.in_progress,attrs.supported_features,
    attrs.skipped_version,attrs.restored,attrs.assumed_state]);
   const initial=marker();
   return ()=>{
    const now=basis.root.hass;
    return button.dataset.psStoreEntity===id&&now.entities===registry&&Object.hasOwn(registry,id)&&registry[id]===row&&
     Object.hasOwn(now.states??{},id)&&now.states[id]===sample&&sample.attributes===attrs&&marker()===initial;
   };
  };
  const reportedOffer=(p,sample,attrs)=>sample?.entity_id===p.entity&&sample.state==='on'&&!!attrs&&
   !attrs.restored&&!attrs.assumed_state&&attrs.skipped_version!==p.latest_version&&
   attrs.installed_version===p.installed_version&&attrs.latest_version===p.latest_version&&
   (attrs.in_progress===false||attrs.in_progress===0);
  const live=p=>{
   const hass=basis.root.hass,id=p.entity,entry=hass.entities?.[id],sample=hass.states?.[id],attrs=sample?.attributes;
   return button.dataset.psStoreEntity===id&&get('maintenance-version').textContent===p.installed_version&&
    get('maintenance-store-installed').textContent===p.installed_version&&get('maintenance-store-latest').textContent===p.latest_version&&
    Object.hasOwn(hass.entities??{},id)&&Object.hasOwn(hass.states??{},id)&&entry?.entity_id===id&&entry.platform==='hassio'&&
    !entry.hidden&&!entry.hidden_by&&!entry.disabled&&!entry.disabled_by&&
    (!('unique_id' in entry)||entry.unique_id===borrowedSlug+'_version_latest')&&
    (!('id' in entry)||entry.id===p.registry_id)&&(!('registry_id' in entry)||entry.registry_id===p.registry_id)&&
    reportedOffer(p,sample,attrs)&&attrs.supported_features===p.features&&
    sample.context?.id===p.context&&Date.parse(sample.last_updated)===Date.parse(p.reported);
  };
  const proof=value=>{
   const p=value?.app_store_original,store=value?.app_store_entry;
   if(p?.schema!=='pilotsuite/native-store-original/1'||store?.source!=='ha_update_entity'||store.state!=='available'||
    typeof p.entity!=='string'||typeof p.registry_id!=='string'||p.entity!==store.entity_id||!/^update\.[a-z0-9_]{1,128}$/.test(p.entity??'')||!/^[a-f0-9]{32}$/.test(p.registry_id??'')||
    p.installed_version!==store.installed_version||p.latest_version!==store.latest_version||!newer(p.installed_version,p.latest_version)||
    !Number.isSafeInteger(p.features)||p.features<1||p.features>2147483647||(p.features&1)!==1||
    typeof p.reported!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:\+00:00|Z)$/.test(p.reported)||
    typeof p.context!=='string'||!/^[-a-zA-Z0-9._:]{1,128}$/.test(p.context)||!live(p))return null;
   return Object.freeze({entity:p.entity,registry_id:p.registry_id,installed_version:p.installed_version,latest_version:p.latest_version,
    features:p.features,reported:p.reported,context:p.context});
  };
  const current=op=>{
   if(active!==op||op.withdrawn||op.abort.signal.aborted)return false;
   try{if(exact()&&(!op.offer||op.offer())&&(!op.proof||live(op.proof)))return true;}catch{}
   op.withdrawn=true;return false;
  };
  const verify=async op=>{
   op.timer=setTimeout(()=>{if(active===op)withdraw(unavailable);},7000);
   const send=packet=>{
    if(!current(op)||Object.keys(packet).length!==1||packet.type!=='auth/current_user')throw Error('actor');
    return Reflect.apply(basis.send,basis.conn,[packet]);
   };
   if(!await attestOwningActor(basis,()=>current(op),send,op.abort.signal)||!current(op))throw Error('actor');
   const value=await Reflect.apply(basis.send,basis.conn,[{type:'pilotsuite_single_action/workspace_diagnostics'}]);
   if(!current(op)||value?.runtime_attested!==true||value.core_version!==basis.version||
    value.native_entry!==true||typeof value.integration_version!=='string'||!/^[0-9A-Za-z.+_-]{1,80}$/.test(value.integration_version)||
    !Number.isSafeInteger(value.native_protocol)||value.native_protocol<1||value.native_protocol>999)throw Error('session');
   const status={version:value.integration_version,protocol:value.native_protocol,backendBuild:value.native_backend_build};
   utility.maintenanceStatus=status;updateMaintenanceAttestation();
   if(M.nativeBuildDiagnosis(status)!=='expected')return null;
   const store=value.app_store_entry,p=op.shown;
   if(p&&store?.source==='ha_update_entity'&&(store.entity_id===p.entity||store.state==='unknown'&&!store.entity_id)){
    op.storeChanged=store.state!=='available'||store.installed_version!==p.installed_version||store.latest_version!==p.latest_version;
   }
   return op.offer?proof(value):null;
  };
  const observe=op=>{
   op.delivery=createBorrowedStateDelivery(()=>observed===op&&exact(),()=>new Map());
   const check=()=>{
    if(op.shown&&(!sameReport(op.shown)||!stillReported(op)))return false;
    if(active===op&&!current(op))withdraw(op.shown?unavailable:'');
    return observed===op;
   };
   return op.delivery.join(check,()=>true,()=>{if(observed===op)withdraw(op.shown?unavailable:'');});
  };
  const refresh=async()=>{
   withdraw();
   if(!exact()||!(button.dataset.psRead==='renewed'||!attempted&&button.dataset.psRead==='ready'))return;
   attempted=true;delete button.dataset.psRead;
   const op={origin:button,abort:new AbortController()};active=observed=op;
   try{
    op.offer=captureOffer();
    // Display snapshot only. An available Store entry need not grant INSTALL.
    if(/^update\.[a-z0-9_]{1,128}$/.test(button.dataset.psStoreEntity??''))op.shown={entity:button.dataset.psStoreEntity,installed_version:get('maintenance-store-installed').textContent,
     latest_version:get('maintenance-store-latest').textContent};
    if(!observe(op))throw Error('retired');
    const initial=await verify(op);if(!current(op))throw Error('retired');
    clearTimeout(op.timer);op.proof=initial;
    if(!initial){
     if(op.shown&&(!sameReport(op.shown)||!stillReported(op)))withdraw(unavailable);
     else if(op.shown)report(offerNotice(true));
     return;
    }
    await loadAppNativePanel();
    const open=customElements.get('ps-zone-action')?.openAppOwnedOriginalHost;
    if(!current(op)||typeof open!=='function')throw Error('host');
    const hint='Das Angebot kann sich ändern. Prüfe die Version im Originaldialog. '+((initial.features&8)?
     'Wähle dort die Sicherung nur für die PilotSuite-App.':'Prüfe vorher eine aktuelle Sicherung nur für die PilotSuite-App.')+
     ' Erst dein Klick auf „Update“ in Home Assistant startet die App-Installation.';
    button.textContent='App-Update in Home Assistant öffnen · Angebot '+initial.latest_version;report(hint);button.hidden=false;
    let checking=false;
    button.onclick=async event=>{
     if(!event.isTrusted||checking||active!==op)return;
     if(!current(op)||button.hidden||!button.getClientRects().length){withdraw(unavailable);return;}
     checking=true;button.setAttribute('aria-disabled','true');report('App-Update wird erneut geprüft …');
     try{
      const fresh=await verify(op);clearTimeout(op.timer);
      if(!current(op)||JSON.stringify(initial)!==JSON.stringify(fresh)||button.hidden||!button.getClientRects().length)throw Error('offer');
      const resolveHost=()=>current(op)?{parent:basis.parent,source:basis.source,panel:basis.panel,root:basis.root,
       path:basis.parent.location.pathname,url:basis.parent.location.href,connection:basis.conn}:null;
      const done=()=>{if(active!==op)return;checking=false;button.removeAttribute('aria-disabled');if(current(op))report(hint);else withdraw(unavailable);};
      const result=await open({view:window,entity:initial.entity,operation:op,current:()=>current(op),resolveHost,
       onClosed:done,onRetired:opened=>{if(opened&&checking)done();}});
      if(!current(op)||result!=='opened')throw Error('original');
      if(checking)report('Originaldialog geöffnet. Prüfe dort Version und Sicherung. Erst dein Klick auf „Update“ startet die App-Installation.');
     }catch{if(active===op)withdraw(unavailable);}
    };
   }catch{if(active===op)withdraw(button.dataset.psStoreEntity?unavailable:'');}
  };
  const dispose=()=>{if(!signal.aborted){if(observed)withdraw(unavailable,true);listeners.abort();}};
  utility.maintenanceCleanup=dispose;
  for(const [node,type] of [[basis.conn,'disconnected'],[basis.conn,'ready'],[basis.parent,'pagehide'],[window,'pagehide']]){
   node.addEventListener(type,dispose);signal.addEventListener('abort',()=>node.removeEventListener(type,dispose),{once:true});
  }
  const visibility=()=>{
   const op=observed;if(!op)return;
   if(!exact()){withdraw(op.shown?unavailable:'');return;}
   // Returning may only invalidate the last report or resume its passive check.
   if(!op.delivery&&(!sameReport(op.shown)||!stillReported(op)||!observe(op)))withdraw(unavailable);
  };
  for(const doc of [child,document,basis.parentDoc])doc.addEventListener('visibilitychange',visibility,{signal});
  child.addEventListener('ps-maintenance-read',refresh,{signal});
  void refresh();
 }
 function openAppUtility(route,opener,{push=true,section=''}={}){
  if(!localUtilities||!Object.hasOwn(appUtilityRoutes,route)||appUtility&&!appUtility.inFlow)return false;
  const target=new URL(route,nativeBase);
  if(target.origin!==location.origin||target.pathname!==location.pathname+route)return false;
  const maintenanceSection=route==='maintenance'&&[...settingsMaintenanceLinks.values()].includes(section)?section:'';
  const wikiSection=route==='dokumentation'&&section==='#aenderungsverlauf'?section:'';
  const brainChat=route==='chat'&&section==='brain-chat';
  const styxSettingsSection=route==='chat'&&section==='#styx-settings'?'#styx-settings':'';
  const utilitySection=brainChat?'brain-chat':maintenanceSection||wikiSection||styxSettingsSection;
  let borrowedReturn=null,chatOwnerBasis=null,maintenanceOwnerBasis=null;
  if(maintenanceSection==='#maintenance-updates'&&view==='config')maintenanceOwnerBasis=settingsReturnOwner('config');
  if(nativeFacade?.panelContract?.borrowedOriginalOnly===true&&nativeFacade.connection?.connected===true&&borrowedReadRoutes.has(view)){
   const owner=borrowedHost();if(owner){
    borrowedReturn={route:view,basis:owner,location:authReturnLocation(view,nativePanel?.navigationLocation?.(nativeRoutes[view])??nativeLocation(view))};
    const contract=nativeFacade.panelContract;
    // Keep only the already verified owner identity as a navigation witness,
    // not the retired facade, scope, roster or cached state. New reads still
    // require the live owner and native Core principal in this chat document.
    if(route==='chat'&&contract.mode==='native'&&contract.legacy===false&&M.nativeBuildDiagnosis(contract.nativeStatus)==='expected')chatOwnerBasis=owner;
    if(maintenanceSection==='#maintenance-updates'&&contract.mode==='native'&&contract.legacy===false&&
      nativeFacade.user?.id===owner.actor&&nativeFacade.user?.is_admin===true&&M.nativeBuildDiagnosis(contract.nativeStatus)==='expected')maintenanceOwnerBasis=owner;
   }
  }else if(appUtility?.borrowedReturn?.route===view){
   const saved=appUtility.borrowedReturn,owner=borrowedHost();if(owner&&Object.keys(saved.basis).every(key=>owner[key]===saved.basis[key]))borrowedReturn=saved;
  }
  if(appUtility){
   if(route===appUtility.route&&utilitySection===appUtility.section){appUtility.back.focus();return true;}
   closeAppUtility({switching:true});
  }
  if(maintenanceSection||wikiSection||styxSettingsSection)target.hash=maintenanceSection||wikiSection||styxSettingsSection;
  else if(brainChat)target.hash='#styx-brain-draft';
  cancelNativeRecovery();nativePanel?.sceneAftercheckFlow?.clear();nativePanel?.ruleOperationProof?.clear();nativePanel?.pendingRuleFeedback?.clear();nativePanel?.ruleBlueprints?.clear();nativePanel?.pauseBrainActivity?.();nativeFacade?.cancelLegacyHabitusObservation?.();clearStockView();
  const inFlow=route==='maintenance';
  const dialog=E(inFlow?'section':'dialog','',inFlow?'ps-app-utility ps-app-utility-in-flow':'ps-app-utility'),header=E('header','','ps-app-utility-bar');
  const utilityTitle=maintenanceSection==='#maintenance-updates'?'Diagnose · Version und Update':maintenanceSection==='#maintenance-backups'?'Diagnose · Sicherungen':appUtilityRoutes[route];
  const label=E(inFlow?'h2':'strong',utilityTitle),back=B('Zurück zu PilotSuite',returnFromAppUtility);
  const frame=E('iframe','','ps-app-utility-frame');
  if(route==='maintenance')frame.dataset.psMaintenancePanel='true';
  if(route==='chat')frame.dataset.psChatPanel='true';
  dialog.setAttribute('aria-label',utilityTitle);frame.title=utilityTitle;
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
  appUtility={route,section:utilitySection,dialog,opener,frame,label,back,inFlow,navigation,localStyx:null,localStyxOpener:null,swagger,borrowedReturn,chatOwnerBasis,maintenanceOwnerBasis};
  retireDirectOriginal();retireBorrowedFacade(view==='config'?maintenanceOwnerBasis:null);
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
   appUtility.maintenanceCleanup?.();
   try{
    const child=frame.contentDocument;if(!child)return;
    const here=new URL(child.URL);
    if(here.origin===location.origin&&here.pathname===location.pathname){returnFromAppUtility();return;}
    if(here.origin!==location.origin||!here.pathname.startsWith(location.pathname))return;
    if(maintenanceOwnerBasis&&here.href===target.href)bindMaintenanceUpdate(appUtility,child,target);
    if(route==='chat'&&here.pathname===target.pathname){appUtility.hermesCleanup?.();appUtility.measurementCleanup?.();bindNativeHermesSettings(appUtility,child,target);bindOwningStyxMeasurement(appUtility,child,target);}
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
   zoneNavStatus=E('p','Habitus-Zonen werden beim Öffnen der Zonenübersicht geprüft.');zoneNavStatus.setAttribute('role','status');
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
  settingsConfigLink=A('PilotSuite & Verbindung','config');
  settingsNav.append(E('summary','Einstellungen'),settingsConfigLink);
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
   if(event.key==='Escape'){cancelPendingConfigNavigation();event.preventDefault();setMenu(false,{focus:true});}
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
    connectionZonesLink=A('Habituszonen öffnen','native-zones'));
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
  retireDirectOriginal();if(!borrowedReadRoutes.has(next)||borrowedPending&&next!==view)retireBorrowedFacade();else if(next!==view&&nativeFacade?.panelContract?.borrowedOriginalOnly===true)nativeFacade.withdrawBorrowedReadScope?.();
  if(view==='native-zones'&&next!==view){nativePanel?.withdrawScheduleWindows?.();nativePanel?.withdrawSensorReportTimes?.();nativePanel?.withdrawSensorHealth?.();nativePanel?.withdrawHousePresence?.();}
  if(['native-zones','native-scenes','native-rules'].includes(view)&&next!==view)nativePanel?.withdrawDepartureScope?.();
  const labels=next==='native-editor'&&locationHint?.section==='labels';
  const borrowedSettings=next==='native-settings'&&borrowedAppFrame();
  nativeRulesSection=next==='native-scenes'?'scenes':next==='native-rules'&&(locationHint?.section==='rules'||nativeFacade?.panelContract?.borrowedOriginalOnly===true||typeof borrowedAppFrame==='function'&&borrowedAppFrame())?'rules':null;
  view=next;title.textContent=next==='native-scenes'?'Szenen':next==='native-rules'?(nativeRulesSection==='rules'?'Automationen':'Automationen & Szenen'):next==='native-brain'?'3D-Brain':next==='native-settings'?(borrowedSettings||locationHint?.section==='habitus'?'Habitus-Engine':'Zoneneinstellungen'):next==='native-editor'?(labels?'Labelverwaltung':'Geräte verwalten'):next==='native-styx'?'Styx · Zonenauskunft':'Habituszonen';
  subtitle.textContent={
   'native-rules':nativeRulesSection==='rules'?'Vorhandene Regeln und Helfer pro Zone.':'Vorhandene Regeln, Helfer und Szenen pro Zone.',
   'native-scenes':'Vorhandene Szenen und Vorschauen pro Zone.',
   'native-brain':'Zonen erkunden und bestätigte Regelwege nachvollziehen.',
   'native-settings':borrowedSettings?'Vorhandene Lichtautomatik pro Zone lesen. Keine Änderung.':'Vorhandene Einstellungen pro Zone prüfen und ändern.',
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
 function navigate(next,{focus=false,hash=true,openZone,restoreNative=false,nativeZone=null,connectionReturn=false}={}){
  if(ingressNative&&Object.hasOwn(nativeRoutes,next)){
   if(next!==view&&dirty()){say('Offene Änderungen zuerst speichern oder abbrechen.');return false;}
   // A normal settings round-trip used to leave borrowedAttempted sticky,
   // so the ordinary zones menu dropped into a different direct App view.
   // Consume only the exact, already-confirmed owner witness. New authority
   // still comes from normal owning attestation and fresh selected reads.
   const savedOwner=borrowedSettingsReturn;borrowedSettingsReturn=null;
   if(next==='native-zones'&&view==='config'&&!nativeFacade&&!nativeConnecting&&!borrowedPending){
    const explicit=connectionReturn===true&&connectionSection?.isConnected&&!connectionSection.hidden;
    const owner=(explicit||savedOwner)&&borrowedHost();
    if(owner&&(explicit||Object.keys(savedOwner).every(key=>owner[key]===savedOwner[key])))borrowedAttempted=false;
   }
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
  retireBorrowedFacade(settingsReturnOwner(next));cancelNativeRecovery();nativePanel?.sceneAftercheckFlow?.clear();nativePanel?.ruleOperationProof?.clear();nativePanel?.pendingRuleFeedback?.clear();nativePanel?.ruleBlueprints?.clear();nativePanel?.pauseBrainActivity?.();nativeFacade?.cancelLegacyHabitusObservation?.();clearStockView();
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
  // A new interaction supersedes any deferred explicit sidebar intent.
  cancelPendingConfigNavigation();
  if(event.target.closest('#org-run-result a[data-org-evidence-jump]'))return; // Inline evidence, not workspace navigation.
  const a=event.target.closest('a');if(a?.getAttribute('href')?.startsWith('#')){
   event.preventDefault();event.stopImmediatePropagation();const next=route(a.hash);
   const opensDocumentation=next==='documentation'&&view!==next&&nav.contains(a);
   if(a===zoneNavOverview&&dirty()){say('Offene Änderungen zuerst speichern oder abbrechen.');return;}
   const ruleTarget=['native-rules','native-scenes'].includes(next);
   const managing=['native-editor','native-settings','native-rules','native-scenes'].includes(view);
   if(ruleTarget&&managing&&nativePanel&&(!nativePanel.isConnected||nativeHost.hidden||!nativeHost.contains(nativePanel)||
      nativePanel.nativeView!==nativeRoutes[view]||nativePanel.ha!==nativeFacade||nativePanel.offline||
      nativeFacade?.panelContract?.mode!=='native'||!nativeFacade.user?.id||!nativeFacade.connection?.connected))return;
   // A management picker can move to B while the last workspace still holds A.
   const selected=(next==='native-editor'||ruleTarget)&&managing?nativePanel?.navigationLocation?.(nativeRoutes[view]):null;
   const editorAnchor=next==='native-editor'?(selected&&Object.hasOwn(selected,'anchor')?selected.anchor:
    view==='native-editor'?null:nativePanel?.workspaceLocation?.()?.anchor):null;
   // In-panel settings can change zone without a new hash. Preserve the source on Back.
   const settingsReturn=ruleTarget&&view==='native-settings'&&selected&&location.hash==='#ps-native-settings'&&
    nativeLocation(view)?.anchor!==selected.anchor?zoneHistory(view,selected):null;
   const destination=a===zoneNavOverview?{anchor:null,room:null}:
    next==='native-editor'?{anchor:exactZone(editorAnchor),...(a===zoneLabelsMenuLink?{section:'labels'}:{})}:
    next==='native-settings'?{anchor:null,section:'habitus'}:
    next==='native-styx'&&view==='native-brain'?{anchor:exactZone(nativePanel?.workspaceLocation?.()?.anchor)}:
    ruleTarget?{
      anchor:exactZone(managing?selected?.anchor:nativePanel?.workspaceLocation?.()?.anchor),
      section:next==='native-scenes'?'scenes':'rules'}:null;
   const enter=()=>{
    if(navigate(next,{focus:true,hash:false,nativeZone:destination,connectionReturn:a===connectionZonesLink})){
     if(settingsReturn)history.replaceState(settingsReturn,'',location.href);
     history.pushState(view===next?zoneHistory(next,destination??undefined):null,'','#ps-'+view);
     if(sidebar.contains(a)&&smallScreen.matches)setMenu(false);
     if(opensDocumentation&&!operatorPreview)readBrief();
    }
   };
   if(view==='native-rules'&&(ruleTarget||next==='native-settings'&&sidebar.contains(a))&&nativePanel&&nativeFacade?.panelContract?.mode==='native'){
    // Revalidate the mounted rule editor and actor after its leave decision.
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
    if(guard){const narrow=sidebar.contains(a)&&smallScreen.matches;if(narrow)setMenu(false);guard(narrow?toggle:a,leave);}
    else if(!panel.shadowRoot.querySelector('[data-rule-saving],[data-rule-draft]'))leave();
   }else if(next!=='config'||!queueConfigNavigation(event,a,next,enter))enter();
   return;
  }
  const href=a?.getAttribute('href'),sidebarUtility=a&&sidebar.contains(a),maintenanceSection=
   sidebarUtility||view==='config'&&a?.closest('.ps-settings-intro')?settingsMaintenanceLinks.get(href):null;
  const wikiSection=sidebarUtility&&href==='dokumentation#aenderungsverlauf'?'#aenderungsverlauf':null;
  const styxSettingsSection=view==='config'&&a?.closest('.ps-settings-intro')&&href==='chat#styx-settings'?'#styx-settings':null;
  const section=maintenanceSection??wikiSection??styxSettingsSection;
  const utility=maintenanceSection?'maintenance':wikiSection?'dokumentation':styxSettingsSection?'chat':sidebarUtility?href:null;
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
 window.addEventListener('popstate',cancelPendingConfigNavigation);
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
 window.addEventListener('hashchange',cancelPendingConfigNavigation);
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
  if(document.hidden){cancelPendingConfigNavigation();borrowedSettingsReturn=null;nativeFacade?.cancelLegacyHabitusObservation?.();if(nativeRecovery?.pending){cancelNativeRecovery();if(Object.hasOwn(nativeRoutes,view))void openNativeView(view);}}
  else{continueNativeRecovery();syncNativeRender(nativeFacade);}
  if(nativeFacade?.panelContract.mode!=='stock'||!Object.hasOwn(nativeRoutes,view))return;
  if(document.hidden)clearStockView();
  else if(!appUtility)void openNativeView(view);
 });
 window.addEventListener('pagehide',()=>{retireDirectOriginal();retireBorrowedFacade();cancelNativePopupAuth();cancelNativeRecovery();forgetNativeSession();});
 window.addEventListener('pagehide',()=>{cancelPendingConfigNavigation();});
 window.addEventListener('beforeunload',event=>{if(dirty()){event.preventDefault();event.returnValue='';}});
 search.addEventListener('input',()=>{cardKey='';renderCards();});matchMedia('(prefers-color-scheme: dark)').addEventListener('change',appearance);
 $('refresh').addEventListener('click',()=>{detailRead=null;},true);
 const oldSelection=renderSelection;renderSelection=function(){oldSelection();renderDocument();if(!basis())window.PilotSuiteOrganization?.invalidate();renderZoneReads();resumePendingConfigNavigation();resumeDirectAppOverview();};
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
