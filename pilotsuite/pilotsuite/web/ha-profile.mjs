// Only stars can cross a direct action refresh or an explicit label review.
import {cardLabels} from './ha-member.mjs';
export const colorChannels=Object.freeze({hs:[360,100],xy:[1,1],rgb:[255,255,255],rgbw:[255,255,255,255],rgbww:[255,255,255,255,255]});

const rows=z=>z.input.deviceContent.entity_metadata;
const ready=new Set(['playing','paused','buffering']);
const derived=new Set(['template','integration','utility_meter','derivative','filter','statistics','group','min_max','trend','average']);
const registry=/^registry:[a-f0-9]{32}$/;
export function memberIndex(zones){
  const found=new Map();
  found.discoveryZones=zones.map(z=>({zone:z.scope.zone_id,title:z.title,snapshot:z.scope.snapshot_id,
    anchor:z.scope.anchor,areas:z.discovery_areas}));
  for(const z of zones)for(const m of rows(z)){
    if(!found.has(m.entity_id))found.set(m.entity_id,[]);
    found.get(m.entity_id).push({member:m.member_id,zone:z.scope.zone_id,title:z.title,
      snapshot:m.snapshot_id,device:m.device_id});
  }
  return found;
}
export function catalogMatch(id,row,index){
  if(!index||!registry.test(row.member??''))return ['unknown','Zuordnung offen'];
  const matches=index.get(id)??[];
  if(!matches.length)return ['outside','Keine bestätigte Zuordnung in der Ansicht'];
  if(matches.some(m=>m.member!==row.member)||new Set(matches.map(m=>m.zone)).size!==matches.length)
    return ['conflict','Identität geändert oder nicht eindeutig'];
  return [matches.length===1?'single':'shared',matches.map(m=>m.title).join(' · ')];
}
// Compare the optional catalog evidence with this mounted index only.
// A hint never adds an entity to the member index or changes an HA label.
export function assignmentHints(entries,index){
  const out=new Map(),zones=index?.discoveryZones;
  const key=s=>typeof s==='string'&&s.length>0&&s.trim()===s;
  if(!zones?.length||!zones.every(z=>key(z.zone)&&key(z.title)&&key(z.snapshot)&&z.snapshot===zones[0].snapshot)||
    new Set(zones.map(z=>z.zone)).size!==zones.length)return out;
  const owners=new Map(),anchors=new Set(zones.map(z=>z.anchor)),catalog=Object.entries(entries);
  function claim(member,id){
    if(typeof member==='string'&&registry.test(member))
      owners.set(member,owners.has(member)&&owners.get(member)!==id?null:id);
  }
  for(const [id,row] of catalog)claim(row?.member,id);
  for(const [id,links] of index)for(const link of links)claim(link.member,id);
  const known=(id,row)=>row&&owners.get(row.member)===id&&!anchors.has(id)&&
    /^[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}$/.test(id)&&catalogMatch(id,row,index)[0]!=='conflict'&&
    (index.get(id)??[]).every(l=>l.snapshot===zones[0].snapshot&&
      (!Object.hasOwn(row,'device_id')||row.device_id===l.device));
  const devices=new Map();
  for(const [id,links] of index){
    const row=entries[id];
    if(!known(id,row)||!key(row.device_id))continue;
    if(!devices.has(row.device_id))devices.set(row.device_id,new Map());
    const peers=devices.get(row.device_id);
    for(const l of links)if(!peers.has(l.zone))peers.set(l.zone,id);
  }
  for(const [id,row] of catalog){
    if(!known(id,row))continue;
    const matches=index.get(id)??[],hints=[];
    for(const {zone,title,areas} of zones){
      if(matches.some(l=>l.zone===zone))continue;
      const peer=devices.get(row.device_id)?.get(zone)??null;
      const area=key(row.area_id)&&Array.isArray(areas)&&areas.includes(row.area_id)?row.area_id:null;
      if(peer||area)hints.push({zone,title,peer,area});
    }
    if(hints.length)out.set(id,hints);
  }
  return out;
}
export const isDerivedOrigin=platform=>derived.has(platform);
export function originText(platform,unit){
  const kind=['W','kW','MW','mW'].includes(unit)?'Leistung':
    ['Wh','kWh','MWh','J','kJ','MJ'].includes(unit)?'Energie':'Messwert';
  const source=/^[a-z0-9_]{1,60}$/.test(platform??'')?platform:null;
  return kind+' · '+(source?'HA-Integration '+source:'Quelle unbekannt')+' · '+
    (isDerivedOrigin(source)?'abgeleiteter Wert, Ausgangsquelle ungeprüft':'Unabhängigkeit unbekannt')+
    (kind==='Leistung'?'. Momentaufnahme, kein Verbrauch.':kind==='Energie'?'. Kein Verbrauch für einen bestimmten Zeitraum abgeleitet.':'');
}
export function mediaOptions(state,a){
  const out={},f=a?.supported_features;
  if(!ready.has(state)||!Number.isSafeInteger(f)||f<0||f>0x7fffffff||
    ['restored','assumed_state'].some(k=>Object.hasOwn(a,k)&&a[k]!==false))return out;
  if((f&4)&&Number.isFinite(a.volume_level)&&a.volume_level>=0&&a.volume_level<=1)out.level=a.volume_level;
  if((f&8)&&typeof a.is_volume_muted==='boolean')out.muted=a.is_volume_muted;
  const modes=a.sound_mode_list;
  if((f&65536)&&Array.isArray(modes)&&modes.length>0&&modes.length<=40&&
    modes.every(x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=80)&&new Set(modes).size===modes.length)
    out.modes=modes.slice();
  if(state==='playing'&&(f&1))out.transport='media_pause';
  if(state==='paused'&&(f&16384))out.transport='media_play';
  return out;
}

function el(root,tag,text='',cls=''){
  const node=root.ownerDocument.createElement(tag);
  node.textContent=text;
  if(cls)node.className=cls;
  root.append(node);
  return node;
}

// Only HA's declared dashboard pages are destinations. All metadata stays text.
const communicationPages=[
  ['nachrichtenstudio','Nachrichtenstudio','Nachricht vorbereiten'],
  ['rueckmeldungen','Rückmeldungen','Versand im Journal nachsehen'],
  ['profile','Sprachprofile','Profile für die Sprachausgabe ansehen'],
  ['zonen','Habituszonen','Ausgabe nach Zone ansehen'],
  ['nachrichten-wegweiser','Nachrichten-Wegweiser'],['uebersicht','Übersicht'],
  ['stimmen','Stimmen'],['geraete','Geräte'],['haushalt','Haushalt'],
  ['ausgabe-einstellungen','Ausgabe-Einstellungen'],['ereignisse','Ereignisse'],
  ['dokumentation','Dokumentation'],['multimedia','Multimedia'],
  ['rueckmeldungen-hilfe','Hilfe zu Rückmeldungen']
];

const quietTimeLabels=new Map([
  ['input_datetime.habituszonen_ruhe_ab','Ruhe ab'],
  ['input_datetime.habituszonen_ruhe_bis','Ruhe bis']
]);

export function communicationDesk(host,data,addSharedProfile){
  host.replaceChildren();
  const box=el(host,'div','','ps-communication');
  const pages=new Set(Array.isArray(data?.pages)?data.pages:[]);
  const links=communicationPages.filter(([page])=>pages.has(page));
  if(!links.length)el(box,'small','Keine Seiten für die Sprachausgabe gemeldet.');
  else if(!addSharedProfile)el(box,'small','Die Links öffnen Home Assistant in einem neuen Tab.');
  function destinations(parent,items,cls='ps-communication-primary'){
    const group=el(parent,'div','',cls);
    for(const [page,label,hint] of items){
      const a=el(group,'a',hint?'':label);
      a.setAttribute('href','/dashboard-sprachausgabe/'+page);
      a.setAttribute('target','_blank');
      a.setAttribute('rel','noopener noreferrer');
      a.setAttribute('referrerpolicy','no-referrer');
      if(hint){
        el(a,'strong',label);
        el(a,'span',hint);
      }
      if(page==='nachrichtenstudio')a.className='ps-communication-compose';
    }
  }

  const entries=rows=>Array.isArray(rows)?rows.filter(row=>typeof row?.label==='string'&&row.label.trim()):[];
  function list(parent,rows,isSetting=false){
    const dl=el(parent,'dl','',isSetting?'ps-communication-settings':'');
    for(const {label,value,unit,id} of rows){
      const role=isSetting&&quietTimeLabels.get(id);
      const title=role&&label!==id&&label!==role?role+' · '+label:role||label;
      const item=el(dl,'div'),name=el(item,'dt',title);
      if(isSetting&&typeof id==='string')name.title=id;
      const valid=Number.isFinite(value)||(typeof value==='string'&&value.trim());
      const suffix=isSetting&&typeof unit==='string'&&unit.trim()?' '+unit.trim():'';
      el(item,'dd',value==='unknown'?'Unbekannt':value==='unavailable'?'Nicht verfügbar':
        valid?String(value)+suffix:'Keine Meldung');
    }
  }
  const messages=links.filter(([page])=>page==='nachrichtenstudio'||page==='rueckmeldungen');
  const channels=entries(data?.channels),speakers=entries(data?.speakers);
  const catalogs=[['Kanäle',channels],['Sprecher',speakers]]
    .filter(([,rows])=>rows.length);
  if(messages.length||catalogs.length){
    const studio=el(box,'section','','ps-communication-studio');
    el(studio,'h4','Nachrichten');
    if(messages.length)destinations(studio,messages);
    if(pages.has('nachrichtenstudio')){
      el(studio,'p','Absender hier nicht angegeben. Ziel, Kanäle und Ablauf prüfst du vor der Freigabe im Studio. Auch ein bestätigter Versand belegt keine Zustellung.');
      if(!channels.length)el(studio,'small','Keine Kanalauswahl gemeldet.');
      if(!speakers.length)el(studio,'small','Keine Sprecherauswahl gemeldet.');
    }
    if(catalogs.length){
      const options=el(studio,'div','','ps-communication-options');
      for(const [title,rows] of catalogs){
        const group=el(options,'details');
        el(group,'summary',title+' · '+rows.length);
        list(group,rows);
      }
    }
  }
  const profiles=links.filter(([page])=>page==='profile'||page==='zonen');
  const settings=entries(data?.settings);
  if(profiles.length||settings.length){
    const house=el(box,'section','','ps-communication-house');
    const header=el(house,'div','','ps-communication-heading');
    el(header,'h4','Zonenübergreifende Einstellungen');
    if(data.zone_profile===true&&pages.has('zonen'))addSharedProfile?.(header);
    if(profiles.length)destinations(house,profiles);
    if(settings.length)list(house,settings,true);
  }
  const other=links.filter(([,,hint])=>!hint);
  if(other.length){
    const more=el(box,'details','','ps-communication-more');
    el(more,'summary','Weitere HA-Seiten · '+other.length);
    destinations(more,other,'ps-communication-links');
  }
}

function action(box,text,fn){
  const b=el(box,'button',text);
  b.type='button';
  b.onclick=()=>{if(b.isConnected)fn(b);};
  return b;
}
export function discovery(panel,entries,readIndex,pick,current){
  if(!panel)return;
  panel.replaceChildren();
  panel.open=false;
  el(panel,'summary','Zonenzuordnungen prüfen');
  el(panel,'p','Vergleich mit der aktuellen Zonenansicht. Auch ausgeblendete Geräte können fehlen. Nur in Home Assistant geänderte Labels werden nach „Zonen aktualisieren“ sichtbar.');
  el(panel,'p','„Zuordnungsvorschläge“ zeigt weitere mögliche Zonen anhand desselben Geräts oder eines zugeordneten HA-Bereichs. Es wird nichts geändert.');
  const filter=el(el(panel,'label','Status'),'select');
  for(const [key,name] of [['outside','Ohne sichtbare Zuordnung'],['suggestions','Zuordnungsvorschläge'],['shared','Mehrere Zonen'],['single','Eine Zone'],
    ['conflict','Abweichende Identität'],['unknown','Ungeklärt']])el(filter,'option',name).value=key;
  const field=el(el(panel,'label','Nach Name oder Entitäts-ID filtern'),'input');field.type='search';
  const status=el(panel,'p');status.setAttribute('role','status');
  const results=el(panel,'ul','','ps-profile-list');
  const source=current()?readIndex():null;
  let hints;
  function draw(){
    results.replaceChildren();
    if(!panel.open||!current())return;
    const index=readIndex();
    const suggest=filter.value==='suggestions';
    if(!index||(suggest&&index!==source)){status.textContent='Aktualisiere zuerst die Zonen und den Bestand.';return;}
    if(suggest)hints??=assignmentHints(entries,index);
    const term=field.value.trim().normalize('NFKC').toLowerCase();
    let n=0;
    for(const [id,row] of Object.entries(entries)){
      const [kind,detail]=catalogMatch(id,row,index);
      const options=suggest?hints.get(id):null;
      if(suggest ? !options : kind!==filter.value)continue;
      const names=options?.map(x=>x.title).join(' ')??'';
      if(!(row.name+' '+id+' '+names).normalize('NFKC').toLowerCase().includes(term))continue;
      if(++n>40)continue;
      const item=el(results,'li');
      if(suggest)el(item,'strong',row.name+' · '+id);
      else action(item,row.name+' · '+id,()=>{if(current()&&index===readIndex())pick(id);});
      el(item,'small',detail);
      for(const h of options??[]){
        const reasons=[h.peer&&'gleiches Gerät wie '+h.peer,h.area&&'HA-Bereich '+h.area].filter(Boolean);
        el(item,'small','Vorschlag für '+h.title+' · '+reasons.join(' · '));
      }
    }
    status.textContent=n+' Treffer'+(n>40?' · Erste 40 sichtbar. Suche eingrenzen.':'');
  }
  panel.ontoggle=filter.onchange=field.oninput=draw;
}

function media(box,source,open,isSpeaker){
  // Only the shared player controls know the exact current group and can
  // bind a press to that group. Do not offer a second transport here.
  function read(){
    if(!isSpeaker())return source;
    const options={...source};
    delete options.transport;
    return options;
  }
  if(!open)return;
  let panel,summary,controls,signature;
  // The admitted option object is refreshed in place. Never let a visible
  // Pause button change meaning mid-click, or retain stale mode choices.
  function update(){
    const options=read(),next=JSON.stringify(options);
    if(signature===next)return;
    signature=next;
    if(!panel){
      if(!Object.keys(options).length)return;
      panel=el(box,'details','','ps-sound');
      summary=el(panel,'summary','Wiedergabe und Klang');
      controls=el(panel,'div');
    }
    if(controls.contains(box.ownerDocument.activeElement))summary.focus({preventScroll:true});
    controls.replaceChildren();
    if(!Object.keys(options).length){
      el(controls,'small','Für die aktuelle Meldung sind keine Klangoptionen belegt.');
      return;
    }
    mediaControls(controls,{...options},(button,name,data)=>{
      if(signature===JSON.stringify(read()))open(button,name,data);
    });
  }
  update();
  return update;
}
function mediaControls(panel,options,open){
  const send=(b,name,data)=>open(b,'media_player.'+name,data);
  if(options.transport)action(panel,options.transport==='media_pause'?'Pause prüfen':'Fortsetzen prüfen',b=>send(b,options.transport,{}));
  if('muted' in options)action(panel,options.muted?'Ton einschalten prüfen':'Stummschalten prüfen',
    b=>send(b,'volume_mute',{is_volume_muted:!options.muted}));
  if('level' in options){
    const l=el(panel,'label'),text=el(l,'span'),input=el(l,'input');
    input.type='range';input.min='0';input.max='100';input.step='1';
    input.value=String(Math.round(100*options.level));
    input.oninput=()=>{text.textContent='Lautstärkewunsch · '+input.value+' %';};
    input.oninput();
    action(panel,'Lautstärke prüfen',b=>send(b,'volume_set',{volume_level:input.valueAsNumber/100}));
  }
  if(options.modes){
    const mode=el(el(panel,'label','Klangmodus des Geräts'),'select');
    el(mode,'option','Modus wählen').value='';
    for(const value of options.modes)el(mode,'option',value).value=value;
    const check=action(panel,'Klangmodus prüfen',b=>{
      if(options.modes.includes(mode.value))send(b,'select_sound_mode',{sound_mode:mode.value});
    });
    check.disabled=true;mode.onchange=()=>{check.disabled=!options.modes.includes(mode.value);};
  }
  el(panel,'small','Eine Änderung braucht eine eigene Bestätigung in Home Assistant.');
}

// In-memory comparison only. The HA view key changes with the owner or
// structure. Neither a matching label nor the entity name is sufficient.
export function profilePinKey(view,z,m){
  const {zone_id,anchor,tag,snapshot_id}=z.scope,key=view.view_keys?.[zone_id];
  if(typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key)||
     !zone_id||!anchor||!tag||!snapshot_id||m.snapshot_id!==snapshot_id||
     !registry.test(m.member_id)||!m.entity_id||!m.domain)return null;
  return JSON.stringify([key,view.draft_scope??null,zone_id,anchor,tag,m.member_id,m.entity_id,m.device_id??null,m.domain]);
}

// Kelvin starting points from the historical lighting_policy. Only the
// colour preference is reused, never its brightness/daylight calculator.
const colorMoods={neutral:['Neutral',3500],focus:['Konzentration',4200],relax:['Ruhe',2700],social:['Gemeinsam',3000],movie:['Film',2400]};
const colorModeNames={color_temp:'Farbtemperatur (Kelvin)',hs:'HS · Farbton/Sättigung',xy:'XY · Farbkoordinaten',rgb:'RGB',rgbw:'RGBW',rgbww:'RGBWW'};
const colorFields={hs:['Farbton','Sättigung'],xy:['X','Y'],rgb:['Rot','Grün','Blau'],rgbw:['Rot','Grün','Blau','Weiß'],rgbww:['Rot','Grün','Blau','Kaltweiß','Warmweiß']};
const moodLabels={neutral:null,focus:['pilotsuite_absicht_arbeit','PilotSuite Absicht Arbeit'],rain:['pilotsuite_atmosphare_regen','PilotSuite Atmosphäre Regen']};
function uniqueIn(view,z,row){
  const hits=view.zones.flatMap(zone=>rows(zone).filter(m=>m.member_id===row.member_id||m.entity_id===row.entity_id).map(m=>[zone,m]));
  return hits.length===1&&hits[0][0]===z&&hits[0][1]===row&&row.snapshot_id===z.scope.snapshot_id;
}
function channelValues(mode,raw){
  const range=colorChannels[mode];
  if(!range||typeof raw!=='string')return null;
  const text=raw.split(',').map(t=>t.trim());
  if(text.length!==range.length||text.some((v,i)=>!/^\d+(?:\.\d+)?$/.test(v)||!Number.isFinite(Number(v))||Number(v)>range[i]||
       (!['hs','xy'].includes(mode)&&!Number.isSafeInteger(Number(v)))))return null;
  const n=text.map(Number);return mode.startsWith('rgb')&&!n.some(Boolean)?null:n;
}
export function lightMoodPlan(view,z,{enabled,paused,preference,selected,sceneId}){
  const roster=rows(z),links=z.input.scopeAliasInput.preparation.registry_member_links;
  const stock=row=>links.find(m=>m.member_id===row.member_id&&m.entity_id===row.entity_id)?.stock_member;
  const requested=[...selected.entries()],targets=[],invalid=[];
  for(const [id,draft] of requested){
    const row=roster.find(r=>r.member_id===id&&r.domain==='light');
    const capability=z.lightColors?.get(row),value=row&&stock(row);
    if(!row||!uniqueIn(view,z,row)||!capability?.modes.includes(draft.mode)||!['on','off'].includes(value?.state)){
      invalid.push(id);continue;
    }
    let color=null;
    if(draft.mode==='color_temp'){
      const preferred=colorMoods[preference]?.[1];
      if(Number.isSafeInteger(preferred))color=Math.max(capability.kelvin[0],Math.min(capability.kelvin[1],preferred));
    }else color=channelValues(draft.mode,draft.value);
    targets.push({row,mode:draft.mode,color,capability,state:value.state});
  }
  const targetSet=new Set(targets.map(t=>t.row));
  const relevant=Array.isArray(z.programs)?z.programs:[];
  const scenes=[],outside=[];
  for(const scene of relevant.filter(p=>p.row.domain==='scene')){
    const members=scene.references;
    if(!members?.some(r=>targetSet.has(r)))continue;
    const complete=scene.partial===false&&members.length>0&&members.every(r=>r.domain==='light'&&targetSet.has(r))&&uniqueIn(view,z,scene.row);
    (complete?scenes:outside).push(scene);
  }
  const weather=view.houseWeather;
  const age=weather?Date.now()-Date.parse(weather.observed_at):NaN;
  const rain=Number.isFinite(age)&&age>=0&&age<10800e3&&['rainy','pouring'].includes(weather.condition);
  const marker=preference==='rain'?(rain?moodLabels.rain:null):moodLabels[preference];
  const matching=marker?scenes.filter(p=>z.brainMembers?.get(p.row)?.brainLabels?.entity?.some(l=>l.id===marker[0])):[];
  // A marker or target-list overlap is only a navigation hint. A scene can
  // switch lamps off, change brightness or start other automations. Explicit
  // selection means inspect, never adopt or activate.
  const chosen=sceneId?scenes.find(p=>p.row.member_id===sceneId):null;
  const sceneRelations=new Set([...scenes,...outside].map(p=>p.row));
  const affected=relevant.filter(p=>p.row.domain==='automation'&&p.references.some(r=>targetSet.has(r)||sceneRelations.has(r)));
  const protectedEffect=targets.some(t=>t.capability.effect_active);
  const blocked=!enabled||paused||invalid.length>0||protectedEffect||sceneId&&!chosen;
  return {targets,scenes,outside,chosen,affected,invalid,blocked,protectedEffect,rain,marked:matching,ambiguous:matching.length>1};
}
function bindColorMood(panel,view,z,state,current,reveal,openOriginal,label){
  const lights=rows(z).filter(r=>r.domain==='light');if(!lights.length)return null;
  const box=el(panel,'fieldset','','ps-zone-mood');el(box,'legend','Lichtfarbe & Stimmung');
  const capable=lights.filter(row=>uniqueIn(view,z,row)&&z.lightColors?.has(row));
  const original=(r,b)=>current()&&(openOriginal?openOriginal(r.member_id,b):reveal(r.member_id,b));
  const unknown=lights.filter(r=>!capable.includes(r));
  if(!capable.length){
    el(box,'p','Keine eindeutige native Farbfähigkeit belegt. Lichtstimmung ist nicht aktivierbar.');
    const details=el(box,'details');el(details,'summary','Nicht geeignete Farbziele · '+unknown.length);
    for(const r of unknown)action(details,label(r)+(openOriginal?' · Original in HA':' · Gerätekarte zum Original'),b=>original(r,b));
    return {box,refresh(){}};
  }
  const cfg=state.color??{enabled:false,paused:false,preference:'neutral',selected:new Map(),sceneId:''};state.color=cfg;
  const active=el(el(box,'label','Lichtstimmung für diese Zone aktivieren '),'input');active.type='checkbox';active.checked=cfg.enabled;
  el(box,'small','Nur Vorschau in dieser Sitzung. Auch ausgeschaltete geeignete Einzellichter können ausgewählt werden. Kein Einschalten, kein Dimmen, kein Speichern oder Musikstart.');
  const inner=el(box,'div');inner.hidden=!cfg.enabled;
  const mood=el(el(inner,'label','Gewünschte Lichtstimmung'),'select');
  for(const [key,[title]] of Object.entries(colorMoods))el(mood,'option',title).value=key;
  if(lightMoodPlan(view,z,cfg).rain)el(mood,'option','Regen-Atmosphäre (vorhandene Szene prüfen)').value='rain';
  mood.value=cfg.preference;
  const weather=view.houseWeather;
  el(inner,'p',weather?'Wetterreferenz beim Laden · '+weather.entity_id+' · '+weather.condition+' · '+weather.observed_at+' · höchstens 3 Stunden für einen Wettervorschlag verwendbar.':
    'Keine bestätigte Wetterreferenz. Kein Wettervorschlag; neutrale oder ausdrücklich gewählte Farbvorwahl bleibt möglich.');
  el(inner,'p','Helligkeit, Anwesenheit, Tageszeit und Sonderregeln bleiben eigenständig. Kein Luxsensor ist für eine reine Farbvorwahl erforderlich.');
  const pause=el(el(inner,'label','Vorschlag pausieren · manuelle Bedienung / Szene hat Vorrang '),'input');pause.type='checkbox';pause.checked=cfg.paused;
  const selections=el(inner,'div'),report=el(inner,'div');report.setAttribute('role','status');
  // Scene selector is deliberately separate from activation. A match never
  // invokes the existing scene, and its actual target colour is not assumed.
  const scene=el(el(inner,'label','Vorhandene passende Szene (nur ansehen)'),'select');
  const draftFields=new Map();
  for(const row of capable){
    const card=el(selections,'div','','ps-z-meta');el(card,'strong',label(row)+' · '+row.entity_id);
    const choose=el(el(card,'label','Farbmodus für '+label(row)),'select');
    el(choose,'option','Nicht auswählen').value='';
    for(const mode of z.lightColors.get(row).modes)el(choose,'option',colorModeNames[mode]).value=mode;
    choose.value=cfg.selected.get(row.member_id)?.mode??'';
    const data=el(card,'div');draftFields.set(row,{choose,data});
    function drawValue(){
      data.replaceChildren();const draft=cfg.selected.get(row.member_id),mode=draft?.mode;
      if(!mode||mode==='color_temp')return;
      const input=el(el(data,'label',colorFields[mode].map((name,i)=>name+' (0–'+colorChannels[mode][i]+')').join(', ')),'input');
      input.type='text';input.value=draft.value??'';input.oninput=()=>{if(current()){draft.value=input.value;paint();}};
    }
    choose.onchange=()=>{
      if(!current())return;const mode=choose.value;
      if(mode&&z.lightColors.get(row)?.modes.includes(mode))cfg.selected.set(row.member_id,{mode,value:''});
      else cfg.selected.delete(row.member_id);
      cfg.sceneId='';drawValue();paint();
    };drawValue();
  }
  if(unknown.length){
    const details=el(inner,'details');el(details,'summary','Nicht eindeutige / nicht geeignete Farbziele · '+unknown.length);
    for(const r of unknown)action(details,label(r)+(openOriginal?' · Original in HA':' · Gerätekarte zum Original'),b=>original(r,b));
  }
  function paint(){
    if(!current())return;
    const plan=lightMoodPlan(view,z,cfg);scene.replaceChildren();el(scene,'option','Szene nur ansehen (freiwillig)').value='';
    for(const p of plan.scenes)el(scene,'option',label(p.row)+' · '+p.references.length+' von '+plan.targets.length+' Lichtzielen').value=p.row.member_id;
    scene.value=cfg.sceneId;
    report.replaceChildren();pause.checked=cfg.paused;
    for(const [row,g] of draftFields){g.choose.disabled=!z.lightColors?.has(row);}
    if(!cfg.enabled)return;
    if(!cfg.selected.size){el(report,'p','Wähle mindestens eine passende einzelne Leuchte und ihren Farbmodus.');return;}
    if(plan.outside.length)el(report,'p',plan.outside.length+' Szene(n) mit nicht gewählten oder unklaren Zielen bleiben ausgeschlossen.');
    if(plan.invalid.length)el(report,'p','Farbfähigkeit oder Zustand geändert. Bitte aktualisieren; keine Ersatzzuordnung.');
    if(plan.protectedEffect)el(report,'p','Ein Effekt ist aktiv. Farbvorwahl pausiert, bis der Originalzustand geklärt ist.');
    if(plan.marked.length)el(report,'p','Labelhinweis · '+plan.marked.map(p=>label(p.row)).join(' · ')+' · Nur zum Vergleichen; Sollwerte und Folgeaktionen nicht geprüft.');
    if(plan.affected.length)el(report,'p','Mögliche direkte oder indirekte Regelbezüge · '+plan.affected.map(p=>label(p.row)).join(' · ')+' · unverändert; Wirkung offen.');
    if(cfg.paused)el(report,'p','Pausiert. Eine gemeldete Änderung oder deine manuelle Auswahl hat Vorrang. Keine automatische Wiederaufnahme.');
    if(plan.blocked)return;
    if(plan.chosen){
      el(report,'p','Szene prüfen · '+label(plan.chosen.row)+' · '+plan.chosen.references.length+' von '+plan.targets.length+' gewählten Lichtzielen. Konkrete Sollwerte und Folgeaktionen nicht belegt; keine Aktivierung.');
      action(report,'Szene ansehen',b=>original(plan.chosen.row,b));return;
    }
    const list=el(report,'ul');
    for(const t of plan.targets){
      const actual=t.state==='off'?'Aus · keine aktuelle Farbe':t.capability.current?`Gemeldet ${colorModeNames[t.capability.current.mode]} ${t.capability.current.value}`:'Aktuelle Farbe nicht belegt';
      const target=t.color==null?'Kein Farbentwurf':t.mode==='color_temp'?t.color+' K · echte Grenzen '+t.capability.kelvin.join('–')+' K':colorModeNames[t.mode]+' '+t.color.join(', ');
      const li=el(list,'li',label(t.row)+' · '+actual+' · Vorwahl '+target+' · nur Vorschlag');
      action(li,openOriginal?'Original in HA':'Gerätekarte zum Original',b=>original(t.row,b));
    }
  }
  active.onchange=()=>{if(current()){cfg.enabled=active.checked;inner.hidden=!cfg.enabled;paint();}};
  mood.onchange=()=>{if(current()){cfg.preference=mood.value;cfg.sceneId='';paint();}};
  pause.onchange=()=>{if(current()){cfg.paused=pause.checked;paint();}};
  scene.onchange=()=>{if(current()){cfg.sceneId=scene.value;paint();}};
  paint();return {box,refresh(changes){
    if(!current())return;
    // Any newer observed change at a selected output could be a manual scene
    // or a native rule; do not infer origin and do not resume automatically.
    if([...changes.keys()].some(id=>cfg.selected.has(id))){cfg.paused=true;paint();}
  }};
}

export function profileFor(view,previousPins=null){
  const index=memberIndex(view.zones),saved=new Map();
  // Rebind all previously pinned zones immediately. An absent member must
  // not reappear if its zone was not visited between two commands.
  if(previousPins?.size)for(const z of view.zones){
    const pins=new Set(rows(z).filter(m=>{
      const key=profilePinKey(view,z,m);
      return key!==null&&previousPins.has(key);
    }));
    if(pins.size)saved.set(z,{pins,mood:null});
  }
  function pinSelection(){
    const result=new Set();
    for(const [z,state] of saved){
      for(const m of state.pins){
        const key=profilePinKey(view,z,m);
        if(key)result.add(key);
      }
    }
    return result;
  }
  return {index,pinSelection,bind(root,z,current,reveal,actions,format,openOriginal){
    const panel=root.ownerDocument.getElementById?.('ps-profile');
    if(!panel||!root.querySelectorAll)return;
    panel.hidden=true;panel.open=false;panel.replaceChildren();
    const meta=rows(z),labels=cardLabels(meta);
    const cards=new Map([...root.querySelectorAll('li.ps-device-inventory__member-row[data-member-id]')]
        .map(n=>[n.getAttribute('data-member-id'),n]));
    const readings=new Map(z.input.scopeAliasInput.preparation.registry_member_links.map(x=>[x.member_id,x.stock_member]));
    const state=saved.get(z)??{pins:new Set(),mood:null};
    saved.set(z,state);
    const controls=new Map(),players=[],mediaUpdates=new Map(),pins=new WeakMap(),pinnedValues=new Map();
    const caption=el(panel,'summary');
    el(panel,'p','Sterne bleiben beim direkten Schalten und bei der vertieften Labelprüfung für dieselbe Zuordnung erhalten. Eine neue Sitzung oder „Zonen aktualisieren“ setzt sie zurück.');
    const list=el(panel,'ul','','ps-profile-list');
    const reset=action(panel,'Alle Favoriten lösen',()=>{
      if(!current())return;
      state.pins.clear();caption.focus();draw();
    });
    const text=m=>labels.get(m)??m.label;
    const open=(m,b)=>{if(current())reveal(m.member_id,b);};
    function paintPin(b,m){
      const pinned=state.pins.has(m);
      b.textContent=pinned?'★':'☆';
      b.title=(pinned?'Aus „Meine Zone“ lösen':'In „Meine Zone“ anheften')+' · '+text(m);
      b.setAttribute('aria-label',text(m)+' · Favorit');
      b.setAttribute('aria-pressed',String(pinned));
    }
    function pin(host,id,allowed=()=>true){
      const m=controls.get(id);
      if(!m||!host)return;
      const b=action(host,'',()=>{
        if(!current()||!allowed())return;
        if(!state.pins.delete(m))state.pins.add(m);
        draw();
      });
      b.className='ps-pin-star';
      pins.set(b,m);
      paintPin(b,m);
      return b;
    }
    for(const m of meta){
      const card=cards.get(m.member_id),box=card?.querySelector('.ps-tools'),reading=readings.get(m.member_id);
      if(!box||!reading)continue;
      if(m.domain==='sensor'&&reading.unit)
        el(box,'small',originText(z.platforms?.get(m.member_id),reading.unit),'ps-origin');
      if(m.domain==='media_player'){
        const peers=index.get(m.entity_id)??[];
        if(peers.length>1)el(box,'small','Geteilter Player · '+peers.map(p=>p.title).join(' · '),'ps-origin');
        players.push(m);
        const update=media(box,z.sounds?.get(m.member_id)??{},actions&&((b,name,data)=>{
          if(current())actions.openEntity(m,current,b,name,data);
        }),()=>z.liveReports?.get(m.member_id)?.speaker===true);
        if(update)mediaUpdates.set(m.member_id,update);
      }
      controls.set(m.member_id,m);
      pin(card.querySelector('.ps-device-inventory__member-summary')??box,m.member_id);
    }
    for(const m of state.pins)if(controls.get(m.member_id)!==m)state.pins.delete(m);
    let onPins=null;
    function draw(){
      caption.textContent='Meine Zone · '+state.pins.size+' angeheftet'+(state.mood?' · '+state.mood.value:'');
      reset.hidden=!state.pins.size;
      for(const b of root.ownerDocument.querySelectorAll?.('button.ps-pin-star')??[]){
        const m=pins.get(b);
        if(m)paintPin(b,m);
      }
      list.replaceChildren();pinnedValues.clear();
      for(const m of state.pins){
        const li=el(list,'li');
        action(li,text(m),b=>open(m,b));
        pinnedValues.set(m.member_id,el(li,'span',z.cardReadings?.get(m)??format(readings.get(m.member_id))));
      }
      if(!state.pins.size)el(list,'li','Mit dem Stern am Gerät legst du hier einen Favoriten ab.');
      onPins?.(new Set(pinnedValues.keys()));
    }
    let moodBox=null,notify=null,paintMood=null;
    if(players.length){
      const field=el(panel,'fieldset');moodBox=field;field.className='ps-zone-mood';
      el(field,'legend','Atmosphäre · persönliche Auswahl');
      const player=el(el(field,'label','Player'),'select');
      for(const m of players)el(player,'option',text(m)).value=m.member_id;
      const mood=el(el(field,'label','Stimmung'),'select');
      for(const s of ['Keine Auswahl','Ruhe','Konzentration','Gemeinsam','Musik'])el(mood,'option',s).value=s;
      if(state.mood){player.value=state.mood.player.member_id;mood.value=state.mood.value;}
      const note=el(field,'p');note.setAttribute('role','status');
      const see=action(field,'Zur Playerkarte',b=>{if(state.mood)open(state.mood.player,b);});
      paintMood=()=>{
        const m=state.mood?.player;
        note.textContent=m?text(m)+' · Wunsch „'+state.mood.value+'“. Gemeldet: '+(z.cardReadings?.get(m)??format(readings.get(m.member_id))):'Keine Stimmung gewählt.';
        see.hidden=!m;notify?.(state.mood);
      };
      const update=()=>{
        if(!current())return;
        const m=players.find(p=>p.member_id===player.value);
        state.mood=m&&mood.selectedIndex>0?{player:m,value:mood.value}:null;
        draw();paintMood();
      };
      player.onchange=mood.onchange=update;update();
      el(field,'small','Diese Auswahl startet keine Wiedergabe und verändert keine Szene oder Regel.');
    }
    const colorMood=bindColorMood(panel,view,z,state,current,reveal,openOriginal,text);
    panel.hidden=!controls.size&&!colorMood;
    draw();
    return {pin,watchPins(listener){
      onPins=listener;
      listener(new Set(pinnedValues.keys()));
      return ()=>{if(onPins===listener)onPins=null;};
    },refresh(changes){
      if(!current())return;
      for(const id of changes.keys())mediaUpdates.get(id)?.();
      if(state.mood&&changes.has(state.mood.player.member_id))paintMood?.();
      colorMood?.refresh(changes);
      for(const [id,field] of pinnedValues){
        const change=changes.get(id);
        if(change&&field.isConnected)field.textContent=change.text;
      }
    },mood:moodBox||colorMood?{
      place(host=panel){if(current())for(const item of [moodBox,colorMood?.box])if(item&&item.parentElement!==host)host.append(item);},
      placeColor(host=panel){const item=colorMood?.box;if(current()&&item&&item.parentElement!==host)host.append(item);},
      placeMusic(host=panel){if(current()&&moodBox&&moodBox.parentElement!==host)host.append(moodBox);},
      watch(fn){notify=fn;if(current())notify(state.mood);}
    }:null};
  }};
}
