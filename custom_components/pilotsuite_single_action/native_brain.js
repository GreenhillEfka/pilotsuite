import {BrainScene,brainZoneColors} from './brain-scene-v5.js';
/* Native-panel adapter. Read-only workspace projection; no HA/service object. */
export function brainDeviceControlRows(device, members){
  const ids=new Set(device?.entities??[]);
  return members.filter(row=>ids.has(row.entity)&&/^(?:light|switch)\.[a-z0-9_]+$/.test(row.entity));
}
function brainLightReport(row,dimmable){
  const attributes=row?.attributes,brightness=attributes?.brightness;
  const state=!attributes?.restored&&!attributes?.assumed_state&&['on','off'].includes(row?.state)?row.state:null;
  const dim=dimmable&&state==='on'&&Number.isFinite(brightness)&&brightness>=0&&brightness<=255?
    ' · '+Math.round(brightness*100/255)+' %':'';
  return {state,text:state?(state==='on'?'Ein':'Aus')+dim:''};
}
export function brainTimerRemaining(stamp,now=Date.now()){
  const end=typeof stamp==='string'?Date.parse(stamp):NaN;
  if(!Number.isFinite(end)||!Number.isFinite(now))return null;
  const seconds=Math.max(0,Math.ceil((end-now)/1000));
  if(!seconds)return {seconds,text:'Endzeit erreicht · Statusmeldung ausstehend'};
  const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds/60)%60;
  const pad=value=>String(value).padStart(2,'0');
  return {seconds,text:'Noch '+(hours?hours+':'+pad(minutes):minutes)+':'+pad(seconds%60)};
}
export function brainPlayerSummary(row){
  const a=row?.attributes;
  if(!a||a.restored||a.assumed_state||!['playing','paused'].includes(row.state))return '';
  const status=row.state==='playing'?'Wiedergabe':'Pausiert';
  const title=typeof a.media_title==='string'?a.media_title.trim().slice(0,100):'';
  const level=Number.isFinite(a.volume_level)&&a.volume_level>=0&&a.volume_level<=1?
    Math.round(a.volume_level*100)+' % Lautstärke':'';
  return [status,title,level].filter(Boolean).join(' · ');
}
const deviceMetricKinds={temperature:'Temperatur',humidity:'Luftfeuchte',illuminance:'Helligkeit',battery:'Batterie'};
export function brainDeviceReadingRows(device, states){
  const values=[];
  for(const id of device?.entities??[]){
    if(!/^sensor\.[a-z0-9_]+$/.test(id))continue;
    const row=states?.[id], a=row?.attributes, kind=a?.device_class, unit=a?.unit_of_measurement;
    if(!Object.hasOwn(deviceMetricKinds,kind)||a?.restored||a?.assumed_state||
       typeof row.state!=='string'||!row.state.trim()||!Number.isFinite(Number(row.state))||
       typeof unit!=='string'||!unit.trim()||unit.length>12)continue;
    values.push({id,kind,label:deviceMetricKinds[kind],value:Number(row.state),unit});
  }
  return values.sort((a,b)=>Object.keys(deviceMetricKinds).indexOf(a.kind)-Object.keys(deviceMetricKinds).indexOf(b.kind)||a.id.localeCompare(b.id));
}
export function mountNativeBrain(host, rows, {onSelect,onDrill,onSensorDetail,onOverview,memberName,onOriginalEntity,createDeviceControl,onRuleParameter,onMediaAction,cameraAdapter,observePaths=true,embedded=false,cameraOriginalNotice=false}) {
  const svgNS='http://www.w3.org/2000/svg', doc=host.ownerDocument;
  // Only private static source rules enter this sheet. Constructible sheets
  // work under Home Assistant's stock style-src 'self' without a policy change.
  const scope=host.getRootNode();
  let sheet=null;
  const detachStyle=()=>{
    if(!sheet)return;
    scope.adoptedStyleSheets=scope.adoptedStyleSheets.filter(item=>item!==sheet);
    sheet=null;
  };

  const elem=(tag,classes,text)=>{const e=doc.createElement(tag);e.className=classes;if(text)e.textContent=text;return e;};
  const clean=[];const seen=new Set();
  for(const row of Array.isArray(rows)?rows:[]){
    if(clean.length>=100)break;
    if(typeof row?.anchor!=='string'||!/^binary_sensor\.[a-z0-9_]{1,160}$/.test(row.anchor)||
      typeof row.name!=='string'||!row.name.trim()||seen.has(row.anchor))continue;
    seen.add(row.anchor);clean.push({key:row.anchor,label:row.name.trim().slice(0,160)});
  }
  const view=elem('section','brain-galaxy brain-panel'), title=elem('h2','','Karte aller Habituszonen');
  title.id='ps-brain-map-heading';view.setAttribute('aria-labelledby',title.id);
  const status=elem('p','','Habituszonen aus Home Assistant');
  const mapNotice=elem('p','brain-map-notice');
  mapNotice.setAttribute('role','status');mapNotice.hidden=true;
  const densityNote=elem('p','brain-density-note');
  densityNote.hidden=true;
  const camera=elem('div','brain-camera');camera.setAttribute('role','group');camera.setAttribute('aria-label','Kartenansicht bedienen');
  const cameraButton=(parent,action,label,face)=>{
    const button=elem('button','secondary',face);button.type='button';button.dataset.camera=action;
    button.setAttribute('aria-label',label);button.title=label;parent.append(button);
  };
  for(const [name,buttons] of [
    ['Drehen',[['ArrowLeft','Links drehen','↶'],['ArrowRight','Rechts drehen','↷']]],
    ['Zoom',[['-','Herauszoomen','−'],['+','Heranzoomen','+']]],
  ]){
    const group=elem('div','brain-camera-group');group.setAttribute('role','group');group.setAttribute('aria-label',name);
    for(const [action,label,face] of buttons)cameraButton(group,action,label,face);
    camera.append(group);
  }
  cameraButton(camera,'reset','Ansicht zurücksetzen','Reset');
  const tagToggle=elem('label','brain-tag-toggle'),tagCheckbox=elem('input','');
  tagCheckbox.type='checkbox';tagCheckbox.checked=false;
  tagToggle.append(tagCheckbox,elem('span','','Tags anzeigen'));tagToggle.hidden=true;camera.append(tagToggle);
  const tagDisplays=[];
  const renderTagVisibility=()=>{
    for(const {pin,chip,line,labels} of tagDisplays){
      chip.hidden=line.hidden=!tagCheckbox.checked;
      if(tagCheckbox.checked)pin.setAttribute('aria-description','Tags: '+labels.join(', '));
      else pin.removeAttribute('aria-description');
    }
  };
  tagCheckbox.addEventListener('change',renderTagVisibility);
  const stage=elem('div','brain-figure');stage.tabIndex=0;stage.dataset.cameraZoom='anchored';stage.setAttribute('aria-label','Räumliche Ansicht der Habituszonen');
  if(!embedded)stage.dataset.cameraSemanticWheel='true';
  const svg=doc.createElementNS(svgNS,'svg');svg.setAttribute('class','brain-drawing');svg.setAttribute('aria-hidden','true');
  const objects=doc.createElementNS(svgNS,'g');objects.setAttribute('class','brain-objects');svg.append(objects);
  const regions=elem('div','native-brain-markers'), list=elem('ul','native-brain-list');
  const index=elem('details','brain-index');
  const indexTitle=elem('summary','','Elemente der Karte');
  const zoneSearch=elem('div','brain-zone-search');
  const searchLabel=elem('label','','Zonen im Brain suchen'),searchInput=elem('input',''),
    searchClear=elem('button','secondary','Suche leeren'),searchStatus=elem('p','');
  Object.assign(searchInput,{type:'search',autocomplete:'off',maxLength:96,placeholder:'Zonenname'});
  searchClear.type='button';searchStatus.setAttribute('role','status');
  searchLabel.append(searchInput);zoneSearch.append(searchLabel,searchClear,searchStatus);
  zoneSearch.hidden=true;index.append(indexTitle,zoneSearch,list);
  const legend=elem('section','brain-legend');
  legend.setAttribute('aria-label','Legende der Karte');
  const legendList=elem('ul','brain-legend-list');
  for(const [kind,label] of [
    ['configured','Nur konfiguriert'],['pulse','Sensorwert geändert'],
    ['verified','Regelweg belegt'],['active-path','Pfad läuft'],['timer','Nachlauf aktiv'],['target','Ziel aus Regelspur'],
    ['manual','Manueller Modus · Licht an'],
  ]){
    const sample=elem('span','brain-legend-sample');sample.setAttribute('aria-hidden','true');
    const item=elem('li','brain-legend-'+kind);
    item.append(sample,elem('span','',label));legendList.append(item);
  }
  const legendHelp=elem('details','brain-legend-help');
  legendHelp.append(elem('summary','','Was bedeutet das?'),
    elem('p','','In der Gesamtübersicht kennzeichnet die Flächenfarbe nur die Zone. Die Anwesenheit steht in der Zonenliste. Laufende Regelpfade sind gesondert markiert.'),
    elem('p','','Ein aktiver Nachlauf ist ein von Home Assistant gemeldeter Timer. Er zeigt nicht, welche Regel ihn gestartet hat oder ob ein Gerät reagiert hat.'),
    elem('p','','Ein laufender Pfad verbindet einen belegten Regellauf mit dem aktiven Nachlauf und demselben eingeschalteten Gerät. Die Pfadnummer am Regelknoten verweist auf dieselbe Nummer in der Liste.'),
    elem('p','','Ein belegter Regelweg zeigt einen ausgeführten Schritt. Auch ein Ziel aus der Regelspur bestätigt für sich noch keine Gerätewirkung.'),
    elem('p','','Die kurz gestrichelte Linie für den manuellen Modus zeigt nur: Der zugeordnete Helfer und die Leuchte sind eingeschaltet. Sie zeigt weder eine Person noch die Ursache des Einschaltens.'),
    elem('p','','Bei dicht stehenden Knoten bleibt ein belegter Pfad als kurze Linie sichtbar. Ohne Pfeil ist seine Richtung hier nicht ablesbar.'));
  legend.append(legendList,legendHelp);
  const crumbs=elem('nav','native-brain-crumbs');crumbs.setAttribute('aria-label','Brain-Zoomstufe');
  const controls=elem('div',''), instructions=elem('p',''), detail=elem('section','');
  const mapActions=elem('div','brain-map-actions');
  const ruleReceiptNote=elem('p','brain-timer-note brain-rule-receipt-note');ruleReceiptNote.hidden=true;
  const verifiedLane=elem('section','brain-active-timers brain-verified-lane'),
    verifiedHeading=elem('h3','','Letzte belegte Läufe'),verifiedPath=elem('ul','');
  let recentReceipts=null,activePaths=[],activePathsTimeout,activePathsLease=0,activePathStatus='unavailable';
  const activeLane=elem('section','brain-active-timers brain-active-paths'),activeList=elem('ul','');
  const activeHeading=elem('h3','','Belegte, laufende Pfade');activeHeading.tabIndex=-1;
  const activeCue=elem('button','brain-active-path-cue');activeCue.type='button';activeCue.hidden=true;
  activeCue.onclick=()=>{
    if(activeCue.hidden||activeLane.hidden||!activePaths.length)return;
    activeHeading.focus({preventScroll:true});activeHeading.scrollIntoView({block:'nearest'});
  };
  const clearActiveCue=()=>{
    const focused=scope.activeElement===activeCue;
    activeCue.hidden=true;activeCue.textContent='';
    if(focused)focusMapOrList(true);
  };
  let activeListSignature='';
  const activeNumbers=new Map();
  activeLane.hidden=true;
  const activeMessage=elem('p','brain-timer-note brain-active-path-message');
  activeMessage.setAttribute('role','status');
  activeLane.append(activeHeading,activeMessage,activeList);

  verifiedLane.hidden=true;
  verifiedLane.append(verifiedHeading,verifiedPath,
    elem('p','brain-timer-note','Bis zu vier abgeschlossene, belegte Läufe aus den letzten 15 Minuten. Ziele stammen aus der Regelspur; Gerätebefehl und Wirkung sind nicht belegt.'));
  const activity=elem('section','brain-active-timers'),timerList=elem('ul','');
  activity.hidden=true;activity.setAttribute('aria-label','Aktive Timer dieser Zone');
  const timerHeading=elem('h3','','Aktive Timer der Zone');
  const timerFeedback=elem('p','brain-timer-feedback');
  timerFeedback.setAttribute('role','status');
  timerList.addEventListener('focusin',()=>{timerFeedback.textContent='';});
  const timerNote=elem('p','brain-timer-note','Home Assistant meldet diese Timer als aktiv. Welcher Regelschritt sie gestartet hat, ist daraus nicht ersichtlich.');
  activity.append(timerHeading,timerNote,timerList);
  const stepPageSize=8;
  let scene, mapFailed=false, zone=null, rules=[], sensors=[], lights=[], lightPage=0, selected=null, selectedSensor=null, page=0, sensorPage=0, stepPage=0,
    receipt=null, links=null, traceTargets=[], timerKeys=new Set(), activeTimerKey='', currentNodes=[], previous=new Map(), latestStates=null;
  const lightRows=new Map(),deviceStateRows=new Map();
  const liveRows=new Map(),overviewRows=new Map(),cameraBookmarks=new Map(),stepProofLabels=new Map();
  let countdownTick=null,ruleListReturn=null;
  const searchKey=text=>text.toLocaleLowerCase('de-DE').normalize('NFD').replace(/\p{M}/gu,'').replaceAll('ß','ss');
  const filterOverview=()=>{
    if(zoneSearch.hidden)return;
    const terms=searchKey(searchInput.value).trim().split(/\s+/).filter(Boolean);
    let matches=0;
    for(const entry of overviewRows.values()){
      entry.row.hidden=terms.some(term=>!entry.searchName.includes(term));
      if(!entry.row.hidden)matches++;
    }
    searchClear.hidden=!searchInput.value;
    searchStatus.textContent=matches?matches+' von '+overviewRows.size+' Zonen in der Liste':'Keine passende Zone in der Liste.';
  };
  searchInput.addEventListener('input',filterOverview);
  searchClear.onclick=()=>{searchInput.value='';filterOverview();searchInput.focus();};
  let cameraScope=null;
  function setCameraScope(key,overview=false,goUp=null){
    if(!scene)return;
    const switching=key!==cameraScope;
    const previous=switching?cameraBookmarks.get(key):null;
    if(switching&&cameraScope){
      cameraBookmarks.delete(cameraScope);
      cameraBookmarks.set(cameraScope,{...scene.camera});
      if(cameraBookmarks.size>48)cameraBookmarks.delete(cameraBookmarks.keys().next().value);
    }
    const targetKey=key.startsWith('zone:')?key.slice(5):key.startsWith('rule:')?key.split('|')[1]:key.startsWith('device:')?'device:'+key.split('|')[1]:null;
    const adopt=targetKey&&scene.zoomTransfer?.key===targetKey?targetKey:null;
    if(previous&&!adopt){
      scene.cancelGesture?.();
      scene.camera={...previous};
    }
    cameraScope=key;
        scene.setScope(overview?'P':null,switching&&(!previous||!!adopt),false,overview,goUp,adopt);
    if(adopt){
      stage.classList.remove('brain-semantic-arrival');
      requestAnimationFrame(()=>{if(cameraScope===key&&stage.isConnected)stage.classList.add('brain-semantic-arrival');});
    }
  }
  const pulses=new Map();
  const clearPulses=()=>{for(const timer of pulses.values())clearTimeout(timer);pulses.clear();previous=new Map();};
  const virtual={state:'Zustand',numeric_state:'Grenzwert',time:'Uhrzeit',time_pattern:'Zeitintervall',
    sun:'Sonnenstand',event:'Ereignis',device:'Geräteauslöser',template:'Vorlage',webhook:'Webhook',
    calendar:'Kalender',tag:'Tag',zone:'Zone',homeassistant:'Home Assistant'};
  const button=(container,label,action)=>{
    const b=elem('button','',label);b.type='button';b.onclick=()=>{if(view.isConnected)action();};container.append(b);return b;
  };
  const zoneColors=brainZoneColors(clean.map(row=>row.key));
  const zoneSwatch=key=>{
    if(!zoneColors.has(key))return null;
    const swatch=doc.createElementNS(svgNS,'svg'),dot=doc.createElementNS(svgNS,'circle');
    swatch.setAttribute('class','brain-overview-swatch');swatch.setAttribute('viewBox','0 0 16 16');
    swatch.setAttribute('aria-hidden','true');swatch.setAttribute('focusable','false');
    dot.setAttribute('cx','8');dot.setAttribute('cy','8');dot.setAttribute('r','6');
    dot.setAttribute('fill',zoneColors.get(key));swatch.append(dot);
    return swatch;
  };
  const crumb=(level,label,action,key=null)=>{
    const b=button(crumbs,label,action);if(level)b.setAttribute('aria-current','location');
    const swatch=key&&zoneSwatch(key);if(swatch)b.prepend(swatch);
  };
  const quickHistory=elem('aside','brain-quick-history');
  quickHistory.setAttribute('role','tooltip');
  quickHistory.id='ps-brain-quick-history';quickHistory.hidden=true;
  let quickOwner=null,quickTimer,quickBusy=false,quickPinned=false,quickFocus=false,quickWaiting=null;
  const closePinned=elem('button','brain-quick-history-close','Verlauf schließen');closePinned.type='button';closePinned.hidden=true;
  const dismissQuick=(restore=false)=>{
    if(!quickOwner)return;
    const owner=quickOwner;
    const inside=restore||quickHistory.contains(scope.activeElement);
    // Focus an existing pin while still pinned, so its focus listener cannot
    // start a fresh read as the chart is dismissed.
    if(inside&&owner.isConnected&&!owner.hidden)owner.focus({preventScroll:true});
    closeQuick();
    if(inside&&(!owner.isConnected||owner.hidden))focusMapOrList(true);
  };
  closePinned.onclick=()=>dismissQuick(true);
  function refreshQuickMode(item){
    quickHistory.toggleAttribute('data-pinned',quickPinned);
    closePinned.hidden=!quickPinned;
    quickHistory.setAttribute('role',quickPinned?'region':'tooltip');
    if(quickPinned){
      quickHistory.setAttribute('aria-label','Verlauf: '+item.name);
      quickOwner?.setAttribute('aria-controls',quickHistory.id);
      quickOwner?.removeAttribute('aria-describedby');
    }else{
      quickHistory.removeAttribute('aria-label');
      quickOwner?.removeAttribute('aria-controls');
      if(!quickHistory.hidden)quickOwner?.setAttribute('aria-describedby',quickHistory.id);
    }
    const awaiting=quickHistory.querySelector('.brain-quick-history-waiting,[data-ps-history-status]');
    if(quickPinned)awaiting?.setAttribute('role','status');
    else awaiting?.removeAttribute('role');
    const label=quickHistory.querySelector('[data-ps-quick-period]');
    if(label){
      label.hidden=!quickPinned;
      if(quickPinned&&quickFocus){quickFocus=false;label.querySelector('select')?.focus({preventScroll:true});}
    }
  }
  function closeQuick(){
    clearTimeout(quickTimer);
    quickOwner?.removeAttribute('aria-describedby');quickOwner?.removeAttribute('aria-controls');
    quickOwner=null;quickWaiting=null;quickPinned=quickFocus=false;quickHistory.hidden=true;quickHistory.replaceChildren();
    refreshQuickMode();
  }
  async function loadQuickHistory(item,owner,reading){
    if(!reading.isConnected||quickOwner!==owner||!zone)return;
    if(quickBusy){
      quickWaiting={item,owner,reading};
      const status=elem('p','brain-quick-history-waiting','Verlauf wird geladen …');
      reading.replaceChildren(status);
      if(quickPinned)status.setAttribute('role','status');
      return;
    }
    quickBusy=true;reading.replaceChildren();
    try{
      const pending=onSensorDetail(zone.key,item,reading,{quick:true});
      refreshQuickMode(item);
      await pending;
    }catch{if(reading.isConnected)reading.textContent='Verlauf nicht verfügbar.';}
    finally{
      quickBusy=false;
      const next=quickWaiting;quickWaiting=null;
      if(next)void loadQuickHistory(next.item,next.owner,next.reading);
    }
  }
  function previewSensor(item,owner,pin=false,moveFocus=false){
    if(quickOwner===owner){
      if(pin){quickPinned=true;quickFocus=moveFocus;refreshQuickMode(item);}
      return;
    }
    closeQuick();quickOwner=owner;quickPinned=pin;quickFocus=moveFocus;
    quickTimer=setTimeout(async()=>{
      if(!owner.isConnected||quickOwner!==owner||!zone)return;
      const reading=elem('div','');
      const header=elem('div','brain-quick-history-heading');
      header.append(elem('strong','',item.name),closePinned);
      quickHistory.replaceChildren(header,reading);
      quickHistory.hidden=false;refreshQuickMode(item);
      void loadQuickHistory(item,owner,reading);
    },pin?0:450);
  }
  view.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&quickOwner){
      dismissQuick();event.stopPropagation();
    }
  });
  view.addEventListener('pointerdown',event=>{
    if(quickOwner&&!quickOwner.contains(event.target)&&!(quickPinned&&quickHistory.contains(event.target)))closeQuick();
  },true);
  const showConditionPanel=({showTargets=false}={})=>{
    const panel=controls.querySelector('.brain-condition-map');
    if(!panel)return;
    const targets=panel.querySelector('.brain-configured-targets');
    if(showTargets&&targets)targets.open=true;
    panel.focus({preventScroll:true});
    panel.scrollIntoView({block:'nearest'});
  };
  const marker=(node,index)=>{
    const m=button(regions,node.label,node.original?()=>onOriginalEntity(node.key,m):node.open||(()=>{}));m.className='brain-region';
    m.title=node.label;m.dataset.brainKey=node.key;m.dataset.brainMarker=String(index+1);
    if(node.kind)m.dataset.nodeType=node.kind;
    if(node.zoom)m.brainZoom=node.zoom;
    if(node.kind==='input')m.dataset.nodeGlyph='sensor';
    else if(node.kind==='rule'||node.kind==='branch')m.dataset.nodeGlyph='rule';
    else if(node.kind==='output'&&/^timer\.[a-z0-9_]+$/.test(node.key))m.dataset.nodeGlyph='timer';
    else if(node.kind==='output'&&/^switch\.[a-z0-9_]+$/.test(node.key))m.dataset.nodeGlyph='switch';
    if(node.configuredGuard){
      m.dataset.conditionMarker='configured';
      const badge=elem('span','brain-condition-marker','◇');badge.setAttribute('aria-hidden','true');
      m.append(badge);
    }
    if(node.quick){
      // The sensor pin is the quick-history action; the list keeps Originalentität separate.
      m.setAttribute('aria-label',node.label+': Verlauf anzeigen');
      m.onclick=event=>{if(quickOwner===m&&quickPinned)closeQuick();else previewSensor(node.quick,m,true,event.detail===0);};
      m.addEventListener('focus',()=>previewSensor(node.quick,m));
      m.addEventListener('blur',()=>{if(quickOwner===m&&!quickPinned)closeQuick();});
      m.addEventListener('pointerenter',event=>{
        if(event.pointerType==='mouse'&&!quickPinned)previewSensor(node.quick,m);
      });
      m.addEventListener('pointerleave',event=>{
        if(event.pointerType==='mouse'&&quickOwner===m&&!quickPinned&&scope.activeElement!==m)closeQuick();
      });
    }
    if(!node.open&&!node.original){m.tabIndex=-1;m.setAttribute('aria-hidden','true');m.style.pointerEvents='none';}
    return m;
  };
  const source=(row,rule)=>({key:row.entity||rule.entity+':'+row.kind,kind:'input',
    label:row.entity?memberName(row.entity):virtual[row.kind]||'Anderer Auslöser'});
  const destination=(rule,entity)=>clean.find(row=>row.key!==zone?.key&&row.key===rule.target_zones?.[entity]);
  const outputNode=(rule,entity,verifiedTarget=false)=>{
    const targetZone=destination(rule,entity);
    const label=memberName(entity)+(targetZone?' · '+targetZone.label:'')+(verifiedTarget?' · Ziel aus Regelspur':'');
    return {key:entity,kind:'output',verifiedTarget,label,
      ...(targetZone?{open:()=>onDrill(targetZone.key)}:{})};
  };
  const graph=(batch,detail,extraInputs,extraLights,deviceNodes=[],focusEntities=null)=>{
    const nodes=new Map(),edges=[],traceTargets=[],timerKeys=new Set();
    const put=node=>{if(!nodes.has(node.key)||node.verifiedTarget)nodes.set(node.key,node);return node.key;};
    const run=detail&&receipt?.anchor===zone?.key&&receipt.run?.rule===selected?.entity?receipt.run:null;
    for(const sensor of extraInputs)put({key:sensor.entity,kind:'input',label:sensor.name});
    for(const rule of batch){
      for(const timer of rule.timer_targets??[])timerKeys.add(timer);
      const configuredGuard=detail&&Array.isArray(rule.conditions)&&rule.conditions.some(group=>
        Array.isArray(group?.items)&&group.items.some(row=>row?.kind&&row.kind!=='disabled'));
      put({key:rule.entity,kind:'rule',configuredGuard,label:rule.name+(configuredGuard?' · Konfigurierte Bedingungen anzeigen':''),
        open:detail?(configuredGuard?showConditionPanel:null):()=>showRule(rule)});
      const sources=(rule.sources??[]).slice();
      if(run?.input)sources.sort((a,b)=>Number(b.entity===run.input)-Number(a.entity===run.input));
      for(const row of sources)edges.push([put(source(row,rule)),rule.entity]);
      if(detail&&rule.steps?.length){
        const stepOffset=stepPage*stepPageSize;
        for(const [index,step] of rule.steps.slice(stepOffset,stepOffset+stepPageSize).entries()){
          const key='branch:'+step.path;
          put({key,kind:'branch',label:'Regelschritt '+(stepOffset+index+1)});
          edges.push([rule.entity,key]);
          const configured=step.targets;
          const confirmed=receipt?.anchor===zone?.key&&receipt.run?.rule===rule.entity&&receipt.run.action_path===step.path?
            receipt.run.resolved_targets??[]:[];
          for(const entity of [...new Set([...confirmed,...configured])]){
            const verifiedTarget=confirmed.includes(entity);
            const output=put(outputNode(rule,entity,verifiedTarget));
            edges.push([key,output]);
            if(confirmed.includes(entity))traceTargets.push([key,output]);
          }
        }
      }else for(const entity of (rule.targets||[]))edges.push([rule.entity,put(outputNode(rule,entity))]);
    }
    const assignedKeys=new Set(extraLights.map(item=>item.entity));
    for(const light of extraLights)put({key:light.entity,kind:'output',label:light.name});
    for(const node of deviceNodes)put(node);
    const incident=focusEntities?edges.filter(([from,to])=>focusEntities.has(from)||focusEntities.has(to)):edges;
    const focusKeys=focusEntities?new Set([...focusEntities,...incident.flat()]):null;
    const limited=[],omitted={};
    for(const kind of ['input','rule','branch','output','device']){
      const members=[...nodes.values()].filter(node=>node.kind===kind&&(!focusKeys||focusKeys.has(node.key)));
      if(kind==='output')members.sort((a,b)=>Number(!!b.verifiedTarget)-Number(!!a.verifiedTarget)||Number(timerKeys.has(b.key))-Number(timerKeys.has(a.key))||Number(assignedKeys.has(b.key))-Number(assignedKeys.has(a.key)));
      omitted[kind]=Math.max(0,members.length-8);
      limited.push(...members.slice(0,8));
    }
    const shown=new Set(limited.map(node=>node.key));
    const visibleEdge=([a,b])=>shown.has(a)&&shown.has(b);
    return {nodes:limited,links:incident.filter(visibleEdge),traceTargets:traceTargets.filter(visibleEdge),timerKeys,omitted};
  };
  function resetActivePaths(){
    clearTimeout(activePathsTimeout);
    activePaths=[];activePathsLease=0;activePathStatus='unavailable';
    activeNumbers.clear();activeListSignature='';activeLane.hidden=true;clearActiveCue();stage.removeAttribute('data-active-light-paths');activeList.replaceChildren();
  }
  // These local markers only invalidate an accepted server proof; they never
  // establish any relationship, and are not written or exposed by the UI.
  const snapshotMarker=state=>[
    typeof state?.context?.id==='string'&&state.context.id||null,
    typeof state?.last_updated==='string'&&state.last_updated||null,
  ];
  const sameMarker=(captured,state)=>{
    const current=snapshotMarker(state);
    return captured.every((value,index)=>value===null||current[index]===value);
  };
  const clearOnHidden=()=>{if(doc.hidden){resetActivePaths();highlight();}updateCountdowns();};
  doc.addEventListener('visibilitychange',clearOnHidden);
  function refreshActivePaths(){
    clearTimeout(activePathsTimeout);
    const now=Date.now();
    activePaths=activePaths.filter(path=>{
      const output=latestStates?.[path.output],timer=latestStates?.[path.timer];
      return path.expires>now&&activePathsLease>now&&timerActive(path.timer)&&
        Date.parse(timer.attributes?.finishes_at)===path.expires&&output?.state==='on'&&
        sameMarker(path.timerMarker,timer)&&sameMarker(path.outputMarker,output)&&
        !output.attributes?.restored&&!output.attributes?.assumed_state;
    });
    if(activePathStatus==='snapshot'&&(!activePaths.length||now>=activePathsLease)||
       activePathStatus==='empty'&&now>=activePathsLease)activePathStatus='unavailable';
    activeLane.hidden=!observePaths||!zone||!!selectedSensor||doc.hidden;
    const showCue=!activeLane.hidden&&!!activePaths.length;
    stage.toggleAttribute('data-active-light-paths',showCue);
    if(showCue){
      const label=activePaths.length===1?'1 belegter, laufender Pfad · Zur Pfadliste':
        activePaths.length+' belegte, laufende Pfade · Zur Pfadliste';
      if(activeCue.textContent!==label)activeCue.textContent=label;
      activeCue.hidden=false;
    }else if(!activeCue.hidden)clearActiveCue();
    const message={loading:'Aktueller Stand wird geprüft …',empty:'Derzeit kein laufender Pfad belegt.',
      unavailable:'Kein aktueller Live-Stand verfügbar.',snapshot:''}[activePathStatus];
    if(activeMessage.textContent!==message)activeMessage.textContent=message;
    activeMessage.hidden=!message;
    const visibleRules=new Map(Array.from(regions.querySelectorAll('[data-node-type="rule"]'),
      node=>[node.dataset.brainKey,node]));
    const mapped=new Map();
    const pathKey=path=>JSON.stringify([path.input,path.rule,path.timer,path.output]);
    const currentKeys=new Set(activePaths.map(pathKey));
    for(const key of activeNumbers.keys())if(!currentKeys.has(key))activeNumbers.delete(key);
    const usedNumbers=new Set(activeNumbers.values());
    const timerGroup=path=>JSON.stringify([path.rule,path.timer]);
    const timerOutputs=new Map();
    for(const path of activePaths){
      const group=timerGroup(path);
      if(!timerOutputs.has(group))timerOutputs.set(group,new Set());
      timerOutputs.get(group).add(path.output);
    }

    const rows=activePaths.map(path=>{
      const key=pathKey(path);
      let number=activeNumbers.get(key);
      if(!number){
        number=1;while(usedNumbers.has(number))number++;
        activeNumbers.set(key,number);usedNumbers.add(number);
      }
      const rule=rules.find(row=>row.entity===path.rule);
      const inMap=visibleRules.has(path.rule)&&!!links?.some(([a,b])=>
        a===path.input&&b===path.rule||a===path.rule&&(b===path.timer||b===path.output));
      if(inMap){
        if(!mapped.has(path.rule))mapped.set(path.rule,[]);
        mapped.get(path.rule).push(number);
      }
      return {key,number,inMap,ruleId:path.rule,timer:path.timer,names:[memberName(path.input),rule?.name??memberName(path.rule),
        memberName(path.timer),memberName(path.output)],expires:path.expires,waiting:path.waiting,sharedTimer:timerOutputs.get(timerGroup(path)).size>1,stepNumber:path.stepNumber,
        output:path.output,outputStep:path.outputStep,
        outputLabel:path.output.startsWith('switch.')?'Schalter':'Licht'};
    }).sort((a,b)=>a.number-b.number);
    for(const [key,node] of visibleRules){
      const ids=mapped.get(key);
      const old=node.querySelector('.brain-live-path-number');
      if(!ids){old?.remove();continue;}
      const text=ids.length<=2?ids.sort((a,b)=>a-b).join('/'):(ids.length+' Pfade');
      if(old){if(old.textContent!==text)old.textContent=text;continue;}
      const badge=elem('span','brain-live-path-number',text);
      badge.setAttribute('aria-hidden','true');node.append(badge);
    }
    const signature=JSON.stringify(rows);
    if(signature!==activeListSignature){
      activeListSignature=signature;
      const focusedPath=activeList.contains(scope.activeElement)?scope.activeElement.dataset.pathJump:null;
      const jumpButtons=new Map();
      activeList.replaceChildren(...rows.map(({key,number,inMap,ruleId,timer,names,expires,outputLabel,waiting,sharedTimer,stepNumber,output,outputStep})=>{
        const item=elem('li','brain-active-path-row'), roles=elem('dl','brain-active-path-roles');
        const rule=rules.find(row=>row.entity===ruleId);
        for(const [roleIndex,label] of ['Auslöser','Regel',sharedTimer?'Gemeinsamer Nachlauf':'Nachlauf',outputLabel].entries()){
          const pair=elem('div',''),value=elem('dd','');
          if(roleIndex===1&&rule){
            const jump=elem('button','brain-path-rule-jump',names[roleIndex]);
            jump.type='button';jump.dataset.pathJump='rule:'+key;
            jump.setAttribute('aria-label','Regel öffnen: '+names[roleIndex]);
            jump.onclick=()=>{
              if(!jump.isConnected||!activePaths.some(path=>pathKey(path)===key))return;
              const current=rules.find(row=>row.entity===ruleId);
              if(!current)return;
              const linked=(current.steps??[]).filter(step=>step.targets.includes(timer));
              if(linked.length===1)showRule(current,timer,linked[0].path);
              else showRule(current);
            };
            jumpButtons.set(jump.dataset.pathJump,jump);value.append(jump);
          }else{
            value.textContent=names[roleIndex];
            if(roleIndex===3&&stepNumber!==null){
              const step=(rule?.steps??[]).find(row=>row.path===outputStep&&row.targets.includes(output));
              if(step){
                const jump=elem('button','brain-active-path-output-jump','Schritt '+stepNumber);
                jump.type='button';jump.dataset.pathJump='output:'+key;
                jump.setAttribute('aria-label','Zu Schritt '+stepNumber+': '+names[roleIndex]);
                jump.onclick=()=>{
                  if(!jump.isConnected||!activePaths.some(path=>pathKey(path)===key&&path.outputStep===outputStep))return;
                  const current=rules.find(row=>row.entity===ruleId);
                  if(!(current?.steps??[]).some(row=>row.path===outputStep&&row.targets.includes(output)))return;
                  showRule(current,output,outputStep);
                  const marker=[...list.querySelectorAll('[data-brain-list-step]')]
                    .find(row=>row.dataset.brainListStep==='branch:'+outputStep);
                  if(marker){
                    index.open=true;marker.tabIndex=-1;marker.focus({preventScroll:true});
                    marker.scrollIntoView({block:'nearest'});
                  }
                };
                jumpButtons.set(jump.dataset.pathJump,jump);value.append(' ',jump);
                if(/^action\/0\/(?:then|choose\/[0-7]\/sequence)\/[0-4]$/.test(step.path))
                  value.append(' ',elem('span','brain-active-path-branch-cue','im Regelzweig'));

              }else value.append(' ',elem('small','brain-active-path-output-step','Schritt '+stepNumber));
            }
          }
          pair.append(elem('dt',roleIndex===2&&sharedTimer?'brain-active-path-shared-timer':'',label),value);
          roles.append(pair);
        }
        const moment=new Date(expires), end=elem('time','',moment.toLocaleTimeString('de-DE'));
        end.dateTime=moment.toISOString();
        const validity=elem('p','brain-active-path-expiry');
        if(waiting)validity.append(elem('span','brain-active-path-waiting','Regel wartet'),' · ');
        validity.append(waiting?'Nachlauf bis ':'Aktiv bis ',end);
        const summary=elem('p','brain-active-path-identity');
        summary.append(elem('strong','','Pfad '+number));
        if(!inMap)summary.append(' · Nicht im Kartenausschnitt');
        item.append(summary,roles,validity);
        return item;
      }));
      if(focusedPath){
        const replacement=jumpButtons.get(focusedPath);
        if(replacement)replacement.focus({preventScroll:true});
        else focusMapOrList(true);
      }
    }
    if(activePathStatus==='snapshot'||activePathStatus==='empty'){
      const expires=Math.min(activePathsLease,...activePaths.map(path=>path.expires));
      activePathsTimeout=setTimeout(()=>highlight(),Math.max(1,expires-Date.now()));
    }
  }
  let focusedStep=null;
  const stepFocusButtons=new Map();
  const highlight=()=>{
    refreshActivePaths();
    const run=receipt&&receipt.anchor===zone?.key?receipt.run:null;
    const recent=recentReceipts&&recentReceipts.anchor===zone?.key?recentReceipts.runs:null;
    const entries=[];
    for(const observed of recent??(run?[run]:[])){
      const matchedRule=rules.find(rule=>rule.entity===observed.rule);
      const stepIndex=matchedRule?(matchedRule.steps??[]).findIndex(step=>step.path===observed.action_path):-1;
      const timestamp=Date.parse(observed.started);
      if(stepIndex<0||!Number.isFinite(timestamp))continue;
      const names=[memberName(observed.input),matchedRule.name,'Regelschritt '+(stepIndex+1)];
      if(observed.resolved_targets?.length)
        names.push('Ziel aus Regelspur: '+observed.resolved_targets.map(memberName).join(', '));
      const isFresh=!!receipt?.live&&['started','input','rule','action_path'].every(key=>observed[key]===run?.[key]);
      entries.push((isFresh?'Neu bestätigt · ':'')+new Date(timestamp).toLocaleTimeString('de-DE')+' · '+names.join(' → '));
    }
    verifiedLane.hidden=!entries.length;
    const oldEntries=Array.from(verifiedPath.children,item=>item.textContent);
    if(JSON.stringify(oldEntries)!==JSON.stringify(entries))
      verifiedPath.replaceChildren(...entries.map(text=>elem('li','',text)));
    ruleReceiptNote.hidden=true;
    if(!links)return;
    const pairs=[];
    if(run){
      if(links.some(([a,b])=>a===run.input&&b===run.rule))pairs.push([run.input,run.rule]);
      const step='branch:'+run.action_path;
      if(links.some(([a,b])=>a===run.rule&&b===step))pairs.push([run.rule,step]);
    }
    if(!embedded&&!mapFailed&&!selectedSensor&&selected&&run?.rule===selected.entity&&pairs.length){
      const label=receipt.live?'Neu bestätigt':'Historische Regelspur';
      const text=label+' · Kein Nachweis für den aktuellen Gerätezustand.';
      if(ruleReceiptNote.textContent!==text)ruleReceiptNote.textContent=text;
      ruleReceiptNote.hidden=false;
    }
    for(const [key,note] of stepProofLabels){
      const label=run?.rule===selected?.entity&&key==='branch:'+run?.action_path?
        (receipt?.live?'Neu bestätigt':'Früher bestätigt'):'';
      if(note.textContent!==label)note.textContent=label;
      note.hidden=!label;
    }
    const activeTimers=links.filter(([,key])=>timerKeys.has(key)&&timerActive(key));
    activeTimerKey=JSON.stringify(activeTimers);
    const currentPairs=new Set(activePaths.flatMap(path=>[
      [path.input,path.rule],[path.rule,path.timer],[path.rule,path.output],
    ]).map(pair=>JSON.stringify(pair)));
    const running=links.filter(pair=>currentPairs.has(JSON.stringify(pair)));
    const focused=links.filter(([from,to])=>focusedStep&&(from===focusedStep||to===focusedStep));
    scene?.setSemanticGraph(links,{pairs,resolved:traceTargets,activeTimers,running,focused,live:receipt?.live});
  };
  function failMap(focused=null){
    if(mapFailed)return;
    mapFailed=true;
    scene?.destroy();scene=null;
    view.hidden=false;
    stage.hidden=camera.hidden=legend.hidden=true;
    mapNotice.hidden=false;
    mapNotice.textContent='3D-Karte nicht verfügbar. Zonen, Sensoren und Regeln bleiben als Liste nutzbar.';
    if(!selectedSensor){
      index.open=true;
      if(!zone)instructions.textContent='Wähle eine Zone in der Namensliste.';
      if(focused&&(stage.contains(focused)||camera.contains(focused)))indexTitle.focus();
    }
  }
  function focusMapOrList(moveFocus){
    if(!moveFocus)return;
    if(!stage.hidden)stage.focus({preventScroll:true});
    else if(mapFailed&&!index.hidden)indexTitle.focus();
  }
  const deviceReadings=new Map(),mediaRows=new Map(),deviceReturns=new Map();
  const numericPins=new Map();
  const deepMedia=new Map();
  const deepCameras=new Map();
  function clearCameras(){
    for(const entry of deepCameras.values())entry.view?.destroy();
    deepCameras.clear();
  }
  function showDeepCamera(parent,key){
    if(!cameraAdapter)return;
    const slot=elem('div','brain-deep-camera');parent.append(slot);
    const anchor=zone.key,device=selectedDevice;
    const entry={view:null};deepCameras.set(key,entry);
    const valid=()=>slot.isConnected&&zone?.key===anchor&&selectedDevice===device&&deepCameras.get(key)===entry;
    void Promise.all([import('./zone-camera-detail-v1.js'),cameraAdapter.access(anchor,key)]).then(([module,access])=>{
      if(!valid())return;
      if(access?.anchor!==anchor||access.entity!==key||access.authorized!==true)throw Error('camera scope');
      entry.view=module.mountZoneCameraDetail(slot,{anchor,entity:key,name:memberName?.(key),
        loadSnapshot:request=>valid()?cameraAdapter.snapshot(request):null,
        loadStream:request=>valid()?cameraAdapter.stream(request):null});
      return entry.view.show({depth:'camera-detail',authorized:true,revision:access.revision,canStream:access.canStream});
    }).catch(()=>{if(valid())slot.append(elem('p','','Kameradetail derzeit nicht verfügbar.'));});
  }

  function clearDeepMedia(){
    for(const entry of deepMedia.values())entry.view?.destroy();
    deepMedia.clear();
  }
  function showDeepMedia(parent,key){
    const child=elem('div','brain-deep-media');parent.append(child);
    const anchor=zone.key,device=selectedDevice;
    const entry={view:null,prior:null};deepMedia.set(key,entry);
    const valid=()=>child.isConnected&&zone?.key===anchor&&selectedDevice===device&&deepMedia.get(key)===entry;
    const update=()=>{
      if(!entry.view||!valid())return;
      const row=latestStates?.[key];
      if(row&&row===entry.prior)return;
      entry.prior=row;
      const cap=Object.hasOwn(mediaCapabilities,key)?mediaCapabilities[key]:{};
      entry.view.update({anchor,entity:key,readable:!!row,name:memberName?.(key),
        state:row,revision:row?.last_updated,capabilities:{play:cap?.play===true,pause:cap?.pause===true,volume:cap?.volume===true,remote:cap?.remote}});
    };
    entry.update=update;
    void import('./zone-media-detail-v1.js').then(module=>{
      if(!valid())return;
      entry.view=module.mountZoneMediaDetail(child,{anchor,entity:key,
        onAction:onMediaAction?request=>valid()?onMediaAction(request):null:undefined});
      update();
    }).catch(()=>{if(valid())child.append(elem('p','','Mediendetail derzeit nicht verfügbar.'));});
  }

  function reset(){
    delete regions.dataset.zoneHulls;
    stage.querySelector('.brain-zone-focus')?.remove();
    if(scene)scene.regionFocus=null;
    closeQuick();
    scene?.setManualEdges([]);
    timerFeedback.textContent='';densityNote.hidden=verifiedLane.hidden=true;
    clearPulses();overviewRows.clear();stepProofLabels.clear();lightRows.clear();deviceStateRows.clear();deviceReadings.clear();mediaRows.clear();deviceReturns.clear();numericPins.clear();clearDeepMedia();clearCameras();zoneSearch.hidden=true;
    regions.replaceChildren();list.replaceChildren();crumbs.replaceChildren();controls.replaceChildren();mapActions.replaceChildren();detail.replaceChildren();
    tagDisplays.length=0;tagToggle.hidden=true;
    view.dataset.brainLevel=selectedSensor?'sensor':selected?'rule':selectedDevice?'device':zone?'zone':'overview';
    stage.hidden=camera.hidden=legend.hidden=mapFailed||!!selectedSensor;
    refreshTimerSummary();
    detail.hidden=!selectedSensor;
    if(selectedSensor)clearActiveCue();
    index.hidden=!!selectedSensor;if(mapFailed&&!selectedSensor)index.open=true;
  }
  function showOverview(focus=false){
    ruleListReturn=null;
    if(scene)scene.zoomTransfer=null;
    if(focus)onOverview?.();
    resetActivePaths();
    rawEntityLabels=null;
    zone=null;rules=[];sensors=[];lights=[];lightPage=0;selected=null;selectedSensor=null;selectedDevice=null;scopedPlayers=[];scopedCameras=[];scopedConcrete.clear();manual=null;links=null;currentNodes=[];reset();
    title.textContent='Karte aller Habituszonen';
    scene?.setSemanticGraph(null);
    crumb(true,'Gesamtübersicht',()=>{});
    indexTitle.textContent='Zonen nach Namen';
    index.open=true;list.dataset.scope='overview';
    instructions.textContent=mapFailed?'Wähle eine Zone in der Namensliste.':'Symbolische Zonenregionen, kein Grundriss. Ziehen dreht die Karte. Für den Zoom mit Maus oder Trackpad zuerst eine freie Stelle der Karte anklicken. Zum Öffnen eine Zone auswählen oder am fokussierten Punkt mit dem Trackpad weiter aufziehen.';
    regions.dataset.zoneHulls='symbolic';
    const focusName=elem('p','brain-zone-focus','Eine Zone fokussieren, um ihren Namen zu sehen.');
    focusName.setAttribute('aria-live','polite');stage.append(focusName);
    const focusRegion=(row=null)=>{
      focusName.textContent=row?.label??'Eine Zone fokussieren, um ihren Namen zu sehen.';
      scene?.highlightRegion(row?.key??null);
    };
    let focusedZone=null;
    const linkRegionFocus=(control,row)=>{
      control.addEventListener('focus',()=>{focusedZone=row;focusRegion(row);});
      control.addEventListener('blur',()=>{focusedZone=null;focusRegion();});
    };
    for(const [index,row] of clean.entries()){
      const drill=()=>onDrill(row.key);
      const pin=marker({...row,open:drill},index);
      linkRegionFocus(pin,row);
      pin.addEventListener('pointerenter',event=>{if(event.pointerType==='mouse')focusRegion(row);});
      pin.addEventListener('pointerleave',()=>focusRegion(focusedZone));
      const li=elem('li','brain-overview-zone'), label=elem('span','brain-overview-name');
      label.append(zoneSwatch(row.key),doc.createTextNode((index+1)+' · '+row.label));
      const occupancy=elem('span','brain-overview-presence'),actions=elem('div','brain-overview-actions');
      const zoom=button(actions,'Im Brain öffnen',drill),operate=button(actions,'Bedienen',()=>onSelect(row.key));
      zoom.setAttribute('aria-label','In '+row.label+' zoomen');
      operate.setAttribute('aria-label',row.label+' bedienen');
      for(const control of [zoom,operate])linkRegionFocus(control,row);
      li.append(label,occupancy,actions);list.append(li);
      overviewRows.set(row.key,{pin,occupancy,label:row.label,number:index+1,row:li,searchName:searchKey(row.label)});
    }
    zoneSearch.hidden=overviewRows.size<5;filterOverview();
    setCameraScope('overview',true);refreshOverviewPresence();
    focusMapOrList(focus);
  }
  let scopedDevices=[],scopedPlayers=[],scopedCameras=[],scopedConcrete=new Set();
  let rawEntityLabels=null;
  let afterrunParameters=[],legacyParameters=[];
  let mediaCapabilities={};
  let manual=null;
  const manualStatus=elem('p','brain-timer-note');
  manualStatus.hidden=true;
  let selectedDevice=null,deviceOpenedFromList=false;
  function showZone(anchor, inventory, assigned=[], focus=true, preservePage=false, members=null, deviceScope=null){
    if(ruleListReturn?.anchor!==anchor)ruleListReturn=null;
    if(deviceScope!==null||zone?.key!==anchor){
      rawEntityLabels=deviceScope?.entity_labels??null;
      mediaCapabilities=deviceScope?.media_capabilities??{};
      scopedCameras=(Array.isArray(deviceScope?.cameras)?deviceScope.cameras:[])
        .filter(id=>typeof id==='string'&&/^camera\.[a-z0-9_]+$/.test(id)).slice(0,16);
      afterrunParameters=(Array.isArray(deviceScope?.parameters)?deviceScope.parameters:[]).filter(row=>
        row?.kind==='afterrun_minutes'&&/^input_number\.[a-z0-9_]+$/.test(row.entity)&&
        /^automation\.[a-z0-9_]+$/.test(row.rule)&&Array.isArray(row.step_paths)&&
        Number.isSafeInteger(row.minutes)).slice(0,32);
      legacyParameters=(Array.isArray(deviceScope?.parameters)?deviceScope.parameters:[]).filter(row=>
        row&&/^input_number\.[a-z0-9_]{1,128}$/.test(row.entity)&&
        /^automation\.[a-z0-9_]{1,128}$/.test(row.rule)).slice(0,32);
      scopedPlayers=[...new Set((Array.isArray(deviceScope?.players)?deviceScope.players:[])
        .filter(id=>typeof id==='string'&&/^media_player\.[a-z0-9_]+$/.test(id)))].slice(0,16);
      scopedDevices=(Array.isArray(deviceScope?.devices)?deviceScope.devices:[]).slice(0,128)
        .filter(row=>typeof row?.name==='string'&&typeof row.id==='string'&&Array.isArray(row.entities))
        .map(row=>({...row,entities:[...new Set(row.entities.filter(id=>typeof id==='string'&&/^[a-z0-9_]+\.[a-z0-9_]+$/.test(id)))].slice(0,128)}))
        .filter(row=>row.entities.length);
      const grouped=new Set(scopedDevices.flatMap(row=>row.entities));
      for(const key of scopedCameras)if(!grouped.has(key))
        scopedDevices.push({id:key,name:memberName?.(key)||key,entities:[key]});
    }
    if(zone?.key!==anchor)resetActivePaths();
    if(members!==null||zone?.key!==anchor){
      lights=[...new Map((Array.isArray(members)?members:[])
        .filter(row=>/^(?:light|switch)\.[a-z0-9_]+$/.test(row?.entity)&&typeof row.name==='string')
        .sort((a,b)=>Number(b.entity.startsWith('light.'))-Number(a.entity.startsWith('light.')))
        .slice(0,128).map(row=>[row.entity,row])).values()];
      if(!embedded&&deviceScope?.legacyMemberCards===true){
        // Old workspace has authorized entity members but no device registry
        // grouping. Expose one selectable entity card; authority remains in inspect.
        const memberCounts=new Map();
        for(const row of Array.isArray(members)?members:[])
          memberCounts.set(row?.entity,(memberCounts.get(row?.entity)??0)+1);
        scopedDevices=lights.filter(row=>memberCounts.get(row.entity)===1)
          .map(({entity,name})=>({id:entity,name,entities:[entity]}));
      }
    }
    zone=clean.find(row=>row.key===anchor);if(!zone)return;
    const preferred=new Set(['°C','°F','%','lx','lux']);
    sensors=(Array.isArray(assigned)?assigned:[]).filter(row=>/^(sensor|binary_sensor)\.[a-z0-9_]+$/.test(row.entity))
      .sort((a,b)=>Number(preferred.has(b.unit))-Number(preferred.has(a.unit))||a.name.localeCompare(b.name,'de'));
    if(members!==null||deviceScope!==null||!preservePage){
      scopedConcrete=new Set([...scopedPlayers,...scopedDevices.flatMap(row=>row.entities),...lights.map(row=>row.entity),
        ...(Array.isArray(members)?members.map(row=>row?.entity):[]),...sensors.map(row=>row.entity)]
        .filter(id=>typeof id==='string'&&/^[a-z0-9_]+\.[a-z0-9_]+$/.test(id)));
    }
    if(deviceScope!==null||!preservePage){
      const mapping=deviceScope?.manual_lighting;
      manual=typeof mapping?.helper==='string'&&/^input_boolean\.[a-z0-9_]+$/.test(mapping.helper)&&
        Array.isArray(mapping.targets)?{helper:mapping.helper,targets:new Set(mapping.targets.slice(0,128)
          .filter(id=>typeof id==='string'&&/^light\.[a-z0-9_]+$/.test(id)&&scopedConcrete.has(id)))}:null;
    }
    rules=inventory;selected=null;selectedSensor=null;selectedDevice=null;if(!preservePage){page=0;sensorPage=0;lightPage=0;index.open=false;}drawLevel(focus);
  }
  const verifiedStep=(rule,value=receipt)=>value?.anchor===zone?.key&&value.run?.rule===rule?.entity?
    (rule.steps??[]).findIndex(step=>step.path===value.run.action_path):-1;
  function showRule(rule,timer=null,timerPath=null,returnStep=null){
    if(!zone||!rules.includes(rule))return;
    if(ruleListReturn?.anchor!==zone.key||ruleListReturn?.rule!==rule.entity||timer||returnStep)
      ruleListReturn=null;
    selected=rule;selectedSensor=null;selectedDevice=null;
    const index=returnStep?(rule.steps??[]).findIndex(step=>step.path===returnStep):
      timer?(rule.steps??[]).findIndex(step=>step.targets.includes(timer)&&(!timerPath||step.path===timerPath)):verifiedStep(rule);
    if(timer&&index<0)return;
    stepPage=Math.floor(Math.max(0,index)/stepPageSize);drawLevel(true);
  }
  function revealRuleList(key=null){
    const choices=[...list.querySelectorAll('button[data-brain-configured-rule]')];
    const target=key===null?choices[0]:choices.find(button=>button.dataset.brainConfiguredRule===key);
    if(!target)return false;
    index.open=true;target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});
    return true;
  }
  function returnToRuleZone(){
    if(!zone)return;
    const restore=ruleListReturn?.anchor===zone.key&&ruleListReturn?.rule===selected?.entity?ruleListReturn.rule:null;
    ruleListReturn=null;
    showZone(zone.key,rules,sensors,!restore,true);
    if(restore&&!revealRuleList(restore))focusMapOrList(true);
  }
  function originalButton(slot,entity,label,accessibleLabel=label){
    const camera=cameraOriginalNotice&&/^camera\.[a-z0-9_]{1,128}$/.test(entity);
    const target=button(slot,camera?'Kamera in Home Assistant öffnen':label,()=>onOriginalEntity(entity,target));
    if(camera){
      target.setAttribute('aria-label','Kamera in Home Assistant öffnen: '+(memberName?.(entity)||entity));
      target.setAttribute('aria-description','Die HA-Ansicht kann Livebild starten.');
      slot.append(elem('p','brain-camera-original-notice','Die HA-Ansicht kann Livebild starten.'));
    }else if(accessibleLabel!==label)target.setAttribute('aria-label',accessibleLabel);
    return target;
  }
  function showSensor(item){
    selectedSensor=item;activeLane.hidden=true;reset();currentNodes=[];links=null;
    title.textContent='Sensorverlauf';
    scene?.setSemanticGraph(null);
    if(!embedded)crumb(false,'Gesamtübersicht',()=>showOverview(true));
    crumb(false,zone.label,()=>showZone(zone.key,rules,sensors,true,true),zone.key);
    if(selected)crumb(false,selected.name,()=>showRule(selected));
    crumb(true,item.name,()=>{});
    instructions.textContent='Aktueller Wert und Aufzeichnungen aus Home Assistant.';
    const heading=elem('h3','brain-sensor-history-heading',item.name);heading.tabIndex=-1;detail.append(heading);heading.focus();
    if(onOriginalEntity){const original=button(detail,'In Home Assistant öffnen',()=>onOriginalEntity(item.entity,original));}
    onSensorDetail(zone.key,item,detail);
  }
  function mountPager(kind,label,total,size,current,actions,update){
    if(total<=size)return null;
    const pager=elem('nav','brain-pager'),caption=elem('div',''),buttons=elem('div','brain-pager-buttons');
    pager.dataset.pager=kind;pager.setAttribute('aria-label',label+' blättern');
    const pages=Math.ceil(total/size),offset=current*size;
    caption.append(elem('strong','',label),elem('span','',label+' '+(offset+1)+'–'+Math.min(offset+size,total)+' von '+total),
      elem('span','','Seite '+(current+1)+' von '+pages));
    const turn=(from,direction)=>{
      if(from.disabled||!from.isConnected)return;
      const focus=scope.activeElement===from;
      update(current+direction);drawLevel(false);
      if(focus){
        const replacement=controls.querySelector('[data-pager="'+kind+'"] [data-direction="'+direction+'"]:not([disabled])')
          ??controls.querySelector('[data-pager="'+kind+'"] button:not([disabled])');
        replacement?.focus({preventScroll:true});
      }
    };
    const previous=button(buttons,actions[0],()=>turn(previous,-1));
    previous.dataset.direction='-1';previous.disabled=current===0;
    const next=button(buttons,actions[1],()=>turn(next,1));
    next.dataset.direction='1';next.disabled=current+1>=pages;
    pager.append(caption,buttons);controls.append(pager);
    return pager;
  }
  function appendConfiguredConditions(rule){
    const groups=Array.isArray(rule.conditions)?rule.conditions.slice(0,16):[];
    const kinds={state:'Zustand',numeric_state:'Grenzwert',time:'Uhrzeit',sun:'Sonnenstand',
      zone:'Zone',device:'Gerätebedingung',template:'Vorlage',trigger:'Auslöser',
      and:'Alle müssen zutreffen (UND)',or:'Mindestens eine muss zutreffen (ODER)',
      not:'Negierte Bedingung (NICHT)',disabled:'Deaktiviert',other:'Sonstige Bedingung'};
    const states={on:'Ein',off:'Aus',home:'Zuhause',not_home:'Nicht zuhause',active:'Aktiv',idle:'Inaktiv',paused:'Pausiert'};
    const location=(value,includeSequence=false)=>{
      if(value==='global')return 'Vor der Ausführung';
      const root=typeof value==='string'&&value.match(/^action\/(\d{1,3})(?:\/(.*))?$/);
      if(!root)return 'Im Regelzweig';
      const labels=['Schritt '+(Number(root[1])+1)];
      const tail=(root[2]??'').split('/');
      for(let i=0;i<tail.length;i++){
        const token=tail[i],next=tail[i+1];
        const ordinal=/^\d{1,3}$/.test(next??'')?Number(next)+1:null;
        if(token==='choose'&&ordinal!==null)labels.push('Auswahl '+ordinal);
        else if(token==='if')labels.push('Wenn-Bedingung');
        else if(token==='then')labels.push('Dann');
        else if(token==='else')labels.push('Sonst');
        else if(token==='default')labels.push('Standardzweig');
        else if(token==='parallel')labels.push('Parallelzweig'+(ordinal===null?'':' '+ordinal));
        else if(token==='while')labels.push('Solange');
        else if(token==='until')labels.push('Bis');
        else if(includeSequence&&token==='sequence'&&ordinal!==null)labels.push('Teilaktion '+ordinal);
      }
      return labels.join(' · ');
    };
    const section=elem('section','brain-active-timers brain-condition-map');
    section.setAttribute('aria-label','Konfigurierte Bedingungen');
    section.tabIndex=-1;
    section.append(elem('h3','','Konfigurierte Bedingungen'),
      elem('p','brain-timer-note','Zeigt, was eingestellt ist. Kein Nachweis, welche Bedingungen beim letzten Lauf erfüllt waren.'));
    const triggerRows=elem('ul','brain-condition-list');
    for(const row of Array.isArray(rule.sources)?rule.sources.slice(0,64):[]){
      if(!row||!Object.hasOwn(virtual,row.kind))continue;
      const name=typeof row.entity==='string'&&/^(?:sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(row.entity)?
        memberName(row.entity):'';
      triggerRows.append(elem('li','',virtual[row.kind]+(name?' · '+name:'')));
    }
    section.append(elem('h4','','Konfigurierte Auslöser'),
      triggerRows.childElementCount?triggerRows:elem('p','brain-timer-note','Kein Auslöser in der Karte aufgelöst.'),
      elem('h4','','Prüfpunkte im Ablauf'));
    const items=(rows,depth=0)=>{
      const list=elem('ul','brain-condition-list');
      if(!Array.isArray(rows)||depth>6)return list;
      for(const row of rows.slice(0,32)){
        if(!row||!Object.hasOwn(kinds,row.kind))continue;
        const names=(Array.isArray(row.entities)?row.entities:[]).filter(entity=>typeof entity==='string')
          .slice(0,32).map(entity=>memberName(entity));
        const sensorUnit=row.entities?.length===1?sensors.find(item=>item.entity===row.entities[0])?.unit:null;
        const unit=['°C','°F','%','lx','lux'].includes(sensorUnit)?' '+sensorUnit:'';
        const value=raw=>typeof raw==='number'&&Number.isFinite(raw)?raw.toLocaleString('de-DE')+unit:
          typeof raw==='string'&&/^[a-z_]+\.[a-z0-9_]+$/.test(raw)?memberName(raw):'';
        const hints=[names.join(', '),Object.hasOwn(states,row.state)?states[row.state]:'',
          value(row.above)?'über '+value(row.above):'',value(row.below)?'unter '+value(row.below):''].filter(Boolean);
        const item=elem('li','');
        item.append(elem('span','',kinds[row.kind]+(hints.length?' · '+hints.join(' · '):'')));
        if(row.children?.length)item.append(items(row.children,depth+1));
        list.append(item);
      }
      return list;
    };
    let hasConditions=false;
    for(const group of groups){
      if(!group||typeof group.scope!=='string')continue;
      const scope=location(group.scope);
      const rows=items(group.items);
      if(rows.childElementCount){hasConditions=true;section.append(elem('strong','brain-condition-scope',scope),rows);}
    }
    if(!hasConditions)section.append(elem('p','brain-timer-note','Keine Bedingung in der Karte ausgewiesen.'));
    if(rule.conditions_incomplete)
      section.append(elem('p','brain-timer-note','Weitere oder komplexe Details sind in der Karte nicht aufgelöst.'));
    const stepRows=elem('ul','brain-condition-list');
    for(const step of Array.isArray(rule.steps)?rule.steps.slice(0,64):[]){
      if(!step||typeof step.path!=='string'||!/^action\/\d{1,3}(?:\/[a-z_0-9]+)*$/.test(step.path))continue;
      const targets=(Array.isArray(step.targets)?step.targets:[]).filter(id=>
        typeof id==='string'&&/^[a-z_]+\.[a-z0-9_]{1,128}$/.test(id)).slice(0,64);
      stepRows.append(elem('li','',location(step.path,true)+' · '+
        (targets.length?targets.map(memberName).join(', '):'Kein Ziel in der Karte ausgewiesen')));
    }
    if(stepRows.childElementCount){
      const targets=elem('details','brain-configured-targets');
      targets.append(elem('summary','','Konfigurierte Ziele je Schritt'),
        elem('p','brain-timer-note','Das sind Ziele aus der Konfiguration, keine bestätigten Geräteaktionen.'),stepRows);
      section.append(targets);
    }
    if(!embedded)button(section,'Zur Regelkarte',()=>{
      const origin=mapActions.querySelector('[data-brain-rule-config]');
      origin?.focus({preventScroll:true});origin?.scrollIntoView({block:'nearest'});
    });
    controls.prepend(section);
  }
  function returnToDeviceZone(){
    const id=selectedDevice?.id, fromList=deviceOpenedFromList;
    showZone(zone.key,rules,sensors,false,true);
    const pin=!stage.hidden&&[...regions.children].find(node=>node.dataset.brainKey==='device:'+id&&!node.hidden
      &&node.getAttribute('aria-hidden')!=='true');
    if(pin&&!fromList){pin.focus({preventScroll:true});return;}
    const restore=deviceReturns.get(id);
    if(restore){restore();return;}
    focusMapOrList(true);
  }
  function legacyAfterrun(rule){
    const matches=legacyParameters.filter(row=>row.rule===rule);
    if(matches.length!==1||afterrunParameters.some(row=>row.rule===rule))return null;
    const row=matches[0],state=latestStates?.[row.entity],attrs=state?.attributes;
    if(row.kind!=null||row.step_paths!=null)return null;
    return attrs?.unit_of_measurement==='min'&&!attrs.restored&&!attrs.assumed_state&&
      /^-?\d+(?:\.0+)?$/.test(state.state)?row:null;
  }
  function updateLegacyShortcut(){
    const row=!embedded&&selected&&onRuleParameter?legacyAfterrun(selected.entity):null;
    let group=mapActions.querySelector('[data-brain-legacy-afterrun]');
    if(!row){group?.remove();return;}
    if(group&&group.dataset.brainLegacyAfterrun!==row.entity){group.remove();group=null;}
    if(!group){
      group=elem('div','');group.dataset.brainLegacyAfterrun=row.entity;
      const link=button(group,'Nachlauf-Regler im Automationseditor',()=>{
        if(legacyAfterrun(selected?.entity)===row)
          onRuleParameter(zone.key,row,null,link,scene?{...scene.camera}:null,{legacy:true});
      });
      group.append(elem('p',''));mapActions.append(group);
    }
    const state=latestStates[row.entity],value=Number(state.state);
    const {min,max,step}=state.attributes;
    const inGrid=n=>[min,max,step,value,n].every(Number.isSafeInteger)&&step>0&&n>=min&&n<=max&&(n-min)%step===0;
    const nearby=inGrid(value)?[-2,-1,1,2].map(delta=>value+delta).filter(inGrid):[];
    const note=group.querySelector('p');
    const label=nearby.length?'Aktuell '+value+' Min. · Benachbarte Einstellwerte: '+nearby.join(', ')+' Min. (keine Simulation)':'Aktuell '+value+' Min.';
    if(note.textContent!==label)note.textContent=label;
  }
  function exactAfterrun(path){
    if(!path||!selected||!onRuleParameter)return null;
    const matches=afterrunParameters.filter(row=>row.rule===selected.entity&&row.step_paths.includes(path));
    return matches.length===1?matches[0]:null;
  }
  function drawLevel(focus){
    focusedStep=null;stepFocusButtons.clear();
    reset();list.dataset.scope='detail';
    title.textContent=selected?'Regelkarte: '+selected.name:selectedDevice?'Gerätekarte: '+selectedDevice.name:'Zonenkarte: '+zone.label;
    status.textContent='Habituszonen aus Home Assistant';
    if(!embedded)crumb(false,'Gesamtübersicht',()=>showOverview(true));
    crumb(!selected&&!selectedDevice,zone.label,selectedDevice?returnToDeviceZone:returnToRuleZone,zone.key);
    if(selectedDevice){
      crumb(true,selectedDevice.name,()=>{});
      mountDeviceReadings(controls,selectedDevice,8);
      if(!embedded)for(const key of selectedDevice.entities.filter(id=>scopedPlayers.includes(id)).slice(0,4))
        showDeepMedia(controls,key);
      if(!embedded)for(const key of selectedDevice.entities.filter(id=>scopedCameras.includes(id)).slice(0,4)){
        if(cameraOriginalNotice&&onOriginalEntity)
          {const detail=elem('div','brain-camera-original');controls.append(detail);
            originalButton(detail,key,'Kamera in Home Assistant öffnen');}
        else showDeepCamera(controls,key);
      }

      const switchable=brainDeviceControlRows(selectedDevice,lights).slice(0,8);
      if(!embedded&&switchable.length){
        const reports=elem('ul','brain-device-state-reports');
        reports.setAttribute('aria-label','Von Home Assistant gemeldeter Gerätezustand');
        reports.setAttribute('aria-live','polite');
        for(const row of switchable){
          const item=elem('li',''), value=elem('strong','','Nicht verfügbar');
          item.append(elem('span','',row.name+' · '),value);reports.append(item);
          deviceStateRows.set(row.entity,value);
        }
        const summary=elem('div','brain-device-state-summary');
        summary.append(elem('small','','Aktueller Zustandsbericht von Home Assistant'),reports);
        mapActions.append(summary);
      }
      const actions=elem('div','ps-action-grid');
      for(const row of switchable){
        const control=createDeviceControl?.(zone.key,row);
        if(control)actions.append(control);
      }
      if(actions.childElementCount){
        const section=elem('section','brain-device-controls');
        section.setAttribute('aria-label','Gerätesteuerung im Brain');
        const controlHeading=elem('h3','','Gerätesteuerung im Brain');controlHeading.tabIndex=-1;
        section.append(controlHeading,actions);controls.append(section);
        if(!embedded)button(mapActions,'Zur Gerätesteuerung',()=>{
          if(!controlHeading.isConnected)return;
          controlHeading.focus({preventScroll:true});controlHeading.scrollIntoView({block:'nearest'});
        });
      }
    }
    if(selected){
      crumb(true,selected.name,()=>{});appendConfiguredConditions(selected);
      if(!embedded){
        const configured=button(mapActions,'Auslöser, Bedingungen und Ziele',()=>showConditionPanel({showTargets:true}));
        configured.dataset.brainRuleConfig='';
        mapActions.append(ruleReceiptNote);
      }
    }
    indexTitle.textContent=selected?'Regelschritte und Ziele als Liste':selectedDevice?'Entitäten und Regeln als Liste':'Sensoren und Regeln als Liste';
    instructions.textContent=selected?'Auslöser, konfigurierte Bedingungen, Regelschritte und Geräteziele dieser Automation. Ein belegter Regelweg bestätigt keine Gerätewirkung.':
      'Tippe für Details oder zoome auf ein Gerät oder eine Automation, um ihre Verbindungen zu sehen.';
    button(controls,'Zone bedienen',()=>onSelect(zone.key));
    if(!embedded&&selected&&onRuleParameter){
      // Use the exact same scoped binding as the individual step links.
      const options=[];
      for(const path of new Set((selected.steps??[]).map(step=>step.path))){
        const row=exactAfterrun(path);
        if(row)options.push({row,path});
      }
      if(options.length===1){
        const {row,path}=options[0];
        const shortcut=button(mapActions,'Zum Nachlaufregler · '+row.minutes+' Min.',()=>
          onRuleParameter(zone.key,row,path,shortcut,scene?{...scene.camera}:null));
      }
    }
    const deviceNodes=[];
    if(!selected&&!selectedDevice&&scopedDevices.length){
      const devices=elem('details','brain-zone-device-index');
      const deviceSummary=elem('summary','', 'Geräte in dieser Zone · '+scopedDevices.length);
      deviceSummary.tabIndex=0;
      devices.append(deviceSummary);
      if(!embedded){
        const hasSwitchableDevice=scopedDevices.some(device=>brainDeviceControlRows(device,lights).length>0);
        const deviceHint=hasSwitchableDevice
          ?'Öffne eine Gerätekarte. Zugeordnete Leuchten und Schalter lassen sich dort bedienen.'
          :'Öffne eine Gerätekarte für Messwerte und Originalentitäten.';
        mapActions.append(elem('p','brain-device-control-hint',deviceHint));
        button(mapActions,'Geräte im Brain auswählen',()=>{
          devices.open=true;deviceSummary.focus({preventScroll:true});deviceSummary.scrollIntoView({block:'nearest'});
        });
      }
      for(const row of scopedDevices){
        const device=elem('details','brain-scoped-device');
        const summary=elem('summary','',row.name);
        device.append(summary);
        mountDeviceReadings(summary,row,3);
        const zoom=(fromList=false)=>{selectedDevice=row;deviceOpenedFromList=fromList;drawLevel(true);};
        const open=()=>{devices.open=device.open=true;summary.focus({preventScroll:true});summary.scrollIntoView({block:'nearest'});};
        deviceNodes.push({key:'device:'+row.id,kind:'device',label:row.name,zoom,open});
        const entry=button(device,'Gerät im Brain öffnen',()=>zoom(true));
        deviceReturns.set(row.id,()=>{devices.open=device.open=true;entry.focus();});
        const entries=elem('ul','');
        for(const entity of row.entities){
          const item=elem('li','');
          const label=memberName?.(entity)||entity;
          if(onOriginalEntity)originalButton(item,entity,label);
          else item.textContent=label;
          entries.append(item);
        }
        device.append(entries);devices.append(device);
      }
      controls.append(devices);
    }
    const related=new Map();
    for(const rule of selected?[selected]:rules){
      for(const entity of rule.targets??[]){
        const targetZone=destination(rule,entity);
        if(targetZone)related.set(targetZone.key,targetZone);
      }
    }
    if(related.size){
      const cross=elem('section','brain-related-zones');
      cross.setAttribute('aria-label','Konfigurierte Zielzonen');
      cross.append(elem('h3','','Andere Zielzonen'),elem('p','','Konfigurierte Ziele. Kein Nachweis einer Geräteaktion.'));
      for(const targetZone of [...related.values()].sort((a,b)=>a.label.localeCompare(b.label,'de')).slice(0,12))
        button(cross,'Zielzone '+targetZone.label+' öffnen',()=>onDrill(targetZone.key));
      if(related.size>12)cross.append(elem('p','','Weitere Zielzonen sind in den einzelnen Regeln sichtbar.'));
      controls.append(cross);
    }
    if(selected){
      const pager=mountPager('steps','Regelschritte',selected.steps?.length??0,stepPageSize,stepPage,
        ['Vorige Regelschritte','Weitere Regelschritte'],next=>{stepPage=next;});
      const confirmed=verifiedStep(selected);
      if(pager&&confirmed>=0&&Math.floor(confirmed/stepPageSize)!==stepPage){
        const note=elem('p','','Der bestätigte Regelschritt liegt auf einer anderen Seite.');
        note.setAttribute('role','status');pager.append(note);
        button(pager,'Zum bestätigten Regelschritt',()=>{stepPage=Math.floor(confirmed/stepPageSize);drawLevel(true);});
      }
    }else if(!selectedDevice){
      mountPager('rules','Automationen',rules.length,4,page,
        ['Vorige Automationen','Weitere Automationen'],next=>{page=next;});
      mountPager('sensors','Sensoren',sensors.length,6,sensorPage,
        ['Vorige Sensoren','Weitere Sensoren'],next=>{sensorPage=next;});
      mountPager('lights','Zugeordnete Leuchten und Schalter',lights.length,4,lightPage,
        ['Vorige Geräte','Weitere Geräte'],next=>{lightPage=next;});
    }
    if(!rules.length)instructions.textContent='Keine bestätigte Automationszuordnung. Zugeordnete Sensoren bleiben sichtbar.';
    const ownedIds=new Set(selectedDevice?.entities??[]);
    const relevant=selectedDevice?rules.filter(rule=>(rule.targets??[]).some(id=>ownedIds.has(id))||
      (rule.sources??[]).some(input=>ownedIds.has(input.entity))).slice(0,4):null;
    let built=graph(selected?[selected]:relevant??rules.slice(page*4,page*4+4),!!selected,
      selected?[]:sensors.slice(sensorPage*6,sensorPage*6+6),selected?[]:lights.slice(lightPage*4,lightPage*4+4),deviceNodes,selectedDevice?ownedIds:null);
    if(selectedDevice){
      instructions.textContent='Entitäten dieses Geräts und ihre direkten Regelverbindungen. Nur markierte Pfade wurden beobachtet.';
      const nodes=built.nodes;
      for(const entity of selectedDevice.entities.slice(0,32)){
        if(!nodes.some(node=>node.key===entity))nodes.push({key:entity,
          label:memberName?.(entity)||entity,kind:entity.startsWith('sensor.')?'input':'output'});
      }
    }
    if(!selected&&!selectedDevice){
      const ids=new Set(built.nodes.map(node=>node.key));
      for(const key of scopedPlayers.slice(0,8)){
        if(!ids.has(key))built.nodes.push({key,kind:'output',label:memberName(key)});
      }
    }
    if(manual?.targets.size&&!selected){
      if(!built.nodes.some(node=>node.key===manual.helper))built.nodes.push({
        key:manual.helper,label:'Manueller Modus',kind:'input',...(onOriginalEntity?{open:()=>onOriginalEntity(manual.helper)}:{})
      });
      manualStatus.hidden=true;
      controls.append(manualStatus);
    }
    const omitted=Object.entries({input:'Eingänge',rule:'Automationen',branch:'Regelschritte',output:'Ziele',device:'Geräte'})
      .filter(([kind])=>built.omitted[kind]>0).map(([kind,label])=>label+': '+built.omitted[kind]);
    if(omitted.length){
      densityNote.textContent='Ausschnitt: In dieser Ansicht zusätzlich vorhanden, aber nicht eingezeichnet. '+omitted.join(' · ')+'.';
      densityNote.hidden=false;
    }
    links=built.links;traceTargets=built.traceTargets;timerKeys=built.timerKeys;currentNodes=built.nodes.map(node=>{
      const owned=node.kind==='input'&&sensors.find(item=>item.entity===node.key);
      const original=!!onOriginalEntity&&scopedConcrete.has(node.key)&&!['rule','branch','device'].includes(node.kind)&&
        (!selectedDevice||ownedIds.has(node.key));
      return {...node,original,...(owned?{quick:owned,open:()=>showSensor(owned)}:{})};
    });
    const deviceOriginal=!embedded&&selectedDevice?.entities.length===1?
      currentNodes.find(node=>node.key===selectedDevice.entities[0]&&node.original&&!node.key.startsWith('camera.')):null;
    if(deviceOriginal){
      const target=originalButton(mapActions,deviceOriginal.key,'Original in Home Assistant öffnen',
        (memberName?.(deviceOriginal.key)||deviceOriginal.label)+': in Home Assistant öffnen');
      target.classList.add('brain-device-original');
    }else if(!embedded&&selectedDevice){
      const count=new Set(currentNodes.filter(node=>node.original).map(node=>node.key)).size;
      if(count>1)button(mapActions,count+' Originalentitäten anzeigen',()=>{
        if(!indexTitle.isConnected||index.hidden)return;
        index.open=true;indexTitle.focus({preventScroll:true});indexTitle.scrollIntoView({block:'nearest'});
      });
    }
    if(!embedded&&!mapFailed)instructions.textContent+=' Trackpad: Beim Aufziehen an einem fokussierten Zonen- oder Gerätepunkt geht es eine Ebene tiefer; beim Zuziehen zurück.';
    if(selected?.incomplete)instructions.textContent+=' Dynamische oder nicht lesbare Ziele bleiben offen.';
    if(currentNodes.length){
      for(const [index,node] of currentNodes.entries()){
        const pin=marker(node,index);
        const li=elem('li','');
        const text=(index+1)+' · '+({input:'Eingang',rule:'Automation',branch:'Zweig',output:'Ziel',device:'Gerät'}[node.kind])+' · '+node.label;
        if(node.original){
          if(node===deviceOriginal)li.append(elem('span','',text));
          else originalButton(li,node.key,text,text+': in Home Assistant öffnen');
          if(node.quick)button(li,'Verlauf',()=>showSensor(node.quick)).setAttribute('aria-label','Verlauf: '+node.label);
        }else if(node.kind==='rule'&&node.open&&!selected&&!selectedDevice&&!embedded){
          const open=button(li,text,()=>{
            ruleListReturn={anchor:zone.key,rule:node.key};
            node.open();
          });
          open.dataset.brainConfiguredRule=node.key;
        }else if(node.open)button(li,text,node.open);else li.textContent=text;
        const allowed=scopedConcrete.has(node.key)||(node.kind==='rule'&&rules.some(row=>row.entity===node.key));
        const raw=allowed&&rawEntityLabels&&Object.hasOwn(rawEntityLabels,node.key)?rawEntityLabels[node.key]:null;
        if(Array.isArray(raw)){
          const labels=[...new Set(raw.slice(0,16).filter(value=>typeof value==='string'&&value.trim()&&
              !/[\x00-\x1f\x7f]/.test(value)).map(value=>value.trim().slice(0,72)))];
          if(labels.length){
            const chip=elem('span','brain-tag-chip',labels[0]+(labels.length>1?' +'+(labels.length-1):''));
            chip.setAttribute('aria-hidden','true');chip.hidden=true;pin.append(chip);
            const line=elem('span','brain-tag-list','Tags: '+labels.join(', '));line.hidden=true;li.append(line);
            tagDisplays.push({pin,chip,line,labels});
          }
        }
        if(node.kind==='output'&&/^(?:light|switch)\.[a-z0-9_]+$/.test(node.key)){
          const dimmable=node.key.startsWith('light.');
          if(dimmable)pin.classList.add('brain-light-pin');
          const badge=elem('span','brain-light-badge');badge.setAttribute('aria-hidden','true');badge.hidden=true;
          pin.append(badge);
          const value=elem('span','brain-light-value');value.hidden=true;
          li.append(value);lightRows.set(node.key,{pin,badge,value,label:node.label,dimmable});
        }
        if(node.original&&node.kind==='input'&&node.key.startsWith('sensor.')){
          const badge=elem('span','brain-sensor-value');badge.hidden=true;
          badge.setAttribute('aria-hidden','true');pin.append(badge);
          numericPins.set(node.key,{pin,badge,label:node.label,expectedUnit:node.quick?.unit});
        }
        if(scopedPlayers.includes(node.key)){
          pin.dataset.nodeGlyph='media';
          const value=elem('span','brain-device-readings');value.hidden=true;li.append(value);
          mediaRows.set(node.key,{pin,value,label:node.label});
        }
        if(node.kind==='branch'){
          li.dataset.brainListStep=node.key;
          const linked=links.filter(([from,to])=>from===node.key||to===node.key);
          if(linked.length){
            const name=node.label;
            const toggle=button(li,name+' hervorheben',()=>{
              focusedStep=focusedStep===node.key?null:node.key;
              for(const [key,control] of stepFocusButtons)
                control.setAttribute('aria-pressed',String(key===focusedStep));
              highlight();
            });
            toggle.setAttribute('aria-pressed','false');
            toggle.title='Nur die sichtbaren Verbindungen dieses Schritts hervorheben; keine Ausführung.';
            toggle.dataset.brainStepFocus=node.key;
            stepFocusButtons.set(node.key,toggle);
          }
          const path=node.key.slice('branch:'.length);
          const row=exactAfterrun(path);
          if(row){
            const open=button(li,'Nachlauf · '+row.minutes+' Min. im Editor öffnen',()=>
              onRuleParameter(zone.key,row,path,open,scene?{...scene.camera}:null));
            open.dataset.brainHelper=row.entity;
          }

          const note=elem('strong','brain-step-proof');note.hidden=true;
          li.append(note);stepProofLabels.set(node.key,note);
        }
        list.append(li);
      }
    }
    tagToggle.hidden=!tagDisplays.length;renderTagVisibility();
    if(!embedded&&(selected||list.querySelector('[data-brain-configured-rule]'))){
      if(!selected)button(mapActions,'Regeln dieser Zone anzeigen',()=>revealRuleList());
      mapActions.append(elem('p','brain-map-rule-note',
        'Grau gestrichelt: konfiguriert. Grün: belegte Regelspur. Türkis: belegter, laufender Pfad.'));
    }
    const goUp=selectedDevice?returnToDeviceZone:selected?returnToRuleZone:embedded?null:()=>showOverview(true);
    setCameraScope(selected?'rule:'+zone.key+'|'+selected.entity:selectedDevice?'device:'+zone.key+'|'+selectedDevice.id:'zone:'+zone.key,false,goUp);
    highlight();
    if(latestStates)updateSensors(latestStates);
    focusMapOrList(focus);
  }
  regions.style.cssText='position:absolute;inset:0;pointer-events:none';
  let css='.brain-figure{position:relative;height:clamp(250px,60vw,430px);background:#101e32;border-radius:1rem;overflow:hidden;touch-action:none;margin:.7rem 0}.brain-drawing{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}.brain-panel .brain-region{position:absolute;transform:translate(-50%,-50%);pointer-events:auto;min-width:44px;min-height:44px;margin:0;padding:0;background:transparent;color:transparent;font-size:0;box-shadow:none}.brain-region:after{content:attr(data-brain-marker);position:absolute;inset:50% auto auto 50%;transform:translate(-50%,-50%);border:1px solid #c6e5ff;border-radius:50%;height:22px;width:22px;display:grid;place-items:center;background:#284464;color:white;font-size:.72rem}.brain-cortex{fill:#294361;fill-opacity:.82;stroke:#8daccc;stroke-width:1.55}.brain-cortex-rim{fill:#294361;stroke:#7594b3;stroke-width:.7}.brain-cerebellum{fill:#182b45;stroke:#7897b8}.brain-fold{fill:none;stroke:#7897b8;stroke-opacity:.65}.native-brain-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr));gap:.25rem;list-style:none;padding:0}.native-brain-list button{font-size:.9rem;padding:.45rem .6rem;margin:0;min-height:44px}';
  css+='.brain-verified-edge{fill:none;stroke:#77f4a1;stroke-width:3}.brain-verified-input{fill:#63b7ff;stroke:#e1f4ff;stroke-width:1.5}.brain-verified-rule{fill:#77f4a1;stroke:#dcffe7;stroke-width:1.5}.brain-verified-live{filter:drop-shadow(0 0 6px #75efaa)}@media(prefers-reduced-motion:no-preference){.brain-verified-live.brain-verified-edge,.brain-verified-live .brain-verified-edge{animation:ps-confirmed-pulse 1.15s ease-out 3}@keyframes ps-confirmed-pulse{0%,100%{opacity:1}50%{opacity:.55}}}';
  css+='.brain-configured-edge{fill:none;stroke:#b1bfdb;stroke-width:1.75;stroke-dasharray:3 2}.brain-configured-rule,.brain-configured-input,.brain-configured-output{fill:#4c6088;stroke:#dbe5ff;stroke-width:1.25}';
  css+='.brain-quick-history:not([hidden]){display:block;position:absolute;z-index:220;inset:auto .4rem .4rem;pointer-events:none;padding:.45rem .7rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.6rem;background:var(--card-background-color,#fff);max-width:28rem}.brain-quick-history[data-pinned]{pointer-events:auto;box-sizing:border-box;max-height:calc(100% - .8rem);overflow:auto;overscroll-behavior:contain;touch-action:pan-y}.brain-quick-history[data-pinned] .brain-quick-history-heading{position:sticky;top:0;z-index:1;background:var(--card-background-color,#fff)}.brain-quick-history p{margin:.25rem 0}.brain-quick-history svg{max-height:8rem}';
  css+='.brain-quick-history-heading{display:flex;align-items:center;justify-content:space-between;gap:.45rem;min-width:0}.brain-quick-history-heading strong{min-width:0;overflow-wrap:anywhere}.brain-quick-history-close:not([hidden]){flex:none;min-height:44px;padding:.3rem .5rem}.brain-quick-history-close:focus-visible{outline:2px solid currentColor;outline-offset:2px}';
  css+='.brain-quick-history .brain-quick-history-waiting{color:var(--secondary-text-color,#436168);font-size:inherit;font-weight:550;line-height:inherit;overflow-wrap:anywhere}.brain-quick-history .brain-quick-history-waiting:before{content:"";display:inline-block;box-sizing:border-box;width:.42rem;height:.42rem;margin-inline-end:.4rem;border:1px solid currentColor;border-radius:50%;vertical-align:.12em}';
  css+='@media(prefers-reduced-motion:no-preference){.brain-semantic-arrival .brain-objects{animation:ps-brain-arrival .2s ease-out both}@keyframes ps-brain-arrival{from{opacity:.42}to{opacity:1}}}';
  css+='.brain-manual-path{fill:none;stroke:#ffd187;stroke-width:2.5;stroke-dasharray:2 4;pointer-events:none}';
  css+='.brain-sensor-value{position:absolute;inset:auto auto 0 50%;transform:translate(-50%,42%);white-space:nowrap;pointer-events:none;padding:.13rem .29rem;border:1px solid #87bddd;border-radius:.32rem;background:#12243c;color:#f5fbff;font-size:.73rem;font-weight:720;line-height:1.15;font-variant-numeric:tabular-nums}';
  css+='.brain-zone-hull{fill-opacity:.69;stroke:#bad6ed85;stroke-width:1.35;pointer-events:none}.brain-zone-hull.is-focused{fill-opacity:.82;stroke:#d9f4ff;stroke-width:2}.brain-zone-focus{position:absolute;inset:auto .4rem .3rem;z-index:210;pointer-events:none;margin:0;padding:.24rem .4rem;max-width:max-content;border-radius:.35rem;background:#102234ed;color:#f8feff;font-weight:650;overflow-wrap:anywhere}';
  css+='.native-brain-crumbs{display:flex;flex-wrap:wrap;gap:.35rem}.native-brain-crumbs button{margin:0;padding:.4rem .7rem}.native-brain-crumbs [aria-current]{background:#12665d;color:white}.brain-panel .brain-region[data-node-type="rule"]:after{background:#54467e}.brain-panel .brain-region[data-node-type="branch"]:after{background:#564976}.brain-panel .brain-region[data-node-type="output"]:after{background:#415c53}.brain-panel .brain-region:focus-visible:after{outline:2px solid #fff;outline-offset:3px}';
  css+='.brain-live-input-pulse{fill:#63b7ff;stroke:#e1f4ff;stroke-width:3;filter:drop-shadow(0 0 7px #63b7ff)}.brain-panel .brain-region-live-input:after{background:#63b7ff;color:#081d37;box-shadow:0 0 14px 4px #63b7ff}';
  css+='.brain-history-period{display:flex;flex-wrap:wrap;align-items:center;gap:.45rem;margin:.5rem 0}.brain-history-period select{min-height:44px;max-width:100%;font:inherit;color:var(--primary-text-color,#182c32);background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#9baeb9);border-radius:.55rem;padding:.3rem .55rem}';
  css+='.brain-panel[data-brain-level="sensor"] .brain-sensor-history-heading{min-width:0;max-width:100%;overflow-wrap:anywhere;scroll-margin-block-start:1rem}.brain-panel[data-brain-level="sensor"] .brain-sensor-history-heading:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:.15rem;border-radius:.28rem;background:var(--secondary-background-color,#eef4f7)}';
  css+='.brain-quick-history[data-pinned] .brain-history-period[data-ps-quick-period]{gap:.2rem .55rem;margin:.28rem 0 .4rem;color:var(--secondary-text-color,#436168);font-size:.83rem;font-weight:650;line-height:1.3}.brain-quick-history[data-pinned] .brain-history-period[data-ps-quick-period]>select{box-sizing:border-box;min-height:44px;min-width:44px;max-width:100%;margin:0;padding:.3rem .55rem;color:var(--primary-text-color,#182c32);background:var(--card-background-color,#fff);font-size:max(16px,1em);font-weight:550;line-height:1.2}.brain-quick-history[data-pinned] .brain-history-period[data-ps-quick-period]>select:focus-visible{outline:2px solid currentColor;outline-offset:2px}';
  css+='.brain-panel [hidden]{display:none!important}.brain-step-proof{display:block;color:var(--primary-text-color,#182c32);font-size:.85rem}';
  css+='.brain-panel .brain-region[data-node-glyph="sensor"]:after{content:"◉";border-radius:50%;font-size:.92rem}.brain-panel .brain-region[data-node-glyph="rule"]:after{content:"↳";border-radius:.28rem;font-size:.95rem;font-weight:750}.brain-panel .brain-region[data-node-glyph="timer"]:after{content:"◷";border-radius:.3rem;font-size:1.04rem;background:#504068}.brain-panel .brain-region[data-node-glyph="switch"]:after{content:"⏻";border-radius:.32rem;font-size:.97rem;font-weight:650}';
  css+='.brain-panel .brain-light-pin:after{content:"💡";font-size:.85rem;border-radius:.39rem;width:22px;height:24px}.brain-light-badge{position:absolute;inset:auto auto 0 50%;transform:translate(-50%,50%);white-space:nowrap;line-height:1.15;padding:.15rem .26rem;font-size:.7rem;font-weight:700;border-radius:.3rem;color:#fff;background:#18273e;border:1px solid #c6e5ff}.brain-panel .brain-region[data-light-state="on"]:after{background:#ffbb70;color:#172131;border-color:#ffe9ce;box-shadow:0 0 0 2px #172131,0 0 0 4px #ffbb70}.brain-light-value{margin-inline-start:.35em;font-weight:650}';
  css+='.brain-region[data-node-glyph="switch"]>.brain-light-badge{box-sizing:border-box;min-width:2.05rem;text-align:center;padding:.15rem .3rem;font-size:.73rem;font-weight:750;line-height:1.15;background:#243550;color:#f5f8ff;border-color:#cdd8ec}.brain-region[data-switch-state="off"]>.brain-light-badge{border-style:dashed}';
  css+='.brain-device-state-reports{display:flex;flex-wrap:wrap;gap:.35rem .7rem;padding:0;list-style:none;margin:.25rem 0}.brain-device-state-reports li{min-width:0;max-width:100%;overflow-wrap:anywhere;border-inline-start:3px solid var(--primary-color,#53afd0);padding-inline-start:.5rem}';
  css+='.brain-active-path-cue:not([hidden]){display:block;max-width:100%;margin:.35rem 0;padding:.4rem .65rem;min-height:44px;text-align:start;overflow-wrap:anywhere;border-inline-start:4px solid #188c91}.brain-active-path-cue:focus-visible{outline:2px solid currentColor;outline-offset:2px}';
  css+='.brain-running-path{stroke:#73eced;fill:none;stroke-width:4.6;stroke-linecap:round;stroke-dasharray:13 3 2 3}.brain-active-paths{border-inline-start:4px solid #188c91;overflow-wrap:anywhere}.brain-active-path-row + .brain-active-path-row{border-block-start:1px solid var(--divider-color,#9baeb9);margin-block-start:.7rem;padding-block-start:.65rem}.brain-active-paths .brain-active-path-identity{color:var(--secondary-text-color,#436168);font-size:.84rem;margin:0 0 .4rem}.brain-active-path-identity strong{color:var(--primary-text-color,#182c32)}.brain-live-path-number{position:absolute;inset:auto auto 0 50%;transform:translate(-50%,42%);padding:.13rem .29rem;border:1px solid #73eced;border-radius:.28rem;background:#132d40;color:#a8ffff;font-size:.72rem;font-weight:750;line-height:1;white-space:nowrap;z-index:2}.brain-active-path-roles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,7.3rem),1fr));gap:.45rem .7rem;margin:0}.brain-active-path-roles>div{min-width:0}.brain-active-path-roles dt,.brain-active-paths .brain-active-path-expiry{color:var(--secondary-text-color,#436168);font-size:.82rem;line-height:1.35}.brain-active-path-roles dd{margin:0;font-weight:650;line-height:1.3;overflow-wrap:anywhere}.brain-active-paths .brain-active-path-expiry{margin:.5rem 0 0}.brain-active-path-expiry time{font-variant-numeric:tabular-nums}.brain-active-path-waiting{display:inline-block;border:1px solid var(--divider-color,#9baeb9);border-radius:.32rem;padding:.04rem .3rem;color:var(--primary-text-color,#182c32);background:var(--secondary-background-color,#eef4f7);font-weight:700;line-height:1.28}.brain-legend-active-path .brain-legend-sample::before{background:repeating-linear-gradient(90deg,#73eced 0 10px,transparent 10px 12px,#73eced 12px 14px,transparent 14px 16px)}';
  css+='.brain-active-path-shared-timer{font-weight:700;overflow-wrap:anywhere}';
  css+='.brain-active-path-output-step{display:inline-block;margin-inline-start:.18rem;color:var(--secondary-text-color,#436168);font-size:.77rem;font-weight:650;line-height:1.28;white-space:nowrap}';
  css+='.brain-active-path-roles :is(.brain-path-rule-jump,.brain-active-path-output-jump){display:inline-block;box-sizing:border-box;min-width:44px;min-height:44px;max-width:100%;margin:0;padding:.1rem .24rem .1rem 0;border:0;border-radius:.32rem;background:transparent;color:var(--primary-text-color,#182c32);font:inherit;text-align:start;text-decoration:underline;text-underline-offset:.18em;white-space:normal;overflow-wrap:anywhere;box-shadow:none}.brain-active-path-roles :is(.brain-path-rule-jump,.brain-active-path-output-jump):hover{background:var(--secondary-background-color,#eef4f7);text-decoration-thickness:2px}.brain-active-path-roles :is(.brain-path-rule-jump,.brain-active-path-output-jump):focus-visible{outline:2px solid currentColor;outline-offset:-2px}';
  css+='.brain-active-path-roles .brain-active-path-output-jump{display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;margin-inline-start:.18rem;padding:.1rem .23rem;font-size:.77rem;line-height:1.2;font-weight:650}';
  css+='.brain-active-path-branch-cue{display:inline-block;margin-inline-start:.12rem;color:var(--secondary-text-color,#436168);font-size:.77rem;font-weight:550;line-height:1.28;white-space:nowrap}';
  css+='.brain-verified-lane{border-inline-start:4px solid #27875e;overflow-wrap:anywhere}.brain-verified-lane li+li{margin-block-start:.45rem}';
  css+='.brain-condition-marker{position:absolute;inset:calc(50% - 19px) auto auto calc(50% + 6px);z-index:1;display:grid;place-items:center;min-width:16px;height:16px;padding:0 .14rem;border:1px solid #d5deef;border-radius:.28rem;background:#253854;color:#fff;font-size:.81rem;font-weight:750;line-height:1}.brain-condition-map:focus-visible{outline:2px solid currentColor;outline-offset:2px}';
  css+='.brain-condition-map{border-inline-start:4px solid #6f7691;overflow-wrap:anywhere}.brain-condition-map .brain-condition-list{list-style-type:disc;margin:.25rem 0 .6rem;padding-inline-start:1.35rem}.brain-condition-list li+li{margin-block-start:.25rem}.brain-condition-map .brain-condition-scope{font-weight:650}';
  css+='.brain-timer-active{fill:none;stroke:#e6b5ff;stroke-width:3;stroke-dasharray:9 4}.brain-active-timers{padding:.75rem;border-radius:var(--ps-radius-panel,1rem);background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#9baeb9);margin:.7rem 0}.brain-active-timers h3,.brain-active-timers p{margin:0 0 .4rem}.brain-active-timers ul{list-style:none;padding:0;margin:0}.brain-active-timers button{margin:.25rem .4rem .1rem 0}';
  css+='.brain-active-timer{min-width:0;display:grid;grid-template-columns:minmax(0,1fr);gap:.15rem;overflow-wrap:anywhere}.brain-active-timer+.brain-active-timer{border-block-start:1px solid var(--divider-color,#9baeb9);margin-block-start:.65rem;padding-block-start:.65rem}.brain-active-timers .brain-timer-note{color:var(--secondary-text-color,#436168);font-size:.875rem;line-height:1.4;margin-block-end:.65rem}.brain-timer-end{color:var(--secondary-text-color,#436168);font-size:.875rem}.brain-timer-end time{font-variant-numeric:tabular-nums;font-weight:650}.brain-timer-shortcuts{display:flex;flex-wrap:wrap;gap:.35rem;margin-top:.25rem}.brain-active-timers .brain-timer-shortcuts button{min-height:44px;margin:0;text-align:start;white-space:normal;overflow-wrap:anywhere;max-width:100%}@media(max-width:540px){.brain-timer-shortcuts{display:grid;grid-template-columns:minmax(0,1fr)}}';
  css+='.brain-timer-countdown{font-variant-numeric:tabular-nums;font-weight:650;overflow-wrap:anywhere}';
  css+='.brain-active-timer+.brain-active-timer{margin-top:.65rem;padding-top:.65rem;border-top:1px solid var(--divider-color,#9baeb9)}.brain-active-timer .brain-timer-association{margin:.25rem 0 0;color:var(--secondary-text-color,#436168);font-size:.85rem}';
  css+='.brain-panel .brain-region[data-node-glyph="media"]:after{content:"♫";border-radius:8px;background:#54467e}.brain-panel .brain-region[data-node-glyph="media"][data-media-active]:after{background:#5b3b76;border-color:#f5dcff;box-shadow:0 0 0 3px #d6a5ff55}';
  css+='.brain-device-readings:not([hidden]){display:block;color:var(--secondary-text-color,#436168);font-size:.875rem;line-height:1.35;overflow-wrap:anywhere;font-variant-numeric:tabular-nums;margin:.2rem 0 .45rem}.brain-scoped-device>summary{min-height:44px;align-content:center;overflow-wrap:anywhere}';
  css+='.brain-panel .brain-region[data-node-type="device"]:after{border-radius:8px;background:#285e6b;border-color:#a6e9ed}';
  css+='.brain-resolved-target{fill:none;stroke:#ffd187;stroke-width:2.2;stroke-dasharray:7 3 1 3}';
  css+=`
    .brain-figure{height:clamp(280px,72vw,520px);border:1px solid #3d5979;background:radial-gradient(ellipse at 48% 43%,#24385a,#101a2d 78%);box-shadow:inset 0 0 0 1px #101929,0 6px 20px #0002}
    .brain-cortex{fill:#334d76;fill-opacity:.88;stroke:#9cb7dc;stroke-width:1.75}
    .brain-cortex-rim{fill:#203557;stroke:#536f96;stroke-width:.7}
    .brain-cerebellum{fill:#1b2c4a;stroke:#758fb3}
    .brain-fold,.brain-lobe-boundary{fill:none;stroke:#9cb9de;stroke-linecap:round;stroke-linejoin:round}
    .brain-fold{stroke-opacity:.55;stroke-width:1.15}
    .brain-lobe-boundary{stroke-opacity:.85;stroke-width:1.55}
    .brain-legend{margin:.5rem 0;padding:.6rem .75rem;border-radius:var(--ps-radius-panel,1rem);background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#9baeb9);font-size:.84rem}
    .brain-legend-list{display:flex;flex-wrap:wrap;gap:.35rem .8rem;margin:0;padding:0;list-style:none}
    .brain-legend li{display:flex;align-items:center;gap:.38rem}
    .brain-legend-help{margin-top:.3rem}
    .brain-legend-help summary{min-height:44px;align-content:center;cursor:pointer;font-weight:650}
    .brain-legend-help p{margin:.1rem 0 .45rem;line-height:1.4;color:var(--secondary-text-color,#436168)}
    @media(max-width:365px){.brain-legend-list{gap:.3rem .6rem}.brain-legend-sample{width:26px}}
    .brain-legend-sample{display:grid;place-items:center;flex:none;width:29px;height:20px;border-radius:.3rem;background:#101e32}
    .brain-legend-sample::before{content:'';width:23px;height:3px;border-radius:1px;background:#77f4a1}
    .brain-legend-configured .brain-legend-sample::before{height:2px;background:repeating-linear-gradient(90deg,#b1bfdb 0 3px,transparent 3px 5px)}
    .brain-legend-pulse .brain-legend-sample::before{width:8px;height:8px;border-radius:50%;background:#63b7ff}
    .brain-legend-timer .brain-legend-sample::before{background:repeating-linear-gradient(90deg,#e6b5ff 0 9px,transparent 9px 13px)}
    .brain-legend-target .brain-legend-sample::before{background:repeating-linear-gradient(90deg,#ffd187 0 7px,transparent 7px 10px,#ffd187 10px 11px,transparent 11px 14px)}
    .brain-legend-manual .brain-legend-sample::before{background:repeating-linear-gradient(90deg,#ffd187 0 2px,transparent 2px 6px)}
    .brain-index{border-top:1px solid var(--divider-color,#8da4bc);margin-top:.7rem;padding-top:.45rem}
    .brain-index summary{min-height:44px;cursor:pointer;line-height:44px}
    .brain-camera{display:flex;align-items:center;flex-wrap:wrap;gap:3px;margin:.35rem 0 .55rem}
    .brain-tag-toggle:not([hidden]){display:inline-flex;align-items:center;gap:.45rem;min-height:44px;padding-inline:.35rem}
    .brain-tag-chip:not([hidden]){position:absolute;inset:auto auto 80% 50%;transform:translateX(-50%);pointer-events:none;max-width:12ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:.15rem .3rem;border-radius:.3rem;background:#253552;color:#fff;font-size:.7rem;line-height:1.2}
    .brain-tag-list:not([hidden]){display:block;overflow-wrap:anywhere;font-size:.82rem}
     .brain-camera-group{display:inline-flex;gap:0;border-radius:.75rem;background:var(--secondary-background-color,#eef4f7)}
    .brain-camera button{display:grid;place-items:center;box-sizing:border-box;width:44px;height:44px;min-height:44px;min-width:44px;margin:0;padding:0;border:1px solid transparent;border-radius:.56rem;background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135);box-shadow:inset 0 0 0 1px var(--divider-color,#9baeb9);font-size:1.13rem;line-height:1}
    .brain-camera button[data-camera=reset]{font-size:.84rem;font-weight:650;border-color:var(--divider-color,#9baeb9)}
    .brain-camera button:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:1px}
    .brain-camera button:hover{border-color:var(--divider-color,#9baeb9)}
    .brain-region[data-zone-presence=on]:after{background:#096b89;box-shadow:0 0 0 2px #a6eaf5}
    .brain-zone-hull[data-presence=on]:not(.is-focused){stroke:#a6eaf5;stroke-width:1.75}
    @media(prefers-reduced-motion:no-preference){
      .brain-region[data-presence-arrival]:after{animation:ps-zone-arrival 1s ease-out 1}
      @keyframes ps-zone-arrival{0%{box-shadow:0 0 0 2px #a6eaf5}45%{box-shadow:0 0 0 6px #a6eaf577}100%{box-shadow:0 0 0 2px #a6eaf5}}
    }
    .brain-region[data-zone-presence=unknown]:after{border-style:dashed;border-color:#ffe0a6}
    .brain-pager{margin:.5rem 0;padding:.48rem .6rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.7rem;background:var(--card-background-color,#fff)}
    .brain-pager>div:first-child{display:flex;flex-wrap:wrap;gap:.22rem .55rem;align-items:baseline}
    .brain-pager span{font-size:.83rem;color:var(--secondary-text-color,#436168)}
    .brain-pager-buttons{display:flex;flex-wrap:wrap;gap:.38rem;margin-top:.35rem}
    .brain-pager button{min-height:44px;margin:0;padding:.35rem .55rem;border:1px solid var(--divider-color,#9baeb9);background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135);box-shadow:none}
    .brain-timer-feedback{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
    .brain-map-notice{margin:.5rem 0;padding:.6rem .75rem;border-inline-start:3px solid var(--ps-status-info,#3882a8);border-radius:.5rem;background:var(--secondary-background-color,#eef4f7)}
    .brain-density-note{margin:.35rem 0;color:var(--secondary-text-color,#436168);font-size:.875rem}
    .brain-pager button:disabled{opacity:.55}
    .brain-pager p{margin:.45rem 0 .25rem;font-size:.84rem}
    .brain-zone-search{margin:.25rem 0 .65rem}
    .brain-zone-search label{display:grid;gap:.22rem}
    .brain-zone-search input{font:inherit;font-size:max(16px,1em);width:100%;min-height:44px;box-sizing:border-box;padding:.38rem .55rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.65rem;background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135)}
    .brain-zone-search button{margin:.3rem 0 0;min-height:44px;padding:.3rem .6rem}
    .brain-zone-search p{color:var(--secondary-text-color,#436168);margin:.35rem 0;font-size:.85rem}
    .brain-overview-zone{display:flex;flex-direction:column;gap:.35rem;border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-panel,1rem);padding:.55rem .65rem;background:var(--card-background-color,#fff)}
    .brain-overview-name{font-weight:var(--ps-weight-heading,750);overflow-wrap:anywhere}
    .brain-overview-swatch{display:inline-block;width:1em;height:1em;margin-inline-end:.42rem;vertical-align:-.1em;background:#142338;border-radius:50%}
    .brain-overview-presence{color:var(--secondary-text-color,#436168);font-size:.84rem}
    .brain-overview-actions{display:flex;gap:.3rem;flex-wrap:wrap;margin-top:auto}

  `;
  try{
    if(!('adoptedStyleSheets' in scope))throw Error('Constructible stylesheets unavailable');
    sheet=new doc.defaultView.CSSStyleSheet();
    sheet.replaceSync(css);
    scope.adoptedStyleSheets=[...scope.adoptedStyleSheets,sheet];
  }catch{sheet=null;}
  stage.append(svg,regions,quickHistory);view.append(title,status,mapNotice,crumbs,instructions,mapActions,activeCue,densityNote,stage,camera,legend,activeLane,verifiedLane,activity,timerFeedback,controls,index,detail);host.replaceChildren(view);
  if(clean.length){
    try{
      if(!sheet)throw Error('Brain stylesheet unavailable');
      const renderer=new BrainScene(view,regions,failMap);
      if(mapFailed)renderer.destroy();else scene=renderer;
    }catch{failMap();}
    showOverview();
  }else{stage.hidden=camera.hidden=legend.hidden=true;status.textContent='Keine bestätigten Habituszonen.';}
  function refreshOverviewPresence(){
    if(!overviewRows.size)return;
    const counts={on:0,off:0,unknown:0};
    for(const [key,entry] of overviewRows){
      const row=latestStates?.[key],valid=row&&!row.attributes?.restored&&!row.attributes?.assumed_state;
      const state=valid&&(row.state==='on'||row.state==='off')?row.state:'unknown';
      const label=state==='on'?'Anwesend':state==='off'?'Nicht anwesend':'Anwesenheit unbekannt';
      counts[state]++;
      if(entry.pin.dataset.zonePresence===state)continue;
      const was=entry.pin.dataset.zonePresence;
      entry.pin.dataset.zonePresence=state;
      // Only a reported off-to-on transition gets a one-shot cue. A rebuilt
      // overview or a reconnect with unknown status never looks like arrival.
      entry.pin.toggleAttribute('data-presence-arrival',was==='off'&&state==='on');
      scene?.setZonePresence(key,state);
      entry.pin.title=entry.label+' · '+label;
      entry.pin.setAttribute('aria-description',label);
      entry.occupancy.dataset.zonePresence=state;
      entry.occupancy.textContent=label;
    }
    const label=counts.on+' anwesend · '+counts.off+' nicht anwesend · '+counts.unknown+' unbekannt';
    if(status.textContent!==label)status.textContent=label;
  }
  function timerActive(key){
    const row=latestStates?.[key];
    return typeof key==='string'&&/^timer\.[a-z0-9_]+$/.test(key)&&row?.state==='active'&&
      !row.attributes?.restored&&!row.attributes?.assumed_state;
  }
  const timerTime=new Intl.DateTimeFormat('de-DE',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  function updateCountdowns(){
    clearTimeout(countdownTick);countdownTick=null;
    if(doc.hidden||!view.isConnected)return;
    const now=Date.now();
    let future=false;
    for(const row of liveRows.values()){
      const remaining=brainTimerRemaining(row.stamp,now);
      const text=remaining?.text??'';
      if(row.countdown.textContent!==text)row.countdown.textContent=text;
      row.countdown.hidden=!text;
      if(remaining?.seconds>0)future=true;
    }
    if(future)countdownTick=setTimeout(updateCountdowns,1000);
  }
  function refreshTimerSummary(restoreFocus=false){
    const focused=restoreFocus?(scope.activeElement??doc.activeElement):null;
    const former=focused&&activity.contains(focused)
      ?[...liveRows.values()].find(row=>row.li.contains(focused)):null;
    const active=new Map();
    if(zone&&!selectedSensor)for(const rule of rules){
      for(const timer of rule.timer_targets??[]){
        if(!timerActive(timer)||!(rule.steps??[]).some(step=>step.targets.includes(timer)))continue;
        if(!active.has(timer))active.set(timer,new Map());
        active.get(timer).set(rule.entity,rule);
      }
    }
    const keep=new Set();
    for(const [timer,owners] of active){
      const key=zone.key+'|'+timer,name=memberName(timer);
      keep.add(key);
      let row=liveRows.get(key);
      if(!row){
        const li=elem('li','brain-active-timer'),label=elem('strong','brain-timer-label'),
          end=elem('span','brain-timer-end'),countdown=elem('span','brain-timer-countdown'),
          association=elem('p','brain-timer-association'),shortcuts=elem('div','brain-timer-shortcuts');
        countdown.hidden=true;countdown.setAttribute('role','timer');countdown.setAttribute('aria-live','off');
        li.append(label,countdown,end,association,shortcuts);timerList.append(li);
        row={timer,li,label,end,countdown,association,shortcuts,links:new Map(),stamp:undefined};liveRows.set(key,row);
      }
      if(row.label.textContent!==name)row.label.textContent=name;
      const association=owners.size===1?'Konfiguriert in einer Regel.':
        'Gemeinsam genutzt: in '+owners.size+' Regeln konfiguriert.';
      if(row.association.textContent!==association)row.association.textContent=association;
      const keepLinks=new Set();
      for(const [id,rule] of owners){
        const steps=(rule.steps??[]).map((step,index)=>({step,index})).filter(({step})=>step.targets.includes(timer));
        for(const {step,index} of steps){
          const key=id+'|'+step.path;
          keepLinks.add(key);
          const title=rule.name+(steps.length>1?' · Schritt '+(index+1):'');
          let shortcut=row.links.get(key);
          if(!shortcut){
            shortcut={rule,path:step.path};
            shortcut.node=button(row.shortcuts,title,()=>showRule(shortcut.rule,timer,shortcut.path));
            row.links.set(key,shortcut);
          }else shortcut.rule=rule;
          if(shortcut.node.textContent!==title)shortcut.node.textContent=title;
          const jumpLabel='Zu '+title+' · '+name;
          if(shortcut.node.getAttribute('aria-label')!==jumpLabel)shortcut.node.setAttribute('aria-label',jumpLabel);
        }
      }
      for(const [id,shortcut] of row.links)if(!keepLinks.has(id)){shortcut.node.remove();row.links.delete(id);}
      const raw=latestStates[timer].attributes?.finishes_at;
      const stamp=typeof raw==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(raw)?Date.parse(raw):NaN;
      const iso=Number.isFinite(stamp)?new Date(stamp).toISOString():null;
      if(row.stamp!==iso){
        row.stamp=iso;
        if(iso){
          const date=elem('time','',timerTime.format(stamp));date.dateTime=iso;
          row.end.replaceChildren('Gemeldetes Ende: ',date);
        }else row.end.textContent='Endzeit nicht gemeldet';
      }
    }
    for(const [key,row] of liveRows)if(!keep.has(key)){row.li.remove();liveRows.delete(key);}
    const byEnd=[...liveRows.values()].sort((a,b)=>
      (a.stamp?Date.parse(a.stamp):Infinity)-(b.stamp?Date.parse(b.stamp):Infinity));
    byEnd.forEach((row,index)=>{
      const current=timerList.children[index];
      if(current!==row.li)timerList.insertBefore(row.li,current??null);
    });
    activity.hidden=liveRows.size===0;updateCountdowns();
    if(former&&focused.isConnected&&(scope.activeElement??doc.activeElement)!==focused)
      focused.focus({preventScroll:true});
    if(former&&!focused.isConnected){
      const next=former.li.isConnected?former.shortcuts.querySelector('button'):timerList.querySelector('button');
      (next??indexTitle).focus();
      const state=latestStates?.[former.timer];
      const confirmed=state&&!state.attributes?.restored&&!state.attributes?.assumed_state;
      const message=timerActive(former.timer)?'Regelverknüpfung nicht mehr verfügbar.':
        confirmed&&(state.state==='idle'||state.state==='paused')?'Nachlauf nicht mehr aktiv.':'Aktiver Nachlauf nicht mehr bestätigt.';
      timerFeedback.textContent=former.label.textContent+' · '+message;
    }
  }
  function mountDeviceReadings(parent,row,limit){
    const node=elem('span','brain-device-readings');node.hidden=true;parent.append(node);
    deviceReadings.set(row.id,{row,node,limit});
  }
  const metricsFormat=new Intl.NumberFormat('de',{maximumFractionDigits:2});
  const updateSensors=states=>{
    latestStates=states;
    updateLegacyShortcut();
    for(const [key,{pin,value,label}] of mediaRows){
      const text=brainPlayerSummary(states?.[key]);
      if(value.textContent!==text)value.textContent=text;
      value.hidden=!text;
      pin.title=text?label+' · '+text:label;
      pin.setAttribute('aria-label',pin.title);
      pin.toggleAttribute('data-media-active',states?.[key]?.state==='playing'&&!!text);
    }
    for(const {row,node,limit} of deviceReadings.values()){
      if(!node.isConnected)continue;
      const reading=brainDeviceReadingRows(row,states).slice(0,limit);
      const text=reading.map(item=>metricsFormat.format(item.value)+' '+item.unit+' '+item.label).join(' · ');
      if(node.textContent!==text)node.textContent=text;
      node.hidden=!text;
    }
    for(const entry of deepMedia.values())entry.update?.();
    for(const [key,entry] of numericPins){
      const {pin,badge,label,expectedUnit}=entry;
      const row=states?.[key], attrs=row?.attributes, unit=attrs?.unit_of_measurement;
      const raw=typeof row?.state==='string'?row.state.trim():'';
      const hasUnit=typeof unit==='string'&&!!unit.trim()&&unit.length<=12;
      const knownNumeric=entry.knownNumeric||hasUnit||(typeof expectedUnit==='string'&&!!expectedUnit);
      entry.knownNumeric=knownNumeric;
      const valid=hasUnit&&(!expectedUnit||unit===expectedUnit)&&!attrs.restored&&!attrs.assumed_state&&
        /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)&&Number.isFinite(Number(raw));
      const value=valid?metricsFormat.format(Number(raw))+' '+unit:knownNumeric?'—':'';
      const full=label+(valid?' · '+value:knownNumeric?' · Messwert nicht verfügbar':'');
      if(badge.textContent!==value)badge.textContent=value;
      badge.hidden=!value;
      if(pin.title!==full)pin.title=full;
      const accessible=full+': Verlauf anzeigen';
      if(pin.getAttribute('aria-label')!==accessible)pin.setAttribute('aria-label',accessible);
    }
    for(const [key,{pin,badge,value,label,dimmable}] of lightRows){
      const {state,text}=brainLightReport(states?.[key],dimmable);
      if(value.textContent!==text)value.textContent=text;
      value.hidden=!state;
      if(badge.textContent!==text)badge.textContent=text;
      badge.hidden=!state;
      if(dimmable){if(state)pin.dataset.lightState=state;else delete pin.dataset.lightState;}
      else if(state)pin.dataset.switchState=state;else delete pin.dataset.switchState;
      const full=text?label+' · '+text:label;
      if(pin.title!==full){pin.title=full;pin.setAttribute('aria-label',full);}
    }
    for(const [key,value] of deviceStateRows){
      const label=brainLightReport(states?.[key],key.startsWith('light.')).text||'Nicht verfügbar';
      if(value.textContent!==label)value.textContent=label;
    }
    const isOn=id=>{
      const row=states?.[id];
      return row?.state==='on'&&!row.attributes?.restored&&!row.attributes?.assumed_state;
    };
    const manualPairs=manual&&manualStatus.isConnected&&isOn(manual.helper)?
      currentNodes.filter(node=>manual.targets.has(node.key)&&isOn(node.key))
        .map(node=>[manual.helper,node.key]):[];
    scene?.setManualEdges(manualPairs);
    manualStatus.hidden=!manualPairs.length;
    if(manualPairs.length)manualStatus.textContent='Manueller Modus · '+manualPairs.length+
      ' zugeordnete Leuchte(n) an. Kein Nachweis, wodurch sie eingeschaltet wurden.';
    refreshOverviewPresence();
    refreshTimerSummary(true);
    if(activePaths.length)highlight();
    if(links){
      const timers=links.filter(([,key])=>timerKeys.has(key)&&timerActive(key));
      if(JSON.stringify(timers)!==activeTimerKey)highlight();
    }
    for(const node of currentNodes){
      if(node.kind!=='input'||!/^(sensor|binary_sensor)\./.test(node.key))continue;
      const reading=states?.[node.key];
      const now=reading?.state, valid=typeof now==='string'&&!['unknown','unavailable'].includes(now)&&
        !reading?.attributes?.restored&&!reading?.attributes?.assumed_state;
      const before=previous.get(node.key);previous.set(node.key,valid?now:null);
      if(!valid||before==null||before===now)continue;
      clearTimeout(pulses.get(node.key));
      scene?.pulseLive(node.key,true);
      pulses.set(node.key,setTimeout(()=>{scene?.pulseLive(node.key,false);pulses.delete(node.key);},1450));
    }
  };
  return {
    showZone,showOverview,updateSensors,
    showAssignedSensor(anchor,entity,unit){
      if(zone?.key!==anchor)return false;
      const matches=sensors.filter(row=>row.entity===entity&&row.unit===unit);
      if(matches.length!==1)return false;
      showSensor(matches[0]);return true;
    },
    showConfiguredRule(anchor,entity,returnContext=null){
      if(zone?.key!==anchor)return false;
      const matches=rules.filter(rule=>rule.entity===entity);
      if(matches.length!==1)return false;
      receipt=null;scene?.setVerifiedRoute(null);
      const path=returnContext?.path;
      const exact=path&&(matches[0].steps??[]).some(step=>step.path===path)&&afterrunParameters.some(row=>
        row.rule===entity&&row.entity===returnContext.helper&&row.step_paths.includes(path));
      showRule(matches[0],null,null,exact?path:null);
      const legacy=returnContext?.legacy===true&&legacyAfterrun(entity)?.entity===returnContext.helper;
      if(exact||legacy){
        const c=returnContext.camera;
        if(scene&&c&&[c.yaw,c.pitch,c.distance].every(Number.isFinite)&&Math.abs(c.yaw)<=360&&
            Math.abs(c.pitch)<=75&&c.distance>=3.2&&c.distance<=8&&
            [c.panX??0,c.panY??0].every(v=>Number.isFinite(v)&&Math.abs(v)<=.2)){
          scene.camera={yaw:c.yaw,pitch:c.pitch,distance:c.distance,panX:c.panX??0,panY:c.panY??0};
          scene.draw();
        }
        if(legacy){
          const link=mapActions.querySelector('[data-brain-legacy-afterrun] button');
          link?.focus({preventScroll:true});link?.scrollIntoView({block:'nearest'});
          return true;
        }
        index.open=true;
        const row=[...list.querySelectorAll('[data-brain-list-step]')].find(item=>item.dataset.brainListStep==='branch:'+path);
        const open=[...(row?.querySelectorAll('[data-brain-helper]')??[])].find(el=>el.dataset.brainHelper===returnContext.helper);
        open?.focus({preventScroll:true});open?.scrollIntoView({block:'nearest'});
      }
      return returnContext?!!exact:true;
    },
    showAttestedStep(anchor,run,live=false){
      if(zone?.key!==anchor||!run)return false;
      const rule=rules.find(item=>item.entity===run.rule);
      if(!rule||(rule.steps??[]).every(step=>step.path!==run.action_path))return false;
      receipt={anchor,live,run};scene?.setVerifiedRoute(anchor,live);showRule(rule);
      return true;
    },
    showRun(anchor,live,run=null){
      const detailKey=value=>selected&&value?.anchor===zone?.key&&value?.run?.rule===selected.entity?
        [value.run.input,value.run.action_path,value.run.resolved_targets??[]]:null;
      const changed=JSON.stringify(detailKey(receipt))!==JSON.stringify(detailKey({anchor,run}));
      receipt={anchor,live,run};scene?.setVerifiedRoute(anchor,live);
      if(changed&&!selectedSensor)drawLevel(false);else highlight();
    },
    beginActivePaths(anchor){
      if(zone?.key!==anchor||doc.hidden||activePathStatus!=='unavailable')return;
      activePathStatus='loading';highlight();
    },
    showActivePaths(anchor,rows,{snapshotHadPaths=!!rows?.length}={}){
      if(zone?.key!==anchor||doc.hidden)return false;
      if(!Array.isArray(rows)||rows.length>64){resetActivePaths();highlight();return false;}
      const knownRules=new Set(rules.map(rule=>rule.entity)),seen=new Set();
      activePaths=[];
      for(const row of rows){
        if(!row||!['input','rule','timer','finishes_at'].every(key=>typeof row[key]==='string')||
          !/^(?:sensor|binary_sensor)\.[a-z0-9_]+$/.test(row.input)||!knownRules.has(row.rule)||
          !/^timer\.[a-z0-9_]+$/.test(row.timer))continue;
        const output=row.light&&!row.switch&&/^light\.[a-z0-9_]+$/.test(row.light)?row.light:
          row.switch&&!row.light&&/^switch\.[a-z0-9_]+$/.test(row.switch)?row.switch:null;
        const expires=Date.parse(row.finishes_at);
        if(!output||!Number.isFinite(expires))continue;
        const key=JSON.stringify([row.input,row.rule,row.timer,output,expires]);
        if(seen.has(key))continue;
        seen.add(key);activePaths.push({input:row.input,rule:row.rule,timer:row.timer,output,expires,waiting:row.waiting===true,
          stepNumber:Number.isInteger(row.step_number)&&row.step_number>=1&&row.step_number<=5?row.step_number:null,
          outputStep:typeof row.output_step==='string'
            && /^action\/(?:0\/(?:then|choose\/[0-7]\/sequence)\/)?[0-4]$/.test(row.output_step)
            && Number(row.output_step.at(-1))+1===row.step_number?row.output_step:null,
          timerMarker:snapshotMarker(latestStates?.[row.timer]),outputMarker:snapshotMarker(latestStates?.[output])});
      }
      activePathStatus=snapshotHadPaths?'snapshot':'empty';
      activePathsLease=Date.now()+15000;
      highlight();return true;
    },
    clearActivePaths(){resetActivePaths();highlight();},
    showRecentRuns(anchor,runs){
      if(zone?.key!==anchor||!Array.isArray(runs))return;
      recentReceipts={anchor,runs:runs.slice(0,4)};
      if(!selectedSensor)highlight();
    },
    clearRun(){
      recentReceipts=null;
      const hadRule=!!selected&&receipt?.anchor===zone?.key&&receipt?.run?.rule===selected.entity;
      receipt=null;scene?.setVerifiedRoute(null);
      if(hadRule&&!selectedSensor)drawLevel(false);else highlight();
    },
    showTopology(anchor,sources,targets){scene?.setConfiguredRoute(anchor,sources,targets);},
    clearTopology(){scene?.setConfiguredRoute(null);},
    dispose(){doc.removeEventListener('visibilitychange',clearOnHidden);clearTimeout(countdownTick);resetActivePaths();clearPulses();clearDeepMedia();clearCameras();scene?.destroy();detachStyle();view.remove();},
  };
}

/* Keep real extrema per time bucket, and never connect across a recorded gap. */
export function summarizeNativeHistory(rows,unit,start,end){
  if(!Array.isArray(rows)||rows.length>10000||!Number.isFinite(start)||!Number.isFinite(end)||!Number.isFinite(end-start)||end<=start)return null;
  const ordered=rows.filter(row=>row&&Number.isFinite(row.lu)&&row.lu>=start&&row.lu<=end)
    .sort((a,b)=>a.lu-b.lu);
  const measured=[];
  let lo=Infinity,hi=-Infinity,run=0,gap=false;
  for(const row of ordered){
    const value=typeof row.s==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(row.s.trim())?Number(row.s):NaN;
    if(!Number.isFinite(value)||row.a?.unit_of_measurement!==unit||row.a?.restored||row.a?.assumed_state){
      gap=true;continue;
    }
    if(gap){run++;gap=false;}
    lo=Math.min(lo,value);hi=Math.max(hi,value);
    measured.push({t:row.lu,value,run});
  }
  if(measured.length<=256)return {samples:measured,lo,hi,count:measured.length};
  const bins=new Map(),width=64;
  for(const sample of measured){
    const bin=Math.max(0,Math.min(width-1,Math.floor(width*(sample.t-start)/(end-start))));
    let cell=bins.get(bin);
    if(!cell){cell={first:sample,lo:sample,hi:sample};bins.set(bin,cell);}
    if(sample.value<cell.lo.value)cell.lo=sample;
    if(sample.value>cell.hi.value)cell.hi=sample;
    cell.last=sample;
  }
  // Filter in original order even if extrema share the exact same timestamp.
  const keep=new Set([...bins.values()].flatMap(cell=>[cell.first,cell.lo,cell.hi,cell.last]));
  return {samples:measured.filter(sample=>keep.has(sample)),lo,hi,count:measured.length};
}

/* Native Recorder response is rendered locally; explicit missing values split the path. */
export function drawNativeSensorHistory(host, rows, entry, start, end, hours) {
  const doc=host.ownerDocument, svg=(tag,attrs)=>{
    const node=doc.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
    return node;
  };
  const history=summarizeNativeHistory(rows,entry.unit,start,end);
  if(!history||!Number.isFinite(new Date(start*1000).getTime())||!Number.isFinite(new Date(end*1000).getTime())){
    host.textContent='Verlauf nicht verfügbar oder zu viele Werte für diese Ansicht.';return;
  }
  const {samples,lo,hi,count}=history;
  if(!samples.length){host.textContent='Keine Messwerte mit passender Einheit aufgezeichnet.';return;}
  const scale=Math.max(1,Math.abs(lo),Math.abs(hi)),
    span=hi/scale-lo/scale,pad=Math.max(span*.10,.01/scale);
  const left=65,right=308,top=14,bottom=100;
  const x=t=>left+(right-left)*(t-start)/(end-start),
    y=v=>bottom-(bottom-top)*(v/scale-lo/scale+pad)/(span+2*pad);
  const title=hours===6||hours===24?'Verlauf der letzten '+hours+' Stunden':'Aufgezeichneter Verlauf';
  const chart=svg('svg',{viewBox:'0 0 320 130',role:'img','aria-label':entry.name+' · '+title,width:'100%'});
  const timeFormat=new Intl.DateTimeFormat('de-DE',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}),
    exactTime=new Intl.DateTimeFormat('de-DE',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',timeZoneName:'short'});
  const describe=svg('desc',{});
  describe.textContent='Zeitraum in Ortszeit: '+exactTime.format(start*1000)+' bis '+exactTime.format(end*1000)+'.';
  chart.append(describe);
  const grid=svg('g',{class:'brain-native-history-grid','aria-hidden':'true',fill:'currentColor','font-size':'11'});
  const line=(x1,y1,x2,y2,opacity)=>svg('line',{x1,y1,x2,y2,stroke:'currentColor','stroke-opacity':opacity});
  const caption=(text,x,y,align)=>{const label=svg('text',{x,y,'text-anchor':align});label.textContent=text;return label;};
  for(const [stamp,align] of [[start,'start'],[start+(end-start)/2,'middle'],[end,'end']]){
    const pos=x(stamp),text=caption(timeFormat.format(stamp*1000).replace(', ',' · '),pos,118,align);
    text.setAttribute('data-axis-time',new Date(stamp*1000).toISOString());
    grid.append(line(pos,top,pos,bottom+4,.22),text);
  }
  grid.append(line(left,bottom,right,bottom,.40));
  const compact=new Intl.NumberFormat('de-DE',{maximumSignificantDigits:5,useGrouping:false});
  const detailNumber=new Intl.NumberFormat('de-DE',{maximumSignificantDigits:15});
  const measurement=value=>{
    const abs=Math.abs(value);
    return (abs>=1e9||abs>0&&abs<.001?value.toExponential().replace('.',','):detailNumber.format(value))+' '+entry.unit;
  };
  for(const value of lo===hi?[lo]:[lo,hi]){
    const pos=y(value),abs=Math.abs(value);
    const text=abs>=1e5||abs>0&&abs<.001?value.toExponential(2).replace('.',','):compact.format(value);
    const label=caption(text,left-6,pos+4,'end');label.setAttribute('data-axis-value',String(value));
    grid.append(line(left,pos,right,pos,.16),label);
  }
  chart.append(grid);
  let previous=-1,d='';
  for(const {t,value,run} of samples){
    d+=(previous===run?'L':'M')+x(t)+' '+y(value)+' ';previous=run;
    const dot=svg('circle',{cx:x(t),cy:y(value),r:2.6,fill:'currentColor'});
    const title=svg('title',{});title.textContent=exactTime.format(t*1000)+' · '+measurement(value);
    dot.append(title);chart.append(dot);
  }
  chart.append(svg('path',{class:'brain-native-history-curve',d,fill:'none',stroke:'#299487','stroke-width':2.5}));
  const valuesText=doc.createElement('p');
  valuesText.className='brain-history-summary';
  valuesText.textContent=(lo===hi?'Aufgezeichneter Wert: '+measurement(lo):
    'Aufgezeichnete Spanne: '+measurement(lo)+' bis '+measurement(hi))+' · fehlende Werte bleiben offen.'+
    (samples.length<count?' Verdichtet: '+samples.length+' von '+count+' Messpunkten angezeigt.':'');
  // The last measured point survives sampling; a trailing gap isn't a reading.
  const last=samples[samples.length-1],lastDate=new Date(last.t*1000);
  const recent=doc.createElement('p'),value=doc.createElement('strong'),when=doc.createElement('time');
  recent.className='brain-history-last';
  value.textContent=measurement(last.value);
  when.setAttribute('datetime',lastDate.toISOString());when.textContent=exactTime.format(lastDate);
  recent.append('Zuletzt aufgezeichnet: ',value,' · ',when);
  host.replaceChildren(recent,chart,valuesText);
}
