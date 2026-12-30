// Display preferences live only for this exact mounted HA snapshot.
import {cardLabels} from './ha-member.mjs';

const rows=z=>z.input.deviceContent.entity_metadata;
const ready=new Set(['playing','paused','buffering']);
const derived=new Set(['template','integration','utility_meter','derivative','filter','statistics','group','min_max','trend','average']);
const registry=/^registry:[a-f0-9]{32}$/;
export function memberIndex(zones){
  const found=new Map();
  for(const z of zones)for(const m of rows(z)){
    if(!found.has(m.entity_id))found.set(m.entity_id,[]);
    found.get(m.entity_id).push({member:m.member_id,zone:z.scope.zone_id,title:z.title});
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
export function originText(platform,unit){
  const kind=['W','kW','MW','mW'].includes(unit)?'Leistung':
    ['Wh','kWh','MWh','J','kJ','MJ'].includes(unit)?'Energie':'Messwert';
  const source=/^[a-z0-9_]{1,60}$/.test(platform??'')?platform:null;
  return kind+' · '+(source?'HA-Integration '+source:'Quelle unbekannt')+' · '+
    (derived.has(source)?'abgeleiteter Wert, Ausgangsquelle ungeprüft':'Unabhängigkeit unbekannt')+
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
  const filter=el(el(panel,'label','Status'),'select');
  for(const [key,name] of [['outside','Ohne sichtbare Zuordnung'],['shared','Mehrere Zonen'],['single','Eine Zone'],
    ['conflict','Abweichende Identität'],['unknown','Ungeklärt']])el(filter,'option',name).value=key;
  const field=el(el(panel,'label','Nach Name oder Entitäts-ID filtern'),'input');field.type='search';
  const status=el(panel,'p');status.setAttribute('role','status');
  const results=el(panel,'ul','','ps-profile-list');
  function draw(){
    results.replaceChildren();
    if(!panel.open||!current())return;
    const index=readIndex();
    if(!index){status.textContent='Aktualisiere zuerst die Zonen und den Bestand.';return;}
    const term=field.value.trim().normalize('NFKC').toLowerCase();
    let n=0;
    for(const [id,row] of Object.entries(entries)){
      const [kind,detail]=catalogMatch(id,row,index);
      if(kind!==filter.value||!(row.name+' '+id).normalize('NFKC').toLowerCase().includes(term))continue;
      if(++n>40)continue;
      const item=el(results,'li');
      action(item,row.name+' · '+id,()=>{if(current()&&index===readIndex())pick(id);});
      el(item,'small',detail);
    }
    status.textContent=n+' Treffer'+(n>40?' · Erste 40 sichtbar. Suche eingrenzen.':'');
  }
  panel.ontoggle=filter.onchange=field.oninput=draw;
}

function media(box,options,open){
  if(!Object.keys(options).length||!open)return;
  const panel=el(box,'details','','ps-sound');
  el(panel,'summary','Wiedergabe und Klang');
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

export function profileFor(view){
  const index=memberIndex(view.zones),saved=new Map();
  return {index,bind(root,z,current,reveal,actions,format){
    const panel=root.ownerDocument.getElementById?.('ps-profile');
    if(!panel||!root.querySelectorAll)return;
    panel.hidden=true;panel.open=false;panel.replaceChildren();
    const meta=rows(z),labels=cardLabels(meta);
    const cards=new Map([...root.querySelectorAll('li.ps-device-inventory__member-row[data-member-id]')]
        .map(n=>[n.getAttribute('data-member-id'),n]));
    const readings=new Map(z.input.scopeAliasInput.preparation.registry_member_links.map(x=>[x.member_id,x.stock_member]));
    const state=saved.get(z)??{pins:new Set(),mood:null};
    saved.set(z,state);
    const controls=new Map(),players=[];
    const caption=el(panel,'summary');
    el(panel,'p','Nur diese Zonenansicht bis zur nächsten Aktualisierung. Die normale Geräteliste bleibt vollständig.');
    const list=el(panel,'ul','','ps-profile-list');
    const reset=action(panel,'Anheftungen lösen',()=>{
      if(!current())return;
      state.pins.clear();caption.focus();draw();
    });
    const text=m=>labels.get(m)??m.label;
    const open=(m,b)=>{if(current())reveal(m.member_id,b);};
    for(const m of meta){
      const card=cards.get(m.member_id),box=card?.querySelector('.ps-tools'),reading=readings.get(m.member_id);
      if(!box||!reading)continue;
      if(m.domain==='sensor'&&reading.unit)
        el(box,'small',originText(z.platforms?.get(m.member_id),reading.unit),'ps-origin');
      if(m.domain==='media_player'){
        const peers=index.get(m.entity_id)??[];
        if(peers.length>1)el(box,'small','Geteilter Player · '+peers.map(p=>p.title).join(' · '),'ps-origin');
        players.push(m);
        media(box,z.sounds?.get(m.member_id)??{},actions&&((b,name,data)=>{
          if(current())actions.openEntity(m,current,b,name,data);
        }));
      }
      const pin=action(box,'Anheften',()=>{
        if(!current())return;
        if(!state.pins.delete(m))state.pins.add(m);
        draw();
      });
      controls.set(m,pin);
    }
    function draw(){
      caption.textContent='Meine Zone · '+state.pins.size+' angeheftet'+(state.mood?' · '+state.mood.value:'');
      reset.hidden=!state.pins.size;
      for(const [m,b] of controls){
        const label=state.pins.has(m)?'Lösen':'Anheften';
        b.textContent=label;b.setAttribute('aria-label',text(m)+' · '+label);
        b.setAttribute('aria-pressed',String(state.pins.has(m)));
      }
      list.replaceChildren();
      for(const m of state.pins){
        const li=el(list,'li');
        action(li,text(m),b=>open(m,b));
        el(li,'span',z.cardReadings?.get(m)??format(readings.get(m.member_id)));
      }
      if(!state.pins.size)el(list,'li','Mit „Anheften“ auf einer Gerätekarte setzt du sie hier an die erste Stelle.');
    }
    if(players.length){
      const field=el(panel,'fieldset');
      el(field,'legend','Atmosphäre · persönliche Auswahl');
      const player=el(el(field,'label','Player'),'select');
      for(const m of players)el(player,'option',text(m)).value=m.member_id;
      const mood=el(el(field,'label','Stimmung'),'select');
      for(const s of ['Keine Auswahl','Ruhe','Konzentration','Gemeinsam','Musik'])el(mood,'option',s).value=s;
      if(state.mood){player.value=state.mood.player.member_id;mood.value=state.mood.value;}
      const note=el(field,'p');note.setAttribute('role','status');
      const see=action(field,'Zur Playerkarte',b=>{if(state.mood)open(state.mood.player,b);});
      const update=()=>{
        if(!current())return;
        const m=players.find(p=>p.member_id===player.value);
        state.mood=m&&mood.selectedIndex>0?{player:m,value:mood.value}:null;
        note.textContent=state.mood?text(m)+' · Wunsch „'+mood.value+'“. Gemeldet: '+(z.cardReadings?.get(m)??format(readings.get(m.member_id))):'Keine Stimmung gewählt.';
        see.hidden=!state.mood;draw();
      };
      player.onchange=mood.onchange=update;update();
      el(field,'small','Diese Auswahl startet keine Wiedergabe und verändert keine Szene oder Regel.');
    }
    panel.hidden=!controls.size;
    draw();
  }};
}
