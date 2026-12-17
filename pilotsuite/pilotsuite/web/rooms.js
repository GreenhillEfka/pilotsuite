/* #246 · native overview. No local membership, grants or service calls. */
window.PilotSuiteRooms = (() => {
  const node=(tag,text='',cls='')=>{const el=document.createElement(tag);el.className=cls;el.textContent=text;return el};
  const types={light:'Licht',switch:'Schalter',fan:'Ventilator',media_player:'Medien',sensor:'Messwert',binary_sensor:'Sensor',climate:'Klima',cover:'Abdeckung',vacuum:'Reinigung',timer:'Timer',input_number:'Helfer'};
  const labels={on:'Ein',off:'Aus',playing:'Wiedergabe',idle:'Bereit',paused:'Pausiert',open:'Offen',closed:'Geschlossen',active:'Läuft'};
  const issues={unknown:'Zustand unbekannt',missing:'Keine Rückmeldung',unavailable:'Offline · nicht erreichbar',unsupported:'Kein typisierter Messwert'};
  const direct=e=>e.relations.some(r=>r.kind==='native_membership');
  const part=e=>e.relations.some(r=>r.kind==='device_part');
  function present(e){
    const r=e.reading||e.device_part_reading, s=e.reading_status||e.device_part_reading_status;
    if(e.disabled)return 'Deaktiviert';
    if(!r||s!=='reported')return issues[s]||'Zuordnung unklar';
    let value=labels[r.state]??r.state;
    if(e.id.startsWith('binary_sensor.'))value=({on:'Aktiv',off:'Inaktiv'})[r.state]||value;
    if(r.unit)value+=` ${r.unit}`;
    if(r.temperature_unit){if(r.current_temperature!=null)value+=` · Ist ${r.current_temperature} ${r.temperature_unit}`;if(r.temperature!=null)value+=` · Soll ${r.temperature} ${r.temperature_unit}`;}
    return value;
  }
  function control(z,e){
    if(!e.native_review)return null;
    const link=node('a','Bedienen ↗','ps-room-review');
    const url=new URL('/pilotsuite-zone',location.origin);url.searchParams.set('zone',z.anchor_id);url.searchParams.set('device',e.id);
    link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';link.setAttribute('aria-label',`${e.name} in Home Assistant prüfen`);return link;
  }
  function reason(e){
    if(e.disabled)return 'In Home Assistant deaktiviert';
    if(!direct(e))return part(e)?'Geräteteil · nicht direkt zugeordnet':'Zuordnung nicht eindeutig';
    if(e.reading_status!=='reported')return issues[e.reading_status]||'Kein bestätigter Zustand';
    if(e.id.startsWith('sensor.')||e.id.startsWith('binary_sensor.'))return 'Nur Anzeige · Sensor';
    return e.review_reason||'Nur Anzeige · keine bestätigte Bedienfunktion';
  }
  function render(data,linkTo,selected){
    const host=node('section','','ps-rooms');host.setAttribute('aria-label','Zonen und Geräte');
    const top=node('div','','ps-room-top');top.append(node('small','HABITUS'),node('h2','Zonen und Geräte'),node('p','Wähle eine Zone für Geräte und Zustände. Zum Schalten prüft Home Assistant deine Freigabe.'));
    const grid=node('div','','ps-room-grid'),nav=node('nav'),main=node('section');nav.setAttribute('aria-label','Zonenauswahl');main.tabIndex=-1;
    nav.append(node('h3','Alle Zonen'),node('p',`${data.items.length} Zonenanker · ${new Date(data.observed_at).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})} Uhr`));
    const buttons=new Map();let active;
    function choose(z,button,focus){
      active?.removeAttribute('aria-current');active=button;button.setAttribute('aria-current','true');host.dataset.chosen=z.anchor_id;
      main.replaceChildren();const back=node('button','← Alle Zonen','ps-room-back');back.type='button';back.onclick=()=>{delete host.dataset.chosen;button.focus()};main.append(back);
      main.append(node('h3',z.name));const full=linkTo('Zuordnung und Regeln',z.anchor_id,null,true);main.append(full);
      const p=z.physical_inventory;
      if(!z.native_anchor_valid||!z.covered_area_ids?.length||z.status==='ambiguous')main.append(node('p','Zuordnung unklar. Bitte Anker und Zonenlabel in HA prüfen.'));
      else if(p?.status!=='current')main.append(node('p','Gerätebestand nicht vollständig lesbar. Bitte neu lesen.'));
      else{
        const areas=new Map([[z.area_id,z.area_name||z.name],...(z.covered_subareas||[]).map(a=>[a.area_id,a.name])]);
        const groups=new Map(),devices=new Map(p.devices.map(d=>[d.id,d]));
        const rows=p.entities.filter(e=>e.id!==z.anchor_id&&(direct(e)||part(e)||e.relations.some(r=>r.kind==='unresolved_label_context')));
        for(const e of [...p.devices.filter(d=>direct(d)),...rows]){
          const name=areas.get(e.area_id)||'Weitere Zuordnungen';if(!groups.has(name))groups.set(name,[]);groups.get(name).push(e);
        }
        if(!groups.size)main.append(node('p','Keine bestätigten Geräte oder Entitäten. Bereichsnachbarn werden nicht übernommen.'));
        for(const [name,entries] of groups){
          const section=node('section');section.append(node('h4',name));main.append(section);
          for(const e of entries){
            const device=devices.get(e.id)===e,domain=e.id.split('.')[0];
            const row=node('div','','ps-room-item'),info=node('div'),action=node('div','','ps-room-value');row.dataset.member=e.id;
            const parent=devices.get(e.device_id);info.append(node('strong',e.name));const type=device?'Gerät':`${types[domain]||domain}${parent&&direct(parent)?' · '+parent.name:''}`;if(type!==e.name)info.append(node('small',type));
            if(device)action.append(node('small',e.disabled?'Deaktiviert':'Gerätezuordnung'));
            else {action.append(node('b',present(e)));const link=control(z,e);if(link)action.append(link);else if(reason(e)!==present(e))info.append(node('small',reason(e)));}
            row.append(info,action);section.append(row);
          }
        }
      }
      if(focus)main.focus();
    }
    for(const z of data.items){
      const b=node('button','','ps-room-tile');b.type='button';b.dataset.room=z.anchor_id;
      const ok=z.native_anchor_valid&&z.covered_area_ids?.length&&z.status!=='ambiguous';
      const p=z.physical_inventory,count=p?.status==='current'?p.entities.filter(e=>e.id!==z.anchor_id&&direct(e)).length:null;
      const status=!ok?'Zuordnung prüfen':count===null?'Bestand unvollständig':`${count} direkt zugeordnet`;
      const label=node('span');label.append(node('strong',z.name),node('small',status));b.append(label,node('span','→'));b.onclick=()=>choose(z,b,true);nav.append(b);buttons.set(z.anchor_id,b);
    }
    main.append(node('h3','Zone auswählen'),node('p','Hier erscheinen Teilbereiche, Geräte und Messwerte.'));grid.append(nav,main);host.append(top,grid);
    const current=data.items.find(z=>z.anchor_id===selected);if(current)choose(current,buttons.get(selected),false);
    return host;
  }
  return {render,control,reason};
})();
