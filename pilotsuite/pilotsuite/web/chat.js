'use strict';
const byId = id => document.getElementById(id);
const productChat = document.body?.dataset?.chatProduct === 'true';
// The Brain opens the same chat with a static mode marker, not a payload.
// In that mode even the local model catalogue waits for an explicit action.
const brainDraftEntry=productChat&&location.hash==='#styx-brain-draft';
// Only the owning App's exact same-origin chat utility shares the parent
// modal history entry, regardless of which chat subview was opened first.
const chatUtilityEntry=productChat&&window.frameElement?.dataset?.psChatPanel==='true';
let catalogueRequested=!brainDraftEntry;
const chatCatalogueCheck=byId('chat-catalogue-check');
const form = byId('chat-form');
const mode = byId('chat-mode');
const model = byId('chat-model');
const send = byId('chat-send');
const input = byId('chat-prompt');
const log = byId('chat-log');
const status = byId('chat-status');
let modelCatalogStatus = status.textContent;
const reset = byId('chat-new');
const consent = byId('cloud-consent');
const archive = byId('chat-archive');
const choices = {local: [], cloud: []};
let scopes = [];
let history = [];
let busy = false;
const styxProviders = {ollama_local:'Ollama (lokal)', openai:'OpenAI', ollama_cloud:'Ollama Cloud'};
const styxAvailability = {ready:'Bereit', not_configured:'Nicht konfiguriert', unavailable:'Nicht verfügbar'};
const styxSettingsView = byId('styx-settings');
const styxDialog = byId('chat-dialog');
const styxSettingsForm = byId('styx-settings-form');
const styxSettingsStatus = byId('styx-settings-status');
const styxSettingsRetry = byId('styx-settings-retry');
const styxSettingsSave = byId('styx-settings-save');
const styxSettingsData = byId('styx-settings-data');
const styxConnectionsStatus = byId('styx-connections-status');
const styxConnectionsRetry = byId('styx-connections-retry');
const styxOllamaForm = byId('styx-ollama-cloud-form');
const styxOllamaEdit = byId('styx-ollama-cloud-edit');
const styxOllamaKey = byId('styx-ollama-cloud-key');
const styxOllamaModels = byId('styx-ollama-cloud-models');
const styxOllamaSave = byId('styx-ollama-cloud-save');
const styxOllamaRemove = byId('styx-ollama-cloud-remove');
const styxOllamaStates = {
  not_configured:'Kein Schlüssel gespeichert.',
  saved:'Schlüssel gespeichert. Modellantwort nicht geprüft.',
  owner_managed:'Auf dem Server verwaltet. Modellantwort nicht geprüft.',
  storage_unavailable:'Schlüsselspeicher nicht verfügbar.',
  binding_conflict:'Anschluss gesperrt: Zugangsdaten sind nicht getrennt.',
};
const styxOpenAIStates = {
  not_configured:'Nicht auf dem Server eingerichtet.',
  owner_managed:'Auf dem Server verwaltet. Modellantwort nicht geprüft.',
  binding_conflict:'Anschluss gesperrt: Zugangsdaten sind nicht getrennt.',
};
const styxModelLimit = 24;
let styxConnections = null;
let styxConnectionsBusy = false;
let styxConnectionWriting = false;
const styxFields = ['primary', 'fallback'].map(name => ({name,
  provider:byId(`styx-${name}-provider`), model:byId(`styx-${name}-model`)}));
let styxSettings = null;
let styxSettingsBusy = false;
const styxCloud = route => Boolean(route && route.provider !== 'ollama_local');
const styxAppModel = route => route?.provider !== 'openai'
  || styxSettings?.providers.openai.app_models?.includes(route.model) !== false;
const map = byId('brain-map');
const regions = byId('brain-zones');
const signal = byId('brain-signal');
const time = byId('brain-time');
const brainStatus = byId('brain-status');
const mapRegions = byId('brain-map-regions');
const mapPrev = byId('brain-map-prev');
const mapNext = byId('brain-map-next');
const brainReload = byId('brain-reload');
const REGIONS_PER_PAGE = 4;
let zoneCatalog = [];
let catalogInvalid = false;
let regionPage = 0;
let region = null;
let times = [];
let replay = null;
let evidenceViews = [];
let evidenceView = null;
let pendingDraft = null;
const graphParams = new URLSearchParams(location.search);
const graphKeys = ['zone','revision','automation','timeline'];
const graphEntry = !productChat && graphKeys.some(key => graphParams.has(key));
let graphEntryBlocked = graphEntry;
const scopedPanel = byId('brain-scoped');
const question = byId('brain-question');
const runTime = byId('brain-run');
const runChoice = byId('brain-run-choice');
const brainView = byId('brain-view');
function brainRendererUnavailable() {
  brainView.hidden = true;
  byId('brain-render-error').hidden = false;
}
let scene;
try { if (!productChat) scene = new BrainScene(brainView, mapRegions, brainRendererUnavailable); }
catch { brainRendererUnavailable(); }

function controls() {
  if (productChat) {
    const primary = styxSettings?.primary;
    const withheld = styxSettings?.withheld?.primary === true;
    const locked = busy || styxSettingsBusy || styxConnectionWriting;
    const routeMeasurement=window.PilotSuiteWorkspaceModel?.localStyxMeasurementIntent;
    const local=typeof routeMeasurement==='function'&&routeMeasurement(input.value)===true;
    send.disabled = locked || typeof routeMeasurement!=='function' || !local&&(!styxSettings || withheld || (!primary && !styxSettings.default_local_model)
      || !styxAppModel(primary) || (styxCloud(primary) && !consent.checked));
    for (const el of [mode, model, input, reset, consent]) el.disabled = locked;
    form.setAttribute('aria-busy', String(busy));
    updateStyxSettingsControls();
    if(chatCatalogueCheck){chatCatalogueCheck.hidden=!brainDraftEntry||!!styxSettings;chatCatalogueCheck.disabled=locked;}
    const connectionLocked = !window.isSecureContext || locked || styxConnectionsBusy;
    for (const el of [styxOllamaKey, styxOllamaModels, styxOllamaSave]) el.disabled = connectionLocked || styxOllamaEdit.hidden;
    styxOllamaRemove.disabled = connectionLocked || styxOllamaRemove.hidden;
    styxConnectionsRetry.disabled = styxConnectionsBusy;
    styxOllamaForm.setAttribute('aria-busy', String(styxConnectionWriting));
    return;
  }
  const replayLocked = busy || catalogInvalid;
  const scopedReady = evidenceView && (evidenceView.kind !== 'why' || runTime.value);
  model.required = !evidenceView;
  send.disabled = replayLocked || graphEntryBlocked || (!evidenceView && !model.value) || (region !== null && !replay && !scopedReady)
    || (mode.value === 'cloud' && !consent.checked);
  for (const el of [model, reset, input, consent]) el.disabled = busy;
  mode.disabled = archive.disabled = busy || region !== null;
  signal.disabled = replayLocked || Boolean(evidenceView) || !region?.signals.length;
  time.disabled = replayLocked || Boolean(evidenceView) || !times.length;
  question.disabled = replayLocked;
  runTime.disabled = replayLocked || !evidenceView?.times.length;
  byId('brain-clear').disabled = replayLocked || !region;
  for (const el of [...regions.children, ...mapRegions.children]) el.disabled = replayLocked;
  mapPrev.disabled = replayLocked || !regionPage;
  mapNext.disabled = replayLocked || (regionPage + 1) * REGIONS_PER_PAGE >= zoneCatalog.length;
  brainReload.disabled = busy;
  form.setAttribute('aria-busy', String(busy));
}
function clearChat() {
  history = [];
  log.replaceChildren();
  input.value = '';
  consent.checked = false;
  controls();
}
function refreshChoices() {
  model.replaceChildren();
  for (const name of choices[mode.value]) {
    const option = document.createElement('option');
    option.value = option.textContent = name;
    model.append(option);
  }
  if (!model.options.length) model.add(new Option('Kein Modell verfügbar', ''));
  byId('cloud-choice').hidden = mode.value !== 'cloud';
  byId('chat-archive-choice').hidden = mode.value !== 'local' || !scopes.length;
  describeScope();
  controls();
}
function describeScope() {
  byId('chat-privacy').textContent = evidenceView ? 'Die Auswahl bestimmt die synthetische Belegfrage. Der Nachrichtentext ändert die Quelle nicht. Keine Modellinferenz, kein Live-Zugriff.'
    : region ? 'Styx erklärt nur den ausgewählten Kontext, lokal und ohne zu schalten.' : mode.value === 'cloud'
    ? 'Nur der hier eingegebene Gesprächsverlauf wird an Ollama übermittelt. Keine Hausdaten eingeben.'
    : archive.value
      ? 'Nur geprüfte historische Belege für den gewählten Teilraum. Keine Live-Abfrage oder Schaltung.'
      : productChat ? 'Nur die aktuelle Frage geht an das integrierte Modell. Keine Hausdaten, keine Steuerung.'
      : 'Allgemeine lokale Modellantwort ohne Hausbelege. Dieser Test liest und schaltet dein Haus nicht.';
}
const describeStyxRoute = route => `${styxProviders[route.provider]} · ${route.model}`;
const styxWithheldPrimary = 'Gespeichertes Primärmodell nicht verfügbar. Bitte in den Styx-Einstellungen neu auswählen oder zurücksetzen.';
const styxAppPrimaryBlocked = 'Das Primärmodell ist nicht für den App-Chat freigegeben.';

function renderStyxRouting() {
  const configured = byId('styx-configured');
  const primary = styxSettings?.primary;
  const fallback = styxSettings?.fallback;
  const withheld = styxSettings?.withheld;
  const defaultModel = styxSettings?.default_local_model;
  configured.hidden = !primary && !withheld?.primary && !defaultModel;
  configured.textContent = withheld?.primary ? styxWithheldPrimary : primary
    ? `Konfiguriert: ${describeStyxRoute(primary)} · Fallback: ${fallback ? describeStyxRoute(fallback) : withheld?.fallback ? 'nicht verfügbar' : 'keiner'}`
    : defaultModel ? `Lokaler Standard: ${defaultModel} · ändern in den Styx-Einstellungen.` : '';
  const cloudRoutes = styxAppModel(primary) ? [primary, fallback].filter(route => styxCloud(route) && styxAppModel(route)) : [];
  const [cloudRoute] = cloudRoutes;
  byId('cloud-choice').hidden = !cloudRoute;
  const cloudLabel = byId('cloud-consent-text');
  if (cloudRoute) cloudLabel.textContent = styxCloud(primary)
    ? `Diese Nachricht für Online-Anbieter freigeben (${cloudRoutes.map(describeStyxRoute).join(' → ')}).`
    : `Online-Fallback für diese Nachricht erlauben: ${describeStyxRoute(cloudRoute)}.`;
  byId('chat-privacy').textContent = 'Messwertbezogene Fragen prüft Styx lokal in deiner bestätigten Home-Assistant-Sitzung, ohne Modell. Andere Nachrichten gehen nur an das gewählte Modell. Keine Steuerung.';
  controls();
}

function populateStyxModels(field, saved = '') {
  const catalog = styxSettings.providers[field.provider.value];
  const names = catalog?.models ?? [];
  field.model.replaceChildren(new Option(catalog ? 'Modell wählen' : '–', ''),
    ...names.map(name => {
      const {app_models, assist_models} = catalog;
      const app = app_models?.includes(name);
      const assist = assist_models?.includes(name);
      const scope = app === assist ? '' : assist ? ' (nur HA Assist)' : ' (nur App-Chat)';
      return new Option(name + scope, name);
    }));
  if (saved && !names.includes(saved)) field.model.add(new Option(`${saved} (nicht gelistet)`, saved));
  field.model.value = saved;
}

// A withheld reference is still saved. Only a fresh choice in that slot can replace it.
const styxPendingChoice = 'withheld';
function incompleteStyxChoice({name, provider, model, chosen}) {
  return (styxSettings?.withheld?.[name] && (provider.value === styxPendingChoice || provider.value !== chosen))
    || (provider.value && !model.value);
}

function renderStyxSettings() {
  const list = (id, lines) => byId(id).replaceChildren(...lines.map(text => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  }));
  if (!styxSettings) {
    styxSettingsData.hidden = true;
    list('styx-providers', []);
    list('styx-recommendations', []);
    for (const field of styxFields) {
      field.provider.replaceChildren();
      field.model.replaceChildren();
    }
    return;
  }
  const {providers, recommendations} = styxSettings;
  list('styx-providers', Object.entries(styxProviders).map(([id, name]) => {
    const {status: state, app_models, assist_models} = providers[id];
    const availability = id !== 'ollama_local' && state === 'ready'
      ? `${app_models?.length === 0 && assist_models?.length ? 'Nur für HA Assist freigegeben'
        : assist_models?.length === 0 && app_models?.length && styxSettings.assist_text !== 'off'
          ? 'Nur für App-Chat freigegeben' : 'Eingerichtet'} · Antwort noch nicht geprüft`
      : styxAvailability[state];
    return `${name} · ${availability}`;
  }));
  list('styx-recommendations', recommendations.length
    ? recommendations.map(({model, reason}) => `${model} – ${reason}`) : ['Keine Empfehlungen verfügbar.']);
  for (const field of styxFields) {
    const saved = styxSettings[field.name];
    field.chosen = null;
    field.provider.replaceChildren(new Option(field.name === 'primary' ? 'Keiner · lokale Modellauswahl' : 'Keiner', ''),
      ...Object.entries(styxProviders).map(([id, label]) => new Option(label, id)));
    if (styxSettings.withheld?.[field.name]) {
      const pending = new Option('Gespeicherte Auswahl nicht verfügbar', styxPendingChoice);
      pending.disabled = true;
      field.provider.add(pending);
      field.provider.value = styxPendingChoice;
    } else field.provider.value = saved?.provider ?? '';
    populateStyxModels(field, saved?.model);
  }
  styxSettingsData.hidden = false;
}

function updateStyxSettingsControls() {
  const pending = styxSettingsBusy || styxConnectionWriting;
  const locked = !styxSettings || pending || busy;
  const primary = styxFields[0].provider.value;
  for (const {name, model, provider} of styxFields) {
    const catalog = styxSettings?.providers[provider.value];
    const resetOnly = name === 'fallback' && (!primary || primary === styxPendingChoice);
    provider.disabled = locked || (resetOnly && provider.value !== styxPendingChoice);
    for (const option of provider.options) {
      const entry = styxSettings?.providers[option.value];
      if (entry) option.disabled = resetOnly || (styxSettings[name]?.provider !== option.value
        && (entry.status !== 'ready' || !entry.models.length));
    }
    model.disabled = provider.disabled || catalog?.status !== 'ready';
  }
  styxSettingsRetry.disabled = busy || pending;
  styxSettingsSave.disabled = locked || styxFields.some(incompleteStyxChoice);
  styxSettingsForm.setAttribute('aria-busy', String(styxSettingsBusy));
}

function validStyxSettings(value) {
  const object = data => data !== null && typeof data === 'object' && !Array.isArray(data);
  const text = field => typeof field === 'string' && Boolean(field.trim());
  const validRoute = route => route === null || (object(route) && Object.hasOwn(styxProviders, route.provider) && text(route.model));
  return object(value) && (value.default_local_model == null || text(value.default_local_model))
    && text(value.revision) && validRoute(value.primary) && validRoute(value.fallback) && (value.primary || !value.fallback)
    && (value.withheld === undefined || (object(value.withheld)
      && ['primary','fallback'].every(slot => typeof value.withheld[slot] === 'boolean' && (!value.withheld[slot] || value[slot] === null))))
    && object(value.providers) && Object.keys(styxProviders).every(id => {
      const state = value.providers[id];
      return object(state) && Object.hasOwn(styxAvailability, state.status) && Array.isArray(state.models) && state.models.every(text)
        && (id !== 'openai' || (state.app_models === undefined && state.assist_models === undefined)
          || [state.app_models, state.assist_models].every(models => Array.isArray(models) && models.every(model => state.models.includes(model))));
    }) && Array.isArray(value.recommendations) && value.recommendations.every(row => object(row) && text(row.model) && text(row.reason));
}

function invalidateStyxSettings(text) {
  styxSettings = null;
  consent.checked = false;
  styxSettingsStatus.textContent = text;
  styxSettingsRetry.hidden = false;
}

async function requestStyxSettings(payload, {afterConnectionWrite = false} = {}) {
  if (styxSettingsBusy || busy || (styxConnectionWriting && !afterConnectionWrite)) return;
  const saving = Boolean(payload);
  const focus = document.activeElement;
  styxSettingsBusy = true;
  styxOllamaKey.value = '';
  styxSettingsRetry.hidden = true;
  consent.checked = false;
  styxSettingsStatus.textContent = saving ? 'Einstellungen werden gespeichert …' : 'Einstellungen werden geladen …';
  if (!saving) {
    styxSettings = null;
    renderStyxSettings();
    renderStyxRouting();
  } else controls();
  try {
    const options = {method:saving ? 'PUT' : 'GET', cache:'no-store', headers:{'X-PilotSuite-Chat':'1'}};
    if (saving) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(payload);
    }
    const response = await fetch('api/v1/chat/settings', options);
    const value = await response.json();
    if (!response.ok || !validStyxSettings(value)) {
      throw new Error(!response.ok && typeof value?.error === 'string' ? value.error : '');
    }
    styxSettings = value;
    const assistNotice = {
      legacy_conflict: ' Alte Assist-Modellwerte weichen ab. Assist-Text bleibt gesperrt. Prüfe die gemeinsame Auswahl und bestätige sie mit Speichern; die bisherigen Werte bleiben unverändert.',
      selection_required: ' Für Offline-Assist ein mitgeliefertes lokales Primärmodell ohne Fallback speichern. Für Online-Assist OpenAI als Primäranbieter und einen zulässigen lokalen Fallback wählen.',
      offline_selection: value.withheld?.primary
        ? ' Offline-Auswahl gespeichert, das lokale Primärmodell ist derzeit nicht verfügbar. Kein Fallback.'
        : ' Offline-Auswahl gespeichert: lokales Modell ohne Cloud-Zugang und ohne Fallback. Die private Assist-Anbindung bleibt erforderlich.',
      configured_selection: value.providers.openai.assist_models?.includes(value.primary?.model) === false
        ? ' Gemeinsame Auswahl gespeichert; das Primärmodell ist nicht für HA Assist freigegeben.'
        : ' App-Chat und Assist teilen diese Auswahl; Assist benötigt weiterhin eine eigene Textfreigabe.',
    };
    styxSettingsStatus.textContent = (saving ? 'Einstellungen gespeichert.' : 'Einstellungen geladen.')
      + (Object.hasOwn(assistNotice, value.assist_text) ? assistNotice[value.assist_text] : '');
    const missing = [value.withheld?.primary && 'Primärmodell', value.withheld?.fallback && 'Fallback'].filter(Boolean);
    if (missing.length) {
      styxSettingsStatus.textContent += ` Die gespeicherte Auswahl für ${missing.join(' und ')} ist derzeit nicht verfügbar. Einstellungen neu laden, neu wählen oder mit „Keiner“ zurücksetzen.`;
      styxSettingsRetry.hidden = false;
    }
    status.textContent = value.withheld?.primary ? styxWithheldPrimary
      : !styxAppModel(value.primary) ? styxAppPrimaryBlocked
      : value.primary || value.default_local_model
      ? 'Bereit für deine Nachricht.' : 'Kein lokales Chatmodell erreichbar.';
  } catch (error) {
    const reason = !afterConnectionWrite && error.message && !(error instanceof TypeError || error instanceof SyntaxError)
      ? ` ${error.message}` : '';
    invalidateStyxSettings(`${saving ? 'Speichern nicht bestätigt.' : 'Einstellungen nicht verfügbar.'}${reason} Bitte neu laden.`);
    status.textContent = 'Styx-Einstellungen sind nicht bestätigt. Bitte in den Styx-Einstellungen neu laden.';
  } finally {
    styxSettingsBusy = false;
    renderStyxSettings();
    renderStyxRouting();
    if (!styxSettingsView.hidden && (document.activeElement === document.body || document.activeElement === focus)) {
      if (focus === styxSettingsRetry || focus === styxSettingsSave) {
        (styxSettings ? styxSettingsSave : styxSettingsRetry).focus();
      }
    }
  }
}

function renderStyxConnections() {
  const cloud = styxConnections?.ollama_cloud;
  const editable = window.isSecureContext && ['not_configured', 'saved'].includes(cloud?.status);
  const removable = window.isSecureContext && cloud?.removable === true;
  byId('styx-ollama-cloud-status').textContent = styxOllamaStates[cloud?.status] ?? '';
  byId('styx-openai-status').textContent = styxOpenAIStates[styxConnections?.openai.status] ?? '';
  const listed = byId('styx-ollama-cloud-listed');
  listed.hidden = editable || !cloud?.models.length;
  listed.textContent = listed.hidden ? '' : `Freigegebene Modell-IDs: ${cloud.models.join(', ')}`;
  styxOllamaForm.hidden = !editable && !removable;
  styxOllamaEdit.hidden = styxOllamaSave.hidden = !editable;
  styxOllamaModels.value = editable ? cloud.models.join(', ') : '';
  styxOllamaSave.textContent = cloud?.status === 'saved' ? 'Schlüssel ersetzen' : 'Schlüssel speichern';
  styxOllamaRemove.hidden = !removable;
  const help = byId('styx-ollama-cloud-remove-help');
  help.hidden = !removable || editable;
  help.textContent = help.hidden ? '' : cloud.status === 'owner_managed'
    ? 'Entfernt nur den in Styx gespeicherten Schlüssel. Der auf dem Server verwaltete Zugang bleibt erhalten.'
    : 'Entferne den in Styx gespeicherten Schlüssel, bevor du einen neuen speicherst.';
}

async function fetchStyxConnections(method = 'GET', body) {
  const headers = {'X-PilotSuite-Chat':'1'};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch('api/v1/chat/connections', {
    method, cache:'no-store', credentials:'same-origin', mode:'same-origin', redirect:'error', headers, body,
  });
  if (!response.ok) {
    let cause = response.status;
    if (method !== 'GET' && response.status === 503) {
      const failure = await response.json().catch(() => null);
      if (failure?.code === 'credentials_commit_uncertain') cause = 'credentials_commit_uncertain';
    }
    throw new Error('Connection request failed', {cause});
  }
  const value = await response.json();
  const cloud = value?.ollama_cloud;
  if (typeof cloud?.status !== 'string' || !Object.hasOwn(styxOllamaStates, cloud.status) || typeof cloud.removable !== 'boolean'
    || !Array.isArray(cloud.models) || cloud.models.length > styxModelLimit
    || !cloud.models.every(name => typeof name === 'string' && name.trim())
    || typeof value.openai?.status !== 'string' || !Object.hasOwn(styxOpenAIStates, value.openai.status)) throw new Error();
  return {ollama_cloud:{status:cloud.status, models:cloud.models, removable:cloud.removable}, openai:{status:value.openai.status}};
}

async function requestStyxConnections(method = 'GET', body) {
  const writing = method !== 'GET';
  if (styxConnectionsBusy || (writing && !window.isSecureContext)) return;
  const focus = document.activeElement;
  styxConnectionsBusy = true;
  styxConnectionWriting = writing;
  if (writing) consent.checked = false;
  styxOllamaKey.value = '';
  styxConnections = null;
  styxConnectionsRetry.hidden = true;
  styxConnectionsStatus.textContent = writing ? 'Änderung wird gespeichert …' : 'Verbindungsstatus wird geladen …';
  renderStyxConnections();
  controls();
  let notice = '';
  let preferencesRefresh;
  try {
    if (writing) {
      try {
        const request = fetchStyxConnections(method, body);
        body = undefined;
        const result = await request;
        const deleting = method === 'DELETE';
        const cloud = result.ollama_cloud;
        if (deleting ? cloud.removable : cloud.status !== 'saved' || !cloud.removable) throw new Error();
        notice = deleting ? 'Schlüssel entfernt. ' : 'Schlüssel gespeichert. ';
      } catch (error) {
        if (error.cause === 'credentials_commit_uncertain') {
          notice = 'Änderung sichtbar, nach Neustart nicht bestätigt. ';
        } else {
          notice = method === 'PUT' && error.cause === 400
            ? 'Änderung abgelehnt. Bitte Schlüssel und Modell-IDs prüfen. ' : 'Änderung nicht bestätigt. ';
        }
      }
      preferencesRefresh = requestStyxSettings(undefined, {afterConnectionWrite: true});
    }
    styxConnections = await fetchStyxConnections();
    notice += writing ? 'Verbindungsstatus neu geladen.' : 'Verbindungsstatus geladen.';
  } catch {
    notice += 'Verbindungsstatus nicht verfügbar. Bitte neu laden.';
  } finally {
    if (writing) {
      await preferencesRefresh;
      if (!styxSettings) notice += ' Styx-Einstellungen konnten nicht neu geladen werden.';
    }
    styxConnectionsRetry.hidden = Boolean(styxConnections && styxConnections.ollama_cloud.status !== 'storage_unavailable');
    styxConnectionsBusy = false;
    styxConnectionWriting = false;
    renderStyxConnections();
    controls();
    styxConnectionsStatus.textContent = notice;
    if (!styxSettingsView.hidden && (document.activeElement === document.body || document.activeElement === focus)
      && (focus === styxConnectionsRetry || styxOllamaForm.contains(focus))) {
      const next = !styxConnectionsRetry.hidden ? styxConnectionsRetry
        : !styxOllamaKey.disabled ? (focus === styxOllamaSave ? styxOllamaSave : styxOllamaKey)
        : !styxOllamaRemove.disabled ? styxOllamaRemove : styxConnectionsStatus;
      next.focus();
    }
  }
}

let styxTurn = null;
const abandonStyxTurn = () => {
  const turn = styxTurn;
  if (!turn) return;
  styxTurn = null;
  turn.abort();
  busy = false;
  status.textContent = 'Antwort nicht übernommen. Deine Eingabe bleibt erhalten.';
  controls();
};

if (productChat) {
  byId('chat-eyebrow').textContent = 'STYX · DIALOG';
  byId('styx-settings-link').hidden = false;
  byId('styx-connections-https').hidden = window.isSecureContext;
  for (const field of styxFields) {
    field.provider.addEventListener('change', () => {
      field.chosen = field.provider.value;
      populateStyxModels(field);
      if (field.name === 'primary' && !field.provider.value) {
        const fallback = styxFields[1];
        fallback.provider.value = styxSettings.withheld?.fallback && fallback.chosen !== '' ? styxPendingChoice : '';
        populateStyxModels(fallback);
      }
      updateStyxSettingsControls();
    });
    field.model.addEventListener('change', updateStyxSettingsControls);
  }
  styxSettingsForm.addEventListener('submit', event => {
    event.preventDefault();
    if (styxSettingsSave.disabled || styxFields.some(incompleteStyxChoice)) return;
    const payload = Object.fromEntries(styxFields.map(({name, provider, model}) =>
      [name, provider.value ? {provider:provider.value, model:model.value} : null]));
    if (styxSettings.assist_text === 'legacy_conflict') payload.settings_revision = styxSettings.revision;
    requestStyxSettings(payload);
  });
  styxSettingsRetry.addEventListener('click', () => {catalogueRequested=true;requestStyxSettings();if(brainDraftEntry&&!styxConnections)requestStyxConnections();});
  chatCatalogueCheck?.addEventListener('click',()=>{catalogueRequested=true;requestStyxSettings();});
  styxConnectionsRetry.addEventListener('click', () => requestStyxConnections());
  const hermesTest=byId('styx-hermes-test'),hermesStatus=byId('styx-hermes-status');
  const hermesInitialStatus=hermesStatus?.textContent??'';
  let hermesTestRun=null;
  const hermesViewCurrent=()=>hermesTest?.isConnected&&hermesStatus?.isConnected&&
    location.hash==='#styx-settings'&&!styxSettingsView.hidden&&!document.hidden&&document.visibilityState!=='hidden';
  const cancelHermesTest=()=>{
    const old=hermesTestRun;hermesTestRun=null;
    if(old){clearTimeout(old.timer);old.controller.abort();}
    if(hermesTest&&hermesStatus){hermesTest.disabled=false;hermesStatus.textContent=hermesInitialStatus;}
  };
  if(hermesTest&&hermesStatus&&!document.body?.dataset?.styxNativeHermes){
    hermesTest.hidden=false;
    hermesTest.addEventListener('click',async event=>{
      if(event.isTrusted!==true||hermesTest.hidden||hermesTest.disabled||hermesTestRun||!hermesViewCurrent())return;
      const run=hermesTestRun={controller:new AbortController(),timer:null,deadline:performance.now()+20000};
      const current=()=>hermesTestRun===run&&hermesViewCurrent();
      const unconfirmed='Verbindung nicht bestätigt. HTTPS-Zertifikat und Anschluss prüfen.';
      hermesTest.disabled=true;hermesStatus.textContent='Administrator und Hermes-Modellliste werden geprüft …';
      // Bound the visible wait for headers and JSON, not the server's receipt.
      // No automatic repeat; a submitted read may already have reached Hermes.
      const expireCurrent=()=>{
        if(hermesTestRun!==run)return;
        const visible=current();cancelHermesTest();
        if(visible)hermesStatus.textContent='Zeitlimit beim Prüfen. Modellliste nicht bestätigt. Keine automatische Wiederholung.';
      };
      // A settled transport continuation may run before a delayed timer task.
      const currentBeforeDeadline=()=>{
        if(!current())return false;
        if(performance.now()>=run.deadline){expireCurrent();return false;}
        return true;
      };
      run.timer=setTimeout(expireCurrent,20000);
      try{
        const reply=await fetch('api/v1/chat/hermes-models',{method:'POST',headers:{'X-PilotSuite-Chat':'1'},cache:'no-store',redirect:'error',signal:run.controller.signal});
        if(!currentBeforeDeadline())return;
        const data=await reply.json();
        if(!currentBeforeDeadline())return;
        const configuredNotes={matched:'Konfigurierte Modell-ID gemeldet.',missing:'Konfigurierte Modell-ID nicht gemeldet.',invalid:'Konfigurierte Modell-ID ungültig.'};
        const connected=!!data&&typeof data==='object'&&!Array.isArray(data)&&data.status==='connected'&&
          Number.isInteger(data.model_count)&&data.model_count>=0&&data.model_count<=64;
        const fields=connected?Object.keys(data).sort().join(','):'';
        const configured=fields==='configured_model,model_count,status'&&typeof data.configured_model==='string'&&
          Object.hasOwn(configuredNotes,data.configured_model)&&(data.configured_model!=='matched'||data.model_count>0);
        if(!reply.redirected&&reply.ok===true&&connected&&(fields==='model_count,status'||configured)){
          const countNote=data.model_count===0?'Modellliste erreichbar, aber kein Modell verfügbar. Kein Chat getestet.':
            'Modellliste bestätigt: '+data.model_count+' Modelle. Kein Chat getestet.';
          hermesStatus.textContent=countNote+(configured?' '+configuredNotes[data.configured_model]:'');
        }
        else{
          const messages={not_configured:'Separater Hermes-Anschluss nicht bestätigt. In der PilotSuite-App-Konfiguration https://homeassistant.local:8443 und das eigene Hermes Access Password (16–512 druckbare ASCII-Zeichen, ohne Leerzeichen) prüfen. Nicht den Assist-Schlüssel verwenden; ein unverändertes Passwort nicht ersetzen.',
            authority_unavailable:'Aktuelle Administratorberechtigung oder geprüfte Home-Assistant-Version nicht bestätigt.',
            denied:'Verbindungstest nur für bestätigte Administratoren im Ingress.',
            auth_failed:'Hermes hat die Zugangsdaten abgelehnt.',
            invalid_ca:'CA-Eintrag ungültig. Nur ein öffentliches CA-Zertifikat im PEM-Format eintragen.',
            tls_untrusted:'HTTPS-Zertifikat oder Hostname nicht bestätigt. Vertrauenswürdige Hermes-CA in der App-Konfiguration eintragen oder Zertifikat korrigieren.',
            busy:'Ein Verbindungstest läuft bereits.'};
          const status=data?.status;
          const negativeAllowed=!reply.redirected&&(reply.ok===true||
            reply.status===403&&['denied','authority_unavailable'].includes(status)||reply.status===429&&status==='busy');
          hermesStatus.textContent=negativeAllowed&&Object.hasOwn(messages,status)?messages[status]:unconfirmed;
        }
      }catch{if(currentBeforeDeadline())hermesStatus.textContent='Verbindung nicht bestätigt.';}
      finally{clearTimeout(run.timer);if(hermesTestRun===run){if(!current())cancelHermesTest();else{hermesTestRun=null;hermesTest.disabled=false;}}}
    });
    document.addEventListener('visibilitychange',()=>{if(document.hidden||document.visibilityState==='hidden')cancelHermesTest();});
    addEventListener('pagehide',cancelHermesTest);
    addEventListener('pageshow',event=>{if(event.persisted===true)cancelHermesTest();});
  }

  styxOllamaForm.addEventListener('submit', event => {
    event.preventDefault();
    const key = styxOllamaKey.value;
    styxOllamaKey.value = '';
    if (styxOllamaEdit.hidden || styxOllamaSave.disabled) return;
    const models = styxOllamaModels.value.split(',').map(name => name.trim());
    if (!key.trim() || key.length > styxOllamaKey.maxLength) {
      styxConnectionsStatus.textContent = 'Bitte einen API-Schlüssel mit höchstens 512 Zeichen eingeben.';
      styxOllamaKey.focus();
    } else if (models.length > styxModelLimit || models.some(name => !name)) {
      styxConnectionsStatus.textContent = 'Bitte 1 bis 24 exakte Modell-IDs eingeben, jeweils durch ein Komma getrennt.';
      styxOllamaModels.focus();
    } else {
      requestStyxConnections('PUT', JSON.stringify({key, models}));
    }
  });
  styxOllamaRemove.addEventListener('click', () => {
    if (!styxOllamaRemove.hidden && !styxOllamaRemove.disabled) requestStyxConnections('DELETE');
  });
  const clearStyxOllamaKey = () => { styxOllamaKey.value = ''; };
  byId('styx-openai-connect').addEventListener('click', clearStyxOllamaKey);
  addEventListener('pagehide', clearStyxOllamaKey);
  const syncStyxView = focus => {
    clearStyxOllamaKey();cancelHermesTest();
    const settings = location.hash === '#styx-settings';
    styxDialog.hidden = settings;
    styxSettingsView.hidden = !settings;
    if (focus || settings) byId(settings ? 'styx-settings-heading' : 'chat-heading').focus();
    if (settings) {
      if(catalogueRequested){requestStyxSettings();requestStyxConnections();}
      else{styxSettingsStatus.textContent='Textanbieter erst bewusst prüfen.';styxSettingsRetry.hidden=false;}
    }
  };
  addEventListener('hashchange', event => {
    if (new URL(event.newURL).hash === '#styx-settings') abandonStyxTurn();
    syncStyxView(true);
  });
  if(brainDraftEntry||chatUtilityEntry)document.addEventListener('click',event=>{
    const link=event.target.closest('a[href]');
    const target=link?.getAttribute('href');
    if(!['#styx-settings','#chat-dialog'].includes(target)||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    // The parent owns the one modal history entry. Changing its internal
    // subview must not insert iframe history steps before the parent return.
    event.preventDefault();
    if(target==='#styx-settings')abandonStyxTurn();
    window.history.replaceState(window.history.state,'',target);syncStyxView(true);
  });
  addEventListener('pagehide', abandonStyxTurn);
  syncStyxView(false);
  if (styxSettingsView.hidden&&catalogueRequested) requestStyxSettings();
  else if(brainDraftEntry&&!catalogueRequested){status.textContent='Textanbieter erst bewusst prüfen. Dein Entwurf bleibt lokal.';controls();}
}

async function submitStyxTurn(text) {
  if (styxTurn || styxDialog.hidden || location.hash === '#styx-settings') return;
  const turn = styxTurn = new AbortController();
  const current = () => styxTurn === turn && !styxDialog.hidden && location.hash !== '#styx-settings';
  const messages = [{role:'user', content:text}];
  const managed = Boolean(styxSettings.primary);
  const payload = {messages, cloud_consent:managed && consent.checked, settings_revision:styxSettings.revision};
  if (!managed) payload.default_local_model = styxSettings.default_local_model;
  const noAnswer = 'Keine Antwort. Bitte erneut versuchen.';
  consent.checked = false;
  busy = true;
  log.replaceChildren();
  controls();
  status.textContent = 'Antwort wird erzeugt …';
  try {
    const response = await fetch('api/v1/chat', {method:'POST', cache:'no-store',
      headers:{'Content-Type':'application/json','X-PilotSuite-Chat':'1'}, body:JSON.stringify(payload), signal:turn.signal});
    const result = await response.json().catch(() => null);
    if (!current()) return;
    if (response.status === 409) {
      const error = typeof result?.error === 'string' ? result.error : 'Styx-Einstellungen wurden geändert.';
      const message = `${error} Bitte in den Styx-Einstellungen neu laden.`;
      invalidateStyxSettings(message);
      renderStyxSettings();
      renderStyxRouting();
      status.textContent = message;
      return;
    }
    if (!response.ok) {
      status.textContent = typeof result?.error === 'string' ? result.error : noAnswer;
      return;
    }
    if(result?.mode==='zone_review'&&typeof result.answer==='string'){
      append('Du',text);append('Styx · Zonenauskunft',result.answer);
      const link=document.createElement('a');
      link.href=new URL('./#ps-native-styx',location.href).href;
      link.dataset.psStyxLocal='true';
      link.textContent='Lokale Zonenauskunft öffnen';
      log.lastElementChild.append(link);input.value='';
      status.textContent='Keine Modellanfrage. Die lokale Auskunft öffnet leer; deine Chatfrage wird nicht weitergegeben.';
      return;
    }
    const provider = result?.provider ?? (managed ? null : 'ollama_local');
    const cloud = provider !== 'ollama_local';
    if (typeof result?.answer !== 'string' || typeof result.model !== 'string' || !result.model.trim()
        || !Object.hasOwn(styxProviders, provider) || result.mode !== (cloud ? 'cloud' : 'local')
        || (cloud && !payload.cloud_consent) || (managed && ![null, 'provider_unavailable'].includes(result.fallback_reason))) {
      status.textContent = noAnswer;
      return;
    }
    append('Du', text);
    append(`Styx · Verwendet: ${describeStyxRoute({provider, model:result.model})}`, result.answer);
    if (result.fallback_reason === 'provider_unavailable') {
      const reason = document.createElement('p');
      reason.className = 'lede';
      reason.textContent = 'Fallback verwendet: Primäranbieter nicht verfügbar.';
      log.lastElementChild.append(reason);
    }
    input.value = '';
    status.textContent = 'Antwort erhalten.';
  } catch {
    if (current()) status.textContent = noAnswer;
  } finally {
    if (styxTurn === turn) {
      if (!current()) abandonStyxTurn();
      else {
        styxTurn = null;
        busy = false;
        controls();
        if ([document.body, input].includes(document.activeElement)) {
          (styxSettings ? input : byId('styx-settings-link')).focus();
        }
      }
    }
  }
}

async function submitLocalStyxTurn(text, resultPromise) {
  if(styxTurn||styxDialog.hidden||location.hash==='#styx-settings')return;
  const turn=styxTurn=new AbortController();
  const current=()=>styxTurn===turn&&!styxDialog.hidden&&location.hash!=='#styx-settings'&&document.visibilityState==='visible';
  consent.checked=false;busy=true;log.replaceChildren();controls();
  status.textContent='Aktueller lokaler Messwert wird geprüft …';
  try{
    const result=await resultPromise;
    if(!current())return;
    if(!result||!['measurement','measurement_unavailable','ambiguous','unknown','read_denied','type'].includes(result.code)||
       typeof result.answer!=='string'||!result.answer.endsWith(' Kein Geräteauftrag.')||!Array.isArray(result.choices)||result.choices.length){
      status.textContent='Lokale Zonenauskunft nicht bestätigt. Keine Modellanfrage. Deine Eingabe bleibt erhalten.';return;
    }
    append('Du',text);append('Styx · Lokale Zonenauskunft',result.answer);
    input.value='';status.textContent='Lokale Auskunft · keine Modellanfrage.';
  }catch{if(current())status.textContent='Lokale Zonenauskunft nicht bestätigt. Keine Modellanfrage. Deine Eingabe bleibt erhalten.';}
  finally{if(styxTurn===turn){if(!current())abandonStyxTurn();else{styxTurn=null;busy=false;controls();if([document.body,input].includes(document.activeElement))input.focus();}}}
}

function showEvidence(result) {
  const isSensor = row => ['sensor', 'state_change'].includes(row.kind);
  const view = result?.decision_graph ? brainDecisionEvidence(result.decision_graph) : null;
  const sensor = view?.neuron ?? result?.evidence.some(isSensor) ?? false;
  const trace = view?.synapse ?? (result?.synapse === 'trace_confirmed');
  const device = view?.output ?? result?.evidence.some(row => ['device', 'device_report'].includes(row.kind)) ?? false;
  map.classList.toggle('has-sensor', sensor);
  map.classList.toggle('has-trace', trace);
  map.classList.toggle('has-device', device);
  const evidence = byId('brain-evidence');
  const active = Boolean(replay || evidenceView);
  evidence.hidden = !active;
  evidence.textContent = !active ? '' : result
    ? `Sensor (S): ${sensor ? 'belegt' : 'hier nicht belegt'} · Regelzweig (R): ${trace ? 'durch Trace belegt' : 'kein belegter Trace, gestrichelte Synapse'} · Gerätemeldung (G): ${device ? 'belegt, keine physische Wirkung nachgewiesen' : 'hier nicht belegt'}.`
    : 'Sensor (S), Regelzweig (R), Gerätemeldung (G): noch keine Antwort. Eine gestrichelte Synapse belegt keinen ausgeführten Ablauf.';
  const graphSources = byId('brain-sources');
  const graphRows = evidenceView ? (result?.evidence || []).filter(row =>
    isSensor(row) || ['trace', 'device_report'].includes(row.kind)) : [];
  graphSources.hidden = !graphRows.length;
  graphSources.open = false;
  graphSources.querySelector('ul').replaceChildren(...graphRows.map((row, index) => {
    const item = document.createElement('li');
    appendScopedSource(item, row, index, scopedSourceLabel(row), 'brain-source');
    return item;
  }));
  scene?.setReplay(active);
  scene?.attestReplayPath?.(view?.synapse === true);
}
function changeTime(draft = '') {
  replay = time.value === '' ? null : times[Number(time.value)] || null;
  showEvidence(null);
  clearChat();
  if (status.textContent !== modelCatalogStatus) status.textContent = modelCatalogStatus;
  if (region && mode.value !== 'local') { mode.value = 'local'; refreshChoices(); }
  if (replay) {
    input.value = draft || 'Was ist für diesen Ablauf belegt?';
    brainStatus.textContent = `Styx-Kontext: ${region.name} / ${replay.area_id}, ${replay.signal}, ${replay.timestamp} · Zone r${replay.zone_revision} · Regel ${replay.rule_revision}`;
  } else {
    brainStatus.textContent = times.length > 1
      ? `${times.length} passende Zeitpunkte für dieses Signal. Bitte unter „Zeit / Quelle“ wählen; keine automatische Auswahl.`
      : region ? 'Keine Wiedergabequelle. Für andere Fragen den Kontext ausdrücklich lösen.' : 'Habituszone wählen.';
  }
  describeScope();
  controls();
}
function changeSignal(requireTime = false) {
  times = (region?.signals || []).filter(row => JSON.stringify([row.area_id, row.signal]) === signal.value);
  const options = times.map((row, index) => new Option(
    `${row.timestamp} · ${row.mode === 'simulation' ? 'Simulation' : 'Aufzeichnung'}`, String(index)));
  time.replaceChildren(...options);
  if (times.length > 1 || (requireTime && times.length)) {
    const placeholder = new Option('Zeitpunkt auswählen', '');
    placeholder.disabled = true;
    time.prepend(placeholder);
    time.value = '';
  }
  changeTime();
}
const regionName = zone => zone.name + (zone.enabled ? '' : ' (inaktiv)');
const scopedQuestions = {
  light:'Warum blieb das Licht nach dem Ausschalten an?',
  history_30m:'Was ist im 30-Minuten-Fenster belegt?',
  motion_day:'Wann war gestern die letzte belegte Bewegung?',
  configuration:'Was soll beim Verlassen passieren?',
  fan:'Warum ging der Lüfter später aus?',
};
const scopedQuestion = view => view.topic === 'whirlpool_start' ? 'Warum lief der Whirlpool-Ablauf nicht?'
  : view.automation_id ? 'Was ist beim gewählten Lauf der Anwesenheitsregel belegt?'
  : view.kind === 'why' && view.topic === 'off_request'
  ? 'Was ist über den Aus-Auftrag nach Zonen-Aus belegt?'
  : scopedQuestions[view.kind === 'why' ? view.subject : view.kind];
const areaLabel = id => id.charAt(0).toLocaleUpperCase('de') + id.slice(1);
const scopedOption = view => view.kind === 'history_30m' && view.window
  ? `Laborfenster · ${view.window.start.slice(0, 10)} · ${view.window.start.slice(11, 16)}–${view.window.end.slice(11, 16)} UTC`
  : `${areaLabel(view.scope.area_id)} · ${scopedQuestion(view)}`;

function scopedTimeChanged() {
  log.replaceChildren();
  showEvidence(null);
  const place = `${region.name} / ${areaLabel(evidenceView.scope.area_id)}`;
  const needsTime = evidenceView.kind === 'why' && !runTime.value;
  brainStatus.textContent = needsTime
    ? `${place}: ${evidenceView.times.length ? 'Laufzeit ausdrücklich wählen; keine automatische Auswahl.' : 'Keine eindeutige Laufzeit verfügbar.'}`
    : `${place}: ${runTime.value || 'keine Laufzeit nötig'} · synthetische Quelle`;
  status.textContent = needsTime ? 'Noch keine Laufzeit gewählt.' : 'Senden startet die synthetische Belegprobe.';
  controls();
}

question.addEventListener('change', () => {
  const view = evidenceViews.find(v => v.view === question.value && v.scope.zone_id === region?.zone_id);
  evidenceView = view || null;
  if (!view) {
    runChoice.hidden = true;
    changeSignal();
    return;
  }
  replay = null;
  clearChat();
  status.textContent = modelCatalogStatus;
  const restore = pendingDraft?.view === view.view && pendingDraft.zone === view.scope.zone_id;
  input.value = restore ? pendingDraft.text : scopedQuestion(view);
  pendingDraft = null;
  runChoice.hidden = view.kind !== 'why';
  const placeholder = new Option('Laufzeit wählen', '');
  placeholder.disabled = true;
  runTime.replaceChildren(placeholder, ...view.times.map(at => new Option(at, at)));
  runTime.value = '';
  describeScope();
  scopedTimeChanged();
});
runTime.addEventListener('change', scopedTimeChanged);

const numberedRegionName = (zone, number) => `${number}: ${regionName(zone)}`;
function renderRegionPage(index) {
  regionPage = index;
  const start = index * REGIONS_PER_PAGE;
  const end = Math.min(start + REGIONS_PER_PAGE, zoneCatalog.length);
  mapRegions.replaceChildren(...zoneCatalog.slice(start, end).map((zone, offset) => {
    const button = document.createElement('button');
    button.className = 'secondary brain-region';
    button.type = 'button';
    button.dataset.zoneId = zone.zone_id;
    const number = start + offset + 1;
    button.textContent = String(number);
    button.setAttribute('aria-label', 'Region ' + numberedRegionName(zone, number));
    button.setAttribute('aria-pressed', String(region?.zone_id === zone.zone_id));
    button.title = regionName(zone);
    button.addEventListener('click', () => openRegion(zone));
    return button;
  }));
  scene?.setPage();
  byId('brain-map-nav').hidden = zoneCatalog.length <= REGIONS_PER_PAGE;
  byId('brain-map-page').textContent = end ? `${start + 1}–${end} von ${zoneCatalog.length}` : '';
  controls();
}
mapPrev.addEventListener('click', () => renderRegionPage(regionPage - 1));
mapNext.addEventListener('click', () => renderRegionPage(regionPage + 1));
function openRegion(zone, {automation = null, timeline = false, linked = false} = {}) {
  graphEntryBlocked = false;
  region = zone;
  evidenceView = null;
  runChoice.hidden = true;
  const views = evidenceViews.filter(v => v.scope.zone_id === zone?.zone_id && scopedQuestion(v) &&
    (!linked || v.scope.zone_revision === zone.revision) &&
    (!timeline || v.kind === 'history_30m' && v.scope.zone_revision === zone.revision) &&
    (!automation || v.automation_id === automation && v.scope.zone_revision === zone.revision && v.times.length));
  scopedPanel.hidden = !views.length;
  question.replaceChildren(new Option(timeline ? 'Zeitfenster ausdrücklich wählen' : 'Keine · Wiedergabe wie bisher', ''),
    ...views.map(v => new Option(scopedOption(v), v.view)));
  for (const item of [...regions.children, ...mapRegions.children]) {
    item.setAttribute('aria-pressed', String(item.dataset.zoneId === zone?.zone_id));
  }
  const bindings = {unverified:'nicht bestätigt', ambiguous:'mehrfach zugeordnet', missing:'fehlt', confirmed:'bestätigt', unavailable:'nicht zugänglich'};
  byId('brain-areas').textContent = (zone?.areas || []).map(area => `${area.area_id} · ${bindings[area.binding]}`).join(' / ');
  const options = new Map((zone?.signals || []).map(row => [JSON.stringify([row.area_id, row.signal]), `${row.area_id} · ${row.signal}`]));
  signal.replaceChildren(...(automation || timeline ? [] : Array.from(options, ([key, label]) => new Option(label, key))));
  changeSignal(linked);
  if (automation && views.length === 1) {
    question.value = views[0].view;
    question.dispatchEvent(new Event('change'));
  } else if (automation && !views.length) {
    brainStatus.textContent = `${zone.name} · Kein eindeutig gebundener Lauf für diese Automation verfügbar.`;
  } else if (automation) {
    brainStatus.textContent = `${zone.name} · Mehrere Belegfragen für diese Automation. Bitte ausdrücklich wählen.`;
  } else if (timeline) {
    brainStatus.textContent = views.length
      ? `${zone.name} · Zeitfenster ausdrücklich wählen. Kein Verlauf automatisch geladen.`
      : `${zone.name} · Kein gebundenes Zeitfenster für diese Zonenrevision verfügbar. Kein Ersatz geladen.`;
  } else if (linked && !times.length && !views.length) {
    brainStatus.textContent = `${zone.name} · Keine berechtigte Wiedergabe oder Belegfrage für diese Zonenrevision verfügbar.`;
  } else if (linked && !replay && !evidenceView) {
    brainStatus.textContent = `${zone.name} · Belegfrage oder Zeitpunkt ausdrücklich wählen.`;
  }
}
signal.addEventListener('change', () => changeSignal());
time.addEventListener('change', () => changeTime(replay ? '' : input.value));
byId('brain-clear').addEventListener('click', () => {
  pendingDraft = null;
  openRegion(null);
  regions.firstElementChild?.focus();
});
byId('brain-pause').addEventListener('click', event => {
  const button = event.currentTarget;
  const paused = map.classList.toggle('is-paused');
  button.setAttribute('aria-pressed', String(paused));
  button.textContent = paused ? 'Bewegung fortsetzen' : 'Bewegung pausieren';
});
async function loadBrainCatalog() {
  try {
    const response = await fetch('api/v1/chat/brain', {cache:'no-store'});
    if (!response.ok) throw new Error('brain');
    const {zones, evidence_views, source_status} = await response.json();
    const buttons = zones.map((zone, index) => {
      const button = document.createElement('button');
      button.className = 'secondary';
      button.type = 'button';
      button.dataset.zoneId = zone.zone_id;
      const number = index + 1;
      button.setAttribute('aria-label', numberedRegionName(zone, number));
      const marker = document.createElement('span');
      marker.className = 'brain-region-number';
      marker.setAttribute('aria-hidden', 'true');
      marker.textContent = String(number);
      button.append(marker, regionName(zone));
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => {
        const page = Math.floor(index / REGIONS_PER_PAGE);
        if (page !== regionPage) renderRegionPage(page);
        openRegion(zone);
      });
      return button;
    });
    zoneCatalog = zones;
    evidenceViews = Array.isArray(evidence_views) ? evidence_views : [];
    regions.replaceChildren(...buttons);
    brainStatus.textContent = zones.length ? 'Habituszone wählen.' : 'Keine Habituszonen gespeichert.';
    if (source_status === 'unavailable') {
      openRegion(null);
      renderRegionPage(0);
      brainStatus.textContent = 'Die lokale Belegquelle ist nicht verfügbar. Kein Ersatz geladen.';
      return false;
    }
    renderRegionPage(0);
    if (graphEntry) {
      const zoneId = graphParams.get('zone'), revision = graphParams.get('revision'), automation = graphParams.get('automation');
      const timeline = graphParams.get('timeline');
      const index = zones.findIndex(zone => zone.zone_id === zoneId && String(zone.revision) === revision);
      const unique = graphKeys.every(key => graphParams.getAll(key).length <= 1);
      if (!unique || index < 0 || (timeline !== null && (timeline !== '30m' || automation !== null)) ||
          (automation !== null && !/^automation\.[a-z0-9_]+$/.test(automation))) {
        openRegion(null);
        graphEntryBlocked = true;
        brainStatus.textContent = 'Verknüpfte Zonenrevision nicht bestätigt. Keine andere Zone automatisch gewählt.';
        controls();
      } else {
        renderRegionPage(Math.floor(index / REGIONS_PER_PAGE));
        openRegion(zones[index], { automation, timeline:timeline === '30m', linked:true });
      }
      brainStatus.tabIndex = -1;
      const focus = evidenceView && !runChoice.hidden ? runTime
        : timeline === '30m' && !scopedPanel.hidden ? question : brainStatus;
      focus.focus();
    }
    return true;
  } catch {
    brainStatus.textContent = 'Struktur nicht erreichbar. Kein Ersatz geladen.';
    return false;
  }
}
if (!productChat) loadBrainCatalog().then(loaded => { brainReload.hidden = loaded; });
brainReload.addEventListener('click', async () => {
  if (busy || brainReload.hidden) return;
  busy = true;
  if (catalogInvalid) {
    zoneCatalog = [];
    regions.replaceChildren();
    openRegion(null);
    renderRegionPage(0);
  }
  controls();
  brainStatus.textContent = 'Struktur wird geladen …';
  const loaded = await loadBrainCatalog();
  if (loaded) catalogInvalid = false;
  busy = false;
  brainReload.hidden = loaded;
  controls();
  (loaded ? regions.firstElementChild ?? input : brainReload).focus();
});
function append(who, text, evidence = []) {
  const item = document.createElement('div');
  item.className = 'chat-message';
  const name = document.createElement('strong');
  const content = document.createElement('p');
  name.textContent = who;
  content.textContent = text;
  item.append(name, content);
  if (evidence.length) {
    const sources = document.createElement('div');
    sources.className = 'chat-sources';
    const title = document.createElement('strong');
    title.textContent = 'Archivfundstellen';
    const list = document.createElement('ol');
    for (const row of evidence) {
      const {note, line, ordinals, snapshot} = row.source;
      const li = document.createElement('li');
      li.textContent = `${note}, Zeile ${line} · ${ordinals.map(n => `#${n}`).join(', ')} · Archiv ${snapshot}`;
      list.append(li);
    }
    sources.append(title, list);
    item.append(sources);
  }
  log.append(item);
  while (log.childElementCount > 24) log.firstElementChild.remove();
  log.scrollTop = log.scrollHeight;
}
function appendScopedSource(parent, row, index, caption, prefix = 'scoped-source') {
  const link = document.createElement('a');
  const detail = document.createElement('p');
  detail.id = `${prefix}-${index}`;
  detail.tabIndex = -1;
  detail.hidden = true;
  detail.textContent = `${row.source} · ${row.timestamp} (UTC) · ${row.text}`;
  link.href = `#${detail.id}`;
  link.dataset.evidenceRef = row.ref;
  link.setAttribute('aria-controls', detail.id);
  link.setAttribute('aria-expanded', 'false');
  link.textContent = caption;
  link.addEventListener('click', event => {
    event.preventDefault();
    detail.hidden = !detail.hidden;
    link.setAttribute('aria-expanded', String(!detail.hidden));
    if (!detail.hidden) detail.focus();
  });
  parent.append(link, detail);
  return link;
}
function scopedSourceLabel(row) {
  const types = {sensor:'Sensor', trace:'Regelspur (Simulation)', manual_input:'Handbedienung',
    device_report:'Gerätemeldung', configuration:'Soll-Konfiguration', gap:'Quellenlücke',
    optical_sample:'Optischer Istbeleg', start_state:'Startmeldung', state_change:'Änderung', coverage:'Abdeckung'};
  return `${types[row.kind] || 'Beleg'} · ${areaLabel(row.scope.area_id)} · ${row.ref}`;
}
function appendScopedSources(rows) {
  if (!rows.length) return;
  const sources = document.createElement('div');
  sources.className = 'chat-sources scoped-sources';
  const title = document.createElement('strong');
  title.textContent = 'Fundstellen · synthetische Quelle';
  const list = document.createElement('ol');
  for (const [index, row] of rows.entries()) {
    const li = document.createElement('li');
    appendScopedSource(li, row, index, scopedSourceLabel(row));
    list.append(li);
  }
  sources.append(title, list);
  log.lastElementChild.append(sources);
  log.scrollTop = log.scrollHeight;
}

// Use the source's local ISO clock and chronological order, not the browser's timezone.
const historyDate = date => date.split('-').reverse().join('.');
const historyOffset = local => local.slice(19); // Server projection uses ISO timestamps at second precision.
const historyClock = (local, showOffset) => `${local.slice(11, 19)}${showOffset ? ` ${historyOffset(local)}` : ''}`;
const historyInstant = (local, showOffset) => `${historyDate(local.slice(0, 10))}, ${historyClock(local, showOffset)}`;
const historyValues = {on:'an', off:'aus', unknown:'unbekannt', unavailable:'nicht verfügbar'};

function historyHasOffsetChange({window, coverage, start_state, changes}) {
  const startOffset = historyOffset(window.start_local);
  return historyOffset(window.end_local) !== startOffset
    || (start_state != null && historyOffset(start_state.at_local) !== startOffset)
    || (coverage !== null && (historyOffset(coverage.start_local) !== startOffset
      || historyOffset(coverage.end_local) !== startOffset))
    || changes.some(row => historyOffset(row.at_local) !== startOffset);
}

const scopeKeys = ['zone_id', 'zone_revision', 'area_id', 'room_revision', 'signal'];
const sameScope = (left, right) => scopeKeys.every(key => left?.[key] === right[key]);

function appendHistoryRun(item, row, link, scope, index) {
  if (!link) return;
  if (link.status === 'ambiguous') {
    const note = document.createElement('p');
    note.textContent = 'Laufzuordnung nicht eindeutig. Kein Lauf ausgewählt.';
    item.append(note);
    return;
  }
  const selection = link.selection;
  const event = selection?.timeline_event;
  if (link.status !== 'selectable' || event?.ref !== row.id || selection.selected_at !== row.at) return;
  const button = document.createElement('button');
  const panel = document.createElement('div');
  const message = document.createElement('p');
  message.setAttribute('role', 'status');
  panel.id = `history-run-${index}`;
  panel.className = 'history-run-proof';
  panel.hidden = true;
  button.type = 'button';
  button.className = 'secondary history-run-open';
  button.textContent = 'Laufbeleg öffnen';
  button.setAttribute('aria-label', `Laufbeleg öffnen · ${row.at} (UTC)`);
  button.setAttribute('aria-controls', panel.id);
  button.setAttribute('aria-expanded', 'false');
  let loading = false;
  button.addEventListener('click', async () => {
    if (busy || loading || catalogInvalid) return;
    if (!panel.hidden) {
      panel.hidden = true;
      button.textContent = 'Laufbeleg öffnen';
      button.setAttribute('aria-label', `Laufbeleg öffnen · ${row.at} (UTC)`);
      button.setAttribute('aria-expanded', 'false');
      return;
    }
    loading = true;
    panel.replaceChildren(message);
    panel.hidden = false;
    button.textContent = 'Laufbeleg schließen';
    button.setAttribute('aria-label', `Laufbeleg schließen · ${row.at} (UTC)`);
    button.setAttribute('aria-expanded', 'true');
    message.textContent = 'Laufbeleg wird gelesen …';
    try {
      const response = await fetch('api/v1/chat', {method:'POST', cache:'no-store',
        headers:{'Content-Type':'application/json','X-PilotSuite-Chat':'1'},
        body:JSON.stringify({mode:'local', model:'', cloud_consent:false,
          messages:[{role:'user', content:'Was ist für dieses Verlaufsereignis belegt?'}], scoped_evidence:selection})});
      const result = await response.json();
      if (!panel.isConnected) return;
      const run = result.evidence_view;
      if (!response.ok || typeof result.answer !== 'string' || run?.mode !== 'simulation' || run.kind !== 'why'
          || !['supported','partial'].includes(run.status) || !sameScope(run.scope, scope)
          || run.view !== selection.view || run.revision !== selection.revision || run.selected_at !== row.at
          || run.event_ref !== event.ref || run.run_id !== event.run_id || !Array.isArray(run.evidence)
          || !run.evidence.some(source => source.ref === row.id && source.timestamp === row.at && sameScope(source.scope, scope))) {
        throw new Error('Unconfirmed event receipt');
      }
      message.textContent = result.answer;
      if (run.rule_revision) {
        const revision = document.createElement('p');
        revision.textContent = `Historische Regelrevision: ${run.rule_revision}`;
        panel.append(revision);
      }
      for (const [sourceIndex, source] of run.evidence.entries()) {
        const citation = document.createElement('div');
        appendScopedSource(citation, source, sourceIndex, scopedSourceLabel(source), panel.id + '-source');
        panel.append(citation);
      }
    } catch {
      if (panel.isConnected) {
        panel.replaceChildren(message);
        message.textContent = 'Kein eindeutig passender Laufbeleg verfügbar. Die Ursache bleibt offen.';
      }
    } finally { loading = false; }
  });
  item.append(button, panel);
}

function appendScopedHistory({history, evidence, scope, run_links}, showOffset) {
  const root = document.createElement('div');
  root.className = 'chat-sources scoped-sources chat-history';
  const sources = new Map(evidence.map((row, index) => [row.ref, {row, index}]));
  const addEvidence = (parent, item, compact = false) => {
    const source = sources.get(item?.id);
    if (!source) return;
    const label = `Beleg · ${source.row.ref}`;
    const link = appendScopedSource(parent, source.row, source.index, compact ? 'Beleg' : label);
    if (compact) link.setAttribute('aria-label', label);
  };
  const section = (key, label) => {
    const region = document.createElement('section');
    const heading = document.createElement('h3');
    heading.id = `scoped-history-${key}`;
    heading.textContent = label;
    region.setAttribute('aria-labelledby', heading.id);
    region.append(heading);
    root.append(region);
    return region;
  };
  const paragraph = (parent, text) => {
    const node = document.createElement('p');
    node.textContent = text;
    parent.append(node);
  };
  const start = section('start', 'Startzustand');
  const state = history.start_state;
  paragraph(start, state ? `Startmeldung vor dem Fenster: „${historyValues[state.value]}“ (${historyInstant(state.at_local, showOffset)}).`
    : 'Der Startzustand ist unbekannt.');
  addEvidence(start, state ?? history.gaps.start_state);

  const coverageSection = section('coverage', 'Abdeckung');
  const coverage = history.coverage;
  if (coverage) {
    const label = coverage.status === 'full' ? 'Vollständig belegt' : 'Die Abdeckung ist lückenhaft. Belegt';
    paragraph(coverageSection, `${label}: ${historyInstant(coverage.start_local, showOffset)} bis ${historyInstant(coverage.end_local, showOffset)} (Ende exklusiv).`);
    addEvidence(coverageSection, coverage);
  } else {
    paragraph(coverageSection, 'Die Abdeckung ist unbekannt.');
  }
  addEvidence(coverageSection, history.gaps.coverage);

  const changes = section('changes', 'Ereignisse');
  const days = new Map();
  if (!history.changes.length) paragraph(changes, 'Keine belegten Ereignisse im Fenster.');
  for (const [index, row] of history.changes.entries()) {
    const date = row.at_local.slice(0, 10);
    if (!days.has(date)) {
      const heading = document.createElement('h4');
      heading.textContent = historyDate(date);
      const list = document.createElement('ul');
      list.setAttribute('role', 'list');
      days.set(date, list);
      changes.append(heading, list);
    }
    const item = document.createElement('li');
    const time = document.createElement('time');
    time.dateTime = row.at_local;
    time.textContent = historyClock(row.at_local, showOffset);
    const message = document.createElement('span');
    message.textContent = `Signal meldete „${historyValues[row.value]}“`;
    item.append(time, message);
    addEvidence(item, row, true);
    appendHistoryRun(item, row, run_links?.[row.id], scope, index);
    days.get(date).append(item);
  }
  paragraph(root, 'Keine Aussage über einen Regellauf oder eine physische Wirkung.');
  log.lastElementChild.append(root);
}

mode.addEventListener('change', () => {
  clearChat();
  refreshChoices();
  status.textContent = 'Anbieter gewechselt. Der bisherige Verlauf wird nicht übertragen.';
});
consent.addEventListener('change', controls);
if(productChat)input.addEventListener('input',controls);
archive.addEventListener('change', () => {
  clearChat();
  describeScope();
  status.textContent = 'Wissensbereich gewechselt. Neuer Dialog.';
});
reset.addEventListener('click', () => { clearChat(); showEvidence(null); status.textContent = 'Neuer Chat.'; input.focus(); });
form.addEventListener('submit', async event => {
  event.preventDefault();
  const text = input.value.trim();
  if (send.disabled || !text) return;
  if(productChat&&typeof window.PilotSuiteWorkspaceModel?.localStyxMeasurementIntent!=='function'){
    status.textContent='Styx-Oberfläche nicht vollständig geladen. Bitte neu öffnen. Keine Modellanfrage.';return;
  }
  if(productChat&&window.PilotSuiteWorkspaceModel.localStyxMeasurementIntent(text)===true){
    const receipt=event.isTrusted&&chatUtilityEntry?Object.getOwnPropertyDescriptor(event,'psLocalStyxResult')?.value:null;
    return submitLocalStyxTurn(text,receipt??null);
  }
  if (productChat) return submitStyxTurn(text);
  const scoped = evidenceView;
  const scope = !scoped && !replay && mode.value === 'local' && archive.value ? scopes[Number(archive.value) - 1] : null;
  const next = [...(scope || replay || scoped ? [] : history.slice(-10)), {role:'user', content:text}];
  while (next.length > 1 && next.reduce((n, msg) => n + msg.content.length, 0) > 12000) next.splice(0, 2);
  const payload = {mode:mode.value, model:model.value, messages:next, cloud_consent:consent.checked};
  if (scope) {
    const {zone_id, area_id, as_of} = scope;
    payload.archive = {zone_id, area_id, as_of};
  }
  if (replay) { payload.brain = replay; log.replaceChildren(); showEvidence(null); }
  if (scoped) {
    payload.scoped_evidence = {view:scoped.view, revision:scoped.revision};
    if (scoped.kind === 'why') payload.scoped_evidence.selected_at = runTime.value;
    log.replaceChildren();
    showEvidence(null);
  }
  consent.checked = false;
  busy = true;
  controls();
  status.textContent = 'Antwort wird erzeugt …';
  try {
    const response = await fetch('api/v1/chat', {method:'POST', cache:'no-store',
      headers:{'Content-Type':'application/json','X-PilotSuite-Chat':'1'}, body:JSON.stringify(payload)});
    const result = (response.headers.get('Content-Type') || '').includes('application/json') ? await response.json() : {};
    if (!response.ok || typeof result.answer !== 'string') {
      throw new Error(result.error || (scoped && result.evidence_view?.status === 'unavailable' ? result.answer : '')
        || 'Keine Antwort. Bitte erneut versuchen.');
    }
    if (scoped) {
      const view = result.evidence_view;
      if (['stale_context', 'binding_open', 'selection_required'].includes(view?.status)) {
        pendingDraft = {view:scoped.view, zone:scoped.scope.zone_id, text:input.value};
        catalogInvalid = true;
        brainReload.hidden = false;
        brainStatus.textContent = result.answer;
        status.textContent = 'Habituszonen neu laden und Belegfrage erneut auswählen.';
        return;
      }
      if (view?.mode !== 'simulation' || view.view !== scoped.view || view.revision !== scoped.revision
          || view.selected_at !== payload.scoped_evidence.selected_at || !Array.isArray(view.evidence)) {
        throw new Error('Antwort passt nicht zum gewählten Belegkontext. Kein Ersatz geladen.');
      }
      append('Du', text);
      const timeline = scoped.kind === 'history_30m' ? view.history : null;
      const showOffset = timeline ? historyHasOffsetChange(timeline) : false;
      const summary = timeline
        ? `${areaLabel(view.scope.area_id)} · ${historyInstant(timeline.window.start_local, showOffset)} bis ${historyInstant(timeline.window.end_local, showOffset)} (${timeline.display_timezone}, Ende exklusiv).`
        : result.answer;
      append('Styx · Belegprobe (Simulation)', summary);
      if (view.run_id) {
        const id = document.createElement('p');
        id.dataset.boundRunId = view.run_id;
        id.textContent = `Laufauswahl ${view.run_id} · Ereignis ${view.event_ref}`;
        log.lastElementChild.append(id);
      }
      if (view.historical_binding) {
        const binding = document.createElement('p');
        binding.dataset.historicalBinding = '';
        binding.textContent = `Historisches Signal: ${view.historical_binding.signal} · Profilrevision: ${view.historical_binding.profile_revision}`;
        log.lastElementChild.append(binding);
      }
      if (timeline) appendScopedHistory(view, showOffset);
      else appendScopedSources(view.evidence);
      showEvidence(view);
      status.textContent = view.status === 'partial' ? 'Teilweise belegt. Quellenlücken bleiben offen.'
        : view.run_id && view.rule_revision ? `Historische Regelrevision: ${view.rule_revision}`
          : view.rule_revision ? `Soll-Regel · Revision ${view.rule_revision} · gültig zum Stichtag ${view.as_of} (UTC).`
          : 'Antwort erhalten.';
      return; // Keep the question draft for another explicit time choice; no chat history or fallback.
    }
    append('Du', text);
    if (replay) showEvidence(result.brain);
    append(result.brain ? 'Styx · Wiedergabe (lokal)' : result.archive ? 'Styx · Archiv (lokal)'
      : `PilotSuite · ${result.model} · ${result.mode === 'cloud' ? 'Cloud' : 'lokal'}`,
      result.answer, result.archive?.evidence);
    const replayStatus = result.brain?.status;
    if (replay && ['stale_zone', 'stale_rule', 'unknown_scope', 'ambiguous_scope'].includes(replayStatus)) {
      catalogInvalid = true;
      brainReload.hidden = false;
      const reason = replayStatus === 'unknown_scope' ? 'Zone oder Teilraum nicht mehr freigegeben.'
        : replayStatus === 'ambiguous_scope' ? 'Teilraum mehrfach zugeordnet.' : 'Wiedergabekontext veraltet.';
      brainStatus.textContent = `${reason} Habituszonen neu laden und erneut auswählen.`;
    }
    if (!scope && !replay) history = [...next, {role:'assistant', content:result.answer}];
    input.value = '';
    status.textContent = 'Antwort erhalten.';
  } catch (err) {
    status.textContent = err.message || 'Das Modell ist gerade nicht erreichbar.';
  } finally {
    busy = false;
    controls();
    (catalogInvalid ? brainReload : input).focus();
  }
});
if (!productChat) (async () => {
  try {
    const response = await fetch('api/v1/chat/models', {cache:'no-store'});
    if (!response.ok) throw new Error('catalog');
    const result = await response.json();
    choices.local = result.local;
    choices.cloud = result.cloud;
    scopes = result.archive_scopes;
    scopes.forEach((scope, index) => {
      const number = String(index + 1);
      archive.add(new Option(`${number}: ${scope.zone_name} / ${scope.area_id} · ${scope.as_of}`, number));
    });
    if (scopes.length) archive.value = '1';
    mode.options[1].disabled = !choices.cloud.length;
    modelCatalogStatus = choices.local.length ? 'Lokale Modelle bereit.' : 'Kein lokales Chatmodell erreichbar.';
    status.textContent = modelCatalogStatus;
    refreshChoices();
  } catch {
    modelCatalogStatus = 'Modellauswahl nicht erreichbar. Bitte neu laden.';
    status.textContent = modelCatalogStatus;
  }
})();

// Explicit Brain handoff. No event payload is sent to chat or to a provider;
// the same narrow, authenticated Brain endpoint verifies both opaque keys again.
if (productChat && byId('styx-native-record')) {
  const panel = byId('styx-native-record');
  const outcome = byId('styx-native-status'), rows = byId('styx-native-rows');
  let pending;
  async function explainNativeRecord() {
    pending?.abort();
    pending = null;
    rows.replaceChildren();
    outcome.textContent = '';
    const match = /^#native-record\/([a-f0-9]{64})\/([a-f0-9]{64})$/.exec(location.hash);
    panel.hidden = !match;
    if (!match) return;
    byId('styx-native-title').focus();
    const ticket = pending = new AbortController();
    const timeout = setTimeout(() => ticket.abort(), 27000);
    outcome.textContent = 'Geprüfte Aufzeichnung wird gelesen …';
    try {
      const query = new URLSearchParams({zone:match[1], selection:match[2]});
      const response = await fetch('api/v1/brain/reviewed-playback?'+query,
        {cache:'no-store', redirect:'error', signal:ticket.signal});
      if (!response.ok) throw Error();
      const data = await response.json();
      if (pending !== ticket || ticket.signal.aborted) return;
      if (data.status !== 'current' || data.graph?.mode !== 'recording') {
        outcome.textContent = 'Keine für diese Zone gültige Aufzeichnung verfügbar.';
        return;
      }
      const proof = brainDecisionEvidence(data.graph);
      if (!proof.neuron) throw Error();
      outcome.textContent = proof.synapse
        ? 'Der Sensor meldete einen Zustandswechsel. Die Spur belegt den ausgeführten Regelzweig, aber keine physische Wirkung.'
        : 'Der Sensor meldete einen Zustandswechsel. Welcher Regelzweig ausgeführt wurde, ist nicht belegt.';
      const labels = {neuron:'Sensorimpuls', synapse:'Belegter Regelzweig', output_report:'Separate Gerätemeldung'};
      rows.replaceChildren(...proof.events.map(row => {
        const item = document.createElement('li');
        item.textContent = `${labels[row.kind]} · ${row.observed_at}: ${row.description}`;
        return item;
      }));
    } catch {
      if (pending === ticket) outcome.textContent = 'Aufzeichnung derzeit nicht verfügbar.';
    } finally { clearTimeout(timeout); }
  }
  addEventListener('hashchange', explainNativeRecord);
  addEventListener('pagehide', () => {pending?.abort(); pending = null;});
  addEventListener('pageshow', event => {if (event.persisted) explainNativeRecord();});
  explainNativeRecord();
}
