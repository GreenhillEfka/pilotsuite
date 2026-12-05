'use strict';
const byId = id => document.getElementById(id);
const productChat = document.body?.dataset?.chatProduct === 'true';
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
function showEvidence(result) {
  const isSensor = row => ['sensor', 'state_change'].includes(row.kind);
  const sensor = result?.evidence.some(isSensor) ?? false;
  const trace = result?.synapse === 'trace_confirmed';
  const device = result?.evidence.some(row => ['device', 'device_report'].includes(row.kind)) ?? false;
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
  const scoped = evidenceView;
  const scope = !scoped && !replay && mode.value === 'local' && archive.value ? scopes[Number(archive.value) - 1] : null;
  const next = [...(productChat || scope || replay || scoped ? [] : history.slice(-10)), {role:'user', content:text}];
  while (next.length > 1 && next.reduce((n, msg) => n + msg.content.length, 0) > 12000) next.splice(0, 2);
  const payload = {mode:mode.value, model:model.value, messages:next};
  if (!productChat) payload.cloud_consent = consent.checked;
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
  if (productChat) log.replaceChildren();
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
      : `${productChat ? 'Styx' : 'PilotSuite'} · ${result.model} · ${result.mode === 'cloud' ? 'Cloud' : 'lokal'}`,
      result.answer, result.archive?.evidence);
    const replayStatus = result.brain?.status;
    if (replay && ['stale_zone', 'stale_rule', 'unknown_scope', 'ambiguous_scope'].includes(replayStatus)) {
      catalogInvalid = true;
      brainReload.hidden = false;
      const reason = replayStatus === 'unknown_scope' ? 'Zone oder Teilraum nicht mehr freigegeben.'
        : replayStatus === 'ambiguous_scope' ? 'Teilraum mehrfach zugeordnet.' : 'Wiedergabekontext veraltet.';
      brainStatus.textContent = `${reason} Habituszonen neu laden und erneut auswählen.`;
    }
    if (!productChat && !scope && !replay) history = [...next, {role:'assistant', content:result.answer}];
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
(async () => {
  try {
    const response = await fetch('api/v1/chat/models', {cache:'no-store'});
    if (productChat && response.status === 503) {
      status.textContent = modelCatalogStatus = 'Das integrierte Modell ist gerade nicht erreichbar. Bitte neu laden.';
      refreshChoices();
      return;
    }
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
