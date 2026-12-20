import {BrainScene} from './brain-scene-v5.js';
/* Native-panel adapter. Read-only workspace projection; no HA/service object. */
export function mountNativeBrain(host, rows, {onSelect,onDrill,onSensorDetail,onOverview,memberName}) {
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
  const camera=elem('div','brain-camera');camera.setAttribute('role','group');camera.setAttribute('aria-label','Kamera bedienen');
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
  const stage=elem('div','brain-figure');stage.tabIndex=0;stage.dataset.cameraZoom='continuous';stage.setAttribute('aria-label','Räumliche Ansicht der Habituszonen');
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
    ['verified','Regelweg belegt'],['timer','Nachlauf aktiv'],['target','Ziel aus Regelspur'],
  ]){
    const sample=elem('span','brain-legend-sample');sample.setAttribute('aria-hidden','true');
    const item=elem('li','brain-legend-'+kind);
    item.append(sample,elem('span','',label));legendList.append(item);
  }
  const legendHelp=elem('details','brain-legend-help');
  legendHelp.append(elem('summary','','Was bedeutet das?'),
    elem('p','','Ein aktiver Nachlauf ist ein von Home Assistant gemeldeter Timer. Er zeigt nicht, welche Regel ihn gestartet hat oder ob ein Gerät reagiert hat.'),
    elem('p','','Ein belegter Regelweg zeigt einen ausgeführten Schritt. Auch ein Ziel aus der Regelspur bestätigt für sich noch keine Gerätewirkung.'));
  legend.append(legendList,legendHelp);
  const crumbs=elem('nav','native-brain-crumbs');crumbs.setAttribute('aria-label','Brain-Zoomstufe');
  const controls=elem('div',''), instructions=elem('p',''), detail=elem('section','');
  const activity=elem('section','brain-active-timers'),timerList=elem('ul','');
  activity.hidden=true;activity.setAttribute('aria-label','Aktive Timer dieser Zone');
  const timerHeading=elem('h3','','Aktive Timer der Zone');
  const timerFeedback=elem('p','brain-timer-feedback');
  timerFeedback.setAttribute('role','status');
  timerList.addEventListener('focusin',()=>{timerFeedback.textContent='';});
  const timerNote=elem('p','','Wähle die hinterlegte Regel, um den Timer im Brain zu finden.');
  activity.append(timerHeading,timerNote,timerList);
  const stepPageSize=8;
  let scene, mapFailed=false, zone=null, rules=[], sensors=[], selected=null, selectedSensor=null, page=0, sensorPage=0, stepPage=0,
    receipt=null, links=null, traceTargets=[], timerKeys=new Set(), activeTimerKey='', currentNodes=[], previous=new Map(), latestStates=null;
  const liveRows=new Map(),overviewRows=new Map(),cameraBookmarks=new Map(),stepProofLabels=new Map();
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
    if(previous){
      scene.cancelGesture?.();
      scene.camera={...previous};
    }
    cameraScope=key;
    scene.setScope(overview?'P':null,switching&&!previous,false,overview,goUp);
  }
  const pulses=new Map();
  const clearPulses=()=>{for(const timer of pulses.values())clearTimeout(timer);pulses.clear();previous=new Map();};
  const virtual={state:'Zustand',numeric_state:'Grenzwert',time:'Uhrzeit',time_pattern:'Zeitintervall',
    sun:'Sonnenstand',event:'Ereignis',device:'Geräteauslöser',template:'Vorlage',webhook:'Webhook',
    calendar:'Kalender',tag:'Tag',zone:'Zone',homeassistant:'Home Assistant'};
  const button=(container,label,action)=>{
    const b=elem('button','',label);b.type='button';b.onclick=()=>{if(view.isConnected)action();};container.append(b);return b;
  };
  const crumb=(level,label,action)=>{
    const b=button(crumbs,label,action);if(level)b.setAttribute('aria-current','location');
  };
  const marker=(node,index)=>{
    const m=button(regions,node.label,node.open||(()=>{}));m.className='brain-region';
    m.title=node.label;m.dataset.brainKey=node.key;m.dataset.brainMarker=String(index+1);
    if(node.kind)m.dataset.nodeType=node.kind;
    if(!node.open){m.tabIndex=-1;m.setAttribute('aria-hidden','true');m.style.pointerEvents='none';}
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
  const graph=(batch,detail,extraInputs)=>{
    const nodes=new Map(),edges=[],traceTargets=[],timerKeys=new Set();
    const put=node=>{if(!nodes.has(node.key)||node.verifiedTarget)nodes.set(node.key,node);return node.key;};
    const run=detail&&receipt?.anchor===zone?.key&&receipt.run?.rule===selected?.entity?receipt.run:null;
    for(const sensor of extraInputs)put({key:sensor.entity,kind:'input',label:sensor.name});
    for(const rule of batch){
      for(const timer of rule.timer_targets??[])timerKeys.add(timer);
      put({key:rule.entity,kind:'rule',label:rule.name,open:detail?null:()=>showRule(rule)});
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
    const limited=[],omitted={};
    for(const kind of ['input','rule','branch','output']){
      const members=[...nodes.values()].filter(node=>node.kind===kind);
      if(kind==='output')members.sort((a,b)=>Number(!!b.verifiedTarget)-Number(!!a.verifiedTarget)||Number(timerKeys.has(b.key))-Number(timerKeys.has(a.key)));
      omitted[kind]=Math.max(0,members.length-8);
      limited.push(...members.slice(0,8));
    }
    const shown=new Set(limited.map(node=>node.key));
    const visibleEdge=([a,b])=>shown.has(a)&&shown.has(b);
    return {nodes:limited,links:edges.filter(visibleEdge),traceTargets:traceTargets.filter(visibleEdge),timerKeys,omitted};
  };
  const highlight=()=>{
    if(!links)return;
    const run=receipt?.anchor===zone?.key?receipt.run:null;
    const pairs=[];
    if(run){
      if(links.some(([a,b])=>a===run.input&&b===run.rule))pairs.push([run.input,run.rule]);
      const step='branch:'+run.action_path;
      if(links.some(([a,b])=>a===run.rule&&b===step))pairs.push([run.rule,step]);
    }
    for(const [key,note] of stepProofLabels){
      const label=run?.rule===selected?.entity&&key==='branch:'+run?.action_path?
        (receipt?.live?'Neu bestätigt':'Früher bestätigt'):'';
      if(note.textContent!==label)note.textContent=label;
      note.hidden=!label;
    }
    const activeTimers=links.filter(([,key])=>timerKeys.has(key)&&timerActive(key));
    activeTimerKey=JSON.stringify(activeTimers);
    scene?.setSemanticGraph(links,{pairs,resolved:traceTargets,activeTimers,live:receipt?.live});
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
    if(!stage.hidden)stage.focus();
    else if(mapFailed&&!index.hidden)indexTitle.focus();
  }
  function reset(){
    timerFeedback.textContent='';densityNote.hidden=true;
    clearPulses();overviewRows.clear();stepProofLabels.clear();zoneSearch.hidden=true;
    regions.replaceChildren();list.replaceChildren();crumbs.replaceChildren();controls.replaceChildren();detail.replaceChildren();
    view.dataset.brainLevel=selectedSensor?'sensor':selected?'rule':zone?'zone':'overview';
    stage.hidden=camera.hidden=legend.hidden=mapFailed||!!selectedSensor;
    refreshTimerSummary();
    detail.hidden=!selectedSensor;
    index.hidden=!!selectedSensor;if(mapFailed&&!selectedSensor)index.open=true;
  }
  function showOverview(focus=false){
    if(focus)onOverview?.();
    zone=null;rules=[];sensors=[];selected=null;selectedSensor=null;links=null;currentNodes=[];reset();
    title.textContent='Karte aller Habituszonen';
    scene?.setSemanticGraph(null);
    crumb(true,'Gesamtübersicht',()=>{});
    indexTitle.textContent='Zonen nach Namen';
    index.open=true;list.dataset.scope='overview';
    instructions.textContent=mapFailed?'Wähle eine Zone in der Namensliste.':'Mit zwei Fingern stufenlos näher oder weiter. Für Zonendetails einen Marker oder die Namensliste öffnen.';
    for(const [index,row] of clean.entries()){
      const drill=()=>onDrill(row.key);
      const pin=marker({...row,open:drill},index);
      const li=elem('li','brain-overview-zone'), label=elem('span','brain-overview-name');
      label.textContent=(index+1)+' · '+row.label;
      const occupancy=elem('span','brain-overview-presence'),actions=elem('div','brain-overview-actions');
      button(actions,'Im Brain öffnen',drill).setAttribute('aria-label','In '+row.label+' zoomen');
      button(actions,'Bedienen',()=>onSelect(row.key)).setAttribute('aria-label',row.label+' bedienen');
      li.append(label,occupancy,actions);list.append(li);
      overviewRows.set(row.key,{pin,occupancy,label:row.label,number:index+1,row:li,searchName:searchKey(row.label)});
    }
    zoneSearch.hidden=overviewRows.size<5;filterOverview();
    setCameraScope('overview',true);refreshOverviewPresence();
    focusMapOrList(focus);
  }
  function showZone(anchor, inventory, assigned=[], focus=true, preservePage=false){
    zone=clean.find(row=>row.key===anchor);if(!zone)return;
    const preferred=new Set(['°C','°F','%','lx','lux']);
    sensors=(Array.isArray(assigned)?assigned:[]).filter(row=>/^(sensor|binary_sensor)\.[a-z0-9_]+$/.test(row.entity))
      .sort((a,b)=>Number(preferred.has(b.unit))-Number(preferred.has(a.unit))||a.name.localeCompare(b.name,'de'));
    rules=inventory;selected=null;selectedSensor=null;if(!preservePage){page=0;sensorPage=0;index.open=false;}drawLevel(focus);
  }
  const verifiedStep=(rule,value=receipt)=>value?.anchor===zone?.key&&value.run?.rule===rule?.entity?
    (rule.steps??[]).findIndex(step=>step.path===value.run.action_path):-1;
  function showRule(rule,timer=null){
    if(!zone||!rules.includes(rule))return;
    selected=rule;selectedSensor=null;
    const index=timer?(rule.steps??[]).findIndex(step=>step.targets.includes(timer)):verifiedStep(rule);
    stepPage=Math.floor(Math.max(0,index)/stepPageSize);drawLevel(true);
  }
  function showSensor(item){
    selectedSensor=item;reset();currentNodes=[];links=null;
    title.textContent='Sensorverlauf';
    scene?.setSemanticGraph(null);
    crumb(false,'Gesamtübersicht',()=>showOverview(true));
    crumb(false,zone.label,()=>showZone(zone.key,rules,sensors,true,true));
    if(selected)crumb(false,selected.name,()=>showRule(selected));
    crumb(true,item.name,()=>{});
    instructions.textContent='Aktueller Wert und Aufzeichnungen aus Home Assistant.';
    const heading=elem('h3','',item.name);heading.tabIndex=-1;detail.append(heading);heading.focus();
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
  function drawLevel(focus){
    reset();list.dataset.scope='detail';
    title.textContent=selected?'Regelkarte: '+selected.name:'Zonenkarte: '+zone.label;
    status.textContent='Habituszonen aus Home Assistant';
    crumb(false,'Gesamtübersicht',()=>showOverview(true));
    crumb(!selected,zone.label,()=>showZone(zone.key,rules,sensors,true,true));
    if(selected)crumb(true,selected.name,()=>{});
    indexTitle.textContent=selected?'Regelschritte und Ziele als Liste':'Sensoren und Regeln als Liste';
    instructions.textContent=selected?'Auslöser, Regelschritte und Geräteziele dieser Automation. Ein belegter Regelweg bestätigt keine Gerätewirkung.':
      'Wähle eine Automation für ihre Zweige und direkten Geräteziele.';
    button(controls,'Zone bedienen',()=>onSelect(zone.key));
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
    }else{
      mountPager('rules','Automationen',rules.length,4,page,
        ['Vorige Automationen','Weitere Automationen'],next=>{page=next;});
      mountPager('sensors','Sensoren',sensors.length,6,sensorPage,
        ['Vorige Sensoren','Weitere Sensoren'],next=>{sensorPage=next;});
    }
    if(!rules.length)instructions.textContent='Keine bestätigte Automationszuordnung. Zugeordnete Sensoren bleiben sichtbar.';
    const built=graph(selected?[selected]:rules.slice(page*4,page*4+4),!!selected,
      selected?[]:sensors.slice(sensorPage*6,sensorPage*6+6));
    const omitted=Object.entries({input:'Eingänge',rule:'Automationen',branch:'Regelschritte',output:'Ziele'})
      .filter(([kind])=>built.omitted[kind]>0).map(([kind,label])=>label+': '+built.omitted[kind]);
    if(omitted.length){
      densityNote.textContent='Ausschnitt: In dieser Ansicht zusätzlich vorhanden, aber nicht eingezeichnet. '+omitted.join(' · ')+'.';
      densityNote.hidden=false;
    }
    links=built.links;traceTargets=built.traceTargets;timerKeys=built.timerKeys;currentNodes=built.nodes.map(node=>{
      const owned=node.kind==='input'&&sensors.find(item=>item.entity===node.key);
      return owned?{...node,open:()=>showSensor(owned)}:node;
    });
    if(selected?.incomplete)instructions.textContent+=' Dynamische oder nicht lesbare Ziele bleiben offen.';
    if(currentNodes.length){
      for(const [index,node] of currentNodes.entries()){
        marker(node,index);
        const li=elem('li','');
        const text=(index+1)+' · '+({input:'Eingang',rule:'Automation',branch:'Zweig',output:'Ziel'}[node.kind])+' · '+node.label;
        if(node.open)button(li,text,node.open);else li.textContent=text;
        if(node.kind==='branch'){
          li.dataset.brainListStep=node.key;
          const note=elem('strong','brain-step-proof');note.hidden=true;
          li.append(note);stepProofLabels.set(node.key,note);
        }
        list.append(li);
      }
    }
    const goUp=selected?()=>showZone(zone.key,rules,sensors,true,true):()=>showOverview(true);
    setCameraScope(selected?'rule:'+zone.key+'|'+selected.entity:'zone:'+zone.key,false,goUp);
    highlight();
    if(latestStates)updateSensors(latestStates);
    focusMapOrList(focus);
  }
  regions.style.cssText='position:absolute;inset:0;pointer-events:none';
  let css='.brain-figure{position:relative;height:clamp(250px,60vw,430px);background:#101e32;border-radius:1rem;overflow:hidden;touch-action:none;margin:.7rem 0}.brain-drawing{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}.brain-panel .brain-region{position:absolute;transform:translate(-50%,-50%);pointer-events:auto;min-width:44px;min-height:44px;margin:0;padding:0;background:transparent;color:transparent;font-size:0;box-shadow:none}.brain-region:after{content:attr(data-brain-marker);position:absolute;inset:50% auto auto 50%;transform:translate(-50%,-50%);border:1px solid #c6e5ff;border-radius:50%;height:22px;width:22px;display:grid;place-items:center;background:#284464;color:white;font-size:.72rem}.brain-cortex{fill:#294361;fill-opacity:.82;stroke:#8daccc;stroke-width:1.55}.brain-cortex-rim{fill:#294361;stroke:#7594b3;stroke-width:.7}.brain-cerebellum{fill:#182b45;stroke:#7897b8}.brain-fold{fill:none;stroke:#7897b8;stroke-opacity:.65}.native-brain-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr));gap:.25rem;list-style:none;padding:0}.native-brain-list button{font-size:.9rem;padding:.45rem .6rem;margin:0;min-height:44px}';
  css+='.brain-verified-edge{fill:none;stroke:#77f4a1;stroke-width:3}.brain-verified-input{fill:#63b7ff;stroke:#e1f4ff;stroke-width:1.5}.brain-verified-rule{fill:#77f4a1;stroke:#dcffe7;stroke-width:1.5}.brain-verified-live{filter:drop-shadow(0 0 6px #75efaa)}@media(prefers-reduced-motion:no-preference){.brain-verified-live.brain-verified-edge,.brain-verified-live .brain-verified-edge{animation:ps-confirmed-pulse 1.15s ease-out 3}@keyframes ps-confirmed-pulse{0%,100%{opacity:1}50%{opacity:.55}}}';
  css+='.brain-configured-edge{fill:none;stroke:#b1bfdb;stroke-width:1.75;stroke-dasharray:3 2}.brain-configured-rule,.brain-configured-input,.brain-configured-output{fill:#4c6088;stroke:#dbe5ff;stroke-width:1.25}';
  css+='.native-brain-crumbs{display:flex;flex-wrap:wrap;gap:.35rem}.native-brain-crumbs button{margin:0;padding:.4rem .7rem}.native-brain-crumbs [aria-current]{background:#12665d;color:white}.brain-panel .brain-region[data-node-type="rule"]:after{background:#54467e}.brain-panel .brain-region[data-node-type="branch"]:after{background:#564976}.brain-panel .brain-region[data-node-type="output"]:after{background:#415c53}.brain-panel .brain-region:focus-visible:after{outline:2px solid #fff;outline-offset:3px}';
  css+='.brain-live-input-pulse{fill:#63b7ff;stroke:#e1f4ff;stroke-width:3;filter:drop-shadow(0 0 7px #63b7ff)}.brain-panel .brain-region-live-input:after{background:#63b7ff;color:#081d37;box-shadow:0 0 14px 4px #63b7ff}';
  css+='.brain-history-period{display:flex;flex-wrap:wrap;align-items:center;gap:.45rem;margin:.5rem 0}.brain-history-period select{min-height:44px;max-width:100%;font:inherit;color:var(--primary-text-color,#182c32);background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#9baeb9);border-radius:.55rem;padding:.3rem .55rem}';
  css+='.brain-panel [hidden]{display:none!important}.brain-step-proof{display:block;color:var(--primary-text-color,#182c32);font-size:.85rem}';
  css+='.brain-timer-active{fill:none;stroke:#e6b5ff;stroke-width:3;stroke-dasharray:9 4}.brain-active-timers{padding:.75rem;border-radius:var(--ps-radius-panel,1rem);background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#9baeb9);margin:.7rem 0}.brain-active-timers h3,.brain-active-timers p{margin:0 0 .4rem}.brain-active-timers ul{list-style:none;padding:0;margin:0}.brain-active-timers button{margin:.25rem .4rem .1rem 0}';
  css+='.brain-active-timer+.brain-active-timer{margin-top:.65rem;padding-top:.65rem;border-top:1px solid var(--divider-color,#9baeb9)}.brain-active-timer .brain-timer-association{margin:.25rem 0 0;color:var(--secondary-text-color,#436168);font-size:.85rem}';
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
    .brain-index{border-top:1px solid var(--divider-color,#8da4bc);margin-top:.7rem;padding-top:.45rem}
    .brain-index summary{min-height:44px;cursor:pointer;line-height:44px}
    .brain-camera{display:flex;align-items:center;flex-wrap:wrap;gap:3px;margin:.35rem 0 .55rem}
     .brain-camera-group{display:inline-flex;gap:0;border-radius:.75rem;background:var(--secondary-background-color,#eef4f7)}
    .brain-camera button{display:grid;place-items:center;box-sizing:border-box;width:44px;height:44px;min-height:44px;min-width:44px;margin:0;padding:0;border:1px solid transparent;border-radius:.56rem;background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135);box-shadow:inset 0 0 0 1px var(--divider-color,#9baeb9);font-size:1.13rem;line-height:1}
    .brain-camera button[data-camera=reset]{font-size:.84rem;font-weight:650;border-color:var(--divider-color,#9baeb9)}
    .brain-camera button:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:1px}
    .brain-camera button:hover{border-color:var(--divider-color,#9baeb9)}
    .brain-region[data-zone-presence=on]:after{background:#096b89;box-shadow:0 0 0 2px #a6eaf5}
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
    .brain-overview-presence{color:var(--secondary-text-color,#436168);font-size:.84rem}
    .brain-overview-actions{display:flex;gap:.3rem;flex-wrap:wrap;margin-top:auto}

  `;
  try{
    if(!('adoptedStyleSheets' in scope))throw Error('Constructible stylesheets unavailable');
    sheet=new doc.defaultView.CSSStyleSheet();
    sheet.replaceSync(css);
    scope.adoptedStyleSheets=[...scope.adoptedStyleSheets,sheet];
  }catch{sheet=null;}
  stage.append(svg,regions);view.append(title,status,mapNotice,crumbs,instructions,densityNote,stage,camera,legend,activity,timerFeedback,controls,index,detail);host.replaceChildren(view);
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
      entry.pin.dataset.zonePresence=state;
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
          end=elem('span','brain-timer-end'),association=elem('p','brain-timer-association'),
          shortcuts=elem('div','brain-timer-shortcuts');
        li.append(label,end,association,shortcuts);timerList.append(li);
        row={timer,li,label,end,association,shortcuts,links:new Map(),stamp:undefined};liveRows.set(key,row);
      }
      if(row.label.textContent!==name)row.label.textContent=name;
      const association=owners.size===1?'Konfiguriert in einer Regel.':
        'Gemeinsam genutzt: in '+owners.size+' Regeln konfiguriert.';
      if(row.association.textContent!==association)row.association.textContent=association;
      for(const [id,rule] of owners){
        let shortcut=row.links.get(id);
        if(!shortcut){
          shortcut={rule};
          shortcut.node=button(row.shortcuts,rule.name,()=>showRule(shortcut.rule,timer));
          row.links.set(id,shortcut);
        }else shortcut.rule=rule;
        if(shortcut.node.textContent!==rule.name)shortcut.node.textContent=rule.name;
        const jumpLabel='Zu '+rule.name+' · '+name;
        if(shortcut.node.getAttribute('aria-label')!==jumpLabel)shortcut.node.setAttribute('aria-label',jumpLabel);
      }
      for(const [id,shortcut] of row.links)if(!owners.has(id)){shortcut.node.remove();row.links.delete(id);}
      const raw=latestStates[timer].attributes?.finishes_at;
      const stamp=typeof raw==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(raw)?Date.parse(raw):NaN;
      const iso=Number.isFinite(stamp)?new Date(stamp).toISOString():null;
      if(row.stamp!==iso){
        row.stamp=iso;
        if(iso){
          const date=elem('time','',timerTime.format(stamp));date.dateTime=iso;
          row.end.replaceChildren(' · Gemeldetes Ende: ',date);
        }else row.end.textContent=' · Endzeit nicht gemeldet';
      }
    }
    for(const [key,row] of liveRows)if(!keep.has(key)){row.li.remove();liveRows.delete(key);}
    activity.hidden=liveRows.size===0;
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
  const updateSensors=states=>{
    latestStates=states;
    refreshOverviewPresence();
    refreshTimerSummary(true);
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
    showConfiguredRule(anchor,entity){
      if(zone?.key!==anchor)return false;
      const matches=rules.filter(rule=>rule.entity===entity);
      if(matches.length!==1)return false;
      receipt=null;scene?.setVerifiedRoute(null);showRule(matches[0]);return true;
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
    clearRun(){
      const hadRule=!!selected&&receipt?.anchor===zone?.key&&receipt?.run?.rule===selected.entity;
      receipt=null;scene?.setVerifiedRoute(null);
      if(hadRule&&!selectedSensor)drawLevel(false);else highlight();
    },
    showTopology(anchor,sources,targets){scene?.setConfiguredRoute(anchor,sources,targets);},
    clearTopology(){scene?.setConfiguredRoute(null);},
    dispose(){clearPulses();scene?.destroy();detachStyle();view.remove();},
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
