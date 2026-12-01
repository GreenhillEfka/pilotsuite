(() => {
  const start = document.querySelector('#catalog-start');
  const next = document.querySelector('#catalog-next');
  const status = document.querySelector('[role=status]');
  const list = document.querySelector('ol');
  const startLabel = start.textContent;
  let cursor = null;
  let pending = null;

  function finishTraversal(focusTarget = status) {
    cursor = null;
    if (document.activeElement === next) focusTarget.focus();
    next.hidden = true;
  }

  function row({ reference: ref, original_bytes_hex: hex, revision_text: revision, locator_text: passage }) {
    const item = document.createElement('li');
    const details = document.createElement('details');
    const title = document.createElement('summary');
    const provenance = document.createElement('p');
    const original = document.createElement('pre');
    const type = typeof ref.revision === 'string' ? ' (benannt)' : '';
    if (typeof passage !== 'string' || typeof revision !== 'string') throw new Error('invalid source label');
    title.textContent = `${ref.source_id} · Revision ${revision}${type}`;
    provenance.textContent = `Quelle: PilotSuite · Dokument: ${ref.locator.document_id} · Passage: ${passage} · ` +
      `Herkunft: ${ref.provenance.kind} / ${ref.provenance.instance_id} / ${ref.provenance.reader} · ` +
      `SHA-256: ${ref.hash.digest}`;
    try {
      const bytes = Uint8Array.from(hex.match(/../g), part => parseInt(part, 16));
      original.textContent = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      original.textContent = 'Das Original ist kein UTF-8-Text. Die Herkunft bleibt nachprüfbar.';
    }
    details.append(title, provenance, original);
    item.append(details);
    return item;
  }

  async function read(after) {
    if (pending) return;
    const controller = new AbortController();
    pending = controller;
    start.setAttribute('aria-disabled', 'true');
    next.setAttribute('aria-disabled', 'true');
    list.replaceChildren();
    status.textContent = 'Veröffentlichte PilotSuite-Quellen werden geprüft …';
    const query = after === null ? '' : `?after=${after}`;
    try {
      const response = await fetch('atlas/catalog' + query, {
        cache: 'no-store', credentials: 'same-origin', redirect: 'error',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(9500)]),
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if (data.error === 'publication_not_configured') {
          start.textContent = startLabel;
          status.textContent = 'Kein Atlas-Leseanschluss eingerichtet. PilotSuite bleibt lokal nutzbar.';
          finishTraversal();
          return;
        }
        throw new Error('publication unavailable');
      }
      if (data.source !== 'pilotsuite' || !Array.isArray(data.records) ||
          (data.next_after !== null && (typeof data.next_after !== 'string' ||
           !/^[1-9][0-9]{0,18}$/.test(data.next_after)))) throw new Error('invalid catalog');
      const rows = document.createDocumentFragment();
      for (const record of data.records) rows.append(row(record));
      list.replaceChildren(rows);
      start.textContent = startLabel;
      cursor = data.next_after;
      const summary = data.records.length ? `${data.records.length} geprüfte Quellen in diesem Abschnitt.` :
        'Keine veröffentlichten Quellen im freigegebenen Bestand.';
      status.textContent = summary + (cursor === null ? ' Katalogende erreicht.' : ' Weitere Quellen verfügbar.');
      if (cursor === null) finishTraversal();
      else next.hidden = false;
    } catch {
      if (!controller.signal.aborted) {
        list.replaceChildren();
        status.textContent = 'PilotSuite-Publikation derzeit nicht verfügbar. Keine Teil- oder Altdaten. ' +
          'Beim erneuten Lesen beginnt die Prüfung beim ersten Abschnitt.';
        start.textContent = 'PilotSuite-Quellen erneut lesen';
        finishTraversal(start);
      }
    } finally {
      pending = null;
      start.removeAttribute('aria-disabled');
      next.removeAttribute('aria-disabled');
    }
  }

  start.addEventListener('click', () => {
    if (pending) return;
    finishTraversal();
    void read(null);
  });
  next.addEventListener('click', () => { if (cursor !== null) void read(cursor); });
  window.addEventListener('pagehide', () => {
    pending?.abort();
    finishTraversal();
    list.replaceChildren();
    start.textContent = startLabel;
    status.textContent = '';
  });
})();
