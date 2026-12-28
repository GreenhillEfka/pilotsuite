/* Reconstructed stock-only map. It reuses the shipped camera; registry membership is not a causal graph. */
import {BrainScene} from './app-panel/brain-scene-v5.js';
import {zoneNavigationName,readStockHabitusInventory,stockBrightnessPct,stockSnapshotText,invalidStockReading,openStockOriginal,readStockLightHistory,readStockSensorHistory,directStockDeviceLayout,bindDirectStockMemberActions,directStockSharedMediaSwitchIds} from './stock-habitus-inventory.js';
import {mountStockMotionComparison} from './stock-brain-motion.js';
import {mountStockScenePreview} from './stock-scene-preview.js';
export {mountDirectStockMini};

export function stockBrainNodes(rows, anchor=null, model=globalThis.PilotSuiteWorkspaceModel){
  const zones=Array.isArray(rows)?rows:[];
  if(!anchor){
    const labels=model?.zoneNavigationLabels?.(zones.map(({id,name})=>({id,name})));
    const marker=zone=>({id:zone.id,name:labels?.get(zone.id)||zoneNavigationName(zone.name),state:zone.presence});
    return {scope:'overview',all:zones.map(marker),markers:zones.slice(0,30).map(marker)};
  }
  const zone=zones.find(row=>row.id===anchor);
  if(!zone)return {scope:'missing',all:[],markers:[]};
  const all=zone.members.map(({id,name,state,unit})=>({id,name,state,unit}));
  return {scope:'zone',all,markers:all.slice(0,30)};
}

// App-direct geometry projection only. The caller supplies one current, immutable
// Stock HA registry publication; no native receipt, storage or HA request is made here.
export function createDirectStockBrainAnatomy(publication,localCurrent){
  const unavailable=Object.freeze({volumeAtlasRequired:true});
  const own=(value,key)=>{const d=value&&Object.getOwnPropertyDescriptor(value,key);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;};
  const check=fn=>{try{return typeof fn==='function'&&fn()===true;}catch{return false;}};
  const roster=value=>{try{
    if(!value||typeof value!=='object'||Array.isArray(value)||!Object.isFrozen(value)||
       own(value,'status')!=='current'||own(value,'completeRoster')!==true)return null;
    const zones=own(value,'zones'),lease=own(value,'current');
    if(!Array.isArray(zones)||!Object.isFrozen(zones)||zones.length<1||zones.length>13||
       Reflect.ownKeys(zones).length!==zones.length+1||typeof lease!=='function')return null;
    const rows=[],anchors=new Set(),ids=new Set();
    for(let i=0;i<zones.length;i++){
      const row=own(zones,String(i)),anchor=own(row,'id'),id=own(row,'visual_id'),name=own(row,'name');
      if(!row||typeof row!=='object'||Array.isArray(row)||!Object.isFrozen(row)||
         typeof anchor!=='string'||!/^binary_sensor\.[a-z0-9_]{1,160}$/.test(anchor)||
         typeof id!=='string'||!/^registry:[a-f0-9]{32}$/.test(id)||
         typeof name!=='string'||!name.trim()||name.length>160||anchors.has(anchor)||ids.has(id))return null;
      anchors.add(anchor);ids.add(id);rows.push(Object.freeze({anchor,id}));
    }
    return {lease,rows:Object.freeze(rows)};
  }catch{return null;}};
  const admitted=roster(publication);
  let retired=false,preparation=0,selection=0,offered=null;
  const current=()=>{
    if(retired||!admitted)return false;
    if(!check(localCurrent)||!check(admitted.lease)||!check(localCurrent)){retired=true;offered=null;return false;}
    return true;
  };
  const clearSelection=()=>{selection++;};
  const retire=()=>{retired=true;preparation++;clearSelection();offered=null;};
  const prepareAnatomy=async({signal,isCurrent}={})=>{
    const epoch=++preparation;clearSelection();offered=null;
    const lease=()=>preparation===epoch&&current();
    const active=()=>lease()&&!signal?.aborted&&check(isCurrent)&&lease()&&!signal?.aborted;
    if(!active())return unavailable;
    try{
      const [metadata,slots,renderer]=await Promise.all([
        import('./app-panel/brain-anatomy-preferences-v1.js'),
        import('./app-panel/brain-anatomy-slots-v1.js'),
        import('./app-panel/brain-anatomy-renderer-v1.js')
      ]);
      if(!active())return unavailable;
      const segments=await metadata.loadBrainAnatomySegments({signal});
      if(!active())return unavailable;
      const visualIds=Object.freeze(admitted.rows.map(row=>row.id));
      const record=slots.reconcileZoneSlots(null,visualIds,segments);
      const assigned=admitted.rows.map(row=>[row.anchor,slots.readZoneSlot(record,row.id,segments)]);
      if(!assigned.every(([,row])=>row.assigned===true&&Number.isInteger(row.slot)&&row.slot>=0&&row.slot<13&&
         typeof row.color==='string'&&/^#[a-f0-9]{6}$/i.test(row.color))||
         new Set(assigned.map(([,row])=>row.slot)).size!==admitted.rows.length||!active())return unavailable;
      const palette=Object.freeze(assigned.map(([key,row])=>Object.freeze([key,row.color])));
      const presenceSlots=Object.freeze(assigned.map(([key,row])=>Object.freeze([key,row.slot])));
      const issueRoster=admitted.rows.length===13?renderer.issueVerifiedVolumeAtlasRoster:renderer.issueVerifiedVolumeAtlasPartition;
      const volumeAtlasToken=issueRoster({
        record,visualIds,presenceSlots,completeRoster:true,source:'browser-session',revision:null,isCurrent:lease
      });
      if(!volumeAtlasToken||!active())return unavailable;
      offered=Object.freeze({record,visualIds,palette,presenceSlots,source:'browser-session',revision:null,
        volumeRosterComplete:true,volumeAtlasRequired:true,overviewCurrent:lease,volumeAtlasToken,
        volumeAtlasBind:renderer.bindVolumeAtlasSelection});
      return offered;
    }catch{return unavailable;}
  };
  const selectedAnatomy=(fresh,anchor,selectedCurrent)=>{
    const prior=offered,epoch=++selection,next=roster(fresh);
    const valid=()=>selection===epoch&&offered===prior&&prior?.overviewCurrent()===true&&check(selectedCurrent)&&
      !!next&&next.lease===admitted?.lease&&next.rows.length===admitted.rows.length&&check(next.lease)&&next.rows.every(row=>
        admitted.rows.some(old=>old.anchor===row.anchor&&old.id===row.id))&&prior.overviewCurrent()===true;
    if(!valid())return null;
    const row=next.rows.find(row=>row.anchor===anchor),color=prior.palette.find(pair=>pair[0]===anchor);
    if(!row||!color)return null;
    const volumeAtlasToken=prior.volumeAtlasBind(prior.volumeAtlasToken,{record:prior.record,selectedVisualId:row.id,
      source:prior.source,revision:prior.revision,isCurrent:valid});
    return volumeAtlasToken&&valid()?Object.freeze({record:prior.record,selectedVisualId:row.id,selectedColor:color[1],
      source:prior.source,revision:prior.revision,volumeAtlasRequired:true,volumeAtlasToken}):null;
  };
  return Object.freeze({prepareAnatomy,selectedAnatomy,clearSelection,current,retire});
}

const watchMs=30000;
const scopedTypes=/^(?:binary_sensor|sensor|light)\./;
function watchedState(states,id){
  const row=Array.isArray(states)?states.find(candidate=>candidate?.entity_id===id):states?.[id];
  return row?.entity_id===id?row:null;
}
export function stockActivitySnapshot(states,id){
  const row=watchedState(states,id);
  if(!row)return null;
  const attr=row.attributes??{};
  const usable=!attr.restored&&!attr.assumed_state&&typeof row.state==='string'&&
    row.state.length<=96&&!['','unknown','unavailable'].includes(row.state);
  const state=usable?row.state:'unknown';
  const unit=typeof attr.unit_of_measurement==='string'?attr.unit_of_measurement.slice(0,16):'';
  const numeric=id.startsWith('sensor.')&&state!=='unknown'&&
    /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(state)&&Number.isFinite(Number(state))?state:null;
  const brightnessPct=id.startsWith('light.')&&state==='on'?stockBrightnessPct(attr.brightness):null;
  if(id.startsWith('binary_sensor.'))return ({on:'Ein',off:'Aus'})[state]??'Unbekannt';
  return stockSnapshotText({id,state,numeric,unit,brightnessPct,deviceClass:attr.device_class});
}

export function mountStockActivity(host,{facade,active,anchor,onMarker=()=>{},duration=watchMs}){
  const doc=host.ownerDocument,conn=facade?.connection;
  const e=(tag,text='')=>{const el=doc.createElement(tag);el.textContent=text;return el;};
  const section=e('section');
  section.setAttribute('aria-label','Momentane Zonenaktivität');
  const button=e('button','Zonenaktivität für 30 Sekunden beobachten');button.type='button';
  const note=e('p','Eine Momentaufnahme und neue Zustände der zum Start geprüften Zuordnungen. Keine Regelspur, keine Personenerkennung.');
  const status=e('p');status.setAttribute('role','status');
  const list=e('ul');list.setAttribute('aria-label','Aktuelle Zustände');
  section.append(button,note,status,list);host.replaceChildren(section);
  let generation=0,mode='idle',expiry=0,timer=null,scope=null,rows=new Map();
  const valid=()=>active()&&section.isConnected&&!doc.hidden&&conn?.connected===true;
  function stop(message='Beobachtung beendet.',invalidate=false){
    generation++;mode='idle';clearTimeout(timer);scope?.stop();scope=null;
    conn?.removeEventListener('stock-state-available',update);
    conn?.removeEventListener('disconnected',disconnect);
    doc.removeEventListener('visibilitychange',visibility);
    for(const id of rows.keys())onMarker(id,null,false,invalidate);
    rows.clear();list.replaceChildren();status.textContent=message;
    button.textContent='Zonenaktivität für 30 Sekunden beobachten';button.disabled=false;
  }
  function disconnect(){stop('Beobachtung beendet: Home Assistant ist getrennt.',true);}
  function visibility(){if(doc.hidden)stop('Beobachtung beendet: Seite nicht sichtbar.',true);}
  function update(event){
    if(!valid()){stop('Beobachtung nicht mehr aktuell.',true);return;}
    if(Date.now()>=expiry){stop();return;}
    const id=event.detail;if(!rows.has(id))return;
    const value=stockActivitySnapshot(facade.states,id);
    if(value===null){stop('Beobachtung beendet: Ein Eintrag ist nicht mehr lesbar.',true);return;}
    const entry=rows.get(id);
    if(entry.value===value)return;
    entry.value=value;
    entry.element.textContent=entry.name+' · '+value+' · gerade geändert';
    onMarker(id,value,true);
  }
  button.onclick=async()=>{
    if(mode!=='idle'){stop();return;}
    if(!valid())return;
    const attempt=++generation;mode='checking';status.textContent='Zuordnungen werden einmal geprüft …';
    button.textContent='Beobachtung abbrechen';
    conn.addEventListener('disconnected',disconnect);
    doc.addEventListener('visibilitychange',visibility);
    scope=facade.watchStockBrainScope?.(()=>stop('Beobachtung beendet: Zuordnungen wurden geändert.',true))??null;
    const guarded=scope&&await scope.ready.catch(()=>false);
    if(attempt!==generation)return;
    if(!guarded||!valid()){stop('Beobachtung nicht möglich: Änderungen an Zuordnungen können nicht überwacht werden.');return;}
    const fresh=await readStockHabitusInventory(facade,()=>valid()&&attempt===generation,anchor);
    if(attempt!==generation)return;
    const zone=fresh.selected&&fresh.zones.find(candidate=>candidate.id===anchor);
    if(!valid()||!zone){stop('Beobachtung nicht möglich: Zone nicht aktuell lesbar.');return;}
    const label=doc.defaultView?.PilotSuiteWorkspaceModel?.zoneNavigationLabels?.(fresh.zones.map(({id,name})=>({id,name})))?.get(anchor);
    const candidates=[{id:anchor,name:(label||zoneNavigationName(zone.name))+' · Präsenz'},...zone.members.filter(row=>scopedTypes.test(row.id))];
    if(candidates.length>64){stop('Beobachtung nicht möglich: mehr als 64 lesbare Zonenpunkte.');return;}
    for(const {id,name} of candidates){
      const value=stockActivitySnapshot(facade.states,id);
      if(value===null){stop('Beobachtung nicht möglich: Ein Eintrag ist nicht mehr lesbar.',true);return;}
      const element=e('li',name+' · '+value);list.append(element);
      rows.set(id,{name,value,element});onMarker(id,value,false);
    }
    mode='running';expiry=Date.now()+duration;
    status.textContent='Beobachtung läuft · nur für diese Zone.';
    button.textContent='Beobachtung stoppen';
    conn.addEventListener('stock-state-available',update);
    timer=setTimeout(()=>stop('30 Sekunden beendet. Aktuelle Zustände ausgeblendet.'),duration);
  };
  return ()=>{stop('');if(host.contains(section))host.replaceChildren();};
}

export function mountStockBrain(host,{facade,active=()=>true}={}){
  const doc=host.ownerDocument;
  const e=(tag,text='',cls='')=>{const el=doc.createElement(tag);el.className=cls;el.textContent=text;return el;};
  const button=(label,action)=>{const b=e('button',label);b.type='button';b.onclick=action;return b;};
  const pane=e('section','','stock-brain brain-panel'), title=e('h2','3D-Brain · Habitus-Zonen');
  const read=button('Habitus-Zonen aus Home Assistant lesen',()=>void load(anchor));
  const back=button('Zur Übersicht',()=>void load(null,{restore:true}));back.hidden=true;
  const desc=e('p','Symbolische Karte aus direkten Labels. Keine Regelspur, kein Grundriss, keine Steuerung.');
  const status=e('p');status.setAttribute('role','status');
  const view=e('div'), camera=e('div','','brain-camera');
  const stage=e('div','','brain-figure');stage.tabIndex=0;
  stage.setAttribute('aria-label','Räumliche Karte der Habitus-Zonen');
  stage.dataset.cameraZoom='anchored';stage.dataset.brainPrimaryViewport='';
  const zoomHelp=e('p','Maus oder Trackpad: Erst die Karte fokussieren, dann stufenlos zoomen. Mit zwei Fingern geht es direkt auf der Karte.','stock-brain-zoom-help');
  const helpId='ps-stock-brain-zoom-help';
  zoomHelp.id=helpId;stage.setAttribute('aria-describedby',helpId);
  const focusMap=button('Karte für Zoom fokussieren',()=>stage.focus({preventScroll:true}));
  camera.append(focusMap);
  for(const [code,label] of [['ArrowLeft','Links drehen'],['ArrowRight','Rechts drehen'],['+','Heranzoomen'],['-','Herauszoomen'],['reset','Ansicht zurücksetzen']]){
    const b=button(label,()=>{});b.dataset.camera=code;camera.append(b);
  }
  const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('class','brain-drawing');svg.setAttribute('aria-hidden','true');
  const layer=doc.createElementNS(svg.namespaceURI,'g');layer.setAttribute('class','brain-objects');svg.append(layer);
  const pins=e('div','','stock-brain-pins');pins.dataset.zoneHulls='symbolic';
  const legend=e('p'), list=e('ul');list.setAttribute('aria-label','Vollständige Liste');
  const inspection=e('section');
  inspection.setAttribute('aria-label','Ausgewählte Entität');inspection.hidden=true;
  const detail=e('p'),stateBasis=e('p'),handoff=e('div'),detailStatus=e('p');
  detail.setAttribute('role','status');detailStatus.setAttribute('role','status');
  inspection.append(detail,stateBasis,handoff,detailStatus);
  stage.append(svg,pins);view.append(zoomHelp,stage,camera);view.hidden=true;
  const motion=e('div'),scenePreview=e('div'),activity=e('div');pane.append(title,read,back,desc,status,view,legend,inspection,motion,list,activity,scenePreview);host.replaceChildren(pane);
  let scene, stopActivity, disposed=false, reading=false, anchor=null, failedMap=false, selection=0, historyPending=false, selectedPoint=null;
  const observedStates=new Map();
  let overviewReturn=null;
  const inLayer=(parent,id)=>[...parent.querySelectorAll('button')].find(button=>
    (parent===pins?button.dataset.brainKey:button.dataset.stockListKey)===id);
  const clearSelection=()=>{selection++;selectedPoint=null;inspection.hidden=true;detail.textContent=stateBasis.textContent=detailStatus.textContent='';handoff.replaceChildren();};
  const paintPoint=(value,watching,ended=false)=>{
    if(!selectedPoint)return;
    const prefix=watching?'Gemeldeter Live-Zustand':ended?'Letzte Momentaufnahme':'Momentaufnahme';
    detail.textContent=prefix+': '+selectedPoint.name+' · '+value;
    stateBasis.textContent=watching?'Aktualisiert nur während der geprüften Zonenbeobachtung. Keine Regelspur.':
      ended?'Beobachtung beendet. Dieser Stand wird nicht mehr aktualisiert.':
      'Stand beim Auswählen. Live-Änderungen gibt es nur während der geprüften Zonenbeobachtung.';
    selectedPoint.value=value;
  };
  const available=()=>!disposed&&pane.isConnected&&active();
  const failMap=()=>{failedMap=true;view.hidden=true;status.textContent='Karte nicht verfügbar. Die vollständige Liste bleibt nutzbar.';};
  const marks=new Map();
  function render(rows,next){
    const previous=anchor;anchor=next;
    const model=doc.defaultView?.PilotSuiteWorkspaceModel;
    const data=stockBrainNodes(rows,next,model);
    const mapped=rows.find(zone=>zone.id===next);
    const label=mapped&&model?.zoneNavigationLabels?.(rows.map(({id,name})=>({id,name})))?.get(next);
    let scopeLost=false;
    title.textContent=mapped?'3D-Brain · '+(label||zoneNavigationName(mapped.name)):'3D-Brain · Habitus-Zonen';
    read.textContent='Zuordnungen erneut prüfen';back.hidden=!mapped;
    list.replaceChildren();pins.replaceChildren();clearSelection();motion.replaceChildren();scenePreview.replaceChildren();
    if(!next&&rows.length>=2)mountStockMotionComparison(motion,{zones:rows,facade,active:available});
    if(mapped)mountStockScenePreview(scenePreview,{zone:mapped,facade,active:available});
    if(data.scope==='missing'){read.hidden=false;view.hidden=true;return;}
    status.textContent=data.all.length+(mapped?' direkte lesbare Mitglieder.':' lesbare Habitus-Zonen.');
    const explain=mapped?'Orange Umrandung: Zustand während der Beobachtung geändert. Keine Regelspur.':
      'Farben und Nummern unterscheiden Zonen; eine helle Kontur markiert gemeldete Anwesenheit.';
    legend.textContent=explain+(data.all.length>data.markers.length?
      ' Karte zeigt '+data.markers.length+' Einträge; die Liste ist vollständig.':'');
    const choose=(row,source)=>event=>{
      if(!available())return;
      if(!mapped){void load(row.id,{source,origin:event.currentTarget});return;}
      clearSelection();inspection.hidden=false;
      if(scopeLost){detail.textContent='Zuordnungen haben sich möglicherweise geändert. Prüfe sie erneut.';return;}
      const snapshot=stockActivitySnapshot(facade.states,row.id);
      if(snapshot===null){detail.textContent='Eintrag ist nicht mehr lesbar.';return;}
      selectedPoint={id:row.id,name:row.name,value:snapshot};
      const currentObservation=observedStates.get(row.id);
      paintPoint(currentObservation??snapshot,currentObservation!==undefined);
      const ticket=selection;
      const stillSelected=()=>available()&&!reading&&selection===ticket&&anchor===mapped.id;
      const sceneProof=snapshot==='Unbekannt'?null:mapped.members.find(member=>member.id===row.id)?.scenePreviewProof;
      const isLight=Boolean(sceneProof);
      const open=button(isLight?'In Home Assistant steuern':'Original in Home Assistant öffnen',async()=>{
        if(open.disabled||!stillSelected())return;
        open.disabled=true;detailStatus.textContent='Aktuelle Zuordnung wird geprüft …';
        const message=await openStockOriginal(doc,facade,stillSelected,mapped.id,row.id,sceneProof);
        if(stillSelected()){detailStatus.textContent=message;open.disabled=false;}
      });
      handoff.append(open,e('p',isLight
        ?'Öffnet das Original in einem neuen Tab. PilotSuite schaltet dieses Licht nicht.'
        :'Öffnet die Originaldetails. Hier wird nichts geschaltet.'));
      const member=mapped.members.find(candidate=>candidate.id===row.id);
      const isNumeric=member?.numeric!=null;
      if(row.id.startsWith('light.')||isNumeric){
        const panel=e('section');
        panel.setAttribute('aria-label','Verlauf: '+row.name);panel.hidden=true;
        const show=button('Verlauf ansehen',async()=>{
          if(!stillSelected())return;
          if(!panel.hidden){
            panel.hidden=true;panel.replaceChildren();
            show.setAttribute('aria-expanded','false');show.textContent='Verlauf ansehen';return;
          }
          if(historyPending){detailStatus.textContent='Eine vorherige Verlaufsabfrage wird noch beendet. Bitte erneut versuchen.';return;}
          historyPending=true;detailStatus.textContent='';
          panel.hidden=false;show.setAttribute('aria-expanded','true');show.textContent='Verlauf schließen';
          const result=e('p','Verlauf wird gelesen …');result.setAttribute('role','status');
          panel.replaceChildren(e('h3',row.name+' · Verlauf der letzten 2 Stunden'),result);
          const current=()=>stillSelected()&&!panel.hidden&&result.isConnected;
          try{
            const points=await (isNumeric?readStockSensorHistory:readStockLightHistory)(facade,current,mapped.id,row.id);
            if(!current())return;
            result.textContent=points===null?'Verlauf nicht verfügbar.':
              points.length===0?'Keine Recorder-Meldungen in diesem Zeitraum.':
              isNumeric?'Aufgezeichnete Rohwerte ohne historische Einheit. Lücken werden nicht aufgefüllt.':
                'Aufgezeichnete Lichtzustände. Keine Aussage über die Ursache.';
            if(!points?.length)return;
            const timeline=e('ol');const shown=points.slice(-120);
            if(shown.length!==points.length)panel.append(e('p','Die letzten '+shown.length+' von '+points.length+' Meldungen.'));
            for(const point of shown){
              const date=new Date(point.at),li=e('li'),time=e('time',date.toLocaleString('de-DE'));
              time.dateTime=date.toISOString();
              li.append(time,doc.createTextNode(' · '+((isNumeric?point.value:({on:'Ein',off:'Aus'})[point.state])??'Lücke')));
              timeline.append(li);
            }
            panel.append(timeline);
          }finally{historyPending=false;}
        });
        show.setAttribute('aria-expanded','false');
        handoff.append(show,panel);
      }
    };
    for(const [i,row] of data.markers.entries()){
      const b=button(row.name,choose(row,'pin'));b.className='brain-region';b.title=row.name;
      b.dataset.brainKey=row.id;b.dataset.brainMarker=String(i+1);
      if(!mapped)b.dataset.zonePresence=row.state;
      pins.append(b);
    }
    for(const [i,row] of data.all.entries()){
      const li=e('li'),entry=button((i<data.markers.length?(i+1)+' · ':'')+row.name,choose(row,'list'));
      entry.dataset.stockListKey=row.id;li.append(entry);list.append(li);
    }
    if(mapped)stopActivity=mountStockActivity(activity,{facade,anchor:mapped.id,active:available,
      onMarker(id,value,changed,invalidate){
        if(invalidate)scopeLost=true;
        if(value===null)observedStates.delete(id);else observedStates.set(id,value);
        if(selectedPoint?.id===id){
          if(invalidate){
            clearSelection();inspection.hidden=false;
            detail.textContent='Zustand nicht mehr verfügbar. Prüfe zuerst die Zuordnungen erneut.';
          }else if(value===null)paintPoint(selectedPoint.value,false,true);
          else paintPoint(value,true);
        }
        const marker=[...pins.children].find(node=>node.dataset.brainKey===id);
        if(!marker)return;
        marker.toggleAttribute('data-stock-state-changed',changed===true);
        marker.textContent=marker.title+(value===null?'':' · '+value+(changed?' · geändert':''));
      }});
    if(failedMap)return;
    const prior=scene?{...scene.camera}:null;
    const registered=next&&scene?.zoomTransfer?.key===next?next:null;
    const saved=marks.get(next);
    if(!scene)try{
      view.hidden=false;scene=new BrainScene(view,pins,failMap);
    }catch{failMap();return;}
    if(prior&&previous!==next){marks.set(previous,prior);if(marks.size>31)marks.delete(marks.keys().next().value);}
    if(!registered&&saved&&previous!==next){scene.cancelGesture();scene.camera={...saved};}
    view.hidden=false;
    scene.setScope(mapped?'Z':'P',!prior,false,!mapped,mapped?()=>void load(null):null,registered);
  }
  async function load(next,{source=null,origin=null,restore=false}={}){
    if(reading||!available())return;
    const originFocused=!!origin&&origin===doc.activeElement;
    const formerAnchor=anchor;
    const knownFocus=doc.activeElement;
    const focusRemained=()=>doc.activeElement===knownFocus||doc.activeElement===doc.body;
    clearSelection();stopActivity?.();stopActivity=null;
    reading=true;status.textContent='Direkte Zuordnungen werden erneut gelesen …';read.disabled=back.disabled=true;
    try{
      const data=await readStockHabitusInventory(facade,available,next);
      if(!available())return;
      if(data.status!=='current'||(next&&!data.selected)){
        anchor=null;list.replaceChildren();pins.replaceChildren();clearSelection();motion.replaceChildren();scenePreview.replaceChildren();
        view.hidden=true;read.hidden=false;back.hidden=true;
        status.textContent='Karte nicht bestätigt. Kein früherer Bestand angezeigt.';
        if(scene)scene.cancelGesture();return;
      }
      const canMoveFocus=focusRemained();
      render(data.zones,next);
      if(!formerAnchor&&next&&source){
        overviewReturn={id:next,source};
        if(originFocused&&canMoveFocus)(view.hidden?back:stage).focus({preventScroll:true});
      }else if(formerAnchor&&!next&&restore&&canMoveFocus){
        const id=overviewReturn?.id??formerAnchor;
        const pin=inLayer(pins,id),entry=inLayer(list,id);
        const point=overviewReturn?.source==='pin'&&pin&&!pin.hidden?pin:entry;
        (point??(view.hidden?read:stage)).focus({preventScroll:true});
      }
    }finally{reading=false;read.disabled=back.disabled=false;}
  }
  return ()=>{disposed=true;stopActivity?.();scene?.destroy();if(host.contains(pane))host.replaceChildren();};
}


// The main App uses the shipped Brain renderer with the same direct, local
// Stock HA publication as its zone inventory. No native protocol, second
// registry read or inferred causal path enters this presentation.
export function mountDirectStockBrain(host,{facade,active=()=>true,selectedAnchor=null,onSelect=()=>{},onLocation=()=>{},
  canReadSelectedFacts=null,readSelectedFacts=null,readSelectedTrace=null,readMotionOverview=null,
  canReadOverviewFacts=null,readOverviewFacts=null,readOverviewTrace=null,takeInitialCameraPose=null}={}){
  const doc=host.ownerDocument,parent=host.parentNode,root=host.getRootNode(),ancestry=[];
  for(let node=host;node;node=node.parentNode??node.host)if(node.parentNode)ancestry.push([node,node.parentNode]);
  const element=(tag,text='')=>{const el=doc.createElement(tag);el.textContent=text;return el;};
  const pane=element('section'),status=element('p'),surface=element('div'),detail=element('section'),ruleReadout=element('section');
  pane.className='ps-stock-brain-workspace';
  status.setAttribute('role','status');surface.className='ps-stock-brain-renderer';
  detail.className='ps-stock-brain-info';detail.hidden=true;
  detail.setAttribute('aria-label','Direkt zugeordnete Entität');
  ruleReadout.hidden=true;ruleReadout.setAttribute('aria-label','Direkt gelesene Regelspur');

  // Optional owner callback, no read on overview mount/disclosure alone.
  const motionReadout=typeof readMotionOverview==='function'?element('details'):null,
    motionSlot=motionReadout?element('div'):null,
    motionButton=motionReadout?element('button','Bewegungsfolgen lesen · 6 Std.'):null,
    motionStatus=motionReadout?element('p'):null,motionCoverage=motionReadout?element('p'):null,motionPairs=motionReadout?element('ul'):null;
  if(motionReadout){
    motionSlot.hidden=motionReadout.hidden=true;motionSlot.className='stock-brain';motionReadout.className='stock-motion-directions';
    motionSlot.append(motionReadout);
    motionButton.type='button';motionButton.disabled=true;
    motionStatus.setAttribute('role','status');motionCoverage.hidden=true;motionPairs.hidden=true;
    motionPairs.className='stock-motion-direction-pairs';motionPairs.setAttribute('aria-label','Beobachtete Folgen je Richtung');
    motionReadout.append(element('summary','Wegkarte · Beobachtete Sensorfolgen'),
      element('p','Sechs Stunden: beim Lesen aktuell eindeutig zugeordnete, lokal als relevant markierte Bewegungseingänge werden geprüft. Gezählt werden beobachtete Sensorfolgen innerhalb von 45 Sekunden. Keine Wege von Personen, keine Live- oder Regelverbindungen, keine bestätigte historische Geräteidentität und kein automatisches Lernen oder Schalten.'),
      motionButton,motionStatus,motionCoverage,motionPairs);
    motionButton.onclick=event=>void openMotion(event);
    motionReadout.ontoggle=()=>{if(!motionReadout.open)retireMotion();else syncMotionInvitation();};
  }
  // One explicit overview rule; never a registry-wide read or monitor.
  const overviewRuleBox=typeof canReadOverviewFacts==='function'&&typeof readOverviewFacts==='function'?element('details'):null,
    overviewRuleChoice=overviewRuleBox?element('select'):null,overviewRuleButton=overviewRuleBox?element('button','Regelpfad prüfen'):null,
    overviewRuleStatus=overviewRuleBox?element('p'):null,overviewRuleResult=overviewRuleBox?element('div'):null;
  if(overviewRuleBox){
    overviewRuleBox.hidden=true;overviewRuleBox.className='stock-brain';overviewRuleBox.setAttribute('data-stock-overview-rule','');
    overviewRuleChoice.setAttribute('data-stock-overview-rule-choice','');overviewRuleResult.setAttribute('data-stock-overview-rule-result','');
    overviewRuleChoice.setAttribute('aria-label','Eine Regel für die Brain-Übersicht auswählen');
    overviewRuleButton.type='button';overviewRuleButton.disabled=true;overviewRuleStatus.setAttribute('role','status');
    overviewRuleBox.append(element('summary','Regelverbindungen · ausgewählte Regel'),
      element('p','Eine ausgewählte Regel und ihre beim Lesen belegte Zonenverbindung. Keine laufende oder vollständige Regelüberwachung.'),
      overviewRuleChoice,overviewRuleButton,overviewRuleStatus,overviewRuleResult);
    overviewRuleChoice.onchange=()=>{retireOverviewRule('');syncOverviewRuleInvitation(lastPublication);};
    overviewRuleBox.ontoggle=()=>{if(!overviewRuleBox.open)retireOverviewRule('');syncOverviewRuleInvitation(lastPublication);};
    overviewRuleButton.onclick=event=>void openOverviewRule(event);
  }
  pane.append(status,surface);if(motionSlot)pane.append(motionSlot);if(overviewRuleBox)pane.append(overviewRuleBox);pane.append(ruleReadout,detail);host.replaceChildren(pane);
  let disposed=false,withdrawn=false,stopQueued=false,brain=null,watch=null,observer=null,anatomy=null,rendererView=null;
  let levelEpoch=0;const openerBindings=new WeakMap(),retiredOpeners=new WeakSet();
  let cameraClaim=null,cameraPoisoned=false,overviewActivityBaseline=null,overviewActivityEpoch=0;
  let admitted=null,lastPublication=null,signature=null,selected=null,inspection=null,sensorRead=null,click=null,initialSelection=null,ruleTicket=null;
  let deviceAnatomyRenewal=null;
  let motionTicket=null,motionFlight=null,motionEligibleLast=null,motionSurfaceRetired=false;
  let overviewRuleTicket=null,overviewRuleFlight=null,overviewRuleSurfaceRetired=false,overviewRuleReading=false,overviewRuleChoices=null,overviewRuleProbe=null;
  const initialInputs=['pointerdown','wheel','keydown','touchstart','gesturestart','click'];
  const check=fn=>{try{return fn()===true;}catch{return false;}};
  const owns=()=>host.ownerDocument===doc&&host.parentNode===parent&&host.getRootNode()===root&&host.isConnected&&
    pane.parentNode===host&&pane.isConnected&&surface.parentNode===pane&&detail.parentNode===pane&&ruleReadout.parentNode===pane&&
    (!overviewRuleBox||overviewRuleBox.parentNode===pane&&overviewRuleBox.ownerDocument===doc&&overviewRuleBox.isConnected)&&
    (!motionReadout||motionSlot.parentNode===pane&&motionSlot.ownerDocument===doc&&motionSlot.isConnected&&motionReadout.parentNode===motionSlot&&motionReadout.ownerDocument===doc&&motionReadout.isConnected)&&
    (!rendererView||rendererView.parentNode===surface&&surface.firstElementChild===rendererView&&surface.children.length===1&&rendererView.ownerDocument===doc&&rendererView.isConnected)&&
    ancestry.every(([node,owner])=>node.parentNode===owner);
  const local=()=>!disposed&&owns()&&!host.hidden&&!pane.hidden&&!surface.hidden&&ancestry.every(([node])=>node.hidden!==true)&&!doc.hidden&&doc.visibilityState!=='hidden'&&
    facade?.panelContract?.mode==='stock'&&facade.panelContract.appDirect===true&&
    facade.connection?.connected===true&&check(active);
  const own=(object,key)=>{const d=object&&Object.getOwnPropertyDescriptor(object,key);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;};
  // Presentation support only; the same detached owner mount still
  // decides whether this exact current numeric sensor may read History.
  const sensorHistoryMount=own(facade,'directStockSensorHistory')===true?own(facade,'mountDirectStockControl'):null;
  const dense=value=>Array.isArray(value)&&Object.isFrozen(value)&&Reflect.ownKeys(value).length===value.length+1&&
    Array.from({length:value.length},(_,i)=>own(value,String(i))).every(row=>row!==undefined);
  const idPattern=/^[a-z0-9_]+\.[a-z0-9_]+$/;
  // The inventory has already validated this one zone's owner-projected
  // physical grouping. Only use plans this existing renderer can represent
  // exactly. Direct stock covers keep their registry identity for the
  // existing local Original detail, never a native cover revision.
  // Never claim an incomplete subset as a complete physical grouping.
  function devicePresentation(zone,complete){return directBrainDevicePresentation(zone,complete);}
  // Roster identity, never values, is frozen for this camera scope. Shared
  // entities keep their exact IDs and separate memberships, not fake devices.
  function roster(value){return directBrainRoster(value);}
  function deny(){
    if(withdrawn||disposed)return;withdrawn=true;clearOverviewActivity();
    // Do not tear down the renderer from inside its synchronous current
    // callbacks. All callbacks fail closed now, then the one owner is retired.
    if(!stopQueued){stopQueued=true;queueMicrotask(()=>retire());}
  }
  function current(){
    if(withdrawn||disposed)return false;
    drainPhysical();if(withdrawn||disposed)return false;
    if(!check(local)||!admitted||!check(admitted.current)||!check(local)){deny();return false;}
    return true;
  }
  function fresh(){
    if(!current())return null;
    try{
      const value=facade.readDirectStockPublication();
      if(value?.current===admitted.current&&roster(value)===signature&&check(value.current)&&current()){
        // An existing delivered/fresh publication is also an observation
        // while the static atlas is loading. Do not rely on its renderer
        // callback sampling the changed unit before a later restoration.
        const renewal=deviceAnatomyRenewal;
        if(renewal&&(selected!==renewal.ticket||memberIn(value,renewal.anchor,renewal.entity)?.unit!==renewal.unit))deviceAnatomyRenewal=null;
        lastPublication=value;return value;
      }
    }catch{}
    deny();return null;
  }
  // This physical witness is for retirement copy only. Unlike owns(),
  // it does not depend on the terminal renderer node still being attached.
  // Never authorize an action or re-admit a former owner with this check.
  const ownsRetirementCopy=()=>host.ownerDocument===doc&&host.parentNode===parent&&host.getRootNode()===root&&host.isConnected&&
    host.firstElementChild===pane&&host.children.length===1&&pane.parentNode===host&&pane.isConnected&&
    pane.firstElementChild===status&&status.parentNode===pane&&status.ownerDocument===doc&&status.getRootNode()===root&&status.isConnected&&
    surface.parentNode===pane&&surface.ownerDocument===doc&&surface.isConnected&&ancestry.every(([node,owner])=>node.parentNode===owner);
  function retire(){
    if(disposed)return;
    const copyOwned=owns()&&ownsRetirementCopy()&&surface.children.length===(rendererView?1:0);
    disposed=true;withdrawn=true;selected=null;deviceAnatomyRenewal=null;click=null;clearOverviewActivity();
    retireInitial();closeDetail();retireRule(false);retireMotion();retireOverviewRule('');retireSensorRead();observer?.disconnect();observer=null;
    pane.removeEventListener('click',rememberClick,true);doc.removeEventListener('visibilitychange',visibility);
    doc.defaultView?.removeEventListener('pagehide',pagehide);
    const oldWatch=watch;watch=null;try{oldWatch?.stop();}catch{}
    anatomy?.retire();const oldBrain=brain;brain=null;
    const beforeDispose=copyOwned&&owns()&&ownsRetirementCopy()&&surface.children.length===(rendererView?1:0);
    try{oldBrain?.dispose();}catch{}
    // The existing renderer removes its own view on dispose. Accept only
    // that exact terminal change, not a moved view or replacement content.
    const retained=owns(),copyAfterDispose=beforeDispose&&ownsRetirementCopy()&&
      (retained&&surface.children.length===(rendererView?1:0)||
      !!rendererView&&!rendererView.parentNode&&!rendererView.isConnected&&surface.children.length===0);
    if(retained)surface.replaceChildren();
    if(copyAfterDispose&&ownsRetirementCopy()&&surface.children.length===0)
      status.textContent='Aktuelle Brain-Zuordnung nicht mehr verfügbar. Kein früherer Bestand angezeigt.';
  }
  function visibility(){if(!check(local))deny();}
  function pagehide(){deny();}
  // Capture and target can straddle a microtask checkpoint. Keep focus separate from zone navigation.
  const focusClicks=new WeakMap();
  function rememberClick(event){
    if(event.isTrusted!==true||!current())return;
    const focused=doc.activeElement;
    if(focused&&surface.contains(focused)&&exactClick(event,focused))focusClicks.set(focused,event);
    click=event;queueMicrotask(()=>{if(click===event)click=null;});
  }
  const exactClick=(event,opener)=>event?.isTrusted===true&&event.eventPhase!==0&&
    typeof event.composedPath==='function'&&opener?.isConnected&&pane.contains(opener)&&event.composedPath().includes(opener);
  const selectedCurrent=anchor=>{
    const ticket=selected;
    return !!ticket&&ticket.anchor===anchor&&current()&&(!ticket.grouped||!!fresh()&&selected===ticket);
  };
  const zoneIn=(publication,anchor)=>publication?.zones.find(row=>row.id===anchor)??null;
  const memberIn=(publication,anchor,entity)=>zoneIn(publication,anchor)?.members.find(row=>row.id===entity)??null;
  const selectedMember=entity=>selectedCurrent(selected?.anchor)?memberIn(fresh(),selected.anchor,entity):null;
  const labelsFor=publication=>directBrainZoneLabels(doc,publication);
  let zoneLabels,memberLabelBasis=null;
  // Same bundled label-only helper used by the direct Zone inventory.
  // Never look up a foreign zone or use a display label as an entity key.
  const labelLayout=own(doc.defaultView,'PilotSuiteNativeHabitusLayout'),labelMembers=own(labelLayout,'memberLabels');
  function selectedMemberLabels(zone){
    if(!zone)return null;
    const available=typeof labelMembers==='function'&&own(doc.defaultView,'PilotSuiteNativeHabitusLayout')===labelLayout&&
      own(labelLayout,'memberLabels')===labelMembers;
    if(memberLabelBasis?.zone===zone&&memberLabelBasis.available===available)return memberLabelBasis.names;
    const names=new Map(zone.members.map(member=>[member.id,member.name]));
    if(available)try{
      const table=Reflect.apply(labelMembers,labelLayout,[zone.members]);
      if(table instanceof Map)for(const id of names.keys()){
        const label=Map.prototype.get.call(table,id);
        if(typeof label==='string'&&label.trim()&&label.length<=512)names.set(id,label);
      }
    }catch{}
    memberLabelBasis={zone,available,names};return names;
  }
  function memberName(entity){
    // Renderer label callbacks are presentation-only. Repeated marker layout
    // must not resample the entire registry; actions recheck fresh() below.
    if(withdrawn||disposed)return entity;
    if(selected&&entity!==selected.anchor)return selectedMemberLabels(zoneIn(lastPublication,selected.anchor))?.get(entity)??entity;
    return zoneLabels?.get(entity)??zoneNavigationName(zoneIn(lastPublication,entity)?.name)??entity;
  }
  function stopCameraInspection(ticket){
    const camera=ticket?.camera;if(!camera)return;
    ticket.camera=null;camera.retired=true;
    try{camera.observer?.disconnect();}catch{}camera.observer=null;
    const actions=camera.actions;camera.actions=null;
    try{actions?.stop();}catch{cameraPoisoned=true;}
    if(cameraClaim?.camera===camera){cameraClaim=null;cameraPoisoned=true;}
  }
  function clearSharedNote(ticket){
    const note=ticket?.sharedNote;
    if(note){note.textContent='';note.remove();}
    if(ticket)ticket.sharedNote=null;
  }
  function paintSharedNote(ticket,publication){
    if(!ticket.entity.startsWith('media_player.')&&!ticket.entity.startsWith('switch.'))return;
    if(ticket.sharedNote&&ticket.sharedNote.parentNode!==ticket.body){clearSharedNote(ticket);ticket.sharedNoteRetired=true;}
    if(ticket.sharedNoteRetired||!detailBasis(ticket)||!current()||!directStockSharedMediaSwitchIds(publication).includes(ticket.entity)){clearSharedNote(ticket);return;}
    if(!ticket.sharedNote&&ticket.close.parentNode===ticket.body){
      const note=element('p','In mehreren Zonen genutzt');
      note.setAttribute('data-ps-stock-shared-membership','true');ticket.body.insertBefore(note,ticket.close);ticket.sharedNote=note;
    }
  }
  function clearPassiveReadings(ticket){
    clearSharedNote(ticket);
    const list=ticket?.readings;if(!list)return;
    list.hidden=true;if(list.children.length)list.replaceChildren();ticket.readingKey=null;
  }
  function retireSensorHistory(read=sensorRead){
    if(!read||!read.selectedHistory)return;
    read.selectedHistory=false;
    const history=read.history;read.history=null;
    if(history?.ownerDocument===doc)history.remove();
  }
  function retireSensorRead(){
    const read=sensorRead;sensorRead=null;
    if(!read)return;read.retired=true;retireSensorHistory(read);
  }
  function sensorReadPhysical(read){
    try{return sensorRead===read&&read.selectedHistory&&!read.retired&&selected===read.ticket&&levelEpoch===read.level&&
      rendererView?.dataset.brainLevel==='sensor'&&read.slot.ownerDocument===doc&&read.slot.getRootNode()===root&&
      read.slot.isConnected&&surface.contains(read.slot)&&read.node.parentNode===read.slot&&
      read.edges.every(([node,parent])=>node.ownerDocument===doc&&node.parentNode===parent&&!node.hidden&&!node.inert&&node.getAttribute('aria-hidden')!=='true')&&
      (!read.history||read.history.parentNode===read.slot&&read.history.ownerDocument===doc&&read.history.isConnected)&&
      own(facade,'directStockSensorHistory')===true&&own(facade,'mountDirectStockControl')===sensorHistoryMount;
    }catch{return false;}
  }
  function selectedSensorReadCurrent(read){
    drainPhysical();
    if(sensorReadPhysical(read)){
      const value=fresh();
      if(value?.completeRoster===true&&memberIn(value,read.ticket.anchor,read.entity)&&sensorReadPhysical(read))return true;
    }
    if(sensorRead===read&&read.selectedHistory)retireSensorRead();
    return false;
  }
  function finishDetailPresentation(ticket,restore=false){
    const presentation=ticket?.presentation;if(!presentation)return;
    ticket.presentation=null;
    try{if(restore)presentation.closed();else presentation.cancel();}catch{}
  }
  function closeDetail(restoreTicket=null){
    const old=inspection;inspection=null;
    if(old){
      old.retired=true;if(old.binding)old.binding.retired=true;clearPassiveReadings(old);stopCameraInspection(old);
      finishDetailPresentation(old,restoreTicket===old);
    }
    detail.hidden=true;detail.replaceChildren();
  }
  function retireInspection(ticket){
    if(!ticket||ticket.retired)return;
    ticket.retired=true;if(ticket.binding)ticket.binding.retired=true;clearPassiveReadings(ticket);stopCameraInspection(ticket);
    finishDetailPresentation(ticket);
    queueMicrotask(()=>{if(inspection===ticket)closeDetail();});
  }
  const inside=(node,child)=>!!node&&!!child&&(node===child||typeof node.contains==='function'&&node.contains(child));
  function physicalChanges(records){
    const observed=inspection,actions=observed?.camera?.actions;
    if(typeof actions?.observePhysical==='function'&&!actions.observePhysical(records))retireInspection(observed);
    const owned=new Set([host,pane,surface,detail,ruleReadout,rendererView,...ancestry.map(([node])=>node)]);
    if(motionReadout){owned.add(motionSlot);owned.add(motionReadout);}
    if(overviewRuleBox)owned.add(overviewRuleBox);
    for(const record of records)if(record.type==='characterData'&&ruleTicket?.traceStatusProof?.children.includes(record.target))retireRule(true);
    for(const record of records)for(const node of record.removedNodes??[]){
      if(owned.has(node)){deny();continue;}
      const statusProof=ruleTicket?.traceStatusProof;
      if(statusProof&&[statusProof.node,...statusProof.children].some(child=>inside(node,child))){retireRule(true);continue;}
      if(node?.nodeType!==1)continue;
      if(overviewActivityBaseline&&rendererView?.dataset.brainLevel==='overview'&&
         [node,...node.querySelectorAll('button')].some(marker=>marker.tagName?.toLowerCase()==='button'&&
           lastPublication?.zones.some(zone=>zone.id===marker.dataset?.brainKey)))clearOverviewActivity();
      if(motionReadout&&[motionButton,motionStatus,motionCoverage,motionPairs].some(child=>inside(node,child))){motionSurfaceRetired=true;retireMotion();}
      if(overviewRuleBox&&[overviewRuleChoice,overviewRuleButton,overviewRuleStatus,overviewRuleResult,
        ...[...(overviewRuleChoices?.values()??[])].map(choice=>choice.option)].some(child=>inside(node,child))){
        overviewRuleSurfaceRetired=true;retireOverviewRule('Regelverbindung nicht mehr aktuell.');
      }
      const overviewProof=overviewRuleTicket,pair=overviewProof?.pair;
      if(overviewProof?.effectStatus&&inside(node,overviewProof.effectStatus))clearOverviewRuleEffect(overviewProof);
      if(pair&&[node,...node.querySelectorAll('button')].some(marker=>marker.tagName?.toLowerCase()==='button'&&
        [pair.from,pair.to].includes(marker.dataset?.brainKey)))retireOverviewRule('Regelverbindung nicht mehr aktuell.');
      if(overviewProof?.panel&&[overviewProof.panel,overviewProof.traceControls,overviewProof.traceStatus,
        ...(overviewProof.traceButtons??[])].some(child=>inside(node,child)))retireOverviewRule('Regelverbindung nicht mehr aktuell.');
      if(node.tagName?.toLowerCase()==='button')retiredOpeners.add(node);
      for(const button of node.querySelectorAll('button'))retiredOpeners.add(button);
      const sensor=sensorRead;
      if(sensor?.selectedHistory&&[sensor.slot,sensor.node,sensor.history].some(child=>inside(node,child)))retireSensorRead();
      const ticket=inspection;
      if(ticket&&[ticket.opener,ticket.body,ticket.binding?.slot,ticket.binding?.node,ticket.camera?.card,ticket.readings].some(child=>inside(node,child)))retireInspection(ticket);
      if(ruleTicket?.panel&&[ruleTicket.panel,ruleTicket.traceControls].some(child=>inside(node,child)))retireRule(true);
    }
    if(!check(local))deny();
  }
  const drainPhysical=()=>{const records=observer?.takeRecords();if(records?.length)physicalChanges(records);};
  function openerPhysical(opener){
    if(!rendererView||!owns()||rendererView.hidden||!(opener instanceof doc.defaultView.HTMLElement)||opener.ownerDocument!==doc||!opener.isConnected||
       opener.getRootNode()!==root||!rendererView.contains(opener)||opener.tagName?.toLowerCase()!=='button'||
       opener.disabled||!opener.getClientRects().length)return false;
    for(let node=opener;node!==rendererView;node=node.parentNode)if(node.hidden||node.getAttribute('aria-hidden')==='true')return false;
    return true;
  }
  function rememberOpeners(ticket){
    if(!ticket||!rendererView||rendererView.parentNode!==surface)return;
    for(const opener of rendererView.querySelectorAll('button'))if(!openerBindings.has(opener))
      openerBindings.set(opener,{ticket,levelEpoch,parent:opener.parentNode,entity:null});
  }
  function openerCurrent(opener,ticket,entity,acquire=false){
    drainPhysical();
    if(!ticket||selected!==ticket||withdrawn||disposed||retiredOpeners.has(opener))return false;
    if(!openerPhysical(opener)||!['zone','device','sensor','rule'].includes(rendererView.dataset.brainLevel)||
       opener.dataset.brainKey!==undefined&&opener.dataset.brainKey!==entity){
      if(opener&&typeof opener==='object')retiredOpeners.add(opener);return false;
    }
    let binding=openerBindings.get(opener);
    if(!binding){if(!acquire)return false;binding={ticket,levelEpoch,parent:opener.parentNode,entity};openerBindings.set(opener,binding);}
    if(binding.ticket!==ticket||binding.levelEpoch!==levelEpoch||binding.parent!==opener.parentNode||binding.entity!==null&&binding.entity!==entity){
      retiredOpeners.add(opener);return false;
    }
    if(acquire)binding.entity=entity;
    return binding.entity===entity;
  }
  function detailBasis(ticket){
    return !ticket.retired&&inspection===ticket&&selected===ticket.selection&&
      openerCurrent(ticket.opener,ticket.selection,ticket.entity)&&!ticket.retired&&
      !detail.hidden&&!ticket.body.hidden&&ticket.body.parentNode===detail&&ticket.body.isConnected;
  }
  function detailCurrent(ticket){
    const member=detailBasis(ticket)&&selectedCurrent(ticket.selection.anchor)&&memberIn(fresh(),ticket.selection.anchor,ticket.entity);
    if(!member||!detailBasis(ticket)){retireInspection(ticket);return false;}
    // The owner mounted its action labels with this member's name. As in
    // the Zone, never present an old action under a renamed heading.
    const binding=ticket.binding;
    if(!binding||binding.retired||member.name===binding.name)return true;
    const restore=!ticket.original&&inside(ticket.body,doc.activeElement);
    retireInspection(ticket);
    if(restore&&inspection===ticket&&inside(ticket.body,doc.activeElement)&&openerCurrent(ticket.opener,ticket.selection,ticket.entity))
      ticket.opener.focus({preventScroll:true});
    return false;
  }
  // Existing local camera receipt only: no new HA read, action or authority.
  // Initial adoption and explicit close use the full fresh inspection check.
  // During its ordinary flight the same owner lease and physical inspection
  // are rechecked; do not make a second full roster projection per frame.
  function adoptDetailPresentation(ticket,presentation){
    if(!presentation)return;
    const reject=()=>{try{own(presentation,'cancel')?.call(presentation);}catch{}};
    try{
      if(Reflect.ownKeys(presentation).length!==6||!['matches','current','opened','pause','closed','cancel'].every(key=>typeof own(presentation,key)==='function')||
         ticket.opener.dataset.brainKey!==ticket.entity||ticket.opener.classList?.contains('brain-region')!==true||
         !/^(?:light|switch|fan|media_player|climate|vacuum|remote|cover)[.][a-z0-9_]+$/.test(ticket.entity)||
         !detailCurrent(ticket)||lastPublication?.completeRoster!==true||presentation.matches(ticket.opener,ticket.entity)!==true||!detailBasis(ticket)){
        reject();return;
      }
      ticket.presentation=presentation;
      presentation.opened(()=>{
        const basis=()=>ticket.presentation===presentation&&detailBasis(ticket);
        const valid=basis()&&current()&&!!memberIn(lastPublication,ticket.selection.anchor,ticket.entity)&&basis();
        if(!valid)retireInspection(ticket);
        return valid;
      });
      if(!detailBasis(ticket))finishDetailPresentation(ticket);
    }catch{if(ticket.presentation===presentation)finishDetailPresentation(ticket);else reject();}
  }
  // The owner supplies only a synchronous per-member availability check.
  // This is a presentation invitation, never a read, command or permission.
  // An observed withdrawal spends this exact detail's invitation.
  function retireRuleInvitation(ticket){
    ticket.ruleInvitationRetired=true;
    for(const node of [ticket.graphButton,ticket.graphResult])
      if(node?.parentNode===ticket.body)node.remove();
  }
  function ruleInvitationCurrent(ticket){
    if(ticket.ruleInvitationRetired||!ticket.ruleRequest||typeof canReadSelectedFacts!=='function'||typeof readSelectedFacts!=='function')return false;
    const isCurrent=()=>!ticket.ruleInvitationRetired&&detailCurrent(ticket)&&lastPublication?.completeRoster===true;
    const valid=check(isCurrent)&&check(()=>canReadSelectedFacts(ticket.ruleRequest,isCurrent))&&check(isCurrent);
    if(!valid)retireRuleInvitation(ticket);
    return valid;
  }
  function paintPassiveReadings(ticket,member){
    const list=ticket.readings;if(!list)return true;
    if(list.parentNode!==ticket.body||list.ownerDocument!==doc||!list.isConnected){retireInspection(ticket);return false;}
    // The existing stock inventory already projects and freezes the exact
    // HA-reported device readings. Display those typed rows, not raw State,
    // a new domain interpreter or a command-capability estimate.
    let rows=[];
    try{
      const passive=own(member,'passiveDevice'),offered=own(passive,'details');
      if(!['unknown','unavailable'].includes(own(member,'state'))&&Object.isFrozen(passive)&&dense(offered)&&offered.length<=3){
        const values=[];
        for(const row of offered){
          const label=own(row,'label'),value=own(row,'value');
          if(!Object.isFrozen(row)||Reflect.ownKeys(row).length!==2||typeof label!=='string'||!label.trim()||label.length>64||
             typeof value!=='string'||!value.trim()||value.length>256)throw Error('passive display row');
          values.push([label,value]);
        }
        rows=values;
      }
    }catch{}
    const key=JSON.stringify(rows);
    if(ticket.readingKey!==key){
      ticket.readingKey=key;list.replaceChildren();
      for(const [label,value] of rows)list.append(element('dt',label),element('dd',value));
    }
    list.hidden=rows.length===0;return true;
  }
  function paintDetail(publication){
    const ticket=inspection;
    if(!ticket||!detailCurrent(ticket))return;
    // detailCurrent has just refreshed the same owner publication locally.
    const member=memberIn(lastPublication,ticket.selection.anchor,ticket.entity);
    if(!member){closeDetail();return;}
    ticket.title.textContent=memberName(ticket.entity);ticket.value.textContent=stockSnapshotText(member);
    paintSharedNote(ticket,lastPublication);
    if(!paintPassiveReadings(ticket,member))return;
    if(ticket.camera?.actions&&ticket.camera.actions.sync()!==true){retireInspection(ticket);return;}
    if(ticket.graphButton&&!ticket.ruleInvitationRetired)ruleInvitationCurrent(ticket);
  }
  async function openOriginal(ticket,opener,event,notice){
    if(ticket.original||!detailCurrent(ticket)||!exactClick(event,opener)||typeof facade.openDirectStockOriginal!=='function')return;
    const operation={};ticket.original=operation;
    const isCurrent=()=>ticket.original===operation&&detailCurrent(ticket)&&opener.parentNode===ticket.body&&opener.isConnected;
    const onSettled=()=>{if(ticket.original===operation)ticket.original=null;};
    if(!isCurrent()){onSettled();return;}
    // An opened real HA dialog must not race a local camera flight. The
    // selected inspection still owns its return pose until explicit close.
    if(ticket.presentation){
      try{ticket.presentation.pause();}catch{finishDetailPresentation(ticket);}
      if(!isCurrent()){onSettled();return;}
    }
    // The owner may settle before its result arrives. Only the latest attempt may explain a failure.
    ticket.latestOriginal=operation;
    if(notice.parentNode===ticket.body){notice.hidden=true;notice.textContent='';}
    let result;
    try{
      // The owner retains native dialog lifetime, trusted activation, actual
      // State identity and return focus. This call carries no raw State/command.
      result=await facade.openDirectStockOriginal({anchor:ticket.selection.anchor,entity:ticket.entity,opener,event,isCurrent,onSettled});
    }catch{result='rejected';}
    if(result==='opened')return;
    onSettled();
    if(ticket.latestOriginal!==operation||!detailCurrent(ticket)||ticket.latestOriginal!==operation||
       retiredOpeners.has(opener)||opener.parentNode!==ticket.body||!opener.getClientRects().length||notice.parentNode!==ticket.body)return;
    notice.textContent=result==='uncertain'?'Home-Assistant-Originaldialog nicht bestätigt. Kein weiterer Dialog geöffnet.':
      result==='rejected'?'Home-Assistant-Originaldialog nicht bestätigt.':'Home-Assistant-Originaldialog nicht verfügbar.';
    notice.hidden=false;
  }
  function mountCameraInspection(ticket){
    const publication=fresh(),anchor=ticket.selection.anchor,entity=ticket.entity,member=memberIn(publication,anchor,entity);
    if(!member||publication?.completeRoster!==true||!detailCurrent(ticket))return;
    const card=element('details'),summary=element('summary','Kamera');card.open=true;card.append(summary);ticket.body.append(card);
    const CameraObserver=doc.defaultView?.IntersectionObserver,camera={card,actions:null,observer:null,retired:false,ready:false,visible:false};
    ticket.camera=camera;
    const active=()=>ticket.camera===camera&&!camera.retired&&detailCurrent(ticket)&&card.parentNode===ticket.body&&
      card.ownerDocument===doc&&card.isConnected&&card.getRootNode()===root&&!card.hidden;
    const cameraVisibility=()=>camera.ready&&active()&&doc.defaultView?.IntersectionObserver===CameraObserver&&
      (typeof CameraObserver!=='function'||camera.observer!==null&&camera.visible===true);
    const claimCamera=(candidate,retire)=>{
      if(candidate!==card||typeof retire!=='function'||cameraPoisoned||cameraClaim||!cameraVisibility())return null;
      const claim={camera};cameraClaim=claim;
      return clean=>{if(cameraClaim===claim){cameraClaim=null;if(clean!==true)cameraPoisoned=true;}};
    };
    // Same selected Habitus card binder and single owning camera lane.
    // The local still is permitted only on its current visible card; the
    // existing shared owner alone accepts a deliberate Livebild button.
    let actions;
    try{
      actions=bindDirectStockMemberActions(ticket.body,card,{facade,publication,anchor,member,active,claimCamera,cameraVisibility,
        presentationName:()=>ticket.title.textContent});
      if(!actions||!active()){actions?.stop();stopCameraInspection(ticket);return;}
      camera.actions=actions;camera.ready=true;
      if(typeof facade.mountDirectStockCamera==='function'&&typeof CameraObserver==='function'){
        try{
          camera.observer=new CameraObserver(rows=>{
            if(camera.actions!==actions||camera.retired)return;
            if(!active()){retireInspection(ticket);return;}
            for(const row of rows)if(row.target===card)camera.visible=row.isIntersecting===true&&
              Number.isFinite(row.intersectionRatio)&&row.intersectionRatio>=.01&&row.intersectionRatio<=1;
            if(actions.sync()!==true)retireInspection(ticket);
          },{threshold:[0,.01]});
          camera.observer.observe(card);
        }catch{
          // No visibility evidence: keep the shared Original available,
          // never start a still or live read from a failed observer.
          camera.visible=false;camera.ready=false;
          try{camera.observer?.disconnect();}catch{}camera.observer=null;
          if(actions.sync()!==true)retireInspection(ticket);
        }
      }else if(actions.sync()!==true)retireInspection(ticket);
    }catch{stopCameraInspection(ticket);}
  }
  function inspect(entity,opener,presentation=null){
    const activation=doc.activeElement===opener?focusClicks.get(opener):null;focusClicks.delete(opener);
    const selection=selected,cancel=()=>{try{own(presentation,'cancel')?.call(presentation);}catch{}};
    if(!openerCurrent(opener,selection,entity,true)){cancel();return;}
    const member=selectedMember(entity);if(!member||!openerCurrent(opener,selection,entity)){cancel();return;}
    const sameSensor=!!sensorRead?.selectedHistory&&sensorRead.entity===entity&&sensorRead.ticket===selection&&sensorReadPhysical(sensorRead);
    if(!sameSensor)retireSensorHistory();
    closeDetail();
    const body=element('div'),title=element('h3',memberName(entity)),value=element('p',stockSnapshotText(member));
    const identity=element('p',member.id),close=element('button','Details schließen');close.type='button';
    title.tabIndex=-1;
    // The existing Zone projector includes vacuum battery details as well.
    const readings=/^(media_player|climate|vacuum)[.]/.test(entity)?element('dl'):null;
    body.append(title,identity,value,close);
    if(readings){readings.hidden=true;body.insertBefore(readings,close);}
    detail.append(body);detail.hidden=false;
    const ticket={selection,entity,opener,body,title,value,close,readings,readingKey:null,retired:false,binding:null};inspection=ticket;
    paintSharedNote(ticket,lastPublication);
    if(!paintPassiveReadings(ticket,member)){cancel();return;}
    close.onclick=event=>{
      if(!detailCurrent(ticket)||!exactClick(event,close))return;
      closeDetail(ticket);if(opener?.isConnected&&surface.contains(opener))opener.focus({preventScroll:true});
    };
    // The existing direct owner requires a complete current admitted roster
    // before it can offer controls or Original. Partial rows remain readable.
    const actionRoster=lastPublication?.completeRoster===true;
    if(!actionRoster)body.append(element('p','Bedienung und Original für diese unvollständige Zuordnung nicht bestätigt.'));
    const cameraEntity=/^camera[.][a-z0-9_]{1,192}$/.test(entity);
    if(actionRoster&&cameraEntity)mountCameraInspection(ticket);
    if(actionRoster&&!cameraEntity&&typeof facade.openDirectStockOriginal==='function'){
      const original=element('button','Original in Home Assistant öffnen');original.type='button';
      const notice=element('p');notice.setAttribute('role','status');notice.hidden=true;
      original.onclick=event=>openOriginal(ticket,original,event,notice);body.append(original,notice);
    }
    if(actionRoster&&/^automation\.[a-z0-9_]{1,128}$/.test(entity)&&
       typeof canReadSelectedFacts==='function'&&typeof readSelectedFacts==='function'){
      ticket.ruleRequest=Object.freeze({anchor:selection.anchor,entity,kind:'automation'});
      if(ruleInvitationCurrent(ticket)){
        const graph=element('button','Konfigurierten Regelpfad öffnen'),result=element('p');graph.type='button';
        ticket.graphButton=graph;ticket.graphResult=result;
        result.setAttribute('role','status');body.append(graph,result);graph.onclick=event=>void openRule(ticket,graph,result,event);
      }
    }
    if(actionRoster&&!cameraEntity&&!sameSensor&&!entity.startsWith('cover.')&&typeof facade.mountDirectStockControl==='function'){
      const slot=element('div');body.append(slot);
      const binding={slot,name:member.name,node:null,phase:'pre',retired:false};ticket.binding=binding;
      const isCurrent=()=>{
        if(binding.retired)return false;
        const valid=detailCurrent(ticket)&&!binding.retired&&ticket.binding===binding&&slot.parentNode===body&&slot.isConnected&&
          (binding.phase==='pre'||binding.phase==='mounted'&&binding.node?.parentNode===slot&&binding.node.isConnected&&binding.node.ownerDocument===doc);
        if(!valid){binding.retired=true;retireInspection(ticket);}
        return valid;
      };
      try{
        const control=facade.mountDirectStockControl({anchor:selection.anchor,entity,name:member.name,isCurrent});
        if(control instanceof doc.defaultView.HTMLElement&&control.ownerDocument===doc&&!control.isConnected&&!control.parentNode&&isCurrent()){
          binding.node=control;binding.phase='mounted';slot.append(control);
          if(!isCurrent()&&control.parentNode===slot)control.remove();
        }else binding.retired=true;
      }catch{binding.retired=true;}
    }
    if(exactClick(activation,opener)&&activation.currentTarget===opener&&
       (activation.eventPhase===2||activation.eventPhase===3)&&detailCurrent(ticket)&&doc.activeElement===opener&&
       title.parentNode===body&&!title.hidden&&title.getClientRects().length)
      title.focus({preventScroll:doc.defaultView.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches===true});
    adoptDetailPresentation(ticket,presentation);
  }

  // A selected rule is one explicit, owner-authorized configuration read,
  // not a zone-wide inventory or automation evaluator. Its existing renderer
  // scope may survive local same-zone detail navigation; the trace never does.
  const selectedSensors=zone=>{
    const names=selectedMemberLabels(zone);
    return zone.members.filter(row=>/^(sensor|binary_sensor)\./.test(row.id)).
      map(row=>({entity:row.id,name:names?.get(row.id)??row.name,unit:row.unit}));
  };
  // Selected trace status owns its exact element and captured Text nodes.
  // Retire/scrub only those nodes, even after a foreign transplant or ABA;
  // never clear unrelated replacement text or siblings in the other mount.
  const traceStatusChildren=node=>Array.from(node?.childNodes??node?.children??[]);
  function captureTraceStatus(ticket){
    const node=ticket.traceStatus,children=traceStatusChildren(node);
    ticket.traceStatusProof={node,children,text:node.textContent};
  }
  function traceStatusCurrent(ticket){
    const node=ticket.traceStatus,proof=ticket.traceStatusProof;
    if(!node)return !proof;
    const children=traceStatusChildren(node);
    return !!proof&&proof.node===node&&node.parentNode===ticket.panel&&ticket.panel?.parentNode===ruleReadout&&
      ruleReadout.parentNode===pane&&node.ownerDocument===doc&&node.isConnected&&node.getRootNode()===root&&node.textContent===proof.text&&
      children.length===proof.children.length&&children.every((child,i)=>child===proof.children[i]&&child.nodeType===3);
  }
  function scrubTraceStatus(ticket){
    const proof=ticket.traceStatusProof;ticket.traceStatusProof=null;
    if(!proof)return;
    // Release our recorded identities before the deliberate internal text
    // rewrite; the observer must still retire any external removal/ABA.
    for(const child of proof.children)if(child.nodeType===3){try{child.textContent='';child.remove();}catch{}}
    if(!traceStatusChildren(proof.node).length)proof.node.textContent='';
  }
  function writeTraceStatus(ticket,text){
    if(!ticket.traceStatus)return true;
    if(!traceStatusCurrent(ticket)){scrubTraceStatus(ticket);return false;}
    if(ticket.traceStatusProof.text===text)return true;
    scrubTraceStatus(ticket);ticket.traceStatus.textContent=text;captureTraceStatus(ticket);return true;
  }
  function ruleBasis(ticket){
    if(!ticket||ticket.retired||selected!==ticket.selection||!current())return false;
    if(ticket.phase==='reading')return ticket.pending();
    // Accepted custody is the same selected ticket and physical readout,
    // not the deliberately removed entity-detail opener.
    const request=ticket.ruleRequest,admission=admitted,lease=admission?.current,phase=ticket.phase,panel=ticket.panel;
    const physical=()=>!ticket.retired&&ruleTicket===ticket&&selected===ticket.selection&&
      ticket.ruleRequest===request&&ticket.phase===phase&&ticket.panel===panel&&
      ruleReadout.parentNode===pane&&ruleReadout.isConnected&&ruleReadout.ownerDocument===doc&&ruleReadout.getRootNode()===root&&
      (phase==='opening'||phase==='shown'&&panel?.parentNode===ruleReadout&&
       panel.isConnected&&panel.ownerDocument===doc&&panel.getRootNode()===root&&traceStatusCurrent(ticket));
    const isCurrent=()=>{
      if(!physical()||!current())return false;
      const publication=fresh();
      return publication?.completeRoster===true&&!!memberIn(publication,ticket.selection.anchor,ticket.entity)&&physical();
    };
    // This callback is useful only inside the synchronous owner eligibility
    // check. Recheck the exact local mount and one current publication/lease
    // rather than nesting current() and fresh() again. Keep the full
    // outer guard on both sides; no successful sample survives this call.
    let checking=false,scopeLost=false,inScope=false;
    const structural=()=>{
      if(withdrawn||disposed||!physical())return false;
      drainPhysical();
      if(withdrawn||disposed||!physical())return false;
      if(!check(local)||!admission||admitted!==admission||admitted.current!==lease){deny();return false;}
      return physical();
    };
    const scope=()=>{
      if(!checking||scopeLost)return false;
      if(inScope){scopeLost=true;return false;}
      inScope=true;
      try{
        if(!structural()){scopeLost=true;return false;}
        const publication=facade.readDirectStockPublication();
        if(publication?.current!==lease||roster(publication)!==signature||!check(lease)){
          deny();scopeLost=true;return false;
        }
        if(!structural()){scopeLost=true;return false;}
        lastPublication=publication;
        const valid=!scopeLost&&publication.completeRoster===true&&!!memberIn(publication,ticket.selection.anchor,ticket.entity)&&physical();
        if(!valid)scopeLost=true;
        return valid;
      }catch{deny();scopeLost=true;return false;}
      finally{inScope=false;}
    };
    let valid=check(isCurrent)&&typeof canReadSelectedFacts==='function';
    if(valid){
      checking=true;
      const eligible=check(()=>canReadSelectedFacts(request,scope));
      checking=false;
      valid=eligible&&!scopeLost&&check(isCurrent);
    }
    // Retire through the existing rule cleanup so accepted trace, pending
    // custody, finite timer and rendered historical path all leave together.
    if(!valid&&ruleTicket===ticket&&!ticket.retired)retireRule(true);
    return valid;
  }
  function ruleCurrent(ticket){
    const valid=ruleBasis(ticket)&&check(ticket.graph?.current??(()=>false))&&ruleBasis(ticket);
    if(!valid&&ruleTicket===ticket&&ticket?.phase==='shown'&&!ticket.retired)retireRule(true);
    return valid;
  }

  // Compare the exact read configuration as bounded own JSON data, not a
  // new interpretation of automation logic. Tagged arrays avoid invoking a
  // raw object's getters/toJSON and distinguish object, array and primitives.
  function ruleConfigStamp(facts){
    let nodes=0,chars=0;const seen=new Set();
    function visit(value,depth){
      if(++nodes>2000||depth>16)throw Error('configuration bounds');
      if(value===null||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))return value;
      if(typeof value==='string'){if((chars+=value.length*2)>120*1024)throw Error('configuration bounds');return value;}
      if(!value||typeof value!=='object'||seen.has(value))throw Error('configuration shape');
      seen.add(value);const keys=Reflect.ownKeys(value);
      if(Array.isArray(value)){
        if(value.length>512||keys.length!==value.length+1)throw Error('configuration shape');
        return ['array',...Array.from({length:value.length},(_,i)=>visit(own(value,String(i)),depth+1))];
      }
      if(![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw Error('configuration shape');
      return ['object',...keys.map(key=>{
        if(typeof key!=='string'||(chars+=key.length*2)>120*1024)throw Error('configuration shape');
        return [key,visit(own(value,key),depth+1)];
      })];
    }
    try{return JSON.stringify(visit(own(own(facts,'automationConfig'),'config'),0));}catch{return null;}
  }
  function sameRuleModel(ticket,publication){
    try{
      const sameConfig=()=>own(ticket.facts,'automationConfig')===ticket.configEnvelope&&
        own(ticket.configEnvelope,'config')===ticket.configBody&&ruleConfigStamp(ticket.facts)===ticket.configStamp;
      if(!publication||!ruleBasis(ticket)||!sameConfig())return false;
      const candidate=ticket.graphModule.projectDirectStockBrainRule(publication,ticket.selection.anchor,ticket.entity,
        ticket.facts,()=>ruleBasis(ticket),fresh,true);
      return !!candidate&&check(candidate.current)&&JSON.stringify(candidate.rule)===ticket.ruleSignature&&ruleBasis(ticket)&&sameConfig();
    }catch{return false;}
  }
  function clearEffect(ticket){
    if(!ticket?.effect)return;
    ticket.effect=null;ticket.effectStatus?.remove();ticket.effectStatus=null;
    // Receipt reads happen synchronously inside the renderer. Retire the
    // exact local proof immediately, but never start a nested paint from
    // that read or from a rule ticket already being retired. The current
    // paint consumes neutral rows; rule retirement already restores the zone.
    if(!ticket.retired&&!ticket.effectReading&&ruleTicket===ticket&&selected===ticket.selection&&
       rendererView?.dataset.brainLevel==='rule')brain?.refreshCurrentStockEffect?.();
  }
  // These are group outcomes already proved by the selected trace, not
  // fresh condition evaluation. Use the same exact scope names as the
  // configured graph nodes; an omitted group is never inferred false/true.
  function historicalConditionStatus(snapshot,rule){
    if(!['historical-finished','historical-blocked','historical-timeout'].includes(snapshot.status)||
       !dense(snapshot.conditions)||!snapshot.conditions.length||snapshot.conditions.length>16||!dense(rule.conditions))return '';
    const labels=[],seen=new Set();
    for(const result of snapshot.conditions){
      const scope=own(result,'scope'),passed=own(result,'passed');
      if(!Object.isFrozen(result)||typeof scope!=='string'||typeof passed!=='boolean'||seen.has(scope)||
         rule.conditions.filter(group=>group.scope===scope).length!==1)return '';
      seen.add(scope);
      labels.push((scope==='global'?'Gesamtregel':scope)+': '+(passed?'erfüllt':'nicht erfüllt'));
    }
    return ' Bedingungsgruppen im gelesenen Lauf: '+labels.join('; ')+'. Nicht aufgeführte Gruppen sind nicht belegt.';
  }
  // One short read-time waiting observation, not an executing script
  // monitor, completed-run receipt, device effect or another query.
  function waitingPresentation(snapshot,anchor,rule){
    if(snapshot.status!=='running-at-read'||snapshot.rendererHistorical!==null||
       snapshot.anchor!==anchor||snapshot.rule!==rule||typeof snapshot.waitingPathAtRead!=='function')return null;
    const path=snapshot.waitingPathAtRead();
    if(!path||!Object.isFrozen(path)||!dense(path.edges)||path.edges.length!==2||!dense(path.conditions)||path.conditions.length>2)return null;
    const conditions=[];
    for(const pair of path.conditions){
      if(!dense(pair)||pair.length!==2||typeof pair[0]!=='string'||typeof pair[1]!=='string')return null;
      const matches=snapshot.conditions.filter(row=>'condition:'+row.scope===pair[0]);
      if(matches.length!==1||typeof matches[0].passed!=='boolean')return null;
      // The selected else branch can be supported by an evaluated false
      // condition. Preserve that result; never promote it as a pass.
      conditions.push(Object.freeze([...pair,matches[0].passed]));
    }
    return Object.freeze({snapshot,path,rows:Object.freeze({edges:path.edges,conditions:Object.freeze(conditions)})});
  }
  function clearWaiting(ticket,redraw=false){
    if(!ticket?.waiting)return;
    ticket.waiting=null;
    if(redraw&&!ticket.retired&&!ticket.waitingReading&&ruleTicket===ticket&&selected===ticket.selection&&
       rendererView?.dataset.brainLevel==='rule')brain?.refreshCurrentStockWaiting?.();
  }
  function currentStockWaiting(anchor,rule){
    const ticket=ruleTicket,waiting=ticket?.waiting;
    const basis=()=>ruleTicket===ticket&&ticket.waiting===waiting&&ticket.trace===waiting.snapshot&&!ticket.retired&&
      ticket.phase==='shown'&&selected===ticket.selection&&ticket.selection.anchor===anchor&&ticket.entity===rule&&
      rendererView?.dataset.brainLevel==='rule'&&owns()&&!doc.hidden;
    if(!waiting||ticket.waitingReading||ticket.selection.anchor!==anchor||ticket.entity!==rule)return null;
    if(!basis()){if(ruleTicket===ticket&&ticket.waiting===waiting)clearTrace(ticket,'Regelspur nicht mehr aktuell.');return null;}
    ticket.waitingReading=true;let valid=false;
    try{
      if(waiting.snapshot.waitingPathAtRead()===waiting.path&&basis()){valid=true;return waiting.rows;}
    }catch{}
    finally{
      // Receipt loss can occur inside the renderer's synchronous path
      // read. Spend it now; the same paint consumes neutral rows. Never
      // redraw reentrantly or retire a newer trace.
      try{if(!valid&&ticket.waiting===waiting)clearTrace(ticket,'Regelspur nicht mehr aktuell.');}
      finally{ticket.waitingReading=false;}
    }
    return null;
  }
  function currentStockEffect(anchor,rule){
    const ticket=ruleTicket,effect=ticket?.effect;
    const basis=()=>ruleTicket===ticket&&ticket.effect===effect&&!ticket.retired&&ticket.phase==='shown'&&
      selected===ticket.selection&&ticket.selection.anchor===anchor&&ticket.entity===rule&&
      rendererView?.dataset.brainLevel==='rule'&&owns()&&!doc.hidden;
    if(!effect||ticket.effectReading||!basis())return null;
    ticket.effectReading=true;
    let valid=false;
    try{
      const rows=effect.currentPairs();
      if(rows&&basis()){valid=true;return rows;}
    }catch{}
    finally{
      // Spend the same observed-lost effect now, without reentering the
      // renderer that is consuming this neutral result. No newer proof
      // may be retired by the old reader.
      try{if(!valid&&ticket.effect===effect)clearEffect(ticket);}
      finally{ticket.effectReading=false;}
    }
    return null;
  }
  function scheduleTraceExpiry(ticket,snapshot){
    clearTimeout(ticket.traceTimer);
    if(overviewRuleTicket===ticket){
      ticket.traceTimer=setTimeout(()=>{
        if(overviewRuleTicket!==ticket||ticket.trace!==snapshot)return;
        if(!check(snapshot.current)||performance.now()>=snapshot.expiresAtMono){clearOverviewRuleTrace(ticket,'Regelspur nicht mehr aktuell.');return;}
        if(ticket.effect&&(!check(ticket.effect.current)||performance.now()>=ticket.effect.expiresAtMono))clearOverviewRuleEffect(ticket);
        if(overviewRuleTicket===ticket&&ticket.trace===snapshot)scheduleTraceExpiry(ticket,snapshot);
      },Math.max(1,Math.ceil(Math.min(snapshot.expiresAtMono,ticket.effect?.expiresAtMono??Infinity)-performance.now())));
      return;
    }
    const deadline=Math.min(snapshot.expiresAtMono,ticket.effect?.expiresAtMono??Infinity);
    ticket.traceTimer=setTimeout(()=>{
      if(ruleTicket!==ticket||ticket.trace!==snapshot)return;
      if(!snapshot.current()||performance.now()>=snapshot.expiresAtMono){clearTrace(ticket,'Regelspur nicht mehr aktuell.',true);return;}
      if(ticket.effect&&(!ticket.effect.current()||performance.now()>=ticket.effect.expiresAtMono))clearEffect(ticket);
      if(ruleTicket===ticket&&ticket.trace===snapshot)scheduleTraceExpiry(ticket,snapshot);
    },Math.max(1,Math.ceil(deadline-performance.now())));
  }
  function clearTrace(ticket,message,redraw=false){
    if(!ticket)return;clearTimeout(ticket.traceTimer);ticket.traceTimer=null;
    const pending=ticket.traceAttempt;ticket.traceAttempt=null;
    if(pending?.button&&pending.button.parentNode===ticket.traceControls)pending.button.disabled=false;
    const historical=!!ticket.trace?.rendererHistorical;ticket.trace=null;clearEffect(ticket);clearWaiting(ticket,redraw);
    if(!writeTraceStatus(ticket,message)&&ruleTicket===ticket&&!ticket.retired)retireRule(true);
    if(historical&&redraw&&ruleTicket===ticket&&selected===ticket.selection&&current())brain?.clearRun();
    return historical;
  }
  function retireRule(restoreZone=false){
    const ticket=ruleTicket;if(!ticket)return;
    ticket.retired=true;clearTrace(ticket,'Regelspur nicht mehr aktuell.');ruleTicket=null;
    ruleReadout.hidden=true;ruleReadout.replaceChildren();
    if(restoreZone)queueMicrotask(()=>{
      // Never pull a user back to an old anchor or newer rule. If the
      // current rule proof retired, the same admitted zone is neutral again.
      if(ruleTicket||selected!==ticket.selection||!brain||!current())return;
      const publication=fresh(),zone=zoneIn(publication,ticket.selection.anchor);if(!zone)return;
      brain.showZone(zone.id,[],selectedSensors(zone),false,true,null,null);brain.clearRun();
      if(current())brain.updateSensors(renderStates(publication));
    });
  }
  function ruleLevelChanged(level){
    const ticket=ruleTicket;if(!ticket||ticket.phase!=='shown')return;
    if(!ruleCurrent(ticket)){retireRule(true);return;}
    ruleReadout.hidden=level!=='rule';
    if(level==='rule')return;
    const historical=clearTrace(ticket,'Regelspur erneut auswählen.');
    // onLevelChange is inside renderer reset. Clear an old historical
    // receipt only after this synchronous navigation has completed.
    if(historical)queueMicrotask(()=>{
      if(ruleTicket===ticket&&selected===ticket.selection&&!ticket.trace&&current())brain?.clearRun();
    });
  }
  // Owner admission must occur inside the genuine button dispatch. A
  // completed receipt may transfer from that physical opener to exactly
  // the accepted rule/snapshot; it cannot re-arm a retired in-flight read.
  const metadataClick=(event,button)=>event?.currentTarget===button&&
    [2,3].includes(event.eventPhase)&&exactClick(event,button);
  function metadataButtonCurrent(button,parent){
    drainPhysical();
    if(retiredOpeners.has(button)||!(button instanceof doc.defaultView.HTMLElement)||button.ownerDocument!==doc||
       !button.isConnected||button.getRootNode()!==root||button.parentNode!==parent||!pane.contains(button)||
       button.tagName?.toLowerCase()!=='button'||
       !Array.from(button.getClientRects()).some(rect=>Number.isFinite(rect.width)&&Number.isFinite(rect.height)&&rect.width>0&&rect.height>0))return false;
    for(let node=button;node!==pane;node=node.parentNode)if(!node||node.hidden||node.getAttribute('aria-hidden')==='true')return false;
    return true;
  }
  function metadataCustody(opener,event,pending,accepted){
    let flight=true,retired=false;
    const isCurrent=()=>{
      if(retired||!flight)return false;
      if(check(pending))return true;
      retired=true;return false;
    };
    const receiptCurrent=()=>{
      if(retired)return false;
      if(flight)return isCurrent();
      if(check(accepted))return true;
      retired=true;return false;
    };
    return {value:Object.freeze({opener,event,isCurrent,receiptCurrent}),finish:()=>{flight=false;}};
  }
  const loadRuleProjection=()=>import('./stock-brain-rule-projection.js');
  const loadTraceProjection=()=>import('./stock-brain-trace-projection.js');
  async function openRule(origin,button,result,event){
    if(origin.ruleAttempt||origin.graphButton!==button||origin.graphResult!==result||
       !detailCurrent(origin)||!metadataClick(event,button)||!metadataButtonCurrent(button,origin.body)||
       !ruleInvitationCurrent(origin)||!metadataClick(event,button)||!metadataButtonCurrent(button,origin.body))return;
    const attempt={};origin.ruleAttempt=attempt;button.disabled=true;result.textContent='Konfiguration wird gelesen …';
    let offered=null;
    const custody=metadataCustody(button,event,
      ()=>origin.ruleAttempt===attempt&&detailCurrent(origin)&&metadataButtonCurrent(button,origin.body)&&ruleInvitationCurrent(origin),
      ()=>!!offered&&ruleTicket===offered&&ruleBasis(offered));
    const pending=custody.value.isCurrent;
    try{
      const publication=fresh(),selection=origin.selection,anchor=selection.anchor,entity=origin.entity;
      if(!publication||publication.completeRoster!==true||!pending()||!metadataClick(event,button))return;
      const read=readSelectedFacts(origin.ruleRequest,custody.value);
      const [facts,module]=await Promise.all([read,loadRuleProjection()]);
      if(!pending())return;
      const configEnvelope=own(facts,'automationConfig'),configBody=own(configEnvelope,'config'),configStamp=ruleConfigStamp(facts);
      const ticket={selection,entity,ruleRequest:origin.ruleRequest,facts,configEnvelope,configBody,configStamp,phase:'reading',pending,retired:false,graph:null,panel:null,trace:null,traceAttempt:null,traceTimer:null};
      const model=configStamp===null?null:module.projectDirectStockBrainRule(publication,anchor,entity,facts,()=>ruleBasis(ticket),fresh,true);
      if(!model||!check(model.current)||!pending()||own(facts,'automationConfig')!==configEnvelope||own(configEnvelope,'config')!==configBody||ruleConfigStamp(facts)!==configStamp){result.textContent='Regelstruktur nicht bestätigt.';return;}
      ticket.graph=model;ticket.graphModule=module;ticket.ruleSignature=JSON.stringify(model.rule);retireRule(false);ruleTicket=offered=ticket;ticket.phase='opening';custody.finish();
      // Intentional existing renderer navigation: retain the admitted
      // members/selected atlas and camera scope, add only this one read rule.
      const zone=zoneIn(fresh(),anchor);if(!zone||!ruleCurrent(ticket)){retireRule(true);return;}
      brain.showZone(anchor,[model.rule],selectedSensors(zone),false,true,null,null);
      brain.clearRun();
      if(!ruleCurrent(ticket)||!brain.showConfiguredRule(anchor,entity)||rendererView.dataset.brainLevel!=='rule'){
        retireRule(true);return;
      }
      const panel=element('div'),heading=element('h3',model.rule.name),note=element('p',
        'Konfigurierte Regel beim Lesen bestätigt. Konfiguration allein belegt keine Ausführung.');
      panel.append(heading,note);ticket.panel=panel;ruleReadout.replaceChildren(panel);ruleReadout.hidden=false;ticket.phase='shown';
      if(!ruleCurrent(ticket)){retireRule(true);return;}
      mountTraceChoices(ticket);
    }catch{
      if(offered&&ruleTicket===offered)retireRule(true);
      else if(pending())result.textContent='Regelstruktur nicht bestätigt.';
    }finally{
      if(pending()){origin.ruleAttempt=null;button.disabled=false;}
      custody.finish();
    }
  }
  // Selection metadata only, not a projected trace. Revalidate the exact
  // owner's bounded list again before issuing a deliberate run read.
  function traceChoices(facts){
    const rows=own(facts,'traceList'),key=own(own(facts,'registry'),'unique_id');
    if(!Array.isArray(rows)||rows.length>16||Reflect.ownKeys(rows).length!==rows.length+1||typeof key!=='string')return null;
    const seen=new Set(),choices=[];let diagnostic=0;
    const instant=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(value)&&Number.isFinite(Date.parse(value))&&
      new Date(Date.parse(value)).toISOString().slice(0,19)===value.slice(0,19);
    for(let i=0;i<rows.length;i++){
      const row=own(rows,String(i)),id=own(row,'run_id'),state=own(row,'state'),stamp=own(row,'timestamp'),
        start=own(stamp,'start'),finish=own(stamp,'finish');
      if(own(row,'domain')!=='automation'||own(row,'item_id')!==key||typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)||
         seen.has(id)||!['running','stopped'].includes(state)||!instant(start)||
         (state==='running'?finish!==null:!instant(finish)||Date.parse(finish)<Date.parse(start)))return null;
      seen.add(id);
      if(Object.hasOwn(row,'not_triggered')&&own(row,'not_triggered')!==false||Object.hasOwn(row,'error')){diagnostic++;continue;}
      choices.push(Object.freeze({id,start,state,finish}));
    }
    return {rows,choices,diagnostic,signature:JSON.stringify([choices,diagnostic])};
  }
  // This is a projection of one already-authorized graph, not another
  // rule parser. The first map link is one exact literal cross-zone output.
  function configuredOverviewPair(publication,request,rule){
    if(publication?.completeRoster!==true||!Object.isFrozen(rule)||rule.incomplete!==false||rule.conditions_incomplete!==false||
       rule.entity!==request.entity||rule.sources.length!==1||rule.sources[0].kind!=='state')return null;
    const owner=id=>{
      if(publication.zones.some(zone=>zone.id===id))return id;
      const matches=publication.zones.filter(zone=>zone.members.some(row=>row.id===id));
      return matches.length===1?matches[0].id:null;
    };
    if(owner(request.entity)!==request.anchor||owner(rule.sources[0].entity)!==request.anchor)return null;
    const entries=Object.entries(rule.target_zones);
    if(entries.length!==1)return null;
    const [[output,to]]=entries;
    if(to===request.anchor||owner(output)!==to||!/^((light)|(switch))\.[a-z0-9_]{1,128}$/.test(output)||
       rule.targets.some(id=>id!==output&&(!id.startsWith('timer.')||owner(id)!==request.anchor)))return null;
    const steps=rule.steps.filter(row=>row.targets.includes(output));
    if(steps.length!==1||steps[0].configured_operation!=='turn_on'||steps[0].targets.length!==1)return null;
    return Object.freeze({from:request.anchor,to,rule:request.entity,step:steps[0].path,kind:'configured'});
  }
  function overviewRuleLocal(){
    const basis=()=>!!overviewRuleBox&&!overviewRuleSurfaceRetired&&!disposed&&!withdrawn&&owns()&&!doc.hidden&&doc.visibilityState!=='hidden'&&
      rendererView?.dataset.brainLevel==='overview'&&!rendererView.hidden&&!selected&&!initialSelection&&
      overviewRuleBox.open===true&&!overviewRuleBox.hidden&&
      [overviewRuleChoice,overviewRuleButton,overviewRuleStatus,overviewRuleResult].every(node=>
        node.parentNode===overviewRuleBox&&node.isConnected&&node.ownerDocument===doc&&node.getRootNode()===root)&&
      !retiredOpeners.has(overviewRuleButton);
    return basis()&&metadataButtonCurrent(overviewRuleButton,overviewRuleBox)&&basis();
  }
  function overviewRuleChoiceIn(publication){
    const choice=overviewRuleChoices?.get(overviewRuleChoice.value),options=[...(overviewRuleChoices?.values()??[])],
      children=Array.from(overviewRuleChoice.children);
    if(children.length!==options.length+1||children[0]?.value!==''||
       options.some((row,index)=>row.option!==children[index+1]||row.option.value!==row.request.entity))return null;
    if(publication?.completeRoster!==true||!choice||choice.option.parentNode!==overviewRuleChoice||!choice.option.isConnected||
       choice.option.value!==choice.request.entity||choice.option.ownerDocument!==doc)return null;
    const request=choice.request,matches=publication.zones.filter(zone=>zone.members.some(row=>row.id===request.entity));
    const member=matches.length===1&&matches[0].id===request.anchor?memberIn(publication,request.anchor,request.entity):null;
    return member&&['on','off'].includes(member.state)?choice:null;
  }
  function overviewRulePhysical(ticket){
    return !!ticket&&!ticket.retired&&overviewRuleTicket===ticket&&levelEpoch===ticket.level&&admitted===ticket.admission&&
      overviewRuleLocal()&&overviewRuleTicket===ticket&&!ticket.retired&&overviewRuleChoice.value===ticket.choice.request.entity&&
      ticket.choice.option.parentNode===overviewRuleChoice&&
      (ticket.phase==='reading'||ticket.phase==='shown'&&ticket.panel?.parentNode===overviewRuleResult&&ticket.panel.isConnected&&
       ticket.panel.ownerDocument===doc&&ticket.traceControls?.parentNode===ticket.panel);
  }
  // One synchronous paint read, never a cached admission across a render,
  // user gesture, State delivery or await. Repeated pure graph/trace owner
  // callbacks share the exact pre/post publication, not authority.
  function overviewRuleProbeCurrent(probe){
    if(!probe||overviewRuleProbe!==probe||probe.lost)return false;
    const structural=()=>overviewRuleProbe===probe&&!probe.lost&&!disposed&&!withdrawn&&
      admitted===probe.admission&&admitted?.current===probe.lease&&overviewRulePhysical(probe.ticket)&&
      overviewRuleProbe===probe&&!probe.lost&&overviewRuleTicket===probe.ticket&&!probe.ticket.retired;
    const valid=structural()&&check(local)&&structural()&&overviewRuleChoiceIn(probe.publication)===probe.ticket.choice&&structural();
    if(!valid)probe.lost=true;return valid;
  }
  function overviewRulePublication(){
    const probe=overviewRuleProbe;
    return probe?overviewRuleProbeCurrent(probe)?probe.publication:null:fresh();
  }
  function overviewRuleBasis(ticket){
    const probe=overviewRuleProbe;
    if(probe)return probe.ticket===ticket&&overviewRuleProbeCurrent(probe);
    const physical=()=>overviewRulePhysical(ticket);
    if(!physical()||!current()||!physical())return false;
    const publication=fresh();
    const scope=()=>physical()&&current()&&physical()&&overviewRuleChoiceIn(lastPublication)===ticket.choice;
    const valid=!!publication&&overviewRuleChoiceIn(publication)===ticket.choice&&scope()&&
      check(()=>canReadOverviewFacts(ticket.choice.request,scope))&&scope();
    return valid&&physical();
  }
  function overviewRuleConfigCurrent(ticket){
    return own(ticket.facts,'automationConfig')===ticket.configEnvelope&&own(ticket.configEnvelope,'config')===ticket.configBody&&
      ruleConfigStamp(ticket.facts)===ticket.configStamp;
  }
  function overviewRuleGraphCurrent(ticket){
    if(!overviewRuleBasis(ticket)||!ticket.graph)return false;
    return overviewRuleConfigCurrent(ticket)&&check(ticket.graph.current)&&overviewRuleBasis(ticket)&&overviewRuleConfigCurrent(ticket);
  }
  function queueOverviewRulePaint(){
    if(overviewRuleReading||!brain||disposed||withdrawn)return;
    const level=levelEpoch;
    queueMicrotask(()=>{if(levelEpoch===level&&!selected&&rendererView?.dataset.brainLevel==='overview'&&current())brain?.refreshOverviewRuleLink?.();});
  }
  function clearOverviewRuleEffect(ticket,redraw=true){
    if(!ticket?.effect)return;
    const note=ticket.effectStatus;ticket.effect=null;ticket.effectStatus=null;note?.remove();
    if(redraw&&overviewRuleTicket===ticket)queueOverviewRulePaint();
  }
  function clearOverviewRuleTrace(ticket,message,redraw=true){
    if(!ticket||overviewRuleTicket!==ticket)return;
    clearTimeout(ticket.traceTimer);ticket.traceTimer=null;
    const had=!!ticket.historicalPair||!!ticket.effect;ticket.trace=null;ticket.historicalPair=null;clearOverviewRuleEffect(ticket,false);
    if(ticket.traceStatus)ticket.traceStatus.textContent=message;
    if(had&&redraw)queueOverviewRulePaint();
  }
  function retireOverviewRule(message='Regelverbindung nicht mehr aktuell.'){
    const ticket=overviewRuleTicket;overviewRuleTicket=null;
    if(ticket){
      ticket.retired=true;clearTimeout(ticket.traceTimer);ticket.traceTimer=null;clearOverviewRuleEffect(ticket,false);
      overviewRuleResult.replaceChildren();overviewRuleStatus.textContent=message;queueOverviewRulePaint();
    }
  }
  function currentOverviewRulePair(){
    const ticket=overviewRuleTicket;
    if(!ticket||ticket.phase!=='shown'||overviewRuleReading)return null;
    overviewRuleReading=true;
    const deny=()=>{if(overviewRuleTicket===ticket)retireOverviewRule();return null;};
    try{
      const publication=fresh();
      if(!publication||overviewRuleChoiceIn(publication)!==ticket.choice||!overviewRulePhysical(ticket))return deny();
      const probe={ticket,admission:admitted,lease:admitted.current,publication,lost:false};
      overviewRuleProbe=probe;
      const scope=()=>overviewRuleProbeCurrent(probe);
      const eligible=()=>scope()&&check(()=>canReadOverviewFacts(ticket.choice.request,scope))&&scope();
      if(!eligible()||!overviewRuleGraphCurrent(ticket))return deny();
      if(ticket.trace&&!check(ticket.trace.current))clearOverviewRuleTrace(ticket,'Regelspur nicht mehr aktuell.',false);
      // A fresh exact same admission after the semantic reads. No State
      // value or physical occurrence omitted from the original owner feed
      // can be adopted by reusing the earlier in-call publication.
      if(!eligible())return deny();
      const latest=fresh();
      if(!latest||latest.current!==probe.lease||!scope()||overviewRuleChoiceIn(latest)!==ticket.choice)return deny();
      probe.publication=latest;
      if(!overviewRuleGraphCurrent(ticket)||!current()||!scope())return deny();
      if(ticket.trace&&!check(ticket.trace.current))clearOverviewRuleTrace(ticket,'Regelspur nicht mehr aktuell.',false);
      const effect=ticket.effect,note=ticket.effectStatus;
      if(effect){
        const physical=()=>overviewRuleTicket===ticket&&!ticket.retired&&ticket.effect===effect&&ticket.effectStatus===note&&
          note?.parentNode===ticket.panel&&note.isConnected&&note.ownerDocument===doc&&!note.hidden;
        const pair=physical()&&scope()?effect.currentPair():null;
        if(pair&&physical()&&!probe.lost&&overviewRuleConfigCurrent(ticket))return pair;
        if(ticket.effect===effect)clearOverviewRuleEffect(ticket,false);
        if(!scope()||!overviewRuleConfigCurrent(ticket))return deny();
        if(ticket.trace&&!check(ticket.trace.current))clearOverviewRuleTrace(ticket,'Regelspur nicht mehr aktuell.',false);
      }
      return scope()&&overviewRuleConfigCurrent(ticket)&&overviewRuleTicket===ticket&&!ticket.retired?(ticket.historicalPair??ticket.pair):deny();
    }catch{return deny();}
    finally{overviewRuleProbe=null;overviewRuleReading=false;}
  }
  function syncOverviewRuleInvitation(publication){
    if(!overviewRuleBox)return;
    const show=!overviewRuleSurfaceRetired&&!disposed&&!withdrawn&&rendererView?.dataset.brainLevel==='overview'&&!selected&&!initialSelection&&
      !doc.hidden&&doc.visibilityState!=='hidden'&&publication?.completeRoster===true;
    overviewRuleBox.hidden=!show;overviewRuleButton.disabled=true;
    if(!show){retireOverviewRule();return;}
    if(!overviewRuleChoices){
      const ids=new Map();
      for(const zone of publication.zones)for(const member of zone.members)if(/^automation\.[a-z0-9_]{1,128}$/.test(member.id)){
        ids.set(member.id,ids.has(member.id)?null:{zone,member});
      }
      overviewRuleChoices=new Map();
      if(ids.size>2048){overviewRuleStatus.textContent='Zu viele Regeln für eine eindeutige Auswahl.';return;}
      const placeholder=element('option','Regel auswählen');placeholder.value='';overviewRuleChoice.append(placeholder);overviewRuleChoice.value='';
      for(const [entity,entry] of [...ids].sort(([a],[b])=>a<b?-1:a>b?1:0)){
        if(!entry)continue;
        const request=Object.freeze({anchor:entry.zone.id,entity,kind:'automation'}),option=element('option');
        option.value=entity;option.setAttribute('data-stock-overview-rule-anchor',request.anchor);overviewRuleChoice.append(option);overviewRuleChoices.set(entity,Object.freeze({request,option}));
      }
    }
    for(const choice of overviewRuleChoices.values()){
      const zone=zoneIn(publication,choice.request.anchor),member=memberIn(publication,choice.request.anchor,choice.request.entity);
      if(zone&&member)choice.option.textContent=memberName(zone.id)+' · '+member.name+' ('+member.id+')';
    }
    const choice=overviewRuleChoiceIn(publication);
    overviewRuleButton.setAttribute('data-stock-overview-rule-anchor',choice?.request.anchor??'');
    overviewRuleButton.setAttribute('data-stock-overview-rule-entity',choice?.request.entity??'');
    overviewRuleButton.setAttribute('data-stock-overview-rule-control','facts');
    const scope=()=>overviewRuleLocal()&&current()&&overviewRuleLocal()&&overviewRuleChoiceIn(lastPublication)===choice;
    overviewRuleButton.disabled=!!overviewRuleFlight||!choice||!scope()||!check(()=>canReadOverviewFacts(choice.request,scope))||!scope();
    const ticket=overviewRuleTicket;
    if(ticket?.phase==='shown'){
      if(!overviewRuleGraphCurrent(ticket)){if(overviewRuleTicket===ticket)retireOverviewRule();}
      else{
        ticket.heading.textContent=memberIn(publication,ticket.choice.request.anchor,ticket.choice.request.entity)?.name??ticket.graph.rule.name;
        ticket.summary.textContent='Konfiguriert · '+memberName(ticket.pair.from)+' → '+memberName(ticket.pair.to)+' · Konfiguration allein belegt keine Ausführung.';
        if(ticket.trace&&!check(ticket.trace.current))clearOverviewRuleTrace(ticket,'Regelspur nicht mehr aktuell.');
        else if(ticket.effect&&!check(ticket.effect.current)){clearOverviewRuleEffect(ticket);if(overviewRuleTicket===ticket&&ticket.trace)scheduleTraceExpiry(ticket,ticket.trace);}
      }
    }
  }
  async function openOverviewRule(event){
    if(overviewRuleFlight||overviewRuleButton.disabled||event?.type!=='click'||!metadataClick(event,overviewRuleButton)||!overviewRuleLocal())return;
    const publication=fresh(),choice=overviewRuleChoiceIn(publication);
    if(!choice||!metadataClick(event,overviewRuleButton))return;
    retireOverviewRule('');
    const ticket={admission:admitted,level:levelEpoch,choice,phase:'reading',retired:false,trace:null,traceTimer:null};
    overviewRuleTicket=overviewRuleFlight=ticket;overviewRuleStatus.textContent='Konfiguration wird gelesen …';
    const custody=metadataCustody(overviewRuleButton,event,
      ()=>overviewRuleFlight===ticket&&overviewRuleBasis(ticket),()=>overviewRuleBasis(ticket));
    const pending=custody.value.isCurrent;
    try{
      if(!pending()||!metadataClick(event,overviewRuleButton))return;
      const read=readOverviewFacts(choice.request,custody.value);
      overviewRuleButton.disabled=true;
      const [facts,module]=await Promise.all([read,loadRuleProjection()]);
      if(!pending())return;
      const {anchor,entity}=choice.request;
      Object.assign(ticket,{facts,configEnvelope:own(facts,'automationConfig'),configStamp:ruleConfigStamp(facts)});
      ticket.configBody=own(ticket.configEnvelope,'config');
      const graph=ticket.configStamp===null?null:module.projectDirectStockBrainRule(publication,anchor,entity,facts,()=>overviewRuleBasis(ticket),overviewRulePublication);
      const pair=graph&&check(graph.current)&&configuredOverviewPair(fresh(),choice.request,graph.rule);
      if(!pair||!pending()||ruleConfigStamp(facts)!==ticket.configStamp){retireOverviewRule('Keine eindeutige zonenübergreifende Regelverbindung bestätigt.');return;}
      ticket.graph=graph;ticket.pair=pair;
      const panel=element('div'),heading=element('h3',graph.rule.name),summary=element('p','Konfiguriert · '+memberName(pair.from)+' → '+memberName(pair.to)+
        ' · Konfiguration allein belegt keine Ausführung.');
      panel.append(heading,summary);ticket.heading=heading;ticket.summary=summary;ticket.panel=panel;ticket.traceStatus=element('p','Regelspur beim Lesen auswählen.');
      ticket.traceStatus.setAttribute('role','status');ticket.traceControls=element('div');ticket.traceControls.setAttribute('data-stock-overview-rule-traces','');ticket.traceButtons=[];
      panel.append(ticket.traceStatus,ticket.traceControls);overviewRuleResult.append(panel);
      ticket.phase='shown';custody.finish();
      if(!overviewRuleGraphCurrent(ticket)){retireOverviewRule();return;}
      overviewRuleStatus.textContent='1 ausgewählte Regel geprüft.';
      const list=traceChoices(facts);ticket.list=list;
      if(list&&typeof readOverviewTrace==='function'){
        if(list.diagnostic)panel.append(element('p','Weitere Diagnoseeinträge ohne bestätigten Regelpfad.'));
        for(const entry of list.choices){
          const button=element('button','Regelspur vom '+new Date(entry.start).toLocaleString('de-DE'));button.type='button';
          button.setAttribute('data-stock-overview-rule-anchor',anchor);button.setAttribute('data-stock-overview-rule-entity',entity);
          button.setAttribute('data-stock-overview-rule-control','trace');button.setAttribute('data-stock-overview-rule-run',entry.id);
          ticket.traceControls.append(button);ticket.traceButtons.push(button);
          button.onclick=traceEvent=>void openOverviewTrace(ticket,entry,button,traceEvent);
        }
      }
      if(!ticket.traceButtons.length)ticket.traceStatus.textContent='Keine auswählbare belegte Regelspur in der gelesenen Liste.';
      if(!overviewRuleGraphCurrent(ticket)){retireOverviewRule();return;}
      queueOverviewRulePaint();
    }catch{if(overviewRuleTicket===ticket)retireOverviewRule('Regelstruktur nicht bestätigt.');}
    finally{
      custody.finish();if(overviewRuleFlight===ticket)overviewRuleFlight=null;
      if(overviewRuleTicket===ticket&&ticket.phase==='reading')retireOverviewRule('Regelstruktur nicht bestätigt.');
      syncOverviewRuleInvitation(lastPublication);
    }
  }
  async function openOverviewTrace(ticket,choice,button,event){
    const exactList=()=>{const list=traceChoices(ticket.facts);return !!list&&list.rows===ticket.list?.rows&&
      list.signature===ticket.list.signature&&ticket.list.choices.includes(choice);};
    const eligible=()=>overviewRuleGraphCurrent(ticket)&&exactList()&&ticket.traceButtons.includes(button)&&metadataButtonCurrent(button,ticket.traceControls);
    if(overviewRuleFlight||button.disabled||event?.type!=='click'||!metadataClick(event,button)||!eligible())return;
    clearOverviewRuleTrace(ticket,'Regelspur wird gelesen …');
    const attempt={ticket};overviewRuleFlight=attempt;let snapshot=null;
    const custody=metadataCustody(button,event,()=>overviewRuleFlight===attempt&&eligible(),
      ()=>!!snapshot&&ticket.trace===snapshot&&eligible());
    const pending=custody.value.isCurrent;
    try{
      const publication=fresh(),{anchor,entity}=ticket.choice.request,facts=ticket.facts;
      if(!publication||!pending()||!metadataClick(event,button))return;
      const read=readOverviewTrace(Object.freeze({anchor,entity,kind:'automation',runId:choice.id,
        publicationCurrent:own(facts,'publicationCurrent'),factsCurrent:own(facts,'current')}),custody.value);
      button.disabled=true;
      const [receipt,module]=await Promise.all([read,loadTraceProjection()]);
      if(!pending())return;
      const bound=Object.freeze({anchor:own(facts,'anchor'),entity:own(facts,'entity'),kind:own(facts,'kind'),
        current:own(facts,'current'),publicationCurrent:own(facts,'publicationCurrent'),
        registry:own(facts,'registry'),state:own(facts,'state'),automationConfig:own(facts,'automationConfig'),
        traceList:own(facts,'traceList'),traceRead:receipt});
      const traceCurrent=()=>eligible()&&(overviewRuleFlight===attempt||!!snapshot&&ticket.trace===snapshot);
      snapshot=module.projectDirectStockBrainTrace(publication,anchor,entity,bound,choice.id,traceCurrent,overviewRulePublication);
      if(!snapshot||!check(snapshot.current)||!pending()){ticket.traceStatus.textContent='Regelspur nicht bestätigt.';return;}
      ticket.trace=snapshot;custody.finish();
      const last=snapshot.rendererHistorical,target=ticket.graph.rule.steps.find(row=>row.path===ticket.pair.step)?.targets;
      if(snapshot.status==='historical-finished'&&last?.action_path===ticket.pair.step&&target?.length===1&&last.resolved_targets?.length===1&&last.resolved_targets[0]===target[0]){
        ticket.historicalPair=Object.freeze({...ticket.pair,kind:'historical'});
      }
      if(!check(snapshot.current)||!eligible()){clearOverviewRuleTrace(ticket,'Regelspur nicht mehr aktuell.');return;}
      ticket.traceStatus.textContent=ticket.historicalPair?'Historische Regelspur · Zielschritt im gelesenen Lauf erreicht. Keine bestätigte Gerätewirkung.':
        snapshot.status==='historical-blocked'?'Historische Regelspur: Bedingung nicht erfüllt.':
        snapshot.status==='historical-timeout'?'Historische Regelspur: Wartepfad abgebrochen.':
        snapshot.waitingAtRead?'Regelspur beim Lesen: Wartepfad erreicht, nicht abgeschlossen.':
          'Regelspur beim Lesen · kein historisch bestätigter Zielschritt. Keine laufend bestätigte Ausführung.';
      // Only an actual finished historical target plus the exact overview
      // owner State receipt can provide the separate current relation.
      const readEffect=own(receipt,'readCurrentEffect');
      if(ticket.historicalPair&&typeof readEffect==='function'&&typeof module.projectDirectStockBrainOverviewEffect==='function'&&
         check(snapshot.current)&&eligible()){
        const effect=module.projectDirectStockBrainOverviewEffect(publication,anchor,entity,bound,choice.id,traceCurrent,overviewRulePublication,readEffect,ticket.historicalPair);
        if(effect?.current()===true&&check(snapshot.current)&&eligible()){
          ticket.effect=effect;
          const note=element('p','Regel beendet · aktueller HA-Nachlauf und eingeschaltetes Ziel im selben Laufkontext gemeldet. Keine bestätigte physische Gerätewirkung.');
          note.setAttribute('role','status');note.setAttribute('data-brain-current-stock-overview-effect','');ticket.effectStatus=note;
          ticket.panel.insertBefore(note,ticket.traceControls);
          if(!effect.current()||!eligible())clearOverviewRuleEffect(ticket,false);
        }
      }
      scheduleTraceExpiry(ticket,snapshot);queueOverviewRulePaint();
    }catch{clearOverviewRuleTrace(ticket,'Regelspur nicht bestätigt.');}
    finally{
      custody.finish();if(overviewRuleFlight===attempt)overviewRuleFlight=null;
      if(overviewRuleTicket===ticket&&button.parentNode===ticket.traceControls)button.disabled=false;
      syncOverviewRuleInvitation(lastPublication);
    }
  }

  function mountTraceChoices(ticket){
    if(typeof readSelectedTrace!=='function'||!ruleCurrent(ticket))return;
    const list=traceChoices(ticket.facts);if(!list)return;
    const status=element('p','Regelspur beim Lesen auswählen. Keine laufende Ausführung daraus abgeleitet.');
    status.setAttribute('role','status');ticket.traceStatus=status;ticket.list=list;ticket.panel.append(status);captureTraceStatus(ticket);
    if(list.diagnostic)ticket.panel.append(element('p','Weitere Diagnoseeinträge ohne bestätigten Regelpfad.'));
    const controls=element('div');ticket.panel.append(controls);ticket.traceControls=controls;
    for(const choice of list.choices){
      const button=element('button','Regelspur vom '+new Date(choice.start).toLocaleString('de-DE'));button.type='button';
      controls.append(button);button.onclick=event=>void openTrace(ticket,choice,button,event);
    }
    if(!list.choices.length&&!writeTraceStatus(ticket,'Keine auswählbare belegte Regelspur in der gelesenen Liste.'))retireRule(true);
  }
  async function openTrace(ticket,choice,button,event){
    const eligible=()=>ruleCurrent(ticket)&&rendererView.dataset.brainLevel==='rule'&&!ruleReadout.hidden&&
      ticket.traceControls.parentNode===ticket.panel&&metadataButtonCurrent(button,ticket.traceControls);
    const exactList=()=>{const list=traceChoices(ticket.facts);return !!list&&list.rows===ticket.list.rows&&
      list.signature===ticket.list.signature&&ticket.list.choices.includes(choice);};
    if(ticket.traceAttempt||!eligible()||!metadataClick(event,button))return;
    if(!exactList()){clearTrace(ticket,'Regelspurliste nicht mehr aktuell.',true);return;}
    clearTrace(ticket,'Regelspur wird gelesen …',true);
    if(!eligible()||!exactList())return;
    const attempt={button};ticket.traceAttempt=attempt;button.disabled=true;
    let snapshot=null;
    const custody=metadataCustody(button,event,
      ()=>ticket.traceAttempt===attempt&&eligible()&&exactList(),
      ()=>!!snapshot&&ticket.trace===snapshot&&eligible()&&exactList());
    const pending=custody.value.isCurrent;
    try{
      const publication=fresh(),facts=ticket.facts,anchor=ticket.selection.anchor,entity=ticket.entity;
      if(!publication||!pending())return;
      if(!sameRuleModel(ticket,publication)){if(ruleTicket===ticket)retireRule(true);return;}
      if(!pending()||!metadataClick(event,button))return;
      const read=readSelectedTrace(Object.freeze({anchor,entity,kind:'automation',runId:choice.id,
        publicationCurrent:own(facts,'publicationCurrent'),factsCurrent:own(facts,'current')}),custody.value);
      const [receipt,module]=await Promise.all([read,loadTraceProjection()]);
      if(!pending())return;
      if(!sameRuleModel(ticket,publication)){if(ruleTicket===ticket)retireRule(true);return;}
      const bound=Object.freeze({anchor:own(facts,'anchor'),entity:own(facts,'entity'),kind:own(facts,'kind'),
        current:own(facts,'current'),publicationCurrent:own(facts,'publicationCurrent'),
        registry:own(facts,'registry'),state:own(facts,'state'),automationConfig:own(facts,'automationConfig'),
        traceList:own(facts,'traceList'),traceRead:receipt});
      const selectedTraceCurrent=()=>ruleBasis(ticket)&&rendererView.dataset.brainLevel==='rule'&&exactList()&&
          (ticket.traceAttempt===attempt||!!snapshot&&ticket.trace===snapshot);
      snapshot=module.projectDirectStockBrainTrace(publication,anchor,entity,bound,choice.id,selectedTraceCurrent,fresh);
      if(!snapshot||!check(snapshot.current)||!pending()){if(!writeTraceStatus(ticket,'Regelspur nicht bestätigt.')&&ruleTicket===ticket)retireRule(true);return;}
      ticket.trace=snapshot;custody.finish();
      if(snapshot.rendererHistorical){
        brain.showRun(anchor,false,snapshot.rendererHistorical);
        if(!brain.historicalSelectionCurrent(anchor,snapshot.rendererHistorical)||!snapshot.current()||!eligible()){
          clearTrace(ticket,'Regelspur nicht mehr aktuell.',true);return;
        }
      }
      if(!snapshot.current()||!eligible()){clearTrace(ticket,'Regelspur nicht mehr aktuell.',true);return;}
      const text=snapshot.status==='historical-finished'?'Historische Regelspur: erreichte Schritte, keine bestätigte Gerätewirkung.':
        snapshot.status==='historical-blocked'?'Historische Regelspur: Bedingung nicht erfüllt.':
        snapshot.status==='historical-timeout'?'Historische Regelspur: Wartepfad abgebrochen.':
        snapshot.waitingAtRead?'Regelspur beim Lesen: Wartepfad erreicht, nicht abgeschlossen.':
          'Regelspur beim Lesen: erreichte Schritte, keine laufend bestätigte Ausführung.';
      const step=snapshot.waitingAtRead&&ticket.graph.rule.steps.findIndex(row=>row.path===snapshot.waitingAtRead.path);
      if(!writeTraceStatus(ticket,text+(Number.isInteger(step)&&step>=0?' Konfigurierter Regelschritt '+(step+1)+'.':'')+
        historicalConditionStatus(snapshot,ticket.graph.rule))){retireRule(true);return;}
      // A verified, actually reached unfinished wait may supply just the
      // already configured input/rule/condition/wait associations. It is
      // an at-read observation with the same four-second trace deadline.
      if(typeof brain.refreshCurrentStockWaiting==='function'&&snapshot.waitingAtRead&&snapshot.current()&&eligible()){
        const waiting=waitingPresentation(snapshot,anchor,entity);
        if(waiting&&snapshot.current()&&eligible()){
          ticket.waiting=waiting;
          if(!writeTraceStatus(ticket,'Regelspur beim Lesen: Wartepfad erreicht, nicht abgeschlossen. Belegte kurze Momentaufnahme · Zielschritt noch nicht bestätigt.'+
            (waiting.rows.conditions.some(row=>row[2]===false)?' Bedingung nicht erfüllt · Sonst-Zweig erreicht.':'')+
            (Number.isInteger(step)&&step>=0?' Konfigurierter Regelschritt '+(step+1)+'.':''))){retireRule(true);return;}
          brain.refreshCurrentStockWaiting();
          if(ticket.waiting===waiting&&(!snapshot.current()||!eligible()))clearTrace(ticket,'Regelspur nicht mehr aktuell.',true);
        }
      }
      // Only a finished exact trace may offer a separate current reported
      // State relation. The owner callback is receipt-bound and read-free.
      // No running script, physical hardware response or native timer proof.
      const readEffect=own(receipt,'readCurrentEffect');
      if(snapshot.rendererHistorical&&typeof readEffect==='function'&&typeof module.projectDirectStockBrainLiveEffect==='function'&&
         typeof brain.refreshCurrentStockEffect==='function'&&snapshot.current()&&eligible()){
        const effect=module.projectDirectStockBrainLiveEffect(publication,anchor,entity,bound,choice.id,selectedTraceCurrent,fresh,readEffect);
        if(effect?.current()===true&&snapshot.current()&&eligible()){
          ticket.effect=effect;
          const note=element('p','Regel beendet · aktueller HA-Nachlauf und eingeschaltetes Ziel im selben Laufkontext gemeldet. Keine bestätigte physische Gerätewirkung.');
          note.setAttribute('data-brain-current-stock-effect','');note.setAttribute('role','status');
          ticket.effectStatus=note;ticket.panel.insertBefore(note,ticket.traceControls);
          brain.refreshCurrentStockEffect();
          if(!effect.current()||!eligible())clearEffect(ticket);
        }
      }
      // One timer for the next exact expiry. A retired effect never renews
      // the historical receipt; its original deadline remains independent.
      if(ruleTicket===ticket&&ticket.trace===snapshot)scheduleTraceExpiry(ticket,snapshot);
    }catch{if(pending()||snapshot&&ticket.trace===snapshot)clearTrace(ticket,'Regelspur nicht bestätigt.',true);}
    finally{
      custody.finish();
      if(ticket.traceAttempt===attempt){
        ticket.traceAttempt=null;
        // A retired or rejected read cannot leave a visible pending report.
        // Preserve the exact owned status and existing rule authority; never
        // publish evidence or re-admit a lost trace flight here.
        if(ruleTicket===ticket&&!ticket.retired&&!ticket.trace&&ticket.traceStatusProof?.text==='Regelspur wird gelesen …'){
          if(!ruleCurrent(ticket)||!writeTraceStatus(ticket,'Regelspur nicht mehr aktuell.')){
            if(ruleTicket===ticket&&!ticket.retired)retireRule(true);
          }
        }
        if(ruleTicket===ticket&&!ticket.retired&&button.parentNode===ticket.traceControls)button.disabled=false;
      }
    }
  }
  // Existing renderer accepts a local State-shaped *presentation map* for
  // occupancy/reading updates. Only the producer's admitted normalized State
  // values are used. No attributes, contexts or run/target facts are invented.
  function renderStates(publication){return directBrainRenderStates(publication);}
  function clearOverviewActivity(){
    overviewActivityBaseline=null;overviewActivityEpoch++;brain?.clearObservedOverviewActivity?.();
  }
  // Existing normalized publication only. An observed member State change
  // is not a rule/path, device effect, presence assertion or physical room
  // movement. Shared members and unknown observations cannot attribute it.
  function refreshOverviewActivity(publication){
    const overviewCurrent=()=>!withdrawn&&!disposed&&selected===null&&rendererView?.dataset.brainLevel==='overview'&&
      owns()&&!rendererView.hidden&&!doc.hidden&&doc.visibilityState!=='hidden'&&current();
    if(!publication||publication.completeRoster!==true||publication.current!==admitted?.current||publication.zones.length>13||!overviewCurrent()){clearOverviewActivity();return;}
    const states=new Map(),lease=publication.current;
    for(const zone of publication.zones)for(const member of zone.members){
      const id=member.id,domain=id.split('.')[0];
      if(states.has(id)){states.set(id,null);continue;}
      const allowed=['binary_sensor','light','switch'].includes(domain)?['on','off']:
        domain==='media_player'?['on','off','idle','standby','playing','paused','buffering']:[];
      states.set(id,allowed.includes(member.state)?{anchor:zone.id,state:member.state}:null);
    }
    const prior=overviewActivityBaseline;overviewActivityBaseline={lease,states};
    if(!prior||prior.lease!==lease)return;
    const anchors=new Set();
    for(const [id,value] of states){
      const previous=prior.states.get(id);
      if(value&&previous&&previous.anchor===value.anchor&&previous.state!==value.state)anchors.add(value.anchor);
    }
    if(!anchors.size||!overviewCurrent())return;
    const epoch=levelEpoch,activityEpoch=overviewActivityEpoch,basis=()=>levelEpoch===epoch&&overviewActivityEpoch===activityEpoch&&overviewActivityBaseline?.lease===lease;
    const scope=()=>basis()&&overviewCurrent()&&basis();
    brain?.showObservedOverviewActivity?.(Object.freeze([...anchors]),scope);
  }
  function refresh(publication){
    if(!brain||!publication||!current())return;
    if(ruleTicket?.phase==='shown'){
      const ticket=ruleTicket;
      // Same existing State delivery, same owner and exact configured model.
      // Retire before any stale configured or historical route is retained.
      if(!ruleCurrent(ticket)||!sameRuleModel(ticket,publication)){if(ruleTicket===ticket)retireRule(true);return;}
    }
    if(ruleTicket?.trace&&!ruleTicket.trace.current())clearTrace(ruleTicket,'Regelspur nicht mehr aktuell.',true);
    else if(ruleTicket?.effect&&!ruleTicket.effect.current()){const ticket=ruleTicket,snapshot=ticket.trace;clearEffect(ticket);if(snapshot&&ruleTicket===ticket)scheduleTraceExpiry(ticket,snapshot);}
    const labels=labelsFor(publication);
    if(labels&&publication.zones.some(({id})=>labels.get(id)!==zoneLabels?.get(id))){
      zoneLabels=labels;brain.updateZoneLabels?.(labels);
      if(!current())return;
    }
    brain.updateSensors(renderStates(publication));if(!current())return;refreshOverviewActivity(publication);if(!current())return;paintDetail(publication);syncMotionInvitation();syncOverviewRuleInvitation(publication);
    if(sensorRead){
      const read=sensorRead,{ticket,entity,slot,node}=read;
      if(selected!==ticket||!slot.isConnected||!surface.contains(slot)||node.parentNode!==slot||
         read.selectedHistory&&!sensorReadPhysical(read)){retireSensorRead();return;}
      const member=memberIn(publication,ticket.anchor,entity);if(member)node.textContent=stockSnapshotText(member);
    }
  }

  // Motion history is an explicit overview read only. The existing owner
  // compares local relevance and current Stock identity; this view receives
  // only bounded historical aggregates, never Recorder rows or a sender.
  const motionOverview=()=>!!motionReadout&&!motionSurfaceRetired&&!disposed&&!withdrawn&&owns()&&!doc.hidden&&doc.visibilityState!=='hidden'&&
    [motionButton,motionStatus,motionCoverage,motionPairs].every(node=>node.parentNode===motionReadout&&node.ownerDocument===doc&&node.isConnected)&&
    !retiredOpeners.has(motionButton)&&
    rendererView?.dataset.brainLevel==='overview'&&!selected&&!initialSelection;
  function motionNames(publication,anchors){
    const labels=labelsFor(publication),zones=new Map(publication.zones.map(zone=>[zone.id,zone])),names=new Map();
    for(const id of anchors){
      const zone=zones.get(id);if(!zone)return null;
      names.set(id,labels?.get(id)??zoneNavigationName(zone.name)+' · '+id);
    }
    return names;
  }
  function motionCohort(publication,withNames=false){
    if(publication?.completeRoster!==true||publication.current!==admitted?.current)return null;
    const anchors=[],members=new Set();
    for(const zone of publication.zones){
      const ids=zone.members.filter(row=>row.motionEligible===true).map(row=>row.id);
      if(!ids.length)continue;
      if(ids.some(id=>!/^binary_sensor\.[a-z0-9_]{1,192}$/.test(id)||members.has(id))||ids.length!==new Set(ids).size)return null;
      for(const id of ids)members.add(id);
      if(members.size>48)return null;
      anchors.push(zone.id);
    }
    if(anchors.length<2)return null;
    return {anchors:Object.freeze(anchors),names:withNames?motionNames(publication,anchors):null};
  }
  function syncMotionInvitation(){
    if(!motionReadout)return;
    const overview=motionOverview();
    motionSlot.hidden=motionReadout.hidden=!overview;
    const eligible=overview&&!!motionCohort(lastPublication);
    motionButton.disabled=!eligible||!!motionFlight;
    if(eligible&&motionEligibleLast===false&&!motionTicket&&!motionFlight)motionStatus.textContent='';
    if(overview&&!eligible&&!motionTicket&&!motionFlight)motionStatus.textContent='Für den Vergleich sind mindestens zwei vollständig aktuelle Zonen mit insgesamt höchstens 48 eindeutig zugeordneten Bewegungsmeldern erforderlich.';
    motionEligibleLast=eligible;
    const ticket=motionTicket;
    if(overview&&ticket?.displayRows){
      const names=motionNames(lastPublication,ticket.anchors);
      if(!names){retireMotion('Bewegungsfolgen nicht mehr aktuell zugeordnet.');return;}
      for(const row of ticket.displayRows)row.labels.textContent=names.get(row.a)+' ↔ '+names.get(row.b);
    }
  }
  function retireMotion(message=''){
    const ticket=motionTicket;motionTicket=null;
    if(ticket)ticket.retired=true;
    if(!motionReadout)return;
    motionPairs.replaceChildren();motionPairs.hidden=true;motionCoverage.textContent='';motionCoverage.hidden=true;
    motionStatus.textContent=message;
    syncMotionInvitation();
  }
  function motionPhysical(ticket){
    if(!ticket||ticket.retired||motionTicket!==ticket)return false;
    const valid=motionOverview()&&motionReadout.open===true&&!motionReadout.hidden&&
      levelEpoch===ticket.level&&admitted===ticket.admission&&metadataButtonCurrent(motionButton,motionReadout)&&
      motionOverview()&&motionTicket===ticket&&!ticket.retired;
    if(!valid&&motionTicket===ticket)retireMotion('Bewegungsfolgen nicht mehr aktuell zugeordnet.');
    return valid;
  }
  function motionResult(receipt,scope){
    // Closed public summary shape from the one owner read. Zone labels are
    // resolved from the admitted display roster, never taken from the reply.
    const summary=own(receipt,'summary'),receiptCurrent=own(receipt,'current');
    if(!receipt||!summary||!Object.isFrozen(receipt)||Reflect.ownKeys(receipt).length!==2||typeof receiptCurrent!=='function'||!Object.isFrozen(summary)||
       own(summary,'schema')!=='pilotsuite-motion-routes/1'||own(summary,'window_hours')!==6||own(summary,'max_gap_seconds')!==45||
       own(summary,'fullCoverage')!==false||typeof own(summary,'gaps')!=='boolean')return null;
    const start=own(summary,'window_start'),end=own(summary,'window_end'),coverage=own(summary,'zone_coverage'),edges=own(summary,'zones'),places=own(summary,'places');
    if(!Number.isFinite(start)||!Number.isFinite(end)||Math.abs(end-start-21600)>0.00001||!dense(coverage)||coverage.length<2||coverage.length>scope.anchors.length||
       !dense(edges)||edges.length>1128||!dense(places)||places.length)return null;
    const rows=new Map(),number=(value,max)=>Number.isSafeInteger(value)&&value>=0&&value<=max;
    let assigned=0,recorded=0,usable=0;
    for(const row of coverage){
      const id=own(row,'anchor'),a=own(row,'assigned'),r=own(row,'recorded'),u=own(row,'usable');
      if(!Object.isFrozen(row)||Reflect.ownKeys(row).length!==4||!scope.names.has(id)||rows.has(id)||
         !number(a,48)||a===0||!number(r,a)||!number(u,r))return null;
      rows.set(id,row);assigned+=a;recorded+=r;usable+=u;
    }
    if(assigned>48||assigned!==own(summary,'assigned_inputs')||recorded!==own(summary,'recorded_inputs'))return null;
    const seen=new Set(),directions=[];
    for(const row of edges){
      const a=own(row,'a'),b=own(row,'b'),ab=own(row,'a_to_b'),ba=own(row,'b_to_a'),key=a+'\0'+b;
      if(!Object.isFrozen(row)||Reflect.ownKeys(row).length!==5||typeof a!=='string'||typeof b!=='string'||a>=b||!rows.has(a)||!rows.has(b)||
         seen.has(key)||own(row,'confirmed')!==false||!number(ab,25000)||!number(ba,25000)||ab+ba===0)return null;
      seen.add(key);directions.push({a,b,ab,ba});
    }
    directions.sort((a,b)=>(b.ab+b.ba)-(a.ab+a.ba)||a.a.localeCompare(b.a)||a.b.localeCompare(b.b));
    return {receiptCurrent,rows,directions,assigned,recorded,usable,gaps:summary.gaps};
  }
  async function openMotion(event){
    if(!motionReadout||motionFlight||motionReadout.open!==true||motionReadout.hidden||motionButton.disabled||
       !metadataClick(event,motionButton)||event.type!=='click'||!metadataButtonCurrent(motionButton,motionReadout)||!motionOverview())return;
    const publication=fresh(),scope=motionCohort(publication,true);
    if(!scope?.names||!metadataClick(event,motionButton)||!metadataButtonCurrent(motionButton,motionReadout)||!motionOverview())return;
    retireMotion();
    const ticket={admission:admitted,level:levelEpoch,retired:false,anchors:scope.anchors,displayRows:null};motionTicket=motionFlight=ticket;
    motionStatus.textContent='Relevanz und Bewegungsmeldungen werden geprüft …';
    const pending=()=>motionFlight===ticket&&motionPhysical(ticket),
      receiptCurrent=()=>motionPhysical(ticket),
      onRetired=()=>{if(motionTicket===ticket)retireMotion('Bewegungsfolgen nicht mehr aktuell zugeordnet oder nicht auswertbar.');};
    try{
      // Keep the actual trusted button enabled until the synchronous owner
      // callback has accepted its physical custody. No inventory projection
      // occurs inside these local callbacks; the owner checks the exact batch.
      const work=readMotionOverview(Object.freeze({anchors:scope.anchors}),Object.freeze({opener:motionButton,event,isCurrent:pending,receiptCurrent,onRetired}));
      if(motionFlight===ticket)motionButton.disabled=true;
      const receipt=await work;if(!pending())return;
      const result=motionResult(receipt,scope);
      if(!result||!check(result.receiptCurrent)||!pending()){retireMotion('Kein auswertbarer, aktuell zugeordneter Vergleich.');return;}
      const display=fresh(),names=display&&motionNames(display,scope.anchors);if(!names||!pending()){if(motionTicket===ticket)retireMotion('Bewegungsfolgen nicht mehr aktuell zugeordnet.');return;}
      motionCoverage.textContent=result.rows.size+' von '+scope.anchors.length+' angefragten Zonen · '+result.usable+' von '+result.assigned+
        ' relevanten Bewegungseingängen mit auswertbaren Meldungen ('+result.recorded+' mit Recorder-Meldungen).';
      motionCoverage.hidden=false;
      ticket.displayRows=[];
      for(const row of result.directions.slice(0,24)){
        const line=element('li'),labels=element('span',names.get(row.a)+' ↔ '+names.get(row.b));
        const values=element('strong',row.ab+' → / '+row.ba+' ←');line.append(labels,values);motionPairs.append(line);
        ticket.displayRows.push({a:row.a,b:row.b,labels});
      }
      motionPairs.hidden=result.directions.length===0;
      motionStatus.textContent=(result.directions.length===0?'Keine passende Folge in den verfügbaren Meldungen.':
        result.directions.length>24?'24 von '+result.directions.length+' beobachteten Paaren angezeigt.':result.directions.length+' beobachtete Zonenpaare.')+
        (result.gaps?' Datenlücken vorhanden.':'')+' Historischer Vergleich beim Lesen; keine vollständige Abdeckung.';
      if(!receiptCurrent()||!check(result.receiptCurrent))retireMotion('Bewegungsfolgen nicht mehr aktuell zugeordnet.');
    }catch{if(motionTicket===ticket)retireMotion('Kein auswertbarer Vergleich.');}
    finally{if(motionFlight===ticket){motionFlight=null;syncMotionInvitation();}}
  }

  // Same one-use presentation wait as the existing full Brain preselection
  // (2500 ms). Only a real anchored current overview can hand off a volume.
  // User interaction, a changed view or owner permanently spends the offer.
  function retireInitial(){
    const ticket=initialSelection;initialSelection=null;
    if(!ticket)return;
    clearTimeout(ticket.timer);ticket.timer=null;
    if(!disposed)status.textContent='Aktuelle Habitus-Zonen aus Home Assistant.';
    for(const type of initialInputs)surface.removeEventListener(type,manualInitialInput,true);
  }
  function manualInitialInput(event){if(event.isTrusted===true)retireInitial();}
  function settleInitial(ticket,reason){
    if(initialSelection!==ticket||!ticket)return;
    if(reason==='settled')ticket.settled=true;
    if(reason==='deadline')ticket.deadline=true;
    if(ticket.queued)return;ticket.queued=true;
    // The existing readiness callback is inside the anatomy renderer's
    // synchronous ready/fallback/cancel delivery. Do not drill reentrantly.
    queueMicrotask(()=>{
      ticket.queued=false;
      if(initialSelection!==ticket||!brain||ticket.level===null)return;
      if(!current()||selected||rendererView.dataset.brainLevel!=='overview'||levelEpoch!==ticket.level){retireInitial();return;}
      const publication=fresh();if(!zoneIn(publication,ticket.anchor)){retireInitial();return;}
      let ready=false;try{ready=!!brain.captureFailedDrillOverview();}catch{}
      if(!ready&&!ticket.settled&&!ticket.deadline)return;
      retireInitial();
      status.textContent=ready?'Aktuelle Habitus-Zonen aus Home Assistant.':
        'Aktuelle Habitus-Zonen · anatomische Zuordnung nicht bestätigt; symbolische Karte.';
      let applyCamera=null;try{applyCamera=ticket.cameraArrival?.()??null;}catch{}
      drill(ticket.anchor,ready,applyCamera);
    });
  }
  function overview(){
    if(!current())return;retireInitial();
    drainPhysical();rememberOpeners(selected);retireRule(false);retireOverviewRule('');selected=null;deviceAnatomyRenewal=null;retireSensorRead();anatomy.clearSelection();closeDetail();onLocation(null);syncMotionInvitation();syncOverviewRuleInvitation(lastPublication);
  }
  function selectedVolumePresentation(publication,zone,grouping,isCurrent){return directBrainSelectedVolumePresentation(anatomy,publication,zone,grouping,isCurrent);}
  function renewSelectedDeviceAnatomy(request,localCurrent){
    let renewal=null;
    try{
      if(!request||!Object.isFrozen(request)||Reflect.ownKeys(request).length!==6)return null;
      const anchor=own(request,'anchor'),device=own(request,'device'),entity=own(request,'entity'),unit=own(request,'unit'),
        visualId=own(request,'visualId'),members=own(request,'members'),ticket=selected;
      if(!ticket?.grouped||ticket.anchor!==anchor||rendererView?.dataset.brainLevel!=='device'||
         !/^[a-f0-9]{32}$/.test(device??'')||!/^registry:[a-f0-9]{32}$/.test(visualId??'')||
         !/^(?:sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(entity??'')||typeof unit!=='string'||
         !dense(members)||!members.length||members.length>128||new Set(members).size!==members.length||
         members.some(id=>typeof id!=='string'||!idPattern.test(id))||!members.includes(entity)||!check(localCurrent))return null;
      const publication=fresh(),zone=zoneIn(publication,anchor),grouping=devicePresentation(zone,publication?.completeRoster);
      if(!zone||publication.completeRoster!==true||own(zone,'visual_id')!==visualId||selected!==ticket||
         memberIn(publication,anchor,entity)?.unit!==unit||grouping?.devices.filter(row=>row.id===device&&
           row.entities.length===members.length&&[...row.entities].sort().every((id,i)=>id===members[i])).length!==1||
         !check(localCurrent))return null;
      // Exactly one owned local renewal; its replacement or any observed
      // contradiction retires this token without touching a newer one.
      renewal=Object.freeze({ticket,anchor,entity,unit});deviceAnatomyRenewal=renewal;
      const isCurrent=()=>{
        if(deviceAnatomyRenewal!==renewal)return false;
        if(selected===ticket&&check(localCurrent)&&selectedCurrent(anchor)&&selected===ticket&&
           memberIn(lastPublication,anchor,entity)?.unit===unit&&check(localCurrent)&&deviceAnatomyRenewal===renewal)return true;
        if(deviceAnatomyRenewal===renewal)deviceAnatomyRenewal=null;
        return false;
      };
      const presentation=selectedVolumePresentation(publication,zone,grouping,isCurrent);
      if(presentation&&isCurrent())return Object.freeze({presentation,current:isCurrent});
    }catch{}
    if(renewal&&deviceAnatomyRenewal===renewal)deviceAnatomyRenewal=null;
    return null;
  }
  function drill(anchor,allowSelectedAnatomy=true,applyInitialCamera=null){
    const publication=fresh(),zone=zoneIn(publication,anchor);if(!zone||!brain)return;retireInitial();retireMotion();retireOverviewRule('');
    drainPhysical();rememberOpeners(selected);const hadRule=!!ruleTicket;retireRule(false);closeDetail();retireSensorRead();deviceAnatomyRenewal=null;anatomy.clearSelection();
    const grouping=devicePresentation(zone,publication.completeRoster);
    const ticket=Object.freeze({anchor,ids:new Set(zone.members.map(row=>row.id)),grouped:!!grouping});selected=ticket;
    const isCurrent=()=>selected===ticket&&selectedCurrent(anchor);
    const {members,sensors,deviceScope}=directBrainSelectedZone(publication,zone,grouping,isCurrent);
    const names=selectedMemberLabels(zone);
    for(const row of members)row.name=names?.get(row.entity)??row.name;
    for(const row of sensors)row.name=names?.get(row.entity)??row.name;
    brain.showZone(anchor,[],sensors,true,false,members,deviceScope);
    // Existing normalized presentation handoff only after this fresh zone
    // has been selected; never use an old renderer, member or scope.

    if(hadRule)brain.clearRun();
    drainPhysical();rememberOpeners(ticket);
    let applied=false;
    if(typeof applyInitialCamera==='function'&&isCurrent())try{applied=applyInitialCamera()===true;}catch{}
    const presentation=allowSelectedAnatomy!==false?selectedVolumePresentation(publication,zone,grouping,isCurrent):null;
    const bound=presentation&&brain.showZoneAnatomy(presentation,isCurrent)===true;
    if(!isCurrent())return;
    const epoch=levelEpoch;
    let capture=applied&&bound&&brain.zoneCameraReturn?.(anchor,presentation.selectedVisualId);
    const take=()=>{
      const read=capture;capture=null;
      const valid=()=>current()&&selected===ticket&&levelEpoch===epoch&&!inspection&&!sensorRead&&
        rendererView.dataset.brainLevel==='zone'&&zoneIn(lastPublication,anchor)?.visual_id===presentation.selectedVisualId;
      if(!read||!valid())return null;
      const pose=read();return valid()?pose:null;
    };
    refresh(fresh());if(isCurrent())onLocation(anchor,capture?take:undefined);
  }
  const chooseZone=anchor=>{
    const publication=fresh();if(!zoneIn(publication,anchor)||click?.isTrusted!==true||click.eventPhase===0||
      !click.composedPath().includes(surface))return;
    retireInitial();onSelect(anchor);
  };
  if(!check(local)||typeof facade.readDirectStockPublication!=='function'||typeof facade.watchDirectStockPublication!=='function'){
    retire();return retire;
  }
  try{
    admitted=lastPublication=facade.readDirectStockPublication();signature=roster(admitted);
    if(signature===null||!current()){retire();return retire;}
    anatomy=createDirectStockBrainAnatomy(admitted,current);
    const anatomical=anatomy.current();
    status.textContent=anatomical?'Aktuelle Habitus-Zonen aus Home Assistant.':
      'Symbolische Karte · vollständige anatomische Zuordnung nicht bestätigt.';
    const sensorScopeCopy=typeof sensorHistoryMount==='function'?'Sensorverläufe in bestätigten Sensordetails auf Wunsch.':'Sensorverläufe sind hier noch nicht verfügbar.';
    const scopeNote=element('p',admitted.zones.some(zone=>!!devicePresentation(zone,admitted.completeRoster))?
      'Anwesenheit und aktuelle Messwerte aus Home Assistant. Physische Gerätegruppen nur aus exakt bestätigten, darstellbaren Zuordnungen; Positionen der Geräte sind schematisch. Konfigurierte Regelpfade und historische Regelspuren erscheinen nur bei belegter Auswahl. '+sensorScopeCopy:
      'Anwesenheit und aktuelle Messwerte aus Home Assistant. Physische Gerätegruppierung hier noch nicht bestätigt. Konfigurierte Regelpfade und historische Regelspuren erscheinen nur bei belegter Auswahl. '+sensorScopeCopy);
    pane.insertBefore(scopeNote,surface);
    pane.addEventListener('click',rememberClick,true);doc.addEventListener('visibilitychange',visibility);
    doc.defaultView?.addEventListener('pagehide',pagehide);
    // Drain both callback and synchronous records before issuing any new
    // action capability. A removed renderer opener or adopted control cannot
    // regain authority by reattachment before observer delivery.
    observer=new doc.defaultView.MutationObserver(physicalChanges);
    for(const owner of new Set([...ancestry.map(([,owner])=>owner),host,pane]))observer.observe(owner,{childList:true});
    observer.observe(surface,{childList:true,subtree:true});observer.observe(detail,{childList:true,subtree:true});observer.observe(ruleReadout,{childList:true,subtree:true,characterData:true});
    if(motionSlot)observer.observe(motionSlot,{childList:true,subtree:true});
    if(overviewRuleBox)observer.observe(overviewRuleBox,{childList:true,subtree:true});
    const delivery=facade.watchDirectStockPublication(()=>{
      const latest=fresh();if(!latest)return false;refresh(latest);return current();
    },deny);
    if(disposed||withdrawn){delivery?.stop();retire();return retire;}
    if(!delivery||typeof delivery.stop!=='function'){retire();return retire;}watch=delivery;
    void loadDirectStockBrainRenderer().then(module=>{
      const publication=fresh();if(!publication)return;
      const requested=selectedAnchor!==null?zoneIn(publication,selectedAnchor):null;
      if(requested&&anatomical){
        initialSelection={anchor:requested.id,level:null,settled:false,deadline:false,queued:false,timer:null};
        for(const type of initialInputs)surface.addEventListener(type,manualInitialInput,true);
      }
      zoneLabels=labelsFor(publication);
      const mounted=module.mountNativeBrain(surface,publication.zones.map(zone=>({anchor:zone.id,name:memberName(zone.id)})),{
        onSelect:chooseZone,onDrill:drill,onOverview:overview,memberName,
        onSensorDetail:(anchor,item,slot,options)=>{
          // Quick peeks use only existing State and never replace a selected
          // history host or current focused inspection.
          const quick=own(options,'quick')===true;
          if(quick&&(inspection||sensorRead?.selectedHistory)){current();return;}
          const member=selectedCurrent(anchor)?selectedMember(item?.entity):null;
          if(!member||!slot.isConnected||!surface.contains(slot))return;
          retireSensorRead();closeDetail();const value=element('p',stockSnapshotText(member));
          const selectedHistory=!quick&&typeof sensorHistoryMount==='function'&&lastPublication?.completeRoster===true&&
            /^sensor[.][a-z0-9_]{1,192}$/.test(member.id)&&rendererView?.dataset.brainLevel==='sensor';
          const note=element('p',typeof sensorHistoryMount==='function'&&quick?'Verlauf in den Sensordetails auf Wunsch.':'Historischer Verlauf hier noch nicht verfügbar.');
          slot.append(value,note);
          const read={ticket:selected,entity:member.id,slot,node:value,level:levelEpoch,selectedHistory,retired:false,history:null,edges:[]};sensorRead=read;
          if(!selectedHistory)return;
          for(let node=slot,i=0;node&&node!==surface&&i<128;node=node.parentNode,i++)read.edges.push([node,node.parentNode]);
          if(read.edges.at(-1)?.[1]!==surface){retireSensorRead();return;}
          // The existing renderer synchronously appends its Original button
          // after this callback. Adopt one same-document owner host below it;
          // no History is read until its own exact deliberate button.
          queueMicrotask(()=>{
            if(!selectedSensorReadCurrent(read))return;
            const isCurrent=()=>selectedSensorReadCurrent(read);
            try{
              const history=Reflect.apply(sensorHistoryMount,facade,[{anchor,entity:read.entity,name:member.name,isCurrent}]);
              if(!(history instanceof doc.defaultView.HTMLElement)||history.ownerDocument!==doc||history.isConnected||history.parentNode||!isCurrent())return;
              read.history=history;note.remove();slot.append(history);
              if(!isCurrent())retireSensorRead();
            }catch{if(sensorRead===read&&read.history)retireSensorRead();}
          });
        },
        onEntityDetails:inspect,onOriginalEntity:inspect,inlineEntityDetailsMode:'stock-direct',
        closeDirectCamera(view,anchor){
          const ticket=inspection,camera=ticket?.camera;
          if(!camera||view!==rendererView||anchor!==ticket.selection.anchor||cameraClaim?.camera!==camera||
             !detailCurrent(ticket)||cameraClaim?.camera!==camera||camera.retired||
             !camera.card.open||camera.card.hidden||camera.card.parentNode!==ticket.body)return false;
          closeDetail();return true;
        },
        canEntityDetails:entity=>!withdrawn&&!disposed&&owns()&&selected?.ids.has(entity)===true,canOpenOriginalEntity:()=>false,
        prepareAnatomy:anatomy.prepareAnatomy,defaultAnatomy:anatomical,observePaths:false,readCurrentStockEffect:currentStockEffect,readCurrentStockWaiting:currentStockWaiting,
        reportedAutomationScopeCurrent:current,
        renewSelectedDeviceAnatomy,
        readOverviewRulePair:overviewRuleBox?currentOverviewRulePair:null,
        onOverviewAnatomySettled:()=>settleInitial(initialSelection,'settled'),
        selectionScopeCurrent:selectedCurrent,onLevelChange:level=>{
          levelEpoch++;clearOverviewActivity();retireMotion();retireOverviewRule('');closeDetail();retireSensorRead();
          if(level!=='zone'&&level!=='device')deviceAnatomyRenewal=null;
          if(initialSelection&&(level!=='overview'||initialSelection.level!==null&&initialSelection.level!==levelEpoch))retireInitial();
          ruleLevelChanged(level);syncMotionInvitation();syncOverviewRuleInvitation(lastPublication);
        }
      });
      rendererView=surface.firstElementChild;
      if(!rendererView||rendererView.parentNode!==surface||!current()){mounted.dispose();retire();return;}brain=mounted;
      refresh(fresh());if(!current()||!requested)return;
      // The route owner alone can spend the deliberate same-actor Mini
      // offer. The existing camera helper independently witnesses this
      // exact current overview and rejects a manual revision before drill.
      let cameraArrival=null;
      try{
        const lease=publication.current,visualId=own(requested,'visual_id');
        const poseCurrent=()=>current()&&!selected&&rendererView.dataset.brainLevel==='overview'&&
          lastPublication?.current===lease&&own(zoneIn(lastPublication,requested.id),'visual_id')===visualId&&current();
        if(typeof takeInitialCameraPose==='function'&&typeof visualId==='string'&&/^registry:[a-f0-9]{32}$/.test(visualId)&&poseCurrent()){
          const offered=takeInitialCameraPose(Object.freeze({anchor:requested.id,visualId,publicationCurrent:lease}),poseCurrent);
          if(poseCurrent()&&directBrainCameraPose(offered))cameraArrival=brain.prepareMiniZoneCameraArrival?.(requested.id,offered)??null;
        }
      }catch{}
      if(initialSelection){
        const ticket=initialSelection;ticket.level=levelEpoch;ticket.cameraArrival=cameraArrival;
        status.textContent='Aktuelle Habitus-Zonen · ausgewähltes Modellsegment wird geprüft.';
        ticket.timer=setTimeout(()=>settleInitial(ticket,'deadline'),2500);
        settleInitial(ticket,'check');
      }else if(!anatomical&&zoneIn(fresh(),requested.id)){
        let applyCamera=null;try{applyCamera=cameraArrival?.()??null;}catch{}
        drill(requested.id,false,applyCamera);
      }
    }).catch(()=>{retire();});
  }catch{retire();}
  return retire;
}

// Shared pure direct-stock projections. They consume the same already
// admitted immutable local publication, never an additional HA read.
function directBrainOwn(object,key){const d=object&&Object.getOwnPropertyDescriptor(object,key);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;}
function directBrainDense(value){return Array.isArray(value)&&Object.isFrozen(value)&&Reflect.ownKeys(value).length===value.length+1&&
  Array.from({length:value.length},(_,i)=>directBrainOwn(value,String(i))).every(row=>row!==undefined);}
function directBrainZoneLabels(doc,publication){return doc.defaultView?.PilotSuiteWorkspaceModel?.zoneNavigationLabels?.(
  publication.zones.map(({id,name})=>({id,name})));
}
function loadDirectStockBrainRenderer(){return import('./app-panel/brain-v7.js');}
function directBrainCameraPose(value){
  const keys=['yaw','pitch','distance','panX','panY'];
  if(!value||!Object.isFrozen(value)||Reflect.ownKeys(value).length!==keys.length)return null;
  const pose=Object.fromEntries(keys.map(key=>[key,directBrainOwn(value,key)]));
  if(!Object.values(pose).every(Number.isFinite)||Math.abs(pose.yaw)>360||Math.abs(pose.pitch)>75||pose.distance<3.2||pose.distance>8||Math.abs(pose.panX)>.2||Math.abs(pose.panY)>.2)return null;
  return Object.freeze(pose);
}
function directBrainDevicePresentation(zone,complete){
  const own=directBrainOwn;
  const plan=directStockDeviceLayout(zone,complete);
  if(!plan?.devices.length)return null;
  const ids=own(zone,'members').map(row=>own(row,'id'));
  const players=ids.filter(id=>id.startsWith('media_player.')).sort(),cameras=ids.filter(id=>id.startsWith('camera.')).sort();
  const grouped=new Set(plan.devices.flatMap(group=>group.entities));
  const standalone=ids.filter(id=>!grouped.has(id)&&(id.startsWith('camera.')||id.startsWith('fan.'))).length;
  if(players.length>=16||cameras.length>=16||plan.devices.length+standalone>128)return null;
  // Keep an identical group order by opaque registry ID in this scope;
  // member order is the existing validated inventory partition.
  const devices=Object.freeze([...plan.devices].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0));
  return Object.freeze({devices,players:Object.freeze(players),cameras:Object.freeze(cameras)});
}
function directBrainRoster(value){
  const own=directBrainOwn,dense=directBrainDense,idPattern=/^[a-z0-9_]+\.[a-z0-9_]+$/;
  const zones=own(value,'zones'),lease=own(value,'current'),complete=own(value,'completeRoster');
  if(!value||!Object.isFrozen(value)||own(value,'status')!=='current'||typeof lease!=='function'||
      typeof complete!=='boolean'||!dense(zones)||zones.length>100)return null;
  const anchors=new Set(),tags=new Set(),shared=new Map(),keys=[];
  for(const zone of zones){
    if(!zone||!Object.isFrozen(zone))return null;
    const id=own(zone,'id'),tag=own(zone,'tag'),visual=own(zone,'visual_id'),name=own(zone,'name'),members=own(zone,'members');
    if(typeof id!=='string'||!/^binary_sensor\.[a-z0-9_]{1,160}$/.test(id)||anchors.has(id)||
       typeof tag!=='string'||!tag||tags.has(tag)||typeof name!=='string'||!name.trim()||
       !['on','off','unknown'].includes(own(zone,'presence'))||!dense(members))return null;
    if(visual!==undefined&&(typeof visual!=='string'||!/^registry:[a-f0-9]{32}$/.test(visual)))return null;
    anchors.add(id);tags.add(tag);
    const ids=new Set();
    for(const row of members){
      if(!row||!Object.isFrozen(row))return null;
      const key=own(row,'id'),label=own(row,'name'),state=own(row,'state'),unit=own(row,'unit');
      if(typeof key!=='string'||!idPattern.test(key)||ids.has(key)||typeof label!=='string'||!label.trim()||
         typeof state!=='string'||typeof unit!=='string')return null;
      const reading=JSON.stringify([state,unit]);if(shared.has(key)&&shared.get(key)!==reading)return null;
      shared.set(key,reading);ids.add(key);
    }
    keys.push(JSON.stringify([id,tag,visual??null,[...ids].sort(),directBrainDevicePresentation(zone,complete)]));
  }
  if([...anchors].some(anchor=>shared.has(anchor)))return null;
  return JSON.stringify([complete,[...keys].sort()]);
}
function directBrainRenderStates(publication,anchor=null){
  const states=Object.create(null),reported=new Map(),zoneRuns=new Map();
  // Count uniquely attributed rules only, not people, devices or causal
  // links. Shared membership cannot locate an actually running rule.
  if(publication.completeRoster===true){
    for(const zone of publication.zones)for(const member of zone.members){
      if(!member.id.startsWith('automation.'))continue;
      if(reported.has(member.id)){reported.set(member.id,null);continue;}
      const count=directBrainOwn(member,'automationCurrent');
      reported.set(member.id,['on','off'].includes(member.state)&&Number.isSafeInteger(count)&&count>=0&&count<=1024?
        {anchor:zone.id,count}:null);
    }
    for(const entry of reported.values())if(entry&&entry.count>0)zoneRuns.set(entry.anchor,(zoneRuns.get(entry.anchor)??0)+1);
  }
  for(const zone of publication.zones){
    if(anchor!==null&&zone.id!==anchor)continue;
    const zoneCount=zoneRuns.get(zone.id);
    states[zone.id]={entity_id:zone.id,state:zone.presence,attributes:zoneCount?{reported_running_rules:zoneCount}:{}};
    for(const row of zone.members){
      if(Object.hasOwn(states,row.id))continue;
      const count=reported.get(row.id),attributes=row.unit?{unit_of_measurement:row.unit}:{};
      // Distinct presentation vocabulary, never the native path's State.current.
      if(count?.anchor===zone.id)attributes.reported_automation_current=count.count;
      states[row.id]={entity_id:row.id,state:invalidStockReading(row)?'unknown':row.state,attributes};
    }
  }
  return states;
}
function directBrainSelectedVolumePresentation(anatomy,publication,zone,grouping,isCurrent){
  const own=directBrainOwn;
  const anchor=zone.id,selectedAnatomy=anatomy.selectedAnatomy(publication,anchor,isCurrent);
  if(!selectedAnatomy||!isCurrent())return null;
  // Supply only the existing exact, representable direct device plan
  // to the current selected volume. The renderer's hash-bound allocator
  // may decline the entire sparse plan; no new query or control grant.
  let presentation=selectedAnatomy;
  const visualId=own(zone,'visual_id');
  if(typeof visualId==='string'&&/^registry:[a-f0-9]{32}$/.test(visualId)&&
     own(selectedAnatomy,'selectedVisualId')===visualId){
    // This is always a direct selected volume, even with no admitted
    // physical groups. A verified empty partition has only entity model
    // points; a missing, invalid or unrepresentable partition must not
    // fall through to generic triangle-centroid boundary hashes.
    const plan=grouping?null:directStockDeviceLayout(zone,publication.completeRoster);
    const deviceRows=grouping?.devices??(plan?.devices.length===0?plan.devices:null);
    let selectedInteriorPlan=null;
    if(deviceRows&&zone.members.length>0&&zone.members.length+deviceRows.length<=16){
      const members=Object.freeze(zone.members.map(row=>row.id).sort());
      const groups=Object.freeze(deviceRows.map(row=>Object.freeze({id:row.id,entities:Object.freeze([...row.entities].sort())})));
      const grouped=new Set(groups.flatMap(row=>row.entities));
      const ungrouped=Object.freeze(members.filter(id=>!grouped.has(id)));
      selectedInteriorPlan=Object.freeze({anchor,visualId,members,groups,ungrouped});
    }
    presentation=Object.freeze({...selectedAnatomy,selectedInteriorPlan});
  }
  return presentation;
}
function directBrainSelectedZone(publication,zone,grouping,isCurrent){
  const members=zone.members.map(row=>({entity:row.id,name:row.name}));
  const sensors=zone.members.filter(row=>/^(sensor|binary_sensor)\./.test(row.id)).
    map(row=>({entity:row.id,name:row.name,unit:row.unit}));
  // No new registry or device command. The exact current inventory plan
  // supplies only this selected zone's presentation. Other groups remain
  // unconfirmed; the existing renderer's topology stays unknown.
  const deviceScope={...(grouping??{}),inventoryCoverage:{topologyUnavailable:true,denseScopeWatched:true,
    sensorsIncomplete:!publication.completeRoster,denseScopeCurrent:isCurrent}};
  return {members,sensors,deviceScope};
}

// The selected inventory supplies its already-admitted publication. This
// is one embedded presentation, never a second Full Brain, stock watcher,
// sensor query or control/card owner. A new roster requires a new mount.
function mountDirectStockMini(host,{facade,active=()=>true,selectedAnchor,onOpenFull,onFocusDevices,takeReturnPose=null}={}){
  const doc=host.ownerDocument,parent=host.parentNode,root=host.getRootNode(),ancestry=[];
  for(let node=host;node;node=node.parentNode??node.host)if(node.parentNode)ancestry.push([node,node.parentNode]);
  const element=(tag,text='')=>{const el=doc.createElement(tag);el.textContent=text;return el;};
  const pane=element('section'),status=element('p','Habitus-Zuordnung noch nicht verfügbar.'),actions=element('div'),surface=element('div');
  pane.className='ps-stock-brain-mini';surface.className='ps-stock-brain-mini-renderer';
  status.setAttribute('role','status');actions.hidden=true;
  const full=typeof onOpenFull==='function'?element('button','Brain öffnen'):null,
    focus=typeof onFocusDevices==='function'?element('button','Zur Zonensteuerung'):null;
  for(const button of [full,focus])if(button){button.type='button';actions.append(button);}
  pane.append(status,actions,surface);host.replaceChildren(pane);
  let admitted=null,latest=null,signature=null,brain=null,rendererView=null,anatomy=null,observer=null,geometry=null;
  let disposed=false,withdrawn=false,opened=false,epoch=0,level=null,labels=null;
  const selected=()=>latest?.zones.find(row=>row.id===selectedAnchor)??null;
  // This is a local navigation offer, not admission to a camera stream.
  const hasLocalCamera=entity=>{
    const publication=latest,zone=selected();
    return publication?.completeRoster===true&&typeof entity==='string'&&/^camera\.[a-z0-9_]{1,192}$/.test(entity)&&
      zone?.members.filter(row=>row.id===entity).length===1&&
      publication.zones.filter(row=>row.members.some(member=>member.id===entity)).length===1;
  };
  const check=fn=>{try{return fn()===true;}catch{return false;}};
  const own=directBrainOwn;
  const connection=facade?.connection,user=facade?.user,contract=facade?.panelContract,actor=user?.id,admin=user?.is_admin;
  const visible=node=>{try{
    if(!node?.isConnected||node.ownerDocument!==doc||node.hidden||node.inert||node.getAttribute('aria-hidden')==='true')return false;
    const rect=node.getBoundingClientRect(),css=doc.defaultView.getComputedStyle(node);
    return rect.width>0&&rect.height>0&&Number.isFinite(rect.width)&&Number.isFinite(rect.height)&&
      css.display!=='none'&&css.visibility==='visible'&&(css.opacity==null||Number(css.opacity)>0);
  }catch{return false;}};
  const owns=()=>host.ownerDocument===doc&&host.parentNode===parent&&host.getRootNode()===root&&host.isConnected&&
    pane.parentNode===host&&status.parentNode===pane&&actions.parentNode===pane&&surface.parentNode===pane&&
    (!full||full.parentNode===actions)&&(!focus||focus.parentNode===actions)&&
    (!rendererView||rendererView.parentNode===surface&&surface.firstElementChild===rendererView&&surface.children.length===1&&rendererView.ownerDocument===doc&&rendererView.isConnected&&!rendererView.hidden&&!rendererView.inert&&rendererView.getAttribute('aria-hidden')!=='true')&&
    ancestry.every(([node,owner])=>node.parentNode===owner&&!node.hidden&&!node.inert&&node.getAttribute?.('aria-hidden')!=='true'&&
      (node.localName!=='details'||node.open===true));
  const local=()=>!withdrawn&&!disposed&&owns()&&!doc.hidden&&doc.visibilityState!=='hidden'&&
    !pane.hidden&&!surface.hidden&&visible(host)&&(!rendererView||visible(rendererView))&&facade?.connection===connection&&connection?.connected===true&&
    facade.user===user&&typeof actor==='string'&&actor.length>0&&user?.id===actor&&typeof admin==='boolean'&&user.is_admin===admin&&
    facade.panelContract===contract&&contract?.mode==='stock'&&contract.appDirect===true&&check(active)&&owns()&&!withdrawn&&!disposed;
  const manualInputs=['pointerdown','wheel','keydown','touchstart','gesturestart','click'];
  function manualInput(event){if(event.isTrusted===true)retireGeometry();}
  function retireGeometry(){
    const old=geometry;geometry=null;
    if(!old)return;
    old.abort.abort();anatomy?.clearSelection();
    for(const type of manualInputs)surface.removeEventListener(type,manualInput,true);
    if(!withdrawn&&!disposed)status.textContent='Aktuelle Habitus-Zone · symbolische Karte; Modellsegment nicht bestätigt.';
  }
  function finish(neutral){
    if(disposed){if(!neutral)pane.remove();return;}
    disposed=true;withdrawn=true;retireGeometry();
    observer?.disconnect();observer=null;doc.removeEventListener('visibilitychange',visibility);
    doc.defaultView?.removeEventListener('pagehide',deny);
    anatomy?.retire();const old=brain;brain=null;rendererView=null;try{old?.dispose();}catch{}
    latest=null;admitted=null;
    if(neutral&&pane.parentNode===host&&host.parentNode===parent&&host.ownerDocument===doc&&host.isConnected){
      actions.remove();surface.replaceChildren();status.textContent='Aktuelle Brain-Zuordnung nicht mehr verfügbar. Kein früherer Bestand angezeigt.';
    }else pane.remove();
  }
  function deny(){
    if(withdrawn||disposed)return;
    withdrawn=true;retireGeometry();anatomy?.retire();
    // Existing renderer current callbacks may synchronously observe loss.
    // Spend immediately; do not destroy its GL renderer reentrantly.
    queueMicrotask(()=>finish(true));
  }
  function physicalChanges(records){
    if(withdrawn||disposed)return;
    const protectedNodes=[...ancestry.map(([node])=>node),pane,status,actions,surface,full,focus,rendererView].filter(Boolean);
    for(const record of records){
      if(record.type==='attributes'&&protectedNodes.includes(record.target)){deny();return;}
      if(record.removedNodes&&[...record.removedNodes].some(node=>
        protectedNodes.some(owned=>node===owned||node.contains?.(owned)))){deny();return;}
    }
  }
  const drain=()=>{try{const records=observer?.takeRecords();if(records?.length)physicalChanges(records);}catch{deny();}};
  function current(){
    drain();
    if(!admitted||!check(local)||!check(admitted.current)||!check(local)){deny();return false;}
    drain();return !withdrawn&&!disposed;
  }
  function visibility(){if(!safeOwner())deny();}
  const safeOwner=()=>{drain();const accepted=check(local);drain();return accepted&&!withdrawn&&!disposed;};
  const memberName=id=>{
    if(withdrawn||disposed)return id;
    const zone=selected();
    return id===selectedAnchor?labels?.get(id)??zoneNavigationName(zone?.name):zone?.members.find(row=>row.id===id)?.name??id;
  };
  const buttonCurrent=(button,event)=>event?.isTrusted===true&&event.type==='click'&&event.currentTarget===button&&[2,3].includes(event.eventPhase)&&
    typeof event.composedPath==='function'&&event.composedPath().includes(button)&&
    current()&&!actions.hidden&&!button.disabled&&button.parentNode===actions&&visible(button)&&current();
  if(full)full.onclick=event=>{
    if(opened||!brain||!buttonCurrent(full,event))return;
    let pose=null;try{pose=directBrainCameraPose(brain.captureMiniZoneCameraPose?.(selectedAnchor));}catch{}
    if(!buttonCurrent(full,event))return;
    opened=true;full.disabled=true;
    // Caller owns the existing route and one-use camera offer only. A
    // declined navigation may be tried again only by a fresh trusted click.
    let entered=false;try{entered=onOpenFull(Object.freeze({anchor:selectedAnchor,pose}))===true;}catch{}
    if(!entered&&current()){opened=false;full.disabled=false;}
  };
  if(focus)focus.onclick=event=>{
    if(!brain||!buttonCurrent(focus,event))return;
    try{onFocusDevices(selectedAnchor);}catch{}
  };
  function render(publication){
    const basis=()=>latest===publication&&current()&&latest===publication;
    if(!brain||!basis())return;
    const next=directBrainZoneLabels(doc,publication),name=next?.get(selectedAnchor)??zoneNavigationName(selected()?.name),
      before=labels?.get(selectedAnchor);
    labels=next??new Map([[selectedAnchor,name]]);
    if(name!==before&&basis())brain.updateZoneLabels?.(new Map([[selectedAnchor,name]]));
    if(basis())brain.updateSensors(directBrainRenderStates(publication,selectedAnchor));
  }
  function loadAnatomy(){
    if(!brain||!current())return;
    if(!anatomy.current()){
      status.textContent='Aktuelle Habitus-Zone · symbolische Karte; vollständige anatomische Zuordnung nicht bestätigt.';return;
    }
    const offer={abort:new AbortController(),view:rendererView,level};geometry=offer;
    status.textContent='Aktuelle Habitus-Zone · Modellsegment wird geprüft.';
    for(const type of manualInputs)surface.addEventListener(type,manualInput,true);
    const pending=()=>geometry===offer&&!offer.abort.signal.aborted&&rendererView===offer.view&&
      level===offer.level&&level==='zone'&&current();
    void anatomy.prepareAnatomy({signal:offer.abort.signal,isCurrent:pending}).then(prepared=>{
      if(!pending()){if(geometry===offer)retireGeometry();return;}
      if(!prepared?.volumeAtlasToken){retireGeometry();return;}
      const zone=selected(),publication=latest,grouping=directBrainDevicePresentation(zone,publication.completeRoster);
      const presentation=directBrainSelectedVolumePresentation(anatomy,publication,zone,grouping,current);
      if(!presentation||!pending()){if(geometry===offer)retireGeometry();return;}
      // Once the current selected view has received the verified volume
      // request, ordinary camera controls own its pose. No late camera
      // assignment, overview mesh, second renderer or geometry remount.
      geometry=null;
      for(const type of manualInputs)surface.removeEventListener(type,manualInput,true);
      if(!current())return;
      brain.showMiniAnatomy(presentation,current);
      if(takeReturnPose&&current())brain.zoneCameraReturn?.(selectedAnchor,presentation.selectedVisualId,()=>{
        const take=takeReturnPose;takeReturnPose=null;
        if(!take||level!=='zone'||!current())return null;
        const pose=directBrainCameraPose(take());
        return current()&&level==='zone'?pose:null;
      });
      if(current())status.textContent='Aktuelle Habitus-Zone aus Home Assistant.';
    }).catch(()=>{if(geometry===offer)retireGeometry();});
  }
  function start(){
    anatomy=createDirectStockBrainAnatomy(admitted,current);
    void loadDirectStockBrainRenderer().then(module=>{
      if(!current())return;
      const publication=latest,zone=selected();
      if(!zone){deny();return;}
      labels=directBrainZoneLabels(doc,publication)??new Map([[selectedAnchor,zoneNavigationName(zone.name)]]);
      const grouping=directBrainDevicePresentation(zone,publication.completeRoster);
      const {members,sensors,deviceScope}=directBrainSelectedZone(publication,zone,grouping,current);
      const mounted=module.mountNativeBrain(surface,[{anchor:selectedAnchor,name:memberName(selectedAnchor)}],{
        embedded:true,stockOriginalOnly:true,inlineEntityDetailsMode:'stock-direct-mini',observePaths:false,defaultAnatomy:false,
        memberName,selectionScopeCurrent:anchor=>anchor===selectedAnchor&&current(),
        canEntityDetails:()=>false,canOpenOriginalEntity:()=>false,
        canFocusMiniCamera:entity=>typeof onFocusDevices==='function'&&hasLocalCamera(entity),
        onSelect:typeof onFocusDevices==='function'?(anchor,entity,controlCurrent)=>{
          if(anchor!==selectedAnchor||typeof entity!=='string')return;
          if(typeof controlCurrent==='function'&&/^(?:light|switch)\.[a-z0-9_]+$/.test(entity)){
            if(current()&&latest.completeRoster===true&&selected().members.some(row=>row.id===entity)&&controlCurrent()===true)
              onFocusDevices(anchor,entity,controlCurrent);
          }else if(typeof controlCurrent==='function'&&hasLocalCamera(entity)){
            const publication=latest;
            if(current()&&latest===publication&&controlCurrent()===true&&current()&&
               latest===publication&&hasLocalCamera(entity))onFocusDevices(anchor,entity,controlCurrent);
          }else if(sensors.some(row=>row.entity===entity)&&current())onFocusDevices(anchor,entity);
        }:undefined,onDrill:()=>{},onOverview:()=>{if(brain)deny();},
        onLevelChange:value=>{if(level==='zone'&&value!=='zone')takeReturnPose=null;level=value;if(geometry)retireGeometry();}
      });
      rendererView=surface.firstElementChild;
      if(!rendererView||rendererView.parentNode!==surface||!current()){mounted.dispose();deny();return;}
      brain=mounted;
      observer?.observe(rendererView,{attributes:true,attributeOldValue:true,attributeFilter:['hidden','aria-hidden','inert']});
      // The embedded existing renderer's constructor has no overview
      // atlas/default anatomy. Select the sole current zone synchronously,
      // without focus stealing, then load only that selected volume.
      brain.showZone(selectedAnchor,[],sensors,false,false,members,deviceScope);
      if(!current()||level!=='zone'){deny();return;}
      actions.hidden=false;observer?.observe(actions,{childList:true,attributes:true,attributeOldValue:true,attributeFilter:['hidden','aria-hidden','inert']});status.textContent='Aktuelle Habitus-Zone aus Home Assistant.';
      render(latest);if(current())loadAnatomy();
    }).catch(deny);
  }
  const update=value=>{
    const turn=++epoch;
    if(!safeOwner()){deny();return false;}
    let next;
    try{
      next=directBrainRoster(value);
      if(turn!==epoch)return false;
      if(next===null||typeof selectedAnchor!=='string'||!/^binary_sensor\.[a-z0-9_]{1,160}$/.test(selectedAnchor)||
         value.zones.filter(row=>row.id===selectedAnchor).length!==1||
         !check(value.current)||!safeOwner()){if(turn===epoch)deny();return false;}
      if(turn!==epoch)return false;
      if(admitted&&(value.current!==admitted.current||signature!==next)){deny();return false;}
    }catch{if(turn===epoch)deny();return false;}
    if(!admitted){admitted=value;signature=next;latest=value;start();}
    else{latest=value;render(value);}
    return current();
  };
  try{
    const Observer=doc.defaultView?.MutationObserver;
    if(typeof Observer!=='function'||!safeOwner()){deny();return Object.freeze({update,dispose:()=>finish(false)});}
    observer=new Observer(physicalChanges);
    const options={childList:true,attributes:true,attributeOldValue:true,attributeFilter:['hidden','aria-hidden','inert','open']};
    // One scoped physical custody observer only; never a State feed or
    // a duplicate stock watch. Renderer descendants may redraw normally.
    for(const node of new Set([...ancestry.flatMap(([node,owner])=>[node,owner]),pane,actions,surface,full,focus].filter(Boolean)))
      observer.observe(node,node===actions?{childList:true}:options);
    doc.addEventListener('visibilitychange',visibility);doc.defaultView?.addEventListener('pagehide',deny);
  }catch{deny();}
  return Object.freeze({update,dispose:()=>finish(false)});
}
