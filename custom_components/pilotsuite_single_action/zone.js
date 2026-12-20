/* Native Home Assistant panel: only hass.callWS, never app/service credentials. */
const PILOT_STATIC_STYLES=new Map();
class PilotSuiteAction extends HTMLElement {
  constructor(){super(); this.attachShadow({mode:'open'}); this.seq=0;
    this.shadowRoot.addEventListener('focusout',()=>queueMicrotask(()=>this.queueDeviceRefresh()));}
  set hass(hass){
    if(this.ha?.user?.id!==hass.user?.id){
      this.zoneMenuRows=null;this.nativeView=null;this.room=null;this.settingsAnchor=null;this.zoneSearchQuery='';this.zonePresenceOnly=false;
    }
    this.ha=hass;this.start();this.brainSensorFeed?.(hass.states);
    this.syncDeviceTile();
    this.syncWorkspacePresence();
    for(const value of this.shadowRoot.querySelectorAll('[data-ps-sensor-reading]'))value.syncReading(hass.states);
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-soundcloud]'))node.syncState?.(hass.states);
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-rule-enabled]'))node.syncState?.(hass.states);
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-light-preference]'))node.syncState?.(hass.states);
    for(const control of this.shadowRoot.querySelectorAll('ps-zone-action'))control.hass=hass;
    for(const card of this.shadowRoot.querySelectorAll('[data-ps-thermostat]'))card.hass=hass;
    for(const card of this.shadowRoot.querySelectorAll('[data-ps-climate-card]'))card.syncState?.(hass.states);
    for(const card of this.shadowRoot.querySelectorAll('[data-ps-vacuum-card]'))card.syncState?.(hass.states);
  }
  set route(route){this.start()}
  connectedCallback(){this.start()}
  disconnectedCallback(){clearTimeout(this.deviceRefresh);this.yamlReturnCleanup?.();this.disposeBrain?.();this.disposeBrain=null;this.stopDialog();this.seq++;this.key=null;this.last=null;this.unwatch()}
  unwatch(){
    if(!this.connection)return;
    this.connection.removeEventListener('disconnected',this.lost);
    this.connection.removeEventListener('ready',this.ready);
    this.connection=null;
  }
  watch(connection){
    if(connection===this.connection)return;
    this.unwatch();this.connection=connection;this.key=null;this.zoneMenuRows=null;
    this.lost=()=>{
      if(this.connection!==connection)return;
      this.zoneMenuRows=null;
      if(this.endInFlight)this.endOutcomeUnknown=true;
      this.endInFlight=false;
      clearTimeout(this.deviceRefresh);this.stopDialog();this.seq++;this.offline=true;
      this.draw('Verbindung getrennt',this.endOutcomeUnknown?'Voriger Skriptaufruf nicht bestätigt. Kein erneuter Aufruf.':
        this.last?`Zuletzt bekannt: ${this.last}. Kein aktueller Nachweis.`:'Kein aktueller Nachweis.');
    };
    this.ready=()=>{
      if(this.connection!==connection||!this.offline)return;
      this.offline=false;
      if(this.workspace){this.openView(this.nativeView);return}
      if(this.dialog){this.draw('Styx','Bitte stelle die Frage nach dem Verbindungswechsel erneut.');return}this.read();
    };
    connection.addEventListener('disconnected',this.lost);
    connection.addEventListener('ready',this.ready);
    this.offline=!connection.connected;
  }
  start(){
    if(!this.isConnected||!this.ha)return;
    this.watch(this.ha.connection);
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
      if(this.offline)this.lost();else this.showWorkspace();return;
    }
    const key=JSON.stringify([anchor,entity,this.ha.user?.id]);
    if(this.key===key)return;
    this.last=null;this.key=key;this.scope={anchor,entity};
    if(this.offline)this.lost();else this.read();
  }
  setNativeWorkspaceView(view){
    const previous=this.nativeView??'zones';
    this.nativeView=view==='zones'?null:view;
    if(previous!==view&&!this.embedded&&this.isConnected&&typeof CustomEvent==='function')
      this.dispatchEvent(new CustomEvent('ps-native-workspace-view',{detail:view}));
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
    this.shadowRoot.querySelector('[data-ps-zone-overview]')?.applyPresenceFilter?.();
  }
  workspacePresence(anchor){
    const status=document.createElement('span');
    status.className='ps-zone-presence';status.dataset.psPresenceAnchor=anchor;
    return status;
  }
  mountWorkspaceReading(node,row,{metric=false,stampNode=null}={}){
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
  workspaceZoneCards(rows,{onSelect=null}={}){
    const overview=!onSelect;
    const entries=[];
    const list=document.createElement('ul');list.className='ps-zone-list';
    list.setAttribute('aria-label','Habitus-Zonen');list.dataset.psZoneOverview='';
    for(const row of rows){
      const entry=document.createElement('li'), card=document.createElement('button'),
        title=document.createElement('strong'), arrow=document.createElement('span');
      card.type='button';title.textContent=row.name;arrow.textContent='›';
      arrow.className='ps-zone-chevron';arrow.setAttribute('aria-hidden','true');
      const presence=this.workspacePresence(row.anchor);
      card.append(title,presence,arrow);
      card.onclick=()=>{if(!card.isConnected||this.offline)return;(onSelect??(anchor=>this.selectWorkspaceLocation(anchor)))(row.anchor);};
      entry.append(card);list.append(entry);entries.push({entry,presence,name:this.workspaceSearchKey(row.name)});
    }
    if(entries.length>4){
      const search=document.createElement('div'),label=document.createElement('label'),input=document.createElement('input'),
        actions=document.createElement('div'),clear=document.createElement('button'),current=document.createElement('button'),
        count=document.createElement('p');
      search.className='zone-rule-search ps-zone-search';
      label.textContent='Habitus-Zonen suchen';
      input.type='search';input.autocomplete='off';input.maxLength=96;input.placeholder='Zonenname';
      input.value=overview?(this.zoneSearchQuery??''):'';
      label.append(input);clear.type='button';clear.textContent='Suche leeren';
      current.type='button';current.textContent='Nur anwesende Zonen';
      current.setAttribute('aria-pressed',String(!!this.zonePresenceOnly));
      count.setAttribute('role','status');
      actions.className='ps-zone-search-status';actions.append(count);if(overview)actions.append(current);actions.append(clear);search.append(label,actions);
      const filter=()=>{
        if(overview)this.zoneSearchQuery=input.value;
        const presenceOnly=overview&&this.zonePresenceOnly;
        const terms=this.workspaceSearchKey(input.value).trim().split(/\s+/).filter(Boolean);
        let matches=0,unconfirmed=0;
        for(const {entry,presence,name} of entries){
          const named=terms.every(term=>name.includes(term));
          const shown=named&&(!presenceOnly||presence.dataset.state==='on');
          if(!shown&&presenceOnly&&entry.contains?.(this.shadowRoot.activeElement))
            current.focus({preventScroll:true});
          if(!shown&&named&&presence.dataset.state==='unknown')unconfirmed++;
          if(entry.hidden===shown)entry.hidden=!shown;
          if(shown)matches++;
        }
        const label=presenceOnly?
          (matches?matches+' anwesende '+(matches===1?'Zone':'Zonen'):'Keine passende Zone mit bestätigter Anwesenheit.')+
            (unconfirmed?' · '+unconfirmed+' mit unbekannter Anwesenheit':''):
          (!matches?'Keine passende Habitus-Zone.':
            (terms.length?matches+' von '+entries.length+' Zonen':entries.length+' Habitus-Zonen'));
        if(count.textContent!==label)count.textContent=label;
        clear.hidden=!input.value;
      };
      current.onclick=()=>{
        this.zonePresenceOnly=!this.zonePresenceOnly;
        current.setAttribute('aria-pressed',String(this.zonePresenceOnly));
        filter();
      };
      if(overview)list.applyPresenceFilter=()=>{if(this.zonePresenceOnly)filter();};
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
    const context=document.createElement('div'), label=document.createElement('p'),
      evidence=document.createElement('details'), summary=document.createElement('summary'),
      note=document.createElement('p');
    context.className='ps-zone-context';
    label.textContent=room?`Teilraum von ${data.zone} · Anwesenheit der Gesamtzone`:'Anwesenheit dieser Zone';
    const indicator=this.workspacePresence(anchor);indicator.setAttribute('role','status');
    summary.textContent='Woher kommt der Status?';
    note.textContent='Quelle: „'+data.zone+'“, der zugeordnete Anwesenheitssensor in Home Assistant. Sein Zustand zeigt nicht, welcher Auslöser ihn gesetzt hat.';
    evidence.append(summary,note);context.append(label,indicator,evidence);
    this.shadowRoot.append(context);this.syncWorkspacePresence();
  }
  async workspaceRuns(anchor){
    const response=await this.call('brain_runs',{anchor});
    if(!Array.isArray(response?.runs))throw Error('Regelspuren nicht verfügbar');
    return response.runs.filter(row=>row?.status==='confirmed_run'&&
      /^(binary_sensor|sensor)\.[a-z0-9_]+$/.test(row.input)&&/^automation\.[a-z0-9_]+$/.test(row.rule)&&
      /^action\/\d+(?:\/[a-z_0-9]+)*$/.test(row.action_path)&&Number.isFinite(Date.parse(row.started))&&
      row.action_dispatch==='unconfirmed'&&row.effect==='unconfirmed').slice(0,4)
      .map(row=>({...row,resolved_targets:(Array.isArray(row.resolved_targets)?row.resolved_targets:[])
        .filter(entity=>typeof entity==='string'&&/^[a-z_]+\.[a-z0-9_]+$/.test(entity)).slice(0,8)}));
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
          const routeText=document.createElement('p');routeText.textContent=this.workspaceRunText(row);
          item.append(time,routeText,jump);list.append(item);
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
    const nav=document.createElement('nav'),list=document.createElement('ul');
    nav.className='ps-zone-jumps';nav.hidden=true;
    nav.setAttribute('aria-label',room?'Bereiche dieses Teilraums':'Bereiche dieser Zone');
    nav.append(list);this.shadowRoot.append(nav);
    const entries=new Map();
    const available=()=>seq===this.seq&&nav.isConnected&&!this.offline;
    return ()=>{
      if(!available())return;
      let count=0;
      for(const section of this.shadowRoot.querySelectorAll('.ps-workspace-section')){
        const heading=section.querySelector('h2');
        if(!heading)continue;
        let item=entries.get(section);
        if(!item){
          item=document.createElement('li');
          const button=document.createElement('button');button.type='button';
          button.textContent=heading.textContent;
          button.onclick=()=>{
            if(!available()||!section.isConnected||section.hidden)return;
            heading.tabIndex=-1;
            heading.focus({preventScroll:true});
            heading.scrollIntoView({block:'start',inline:'nearest'});
          };
          item.append(button);list.append(item);entries.set(section,item);
        }
        item.hidden=section.hidden;
        if(!item.hidden)count++;
      }
      nav.hidden=count<3;
    };
  }
  workspaceLocation(){return {anchor:this.anchor??null,room:this.room??null};}
  selectWorkspaceLocation(anchor,room=null){
    if(this.offline)return;
    const before=this.workspaceLocation();
    this.anchor=anchor;this.room=room;
    if((before.anchor!==anchor||before.room!==room)&&!this.nativeView&&!this.embedded&&this.isConnected&&typeof CustomEvent==='function')
      this.dispatchEvent(new CustomEvent('ps-native-workspace-location',{detail:{before,after:this.workspaceLocation()}}));
    this.showWorkspace({focus:true});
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
      if(Object.values(data.lighting_preferences??{}).some(Boolean))
        add(views,'Lichtautomatik dieser Zone einstellen',()=>this.showNativeSettings(anchor));
      navigation.append(views);
    }
    this.shadowRoot.append(navigation);
  }
  mountWorkspaceDeviceFinder(section,caption,rows,open){
    const detail=document.createElement('details'),captionNode=document.createElement('summary'),
      label=document.createElement('label'),input=document.createElement('input'),status=document.createElement('p'),
      results=document.createElement('ul');
    detail.className='zone-rule-search ps-device-finder';
    captionNode.textContent='Gerät finden';
    label.textContent='Gerät suchen · '+caption;
    input.type='search';input.autocomplete='off';input.maxLength=96;input.placeholder='Gerätename';
    label.append(input);status.setAttribute('role','status');
    detail.append(captionNode,label,status,results);
    const candidates=rows.map(row=>({row,key:this.workspaceSearchKey(row.name)}));
    const show=()=>{
      const terms=this.workspaceSearchKey(input.value).trim().split(/\s+/).filter(Boolean);
      results.replaceChildren();
      if(!terms.length){status.textContent='Nach Geräten in dieser Gruppe suchen.';return;}
      const matches=candidates.filter(item=>terms.every(term=>item.key.includes(term)));
      const limit=12;
      status.textContent=!matches.length?'Kein passendes Gerät in dieser Gruppe.':
        matches.length>limit?`Die ersten ${limit} von ${matches.length} Treffern. Suche genauer eingrenzen.`:
        matches.length===1?'1 Gerät gefunden.':matches.length+' Geräte gefunden.';
      for(const {row} of matches.slice(0,limit)){
        const item=document.createElement('li'),choose=document.createElement('button');
        choose.type='button';choose.textContent=row.name;
        choose.onclick=()=>{if(choose.isConnected)open(row);};
        item.append(choose);results.append(item);
      }
    };
    show();input.addEventListener('input',show);section.insertBefore(detail,section.children[1]);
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
      if(link){const action=document.createElement('dd');action.className='ps-sensor-history-action';action.append(link);item.append(action);}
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
  async showWorkspace({focus=false}={}){
    this.setNativeWorkspaceView('zones');
    const seq=++this.seq,anchor=this.anchor;
    this.draw('Habitus-Zonen','Zonen und Geräte werden geprüft …');
    // Preserve a deliberate focus move away from the loading view.
    const expectedFocus=focus?this.ownerDocument?.activeElement:null;
    const focusLocation=()=>{
      if(!expectedFocus||this.ownerDocument.activeElement!==expectedFocus)return;
      const title=this.shadowRoot.querySelector('h1');
      if(!title?.getClientRects().length)return;
      title.tabIndex=-1;title.dataset.psLocationHeading='';
      title.focus({preventScroll:true});title.scrollIntoView({block:'start'});
    };
    try{
      const data=await this.call('workspace',anchor?{anchor}:{});
      if(seq!==this.seq||this.offline)return;
      if(!anchor){
        this.zoneMenuRows=data.zones;
        this.draw('Habitus-Zonen',data.zones.length?'Anwesenheit auf einen Blick. Öffne eine Zone für Geräte und Messwerte.':'Keine bestätigten Zonen verfügbar.');
        this.workspaceZoneCards(data.zones);focusLocation();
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
      this.workspaceZoneContext(anchor,data,room);focusLocation();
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
        this.shadowRoot.append(values);
      }
      if(!room)this.mountWorkspaceRooms(anchor,data.subrooms);
      const summaryIds=new Set(readings.map(row=>row.entity).filter(Boolean));
      const assignedSensors=(data.sensors?.items??[]).filter(inRoom);
      const visibleSensors=assignedSensors.filter(row=>!summaryIds.has(row.entity));
      if(visibleSensors.length||data.sensors?.truncated)
        this.mountWorkspaceSensors(visibleSensors,{anchor,room:room?.path??null,
          additional:assignedSensors.length>visibleSensors.length,truncated:!!data.sensors?.truncated});
      if(data.presence==='unknown'){button('Bedienung erneut prüfen',()=>this.showWorkspace());return;}
      const quick=this.workspaceSection(room?'Aktionen im Teilraum':'Schnellaktionen','quick',{hidden:true});
      quick.body.className='ps-action-grid';
      const media=this.workspaceSection('Wiedergabe','media',{hidden:true,grid:true});
      this.mountZoneDashboardButtons(anchor,quick.body,seq,room?.path,media.body).then(syncJumps);
      const thermostats=(data.thermostats??[]).filter(inRoom);
      if(thermostats.length){
        const {body}=this.workspaceSection('Raumklima','climate',{grid:true});
        for(const row of thermostats)this.mountThermostat(anchor,row,seq,body);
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
        for(const row of vacuums)this.mountVacuum(anchor,row,seq,body);
      }
      const scenes=(data.scenes??[]).filter(inRoom);
      if(scenes.length){
        const {body}=this.workspaceSection('Szenen','scene',{grid:true});
        const sceneIds=new Set();
        if(room)scenes.sort((a,b)=>Number(b.view===room.path)-Number(a.view===room.path));
        for(const row of scenes)if(!sceneIds.has(row.entity)){
          sceneIds.add(row.entity);this.mountScene(anchor,row,seq,body);
        }
      }
      if(!room){
        const {body}=this.workspaceSection('Zonenende','end');
        this.zoneEndStatus(anchor,body,seq);
      }
      syncJumps?.();

    }catch{
      if(seq!==this.seq||this.offline)return;
      const button=this.draw('Habitus-Zonen','Keine bestätigte Zuordnung. Prüfe Verbindung und Freigabe.');
      button('Erneut versuchen',()=>this.showWorkspace());
      if(anchor)button('Alle Zonen',()=>this.selectWorkspaceLocation(null));
      focusLocation();
    }
  }
  mountScene(anchor,row,seq,parent=this.shadowRoot,{replace=null,notice='',focusNotice=false}={}){
    const box=document.createElement('section'),button=document.createElement('button'),status=document.createElement('p');
    const title=document.createElement('h3');
    box.className='ps-device-frame';title.textContent=row.name;
    button.type='button';button.textContent='Szene starten: '+row.name;status.setAttribute('role','status');
    status.className='ps-device-note';status.tabIndex=-1;
    const active=()=>seq===this.seq&&!this.offline&&box.isConnected;
    const scope={anchor,entity:row.entity,revision:row.revision};
    const existing=row.from_dashboard===true;
    const recover=text=>{
      if(!active())return;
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
            status.textContent='Diese Szene ist hier nicht mehr eindeutig verfügbar. Der vorige Aufruf bleibt unbestätigt.';
            return;
          }
          if(matches[0].revision!==row.revision){
            this.mountScene(anchor,matches[0],seq,parent,{replace:box,
              notice:'Aktuelle Szene geladen. Der vorige Aufruf bleibt unbestätigt; nichts wurde wiederholt.',
              focusNotice:this.shadowRoot.activeElement===review});
            return;
          }
          status.textContent='Szene und Freigabe erneut gelesen. Der vorige Aufruf bleibt unbestätigt; nichts wurde wiederholt.';
          if(this.shadowRoot.activeElement===review){button.disabled=false;button.focus();}
          review.remove();button.disabled=false;
        }catch{if(active())status.textContent='Szene konnte nicht neu gelesen werden. Der vorige Aufruf bleibt unbestätigt.';}
        finally{reading=false;if(active())review.removeAttribute('aria-disabled');}
      };
      box.append(review);
      if(this.shadowRoot.activeElement===status)review.focus({preventScroll:true});
    };
    button.onclick=async()=>{
      if(!active()||button.disabled)return;
      const focused=this.shadowRoot.activeElement===button;
      status.textContent='Szene und Freigabe werden geprüft …';
      if(focused)status.focus({preventScroll:true});
      button.disabled=true;
      try{
        const preview=await this.call(existing?'scene_existing':'scene_preview',existing?{...scope,view:row.view,execute:false}:scope);
        if(!active())return;
        if(typeof preview?.name!=='string'||(!existing&&
          (typeof preview.proof!=='string'||!Number.isInteger(preview.targets)||preview.targets<1)))throw Error('preview');
        status.textContent=existing?`${preview.name}: vorhandene Home-Assistant-Szene. Einzelne Geräte nicht belegt. Jetzt starten?`:
          `${preview.name}: ${preview.targets} Leuchten. Szene jetzt starten?`;
        const group=document.createElement('div'),yes=document.createElement('button'),no=document.createElement('button');
        group.className='ps-scene-confirm';group.setAttribute('role','group');group.setAttribute('aria-label','Szenenvorschau');
        yes.type=no.type='button';yes.textContent='Szene bestätigen';no.textContent='Abbrechen';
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
          try{
            const receipt=await this.call(existing?'scene_existing':'confirm',existing?{...scope,view:row.view,execute:true}:{proof:preview.proof});
            if(!active())return;
            if(receipt?.status!=='submitted'){
              recover('Auftrag nicht bestätigt. Kein automatischer Neuversuch.');return;
            }
            status.textContent='Szenenaufruf übergeben. Gerätewirkung nicht bestätigt.';
            button.disabled=false;
            if(this.shadowRoot.activeElement===status)button.focus({preventScroll:true});
          }catch{recover('Auftrag nicht bestätigt. Kein automatischer Neuversuch.');}
        };
      }catch{if(active()){
        button.disabled=false;status.textContent='Szenenvorschau nicht bestätigt. Es wurde nichts gestartet.';
        if(this.shadowRoot.activeElement===status)button.focus({preventScroll:true});
      }}
    };
    status.textContent=notice;
    box.append(title,button,status);
    if(replace)replace.replaceWith(box);else parent.append(box);
    if(focusNotice)status.focus({preventScroll:true});
  }
  mountVacuum(anchor,row,seq,parent=this.shadowRoot){
    if(!/^vacuum\.[a-z0-9_]+$/.test(row.entity))return;
    const labels={start:'Reinigung starten',pause:'Pausieren',return_to_base:'Zur Ladestation'};
    const states={docked:'An der Ladestation',idle:'Bereit',cleaning:'Reinigt',paused:'Pausiert',returning:'Fährt zur Ladestation',error:'Fehler'};
    const box=document.createElement('section'),title=document.createElement('h3'),status=document.createElement('p'),
      feedback=document.createElement('p'),menu=document.createElement('div');
    box.className='ps-device-frame';box.dataset.psVacuumCard='';
    status.className='ps-device-switch-state';status.setAttribute('role','status');
    feedback.className='ps-device-note';feedback.setAttribute('role','status');
    title.textContent=row.name;box.append(title,status,menu,feedback);parent.append(box);
    const active=()=>seq===this.seq&&!this.offline&&box.isConnected;
    const read=items=>{
      const snapshot=items?.[row.entity];
      const verified=!!snapshot&&!snapshot.attributes?.restored&&!snapshot.attributes?.assumed_state;
      const state=verified&&Object.hasOwn(states,snapshot.state)?snapshot.state:null;
      const label=state?states[state]:snapshot?.state==='unavailable'?'Nicht erreichbar':'Status nicht bestätigt';
      return {state,label,stamp:state?(snapshot.last_changed??null):null};
    };
    let viewing=null,phase='ready';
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
          phase='sending';menu.replaceChildren();feedback.textContent='Auftrag wird übergeben …';
          try{
            const result=await this.call('vacuum',{anchor,entity:row.entity,revision:row.revision,action,expected_state:expected.state});
            if(active())feedback.textContent=result?.status==='submitted'?
              'Auftrag übergeben. Ausführung nicht bestätigt.':'Status unklar. Kein erneuter Auftrag.';
          }catch(error){
            if(active())feedback.textContent=error?.code==='changed'?
              'Status oder Zuordnung hat sich geändert. Es wurde nichts ausgeführt.':
              'Auftrag nicht bestätigt. Er wird nicht automatisch wiederholt.';
          }
          if(active()){phase='receipt';actionButton('Gerätestatus neu lesen',()=>this.showWorkspace());}
        });
        actionButton('Abbrechen',()=>{phase='ready';feedback.textContent='Nicht ausgeführt.';showActions();});
      });
    };
    box.syncState=items=>{
      const next=read(items);
      if(status.textContent!==next.label)status.textContent=next.label;
      if(viewing?.state===next.state&&viewing.stamp===next.stamp)return;
      viewing=next;
      if(phase==='confirm'){phase='ready';feedback.textContent='Gerätestatus geändert. Auftrag nicht ausgeführt.';}
      if(phase==='ready')showActions();
    };
    box.syncState(this.ha?.states);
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
    open.type='button';open.textContent=row.name+' · Solltemperatur';
    slot.append(open);card.append(heading,state,mode,slot);parent.append(card);card.syncState(this.ha.states);
    open.onclick=async()=>{
      if(seq!==this.seq||this.anchor!==anchor||!slot.isConnected||this.offline)return;
      open.disabled=true;
      try{
        const data=await this.call('workspace',{anchor});
        if(!data.thermostats?.some(r=>r.entity===row.entity&&r.revision===row.revision))throw Error('binding');
        const helpers=await window.loadCardHelpers?.();
        if(!helpers){await this.temperatureFallback(anchor,row,seq,slot,open);return;}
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
        message.textContent='Solltemperatur nicht bedienbar: Zuordnung, Freigabe oder HA-Karte nicht verfügbar.';
        slot.replaceChildren(open,message);
      }
    };
  }
  async temperatureFallback(anchor,row,seq,slot,open,reload=null){
    const scope={anchor,entity:row.entity,revision:row.revision};
    const values=await this.call('temperature',scope);
    const current=()=>seq===this.seq&&this.anchor===anchor&&slot.isConnected&&!this.offline;
    if(!current()||(reload&&!slot.contains(reload)))return;
    if(!['min','max','value'].every(k=>Number.isFinite(values[k]))||typeof values.observed!=='string')throw Error('bounds');
    const label=document.createElement('label'),input=document.createElement('input');
    const send=document.createElement('button'),close=document.createElement('button'),status=document.createElement('p');
    status.setAttribute('role','status');
    const unit=this.ha.config?.unit_system?.temperature??'';
    const step=this.ha.states?.[row.entity]?.attributes?.target_temp_step;
    const validStep=Number.isFinite(step)&&step>0;
    label.textContent='Solltemperatur'+(unit?' · '+unit:'');
    Object.assign(input,{type:'number',step:validStep?step:'any',min:values.min,max:values.max,value:values.value,required:true});
    const range=document.createElement('small');range.className='ps-device-note';
    const format=new Intl.NumberFormat('de-DE',{maximumFractionDigits:12});
    const boundUnit=unit?' '+unit:'';
    range.textContent=`Bereich ${format.format(values.min)}–${format.format(values.max)}${boundUnit}${validStep?' · Schritt '+format.format(step)+boundUnit:''}`;
    label.append(input);
    send.type=close.type='button';send.textContent='Solltemperatur übernehmen';close.textContent='Temperatureinstellung schließen';
    close.onclick=()=>{open.disabled=false;slot.replaceChildren(open);open.focus()};
    send.onclick=async()=>{
      if(!current()||send.disabled||!input.reportValidity())return;
      send.disabled=true;input.disabled=true;
      try{
        const reply=await this.call('temperature',{...scope,temperature:input.valueAsNumber,observed:values.observed});
        if(current())status.textContent=reply.status==='submitted'?'Auftrag an HA übergeben. Wirkung nicht bestätigt.':'Status unklar. Kein automatischer Neuversuch.';
      }catch(err){
        if(!current()||!slot.contains(send))return;
        if(err.code!=='changed'){
          status.textContent='Nicht bestätigt. Bitte Einstellung schließen und neu öffnen.';
          return;
        }
        status.textContent='Sollwert oder Modus wurde inzwischen geändert. Dein Entwurf wurde nicht übernommen.';
        const reread=document.createElement('button');
        reread.type='button';reread.textContent='Aktuellen Sollwert neu lesen';
        reread.onclick=async()=>{
          if(!current()||!slot.contains(reread)||reread.getAttribute('aria-disabled')==='true')return;
          reread.setAttribute('aria-disabled','true');status.textContent='Aktueller Sollwert wird gelesen …';
          try{await this.temperatureFallback(anchor,row,seq,slot,open,reread);}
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
    slot.replaceChildren(label,range,send,close,status);
    if(focusReload)input.focus();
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
          row.className='ps-device-frame';
          const heading=document.createElement('h3'),switchState=document.createElement('p'),
            playingNote=document.createElement('p'),groupNote=document.createElement('p'),note=document.createElement('p');
          heading.textContent=media.player?'Sonos':'SoundCloud';switchState.className='ps-device-switch-state';
          const groupDetails=document.createElement('details'),groupSummary=document.createElement('summary'),
            groupMembers=document.createElement('ul');
          groupDetails.className='ps-media-group-details';groupDetails.hidden=true;groupSummary.textContent='Gruppendetails';
          groupDetails.append(groupSummary,groupMembers);
          row.prepend(heading,switchState,playingNote,groupNote,groupDetails);
          const explanation=document.createElement('p');
          explanation.className='ps-device-note ps-media-state-explanation';
          explanation.textContent='Der SoundCloud-Schalter ist aus. Die Wiedergabe läuft trotzdem auf Sonos.';
          explanation.hidden=true;note.className='ps-device-note ps-media-control-state';
          row.insertBefore(note,button);row.insertBefore(explanation,button);
          playingNote.className='ps-media-observation';playingNote.hidden=true;
          groupNote.className='ps-media-group';groupNote.hidden=!media.player;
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
            if(heading.textContent!==title)heading.textContent=title;
            switchState.textContent=confirmed?statesByPlayer[playing]:'Wiedergabe nicht bestätigt';
            switchState.dataset.state=playing==='playing'?'on':'unknown';
            let observed='';
            if(playing==='playing'){
              const attrs=speaker.attributes??{},source=plain(attrs.source);
              const title=plain(attrs.media_title),artist=title?plain(attrs.media_artist):'';
              observed=(title?(artist?title+' · '+artist:title)+' · ':'')+
                (source?'Quelle laut Sonos: '+source:'Quelle nicht gemeldet.');
            }
            if(playingNote.textContent!==observed)playingNote.textContent=observed;
            playingNote.hidden=!observed;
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
                }else groupDetails.open=false;
                groupDetails.hidden=!display;
              }
            }
            const controlStatus=(media.shared?'Geteilter Sonos · ':'')+'SoundCloud-Schalter: '+
              (state==='on'?'Ein':state==='off'?'Aus':'nicht verfügbar');
            if(note.textContent!==controlStatus)note.textContent=controlStatus;
            explanation.hidden=!(confirmed&&playing==='playing'&&state==='off');
            if(pending)return;
            button.textContent=state==='on'?'SoundCloud beenden':state==='off'?'SoundCloud starten':'SoundCloud nicht verfügbar';
            button.disabled=!['on','off'].includes(state);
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
                  submitted:kind==='soundcloud'?'Medienaufruf übergeben. Wiedergabe nicht bestätigt.':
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
  async showNativeSettings(anchor=this.anchor??null,{focus=false}={}){
    this.setNativeWorkspaceView('settings');const seq=++this.seq;this.settingsAnchor=anchor;
    this.draw('Einstellungen','Vorhandene Home-Assistant-Zuordnungen werden gelesen …');
    const before=this.ownerDocument.activeElement,within=this.shadowRoot.activeElement;
    const restoreFocus=heading=>{
      if(!focus||!heading||this.ownerDocument.activeElement!==before||this.shadowRoot.activeElement!==within)return;
      heading.tabIndex=-1;heading.dataset.psLocationHeading='';
      heading.focus({preventScroll:true});heading.scrollIntoView({block:'start'});
    };
    try{
      const data=await this.call('workspace',anchor?{anchor,include_rule_parameters:true}:{});
      if(seq!==this.seq||this.offline)return;
      const button=this.draw('Einstellungen',anchor?
        'PilotSuite verwendet vorhandene Home-Assistant-Helfer.' :
        'Zone auswählen. Ein Öffnen oder Lesen ändert nichts.');
      if(!anchor){
        this.workspaceZoneCards(data.zones,{onSelect:anchor=>this.showNativeSettings(anchor)});
        if(this.ha.user?.is_admin&&data.zones.length)button('Licht und Steckdosen: Freigaben prüfen',()=>this.showGrantReview(data.zones));
        return;
      }
      this.mountZoneViewNavigation(anchor,data.zone,'Andere Zone einstellen',()=>this.showNativeSettings(null));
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
      else this.showNativeBrain();
      return;
    }
    if(id==='rules'){this.showNativeRules(this.nativeView==='rules'?this.rulesAnchor:this.anchor??null);return;}
    if(id==='settings'){this.showNativeSettings(this.nativeView==='settings'?this.settingsAnchor:this.anchor??null);return;}
    if(id==='zones'&&location&&
       (location.anchor===null||typeof location.anchor==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(location.anchor))){
      this.anchor=location.anchor;
      this.room=this.anchor&&typeof location.room==='string'&&/^[a-z0-9][a-z0-9_-]{0,95}$/.test(location.room)?location.room:null;
    }
    this.showWorkspace({focus:id==='zones'&&!!location});
  }
  async showNativeRules(anchor=null,requestedHelper=null){
    this.setNativeWorkspaceView('rules');const seq=++this.seq;this.rulesAnchor=anchor;
    const title='Automationen und Szenen';
    this.draw(title,'Vorhandene Zuordnungen werden gelesen …');
    try{
      const [data,topology]=await Promise.all([
        this.call('workspace',anchor?{anchor,include_rule_parameters:true}:{}),
        anchor&&this.ha.user?.is_admin
          ?this.call('brain_topology',{anchor}).then(result=>Array.isArray(result?.rules)
            ?{kind:'available',rules:result.rules}:{kind:'unavailable',rules:[]}).catch(()=>({kind:'unavailable',rules:[]}))
          :{kind:'restricted',rules:[]},
      ]);
      if(seq!==this.seq||this.offline)return;
      const button=this.draw(title,anchor?data.zone:'Wähle die Habitus-Zone.');
      if(!anchor){
        this.workspaceZoneCards(data.zones,{onSelect:anchor=>this.showNativeRules(anchor)});
        return;
      }
      const leaveEditor=this.mountZoneViewNavigation(anchor,data.zone,'Andere Zone wählen',()=>this.showNativeRules(),{protectYaml:true});
      const mountHeading=(tag,text,parent=this.shadowRoot)=>{
        const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;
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
      if(!sceneIds.size)mountHeading('p','Keine bestätigte Szene für diese Zone.');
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
        mountHeading('p','Regelstruktur derzeit nicht verfügbar. Szenen und vorhandene Helfer bleiben separat sichtbar.');
        button('Regelstruktur erneut laden',()=>this.showNativeRules(anchor));
      }else if(topology.kind==='restricted'){
        mountHeading('p','Regelstruktur und YAML sind nur für Administrierende verfügbar.');
      }else if(!topology.rules.length){
        mountHeading('p','Keine Automationen für die Blockansicht dieser Zone bestätigt.');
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
            badge.textContent=state==='on'?'Aktiviert':state==='off'?'Deaktiviert':'Nicht bestätigt';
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
        this.mountNativeYamlLink(anchor,rule,node,seq);
      }
      for(const row of data.rule_parameters??[]){
        const node=ruleNode(row.rule,row.rule_name),group=document.createElement('details');
        mountHeading('summary',row.name,group);node.append(group);
        remember(row.rule,row.name,row.entity);
        group.ontoggle=()=>{
          if(!group.open){group.querySelector('ps-zone-action')?.remove();return;}
          if(!group.isConnected||this.offline||group.querySelector('ps-zone-action'))return;
          const control=document.createElement('ps-zone-action');
          control.embedded={anchor,entity:row.entity};control.hass=this.ha;group.append(control);
        };
      }
      if(!(data.rule_parameters?.length||data.dashboard_parameters?.some(row=>row.rule)))
        mountHeading('p','Keine bestehenden Grenzwert-Helfer sind einer Automation eindeutig zugeordnet.');
      const unconfirmed=[],requestedControls=[];
      for(const row of data.dashboard_parameters??[]){
        if(row.editable){
          const detail=this.mountDashboardThreshold(anchor,row,row.rule?ruleNode(row.rule,row.rule_name):
            ruleNode('existing-unmapped','Weitere vorhandene Helfer'),seq);
          if(row.rule)remember(row.rule,row.name,row.entity);
          if(requestedHelper?.entity===row.entity&&requestedHelper.rule===(row.rule??null))
            requestedControls.push(detail);
        }else unconfirmed.push(row);
      }
      const searchable=[...rules].filter(([id])=>id!=='existing-unmapped');
      if(searchable.length>4){
        searchSlot.className='zone-rule-search';
        const label=document.createElement('label'),input=document.createElement('input'),status=document.createElement('p'),
          actions=document.createElement('div'),clear=document.createElement('button');
        label.textContent='Automationen dieser Zone filtern';
        input.type='search';input.autocomplete='off';input.placeholder='Name, Auslöser, Ziel oder Helfer';
        clear.type='button';clear.textContent='Automationsfilter zurücksetzen';
        actions.className='ps-rule-search-actions';actions.append(status,clear);
        label.append(input);searchSlot.append(label,actions);
        status.setAttribute('role','status');
        const normalized=text=>this.workspaceSearchKey(text);
        const haystacks=new Map(searchable.map(([id])=>[id,normalized(searchTerms.get(id).join(' '))]));
        const render=()=>{
          const terms=normalized(input.value).trim().split(/\s+/).filter(Boolean);
          let found=0,drafts=0;
          for(const [id,card] of searchable){
            const matches=terms.every(term=>haystacks.get(id).includes(term));
            const keepDraft=!matches&&card.hasAttribute('data-rule-draft');
            const hide=!matches&&!keepDraft;
            if(hide&&card.contains(this.shadowRoot.activeElement))input.focus({preventScroll:true});
            if(card.hidden!==hide)card.hidden=hide;
            if(matches)found++;
            if(keepDraft)drafts++;
          }
          const detail=found?found+' von '+searchable.length+' Automationen passen.':'Keine passende Automation.';
          const kept=drafts===1?' Ein ungespeicherter Entwurf bleibt sichtbar.':
            drafts?' '+drafts+' ungespeicherte Entwürfe bleiben sichtbar.':'';
          const message=detail+kept+(terms.length&&sceneIds.size?' Szenen werden nicht gefiltert.':'');
          if(status.textContent!==message)status.textContent=message;
          clear.hidden=!input.value;
        };
        for(const [,card] of searchable)card.refreshRuleFilter=render;
        input.addEventListener('input',render);
        clear.onclick=()=>{input.value='';render();input.focus();};
        render();
      }
      if(requestedHelper){
        const backToSettings=mountHeading('button','Zurück zu den Zoneneinstellungen');
        backToSettings.type='button';
        backToSettings.onclick=()=>leaveEditor(backToSettings,()=>this.showNativeSettings(anchor));
        if(requestedControls.length===1){
          const detail=requestedControls[0],summary=detail.querySelector('summary');
          detail.open=true;summary.focus({preventScroll:true});summary.scrollIntoView({block:'center'});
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
    }catch{if(seq===this.seq&&!this.offline)this.showZoneReadFailure(title,anchor,
      ()=>this.showNativeRules(anchor,requestedHelper),'Andere Zone wählen',()=>this.showNativeRules());}
  }
  mountNativeYamlLink(anchor,rule,node,seq){
    const id=rule.editor_id;
    if(!this.ha.user?.is_admin||typeof id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(id))return;
    const advanced=document.createElement('details'),summary=document.createElement('summary'),status=document.createElement('p');
    summary.textContent='Erweitert: YAML';status.setAttribute('role','status');
    advanced.className='zone-yaml-mode';
    advanced.append(summary);node.append(advanced,status);
    let request=0;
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
        let revision=data.revision, savedYaml=data.yaml, canReturn=false;
        const field=document.createElement('textarea'),label=document.createElement('label');
        const preview=document.createElement('pre'),check=document.createElement('button'),save=document.createElement('button');
        const reload=document.createElement('button'),blocks=document.createElement('button'),discard=document.createElement('button');
        const draftStatus=document.createElement('p');draftStatus.setAttribute('role','status');draftStatus.hidden=true;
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
        const loadOriginal=async()=>{
          if(!own()||saving||reloading)return;
          clear();reloading=true;sync();
          field.disabled=check.disabled=reload.disabled=true;
          status.textContent='Aktuelle Originalregel wird geladen …';
          try{
            const again=await this.call('automation_yaml',{...scope,operation:'read'});
            if(!mounted())return;
            if(typeof again.yaml!=='string'||typeof again.revision!=='string')throw Error('Originalregel nicht verfügbar.');
            field.value=savedYaml=again.yaml;revision=again.revision;reload.hidden=true;canReturn=true;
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
                field.value=savedYaml=reply.yaml;revision=reply.revision;canReturn=reply.status==='saved_reloaded';clear();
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
  async showNativeBrain(preselect=null,requestedRun=null,requestedDetail=null){
    this.brainHistoryRequest=requestedDetail?{anchor:preselect,...requestedDetail}:null;
    this.setNativeWorkspaceView('brain');const seq=++this.seq;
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
      let drillRequest=0, followZone=null, selectHistoricalZone=null, pauseObservation=null;
      const historicalStatus=document.createElement('p'),retryDrill=document.createElement('button');
      historicalStatus.className='brain-historical-selection';historicalStatus.setAttribute('role','status');
      historicalStatus.hidden=true;retryDrill.type='button';retryDrill.textContent='Zone im Brain neu lesen';retryDrill.hidden=true;
      const setHistoricalStatus=text=>{historicalStatus.hidden=!text;historicalStatus.textContent=text;};
      const allowRead=(anchor,wanted,detail)=>{
        retryDrill.hidden=false;retryDrill.onclick=()=>void drill(anchor,wanted,null,detail);
      };
      const drill=async (anchor,wanted=null,observing=null,detail=null)=>{
          const request=++drillRequest;
          const current=()=>request===drillRequest&&seq===this.seq&&host.isConnected&&!this.offline&&(!observing||observing.current());
          if(!current())return;
          retryDrill.hidden=true;retryDrill.onclick=null;
          if(!observing)setHistoricalStatus(wanted?'Historischer Beleg wird erneut geprüft …':detail?.rule?'Regelzuordnung wird geprüft …':detail?'Sensorzuordnung wird geprüft …':'Zonendaten werden gelesen …');
          try{
            const [zone,graph,recent]=await Promise.all([
              this.call('workspace',{anchor}),
              this.ha.user?.is_admin?this.call('brain_topology',{anchor}).catch(()=>null):{rules:[]},
              wanted&&this.ha.user?.is_admin?this.workspaceRuns(anchor).catch(()=>[]):[],
            ]);
            if(!current())return;
            if(typeof zone?.zone!=='string')throw Error('workspace');
            const available=Array.isArray(graph?.rules);
            brain.showZone(anchor,available?graph.rules:[],zone.sensors?.items??[]);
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
              const opened=brain.showConfiguredRule(anchor,detail.rule);
              setHistoricalStatus(opened?'Konfigurierter Regelzweig. Kein Nachweis eines Regellaufs.':
                'Diese Regel ist in der Zone nicht mehr bestätigt oder nicht lesbar.');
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
        onSelect:anchor=>{
          if(this.seq!==seq||this.offline)return;
          this.anchor=anchor;this.room=null;this.showWorkspace({focus:true});
        },
        memberName:entity=>this.ha.states?.[entity]?.attributes?.friendly_name||entity.split('.').at(-1).replaceAll('_',' '),
        onSensorDetail:(anchor,row,host)=>{host.hidden=false;this.showBrainSensorDetail(anchor,row,host,ui,seq);},
        onDrill:anchor=>drill(anchor),
        onOverview:()=>{
          drillRequest++;retryDrill.hidden=true;retryDrill.onclick=null;setHistoricalStatus('');pauseObservation?.();
        },
      });
      host.prepend(historicalStatus,retryDrill);
      if(requestedDetail?.rule&&preselect){
        const back=document.createElement('button');back.type='button';back.textContent='Zurück zum Automationseditor';
        back.onclick=()=>{if(back.isConnected&&seq===this.seq&&!this.offline)this.showNativeRules(preselect);};
        host.prepend(back);
      }
      let timer=null, capture=0;
      const cancel=()=>{capture++;clearTimeout(timer);timer=null;};
      this.brainSensorFeed=states=>brain.updateSensors(states);
      this.brainSensorFeed(this.ha.states);
      this.disposeBrain=()=>{this.brainSensorFeed=null;drillRequest++;cancel();brain.dispose();};
      if(this.ha.user?.is_admin&&data.zones.length){
        const region=document.createElement('section'),title=document.createElement('h2');
        const label=document.createElement('label'),select=document.createElement('select');
        const read=document.createElement('button'),result=document.createElement('div');
        title.textContent='Bestätigte Regelspuren';label.textContent='Zone für Regelspuren ';
        result.setAttribute('role','status');read.type='button';read.textContent='Regelspuren lesen';
        for(const row of data.zones)select.add(new Option(row.name,row.anchor));
        const live=document.createElement('button'),caption=document.createElement('p'),jump=document.createElement('button');
        live.type='button';live.textContent='Live beobachten';live.setAttribute('aria-pressed','false');
        caption.className='brain-route-caption';caption.setAttribute('role','status');
        jump.type='button';jump.textContent='Zum neu bestätigten Regelschritt';jump.hidden=true;
        host.append(caption,jump);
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
          caption.textContent='';setJump(null);brain.clearRun();result.replaceChildren();
        };
        pauseObservation=reset;select.onchange=reset;
        const scan=async(watch)=>{
          reset();
          const id=capture,anchor=select.value;
          const active=()=>id===capture&&seq===this.seq&&region.isConnected&&!this.offline;
          const observation=this.workspaceRunObservation();
          live.setAttribute('aria-pressed',String(watch));
          const refresh=async()=>{
            if(!active())return;
            if(document.hidden&&watch){timer=setTimeout(refresh,4000);return;}
            if(!observation.hasBaseline){read.disabled=true;result.textContent='Letzte 15 Minuten werden geprüft …';}
            try{
              const runs=await this.workspaceRuns(anchor);
              if(!active())return;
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
              for(const row of runs){
                const p=document.createElement('p');
                p.textContent=this.workspaceRunText(row);
                result.append(p);
              }
            }catch{
              if(!active())return;
              setJump(null);brain.clearRun();caption.textContent='';
              result.textContent='Regelspuren für diese Zone nicht verfügbar.';
              observation.lost();
            }finally{
              if(active()){read.disabled=false;if(watch)timer=setTimeout(refresh,4000);}
            }
          };
          await refresh();
        };
        selectHistoricalZone=anchor=>{
          if([...select.options].some(option=>option.value===anchor)){reset();select.value=anchor;}
        };
        followZone=anchor=>{
          if(![...select.options].some(option=>option.value===anchor))return;
          if(select.value===anchor&&live.getAttribute('aria-pressed')==='true')return;
          select.value=anchor;scan(true);
        };
        read.onclick=()=>scan(false);
        live.onclick=()=>live.getAttribute('aria-pressed')==='true'?reset():scan(true);
        label.append(select);region.append(title,label,live,read,result);this.shadowRoot.append(region);
      }
      this.zoneMenuRows=data.zones;
      if(preselect&&data.zones.some(row=>row.anchor===preselect))drill(preselect,requestedRun,null,requestedDetail);
      else if(requestedDetail)setHistoricalStatus('Die zugehörige Zone ist nicht mehr lesbar.');
    }catch{
      if(this.seq!==seq||this.offline)return;
      this.draw('3D-Brain','Die Zonenübersicht konnte nicht geladen werden.')(
        'Zonenübersicht neu lesen',()=>this.showNativeBrain(preselect,requestedRun,requestedDetail));
    }
  }
  async showBrainSensorDetail(anchor,row,host,ui,seq){
    const status=document.createElement('p'),value=document.createElement('strong'),
      stamp=document.createElement('time'),chart=document.createElement('div'),history=document.createElement('section'),
      loading=document.createElement('p'),retry=document.createElement('button');
    status.setAttribute('role','status');status.className='brain-sensor-current';
    status.append('Aktueller Wert: ',value,' ',stamp);
    history.setAttribute('aria-label','Aufgezeichneter Verlauf');history.tabIndex=-1;
    loading.setAttribute('role','status');loading.hidden=true;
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
    for(const hours of [6,24])period.add(new Option('Letzte '+hours+' Stunden',String(hours)));
    period.value='24';history.prepend(periodLabel);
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
        retry.hidden=false;
      }finally{if(current())retry.disabled=false;}
    };
    retry.onclick=()=>void read();
    period.onchange=()=>void read();
    await read();
  }
  showNativeStyx(){
    this.nativeView='styx';this.seq++;
    this.draw('Styx · Zonenauskunft','Fragen zu Zonen und Gerätestatus. Nur lesend.');
    if(this.offline)return;
    const form=document.createElement('form'),label=document.createElement('label'),input=document.createElement('input');
    const submit=document.createElement('button');
    label.textContent='Frage zur Zone';label.htmlFor='ps-native-question';
    input.id=label.htmlFor;input.type='text';input.required=true;input.maxLength=2500;
    submit.type='submit';submit.textContent='Auskunft prüfen';
    form.append(label,input,submit);
    form.onsubmit=event=>{
      event.preventDefault();
      const question=input.value.trim();
      if(form.isConnected&&!this.offline&&question&&question.length<=2500)this.inquire(question);
    };
    this.shadowRoot.append(form);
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
        button('Neue Frage',()=>this.showNativeStyx());
        if(this.anchor)button('Einstellungen der zuletzt geöffneten Zone',()=>this.showNativeSettings(this.anchor));
      }
      else button('Noch einmal prüfen',()=>this.inquire(question));
    }catch{if(this.seq===seq)this.draw('Styx','Keine bestätigte Auskunft. Bitte HA-Anmeldung und Verbindung prüfen.')}
  }
  draw(title,text,{shellHeading=false}={}){
    this.yamlReturnCleanup?.();
    this.disposeBrain?.();this.disposeBrain=null;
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
    add('style',`.ps-run-check:not([hidden]){display:inline-block;margin:.35rem 0;padding:.2rem .5rem;border-radius:.45rem;background:var(--secondary-background-color,#eef4f7);color:var(--secondary-text-color,#436168);font-size:.82rem}.ps-run-message{margin:.35rem 0;color:var(--secondary-text-color,#436168)}.ps-zone-runs button[aria-disabled=true]{opacity:.62;cursor:progress}.ps-run-list{list-style:none;padding:0;margin:.45rem 0}.ps-run-list li{margin:.45rem 0;padding:.6rem .65rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.7rem;background:var(--card-background-color,#fff);overflow-wrap:anywhere}.ps-run-list li p{margin:.2rem 0 .4rem}.ps-run-list li time{font-variant-numeric:tabular-nums;font-weight:650}.ps-run-list li button{margin:0;min-height:44px;max-width:100%}`);
    add('style',`.ps-workspace-sensors{margin:.8rem 0 1.15rem;border:1px solid var(--divider-color,#a9bbbd);border-radius:var(--ps-radius-panel,1rem);padding:0 .8rem;background:var(--card-background-color,#fff)}.ps-workspace-sensors summary{min-height:44px;align-content:center;cursor:pointer;font-weight:650}.ps-workspace-sensors dl{margin:0 0 .45rem}.ps-workspace-sensors dl>div{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);align-items:baseline;gap:.45rem;padding:.45rem 0;border-top:1px solid var(--divider-color,#a9bbbd);overflow-wrap:anywhere}.ps-workspace-sensors dt{color:var(--secondary-text-color,#436168)}.ps-workspace-sensors dd{margin:0;text-align:end;font-weight:650;font-variant-numeric:tabular-nums}.ps-sensor-history-link{min-height:44px;margin:.2rem 0}.ps-workspace-sensors dd.ps-sensor-history-action{grid-column:1/-1}.ps-workspace-sensors [hidden]{display:none!important}.ps-sensor-search input{font-size:max(16px,1em)}.ps-sensor-search p{color:var(--secondary-text-color,#436168);font-size:.875rem}`);
    add('style',`.ps-zone-search button[aria-pressed]{min-height:44px;background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135);border:1px solid var(--divider-color,#9baeb9);box-shadow:none}.ps-zone-search button[aria-pressed=true]{background:var(--ps-status-active-bg,#bcebe2);color:var(--ps-status-active,#174c45);font-weight:750}`);
    add('style',`.ps-zone-list>li[hidden],.ps-zone-search [hidden]{display:none!important}.ps-zone-search .ps-zone-search-status{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.25rem .65rem}.ps-zone-search .ps-zone-search-status p{color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-zone-search .ps-zone-search-status button{margin:0 0 .1rem;padding:.3rem .6rem}.zone-rule-search.ps-zone-search input{font-size:max(16px,1em)}`);
    add('style',`.ps-subrooms>p{margin:0 0 .45rem;color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-subrooms .ps-subroom-list{margin:.45rem 0;gap:.45rem}.ps-subroom-list>li{min-width:0}.ps-subrooms .ps-subroom-list button{min-height:44px;gap:.45rem;padding:.65rem .75rem}.ps-subrooms .ps-subroom-list .ps-zone-chevron{grid-row:1}.ps-subroom-list button:hover{border-color:var(--primary-color,#006c61)}`);
    add('style',`.ps-location-nav{display:grid;gap:.45rem;margin:.75rem 0 1rem}.ps-location-back,.ps-location-views{display:flex;flex-wrap:wrap;align-items:center;gap:.35rem .5rem}.ps-location-nav button{max-width:100%;margin:0;padding:.4rem .65rem;background:var(--card-background-color,#fff);border-color:var(--divider-color,#9baeb9);min-height:44px;text-align:start;white-space:normal;overflow-wrap:anywhere}.ps-location-back button{padding-inline:.25rem .4rem;border-color:transparent;background:transparent;color:var(--primary-color,#006c61);text-decoration:underline;text-underline-offset:.18em}.ps-location-back button:hover:not(:disabled){border-color:transparent;background:var(--secondary-background-color,#eef4f7)}.ps-location-views{padding-block-start:.45rem;border-top:1px solid var(--divider-color,#9baeb9)}`);
    add('style',`.zone-rule-search.ps-device-finder{margin:.45rem 0 .75rem}.ps-device-finder summary{cursor:pointer;min-height:44px;align-content:center;color:var(--primary-color,#006c61)}.zone-rule-search.ps-device-finder input{font-size:max(16px,1em)}.ps-device-finder ul{list-style:none;padding:0;margin:.35rem 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr));gap:.3rem}.ps-device-finder li{min-width:0}.ps-device-finder button{width:100%;margin:0;text-align:start;padding:.4rem .65rem;background:var(--card-background-color,#fff);overflow-wrap:anywhere}ps-zone-action[data-ps-device-card]{scroll-margin-block-start:1rem}ps-zone-action[data-ps-device-card]:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:.15rem;border-radius:var(--ps-radius-panel,1rem)}`);
    add('style',`.ps-zone-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:var(--ps-gap,.75rem);list-style:none;padding:0;margin:1.15rem 0}.ps-zone-list button,.ps-zone-context{background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#a9bbbd);border-radius:var(--ps-radius-panel,1rem);padding:var(--ps-pad,1rem)}.ps-zone-list button{display:grid;width:100%;height:100%;grid-template-columns:minmax(0,1fr) auto;gap:.45rem;align-items:center;text-align:start;margin:0}.ps-zone-list strong{font-size:var(--ps-card-title,1rem);grid-column:1}.ps-zone-chevron{grid-column:2;grid-row:1/span 2;color:var(--secondary-text-color,#436168);font-size:1.4rem}.ps-zone-presence{display:inline-flex;align-items:center;gap:.45rem;width:fit-content;padding:.15rem .55rem;border-radius:20px;font-size:.84rem;font-weight:650;background:var(--secondary-background-color,#eef4f7)}.ps-zone-presence:before{content:'';flex:0 0 .45rem;height:.45rem;border:1px solid currentColor;border-radius:50%}.ps-zone-presence[data-state=on]{color:var(--ps-status-active,#174c45);background:var(--ps-status-active-bg,var(--ps-accent-soft,#bcebe2))}.ps-zone-presence[data-state=on]:before{background:currentColor}.ps-zone-context{margin:.75rem 0}.ps-zone-context>p,.ps-zone-context details p{margin:0 0 .3rem;color:var(--secondary-text-color,#436168)}.ps-zone-context summary{cursor:pointer;min-height:44px;align-content:center;font-size:.87rem;font-weight:650}`);
    add('style',`.ps-media-group-details[hidden],.ps-media-state-explanation[hidden]{display:none!important}.ps-media-control-state{border-top:1px solid var(--divider-color,#a9bbbd);padding-top:.55rem;margin:.5rem 0 .22rem}.ps-media-state-explanation{margin:.2rem 0 .55rem;overflow-wrap:anywhere;line-height:1.35}.ps-media-group-details{margin:.25rem 0 .45rem;font-size:.875rem;overflow-wrap:anywhere}.ps-media-group-details summary{cursor:pointer;min-height:44px;align-content:center;color:var(--primary-color,#006c61)}.ps-media-group-details ul{margin:.15rem 0 .4rem;padding-inline-start:1.1rem}`);
    add('style',`.ps-climate-mode{margin:.35rem 0;color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-media-group{color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-media-group[hidden]{display:none!important}.ps-media-observation{overflow-wrap:anywhere;line-height:1.35}.ps-media-observation[hidden]{display:none!important}.ps-device-frame{box-sizing:border-box;min-width:0;margin:.45rem 0;padding:1rem;border:1px solid var(--divider-color,#a9bbbd);border-radius:var(--ps-radius-panel,1rem);background:var(--card-background-color,#fff)}.device-grid .ps-device-frame{margin:0}.ps-device-frame h3{margin:0 0 .45rem;font-size:1.04rem;line-height:1.25}.ps-device-frame button,.ps-device-frame input{min-height:44px}.ps-device-frame input{display:block;max-width:100%;font:inherit;margin:.25rem 0 .35rem;padding:0 .5rem}.ps-device-readings{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem;margin:.5rem 0}.ps-device-readings dt,.ps-device-note{font-size:.84rem;color:var(--secondary-text-color,#3c5a5c)}.ps-device-readings dd{margin:0;font-size:1.08rem;font-weight:650;font-variant-numeric:tabular-nums}.ps-device-switch-state{width:fit-content;margin:.2rem 0;padding:.15rem .55rem;border-radius:20px;font-size:.88rem;font-weight:650;background:var(--secondary-background-color,#eef4f7)}.ps-device-switch-state[data-state=on]{color:var(--ps-status-active,#174c45);background:var(--ps-status-active-bg,var(--ps-accent-soft,#bcebe2))}`);
    add('style',`.ps-zone-jumps[hidden],.ps-zone-jumps li[hidden]{display:none!important}.ps-zone-jumps ul{display:flex;flex-wrap:wrap;gap:.35rem;margin:.75rem 0;padding:0;list-style:none}.ps-zone-jumps button{min-height:44px;margin:0;padding:.3rem .6rem;border:1px solid var(--divider-color,#a9bbbd);background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135)}.ps-workspace-section h2{scroll-margin-block-start:1rem}.ps-workspace-section h2:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:.25rem}.ps-workspace-section{margin:1.1rem 0 1.4rem}.ps-workspace-section h2{margin:0 0 .45rem}.ps-workspace-section[hidden]{display:none!important}.ps-workspace-section[data-ps-section=end]{border-top:1px solid var(--divider-color,#a9bbbd);padding-top:.8rem}.ps-workspace-section[data-ps-section=end] p{color:var(--secondary-text-color,#436168)}.ps-action-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9.5rem),1fr));gap:.5rem}.ps-zone-action{min-width:0}.ps-zone-action button{margin:0 0 .35rem;padding:.65rem .75rem}.ps-zone-action button:first-of-type{width:100%;text-align:start}.ps-zone-action p:empty,.ps-device-note:empty{display:none}.ps-zone-action p{margin:0 0 .3rem;font-size:.84rem}`);
    add('style',`.ps-scene-confirm{display:flex;flex-wrap:wrap;gap:.45rem;margin-top:.55rem;padding:.45rem 0 0;border-top:1px solid var(--divider-color,#9baeb9)}.ps-scene-confirm button{min-height:44px;margin:0;padding:.4rem .65rem}.ps-scene-confirm .ps-scene-cancel{border:1px solid var(--divider-color,#9baeb9);background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135);box-shadow:none}.ps-scene-confirm .ps-scene-submit{font-weight:750}`);
    add('style',`.ps-editor-jumps~h2{scroll-margin-block-start:1rem}.ps-editor-jumps~h2:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:.25rem}`);
    add('style',`.ps-editor-scene-group{margin:.65rem 0 1rem}.ps-editor-scene-scope{margin:.25rem 0 .45rem;font-weight:650;color:var(--secondary-text-color,#436168)}`);
    add('style',`.ps-rule-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:.2rem .65rem}.ps-rule-head h3{min-width:0;overflow-wrap:anywhere}.ps-rule-enabled{display:inline-block;border:1px solid var(--divider-color,#9baeb9);border-radius:1rem;padding:.1rem .5rem;font-size:.8rem;font-weight:650;color:var(--secondary-text-color,#436168);background:var(--secondary-background-color,#eef4f7)}.ps-rule-enabled[data-state=on]{color:var(--ps-status-active,#174c45);background:var(--ps-status-active-bg,var(--ps-accent-soft,#bcebe2))}`);
    add('style',`.zone-rule-search{margin:.75rem 0}.zone-rule-search label{display:grid;gap:.3rem}.zone-rule-search input{font:inherit;min-height:44px;width:100%;box-sizing:border-box;padding:.45rem .65rem;border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-panel,1rem);color:var(--primary-text-color,#153135);background:var(--card-background-color,#fff)}.zone-rule-search p{margin:.35rem 0}.ps-rule-search-actions{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.3rem .6rem}.ps-rule-search-actions button{margin:0}.ps-rule-search-actions [hidden],.ps-editor-leave[hidden],.ps-editor-leave [hidden]{display:none!important}.ps-editor-leave{margin:.65rem 0;padding:.6rem .75rem;border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-panel,1rem);background:var(--card-background-color,#fff)}.ps-editor-leave p{margin:0 0 .4rem}.ps-editor-leave button{margin:.15rem .35rem .15rem 0}.zone-rule-card{border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-panel,1rem);margin:.9rem 0;padding:var(--ps-pad,.75rem);background:var(--card-background-color,#fff)}.zone-rule-card h3{margin:.25rem 0 .65rem}.zone-rule-card[data-rule-mode=yaml]>.zone-rule-chain,.zone-rule-card[data-rule-mode=yaml]>details:not(.zone-yaml-mode){display:none}.zone-rule-chain{list-style:none;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--ps-chain-gap,1.25rem)}.zone-rule-chain>li{min-width:0;overflow-wrap:anywhere;border-inline-start:4px solid var(--ps-status-info,#3882a8);border-radius:.5rem;padding:.45rem;background:var(--secondary-background-color,#eef4f7);position:relative}.zone-rule-chain>.zone-chain-rule{border-color:var(--ps-path-rule,#7670ca)}.zone-rule-chain>.zone-chain-output{border-color:var(--ps-status-active,#40826f)}.zone-rule-chain>li+li:before{content:'→';position:absolute;inset-inline-end:calc(100% + 4px);top:50%;transform:translateY(-50%);width:var(--ps-chain-gap,1.25rem);text-align:center;line-height:1;pointer-events:none;color:var(--primary-text-color,#153135)}.zone-rule-chain ul{padding-inline-start:1rem;margin:.2rem 0}.zone-rule-brain-link{display:block;max-width:100%;margin:.45rem 0;white-space:normal;overflow-wrap:anywhere}.zone-rule-card details{padding:.35rem 0}.zone-rule-card input,.zone-rule-card select{min-height:44px;font:inherit;width:auto;max-width:100%}@media(max-width:540px){.zone-rule-chain{grid-template-columns:minmax(0,1fr)}.zone-rule-chain>li+li:before{content:'↓';top:auto;bottom:calc(100% + .1rem);inset-inline-start:.35rem;inset-inline-end:auto;transform:none;width:auto}}`);
    if(!this.embedded&&!this.dialog){
      if(this.workspace&&!this.offline){
        const nav=add('nav','');nav.className='shell-nav';nav.setAttribute('aria-label','PilotSuite');
        for(const [caption,id] of [['Zonen','zones'],['3D-Brain','brain'],['Automationen und Szenen','rules'],['Styx · Zonenauskunft','styx'],['Einstellungen','settings']]){
          const item=document.createElement('button');item.type='button';item.textContent=caption;
          item.setAttribute('aria-pressed',String((this.nativeView??'zones')===id));
          item.onclick=()=>{
            if(!item.isConnected||this.offline)return;
            this.openView(id);
          };
          nav.append(item);
        }
        add('style','.shell-nav{display:flex;gap:.4rem;flex-wrap:wrap; margin-bottom:.8rem}.shell-nav button{margin:0;min-height:44px;padding:.45rem .65rem}.shell-nav button[aria-pressed=true]{background:var(--primary-color,#006c61);color:var(--text-primary-color,#fff)}form label,form input{display:block;width:100%;box-sizing:border-box}form input{padding:.65rem;font:inherit}');
      }
      const apps=Object.values(this.ha?.panels??{}).filter(panel=>panel?.component_name==='app'&&
        typeof panel.config?.addon==='string'&&/^[a-z0-9]+_pilotsuite$/.test(panel.config.addon)&&panel.url_path===panel.config.addon);
      if(apps.length===1){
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
      .device-controls button[data-device-refresh]{background:transparent;color:var(--secondary-text-color,#3c5a5c);box-shadow:none;font-size:.81rem;text-decoration:underline;text-underline-offset:.2rem;padding-inline:.35rem}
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
    return (caption,fn)=>{const b=add('button',caption);b.onclick=()=>{if(!b.isConnected||b.disabled)return;b.disabled=true;fn()}};
  }
  async call(op,data,timeoutMs=13000){
    let timer;
    try{return await Promise.race([
      this.ha.callWS({type:'pilotsuite_single_action/'+op,...data}),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),timeoutMs);}),
    ]);}finally{clearTimeout(timer);}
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
      return {current:false,state:'unknown',text:'Status nicht bestätigt'};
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
  async read(receipt,prior,preservedFeedback){
    const seq=++this.seq;this.draw('Gerätestatus',receipt?'Auftrag übergeben. Zustand wird separat gelesen …':'Zustand und Rechte werden geprüft …');
    try{
      const d=await this.call('inspect',this.scope);if(seq!==this.seq)return;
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
      const feedback=receipt?'Letzter Auftrag: '+msg.trim():preservedFeedback;
      const btn=this.draw(d.name,this.embedded?.inline?
        [!actions.length&&!d.parameter?'Nur lesen.':'',feedback].filter(Boolean).join(' '):
        `${d.zone} · ${d.entity} · ${state}.${linked} ${target}${msg}${actions.length||d.parameter?'':'Keine Freigabe oder passende Funktion für diese Aktion.'}`);
      const everyday=/^(light|switch)\./.test(d.entity);
      if(!receipt||everyday&&matched)for(const [action,label] of [['turn_on','Einschalten'],['turn_off','Ausschalten']]){
        if(actions.includes(action)){
          const ordinary=/^(light|switch)\./.test(d.entity);
          const button=btn(label+(ordinary?'':' prüfen'),()=>this[ordinary?'ordinary':'preview']({...d,action}));
          if(this.embedded?.inline&&ordinary)button.dataset.deviceCommand=action;
        }
      }
      if(d.parameter==='set_brightness'&&(!receipt||matched)){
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
      if(Number.isInteger(d.undo)&&(!receipt||matched))btn('Rücknahme prüfen',()=>this.preview({...d,action:d.parameter,amount:d.undo,undo:true}));
      const review=d.review_parameter;
      if(!receipt&&!d.parameter&&this.ha.user?.is_admin&&d.entity.startsWith('input_number.')&&
          typeof d.registry_id==='string'&&typeof review?.rule==='string'&&Object.hasOwn(helperUnits,review.action)){
        btn('Helfer für mich freigeben',()=>this.previewParameterGrant(d,review));
      }
      const refresh=btn('Zustand neu lesen',()=>this.read());
      if(this.embedded?.inline){
        refresh.dataset.deviceRefresh='';
        this.mountDeviceTile(d.entity,feedback,this.deviceObservation(d.entity));
      }
    }catch{
      if(seq!==this.seq)return;
      const entity=this.scope?.entity,observation=this.deviceObservation(entity);
      if(this.embedded?.inline&&entity&&!observation.current){
        const feedback=receipt?'Letzter Auftrag: Wirkung nicht bestätigt. Kein erneuter Befehl.':preservedFeedback;
        this.draw(this.embedded.name||'Gerät',feedback||'');
        this.mountDeviceTile(entity,feedback,observation,true);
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
    const seq=++this.seq,scope=this.scope,{action,revision,reported}=d;
    if(this.offline||(this.embedded?.inline&&(!this.deviceObservation(scope.entity).current||this.deviceTile?.blocked))
        ||!['turn_on','turn_off','set_brightness'].includes(action)
        || !/^(light|switch)\./.test(scope.entity)|| (action==='set_brightness'&&!scope.entity.startsWith('light.')))return;
    this.draw(d.name,'Befehl wird geprüft …');
    try{
      const dim=action==='set_brightness';
      const {proof}=await this.call(dim?'parameter':'preview',{...scope,action,revision,reported,
        ...(dim?{amount:d.amount,undo:false}:{})});
      if(seq!==this.seq||this.offline||scope!==this.scope)return;
      const receipt=await this.call('confirm',{proof});
      if(seq===this.seq)await this.read(receipt,d);
    }catch(err){
      if(seq===this.seq)this.failure(err.code==='refused'?'Abgelehnt oder veraltet.':'Auftragsstatus unklar.');
    }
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
