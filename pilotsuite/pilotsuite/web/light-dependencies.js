/* Native zone disclosure and in-memory preview. No requests or actions. */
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
  function addLuxPreview(entry, limits, row, section, add) {
    add('p', `Wertebereich: ${limits.min}–${limits.max} lx · Schritt ${limits.step} lx`, row);
    const start = add('button', 'Lux-Vorschau öffnen', row);
    start.type = 'button';
    start.addEventListener('click', () => {
      if (start.hidden || !section.isConnected) return;
      section.dispatchEvent(new Event('ps-lux-draft-open'));
      start.hidden = true;
      const draft = add('div', '', row);
      const label = add('label', 'Vorgeschlagener Grenzwert (lx)', draft);
      const input = add('input', '', label);
      input.type = 'number'; input.required = true;
      input.min = String(limits.min); input.max = String(limits.max); input.step = String(limits.step);
      input.value = entry.value;
      const status = add('p', '', draft);
      status.setAttribute('role', 'status');
      const editable = add('div', '', draft);
      const compare = add('button', 'Alt und Neu vergleichen', editable); compare.type = 'button';
      const preview = add('div', '', draft); preview.hidden = true;
      const comparison = add('p', '', preview);
      add('p', 'Nur Vorschau. Nichts wird gespeichert oder an Home Assistant gesendet.', preview);
      const back = add('button', 'Zurück zum Entwurf', preview); back.type = 'button';
      const cancel = add('button', 'Abbrechen', draft); cancel.type = 'button';
      const zone = section.closest('.ps-habitus-branch');
      const close = (focus) => {
        section.removeEventListener('toggle', closed);
        zone?.removeEventListener('toggle', closed);
        section.removeEventListener('ps-minutes-open', switchToMinutes);
        draft.remove(); start.hidden = false;
        section.dispatchEvent(new Event('ps-lux-draft-close'));
        if (focus) start.focus();
      };
      const switchToMinutes = () => close(false);
      section.addEventListener('ps-minutes-open', switchToMinutes);
      const closed = event => { if (!event.currentTarget.open) close(false); };
      section.addEventListener('toggle', closed); zone?.addEventListener('toggle', closed);
      compare.addEventListener('click', () => {
        if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) {
          status.textContent = 'Wert innerhalb des nativen Bereichs und in der angegebenen Schrittweite eingeben.';
          input.focus(); return;
        }
        status.textContent = '';
        comparison.textContent = `Aktuell: ${entry.value} lx → Vorschlag: ${input.value} lx`;
        input.readOnly = true; editable.hidden = true; preview.hidden = false; back.focus();
      });
      back.addEventListener('click', () => {
        preview.hidden = true; comparison.textContent = '';
        input.readOnly = false; editable.hidden = false; input.focus();
      });
      cancel.addEventListener('click', () => close(true));
      input.focus();
    });
  }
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
        if (entry.unit === 'lx') {
          if (project.afterrun?.shared_minutes && project.afterrun.separation?.automation === entry.automation) {
            add('p', 'Beim Wechsel der Vorschau wird der offene Entwurf verworfen.', row);
          } else if (entry.effect_unconfirmed && entry.state === 'current') {
            add('p', 'Lichtziel nicht bestätigt. Die Vorschau zeigt nur den Grenzwert, keine Schaltfreigabe.', row);
          }
          const limits = entry.range;
          const rule = project.rules.find(item => item.automation === entry.automation);
          if (project.state === 'branches_found' && entry.state === 'current' && entry.helper && limits?.unit === 'lx'
              && typeof limits.revision === 'string' && rule?.state === 'branches_found' && limits.revision === rule.revision
              && typeof limits.binding === 'string' && /^[a-f0-9]{64}$/.test(limits.binding)
              && [limits.min,limits.max,limits.step].every(Number.isFinite)
              && limits.min < limits.max && limits.step > 0) {
            addLuxPreview(entry, limits, row, section, add);
          } else {
            const reason = entry.blueprint_blocked ? 'Der aktuelle Blueprint-Beleg für diesen Grenzwert fehlt. Bitte die Quelle prüfen und erneut lesen.' :
              entry.state === 'current' ? 'Nativer Wertebereich nicht belegt (Minimum, Maximum und Schrittweite fehlen oder sind nicht bestätigt).' :
              entry.state === 'fixed' ? 'Festwert in der Regel; kein bearbeitbarer Helfer.' :
              entry.state === 'unproven' ? 'Dynamische oder nicht eindeutig belegte Quelle.' :
              states[entry.state] || 'Native Bindung nicht belegt.';
            add('p', `Vorschau gesperrt: ${reason} In PilotSuite wurde nichts geändert.`, row);
          }
        }
        if (entry.state === 'current') {
          add('p', `Home Assistant → Entitätendetails (Mehr Informationen): ${entry.helper}. Bearbeitung nur mit HA-Berechtigung.`, row);
        } else if (entry.state === 'fixed') {
          add('p', `Home Assistant → Automationen: ${entry.automation}. Der Wert steht in der Regelkonfiguration, nicht in einem Helfer.`, row);
        } else {
          add('p', 'Kein Konfigurationsweg für diese Zuordnung belegt.', row);
        }
        if (entry.source === 'reviewed_blueprint_input' && !entry.blueprint_blocked) add('p', 'Blueprint-Eingabe im aktuellen Regelstand; Zuordnung und Bedeutung aus geprüftem Regelbeleg.', row);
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
    const timer = project.afterrun;
    const setting = timer?.setting;
    const common = timer?.shared_minutes;
    if (common && !setting && validCommon(project, common)) {
      add('strong', `Gemeinsamer Minutenwert: ${common.value} min`, presence);
      add('p', `Minutenhelfer: ${common.helper} · Bereich: ${common.min}–${common.max} min · Schritt: ${common.step} min`, presence);
      add('p', 'Die Dauer ist variabel. Die Regel verarbeitet den Minutenwert und Impulse in einer Zwischenberechnung für Sekunden. Die tatsächliche Laufdauer ist nicht bekannt.', presence);
      const origin = add('p', `HA-Regel ${common.automation} · Revision ${common.revision.slice(0,12)}`, presence);
      origin.title = common.revision;
      add('p', `Verwendungen für ${timer.timer}:`, presence);
      const paths = add('ul', '', presence);
      for (const path of common.uses) add('li', `${path.includes('.choose[') ? 'In der Auswahl' : 'Außerhalb der Auswahl'}: ${path}`, paths);
      add('li', `Zweig ohne Timerstart: ${common.without_start}`, paths);
      addAfterrunPreview(project, section, presence, add);
    } else if (!common && setting && validAfterrunSource(project, setting) && Number.isSafeInteger(setting.value) && setting.value >= 0 && ['min', 's', 'h'].includes(setting.unit)
        && setting.automation && setting.branch && timer.timer) {
      add('strong', `Konfigurierter Nachlauf: ${setting.value} ${setting.unit}`, presence);
      if (setting.helper) {
        add('p', `Stufe: ${setting.stage} · Auswahl beim Abruf: ${setting.selector}`, presence);
        add('p', `Minutenhelfer: ${setting.helper} · Bereich: ${setting.min}–${setting.max} min · Schritt: ${setting.step} min`, presence);
        add('p', `HA-Regel ${setting.automation} · Zweig ${setting.branch} · Ziel ${timer.timer}`, presence);
      } else add('p', `Festwert in der HA-Regel ${setting.automation} · Zweig ${setting.branch} · Ziel ${timer.timer}`, presence);
      add('p', 'Regelvorgabe, kein Nachweis der tatsächlichen Laufdauer.', presence);
      addAfterrunPreview(project, section, presence, add);
    } else {
      const reason = project.blueprint_blocked || timer?.blocked;
      const reasons = {
        light_effect_unknown: 'Der Einfluss der weiteren Regel auf den Timer ist nicht ausgeschlossen.',
        common_unknown: 'Der gemeinsame Minutenhelfer oder seine Verwendung ist nicht eindeutig belegt.',
        stage_unknown: 'Stufe oder Minutenhelfer nicht eindeutig belegt. Auswahl, Einheit und Schrittweite in HA prüfen.',
        source_changed: 'Blueprint-Inhalt geändert. Der bisherige Nachweis gilt nicht mehr.',
        inputs_changed: 'Blueprint-Eingaben oder Standardwerte haben sich geändert.',
        expansion_changed: 'Die aufgelöste Blueprint-Regel stimmt nicht mehr mit dem geprüften Stand überein.',
        reader_missing: 'Die Blueprint-Quelle kann derzeit nicht frisch geprüft werden.',
        instance_changed: 'Die gespeicherte Blueprint-Regel stimmt nicht mit dem Nachweis überein.',
        competing_rules: 'Mehrere Regeln kommen für diesen Timer infrage.',
        effect_unknown: 'Der Einfluss des Blueprints auf den Timer ist nicht eindeutig ausgeschlossen.'
      };
      add('p', reasons[reason] ? `Nachlaufwert: Nicht verfügbar. ${reasons[reason]}` :
        'Nachlaufwert: Nicht verfügbar. Für diese Zone ist keine eindeutig zugeordnete HA-Automation mit belegtem Parameter nachgewiesen.', presence);
      add('p', 'Die Restzeit eines laufenden Timers ist kein konfigurierter Nachlaufwert.', presence);
    }
    if (timer) {
      const remaining = timer.remaining_seconds;
      const status = timer.state === 'idle' ? 'Inaktiv' : timer.state === 'paused' ? 'Pausiert' :
        timer.state === 'active' && Number.isSafeInteger(remaining) && remaining >= 0 ? `${remaining} s` : 'Nicht verfügbar';
      const clock = add('section', '');
      add('h4', 'HA-Timer', clock);
      add('p', `Restzeit des HA-Timers beim Abruf: ${status} · ${timer.timer}`, clock);
    }
    return section;
  }
  function validCommon(project, s) {
    const rules = Array.isArray(project.rules) ? project.rules.filter(r => r?.automation === s.automation) : [];
    return rules.length === 1 && rules[0].activation === 'on' && rules[0].revision === s.revision &&
      /^[a-f0-9]{64}$/.test(s.revision) && /^[a-f0-9]{64}$/.test(s.binding) &&
      /^input_number\.[a-z0-9_]+$/.test(s.helper) && /^timer\.[a-z0-9_]+$/.test(project.afterrun.timer) &&
      !('stage' in s || 'selector' in s) && Array.isArray(s.uses) && s.uses.length === 2 &&
      s.uses.some(path => /^actions\[[01]\]\.then\[0\]$/.test(path)) &&
      s.uses.some(path => /^actions\[[01]\]\.choose\[[01]\]\.sequence\[0\]$/.test(path)) &&
      /^actions\[[01]\]\.choose\[[01]\]$/.test(s.without_start) && s.unit === 'min' &&
      [s.min,s.max,s.step,s.value].every(Number.isSafeInteger) && s.min >= 0 && s.max <= 2147483647 &&
      s.step > 0 && s.step <= s.max - s.min && s.value >= s.min && s.value <= s.max && (s.value-s.min)%s.step === 0;
  }
  function validAfterrunSource(project, s) {
    if (!('helper' in s || 'stage' in s || 'selector' in s || 'binding' in s)) return true;
    const matches = Array.isArray(project.rules) ? project.rules.filter(r => r?.automation === s.automation) : [];
    return matches.length === 1 && matches[0].activation === 'on' && matches[0].revision === s.revision &&
      /^[a-f0-9]{64}$/.test(s.revision) && /^[a-f0-9]{64}$/.test(s.binding) &&
      /^input_number\.[a-z0-9_]+$/.test(s.helper) && /^input_select\.[a-z0-9_]+$/.test(s.selector) &&
      typeof s.stage === 'string' && s.stage.length > 0 && s.unit === 'min' &&
      /^actions\[0\]\.choose\[(?:[0-9]|1[0-5])\]\.sequence\[0\]$/.test(s.branch) &&
      [s.min,s.max,s.step,s.value].every(Number.isSafeInteger) && s.min >= 0 && s.max <= 2147483647 &&
      s.step > 0 && s.step <= s.max - s.min && s.value >= s.min && s.value <= s.max && (s.value-s.min)%s.step === 0;
  }
  // Keep the draft in this disclosure; inventory refresh replaces the entire node.
  function addAfterrunPreview(project, section, presence, add) {
    const {timer, shared_minutes: common} = project.afterrun;
    const setting = common || project.afterrun.setting;
    const {automation, branch, unit, value} = setting;
    const rules = project.rules;
    if (!Array.isArray(rules)) return;
    const timerRules = rules.filter(rule => rule?.automation === automation);
    if (timerRules.length !== 1 || timerRules[0].activation !== 'on' || !/^[a-f0-9]{64}$/.test(timerRules[0].revision) ||
        !['unproven', 'branches_found'].includes(project.state) ||
        (!setting.helper && branch !== 'actions[0].choose[0].sequence[0]') ||
        !/^automation\.[a-z0-9_]+$/.test(automation) || !/^timer\.[a-z0-9_]+$/.test(timer) ||
        value > 2147483647) return;

    const revision = timerRules[0].revision;
    const proof = project.afterrun.separation;
    if (rules.length !== 1 || proof) {
      const light = rules.find(rule => rule?.automation !== automation);
      if (rules.length !== 2 || !proof || !light || proof.timer_revision !== revision ||
          proof.automation !== light.automation || proof.revision !== light.revision ||
          !/^[a-f0-9]{64}$/.test(proof.revision) || light.activation !== 'on' ||
          project.entries.length !== 1 || project.entries[0].automation !== light.automation ||
          project.entries[0].range?.revision !== proof.revision) return;
    }
    const button = (text, parent) => {
      const el = add('button', text, parent);
      el.type = 'button';
      return el;
    };
    const open = button(common ? 'Minutenwert vorschlagen' : 'Nachlauf-Vorschau öffnen', presence);
    // Keep at most one draft in the same zone. The Lux readback need not
    // replace the document, so waiting for a full inventory refresh is unsafe.
    let discard = null;
    if (proof) {
      section.addEventListener('ps-lux-draft-open', () => {
        discard?.(); open.disabled = !common;
      });
      section.addEventListener('ps-lux-draft-close', () => { open.disabled = false; });
    }
    open.addEventListener('click', () => {
      if (open.disabled || open.hidden || !section.isConnected || !section.open) return;
      const zone = section.closest('.ps-habitus-branch');
      if (common && proof) section.dispatchEvent(new Event('ps-minutes-open'));
      const draft = add('div', '', presence);
      open.hidden = true;
      add('p', common ? 'Nur Vorschau für den gemeinsamen Minutenwert. Keine Berechnung oder Speicherung.' : setting.helper ? 'Nur Vorschau für diese Stufe. Der Minutenhelfer bleibt unverändert. Es wird nichts gespeichert.' : 'Nur Vorschau für diesen Festwert. Kein Helfer wird geändert. Es wird nichts gespeichert.', draft);
      if (proof) add('p', 'Beim Wechsel zur Lux-Vorschau wird dieser Entwurf verworfen.', draft);
      if (!common) add('p', `Regelrevision: ${revision.slice(0, 12)}`, draft).title = revision;
      const label = add('label', common ? 'Vorgeschlagener Minutenwert (min)' : `Vorgeschlagener Nachlauf (${unit})`, draft);
      const input = add('input', '', label);
      input.type = 'text'; input.inputMode = 'numeric'; input.autocomplete = 'off';
      input.value = String(value);
      const status = add('p', '', draft);
      status.setAttribute('role', 'status');
      const compare = button(common ? 'Minutenwert vergleichen' : 'Nachlauf vergleichen', draft);
      const back = button('Entwurf anpassen', draft);
      back.hidden = true;
      const cancel = button('Entwurf verwerfen', draft);
      const close = () => {
        section.removeEventListener('toggle', onToggle);
        zone?.removeEventListener('toggle', onToggle);
        draft.remove(); open.hidden = false; discard = null;
      };
      discard = close;
      const onToggle = event => { if (!event.currentTarget.open) close(); };
      section.addEventListener('toggle', onToggle);
      zone?.addEventListener('toggle', onToggle);
      cancel.addEventListener('click', () => { close(); open.focus(); });
      compare.addEventListener('click', () => {
        if (!draft.isConnected || input.readOnly) return;
        const proposed = Number(input.value);
        if (setting.helper && (!/^(0|[1-9][0-9]{0,9})$/.test(input.value) || proposed < setting.min ||
            proposed > setting.max || (proposed-setting.min)%setting.step !== 0 || proposed === value)) {
          status.textContent = input.value === String(value) ? 'Das ist bereits der aktuelle Helferwert.' :
            `Ganze Minuten von ${setting.min} bis ${setting.max} in Schritten von ${setting.step} eingeben.`;
          input.setAttribute('aria-invalid', 'true'); input.focus(); return;
        }
        if (!/^(0|[1-9][0-9]{0,9})$/.test(input.value) || proposed > 2147483647 || proposed === value) {
          status.textContent = proposed === value && input.value === String(value)
            ? 'Der Vorschlag entspricht bereits dem Festwert.'
            : `Ganze Zahl von 0 bis 2147483647 ${unit} ohne führende Nullen eingeben.`;
          input.setAttribute('aria-invalid', 'true'); input.focus(); return;
        }
        input.removeAttribute('aria-invalid');
        status.textContent = `Bisher: ${value} ${unit} → Vorschlag: ${proposed} ${unit}`;
        input.readOnly = true; compare.hidden = true; back.hidden = false; back.focus();
      });
      input.addEventListener('input', () => { input.removeAttribute('aria-invalid'); status.textContent = ''; });
      back.addEventListener('click', () => {
        status.textContent = ''; input.readOnly = false; compare.hidden = false; back.hidden = true; input.focus();
      });
      input.focus();
    });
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
