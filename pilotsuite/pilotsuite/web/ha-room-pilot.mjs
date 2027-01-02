// Read-only room navigation over the qualified native room projection.
// No executor, no action/preview client, no helper/rule editor or persistence.
const exact = s => typeof s === 'string' && s.length > 0 && s.trim() === s;
const modules = Object.freeze({overview:'Übersicht',presence:'Anwesenheit',light:'Licht',
  sockets:'Steckdosen',sensors:'Sensoren',climate:'Raumklima',mood:'Musik & Szenen',
  more:'Geräte',rules:'Regeln',manage:'Helfer & Zuordnung',time:'Tageszeit'});
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
export function roomPilotModule(id){
  // Legacy setup destinations resolve to passive observation, never to an
  // editor. The local-only sockets key is not the old Schalthelfer alias.
  if(id==='lux')return 'sensors';
  if(id==='switches')return 'presence';
  if(id==='plan'||id==='learn')return 'rules';
  return own(modules,id)?id:'overview';
}
const matchesPilot=(zone,selection)=>exact(zone?.scope?.zone_id)&&exact(zone?.scope?.tag)&&
  selection?.zone_id===zone.scope.zone_id&&selection?.tag===zone.scope.tag;
// Enabled means writer quarantine, not room evidence or read authorization.
export const roomPilotEnabled=(zone,preferences)=>zone?.roomPilot===true||
  matchesPilot(zone,preferences?.roomPilot)||matchesPilot(zone,preferences?.roomPilotPending);
export const roomPilotReady=(zone,preferences)=>{
  const b=preferences?.roomPilotBinding,d=zone?.roomDashboard;
  return roomPilotEnabled(zone,preferences)&&!matchesPilot(zone,preferences?.roomPilotPending)&&b?.zone===zone&&!!d&&b.dashboard===d&&
    exact(b.ref)&&d.ref===b.ref&&scopeMatches(d.scope,zone.scope);
};
export const roomPilotOffered=zone=>zone?.roomCandidate===true;
// A note about incompatible *reported* native values, not another
// computed presence sensor, physical cause, or an automation proposal.
export function roomPresenceNotice(projection){
  const summary=projection?.summary?.presence,rooms=projection?.rooms;
  const native=summary?.native_state;
  if(summary?.mismatch!==true||!['on','off'].includes(native)||!Array.isArray(rooms)||!rooms.length)return '';
  const reliable=(r,state)=>r?.presence?.native_reference===true&&r.presence.coverage==='reported'&&r.presence.state===state;
  if(native==='off'&&rooms.some(r=>reliable(r,'on'))||
     native==='on'&&projection.complete===true&&rooms.every(r=>reliable(r,'off')))
    return 'Zonen- und Raummeldungen unterscheiden sich · Ursache offen.';
  return '';
}

// Recovery needs a locally known exact prior choice and a current admitted
// zone list. Never discover/guess a disappeared scope from a server error.
export function missingRoomPilotSelection(zones,preferences){
  if(!Array.isArray(zones)||!zones.length||preferences?.roomPilotPending?.busy)return null;
  const choices=[preferences?.roomPilot,preferences?.roomPilotPending].filter(x=>x!=null);
  if(!choices.length||choices.some(x=>!exact(x.zone_id)||!exact(x.tag)))return null;
  const [pair]=choices;
  if(choices.some(x=>x.zone_id!==pair.zone_id||x.tag!==pair.tag))return null;
  if(zones.some(z=>matchesPilot(z,pair)))return null;
  return Object.freeze({zone_id:pair.zone_id,tag:pair.tag});
}
const state=s=>s==='on'?'Belegt':s==='off'?'Frei gemeldet':'Offen';
const yesno=s=>s==='on'?'Ein':s==='off'?'Aus':'Offen';
const decimal=new Intl.NumberFormat('de-DE',{maximumFractionDigits:2});
const number=(n,unit)=>Number.isFinite(n)&&exact(unit)?decimal.format(n)+' '+unit:'Offen';

function scopeMatches(value,scope,area=null){
  return !!value&&!!scope&&['zone_id','revision','snapshot_id'].every(k=>exact(value[k])&&value[k]===scope[k])&&
    exact(value.label_id)&&value.label_id===scope.tag&&
    (area===null?(value.area_id===undefined||value.area_id===null):exact(area)&&value.area_id===area);
}
const unique=rows=>{
  if(!Array.isArray(rows)||!rows.every(exact)||new Set(rows).size!==rows.length)return null;
  return new Set(rows);
};
function model(zone,projection){
  if(projection?.schema!==1||!scopeMatches(projection.scope,zone.scope)||
     !Array.isArray(projection.rooms)||!Array.isArray(zone.discovery_areas))return null;
  const rows=zone.input?.deviceContent?.entity_metadata,links=zone.input?.scopeAliasInput?.preparation?.registry_member_links;
  if(!Array.isArray(rows)||!Array.isArray(links))return null;
  const byId=new Map(),byEntity=new Set(),linkMap=new Map();
  for(const link of links){
    if(!exact(link?.member_id)||linkMap.has(link.member_id))return null;
    linkMap.set(link.member_id,link);
  }
  for(const row of rows){
    if(!exact(row?.member_id)||!exact(row.entity_id)||!exact(row.domain)||row.snapshot_id!==zone.scope.snapshot_id||
       byId.has(row.member_id)||byEntity.has(row.entity_id))return null;
    const link=linkMap.get(row.member_id);
    if(link?.entity_id!==row.entity_id||link.stock_member?.id!==row.entity_id||
       row.member_id!=='registry:'+link.registry_row?.id)return null;
    byId.set(row.member_id,{row,value:link.stock_member});byEntity.add(row.entity_id);
  }
  const places=new Map(),seen=new Set();
  const collect=ids=>{
    const set=unique(ids);if(!set)return null;
    for(const id of set){if(!byId.has(id)||seen.has(id))return null;seen.add(id);}
    return [...set].map(id=>byId.get(id));
  };
  for(const r of projection.rooms){
    const area=r.scope?.area_id;
    if(!scopeMatches(r.scope,zone.scope,area)||!zone.discovery_areas.includes(area)||
       places.has(area)||!exact(r.name))return null;
    const entries=collect(r.member_ids);if(!entries)return null;
    // Rule rows arrive with verified program bindings; their storage Area
    // alone is not evidence of rule impact. All physical rows stay local.
    if(entries.some(({row})=>row.domain!=='automation'&&zone.parts?.get(row)!==area))return null;
    const local=new Set(r.member_ids);
    function qualified(metric,kind){
      if(metric?.member_id===null)return metric.status==='open'&&metric.entity_id===null;
      const e=byId.get(metric?.member_id);
      return local.has(metric?.member_id)&&e?.row.entity_id===metric.entity_id&&
        e.row.domain==='sensor'&&e.row.device_class===kind;
    }
    const p=r.presence;
    if(!p||!['on','off','unknown'].includes(p.state)||
       !Array.isArray(p.source_ids)||p.source_ids.some(id=>!local.has(id))||
       (p.member_id!==null&&!local.has(p.member_id))||
       (p.timer_id!=null&&!local.has(p.timer_id))||
       !qualified(r.temperature,'temperature')||!qualified(r.lux,'illuminance')||!qualified(r.humidity,'humidity'))return null;
    if(r.role==='dashboard'){
      const d=r.dashboard,types={timer:['timer',null],helper:['input_boolean',null],temperature:['sensor','temperature'],humidity:['sensor','humidity'],lux:['sensor','illuminance']};
      if(!d||!d.references||Object.keys(d.references).length!==5)return null;
      for(const [role,[domain,cls]] of Object.entries(types)){
        const refs=d.references[role];
        if(!Array.isArray(refs)||new Set(refs.map(x=>x.member_id)).size!==refs.length||refs.some(x=>{
          const row=byId.get(x?.member_id)?.row;return !row||!local.has(row.member_id)||row.entity_id!==x.entity_id||row.domain!==domain||
            (cls!==null&&row.device_class!==cls);
        }))return null;
      }
    }
    const observed=r.observed_program_refs??[];
    if(!Array.isArray(observed)||observed.some(p=>{
      const row=byId.get(p?.member_id)?.row;
      if(p?.kind!=='partial'||!row||row.entity_id!==p.entity_id||row.domain!=='automation'||
         !zone.programs?.some(n=>n.row===row&&n.startRevision===p.revision))return true;
      return [['input_member_ids','binary_sensor'],['helper_member_ids','input_boolean'],['timer_member_ids','timer'],['light_member_ids','light']].some(([key,domain])=>{
        const set=unique(p[key]);return !set||!set.size||[...set].some(id=>!local.has(id)||byId.get(id)?.row.domain!==domain);
      });
    }))return null;
    if(!Array.isArray(r.programs)||r.programs.some(program=>
      !local.has(program.member_id)||byId.get(program.member_id)?.row.entity_id!==program.entity_id||
      !['local','special'].includes(program.kind)||!zone.programs?.some(p=>p.row===byId.get(program.member_id)?.row&&p.startRevision===program.revision)))return null;
    places.set(area,{...r,entries});
  }
  const other=[];
  for(const r of projection.other_areas??[]){
    const area=r.scope?.area_id;
    if(!scopeMatches(r.scope,zone.scope,area)||!zone.discovery_areas.includes(area)||
       places.has(area)||other.some(item=>item.scope.area_id===area)||!exact(r.name)||r.role!=='unconfirmed')return null;
    const entries=collect(r.member_ids);if(!entries)return null;
    if(entries.some(({row})=>row.domain!=='automation'&&zone.parts?.get(row)!==area))return null;
    other.push({...r,entries});
  }
  const shared=collect(projection.shared_member_ids),unassigned=collect(projection.unassigned_member_ids);
  if(!shared||!unassigned||seen.size!==byId.size)return null;
  const signature=JSON.stringify([projection.scope,[...places].map(([id,r])=>[id,r.name,r.member_ids,
    r.presence.member_id,r.presence.timer_id,r.presence.source_ids,r.temperature.member_id,r.lux.member_id,r.humidity.member_id,
    r.programs.map(p=>[p.member_id,p.revision,p.kind]),r.observed_program_refs??[],r.dashboard?.references??null]),projection.shared_member_ids,projection.unassigned_member_ids,other.map(r=>[r.scope.area_id,r.name,r.member_ids])]);
  return {projection,places,byId,shared,unassigned,other,signature};
}

function rowsOf(room,module){
  const has=(e,...d)=>d.includes(e.row.domain);
  if(module==='overview'||module==='more')return room.entries;
  if(module==='presence'){
    const p=room.presence,refs=new Set([p.member_id,p.timer_id,...p.source_ids,
      ...(room.dashboard?.references?.timer??[]).map(r=>r.member_id),...(room.dashboard?.references?.helper??[]).map(r=>r.member_id)]);
    return room.entries.filter(e=>refs.has(e.row.member_id)||
      has(e,'binary_sensor')&&['occupancy','presence','motion'].includes(e.row.device_class));
  }
  if(module==='light')return room.entries.filter(e=>has(e,'light'));
  if(module==='sockets')return room.entries.filter(e=>has(e,'switch'));
  if(module==='sensors')return room.entries.filter(e=>has(e,'sensor','binary_sensor'));
  if(module==='climate')return room.entries.filter(e=>has(e,'climate','fan','humidifier')||
    has(e,'sensor')&&['temperature','humidity'].includes(e.row.device_class));
  if(module==='mood')return room.entries.filter(e=>has(e,'media_player','scene'));
  if(module==='rules'||module==='time')return room.entries.filter(e=>has(e,'automation','script'));
  if(module==='manage')return room.entries.filter(e=>has(e,'input_boolean','input_number','number','input_select','timer'));
  return [];
}

export function mountRoomPilot({panel,zone,view,devices=[],project,current=()=>true,visit,format}){
  const doc=panel.ownerDocument;
  let active=null,selected=null,module='overview',updates=[],returnFrom=null,externalReturn=null;
  const alive=()=>current()&&panel.isConnected;
  const get=()=>{try{return model(zone,project(zone));}catch{return null;}};
  const add=(parent,tag,text='',cls='')=>{
    const el=doc.createElement(tag);el.textContent=text;if(cls)el.className=cls;parent.append(el);return el;
  };
  const button=(parent,text,key,fn)=>{
    const el=add(parent,'button',text);el.type='button';el.dataset.roomPilotNav=key;
    el.onclick=()=>{if(alive()&&el.isConnected)fn(el);};
    return el;
  };
  const focus=el=>{
    if(!el?.isConnected)return false;
    return visit?.(el)??(el.focus(),true);
  };
  const dynamic=(parent,getter,cls='ps-z-meta')=>{
    const el=add(parent,'p','',cls);
    updates.push({el,getter});
    return el;
  };
  const update=()=>{
    for(const {el,getter} of updates){
      let value='Offen';try{value=getter(active)??'Offen';}catch{}
      if(el.textContent!==value)el.textContent=value;
    }
  };
  const lookup=key=>[...panel.querySelectorAll('[data-room-pilot-nav]')].find(el=>el.dataset.roomPilotNav===key);
  const local=(area,id,origin=null,retain=false)=>{
    const next=get();
    if(!next||next.signature!==active?.signature){
      active=next;selected=null;module='overview';returnFrom=externalReturn=null;render();
      return false;
    }
    active=next;
    if(!active.places.has(area))return false;
    if(!retain&&selected===null&&origin)returnFrom=origin.dataset.roomPilotNav??null;
    selected=area;module=roomPilotModule(id);render();
    focus(panel.querySelector('h3'));return true;
  };
  const aggregate=(id,focusReturn=false)=>{
    active=get();selected=null;module=roomPilotModule(id);render();
    const target=focusReturn&&returnFrom?lookup(returnFrom):null;
    if(target||!focusReturn)focus(target??panel.querySelector('h3'));
    else focus(panel.querySelector('h3'));
    returnFrom=null;return true;
  };
  const roomLinks=(parent,id)=>{
    const bar=add(parent,'div','','ps-z-actions');
    for(const [area,r] of active.places)button(bar,r.name+' · '+modules[id],'tile:'+id+':'+area,b=>local(area,id,b));
    if(!active.places.size)add(bar,'small','Keine bestätigte physische Raumzuordnung.','ps-z-meta');
  };
  const roomMetric=(r,kind)=>{
    const m=r[kind];
    const label=m?.status==='reported'?number(m.value,m.unit):'Keine belegte Messung';
    const coverage=m?.coverage&&Number.isInteger(m.coverage.reported)&&Number.isInteger(m.coverage.total);
    const grouped=coverage||['group','min_max'].includes(zone.platforms?.get(m?.member_id));
    return label+(coverage?' · '+m.coverage.reported+'/'+m.coverage.total+' Quellen':'')+
      (grouped?' · HA-Sammelwert beim Einlesen'+(coverage?'':' · Quellabdeckung offen'):'')+(m?.stale===true?' · Nicht neu verifiziert':'');
  };
  const reading=entry=>{
    if(!entry||!entry.value||!exact(entry.value.state)||
       ['unknown','unavailable'].includes(entry.value.state))return 'Offen';
    if(['light','switch','input_boolean'].includes(entry.row.domain))return yesno(entry.value.state);
    return zone.cardReadings?.get(entry.row)??format?.(entry.value)??entry.value.state;
  };
  const record=(box,entry)=>{
    const {row}=entry;
    const card=add(box,'article','','ps-z-item');card.dataset.roomPilotMember=row.member_id;
    add(card,'strong',row.label??row.entity_id);
    dynamic(card,m=>reading(m.byId.get(row.member_id)));
    add(card,'small',row.entity_id,'ps-z-meta');
    if(['group','min_max'].includes(zone.platforms?.get(row.member_id)))add(card,'small','HA-Sammelwert beim Einlesen','ps-z-meta');
    const room=selected!==null?active.places.get(selected):null;
    if(room&&module==='presence'){
      const id=row.member_id,p=room.presence;
      add(card,'small',p.source_ids.includes(id)?'Belegte lokale Quelle':id===p.member_id?(p.native_reference?'Native Raummeldung laut Dashboard':'Belegter Raummeldehelfer'):
        id===p.timer_id?'Belegter lokaler Timer (nur Zustand)':
        ['timer','helper'].some(k=>room.dashboard?.references?.[k]?.some(r=>r.member_id===id))?'Nativer Dashboard-Verweis · Regellogik offen':'Native Meldung · Rolle offen','ps-z-meta');
    }
    if(room&&module==='rules'&&!room.programs.some(p=>p.member_id===row.member_id))
      add(card,'small','Regelbezug offen · keine Übernahme','ps-z-meta');
  };
  const list=(box,entries)=>{
    if(!entries.length){add(box,'p','Keine verlässlich lokal zugeordneten Entitäten. Bestand prüfen.','ps-z-meta');return;}
    const source=new Map(entries.map(e=>[e.row,e]));
    for(const device of devices){
      const members=(device.members??[]).filter(row=>source.has(row));
      if(!members.length)continue;
      const group=add(box,'details','','ps-zone-device');
      group.open=entries.length<=8;
      add(group,'summary',(device.label??'Gerät')+' · '+members.length+' Entitäten');
      for(const row of members){record(group,source.get(row));source.delete(row);}
    }
    if(source.size){
      const rest=add(box,'details','','ps-zone-device');rest.open=entries.length<=8;
      add(rest,'summary','Einzelne Entitäten · '+source.size);
      for(const entry of source.values())record(rest,entry);
    }
  };
  function tile(root,id){
    const box=add(root,'section','','ps-z-item');
    add(box,'h4',modules[id]);
    if(id==='presence'){
      dynamic(box,m=>'Sammelmeldung in HA · '+state(m.projection.summary?.presence?.native_state),'ps-z-value');
      add(box,'small','Nativer Sammelsensor · '+zone.scope.anchor,'ps-z-meta');
      add(box,'small','Keine eigenen Quellen oder Parameter im Gesamt.','ps-z-meta');
      const note=dynamic(box,m=>{const text=roomPresenceNotice(m.projection);note.hidden=!text;return text;});
      note.hidden=true;

    }else if(id==='light'){
      dynamic(box,m=>{
        const l=m.projection.summary?.lights;return l&&[l.on,l.off,l.unknown,l.unclassified].every(n=>Number.isSafeInteger(n)&&n>=0)?
          (l.on+l.off+l.unknown)+' einzelne Leuchten · '+l.on+' ein · '+l.unknown+' offen'+(l.unclassified?' · '+l.unclassified+' nicht klassifiziert':''):'Einzellichtbestand offen';
      },'ps-z-value');
    }else if(id==='climate'){
      dynamic(box,m=>{
        const t=m.projection.summary?.temperature;
        if(m.projection.metrics_current===false)return 'Raumwert-Abdeckung nicht mehr verifiziert';
        if(!t||!Number.isSafeInteger(t.reported)||!Number.isSafeInteger(t.total)||t.total!==m.places.size)return 'Raumwerte offen';
        if(t.status==='reported'&&t.coverage_open===false&&t.reported===t.total&&t.total>0&&Number.isFinite(t.value)&&exact(t.unit)){
          return (t.total===1?'':'Ø ')+number(t.value,t.unit)+' · '+t.reported+'/'+t.total;
        }
        // Never show a partial mean. The actual individual sites follow.
        return 'Kein Gesamtmittel · '+t.reported+'/'+t.total+' Räume mit Messwert'+(t.coverage_open===true?' · Raumabdeckung offen':'');
      },'ps-z-value');
      for(const [area,r] of active.places)dynamic(box,m=>r.name+' · '+roomMetric(m.places.get(area),'temperature'));
      add(box,'small','Letzte HA-Werte · Messzeiten können abweichen','ps-z-meta');
    }else if(id==='sensors'){
      for(const [area,r] of active.places){
        dynamic(box,m=>r.name+' · Helligkeit '+roomMetric(m.places.get(area),'lux'));
        dynamic(box,m=>r.name+' · Luftfeuchte '+roomMetric(m.places.get(area),'humidity'));
      }
      dynamic(box,m=>{const h=m.projection.summary?.humidity;if(m.projection.metrics_current===false)return 'Feuchteabdeckung nicht mehr verifiziert';return h?.status==='reported'&&h.coverage_open===false&&h.reported===h.total&&h.total>0&&h.total===m.places.size?'Luftfeuchte '+(h.total===1?'':'Ø ')+number(h.value,h.unit)+' · '+h.reported+'/'+h.total:
        'Kein Gesamtmittel der Luftfeuchte · '+(h?.reported??0)+'/'+m.places.size+' Räume mit Messwert';});
      add(box,'small','Letzte HA-Werte · Messzeiten können abweichen','ps-z-meta');
    }else if(id==='sockets'){
      dynamic(box,m=>{
        const all=[...m.places.values()].flatMap(r=>rowsOf(r,'sockets'));
        return all.length+' lokal zugeordnete Schalter · '+all.filter(e=>e.value.state==='on').length+' ein';
      });
    }
    roomLinks(box,id);
  }
  function render(){
    if(!alive())return;
    panel.replaceChildren();panel.dataset.roomPilot='read-only';panel.dataset.active=module;
    updates=[];
    if(!active){
      const h=add(panel,'h3','Teilbereiche · Zuordnung offen');h.id='ps-module-heading';h.tabIndex=-1;
      add(panel,'p','Teilräume derzeit nicht eindeutig belegt. Keine Konfiguration oder Regelübernahme. Bestand neu prüfen.','ps-z-meta');
      return;
    }
    const room=selected!==null?active.places.get(selected):null;
    if(selected!==null&&!room){selected=null;module='overview';return render();}
    const title=add(panel,'h3',(room?room.name:zone.title??zone.name)+' · '+(room?modules[module]:module==='presence'?'Anwesenheit gesamt':modules[module]));
    title.id='ps-module-heading';title.tabIndex=-1;
    add(panel,'small',room?'Teilraum · Nur lesen. Lokale Zuordnung wird angezeigt, nicht geändert.':'Gesamt · Nur Beobachtungen und abgeleitete Werte.','ps-z-meta');
    if(active.projection.role_confirmation==='native-dashboard')
      add(panel,'small',room?'Raumzuordnung aus dem bestätigten nativen Dashboard.':'Raumstruktur aus dem bestätigten nativen Dashboard · '+active.places.size+' Räume.','ps-z-meta');
    const nav=add(panel,'div','','ps-z-tabs ps-room-pilot-tabs');
    nav.setAttribute('role','group');nav.setAttribute('aria-label','Teilbereiche');
    const total=button(nav,'Gesamt','total',()=>aggregate(module,true));
    total.setAttribute('aria-current',selected===null?'page':'false');
    for(const [area,r] of active.places){
      const b=button(nav,r.name,'room:'+area,origin=>local(area,module==='overview'?'more':module,origin,selected!==null));
      b.setAttribute('aria-current',selected===area?'page':'false');
    }
    const tabs=add(panel,'div','','ps-z-tabs');
    tabs.setAttribute('role','group');tabs.setAttribute('aria-label',room?'Lokale Module':'Zonenstatus');
    const allowed=room?Object.keys(modules).filter(id=>id!=='overview'):module==='presence'?['overview','presence']:['overview','presence','light','sockets','sensors','climate'];
    for(const id of allowed){
      const b=button(tabs,modules[id],'module:'+id,()=>room?local(room.scope.area_id,id,null,true):aggregate(id));
      b.setAttribute('aria-pressed',String(module===id));
    }
    if(externalReturn)button(panel,'Zum Ausgangspunkt zurück','external-back',()=>{
      const back=externalReturn;externalReturn=null;back();
    });
    if(!room){
      const root=add(panel,'div','','ps-z-grid ps-room-pilot-grid'+(module==='overview'?'':' ps-room-pilot-single'));
      if(module==='overview')for(const id of ['presence','light','sockets','sensors','climate'])tile(root,id);
      else if(allowed.includes(module))tile(root,module);
      else {add(root,'p','Diese Aufgabe gehört in einen konkreten Raum.','ps-z-meta');roomLinks(root,module);}
      // The direct aggregate presence route has only the two status reads
      // and qualified room links, no other inventory/configuration view.
      if(module==='presence')return update();
      if(active.shared.length||active.unassigned.length||active.other.length){
        const groups=add(panel,'div','','ps-z-list');
        for(const [label,entries] of [['Gemeinsame Zuordnungen',active.shared],...active.other.map(r=>[r.name+' · Raumrolle offen',r.entries]),['Raumbezug offen · prüfen',active.unassigned]]){
          const part=add(groups,'details','','ps-helper-set');
          add(part,'summary',label+' · '+entries.length);
          add(part,'small','Keine lokale Bedien- oder Übernahmezuordnung.','ps-z-meta');list(part,entries);
        }
      }
      return update();
    }
    const area=room.scope.area_id;
    if(module==='presence'){
      dynamic(panel,m=>'Raummeldung · '+state(m.places.get(area).presence.state)+(m.places.get(area).presence.native_reference?' · Native Dashboard-Referenz':''),'ps-z-value');
      add(panel,'p','Vorhandene lokale Melder, Helfer und Fristen werden nur gelesen. Keine Änderung.','ps-z-meta');
    }
    if(module==='sensors'||module==='climate'){
      dynamic(panel,m=>'Lokale Temperatur · '+roomMetric(m.places.get(area),'temperature'));
      dynamic(panel,m=>'Lokale Luftfeuchte · '+roomMetric(m.places.get(area),'humidity'));
      if(module==='sensors')dynamic(panel,m=>'Lokale Helligkeit · '+roomMetric(m.places.get(area),'lux')+' · Keine Werte aus anderen Räumen.');
    }
    if(module==='rules'||module==='time'||module==='presence'||module==='light'){
      const programs=add(panel,'details','','ps-helper-set');
      const partialCount=(room.observed_program_refs??[]).filter(p=>!room.programs.some(r=>r.member_id===p.member_id)).length;
      add(programs,'summary','Belegte lokale Regelpfade · '+room.programs.length+(partialCount?' · Partielle Bezüge · '+partialCount:''));
      for(const p of room.programs)add(programs,'p',p.entity_id+(p.kind==='special'?' · Sonderregel':''),'ps-z-meta');
      for(const p of room.observed_program_refs??[])if(!room.programs.some(r=>r.member_id===p.member_id))
        add(programs,'p',p.entity_id+' · Partieller Konfigurationsbezug, vollständige Logik/Wirkung offen.','ps-z-meta');
      if(!room.programs.length&&!room.observed_program_refs?.length)add(programs,'p','Regelbezug offen. Keine Übernahme anbieten.','ps-z-meta');
    }
    const entries=rowsOf(room,module);
    add(panel,'h4','Lokale Entitäten · '+entries.length);
    list(panel,entries);update();
  }
  function refresh(){
    if(!alive())return;
    const next=get(),changed=next?.signature!==active?.signature;
    active=next;
    if(changed){
      selected=null;module='overview';returnFrom=externalReturn=null;render();
    }else if(!active){if(!panel.querySelector('h3'))render();}
    else update();
  }
  function showOverall(id,move=false){
    if(!alive())return false;
    active=get();selected=null;module=roomPilotModule(id);returnFrom=externalReturn=null;render();
    if(move)focus(panel.querySelector('h3'));return !!active;
  }
  const qualify=scope=>{
    const m=get();if(!m)return false;
    const area=scope?.area_id??null;
    return scopeMatches(scope,zone.scope,area)&&(area===null||m.places.has(area));
  };
  function openScoped(scope,id,origin,back){
    if(!alive()||!origin?.isConnected||!qualify(scope))return false;
    active=get();externalReturn=typeof back==='function'?back:null;returnFrom=null;
    const area=scope.area_id??null;
    if(area===null){selected=null;module=roomPilotModule(id);render();return focus(panel.querySelector('h3'));}
    return local(area,id,null,true);
  }
  return {showOverall,refresh,qualify,openScoped,focus:()=>focus(panel.querySelector('h3'))};
}
