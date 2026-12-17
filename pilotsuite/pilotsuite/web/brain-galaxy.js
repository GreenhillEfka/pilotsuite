'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const demo = $('brain-demo'), demoNext = $('brain-demo-next');
  const demoStatus = $('brain-demo-status'), demoEvidence = $('brain-demo-evidence');
  let demoGraph, demoCount = 0, demoScene, demoPending = false;
  demoNext.addEventListener('click', async () => {
    if (demoPending) return;
    if (!demoGraph) {
      demoPending = true;
      demoNext.setAttribute('aria-disabled', 'true');
      try {
        const response = await fetch('api/v1/brain/decision-demo', {cache:'no-store', redirect:'error',
          signal:AbortSignal.timeout(6000)});
        if (!response.ok) throw Error();
        const graph = await response.json();
        if (graph.mode !== 'simulation' || graph.output_effect !== 'unconfirmed' ||
            !brainDecisionEvidence(graph).events.length) throw Error();
        demoGraph = graph;
        const host = $('brain-demo-scene');
        host.append($('brain-demo-camera').content.cloneNode(true));
        const demoView = $('demo-brain-view');
        const unavailable = () => {
          demoView.hidden = true;
          demoStatus.textContent = '3D-Ansicht nicht verfügbar. Die Belege bleiben lesbar.';
        };
        try {
          demoScene = new BrainScene(demoView, $('demo-brain-map-regions'), unavailable);
          demoScene.setReplay(true);
        } catch { unavailable(); }
      } catch {
        demoStatus.textContent = 'Simulationsbeleg nicht verfügbar.';
        return;
      } finally {
        demoPending = false;
        demoNext.removeAttribute('aria-disabled');
      }
    }
    demoCount = demoCount % demoGraph.events.length + 1;
    const {events, neuron, synapse, output} = brainDecisionEvidence(demoGraph, demoCount);
    demo.classList.toggle('has-sensor', neuron);
    demo.classList.toggle('has-trace', synapse);
    demo.classList.toggle('has-device', output);
    const labels = {neuron:'Sensorimpuls (S)', synapse:'Regelzweig (R)', output_report:'Gerätemeldung (G)'};
    demoEvidence.replaceChildren(...events.map(row => {
      const item = document.createElement('li');
      item.textContent = `${labels[row.kind]} · ${row.observed_at} · ${row.ref}: ${row.description}`;
      return item;
    }));
    demoStatus.textContent = `Simulation · Beleg ${demoCount} von ${demoGraph.events.length}: ${labels[events.at(-1).kind]}`;
    demoNext.textContent = demoCount === demoGraph.events.length ? 'Beispiel wiederholen' : 'Nächster Beleg';
  });

  const zonesNav = $('brain-zones'), detail = $('brain-detail'), status = $('brain-status');
  const markers = $('brain-map-regions'), view = $('brain-view'), reload = $('brain-reload');
  const up = $('brain-up'), scopeLabel = $('brain-map-scope'), overview = $('galaxy-title');
  const element = (tag, text) => Object.assign(document.createElement(tag), {textContent:text});
  const visibleName = value => value.trim().replace(/\s+/g, ' ');
  const route = keys => '#habitus' + (keys.length ? '/' + keys.join('/') : '');
  const keyPattern = /^[a-f0-9]{64}$/;
  const readDeadlineMs = 20_000; // Allows for the 12 s HA snapshot plus projection and Ingress.
  let data, scene, pending = null, mapKey;
  let fallbackList = zonesNav;
  const markerRoutes = new WeakMap();
  const rendererUnavailable = (lostFocus) => {
    view.hidden = true;
    const notice = $('brain-render-error');
    notice.hidden = false;
    if (!scene || !lostFocus) return;
    const markerRoute = markerRoutes.get(lostFocus);
    // A draw can fail while render() is still building the current scope's list.
    queueMicrotask(() => {
      const active = document.activeElement;
      if (active !== lostFocus && active !== document.body) return;
      const choices = Array.from(fallbackList?.querySelectorAll('a[href]') ?? []);
      const destination = choices.find(link => link.getAttribute('href') === markerRoute) ??
        choices.find(link => link.getAttribute('aria-current') !== 'location') ?? choices[0];
      if (destination) destination.focus();
      else { notice.tabIndex = -1; notice.focus(); }
    });
  };
  try { scene = new BrainScene(view, markers, rendererUnavailable); } catch { rendererUnavailable(); }

  function links(parent, items, path, active) {
    const list = element('ul', '');
    for (const item of items) {
      const li = element('li', ''), link = element('a', item.label ?? item.name);
      link.href = route(item.path || [...path,item.key]);
      if (item === active) link.setAttribute('aria-current','location');
      li.append(link); list.append(li);
    }
    parent.append(list);
  }

  function draw(items, scope, kind, key) {
    scopeLabel.textContent = scope?.name || '';
    markers.setAttribute('aria-label', kind ? `${kind}: räumliche Auswahl` : 'Räumliche Auswahl');
    markers.replaceChildren(...items.map(item => {
      const label = item.label ?? item.name;
      const btn = element('button', item.context ? '' : label);
      btn.className = 'secondary brain-region';
      if (item.context) {
        btn.classList.add('brain-region-context');
        const name = element('span', `${item.name} · `);
        const context = element('span', item.markerContext ?? item.context);
        btn.append(name, context);
      }
      btn.type = 'button';
      btn.setAttribute('aria-label', `${kind} ${label}`);
      btn.title = label;
      const href = route(item.path);
      markerRoutes.set(btn, href);
      btn.addEventListener('click', () => { window.location.hash = href; });
      return btn;
    }));
    scene?.setScope(scope?.letter, key !== mapKey);
    mapKey = key;
  }

  function labelZoneMembers(members) {
    const groups = new Map();
    for (const member of members) {
      const key = visibleName(member.name);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(member);
    }
    const assigned = new Set([...groups].filter(([, group]) => group.length === 1).map(([name]) => name));
    // Reserve untouched names first; a generated label must not steal one.
    for (const [, group] of [...groups].sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)) {
      if (group.length < 2) continue;
      const contexts = new Map();
      for (const {deviceName} of group) contexts.set(deviceName, (contexts.get(deviceName) ?? 0) + 1);
      const ids = new Set(group.map(member => member.entity_id));
      for (const member of [...group].sort((a,b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)) {
        const {deviceName, entity_id} = member;
        const candidate = deviceName && contexts.get(deviceName) === 1 && !ids.has(deviceName) ? deviceName : entity_id;
        const base = visibleName(member.name);
        let context = candidate;
        if (assigned.has(`${base} · ${context}`)) context = entity_id;
        for (let n = 2; assigned.has(`${base} · ${context}`); n++) context = `${entity_id} (${n})`;
        member.context = context;
        member.label = `${member.name} · ${context}`;
        assigned.add(`${base} · ${context}`);
      }
      // Use the differing suffix when named devices share a long prefix.
      const words = group.map(item => item.context.split(' '));
      let common = 0;
      while (words.every(parts => parts.length > common + 1 && parts[common] === words[0][common])) common++;
      if (common) {
        group.forEach((item, index) => { item.markerContext = words[index].slice(common).join(' '); });
      }
    }
  }

  let cancelRuleRead;
  const states = {on:'Ein', off:'Aus', unknown:'Unbekannt', unavailable:'Nicht verfügbar', playing:'Wiedergabe', paused:'Pausiert'};
  function entityCard(entity, device, zone) {
    const card = element('section', '');
    const heading = element('h3', entity.name);
    heading.tabIndex = -1;
    const reading = entity.reading;
    const value = Object.hasOwn(states,reading.state) ? states[reading.state] :
      reading.state ? [reading.state, reading.unit].filter(Boolean).join(' ') : 'Zustand nicht belegt';
    card.append(heading, element('p', entity.entity_id), element('h4','Aktuell gemeldeter Zustand'),
      element('p',value), element('p', 'Quelle: Home Assistant · Inventar gelesen: ' + data.observed_at),
      element('p',entity.last_reported ? 'HA zuletzt gemeldet: ' + entity.last_reported : 'HA-Meldezeit nicht belegt.'));
    if (entity.entity_id.startsWith('climate.') && ['°C','°F'].includes(reading.temperature_unit)
        && !['unknown','unavailable'].includes(reading.state)) {
      const format = new Intl.NumberFormat('de-DE', {maximumFractionDigits:6});
      for (const [label, temperature] of [['Soll', reading.temperature], ['Ist', reading.current_temperature]]) {
        if (Number.isFinite(temperature)) card.append(element('p', `Heizung · ${label}: ${format.format(temperature)} ${reading.temperature_unit}`));
      }
    }
    card.append(element('h4','Verlauf'), element('p','Kein autorisierter Entitätsverlauf verbunden.'),
      element('h4','Verbindungen'), element('p','Direkte Zonenzuordnung · HA-Entitätsregistry'));
    if (device.confirmed_device) card.append(element('p','Gerätezuordnung · HA-Entitäts- und Geräteregistry'));
    for (const edge of entity.groups || []) {
      card.append(element('p', `${edge.kind === 'member' ? 'Gemeldetes Mitglied:' : 'Mitglied von'} ${edge.name} · HA-Gruppenzustand`));
    }
    if (entity.group_incomplete) card.append(element('p','Gruppenmitgliedschaft nur teilweise oder nicht belegbar.'));
    card.append(element('p','Eine konfigurierte Regelbeziehung belegt keine Ausführung.'));
    if (zone.rules.length) {
      const label = element('label','Zugeordnete Regel prüfen '), picker = element('select','');
      for (const id of zone.rules) picker.append(element('option',id));
      label.append(picker);
      const check = element('button','Regelbezug prüfen'), result = element('p','');
      const evidence = element('div',''), source = element('p','');
      evidence.setAttribute('role','status');
      evidence.append(result, source);
      picker.addEventListener('change', () => { result.textContent = source.textContent = ''; });
      let readingRule = false;
      check.addEventListener('click',async () => {
        if (readingRule) return;
        readingRule = true;
        // Keep the trigger in the tab order; aria-disabled does not block activation.
        check.setAttribute('aria-disabled','true');
        picker.disabled = true;
        source.textContent = '';
        result.textContent = 'Regel wird gelesen …';
        let timer, exited = false;
        try {
          const query = new URLSearchParams({zone:zone.anchor, rule:picker.value, zone_key:zone.key, member_key:entity.key});
          const request = new AbortController();
          const {signal} = request;
          const deadline = new Promise((_, reject) => {
            const stop = reason => {
              reject(Error(reason));
              request.abort();
            };
            timer = setTimeout(() => stop('Rule read deadline exceeded'), 32_000);
            cancelRuleRead = () => {
              exited = true;
              clearTimeout(timer);
              stop('Rule detail closed');
            };
          });
          // Both exit and the shared deadline settle the read even if the transport ignores abort.
          const {status, roles} = await Promise.race([deadline, (async () => {
            const response = await fetch('api/v1/habitus-rule-graph?'+query,{cache:'no-store',redirect:'error',signal});
            if (signal.aborted || !response.ok) throw Error();
            return response.json();
          })()]);
          if (exited) return;
          const labels = {trigger:'Auslöser', condition:'Bedingung / Schutz', target:'Ziel', parameter:'Parameter'};
          if (status !== 'current' || !Array.isArray(roles) || roles.some(role => !Object.hasOwn(labels, role))) throw Error();
          result.textContent = roles.length ? 'Belegter Regelbezug: '+roles.map(role=>labels[role]).join(', ') :
            'Kein statischer Bezug dieser Entität bestätigt. Dynamische oder nicht aufgelöste Bezüge bleiben offen.';
          // The scoped rule-graph endpoint reads the native automation/script definition, not the inventory or a trace.
          source.textContent = 'Quelle: Home Assistant · gespeicherte Regeldefinition';
        } catch {
          if (!exited) result.textContent = 'Regelbezug nicht bestätigt oder Quelle nicht verfügbar.';
        } finally {
          if (!exited) {
            clearTimeout(timer);
            cancelRuleRead = undefined;
            picker.disabled = false;
            check.removeAttribute('aria-disabled');
            readingRule = false;
          }
        }
      });
      card.append(label,check,evidence);
    }
    detail.append(card);
    return heading;
  }

  function render(focus = false) {
    // Rendering replaces the entity card, including on hashchange and pagehide.
    const cancel = cancelRuleRead;
    cancelRuleRead = undefined;
    cancel?.();
    const hash = location.hash;
    const root = !hash || hash === route([]);
    const keys = hash.startsWith('#habitus/') ? hash.slice(9).split('/') : [];
    const valid = keys.length >= 1 && keys.length <= 3 && keyPattern.test(keys[0]) &&
      (!keys[1] || keys[1] === 'unassigned' || keyPattern.test(keys[1])) &&
      (keys.length !== 3 || keyPattern.test(keys[2]));
    const zones = data?.zones ?? [];
    const zone = valid ? zones.find(item => item.key === keys[0]) : null;
    const device = zone && zone.devices.find(item => item.key === keys[1]);
    const entity = device && device.entities.find(item => item.key === keys[2]);
    zonesNav.replaceChildren(); detail.replaceChildren(); up.replaceChildren();
    fallbackList = zonesNav;
    if (!data || data.source_status !== 'current') { draw([], null, '', ''); return; }
    if (!root) {
      const back = element('a', zone && (device || keys.length > 1) ? 'Zur Zone' : 'Zur Galaxie');
      back.href = route(zone && (device || keys.length > 1) ? [zone.key] : []);
      up.append(back);
      if (entity && device.confirmed_device) {
        const deviceBack = element('a','Zum Gerät');
        deviceBack.href = route([zone.key,device.key]);
        up.append(deviceBack);
      }
    }
    if (zone) {
      // Device segments stay in stable bookmarks; a device is not a required zoom level.
      const members = (device && !entity ? [device] : zone.devices).flatMap(parent => {
        const name = visibleName(parent.name);
        // A confirmed assignment without a registry name still has only a placeholder.
        const deviceName = parent.confirmed_device && name !== 'Unbenanntes HA-Gerät' ? name : '';
        return parent.entities.map(member => ({...member, deviceName, path:[zone.key,parent.key,member.key]}));
      });
      if (!device) labelZoneMembers(members);
      draw(entity ? [] : members, entity ? {name:`Entität · ${entity.name}`,letter:'E'} :
        device ? {name:`Gerät · ${device.name}`,letter:'G'} : {name:`Habituszone · ${zone.name}`,letter:'Z'},
        'Entität', hash);
      if (!device) links(zonesNav, members, []);
    } else {
      draw(zones.map(item => ({...item,path:[item.key]})), {name:'PilotSuite · Habituszonen',letter:'P'}, 'Region', route([]));
      links(zonesNav, zones, []);
    }
    let target;
    function heading(name) {
      const h = element('h3',name); h.tabIndex = -1; detail.append(h); target = h;
    }
    if (zone) {
      heading(zone.name);
      if (zone.unverified_entity_count) detail.append(element('p', `${zone.unverified_entity_count} direkte Entitäten ohne eindeutige Core-Registry-Identität ausgeblendet.`));
      if (zone.devices.length) links(detail, zone.devices, [zone.key], device);
      else detail.append(element('p','Keine direkt bestätigten Entitäten für diese Zone.'));
      if (device) {
        const section = element('section','');
        section.setAttribute('aria-label', device.confirmed_device ? 'Gerätedetail' : 'Entitäten ohne bestätigtes Gerät');
        const deviceHeading = element('h3',device.name);
        deviceHeading.tabIndex = -1;
        section.append(deviceHeading);
        target = deviceHeading;
        if (device.confirmed_device) section.append(
          element('p','Quelle: HA-Geräteregistry · Zustände werden pro Entität angezeigt.'),
          element('h4','Bestätigte Entitäten dieses Geräts in der Zone'));
        links(section, device.entities, [zone.key,device.key], entity);
        detail.append(section);
        fallbackList = section;
        if (entity) target = entityCard(entity, device, zone);
      }
    }
    const gap = !root && (!zone ? 'Verknüpfte Zone nicht mehr bestätigt.' : keys.length >= 2 && !device ?
      'Verknüpftes Gerät nicht mehr bestätigt.' : keys.length === 3 && !entity ? 'Verknüpfte Entität nicht mehr bestätigt.' : '');
    if (gap) {
      status.textContent = gap;
      if (focus) {status.tabIndex = -1; status.focus();}
    } else {
      status.textContent = `${zones.length} bestätigte Habituszonen.` + (data.unverified_zone_count ?
        ` ${data.unverified_zone_count} Zonenanker nicht eindeutig bestätigt.` : '');
      if (focus) (device ? target : zone ? scopeLabel : overview).focus();
    }
  }

  async function load() {
    if (pending) return;
    const request = new AbortController();
    pending = request;
    reload.setAttribute('aria-disabled','true'); // Keep keyboard focus while the GET is pending.
    data = undefined;
    render();
    status.textContent = 'HA-Stand wird gelesen …';
    const canceled = new Promise((_, reject) => {
      request.signal.addEventListener('abort', () => reject(request.signal.reason), {once:true});
    });
    const timer = setTimeout(() => request.abort(), readDeadlineMs);
    try {
      // Fetch resolves at the headers; race the complete read even if the body outlives abort.
      const {response, result} = await Promise.race([canceled, (async () => {
        const response = await fetch('api/v1/brain/galaxy', {cache:'no-store',signal:request.signal});
        if (request.signal.aborted) throw request.signal.reason;
        return {response, result:await response.json()};
      })()]);
      if (pending !== request) return;
      if (!response.ok || result.source_status !== 'current') {
        status.textContent = ({label_missing:'Habitus-Rollenlabel nicht gefunden.',
          limit_exceeded:'HA-Bestand überschreitet das Leselimit. Kein Teilbestand angezeigt.'})[result.source_status] ||
          'HA-Quelle nicht verfügbar. Kein früherer Stand angezeigt.';
        return;
      }
      data = result;
      render(location.hash !== '' && document.activeElement === document.body);
    } catch {
      if (pending !== request) return;
      data = undefined;
      render();
      status.textContent = request.signal.aborted
        ? 'HA-Quelle nicht verfügbar: Zeitlimit erreicht. Keine Teil- oder Altdaten angezeigt.'
        : 'HA-Quelle nicht verfügbar. Kein früherer Stand angezeigt.';
    } finally {
      clearTimeout(timer);
      if (pending === request) {pending = null; reload.removeAttribute('aria-disabled');}
    }
  }

  window.addEventListener('hashchange', () => render(true));
  window.addEventListener('pagehide', () => {
    const request = pending;
    pending = null;
    request?.abort();
    data = undefined; render(); reload.removeAttribute('aria-disabled');
    status.textContent = 'HA-Stand für diese Ansicht neu lesen.';
  });
  window.addEventListener('pageshow', event => {
    // Only BFCache reuses the document whose inventory pagehide discarded.
    if (event.persisted) load();
  });

  reload.addEventListener('click', load);
  load();
})();
