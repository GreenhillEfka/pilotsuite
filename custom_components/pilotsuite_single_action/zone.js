/* Native Home Assistant panel: only hass.callWS, never app/service credentials. */
const PILOT_STATIC_STYLES=new Map();
class PilotSuiteAction extends HTMLElement {
  constructor(){super(); this.attachShadow({mode:'open'}); this.seq=0;
    this.shadowRoot.addEventListener('focusout',()=>queueMicrotask(()=>this.queueDeviceRefresh()));}
  set hass(hass){
    if(this.ha?.user?.id!==hass.user?.id){
      this.zoneMenuRows=null;this.nativeView=null;this.room=null;this.settingsAnchor=null;
    }
    this.ha=hass;this.start();this.brainSensorFeed?.(hass.states);
    this.syncDeviceTile();
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-soundcloud]'))node.syncState?.(hass.states);
    for(const control of this.shadowRoot.querySelectorAll('ps-zone-action'))control.hass=hass;
    for(const card of this.shadowRoot.querySelectorAll('[data-ps-thermostat]'))card.hass=hass;
    for(const card of this.shadowRoot.querySelectorAll('[data-ps-climate-card]'))card.syncState?.(hass.states);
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
  async showWorkspace(){
    const seq=++this.seq,anchor=this.anchor;
    this.draw('Habitus-Zonen','Zonen und Geräte werden geprüft …');
    try{
      const data=await this.call('workspace',anchor?{anchor}:{});
      if(seq!==this.seq||this.offline)return;
      if(!anchor){
        this.zoneMenuRows=data.zones;
        const button=this.draw('Habitus-Zonen',data.zones.length?'Zone auswählen':'Keine bestätigten Zonen verfügbar.');
        for(const row of data.zones)button(`${row.name} · ${row.state==='on'?'anwesend':row.state==='off'?'nicht anwesend':'Anwesenheit unbekannt'}`,()=>{this.anchor=row.anchor;this.room=null;this.showWorkspace()});
        return;
      }
      const room=(data.subrooms??[]).find(row=>row.path===this.room);
      if(this.room&&!room)this.room=null;
      const allowed=room?new Set(room.entities):null;
      const inRoom=row=>!allowed||allowed.has(row.entity);
      const notice=this.endOutcomeUnknown?' Voriger Skriptaufruf nicht bestätigt. Es wurde nichts erneut ausgeführt.':'';
      const button=this.draw(room?.name||data.zone,(data.presence==='unknown'?'Anwesenheit unbekannt. Bedienung erst nach aktueller Bestätigung.':
        'Messwerte und Geräte dieser Zone.')+notice);
      button('Alle Zonen',()=>{this.anchor=null;this.room=null;this.showWorkspace()});
      if(!room){
        button('Diese Zone im Brain',()=>this.showNativeBrain(anchor));
        button('Automationen und Szenen dieser Zone',()=>this.showNativeRules(anchor));
      }
      if(room)button('Zur ganzen Zone',()=>{this.room=null;this.showWorkspace()});
      else for(const child of data.subrooms??[])button(child.name,()=>{this.room=child.path;this.showWorkspace()});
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
          value.textContent=`${new Intl.NumberFormat('de-DE',{maximumFractionDigits:1}).format(row.value)} ${row.unit}`;
          value.title=row.name;card.append(label,value);values.append(card);
        }
        this.shadowRoot.append(values);
      }
      const summaryIds=new Set(readings.map(row=>row.entity).filter(Boolean));
      const assignedSensors=(data.sensors?.items??[]).filter(inRoom);
      const visibleSensors=assignedSensors.filter(row=>!summaryIds.has(row.entity));
      if(visibleSensors.length||data.sensors?.truncated){
        const detail=document.createElement('details'),summary=document.createElement('summary');
        summary.textContent=assignedSensors.length>visibleSensors.length?'Weitere Sensorwerte':'Alle Sensorwerte';
        detail.append(summary);this.shadowRoot.append(detail);
        const list=document.createElement('dl');detail.append(list);
        if(data.sensors.truncated){const note=document.createElement('p');note.textContent='Zu viele zugeordnete Sensoren für eine vollständige Anzeige.';detail.append(note);}
        if(room)detail.open=true;
        for(const row of visibleSensors){
          const label=document.createElement('dt'),value=document.createElement('dd');
          label.textContent=row.name;
          const readings={unknown:'Nicht bestätigt',unavailable:'Nicht verfügbar',on:'Ein',off:'Aus'};
          value.textContent=Object.hasOwn(readings,row.state)?readings[row.state]:
            row.state+(row.unit?' '+row.unit:'');
          list.append(label,value);
        }
      }
      if(data.presence==='unknown')return;
      const thermostats=(data.thermostats??[]).filter(inRoom);
      if(thermostats.length){
        const section=document.createElement('section'),heading=document.createElement('h2'),grid=document.createElement('div');
        heading.textContent='Raumklima';grid.className='device-grid';section.append(heading,grid);this.shadowRoot.append(section);
        for(const row of thermostats)this.mountThermostat(anchor,row,seq,grid);
      }
      for(const row of (data.vacuums??[]).filter(inRoom))this.mountVacuum(anchor,row,seq);
      const sceneIds=new Set();
      const scenes=(data.scenes??[]).filter(inRoom);
      // When the same scene is referenced by two views, prefer the copy
      // belonging to the currently opened subroom, then show it only once.
      if(room)scenes.sort((a,b)=>Number(b.view===room.path)-Number(a.view===room.path));
      for(const row of scenes)if(!sceneIds.has(row.entity)){
        sceneIds.add(row.entity);this.mountScene(anchor,row,seq);
      }
      const anchorForEnd=this.anchor;
      const endSlot=document.createElement('section');
      this.shadowRoot.append(endSlot);
      this.mountZoneDashboardButtons(anchor,endSlot,seq,room?.path);
      if(!room)this.zoneEndStatus(anchorForEnd,endSlot,seq);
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
      if(!data.members.some(inRoom)){
        const p=document.createElement('p');p.textContent='Keine bestätigten Geräte zur Bedienung verfügbar.';this.shadowRoot.append(p);
      }
      const groups=[['Licht',row=>row.entity.startsWith('light.')],['Schalter und Steckdosen',row=>row.entity.startsWith('switch.')],['Weitere Bedienung',()=>true]];
      let inlineBudget=8;
      for(const [caption,include] of groups){
        const rows=data.members.filter(row=>inRoom(row)&&!shown.has(row.entity)&&include(row));
        if(!rows.length)continue;
        const section=document.createElement('section'), heading=document.createElement('h2');
        heading.textContent=caption;section.append(heading);this.shadowRoot.append(section);
        if(caption==='Weitere Bedienung'){
          for(const row of rows){shown.add(row.entity);controlRow(section,row,row.name);}
          continue;
        }
        for(const row of rows)shown.add(row.entity);
        const grid=document.createElement('div');grid.className='device-grid';section.append(grid);
        const queue=rows.slice();
        const more=document.createElement('button');
        const mount=(count)=>{
          if(seq!==this.seq||this.offline||!section.isConnected)return 0;
          const batch=queue.splice(0,count);
          for(const row of batch){
            const control=document.createElement('ps-zone-action');
            control.embedded={anchor,entity:row.entity,inline:true};
            control.hass=this.ha;grid.append(control);
          }
          more.hidden=queue.length===0;
          more.textContent=`Weitere Geräte anzeigen (${queue.length})`;
          return batch.length;
        };
        more.type='button';more.onclick=()=>mount(8);section.append(more);
        inlineBudget-=mount(caption==='Licht'?Math.min(6,inlineBudget):inlineBudget);
      }

    }catch{if(seq===this.seq)this.draw('Habitus-Zonen','Keine bestätigte Zuordnung. Prüfe Verbindung und Freigabe.')('Erneut versuchen',()=>this.showWorkspace())}
  }
  mountScene(anchor,row,seq){
    const box=document.createElement('section'),button=document.createElement('button'),status=document.createElement('p');
    button.type='button';button.textContent='Szene starten: '+row.name;status.setAttribute('role','status');
    const active=()=>seq===this.seq&&!this.offline&&box.isConnected;
    button.onclick=async()=>{
      if(!active()||button.disabled)return;
      button.disabled=true;status.textContent='Szene und Freigabe werden geprüft …';
      try{
        const scope={anchor,entity:row.entity,revision:row.revision};
        const existing=row.from_dashboard===true;
        const preview=await this.call(existing?'scene_existing':'scene_preview',existing?{...scope,view:row.view,execute:false}:scope);
        if(!active())return;
        status.textContent=existing?`${preview.name}: vorhandene Home-Assistant-Szene. Einzelne Geräte nicht belegt. Jetzt starten?`:
          `${preview.name}: ${preview.targets} Leuchten. Szene jetzt starten?`;
        const yes=document.createElement('button'),no=document.createElement('button');yes.type=no.type='button';
        yes.textContent='Szene bestätigen';no.textContent='Abbrechen';box.append(yes,no);
        const close=()=>{yes.remove();no.remove()};
        no.onclick=()=>{close();button.disabled=false;status.textContent='Nicht ausgeführt.'};
        yes.onclick=async()=>{
          if(!active()||!yes.isConnected)return;
          close();status.textContent='Auftrag wird übergeben …';
          try{const receipt=await this.call(existing?'scene_existing':'confirm',existing?{...scope,view:row.view,execute:true}:{proof:preview.proof});if(active())status.textContent=
            receipt.status==='submitted'?'Szenenaufruf übergeben. Gerätewirkung nicht bestätigt.':'Status unklar. Kein erneuter Aufruf.';}
          catch{if(active())status.textContent='Auftrag nicht bestätigt. Kein erneuter Aufruf.'}
        };
        setTimeout(()=>{if(active()&&yes.isConnected){close();button.disabled=false;status.textContent='Vorschau abgelaufen.'}},10000);
      }catch{if(active()){button.disabled=false;status.textContent='Szene nicht freigegeben oder Zuordnung geändert.'}}
    };
    box.append(button,status);this.shadowRoot.append(box);
  }
  mountVacuum(anchor,row,seq){
    const labels={start:'Reinigung starten',pause:'Pausieren',return_to_base:'Zur Ladestation'};
    const states={docked:'An der Ladestation',idle:'Bereit',cleaning:'Reinigt',paused:'Pausiert',returning:'Fährt zur Ladestation',error:'Fehler'};
    const box=document.createElement('section'),title=document.createElement('h2'),status=document.createElement('p');
    title.textContent=row.name;status.textContent=states[row.state]||'Status unbekannt';status.setAttribute('role','status');
    box.append(title,status);this.shadowRoot.append(box);
    const menu=document.createElement('div');box.append(menu);
    const actionButton=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;menu.append(b);return b};
    const showActions=()=>{
      menu.replaceChildren();
      for(const action of row.actions??[])if(Object.hasOwn(labels,action))actionButton(labels[action],()=>{
        menu.replaceChildren();status.textContent=`${row.name}: ${labels[action]}?`;
        actionButton('Jetzt bestätigen',async()=>{
          if(seq!==this.seq||this.offline||!box.isConnected)return;
          menu.replaceChildren();status.textContent='Auftrag wird übergeben …';
          try{
            const result=await this.call('vacuum',{anchor,entity:row.entity,revision:row.revision,action});
            if(seq!==this.seq||this.offline||!box.isConnected)return;
            status.textContent=result.status==='submitted'?'Auftrag übergeben. Ausführung nicht bestätigt.':'Status unklar. Kein erneuter Auftrag.';
          }catch{if(seq===this.seq&&box.isConnected)status.textContent='Auftrag nicht bestätigt. Er wird nicht automatisch wiederholt.'}
          if(seq===this.seq&&box.isConnected)actionButton('Gerätestatus neu lesen',()=>this.showWorkspace());
        });
        actionButton('Abbrechen',()=>{status.textContent=states[row.state]||'Status unbekannt';showActions()});
      });
    };
    showActions();
  }
  mountThermostat(anchor,row,seq,parent){
    if(!/^climate\.[a-z0-9_]+$/.test(row.entity))return;
    const card=document.createElement('article'),slot=document.createElement('div'),open=document.createElement('button');
    const heading=document.createElement('h3'),state=document.createElement('dl'),nodes={};
    card.dataset.psClimateCard='';card.className='ps-device-frame';
    heading.textContent=row.name;state.className='ps-device-readings';
    for(const [key,caption] of [['current_temperature','Ist'],['temperature','Soll']]){
      const group=document.createElement('div'),name=document.createElement('dt'),value=document.createElement('dd');
      name.textContent=caption;group.append(name,value);state.append(group);nodes[key]=value;
    }
    const format=new Intl.NumberFormat('de-DE',{maximumFractionDigits:2});
    card.syncState=states=>{
      const snapshot=states?.[row.entity],attrs=snapshot?.attributes;
      const unit=this.ha.config?.unit_system?.temperature??'';
      const valid=attrs&&!['unknown','unavailable'].includes(snapshot.state)&&!attrs.restored&&!attrs.assumed_state;
      const temp=value=>Number.isFinite(value)?[format.format(value),unit].filter(Boolean).join(' '):'Nicht verfügbar';
      nodes.current_temperature.textContent=temp(valid?attrs.current_temperature:null);
      const range=valid&&Number.isFinite(attrs.target_temp_low)&&Number.isFinite(attrs.target_temp_high)&&!Number.isFinite(attrs.temperature);
      nodes.temperature.textContent=range?temp(attrs.target_temp_low)+' – '+temp(attrs.target_temp_high):temp(valid?attrs.temperature:null);
    };
    open.type='button';open.textContent=row.name+' · Solltemperatur';
    slot.append(open);card.append(heading,state,slot);parent.append(card);card.syncState(this.ha.states);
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
  async temperatureFallback(anchor,row,seq,slot,open){
    const scope={anchor,entity:row.entity,revision:row.revision};
    const values=await this.call('temperature',scope);
    const current=()=>seq===this.seq&&this.anchor===anchor&&slot.isConnected&&!this.offline;
    if(!current())return;
    if(!['min','max','value'].every(k=>Number.isFinite(values[k])))throw Error('bounds');
    const label=document.createElement('label'),input=document.createElement('input');
    const send=document.createElement('button'),close=document.createElement('button'),status=document.createElement('p');
    status.setAttribute('role','status');
    const unit=this.ha.config?.unit_system?.temperature??'';
    const step=this.ha.states?.[row.entity]?.attributes?.target_temp_step;
    const validStep=Number.isFinite(step)&&step>0;
    label.textContent='Solltemperatur'+(unit?' · '+unit:'');
    Object.assign(input,{type:'number',step:validStep?step:'any',min:values.min,max:values.max,value:values.value,required:true});
    const range=document.createElement('small');range.className='ps-device-note';
    range.textContent=`Bereich ${values.min}–${values.max} ${unit}${validStep?' · Schritt '+step+' '+unit:''}`.trim();
    label.append(input);
    send.type=close.type='button';send.textContent='Solltemperatur übernehmen';close.textContent='Temperatureinstellung schließen';
    close.onclick=()=>{open.disabled=false;slot.replaceChildren(open);open.focus()};
    send.onclick=async()=>{
      if(!current()||send.disabled||!input.reportValidity())return;
      send.disabled=true;input.disabled=true;
      try{
        const reply=await this.call('temperature',{...scope,temperature:input.valueAsNumber});
        if(current())status.textContent=reply.status==='submitted'?'Auftrag an HA übergeben. Wirkung nicht bestätigt.':'Status unklar. Kein automatischer Neuversuch.';
      }catch{if(current())status.textContent='Nicht bestätigt. Bitte Einstellung schließen und neu öffnen.'}
    };
    slot.replaceChildren(label,range,send,close,status);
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
  async mountZoneDashboardButtons(anchor,slot,seq,room){
    const labels={start:'Zone ein',lights_off:'Alle Lichter aus',restore_light:'Vorheriges Licht wiederherstellen',
      accent:'Akzentlicht ein',soundcloud:'SoundCloud'};
    const active=()=>seq===this.seq&&slot.isConnected&&!this.offline;
    try{
      const scope=room?{anchor,room}:{anchor};
      const data=await this.call('zone_buttons',scope);
      if(!active())return;
      for(const kind of data.actions??[]){
        if(!Object.hasOwn(labels,kind))continue;
        const row=document.createElement('section'),button=document.createElement('button'),text=document.createElement('p');
        row.append(button,text);slot.prepend(row);
        button.type='button';button.textContent=labels[kind];text.setAttribute('role','status');
        const media=kind==='soundcloud'?data.soundcloud:null;
        if(kind==='soundcloud'&&!media){row.remove();continue;}
        let pending=false, mediaIntent=null;
        if(media){
          row.className='ps-device-frame';
          const heading=document.createElement('h3'),switchState=document.createElement('p'),note=document.createElement('p');
          heading.textContent='SoundCloud';switchState.className='ps-device-switch-state';
          row.prepend(heading,switchState);note.className='ps-device-note';row.insertBefore(note,button);
          note.textContent=media.shared?'Geteilte Steuerung: betrifft auch andere zugeordnete Zonen. Wiedergabe hier nicht bestätigt.':
            'Zeigt den Schaltzustand, nicht die tatsächliche Wiedergabe.';
          row.dataset.psSoundcloud='';
          row.syncState=(states)=>{if(!active())return;
            const state=states?.[media.entity]?.state??media.state;
            switchState.textContent=['on','off'].includes(state)?'Steuerung: '+({on:'Ein',off:'Aus'})[state]:'Steuerung nicht verfügbar';
            switchState.dataset.state=state;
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
          button.disabled=true;pending=true;
          try{
            const preview=await this.call('zone_buttons',{...scope,kind,...intent});
            if(!active())return;
            const confirm=document.createElement('button'),stop=document.createElement('button');
            confirm.type=stop.type='button';confirm.dataset.psActionPrimary='';confirm.textContent=button.textContent+' bestätigen';stop.textContent='Abbrechen';
            text.textContent='Vorhandene Aktion aus dem Habitus-Dashboard. Gültig für 10 Sekunden.';
            const close=()=>{confirm.remove();stop.remove();};
            stop.onclick=()=>{close();pending=false;button.disabled=false;row.syncState?.(this.ha?.states);text.textContent='Nicht ausgeführt.';};
            confirm.onclick=async()=>{
              if(!active()||!confirm.isConnected)return;
              close();text.textContent=kind==='accent'?'Akzentlicht wird angefordert …':'Auftrag wird übergeben …';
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
              }catch{if(active())text.textContent='Auftrag nicht bestätigt. Kein erneuter Aufruf.';}
              finally{pending=false;if(active()){if(media)row.syncState(this.ha?.states);else if(kind==='accent')button.disabled=false;}}
            };
            row.append(confirm,stop);
            setTimeout(()=>{if(active()&&confirm.isConnected){close();pending=false;button.disabled=false;row.syncState?.(this.ha?.states);text.textContent='Vorschau abgelaufen.';}},10000);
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
        const button=document.createElement('button');button.textContent='Zone beenden';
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
    const seq=++this.seq;this.draw('Zone beenden','Zuordnung und Freigabe werden erneut geprüft …');
    try{
      const data=await this.call('end_preview',{anchor});
      if(seq!==this.seq||this.offline)return;
      const buttons=this.draw('Zone beenden',`Bestehendes Home-Assistant-Skript: ${data.name} (${data.entity}). Gültig für 10 Sekunden.`);
      buttons('Jetzt bestätigen',async()=>{
        if(seq!==this.seq||this.offline)return;
        const send=++this.seq;this.endInFlight=true;this.endOutcomeUnknown=false;this.draw('Zone beenden','Auftrag wird geprüft …');
        try{
          const reply=await this.call('confirm',{proof:data.proof});
          if(send!==this.seq)return;
          this.endInFlight=false;
          this.draw('Zone beenden',reply.status==='submitted'?'Skriptaufruf übergeben. Ausführung und Wirkung nicht bestätigt.':'Auftragsstatus nicht bestätigt. Kein erneuter Aufruf.')('Zurück zur Zone',()=>this.showWorkspace());
        }catch{if(send===this.seq){this.endInFlight=false;this.endOutcomeUnknown=true;
          this.draw('Zone beenden','Auftrag nicht bestätigt. Kein erneuter Aufruf.')('Zurück zur Zone',()=>this.showWorkspace())}}
      });
      buttons('Abbrechen',()=>this.showWorkspace());
      setTimeout(()=>{if(seq===this.seq)this.showWorkspace()},10000);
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
  async showNativeSettings(anchor=this.anchor??null){
    const seq=++this.seq;this.nativeView='settings';this.settingsAnchor=anchor;
    this.draw('Einstellungen','Vorhandene Home-Assistant-Zuordnungen werden gelesen …');
    try{
      const data=await this.call('workspace',anchor?{anchor,include_rule_parameters:true}:{});
      if(seq!==this.seq||this.offline)return;
      const button=this.draw('Einstellungen',anchor?
        ('Lichtautomatik für '+data.zone+'. Es werden vorhandene Helfer verwendet.') :
        'Zone auswählen. Ein Öffnen oder Lesen ändert nichts.');
      if(!anchor){
        for(const row of data.zones)button(row.name,()=>this.showNativeSettings(row.anchor));
        if(this.ha.user?.is_admin&&data.zones.length)button('Licht und Steckdosen: Freigaben prüfen',()=>this.showGrantReview(data.zones));
        return;
      }
      button('Andere Zone einstellen',()=>this.showNativeSettings(null));
      const seen=new Set();
      for(const [role,label] of [['dynamic','Dynamische Lichtregelung'],['mood','Stimmungslicht']]){
        const row=data.lighting_preferences?.[role];
        const text=document.createElement('p');this.shadowRoot.append(text);
        if(data.presence==='unknown'||!row?.entity?.startsWith('input_boolean.')||
            !['on','off'].includes(row.state)||seen.has(row.entity)){
          text.textContent=label+': kein aktuell bestätigter Helfer.';continue;
        }
        seen.add(row.entity);text.textContent=label+' · '+(row.state==='on'?'Ein':'Aus');
        const inEditor=data.dashboard_parameters?.some(helper=>helper.entity===row.entity&&helper.editable);
        if(inEditor){button(label+' im Automationseditor öffnen',()=>this.showNativeRules(anchor));continue;}
        button(label+' öffnen',()=>{
          const control=document.createElement('ps-zone-action');
          control.embedded={anchor,entity:row.entity,inline:true};control.hass=this.ha;text.after(control);
        });
      }
    }catch{if(seq===this.seq&&!this.offline)this.draw('Einstellungen','Keine bestätigte Zone für die Einstellungen.')('Andere Zone einstellen',()=>this.showNativeSettings(null));}
  }
  openView(id){
    if(id==='styx'){this.showNativeStyx();return;}
    if(id==='brain'){this.showNativeBrain();return;}
    if(id==='rules'){this.showNativeRules(this.nativeView==='rules'?this.rulesAnchor:this.anchor??null);return;}
    if(id==='settings'){this.showNativeSettings(this.nativeView==='settings'?this.settingsAnchor:this.anchor??null);return;}
    this.nativeView=null;this.showWorkspace();
  }
  async showNativeRules(anchor=null){
    const seq=++this.seq;this.nativeView='rules';this.rulesAnchor=anchor;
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
        for(const row of data.zones)button(row.name,()=>this.showNativeRules(row.anchor));
        return;
      }
      button('Andere Zone wählen',()=>this.showNativeRules());
      const mountHeading=(tag,text,parent=this.shadowRoot)=>{
        const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;
      };
      mountHeading('h2','Szenen');
      const sceneIds=new Set();
      for(const row of data.scenes??[]){
        if(sceneIds.has(row.entity))continue;
        sceneIds.add(row.entity);this.mountScene(anchor,row,seq);
      }
      if(!sceneIds.size)mountHeading('p','Keine bestätigte Szene für diese Zone.');
      mountHeading('h2','Automationseditor · '+data.zone);
      mountHeading('p','Blockansicht: Ablauf ansehen und vorhandene Helfer bearbeiten. Regelstruktur im YAML-Modus ändern.');
      if(topology.kind==='unavailable'){
        mountHeading('p','Regelstruktur derzeit nicht verfügbar. Szenen und vorhandene Helfer bleiben separat sichtbar.');
        button('Regelstruktur erneut laden',()=>this.showNativeRules(anchor));
      }else if(topology.kind==='restricted'){
        mountHeading('p','Regelstruktur und YAML sind nur für Administrierende verfügbar.');
      }else if(!topology.rules.length){
        mountHeading('p','Keine Automationen für die Blockansicht dieser Zone bestätigt.');
      }
      const rules=new Map();
      const names={state:'Zustand',numeric_state:'Grenzwert',time:'Uhrzeit',time_pattern:'Zeitintervall',sun:'Sonnenstand',
        event:'Ereignis',device:'Geräteauslöser',template:'Vorlage',webhook:'Webhook',calendar:'Kalender',
        tag:'Tag',zone:'Zone',homeassistant:'Home Assistant'};
      const entityName=id=>this.ha.states?.[id]?.attributes?.friendly_name||id.split('.').at(-1).replaceAll('_',' ');
      const ruleNode=(id,name)=>{
        if(rules.has(id))return rules.get(id);
        const box=document.createElement('section');box.className='zone-rule-card';this.shadowRoot.append(box);
        mountHeading('h3',name,box);rules.set(id,box);return box;
      };
      for(const rule of topology.rules??[]){
        const node=ruleNode(rule.entity,rule.name);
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
        block('Regel',[rule.name+(rule.state==='off'?' · Aus':'')+
          (rule.steps?.length?' · '+rule.steps.length+' konfigurierte Schritte':'')],'rule');
        const targets=(rule.targets??[]).map(entityName);
        block('Direkte Ziele',targets.length?targets:['Keine konkreten Ziele belegt'],'output');
        if(rule.incomplete)mountHeading('p','Weitere Verbindungen sind nicht vollständig aufgelöst.',node);
        node.append(chain);
        this.mountNativeYamlLink(anchor,rule,node,seq);
      }
      for(const row of data.rule_parameters??[]){
        const node=ruleNode(row.rule,row.rule_name),group=document.createElement('details');
        mountHeading('summary',row.name,group);node.append(group);
        group.ontoggle=()=>{
          if(!group.open){group.querySelector('ps-zone-action')?.remove();return;}
          if(!group.isConnected||this.offline||group.querySelector('ps-zone-action'))return;
          const control=document.createElement('ps-zone-action');
          control.embedded={anchor,entity:row.entity};control.hass=this.ha;group.append(control);
        };
      }
      if(!(data.rule_parameters?.length||data.dashboard_parameters?.some(row=>row.rule)))
        mountHeading('p','Keine bestehenden Grenzwert-Helfer sind einer Automation eindeutig zugeordnet.');
      const unconfirmed=[];
      for(const row of data.dashboard_parameters??[]){
        if(row.editable)this.mountDashboardThreshold(anchor,row,row.rule?ruleNode(row.rule,row.rule_name):
          ruleNode('existing-unmapped','Weitere vorhandene Helfer'),seq);
        else unconfirmed.push(row);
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
    }catch{if(seq===this.seq&&!this.offline)this.draw(title,'Die Zuordnungen dieser Zone sind nicht verfügbar.')('Andere Zone wählen',()=>this.showNativeRules());}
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
        let revision=data.revision;
        const field=document.createElement('textarea'),label=document.createElement('label');
        const preview=document.createElement('pre'),check=document.createElement('button'),save=document.createElement('button');
        const reload=document.createElement('button'),blocks=document.createElement('button');
        blocks.type='button';blocks.hidden=true;blocks.textContent='Zurück zur aktualisierten Blockansicht';
        blocks.onclick=()=>{if(seq===this.seq&&advanced.isConnected&&!this.offline)this.showNativeRules(anchor);};
        label.textContent='YAML der Originalregel: '+rule.name;
        field.rows=12;field.maxLength=48000;field.spellcheck=false;field.value=data.yaml;label.append(field);
        field.style.cssText='display:block;width:100%;box-sizing:border-box;font:14px/1.5 monospace;padding:.55rem;resize:vertical';
        preview.hidden=true;preview.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:24rem;overflow:auto';
        check.type=save.type=reload.type='button';
        check.textContent='YAML prüfen';save.textContent='Geprüfte Regel speichern';reload.textContent='Originalregel neu laden';
        save.hidden=true;reload.hidden=true;
        const mounted=()=>seq===this.seq&&advanced.isConnected&&!this.offline;
        const own=()=>mounted()&&advanced.open;
        let draftGeneration=0,saving=false;
        const clear=()=>{draftGeneration++;preview.hidden=true;preview.textContent='';save.hidden=true;save.onclick=null;};
        field.oninput=clear;
        advanced.addEventListener('toggle',()=>{if(!advanced.open&&!saving){clear();check.disabled=false;field.disabled=false;}});
        status.textContent='Nur diese Originalregel. Erst prüfen, dann speichern.';
        advanced.append(label,check,save,reload,preview);node.append(blocks);
        reload.onclick=async()=>{
          if(!own())return;
          const current=++draftGeneration;
          try{
            const again=await this.call('automation_yaml',{...scope,operation:'read'});
            if(!own()||current!==draftGeneration)return;
            field.value=again.yaml;revision=again.revision;reload.hidden=true;clear();
            status.textContent='Aktuelle Originalregel geladen.';
          }catch{if(own())status.textContent='Originalregel konnte nicht neu geladen werden.';}
        };
        check.onclick=async()=>{
          if(!own()||check.disabled)return;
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
              saving=true;save.hidden=true;field.disabled=true;check.disabled=true;
              status.textContent='Originalregel wird gespeichert …';
              try{
                const reply=await this.call('automation_yaml',{...scope,operation:'save',proof:result.proof});
                if(!mounted())return;
                if(!['saved_reloaded','saved_reload_unconfirmed'].includes(reply.status))throw Error('Speicherung nicht bestätigt.');
                field.value=reply.yaml;revision=reply.revision;clear();
                blocks.hidden=reply.status!=='saved_reloaded';
                status.textContent=blocks.hidden?'Originalregel gespeichert. Neuladen nicht bestätigt.':
                  'Originalregel gespeichert, zurückgelesen und neu geladen.';
              }catch(err){
                if(mounted()){status.textContent=err.message||'Speicherung nicht bestätigt. Kein automatischer Neuversuch.';reload.hidden=false;}
              }finally{saving=false;if(mounted()){field.disabled=false;check.disabled=false;}}
            };
          }catch(err){
            if(usable()){status.textContent=err.message||'YAML ungültig. Nichts wurde gespeichert.';reload.hidden=err.code!=='changed';}
          }finally{if(own())check.disabled=false;}
        };
      }catch{if(valid())status.textContent='Die Originalregel ist hier nicht bearbeitbar. Es wird keine Kopie angelegt.';}
    };
  }
  mountDashboardThreshold(anchor,row,section,seq){
    const detail=document.createElement('details'),title=document.createElement('summary'),body=document.createElement('div');
    title.textContent=row.name;detail.append(title,body);section.append(detail);
    let load=0;
    detail.ontoggle=async()=>{
      const generation=++load,valid=()=>generation===load&&seq===this.seq&&detail.open&&detail.isConnected&&!this.offline;
      body.replaceChildren();if(!valid())return;
      const scope={anchor,entity:row.entity};
      try{
        const data=await this.call('dashboard_threshold',scope);
        if(!valid())return;
        if(data.rule!==(row.rule??null)||![data.min,data.max,data.step,data.value].every(Number.isFinite))throw Error('scope');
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
          prepare.disabled=true;input.disabled=true;
          try{
            const preview=await this.call('dashboard_threshold',{...scope,reported:data.reported,value:wanted});
            if(!valid())return;
            const ok=document.createElement('button'),back=document.createElement('button');
            ok.type=back.type='button';ok.textContent='Wert speichern';back.textContent='Abbrechen';
            receipt.textContent=pretty(data.value)+' → '+pretty(wanted)+(toggle?'':' '+data.unit)+
              (consumers.length?' · '+consumers.join(', '):'')+
              (zones.length?' · Zonen: '+zones.join(', '):'')+
              (data.impact_incomplete?' · Auswirkung nicht vollständig belegt.':'');
            body.append(ok,back);
            const close=()=>{ok.remove();back.remove();};
            back.onclick=()=>{close();prepare.disabled=false;input.disabled=false;receipt.textContent='Nicht geändert.';};
            ok.onclick=async()=>{
              if(!valid()||!ok.isConnected)return;
              close();receipt.textContent='Wert wird gespeichert …';
              try{
                const result=await this.call('dashboard_threshold',{...scope,proof:preview.proof});
                if(valid())receipt.textContent=result.status==='read_back'?
                  'Gespeichert und aus Home Assistant bestätigt: '+pretty(result.value)+(toggle?'':' '+result.unit)+'. Regel unverändert.':
                  'Wert nicht bestätigt. Kein automatischer Neuversuch.';
              }catch{if(valid())receipt.textContent='Wert nicht bestätigt. Regler schließen und neu öffnen.';}
            };
            setTimeout(()=>{if(valid()&&ok.isConnected){close();receipt.textContent='Vorschau abgelaufen. Regler erneut öffnen.';}},10000);
          }catch{if(valid())receipt.textContent='Wert oder Zuordnung hat sich geändert. Regler erneut öffnen.';}
        };
      }catch{if(valid())body.textContent='Regler ist nicht eindeutig bestätigt und bleibt nur lesbar.';}
    };
  }
  async showNativeBrain(preselect=null){
    this.nativeView='brain';const seq=++this.seq;
    this.draw('3D-Brain','Habituszonen werden gelesen …');
    try{
      const [data,ui]=await Promise.all([this.call('workspace',{}),import('./brain-v7.js')]);
      if(this.seq!==seq||this.offline)return;
      this.draw('3D-Brain','Gesamtübersicht, Zonen und Regelzweige in derselben Karte.');
      const host=document.createElement('div');this.shadowRoot.append(host);
      let drillRequest=0, followZone=null;
      const drill=async anchor=>{
          const request=++drillRequest;
          const current=()=>request===drillRequest&&seq===this.seq&&host.isConnected&&!this.offline;
          if(!current())return;
          try{
            const [zone,graph]=await Promise.all([
              this.call('workspace',{anchor}),
              this.ha.user?.is_admin?this.call('brain_topology',{anchor}).catch(()=>({rules:[]})):{rules:[]},
            ]);
            if(!current())return;
            brain.showZone(anchor,graph.rules??[],zone.sensors?.items??[]);
            brain.updateSensors(this.ha.states);
            followZone?.(anchor);
          }catch{if(current())brain.showZone(anchor,[],[]);}
      };
      const brain=ui.mountNativeBrain(host,data.zones,{
        onSelect:anchor=>{
          if(this.seq!==seq||this.offline)return;
          this.anchor=anchor;this.room=null;this.openView('zones');
        },
        memberName:entity=>this.ha.states?.[entity]?.attributes?.friendly_name||entity.split('.').at(-1).replaceAll('_',' '),
        onSensorDetail:(anchor,row,host)=>{host.hidden=false;this.showBrainSensorDetail(anchor,row,host,ui,seq);},
        onDrill:anchor=>drill(anchor),
      });
      let timer=null, capture=0;
      const cancel=()=>{capture++;clearTimeout(timer);timer=null;};
      this.brainSensorFeed=states=>brain.updateSensors(states);
      this.disposeBrain=()=>{this.brainSensorFeed=null;drillRequest++;cancel();brain.dispose();};
      if(this.ha.user?.is_admin&&data.zones.length){
        const region=document.createElement('section'),title=document.createElement('h2');
        const label=document.createElement('label'),select=document.createElement('select');
        const read=document.createElement('button'),result=document.createElement('div');
        title.textContent='Bestätigte Regelspuren';label.textContent='Zone für Regelspuren ';
        result.setAttribute('role','status');read.type='button';read.textContent='Regelspuren lesen';
        for(const row of data.zones)select.add(new Option(row.name,row.anchor));
        const live=document.createElement('button'), caption=document.createElement('p');
        live.type='button';live.textContent='Live beobachten';live.setAttribute('aria-pressed','false');
        caption.className='brain-route-caption';caption.setAttribute('role','status');
        host.append(caption);
        const reset=()=>{
          cancel();read.disabled=false;live.disabled=false;live.setAttribute('aria-pressed','false');
          caption.textContent='';brain.clearRun();result.replaceChildren();
        };
        select.onchange=reset;
        const scan=async(watch)=>{
          reset();
          const id=capture,anchor=select.value;
          const active=()=>id===capture&&seq===this.seq&&region.isConnected&&!this.offline;
          let last=null, baseline=false;
          live.setAttribute('aria-pressed',String(watch));
          const runIdentity=row=>[row.started,row.input,row.rule,row.action_path].join('|');
          const refresh=async()=>{
            if(!active())return;
            if(document.hidden&&watch){timer=setTimeout(refresh,4000);return;}
            if(!baseline){read.disabled=true;result.textContent='Letzte 15 Minuten werden geprüft …';}
            try{
              const response=await this.call('brain_runs',{anchor});
              if(!active())return;
              result.replaceChildren();
              const runs=(Array.isArray(response.runs)?response.runs:[]).filter(row=>row.status==='confirmed_run'&&
                /^(binary_sensor|sensor)\.[a-z0-9_]+$/.test(row.input)&&/^automation\.[a-z0-9_]+$/.test(row.rule)&&
                /^action\/\d+(?:\/[a-z_0-9]+)*$/.test(row.action_path)&&Number.isFinite(Date.parse(row.started))&&
                row.action_dispatch==='unconfirmed'&&row.effect==='unconfirmed').slice(0,4);
              for(const row of runs){
                row.resolved_targets=(Array.isArray(row.resolved_targets)?row.resolved_targets:[])
                  .filter(entity=>typeof entity==='string'&&/^[a-z_]+\.[a-z0-9_]+$/.test(entity)).slice(0,8);
              }
              const newest=runs[0], newestKey=newest?runIdentity(newest):null;
              if(!newest){
                result.textContent='Keine bestätigte Regelspur in den letzten 15 Minuten.';
                caption.textContent=watch?'Warte auf einen bestätigten Regellauf.':'';
                brain.clearRun();
              }
              if(newest&&(!watch||newestKey!==last)){
                const input=this.ha.states?.[newest.input]?.attributes?.friendly_name||newest.input;
                const rule=this.ha.states?.[newest.rule]?.attributes?.friendly_name||newest.rule;
                const isLive=watch&&baseline;
                brain.showRun(anchor,isLive,newest);
                caption.textContent=(isLive?'Neu bestätigt: ':'Letzter bestätigter Lauf: ')+input+' → '+rule;
              }
              last=newestKey;baseline=true;
              for(const row of runs){
                const p=document.createElement('p');
                const input=this.ha.states?.[row.input]?.attributes?.friendly_name||row.input;
                const rule=this.ha.states?.[row.rule]?.attributes?.friendly_name||row.rule;
                const targets=row.resolved_targets.map(entity=>this.ha.states?.[entity]?.attributes?.friendly_name||entity);
                p.textContent=input+' → '+rule+(targets.length?' · Ziel aus Regelspur: '+targets.join(', '):'')+
                  ' · Gerätebefehl und Wirkung nicht belegt.';
                result.append(p);
              }
            }catch{
              if(!active())return;
              brain.clearRun();caption.textContent='';
              result.textContent='Regelspuren für diese Zone nicht verfügbar.';
              baseline=false;last=null;
            }finally{
              if(active()){read.disabled=false;if(watch)timer=setTimeout(refresh,4000);}
            }
          };
          await refresh();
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
      if(preselect&&data.zones.some(row=>row.anchor===preselect))drill(preselect);
    }catch{if(this.seq===seq&&!this.offline)this.draw('3D-Brain','Keine bestätigte Zonenübersicht.');}
  }
  async showBrainSensorDetail(anchor,row,host,ui,seq){
    const status=document.createElement('p'),chart=document.createElement('div');
    status.setAttribute('role','status');
    const reading=this.ha.states?.[row.entity],stamp=Date.parse(reading?.last_updated);
    status.textContent=(reading?.state??row.state)+(row.unit?' '+row.unit:'')+
      (Number.isFinite(stamp)?' · Letzte Meldung '+new Date(stamp).toLocaleString('de-DE'):'');
    host.append(status,chart);
    const valid=()=>seq===this.seq&&chart.isConnected&&!this.offline;
    await this.readBrainSensorHistory(anchor,row,chart,ui,valid);
  }
  async readBrainSensorHistory(anchor,row,chart,ui,valid){
    const supported=new Set(['°C','°F','%','lx','lux']);
    if(!/^sensor\.[a-z0-9_]+$/.test(row.entity)||!supported.has(row.unit)){
      if(valid())chart.textContent='Kein numerischer Verlauf für diesen Sensor verfügbar.';
      return;
    }
    const end=Math.floor(Date.now()/1000),start=end-86400;
    chart.textContent='Aufzeichnungen der letzten 24 Stunden werden gelesen …';
    try{
      const data=await this.call('workspace',{anchor,include_history_sources:true});
      const contains=value=>value.history_sources?.some(item=>item.entity===row.entity&&item.unit===row.unit);
      if(!valid())return;
      if(!contains(data))throw Error('scope');
      const response=await this.ha.connection.sendMessagePromise({type:'history/history_during_period',
        entity_ids:[row.entity],start_time:new Date(start*1000).toISOString(),
        include_start_time_state:false,significant_changes_only:false,minimal_response:false,no_attributes:false});
      if(!valid())return;
      const latest=await this.call('workspace',{anchor,include_history_sources:true});
      if(!valid())return;
      if(!contains(latest))throw Error('scope');
      ui.drawNativeSensorHistory(chart,response?.[row.entity]??[],row,start,end+1);
    }catch{if(valid())chart.textContent='Der aufgezeichnete Verlauf ist für diesen Sensor nicht verfügbar.';}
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
  draw(title,text){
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
    add('style',`.ps-device-frame{box-sizing:border-box;min-width:0;margin:.45rem 0;padding:1rem;border:1px solid var(--divider-color,#a9bbbd);border-radius:var(--ps-radius-panel,1rem);background:var(--card-background-color,#fff)}.device-grid .ps-device-frame{margin:0}.ps-device-frame h3{margin:0 0 .45rem;font-size:1.04rem;line-height:1.25}.ps-device-frame button,.ps-device-frame input{min-height:44px}.ps-device-frame input{display:block;max-width:100%;font:inherit;margin:.25rem 0 .35rem;padding:0 .5rem}.ps-device-readings{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem;margin:.5rem 0}.ps-device-readings dt,.ps-device-note{font-size:.84rem;color:var(--secondary-text-color,#3c5a5c)}.ps-device-readings dd{margin:0;font-size:1.08rem;font-weight:650;font-variant-numeric:tabular-nums}.ps-device-switch-state{width:fit-content;margin:.2rem 0;padding:.15rem .55rem;border-radius:20px;font-size:.88rem;font-weight:650;background:var(--secondary-background-color,#eef4f7)}.ps-device-switch-state[data-state=on]{color:var(--ps-status-active,#174c45);background:var(--ps-status-active-bg,var(--ps-accent-soft,#bcebe2))}`);
    add('style',`.zone-rule-card{border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-panel,1rem);margin:.9rem 0;padding:var(--ps-pad,.75rem);background:var(--card-background-color,#fff)}.zone-rule-card h3{margin:.25rem 0 .65rem}.zone-rule-card[data-rule-mode=yaml]>.zone-rule-chain,.zone-rule-card[data-rule-mode=yaml]>details:not(.zone-yaml-mode){display:none}.zone-rule-chain{list-style:none;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.6rem}.zone-rule-chain>li{border-inline-start:4px solid var(--ps-status-info,#3882a8);border-radius:.5rem;padding:.45rem;background:var(--secondary-background-color,#eef4f7);position:relative}.zone-rule-chain>.zone-chain-rule{border-color:var(--ps-path-rule,#7670ca)}.zone-rule-chain>.zone-chain-output{border-color:var(--ps-status-active,#40826f)}.zone-rule-chain>li+li:before{content:'→';position:absolute;left:-.52rem;top:.35rem;color:var(--primary-text-color,#153135)}.zone-rule-chain ul{padding-inline-start:1rem;margin:.2rem 0}.zone-rule-card details{padding:.35rem 0}.zone-rule-card input,.zone-rule-card select{min-height:44px;font:inherit;width:auto;max-width:100%}@media(max-width:540px){.zone-rule-chain{grid-template-columns:1fr}.zone-rule-chain>li+li:before{content:'↓';top:-.82rem;left:.42rem}}`);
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
          item.onclick=()=>{if(item.isConnected&&!this.offline){this.anchor=row.anchor;this.room=null;this.showWorkspace();}};
          nav.append(item);
        }
      }
    }
    if(this.embedded?.inline){
      add('style',`:host{box-sizing:border-box;min-width:0;width:100%;margin:0;padding:1rem;border:1px solid var(--divider-color,#a9bbbd);border-radius:var(--ps-radius-panel,1rem);background:var(--card-background-color,#fff);display:flex;flex-direction:column;gap:.45rem}h2{font-size:1.04rem;line-height:1.25;margin:0}.device-kind{font-size:.72rem;letter-spacing:.08em;text-transform:uppercase}.device-state{display:flex;align-items:center;gap:.45rem;width:fit-content;padding:.15rem .55rem;border-radius:20px;font-size:.88rem;font-weight:650;background:var(--secondary-background-color,#eef4f7)}.device-state:before{content:'';border-radius:50%;width:.5rem;height:.5rem;background:currentColor}.device-state[data-state=on]{color:var(--ps-status-active,#174c45);background:var(--ps-status-active-bg,var(--ps-accent-soft,#bcebe2))}.device-controls{display:flex;flex-wrap:wrap;gap:.4rem}.device-controls button{min-height:44px;margin:0;padding:.48rem .7rem}.device-note{margin:0;font-size:.84rem;color:var(--secondary-text-color,#3c5a5c)}.dim-level{margin:.35rem 0 0}.dim-level input{height:44px}`);
      const kind=add('small',this.scope?.entity?.startsWith('light.')?'Licht':'Schalter');kind.className='device-kind';
      add('h2',title);
      const note=add('p',text);note.className='device-note';note.setAttribute('role','status');
      const controls=add('div','');controls.className='device-controls';
      return (caption,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=caption;controls.append(b);b.onclick=()=>{if(!b.isConnected||b.disabled)return;b.disabled=true;fn();}};

    }
    add('small',this.dialog?'PILOTSUITE  /  NUR LESEN':this.workspace?'PILOTSUITE  /  HABITUS-ZONEN':'PILOTSUITE  /  EINZELGERÄT');add('h1',title);add('p',text).setAttribute('role','status');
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
    if(!tile||!tile.dirty||this.offline||!this.isConnected||this.shadowRoot.activeElement)return;
    clearTimeout(this.deviceRefresh);
    this.deviceRefresh=setTimeout(()=>{
      if(this.deviceTile===tile&&tile.dirty&&!this.shadowRoot.activeElement&&!this.offline&&this.isConnected)
        this.read(undefined,undefined,tile.feedback);
    },180);
  }
  syncDeviceTile(){
    const tile=this.deviceTile;
    if(!tile||this.offline||tile.entity!==this.scope?.entity)return;
    const raw=this.ha.states?.[tile.entity];
    if(!raw)return;
    const pct=raw.state==='on'&&Number.isInteger(raw.attributes?.brightness)&&raw.attributes.brightness>=0&&raw.attributes.brightness<=255
      ? ' · '+Math.round(raw.attributes.brightness*100/255)+' %':'';
    const label={on:'Ein',off:'Aus',unavailable:'Nicht erreichbar',unknown:'Status unbekannt'}[raw.state]??raw.state;
    const text=label+pct;
    if(tile.badge.textContent!==text){tile.badge.textContent=text;tile.badge.setAttribute('aria-label','Gerätezustand: '+text);}
    tile.badge.dataset.state=raw.state;
    // The HA event is observational; it never confirms our command or creates permission.
    if(raw.last_updated!==tile.observedAt){
      tile.observedAt=raw.last_updated;tile.dirty=true;this.queueDeviceRefresh();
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
      if(this.embedded?.inline){
        const note=this.shadowRoot.querySelector('.device-note'),badge=document.createElement('span');
        badge.className='device-state';badge.dataset.state=d.value;
        badge.textContent=({unavailable:'Nicht erreichbar',unknown:'Status unbekannt'})[d.value]??state;
        badge.setAttribute('aria-label','Gerätezustand: '+badge.textContent);
        note.before(badge);note.hidden=!note.textContent;
        this.deviceTile={entity:d.entity,badge,feedback,observedAt:this.ha.states?.[d.entity]?.last_updated,dirty:false};
      }
      const everyday=/^(light|switch)\./.test(d.entity);
      if(!receipt||everyday&&matched)for(const [action,label] of [['turn_on','Einschalten'],['turn_off','Ausschalten']]){
        if(actions.includes(action)){
          const ordinary=/^(light|switch)\./.test(d.entity);
          btn(label+(ordinary?'':' prüfen'),()=>this[ordinary?'ordinary':'preview']({...d,action}));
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
      btn('Zustand neu lesen',()=>this.read());
    }catch{if(seq===this.seq)this.failure(receipt?'Wirkung unklar.':'Gerät offline, nicht zugeordnet oder nicht lesbar.')}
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
    if(this.offline||!['turn_on','turn_off','set_brightness'].includes(action)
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
