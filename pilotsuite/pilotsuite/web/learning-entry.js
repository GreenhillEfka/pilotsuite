/* Narrow, opt-in activity learning entry. Loaded by the guarded Workspace page. */
(() => {
  'use strict';
  const labels = new Map([
    ['off', 'ausgeschaltet'], ['paused', 'pausiert'], ['disconnected', 'HA-Verbindung nicht bereit'],
    ['no_source', 'keine auswertbare Lernquelle'], ['collecting', 'sammelt Aktivierungen'],
  ]);
  const mounted = new WeakMap();
  const node = (tag, text = '') => Object.assign(document.createElement(tag), {textContent:text});
  function button(text) {
    const result = node('button', text);
    result.type = 'button';
    return result;
  }
  function mount(host, row, inventory) {
    if (mounted.has(host)) return;
    if (inventory?.source !== 'home_assistant_entity_registry:habitus_zone' || inventory.source_status !== 'current' ||
        row?.status !== 'bound' || row.reason !== 'saved_label_and_anchor_confirmed' ||
        typeof row.zone_id !== 'string' || !row.zone_id || typeof row.anchor_id !== 'string' ||
        !row.anchor_id.startsWith('binary_sensor.') || !Number.isSafeInteger(row.revision) || row.revision < 0 ||
        !Array.isArray(inventory.items) || inventory.items.filter(item => item === row).length !== 1 ||
        inventory.items.filter(item => item.anchor_id === row.anchor_id || item.zone_id === row.zone_id).length !== 1) return;

    const scope = {zone_id:row.zone_id, anchor_id:row.anchor_id, revision:String(row.revision)};
    const component = node('section');
    const open = button('Lernstatus öffnen');
    const notice = node('p');
    notice.setAttribute('role', 'status');
    notice.tabIndex = -1;
    const details = node('div');
    const heading = node('h4', 'Lernstatus');
    heading.tabIndex = -1;
    details.hidden = true;
    component.append(open, notice, details);
    host.append(component);
    mounted.set(host, component);
    let busy = false;
    async function request(method) {
      const query = new URLSearchParams({anchor_id:scope.anchor_id,revision:scope.revision});
      const url = `api/v1/zones/${encodeURIComponent(scope.zone_id)}/learning-entry?${query}`;
      const writing = method !== 'GET';
      const headers = writing ? {'Content-Type':'application/json', 'X-PilotSuite-Intent':
        method === 'PATCH' ? 'activity-learning-stop-v1' : 'activity-learning-consent-v1'} : {};
      const response = await fetch(url, {method, headers, cache:'no-store', redirect:'error',
        referrerPolicy:method === 'PATCH' ? 'same-origin' : undefined,
        signal:AbortSignal.timeout(16000), body:writing ? JSON.stringify({activity_learning:method === 'POST',context_learning:false}) : undefined});
      if (!response.ok) throw Object.assign(new Error('Status unavailable'), {status:response.status});
      return response.json();
    }
    function matches(data, revision = scope.revision) {
      return data.zone_id === scope.zone_id && data.anchor_id === scope.anchor_id && data.revision === revision;
    }
    function failure(error) {
      details.hidden = true;
      details.replaceChildren();
      if (error.status === 409) {
        open.hidden = true;
        notice.textContent = 'Zonenbindung oder Stand geändert. Habitus-Bestand neu lesen.';
      } else {
        notice.textContent = 'Lernstatus nicht verfügbar. Erneut öffnen oder Habitus-Bestand neu lesen.';
      }
    }
    async function read({saved, focus} = {}) {
      details.hidden = true;
      details.replaceChildren();
      notice.textContent = 'Lernstatus wird gelesen …';
      try {
        const data = await request('GET');
        if (!component.isConnected) return;
        if (!matches(data) || !labels.has(data.collection_state) ||
            !['learning','context_learning','can_consent','can_stop'].every(key => typeof data[key] === 'boolean') ||
            (saved === 'PATCH' && (data.learning || data.context_learning || data.collection_state !== 'off')))
          throw new Error('Unconfirmed scope');
        details.append(heading,
          node('p', `Aktivitätslernen: ${labels.get(data.collection_state)}`),
          node('p', `Lichtkontext: ${data.context_learning ? 'bereits freigegeben' : 'nicht freigegeben'}`));
        if (data.can_stop && (data.learning || data.context_learning)) {
          showStop();
        } else if (data.learning || data.context_learning) {
          details.append(node('p', 'Stopp hier nicht verfügbar: Für diese Zone fehlt eine bestätigte Stopp-Freigabe.'));
        } else if (saved !== 'PATCH' && data.can_consent && !data.learning && !data.context_learning) {
          const box = node('input');
          box.type = 'checkbox';
          box.autocomplete = 'off';
          const label = node('label');
          label.append(box, ' Ich willige ein, dass PilotSuite Aktivierungen der bestätigten Präsenzquelle dieser Zone bis zu 14 Tage für wiederkehrende Muster speichert. Kein Lichtkontext und keine Gerätefreigabe.');
          const save = button('Aktivitätslernen freigeben');
          save.disabled = true;
          box.addEventListener('change', () => { save.disabled = !box.checked; });
          save.addEventListener('click', () => { if (!busy && box.checked) void write(save, 'POST'); });
          details.append(label, save);
        } else if (!data.learning) {
          details.append(node('p', 'Keine Freigabe über diesen Einstieg verfügbar. Die Zone muss aktiv sein und ihren Anker als einzige bestätigte Präsenzquelle verwenden.'));
        }
        notice.textContent = saved === 'PATCH' ? 'Sammlung gestoppt. Vorhandene Belege bleiben bis zur regulären Aufbewahrungsgrenze erhalten.' :
          saved === 'POST' ? 'Aktivitätslernen freigegeben. Lichtkontext bleibt aus.' : '';
        details.hidden = false;
        if (focus?.()) heading.focus();
      } catch (error) {
        if (!component.isConnected) return;
        failure(error);
        if (saved) notice.prepend(saved === 'PATCH' ? 'Stopp gespeichert; Status nicht bestätigt. ' : 'Freigabe gespeichert. ');
        if (focus?.()) (open.hidden ? notice : open).focus();
      }
    }
    function showStop() {
      const start = button('Aktivitätslernen stoppen');
      const confirm = node('div');
      const cancel = button('Abbrechen');
      const save = button('Sammlung jetzt stoppen');
      confirm.hidden = true;
      const explanation = node('p', 'Aktivitätslernen und Lichtkontext werden für diese Zone ausgeschaltet. Stoppen ist kein Löschen: Gespeicherte Belege und Rückmeldungen bleiben bis zur regulären Aufbewahrungsgrenze erhalten.');
      confirm.append(explanation, cancel, save);
      start.addEventListener('click', () => {
        if (busy) return;
        start.hidden = true;
        confirm.hidden = false;
        explanation.tabIndex = -1;
        explanation.focus();
      });
      cancel.addEventListener('click', () => {
        confirm.hidden = true;
        start.hidden = false;
        start.focus();
      });
      save.addEventListener('click', () => { if (!busy) void write(save, 'PATCH'); });
      details.append(start, confirm);
    }
    async function write(save, method) {
      busy = true;
      const stopping = method === 'PATCH';
      const heldFocus = document.activeElement === save;
      // Remove the previous confirmation before the network call. No automatic retry.
      details.hidden = true;
      details.replaceChildren();
      notice.textContent = stopping ? 'Stopp wird gespeichert …' : 'Freigabe wird gespeichert …';
      try {
        const data = await request(method);
        if (!component.isConnected) return;
        const next = String(BigInt(scope.revision) + 1n);
        if (!matches(data, next) || data.learning !== !stopping || data.context_learning !== false) throw new Error('Unconfirmed write');
        scope.revision = next;
        await read({saved:method, focus:() => heldFocus && document.activeElement === document.body});
      } catch (error) {
        if (!component.isConnected) return;
        failure(error);
        notice.prepend(error.status === 409 ? (stopping ? 'Stopp nicht bestätigt. ' : 'Keine neue Freigabe bestätigt. ') : 'Speicherergebnis unklar. Nicht erneut absenden. ');
        if (heldFocus && document.activeElement === document.body) (open.hidden ? notice : open).focus();
      } finally { busy = false; }
    }
    open.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      try { await read({focus:() => document.activeElement === open}); }
      finally { busy = false; }
    });
  }
  window.PilotSuiteLearningEntry = Object.freeze({mount});
})();
