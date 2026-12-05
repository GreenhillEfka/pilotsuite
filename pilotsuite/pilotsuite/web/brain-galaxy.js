'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const zonesNav = $('brain-zones'), detail = $('brain-detail'), status = $('brain-status');
  const markers = $('brain-map-regions'), view = $('brain-view'), reload = $('brain-reload');
  const up = $('brain-up'), scopeLabel = $('brain-map-scope'), overview = $('galaxy-title');
  const element = (tag, text) => Object.assign(document.createElement(tag), {textContent:text});
  const route = keys => '#habitus' + (keys.length ? '/' + keys.join('/') : '');
  const keyPattern = /^[a-f0-9]{64}$/;
  let data, scene, pending = false, generation = 0, mapKey;
  const rendererUnavailable = () => { view.hidden = true; $('brain-render-error').hidden = false; };
  try { scene = new BrainScene(view, markers, rendererUnavailable); } catch { rendererUnavailable(); }

  function links(parent, items, path, active) {
    const list = element('ul', '');
    for (const item of items) {
      const li = element('li', ''), link = element('a', item.name);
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
      const btn = element('button', item.name);
      btn.className = 'secondary brain-region';
      btn.type = 'button';
      btn.setAttribute('aria-label', `${kind} ${item.name}`);
      btn.title = item.name;
      btn.addEventListener('click', () => { window.location.hash = route(item.path); });
      return btn;
    }));
    scene?.setScope(scope?.letter, key !== mapKey);
    mapKey = key;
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

  function render(focus = false) {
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
    if (!data || data.source_status !== 'current') { draw([], null, '', ''); return; }
    if (!root) {
      const back = element('a', zone && (device || keys.length > 1) ? 'Zur Zone' : 'Zur Galaxie');
      back.href = route(zone && (device || keys.length > 1) ? [zone.key] : []);
      up.append(back);
    }
    if (zone) {
      // Device segments stay in stable bookmarks; a device is not a required zoom level.
      const members = (device && !entity ? [device] : zone.devices).flatMap(parent => parent.entities.map(member =>
        ({...member, path:[zone.key,parent.key,member.key]})));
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
        heading(device.name);
        links(detail, device.entities, [zone.key,device.key], entity);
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
      if (focus) (entity ? target : zone ? scopeLabel : overview).focus();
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

  reload.addEventListener('click', load);
  load();
})();
