const byId = (id) => document.getElementById(id);
const structureOnly = document.body.dataset.psFoundation === 'true';
const foundationStatusOnly = structureOnly && document.body.dataset.psOperatorPreview !== 'true';
let structureData = null, zoneStructures = {}, zoneAreaNames = {};
const zoneListPath = structureOnly ? 'api/v1/zones?structure=1' : 'api/v1/zones';
function rememberStructureList(data){if(data.structure)zoneStructures=data.structure;if(data.areas)zoneAreaNames=Object.fromEntries(data.areas.map(a=>[a.area_id,a.name||a.area_id]));}
const endpoint = (path) => new URL(path.replace(/^\//, ""), window.location.href).toString();

async function json(path, options = {}) {
  let response;
  try { response = await fetch(endpoint(path), {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  }); } catch { throw new Error('Verbindung zu PilotSuite unterbrochen. Bitte erneut versuchen.'); }
  let body;
  try { body = await response.json(); }
  catch { throw new Error(`Antwort nicht lesbar (HTTP ${response.status}). Bitte die Home-Assistant-Oberfläche neu öffnen.`); }
  if (!response.ok) {
    const error = new Error(body.message || `HTTP ${response.status}`);
    error.status = response.status;
    error.sourceStatus = body.source_status;
    throw error;
  }
  return body;
}

function text(id, value) { byId(id).textContent = value ?? "—"; }
const displayLabels = {temperature:'Temperatur', humidity:'Feuchte', illuminance:'Helligkeit', motion:'Bewegung', occupancy:'Präsenz', presence:'Präsenz', light:'Licht', good:'Gut', unknown:'Unbekannt', unavailable:'Nicht verfügbar', invalid:'Ungültig', read_only:'Nur Prüfung', low:'Gering', medium:'Mittel', high:'Hoch'};
const displayLabel = value => displayLabels[value] || value;
const displayNumber = value => typeof value === 'number' ? value.toLocaleString('de-DE', {maximumFractionDigits: 2}) : value;
const moodLabels = {humidity_high:'Feuchte erhöht', humidity_low:'Feuchte niedrig', temperature_high:'Temperatur erhöht', temperature_low:'Temperatur niedrig', uncertainty:'Fehlende Klimawerte', alert:'Auffälligkeit', stable:'Stabilität', system_health:'Datenverbindung'};
function percent(value) { return value == null ? "Nicht bewertbar" : `${Math.round(Number(value) * 100)}%`; }

// Current display response, also available to progressively loaded workspace views.
let dashboardStatus = null;
let statusRequest = 0, displayedStatusRequest = 0, statusRefreshPending = false;
function rememberDashboardStatus(status, request) {
  // A slower manual or passive read must not replace a newer display result.
  if (request < displayedStatusRequest) return;
  displayedStatusRequest = request;
  dashboardStatus = status;
  window.PilotSuiteRenderReleaseStatus?.(status);
}
async function refreshFoundationStatus() {
  if (statusRefreshPending) return;
  statusRefreshPending = true;
  const request = ++statusRequest;
  try {
    const status = await json('api/v1/status', {cache:'no-store', redirect:'error', signal:AbortSignal.timeout(5000)});
    rememberDashboardStatus(status, request);
  } catch {
    // The last reported time is historical evidence, not proof of a live link.
    rememberDashboardStatus({home_assistant:{last_refresh_at:dashboardStatus?.home_assistant?.last_refresh_at}}, request);
  } finally {
    statusRefreshPending = false;
  }
  window.PilotSuiteRenderConnection?.();
}
function renderStatus(status, request) {
  rememberDashboardStatus(status, request);
  const ha = status.home_assistant;
  text("ha-state", status.ready ? "Bereit" : "Nicht bereit");
  text("ha-detail", ha.connected ? `Letzter Abgleich ${formatTime(ha.last_refresh_at)}` : (ha.last_error || "Verbindung ausstehend"));
  const zone = status.golden_zone;
  text("zone-state", zone.missing_area_ids.length ? "Bereich fehlt" : `${zone.entity_count} Entitäten`);
  text("zone-detail", zone.resolved_area_ids.join(", ") || `Gesucht: ${zone.requested_area_ids.join(", ")}`);
  const labels = {temperature: "Temperatur", humidity: "Feuchte", motion: "Bewegung", presence: "Präsenz", light: "Licht", illuminance: "Helligkeit"};
  const states = {available: "verfügbar", partial: "teilweise verfügbar", unavailable: "Messwerte fehlen", not_present: "nicht vorhanden"};
  const capabilities = Object.entries(status.capabilities || {}).map(([name, item]) => `${labels[name] || name}: ${states[item.status] || item.status}`);
  text("zone-detail", `${zone.resolved_area_ids.join(", ") || "Bereich fehlt"} · ${capabilities.join(" · ")}`);
  text("habitus-state", `${status.habitus.neuron_count} Beobachtungen`);
  text("habitus-detail", `${status.habitus.suggestion_count} Vorschläge · ${status.habitus.ruleset}`);
  if (status.selection?.active_area_ids.length) {
    text('habitus-detail', `${status.habitus.suggestion_count} Vorschläge · ${status.selection.evaluated_count} ausgewertet, ${status.selection.excluded_count} durch Auswahl ausgeschlossen`);
  }
  text("release-state", status.version);
  const updates={current:'Laut Home Assistant aktuell',available:'Neue Version verfügbar',
    installing:'Installation läuft in Home Assistant',skipped:'Neue Version übersprungen',
    version_mismatch:'Versionsabgleich erforderlich',unknown:'Updateinformation nicht bestätigt'};
  if(byId('release-update-state'))text('release-update-state',updates[status.app_update?.state]||updates.unknown);
  if(byId('recent-versions'))text('recent-versions','Letzte Paketversionen: '+(status.recent_versions||[]).map(r=>r.version).join(' · '));
  if(byId('release-install'))byId('release-install').hidden=status.app_update?.install_available!==true;
}

function renderMoods(items) {
  const root = byId("moods");
  root.replaceChildren();
  for (const item of items) {
    const row = document.createElement("div");
    row.className = "mood-row";
    const name = document.createElement("span");
    name.textContent = `${item.zone_name ? item.zone_name + ' · ' : ''}${moodLabels[item.name] || item.name.replaceAll("_", " ")}`;
    const bar = document.createElement("div");
    bar.className = "bar";
    const fill = document.createElement("i");
    fill.style.width = item.score == null ? "0%" : percent(item.score);
    bar.append(fill);
    const score = document.createElement("strong");
    score.textContent = percent(item.score);
    row.append(name, bar, score);
    root.append(row);
  }
}

function renderSuggestions(items) {
  const root = byId("suggestions");
  root.replaceChildren();
  text("suggestion-count", String(items.length));
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "Keine auffällige Regel aktiv.";
    root.append(empty);
    return;
  }
  for (const item of items) {
    const box = document.createElement("div");
    box.className = "suggestion";
    const title = document.createElement("h3");
    title.textContent = item.title;
    const explanation = document.createElement("p");
    explanation.textContent = `${item.explanation} Regelstärke ${percent(item.severity)} · Statistische Sicherheit ${item.confidence == null ? "nicht bestimmt" : percent(item.confidence)} · Risiko ${displayLabel(item.risk)}.`;
    box.append(title, explanation);
    root.append(box);
  }
}

function renderObservations(items) {
  const root = byId("observations");
  root.replaceChildren();
  text("observation-count", String(items.length));
  for (const item of items) {
    const row = document.createElement("tr");
    const value = item.value == null ? "—" : `${displayNumber(item.value)}${item.unit ? ` ${item.unit}` : ""}`;
    for (const content of [item.entity_id, displayLabel(item.kind), value, displayLabel(item.quality)]) {
      const cell = document.createElement("td");
      cell.textContent = String(content);
      row.append(cell);
    }
    row.lastElementChild.className = item.quality === "good" ? "quality-good" : "quality-bad";
    root.append(row);
  }
}

function formatTime(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(value));
}

let backgroundLoading = false;
let renderedZoneKey = null;
// Keep the reader's position when a passive refresh changes content above it.
function keepReadingPosition(update) {
  const scroller = document.scrollingElement;
  const before = scroller?.scrollTop ?? 0;
  update();
  if (scroller && scroller.scrollTop !== before) scroller.scrollTop = before;
}

async function load({background = false} = {}) {
  if (background && backgroundLoading) return;
  if (background) backgroundLoading = true;
  try {
  if(byId('release-install'))byId('release-install').hidden=true;
  byId("error").hidden = true;
  const request = ++statusRequest;
  const [status, suggestions] = await Promise.all([
    json("api/v1/status").catch(error => {
      rememberDashboardStatus({home_assistant:{last_refresh_at:dashboardStatus?.home_assistant?.last_refresh_at}}, request);
      throw error;
    }),
    structureOnly ? Promise.resolve({items:[]}) : json("api/v1/suggestions"),
  ]);
  renderStatus(status, request);
  dashboardSuggestions = suggestions.items;
  if (!selectionInitialized) {
    selectionInitialized = true;
    try { await reloadZones(); }
    catch (error) { selectionInitialized = false; throw error; }
  } else {
    const data = await json(zoneListPath);
    rememberStructureList(data); zoneDefinitions = data.items; zoneResults = data.results || [];
  }
  if (!contextEditing && !selectionBusy && !zoneFormOpen && selectionZone) {
    if(structureOnly){
      const zoneId=selectionZone,generation=contextGeneration;
      const current=()=>selectionZone===zoneId&&contextGeneration===generation&&!selectionBusy;
      try {
        const result=await json(`api/v1/zones/${encodeURIComponent(zoneId)}/structure`);
        if(current())structureData=result;
      } catch(error) {
        if(current())throw error;
      }
    }
    else await loadContext({background});
  }
  if (!background) { renderedZoneKey = null; renderZoneView(); }
  else {
    const zone = zoneDefinitions.find(z => z.zone_id === selectionZone);
    const result = zoneResults.find(z => z.zone_id === selectionZone);
    const key = JSON.stringify([zone, structureOnly ? structureData : result, dashboardSuggestions.filter(item => item.scope?.includes(selectionZone)), selectionDraft?.dirty]);
    if (key !== renderedZoneKey) keepReadingPosition(() => renderZoneView());
    renderedZoneKey = key;
  }
  } finally { if (background) backgroundLoading = false; }
}

async function refresh() {
  const button = byId("refresh");
  button.disabled = true;
  button.textContent = "Gleiche ab …";
  window.PilotSuiteZonePresence?.invalidate();
  try {
    await json("api/v1/refresh", { method: "POST", body: "{}" });
    await load();
  } catch (error) {
    byId("error").textContent = error.message;
    byId("error").hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = structureOnly ? 'Bestand aktualisieren' : "Jetzt abgleichen";
  }
}

let selectionInitialized = false;
let selectionDraft = null;
let selectionBusy = false;
// A selection load is only the existing read, not an unsaved draft or
// another operation that also uses selectionBusy. Its success is available
// solely during the existing completion render.
let selectionReadActive = false, selectionReadSucceeded = false;
let selectionConflict = false;
let selectionZone = '';
let zoneDefinitions = [];
let zoneEditing = null, zoneGraphOrigin = null;
let zoneOriginalHaLinks = {}, zoneLinksReview = null, zoneModuleIdentities = new Map();
let zoneFormOpen = false;
let zoneSaving = false;
let zoneCatalog = [];
let zoneResults = [];
let dashboardSuggestions = [];
let zoneToggleBusy = false;
let contextEditing = false;
let contextData = null;
let contextGeneration = 0;
let zoneExtraSelection = new Set();
let zoneSetupDraft = null, zoneSetupRows = [], zoneRoleChoices = [], zoneLabelBusy = false, zoneSetupEpoch = 0, zoneBoundLabel = null, zoneLabelOverflow = false;
const decisionLabels = { relevant: 'Relevant', ignored: 'Ignoriert', unreviewed: 'Ungeprüft' };

function selectionControls() {
  const editMessage = selectionBusy ? 'Vorgang läuft …' : selectionDraft?.dirty ? 'Ungespeicherte Entitätenauswahl. Bitte speichern oder verwerfen, bevor du die Zone wechselst.' : zoneFormOpen || contextEditing ? 'Bearbeitung geöffnet. Zum Wechseln bitte speichern oder abbrechen.' : '';
  text('edit-status', editMessage); byId('edit-status').hidden = !editMessage;
  byId('refresh').disabled = selectionBusy || zoneFormOpen || contextEditing || !!selectionDraft?.dirty;
  byId('zone-toggle').disabled = zoneToggleBusy || selectionBusy || zoneFormOpen || contextEditing || !selectionZone || !!selectionDraft?.dirty || selectionConflict;
  byId('selection-zone').disabled = selectionBusy || zoneFormOpen || contextEditing || !!selectionDraft?.dirty;
  byId('zone-new').disabled = selectionBusy || zoneFormOpen || contextEditing || !!selectionDraft?.dirty;
  byId('zone-edit').disabled = selectionBusy || zoneFormOpen || contextEditing || !!selectionDraft?.dirty || !selectionZone;
  byId('selection-save').disabled = selectionBusy || zoneFormOpen || contextEditing || selectionConflict || !selectionDraft?.dirty;
  byId('selection-discard').disabled = selectionBusy || zoneFormOpen || contextEditing || !selectionZone;
  byId('selection-recommend').disabled = selectionBusy || zoneFormOpen || contextEditing || selectionConflict || !selectionDraft;
  byId('context-edit').disabled = selectionBusy || zoneFormOpen || contextEditing || !!selectionDraft?.dirty || !selectionZone;
  byId('learning-reset').disabled = selectionBusy || zoneFormOpen || contextEditing || !!selectionDraft?.dirty || !selectionZone;
  renderZoneTabs();
}

function renderSelection() {
  document.body.classList.toggle('ps-zone-editing', zoneFormOpen);
  selectionControls();
  if(structureOnly)return;
  const root = byId('selection-rows');
  root.replaceChildren();
  if (!selectionDraft) return;
  const query = byId('selection-search').value.toLocaleLowerCase('de');
  const filter = byId('selection-filter').value;
  const inventory = selectionDraft.inventory;
  const items = [...inventory.items, ...inventory.missing.map(item => ({...item, missing: true}))];
  for (const item of items) {
    const decision = selectionDraft.decisions.get(item.entity_id);
    if (filter === 'missing' ? !item.missing : filter !== 'all' && decision !== filter) continue;
    if (![item.entity_id, item.name, item.suggested_role].join(' ').toLocaleLowerCase('de').includes(query)) continue;
    const row = document.createElement('tr');
    const cells = Array.from({length: 5}, () => document.createElement('td'));
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox'; checkbox.checked = decision === 'relevant';
    checkbox.indeterminate = decision === 'unreviewed';
    checkbox.disabled = selectionBusy || zoneFormOpen || contextEditing || selectionConflict;
    checkbox.setAttribute('aria-label', `${item.name || item.entity_id}: relevant`);
    checkbox.addEventListener('change', () => {
      selectionDraft.set(item.entity_id, checkbox.checked ? 'relevant' : 'ignored');
      selectionChanged();
    });
    cells[0].append(checkbox);
    cells[1].textContent = item.name || item.entity_id;
    const id = document.createElement('small'); id.textContent = item.entity_id; cells[1].append(id);
    cells[2].textContent = displayLabel(item.suggested_role) || '—';
    cells[3].textContent = item.missing ? 'Nicht im aktuellen Inventar' : (item.state ?? '—');
    cells[4].textContent = decisionLabels[decision] + (item.recommended ? ' · empfohlen' : '');
    if (decision !== 'unreviewed') {
      const reset = document.createElement('button'); reset.type = 'button'; reset.textContent = 'Ungeprüft setzen';
      reset.disabled = selectionBusy || zoneFormOpen || contextEditing || selectionConflict;
      reset.addEventListener('click', () => { selectionDraft.set(item.entity_id, 'unreviewed'); selectionChanged(); });
      cells[4].append(document.createElement('br'), reset);
    }
    row.append(...cells); root.append(row);
  }
  if (!root.children.length) {
    const row = document.createElement('tr'); const cell = document.createElement('td');
    cell.colSpan = 5; cell.textContent = 'Keine passenden Entitäten.'; row.append(cell); root.append(row);
  }
}

function selectionChanged() {
  text('selection-message', `${Object.keys(selectionDraft.changes).length} geänderte Entitäten. Nur bestätigte Entitäten werden ausgewertet. ${selectionDraft.dirty ? 'Ungespeichert.' : 'Keine Änderungen.'}`);
  renderSelection(); renderZoneView(); renderDailyBrief(); renderFoundationJourney();
}

async function loadSelection(zone) {
  if (selectionBusy) return;
  contextGeneration++;
  if (typeof historyInvalidate === "function") historyInvalidate();
  const zoneChanged = selectionZone !== zone;
  selectionBusy = true; selectionReadActive = true; selectionReadSucceeded = false; selectionZone = zone;
  // A same-zone reload is also a new basis check, even while inventory is pending.
  if(!structureOnly)invalidateDailyBrief('Alltagsbrief wird für die ausgewählte Zone geladen …');
  if(structureOnly)structureData=null;
  if (zoneChanged && !structureOnly) {
    contextData = null;
    byId('learning-export').removeAttribute('href');
    routineComparison = null;
    for (const id of ['learning-sources','learning-period','learning-progress','learning-coverage','context-observations','learned-patterns','module-overview','pattern-summary','context-message','zone-guide-steps','routine-list','routine-message']) byId(id).replaceChildren();
    if (typeof closeRoutineEditor === 'function') closeRoutineEditor();
    text('zone-guide-next', 'Zonenstatus wird geladen …');
    text('learning-status', 'Lernstatus wird geladen …');
  }
  renderSelection();
  try {
    const inventory = await json(`api/v1/selections/${encodeURIComponent(zone)}`);
    selectionDraft = new SelectionDraft(inventory); selectionConflict = false;
    if(structureOnly)structureData=await json(`api/v1/zones/${encodeURIComponent(zone)}/structure`);
    else await loadContext();
    text('selection-message', `${inventory.resolved ? 'Inventar geladen' : 'Zone derzeit nicht aufgelöst'} · Revision ${inventory.revision}. ${inventory.enabled === false ? 'Zone ist deaktiviert. ' : ''}Ungeprüft ist nicht gleich ignoriert.`);
    selectionReadSucceeded = true;
  } catch (error) {
    if (!structureOnly && zone === selectionZone) invalidateDailyBrief('Alltagsbrief nicht verfügbar. Auswahl neu laden.');
    // Do not display one zone's data under another zone's label.
    if (selectionDraft?.inventory.zone_id !== zone) selectionDraft = null;
    if (!contextData) {
      text('learning-status', 'Lernstatus nicht verfügbar. Auswahl neu laden, um es erneut zu versuchen.');
      text('zone-guide-next', 'Zonenstatus nicht verfügbar. Auswahl neu laden.');
    }
    text('selection-message', `Laden fehlgeschlagen: ${error.message}. Neu laden zum Wiederholen.`);
  } finally {
    selectionReadActive = false; selectionBusy = false;
    try { renderSelection(); renderZoneView(); }
    finally { selectionReadSucceeded = false; }
  }
}

byId('selection-zone').addEventListener('change', event => loadSelection(event.target.value));
for (const id of ['selection-search', 'selection-filter']) byId(id).addEventListener('input', renderSelection);
byId('selection-recommend').addEventListener('click', () => { selectionDraft.recommend(); selectionChanged(); });
byId('selection-discard').addEventListener('click', () => {
  if (selectionDraft?.dirty && !window.confirm('Ungespeicherte Änderungen verwerfen und aktuellen Stand laden?')) return;
  loadSelection(selectionZone);
});
byId('selection-save').addEventListener('click', async () => {
  if (selectionBusy || selectionConflict || !selectionDraft?.dirty) return;
  const changes = Object.entries(selectionDraft.changes);
  if (changes.length > 500) { text('selection-message', 'Bitte höchstens 500 Änderungen auf einmal speichern.'); return; }
  selectionBusy = true; renderSelection();
  try {
    const inventory = await json(`api/v1/selections/${encodeURIComponent(selectionZone)}`, {
      method: 'PATCH', body: JSON.stringify({revision: selectionDraft.inventory.revision, changes: Object.fromEntries(changes), active: true}),
    });
    selectionDraft = new SelectionDraft(inventory);
    text('selection-message', `Gespeichert. ${inventory.enabled === false ? 'Zone ist deaktiviert; Entscheidungen bleiben gespeichert.' : inventory.applied_to_inference ? 'Bestätigte Auswahl ist für die Auswertung aktiv.' : 'Automatischer Umfang bleibt aktiv.'}`);
    await load();
  } catch (error) {
    selectionConflict = error.status === 409;
    text('selection-message', selectionConflict
      ? 'Zwischenzeitlich geändert. Dein Entwurf bleibt sichtbar. Bitte verwerfen / neu laden und Auswahl erneut prüfen.'
      : `Speichern nicht bestätigt: ${error.message}. Entwurf bleibt erhalten; bei Unsicherheit neu laden.`);
  } finally { selectionBusy = false; renderSelection(); }
});
window.addEventListener('beforeunload', event => {
  if (selectionDraft?.dirty || zoneFormOpen || contextEditing) { event.preventDefault(); event.returnValue = ''; }
});

async function reloadZones(preferred = selectionZone) {
  const data = await json(zoneListPath);
  rememberStructureList(data); zoneDefinitions = data.items; zoneResults = data.results || [];
  byId('selection-zone').replaceChildren(...zoneDefinitions.map(zone => {
    const option = document.createElement('option'); option.value = zone.zone_id;
    option.textContent = zone.name + (zone.enabled ? '' : ' (deaktiviert)'); return option;
  }));
  const target = zoneDefinitions.find(z => z.zone_id === preferred) || zoneDefinitions[0];
  if (target) { byId('selection-zone').value = target.zone_id; await loadSelection(target.zone_id); }
  else { selectionZone = ''; selectionDraft = null; text('selection-message', 'Noch keine Habitus-Zone. Lege eine neue Zone an.'); renderSelection(); }
}

function renderExtraChoices() {
  const query = byId('zone-extra-search').value.toLowerCase();
  const options = zoneCatalog.filter(item => zoneExtraSelection.has(item.entity_id) || (!item.disabled && `${item.name} ${item.entity_id}`.toLowerCase().includes(query)))
    .sort((a,b) => Number(zoneExtraSelection.has(b.entity_id)) - Number(zoneExtraSelection.has(a.entity_id))).slice(0, 600);
  byId('zone-extras').replaceChildren(...options.map(item => {
    const option = document.createElement('option'); option.value = item.entity_id;
    option.textContent = `${item.name || item.entity_id} · ${item.entity_id}${item.disabled ? ' (nicht verfügbar)' : ''}`;
    option.selected = zoneExtraSelection.has(item.entity_id); return option;
  }));
}

async function openZoneEditor(existing, {source = null} = {}) {
  if (selectionBusy || selectionDraft?.dirty || zoneFormOpen || contextEditing) return;
  const zoneId = source?.zone_id ?? selectionZone;
  zoneFormOpen = true; byId('zone-editor').open = true; renderSelection();
  zoneSetupEpoch++;
  try {
    const [areas, catalog, zones, savedStructure] = await Promise.all([json('api/v1/areas'), json('api/v1/entity-catalog'), json(zoneListPath),
      existing ? json('api/v1/zones/'+encodeURIComponent(zoneId)+'/structure') : null]);
    zoneEditing = existing ? zones.items.find(z => z.zone_id === zoneId) : null;
    if (existing && !zoneEditing) throw new Error('Zone nicht mehr vorhanden. Neu laden.');
    const zone = zoneEditing || {name: '', area_ids: [], extra_entity_ids: [], enabled: false, profile: 'observe'};
    if(existing && savedStructure.revision!==zoneEditing.revision)throw new Error('Zone während des Öffnens geändert. Bitte erneut öffnen.');
    const structure = savedStructure?.profile;
    if(source && (selectionZone!==zoneId || savedStructure.zone_id!==zoneId || zoneEditing.revision!==source.revision || !structure)){
      throw new Error('Zonenbasis nicht mehr bestätigt. Habitus-Bestand erneut lesen.');
    }
    zoneGraphOrigin = source;
    byId('zone-local-profile-origin').hidden = !source;
    const memberIdentities = new Map((savedStructure?.member_identities||[]).map(row=>[row.saved_entity_id,row]));
    zoneBoundLabel = structure?.label_id || null;
    zoneLabelOverflow = false;
    zoneSetupDraft = structure ? {label_id: structure.label_id, ...(!structure.label_id?{label_name:structure.label_name}:{}), entity_ids: Object.keys(structure.members),
      relevant_entity_ids: Object.entries(savedStructure.decisions).filter(([id,decision])=>decision==='relevant'&&structure.members[id]).map(([id])=>id),
      roles:Object.fromEntries(Object.entries(structure.members).map(([id,row])=>[id,[...row.roles]]))} : null;
    zoneSetupRows = structure ? Object.entries(structure.members).map(([entity_id,row])=>{
      const current=memberIdentities.get(entity_id);
      return {entity_id,name:current?.name||entity_id,habitus_roles:row.roles,identity_status:current?.status,
        suggested_habitus_roles:current?.suggested_habitus_roles||[],habitus_role_reason:current?.habitus_role_reason,
        resolved_entity_id:current?.entity_id,disabled:!!current&&current.status!=='bound'};
    }) : [];
    byId('zone-label-name').value = structure?.label_name || zone.name;
    byId('zone-label-name').disabled = !!zoneBoundLabel;
    if(structureOnly){const controls=byId('zone-label-name').closest('.selection-tools');controls.hidden=!!zoneBoundLabel;controls.nextElementSibling.hidden=!!zoneBoundLabel;}
    byId('zone-label-new').disabled = !!structure?.label_id;
    byId('zone-label-select').replaceChildren(new Option(structure?.label_id || 'Noch nicht verbunden', structure?.label_id || ''));
    byId('zone-label-select').disabled = true; byId('zone-label-import').disabled = true;
    byId('zone-member-search').value = ''; renderZoneMembers();
    text('zone-label-message', structure?.label_name ? `Neues Label „${structure.label_name}“ geplant; Anlage folgt im Änderungsplan.` : structure ? 'Zonenlabel verbunden. Gespeicherte Mitglieder bleiben erhalten; HA-Labels einlesen zeigt den aktuellen Bestand.' : 'Vorhandenes Label wählen oder ein neues Label planen.');
    byId('zone-name').value = zone.name; byId('zone-profile').value = zone.profile;
    const allAreas = new Map(areas.items.map(a => [a.area_id, a.name || a.area_id]));
    for (const id of zone.area_ids) if (!allAreas.has(id)) allAreas.set(id, `${id} (nicht verfügbar)`);
    byId('zone-areas').replaceChildren(...[...allAreas].map(([id, name]) => {
      const label = document.createElement('label'); const input = document.createElement('input');
      input.type = 'checkbox'; input.value = id; input.checked = zone.area_ids.includes(id);
      label.append(input, document.createTextNode(name)); return label;
    }));
    zoneExtraSelection = new Set(zone.extra_entity_ids);
    const allEntities = new Map(catalog.items.map(e => [e.entity_id, e]));
    for (const id of zoneExtraSelection) if (!allEntities.has(id)) allEntities.set(id, {entity_id: id, disabled: true});
    zoneCatalog = [...allEntities.values()].sort((a,b) => Number(zoneExtraSelection.has(b.entity_id)) - Number(zoneExtraSelection.has(a.entity_id)));
    zoneModuleIdentities = new Map(catalog.items.map(row=>[row.entity_id,row.link_identity]));
    byId('zone-extra-search').value = ''; renderExtraChoices();
    for(const select of byId('zone-ha-links').querySelectorAll('select[data-ha-link]')){
      const key=select.dataset.haLink,domain={light_group:'light',light_automation:'input_boolean',illuminance_source:'sensor',mood_scene:'scene',shutdown_script:'script',
        sound_player:'media_player',sound_presence:'input_boolean',sound_cloud_switch:'switch',
        sound_favorite:'input_select',sound_daytime_volume:'input_boolean'}[key];
      const selected=structure?.ha_links?.[key]?.entity_id||'';
      const matches=catalog.items.filter(row=>row.entity_id?.startsWith(domain+'.')&&!row.disabled&&
        (key!=='illuminance_source'||row.illuminance_source===true))
        .sort((a,b)=>(a.name||a.entity_id).localeCompare(b.name||b.entity_id,'de'));
      select.replaceChildren(new Option('Nicht verknüpft',''),...matches.map(row=>new Option(`${row.name||row.entity_id} · ${row.entity_id}`,row.entity_id)));
      if(selected&&!matches.some(row=>row.entity_id===selected))select.add(new Option(`${selected} (nicht verfügbar; Zuordnung erhalten)`,selected));
      select.value=selected;
    }
    zoneOriginalHaLinks=selectedZoneHaLinks();
    text('zone-form-title', existing ? 'Zone bearbeiten' : 'Neue Zone');
    text('zone-message', 'Zusätzliche Entitäten: bis zu 600 Treffer sichtbar. Suche eingrenzen; ausgewählte Einträge bleiben erhalten.');
    byId('zone-form').hidden = false; byId('zone-name').focus();
    byId('zone-links-save').hidden=!existing || !structure;
    if(structureOnly)void readZoneEditorLabels({refresh:!source});
  } catch (error) { zoneFormOpen = false; text('zone-message', error.message); renderSelection(); }
}
byId('zone-new').addEventListener('click', () => openZoneEditor(false));
byId('zone-edit').addEventListener('click', () => openZoneEditor(true));
byId('zone-extra-search').addEventListener('input', renderExtraChoices);
byId('zone-extras').addEventListener('change', () => {
  for (const option of byId('zone-extras').options) {
    if (option.selected) zoneExtraSelection.add(option.value); else zoneExtraSelection.delete(option.value);
  }
});

function initialZoneMemberRoles(row) {
  const observed=row.habitus_roles||[],suggested=row.suggested_habitus_roles||[];
  row.role_preselection=!observed.length && !!suggested.length;
  return [...(observed.length?observed:suggested)];
}
function updateHaRoleButton(){
  byId('zone-use-ha-roles').disabled=!zoneSetupDraft || !zoneSetupRows.some(row=>row.role_preselection&&row.label_observation==='present');
}

function renderZoneMembers() {
  const host=byId('zone-label-members'), filter=byId('zone-member-search').value.trim().toLocaleLowerCase();
  host.replaceChildren();
  updateHaRoleButton();
  if(!zoneSetupDraft) return;
  for(const row of zoneSetupRows.filter(r=>`${r.name} ${r.entity_id}`.toLocaleLowerCase().includes(filter))) {
    const line=document.createElement('div');line.className='zone-member';
    const unavailable=!!row.disabled || !!row.identity_status&&row.identity_status!=='bound';
    const memberLabel=document.createElement('label'),member=document.createElement('input');member.type='checkbox';
    member.checked=zoneSetupDraft.entity_ids.includes(row.entity_id);member.disabled=unavailable && !member.checked;
    memberLabel.append(member,document.createTextNode(row.name || row.entity_id));
    const detail=document.createElement('small');let roleSummary,roleHint,rolePreset;
    const updateDetail=()=>{
      const current=[...(row.habitus_roles||[])].sort(),draft=[...(zoneSetupDraft.roles[row.entity_id]||[])].sort();
      let note=row.label_observation==='missing'
        ? 'Beim letzten Label-Einlesen nicht enthalten; Mitgliedschaft im Entwurf prüfen.'
        : `${row.membership_source?'Eingelesene HA-Rollen':'Gespeicherte Rollen'}: ${current.join(', ')||'keine'}`;
      if(row.membership_source&&row.label_observation!=='missing'&&JSON.stringify(current)!==JSON.stringify(draft))
        note+=` · Entwurf weicht ab: ${draft.join(', ')||'keine Rollen'}. Vor dem Abgleich prüfen.`;
      const identityNote={renamed:`Umbenannt zu ${row.resolved_entity_id}; gespeicherte Zuordnung unverändert.`,
        disabled:'Gespeicherte Entität deaktiviert; keinen Ersatz anlegen.',
        identity_unresolved:'Gespeicherte Identität fehlt oder ist uneindeutig; Bestand prüfen.'}[row.identity_status];
      if(identityNote)note+=` · Zuordnung beim Öffnen: ${identityNote}`;
      if(row.device_habitus_roles?.length)note+=` · Rollen vom Gerät geerbt: ${row.device_habitus_roles.join(', ')}`;
      detail.textContent=`${row.entity_id} · ${note}${row.membership_source==='device'?' · vom Gerät':''}${unavailable?' · nicht auswählbar':''}`;
      if(roleSummary)roleSummary.textContent='Darstellung im Habitus-Dashboard · '+(draft.map(r=>r.replace(/^Habitus /,'')).join(', ')||'keine Auswahl');
      if(roleHint)roleHint.textContent=row.role_preselection
        ? `Vorauswahl: ${row.habitus_role_reason} Du kannst sie ändern oder abwählen.`
        : current.length?'Vorhandene Rollen bleiben erhalten. Änderungen werden erst im HA-Abgleich angewendet.'
        : row.habitus_role_reason||'Darstellung manuell wählen.';
      if(rolePreset)rolePreset.hidden=JSON.stringify(draft)===JSON.stringify([...(row.suggested_habitus_roles||[])].sort());
    };updateDetail();
    const relevantLabel=document.createElement('label'),relevant=document.createElement('input');relevant.type='checkbox';
    const isAnchor=()=>!!zoneSetupDraft.roles[row.entity_id]?.includes('Habitus Zone'),anchor=isAnchor();
    relevant.checked=zoneSetupDraft.relevant_entity_ids.includes(row.entity_id);relevant.disabled=!member.checked || anchor || unavailable;
    relevantLabel.append(relevant,document.createTextNode(anchor?'Zonenstatus (Ausgang)':'Für Auswertung verwenden'));
    member.addEventListener('change',()=>{
      zoneSetupDraft.entity_ids=zoneSetupDraft.entity_ids.filter(id=>id!==row.entity_id);
      if(member.checked) zoneSetupDraft.entity_ids.push(row.entity_id);
      else {zoneSetupDraft.relevant_entity_ids=zoneSetupDraft.relevant_entity_ids.filter(id=>id!==row.entity_id);relevant.checked=false;}
      relevant.disabled=!member.checked || isAnchor() || unavailable;
      if(rolePreset)rolePreset.disabled=!member.checked || unavailable;
    });
    relevant.addEventListener('change',()=>{zoneSetupDraft.relevant_entity_ids=zoneSetupDraft.relevant_entity_ids.filter(id=>id!==row.entity_id);if(relevant.checked)zoneSetupDraft.relevant_entity_ids.push(row.entity_id);});
    relevantLabel.hidden=structureOnly;
    line.append(memberLabel,detail,relevantLabel);
    if(zoneRoleChoices.length){
      const roles=document.createElement('details');roleSummary=document.createElement('summary');roles.append(roleSummary);
      roleHint=document.createElement('p');roleHint.className='zone-role-hint';roles.append(roleHint);
      const roleInputs=new Map();
      for(const role of zoneRoleChoices){
        const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';
        input.checked=(zoneSetupDraft.roles[row.entity_id]||[]).includes(role);input.disabled=unavailable;label.append(input,document.createTextNode(role));roleInputs.set(role,input);
        input.addEventListener('change',()=>{
          const selected=new Set(zoneSetupDraft.roles[row.entity_id]||[]);if(input.checked)selected.add(role);else selected.delete(role);
          zoneSetupDraft.roles[row.entity_id]=[...selected];
          row.role_preselection=false;
          updateHaRoleButton();
          updateDetail();
          if(role==='Habitus Zone'){
            relevant.disabled=input.checked || !member.checked;
            if(input.checked){relevant.checked=false;zoneSetupDraft.relevant_entity_ids=zoneSetupDraft.relevant_entity_ids.filter(id=>id!==row.entity_id);}
          }
        });roles.append(label);
      }
      if(!row.habitus_roles?.length && row.suggested_habitus_roles?.length && !unavailable){
        rolePreset=document.createElement('button');rolePreset.type='button';rolePreset.textContent='Typbasierte Vorauswahl übernehmen';rolePreset.disabled=!member.checked;
        rolePreset.addEventListener('click',()=>{
          zoneSetupDraft.roles[row.entity_id]=[...row.suggested_habitus_roles];row.role_preselection=true;
          updateHaRoleButton();
          for(const [role,input] of roleInputs)input.checked=zoneSetupDraft.roles[row.entity_id].includes(role);
          relevant.disabled=!member.checked || isAnchor() || unavailable;updateDetail();
        });roles.append(rolePreset);
      }
      updateDetail();
      line.append(roles);
    }
    host.append(line);
  }
}
byId('zone-use-ha-roles').addEventListener('click',()=>{
  if(zoneLabelBusy||zoneSaving||!zoneSetupDraft)return;
  let count=0;
  for(const row of zoneSetupRows)if(row.role_preselection&&row.label_observation==='present'){
    zoneSetupDraft.roles[row.entity_id]=[...(row.habitus_roles||[])];
    row.role_preselection=false;count++;
  }
  renderZoneMembers();
  text('zone-label-message',`${count} typbasierte Rollenvorschläge durch die tatsächlich gelesenen HA-Rollen ersetzt. Gespeicherte manuelle Entscheidungen bleiben erhalten.`);
});
function renderZoneLabelControls(){
  const pending=zoneLabelBusy||zoneSaving;
  byId('zone-label-load').disabled=pending;
  byId('zone-label-new').disabled=pending||!!zoneBoundLabel;
  byId('zone-candidates-import').disabled=pending;
  byId('zone-form').querySelector('button[type=submit]').disabled=pending;
  byId('zone-links-save').disabled=pending;
}
byId('zone-member-search').addEventListener('input',renderZoneMembers);
async function readZoneEditorLabels({refresh=true}={}){
  if(zoneLabelBusy || zoneSaving)return;zoneLabelBusy=true;renderZoneLabelControls();byId('zone-label-load').disabled=true;
  const epoch=zoneSetupEpoch;
  try {
    if(structureOnly&&refresh)await json('api/v1/refresh',{method:'POST',body:'{}'});
    const result=await json('api/v1/zone-labels');
    if(!zoneFormOpen || epoch!==zoneSetupEpoch)return;
    zoneRoleChoices=result.roles||[];renderZoneMembers();
    const select=byId('zone-label-select'), labels=result.items.filter(r=>!zoneRoleChoices.includes(r.name));
    if(zoneBoundLabel){
      const bound=labels.find(row=>row.label_id===zoneBoundLabel);
      select.replaceChildren(new Option(bound?`${bound.name} (${bound.member_count})`:`${zoneBoundLabel} (fehlt in Home Assistant)`,zoneBoundLabel));
      select.disabled=true;byId('zone-label-import').disabled=!bound;
      text('zone-label-message',bound
        ? `Mit „${bound.name}“ fest verbunden. Mitglieder erneut einlesen und Änderungen prüfen. Ein anderes Label erfordert eine gesonderte Umstellung.`
        : `Das verbundene Label „${zoneBoundLabel}“ fehlt in Home Assistant. Gespeicherte Zuordnung und Entwurf bleiben erhalten. Labelbestand prüfen und erneut laden.`);
    }else{
      select.replaceChildren(new Option('Zonenlabel wählen',''),...labels.map(r=>new Option(`${r.name} (${r.member_count})`,r.label_id)));
      select.value=zoneSetupDraft?.label_id || '';select.disabled=false;byId('zone-label-import').disabled=!select.value;
      text('zone-label-message','Label wählen und Mitglieder prüfen. Bestehende Eingaben bleiben bis zur Übernahme erhalten.');
    }
  } catch(error){text('zone-label-message',error.message);}
  finally {zoneLabelBusy=false;renderZoneLabelControls();byId('zone-label-load').disabled=false;}
}
byId('zone-label-load').addEventListener('click',()=>readZoneEditorLabels());
byId('zone-label-select').addEventListener('change',()=>{byId('zone-label-import').disabled=!byId('zone-label-select').value;});
byId('zone-label-import').addEventListener('click',async()=>{
  if(zoneLabelBusy || zoneSaving)return;zoneLabelBusy=true;renderZoneLabelControls();byId('zone-label-import').disabled=true;
  const epoch=zoneSetupEpoch,select=byId('zone-label-select'),selectionWasDisabled=select.disabled;
  select.disabled=true;
  try {
    const chosen=select.value;
    if(structureOnly)await json('api/v1/refresh',{method:'POST',body:'{}'});
    const result=await json('api/v1/zone-labels/'+encodeURIComponent(chosen));
    if(!zoneFormOpen || epoch!==zoneSetupEpoch)return;
    const old=zoneSetupDraft&&(zoneSetupDraft.label_id===chosen||zoneSetupDraft.label_id===null)?zoneSetupDraft:null;
    const rows=new Map((old?zoneSetupRows:[]).map(r=>[r.entity_id,{...r,label_observation:'missing'}]));
    const known=new Set(rows.keys());
    for(const row of result.members)rows.set(row.entity_id,{...rows.get(row.entity_id),...row,label_observation:'present',disabled:row.disabled || !row.unique_id || !row.platform});
    zoneSetupRows=[...rows.values()];zoneLabelOverflow=false;
    zoneSetupDraft={label_id:chosen,entity_ids:[...new Set([...(old?.entity_ids||[]),...result.members.filter(r=>!known.has(r.entity_id)&&!r.disabled && r.unique_id && r.platform).map(r=>r.entity_id)])],relevant_entity_ids:old?.relevant_entity_ids||[],
      roles:Object.fromEntries(zoneSetupRows.map(row=>[row.entity_id,[...(old?.roles?.[row.entity_id]||initialZoneMemberRoles(row))]]))};
    if(!byId('zone-name').value.trim())byId('zone-name').value=result.name;
    renderZoneMembers();
    text('zone-label-message',`${result.members.length} Mitglieder eingelesen. Bisherige Auswahl und Rollen bleiben erhalten; neue Mitglieder werden nur vorgeschlagen. Abweichungen stehen an den Einträgen. ${structureOnly ? '' : 'Quellen für die Auswertung gezielt anhaken. '}Speichern ändert keine HA-Labels.`);
  } catch(error){
    if(zoneFormOpen && epoch===zoneSetupEpoch && error.message?.includes('Mehr als 500 Labelmitglieder') && select.value && !zoneBoundLabel){
      const old=zoneSetupDraft && (zoneSetupDraft.label_id===select.value || zoneSetupDraft.label_id===null) ? zoneSetupDraft : null;
      zoneSetupDraft={label_id:select.value,entity_ids:[...(old?.entity_ids||[])],
        relevant_entity_ids:[...(old?.relevant_entity_ids||[])],roles:{...(old?.roles||{})}};
      if(!old)zoneSetupRows=[];
      zoneLabelOverflow=true;renderZoneMembers();
      text('zone-label-message','Dieses HA-Label ist für einen Vollimport zu groß. Es ist im Entwurf verbunden. „Bereiche und Zusatzentitäten als Mitglieder prüfen“ lädt nur bereits passend gelabelte Einträge aus den gewählten Bereichen; weitere Labelmitglieder bleiben im HA-Abgleich sichtbar.');
    }else text('zone-label-message',error.message);
  }
  finally {zoneLabelBusy=false;renderZoneLabelControls();if(epoch===zoneSetupEpoch){select.disabled=selectionWasDisabled;byId('zone-label-import').disabled=!select.value;}}
});
byId('zone-label-new').addEventListener('click',()=>{
  if(zoneLabelBusy || zoneSaving)return;
  const name=byId('zone-label-name').value.trim();
  if(!name){text('zone-label-message','Bitte einen Namen für das neue Zonenlabel angeben.');byId('zone-label-name').focus();return;}
  zoneSetupDraft={label_id:null,label_name:name,entity_ids:zoneSetupDraft?.entity_ids||[],
    relevant_entity_ids:zoneSetupDraft?.relevant_entity_ids||[],roles:zoneSetupDraft?.roles||{}};
  if(!byId('zone-name').value.trim())byId('zone-name').value=name;
  byId('zone-label-select').value='';byId('zone-label-import').disabled=true;
  text('zone-label-message',`Neues Label „${name}“ geplant. Unten Bereiche und Zusatzentitäten wählen und als Mitglieder prüfen. Speichern allein schreibt keine HA-Labels.`);
  renderZoneMembers();
});
byId('zone-candidates-import').addEventListener('click',async()=>{
  if(zoneLabelBusy || zoneSaving)return;
  if(!zoneSetupDraft){text('zone-label-message','Zuerst ein bestehendes Zonenlabel übernehmen oder ein neues Label planen.');return;}
  zoneLabelBusy=true;renderZoneLabelControls();byId('zone-candidates-import').disabled=true;
  const epoch=zoneSetupEpoch;
  try {
    if(structureOnly)await json('api/v1/refresh',{method:'POST',body:'{}'});
    const result=await json('api/v1/zone-candidates',{method:'POST',body:JSON.stringify({
      area_ids:[...byId('zone-areas').querySelectorAll('input:checked')].map(i=>i.value),entity_ids:[...zoneExtraSelection],
      ...(zoneLabelOverflow?{label_id:zoneSetupDraft.label_id}:{})})});
    if(!zoneFormOpen || epoch!==zoneSetupEpoch)return;
    zoneRoleChoices=result.roles;
    const rows=new Map(zoneSetupRows.map(r=>[r.entity_id,r]));
    const known=new Set(rows.keys());
    for(const row of result.members)rows.set(row.entity_id,{...rows.get(row.entity_id),...row,
      ...(zoneLabelOverflow?{label_observation:'present'}:{}),disabled:row.disabled || !row.unique_id || !row.platform});
    zoneSetupRows=[...rows.values()];
    zoneSetupDraft.entity_ids=[...new Set([...zoneSetupDraft.entity_ids,...result.members.filter(r=>!known.has(r.entity_id)&&!r.disabled&&r.unique_id&&r.platform).map(r=>r.entity_id)])];
    for(const row of zoneSetupRows)if(!zoneSetupDraft.roles[row.entity_id])zoneSetupDraft.roles[row.entity_id]=initialZoneMemberRoles(row);
    renderZoneMembers();text('zone-label-message',`${result.members.length} Kandidaten eingelesen. Bisherige Auswahl, Abwahl und Rollen bleiben erhalten. Neue Quellen werden nicht automatisch für die Auswertung aktiviert.`);
  }catch(error){text('zone-label-message',error.message);}
  finally{zoneLabelBusy=false;renderZoneLabelControls();byId('zone-candidates-import').disabled=false;}
});
byId('zone-cancel').addEventListener('click', () => {
  if (zoneSaving) return;
  zoneSetupEpoch++;
  zoneFormOpen = false; byId('zone-form').hidden = true; renderSelection();
});
function selectedZoneHaLinks(){
  return Object.fromEntries([...byId('zone-ha-links').querySelectorAll('select[data-ha-link]')]
    .map(select=>[select.dataset.haLink,select.value]));
}
byId('zone-links-save').addEventListener('click',async()=>{
  if(zoneSaving||zoneLabelBusy||!zoneEditing||!zoneSetupDraft)return;
  const values=selectedZoneHaLinks(), list=byId('zone-links-review-items');
  const selectors=[...byId('zone-ha-links').querySelectorAll('select[data-ha-link]')];
  const identities={};
  list.replaceChildren();
  for(const select of selectors){
    const key=select.dataset.haLink, previous=zoneOriginalHaLinks[key];
    if(previous===values[key])continue;
    if(values[key]){
      const identity=zoneModuleIdentities.get(values[key]);
      if(!identity){text('zone-message','Modul-Identität nicht bestätigt. Bestand erneut lesen.');return;}
      identities[key]=identity;
    }
    const item=document.createElement('li');
    const label=select.closest('label').firstChild.textContent.trim();
    item.textContent=`${label}: ${previous||'Nicht verknüpft'} → ${values[key]||'Nicht verknüpft'}`;
    list.append(item);
  }
  text('zone-links-review-basis',`${zoneEditing.name} · Basisrevision ${zoneEditing.revision}. ${list.childElementCount?'Geplante Zuordnungen:':'Keine Änderung der Zuordnungen.'}`);
  zoneLinksReview={zone:zoneEditing.zone_id,revision:zoneEditing.revision,values,identities};
  byId('zone-links-dialog').showModal();
});
byId('zone-links-back').addEventListener('click',()=>byId('zone-links-dialog').close());
byId('zone-links-dialog').addEventListener('close',()=>{if(!byId('zone-links-dialog').open)zoneLinksReview=null;});
byId('zone-links-confirm').addEventListener('click',async()=>{
  const reviewed=zoneLinksReview;
  if(!reviewed||zoneSaving||zoneLabelBusy||!zoneFormOpen)return;
  byId('zone-links-dialog').close();
  if(reviewed.zone!==zoneEditing?.zone_id||reviewed.revision!==zoneEditing.revision||
     JSON.stringify(reviewed.values)!==JSON.stringify(selectedZoneHaLinks())){
    text('zone-message','Entwurf oder Zonenbasis geändert. Zuordnungen erneut prüfen.');return;
  }
  zoneSaving=true;byId('zone-fields').disabled=true;
  try{
    const payload={revision:reviewed.revision,ha_links:reviewed.values,reviewed_links:reviewed.identities};
    if(zoneGraphOrigin)payload.graph_origin=zoneGraphOrigin;
    const saved=await json(`api/v1/zones/${encodeURIComponent(reviewed.zone)}`,{
      method:'PATCH',body:JSON.stringify(payload)});
    window.PilotSuiteInvalidateHabitusInventory?.();
    zoneFormOpen=false;byId('zone-form').hidden=true;
    text('zone-message','Nur die geprüften HA-Steuerungen gespeichert. Weitere Formularänderungen wurden nicht übernommen. Mitglieder und Identitätskonflikte bleiben zur gesonderten Klärung erhalten.');
    await reloadZones(saved.zone_id);await load();
  }catch(error){text('zone-message',error.status===409?`${error.message} · Entwurf bleibt erhalten. Bestand prüfen.`:error.message);}
  finally{zoneSaving=false;byId('zone-fields').disabled=false;renderSelection();}
});
byId('zone-form').addEventListener('submit', async event => {
  event.preventDefault(); if (zoneSaving || zoneLabelBusy) return;
  if(structureOnly && JSON.stringify(zoneOriginalHaLinks)!==JSON.stringify(selectedZoneHaLinks())){
    text('zone-message',byId('zone-links-save').hidden
      ? 'Modulzuordnungen zuerst zurücksetzen und die Zonenstruktur speichern. Danach Modulzuordnungen prüfen.'
      : 'Modulzuordnungen zuerst separat prüfen und speichern oder auf den bisherigen Stand zurücksetzen.');
    (byId('zone-links-save').hidden?byId('zone-ha-links'):byId('zone-links-save')).focus();
    return;
  }
  const definition = {name: byId('zone-name').value, profile: byId('zone-profile').value,
    enabled: zoneEditing?.enabled ?? false, area_ids: [...byId('zone-areas').querySelectorAll('input:checked')].map(o => o.value), extra_entity_ids: [...zoneExtraSelection]};
  zoneSaving = true; byId('zone-fields').disabled = true;
  try {
    const payload = {definition}; if (zoneEditing) payload.revision = zoneEditing.revision;
    if(zoneGraphOrigin)payload.graph_origin=zoneGraphOrigin;
    if(zoneSetupDraft){
      zoneSetupDraft.ha_links=selectedZoneHaLinks();
      payload.setup={...zoneSetupDraft,roles:Object.fromEntries(Object.entries(zoneSetupDraft.roles).filter(([id])=>zoneSetupDraft.entity_ids.includes(id)))};
      if(structureOnly){delete payload.setup.relevant_entity_ids;payload.structure_only=true;}
    }
    const saved = await json(`api/v1/zones${zoneEditing ? '/' + encodeURIComponent(zoneEditing.zone_id) : ''}`, {method: zoneEditing ? 'PATCH' : 'POST', body: JSON.stringify(payload)});
    window.PilotSuiteInvalidateHabitusInventory?.();
    zoneFormOpen = false; byId('zone-form').hidden = true;
    text('zone-message', structureOnly?'Zonenstruktur gespeichert. Unter Dokumentation den HA-Abgleich prüfen.':zoneSetupDraft ? 'Zone, Tag-Verbindung und Quellen gespeichert. Zonenlabels abgleichen, dann die Präsenz einrichten.' : 'Zone gespeichert. Jetzt die relevanten Entitäten prüfen.');
    await reloadZones(saved.zone_id); await load();
  } catch (error) { text('zone-message', error.status === 409 ? `${error.message} · Entwurf bleibt erhalten. Aktuellen Bestand prüfen, bevor du erneut speicherst.` : error.message); }
  finally { zoneSaving = false; byId('zone-fields').disabled = false; renderSelection(); }
});

byId("refresh").addEventListener("click", refresh);
function loadInitialView() {
  load().catch((error) => {
    byId("error").textContent = error.message;
    byId("error").hidden = false;
  });
}
// In the structural workspace the deferred navigation script comes last.
// Starting selection earlier can make its one initial navigation look like
// an attempt to leave an unfinished edit. Keep the edit guard unchanged.
if (structureOnly && document.readyState !== 'complete') {
  document.addEventListener('DOMContentLoaded', loadInitialView, {once:true});
} else {
  loadInitialView();
}

// Refresh the display without forcing additional HA snapshots.
setInterval(() => {
  if (document.hidden) return;
  if (foundationStatusOnly) {
    void refreshFoundationStatus();
    return;
  }
  if (!selectionBusy && !contextEditing && !zoneFormOpen && !selectionDraft?.dirty && !window.PilotSuiteWorkspaceBusy?.() && !window.PilotSuiteOrganization?.dirty() && !window.PilotSuiteShadow?.dirty() && !window.PilotSuiteZonePresence?.dirty()) load({background:true}).catch((error) => {
    byId("error").textContent = error.message;
    byId("error").hidden = false;
  });
}, 15000);


function renderZoneTabs() {
  const focusedId = byId('zone-tabs').contains(document.activeElement) ? document.activeElement.id : null;
  const locked = selectionBusy || zoneFormOpen || contextEditing || zoneToggleBusy || !!selectionDraft?.dirty;
  byId('zone-tabs').replaceChildren(...zoneDefinitions.map(zone => {
    const button = document.createElement('button'); button.type = 'button';
    button.id = `tab-${zone.zone_id}`;
    button.tabIndex = zone.zone_id === selectionZone ? 0 : -1;
    button.setAttribute('role', 'tab'); button.setAttribute('aria-selected', String(zone.zone_id === selectionZone));
    button.textContent = structureOnly ? zone.name : `${zone.name}${zone.enabled ? '' : ' · pausiert'}`;
    button.disabled = locked;
    button.addEventListener('click', async () => {
      byId('selection-search').value = ''; byId('selection-filter').value = 'all';
      byId('selection-zone').value = zone.zone_id;
      await loadSelection(zone.zone_id);
      if(structureOnly)window.PilotSuiteLoadZoneBrief?.();
      document.getElementById(`tab-${zone.zone_id}`)?.focus();
    });
    button.addEventListener('keydown', event => {
      const tabs = [...byId('zone-tabs').children]; let index = tabs.indexOf(button);
      if (event.key === 'ArrowRight') index = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') index = (index + tabs.length - 1) % tabs.length;
      else if (event.key === 'Home') index = 0;
      else if (event.key === 'End') index = tabs.length - 1;
      else return;
      event.preventDefault(); tabs[index].click();
    });
    return button;
  }));
  if (focusedId) byId(focusedId)?.focus({preventScroll:true});
}

function renderZoneView() {
  if(structureOnly){
    text('active-zone-name',zoneDefinitions.find(z=>z.zone_id===selectionZone)?.name||'Neue Zone anlegen');
    renderZoneTabs();return;
  }
  const zone = zoneDefinitions.find(z => z.zone_id === selectionZone);
  const result = zoneResults.find(z => z.zone_id === selectionZone);
  text('active-zone-name', zone?.name || 'Noch keine Zone');
  text('zone-toggle', zone?.enabled ? 'Auswertung pausieren' : 'Auswertung starten');
  const note = zone?.profile === 'observe' ? 'Neutrales Profil: Beobachtung und Datenqualität. Aktivitätsmuster findest du unter Lernen.' : 'Erdkeller-Klimaregeln; Aktivitätsmuster findest du unter Lernen.';
  text('zone-state-message', !zone ? 'Mit + Neue Zone beginnen.' :
    `${zone.enabled ? 'Auswertung aktiv' : 'Pausiert – Entitäten können bereits ausgewählt werden'}. ${result?.evaluated_count ?? 0} Beobachtungen. ${note}${selectionDraft?.dirty ? ' Bitte Auswahl zuerst speichern oder verwerfen.' : ''}${zone.enabled && !result?.evaluated_count ? ' Noch keine auswertbaren Beobachtungen: relevante Entitäten und deren Zustände prüfen.' : ''}`);
  renderCompactSummary(result);
  renderMoods(result?.moods || []);
  if (!result?.moods?.length) text('moods', zone?.enabled ? 'Noch keine Bewertung verfügbar.' : 'Zone pausiert. Auswahl speichern und Auswertung starten.');
  renderSuggestions(zone?.enabled ? dashboardSuggestions.filter(item => item.scope?.includes(selectionZone)) : []);
  renderObservations(result?.neurons || []);
  renderZoneTabs();
}

byId('zone-toggle').addEventListener('click', async () => {
  if (selectionBusy || zoneFormOpen || contextEditing || zoneToggleBusy || selectionDraft?.dirty || selectionConflict) return;
  const current = zoneDefinitions.find(z => z.zone_id === selectionZone);
  if (!current) return;
  zoneToggleBusy = true; selectionBusy = true; renderSelection();
  try {
    // Definitions and selections share a revision; fetch it after the latest selection save.
    const fresh = await json(zoneListPath);
    const zone = fresh.items.find(z => z.zone_id === selectionZone);
    if (!zone) throw new Error('Zone nicht mehr vorhanden. Bitte neu laden.');
    const {name, area_ids, extra_entity_ids, profile} = zone;
    await json(`api/v1/zones/${encodeURIComponent(zone.zone_id)}`, {
      method: 'PATCH', body: JSON.stringify({revision: zone.revision,
        definition: {name, area_ids, extra_entity_ids, profile, enabled: !current.enabled}}),
    });
    selectionBusy = false;
    await reloadZones(zone.zone_id); await load();
  } catch (error) {
    text('zone-state-message', `Änderung nicht bestätigt: ${error.message}. Bitte neu laden und Status prüfen.`);
  } finally { zoneToggleBusy = false; selectionBusy = false; renderSelection(); }
});


function renderCompactSummary(result) {
  const inventory = selectionDraft?.inventory;
  const items = inventory?.items || [];
  const count = key => items.filter(i => i.decision === key).length;
  text('zone-counts', `${items.length} Kandidaten · ${count('relevant')} relevant · ${count('unreviewed')} ungeprüft · ${count('ignored')} ignoriert · ${result?.evaluated_count ?? 0} ausgewertete Beobachtungen`);
  const labels = {temperature: 'Temperatur', humidity: 'Feuchte', illuminance: 'Helligkeit', presence: 'Präsenz / Bewegung', light: 'Licht'};
  const statuses = {not_selected: 'Keine Hauptsensoren ausgewählt', ambiguous: 'Hauptsensoren auswählen', unavailable: 'Messwert nicht verfügbar', not_present: 'Kein bestätigter Sensor', partial: 'Teilweise verfügbar'};
  byId('zone-summary').replaceChildren(...Object.entries(labels).map(([kind, label]) => {
    const card = document.createElement('article'); card.className = 'card';
    const title = document.createElement('span'); title.textContent = label;
    const value = document.createElement('strong'); const info = result?.summary?.[kind];
    value.textContent = !info ? (zoneDefinitions.find(z => z.zone_id === selectionZone)?.enabled ? 'Keine Bewertung' : 'Pausiert') : (info.status === 'available' || info.status === 'partial')
      ? info.value != null ? `${Number(info.value).toLocaleString('de-DE', {maximumFractionDigits: 1})} ${info.unit || ''}` : `${info.on} von ${info.total} aktiv${info.status === 'partial' ? ' · Daten fehlen' : ''}`
      : statuses[info.status] || info.status;
    card.append(title, value);
    const ids = [...new Set([...(info?.requested_sources || []), ...(info?.sources || [])])];
    if (ids.length) {
      const detail = document.createElement('details');
      const heading = document.createElement('summary'); heading.textContent = `Quellen prüfen (${ids.length})`;
      detail.append(heading);
      for (const id of ids) {
        const line = document.createElement('p');
        const item = items.find(i => i.entity_id === id);
        line.textContent = `${item?.name || id} · ${id}${info.sources.includes(id) ? '' : ' · nicht in der Auswertung verfügbar'}`;
        detail.append(line);
      }
      card.append(detail);
    }
    if (info?.aggregation === 'any_on') {
      const source = document.createElement('small');
      source.textContent = `Zonenreferenz: ${info.active === true ? 'Aktivität' : info.active === false ? 'alle Quellen inaktiv' : 'unbekannt'} · ${(info.sources || []).join(', ') || 'keine Hauptquelle'}`;
      card.append(source);
    }
    if (info?.sources?.length && info.aggregation === 'median') { const source = document.createElement('small'); source.textContent = `${info.valid_count} gültige Hauptsensoren · automatischer Referenzwert${info.status === 'partial' ? ' · Daten fehlen' : ''} · Median; Min ${info.min} / Max ${info.max} ${info.unit || ''}`; card.append(source); }
    return card;
  }));
}

async function loadContext() {
  const {background = false} = arguments[0] || {};
  const zone = selectionZone;
  const generation = ++contextGeneration;
  if (!background) invalidateDailyBrief('Alltagsbrief wird neu geprüft …', true);
  let result;
  try { result = await json(`api/v1/zones/${encodeURIComponent(zone)}/context`); }
  catch (error) {
    if (zone !== selectionZone || generation !== contextGeneration) return false;
    invalidateDailyBrief('Alltagsbrief nicht verfügbar. Neu laden zum Wiederholen.');
    throw error;
  }
  // A zone can be revisited, and overlapping reads can finish out of order.
  if (zone !== selectionZone || generation !== contextGeneration) return false;
  const unchanged = background && JSON.stringify(contextData) === JSON.stringify(result);
  if (!unchanged) contextData = result;
  if (typeof historyCheckRevision === "function") historyCheckRevision();
  if (!unchanged) {
    if (background) keepReadingPosition(() => renderLearning());
    else renderLearning();
  }
  return true;
}
function renderZoneGuide() {
  const guide = contextData?.guide;
  const root = byId('zone-guide-steps'); root.replaceChildren();
  const next = byId('zone-guide-next'); next.replaceChildren();
  if (!guide) { next.textContent = 'Einrichtungshinweise derzeit nicht verfügbar.'; return; }
  const labels = {complete:'Erfüllt', attention:'Prüfen', paused:'Pausiert', optional:'Optional', waiting:'Belege abwarten', review:'Zur Prüfung'};
  const targets = new Set(['zone-setup','entity-details','zone-overview','learning-section','pattern-workbench']);
  function link(step) {
    const a = document.createElement('a'); a.textContent = step.title;
    if (targets.has(step.target)) {
      a.href = '#' + step.target;
      a.addEventListener('click', () => {
        const target = byId(step.target);
        if (target?.tagName === 'DETAILS') target.open = true;
      });
    }
    return a;
  }
  next.append(link(guide.next_step), document.createTextNode(' · ' + guide.next_step.detail));
  for (const step of guide.steps) {
    const li = document.createElement('li');
    li.append(link(step), document.createTextNode(` — ${labels[step.state] || step.state}. ${step.detail}`));
    root.append(li);
  }
}
// Keep invalidation local to this view: never erase unsaved configuration/editor data.
function invalidateDailyBrief(message = 'Alltagsbrief derzeit nicht verfügbar. Neu laden zum Wiederholen.', retainView = false) {
  invalidateFoundationJourney();
  const root = byId('daily-brief');
  if (!root) return;
  root._invalidBriefContexts ||= new WeakSet();
  if (contextData && typeof contextData === 'object') root._invalidBriefContexts.add(contextData);
  const focusWasInside = root.contains(document.activeElement);
  // Keep only presentation state, never a candidate or evidence. Reapply it
  // after a matching fresh response; errors, zone changes and edits discard it.
  if (retainView && root._briefRenderKey) {
    root._briefSuspendedView = {key: root._briefRenderKey, scope: root._briefScope,
      open: !!root.querySelector('details')?.open,
      focus: root.querySelector('details > summary') === document.activeElement ? 'summary' :
        root.querySelector('a[data-pattern-id]') === document.activeElement ? 'candidate' : null};
  } else if (!retainView) {
    root._briefSuspendedView = null;
  }
  root._briefRenderKey = null;
  root.replaceChildren();
  root.textContent = message;
  if (focusWasInside) { root.tabIndex = -1; root.focus(); }
}

const invalidFoundationContexts = new WeakSet();
function invalidateFoundationJourney() {
  if (contextData && typeof contextData === 'object') invalidFoundationContexts.add(contextData);
  const root=byId('foundation-journey'), detail=byId('foundation-detail');
  if (root) { root.replaceChildren(); root.textContent='Zonenbasis noch nicht bestätigt. Wird beim nächsten erfolgreichen Laden aktualisiert.'; }
  if (detail) detail.replaceChildren();
}
function renderFoundationJourney() {
  const root=byId('foundation-journey'), detail=byId('foundation-detail');
  if (!root || !detail) return;
  const f=contextData?.foundation, journey=f?.setup_journey;
  const stale=!contextData || invalidFoundationContexts.has(contextData)
    || f?.zone_id!==selectionZone || f?.revision!==contextData.revision;
  if (stale || selectionDraft?.dirty || contextEditing || zoneFormOpen) {
    root.textContent='Zonenbasis nicht bestätigt oder Bearbeitung offen. Keine Übernahme freigegeben.';
    detail.replaceChildren(); return;
  }
  root.replaceChildren(); detail.replaceChildren();
  if (!journey) { root.textContent='Zonenbasis derzeit nicht verfügbar.'; return; }
  const labels={ready:'Quellen zugeordnet', attention:'Prüfen', unverified:'Ungeprüft', optional:'Optional',
    planned:'Nächste Stufe', configured:'Gespeichert', paused:'Pausiert', locked:'Gesperrt', needs_sources:'Quellen fehlen'};
  const modules={presence:'Anwesenheit',lighting:'Beleuchtung',media:'Musik',climate:'Raumklima'};
  const roles={presence:'Anwesenheit',light:'Leuchten',climate:'Klimaregler',temperature:'Temperatur',
    'one_of:illuminance/daylight_binary':'Lux oder Helligkeitsindikator'};
  for (const step of (journey.steps || []).slice(0,5)) {
    const card=document.createElement('article'); card.className='card';
    const title=document.createElement('strong'); title.textContent=step.title;
    const state=document.createElement('span'); state.className='tag'; state.textContent=labels[step.state]||'Ungeprüft';
    const p=document.createElement('small'); p.textContent=step.summary;
    card.append(title,state,p);
    const actions={zone:'Zone und Tags bearbeiten',labels:'Zonenlabels abgleichen',presence:'Präsenz einrichten',evaluation:'Start der Auswertung prüfen',entities:'Quellen wählen',existing:'Bestandsstatus verbinden',lighting:'Lichtquellen wählen',lightmodule:'Lichtvergleich einrichten'};
    if(actions[step.action]){const button=document.createElement('button');button.type='button';button.textContent=actions[step.action];button.dataset.setupAction=step.action;button.addEventListener('click',()=>window.PilotSuiteOpenSetup?.(step.action));card.append(button);}
    root.append(card);
  }
  const note=document.createElement('p');
  note.textContent='Einrichtungsstand aus gespeicherten Zuordnungen. Label- und Helferanlagen besitzen konkrete gemeinsame Änderungspläne. Laufender Zustand, Veröffentlichung und Haushaltssteuerung werden separat geprüft.';
  detail.append(note);
  const provision=byId('helper-provisioning'), button=byId('helper-provision');
  const action=(f.provisioning?.execution?.actions||[]).find(a=>a.domain==='timer');
  if (provision && button) {
    provision.hidden=!action;
    button.disabled=!action || selectionBusy || selectionDraft?.dirty || contextEditing || zoneFormOpen;
    button.dataset.key=action?.key||'';
    text('helper-provisioning-message', action
      ? 'Ein einzelner Timer. Vorher wird der aktuelle Helferbestand gelesen; danach wird unabhängig zurückgelesen. Bei unklarem Ergebnis erfolgt keine blinde Wiederholung.'
      : 'Für diese Zone ist derzeit kein ausführbarer Timer geplant.');
  }
  const counts=f.helper_reconciliation?.counts;
  if (counts) {
    const p=document.createElement('p');
    p.textContent=`Helferhinweise: ${counts.inspect||0} exakte Registertreffer prüfen · ${counts.unverified||0} Bestand ungeklärt · ${counts.conflict||0} Namenskonflikte.`;
    detail.append(p);
  }
  if (f.presence_contract) {
    const p=document.createElement('p');
    p.textContent=`Zugeordneter Raumstatus: ${f.presence_contract.logical_owner||'keiner'} · ${(f.presence_contract.raw_sources||[]).length} weitere Quellen. Keine geprüfte Timerfunktion.`;
    detail.append(p);
  }
  if (f.capability_matrix) {
    const list=document.createElement('ul');
    for (const item of (f.capability_matrix.items||[]).slice(0,4)) {
      const li=document.createElement('li');
      li.textContent=`${modules[item.module]||item.module}: ${labels[item.state]||'Ungeprüft'}${(item.missing||[]).length?' · fehlt '+item.missing.map(x=>roles[x]||x).join(', '):''}`;
      list.append(li);
    }
    detail.append(list);
  }
}
function renderDailyBrief() {
  const root = byId('daily-brief');
  if (!root) return;
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const integer = value => Number.isSafeInteger(value) && value >= 0;
  const closed = value => object(value) && value.allowed === false &&
    Array.isArray(value.actions) && value.actions.length === 0;
  // Python bounds Unicode code points, not JavaScript UTF-16 code units.
  const shortString = (value, size) => typeof value === 'string' &&
    value.length <= size * 2 && Array.from(value).length <= size;
  const boundedText = (value, size = 500) => typeof value === 'string'
    ? Array.from(value.slice(0, size * 2)).slice(0, size).join('').replace(/[\u0000-\u001f\u007f]/g, '').trim() : '';
  const textRows = value => Array.isArray(value)
    ? value.slice(0, 8).map(item => boundedText(item)).filter(Boolean) : [];
  const renderedContext = contextData;
  const inventory = selectionDraft?.inventory;
  const brief = contextData?.daily_brief;
  if (!object(brief) || !object(inventory) || !object(contextData) ||
      root._invalidBriefContexts?.has(contextData) ||
      brief.schema !== 'pilotsuite-daily-brief-v1' ||
      inventory.zone_id !== selectionZone || brief.zone_id !== selectionZone ||
      !integer(inventory.revision) || !integer(brief.revision) ||
      !integer(contextData.revision) || brief.revision !== inventory.revision ||
      contextData.revision !== inventory.revision ||
      (contextData.zone_id !== undefined && contextData.zone_id !== selectionZone) ||
      !closed(brief.execution)) {
    invalidateDailyBrief('Alltagsbrief nicht für den aktuellen Zonenstand bestätigt. Neu laden zum Wiederholen.');
    return;
  }
  if (selectionDraft.dirty === true) {
    invalidateDailyBrief('Ungespeicherte Auswahl: Alltagsbrief nach Speichern oder Verwerfen erneut laden.');
    return;
  }
  // Cross-check the projection against its existing parent response. This is
  // transport/UI consistency validation, not a second detector or permission owner.
  const sourceSet = value => {
    if (!Array.isArray(value) || value.length > 20 || value.some(id =>
        typeof id !== 'string' || id !== id.trim() || id.length > 255 || !/^[a-z0-9_]+\.[a-z0-9_]+$/.test(id))) return null;
    const result = new Set(value);
    return result.size === value.length ? result : null;
  };
  const preferenceMatches = value => object(value) &&
    ((value.preference === null && value.state === 'unreviewed') ||
     (value.preference === 'accepted' && value.state === 'review_requested'));
  const currentBasis = value => {
    if (!object(value) || inventory.enabled !== true || contextData.enabled !== true ||
        contextData.eligible !== true || contextData.config?.learning !== true ||
        contextData.collection_state !== 'collecting' || brief.truncated !== false ||
        !['sampled', 'partial'].includes(brief.coverage_state) ||
        !preferenceMatches(value)) return false;
    const sources = sourceSet(value.source_ids);
    const roles = sourceSet(contextData.config?.roles?.presence);
    const collecting = sourceSet(contextData.collecting_sources);
    if (!sources?.size || !roles?.size || !collecting?.size ||
        !Array.isArray(inventory.items) || inventory.items.length > 2000 ||
        !Array.isArray(contextData.reviews) || contextData.reviews.length > 200) return false;
    for (const id of sources) {
      const items = inventory.items.filter(item => object(item) && item.entity_id === id);
      if (!roles.has(id) || !collecting.has(id) || items.length !== 1 ||
          items[0].decision !== 'relevant' || !['on', 'off'].includes(items[0].state)) return false;
    }
    const matches = contextData.reviews.filter(review => object(review) &&
      review.pattern_id === value.pattern_id && review.zone_id === selectionZone &&
      review.revision === inventory.revision);
    if (matches.length !== 1 || matches[0].schema !== 'pilotsuite-review-v1' ||
        matches[0].risk !== 'read_only' || !closed(matches[0].execution) ||
        !preferenceMatches(matches[0]) || matches[0].preference !== value.preference ||
        matches[0].state !== value.state) return false;
    const originalSources = sourceSet(matches[0].sources);
    return originalSources?.size === sources.size && [...sources].every(id => originalSources.has(id));
  };
  let candidate = null;
  if (brief.candidate !== null && brief.candidate !== undefined) {
    const value = brief.candidate;
    const stats = value?.statistics;
    const window = stats?.window_local;
    if (!object(value) || !closed(value.execution) || !currentBasis(value) ||
        value.basis_kind !== 'retained_review' || value.navigation !== 'pattern_workbench' ||
        value.basis?.zone_id !== selectionZone || value.basis?.revision !== inventory.revision ||
        !shortString(value.pattern_id, 128) || !value.pattern_id ||
        !shortString(value.title, 240) || !value.title.trim() ||
        !['unreviewed', 'review_requested'].includes(value.state) ||
        !object(stats) || !integer(stats.activation_count) || stats.activation_count < 1 ||
        !integer(stats.distinct_day_count) || stats.distinct_day_count < 1 ||
        stats.distinct_day_count > stats.activation_count || !object(window) ||
        !integer(window.start_hour) || !integer(window.end_hour) ||
        window.start_hour >= window.end_hour || window.end_hour > 24 ||
        typeof stats.timezone !== 'string' || stats.timezone.length > 128 ||
        !Array.isArray(brief.withheld_reasons) || brief.withheld_reasons.length > 0) {
      invalidateDailyBrief('Der Prüfkandidat hat keine konsistente Grundlage. Neu laden zum Wiederholen.');
      return;
    }
    candidate = {id: value.pattern_id, title: boundedText(value.title, 240),
      evidence: `${stats.activation_count} Aktivierungen an ${stats.distinct_day_count} Tagen · ` +
        `${window.start_hour}–${window.end_hour} Uhr ${boundedText(stats.timezone, 128)} · aufbewahrte Belege`};
  }
  const counts = object(brief.excluded) ? brief.excluded : {};
  const model = {zone: selectionZone, revision: inventory.revision, candidate,
    observations: Array.isArray(brief.observations) ? brief.observations.slice(0, 8)
      .map(item => boundedText(item?.summary)).filter(Boolean) : [],
    reasons: textRows(brief.withheld_reasons), cautions: textRows(brief.cautions),
    limits: textRows(brief.limits),
    dismissed: integer(counts.dismissed) ? counts.dismissed : null,
    deferred: integer(counts.deferred) ? counts.deferred : null};
  const renderKey = JSON.stringify(model);
  const navigateCurrentBrief = event => {
    // Editing/feedback may update the surrounding app before this view renders.
    // Recheck only navigation relevance; this is never an execution grant.
    if (contextData !== renderedContext || selectionDraft?.inventory !== inventory ||
        selectionZone !== model.zone || inventory.revision !== model.revision ||
        contextData?.revision !== model.revision || selectionDraft?.dirty === true ||
        root._invalidBriefContexts?.has(contextData) || !currentBasis(brief.candidate)) {
      event.preventDefault();
      invalidateDailyBrief('Der Prüfstand hat sich geändert. Alltagsbrief nach Speichern oder Verwerfen erneut laden.');
      return;
    }
    const target = byId('pattern-workbench');
    if (!target) return;
    if (target.tagName === 'DETAILS') target.open = true;
    target.tabIndex = -1;
    target.focus();
  };
  // Keep the DOM/focus, but refresh the handler to the latest verified response.
  if (root._briefRenderKey === renderKey) {
    const link = root.querySelector('a[data-pattern-id]');
    if (link) link.onclick = navigateCurrentBrief;
    return;
  }
  const scope = JSON.stringify([model.zone, model.revision]);
  const suspended = root._briefSuspendedView;
  const resume = suspended?.key === renderKey && suspended?.scope === scope ? suspended : null;
  root._briefSuspendedView = null;
  const wasOpen = root._briefScope === scope && (root.querySelector('details')?.open || resume?.open);
  const focusWasInside = root.contains(document.activeElement);
  root.replaceChildren();
  const paragraph = (value, muted = false) => {
    const p = document.createElement('p');
    if (muted) p.className = 'muted';
    p.textContent = value;
    root.append(p);
    return p;
  };
  paragraph('Bestätigtes Inventar: ' + (model.observations.join(' · ') || 'derzeit nicht auswertbar.'));
  if (candidate) {
    const p = paragraph('');
    const strong = document.createElement('strong'); strong.textContent = 'Zur Prüfung: ';
    const link = document.createElement('a');
    link.href = '#pattern-workbench'; link.textContent = candidate.title;
    link.dataset.patternId = candidate.id;
    link.onclick = navigateCurrentBrief;
    p.append(strong, link);
    paragraph(candidate.evidence, true);
    paragraph('In der Musterwerkbank prüfen. Keine Ausführung oder Freigabe.', true);
  } else {
    paragraph('Derzeit kein ausreichend belegter Prüfkandidat.');
  }
  for (const reason of model.reasons) paragraph(reason, true);
  for (const caution of model.cautions) paragraph('Hinweis: ' + caution, true);
  if (model.dismissed === null || model.deferred === null) {
    paragraph('Zurückgestellte Muster: Anzahl nicht bestätigt.', true);
  } else if (model.dismissed || model.deferred) {
    paragraph(`Nicht erneut vorgeschlagen: ${model.dismissed} abgelehnt, ${model.deferred} vertagt.`, true);
  }
  if (model.limits.length) {
    const details = document.createElement('details');
    details.open = Boolean(wasOpen);
    const summary = document.createElement('summary'); summary.textContent = 'Grundlage und Grenzen';
    details.append(summary);
    for (const limit of model.limits) {
      const p = document.createElement('p'); p.textContent = limit; details.append(p);
    }
    root.append(details);
  }
  root._briefRenderKey = renderKey;
  root._briefScope = scope;
  if (focusWasInside) { root.tabIndex = -1; root.focus(); }
  // Do not steal focus if the user moved it elsewhere while the request ran.
  if (resume?.focus && document.activeElement === root) {
    const target = root.querySelector(resume.focus === 'summary' ? 'details > summary' : 'a[data-pattern-id]');
    target?.focus({preventScroll: true});
  }
}
function renderLearning() {
  renderRoutineDrafts();
  renderZoneGuide();
  renderDailyBrief();
  renderFoundationJourney();
  if (!contextData?.config) return;
  const cfg = contextData.config;
  const moduleRoot = byId('module-overview'); moduleRoot.replaceChildren();
  const moduleStates = {active:'Aktiv', paused:'Pausiert', off:'Ausgeschaltet', collecting:'Sammlung bereit', disconnected:'Verbindung fehlt', no_source:'Quelle fehlt', planned:'Geplant', blocked:'Gesperrt'};
  for (const module of contextData.modules || []) {
    const card = document.createElement('article'); card.className='card';
    const name = document.createElement('strong'); name.textContent=module.name;
    const state = document.createElement('p'); state.textContent=`${moduleStates[module.state] || module.state}${module.configurable ? ' · Konfiguration: '+module.configurable : ''}`;
    card.append(name,state); moduleRoot.append(card);
  }
  text('learning-status', `${cfg.learning ? contextData.eligible ? 'Lernfreigabe aktiv' : 'Freigegeben, aber Zone oder Lernquelle derzeit nicht auswertbar' : 'Lernen ausgeschaltet'} · ${contextData.event_count} Aktivierungen gespeichert · maximal 14 Tage.`);
  const states = {off:'Lernen ausgeschaltet', paused:'Zone pausiert – keine Sammlung', disconnected:'Datenverbindung nicht bereit – Sammlung nicht bestätigt', no_source:'Keine auswertbare Lernquelle', collecting:'Lernfreigabe aktiv – Sammlung bereit'};
  if (contextData.collection_state) text('learning-status', `${states[contextData.collection_state]} · ${contextData.event_count} Aktivierungen gespeichert · maximal ${contextData.retention_days} Tage.`);
  const sourceIds = cfg.roles.presence || [];
  const sourceName = id => contextData.candidates?.find(i => i.entity_id === id)?.name || id;
  text('learning-sources', `Gespeicherte Präsenzgruppe: ${sourceIds.map(sourceName).join(', ') || 'keine'}. Auswertbare Quellen: ${(contextData.collecting_sources || []).map(sourceName).join(', ') || 'keine'}.`);
  text('learning-status', byId('learning-status').textContent + ` Davon ${contextData.historical_event_count || 0} historische Belege.`);
  const retainedIntegrity=window.PilotSuiteWorkspaceModel.retainedIntegrity(contextData.retained_integrity);
  if(retainedIntegrity.degraded) text('learning-status', byId('learning-status').textContent +
    ` Hinweis: ${retainedIntegrity.affected} gespeicherte Nachweiszeilen wurden begrenzt oder nicht gewertet. Nicht gewertete Zeilen werden durch diesen Bericht nicht repariert; die normale Aufbewahrungsgrenze gilt weiter.`);
  const progress = contextData.progress;
  const timeBasis = contextData.time_basis || 'UTC';
  const dayLabels = {all:'alle Tage', weekday:'Mo–Fr', weekend:'Sa–So'};
  const date = value => {
    if (!value) return 'noch keine';
    try { return new Date(value).toLocaleString('de-DE', {timeZone:timeBasis}) + ' ' + timeBasis; }
    catch { return new Date(value).toISOString(); }
  };
  text('learning-period', `Lernfreigabe seit: ${date(cfg.consented_at ? cfg.consented_at * 1000 : null)}. Ältester aufbewahrter Beleg: ${date(progress?.first_evidence_at)}. Letzter Beleg: ${date(progress?.last_evidence_at)}. Keine Aussage über lückenlose Beobachtung.`);
  const progressRoot = byId('learning-progress'); progressRoot.replaceChildren();
  if (!progress?.windows?.length) text('learning-progress', cfg.learning ? 'Noch keine Aktivierungen gespeichert. Prüfe Präsenzquellen und Lernstatus; ein Muster benötigt Belege an mehreren Tagen.' : 'Zum Start Hauptsensoren prüfen und Lernen für diese Zone freigeben.');
  for (const window of progress?.windows || []) {
    const row = document.createElement('p');
    row.textContent = `${String(window.start_hour).padStart(2,'0')}–${String(window.end_hour).padStart(2,'0')} Uhr ${timeBasis} (${dayLabels[window.day_group] || 'alle Tage'}): ${window.events} Aktivierungen an ${window.days} Tagen. ${window.missing_events || window.missing_days ? `Noch mindestens ${window.missing_events} Aktivierungen und ${window.missing_days} weitere Tage in diesem Zeitfenster nötig.` : 'Mindestbelege erreicht – Muster prüfen.'}`;
    progressRoot.append(row);
  }
  const coverage = contextData.coverage;
  const checkLabels={ready:'bereit',disconnected:'Verbindung fehlt',no_source:'Quelle fehlt',partial_source:'Quellen teilweise verfügbar',paused:'pausiert'};
  const checkDetails=Object.entries(coverage?.states || {}).map(([key,count]) => `${checkLabels[key] || key}: ${count}`).join(', ');
  text('learning-coverage', coverage?.sampled_slots
    ? `${coverage.sampled_slots} Fünf-Minuten-Abschnitte mit Prüfungen: ${coverage.ready_only_slots} ohne gemeldete Einschränkung, ${coverage.impaired_slots} mit Einschränkungen. ${coverage.unobserved_slots_between_checks} Abschnitte zwischen erster und letzter Prüfung ohne Stichprobe. Gemeldete Zustände (können sich überlappen): ${checkDetails}. Keine lückenlose Sensorüberwachung und keine Anwesenheitsmessung.`
    : 'Noch keine Stichproben zur Beobachtbarkeit. Ohne Lernfreigabe werden keine gespeichert.');
  const contextRoot = byId('context-observations'); contextRoot.replaceChildren();
  if (!cfg.context_learning) {
    const note = document.createElement('p'); note.textContent='Kontextsammlung ausgeschaltet. Vorhandene Belege laufen aus; Reset löscht sie sofort.'; contextRoot.append(note);
  }
  if (!contextData.context_windows?.length) {
    const note = document.createElement('p'); note.textContent='Noch keine Kontextbelege. Zusätzliche Freigabe und ausdrücklich gespeicherte Licht-/Helligkeitsgruppen erforderlich, um bekannte Werte zu erfassen.'; contextRoot.append(note);
  }
  for (const entry of contextData.context_windows || []) {
    const card = document.createElement('article'); card.className='card';
    const title = document.createElement('strong'); title.textContent=`${entry.start_hour}–${entry.end_hour} Uhr ${timeBasis} · ${dayLabels[entry.day_group] || 'alle Tage'}`;
    const stats = document.createElement('p'); stats.textContent=`${entry.activations} Aktivierungen an ${entry.days} Tagen: Licht an ${entry.light_on}, aus ${entry.light_off}, unbekannt ${entry.light_unknown}. Helligkeit: ${entry.lux_median == null ? 'unbekannt' : Number(entry.lux_median).toLocaleString('de-DE')+' lx Median'} aus ${entry.lux_count} bekannten Werten. Quellen: ${(entry.sources || []).join(', ') || 'keine auswertbaren'}.`;
    const proposal = document.createElement('p'); proposal.textContent=entry.review_ready ? entry.proposal : 'Weitere Belege mit bekanntem Lichtzustand nötig. Keine Schaltfreigabe.';
    card.append(title, stats, proposal); contextRoot.append(card);
  }
  byId('learning-export').href = endpoint(`api/v1/zones/${encodeURIComponent(selectionZone)}/context/export`);
  const root = byId('learned-patterns');
  const openPatterns = new Set([...root.querySelectorAll('article[data-pattern-id] details[open]')].map(e => e.closest('article').dataset.patternId));
  const focusedPattern = root.contains(document.activeElement) ? document.activeElement.closest('article[data-pattern-id]')?.dataset.patternId : null;
  root.replaceChildren();
  text('pattern-summary', 'Noch keine aktuellen Muster.');
  if (!contextData.patterns?.length) { root.textContent = `Noch kein Musterkandidat: mindestens ${progress?.required_events ?? 5} beobachtete Aktivierungen an ${progress?.required_days ?? 3} verschiedenen lokalen Tagen derselben Tagesgruppe im gleichen Zwei-Stunden-Fenster nötig.`; return; }
  const filter = byId('pattern-filter').value;
  const visible = contextData.patterns.filter(p => filter === 'all' || (filter === 'open' ? !p.preference : p.preference === filter));
  text('pattern-summary', `${visible.length} von ${contextData.patterns.length} aktuellen Mustern. Abgelaufene Muster werden nicht als aktuelle Vorschläge angezeigt.`);
  if (!visible.length) root.textContent = 'Keine Muster in dieser Auswahl.';
  for (const pattern of visible) {
    const card = document.createElement('article'); card.className = 'suggestion';
    card.dataset.patternId = pattern.id;
    const title = document.createElement('h3'); title.textContent = pattern.title;
    const stats = pattern.statistics || {};
    const originLabels = {user_context:'Nutzerkontext',parented_service_context:'verketteter Serviceaufruf (mögliche Automation / mögliches Skript)',service_context:'Serviceaufruf ohne belegten Auslöser',derived_context:'abgeleiteter Kontext ohne beobachteten Service',unknown:'unbekannt'};
    const origins = Object.entries(stats.origins || {}).map(([key,count]) => `${originLabels[key] || key}: ${count}`).join(', ') || 'noch keine Herkunftshinweise';
    const evidence = document.createElement('p'); evidence.textContent = `${stats.activation_count ?? 0} Aktivierungen (davon ${stats.historical_activation_count || 0} historisch) an ${stats.distinct_day_count ?? 0} Tagen; insgesamt ${stats.observed_zone_activations ?? 0} erfasst. Quelle: ${(pattern.sources || []).join(', ')}. Herkunftshinweise: ${origins}. Keine Anwesenheitswahrscheinlichkeit; Kontextverkettung beweist weder eine konkrete Automation noch manuelle Bedienung. ${pattern.proposal}`;
    const assessment = document.createElement('p'); assessment.textContent = `Regelstärke: Schwelle erfüllt (Ereignisse ×${pattern.rule_strength?.event_ratio ?? '—'}, Tage ×${pattern.rule_strength?.day_ratio ?? '—'}). Konfidenz: ${pattern.confidence == null ? 'nicht bestimmt' : percent(pattern.confidence)}. Risiko: ${pattern.risk === 'read_only' ? 'nur Prüfung, keine Aktion' : pattern.risk}.`;
    const feedback = document.createElement('p'); feedback.textContent = `Deine Präferenz: ${{accepted:'Passt', rejected:'Nicht hilfreich', later:'Später prüfen'}[pattern.preference] || 'noch offen'}`;
    card.append(title, evidence, assessment, feedback);
    const draftButton = document.createElement('button'); draftButton.type = 'button';
    draftButton.textContent = 'Routine entwerfen';
    draftButton.disabled = selectionBusy || contextEditing || zoneFormOpen || !!selectionDraft?.dirty;
    draftButton.addEventListener('click', () => createRoutineDraft(pattern.id));
    card.append(draftButton);
    const review = contextData.reviews?.find(item => item.pattern_id === pattern.id);
    if (review) {
      const details = document.createElement('details');
      details.open = openPatterns.has(pattern.id);
      const heading = document.createElement('summary'); heading.textContent = 'Belegkette und Prüfentwurf'; details.append(heading);
      const chain = document.createElement('ol'); chain.setAttribute('aria-label', 'Belegkette');
      for (const node of review.evidence_graph.nodes) {
        const item = document.createElement('li'); item.textContent = node.label; chain.append(item);
      }
      details.append(chain);
      const temporal = document.createElement('p'); temporal.className = 'temporal-check';
      const check = review.temporal_check;
      const checkLabels = {reobserved:'Später erneut beobachtet', insufficient_earlier_evidence:'Frühere Belege reichen noch nicht', insufficient_later_evidence:'Spätere Belege fehlen'};
      temporal.textContent = check
        ? `Zeitlich getrennte Prüfung: ${checkLabels[check.state] || 'Nicht auswertbar'}. Früher: ${check.training_events} Aktivierungen an ${check.training_days} Tagen; später: ${check.later_events} an ${check.later_days} Tagen. Zeitraum ${new Date(check.start * 1000).toLocaleString('de-DE')} bis ${new Date(check.end * 1000).toLocaleString('de-DE')}; Trennung ${new Date(check.split_at * 1000).toLocaleString('de-DE')} (Browserzeit). Gruppierung: ${check.timezone}. Keine Genauigkeitsquote; fehlende Belege können Datenlücken sein.`
        : 'Zeitlich getrennte Prüfung: noch nicht verfügbar.';
      details.append(temporal);
      const warnings = document.createElement('p'); warnings.textContent = review.warnings.join(' '); details.append(warnings);
      const ctx = document.createElement('p'); ctx.textContent = review.context
        ? `Kontext im selben Zeitfenster: Licht an ${review.context.light_on}, aus ${review.context.light_off}, unbekannt ${review.context.light_unknown}. Gleichzeitiges Auftreten ist keine Schaltfolge.`
        : 'Kein passender Lichtkontext für dieses Zeitfenster vorhanden.';
      details.append(ctx);
      const steps = document.createElement('ol');
      for (const step of review.next_steps) { const item = document.createElement('li'); item.textContent = step; steps.append(item); }
      details.append(steps);
      const download = document.createElement('button'); download.type = 'button'; download.textContent = 'Prüfentwurf als JSON exportieren';
      download.addEventListener('click', () => {
        const url = URL.createObjectURL(new Blob([JSON.stringify(review, null, 2)], {type:'application/json'}));
        const link = document.createElement('a'); link.href=url; link.download='pilotsuite-review.json'; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
      details.append(download); card.append(details);
    }
    for (const [decision, label] of [['accepted','Passt'], ['rejected','Nicht hilfreich'], ['later','Später prüfen']]) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
      button.setAttribute('aria-pressed', String(pattern.preference === decision));
      button.disabled = selectionBusy || contextEditing;
      button.addEventListener('click', async () => {
        const zone = selectionZone;
        contextGeneration++;
        selectionBusy = true; renderSelection(); renderLearning();
        try { contextData = await json(`api/v1/zones/${encodeURIComponent(zone)}/feedback`, {method:'POST', body:JSON.stringify({pattern_id:pattern.id, decision})}); text('context-message', `Bewertung „${label}“ gespeichert. Keine Automation aktiviert.`); }
        catch(error) { text('context-message', `Feedback nicht bestätigt: ${error.message}`); }
        finally { selectionBusy = false; renderSelection(); renderLearning(); }
      });
      card.append(button);
    }
    root.append(card);
  }
  if (focusedPattern) [...root.querySelectorAll('article[data-pattern-id]')].find(e => e.dataset.patternId === focusedPattern)?.querySelector('details summary')?.focus({preventScroll:true});
}
const roleKinds = {temperature:['temperature'], humidity:['humidity'], illuminance:['illuminance'], daylight_binary:['daylight_binary'], light:['light'], presence:['motion','occupancy','presence','input_boolean'], climate:['climate'], media:['media_player'], atmosphere:['input_select'], reference_temperature:['temperature']};
byId('pattern-filter').addEventListener('change', renderLearning);
function renderRolePreview() {
  const parts = Object.keys(roleKinds).filter(k => k !== 'reference_temperature').map(role => {
    const count = byId(`role-${role}`).querySelectorAll('input:checked').length;
    const labels = {temperature:'Temperatur', humidity:'Feuchte', illuminance:'Helligkeit', daylight_binary:'Ausreichend Tages-/Raumlicht', presence:'Präsenz / Bewegung', light:'Leuchtenzustand', climate:'Heiz-/Klimaregler', media:'Medienplayer', atmosphere:'Atmosphärenwunsch'};
    return `${labels[role]}: ${count} Hauptsensoren → ${count ? 'automatischer Referenzwert' : 'keine Auswertung'}`;
  });
  text('role-preview', parts.join(' · '));
}
byId('context-edit').addEventListener('click', async () => {
  if (selectionBusy || contextEditing || zoneFormOpen || selectionDraft?.dirty) return;
  contextEditing = true; renderSelection();
  try {
    if (!await loadContext()) return;
    for (const [role, kinds] of Object.entries(roleKinds)) {
      const select = byId(`role-${role}`); select.replaceChildren();
      select.closest('.role-group').dataset.psRole=role;
      select.closest('.role-group').dataset.psTouched='false';
      const current = (contextData.effective_roles || contextData.config.roles)[role] || [];
      const candidates = (contextData.candidates || []).filter(i => kinds.includes(i.suggested_role));
      for (const id of current) if (!candidates.some(i=>i.entity_id===id)) candidates.push({entity_id:id,name:`${id} (aktuell nicht verfügbar / nicht relevant)`});
      if (!candidates.length) select.textContent='Keine bestätigten Sensoren dieses Typs.';
      for (const item of candidates) {
        const label=document.createElement('label'); const input=document.createElement('input'); input.type='checkbox'; input.value=item.entity_id; input.checked=current.includes(item.entity_id);
        input.addEventListener('change',()=>{select.closest('.role-group').dataset.psTouched='true';renderRolePreview();});
        label.append(input, document.createTextNode(item.name || item.entity_id)); select.append(label);
        const hint=document.createElement('small');
        hint.textContent = item.suggested_role === 'input_boolean'
          ? 'Logischer HA-Helfer · zählt nach ausdrücklicher Zuordnung als eine Präsenzquelle.'
          : item.entity_id;
        label.append(hint);
      }
    }
    renderRolePreview();
    byId('learning-consent').checked=contextData.config.learning;
    byId('detector-events').value=contextData.config.detector?.min_events ?? 5;
    byId('detector-days').value=contextData.config.detector?.min_days ?? 3;
    byId('detector-timezone').value=contextData.config.detector?.timezone || 'UTC';
    byId('detector-day-mode').value=contextData.config.detector?.day_mode || 'all';
    byId('context-learning-consent').checked=!!contextData.config.context_learning;
    byId('context-learning-consent').disabled=!contextData.config.learning;
    byId('context-form').hidden=false;
    byId('context-form').scrollIntoView({block:'start'});
    // Module filters can hide the first role. Never focus a hidden input.
    const firstVisible=[...byId('context-form').querySelectorAll('input:not(:disabled)')].find(input=>input.getClientRects().length);
    firstVisible?.focus({preventScroll:true});
    firstVisible?.scrollIntoView({block:'center'});
  } catch(error) { contextEditing=false; text('context-message',error.message); renderSelection(); }
});
byId('learning-consent').addEventListener('change', () => {
  byId('context-learning-consent').disabled=!byId('learning-consent').checked;
  if (!byId('learning-consent').checked) byId('context-learning-consent').checked=false;
});
byId('context-cancel').addEventListener('click', () => { if (selectionBusy) return; contextEditing=false; byId('context-form').hidden=true; text('context-message','Bearbeitung abgebrochen. Der gespeicherte Stand gilt.'); renderSelection(); byId('context-edit').focus(); });
byId('context-form').addEventListener('submit', async event => {
  event.preventDefault(); if (selectionBusy) return;
  const selected=Object.fromEntries(Object.keys(roleKinds).map(k=>[k,[...byId(`role-${k}`).querySelectorAll('input:checked')].map(i=>i.value).sort()]));
  const touched=[...document.querySelectorAll('#context-form .role-group')]
    .filter(group=>group.dataset.psTouched==='true').map(group=>group.dataset.psRole);
  const roles=window.PilotSuiteWorkspaceModel.rolesForSave(contextData,selected,touched);
  const learning=byId('learning-consent').checked;
  const detector={min_events:Number(byId('detector-events').value), min_days:Number(byId('detector-days').value),timezone:byId('detector-timezone').value.trim(),day_mode:byId('detector-day-mode').value};
  const context_learning=learning && byId('context-learning-consent').checked;
  const contextSourceChanged=['light','illuminance'].some(k => JSON.stringify(roles[k] || []) !== JSON.stringify(contextData.config.roles[k] || []));
  if (contextSourceChanged && contextData.context_windows?.length && !window.confirm('Licht-/Helligkeitsquellen wechseln? Alte Kontextbelege werden gelöscht; Aktivitätsbelege bleiben erhalten.')) return;
  if (context_learning && (!contextData.config.context_learning || contextSourceChanged) && !window.confirm('Lichtzustand und Helligkeit bei Aktivierungen bis 14 Tage speichern? Dies erweitert die Beobachtung, erteilt aber keine Schaltfreigabe.')) return;
  const sourceChanged=JSON.stringify(roles.presence || []) !== JSON.stringify(contextData.config.roles.presence || []);
  if (sourceChanged && contextData.event_count && !window.confirm('Lernquelle wechseln? Vorhandene Lernbelege und Musterfeedback dieser Zone werden gelöscht.')) return;
  if (learning && (!contextData.config.learning || sourceChanged) && !window.confirm(`Lernen für ${roles.presence || 'keine ausgewählte Quelle'} freigeben? Bis 14 Tage Aktivierungen speichern, Zeitfenster in ${detector.timezone}, höchstens 5.000 Belege insgesamt. Keine Aktorsteuerung.`)) return;
  contextGeneration++;
  selectionBusy=true; byId('context-fields').disabled=true; renderSelection();
  try {
    contextData=await json(`api/v1/zones/${encodeURIComponent(selectionZone)}/context`, {method:'PATCH',body:JSON.stringify({revision:contextData.revision,roles,learning,detector,context_learning})});
    contextEditing=false; byId('context-form').hidden=true;
    text('context-message','Rollen und Lernfreigabe gespeichert.');
    selectionBusy=false; await loadSelection(selectionZone); await load();
  } catch(error) { text('context-message',`Speichern nicht bestätigt: ${error.message}. Bei Konflikt abbrechen und neu öffnen.`); }
  finally { selectionBusy=false; byId('context-fields').disabled=false; renderSelection(); renderLearning(); }
});
byId('learning-reset').addEventListener('click', async () => {
  if (selectionBusy || contextEditing || selectionDraft?.dirty || !window.confirm('Lernbelege und Musterfeedback dieser Zone löschen und Lernen ausschalten? Die Entitätenauswahl bleibt erhalten.')) return;
  selectionBusy=true; renderSelection();
  try {
    if (!await loadContext()) return;
    contextGeneration++;
    contextData=await json(`api/v1/zones/${encodeURIComponent(selectionZone)}/context`, {method:'PATCH',body:JSON.stringify({revision:contextData.revision,roles:contextData.config.roles,learning:false,reset:true})});
    text('context-message','Lernbelege und Feedback gelöscht. Lernen ausgeschaltet.');
    selectionBusy=false; await loadSelection(selectionZone); await load();
  } catch(error) { text('context-message',`Löschen nicht bestätigt: ${error.message}`); }
  finally { selectionBusy=false; renderSelection(); renderLearning(); }
});

// Leaving for maintenance must not silently discard a zone/role/selection draft.
for (const link of document.querySelectorAll('a[href="maintenance"], #release-install')) {
  link.addEventListener('click', event => {
    if (selectionBusy || contextEditing || zoneFormOpen || selectionDraft?.dirty) {
      event.preventDefault();
      text('edit-status', 'Bitte Bearbeitung zuerst speichern oder abbrechen, bevor du die Wartung öffnest.');
      byId('edit-status').hidden = false;
    }
  });
}

byId('helper-provision')?.addEventListener('click', async () => {
  const button=byId('helper-provision'), key=button?.dataset.key;
  const f=contextData?.foundation;
  if (!key || !f || f.zone_id!==selectionZone || f.revision!==contextData?.revision ||
      selectionDraft?.dirty || contextEditing || zoneFormOpen || selectionBusy) return;
  if (!window.confirm('Diesen einen PilotSuite-Anwesenheits-Nachlauftimer jetzt in Home Assistant geprüft anlegen bzw. bei exakt passendem Bestand wiederverwenden? Es werden keine Automationen oder Geräte geschaltet.')) return;
  selectionBusy=true; button.disabled=true;
  text('helper-provisioning-message','Bereitstellung läuft: Bestand lesen → anwenden → unabhängig prüfen …');
  try {
    const result=await json(`api/v1/zones/${encodeURIComponent(selectionZone)}/helpers/provision`,{
      method:'POST',body:JSON.stringify({revision:f.revision,helpers:[{domain:'timer',key}],confirm:true})
    });
    text('helper-provisioning-message',result.created
      ? `Verifiziert angelegt: ${result.entity_id}. Transaktion ${result.transaction_id}.`
      : `Exakt vorhandenen Timer verifiziert wiederverwendet: ${result.entity_id}. Keine Neuanlage.`);
    await load();
  } catch(error) {
    text('helper-provisioning-message',`Nicht als erfolgreich bestätigt: ${error.message}. Keine automatische Wiederholung; Home-Assistant-Bestand vor erneutem Versuch prüfen.`);
  } finally { selectionBusy=false; renderSelection(); renderFoundationJourney(); }
});
