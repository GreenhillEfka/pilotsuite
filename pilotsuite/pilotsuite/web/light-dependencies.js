/* Passive disclosure for the existing native zone. No requests or actions. */
(() => {
  'use strict';
  const gaps = {
    missing: 'Helfer oder Automation fehlt in der aktuellen HA-Registry.',
    ambiguous: 'Die Helferquelle ist in der aktuellen HA-Registry mehrdeutig.',
    mismatch: 'Die aktuelle Helferidentität stimmt nicht mit dem Regelbeleg überein.'
  };
  const states = {
    unproven: 'Kein eindeutig belegter Helligkeits-Parameter in den lesbaren Regeln.',
    ambiguous_zone: 'Native Zonenzuordnung nicht eindeutig bestätigt.',
    unavailable: 'HA-Quelle nicht verfügbar.',
    limit: 'Quellenlimit erreicht; Ergebnis nicht vollständig.',
    missing_identity: 'Native Helper-Identität fehlt oder ist deaktiviert.',
    ambiguous_helper: 'Native Helper-Identität ist mehrdeutig.',
    identity_changed: 'Helper-Identität hat sich seit dem Regelbeleg geändert.',
    unit_unconfirmed: 'Die native Einheit stimmt nicht mit der Verwendung überein.',
    unknown_value: 'Home Assistant meldet keinen auswertbaren Wert.',
    revision_changed: 'Regelstand geändert; diese Bindung ist neu zu belegen.'
  };
  function configuration(project) {
    const section = document.createElement('details');
    section.className = 'ps-habitus-object';
    section.dataset.psLightConfiguration = '';
    const add = (tag, text, into = section) => {
      const el = document.createElement(tag); el.textContent = text; into.append(el); return el;
    };
    add('summary', 'Konfiguration · Helligkeit und Präsenz');
    add('p', 'Keine Bearbeitung in PilotSuite · Quelle: Home Assistant. Grenzwerte und Sollhelligkeit sind keine Messwerte.');
    if (states[project.state]) add('p', states[project.state]);
    if (!project.entries.length) {
      add('p', 'Kein Konfigurationsweg für diese Zuordnung belegt.');
    }
    if (project.entries.length) {
      const list = add('ul', '');
      for (const entry of project.entries) {
        const row = add('li', '', list);
        const label = entry.unit === 'lx' ? 'Lux-Grenzwert' : entry.unit === '%' ? 'Sollhelligkeit' : 'Helligkeitswert';
        const value = entry.state === 'current' || entry.state === 'fixed'
          ? `${entry.value} ${entry.unit}${entry.state === 'fixed' ? ' · Festwert in der Regel' : ' · HA-Helper'}`
          : states[entry.state];
        add('strong', `${label}: ${value}`, row);
        add('p', `${entry.automation} · ${entry.branch}${entry.helper ? ' · '+entry.helper : ''}`, row);
        if (entry.state === 'current') {
          add('p', `Home Assistant → Entitätendetails (Mehr Informationen): ${entry.helper}. Bearbeitung nur mit HA-Berechtigung.`, row);
        } else if (entry.state === 'fixed') {
          add('p', `Home Assistant → Automationen: ${entry.automation}. Der Wert steht in der Regelkonfiguration, nicht in einem Helfer.`, row);
        } else {
          add('p', 'Kein Konfigurationsweg für diese Zuordnung belegt.', row);
        }
        if (entry.source === 'reviewed_blueprint_input') add('p', 'Blueprint-Eingabe im aktuellen Regelstand; Zuordnung und Bedeutung aus geprüftem Regelbeleg.', row);
        if (entry.scope === 'shared') add('p', `Gemeinsam verwendet: ${entry.affected_zones.join(', ')}`, row);
        else if (entry.scope) add('p', 'Weitere Verbraucher nicht vollständig belegt.', row);
      }
    }
    for (const rule of project.rules) {
      if (rule.activation === 'off') add('p', `${rule.automation}: in HA ausgeschaltet. Diese Anzeige ist kein Laufbeleg.`);
      if (states[rule.state]) add('p', `${rule.automation}: ${states[rule.state]}`);
    }
    const presence = add('section', '');
    add('h4', 'Präsenz und Nachlauf', presence);
    add('p', 'Nachlaufwert: Nicht verfügbar. Für diese Zone ist keine eindeutig zugeordnete HA-Automation mit belegtem Parameter nachgewiesen.', presence);
    add('p', 'In Home Assistant sind Basis- und Maximalnachlauf, wo vorhanden, Einstellungen der Präsenzlogik. Die Restzeit eines laufenden Timers ist kein konfigurierter Nachlaufwert.', presence);
    return section;
  }
  function render(row) {
    const note = row.light_dependencies;
    const project = row.light_configuration;
    if (project) {
      const section = configuration(project);
      if (note) {
        const previous = render({light_dependencies: note});
        if (previous) {
          const blocks = document.createDocumentFragment();
          blocks.append(section, previous);
          return blocks;
        }
      }
      return section;
    }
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
