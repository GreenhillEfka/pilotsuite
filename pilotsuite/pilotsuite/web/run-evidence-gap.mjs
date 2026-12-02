// Shared negative presentation for the existing local run API. No transport or admission.
const COPY = new Map([
  ['source_disabled', 'Keine freigegebene Laufquelle verbunden.'],
  ['source_unavailable', 'Die Laufquelle ist derzeit nicht verfügbar.'],
  ['source_invalid', 'Die Laufquelle konnte nicht verifiziert werden.'],
  ['no_eligible_runs', 'Für diese Auswahl sind keine Läufe belegt.'],
  ['selection_stale', 'Die Auswahl ist nicht mehr gültig. Bitte neu aus der Habituszone öffnen.'],
  ['run_not_found', 'Der gewählte Lauf ist nicht belegt.'],
  ['evidence_unavailable', 'Für den gewählten Lauf fehlt ein zitierbarer Beleg.'],
  ['access_unconfirmed', 'Zugriff nicht bestätigt. Bitte PilotSuite über Home Assistant öffnen.'],
  ['transport_unavailable', 'Der Laufbeleg konnte nicht gelesen werden.'],
  ['unverified_response', 'Für diese Auswahl liegt kein eindeutig bestätigter Laufbeleg vor.'],
]);

const RESOLVE_STATUS = new Map([
  ['source_disabled', 503], ['source_unavailable', 503], ['source_invalid', 503],
  ['selection_stale', 409], ['run_not_found', 404], ['evidence_unavailable', 200],
]);

function gapCode(phase, status, body, noEligibleRuns) {
  if (status === null) return 'transport_unavailable';
  if (status === 401 || status === 403) return 'access_unconfirmed';
  if (phase === 'catalog') {
    if (status === 409) return 'selection_stale';
    if (status === 200 && body?.source_status === 'disabled') return 'source_disabled';
    if (status === 503 && body?.source_status === 'unavailable') return 'source_unavailable';
    if (status === 503 && body?.source_status === 'invalid') return 'source_invalid';
    if (status === 200 && body?.source_status === 'verified' && Array.isArray(body.runs)
      && (body.runs.length === 0 || noEligibleRuns === true)) return 'no_eligible_runs';
  }
  if (phase === 'resolve') {
    const view = body?.evidence_view;
    if (view?.status === 'gap' && RESOLVE_STATUS.has(view.reason) && RESOLVE_STATUS.get(view.reason) === status) {
      return view.reason;
    }
  }
  return 'unverified_response';
}

// Call only on a negative branch after the consumer's existing checks (including eligibility).
// No input can authorize a run, and the known 503 reason does not name its internal cause.
export function describeRunGap(phase, status, body, {noEligibleRuns = false} = {}) {
  const code = gapCode(phase, status, body, noEligibleRuns);
  return {
    code,
    title: 'Beleglücke',
    message: COPY.get(code),
    limit: 'Kein Laufbeleg verfügbar. Befehl und Gerätewirkung sind damit nicht nachgewiesen.',
  };
}

// The caller owns request generations, visibility and the live-region wrapper.
export function renderRunGap(container, phase, status, body, options) {
  const {title, message, limit} = describeRunGap(phase, status, body, options);
  const make = (tag, text) => {
    const node = container.ownerDocument.createElement(tag);
    node.textContent = text;
    return node;
  };
  container.replaceChildren(make('h2', title), make('p', message), make('p', limit));
}
