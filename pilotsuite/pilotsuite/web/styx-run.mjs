// Styx is a read-only consumer of the same product wire as the run inspector.
const present = value => typeof value === 'string' && value.trim().length > 0;
const pin = ({run_id, source, revision}) => ({run_id, source, revision});
const samePin = (a, b) => a && Object.keys(pin(b)).every(key => a[key] === b[key]);
const validRun = row => row && Object.values(pin(row)).every(present)
  && present(row.automation_id) && present(row.observed_at);

export function contextFor(url) {
  const query = url.searchParams;
  const zone = query.get('zone_id');
  const revision = query.get('zone_revision');
  const automation = query.get('automation_id');
  if (query.getAll('zone_id').length !== 1 || query.getAll('zone_revision').length !== 1
    || query.getAll('automation_id').length > 1 || !present(zone) || zone === '.' || zone === '..'
    || revision === null || !Number.isSafeInteger(Number(revision)) || Number(revision) < 0
    || revision !== String(Number(revision)) || (automation !== null && !present(automation))) return null;
  return {endpoint: new URL(`api/v1/zones/${encodeURIComponent(zone)}/product-runs`, url),
    zoneRevision: Number(revision), automation};
}

export function catalogRuns(body, automation = null) {
  if (body?.source_status !== 'verified' || !Array.isArray(body.runs)) return [];
  const valid = body.runs.filter(validRun);
  const counts = new Map();
  const key = row => JSON.stringify(pin(row));
  for (const row of valid) counts.set(key(row), (counts.get(key(row)) || 0) + 1);
  return valid.filter(row => counts.get(key(row)) === 1 && (!automation || automation === row.automation_id));
}

export function resolutionRequest(context, row) {
  return {zone_revision: context.zoneRevision, automation_id: row.automation_id, selection: pin(row)};
}

export function verifiedReceipt(result, selected) {
  const view = result?.evidence_view;
  if (view?.status !== 'verified' || view.reason !== null || !present(result.answer) || !validRun(view.run)
    || !samePin(view.run, selected) || view.run.automation_id !== selected.automation_id
    || view.provenance?.source !== selected.source || view.provenance.revision !== selected.revision
    || typeof view.provenance.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(view.provenance.sha256)
    || !Array.isArray(view.evidence) || !view.evidence.length
    || !view.evidence.every(row => row && present(row.ref) && present(row.observed_at) && present(row.text))
    || new Set(view.evidence.map(row => row.ref)).size !== view.evidence.length) return null;
  return result;
}

const messages = {
  source_disabled: 'Die Laufquelle ist nicht für das Produkt freigegeben.',
  source_unavailable: 'Die Laufquelle ist derzeit nicht verfügbar.',
  source_invalid: 'Die Laufquelle konnte nicht verifiziert werden.',
  run_not_found: 'Der gewählte Lauf ist nicht belegt.',
  selection_stale: 'Die Auswahl ist nicht mehr gültig. Bitte Laufkatalog neu laden.',
  evidence_unavailable: 'Für den gewählten Lauf fehlt ein zitierbarer Beleg.',
};

function mount() {
  const context = contextFor(new URL(location.href));
  const load = document.querySelector('#load');
  const picker = document.querySelector('#run');
  const form = document.querySelector('#selection');
  const submit = document.querySelector('#explain');
  const live = document.querySelector('#result');
  let runs = [];
  let generation = 0;
  const node = (tag, text) => {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  };
  const clearCatalog = () => {
    // Restore a usable keyboard target before hiding a focused control.
    if (form.contains(document.activeElement)) load.focus();
    runs = [];
    form.hidden = true;
    submit.disabled = true;
    const placeholder = node('option', 'Bitte wählen');
    placeholder.value = '';
    picker.replaceChildren(placeholder);
  };
  const gap = text => live.replaceChildren(node('h2', 'Beleglücke'), node('p', text));
  const render = ({answer, evidence_view: view}) => {
    const info = node('dl', '');
    for (const [label, text] of [['Lauf-ID', view.run.run_id], ['Beobachtet am', view.run.observed_at],
      ['Quelle', view.provenance.source], ['Quellrevision', view.provenance.revision],
      ['SHA-256', view.provenance.sha256]]) {
      info.append(node('dt', label), node('dd', text));
    }
    const items = node('ul', '');
    for (const row of view.evidence) {
      const item = node('li', row.text);
      item.append(node('p', `Referenz: ${row.ref} · ${row.observed_at}`));
      items.append(item);
    }
    live.replaceChildren(node('h2', 'Laufbeleg'), node('p', answer), info, node('h3', 'Belegreferenzen'), items,
      node('p', 'Historische Regelrevision und stabile Trigger-Identität: in diesem Beleg nicht separat nachgewiesen.'));
  };
  if (!context) {
    load.disabled = true;
    gap('Zonenkontext fehlt oder ist ungültig. Bitte aus der Belegübersicht öffnen.');
    return;
  }
  const options = {cache: 'no-store', credentials: 'same-origin', mode: 'same-origin', redirect: 'error'};
  load.addEventListener('click', async () => {
    const request = ++generation;
    clearCatalog();
    live.textContent = 'Laufkatalog wird gelesen …';
    const url = new URL(context.endpoint);
    url.searchParams.set('zone_revision', String(context.zoneRevision));
    try {
      const response = await fetch(url, options);
      const body = await response.json();
      if (request !== generation) return;
      runs = response.ok ? catalogRuns(body, context.automation) : [];
      if (!runs.length) {
        gap(body.source_status === 'verified' && response.ok ? 'Für diese Auswahl sind keine Läufe belegt.'
          : messages[`source_${body.source_status}`] || 'Die Laufquelle konnte nicht gelesen werden.');
        return;
      }
      for (const [index, row] of runs.entries()) {
        const choice = node('option', `${row.observed_at} · ${row.automation_id} · ${row.run_id} · ${row.source} / ${row.revision}`);
        choice.value = String(index);
        picker.append(choice);
      }
      form.hidden = false;
      live.textContent = 'Bitte einen Lauf auswählen.';
      if (document.activeElement === load) picker.focus();
    } catch {
      if (request === generation) gap('Die Laufquelle konnte nicht gelesen werden.');
    }
  });
  picker.addEventListener('change', () => {
    generation++;
    live.replaceChildren();
    submit.disabled = picker.value === '';
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const selected = picker.value === '' ? null : runs[Number(picker.value)];
    if (!selected || submit.getAttribute('aria-disabled') === 'true') return;
    const request = ++generation;
    live.textContent = 'Laufbeleg wird gelesen …';
    const headers = {'Content-Type': 'application/json', 'X-PilotSuite-Read': '1'};
    submit.setAttribute('aria-disabled', 'true');
    try {
      const response = await fetch(`${context.endpoint.href}/resolve`, {...options, method: 'POST', headers,
        body: JSON.stringify(resolutionRequest(context, selected))});
      const body = await response.json();
      if (request !== generation) return;
      const receipt = response.ok && verifiedReceipt(body, selected);
      if (receipt) render(receipt);
      else {
        if (!response.ok) clearCatalog();
        gap(messages[body.evidence_view?.reason] || 'Für diese Auswahl liegt kein eindeutig referenzierter Laufbeleg vor.');
      }
    } catch {
      if (request === generation) {
        clearCatalog();
        gap('Der Laufbeleg konnte nicht gelesen werden.');
      }
    } finally {
      if (request === generation) submit.removeAttribute('aria-disabled');
    }
  });
  // A stale request cannot restore evidence after switching choices or refreshing the catalog.
  form.addEventListener('change', () => submit.removeAttribute('aria-disabled'));
  load.addEventListener('click', () => submit.removeAttribute('aria-disabled'));
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    generation++;
    clearCatalog();
    submit.removeAttribute('aria-disabled');
    live.replaceChildren();
  });
}

if (typeof document !== 'undefined') mount();
