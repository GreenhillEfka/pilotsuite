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
      const headers = method === 'POST' ? {'Content-Type':'application/json','X-PilotSuite-Intent':'activity-learning-consent-v1'} : {};
      const response = await fetch(url, {method, headers, cache:'no-store', redirect:'error',
        signal:AbortSignal.timeout(16000), body:method === 'POST' ? JSON.stringify({activity_learning:true,context_learning:false}) : undefined});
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
    async function read({saved = false, focus} = {}) {
      details.hidden = true;
      details.replaceChildren();
      notice.textContent = 'Lernstatus wird gelesen …';
      try {
        const data = await request('GET');
        if (!component.isConnected) return;
        if (!matches(data) || !labels.has(data.collection_state) ||
            !['learning','context_learning','can_consent'].every(key => typeof data[key] === 'boolean')) throw new Error('Unconfirmed scope');
        details.append(heading,
          node('p', `Aktivitätslernen: ${labels.get(data.collection_state)}`),
          node('p', `Lichtkontext: ${data.context_learning ? 'bereits freigegeben' : 'nicht freigegeben'}`));
        if (data.can_consent && !data.learning && !data.context_learning) {
          const box = node('input');
          box.type = 'checkbox';
          box.autocomplete = 'off';
          const label = node('label');
          label.append(box, ' Ich willige ein, dass PilotSuite Aktivierungen der bestätigten Präsenzquelle dieser Zone bis zu 14 Tage für wiederkehrende Muster speichert. Kein Lichtkontext und keine Gerätefreigabe.');
          const save = button('Aktivitätslernen freigeben');
          save.disabled = true;
          box.addEventListener('change', () => { save.disabled = !box.checked; });
          save.addEventListener('click', () => { if (!busy && box.checked) void grant(save); });
          details.append(label, save);
        } else if (!data.learning) {
          details.append(node('p', 'Keine Freigabe über diesen Einstieg verfügbar. Die Zone muss aktiv sein und ihren Anker als einzige bestätigte Präsenzquelle verwenden.'));
        }
        notice.textContent = saved ? 'Aktivitätslernen freigegeben. Lichtkontext bleibt aus.' : '';
        details.hidden = false;
        if (focus?.()) heading.focus();
      } catch (error) {
        if (!component.isConnected) return;
        failure(error);
        if (saved) notice.prepend('Freigabe gespeichert. ');
      }
    }
    async function grant(save) {
      busy = true;
      const heldFocus = document.activeElement === save;
      // Remove the previous confirmation before the network call. No automatic retry.
      details.hidden = true;
      details.replaceChildren();
      notice.textContent = 'Freigabe wird gespeichert …';
      try {
        const data = await request('POST');
        if (!component.isConnected) return;
        const next = String(BigInt(scope.revision) + 1n);
        if (!matches(data, next) || data.learning !== true || data.context_learning !== false) throw new Error('Unconfirmed write');
        scope.revision = next;
        await read({saved:true, focus:() => heldFocus && document.activeElement === document.body});
      } catch (error) {
        if (!component.isConnected) return;
        failure(error);
        notice.prepend(error.status === 409 ? 'Keine neue Freigabe bestätigt. ' : 'Speicherergebnis unklar. Nicht erneut absenden. ');
        if (heldFocus && !open.hidden && document.activeElement === document.body) open.focus();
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
