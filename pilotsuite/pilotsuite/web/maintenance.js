'use strict';
(() => {
  const byId = id => document.getElementById(id);
  // Exact direct App child: no maintenance/zones request, native Store
  // diagnostic or App updater. HA's existing App page owns installation.
  function mountDirectUpdates(frame){
    const owner=frame.ownerDocument,check=frame.psDirectUpdatesCurrent,info=frame.psDirectUpdatesInfo;
    const panel=byId('maintenance-updates'),main=panel.parentElement,list=byId('maintenance-version').parentElement;
    const heading=panel.querySelector('h2'),version=byId('maintenance-version'),label=version.previousElementSibling;
    const installed=byId('maintenance-store-installed'),latest=byId('maintenance-store-latest'),status=byId('update-message');
    const link=byId('native-install'),actions=link.parentElement,note=byId('maintenance-version-note');
    const appInfo='/config/app/0d79c5e8_pilotsuite/info',apps='/config/apps/installed';
    const validVersion=value=>value===null||typeof value==='string'&&/^[0-9A-Za-z.+_-]{1,80}$/.test(value);
    const read=()=>{
      try{
        if(!frame.isConnected||frame.hidden||frame.contentDocument!==document||frame.ownerDocument!==owner||
           frame.dataset.psMaintenancePanel!=='true'||frame.src!==document.URL||
           new URL('maintenance#maintenance-updates',owner.URL).href!==document.URL||
           frame.psDirectUpdatesCurrent!==check||frame.psDirectUpdatesInfo!==info||typeof check!=='function'||typeof info!=='function')return null;
        const value=info(document),keys=['running','installed','latest','status','path'];
        if(!value||!Object.isFrozen(value)||Reflect.ownKeys(value).length!==keys.length||
           keys.some(key=>{const d=Object.getOwnPropertyDescriptor(value,key);return !d?.enumerable||!Object.hasOwn(d,'value');})||
           ![value.running,value.installed,value.latest].every(validVersion)||![appInfo,apps].includes(value.path)||
           !['unknown','current','available','other_offer','skipped','installing'].includes(value.status)||
           value.status!=='unknown'&&(!value.installed||!value.latest||value.path!==appInfo)||
           value.status==='unknown'&&(value.installed!==null||value.latest!==null)||
           value.path===appInfo&&check(document)!==true||value.path===apps&&check(document)!==false)return null;
        return value;
      }catch{return null;}
    };
    let shown=null;
    const render=value=>{
      shown=value;
      label.textContent='App-Version dieser Ansicht';
      version.textContent=value?.running??'Nicht bestätigt';
      installed.textContent=value?.installed??'Nicht bestätigt';
      latest.textContent=value?.latest??'Nicht bestätigt';
      const descriptions={unknown:'HA-Store: Stand nicht bekannt.',current:'Beim letzten Abgleich laut Home Assistant aktuell.',
        available:'Beim letzten Abgleich laut Home Assistant: Update verfügbar.',other_offer:'Beim letzten Abgleich meldete Home Assistant ein abweichendes Angebot. Neuere Version nicht bestätigt.',
        skipped:'Beim letzten Abgleich meldete Home Assistant ein übersprungenes Angebot.',installing:'Beim letzten Abgleich meldete Home Assistant eine laufende Installation.'};
      status.textContent=descriptions[value?.status??'unknown']+
       (value?.running&&value.installed&&value.running!==value.installed?' Diese Ansicht zeigt eine andere PilotSuite-Version als die in Home Assistant installierte App.':'');
      actions.replaceChildren();
      if(value){
        link.setAttribute('href',value.path);link.target='_top';
        link.textContent=value.path===appInfo?'PilotSuite in Home Assistant öffnen':'Installierte Apps in Home Assistant öffnen';
        actions.append(link);
        note.textContent='Home Assistant zeigt den tatsächlichen App-Stand und entscheidet, ob ein Update angeboten wird. Erst deine Bestätigung dort startet eine Installation. Prüfe vorher eine aktuelle PilotSuite-App-Sicherung.';
      }else note.textContent='Öffne in Home Assistant Einstellungen → Apps → PilotSuite. Diese Ansicht ist nicht mehr mit einer aktuellen App-Verwaltung verbunden.';
    };
    const physical=()=>{
      try{
        if(link.ownerDocument!==document||!link.isConnected||link.parentNode!==actions||actions.parentNode!==panel||
           panel.parentNode!==main||main.parentNode!==document.body||
           !Array.from(link.getClientRects()).some(rect=>Number.isFinite(rect.width)&&rect.width>0&&
            Number.isFinite(rect.height)&&rect.height>0))return false;
        for(let node=link;node&&node!==document;node=node.parentNode)if(node.hidden||node.inert||node.getAttribute?.('aria-hidden')==='true')return false;
        const style=document.defaultView.getComputedStyle(link);
        return style.display!=='none'&&style.visibility==='visible';
      }catch{return false;}
    };
    link.addEventListener('click',event=>{
      const intent=event.isTrusted===true&&event.currentTarget===link&&!event.defaultPrevented&&event.button===0&&
       !event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey&&physical()&&shown&&
       link.target==='_top'&&link.getAttribute('href')===shown.path;
      const fresh=read();
      if(!intent||!fresh||!['running','installed','latest','status','path'].every(key=>fresh[key]===shown[key])){
        event.preventDefault();
        // An observed withdrawal never revives this old link. A changed
        // report requires a fresh deliberate click on the new presentation.
        if(physical()){
          const changedOffer=intent&&shown.status==='available'&&fresh?.status==='available'&&shown.latest!==fresh.latest;
          render(fresh);
          if(changedOffer)status.textContent+=' Das Angebot hat sich geändert. Prüfe die neue Version und wähle „'+link.textContent+'“ erneut.';
        }
      }
    });
    panel.replaceChildren(heading,list,status,actions,note);
    main.replaceChildren(panel);document.body.replaceChildren(main);
    render(read());
  }
  // The host's modal already owns the return to the exact App view.
  if(window.frameElement?.dataset.psMaintenancePanel==='true'){
    document.body.classList.add('ps-maintenance-in-app');
    const frame=window.frameElement;
    if(Object.hasOwn(frame,'psDirectUpdatesCurrent')){mountDirectUpdates(frame);return;}
    const contents=document.querySelector('.ps-sidebar .ps-nav');
    if(contents){
      contents.className='ps-maintenance-contents';
      contents.setAttribute('aria-label','Auf dieser Diagnoseseite');
      contents.querySelector('a[href="./#ps-cockpit"]')?.remove();
      contents.addEventListener('click',event=>{
        const link=event.target.closest('a[href^="#maintenance-"]');
        if(!link||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
        const section=byId(link.hash.slice(1));
        if(!section)return;
        event.preventDefault();
        // A default iframe hash jump adds a joint-session history entry and
        // swallows the App's first Back. Keep this focus jump local.
        history.replaceState(history.state,'',link.hash);
        section.tabIndex=-1;
        section.focus({preventScroll:true});
        section.scrollIntoView({block:'start'});
      });
      document.querySelector('main')?.prepend(contents);
    }
    const globalHelpers=document.querySelector('#maintenance-helpers a[href="./#ps-config"]');
    if(globalHelpers){
      globalHelpers.textContent='Globale Funktionsauswahl in PilotSuite';
      globalHelpers.dataset.psMaintenanceConfig='true';
      globalHelpers.removeAttribute('target');
    }
  }

  const text = (tag, value) => { const node = document.createElement(tag); node.textContent = value; return node; };
  let helperRead = 0, busy = false, data = null, preview = null, zones = [];
  let previewOpener = null, writeOutcome = '';
  const writeWaitMs = 6000;
  const writeWaitExpired = Symbol('write wait expired');
  const invalidReceipt = Symbol('invalid write receipt');
  const isSavepointId = id => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);
  class HttpError extends Error {}
  const updateLabels = {current:'Laut Home Assistant aktuell.', available:'Neue Version verfügbar.', other_offer:'Home Assistant meldet ein abweichendes Angebot. Neuere Version nicht bestätigt.',
    installing:'Home Assistant meldet eine laufende Installation.', unknown:'Updateinformation derzeit nicht bestätigt.',
    skipped:'Die angebotene Version ist in Home Assistant übersprungen.', version_mismatch:'Versionsabweichung: App und HA-Metadaten erneut prüfen.'};
  async function api(path, payload, validateReceipt, signal) {
    const options = {cache:'no-store',signal};
    if (payload !== undefined) Object.assign(options, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)});
    const response = await fetch(path, options);
    const value = await response.json();
    if (!response.ok) throw new HttpError(value?.message || 'Anfrage fehlgeschlagen.');
    if (validateReceipt && !validateReceipt(response.status, value)) throw invalidReceipt;
    return value;
  }
  async function waitForReceipt(path, payload, validateReceipt) {
    let timer;
    try {
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => reject(writeWaitExpired), writeWaitMs);
      });
      // One budget for headers and decoded JSON. Ending the wait does not cancel the submitted POST.
      return await Promise.race([deadline, api(path, payload, validateReceipt)]);
    } finally { clearTimeout(timer); }
  }
  // null: fresh entry; empty string: lost selection, require an explicit choice.
  let helperZoneId = null;
  let inspecting=false, manualRead=false;
  // The server allows 60 s for HA reads; leave 5 s for local work and transport.
  const helperInspectDeadlineMs = 65_000;
  async function inspectWithDeadline(zone) {
    const request = new AbortController();
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new DOMException('Zeitlimit der Helferprüfung überschritten. Es ist kein Ergebnis bestätigt. Du kannst „Status neu lesen“ wählen oder die Prüfung später erneut starten.', 'TimeoutError');
        reject(error);
        request.abort(error);
      }, helperInspectDeadlineMs);
    });
    try {
      // One budget for headers and JSON; a late completion cannot reach the renderer.
      return await Promise.race([deadline, api(`api/v1/zones/${encodeURIComponent(zone.zone_id)}/helpers/inspect`,
        {zone_revision:zone.revision}, undefined, request.signal)]);
    } finally { clearTimeout(timer); }
  }
  // Like the 5 s status/header read, with room for a second local GET via Ingress.
  const statusReadDeadlineMs = 6000;
  async function fetchListing(signal) {
    const value = await api('api/v1/maintenance', undefined, undefined, signal);
    // A late first response must not start a second request after expiry.
    signal?.throwIfAborted();
    const listing = value.rescue_mode ? {items:[]} : await api('api/v1/zones', undefined, undefined, signal);
    return {value, listing};
  }
  async function readStatusWithDeadline() {
    const controller = new AbortController();
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new DOMException('Zeitlimit beim Lesen überschritten. Der aktuelle Wartungsstand ist nicht bestätigt. Bitte „Status neu lesen“ wählen.', 'TimeoutError');
        reject(error);
        controller.abort(error);
      }, statusReadDeadlineMs);
    });
    try {
      // Bound the entire read, including JSON, even if a transport ignores abort.
      return await Promise.race([deadline, fetchListing(controller.signal)]);
    } finally { clearTimeout(timer); }
  }
  function clearPreview() {
    preview = null; previewOpener = null; byId('restore-review').hidden = true;
    byId('restore-confirm').checked = false; byId('restore-apply').disabled = true;
  }
  // Presentation hint only. The outer PilotSuite document supplies no connection or service here.
  function publishMaintenanceRead(explicit=false){
    const button=byId('maintenance-app-update');
    if(!button||window.frameElement?.dataset.psMaintenancePanel!=='true')return;
    button.hidden=true;delete button.dataset.psRead;delete button.dataset.psStoreEntity;
    if(!busy&&data&&!data.rescue_mode&&data.update?.source==='home_assistant_apps'){
      button.dataset.psRead=explicit?'renewed':'ready';
      const entry=data.update.store_entry;
      if(entry?.source==='ha_update_entity'&&entry.state==='available'&&entry.installed_version===data.version&&
        typeof entry.entity_id==='string')button.dataset.psStoreEntity=entry.entity_id;
    }
    document.dispatchEvent(new Event('ps-maintenance-read'));
  }
  function lock(value, pendingPreviewOpener) {
    busy = value;
    byId('savepoint-create').disabled = value || !data || data.rescue_mode || data.savepoint_error;
    const refreshButton=byId('maintenance-refresh');
    refreshButton.disabled=value && !manualRead;
    if(value && manualRead)refreshButton.setAttribute('aria-disabled','true');else refreshButton.removeAttribute('aria-disabled');
    const inspect = byId('helper-inspect');
    // Keep focus on the trigger during Inspect; the busy guard blocks activation.
    inspect.disabled = (value && !inspecting) || !data || data.rescue_mode || !zones.length || helperZoneId === '';
    if (inspecting) inspect.setAttribute('aria-disabled','true');
    else inspect.removeAttribute('aria-disabled');
    byId('helper-zone').disabled = value || !zones.length;
    for (const button of byId('savepoints').querySelectorAll('button')) {
      button.disabled = (value && button !== pendingPreviewOpener) || !data || data.rescue_mode;
    }
    byId('restore-apply').disabled = value || !preview || !byId('restore-confirm').checked;
  }
  function show(message) { byId('maintenance-message').textContent = [writeOutcome, message].filter(Boolean).join(' '); }
  function renderOperatingOptions(options) {
    byId('operating-log-level').textContent = options?.log_level ?? '—';
    byId('operating-refresh-interval').textContent = options ? `${options.refresh_interval_seconds} s` : '—';
    byId('operating-audit-retention').textContent = options ? `${options.audit_retention} Einträge` : '—';
  }
  function renderAssistSetup(setup) {
    const profiles = {ollama_local:'Lokales Ollama (Standard)', hermes_inference:'Hermes', unsupported:'Unbekannt'};
    const summary = byId('assist-setup-summary');
    if (!summary) return;
    byId('assist-local-preset').textContent = setup?.local_ollama_preset ?? '—';
    summary.textContent = !setup ? 'Konfiguration noch nicht gelesen.' :
      'Profil: ' + (profiles[setup.profile] ?? profiles.unsupported) + '. ' +
      (setup.hermes_endpoint_valid ? 'Hermes-Adresse eingetragen. ' : 'Keine gültige Hermes-Adresse. ') +
      (setup.hermes_key_distinct ? 'Separater Hermes-Schlüssel hinterlegt. ' :
       setup.hermes_key_present ? 'Hermes benötigt einen eigenen Schlüssel. ' : 'Kein Hermes-Schlüssel hinterlegt. ') +
      (setup.assist_bridge_key_present ? 'Assist-Brücke: Schlüssel hinterlegt. ' : 'Assist-Brücke: Schlüssel fehlt. ') +
      'Erreichbarkeit nicht geprüft.';
  }
  const versionString=value=>typeof value==='string'&&/^[0-9A-Za-z.+_-]{1,80}$/.test(value)?value:null;
  function renderNativeAttestation(){
    const frame=window.frameElement;
    const state=frame?.dataset.psMaintenancePanel==='true'?frame.dataset.psNativeState:null;
    const version=versionString(frame?.dataset.psNativeVersion),protocol=frame?.dataset.psNativeProtocol;
    const confirmed=state==='confirmed'&&version&&/^[1-9][0-9]{0,2}$/.test(protocol??'');
    const expectedVersion=versionString(frame?.dataset.psExpectedNativeVersion);
    byId('maintenance-native-version').textContent=confirmed&&expectedVersion&&version!==expectedVersion?
      'Geladen '+version+' · Diese App erwartet '+expectedVersion:
      confirmed?version+' · native Laufzeit bestätigt':
      state==='legacy'?'Native Anbindung erkannt · Laufzeitversion nicht bestätigt':'Native Anbindung nicht bestätigt';
    byId('maintenance-native-protocol').textContent=confirmed?protocol:'Nicht bestätigt';
    const build=byId('maintenance-native-build'),actual=frame?.dataset.psNativeBuild,expected=frame?.dataset.psExpectedNativeBuild;
    const id=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
    const known=confirmed&&id(actual)&&id(expected);
    if(build){
      const diagnosis=frame?.dataset.psNativeBuildState;
      const label=actual!==expected?'Nativer Backend-Build weicht ab · Alter nicht belegt':
        diagnosis==='expected'?'Nativer Backend-Build entspricht der App-Erwartung · Frontend nicht geprüft':
        diagnosis==='different'?'Backend-ID stimmt überein · Native Version oder Protokoll weicht ab · Frontend nicht geprüft':null;
      build.textContent=known&&label?label+' · '+actual.slice(0,12):'Nativer Backend-Build nicht bestätigt · Frontend nicht geprüft';
      build.title=known?'Backend: '+actual+' · Erwartet: '+expected+' · Frontend nicht geprüft':'';
    }
    byId('maintenance-native-action').hidden=!!confirmed;
  }
  document.addEventListener('ps-native-attestation',renderNativeAttestation);
  renderNativeAttestation();
  function renderStoreObservation(update){
    const row=update?.store_entry;
    const known=row?.source==='ha_update_entity'&&versionString(row.installed_version)&&versionString(row.latest_version);
    byId('maintenance-store-installed').textContent=known?row.installed_version:'Nicht bestätigt';
    byId('maintenance-store-latest').textContent=known?row.latest_version:'Nicht bestätigt';
    return known?row:null;
  }
  function render(value) {
    renderOperatingOptions(value.operating_options);
    renderAssistSetup(value.assist_setup);
    byId('maintenance-version').textContent = value.version;
    if(byId('maintenance-version-card'))byId('maintenance-version-card').textContent=value.version || '—';
    const shortLabels={current:'Aktuell',available:'Update verfügbar',other_offer:'Abweichendes Angebot',installing:'Installation läuft',skipped:'Übersprungen',version_mismatch:'Stand prüfen'};
    const store=renderStoreObservation(value.update);
    const offer=store||value.update;
    const displayState=offer?.state==='available'&&window.PilotSuiteWorkspaceModel?.releaseVersionNewer?.(store?store.installed_version:value.version,offer.latest_version)!==true?'other_offer':offer?.state;
    if(byId('maintenance-update-card'))byId('maintenance-update-card').textContent=shortLabels[displayState]||(store?'Stand prüfen':'Ungeprüft');
    if(byId('maintenance-point-count'))byId('maintenance-point-count').textContent=value.savepoint_error?'Nicht lesbar':String((value.savepoints||[]).filter(point=>point.valid===true).length);
    if(byId('maintenance-read-at'))byId('maintenance-read-at').textContent='Abruf: '+new Date().toLocaleString('de-DE');
    byId('rescue-warning').hidden = !value.rescue_mode;
    byId('update-message').textContent = store?'Store-Eintrag: '+(updateLabels[displayState]||updateLabels.unknown)+
      (store.installed_version!==value.version?' App-Laufzeit und Store-Meldung weichen ab. Prüfe die installierte Version mit „Status neu lesen“.':''):
      (updateLabels[displayState] || updateLabels.unknown)+(value.update.latest_version?' Angebot: '+value.update.latest_version:'');
    byId('native-install').textContent = value.update.source==='home_assistant_apps'?'Installierte Apps in Home Assistant öffnen':
      value.update.install_available&&displayState==='available' ? 'App-Update in Home Assistant öffnen' : 'PilotSuite in Home Assistant öffnen';
    const history = byId('release-history'); history.replaceChildren();
    for (const row of value.release_history || []) {
      const details = document.createElement('details');
      details.append(text('summary', row.version + (row.running ? ' · laufendes Paket' : '')), text('pre', row.notes));
      history.append(details);
    }
    const points = byId('savepoints'); points.replaceChildren();
    if (value.savepoint_error) points.append(text('p','Speicherpunktverzeichnis nicht lesbar. Keine Rücksetzung möglich.'));
    else if (!value.savepoints.length) points.append(text('p','Noch kein lokaler Konfigurations-Speicherpunkt.'));
    for (const point of value.savepoints || []) {
      const card = document.createElement('article');
      card.append(text('h3', point.label), text('p', point.valid ? `${new Date(point.created_at).toLocaleString('de-DE')} · ${point.version} · ${point.zone_count} Zonen · Prüfsumme gültig` : 'Beschädigt oder inkompatibel; Wiederherstellung gesperrt.'));
      if (point.valid && !value.rescue_mode) {
        const button = text('button','Wiederherstellung prüfen'); button.type='button';
        button.addEventListener('click', () => loadPreview(point.id, button)); card.append(button);
      }
      points.append(card);
    }
  }
  function invalidateReadback() {
    helperRead++; data = null; zones = [];
    publishMaintenanceRead();
    renderOperatingOptions();
    renderAssistSetup();
    byId('helper-results').replaceChildren(); byId('helper-message').textContent='';
    renderStoreObservation(null);
    byId('update-message').textContent=updateLabels.unknown;
    for(const id of ['maintenance-version','maintenance-version-card','maintenance-point-count'])if(byId(id))byId(id).textContent='—';
    if(byId('maintenance-update-card'))byId('maintenance-update-card').textContent='Nicht bestätigt';
    if(byId('maintenance-read-at'))byId('maintenance-read-at').textContent='Noch kein bestätigter aktueller Abruf';
  }
  // Both callers hold the same lock for the entire read, including both GETs.
  async function readStatus() {
    clearPreview(); invalidateReadback();
    if(byId('maintenance-update-card'))byId('maintenance-update-card').textContent='Wird geprüft';
    show('Wartungsdaten werden neu gelesen …');
    try {
      const {value,listing}=await readStatusWithDeadline();
      data = value; zones = listing.items || []; render(value);
      const select = byId('helper-zone'); select.replaceChildren();
      if (zones.length && helperZoneId && !zones.some(z=>z.zone_id === helperZoneId)) helperZoneId = '';
      if (zones.length && helperZoneId === '') {
        const prompt = text('option', 'Bitte Zone auswählen'); prompt.value = ''; prompt.disabled = true;
        select.append(prompt);
        byId('helper-message').textContent = 'Die bisherige Zone war in der Zonenliste nicht mehr enthalten. Bitte wähle eine Zone aus, bevor du Helfer prüfst.';
      }
      for (const zone of zones) { const option=text('option', zone.name); option.value=zone.zone_id; select.append(option); }
      if (zones.length) {
        if (helperZoneId === null) helperZoneId = select.value;
        else select.value = helperZoneId;
      }
      show(value.rescue_mode ? 'Rescue-Modus: keine Datenbankänderung möglich.'
        : value.savepoint_error ? 'Speicherpunktverzeichnis nicht lesbar.'
        : 'Wartungsdaten geladen. HA-Konfiguration bleibt unangetastet.');
    } catch (error) {
      invalidateReadback(); byId('savepoints').replaceChildren(); byId('release-history').replaceChildren();
      byId('helper-zone').replaceChildren(); byId('rescue-warning').hidden=true;
      const install=byId('native-install');install.textContent=install.getAttribute('href')==='/config/apps/installed'?'Installierte Apps in Home Assistant öffnen':'PilotSuite in Home Assistant öffnen';
      show(error.name==='TimeoutError'?error.message:`Aktueller Status nicht bestätigt. ${error.message}`);
    }
  }
  async function refresh(event) {
    if (busy) return;
    manualRead=!!event; lock(true);
    try { await readStatus(); } finally {
      manualRead=false; lock(false);
      // Only the initial load or a deliberate status read may present an offer.
      publishMaintenanceRead(event?.isTrusted===true);
    }
  }
  const previewDeadlineMs = 6_000;
  const previewTimeoutMessage = 'Zeitlimit: Es wurde keine Vorschau bestätigt. Du kannst „Status neu lesen“ wählen oder denselben Speicherpunkt erneut prüfen.';
  const previewCountMessage = 'Vorschau nicht bestätigt: Die Anzahl unveränderter Zonen fehlt oder ist ungültig. Du kannst denselben Speicherpunkt erneut prüfen.';
  const previewIdentityMessage = 'Vorschau nicht bestätigt: Die Kennung fehlt oder stimmt nicht mit dem ausgewählten Speicherpunkt überein. Du kannst denselben Speicherpunkt erneut prüfen.';
  async function requestPreview(pointId) {
    const request = new AbortController();
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new DOMException(previewTimeoutMessage, 'TimeoutError');
        reject(error);
        request.abort(error);
      }, previewDeadlineMs);
    });
    try {
      // One budget for fetch and JSON. Even a response that ignores abort cannot reach the UI late.
      return await Promise.race([deadline, api(`api/v1/maintenance/savepoints/${pointId}/preview`, {}, undefined, request.signal)]);
    } finally { clearTimeout(timer); }
  }
  async function loadPreview(pointId, opener) {
    if (busy || !data || data.rescue_mode) return;
    const initialFocus = document.activeElement;
    clearPreview();
    // Keep the exact trigger focusable; the busy guard prevents another activation.
    opener.setAttribute('aria-disabled','true'); lock(true, opener);
    try {
      const result = await requestPreview(pointId);
      const count = result?.preserved_zone_count;
      if (!Number.isInteger(count) || count < 0) throw new Error(previewCountMessage);
      if (result?.id !== pointId) throw new Error(previewIdentityMessage);
      preview = result;
      const list=byId('restore-consequences'); list.replaceChildren();
      for (const line of preview.consequences) list.append(text('li',line));
      const zoneList=byId('restore-zones'); zoneList.replaceChildren();
      zoneList.append(text('p','Betroffen: '+preview.zones.map(z=>z.name).join(', ')));
      zoneList.append(text('p',`${count} weitere Zonen bleiben unverändert.`));
      previewOpener = opener;
      if ([previewTimeoutMessage, previewCountMessage, previewIdentityMessage].includes(byId('maintenance-message').textContent)) show('');
      byId('restore-review').hidden=false;
      if (document.hasFocus() && document.activeElement === initialFocus) byId('restore-review').focus();
    } catch (error) { clearPreview(); show(error.message); }
    finally { opener.removeAttribute('aria-disabled'); lock(false); }
  }
  async function submitWrite(path, payload, validateReceipt, describeReceipt, unconfirmed, focusOrigins) {
    const origin = document.activeElement;
    let returnFocus = focusOrigins.includes(origin);
    // Disabling or hiding the trigger can drop focus; a later focus choice belongs to the user.
    const focusMoved = ({target}) => { if (target !== origin && target !== document.body) returnFocus = false; };
    document.addEventListener('focusin', focusMoved);
    lock(true); clearPreview(); writeOutcome = '';
    show('Warte auf die Serverquittung …');
    let receipt;
    try {
      try {
        receipt = await waitForReceipt(path, payload, validateReceipt);
      } catch (error) {
        const detail = error === writeWaitExpired ? 'Die Wartezeit im Browser ist abgelaufen; der Server kann den Auftrag weiterverarbeitet haben.'
          : error === invalidReceipt ? 'Die empfangene Quittung ist ungültig.'
          : error instanceof HttpError ? error.message : 'Keine lesbare Serverquittung erhalten.';
        writeOutcome = `Ausgang unbestätigt: ${unconfirmed}. ${detail} Ein späterer Statusabruf bestätigt den Auftrag nicht.`;
        invalidateReadback();
        show('Nutze „Status neu lesen“. Nicht auf Verdacht erneut ausführen.');
        return;
      }
      writeOutcome = describeReceipt(receipt);
      await readStatus();
    } finally {
      document.removeEventListener('focusin', focusMoved);
      lock(false);
      if (!receipt && returnFocus && document.hasFocus()) byId('maintenance-refresh').focus();
    }
  }
  byId('savepoint-form').addEventListener('submit',async event=>{
    event.preventDefault(); if (busy || !data || data.rescue_mode || data.savepoint_error) return;
    const label = byId('savepoint-label');
    await submitWrite('api/v1/maintenance/savepoints', {label:label.value},
      (status, value) => status === 201 && isSavepointId(value?.id),
      result => `Konfigurations-Speicherpunkt angelegt (Serverquittung: ${result.id}). Enthält Auswahl und ältere Rollen, keine vollständigen Zonenlabel-/Präsenz-/Lichtmodule. Für diese die native PilotSuite-App-Sicherung verwenden.`,
      'Speicherpunkt anlegen', [byId('savepoint-create'), label]);
  });
  byId('restore-confirm').addEventListener('change',()=>lock(busy));
  byId('restore-cancel').addEventListener('click',()=>{
    if (busy) return;
    const opener = previewOpener;
    clearPreview();
    opener?.focus();
  });
  function isRestoreReceipt(status, value, pointId) {
    return status === 200 && typeof value?.id === 'string' && value.id === pointId
      && Number.isSafeInteger(value.restored) && value.restored >= 0 && value.paused === true
      && isSavepointId(value.before_savepoint) && value.ha_execution === false && typeof value.replayed === 'boolean';
  }
  byId('restore-apply').addEventListener('click',async event=>{
    if (busy || !preview || !byId('restore-confirm').checked) return;
    const selected = preview;
    await submitWrite(`api/v1/maintenance/savepoints/${selected.id}/restore`,
      {sha256:selected.sha256,basis:selected.basis,confirm_paused_restore:true},
      (status, value) => isRestoreReceipt(status, value, selected.id),
      result => result.replayed ? 'Dieser Auftrag war bereits abgeschlossen. Keine erneute Wiederherstellung.'
        : `${result.restored} Zonen-Konfigurationen wiederhergestellt und pausiert. Vorher-Speicherpunkt: ${result.before_savepoint}. Keine HA-Änderung.`,
      'Wiederherstellung', [event.currentTarget]);
  });
  byId('helper-zone').addEventListener('change',event=>{
    if (busy || !data || data.rescue_mode || !zones.some(zone=>zone.zone_id===event.currentTarget.value)) return;
    helperZoneId = event.currentTarget.value;
    helperRead++; byId('helper-results').replaceChildren(); byId('helper-message').textContent='';
    byId('helper-inspect').disabled = false;
  });
  byId('helper-inspect').addEventListener('click',async()=>{
    if (busy || !data || data.rescue_mode) return;
    const zone=zones.find(z=>z.zone_id===helperZoneId); if(!zone)return;
    const id=++helperRead; inspecting=true; lock(true); byId('helper-results').replaceChildren();byId('helper-message').textContent='Konfigurationen werden ausdrücklich gelesen …';
    try {
      const result=await inspectWithDeadline(zone);
      if(id!==helperRead)return;
      if(result.zone_id!==zone.zone_id || result.revision!==zone.revision)throw new Error('Veraltete Helferantwort verworfen.');
      for(const row of result.items){
        const card=document.createElement('article'); card.append(text('h3',row.name),text('p',row.entity_id));
        card.append(text('p',row.state==='configuration_read'?'Vorhandene Konfiguration gelesen · nicht automatisch übernommen.':'Vorhandener Registereintrag · separate Prüfung nötig.'));
        card.append(text('p','PilotSuite-Rollen: '+(row.roles.join(', ')||'noch keine ausdrückliche Zuordnung')));
        const details=document.createElement('details');details.append(text('summary','Konfigurationsdetails'),text('pre',JSON.stringify(row.config,null,2)));card.append(details);
        for(const warning of row.warnings)card.append(text('p',warning));
        byId('helper-results').append(card);
      }
      byId('helper-message').textContent=`${result.items.length} vorhandene Helfer in dieser Zone. Keine Änderung und keine Neuanlage.`;
    } catch(error){if(id===helperRead)byId('helper-message').textContent=error.message+(error.name==='TimeoutError'?'':' Zone/Status gegebenenfalls neu laden.');}
    finally{inspecting=false;lock(false);}
  });
  byId('maintenance-refresh').addEventListener('click',refresh);
  refresh();
})();
