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
    demoScene?.attestReplayPath?.(synapse);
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

  const evidenceLabels = {neuron:'Sensorimpuls',synapse:'Ausgeführter Regelzweig',output_report:'Separate Geräterückmeldung'};
  function evidenceLane(container, proof) {
    const known = {neuron:proof.neuron,synapse:proof.synapse,output_report:proof.output};
    container.classList.add('brain-evidence-lane');
    container.setAttribute?.('data-route', proof.synapse ? 'attested' : 'unconfirmed');
    container.setAttribute?.('aria-label', proof.synapse
      ? 'Belegter Ablauf vom Sensor zum Regelzweig. Gerätemeldung separat.'
      : 'Einzelbelege ohne nachgewiesenen Regelpfad.');
    container.replaceChildren(...Object.entries(evidenceLabels).map(([kind,label]) => {
      const row = element('li','');
      row.dataset.kind = kind;
      row.dataset.proven = String(Boolean(known[kind]));
      const recorded = proof.events.find(event => event.kind === kind);
      row.append(element('strong',label),element('small',known[kind] ? 'Belegt' : 'Nicht belegt'));
      if (recorded && known[kind]) row.append(element('p',recorded.description));
      return row;
    }));
  }

  function paintLiveRoute(host, scene, proof) {
    // Never present a structural link, raw pulse or device report as a live edge.
    const attested = proof?.neuron === true && proof?.synapse === true;
    host.hidden = !attested;
    host.classList.toggle('has-sensor', attested);
    host.classList.toggle('has-trace', attested);
    host.classList.toggle('has-device', attested && proof.output === true);
    scene?.attestReplayPath?.(attested);
  }

  function reviewedPlayback(zone) {
    const panel = element('section','');
    const start = element('button','Geprüfte Aufzeichnungen laden');
    start.type = 'button';
    const report = element('p','');
    report.setAttribute('role','status');
    const list = element('ul','');
    const graphRows = element('ol','');
    const stage = element('div',''), next = element('button','Nächster Beleg');
    next.type = 'button'; next.hidden = true;
    const explain = element('a','In Styx erklären');
    explain.target = 'pilot-brain-styx'; explain.hidden = true;
    panel.append(element('h4','Aufzeichnungen'), start, report, list, stage, next, graphRows, explain);
    let shown, reviewedScene, step = 0;
    function frame() {
      const room = brainDecisionEvidence(shown, step);
      stage.classList.toggle('has-sensor',room.neuron);
      stage.classList.toggle('has-trace',room.synapse);
      stage.classList.toggle('has-device',room.output);
      reviewedScene?.attestReplayPath?.(room.synapse);
      evidenceLane(graphRows, room);
      next.textContent = step >= shown.events.length ? 'Aufzeichnung wiederholen' : 'Nächster Beleg';
      report.textContent = room.synapse
        ? 'Aufzeichnung · Regelzweig belegt. Physische Wirkung nicht bestätigt.'
        : 'Aufzeichnung · bisher kein belegter Regelzweig angezeigt.';
    }
    next.addEventListener('click',() => {
      if (shown) {step = step % shown.events.length + 1; frame();}
    });
    let generation = 0;
    async function read(selection) {
      const current = ++generation;
      const query = new URLSearchParams({zone:zone.key});
      if (selection) query.set('selection', selection);
      report.textContent = 'Geprüfte Belege werden geladen …';
      graphRows.replaceChildren(); stage.replaceChildren(); next.hidden = true; explain.hidden = true;
      for (const name of ['has-sensor','has-trace','has-device']) stage.classList.toggle(name,false);
      shown = null; reviewedScene = null;
      try {
        const response = await fetch('api/v1/brain/reviewed-playback?'+query,
          {cache:'no-store', redirect:'error', signal:AbortSignal.timeout(27_000)});
        if (!response.ok) throw Error();
        const result = await response.json();
        if (current !== generation || !panel.isConnected) return;
        if (result.status !== 'current') {
          report.textContent = 'Keine für diese aktuelle Zone belegte Aufzeichnung verfügbar.';
          return;
        }
        if (!selection) {
          list.replaceChildren(...(result.runs ?? []).filter(row => keyPattern.test(row.key)).map(row => {
            const item = element('li',''), button = element('button',row.observed_at);
            button.type = 'button';
            button.addEventListener('click',() => read(row.key));
            item.append(button); return item;
          }));
          report.textContent = list.children.length ? 'Zeitpunkt auswählen. Keine Live-Anzeige.' : 'Keine geprüften Aufzeichnungen vorhanden.';
        } else {
          const graph = result.graph;
          if (graph?.mode !== 'recording') throw Error();
          const proof = brainDecisionEvidence(graph);
          if (!proof.events.length) throw Error();
          shown = graph; step = 1;
          const template = $('brain-reviewed-camera');
          if (template?.content) {
            stage.append(template.content.cloneNode(true));
            const lens = $('reviewed-brain-view');
            try { reviewedScene = new BrainScene(lens, $('reviewed-brain-map-regions'), () => {lens.hidden = true;}); reviewedScene.setReplay(true); }
            catch {if (lens) lens.hidden = true;}
          }
          next.hidden = shown.events.length <= 1;
          explain.href = 'chat#native-record/'+zone.key+'/'+selection;
          explain.hidden = false;
          frame();
        }
      } catch {
        if (generation === current && panel.isConnected) report.textContent = 'Aufzeichnung derzeit nicht verfügbar.';
      }
    }
    start.addEventListener('click',() => read());
    return panel;
  }

  const sensorTypes = {motion:'Bewegung', occupancy:'Anwesenheit', presence:'Anwesenheit',
    illuminance:'Helligkeit', door:'Türkontakt', window:'Fensterkontakt', temperature:'Temperatur',
    humidity:'Feuchte', power:'Leistung', sound:'Geräusch'};
  function nodeType(member) {
    const domain = member.domain || member.entity_id?.split('.')[0];
    const sensorClass = member.device_class ?? member.reading?.device_class;
    if (member.object_type === 'sensor' || ['sensor','binary_sensor'].includes(domain))
      return {style:'input', heading:'Eingänge · '+(Object.hasOwn(sensorTypes,sensorClass) ? sensorTypes[sensorClass] : 'Weitere Sensoren')};
    if (['light','switch','media_player','cover','fan','climate','lock','valve'].includes(domain))
      return {style:'output', heading:'Ausgänge · Gerätezustand'};
    return {style:'other', heading:'Weitere Entitäten'};
  }

  const readTime = value => typeof value === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
  function observations(inventory) {
    const found = new Map();
    for (const zone of inventory?.zones ?? []) for (const device of zone.devices)
      for (const member of device.entities) {
        const previous = found.get(member.key);
        if (previous) previous.zones.add(zone.key);
        else found.set(member.key,{member,zones:new Set([zone.key])});
      }
    return found;
  }
  let readback = new Set(), membership = new Map(), generation = 0;
  function compareReadbacks(previous, next) {
    const before = readTime(previous?.observed_at), after = readTime(next.observed_at);
    if (!(after > before && after - before <= 60000)) return new Set();
    const old = observations(previous), changed = new Set();
    for (const [key, {member,zones}] of membership) {
      const earlier = old.get(key), stamp = readTime(member.last_reported);
      const state = member.reading?.state, oldState = earlier?.member.reading?.state;
      const known = value => typeof value === 'string' && value !== '' && !['unknown','unavailable'].includes(value);
      if (earlier && nodeType(member).style !== 'other' && member.entity_id === earlier.member.entity_id &&
          zones.size === earlier.zones.size && [...zones].every(zone => earlier.zones.has(zone)) &&
          stamp > before && stamp <= after && stamp > readTime(earlier.member.last_reported) &&
          known(state) && known(oldState) && state !== oldState) changed.add(key);
    }
    return changed;
  }

  function draw(items, scope, kind, key) {
    const hint=$('brain-sensor-hint');
    let hintOwner=null;
    if(hint){hint.hidden=true;hint.textContent='';}
    scopeLabel.textContent = scope?.name || '';
    const level=$('brain-zoom-level');
    if(level)level.textContent=({P:'Ebene 1 · Zonen im 3D-Brain',Z:'Ebene 2 · Geräte, Sensoren und Regeln der Zone',
      G:'Ebene 2 · Entitäten des Geräts',E:'Ebene 3 · Entität und verfügbarer Verlauf'})[scope?.letter] || '';
    markers.setAttribute('aria-label', kind ? `${kind}: räumliche Auswahl` : 'Räumliche Auswahl');
    markers.replaceChildren(...items.map(item => {
      const label = item.label ?? item.name;
      const btn = element('button', item.context ? '' : label);
      btn.className = 'secondary brain-region';
      if (item.nodeType) {
        btn.setAttribute('data-node-type',item.nodeType.style);
        if (readback.has(item.key)) btn.setAttribute('data-readback','changed');
      }
      if (item.context) {
        btn.classList.add('brain-region-context');
        const name = element('span', `${item.name} · `);
        const context = element('span', item.markerContext ?? item.context);
        btn.append(name, context);
      }
      btn.type = 'button';
      btn.setAttribute('aria-label', `${kind} ${label}`);
      btn.title = label;
      if(item.nodeType?.style==='input'&&hint){
        const info=sensorHint(item);
        const show=()=>{hintOwner?.removeAttribute('aria-describedby');hintOwner=btn;
          hint.textContent=info;hint.hidden=false;btn.setAttribute('aria-describedby','brain-sensor-hint');};
        const hide=()=>{if(hintOwner!==btn)return;hintOwner=null;
          btn.removeAttribute('aria-describedby');hint.hidden=true;hint.textContent='';};
        btn.addEventListener('focus',show);btn.addEventListener('blur',hide);
        btn.addEventListener('pointerenter',event=>{
          const focused=document.activeElement;
          if(event.pointerType!=='touch'&&(!markers.contains(focused)||focused===btn))show();
        });btn.addEventListener('pointerleave',()=>{if(document.activeElement!==btn)hide();});
        btn.addEventListener('keydown',event=>{if(event.key==='Escape')hide();});
      }
      const href = route(item.path);
      btn.setAttribute('data-brain-key', item.key);
      markerRoutes.set(btn, href);
      btn.addEventListener('click', () => { window.location.hash = href; });
      return btn;
    }));
    const back=up.querySelector?.('a');
    scene?.setScope(scope?.letter, key !== mapKey, scope?.structure !== false, scope?.spatialOverview === true,
      back ? () => { window.location.hash=back.hash; } : null);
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
  function zoneRuleTriggers(value,zone,rule) {
    if(value?.status!=='current'||value.execution_proven!==false||value.rule!==rule||value.zone!==zone||!Array.isArray(value.steps))return null;
    const labels={time:'Uhrzeit',time_pattern:'Zeitmuster',sun:'Sonnenstand',event:'Ereignis',
      state:'Zustandswechsel',numeric_state:'Messwert',device:'Geräteereignis'};
    return value.steps.filter(step=>step?.section==='trigger').slice(0,32)
      .map(step=>Object.hasOwn(labels,step.kind)?labels[step.kind]:'Nicht aufgelöster Auslöser');
  }
  const states = {on:'Ein', off:'Aus', unknown:'Unbekannt', unavailable:'Nicht verfügbar', playing:'Wiedergabe', paused:'Pausiert'};
  function sensorHint(member) {
    const row=member.reading??{};
    const state=typeof row.state==='string'&&row.state?row.state:'unknown';
    const value=Object.hasOwn(states,state)?states[state]:[state,row.unit].filter(Boolean).join(' ');
    const reported=Number.isFinite(readTime(member.last_reported))?
      'HA-Meldung: '+new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short'}).format(new Date(member.last_reported)):
      'Keine bestätigte Meldezeit';
    return [member.label??member.name,value,reported,'Kein Nachweis einer Regelauslösung'].join(' · ');
  }
  function historySegments(points,start,end,min,max) {
    const segments=[];
    let active=[];
    for(const [stamp,value] of points){
      if(!Number.isFinite(value)||!Number.isFinite(stamp)||stamp<start||stamp>end){
        if(active.length)segments.push(active);
        active=[];continue;
      }
      active.push([12+(stamp-start)/(end-start)*296,108-(value-min)/(max-min)*96]);
    }
    if(active.length)segments.push(active);
    return segments;
  }
  function historyCard(entity,zone) {
    const section=element('section',''),label=element('h4','Verlauf'),message=element('p','');
    const supported={temperature:['°C','°F'],humidity:['%'],illuminance:['lx','lux']};
    const unit=entity.reading?.unit, kind=entity.device_class??entity.reading?.device_class;
    section.append(label,message);message.setAttribute('role','status');
    if(!entity.entity_id.startsWith('sensor.')||!supported[kind]?.includes(unit)){
      message.textContent='Hier ist kein numerischer Verlauf verfügbar.';return section;
    }
    const open=element('button','Letzte 24 Stunden anzeigen');open.type='button';section.append(open);
    open.addEventListener('click',async()=>{
      if(open.disabled)return;
      open.disabled=true;message.textContent='Aufgezeichnete Messwerte werden gelesen …';
      section.querySelector('figure')?.remove();
      try{
        const q=new URLSearchParams({zone:zone.key,member:entity.key});
        const response=await fetch('api/v1/brain/sensor-history?'+q,{cache:'no-store',redirect:'error',
          headers:{'X-PilotSuite-Brain':'1'},signal:AbortSignal.timeout(28000)});
        if(!response.ok)throw Error();
        const d=await response.json();
        if(!section.isConnected)return;
        if(d.status!=='current'||d.unit!==unit||!Number.isFinite(d.start)||!Number.isFinite(d.end)||d.end<=d.start||
           !Array.isArray(d.points)||d.points.length>4000||d.points.some(row=>!Array.isArray(row)||row.length!==2))throw Error();
        const values=d.points.map(row=>row[1]).filter(Number.isFinite);
        if(!values.length)throw Error();
        const min=Math.min(...values),max=Math.max(...values),padding=max===min ? 0.5 : 0;
        const fig=element('figure',''),caption=element('figcaption',
          `${entity.name} · letzte 24 Stunden · ${values.length} Messpunkte · ${min}–${max} ${unit}`);
        const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
        svg.setAttribute('viewBox','0 0 320 120');svg.setAttribute('role','img');
        svg.setAttribute('aria-label',caption.textContent);svg.setAttribute('class','brain-history-chart');
        for(const points of historySegments(d.points,d.start,d.end,min-padding,max+padding)){
          const mark=document.createElementNS(ns,points.length===1?'circle':'polyline');
          if(points.length===1){mark.setAttribute('cx',points[0][0]);mark.setAttribute('cy',points[0][1]);mark.setAttribute('r','2.5');mark.setAttribute('fill','currentColor');}
          else{mark.setAttribute('points',points.map(point=>point.join(',')).join(' '));mark.setAttribute('fill','none');mark.setAttribute('stroke','currentColor');mark.setAttribute('stroke-width','2');}
          svg.append(mark);
        }
        const format=new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short'});
        const time=element('p',format.format(new Date(d.start*1000))+' bis '+format.format(new Date(d.end*1000)));
        fig.append(svg,caption,time);section.append(fig);message.textContent='Home Assistant Recorder · Lücken werden nicht verbunden.';
      }catch{if(section.isConnected)message.textContent='Kein bestätigter Verlauf für diesen Sensor verfügbar.';}
      finally{if(section.isConnected)open.disabled=false;}
    });
    return section;
  }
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
    const zoneCount = membership.get(entity.key)?.zones.size ?? 0;
    if (zoneCount > 1) card.append(element('p', `Dieselbe HA-Entität ist in ${zoneCount} Habitus-Zonen zugeordnet.`));
    const configured = Array.isArray(entity.roles) ? entity.roles.filter(role => typeof role?.role === 'string') : [];
    for (const role of configured) card.append(element('p', `Bestätigte Zuordnung: ${role.role}`));
    card.append(element('p', nodeType(entity).heading));
    if (nodeType(entity).style === 'output') card.append(element('p','Gerätezustand, kein Nachweis einer Regelwirkung.'));
    if (readback.has(entity.key)) card.append(element('p','Zustandswechsel zwischen zwei frischen Leseständen; Ursache nicht belegt.'));
    card.append(historyCard(entity,zone),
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
      const evidence = element('div',''), source = element('p',''), otherZones = element('ul','');
      evidence.setAttribute('role','status');
      evidence.append(result, source, otherZones);
      picker.addEventListener('change', () => { result.textContent = source.textContent = ''; otherZones.replaceChildren(); });
      let readingRule = false;
      check.addEventListener('click',async () => {
        if (readingRule) return;
        readingRule = true;
        // Keep the trigger in the tab order; aria-disabled does not block activation.
        check.setAttribute('aria-disabled','true');
        picker.disabled = true;
        source.textContent = ''; otherZones.replaceChildren();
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
          const {status, roles, cross_zone = []} = await Promise.race([deadline, (async () => {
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
          if (Array.isArray(cross_zone)) {
            const links = cross_zone.filter(row => row && Object.hasOwn(labels,row.role) &&
              typeof row.name === 'string' && keyPattern.test(row.zone) && row.zone !== zone.key);
            if (links.length) {
              otherZones.setAttribute('aria-label','Zonenübergreifende Regelstruktur, kein Ablaufbeleg');
              const legend = element('li','Zonenübergreifende Regelstruktur · kein Ablaufbeleg');
              legend.className = 'brain-cross-zone-legend';
              otherZones.replaceChildren(legend,...links.map(row => {
                const item = element('li',''), link = element('a',`${labels[row.role]} ↔ ${row.name}`);
                link.href = route([row.zone]); item.append(link); return item;
              }));
            }
          }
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
      (!keys[1] || ['unassigned','anchor'].includes(keys[1]) || keyPattern.test(keys[1])) &&
      (keys.length !== 3 || keyPattern.test(keys[2]));
    const zones = data?.zones ?? [];
    const zone = valid ? zones.find(item => item.key === keys[0]) : null;
    const device = zone && zone.devices.find(item => item.key === keys[1]);
    const entity = device && device.entities.find(item => item.key === keys[2]);
    zonesNav.replaceChildren(); detail.replaceChildren(); up.replaceChildren();
    fallbackList = zonesNav;
    if (!data || data.source_status !== 'current') { draw([], null, '', ''); return; }
    if (!root) {
      const back = element('a', zone && (device || keys.length > 1) ? 'Zur Zone' : 'Zu allen Zonen');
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
      if (!device) {
        const seen = new Set();
        for (let i=0; i<members.length;) {
          if (seen.has(members[i].key)) members.splice(i,1);
          else seen.add(members[i++].key);
        }
        labelZoneMembers(members);
      }
      for (const member of members) member.nodeType = nodeType(member);
      const groups = new Map();
      for (const member of members) {
        const kind = member.nodeType.heading;
        if (!groups.has(kind)) groups.set(kind,[]);
        groups.get(kind).push(member);
      }
      const ordered = [...groups.values()].flat();
      draw(entity ? [] : ordered, entity ? {name:`Entität · ${entity.name}`,letter:'E'} :
        device ? {name:`Gerät · ${device.name}`,letter:'G'} : {name:`Habituszone · ${zone.name}`,letter:'Z'},
        'Entität', hash);
      if (!device) for (const [group, rows] of groups) {
        zonesNav.append(element('h3',group));
        links(zonesNav, rows, []);
      }
    } else {
      draw(zones.map(item => ({...item,path:[item.key]})), {name:'Alle Habitus-Zonen',letter:'P',structure:false,spatialOverview:true}, 'Region', route([]));
      links(zonesNav, zones, []);
    }
    let target;
    function heading(name) {
      const h = element('h3',name); h.tabIndex = -1; detail.append(h); target = h;
    }
    if (zone) {
      heading(zone.name);
      const coverage = zone.coverage;
      if (coverage) {
        const labels = {current:'Geprüfte Quellen abgeglichen', unresolved:'Zuordnungen noch offen',
          anchor_only:'Zonenanker bestätigt. Mitglieder und native Regeln sind noch nicht eindeutig zugeordnet.',
          limit_exceeded:'Abgleich unvollständig: Quellenlimit erreicht'};
        detail.append(element('h4','Abdeckung der Zonenzuordnungen'),
          element('p',labels[coverage.status] ?? 'Abdeckung nicht belegt'));
        if (['current','unresolved'].includes(coverage.status)) {
          detail.append(element('p', `${coverage.confirmed_native_object_count} bestätigte und ${coverage.unresolved_native_object_count} offene Regel- oder Szenenzuordnungen in den geprüften Quellen.`));
        }
      }
      if (coverage?.status === 'current') detail.append(reviewedPlayback(zone));
      const nativeRules = zone.native_assignments ??
        [...(zone.rules ?? []), ...(zone.scenes ?? [])].map(entity_id => ({entity_id,status:'confirmed'}));
      if (nativeRules.length) {
        detail.append(element('h4','Zugeordnete native Regeln und Szenen'),
          element('p','Konfiguration aus Home Assistant; kein belegter Ablauf.'));
        const list = element('ul','');
        for (const row of nativeRules) {
          const notes = [row.disabled ? 'deaktiviert' : '', row.status === 'unresolved' ? 'Zuordnung offen' : ''].filter(Boolean);
          const item=element('li',[row.entity_id,...notes].join(' · '));
          if(row.status==='confirmed'&&!row.disabled&&row.entity_id.startsWith('automation.')){
            const button=element('button','Auslöser lesen'),message=element('p','');
            button.type='button';message.setAttribute('role','status');
            button.addEventListener('click',async()=>{
              if(button.disabled)return;
              button.disabled=true;message.textContent='Gespeicherte Auslöser werden gelesen …';
              try{
                const query=new URLSearchParams({zone:zone.anchor,rule:row.entity_id});
                const response=await fetch('api/v1/habitus-rule-graph?'+query,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(32000)});
                if(!response.ok)throw Error();
                const kinds=zoneRuleTriggers(await response.json(),zone.anchor,row.entity_id);
                if(!kinds)throw Error();
                if(item.isConnected)message.textContent=kinds.length?
                  'Gespeicherte Struktur · kein Ablaufbeleg: '+kinds.join(' · '):'Kein bestätigter Auslöser in der Definition.';
              }catch{if(item.isConnected)message.textContent='Regelstruktur nicht bestätigt.';}
              finally{button.disabled=false;}
            });
            item.append(button,message);
          }
          list.append(item);
        }
        detail.append(list);
      }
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
      const onlyAnchors = zones.filter(row => row.coverage?.status === 'anchor_only').length;
      status.textContent = `Geladene Habitus-Zonen: ${zones.length}.` +
        (onlyAnchors ? ` Bei ${onlyAnchors} fehlen noch eindeutige Geräte- oder Regelzuordnungen.` : '') +
        (data.unverified_zone_count ? ` ${data.unverified_zone_count} Zonenanker nicht eindeutig bestätigt.` : '');
      if (focus) (device ? target : zone ? scopeLabel : overview).focus();
    }
  }

  async function load() {
    if (pending) return;
    const request = new AbortController();
    pending = request;
    reload.setAttribute('aria-disabled','true'); // Keep keyboard focus while the GET is pending.
    const previous = data;
    stopLive();
    liveZone = null;
    const scopeGeneration = generation;
    data = undefined; readback = new Set(); membership = new Map();
    syncLive();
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
      membership = observations(result);
      if (generation === scopeGeneration) readback = compareReadbacks(previous,result);
      data = result;
      render(location.hash !== '' && document.activeElement === document.body);
      syncLive();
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

  window.addEventListener('hashchange', () => { generation++; readback = new Set(); render(true); syncLive(); });
  window.addEventListener('pagehide', () => {
    stopLive();
    liveZone = null;
    const request = pending;
    pending = null;
    request?.abort();
    data = undefined; generation++; membership = new Map(); readback = new Set(); render(); reload.removeAttribute('aria-disabled');
    status.textContent = 'HA-Stand für diese Ansicht neu lesen.';
  });
  window.addEventListener('pageshow', event => {
    // Only BFCache reuses the document whose inventory pagehide discarded.
    if (event.persisted) load();
  });

  const liveButton = $('brain-live-toggle'), liveStatus = $('brain-live-status');
  let liveRequest, liveZone;
  const liveEvidence = $('brain-live-evidence');
  const liveRoute = $('brain-live-route');
  const liveExplain = $('brain-live-explain');
  function showLiveExplanation(link,zone,selection,proof) {
    if(!link?.setAttribute)return;
    const available=proof?.neuron===true&&proof?.synapse===true&&keyPattern.test(zone??'')&&keyPattern.test(selection??'');
    link.hidden=!available;
    if(available)link.setAttribute('href','chat#native-record/'+zone+'/'+selection);
    else link.removeAttribute?.('href');
  }
  let liveScene, liveRouteUnavailable = false;
  function showLiveRoute(proof) {
    if (!liveRoute?.classList || liveRouteUnavailable) return;
    if (proof?.synapse && !liveScene) {
      const template = $('brain-reviewed-camera');
      if (!template?.content) return;
      const copy = template.content.cloneNode(true);
      for (const node of copy.querySelectorAll('[id],[aria-describedby]')) {
        const description = node.getAttribute('aria-describedby');
        if (node.id) node.id = node.id.replace(/^reviewed-/, 'live-');
        if (description) node.setAttribute('aria-describedby', description.replace(/^reviewed-/, 'live-'));
      }
      liveRoute.append(copy);
      const unavailable = () => { liveRouteUnavailable = true; liveRoute.hidden = true; };
      try {
        liveScene = new BrainScene($('live-brain-view'), $('live-brain-map-regions'), unavailable);
        liveScene.setReplay(true);
      } catch { unavailable(); }
    }
    if (!liveRouteUnavailable) paintLiveRoute(liveRoute, liveScene, proof);
  }
  const stopLive = () => {
    liveRequest?.abort();
    liveRequest = null;
    if (liveButton) liveButton.textContent = 'Live-Beobachtung starten';
    liveEvidence?.replaceChildren();
    showLiveRoute(null);
    showLiveExplanation(liveExplain);
    for (const marker of markers.querySelectorAll?.('[data-live-input],[data-live-output]') ?? []) {
      scene?.pulseLive?.(marker.getAttribute('data-brain-key'),false,marker.hasAttribute('data-live-output'));
      marker.removeAttribute('data-live-input');
      marker.removeAttribute('data-live-output');
    }
  };
  function syncLive() {
    const key = window.location.hash.split('/')[1];
    const zone = keyPattern.test(key ?? '') ? data?.zones.find(z => z.key === key) : null;
    const valid = zone?.devices?.some(device => device.entities?.some(entity =>
      /^(binary_sensor|sensor|event)\./.test(entity.entity_id) || entity.live_output === true));
    const current = valid ? zone.key : null;
    if (liveZone !== current) stopLive();
    if (liveButton) liveButton.disabled = !current;
    if (!current) {
      liveZone = null;
      if (liveStatus) liveStatus.textContent = zone ? 'Für diese Zone sind keine Live-Quellen zugeordnet.' :
        'Wähle eine Zone, um ihre Live-Signale zu sehen.';
    } else if (liveZone !== current) {
      liveZone = current;
      if (!document.hidden) startLive(current);
      else liveStatus.textContent = 'Live-Beobachtung pausiert. Starte sie bei Bedarf erneut.';
    }
  }
  async function startLive(key) {
    if (!liveButton || !key || document.hidden || liveRequest) return;
    const request = new AbortController();
    liveRequest = request;
    liveButton.textContent = 'Live-Beobachtung pausieren';
    liveStatus.textContent = 'Warte auf die erste Antwort von Home Assistant.';
    const deadline = Date.now() + 60000;
    try {
      // One bounded session per selected zone; explicit restart after timeout/error.
      let seen;
      while (!request.signal.aborted && Date.now() < deadline) {
        const pollStart = Date.now();
        const query = new URLSearchParams({zone:key});
        if (seen) query.set('seen',seen);
        const response = await fetch('api/v1/brain/live-signals?'+query,
          {cache:'no-store',redirect:'error',signal:AbortSignal.any([request.signal,AbortSignal.timeout(Math.max(1, Math.min(36000, deadline-Date.now())))])});
        if (!response.ok) throw Error();
        const result = await response.json();
        if (request.signal.aborted) return;
        if (result.status === 'waiting' && !liveEvidence?.children.length) {
          liveStatus.textContent = 'Live aktiv. Noch keine neuen Meldungen in dieser Zone.';
        }
        if (result.status !== 'waiting') {
          showLiveRoute(null);
          showLiveExplanation(liveExplain);
        }
        if (result.status === 'pulse' && keyPattern.test(result.key)) {
          const marker = markers.querySelector(`[data-brain-key="${result.key}"]`);
          if (marker) {
            marker.setAttribute('data-live-input','observed');
            scene?.pulseLive?.(result.key,true);
            setTimeout(() => {
              if (request.signal.aborted) return;
              marker.removeAttribute('data-live-input');
              scene?.pulseLive?.(result.key,false);
            },1800);
          }
          if (liveEvidence) {
            const member = membership.get(result.key)?.member;
            evidenceLane(liveEvidence,{events:[{kind:'neuron',description:member?.name || 'Zugeordneter Sensor'}],
                                       neuron:true,synapse:false,output:false});
          }
          liveStatus.textContent = 'Blauer Sensorimpuls beobachtet. Kein Regelablauf belegt.';
        } else if (result.status === 'device_pulse' && keyPattern.test(result.key)) {
          const marker = markers.querySelector(`[data-brain-key="${result.key}"]`);
          if (marker) {
            marker.setAttribute('data-live-output','observed');
            scene?.pulseLive?.(result.key,true,true);
            setTimeout(() => {
              if (request.signal.aborted) return;
              marker.removeAttribute('data-live-output');
              scene?.pulseLive?.(result.key,false,true);
            },1800);
          }
          if (liveEvidence) {
            const member = membership.get(result.key)?.member;
            evidenceLane(liveEvidence,{events:[{kind:'output_report',description:member?.name || 'Zugeordnetes Gerät'}],
                                       neuron:false,synapse:false,output:true});
          }
          liveStatus.textContent = 'Orange Gerätemeldung beobachtet. Auslöser und physische Wirkung sind nicht belegt.';
        } else if (result.status === 'trace_recorded' && keyPattern.test(result.selection)) {
          seen = result.selection;
          const url = 'api/v1/brain/reviewed-playback?'+new URLSearchParams({zone:key,selection:seen});
          const read = await fetch(url,{cache:'no-store',redirect:'error',
            signal:AbortSignal.any([request.signal,AbortSignal.timeout(27_000)])});
          if (!read.ok) throw Error();
          const receipt = await read.json();
          if (request.signal.aborted) return;
          const graph = receipt.status === 'current' && receipt.graph?.mode === 'recording' ? receipt.graph : null;
          const proof = graph && brainDecisionEvidence(graph);
          if (proof?.synapse) {
            showLiveRoute(proof);
            showLiveExplanation(liveExplain,key,seen,proof);
            liveStatus.textContent = 'Nativer Regelzweig gerade bestätigt. Gerätewirkung separat und hier nicht nachgewiesen.';
            if (liveEvidence) {
              evidenceLane(liveEvidence, proof);
            }
          }
        } else if (result.status !== 'waiting') throw Error();
        const cooldown = 500 - (Date.now() - pollStart);
        if (cooldown > 0) await new Promise(resolve => setTimeout(resolve, cooldown));
      }
      if (request.signal.aborted) return;
      stopLive();
      liveStatus.textContent = 'Live-Beobachtung nach einer Minute beendet. Du kannst sie erneut starten.';
    } catch {
      if (!request.signal.aborted) {
        stopLive();
        liveStatus.textContent = Date.now() >= deadline ? 'Live-Beobachtung nach einer Minute beendet. Du kannst sie erneut starten.' :
          'Live-Verbindung nicht verfügbar. Ob es Aktivität gab, ist unbekannt.';
      }
    }
  }
  liveButton?.addEventListener('click', () => {
    if (liveRequest) {
      stopLive();
      liveStatus.textContent = 'Live-Beobachtung pausiert. Du kannst sie erneut starten.';
    } else startLive(liveZone);
  });
  if (liveButton) {
    document.addEventListener('visibilitychange',() => {
      if (document.hidden && liveRequest) {
        stopLive();
        liveStatus.textContent = 'Live-Beobachtung pausiert. Du kannst sie erneut starten.';
      }
    });
  }

  reload.addEventListener('click', load);
  load();
})();
