import {BrainScene} from './brain-scene-v5.js';
/* Native-panel adapter. Read-only workspace projection; no HA/service object. */
export function mountNativeBrain(host, rows, {onSelect,onDrill,onSensorDetail,memberName}) {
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
  const view=elem('section','brain-galaxy brain-panel'), title=elem('h2','','3D-Brain · Habituszonen');
  const status=elem('p','','Habituszonen aus Home Assistant');
  const camera=elem('div','brain-camera');camera.setAttribute('aria-label','Kamera bedienen');
  for(const [action,label] of [['ArrowLeft','Links drehen'],['ArrowRight','Rechts drehen'],['+','Heranzoomen'],['-','Herauszoomen'],['reset','Ansicht zurücksetzen']]){
    const button=elem('button','secondary',label);button.type='button';button.dataset.camera=action;camera.append(button);
  }
  const stage=elem('div','brain-figure');stage.tabIndex=0;stage.setAttribute('aria-label','Räumliche Ansicht der Habituszonen');
  const svg=doc.createElementNS(svgNS,'svg');svg.setAttribute('class','brain-drawing');svg.setAttribute('aria-hidden','true');
  const objects=doc.createElementNS(svgNS,'g');objects.setAttribute('class','brain-objects');svg.append(objects);
  const regions=elem('div','native-brain-markers'), list=elem('ul','native-brain-list');
  const index=elem('details','brain-index');
  const indexTitle=elem('summary','','Elemente der Karte');
  index.append(indexTitle,list);
  const legend=elem('ul','brain-legend');
  legend.setAttribute('aria-label','Legende der Karte');
  for(const [kind,label] of [['configured','Konfiguriert'],['pulse','Sensorimpuls'],['verified','Bestätigter Regelweg'],['target','Ziel aus Regelspur']]){
    const item=elem('li','brain-legend-'+kind,label);legend.append(item);
  }
  const crumbs=elem('nav','native-brain-crumbs');crumbs.setAttribute('aria-label','Brain-Zoomstufe');
  const controls=elem('div',''), instructions=elem('p',''), detail=elem('section','');
  const stepPageSize=8;
  let scene, zone=null, rules=[], sensors=[], selected=null, selectedSensor=null, page=0, sensorPage=0, stepPage=0,
    receipt=null, links=null, traceTargets=[], currentNodes=[], previous=new Map(), latestStates=null;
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
  };
  const source=(row,rule)=>({key:row.entity||rule.entity+':'+row.kind,kind:'input',
    label:row.entity?memberName(row.entity):virtual[row.kind]||'Anderer Auslöser'});
  const graph=(batch,detail,extraInputs)=>{
    const nodes=new Map(),edges=[],traceTargets=[];
    const put=node=>{if(!nodes.has(node.key)||node.verifiedTarget)nodes.set(node.key,node);return node.key;};
    const run=detail&&receipt?.anchor===zone?.key&&receipt.run?.rule===selected?.entity?receipt.run:null;
    for(const sensor of extraInputs)put({key:sensor.entity,kind:'input',label:sensor.name});
    for(const rule of batch){
      put({key:rule.entity,kind:'rule',label:rule.name,open:detail?null:()=>showRule(rule)});
      const sources=(rule.sources??[]).slice();
      if(run?.input)sources.sort((a,b)=>Number(b.entity===run.input)-Number(a.entity===run.input));
      for(const row of sources.slice(0,8))edges.push([put(source(row,rule)),rule.entity]);
      if(detail&&rule.steps?.length){
        const stepOffset=stepPage*stepPageSize;
        for(const [index,step] of rule.steps.slice(stepOffset,stepOffset+stepPageSize).entries()){
          const key='branch:'+step.path;
          put({key,kind:'branch',label:'Regelschritt '+(stepOffset+index+1)});
          edges.push([rule.entity,key]);
          const configured=step.targets.slice(0,8);
          const confirmed=receipt?.anchor===zone?.key&&receipt.run?.rule===rule.entity&&receipt.run.action_path===step.path?
            receipt.run.resolved_targets??[]:[];
          for(const entity of [...new Set([...confirmed,...configured])].slice(0,8)){
            const verifiedTarget=confirmed.includes(entity);
            const output=put({key:entity,kind:'output',verifiedTarget,label:memberName(entity)+(verifiedTarget?' · Ziel aus Regelspur':'')});
            edges.push([key,output]);
            if(confirmed.includes(entity))traceTargets.push([key,output]);
          }
        }
      }else for(const entity of (rule.targets||[]).slice(0,8))edges.push([rule.entity,put({key:entity,kind:'output',label:memberName(entity)})]);
    }
    const limited=[];
    for(const kind of ['input','rule','branch','output']){
      const members=[...nodes.values()].filter(node=>node.kind===kind);
      if(kind==='output')members.sort((a,b)=>Number(!!b.verifiedTarget)-Number(!!a.verifiedTarget));
      limited.push(...members.slice(0,8));
    }
    return {nodes:limited,links:edges,traceTargets};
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
    scene?.setSemanticGraph(links,{pairs,resolved:traceTargets,live:receipt?.live});
  };
  function reset(){
    clearPulses();
    regions.replaceChildren();list.replaceChildren();crumbs.replaceChildren();controls.replaceChildren();detail.replaceChildren();
    view.dataset.brainLevel=selectedSensor?'sensor':selected?'rule':zone?'zone':'overview';
    stage.hidden=camera.hidden=!!selectedSensor;
    detail.hidden=!selectedSensor;
    index.hidden=!!selectedSensor;legend.hidden=!!selectedSensor;
  }
  function showOverview(focus=false){
    zone=null;rules=[];sensors=[];selected=null;selectedSensor=null;links=null;currentNodes=[];reset();
    scene?.setSemanticGraph(null);
    crumb(true,'Gesamtübersicht',()=>{});
    indexTitle.textContent='Zonenliste und Bedienung';
    instructions.textContent='Wähle einen Punkt, um eine Zone zu erkunden.';
    for(const [index,row] of clean.entries()){
      const drill=()=>onDrill(row.key);
      marker({...row,open:drill},index);
      const li=elem('li','');button(li,row.label,()=>onSelect(row.key));
      button(li,'In '+row.label+' zoomen',drill);list.append(li);
    }
    scene?.setScope('P',true,false,true);
    if(focus)stage.focus();
  }
  function showZone(anchor, inventory, assigned=[], focus=true, preservePage=false){
    zone=clean.find(row=>row.key===anchor);if(!zone)return;
    const preferred=new Set(['°C','°F','%','lx','lux']);
    sensors=(Array.isArray(assigned)?assigned:[]).filter(row=>/^(sensor|binary_sensor)\.[a-z0-9_]+$/.test(row.entity))
      .sort((a,b)=>Number(preferred.has(b.unit))-Number(preferred.has(a.unit))||a.name.localeCompare(b.name,'de'));
    rules=inventory;selected=null;selectedSensor=null;if(!preservePage){page=0;sensorPage=0;}drawLevel(focus);
  }
  const verifiedStep=(rule,value=receipt)=>value?.anchor===zone?.key&&value.run?.rule===rule?.entity?
    (rule.steps??[]).findIndex(step=>step.path===value.run.action_path):-1;
  function showRule(rule){
    if(!zone||!rules.includes(rule))return;
    selected=rule;selectedSensor=null;stepPage=Math.floor(Math.max(0,verifiedStep(rule))/stepPageSize);drawLevel(true);
  }
  function showSensor(item){
    selectedSensor=item;reset();currentNodes=[];links=null;
    scene?.setSemanticGraph(null);
    crumb(false,'Gesamtübersicht',()=>showOverview(true));
    crumb(false,zone.label,()=>showZone(zone.key,rules,sensors,true,true));
    if(selected)crumb(false,selected.name,()=>showRule(selected));
    crumb(true,item.name,()=>{});
    instructions.textContent='Aktueller Wert und Aufzeichnungen aus Home Assistant.';
    const heading=elem('h3','',item.name);heading.tabIndex=-1;detail.append(heading);heading.focus();
    onSensorDetail(zone.key,item,detail);
  }
  function drawLevel(focus){
    reset();
    crumb(false,'Gesamtübersicht',()=>showOverview(true));
    crumb(!selected,zone.label,()=>showZone(zone.key,rules,sensors,true,true));
    if(selected)crumb(true,selected.name,()=>{});
    indexTitle.textContent=selected?'Regelschritte und Ziele als Liste':'Sensoren und Regeln als Liste';
    instructions.textContent=selected?'Gestrichelt: konfiguriert. Grün: durch einen Lauf bestätigt. Kein Nachweis der Gerätewirkung.':
      'Wähle eine Automation für ihre Zweige und direkten Geräteziele.';
    button(controls,'Zone bedienen',()=>onSelect(zone.key));
    if(selected?.steps?.length>stepPageSize){
      const offset=stepPage*stepPageSize,total=selected.steps.length;
      const prev=button(controls,'Vorige Regelschritte',()=>{stepPage--;drawLevel(true);});
      const next=button(controls,'Weitere Regelschritte',()=>{stepPage++;drawLevel(true);});
      prev.disabled=stepPage===0;next.disabled=offset+stepPageSize>=total;
      controls.append(elem('p','',`Regelschritte ${offset+1}–${Math.min(offset+stepPageSize,total)} von ${total}`));
      const confirmed=verifiedStep(selected);
      if(confirmed>=0&&Math.floor(confirmed/stepPageSize)!==stepPage){
        const note=elem('p','','Der bestätigte Regelschritt liegt auf einer anderen Seite.');
        note.setAttribute('role','status');controls.append(note);
        button(controls,'Zum bestätigten Regelschritt',()=>{stepPage=Math.floor(confirmed/stepPageSize);drawLevel(true);});
      }
    }
    if(!selected&&rules.length>4){
      const prev=button(controls,'Vorige Automationen',()=>{page--;drawLevel(true);});
      const next=button(controls,'Weitere Automationen',()=>{page++;drawLevel(true);});
      prev.disabled=page===0;next.disabled=(page+1)*4>=rules.length;
    }
    if(!selected&&sensors.length>6){
      const prev=button(controls,'Vorige Sensoren',()=>{sensorPage--;drawLevel(true);});
      const next=button(controls,'Weitere Sensoren',()=>{sensorPage++;drawLevel(true);});
      prev.disabled=sensorPage===0;next.disabled=(sensorPage+1)*6>=sensors.length;
    }
    if(!rules.length)instructions.textContent='Keine bestätigte Automationszuordnung. Zugeordnete Sensoren bleiben sichtbar.';
    const built=graph(selected?[selected]:rules.slice(page*4,page*4+4),!!selected,
      selected?[]:sensors.slice(sensorPage*6,sensorPage*6+6));
    links=built.links;traceTargets=built.traceTargets;currentNodes=built.nodes.map(node=>{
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
        list.append(li);
      }
    }
    if(!selected){
      const extra=elem('p','',`Automationen ${rules.length?page*4+1:0}–${Math.min(rules.length,(page+1)*4)} von ${rules.length}`);
      controls.append(extra,elem('p','',`Sensoren ${sensors.length?sensorPage*6+1:0}–${Math.min(sensors.length,(sensorPage+1)*6)} von ${sensors.length}`));
    }
    scene?.setScope(null,true,false,false,selected?()=>showZone(zone.key,rules,sensors,true,true):()=>showOverview(true));
    highlight();
    if(latestStates)updateSensors(latestStates);
    if(focus)stage.focus();
  }
  regions.style.cssText='position:absolute;inset:0;pointer-events:none';
  let css='.brain-figure{position:relative;height:clamp(250px,60vw,430px);background:#101e32;border-radius:1rem;overflow:hidden;touch-action:none;margin:.7rem 0}.brain-drawing{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}.brain-camera{display:flex;flex-wrap:wrap;gap:.2rem}.brain-camera button{min-height:44px;font-size:.85rem;padding:.4rem .5rem}.brain-panel .brain-region{position:absolute;transform:translate(-50%,-50%);pointer-events:auto;min-width:44px;min-height:44px;margin:0;padding:0;background:transparent;color:transparent;font-size:0;box-shadow:none}.brain-region:after{content:attr(data-brain-marker);position:absolute;inset:50% auto auto 50%;transform:translate(-50%,-50%);border:1px solid #c6e5ff;border-radius:50%;height:22px;width:22px;display:grid;place-items:center;background:#284464;color:white;font-size:.72rem}.brain-cortex{fill:#294361;fill-opacity:.82;stroke:#8daccc;stroke-width:1.55}.brain-cortex-rim{fill:#294361;stroke:#7594b3;stroke-width:.7}.brain-cerebellum{fill:#182b45;stroke:#7897b8}.brain-fold{fill:none;stroke:#7897b8;stroke-opacity:.65}.native-brain-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr));gap:.25rem;list-style:none;padding:0}.native-brain-list button{font-size:.9rem;padding:.45rem .6rem;margin:0;min-height:44px}';
  css+='.brain-verified-edge{fill:none;stroke:#77f4a1;stroke-width:3}.brain-verified-input{fill:#63b7ff;stroke:#e1f4ff;stroke-width:1.5}.brain-verified-rule{fill:#77f4a1;stroke:#dcffe7;stroke-width:1.5}.brain-verified-live{filter:drop-shadow(0 0 6px #75efaa)}@media(prefers-reduced-motion:no-preference){.brain-verified-live .brain-verified-edge{animation:ps-confirmed-pulse 1.15s ease-out 3}@keyframes ps-confirmed-pulse{0%,100%{opacity:1}50%{opacity:.55}}}';
  css+='.brain-configured-edge{fill:none;stroke:#b1bfdb;stroke-width:1.75;stroke-dasharray:3 2}.brain-configured-rule,.brain-configured-input,.brain-configured-output{fill:#4c6088;stroke:#dbe5ff;stroke-width:1.25}';
  css+='.native-brain-crumbs{display:flex;flex-wrap:wrap;gap:.35rem}.native-brain-crumbs button{margin:0;padding:.4rem .7rem}.native-brain-crumbs [aria-current]{background:#12665d;color:white}.brain-panel .brain-region[data-node-type="rule"]:after{background:#54467e}.brain-panel .brain-region[data-node-type="branch"]:after{background:#564976}.brain-panel .brain-region[data-node-type="output"]:after{background:#415c53}.brain-panel .brain-region:focus-visible:after{outline:2px solid #fff;outline-offset:3px}';
  css+='.brain-live-input-pulse{fill:#63b7ff;stroke:#e1f4ff;stroke-width:3;filter:drop-shadow(0 0 7px #63b7ff)}.brain-panel .brain-region-live-input:after{background:#63b7ff;color:#081d37;box-shadow:0 0 14px 4px #63b7ff}';
  css+='.brain-panel [hidden]{display:none!important}';
  css+='.brain-resolved-target{fill:none;stroke:#ffd187;stroke-width:2.2;stroke-dasharray:3 2}';
  css+=`
    .brain-figure{height:clamp(280px,72vw,520px);border:1px solid #3d5979;background:radial-gradient(ellipse at 48% 43%,#24385a,#101a2d 78%);box-shadow:inset 0 0 0 1px #101929,0 6px 20px #0002}
    .brain-cortex{fill:#334d76;fill-opacity:.88;stroke:#9cb7dc;stroke-width:1.75}
    .brain-cortex-rim{fill:#203557;stroke:#536f96;stroke-width:.7}
    .brain-cerebellum{fill:#1b2c4a;stroke:#758fb3}
    .brain-fold,.brain-lobe-boundary{fill:none;stroke:#9cb9de;stroke-linecap:round;stroke-linejoin:round}
    .brain-fold{stroke-opacity:.55;stroke-width:1.15}
    .brain-lobe-boundary{stroke-opacity:.85;stroke-width:1.55}
    .brain-legend{display:flex;flex-wrap:wrap;gap:.45rem .8rem;margin:.5rem 0;padding:0;list-style:none;font-size:.81rem}
    .brain-legend li{display:flex;align-items:center;gap:.3rem}
    .brain-legend li::before{content:'';display:block;width:1em;border-top:3px solid #578675}
    .brain-legend .brain-legend-configured::before{border-top-style:dashed;border-color:#7892ae}
    .brain-legend .brain-legend-pulse::before{width:.68em;height:.68em;border:0;border-radius:50%;background:#358cda}
    .brain-legend .brain-legend-verified::before{border-color:#27855b}
    .brain-legend .brain-legend-target::before{border-top-style:dashed;border-color:#ac6c18}
    .brain-index{border-top:1px solid var(--divider-color,#8da4bc);margin-top:.7rem;padding-top:.45rem}
    .brain-index summary{min-height:44px;cursor:pointer;line-height:44px}
    .brain-camera{margin:.35rem 0}
  `;
  try{
    if(!('adoptedStyleSheets' in scope))throw Error('Constructible stylesheets unavailable');
    sheet=new doc.defaultView.CSSStyleSheet();
    sheet.replaceSync(css);
    scope.adoptedStyleSheets=[...scope.adoptedStyleSheets,sheet];
  }catch{sheet=null;}
  stage.append(svg,regions);view.append(title,status,crumbs,instructions,stage,legend,camera,controls,index,detail);host.replaceChildren(view);
  if(clean.length)try{if(!sheet)throw Error('Brain stylesheet unavailable');scene=new BrainScene(view,regions,()=>{stage.hidden=true;index.open=true;status.textContent='3D-Ansicht nicht verfügbar. Die Zonenliste bleibt nutzbar.';});showOverview();}
  catch{showOverview();stage.hidden=true;camera.hidden=true;index.open=true;status.textContent='3D-Ansicht nicht verfügbar. Die Zonenliste bleibt nutzbar.';}
  else{stage.hidden=true;camera.hidden=true;status.textContent='Keine bestätigten Habituszonen.';}
  const updateSensors=states=>{
    latestStates=states;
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

/* Native Recorder response is rendered locally; explicit missing values split the path. */
export function drawNativeSensorHistory(host, rows, entry, start, end) {
  const doc=host.ownerDocument, svg=(tag,attrs)=>{
    const node=doc.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
    return node;
  };
  if(!Array.isArray(rows)||rows.length>10000){
    host.textContent='Verlauf nicht verfügbar oder zu viele Werte für diese Ansicht.';return;
  }
  const points=rows.filter(row=>row&&Number.isFinite(row.lu)&&row.lu>=start&&row.lu<=end).map(row=>{
    const value=typeof row.s==='string'&&row.s.trim()?Number(row.s):NaN;
    return [row.lu, Number.isFinite(value)&&row.a?.unit_of_measurement===entry.unit?value:null];
  }).sort((a,b)=>a[0]-b[0]);
  const values=points.map(row=>row[1]).filter(value=>value!==null);
  if(!values.length){host.textContent='Keine Messwerte mit passender Einheit aufgezeichnet.';return;}
  const lo=Math.min(...values),hi=Math.max(...values), pad=Math.max((hi-lo)*.10,.01);
  const x=t=>14+292*(t-start)/(end-start),y=v=>94-74*(v-lo+pad)/(hi-lo+2*pad);
  const chart=svg('svg',{viewBox:'0 0 320 118',role:'img','aria-label':entry.name+' · Verlauf der letzten 24 Stunden',width:'100%'});
  let previous=false,d='';
  for(const [t,value] of points){
    if(value===null){previous=false;continue;}
    d+=(previous?'L':'M')+x(t)+' '+y(value)+' ';previous=true;
    const dot=svg('circle',{cx:x(t),cy:y(value),r:2.6,fill:'currentColor'});
    const title=svg('title',{});title.textContent=new Date(t*1000).toLocaleString('de-DE')+' · '+value+' '+entry.unit;
    dot.append(title);chart.append(dot);
  }
  chart.append(svg('path',{class:'brain-native-history-curve',d,fill:'none',stroke:'#299487','stroke-width':2.5}));
  const valuesText=doc.createElement('p');
  valuesText.textContent='Aufgezeichnete Spanne: '+lo+' bis '+hi+' '+entry.unit+' · fehlende Werte bleiben offen.';
  host.replaceChildren(chart,valuesText);
}
