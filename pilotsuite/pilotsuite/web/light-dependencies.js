/* Passive disclosure for the existing native zone. No requests or actions. */
(() => {
  'use strict';
  const gaps = {
    missing: 'Helfer oder Automation fehlt in der aktuellen HA-Registry.',
    ambiguous: 'Die Helferquelle ist in der aktuellen HA-Registry mehrdeutig.',
    mismatch: 'Die aktuelle Helferidentität stimmt nicht mit dem Regelbeleg überein.'
  };
  function render(row) {
    const note = row.light_dependencies;
    if (!note || (note.state !== 'confirmed' && !Object.hasOwn(gaps, note.state))) return null;
    const details = document.createElement('details');
    details.dataset.psLightDependencies = '';
    details.className = 'ps-habitus-object';
    function add(tag, text, cls) {
      const node = document.createElement(tag);
      node.textContent = text;
      if (cls) node.className = cls;
      details.append(node);
    }
    add('summary', 'Lux-Grenzwert · Was hängt an diesem Wert?');
    if (note.state !== 'confirmed') {
      add('p', `Unbekannt: ${gaps[note.state]} Wert, Verbraucher und Schutz werden nicht zugeordnet.`, 'ps-muted');
      return details;
    }
    const lx = note.threshold_lx;
    add('p', Number.isFinite(lx)
      ? `Konfigurierter Grenzwert: ${new Intl.NumberFormat('de-DE',{maximumFractionDigits:8}).format(lx)} lx · kein Messwert`
      : 'Konfigurierter Grenzwert derzeit nicht lesbar · kein Messwert');
    add('p', 'Direkt belegt für diese Zone: Die Lichtautomation nutzt den Grenzwert für die Unterschreitungsprüfung und die Startfreigabe.');
    add('p', `Regel: ${note.automation}`, 'ps-muted');
    add('p', 'Schutz im belegten Regelstand: Automatikfreigabe muss an sein, Pause muss aus sein. Kein aktueller Schutzstatus.');
    add('p', 'Gemeinsam genutzt: nicht nachgewiesen. Unbekannt: weitere Verbraucher und betroffene Zonen.');
    add('p', 'Quelle: geprüfter HA-Regelstand aus einem gespeicherten Lauf; aktuelle Regelrevision und Ausführung nicht geprüft. Nur lesend.', 'ps-muted');
    return details;
  }
  window.PilotSuiteLightDependencies = {render};
})();
