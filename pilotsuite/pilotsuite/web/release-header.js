'use strict';
(() => {
  const byId = id => document.getElementById(id);
  const installed = byId('app-installed-version');
  const update = byId('app-update-status');
  const notice = byId('app-release-notice');
  const validVersion = value => typeof value === 'string' && /^[0-9A-Za-z.+_-]{1,80}$/.test(value);
  const labels = new Map([
    ['current', 'Laut Home Assistant aktuell'],
    ['installing', 'Installation läuft in Home Assistant'],
    ['skipped', 'Update in Home Assistant übersprungen'],
    ['version_mismatch', 'Versionsabgleich erforderlich'],
  ]);
  const unknown = 'Update nicht bestätigt';
  let dashboardOwnsUpdate = false;

  function renderUpdate(status, version) {
    const available = status?.state === 'available' && validVersion(status.latest_version)
      && status.latest_version !== version;
    update.toggleAttribute('data-available', available);
    update.textContent = available ? `Update verfügbar: ${status.latest_version}` : labels.get(status?.state) || unknown;
  }
  window.PilotSuiteRenderReleaseStatus = status => {
    dashboardOwnsUpdate = true;
    const version = status?.version;
    renderUpdate(validVersion(version) ? status.app_update : null, version);
  };

  function closeNotice() {
    const restoreFocus = notice.contains(document.activeElement);
    notice.close();
    byId('app-release-announcement').textContent = '';
    if (restoreFocus) installed.focus();
  }
  byId('app-release-close').addEventListener('click', closeNotice);
  notice.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeNotice();
    }
  });

  function showOnce(version, history) {
    if (document.body.hasAttribute('data-ps-operator-preview')) return;
    // HA can rotate the Ingress token: share the receipt across those URLs, not with standalone root.
    const scope = location.pathname.startsWith('/api/hassio_ingress/') ? 'ingress' : 'root';
    const key = `pilotsuite:whats-new:${scope}:${version}`;
    if (document.visibilityState === 'hidden') {
      document.addEventListener('visibilitychange', () => showOnce(version, history), { once: true });
      return;
    }
    let receipt;
    for (const storage of ['localStorage', 'sessionStorage']) {
      try {
        const candidate = window[storage];
        if (candidate.getItem(key) === 'shown') return;
        receipt ??= candidate;
      } catch { /* Storage can be restricted in embedded browsers. */ }
    }
    const current = Array.isArray(history) ? history.find(row => row?.version === version && row.running === true) : null;
    const lines = typeof current?.notes === 'string' ? current.notes.split(/\r?\n/) : [];
    const bullets = lines.filter(line => /^[-*]\s+\S/.test(line.trim()));
    const brief = (bullets.length ? bullets : lines.filter(line => line.trim() && !/^\s*#/.test(line)))
      .slice(0, 3).map(line => line.trim().replace(/^[-*]\s+/, '').replace(/`|\*\*/g, ''));
    byId('app-release-intro').textContent = brief.length ? `In Version ${version}:` : `Für Version ${version} sind keine Kurznotizen mitgeliefert.`;
    const notes = byId('app-release-notes');
    for (const line of brief) {
      const li = document.createElement('li');
      li.textContent = line.length > 180 ? `${line.slice(0, 179).trimEnd()}…` : line;
      notes.append(li);
    }
    notes.hidden = !brief.length;
    // Non-modal and no focus jump when an asynchronous response arrives.
    notice.setAttribute('open', '');
    byId('app-release-announcement').textContent = 'Was ist neu? Versionshinweise sind im App-Kopf geöffnet.';
    for (const storage of [receipt, null]) {
      try { (storage ?? window.sessionStorage).setItem(key, 'shown'); break; }
      catch { /* Showing a release is still useful if receipts are unavailable. */ }
    }
  }

  async function load() {
    try {
      const response = await fetch('api/v1/maintenance?view=release', {
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error('maintenance status unavailable');
      const status = await response.json();
      if (!validVersion(status?.version)) throw new Error('missing running version');
      installed.textContent = status.version;
      if (!dashboardOwnsUpdate) renderUpdate(status.update, status.version);
      showOnce(status.version, status.release_history);
    } catch { if (!dashboardOwnsUpdate) renderUpdate(null, installed.textContent); }
  }
  load();
})();
