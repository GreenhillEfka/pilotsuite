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
  const unknown = 'HA-Store: Stand nicht bekannt';
  const directStockMain = document.body.dataset?.psOperatorPreview !== 'true' && /^\/api\/hassio_ingress\/[A-Za-z0-9_-]+\/$/.test(location.pathname) && !!document.querySelector('.topbar a[href="belege"]');
  let dashboardOwnsUpdate = false;

  // The canonical runtime cannot attest its own Supervisor Store identity.
  // Show the existing separate HA Store report as such, never as the running
  // App's verified update or an installation offer authorized for this App.
  function storeReport(status, version) {
    if (status?.source !== 'home_assistant_apps' || status.state !== 'unknown'
      || status.install_mode !== 'native_home_assistant_confirmation' || status.install_available !== false
      || !validVersion(version) || status.installed_version !== version || status.latest_version !== null) return null;
    const row = status.store_entry;
    if (row?.source !== 'ha_update_entity' || typeof row.entity_id !== 'string' || !/^update\.[a-z0-9_]{1,128}$/.test(row.entity_id ?? '')
      || !validVersion(row.installed_version) || !validVersion(row.latest_version)) return null;
    const equal = row.installed_version === row.latest_version;
    if (!(row.state === 'current' && equal || ['available', 'skipped'].includes(row.state) && !equal
      || row.state === 'installing')) return null;
    if (row.installed_version !== version) return 'HA-Store: installiert ' + row.installed_version + ' · Abgleich nötig';
    if (row.state === 'current') return 'HA-Store: ' + row.installed_version + ' aktuell gemeldet';
    if (row.state === 'available') return (window.PilotSuiteWorkspaceModel?.releaseVersionNewer?.(row.installed_version,row.latest_version)===true?'HA-Store meldet Angebot: ':'HA-Store meldet abweichendes Angebot: ') + row.latest_version;
    if (row.state === 'skipped') return 'HA-Store meldet übersprungenes Angebot: ' + row.latest_version;
    return 'HA-Store meldet laufende Installation';
  }

  function renderUpdate(status, version) {
    if (status?.source === 'home_assistant_apps') {
      update.toggleAttribute('data-available', false);
      update.textContent = storeReport(status, version) || unknown;
      return;
    }
    const different = status?.state === 'available' && validVersion(status.latest_version) && status.latest_version !== version;
    const available = different && window.PilotSuiteWorkspaceModel?.releaseVersionNewer?.(version,status.latest_version)===true;
    update.toggleAttribute('data-available', available);
    update.textContent = available ? `Update verfügbar: ${status.latest_version}` : different ? `HA-Store meldet abweichendes Angebot: ${status.latest_version}` : labels.get(status?.state) || unknown;
  }
  window.PilotSuiteRenderReleaseStatus = status => {
    // A cached App service report is not evidence from this stock actor.
    if (directStockMain) return;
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
    if (directStockMain) {
      renderUpdate(null, installed.textContent);
      try {
        const local = JSON.parse(byId('app-release-package')?.textContent ?? 'null');
        if (local && Object.keys(local).sort().join(',') === 'release_history,version' && validVersion(local.version) &&
            local.version === installed.textContent && Array.isArray(local.release_history) && local.release_history.length <= 3)
          showOnce(local.version, local.release_history);
      } catch { /* The served version remains known; no guessed notes or Store state. */ }
      return;
    }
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
