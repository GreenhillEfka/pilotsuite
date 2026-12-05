'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const zonesNav = $('brain-zones'), detail = $('brain-detail'), status = $('brain-status');
  const markers = $('brain-map-regions'), view = $('brain-view'), reload = $('brain-reload');
  const prev = $('brain-map-prev'), next = $('brain-map-next'), mapNav = $('brain-map-nav');
  const element = (tag, text) => Object.assign(document.createElement(tag), {textContent:text});
  const markerName = zone => `Region ${zone.name}`;
  const route = keys => '#habitus/' + keys.join('/');
  const keyPattern = /^[a-f0-9]{64}$/;
  const pageSize = 4; // Existing BrainScene slots.
  let data, regionPage = 0, scene, pending = false, generation = 0;
  const rendererUnavailable = () => { view.hidden = true; $('brain-render-error').hidden = false; };
  try { scene = new BrainScene(view, markers, rendererUnavailable); } catch { rendererUnavailable(); }

  function links(parent, items, path, active) {
    const list = element('ul', '');
    for (const item of items) {
      const li = element('li', ''), link = element('a', item.name);
      link.href = route([...path,item.key]);
      if (item === active) link.setAttribute('aria-current','location');
      li.append(link); list.append(li);
    }
    parent.append(list);
  }

  function draw(zones, selected) {
    const first = regionPage * pageSize, page = zones.slice(first, first + pageSize);
    markers.replaceChildren(...page.map((zone, i) => {
      const btn = element('button', String(first+i+1));
      btn.className = 'secondary brain-region';
      btn.type = 'button';
      btn.setAttribute('aria-label', markerName(zone));
      btn.setAttribute('aria-pressed', String(zone === selected));
      btn.title = zone.name;
      btn.addEventListener('click', () => {
        const hash = route([zone.key]);
        if (window.location.hash === hash) render(true);
        else window.location.hash = hash;
      });
      return btn;
    }));
    scene?.setPage();
    mapNav.hidden = zones.length <= pageSize;
    prev.disabled = first === 0;
    next.disabled = first + pageSize >= zones.length;
    $('brain-map-page').textContent = page.length ? `${first+1}–${first+page.length} von ${zones.length}` : '';
  }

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
      element('p',entity.last_reported ? 'HA zuletzt gemeldet: ' + entity.last_reported : 'HA-Meldezeit nicht belegt.'),
      element('h4','Verlauf'), element('p','Kein autorisierter Entitätsverlauf verbunden.'),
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
      check.addEventListener('click',async () => {
        picker.disabled = check.disabled = true;
        source.textContent = '';
        result.textContent = 'Regel wird gelesen …';
        try {
          const query = new URLSearchParams({zone:zone.anchor, rule:picker.value, zone_key:zone.key, member_key:entity.key});
          const response = await fetch('api/v1/habitus-rule-graph?'+query,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(32000)});
          if (!response.ok) throw Error();
          const {status, roles} = await response.json();
          const labels = {trigger:'Auslöser', condition:'Bedingung / Schutz', target:'Ziel', parameter:'Parameter'};
          if (status !== 'current' || !Array.isArray(roles) || roles.some(role => !Object.hasOwn(labels, role))) throw Error();
          result.textContent = roles.length ? 'Belegter Regelbezug: '+roles.map(role=>labels[role]).join(', ') :
            'Kein statischer Bezug dieser Entität bestätigt. Dynamische oder nicht aufgelöste Bezüge bleiben offen.';
          // The scoped rule-graph endpoint reads the native automation/script definition, not the inventory or a trace.
          source.textContent = 'Quelle: Home Assistant · gespeicherte Regeldefinition';
        } catch { result.textContent = 'Regelbezug nicht bestätigt oder Quelle nicht verfügbar.'; }
        finally { picker.disabled = check.disabled = false; }
      });
      card.append(label,check,evidence);
    }
    detail.append(card);
    return heading;
  }

  function render(focus = false, keepPage = false) {
    const hash = location.hash;
    const keys = hash.startsWith('#habitus/') ? hash.slice(9).split('/') : [];
    const valid = keys.length >= 1 && keys.length <= 3 && keyPattern.test(keys[0]) &&
      (!keys[1] || keys[1] === 'unassigned' || keyPattern.test(keys[1])) &&
      (keys.length !== 3 || keyPattern.test(keys[2]));
    const zones = data?.zones ?? [];
    const zone = valid ? zones.find(item => item.key === keys[0]) : null;
    const device = zone && zone.devices.find(item => item.key === keys[1]);
    const entity = device && device.entities.find(item => item.key === keys[2]);
    if (zone && !keepPage) regionPage = Math.floor(zones.indexOf(zone)/pageSize);
    if (regionPage * pageSize >= zones.length) regionPage = 0;
    draw(zones, zone);
    zonesNav.replaceChildren(); detail.replaceChildren();
    if (!data || data.source_status !== 'current') return;
    links(zonesNav, zones, [], zone);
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
        heading(device.name);
        links(detail, device.entities, [zone.key,device.key], entity);
        if (entity) target = entityCard(entity, device, zone);
      }
    }
    const gap = hash && (!zone ? 'Verknüpfte Zone nicht mehr bestätigt.' : keys.length >= 2 && !device ?
      'Verknüpftes Gerät nicht mehr bestätigt.' : keys.length === 3 && !entity ? 'Verknüpfte Entität nicht mehr bestätigt.' : '');
    if (gap) {
      status.textContent = gap;
      if (focus) {status.tabIndex = -1; status.focus();}
    } else {
      status.textContent = `${zones.length} bestätigte Habituszonen.` + (data.unverified_zone_count ?
        ` ${data.unverified_zone_count} Zonenanker nicht eindeutig bestätigt.` : '');
      if (focus) (target || zonesNav.querySelector('a') || reload).focus();
    }
  }

  async function load() {
    if (pending) return;
    pending = true;
    const request = ++generation;
    reload.setAttribute('aria-disabled','true'); // Keep keyboard focus while the GET is pending.
    data = undefined;
    render();
    status.textContent = 'HA-Stand wird gelesen …';
    try {
      const response = await fetch('api/v1/brain/galaxy', {cache:'no-store'});
      const result = await response.json();
      if (generation !== request) return;
      if (!response.ok || result.source_status !== 'current') {
        status.textContent = ({label_missing:'Habitus-Rollenlabel nicht gefunden.',
          limit_exceeded:'HA-Bestand überschreitet das Leselimit. Kein Teilbestand angezeigt.'})[result.source_status] ||
          'HA-Quelle nicht verfügbar. Kein früherer Stand angezeigt.';
        return;
      }
      data = result;
      render(location.hash !== '' && document.activeElement === document.body);
    } catch {
      if (generation === request) status.textContent = 'HA-Quelle nicht verfügbar. Kein früherer Stand angezeigt.';
    } finally {
      if (generation === request) {pending = false; reload.removeAttribute('aria-disabled');}
    }
  }

  window.addEventListener('hashchange', () => render(true));
  window.addEventListener('pagehide', () => {
    generation++; pending = false; data = undefined; render(); reload.removeAttribute('aria-disabled');
    status.textContent = 'HA-Stand für diese Ansicht neu lesen.';
  });
  const browse = delta => { regionPage += delta; render(false,true); };
  prev.addEventListener('click', () => browse(-1));
  next.addEventListener('click', () => browse(1));
  reload.addEventListener('click', load);
  load();
})();
