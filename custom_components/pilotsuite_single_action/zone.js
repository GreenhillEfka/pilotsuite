/* Native Home Assistant panel: only hass.callWS, never app/service credentials. */
const PILOT_STATIC_STYLES=new Map();
class PilotSuiteAction extends HTMLElement {
  constructor(){super(); this.attachShadow({mode:'open'}); this.seq=0;
    this.shadowRoot.addEventListener('focusout',()=>queueMicrotask(()=>{this.queueDeviceRefresh();this.queueWorkspaceLabelRefresh();}));
    // Do not discard an edited draft or an in-progress action even after
    // focus leaves the card. A deliberate workspace navigation reads fresh.
    for(const event of ['input','change','click'])
      this.shadowRoot.addEventListener(event,()=>{if(this.workspace&&!this.nativeView)this.workspaceLabelInteracted=true;},true);
  }
  set hass(hass){
    if(this.ha&&(this.ha.user?.id!==hass.user?.id||this.ha.connection!==hass.connection)){
      this.disposeBrain?.();this.disposeBrain=null;
      this.disposeStyxText?.();this.disposeStyxText=null;
    }
    if(this.ha?.user?.id!==hass.user?.id){
      this.zoneMenuRows=null;this.nativeView=null;this.room=null;this.settingsAnchor=null;this.brainResume=null;this.zoneEditorAnchor=null;this.zoneSearchQuery='';this.zoneFilterOwner=undefined;this.zonePresenceOnly=false;this.zoneMediaOnly=false;this.zoneWindowsOnly=false;this.zoneFavoritesFallback=[];this.scenePins=new Map();this.deviceFinderSearch=new Map();this.ruleFilterQueries=new Map();
    }
    const old=this.ha;
    this.ha=hass;this.start();
    if(old&&old.user?.id===hass.user?.id&&old.connection===hass.connection)
      this.observeWorkspaceRegistryLabels(old.entities,hass.entities);
    this.brainSensorFeed?.(hass.states);
    this.syncDeviceTile();
    this.syncWorkspacePresence();
    for(const value of this.shadowRoot.querySelectorAll('[data-ps-sensor-reading]'))value.syncReading(hass.states);
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-device-finder-status]'))node.syncState?.();
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-soundcloud]'))node.syncState?.(hass.states);
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-rule-enabled]'))node.syncState?.(hass.states);
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-nearby-cap]'))node.syncCap?.(hass.states);
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-legacy-gap-history]'))node.syncGapHistory?.(hass.states);
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-light-preference]'))node.syncState?.(hass.states);
    for(const control of this.shadowRoot.querySelectorAll('ps-zone-action'))control.hass=hass;
    for(const card of this.shadowRoot.querySelectorAll('[data-ps-thermostat]'))card.hass=hass;
    for(const card of this.shadowRoot.querySelectorAll('[data-ps-climate-card]'))card.syncState?.(hass.states);
    for(const card of this.shadowRoot.querySelectorAll('[data-ps-vacuum-card]'))card.syncState?.(hass.states);
  }
  set route(route){this.start()}
  connectedCallback(){this.start()}
  disconnectedCallback(){this.disposeLegacyZoneActivity?.();this.disposeLegacyZoneActivity=null;this.disposeLegacyScenePreview?.();this.disposeLegacyScenePreview=null;this.disposeLegacyHabitusPreparation?.();this.disposeLegacyHabitusPreparation=null;clearTimeout(this.deviceRefresh);clearTimeout(this.workspaceLabelTimer);this.workspaceLabelPending=null;this.nativeHistoryCleanup?.();this.nativeHistoryCleanup=null;this.yamlReturnCleanup?.();this.disposeBrain?.();this.disposeBrain=null;this.disposeStyxText?.();this.disposeStyxText=null;this.stopDialog();this.seq++;this.key=null;this.last=null;this.unwatch()}
  unwatch(){
    if(!this.connection)return;
    this.connection.removeEventListener('disconnected',this.lost);
    this.connection.removeEventListener('ready',this.ready);
    this.connection=null;
  }
  watch(connection){
    if(connection===this.connection)return;
    this.unwatch();clearTimeout(this.workspaceLabelTimer);this.workspaceLabelPending=null;this.connection=connection;this.key=null;this.zoneMenuRows=null;
    this.lost=()=>{
      if(this.connection!==connection)return;
      this.zoneMenuRows=null;
      if(this.endInFlight)this.endOutcomeUnknown=true;
      this.endInFlight=false;
      clearTimeout(this.deviceRefresh);clearTimeout(this.workspaceLabelTimer);this.workspaceLabelPending=null;this.stopDialog();this.seq++;this.offline=true;
      this.draw('Verbindung getrennt',this.endOutcomeUnknown?'Voriger Skriptaufruf nicht bestätigt. Kein erneuter Aufruf.':
        this.last?`Zuletzt bekannt: ${this.last}. Kein aktueller Nachweis.`:'Kein aktueller Nachweis.');
    };
    this.ready=()=>{
      if(this.connection!==connection||!this.offline)return;
      this.offline=false;
      if(this.workspace){
        // Re-read the destination after the same connection returns, not a command, draft, or live observer.
        this.openView(this.nativeView,this.nativeView==='brain'?this.brainResume:null);return;
      }
      if(this.dialog){this.draw('Styx','Bitte stelle die Frage nach dem Verbindungswechsel erneut.');return}this.read();
    };
    connection.addEventListener('disconnected',this.lost);
    connection.addEventListener('ready',this.ready);
    this.offline=!connection.connected;
  }
  start(){
    if(!this.isConnected||!this.ha)return;
    this.watch(this.ha.connection);
    // App-owned chat handoff mounts the local form with the exact existing
    // facade; no URL context, workspace bootstrap or provider route.
    if(this.dataset.pilotLocalStyx==='true'){
      const key='app-local-styx:'+this.ha.user?.id;
      if(this.key===key)return;
      this.key=key;this.workspace=true;this.anchor=null;this.last=null;
      if(this.offline)this.lost();else this.showNativeStyx();
      return;
    }
    const utilityReturn=this.consumeUtilityReturn();
    const q=new URLSearchParams(location.search),anchor=this.embedded?.anchor??q.get('zone'),entity=this.embedded?.entity??q.get('device');
    if(!this.embedded&&q.get('dialog')==='1'){
      const key='dialog:'+this.ha.user?.id;
      if(this.key===key)return;
      this.seq++;this.key=key;this.dialog=true;this.workspace=false;this.last=null;this.stopDialog();this.listen();return;
    }
    this.dialog=false;this.stopDialog();
    this.workspace=!entity;
    if(this.workspace){
      const key=JSON.stringify(['workspace',anchor,this.ha.user?.id]);
      if(this.key===key)return;
      this.last=null;this.key=key;this.anchor=anchor;this.nativeView=null;
      const nativeWindow=this.nativeZoneHistoryWindow();
      if(nativeWindow){
        this.mountNativeZoneHistory(nativeWindow);
        const saved=utilityReturn??this.nativeZoneHistoryState(nativeWindow.history.state);
        if(saved&&!this.offline){
          if(utilityReturn)try{
            nativeWindow.history.replaceState({...nativeWindow.history.state,
              psNativeHostZone:{...saved,actor:this.ha.user.id}},'',nativeWindow.location.href);
          }catch{/* direct return remains usable */}
          this.restoreNativeZoneHistory(saved);return;
        }
      }
      if(this.offline)this.lost();else this.showWorkspace();return;
    }
    const key=JSON.stringify([anchor,entity,this.ha.user?.id]);
    if(this.key===key)return;
    this.last=null;this.key=key;this.scope={anchor,entity};
    if(this.offline)this.lost();else this.read();
  }
  setNativeWorkspaceView(view,anchor=null,detail=null){
    const previous=this.nativeView??'zones';
    this.nativeView=view==='zones'?null:view;
    if(previous!==view&&!this.embedded&&this.isConnected&&typeof CustomEvent==='function'){
      this.dispatchEvent(new CustomEvent('ps-native-workspace-view',{detail:view}));
    }
    if(!this.nativeHistoryRestoring){
      const win=this.nativeZoneHistoryWindow();
      if(!win)return;
      const before=this.nativeZoneHistoryState(win.history.state)??{view:previous,...this.workspaceLocation()};
      const after=view==='zones'?{view,...this.workspaceLocation()}:{view,anchor,room:null};
      if(view==='brain'&&anchor){
        const rule=this.nativeHistoryRule(detail?.rule);
        const sensor=rule?null:this.nativeHistorySensor(detail);
        if(rule)after.rule=rule;
        if(sensor)after.sensor=sensor;
      }
      this.rememberNativeZoneHistory(before,after);
    }
  }
  syncWorkspacePresence(){
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-presence-anchor]')){
      const row=this.ha?.states?.[node.dataset.psPresenceAnchor];
      const verified=!this.offline&&row&&!row.attributes?.restored&&!row.attributes?.assumed_state;
      const state=verified&&(row.state==='on'||row.state==='off')?row.state:'unknown';
      const label=state==='on'?'Anwesend':state==='off'?'Nicht anwesend':'Anwesenheit unbekannt';
      if(node.textContent!==label)node.textContent=label;
      node.dataset.state=state;
    }
    for(const node of this.shadowRoot.querySelectorAll('.ps-zone-media-status,.ps-zone-window-status'))node.syncState?.(this.ha?.states);
    this.shadowRoot.querySelector('[data-ps-zone-overview]')?.applyPresenceFilter?.();
  }
  workspacePresence(anchor){
    const status=document.createElement('span');
    status.className='ps-zone-presence';status.dataset.psPresenceAnchor=anchor;
    return status;
  }
  openNativeEntity(entity,origin=this){
    if(this.offline||!origin.isConnected||typeof entity!=='string'||
       !/^[a-z0-9_]+\.[a-z0-9_]+$/.test(entity)||!Object.hasOwn(this.ha?.states??{},entity))return false;
    origin.dispatchEvent(new CustomEvent('hass-more-info',{detail:{entityId:entity},bubbles:true,composed:true}));
    return true;
  }
  nativeCardEntityDetails(entity,caption,current){
    if(typeof entity!=='string'||!/^(vacuum|media_player)\.[a-z0-9_]{1,128}$/.test(entity))return null;
    const link=document.createElement('button');
    link.type='button';link.className='ps-device-original-detail';link.textContent='Details in Home Assistant';
    link.setAttribute('aria-label','Home-Assistant-Details: '+caption);
    const resolved=states=>{
      const state=Object.hasOwn(states??{},entity)?states[entity]:null;
      return typeof state?.state==='string'&&!['unknown','unavailable'].includes(state.state)&&
        !state.attributes?.restored&&!state.attributes?.assumed_state;
    };
    link.hidden=true;
    link.syncDetail=(states,name=caption)=>{
      link.hidden=!current()||!resolved(states);
      const label='Home-Assistant-Details: '+name;
      if(link.getAttribute('aria-label')!==label)link.setAttribute('aria-label',label);
    };
    link.onclick=()=>{
      if(link.isConnected&&!link.hidden&&current()&&resolved(this.ha?.states))this.openNativeEntity(entity,link);
    };
    return link;
  }
  mountWorkspaceReading(node,row,{metric=false,stampNode=null,hideInvalid=null}={}){
    if(!/^(sensor|binary_sensor)\.[a-z0-9_]+$/.test(row.entity))return;
    node.dataset.psSensorReading=row.entity;
    const format=new Intl.NumberFormat('de-DE',{maximumFractionDigits:metric?1:3});
    let previous;
    node.syncReading=states=>{
      const sample=states?.[row.entity];
      if(previous===sample&&node.textContent)return;
      previous=sample;
      const attrs=sample?.attributes??{}, state=sample?.state;
      const unavailable=state==='unavailable';
      let text=unavailable?'Nicht verfügbar':'Nicht bestätigt',confirmed=false;
      if(typeof state==='string'&&!unavailable&&state!=='unknown'&&!attrs.restored&&!attrs.assumed_state){
        const unit=attrs.unit_of_measurement??'';
        const harmonized=metric||['°C','°F','%','lx','lux'].includes(unit);
        if(unit!==(row.unit??''))text='Einheit geändert';
        else if(harmonized){
          const expected=!metric||(row.kind==='coverage'?(!attrs.device_class):attrs.device_class===row.kind);
          const number=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(state)?Number(state):NaN;
          if(expected&&Number.isFinite(number)&&(row.kind!=='coverage'||number>=0&&number<=100)){
            confirmed=true;text=format.format(number)+(unit?' '+unit:'');
          }
        }else if(state){
          const display={on:'Ein',off:'Aus'};
          confirmed=true;
          text=Object.hasOwn(display,state)?display[state]:state.slice(0,96)+(unit?' '+unit:'');
        }
      }
      if(node.textContent!==text)node.textContent=text;
      if(hideInvalid)hideInvalid.hidden=!confirmed;
      if(stampNode){
        const stamp=confirmed?Date.parse(sample?.last_updated):NaN;
        stampNode.hidden=!Number.isFinite(stamp);
        if(Number.isFinite(stamp)){const date=new Date(stamp);
          const iso=date.toISOString();
          if(stampNode.dateTime!==iso){stampNode.dateTime=iso;stampNode.textContent='· Letzte Meldung: '+date.toLocaleString('de-DE');}
        }else{stampNode.removeAttribute('datetime');stampNode.textContent='';}
      }
    };
    node.syncReading(this.ha.states);
  }
  workspaceSearchKey(value){
    return String(value??'').toLocaleLowerCase('de-DE').normalize('NFD')
      .replace(/\p{M}/gu,'').replaceAll('ß','ss');
  }
  workspaceFavorites(rows){
    const allowed=new Set(rows.map(row=>row.anchor));
    const actor=this.ha?.user?.id;
    const storeKey=typeof actor==='string'&&actor?'pilotsuite.zone-favorites.v1:'+actor:null;
    let storage=null, value=this.zoneFavoritesFallback??[];
    if(storeKey){
      try{
        storage=this.ownerDocument.defaultView.localStorage;
        const raw=storage.getItem(storeKey);
        if(raw&&raw.length<=20000)value=JSON.parse(raw);
      }catch{storage=null;}
    }
    const selected=new Set(Array.isArray(value)?value.filter(anchor=>allowed.has(anchor)):[]);
    return {selected,save:()=>{
      this.zoneFavoritesFallback=[...selected];
      if(!storage)return;
      try{storage.setItem(storeKey,JSON.stringify([...selected]));}catch{ /* keep this session */ }
    }};
  }
  workspaceZoneFilterSession(){
    const actor=this.ha?.user?.id;
    const key=typeof actor==='string'&&actor?'pilotsuite.zone-filters.v1:'+actor:null;
    let storage=null;
    if(key)try{storage=this.ownerDocument.defaultView.sessionStorage;}catch{ /* no persistent filters */ }
    if(this.zoneFilterOwner!==key){
      this.zoneFilterOwner=key;
      let saved=null;
      try{
        const raw=storage?.getItem(key);
        if(raw&&raw.length<=128)saved=JSON.parse(raw);
      }catch{ /* ignore unavailable or invalid preferences */ }
      this.zonePresenceOnly=saved?.presence===true;
      this.zoneMediaOnly=saved?.music===true;
      this.zoneWindowsOnly=saved?.windows===true;
    }
    return ()=>{
      if(!storage)return;
      try{
        if(!this.zonePresenceOnly&&!this.zoneMediaOnly&&!this.zoneWindowsOnly)storage.removeItem(key);
        else storage.setItem(key,JSON.stringify({presence:this.zonePresenceOnly,
          music:this.zoneMediaOnly,windows:this.zoneWindowsOnly}));
      }catch{ /* keep changes on this view */ }
    };
  }
  workspaceZoneCards(rows,{onSelect=null}={}){
    const overview=!onSelect;
    const saveFilters=overview?this.workspaceZoneFilterSession():()=>{};
    const favorites=overview?this.workspaceFavorites(rows):null;
    const entries=[];
    const sortCards=()=>{
      if(!favorites)return;
      for(const row of [...entries].sort((a,b)=>Number(favorites.selected.has(b.anchor))-Number(favorites.selected.has(a.anchor)))){
        list.append(row.entry);
      }
    };
    const list=document.createElement('ul');list.className='ps-zone-list';
    list.setAttribute('aria-label','Habitus-Zonen');list.dataset.psZoneOverview='';
    for(const row of rows){
      const entry=document.createElement('li'), card=document.createElement('button'),
        title=document.createElement('strong'), arrow=document.createElement('span');
      card.type='button';title.textContent=row.name;arrow.textContent='›';
      arrow.className='ps-zone-chevron';arrow.setAttribute('aria-hidden','true');
      const presence=this.workspacePresence(row.anchor);
      card.append(title,presence,arrow);
      const players=overview&&Array.isArray(row.players)?[...new Set(row.players
        .filter(entity=>typeof entity==='string'&&/^media_player\.[a-z0-9_]{1,128}$/.test(entity)))].slice(0,16):[];
      if(players.length){
        const playback=document.createElement('span');playback.className='ps-zone-media-status';playback.hidden=true;
        playback.syncState=states=>{
          const active=(!this.offline?players.map(entity=>states?.[entity]):[]).filter(sample=>
            sample?.state==='playing'&&!sample.attributes?.restored&&!sample.attributes?.assumed_state);
          const title=active.length===1&&typeof active[0].attributes?.media_title==='string'
            ?active[0].attributes.media_title.trim().slice(0,120):'';
          const message=active.length?'♫ Musik läuft'+(title?' · '+title:active.length>1?' · '+active.length+' Lautsprecher':''):'';
          if(playback.textContent!==message)playback.textContent=message;
          playback.hidden=!message;
        };
        card.append(playback);
      }
      const windows=overview&&Array.isArray(row.windows)?[...new Set(row.windows.filter(entity=>
        typeof entity==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(entity)))].slice(0,32):[];
      if(windows.length){
        const open=document.createElement('span');open.className='ps-zone-window-status';open.hidden=true;
        open.syncState=states=>{
          const count=(!this.offline?windows:[]).filter(entity=>{
            const row=states?.[entity];return row?.state==='on'&&row?.attributes?.device_class==='window'
              &&!row.attributes.restored&&!row.attributes.assumed_state;
          }).length;
          const text=count>1?count+' Fenster offen':count?'Fenster offen':'';
          if(open.textContent!==text)open.textContent=text;
          open.hidden=!text;
        };
        card.append(open);
      }
      if(overview&&Array.isArray(row.climate_summary)){
        const climate=document.createElement('span');climate.className='ps-zone-climate-summary';
        for(const [kind,label] of [['temperature','Temperatur'],['humidity','Luftfeuchte']]){
          const reading=row.climate_summary.find(item=>item?.kind===kind&&typeof item.entity==='string');
          if(!reading)continue;
          const item=document.createElement('span'),caption=document.createElement('span'),value=document.createElement('span');
          item.className='ps-zone-climate-item';caption.className='ps-zone-climate-label';
          value.className='ps-zone-climate-value';caption.textContent=label;
          item.append(caption,' ',value);climate.append(item);
          this.mountWorkspaceReading(value,reading,{metric:true,hideInvalid:item});
        }
        if(climate.childElementCount)card.append(climate);
      }
      card.onclick=()=>{if(!card.isConnected||this.offline)return;(onSelect??(anchor=>this.selectWorkspaceLocation(anchor)))(row.anchor);};
      const name=this.workspaceSearchKey(row.name),rooms=[],devices=[];
      entry.append(card);list.append(entry);entries.push({entry,presence,anchor:row.anchor,name,rooms,devices});
      if(overview)for(const {items,kind,labelText,cardType,pattern} of [
        {items:row.search_lights,kind:'light',labelText:'Licht',cardType:'Lichtkarte',pattern:/^light\.[a-z0-9_]{1,128}$/},
        {items:row.search_outlets,kind:'outlet',labelText:'Steckdosen',cardType:'Steckdosenkarte',pattern:/^switch\.[a-z0-9_]{1,128}$/},
        {items:row.search_history,kind:'history',labelText:'Sensorverlauf',cardType:'Verlauf',pattern:/^sensor\.[a-z0-9_]{1,128}$/},
        {items:row.search_scenes,kind:'scene',labelText:'Szenen',cardType:'Szenenkarte',pattern:/^scene\.[a-z0-9_]{1,128}$/},
        {items:row.search_thermostats,kind:'climate',labelText:'Raumklima',cardType:'Thermostatkarte',pattern:/^climate\.[a-z0-9_]{1,128}$/},
        {items:row.search_vacuums,kind:'vacuum',labelText:'Reinigung',cardType:'Saugerkarte',pattern:/^vacuum\.[a-z0-9_]{1,128}$/},
      ]){
        if(!Array.isArray(items))continue;
        const links=document.createElement('div');links.className='ps-zone-search-rooms ps-zone-search-devices';
        links.dataset.searchDeviceKind=kind;links.hidden=true;
        const seen=new Set(), group=[];
        for(const device of items.slice(0,64)){
          if(typeof device?.name!=='string'||!device.name.trim()||typeof device.entity!=='string'||
            !pattern.test(device.entity)||seen.has(device.entity)||kind==='history'&&!this.historySource(device))continue;
          seen.add(device.entity);
          const link=document.createElement('button');link.type='button';link.textContent=device.name;link.hidden=true;
          link.setAttribute('aria-label',cardType+' öffnen: '+device.name+' · '+row.name);
          link.onclick=()=>{
            if(!link.isConnected||this.offline)return;
            if(kind==='history')this.showNativeBrain(row.anchor,null,{entity:device.entity,unit:device.unit,room:null});
            else this.selectWorkspaceLocation(row.anchor,null,device.entity);
          };
          group.push({link,links,name:this.workspaceSearchKey(device.name)});
          links.append(link);
        }
        if(group.length){
          const label=document.createElement('span');label.className='ps-zone-search-rooms-label';
          label.textContent=labelText;links.prepend(label);entry.append(links);devices.push(group);
        }
      }
      if(overview&&Array.isArray(row.search_rooms)){
        const links=document.createElement('div');links.className='ps-zone-search-rooms';links.hidden=true;
        const paths=new Set();
        for(const room of row.search_rooms.slice(0,32)){
          if(typeof room?.name!=='string'||!room.name.trim()||typeof room.path!=='string'||
            !/^[a-z0-9][a-z0-9_-]{0,95}$/.test(room.path)||paths.has(room.path))continue;
          paths.add(room.path);
          const link=document.createElement('button');link.type='button';link.textContent=room.name;
          link.setAttribute('aria-label','Teilraum öffnen: '+room.name);
          link.hidden=true;
          link.onclick=()=>{if(link.isConnected&&!this.offline)this.selectWorkspaceLocation(row.anchor,room.path);};
          rooms.push({link,links,name:this.workspaceSearchKey(room.name)});
          links.append(link);
        }
        if(rooms.length){
          const roomLabel=document.createElement('span');roomLabel.className='ps-zone-search-rooms-label';
          roomLabel.textContent='Teilräume';links.prepend(roomLabel);entry.append(links);
        }
      }
      if(favorites){
        entry.className='ps-zone-favorite-entry';card.className='ps-zone-open';
        const pin=document.createElement('button');
        pin.className='ps-zone-favorite-toggle';pin.type='button';
        pin.setAttribute('aria-label','Favorit: '+row.name);
        const update=()=>{
          const saved=favorites.selected.has(row.anchor);
          pin.setAttribute('aria-pressed',String(saved));
          pin.textContent=saved?'★':'☆';
        };
        pin.onclick=()=>{
          if(!pin.isConnected||this.offline)return;
          if(favorites.selected.has(row.anchor))favorites.selected.delete(row.anchor);
          else favorites.selected.add(row.anchor);
          favorites.save();update();sortCards();
          pin.focus({preventScroll:true});
        };
        update();entry.append(pin);
      }
    }
    sortCards();
    const mediaFilterAvailable=overview&&entries.some(({entry})=>entry.querySelector('.ps-zone-media-status'));
    const windowFilterAvailable=overview&&entries.some(({entry})=>entry.querySelector('.ps-zone-window-status'));
    if(!mediaFilterAvailable&&overview)this.zoneMediaOnly=false;
    if(!windowFilterAvailable&&overview)this.zoneWindowsOnly=false;
    if(entries.length>4||mediaFilterAvailable||windowFilterAvailable){
      const search=document.createElement('div'),label=document.createElement('label'),input=document.createElement('input'),
        actions=document.createElement('div'),clear=document.createElement('button'),current=document.createElement('button'),
        reset=document.createElement('button'),
        chips=document.createElement('div'),music=document.createElement('button'),openWindows=document.createElement('button'),
        count=document.createElement('p');
      search.className='zone-rule-search ps-zone-search';
      label.textContent='Habitus-Zonen suchen';
      input.type='search';input.autocomplete='off';input.maxLength=96;input.placeholder=overview?(entries.some(row=>row.devices.length)?'Zone, Teilraum oder Gerät':'Zone oder Teilraum'):'Zonenname';
      input.value=overview?(this.zoneSearchQuery??''):'';
      label.append(input);clear.type='button';clear.textContent='Suche leeren';
      current.type='button';current.textContent='Nur anwesende Zonen';
      current.setAttribute('aria-pressed',String(!!this.zonePresenceOnly));
      music.type='button';music.textContent='Nur Zonen mit Musik';
      music.setAttribute('aria-pressed',String(!!this.zoneMediaOnly));
      openWindows.type='button';openWindows.textContent='Nur offene Fenster';
      openWindows.setAttribute('aria-pressed',String(!!this.zoneWindowsOnly));
      const statusBadge=(button,label)=>{
        const value=document.createElement('span');value.className='ps-zone-filter-count';value.hidden=true;
        value.setAttribute('aria-hidden','true');button.append(value);
        return (total)=>{
          const description=total ? label(total) : null;
          if(button.getAttribute('aria-description')!==description){
            if(description)button.setAttribute('aria-description',description);
            else button.removeAttribute('aria-description');
          }
          if(total&&value.textContent!==String(total))value.textContent=String(total);
          value.hidden=!total;
        };
      };
      const countPresence=statusBadge(current,n=>n===1?'In 1 Zone ist jemand anwesend':'In '+n+' Zonen ist jemand anwesend');
      const countMusic=statusBadge(music,n=>n===1?'1 Zone spielt Musik':n+' Zonen spielen Musik');
      const countWindows=statusBadge(openWindows,n=>n===1?'1 Zone hat offene Fenster':n+' Zonen haben offene Fenster');
      const updateBadgeCounts=()=>{
        let present=0,playing=0,opened=0;
        for(const {entry,presence} of entries){
          if(presence.dataset.state==='on')present++;
          if(entry.querySelector('.ps-zone-media-status')?.hidden===false)playing++;
          if(entry.querySelector('.ps-zone-window-status')?.hidden===false)opened++;
        }
        countPresence(present);countMusic(playing);countWindows(opened);
      };
      count.setAttribute('role','status');chips.className='ps-zone-filter-chips';
      actions.className='ps-zone-search-status';actions.append(count);
      if(overview){
        chips.append(current);
        if(mediaFilterAvailable)chips.append(music);
        if(windowFilterAvailable)chips.append(openWindows);
        actions.append(chips);
      }
      reset.type='button';reset.textContent='Filter zurücksetzen';reset.className='ps-zone-reset-filters';
      if(overview)actions.append(reset);
      actions.append(clear);search.append(label,actions);
      const filter=()=>{
        if(overview)this.zoneSearchQuery=input.value;
        const presenceOnly=overview&&this.zonePresenceOnly;
        const musicOnly=mediaFilterAvailable&&this.zoneMediaOnly;
        const windowsOnly=windowFilterAvailable&&this.zoneWindowsOnly;
        reset.hidden=!(presenceOnly||musicOnly||windowsOnly);
        const terms=this.workspaceSearchKey(input.value).trim().split(/\s+/).filter(Boolean);
        let matches=0,unconfirmed=0,deviceMatchesClipped=false;
        for(const {entry,presence,name,rooms,devices} of entries){
          const zoneMatched=terms.every(term=>name.includes(term));
          const matchedRooms=terms.length?rooms.filter(room=>terms.every(term=>
            name.includes(term)||room.name.includes(term))&&terms.some(term=>room.name.includes(term))):[];
          for(const row of rooms)row.link.hidden=!matchedRooms.includes(row);
          if(rooms.length)rooms[0].links.hidden=!matchedRooms.length;
          let hasDeviceMatch=false;
          for(const group of devices){
            const deviceMatches=terms.length&&terms.join('').length>=3?group.filter(device=>
              terms.every(term=>name.includes(term)||device.name.includes(term))&&
              terms.some(term=>!name.includes(term)&&device.name.includes(term))):[];
            deviceMatchesClipped||=deviceMatches.length>6;
            const matchedDevices=deviceMatches.slice(0,6);
            for(const row of group)row.link.hidden=!matchedDevices.includes(row);
            group[0].links.hidden=!matchedDevices.length;
            hasDeviceMatch||=!!matchedDevices.length;
          }
          const named=zoneMatched||matchedRooms.length>0||hasDeviceMatch;
          const playing=entry.querySelector('.ps-zone-media-status')?.hidden===false;
          const windowOpen=entry.querySelector('.ps-zone-window-status')?.hidden===false;
          const shown=named&&(!presenceOnly||presence.dataset.state==='on')&&(!musicOnly||playing)&&(!windowsOnly||windowOpen);
          if(!shown&&entry.contains?.(this.shadowRoot.activeElement)){
            if(windowsOnly&&!windowOpen)openWindows.focus({preventScroll:true});
            else if(musicOnly&&!playing)music.focus({preventScroll:true});
            else if(presenceOnly)current.focus({preventScroll:true});
          }
          if(!shown&&named&&(!musicOnly||playing)&&(!windowsOnly||windowOpen)&&presence.dataset.state==='unknown')unconfirmed++;
          if(entry.hidden===shown)entry.hidden=!shown;
          if(shown)matches++;
        }
        const label=windowsOnly?
          (matches?matches+' '+(matches===1?'Zone':'Zonen')+' mit offenen Fenstern':'Keine passende Zone mit offenen Fenstern')+
            (musicOnly?' und laufender Musik':'')+
            (presenceOnly&&unconfirmed?' · '+unconfirmed+' mit unbekannter Anwesenheit':matches?'':'.'):
          musicOnly?
          (matches?matches+' '+(matches===1?'Zone':'Zonen')+' mit laufender Musik':'Keine passende Zone mit laufender Musik.')+
            (presenceOnly&&unconfirmed?' · '+unconfirmed+' mit unbekannter Anwesenheit':''):
          presenceOnly?
          (matches?matches+' anwesende '+(matches===1?'Zone':'Zonen'):'Keine passende Zone mit bestätigter Anwesenheit.')+
            (unconfirmed?' · '+unconfirmed+' mit unbekannter Anwesenheit':''):
          (!matches?'Keine passende Habitus-Zone.':
            (terms.length?matches+' von '+entries.length+' Zonen':entries.length+' Habitus-Zonen'));
        const limitNote=deviceMatchesClipped?' · Weitere Gerätetreffer: Suche genauer eingrenzen.':
          overview&&terms.length&&rows.some(row=>row.search_cards_partial===true)?
            ' · Weitere Gerätekarten findest du in den Zonen.':'';
        if(count.textContent!==label+limitNote)count.textContent=label+limitNote;
        clear.hidden=!input.value;
      };
      current.onclick=()=>{
        this.zonePresenceOnly=!this.zonePresenceOnly;
        current.setAttribute('aria-pressed',String(this.zonePresenceOnly));
        saveFilters();filter();
      };
      music.onclick=()=>{
        this.zoneMediaOnly=!this.zoneMediaOnly;
        music.setAttribute('aria-pressed',String(this.zoneMediaOnly));saveFilters();filter();
      };
      openWindows.onclick=()=>{
        this.zoneWindowsOnly=!this.zoneWindowsOnly;
        openWindows.setAttribute('aria-pressed',String(this.zoneWindowsOnly));saveFilters();filter();
      };
      reset.onclick=()=>{
        this.zonePresenceOnly=this.zoneMediaOnly=this.zoneWindowsOnly=false;
        for(const toggle of [current,music,openWindows])toggle.setAttribute('aria-pressed','false');
        saveFilters();filter();input.focus({preventScroll:true});
      };
      if(overview)list.applyPresenceFilter=()=>{
        updateBadgeCounts();
        if(this.zonePresenceOnly||this.zoneMediaOnly||this.zoneWindowsOnly)filter();
      };
      input.addEventListener('input',filter);
      clear.onclick=()=>{input.value='';filter();input.focus();};
      filter();this.shadowRoot.append(search);
    }
    this.shadowRoot.append(list);this.syncWorkspacePresence();
  }
  mountWorkspaceRooms(anchor,rooms){
    if(!Array.isArray(rooms)||!rooms.length)return;
    const block=document.createElement('section'),title=document.createElement('h2'),
      note=document.createElement('p'),list=document.createElement('ul');
    block.className='ps-workspace-section ps-subrooms';block.setAttribute('aria-label','Teilräume');
    title.textContent='Teilräume';note.textContent='Messwerte und Geräte je Teilraum.';
    list.className='ps-zone-list ps-subroom-list';
    const paths=new Set();
    for(const room of rooms){
      if(typeof room?.name!=='string'||!room.name.trim()||typeof room.path!=='string'||
         !/^[a-z0-9][a-z0-9_-]{0,95}$/.test(room.path)||paths.has(room.path))continue;
      paths.add(room.path);
      const item=document.createElement('li'),choose=document.createElement('button'),
        name=document.createElement('strong'),arrow=document.createElement('span');
      choose.type='button';name.textContent=room.name;
      arrow.textContent='›';arrow.className='ps-zone-chevron';arrow.setAttribute('aria-hidden','true');
      choose.append(name,arrow);choose.onclick=()=>{if(choose.isConnected)this.selectWorkspaceLocation(anchor,room.path);};
      item.append(choose);list.append(item);
    }
    if(paths.size){block.append(title,note,list);this.shadowRoot.append(block);}
  }
  workspaceZoneContext(anchor,data,room){
    const context=document.createElement('section'), label=document.createElement('p'),
      evidence=document.createElement('details'), summary=document.createElement('summary'),
      note=document.createElement('p'), title=document.createElement('h2'), presence=document.createElement('div');
    context.className='ps-zone-context ps-zone-summary';context.setAttribute('aria-label','Auf einen Blick');
    title.textContent='Auf einen Blick';presence.className='ps-zone-summary-presence';
    label.textContent=room?`Teilraum von ${data.zone} · Anwesenheit der Gesamtzone`:'Anwesenheit dieser Zone';
    const indicator=this.workspacePresence(anchor);indicator.setAttribute('role','status');
    summary.textContent='Woher kommt der Status?';
    note.textContent='Quelle: „'+data.zone+'“, der zugeordnete Anwesenheitssensor in Home Assistant. Sein Zustand zeigt nicht, welcher Auslöser ihn gesetzt hat.';
    evidence.append(summary,note);presence.append(label,indicator);context.append(title,presence,evidence);
    this.shadowRoot.append(context);this.syncWorkspacePresence();
    return {context,evidence};
  }
  async workspaceRuns(anchor){return (await this.workspaceBrainSnapshot(anchor)).runs;}
  async workspaceBrainSnapshot(anchor){
    const response=await this.call('brain_runs',{anchor});
    if(!Array.isArray(response?.runs))throw Error('Regelspuren nicht verfügbar');
    const runs=response.runs.filter(row=>row?.status==='confirmed_run'&&
      /^(binary_sensor|sensor)\.[a-z0-9_]+$/.test(row.input)&&/^automation\.[a-z0-9_]+$/.test(row.rule)&&
      /^action\/\d+(?:\/[a-z_0-9]+)*$/.test(row.action_path)&&Number.isFinite(Date.parse(row.started))&&
      row.action_dispatch==='unconfirmed'&&row.effect==='unconfirmed').slice(0,4)
      .map(row=>({...row,resolved_targets:(Array.isArray(row.resolved_targets)?row.resolved_targets:[])
        .filter(entity=>typeof entity==='string'&&/^[a-z_]+\.[a-z0-9_]+$/.test(entity)).slice(0,8)}));
    return {runs,activePaths:Array.isArray(response.active_paths)&&response.active_paths.length<=64?response.active_paths:null};
  }
  currentBrainActivePaths(paths,states){
    if(!Array.isArray(paths)||paths.length>64)return [];
    const stamp=value=>typeof value==='string'&&value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/);
    const matches=(entity,report,context,domain)=>{
      if(typeof entity!=='string'||!entity.startsWith(domain+'.')||typeof context!=='string'||!context)return false;
      const state=states?.[entity],expected=stamp(report),live=stamp(state?.last_updated);
      if(!expected||!live||expected[1]!==live[1]||state?.context?.id!==context)return false;
      // The native HA frontend can truncate fractional seconds to milliseconds.
      // Compare at that precision only after the actual authorized state context matches.
      const places=(live[2]?.length??0)>3?6:3;
      return (expected[2]??'').padEnd(6,'0').slice(0,places)===(live[2]??'').padEnd(6,'0').slice(0,places);
    };
    return paths.filter(row=>row&&matches(row.timer,row.timer_updated,row.timer_context,'timer')&&
      (row.light&&!row.switch?matches(row.light,row.light_updated,row.light_context,'light'):
       row.switch&&!row.light?matches(row.switch,row.switch_updated,row.switch_context,'switch'):false));
  }
  brainTimerEventMarkers(timers,states,now=Date.now()){
    const current=new Map();
    for(const entity of timers){
      const state=states?.[entity],ctx=state?.context?.id;
      if(state?.state!=='active'||state.attributes?.restored||state.attributes?.assumed_state||
          typeof ctx!=='string'||!ctx)continue;
      const due=Date.parse(state.attributes?.finishes_at);
      if(!Number.isFinite(due)||due<=now)continue;
      current.set(entity,ctx+':'+due);
    }
    return current;
  }
  sameWorkspaceRun(a,b){
    return !!a&&!!b&&['started','input','rule','action_path'].every(key=>a[key]===b[key]);
  }
  workspaceRunObservation(){
    let last=null,baseline=false,newestSeen=-Infinity;
    return {
      get hasBaseline(){return baseline;},
      lost(){baseline=false;last=null;},
      observe:row=>{
        const started=Date.parse(row?.started);
        if(!Number.isFinite(started)){baseline=true;last=null;return 'empty';}
        const same=this.sameWorkspaceRun(row,last),isNew=baseline&&started>newestSeen;
        last=row;baseline=true;newestSeen=Math.max(started,newestSeen);
        return same?'unchanged':isNew?'live':'history';
      },
    };
  }
  workspaceRunName(entity){return this.ha.states?.[entity]?.attributes?.friendly_name||entity;}
  workspaceRunText(row){
    const targets=row.resolved_targets.map(entity=>this.workspaceRunName(entity));
    return this.workspaceRunName(row.input)+' → '+this.workspaceRunName(row.rule)+
      (targets.length?' · Ziel aus Regelspur: '+targets.join(', '):'')+' · Gerätebefehl und Wirkung nicht belegt.';
  }
  mountWorkspaceRuns(anchor,seq){
    const details=document.createElement('details'), summary=document.createElement('summary'),
      note=document.createElement('p'), result=document.createElement('div'), refresh=document.createElement('button'),
      checked=document.createElement('p'),message=document.createElement('p');
    details.className='ps-zone-context ps-zone-runs';
    summary.textContent='Was ist in dieser Zone gelaufen?';
    note.textContent='Bestätigte Sensor-Regelspuren für die 15 Minuten vor dem Abruf. Kein Nachweis für aktuelle Anwesenheit.';
    checked.className='ps-run-check';checked.hidden=true;
    message.className='ps-run-message';message.setAttribute('role','status');
    refresh.type='button';refresh.textContent='Regelspuren aktualisieren';
    let request=0;
    const load=async()=>{
      const id=++request;
      const active=()=>id===request&&this.seq===seq&&details.isConnected&&details.open&&!this.offline;
      if(!active())return;
      refresh.setAttribute('aria-disabled','true');checked.hidden=true;checked.replaceChildren();
      result.replaceChildren();message.textContent='Regelspuren werden gelesen …';
      try{
        const rows=await this.workspaceRuns(anchor);
        if(!active())return;
        const now=new Date(),timestamp=document.createElement('time');
        timestamp.dateTime=now.toISOString();
        timestamp.textContent=now.toLocaleString('de-DE',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
        checked.append('Abgerufen: ',timestamp,' Uhr · '+(rows.length===1?'1 Spur angezeigt':rows.length+' Spuren angezeigt'));
        checked.hidden=false;
        if(!rows.length){message.textContent='Keine bestätigte Regelspur in den letzten 15 Minuten.';return;}
        message.textContent=rows.length===1?'Eine bestätigte Regelspur geladen.':rows.length+' bestätigte Regelspuren geladen.';
        const list=document.createElement('ul');list.className='ps-run-list';
        for(const row of rows){
          const item=document.createElement('li'), time=document.createElement('time');
          time.dateTime=row.started;
          time.textContent=new Date(row.started).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
          const jump=document.createElement('button');
          jump.type='button';jump.textContent='Regelschritt im Brain ansehen';
          jump.setAttribute('aria-label','Regelschritt im Brain ansehen · '+this.workspaceRunName(row.rule));
          jump.onclick=()=>{if(active()&&jump.isConnected)this.showNativeBrain(anchor,row);};
          const evidence=document.createElement('dl'), caveat=document.createElement('p');
          evidence.className='ps-run-fields';
          const field=(label,value)=>{
            const term=document.createElement('dt'), description=document.createElement('dd');
            term.textContent=label;description.textContent=value;evidence.append(term,description);
          };
          field('Sensor',this.workspaceRunName(row.input));
          field('Regel',this.workspaceRunName(row.rule));
          if(row.resolved_targets.length)field('Ziel aus Regelspur',row.resolved_targets.map(entity=>this.workspaceRunName(entity)).join(', '));
          caveat.className='ps-run-caveat';caveat.textContent='Gerätebefehl und Wirkung nicht belegt.';
          item.append(time,evidence,caveat,jump);list.append(item);
        }
        result.replaceChildren(list);
      }catch{if(active())message.textContent='Regelspuren für diese Zone konnten nicht abgerufen werden.';}
      finally{if(active())refresh.removeAttribute('aria-disabled');}
    };
    details.addEventListener('toggle',()=>{if(details.open)load();else request++;});
    refresh.onclick=()=>{if(refresh.getAttribute('aria-disabled')!=='true')load();};
    details.append(summary,note,checked,refresh,message,result);this.shadowRoot.append(details);
  }
  workspaceSection(title,kind,{hidden=false,grid=false}={}){
    const section=document.createElement('section'),heading=document.createElement('h2'),body=document.createElement('div');
    heading.textContent=title;section.className='ps-workspace-section';section.dataset.psSection=kind;
    section.setAttribute('aria-label',title);section.hidden=hidden;
    if(grid)body.className='device-grid';
    section.append(heading,body);this.shadowRoot.append(section);
    return {section,body};
  }
  mountWorkspaceJumps(seq,room){
    const nav=document.createElement('nav'),list=document.createElement('ul'),back=document.createElement('button');
    back.type='button';back.className='ps-zone-jump-return';back.textContent='Zur Bereichsauswahl';
    nav.className='ps-zone-jumps';nav.hidden=true;
    nav.setAttribute('aria-label',room?'Bereiche dieses Teilraums':'Bereiche dieser Zone');
    nav.append(list);this.shadowRoot.append(nav);
    const entries=new Map();
    let source=null,target=null;
    const available=()=>seq===this.seq&&nav.isConnected&&!this.offline;
    back.onclick=()=>{
      if(!available()||nav.hidden||!source?.isConnected||source.parentElement.hidden)return;
      source.focus({preventScroll:true});
      source.scrollIntoView({block:'start',inline:'nearest'});
      back.remove();source=null;target=null;
    };
    return ()=>{
      if(!available())return;
      let count=0;
      const sections=[...this.shadowRoot.querySelectorAll('.ps-workspace-section,.ps-workspace-sensors'),
        ...this.shadowRoot.querySelectorAll('.ps-zone-runs')];
      for(const section of sections){
        if(section.dataset.psSection==='scene-favorite')continue;
        const sensorList=section.matches('.ps-workspace-sensors'),runList=section.matches('.ps-zone-runs');
        const heading=section.querySelector(sensorList||runList?'summary':'h2');
        if(!heading)continue;
        let item=entries.get(section);
        if(!item){
          item=document.createElement('li');
          const button=document.createElement('button');button.type='button';
          button.textContent=sensorList?'Sensorwerte':runList?'Regelspuren':heading.textContent;
          button.onclick=()=>{
            if(!available()||!section.isConnected||section.hidden)return;
            if(sensorList||runList)section.open=true;
            else heading.tabIndex=-1;
            source=button;target=section;section.after(back);back.hidden=false;
            heading.focus({preventScroll:true});
            heading.scrollIntoView({block:'start',inline:'nearest'});
          };
          item.append(button);list.append(item);entries.set(section,item);
        }
        item.hidden=section.hidden;
        if(!item.hidden&&!sensorList&&!runList)count++;
      }
      nav.hidden=count<3;
      if(target)back.hidden=nav.hidden||target.hidden;
    };
  }
  workspaceLocation(){return {anchor:this.anchor??null,room:this.room??null};}
  consumeUtilityReturn(){
    const win=this.ownerDocument?.defaultView;
    if(this.embedded||this.dataset?.pilotAppShell==='true'||win?.location.pathname!=='/pilotsuite-zone')return null;
    const token=/^\?ps-return=([a-f0-9]{32})$/.exec(win.location.search)?.[1];
    if(!token||!this.ha?.user?.id)return null;
    try{
      // The fixed URL holds only an opaque token. No permission, draft or action is restored.
      win.history.replaceState(win.history.state,'','/pilotsuite-zone');
      const key='ps-native-utility-return';
      const handoff=JSON.parse(win.sessionStorage.getItem(key)??'null');
      if(handoff?.token!==token)return null;
      win.sessionStorage.removeItem(key);
      const age=Date.now()-handoff.created;
      if(this.ha.user.is_admin!==true||!Number.isFinite(age)||age<0||age>30*60*1000)return null;
      return this.nativeZoneHistoryState({psNativeHostZone:handoff.location});
    }catch{return null;}
  }
  keepUtilityReturn(event,path){
    const win=this.nativeZoneHistoryWindow();
    if(!win||event.defaultPrevented||event.button!==0||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||
      this.ha?.user?.is_admin!==true||!['/pilotsuite-dokumentation','/pilotsuite-swagger'].includes(path))return;
    const saved=this.nativeZoneHistoryState(win.history.state);
    const actor=this.ha.user?.id;
    const candidate=saved??{view:'zones',...this.workspaceLocation()};
    // Deliberately keep only the workspace destination, never an editor draft,
    // a selected control, or an unfinished Swagger/zone action.
    const {view,anchor,room}=candidate;
    const location={view,anchor,room,actor};
    if(!this.nativeZoneHistoryState({psNativeHostZone:location})||(!anchor&&view==='zones'))return;
    try{
      const token=Array.from(win.crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
      win.sessionStorage.setItem('ps-native-utility-return',JSON.stringify({token,created:Date.now(),location}));
      event.preventDefault();
      win.location.assign(path+'?ps-return='+token);
    }catch{/* ordinary link remains a valid navigation */}
  }
  nativeZoneHistoryWindow(){
    const win=this.ownerDocument?.defaultView;
    // The app shell already owns its own history. Only the normal, same-session
    // HA sidebar panel should create these local zone navigation entries.
    return !this.embedded&&this.dataset?.pilotAppShell!=='true'&&
      /^\/pilotsuite-zone\/?$/.test(win?.location.pathname??'')&&!win.location.search?win:null;
  }
  nativeHistoryRule(rule){
    return typeof rule==='string'&&/^automation\.[a-z0-9_]{1,128}$/.test(rule)?rule:null;
  }
  nativeHistorySensor(detail){
    if(typeof detail?.entity!=='string'||!/^(sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(detail.entity)||
      !['°C','°F','%','lx','lux',null].includes(detail.unit))return null;
    const room=detail.room??null;
    if(room!==null&&(typeof room!=='string'||!/^[a-z0-9][a-z0-9_-]{0,95}$/.test(room)))return null;
    return {entity:detail.entity,unit:detail.unit,room};
  }
  nativeZoneHistoryState(state){
    const value=state?.psNativeHostZone;
    const actor=this.ha?.user?.id;
    if(typeof actor!=='string'||!actor||!value||value.actor!==actor)return null;
    const view=value.view??'zones';
    if(!['zones','brain','rules','editor','settings'].includes(view)||(view==='editor'&&!this.nativeZoneEditorAvailable()))return null;
    if(value.anchor===null&&value.room===null)return {view,anchor:null,room:null};
    if(typeof value.anchor!=='string'||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(value.anchor))return null;
    if(value.room!==null&&(typeof value.room!=='string'||!/^[a-z0-9][a-z0-9_-]{0,95}$/.test(value.room)))return null;
    if(view!=='zones'&&value.room!==null)return null;
    const location={view,anchor:value.anchor,room:value.room};
    const rule=view==='brain'?this.nativeHistoryRule(value.rule):null;
    const sensor=view==='brain'&&!rule?this.nativeHistorySensor(value.sensor):null;
    if(rule)location.rule=rule;
    if(sensor)location.sensor=sensor;
    return location;
  }
  restoreNativeZoneHistory(state){
    this.nativeHistoryRestoring=true;
    try{
      this.anchor=state.anchor;this.room=state.room;
      if(state.view==='brain')this.showNativeBrain(state.anchor,null,state.rule?{rule:state.rule}:state.sensor??null);
      else if(state.view==='rules')this.showNativeRules(state.anchor);
      else if(state.view==='editor')this.showNativeZoneEditor(state.anchor);
      else if(state.view==='settings')this.showNativeSettings(state.anchor,{focus:true});
      else this.showWorkspace({focus:true});
    }finally{this.nativeHistoryRestoring=false;}
  }
  mountNativeZoneHistory(win){
    if(this.nativeHistoryCleanup)return;
    this.nativeHistoryLocation=this.nativeZoneHistoryState(win.history.state);
    const restore=event=>{
      if(!this.isConnected||this.offline||this.nativeZoneHistoryWindow()!==win)return;
      const state=this.nativeZoneHistoryState(event.state);
      if(!state)return;
      // HA's original-entity dialog can use its own browser-history entry.
      // Returning to the same PilotSuite destination must not redraw the map.
      if(JSON.stringify(state)===JSON.stringify(this.nativeHistoryLocation))return;
      this.nativeHistoryLocation=state;
      if(this.nativeView==='rules'){
        for(const card of this.shadowRoot.querySelectorAll('[data-rule-draft]'))card.keepNativeHistoryDraft?.();
      }
      this.restoreNativeZoneHistory(state);
    };
    win.addEventListener('popstate',restore);
    this.nativeHistoryCleanup=()=>win.removeEventListener('popstate',restore);
  }
  rememberNativeZoneHistory(before,after){
    const win=this.nativeZoneHistoryWindow(),actor=this.ha?.user?.id;
    const beforeView=before.view??'zones',afterView=after.view??'zones';
    if(!win||typeof actor!=='string'||!actor||!['zones','brain','rules','editor','settings'].includes(afterView)||
      beforeView===afterView&&before.anchor===after.anchor&&before.room===after.room&&before.rule===after.rule&&
        before.sensor?.entity===after.sensor?.entity&&before.sensor?.unit===after.sensor?.unit&&
        before.sensor?.room===after.sensor?.room)return;
    const value=location=>({...win.history.state,psNativeHostZone:{...location,actor}});
    try{
      // Write read-only navigation only, never actions, authentication data or drafts.
      win.history.replaceState(value(before),'',win.location.href);
      win.history.pushState(value(after),'',win.location.href);
      this.nativeHistoryLocation=this.nativeZoneHistoryState(win.history.state);
    }catch{ /* navigation still works if browser history is unavailable */ }
  }
  selectWorkspaceLocation(anchor,room=null,device=null){
    if(this.offline)return;
    const before=this.workspaceLocation();
    this.anchor=anchor;this.room=room;
    if(!this.nativeView)this.rememberNativeZoneHistory(before,this.workspaceLocation());
    if((before.anchor!==anchor||before.room!==room)&&!this.nativeView&&!this.embedded&&this.isConnected&&typeof CustomEvent==='function')
      this.dispatchEvent(new CustomEvent('ps-native-workspace-location',{detail:{before,after:this.workspaceLocation()}}));
    this.showWorkspace({focus:true,device});
  }
  mountWorkspaceLocationNav(anchor,data,room){
    const navigation=document.createElement('nav'),back=document.createElement('div');
    navigation.className='ps-location-nav';
    navigation.setAttribute('aria-label',room?'Navigation im Teilraum':'Navigation in dieser Zone');
    back.className='ps-location-back';navigation.append(back);
    const add=(parent,label,open)=>{
      const button=document.createElement('button');button.type='button';button.textContent=label;
      button.onclick=()=>{if(button.isConnected&&!button.disabled&&!this.offline){button.disabled=true;open();}};
      parent.append(button);
    };
    if(room)add(back,'Zur ganzen Zone: '+data.zone,()=>this.selectWorkspaceLocation(anchor));
    add(back,'Alle Zonen',()=>this.selectWorkspaceLocation(null));
    if(!room){
      const views=document.createElement('div');views.className='ps-location-views';
      views.setAttribute('role','group');views.setAttribute('aria-label','Ansichten dieser Zone');
      add(views,'Diese Zone im Brain',()=>this.showNativeBrain(anchor));
      add(views,'Automationen und Szenen dieser Zone',()=>this.showNativeRules(anchor));
      const hasLighting=Object.values(data.lighting_preferences??{}).some(Boolean);
      if(this.ha.user?.is_admin===true||hasLighting)
        add(views,'Einstellungen dieser Zone',()=>this.showNativeSettings(anchor,{focus:true}));
      navigation.append(views);
    }
    this.shadowRoot.append(navigation);
  }
  mountWorkspaceDeviceFinder(section,caption,rows,open){
    const key=JSON.stringify([this.anchor,this.room??null,caption]);
    const detail=document.createElement('details'),captionNode=document.createElement('summary'),
      label=document.createElement('label'),input=document.createElement('input'),status=document.createElement('p'),
      results=document.createElement('ul'),tools=document.createElement('div'),clear=document.createElement('button'),
      hint=document.createElement('small');
    detail.className='zone-rule-search ps-device-finder';
    hint.className='ps-device-finder-enter-hint';hint.textContent='Mit Enter zur Karte';hint.hidden=true;
    captionNode.textContent='Gerät finden';
    label.textContent='Gerät suchen · '+caption;
    input.type='search';input.autocomplete='off';input.maxLength=96;input.placeholder='Gerätename';
    input.value=this.deviceFinderSearch?.get(key)??'';
    detail.open=!!input.value;
    label.append(input);status.setAttribute('role','status');
    clear.type='button';clear.textContent='Suche zurücksetzen';
    tools.className='ps-device-finder-status';tools.append(status,clear);
    detail.append(captionNode,label,tools,hint,results);
    const candidates=rows.map(row=>({row,key:this.workspaceSearchKey(row.name)}));
    let singleResult=null;
    const show=()=>{
      const terms=this.workspaceSearchKey(input.value).trim().split(/\s+/).filter(Boolean);
      singleResult=null;hint.hidden=true;
      results.replaceChildren();clear.hidden=!input.value;results.hidden=true;
      if(!terms.length){status.textContent='Tippe einen Gerätenamen, um direkt zur Karte zu springen.';return;}
      const matches=candidates.filter(item=>terms.every(term=>item.key.includes(term)));
      const limit=12;
      status.textContent=!matches.length?'Kein passendes Gerät in dieser Gruppe.':
        matches.length>limit?`Die ersten ${limit} von ${matches.length} Treffern. Suche genauer eingrenzen.`:
        matches.length===1?'1 Gerät gefunden.':matches.length+' Geräte gefunden.';
      results.hidden=matches.length===0;
      for(const {row} of matches.slice(0,limit)){
        const item=document.createElement('li'),choose=document.createElement('button'),
          name=document.createElement('span'),arrow=document.createElement('span'),notice=document.createElement('small');
        choose.type='button';name.textContent=row.name;arrow.textContent='›';arrow.className='ps-device-finder-arrow';
        notice.dataset.psDeviceFinderStatus='';
        notice.syncState=()=>{
          const observation=this.deviceObservation(row.entity);
          notice.hidden=observation.current;
          if(!notice.hidden&&notice.textContent!==observation.text)notice.textContent=observation.text;
        };
        notice.syncState();name.append(notice);
        arrow.setAttribute('aria-hidden','true');choose.append(name,arrow);
        choose.onclick=()=>{if(choose.isConnected&&!this.offline)open(row);};
        item.append(choose);results.append(item);
        if(matches.length===1){singleResult=choose;hint.hidden=false;}
      }
    };
    const change=()=>{
      const history=this.deviceFinderSearch??=new Map();
      history.delete(key);
      if(input.value.trim()){
        history.set(key,input.value);
        if(history.size>32)history.delete(history.keys().next().value);
      }
      show();
    };
    clear.onclick=()=>{input.value='';change();input.focus();};
    input.addEventListener('keydown',event=>{
      if(event.isComposing||event.altKey||event.ctrlKey||event.metaKey||!detail.open||this.offline)return;
      if(event.key==='Enter'&&singleResult?.isConnected){
        event.preventDefault();singleResult.click();
      }else if(event.key==='ArrowDown'&&!results.hidden&&results.firstElementChild){
        event.preventDefault();results.firstElementChild.querySelector('button').focus();
      }
    });
    results.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();input.focus();}
    });
    show();input.addEventListener('input',change);section.insertBefore(detail,section.children[1]);
  }
  historySource(row){
    return /^sensor\.[a-z0-9_]+$/.test(row?.entity??'')&&['°C','°F','%','lx','lux'].includes(row?.unit);
  }
  workspaceHistoryButton(anchor,room,row){
    if(!this.historySource(row))return null;
    const link=document.createElement('button');
    link.type='button';link.className='ps-sensor-history-link';link.textContent='Verlauf';
    link.setAttribute('aria-label','Verlauf: '+row.name);
    link.onclick=()=>{
      if(link.isConnected&&!this.offline&&this.anchor===anchor&&(this.room??null)===(room??null))
        this.showNativeBrain(anchor,null,{entity:row.entity,unit:row.unit,room});
    };
    return link;
  }
  mountWorkspaceSensors(rows,{anchor,room,additional,truncated}){
    const detail=document.createElement('details'), summary=document.createElement('summary'),
      list=document.createElement('dl');
    detail.className='ps-workspace-sensors';
    summary.textContent=additional?'Weitere Sensorwerte':'Alle Sensorwerte';
    detail.append(summary);
    if(truncated){
      const note=document.createElement('p');note.textContent='Zu viele zugeordnete Sensoren für eine vollständige Anzeige.';
      detail.append(note);
    }
    const items=[];
    for(const row of rows){
      const item=document.createElement('div'), label=document.createElement('dt'),value=document.createElement('dd');
      label.textContent=row.name;this.mountWorkspaceReading(value,row);item.append(label,value);
      const link=this.workspaceHistoryButton(anchor,room,row);
      const action=document.createElement('dd'),details=document.createElement('button');
      action.className='ps-sensor-history-action';
      details.type='button';details.textContent='Details';details.className='ps-native-entity-details';
      details.setAttribute('aria-label','Home-Assistant-Details: '+row.name);
      details.onclick=()=>{
        if(this.anchor===anchor&&(this.room??null)===(room??null))this.openNativeEntity(row.entity,details);
      };
      action.append(details);item.append(action);
      if(link){item.dataset.historyAvailable='';action.append(link);}
      list.append(item);
      items.push({item,name:this.workspaceSearchKey(row.name)});
    }
    if(items.length>6){
      const search=document.createElement('div'), label=document.createElement('label'),
        input=document.createElement('input'), clear=document.createElement('button'), count=document.createElement('p');
      search.className='zone-rule-search ps-sensor-search';
      label.textContent='Sensorwerte suchen';
      Object.assign(input,{type:'search',autocomplete:'off',maxLength:96,placeholder:'Sensorname'});
      label.append(input);
      clear.type='button';clear.textContent='Suche leeren';
      count.setAttribute('role','status');
      search.append(label,clear,count);detail.append(search);
      const filter=()=>{
        const terms=this.workspaceSearchKey(input.value).trim().split(/\s+/).filter(Boolean);
        let matches=0;
        for(const row of items){row.item.hidden=terms.some(term=>!row.name.includes(term));if(!row.item.hidden)matches++;}
        clear.hidden=!input.value;
        count.textContent=!matches?'Keine passenden Sensorwerte.':matches+' von '+items.length+' Sensorwerten';
      };
      input.addEventListener('input',filter);
      clear.onclick=()=>{input.value='';filter();input.focus();};
      filter();
    }
    if(items.length)detail.append(list);
    if(room)detail.open=true;
    this.shadowRoot.append(detail);
  }
  mountNativeMiniBrain(anchor,data,seq){
    const actor=this.ha.user?.id,connection=this.ha.connection;
    const details=document.createElement('details'),summary=document.createElement('summary');
    const body=document.createElement('div'),status=document.createElement('p'),expand=document.createElement('button');
    summary.textContent='Mini-Brain für diese Zone';
    expand.type='button';expand.textContent='Im großen Brain öffnen';
    expand.hidden=true;
    const samePanel=()=>seq===this.seq&&details.isConnected&&!this.offline&&this.anchor===anchor&&
      !this.room&&!!actor&&this.ha.user?.id===actor&&this.ha.connection===connection;
    expand.onclick=()=>{if(details.open&&samePanel())void this.showNativeBrain(anchor);};
    status.setAttribute('role','status');
    details.append(summary,expand,status,body);this.shadowRoot.append(details);
    let load=0,view=null,feed=null;
    const unmount=()=>{
      if(feed&&this.brainSensorFeed===feed)this.brainSensorFeed=null;
      feed=null;view?.dispose();view=null;
    };
    this.disposeBrain=()=>{load++;unmount();body.replaceChildren();status.textContent='';};
    details.addEventListener('toggle',async()=>{
      const request=++load;
      const hadFocus=body.contains(this.shadowRoot.activeElement);
      unmount();body.replaceChildren();expand.hidden=!details.open;
      if(!details.open){status.textContent='';if(hadFocus&&samePanel())summary.focus();return;}
      const current=()=>request===load&&details.open&&samePanel();
      if(!current())return;
      status.textContent='Zonenstruktur wird geladen …';
      try{
        const [ui,scope,topology]=await Promise.all([
          import('./brain-v7.js'),this.call('workspace',{anchor,include_device_scope:true}),
          this.ha.user?.is_admin?this.call('brain_topology',{anchor}).catch(()=>null):{rules:[]}
        ]);
        if(!current())return;
        if(!scope||typeof scope.zone!=='string')throw Error('scope');
        view=ui.mountNativeBrain(body,[{anchor,name:scope.zone}],{
          embedded:true,observePaths:false,
          memberName:id=>this.ha.states?.[id]?.attributes?.friendly_name||id,
          onSelect:()=>{},onDrill:()=>{},
          onOriginalEntity:(id,origin)=>{if(current())this.openNativeEntity(id,origin??summary);},
          onSensorDetail:(id,row,host,options)=>current()&&id===anchor?
            this.showBrainSensorDetail(anchor,row,host,ui,seq,options):undefined,
        });
        view.showZone(anchor,topology?.rules??[],scope.sensors?.items??[],false,false,scope.members??[],scope.device_scope??null);
        feed=states=>{
          if(current())view?.updateSensors(states);
          else if(request===load){unmount();body.replaceChildren();status.textContent='';}
        };
        this.brainSensorFeed=feed;feed(this.ha.states);
        status.textContent=topology?'Zonenstruktur und aktuelle Entitäten.':'Regelstruktur nicht verfügbar. Lesbare Entitäten bleiben sichtbar.';
      }catch{if(current()){unmount();status.textContent='Mini-Brain konnte nicht geladen werden.';}}
    });
  }

  mountLegacyZoneActivity(anchor,seq){
    const ha=this.ha,connection=ha?.connection,actor=ha?.user?.id;
    if(typeof ha?.readLegacyZoneActivity!=='function'||!connection||!actor||
       !/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor))return;
    this.disposeLegacyZoneActivity?.();
    const details=document.createElement('details'),summary=document.createElement('summary'),
      note=document.createElement('p'),read=document.createElement('button'),status=document.createElement('p'),
      body=document.createElement('div');
    summary.textContent='Beobachteter Zonenverlauf';
    note.textContent='Aufgezeichnete Zustandswechsel der letzten zwei Stunden. Keine Aussage über Ursachen oder Schaltaufträge. Rückgängig ist mit dieser Anbindung nicht verfügbar.';
    read.type='button';read.textContent='Zonenverlauf lesen';status.setAttribute('role','status');
    details.append(summary,note,read,status,body);this.shadowRoot.append(details);
    let load=0,view=null,selectedLight=null;
    const clear=(preserveSelection=false)=>{
      ++load;view?.destroy();view=null;read.disabled=false;body.replaceChildren();status.textContent='';
      if(preserveSelection!==true)selectedLight=null;
    };
    const active=request=>seq===this.seq&&request===load&&this.anchor===anchor&&details.isConnected&&details.open&&
      !this.offline&&connection.connected===true&&this.ha?.connection===connection&&this.ha?.user?.id===actor&&
      this.ha?.panelContract?.legacy===true&&document.visibilityState!=='hidden';
    const visible=()=>{if(document.visibilityState==='hidden')clear();};
    const observer=new MutationObserver(records=>{
      if(!details.isConnected){dispose();return;}
      if(records.some(record=>record.target===details&&record.attributeName==='open'&&record.oldValue!==null))clear();
    });
    const dispose=()=>{
      observer.disconnect();
      document.removeEventListener('visibilitychange',visible);
      connection.removeEventListener?.('disconnected',clear);
      clear();
      if(this.disposeLegacyZoneActivity===dispose)this.disposeLegacyZoneActivity=null;
    };
    this.disposeLegacyZoneActivity=dispose;
    observer.observe(this.shadowRoot,{subtree:true,childList:true});
    observer.observe(details,{attributes:true,attributeFilter:['open'],attributeOldValue:true});
    document.addEventListener('visibilitychange',visible);
    connection.addEventListener?.('disconnected',clear);
    read.onclick=async()=>{
      if(!active(load)||read.disabled)return;
      clear(true);const request=load;read.disabled=true;status.textContent='Letzte zwei Stunden werden gelesen …';
      try{
        const payload=await ha.readLegacyZoneActivity({anchor,isCurrent:()=>active(request)});
        if(!active(request))return;
        if(payload?.zone!==anchor||!Array.isArray(payload.timeline)||payload.timeline.length>160||
           !Array.isArray(payload.actions)||payload.actions.length||!Number.isSafeInteger(payload.gaps)||payload.gaps<0||
           typeof payload.truncated!=='boolean')throw Error('scope');
        const timeline=payload.timeline.map(row=>{
          if(typeof row?.at!=='string'||!/(?:Z|[+-]\d\d:\d\d)$/.test(row.at)||!Number.isFinite(Date.parse(row.at))||
             typeof row.label!=='string'||!row.label.trim()||row.label.length>160||row.kind!=='Beobachtet')throw Error('row');
          return {at:row.at,label:row.label,kind:'Beobachtet',original:row.original};
        });
        if(timeline.length){
          const ui=await import('./zone-activity-v2.js');
          if(!active(request))return;
          let opening=false;
          const originalFactory=typeof ha.openLegacyTimelineOriginal==='function'?({ref,isCurrent})=>{
            const item=document.createElement('div'),button=document.createElement('button'),outcome=document.createElement('span');
            button.type='button';button.className='ps-device-original-detail';
            button.textContent='Aktuelles Original in Home Assistant öffnen';
            outcome.setAttribute('role','status');item.append(button,outcome);
            const current=()=>active(request)&&isCurrent()&&button.isConnected;
            button.onclick=async()=>{
              if(!current()||opening)return;
              const hadFocus=this.shadowRoot.activeElement===button;
              opening=true;button.disabled=true;outcome.textContent='';
              try{
                const result=await ha.openLegacyTimelineOriginal({anchor,entity:ref.entity,registry:ref.registry,isCurrent:current});
                if(current())outcome.textContent=result==='opened'?'Original in einem neuen Tab geöffnet.':
                  result==='blocked'?'Der Browser hat den neuen Tab blockiert.':'Aktuelle Zuordnung nicht bestätigt.';
              }catch{if(current())outcome.textContent='Aktuelle Zuordnung nicht bestätigt.';}
              finally{
                opening=false;
                if(current()){button.disabled=false;if(hadFocus&&!this.shadowRoot.activeElement)button.focus({preventScroll:true});}
              }
            };
            return item;
          }:null;
          view=ui.mountZoneActivity(body,{timeZone:this.ha.config?.time_zone,originalFactory});
          view.update({zone:anchor,timeline,actions:[]});
          body.querySelector('.ps-zone-activity > section + section')?.setAttribute('hidden','');
        }
        if(typeof ha.readLegacyDimHistory==='function'&&Array.isArray(payload.dimLights)&&
           payload.dimLights.length>0&&payload.dimLights.length<=32&&new Set(payload.dimLights.map(row=>row?.entity)).size===payload.dimLights.length&&
           payload.dimLights.every(row=>/^light[.][a-z0-9_]{1,128}$/.test(row?.entity??'')&&
             typeof row.registry==='string'&&row.registry.length>0&&row.registry.length<=128&&
             typeof row.name==='string'&&row.name.length>0&&row.name.length<=128)){
          const add=(tag,text='')=>{const el=document.createElement(tag);el.textContent=text;return el;};
          const section=add('section'),picker=add('select'),label=add('label','Leuchte wählen '),
            inspect=add('button','Dimmänderungen prüfen'),message=add('p'),rows=add('ul');
          const compare=typeof ha.readLegacyHabitusHistory==='function'?add('button','Präsenz und Lichteinschaltung vergleichen'):null;
          const format=new Intl.NumberFormat('de-DE',{maximumFractionDigits:1,style:'percent'});
          let pending=false,selection=0;
          section.setAttribute('aria-label','Aufgezeichnete Dimmänderungen');
          inspect.type='button';inspect.disabled=true;message.setAttribute('role','status');
          picker.add(new Option('Bitte eine Leuchte wählen',''));
          const choices=new Map(payload.dimLights.map(row=>[row.entity,row]));
          for(const row of choices.values())picker.add(new Option(row.name,row.entity));
          const verifiedChoice=selectedLight&&choices.get(selectedLight.entity);
          if(verifiedChoice&&verifiedChoice.registry===selectedLight.registry)picker.value=verifiedChoice.entity;
          else selectedLight=null;
          label.append(picker);
          section.append(add('h3','Aufgezeichnete Dimmänderungen'),
            add('p','Letzte zwei Stunden, nur für die gewählte Leuchte. Zeigt aufgezeichnete Helligkeitsänderungen bei eingeschaltetem Licht, keine Schaltursachen.'),label,inspect,message,rows);
          if(compare){
            compare.type='button';compare.disabled=true;inspect.after(compare);
            compare.after(add('p','Verknüpft nur aufgezeichnete Ereignisse in zeitlicher Folge (bis zu 120 Sekunden). Kein Nachweis einer Regel, Ursache oder Trefferquote.'));
          }
          body.append(section);
          const updateButtons=()=>{
            inspect.disabled=pending||!choices.has(picker.value);
            if(compare)compare.disabled=inspect.disabled;
          };
          updateButtons();
          picker.onchange=()=>{
            selectedLight=choices.get(picker.value)??null;
            selection++;rows.replaceChildren();message.textContent='';updateButtons();
          };
          const readLightHistory=async association=>{
            const choice=choices.get(picker.value),revision=selection;
            const current=()=>active(request)&&section.isConnected&&revision===selection&&choice?.entity===picker.value;
            if(!choice||pending||!current())return;
            const trigger=association?compare:inspect;
            const restoreFocus=this.shadowRoot.activeElement===trigger;
            pending=true;updateButtons();rows.replaceChildren();
            message.textContent=association?'Präsenz und Aufzeichnungen der Leuchte werden gelesen …':'Dimmverlauf wird gelesen …';
            try{
              const args={anchor,entity:choice.entity,registry:choice.registry,isCurrent:current};
              const result=association?await ha.readLegacyHabitusHistory(args):await ha.readLegacyDimHistory(args);
              if(!current())return;
              if(association){
                if(result?.entity!==choice.entity||!Number.isSafeInteger(result.paired)||result.paired<0||
                   !Number.isSafeInteger(result.gaps)||result.gaps<0)throw Error('scope');
                message.textContent=(result.paired?'Aufgezeichnete Präsenzstarts mit nachfolgender Einschaltung: '+result.paired+'.':
                  'Keine auswertbare zeitliche Folge belegt.')+(result.gaps?' Datenlücken erkannt.':'');
                return;
              }
              if(result?.entity!==choice.entity||!Array.isArray(result.changes)||result.changes.length>80||
                 !Number.isSafeInteger(result.gaps)||result.gaps<0||typeof result.truncated!=='boolean')throw Error('scope');
              const dates=new Intl.DateTimeFormat('de-DE',{timeZone:ha.config?.time_zone,dateStyle:'short',timeStyle:'short'});
              const rendered=result.changes.map(row=>{
                if(!Number.isFinite(Date.parse(row?.at))||![row.before,row.after].every(n=>Number.isInteger(n)&&n>=1&&n<=255)||
                   row.before===row.after)throw Error('sample');
                return add('li',dates.format(new Date(row.at))+' · '+format.format(row.before/255)+' → '+format.format(row.after/255));
              });
              rows.replaceChildren(...rendered);
              message.textContent=(rendered.length?'Aufgezeichnete Dimmänderungen.':'Keine auswertbaren Dimmänderungen belegt.')+
                (result.gaps?' Datenlücken erkannt.':'')+(result.truncated?' Nur die jüngsten Einträge werden angezeigt.':'');
            }catch{if(current())message.textContent=association?'Aufzeichnungen oder aktuelle Zuordnung nicht bestätigt.':'Dimmverlauf oder aktuelle Zuordnung nicht bestätigt.';}
            finally{
              pending=false;
              if(active(request)&&section.isConnected)updateButtons();
              // Enabling a temporary disabled button does not restore WebKit
              // focus. Never steal focus if the user moved to another control.
              const outerFocus=this.ownerDocument.activeElement;
              if(restoreFocus&&current()&&trigger&&!trigger.disabled&&!this.shadowRoot.activeElement&&
                 (outerFocus===this||outerFocus===this.ownerDocument.body))trigger.focus({preventScroll:true});
            }
          };
          inspect.onclick=()=>void readLightHistory(false);
          if(compare)compare.onclick=()=>void readLightHistory(true);
        }else selectedLight=null;
        status.textContent=(timeline.length?'Aufgezeichnete Zustandswechsel.':'Keine auswertbaren Zustandswechsel belegt.')+
          (payload.gaps?' Datenlücken erkannt.':'')+
          (payload.truncated?' Nur die jüngsten Einträge werden angezeigt.':'')+
          ' Vollständigkeit des Verlaufs ist nicht bestätigt.';
      }catch{if(active(request)){selectedLight=null;status.textContent='Der Zonenverlauf ist gerade nicht verfügbar.';}}
      finally{if(active(request))read.disabled=false;}
    };
  }
  mountNativeZoneActivity(anchor,data,seq){
    if(this.ha?.panelContract?.legacy===true){this.mountLegacyZoneActivity(anchor,seq);return;}
    const details=document.createElement('details'),summary=document.createElement('summary');
    const body=document.createElement('div'),status=document.createElement('p');
    summary.textContent='Ereigniszeitleiste und Schaltaktionen';summary.tabIndex=0;
    status.setAttribute('role','status');
    details.append(summary,status,body);this.shadowRoot.append(details);
    let load=0,view=null;
    const reset=()=>{
      load++;view?.destroy();view=null;body.replaceChildren();status.textContent='';
    };
    const open=async()=>{
      const request=++load;
      const actor=this.ha.user?.id,connection=this.connection;
      const current=()=>request===load&&seq===this.seq&&this.anchor===anchor&&
        this.connection===connection&&this.ha.user?.id===actor&&details.isConnected&&details.open&&!this.offline;
      status.textContent='Letzte zwei Stunden werden gelesen …';
      try{
        const wantsProof=data?.timeline_run_preview===true&&this.ha.user?.is_admin===true;
        const [payload,ui,proof]=await Promise.all([
          this.call('zone_activity',wantsProof?{anchor,run_proofs:true}:{anchor}),
          import('./zone-activity-v2.js'),
          wantsProof?import('./zone-timeline-run-proof-v1.js').catch(()=>null):null,
        ]);
        if(!current())return;
        if(payload?.zone!==anchor)throw Error('zone scope');
        view=ui.mountZoneActivity(body,{timeZone:this.ha.config?.time_zone,
          proofFactory:proof?.createZoneTimelineRunProof,
          readRunReceipt:proof?async({receipt})=>{
            if(!current())return {status:'unavailable'};
            const result=await this.call('timeline_run_receipt',{receipt});
            return current()?result:{status:'unavailable'};
          }:undefined,
          onRangePreview:payload.undo_range_preview===true?async({zone,ids})=>{
            if(zone!==anchor||!current())throw Error('zone scope');
            const preview=await this.call('zone_undo_range_preview',{anchor,ids});
            if(!current())throw Error('zone scope');
            return preview;
          }:undefined,
          onRangeConfirm:payload.undo_range_preview===true?async({zone,receipt,fingerprint,confirmed})=>{
            if(zone!==anchor||!current()||confirmed!==true)throw Error('zone scope');
            const result=await this.call('zone_undo_range_confirm',{anchor,receipt,fingerprint,confirmed});
            if(!current())throw Error('zone scope');
            return result;
          }:undefined});
        view.update(payload);
        status.textContent='Letzte zwei Stunden · Aufgezeichnete Zustandswechsel';
      }catch{if(current())status.textContent='Der Zonenverlauf ist gerade nicht verfügbar.';}
    };
    // A close and reopen can be coalesced into one toggle event.
    new MutationObserver(records=>{
      if(!details.isConnected)return;
      if(records.some(record=>record.oldValue!==null))reset();
      if(details.open)void open();
    }).observe(details,{attributes:true,attributeFilter:['open'],attributeOldValue:true});
  }

  mountLegacyHabitusObservation(anchor,data,seq){
    const ha=this.ha,connection=ha?.connection,actor=ha?.user?.id;
    const prepare=ha?.prepareLegacyHabitusObservation;
    const members=new Set(Array.isArray(data?.members)?data.members.map(row=>row?.entity):[]);
    const validated=ids=>Array.isArray(ids)&&ids.length>0&&ids.length<=32&&new Set(ids).size===ids.length&&
      ids.every(id=>typeof id==='string'&&/^light\.[a-z0-9_]{1,128}$/.test(id)&&members.has(id))?
      Object.freeze([...ids]):null;
    let eligible=validated(data?.legacy_habitus_lights);
    if(ha?.panelContract?.legacy!==true||typeof ha.beginLegacyHabitusObservation!=='function'||
      !connection||!actor||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor)||
      (!eligible&&typeof prepare!=='function'))return;
    this.disposeLegacyHabitusPreparation?.();
    const {body}=this.workspaceSection('Habitus · Beobachtung','legacy-habitus-observation');
    const introduction=document.createElement('p'),label=document.createElement('label'),duration=document.createElement('select'),
      start=document.createElement('button'),cancel=document.createElement('button'),status=document.createElement('p');
    introduction.textContent='Erfasst nur Zustandswechsel dieser Zone während des gewählten Zeitraums. Keine Schaltung, keine Empfehlung.';
    label.textContent='Dauer der Beobachtung ';label.append(duration);
    for(const minutes of [5,15,30])duration.add(new Option(minutes+' Minuten',String(minutes)));
    start.type=cancel.type='button';start.textContent='Beobachtung starten';cancel.textContent='Beobachtung abbrechen';
    const verify=document.createElement('button');verify.type='button';verify.textContent='Zugeordnete Leuchten prüfen';
    const showOptions=()=>{label.hidden=start.hidden=!eligible;verify.hidden=!!eligible||typeof prepare!=='function';};
    showOptions();
    cancel.hidden=true;status.setAttribute('role','status');body.append(introduction,verify,label,start,cancel,status);
    let active=null,proofGeneration=0;
    const current=()=>seq===this.seq&&body.isConnected&&!this.offline&&connection.connected===true&&
      actor===this.ha?.user?.id&&connection===this.ha?.connection&&
      this.ha?.panelContract?.legacy===true&&document.visibilityState!=='hidden';
    const clearProof=()=>{
      ++proofGeneration;eligible=null;verify.disabled=false;showOptions();
    };
    verify.onclick=async()=>{
      if(active||!current()||verify.hidden||verify.disabled)return;
      const generation=++proofGeneration;
      verify.disabled=true;status.textContent='Direkt zugeordnete Leuchten werden geprüft …';
      const valid=()=>generation===proofGeneration&&current();
      const lose=()=>{clearProof();status.textContent='Zuordnung bitte erneut prüfen.';};
      const hidden=()=>{if(!current())lose();};
      document.addEventListener('visibilitychange',hidden);
      connection.addEventListener?.('disconnected',lose);
      let ids;
      try{ids=await prepare.call(ha,{anchor,isCurrent:valid});}catch{/* No safe preparation. */}
      finally{
        document.removeEventListener('visibilitychange',hidden);
        connection.removeEventListener?.('disconnected',lose);
      }
      if(!valid()){if(generation===proofGeneration)lose();return;}
      eligible=validated(ids);verify.disabled=false;showOptions();
      status.textContent=eligible?eligible.length+' direkt zugeordnete Leuchten bestätigt.':
        'Keine eindeutig direkt zugeordneten Leuchten verfügbar.';
      if(eligible)duration.focus();
    };
    const losePrepared=()=>{
      if(!current()){
        clearProof();
        if(!body.isConnected)dispose();
      }
    };
    const scopeObserver=new MutationObserver(losePrepared);
    const dispose=()=>{
      document.removeEventListener('visibilitychange',losePrepared);
      connection.removeEventListener?.('disconnected',clearProof);
      scopeObserver.disconnect();clearProof();
      if(active)discard(active,'Beobachtung verworfen.');
      if(this.disposeLegacyHabitusPreparation===dispose)this.disposeLegacyHabitusPreparation=null;
    };
    this.disposeLegacyHabitusPreparation=dispose;
    scopeObserver.observe(this.shadowRoot,{subtree:true,childList:true});
    document.addEventListener('visibilitychange',losePrepared);
    connection.addEventListener?.('disconnected',clearProof);
    const discard=(run,message='')=>{
      if(run!==active)return;
      active=null;clearTimeout(run.timer);run.observer?.disconnect();
      document.removeEventListener('visibilitychange',run.check);
      connection.removeEventListener?.('disconnected',run.lost);
      try{run.handle?.cancel();}catch{/* Already invalidated. */}
      if(body.isConnected){start.disabled=duration.disabled=false;cancel.hidden=true;status.textContent=message;}
    };
    const showAggregate=result=>{
      const fields=['presenceStarts','lightOns','completePresenceWindows','windowsWithLightOn'];
      if(!result||!fields.every(key=>Number.isSafeInteger(result[key])&&result[key]>=0&&result[key]<=4096)||
        result.completePresenceWindows>result.presenceStarts||
        result.windowsWithLightOn>Math.min(result.completePresenceWindows,result.lightOns))
        return 'Keine vollständige Beobachtung verfügbar.';
      const withoutSwitch=result.completePresenceWindows-result.windowsWithLightOn;
      const incomplete=result.presenceStarts-result.completePresenceWindows;
      return 'Beobachtung abgeschlossen. Anwesenheitsbeginn: '+result.presenceStarts+
        ' · Gemeldete Licht-Einschaltungen insgesamt: '+result.lightOns+
        ' · Vollständige 120-Sekunden-Fenster: '+result.completePresenceWindows+
        ' · Davon mit beobachteter Einschaltung: '+result.windowsWithLightOn+
        ' · Davon ohne beobachtete Einschaltung (Gegenbeispiele): '+withoutSwitch+
        ' · Nicht vollständig beobachtete Fenster (unklar): '+incomplete+
        '. Ohne beobachtete Einschaltung heißt nicht, dass es dunkel war. Keine Aussage über die Ursache und keine automatische Empfehlung.';
    };
    cancel.onclick=()=>{if(active)discard(active,'Beobachtung abgebrochen.');};
    start.onclick=async()=>{
      if(active||!eligible||!current())return;
      const minutes=Number(duration.value);
      if(![5,15,30].includes(minutes))return;
      const run={};active=run;start.disabled=duration.disabled=true;cancel.hidden=false;
      status.textContent='Beobachtung wird gestartet …';
      const valid=()=>active===run&&current();
      run.check=()=>{if(!valid())discard(run,'Beobachtung verworfen.');};
      run.lost=()=>discard(run,'Beobachtung verworfen.');
      document.addEventListener('visibilitychange',run.check);
      connection.addEventListener?.('disconnected',run.lost);
      run.observer=new MutationObserver(run.check);
      run.observer.observe(this.shadowRoot,{subtree:true,childList:true});
      const durationMs=minutes*60000;
      let handle;
      try{handle=await ha.beginLegacyHabitusObservation({anchor,ids:eligible,durationMs,isCurrent:valid});}
      catch{/* No observation to display. */}
      if(!valid()){try{handle?.cancel?.();}catch{/* Already invalidated. */}run.check();return;}
      if(typeof handle?.finish!=='function'||typeof handle?.cancel!=='function'){
        try{handle?.cancel?.();}catch{/* An invalid handle cannot be reused. */}
        clearProof();discard(run,'Beobachtung ist nicht verfügbar. Zuordnung bitte erneut prüfen.');return;
      }
      run.handle=handle;status.textContent='Beobachtung läuft · gewählte Dauer ab Start: '+minutes+' Minuten.';
      run.timer=setTimeout(async()=>{
        if(!valid()){run.check();return;}
        let result;
        try{result=await handle.finish();}catch{/* An incomplete result stays unavailable. */}
        if(!valid()){run.check();return;}
        discard(run,showAggregate(result));
      },durationMs);
    };
  }

  mountManualLightObservation(anchor,data,seq,{editor=false}={}){
    if(this.ha?.panelContract?.legacy===true){this.mountLegacyHabitusObservation(anchor,data,seq);return;}
    const actor=this.ha.user?.id,connection=this.ha.connection;
    if(data?.manual_light_observation!==true||this.ha.user?.is_admin!==true||!actor||!connection)return;
    const {body}=this.workspaceSection('Habitus · Beobachtung','manual-light-observation');
    const introduction=document.createElement('p'),controls=document.createElement('div'),status=document.createElement('p');
    introduction.textContent='Beobachtet 15 Minuten lang Ankünfte und belegte manuelle Einschaltungen in dieser Zone. Es wird nichts geschaltet oder aus fehlenden Ereignissen abgeleitet.';
    status.setAttribute('role','status');
    const confirmations=document.createElement('p'),arrival=document.createElement('p');
    confirmations.hidden=true;arrival.hidden=true;
    const review=document.createElement('div'),draft=document.createElement('label');
    const yaml=document.createElement('textarea'),draftStatus=document.createElement('p');
    draft.textContent='Ungespeicherter Lichtregel-Entwurf';yaml.readOnly=true;yaml.rows=14;
    draft.append(yaml);draft.hidden=true;draftStatus.setAttribute('role','status');
    const assigned=new Set((Array.isArray(data.members)?data.members:[]).map(row=>row?.entity));
    let draftRequest=0;
    const resetDraft=()=>{draftRequest++;review.replaceChildren();draft.hidden=true;yaml.value='';draftStatus.textContent='';};
    const readyTargets=answer=>{
      const proof=answer?.arrival_draft_readiness;
      if(answer?.status!=='observing'||answer.complete_coverage!==false||
        !Number.isSafeInteger(answer.positive_count)||answer.positive_count<0||
        proof?.minimum_distinct_completed_arrivals!==3||!Array.isArray(proof.targets)||proof.targets.length>32||
        !/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor))return [];
      const seen=new Set(),allowed=[];
      for(const row of proof.targets){
        const id=row?.entity,n=row?.attested_completed_arrivals;
        if(typeof id!=='string'||!/^light\.[a-z0-9_]{1,128}$/.test(id)||seen.has(id))return [];
        seen.add(id);
        if(assigned.has(id)&&row.ready_for_review===true&&Number.isSafeInteger(n)&&n>=3&&n<=answer.positive_count)
          allowed.push({id,n});
      }
      return allowed;
    };
    const prepareDraft=(answer)=>{
      const targets=readyTargets(answer);
      if(!targets.length){
        const hint=document.createElement('p');
        hint.textContent='Noch kein Lichtentwurf verfügbar. Ein fehlender Beleg sagt nicht, dass kein Licht eingeschaltet wurde. '+
          'Für „Entwurf prüfen“ braucht dieselbe Lampe drei getrennte, abgeschlossene Ankünfte mit belegtem manuellem Einschalten. '+
          'Prüfe erneut, solange die Beobachtung läuft.';
        review.append(hint);
        return;
      }
      for(const {id,n} of targets){
        const button=document.createElement('button');button.type='button';
        const label=this.ha.states?.[id]?.attributes?.friendly_name||id;
        button.textContent='Entwurf prüfen: '+label+' · '+n+' belegte Ankünfte';
        button.onclick=async()=>{
          if(!current()||button.disabled)return;
          const request=++draftRequest;
          button.disabled=true;draft.hidden=true;yaml.value='';
          draftStatus.textContent='Beleg und Zonenzuordnung werden erneut geprüft …';
          try{
            const fresh=await this.call('manual_light_observation',{anchor,operation:'read'});
            if(!current()||request!==draftRequest)return;
            if(!readyTargets(fresh).some(row=>row.id===id&&row.n>=n)){
              draftStatus.textContent='Beleg nicht mehr bestätigt. Kein Entwurf vorbereitet.';return;
            }
            yaml.value=['alias: Habitus - Licht nach Ankunft','triggers:',
              '  - trigger: state','    entity_id: '+anchor,'    from: "off"','    to: "on"',
              'conditions:','  - condition: state','    entity_id: '+id,'    state: "off"',
              'actions:','  - action: light.turn_on','    target:','      entity_id: '+id,
              'mode: single',''].join('\n');
            draft.hidden=false;yaml.focus();
            draftStatus.textContent='Nur prüfen oder kopieren. Keine Automation gespeichert oder aktiviert.';
          }catch{if(current()&&request===draftRequest)draftStatus.textContent='Entwurf nicht bestätigt. Nichts geändert.';}
          finally{if(current()&&button.isConnected)button.disabled=false;}
        };
        review.append(button);
      }
    };
    const current=()=>seq===this.seq&&!this.offline&&body.isConnected&&
      (editor?this.nativeView==='rules'&&this.rulesAnchor===anchor:this.anchor===anchor&&!this.room)&&
      this.ha.user?.id===actor&&this.ha.connection===connection&&this.ha.user?.is_admin===true;
    const buttons=[];
    for(const [operation,label] of [['start','Beobachtung starten'],['read','Beobachtung prüfen'],['stop','Beobachtung beenden']]){
      const button=document.createElement('button');button.type='button';button.textContent=label;
      button.onclick=async()=>{
        if(!current())return;
        for(const item of buttons)item.disabled=true;
        for(const row of [confirmations,arrival]){row.hidden=true;row.textContent='';}
        resetDraft();
        try{
          const answer=await this.call('manual_light_observation',{anchor,operation});
          if(!current())return;
          if(operation==='start'&&answer?.status==='observing'&&answer.minutes===15)status.textContent='Beobachtung läuft für 15 Minuten.';
          else if(operation==='stop'&&answer?.status==='stopped')status.textContent='Beobachtung beendet.';
          else if(operation==='read'&&answer?.status==='observing'&&answer.complete_coverage===false&&Number.isSafeInteger(answer.positive_count)&&answer.positive_count>=0){
            const n=answer.positive_count;
            status.textContent='Beobachtung beim letzten Abruf aktiv.';
            confirmations.textContent='Bisher in dieser Beobachtung bestätigt: '+n+
              (n===1?' manuelle Einschaltung.':' manuelle Einschaltungen.');
            confirmations.hidden=false;
            const count=answer.attested_arrival_count;
            if(Number.isSafeInteger(count)&&count>=0&&count<=n){
              arrival.textContent='Diagnose: '+count+(count===1?' belegte Ankunft':' belegte Ankünfte')+
                ' mit manueller Lichtaktion. Keine Aussage über andere Ankünfte.';
              arrival.hidden=false;
            }
            prepareDraft(answer);
          }else status.textContent='Keine laufende Beobachtung bestätigt.';
        }catch{if(current())status.textContent='Keine laufende Beobachtung bestätigt.';}
        finally{if(current())for(const item of buttons)item.disabled=false;}
      };
      controls.append(button);buttons.push(button);
    }
    body.append(introduction,controls,status,confirmations,arrival,review,draftStatus,draft);
  }

  mountWorkspaceHabitusPreview(anchor,data,seq){
    const cap=data?.habitus_preview;
    const actor=this.ha.user?.id;
    if(this.ha.user?.is_admin!==true||typeof actor!=='string'||!actor||cap?.schema!=='pilotsuite/habitus-preview/1'||
      cap.anchor!==anchor||cap.actor!==actor||cap.authorized!==true||typeof cap.revision!=='string'||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(cap.revision)||cap.preview?.status!=='preview'||cap.preview.apply_supported!==false)return;
    const panel=this.workspaceSection('Habitus-Vorschläge','habitus-preview',{hidden:true});
    const current=()=>seq===this.seq&&this.anchor===anchor&&!this.room&&!this.offline&&panel.body.isConnected&&
      this.ha.user?.id===actor&&this.ha.user?.is_admin===true;
    void (async()=>{
      try{
        const ui=await import('./habitus-native-preview-v1.js');
        if(!current())return;
        const card=ui.mountHabitusNativePreview(panel.body,{
          getCurrentZone:()=>current()?anchor:null,
          labelFor:id=>this.ha.states?.[id]?.attributes?.friendly_name||id,
          readPreview:async ({zone,suggestion})=>current()&&zone===anchor&&suggestion===cap.revision?cap.preview:null,
        });
        if(await card.show(anchor,cap.revision)&&current())panel.section.hidden=false;
        else card.invalidate();
      }catch{if(current())panel.section.remove();}
    })();
  }
  async showWorkspace({focus=false,device=null}={}){
    this.setNativeWorkspaceView('zones');
    const seq=++this.seq,anchor=this.anchor;
    clearTimeout(this.workspaceLabelTimer);
    this.workspaceLabelPending=null;this.workspaceLabelInteracted=false;this.workspaceLabelScope=null;
    this.draw('Habitus-Zonen','Zonen und Geräte werden geprüft …');
    // Preserve a deliberate focus move away from the loading view.
    const expectedFocus=focus?this.ownerDocument?.activeElement:null;
    const focusLocation=()=>{
      if(!expectedFocus||this.ownerDocument.activeElement!==expectedFocus)return;
      const title=this.shadowRoot.querySelector('h1');
      if(!title?.getClientRects().length)return;
      title.tabIndex=-1;title.dataset.psLocationHeading='zone';
      title.focus({preventScroll:true});title.scrollIntoView({block:'start'});
    };
    try{
      const data=await this.call('workspace',anchor?{anchor}:{include_overview_context:true});
      if(seq!==this.seq||this.offline)return;
      this.workspaceLabelScope=anchor?new Set([anchor,...(data.members??[]).map(row=>row.entity)]):
        new Set((data.zones??[]).map(row=>row.anchor));
      if(!anchor){
        this.zoneMenuRows=data.zones;
        if(this.dataset.pilotAppShell==='true')this.dispatchEvent(new CustomEvent('ps-native-zone-menu',{detail:data.zones}));
        this.draw('Habitus-Zonen',data.zones.length?'Anwesenheit auf einen Blick. Öffne eine Zone für Geräte und Messwerte.':
          'Keine bestätigten Habitus-Zonen verfügbar.');
        if(!data.zones.length&&this.ha.user?.is_admin===true){
          const help=document.createElement('p');
          help.textContent='Prüfe in Home Assistant die Bereichszuordnung des Präsenzsensors und die Habitus-Labels. PilotSuite legt hier keine Zone an.';
          if(this.ha.panels?.['pilotsuite-dokumentation']?.url_path==='pilotsuite-dokumentation'){
            const link=document.createElement('a');
            link.href='/pilotsuite-dokumentation';link.textContent='PilotSuite-Dokumentation öffnen';
            help.append(' ',link,' und im Inhaltsverzeichnis „Zonen, Geräte und Labels“ wählen.');
          }
          this.shadowRoot.append(help);
        }
        this.workspaceZoneCards(data.zones);focusLocation();
        this.workspaceLabelReady=seq;this.queueWorkspaceLabelRefresh();
        return;
      }
      const room=(data.subrooms??[]).find(row=>row.path===this.room);
      const roomUnavailable=!!this.room&&!room;
      if(roomUnavailable)this.room=null;
      const allowed=room?new Set(room.entities):null;
      const inRoom=row=>!allowed||allowed.has(row.entity);
      const notice=this.endOutcomeUnknown?' Voriger Skriptaufruf nicht bestätigt. Es wurde nichts erneut ausgeführt.':'';
      const button=this.draw(room?.name||data.zone,(roomUnavailable?'Dieser Teilraum ist nicht mehr bestätigt. Du siehst die Gesamtzone. ':'')+(data.presence==='unknown'?'Anwesenheit unbekannt. Bedienung erst nach aktueller Bestätigung.':
        'Messwerte und Geräte dieser Zone.')+notice);
      this.mountWorkspaceLocationNav(anchor,data,room);
      const overview=this.workspaceZoneContext(anchor,data,room);focusLocation();
      if(!room&&this.ha.user?.is_admin)this.mountWorkspaceRuns(anchor,seq);
      const syncJumps=data.presence==='unknown'?null:this.mountWorkspaceJumps(seq,room);
      const readouts={temperature:'Temperatur',humidity:'Luftfeuchte',illuminance:'Helligkeit',coverage:'Ausleuchtungsgrad · Ist'};
      const readingIcon={temperature:'🌡',humidity:'💧',illuminance:'☀',coverage:'◐'};
      const readings=(room?[]:data.readings??[]).filter(row=>Object.hasOwn(readouts,row.kind)&&Number.isFinite(row.value));
      if(readings.length){
        const values=document.createElement('dl');values.className='metric-grid';values.setAttribute('aria-label',
          data.readings_origin==='existing_zone_summary'?'Zusammengefasste Zonenwerte':'Zonenwerte');
        for(const row of readings){
          const card=document.createElement('div'), label=document.createElement('dt'),value=document.createElement('dd'),
            icon=document.createElement('span'),caption=document.createElement('span');
          icon.textContent=readingIcon[row.kind];icon.setAttribute('aria-hidden','true');
          caption.textContent=readouts[row.kind];label.append(icon,caption);
          this.mountWorkspaceReading(value,row,{metric:true});
          value.title=row.name;card.append(label,value);
          const link=this.workspaceHistoryButton(anchor,null,row);
          if(link){const action=document.createElement('dd');action.append(link);card.append(action);}
          values.append(card);
        }
        overview.context.insertBefore(values,overview.evidence);
      }
      if(!room)this.mountWorkspaceRooms(anchor,data.subrooms);
      if(!room)this.mountNativeZoneActivity(anchor,data,seq);
      if(!room)this.mountNativeMiniBrain(anchor,data,seq);
      if(!room)this.mountWorkspaceHabitusPreview(anchor,data,seq);
      if(!room)this.mountManualLightObservation(anchor,data,seq);

      const summaryIds=new Set(readings.map(row=>row.entity).filter(Boolean));
      const assignedSensors=(data.sensors?.items??[]).filter(inRoom);
      const visibleSensors=assignedSensors.filter(row=>!summaryIds.has(row.entity));
      if(visibleSensors.length||data.sensors?.truncated)
        this.mountWorkspaceSensors(visibleSensors,{anchor,room:room?.path??null,
          additional:assignedSensors.length>visibleSensors.length,truncated:!!data.sensors?.truncated});
      if(data.presence==='unknown'){
        button('Bedienung erneut prüfen',()=>this.showWorkspace());
        this.workspaceLabelReady=seq;this.queueWorkspaceLabelRefresh();
        return;
      }
      const quick=this.workspaceSection(room?'Aktionen im Teilraum':'Schnellaktionen','quick',{hidden:true});
      quick.body.className='ps-action-grid';
      const media=this.workspaceSection('Wiedergabe','media',{hidden:true,grid:true});
      this.mountZoneDashboardButtons(anchor,quick.body,seq,room?.path,media.body).then(syncJumps);
      const scenes=(data.scenes??[]).filter(inRoom);
      const favorites=scenes.some(row=>row.from_dashboard===true)
        ?this.workspaceSection('Szenenfavoriten','scene-favorite',{grid:true,hidden:true}):null;
      let openedDevice=false;
      const thermostats=(data.thermostats??[]).filter(inRoom);
      if(thermostats.length){
        const {body}=this.workspaceSection('Raumklima','climate',{grid:true});
        for(const row of thermostats){
          const card=this.mountThermostat(anchor,row,seq,body);
          if(row.entity===device&&card?.isConnected){
            card.tabIndex=-1;card.focus({preventScroll:true});card.scrollIntoView({block:'start'});openedDevice=true;
          }
        }
      }
      const controlRow=(parent,row,caption)=>{
        const details=document.createElement('details'),summary=document.createElement('summary');
        summary.textContent=caption;details.append(summary);parent.append(details);
        details.addEventListener('toggle',()=>{
          if(!details.open){details.querySelector('ps-zone-action')?.remove();return}
          if(!details.isConnected||details.querySelector('ps-zone-action'))return;
          const control=document.createElement('ps-zone-action');
          control.embedded={anchor,entity:row.entity};control.hass=this.ha;details.append(control);
        });
      };
      const shown=new Set();
      if(!room)for(const role of ['dynamic','mood']){
        const row=data.lighting_preferences?.[role];
        if(row?.entity?.startsWith('input_boolean.'))shown.add(row.entity);
      }
      if(!data.members.some(inRoom)&&!thermostats.length&&!(data.vacuums??[]).some(inRoom)){
        const p=document.createElement('p');p.textContent='Keine bestätigten Geräte zur Bedienung verfügbar.';this.shadowRoot.append(p);
      }
      const groups=[['Licht','light',row=>row.entity.startsWith('light.')],['Schalter und Steckdosen','switch',row=>row.entity.startsWith('switch.')],['Weitere Bedienung','other',()=>true]];
      let inlineBudget=8;
      for(const [caption,kind,include] of groups){
        const rows=data.members.filter(row=>inRoom(row)&&!shown.has(row.entity)&&include(row));
        if(!rows.length)continue;
        const {section,body}=this.workspaceSection(caption,kind,{grid:kind!=='other'});
        if(caption==='Weitere Bedienung'){
          for(const row of rows){shown.add(row.entity);controlRow(body,row,row.name);}
          continue;
        }
        for(const row of rows)shown.add(row.entity);
        const grid=body,order=new Map(rows.map((row,index)=>[row.entity,index])),mounted=new Map();
        const queue=rows.slice(),more=document.createElement('button');
        const active=()=>seq===this.seq&&!this.offline&&section.isConnected;
        const updateMore=()=>{
          more.hidden=queue.length===0;
          more.textContent=`Weitere Geräte anzeigen (${queue.length})`;
        };
        const single=row=>{
          const existing=mounted.get(row.entity);
          if(existing)return existing;
          const control=document.createElement('ps-zone-action');
          control.embedded={anchor,entity:row.entity,name:row.name,inline:true};
          control.dataset.psDeviceCard='';control.hass=this.ha;
          control.setAttribute('role','group');control.setAttribute('aria-label',row.name);
          const next=[...mounted.values()].filter(item=>order.get(item.embedded.entity)>order.get(row.entity))
            .sort((a,b)=>order.get(a.embedded.entity)-order.get(b.embedded.entity))[0];
          if(next)grid.insertBefore(control,next);else grid.append(control);
          mounted.set(row.entity,control);return control;
        };
        const reveal=control=>{
          if(!control?.isConnected)return;
          control.tabIndex=-1;control.focus({preventScroll:true});control.scrollIntoView({block:'start'});
        };
        const mount=(count,moveFocus=false)=>{
          if(!active())return 0;
          const controls=queue.splice(0,count).map(single);
          updateMore();
          if(moveFocus)reveal(controls[0]);
          return controls.length;
        };
        more.type='button';more.onclick=()=>mount(8,true);section.append(more);
        inlineBudget-=mount(caption==='Licht'?Math.min(6,inlineBudget):inlineBudget);
        if((kind==='light'||kind==='switch')&&device){
          const target=rows.find(row=>row.entity===device);
          if(target){
            const index=queue.indexOf(target);
            if(index>=0)queue.splice(index,1);
            const control=single(target);updateMore();reveal(control);openedDevice=true;
          }
        }
        if(queue.length)this.mountWorkspaceDeviceFinder(section,caption,rows,row=>{
          if(!active())return;
          const index=queue.indexOf(row);
          if(index>=0)queue.splice(index,1);
          const control=single(row);updateMore();reveal(control);
        });
      }

      const vacuums=(data.vacuums??[]).filter(inRoom);
      if(vacuums.length){
        const {body}=this.workspaceSection('Reinigung','vacuum',{grid:true});
        for(const row of vacuums){
          const card=this.mountVacuum(anchor,row,seq,body);
          if(row.entity===device&&card?.isConnected){
            card.tabIndex=-1;card.focus({preventScroll:true});card.scrollIntoView({block:'start'});openedDevice=true;
          }
        }
      }
      const captureHere=!room&&this.ha.user?.is_admin===true;
      if(scenes.length||captureHere){
        const {section,body}=this.workspaceSection('Szenen','scene',{grid:true});
        const capture=captureHere?this.mountNativeSceneCapture(anchor,seq,data,section):null;
        const sceneIds=new Set();let sceneTarget=null;
        const moveFavorites=()=>{
          if(!favorites){section.hidden=!body.childElementCount&&!capture;return;}
          const cards=[...body.children,...favorites.body.children].sort((a,b)=>
            Number(a.dataset.psSceneOrder)-Number(b.dataset.psSceneOrder));
          for(const [target,requested] of [[body,false],[favorites.body,true]]){
            const wanted=cards.filter(card=>(card.dataset.psScenePinned==='true')===requested);
            if(wanted.length!==target.children.length||wanted.some((card,i)=>target.children[i]!==card))
              for(const card of wanted)target.append(card);
          }
          section.hidden=!body.childElementCount&&!capture;favorites.section.hidden=!favorites.body.childElementCount;
          syncJumps?.();
        };
        if(room)scenes.sort((a,b)=>Number(b.view===room.path)-Number(a.view===room.path));
        for(const row of scenes)if(!sceneIds.has(row.entity)){
          sceneIds.add(row.entity);
          const card=this.mountScene(anchor,row,seq,body,{onPinChange:moveFavorites});
          if(row.entity===device)sceneTarget=card;
        }
        moveFavorites();
        if(sceneTarget?.isConnected){
          sceneTarget.tabIndex=-1;sceneTarget.focus({preventScroll:true});sceneTarget.scrollIntoView({block:'start'});openedDevice=true;
        }
      }
      if(device&&!openedDevice){
        const note=document.createElement('p');note.setAttribute('role','status');
        note.textContent=(device.startsWith('scene.')?'Die Szenenkarte':'Die Gerätekarte')+' ist in dieser Zone nicht mehr verfügbar.';
        this.shadowRoot.append(note);
      }
      if(!room){
        const {body}=this.workspaceSection('Zonenende','end');
        this.zoneEndStatus(anchor,body,seq);
      }
      syncJumps?.();
      this.workspaceLabelReady=seq;this.queueWorkspaceLabelRefresh();

    }catch{
      if(seq!==this.seq||this.offline)return;
      const button=this.draw('Habitus-Zonen','Keine bestätigte Zuordnung. Prüfe Verbindung und Freigabe.');
      button('Erneut versuchen',()=>this.showWorkspace());
      if(anchor)button('Alle Zonen',()=>this.selectWorkspaceLocation(null));
      focusLocation();
    }
  }
  sceneFavorites(anchor){
    const actor=this.ha?.user?.id;
    if(typeof actor!=='string'||!actor||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor))return null;
    this.scenePins??=new Map();
    if(this.scenePins.has(anchor))return this.scenePins.get(anchor);
    const key='pilotsuite.scene-favorites.v1:'+actor+':'+anchor;
    let storage=null,data=[];
    try{
      storage=this.ownerDocument.defaultView.localStorage;
      const raw=storage.getItem(key);
      if(raw&&raw.length<=10000)data=JSON.parse(raw);
    }catch{storage=null;}
    const entries=new Set(Array.isArray(data)?data.filter(value=>
      typeof value==='string'&&/^scene\.[a-z0-9_]{1,128}$/.test(value)).slice(0,64):[]);
    const cache={entries,save:()=>{
      if(!storage)return;
      try{storage.setItem(key,JSON.stringify([...entries]));}catch{ /* keep this session */ }
    }};
    this.scenePins.set(anchor,cache);
    return cache;
  }
  mountLegacySceneCapture(anchor,seq,data,parent=this.shadowRoot){
    const ha=this.ha,connection=ha?.connection,actor=ha?.user?.id;
    const entityId=id=>typeof id==='string'&&/^light\.[a-z0-9_]{1,128}$/.test(id);
    const members=new Map();
    for(const row of Array.isArray(data?.members)?data.members:[]){
      if(entityId(row?.entity))members.set(row.entity,members.has(row.entity)?null:row);
    }
    if(typeof ha?.captureLegacyScene!=='function'||!connection||!actor||ha.user?.is_admin!==true||
       !/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor)||
       ![...members.values()].some(Boolean))return;
    this.disposeLegacyScenePreview?.();
    const details=document.createElement('details'),summary=document.createElement('summary'),
      note=document.createElement('p'),read=document.createElement('button'),status=document.createElement('p'),
      results=document.createElement('ul'),compare=document.createElement('button'),
      comparisonStatus=document.createElement('p'),differences=document.createElement('ul');
    summary.textContent='So gefällt’s mir · Szenenvorschau';
    note.textContent='Nur Vorschau der aktuellen Zustände direkt zugeordneter Leuchten. Dieser Companion kann hier keine neue Szene speichern. Nichts wird geschaltet.';
    read.type='button';read.textContent='Aktuelle Lichtzustände anzeigen';
    status.setAttribute('role','status');comparisonStatus.setAttribute('role','status');
    compare.type='button';compare.textContent='Mit aktuellem Licht vergleichen';compare.hidden=true;
    differences.setAttribute('aria-label','Momentaufnahme und aktuelle Lichtzustände');
    details.append(summary,note,read,status,results,compare,comparisonStatus,differences);parent.append(details);
    let load=0,capture=null;
    const clear=()=>{
      ++load;capture=null;read.disabled=false;compare.disabled=false;compare.hidden=true;
      status.textContent='';comparisonStatus.textContent='';results.replaceChildren();differences.replaceChildren();
    };
    const active=request=>seq===this.seq&&request===load&&this.anchor===anchor&&details.isConnected&&details.open&&
      !this.offline&&connection.connected===true&&this.ha?.connection===connection&&this.ha?.user?.id===actor&&
      this.ha?.user?.is_admin===true&&this.ha?.panelContract?.legacy===true&&document.visibilityState!=='hidden';
    const visible=()=>{if(document.visibilityState==='hidden')clear();};
    const observer=new MutationObserver(records=>{
      if(!details.isConnected){dispose();return;}
      if(records.some(record=>record.target===details&&record.attributeName==='open'&&record.oldValue!==null))clear();
    });
    const dispose=()=>{
      observer.disconnect();
      document.removeEventListener('visibilitychange',visible);
      connection.removeEventListener?.('disconnected',clear);
      clear();
      if(this.disposeLegacyScenePreview===dispose)this.disposeLegacyScenePreview=null;
    };
    this.disposeLegacyScenePreview=dispose;
    observer.observe(this.shadowRoot,{subtree:true,childList:true});
    observer.observe(details,{attributes:true,attributeFilter:['open'],attributeOldValue:true});
    document.addEventListener('visibilitychange',visible);
    connection.addEventListener?.('disconnected',clear);
    read.onclick=async()=>{
      if(!active(load)||read.disabled)return;
      clear();const request=load;read.disabled=true;status.textContent='Lichtzustände werden geprüft …';
      try{
        const result=await ha.captureLegacyScene({anchor,isCurrent:()=>active(request)}),rows=result?.rows;
        if(!active(request))return;
        if(!Array.isArray(rows)||!rows.length||rows.length>32)throw Error('scope');
        const seen=new Set(),items=[];
        for(const row of rows){
          const id=row?.entity,member=members.get(id);
          const live=entityId(id)&&Object.hasOwn(this.ha?.states??{},id)?this.ha.states[id]:null;
          const state=row?.state,level=row?.brightness;
          if(!member||seen.has(id)||!live||live.state!==state||(state!=='on'&&state!=='off')||
             live.attributes?.restored||live.attributes?.assumed_state||
             (level!==undefined&&(state!=='on'||!Number.isInteger(level)||level<1||level>255||
               live.attributes?.brightness!==level)))throw Error('scope');
          seen.add(id);
          const name=typeof member.name==='string'&&member.name.trim()&&member.name.length<=160?member.name:id;
          const item=document.createElement('li');
          item.textContent=name+' · '+(state==='off'?'Aus':level===undefined?'Ein':'Ein · '+Math.max(1,Math.round(level*100/255))+' %');
          items.push(item);
        }
        results.replaceChildren(...items);status.textContent='Momentaufnahme · '+items.length+' Leuchten. Keine Szene gespeichert.';
        if(typeof result.compare==='function'){capture=result;compare.hidden=false;}
      }catch{if(active(request))status.textContent='Keine eindeutig bestätigte Szenenvorschau verfügbar.';}
      finally{if(active(request))read.disabled=false;}
    };
    compare.onclick=async()=>{
      const request=load,initial=capture,current=()=>active(request)&&capture===initial;
      if(!initial||!current()||compare.disabled)return;
      compare.disabled=true;differences.replaceChildren();comparisonStatus.textContent='Aktuelle Lichtzustände werden erneut geprüft …';
      try{
        const rows=await initial.compare();
        if(!current())return;
        if(!Array.isArray(rows)||rows.length!==initial.rows.length||rows.some((row,i)=>
           row?.entity!==initial.rows[i].entity||row.before!==initial.rows[i]||row.after?.entity!==row.entity||
           !['same','different','unknown'].includes(row.kind)))throw Error('scope');
        const text=row=>row.state==='off'?'Aus':row.brightness===undefined?'Ein':
          'Ein · '+new Intl.NumberFormat('de-DE',{style:'percent',maximumFractionDigits:1}).format(row.brightness/255);
        const items=rows.map(row=>{
          const item=document.createElement('li'),member=members.get(row.entity);
          item.textContent=(member?.name||row.entity)+' · '+text(row.before)+' → '+text(row.after)+' · '+
            ({same:'Unverändert',different:'Geändert',unknown:'Ein/Aus gleich, Helligkeit nicht belegt'})[row.kind];
          return item;
        });
        differences.replaceChildren(...items);
        comparisonStatus.textContent='Vergleich mit der Momentaufnahme. Keine gespeicherte Szene; nichts geschaltet.';
      }catch{if(current())comparisonStatus.textContent='Vergleich oder aktuelle Zuordnung nicht bestätigt.';}
      finally{if(current())compare.disabled=false;}
    };
    return details;
  }
  mountNativeSceneCapture(anchor,seq,data=null,parent=this.shadowRoot){
    if(this.ha?.panelContract?.legacy===true)return this.mountLegacySceneCapture(anchor,seq,data,parent);
    const details=document.createElement('details'),summary=document.createElement('summary');
    const status=document.createElement('p'),slot=document.createElement('div');
    summary.textContent='So gefällt’s mir · Szenenvorschau';
    status.setAttribute('role','status');
    details.append(summary,status,slot);parent.append(details);
    let load=0,managed=null;
    details.addEventListener('toggle',async()=>{
      const request=++load;
      managed?.destroy();managed=null;
      if(!details.open){slot.replaceChildren();status.textContent='';return;}
      const actor=this.ha?.user?.id,connection=this.connection;
      const active=()=>request===load&&seq===this.seq&&this.anchor===anchor&&
        this.connection===connection&&this.ha?.user?.id===actor&&this.ha?.user?.is_admin===true&&details.isConnected&&details.open&&!this.offline;
      status.textContent='Aktuelle Lichtzustände werden gelesen …';
      try{
        const [ui,preview]=await Promise.all([
          import('./zone-scene-capture-v1.js'),this.call('scene_capture_preview',{anchor})
        ]);
        if(!active())return;
        if(preview?.anchor!==anchor||!Array.isArray(preview.rows))throw Error('scope');
        // Only a positively enrolled native backend may advertise this.
        const capability=preview.managed_save;
        if(typeof actor==='string'&&actor&&capability?.schema==='pilotsuite/managed-scene-save/1'&&
           capability.authorized===true&&capability.anchor===anchor&&capability.actor===actor){
          const api=await import('./managed-scene-capture-v1.js');
          if(!active())return;
          const invoke=(op,fields)=>{
            if(!active())throw Error('scene capture no longer current');
            return this.call(op,fields);
          };
          managed=api.mountManagedSceneCapture(slot,{anchor,preview,isCurrent:active,
            prepare:fields=>invoke('managed_scene_prepare',fields),
            submit:fields=>invoke('managed_scene_confirm',fields),
            read:({anchor,receipt})=>invoke('managed_scene_status',{anchor,receipt}),
          });
        }
        if(!active())return;
        if(!managed)ui.drawZoneSceneCapture(slot,preview);
        status.textContent='';
      }catch{if(active())status.textContent='Szenenvorschau derzeit nicht verfügbar.';}
    });
    return details;
  }
  mountScene(anchor,row,seq,parent=this.shadowRoot,{replace=null,notice='',focusNotice=false,onPinChange=null}={}){
    const box=document.createElement('section'),button=document.createElement('button'),status=document.createElement('p');
    const title=document.createElement('h3');
    box.className='ps-device-frame';title.textContent=row.name;
    const existing=row.from_dashboard===true;
    const actionLabel=existing?'Szene starten':'Szenenvorschau öffnen';
    button.type='button';button.className=existing?'ps-scene-submit':'ps-scene-preview';button.textContent=actionLabel;
    button.setAttribute('aria-label',actionLabel+': '+row.name);status.setAttribute('role','status');
    status.className='ps-device-note';status.tabIndex=-1;
    const active=()=>seq===this.seq&&!this.offline&&box.isConnected;
    const scope={anchor,entity:row.entity,revision:row.revision};
    const recover=(text,{previewOnly=false}={})=>{
      if(!active())return;
      const outcome=previewOnly?'Es wurde nichts gestartet.':'Der vorige Aufruf bleibt unbestätigt.';
      const recovery=previewOnly?outcome+' Öffne die Vorschau erneut.':'Der vorige Aufruf bleibt unbestätigt; nichts wurde wiederholt.';
      status.textContent=text;
      const review=document.createElement('button');review.type='button';review.textContent='Szene und Freigabe neu prüfen';
      let reading=false;
      review.onclick=async()=>{
        if(!active()||reading)return;
        reading=true;review.setAttribute('aria-disabled','true');status.textContent='Szene und Freigabe werden erneut gelesen …';
        try{
          const data=await this.call('workspace',{anchor});
          if(!active())return;
          const matches=(data.scenes??[]).filter(item=>item.entity===row.entity&&
            (item.from_dashboard===true)===existing&&(!existing||item.view===row.view));
          if(matches.length!==1||typeof matches[0].revision!=='string'||!matches[0].revision){
            status.textContent='Diese Szene ist hier nicht mehr eindeutig verfügbar. '+outcome;
            return;
          }
          if(matches[0].revision!==row.revision){
            this.mountScene(anchor,matches[0],seq,parent,{replace:box,
              notice:'Aktuelle Szene geladen. '+recovery,
              focusNotice:this.shadowRoot.activeElement===review,onPinChange});
            return;
          }
          status.textContent='Szene und Freigabe erneut gelesen. '+recovery;
          if(this.shadowRoot.activeElement===review){button.disabled=false;button.focus();}
          review.remove();button.disabled=false;
        }catch{if(active())status.textContent='Szene konnte nicht neu gelesen werden. '+outcome;}
        finally{reading=false;if(active())review.removeAttribute('aria-disabled');}
      };
      box.append(review);
      if(this.shadowRoot.activeElement===status)review.focus({preventScroll:true});
    };
    const submit=async(operation,payload)=>{
      try{
        const receipt=await this.call(operation,payload);
        if(!active())return;
        if(receipt?.status!=='submitted'){
          recover('Auftrag nicht bestätigt. Kein automatischer Neuversuch.');return;
        }
        status.textContent='Szenenaufruf übergeben. Gerätewirkung nicht bestätigt.';
        button.disabled=false;
        if(this.shadowRoot.activeElement===status)button.focus({preventScroll:true});
      }catch{recover('Auftrag nicht bestätigt. Kein automatischer Neuversuch.');}
    };
    button.onclick=async()=>{
      if(!active()||button.disabled)return;
      const focused=this.shadowRoot.activeElement===button;
      if(existing){
        button.disabled=true;status.textContent='Auftrag wird übergeben …';
        if(focused)status.focus({preventScroll:true});
        await submit('scene_existing',{...scope,view:row.view,execute:true});
        return;
      }
      status.textContent='Szene und Freigabe werden geprüft …';
      if(focused)status.focus({preventScroll:true});
      button.disabled=true;
      try{
        const preview=await this.call('scene_preview',scope);
        if(!active())return;
        if(typeof preview?.name!=='string'||typeof preview.proof!=='string'||!Number.isInteger(preview.targets)||preview.targets<1)throw Error('preview');
        status.textContent=`${preview.name}: ${preview.targets} Leuchten. Noch nicht gestartet.`;
        const group=document.createElement('div'),yes=document.createElement('button'),no=document.createElement('button');
        group.className='ps-scene-confirm';group.setAttribute('role','group');group.setAttribute('aria-label','Szenenvorschau');
        yes.type=no.type='button';yes.textContent='Jetzt starten';no.textContent='Abbrechen';
        yes.className='ps-scene-submit';no.className='ps-scene-cancel';
        group.append(no,yes);box.append(group);
        const expires=Date.now()+10000;
        const close=()=>{clearTimeout(timer);group.remove();};
        const finish=text=>{
          if(!active()||!group.isConnected)return;
          const restore=group.contains(this.shadowRoot.activeElement);
          close();button.disabled=false;status.textContent=text;
          if(restore)button.focus({preventScroll:true});
        };
        const expire=()=>finish('Vorschau abgelaufen.');
        const timer=setTimeout(expire,10000);
        no.onclick=()=>finish('Nicht ausgeführt.');
        group.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();finish('Nicht ausgeführt.');}};
        if(this.shadowRoot.activeElement===status)no.focus({preventScroll:true});
        yes.onclick=async()=>{
          if(!active()||!yes.isConnected)return;
          if(Date.now()>=expires){expire();return;}
          const announce=group.contains(this.shadowRoot.activeElement);
          status.textContent='Auftrag wird übergeben …';
          if(announce)status.focus({preventScroll:true});
          close();
          await submit('confirm',{proof:preview.proof});
        };
      }catch{
        recover('Szenenvorschau nicht bestätigt. Es wurde nichts gestartet.',{previewOnly:true});
      }
    };
    status.textContent=notice;
    // Keep favorites within each already-authorized scene group. Pinning never calls HA.
    const pinState=existing&&/^scene\.[a-z0-9_]{1,128}$/.test(row.entity)?this.sceneFavorites(anchor):null;
    const sorter=()=>{
      for(const child of [...parent.children].filter(child=>child.dataset.psSceneOrder!==undefined)
        .sort((a,b)=>Number(b.dataset.psScenePinned==='true')-Number(a.dataset.psScenePinned==='true')
          ||Number(a.dataset.psSceneOrder)-Number(b.dataset.psSceneOrder)))parent.append(child);
    };
    if(replace)box.dataset.psSceneOrder=replace.dataset.psSceneOrder;
    else{
      parent.psSceneOrder=(parent.psSceneOrder??0)+1;
      box.dataset.psSceneOrder=String(parent.psSceneOrder);
    }
    if(pinState){
      const header=document.createElement('header'),pin=document.createElement('button');
      header.className='ps-scene-card-head';pin.className='ps-scene-favorite-toggle';pin.type='button';
      pin.setAttribute('aria-label','Szenenfavorit: '+row.name);
      const sync=()=>{
        const pinned=pinState.entries.has(row.entity);box.dataset.psScenePinned=String(pinned);
        pin.setAttribute('aria-pressed',String(pinned));pin.textContent=pinned?'★':'☆';
      };
      pin.onclick=()=>{
        if(!active())return;
        if(pinState.entries.has(row.entity))pinState.entries.delete(row.entity);
        else if(pinState.entries.size<64)pinState.entries.add(row.entity);
        pinState.save();sync();sorter();onPinChange?.();pin.focus({preventScroll:true});
      };
      sync();header.append(title,pin);box.append(header);
    }else box.append(title);
    box.append(button,status);
    if(!existing){
      const diff=document.createElement('details'),summary=document.createElement('summary'),out=document.createElement('div');
      summary.textContent='Aktuell und Szene vergleichen';
      out.setAttribute('role','status');diff.append(summary,out);box.append(diff);
      let request=0;
      const describe=value=>{
        if(!value||!['on','off'].includes(value.state))return 'Nicht vergleichbar';
        if(value.state==='off')return 'Aus';
        return 'Ein'+(Number.isInteger(value.brightness)?' · '+Math.round(value.brightness*100/255)+' %':'');
      };
      diff.addEventListener('toggle',async()=>{
        const id=++request;
        if(!diff.open){out.replaceChildren();return;}
        const current=()=>id===request&&active()&&diff.open;
        out.textContent='Gespeicherte und aktuelle Zustände werden verglichen …';
        try{
          const values=await this.call('scene_difference',scope);
          if(!current())return;
          if(values?.entity!==row.entity||values?.revision!==row.revision||!Array.isArray(values.rows))throw Error('scene');
          const list=document.createElement('ul'),description=document.createElement('p');
          description.textContent='Nur Vorschau. Die Szene wurde nicht gestartet.';
          const statusLabels={changed:'Ändert sich',unchanged:'Unverändert',unknown:'Nicht vergleichbar'};
          for(const change of values.rows.slice(0,32)){
            if(!Object.hasOwn(statusLabels,change.status))continue;
            const item=document.createElement('li');
            item.textContent=change.name+': '+describe(change.current)+' → '+describe(change.target)+' · '+statusLabels[change.status];
            list.append(item);
          }
          out.replaceChildren(description,list);
        }catch{if(current())out.textContent='Vergleich nicht verfügbar. Die Szene wurde nicht gestartet.';}
      });
    }
    if(replace)replace.replaceWith(box);else parent.append(box);
    sorter();if(replace)onPinChange?.();
    if(focusNotice)status.focus({preventScroll:true});
    return box;
  }
  mountVacuum(anchor,row,seq,parent=this.shadowRoot){
    if(!/^vacuum\.[a-z0-9_]+$/.test(row.entity))return;
    const labels={start:'Reinigung starten',pause:'Pausieren',return_to_base:'Zur Ladestation'};
    const states={docked:'An der Ladestation',idle:'Bereit',cleaning:'Reinigt',paused:'Pausiert',returning:'Fährt zur Ladestation',error:'Fehler'};
    const box=document.createElement('section'),title=document.createElement('h3'),status=document.createElement('p'),
      feedback=document.createElement('p'),menu=document.createElement('div');
    box.className='ps-device-frame';box.dataset.psVacuumCard='';
    status.className='ps-device-switch-state';status.setAttribute('role','status');
    menu.className='ps-vacuum-actions';
    feedback.className='ps-device-note';feedback.setAttribute('role','status');
    title.textContent=row.name;box.append(title,status,menu,feedback);parent.append(box);
    const active=()=>seq===this.seq&&!this.offline&&box.isConnected;
    const origin=this.nativeCardEntityDetails(row.entity,row.name,active);
    if(origin)box.append(origin);
    const read=items=>{
      const snapshot=items?.[row.entity];
      const verified=!!snapshot&&!snapshot.attributes?.restored&&!snapshot.attributes?.assumed_state;
      const state=verified&&Object.hasOwn(states,snapshot.state)?snapshot.state:null;
      const label=state?states[state]:snapshot?.state==='unavailable'?'Nicht erreichbar':'Status nicht bestätigt';
      return {state,label,stamp:state?(snapshot.last_changed??null):null};
    };
    const outcomes={start:['cleaning'],pause:['paused'],return_to_base:['returning','docked']};
    let viewing=null,phase='ready',pending=null,timer;
    const finish=(message='')=>{
      clearTimeout(timer);
      pending=null;phase='ready';feedback.textContent=message;
      showActions();
    };
    const settleLive=()=>{
      if(phase!=='receipt'||!pending||
         !(viewing.state!==pending.expected.state||viewing.stamp!==pending.expected.stamp)||
         !outcomes[pending.action].includes(viewing.state))return false;
      // The visible state is Home Assistant's report, not attribution to this request.
      finish();
      return true;
    };
    const actionButton=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;menu.append(b);return b;};
    const showActions=()=>{
      menu.replaceChildren();
      if(!viewing?.state)return;
      for(const action of row.actions??[])if(Object.hasOwn(labels,action))actionButton(labels[action],()=>{
        if(!active()||phase!=='ready'||!viewing?.state)return;
        const expected=viewing;
        phase='confirm';menu.replaceChildren();feedback.textContent=`${row.name}: ${labels[action]}?`;
        actionButton('Jetzt bestätigen',async()=>{
          if(!active()||phase!=='confirm')return;
          box.syncState(this.ha.states);
          if(phase!=='confirm'||viewing?.state!==expected.state||viewing.stamp!==expected.stamp)return;
          phase='sending';pending={action,expected};menu.replaceChildren();feedback.textContent='Auftrag wird übergeben …';
          let submitted=false;
          try{
            const result=await this.call('vacuum',{anchor,entity:row.entity,revision:row.revision,action,expected_state:expected.state});
            submitted=result?.status==='submitted';
          }catch(error){
            if(active()&&error?.code==='changed'){
              finish('Status oder Zuordnung hat sich geändert. Es wurde nichts ausgeführt.');
              return;
            }
          }
          if(!active())return;
          phase='receipt';
          if(settleLive())return;
          feedback.textContent=submitted?'Warte auf Gerätestatus …':'Auftrag unklar. Warte auf Gerätestatus …';
          timer=setTimeout(()=>{
            if(active()&&phase==='receipt')finish('Keine passende Statusänderung gemeldet.');
          },12000);
        });
        actionButton('Abbrechen',()=>{phase='ready';feedback.textContent='Nicht ausgeführt.';showActions();});
      });
    };
    box.syncState=items=>{
      origin?.syncDetail(items);
      const next=read(items);
      if(status.textContent!==next.label)status.textContent=next.label;
      status.dataset.state=['cleaning','returning'].includes(next.state)?'on':'idle';
      if(viewing?.state===next.state&&viewing.stamp===next.stamp)return;
      viewing=next;
      if(phase==='confirm'){phase='ready';feedback.textContent='Gerätestatus geändert. Auftrag nicht ausgeführt.';}
      if(phase==='receipt'&&settleLive())return;
      if(phase==='ready')showActions();
    };
    box.syncState(this.ha?.states);
    return box;
  }
  mountThermostat(anchor,row,seq,parent){
    if(!/^climate\.[a-z0-9_]+$/.test(row.entity))return;
    const card=document.createElement('article'),slot=document.createElement('div'),open=document.createElement('button');
    const heading=document.createElement('h3'),state=document.createElement('dl'),mode=document.createElement('p'),nodes={};
    card.dataset.psClimateCard='';card.className='ps-device-frame';
    heading.textContent=row.name;state.className='ps-device-readings';mode.className='ps-climate-mode';
    for(const [key,caption] of [['current_temperature','Ist'],['temperature','Soll']]){
      const group=document.createElement('div'),name=document.createElement('dt'),value=document.createElement('dd');
      name.textContent=caption;group.append(name,value);state.append(group);nodes[key]=value;
    }
    const format=new Intl.NumberFormat('de-DE',{maximumFractionDigits:2});
    const modes={off:'Aus',heat:'Heizen',cool:'Kühlen',heat_cool:'Heizen/Kühlen',auto:'Automatik',dry:'Entfeuchten',fan_only:'Lüften'};
    const actions={off:'Aus',idle:'Wartet',heating:'Heizt',cooling:'Kühlt',drying:'Entfeuchtet',fan:'Lüftet',defrosting:'Taut ab',preheating:'Heizt vor'};
    const put=(element,text)=>{if(element.textContent!==text)element.textContent=text;};
    card.syncState=states=>{
      const snapshot=states?.[row.entity],attrs=snapshot?.attributes;
      const unit=this.ha.config?.unit_system?.temperature??'';
      const valid=attrs&&!['unknown','unavailable'].includes(snapshot.state)&&!attrs.restored&&!attrs.assumed_state;
      const temp=value=>Number.isFinite(value)?[format.format(value),unit].filter(Boolean).join(' '):'Nicht verfügbar';
      put(nodes.current_temperature,temp(valid?attrs.current_temperature:null));
      const range=valid&&Number.isFinite(attrs.target_temp_low)&&Number.isFinite(attrs.target_temp_high)
        &&attrs.target_temp_low<=attrs.target_temp_high&&!Number.isFinite(attrs.temperature);
      put(nodes.temperature,range?temp(attrs.target_temp_low)+' – '+temp(attrs.target_temp_high):temp(valid?attrs.temperature:null));
      const chosen=valid&&Object.hasOwn(modes,snapshot.state)?modes[snapshot.state]:'nicht bestätigt';
      const running=valid&&Object.hasOwn(actions,attrs.hvac_action)?actions[attrs.hvac_action]:'nicht gemeldet';
      put(mode,valid?'Modus: '+chosen+' · Betrieb: '+running:'Klimastatus nicht bestätigt.');
    };
    open.type='button';open.textContent='Solltemperatur ändern';
    slot.append(open);card.append(heading,state,mode,slot);parent.append(card);card.syncState(this.ha.states);
    open.onclick=async()=>{
      if(seq!==this.seq||this.anchor!==anchor||!slot.isConnected||this.offline)return;
      open.disabled=true;
      try{
        const data=await this.call('workspace',{anchor});
        if(!data.thermostats?.some(r=>r.entity===row.entity&&r.revision===row.revision))throw Error('binding');
        const report=this.ha.states?.[row.entity],attrs=report?.attributes;
        const rangeOnly=attrs&&(Number(attrs.supported_features)&2)
          && (!(Number(attrs.supported_features)&1)||!Number.isFinite(attrs.temperature))
          && !['unknown','unavailable'].includes(report.state)&&!attrs.restored&&!attrs.assumed_state
          && Number.isFinite(attrs.target_temp_low)&&Number.isFinite(attrs.target_temp_high)
          && attrs.target_temp_low<=attrs.target_temp_high;
        if(!rangeOnly){await this.openTemperatureEditor(anchor,row,seq,slot,open);return;}
        const helpers=await window.loadCardHelpers?.();
        if(!helpers)throw Error('frontend');
        const card=await helpers.createCardElement({type:'tile',entity:row.entity,name:row.name,
          tap_action:{action:'none'},icon_tap_action:{action:'none'},hold_action:{action:'none'},
          double_tap_action:{action:'none'},features:[{type:'target-temperature',style:'buttons'}]});
        if(seq!==this.seq||this.anchor!==anchor||!slot.isConnected||this.offline)return;
        if(!card||card.localName==='hui-error-card')throw Error('frontend');
        card.dataset.psThermostat=row.entity;card.hass=this.ha;
        const close=document.createElement('button');close.type='button';close.textContent='Temperatureinstellung schließen';
        close.onclick=()=>{open.disabled=false;slot.replaceChildren(open);open.focus()};
        slot.replaceChildren(card,close);
      }catch{
        if(seq!==this.seq||!slot.isConnected)return;
        open.disabled=false;
        const message=document.createElement('p');message.setAttribute('role','status');
        message.textContent='Solltemperatur derzeit nicht verfügbar.';
        slot.replaceChildren(open,message);
      }
    };
    return card;
  }
  async openTemperatureEditor(anchor,row,seq,slot,open,reload=null){
    const scope={anchor,entity:row.entity,revision:row.revision};
    const validValues=values=>values&&['min','max','value'].every(k=>Number.isFinite(values[k]))&&
      values.min<=values.value&&values.value<=values.max&&typeof values.observed==='string';
    let values=await this.call('temperature',scope);
    const current=()=>seq===this.seq&&this.anchor===anchor&&slot.isConnected&&!this.offline;
    if(!current()||(reload&&!slot.contains(reload)))return;
    if(!validValues(values))throw Error('bounds');
    const label=document.createElement('label'),input=document.createElement('input');
    const send=document.createElement('button'),close=document.createElement('button'),status=document.createElement('p');
    const form=document.createElement('div'),buttons=document.createElement('div');
    form.className='ps-climate-editor';buttons.className='ps-climate-actions';status.className='ps-device-note';
    status.setAttribute('role','status');
    const unit=this.ha.config?.unit_system?.temperature??'';
    const step=this.ha.states?.[row.entity]?.attributes?.target_temp_step;
    const validStep=Number.isFinite(step)&&step>0;
    label.textContent='Solltemperatur'+(unit?' · '+unit:'');
    Object.assign(input,{type:'number',step:validStep?step:'any',min:values.min,max:values.max,value:values.value,required:true});
    const range=document.createElement('small');range.className='ps-device-note';
    const format=new Intl.NumberFormat('de-DE',{maximumFractionDigits:12});
    const boundUnit=unit?' '+unit:'';
    const paintRange=()=>range.textContent=`Bereich ${format.format(values.min)}–${format.format(values.max)}${boundUnit}${validStep?' · Schritt '+format.format(step)+boundUnit:''}`;
    paintRange();
    label.append(input);
    send.type=close.type='button';send.textContent='Solltemperatur übernehmen';close.textContent='Temperatureinstellung schließen';
    close.onclick=()=>{open.disabled=false;slot.replaceChildren(open);open.focus()};
    const editCurrent=async(requested,message)=>{
      // Read the authoritative setpoint once; never repeat an uncertain write.
      let fresh;
      try{fresh=await this.call('temperature',scope);}catch{}
      if(!current()||!slot.contains(send))return;
      if(!validValues(fresh)){
        status.textContent=message||'Solltemperatur konnte nicht gelesen werden.';
        return;
      }
      values=fresh;Object.assign(input,{min:fresh.min,max:fresh.max,value:fresh.value,disabled:false});
      paintRange();send.disabled=false;cardState();
      status.textContent=fresh.value===requested?'Solltemperatur: '+format.format(fresh.value)+boundUnit+'.':
        message||'Aktuell gemeldet: '+format.format(fresh.value)+boundUnit+'.';
    };
    const cardState=()=>slot.parentNode?.syncState?.(this.ha.states);
    send.onclick=async()=>{
      if(!current()||send.disabled||!input.reportValidity())return;
      const requested=input.valueAsNumber;
      send.disabled=true;input.disabled=true;status.textContent='Solltemperatur wird übernommen …';
      try{
        const reply=await this.call('temperature',{...scope,temperature:requested,observed:values.observed});
        if(!current()||!slot.contains(send))return;
        await editCurrent(requested,reply?.status==='submitted'?'':'Auftrag unklar.');
      }catch(err){
        if(!current()||!slot.contains(send))return;
        if(err.code!=='changed'){await editCurrent(requested,'Auftrag unklar.');return;}
        status.textContent='Sollwert oder Modus wurde inzwischen geändert. Dein Entwurf wurde nicht übernommen.';
        const reread=document.createElement('button');
        reread.type='button';reread.textContent='Aktuellen Sollwert laden';
        reread.onclick=async()=>{
          if(!current()||!slot.contains(reread)||reread.getAttribute('aria-disabled')==='true')return;
          reread.setAttribute('aria-disabled','true');status.textContent='Aktueller Sollwert wird gelesen …';
          try{await this.openTemperatureEditor(anchor,row,seq,slot,open,reread);}
          catch{
            if(!current()||!slot.contains(reread))return;
            reread.removeAttribute('aria-disabled');status.textContent='Sollwert konnte nicht gelesen werden. Kein Auftrag gesendet.';
          }
        };
        send.after(reread);
      }
    };
    const focusReload=reload&&slot.getRootNode().activeElement===reload;
    if(reload)status.textContent='Aktueller Sollwert geladen. Der alte Entwurf wurde verworfen.';
    buttons.append(send,close);form.append(label,range,buttons,status);slot.replaceChildren(form);
    if(!reload||focusReload)input.focus({preventScroll:true});
  }
  showGrantReview(zones){
    const seq=++this.seq;
    const buttons=this.draw('Freigaben prüfen','Nur für dein angemeldetes HA-Admin-Konto. Die Prüfung schaltet nichts.');
    const current=()=>seq===this.seq&&this.isConnected&&!this.offline;
    buttons('Zurück zu Einstellungen',()=>this.showNativeSettings(null));
    const list=document.createElement('fieldset'),legend=document.createElement('legend'),form=[];
    legend.textContent='Habitus-Zonen auswählen';list.append(legend);
    for(const row of zones){
      const label=document.createElement('label'),check=document.createElement('input');
      label.style.display='block';check.type='checkbox';check.value=row.anchor;check.disabled=row.state==='unknown';
      label.append(check,document.createTextNode(' '+row.name));list.append(label);form.push(check);
    }
    const status=document.createElement('p');status.setAttribute('role','status');
    this.shadowRoot.append(list,status);
    const review=buttons('Auswahl prüfen',async()=>{
      const anchors=form.filter(e=>e.checked&&!e.disabled).map(e=>e.value);
      if(!anchors.length||anchors.length>13){status.textContent='Bitte 1 bis 13 Zonen auswählen.';review.disabled=false;return;}
      try{
        const data=await this.call('review_grants',{anchors});
        if(!current())return;
        if(!Array.isArray(data.rows)||!data.rows.length)throw Error('scope');
        const show=this.draw('Geprüfte Einzelaktionen','Nur bestätigte Leuchten und Steckdosen der gewählten Zonen. Andere Geräte bleiben unverändert.');
        const rows=document.createElement('ul');
        for(const row of data.rows){
          const line=document.createElement('li');
          line.textContent=row.zone+' · '+row.name+' ('+row.entity+') · '+(row.action==='turn_on'?'Ein':row.action==='set_brightness'?'Helligkeit einstellen':'Aus')+
            (row.existing?' · schon freigegeben':' · neu');
          rows.append(line);
        }
        this.shadowRoot.append(rows);
        const count=data.rows.filter(row=>!row.existing).length;
        const actionCount=count===1?'1 Aktion':count+' Aktionen';
        if(data.proof&&count)show(actionCount+' für mein Konto freigeben',async()=>{
          if(!current())return;
          const submit=++this.seq;
          this.draw('Freigaben speichern','Geprüfte Auswahl wird bestätigt. Keine Geräte werden geschaltet.');
          try{
            const reply=await this.call('confirm_grants',{proof:data.proof});
            if(submit!==this.seq||this.offline)return;
            if(reply.status!=='granted'||reply.actions!==count)throw Error('unconfirmed');
            this.draw('Freigaben gespeichert',actionCount+' freigegeben. Keine Geräte geschaltet.')('Zurück zu Einstellungen',()=>this.showNativeSettings(null));
          }catch{if(submit===this.seq&&!this.offline)this.draw('Freigabe nicht bestätigt','Bitte neu prüfen. Kein automatischer Neuversuch.')('Erneut prüfen',()=>this.showGrantReview(zones));}
        });
        show(data.proof?'Abbrechen':'Zurück',()=>this.showGrantReview(zones));
      }catch{if(current()){status.textContent='Keine vollständige Prüfung möglich. Bitte Auswahl und Verbindung prüfen.';review.disabled=false;}}
    });
  }
  sonosGroupMembers(states,player){
    const members=id=>{
      const row=states?.[id],attrs=row?.attributes;
      if(!row||['unknown','unavailable'].includes(row.state)||attrs?.restored||attrs?.assumed_state)return null;
      const list=attrs?.group_members;
      if(!Array.isArray(list)||list.length<1||list.length>32||
          !list.every(item=>typeof item==='string'&&/^media_player\.[a-z0-9_]+$/.test(item))||
          !list.includes(id)||new Set(list).size!==list.length)return null;
      return list;
    };
    const reported=members(player);
    if(!reported)return null;
    const ids=new Set(reported);
    for(const id of reported){
      const other=members(id);
      // The first entry is the coordinator. All visible members must agree.
      if(!other||other[0]!==reported[0]||other.length!==reported.length||other.some(id=>!ids.has(id)))return null;
    }
    for(const id of Object.keys(states??{})){
      if(!id.startsWith('media_player.')||ids.has(id))continue;
      if(members(id)?.some(id=>ids.has(id)))return null;
    }
    return reported.slice();
  }
  sonosGroupCount(states,player){return this.sonosGroupMembers(states,player)?.length??null;}
  async mountZoneDashboardButtons(anchor,slot,seq,room,mediaSlot=slot){
    const labels={start:'Zone ein',lights_off:'Alle Lichter aus',restore_light:'Vorheriges Licht wiederherstellen',
      accent:'Akzentlicht ein',soundcloud:'SoundCloud'};
    const active=()=>seq===this.seq&&slot.isConnected&&!this.offline;
    try{
      const scope=room?{anchor,room}:{anchor};
      const data=await this.call('zone_buttons',scope);
      if(!active())return;
      const available=new Set(data.actions??[]);
      for(const kind of Object.keys(labels)){
        if(!available.has(kind))continue;
        const media=kind==='soundcloud'?data.soundcloud:null;
        if(kind==='soundcloud'&&!media)continue;
        const row=document.createElement('div'),button=document.createElement('button'),text=document.createElement('p');
        const target=media?mediaSlot:slot;
        row.className='ps-zone-action';row.dataset.psAction=kind;
        row.append(button,text);target.append(row);
        if(target.parentNode?.dataset?.psSection)target.parentNode.hidden=false;
        button.type='button';button.textContent=labels[kind];text.setAttribute('role','status');
        let pending=false, mediaIntent=null;
        if(media){
          row.className='ps-device-frame ps-media-card';
          const heading=document.createElement('h3'),switchState=document.createElement('p'),
            playingNote=document.createElement('div'),track=document.createElement('strong'),sourceNote=document.createElement('span'),
            groupNote=document.createElement('p'),note=document.createElement('p');
          heading.textContent=media.player?'Sonos':'SoundCloud';switchState.className='ps-device-switch-state';
          switchState.setAttribute('role','status');
          const groupDetails=document.createElement('details'),groupSummary=document.createElement('summary'),
            groupMembers=document.createElement('ul');
          groupDetails.className='ps-media-group-details';groupSummary.textContent='Wiedergabedetails';
          note.className='ps-device-note ps-media-control-state';
          groupDetails.append(groupSummary,note,groupNote,groupMembers);
          row.prepend(heading,switchState,playingNote);
          row.append(groupDetails);text.className='ps-device-note';
          // Only the dashboard's exact mapped Sonos player, never a group
          // coordinator, neighboring player or the SoundCloud toggle itself.
          const original=this.nativeCardEntityDetails(
            /^media_player\.[a-z0-9_]{1,128}$/.test(media.player??'')?media.player:null,'Sonos',()=>active()&&row.isConnected);
          if(original)row.append(original);
          playingNote.className='ps-media-observation';playingNote.hidden=true;
          playingNote.append(track,sourceNote);
          groupNote.className='ps-media-group';groupNote.hidden=!media.player;
          groupMembers.hidden=true;
          const plain=value=>{
            if(typeof value!=='string')return '';
            const text=value.trim().replace(/\s+/g,' ');
            if(!text||/^(?:[a-z][a-z0-9+.-]*:\/\/|spotify:|x-sonos)/i.test(text))return '';
            return text.length>120?text.slice(0,119)+'…':text;
          };
          const nameFrom=state=>{
            const name=plain(state?.attributes?.friendly_name);
            return name&&!/^media_player\.[a-z0-9_]+$/i.test(name)?name:'';
          };
          let lastGroupDisplay='';
          row.dataset.psSoundcloud='';
          row.syncState=(states)=>{if(!active())return;
            const fresh=entity=>{
              const row=entity?states?.[entity]:null;
              return row&&!row.attributes?.restored&&!row.attributes?.assumed_state?row:null;
            };
            const state=fresh(media.entity)?.state,speaker=fresh(media.player),playing=speaker?.state;
            const statesByPlayer={playing:'Sonos spielt',paused:'Sonos pausiert',buffering:'Sonos lädt',
              idle:'Sonos spielt gerade nicht',off:'Sonos ist aus',standby:'Sonos im Standby'};
            const confirmed=Object.hasOwn(statesByPlayer,playing);
            const title=media.player?(confirmed&&nameFrom(speaker)||'Sonos'):'SoundCloud';
            original?.syncDetail(states,title);
            if(heading.textContent!==title)heading.textContent=title;
            const status=confirmed?statesByPlayer[playing]:playing==='unavailable'?'Sonos nicht erreichbar':'Wiedergabe unbekannt';
            if(switchState.textContent!==status)switchState.textContent=status;
            switchState.dataset.state=playing==='playing'?'on':playing==='unavailable'?'warning':'idle';
            const attrs=playing==='playing'?speaker.attributes??{}:{};
            const source=plain(attrs.source),trackTitle=plain(attrs.media_title),artist=trackTitle?plain(attrs.media_artist):'';
            const trackName=artist?trackTitle+' · '+artist:trackTitle;
            if(track.textContent!==trackName)track.textContent=trackName;
            track.hidden=!trackName;
            const sourceName=source?'Quelle: '+source:'';
            if(sourceNote.textContent!==sourceName)sourceNote.textContent=sourceName;
            sourceNote.hidden=!source;
            playingNote.hidden=!trackName&&!source;
            if(media.player){
              const members=this.sonosGroupMembers(states,media.player);
              const count=members?.length;
              const group=count===1?'Einzelner Lautsprecher':count?
                count+' Lautsprecher in einer Sonos-Gruppe':'Sonos-Gruppe nicht bestätigt';
              if(groupNote.textContent!==group)groupNote.textContent=group;
              const names=count>1?members.map((id,index)=>{
                const name=nameFrom(fresh(id));
                return name?{name,coordinator:index===0}:null;
              }):[];
              const knownNames=names.filter(Boolean),unknown=names.length-knownNames.length;
              const display=knownNames.length?JSON.stringify([knownNames,unknown]):'';
              if(display!==lastGroupDisplay){
                lastGroupDisplay=display;groupMembers.replaceChildren();
                if(display){
                  for(const {name,coordinator} of knownNames){
                    const item=document.createElement('li');
                    item.textContent=name+(coordinator?' · Gruppenkoordinator':'');groupMembers.append(item);
                  }
                  if(unknown){
                    const item=document.createElement('li');
                    item.textContent=unknown===1?'Ein Name nicht gemeldet.':unknown+' Namen nicht gemeldet.';
                    groupMembers.append(item);
                  }
                }
                groupMembers.hidden=!display;
              }
            }
            const controlStatus=(media.shared?'Geteilter Sonos · ':'')+'SoundCloud-Schalter: '+
              (state==='on'?'Ein':state==='off'?'Aus':'nicht verfügbar');
            if(note.textContent!==controlStatus)note.textContent=controlStatus;
            if(pending)return;
            button.textContent=state==='on'?'SoundCloud beenden':state==='off'?'SoundCloud starten':'SoundCloud nicht verfügbar';
            button.disabled=!['on','off'].includes(state);
            button.toggleAttribute('data-ps-action-primary',state==='off');
            mediaIntent=state==='on'?'turn_off':state==='off'?'turn_on':null;
          };
          row.syncState(this.ha?.states);
        }
        button.onclick=async()=>{
          if(!active()||button.disabled)return;
          const intent=media?{intent:mediaIntent}:{};
          const root=row.getRootNode(),doc=row.ownerDocument;
          const previousFocus=root.activeElement,previousDocumentFocus=doc.activeElement;
          button.disabled=true;pending=true;
          try{
            const preview=await this.call('zone_buttons',{...scope,kind,...intent});
            if(!active())return;
            const confirm=document.createElement('button'),stop=document.createElement('button');
            confirm.type=stop.type='button';confirm.dataset.psActionPrimary='';confirm.textContent=button.textContent+' bestätigen';stop.textContent='Abbrechen';
            const observed=preview.media_scope;
            const warnings=media?[
              observed?.playing?(intent.intent==='turn_on'?
                'Sonos spielt bereits. SoundCloud kann die laufende Quelle wechseln.':
                'Sonos spielt bereits. Diese Aktion kann die Wiedergabe beenden.'):'',
              observed?.shared?'Dieser Sonos wird in mehreren Habitus-Zonen bedient.':'',
              observed?.group_reported>1?'Weitere Lautsprecher der gemeldeten Gruppe können betroffen sein.':
                !observed?.group_reported?'Sonos-Gruppe nicht bestätigt.':'',
            ].filter(Boolean):[];
            text.textContent=[...(warnings.length?warnings:['Vorhandene Aktion aus dem Habitus-Dashboard.']),
              'Gültig für 10 Sekunden.'].join(' ');
            let timeout;
            const hasFocus=()=>root.activeElement===confirm||root.activeElement===stop;
            const close=()=>{clearTimeout(timeout);confirm.remove();stop.remove();};
            const finishPreview=message=>{
              if(!active()||!confirm.isConnected)return;
              const restoreFocus=hasFocus();
              close();pending=false;button.disabled=false;row.syncState?.(this.ha?.states);text.textContent=message;
              if(restoreFocus&&!button.disabled)button.focus({preventScroll:true});
            };
            const cancel=()=>finishPreview('Nicht ausgeführt.');
            stop.onclick=cancel;
            const onKey=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cancel();}};
            stop.onkeydown=confirm.onkeydown=onKey;
            confirm.onclick=async()=>{
              if(!active()||!confirm.isConnected)return;
              const moveFocus=hasFocus();
              close();text.textContent=kind==='accent'?'Akzentlicht wird angefordert …':'Auftrag wird übergeben …';
              if(moveFocus){text.tabIndex=-1;text.focus({preventScroll:true});}
              try{
                const reply=await this.call('zone_buttons',{...scope,kind,proof:preview.proof,...intent},
                  kind==='accent'?35000:undefined);
                const outcomes={
                  accent_timeout:'Leuchten nicht rechtzeitig erreichbar. Die Akzentlicht-Szene wurde nicht angefordert.',
                  accent_scene_requested:'Akzentlicht-Szene angefordert. Lichtzustand nicht bestätigt.',
                  submitted:kind==='soundcloud'?'SoundCloud angefordert.':
                    kind==='accent'?'Szenenaufruf übergeben. Lichtzustand nicht bestätigt.':'Skriptaufruf übergeben. Gerätewirkung nicht bestätigt.',
                };
                if(active())text.textContent=Object.hasOwn(outcomes,reply.status)?outcomes[reply.status]:
                  'Status unklar. Kein erneuter Aufruf.';
              }catch(err){if(active())text.textContent=media&&err.code==='changed'?
                'Zustand oder Zuordnung hat sich geändert. Nicht ausgeführt; bitte neu prüfen.':
                'Auftrag nicht bestätigt. Kein erneuter Aufruf.';}
              finally{pending=false;if(active()){if(media)row.syncState(this.ha?.states);else if(kind==='accent')button.disabled=false;}}
            };
            row.append(stop,confirm);
            const stayed=root.activeElement===previousFocus&&doc.activeElement===previousDocumentFocus;
            const blurredTrigger=previousFocus===button&&!root.activeElement&&doc.activeElement===doc.body;
            if(stayed||blurredTrigger)stop.focus();
            timeout=setTimeout(()=>finishPreview('Vorschau abgelaufen.'),10000);
          }catch{if(active()){pending=false;button.disabled=false;row.syncState?.(this.ha?.states);text.textContent='Zuordnung oder Freigabe nicht bestätigt.';}}
        };
      }
    }catch{/* No ambiguous or unauthorized dashboard actions are mounted. */}
  }
  async zoneEndStatus(anchor,slot,seq){
    try{
      const data=await this.call('end_status',{anchor});
      if(seq!==this.seq||this.offline||!slot.isConnected)return;
      if(data.available){
        const button=document.createElement('button');button.type='button';button.textContent='Zone beenden';
        button.onclick=()=>{button.disabled=true;this.zoneEndPreview(anchor)};
        slot.append(button);return;
      }
      const reason=document.createElement('p');
      reason.textContent=data.name?'Zone beenden: Keine Ausführungsfreigabe.':
        data.dashboard_candidate?.name?'Zone beenden: '+data.dashboard_candidate.name+' im Habitus-Dashboard gefunden. Die PilotSuite-Abschaltrolle fehlt.':
        'Zone beenden: Kein bestätigtes Skript.';
      slot.append(reason);
      const b=data.grant_binding;
      if(this.ha.user?.is_admin&&b?.zone===anchor&&b.entity?.startsWith('script.')&&
          typeof b.registry==='string'&&typeof b.revision==='string'){
        const button=document.createElement('button');button.textContent='Abschaltskript für mich freigeben';
        button.onclick=()=>this.previewEndGrant(anchor,b,data.name);slot.append(button);
      }
    }catch{if(seq===this.seq&&slot.isConnected)slot.textContent='Zone beenden: Status nicht bestätigt.'}
  }
  previewEndGrant(anchor,b,name){
    const seq=++this.seq,user=this.ha.user?.id;
    const button=this.draw('Abschaltskript freigeben',`${name} (${b.entity}). Nur für dein Konto. Das Skript wird jetzt nicht gestartet.`);
    button('Freigabe bestätigen',async()=>{
      if(seq!==this.seq||this.offline||!this.ha.user?.is_admin||this.ha.user.id!==user)return;
      const send=++this.seq;this.draw('Abschaltskript','Freigabe wird geprüft …');
      try{
        await this.call('change',{operation:'grant',user_id:user,zone_id:anchor,member_id:b.entity,
          registry_id:b.registry,binding_revision:b.revision,action:'end_zone'});
        if(send===this.seq)this.showWorkspace();
      }catch{if(send===this.seq)this.draw('Freigabe nicht bestätigt','Es wird nichts automatisch wiederholt.')('Zurück zur Zone',()=>this.showWorkspace())}
    });
    button('Abbrechen',()=>this.showWorkspace());
  }
  async zoneEndPreview(anchor){
    const seq=++this.seq,deadline=performance.now()+10000;
    this.draw('Zone beenden','Zuordnung und Freigabe werden erneut geprüft …');
    const loadingFocus=this.ownerDocument.activeElement,loadingControl=this.shadowRoot.activeElement;
    try{
      const data=await this.call('end_preview',{anchor});
      if(seq!==this.seq||this.offline)return;
      const focusSafe=this.ownerDocument.activeElement===loadingFocus&&this.shadowRoot.activeElement===loadingControl;
      this.draw('Zone beenden',`Bestehendes Home-Assistant-Skript: ${data.name} (${data.entity}). Gültig für höchstens 10 Sekunden.`);
      const actions=document.createElement('section'),cancel=document.createElement('button'),
        confirm=document.createElement('button'),status=document.createElement('p');
      actions.setAttribute('aria-label','Zone beenden bestätigen');
      actions.className='ps-end-confirm';
      cancel.type=confirm.type='button';cancel.textContent='Abbrechen';confirm.textContent='Jetzt bestätigen';
      status.setAttribute('role','status');
      const current=()=>seq===this.seq&&actions.isConnected&&!this.offline;
      let timer=null,expired=false;
      const expire=()=>{
        if(expired||!current())return;
        expired=true;
        const replaceFocus=this.shadowRoot.activeElement===confirm;
        confirm.remove();cancel.textContent='Zurück zur Zone';
        status.textContent='Bestätigung abgelaufen. Kein Skriptaufruf gesendet.';
        if(replaceFocus)cancel.focus({preventScroll:true});
      };
      cancel.onclick=()=>{
        if(!current())return;
        clearTimeout(timer);this.showWorkspace({focus:true});
      };
      actions.onkeydown=event=>{
        if(event.key==='Escape'){event.preventDefault();cancel.click();}
      };
      confirm.onclick=async()=>{
        if(!current()||expired)return;
        if(performance.now()>=deadline){expire();return;}
        clearTimeout(timer);
        const send=++this.seq;this.endInFlight=true;this.endOutcomeUnknown=false;this.draw('Zone beenden','Auftrag wird geprüft …');
        try{
          const reply=await this.call('confirm',{proof:data.proof});
          if(send!==this.seq)return;
          this.endInFlight=false;
          this.draw('Zone beenden',reply.status==='submitted'?'Skriptaufruf übergeben. Ausführung und Wirkung nicht bestätigt.':'Auftragsstatus nicht bestätigt. Kein erneuter Aufruf.')('Zurück zur Zone',()=>this.showWorkspace());
        }catch{if(send===this.seq){this.endInFlight=false;this.endOutcomeUnknown=true;
          this.draw('Zone beenden','Auftrag nicht bestätigt. Kein erneuter Aufruf.')('Zurück zur Zone',()=>this.showWorkspace())}}
      };
      actions.append(status,cancel,confirm);this.shadowRoot.append(actions);
      if(focusSafe)cancel.focus({preventScroll:true});
      const remaining=deadline-performance.now();
      if(remaining<=0)expire();else timer=setTimeout(expire,remaining);
    }catch{if(seq===this.seq)this.draw('Zone beenden','Nicht freigegeben oder Zuordnung geändert.')('Zurück zur Zone',()=>this.showWorkspace())}
  }
  stopDialog(){
    if(this.receive)removeEventListener('message',this.receive);
    this.receive=null;
  }
  listen(){
    this.draw('Styx · Zonenauskunft','Frage bitte aus dem App-Chat öffnen. Nur lesend, keine Geräteaufträge.');
    if(!window.opener||this.offline)return;
    this.receive=event=>{
      if(event.origin!==location.origin||event.source!==window.opener||event.data?.kind!=='ps-dialog')return;
      const question=event.data.question;
      if(typeof question!=='string'||!question.trim()||question.length>2500)return;
      this.stopDialog();window.opener=null;
      const button=this.draw('Styx · Zonenauskunft',question);
      button('Auskunft prüfen',()=>this.inquire(question));
    };
    addEventListener('message',this.receive);window.opener.postMessage('ps-dialog-ready',location.origin);
  }
  mountZoneViewNavigation(anchor,name,otherLabel,selectOther,{protectYaml=false}={}){
    const navigation=document.createElement('nav'),actions=document.createElement('div');
    navigation.className='ps-location-nav';
    navigation.setAttribute('aria-label','Zonen-Navigation: '+name);
    actions.className='ps-location-back';navigation.append(actions);
    let request=(control,action)=>{if(control.isConnected&&!this.offline)action();};
    if(protectYaml){
      const alert=document.createElement('section'),message=document.createElement('p'),
        stay=document.createElement('button'),leave=document.createElement('button');
      alert.setAttribute('aria-label','Ungespeicherte Änderungen');
      alert.className='ps-editor-leave';alert.hidden=true;
      message.setAttribute('role','status');
      stay.type=leave.type='button';stay.textContent='Im Editor bleiben';
      leave.textContent='Entwürfe verwerfen und weiter';
      alert.append(message,stay,leave);navigation.append(alert);
      let pending;
      const saving=()=>!!this.shadowRoot.querySelector('[data-rule-saving]');
      const cancel=()=>{
        if(!pending)return;
        const {control}=pending;pending=null;alert.hidden=true;
        control.focus({preventScroll:true});
      };
      stay.onclick=cancel;
      alert.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();cancel();}};
      const show=(control,action)=>{
        pending={control,action};const busy=saving();
        alert.hidden=false;leave.hidden=busy;
        message.textContent=busy?'Eine Regel wird noch gespeichert. Warte auf die Bestätigung.':
          'Beim Verlassen gehen ungespeicherte YAML-Entwürfe verloren. Die Originalregeln bleiben unverändert.';
        stay.focus();
      };
      leave.onclick=()=>{
        if(!pending||!alert.isConnected||this.offline)return;
        if(saving()){show(pending.control,pending.action);return;}
        const {action}=pending;pending=null;alert.hidden=true;action();
      };
      request=(control,action)=>{
        if(!control.isConnected||!navigation.isConnected||this.offline)return;
        if(saving()||this.shadowRoot.querySelector('[data-rule-draft]')){show(control,action);return;}
        action();
      };
    }
    const add=(label,action)=>{
      const control=document.createElement('button');control.type='button';control.textContent=label;
      control.onclick=()=>request(control,action);actions.append(control);
    };
    add('Zur Zone',()=>this.selectWorkspaceLocation(anchor));
    add(otherLabel,selectOther);
    this.shadowRoot.append(navigation);
    return request;
  }
  showZoneReadFailure(title,anchor,retry,chooseLabel,choose){
    const button=this.draw(title,anchor?
      'Diese Zone konnte nicht geladen werden. Es werden keine alten oder leeren Ergebnisse angezeigt.':
      'Die Zonenliste konnte nicht geladen werden.');
    button('Erneut versuchen',retry);
    if(anchor)button('Zur Zone',()=>this.selectWorkspaceLocation(anchor));
    if(anchor)button(chooseLabel,choose);
  }
  mountLegacyZoneMembership(anchor,data,seq,{editor=false,scopedNative=false}={}){
    const {section,body}=this.workspaceSection('Entitäten und Zonen-Tags','zone-membership');
    const note=document.createElement('p'),label=document.createElement('label'),select=document.createElement('select'),
      verify=document.createElement('button'),status=document.createElement('p'),link=document.createElement('a');
    note.textContent='Für diese Zone sind nur die angezeigten Mitglieder bestätigt, keine direkten Tag-Zuordnungen. Änderungen gehören in Home Assistant.';
    status.setAttribute('role','status');
    label.textContent='Entität dieser Zone ';label.append(select);
    verify.type='button';verify.textContent='Originalentität prüfen';
    link.textContent='Originalentität in Home Assistant öffnen (neuer Tab)';link.target='_blank';link.rel='noopener';
    link.hidden=true;
    const entityId=id=>typeof id==='string'&&/^[a-z0-9_]{1,32}\.[a-z0-9_]{1,128}$/.test(id);
    const members=(payload,id)=>Array.isArray(payload?.members)?payload.members.filter(row=>row?.entity===id):[];
    const ha=this.ha,connection=ha?.connection,actor=ha?.user?.id;
    const readable=id=>Object.hasOwn(this.ha?.states??{},id);
    const current=()=>seq===this.seq&&section.isConnected&&!this.offline&&connection?.connected===true&&
      actor&&actor===this.ha?.user?.id&&connection===this.ha?.connection&&
      (this.ha?.panelContract?.legacy===true||scopedNative&&this.appNativeZoneEditorAvailable())&&
      (editor?this.zoneEditorAnchor===anchor:this.anchor===anchor);
    const ids=new Map();
    for(const row of Array.isArray(data?.members)?data.members:[]){
      if(entityId(row?.entity)&&readable(row.entity)&&members(data,row.entity).length===1)
        ids.set(row.entity,typeof row.name==='string'?row.name:row.entity);
    }
    body.append(note);
    if(!ids.size){status.textContent='Keine eindeutig lesbare Entität dieser Zone verfügbar.';body.append(status);return section;}
    select.add(new Option('Entität auswählen',''));
    for(const [id,name] of ids)select.add(new Option(name===id?id:name+' · '+id,id));
    verify.disabled=true;body.append(label,verify,status,link);
    let request=0;
    const reset=()=>{
      ++request;link.hidden=true;link.removeAttribute('href');status.textContent='';
      verify.disabled=!ids.has(select.value);
    };
    select.onchange=reset;
    const scoped=(id,token)=>current()&&token===request&&select.value===id&&readable(id);
    verify.onclick=async()=>{
      const id=select.value;
      if(!current()||!ids.has(id)||!readable(id)||verify.disabled)return;
      reset();const token=request;verify.disabled=true;status.textContent='Zonenmitglied wird geprüft …';
      try{
        const fresh=await this.call('workspace',{anchor});
        if(!scoped(id,token))return;
        if(typeof fresh?.zone!=='string'||!fresh.zone||members(fresh,id).length!==1)
          throw Error('membership');
        // Registry lookup is exact and only on explicit click. A denied or
        // unsupported lookup must not imply that tags are directly editable.
        let registered=false;
        if(this.ha.user.is_admin===true){
          try{
            const row=await ha.callWS({type:'config/entity_registry/get',entity_id:id});
            registered=row?.entity_id===id&&!row.disabled_by;
          }catch{/* Readable stock details remain available. */}
        }
        if(!scoped(id,token))return;
        link.href='/config/entities?'+new URLSearchParams({'more-info-entity-id':id});
        link.hidden=false;
        status.textContent=registered?'Entität im Home-Assistant-Register bestätigt.':'Nur Originaldetails bestätigt, keine Tag-Bearbeitung in PilotSuite.';
        link.onclick=event=>{if(!scoped(id,token))event.preventDefault();};
        link.focus();
      }catch{if(scoped(id,token))status.textContent='Die Entität gehört nicht mehr eindeutig zur gewählten Zone.';}
      finally{if(scoped(id,token))verify.disabled=false;}
    };
    return section;
  }
  mountNativeZoneMembership(anchor,data,seq){
    if(this.ha?.panelContract?.legacy===true)return this.mountLegacyZoneMembership(anchor,data,seq);
    const {section,body}=this.workspaceSection('Entitäten und Zonen-Tags','zone-membership');
    const note=document.createElement('p');
    note.textContent='Die Zuordnungen stammen aus Home Assistant. Eine Entität kann zu mehreren Zonen gehören.'+
      (this.ha.user?.is_admin===true?' Suchen und Filtern ändert keine Zuordnung.':'');
    body.append(note);
    const members=Array.isArray(data.members)?data.members.filter(row=>
      typeof row?.entity==='string'&&/^[a-z0-9_]+\.[a-z0-9_]{1,128}$/.test(row.entity)):[];
    const details=document.createElement('details'),summary=document.createElement('summary');
    summary.textContent='Zugeordnete Entitäten · '+(Array.isArray(data.members)?members.length:'nicht bestätigt');
    details.append(summary);
    if(members.length){
      const list=document.createElement('ul');
      for(const row of members){
        const item=document.createElement('li');
        item.textContent=typeof row.name==='string'&&row.name!==row.entity?row.name+' · '+row.entity:row.entity;
        list.append(item);
      }
      details.append(list);
    }
    body.append(details);
    if(this.ha.user?.is_admin!==true||typeof this.ha.user.id!=='string'||!this.ha.user.id)return section;
    const label=document.createElement('label'), entity=document.createElement('input'), inspect=document.createElement('button');
    label.textContent='Entität hinzufügen oder Tag-Zuordnung ändern';entity.type='text';entity.maxLength=160;
    entity.autocomplete='off';entity.autocapitalize='none';entity.spellcheck=false;entity.placeholder='light.beispiel';
    label.append(entity);inspect.type='button';inspect.textContent='Native Tag-Zuordnung prüfen';
    const status=document.createElement('p'), actions=document.createElement('div');
    status.setAttribute('role','status');
    const review=data.zone_membership_review;
    const verified=review?.schema==='pilotsuite/zone-membership-review/1'&&review.anchor===anchor;
    const validRow=row=>typeof row?.entity==='string'&&/^[a-z0-9_]+\.[a-z0-9_]{1,128}$/.test(row.entity)
      &&typeof row.name==='string'&&row.name.length>0&&row.name.length<=160;
    const picker=document.createElement('details'), pickerTitle=document.createElement('summary');
    pickerTitle.textContent='Entität nach Namen oder Tag suchen';picker.open=true;picker.append(pickerTitle);
    const searchLabel=document.createElement('label'), search=document.createElement('input');
    searchLabel.textContent='Name oder Entitäts-ID';search.type='search';search.maxLength=160;
    search.autocomplete='off';searchLabel.append(search);
    const resultNote=document.createElement('p'),results=document.createElement('ul');
    resultNote.setAttribute('role','status');
    const choices=new Map(members.filter(validRow).map(row=>[row.entity,row]));
    for(const row of verified&&Array.isArray(review.candidates)?review.candidates.slice(0,256):[]){
      if(validRow(row))choices.set(row.entity,row);
    }
    const filterLabel=document.createElement('label'), filter=document.createElement('select');
    filterLabel.append('Nach vorhandenem HA-Tag filtern',filter);
    const anyTag=document.createElement('option');anyTag.value='';anyTag.textContent='Alle vorhandenen Tags';filter.append(anyTag);
    const labelOptions=new Map(), byEntityLabels=new Map();
    for(const row of choices.values()){
      const keys=new Set();
      for(const tag of Array.isArray(row.labels)?row.labels.slice(0,32):[]){
        if(typeof tag?.id!=='string'||!/^[a-z0-9_]{1,128}$/.test(tag.id)||
           typeof tag.name!=='string'||!tag.name.trim()||tag.name.length>80)continue;
        labelOptions.set(tag.id,tag.name);keys.add(tag.id);
      }
      byEntityLabels.set(row.entity,keys);
    }
    const nameCounts=new Map();
    for(const name of labelOptions.values())nameCounts.set(name,(nameCounts.get(name)||0)+1);
    for(const [id,name] of [...labelOptions].sort((a,b)=>a[1].localeCompare(b[1],'de')||a[0].localeCompare(b[0]))){
      const option=document.createElement('option');option.value=id;
      option.textContent=nameCounts.get(name)>1?name+' ('+id+')':name;filter.append(option);
    }
    filterLabel.hidden=!labelOptions.size;
    const select=row=>{
      if(seq!==this.seq||this.offline||!section.isConnected||this.ha.user?.is_admin!==true)return;
      entity.value=row.entity;entity.dispatchEvent(new Event('input'));
      status.textContent=row.name+' ausgewählt. Die Zuordnung wird erst beim Prüfen gelesen.';
      inspect.focus();
    };
    const addRow=(list,row,reason='')=>{
      const li=document.createElement('li'),choose=document.createElement('button');
      choose.type='button';choose.textContent=row.name+' · '+row.entity;choose.onclick=()=>select(row);
      li.append(choose);
      if(reason){const caption=document.createElement('p');caption.textContent=reason;li.append(caption);}
      list.append(li);
    };
    const searchRows=()=>{
      const q=search.value.trim().toLocaleLowerCase('de');
      results.replaceChildren();
      const selectedTag=filter.value;
      const found=q||selectedTag?[...choices.values()].filter(row=>(!q||(row.name+' '+row.entity).toLocaleLowerCase('de').includes(q))
        &&(!selectedTag||byEntityLabels.get(row.entity)?.has(selectedTag))):[];
      for(const row of found.slice(0,12))addRow(results,row);
      resultNote.textContent=!q&&!selectedTag?'Suchbegriff eingeben oder nach einem vorhandenen Tag filtern.':!found.length?'Keine bestätigte lesbare Entität gefunden.':
        found.length>12?'Die ersten 12 passenden Entitäten. Suche bei Bedarf verfeinern.':found.length+' passende Entität(en).';
    };
    search.addEventListener('input',searchRows);filter.addEventListener('change',searchRows);
    const filters=document.createElement('div');filters.className='ps-membership-filters';
    filters.append(searchLabel,filterLabel);
    searchRows();picker.append(filters,resultNote,results);
    const suggestions=document.createElement('details'),suggestionTitle=document.createElement('summary');
    suggestionTitle.textContent='Zuordnungsvorschläge prüfen';suggestions.append(suggestionTitle);
    const proposed=document.createElement('ul');
    for(const row of verified&&Array.isArray(review.suggestions)?review.suggestions.slice(0,32):[]){
      if(validRow(row)&&typeof row.reason==='string'&&row.reason.length>0&&row.reason.length<=240&&
        choices.has(row.entity)&&!members.some(member=>member.entity===row.entity))addRow(proposed,row,row.reason);
    }
    if(proposed.childElementCount)suggestions.append(proposed);
    else{const none=document.createElement('p');none.textContent='Keine bestätigten Vorschläge für diese Zone.';suggestions.append(none);}
    body.append(picker,suggestions,label,inspect,status,actions);
    const actor=this.ha.user.id,connection=this.connection;
    let generation=0;
    const current=(request,id)=>generation===request&&seq===this.seq&&section.isConnected&&!this.offline&&
      actor===this.ha.user?.id&&this.ha.user.is_admin===true&&this.connection===connection&&entity.value.trim()===id;
    const button=text=>{const el=document.createElement('button');el.type='button';el.textContent=text;actions.append(el);return el;};
    const matches=(row,id)=>row?.anchor===anchor&&row.entity===id&&typeof row.label==='string'&&
      typeof row.present==='boolean'&&typeof row.revision==='string'&&row.revision.length>0;
    entity.addEventListener('input',()=>{generation++;inspect.disabled=false;actions.replaceChildren();status.textContent='';});
    inspect.onclick=async()=>{
      const id=entity.value.trim(),request=++generation;
      actions.replaceChildren();
      if(!/^[a-z0-9_]+\.[a-z0-9_]{1,128}$/.test(id)){
        status.textContent='Bitte eine vollständige Home-Assistant-Entitäts-ID eingeben.';return;
      }
      inspect.disabled=true;status.textContent='Native Tag-Zuordnung wird gelesen …';
      try{
        const row=await this.call('zone_label_membership',{anchor,entity:id,action:'inspect'});
        if(!current(request,id))return;
        if(!matches(row,id))throw Error();
        status.textContent=id+' · '+row.label+(row.present?' ist zugeordnet.':' ist nicht zugeordnet.');
        const wanted=!row.present;
        const preview=button(wanted?'Hinzufügen vorbereiten':'Entfernen vorbereiten');
        preview.onclick=async()=>{
          if(!current(request,id)||preview.disabled)return;
          preview.disabled=true;
          try{
            const prospect=await this.call('zone_label_membership',{anchor,entity:id,action:'preview',present:wanted,revision:row.revision});
            if(!current(request,id))return;
            if(!matches(prospect,id)||prospect.label!==row.label||prospect.revision!==row.revision||prospect.present!==row.present||
              prospect.desired!==wanted||typeof prospect.preview!=='string'||!prospect.preview)throw Error();
            actions.replaceChildren();
            status.textContent='Vorschau: '+id+' · direkten Tag '+row.label+(wanted?' hinzufügen.':' entfernen.')+' Andere Tags und Geräte-Zuordnungen bleiben erhalten.';
            const save=button('Tag-Änderung in Home Assistant speichern');
            const cancel=button('Abbrechen');
            cancel.onclick=()=>{generation++;actions.replaceChildren();status.textContent='Abgebrochen. Nichts geändert.';inspect.focus();};
            save.onclick=async()=>{
              if(!current(request,id)||save.disabled)return;
              save.disabled=true;cancel.disabled=true;
              try{
                const result=await this.call('zone_label_membership',{anchor,entity:id,action:'save',present:wanted,
                  revision:row.revision,preview:prospect.preview});
                if(!current(request,id))return;
                if(!matches(result,id)||result.label!==row.label||result.present!==wanted)throw Error();
                actions.replaceChildren();status.textContent='Native Tag-Zuordnung bestätigt. Einstellungen erneut öffnen, um die Mitgliederliste neu zu lesen.';
              }catch{if(current(request,id)){actions.replaceChildren();status.textContent='Speicherung nicht bestätigt. Bitte native Zuordnung erneut prüfen.';}}
            };
          }catch{if(current(request,id)){actions.replaceChildren();status.textContent='Vorschau nicht bestätigt. Bitte Zuordnung erneut prüfen.';}}
        };
      }catch{if(current(request,id))status.textContent='Native Tag-Zuordnung ist hier nicht bestätigt oder nicht verfügbar.';}
      finally{if(current(request,id))inspect.disabled=false;}
    };
    return section;
  }
  mountNativeLabelAdministration({editor=false}={}){
    // Native HA owns global label CRUD and bulk entity assignment. These
    // are fixed same-origin routes, not an app credential or duplicate API.
    if(this.ha.user?.is_admin!==true||
      (this.ha.panelContract?.legacy!==true&&!this.appNativeZoneEditorAvailable()&&this.ha.panels?.['pilotsuite-zone']?.title!=='PilotSuite'))return;
    const {body}=this.workspaceSection(editor?'Labels verwalten':'Allgemeine Home-Assistant-Tags','native-label-administration');
    const note=document.createElement('p'),links=document.createElement('ul');
    note.textContent=editor?'Globale Labels legst du im Home-Assistant-Register an. Zonen-Zuordnungen prüfst du oben unter Geräte und Entitäten.':
      'Globale Tags werden in Home Assistant verwaltet. Einzelne Zonen-Zuordnungen sind im Zonen-Editor zu finden.';
    if(this.dataset.pilotAppShell==='true')note.textContent+=' Das Register öffnet sich in einem neuen Tab; PilotSuite bleibt offen.';
    const connection=this.ha.connection,actor=this.ha.user.id;
    for(const [href,text] of [
      ['/config/labels','Tags in Home Assistant verwalten'],
      ['/config/entities','Tags an Home-Assistant-Entitäten zuweisen'],
    ]){
      const item=document.createElement('li'),link=document.createElement('a');
      link.href=href;link.textContent=text;
      if(this.dataset.pilotAppShell==='true'){
        link.target='_blank';link.rel='noopener noreferrer';
        link.onclick=event=>{
          if(this.offline||!body.isConnected||!connection?.connected||this.ha.connection!==connection||
             this.ha.user?.id!==actor||this.ha.user?.is_admin!==true)event.preventDefault();
        };
      }
      item.append(link);links.append(item);
    }
    body.append(note,links);
  }
  mountNativeSceneDeviceSetup(seq){
    const actor=this.ha.user?.id,connection=this.connection;
    const {body}=this.workspaceSection('Szenenaktionen','managed-scene-actions-setup');
    const status=document.createElement('p'),controls=document.createElement('div');
    status.setAttribute('role','status');body.append(status,controls);
    const active=()=>seq===this.seq&&body.isConnected&&!this.offline&&
      actor===this.ha.user?.id&&this.ha.user?.is_admin===true&&connection===this.connection;
    let request=0;
    const button=(label,action)=>{
      const node=document.createElement('button');node.type='button';node.textContent=label;
      node.onclick=()=>{if(active()&&node.isConnected&&!node.disabled){node.disabled=true;action();}};
      controls.append(node);return node;
    };
    const call=async(operation,fields={})=>{
      const id=++request;
      controls.replaceChildren();status.textContent='Einrichtung wird geprüft …';
      try{
        const result=await this.call('managed_scene_device_setup',{operation,...fields});
        if(!active()||id!==request)return;
        if(result.status==='provisioned'){
          status.textContent='PilotSuite-Szenenaktionsgerät vorhanden. Keine Szene wurde gestartet.';
        }else if(result.status==='not_provisioned'){
          status.textContent='Optionales Home-Assistant-Gerät für Szenenaktionen. Dabei wird nichts geschaltet.';
          button('Geräte-Einrichtung prüfen',()=>call('preview'));
        }else if(result.status==='preview'&&typeof result.proof==='string'){
          status.textContent='Nur das virtuelle Szenenaktionsgerät anlegen? Szenen, Regeln und Freigaben bleiben unverändert.';
          button('Virtuelles Gerät anlegen',()=>call('confirm',{proof:result.proof,confirmed:true})).focus();
          button('Abbrechen',()=>call('status'));
        }else{
          status.textContent=result.status==='conflict'?'Zuordnung nicht eindeutig. Kein Gerät wurde geändert.':
            'Einrichtung nicht bestätigt. Kein Auftrag wird automatisch wiederholt.';
          button('Status neu prüfen',()=>call('status'));
        }
      }catch{if(active()&&id===request){
        status.textContent='Keine Rückmeldung. Kein Auftrag wird automatisch wiederholt.';
        button('Status neu prüfen',()=>call('status'));
      }}
    };
    button('Szenenaktionsgerät prüfen',()=>call('status'));
  }

  appNativeZoneEditorAvailable(){
    return this.dataset?.pilotAppShell==='true'&&this.ha?.user?.is_admin===true&&
      this.ha?.panelContract?.mode==='native'&&this.ha?.panelContract?.nativeEntry===true;
  }
  nativeZoneEditorAvailable(){
    return !this.embedded&&(this.ha?.panelContract?.legacy===true||this.appNativeZoneEditorAvailable()||
      (this.dataset?.pilotAppShell!=='true'&&this.ha?.panels?.['pilotsuite-zone']?.title==='PilotSuite'));
  }
  showNativeZoneEditor(anchor=null){
    if(!this.nativeZoneEditorAvailable()||this.offline)return;
    const valid=typeof anchor==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor);
    this.zoneEditorAnchor=valid?anchor:null;
    this.setNativeWorkspaceView('editor',this.zoneEditorAnchor);
    const seq=++this.seq;
    this.draw('Zonen-Editor','Zuordnungen und Labels bleiben in Home Assistant. Beim Öffnen wird nichts geändert.');
    const {body}=this.workspaceSection('Geräte und Entitäten','zone-editor-devices');
    const note=document.createElement('p'),controls=document.createElement('div'),status=document.createElement('p');
    status.setAttribute('role','status');
    body.append(note,controls,status);
    const name=this.zoneMenuRows?.find(row=>row.anchor===this.zoneEditorAnchor)?.name;
    note.textContent=this.zoneEditorAnchor?
      (typeof name==='string'&&name?'Zone: '+name:'Die zuletzt geöffnete Zone ist vorausgewählt.'):'Wähle die Zone, deren Zuordnungen du prüfen möchtest.';
    const current=()=>seq===this.seq&&body.isConnected&&!this.offline&&this.nativeView==='editor';
    const action=(caption,run)=>{
      const el=document.createElement('button');el.type='button';el.textContent=caption;
      el.onclick=()=>{if(current()&&el.isConnected&&!el.disabled){el.disabled=true;void run();}};
      controls.append(el);return el;
    };
    const load=async(selected)=>{
      if(!current())return;
      const request=++this.zoneEditorRead;
      const matching=()=>current()&&request===this.zoneEditorRead;
      controls.replaceChildren();status.textContent=selected?'Zuordnungen werden gelesen …':'Zonen werden gelesen …';
      try{
        const payload=selected?{anchor:selected}:{};
        if(selected&&this.ha.user?.is_admin===true&&this.ha.panelContract?.legacy!==true)payload.include_zone_membership_review=true;
        const data=await this.call('workspace',payload);
        if(!matching())return;
        if(!selected){
          if(!Array.isArray(data?.zones))throw Error();
          status.textContent=data.zones.length?'Zone auswählen:':'Keine bestätigten Zonen verfügbar.';
          for(const row of data.zones.filter(row=>typeof row?.name==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(row.anchor??'')))
            action(row.name,()=>load(row.anchor));
          if(this.zoneEditorAnchor)action('Zur gewählten Zone',()=>load(this.zoneEditorAnchor));
          return;
        }
        if(typeof data?.zone!=='string'||!data.zone)throw Error();
        this.zoneEditorAnchor=selected;this.setNativeWorkspaceView('editor',selected);
        note.textContent='Zone: '+data.zone;status.textContent='';
        const old=this.shadowRoot.querySelector('[data-ps-section="zone-membership"]');
        old?.remove();
        action('Andere Zone auswählen',()=>{this.shadowRoot.querySelector('[data-ps-section="zone-membership"]')?.remove();return load(null);});
        const scope=data.zone_membership_review;
        const modernApp=this.appNativeZoneEditorAvailable();
        const exactReview=scope?.schema==='pilotsuite/zone-membership-review/1'&&scope.anchor===selected;
        const membership=this.ha.panelContract?.legacy===true||(modernApp&&!exactReview)?
          this.mountLegacyZoneMembership(selected,data,seq,{editor:true,scopedNative:modernApp}):
          this.mountNativeZoneMembership(selected,data,seq);
        this.shadowRoot.querySelector('[data-ps-section="native-label-administration"]')?.before(membership);
        const title=membership.querySelector('h2');
        if(title){title.tabIndex=-1;title.focus();}
      }catch{
        if(!matching())return;
        status.textContent=selected?'Diese Zuordnung ist nicht verfügbar. Es werden keine alten Ergebnisse angezeigt.':'Zonenliste nicht verfügbar.';
        action('Erneut versuchen',()=>load(selected));
        if(selected)action('Andere Zone auswählen',()=>load(null));
      }
    };
    this.zoneEditorRead=0;
    action(this.zoneEditorAnchor?'Geräte und Entitäten öffnen':'Zone auswählen',()=>load(this.zoneEditorAnchor));
    if(this.zoneEditorAnchor)action('Andere Zone auswählen',()=>load(null));
    this.mountNativeLabelAdministration({editor:true});
    const heading=this.shadowRoot.querySelector('h1');
    if(heading){heading.tabIndex=-1;heading.focus();}
  }
  async showNativeSettings(anchor=this.anchor??null,{focus=false}={}){
    this.setNativeWorkspaceView('settings',anchor);const seq=++this.seq;this.settingsAnchor=anchor;
    this.draw('Einstellungen','Vorhandene Home-Assistant-Zuordnungen werden gelesen …');
    const before=this.ownerDocument.activeElement,within=this.shadowRoot.activeElement;
    const restoreFocus=heading=>{
      if(!focus||!heading||this.ownerDocument.activeElement!==before||this.shadowRoot.activeElement!==within)return;
      heading.tabIndex=-1;heading.dataset.psLocationHeading='';
      heading.focus({preventScroll:true});heading.scrollIntoView({block:'start'});
    };
    try{
      const data=await this.call('workspace',anchor?{anchor,include_rule_parameters:true,include_zone_membership_review:true}:{});
      if(seq!==this.seq||this.offline)return;
      const button=this.draw('Einstellungen',anchor?
        'Zone: '+data.zone+' · Entitäten, Tags und vorhandene Lichtautomatik.' :
        'Zone auswählen. Ein Öffnen oder Lesen ändert nichts.');
      if(!anchor){
        this.mountNativeLabelAdministration();
        if(this.ha.user?.is_admin===true){
          const {body}=this.workspaceSection('Version und Sicherungen','native-diagnostics');
          const note=document.createElement('p'),open=document.createElement('button'),
            feedback=document.createElement('p'),result=document.createElement('div');
          note.textContent='Versionsangaben und Funktionen dieses Home Assistant. Es wird keine Sicherung erstellt oder wiederhergestellt.';
          open.type='button';open.textContent='PilotSuite-Status prüfen';feedback.setAttribute('role','status');
          const actor=this.ha.user.id,connection=this.ha.connection;
          const current=()=>seq===this.seq&&open.isConnected&&!this.offline&&this.ha.user?.is_admin===true&&
            this.ha.user.id===actor&&this.ha.connection===connection;
          const list=rows=>{
            const values=document.createElement('dl');
            for(const [label,value] of rows){
              const dt=document.createElement('dt'),dd=document.createElement('dd');
              dt.textContent=label;dd.textContent=value;values.append(dt,dd);
            }
            return values;
          };
          let pending=false;
          open.onclick=async()=>{
            if(!current()||pending)return;
            pending=true;open.setAttribute('aria-disabled','true');
            result.replaceChildren();feedback.textContent='Status wird gelesen …';
            try{
              const status=await this.call('workspace_diagnostics');if(!current())return;
              result.append(list([
                ['PilotSuite-Integration',status.integration_version??'Unbekannt'],
                ['Home Assistant Core',status.core_version??'Unbekannt'],
                ['Sicherungsfunktion von Home Assistant',status.backup===true?'Geladen':
                  status.backup===false?'Nicht erkannt':'Unbekannt'],
              ]));
              const backupNote=document.createElement('p');
              backupNote.textContent='Vorhandene Sicherungen, Umfang und Wiederherstellbarkeit wurden hier nicht geprüft.';
              result.append(backupNote);
              if(status.backup===true){
                const a=document.createElement('a');a.textContent='Sicherungen in Home Assistant öffnen';
                a.href='/config/backup/overview';result.append(a);
              }
              const details=document.createElement('details'),summary=document.createElement('summary');
              summary.textContent='Technische Details';
              details.append(summary,list([
                ['Einrichtung',status.native_entry?'Home Assistant · Integration':'Bestehende YAML-Einrichtung'],
                ['Dokumentation',status.wiki?'Verfügbar':'Nicht eingebunden'],
                ['API-Referenz',status.swagger?'Verfügbar':'Nicht eingebunden'],
                ['Licht-API',status.light_http?'Eingerichtet':'Nicht eingerichtet'],
                ['Verwaltete Szenen',status.managed_scenes?'Eingerichtet':'Optionale Szenenplattform nicht geladen'],
              ]));
              result.append(details);feedback.textContent='Status gelesen.';
            }catch{if(current())feedback.textContent='PilotSuite-Status ist nicht verfügbar.';}
            finally{if(current()){pending=false;open.removeAttribute('aria-disabled');}}
          };body.append(note,open,feedback,result);
        }
        if(data.managed_scene_device_setup===true&&this.ha.user?.is_admin===true)this.mountNativeSceneDeviceSetup(seq);
        this.workspaceZoneCards(data.zones,{onSelect:anchor=>this.showNativeSettings(anchor)});
        if(this.ha.user?.is_admin&&data.zones.length)button('Licht und Steckdosen: Freigaben prüfen',()=>this.showGrantReview(data.zones));
        if(this.ha.user?.is_admin===true&&this.ha.panels?.['pilotsuite-zone']?.title==='PilotSuite'
          &&this.ha.config?.components?.includes('hassio')){
          const {body}=this.workspaceSection('Wartung','app-maintenance');
          const note=document.createElement('p'),link=document.createElement('a');
          note.textContent='Installierte Apps und ihre Protokolle verwaltest du in Home Assistant.';
          link.href='/config/apps';link.textContent='App-Verwaltung in Home Assistant öffnen';
          link.className='ps-app-maintenance-link';body.append(note,link);
        }
        return;
      }
      this.mountZoneViewNavigation(anchor,data.zone,'Andere Zone einstellen',()=>this.showNativeSettings(null));
      this.mountNativeZoneMembership(anchor,data,seq);
      const {section,body}=this.workspaceSection('Lichtautomatik · '+data.zone,'lighting');
      const heading=section.querySelector('h2');
      if(data.presence==='unknown'){
        const note=document.createElement('p'),read=document.createElement('button');
        note.setAttribute('role','status');
        note.textContent='Anwesenheit nicht bestätigt. Die Licht-Einstellungen bleiben vorläufig gesperrt.';
        read.type='button';read.textContent='Licht-Einstellungen neu lesen';
        read.onclick=()=>{
          if(seq!==this.seq||!read.isConnected||this.offline||read.disabled)return;
          read.disabled=true;this.showNativeSettings(anchor,{focus:true});
        };
        body.append(note,read);restoreFocus(heading);return;
      }
      const seen=new Set();
      for(const [role,label] of [['dynamic','Dynamische Lichtregelung'],['mood','Stimmungslicht']]){
        const row=data.lighting_preferences?.[role];
        const text=document.createElement('p');body.append(text);
        if(!/^input_boolean\.[a-z0-9_]+$/.test(row?.entity??'')||
            !['on','off'].includes(row.state)||seen.has(row.entity)){
          text.textContent=label+': kein aktuell bestätigter Helfer.';continue;
        }
        seen.add(row.entity);
        const badge=document.createElement('span');
        badge.className='ps-rule-enabled';text.dataset.psLightPreference=role;text.setAttribute('role','status');
        text.append(label+' · ',badge);
        text.syncState=states=>{
          const sample=states?.[row.entity],attrs=sample?.attributes;
          const state=!this.offline&&!attrs?.restored&&!attrs?.assumed_state&&['on','off'].includes(sample?.state)?
            sample.state:'unknown';
          if(badge.dataset.state===state)return;
          badge.dataset.state=state;
          badge.textContent=state==='on'?'Ein':state==='off'?'Aus':'Nicht bestätigt';
        };
        text.syncState(this.ha.states);
        const matches=(data.dashboard_parameters??[]).filter(helper=>helper.entity===row.entity&&helper.editable);
        if(matches.length){
          const edit=document.createElement('button');edit.type='button';edit.textContent=label+' im Automationseditor öffnen';
          edit.onclick=()=>{if(seq===this.seq&&edit.isConnected&&!this.offline)this.showNativeRules(anchor,
            matches.length===1?{entity:row.entity,rule:matches[0].rule??null}:null);};
          body.append(edit);continue;
        }
        const detail=document.createElement('details'),summary=document.createElement('summary');
        summary.textContent=label+' öffnen';detail.append(summary);text.after(detail);
        detail.ontoggle=()=>{
          if(!detail.open){detail.querySelector('ps-zone-action')?.remove();return;}
          if(seq!==this.seq||this.offline||!detail.isConnected||detail.querySelector('ps-zone-action'))return;
          const control=document.createElement('ps-zone-action');
          control.embedded={anchor,entity:row.entity,name:row.name,inline:true};control.hass=this.ha;detail.append(control);
        };
      }
      restoreFocus(heading);
    }catch{if(seq===this.seq&&!this.offline){
      this.showZoneReadFailure('Einstellungen',anchor,()=>this.showNativeSettings(anchor,{focus:true}),
        'Andere Zone einstellen',()=>this.showNativeSettings(null));
      restoreFocus(this.shadowRoot.querySelector('h1'));
    }}
  }
  openView(id,location=null){
    if(id==='styx'){this.showNativeStyx();return;}
    if(id==='brain'){
      const anchored=/^binary_sensor\.[a-z0-9_]{1,128}$/.test(location?.anchor??'');
      if(anchored&&/^automation\.[a-z0-9_]{1,128}$/.test(location?.rule??''))
        this.showNativeBrain(location.anchor,null,{rule:location.rule});
      else if(anchored&&this.historySource(location)&&
         (location.room===null||typeof location.room==='string'&&/^[a-z0-9][a-z0-9_-]{0,95}$/.test(location.room)))
        this.showNativeBrain(location.anchor,null,{entity:location.entity,unit:location.unit,room:location.room});
      else this.showNativeBrain(anchored?location.anchor:null);
      return;
    }
    if(id==='rules'){
      const anchored=/^binary_sensor\.[a-z0-9_]{1,128}$/.test(location?.anchor??'');
      this.showNativeRules(anchored?location.anchor:this.nativeView==='rules'?this.rulesAnchor:this.anchor??null);return;
    }
    if(id==='editor'&&this.nativeZoneEditorAvailable()){
      const win=this.nativeZoneHistoryWindow(),view=this.nativeView??'zones';
      const location=this.nativeZoneHistoryState(win?.history.state);
      const selected=location?.view===view?location.anchor:this.anchor;
      this.showNativeZoneEditor(selected??this.zoneEditorAnchor);
      return;
    }
    if(id==='settings'){this.showNativeSettings(this.nativeView==='settings'?this.settingsAnchor:this.anchor??null);return;}
    if(id==='zones'&&location&&
       (location.anchor===null||typeof location.anchor==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(location.anchor))){
      this.anchor=location.anchor;
      this.room=this.anchor&&typeof location.room==='string'&&/^[a-z0-9][a-z0-9_-]{0,95}$/.test(location.room)?location.room:null;
    }
    this.showWorkspace({focus:id==='zones'&&!!location});
  }
  mountNativeEditorHabitusDraft(anchor,data,seq,{focus=false}={}){
    const actor=this.ha.user?.id,connection=this.ha.connection;
    if(this.ha.user?.is_admin!==true||(!data?.habitus_preview&&!focus))return;
    const {section,body}=this.workspaceSection('Habitus-Entwurf prüfen','editor-habitus-draft');
    const status=document.createElement('p'),open=document.createElement('button');
    open.type='button';open.textContent='Geprüften Vorschlag öffnen';open.hidden=true;
    status.setAttribute('role','status');status.textContent='Vorschlag für diese Zone wird geprüft …';
    body.append(status,open);
    const current=()=>seq===this.seq&&section.isConnected&&!this.offline&&this.rulesAnchor===anchor&&
      !!actor&&actor===this.ha.user?.id&&this.ha.user?.is_admin===true&&this.ha.connection===connection;
    void (async()=>{
      try{
        const ui=await import('./habitus-native-preview-v1.js');
        if(!current())return;
        const draft=ui.scopedHabitusDraft(data.habitus_preview,{
          anchor,actor,members:data.members,sensors:data.sensors?.items
        });
        if(!draft){
          const availability=data?.habitus_availability;
          const noCoverage=availability?.schema==='pilotsuite/habitus-availability/1'&&
            availability.anchor===anchor&&availability.actor===actor&&availability.status==='coverage_unavailable';
          status.textContent=noCoverage
            ?'Kein bestätigter historischer Entwurf für diese Zone. Eine durchgängige Auswertung von Ankünften mit und ohne anschließendes Schalten ist noch nicht verfügbar.'
            :'Kein bestätigter Entwurf für diese Zone. Bewegungswege allein sind kein Automationsvorschlag.';
          return;
        }
        status.textContent='Für diese Zone liegt ein geprüfter Entwurf vor. Öffnen speichert oder aktiviert nichts.';
        open.hidden=false;
        const card=ui.mountHabitusNativePreview(body,{
          getCurrentZone:()=>current()?anchor:null,
          labelFor:id=>this.ha.states?.[id]?.attributes?.friendly_name||id,
          readPreview:async ({zone,suggestion})=>current()&&zone===anchor&&suggestion===draft.revision?draft.preview:null,
          recheckDraft:async ({zone,suggestion})=>{
            if(!current()||zone!==anchor||suggestion!==draft.revision)return null;
            const latest=await this.call('workspace',{anchor});
            if(!current())return null;
            const check=ui.scopedHabitusDraft(latest.habitus_preview,{
              anchor,actor,members:latest.members,sensors:latest.sensors?.items
            });
            return check?.revision===suggestion?check.preview:null;
          },
        });
        open.onclick=async()=>{
          if(!current()||open.disabled)return;
          open.disabled=true;
          try{await card.show(anchor,draft.revision);}finally{if(current())open.disabled=false;}
        };
      }catch{if(current())status.textContent='Die Vorschau konnte nicht geladen werden. Nichts wurde geändert.';}
    })();
  }
  mountLegacyReturnGapComparison(group,{anchor,rule,helper,isCurrent}={}){
    const ha=this.ha;
    if(ha?.panelContract?.legacy!==true||typeof ha.beginLegacyReturnGapObservation!=='function')return null;
    const doc=this.ownerDocument;
    const create=(tag,text='')=>{const el=doc.createElement(tag);el.textContent=text;return el;};
    const panel=create('section');panel.setAttribute('aria-label','Rückkehrsignale zum Basiswert');
    const heading=create('h3','Rückkehrsignale zum Basiswert');
    const note=create('p','Vergleicht nur vollständig beobachtete Aus→Ein-Abstände des Präsenzsignals mit dem aktuellen Basiswert ±1 und ±2 Minuten. Keine Aussage über Timerende, Lichtwirkung, Qualität oder Übernahme. Nach einer Änderung des Reglers bitte neu beobachten.');
    const duration=create('select'),label=create('label','Beobachtungsdauer ');
    for(const n of [5,15,30])duration.add(new Option(n+' Minuten',String(n)));label.append(duration);
    const start=create('button','Rückkehrsignale beobachten'),stop=create('button','Beobachtung abbrechen');
    start.type=stop.type='button';stop.hidden=true;
    const status=create('p'),variants=create('ul');status.setAttribute('role','status');
    panel.append(heading,note,label,start,stop,status,variants);group.append(panel);
    let running=null,disposed=false;
    let clearHistory=()=>{};
    const current=()=>!disposed&&isCurrent()&&!doc.hidden&&panel.isConnected&&this.ha===ha;
    const render=(result,message=status,list=variants,recorded=false)=>{
      if(!Number.isSafeInteger(result?.observed)||result.observed<0||!Array.isArray(result.variants)||
         result.variants.length!==5||result.variants.some((row,i)=>row?.offset!==i-2||!Number.isSafeInteger(row?.minutes)||
          typeof row?.eligible!=='boolean'||(row?.covered!==null&&
           (!Number.isSafeInteger(row?.covered)||row.covered<0||row.covered>result.observed))))return false;
      message.textContent=recorded?
        (result.observed?'Geschlossene aufgezeichnete Intervalle: '+result.observed+'.':'Keine auswertbaren aufgezeichneten Intervalle.')+
          (result.gaps?' Erkannte Unterbrechungen wurden ausgeschlossen.':''):
        result.observed?'Vollständig beobachtete Rückkehrsignale: '+result.observed+'.':'Keine vollständigen Rückkehrsignale im gewählten Zeitraum beobachtet.';
      const baseline=result.variants[2];
      list.replaceChildren(...result.variants.map(row=>{
        const label=row.offset===0?(recorded?'Aktueller Basiswert':'Basiswert bei Beobachtung'):(row.offset>0?'+':'−')+Math.abs(row.offset)+' Min.';
        const measurement=!row.eligible?'Nicht im gültigen Helferraster':row.covered===null?'Keine auswertbaren Beispiele':row.covered+' von '+result.observed+' innerhalb';
        const item=create('li');
        const text=create('span',label+' · '+row.minutes+' Min. · '+measurement);
        text.dataset.psGapMeasurement='';item.append(text);
        if(row.offset!==0&&row.eligible&&baseline.eligible&&result.observed>0&&
           Number.isSafeInteger(row.covered)&&Number.isSafeInteger(baseline.covered)){
          const difference=row.covered-baseline.covered;
          const magnitude=Math.abs(difference);
          const change=create('small',difference===0?'Gleich viele wie beim Basiswert':
            magnitude+(magnitude===1?' beobachteter Abstand ':' beobachtete Abstände ')+
            (difference>0?'mehr':'weniger')+' innerhalb der Schwelle als beim Basiswert');
          change.dataset.psGapDelta='';item.append(' · ',change);
        }
        return item;
      }));
      return true;
    };
    const cleanup=run=>{
      if(running!==run)return;
      running=null;clearTimeout(run.timer);run.handle?.cancel();
      stop.hidden=true;start.disabled=duration.disabled=false;
    };
    const dispose=()=>{
      if(disposed)return;disposed=true;
      if(running)cleanup(running);
      doc.removeEventListener('visibilitychange',hidden);observer.disconnect();panel.remove();
    };
    const hidden=()=>{
      if(!current()&&running){cleanup(running);status.textContent='Beobachtung verworfen.';}
      if(doc.hidden){variants.replaceChildren();clearHistory();}
    };
    const observer=new MutationObserver(()=>{if(!panel.isConnected)dispose();});
    observer.observe(this.shadowRoot,{subtree:true,childList:true});
    doc.addEventListener('visibilitychange',hidden);
    stop.onclick=()=>{if(running){cleanup(running);status.textContent='Beobachtung abgebrochen.';}};
    start.onclick=async()=>{
      if(!current()||running)return;
      const minutes=Number(duration.value);
      if(![5,15,30].includes(minutes))return;
      const run={};running=run;start.disabled=duration.disabled=true;stop.hidden=false;variants.replaceChildren();
      status.textContent='Originalregler und Präsenzsignal werden geprüft …';
      const valid=()=>running===run&&current();
      try{
        const handle=await ha.beginLegacyReturnGapObservation({anchor,rule,helper,durationMs:minutes*60000,isCurrent:valid});
        if(!valid()){handle?.cancel();if(running===run)cleanup(run);return;}
        if(!handle){cleanup(run);status.textContent='Keine eindeutig bestätigte Beobachtung verfügbar.';return;}
        run.handle=handle;status.textContent='Rückkehrsignale werden '+minutes+' Minuten beobachtet.';
        run.timer=setTimeout(async()=>{
          if(!valid()){cleanup(run);return;}
          try{
            const result=await handle.finish();
            if(valid()&&!render(result))status.textContent='Beobachtung unvollständig oder Zuordnung geändert.';
          }finally{cleanup(run);}
        },minutes*60000);
      }catch{if(valid()){cleanup(run);status.textContent='Keine eindeutig bestätigte Beobachtung verfügbar.';}}
    };

    if(typeof ha.readLegacyReturnGapHistory==='function'){
      const archive=create('section');archive.setAttribute('aria-label','Aufgezeichnete Rückkehrsignale');
      const read=create('button','Letzte 2 Stunden vergleichen');read.type='button';
      const message=create('p'),list=create('ul');message.setAttribute('role','status');
      archive.dataset.psLegacyGapHistory='';
      archive.append(create('h4','Aufgezeichnete Rückkehrsignale'),create('p',
        'Vergleicht geschlossene Aus→Ein-Abstände im Präsenzverlauf mit dem heutigen Basiswert ±1 und ±2 Minuten. Keine Aussage über die damalige Einstellung, unaufgezeichnete Unterbrechungen, Timerende oder Lichtwirkung.'),read,message,list);
      panel.append(archive);
      let request=0,basis=null;
      clearHistory=()=>{
        request++;basis=null;read.disabled=false;message.textContent='';list.replaceChildren();
      };
      archive.syncGapHistory=states=>{
        if(basis!==null&&(!current()||states?.[helper]!==basis))clearHistory();
      };
      read.onclick=async()=>{
        if(!current()||read.disabled)return;
        clearHistory();const run=request;
        basis=ha.states?.[helper]??null;
        const valid=()=>current()&&request===run&&basis!==null&&ha.states?.[helper]===basis;
        if(!valid()){message.textContent='Aktueller Basiswert nicht bestätigt.';return;}
        read.disabled=true;message.textContent='Aktueller Regler und Präsenzverlauf werden geprüft …';
        try{
          const result=await ha.readLegacyReturnGapHistory({anchor,rule,helper,isCurrent:valid});
          if(!valid())return;
          if(!render(result,message,list,true))message.textContent='Kein belastbarer Vergleich für diesen Regler verfügbar.';
        }catch{if(valid())message.textContent='Kein belastbarer Vergleich für diesen Regler verfügbar.';}
        finally{if(request===run)read.disabled=false;}
      };
    }
    return {dispose};
  }

  async showNativeRules(anchor=null,requestedHelper=null,returnRule=null,{habitusReview=false}={}){
    const actor=this.ha.user?.id,connection=this.ha.connection;
    this.setNativeWorkspaceView('rules',anchor);const seq=++this.seq;this.rulesAnchor=anchor;
    const title='Automationen und Szenen';
    this.draw(title,'Vorhandene Zuordnungen werden gelesen …');
    const loadingFocus=returnRule?this.ownerDocument.activeElement:null;
    try{
      const [data,topology]=await Promise.all([
        this.call('workspace',anchor?{anchor,include_rule_parameters:true,
          ...(habitusReview&&this.ha.user?.is_admin===true?{include_habitus_availability:true}:{})}:{}),
        anchor&&this.ha.user?.is_admin
          ?this.call('brain_topology',{anchor}).then(result=>Array.isArray(result?.rules)
            ?{kind:'available',rules:result.rules}:{kind:'unavailable',rules:[]}).catch(()=>({kind:'unavailable',rules:[]}))
          :{kind:'restricted',rules:[]},
      ]);
      if(seq!==this.seq||this.offline)return;
      if(this.dataset.pilotAppShell==='true'&&(!anchor||typeof data.zone==='string'&&data.zone.trim())){
        this.dispatchEvent(new CustomEvent('ps-native-rules-location',{detail:{anchor}}));
      }
      const button=this.draw(title,anchor?data.zone:'Wähle die Habitus-Zone.');
      if(!anchor){
        this.workspaceZoneCards(data.zones,{onSelect:anchor=>this.showNativeRules(anchor)});
        return;
      }
      const leaveEditor=this.mountZoneViewNavigation(anchor,data.zone,'Andere Zone wählen',()=>this.showNativeRules(),{protectYaml:true});
      if(habitusReview){
        const back=document.createElement('button');back.type='button';back.textContent='Zurück zur Wegkarte';
        back.onclick=()=>{
          if(seq!==this.seq||!back.isConnected||this.offline||this.rulesAnchor!==anchor||
             actor!==this.ha.user?.id||connection!==this.ha.connection)return;
          leaveEditor(back,()=>this.showNativeBrain(null,null,null,{routeSelection:anchor}));
        };
        this.shadowRoot.append(back);
      }
      this.mountNativeEditorHabitusDraft(anchor,data,seq,{focus:habitusReview});
      if(habitusReview)this.mountManualLightObservation(anchor,data,seq,{editor:true});
      const mountHeading=(tag,text,parent=this.shadowRoot)=>{
        const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;
      };
      const editorNotice=(kind,title,message,retry=null)=>{
        const notice=mountHeading('div','');
        notice.className='ps-editor-notice';notice.dataset.notice=kind;
        mountHeading('strong',title,notice);mountHeading('p',message,notice);
        if(retry){
          const again=mountHeading('button','Regelstruktur erneut laden',notice);again.type='button';
          again.onclick=()=>{if(seq===this.seq&&again.isConnected&&!this.offline)retry();};
        }
      };
      const sceneTitle=mountHeading('h2','Szenen');
      const sceneIds=new Set(),sceneGroups=new Map();
      const rooms=Array.isArray(data.subrooms)?data.subrooms:[];
      for(const row of data.scenes??[]){
        if(sceneIds.has(row.entity))continue;
        sceneIds.add(row.entity);
        const matches=row.from_dashboard===true?rooms.filter(room=>room.path===row.view):[];
        const room=matches.length===1?matches[0]:null;
        const key=room?.path??null;
        if(!sceneGroups.has(key))sceneGroups.set(key,[]);
        sceneGroups.get(key).push(row);
      }
      const showSceneGroup=(key,label)=>{
        const rows=sceneGroups.get(key);
        if(!rows?.length)return;
        const group=mountHeading('section','');group.className='ps-editor-scene-group';
        group.setAttribute('aria-label',label);
        const grid=mountHeading('div','',group);grid.className='device-grid';
        const heading=mountHeading('p',label,group);heading.className='ps-editor-scene-scope';
        group.insertBefore(heading,grid);
        for(const row of rows)this.mountScene(anchor,row,seq,grid);
      };
      showSceneGroup(null,rooms.length?'Weitere Szenen der Zone':'Szenen dieser Zone');
      for(const room of rooms)showSceneGroup(room.path,'Teilraum: '+room.name);
      if(!sceneIds.size)editorNotice('empty','Keine bestätigten Szenen','Keine bestätigte Szene für diese Zone.');
      if(data.managed_scene_catalog===true&&this.ha.user?.is_admin){
        const owner=this.ha.user.id,connection=this.connection,slot=mountHeading('div','');
        void Promise.all([this.call('managed_scene_catalog',{anchor}),
          import('/pilotsuite-single-action/managed_scene_catalog.js')]).then(([payload,module])=>{
          if(seq!==this.seq||!slot.isConnected||this.offline||this.connection!==connection||
             this.ha.user?.id!==owner||this.ha.user?.is_admin!==true)return;
          module.mountManagedSceneCatalog(slot,{payload,anchor,actor:owner,existingEntities:[...sceneIds]});
          if(data.managed_scene_device_grants===true&&topology.kind==='available'){
            void import('/pilotsuite-single-action/managed-scene-grant-v1.js').then(grant=>{
              const isCurrent=()=>seq===this.seq&&slot.isConnected&&!this.offline&&this.connection===connection&&
                this.ha.user?.id===owner&&this.ha.user?.is_admin===true&&this.rulesAnchor===anchor;
              if(!isCurrent())return;
              grant.mountManagedSceneGrant(slot,{catalog:payload,anchor,actor:owner,rules:topology.rules,isCurrent,
                deviceId:data.managed_scene_device_id,
                request:params=>this.call('managed_scene_device_grant',params)});
            }).catch(()=>{});
          }
        }).catch(()=>{});
      }
      const rulesTitle=mountHeading('h2','Automationseditor · '+data.zone);
      if(sceneIds.size&&(topology.rules.length||data.rule_parameters?.length||
          data.dashboard_parameters?.some(row=>row.editable))){
        const jump=document.createElement('nav'),list=document.createElement('ul');
        jump.className='ps-zone-jumps ps-editor-jumps';jump.setAttribute('aria-label','In dieser Ansicht springen');
        jump.append(list);sceneTitle.before(jump);
        for(const [label,target] of [['Zu den Szenen',sceneTitle],['Zu den Regeln',rulesTitle]]){
          const item=document.createElement('li'),choose=document.createElement('button');
          choose.type='button';choose.textContent=label;item.append(choose);list.append(item);
          choose.onclick=()=>{
            if(seq!==this.seq||this.offline||!target.isConnected)return;
            target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'start',inline:'nearest'});
          };
        }
      }
      mountHeading('p','Blockansicht: Ablauf ansehen und vorhandene Helfer bearbeiten. Regelstruktur im YAML-Modus ändern.');
      if(topology.kind==='unavailable'){
        editorNotice('unavailable','Abruf fehlgeschlagen','Regelstruktur derzeit nicht verfügbar. Szenen und vorhandene Helfer bleiben separat sichtbar.',()=>this.showNativeRules(anchor,requestedHelper,returnRule));
      }else if(topology.kind==='restricted'){
        editorNotice('restricted','Admin-Rechte erforderlich','Regelstruktur und YAML sind nur für Administrierende verfügbar.');
      }else if(!topology.rules.length){
        editorNotice('empty','Keine bestätigten Automationen','Keine Automationen für die Blockansicht dieser Zone bestätigt.');
      }
      const searchSlot=document.createElement('div');this.shadowRoot.append(searchSlot);
      const rules=new Map(),searchTerms=new Map();
      const remember=(id,...parts)=>{
        const terms=searchTerms.get(id)||[];
        searchTerms.set(id,terms.concat(parts));
      };
      const names={state:'Zustand',numeric_state:'Grenzwert',time:'Uhrzeit',time_pattern:'Zeitintervall',sun:'Sonnenstand',
        event:'Ereignis',device:'Geräteauslöser',template:'Vorlage',webhook:'Webhook',calendar:'Kalender',
        tag:'Tag',zone:'Zone',homeassistant:'Home Assistant'};
      const entityName=id=>this.ha.states?.[id]?.attributes?.friendly_name||id.split('.').at(-1).replaceAll('_',' ');
      const ruleNode=(id,name)=>{
        if(rules.has(id))return rules.get(id);
        const box=document.createElement('section');box.className='zone-rule-card';this.shadowRoot.append(box);
        const headline=mountHeading('div','',box);headline.className='ps-rule-head';
        mountHeading('h3',name,headline);rules.set(id,box);remember(id,name,id);return box;
      };
      for(const rule of topology.rules??[]){
        const node=ruleNode(rule.entity,rule.name);
        if(/^automation\.[a-z0-9_]+$/.test(rule.entity)){
          const badge=mountHeading('span','',node.firstElementChild);
          badge.className='ps-rule-enabled';badge.dataset.psRuleEnabled='';
          badge.title='Aktivierung in Home Assistant, keine Aussage über einen Regellauf.';
          badge.syncState=states=>{
            const sample=states?.[rule.entity],attrs=sample?.attributes;
            const trusted=!this.offline&&!attrs?.restored&&!attrs?.assumed_state;
            const state=trusted&&(sample?.state==='on'||sample?.state==='off')?sample.state:'unknown';
            if(state===badge.dataset.state)return;
            badge.dataset.state=state;
            badge.textContent=state==='on'?'In HA eingeschaltet':state==='off'?'In HA ausgeschaltet':'HA-Status unbekannt';
          };
          badge.syncState(this.ha.states);
        }
        const chain=document.createElement('ol');chain.className='zone-rule-chain';chain.setAttribute('aria-label','Ablauf: '+rule.name);
        const block=(label,items,kind)=>{
          const item=document.createElement('li');item.className='zone-chain-'+kind;chain.append(item);
          mountHeading('strong',label,item);
          const content=document.createElement('ul');item.append(content);
          for(const text of items)mountHeading('li',text,content);
        };
        const sources=(rule.sources??[]).map(row=>(names[row.kind]||'Anderer Auslöser')+
          (row.entity?' · '+entityName(row.entity):''));
        block('Auslöser',sources.length?sources:['Nicht aufgelöst'],'input');
        block('Regel',[rule.name+
          (rule.steps?.length?' · '+rule.steps.length+' konfigurierte Schritte':'')],'rule');
        const targets=(rule.targets??[]).map(entityName);
        remember(rule.entity,...sources,...targets);
        block('Direkte Ziele',targets.length?targets:['Keine konkreten Ziele belegt'],'output');
        if(rule.incomplete)mountHeading('p','Weitere Verbindungen sind nicht vollständig aufgelöst.',node);
        node.append(chain);
        if(/^automation\.[a-z0-9_]{1,128}$/.test(rule.entity)){
          const jump=mountHeading('button','Regel im Brain ansehen',node);jump.type='button';jump.className='zone-rule-brain-link';
          jump.onclick=()=>leaveEditor(jump,()=>this.showNativeBrain(anchor,null,{rule:rule.entity}));
        }
        const id=rule.editor_id,ha=this.ha;
        if(typeof ha.openModernRuleEditor==='function'&&ha.user?.is_admin===true&&ha.panelContract?.legacy!==true&&
           /^automation[.][a-z0-9_]{1,128}$/.test(rule.entity)&&typeof id==='string'&&
           /^[A-Za-z0-9_-]{1,128}$/.test(id)&&id.toLowerCase()!=='new'&&ha.states?.[rule.entity]?.attributes?.id===id){
          const original=mountHeading('button','Original im HA-Automationseditor öffnen',node);
          original.type='button';original.className='zone-rule-brain-link';
          const status=mountHeading('p','',node);status.hidden=true;status.setAttribute('role','status');
          const current=()=>seq===this.seq&&this.rulesAnchor===anchor&&!this.offline&&original.isConnected&&
            this.ha===ha&&this.ha.user?.id===actor&&this.ha.connection===connection;
          original.onclick=async()=>{
            if(!current()||original.disabled)return;
            original.disabled=true;status.hidden=false;status.textContent='Originalregel wird geprüft …';
            try{
              const opened=await ha.openModernRuleEditor({anchor,entity:rule.entity,id,isCurrent:current});
              if(current())status.textContent=opened==='opened'?'HA-Automationseditor in einem neuen Tab geöffnet.':opened==='blocked'?
                'Der Browser hat den neuen Tab blockiert.':'Diese Originalregel ist nicht mehr eindeutig bestätigt.';
            }catch{if(current())status.textContent='Diese Originalregel ist nicht mehr eindeutig bestätigt.';}
            finally{if(current()){original.disabled=false;original.focus({preventScroll:true});}}
          };
        }
        this.mountNativeYamlLink(anchor,rule,node,seq);
      }
      if(data.afterrun_cap_locations===true&&this.ha.panelContract?.legacy!==true&&this.ha.user?.is_admin===true&&topology.kind==='available'){
        const current=()=>seq===this.seq&&this.rulesAnchor===anchor&&!this.offline&&this.ha.user?.id===actor&&
          this.ha.connection===connection&&this.ha.user?.is_admin===true;
        void Promise.all([this.call('afterrun_cap_locations',{anchor}),import('./afterrun-review-v1.js')])
          .then(([payload,module])=>{
            if(!current()||payload?.anchor!==anchor||!Array.isArray(payload.locations)||payload.locations.length>12)return;
            const mounted=new Set();
            for(const scope of payload.locations){
              if(scope?.anchor!==anchor||!rules.has(scope.rule)||mounted.has(scope.rule)||
                scope.path!=='action/0/choose/6/sequence/0'||!/^input_number\.[a-z0-9_]{1,128}$/.test(scope.helper)||
                !Number.isInteger(scope.maximum)||scope.maximum<1||scope.maximum>120||
                payload.locations.filter(row=>row?.rule===scope.rule).length!==1)continue;
              mounted.add(scope.rule);
              const minuteValue=states=>{
                const state=states?.[scope.helper],attr=state?.attributes;
                if(state?.entity_id!==scope.helper||attr?.unit_of_measurement!=='min'||attr.restored||attr.assumed_state||
                   typeof state.state!=='string'||!/^\d+(?:[.]0+)?$/.test(state.state))return null;
                const value=Number(state.state),{min,max,step}=attr;
                return [value,min,max,step].every(Number.isSafeInteger)&&step===1&&min>=1&&max<=120&&min<max&&
                  min<=value&&value<=max&&value>=1&&value<=120&&(value-min)%step===0?value:null;
              };
              const initial=minuteValue(this.ha.states);
              const slot=mountHeading('div','',rules.get(scope.rule));
              slot.dataset.psNearbyCap='';
              const panel=module.mountProgressiveCapComparison(slot,{
                anchor,rule:scope.rule,helper:scope.helper,path:scope.path,
                currentMinutes:initial===scope.maximum?initial:null,
                currentRange:this.ha.states?.[scope.helper]?.attributes,
                isCurrent:()=>current()&&slot.isConnected,
                readComparison:req=>current()&&minuteValue(this.ha.states)!==null?this.call('afterrun_cap_comparison',req):null,
                openOriginal:(entity,origin)=>{
                  const value=minuteValue(this.ha.states),sample=this.ha.states?.[entity];
                  const stillCurrent=()=>current()&&origin.isConnected&&entity===scope.helper&&
                    value!==null&&this.ha.states?.[entity]===sample;
                  if(!stillCurrent())return 'unavailable';
                  if(typeof this.ha.openModernCapOriginal!=='function'){
                    return this.openNativeEntity(entity,origin)?'native':'unavailable';
                  }
                  return this.ha.openModernCapOriginal({entity,isCurrent:stillCurrent,verify:async()=>{
                    const fresh=await this.call('afterrun_cap_locations',{anchor});
                    if(!stillCurrent()||fresh?.anchor!==anchor||!Array.isArray(fresh.locations)||fresh.locations.length>12)return false;
                    const exact=fresh.locations.filter(row=>row?.rule===scope.rule);
                    return exact.length===1&&exact[0].anchor===anchor&&exact[0].helper===entity&&
                      exact[0].path===scope.path&&exact[0].maximum===value;
                  }});
                },
              });
              if(panel)slot.syncCap=states=>{
                if(!current())return;
                panel.updateCurrentMinutes(minuteValue(states),states?.[scope.helper]?.attributes);
              };
            }
          }).catch(()=>{});
      }
      const requestedControls=[];
      const legacyRows=requestedHelper?.legacy===true?
        (data.rule_parameters??[]).filter(row=>row.rule===requestedHelper.rule):[];
      const legacyBound=legacyRows.length===1&&legacyRows[0].kind==null&&legacyRows[0].step_paths==null&&
        legacyRows[0].entity===requestedHelper?.entity&&rules.has(requestedHelper?.rule)&&
        this.ha.states?.[requestedHelper.entity]?.attributes?.unit_of_measurement==='min';
      for(const row of data.rule_parameters??[]){
        const node=ruleNode(row.rule,row.rule_name),group=document.createElement('details');
        mountHeading('summary',row.name,group);node.append(group);
        remember(row.rule,row.name,row.entity);
        if(requestedHelper?.source==='brain'&&requestedHelper.entity===row.entity&&requestedHelper.rule===row.rule&&
            ((row.kind==='afterrun_minutes'&&row.step_paths?.includes(requestedHelper.path))||
             (legacyBound&&row===legacyRows[0])))requestedControls.push(group);
        let comparison=null,mountGeneration=0;
        group.ontoggle=()=>{
          const generation=++mountGeneration;
          if(!group.open){
            comparison?.dispose();comparison=null;group.querySelector('ps-zone-action')?.remove();return;
          }
          if(!group.isConnected||this.offline||group.querySelector('ps-zone-action'))return;
          const control=document.createElement('ps-zone-action');
          control.embedded={anchor,entity:row.entity};control.hass=this.ha;group.append(control);
          const actor=this.ha.user?.id,connection=this.ha.connection;
          const supported=['action/0/choose/0/sequence/0','action/1/then/0'];
          const path=requestedHelper?.entity===row.entity&&requestedHelper?.rule===row.rule&&
            row.step_paths?.includes(requestedHelper.path)&&supported.includes(requestedHelper.path)?requestedHelper.path:
            supported.find(id=>row.step_paths?.includes(id));
          const active=()=>generation===mountGeneration&&group.open&&group.isConnected&&seq===this.seq&&
            !this.offline&&this.ha.user?.id===actor&&this.ha.connection===connection&&this.ha.user?.is_admin===true;
          if(this.ha.panelContract?.legacy===true&&row.kind==null&&row.step_paths==null&&
             typeof actor==='string'&&this.ha.user?.is_admin===true&&/^automation[.][a-z0-9_]{1,128}$/.test(row.rule)&&
             /^input_number[.][a-z0-9_]{1,128}$/.test(row.entity)&&
             this.ha.states?.[row.entity]?.attributes?.unit_of_measurement==='min'){
            comparison=this.mountLegacyReturnGapComparison(group,{anchor,rule:row.rule,helper:row.entity,isCurrent:active});return;
          }
          if(row.kind!=='afterrun_minutes'||!path||!actor||this.ha.user?.is_admin!==true||
             !Number.isInteger(row.minutes)||row.minutes<5||row.minutes>30)return;
          void (async()=>{
            try{
              const ui=await import('./afterrun-review-v1.js');
              if(!active())return;
              const preview=ui.mountAfterrunEditorComparison(group,{anchor,rule:row.rule,helper:row.entity,path,
                minutes:row.minutes,scope:()=>data.rule_parameters,isCurrent:active,
                readReview:req=>active()?this.call('afterrun_review',req):null,
              });
              let trial,guardReview;
              comparison={dispose(){preview.dispose();trial?.dispose();guardReview?.dispose();}};
              trial=ui.mountAfterrunTrial(group,{anchor,rule:row.rule,helper:row.entity,path,
                minutes:row.minutes,isCurrent:active,
                readTrial:req=>active()?this.call('afterrun_trial',req):null,
              });
              const guards=await import('./afterrun-guard-review-v1.js');
              if(active())guardReview=guards.mountAfterrunGuardReview(group,{anchor,rule:row.rule,helper:row.entity,path,
                isCurrent:active,labelFor:entity=>this.ha.states?.[entity]?.attributes?.friendly_name,
                request:req=>active()?this.call('afterrun_guard_review',req):null,
              });
            }catch{/* Original editor remains available. */}
          })();
        };
      }
      if(!(data.rule_parameters?.length||data.dashboard_parameters?.some(row=>row.rule)))
        mountHeading('p','Keine bestehenden Grenzwert-Helfer sind einer Automation eindeutig zugeordnet.');
      const unconfirmed=[];
      for(const row of data.dashboard_parameters??[]){
        if(row.editable){
          const detail=this.mountDashboardThreshold(anchor,row,row.rule?ruleNode(row.rule,row.rule_name):
            ruleNode('existing-unmapped','Weitere vorhandene Helfer'),seq);
          if(row.rule)remember(row.rule,row.name,row.entity);
          if(requestedHelper?.source!=='brain'&&requestedHelper?.entity===row.entity&&requestedHelper.rule===(row.rule??null))
            requestedControls.push(detail);
        }else unconfirmed.push(row);
      }
      const searchable=[...rules].filter(([id])=>id!=='existing-unmapped');
      if(searchable.length>4){
        searchSlot.className='zone-rule-search';
        const label=document.createElement('label'),input=document.createElement('input'),status=document.createElement('p'),
          actions=document.createElement('div'),clear=document.createElement('button');
        label.textContent='Automationen dieser Zone filtern';
        input.type='search';input.autocomplete='off';input.maxLength=96;input.placeholder='Name, Auslöser, Ziel oder Helfer';
        const queryMemory=this.ruleFilterQueries??=new Map();
        input.value=queryMemory.get(anchor)??'';
        let linkedRule=topology.rules.some(row=>row.entity===returnRule)?returnRule:requestedHelper?.rule??null;
        clear.type='button';clear.textContent='Automationsfilter zurücksetzen';
        actions.className='ps-rule-search-actions';actions.append(status,clear);
        label.append(input);searchSlot.append(label,actions);
        status.setAttribute('role','status');
        const normalized=text=>this.workspaceSearchKey(text);
        const haystacks=new Map(searchable.map(([id])=>[id,normalized(searchTerms.get(id).join(' '))]));
        const draftBadges=new Map();
        const render=()=>{
          const terms=normalized(input.value).trim().split(/\s+/).filter(Boolean);
          let found=0,drafts=0,linkedOutsideFilter=false;
          for(const [id,card] of searchable){
            const matches=terms.every(term=>haystacks.get(id).includes(term));
            const keepDraft=!matches&&card.hasAttribute('data-rule-draft');
            const keepLink=!matches&&id===linkedRule;
            linkedOutsideFilter||=keepLink;
            const hide=!matches&&!keepDraft&&!keepLink;
            if(hide&&card.contains(this.shadowRoot.activeElement))input.focus({preventScroll:true});
            if(card.hidden!==hide)card.hidden=hide;
            if(matches)found++;
            if(keepDraft){
              drafts++;
              if(!draftBadges.has(id)){
                const badge=document.createElement('p');badge.className='ps-rule-filter-draft';
                badge.textContent='Ungespeicherter Entwurf · außerhalb des Filters';
                card.querySelector('h3')?.after(badge);draftBadges.set(id,badge);
              }
            }else if(draftBadges.has(id)){
              draftBadges.get(id).remove();draftBadges.delete(id);
            }
          }
          const detail=found?found+' von '+searchable.length+' Automationen passen.':'Keine passende Automation.';
          const kept=drafts===1?' Ein ungespeicherter Entwurf bleibt sichtbar.':
            drafts?' '+drafts+' ungespeicherte Entwürfe bleiben sichtbar.':'';
          const linked=linkedOutsideFilter?' Die verlinkte Automation bleibt sichtbar.':'';
          const message=detail+kept+linked+(terms.length&&sceneIds.size?' Szenen werden nicht gefiltert.':'');
          if(status.textContent!==message)status.textContent=message;
          clear.hidden=!input.value;
        };
        for(const [,card] of searchable)card.refreshRuleFilter=render;
        const update=()=>{
          linkedRule=null;queryMemory.delete(anchor);
          if(input.value.trim()){
            queryMemory.set(anchor,input.value.slice(0,96));
            if(queryMemory.size>64)queryMemory.delete(queryMemory.keys().next().value);
          }
          render();
        };
        input.addEventListener('input',update);
        clear.onclick=()=>{input.value='';update();input.focus();};
        render();
      }
      if(requestedHelper){
        const fromBrain=requestedHelper.source==='brain';
        const backToSettings=mountHeading('button',fromBrain?'Zurück zur Regel im Brain':'Zurück zu den Zoneneinstellungen');
        backToSettings.type='button';
        backToSettings.onclick=()=>leaveEditor(backToSettings,()=>fromBrain?
          this.showNativeBrain(anchor,null,{rule:requestedHelper.rule,returnContext:{
            path:requestedHelper.path,helper:requestedHelper.entity,camera:requestedHelper.camera,legacy:requestedHelper.legacy
          }}):this.showNativeSettings(anchor));
        if(requestedControls.length===1){
          const detail=requestedControls[0],summary=detail.querySelector('summary');
          if(!requestedHelper.legacy)detail.open=true;summary.focus({preventScroll:true});summary.scrollIntoView({block:'center'});
        }else mountHeading('p','Die Zuordnung des gewählten Helfers ist nicht mehr eindeutig bestätigt.');
      }
      if(unconfirmed.length){
        const pane=document.createElement('details');this.shadowRoot.append(pane);
        mountHeading('summary','Vorhandene Einstellungen aus dem Habitus-Dashboard',pane);
        mountHeading('p','Nur lesbar: Die zugehörige Automation oder Schreibberechtigung ist nicht eindeutig bestätigt.',pane);
        const dl=document.createElement('dl');pane.append(dl);
        for(const row of unconfirmed){
          mountHeading('dt',row.name,dl);
          mountHeading('dd',row.value==='on'?'Ein':row.value==='off'?'Aus':
            new Intl.NumberFormat('de-DE',{maximumFractionDigits:3}).format(row.value)+(row.unit?' '+row.unit:''),dl);
        }
      }
      if(returnRule){
        const confirmed=topology.rules.some(row=>row.entity===returnRule);
        const heading=confirmed?rules.get(returnRule)?.querySelector('h3'):null;
        if(!heading&&topology.kind==='available')
          mountHeading('p','Die im Brain gewählte Regel ist hier nicht mehr bestätigt.');
        if(!requestedControls.length&&loadingFocus&&this.ownerDocument.activeElement===loadingFocus){
          const target=heading??rulesTitle;
          target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'start',inline:'nearest'});
        }
      }
    }catch{if(seq===this.seq&&!this.offline)this.showZoneReadFailure(title,anchor,
      ()=>this.showNativeRules(anchor,requestedHelper,returnRule),'Andere Zone wählen',()=>this.showNativeRules());}
  }
  mountNativeYamlLink(anchor,rule,node,seq){
    const id=rule.editor_id;
    if(!this.ha.user?.is_admin||typeof id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(id))return;
    const advanced=document.createElement('details'),summary=document.createElement('summary'),status=document.createElement('p');
    summary.textContent='Erweitert: YAML';status.setAttribute('role','status');
    advanced.className='zone-yaml-mode';
    advanced.append(summary);node.append(advanced,status);
    let request=0;
    const owner=this.ha.user?.id, hostHistory=!!this.nativeZoneHistoryWindow();
    if(hostHistory&&this.nativeDraftActor!==owner){
      this.nativeDraftActor=owner;this.nativeHistoryDrafts=new Map();
    }
    const key=JSON.stringify([anchor,rule.entity,id]);
    const drafts=hostHistory?this.nativeHistoryDrafts:null;
    if(drafts?.has(key))advanced.open=true;
    advanced.ontoggle=async()=>{
      const generation=++request;
      node.dataset.ruleMode=advanced.open?'yaml':'blocks';
      if(!advanced.open)return;
      if(advanced.querySelector('textarea'))return;
      status.replaceChildren();
      const valid=()=>request===generation&&seq===this.seq&&advanced.open&&advanced.isConnected&&!this.offline;
      if(!valid())return;
      status.textContent='Lade exakt diese Originalregel …';
      const scope={anchor,entity:rule.entity};
      try{
        const data=await this.call('automation_yaml',{...scope,operation:'read'});
        if(!valid())return;
        if(typeof data.yaml!=='string'||typeof data.revision!=='string')throw Error('Originalregel nicht verfügbar.');
        let revision=data.revision, draftBase=revision, savedYaml=data.yaml, canReturn=false;
        const field=document.createElement('textarea'),label=document.createElement('label');
        const preview=document.createElement('pre'),check=document.createElement('button'),save=document.createElement('button');
        const reload=document.createElement('button'),blocks=document.createElement('button'),discard=document.createElement('button');
        const draftStatus=document.createElement('p');draftStatus.setAttribute('role','status');draftStatus.hidden=true;
        draftStatus.className='ps-rule-draft-status';
        blocks.type='button';blocks.hidden=true;blocks.textContent='Zurück zur aktualisierten Blockansicht';
        label.textContent='YAML der Originalregel: '+rule.name;
        field.rows=12;field.maxLength=48000;field.spellcheck=false;field.value=savedYaml;label.append(field);
        field.style.cssText='display:block;width:100%;box-sizing:border-box;font:14px/1.5 monospace;padding:.55rem;resize:vertical';
        preview.hidden=true;preview.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:24rem;overflow:auto';
        check.type=save.type=reload.type=discard.type='button';
        check.textContent='YAML prüfen';save.textContent='Geprüfte Regel speichern';reload.textContent='Originalregel neu laden';
        discard.textContent='Entwurf verwerfen und Originalregel neu laden';
        save.hidden=reload.hidden=discard.hidden=true;
        const mounted=()=>seq===this.seq&&advanced.isConnected&&!this.offline;
        const own=()=>mounted()&&advanced.open;
        let draftGeneration=0,saving=false,reloading=false;
        const dirty=()=>field.value!==savedYaml;
        if(drafts)node.keepNativeHistoryDraft=()=>{
          if(mounted()&&dirty()&&this.ha.user?.id===owner)drafts.set(key,{yaml:field.value,revision:draftBase});
        };
        const sync=()=>{
          const hasDraft=dirty();
          node.toggleAttribute('data-rule-saving',saving);
          blocks.hidden=!canReturn||hasDraft||saving||reloading||!reload.hidden;
          draftStatus.hidden=!hasDraft;
          draftStatus.textContent=hasDraft?'Ungespeicherter YAML-Entwurf. Beim Zuklappen bleibt er erhalten.':'';
          if(node.hasAttribute('data-rule-draft')!==hasDraft){
            node.toggleAttribute('data-rule-draft',hasDraft);
            node.refreshRuleFilter?.();
          }
        };
        blocks.onclick=()=>{if(mounted()&&!blocks.hidden&&!dirty())this.showNativeRules(anchor);};
        const clear=()=>{draftGeneration++;preview.hidden=true;preview.textContent='';save.hidden=true;save.onclick=null;discard.hidden=true;sync();};
        field.oninput=()=>{clear();check.disabled=false;status.textContent=reload.hidden?
          (dirty()?'YAML erneut prüfen, bevor die Änderung gespeichert werden kann.':'Keine ungespeicherten Änderungen.'):
          'Bitte zuerst die aktuelle Originalregel neu laden.';};
        advanced.addEventListener('toggle',()=>{if(!advanced.open&&!saving){clear();check.disabled=false;}});
        status.textContent='Nur diese Originalregel. Erst prüfen, dann speichern.';
        advanced.append(label,check,save,reload,discard,preview);node.append(status,draftStatus,blocks);
        const returned=drafts?.get(key);
        if(returned){
          drafts.delete(key);
          field.value=returned.yaml;draftBase=returned.revision;
          if(dirty()&&returned.revision!==revision){
            reload.hidden=false;
            status.textContent='Die Originalregel ist inzwischen geändert. Dein Entwurf bleibt sichtbar, kann aber nicht gespeichert werden.';
          }else if(dirty())status.textContent='YAML-Entwurf wieder geöffnet. Prüfe ihn vor dem Speichern erneut.';
          sync();
        }
        const loadOriginal=async()=>{
          if(!own()||saving||reloading)return;
          clear();reloading=true;sync();
          field.disabled=check.disabled=reload.disabled=true;
          status.textContent='Aktuelle Originalregel wird geladen …';
          try{
            const again=await this.call('automation_yaml',{...scope,operation:'read'});
            if(!mounted())return;
            if(typeof again.yaml!=='string'||typeof again.revision!=='string')throw Error('Originalregel nicht verfügbar.');
            field.value=savedYaml=again.yaml;draftBase=revision=again.revision;reload.hidden=true;canReturn=true;
            status.textContent='Aktuelle Originalregel geladen.';
          }catch{if(mounted())status.textContent='Originalregel konnte nicht neu geladen werden. Der Entwurf bleibt erhalten.';}
          finally{reloading=false;if(mounted()){field.disabled=check.disabled=reload.disabled=false;sync();}}
        };
        reload.onclick=()=>{
          if(!own()||saving||reloading)return;
          if(!dirty()){void loadOriginal();return;}
          discard.hidden=!discard.hidden;
          if(!discard.hidden)discard.focus();
        };
        discard.onclick=()=>{if(!discard.hidden)void loadOriginal();};
        check.onclick=async()=>{
          if(!own()||check.disabled||!reload.hidden)return;
          clear();const generation=draftGeneration;
          const usable=()=>own()&&generation===draftGeneration;
          check.disabled=true;status.textContent='YAML und Automationsstruktur werden geprüft …';
          try{
            const result=await this.call('automation_yaml',{...scope,operation:'preview',revision,yaml:field.value});
            if(!usable())return;
            preview.textContent=result.diff;preview.hidden=false;save.hidden=false;
            status.textContent='Geprüft. Änderung kontrollieren und innerhalb einer Minute bestätigen.';
            save.onclick=async()=>{
              if(!usable()||save.hidden||saving)return;
              saving=true;save.hidden=true;field.disabled=true;check.disabled=true;sync();
              status.textContent='Originalregel wird gespeichert …';
              try{
                const reply=await this.call('automation_yaml',{...scope,operation:'save',proof:result.proof});
                if(!mounted())return;
                if(!['saved_reloaded','saved_reload_unconfirmed'].includes(reply.status)||
                    typeof reply.yaml!=='string'||typeof reply.revision!=='string')throw Error('Speicherung nicht bestätigt.');
                field.value=savedYaml=reply.yaml;draftBase=revision=reply.revision;canReturn=reply.status==='saved_reloaded';clear();
                status.textContent=!canReturn?'Originalregel gespeichert. Neuladen nicht bestätigt.':
                  'Originalregel gespeichert, zurückgelesen und neu geladen.';
              }catch(err){
                if(mounted()){status.textContent=err.message||'Speicherung nicht bestätigt. Kein automatischer Neuversuch.';reload.hidden=false;}
              }finally{saving=false;if(mounted()){field.disabled=false;check.disabled=false;sync();}}
            };
          }catch(err){
            if(usable()){status.textContent=err.message||'YAML ungültig. Nichts wurde gespeichert.';reload.hidden=err.code!=='changed';sync();}
          }finally{if(usable())check.disabled=false;}
        };
      }catch{if(valid())status.textContent='Die Originalregel ist hier nicht bearbeitbar. Es wird keine Kopie angelegt.';}
    };
  }
  mountDashboardThreshold(anchor,row,section,seq){
    const detail=document.createElement('details'),title=document.createElement('summary'),body=document.createElement('div');
    const outcome=document.createElement('p'),readStatus=document.createElement('p'),reload=document.createElement('button');
    outcome.setAttribute('role','status');readStatus.setAttribute('role','status');
    reload.type='button';reload.textContent='Helfer neu lesen';reload.hidden=true;
    title.textContent=row.name;detail.append(title,outcome,readStatus,body,reload);section.append(detail);
    const scope={anchor,entity:row.entity};
    const mounted=()=>seq===this.seq&&detail.isConnected&&!this.offline;
    let load=0,saving=false;
    const read=async()=>{
      if(!mounted()||!detail.open||saving)return;
      const generation=++load,valid=()=>generation===load&&mounted()&&detail.open;
      reload.hidden=true;body.replaceChildren();readStatus.textContent='Helfer und betroffene Regeln werden gelesen …';
      try{
        const data=await this.call('dashboard_threshold',scope);
        if(!valid())return;
        if(data.rule!==(row.rule??null)||typeof data.impact!=='string'||
            ![data.min,data.max,data.step,data.value].every(Number.isFinite))throw Error('scope');
        readStatus.textContent='';
        const toggle=data.unit==='switch';
        const label=document.createElement('label'),input=document.createElement(toggle?'select':'input'),note=document.createElement('p');
        const prepare=document.createElement('button'),receipt=document.createElement('p');
        label.textContent=toggle?'Zustand für '+row.name+' ':'Wert für '+row.name+' in '+data.unit+' ';
        if(toggle){
          input.add(new Option('Aus','0'));input.add(new Option('Ein','1'));input.value=String(data.value);
        }else Object.assign(input,{type:'number',min:data.min,max:data.max,step:data.step,value:data.value,required:true});
        label.append(input);
        const consumers=(data.consumers??[]).map(item=>item.name);
        const zones=[...new Set((data.consumers??[]).map(item=>item.zone_name).filter(Boolean))];
        const pretty=value=>toggle?(value===1?'Ein':'Aus'):String(value);
        note.textContent=(consumers.length?'Betroffene Regeln: '+consumers.join(', ')+'. ':'')+
          (data.impact_incomplete?'Auswirkungen auf weitere Regeln sind nicht vollständig belegt. ':
            (data.consumers??[]).some(item=>item.kind.includes('change_trigger'))?
            'Mindestens eine Regel kann sofort reagieren. ':'Diese Regeln lesen den Wert bei ihrer nächsten passenden Auswertung. ')+
          'Gespeichert wird nur dieser Helfer.';

        receipt.setAttribute('role','status');prepare.type='button';prepare.textContent='Änderung prüfen';
        body.append(label,note);
        if(zones.length){
          const scopeText=document.createElement('p');scopeText.textContent='Betroffene Habitus-Zonen: '+zones.join(', ')+'.';body.append(scopeText);
        }
        body.append(prepare,receipt);
        prepare.onclick=async()=>{
          const wanted=toggle?Number(input.value):input.valueAsNumber;
          if(!valid()||prepare.disabled||!input.reportValidity()||wanted===data.value)return;
          outcome.textContent='';prepare.disabled=true;input.disabled=true;
          try{
            const preview=await this.call('dashboard_threshold',{...scope,reported:data.reported,impact:data.impact,value:wanted});
            if(!valid())return;
            const ok=document.createElement('button'),back=document.createElement('button');
            ok.type=back.type='button';ok.textContent='Wert speichern';back.textContent='Abbrechen';
            receipt.textContent=pretty(data.value)+' → '+pretty(wanted)+(toggle?'':' '+data.unit)+
              (consumers.length?' · '+consumers.join(', '):'')+
              (zones.length?' · Zonen: '+zones.join(', '):'')+
              (data.impact_incomplete?' · Auswirkung nicht vollständig belegt.':'');
            body.append(ok,back);
            const expires=Date.now()+10000;
            const close=()=>{clearTimeout(timer);ok.remove();back.remove();};
            const expire=()=>{
              if(!valid()||!ok.isConnected)return;
              close();receipt.textContent='Vorschau abgelaufen. Lies den Helfer neu, um die Änderung erneut zu prüfen.';
              reload.hidden=false;
            };
            const timer=setTimeout(expire,10000);
            back.onclick=()=>{close();prepare.disabled=false;input.disabled=false;receipt.textContent='Nicht geändert.';};
            ok.onclick=async()=>{
              if(!valid()||!ok.isConnected||saving)return;
              if(Date.now()>=expires){expire();return;}
              close();saving=true;receipt.textContent='';outcome.textContent='Wert wird gespeichert …';
              try{
                const result=await this.call('dashboard_threshold',{...scope,proof:preview.proof});
                if(mounted())outcome.textContent=result?.status==='read_back'?
                  'Gespeichert und aus Home Assistant bestätigt: '+pretty(result.value)+(toggle?'':' '+result.unit)+'. Regel unverändert.':
                  'Wert nicht bestätigt. Kein automatischer Neuversuch.';
              }catch(error){if(mounted())outcome.textContent=error?.code==='changed'?
                'Wert, Rechte oder betroffene Regeln haben sich geändert. Nichts gespeichert.':
                'Wert nicht bestätigt. Kein automatischer Neuversuch.';}
              finally{
                saving=false;
                if(mounted()&&detail.open){
                  if(valid())reload.hidden=false;
                  else void read();
                }
              }
            };
          }catch(error){if(valid()){
            receipt.textContent=error?.code==='changed'?
              'Wert oder betroffene Regeln haben sich geändert. Nichts gespeichert.':
              'Vorschau nicht bestätigt. Nichts gespeichert.';
            reload.hidden=false;
          }}
        };
      }catch{if(valid()){
        readStatus.textContent='Regler ist nicht eindeutig bestätigt und bleibt nur lesbar.';
        reload.hidden=false;
      }}
    };
    reload.onclick=()=>void read();
    detail.ontoggle=()=>{
      if(!detail.open){load++;body.replaceChildren();readStatus.textContent='';reload.hidden=true;return;}
      if(!saving)void read();
    };
    return detail;
  }
  async showNativeBrain(preselect=null,requestedRun=null,requestedDetail=null,{routeSelection=null}={}){
    this.brainHistoryRequest=requestedDetail?{anchor:preselect,...requestedDetail}:null;
    this.brainResume=preselect?{anchor:preselect,...(this.nativeHistoryRule(requestedDetail?.rule)?
      {rule:requestedDetail.rule}:this.nativeHistorySensor(requestedDetail)??{})}:null;
    this.setNativeWorkspaceView('brain',preselect,requestedDetail);const seq=++this.seq;
    this.draw('3D-Brain','Habituszonen werden gelesen …');
    try{
      const [data,ui]=await Promise.all([this.call('workspace',{}),import('./brain-v7.js')]);
      if(this.seq!==seq||this.offline)return;
      if(!Array.isArray(data?.zones))throw Error('workspace');
      if(!data.zones.length){
        this.zoneMenuRows=[];
        this.draw('3D-Brain','Für diese Ansicht sind keine Habituszonen bestätigt.')(
          'Zonenübersicht neu lesen',()=>this.showNativeBrain());
        return;
      }
      const inAppShell=this.dataset.pilotAppShell==='true';
      this.draw('3D-Brain',inAppShell?'':'Gesamtübersicht, Zonen und Regelzweige in derselben Karte.',{shellHeading:inAppShell});
      const host=document.createElement('div');this.shadowRoot.append(host);
      let drillRequest=0, followZone=null, selectHistoricalZone=null, pauseObservation=null, timerScope=null;
      let originalScope=null,originalPending=false;
      const originalStatus=document.createElement('p');
      originalStatus.hidden=true;originalStatus.setAttribute('role','status');
      const historicalStatus=document.createElement('p'),retryDrill=document.createElement('button');
      historicalStatus.className='brain-historical-selection';historicalStatus.setAttribute('role','status');
      historicalStatus.hidden=true;retryDrill.type='button';retryDrill.textContent='Zone im Brain neu lesen';retryDrill.hidden=true;
      const setHistoricalStatus=text=>{historicalStatus.hidden=!text;historicalStatus.textContent=text;};
      const allowRead=(anchor,wanted,detail)=>{
        retryDrill.hidden=false;retryDrill.onclick=()=>void drill(anchor,wanted,null,detail);
      };
      const drill=async (anchor,wanted=null,observing=null,detail=null)=>{
          originalScope=null;originalStatus.hidden=true;originalStatus.textContent='';
          if(timerScope?.anchor!==anchor)timerScope=null;
          const request=++drillRequest;
          const current=()=>request===drillRequest&&seq===this.seq&&host.isConnected&&!this.offline&&(!observing||observing.current());
          if(!current())return;
          retryDrill.hidden=true;retryDrill.onclick=null;
          if(!observing)setHistoricalStatus(wanted?'Historischer Beleg wird erneut geprüft …':detail?.rule?'Regelzuordnung wird geprüft …':detail?'Sensorzuordnung wird geprüft …':'Zonendaten werden gelesen …');
          try{
            const [zone,graph,recent]=await Promise.all([
              this.call('workspace',{anchor,include_device_scope:true,include_rule_parameters:true}),
              this.ha.user?.is_admin?this.call('brain_topology',{anchor}).catch(()=>null):{rules:[]},
              wanted&&this.ha.user?.is_admin?this.workspaceRuns(anchor).catch(()=>[]):[],
            ]);
            if(!current())return;
            if(typeof zone?.zone!=='string')throw Error('workspace');
            const available=Array.isArray(graph?.rules);
            const timers=available?[...new Set(graph.rules.slice(0,64)
              .flatMap(row=>Array.isArray(row.timer_targets)?row.timer_targets.slice(0,64):[])
              .filter(entity=>typeof entity==='string'&&/^timer\.[a-z0-9_]{1,128}$/.test(entity)))]:[];
            // Only native scoped topology, never target names or arbitrary state churn.
            timerScope=timers.length<=64?{anchor,timers}:null;
            const legacyMemberCards=inAppShell&&this.ha.panelContract?.legacy===true;
            if(inAppShell){
              const rows=(Array.isArray(zone.members)?zone.members:[]).map(row=>row?.entity).filter(id=>
                typeof id==='string'&&/^(light|switch)\.[a-z0-9_]{1,128}$/.test(id));
              if(!legacyMemberCards&&zone.sensors?.truncated===false&&Array.isArray(zone.sensors.items))
                rows.push(...zone.sensors.items.map(row=>row?.entity).filter(id=>
                  typeof id==='string'&&/^(sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(id)));
              if(!legacyMemberCards&&Array.isArray(zone.device_scope?.players))
                rows.push(...zone.device_scope.players.filter(id=>typeof id==='string'&&/^media_player\.[a-z0-9_]{1,128}$/.test(id)));
              if(!legacyMemberCards&&Array.isArray(zone.thermostats))
                rows.push(...zone.thermostats.map(row=>row?.entity).filter(id=>
                  typeof id==='string'&&/^climate\.[a-z0-9_]{1,128}$/.test(id)));
              if(!legacyMemberCards&&Array.isArray(zone.vacuums))
                rows.push(...zone.vacuums.map(row=>row?.entity).filter(id=>
                  typeof id==='string'&&/^vacuum\.[a-z0-9_]{1,128}$/.test(id)));
              if(!legacyMemberCards&&Array.isArray(zone.device_scope?.cameras))
                rows.push(...zone.device_scope.cameras.filter(id=>typeof id==='string'&&/^camera\.[a-z0-9_]{1,128}$/.test(id)));
              originalScope={anchor,entities:new Set(rows.filter(id=>rows.indexOf(id)===rows.lastIndexOf(id)))};
            }
            brain.showZone(anchor,available?graph.rules:[],zone.sensors?.items??[],true,false,zone.members??[],
              {...zone.device_scope,parameters:zone.rule_parameters??[],legacyMemberCards});
            brain.updateSensors(this.ha.states);
            if(detail&&!detail.rule){
              const scopeOk=!detail.room||zone.subrooms?.some(room=>room.path===detail.room&&room.entities?.includes(detail.entity));
              const opened=scopeOk&&brain.showAssignedSensor(anchor,detail.entity,detail.unit);
              setHistoricalStatus(opened?'':'Dieser Sensor ist hier nicht mehr eindeutig zugeordnet oder lesbar.');
              pauseObservation?.();
              return;
            }
            if(!available){
              if(observing)observing.finish(null);
              pauseObservation?.();
              setHistoricalStatus('Regelstruktur konnte nicht geladen werden. Die Sensoren dieser Zone bleiben sichtbar.');
              allowRead(anchor,observing?null:wanted,detail);
              return;
            }
            if(detail?.rule){
              pauseObservation?.();
              const opened=brain.showConfiguredRule(anchor,detail.rule,detail.returnContext);
              setHistoricalStatus(opened?'Regelkonfiguration. Laufende Pfade erscheinen separat.':
                detail.returnContext?'Der ursprüngliche Regelbaustein oder Helfer ist nicht mehr eindeutig bestätigt.':
                'Diese Regel ist in der Zone nicht mehr bestätigt oder nicht lesbar.');
              if(opened)followZone?.(anchor);
              return;
            }
            if(wanted){
              if(!observing)selectHistoricalZone?.(anchor);
              const fresh=recent.find(row=>this.sameWorkspaceRun(row,wanted));
              const opened=fresh&&brain.showAttestedStep(anchor,fresh,!!observing);
              if(observing)observing.finish(opened?fresh:null);
              else setHistoricalStatus(opened?
                'Historischer Regelschritt: '+this.workspaceRunText(fresh):
                'Der gewählte Regelschritt ist nicht mehr bestätigt oder nicht lesbar.');
            }else{
              setHistoricalStatus('');followZone?.(anchor);
            }
          }catch{if(current()){
            if(observing)observing.finish(null);
            pauseObservation?.();
            brain.showOverview();
            setHistoricalStatus('Die Zone konnte nicht geladen werden. Es werden keine alten Zonendaten angezeigt.');
            allowRead(anchor,observing?null:wanted,detail);
          }}
      };
      const brain=ui.mountNativeBrain(host,data.zones,{
        cameraOriginalNotice:inAppShell&&this.ha.panelContract?.legacy!==true,
        createDeviceControl:(anchor,row)=>{
          if(this.seq!==seq||this.offline||!Object.hasOwn(this.ha.states??{},row.entity))return null;
          const control=document.createElement('ps-zone-action');
          control.embedded={anchor,entity:row.entity,name:row.name,inline:true};
          control.dataset.psDeviceCard='';
          control.setAttribute('role','group');control.setAttribute('aria-label',row.name);
          control.hass=this.ha;
          return control;
        },
        onOriginalEntity:(entity,origin)=>{
          if(this.seq!==seq)return;
          const supported=/^(light|switch)\.[a-z0-9_]{1,128}$/.test(entity)||
            (this.ha.panelContract?.legacy!==true&&/^(sensor|binary_sensor|media_player|climate|vacuum|camera)\.[a-z0-9_]{1,128}$/.test(entity));
          if(!inAppShell||!supported){
            this.openNativeEntity(entity,origin??host);return;
          }
          const scope=originalScope,ha=this.ha,button=origin??host;
          const current=()=>scope===originalScope&&seq===this.seq&&host.isConnected&&button.isConnected&&
            this.ha===ha&&!this.offline&&scope?.entities.has(entity)===true;
          if(originalPending||!current()||typeof ha.openBrainOriginal!=='function')return;
          originalPending=true;originalStatus.hidden=false;originalStatus.textContent='Original wird geprüft …';
          const result=(text)=>{if(current())originalStatus.textContent=text;};
          void (async()=>{
            try{
              const opened=await ha.openBrainOriginal({anchor:scope.anchor,entity,isCurrent:current});
              result(opened==='opened'?'Original in einem neuen Tab geöffnet.':opened==='blocked'?
                'Der Browser hat den neuen Tab blockiert.':'Dieses Original ist in der aktuellen Zone nicht bestätigt.');
            }catch{result('Dieses Original ist in der aktuellen Zone nicht bestätigt.');}
            finally{originalPending=false;}
          })();
        },
        onMediaAction:request=>this.seq===seq&&!this.offline?this.call('zone_media_command',request):null,
        cameraAdapter:inAppShell?null:{
          access:(anchor,entity)=>this.seq===seq&&!this.offline?this.call('zone_camera_access',{anchor,entity}):null,
          snapshot:async ({anchor,entity,revision,signal})=>{
            if(this.seq!==seq||this.offline||signal.aborted||typeof this.ha.fetchWithAuth!=='function')return null;
            const access=await this.call('zone_camera_access',{anchor,entity});
            if(this.seq!==seq||signal.aborted||access?.anchor!==anchor||access.entity!==entity||
              access.authorized!==true||access.revision!==revision||!/^camera\.[a-z0-9_]+$/.test(entity))return null;
            const response=await this.ha.fetchWithAuth('/api/camera_proxy/'+entity,{signal,cache:'no-store',redirect:'error'});
            if(!response?.ok||signal.aborted)return null;
            const blob=await response.blob();
            return signal.aborted?null:{anchor,entity,revision,authorized:true,blob};
          },
          stream:({anchor,entity,revision,signal})=>this.seq===seq&&!this.offline&&!signal.aborted?
            this.call('zone_camera_stream',{anchor,entity,revision}):null,
        },
        onRuleParameter:(anchor,row,path,origin,camera,{legacy=false}={})=>{
          if(this.seq===seq&&!this.offline)this.showNativeRules(anchor,
            {entity:row.entity,rule:row.rule,path,camera,legacy,source:'brain'},row.rule);
        },
        observePaths:this.ha.user?.is_admin===true,
        onSelect:anchor=>{
          if(this.seq!==seq||this.offline)return;
          this.anchor=anchor;this.room=null;this.showWorkspace({focus:true});
        },
        memberName:entity=>this.ha.states?.[entity]?.attributes?.friendly_name||entity.split('.').at(-1).replaceAll('_',' '),
        onSensorDetail:(anchor,row,host,options)=>{host.hidden=false;return this.showBrainSensorDetail(anchor,row,host,ui,seq,options);},
        onDrill:anchor=>{this.brainResume={anchor};return drill(anchor);},
        onOverview:()=>{
          this.brainResume=null;
          originalScope=null;originalStatus.hidden=true;originalStatus.textContent='';
          drillRequest++;timerScope=null;retryDrill.hidden=true;retryDrill.onclick=null;setHistoricalStatus('');pauseObservation?.();
        },
      });
      host.prepend(historicalStatus,originalStatus,retryDrill);
      if(requestedDetail?.rule&&preselect){
        const back=document.createElement('button');back.type='button';back.textContent='Zurück zum Automationseditor';
        back.className='ps-brain-editor-back';
        back.onclick=()=>{if(back.isConnected&&seq===this.seq&&!this.offline)this.showNativeRules(preselect,null,requestedDetail.rule);};
        host.prepend(back);
      }
      let timer=null, capture=0, timerFeed=null, pendingRefresh=null, readingRuns=false;
      const cancel=()=>{capture++;clearTimeout(timer);timer=null;timerFeed=null;pendingRefresh=null;};
      this.brainSensorFeed=states=>{brain.updateSensors(states);timerFeed?.(states);};
      this.brainSensorFeed(this.ha.states);
      const routes=document.createElement('details'),routesTitle=document.createElement('summary');
      routesTitle.textContent='Historische Bewegungswege';routesTitle.tabIndex=0;routes.append(routesTitle);
      const routesRead=document.createElement('button'),routesStatus=document.createElement('p');
      routesRead.type='button';routesRead.textContent='Letzte sechs Stunden laden';
      routesStatus.setAttribute('role','status');
      const routesBody=document.createElement('div');routes.append(routesRead,routesStatus,routesBody);
      host.after(routes);
      let view=null,routesRequest=0,completedRoutesStatus='',routesPending=false;
      const routesZones=data.zones.map(row=>({key:row.anchor,label:row.name}));
      const legacyMotion=inAppShell&&this.ha.panelContract?.legacy===true&&typeof this.ha.mountLegacyMotionComparison==='function';
      let clearLegacyMotion=null;
      if(legacyMotion){
        routes.hidden=true;
        const motion=document.createElement('div');motion.className='ps-legacy-motion';
        // Keep this explicit historical comparison near the map, not after
        // every named zone card in the overview.
        const mapIndex=host.querySelector('.brain-index');
        if(mapIndex)mapIndex.before(motion);else routes.after(motion);
        const actor=this.ha.user?.id,connection=this.ha.connection;
        const active=()=>this.seq===seq&&!this.offline&&motion.isConnected&&this.ha.user?.id===actor&&this.ha.connection===connection;
        const zones=routesZones.map(row=>({id:row.key,name:row.label}));
        void this.ha.mountLegacyMotionComparison(motion,{zones,active}).then(clear=>{
          if(active())clearLegacyMotion=clear;
          else clear?.();
        }).catch(()=>{});
      }
      // `toggle` can coalesce a close and reopen; the attribute records cannot.
      const routeDisclosure=new MutationObserver(records=>{
        if(!routesPending||!records.some(record=>record.oldValue!==null))return;
        routesRequest++;
        routesPending=false;
        routesStatus.textContent=completedRoutesStatus;
        routesRead.removeAttribute('aria-disabled');
      });
      routeDisclosure.observe(routes,{attributes:true,attributeFilter:['open'],attributeOldValue:true});
      routesRead.onclick=async()=>{
        if(this.seq!==seq||this.offline||!routes.open||routesPending)return;
        routesPending=true;
        routesRead.setAttribute('aria-disabled','true');
        const request=++routesRequest;
        routesStatus.textContent='Aufgezeichnete Sensorfolgen werden gelesen …'+
          (view?' '+completedRoutesStatus:'');
        const current=()=>this.seq===seq&&!this.offline&&request===routesRequest&&routes.isConnected&&routes.open;
        try{
          const [module,report]=await Promise.all([
            import('./brain-motion-routes-v1.js'),this.call('brain_motion_routes',{})
          ]);
          if(!current())return;
          if(report?.schema!=='pilotsuite-motion-routes/1')throw Error('routes');
          const topologyText=report.topology_configured?'Bestätigte und beobachtete Verbindungen sind getrennt.':
            report.topology_status==='invalid'?'Räumliche Zuordnungen sind ungültig.':
            report.topology_status==='unavailable'?'Räumliche Zuordnungen konnten nicht gelesen werden.':
            'Keine bestätigten räumlichen Verbindungen im sichtbaren Bereich.';
          let windowText='Zeitraum nicht ausgewiesen';
          if(Number.isFinite(report.window_start)&&Number.isFinite(report.window_end)&&
             report.window_start<report.window_end){
            try{
              const format=new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short',
                timeZone:this.ha.config?.time_zone});
              windowText=format.format(new Date(report.window_start*1000))+' bis '+
                format.format(new Date(report.window_end*1000));
            }catch{}
          }
          completedRoutesStatus='Zuletzt geladener Stand · '+windowText+' · Aufzeichnungen für '+report.recorded_inputs+
            ' von '+report.assigned_inputs+' zugeordneten Sensoren. '+topologyText;
          routesStatus.textContent=completedRoutesStatus;
          if(view)view.update(report,routesZones);
          else view=module.mountBrainMotionRoutes(routesBody,{report,zones:routesZones,zone:routeSelection??preselect,
            onOpenZone:anchor=>{
              if(this.seq===seq&&!this.offline&&routes.isConnected&&routesZones.some(row=>row.key===anchor))
                this.showNativeRules(anchor,null,null,{habitusReview:true});
            },
          });
        }catch{
          if(current())routesStatus.textContent='Bewegungshistorie konnte nicht gelesen werden.'+
            (view?' '+completedRoutesStatus:'');
        }finally{
          if(current()){routesPending=false;routesRead.removeAttribute('aria-disabled');}
        }
      };
      const hidden=()=>{if(document.hidden)this.pauseBrainActivity?.();};
      if(inAppShell){
        this.pauseBrainActivity=()=>{pauseObservation?.();clearLegacyMotion?.();};
        document.addEventListener('visibilitychange',hidden);
      }
      this.disposeBrain=()=>{
        document.removeEventListener('visibilitychange',hidden);this.pauseBrainActivity=null;
        this.brainSensorFeed=null;drillRequest++;routesRequest++;routeDisclosure.disconnect();clearLegacyMotion?.();view?.destroy();cancel();brain.dispose();
      };
      if(routeSelection&&!legacyMotion){
        routes.open=true;routesTitle.focus({preventScroll:true});
        void routesRead.onclick();
      }
      if(this.ha.user?.is_admin&&data.zones.length){
        const region=document.createElement('section'),title=document.createElement('h2');
        const activity=document.createElement('section');
        activity.className='ps-brain-activity-controls';activity.setAttribute('aria-label','Live-Aktivität und Regelspuren');
        const label=document.createElement('label'),select=document.createElement('select');
        const read=document.createElement('button'),result=document.createElement('div');
        title.textContent='Bestätigte Regelspuren';label.textContent='Zone für Regelspuren ';
        result.setAttribute('role','status');read.type='button';read.textContent='Regelspuren lesen';
        for(const row of data.zones)select.add(new Option(row.name,row.anchor));
        const live=document.createElement('button'),caption=document.createElement('p'),jump=document.createElement('button');
        live.type='button';live.textContent='Live beobachten';live.setAttribute('aria-pressed','false');
        caption.className='brain-route-caption';caption.setAttribute('role','status');
        jump.type='button';jump.textContent='Zum neu bestätigten Regelschritt';jump.hidden=true;
        let liveReceipt=null;
        const setJump=value=>{liveReceipt=value;jump.hidden=!value;jump.disabled=false;};
        jump.onclick=()=>{
          const wanted=liveReceipt;
          if(!wanted||!jump.isConnected||this.offline)return;
          jump.disabled=true;
          caption.textContent='Neu bestätigter Regelschritt wird erneut geprüft …';
          void drill(wanted.anchor,wanted.row,{current:()=>liveReceipt===wanted,finish:fresh=>{
            setJump(null);
            if(!fresh)brain.clearRun();
            caption.textContent=fresh?'Neu bestätigter Regelschritt: '+this.workspaceRunText(fresh):
              'Der Regelschritt ist nicht mehr bestätigt oder nicht lesbar.';
          }}).finally(()=>{if(liveReceipt===wanted)jump.disabled=false;});
        };
        const reset=()=>{
          cancel();read.disabled=false;live.disabled=false;live.setAttribute('aria-pressed','false');
          caption.textContent='';setJump(null);brain.clearRun();brain.clearActivePaths();result.replaceChildren();
        };
        pauseObservation=reset;select.onchange=reset;
        const scan=async(watch)=>{
          reset();
          const id=capture,anchor=select.value;
          const active=()=>id===capture&&seq===this.seq&&region.isConnected&&!this.offline;
          const observation=this.workspaceRunObservation();
          live.setAttribute('aria-pressed',String(watch));
          let scheduledAt=Infinity, lastRead=-Infinity, dirty=false, baselineScope=null, markers=new Map();
          const schedule=(delay)=>{
            const due=Date.now()+delay;
            if(due>=scheduledAt)return;
            clearTimeout(timer);
            scheduledAt=due;timer=setTimeout(refresh,delay);
          };
          const expeditedDelay=()=>Math.max(300,lastRead+1250-Date.now());
          const refresh=async()=>{
            if(!active())return;
            scheduledAt=Infinity;timer=null;
            if(document.hidden&&watch){schedule(4000);return;}
            if(readingRuns){pendingRefresh=refresh;return;}
            readingRuns=true;lastRead=Date.now();dirty=false;
            if(!observation.hasBaseline){read.disabled=true;result.textContent='Letzte 15 Minuten werden geprüft …';}
            brain.beginActivePaths(anchor);
            try{
              const snapshot=await this.workspaceBrainSnapshot(anchor);
              if(!active())return;
              const runs=snapshot.runs;
              if(snapshot.activePaths===null)brain.clearActivePaths();
              else brain.showActivePaths(anchor,this.currentBrainActivePaths(snapshot.activePaths,this.ha.states),{
                snapshotHadPaths:!!snapshot.activePaths.length,
              });
              result.replaceChildren();
              const newest=runs[0], state=observation.observe(newest);
              if(state==='empty'){
                result.textContent='Keine bestätigte Regelspur in den letzten 15 Minuten.';
                caption.textContent=watch?'Warte auf einen bestätigten Regellauf.':'';
                setJump(null);brain.clearRun();
              }
              if(state==='live'||state==='history'){
                const input=this.ha.states?.[newest.input]?.attributes?.friendly_name||newest.input;
                const rule=this.ha.states?.[newest.rule]?.attributes?.friendly_name||newest.rule;
                const isLive=watch&&state==='live';
                brain.showRun(anchor,isLive,newest);
                setJump(isLive?{anchor,row:newest}:null);
                caption.textContent=(isLive?'Neu bestätigt: ':'Letzter bestätigter Lauf: ')+input+' → '+rule;
              }
              brain.showRecentRuns(anchor,runs);
              for(const row of runs){
                const p=document.createElement('p');
                p.textContent=this.workspaceRunText(row);
                result.append(p);
              }
            }catch{
              if(!active())return;
              setJump(null);brain.clearRun();brain.clearActivePaths();caption.textContent='';
              result.textContent='Regelspuren für diese Zone nicht verfügbar.';
              observation.lost();
            }finally{
              readingRuns=false;
              const next=pendingRefresh;pendingRefresh=null;
              if(active()){
                read.disabled=false;
                if(watch&&(!inAppShell||dirty))schedule(!document.hidden&&dirty?expeditedDelay():4000);
              }
              if(next)queueMicrotask(next);
            }
          };
          if(watch){
            timerFeed=states=>{
              if(!active()||document.hidden||!timerScope||timerScope.anchor!==anchor){
                baselineScope=null;markers=new Map();return;
              }
              const current=this.brainTimerEventMarkers(timerScope.timers,states);
              const activated=baselineScope===timerScope&&[...current].some(([entity,mark])=>markers.get(entity)!==mark);
              baselineScope=timerScope;markers=current;
              if(!activated)return;
              dirty=true;
              if(!readingRuns)schedule(expeditedDelay());
            };
            timerFeed(this.ha.states);
          }
          await refresh();
        };
        selectHistoricalZone=anchor=>{
          if([...select.options].some(option=>option.value===anchor)){reset();select.value=anchor;}
        };
        followZone=anchor=>{
          if(![...select.options].some(option=>option.value===anchor))return;
          if(select.value===anchor&&live.getAttribute('aria-pressed')==='true')return;
          reset();select.value=anchor;
          caption.textContent='Regelspuren lesen oder Live-Beobachtung bewusst starten.';
        };
        read.onclick=()=>scan(false);
        live.onclick=()=>live.getAttribute('aria-pressed')==='true'?reset():scan(true);
        label.append(select);activity.append(label,live,read,caption,jump);
        host.before(activity);region.append(title,result);this.shadowRoot.append(region);
      }
      this.zoneMenuRows=data.zones;
      if(preselect&&data.zones.some(row=>row.anchor===preselect))drill(preselect,requestedRun,null,requestedDetail);
      else if(preselect||requestedDetail||requestedRun){
        setHistoricalStatus('Die verlinkte Zone ist nicht verfügbar. Du kannst unten eine andere Habituszone öffnen.');
        const overview=document.createElement('button');overview.type='button';overview.textContent='Zur Brain-Gesamtübersicht';
        overview.onclick=()=>{
          if(!overview.isConnected||seq!==this.seq||this.offline)return;
          this.setNativeWorkspaceView('brain');
          this.brainHistoryRequest=null;
          setHistoricalStatus('');overview.remove();brain.showOverview(true);
        };
        host.insertBefore(overview,retryDrill);
      }
    }catch{
      if(this.seq!==seq||this.offline)return;
      this.draw('3D-Brain','Die Zonenübersicht konnte nicht geladen werden.')(
        'Zonenübersicht neu lesen',()=>this.showNativeBrain(preselect,requestedRun,requestedDetail,{routeSelection}));
    }
  }
  async showBrainSensorDetail(anchor,row,host,ui,seq,{quick=false}={}){
    const status=document.createElement('p'),value=document.createElement('strong'),
      stamp=document.createElement('time'),chart=document.createElement('div'),history=document.createElement('section'),
      loading=document.createElement('p'),retry=document.createElement('button');
    status.className='brain-sensor-current';
    status.append('Aktueller Wert: ',value,' ',stamp);
    history.setAttribute('aria-label','Aufgezeichneter Verlauf');history.tabIndex=-1;
    loading.dataset.psHistoryStatus='';
    if(!quick)loading.setAttribute('role','status');
    loading.hidden=true;
    retry.type='button';retry.textContent='Verlauf erneut laden';retry.hidden=true;
    history.append(loading,chart,retry);host.append(status,history);
    this.mountWorkspaceReading(value,row,{stampNode:stamp});
    const valid=()=>seq===this.seq&&chart.isConnected&&!this.offline;
    if(!this.historySource(row)){
      loading.hidden=false;loading.textContent='Kein numerischer Verlauf für diesen Sensor verfügbar.';
      return;
    }
    const periodLabel=document.createElement('label'),period=document.createElement('select');
    periodLabel.className='brain-history-period';periodLabel.append('Zeitraum',period);
    period.setAttribute('aria-label','Zeitraum');
    for(const hours of [6,24])period.add(new Option('Letzte '+hours+' Stunden',String(hours)));
    period.value=quick?'6':'24';
    if(quick){periodLabel.dataset.psQuickPeriod='';periodLabel.hidden=true;}
    history.prepend(periodLabel);
    let loadId=0;
    const tell=text=>{loading.hidden=!text;loading.textContent=text;};
    const read=async()=>{
      if(!valid())return;
      if(retry===this.shadowRoot.activeElement)period.focus({preventScroll:true});
      const id=++loadId,hours=period.value==='6'?6:24,current=()=>id===loadId&&valid();
      retry.disabled=true;retry.hidden=true;chart.replaceChildren();
      tell('Aufzeichnungen der letzten '+hours+' Stunden werden gelesen …');
      const end=Math.floor(Date.now()/1000)+1,start=end-hours*3600;
      const contains=value=>Array.isArray(value?.history_sources)&&
        value.history_sources.some(item=>item.entity===row.entity&&item.unit===row.unit);
      const unconfirmed=()=>tell('Der aufgezeichnete Verlauf ist für diese Sensorzuordnung nicht bestätigt.');
      try{
        const data=await this.call('workspace',{anchor,include_history_sources:true});
        if(!current())return;
        if(!contains(data)){unconfirmed();return;}
        const response=await this.ha.callWS({type:'history/history_during_period',
          entity_ids:[row.entity],start_time:new Date(start*1000).toISOString(),end_time:new Date(end*1000).toISOString(),
          include_start_time_state:false,significant_changes_only:false,minimal_response:false,no_attributes:false});
        if(!current())return;
        const latest=await this.call('workspace',{anchor,include_history_sources:true});
        if(!current())return;
        if(!contains(latest)){unconfirmed();return;}
        if(!response||Array.isArray(response)||typeof response!=='object'||
            (Object.hasOwn(response,row.entity)&&!Array.isArray(response[row.entity])))throw Error('history');
        ui.drawNativeSensorHistory(chart,response[row.entity]??[],row,start,end,hours);
        if(chart.querySelector('svg'))tell('Verlauf geladen.');
        else{tell(chart.textContent);chart.replaceChildren();}
      }catch(error){
        if(!current())return;
        tell(error?.code==='timeout'||error?.message==='timeout'?
          'Home Assistant hat den Verlauf nicht rechtzeitig geliefert.':
          'Der aufgezeichnete Verlauf konnte gerade nicht geladen werden.');
        retry.hidden=quick;
      }finally{if(current())retry.disabled=false;}
    };
    retry.onclick=()=>void read();
    period.onchange=()=>void read();
    await read();
  }
  showNativeStyx({draft='',focus=false}={}){
    this.nativeView='styx';this.seq++;
    const appLocal=this.dataset.pilotAppShell==='true';
    this.draw('Styx · Zonenauskunft','Präsenzsignale und vorhandene Gerätefunktionen einer Habitus-Zone abfragen. Styx schaltet hier nichts.');
    if(this.offline)return;
    const local=document.createElement('section'),outcome=document.createElement('div');
    local.setAttribute('aria-label','Lokale Zonenauskunft');
    outcome.setAttribute('aria-live','polite');
    const actor=this.ha?.user?.id,connection=this.ha?.connection,seq=this.seq;
    const current=()=>local.isConnected&&!this.offline&&this.nativeView==='styx'&&
      this.seq===seq&&this.ha?.user?.id===actor&&this.ha?.connection===connection;
    const form=document.createElement('form'),label=document.createElement('label'),input=document.createElement('input');
    const submit=document.createElement('button'),hint=document.createElement('p'),examples=document.createElement('div');
    label.textContent='Frage zur Zone';label.htmlFor='ps-native-question';
    input.id=label.htmlFor;input.type='text';input.required=true;input.maxLength=2500;input.value=draft;input.style.fontSize='max(16px,1em)';
    hint.id='ps-native-question-hint';
    hint.textContent='Verwende den Namen des Home-Assistant-Bereichs. Die Beispiele setzen nur Text ein. Freier Chat und Anbietereinstellungen sind nicht Teil dieser Auskunft.';
    input.setAttribute('aria-describedby',hint.id);
    submit.type='submit';submit.textContent='Auskunft prüfen';
    examples.setAttribute('role','group');examples.setAttribute('aria-label','Beispielfragen einsetzen');
    for(const [caption,question] of [
      ['Präsenzsignal','Ist die Präsenz in [Bereich] aktiv?'],
      ['Lichtfunktionen','Was kann das Licht in [Bereich]?'],
    ]){
      const example=document.createElement('button');example.type='button';example.textContent=caption;
      example.onclick=()=>{
        if(!form.isConnected||this.offline)return;
        input.value=question;input.setCustomValidity('');input.focus();
        const start=question.indexOf('[Bereich]');input.setSelectionRange(start,start+'[Bereich]'.length);
      };
      examples.append(example);
    }
    input.oninput=()=>input.setCustomValidity('');
    form.append(label,input,hint,examples,submit);
    const action=(caption,run)=>{
      const button=document.createElement('button');button.type='button';button.textContent=caption;
      button.onclick=()=>{if(current())run();};outcome.append(button);
    };
    const edit=(value)=>{
      outcome.replaceChildren();form.hidden=false;input.value=value;
      input.setCustomValidity('');input.focus({preventScroll:true});
    };
    let reading=false;
    const inquire=async(question,selection)=>{
      if(!current()||reading)return;
      reading=true;form.hidden=true;
      const message=document.createElement('p');message.textContent='Aktuelle Zuordnung wird geprüft …';
      outcome.replaceChildren(message);
      try{
        const result=await this.call('dialog',{question,...(selection?{selection}:{})});
        if(!current())return;
        if(typeof result?.answer!=='string'||!Array.isArray(result.choices))throw Error('dialog');
        message.textContent=result.answer;message.dataset.verdict=result.code;
        for(const row of result.choices)action(row.name,()=>void inquire(question,row.selection));
        action('Frage bearbeiten',()=>edit(question));action('Neue Frage',()=>edit(''));
        if(!appLocal&&this.anchor)action('Einstellungen der zuletzt geöffneten Zone',()=>this.showNativeSettings(this.anchor));
      }catch{
        if(!current())return;
        message.textContent='Auskunft derzeit nicht verfügbar. Es wurde nichts erneut angefragt.';
        action('Frage bearbeiten',()=>edit(question));
      }finally{reading=false;}
    };
    form.onsubmit=event=>{
      event.preventDefault();
      const question=input.value.trim();
      if(!form.isConnected||this.offline||!question||question.length>2500)return;
      if(question.includes('[Bereich]')){
        input.setCustomValidity('Ersetze [Bereich] durch den Namen deines Home-Assistant-Bereichs.');
        input.reportValidity();return;
      }
      void inquire(question);
    };
    local.append(form,outcome);this.shadowRoot.append(local);
    const exampleAnchor=this.anchor;
    const exampleCurrent=()=>current()&&this.anchor===exampleAnchor;
    if(!appLocal&&actor&&connection&&typeof exampleAnchor==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(exampleAnchor)){
      void this.call('workspace',{anchor:exampleAnchor,include_styx_example:true}).then(data=>{
        const example=data?.styx_presence_example;
        if(!exampleCurrent()||typeof example?.area!=='string'||!example.area||example.area.length>120||
           example.draft!=='„'+example.area+'“: Ist das Präsenzsignal aktiv?')return;
        const use=document.createElement('button');
        use.type='button';use.textContent='Aktuelle Zone einsetzen';
        use.setAttribute('aria-label','Aktuelle Zone einsetzen: '+example.area);
        use.onclick=()=>{
          if(!exampleCurrent()||form.hidden)return;
          input.value=example.draft;
          input.setCustomValidity('');
          input.focus({preventScroll:true});
          input.setSelectionRange(input.value.length,input.value.length);
        };
        examples.append(use);
      }).catch(()=>{});
    }
    const textCapability=()=>!appLocal&&current()&&this.nativeZoneEditorAvailable()&&this.ha?.user?.is_admin===true&&
      this.ha?.panels?.['pilotsuite-zone']?.config?.pilotsuite_styx_text_preview===true;
    if(textCapability()){
      const slot=document.createElement('div');this.shadowRoot.append(slot);
      void import('/pilotsuite-single-action/styx_native_text_panel.js').then(module=>{
        if(textCapability()&&slot.isConnected)
          this.disposeStyxText=module.mountStyxNativeTextPanel({document,slot,hass:this.ha,active:textCapability});
      }).catch(()=>{slot.remove();});
    }
    if(focus)input.focus({preventScroll:true});
  }
  async inquire(question,selection){
    const seq=++this.seq;this.draw('Styx','Aktuelle Zuordnung wird geprüft …');
    try{
      const result=await this.call('dialog',{question,...(selection?{selection}:{})});
      if(this.seq!==seq||this.offline)return;
      const button=this.draw('Styx · Zonenauskunft',result.answer);
      this.shadowRoot.querySelector('p').dataset.verdict=result.code;
      for(const row of result.choices)button(row.name,()=>this.inquire(question,row.selection));
      if(this.nativeView==='styx'){
        button('Frage bearbeiten',()=>this.showNativeStyx({draft:question,focus:true}));
        button('Neue Frage',()=>this.showNativeStyx({focus:true}));
        if(this.anchor)button('Einstellungen der zuletzt geöffneten Zone',()=>this.showNativeSettings(this.anchor));
      }
      else button('Noch einmal prüfen',()=>this.inquire(question));
    }catch{
      if(this.seq!==seq)return;
      const native=this.nativeView==='styx';
      const button=this.draw(native?'Styx · Zonenauskunft':'Styx',
        'Auskunft derzeit nicht verfügbar. Es wurde nichts erneut angefragt.');
      if(native&&!this.offline)button('Frage bearbeiten',()=>this.showNativeStyx({draft:question,focus:true}));
    }
  }
  draw(title,text,{shellHeading=false}={}){
    this.yamlReturnCleanup?.();
    this.disposeBrain?.();this.disposeBrain=null;
    this.disposeStyxText?.();this.disposeStyxText=null;
    const root=this.shadowRoot;this.deviceTile=null;root.replaceChildren();
    const prior=this.ownedStyleSheets;
    const canAdopt=typeof CSSStyleSheet==='function'&&typeof CSSStyleSheet.prototype.replaceSync==='function'&&'adoptedStyleSheets' in root;
    if(canAdopt){root.adoptedStyleSheets=root.adoptedStyleSheets.filter(sheet=>!prior?.has(sheet));this.ownedStyleSheets=new Set();}
    const add=(tag,v)=>{
      // Stock Ingress allows application styles from self, but blocks inline
      // <style> nodes. All style values supplied by this renderer are static.
      // Keep externally adopted shell styles intact.
      if(tag==='style'&&canAdopt){
        let sheet=PILOT_STATIC_STYLES.get(v);
        if(!sheet){sheet=new CSSStyleSheet();sheet.replaceSync(v);PILOT_STATIC_STYLES.set(v,sheet);}
        this.ownedStyleSheets.add(sheet);root.adoptedStyleSheets=[...root.adoptedStyleSheets,sheet];return;
      }
      const e=document.createElement(tag);e.textContent=v;root.append(e);return e;
    };
    add('style',`:host{display:block;color:var(--primary-text-color,#153135);padding:var(--ps-native-inset,clamp(18px,5vw,64px));max-width:var(--ps-native-max-width,640px);margin:auto;font:inherit;line-height:var(--ps-line-height,1.55);overflow-wrap:anywhere}small{color:var(--secondary-text-color,#436168);letter-spacing:.065em;font-weight:var(--ps-weight-action,650)}h1,h2,h3{line-height:1.2;font-weight:var(--ps-weight-heading,750)}h1{font-size:var(--ps-title,1.7rem);letter-spacing:-.035em}h2{font-size:var(--ps-section-title,1.15rem)}h3{font-size:var(--ps-card-title,1rem)}button{min-height:44px;background:var(--secondary-background-color,#edf3f4);color:var(--primary-text-color,#153135);border:1px solid var(--divider-color,#809a99);border-radius:var(--ps-radius-control,11px);padding:.65rem 1rem;font:inherit;font-size:.88rem;font-weight:var(--ps-weight-action,650);cursor:pointer;margin:8px 10px 0 0}button[type=submit],button[data-ps-action-primary]{background:var(--primary-color,#006c61);color:var(--text-primary-color,#fff);border-color:transparent}button:hover:not(:disabled){border-color:var(--primary-color,#006c61)}button:disabled{opacity:.6;cursor:default}:focus-visible{outline:3px solid var(--primary-color,#006c61);outline-offset:3px}`);
    add('style',`.device-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:var(--ps-gap,.75rem);align-items:stretch;margin:.45rem 0 1rem}.metric-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,8.5rem),1fr));gap:.6rem;margin:1.15rem 0}.metric-grid>div{border:1px solid var(--divider-color,#a9bbbd);background:var(--card-background-color,#fff);border-radius:var(--ps-radius-inset,.9rem);padding:.65rem .8rem}.metric-grid dt{display:flex;align-items:center;gap:.45rem;font-size:.86rem}.metric-grid dd{margin:.25rem 0 0;font-size:1.35rem;font-weight:750;font-variant-numeric:tabular-nums}.dim-level{display:block;max-width:20rem;margin:1rem 0}.dim-level input{display:block;width:100%;height:44px;accent-color:var(--primary-color,#006c61);margin:0}.dim-level input:focus-visible{outline:3px solid #e6a439}.zone-menu{margin:.5rem 0 1rem}.zone-menu>summary{cursor:pointer;min-height:44px;display:list-item;padding:.5rem .3rem;font-weight:650}.zone-menu nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9.5rem),1fr));gap:.3rem}.zone-menu nav button{margin:0;min-height:44px;padding:.45rem .65rem;background:var(--card-background-color,#fff);color:inherit;border:1px solid var(--divider-color,#809a99);box-shadow:none}`);
    add('style',`[data-ps-location-heading]{scroll-margin-block-start:1rem}[data-ps-location-heading]:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:.25rem;border-radius:.2rem}`);
    add('style',`h1[data-ps-location-heading="zone"]{min-width:0;max-width:100%;overflow-wrap:anywhere}h1[data-ps-location-heading="zone"]:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:.15rem;border-radius:.28rem;background:var(--secondary-background-color,#eef4f7)}`);
    add('style',`.ps-brain-activity-controls{display:flex;flex-wrap:wrap;align-items:center;gap:.45rem;margin:.5rem 0}.ps-brain-activity-controls label,.ps-brain-activity-controls select{max-inline-size:100%}.ps-brain-activity-controls .brain-route-caption{flex-basis:100%;margin:0}.ps-brain-activity-controls .brain-route-caption:empty{display:none}`);
    add('style',`.ps-run-check:not([hidden]){display:inline-block;margin:.35rem 0;padding:.2rem .5rem;border-radius:.45rem;background:var(--secondary-background-color,#eef4f7);color:var(--secondary-text-color,#436168);font-size:.82rem}.ps-run-message{margin:.35rem 0;color:var(--secondary-text-color,#436168)}.ps-zone-runs button[aria-disabled=true]{opacity:.62;cursor:progress}.ps-run-list{list-style:none;padding:0;margin:.45rem 0}.ps-run-list li{margin:.45rem 0;padding:.6rem .65rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.7rem;background:var(--card-background-color,#fff);overflow-wrap:anywhere}.ps-run-list li p{margin:.2rem 0 .4rem}.ps-run-fields{display:grid;grid-template-columns:minmax(0,auto) minmax(0,1fr);gap:.2rem .65rem;margin:.5rem 0}.ps-run-fields dt,.ps-run-caveat{color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-run-fields dt{max-inline-size:8rem}.ps-run-fields dd{margin:0;min-width:0}.ps-run-fields dt:nth-of-type(2)+dd{font-weight:650}.ps-run-list li time{font-variant-numeric:tabular-nums;font-weight:650}.ps-run-list li button{margin:0;min-height:44px;max-width:100%}`);
    add('style',`.ps-device-original-detail{box-sizing:border-box;min-height:44px;max-width:100%;margin:.25rem 0 0;padding:.28rem .4rem;background:transparent;color:var(--primary-color,#006c61);border-color:transparent;box-shadow:none;text-decoration:underline;text-underline-offset:.18em;text-align:start;white-space:normal;overflow-wrap:anywhere}.ps-device-original-detail[hidden]{display:none}`);
    add('style',`.ps-workspace-sensors{margin:.8rem 0 1.15rem;border:1px solid var(--divider-color,#a9bbbd);border-radius:var(--ps-radius-panel,1rem);padding:0 .8rem;background:var(--card-background-color,#fff)}.ps-workspace-sensors summary{min-height:44px;align-content:center;cursor:pointer;font-weight:650}.ps-workspace-sensors dl{margin:0 0 .45rem}.ps-workspace-sensors dl>div{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);align-items:baseline;gap:.45rem;padding:.45rem 0;border-top:1px solid var(--divider-color,#a9bbbd);overflow-wrap:anywhere}.ps-workspace-sensors dt{color:var(--secondary-text-color,#436168)}.ps-workspace-sensors dd{margin:0;text-align:end;font-weight:650;font-variant-numeric:tabular-nums}.ps-sensor-history-link{min-height:44px;margin:.2rem 0}.ps-workspace-sensors dl>div[data-history-available]{grid-template-columns:minmax(0,1.35fr) minmax(0,1fr) max-content;align-items:center;gap:.45rem}.ps-workspace-sensors .ps-sensor-history-action{display:flex;flex-wrap:wrap;gap:.3rem}.ps-sensor-history-action :is(.ps-sensor-history-link,.ps-native-entity-details){min-width:44px;min-height:44px;margin:0;padding:.3rem .42rem;border:1px solid var(--divider-color,#a9bbbd);background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135);box-shadow:none;font-size:.81rem}.ps-workspace-sensors [hidden]{display:none!important}.ps-sensor-search input{font-size:max(16px,1em)}.ps-sensor-search p{color:var(--secondary-text-color,#436168);font-size:.875rem}`);
    add('style',`.ps-zone-search button[aria-pressed]{min-height:44px;background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135);border:1px solid var(--divider-color,#9baeb9);box-shadow:none}.ps-zone-search button[aria-pressed=true]{background:var(--ps-status-active-bg,#bcebe2);color:var(--ps-status-active,#174c45);font-weight:750}`);
    add('style',`.ps-zone-list>li[hidden],.ps-zone-search [hidden]{display:none!important}.ps-zone-search .ps-zone-search-status{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.25rem .65rem}.ps-zone-search .ps-zone-search-status p{color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-zone-search .ps-zone-search-status button{margin:0 0 .1rem;padding:.3rem .6rem}.zone-rule-search.ps-zone-search input{font-size:max(16px,1em)}`);
    add('style',`.ps-zone-search-status>.ps-zone-filter-chips{display:flex;flex-wrap:wrap;gap:.32rem;max-width:100%;min-width:0}.ps-zone-search-status>.ps-zone-filter-chips>button,.ps-zone-search-status>.ps-zone-filter-chips~button{box-sizing:border-box;min-width:44px;min-height:44px}.ps-zone-search-status>.ps-zone-filter-chips>button{margin:0;padding:.3rem .6rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.7rem;background:var(--card-background-color,#fff);color:var(--primary-text-color,#182c32);font-size:.875rem;line-height:1.2;text-align:start;white-space:normal;overflow-wrap:anywhere}.ps-zone-search-status>.ps-zone-filter-chips>button[aria-pressed=true]{border:2px solid currentColor;padding:calc(.3rem - 1px) calc(.6rem - 1px);background:var(--ps-accent-soft,var(--secondary-background-color,#eef4f7));font-weight:750}.ps-zone-search-status>.ps-zone-filter-chips>button:focus-visible{outline:2px solid currentColor;outline-offset:2px}@media(max-width:365px){.ps-zone-search-status>.ps-zone-filter-chips{flex:1 0 100%;display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.ps-zone-search-status>.ps-zone-filter-chips>button:nth-child(3 of button:not([hidden])){grid-column:1/-1}}`);
    add('style',`.ps-zone-filter-chips>button>.ps-zone-filter-count{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-width:1.28rem;margin-inline-start:.3rem;padding:.04rem .23rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.45rem;background:var(--secondary-background-color,#eef4f7);color:var(--primary-text-color,#182c32);font-size:.73rem;font-weight:750;font-variant-numeric:tabular-nums;line-height:1.15;vertical-align:baseline;white-space:nowrap}.ps-zone-filter-chips>button>.ps-zone-filter-count[hidden]{display:none!important}`);
    add('style',`.ps-zone-search .ps-zone-search-status>.ps-zone-reset-filters{box-sizing:border-box;min-width:44px;min-height:44px;margin:0;padding:.3rem .6rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.7rem;background:transparent;color:var(--primary-text-color,#182c32);font-size:.875rem;line-height:1.2;white-space:normal;overflow-wrap:anywhere}.ps-zone-search .ps-zone-search-status>.ps-zone-reset-filters:hover{background:var(--secondary-background-color,#eef4f7)}.ps-zone-search .ps-zone-search-status>.ps-zone-reset-filters:focus-visible{outline:2px solid currentColor;outline-offset:2px}@media(max-width:365px){.ps-zone-search-status:has(>.ps-zone-reset-filters:not([hidden]))>button:is(.ps-zone-reset-filters,:last-child){max-width:calc((100% - .65rem)/2);margin:0;align-self:stretch;white-space:normal;overflow-wrap:anywhere}}`);
    add('style',`.ps-membership-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:.5rem .75rem;margin:.5rem 0}.ps-membership-filters>label{display:grid;align-content:start;gap:.2rem;min-width:0}.ps-membership-filters>label[hidden]{display:none}.ps-membership-filters input,.ps-membership-filters select{box-sizing:border-box;width:100%;min-width:0;min-height:44px;font:inherit;font-size:max(16px,1em);color:var(--primary-text-color,#153135);background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-control,11px);padding:.45rem .6rem}`);
    add('style',`.ps-subrooms>p{margin:0 0 .45rem;color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-subrooms .ps-subroom-list{margin:.45rem 0;gap:.45rem}.ps-subroom-list>li{min-width:0}.ps-subrooms .ps-subroom-list button{min-height:44px;gap:.45rem;padding:.65rem .75rem}.ps-subrooms .ps-subroom-list .ps-zone-chevron{grid-row:1}.ps-subroom-list button:hover{border-color:var(--primary-color,#006c61)}`);
    add('style',`.ps-workspace-section[data-ps-section="app-maintenance"]{min-width:0;margin:1.35rem 0 1rem;padding-block-start:.9rem;border-block-start:1px solid var(--divider-color,#9baeb9)}.ps-workspace-section[data-ps-section="app-maintenance"]>h2{font-size:1.04rem;line-height:1.3;margin:0 0 .28rem}.ps-workspace-section[data-ps-section="app-maintenance"] p{color:var(--secondary-text-color,#436168);font-size:.875rem;line-height:1.4;margin:0 0 .35rem;overflow-wrap:anywhere}.ps-workspace-section[data-ps-section="app-maintenance"] .ps-app-maintenance-link{display:inline-flex;align-items:center;box-sizing:border-box;min-height:44px;min-width:44px;max-width:100%;margin:0;padding:.35rem .65rem;background:transparent;color:var(--primary-text-color,#182c32);border:1px solid var(--divider-color,#9baeb9);border-radius:.6rem;font-size:.875rem;font-weight:650;line-height:1.25;text-decoration:underline;text-underline-offset:.18em;white-space:normal;overflow-wrap:anywhere}.ps-workspace-section[data-ps-section="app-maintenance"] .ps-app-maintenance-link:hover{background:var(--secondary-background-color,#eef4f7)}.ps-workspace-section[data-ps-section="app-maintenance"] .ps-app-maintenance-link:focus-visible{outline:2px solid currentColor;outline-offset:2px}`);
    add('style',`.ps-app-maintenance-link{display:inline-flex;align-items:center;min-height:44px;max-width:100%;overflow-wrap:anywhere;color:var(--primary-color,#006c61);text-underline-offset:.18em}`);
    add('style',`.ps-location-nav{display:grid;gap:.45rem;margin:.75rem 0 1rem}.ps-location-back,.ps-location-views{display:flex;flex-wrap:wrap;align-items:center;gap:.35rem .5rem}.ps-location-nav button{max-width:100%;margin:0;padding:.4rem .65rem;background:var(--card-background-color,#fff);border-color:var(--divider-color,#9baeb9);min-height:44px;text-align:start;white-space:normal;overflow-wrap:anywhere}.ps-location-back button{padding-inline:.25rem .4rem;border-color:transparent;background:transparent;color:var(--primary-color,#006c61);text-decoration:underline;text-underline-offset:.18em}.ps-location-back button:hover:not(:disabled){border-color:transparent;background:var(--secondary-background-color,#eef4f7)}.ps-location-views{padding-block-start:.45rem;border-top:1px solid var(--divider-color,#9baeb9)}`);
    add('style',`.ps-brain-editor-back{display:inline-flex;align-items:center;gap:.32rem;box-sizing:border-box;min-width:44px;min-height:44px;max-width:100%;margin:0 0 .25rem;padding:.35rem .45rem;border:1px solid transparent;border-radius:var(--ps-radius-control,.65rem);background:transparent;color:var(--primary-color,#006c61);font-size:.875rem;line-height:1.3;text-align:start;text-decoration:underline;text-underline-offset:.18em;white-space:normal;overflow-wrap:anywhere}.ps-brain-editor-back:before{content:'';flex:0 0 .37rem;width:.37rem;height:.37rem;border-inline-start:1px solid currentColor;border-block-end:1px solid currentColor;transform:rotate(45deg);margin-inline-start:.1rem}.ps-brain-editor-back:hover:not(:disabled){border-color:transparent;background:var(--secondary-background-color,#eef4f7)}.ps-brain-editor-back:focus-visible{outline:2px solid currentColor;outline-offset:2px}`);
    add('style',`.zone-rule-search.ps-device-finder{margin:.45rem 0 .75rem}.ps-device-finder summary{cursor:pointer;min-height:44px;align-content:center;color:var(--primary-color,#006c61)}.zone-rule-search.ps-device-finder input{font-size:max(16px,1em)}.ps-device-finder ul{list-style:none;padding:0;margin:.35rem 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr));gap:.3rem}.ps-device-finder li{min-width:0}.ps-device-finder .ps-device-finder-status{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.2rem .65rem}.ps-device-finder-status p{flex:1 1 11rem;color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-device-finder [hidden]{display:none!important}.ps-device-finder button{min-height:44px;margin:0;text-align:start;padding:.4rem .65rem;background:var(--card-background-color,#fff);overflow-wrap:anywhere}.ps-device-finder ul button{width:100%;display:flex;align-items:center;justify-content:space-between;gap:.5rem}.ps-device-finder ul button small{display:block;color:var(--secondary-text-color,#436168);font-size:.875rem;font-weight:500}.ps-device-finder-arrow{flex:none;color:var(--secondary-text-color,#436168);font-size:1.25rem}ps-zone-action[data-ps-device-card]{scroll-margin-block-start:1rem}ps-zone-action[data-ps-device-card]:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:.15rem;border-radius:var(--ps-radius-panel,1rem)}`);
    add('style',`.ps-device-finder>.ps-device-finder-enter-hint{display:block;width:fit-content;max-width:100%;margin:.08rem 0 .3rem;color:var(--secondary-text-color,#436168);font-size:.82rem;font-weight:650;line-height:1.35;overflow-wrap:anywhere}.ps-device-finder>.ps-device-finder-enter-hint[hidden]{display:none!important}`);
    add('style',`.ps-zone-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:var(--ps-gap,.75rem);list-style:none;padding:0;margin:1.15rem 0}.ps-zone-list button,.ps-zone-context{background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#a9bbbd);border-radius:var(--ps-radius-panel,1rem);padding:var(--ps-pad,1rem)}.ps-zone-list button{display:grid;width:100%;height:100%;grid-template-columns:minmax(0,1fr) auto;gap:.45rem;align-items:center;text-align:start;margin:0}.ps-zone-list strong{font-size:var(--ps-card-title,1rem);grid-column:1}.ps-zone-chevron{grid-column:2;grid-row:1/span 2;color:var(--secondary-text-color,#436168);font-size:1.4rem}.ps-zone-presence{display:inline-flex;align-items:center;gap:.45rem;width:fit-content;padding:.15rem .55rem;border-radius:20px;font-size:.84rem;font-weight:650;background:var(--secondary-background-color,#eef4f7)}.ps-zone-presence:before{content:'';flex:0 0 .45rem;height:.45rem;border:1px solid currentColor;border-radius:50%}.ps-zone-presence[data-state=on]{color:var(--ps-status-active,#174c45);background:var(--ps-status-active-bg,var(--ps-accent-soft,#bcebe2))}.ps-zone-presence[data-state=on]:before{background:currentColor}.ps-zone-presence[data-state=unknown]{background:transparent;color:var(--secondary-text-color,#436168);outline:1px dashed var(--divider-color,#9baeb9);outline-offset:-1px}.ps-zone-presence[data-state=unknown]:before{border-style:dashed}.ps-zone-context{margin:.75rem 0}.ps-zone-context>p,.ps-zone-context details p{margin:0 0 .3rem;color:var(--secondary-text-color,#436168)}.ps-zone-context summary{cursor:pointer;min-height:44px;align-content:center;font-size:.87rem;font-weight:650}.ps-zone-summary h2{margin:0 0 .45rem;font-size:1.04rem}.ps-zone-summary-presence{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.32rem .6rem}.ps-zone-summary-presence p{margin:0;color:var(--secondary-text-color,#436168);font-size:.875rem;overflow-wrap:anywhere}.ps-zone-summary .metric-grid{margin:.65rem 0 .25rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,7.3rem),1fr))}.ps-zone-summary .metric-grid>div{background:var(--secondary-background-color,#eef4f7);padding:.5rem .65rem;overflow-wrap:anywhere}.ps-zone-summary .metric-grid dd{font-size:clamp(1rem,4vw,1.3rem)}`);
    add('style',`.ps-zone-search-rooms{grid-column:1/-1;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr));align-items:start;gap:.15rem .4rem;min-width:0;margin:0 .55rem .2rem;padding:.38rem 0 0;border-block-start:1px solid var(--divider-color,#9baeb9)}.ps-zone-search-rooms[hidden],.ps-zone-search-rooms>button[hidden]{display:none!important}.ps-zone-search-rooms-label{grid-column:1/-1;color:var(--secondary-text-color,#436168);font-size:.77rem;font-weight:650;line-height:1.3;padding-inline:.35rem}.ps-zone-list .ps-zone-search-rooms>button{box-sizing:border-box;min-width:0;min-height:44px;padding:.35rem .45rem;border:1px solid transparent;border-radius:.5rem;background:transparent;color:var(--primary-text-color,#182c32);font-size:.86rem;line-height:1.25;overflow-wrap:anywhere;white-space:normal}.ps-zone-list .ps-zone-search-rooms>button:after{content:'';width:.34rem;height:.34rem;border-block-start:1px solid currentColor;border-inline-end:1px solid currentColor;transform:rotate(45deg);margin-inline-end:.15rem}.ps-zone-list .ps-zone-search-rooms>button:hover,.ps-zone-list .ps-zone-search-rooms>button:focus-visible{background:var(--secondary-background-color,#eef4f7)}.ps-zone-list .ps-zone-search-rooms>button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}`);
    add('style',`.ps-zone-search-rooms.ps-zone-search-devices{margin-block-end:.1rem}.ps-zone-search-devices>.ps-zone-search-rooms-label{display:flex;align-items:center;gap:.38rem}.ps-zone-search-devices>.ps-zone-search-rooms-label:before{content:'';flex:0 0 .58rem;box-sizing:border-box;width:.58rem;height:.58rem;border:1px solid currentColor;border-radius:48% 48% 43% 43%;box-shadow:0 .2rem 0 -.13rem currentColor;transform:translateY(-.04rem)}.ps-zone-search-rooms.ps-zone-search-devices>button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}`);
    add('style',`.ps-zone-search-devices[data-search-device-kind="outlet"]>.ps-zone-search-rooms-label:before{flex-basis:.74rem;width:.74rem;height:.67rem;border-radius:.16rem;box-shadow:none;background:radial-gradient(circle at 30% 50%,currentColor 0 .065rem,transparent .075rem),radial-gradient(circle at 70% 50%,currentColor 0 .065rem,transparent .075rem);transform:none}`);
    add('style',`.ps-zone-search-devices[data-search-device-kind="history"]>.ps-zone-search-rooms-label:before{flex-basis:.74rem;width:.74rem;height:.67rem;border:0;border-inline-start:1px solid currentColor;border-block-end:1px solid currentColor;border-radius:0;box-shadow:none;background:linear-gradient(currentColor,currentColor) 21% bottom/1px 33% no-repeat,linear-gradient(currentColor,currentColor) 50% bottom/1px 58% no-repeat,linear-gradient(currentColor,currentColor) 81% bottom/1px 88% no-repeat;transform:none}`);
    add('style',`.ps-zone-search-devices[data-search-device-kind="scene"]>.ps-zone-search-rooms-label:before{flex-basis:.57rem;width:.57rem;height:.49rem;margin-inline-end:.15rem;border-radius:.09rem;background:var(--card-background-color,#fff);box-shadow:.14rem -.13rem 0 -.04rem var(--card-background-color,#fff),.14rem -.13rem 0 0 currentColor;transform:translateY(.04rem)}`);
    add('style',`.ps-zone-search-devices[data-search-device-kind="climate"]>.ps-zone-search-rooms-label:before{flex-basis:.74rem;width:.74rem;height:.85rem;border:0;border-radius:0;box-shadow:none;background:radial-gradient(circle at 50% 73%,transparent 0 .1rem,currentColor .11rem .16rem,transparent .17rem),linear-gradient(to right,currentColor 0 1px,transparent 1px calc(100% - 1px),currentColor calc(100% - 1px)) center .05rem/.26rem .46rem no-repeat,linear-gradient(currentColor,currentColor) center .05rem/.25rem 1px no-repeat;transform:none}`);
    add('style',`.ps-zone-search-devices[data-search-device-kind="vacuum"]>.ps-zone-search-rooms-label:before{flex-basis:.78rem;width:.78rem;height:.61rem;border-radius:50%;box-shadow:none;background:radial-gradient(circle at 50% 34%,currentColor 0 .065rem,transparent .08rem),linear-gradient(currentColor,currentColor) center 72%/61% 1px no-repeat;transform:none}`);
    add('style',`.ps-zone-climate-summary{grid-column:1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:.25rem .4rem;min-width:0;line-height:1.2}.ps-zone-climate-item{display:flex;flex-direction:column;gap:.12rem;min-width:0;overflow-wrap:anywhere}.ps-zone-climate-summary:not(:has(>.ps-zone-climate-item:not([hidden])+.ps-zone-climate-item:not([hidden])))>.ps-zone-climate-item:not([hidden]){grid-column:1/-1}.ps-zone-climate-item:not([hidden])+.ps-zone-climate-item:not([hidden]){padding-inline-start:.4rem;border-inline-start:1px solid var(--divider-color,#9baeb9)}.ps-zone-climate-label{color:var(--secondary-text-color,#436168);font-size:.77rem;font-weight:550}.ps-zone-climate-value{color:var(--primary-text-color,#182c32);font-size:.96rem;font-weight:750;font-variant-numeric:tabular-nums}.ps-zone-climate-summary:has(>.ps-zone-climate-item):not(:has(>.ps-zone-climate-item:not([hidden]))),.ps-zone-climate-item[hidden]{display:none!important}`);
    add('style',`.ps-zone-list>.ps-zone-favorite-entry{display:grid;grid-template-columns:minmax(0,1fr) 44px;align-items:center;gap:.32rem;padding:.3rem;min-width:0;background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#a9bbbd);border-radius:var(--ps-radius-panel,1rem)}.ps-zone-favorite-entry>.ps-zone-open{min-height:44px;min-width:0;padding:.6rem .5rem .6rem .65rem;background:transparent;border:0;border-radius:.65rem;overflow-wrap:anywhere}.ps-zone-favorite-entry>.ps-zone-favorite-toggle{display:grid;place-items:center;grid-template-columns:1fr;gap:0;box-sizing:border-box;width:44px;height:44px;min-width:44px;min-height:44px;padding:0;border-radius:.6rem;border:1px solid transparent;background:transparent;color:var(--primary-text-color,#182c32);font-size:1.35rem;line-height:1;text-align:center}.ps-zone-favorite-entry>.ps-zone-favorite-toggle[aria-pressed=true]{background:var(--ps-accent-soft,var(--secondary-background-color,#eef4f7));color:var(--primary-text-color,#182c32);border:1px solid currentColor}.ps-zone-favorite-entry>button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}.ps-zone-favorite-note{color:var(--secondary-text-color,#436168);font-size:.875rem;line-height:1.35;margin:.3rem 0 .6rem}`);
    add('style',`.ps-zone-open .ps-zone-window-status{grid-column:1;justify-self:start;display:inline-flex;align-items:center;gap:.38rem;max-width:100%;min-width:0;color:var(--secondary-text-color,#436168);font-size:.82rem;font-weight:650;line-height:1.35;overflow-wrap:anywhere;white-space:normal}.ps-zone-open .ps-zone-window-status:before{content:'';flex:0 0 .75rem;box-sizing:border-box;width:.75rem;height:.78rem;border:1px solid currentColor;border-radius:.1rem;background:linear-gradient(currentColor,currentColor) center/1px 100% no-repeat,linear-gradient(currentColor,currentColor) center/100% 1px no-repeat}.ps-zone-open .ps-zone-window-status[hidden]{display:none!important}`);
    add('style',`.ps-zone-open .ps-zone-media-status{grid-column:1;justify-self:start;max-width:100%;min-width:0;color:var(--secondary-text-color,#436168);font-size:.82rem;font-weight:650;line-height:1.35;overflow-wrap:anywhere;white-space:normal}.ps-zone-open .ps-zone-media-status[hidden]{display:none!important}`);
    add('style',`.ps-vacuum-actions{display:flex;flex-wrap:wrap;gap:.45rem;margin-top:.55rem}.ps-vacuum-actions button{margin:0}`);
    add('style',`.ps-climate-editor{display:grid;min-width:0;gap:.45rem;margin-top:.65rem;padding-top:.65rem;border-top:1px solid var(--divider-color,#a9bbbd)}.ps-climate-editor label{display:grid;gap:.2rem}.ps-climate-editor input{font-size:max(16px,1em);width:min(100%,8rem);box-sizing:border-box}.ps-climate-actions{display:flex;flex-wrap:wrap;gap:.45rem}.ps-climate-actions button,.ps-climate-editor p{margin:0}`);
    add('style',`.ps-media-card>.ps-device-switch-state[data-state=warning]{color:var(--ps-status-warning,#82430b);background:var(--ps-status-warning-bg,#fff1dd)}.ps-media-card>.ps-media-observation{display:grid;min-width:0;gap:.12rem;margin:.5rem 0 .25rem}.ps-media-observation strong,.ps-media-observation span{min-width:0;overflow-wrap:anywhere}.ps-media-observation span{font-size:.875rem;color:var(--secondary-text-color,#436168)}.ps-media-card [hidden]{display:none!important}.ps-media-group-details{margin:.65rem 0 0;border-top:1px solid var(--divider-color,#a9bbbd);font-size:.875rem;overflow-wrap:anywhere}.ps-media-group-details summary{cursor:pointer;min-height:44px;align-content:center;color:var(--primary-color,#006c61)}.ps-media-group-details p{margin:.15rem 0 .35rem}.ps-media-group-details ul{margin:.15rem 0 .4rem;padding-inline-start:1.1rem}`);
    add('style',`.ps-climate-mode{margin:.35rem 0;color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-media-group{color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-media-group[hidden]{display:none!important}.ps-media-observation{overflow-wrap:anywhere;line-height:1.35}.ps-media-observation[hidden]{display:none!important}.ps-device-frame{box-sizing:border-box;min-width:0;margin:.45rem 0;padding:1rem;border:1px solid var(--divider-color,#a9bbbd);border-radius:var(--ps-radius-panel,1rem);background:var(--card-background-color,#fff)}.device-grid .ps-device-frame{margin:0}.ps-device-frame h3{margin:0 0 .45rem;font-size:1.04rem;line-height:1.25}.ps-device-frame button,.ps-device-frame input{min-height:44px}.ps-device-frame input{display:block;max-width:100%;font:inherit;margin:.25rem 0 .35rem;padding:0 .5rem}.ps-device-readings{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem;margin:.5rem 0}.ps-device-readings dt,.ps-device-note{font-size:.84rem;color:var(--secondary-text-color,#3c5a5c)}.ps-device-readings dd{margin:0;font-size:1.08rem;font-weight:650;font-variant-numeric:tabular-nums}.ps-device-switch-state{width:fit-content;margin:.2rem 0;padding:.15rem .55rem;border-radius:20px;font-size:.88rem;font-weight:650;background:var(--secondary-background-color,#eef4f7)}.ps-device-switch-state[data-state=on]{color:var(--ps-status-active,#174c45);background:var(--ps-status-active-bg,var(--ps-accent-soft,#bcebe2))}`);
    add('style',`.ps-device-frame>.ps-scene-card-head{display:grid;grid-template-columns:minmax(0,1fr) 44px;align-items:center;gap:.45rem;margin:-.35rem 0 .45rem;min-width:0}.ps-scene-card-head>h3{margin:0;min-width:0;overflow-wrap:anywhere}.ps-scene-card-head>.ps-scene-favorite-toggle{display:grid;place-items:center;box-sizing:border-box;width:44px;height:44px;min-width:44px;min-height:44px;margin:0;padding:0;border-radius:.6rem;border:1px solid transparent;background:transparent;color:var(--primary-text-color,#182c32);font-size:1.35rem;line-height:1;text-align:center}.ps-scene-card-head>.ps-scene-favorite-toggle[aria-pressed=true]{background:var(--ps-accent-soft,var(--secondary-background-color,#eef4f7));border:1px solid currentColor}.ps-scene-card-head>.ps-scene-favorite-toggle:focus-visible{outline:2px solid currentColor;outline-offset:-2px}`);
    add('style',`.ps-workspace-section[data-ps-section="scene-favorite"]{min-width:0;margin:1rem 0 1.2rem;padding-block-start:.8rem;border-block-start:1px solid var(--divider-color,#a9bbbd)}.ps-workspace-section[data-ps-section="scene-favorite"]>h2{margin:0 0 .25rem;font-size:1.04rem;line-height:1.3}.ps-workspace-section[data-ps-section="scene-favorite"]>.ps-scene-faves-hint{margin:0 0 .48rem;color:var(--secondary-text-color,#436168);font-size:.83rem;line-height:1.35;overflow-wrap:anywhere}.ps-workspace-section[data-ps-section="scene-favorite"]>.device-grid{grid-template-columns:repeat(auto-fill,minmax(min(100%,14rem),1fr));margin:.35rem 0 0;gap:.55rem}.ps-workspace-section[data-ps-section="scene-favorite"]>.device-grid>.ps-device-frame{padding:.75rem;min-width:0}.ps-workspace-section[data-ps-section="scene-favorite"] .ps-device-frame>.ps-scene-submit{max-width:100%;margin:0;white-space:normal;overflow-wrap:anywhere}`);
    add('style',`.ps-zone-jumps[hidden],.ps-zone-jumps li[hidden]{display:none!important}.ps-zone-jump-return[hidden]{display:none!important}.ps-zone-jump-return{min-height:44px;margin:0 0 .75rem}.ps-zone-jumps button{scroll-margin-block-start:1rem}.ps-zone-jumps ul{display:flex;flex-wrap:wrap;gap:.35rem;margin:.75rem 0;padding:0;list-style:none}.ps-zone-jumps button{min-height:44px;margin:0;padding:.3rem .6rem;border:1px solid var(--divider-color,#a9bbbd);background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135)}.ps-workspace-section h2,.ps-workspace-sensors summary{scroll-margin-block-start:1rem}.ps-workspace-section h2:focus-visible,.ps-workspace-sensors summary:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:.25rem}.ps-workspace-section{margin:1.1rem 0 1.4rem}.ps-workspace-section h2{margin:0 0 .45rem}.ps-workspace-section[hidden]{display:none!important}.ps-workspace-section[data-ps-section=end]{border-top:1px solid var(--divider-color,#a9bbbd);padding-top:.8rem}.ps-workspace-section[data-ps-section=end] p{color:var(--secondary-text-color,#436168)}.ps-action-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9.5rem),1fr));gap:.5rem}.ps-zone-action{min-width:0}.ps-zone-action button{margin:0 0 .35rem;padding:.65rem .75rem}.ps-zone-action button:first-of-type{width:100%;text-align:start}.ps-zone-action p:empty,.ps-device-note:empty{display:none}.ps-zone-action p{margin:0 0 .3rem;font-size:.84rem}`);
    add('style',`.stock-motion-history-map{margin:.65rem 0;padding:.6rem;border:1px dashed var(--divider-color,#9baeb9);border-radius:.6rem;color:var(--secondary-text-color,#436168)}
.stock-motion-history-map[hidden]{display:none}
.stock-motion-history-map figcaption{font-size:.82rem;margin-bottom:.3rem}
.stock-motion-map-names{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem;overflow-wrap:anywhere}
.stock-motion-map-names strong+strong{text-align:end}
.stock-motion-map-lanes>div{display:grid;align-items:center;text-align:center;min-height:1.55rem}
.stock-motion-map-lanes>div>*{grid-area:1/1}
.stock-motion-map-lanes svg{width:100%;height:14px}
.stock-motion-map-lanes b{justify-self:center;padding:0 .45rem;border:1px solid currentColor;border-radius:.75rem;background:var(--card-background-color,var(--ps-bg,#fff));font-variant-numeric:tabular-nums}
`);
    add('style',`.ps-legacy-motion .stock-motion-directions{margin:.65rem 0}.ps-legacy-motion .stock-motion-directions label{display:block;margin:.35rem 0}.ps-legacy-motion .stock-motion-directions select{max-inline-size:100%}.ps-legacy-motion .stock-motion-direction-pairs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.5rem;padding:0;list-style:none}.ps-legacy-motion .stock-motion-direction-pairs li{display:grid;min-inline-size:0;gap:.45rem;padding:.65rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.6rem;overflow-wrap:anywhere}.ps-legacy-motion .stock-motion-direction-pairs[hidden]{display:none}.ps-legacy-motion .stock-motion-direction-pairs li>span{display:flex;flex-wrap:wrap;gap:.4rem}`);
    add('style',`.ps-scene-confirm{display:flex;flex-wrap:wrap;gap:.45rem;margin-top:.55rem;padding:.45rem 0 0;border-top:1px solid var(--divider-color,#9baeb9)}.ps-scene-confirm button{min-height:44px;margin:0;padding:.4rem .65rem}.ps-scene-preview,.ps-scene-confirm .ps-scene-cancel{border:1px solid var(--divider-color,#9baeb9);background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135);box-shadow:none}.ps-scene-confirm .ps-scene-submit{font-weight:750}`);
    add('style',`.ps-editor-jumps~h2{scroll-margin-block-start:1rem}.ps-editor-jumps~h2:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:.25rem}`);
    add('style',`.ps-editor-scene-group{margin:.65rem 0 1rem}.ps-editor-scene-scope{margin:.25rem 0 .45rem;font-weight:650;color:var(--secondary-text-color,#436168)}`);
    add('style',`.ps-editor-notice{margin:.65rem 0 1rem;padding:.7rem .85rem;border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-panel,1rem);background:var(--card-background-color,#fff);overflow-wrap:anywhere}.ps-editor-notice p{margin:.25rem 0 0;color:var(--secondary-text-color,#436168)}.ps-editor-notice[data-notice=unavailable]{border-inline-start:4px solid var(--ps-status-info,#3882a8)}.ps-editor-notice button{min-height:44px;margin:.5rem 0 0}`);
    add('style',`.ps-rule-enabled[data-ps-rule-enabled][data-state]{color:var(--primary-text-color,#153135);background:var(--secondary-background-color,#eef4f7);max-width:100%;overflow-wrap:anywhere}.ps-rule-enabled[data-ps-rule-enabled][data-state=unknown]{border-style:dashed;color:var(--secondary-text-color,#436168)}`);
    add('style',`.ps-rule-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:.2rem .65rem}.ps-rule-head h3{min-width:0;overflow-wrap:anywhere}.ps-rule-enabled{display:inline-block;border:1px solid var(--divider-color,#9baeb9);border-radius:1rem;padding:.1rem .5rem;font-size:.8rem;font-weight:650;color:var(--secondary-text-color,#436168);background:var(--secondary-background-color,#eef4f7)}.ps-rule-enabled[data-state=on]{color:var(--ps-status-active,#174c45);background:var(--ps-status-active-bg,var(--ps-accent-soft,#bcebe2))}`);
    add('style',`.zone-rule-search{margin:.75rem 0}.zone-rule-search label{display:grid;gap:.3rem}.zone-rule-search input{font:inherit;min-height:44px;width:100%;box-sizing:border-box;padding:.45rem .65rem;border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-panel,1rem);color:var(--primary-text-color,#153135);background:var(--card-background-color,#fff)}.zone-rule-search p{margin:.35rem 0}.ps-rule-search-actions{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.3rem .6rem}.ps-rule-search-actions button{margin:0}.ps-rule-search-actions [hidden],.ps-editor-leave[hidden],.ps-editor-leave [hidden]{display:none!important}.ps-editor-leave{margin:.65rem 0;padding:.6rem .75rem;border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-panel,1rem);background:var(--card-background-color,#fff)}.ps-editor-leave p{margin:0 0 .4rem}.ps-editor-leave button{margin:.15rem .35rem .15rem 0}.zone-rule-card{border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-panel,1rem);margin:.9rem 0;padding:var(--ps-pad,.75rem);background:var(--card-background-color,#fff)}.zone-rule-card h3{margin:.25rem 0 .65rem}.ps-rule-filter-draft,.ps-rule-draft-status{margin:.1rem 0 .65rem;padding:.3rem .5rem;border-inline-start:3px solid var(--ps-status-info,#3882a8);border-radius:.35rem;background:var(--secondary-background-color,#eef4f7);color:var(--primary-text-color,#153135);font-size:.875rem;overflow-wrap:anywhere}.zone-rule-card[data-rule-mode=yaml]>.zone-rule-chain,.zone-rule-card[data-rule-mode=yaml]>details:not(.zone-yaml-mode){display:none}.zone-rule-chain{list-style:none;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--ps-chain-gap,1.25rem)}.zone-rule-chain>li{min-width:0;overflow-wrap:anywhere;border-inline-start:4px solid var(--ps-status-info,#3882a8);border-radius:.5rem;padding:.45rem;background:var(--secondary-background-color,#eef4f7);position:relative}.zone-rule-chain>.zone-chain-rule{border-color:var(--ps-path-rule,#7670ca)}.zone-rule-chain>.zone-chain-output{border-color:var(--ps-status-active,#40826f)}.zone-rule-chain>li+li:before{content:'→';position:absolute;inset-inline-end:calc(100% + 4px);top:50%;transform:translateY(-50%);width:var(--ps-chain-gap,1.25rem);text-align:center;line-height:1;pointer-events:none;color:var(--primary-text-color,#153135)}.zone-rule-chain ul{padding-inline-start:1rem;margin:.2rem 0}.zone-rule-brain-link{display:block;max-width:100%;margin:.45rem 0;white-space:normal;overflow-wrap:anywhere}.zone-rule-card details{padding:.35rem 0}.zone-rule-card input,.zone-rule-card select{min-height:44px;font:inherit;width:auto;max-width:100%}@media(max-width:540px){.zone-rule-chain{grid-template-columns:minmax(0,1fr)}.zone-rule-chain>li+li:before{content:'↓';top:auto;bottom:calc(100% + .1rem);inset-inline-start:.35rem;inset-inline-end:auto;transform:none;width:auto}}`);
    if(!this.embedded&&!this.dialog){
      if(this.workspace&&!this.offline){
        const nav=add('nav','');nav.className='shell-nav';nav.setAttribute('aria-label','PilotSuite');
        for(const [caption,id] of [['Zonen','zones'],['3D-Brain','brain'],['Automationen und Szenen','rules'],['Styx · Zonenauskunft','styx'],...(this.nativeZoneEditorAvailable()?[['Zonen-Editor','editor']]:[]),['Einstellungen','settings']]){
          const item=document.createElement('button');item.type='button';item.textContent=caption;
          item.setAttribute('aria-pressed',String((this.nativeView??'zones')===id));
          item.onclick=()=>{
            if(!item.isConnected||this.offline)return;
            this.openView(id);
          };
          nav.append(item);
        }
        for(const [caption,id] of [['Dokumentation','pilotsuite-dokumentation'],['Swagger','pilotsuite-swagger']]){
          if(this.ha?.user?.is_admin!==true||this.ha.panels?.[id]?.url_path!==id)continue;
          const link=document.createElement('a');link.textContent=caption;link.href='/'+id;
          link.onclick=event=>this.keepUtilityReturn(event,'/'+id);
          link.style.cssText='display:inline-flex;align-items:center;min-height:44px;padding-inline:.65rem';
          nav.append(link);
        }
        add('style','.shell-nav{display:flex;gap:.4rem;flex-wrap:wrap; margin-bottom:.8rem}.shell-nav button{margin:0;min-height:44px;padding:.45rem .65rem}.shell-nav button[aria-pressed=true]{background:var(--primary-color,#006c61);color:var(--text-primary-color,#fff)}form label,form input{display:block;width:100%;box-sizing:border-box}form input{padding:.65rem;font:inherit}');
        add('style',`.shell-nav>button[aria-pressed]{position:relative;max-width:100%;white-space:normal;overflow-wrap:anywhere}.shell-nav>button[aria-pressed=true]:after{content:'';position:absolute;inset:auto auto .26rem 50%;transform:translateX(-50%);width:min(50%,1.4rem);height:2px;border-radius:1px;background:currentColor;pointer-events:none}`);
      }
      const apps=Object.values(this.ha?.panels??{}).filter(panel=>panel?.component_name==='app'&&
        typeof panel.config?.addon==='string'&&/^[a-z0-9]+_pilotsuite$/.test(panel.config.addon)&&panel.url_path===panel.config.addon);
      // The canonical native panel uses the current HA session. Avoid a
      // switch to a different authenticated surface from every native screen.
      const nativePrimary=this.ha?.panels?.['pilotsuite-zone']?.title==='PilotSuite';
      if(apps.length===1&&!nativePrimary){
        const back=add('a','PilotSuite-Add-on separat öffnen');
        back.href='/'+apps[0].url_path;back.rel='noreferrer';
        back.style.cssText='display:flex;align-items:center;min-height:44px;margin-block-end:6px;color:var(--primary-text-color,#153135);font-weight:650;text-underline-offset:3px';
      }
      if(this.workspace&&!this.nativeView&&this.anchor&&this.zoneMenuRows?.length&&!this.offline){
        const menu=add('details','');menu.className='zone-menu';
        const opener=document.createElement('summary');opener.textContent='Habitus-Zonen wechseln';
        const nav=document.createElement('nav');nav.setAttribute('aria-label','Andere Habitus-Zone öffnen');
        menu.append(opener,nav);
        for(const row of this.zoneMenuRows){
          if(row.anchor===this.anchor)continue;
          const item=document.createElement('button');item.type='button';item.textContent=row.name;
          item.onclick=()=>{if(item.isConnected&&!this.offline){this.selectWorkspaceLocation(row.anchor);}};
          nav.append(item);
        }
      }
    }
    if(this.embedded?.inline){
      add('style',`:host{box-sizing:border-box;min-width:0;width:100%;margin:0;padding:1rem;border:1px solid var(--divider-color,#a9bbbd);border-radius:var(--ps-radius-panel,1rem);background:var(--card-background-color,#fff);display:flex;flex-direction:column;gap:.45rem}h2{font-size:1.04rem;line-height:1.25;margin:0}.device-kind{font-size:.72rem;letter-spacing:.08em;text-transform:uppercase}.device-state{display:flex;align-items:center;gap:.45rem;width:fit-content;padding:.15rem .55rem;border-radius:20px;font-size:.88rem;font-weight:650;background:var(--secondary-background-color,#eef4f7)}.device-state:before{content:'';border-radius:50%;width:.5rem;height:.5rem;background:currentColor}.device-state[data-state=on]{color:var(--ps-status-active,#174c45);background:var(--ps-status-active-bg,var(--ps-accent-soft,#bcebe2))}.device-controls[hidden],.dim-level[hidden]{display:none!important}.device-controls{display:flex;flex-wrap:wrap;gap:.4rem}.device-controls button{min-height:44px;margin:0;padding:.48rem .7rem}
      .device-controls button[data-device-command]:not([data-primary=true]){background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135);border:1px solid var(--divider-color,#a9bbbd);box-shadow:none}
      .device-controls button[data-primary=true]{font-weight:750}
      .device-controls button[data-device-undo],.device-controls button[data-device-refresh]{background:transparent;color:var(--secondary-text-color,#3c5a5c);box-shadow:none;font-size:.81rem;text-decoration:underline;text-underline-offset:.2rem;padding-inline:.35rem}
      .device-note{margin:0;font-size:.84rem;color:var(--secondary-text-color,#3c5a5c)}.dim-level{margin:.35rem 0 0}.dim-level input{height:44px}`);
      const kind=add('small',this.scope?.entity?.startsWith('light.')?'Licht':'Schalter');kind.className='device-kind';
      add('h2',title);
      const note=add('p',text);note.className='device-note';note.setAttribute('role','status');
      const controls=add('div','');controls.className='device-controls';
      return (caption,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=caption;controls.append(b);b.onclick=()=>{if(!b.isConnected||b.disabled)return;b.disabled=true;fn();};return b;};

    }
    if(!shellHeading){
      add('small',this.dialog?'PILOTSUITE  /  NUR LESEN':this.workspace?'PILOTSUITE  /  HABITUS-ZONEN':'PILOTSUITE  /  EINZELGERÄT');
      add('h1',title);
    }
    if(text||!shellHeading)add('p',text).setAttribute('role','status');
    return (caption,fn)=>{const b=add('button',caption);b.onclick=()=>{if(!b.isConnected||b.disabled)return;b.disabled=true;fn()};return b};
  }
  async call(op,data,timeoutMs=13000){
    let timer;
    try{return await Promise.race([
      this.ha.callWS({type:'pilotsuite_single_action/'+op,...data}),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),timeoutMs);}),
    ]);}finally{clearTimeout(timer);}
  }
  observeWorkspaceRegistryLabels(before,after){
    // Native frontend supplies authenticated EntityRegistryDisplayEntry objects
    // with labels. Never infer assignments from this data; re-read workspace.
    if(!this.workspace||this.nativeView||this.offline||!before||!after||before===after||
       typeof before!=='object'||typeof after!=='object'||Array.isArray(before)||Array.isArray(after))return;
    const labels=row=>Array.isArray(row?.labels)?row.labels.filter(id=>typeof id==='string').sort():[];
    const anchor=this.anchor,scope=this.workspaceLabelScope;
    const candidateTags=new Set([...labels(before[anchor]),...labels(after[anchor])].filter(id=>id!=='habitus_zone'));
    const keys=new Set([...Object.keys(before),...Object.keys(after)]);
    if(![...keys].some(key=>{
      const old=labels(before[key]),next=labels(after[key]);
      if(JSON.stringify(old)===JSON.stringify(next))return false;
      if(key===anchor||scope?.has(key))return true;
      if(!anchor)return key.startsWith('binary_sensor.')&&[...old,...next].includes('habitus_zone');
      // Client registry data is only an invalidation hint. Possible new
      // members are fetched from the server with the unchanged native scope.
      return [...old,...next].some(id=>candidateTags.has(id));
    }))return;
    this.workspaceLabelPending={seq:this.seq,anchor:this.anchor,room:this.room,actor:this.ha.user?.id,connection:this.connection};
    this.queueWorkspaceLabelRefresh();
  }
  queueWorkspaceLabelRefresh(){
    const pending=this.workspaceLabelPending;
    const ready=()=>pending&&this.workspaceLabelPending===pending&&this.workspace&&
      !this.nativeView&&!this.offline&&this.isConnected&&this.seq===pending.seq&&this.workspaceLabelReady===pending.seq&&
      this.anchor===pending.anchor&&this.room===pending.room&&this.ha.user?.id===pending.actor&&
      this.connection===pending.connection&&!this.workspaceLabelInteracted&&!this.shadowRoot.activeElement;
    if(!ready())return;
    clearTimeout(this.workspaceLabelTimer);
    this.workspaceLabelTimer=setTimeout(()=>{if(ready())this.showWorkspace();},220);
  }
  queueDeviceRefresh(){
    const tile=this.deviceTile;
    if(!tile||!tile.dirty||!tile.current||this.offline||!this.isConnected||this.shadowRoot.activeElement)return;
    clearTimeout(this.deviceRefresh);
    this.deviceRefresh=setTimeout(()=>{
      if(this.deviceTile===tile&&tile.dirty&&tile.current&&!this.shadowRoot.activeElement&&!this.offline&&this.isConnected)
        this.read(undefined,undefined,tile.feedback);
    },180);
  }
  deviceObservation(entity){
    const row=this.ha.states?.[entity],state=row?.state;
    if(state==='unavailable')return {current:false,state,text:'Nicht erreichbar'};
    if((state!=='on'&&state!=='off')||row.attributes?.restored||row.attributes?.assumed_state)
      return {current:false,state:'unknown',text:'Status unbekannt'};
    const level=row.attributes?.brightness;
    const pct=state==='on'&&Number.isInteger(level)&&level>=0&&level<=255
      ? ' · '+Math.round(level*100/255)+' %':'';
    return {current:true,state,text:(state==='on'?'Ein':'Aus')+pct,updated:row.last_updated};
  }
  mountDeviceTile(entity,feedback,observation,needsRead=false){
    const note=this.shadowRoot.querySelector('.device-note'),badge=document.createElement('span');
    badge.className='device-state';note.before(badge);note.hidden=!note.textContent;
    this.deviceTile={entity,badge,feedback,observedAt:observation.updated,current:observation.current,
      blocked:needsRead,dirty:false};
    this.syncDeviceTile();
  }
  syncDeviceTile(){
    const tile=this.deviceTile;
    if(!tile||this.offline||tile.entity!==this.scope?.entity)return;
    const {state,text,current,updated}=this.deviceObservation(tile.entity);
    if(tile.badge.textContent!==text){tile.badge.textContent=text;tile.badge.setAttribute('aria-label','Gerätezustand: '+text);}
    tile.badge.dataset.state=state;
    // A disconnected or assumed state must not leave the old controls active.
    // Reconnected controls require a fresh authorized inspection.
    if(!current){tile.blocked=true;clearTimeout(this.deviceRefresh);}
    for(const node of this.shadowRoot.querySelectorAll('.device-controls,.dim-level'))node.hidden=tile.blocked;
    if(tile.current!==current||tile.observedAt!==updated){
      tile.current=current;tile.observedAt=updated;tile.dirty=true;this.queueDeviceRefresh();
    }
    const primary=!tile.blocked&&!tile.dirty?(state==='on'?'turn_off':state==='off'?'turn_on':null):null;
    for(const control of this.shadowRoot.querySelectorAll('[data-device-command]')){
      const value=String(control.dataset.deviceCommand===primary);
      if(control.dataset.primary!==value)control.dataset.primary=value;
    }
  }
  ordinaryDevice(entity=this.scope?.entity){return /^(light|switch)\./.test(entity||'')}
  async inspectOrdinary(scope,seq,receipt,prior){
    // A native entity may publish its new state after confirm returns.
    // Wait only on re-inspections: never retry a preview, proof or write.
    let latest=await this.call('inspect',scope,2500);
    if(!receipt?.context||receipt.status!=='submitted'||latest.aggregate)return latest;
    for(const delay of [220,480]){
      if(seq!==this.seq||this.offline||scope!==this.scope||latest.revision!==prior.revision)return latest;
      const expected=prior.action==='set_brightness'?
        latest.value==='on'&&latest.brightness===Math.round(prior.amount*255/100):
        latest.value===(prior.action==='turn_on'?'on':'off');
      if(latest.context===receipt.context&&expected)return latest;
      await new Promise(resolve=>setTimeout(resolve,delay));
      if(seq!==this.seq||this.offline||scope!==this.scope)return latest;
      try{latest=await this.call('inspect',scope,850);}catch{break;}
    }
    return latest;
  }
  async read(receipt,prior,preservedFeedback){
    const seq=++this.seq,scope=this.scope,everyday=this.ordinaryDevice();this.draw(this.embedded?.name||prior?.name||'Gerätestatus',receipt?'Auftrag übergeben. Zustand wird separat gelesen …':'Zustand und Rechte werden geprüft …');
    try{
      const d=await (everyday?this.inspectOrdinary(scope,seq,receipt,prior):this.call('inspect',scope));if(seq!==this.seq)return;
      const stateName=d.entity.startsWith('input_number.')?[d.value,d.unit].filter(Boolean).join(' '):({on:'Ein',off:'Aus',playing:'Wiedergabe',paused:'Pausiert',idle:'Bereit'})[d.value]||d.value;
      const level=d.brightness;
      const state=d.value==='on'&&Number.isInteger(level)&&level>=0&&level<=255
        ? `${stateName} · ${Math.round(level*100/255)} %` : stateName;
      this.last=`${d.zone} · ${d.entity} · ${state}`;
      const same=receipt&&receipt.status==='submitted'&&receipt.context&&d.context===receipt.context&&d.revision===prior.revision;
      const numeric=prior?.amount!==undefined;
      const helperUnits={set_minutes:'min',set_lux:'lx',set_percent:'%'};
      const changedHelper=Object.hasOwn(helperUnits,prior?.action);
      const matched=!d.aggregate&&same&&(numeric?receipt.amount===prior.amount&&(changedHelper?
          Number(d.value)===prior.amount:d.value==='on'&&level===Math.round(prior.amount*255/100)):
          d.value===(prior.action==='turn_on'?'on':'off'));
      const target=numeric?`${receipt?.status==='submitted'?'Auftrag angenommen. ':'Auftrag unklar. '}Soll ${prior.amount}${changedHelper?` ${helperUnits[prior.action]}`:` % (${Math.round(prior.amount*255/100)}/255)`}. `:'';
      const rule=d.rule_parameter;
      const linked=rule&&typeof rule.label==='string'&&typeof rule.entity==='string'&&rule.entity.startsWith('automation.')
        ?` Regel: ${rule.label}. Der Wert liegt im vorhandenen Helfer.`:'';
      const msg=receipt?(d.aggregate?'Gruppenstatus gelesen; einzelne Leuchten nicht bestätigt. Kein erneuter Befehl. ':
        matched?(changedHelper?'Helferwert aus Home Assistant bestätigt. Regel unverändert. ':'Zustand im Auftragskontext bestätigt. '):'Wirkung nicht bestätigt. Kein erneuter Befehl. '):'';
      const actions=Array.isArray(d.actions)?d.actions:(d.action?[d.action]:[]);
      const feedback=prior?.lightUndo&&receipt?(matched?'Leuchte ausgeschaltet.':'Rücknahme nicht bestätigt. Kein erneuter Befehl.'):
        receipt?(everyday?'':'Letzter Auftrag: '+msg.trim()):preservedFeedback;
      const btn=this.draw(d.name,this.embedded?.inline?
        [!actions.length&&!d.parameter?'Nur lesen.':'',feedback].filter(Boolean).join(' '):
        `${d.zone} · ${d.entity} · ${state}.${linked} ${target}${everyday?feedback||'':msg||preservedFeedback||''}${actions.length||d.parameter?'':'Keine Freigabe oder passende Funktion für diese Aktion.'}`);
      if(!receipt||everyday)for(const [action,label] of [['turn_on','Einschalten'],['turn_off','Ausschalten']]){
        const direction=d.value==='on'?'turn_off':d.value==='off'?'turn_on':null;
        if(actions.includes(action)&&(!everyday||direction===action)){
          const ordinary=/^(light|switch)\./.test(d.entity);
          const button=btn(label+(ordinary?'':' prüfen'),()=>this[ordinary?'ordinary':'preview']({...d,action}));
          if(this.embedded?.inline&&ordinary)button.dataset.deviceCommand=action;
        }
      }
      if(d.parameter==='set_brightness'&&(!receipt||everyday)){
        const [min,max,step]=d.bounds;
        const label=document.createElement('label'), output=document.createElement('span'), input=document.createElement('input');
        label.className='dim-level';label.textContent='Helligkeit · ';
        Object.assign(input,{type:'range',min,max,step,value:Math.round(level*100/255)});
        input.setAttribute('aria-label','Helligkeit');
        const show=()=>{output.textContent=`${input.valueAsNumber} %`;};
        show();input.addEventListener('input',show);
        input.addEventListener('change',()=>{
          if(!input.isConnected||input.disabled||seq!==this.seq||this.offline||!input.checkValidity()||
             input.valueAsNumber===Math.round(level*100/255))return;
          input.disabled=true;this.ordinary({...d,action:'set_brightness',amount:input.valueAsNumber});
        });
        label.append(output,input);this.shadowRoot.append(label);
      }else if(d.parameter&&!receipt){
        const minutes=d.parameter==='set_minutes',lux=d.parameter==='set_lux',percent=d.parameter==='set_percent',unit=helperUnits[d.parameter]||'%';
        const [min,max,step]=d.bounds;
        const label=document.createElement('label'),input=document.createElement('input');
        label.style.display='block';label.style.margin='16px 0 6px';
        label.textContent=`${minutes?'Gemeinsame Minutenbasis':lux?'Vorhandene Lux-Grenze':percent?'Ausleuchtungsziel':'Helligkeit'} · ${min}–${max} ${unit} · Schritt ${step} `;
        Object.assign(input,{type:'number',min,max,step,required:true,value:minutes||lux||percent?Number(d.value):Math.round(level*100/255)});
        input.style.cssText='font:inherit;width:6em;padding:12px;border-radius:8px;display:block;margin-top:8px';
        label.append(input);this.shadowRoot.append(label);
        const preview=amount=>this[d.parameter==='set_brightness'?'ordinary':'preview']({...d,action:d.parameter,amount,undo:false});
        btn(minutes?'Minutenbasis prüfen':lux?'Lux-Grenze prüfen':percent?'Ausleuchtungsziel prüfen':'Helligkeit einstellen',()=>{
          if(input.reportValidity())preview(input.valueAsNumber);
          else label.nextElementSibling.disabled=false;
        });
      }
      if(matched&&prior?.action==='turn_on'&&d.entity===scope.entity&&d.entity.startsWith('light.')&&
         actions.includes('turn_off')&&typeof receipt.undo_candidate==='string'&&
         /^[A-Za-z0-9_-]{32}$/.test(receipt.undo_candidate)&&!this.offline){
        const undo=btn('Einschalten rückgängig machen',()=>this.previewLightUndo(d,receipt.undo_candidate));
        if(undo){undo.dataset.deviceUndo='';setTimeout(()=>undo.remove(),120000);}
      }
      if(Number.isInteger(d.undo)&&(!receipt||matched))btn('Rücknahme prüfen',()=>this.preview({...d,action:d.parameter,amount:d.undo,undo:true}));
      const review=d.review_parameter;
      if(!receipt&&!d.parameter&&this.ha.user?.is_admin&&d.entity.startsWith('input_number.')&&
          typeof d.registry_id==='string'&&typeof review?.rule==='string'&&Object.hasOwn(helperUnits,review.action)){
        btn('Helfer für mich freigeben',()=>this.previewParameterGrant(d,review));
      }
      if(!everyday)btn('Zustand neu lesen',()=>this.read());
      if(this.embedded?.inline)this.mountDeviceTile(d.entity,feedback,this.deviceObservation(d.entity));
    }catch{
      if(seq!==this.seq)return;
      const entity=this.scope?.entity,observation=this.deviceObservation(entity);
      if(everyday){
        const feedback=preservedFeedback||'Bedienung gerade nicht verfügbar.';
        this.draw(this.embedded?.name||prior?.name||'Gerät',feedback);
        if(this.embedded?.inline)this.mountDeviceTile(entity,feedback,observation,true);
      }else this.failure(receipt?'Wirkung unklar.':'Gerät offline, nicht zugeordnet oder nicht lesbar.');
    }
  }
  failure(text){this.last=null;this.draw('Keine Bestätigung',text+' Es wird nichts automatisch wiederholt.')('Zustand neu lesen',()=>this.read())}
  previewParameterGrant(d,review){
    const seq=++this.seq;
    const user=this.ha.user?.id,scope=this.scope;
    const button=this.draw('Helfer freigeben',`${d.zone} · ${d.name} · Regel: ${review.rule}. Nur für dein Konto. Der aktuelle Wert ändert sich dadurch nicht.`);
    button('Freigabe bestätigen',async()=>{
      if(seq!==this.seq||this.offline||!this.ha.user?.is_admin||this.ha.user.id!==user)return;
      const send=++this.seq;this.draw(d.name,'Freigabe wird geprüft …');
      try{
        await this.call('change',{operation:'grant',user_id:user,zone_id:scope.anchor,member_id:scope.entity,
          registry_id:d.registry_id,binding_revision:d.revision,action:review.action});
        if(send===this.seq)await this.read();
      }catch{if(send===this.seq)this.failure('Freigabe abgelehnt oder nicht bestätigt.')}
    });
    button('Abbrechen',()=>this.read());
  }
  async ordinary(d){
    const scope=this.scope,{action,revision,reported}=d,observation=this.deviceObservation(scope.entity);
    if(this.offline||(this.embedded?.inline&&(!observation.current||this.deviceTile?.blocked))
        ||!['turn_on','turn_off','set_brightness'].includes(action)
        ||!this.ordinaryDevice()||(action==='set_brightness'&&!scope.entity.startsWith('light.')))return;
    const seq=++this.seq;this.draw(d.name,'Auftrag wird übergeben …');
    try{
      const dim=action==='set_brightness';
      const {proof}=await this.call(dim?'parameter':'preview',{...scope,action,revision,reported,
        ...(dim?{amount:d.amount,undo:false}:{})});
      if(seq!==this.seq||this.offline||scope!==this.scope)return;
      const receipt=await this.call('confirm',{proof});
      if(seq===this.seq)await this.read(receipt,d);
    }catch(err){
      if(seq===this.seq){
        const feedback=err.code==='refused'?'Schalten derzeit nicht möglich.':
          'Keine Rückmeldung zum Schaltbefehl.';
        await this.read(undefined,d,feedback);
      }
    }
  }
  async previewLightUndo(d,candidate){
    const scope=this.scope,connection=this.connection,actor=this.ha.user?.id,seq=++this.seq;
    const active=n=>n===this.seq&&this.isConnected&&!this.offline&&scope===this.scope&&
      !!actor&&actor===this.ha.user?.id&&connection===this.connection;
    const unavailable='Rücknahme nicht mehr möglich. Zustand oder Berechtigung haben sich möglicherweise geändert.';
    this.draw(d.name,'Rücknahme wird geprüft …');
    try{
      const result=await this.call('light_undo_preview',{...scope,candidate});
      if(!active(seq))return;
      if(result?.action!=='turn_off'||typeof result.proof!=='string'||result.seconds!==10){
        await this.read(undefined,d,unavailable);return;
      }
      const btn=this.draw(d.name,'Ein → Aus. Schaltet nur diese Leuchte aus. Vorschau 10 Sekunden gültig.');
      const timer=setTimeout(()=>{if(active(seq))this.read(undefined,d,'Rücknahmevorschau abgelaufen.');},10000);
      btn('Ausschalten bestätigen',async()=>{
        if(!active(seq))return;
        clearTimeout(timer);
        const send=++this.seq;this.draw(d.name,'Rücknahme wird übergeben …');
        try{
          const receipt=await this.call('confirm',{proof:result.proof});
          if(!active(send))return;
          await this.read(receipt?.status==='submitted'?receipt:undefined,{...d,action:'turn_off',lightUndo:true},
            'Rücknahme nicht bestätigt. Kein erneuter Befehl.');
        }catch(error){
          if(active(send))await this.read(undefined,d,error?.code==='refused'?unavailable:
            'Keine Rückmeldung zur Rücknahme. Kein erneuter Befehl.');
        }
      });
      btn('Abbrechen',()=>{clearTimeout(timer);if(active(seq))this.read();});
    }catch{if(active(seq))await this.read(undefined,d,unavailable);}
  }
  async preview(d){
    const seq=++this.seq;const {action,revision,reported}=d;
    try{
      const param=d.amount!==undefined;
      const {proof}=await this.call(param?'parameter':'preview',{...this.scope,action,revision,reported,...(param?{amount:d.amount,undo:!!d.undo}:{})});if(seq!==this.seq)return;
      const text=action==='set_minutes'?`${Number(d.value)} min → ${d.amount} min. Gemeinsame Basis für mehrere Regelzweige, keine feste Laufzeit`:
        action==='set_lux'?`${Number(d.value)} lx → ${d.amount} lx. Setzt nur den vorhandenen Helferwert; Automationen können darauf reagieren`:
        action==='set_percent'?`${Number(d.value)} % → ${d.amount} %. Die bestehende Lichtregel kann sofort neu auswerten`:
        action==='set_brightness'?`${Math.round(d.brightness*100/255)} % → ${d.amount} % (${Math.round(d.amount*255/100)}/255)`:
        action==='turn_on'?'Einschalten':'Ausschalten';
      const btn=this.draw(d.undo?'Rücknahme bestätigen':'Aktion bestätigen',`${d.zone} · ${d.name} (${d.entity}) · ${text}. Nur dieses Ziel. Gültig für 10 Sekunden.`);
      btn(action==='set_percent'?'Wert speichern':'Jetzt bestätigen',async()=>{
        if(seq!==this.seq)return;const send=++this.seq;this.draw(d.name,'Bestätigung wird geprüft …');
        try{const receipt=await this.call('confirm',{proof});if(send===this.seq)await this.read(receipt,d)}
        catch(err){if(send===this.seq)this.failure(err.code==='refused'?'Abgelehnt oder veraltet.':'Auftragsstatus unklar.')}
      });
      btn('Abbrechen',()=>this.read());
      setTimeout(()=>{if(seq===this.seq){this.seq++;this.failure('Vorschau abgelaufen.')}},10000);
    }catch{if(seq===this.seq)this.failure('Zuordnung, Zustand oder Freigabe geändert.')}
  }
}
if(!customElements.get('ps-zone-action'))customElements.define('ps-zone-action',PilotSuiteAction);
