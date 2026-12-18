/* Native Home Assistant panel: only hass.callWS, never app/service credentials. */
class PilotSuiteAction extends HTMLElement {
  constructor(){super(); this.attachShadow({mode:'open'}); this.seq=0;}
  set hass(hass){
    this.ha=hass;this.start();
    for(const control of this.shadowRoot.querySelectorAll('ps-zone-action'))control.hass=hass;
    for(const card of this.shadowRoot.querySelectorAll('[data-ps-thermostat]'))card.hass=hass;
  }
  set route(route){this.start()}
  connectedCallback(){this.start()}
  disconnectedCallback(){this.stopDialog();this.seq++;this.key=null;this.last=null;this.unwatch()}
  unwatch(){
    if(!this.connection)return;
    this.connection.removeEventListener('disconnected',this.lost);
    this.connection.removeEventListener('ready',this.ready);
    this.connection=null;
  }
  watch(connection){
    if(connection===this.connection)return;
    this.unwatch();this.connection=connection;this.key=null;
    this.lost=()=>{
      if(this.connection!==connection)return;
      if(this.endInFlight)this.endOutcomeUnknown=true;
      this.endInFlight=false;
      this.stopDialog();this.seq++;this.offline=true;
      this.draw('Verbindung getrennt',this.endOutcomeUnknown?'Voriger Skriptaufruf nicht bestätigt. Kein erneuter Aufruf.':
        this.last?`Zuletzt bekannt: ${this.last}. Kein aktueller Nachweis.`:'Kein aktueller Nachweis.');
    };
    this.ready=()=>{
      if(this.connection!==connection||!this.offline)return;
      this.offline=false;
      if(this.workspace){this.showWorkspace();return}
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
      this.last=null;this.key=key;this.anchor=anchor;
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
        const button=this.draw('Habitus-Zonen',data.zones.length?'Zone auswählen':'Keine bestätigten Zonen verfügbar.');
        if(this.ha.user?.is_admin&&data.zones.length)button('Licht und Steckdosen: Freigaben prüfen',()=>this.showGrantReview(data.zones));
        for(const row of data.zones)button(`${row.name} · ${row.state==='on'?'anwesend':row.state==='off'?'nicht anwesend':'Anwesenheit unbekannt'}`,()=>{this.anchor=row.anchor;this.room=null;this.showWorkspace()});
        return;
      }
      const room=(data.subrooms??[]).find(row=>row.path===this.room);
      if(this.room&&!room)this.room=null;
      const allowed=room?new Set(room.entities):null;
      const inRoom=row=>!allowed||allowed.has(row.entity);
      const notice=this.endOutcomeUnknown?' Voriger Skriptaufruf nicht bestätigt. Es wurde nichts erneut ausgeführt.':'';
      const button=this.draw(room?.name||data.zone,(data.presence==='unknown'?'Anwesenheit unbekannt. Bedienung erst nach aktueller Bestätigung.':
        'Gerät wählen und Aktion direkt hier prüfen.')+notice);
      button('Alle Zonen',()=>{this.anchor=null;this.room=null;this.showWorkspace()});
      if(room)button('Zur ganzen Zone',()=>{this.room=null;this.showWorkspace()});
      else for(const child of data.subrooms??[])button(child.name,()=>{this.room=child.path;this.showWorkspace()});
      const readouts={temperature:'Temperatur',humidity:'Luftfeuchte',illuminance:'Helligkeit',coverage:'Ausleuchtungsgrad · Ist'};
      const readings=(room?[]:data.readings??[]).filter(row=>Object.hasOwn(readouts,row.kind)&&Number.isFinite(row.value));
      if(readings.length){
        const values=document.createElement('dl');values.setAttribute('aria-label',
          data.readings_origin==='existing_zone_summary'?'Zusammengefasste Zonenwerte':'Zonenwerte');
        for(const row of readings){
          const label=document.createElement('dt'),value=document.createElement('dd');
          label.textContent=readouts[row.kind];value.textContent=`${new Intl.NumberFormat('de-DE',{maximumFractionDigits:1}).format(row.value)} ${row.unit}`;
          value.title=row.name;values.append(label,value);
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
      for(const row of (data.thermostats??[]).filter(inRoom))this.mountThermostat(anchor,row,seq);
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
      if(!room){this.shadowRoot.append(endSlot);this.zoneEndStatus(anchorForEnd,endSlot,seq)}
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
      if(data.lighting_preferences&&!room){
        const panel=document.createElement('section'), heading=document.createElement('h2');
        heading.textContent='Lichtsteuerung';panel.append(heading);this.shadowRoot.append(panel);
        for(const [role,label] of [['dynamic','Dynamische Lichtregelung'],['mood','Stimmungslicht']]){
          const row=data.lighting_preferences[role];
          if(row?.entity?.startsWith('input_boolean.')&&['on','off'].includes(row.state)&&!shown.has(row.entity)){
            shown.add(row.entity);
            controlRow(panel,row,`${label} · ${row.state==='on'?'Ein':'Aus'}`);
          }else{
            const notice=document.createElement('p');notice.textContent=`${label}: kein eindeutig zugeordneter Helfer.`;
            panel.append(notice);
          }
        }
      }
      if(!data.members.some(inRoom)){
        const p=document.createElement('p');p.textContent='Keine bestätigten Geräte zur Bedienung verfügbar.';this.shadowRoot.append(p);
      }
      const groups=[['Licht',row=>row.entity.startsWith('light.')],['Steckdosen',row=>row.entity.startsWith('switch.')],['Weitere Bedienung',()=>true]];
      for(const [caption,include] of groups){
        const rows=data.members.filter(row=>inRoom(row)&&!shown.has(row.entity)&&include(row));
        if(!rows.length)continue;
        const section=document.createElement('section'), heading=document.createElement('h2');
        heading.textContent=caption;section.append(heading);this.shadowRoot.append(section);
        for(const row of rows){shown.add(row.entity);controlRow(section,row,row.name)}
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
  mountThermostat(anchor,row,seq){
    if(!/^climate\.[a-z0-9_]+$/.test(row.entity))return;
    const slot=document.createElement('section'),open=document.createElement('button');
    open.type='button';open.textContent=row.name+' · Solltemperatur';
    slot.append(open);this.shadowRoot.append(slot);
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
    label.textContent='Solltemperatur · '+(this.ha.config?.unit_system?.temperature||'HA-Einheit')+' ';
    Object.assign(input,{type:'number',step:'any',min:values.min,max:values.max,value:values.value,required:true});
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
    slot.replaceChildren(label,send,close,status);
  }
  showGrantReview(zones){
    const seq=++this.seq;
    const buttons=this.draw('Freigaben prüfen','Nur für dein angemeldetes HA-Admin-Konto. Die Prüfung schaltet nichts.');
    const current=()=>seq===this.seq&&this.isConnected&&!this.offline;
    buttons('Zurück zu allen Zonen',()=>this.showWorkspace());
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
          line.textContent=row.zone+' · '+row.name+' ('+row.entity+') · '+(row.action==='turn_on'?'Ein':'Aus')+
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
            this.draw('Freigaben gespeichert',actionCount+' freigegeben. Keine Geräte geschaltet.')('Zurück zu allen Zonen',()=>this.showWorkspace());
          }catch{if(submit===this.seq&&!this.offline)this.draw('Freigabe nicht bestätigt','Bitte neu prüfen. Kein automatischer Neuversuch.')('Erneut prüfen',()=>this.showGrantReview(zones));}
        });
        show(data.proof?'Abbrechen':'Zurück',()=>this.showGrantReview(zones));
      }catch{if(current()){status.textContent='Keine vollständige Prüfung möglich. Bitte Auswahl und Verbindung prüfen.';review.disabled=false;}}
    });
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
      const candidates=data.review_candidates||[];
      reason.textContent=data.name?'Zone beenden: Keine Ausführungsfreigabe.':
        data.dashboard_candidate?.name?'Zone beenden: '+data.dashboard_candidate.name+' im Habitus-Dashboard gefunden. Die PilotSuite-Abschaltrolle fehlt.':
        candidates.length?'Zone beenden: Zuordnung prüfen. '+candidates.map(r=>r.name).join(', '):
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
  async inquire(question,selection){
    const seq=++this.seq;this.draw('Styx','Aktuelle Zuordnung wird geprüft …');
    try{
      const result=await this.call('dialog',{question,...(selection?{selection}:{})});
      if(this.seq!==seq||this.offline)return;
      const button=this.draw('Styx · Zonenauskunft',result.answer);
      this.shadowRoot.querySelector('p').dataset.verdict=result.code;
      for(const row of result.choices)button(row.name,()=>this.inquire(question,row.selection));
      button('Noch einmal prüfen',()=>this.inquire(question));
    }catch{if(this.seq===seq)this.draw('Styx','Keine bestätigte Auskunft. Bitte HA-Anmeldung und Verbindung prüfen.')}
  }
  draw(title,text){
    const root=this.shadowRoot;root.replaceChildren();
    const add=(tag,v)=>{const e=document.createElement(tag);e.textContent=v;root.append(e);return e};
    add('style',`:host{display:block;color:var(--primary-text-color,#153135);padding:clamp(18px,5vw,64px);max-width:640px;margin:auto;font:16px/1.5 system-ui;overflow-wrap:anywhere}small{color:var(--primary-color,#007869);letter-spacing:.08em;font-weight:700}h1{font-size:26px;line-height:1.2}button{background:#006c61;color:white;border:0;border-radius:12px;padding:14px 18px;font:inherit;font-weight:600;cursor:pointer;margin:8px 10px 0 0}button+button{background:transparent;color:inherit;box-shadow:inset 0 0 0 1px #809a99}button:focus-visible{outline:3px solid #e6a439}`);
    if(!this.embedded&&!this.dialog){
      const back=add('a','← Zurück zu PilotSuite');
      back.href='/app/0d79c5e8_pilotsuite';back.rel='noreferrer';
      back.style.cssText='display:inline-flex;align-items:center;min-height:44px;margin-block-end:6px;color:var(--primary-color,#006c61);font-weight:650;text-underline-offset:3px';
    }
    add('small',this.dialog?'PILOTSUITE  /  NUR LESEN':this.workspace?'PILOTSUITE  /  HABITUS-ZONEN':'PILOTSUITE  /  EINZELGERÄT');add('h1',title);add('p',text).setAttribute('role','status');
    return (caption,fn)=>{const b=add('button',caption);b.onclick=()=>{if(!b.isConnected||b.disabled)return;b.disabled=true;fn()}};
  }
  async call(op,data){let t;try{return await Promise.race([this.ha.callWS({type:'pilotsuite_single_action/'+op,...data}),new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('timeout')),13000)})])}finally{clearTimeout(t)}}
  async read(receipt,prior){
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
      const btn=this.draw(d.name,`${d.zone} · ${d.entity} · ${state}.${linked} ${target}${msg}${actions.length||d.parameter?'':'Keine Freigabe oder passende Funktion für diese Aktion.'}`);
      if(!receipt)for(const [action,label] of [['turn_on','Einschalten prüfen'],['turn_off','Ausschalten prüfen']]){
        if(actions.includes(action))btn(label,()=>this.preview({...d,action}));
      }
      if(d.parameter&&!receipt){
        const minutes=d.parameter==='set_minutes',lux=d.parameter==='set_lux',percent=d.parameter==='set_percent',unit=helperUnits[d.parameter]||'%';
        const [min,max,step]=d.bounds;
        const label=document.createElement('label'),input=document.createElement('input');
        label.style.display='block';label.style.margin='16px 0 6px';
        label.textContent=`${minutes?'Gemeinsame Minutenbasis':lux?'Vorhandene Lux-Grenze':percent?'Ausleuchtungsziel':'Helligkeit'} · ${min}–${max} ${unit} · Schritt ${step} `;
        Object.assign(input,{type:'number',min,max,step,required:true,value:minutes||lux||percent?Number(d.value):Math.round(level*100/255)});
        input.style.cssText='font:inherit;width:6em;padding:12px;border-radius:8px;display:block;margin-top:8px';
        label.append(input);this.shadowRoot.append(label);
        const preview=amount=>this.preview({...d,action:d.parameter,amount,undo:false});
        btn(minutes?'Minutenbasis prüfen':lux?'Lux-Grenze prüfen':percent?'Ausleuchtungsziel prüfen':'Helligkeit prüfen',()=>{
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
