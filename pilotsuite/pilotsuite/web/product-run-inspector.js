'use strict';
(() => {
  const byId = id => document.getElementById(id);
  const load = byId('load-runs'), form = byId('run-selection');
  const picker = byId('run-choice'), submit = byId('read-run');
  const status = byId('run-status'), result = byId('run-evidence');
  const scopeLabel = byId('run-scope');
  const preview = byId('run-selection-preview'), fields = byId('run-selection-fields');
  const query = new URLSearchParams(location.search);
  const once = name => query.getAll(name).length === 1 ? query.get(name) : null;
  const zone = once('zone_id'), revision = once('zone_revision'), automation = once('automation_id');
  const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
  const rule = value => identifier(value) && /^automation\.[a-z0-9_]+$/.test(value);
  if (!identifier(zone) || !/^(?:0|[1-9][0-9]*)$/.test(revision || '') || !Number.isSafeInteger(Number(revision)) ||
      (query.has('automation_id') && !rule(automation))) {
    status.textContent = 'Beleglücke: Öffne den Laufinspektor aus einer bestätigten Habituszone.';
    return;
  }
  // The wire adapter is isolated here; no calls to the simulation or chat APIs.
  const endpoint = `api/v1/zones/${encodeURIComponent(zone)}/product-runs`;
  const catalogUrl = new URL(endpoint, location.href);
  catalogUrl.searchParams.set('zone_revision', revision);
  const detailUrl = new URL(`${endpoint}/resolve`, location.href);
  const requestOptions = {cache: 'no-store', credentials: 'same-origin', redirect: 'error'};
  const readJson = async (url, options) => {
    const response = await fetch(url, {...requestOptions, ...options});
    return response.ok ? {body: await response.json()} : {code: response.status};
  };
  const transport = {
    list: () => readJson(catalogUrl),
    read: ({automation_id, run_id, source, revision: runRevision}) => readJson(detailUrl, {
      method: 'POST', headers: {'Content-Type': 'application/json', 'X-PilotSuite-Read': '1'},
      body: JSON.stringify({zone_revision: Number(revision), automation_id,
        selection: {run_id, source, revision: runRevision}}),
    }),
  };
  scopeLabel.textContent = `Zone: ${zone} · Zonenrevision: ${revision}${automation ? ` · Regel: ${automation}` : ''}`;
  scopeLabel.hidden = false;
  load.disabled = false;
  status.textContent = 'Lade zuerst die verfügbaren Läufe. Es wird kein Lauf vorausgewählt.';
  let choices = [], generation = 0, pending = false;
  const selectionKeys = ['automation_id', 'run_id', 'source', 'revision'];
  const nonempty = value => typeof value === 'string' && value.trim().length > 0;
  const validRun = run => rule(run?.automation_id) && (!automation || run.automation_id === automation) &&
    [run.run_id, run.source, run.revision].every(nonempty) && instant(run.observed_at);
  const instant = at => typeof at === 'string' && at.length <= 64 &&
    /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(at) && Number.isFinite(Date.parse(at));
  const toUTC = at => new Date(at).toISOString();
  function clearResult() {
    result.hidden = true;
    result.replaceChildren();
  }
  function sayGap(message) { status.textContent = `Beleglücke: ${message}`; }
  function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }
  function selected() {
    return picker.value === '' ? undefined : choices[Number(picker.value)];
  }
  function showSelection() {
    const choice = selected();
    preview.hidden = !choice;
    fields.replaceChildren();
    if (!choice) return;
    for (const [label, value] of [
      ['Lauf-ID', choice.run_id], ['Quelle', choice.source], ['Quellenrevision', choice.revision],
      ['Zeitpunkt (UTC)', toUTC(choice.observed_at)], ['Regel', choice.automation_id],
    ]) fields.append(element('dt', label), element('dd', value));
  }
  function controls() {
    // Keep an active control focused while its guarded request is pending.
    const hasChoice = Boolean(selected());
    load.setAttribute('aria-disabled', String(pending));
    submit.setAttribute('aria-disabled', String(pending && hasChoice));
    submit.disabled = !hasChoice;
  }
  function resetChoices() {
    choices = [];
    form.hidden = true;
    picker.replaceChildren(new Option('Lauf wählen', ''));
    picker.value = '';
    showSelection();
    controls();
  }
  function responseGap(code) {
    if (code === 401 || code === 403) return 'Zugriff nicht bestätigt. Öffne PilotSuite über Home Assistant.';
    if (code === 404) return 'Der gewählte Lauf wurde nicht gefunden.';
    if (code === 409) return 'Die Auswahl ist nicht mehr gültig.';
    if (code === 503) return 'Keine freigegebene Laufquelle verfügbar.';
    return 'Die gewählte Anfrage konnte nicht bestätigt werden.';
  }

  load.addEventListener('click', async () => {
    if (pending) return;
    pending = true;
    clearResult();
    resetChoices();
    status.textContent = 'Laufkatalog wird gelesen …';
    try {
      const {body, code} = await transport.list();
      if (code === 409) return sayGap('Die Zonenrevision ist nicht mehr gültig. Öffne den Laufinspektor erneut aus der Habituszone.');
      if (code) return sayGap(responseGap(code));
      if (body?.source_status !== 'verified') return sayGap('Keine freigegebene Laufquelle verfügbar.');
      if (!Array.isArray(body?.runs) || body.runs.length > 200) return sayGap('Laufkatalog nicht lesbar.');
      const seen = new Map();
      const key = run => JSON.stringify(selectionKeys.map(field => run[field]));
      for (const run of body.runs.filter(validRun)) {
        const id = key(run);
        seen.set(id, seen.has(id) ? null : run);
      }
      choices = [...seen.values()].filter(Boolean);
      if (!choices.length) return sayGap('Kein eindeutiger Lauf für diese Zone, Regel und Revision verfügbar.');
      picker.append(...choices.map((run, i) => new Option(
        `${run.run_id} · Rev. ${run.revision} · ${run.source} · ${toUTC(run.observed_at)} · ${run.automation_id}`, String(i))));
      picker.value = '';
      form.hidden = false;
      status.textContent = 'Wähle bewusst einen Lauf und bestätige mit „Gewählten Lauf belegen“.';
    } catch {
      sayGap('Laufkatalog derzeit nicht lesbar.');
    } finally {
      pending = false;
      controls();
      if (!form.hidden && document.activeElement === load) picker.focus();
    }
  });

  picker.addEventListener('change', () => {
    generation += 1;
    clearResult();
    showSelection();
    status.textContent = 'Die Auswahl ist noch nicht geprüft.';
    controls();
  });

  function render(payload, choice) {
    const proof = payload?.evidence_view;
    if (proof?.status !== 'verified' || proof.reason !== null || !selectionKeys.every(field => proof.run?.[field] === choice[field]) ||
        proof.run.observed_at !== choice.observed_at) {
      return sayGap('Der gewählte Lauf ist für diesen Kontext nicht bestätigt. Kein Ersatzlauf wird angezeigt.');
    }
    const provenance = proof.provenance;
    if (provenance?.source !== choice.source || provenance?.revision !== choice.revision ||
        typeof provenance.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(provenance.sha256) ||
        !Array.isArray(proof.evidence) || !proof.evidence.length ||
        !proof.evidence.every(row => nonempty(row?.ref) && instant(row.observed_at) && nonempty(row.text)) ||
        new Set(proof.evidence.map(row => row.ref)).size !== proof.evidence.length) {
      return sayGap('Herkunft oder zitierbarer Beleg sind für diesen Lauf nicht bestätigt.');
    }
    status.textContent = 'Zitierbarer Quellenbeleg für die Auswahl gefunden.';
    result.append(element('h2', choice.source === 'synthetic_local'
      ? 'Synthetischer Testbeleg – kein historischer HA-Nachweis' : 'Quellenbeleg zum gewählten Lauf'),
      element('p', `Auswahl: ${toUTC(choice.observed_at)} · ${choice.automation_id}`),
      element('p', `Lauf-ID: ${choice.run_id}`),
      element('p', `Quelle: ${choice.source} · Quellenrevision: ${choice.revision}`),
      element('p', `Quellen-Prüfsumme (SHA-256): ${provenance.sha256}`));
    if (nonempty(payload.answer)) result.append(element('p', payload.answer));
    const items = element('ul', '');
    for (const row of proof.evidence) {
      items.append(element('li', `${row.observed_at} · Beleg: ${row.ref} · ${row.text}`));
    }
    result.append(items, element('p', 'Beleglücke: Historische Regelrevision und stabile Trigger-/Signalidentität werden mit diesem Quellenbeleg nicht gesondert nachgewiesen.'),
      element('p', 'Eine physische Wirkung ist nicht belegt.'));
    result.hidden = false;
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const choice = selected();
    if (pending || !choice) return;

    const ticket = generation;
    let recoverFocus = false;
    function failRead(message) {
      recoverFocus = form.contains(document.activeElement);
      resetChoices();
      sayGap(`${message} Beginne erneut mit „Läufe für diese Zone laden“.`);
    }
    pending = true;
    controls();
    clearResult();
    status.textContent = 'Der gewählte Lauf wird geprüft …';
    try {
      const {body, code} = await transport.read(choice);
      if (ticket !== generation) return;
      if (code) failRead(responseGap(code));
      else render(body, choice);
    } catch {
      if (ticket === generation) failRead('Der ausgewählte Lauf konnte nicht gelesen werden.');
    } finally {
      pending = false;
      controls();
      if (recoverFocus) load.focus();
    }
  });
})();
