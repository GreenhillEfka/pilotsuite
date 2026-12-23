/* Reconstructed stock-only map. It reuses the shipped camera; registry membership is not a causal graph. */
import {BrainScene} from './app-panel/brain-scene-v5.js';
import {zoneNavigationName,readStockHabitusInventory,stockSnapshotText,openStockOriginal,readStockLightHistory,readStockSensorHistory} from './stock-habitus-inventory.js';
import {mountStockMotionComparison} from './stock-brain-motion.js';
import {mountStockScenePreview} from './stock-scene-preview.js';

export function stockBrainNodes(rows, anchor=null){
  const zones=Array.isArray(rows)?rows:[];
  if(!anchor)return {scope:'overview',all:zones.map(zone=>({id:zone.id,name:zoneNavigationName(zone.name),state:zone.presence})),
    markers:zones.slice(0,30).map(zone=>({id:zone.id,name:zoneNavigationName(zone.name),state:zone.presence}))};
  const zone=zones.find(row=>row.id===anchor);
  if(!zone)return {scope:'missing',all:[],markers:[]};
  const all=zone.members.map(({id,name,state,unit})=>({id,name,state,unit}));
  return {scope:'zone',all,markers:all.slice(0,30)};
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
  const brightnessPct=id.startsWith('light.')&&state==='on'&&Number.isInteger(attr.brightness)&&
    attr.brightness>=1&&attr.brightness<=255?Math.round(attr.brightness*100/255):null;
  if(id.startsWith('binary_sensor.'))return ({on:'Ein',off:'Aus'})[state]??'Unbekannt';
  return stockSnapshotText({id,state,numeric,unit,brightnessPct});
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
    const candidates=[{id:anchor,name:zoneNavigationName(zone.name)+' · Präsenz'},...zone.members.filter(row=>scopedTypes.test(row.id))];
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
    const data=stockBrainNodes(rows,next);
    const mapped=rows.find(zone=>zone.id===next);
    let scopeLost=false;
    title.textContent=mapped?'3D-Brain · '+zoneNavigationName(mapped.name):'3D-Brain · Habitus-Zonen';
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
