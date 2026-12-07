(() => {
  const start = document.querySelector('#catalog-start');
  const previous = document.querySelector('#catalog-previous');
  const next = document.querySelector('#catalog-next');
  const status = document.querySelector('[role=status]');
  const list = document.querySelector('ol');
  const startLabel = start.textContent;
  const readyStatus = status.textContent;
  const visitedCursors = []; // Only request cursors, including null for the first section.
  let nextCursor = null;
  let pending = null;

  function hideControl(control, focusTarget) {
    if (document.activeElement === control) focusTarget?.focus();
    control.hidden = true;
  }

  function resetTraversal(focusTarget = status) {
    visitedCursors.length = 0;
    nextCursor = null;
    hideControl(next, focusTarget);
    hideControl(previous, focusTarget);
  }

  function row({ reference: ref, original_bytes_hex: hex, revision_text: revision, locator_text: passage }) {
    const item = document.createElement('li');
    const details = document.createElement('details');
    const title = document.createElement('summary');
    const provenance = document.createElement('p');
    const original = document.createElement('pre');
    const type = typeof ref.revision === 'string' ? ' (benannt)' : '';
    if (typeof passage !== 'string' || typeof revision !== 'string') throw new Error('invalid source label');
    title.textContent = `${ref.locator.document_id} · Revision ${revision}${type} · Fundstelle: ${passage}`;
    provenance.textContent = `Quelle: PilotSuite · Dokument: ${ref.locator.document_id} · Passage: ${passage} · ` +
      `Herkunft: ${ref.provenance.kind} / ${ref.provenance.instance_id} / ${ref.provenance.reader} · ` +
      `SHA-256: ${ref.hash.digest}`;
    details.append(title, provenance);
    try {
      const bytes = Uint8Array.from(hex.match(/../g), part => parseInt(part, 16));
      // Keep U+FEFF in the decoded text so it round-trips to the verified bytes.
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      original.textContent = text;
      if (/^[\p{White_Space}\p{Variation_Selector}\u00AD\u034F\u061C\u180E\u200B\u200C\u200D\u200E\u200F\u202A-\u202E\u2060\u2061-\u2064\u2066-\u2069\uFEFF\u{E0020}-\u{E007F}]*$/u.test(text)) {
        const notice = document.createElement('p');
        if (/[\u200D\uFE0F]/u.test(text)) {
          notice.textContent = 'Das Original enthält keinen sichtbaren Text. Es enthält Emoji-Steuerzeichen ohne sichtbares Basiszeichen.';
        } else if (/[\u202A-\u202E\u2066-\u2069]/u.test(text)) {
          notice.textContent = 'Das Original enthält keinen sichtbaren Text. Es enthält unsichtbare Steuerzeichen für die Leserichtung von Textabschnitten.';
        } else if (/[\u061C\u200E\u200F]/u.test(text)) {
          notice.textContent = 'Das Original enthält keinen sichtbaren Text. Es enthält unsichtbare Marken für die Textrichtung.';
        } else if (/\u200C/u.test(text)) {
          notice.textContent = 'Das Original enthält keinen sichtbaren Text. Es enthält ein unsichtbares Zeichen, das die Verbindung benachbarter Schriftzeichen verhindert.';
        } else if (/\u00AD/u.test(text)) {
          notice.textContent = 'Das Original enthält keinen sichtbaren Text. Es enthält bedingte Trennstriche. Sie werden normalerweise erst bei einem Zeilenumbruch sichtbar.';
        } else if (/\p{Variation_Selector}/u.test(text)) {
          notice.textContent = 'Das Original enthält keinen sichtbaren Text. Es enthält Schrift-Variantenselektoren ohne sichtbares Grundzeichen. Für sich allein zeigen sie keine Schriftvariante an.';
        } else if (/[\u2061-\u2064]/u.test(text)) {
          notice.textContent = 'Das Original enthält keinen sichtbaren Text. Es enthält unsichtbare mathematische Operatoren.';
        } else if (/[\u034F\u180E]/u.test(text)) {
          notice.textContent = 'Das Original enthält keinen sichtbaren Text. Es enthält Schriftformungszeichen ohne sichtbares Grundzeichen.';
        } else if (/[\u{E0020}-\u{E007F}]/u.test(text)) {
          notice.textContent = 'Das Original enthält keinen sichtbaren Text. Es enthält Emoji-Tag-Zeichen ohne sichtbares Basiszeichen.';
        } else {
          notice.textContent = /[\u200B\u2060]/u.test(text)
            ? 'Das Original enthält keinen sichtbaren Text. Es enthält unsichtbare Formatzeichen, eventuell zusammen mit Leerraum oder UTF-8-Markierungen.'
            : 'Das Original enthält keinen sichtbaren Text (nur Leerraum oder UTF-8-Markierungen).';
        }
        details.append(notice);
      }
    } catch {
      original.textContent = 'Das Original ist kein UTF-8-Text. Die Herkunft bleibt nachprüfbar.';
    }
    details.append(original);
    item.append(details);
    return item;
  }

  async function read(after, trigger, backwards = false) {
    if (pending) return;
    const focusSource = trigger !== null && document.activeElement === trigger;
    const controller = new AbortController();
    const request = { controller, timeout: setTimeout(() => controller.abort(), 9500) };
    pending = request;
    start.setAttribute('aria-disabled', 'true');
    previous.setAttribute('aria-disabled', 'true');
    next.setAttribute('aria-disabled', 'true');
    list.replaceChildren();
    status.textContent = 'Veröffentlichte PilotSuite-Quellen werden geprüft …';
    const query = after === null ? '' : `?after=${after}`;
    try {
      const response = await fetch('atlas/catalog' + query, {
        cache: 'no-store', credentials: 'same-origin', redirect: 'error',
        signal: controller.signal,
      });
      const data = await response.json();
      if (pending !== request) return; // A hidden page no longer owns this read.
      if (controller.signal.aborted) throw new Error('read timed out');
      if (!response.ok) {
        if (data.error === 'publication_not_configured') {
          start.textContent = startLabel;
          status.textContent = 'Kein Atlas-Leseanschluss eingerichtet. PilotSuite bleibt lokal nutzbar.';
          resetTraversal();
          return;
        }
        if (after !== null && response.status === 400 && data.error === 'invalid_catalog_cursor') {
          status.textContent = 'Dieser Abschnitt kann nicht mehr fortgesetzt werden. ' +
            'Beim erneuten Lesen beginnt die Prüfung beim ersten Abschnitt.';
          start.textContent = 'PilotSuite-Quellen erneut lesen';
          resetTraversal(start);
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
      if (backwards) visitedCursors.pop();
      else visitedCursors.push(after);
      nextCursor = data.next_after;
      const count = data.records.length;
      const summary = count ? `Abschnitt ${visitedCursors.length}: ${count === 1 ? '1 geprüfte Quelle' : `${count} geprüfte Quellen`}.` :
        'Keine veröffentlichten Quellen im freigegebenen Bestand.';
      status.textContent = summary + (nextCursor === null ? ' Katalogende erreicht.' : ' Weitere Quellen verfügbar.');
      // Move before hiding a focused continuation button on the last section.
      if (focusSource && document.activeElement === trigger) document.querySelector('ol summary')?.focus();
      if (nextCursor === null) hideControl(next, status);
      else next.hidden = false;
      if (visitedCursors.length > 1) previous.hidden = false;
      else hideControl(previous, next.hidden ? status : next);
    } catch {
      if (pending === request) {
        list.replaceChildren();
        status.textContent = 'PilotSuite-Publikation derzeit nicht verfügbar. Keine Teil- oder Altdaten. ' +
          'Beim erneuten Lesen beginnt die Prüfung beim ersten Abschnitt.';
        start.textContent = 'PilotSuite-Quellen erneut lesen';
        resetTraversal(start);
      }
    } finally {
      clearTimeout(request.timeout);
      if (pending === request) unlockRead();
    }
  }

  function unlockRead() {
    pending = null;
    start.removeAttribute('aria-disabled');
    previous.removeAttribute('aria-disabled');
    next.removeAttribute('aria-disabled');
  }

  start.addEventListener('click', () => {
    if (pending) return;
    resetTraversal();
    void read(null, start);
  });
  previous.addEventListener('click', () => {
    if (visitedCursors.length > 1) void read(visitedCursors.at(-2), previous, true);
  });
  next.addEventListener('click', () => { if (nextCursor !== null) void read(nextCursor, next); });
  window.addEventListener('pagehide', () => {
    if (pending) {
      clearTimeout(pending.timeout);
      pending.controller.abort();
    }
    unlockRead();
    resetTraversal(null);
    list.replaceChildren();
    start.textContent = startLabel;
    status.textContent = readyStatus;
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) start.focus();
  });
})();
